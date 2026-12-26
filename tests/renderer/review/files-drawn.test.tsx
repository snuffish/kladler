// @vitest-environment jsdom
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gutterOf } from "../../helpers/code-lines.js";
import { openFiles } from "../../helpers/open-files.js";
import "../../helpers/setup-ui-sdk.js";
import { orchard } from "../../../src/renderer/example/file-tree-data.js";
import { BinaryDiff } from "../../../src/renderer/review/ImageDiff.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { PullsView } from "../../helpers/pulls-view.js";

// The real one, which every file's diff draws once each time it is drawn itself.
vi.mock("../../../src/renderer/review/ImageDiff.js", { spy: true });

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path },
  hunks: [
    { oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, section: "", lines: [{ kind: "add", new: 1, text: path }] },
  ],
});
// Text files: colours that arrive later draw a file again too.
const FILES = Array.from({ length: 30 }, (_, i) => file(`src/file-${String(i).padStart(2, "0")}.txt`));
const refused = () => Promise.reject(new Error("This isn't part of this test"));
const nothing = () => Promise.resolve([]);
const diff = () => Promise.resolve(FILES);

const openSession = () =>
  render(
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      {...{ diff, lines: nothing, revert: refused, open: refused, reviewed: refused, send: () => undefined }}
      sessionId="drawn"
      link="drawn-link"
    />,
  );

/** A pull request with a thread on `file-20.txt`. */
function openPull() {
  const [first] = orchard.inbox.state === "synced" ? orchard.inbox.pulls : [];
  if (!first) throw new Error("The boards' example has no pull request");
  const pull: InboxPull = { ...first, firstRead: null };
  const thread = {
    ...{ id: 1, status: "active" as const, path: "src/file-20.txt", line: 1, removed: false, iteration: null },
    comments: [{ id: 1, author: "Anna L.", text: "Why?", published: "2026-12-22T10:00:00Z" }],
  };
  const yours = { fix: refused, reply: refused, fixState: refused, push: refused, bringIn: refused };
  render(
    <PullsView
      inbox={{ state: "synced", at: "2026-12-23T12:00:00Z", pulls: [pull], failures: [], error: null }}
      now={Date.parse("2026-12-23T12:00:00Z")}
      {...{ merge: refused, startStep: () => undefined, starting: [], post: refused, pushRead: refused }}
      {...{ onMergeFailed: () => undefined, onReviewing: () => undefined }}
      {...{ onSignIn: () => undefined, onSyncNow: () => undefined }}
      {...{ iterations: nothing, lines: nothing, diff, threads: () => Promise.resolve([thread]) }}
      yours={{
        ...yours,
        ...{ askReReview: refused, suggest: refused, ringOf: () => null, seen: () => Promise.resolve() },
        ...{ read: () => Promise.resolve(), onOpenSession: () => undefined },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
  openFiles();
}

/** The files drawn since the last ask, each once, by name. */
function drawn() {
  const names = vi.mocked(BinaryDiff).mock.calls.map(([props]) => props.file.path.replace("src/", ""));
  vi.mocked(BinaryDiff).mockClear();
  return [...new Set(names)];
}
const article = (name: string) => screen.findByRole("article", { name: `src/${name}` });
const press = async (name: string, key: string) => fireEvent.keyDown(await article(name), { key });
const viewed = async (name: string) =>
  within(await article(name)).getByRole<HTMLInputElement>("checkbox", { name: `Viewed src/${name}` }).checked;

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe.each(["session", "pull"] as const)("the diffs of a %s's review", (kind) => {
  beforeEach(async () => {
    if (kind === "session") openSession();
    else openPull();
    await article("file-29.txt");
    if (kind === "pull") await screen.findByRole("region", { name: "Thread 1" });
    expect(drawn()).toHaveLength(30);
  });
  // What stands under the lines is the review's own, so a file with a thread is drawn with it.
  const noted = kind === "pull" ? ["file-20.txt"] : [];

  it("draw the file V marks again, and it alone", async () => {
    await press("file-05.txt", "v");
    expect(await viewed("file-05.txt")).toBe(true);
    expect(drawn()).toEqual(["file-05.txt", ...noted]);
    // The others still mark on top of it.
    await press("file-06.txt", "v");
    expect([await viewed("file-05.txt"), await viewed("file-06.txt")]).toEqual([true, true]);
    expect(drawn()).toEqual(["file-06.txt", ...noted]);
  });

  it("draw no file again for a letter in the filter", () => {
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter files" }), { target: { value: "1" } });
    expect(drawn()).toEqual(noted);
  });

  it("draw only the files a comment is written on, and keep the earlier drafts", async () => {
    const comment = async (name: string, text: string) => {
      const file = await article(name);
      fireEvent.mouseDown(gutterOf(file.querySelector(".kd-review-row") as HTMLElement));
      fireEvent.mouseUp(window);
      expect(drawn()).toEqual([name, ...noted]);
      const box = within(file).getByRole("textbox", { name: /^Comment on/ });
      fireEvent.change(box, { target: { value: text } });
      fireEvent.keyDown(box, { key: "Enter", metaKey: true });
      expect(drawn()).toEqual([name, ...noted]);
    };
    await comment("file-03.txt", "First");
    await comment("file-04.txt", "Second");
    expect([screen.getByText("First"), screen.getByText("Second")]).toHaveLength(2);
  });
});
