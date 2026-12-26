// The conversation in turns, and how each went: a call's status and what it was on, the turn's result and its ending.
// Pure, so the chat log, the receipt and the tests share it.

import {
  REPORT_TOOL,
  STEERED_FLAG,
  STOPPED_WAITING,
  TURN_FLAG,
  type TurnEnd,
  type TurnInfo,
  tellsOutcome,
} from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { clockTime } from "../clock.js";
import { openingResult } from "./markdown-profiles.js";

export type ToolCall = Extract<MessagePart, { type: "tool-call" }>;
/** `idle`: the turn was over before the call was; `unfinished`: an error ended that turn. */
export type ToolStatus = "running" | "done" | "error" | "idle" | "unfinished";
export type ToolResults = ReadonlyMap<string, "done" | "error" | "idle">;

/** The main thread's subagent calls: Agent, and Task on older CLIs. */
export const AGENT_TOOLS = new Set(["Agent", "Task"]);
const MAX_DETAIL = 120;

/** What the Claude Code adapter answers for a tool that hadn't when its run ended. */
const UNANSWERED = JSON.stringify({ status: "interrupted" });

/** What Claude Code answers for a call that a stop cut, only where it writes that: a command can print the same words. */
const CUT =
  /^(Exit code \d+\n)?\[Request interrupted by user|^The user doesn't want to .*STOP what you are doing and wait for the user|<error>Command was aborted before completion<\/error>\s*$/;

function resultOf(p: Extract<MessagePart, { type: "tool-result" }>): "done" | "error" | "idle" {
  const content = typeof p.content === "string" ? p.content : "";
  if (p.state === "error") return content === STOPPED_WAITING || CUT.test(content) ? "idle" : "error";
  return content === UNANSWERED ? "idle" : "done";
}

/** Tool-call id → whether its result came back clean or as an error, or never came before the run ended (idle). */
export function toolResults(messages: readonly UIMessage[]): ToolResults {
  const out = new Map<string, "done" | "error" | "idle">();
  for (const m of messages) {
    for (const p of m.parts) if (p.type === "tool-result") out.set(p.toolCallId, resultOf(p));
  }
  return out;
}

/** Tool-call id → what the tool answered, which the session cuts in its middle when it is long. */
export function toolOutputs(messages: readonly UIMessage[]): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.type === "tool-result" && typeof p.content === "string") out.set(p.toolCallId, p.content);
    }
  }
  return out;
}

/** A call with no result is running while the turn is live; once the turn has ended it is idle. */
export function toolStatus(call: ToolCall, results: ToolResults, live: boolean): ToolStatus {
  const result = results.get(call.id);
  if (result) return result;
  if (call.state === "error") return "error";
  if (call.state === "complete") return "done";
  return live ? "running" : "idle";
}

export function toolInput(call: ToolCall): Record<string, unknown> {
  if (call.input && typeof call.input === "object") return call.input as Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(call.arguments || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    // Arguments still streaming are half-written JSON; the line shows the call's name until they complete.
    return {};
  }
}

const cut = (s: string) => (s.length > MAX_DETAIL ? `${s.slice(0, MAX_DETAIL)}…` : s);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

/** Whether a call's input is still coming in. */
const isWriting = (call: ToolCall) => call.state === "awaiting-input" || call.state === "input-streaming";

/** What a running call does, in Claude's own words where it gave some: `Running the tests`, else `Running Bash`. */
export function nowDoing(call: ToolCall): string {
  if (isProposal(call.name)) return isWriting(call) ? "Writing the briefs" : "Starting the sessions";
  if (/^mcp__(moonvane-coordinator|kladler-phase)__read_notes$/.test(call.name)) return "Reading the notes";
  if (isLook(call.name)) return "Looking at the sessions";
  if (isPassOn(call.name)) return "Passing the question on";
  if (isOwnQuestion(call.name)) return isWriting(call) ? "Writing a question" : "Asking you";
  if (call.name === REPORT_TOOL) return "Reporting to the coordinator";
  // Only these tools' description says what the call does; an issue tracker's is the whole issue.
  const own = call.name === "Bash" || AGENT_TOOLS.has(call.name) ? text(toolInput(call).description) : undefined;
  return own ? cut(own) : `Running ${shortName(call.name)}`;
}

/**
 * What a call was on, cut at 120 characters: its command, path, pattern or question, what a subagent was asked, else
 * its input. Its tool's name while the input is still coming in.
 */
export function toolDetail(call: ToolCall): string {
  // Half an input says nothing yet.
  if (isWriting(call)) return shortName(call.name);
  const input = toolInput(call);
  const keys = AGENT_TOOLS.has(call.name)
    ? ["description"]
    : ["command", "file_path", "notebook_path", "url", "pattern", "query"];
  const found = keys.map((k) => text(input[k])).find(Boolean);
  if (found) return cut(found);
  return Object.keys(input).length > 0 ? cut(JSON.stringify(input)) : shortName(call.name);
}

/** `mcp__server__tool` → `tool`. */
export const shortName = (name: string) => name.replace(/^mcp__.+?__/, "");

/** One turn: the user's message, everything until their next one, and how it went. */
export interface Turn {
  /** The user's message; null for what stands before the first one, such as a trimmed log's leading reply. */
  user: UIMessage | null;
  /** Claude's messages, the session's notes, and messages of yours sent into the running turn. */
  rest: UIMessage[];
  /** Null for a `! <cmd>` run, which asks Claude nothing, and where the times aren't known. */
  info: TurnInfo | null;
}

/** The conversation as turns, oldest first, every message in exactly one. */
export function groupTurns(messages: readonly UIMessage[]): Turn[] {
  const out: Turn[] = [];
  for (const m of messages) {
    const open = out.at(-1);
    if (m.role === "user" && !(open && m.metadata?.[STEERED_FLAG])) {
      out.push({ user: m, rest: [], info: (m.metadata?.[TURN_FLAG] as TurnInfo | undefined) ?? null });
    } else if (open) open.rest.push(m);
    else out.push({ user: null, rest: [m], info: null });
  }
  return out;
}

/**
 * The last thing Claude did in a turn, a call or words, and its `<message id>:<part index>`. Its word on how the work
 * went doesn't count: MoonVane shows that itself.
 */
function lastPart(turn: Turn): { key: string; part: MessagePart } | null {
  const counts = (p: MessagePart) =>
    p.type === "tool-call" ? !tellsOutcome(p.name) : p.type === "text" && p.content.trim() !== "";
  for (const m of turn.rest.toReversed()) {
    if (m.role !== "assistant") continue;
    const at = m.parts.findLastIndex(counts);
    const part = m.parts[at];
    if (part) return { key: `${m.id}:${at}`, part };
  }
  return null;
}

/** Whether Claude was stopped before any answer: at work, or still in the first paragraph of its first one. */
export function stoppedBeforeAnswer(turn: Turn): boolean {
  if (turn.info?.end !== "stopped" || turn.info.answered) return false;
  const part = lastPart(turn)?.part;
  return part?.type !== "text" || !/\n\s*\n/.test(part.content.trim());
}

/**
 * The reply whose first paragraph titles a turn that is done: its `<message id>:<part index>` and its text. Null while
 * the turn runs, when it was stopped or failed, when it ended on a tool call instead of a reply, and when that reply
 * opens with anything but a short paragraph.
 */
export function turnResult(turn: Turn): { key: string; source: string } | null {
  if (turn.info?.end !== "done") return null;
  const last = lastPart(turn);
  if (last?.part.type !== "text" || openingResult(last.part.content) === null) return null;
  return { key: last.key, source: last.part.content };
}

/** The tool a coordinator proposes sessions with, however its server is named before it. */
export const isProposal = (name: string) => shortName(name) === "start_sessions";

/** The tool a coordinator writes to a session with. */
export const isMessage = (name: string) => name === "mcp__moonvane-coordinator__message_session";

/** That tool, and the one a coordinator notes your word for it with. */
export const isUnderWord = (name: string) => isMessage(name) || name === "mcp__moonvane-coordinator__note_word";

/** The tools a coordinator looks at its repository's sessions and at your words with, and at its notes. */
export const isLook = (name: string) =>
  /^mcp__moonvane-coordinator__(list_sessions|read_session|list_words|read_notes)$/.test(name);

/** The tool a coordinator leaves a session's question to you with: Needs you and the actions under its turn show that. */
export const isPassOn = (name: string) => name === "mcp__moonvane-coordinator__pass_on";

/** The tool a coordinator asks you a question of its own with, on a card. */
export const isOwnQuestion = (name: string) => name === "mcp__moonvane-coordinator__ask_user";

/**
 * What a coordinator wrote over the sessions it proposes or a question of its own, as `turnResult` gives a turn's title, while it is the turn's
 * newest text: also once the turn was stopped there.
 */
export function leadLine(turn: Turn): { key: string; source: string } | null {
  const parts = turn.rest.flatMap((m) =>
    m.role === "assistant" ? m.parts.map((part, at) => ({ key: `${m.id}:${at}`, part })) : [],
  );
  const at = parts.findLastIndex(({ part }) => part.type === "text" && part.content.trim() !== "");
  const [text, next] = [parts[at], parts.slice(at + 1).find(({ part }) => part.type === "tool-call")];
  if (text?.part.type !== "text" || next?.part.type !== "tool-call") return null;
  if (!isProposal(next.part.name) && !isOwnQuestion(next.part.name)) return null;
  return openingResult(text.part.content) === null ? null : { key: text.key, source: text.part.content };
}

const MINUTE = 60_000;

/** `40 s`, `14 min`, `1 h 5 min`. */
export function lasted(ms: number): string {
  if (ms < MINUTE) return `${Math.round(ms / 1000)} s`;
  const minutes = Math.round(ms / MINUTE);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

/** `42s`, then `3m 07s`. */
export function elapsed(secs: number): string {
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
}

/** How a turn ended, in words and when: `Done in 14 min`, `10:19`; null while it runs. */
export function turnEnding(
  { startedAt, endedAt, end, cut }: TurnInfo,
  now: number,
): { end: TurnEnd; title: string; detail: string } | null {
  if (endedAt === undefined || end === undefined) return null;
  const time = clockTime(endedAt, now);
  const took = lasted(endedAt - startedAt);
  if (end === "done") return { end, title: `Done in ${took}`, detail: time };
  if (cut !== undefined)
    return {
      end,
      title: "Stopped",
      detail: `${cut === "quit" ? "You quit MoonVane" : "MoonVane ended without a quit"}, ${took} in`,
    };
  return { end, title: end === "stopped" ? "You stopped it" : "Ended with an error", detail: `${time}, after ${took}` };
}
