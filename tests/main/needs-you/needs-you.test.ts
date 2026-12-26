import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectHostPort, SessionHub } from "@moonvane/core";
import {
  type AnswerMsg,
  type Card,
  type HostMsg,
  hostMsgOf,
  type ProposalCard,
  type WaitingSurface,
} from "@moonvane/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerFor } from "../../../src/main/needs-you/alerts.js";
import { NeedsYou, type QueueReplyMsg, type QueueRules } from "../../../src/main/needs-you/needs-you.js";
import {
  type Ask,
  type Entry,
  type PastAsk,
  quickSurfaceReply,
  summaryOf,
  type Waiting,
} from "../../../src/shared/cards.js";
import { Entries } from "../../../src/shared/entries.js";
import { allCount } from "../../helpers/all-count.js";

const OUTBOX_MS = 8000;
const NOW = Date.UTC(2026, 11, 17, 9);
const DAY = 86_400_000;

const historyFile = () => join(mkdtempSync(join(tmpdir(), "kladler-needs-you-")), "needs-you-history.json");

const card = (id: string): Card => ({ id, kind: "approval", tool: "Bash", detail: "ls", rule: null });
const proposal = (change: Partial<ProposalCard> = {}): ProposalCard => ({
  ...{ id: "p1", kind: "proposal", mode: null, model: null },
  sessions: [
    {
      folder: "/code/shop-web",
      name: "#4211 Date filter",
      brief: "Fix it.",
      branch: "lanes/4211",
      owns: "reports/filters",
    },
    {
      folder: "/code/shop-web",
      name: "#4215 Report export",
      brief: "Add it.",
      branch: "lanes/4215",
      owns: "reports/export",
    },
  ],
  ...change,
});
const surface = (id: string, confidence: WaitingSurface["confidence"] = "medium", openedAt = 10): WaitingSurface => ({
  id,
  title: `Surface ${id}`,
  slot: "stage",
  asker: "Main",
  confidence,
  recommended: "a",
  choices: [
    { id: "a", title: "Option A" },
    { id: "b", title: "Option B" },
  ],
  multi: false,
  openedAt,
});
const name = (e: Entry) => ("sessionId" in e ? `${e.sessionId}/${e.card.id}` : e.card.id);
const ids = (q: readonly Waiting[]) => q.map(name);

const pastAsk = (id: string, at: number, claudeSession: string | null = "c1"): PastAsk => ({
  id,
  kind: "question",
  asked: "Which layout?",
  outcome: "answered",
  said: "Rail right",
  sessionName: "kladler",
  cwd: "/w/kladler",
  claudeSession,
  since: at - 1000,
  at,
});

function needsYou(
  outboxMs = OUTBOX_MS,
  rules: Partial<QueueRules> = {},
  options: {
    sendAnswer?: (sessionId: string, msg: QueueReplyMsg) => boolean;
    file?: string;
    sessionMeta?: (sessionId: string) => { sessionName: string; cwd: string; claudeSession: string | null };
  } = {},
) {
  const now: QueueRules = { outboxMs, screens: true, order: "least-sure", ...rules };
  const file = options.file ?? historyFile();
  const log: string[] = [];
  const earlierEvents: (readonly PastAsk[])[] = [];
  const errors: unknown[] = [];
  const sent: [string, QueueReplyMsg][] = [];
  let queue: readonly Waiting[] = [];
  let sending: readonly Waiting[] = [];
  // `-` for each card that left the list, `+` for each that is news in it.
  const entries = new Entries(
    ({ news, gone }) => log.push(...gone.map((e) => `-${name(e)}`), ...news.map((e) => `+${name(e)}`)),
    (id) => id,
    allCount,
  );
  const q = new NeedsYou(
    {
      changed: (waiting, opened, held) => {
        entries.onCards(waiting, opened, held);
        queue = waiting;
        sending = held;
      },
      earlierChanged: (asks) => earlierEvents.push(asks),
    },
    options.sendAnswer ??
      ((sessionId, msg) => {
        sent.push([sessionId, msg]);
        return true;
      }),
    () => now,
    {
      file,
      sessionMeta:
        options.sessionMeta ?? ((id) => ({ sessionName: `session-${id}`, cwd: `/w/${id}`, claudeSession: `c-${id}` })),
      onError: (err) => errors.push(err),
    },
  );
  const openCard = (sessionId: string, id: string, custom?: Card) =>
    q.onHostMessage(sessionId, { type: "card", card: custom ?? card(id) });
  const closeCard = (sessionId: string, id: string) => q.onHostMessage(sessionId, { type: "card-closed", id });
  return {
    q,
    file,
    log,
    earlierEvents,
    errors,
    sent,
    now,
    openCard,
    closeCard,
    queue: () => ids(queue),
    sending: () => ids(sending),
  };
}

describe("cards.ts summaryOf", () => {
  it("summarises each kind of ask without exposing an approval's command", () => {
    expect(summaryOf({ id: "a", kind: "approval", tool: "Bash", detail: "curl -H TOKEN", rule: null })).toBe(
      "Approve Bash?",
    );
    expect(
      summaryOf({
        id: "t",
        kind: "trust",
        cwd: "/repo",
        settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
      }),
    ).toBe("Load this folder's settings?");
    expect(summaryOf({ id: "c", kind: "compact" })).toBe("Hand off or compact?");
    expect(summaryOf(proposal())).toBe("Start 2 sessions?");
    expect(summaryOf({ ...proposal(), sessions: proposal().sessions.slice(1) })).toBe("Start 1 session?");
    expect(summaryOf({ ...surface("s"), kind: "surface" })).toBe("Surface s");
    expect(
      summaryOf({
        id: "q",
        kind: "question",
        questions: [{ question: "Which layout?", header: "Layout", multiSelect: false, options: [] }],
      }),
    ).toBe("Which layout?");
    expect(summaryOf({ id: "q0", kind: "question", questions: [] })).toBe("Question");
  });
});

describe("needs-you.ts", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps every session's cards in one queue, oldest first", () => {
    const { log, queue, openCard, closeCard } = needsYou();
    openCard("s1", "x");
    openCard("s2", "y");
    openCard("s1", "z");
    expect(queue()).toEqual(["s1/x", "s2/y", "s1/z"]);
    closeCard("s1", "x");
    closeCard("s2", "y");
    closeCard("s1", "z");
    openCard("s2", "w");
    expect(log).toEqual(["+s1/x", "+s2/y", "+s1/z", "-s1/x", "-s2/y", "-s1/z", "+s2/w"]);
    expect(queue()).toEqual(["s2/w"]);
  });

  it("follows cards and surfaces full-set resets, duplicate-id idempotency, and ignores other host messages", () => {
    const { q, log, queue } = needsYou();
    q.onHostMessage("s1", { type: "cards", cards: [card("a")] });
    q.onHostMessage("s1", { type: "card", card: card("b") });
    // Duplicate card id in the same session is ignored.
    q.onHostMessage("s1", { type: "card", card: card("b") });
    q.onHostMessage("s1", { type: "surfaces", surfaces: [surface("s1", "low", 1)] });
    q.onHostMessage("s1", { type: "surface", surface: surface("s2", "low", 2) });
    // Cards reset drops missing cards without touching surfaces.
    q.onHostMessage("s1", { type: "cards", cards: [card("c")] });
    // Surfaces reset drops missing surfaces without touching cards.
    q.onHostMessage("s1", { type: "surfaces", surfaces: [surface("s2", "low", 2)] });
    // Non-card/surface host messages are ignored cleanly.
    q.onHostMessage("s1", { type: "ready" });
    q.onHostMessage("s1", { type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    q.onHostMessage("s1", { type: "turn" });
    q.onHostMessage("s1", { type: "idle" });
    q.onHostMessage("s1", { type: "spent", usd: 0.5, tokens: 900 });
    q.onHostMessage("s1", { type: "phase-done" });
    q.onHostMessage("s1", { type: "trust", cwd: "/repo", fingerprint: "fp" });

    expect(queue()).toEqual(["s1/s2", "s1/c"]);
    expect(q.waiting.find((w) => w.card.id === "s2")?.card).toMatchObject({ kind: "surface", title: "Surface s2" });
    expect(log).toEqual(["+s1/a", "+s1/b", "+s1/s1", "+s1/s2", "-s1/a", "-s1/b", "+s1/c", "-s1/s1"]);
    expect(q.earlier.map((a) => [a.id, a.outcome, a.said])).toEqual([
      ["s1", "dismissed", "Closed in its session"],
      ["b", "dismissed", "Closed in its session"],
      ["a", "dismissed", "Closed in its session"],
    ]);
  });

  it("puts the least sure first, then the oldest; a card that says nothing counts as medium", () => {
    vi.useFakeTimers();
    vi.setSystemTime(5000);
    const { q, queue, openCard } = needsYou();
    const openSurface = (id: string, confidence: WaitingSurface["confidence"], openedAt: number) =>
      q.onHostMessage("s1", { type: "surface", surface: surface(id, confidence, openedAt) });
    openSurface("sure", "high", 1000);
    openCard("s1", "ask");
    openSurface("unsure", "low", 4000);
    openSurface("middle", "medium", 2000);
    openSurface("silent", null, 3000);
    expect(queue()).toEqual(["s1/unsure", "s1/middle", "s1/silent", "s1/ask", "s1/sure"]);
  });

  it("sorts oldest first, or leaves surfaces out of the queue and its alerts, as the settings say", () => {
    // Surfaces that stop counting close their alerts; surfaces that count again alert as they rejoin.
    vi.useFakeTimers();
    vi.setSystemTime(5000);
    const { q, queue, log, now, openCard } = needsYou();
    const openSurface = (id: string, confidence: WaitingSurface["confidence"], openedAt: number) =>
      q.onHostMessage("s1", { type: "surface", surface: surface(id, confidence, openedAt) });
    openSurface("sure", "high", 1000);
    openCard("s1", "ask");
    openSurface("unsure", "low", 4000);
    now.order = "oldest";
    q.recount();
    expect(queue()).toEqual(["s1/sure", "s1/unsure", "s1/ask"]);
    now.screens = false;
    q.recount();
    expect(queue()).toEqual(["s1/ask"]);
    openSurface("later", "low", 6000);
    expect(log).toEqual(["+s1/sure", "+s1/ask", "+s1/unsure", "-s1/sure", "-s1/unsure"]);
    now.screens = true;
    q.recount();
    expect(queue()).toEqual(["s1/sure", "s1/unsure", "s1/ask", "s1/later"]);
    expect(log.slice(5)).toEqual(["+s1/sure", "+s1/unsure", "+s1/later"]);
  });

  it("says whether anything waits in a session, a surface the settings don't count too, and no answer in the outbox", () => {
    const { q, queue, openCard } = needsYou(OUTBOX_MS, { screens: false });
    q.onHostMessage("s1", { type: "surface", surface: surface("srf") });
    openCard("s2", "x");
    expect(queue()).toEqual(["s2/x"]);
    expect(["s1", "s2", "s3"].map((id) => q.waitsIn(id))).toEqual([true, true, false]);
    q.hold("s2", { type: "answer", id: "x", answer: { decision: "allow" } });
    q.onSessionEnded("s1");
    expect(["s1", "s2"].map((id) => q.waitsIn(id))).toEqual([false, false]);
  });

  it("stamps each card with when it joined the queue", () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 16, 12) });
    const { q, openCard } = needsYou();
    openCard("s1", "x");
    vi.advanceTimersByTime(60_000);
    openCard("s1", "y");
    expect(q.waiting.map((w) => w.since)).toEqual([Date.UTC(2026, 11, 16, 12), Date.UTC(2026, 11, 16, 12, 1)]);
  });

  it("drops a session's cards and surfaces when its session ends, and keeps the others", () => {
    const { q, queue, openCard } = needsYou();
    openCard("s1", "x");
    q.onHostMessage("s1", { type: "surface", surface: surface("srf") });
    openCard("s2", "y");
    q.onSessionEnded("s1");
    expect(queue()).toEqual(["s2/y"]);
    // Calling onSessionEnded again on an already-cleared session is a no-op.
    q.onSessionEnded("s1");
    expect(queue()).toEqual(["s2/y"]);
  });

  it("answers go to the card's own session, only while the card is open, and a card's never to a surface", () => {
    const { q, sent, openCard, closeCard } = needsYou();
    openCard("s2", "y");
    q.onHostMessage("s2", { type: "surface", surface: surface("srf") });
    const msg: AnswerMsg = { type: "answer", id: "y", answer: { decision: "allow" } };
    expect(q.answer("s1", msg)).toBe(false);
    expect(q.answer("s2", { type: "answer", id: "srf", answer: { decision: "allow" } })).toBe(false);
    expect(q.answer("s2", msg)).toBe(true);
    expect(sent).toEqual([["s2", msg]]);
    expect(q.card("s2", "y")?.id).toBe("y");
    closeCard("s2", "y");
    expect(q.answer("s2", msg)).toBe(false);
  });

  it("returns false from answer when the session sender refuses the message", () => {
    const { q, openCard } = needsYou(OUTBOX_MS, {}, { sendAnswer: () => false });
    openCard("s1", "y");
    expect(q.answer("s1", { type: "answer", id: "y", answer: { decision: "allow" } })).toBe(false);
  });
});

describe("the outbox", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const msg = (id: string): AnswerMsg => ({ type: "answer", id, answer: { decision: "allow" } });
  const deny = (id: string): AnswerMsg => ({ type: "answer", id, answer: { decision: "deny" } });
  function held(outboxMs = OUTBOX_MS) {
    vi.useFakeTimers();
    const n = needsYou(outboxMs);
    n.openCard("s1", "x");
    n.openCard("s1", "y");
    return n;
  }

  it("holds an answer 8s with its card out of the waiting list, then sends it", () => {
    const { q, sent, queue, sending } = held();
    expect(q.hold("s1", msg("x"))).toBe(OUTBOX_MS);
    expect([queue(), sending()]).toEqual([["s1/y"], ["s1/x"]]);
    vi.advanceTimersByTime(OUTBOX_MS - 1);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([["s1", msg("x")]]);
    expect(sending()).toEqual([]);
  });

  it("refuses direct card lookup and answer while a card is held in the outbox, and allows them after undo", () => {
    const { q, sent } = held();
    expect(q.hold("s1", msg("x"))).toBe(OUTBOX_MS);
    expect(q.card("s1", "x")).toBeUndefined();
    expect(q.answer("s1", deny("x"))).toBe(false);
    expect(sent).toEqual([]);
    expect(q.undo("x")).toBe(true);
    expect(q.card("s1", "x")?.id).toBe("x");
    expect(q.answer("s1", deny("x"))).toBe(true);
    expect(sent).toEqual([["s1", deny("x")]]);
  });

  it("takes back only what lets a session work as MoonVane quits, so Earlier never says Approved for what didn't run", () => {
    const { q, sent, queue, openCard } = held();
    openCard("s2", "z", {
      ...{ id: "z", kind: "approval", tool: "Bash", rule: null },
      detail: "npm run migrate\n# all of it",
    });
    q.hold("s1", msg("x"));
    q.hold("s1", deny("y"));
    q.hold("s2", { type: "answer", id: "z", answer: { decision: "always" } });
    expect(q.allowed("s2")).toEqual({ runs: "npm run migrate" });
    expect(q.allowed("s3")).toBeUndefined();
    q.takeBackAllowed();
    expect(queue()).toEqual(["s1/x", "s2/z"]);
    void q.flush(1000);
    expect(sent).toEqual([["s1", deny("y")]]);
    // Its session stops with the app.
    q.onSessionEnded("s2");
    expect(q.earlier[0]).toMatchObject({ id: expect.anything(), outcome: "expired" });
  });

  it("sends at once, with no undo, when the undo window is off", () => {
    const { q, sent, sending } = held(0);
    expect(q.hold("s1", msg("x"))).toBe(0);
    expect(q.hold("s1", msg("x"))).toBeNull();
    vi.advanceTimersByTime(0);
    expect(sent).toEqual([["s1", msg("x")]]);
    expect(sending()).toEqual([]);
    expect(q.undo("x")).toBe(false);
  });

  it("takes an answer back before it leaves, and not after", () => {
    const { q, sent, queue } = held();
    q.hold("s1", msg("x"));
    expect(q.undo("x")).toBe(true);
    expect(queue()).toEqual(["s1/x", "s1/y"]);
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(sent).toEqual([]);
    q.hold("s1", msg("x"));
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(q.undo("x")).toBe(false);
  });

  it("refuses a card that no longer waits or a surface, and drops a held answer whose card closes", () => {
    const { q, sent, sending, closeCard } = held();
    q.onHostMessage("s1", { type: "surface", surface: surface("srf") });
    expect(q.hold("s1", msg("gone"))).toBeNull();
    expect(q.hold("s2", msg("x"))).toBeNull();
    expect(q.hold("s1", msg("srf"))).toBeNull();
    q.hold("s1", msg("x"));
    closeCard("s1", "x");
    expect(sending()).toEqual([]);
    vi.advanceTimersByTime(OUTBOX_MS);
    expect(sent).toEqual([]);
  });

  it("resolves flush immediately when flushed cards close, without waiting on a poll interval", async () => {
    const { q, sent, closeCard } = held();
    q.hold("s1", msg("x"));
    let done = false;
    const flushed = q.flush(3000).then(() => {
      done = true;
    });
    expect(sent).toEqual([["s1", msg("x")]]);
    await Promise.resolve();
    expect(done).toBe(false);
    // Closing the card resolves flush on the very next microtask with zero timer advance.
    closeCard("s1", "x");
    await flushed;
    expect(done).toBe(true);
  });

  it("keys held answers by session and card id, and flushes only the named session for archiving", async () => {
    const { q, sent, openCard, closeCard } = held();
    openCard("s2", "x");
    q.hold("s1", msg("x"));
    q.hold("s2", deny("x"));
    const flushed = q.flush(3000, "s1");
    expect(sent).toEqual([["s1", msg("x")]]);
    // Closing s2's card does not satisfy s1's flush; closing s1's card does.
    closeCard("s1", "x");
    await flushed;
    expect(q.sending.map((w) => `${w.sessionId}/${w.card.id}`)).toEqual(["s2/x"]);
  });

  it("takes a proposal out while it starts, and puts it back in its place, alerting again, when that failed", () => {
    vi.setSystemTime(NOW);
    const h = needsYou();
    h.openCard("s1", "p1", proposal());
    vi.setSystemTime(NOW + 60_000);
    h.openCard("s2", "a1");
    h.openCard("s1", "p1", proposal({ starting: true }));
    h.openCard("s1", "p1", proposal({ starting: true }));
    expect(h.queue()).toEqual(["s2/a1"]);
    h.openCard("s1", "p1", proposal({ problem: "There is already a branch lanes/4211." }));
    expect(h.queue()).toEqual(["s1/p1", "s2/a1"]);
    expect(h.q.waiting[0]).toMatchObject({ since: NOW, card: { problem: "There is already a branch lanes/4211." } });
    expect(h.log).toEqual(["+s1/p1", "+s2/a1", "-s1/p1", "+s1/p1"]);
  });

  it("waits, when quitting, for a proposal's start to be past taking back", async () => {
    vi.useFakeTimers();
    const h = needsYou();
    h.openCard("s1", "p1", proposal());
    h.q.hold("s1", { type: "answer", id: "p1", answer: { start: ["Fix it.", "Add it."] } });
    let done = false;
    const flushed = h.q.flush(5000).then(() => {
      done = true;
    });
    h.openCard("s1", "p1", proposal({ starting: true }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(false);
    h.closeCard("s1", "p1");
    await flushed;
    expect(h.sent).toHaveLength(1);
  });

  it("gives up waiting on a session that doesn't close the card after waitMs", async () => {
    const { q } = held();
    q.hold("s1", msg("x"));
    let done = false;
    const flushed = q.flush(3000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(flushed).resolves.toBeUndefined();
    expect(done).toBe(true);
  });

  it("awaits an in-flight flush on a second flush (double-⌘Q) even though sending is now empty", async () => {
    const { q, sent, closeCard } = held();
    q.hold("s1", msg("x"));
    expect(q.flushing).toBe(false);
    let firstDone = false;
    let secondDone = false;
    const first = q.flush(3000).then(() => {
      firstDone = true;
    });
    expect(q.sending).toEqual([]);
    expect(q.flushing).toBe(true);
    // Second ⌘Q while the first flush still waits for s1/x to close: must wait for the same in-flight flush.
    const second = q.flush(3000).then(() => {
      secondDone = true;
    });
    expect(sent).toEqual([["s1", msg("x")]]);
    await Promise.resolve();
    expect([firstDone, secondDone]).toEqual([false, false]);
    closeCard("s1", "x");
    await Promise.all([first, second]);
    expect([firstDone, secondDone]).toEqual([true, true]);
    expect(q.flushing).toBe(false);
  });

  it("awaits both an in-flight flush and any newly held answer, while isolating unrelated sessions", async () => {
    const { q, openCard, closeCard } = held();
    openCard("s2", "z");
    q.hold("s1", msg("x"));
    const first = q.flush(3000, "s1");
    // Unrelated session s2 has nothing held or in flight: its flush settles immediately.
    let s2Done = false;
    await q.flush(3000, "s2").then(() => {
      s2Done = true;
    });
    expect(s2Done).toBe(true);
    // A new answer held on s1 plus a global quit flush waits for both the earlier s1/x and the new s1/y.
    q.hold("s1", msg("y"));
    let allDone = false;
    const all = q.flush(3000).then(() => {
      allDone = true;
    });
    closeCard("s1", "x");
    await first;
    await Promise.resolve();
    expect(allDone).toBe(false);
    closeCard("s1", "y");
    await all;
    expect(allDone).toBe(true);
    expect(q.flushing).toBe(false);
  });
});

describe("Earlier history inside NeedsYou", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("records how every kind of ask left, cutting long answers to 200 chars, and skips uncounted surfaces", () => {
    const { q, now, openCard } = needsYou();
    const cases: { open: () => void; close: () => void; outcome: PastAsk["outcome"]; said: string | null }[] = [
      {
        open: () => openCard("s1", "q1"),
        close: () =>
          q.onHostMessage("s1", {
            type: "card-closed",
            id: "q1",
            outcome: { answer: { answers: { "A?": "Yes", "B?": "No" } } },
          }),
        outcome: "answered",
        said: "Yes · No",
      },
      {
        open: () => openCard("s1", "a1"),
        close: () =>
          q.onHostMessage("s1", { type: "card-closed", id: "a1", outcome: { answer: { decision: "allow" } } }),
        outcome: "approved",
        said: null,
      },
      {
        open: () => openCard("s1", "a2"),
        close: () =>
          q.onHostMessage("s1", { type: "card-closed", id: "a2", outcome: { answer: { decision: "always" } } }),
        outcome: "approved",
        said: "Always",
      },
      {
        open: () => openCard("s1", "a3"),
        close: () =>
          q.onHostMessage("s1", {
            type: "card-closed",
            id: "a3",
            outcome: { answer: { decision: "deny", note: "use a temp dir" } },
          }),
        outcome: "denied",
        said: "use a temp dir",
      },
      {
        open: () => openCard("s1", "t1"),
        close: () => q.onHostMessage("s1", { type: "card-closed", id: "t1", outcome: { answer: { trusted: false } } }),
        outcome: "denied",
        said: null,
      },
      {
        open: () => openCard("s1", "p1", proposal()),
        close: () =>
          q.onHostMessage("s1", { type: "card-closed", id: "p1", outcome: { answer: { start: ["a", "b"] } } }),
        outcome: "approved",
        said: null,
      },
      {
        open: () => openCard("s1", "c1", { id: "c1", kind: "compact" }),
        close: () => q.onHostMessage("s1", { type: "card-closed", id: "c1", outcome: { answer: { compact: false } } }),
        outcome: "answered",
        said: "Hand off",
      },
      {
        open: () => openCard("s1", "c1b", { id: "c1b", kind: "compact" }),
        close: () => q.onHostMessage("s1", { type: "card-closed", id: "c1b", outcome: { answer: { compact: true } } }),
        outcome: "answered",
        said: "Compact",
      },
      {
        open: () => openCard("s1", "c2", { id: "c2", kind: "compact" }),
        close: () =>
          q.onHostMessage("s1", {
            type: "card-closed",
            id: "c2",
            outcome: { cancelled: "Claude Code compacted by itself" },
          }),
        outcome: "expired",
        said: "Claude Code compacted by itself",
      },
      {
        open: () => openCard("s1", "x1"),
        close: () =>
          q.onHostMessage("s1", {
            type: "card-closed",
            id: "x1",
            outcome: { cancelled: "The request was interrupted." },
          }),
        outcome: "dismissed",
        said: "The request was interrupted.",
      },
      {
        open: () => q.onHostMessage("s1", { type: "surface", surface: surface("sc1") }),
        close: () =>
          q.onHostMessage("s1", {
            type: "surface-closed",
            id: "sc1",
            outcome: { status: "sent", picks: ["Rail left"] },
          }),
        outcome: "answered",
        said: "Rail left",
      },
      {
        open: () => q.onHostMessage("s1", { type: "surface", surface: surface("sc2") }),
        close: () =>
          q.onHostMessage("s1", { type: "surface-closed", id: "sc2", outcome: { status: "superseded", picks: [] } }),
        outcome: "expired",
        said: "A newer surface took its place",
      },
      {
        open: () => q.onHostMessage("s1", { type: "surface", surface: surface("sc3") }),
        close: () =>
          q.onHostMessage("s1", { type: "surface-closed", id: "sc3", outcome: { status: "cancelled", picks: [] } }),
        outcome: "dismissed",
        said: null,
      },
      {
        open: () => openCard("s1", "end1"),
        close: () => q.onSessionEnded("s1"),
        outcome: "expired",
        said: "Its session ended",
      },
      {
        open: () => openCard("s1", "long"),
        close: () =>
          q.onHostMessage("s1", {
            type: "card-closed",
            id: "long",
            outcome: { answer: { answers: { "Q?": "x".repeat(500) } } },
          }),
        outcome: "answered",
        said: `${"x".repeat(199)}…`,
      },
    ];
    for (const c of cases) {
      c.open();
      c.close();
      expect(q.earlier[0]).toMatchObject({ outcome: c.outcome, said: c.said });
    }
    // A surface that stopped counting never enters Earlier.
    q.onHostMessage("s1", { type: "surface", surface: surface("skip") });
    now.screens = false;
    q.recount();
    q.onHostMessage("s1", { type: "surface-closed", id: "skip", outcome: { status: "sent", picks: ["A"] } });
    expect(q.earlier.some((a) => a.id === "skip")).toBe(false);
  });

  it("persists asks newest first, forgets asks older than 30 days and keeps at most 300", async () => {
    const file = historyFile();
    const seed = [
      pastAsk("old", NOW - 31 * DAY),
      ...Array.from({ length: 305 }, (_, i) => pastAsk(`n${i}`, NOW - i - 10)),
    ];
    writeFileSync(file, JSON.stringify(seed));
    vi.setSystemTime(NOW);
    const { q, openCard } = needsYou(OUTBOX_MS, {}, { file });
    const loaded = await q.loadHistory(NOW);
    expect(loaded).toHaveLength(300);
    expect(loaded.some((a) => a.id === "old")).toBe(false);

    openCard("s1", "fresh");
    q.onHostMessage("s1", { type: "card-closed", id: "fresh", outcome: { answer: { decision: "allow" } } });
    await expect.poll(() => (JSON.parse(readFileSync(file, "utf8")) as PastAsk[])[0]?.id).toBe("fresh");
    const saved = JSON.parse(readFileSync(file, "utf8")) as PastAsk[];
    expect(saved).toHaveLength(300);

    const next = needsYou(OUTBOX_MS, {}, { file }).q;
    expect((await next.loadHistory(NOW))[0]?.id).toBe("fresh");
  });

  it("still opens a list with a screen from before surfaces took their place, and shows it", async () => {
    const file = historyFile();
    const shown: PastAsk = { ...pastAsk("layout", NOW - 7 * DAY), kind: "screen", asked: "layout.html" };
    writeFileSync(file, JSON.stringify([shown]));
    expect(await needsYou(OUTBOX_MS, {}, { file }).q.loadHistory(NOW)).toEqual([shown]);
  });

  it("backfills claudeSession when a session learns it, and prunes evicted unopened asks past the 300 cap", async () => {
    const file = historyFile();
    const { q, earlierEvents, openCard } = needsYou(
      OUTBOX_MS,
      {},
      {
        file,
        sessionMeta: (id) => ({ sessionName: `s-${id}`, cwd: `/w/${id}`, claudeSession: null }),
      },
    );
    await q.loadHistory(NOW);
    openCard("s3", "trust");
    q.onHostMessage("s3", { type: "card-closed", id: "trust", outcome: { answer: { trusted: true } } });
    openCard("s4", "other");
    q.onHostMessage("s4", { type: "card-closed", id: "other", outcome: { answer: { trusted: true } } });

    expect(await q.sessionLearned("s3", "c3")).toBe(true);
    expect(await q.sessionLearned("s3", "c3")).toBe(false);
    expect(q.earlier.map((a) => [a.id, a.claudeSession])).toEqual([
      ["other", null],
      ["trust", "c3"],
    ]);
    expect(earlierEvents.at(-1)?.find((a) => a.id === "trust")?.claudeSession).toBe("c3");
    const saved = JSON.parse(readFileSync(file, "utf8")) as PastAsk[];
    expect(saved.find((a) => a.id === "trust")?.claudeSession).toBe("c3");

    // Evicting s4's unopened ask past 300 also drops it from the unopened index.
    for (let i = 0; i < 305; i++) {
      openCard("s5", `fill-${i}`);
      q.onHostMessage("s5", { type: "card-closed", id: `fill-${i}`, outcome: { answer: { decision: "allow" } } });
    }
    expect(q.earlier).toHaveLength(300);
    expect(await q.sessionLearned("s4", "c4")).toBe(false);
  });

  it("has an approval's command in Earlier while MoonVane runs, and never in the file (SS12)", async () => {
    const file = historyFile();
    const { q, openCard } = needsYou(OUTBOX_MS, {}, { file });
    openCard("s1", "a", { id: "a", kind: "approval", tool: "Bash", detail: "curl -H TOKEN", rule: null });
    q.onHostMessage("s1", { type: "card-closed", id: "a", outcome: { answer: { decision: "allow" } } });
    expect(q.earlier[0]).toMatchObject({ asked: "Approve Bash?", command: "curl -H TOKEN" });
    await expect.poll(() => existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toContain("Approve Bash?");
    expect(readFileSync(file, "utf8")).not.toContain("TOKEN");
  });

  it("refuses a malformed history file naming it, and reports write errors without losing the list", async () => {
    const file = historyFile();
    writeFileSync(file, JSON.stringify([{ id: "x" }]));
    await expect(needsYou(OUTBOX_MS, {}, { file }).q.loadHistory(NOW)).rejects.toThrow(file);

    // Writing to a path whose parent is an existing file triggers an ENOTDIR write error.
    const badPath = join(file, "nested.json");
    const { q, errors, openCard } = needsYou(OUTBOX_MS, {}, { file: badPath });
    openCard("s1", "a");
    q.onHostMessage("s1", { type: "card-closed", id: "a", outcome: { answer: { decision: "allow" } } });
    await expect.poll(() => errors.length).toBe(1);
    expect(q.earlier[0]?.id).toBe("a");
    expect(existsSync(badPath)).toBe(false);
  });
});

// vc's own types are not visible from here; the shapes used are the few calls below.
describe("needs-you.ts against SessionHub over its host port", () => {
  function session() {
    const root = mkdtempSync(join(tmpdir(), "kladler-test-"));
    const opened: Ask[] = [];
    let toHost: ((e: { data: unknown }) => void) | undefined;
    const queue = new NeedsYou(
      {
        changed: (_waiting, just) => opened.push(...just.map((w) => w.card)),
        earlierChanged: () => {},
      },
      (_sessionId, msg) => {
        if (!toHost) return false;
        toHost({ data: structuredClone(msg) });
        return true;
      },
      () => ({ outboxMs: OUTBOX_MS, screens: true, order: "least-sure" }),
      {
        file: join(root, "needs-you-history.json"),
        sessionMeta: () => ({ sessionName: "repo", cwd: "/repo", claudeSession: "c1" }),
        onError: () => {},
      },
    );
    const postToMain = (raw: HostMsg) => {
      const parsed = hostMsgOf(structuredClone(raw));
      if (parsed) queue.onHostMessage("s1", parsed);
    };
    const hub = new SessionHub({
      context: { cwd: "/repo", forkOf: null, sessionId: null },
      graceMs: 30,
      onHostMsg: postToMain,
    });
    connectHostPort(
      hub,
      {
        postMessage: postToMain,
        on: (_event: "message", fn: (e: { data: unknown }) => void) => {
          toHost = fn;
        },
      },
      { plan: () => {}, context: () => {}, trusted: () => {}, codeDrawings: () => undefined },
    );
    return { hub, queue, opened };
  }

  const ask = (hub: SessionHub) =>
    hub.cards.canUseTool(
      "AskUserQuestion",
      {
        questions: [
          {
            question: "Which layout?",
            header: "Layout",
            multiSelect: false,
            options: [
              { label: "Rail left", description: "" },
              { label: "Rail right", description: "" },
            ],
          },
        ],
      },
      { signal: new AbortController().signal, toolUseID: "t", requestId: "r" },
    );

  it("answers a question card from the main process, and records the answer in Earlier", async () => {
    const s = await session();
    const result = ask(s.hub);
    await expect.poll(() => s.opened.length).toBe(1);
    const first = s.opened[0];
    const msg = first ? answerFor(first, 1) : null;
    expect(msg && s.queue.answer("s1", msg)).toBe(true);
    expect(await result).toMatchObject({
      behavior: "allow",
      updatedInput: { answers: { "Which layout?": "Rail right" } },
    });
    await expect.poll(() => s.queue.earlier.length).toBe(1);
    expect(s.queue.earlier[0]).toMatchObject({
      id: first?.id,
      asked: "Which layout?",
      outcome: "answered",
      said: "Rail right",
    });
  });

  it("keeps a card open while only the main process is connected (window closed or hidden)", async () => {
    const s = await session();
    const tab = { send: () => {} };
    s.hub.connect(tab);
    let settled = false;
    const result = ask(s.hub).then((r) => {
      settled = true;
      return r;
    });
    await expect.poll(() => s.queue.waiting.length).toBe(1);
    s.hub.disconnect(tab);
    // Past the 30 ms of grace a closed tab has.
    await new Promise((r) => setTimeout(r, 120));
    expect(settled).toBe(false);
    const open = s.queue.waiting[0]?.card;
    const msg = open ? answerFor(open, 0) : null;
    if (msg) s.queue.answer("s1", msg);
    expect(await result).toMatchObject({ behavior: "allow" });
  });
});

describe("NeedsYou DSL surfaces", () => {
  afterEach(() => vi.useRealTimers());

  it("tracks blocking surfaces, sorts by confidence, and records Earlier outcomes", () => {
    const h = needsYou();
    h.q.onHostMessage("s1", { type: "surface", surface: surface("high-1", "high", 1) });
    h.q.onHostMessage("s1", { type: "surface", surface: surface("low-1", "low", 2) });
    expect(h.queue()).toEqual(["s1/low-1", "s1/high-1"]);

    h.q.onHostMessage("s1", {
      type: "surface-closed",
      id: "low-1",
      outcome: { status: "sent", picks: ["a"] },
    });
    expect(h.queue()).toEqual(["s1/high-1"]);
    expect(h.q.earlier[0]).toMatchObject({
      id: "low-1",
      kind: "surface",
      asked: "Surface low-1",
      outcome: "answered",
      said: "a",
    });
  });

  it("keeps two sessions' surfaces with the same id apart, and one revised in place where it waits", () => {
    const h = needsYou();
    for (const id of ["s1", "s2"]) h.q.onHostMessage(id, { type: "surface", surface: surface("plan") });
    expect(h.queue()).toEqual(["s1/plan", "s2/plan"]);
    h.q.onHostMessage("s1", { type: "surface", surface: { ...surface("plan"), title: "Plan, revised" } });
    expect(h.queue()).toEqual(["s1/plan", "s2/plan"]);
    expect(h.log).toEqual(["+s1/plan", "+s2/plan"]);
    expect(h.q.card("s1", "plan")).toMatchObject({ title: "Plan, revised" });
    expect(h.q.card("s2", "plan")).toMatchObject({ title: "Surface plan" });
  });

  it("holds a surface reply in the outbox with Undo and delivers it once the timer expires", () => {
    vi.useFakeTimers();
    const h = needsYou(3000);
    h.q.onHostMessage("s1", { type: "surface", surface: surface("pick-1") });

    const msg = { type: "surface-reply" as const, id: "pick-1", reply: quickSurfaceReply("pick-1", "b") };
    expect(h.q.hold("s1", msg)).toBe(3000);
    expect(h.queue()).toEqual([]);
    expect(h.sending()).toEqual(["s1/pick-1"]);

    expect(h.q.undo("pick-1")).toBe(true);
    expect(h.queue()).toEqual(["s1/pick-1"]);
    expect(h.sent).toEqual([]);

    expect(h.q.hold("s1", msg)).toBe(3000);
    vi.advanceTimersByTime(3000);
    expect(h.sent).toEqual([["s1", msg]]);
  });

  it("builds one-tap notification replies via answerFor for surfaces with up to four choices", () => {
    const ask: Ask = { ...surface("pick-2"), kind: "surface" };
    expect(answerFor(ask, 1)).toEqual({
      type: "surface-reply",
      id: "pick-2",
      reply: 'reply "pick-2" { pick "b" }',
    });
    expect(answerFor(ask, 5)).toBeNull();
  });
});
