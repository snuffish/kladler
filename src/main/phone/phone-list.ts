// What a paired phone lists (decision 1651, plan PH3): rows in words, made here, so a phone gets no more than it shows.

import { basename } from "node:path";
import type { Doing, LatestTurn } from "@moonvane/core/protocol";
import {
  type Ask,
  aboutOf,
  asksYou,
  type Counted,
  counted,
  type Entry,
  type Waiting,
  wordsOf,
} from "../../shared/cards.js";
import type { PhoneAt, PhoneCard, PhoneList, PhoneRow, PhoneSession, PhoneShown } from "../../shared/phone.js";
import type { Answered } from "../needs-you/needs-you.js";
import type { SessionInfo } from "../sessions/sessions.js";

type Sources = {
  /** The sessions' cards in Needs you's order, also those just answered. */
  cards: readonly Waiting[];
  answered: readonly Answered[];
  /** What Needs you lists, in its order: the phone has what isn't a card from here. */
  entries: readonly Entry[];
  sessions: readonly SessionInfo[];
  nameOf: (id: string) => string;
  working: (id: string) => boolean;
  doing: ReadonlyMap<string, Doing>;
  /** Of a session by its link, as a phone names it: ids start again at 1 each launch, and a page can outlast one. */
  latest: (link: string) => LatestTurn | null;
  /** What you wrote on a phone that Claude in that session doesn't have yet. */
  unread: (link: string) => string[];
};

/** An entry's line: an approval's says what it would run, as you decide by that. */
const lineOf = (entry: Counted) =>
  entry.card.kind === "approval" ? `Approve ${wordsOf(entry).menu}` : wordsOf(entry).row;

/** What Claude does now, in its own words where it gave some; MoonVane's own tools have names that say nothing here. */
function doingWords(call: Doing | undefined): string {
  if (!call || /^mcp__(moonvane|kladler)/.test(call.name)) return "Working";
  return call.description ?? `Running ${call.name.replace(/^mcp__.+?__/, "")}`;
}

function doneWords({ checked }: SessionInfo): string {
  if (!checked) return "Done";
  if (checked.tests === "none") return "Done, no test run since the last edit";
  return checked.tests === "failed" ? "Done, the last test run failed" : "Done, tests ran";
}

/** A session's ring and line, as its row in the sidebar has them. */
function stateOf(s: SessionInfo, { working, doing }: Sources): Pick<PhoneRow, "ring" | "line"> {
  if (s.state === "stopped" || s.stoppedAt !== undefined) return { ring: "idle", line: "Stopped" };
  if (s.state === "queued") return { ring: "idle", line: "Queued" };
  if (s.state === "starting") return { ring: "idle", line: "Starting" };
  if (s.readingPush || working(s.id)) return { ring: "working", line: doingWords(doing.get(s.id)) };
  if (asksYou(s)) return { ring: "waiting", line: "Asked you" };
  if (s.done) return { ring: "done", line: doneWords(s) };
  // As the sidebar's row says it, which leaves those of a coordinator to the coordinator.
  if (s.cut && s.startedBy === undefined && s.coordinator === undefined)
    return { ring: "idle", line: s.cut === "quit" ? "Stopped by quit" : "Stopped with MoonVane" };
  return { ring: "idle", line: "Idle" };
}

/** An answer in the outbox, in a word. */
function answeredWord({ msg }: Answered): string {
  if (msg.type !== "answer" || !("decision" in msg.answer)) return "Answered";
  return msg.answer.decision === "deny" ? "Denied" : "Allowed";
}

export const sessionOf = (e: Counted) => ("sessionId" in e ? e.sessionId : "push" in e ? e.push.sessionId : null);

/** What needs you, as Needs you lists it, with each card just answered where it was. */
const waitingOf = ({ cards, entries }: Sources): Counted[] => [
  ...cards,
  ...counted(entries).filter((e) => !("sessionId" in e)),
];

export const linkOf = (id: string | null, { sessions }: Pick<Sources, "sessions">) =>
  sessions.find((s) => s.id === id)?.link ?? null;

/** The answer to a card that is in the outbox. By its ids: a surface that Claude changes meanwhile is another object. */
const answerOf = (entry: Counted, { answered }: Sources) =>
  answered.find(({ item }) => item.card.id === entry.card.id && item.sessionId === sessionOf(entry));

function waitingRow(entry: Counted, from: Sources): PhoneRow {
  const session = linkOf(sessionOf(entry), from);
  const row = { id: entry.card.id, session, name: aboutOf(entry, from.nameOf), at: entry.since };
  const sent = answerOf(entry, from);
  return sent
    ? { ...row, ring: "done", line: answeredWord(sent), until: sent.until }
    : { ...row, ring: "waiting", line: lineOf(entry) };
}

const sessionRow = (s: SessionInfo, from: Sources): PhoneRow => ({
  id: s.id,
  session: s.link ?? null,
  name: from.nameOf(s.id),
  ...stateOf(s, from),
  at: s.activeAt ?? s.startedAt,
});

export function phoneListOf(from: Sources): Omit<PhoneList, "computer"> {
  const waiting = waitingOf(from);
  const above = new Set(waiting.map(sessionOf));
  return {
    waiting: waiting.map((e) => waitingRow(e, from)),
    sessions: from.sessions
      .filter((s) => !above.has(s.id))
      .map((s) => sessionRow(s, from))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
  };
}

/** What a phone can answer of a card: only what is one answer, and all of whose words it shows. */
function askOf(card: Ask | Counted["card"]): PhoneCard["ask"] {
  if (card.kind === "approval" && "detail" in card)
    return { kind: "approval", detail: card.detail, ...(card.change && { change: card.change }) };
  if (card.kind === "question" && "questions" in card) return { kind: "question", questions: card.questions };
  if (card.kind === "surface" && "choices" in card && !card.multi && card.choices.length > 0)
    return { kind: "pick", choices: card.choices, recommended: card.recommended ?? null };
  return { kind: "elsewhere" };
}

function cardOf({ session, card }: PhoneAt, from: Sources): PhoneCard | null {
  const entry = waitingOf(from).find((e) => e.card.id === card && linkOf(sessionOf(e), from) === session);
  if (!entry || answerOf(entry, from)) return null;
  const { cwd } = from.sessions.find((s) => s.link === session) ?? {};
  const title = wordsOf(entry).row;
  return {
    id: entry.card.id,
    name: aboutOf(entry, from.nameOf),
    folder: cwd ? basename(cwd) : null,
    title,
    at: entry.since,
    ask: askOf(entry.card),
  };
}

/** Whether a message would reach Claude: not once Claude Code ended in it, though its process may still run. */
export const takesMessages = ({ state, gone }: SessionInfo): boolean => state === "running" && !gone;

function openSession(link: string | null, from: Sources): PhoneSession | null {
  const info = from.sessions.find((s) => s.link === link);
  if (!info || link === null) return null;
  const waits = waitingOf(from).find((e) => sessionOf(e) === info.id && !answerOf(e, from));
  const { session: _, ...row } = waits ? waitingRow(waits, from) : sessionRow(info, from);
  return { ...row, id: link, running: takesMessages(info), latest: from.latest(link), unread: from.unread(link) };
}

/** What a phone shows that has `at` open. */
export const phoneShownOf = (at: PhoneAt, from: Sources): Omit<PhoneShown, "computer"> => ({
  ...phoneListOf(from),
  session: openSession(at.session, from),
  card: at.card === null ? null : cardOf(at, from),
});
