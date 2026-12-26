// @vitest-environment jsdom
import { type Card, EMPTY_USAGE, SAID_FLAG, STEERED_FLAG, TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { clockTime } from "../../../src/renderer/clock.js";
import { SessionChat, type StoppableViews } from "../../../src/renderer/session/SessionChat.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { ChatSlotProps } from "../../../src/renderer/session/types.js";
import { NOTES } from "../../../src/shared/copied.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const AT = new Date(2026, 11, 23, 13, 45).getTime();
const you = (id: string, metadata: object): UIMessage => ({
  ...{ id, role: "user", parts: [{ type: "text", content: "Rebase it" }] },
  metadata,
});
const claude: UIMessage = { id: "a", role: "assistant", parts: [{ type: "text", content: "On it." }] };
const approval: Card = { id: "c", kind: "approval", tool: "Edit", detail: "src/app.ts", rule: null };
const gone: Partial<SessionInfo> = {
  ...{ state: "stopped", stoppedAt: AT, exitCode: 137, error: "claude exited with code 137", turns: 14 },
};

function chat(info: Partial<SessionInfo>, turn: TurnInfo, more: Partial<ChatSlotProps> = {}) {
  let sessions: SessionSnapshot[] = [];
  const list = (next: Partial<SessionInfo>) => {
    sessions = [
      {
        info: { id: "1", cwd: "/work/shop-web", state: "running", startedAt: AT, ...next },
        ...{ connected: false, unreachable: false, ring: "idle", status: "Stopped", since: AT, usage: EMPTY_USAGE },
        ...{ approval: null, card: null, proposes: null, settings: null, starting: false },
      },
    ];
  };
  list(info);
  let changed: () => void = () => undefined;
  const startAgain = vi.fn<StoppableViews["startAgain"]>(async () => undefined);
  const makeFolder = vi.fn<StoppableViews["makeFolder"]>(async () => undefined);
  const onArchive = vi.fn();
  const on = { setDraft: vi.fn(), send: vi.fn(), sendBeside: vi.fn(), removeAttachment: vi.fn() };
  render(
    <SessionChat
      {...{ messages: [you("u", { [TURN_FLAG]: turn }), claude], busy: false, working: false, errors: [], queued: [] }}
      {...{
        sendQueuedNow: vi.fn(),
        deleteQueued: vi.fn(),
        live: false,
        loaded: true,
        visible: true,
        stopped: false,
        starting: false,
      }}
      {...{ draft: "Go on", rewind: undefined, commands: [], history: [], attachments: [], focusSignal: 0, cards: [] }}
      {...{ stop: vi.fn(), attach: vi.fn(), replaceAttachment: vi.fn(), answer: vi.fn(), ...on }}
      subagents={{ list: [], stop: vi.fn(), note: vi.fn(), noteSent: null, overlay: (c) => c }}
      {...more}
      id="1"
      views={{
        subscribe: (fn) => {
          changed = fn;
          return () => undefined;
        },
        getSnapshot: () => sessions,
        startAgain,
        makeFolder,
      }}
      onArchive={onArchive}
      empty={{ cwd: "/work/shop-web", read: vi.fn(), onReview: vi.fn(), onContinue: vi.fn() }}
      handoff={undefined}
      onReview={vi.fn()}
      onReviewPlan={vi.fn()}
      onOpenHandoff={vi.fn()}
      askPhase={vi.fn()}
      onWriteHandoff={vi.fn()}
      onItsOwn={false}
      onStop={vi.fn()}
      watchPhases={() => () => undefined}
      watchWaits={() => () => undefined}
      follow={{ watch: () => () => undefined, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
    />,
  );
  const now = (next: Partial<SessionInfo>) =>
    act(() => {
      list(next);
      changed();
    });
  return { ...on, startAgain, makeFolder, onArchive, now };
}

const band = () => [...document.querySelectorAll(".kd-ended-error :is(h4, p)")].map((el) => el.textContent);
const state = () => document.querySelector(".kd-turn-state")?.textContent;
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;

describe("the chat of a session that stopped", () => {
  it("says why and what it left on top of the turn it cut short, with no card of its process, and starts it again", async () => {
    const left = { workLeft: { commits: 0, files: 3 }, branch: { name: "lanes/4215-report-export", pushed: false } };
    const { startAgain } = chat({ ...gone, ...left }, { startedAt: AT - 60_000 }, { cards: [approval] });
    expect(band()).toEqual([
      "The session's process ended.",
      "claude exited with code 137",
      "Your files are as Claude left them: 3 files not committed in lanes/4215-report-export.",
    ]);
    expect(state()).toBe(`Ended with an error${clockTime(AT, Date.now())}, after 14 turns`);
    expect(document.querySelector(".kd-turn[data-turn='u'] .kd-ended-error")).toBeTruthy();
    expect(screen.queryByText(/waiting for you/)).toBeNull();
    fireEvent.keyDown(window, { key: "r" });
    await waitFor(() => expect(startAgain).toHaveBeenCalledExactlyOnceWith("1", undefined));
  });

  it("leaves a turn that was done as it is, with the band after it, and takes the band away once it runs", () => {
    const { now } = chat({}, { startedAt: AT - 60_000, endedAt: AT, end: "done" });
    expect(band()).toEqual([]);
    now(gone);
    expect(band()[2]).toBe("Your files are as Claude left them.");
    expect(state()).toMatch(/^Done/);
    expect(document.querySelector(".kd-turn-tail .kd-ended-error")).toBeTruthy();
    now({ state: "starting" });
    expect(band()).toEqual([]);
  });

  it.each<[string, Partial<SessionInfo>, string]>([
    ["it never ran again", { exitCode: undefined, error: "No branch" } as never, "The session didn't start."],
    ["you stopped it", { exitCode: 0, error: undefined } as never, "You stopped the session."],
  ])("says so when %s", (_, more, title) => {
    chat({ ...gone, ...more }, { startedAt: AT, endedAt: AT, end: "done" });
    expect(band()[0]).toBe(title);
  });

  describe("because its folder is gone", () => {
    const place = "worktrees/shop-web-1a2b3c4d/lanes-4215";
    const branch = { name: "lanes/4215", pushed: false };
    const lost: Partial<SessionInfo> = {
      ...{ state: "stopped", stoppedAt: AT, error: "The session's folder is gone.", branch },
      folderGone: { atLaunch: true, lost: { place, commits: 3 } },
    };

    it("says what is left, and makes it again or archives the session", async () => {
      const { makeFolder, startAgain, onArchive } = chat(lost, { startedAt: AT - 60_000 });
      expect(band()).toEqual([
        "This session's folder is gone.",
        place,
        "It was removed outside MoonVane. The branch lanes/4215 still has its 3 commits. What wasn't committed went with the folder.",
      ]);
      expect(state()).toBe(`Its folder is gonesince MoonVane opened at ${clockTime(AT, Date.now())}`);
      fireEvent.click(screen.getByRole("button", { name: /^Archive/ }));
      expect(onArchive).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: /^Make the folder again/ })).toBeTruthy();
      fireEvent.keyDown(window, { key: "r" });
      await waitFor(() => expect(makeFolder).toHaveBeenCalledExactlyOnceWith("1", undefined));
      expect(startAgain).not.toHaveBeenCalled();
    });

    it("says why it couldn't be made again", async () => {
      const { makeFolder } = chat(lost, { startedAt: AT - 60_000 });
      makeFolder.mockRejectedValueOnce(new Error("Its branch is checked out in ~/code/other"));
      fireEvent.keyDown(window, { key: "r" });
      expect(await screen.findByText(/checked out in/)).toBeTruthy();
    });

    it("makes it again for a message, and gives that back with why when it can't", async () => {
      const { makeFolder, send, setDraft } = chat(lost, { startedAt: AT - 60_000 });
      makeFolder.mockRejectedValueOnce(new Error("Its branch is gone since"));
      fireEvent.keyDown(box(), { key: "Enter" });
      await waitFor(() => expect(makeFolder).toHaveBeenCalledExactlyOnceWith("1", { text: "Go on", images: [] }));
      expect(await screen.findByText(/branch is gone since/)).toBeTruthy();
      expect(setDraft).toHaveBeenLastCalledWith("Go on");
      expect(send).not.toHaveBeenCalled();
    });

    it("asks you to put back one that MoonVane can't make, and then starts it", async () => {
      const { makeFolder, startAgain } = chat({ ...lost, folderGone: { lost: null } }, { startedAt: AT - 60_000 });
      expect(band().slice(1)).toEqual([
        "/work/shop-web",
        "It was moved or removed outside MoonVane. Put it back to go on here.",
      ]);
      expect(state()).toBe(`Its folder is gonesince ${clockTime(AT, Date.now())}`);
      fireEvent.click(screen.getByRole("button", { name: /^Start it again/ }));
      await waitFor(() => expect(startAgain).toHaveBeenCalledOnce());
      expect(makeFolder).not.toHaveBeenCalled();
    });
  });

  it("takes a message, which starts it again and stays yours when that fails", async () => {
    const image = { id: "i", mimeType: "image/png" as const, data: "AAAA" };
    const slot = { attachments: [image] as ChatSlotProps["attachments"] };
    const { startAgain, setDraft, removeAttachment, send } = chat(gone, { startedAt: AT }, slot);
    expect(box().disabled).toBe(false);
    startAgain.mockRejectedValueOnce(
      new Error("Error invoking remote method 'session:restart': Error: Session 1 was archived"),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    // So nothing is sent twice, or written over when the start fails.
    expect(box().disabled).toBe(true);
    expect((await screen.findByRole("alert")).textContent).toBe("Session 1 was archived");
    expect(box().disabled).toBe(false);
    expect(setDraft.mock.calls).toEqual([[""], ["Go on"]]);
    expect(removeAttachment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    await waitFor(() => expect(removeAttachment).toHaveBeenCalledExactlyOnceWith("i"));
    const images = [{ mimeType: "image/png", data: "AAAA" }];
    expect(startAgain).toHaveBeenLastCalledWith("1", { text: "Go on", images });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("a note sent now in the chat of a stopped session", () => {
  it("starts it again with the note alone, and comes back in the box when that fails", async () => {
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 50, 10)] as unknown as DOMRectList;
    const { startAgain, setDraft } = chat(gone, { startedAt: AT });
    startAgain.mockRejectedValueOnce(new Error("Session 1 was archived"));
    const line = document.querySelector(".kd-said") as HTMLElement;
    document.getSelection()?.selectAllChildren(line);
    fireEvent.mouseUp(line);
    fireEvent.keyDown(document.body, { key: "q" });
    fireEvent.change(screen.getByRole("textbox", { name: "Your note" }), { target: { value: "Why?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send now/ }));
    const text = `${NOTES}\n\n> ${line.textContent}\n\nWhy?`;
    expect(startAgain).toHaveBeenCalledWith("1", { text, images: [] });
    await waitFor(() => expect(setDraft).toHaveBeenCalledWith(`Go on\n\n${text}`));
  });
});

describe("the chat of a session that asks in it", () => {
  const done: TurnInfo = { startedAt: AT, endedAt: AT, end: "done" };
  const question = "Should I add it?";
  const asks: UIMessage = { ...claude, id: "q", parts: [{ type: "text", content: `It isn't there. ${question}` }] };
  const its = { startedBy: "9", title: "#4215 Report export" };
  const asked = () => ({ question, at: Date.now() - 70_000 });
  const folded = () => document.querySelector(".kd-fold")?.textContent;

  it("says so under your words and in the message box of a coordinator's session, until it is answered", () => {
    const { now } = chat({ ...its, asked: asked() }, done, { live: true, draft: "" });
    expect(state()).toBe("Asked you1 min ago, in the chat");
    expect(box().placeholder).toBe("Reply to #4215");
    now({ ...its, asked: { question, at: Date.now() } });
    expect(state()).toBe("Asked youin the chat");
    now(its);
    expect(state()).toMatch(/^Done/);
    expect(box().placeholder).toBe("Message Claude");
  });

  it("says nothing of it in a session of your own", () => {
    const messages = [you("u", { [TURN_FLAG]: done }), asks, you("v", { [TURN_FLAG]: done }), { ...asks, id: "b" }];
    chat({ asked: asked() }, done, { live: true, messages });
    expect(state()).toMatch(/^Done/);
    expect(box().placeholder).toBe("Message Claude");
    expect(folded()).not.toContain("it asked in the chat");
  });

  it("says on the folded row of a coordinator's session that the turn ended with a question", () => {
    const next = you("v", { [TURN_FLAG]: done });
    chat(its, done, { live: true, messages: [you("u", { [TURN_FLAG]: done }), asks, next, claude] });
    expect(folded()).toContain(" · it asked in the chat");
    cleanup();
    chat(its, done, { live: true, messages: [you("u", { [TURN_FLAG]: done }), claude, next, asks] });
    expect(folded()).not.toContain("it asked in the chat");
    cleanup();
    const cut = { ...done, end: "stopped" } satisfies TurnInfo;
    chat(its, done, { live: true, messages: [you("u", { [TURN_FLAG]: cut }), asks, next, claude] });
    expect(folded()).not.toContain("it asked in the chat");
  });
});

describe("the chat of a session whose coordinator's message you took back", () => {
  const by = { who: "moonvane", label: "taken back", takenBack: AT };
  const done: TurnInfo = { startedAt: AT, endedAt: AT, end: "done" };
  const told = you("t", { [TURN_FLAG]: done, [SAID_FLAG]: by });

  it("says so as the coordinator's, and waits for a word from you", () => {
    chat({}, done, { messages: [told, claude], live: true });
    expect(
      screen.getByRole("heading", { name: `Coordinator · taken back at ${clockTime(AT, Date.now())}` }),
    ).toBeTruthy();
    expect(state()).toBe("Waitingfor a word from you");
  });

  it("doesn't once you wrote to it", () => {
    chat({}, done, { messages: [told, claude, you("u", { [TURN_FLAG]: done }), { ...claude, id: "b" }], live: true });
    expect(state()).toMatch(/^Done/);
    cleanup();
    // While Claude was told so: it goes into that turn, and starts none.
    chat({}, done, { messages: [told, you("u", { [STEERED_FLAG]: true }), claude], live: true });
    expect(state()).toMatch(/^Done/);
  });
});

describe("the chat of a session whose folder another one switched (SS8)", () => {
  const switched = { from: "main", to: "refund-emails", at: Date.now() - 125_000, by: "Refund emails" };
  const says = () => screen.getByText(/^This folder is on/).parentElement?.textContent;

  it("says which branch it is on, who switched it, and when Claude is told", () => {
    chat({ switched }, { startedAt: AT, end: "done" } as TurnInfo);
    expect(says()).toBe(
      "This folder is on refund-emails now, not main. Refund emails switched it 2 min ago. Claude is told with your next message.",
    );
  });

  it("names nobody it doesn't know, and says that a turn under way has it", () => {
    chat({ switched: { ...switched, by: null } }, { startedAt: AT, end: "done" } as TurnInfo, { busy: true });
    expect(says()).toContain("It was switched 2 min ago. Claude has been told.");
  });
});
