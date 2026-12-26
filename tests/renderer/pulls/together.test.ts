// @vitest-environment jsdom
import type { Inbox, InboxPull, PostOutcome } from "@moonvane/azure-devops/protocol";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { keyOf } from "../../../src/renderer/pulls/next.js";
import { useTogether } from "../../../src/renderer/pulls/together.js";

afterEach(cleanup);

const pull = (id: number) => ({ organization: "contoso", repositoryId: "web", id, group: "waiting" }) as InboxPull;
const updates = [pull(1), pull(2), pull(3)];
const POSTED: PostOutcome = { posted: 0, settled: 0, error: null, unsure: false };

/** A run through `updates`, in a window that shows each review as it opens. */
function run() {
  const opened: string[] = [];
  const says = vi.fn();
  const post = vi.fn(async (..._: unknown[]) => POSTED);
  let inbox = { state: "synced", pulls: updates } as unknown as Inbox;
  const props = (showing: number | null) => ({
    inbox,
    showing: showing === null ? null : { id: showing },
    post,
    open: (next: InboxPull | null) => opened.push(next ? keyOf(next) : "list"),
    onNotice: says,
  });
  const hook = renderHook((id: number | null) => useTogether(props(id)), { initialProps: null as number | null });
  const show = (id: number | null) => hook.rerender(id);
  const vote = async (id: number) => {
    await act(() => hook.result.current.post(pull(id), [], [], "approve", {}));
    await act(() => new Promise((done) => setTimeout(done)));
  };
  act(() => hook.result.current.start(updates));
  show(1);
  return {
    opened,
    says,
    post,
    show,
    vote,
    sync: (pulls: InboxPull[]) => {
      inbox = { ...inbox, pulls } as Inbox;
      show(1);
    },
  };
}

it("opens the next one after each vote, and the list after the last", async () => {
  const { opened, says, show, vote } = run();
  expect(says).toHaveBeenLastCalledWith("Dependency updates, 1 of 3");
  await vote(1);
  // The view between two reviews isn't you leaving.
  show(null);
  show(2);
  await vote(2);
  expect(says).toHaveBeenLastCalledWith("Dependency updates, 3 of 3");
  show(3);
  await vote(3);
  expect(opened).toEqual(["contoso/1", "contoso/2", "contoso/3", "list"]);
  expect(says).toHaveBeenLastCalledWith("All 3 dependency updates have your vote.");
});

it("stops when you leave, also when you come back and vote", async () => {
  const { opened, show, vote } = run();
  show(null);
  show(1);
  await vote(1);
  expect(opened).toEqual(["contoso/1"]);
});

it("stays when the vote didn't go through, or was on another one", async () => {
  const { opened, post, vote } = run();
  await vote(9);
  post.mockResolvedValueOnce({ ...POSTED, error: "Azure DevOps answered 503" });
  await vote(1);
  // Someone pushed, so it waits for you to post again.
  const newer = { head: "b", by: "Anna", commits: [], range: { from: 1, to: 2 }, landings: [] };
  post.mockResolvedValueOnce({ ...POSTED, newer });
  await vote(1);
  expect(opened).toEqual(["contoso/1"]);
});

it("passes over one that was merged or voted on meanwhile", async () => {
  const { opened, sync, vote } = run();
  sync([pull(1), { ...pull(2), group: "reviewed" }, pull(3)]);
  await vote(1);
  expect(opened).toEqual(["contoso/1", "contoso/3"]);
});

it("doesn't say they all have your vote when a sync lost some", async () => {
  const { opened, says, sync, vote } = run();
  sync([]);
  await vote(1);
  expect(opened).toEqual(["contoso/1", "list"]);
  expect(says).toHaveBeenLastCalledWith(expect.stringMatching(/^1 of 3 dependency updates have your vote\. The rest/));
});
