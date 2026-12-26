// @vitest-environment jsdom
import {
  type Card,
  EMPTY_USAGE,
  type QuestionCard,
  SAID_FLAG,
  TURN_FLAG,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { UNREAD_MS } from "../../../src/renderer/answer-key.js";
import { clockTime } from "../../../src/renderer/clock.js";
import { CoordinatorChat } from "../../../src/renderer/coordinator/CoordinatorChat.js";
import { RuleDrafts } from "../../../src/renderer/coordinator/rule-drafts.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { ChatSlotProps } from "../../../src/renderer/session/types.js";
import type { Land } from "../../../src/renderer/window/route.js";
import type { Waiting } from "../../../src/shared/cards.js";
import type { AtWork, Decided, ItsTurn, TakenBack } from "../../../src/shared/decided.js";
import { LEFT_QUEUE } from "../../../src/shared/facts.js";
import { FOUND_CONFLICT } from "../../../src/shared/forecast.js";
import type { Limits } from "../../../src/shared/limits.js";
import "../../helpers/setup-ui-sdk.js";

const NOW = new Date(2026, 11, 23, 9, 32).getTime();
const MINUTE = 60_000;
const time = (at: number) => clockTime(at, NOW);

beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ["setInterval", "Date"] }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function snap(id: string, info: Partial<SessionInfo>, more: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    info: { id, cwd: "/work/shop-web", state: "running", startedAt: NOW, ...info },
    ...{ connected: true, unreachable: false, ring: "idle", status: "Idle", since: NOW, usage: EMPTY_USAGE },
    ...{ approval: null, card: null, proposes: null, settings: null, starting: false },
    ...more,
  };
}
const co = snap("co", { coordinator: { mode: null, model: null }, link: "c00d1a7e" });
const filter = (more: Partial<SessionSnapshot> = { ring: "working", status: "Working" }) =>
  snap("1", { startedBy: "co", title: "#4211 Date filter", link: "9f2c41d7" }, more);
const upgrade = snap("2", { startedBy: "co", title: "#4220 Dependency upgrade", link: "c81d07f2" });

const text = (content: string): MessagePart => ({ type: "text", content });
const claude = (id: string, ...parts: MessagePart[]): UIMessage => ({ id, role: "assistant", parts });
const turn = (at: number): TurnInfo => ({ startedAt: at, endedAt: at, end: "done" });
const you = (id: string, content: string, info?: TurnInfo): UIMessage => ({
  ...{ id, role: "user", parts: [text(content)] },
  metadata: info ? { [TURN_FLAG]: info } : {},
});

const WOKEN = new Date(2026, 11, 23, 8, 58).getTime();
const FACTS = [
  "08:58 [#4220 \\[beta\\] upgrade](session:c81d07f2) ended a turn. Its last answer: “The [versions] are in.”",
  "08:59 [#4300 Gone](session:0badf00d) closed.",
  "and 12 earlier turn ends",
];
const woken = (more: number, info: TurnInfo = turn(WOKEN)): UIMessage => ({
  ...you(`wake-${more}`, FACTS.join("\n")),
  metadata: {
    [TURN_FLAG]: info,
    [SAID_FLAG]: {
      who: "moonvane",
      label: "wake",
      wake: { at: WOKEN, headline: "#4220 ended a turn", more, sent: WOKEN },
    },
  },
});
const card: QuestionCard = {
  ...{ id: "q", kind: "question" },
  questions: [{ question: "Include it?", header: "End date", multiSelect: false, options: [] }],
};
const asks = (sessionId: string, since = NOW - 2 * MINUTE): Waiting => ({ sessionId, card, since });

/** What was told to #4220. */
const decision = (id: string, at: number, back?: Partial<TakenBack>): Decided => ({
  ...{ id, at, session: "c81d07f2", summary: `Told #4220 ${id}.`, word: `do ${id}` },
  ...(back ? { back: { at: NOW, told: "told", ...back } } : {}),
});

function chat(
  messages: UIMessage[],
  more: {
    sessions?: SessionSnapshot[];
    busy?: boolean;
    waiting?: Waiting[];
    self?: Partial<SessionInfo>;
    decided?: Decided[];
    limits?: Limits;
    onRaise?: () => Promise<void>;
    cards?: Card[];
    land?: Land;
  } = {},
) {
  const self = { ...co, info: { ...co.info, ...more.self } };
  const startAgain = vi.fn<(id: string) => Promise<void>>(async () => undefined);
  let sessions: readonly SessionSnapshot[] = [self, ...(more.sessions ?? [filter(), upgrade])];
  const changed = new Set<() => void>();
  let queue: (waiting: readonly Waiting[]) => void = () => undefined;
  const on = {
    onOpen: vi.fn(),
    onNeedsYou: vi.fn(),
    onReply: vi.fn(),
    onDraft: vi.fn(),
    onLanding: vi.fn(),
    onLanded: vi.fn(),
  };
  const drafts = new RuleDrafts();
  const takeBack = vi.fn<(decision: string, turn?: ItsTurn) => Promise<AtWork | null>>(async () => null);
  let decide: (decided: Decided[]) => void = () => undefined;
  const slot: ChatSlotProps = {
    ...{ messages, busy: more.busy ?? false, working: more.busy ?? false, errors: [], queued: [] },
    ...{ sendQueuedNow: vi.fn(), deleteQueued: vi.fn(), live: true, loaded: true, visible: true },
    ...{ draft: "", rewind: undefined, commands: [], history: [], attachments: [], focusSignal: 0 },
    ...{
      setDraft: vi.fn(),
      send: vi.fn(),
      sendBeside: vi.fn(),
      stop: vi.fn(),
      attach: vi.fn(),
      removeAttachment: vi.fn(),
    },
    ...{ replaceAttachment: vi.fn(), answer: vi.fn() },
    cards: more.cards ?? [],
    stopped: false,
    starting: false,
    subagents: { list: [], stop: vi.fn(), note: vi.fn(), noteSent: null, overlay: (c) => c },
  };
  render(
    <CoordinatorChat
      {...slot}
      {...on}
      land={more.land}
      drafts={drafts}
      onRaise={more.onRaise ?? vi.fn()}
      views={{
        subscribe: (fn) => {
          changed.add(fn);
          return () => changed.delete(fn);
        },
        getSnapshot: () => sessions,
        startAgain,
        makeFolder: vi.fn(),
        limits: more.limits ?? null,
      }}
      id="co"
      watchQueue={(fn) => {
        queue = fn;
        fn(more.waiting ?? []);
        return () => undefined;
      }}
      decided={{
        watch: (fn) => {
          decide = (own) => fn({ c00d1a7e: own, "0therc00": [decision("theirs", 1)] });
          decide(more.decided ?? []);
          return () => undefined;
        },
        takeBack,
      }}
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
  return {
    ...on,
    drafts,
    startAgain,
    move: (next: SessionSnapshot[]) =>
      act(() => {
        sessions = [self, ...next];
        for (const fn of changed) fn();
      }),
    wait: (waiting: Waiting[]) => act(() => queue(waiting)),
    takeBack,
    decide: (decided: Decided[]) => act(() => decide(decided)),
  };
}

const state = () => document.querySelector(".kd-turn-tail .kd-turn-state, .kd-turn-state")?.textContent;
const rows = () => [...document.querySelectorAll(".kd-reply .kd-lines > li")];
const folds = () => [...document.querySelectorAll(".kd-fold")];
const REPLY = `Nothing needs you.

- [#4211 Date filter](session:9f2c41d7) is reading.
  A question card · since 09:30
- [#4300 Gone](session:0badf00d) was closed.
- Nothing else is open.`;

describe("a coordinator's wake", () => {
  it("says what woke it in few words, and all it was told once opened, with the sessions' links", () => {
    const { onOpen } = chat([woken(2), claude("a", text("Fine."))]);
    expect(screen.getByRole("heading", { name: "MoonVane woke it" })).toBeTruthy();
    const words = screen.getByRole("button", { name: /^08:58.* · #4220 ended a turn and 2 more$/ });
    expect(document.querySelector(".kd-wake-facts")).toBeNull();
    fireEvent.click(words);
    expect(words.getAttribute("aria-expanded")).toBe("true");
    expect([...document.querySelectorAll(".kd-wake-facts > li")].map((li) => li.textContent)).toEqual([
      "08:58 #4220 [beta] upgrade ended a turn. Its last answer: “The [versions] are in.”",
      "08:59 #4300 Gone closed.",
      "and 12 earlier turn ends",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "#4220 [beta] upgrade" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("2");
    expect(screen.queryByRole("button", { name: "#4300 Gone" })).toBeNull();
    fireEvent.click(words);
    expect(document.querySelector(".kd-wake-facts")).toBeNull();
  });

  it("says no more than the one thing that happened", () => {
    chat([woken(0), claude("a", text("Fine."))]);
    expect(screen.getByRole("button", { name: /^08:58.* · #4220 ended a turn$/ })).toBeTruthy();
  });

  it("says when MoonVane was closed, on the day it is read, also once it is folded", () => {
    const closedAt = WOKEN - 14 * 3_600_000;
    const by = { who: "moonvane", label: "wake", wake: { at: WOKEN, headline: "MoonVane opened", more: 0, closedAt } };
    const wake = { ...woken(0), metadata: { [TURN_FLAG]: turn(WOKEN), [SAID_FLAG]: by } };
    const words = `${time(WOKEN)} · MoonVane opened. It was closed at ${time(closedAt)}`;
    chat([wake, claude("a", text("Fine.")), you("u", "Go on")]);
    expect(folds()[0]?.querySelector(".kd-fold-mine")?.textContent).toContain(`MoonVane woke it: ${words}`);
    cleanup();
    chat([wake, claude("a", text("Fine."))]);
    expect(screen.getByRole("button", { name: words })).toBeTruthy();
    expect(screen.getByText(`Last woken ${time(WOKEN)}, when MoonVane opened.`)).toBeTruthy();
  });

  it("links every session of a fact, but nothing that stands in quotes", () => {
    const fact = `08:58 [#4211 Date filter](session:9f2c41d7) and [#4220 Upgrade](session:c81d07f2) would conflict, in “[a.ts](session:c81d07f2)”`;
    const { onOpen } = chat([{ ...woken(0), parts: [text(fact)] }, claude("a", text("Fine."))]);
    fireEvent.click(screen.getByRole("button", { name: /^08:58/ }));
    expect(document.querySelector(".kd-wake-facts")?.textContent).toBe(
      "08:58 #4211 Date filter and #4220 Upgrade would conflict, in “[a.ts](session:c81d07f2)”",
    );
    fireEvent.click(screen.getByRole("button", { name: "#4220 Upgrade" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("2");
  });

  it("folds to a row that says it, off your colour", () => {
    chat([woken(2), claude("a", text("Fine.")), you("u", "Go on")]);
    const [row] = folds();
    expect(row?.querySelector(".kd-fold-mine")?.textContent).toContain(
      `MoonVane woke it: ${time(WOKEN)} · #4220 ended a turn and 2 more`,
    );
    expect(row?.getAttribute("data-said")).toBe("moonvane");
  });
});

describe("the folded row of a coordinator's turn", () => {
  const fact = (id: string, words: string) => ({ ...woken(0), id, parts: [text(words)] });
  const called = (tool: string, result: object): MessagePart[] => [
    {
      ...{ type: "tool-call", id: tool, name: `mcp__moonvane-coordinator__${tool}`, arguments: "{}" },
      state: "input-complete",
    },
    { type: "tool-result", toolCallId: tool, content: JSON.stringify(result), state: "complete" },
  ];
  const row = () => folds()[0]?.textContent ?? "";
  const ASKED = `08:58 [#4211 Date filter](session:9f2c41d7) put up a question card for the person: “Include it?” Options: “Yes”.`;
  const ANSWER = `09:01 [#4211 Date filter](session:9f2c41d7) got the person's answer to its card: “Include it?” “Yes”`;

  it("says what you answered to the card it was woken for, once a wake has told", () => {
    const asked = [fact("w1", ASKED), claude("a", text("#4211 waits for you."))];
    chat([...asked, you("u", "Go on")]);
    expect(row()).not.toContain("You answered");
    cleanup();
    chat([...asked, fact("w2", ANSWER), claude("b", text("Fine."))]);
    expect(row()).toContain(`You answered at ${time(new Date(2026, 11, 23, 9, 1).getTime())}: Yes`);
  });

  it("says that it decided, rather than what you answered a session of it", () => {
    chat([
      fact("w1", ASKED),
      claude("a", ...called("message_session", { decision: "d1", at: 1 }), text("Told it.")),
      fact("w2", ANSWER),
      claude("b", text("Fine.")),
    ]);
    expect(row()).toContain("decided once without you");
    expect(row()).not.toContain("You answered");
  });

  it("says what it asked you itself and what you answered, also when it decided on that", () => {
    const at = new Date(2026, 11, 23, 9, 10).getTime();
    const ask = called("ask_user", { answeredAt: at, word: "w", answer: "#4220 first" });
    const told = called("message_session", { decision: "d1", at });
    const lead = text("#4215 and #4220 would conflict. Which gives way?");
    chat([woken(0), claude("a", lead, ...ask, ...told, text("Told #4215.")), you("u", "Go on")]);
    expect(row()).toContain(`#4215 and #4220 would conflict. You answered at ${time(at)}: #4220 first`);
    expect(row()).not.toContain("Which gives way?");
  });
});

describe("a coordinator's links", () => {
  it("open their session, on a row with its ring as it is now, and are plain text once it is gone", () => {
    const { onOpen, move } = chat([you("u", "How is it?", turn(NOW)), claude("a", text(REPLY))]);
    const [first, second, third] = rows();
    expect(first?.textContent).toContain("Working: #4211 Date filter is reading.");
    expect(first?.querySelector(".kd-lines-meta")?.textContent).toBe("A question card · since 09:30");
    fireEvent.click(screen.getByRole("button", { name: "#4211 Date filter" }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("1");
    expect(second?.textContent).toBe("•#4300 Gone was closed.");
    expect(second?.querySelector("button, svg")).toBeNull();
    expect(third?.textContent).toBe("•Nothing else is open.");

    move([filter({ ring: "waiting", status: "Question" }), upgrade]);
    expect(rows()[0]?.textContent).toContain("Question: #4211 Date filter");
    move([upgrade]);
    expect(rows()[0]?.textContent).toContain("•#4211 Date filter is reading.");
    expect(screen.queryByRole("button", { name: "#4211 Date filter" })).toBeNull();
  });

  it("don't follow a session that has the same id as before the restart but another name for links", () => {
    chat([you("u", "How is it?", turn(NOW)), claude("a", text("- [Old one](session:1) is done."))]);
    expect(screen.queryByRole("button", { name: "Old one" })).toBeNull();
    expect(rows()[0]?.textContent).toBe("•Old one is done.");
  });
});

describe("a coordinator between two turns", () => {
  it("is asleep since its turn ended, and says what woke it last under the turn", () => {
    chat([woken(0), claude("a", text("Fine."))]);
    expect(state()).toBe(`Asleepsince ${time(WOKEN)}, until something happens`);
    expect(screen.getByText(`Last woken ${time(WOKEN)}, when #4220 ended a turn.`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Answer in Needs you/ })).toBeNull();
  });

  it("says nothing of a wake it never had", () => {
    chat([you("u", "Hi", turn(NOW)), claude("a", text("Hello."))]);
    expect(state()).toContain("Asleep");
    expect(screen.queryByText(/^Last woken/)).toBeNull();
  });

  it("isn't asleep, and has nothing under its turn, while it works", () => {
    chat([woken(0, { startedAt: NOW }), claude("a", text("Looking."))], { busy: true, waiting: [asks("1")] });
    expect(screen.queryByText("Asleep")).toBeNull();
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Answer in Needs you/ })).toBeNull();
  });

  it("isn't asleep once its process has stopped, since nothing wakes it then", () => {
    chat([woken(0), claude("a", text("Fine."))], {
      self: { state: "stopped", stoppedAt: NOW, exitCode: 137, error: "Killed" },
    });
    expect(state()).toMatch(/^Done/);
    expect(screen.queryByText("Asleep")).toBeNull();
  });

  it("says that you stopped it, not that it sleeps", () => {
    chat([you("u", "Hi", { startedAt: NOW, endedAt: NOW, end: "stopped" }), claude("a", text("He"))]);
    expect(screen.queryByText("Asleep")).toBeNull();
  });

  it("offers Needs you in place of that while a card of its own sessions waits, the oldest first", () => {
    const { onNeedsYou, wait } = chat([woken(0), claude("a", text("Fine."))], { waiting: [asks("other")] });
    expect(state()).toContain("Asleep");
    wait([asks("2", NOW - MINUTE), asks("1"), asks("other")]);
    expect(state()).toBe("Waiting for you2 min, on #4211's card and 1 more");
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Answer in Needs you/ }));
    expect(onNeedsYou).toHaveBeenCalledOnce();
    wait([]);
    expect(state()).toContain("Asleep");
    expect(screen.queryByRole("button", { name: /Answer in Needs you/ })).toBeNull();
  });

  it("says that a screen waits, not a card", () => {
    const surface: Waiting["card"] = {
      ...{ kind: "surface", id: "s", title: "Dates", slot: "stage", asker: "Main" },
      ...{ confidence: null, recommended: null, choices: [], multi: false, openedAt: 0 },
    };
    chat([woken(0), claude("a", text("Fine."))], { waiting: [{ ...asks("1"), card: surface }] });
    expect(state()).toContain("on #4211's screen");
  });
});

describe("a coordinator whose sessions are all done", () => {
  const ready = { ring: "done", status: "Done" } as const;
  const done = (id: string, pushed: boolean, commits: number, more: Partial<SessionInfo> = {}) =>
    snap(
      id,
      {
        startedBy: "co",
        title: `#42${id}`,
        branch: { name: `b${id}`, pushed },
        workLeft: { commits, files: 0 },
        ...more,
      },
      ready,
    );
  const messages = [woken(0), claude("a", text("All are done."))];
  const open = () => screen.queryByRole("button", { name: /^Open Landing/ });

  it("is done, and opens Landing by its button and ⌘↵ while commits wait to be pushed", () => {
    const { onLanding } = chat(messages, { sessions: [done("1", false, 3), done("2", false, 1)] });
    expect(state()).toBe("Donenothing is pushed");
    expect(open()?.getAttribute("data-variant")).toBe("primary");
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    fireEvent.click(open() as HTMLElement);
    vi.setSystemTime(NOW + 1000);
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    expect(onLanding).toHaveBeenCalledTimes(2);
  });

  it("says how much is pushed, and offers nothing once all of it is", () => {
    const { move } = chat(messages, { sessions: [done("1", true, 0), done("2", false, 1)] });
    expect(state()).toBe("Donenot all of it is pushed");
    expect(open()).toBeTruthy();
    move([done("1", true, 0)]);
    expect(state()).toBe("Doneall of it is pushed");
    expect(open()).toBeNull();
    expect(screen.getByText(/^Last woken/)).toBeTruthy();
  });

  it("isn't while one works, stopped, has files that aren't committed or a folder that can't be read", () => {
    const { move } = chat(messages, { sessions: [] });
    const rest = [
      filter(),
      snap("1", { startedBy: "co", state: "stopped", stoppedAt: NOW }, { ring: "done", status: "Stopped" }),
      done("1", false, 1, { workLeft: { commits: 1, files: 2 } }),
      done("1", false, 1, { workLeft: null }),
    ];
    for (const one of rest) {
      move([done("2", false, 1), one]);
      expect(state()).toContain("Asleep");
      expect(open()).toBeNull();
    }
  });

  it("offers a card that waits first, and starting itself again once it stopped", () => {
    const sessions = [done("1", false, 1)];
    chat(messages, { sessions, waiting: [asks("1")] });
    expect(open()).toBeNull();
    cleanup();
    chat(messages, { sessions, self: { state: "stopped", stoppedAt: NOW, exitCode: 137, error: "Killed" } });
    expect(open()).toBeNull();
  });
});

describe("a coordinator that stopped", () => {
  const ERROR = "API Error: 529 overloaded_error";
  const broke: TurnInfo = { startedAt: WOKEN, endedAt: NOW, end: "error", error: ERROR, tries: 3 };
  const failed = { error: ERROR, stoppedAt: NOW };
  const band = () => document.querySelector(".kd-ended-error");
  const words = () => [...(band()?.querySelectorAll("h4, p") ?? [])].map((el) => el.textContent);

  it("says why, what goes on without it, and starts again by its button and R", () => {
    const { startAgain } = chat([woken(0, broke), claude("a", text(ERROR))], { self: failed });
    expect(words()).toEqual([
      "The coordinator stopped. The request failed three times.",
      ERROR,
      "Your two sessions keep running, and nothing is watching them. Cards still reach Needs you. Nothing is decided without you while it is stopped.",
    ]);
    expect(state()).toBe(`Ended with an error${time(NOW)}`);
    expect(screen.getAllByText(ERROR)).toHaveLength(1);
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    fireEvent.click(within(band() as HTMLElement).getByRole("button", { name: /^Start it again/ }));
    fireEvent.keyDown(window, { key: "r" });
    expect(startAgain.mock.calls.map(([id]) => id)).toEqual(["co", "co"]);
    // In the message box R is a letter.
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "r" });
    fireEvent.keyDown(window, { key: "r", metaKey: true });
    expect(startAgain).toHaveBeenCalledTimes(2);
  });

  it.each([
    [1, "Your session keeps running, and nothing is watching it. Cards still reach Needs you. "],
    [0, ""],
  ])("counts the sessions that go on: %i", (count, first) => {
    const stopped = snap("2", { startedBy: "co", state: "stopped", stoppedAt: NOW }, { status: "Stopped" });
    const queued = snap("3", { startedBy: "co", state: "queued" }, { status: "Queued" });
    const sessions = [...(count > 0 ? [filter()] : []), stopped, queued];
    chat([woken(0, broke), claude("a", text(ERROR))], { self: failed, sessions });
    expect(words()[2]).toBe(`${first}Nothing is decided without you while it is stopped.`);
  });

  it("says that its process ended, after a turn that was done, and still leads to a card that waits", () => {
    const self = { state: "stopped" as const, stoppedAt: NOW, exitCode: 137, error: "Killed" };
    chat([woken(0), claude("a", text("Fine."))], { self, waiting: [asks("1")] });
    expect(words().slice(0, 2)).toEqual(["The coordinator stopped. Its process ended.", "Killed"]);
    expect(state()).toMatch(/^Done/);
    expect(screen.getByRole("button", { name: /Answer in Needs you/ })).toBeTruthy();
  });

  it("says that Claude rejected its token, which its turn has no error for, not that its process ended", () => {
    const refused = "OAuth token has expired";
    const self = { error: refused, stoppedAt: NOW };
    chat([woken(0, { startedAt: WOKEN, endedAt: NOW, end: "error" }), claude("a", text("Fine."))], { self });
    expect(words().slice(0, 2)).toEqual(["The coordinator stopped. Claude rejected its token.", refused]);
  });
});

describe("a coordinator whose session stopped", () => {
  const stopped = (id: string, stoppedAt: number, title: string) =>
    snap(
      id,
      { startedBy: "co", title, state: "stopped", stoppedAt, error: "Killed", exitCode: 137 },
      { status: "Stopped" },
    );
  const both = [stopped("2", NOW, "#4220 Dependency upgrade"), stopped("1", NOW - MINUTE, "#4215 Report export")];

  it("waits for you to start the first that stopped, by its button and R, or to open it, by its button and ↵", () => {
    const { startAgain, onOpen, move } = chat([woken(0), claude("a", text("Fine."))], { sessions: both });
    expect(state()).toBe("Waiting for youno rule lets me restart a session");
    const start = screen.getByRole("button", { name: /^Start it again/ });
    expect(start.getAttribute("data-variant")).toBe("primary");
    fireEvent.click(start);
    fireEvent.keyDown(window, { key: "R" });
    expect(startAgain.mock.calls.map(([id]) => id)).toEqual(["1", "1"]);
    const open = screen.getByRole("button", { name: /^Open #4215/ });
    fireEvent.click(open);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onOpen.mock.calls).toEqual([["1"], ["1"]]);
    // On a button ↵ presses that button, and nothing else.
    fireEvent.keyDown(start, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledTimes(2);
    move([filter(), upgrade]);
    expect(state()).toContain("Asleep");
    expect(screen.queryByRole("button", { name: /^Start it again/ })).toBeNull();
  });

  it("puts a card that waits first", () => {
    chat([woken(0), claude("a", text("Fine."))], {
      ...{ sessions: [filter(), stopped("2", NOW, "#4215 Report export")], waiting: [asks("1")] },
    });
    expect(state()).toContain("on #4211's card");
    const variants = ["Answer in Needs you", "Start it again", "Open #4215"].map((name) =>
      screen.getByRole("button", { name: new RegExp(`^${name}`) }).getAttribute("data-variant"),
    );
    expect(variants).toEqual(["primary", "secondary", "secondary"]);
  });

  it("says why it couldn't be started", async () => {
    const { startAgain, move } = chat([woken(0), claude("a", text("Fine."))], { sessions: both });
    startAgain.mockRejectedValueOnce(new Error("Session 1 is still starting"));
    fireEvent.keyDown(window, { key: "r" });
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't start it again: Session 1 is still starting");
    // You started it in its own view.
    move([upgrade, snap("1", { startedBy: "co", title: "#4215 Report export" })]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a coordinator whose session asks in its chat", () => {
  const AT = NOW - 2 * MINUTE;
  const RULE = "Add a dependency a session asks for";
  const question = "Should I add it?";
  const passedOn = { question, why: "nothing you said covers a new dependency", rule: RULE };
  const report = (info: Partial<SessionInfo> = {}, id = "3") =>
    snap(id, { startedBy: "co", title: "#4215 Report export", asked: { question, at: AT }, ...info });
  const said = [woken(0), claude("a", text("#4215 asks something I may not answer."))];
  const button = (name: RegExp) => screen.queryByRole("button", { name });
  const press = (key: string, more: object = {}) => fireEvent.keyDown(window, { key, ...more });
  const caption = () => document.querySelector(".kd-under-caption")?.textContent;

  it("waits for you with a reply by its button and ↵, also when it passed nothing on, until that is answered", () => {
    const { onReply, move } = chat(said, { sessions: [filter(), report()] });
    expect(state()).toBe("Waiting for you2 min, on #4215's question");
    const reply = button(/^Reply to #4215/) as HTMLElement;
    expect(reply.getAttribute("data-variant")).toBe("primary");
    fireEvent.click(reply);
    press("Enter");
    expect(onReply.mock.calls).toEqual([["3"], ["3"]]);
    expect(button(/^Make it a rule/)).toBeTruthy();
    expect(caption()).toBeUndefined();
    move([filter(), snap("3", { startedBy: "co", title: "#4215 Report export" }, { ring: "working" })]);
    expect(state()).toContain("Asleep");
    expect(button(/^Reply to/)).toBeNull();
    expect(button(/^Make it a rule/)).toBeNull();
    press("Enter");
    press("R", { shiftKey: true });
    expect(onReply).toHaveBeenCalledTimes(2);
  });

  it("makes a draft of the rule it suggests by its button and ⇧R, which its next word and a second press leave alone", () => {
    const { onDraft, drafts, startAgain, move } = chat(said, {
      sessions: [report({ asked: { question, at: AT, passedOn } })],
    });
    press("R");
    expect(startAgain).not.toHaveBeenCalled();
    expect(onDraft).not.toHaveBeenCalled();
    press("R", { shiftKey: true });
    const [draft] = drafts.of("co").drafts;
    expect(draft).toMatchObject({ text: RULE, from: { session: "3", name: "#4215", at: AT } });
    expect(onDraft).toHaveBeenCalledExactlyOnceWith(draft?.key);
    expect(caption()).toBe("A draft rule is waiting in Rules.");

    act(() => drafts.write("co", draft?.key ?? "", "Add a small dependency"));
    move([report({ asked: { question, at: AT, passedOn: { ...passedOn, rule: "Add anything" } } })]);
    fireEvent.click(button(/^Make it a rule/) as HTMLElement);
    move([report()]);
    fireEvent.click(button(/^Make it a rule/) as HTMLElement);
    expect(onDraft).toHaveBeenCalledTimes(3);
    expect(drafts.of("co").drafts.map((d) => d.text)).toEqual(["Add a small dependency"]);
  });

  it("begins that draft empty where it suggested nothing", () => {
    const { drafts } = chat(said, { sessions: [report()] });
    press("R", { shiftKey: true });
    expect(drafts.of("co").drafts).toMatchObject([{ text: "" }]);
  });

  it("says that the draft waits also once the question is answered, and nothing more once you discard it", () => {
    const { drafts, move } = chat(said, { sessions: [report()] });
    press("R", { shiftKey: true });
    move([filter()]);
    expect(caption()).toBe("A draft rule is waiting in Rules.");
    act(() => drafts.end("co", drafts.of("co").drafts[0]?.key ?? "", "discarded"));
    expect(caption()).toMatch(/^Last woken/);
    // Nor does it say it of one you began on the page yourself.
    act(() => void drafts.begin("co", "/work/shop-web", null, "Go on"));
    expect(caption()).toMatch(/^Last woken/);
  });

  it("leaves the question to answer once you saved the rule, which covers the next one", () => {
    const { drafts, move } = chat(said, { sessions: [report()] });
    press("R", { shiftKey: true });
    act(() => drafts.end("co", drafts.of("co").drafts[0]?.key ?? "", "saved"));
    expect(caption()).toBe("Saved as a standing rule. It covers the next time, not this one.");
    expect(button(/^Reply to #4215/)).toBeTruthy();
    expect(button(/^Make it a rule/)).toBeNull();
    move([report({ asked: { question, at: NOW } })]);
    expect(caption()).toBeUndefined();
    expect(button(/^Make it a rule/)).toBeTruthy();
  });

  it("answers the one that has waited longest first, after a card and before a session that stopped", () => {
    const later = report({ title: "#4230 Slow search", asked: { question, at: NOW } }, "4");
    const stopped = snap(
      "5",
      { startedBy: "co", title: "#4231 Menu", stoppedAt: NOW, error: "Killed" },
      { status: "Stopped" },
    );
    const { onReply, onOpen, wait } = chat(said, { sessions: [later, report(), stopped, filter()] });
    expect(state()).toContain("on #4215's question and 1 more");
    press("Enter");
    expect(onReply).toHaveBeenCalledExactlyOnceWith("3");
    expect(onOpen).not.toHaveBeenCalled();
    expect(button(/^Open #4231/)?.textContent).toBe("Open #4231");
    wait([asks("1", NOW)]);
    expect(state()).toBe("Waiting for youon #4211's card and 2 more");
    const names = [/^Answer in/, /^Reply to/, /^Make it/, /^Start it/];
    expect(names.map((name) => button(name)?.getAttribute("data-variant"))).toEqual([
      "primary",
      ...["secondary", "secondary", "secondary"],
    ]);
  });

  it("leads to the card of a session that has both, and doesn't count it twice", () => {
    chat(said, { sessions: [report()], waiting: [asks("3")] });
    expect(state()).toBe("Waiting for you2 min, on #4215's card");
    expect(button(/^Reply to/)).toBeNull();
  });

  it.each<[string, Partial<SessionInfo>]>([
    ["another coordinator's session", { startedBy: "other" }],
    ["one you marked done", { done: true }],
    ["one that stopped", { stoppedAt: NOW }],
  ])("doesn't wait for you on %s", (_what, info) => {
    chat(said, { sessions: [report(info)] });
    expect(state()).toContain("Asleep");
    expect(button(/^Reply to/)).toBeNull();
  });

  it("doesn't show as a step that it passed the question on or read your words, unless that failed", () => {
    const call = (name: string, id: string, result: string, more: object = {}): MessagePart[] =>
      [
        { type: "tool-call", id, name: `mcp__moonvane-coordinator__${name}`, arguments: "{}", state: "input-complete" },
        { type: "tool-result", toolCallId: id, content: result, state: "complete", ...more },
      ] as never;
    const steps = () => document.querySelector(".kd-turn-claude")?.textContent;
    chat([woken(0), claude("a", ...call("list_words", "l", "{}"), ...call("pass_on", "p", "{}"), text("#4215 asks."))]);
    expect(steps()).not.toMatch(/tool/);
    cleanup();
    chat([woken(0), claude("a", ...call("pass_on", "p", "No", { state: "error", error: "No" }), text("#4215 asks."))]);
    expect(steps()).toMatch(/pass_onfailed/);
  });
});

describe("a coordinator whose sessions the 5-hour window holds back", () => {
  const RESETS = NOW + 51 * MINUTE;
  const paused: Limits = {
    sessions: 3,
    turns: 40,
    dollars: 30,
    spentUp: {},
    share: 80,
    raisedAt: null,
    window: { used: 80, resetsAt: RESETS },
  };
  const fix = (info: Partial<SessionInfo>) => snap("3", { startedBy: "co", title: "Fix build 1223.4", ...info });
  const queued = fix({ state: "queued" });
  const messages = [woken(0), claude("a", text("The brief is written."))];
  const notice = () => document.querySelector(".kd-under-notice p")?.textContent ?? null;
  const raiseButton = () => screen.queryByRole("button", { name: /^Raise for today/ });

  it("says until when, and raises the share for today by its button and ⇧L", () => {
    const onRaise = vi.fn(async () => undefined);
    chat(messages, { sessions: [filter(), queued], limits: paused, onRaise });
    expect(notice()).toBe(
      `Paused. The 5-hour window is at 80%. No new sessions until it resets at ${time(RESETS)}. The running ones go on.`,
    );
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    fireEvent.click(raiseButton() as HTMLElement);
    fireEvent.keyDown(window, { key: "L", shiftKey: true });
    expect(onRaise).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "L", shiftKey: true });
    expect(onRaise).toHaveBeenCalledTimes(2);
  });

  it("says why it couldn't be raised", async () => {
    const onRaise = () => Promise.reject(new Error("There is nothing to raise now."));
    chat(messages, { sessions: [queued], limits: paused, onRaise });
    await act(async () => void fireEvent.click(raiseButton() as HTMLElement));
    expect(screen.getByText(/Couldn't raise it for today: There is nothing to raise now\./)).toBeTruthy();
  });

  it("offers no raise where that lets none start", () => {
    for (const limits of [
      { ...paused, window: { used: 90, resetsAt: RESETS } },
      { ...paused, share: 90, window: { used: 92, resetsAt: RESETS } },
      { ...paused, raisedAt: NOW, window: { used: 91, resetsAt: RESETS } },
    ]) {
      chat(messages, { sessions: [queued], limits });
      expect(notice()).toMatch(/^Paused\./);
      expect(raiseButton()).toBeNull();
      cleanup();
    }
  });

  it("says once it is raised up to where, and what started since", () => {
    const raised: Limits = { ...paused, raisedAt: NOW - 2 * MINUTE, window: { used: 81, resetsAt: RESETS } };
    const started = fix({ begunAt: NOW - MINUTE });
    chat(messages, { sessions: [filter(), started], limits: raised });
    expect(notice()).toBe(
      `Raised for today. New sessions may start until the 5-hour window is at 90%. Fix build 1223.4 started at ${time(NOW - MINUTE)}.`,
    );
    cleanup();
    const after = snap("4", { startedBy: "co", title: "#4231 Totals", begunAt: NOW });
    chat(messages, { sessions: [after, started], limits: raised });
    expect(notice()).toMatch(/Fix build 1223\.4 started at .+, and 1 more since\.$/);
  });

  it("says once the day's dollars are spent that it sleeps until midnight or you write, with no raise", () => {
    const spent = { ...paused, spentUp: { c00d1a7e: 31 } };
    const rests = [woken(0), { ...claude("a", text("Two run.")) }];
    chat(rests, { sessions: [filter()], limits: spent });
    expect(notice()).toBe(
      "Paused. The coordinator and its sessions spent $31 today. No new sessions, and nothing wakes it, until midnight. The running ones go on, and it answers what you write. To go on today, raise Dollars per day in Settings.",
    );
    expect(raiseButton()).toBeNull();
    expect(screen.getByText(/, until midnight, or you write$/)).toBeTruthy();
    cleanup();
    chat(rests, { sessions: [filter()], limits: { ...paused, spentUp: { "0therc00": 31 } } });
    expect(notice()).toBeNull();
    expect(screen.getByText(/, until something happens$/)).toBeTruthy();
  });

  it("says nothing of it while the one that waits has no free place either", () => {
    chat(messages, { sessions: [filter(), queued], limits: { ...paused, sessions: 1 } });
    expect(notice()).toBeNull();
  });

  it("says nothing of it while none of its sessions waits or started by a raise", () => {
    for (const limits of [paused, { ...paused, raisedAt: NOW }]) {
      chat(messages, { sessions: [filter()], limits });
      expect(notice()).toBeNull();
      cleanup();
    }
  });
});

describe("the turn whose sessions you started", () => {
  const start = (sessions: object[], output: string): MessagePart[] => [
    text("Three sessions, each in a worktree of its own. Nothing has started."),
    {
      ...{ type: "tool-call", id: "s", name: "mcp__moonvane-coordinator__start_sessions", arguments: "" },
      ...{ input: { sessions }, state: "input-complete" },
    },
    { type: "tool-result", toolCallId: "s", content: output, state: "complete" },
    text("They run."),
  ];
  const fold = () => within(folds()[0] as HTMLElement);

  it("folds to what it proposed, and when you started them", () => {
    const output = JSON.stringify({ startedAt: WOKEN, sessions: [] });
    chat([you("u", "Do both", turn(NOW)), claude("a", ...start([{}, {}, {}], output)), you("n", "Next")]);
    expect(fold().getByText("Three sessions, each in a worktree of its own.")).toBeTruthy();
    expect(fold().getByText(`You started them at ${time(WOKEN)}`)).toBeTruthy();
  });

  it("folds to its answer when one of them didn't start", () => {
    const sessions = [{ name: "#4211" }, { name: "#4220", error: "The session ended before it was ready." }];
    // As a stored conversation can have it: JSON in JSON.
    const output = JSON.stringify([{ type: "text", text: JSON.stringify({ startedAt: WOKEN, sessions }) }]);
    chat([you("u", "Do both", turn(NOW)), claude("a", ...start([{}, {}], output)), you("n", "Next")]);
    expect(fold().getByText("They run.")).toBeTruthy();
    expect(fold().queryByText(/^You started/)).toBeNull();
  });

  it("folds to when the one that waited in the queue started, once a wake says so", () => {
    const LINK = "5f0e9a64";
    const output = JSON.stringify({
      startedAt: WOKEN,
      sessions: [{ name: "Fix", id: LINK, queued: "It starts once …" }],
    });
    const asked = [you("u", "Do it", turn(NOW)), claude("a", ...start([{}], output))];
    const wake = (of: string): UIMessage => ({
      ...{ id: "w", role: "user", parts: [{ type: "text", content: `09:31 [Fix](session:${of}) ${LEFT_QUEUE}.` }] },
      metadata: {
        ...{ [TURN_FLAG]: turn(NOW) },
        [SAID_FLAG]: { who: "moonvane", label: "wake", wake: { at: NOW, headline: "x", more: 0, sent: NOW } },
      },
    });
    chat([...asked, wake("9f2c41d7"), claude("b", text("Fine."))]);
    expect(fold().getByText(`You started it at ${time(WOKEN)}`)).toBeTruthy();
    cleanup();
    chat([...asked, wake(LINK), claude("b", text("Fine."))]);
    expect(fold().getByText(`started at ${time(new Date(NOW).setHours(9, 31, 0, 0))}`)).toBeTruthy();
  });

  it("leaves the time out where a stored conversation doesn't have it, and says it of one session", () => {
    chat([you("u", "Do it", turn(NOW)), claude("a", ...start([{}], "")), you("n", "Next")]);
    expect(fold().getByText("You started it")).toBeTruthy();
  });
});

it.each(["list_sessions", "read_notes"])("doesn't show a %s as a step, but one that failed", (tool) => {
  const look = (id: string, state: "complete" | "error"): MessagePart[] => [
    {
      ...{ type: "tool-call", id, name: `mcp__moonvane-coordinator__${tool}`, arguments: "{}" },
      state: "input-complete",
    },
    { type: "tool-result", toolCallId: id, content: "[]", state },
  ];
  chat([you("u", "How is it?", turn(NOW)), claude("a", ...look("l", "complete"), text("Fine."))]);
  expect(screen.queryByRole("button", { name: /step/ })).toBeNull();
  cleanup();
  chat([you("u", "How is it?", turn(NOW)), claude("a", ...look("l", "error"), text("Fine."))]);
  expect(screen.getByRole("button", { name: /step/ })).toBeTruthy();
});

describe("a coordinator's question about a conflict", () => {
  const wake = { at: WOKEN, headline: FOUND_CONFLICT, more: 0 };
  const found: UIMessage = {
    ...you("w", "08:58 They would conflict", turn(WOKEN)),
    metadata: { [TURN_FLAG]: turn(WOKEN), [SAID_FLAG]: { who: "moonvane", label: "wake", wake } },
  };
  const branch = (pushed: boolean) => ({ branch: { name: "lanes/x", pushed } });
  const its = (...pushed: boolean[]) =>
    pushed.map((p, i) => snap(String(i), { startedBy: "co", title: `#${i}`, link: `0000000${i}`, ...branch(p) }));
  const caption = () => document.querySelector(".kd-under-caption")?.textContent ?? null;
  const answer = claude("a", text("Which gives way?"));
  const from = `From the merge forecast at ${time(WOKEN)}`;

  it("says under it that it is from the merge forecast, and that nothing is pushed while nothing is", () => {
    const { move } = chat([found, answer], { cards: [{ ...card, coordinator: true }], sessions: its(false, false) });
    expect(caption()).toBe(`${from} · nothing is pushed`);
    move(its(false, true));
    expect(caption()).toBe(from);
  });

  it("says so only while it asks, and only of a turn that a conflict woke it for", () => {
    chat([found, answer], { sessions: its(false) });
    expect(caption()).toBe(`Last woken ${time(WOKEN)}, when the merge forecast found a conflict.`);
    cleanup();
    chat([woken(0), answer], { cards: [{ ...card, coordinator: true }], sessions: its(false) });
    expect(caption() ?? "").not.toMatch(/^From/);
  });
});

describe("what a coordinator decided without you", () => {
  /** A turn on a wake in which it noted a word and sent a message for each of `ids`. */
  const deciding = (id: string, ...ids: string[]): UIMessage[] => {
    const call = (tool: string, toolCallId: string, content: string): MessagePart[] => [
      {
        ...{ type: "tool-call", id: toolCallId, name: `mcp__moonvane-coordinator__${tool}`, arguments: "{}" },
        state: "input-complete",
      },
      { type: "tool-result", toolCallId, content, state: "complete" },
    ];
    const sent = ids.flatMap((d) => call("message_session", `m-${d}`, JSON.stringify({ decision: d, at: 1 })));
    return [
      { ...woken(0), id: `wake-${id}` },
      claude(id, ...call("note_word", `n-${id}`, '{"word":"w"}'), ...sent, text(`Told them ${id}.`)),
    ];
  };
  const [one, two] = [decision("d1", WOKEN), decision("d2", WOKEN + MINUTE)];
  const lines = () => [...document.querySelectorAll<HTMLElement>("[data-decided] li")];
  const words = () => lines().map((li) => li.textContent);
  const notices = () => [...document.querySelectorAll("[data-decided] [role=status] p")].map((p) => p.textContent);
  const press = (key: string) => fireEvent.keyDown(window, { key });

  it("stands under the turn that decided it, with your word for it, and in place of the caption", () => {
    chat(deciding("a", "d1", "d2"), { decided: [one, two, decision("elsewhere", NOW)] });
    expect(screen.getByRole("heading", { name: "Decided without you · 2" })).toBeTruthy();
    expect(words()).toEqual([
      `${time(WOKEN)}Told #4220 d1.Your word: “do d1”Take back`,
      `${time(WOKEN + MINUTE)}Told #4220 d2.Your word: “do d2”Take backU`,
    ]);
    expect(screen.queryByText(/^Last woken/)).toBeNull();
    // Its row says each, so no step does.
    expect(screen.queryByRole("button", { name: /step/ })).toBeNull();
  });

  it("names the standing rule it was under, and says once taken back that the rule stays", () => {
    const { takeBack, decide } = chat(deciding("a", "d1"), { decided: [{ ...one, rule: true, word: "Go on" }] });
    expect(words()).toEqual([`${time(WOKEN)}Told #4220 d1.Standing rule: go onTake backU`]);
    press("u");
    expect(takeBack).toHaveBeenCalledExactlyOnceWith("d1", undefined);
    decide([{ ...decision("d1", WOKEN, {}), rule: true, word: "Go on" }]);
    expect(notices()[0]).toMatch(
      /The standing rule stays until you remove it in Rules, and covers nothing more in that session\.$/,
    );
  });

  it("says that it was told under your word where you had just asked for it, and that this opened it again", () => {
    const [, answer] = deciding("a", "d1");
    const { decide } = chat([you("mine", "Have #4220 fix it.", turn(WOKEN)), answer as UIMessage], {
      decided: [{ ...one, word: "#4220 fix it", opened: true }],
    });
    expect(screen.getByRole("heading", { name: "Told under your word · 1" })).toBeTruthy();
    expect(words()[0]).toContain("Told #4220 d1. That took off its done mark.Your word: “#4220 fix it”");
    // Under an older word or a standing rule it decided without you, though you wrote the message.
    decide([{ ...one, opened: true }]);
    expect(screen.getByRole("heading", { name: "Decided without you · 1" })).toBeTruthy();
    decide([{ ...one, word: "#4220 fix it", rule: true }]);
    expect(screen.getByRole("heading", { name: "Decided without you · 1" })).toBeTruthy();
    decide([{ ...decision("d1", WOKEN, {}), opened: true }]);
    expect(lines()[0]?.querySelector("del")?.textContent).toBe("Told #4220 d1. That took off its done mark.");
  });

  it("names your answer with its time for what went under one", () => {
    chat(deciding("a", "d1"), { decided: [{ ...one, answered: WOKEN - MINUTE, word: "#42 first" }] });
    expect(words()).toEqual([
      `${time(WOKEN)}Told #4220 d1.Your answer at ${time(WOKEN - MINUTE)}: “#42 first”Take backU`,
    ]);
  });

  it("isn't there for a turn that decided nothing", () => {
    chat([woken(0), claude("a", text("Fine."))], { decided: [one] });
    expect(document.querySelector("[data-decided]")).toBeNull();
    expect(screen.getByText(/^Last woken/)).toBeTruthy();
  });

  it("leaves the messages as steps where MoonVane has no list of them any more", () => {
    chat(deciding("a", "d1"), { decided: [] });
    expect(document.querySelector("[data-decided]")).toBeNull();
    expect(screen.getByRole("button", { name: /2 steps/ })).toBeTruthy();
  });

  it("is taken back from its row, or the newest that still stands by U", () => {
    const { takeBack, decide } = chat(deciding("a", "d1", "d2"), { decided: [one, two] });
    fireEvent.click(within(lines()[0] as HTMLElement).getByRole("button", { name: /^Take back/ }));
    press("u");
    expect(takeBack.mock.calls.map(([d]) => d)).toEqual(["d1", "d2"]);
    decide([one, decision("d2", WOKEN + MINUTE, {})]);
    expect(words()[1]).toBe(`${time(WOKEN + MINUTE)}Told #4220 d2.Your word: “do d2”Taken back ${time(NOW)}`);
    press("u");
    expect(takeBack).toHaveBeenLastCalledWith("d1", undefined);
    decide([decision("d1", WOKEN, {}), decision("d2", WOKEN + MINUTE, {})]);
    press("u");
    expect(takeBack).toHaveBeenCalledTimes(3);
  });

  describe("while its session works on it", () => {
    const at = NOW - 2 * MINUTE;
    const works = snap("2", { ...upgrade.info, activeAt: at }, { ring: "working", status: "Working" });
    const box = () => screen.queryByRole("group", { name: "Take back what #4220 works on" });
    /** Pressed Take back on `d1`, which a session at work answers with a question. */
    async function asking(atWork: Partial<AtWork> = {}, sessions = [filter(), works], read = true) {
      const all = chat(deciding("a", "d1"), { decided: [one], sessions });
      all.takeBack.mockResolvedValueOnce({ since: at, first: true, commits: 2, ...atWork });
      press("u");
      await act(async () => undefined);
      all.takeBack.mockClear();
      if (read) vi.setSystemTime(Date.now() + UNREAD_MS);
      return all;
    }

    it("asks what should happen to its turn, and has taken back nothing yet", async () => {
      await asking();
      expect(box()?.querySelector("p")?.textContent).toBe(
        "#4220 is working on this now. Its turn has run for 2 min, with 2 commits so far. What should happen to it?",
      );
      expect(
        within(box() as HTMLElement)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["Stop it now↵", "Let it end its turnE", "Don't take backEsc"]);
      expect(words()[0]).toContain("Take back");
      expect(screen.queryByText("Taken back.")).toBeNull();
    });

    it.each<[string, ItsTurn["end"]]>([
      ["Enter", "stop"],
      ["e", "finish"],
    ])("takes it back on %s, with its turn to %s", async (key, end) => {
      const { takeBack } = await asking();
      press(key);
      expect(takeBack.mock.calls).toEqual([["d1", { since: at, end }]]);
      expect(box()).toBeNull();
    });

    it("takes nothing back on Esc", async () => {
      const { takeBack } = await asking();
      press("Escape");
      expect(takeBack).not.toHaveBeenCalled();
      expect(box()).toBeNull();
    });

    it("isn't answered by a held ↵ that pressed Take back", async () => {
      const { takeBack } = await asking();
      expect(document.activeElement).toBe(box());
      fireEvent.keyDown(document.activeElement as Element, { key: "Enter", repeat: true });
      expect(takeBack).not.toHaveBeenCalled();
    });

    it("isn't answered by a key you pressed before you could read it", async () => {
      const { takeBack } = await asking({}, undefined, false);
      press("Enter");
      press("e");
      press("Escape");
      expect(takeBack).not.toHaveBeenCalled();
      expect(box()).toBeTruthy();
    });

    it("leaves the focus where you write, and your letters with it", async () => {
      const field = document.body.appendChild(document.createElement("textarea"));
      field.focus();
      const { takeBack } = await asking();
      expect(document.activeElement).toBe(field);
      fireEvent.keyDown(field, { key: "e" });
      expect(takeBack).not.toHaveBeenCalled();
      field.remove();
    });

    it("has its keys before all others of the window", async () => {
      const others = vi.fn((e: KeyboardEvent) => e.defaultPrevented);
      await asking();
      window.addEventListener("keydown", others);
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(box()).toBeNull();
      expect(others).not.toHaveBeenCalled();
      window.removeEventListener("keydown", others);
    });

    it("has ↵ before a session that stopped", async () => {
      const gone = { ...filter().info, state: "stopped" as const, stoppedAt: NOW, error: "Killed", exitCode: 137 };
      const { takeBack, onOpen } = await asking({}, [snap("1", gone, { status: "Stopped" }), works]);
      press("Enter");
      expect(takeBack).toHaveBeenCalledOnce();
      expect(onOpen).not.toHaveBeenCalled();
    });

    it("asks no more once that turn is over", async () => {
      const { move, takeBack } = await asking();
      move([filter(), snap("2", { ...upgrade.info, activeAt: NOW })]);
      expect(box()).toBeNull();
      press("Enter");
      expect(takeBack).not.toHaveBeenCalled();
    });

    it.each<[Partial<AtWork>, string]>([
      [{ commits: 0 }, "is working on this now. Its turn has run for 2 min, with no commits so far."],
      [
        { first: false, commits: 1 },
        "is still working after it got this. Its turn has run for 2 min, with 1 commit since it got it.",
      ],
      [{ commits: null }, "What it committed since it got it couldn't be counted, so look in Review."],
    ])("says what it did so far: %o", async (atWork, said) => {
      await asking(atWork);
      expect(box()?.textContent).toContain(said);
    });

    it("says once taken back that its turn was stopped", async () => {
      const { decide } = await asking();
      decide([decision("d1", WOKEN, { told: "waits", stopped: true })]);
      expect(notices()).toEqual(["Taken back. #4220 is stopping, and is then told that the message no longer stands."]);
      decide([decision("d1", WOKEN, { stopped: true })]);
      expect(notices()).toEqual([
        "Taken back. #4220 was stopped in the middle of its turn, and told the message no longer stands and to wait for you.",
      ]);
    });
  });

  it("says why it couldn't be taken back", async () => {
    const { takeBack } = chat(deciding("a", "d1"), { decided: [one] });
    takeBack.mockRejectedValueOnce(new Error("MoonVane has no such decision."));
    press("u");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't take it back: MoonVane has no such decision.",
    );
  });

  it.each<[Partial<TakenBack>, string]>([
    [
      { since: { turns: 1, commits: 1, subject: "New lockfile", files: 0 } },
      "Since it got it: 1 turn and 1 commit, “New lockfile”. Revert it in Review if you don't want it.",
    ],
    [
      { since: { turns: 3, commits: 2, subject: "Update the types", files: 1 } },
      "Since it got it: 3 turns and 2 commits, the last “Update the types”. 1 file isn't committed. Revert what you don't want in Review.",
    ],
    [
      { since: { turns: 1, commits: 0, subject: null, files: 2 } },
      "Since it got it: 1 turn and no commits. 2 files aren't committed. Revert what you don't want in Review.",
    ],
    [
      { since: { turns: 1, commits: 0, subject: null, files: 0 } },
      "Since it got it: 1 turn and no commits. There is nothing to revert.",
    ],
    [{ since: null }, "What it did since it got it couldn't be counted, so look in Review."],
    [{}, ""],
  ])("says what the session did since it got it: %o", (back, since) => {
    chat(deciding("a", "d1"), { decided: [decision("d1", WOKEN, back)] });
    const told = "Taken back. #4220 was told the message no longer stands and to wait for you.";
    expect(notices()).toEqual([[told, since].filter(Boolean).join(" ")]);
  });

  it("says how far the session heard of it", () => {
    const { decide, move } = chat(deciding("a", "d1"), { decided: [decision("d1", WOKEN, { told: "waits" })] });
    expect(notices()).toEqual(["Taken back. #4220 is told that the message no longer stands once its turn is over."]);
    move([snap("2", { ...upgrade.info, state: "stopped", stoppedAt: NOW })]);
    expect(notices()).toEqual([
      "Taken back. #4220 is stopped. It is told that the message no longer stands once you start it again.",
    ]);
    move([]);
    expect(notices()).toEqual(["Taken back. The session is closed, so it wasn't told. What it did stays as it is."]);
    expect(screen.queryByRole("button", { name: /^Open/ })).toBeNull();
    move([upgrade]);
    decide([decision("d1", WOKEN, { told: "never" })]);
    expect(notices()).toEqual([
      "Taken back. #4220 never got the message, so it was told nothing, and there is nothing to revert.",
    ]);
  });

  it("comes into view when you take one back, not when you open the chat later", () => {
    const seen: (string | null)[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      if (this.getAttribute("role") === "status") seen.push(this.textContent);
    });
    const { decide } = chat(deciding("a", "d1", "d2"), { decided: [decision("d1", WOKEN, { told: "never" }), two] });
    expect(seen).toEqual([]);
    decide([decision("d1", WOKEN, { told: "never" }), decision("d2", WOKEN, { at: NOW + 1 })]);
    const since = { turns: 1, commits: 0, subject: null, files: 0 };
    decide([decision("d1", WOKEN, { told: "never" }), decision("d2", WOKEN, { at: NOW + 1, since })]);
    expect(seen).toEqual([
      expect.stringContaining("#4220 was told"),
      expect.stringContaining("There is nothing to revert."),
    ]);
  });

  it("opens the session of the one taken back last by ↵, unless a session that stopped has that key", () => {
    const back = [decision("d1", WOKEN, { at: NOW }), { ...decision("d2", WOKEN, {}), session: "9f2c41d7" }];
    const [first, last] = [back[0] as Decided, { ...back[1], back: { at: NOW + 1, told: "told" } } as Decided];
    const { onOpen, move } = chat(deciding("a", "d1", "d2"), { decided: [first, last] });
    const names = () => screen.getAllByRole("button", { name: /^Open/ }).map((b) => b.textContent);
    expect(names()).toEqual(["Open #4220", "Open #4211↵"]);
    press("Enter");
    expect(onOpen.mock.calls).toEqual([["1"]]);
    move([
      filter(),
      snap(
        "2",
        { ...upgrade.info, state: "stopped", stoppedAt: NOW, error: "Killed", exitCode: 137 },
        { status: "Stopped" },
      ),
    ]);
    expect(names()).toEqual(["Open #4220", "Open #4211", "Open #4220↵"]);
    press("Enter");
    expect(onOpen.mock.calls).toEqual([["1"], ["2"]]);
  });

  describe("when you come with Look", () => {
    const messages = [...deciding("a", "d1"), ...deciding("b", "d2"), ...deciding("c")];
    const self = { decided: { count: 1, at: NOW } };
    /** The turns whose decisions were scrolled to. */
    const went = () => {
      const turns: (string | undefined)[] = [];
      vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
        if (this.hasAttribute("data-decided")) turns.push(this.closest<HTMLElement>("[data-turn]")?.dataset.turn);
      });
      return turns;
    };
    /** The two frames that going there takes. */
    const frames = () => act(() => new Promise((done) => setTimeout(done, 50)));

    it("goes to the newest turn with one you haven't seen", async () => {
      const turns = went();
      const { onLanded } = chat(messages, { decided: [one, two], self, land: "decided" });
      expect(onLanded).not.toHaveBeenCalled();
      await frames();
      expect(turns).toEqual(["wake-b"]);
      expect(onLanded).toHaveBeenCalledOnce();
    });

    it("goes nowhere when you have seen them all", async () => {
      const turns = went();
      const { onLanded } = chat(messages, { decided: [one, two], land: "decided" });
      expect(onLanded).toHaveBeenCalledOnce();
      await frames();
      expect(turns).toEqual([]);
    });

    it("waits for a turn that isn't in the chat yet, until you press something", async () => {
      const turns = went();
      const { onLanded } = chat(messages, { decided: [one, decision("gone", NOW)], self, land: "decided" });
      await frames();
      expect(onLanded).not.toHaveBeenCalled();
      press("j");
      expect(onLanded).toHaveBeenCalledOnce();
      expect(turns).toEqual([]);
    });
  });

  it("folds to how often, and keeps its keys to the newest turn", () => {
    const { takeBack } = chat(
      [
        ...deciding("a", "d1"),
        ...deciding("b", "d2", "d3"),
        ...deciding("c", "d4", "d5", "d6"),
        ...deciding("d", "d7"),
      ],
      { decided: [one, decision("d7", NOW)] },
    );
    const facts = folds().map((row) => /decided .*? without you/.exec(row.textContent ?? "")?.[0]);
    expect(facts).toEqual(["decided once without you", "decided twice without you", "decided three times without you"]);
    fireEvent.click(folds()[0] as HTMLElement);
    expect(words()).toEqual([
      `${time(WOKEN)}Told #4220 d1.Your word: “do d1”Take back`,
      `${time(NOW)}Told #4220 d7.Your word: “do d7”Take backU`,
    ]);
    press("u");
    expect(takeBack.mock.calls.map(([d]) => d)).toEqual(["d7"]);
  });
});
