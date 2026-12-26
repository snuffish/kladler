import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { SDKSessionInfo, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { type DslNode, type DslValue, parseDsl } from "@moonvane/dsl";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { TOKEN_REJECTED } from "./agui.js";
import { askedLines, withoutLines } from "./asked-lines.js";
import { PROJECTS_ROOT } from "./cwd.js";
import { isObject } from "./json-file.js";
import {
  NOTES_LEAD,
  NOTICE_FLAG,
  type PreviewLine,
  type RecentFolder,
  SAID_FLAG,
  type SaidBy,
  SEARCH_MIN,
  type SessionMatch,
  type SessionPreview,
  STEERED_FLAG,
  type StoredSession,
  TURN_FLAG,
  type TurnEnd,
  type TurnInfo,
} from "./protocol.js";
import { readSaid, unattributed } from "./said.js";
import { capResult } from "./session/caps.js";

/** Sessions the History panel lists, and the messages a preview or a switch loads. */
const LIST_LIMIT = 300;
const MESSAGE_LIMIT = 300;
/** Longest title and search query; the page's label cap. */
const TITLE_LIMIT = 200;
/** Longest tool output a stored message keeps, cut like live tool output (the page's value cap). */
const OUTPUT_LIMIT = 2000;
/** How many messages after the first History's preview shows, and the longest text of each. */
const PREVIEW_RECENT = 6;
const PREVIEW_TEXT = 400;

export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ListFn = (opts: { limit?: number; dir?: string; includeWorktrees?: boolean }) => Promise<SDKSessionInfo[]>;
export type InfoFn = (id: string, opts: { dir?: string }) => Promise<SDKSessionInfo | undefined>;

/** A session's title as Claude Code names it (its custom title, summary or first prompt); null before it has one. */
const titleOf = (s: SDKSessionInfo): string | null =>
  // A name you gave it stays as you wrote it.
  [unattributed(s.customTitle ?? ""), ...[s.summary, s.firstPrompt].map((t) => withoutLines(unattributed(t ?? "")))]
    .map((text) => text.slice(0, TITLE_LIMIT))
    .find((text) => text && !text.startsWith(NOTES_LEAD)) ?? null;
export type MessagesFn = (id: string) => Promise<SessionMessage[]>;

const agentSdk = () => import("@anthropic-ai/claude-agent-sdk");

/** The sessions among `all` History lists: those with a folder to continue in that no other tool ran for itself. */
const stored = (all: SDKSessionInfo[]): StoredSession[] =>
  all.flatMap((s) =>
    s.cwd && !toolFolder(s.cwd)
      ? [
          {
            sessionId: s.sessionId,
            title: titleOf(s) ?? "Untitled session",
            ...(s.firstPrompt ? { firstPrompt: unattributed(s.firstPrompt) } : {}),
            cwd: s.cwd,
            lastModified: s.lastModified,
            gitBranch: s.gitBranch ?? null,
          },
        ]
      : [],
  );

/**
 * Every project's sessions, newest first. Sessions with no folder are left out (nothing to continue in), and so are
 * those another tool ran in a folder of its own: they are not the user's work.
 */
export async function listHistory(
  list: ListFn = async (o) => (await agentSdk()).listSessions(o),
): Promise<StoredSession[]> {
  return stored(await list({ limit: LIST_LIMIT })).sort((a, b) => b.lastModified - a.lastModified);
}

/**
 * All the sessions Claude Code kept for `dir`, a real path, its other worktrees' left out. Claude Code names a
 * project's folder with some characters replaced, so one for a folder with a similar path can be among them.
 */
export async function folderHistory(
  dir: string,
  list: ListFn = async (o) => (await agentSdk()).listSessions(o),
): Promise<StoredSession[]> {
  return stored(await list({ dir, includeWorktrees: false }));
}

/** The past session `id`, however old and in whichever folder; null when it's gone or History wouldn't list it. */
export async function historySession(
  id: string,
  info: InfoFn = async (i, o) => (await agentSdk()).getSessionInfo(i, o),
): Promise<StoredSession | null> {
  const s = await info(id, {});
  return (s && stored([s])[0]) ?? null;
}

/**
 * What the Claude Code session `id`, working in `dir`, is about, named as History will name it: the sidebar's row
 * for a live session. Null while it has no title yet, or no transcript.
 */
export async function sessionTitle(
  id: string,
  dir: string,
  info: InfoFn = async (i, o) => (await agentSdk()).getSessionInfo(i, o),
): Promise<string | null> {
  const s = await info(id, { dir });
  return s ? titleOf(s) : null;
}

/**
 * The folders Claude Code worked in, newest first, one entry each, for starting a session (plan step 5). Folders that
 * are gone are left out: a session can't start there.
 */
export function recentFolders(
  sessions: readonly StoredSession[],
  exists: (path: string) => boolean,
  limit: number,
): RecentFolder[] {
  const seen = new Map<string, RecentFolder>();
  for (const s of [...sessions].sort((a, b) => b.lastModified - a.lastModified)) {
    const known = seen.get(s.cwd);
    if (known) known.sessions += 1;
    else if (seen.size < limit && exists(s.cwd)) {
      seen.set(s.cwd, { path: s.cwd, name: basename(s.cwd) || s.cwd, lastUsed: s.lastModified, sessions: 1 });
    }
  }
  return [...seen.values()];
}

/**
 * A folder another tool runs Claude Code in for itself, not a project of the user's: inside claude-mem's own folder
 * (its observer sessions run in `~/.claude-mem/observer-sessions`), or named only by a number after a dash, as they
 * were before ("-2233").
 */
const toolFolder = (path: string) => /^-\d+$/.test(basename(path)) || path.split(/[\\/]/).includes(".claude-mem");

/** Harness text Claude Code stores as user turns: slash-command wrappers, reminders, shell echoes. */
const HARNESS =
  /^\s*<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat|system-reminder|bash-stdout|bash-stderr|task-notification)\b/;

/** A `! <cmd>` run, from this app or Claude Code's own `!` mode: shown as the command the user typed. */
const BASH_INPUT = /^\s*<bash-input>([\s\S]*?)<\/bash-input>/;
const unescapeTags = (s: string) => s.replace(/<\\\/(bash-input|bash-stdout|bash-stderr)>/g, "</$1>");

type Block = { type?: string; [k: string]: unknown };

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as Block[])
    .map((b) => (b.type === "text" && typeof b.text === "string" ? b.text : b.type === "image" ? "[image]" : ""))
    .join("\n");
}

const blocksOf = (content: unknown): Block[] =>
  typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? (content as Block[]) : [];

/** What Claude Code writes as the user's message when they stop a turn. */
const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]$/;

/** One block of a user entry as a part; a tool result goes to `open`, the assistant message that made the call. */
function userPart(b: Block, open: UIMessage | null): MessagePart | null {
  if (b.type === "tool_result") {
    open?.parts.push({
      type: "tool-result",
      toolCallId: String(b.tool_use_id ?? ""),
      content: capResult(resultText(b.content), OUTPUT_LIMIT),
      state: b.is_error ? "error" : "complete",
    });
    return null;
  }
  if (b.type === "image") return { type: "text", content: "[image]" };
  if (b.type !== "text" || typeof b.text !== "string") return null;
  const bash = BASH_INPUT.exec(b.text);
  if (bash) return { type: "text", content: `! ${unescapeTags(bash[1] ?? "")}` };
  if (INTERRUPTED.test(b.text.trim())) return null;
  return b.text.trim() && !HARNESS.test(b.text) ? { type: "text", content: b.text } : null;
}

function assistantPart(b: Block): MessagePart | null {
  if (b.type === "text" && typeof b.text === "string") return { type: "text", content: b.text };
  if (b.type === "thinking" && typeof b.thinking === "string") return { type: "thinking", content: b.thinking };
  if (b.type !== "tool_use") return null;
  const input = (b.input ?? {}) as Record<string, unknown>;
  return {
    type: "tool-call",
    id: String(b.id ?? ""),
    name: String(b.name ?? "tool"),
    arguments: JSON.stringify(input),
    input,
    state: "input-complete",
  };
}

/** The model Claude Code names on the messages it writes itself, such as an API error. */
const SYNTHETIC = "<synthetic>";

/** The one line Claude Code writes as Claude that isn't about something going wrong. */
const NO_RESPONSE = "No response requested.";

/** What the SDK hands over with a stored entry but leaves out of its types. */
type StoredFacts = { timestamp?: unknown; isCompactSummary?: unknown; isQueuedCommand?: unknown };

function writtenAt(m: SessionMessage): number | null {
  const at = Date.parse(String((m as StoredFacts).timestamp));
  return Number.isNaN(at) ? null : at;
}

/** `wake`: something that may make Claude Code go on by itself, such as a finished background task. */
type EntryKind = "work" | "wake" | "stopped" | "error" | "nothing";

/** What a user entry without words of the user's says about the turn. */
function userEntryKind(blocks: Block[]): EntryKind {
  if (blocks.some((b) => typeof b.text === "string" && INTERRUPTED.test(b.text.trim()))) return "stopped";
  return blocks.some((b) => b.type === "tool_result") ? "work" : "wake";
}

/** Claude Code writes an API error, a used-up limit and a failed login as Claude's words, under its own model name. */
function assistantEntryKind(m: SessionMessage, blocks: Block[]): EntryKind {
  if ((m.message as { model?: unknown } | undefined)?.model !== SYNTHETIC) return "work";
  return blocks.some((b) => b.text === NO_RESPONSE) ? "nothing" : "error";
}

/** What the session itself says, as a message in the chat. */
export const notice = (text: string): UIMessage => ({
  id: `notice-${randomUUID()}`,
  role: "system",
  parts: [{ type: "text", content: text }],
  createdAt: new Date(),
  metadata: { [NOTICE_FLAG]: true },
});

/**
 * The chat once Claude Code goes on in its last turn after `error` broke it: a notice says so where it happened, in
 * place of the error's text, which Claude Code writes as Claude's words.
 */
export function wentOnAfter(messages: readonly UIMessage[], error: string): UIMessage[] {
  const said = notice(`An error stopped Claude before it went on${error ? `: ${error}` : "."}`);
  const own = (p: UIMessage["parts"][number]) => p.type === "text" && p.content.trim() === error;
  const asked = messages.findLastIndex((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
  const at = messages.findLastIndex((m, i) => i > asked && m.role === "assistant" && m.parts.some(own));
  const broke = messages[at];
  if (!broke) return [...messages, said];
  const rest = { ...broke, parts: broke.parts.filter((p) => !own(p)) };
  return [...messages.slice(0, at), rest, said, ...messages.slice(at + 1)];
}

/** How each stored turn went, read from the times of its entries; a turn with an entry without a time gets none. */
class StoredTurns {
  private turn: {
    message: UIMessage;
    startedAt: number;
    last: number;
    wokenAt: number | null;
    end: TurnEnd;
    error?: string | undefined;
    answered?: true;
  } | null = null;

  /**
   * A user's message starts a turn, unless it was sent into the running one. A `! <cmd>` run asks Claude nothing, and
   * a compacted turn's start is gone.
   */
  user(message: UIMessage, at: number | null, m: SessionMessage): string | undefined {
    if ((m as StoredFacts).isQueuedCommand) {
      message.metadata = { [STEERED_FLAG]: true };
      return this.entry(at, "work");
    }
    this.close();
    const first = message.parts[0];
    const bash = first?.type === "text" && first.content.startsWith("! ");
    if (at === null || bash || (m as StoredFacts).isCompactSummary) return undefined;
    this.turn = { message, startedAt: at, last: at, wokenAt: null, end: "done" };
    return undefined;
  }

  /** Claude finished an answer in the turn. */
  answered(): void {
    if (this.turn) this.turn.answered = true;
  }

  /** `text` is what the entry says, for an `error` one. What had broken the turn, when this entry goes on after it. */
  entry(at: number | null, kind: EntryKind, text = ""): string | undefined {
    const t = this.turn;
    if (!t || kind === "nothing") return undefined;
    const before = kind === "wake" ? undefined : t.error;
    if (at === null || at < t.last) this.turn = null;
    else if (kind === "wake") t.wokenAt = at;
    else {
      // The time Claude Code lay still before it went on by itself isn't work.
      if (t.wokenAt !== null) t.startedAt += t.wokenAt - t.last;
      t.wokenAt = null;
      t.last = at;
      t.end = kind === "work" ? "done" : kind;
      t.error = kind === "error" && !TOKEN_REJECTED.test(text) ? text : undefined;
    }
    return before;
  }

  close(): void {
    const t = this.turn;
    this.turn = null;
    if (!t || t.last === t.startedAt) return;
    const { startedAt, last: endedAt, end, error, answered } = t;
    const more = { ...(error === undefined ? {} : { error }), ...(answered && { answered }) };
    t.message.metadata = { [TURN_FLAG]: { startedAt, endedAt, end, ...more, stored: true } satisfies TurnInfo };
  }
}

/**
 * A stored session as the chat's UIMessages: user text, Claude's text, thinking and tool calls with
 * their results. Subagent turns and harness wrappers are left out; images become "[image]";
 * long tool output is cut like live tool output.
 */
export function toUIMessages(msgs: SessionMessage[], limit = MESSAGE_LIMIT): UIMessage[] {
  let out: UIMessage[] = [];
  let open: UIMessage | null = null;
  const turns = new StoredTurns();
  const goOnAfter = (error: string | undefined) => {
    if (error === undefined) return;
    out = wentOnAfter(out, error);
    open = null;
  };
  for (const m of msgs) {
    if (m.parent_tool_use_id) continue;
    const at = writtenAt(m);
    const blocks = blocksOf((m.message as { content?: unknown } | undefined)?.content);
    if (m.type === "user") {
      const parts = blocks.flatMap((b) => userPart(b, open) ?? []);
      if (parts.length) {
        const message: UIMessage = { id: m.uuid, role: "user", parts };
        out.push(message);
        goOnAfter(turns.user(message, at, m));
        open = null;
      } else goOnAfter(turns.entry(at, userEntryKind(blocks)));
    } else if (m.type === "assistant") {
      goOnAfter(turns.entry(at, assistantEntryKind(m, blocks), resultText(blocks).trim()));
      if ((m.message as { stop_reason?: unknown } | undefined)?.stop_reason === "end_turn") turns.answered();
      if (!open) {
        open = { id: m.uuid, role: "assistant", parts: [] };
        out.push(open);
      }
      open.parts.push(...blocks.flatMap((b) => assistantPart(b) ?? []));
    }
  }
  turns.close();
  const all = out.filter((m) => m.parts.length > 0);
  return all.length > limit ? all.slice(all.length - limit) : all;
}

/** Whether an entry holds words of the user's, or in their place, that begin a turn. */
function beginsTurn(m: SessionMessage, blocks: Block[]): boolean {
  if (m.type !== "user" || userEntryKind(blocks) !== "wake") return false;
  const { isCompactSummary, isQueuedCommand } = m as StoredFacts;
  return !isCompactSummary && !isQueuedCommand && blocks.some((b) => userPart(b, null)?.type === "text");
}

/** A call Claude made. `open`: its turn ended before the call did, as when MoonVane closes on a card. */
export type TurnCall = { name: string; input: unknown; open: boolean };

/** The entries of the last turn in these stored messages. A subagent's are its own. */
function lastTurn(stored: SessionMessage[]) {
  const all = stored
    .filter((m) => !m.parent_tool_use_id)
    .map((m) => ({ m, blocks: blocksOf((m.message as { content?: unknown } | undefined)?.content) }));
  return all.slice(
    Math.max(
      all.findLastIndex(({ m, blocks }) => beginsTurn(m, blocks)),
      0,
    ),
  );
}

/** The calls Claude made in the last turn of the stored session `id`, in order. */
export async function lastCalls(id: string, read?: MessagesFn): Promise<TurnCall[]> {
  const turn = lastTurn(await storedMessages(id, read));
  const spokeLast = turn.findLastIndex(({ m }) => m.type === "assistant");
  // A quit stops the turn, and Claude Code then stores an error for what still ran. One Claude went on after is its answer.
  const isOpen = (call: unknown) => {
    const at = turn.findIndex(({ blocks }) => blocks.some((b) => b.type === "tool_result" && b.tool_use_id === call));
    const failed = turn[at]?.blocks.some((b) => b.tool_use_id === call && b.is_error === true);
    return at === -1 || (failed === true && at > spokeLast);
  };
  return turn.flatMap(({ m, blocks }) =>
    m.type === "assistant"
      ? blocks.flatMap((b) =>
          b.type === "tool_use" ? [{ name: String(b.name), input: b.input, open: isOpen(b.id) }] : [],
        )
      : [],
  );
}

/** The full id of the model Claude answered with last in these stored messages; null when it never did. */
export function lastModel(stored: SessionMessage[]): string | null {
  // A subagent can run on another.
  const models = stored.flatMap((m) =>
    m.type === "assistant" && !m.parent_tool_use_id ? [(m.message as { model?: unknown } | undefined)?.model] : [],
  );
  return models.findLast((m): m is string => typeof m === "string" && m !== SYNTHETIC) ?? null;
}

/** The words of a user message, without image placeholders, for matching a live message to a stored one. */
export function promptText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" && p.content !== "[image]" ? p.content : ""))
    .join("")
    .trim();
}

/**
 * Where a rewind to just before a user message cuts the stored session: the uuid of the last
 * main-thread entry before that message, or null when the message opened the session.
 * The message is found by its id (this app stamps its own uuid on what it sends); failing that,
 * by its place from the end among the user messages, and then its words must match.
 */
export function rewindPoint(
  raw: SessionMessage[],
  target: { messageId: string; fromEnd: number; text: string },
): string | null {
  const users = toUIMessages(raw, Infinity).filter((m) => m.role === "user");
  let hit = users.find((m) => m.id === target.messageId);
  if (!hit) {
    const byPlace = users[users.length - 1 - target.fromEnd];
    if (byPlace && unattributed(promptText(byPlace)) === target.text.trim()) hit = byPlace;
  }
  if (!hit) throw new Error("That message is not in the saved session, so it cannot be rewound to.");
  const at = raw.findIndex((m) => m.uuid === hit.id);
  return raw.slice(0, Math.max(at, 0)).findLast((m) => !m.parent_tool_use_id)?.uuid ?? null;
}

/** A session's stored messages, unconverted, for finding a rewind point. */
export async function storedMessages(
  id: string,
  read: MessagesFn = async (i) => (await agentSdk()).getSessionMessages(i),
): Promise<SessionMessage[]> {
  if (!SESSION_ID.test(id)) throw new Error(`"${id}" is not a session id`);
  return read(id);
}

const SEARCH_WORKERS = 8;
const SNIPPET_SIDE = 60;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `fallback` when the file or folder is gone; any other failure, such as no permission, goes on to History. */
const ifGone =
  <T>(fallback: T) =>
  (err: unknown): T => {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return fallback;
    throw err;
  };

type DirCache = { mtimeMs: number; entries: [string, string][] };
const dirCache = new Map<string, Map<string, DirCache>>();
const SETTLED_MS = 1000;

/** Session id → transcript path, from one walk of the projects folder, reusing settled subdirs by mtime. */
async function transcriptIndex(root: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const dirs = await readdir(root, { withFileTypes: true }).catch(ifGone([]));
  const prev = dirCache.get(root) ?? new Map<string, DirCache>();
  const next = new Map<string, DirCache>();
  const now = Date.now();
  await Promise.all(
    dirs
      .filter((d) => d.isDirectory())
      .map(async (d) => {
        const dirPath = join(root, d.name);
        const st = await stat(dirPath).catch(ifGone(null));
        if (!st) return;
        const cached = prev.get(d.name);
        if (cached && cached.mtimeMs === st.mtimeMs && now - st.mtimeMs >= SETTLED_MS) {
          next.set(d.name, cached);
          for (const [id, file] of cached.entries) out.set(id, file);
          return;
        }
        const files = await readdir(dirPath).catch(ifGone<string[]>([]));
        const entries: [string, string][] = [];
        for (const f of files) {
          if (!f.endsWith(".jsonl")) continue;
          const pair: [string, string] = [f.slice(0, -".jsonl".length), join(dirPath, f)];
          entries.push(pair);
          out.set(pair[0], pair[1]);
        }
        next.set(d.name, { mtimeMs: st.mtimeMs, entries });
      }),
  );
  dirCache.set(root, next);
  return out;
}

/** Names here, not from `surfaces/feature.ts`, which loads the Agent SDK. */
const SHOWS_SURFACE = new Set(["mcp__kladler_ui__surface_open", "mcp__kladler_ui__surface_patch"]);

/** What names or wires a surface without showing: these props, and the arguments of these nodes. */
const UNSEEN_PROPS = new Set(["id", "feeds", "source", "replaces", "lang", "owner"]);
const UNSEEN_ARGS = new Set(["surface", "patch", "option", "when"]);

function literalsOf(value: DslValue): string[] {
  if (value.kind === "string" || value.kind === "number") return [String(value.value)];
  return value.kind === "list" ? value.items.flatMap(literalsOf) : [];
}

function wordsOf(node: DslNode): string[] {
  const args = UNSEEN_ARGS.has(node.kind) ? [] : node.args;
  const props = Object.entries(node.props).flatMap(([name, value]) => (UNSEEN_PROPS.has(name) ? [] : [value]));
  return [...props, ...args].flatMap(literalsOf).concat(node.children.flatMap(wordsOf));
}

/** The texts and numbers in a surface's data, with the keys of its rows: a table's headings. */
function dataWords(v: unknown): string[] {
  if (typeof v === "string" || typeof v === "number") return [String(v)];
  if (Array.isArray(v))
    return [...new Set(v.flatMap((row) => (isObject(row) ? Object.keys(row) : []))), ...v.flatMap(dataWords)];
  return isObject(v) ? Object.values(v).flatMap(dataWords) : [];
}

/** The words a `surface_open` or `surface_patch` call puts on the stage. */
function surfaceText(block: Block): string {
  const input = isObject(block.input) ? block.input : {};
  const nodes = typeof input.dsl === "string" ? parseDsl(input.dsl).nodes : [];
  return [...nodes.flatMap(wordsOf), ...dataWords(input.data)].join(" · ");
}

/**
 * The conversation text of one transcript line: user and Claude text and what Claude's surfaces show, no harness
 * wrappers, tool output or subagent turns.
 */
function lineText(line: string): string {
  let rec: { type?: unknown; isSidechain?: unknown; message?: { content?: unknown } };
  try {
    rec = JSON.parse(line) as typeof rec;
  } catch {
    return "";
  }
  if (rec.isSidechain === true || (rec.type !== "user" && rec.type !== "assistant")) return "";
  const content = rec.message?.content;
  const blocks: Block[] =
    typeof content === "string"
      ? [{ type: "text", text: content }]
      : Array.isArray(content)
        ? (content as Block[])
        : [];
  return blocks
    .flatMap((b) => {
      if (b.type === "tool_use" && SHOWS_SURFACE.has(String(b.name))) return [surfaceText(b)];
      if (b.type !== "text" || typeof b.text !== "string") return [];
      if (rec.type !== "user") return [b.text];
      return HARNESS.test(b.text) ? [] : [unattributed(b.text)];
    })
    .join("\n");
}

function queryRegexes(query: string): { inJson: RegExp; inText: RegExp } {
  const once = JSON.stringify(query).slice(1, -1);
  // Transcripts are JSON lines: quotes, backslashes and newlines in the words are escaped there.
  return {
    // A surface's DSL is a string in a JSON string, so there they are escaped twice.
    inJson: new RegExp(`${escapeRegExp(once)}|${escapeRegExp(JSON.stringify(once).slice(1, -1))}`, "i"),
    inText: new RegExp(escapeRegExp(query), "i"),
  };
}

function matchLine(line: string, inJson: RegExp, inText: RegExp, queryLen: number): string | null {
  if (!inJson.test(line)) return null;
  const text = lineText(line);
  const at = text.search(inText);
  if (at < 0) return null;
  const start = Math.max(0, at - SNIPPET_SIDE);
  const end = Math.min(text.length, at + queryLen + SNIPPET_SIDE);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

function matchChunk(text: string, inJson: RegExp, inText: RegExp, queryLen: number): string | null {
  if (!inJson.test(text)) return null;
  for (const line of text.split("\n")) {
    const hit = matchLine(line, inJson, inText, queryLen);
    if (hit !== null) return hit;
  }
  return null;
}

/**
 * The first place a transcript's conversation mentions `query` (any case), as a one-line snippet,
 * or null. The raw file is checked first, so a transcript without the words is never parsed.
 */
export function findInTranscript(raw: string, query: string): string | null {
  const { inJson, inText } = queryRegexes(query);
  return matchChunk(raw, inJson, inText, query.length);
}

/** Scans 64 KB chunks with `inJson` before splitting lines, closing early on hit or when `stale` turns true. */
function findInFile(
  file: string,
  inJson: RegExp,
  inText: RegExp,
  queryLen: number,
  stale?: () => boolean,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const stream = createReadStream(file, { encoding: "utf8", highWaterMark: 64 * 1024 });
    let carry = "";
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      stream.destroy();
      resolve(value);
    };
    const fail = (err: unknown) => {
      if (done) return;
      done = true;
      stream.destroy();
      if (err instanceof Error && "code" in err && err.code === "ENOENT") resolve(null);
      else reject(err);
    };
    stream.on("error", fail);
    stream.on("data", (chunk: string | Buffer) => {
      if (done) return;
      if (stale?.()) {
        finish(null);
        return;
      }
      const buf = carry + (typeof chunk === "string" ? chunk : chunk.toString("utf8"));
      const lastNl = buf.lastIndexOf("\n");
      if (lastNl < 0) {
        carry = buf;
        return;
      }
      const complete = buf.slice(0, lastNl);
      carry = buf.slice(lastNl + 1);
      const hit = matchChunk(complete, inJson, inText, queryLen);
      if (hit !== null) finish(hit);
    });
    stream.on("end", () => {
      if (done) return;
      if (carry && !stale?.()) {
        finish(matchLine(carry, inJson, inText, queryLen));
      } else {
        finish(null);
      }
    });
  });
}

export type SearchOptions = {
  root?: string;
  read?: (file: string) => Promise<string>;
  /** True once a newer search started: the workers stop and the partial answer is dropped by the tab. */
  stale?: () => boolean;
};

/** The sessions among `ids` whose conversation mentions `query`, in the order of `ids`, each with a snippet. */
export async function searchHistory(query: string, ids: string[], opts: SearchOptions = {}): Promise<SessionMatch[]> {
  const q = query.trim().slice(0, TITLE_LIMIT);
  if (q.length < SEARCH_MIN) return [];
  const index = await transcriptIndex(opts.root ?? PROJECTS_ROOT);
  const read = opts.read;
  const { inJson, inText } = queryRegexes(q);
  const queue = ids.flatMap((id) => {
    const file = index.get(id);
    return file ? [{ id, file }] : [];
  });
  const hits = new Map<string, string>();
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined && !opts.stale?.(); next = queue.shift()) {
      const { id, file } = next;
      let snippet: string | null;
      if (read) {
        const raw = await read(file).catch(ifGone(null));
        snippet = raw === null ? null : findInTranscript(raw, q);
      } else {
        snippet = await findInFile(file, inJson, inText, q.length, opts.stale);
      }
      if (snippet !== null) hits.set(id, snippet);
    }
  };
  await Promise.all(Array.from({ length: SEARCH_WORKERS }, worker));
  return ids.flatMap((id) => {
    const snippet = hits.get(id);
    return snippet === undefined ? [] : [{ sessionId: id, snippet }];
  });
}

/** The messages with who wrote each that isn't the user's, without the line over it that only Claude reads. */
function signed(messages: UIMessage[]): UIMessage[] {
  const said = readSaid();
  return messages.map((m) => {
    const by = said.get(m.id);
    if (!by) return m;
    const parts = m.parts.map((p) => (p.type === "text" ? { ...p, content: unattributed(p.content) } : p));
    return { ...m, parts, metadata: { ...m.metadata, [SAID_FLAG]: by } };
  });
}

export async function historyMessages(
  id: string,
  read: MessagesFn = async (i) => (await agentSdk()).getSessionMessages(i),
  limit = MESSAGE_LIMIT,
): Promise<UIMessage[]> {
  if (!SESSION_ID.test(id)) throw new Error(`"${id}" is not a session id`);
  return signed(toUIMessages(await read(id), limit));
}

/** A message's words for a preview: its text parts only, cut to PREVIEW_TEXT. */
function previewLine(m: UIMessage): PreviewLine | null {
  if (m.role !== "user" && m.role !== "assistant") return null;
  const said = m.parts
    .map((p) => (p.type === "text" ? p.content : ""))
    .join("\n")
    .trim();
  const text = (m.role === "user" && askedLines(said)?.question) || said;
  if (!text) return null;
  const by = m.metadata?.[SAID_FLAG] as SaidBy | undefined;
  return {
    role: m.role,
    text: text.length > PREVIEW_TEXT ? `${text.slice(0, PREVIEW_TEXT - 1)}…` : text,
    ...(by ? { by } : {}),
  };
}

/**
 * History's preview of a past session (plan M2 H2): the message it started with and the last few after it, as plain
 * text, so the window gets a few lines rather than the whole conversation.
 */
export async function historyPreview(
  id: string,
  read: MessagesFn = async (i) => (await agentSdk()).getSessionMessages(i),
): Promise<SessionPreview> {
  if (!SESSION_ID.test(id)) throw new Error(`"${id}" is not a session id`);
  const lines = signed(toUIMessages(await read(id), Number.POSITIVE_INFINITY))
    .flatMap((m) => previewLine(m) ?? [])
    // What Claude was given to know isn't what the session was asked.
    .filter((line) => line.by?.label !== "notes");
  // A session whose first stored message is Claude's (a resumed or compacted one) has no message it started with.
  const started = lines[0]?.role === "user" ? lines[0] : null;
  return { first: started?.text ?? null, recent: lines.slice(started ? 1 : 0).slice(-PREVIEW_RECENT) };
}
