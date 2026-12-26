// @vitest-environment jsdom
import { EventEmitter } from "node:events";
import type { Inbox, InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import { connectTab, type FileDiff, SessionHub } from "@moonvane/core";
import { SUGGEST_COMMENT_TOOL, TURN_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useRef } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { firstReadContext } from "../../../packages/azure-devops/src/first-read.js";
import { pushContext } from "../../../packages/azure-devops/src/pull-ask.js";
import { draftsKey, onDrafts, writeDrafts, writeSettles } from "../../../src/renderer/pulls/drafts.js";
import { forget, spent, unsentOf } from "../../../src/renderer/pulls/ended.js";
import { OwnPull } from "../../../src/renderer/pulls/OwnPull.js";
import { ReviewSession } from "../../../src/renderer/pulls/ReviewSession.js";
import { SessionClient } from "../../../src/renderer/session/session-client.js";
import { keepFocus, useViewFocus } from "../../../src/renderer/window/focus.js";
import { codeLine, commentOnLine, cursorLine, focusedFile, selectLines } from "../../helpers/code-lines.js";
import { openFiles } from "../../helpers/open-files.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

// As the window does for every view.
beforeAll(keepFocus);

// Wide enough for the context rail, which holds Ask Claude.
beforeEach(() => void vi.stubGlobal("matchMedia", windowOf(false)));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const HEAD = "a".repeat(40);
const pull = (id: number): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id,
  title: `Change ${id}`,
  author: { id: "anna", name: "Anna Lind" },
  created: "2026-12-16T10:00:00Z",
  draft: false,
  source: `feature/${id}`,
  target: "main",
  head: HEAD,
  conflicts: false,
  reviewers: [],
  stats: { files: 1, added: 1, removed: 0 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
  url: "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1",
  me: "me",
  askedAs: "me",
  group: "waiting",
  firstRead: null,
  toWorkThrough: null,
});
const synced = (pulls: InboxPull[], failed?: string): Inbox => ({
  state: "synced",
  at: "2026-12-16T11:58:00Z",
  pulls,
  failures: failed ? [{ organization: "contoso", error: failed, partial: false }] : [],
  error: null,
});
const changed: FileDiff = {
  path: "package.json",
  status: "modified",
  binary: false,
  added: 3,
  removed: 0,
  blob: "b1",
  hunks: [
    {
      oldStart: 1,
      oldLines: 0,
      newStart: 1,
      newLines: 3,
      section: "",
      lines: ["{", '  "name": "shop"', "}"].map((text, i) => ({ kind: "add" as const, new: i + 1, text })),
    },
  ],
};

type Props = ComponentProps<typeof ReviewSession>;
const base = (id: number): Props => ({
  id: String(id),
  pull: { ...pull(id) },
  inbox: synced([pull(1), pull(2)]),
  now: Date.parse("2026-12-16T12:00:00Z"),
  shown: true,
  claude: new SessionClient(() => {
    throw new Error("Not running");
  }),
  stopped: null,
  ended: undefined,
  onDiscard: vi.fn(),
  onStart: vi.fn(),
  onReviewing: vi.fn(),
  onBack: vi.fn(),
  diff: async () => [changed],
  iterations: async () => [],
  pushRead: () => Promise.reject(new Error("No read")),
  lines: async () => ["{", '  "name": "shop"', "}"],
  threads: async () => [],
  post: () => Promise.reject(new Error("No post")),
});

/** A review session's real client on a real hub, with what it said before; only its agent is a fake. */
function running(before: UIMessage[] = []) {
  const hub = new SessionHub({ context: { cwd: "/tmp/clone", sessionId: null, forkOf: null } });
  if (before.length > 0) hub.reset({ cwd: "/tmp/clone", sessionId: "s", forkOf: null }, before);
  const agent = {
    isClosed: false,
    sessionId: null,
    send: vi.fn(),
    steer: vi.fn(),
    interrupt: vi.fn(async () => undefined),
    stopTask: vi.fn(async () => undefined),
    close: () => undefined,
  };
  hub.setAuth("subscription");
  hub.attachAgent(agent);
  const tab = new EventEmitter();
  const socket: ReturnType<ConstructorParameters<typeof SessionClient>[0] & object> = {
    readyState: 1,
    send: (text) => void tab.emit("message", { data: text }),
    close: () => undefined,
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const claude = new SessionClient(() => socket);
  claude.open();
  socket.onopen?.();
  connectTab(hub, {
    postMessage: (data) => socket.onmessage?.({ data }),
    on: (event, fn) => tab.on(event, fn),
    start: () => undefined,
  });
  const card = (kind: "approval") =>
    act(() => hub.broadcast({ type: "card", card: { id: "c1", kind, tool: "Bash", detail: "npm test", rule: null } }));
  const say = (...chunks: Record<string, unknown>[]) =>
    act(() => {
      for (const c of chunks) hub.onAgentChunk({ threadId: "t", runId: "r", ...c } as never);
    });
  let n = 0;
  return {
    claude,
    agent,
    say,
    card,
    /** Main tells the session of something, as of a push. */
    told: (text: string) => act(() => hub.addContext({ append: vi.fn() }, text)),
    /** What a restart would bring back. */
    kept: () => [...claude.getSnapshot().messages],
    starts: () => say({ type: "RUN_STARTED" }),
    writes: (delta: string) => {
      const messageId = `a${++n}`;
      say(
        { type: "TEXT_MESSAGE_START", messageId, role: "assistant" },
        { type: "TEXT_MESSAGE_CONTENT", messageId, delta },
      );
    },
    ends: () => {
      say({ type: "TEXT_MESSAGE_END", messageId: `a${n}` }, { type: "RUN_FINISHED" });
      act(() => hub.setBusy(false));
    },
  };
}

const review = (id: number) => screen.findByRole("region", { name: `Review !${id}` });

/** The window over a review and a chat, which moves the focus into the one shown. */
function Page({ shown }: { shown: string }) {
  const main = useRef<HTMLElement>(null);
  useViewFocus(main, shown);
  return (
    <main ref={main} tabIndex={-1}>
      <ReviewSession {...base(1)} shown={shown === "review"} />
    </main>
  );
}

describe("a review session's view", () => {
  it("goes to a file and to Ask Claude in its own review, not in another one in the page", async () => {
    render(
      <>
        <ReviewSession {...base(1)} shown={false} />
        <ReviewSession {...base(2)} />
      </>,
    );
    const mine = await review(2);
    openFiles(await review(1));
    openFiles(mine);
    await within(await review(1)).findByRole("article", { name: "package.json" });
    const file = await within(mine).findByRole("article", { name: "package.json" });
    fireEvent.click(within(mine).getByTitle("package.json"));
    expect(file.contains(document.activeElement)).toBe(true);
    expect(focusedFile()).toBe("package.json");
    fireEvent.keyDown(mine, { key: "l", metaKey: true });
    fireEvent.keyDown(mine, { key: "l", ctrlKey: true });
    expect(mine.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.className).toContain("kd-ask-input");
  });

  describe("asked by the list for what's new", () => {
    const push = (id: number, reviewed: boolean) => ({
      id,
      author: "Anna",
      created: "2026-12-16T11:00:00Z",
      head: `c${id}`,
      commits: [],
      files: 1,
      paths: ["package.json"],
      reviewed,
    });
    const line = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, section: "" };
    const edited: FileDiff = {
      ...changed,
      hunks: [
        {
          ...line,
          lines: [
            { kind: "del", old: 1, text: "[" },
            { kind: "add", new: 1, text: "{" },
          ],
        },
      ],
    };
    const NEW = { from: 1, to: 2 };
    const setup = (iterations: Props["iterations"] = async () => [push(1, true), push(2, false)]) => {
      const diff = vi.fn(async (_: unknown, _range?: { from: number; to: number }) => [edited]);
      return { diff, props: { ...base(1), diff, iterations } };
    };
    const showsNew = (diff: ReturnType<typeof setup>["diff"]) =>
      waitFor(() => expect(diff).toHaveBeenLastCalledWith(expect.anything(), NEW));

    it("turns to it, and back to every change, each time it is asked", async () => {
      const { diff, props } = setup();
      const view = render(<ReviewSession {...props} />);
      await waitFor(() => expect(diff.mock.lastCall?.length).toBe(1));
      view.rerender(<ReviewSession {...props} asked={{ part: "new" }} />);
      await showsNew(diff);
      view.rerender(<ReviewSession {...props} asked={{ part: "whole" }} />);
      await waitFor(() => expect(diff.mock.lastCall?.length).toBe(1));
      view.rerender(<ReviewSession {...props} asked={{ part: "new" }} />);
      await showsNew(diff);
    });

    it("waits until the comment you are writing is done, so its text stays", async () => {
      const { diff, props } = setup();
      const view = render(<ReviewSession {...props} />);
      openFiles();
      await waitFor(() => expect(codeLine(1)).toBeTruthy());
      commentOnLine(1);
      const box = await screen.findByRole("textbox", { name: /^Comment on/ });
      fireEvent.change(box, { target: { value: "Why a brace?" } });
      view.rerender(<ReviewSession {...props} asked={{ part: "new" }} />);
      expect((await screen.findByText(/once you are done with your comment/)).getAttribute("role")).toBe("status");
      expect((box as HTMLTextAreaElement).value).toBe("Why a brace?");
      expect(diff.mock.lastCall?.length).toBe(1);
      fireEvent.click(screen.getByRole("button", { name: /^Cancel/ }));
      await showsNew(diff);
      expect(screen.queryByText(/once you are done with your comment/)).toBeNull();
    });

    it("reads the pushes again when they couldn't be read before, and drops the old error", async () => {
      let fails = true;
      const { diff, props } = setup(async () => {
        if (fails) throw new Error("HTTP 500");
        return [push(1, true), push(2, false)];
      });
      const view = render(<ReviewSession {...props} asked={{ part: "new" }} />);
      expect((await screen.findByRole("alert")).textContent).toContain("HTTP 500");
      fails = false;
      view.rerender(<ReviewSession {...props} asked={{ part: "new" }} />);
      await showsNew(diff);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says nothing about looking when a later push comes", async () => {
      const { diff, props } = setup();
      const asked = { part: "new" as const };
      const view = render(<ReviewSession {...props} asked={asked} />);
      await showsNew(diff);
      const never = () => new Promise<never>(() => undefined);
      const next = { ...pull(1), head: "b".repeat(40) };
      view.rerender(<ReviewSession {...props} asked={asked} iterations={never} inbox={synced([next])} />);
      expect(screen.queryByText(/^Looking for what's new/)).toBeNull();
    });

    it("takes no comment on a line removed since a push, which Azure DevOps counts otherwise", async () => {
      const { diff, props } = setup();
      const view = render(<ReviewSession {...props} asked={{ part: "new" }} />);
      await showsNew(diff);
      await waitFor(() => expect(codeLine(1, { removed: true })).toBeTruthy());
      commentOnLine(1, { removed: true });
      expect((await screen.findByRole("alert")).textContent).toContain("removed between two pushes");
      expect(screen.queryByRole("textbox", { name: /^Comment on/ })).toBeNull();
      view.rerender(<ReviewSession {...props} asked={{ part: "whole" }} />);
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      openFiles();
      await waitFor(() => expect(codeLine(1, { removed: true })).toBeTruthy());
      commentOnLine(1, { removed: true });
      expect(await screen.findByRole("textbox", { name: /^Comment on/ })).toBeTruthy();
    });

    describe("with a comment on a line removed from the target branch", () => {
      const said = (text: string) => ({ id: 1, author: "Bo", published: "2026-12-16T11:20:00Z", text });
      const onRemoved: PullThread = {
        id: 5,
        iteration: 1,
        status: "active",
        path: "package.json",
        line: 1,
        removed: true,
        comments: [said("Why drop this?")],
      };
      const draft = { path: "package.json", line: 1, removed: true, text: "Keep it", before: [], head: HEAD };
      const open = async () => {
        writeDrafts(draftsKey(pull(1)), [draft]);
        const { diff, props } = setup();
        const all = { ...props, threads: async () => [onRemoved] };
        const view = render(<ReviewSession {...all} asked={{ part: "new" }} />);
        await showsNew(diff);
        const file = await screen.findByRole("article", { name: "package.json" });
        await waitFor(() => expect(codeLine(1, { removed: true })).toBeTruthy());
        return { file, whole: () => view.rerender(<ReviewSession {...all} asked={{ part: "whole" }} />) };
      };
      const marks = () =>
        [...document.querySelectorAll(".kd-ruler [title]")].map((m) => m.getAttribute("title")).slice(1);

      it("holds it above the files between two pushes, and on its line against the target branch", async () => {
        const { file, whole } = await open();
        const above = await screen.findByRole("region", { name: "Conversation" });
        expect(within(above).getByRole("region", { name: "Thread 5" })).toBeTruthy();
        const drafts = screen.getByRole("region", { name: "Your other drafts" });
        expect(drafts.textContent).toContain("Keep it");
        expect(within(file).queryByRole("region", { name: "Thread 5" })).toBeNull();
        expect(within(file).queryByText("Keep it")).toBeNull();
        expect(marks()).toEqual([]);

        whole();
        await screen.findByRole("region", { name: "Overview tab" });
        openFiles();
        const inFile = () => within(screen.getByRole("article", { name: "package.json" }));
        expect(await inFile().findByRole("region", { name: "Thread 5" })).toBeTruthy();
        expect(inFile().getByText("Keep it")).toBeTruthy();
        expect(screen.queryByRole("region", { name: "Conversation" })).toBeNull();
        expect(screen.queryByRole("region", { name: "Your other drafts" })).toBeNull();
        expect(marks()).toHaveLength(2);
      });

      it("doesn't take Jump to another push's line", async () => {
        const { file } = await open();
        fireEvent.click(screen.getByRole("button", { name: /^Finish review/ }));
        fireEvent.click(await screen.findByRole("button", { name: /^Jump/ }));
        await waitFor(() => expect(document.activeElement).toBe(file));
      });

      it("shows no lines of another push beside it in Threads", async () => {
        const { whole } = await open();
        fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
        const lines = () => document.querySelectorAll(".kd-threads-lines [data-here]");
        await screen.findByRole("region", { name: "Thread 5" });
        expect(lines()).toHaveLength(0);
        whole();
        fireEvent.click(await screen.findByRole("tab", { name: /^Threads/ }));
        await waitFor(() => expect(lines().length).toBeGreaterThan(0));
      });
    });
  });

  it("says on the Iterations tab that the pushes are being read, and why they couldn't be", async () => {
    let fail = (_: Error) => {};
    const iterations = () => new Promise<never>((_, reject) => (fail = reject));
    render(<ReviewSession {...base(1)} iterations={iterations} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Iterations" }));
    expect(screen.getByText("Reading the pushes from Azure DevOps…")).toBeTruthy();
    await act(async () => fail(new Error("HTTP 500")));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read the pushes: HTTP 500");
    expect(screen.queryByText("Reading the pushes from Azure DevOps…")).toBeNull();
  });

  it("keeps the review, and what is typed in it, while a sync can't read the organization", async () => {
    const view = render(<ReviewSession {...base(1)} />);
    openFiles();
    await within(await review(1)).findByRole("article", { name: "package.json" });
    const box = screen.getByPlaceholderText(/^Ask Claude about this PR/);
    fireEvent.change(box, { target: { value: "Why this?" } });
    view.rerender(<ReviewSession {...base(1)} inbox={synced([], "timed out")} />);
    expect(screen.getByRole("alert").textContent).toContain("timed out");
    expect(screen.getByDisplayValue("Why this?")).toBe(box);
    // Read again without the pull request: it is gone.
    view.rerender(<ReviewSession {...base(1)} inbox={synced([])} />);
    expect(screen.queryByDisplayValue("Why this?")).toBeNull();
    expect(screen.getByText(/^It isn't in your inbox any more/)).toBeTruthy();
  });

  it("waits for this run's first sync before it says the pull request is gone", async () => {
    const kept = (inbox: Inbox): Inbox => ({ ...inbox, kept: true }) as Inbox;
    const view = render(<ReviewSession {...base(1)} inbox={kept(synced([]))} />);
    expect(screen.getByText("Reading your pull requests from Azure DevOps…")).toBeTruthy();
    // The last run's list has it: it opens, and says it may be old.
    view.rerender(<ReviewSession {...base(1)} inbox={kept(base(1).inbox)} />);
    await review(1);
    expect(screen.getByRole("alert").textContent).toContain("may be out of date");
    view.rerender(<ReviewSession {...base(1)} inbox={synced([])} />);
    expect(screen.getByText(/^It isn't in your inbox any more/)).toBeTruthy();
  });

  it("asks before the drafts on an ended pull request go, and says how many", () => {
    const onDiscard = vi.fn();
    const key = draftsKey(pull(1));
    writeDrafts(key, [{ path: "a.ts", line: 1, removed: false, text: "Why?", before: [], head: null }]);
    writeSettles(key, [{ thread: 3, status: "fixed" }]);
    const ended = { ...base(1), inbox: synced([]), ended: "completed" as const, onDiscard };
    render(<ReviewSession {...ended} />);
    expect(screen.getByText("It was completed. 2 drafts on it were never sent.")).toBeTruthy();
    const listed = within(screen.getByRole("list", { name: "Your drafts" })).getAllByRole("listitem");
    expect(listed.map((l) => l.textContent)).toEqual(["a.ts:1Why?", "thread 3Resolved"]);
    fireEvent.click(screen.getByRole("button", { name: "Discard 2 drafts and archive" }));
    expect(onDiscard).toHaveBeenCalledExactlyOnceWith("1");
    forget(pull(1));
    expect(unsentOf(pull(1))).toEqual([]);
  });

  it("lets a review go by itself only with nothing unsent and no answer on its way", () => {
    const over = {
      info: { id: "1", cwd: "/c", state: "running", startedAt: 0, pull: pull(1), ended: "left" },
    } as const;
    expect(spent([{ ...over, ring: "working" }])).toEqual([]);
    expect(spent([{ ...over, ring: "idle" }])).toEqual([over.info]);
    writeSettles(draftsKey(pull(1)), [{ thread: 3, status: "wontFix" }]);
    expect(spent([{ ...over, ring: "idle" }])).toEqual([]);
    const said = vi.fn();
    const stop = onDrafts(said);
    forget(pull(1));
    stop();
    expect(said).toHaveBeenCalled();
    expect(spent([{ ...over, ring: "idle" }])).toEqual([over.info]);
  });

  it("never lets your own pull request's session go by itself", () => {
    const info = {
      id: "1",
      cwd: "/c",
      state: "running" as const,
      startedAt: 0,
      own: pull(1),
      ended: "completed" as const,
    };
    expect(spent([{ ring: "idle", info: { ...info, unpushed: { commits: 0, files: 0 } } }])).toEqual([]);
  });

  it("keeps a review whose drafts can't be read, and says so", () => {
    localStorage.setItem("kladler.pullDrafts", "{");
    render(<ReviewSession {...base(1)} inbox={synced([])} ended="abandoned" />);
    expect(screen.getByText("It was abandoned. Your drafts on it couldn't be read, so it stays.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Discard/ })).toBeNull();
    localStorage.removeItem("kladler.pullDrafts");
  });

  it("says that its session stopped and why, and starts it again", async () => {
    const onStart = vi.fn();
    render(<ReviewSession {...base(1)} stopped="git fetch failed" onStart={onStart} />);
    await review(1);
    expect(screen.getByRole("alert").textContent).toContain("git fetch failed");
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it("takes the focus as it opens, but not from what you type in meanwhile", async () => {
    const page = (inbox: Inbox, shown = true) => (
      <>
        <input aria-label="Palette" />
        <ReviewSession {...base(1)} inbox={inbox} shown={shown} />
      </>
    );
    const view = render(page({ state: "syncing" }));
    expect(document.activeElement).toBe(await review(1));
    const typed = screen.getByRole("textbox", { name: "Palette" });
    typed.focus();
    view.rerender(page(synced([pull(1)])));
    await screen.findByRole("region", { name: "Overview tab" });
    expect(document.activeElement).toBe(typed);
    // Nor does one in a pane you aren't in, wherever the focus is.
    cleanup();
    render(page(synced([pull(1)]), false));
    expect(document.activeElement).toBe(document.body);
  });

  it("gives Overview the focus when you come back to it, so its keys work, and the review on the other tabs", async () => {
    const view = render(<Page shown="chat" />);
    const overview = await screen.findByRole("region", { name: "Overview tab" });
    act(() => (document.activeElement as HTMLElement).blur());
    view.rerender(<Page shown="review" />);
    expect(overview.contains(document.activeElement)).toBe(true);
    openFiles();
    view.rerender(<Page shown="chat" />);
    view.rerender(<Page shown="review" />);
    expect(document.activeElement).toBe(await review(1));
  });

  it("puts Finish review away while another view is shown", async () => {
    const view = render(<ReviewSession {...base(1)} />);
    openFiles();
    await within(await review(1)).findByRole("article", { name: "package.json" });
    fireEvent.click(screen.getByRole("button", { name: /^Finish review/ }));
    const sheet = () => screen.queryByRole("dialog", { name: /^Finish review/ });
    expect(sheet()).toBeTruthy();
    view.rerender(<ReviewSession {...base(1)} shown={false} />);
    await act(async () => undefined);
    expect(sheet()).toBeNull();
  });
});

/** Selects the first two lines of a file's diff. */
function selectTwo(diffs: HTMLElement) {
  const [first, second] = diffs.querySelectorAll(".kd-diff-code");
  const lines = document.createRange();
  lines.setStart(first as Node, 0);
  lines.setEndAfter(second?.lastChild as Node);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(lines);
}

describe("Ask Claude about picked lines", () => {
  const ABOUT = 'About `package.json`, lines 1–2, which read:\n\n```\n{\n  "name": "shop"\n```\n\n';
  const under = () => screen.getByRole("region", { name: "Ask Claude about lines 1–2" });
  const box = () => within(under()).getByRole<HTMLInputElement>("textbox");
  const file = () => screen.getByRole("article", { name: "package.json" });
  const press = (key: string, over = {}) =>
    act(() => void fireEvent.keyDown(document.activeElement as Element, { key, ...over }));
  const askLines = () => {
    selectTwo(file());
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), { key: "l", metaKey: true });
  };
  const ask = (question: string) => {
    fireEvent.change(box(), { target: { value: question } });
    press("Enter");
  };
  const open = async (over: Partial<Props>) => {
    render(<ReviewSession {...base(1)} {...over} />);
    openFiles();
    await within(await review(1)).findByRole("article", { name: "package.json" });
  };
  /** Asks and is answered, with the file Claude read. */
  const answered = async () => {
    const session = running();
    await open({ claude: session.claude });
    askLines();
    ask("Why this name?");
    session.starts();
    session.say(
      { type: "TOOL_CALL_START", toolCallId: "c", toolCallName: "Read" },
      { type: "TOOL_CALL_END", toolCallId: "c", input: { file_path: "/tmp/clone/package.json", offset: 2 } },
      { type: "TOOL_CALL_RESULT", toolCallId: "c", messageId: "r1", content: "…" },
    );
    session.writes("The name is taken.");
    session.ends();
    return session;
  };

  it("opens a box under the last line with ⌘L, and sends the file, the lines and what they read", async () => {
    const { agent } = await answered();
    expect(agent.send.mock.calls.map(([text]) => text)).toEqual([`${ABOUT}Why this name?`]);
    const row = under().closest(".kd-review-span")?.previousElementSibling;
    expect(row?.textContent).toContain("shop");
    const shown = within(under());
    expect(shown.getByText("Why this name?")).toBeTruthy();
    expect(shown.getByText("The name is taken.")).toBeTruthy();
    expect(shown.getByRole("button", { name: "Open package.json line 2 in Files" }).textContent).toBe("package.json:2");
    // The session's conversation holds it too, with the lines as a way back and without their code.
    const chat = within(screen.getByRole("region", { name: "Ask Claude" }));
    expect(chat.getByText("package.json:1–2")).toBeTruthy();
    expect(chat.getByText("Why this name?")).toBeTruthy();
  });

  it("says that Claude waits for you, as in the conversation", async () => {
    const { claude, starts, card } = running();
    await open({ claude });
    askLines();
    ask("Does it pass?");
    starts();
    card("approval");
    expect(within(under()).getByText("Claude waits for your answer in the session.")).toBeTruthy();
  });

  it("turns the answer into a draft on those lines with C", async () => {
    await answered();
    press("c");
    expect(screen.queryByRole("region", { name: "Ask Claude about lines 1–2" })).toBeNull();
    expect(within(file()).getByText("You · draft lines 1–2")).toBeTruthy();
    expect(within(file()).getByText("The name is taken.")).toBeTruthy();
  });

  it("asks more with ⌘L, where C is a letter, and closes with Esc, keeping its turns", async () => {
    const { agent } = await answered();
    press("l", { metaKey: true });
    expect(document.activeElement).toBe(box());
    press("c");
    expect(within(file()).queryByText(/^You · draft/)).toBeNull();
    ask("Since when?");
    expect(agent.send.mock.calls.at(-1)?.[0]).toBe(`${ABOUT}Since when?`);
    press("Escape");
    expect(screen.queryByRole("region", { name: "Ask Claude about lines 1–2" })).toBeNull();
    // The review is still open with the cursor back in the lines, and the same lines bring the turns back.
    expect(cursorLine()).toBe("package.json 2");
    askLines();
    expect(within(under()).getByText("Why this name?")).toBeTruthy();
    expect(document.activeElement).toBe(box());
  });

  it("leaves ]c to the motions, and takes a C of its own after it", async () => {
    await answered();
    press("]");
    press("c");
    expect(within(file()).queryByText(/^You · draft/)).toBeNull();
    under().focus();
    press("c");
    expect(within(file()).getByText("You · draft lines 1–2")).toBeTruthy();
  });

  it("answers only for its own lines when Send now puts another question in the same turn", async () => {
    const { claude, starts, writes, ends } = running();
    await open({ claude });
    askLines();
    ask("Why this name?");
    starts();
    const chat = within(screen.getByRole("region", { name: "Ask Claude" }));
    fireEvent.change(chat.getByRole("textbox"), { target: { value: "Is there a test?" } });
    fireEvent.keyDown(chat.getByRole("textbox"), { key: "Enter" });
    act(() => fireEvent.click(chat.getByRole("button", { name: "Send now" })));
    writes("No test yet.");
    ends();
    expect(chat.getByText("No test yet.")).toBeTruthy();
    expect(within(under()).getByText("Why this name?")).toBeTruthy();
    expect(within(under()).queryByText("Is there a test?")).toBeNull();
    expect(within(under()).queryByText("No test yet.")).toBeNull();
    expect(within(under()).queryByRole("button", { name: /^Turn into comment/ })).toBeNull();
  });

  it("shows a question that waits for its turn, and puts it to Claude now", async () => {
    const { claude, agent, starts } = running();
    await open({ claude });
    askLines();
    ask("Why this name?");
    starts();
    fireEvent.keyDown(under(), { key: "l", metaKey: true });
    ask("Is it taken?");
    const waits = within(under());
    expect(waits.getByText("Is it taken?")).toBeTruthy();
    expect(waits.getByText("Goes in when Claude finishes")).toBeTruthy();
    expect(agent.steer).not.toHaveBeenCalled();
    const sendNow = waits.getByRole("button", { name: "Send now" });
    sendNow.focus();
    act(() => fireEvent.click(sendNow));
    expect(agent.steer.mock.calls[0]?.[0]).toBe(`${ABOUT}Is it taken?`);
    expect(waits.queryByText("Goes in when Claude finishes")).toBeNull();
    // The button went with the question, so the box takes the focus and its keys go on.
    expect(document.activeElement).toBe(under());
  });

  it("stops the answer to its question, and says when one failed", async () => {
    const { claude, agent, starts, say } = running();
    await open({ claude });
    askLines();
    ask("Why this name?");
    starts();
    const stop = within(under()).getByRole("button", { name: "Stop" });
    stop.focus();
    fireEvent.click(stop);
    expect(agent.interrupt).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(under());
    say({ type: "RUN_ERROR", message: "Overloaded" });
    expect(within(under()).getByRole("alert").textContent).toBe("Claude couldn't answer: Overloaded");
  });

  it("says when the session refuses a question", async () => {
    const { claude } = running();
    await open({ claude });
    askLines();
    expect(within(under()).queryByRole("alert")).toBeNull();
    act(() => claude.handleInbound({ type: "error", message: "Claude Code has stopped." }));
    expect(within(under()).getByRole("alert").textContent).toBe("Claude Code has stopped.");
  });

  it("asks about the whole pull request with ⌘L from outside the box, which stays", async () => {
    const { claude } = running();
    await open({ claude });
    askLines();
    screen.getByRole("region", { name: "Review !1" }).focus();
    press("l", { metaKey: true });
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Ask Claude about this PR" }));
    expect(under()).toBeTruthy();
  });

  it("keeps the focus in the box when the rail hides, and gives it to the file when V folds it", async () => {
    await answered();
    press("\\", { metaKey: true });
    expect(document.activeElement).toBe(under());
    expect(screen.queryByRole("region", { name: "Ask Claude about this PR" })).toBeNull();
    press("v");
    expect(screen.queryByRole("region", { name: "Ask Claude about lines 1–2" })).toBeNull();
    await Promise.resolve();
    expect(document.activeElement).toBe(file());
    // Viewed files are kept between reviews, so the next test would find this one folded.
    fireEvent.click(within(file()).getByRole("checkbox", { name: "Viewed package.json" }));
    expect(under()).toBeTruthy();
  });

  it("shows what was said without a question to write while Claude isn't running", async () => {
    const { kept } = await answered();
    cleanup();
    await open({ claude: running(kept()).claude, stopped: "Claude Code closed" });
    askLines();
    expect(within(under()).getByText("The name is taken.")).toBeTruthy();
    expect(within(under()).queryByRole("textbox")).toBeNull();
    expect(document.activeElement).toBe(under());
  });

  it("closes when a push changes what the lines read", async () => {
    const { claude } = running();
    const view = render(<ReviewSession {...base(1)} claude={claude} />);
    openFiles();
    await within(await review(1)).findByRole("article", { name: "package.json" });
    askLines();
    expect(under()).toBeTruthy();
    const [hunk] = changed.hunks;
    const lines = (hunk?.lines ?? []).map((l) => ({ ...l, text: `${l.text} ` }));
    const pushed: FileDiff = { ...changed, blob: "b2", hunks: hunk ? [{ ...hunk, lines }] : [] };
    const moved = { ...pull(1), head: "f".repeat(40) };
    view.rerender(
      <ReviewSession {...base(1)} claude={claude} inbox={synced([moved, pull(2)])} diff={async () => [pushed]} />,
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: "Ask Claude about lines 1–2" })).toBeNull());
    await within(await review(1)).findByRole("article", { name: "package.json" });
    expect(screen.queryByRole("region", { name: "Ask Claude about lines 1–2" })).toBeNull();
  });

  it("reads the unchanged lines a selection crosses, so the question carries them too", async () => {
    const { claude, agent } = running();
    const text = Array.from({ length: 9 }, (_, i) => `line ${i + 1}`);
    const hunk = (at: number) => ({
      oldStart: at - 1,
      oldLines: 0,
      newStart: at,
      newLines: 1,
      section: "",
      lines: [{ kind: "add" as const, new: at, text: `line ${at}` }],
    });
    const apart: FileDiff = { ...changed, blob: "b9", added: 2, hunks: [hunk(1), hunk(9)] };
    await open({ claude, diff: async () => [apart], lines: async () => text });
    askLines();
    const nine = await screen.findByRole("region", { name: "Ask Claude about lines 1–9" });
    await within(file()).findByText("line 5");
    fireEvent.change(within(nine).getByRole("textbox"), { target: { value: "Why?" } });
    fireEvent.keyDown(within(nine).getByRole("textbox"), { key: "Enter" });
    const read = `About \`package.json\`, lines 1–9, which read:\n\n\`\`\`\n${text.join("\n")}\n\`\`\`\n\nWhy?`;
    expect(agent.send.mock.calls[0]?.[0]).toBe(read);
  });

  it("offers no comment from an answer that broke off", async () => {
    const info = { startedAt: 1, endedAt: 2, end: "error" };
    const { claude } = running([
      { id: "u", role: "user", parts: [{ type: "text", content: `${ABOUT}Why?` }], metadata: { [TURN_FLAG]: info } },
      { id: "a", role: "assistant", parts: [{ type: "text", content: "The name is" }] },
    ]);
    await open({ claude });
    askLines();
    expect(within(under()).getByText("The name is")).toBeTruthy();
    expect(within(under()).queryByRole("button", { name: /^Turn into comment/ })).toBeNull();
  });

  it("offers no comment from an answer that isn't done", async () => {
    const { claude, starts, writes } = running();
    await open({ claude });
    askLines();
    ask("Why this name?");
    starts();
    writes("The name");
    expect(within(under()).queryByRole("button", { name: /^Turn into comment/ })).toBeNull();
    press("c");
    expect(within(file()).queryByText(/^You · draft/)).toBeNull();
  });
});

describe("Ask Claude in a review session", () => {
  const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Ask Claude about this PR" });
  const chat = () => within(screen.getByRole("region", { name: "Ask Claude" }));
  const ask = (question: string) => {
    fireEvent.change(box(), { target: { value: question } });
    act(() => void fireEvent.keyDown(box(), { key: "Enter" }));
  };
  const open = async (over: Partial<Props>) => {
    const view = render(<ReviewSession {...base(1)} {...over} />);
    openFiles();
    await within(await review(1)).findByRole("article", { name: "package.json" });
    return view;
  };

  it("asks in the session, each question a turn, and streams the answer in the context rail", async () => {
    const { claude, agent, starts, say, writes, ends } = running();
    await open({ claude });
    expect(screen.getByRole("complementary", { name: "Context" }).contains(box())).toBe(true);
    ask("Is the name taken?");
    starts();
    expect(chat().getByText("Claude is reading the branch.")).toBeTruthy();
    say(
      { type: "TOOL_CALL_START", toolCallId: "c", toolCallName: "Read" },
      { type: "TOOL_CALL_END", toolCallId: "c", input: { file_path: "/tmp/clone/src/names.ts" } },
    );
    expect(chat().getByText("Claude is reading names.ts.")).toBeTruthy();
    say({ type: "TOOL_CALL_RESULT", toolCallId: "c", messageId: "r1", content: "…" });
    writes("No, it is");
    expect(chat().getByText("No, it is")).toBeTruthy();
    // One asked meanwhile waits for the turn, unless you send it now.
    ask("And the version?");
    expect(agent.send).toHaveBeenCalledTimes(1);
    expect(chat().getByRole("button", { name: "Send now" })).toBeTruthy();
    ends();
    // Only the question: Claude has the first one and its own answer.
    expect(agent.send.mock.calls.map(([text]) => text)).toEqual(["Is the name taken?", "And the version?"]);
  });

  it("shows the conversation again when the session is brought back, without the first read it was given", async () => {
    const about = { id: 1, title: "Change 1", source: "feature/1", target: "main" };
    const read = {
      summary: "Adds a name.",
      order: [],
      comments: [],
      chapters: null,
      signals: null,
      walk: null,
    };
    const told: UIMessage = {
      id: "told",
      role: "user",
      parts: [{ type: "text", content: firstReadContext(about, read) }],
    };
    const first = running([told]);
    const view = await open({ claude: first.claude });
    ask("Is the name taken?");
    first.starts();
    first.writes("No, it is free.");
    first.ends();
    view.unmount();

    const again = running(first.kept());
    await open({ claude: again.claude });
    expect(chat().getByText("Is the name taken?")).toBeTruthy();
    expect(chat().getByText("No, it is free.")).toBeTruthy();
    expect(chat().queryByText(/Adds a name/)).toBeNull();
    ask("And the version?");
    expect(again.agent.send.mock.calls.map(([text]) => text)).toEqual(["And the version?"]);
  });

  it("shows a push that came as what Claude says of it, with its threads' lines as links", async () => {
    const { claude, told, starts, writes } = running();
    await open({ claude });
    const notes = [{ thread: 5, answered: "partly" as const, note: "The name is still taken.", reply: "" }];
    const threads = [{ id: 5, path: "package.json", line: 2, said: [] }];
    told(pushContext(1, 3, { summary: "Renames the package.", threads: notes }, threads));
    expect(chat().getByText("Push 3 came")).toBeTruthy();
    expect(chat().getByText("Renames the package.")).toBeTruthy();
    expect(chat().getByText(/partly answered: The name is still taken\./)).toBeTruthy();
    expect(chat().getByRole("button", { name: "Open package.json line 2 in Files" })).toBeTruthy();
    expect(chat().queryByText(/the working folder is at it now/)).toBeNull();
    // One that comes while Claude answers stands in that turn, and the answer goes on under it.
    ask("Is the name taken?");
    starts();
    told(pushContext(1, 4, { summary: "Adds a test.", threads: [] }, []));
    writes("No, it is free.");
    expect(chat().getByText("Push 4 came")).toBeTruthy();
    expect(chat().getByText("No, it is free.")).toBeTruthy();
  });

  it("goes to a line Claude cites in Files, and says why when the pull request doesn't change the file", async () => {
    const { claude, starts, writes, ends } = running();
    await open({ claude });
    ask("Where?");
    starts();
    writes("In package.json:2, read by src/names.ts:7.");
    ends();
    fireEvent.click(screen.getByRole("tab", { name: /^Files/ }));
    fireEvent.click(chat().getByRole("button", { name: "Open package.json line 2 in Files" }));
    const article = screen.getByRole("article", { name: "package.json" });
    await waitFor(() => expect(article.contains(document.activeElement)).toBe(true));
    fireEvent.click(chat().getByRole("button", { name: "Open src/names.ts line 7 in Files" }));
    expect(
      await chat().findByText(/Couldn't open src\/names.ts in Files: this pull request doesn't change it/),
    ).toBeTruthy();
  });

  it("sends the lines selected in Files with the question, unless you take them off", async () => {
    const { claude, agent } = running();
    await open({ claude });
    const diffs = screen.getByRole("article", { name: "package.json" });
    // Colouring redraws a line, which drops a selection in it, so each press selects anew.
    const select = () => {
      selectTwo(diffs);
      fireEvent.pointerDown(box());
    };
    select();
    expect(chat().getByText("package.json:1–2")).toBeTruthy();
    fireEvent.click(chat().getByRole("button", { name: "Remove the lines from the question" }));
    expect(chat().queryByText("package.json:1–2")).toBeNull();
    // The review still hears its keys.
    expect(document.activeElement).toBe(box());
    select();
    ask("Why this name?");
    expect(agent.send.mock.calls[0]?.[0]).toBe("About `package.json`, lines 1–2:\n\nWhy this name?");
    // The chat shows the lines as a way back to them, and the question in your words.
    expect(chat().getByText("Why this name?")).toBeTruthy();
    fireEvent.click(chat().getByRole("button", { name: "Open package.json line 1 in Files" }));
    await waitFor(() => expect(diffs.contains(document.activeElement)).toBe(true));
  });

  it("asks about the lines selected with the keys, and not about a comment being written", async () => {
    const { claude } = running();
    await open({ claude });
    // Colouring redraws a line, which drops a selection in it, so the press comes straight after.
    selectLines(2, 3);
    fireEvent.pointerDown(box());
    expect(chat().getByText("package.json:2–3")).toBeTruthy();
    fireEvent.click(chat().getByRole("button", { name: "Remove the lines from the question" }));
    commentOnLine(1);
    fireEvent.pointerDown(box());
    expect(chat().queryByText(/^package.json:/)).toBeNull();
  });

  it("shows lines the pull request removed without a way to them, since Files numbers the new ones", async () => {
    const text = "About `package.json`, removed lines 4–6:\n\nWhy did these go?";
    const { claude } = running([{ id: "u", role: "user", parts: [{ type: "text", content: text }] }]);
    await open({ claude });
    expect(chat().getByText("package.json:4–6, removed")).toBeTruthy();
    expect(chat().queryByRole("button", { name: /^Open package.json/ })).toBeNull();
  });

  it("says that Claude isn't working, and keeps what waits, when its process dies mid-answer", async () => {
    const { claude, starts } = running();
    const view = await open({ claude });
    ask("Is it safe?");
    starts();
    ask("And fast?");
    view.rerender(<ReviewSession {...base(1)} claude={claude} stopped="It crashed" />);
    expect(chat().queryByText(/^Claude is reading/)).toBeNull();
    expect(chat().queryByRole("button", { name: "Stop" })).toBeNull();
    expect(chat().getByText("Not sent: Claude isn't running")).toBeTruthy();
    expect(chat().getByRole<HTMLButtonElement>("button", { name: "Send now" }).disabled).toBe(true);
  });

  const suggests = (toolCallId: string, input: object, result: object) => [
    { type: "TOOL_CALL_START", toolCallId, toolCallName: SUGGEST_COMMENT_TOOL },
    { type: "TOOL_CALL_END", toolCallId, input },
    { type: "TOOL_CALL_RESULT", toolCallId, messageId: `r-${toolCallId}`, ...result },
  ];

  const made = { content: `A draft for the reviewer at package.json:2, commit ${HEAD}. It isn't posted.` };

  it("keeps a suggestion from before a push above the files, and has Post send a draft made of it", async () => {
    const { claude, starts, say, ends } = running();
    await open({ claude, inbox: synced([{ ...pull(1), head: "b".repeat(40) }]) });
    ask("Worth a comment?");
    starts();
    say(...suggests("s1", { path: "package.json", line: 2, text: "Is this name free?" }, made));
    ends();
    const above = within(screen.getByRole("region", { name: "Claude's other suggestions" }));
    expect(above.getByText(/suggested before the latest push/)).toBeTruthy();
    fireEvent.click(above.getByRole("button", { name: /^Add to my review/ }));
    expect(screen.getByText(/written before the latest push/)).toBeTruthy();
    // Finish review counts what it would post.
    expect(screen.getByRole("button", { name: /^Finish review/ }).textContent).toContain("1 draft");
  });

  it("shows a suggestion on a file the pull request doesn't change only in the conversation, in words", async () => {
    const { claude, starts, say, ends } = running();
    await open({ claude });
    ask("Worth a comment?");
    starts();
    say(...suggests("s1", { path: "src/caller.ts", line: 2, text: "Handle null here?" }, made));
    ends();
    expect(chat().getByText(/a file this pull request doesn't change: Handle null here\?/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: /^Claude's suggestion/ })).toBeNull();
  });

  it("keeps a suggestion on every change after comparing pushes, while the whole diff is read again and when it fails", async () => {
    const { claude, starts, say, ends } = running();
    const caller = { ...changed, path: "src/caller.ts", blob: "b2" };
    let fail = (_: Error) => {};
    let whole = 0;
    const diff = async (_: unknown, range?: object) => {
      if (range) return [changed];
      if (++whole === 1) return [changed, caller];
      return new Promise<FileDiff[]>((_done, no) => (fail = no));
    };
    const push = (n: number) => ({
      ...{ id: n, author: "Anna L.", created: "2026-12-16T11:00:00Z", head: `c${n}` },
      ...{ commits: [], files: 1, paths: [], reviewed: false },
    });
    await open({ claude, diff, iterations: async () => [push(1), push(2)] });
    fireEvent.click(await screen.findByRole("tab", { name: "Iterations · 2" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Open in Files/ }));
    await waitFor(() => expect(screen.queryByRole("article", { name: "src/caller.ts" })).toBeNull());
    await screen.findByRole("article", { name: "package.json" });
    fireEvent.click(screen.getByRole("tab", { name: /^Overview/ }));
    fireEvent.click(screen.getByRole("tab", { name: /^Files/ }));
    ask("Worth a comment?");
    starts();
    say(...suggests("s1", { path: "src/caller.ts", line: 2, text: "Handle null here?" }, made));
    ends();
    expect(whole).toBe(2);
    expect(screen.getByRole("region", { name: /^Claude's other suggestions/ }).textContent).toContain(
      "Handle null here?",
    );
    expect(chat().queryByText(/a file this pull request doesn't change/)).toBeNull();
    await act(async () => fail(new Error("timed out")));
    expect(screen.getByText(/Couldn't read the changes: timed out/)).toBeTruthy();
    expect(chat().queryByText(/a file this pull request doesn't change/)).toBeNull();
    expect(screen.getByRole("region", { name: "Claude's other suggestions" }).textContent).toContain(
      "Handle null here?",
    );
  });

  it("doesn't bring back a suggestion the first read made too, once handled, after a push", async () => {
    const comment = { path: "package.json", line: 2, text: "Is this name free?" };
    const read = { summary: "", order: [], comments: [comment], chapters: null, signals: null, walk: null };
    const { claude, starts, say, ends } = running();
    const view = await open({ claude, inbox: synced([{ ...pull(1), firstRead: { state: "read", read } }]) });
    ask("Worth a comment?");
    starts();
    say(...suggests("s1", comment, made));
    ends();
    const [only, ...more] = screen.getAllByRole("region", { name: "Claude's suggestion on line 2" });
    expect(more).toEqual([]);
    act(() => only?.focus());
    fireEvent.keyDown(only as Element, { key: "x" });
    view.rerender(
      <ReviewSession {...base(1)} claude={claude} inbox={synced([{ ...pull(1), head: "b".repeat(40) }])} />,
    );
    await act(async () => undefined);
    expect(screen.queryByRole("region", { name: /^Claude's suggestion/ })).toBeNull();
  });

  it("shows a comment Claude suggests as a draft at its line, which only A adds to your review", async () => {
    const post = vi.fn(() => Promise.reject(new Error("No post")));
    const { claude, starts, say, writes, ends, kept } = running();
    const view = await open({ claude, post });
    ask("Worth a comment?");
    starts();
    say(...suggests("s1", { path: "package.json", line: 2, text: "Is this name free?" }, made));
    // One the tool refused is no suggestion.
    say(
      ...suggests(
        "s2",
        { path: "package.json", line: 9, text: "Nowhere." },
        { content: "No line 9", state: "output-error" },
      ),
    );
    writes("Yes.");
    ends();
    const file = within(screen.getByRole("article", { name: "package.json" }));
    const draft = file.getByRole("region", { name: "Claude's suggestion on line 2" });
    expect(screen.queryByRole("region", { name: "Claude's suggestion on line 9" })).toBeNull();
    expect(chat().getByRole("button", { name: "Open package.json line 2 in Files" })).toBeTruthy();
    expect(screen.getByText("Your review: 0 comments drafted")).toBeTruthy();
    draft.focus();
    fireEvent.keyDown(draft, { key: "a" });
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    view.unmount();

    // Brought back, also after a push, what you handled stays handled.
    const pushed = { ...pull(1), head: "def" };
    await open({ claude: running(kept()).claude, inbox: synced([pushed]) });
    expect(chat().getByText("Worth a comment?")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /^Claude's suggestion/ })).toBeNull();
  });

  it("moves to a sheet with what you typed when ⌘\\ hides the rail, and Esc closes it", async () => {
    const { claude } = running();
    await open({ claude });
    box().focus();
    fireEvent.change(box(), { target: { value: "Why this?" } });
    fireEvent.keyDown(box(), { key: "\\", metaKey: true });
    const sheet = screen.getByRole("region", { name: "Ask Claude about this PR" });
    expect(sheet.contains(box())).toBe(true);
    expect(box().value).toBe("Why this?");
    await waitFor(() => expect(document.activeElement).toBe(box()));
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Ask Claude about this PR" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Ask Claude/ }));
    expect(box().value).toBe("Why this?");
  });

  it("stops an answer, says when one failed, and takes no question while the session is stopped", async () => {
    const { claude, agent, starts, say } = running();
    const view = await open({ claude });
    ask("Is it safe?");
    starts();
    fireEvent.click(chat().getByRole("button", { name: "Stop" }));
    expect(agent.interrupt).toHaveBeenCalled();
    say({ type: "RUN_ERROR", message: "Overloaded" });
    expect(chat().getByRole("alert").textContent).toContain("Overloaded");
    view.rerender(<ReviewSession {...base(1)} claude={claude} stopped="" />);
    expect(box().disabled).toBe(true);
    expect(chat().getByText("Is it safe?")).toBeTruthy();
  });

  it("can still be asked when the changes couldn't be read", async () => {
    const { claude, agent } = running();
    render(<ReviewSession {...base(1)} claude={claude} diff={() => Promise.reject(new Error("Other content"))} />);
    await screen.findByText(/Couldn't read the changes/);
    fireEvent.keyDown(await review(1), { key: "l", metaKey: true });
    await waitFor(() => expect(document.activeElement).toBe(box()));
    ask("What does it do?");
    expect(agent.send).toHaveBeenCalled();
  });

  it("shows a reply to a surface and a picture in words, not as Claude got them", async () => {
    const said = (id: string, parts: UIMessage["parts"]): UIMessage => ({ id, role: "user", parts });
    const { claude } = running([
      said("u1", [{ type: "text", content: 'reply "layout-1" {\n  pick "wide"\n}' }]),
      { id: "a1", role: "assistant", parts: [{ type: "text", content: "Wide it is." }] },
      said("u2", [{ type: "text", content: "" }]),
      { id: "a2", role: "assistant", parts: [{ type: "text", content: "I see it." }] },
    ]);
    await open({ claude });
    expect(chat().getByText("Your pick on layout-1")).toBeTruthy();
    expect(chat().getByText("wide")).toBeTruthy();
    expect(chat().queryByText(/^reply/)).toBeNull();
    expect(chat().getByText("A picture")).toBeTruthy();
  });

  it("lists what its session committed once the turn ends, and pushes up to the commit it lists", async () => {
    const { claude, starts, writes, ends } = running();
    const { onStart, ...rest } = base(1);
    const nope = () => Promise.reject(new Error("not part of this test"));
    let fix = { head: "c1", ahead: ["Widen the column"], behind: 0 };
    const push = vi.fn(async () => undefined);
    render(
      <OwnPull
        {...rest}
        unpushed={null}
        times={1}
        onArchive={vi.fn()}
        inbox={synced([{ ...pull(1), group: "yours" }])}
        claude={claude}
        stopped={null}
        onStart={onStart}
        asReviewer={false}
        thread={null}
        yours={{
          ...{ fix: nope, reply: nope, push, bringIn: nope, askReReview: nope, suggest: async () => [] },
          fixState: async () => fix,
          seen: async () => undefined,
          read: async () => undefined,
          ringOf: () => null,
          onOpenSession: vi.fn(),
        }}
      />,
    );
    const side = within(await screen.findByRole("region", { name: "Push" }));
    expect(await side.findByRole("button", { name: "Push 1 commit" })).toBeTruthy();
    act(() => claude.sendChat("Fix the typo too"));
    starts();
    writes("It is fixed.");
    fix = { head: "c2", ahead: ["Widen the column", "Fix the typo"], behind: 0 };
    ends();
    fireEvent.click(await side.findByRole("button", { name: "Push 2 commits" }));
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), "c2");
  });

  it("talks to the session of your own pull request, which also edits, asks you and can stop", async () => {
    const { claude, agent, starts, say, card } = running();
    const { onStart, ...rest } = base(1);
    const nope = () => Promise.reject(new Error("not part of this test"));
    const fixState = vi.fn(async () => ({ head: "c1", ahead: ["Widen the column"], behind: 0 }));
    const onArchive = vi.fn();
    const own = (stopped: string | null, over: Partial<ComponentProps<typeof OwnPull>> = {}) => (
      <OwnPull
        {...rest}
        unpushed={null}
        times={1}
        onArchive={onArchive}
        inbox={synced([{ ...pull(1), group: "yours" }])}
        claude={claude}
        stopped={stopped}
        onStart={onStart}
        asReviewer
        thread={null}
        yours={{
          ...{ fix: nope, reply: nope, push: nope, bringIn: nope, askReReview: nope, suggest: nope },
          fixState,
          seen: async () => undefined,
          read: async () => undefined,
          ringOf: () => null,
          onOpenSession: vi.fn(),
        }}
        {...over}
      />
    );
    const view = render(own(null));
    openFiles();
    await within(await review(1)).findByRole("article", { name: "package.json" });
    expect(document.querySelector(".kd-keys-bar")?.textContent).toContain("ask Claude");
    // Files shows the pushed commit, and Claude reads its own.
    expect(await screen.findByText("Its session has 1 commit you haven't pushed.")).toBeTruthy();
    fireEvent.keyDown(await review(1), { key: "l", metaKey: true });
    await waitFor(() => expect(document.activeElement).toBe(box()));
    ask("Rename it?");
    expect(agent.send).toHaveBeenCalled();
    starts();
    say(
      { type: "TOOL_CALL_START", toolCallId: "e", toolCallName: "Bash" },
      { type: "TOOL_CALL_END", toolCallId: "e", input: { command: "npm test" } },
    );
    expect(chat().getByText("Claude is working on the branch.")).toBeTruthy();
    card("approval");
    expect(chat().getByText("Claude waits for your answer in the session.")).toBeTruthy();
    view.rerender(own("Out of memory"));
    expect(box().disabled).toBe(true);
    expect(screen.getByText(/Out of memory/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    // Completed: what its session never pushed, and where that is.
    view.rerender(own(null, { inbox: synced([]), ended: "completed", unpushed: { commits: 2, files: 1 } }));
    expect(screen.getByText(/^It was completed/)).toBeTruthy();
    expect(screen.getByText(/2 commits not pushed, 1 changed file not committed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Archive/ }));
    expect(onArchive).toHaveBeenCalledWith("1");
  });
});
