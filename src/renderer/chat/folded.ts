// What a turn folded to one row says (DESIGN.md "Chat log"), and which words the chat uses for how it went. Pure.

import { closingQuestion } from "@moonvane/core/chat-question";
import { BASH_FLAG, type BashResult, type StartedAgain } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { taskIn } from "../../shared/home-task.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { clock, clockTime } from "../clock.js";
import { endedTitle } from "./EndedEarly.js";
import { splitFences } from "./fences.js";
import type { News } from "./Missed.js";
import { openingText } from "./markdown-profiles.js";
import { gistOf } from "./notes.js";
import { inWords } from "./Stopped.js";
import { againWords, moreWords, saidBy, signature, wakeWords } from "./said.js";
import { stoppedWords } from "./stopped-words.js";
import { answeredWords } from "./then.js";
import { lasted, stoppedBeforeAnswer, type Turn, toolResults } from "./turn.js";
import { decisionsIn, filesChanged, type Shown, turnParts } from "./turn-steps.js";
import { commandProblem, surfaceReplyOf, textOf } from "./UserMessage.js";

/** The row shows two lines, so what it is read out as needn't be longer than this. */
const MAX_WORDS = 200;

export interface FoldedTurn {
  /** What you wrote, sent or picked; what someone else wrote, after who that is. */
  words: string;
  /** Your words are a `! <cmd>`. */
  command: boolean;
  /** Null where how it ended isn't known. */
  ring: RingState | null;
  /** What came of it: the result line, else how the reply opens or how the turn ended. */
  title: string;
  /** `7 steps, 3 min, 2 files changed`, and ` · it asked in the chat`; "" when none is known. */
  facts: string;
  /** When it ended: `16:44`, and `yesterday` or the date when it wasn't today; null where that isn't known. */
  when: { time: string; day: string } | null;
}

const cut = (text: string) => (text.length > MAX_WORDS ? `${text.slice(0, MAX_WORDS).trimEnd()}…` : text);
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * The turn's message in a line or two: its first paragraph, after who wrote it when that isn't you, what you did on a
 * surface, or how many images it is. One of notes alone opens with what you wrote in the first.
 */
function wordsOf(message: UIMessage, surface: string | undefined, now: number): string {
  const text = textOf(message).trim();
  const by = saidBy(message);
  if (by?.wake) return [`${signature(by)}: ${wakeWords(by.wake, now)}`, moreWords(by.wake)].filter(Boolean).join(" ");
  if (by?.again) return `${signature(by)}: ${againWords(by.again, now)}.`;
  const reply = surfaceReplyOf(message);
  if (reply) return `Your ${reply.kind} on ${surface ?? reply.surfaceId}: ${reply.words.replaceAll("\n", ", ")}`;
  const [lead] = splitFences(gistOf((by ? null : taskIn(text)?.task) ?? text));
  if (!lead) return "";
  const words = lead.kind === "code" ? lead.code : (lead.text.split(/\n\s*\n/, 1)[0] ?? "");
  if (by) return cut(`${signature(by)}: ${words.trim()}`);
  return cut(words.trim()) || count(message.parts.filter((p) => p.type === "image").length, "image");
}

/** What came of a turn of Claude's, in one line. */
function outcomeTitle(turn: Turn & { user: UIMessage }, reply: string): string {
  const end = turn.info?.end;
  if (end === "error") return turn.info?.error === undefined ? "Ended with an error" : endedTitle(turn);
  if (end === "stopped") return stoppedBeforeAnswer(turn) ? "Stopped before an answer" : stoppedWords(turn.info ?? {});
  // The coordinator's notes, which Claude gets before its brief.
  if (!turn.info && saidBy(turn.user)?.label === "notes") return "For Claude to know, not to answer";
  return cut(openingText(reply)) || (end === "done" ? "Done" : "No answer");
}

/** The sentence a coordinator wrote over what is at `at`: `#42 and #57 would conflict.` */
function leadOf(shown: readonly Shown[], at: number): string {
  const before = shown[at - 1];
  const lead = before?.kind === "text" ? openingText(before.text) : "";
  return cut(/^.*?[.!?](?=\s|$)/.exec(lead)?.[0] ?? lead);
}

/** What came of a coordinator's turn in which it asked you something itself: the last it asked, and what you answered. */
function askedOutcome(shown: readonly Shown[], now: number): Pick<FoldedTurn, "title" | "facts"> | null {
  const at = shown.findLastIndex((s) => s.kind === "answers" && s.at !== undefined);
  const answered = shown[at];
  if (answered?.kind !== "answers" || answered.at === undefined) return null;
  const facts = cut(answeredWords(answered.at, answered.answers.join(", "), now));
  return { title: leadOf(shown, at) || "It asked you a question", facts };
}

/**
 * What came of a coordinator's turn whose sessions you started: what it proposed, in the sentence it opened with, and
 * when you did, or when the one session `began` that waited first. Null for a turn without one, and where a session didn't
 * start: the reply says which.
 */
function startedOutcome(
  shown: readonly Shown[],
  now: number,
  began: string | undefined,
): Pick<FoldedTurn, "title" | "facts"> | null {
  const at = shown.findIndex((s) => s.kind === "started");
  const started = shown[at];
  if (started?.kind !== "started" || started.failed) return null;
  return {
    title: leadOf(shown, at) || count(started.sessions, "session"),
    facts:
      began ??
      `You started ${started.sessions === 1 ? "it" : "them"}${started.at === null ? "" : ` at ${clockTime(started.at, now)}`}`,
  };
}

/**
 * What came of a turn after which its session stopped, when you started it `again`: a coordinator's failed request, or
 * that the process of a coordinator's session ended in it. Null for one that had ended before.
 */
function stoppedOutcome(
  turn: Turn,
  again: StartedAgain,
  now: number,
): Pick<FoldedTurn, "ring" | "title" | "facts"> | null {
  if (again.left !== undefined)
    return again.cut ? { ring: "error", title: "The session's process ended.", facts: again.left } : null;
  if (turn.info?.error === undefined) return null;
  return { ring: "error", title: endedTitle(turn, again), facts: againWords(again, now) };
}

/** `decided twice without you`, of a coordinator's turn; null for one that decided nothing. */
function decidedFacts(rest: readonly UIMessage[]): Pick<FoldedTurn, "facts"> | null {
  const { length } = decisionsIn(rest);
  if (length === 0) return null;
  return { facts: `decided ${["once", "twice"][length - 1] ?? `${inWords(length)} times`} without you` };
}

/** What came of a `! <cmd>` that Claude had no part in. */
function commandOutcome(rest: readonly UIMessage[]): Pick<FoldedTurn, "ring" | "title" | "facts"> {
  const ran = rest.find((m) => m.metadata?.[BASH_FLAG])?.metadata?.[BASH_FLAG] as BashResult | undefined;
  // A reopened session doesn't know how its commands ended.
  if (!ran) return { ring: null, title: "You ran a command", facts: "" };
  const problem = commandProblem(ran);
  if (problem) return { ring: "error", title: "Your command failed", facts: problem };
  return { ring: "done", title: "Your command ran", facts: "" };
}

/** `7 steps, 3 min, 2 files changed · it asked in the chat`; only a turn that ended by itself `asked`. */
function factsOf(info: Turn["info"], steps: number, files: number, asked: boolean): string {
  const ran = [
    steps > 0 && count(steps, "step"),
    info?.end !== undefined && info.endedAt !== undefined && lasted(info.endedAt - info.startedAt),
    files > 0 && `${count(files, "file")} changed`,
  ];
  return [ran.filter(Boolean).join(", "), asked && info?.end === "done" && "it asked in the chat"]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The row of a turn: your words, what came of it, its facts and when. `surface` is the title of what you replied on;
 * `again` when its session stopped after it and you started it again; `asks` where it says that the turn ended with a
 * question in the chat; `then` is what you did about what the turn was woken for (`thenYou`), and `began` when the session
 * you started in it did (`thenStarted`).
 */
export function foldedTurn(
  turn: Turn & { user: UIMessage },
  surface: string | undefined,
  now: number,
  {
    again,
    asks = false,
    then,
    began,
  }: {
    again?: StartedAgain | undefined;
    asks?: boolean;
    then?: string | undefined;
    began?: string | undefined;
  } = {},
): FoldedTurn {
  const { user, rest, info } = turn;
  const words = wordsOf(user, surface, now);
  const command = !saidBy(user) && textOf(user).startsWith("! ");
  // Claude can go on by itself after a command, in the command's turn, which is then told as one of Claude's.
  if (command && !info && !rest.some((m) => m.role === "assistant")) {
    return { words, command, ...commandOutcome(rest), when: null };
  }
  const { steps, shown } = turnParts(rest, info?.error);
  const reply = shown.findLast((s) => s.kind === "text")?.text ?? "";
  const calls = steps.flatMap((s) => (s.kind === "call" ? [s.call] : []));
  const files = filesChanged(calls, toolResults(rest));
  const ended = info?.end !== undefined && info.endedAt !== undefined ? info.endedAt : null;
  const outcome = info?.end === "done" ? (startedOutcome(shown, now, began) ?? askedOutcome(shown, now)) : null;
  return {
    words,
    command,
    ring: info?.end === "stopped" ? "idle" : (info?.end ?? null),
    title: outcomeTitle(turn, reply),
    facts: factsOf(info, steps.length, files, asks && closingQuestion(reply) !== null),
    ...(then !== undefined && { facts: cut(then) }),
    ...decidedFacts(rest),
    ...outcome,
    ...(again && stoppedOutcome(turn, again, now)),
    when: ended === null ? null : clock(ended, now),
  };
}

/**
 * What the newest turn says to a reader who is among the older ones: how it ended, or what it waits for you with. Null
 * while neither is known, as before it starts.
 */
export function newsOf(turn: Turn, waits: string | undefined, surfaces: ReadonlyMap<string, string>): News | null {
  if (waits !== undefined) return { ring: "waiting", what: "Waiting for you", detail: waits };
  const { user, info } = turn;
  if (!user) return null;
  const { ring, title, facts, when } = foldedTurn({ ...turn, user }, surfaces.get(user.id), Date.now());
  if (ring === null) return null;
  // Only a command of yours ends without a turn of Claude's.
  if (!info?.end) return { ring, what: title, detail: facts };
  const ended = { stopped: stoppedWords(info), error: "Ended with an error", done: "Done" }[info.end];
  return {
    ring,
    what: [ended, when?.time].filter(Boolean).join(" "),
    detail: title === ended ? "" : title,
  };
}
