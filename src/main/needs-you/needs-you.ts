// MoonVane: the Needs you queue (plan step 4) and its Earlier history (issue 518). Every card and waiting surface
// across all sessions, in the order Settings asks for, plus the asks that left kept in needs-you-history.json.
// Driven by parsed `HostMsg`s from `Sessions`; no Electron import, so Vitest runs it in plain Node.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type {
  AnswerMsg,
  Card,
  CardAnswer,
  CardOutcome,
  HostMsg,
  ProposalCard,
  SurfaceOutcome,
  SurfaceReplyMsg,
  WaitingSurface,
} from "@moonvane/core/protocol";
import {
  type Ask,
  commandOf,
  type Outcome,
  type PastAsk,
  type SurfaceAsk,
  summaryOf,
  type Waiting,
} from "../../shared/cards.js";
import type { QuitSession } from "../../shared/quitting.js";

/** A message the queue can answer or hold in the outbox: a card answer or a DSL surface reply. */
export type QueueReplyMsg = AnswerMsg | SurfaceReplyMsg;

/**
 * How an ask left: a card's answer or why it was cancelled, a surface's status and picks, "ended" when its
 * session's process ended with it still open, or undefined when the session didn't say (a list that no longer has it).
 */
type Closing = CardOutcome | SurfaceOutcome | "ended" | undefined;

/** An answer in the outbox; `until` is when it leaves (ms since the epoch). */
export type Answered = { item: Waiting; msg: QueueReplyMsg; until: number };

type Held = Answered & { timer: ReturnType<typeof setTimeout> };

type FlushWaiter = {
  pending: Set<Waiting>;
  promise: Promise<void>;
  resolve: () => void;
  timer: ReturnType<typeof setTimeout>;
};

/**
 * Least sure first (docs/design/README.md): surfaces carry Claude's confidence. Anything without
 * confidence counts as "medium", so neither jumps ahead of an unsure ask nor waits behind a sure one.
 */
const SURENESS = { low: 0, medium: 1, high: 2 } as const;
const sureness = (w: Waiting) => SURENESS[(w.card.kind === "surface" && w.card.confidence) || "medium"];

/** How long needs-you-history.json keeps an ask, and how many it keeps at most, newest first. */
const KEEP_MS = 30 * 86_400_000;
const KEEP = 300;
/** Characters of an answer kept: enough to recognise it, not a pasted essay. */
const MAX_SAID = 200;

const cutSaid = (s: string) => (s.length > MAX_SAID ? `${s.slice(0, MAX_SAID - 1)}…` : s);

type Resolution = { outcome: Outcome; said: string | null };

/** How a blocking DSL surface left: replied, superseded by a newer revision, or cancelled. */
function surfaceResolution(how: SurfaceOutcome): Resolution {
  if (how.status === "sent") {
    const detail = how.picks.length ? how.picks.join(", ") : (how.action ?? null);
    return { outcome: "answered", said: detail ? cutSaid(detail) : null };
  }
  if (how.status === "superseded") return { outcome: "expired", said: "A newer surface took its place" };
  return { outcome: "dismissed", said: null };
}

/** How a card's answer reads. */
function answerResolution(a: CardAnswer): Resolution {
  if ("decision" in a) {
    if (a.decision === "deny") return { outcome: "denied", said: a.note ? cutSaid(a.note) : null };
    return { outcome: "approved", said: a.decision === "always" ? "Always" : null };
  }
  if ("trusted" in a) return { outcome: a.trusted ? "approved" : "denied", said: null };
  if ("compact" in a) return { outcome: "answered", said: a.compact ? "Compact" : "Hand off" };
  if ("start" in a) return { outcome: "approved", said: null };
  // A one-question card's answer reads alone; several read in order.
  return { outcome: "answered", said: cutSaid(Object.values(a.answers).join(" · ")) };
}

/** How an ask of `kind` left, from what its session said. */
function resolutionOf(kind: Ask["kind"], how: Closing): Resolution {
  if (how === "ended") return { outcome: "expired", said: "Its session ended" };
  if (how === undefined) return { outcome: "dismissed", said: "Closed in its session" };
  if ("status" in how) return surfaceResolution(how);
  // A cancelled compact card was never answered by the user (for example, Claude Code compacted by itself).
  if ("cancelled" in how)
    return kind === "compact"
      ? { outcome: "expired", said: cutSaid(how.cancelled) }
      : { outcome: "dismissed", said: cutSaid(how.cancelled) };
  return answerResolution(how.answer);
}

/** The kinds a kept list may have: `screen` for what was answered before surfaces took their place. */
const KINDS: readonly unknown[] = ["question", "approval", "trust", "compact", "proposal", "screen", "surface"];
const OUTCOMES: readonly unknown[] = ["answered", "approved", "denied", "dismissed", "expired"];

function pastAskOf(v: unknown): PastAsk | null {
  if (!isObject(v)) return null;
  const { id, kind, asked, outcome, said, sessionName, cwd, claudeSession, since, at } = v;
  const ok =
    typeof id === "string" &&
    KINDS.includes(kind) &&
    typeof asked === "string" &&
    OUTCOMES.includes(outcome) &&
    (said === null || typeof said === "string") &&
    typeof sessionName === "string" &&
    typeof cwd === "string" &&
    (claudeSession === null || typeof claudeSession === "string") &&
    typeof since === "number" &&
    typeof at === "number";
  return ok ? (v as PastAsk) : null;
}

/** Newest first, the last 30 days, at most `KEEP`. */
const kept = (asks: readonly PastAsk[], now: number) =>
  [...asks]
    .sort((a, b) => b.at - a.at)
    .filter((a) => now - a.at < KEEP_MS)
    .slice(0, KEEP);

/** A proposal whose Start was pressed waits for nobody, until it says what went wrong. */
const starting = (card: Ask) => card.kind === "proposal" && card.starting === true;

/** Whether an answer lets its session do something: run a tool, or start sessions. */
const letsWork = (msg: QueueReplyMsg) =>
  msg.type === "answer" && (("decision" in msg.answer && msg.answer.decision !== "deny") || "start" in msg.answer);

function allowedIn(card: Ask): QuitSession["allowed"] {
  if (card.kind === "proposal") return { starts: card.sessions.length };
  if (card.kind !== "approval") return undefined;
  return { runs: card.detail.split("\n", 1)[0] || card.tool };
}

const heldKey = (sessionId: string, cardId: string) => `${sessionId}\0${cardId}`;

/** How the queue is counted and sorted (Settings › Needs you & alerts), read at each change. */
export type QueueRules = {
  /** How long an answer from the window waits in the outbox, in ms: the Undo window. */
  outboxMs: number;
  /** Whether a surface waiting for a reply counts: in the queue, the badge and the alerts. */
  screens: boolean;
  /** Least sure first, then oldest (the README's order), or oldest first. */
  order: "least-sure" | "oldest";
};

/** Where Earlier keeps past asks and how `NeedsYou` reads each session's details as an ask leaves. */
export type NeedsYouHistory = {
  file: string;
  sessionMeta(sessionId: string): { sessionName: string; cwd: string; claudeSession: string | null };
  onError(err: unknown): void;
};

const inOrder = (items: readonly Waiting[], order: QueueRules["order"]) =>
  [...items].sort((a, b) => (order === "least-sure" ? sureness(a) - sureness(b) : 0) || a.since - b.since);

export type NeedsYouEvents = {
  /**
   * After each change: the cards still waiting (least sure first, then oldest), which of them just opened (a new card,
   * one the settings count again, a proposal whose Start failed), and the answered ones in the outbox.
   */
  changed(waiting: readonly Waiting[], opened: readonly Waiting[], sending: readonly Waiting[]): void;
  /** After a counted ask leaves or learns its Claude Code session: the Earlier list, newest first. */
  earlierChanged(asks: readonly PastAsk[]): void;
};

/**
 * Tracks every session's open cards and waiting surfaces in one queue from parsed `HostMsg`s, and keeps the Earlier
 * history of counted asks that left. When a session exits or restarts under the same id, `onSessionEnded` closes its
 * open items as `"ended"`. An answer from the window waits in an outbox first (`outboxMs`); its card stays open in its
 * session until then, and leaving the queue (answered in the chat, its session ended) takes the held answer with it.
 */
export class NeedsYou {
  private items: Waiting[] = [];
  /** The queue as the window last heard it, so `recount` can tell what a setting change added or took away. */
  private counted: readonly Waiting[] = [];
  /** Answers in the outbox, keyed by session and card id, oldest first. */
  private held = new Map<string, Held>();
  /** Pending `flush` callers waiting for their flushed items to close. */
  private flushWaiters = new Set<FlushWaiter>();
  /** Asks that left the queue, newest first, kept in `history.file`. */
  private earlierAsks: PastAsk[] = [];
  /** Asks from this run whose session had no Claude Code session yet, by MoonVane's session id. */
  private unopened = new Map<PastAsk, string>();
  private saveQueue: Promise<void> = Promise.resolve();

  /**
   * `sendAnswer`: forwards an answer to `sessionId`'s active host; returns false if the session can't take it.
   * `rules`: Settings' Undo window, Screens to review and Order. The outbox (docs/design/README.md, "Needs you") lets
   * Undo take an answer back; main holds it, not the window, so quitting or closing can't lose it. Read at each
   * change, so a new setting applies to the next answer, or at once after `recount`.
   */
  constructor(
    private events: NeedsYouEvents,
    private sendAnswer: (sessionId: string, msg: QueueReplyMsg) => boolean,
    private rules: () => QueueRules,
    private history: NeedsYouHistory,
  ) {}

  /** Reads `needs-you-history.json` once at launch; throws naming the file when it isn't a list of asks. */
  async loadHistory(now = Date.now()): Promise<readonly PastAsk[]> {
    const data = await readJsonFile(this.history.file);
    if (data === undefined) return this.earlierAsks;
    const read = Array.isArray(data) ? data.map(pastAskOf) : null;
    if (!read || read.some((a) => a === null)) {
      throw new Error(`${this.history.file} is not a list of Needs you's earlier asks`);
    }
    this.earlierAsks = kept(read as PastAsk[], now);
    this.pruneUnopened();
    return this.earlierAsks;
  }

  /** The asks that left the queue, newest first (the Earlier list). */
  get earlier(): readonly PastAsk[] {
    return this.earlierAsks;
  }

  /**
   * Session `sessionId` now runs Claude Code session `claudeSession`: its asks from before that (a trust prompt comes
   * first) can open it too. Resolves with whether any changed.
   */
  async sessionLearned(sessionId: string, claudeSession: string): Promise<boolean> {
    const mine = new Set<PastAsk>();
    for (const [ask, id] of this.unopened) if (id === sessionId) mine.add(ask);
    if (mine.size === 0) return false;
    for (const ask of mine) this.unopened.delete(ask);
    this.earlierAsks = this.earlierAsks.map((a) => (mine.has(a) ? { ...a, claudeSession } : a));
    this.events.earlierChanged(this.earlierAsks);
    await this.saveHistory();
    return true;
  }

  /** Applies a parsed host message for `sessionId`: card and surface updates join or leave the queue. */
  onHostMessage(sessionId: string, msg: HostMsg): void {
    if (msg.type === "cards") this.resetCards(sessionId, msg.cards);
    else if (msg.type === "card") this.addCard(sessionId, msg.card);
    else if (msg.type === "card-closed") this.remove(sessionId, msg.id, "card", msg.outcome);
    else if (msg.type === "surfaces") this.resetSurfaces(sessionId, msg.surfaces);
    else if (msg.type === "surface") this.addSurface(sessionId, msg.surface);
    else if (msg.type === "surface-closed") this.remove(sessionId, msg.id, "surface", msg.outcome);
  }

  /** Closes every open card and surface of `sessionId` as `"ended"` when its process exits or is replaced. */
  onSessionEnded(sessionId: string): void {
    for (const item of this.items.filter((w) => w.sessionId === sessionId)) {
      this.removeItem(item, "ended");
    }
  }

  /** The cards still waiting, in the settings' order: the queue less the answers in the outbox and what doesn't count. */
  get waiting(): readonly Waiting[] {
    return this.listed.filter((w) => !this.held.has(heldKey(w.sessionId, w.card.id)));
  }

  /** As `waiting`, with each answered card where it was for as long as its answer is in the outbox. */
  get listed(): readonly Waiting[] {
    const { screens, order } = this.rules();
    const counted = this.items.filter((w) => !starting(w.card) && (screens || w.card.kind !== "surface"));
    return inOrder(counted, order);
  }

  /** Whether a card or surface in the session waits for an answer, also one the settings leave out of the count. */
  waitsIn(sessionId: string): boolean {
    return this.items.some((w) => w.sessionId === sessionId && !this.held.has(heldKey(sessionId, w.card.id)));
  }

  /**
   * After a setting changed what counts or its order: cards that stopped counting are gone from the queue, and cards
   * that started counting alert as if they just arrived.
   */
  recount(): void {
    const before = this.counted;
    this.changed(this.waiting.filter((item) => !before.includes(item)));
  }

  /** The answered cards in the outbox, oldest answer first. */
  get sending(): readonly Waiting[] {
    return [...this.held.values()].map((h) => h.item);
  }

  /** The answers in the outbox, oldest first. */
  get answered(): readonly Answered[] {
    return [...this.held.values()];
  }

  /** The open card or blocking surface waiting for an answer; undefined when gone or held in the outbox. */
  card(sessionId: string, cardId: string): Ask | undefined {
    if (this.held.has(heldKey(sessionId, cardId))) return undefined;
    return this.items.find((w) => w.sessionId === sessionId && w.card.id === cardId)?.card;
  }

  /** Sends an answer or surface reply to its session now; false when gone or already held in the outbox. */
  answer(sessionId: string, msg: QueueReplyMsg): boolean {
    const open = this.card(sessionId, msg.id);
    if (!open) return false;
    if (msg.type === "surface-reply" ? open.kind !== "surface" : open.kind === "surface") return false;
    return this.sendAnswer(sessionId, msg);
  }

  /**
   * Puts an answer or surface reply in the outbox and says how long it waits there, in ms; null when it no longer
   * waits. With no wait it still passes through the outbox, so the item folds at once and a second reply is refused.
   */
  hold(sessionId: string, msg: QueueReplyMsg): number | null {
    const isSurface = msg.type === "surface-reply";
    const item = this.items.find(
      (w) => w.sessionId === sessionId && w.card.id === msg.id && (w.card.kind === "surface") === isSurface,
    );
    const key = heldKey(sessionId, msg.id);
    if (!item || this.held.has(key)) return null;
    const wait = this.rules().outboxMs;
    this.held.set(key, { item, msg, until: Date.now() + wait, timer: setTimeout(() => this.send(key), wait) });
    this.changed();
    return wait;
  }

  /** Takes an answer back out of the outbox, in `sessionId` where two can have the card's id; false when it has left. */
  undo(cardId: string, sessionId?: string): boolean {
    for (const [key, h] of this.held) {
      if (h.item.card.id !== cardId || (sessionId !== undefined && h.item.sessionId !== sessionId)) continue;
      clearTimeout(h.timer);
      this.held.delete(key);
      this.changed();
      return true;
    }
    return false;
  }

  /** What session `sessionId` may do by an answer that is still in the outbox; undefined for nothing. */
  allowed(sessionId: string): QuitSession["allowed"] {
    for (const { item, msg } of this.held.values())
      if (item.sessionId === sessionId && letsWork(msg)) return allowedIn(item.card);
    return undefined;
  }

  /**
   * Takes back the held answers that let a session do something, as MoonVane quits: it stops right after, so an Allow
   * would run for nothing or be cut off, and Earlier would say Approved all the same.
   */
  takeBackAllowed(): void {
    for (const { item, msg } of [...this.held.values()]) if (letsWork(msg)) this.undo(item.card.id, item.sessionId);
  }

  /** Whether an earlier `flush` is still waiting on flushed cards to close. */
  get flushing(): boolean {
    return this.flushWaiters.size > 0;
  }

  /**
   * Sends the held answers now, every session's for quitting or one session's (`sessionId`) for archiving it, and
   * resolves as soon as their cards close or `waitMs` has passed: a session stopped before it reads its answer would
   * deny the card instead. A second call while an earlier flush is still waiting awaits that in-flight flush too.
   */
  flush(waitMs: number, sessionId?: string): Promise<void> {
    const waits = [...this.flushWaiters]
      .filter((w) => sessionId === undefined || [...w.pending].some((item) => item.sessionId === sessionId))
      .map((w) => w.promise);
    const entries = [...this.held].filter(([, h]) => sessionId === undefined || h.item.sessionId === sessionId);
    const items = entries.map(([, h]) => h.item);
    for (const [key] of entries) this.send(key);
    const pending = new Set(items.filter((item) => this.items.includes(item)));
    if (pending.size > 0) {
      let waiter: FlushWaiter | undefined;
      const promise = new Promise<void>((resolve) => {
        const finish = () => {
          if (waiter) {
            clearTimeout(waiter.timer);
            this.flushWaiters.delete(waiter);
          }
          resolve();
        };
        waiter = { pending, promise: Promise.resolve(), resolve: finish, timer: setTimeout(finish, waitMs) };
      });
      if (waiter) {
        waiter.promise = promise;
        this.flushWaiters.add(waiter);
      }
      waits.push(promise);
    }
    if (waits.length === 0) return Promise.resolve();
    const [only] = waits;
    if (waits.length === 1 && only !== undefined) return only;
    return Promise.all(waits).then(() => undefined);
  }

  private send(key: string): void {
    const h = this.held.get(key);
    if (!h) return;
    clearTimeout(h.timer);
    this.held.delete(key);
    // The card is open (leaving the queue drops its held answer), so its session takes the answer and closes it.
    this.answer(h.item.sessionId, h.msg);
    this.changed();
  }

  /** A list is the whole set: cards it lacks closed meanwhile. */
  private resetCards(sessionId: string, cards: readonly Card[]): void {
    const ids = new Set(cards.map((c) => c.id));
    for (const item of this.items.filter((w) => w.sessionId === sessionId && w.card.kind !== "surface")) {
      if (!ids.has(item.card.id)) this.removeItem(item, undefined);
    }
    for (const card of cards) this.addCard(sessionId, card);
  }

  private addCard(sessionId: string, card: Card): void {
    const open = this.items.find(
      (w) => w.sessionId === sessionId && w.card.kind !== "surface" && w.card.id === card.id,
    );
    if (!open) this.add({ sessionId, card, since: Date.now() });
    else if (card.kind === "proposal") this.changeProposal(open, card);
  }

  /** Main changed an open proposal: it keeps its place and its age, and alerts again when its Start failed. */
  private changeProposal(open: Waiting, card: ProposalCard): void {
    const item = { ...open, card };
    this.items = this.items.map((w) => (w === open ? item : w));
    for (const { pending } of this.flushWaiters) if (pending.delete(open)) pending.add(item);
    this.changed(starting(open.card) && !starting(card) ? [item] : []);
  }

  /** As for cards: the list is the whole set of waiting blocking surfaces. */
  private resetSurfaces(sessionId: string, surfaces: readonly WaitingSurface[]): void {
    const ids = new Set(surfaces.map((s) => s.id));
    for (const item of this.items.filter((w) => w.sessionId === sessionId && w.card.kind === "surface")) {
      if (!ids.has(item.card.id)) this.removeItem(item, undefined);
    }
    for (const surface of surfaces) this.addSurface(sessionId, surface);
  }

  /** A surface updated in place refreshes its metadata in place while keeping its original wait start. */
  private addSurface(sessionId: string, surface: WaitingSurface): void {
    const ask: SurfaceAsk = { ...surface, kind: "surface" };
    const existing = this.items.find(
      (w) => w.sessionId === sessionId && w.card.kind === "surface" && w.card.id === surface.id,
    );
    if (existing) {
      this.items = this.items.map((w) => (w === existing ? { ...w, card: ask } : w));
      this.changed();
      return;
    }
    this.add({ sessionId, card: ask, since: surface.openedAt });
  }

  private add(item: Waiting): void {
    this.items = [...this.items, item];
    // A surface that doesn't count is still followed, so it can count again, but it never alerts.
    this.changed(this.waiting.includes(item) ? [item] : []);
  }

  private remove(sessionId: string, id: string, group: "card" | "surface", how: Closing): void {
    const item = this.items.find(
      (w) => w.sessionId === sessionId && w.card.id === id && (w.card.kind === "surface") === (group === "surface"),
    );
    if (item) this.removeItem(item, how);
  }

  private removeItem(item: Waiting, how: Closing): void {
    const counted = this.rules().screens || item.card.kind !== "surface";
    this.items = this.items.filter((w) => w !== item);
    const key = heldKey(item.sessionId, item.card.id);
    const h = this.held.get(key);
    if (h && h.item === item) {
      clearTimeout(h.timer);
      this.held.delete(key);
    }
    if (counted) this.recordEarlier(item, how);
    this.changed();
    for (const waiter of [...this.flushWaiters]) {
      if (waiter.pending.delete(item) && waiter.pending.size === 0) waiter.resolve();
    }
  }

  private recordEarlier(item: Waiting, how: Closing): void {
    const meta = this.history.sessionMeta(item.sessionId);
    const now = Date.now();
    const command = commandOf(item.card);
    const ask: PastAsk = {
      id: item.card.id,
      kind: item.card.kind,
      asked: summaryOf(item.card),
      ...(command !== null && { command }),
      ...resolutionOf(item.card.kind, how),
      sessionName: meta.sessionName,
      cwd: meta.cwd,
      claudeSession: meta.claudeSession,
      since: item.since,
      at: now,
    };
    this.earlierAsks = kept([ask, ...this.earlierAsks], now);
    if (ask.claudeSession === null) this.unopened.set(ask, item.sessionId);
    this.pruneUnopened();
    this.events.earlierChanged(this.earlierAsks);
    void this.saveHistory();
  }

  private pruneUnopened(): void {
    const active = new Set(this.earlierAsks);
    for (const ask of this.unopened.keys()) if (!active.has(ask)) this.unopened.delete(ask);
  }

  private saveHistory(): Promise<void> {
    const data = this.earlierAsks.map(({ command: _, ...ask }) => ask);
    const run = this.saveQueue
      .then(() => writeJsonAtomic(this.history.file, data))
      .catch((err: unknown) => this.history.onError(err));
    this.saveQueue = run;
    return run;
  }

  private changed(opened: readonly Waiting[] = []): void {
    this.counted = this.waiting;
    this.events.changed(this.counted, opened, this.sending);
  }
}
