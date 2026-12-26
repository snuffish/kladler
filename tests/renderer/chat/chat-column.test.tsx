// @vitest-environment jsdom

import type { SubagentInfo } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { cloneElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatSlotProps } from "../../../src/renderer/session/types.js";
import type { Land } from "../../../src/renderer/window/route.js";
import "../../helpers/setup-ui-sdk.js";
import type { HandoffLink } from "../../../src/main/plans/handoffs.js";
import type { PhaseDone } from "../../../src/main/plans/phase-checks.js";
import { ChatColumn, type ChatColumnProps, type WatchWaits } from "../../../src/renderer/chat/ChatColumn.js";
import { withFiles } from "../../../src/renderer/chat/files.js";

afterEach(cleanup);

const agent: SubagentInfo = {
  id: "task1",
  toolUseId: "call1",
  parentId: null,
  description: "Find auth code",
  agentType: "Explore",
  prompt: null,
  status: "running",
  background: false,
  startedAt: Date.now(),
  endedAt: null,
  tokens: null,
  toolUses: 0,
  summary: null,
  result: null,
  steps: [],
  droppedSteps: 0,
};

/** Claude's call that asked the agent. */
const asking = {
  type: "tool-call" as const,
  id: "call1",
  name: "Agent",
  arguments: "",
  input: { description: "Find auth code" },
  state: "input-complete" as const,
};

const approval = { id: "a", kind: "approval" as const, tool: "Edit", detail: "src/app.ts", rule: null };

/** What the window gives an empty session; these chats have messages, so nothing reads the folder. */
const empty = { cwd: "/r", read: vi.fn(), onReview: vi.fn(), onContinue: vi.fn() };

function column(
  props: Partial<
    ChatSlotProps & {
      handoff: HandoffLink;
      land: Land | null;
      onLanded: () => void;
      askPhase: (question: string) => Promise<string>;
      onItsOwn: boolean;
      onKeep: () => void;
      archiving: ReactNode;
      watchPhases: (fn: (done: PhaseDone | null) => void) => () => void;
      watchWaits: WatchWaits;
    }
  > = {},
) {
  const handlers = {
    setDraft: vi.fn(),
    send: vi.fn(),
    sendBeside: vi.fn(),
    stop: vi.fn(),
    attach: vi.fn(),
    removeAttachment: vi.fn(),
    replaceAttachment: vi.fn(),
    answer: vi.fn(),
    onReview: vi.fn(),
    onOpenHandoff: vi.fn(),
    askPhase: vi.fn(),
    onWriteHandoff: vi.fn(),
    onReviewPlan: vi.fn(),
    onItsOwn: false,
    onStop: vi.fn(),
    watchPhases: vi.fn(() => () => {}),
    follow: { watch: () => () => {}, link: vi.fn(), move: vi.fn(), answer: vi.fn() },
    watchWaits: vi.fn(() => () => {}),
  };
  const view = (
    <ChatColumn
      messages={[
        { id: "u1", role: "user", parts: [{ type: "text", content: "Map this folder" }] },
        { id: "a1", role: "assistant", parts: [asking] },
      ]}
      busy={false}
      working={false}
      errors={[]}
      queued={[]}
      sendQueuedNow={vi.fn()}
      deleteQueued={vi.fn()}
      live={true}
      loaded={true}
      visible
      stopped={false}
      starting={false}
      draft="next"
      rewind={undefined}
      commands={[]}
      history={[]}
      attachments={[]}
      focusSignal={0}
      cards={[
        { id: "t", kind: "trust", cwd: "/r", settings: { files: [], hooks: [], mcpServers: [], unreadable: [] } },
        approval,
        {
          id: "q",
          kind: "question",
          questions: [{ question: "Which page first?", header: "Page", multiSelect: false, options: [] }],
        },
      ]}
      subagents={{ list: [agent], stop: vi.fn(), note: vi.fn(), noteSent: null, overlay: (c) => c }}
      empty={empty}
      handoff={undefined}
      {...handlers}
      {...props}
    />
  );
  const { rerender } = render(view);
  return { ...handlers, again: (next: Partial<ChatColumnProps>) => rerender(cloneElement(view, next)) };
}
const box = () => screen.getByLabelText("Message Claude") as HTMLTextAreaElement;

const done: PhaseDone = {
  phase: 2,
  name: "Payment service",
  plan: null,
  file: "plan.md",
  ticked: true,
  tests: null,
  uncommitted: 0,
  pull: null,
  tokens: null,
};

describe("ChatColumn", () => {
  it("offers an approval's Review this turn, which asks for the session's Review tab", () => {
    const { onReview } = column({ cards: [approval] });
    fireEvent.click(screen.getByRole("button", { name: "Review this turn" }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("shows the conversation with its cards, the subagents and the draft, and sends it", () => {
    const { send } = column();
    for (const text of ["Map this folder", "Load this folder's settings?", "Find auth code"]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(box().value).toBe("next");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledWith("next");
  });

  it("shows the oldest card alone in the band, says how many more wait, and moves on once it is answered", () => {
    const trust = { files: [], hooks: [], mcpServers: [], unreadable: [] };
    column({ cards: [approval, { id: "t", kind: "trust", cwd: "/r", settings: trust }, { id: "c", kind: "compact" }] });
    expect(screen.getByRole("region", { name: "Approve Edit?" }).textContent).toContain("2 more waiting");
    expect(screen.queryByText("Load this folder's settings?")).toBeNull();
    cleanup();
    column({ cards: [{ id: "t", kind: "trust", cwd: "/r", settings: trust }] });
    expect(screen.getByRole("region", { name: "Load this folder's settings?" }).textContent).not.toContain(
      "more waiting",
    );
  });

  it("answers each kind of card from the band", () => {
    const { answer } = column({ cards: [approval] });
    fireEvent.click(screen.getByRole("button", { name: "Deny…" }));
    expect(screen.getByRole("region", { name: "Deny Edit" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Deny/ }));
    expect(answer).toHaveBeenCalledWith("a", { decision: "deny", note: "" });
    cleanup();
    const options = [
      { label: "Leave them", description: "" },
      { label: "Correct them", description: "" },
    ];
    const question = { question: "Old receipts?", header: "Receipts", multiSelect: false, options };
    const asked = column({ cards: [{ id: "q", kind: "question", questions: [question] }] });
    const group = screen.getByRole("group", { name: "Old receipts?" });
    expect(group.textContent).toContain("Claude has a questionReceipts");
    expect(document.querySelector("[data-line]")).toBeTruthy();
    // 1 to 9 pick an option in Needs you only, so the chat shows no numbers and takes no digit.
    expect(group.querySelectorAll(".kd-option .kd-kbd")).toHaveLength(0);
    fireEvent.keyDown(window, { key: "1" });
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Leave them" }).checked).toBe(false);
    fireEvent.click(screen.getByRole("radio", { name: "Leave them" }));
    fireEvent.keyDown(screen.getByRole("radio", { name: "Leave them" }), { key: "Enter", metaKey: true });
    expect(asked.answer).toHaveBeenCalledWith("q", { answers: { "Old receipts?": "Leave them" } });
    cleanup();
    column({ cards: [{ id: "q", kind: "question", questions: [question], coordinator: true }] });
    const own = screen.getByRole("group", { name: "Old receipts?" });
    expect(own.textContent).toContain("The coordinator has a questionReceipts");
    // What you want instead goes in the box, which keeps its whole height for it.
    expect(document.querySelector("[data-line]")).toBeNull();
    cleanup();
    const compact = column({ cards: [{ id: "c", kind: "compact" }] });
    fireEvent.click(screen.getByRole("button", { name: "Write handoff" }));
    expect(compact.answer).toHaveBeenCalledWith("c", { compact: false });
    expect(compact.onWriteHandoff).toHaveBeenCalled();
  });

  it("shows Phase done in the band, after what waits, until a way on is picked", () => {
    let push: (d: PhaseDone | null) => void = () => {};
    const watchPhases = (fn: (d: PhaseDone | null) => void) => {
      push = fn;
      return () => {};
    };
    const { send } = column({ cards: [], watchPhases });
    expect(screen.queryByRole("region", { name: /is done$/ })).toBeNull();
    act(() => push(done));
    expect(screen.getByRole("region", { name: "Phase 2 · Payment service is done" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep going here" }));
    expect(screen.queryByRole("region", { name: /is done$/ })).toBeNull();
    // The session starts on another plan's phase 2, whose card isn't the one put away.
    act(() => push(null));
    act(() => push(done));
    expect(screen.getByRole("region", { name: "Phase 2 · Payment service is done" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep going here" }));
    act(() => push({ ...done, phase: 3, name: "Checkout UI" }));
    fireEvent.click(screen.getByRole("button", { name: "Compact instead" }));
    expect(send).toHaveBeenCalledWith("/compact");
    expect(screen.queryByRole("region", { name: /is done$/ })).toBeNull();
    cleanup();
    const { onReviewPlan } = column({ cards: [], watchPhases });
    act(() => push({ ...done, plan: "Checkout rewrite" }));
    fireEvent.click(screen.getByRole("button", { name: /^Review the changes/ }));
    expect(onReviewPlan).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: /is done$/ })).toBeNull();
    // The plan got another phase, so there is something to hand off to again.
    act(() => push(done));
    expect(screen.getByRole("button", { name: /^Write the handoff/ })).toBeTruthy();
    cleanup();
    column({ cards: [approval], watchPhases });
    act(() => push(done));
    expect(screen.getByRole("region", { name: "Approve Edit?" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: /is done$/ })).toBeNull();
  });

  it("folds the turn you are scrolled up in when you pick Compact instead", () => {
    const size = vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(2000);
    const box = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 600));
    let push: (done: PhaseDone | null) => void = () => {};
    const watchPhases = (fn: typeof push) => {
      push = fn;
      return () => {};
    };
    const messages = ["u1", "u2"].map((id) => ({
      id,
      role: "user" as const,
      parts: [{ type: "text" as const, content: id }],
    }));
    const { again } = column({ cards: [], messages: messages.slice(0, 1), watchPhases });
    act(() => push(done));
    fireEvent.scroll(document.querySelector(".kd-chat") as Element);
    fireEvent.click(screen.getByRole("button", { name: "Compact instead" }));
    again({ messages });
    expect(document.querySelector(".kd-fold")?.getAttribute("aria-expanded")).toBe("false");
    size.mockRestore();
    box.mockRestore();
  });

  it("says on your side of the turn that Claude waits for you, since when and what for", () => {
    const waits = new Map([["a", Date.now() - 5 * 60_000]]);
    const watchWaits: WatchWaits = (fn) => {
      fn(waits, new Set());
      return () => {};
    };
    const bash = { ...approval, tool: "Bash" };
    column({ cards: [bash], busy: true, watchWaits });
    const side = screen.getByText("Waiting for you").closest(".kd-turn-mine");
    expect(side?.textContent).toContain("Waiting for you5 min, to run a command");
    expect(screen.getByRole("region", { name: "Approve Bash?" }).textContent).toContain(
      "Claude is waiting for you5 min",
    );
    cleanup();
    column({ cards: [], busy: true, working: true });
    expect(screen.queryByText("Waiting for you")).toBeNull();
  });

  it("keeps the whole message box under a proposal, where you say what you want instead", () => {
    const line = () => box().closest("[data-line]");
    column({ cards: [approval], draft: "" });
    expect(line()).not.toBeNull();
    cleanup();
    const waits = { id: "p", kind: "proposal" as const, folder: "/r", mode: null, model: null, sessions: [] };
    // Needs you holds your Start for as long as you can undo it there.
    let hold: (held: ReadonlySet<string>) => void = () => {};
    const watchWaits: WatchWaits = (fn) => {
      hold = (held) => fn(new Map(), held);
      return () => {};
    };
    column({ cards: [waits], draft: "", busy: true, watchWaits });
    expect(line()).toBeNull();
    const buttons = () => screen.getAllByRole<HTMLButtonElement>("button", { name: /^(Edit a brief|Start 0)/ });
    expect(buttons().map((b) => b.disabled)).toEqual([false, false]);
    act(() => hold(new Set(["p"])));
    expect(buttons().map((b) => b.disabled)).toEqual([true, true]);
    expect(screen.getByText(/^You started this from Needs you/)).toBeTruthy();
    expect(screen.getByText("with a proposal", { exact: false }).closest(".kd-turn-mine")).not.toBeNull();
  });

  it("says with what you send that Needs you holds your answer to the card", () => {
    let hold: (held: ReadonlySet<string>) => void = () => {};
    const watchWaits: WatchWaits = (fn) => {
      hold = (held) => fn(new Map(), held);
      return () => {};
    };
    const { send } = column({ cards: [approval], watchWaits });
    fireEvent.keyDown(box(), { key: "Enter" });
    act(() => hold(new Set([approval.id])));
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send.mock.calls).toEqual([["next"], ["next", true]]);
  });

  it("answers a card with its id", () => {
    const { answer } = column();
    fireEvent.click(screen.getByRole("button", { name: /^Trust and load/ }));
    expect(answer).toHaveBeenCalledWith("t", { trusted: true });
  });

  it("stops the turn on Escape only while Claude works", () => {
    const idle = column();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(idle.stop).not.toHaveBeenCalled();
    cleanup();
    const busy = column({ busy: true });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(busy.stop).toHaveBeenCalled();
    cleanup();
    // While Archive asks, Esc is its Keep it, also from the message box.
    const onKeep = vi.fn();
    const asked = column({ busy: true, working: true, onKeep, archiving: <p>Archive it anyway?</p> });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(onKeep).toHaveBeenCalledOnce();
    expect(asked.stop).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Stop" }).querySelector("kbd")).toBeNull();
    expect(screen.getByText("Archive it anyway?")).toBeTruthy();
  });

  it("takes no input while the session isn't live", () => {
    column({ live: false });
    expect(box().disabled).toBe(true);
  });

  it("says which handoff a session started from, and opens it", () => {
    const at = Date.now() - 3 * 60_000;
    const handoff = { file: "/w/docs/handoffs/checkout-rewrite/2-to-3.md", phase: 2, tokens: 2100, from: "s", at };
    const { onOpenHandoff } = column({ handoff });
    expect(screen.getByText("Started from the phase 2 handoff")).toBeTruthy();
    expect(screen.getByText("2-to-3.md · 2.1k tokens · from session 2, 3m ago")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpenHandoff).toHaveBeenCalledTimes(1);
  });

  describe("Ask phase N", () => {
    const handoff = { file: "/w/docs/handoffs/c/2-to-3.md", phase: 2, tokens: 2100, from: "s2", at: Date.now() };
    const ask = (question: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Ask phase 2" }));
      fireEvent.change(screen.getByLabelText("Question for phase 2"), { target: { value: question } });
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    };

    it("asks the earlier phase and adds exactly the question and its answer to this chat", async () => {
      const askPhase = vi.fn(async () => "Three: card_declined, requires_action and network.");
      const { send } = column({ handoff, askPhase });
      ask("  Which error kinds can confirm() throw? ");
      expect(askPhase).toHaveBeenCalledWith("Which error kinds can confirm() throw?");
      await screen.findByText("Three: card_declined, requires_action and network.");
      expect(screen.getByText("a fork · session 2 stays as it was")).toBeTruthy();
      const turns = document.querySelectorAll(".kd-chat > .kd-turn");
      const asked = screen.getByRole("region", { name: "Answer from phase 2" });
      expect([...turns].indexOf(asked)).toBe(turns.length - 2);
      expect(asked.querySelector(".kd-turn-mine")?.textContent).toContain("Which error kinds can confirm() throw?");
      expect(asked.querySelector(".kd-turn-claude")?.textContent).toContain("Three: card_declined");
      fireEvent.click(screen.getByRole("button", { name: "Add to this chat" }));
      expect(send).toHaveBeenCalledWith(
        "I asked phase 2's session: Which error kinds can confirm() throw?\n\n" +
          "Phase 2 answered: Three: card_declined, requires_action and network.",
      );
      expect(screen.queryByRole("region", { name: "Answer from phase 2" })).toBeNull();
    });

    it("drops the answer on Dismiss without sending anything", async () => {
      const { send } = column({ handoff, askPhase: async () => "Only network." });
      ask("Which is retried?");
      fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
      expect(screen.queryByRole("region", { name: "Answer from phase 2" })).toBeNull();
      expect(send).not.toHaveBeenCalled();
    });

    it("shows why the fork failed, and asks again on Try again", async () => {
      const askPhase = vi
        .fn()
        .mockRejectedValueOnce(new Error("Claude Code isn't signed in"))
        .mockResolvedValue("Yes.");
      column({ handoff, askPhase });
      ask("Done?");
      expect((await screen.findByRole("alert")).textContent).toBe("Claude Code isn't signed in");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.getByText("Yes.")).toBeTruthy());
      expect(askPhase).toHaveBeenLastCalledWith("Done?");
    });
  });

  it("offers Stop and Edit only on a phase started on its own", () => {
    const handoff = { file: "/w/docs/handoffs/c/2-to-3.md", phase: 2, tokens: 2100, from: "s2", at: Date.now() };
    const { onStop } = column({ handoff, onItsOwn: true });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onStop).toHaveBeenLastCalledWith(true);
    cleanup();
    column({ handoff });
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  describe("when you come to write in it", () => {
    const land = "message";
    /** What was put off to after the draw. */
    const drawn = () => act(async () => undefined);

    it("has the caret at the end of its message box once Claude takes one", async () => {
      const onLanded = vi.fn();
      const { again } = column({ land, onLanded, live: false });
      await drawn();
      again({ live: true, starting: true });
      await drawn();
      expect([document.activeElement, onLanded.mock.calls]).toEqual([document.body, []]);
      again({ live: true });
      await drawn();
      expect(document.activeElement).toBe(box());
      expect(box().selectionStart).toBe("next".length);
      expect(onLanded).toHaveBeenCalledOnce();
    });

    it.each<[string, () => boolean]>([
      ["a key", () => fireEvent.keyDown(document.body, { key: "j" })],
      ["a click", () => fireEvent.pointerDown(document.body)],
    ])("leaves you where %s puts you before that", async (_what, press) => {
      const onLanded = vi.fn();
      const { again } = column({ land, onLanded, live: false });
      press();
      expect(onLanded).toHaveBeenCalledOnce();
      again({ live: true, land: null });
      await drawn();
      expect(document.activeElement).toBe(document.body);
    });
  });

  it("shows no banner for a session that didn't start from a handoff", () => {
    column();
    expect(screen.queryByText(/Started from the phase/)).toBeNull();
  });

  it("opens path:line links in Claude's reply via bridge().review.open using the stage's data-session and surfaces errors", async () => {
    const open = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Antigravity not found"));
    const prev = (window as unknown as { moonvane?: unknown }).moonvane;
    (window as unknown as { moonvane?: unknown }).moonvane = { review: { open } };
    try {
      render(
        <div data-session="sess-7">
          <ChatColumn
            messages={[
              {
                id: "a1",
                role: "assistant",
                parts: [{ type: "text", content: "Updated `src/main.ts:42` and README.md:5.\n\nTests pass." }],
              },
            ]}
            busy={false}
            working={false}
            errors={[]}
            queued={[]}
            sendQueuedNow={vi.fn()}
            deleteQueued={vi.fn()}
            live={true}
            loaded={true}
            visible
            stopped={false}
            starting={false}
            draft=""
            rewind={undefined}
            commands={[]}
            history={[]}
            attachments={[]}
            focusSignal={0}
            cards={[]}
            subagents={{ list: [], stop: vi.fn(), note: vi.fn(), noteSent: null, overlay: (c) => c }}
            handoff={undefined}
            setDraft={vi.fn()}
            send={vi.fn()}
            sendBeside={vi.fn()}
            stop={vi.fn()}
            attach={vi.fn()}
            removeAttachment={vi.fn()}
            replaceAttachment={vi.fn()}
            answer={vi.fn()}
            onReview={vi.fn()}
            empty={empty}
            onOpenHandoff={vi.fn()}
            askPhase={vi.fn()}
            onWriteHandoff={vi.fn()}
            onReviewPlan={vi.fn()}
            onItsOwn={false}
            onStop={vi.fn()}
            watchPhases={vi.fn(() => () => {})}
            follow={{ watch: () => () => undefined, link: vi.fn(), move: vi.fn(), answer: vi.fn() }}
            watchWaits={vi.fn(() => () => {})}
          />
        </div>,
      );
      const first = await screen.findByRole("button", { name: "Open src/main.ts line 42 in Antigravity" });
      fireEvent.click(first);
      expect(open).toHaveBeenCalledWith("sess-7", "src/main.ts", 42);

      const second = screen.getByRole("button", { name: "Open README.md line 5 in Antigravity" });
      fireEvent.click(second);
      expect(open).toHaveBeenCalledWith("sess-7", "README.md", 5);
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe("Couldn't open README.md in Antigravity: Antigravity not found");
      expect(alert.previousElementSibling?.contains(second)).toBe(true);
    } finally {
      (window as unknown as { moonvane?: unknown }).moonvane = prev;
    }
  });
});

describe("attached files", () => {
  const holder = window as unknown as { moonvane?: unknown };
  let prev: unknown;
  beforeEach(() => {
    prev = holder.moonvane;
    // A file from a web page has no path on disk.
    holder.moonvane = { filePath: (f: File) => (f.name === "page.html" ? "" : `/work/${f.name}`) };
  });
  afterEach(() => {
    holder.moonvane = prev;
  });
  const file = (name: string) => new File(["abc"], name, { type: "text/plain" });
  const pick = (...files: File[]) => fireEvent.change(screen.getByLabelText("Files to attach"), { target: { files } });
  const chips = () => [...document.querySelectorAll(".kd-composer .kd-file-chip-name")].map((c) => c.textContent);

  it("attaches picked files once each, says why one can't go, and sends their paths with the words", async () => {
    const { send } = column({ cards: [] });
    expect(screen.getByRole("button", { name: "Attach files" })).toBeTruthy();
    pick(file("build.log"), file("notes.md"));
    await waitFor(() => expect(chips()).toEqual(["build.log", "notes.md"]));
    expect(screen.getAllByText("3 B")).toHaveLength(2);
    pick(file("build.log"), file("page.html"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "page.html isn't a file on disk, so Claude can't read it.",
    );
    expect(chips()).toEqual(["build.log", "notes.md"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove notes.md" }));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send).toHaveBeenCalledWith(withFiles("next", ["/work/build.log"]));
    expect(chips()).toEqual([]);
  });

  it("attaches dropped files that aren't images by their paths", async () => {
    const { attach } = column({ cards: [] });
    const frame = box().closest(".kd-composer") as HTMLElement;
    fireEvent.drop(frame, { dataTransfer: { files: [file("spec.pdf")] } });
    await waitFor(() => expect(chips()).toEqual(["spec.pdf"]));
    expect(attach).not.toHaveBeenCalled();
  });

  it("puts a rewound message's files back in the box, and shows a sent message's files under its words", async () => {
    const { setDraft, again } = column({
      cards: [],
      messages: [{ id: "u1", role: "user", parts: [{ type: "text", content: withFiles("Look", ["/work/spec.pdf"]) }] }],
    });
    expect(screen.getByRole("list", { name: "Files" }).textContent).toBe("spec.pdf");
    expect(screen.queryByText(/read them as you need them/)).toBeNull();
    again({ draft: withFiles("Again", ["/work/spec.pdf"]) });
    expect(setDraft).toHaveBeenCalledWith("Again");
    await waitFor(() => expect(chips()).toEqual(["spec.pdf"]));
  });
});
