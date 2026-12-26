// @vitest-environment jsdom

import type { Discussion, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeedbackView } from "../../../src/renderer/feedback/FeedbackView.js";
import {
  type AskedInChat,
  type Entry,
  type PastAsk,
  quickSurfaceReply,
  summaryOf,
  type Waiting,
} from "../../../src/shared/cards.js";
import {
  askedEntry,
  buildEntry,
  cloudEntries,
  commentEntries,
  decidedEntry,
  mentionEntry,
  planEntry,
  pushEntry,
} from "../../../src/shared/entries.js";
import "../../helpers/setup-ui-sdk.js";
import { NeedsYou as View } from "../../../src/renderer/needs-you/NeedsYou.js";
import { useOutbox } from "../../../src/renderer/needs-you/outbox.js";
import { NEEDS_YOU_START, type NeedsYouAt } from "../../../src/renderer/needs-you/place.js";
import { chatOf, type Go } from "../../../src/renderer/window/route.js";

afterEach(cleanup);

const NOW = Date.UTC(2026, 11, 16, 12);

const trust: Waiting = {
  sessionId: "1",
  since: NOW - 120_000,
  card: {
    id: "t",
    kind: "trust",
    cwd: "/r",
    settings: { files: [".claude/settings.json"], hooks: [], mcpServers: [], unreadable: [] },
  },
};
const approval: Waiting = {
  sessionId: "2",
  since: NOW - 120_000,
  card: { id: "a", kind: "approval", tool: "Bash", detail: "ls", rule: null },
};
const question: Waiting = {
  sessionId: "3",
  since: NOW - 120_000,
  card: {
    id: "q",
    kind: "question",
    questions: [{ question: "Which page first?", header: "Page", multiSelect: false, options: [] }],
  },
};
const name = (id: string) => `session ${id}`;
/** What the keys at the view's foot say. */
const foot = () => [...document.querySelectorAll(".kd-keys-bar-hints > span")].map((h) => h.textContent);
/** The session as you left it. */
const to = (id: string) => ({ view: "session", id });

type ViewProps = Parameters<typeof View>[0];

/** Needs you with the chip held as the window holds it; `onOpen` hears which card is to open, and `open` opens it. */
function NeedsYou({
  open,
  onOpen,
  ...props
}: Pick<ViewProps, "queue" | "sending" | "said" | "sessionName" | "answer" | "undo"> &
  Partial<ViewProps> & { open: string | null; onOpen: (card: string) => void }) {
  const [filter, setFilter] = useState<NeedsYouAt["filter"]>(NEEDS_YOU_START.filter);
  const at = { open, filter };
  return (
    <View
      go={() => undefined}
      onHandOff={() => undefined}
      onNewSession={() => undefined}
      mac
      wrap={false}
      buildsTrouble={null}
      onFix={() => undefined}
      onNotNow={() => undefined}
      onOpenComment={() => undefined}
      onOpenCloud={() => undefined}
      earlier={[]}
      onReopen={() => undefined}
      {...props}
      now={NOW}
      at={at}
      onAt={(change) => {
        const to = change(at);
        setFilter(to.filter);
        if (to.open !== null && to.open !== open) onOpen(to.open);
      }}
    />
  );
}

function view(queue: Waiting[], sending: Waiting[] = []) {
  const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), go: vi.fn() };
  render(<NeedsYou queue={queue} sending={sending} said="" open={null} sessionName={name} {...props} />);
  return props;
}

describe("Needs you", () => {
  it("asks Hand off or compact? for a held compact, and Hand off opens that session's handoff sheet", () => {
    const held: Waiting = { sessionId: "4", since: NOW - 60_000, card: { id: "c", kind: "compact" } };
    const onHandOff = vi.fn();
    const answer = vi.fn();
    render(
      <NeedsYou
        queue={[held]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={answer}
        undo={vi.fn()}
        onHandOff={onHandOff}
      />,
    );
    expect(screen.getByText("Hand off or compact?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Write handoff/ }));
    expect(answer).toHaveBeenCalledWith(held, { compact: false });
    expect(onHandOff).toHaveBeenCalledWith("4");
  });

  it("lists a coordinator's proposal under Approvals, with the sessions it starts, Open, Skip and Start", () => {
    const proposal: Waiting = {
      sessionId: "5",
      since: NOW - 60_000,
      card: {
        ...{ id: "p", kind: "proposal", mode: null, model: null },
        sessions: [
          {
            folder: "/work/shop-web",
            name: "#4211 Date filter",
            brief: "Fix it.",
            branch: "lanes/4211",
            owns: "reports/filters",
          },
        ],
      },
    };
    const { answer, onOpen } = view([proposal, question]);
    expect(screen.getByText(/^Proposal · session 5$/)).toBeTruthy();
    expect(screen.getByText("Fix it.", { exact: false }).textContent).toContain("#4211 Date filter");
    const card = screen.getByRole("region", { name: "Start 1 session?" });
    expect([...card.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Edit a briefE",
      "Open↵",
      "SkipS",
      "Start 1 session⌘↵",
    ]);
    expect(screen.queryByRole("button", { name: /Deny/ })).toBeNull();
    expect(screen.getByText("edit a brief")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    expect(onOpen).toHaveBeenLastCalledWith("q");
    fireEvent.click(screen.getByRole("button", { name: /^Start 1 session/ }));
    expect(answer).toHaveBeenCalledWith(proposal, { start: ["Fix it."] });
    fireEvent.click(screen.getByRole("radio", { name: "Approvals 1" }));
    expect(screen.getByRole("region", { name: "Start 1 session?" })).toBeTruthy();
  });

  it("shows the selected sort order beside the heading", () => {
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), said: "", open: null, sessionName: name };
    const { rerender } = render(<NeedsYou queue={[trust]} sending={[]} order="least-sure" {...props} />);
    expect(screen.getByText("least sure first, then oldest")).toBeTruthy();
    rerender(<NeedsYou queue={[trust]} sending={[]} order="oldest" {...props} />);
    expect(screen.getByText("oldest first")).toBeTruthy();
    expect(screen.queryByText("least sure first, then oldest")).toBeNull();
  });

  it("opens the oldest card and folds the rest to a row that opens it", () => {
    const { onOpen } = view([trust, approval]);
    expect(screen.getByRole("region", { name: "Load this folder's settings?" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Approve Bash?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Approve Bash\?\s*session 2/ }));
    expect(onOpen).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
    expect(onOpen).toHaveBeenLastCalledWith("a");
  });

  it("puts an answer in the outbox", () => {
    const { answer } = view([trust]);
    fireEvent.click(screen.getByRole("button", { name: /Trust and load/ }));
    expect(answer).toHaveBeenCalledWith(trust, { trusted: true });
  });

  it("folds an answer in the outbox to a Sending row that Undo or U takes back", () => {
    const { undo } = view([approval], [trust]);
    expect(screen.getByText("Sending · session 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }));
    fireEvent.keyDown(window, { key: "u" });
    expect(undo.mock.calls).toEqual([["t"], ["t"]]);
  });

  it("leaves U to a sheet open over it, and ignores a held U", () => {
    const undo = vi.fn();
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo, said: "", open: null, sessionName: name };
    const { rerender } = render(<NeedsYou queue={[]} sending={[trust]} covered {...props} />);
    fireEvent.keyDown(window, { key: "u" });
    rerender(<NeedsYou queue={[]} sending={[trust]} {...props} />);
    fireEvent.keyDown(window, { key: "u", repeat: true });
    expect(undo).not.toHaveBeenCalled();
  });

  it("narrows the cards with the filter chips, each with its count", () => {
    const { onOpen } = view([trust, question, approval]);
    expect(screen.getByRole("radio", { name: "All 3" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Questions 1" }));
    expect(screen.getByText("Which page first?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Approve Bash/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Approvals 2" }));
    fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
    expect(onOpen).toHaveBeenLastCalledWith("a");
  });

  it("counts a coordinator's own question as a question, with the coordinator in its head", () => {
    const own: Waiting = { ...question, card: { ...question.card, coordinator: true } as Waiting["card"] };
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), said: "", open: null, sending: [] };
    render(<NeedsYou queue={[own]} sessionName={() => "Coordinator · shop-web"} {...props} />);
    expect(screen.getByRole("radio", { name: "Questions 1" })).toBeTruthy();
    expect(document.querySelector(".kd-needs-card-head")?.textContent).toContain("Question · Coordinator · shop-web");
  });

  it("focuses the filter chips on /", () => {
    view([approval]);
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "All 1" }));
  });

  it("says when the filter hides every card", () => {
    view([approval]);
    fireEvent.click(screen.getByRole("radio", { name: "Questions 0" }));
    expect(screen.getByText("Nothing here. 1 waiting under All.")).toBeTruthy();
  });

  it("opens the next card on J, the previous on K, and skips round on S, but not while typing", () => {
    const onOpen = vi.fn();
    const props = { onOpen, answer: vi.fn(), undo: vi.fn(), sending: [], said: "", sessionName: name };
    render(<NeedsYou queue={[trust, question, approval]} open="a" {...props} />);
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "k" });
    fireEvent.keyDown(window, { key: "s" });
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "k" });
    // A focused option takes no text, so its keys are still shortcuts.
    const option = document.body.appendChild(Object.assign(document.createElement("input"), { type: "radio" }));
    fireEvent.keyDown(option, { key: "s" });
    // In the sidebar's list, j and k walk its rows instead.
    const sidebar = document.body.appendChild(document.createElement("nav"));
    sidebar.dataset.navList = "button";
    fireEvent.keyDown(sidebar.appendChild(document.createElement("button")), { key: "j" });
    expect(onOpen.mock.calls).toEqual([["q"], ["t"], ["t"]]);
  });

  it.each([
    ["allows an approval", approval, { decision: "allow" }],
    ["trusts a folder", trust, { trusted: true }],
  ] as const)("%s with ⌘↵ from anywhere in the window, but not held or on a card just shown", (_, item, answered) => {
    vi.setSystemTime(NOW);
    const { answer } = view([item]);
    expect(screen.getByRole("button", { name: /^(Allow|Trust and load)/ }).textContent).toContain("⌘↵");
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
    vi.setSystemTime(NOW + 500);
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true, repeat: true });
    expect(answer).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
    expect(answer.mock.calls).toEqual([[item, answered]]);
    vi.useRealTimers();
  });

  it("doesn't allow with ⌘↵ while a note says why it is denied, where it denies", () => {
    const { answer } = view([approval]);
    fireEvent.click(screen.getByRole("button", { name: "Deny…" }));
    fireEvent.keyDown(screen.getByLabelText("Why, or what to do instead"), { key: "Enter", metaKey: true });
    expect(answer.mock.calls).toEqual([[approval, { decision: "deny", note: "" }]]);
  });

  it("brings the card J, K or S opens into sight", () => {
    const seen: string[] = [];
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      seen.push(this.className);
    });
    const props = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), sending: [], said: "", sessionName: name };
    const { rerender } = render(<NeedsYou queue={[trust, question, approval]} open="a" {...props} />);
    rerender(<NeedsYou queue={[trust, question, approval]} open="q" {...props} />);
    expect([seen, scrolled.mock.lastCall]).toEqual([["kd-needs-open", "kd-needs-open"], [{ block: "nearest" }]]);
    expect(document.querySelector(".kd-needs-open")?.textContent).toContain("Which page first?");
    scrolled.mockRestore();
  });

  it("names what each card asks for and how long it has waited, and lists the keys at the foot", () => {
    view([trust, { ...question, since: NOW - 3 * 3_600_000 }]);
    expect(screen.getByText("Trust · session 1").nextElementSibling?.textContent).toBe("2m");
    expect(screen.getByRole("button", { name: /^Question\s*Which page first\?\s*session 3 · 3h$/ })).toBeTruthy();
    expect(foot()).toEqual(["JKmove", "⌘↵trust and load", "↵open session", "Sskip"]);
  });

  it("lists a surface that waits under Surfaces, and opens its session from the card or with Enter, as a question does", () => {
    const shot: Waiting = {
      sessionId: "4",
      since: NOW - 11 * 60_000,
      card: {
        ...{ kind: "surface", id: "sc", title: "Account header", slot: "stage", asker: "Main" },
        ...{ confidence: "medium", recommended: null, choices: [], multi: false, openedAt: 0 },
      },
    };
    const go = vi.fn();
    render(
      <NeedsYou
        queue={[question, shot]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        go={go}
      />,
    );
    expect(screen.getByRole("button", { name: /^Surface\s*Account header\s*session 4 · 11m$/ })).toBeTruthy();
    // ↵ opens the open card's session, a question's too; on a button it stays the button's.
    fireEvent.keyDown(screen.getByRole("button", { name: /^Answer/ }), { key: "Enter" });
    expect(go).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go.mock.calls).toEqual([[to("3")]]);
    fireEvent.click(screen.getByRole("button", { name: /^Open/ }));
    expect(go.mock.calls).toEqual([[to("3")], [to("3")]]);
    fireEvent.click(screen.getByRole("radio", { name: "Surfaces 1" }));
    const card = screen.getByRole("region", { name: "Account header" });
    expect(card.textContent).toContain("Main · medium confidence");
    expect(screen.getByText("Surface · session 4").nextElementSibling?.textContent).toBe("11m");
    fireEvent.click(screen.getByRole("button", { name: /^Open in session/ }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go.mock.calls).toEqual(["3", "3", "4", "4"].map((id) => [to(id)]));
  });

  // Issue 717: long titles wrapped inside fixed-height buttons, " (Recommended)" on the end, beside a second primary.
  it("lists a surface's choices as rows, says which is recommended under its title, and picks on a click or 1–9, but not under a sheet", () => {
    const surface = {
      sessionId: "5",
      since: NOW - 3 * 60_000,
      card: {
        kind: "surface",
        id: "pr",
        title: "PR !19654 – reviewer feedback",
        slot: "stage",
        asker: "Main",
        confidence: "medium",
        recommended: "b",
        choices: [
          { id: "b", title: "Path B: merge as pilot, uploads as follow-up" },
          { id: "a", title: "Path A: build uploads in this PR" },
        ],
        multi: false,
        openedAt: 0,
      },
    } satisfies Waiting;
    const { answer } = view([surface]);
    const card = screen.getByRole("region", { name: "PR !19654 – reviewer feedback" });
    const pick = screen.getByRole("button", {
      name: /^Path B: merge as pilot, uploads as follow-up\s*Recommended\s*1$/,
    });
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
    expect(card.textContent).not.toContain("(Recommended)");
    // One primary per card: Accept recommended.
    expect([...card.querySelectorAll("[data-variant=primary]")].map((b) => b.textContent)).toEqual([
      "Accept recommended⇧R",
    ]);
    fireEvent.click(pick);
    const sheet = render(<div role="dialog" />);
    fireEvent.keyDown(window, { key: "1" });
    sheet.unmount();
    fireEvent.keyDown(window, { key: "2" });
    expect(answer.mock.calls).toEqual([
      [surface, { surfaceReply: quickSurfaceReply("pr", "b") }],
      [surface, { surfaceReply: quickSurfaceReply("pr", "a") }],
    ]);

    // One press is a whole answer only when you pick one.
    cleanup();
    const several = { ...surface, card: { ...surface.card, multi: true } };
    const { answer: answerSeveral, go } = view([several]);
    expect(screen.getByText("You can pick more than one, in its session.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Path/ })).toBeNull();
    fireEvent.keyDown(window, { key: "2" });
    expect(answerSeveral).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Open in session/ }));
    expect(go).toHaveBeenCalledExactlyOnceWith(to("5"));
    fireEvent.keyDown(window, { key: "R", shiftKey: true });
    expect(answerSeveral).toHaveBeenCalledExactlyOnceWith(several, { surfaceReply: quickSurfaceReply("pr", "b") });
  });

  it("says when nothing waits, and offers New session to start one", () => {
    const onNewSession = vi.fn();
    render(
      <NeedsYou
        queue={[]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        onNewSession={onNewSession}
      />,
    );
    expect(screen.getByText(/Nothing needs you/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New session⌘N" }));
    expect(onNewSession).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    expect(document.querySelector(".kd-keys-bar")).toBeNull();
  });

  it("lists the asks that left under Earlier, narrowed by the chips, and a row opens its session", () => {
    const past = (id: string, kind: PastAsk["kind"], claudeSession: string | null): PastAsk => ({
      id,
      kind,
      asked: kind === "approval" ? "Approve Bash?" : "Which layout?",
      outcome: kind === "approval" ? "denied" : "answered",
      said: kind === "approval" ? "use a temp dir" : "Rail right",
      sessionName: "kladler",
      cwd: "/w/kladler",
      claudeSession,
      since: NOW - 120_000,
      at: NOW - 60_000,
    });
    const onReopen = vi.fn();
    render(
      <NeedsYou
        queue={[]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        earlier={[
          past("q", "question", "c1"),
          past("a", "approval", "c2"),
          past("t", "trust", null),
          past("s", "screen", "c3"),
        ]}
        onReopen={onReopen}
      />,
    );
    // Nothing waits, so the empty state still says so, with Earlier below it.
    expect(screen.getByText(/Nothing needs you/)).toBeTruthy();
    const earlier = screen.getByRole("region", { name: "Earlier" });
    const rows = () => [...earlier.querySelectorAll("button")].map((b) => b.textContent);
    expect(rows()).toEqual([
      "QuestionWhich layout?Answered: Rail rightkladler1m",
      "ApproveApprove Bash?Denied: use a temp dirkladler1m",
      "TrustWhich layout?Answered: Rail rightkladler1m",
      "SurfaceWhich layout?Answered: Rail rightkladler1m",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Approve Bash/ }));
    expect(onReopen).toHaveBeenCalledWith("c2");
    // A trust prompt answered before its session had a conversation has nothing to open.
    expect(screen.getByRole("button", { name: /^Trust/ }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Questions/ }));
    expect(rows()).toEqual(["QuestionWhich layout?Answered: Rail rightkladler1m"]);
    fireEvent.click(screen.getByRole("radio", { name: /Surfaces/ }));
    expect(rows()).toEqual(["SurfaceWhich layout?Answered: Rail rightkladler1m"]);
  });

  it("folds a card to what it asks", () => {
    expect([trust.card, approval.card, question.card].map(summaryOf)).toEqual([
      "Load this folder's settings?",
      "Approve Bash?",
      "Which page first?",
    ]);
  });
});

describe("the window's side of the outbox", () => {
  function outbox(held: number | null | Error = 8000, undone = true) {
    const hold = vi.fn(async (_item: Waiting, _a: unknown) => {
      if (held instanceof Error) throw held;
      return held;
    });
    const undo = vi.fn(async (_id: string) => undone);
    const onFailure = vi.fn();
    const hook = renderHook(() => useOutbox({ hold, undo }, name, onFailure));
    return { hook, hold, undo, onFailure };
  }

  it("puts an answer in main's outbox and says when it leaves", async () => {
    const { hook, hold } = outbox();
    await act(async () => hook.result.current.put(trust, { trusted: true }));
    expect(hold).toHaveBeenCalledWith(trust, { trusted: true });
    expect(hook.result.current.said).toBe("Your answer goes to session 1 in 8 seconds. U undoes it.");
  });

  it("says the answer went at once when the undo window is off", async () => {
    const { hook } = outbox(0);
    await act(async () => hook.result.current.put(trust, { trusted: true }));
    expect(hook.result.current.said).toBe("Your answer went to session 1.");
  });

  it("says why, here and in the footer, when main didn't take the answer", async () => {
    const gone = outbox(null);
    await act(async () => gone.hook.result.current.put(trust, { trusted: true }));
    expect(gone.onFailure).toHaveBeenCalledWith("Not sent: the card in session 1 was already answered or closed.");
    const refused = outbox(new Error("MoonVane got an answer it can't read."));
    await act(async () => refused.hook.result.current.put(trust, { trusted: true }));
    expect(refused.hook.result.current.said).toBe("Not sent: MoonVane got an answer it can't read.");
  });

  it("takes an answer back, or says it is too late", async () => {
    const { hook, undo } = outbox();
    let back = false;
    await act(async () => {
      back = await hook.result.current.undo("t");
    });
    expect([back, undo.mock.calls]).toEqual([true, [["t"]]]);
    expect(hook.result.current.said).toBe("Undone. The card is open again.");
    const late = outbox(8000, false);
    await act(async () => {
      back = await late.hook.result.current.undo("t");
    });
    expect(back).toBe(false);
    expect(late.onFailure).toHaveBeenCalledWith("Too late to undo: that answer has left.");
  });
});

/** Opens Send feedback with something written in it, as `draw` puts it beside the view. */
function feedbackOver(draw: (sheet: ReactElement) => void) {
  // It stays open: the answer never comes.
  const send = vi.fn(() => new Promise<never>(() => undefined));
  const shot = "data:image/png;base64,c2hvdA==";
  const more = { mac: true, view: "Needs you", folder: "~/feedback", repo: "snuffish-labs/moonvane" };
  draw(<FeedbackView {...more} shot={shot} draw={() => shot} send={send} onSent={vi.fn()} onClose={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "What happened?" }), { target: { value: "It is late" } });
  /** The screenshot you draw on, where no key is text. */
  const drawing = () => screen.getByRole("img", { name: /the window/i });
  return { send, drawing };
}

it("leaves a question, and the queue around it, alone while Send feedback is open over them", () => {
  const pages: Waiting = {
    ...question,
    card: {
      id: "q",
      kind: "question",
      questions: [
        {
          question: "Which page first?",
          header: "Page",
          multiSelect: false,
          options: [
            { label: "Home", description: "" },
            { label: "Cart", description: "" },
          ],
        },
      ],
    },
  };
  const answer = vi.fn();
  const onOpen = vi.fn();
  const rest = { sending: [], said: "", sessionName: name, undo: vi.fn(), open: "q", answer, onOpen };
  const card = <NeedsYou {...rest} queue={[pages, { ...question, card: { ...question.card, id: "r" } }]} />;
  const { rerender } = render(card);
  fireEvent.keyDown(document.body, { key: "2" });
  const { send, drawing } = feedbackOver((sheet) =>
    rerender(
      <>
        {card}
        {sheet}
      </>,
    ),
  );
  fireEvent.keyDown(drawing(), { key: "Enter", metaKey: true });
  fireEvent.keyDown(drawing(), { key: "1" });
  fireEvent.keyDown(drawing(), { key: "s" });
  expect(send).toHaveBeenCalledOnce();
  expect(answer).not.toHaveBeenCalled();
  expect(onOpen).not.toHaveBeenCalled();
  rerender(card);
  fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
  // Still Cart: 1 was the sheet's.
  expect(answer).toHaveBeenCalledExactlyOnceWith(pages, { answers: { "Which page first?": "Cart" } });
});

/** The view, opening whichever card it is told to. */
function Queue(props: {
  buildsTrouble?: string;
  onFix?: (b: ExplainedBuild) => void;
  queue: Entry[];
  onNotNow?: (d: Discussion) => void;
  go?: Go;
  onOpenComment?: (c: NewComment) => void;
  onOpenCloud?: (id: string) => void;
  onHandOff?: (sessionId: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const rest = { sending: [], said: "", sessionName: name, answer: vi.fn(), undo: vi.fn() };
  return <NeedsYou {...rest} {...props} open={open} onOpen={setOpen} />;
}

describe("a cloud session that asks you (plan CL7)", () => {
  const said = {
    what: "asks" as const,
    text: "**Should the export include archived reports?** They are 40% of the rows, and the PDF export leaves them out.\n\n- `state` is a new column",
    at: NOW - 6 * 60_000,
  };
  const asks = cloudEntries([
    {
      ...{ id: "cloud-csv", name: "CSV export for reports", task: "Add a CSV export.", openedAt: NOW - 3_600_000 },
      ...{ repository: "acme/shop-web", folder: "/work/shop-web", branch: "claude/csv-export", from: "main" },
      pushed: {
        ...{ sha: "3f9c2a1", subject: "Add the CSV writer", at: NOW - 600_000 },
        ahead: { commits: 2, added: 111, removed: 9 },
      },
      pull: { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said },
      home: null,
    },
  ]);

  it("is a card after the sessions' cards, with Claude's comment and where it comes from", async () => {
    const onOpenCloud = vi.fn();
    const go = vi.fn();
    render(<Queue queue={[question, ...asks]} onOpenCloud={onOpenCloud} go={go} />);
    expect(
      screen.getByRole("button", { name: /Cloud.*Should the export include archived reports\?.*6m/ }),
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByText("Cloud · CSV export for reports")).toBeTruthy();
    // The card's body loads when the first one opens.
    expect(await screen.findByRole("heading", { name: "Should the export include archived reports?" })).toBeTruthy();
    expect(screen.getByText("They are 40% of the rows, and the PDF export leaves them out.")).toBeTruthy();
    expect(screen.getByText("state").tagName).toBe("CODE");
    expect(
      screen.getByText(
        "Claude’s comment on draft pull request 482 · acme/shop-web @ claude/csv-export · 2 commits pushed",
      ),
    ).toBeTruthy();
    expect(screen.getByText("You answer on claude.ai.")).toBeTruthy();
    // Nothing of a cloud session's is ever in the outbox, so no undo.
    expect(foot()).toEqual(["JKmove", "↵open on claude.ai", "Sskip"]);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenCloud).toHaveBeenCalledExactlyOnceWith("cloud-csv");
    expect(go).not.toHaveBeenCalled();
    // Skip goes on to the next card, here around to the question.
    fireEvent.keyDown(window, { key: "s" });
    expect(screen.queryByText("You answer on claude.ai.")).toBeNull();
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.click(await screen.findByRole("button", { name: /^Open on claude\.ai/ }));
    expect(onOpenCloud).toHaveBeenCalledTimes(2);
  });

  it("says that the question is in a commit, where no pull request has it", async () => {
    const pushed = { sha: "3f9c2a1", subject: "Include archived reports?", at: NOW - 60_000, ahead: null };
    const inCommit = { what: "asks" as const, text: "Include archived reports?" };
    const queue = cloudEntries([
      {
        ...{ id: "cloud-csv", name: "CSV export", task: "Add a CSV export.", openedAt: NOW - 3_600_000 },
        ...{ repository: "dev.azure.com/contoso/shop/shop-web", folder: "/work/shop-web", from: "main" },
        ...{ branch: "claude/csv-export", pushed: { ...pushed, said: inCommit }, pull: null, home: null },
      },
    ]);
    render(<Queue queue={queue} />);
    expect(await screen.findByRole("heading", { name: "Include archived reports?" })).toBeTruthy();
    expect(screen.getByText("Cloud · asks in its newest commit")).toBeTruthy();
    expect(
      screen.getByText("Claude’s newest commit · dev.azure.com/contoso/shop/shop-web @ claude/csv-export"),
    ).toBeTruthy();
  });

  it("is what the Cloud chip shows, and something that needs you with no card", async () => {
    render(<Queue queue={[question, ...asks]} />);
    fireEvent.click(screen.getByRole("radio", { name: "Cloud 1" }));
    expect(screen.queryByText("Which page first?")).toBeNull();
    expect(await screen.findByRole("heading", { name: "Should the export include archived reports?" })).toBeTruthy();
    // Alone it has nothing to skip to.
    expect(screen.queryByRole("button", { name: /^Skip/ })).toBeNull();
    cleanup();
    render(<Queue queue={asks} />);
    expect(screen.queryByText(/Nothing needs you/)).toBeNull();
  });
});

describe("mentions on work items (plan DO8)", () => {
  const mention = (id: number, text: string): Discussion => ({
    organization: "shop",
    project: "Payments",
    id,
    type: "User Story",
    title: "Retry declined card payments",
    comments: [],
    waits: "you",
    with: { name: "Anna L." },
    comment: { id: 7, author: { name: "Anna L." }, text, created: new Date(NOW - 2 * 3_600_000).toISOString() },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    mention: "new",
  });
  const first = mention(9012, "In which language?");
  const second = mention(9052, "Can I clean the logs?");
  const mentions = [first, second].map(mentionEntry);
  /** Its thread in DevOps, with the item open. */
  const thread = ({ organization, id, title }: Discussion) => ({
    ...{ view: "devops", tab: "threads", thread: `${organization}/${id}` },
    open: [{ organization, id, title }],
  });

  it("stand after the cards, and J, S and ↵ work on them as on a card", () => {
    const go = vi.fn();
    render(<Queue queue={[question, ...mentions]} go={go} />);
    expect(screen.getByRole("button", { name: /Mention.*Anna L\.: In which language\?.*2h/ })).toBeTruthy();
    fireEvent.keyDown(window, { key: "j" });
    expect(screen.getByRole("heading", { name: "In which language?" })).toBeTruthy();
    expect(screen.getByText("Mention · #9012")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenCalledExactlyOnceWith(thread(first));
    fireEvent.keyDown(window, { key: "s" });
    fireEvent.click(screen.getByRole("button", { name: /^Open the item/ }));
    expect(go).toHaveBeenLastCalledWith(thread(second));
  });

  it("take Not now, by its key or its button", () => {
    const onNotNow = vi.fn();
    render(<Queue queue={[question, ...mentions]} onNotNow={onNotNow} />);
    // On a session's card the key does nothing.
    fireEvent.keyDown(window, { key: "x" });
    expect(onNotNow).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "x" });
    expect(onNotNow).toHaveBeenCalledExactlyOnceWith(first);
    // The next one takes its place, not the oldest card.
    fireEvent.click(screen.getByRole("button", { name: /^Not now/ }));
    expect(onNotNow).toHaveBeenLastCalledWith(second);
  });

  it("are what the DevOps chip shows", () => {
    render(<Queue queue={[question, ...mentions]} />);
    fireEvent.click(screen.getByRole("radio", { name: "DevOps 2" }));
    expect(screen.queryByText("Which page first?")).toBeNull();
    expect(screen.getByRole("heading", { name: "In which language?" })).toBeTruthy();
  });

  it("are something that needs you, with no card", () => {
    render(<Queue queue={mentions} />);
    expect(screen.queryByText(/Nothing needs you/)).toBeNull();
  });
});

describe("failed builds on your branches (plan DO17)", () => {
  const build: ExplainedBuild = {
    ...{
      organization: "shop",
      project: "Payments",
      repositoryId: "r1",
      repository: "api",
      id: 5,
      pipeline: "web",
      items: [],
      pull: null,
    },
    branch: "feature/9052-mask-logs",
    commit: "a".repeat(40),
    finished: new Date(NOW - 25 * 60_000).toISOString(),
    url: "https://dev.azure.com/shop/p1/_build/results?buildId=5",
    step: {
      name: "npm test",
      log: "##[section]Starting: npm test\n✗ no card digits\n41 passed, 1 failed\n##[error]Exit code 1",
      cut: false,
      page: "&view=logs&t=t1",
    },
    cause: null,
  };
  const cause = { title: "a test found card digits in the log", why: "The error path logs the whole answer." };
  const read: ExplainedBuild = { ...build, cause: { state: "read", cause } };

  it("say what went wrong after the cards, with the log around the error, and O opens it", () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    render(<Queue queue={[question, buildEntry(read)]} />);
    fireEvent.keyDown(window, { key: "o" });
    expect(opened).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Build.*The build failed: a test found.*mask-logs · 25m/ }));
    expect(screen.getByRole("heading", { name: `The build failed: ${cause.title}` })).toBeTruthy();
    expect(screen.getByText(cause.why)).toBeTruthy();
    expect(screen.getByText("Exit code 1").dataset.error).toBe("true");
    expect(screen.getByText("✗ no card digits").dataset.error).toBe("true");
    expect(screen.queryByText(/Starting/)).toBeNull();
    expect(screen.getByText("41 passed, 1 failed").dataset.error).toBeUndefined();
    expect(foot()).toContain("Oopen the log");
    const log = `${build.url}&view=logs&t=t1`;
    expect(screen.getByRole("link", { name: /^Open the log/ }).getAttribute("href")).toBe(log);
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "o" });
    expect(opened).toHaveBeenCalledExactlyOnceWith(log, "_blank", "noopener");
  });

  it("are fixed in a session with ⌘↵ or its button, but not from a log Claude may not read", () => {
    const onFix = vi.fn();
    const hidden = { ...build, id: 6 };
    vi.setSystemTime(NOW);
    render(<Queue queue={[read, hidden].map(buildEntry)} onFix={onFix} />);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    // It just came: nobody has read it yet.
    expect(onFix).not.toHaveBeenCalled();
    vi.setSystemTime(NOW + 500);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Fix in a session/ }));
    expect(onFix.mock.calls).toEqual([
      [read, read.step],
      [read, read.step],
    ]);
    fireEvent.keyDown(window, { key: "s" });
    expect(screen.queryByRole("button", { name: /^Fix in a session/ })).toBeNull();
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onFix).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("leave the keys to Send feedback while it is open over them", () => {
    vi.setSystemTime(NOW);
    const onFix = vi.fn();
    const card = <Queue queue={[buildEntry(read)]} onFix={onFix} />;
    const { rerender } = render(card);
    const { send, drawing } = feedbackOver((sheet) =>
      rerender(
        <>
          {card}
          {sheet}
        </>,
      ),
    );
    vi.setSystemTime(NOW + 1000);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "What happened?" }), { key: "Enter", metaKey: true });
    fireEvent.keyDown(drawing(), { key: "Enter", metaKey: true });
    expect(send).toHaveBeenCalled();
    expect(onFix).not.toHaveBeenCalled();
    rerender(card);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onFix).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it.each<[string, Partial<ExplainedBuild>, RegExp]>([
    ["Claude is still reading", { cause: { state: "reading" } }, /Claude is reading the log/],
    ["Claude couldn't", { cause: { state: "failed", error: "out of usage" } }, /couldn't read the log: out of usage/],
    ["Claude may not", {}, /Claude may not read this repository's code/],
    ["the log didn't come", { step: { error: "404" } }, /log couldn't be read: 404/],
    ["no step failed", { step: null }, /None of its steps failed/],
  ])("say why there is no cause when %s", (_, over, why) => {
    render(<Queue queue={[buildEntry({ ...build, ...over })]} />);
    expect(screen.getByRole("heading", { name: "The build failed: web" })).toBeTruthy();
    expect(screen.getByText(why)).toBeTruthy();
    // The foot and the link call it the same: the log when there is one.
    const way = over.step === undefined ? "Open the log" : "Open the build";
    expect(screen.getByRole("link", { name: new RegExp(`^${way} ↗`) })).toBeTruthy();
    expect(foot()).toContain(`O${way.toLowerCase()}`);
  });
});

it("says why failed builds may be missing", () => {
  render(<Queue queue={[]} buildsTrouble="The token can't read your builds. Give it Build (Read)." />);
  expect(screen.getByText(/Some failed builds may be missing.*Give it Build \(Read\)\./)).toBeTruthy();
});

describe("new comments on your own pull requests (plan M6, YP8)", () => {
  const comment: NewComment = {
    organization: "contoso",
    repositoryId: "r1",
    pull: 1507,
    title: "Retry status",
    thread: 4,
    comment: 1,
    author: "Jonas B.",
    text: "Chrome, at 1280px.",
    path: "src/AdminTable.tsx",
    line: 48,
    published: new Date(NOW - 5 * 60_000).toISOString(),
  };

  it("wait under Your pull requests, and the open one opens its pull request on ↵ or its button", () => {
    const onOpenComment = vi.fn();
    render(<Queue queue={[question, ...commentEntries([comment])]} onOpenComment={onOpenComment} />);
    const pulls = screen.getByRole("region", { name: "Your pull requests" });
    const row = within(pulls).getByRole("button", { name: /^Comment.*Jonas B\.: Chrome, at 1280px\./ });
    expect(row.textContent).toContain("!1507 AdminTable.tsx:48 · 5m");
    const counts = [...document.querySelectorAll(".kd-needs-chip .kd-needs-count")].map((c) => c.textContent);
    expect(counts).toEqual(["2", "1", "0", "0", "0", "1", "0"]);
    fireEvent.keyDown(window, { key: "j" });
    within(pulls).getByText("Jonas B. on Retry status");
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.click(within(pulls).getByRole("button", { name: /^Open the pull request/ }));
    expect(onOpenComment.mock.calls).toEqual([[comment], [comment]]);
  });

  it("share one card when they are on the same pull request, which lists them and opens at the first", () => {
    const wide = { ...comment, thread: 5, text: "Cut off at 1280.", line: 72 };
    const whole = { ...comment, thread: 6, author: "Mira K.", text: "Good to go otherwise.", path: null, line: null };
    const other = { ...comment, pull: 1510, title: "Refund mails" };
    const onOpenComment = vi.fn();
    const all = commentEntries([comment, wide, whole, other]);
    render(<Queue queue={[question, ...all]} onOpenComment={onOpenComment} />);
    const pulls = screen.getByRole("region", { name: "Your pull requests" });
    const [row, alone] = within(pulls).getAllByRole("button");
    expect(row?.textContent).toBe("Comments3 new from Jonas B. and Mira K.!1507 Retry status · 5m");
    expect(alone?.textContent).toContain("!1510 AdminTable.tsx:48 · 5m");
    const counts = [...document.querySelectorAll(".kd-needs-chip .kd-needs-count")].map((c) => c.textContent);
    expect(counts).toEqual(["3", "1", "0", "0", "0", "2", "0"]);
    fireEvent.keyDown(window, { key: "j" });
    expect(pulls.querySelector(".kd-needs-card-head")?.textContent).toBe("Comments · !1507 Retry status5m");
    within(pulls).getByRole("heading", { name: "3 new comments from Jonas B. and Mira K." });
    expect(
      within(pulls)
        .getAllByRole("listitem")
        .map((li) => [...li.children].map((c) => c.textContent)),
    ).toEqual([
      ["AdminTable.tsx:48", "Jonas B.", "Chrome, at 1280px."],
      ["AdminTable.tsx:72", "Jonas B.", "Cut off at 1280."],
      ["The pull request", "Mira K.", "Good to go otherwise."],
    ]);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpenComment).toHaveBeenCalledExactlyOnceWith(comment);
  });
});

describe("pushes to the pull requests you review", () => {
  const push = { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: new Date(NOW - 5 * 60_000).toISOString() };

  it("wait under Your reviews, and the open one says what came, from whom, and opens its review on ↵", () => {
    const go = vi.fn();
    render(<Queue queue={[pushEntry({ sessionId: "2", name: "Retry payments", push })]} go={go} />);
    const reviews = screen.getByRole("region", { name: "Your reviews" });
    expect(reviews.querySelector(".kd-needs-card-head")?.textContent).toBe("Push · Retry payments5m");
    within(reviews).getByText("Pushed by Anna L.");
    within(reviews).getByText("Push 3 answers 2 of 4 threads");
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.click(within(reviews).getByRole("button", { name: /^Open the review/ }));
    expect(go.mock.calls).toEqual([[to("2")], [to("2")]]);
  });

  it("say no more than is known of one from before a review kept who pushed and when", () => {
    const old = { sessionId: "2", name: "Retry payments", push: { ...push, by: null, at: null } };
    render(<Queue queue={[question, pushEntry(old)]} />);
    const reviews = screen.getByRole("region", { name: "Your reviews" });
    const row = within(reviews).getByRole("button", { name: /^Push.*Push 3 answers 2 of 4 threads/ });
    expect(row.textContent).toContain("Retry payments · —");
    fireEvent.click(row);
    expect(reviews.querySelector(".kd-needs-card-head")?.textContent).toBe("Push · Retry payments—");
    expect(screen.queryByText(/Pushed by/)).toBeNull();
  });
});

describe("a card's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const labels = () => screen.getAllByRole("menuitem").map((i) => i.textContent);
  const item = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });

  it("has no top, and the open card's Open and Skip do what its buttons do", () => {
    const onOpen = vi.fn();
    const go = vi.fn();
    render(
      <NeedsYou
        queue={[trust, approval]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={onOpen}
        go={go}
        answer={vi.fn()}
        undo={vi.fn()}
      />,
    );
    const card = document.querySelector(".kd-needs-open")?.parentElement as Element;
    rightClick(card);
    const menu = screen.getByRole("menu", { name: "Trust · session 1" });
    expect(menu.querySelector(".kd-ctx-head, .kd-ctx-title")).toBeNull();
    expect(labels()).toEqual(["Open↵", "SkipS"]);
    expect(card.hasAttribute("data-open")).toBe(true);
    fireEvent.click(item("Open"));
    expect(go).toHaveBeenCalledWith(to("1"));
    rightClick(card);
    fireEvent.click(item("Skip"));
    expect(onOpen).toHaveBeenCalledWith("a");
  });

  it("leaves Skip out when it is the only card", () => {
    view([trust]);
    rightClick(document.querySelector(".kd-needs-open")?.parentElement as Element);
    expect(labels()).toEqual(["Open↵"]);
  });

  it("opens a folded card, or shows its session, without opening it", () => {
    const onOpen = vi.fn();
    const go = vi.fn();
    render(
      <NeedsYou
        queue={[trust, approval]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={onOpen}
        go={go}
        answer={vi.fn()}
        undo={vi.fn()}
      />,
    );
    const row = screen.getByRole("button", { name: /Approve Bash\?\s*session 2/ });
    rightClick(row);
    expect(labels()).toEqual(["Open", "Show session"]);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(item("Show session"));
    expect(go).toHaveBeenCalledWith(to("2"));
    rightClick(row);
    fireEvent.click(item("Open"));
    expect(onOpen).toHaveBeenCalledWith("a");
  });

  it("takes an answer in the outbox back with Undo, U on the newest only", () => {
    const { undo } = view([approval], [trust, { ...trust, card: { ...trust.card, id: "t2" } }]);
    const rows = document.querySelectorAll(".kd-needs-sent");
    rightClick(rows[0] as Element);
    expect(labels()).toEqual(["Undo", "Show session"]);
    fireEvent.click(item("Undo"));
    expect(undo).toHaveBeenLastCalledWith("t");
    rightClick(rows[1] as Element);
    expect(labels()).toEqual(["UndoU", "Show session"]);
    fireEvent.click(item("Undo"));
    expect(undo).toHaveBeenLastCalledWith("t2");
  });

  it("shows Ctrl instead of ⌘ in the open card and legend off macOS", () => {
    render(
      <NeedsYou
        queue={[question]}
        sending={[]}
        said=""
        open={null}
        sessionName={name}
        onOpen={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        mac={false}
      />,
    );
    expect(screen.getByRole("button", { name: /^Answer/ }).textContent).toBe("AnswerCtrl↵");
    expect(foot()).toContain("Ctrl↵answer");
    expect(document.body.textContent).not.toContain("⌘");
  });
});

describe("the cards' keys", () => {
  const show = (queue: Entry[], more: Partial<ViewProps> = {}) => {
    const calls = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), go: vi.fn(), onHandOff: vi.fn() };
    const one = { sending: [], said: "", open: null, sessionName: name, ...calls, ...more };
    render(<NeedsYou queue={queue} {...one} />);
    return calls;
  };
  const press = (key: string, more = {}) => fireEvent.keyDown(window, { key, ...more });

  it("go round the ends with Wrap at the ends, and stop there without", () => {
    const cards = [trust, approval, question];
    const { onOpen } = show(cards);
    press("k");
    expect(onOpen).not.toHaveBeenCalled();
    cleanup();
    const wrapped = show(cards, { wrap: true });
    press("k");
    expect(wrapped.onOpen).toHaveBeenLastCalledWith("q");
    cleanup();
    const last = render(<NeedsYou queue={cards} sending={[]} said="" sessionName={name} {...wrapped} open="q" wrap />);
    press("j");
    expect(wrapped.onOpen).toHaveBeenLastCalledWith("t");
    last.unmount();
  });

  it("stay the menu's while one is open", () => {
    const pick: Waiting = {
      ...{ sessionId: "5", since: NOW },
      card: {
        ...{ kind: "surface", id: "s", title: "Layout", slot: "stage", asker: "Main", confidence: null },
        ...{ recommended: null, choices: [{ id: "a", title: "A" }], multi: false, openedAt: 0 },
      },
    };
    const { onOpen, answer } = show([pick, approval]);
    const menu = render(<div role="menu" />);
    for (const key of ["j", "s", "1"]) press(key);
    expect([onOpen.mock.calls, answer.mock.calls]).toEqual([[], []]);
    menu.unmount();
    for (const key of ["j", "s"]) press(key);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("are named at the foot only where they act", () => {
    const compact: Waiting = { sessionId: "6", since: NOW, card: { id: "c", kind: "compact" } };
    const options = [
      { label: "Home (recommended)", description: "" },
      { label: "Settings", description: "" },
    ];
    const asks = (id: string, its: typeof options): Waiting => ({
      ...{ sessionId: "7", since: NOW },
      card: { id, kind: "question", questions: [{ question: "Which?", header: "", multiSelect: false, options: its }] },
    });
    const hints = (item: Entry, more: Partial<ViewProps> = {}) => {
      cleanup();
      show([item], more);
      return foot();
    };
    expect(hints(compact)).toEqual(["⌘↵hand off", "↵open session"]);
    expect(hints(asks("r", options))).toEqual(["1–9pick", "⇧Rpick recommended", "⌘↵answer", "↵open session"]);
    expect(hints(asks("n", options.slice(1)))).toEqual(["1–9pick", "⌘↵answer", "↵open session"]);
    // U only while an answer waits to be sent.
    expect(hints(approval, { sending: [trust] })).toEqual(["⌘↵allow", "↵open session", "Uundo"]);
  });

  it("hands a held compact off with ⌘↵", () => {
    vi.useFakeTimers({ now: NOW });
    const compact: Waiting = { sessionId: "6", since: NOW, card: { id: "c", kind: "compact" } };
    const { answer, onHandOff } = show([compact]);
    expect(screen.getByRole("button", { name: /^Write handoff/ }).textContent).toBe("Write handoff⌘↵");
    vi.advanceTimersByTime(1000);
    press("Enter", { metaKey: true });
    vi.useRealTimers();
    expect(answer).toHaveBeenCalledExactlyOnceWith(compact, { compact: false });
    expect(onHandOff).toHaveBeenCalledExactlyOnceWith("6");
  });
});

const MINUTE = 60_000;
const firstAsked: AskedInChat = {
  sessionId: "1",
  question: "Which work item may I use as a test?",
  at: NOW - 130 * MINUTE,
};
const secondAsked: AskedInChat = { sessionId: "2", question: "A setting or a constant?", at: NOW - 34 * MINUTE };

/** Needs you with the open card held as the window holds it. */
function Held(props: { queue: Entry[]; go: Go }) {
  const [card, setCard] = useState<string | null>(null);
  const calls = { answer: vi.fn(), undo: vi.fn(), sessionName: name, onOpen: setCard };
  return <NeedsYou sending={[]} said="" open={card} {...calls} {...props} />;
}

describe("Asked in the chat", () => {
  function open(queue: Waiting[]) {
    const go = vi.fn();
    render(<Held queue={[...queue, askedEntry(firstAsked), askedEntry(secondAsked)]} go={go} />);
    return go;
  }
  const group = () => screen.getByRole("region", { name: "Asked in the chat" });
  const answerButton = () => within(group()).queryByRole("button", { name: /^Answer/ });

  it("stands under the cards with the question, its session, and when it was asked", () => {
    open([approval]);
    expect(within(group()).getByRole("heading").textContent).toBe("Asked in the chat · 2");
    const card = document.getElementById("kd-needs-a") as HTMLElement;
    expect(card.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group().textContent).toContain("“Which work item may I use as a test?”");
    expect(group().textContent).toMatch(/session 1 · asked .+ · waits 2h 10m/);
    expect(group().textContent).toMatch(/session 2 · asked .+ · waits 34m/);
    // The approval is the open card, so no question is open.
    expect(answerButton()).toBeNull();
  });

  it("says of one that a coordinator left to you that it did, and why", () => {
    const passedOn = { question: firstAsked.question, why: "nothing you said names one", rule: null };
    const asked = [{ ...firstAsked, passedOn }, secondAsked].map(askedEntry);
    render(<Held queue={asked} go={vi.fn()} />);
    expect(group().textContent).toMatch(
      /session 1 · passed on by the coordinator: nothing you said names one · asked .+ · waits 2h 10m/,
    );
    expect(screen.getByTitle("nothing you said names one")).toBeTruthy();
    expect(group().textContent).toMatch(/session 2 · asked/);
  });

  it("is walked with J, and ↵ or Answer goes to that session's chat", () => {
    const go = open([approval]);
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenLastCalledWith(chatOf("1", "message"));
    fireEvent.keyDown(window, { key: "j" });
    fireEvent.click(answerButton() as HTMLElement);
    expect(go).toHaveBeenLastCalledWith(chatOf("2", "message"));
  });

  it("shows under All and Questions only", () => {
    open([]);
    expect(answerButton()).not.toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Approvals/ }));
    expect(screen.queryByRole("region", { name: "Asked in the chat" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Questions/ }));
    expect(answerButton()).not.toBeNull();
  });
});

const decidedAt = new Date(NOW).setHours(11, 5, 0, 0);
const decisions = [
  { sessionId: "1", count: 2, at: decidedAt },
  { sessionId: "2", count: 1, at: decidedAt },
];

describe("what coordinators decided without you", () => {
  function open(cards: Waiting[]) {
    const calls = { onOpen: vi.fn(), answer: vi.fn(), undo: vi.fn(), go: vi.fn() };
    const queue = [...cards, ...decisions.map(decidedEntry)];
    render(<NeedsYou queue={queue} sending={[]} said="" open={null} sessionName={name} {...calls} />);
    return calls;
  }
  const group = () => screen.getByRole("region", { name: "Quiet, not counted" });
  const looks = () => within(group()).getAllByRole("button");

  it("stands last with a row each, and Look goes to that conversation", () => {
    const { go } = open([approval]);
    expect(within(group()).getByRole("heading").textContent).toBe("Quiet · not counted");
    const time = new Date(decidedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(group().textContent).toContain(`Decided without you · 2session 1 · the last one at ${time}Look`);
    const card = document.getElementById("kd-needs-a") as HTMLElement;
    expect(card.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(looks()[1] as HTMLElement);
    expect(go).toHaveBeenCalledExactlyOnceWith(chatOf("2", "decided"));
  });

  it("leaves nothing waiting: the chips count none, and the view says that nothing needs you", () => {
    open([]);
    expect(screen.getByText("Nothing needs you.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^New session/ })).toBeNull();
    expect([...document.querySelectorAll(".kd-needs-count")].map((n) => n.textContent)).toEqual(Array(7).fill("0"));
  });

  it("stays under every chip, since it is of no chip's kind", () => {
    open([approval]);
    expect(screen.getByRole("radio", { name: /All/ }).closest("label")?.textContent).toBe("All 1");
    fireEvent.click(screen.getByRole("radio", { name: /Surfaces/ }));
    expect(screen.getByText("Nothing here. 1 waiting under All.")).toBeTruthy();
    expect(looks()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.queryByText(/^Nothing here/)).toBeNull();
    expect(screen.getByRole("radio", { name: /All/, checked: true })).toBeTruthy();
  });

  it("starts at the first row with K too, and goes round the ends when Wrap at the ends is on", () => {
    const { onOpen } = open([]);
    fireEvent.keyDown(window, { key: "k" });
    expect(document.activeElement).toBe(looks()[0]);
    fireEvent.keyDown(looks()[0] as HTMLElement, { key: "k" });
    expect(document.activeElement).toBe(looks()[0]);
    cleanup();
    render(
      <NeedsYou
        queue={decisions.map(decidedEntry)}
        {...{ sending: [], said: "", open: null, sessionName: name, onOpen, answer: vi.fn(), undo: vi.fn() }}
        wrap
      />,
    );
    fireEvent.keyDown(window, { key: "k" });
    fireEvent.keyDown(looks()[0] as HTMLElement, { key: "k" });
    expect(document.activeElement).toBe(looks()[1]);
    fireEvent.keyDown(looks()[1] as HTMLElement, { key: "j" });
    expect(document.activeElement).toBe(looks()[0]);
  });

  it("leaves J, K, S and ↵ to the cards while one is open", () => {
    const { onOpen, go } = open([approval, question]);
    fireEvent.keyDown(window, { key: "j" });
    expect(onOpen).toHaveBeenLastCalledWith("q");
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenCalledExactlyOnceWith(to("2"));
    expect(foot()).toEqual(["JKmove", "⌘↵allow", "↵open session", "Sskip"]);
  });

  it("is walked with J and K when no card is open, and ↵ looks at the first", () => {
    const { onOpen, go } = open([]);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(go).toHaveBeenCalledExactlyOnceWith(chatOf("1", "decided"));
    fireEvent.keyDown(window, { key: "j" });
    expect(document.activeElement).toBe(looks()[0]);
    fireEvent.keyDown(looks()[0] as HTMLElement, { key: "j" });
    expect(document.activeElement).toBe(looks()[1]);
    // On a button ↵ is the button's own.
    fireEvent.keyDown(looks()[1] as HTMLElement, { key: "Enter" });
    expect(go).toHaveBeenCalledOnce();
    fireEvent.keyDown(looks()[1] as HTMLElement, { key: "k" });
    expect(document.activeElement).toBe(looks()[0]);
    expect(onOpen).not.toHaveBeenCalled();
    expect(foot()).toEqual(["JKmove", "↵look"]);
  });

  it("has Look in the row's menu", async () => {
    const { go } = open([]);
    fireEvent.contextMenu(looks()[0] as HTMLElement, { button: 2, clientX: 10, clientY: 10 });
    const menu = await screen.findByRole("menu", { name: "Decided without you · session 1" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Look" }));
    expect(go).toHaveBeenCalledExactlyOnceWith(chatOf("1", "decided"));
  });
});

describe("plan items in Needs you (PL8)", () => {
  const handoff = planEntry({
    sessionId: "p1",
    plan: "Checkout rewrite",
    folder: "shop-web",
    state: "handoff",
    phase: 2,
    phases: 4,
    phaseName: "Checkout screens",
    nextPhase: 3,
    message: "Phase 2 (Checkout screens) is done on Ask. Review the handoff to start Phase 3.",
    at: NOW - 120_000,
  });
  const stopped = planEntry({
    sessionId: "p2",
    plan: "Billing cleanup",
    folder: "shop-web",
    state: "stopped",
    phase: 1,
    phases: 3,
    phaseName: "Invoices",
    message: "Claude stopped halfway: context limit reached. Open the phase to continue or hand off.",
    at: NOW - 360_000,
  });
  const failed = planEntry({
    sessionId: "p3",
    plan: "Invoice exports",
    folder: "shop-web",
    state: "tests-failed",
    phase: 3,
    phases: 3,
    phaseName: "Exports",
    message: "All 3 phases finished, but the final test run failed (2 failures).",
    at: NOW - 660_000,
  });

  it("shows Ask handoffs, stopped plans, and failed final tests under Plans, and routes Open handoff / Open session", () => {
    const go = vi.fn();
    const onHandOff = vi.fn();
    render(<Queue queue={[handoff, stopped, failed]} go={go} onHandOff={onHandOff} />);

    expect(screen.getByRole("radio", { name: "Plans 3" })).toBeTruthy();
    expect(screen.getByText("Checkout rewrite")).toBeTruthy();
    expect(screen.getByText("Phase 2/4 · Handoff waits")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open handoff/ }));
    expect(go).toHaveBeenCalledWith(to("p1"));
    expect(onHandOff).toHaveBeenCalledWith("p1");

    // Clicking the folded stopped plan row opens its error card with Open session.
    fireEvent.click(screen.getByRole("button", { name: /Phase 1\/3 · Plan stopped/ }));
    expect(screen.getByText("Billing cleanup")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open session/ }));
    expect(go).toHaveBeenCalledWith(to("p2"));

    // Clicking the folded failed final tests row opens its card under Plans.
    fireEvent.click(screen.getByRole("radio", { name: "Plans 3" }));
    fireEvent.click(screen.getByRole("button", { name: /Done · Tests failed/ }));
    expect(screen.getByText("Invoice exports")).toBeTruthy();
    expect(screen.getByText("All 3 phases finished, but the final test run failed (2 failures).")).toBeTruthy();
  });
});
