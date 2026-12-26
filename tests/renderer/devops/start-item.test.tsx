// @vitest-environment jsdom
import type { ExplainedBuild, WorkItemDetails, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { draftFrom, draftOfFix, type ItemDraft } from "../../../src/renderer/devops/start/item-draft.js";
import { Home, useHomeDraft } from "../../../src/renderer/home/Home.js";
import { details, html, PARENT, TASK } from "./work-item-details.js";

afterEach(cleanup);

const CHILD = { ...TASK, related: { parent: { ...PARENT, criteria: null }, children: [] } };
const azure = (items: WorkItemDetails[], start = { folder: "/work/shop-api" as string | null, discussions: true }) => ({
  read: vi.fn(async ({ id }: WorkItemKey) => {
    const item = items.find((i) => i.id === id);
    if (!item) throw new Error("Azure DevOps answered 404 Not Found");
    return item;
  }),
  start: vi.fn(async () => start),
});
const KEY = { organization: "shop", id: 9108 };

describe("reading a work item to start from", () => {
  it("reads the item and its parent, and takes the project's folder", async () => {
    const items = azure([CHILD, PARENT]);
    const draft = await draftFrom(KEY, items);
    expect(draft).toMatchObject({
      item: { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" },
      folder: "/work/shop-api",
      missing: [],
    });
    expect(draft.parts.map((p) => p.name)).toEqual(["The task", "Its item", "Discussion", "Branch", "Pull request"]);
    expect(items.start).toHaveBeenCalledWith(draft.item);
  });

  it("says what couldn't be read, and leaves discussions out when Settings do", async () => {
    const torn = details(9108, {
      related: CHILD.related,
      comments: { error: "it answered 403" },
      pulls: [{ id: 1493, error: "it answered 404" }],
    });
    const draft = await draftFrom(KEY, azure([torn]));
    expect(draft.missing).toEqual([
      "#9012, which it belongs to, couldn't be read: Azure DevOps answered 404 Not Found",
      "The discussion couldn't be read: it answered 403",
      "Pull request !1493 couldn't be read: it answered 404",
    ]);
    const quiet = await draftFrom(KEY, azure([CHILD, PARENT], { folder: null, discussions: false }));
    expect(quiet.parts.map((p) => p.name)).not.toContain("Discussion");
    await expect(draftFrom(KEY, azure([]))).rejects.toThrow("404");
  });
});

const STEP = { name: "npm test", log: "##[error]no log line holds card digits", cut: false, page: "" };
const BUILD: ExplainedBuild = {
  ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "shop-api", id: 5, pull: 1468 },
  ...{
    pipeline: "web",
    items: [],
    branch: "feature/9052-mask-logs",
    commit: "abc123",
    finished: "2026-12-20T09:00:00Z",
  },
  url: "https://dev.azure.com/shop/p1/_build/results?buildId=5",
  step: STEP,
  cause: { state: "read", cause: { title: "a test found card digits", why: "The error path logs them." } },
};

const ITEM = { organization: "shop", id: 9162, project: "Payments", title: "Mask card data" };

describe("a failed build to fix", () => {
  it("starts from the cause, the log and the branch, in the repository's folder", async () => {
    const items = azure([]);
    const draft = await draftOfFix(BUILD, STEP, items, null);
    expect(items.start).toHaveBeenCalledWith({
      organization: "shop",
      project: "Payments",
      repositoryId: "r1",
      repository: "shop-api",
    });
    expect(draft).toMatchObject({ item: null, folder: "/work/shop-api" });
    expect(draft.words).toBe(
      "The build on feature/9052-mask-logs failed. Fix the cause Claude found, and run what failed again.",
    );
    expect(draft.parts.map((p) => p.name)).toEqual(["The cause", "The log", "Branch", "Pull request"]);
    expect(draft.parts[1]?.text).toContain(STEP.log);
    // It may have run on the pull request's merge, whose commit isn't on the branch.
    expect(draft.parts.some((p) => p.text.includes(BUILD.commit))).toBe(false);
    const unread = await draftOfFix({ ...BUILD, pull: null, cause: { state: "reading" } }, STEP, items, null);
    expect(unread.words).toContain("Fix the cause, and");
    expect(unread.parts.map((p) => p.name)).toEqual(["The log", "Branch"]);
    expect(unread.parts[1]?.text).toContain(BUILD.commit);
  });

  it("is for the work item it was opened from", async () => {
    expect((await draftOfFix(BUILD, STEP, azure([]), ITEM)).item).toEqual({ ...ITEM, fixesBuild: true });
  });

  it("asks for the repository's folder when none is known", async () => {
    const draft = await draftOfFix(BUILD, STEP, azure([], { folder: null, discussions: true }), ITEM);
    render(<Held from={draft} onStart={async () => undefined} pickFolder={async () => "/work/shop-api"} />);
    fireEvent.click(screen.getByRole("button", { name: "From the item" }));
    expect(
      await screen.findByText(/No folder on this computer is known for shop-api yet\. Pick where its code is\./),
    ).toBeTruthy();
    expect(screen.getByText(/Fix the failed build/)).toBeTruthy();
  });
});

const recent = [{ path: "/work/notes", name: "notes", lastUsed: 0, sessions: 1 }];

function Held(props: { from: ItemDraft; onStart: () => Promise<void>; pickFolder: () => Promise<string> }) {
  const { from, ...rest } = props;
  const draft = useHomeDraft();
  const none = async () => undefined;
  return (
    <>
      <button type="button" onClick={() => draft.startFrom(from)}>
        From the item
      </button>
      <button type="button" onClick={() => draft.startFrom({ ...from, words: "Do #2.", parts: [] })}>
        From another item
      </button>
      <button type="button" onClick={draft.forget}>
        New session
      </button>
      <Home
        {...{ mac: false, lastFolder: null, now: 0, defaultModel: null, covered: false, recent, draft }}
        readFolder={async () => ({ branch: "main", uncommitted: 0, files: [], earlier: 0, last: null })}
        busy={[]}
        openPlans={async () => []}
        onOpenCloud={none}
        onRunPlan={none}
        onNewPlan={() => undefined}
        onReview={none}
        onContinue={none}
        onResume={() => undefined}
        {...rest}
      />
    </>
  );
}

async function home(start?: Parameters<typeof azure>[1], written = "") {
  const from = await draftFrom(KEY, azure([CHILD, PARENT], start));
  const onStart = vi.fn(async (_at: unknown, _first: { text: string }) => undefined);
  const pickFolder = vi.fn(async () => "/work/shop-api");
  render(<Held from={from} onStart={onStart as never} pickFolder={pickFolder} />);
  if (written) fireEvent.change(box(), { target: { value: written } });
  await click("From the item");
  // What it reads comes with a chunk of its own.
  await screen.findByText(/MoonVane itself gives Claude no access to Azure DevOps/);
  return { onStart, pickFolder };
}
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
const listed = () =>
  within(screen.getByRole("list", { name: "What Claude reads" }))
    .getAllByRole("listitem")
    .map((li) => li.querySelector("strong")?.textContent);

describe("home for a work item", () => {
  it("sends the words with exactly the parts that are listed", async () => {
    const { onStart } = await home();
    expect(box().value).toBe("Do #9108, Email the customer.");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Start #9108 in shop-api?");
    expect(listed()).toEqual(["The task", "Its item", "Discussion", "Branch", "Pull request"]);
    await click("Leave out: Discussion");
    expect(listed()).toEqual(["The task", "Its item", "Branch", "Pull request"]);
    await click(/^Send/);
    const [at, first] = onStart.mock.calls[0] ?? [];
    expect(at).toMatchObject({ cwd: "/work/shop-api" });
    expect(first?.text).toMatch(/^Do #9108, Email the customer\.\n/);
    expect(first?.text.match(/^## .*/gm)).toEqual(["## The task", "## Its item", "## Branch", "## Pull request"]);
    expect(first?.text).not.toContain("Which language?");
  });

  it("asks for the folder when the project has none, instead of taking the last one", async () => {
    const { onStart } = await home({ folder: null, discussions: true });
    expect(screen.getByText(/No folder on this computer is known for Payments/)).toBeTruthy();
    expect(button(/^Send/).disabled).toBe(true);
    await act(async () => void fireEvent.keyDown(box(), { key: "o", ctrlKey: true }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Choose another folder/ }));
    await waitFor(() => expect(button(/^Send/).disabled).toBe(false));
    expect(screen.queryByText(/No folder on this computer/)).toBeNull();
    await click(/^Send/);
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ cwd: "/work/shop-api" });
  });

  it("never puts what others wrote behind a command that runs in the shell", async () => {
    const { onStart } = await home();
    fireEvent.change(box(), { target: { value: "!npm test" } });
    await click(/^Run ?↵?$/);
    expect(onStart.mock.calls[0]?.[1].text).toBe("!npm test");
  });

  it("takes another item in place of the first, and keeps only what the user wrote", async () => {
    await home();
    fireEvent.change(box(), { target: { value: "Do #9108, Email the customer. Keep it small." } });
    await click("From another item");
    expect(box().value).toBe("Do #2.\n\nKeep it small.");
  });

  it("says that an item's pictures aren't sent", async () => {
    const shown = details(9108, { description: html('<img src="a.png">') });
    render(
      <Held
        from={await draftFrom(KEY, azure([shown]))}
        onStart={async () => undefined}
        pickFolder={async () => "/work"}
      />,
    );
    await click("From the item");
    expect(await screen.findByText(/pictures in it aren’t sent/)).toBeTruthy();
  });

  it("warns when the user's Claude setup has Azure DevOps MCP tools, keeping them on by default with an opt-in toggle", async () => {
    await home({ folder: "/work/shop-api", discussions: true, adoTools: ["azure-devops"] } as never);
    expect(screen.getByText(/Your Claude setup has azure-devops tools/)).toBeTruthy();
    expect(button("Keep my tools (default)").getAttribute("aria-pressed")).toBe("true");
    expect(button("Turn off for this session").getAttribute("aria-pressed")).toBe("false");
    await click("Turn off for this session");
    expect(button("Keep my tools (default)").getAttribute("aria-pressed")).toBe("false");
    expect(button("Turn off for this session").getAttribute("aria-pressed")).toBe("true");
  });

  it("is forgotten by a new session until the user writes, and keeps what was written before", async () => {
    await home(undefined, "Look at the queue");
    expect(box().value).toBe("Do #9108, Email the customer.\n\nLook at the queue");
    await click("New session");
    expect(listed()).toHaveLength(5);
    fireEvent.change(box(), { target: { value: "Do #9108, Email the customer." } });
    await click("New session");
    expect(box().value).toBe("");
    expect(screen.queryByRole("list", { name: "What Claude reads" })).toBeNull();
  });
});
