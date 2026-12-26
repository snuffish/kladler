// The shapes the core shares with a page: cards, subagents, transcript messages, the session's model and usage, and
// past sessions. No runtime imports, so a browser bundle and its typecheck can use it (`@moonvane/core/protocol`).

export type QuestionOption = { label: string; description: string; preview?: string };
export type Question = { question: string; header: string; multiSelect: boolean; options: QuestionOption[] };

export type ApprovalCard = {
  id: string;
  kind: "approval";
  tool: string;
  /** Command, path or short input summary shown in the black box. */
  detail: string;
  /** Rule "Always" would add for this session, e.g. `Bash(npm test)`; null when the CLI offered none. */
  rule: string | null;
  /** The subagent that asked (its task id, as `SubagentInfo.id`); absent when the main thread did. */
  agent?: string;
};
export type QuestionCard = {
  id: string;
  kind: "question";
  questions: Question[];
  /** As ApprovalCard's. */
  agent?: string;
  /** A coordinator asks it, with `ask_user`: the answer is a word of the user's (decision 0086). */
  coordinator?: true;
};
/** What a folder's project settings would load (core's `folderSettings`), shown on the trust card. */
export type FolderSettings = {
  /**
   * Project files that would load, relative to the folder: settings, `.mcp.json`, CLAUDE.md, rules, skills, agents,
   * commands. Those of a folder above start with `../`.
   */
  files: string[];
  hooks: { event: string; matcher: string | null; command: string }[];
  mcpServers: { name: string; run: string }[];
  /** Settings files that are there but could not be read, with why. */
  unreadable: string[];
};
export type TrustCard = { id: string; kind: "trust"; cwd: string; settings: FolderSettings };
/** A plan session's first automatic compact, held (plan HO4d): hand off, or let the compact go on. */
export type CompactCard = { id: string; kind: "compact" };
/**
 * A session a coordinator proposes, for the repository of `folder`, one of the coordinator's. `owns` says in a line which
 * paths it should keep to: nothing enforces it.
 */
export type ProposedSession = {
  name: string;
  brief: string;
  folder: string;
  branch: string;
  owns: string;
  /** The person said that it shouldn't commit; without it, it commits its work on its own branch. */
  uncommitted?: boolean | undefined;
};
/**
 * The sessions a coordinator asks to start (decision 0071), each in a worktree of its own, in `mode` and on `model`
 * (null: the user's own). Main makes the card and changes it. No session takes its answer: main does.
 */
export type ProposalCard = {
  id: string;
  kind: "proposal";
  mode: PermissionMode | null;
  model: string | null;
  sessions: ProposedSession[];
  /** How many of a coordinator's sessions run at a time, when more are proposed than there are places free. */
  atATime?: number;
  /** The dollars the coordinator and its sessions spent today, while that lets none of them start before midnight. */
  spentToday?: number;
  /** When the plan's 5-hour window resets, while it lets none of them start before that. */
  waitsUntil?: number;
  /** Start was pressed, and main is making the worktrees. */
  starting?: true;
  /** Why the last Start started nothing. */
  problem?: string;
};
export type Card = ApprovalCard | QuestionCard | TrustCard | CompactCard | ProposalCard;

export type ApprovalAnswer = { decision: "allow" | "always" | "deny"; note?: string };
export type QuestionAnswer = { answers: Record<string, string>; annotations?: Record<string, { notes?: string }> };
/** `remember` (only with `trusted`): don't ask again for this folder while its settings stay the same. */
export type TrustAnswer = { trusted: boolean; remember?: boolean };
/** `compact`: let the next automatic compact go through; false hands off instead (the window opens the sheet). */
export type CompactAnswer = { compact: boolean };
/** `start`: the brief each proposed session starts with, in the card's order, as the user left it. */
export type StartAnswer = { start: string[] };
export type CardAnswer = ApprovalAnswer | QuestionAnswer | TrustAnswer | CompactAnswer | StartAnswer;
/** How a card closed: with the answer the session took, or cancelled (interrupted, stopped, its tab lost) and why. */
export type CardOutcome = { answer: CardAnswer } | { cancelled: string };

/**
 * What a session host tells MoonVane's main process over its port (plan 0d2): the open cards as they change,
 * `ready` once it listens and takes the window's tabs (plan 0d5a), and the Claude Code session it runs once that has
 * an id, so main can resume it after the process dies (plan 7b), and `turn` when Claude starts a turn, so main can
 * keep the folder as it was for the Review tab's This turn (plan 6b4).
 */
export type HostMsg =
  | { type: "cards"; cards: Card[] }
  | { type: "card"; card: Card }
  | { type: "card-closed"; id: string; outcome?: CardOutcome }
  | { type: "ready" }
  /** Claude Code has the `ContextMsg` with this id: a restart brings it back with the conversation. */
  | { type: "told"; id: string }
  /** The Claude Code session a restart goes on with; null after a rewind to before the first message. */
  | { type: "session"; id: string | null }
  /** The user rewound a coordinator: the messages of theirs that are still in its conversation. */
  | { type: "rewound"; left: string[] }
  | { type: "turn" }
  /** The turn ended: the session waits for the user's next message. */
  | { type: "idle" }
  /** Whether a shell, subagent or workflow runs beside the turns, whenever that changes: it can outlive its turn. */
  | { type: "background"; running: boolean }
  | { type: "trust"; cwd: string; fingerprint: string; remember?: boolean }
  /** Spend since the last report, in dollars at API prices, which main adds to the day's total, and the tokens it bought. */
  | { type: "spent"; usd: number; tokens: number }
  /** The latest reading of each of the account's plan windows, once one is new. */
  | { type: "rate-limits"; rateLimits: RateLimit[] }
  /** Claude has the message of the user's that a `WriteMsg` with this `id` brought. */
  | { type: "wrote"; id: string }
  /** The tool call under way that Claude began last, whenever that changes; null while none is. */
  | { type: "doing"; call: Doing | null }
  /** The last turn, soon after each change to it, while main follows the session (`FollowMsg`). */
  | { type: "latest"; turn: LatestTurn }
  /** Claude called phase_done: main checks the phase the session runs, and answers `ask` when given. */
  | { type: "phase-done"; ask?: number }
  /** Claude itself got something to do: a turn of its own or a message in one, where `turn` is also a `! <cmd>`. */
  | { type: "work" }
  /** A message the user sent went to Claude, as its own turn or into the running one: a queued one hasn't until then. */
  | { type: "sent"; text: string }
  /** How many user messages are currently queued behind the running turn across connected clients. */
  | { type: "queued"; count: number }
  /** What main had MoonVane say (`SayMsg`) went to Claude as a turn of its own, which starts now, with the `id` main gave it. */
  | { type: "said"; id?: string }
  /** What an `UnsayMsg` was about still waited here, so Claude never gets it, nor the message that would have followed it. */
  | { type: "withdrawn"; id: string }
  /**
   * An error ended the turn, which `idle` then says too, after `tries` requests. With `gone` it ended Claude Code
   * itself: nothing runs in the session until it is started again.
   */
  | { type: "failed"; error: string; tries: number; gone: boolean }
  /** The user stopped the turn, or had it stopped for a message they took back: its `idle` ends no work. */
  | { type: "interrupted" }
  /** Claude called work_done: main marks the session done if its own checks agree. */
  | { type: "work-done" }
  /** A coordinator's session called report. It marks nothing: the coordinator hears of it in its next wake. */
  | ({ type: "report" } & Report)
  /** What Claude asks at the end of the chat, whenever that changes; null once it no longer waits for an answer. */
  | { type: "asked"; asked: ChatQuestion | null }
  /** The blocking DSL surfaces waiting for the user's reply, the whole set (on connect), then one at a time. */
  | { type: "surfaces"; surfaces: WaitingSurface[] }
  | { type: "surface"; surface: WaitingSurface }
  | { type: "surface-closed"; id: string; outcome?: SurfaceOutcome }
  /** An open surface shows a feed that only main can read; it answers with a `FeedMsg` that has the same `ask`. */
  | { type: "feed"; ask: number; name: MainFeed }
  /** A coordinator called one of its tools; main answers with a `CoordinatedMsg` that has the same `ask`. */
  | { type: "coordinate"; ask: number; call: CoordinateCall };

/** A tool call as a phone's list says it: its tool, and for a command or a subagent what Claude said it does. */
export type Doing = { name: string; description?: string };

/** The last turn of a conversation as a phone's page of the session shows it, in words alone: no calls, no pictures. */
export type LatestTurn = {
  words: { from: "you" | "claude"; text: string }[];
  /** What broke the turn, where an error ended it. */
  failed?: string;
};

/** What a session tells the coordinator that started it; only `done` always says something. */
export type Report = { done: string; left: string; learned: string };

/** The tool a coordinator's session reports with. */
export const REPORT_TOOL = "mcp__kladler-phase__report";

/** The tool a coordinator's session reads the coordinator's notes with. */
export const READ_NOTES_TOOL = "mcp__kladler-phase__read_notes";

/** How the list of notes starts that a session is given before its brief. It is never what a session is about. */
export const NOTES_LEAD = "Notes the coordinator keeps on this repository, from what earlier sessions reported.";

/** The tool Claude says with that the session's work is finished. */
export const WORK_DONE_TOOL = "mcp__kladler-phase__work_done";

/** Whether a call only tells how the work went, so that what Claude wrote before it is still its last word. */
export const tellsOutcome = (tool: string): boolean => tool === REPORT_TOOL || tool === WORK_DONE_TOOL;

/** What a coordinator's tools ask main (decision 0071), by the tool's name. */
export type CoordinateCall =
  | { tool: "list_sessions" }
  /** No tool of Claude's: MoonVane asks it for each message Claude gets, which brings the answer along. */
  | { tool: "catch_up" }
  | { tool: "read_session"; id: string }
  | { tool: "start_sessions"; sessions: ProposedSession[] }
  | { tool: "note_word"; quote: string }
  | { tool: "list_words" }
  /** `word` is the id of something the user typed to it (decision 0078); `summary` tells them of the message in a sentence. */
  | { tool: "message_session"; session: string; text: string; word: string; summary: string }
  /** Leaves the `question` a session asks in its chat to the user: `why` in a line, and a standing rule it suggests, "" for none. */
  | { tool: "pass_on"; session: string; question: string; why: string; rule: string }
  /** `session` is the one it learned that from. */
  | { tool: "write_note"; subject: string; line: string; session: string }
  /** The one call that a session a coordinator started makes too. Without a `subject` it asks which there are. */
  | { tool: "read_notes"; subject?: string }
  /** The user answered question `card` of `ask_user`: asks what main saw them answer, and the word it made of that. */
  | { tool: "ask_user"; card: string };

/** A question Claude wrote as plain text at the end of a turn: the sentence, and when that turn ended (ms since the epoch). */
export type ChatQuestion = { question: string; at: number };

/** The feeds main reads: the Azure DevOps account and its synced pull requests live there. */
export type MainFeed = "azdo.prChecks";

/** A blocking DSL surface waiting for the user's reply, projected into Needs you. */
export type WaitingSurface = {
  id: string;
  title: string;
  slot: "stage" | "inline" | "pane";
  asker: string;
  confidence: "high" | "medium" | "low" | null;
  recommended: string | null;
  choices: { id: string; title: string }[];
  /** Several of `choices` can be picked, so one pick isn't a whole answer. */
  multi: boolean;
  openedAt: number;
};

/** How a blocking DSL surface left the queue. */
export type SurfaceOutcome = {
  status: "sent" | "superseded" | "cancelled";
  picks: string[];
  action?: string;
};

/**
 * What MoonVane's main process sends a session host: an answer, a surface reply, a new tab of the session for the
 * window (plan 0d3), whose MessagePort travels with the message and then carries the Hub's own messages as JSON text,
 * what a feed reads, what a coordinator's tool asked for, a coordinator's proposal and its start, what MoonVane says to
 * Claude, or `plan` once the session runs a phase of a plan, so it holds its first automatic compact (plan HO4d).
 */
export type MainMsg =
  | AnswerMsg
  | SurfaceReplyMsg
  | FeedMsg
  | CoordinatedMsg
  | ProposedMsg
  | StartedMsg
  | ContextMsg
  | SayMsg
  | UnsayMsg
  | WriteMsg
  | FollowMsg
  | TrustedMsg
  | PhaseDoneReplyMsg
  | { type: "tab" }
  | { type: "plan" };
/** Main's answer to a plan session's `phase_done` call: accepted, or refused with the checkboxes still open in the plan. */
export type PhaseDoneReplyMsg =
  | { type: "phase-done-reply"; ask: number; ok: true }
  | {
      type: "phase-done-reply";
      ask: number;
      ok: false;
      phase: number;
      name: string;
      file: string;
      open: string[];
    };
/**
 * What Claude should know before its first turn: it joins the conversation, and Claude isn't asked to answer it. With
 * `by` the chat and Claude read who wrote it, as with a `SayMsg`.
 */
export type ContextMsg = { type: "context"; id: string; text: string; by?: SaidBy };
/** What MoonVane says to a session in the user's place (decision 0073): it starts a turn, after the one that runs. */
export type SayMsg = { type: "say"; text: string; by: SaidBy; id?: string };
/** A message the user wrote outside the window, on a phone: it goes to Claude as theirs once nothing runs. */
export type WriteMsg = { type: "write"; id: string; text: string };
/** Whether main wants the session's last turn (`latest`), for a phone that shows it. */
export type FollowMsg = { type: "follow"; on: boolean };
/** Every folder the user trusts for good, and any folders trusted for the current plan run (PL7). */
export type TrustedMsg = { type: "trusted"; folders: Record<string, string>; planFolders?: Record<string, string> };
/**
 * Takes back what an earlier `SayMsg` with this `id` said. While that waits for the running turn it goes no further, and
 * nothing is said; once Claude has it, MoonVane says `instead`. The host decides which, so nothing comes in between.
 * With `stop` the turn that runs ends for it, so Claude is told at once.
 */
export type UnsayMsg = { type: "unsay"; id: string; instead: SayMsg; stop?: true };
/**
 * Who wrote a message that isn't the user's, and what it is in a word or two, such as `brief`: the chat labels it so.
 * `wake` is for one that wakes a coordinator (decision 0077): its first fact, `#4220 ended a turn`, when that happened
 * (ms since the epoch), how many more there are, and when it was `sent`, whose day its times without one are of (an
 * older wake doesn't say). The first after MoonVane was quit has when that was, as `closedAt`. `word` is for one a coordinator sent under the user's word
 * (decision 0078): what they typed, as they typed it; with `rule` it is a standing rule of theirs (decision 0092).
 * `answered` is for one under the user's answer to the coordinator's own question (decision 0086): when they answered.
 * `takenBack` is for one that says such a message no longer stands: when the user took it back. `again` is for the
 * first one after the session stopped and the user started it again.
 */
export type SaidBy = {
  who: "coordinator" | "moonvane";
  label: string;
  word?: string;
  rule?: true;
  answered?: number;
  takenBack?: number;
  wake?: { at: number; headline: string; more: number; sent?: number; closedAt?: number };
  again?: StartedAgain;
};

/**
 * When the user started a session again, and what had stopped it: the error that ended its turn after `tries` requests,
 * or with none its process ended. `left`, for any session but a coordinator: how far it was, in the window's words.
 * `cut`: a turn of it ran when it stopped.
 */
export type StartedAgain = { at: number; error?: string; tries?: number; left?: string; cut?: true };
/** What a feed main reads shows now, for the session host's `ask`. */
export type FeedMsg = { type: "feed"; ask: number; value: Record<string, unknown> };
/** Main's answer to a coordinator's `ask`: what the tool returns, or why main refused it, which the model reads. */
export type CoordinatedMsg = { type: "coordinated"; ask: number } & (
  | { value: Record<string, unknown> }
  | { error: string }
);
/** The card for a coordinator's `start_sessions`, its `ask`: a new one, or the open one as it is now. */
export type ProposedMsg = { type: "proposed"; ask: number; card: ProposalCard };
/** The user started proposal `id` with these briefs, and nothing can take that back any more: its card closes. */
export type StartedMsg = { type: "started"; id: string } & StartAnswer;
/** An answer to an open card, from a notification. */
export type AnswerMsg = { type: "answer"; id: string; answer: CardAnswer };
/** A serialized `@moonvane/dsl` reply block sent back to resolve an open blocking surface. */
export type SurfaceReplyMsg = { type: "surface-reply"; id: string; reply: string };
/** A live `emit(...)` action sent from a non-blocking surface to the session. */
export type SurfaceActionMsg = {
  type: "surface-action";
  id: string;
  action: string;
  payload?: unknown;
  ui?: Record<string, unknown>;
};
/** A `refresh()` click: the session host reads the surface's feeds now, and Claude gets no turn. */
export type SurfaceRefreshMsg = { type: "surface-refresh"; id: string };

/** Control messages main sends to the shared session pool process (`--pool`, decision 0030). */
export type PoolMainMsg =
  | { type: "spawn"; id: string; cwd: string; args: string[]; trusted: string; planTrusted?: string; token?: string }
  | { type: "stop"; id: string };

/** Control messages the shared session pool process sends back to main. */
export type PoolHostMsg =
  { type: "log"; id: string; stream: "stdout" | "stderr"; text: string } | { type: "exit"; id: string; code: number };

const RATE_LIMIT_STATES: readonly unknown[] = [
  "allowed",
  "allowed_warning",
  "rejected",
] satisfies RateLimit["status"][];

/** A plan window's reading, checked where it enters, as from a file. */
export function isRateLimit(data: unknown): data is RateLimit {
  if (typeof data !== "object" || data === null) return false;
  const { window, utilization, resetsAt, status } = data as Record<string, unknown>;
  const known = (n: unknown) => n === null || (typeof n === "number" && Number.isFinite(n));
  return typeof window === "string" && known(utilization) && known(resetsAt) && RATE_LIMIT_STATES.includes(status);
}

function rateLimitsOf(rateLimits: unknown): HostMsg | null {
  return Array.isArray(rateLimits) && rateLimits.every(isRateLimit) ? { type: "rate-limits", rateLimits } : null;
}

/** A turn's spend: positive, finite dollars and a finite number of tokens, or not a message at all. */
function spentOf(usd: unknown, tokens: unknown): HostMsg | null {
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) return null;
  return typeof tokens === "number" && Number.isFinite(tokens) && tokens >= 0 ? { type: "spent", usd, tokens } : null;
}

function sentOf(text: unknown): HostMsg | null {
  return typeof text === "string" ? { type: "sent", text } : null;
}

function failedOf({ error, tries, gone }: Record<string, unknown>): HostMsg | null {
  const whole = typeof error === "string" && typeof tries === "number" && typeof gone === "boolean";
  return whole ? { type: "failed", error, tries, gone } : null;
}

function namedOf(type: "session" | "told" | "wrote", id: unknown): HostMsg | null {
  if (typeof id === "string") return { type, id };
  return type === "session" && id === null ? { type, id } : null;
}

const saidMsgOf = (id: unknown): HostMsg => ({ type: "said", ...(typeof id === "string" ? { id } : {}) });

const withdrawnOf = (id: unknown): HostMsg | null => (typeof id === "string" ? { type: "withdrawn", id } : null);

function rewoundOf(left: unknown): HostMsg | null {
  return Array.isArray(left) && left.every(isText) ? { type: "rewound", left } : null;
}

function askedOf(m: Record<string, unknown>): HostMsg | null {
  if (m.asked === null) return { type: "asked", asked: null };
  if (typeof m.asked !== "object") return null;
  const { question, at } = m.asked as Record<string, unknown>;
  return typeof question === "string" && typeof at === "number" ? { type: "asked", asked: { question, at } } : null;
}

function feedAskOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type !== "feed" || typeof m.ask !== "number" || m.name !== "azdo.prChecks") return null;
  return { type: "feed", ask: m.ask, name: m.name };
}

const isText = (v: unknown): v is string => typeof v === "string";

function wantedSessionOf(v: unknown): ProposedSession | null {
  if (typeof v !== "object" || v === null) return null;
  const { name, brief, folder, branch, owns, uncommitted } = v as Record<string, unknown>;
  const ok = isText(name) && isText(brief) && isText(folder) && isText(branch) && isText(owns);
  return ok ? { name, brief, folder, branch, owns, ...(uncommitted === true && { uncommitted }) } : null;
}

type Tool = CoordinateCall["tool"];

/** Each tool's call as the host posted it, or null when it isn't whole. */
const CALLS: { [T in Tool]: (call: Record<string, unknown>) => Extract<CoordinateCall, { tool: T }> | null } = {
  list_sessions: () => ({ tool: "list_sessions" }),
  catch_up: () => ({ tool: "catch_up" }),
  read_session: ({ id }) => (isText(id) ? { tool: "read_session", id } : null),
  start_sessions: ({ sessions }) => {
    if (!Array.isArray(sessions)) return null;
    const wanted = sessions.map(wantedSessionOf).filter((s) => s !== null);
    return wanted.length === sessions.length ? { tool: "start_sessions", sessions: wanted } : null;
  },
  note_word: ({ quote }) => (isText(quote) ? { tool: "note_word", quote } : null),
  list_words: () => ({ tool: "list_words" }),
  message_session: ({ session, text, word, summary }) =>
    isText(session) && isText(text) && isText(word) && isText(summary)
      ? { tool: "message_session", session, text, word, summary }
      : null,
  pass_on: ({ session, question, why, rule }) =>
    isText(session) && isText(question) && isText(why) && isText(rule)
      ? { tool: "pass_on", session, question, why, rule }
      : null,
  write_note: ({ subject, line, session }) =>
    isText(subject) && isText(line) && isText(session) ? { tool: "write_note", subject, line, session } : null,
  read_notes: ({ subject }) => {
    if (subject === undefined) return { tool: "read_notes" };
    return isText(subject) ? { tool: "read_notes", subject } : null;
  },
  ask_user: ({ card }) => (isText(card) ? { tool: "ask_user", card } : null),
};

const isTool = (tool: unknown): tool is Tool => isText(tool) && Object.hasOwn(CALLS, tool);

function coordinateCallOf(call: unknown): CoordinateCall | null {
  if (typeof call !== "object" || call === null) return null;
  const c = call as Record<string, unknown>;
  return isTool(c.tool) ? CALLS[c.tool](c) : null;
}

function coordinateOf(m: Record<string, unknown>): HostMsg | null {
  const call = coordinateCallOf(m.call);
  return call && typeof m.ask === "number" ? { type: "coordinate", ask: m.ask, call } : null;
}

function trustOf(m: Record<string, unknown>): HostMsg | null {
  if (typeof m.cwd !== "string" || typeof m.fingerprint !== "string") return null;
  if (m.remember !== undefined && typeof m.remember !== "boolean") return null;
  return {
    type: "trust",
    cwd: m.cwd,
    fingerprint: m.fingerprint,
    ...(m.remember !== undefined ? { remember: m.remember } : {}),
  };
}

const CONFIDENCES: readonly unknown[] = ["high", "medium", "low", null];
const SURFACE_SLOTS: readonly unknown[] = ["stage", "inline", "pane"];
const SURFACE_STATUSES: readonly unknown[] = ["sent", "superseded", "cancelled"];

function surfaceChoiceOf(v: unknown): { id: string; title: string } | null {
  if (typeof v !== "object" || v === null) return null;
  const c = v as Record<string, unknown>;
  return typeof c.id === "string" && typeof c.title === "string" ? { id: c.id, title: c.title } : null;
}

function waitingSurfaceOf(v: unknown): WaitingSurface | null {
  if (typeof v !== "object" || v === null) return null;
  const s = v as Record<string, unknown>;
  if (typeof s.id !== "string" || typeof s.title !== "string" || typeof s.asker !== "string") return null;
  if (!SURFACE_SLOTS.includes(s.slot) || !CONFIDENCES.includes(s.confidence) || typeof s.openedAt !== "number")
    return null;
  if (typeof s.multi !== "boolean") return null;
  if (s.recommended !== null && typeof s.recommended !== "string") return null;
  if (!Array.isArray(s.choices)) return null;
  const choices = s.choices.map(surfaceChoiceOf);
  if (choices.some((c) => c === null)) return null;
  return {
    id: s.id,
    title: s.title,
    slot: s.slot as WaitingSurface["slot"],
    asker: s.asker,
    confidence: s.confidence as WaitingSurface["confidence"],
    recommended: s.recommended,
    choices: choices as { id: string; title: string }[],
    multi: s.multi,
    openedAt: s.openedAt,
  };
}

function surfaceOutcomeOf(v: unknown): SurfaceOutcome | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!SURFACE_STATUSES.includes(o.status) || !Array.isArray(o.picks) || !o.picks.every((p) => typeof p === "string")) {
    return null;
  }
  const action = typeof o.action === "string" ? o.action : undefined;
  return action !== undefined
    ? { status: o.status as SurfaceOutcome["status"], picks: o.picks, action }
    : { status: o.status as SurfaceOutcome["status"], picks: o.picks };
}

function surfaceMsgOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type === "surfaces") {
    if (!Array.isArray(m.surfaces)) return null;
    const surfaces = m.surfaces.map(waitingSurfaceOf);
    return surfaces.every((s) => s !== null) ? { type: "surfaces", surfaces: surfaces as WaitingSurface[] } : null;
  }
  if (m.type === "surface") {
    const surface = waitingSurfaceOf(m.surface);
    return surface ? { type: "surface", surface } : null;
  }
  if (typeof m.id !== "string") return null;
  const outcome = surfaceOutcomeOf(m.outcome);
  return outcome ? { type: "surface-closed", id: m.id, outcome } : { type: "surface-closed", id: m.id };
}

/** A card's outcome, or null when it isn't one. The answer is the session's own, already checked against its card. */
function cardOutcomeOf(v: unknown): CardOutcome | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.cancelled === "string") return { cancelled: o.cancelled };
  if (typeof o.answer === "object" && o.answer !== null) return { answer: o.answer as CardAnswer };
  return null;
}

/** A card message: all open cards, one opened, or one closed; null when its fields are wrong. */
function cardMsgOf(m: Record<string, unknown>): HostMsg | null {
  if (m.type === "cards") return Array.isArray(m.cards) ? { type: "cards", cards: m.cards as Card[] } : null;
  if (m.type === "card")
    return typeof m.card === "object" && m.card !== null ? { type: "card", card: m.card as Card } : null;
  if (typeof m.id !== "string") return null;
  const outcome = cardOutcomeOf(m.outcome);
  return outcome ? { type: "card-closed", id: m.id, outcome } : { type: "card-closed", id: m.id };
}

/** What a report says, from the tool's input or the host; null when a text is missing, or `done` says nothing. */
export function reportOf(data: unknown): Report | null {
  if (typeof data !== "object" || data === null) return null;
  const { done, left, learned } = data as Record<string, unknown>;
  if (!isText(done) || !isText(left) || !isText(learned) || !done.trim()) return null;
  return { done, left, learned };
}

function reportMsgOf(m: Record<string, unknown>): HostMsg | null {
  const report = reportOf(m);
  return report && { type: "report", ...report };
}

const backgroundOf = (running: unknown): HostMsg | null =>
  typeof running === "boolean" ? { type: "background", running } : null;

function doingOf(call: unknown): HostMsg | null {
  if (call === null) return { type: "doing", call };
  if (typeof call !== "object") return null;
  const { name, description } = call as Record<string, unknown>;
  if (!isText(name)) return null;
  return { type: "doing", call: { name, ...(isText(description) && { description }) } };
}

type SimpleHostType = "ready" | "turn" | "idle" | "interrupted" | "work" | "work-done";
const SIMPLE_HOST_TYPES: ReadonlySet<unknown> = new Set([
  "ready",
  "turn",
  "idle",
  "interrupted",
  "work",
  "work-done",
] satisfies SimpleHostType[]);

function phaseDoneOf(ask: unknown): HostMsg | null {
  if (ask === undefined) return { type: "phase-done" };
  return typeof ask === "number" && Number.isFinite(ask) ? { type: "phase-done", ask } : null;
}

/** The messages of one type each, by that type. */
function latestOf(turn: unknown): HostMsg | null {
  if (typeof turn !== "object" || turn === null) return null;
  const { words, failed } = turn as Record<string, unknown>;
  const ok =
    Array.isArray(words) &&
    words.every(
      (w: LatestTurn["words"][number] | null) => (w?.from === "you" || w?.from === "claude") && isText(w.text),
    ) &&
    (failed === undefined || isText(failed));
  return ok ? { type: "latest", turn: turn as LatestTurn } : null;
}

function queuedOf(count: unknown): HostMsg | null {
  return typeof count === "number" && Number.isInteger(count) && count >= 0 ? { type: "queued", count } : null;
}

const HOST_PARSERS: ReadonlyMap<string, (m: Record<string, unknown>) => HostMsg | null> = new Map([
  ["sent", (m) => sentOf(m.text)],
  ["queued", (m) => queuedOf(m.count)],
  ["said", (m) => saidMsgOf(m.id)],
  ["withdrawn", (m) => withdrawnOf(m.id)],
  ["failed", failedOf],
  ["rewound", (m) => rewoundOf(m.left)],
  ["spent", (m) => spentOf(m.usd, m.tokens)],
  ["rate-limits", (m) => rateLimitsOf(m.rateLimits)],
  ["trust", trustOf],
  ["asked", askedOf],
  ["background", (m) => backgroundOf(m.running)],
  ["doing", (m) => doingOf(m.call)],
  ["latest", (m) => latestOf(m.turn)],
  ["phase-done", (m) => phaseDoneOf(m.ask)],
  ["feed", feedAskOf],
  ["coordinate", coordinateOf],
  ["report", reportMsgOf],
]);

/** A message from the session host, checked where it enters; null for anything else. */
export function hostMsgOf(data: unknown): HostMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  const t = m.type;
  if (t === "cards" || t === "card" || t === "card-closed") return cardMsgOf(m);
  if (t === "surfaces" || t === "surface" || t === "surface-closed") return surfaceMsgOf(m);
  if (SIMPLE_HOST_TYPES.has(t)) return { type: t as SimpleHostType };
  if (t === "session" || t === "told" || t === "wrote") return namedOf(t, m.id);
  return (typeof t === "string" && HOST_PARSERS.get(t)?.(m)) || null;
}

/**
 * An answer from the window or main, checked where it enters: its shape only. The session checks the answer against
 * its card, as it does for any tab's.
 */
export function answerMsgOf(data: unknown): AnswerMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "answer" || typeof m.id !== "string" || typeof m.answer !== "object" || m.answer === null) return null;
  return { type: "answer", id: m.id, answer: m.answer as AnswerMsg["answer"] };
}

/** A DSL surface reply from the window or main, checked where it enters; null for anything else. */
export function surfaceReplyMsgOf(data: unknown): SurfaceReplyMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "surface-reply" || typeof m.id !== "string" || typeof m.reply !== "string") return null;
  return { type: "surface-reply", id: m.id, reply: m.reply };
}

/** A live surface action from a tab, checked where it enters; null for anything else. */
export function surfaceActionMsgOf(data: unknown): SurfaceActionMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "surface-action" || typeof m.id !== "string" || typeof m.action !== "string") return null;
  const ui =
    typeof m.ui === "object" && m.ui !== null && !Array.isArray(m.ui) ? (m.ui as Record<string, unknown>) : undefined;
  return {
    type: "surface-action",
    id: m.id,
    action: m.action,
    ...(m.payload !== undefined ? { payload: m.payload } : {}),
    ...(ui ? { ui } : {}),
  };
}

/** A request to read a surface's feeds now, checked where it enters; null for anything else. */
export function surfaceRefreshMsgOf(data: unknown): SurfaceRefreshMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  return m.type === "surface-refresh" && typeof m.id === "string" ? { type: "surface-refresh", id: m.id } : null;
}

/** A feed's value from main, checked where it enters; null for anything else. */
export function feedMsgOf(data: unknown): FeedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, value } = data as Record<string, unknown>;
  if (type !== "feed" || typeof ask !== "number") return null;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return { type, ask, value: value as FeedMsg["value"] };
}

/** Main's answer to a plan session's `phase_done` call, checked where it enters the host; null for anything else. */
export function phaseDoneReplyMsgOf(data: unknown): PhaseDoneReplyMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, ok, phase, name, file, open } = data as Record<string, unknown>;
  if (type !== "phase-done-reply" || typeof ask !== "number" || !Number.isFinite(ask)) return null;
  if (ok === true) return { type, ask, ok: true };
  if (
    ok === false &&
    typeof phase === "number" &&
    Number.isFinite(phase) &&
    typeof name === "string" &&
    typeof file === "string" &&
    Array.isArray(open) &&
    open.every((item): item is string => typeof item === "string")
  ) {
    return { type, ask, ok: false, phase, name, file, open };
  }
  return null;
}

/** Main's answer to a coordinator, checked where it enters the host; null for anything else. */
export function coordinatedMsgOf(data: unknown): CoordinatedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, value, error } = data as Record<string, unknown>;
  if (type !== "coordinated" || typeof ask !== "number") return null;
  if (typeof error === "string") return { type, ask, error };
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return { type, ask, value: value as Record<string, unknown> };
}

/** A coordinator's proposal from main, checked where it enters the host: its shape only, as main made the card. */
export function proposedMsgOf(data: unknown): ProposedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, ask, card } = data as Record<string, unknown>;
  if (type !== "proposed" || typeof ask !== "number" || typeof card !== "object" || card === null) return null;
  const { id, kind } = card as Record<string, unknown>;
  return typeof id === "string" && kind === "proposal" ? { type, ask, card: card as ProposalCard } : null;
}

/** That main started a proposal, checked where it enters the host; null for anything else. */
export function startedMsgOf(data: unknown): StartedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, start } = data as Record<string, unknown>;
  if (type !== "started" || typeof id !== "string" || !Array.isArray(start) || !start.every(isText)) return null;
  return { type, id, start };
}

/** What main has a session know, checked where it enters the host; null for anything else. */
export function contextMsgOf(data: unknown): ContextMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, text, by } = data as Record<string, unknown>;
  if (type !== "context" || typeof id !== "string" || typeof text !== "string") return null;
  if (by === undefined) return { type, id, text };
  // Without who wrote it, it would stand in the chat as the user's.
  const said = saidByOf(by);
  return said && { type, id, text, by: said };
}

function wakeOf(data: unknown): Pick<SaidBy, "wake"> | null {
  if (data === undefined) return {};
  if (typeof data !== "object" || data === null) return null;
  const { at, headline, more, sent, closedAt } = data as Record<string, unknown>;
  if (typeof at !== "number" || typeof headline !== "string" || typeof more !== "number") return null;
  const times = {
    ...(typeof sent === "number" ? { sent } : {}),
    ...(typeof closedAt === "number" ? { closedAt } : {}),
  };
  return { wake: { at, headline, more, ...times } };
}

function againOf(data: unknown): Pick<SaidBy, "again"> | null {
  if (data === undefined) return {};
  if (typeof data !== "object" || data === null) return null;
  const { at, error, tries, left, cut } = data as Record<string, unknown>;
  if (typeof at !== "number") return null;
  return {
    again: {
      at,
      ...(typeof error === "string" ? { error } : {}),
      ...(typeof tries === "number" ? { tries } : {}),
      ...(typeof left === "string" ? { left } : {}),
      ...(cut === true ? { cut } : {}),
    },
  };
}

function underOf(word: unknown, rule: unknown): Pick<SaidBy, "word" | "rule"> | null {
  if (!isText(word)) return null;
  return rule === true ? { word, rule } : { word };
}

/** Who wrote a message, from main or from the file that keeps it; null for anything else. */
export function saidByOf(data: unknown): SaidBy | null {
  if (typeof data !== "object" || data === null) return null;
  const { who, label, word, ...more } = data as Record<string, unknown>;
  if ((who !== "coordinator" && who !== "moonvane") || typeof label !== "string") return null;
  if (word !== undefined) {
    const under = underOf(word, more.rule);
    return under && { who, label, ...under };
  }
  if (more.answered !== undefined)
    return typeof more.answered === "number" ? { who, label, answered: more.answered } : null;
  if (more.takenBack !== undefined)
    return typeof more.takenBack === "number" ? { who, label, takenBack: more.takenBack } : null;
  const [wake, again] = [wakeOf(more.wake), againOf(more.again)];
  return wake && again ? { who, label, ...wake, ...again } : null;
}

/** What main says to a session, checked where it enters the host; null for anything else. */
export function sayMsgOf(data: unknown): SayMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, text, by, id } = data as Record<string, unknown>;
  const said = saidByOf(by);
  if (type !== "say" || typeof text !== "string" || !said || (id !== undefined && !isText(id))) return null;
  return { type, text, by: said, ...(id === undefined ? {} : { id }) };
}

/** What the user wrote on a phone, checked where it enters the host; null for anything else. */
export function writeMsgOf(data: unknown): WriteMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, text } = data as Record<string, unknown>;
  return type === "write" && isText(id) && typeof text === "string" ? { type, id, text } : null;
}

/** Whether main follows the last turn, checked where it enters the host; null for anything else. */
export function followMsgOf(data: unknown): FollowMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, on } = data as Record<string, unknown>;
  return type === "follow" && typeof on === "boolean" ? { type, on } : null;
}

/** The folders the user trusts for good (and for the current plan), checked where it enters the host; null for anything else. */
export function trustedMsgOf(data: unknown): TrustedMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, folders, planFolders } = data as Record<string, unknown>;
  if (type !== "trusted" || typeof folders !== "object" || folders === null || Array.isArray(folders)) return null;
  const all = Object.entries(folders);
  if (!all.every((one): one is [string, string] => isText(one[1]))) return null;
  if (planFolders === undefined) return { type, folders: Object.fromEntries(all) };
  if (typeof planFolders !== "object" || planFolders === null || Array.isArray(planFolders)) return null;
  const planEntries = Object.entries(planFolders);
  if (!planEntries.every((one): one is [string, string] => isText(one[1]))) return null;
  return { type, folders: Object.fromEntries(all), planFolders: Object.fromEntries(planEntries) };
}

/** What main takes back of what it said, checked where it enters the host; null for anything else. */
export function unsayMsgOf(data: unknown): UnsayMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, id, instead: next, stop } = data as Record<string, unknown>;
  const instead = sayMsgOf(next);
  if (type !== "unsay" || typeof id !== "string" || !instead) return null;
  return { type, id, instead, ...(stop === true ? { stop } : {}) };
}

/** A control message from main to the shared session pool, checked where it enters vc; null for anything else. */
export function poolMainMsgOf(data: unknown): PoolMainMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (typeof m.id !== "string") return null;
  if (m.type === "stop") return { type: "stop", id: m.id };
  if (
    m.type === "spawn" &&
    typeof m.cwd === "string" &&
    Array.isArray(m.args) &&
    m.args.every((a) => typeof a === "string") &&
    typeof m.trusted === "string" &&
    (m.planTrusted === undefined || typeof m.planTrusted === "string") &&
    (m.token === undefined || typeof m.token === "string")
  ) {
    return {
      type: "spawn",
      id: m.id,
      cwd: m.cwd,
      args: m.args,
      trusted: m.trusted,
      ...(m.planTrusted !== undefined ? { planTrusted: m.planTrusted } : {}),
      ...(m.token !== undefined ? { token: m.token } : {}),
    };
  }
  return null;
}

/** A control message from the shared session pool, checked where it enters main; null for anything else. */
export function poolHostMsgOf(data: unknown): PoolHostMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (typeof m.id !== "string") return null;
  if (m.type === "log" && (m.stream === "stdout" || m.stream === "stderr") && typeof m.text === "string") {
    return { type: "log", id: m.id, stream: m.stream, text: m.text };
  }
  if (m.type === "exit" && typeof m.code === "number" && Number.isFinite(m.code)) {
    return { type: "exit", id: m.id, code: m.code };
  }
  return null;
}

/** One step of a subagent's work: a tool call with its status, or text it wrote. */
export type SubagentStep =
  | { kind: "tool"; id: string; name: string; detail: string; status: "running" | "done" | "error" }
  | { kind: "text"; text: string };

export type SubagentStatus = "running" | "completed" | "failed" | "stopped";

/** A subagent (Agent tool) of this session, from the SDK's task events and its forwarded messages. */
export type SubagentInfo = {
  /** The SDK's task_id. */
  id: string;
  /** The main thread's Agent tool call that started it; null when the SDK did not say. */
  toolUseId: string | null;
  /** task_id of the subagent that started this one; null when the main thread did. */
  parentId: string | null;
  description: string;
  /** subagent_type, e.g. Explore or general-purpose. */
  agentType: string | null;
  /** The `name` its Agent call gave it, if any: SendMessage reaches it by that name from the thread that started it. */
  name?: string;
  prompt: string | null;
  status: SubagentStatus;
  background: boolean;
  startedAt: number;
  endedAt: number | null;
  tokens: number | null;
  toolUses: number;
  /** The SDK's summary when it ended, or the reason it failed. */
  summary: string | null;
  /** The Agent tool's result as the main thread got it (foreground subagents). */
  result: string | null;
  /** Newest last; the oldest drop off past SUBAGENT_STEPS. */
  steps: SubagentStep[];
  /** Steps dropped off the front. */
  droppedSteps: number;
};

/** Steps kept per subagent; the viewer says how many older ones it no longer has. */
export const SUBAGENT_STEPS = 300;

/** A pasted image: base64 bytes, no data: prefix. */
export type ImageInput = { mimeType: string; data: string };

/** An AskUserQuestion option's preview frame: sandboxed with no permissions at all. */
export const PREVIEW_SANDBOX = "";

/** Question previews: no scripts, no network, inline styles and data: images only. */
export function previewDoc(html: string): string {
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">" +
    "<style>body{margin:0;padding:8px;font:12px system-ui,sans-serif;background:#fff;color:#1d1d1f}</style>" +
    `</head><body>${html}</body></html>`
  );
}

/** The most characters a standing rule may have, and what a coordinator suggests as one: it is one case, not a page of them. */
export const RULE_CHARS = 200;

/** The image types Claude takes. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
/** The most characters one message may have; a longer one is refused. */
export const MESSAGE_CHARS = 20_000;
/** What one message may carry in pasted images; the page checks before sending, the session again on arrival. */
export const IMAGE_CAPS = {
  /** Pasted images per message. */
  images: 4,
  /** Base64 characters per image: about 3.75 MB of bytes, under the API's 5 MB image limit. */
  imageChars: 5_000_000,
  /** Base64 characters of all images in one message, so the frame stays under the socket's 10 MB payload. */
  imagesTotalChars: 9_000_000,
} as const;

/** Metadata flag on the system messages that carry a notice (a turn's error, token rejected, ...). */
export const NOTICE_FLAG = "vcNotice";
/** Metadata flag on the system message that carries a `! <cmd>` result (a BashResult under the flag). */
export const BASH_FLAG = "vcBash";
/** Metadata flag on a user message: how the turn it started went (a TurnInfo under the flag). */
export const TURN_FLAG = "mvTurn";
/**
 * A turn's times, in ms since the epoch. `endedAt` and `end` are missing while it runs. When Claude Code goes on by
 * itself after the end (a background task finished), `startedAt` moves, so the idle time between never counts.
 * `error` is the text of what broke the turn, which may be empty. It is missing when the session broke, not the turn:
 * Claude Code is gone, or the token was refused. `tries`: how often Claude Code sent the request that broke it, when
 * that was more than once. `answered`: Claude finished an answer in it, whatever came after.
 * `stored`: it was read from a stored session, so what happened to the files since isn't known.
 */
export type TurnInfo = {
  startedAt: number;
  endedAt?: number;
  end?: TurnEnd;
  error?: string;
  tries?: number;
  answered?: true;
  stored?: true;
};
export type TurnEnd = "done" | "stopped" | "error";
/** What Claude Code gets, and keeps as the call's result, for a call whose approval still waited when the user stopped the turn. */
export const STOPPED_WAITING = "The user stopped the turn.";
/** Metadata flag on a user message sent into a running turn: it belongs to that turn. */
export const STEERED_FLAG = "mvSteered";
/** Metadata flag on a user message that MoonVane sent in the user's place: who wrote it (a SaidBy under the flag). */
export const SAID_FLAG = "mvSaid";
export type BashResult = { command: string; output: string; exitCode: number | null; timedOut: boolean };

/** Permission modes a session starts in or switches to; bypassPermissions and dontAsk are left out on purpose. */
export const PERMISSION_MODES = ["default", "acceptEdits", "plan", "auto"] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];
/** Why a read-only session refuses a change of mode or a `! <cmd>` run (decision 0050). */
export const READ_ONLY_REASON = "Read-only: a teammate's pull request";
/** Why a coordinator refuses a change of mode (decision 0071). */
export const COORDINATOR_REASON = "A coordinator has no tool to ask you about, so it has no mode.";
export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

/** A model the session can switch to, from the SDK's supportedModels(). */
export type ModelOption = {
  value: string;
  displayName: string;
  description: string;
  resolvedModel: string | null;
  efforts: EffortLevel[];
};

/** A plan rate-limit window (claude.ai subscription), from the SDK's rate_limit_event. */
export type RateLimit = {
  window: string;
  utilization: number | null;
  resetsAt: number | null;
  status: "allowed" | "allowed_warning" | "rejected";
};

/** Session usage for the top-bar meter. Costs are the SDK's API-price estimates, not a bill. */
export type UsageInfo = {
  model: string | null;
  /**
   * How full the context window is, from getContextUsage. `autoCompact`: the tokens at which Claude Code compacts on its
   * own, or null when auto-compact is off or the CLI doesn't say.
   */
  context: { tokens: number; max: number; percent: number; autoCompact: number | null } | null;
  costUsd: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  turns: number;
  lastTurnMs: number | null;
  /** Latest reading per window (five_hour, seven_day, ...). */
  rateLimits: RateLimit[];
};

export const EMPTY_USAGE: UsageInfo = {
  model: null,
  context: null,
  costUsd: 0,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  turns: 0,
  lastTurnMs: null,
  rateLimits: [],
};

/** A slash command or skill the session offers, for the composer's `/` menu. */
export type SlashCommandInfo = { name: string; description: string; argumentHint: string };

/** A past Claude Code session from its stored transcript. */
export type StoredSession = {
  sessionId: string;
  title: string;
  /** What it was first told, cut short and on one line; none for a session Claude Code has no prompt of. */
  firstPrompt?: string;
  cwd: string;
  lastModified: number;
  gitBranch: string | null;
};

/**
 * A folder Claude Code worked in: its path, its last part as the name, when it was last used (ms), and how many of
 * Claude Code's sessions it has.
 */
export type RecentFolder = { path: string; name: string; lastUsed: number; sessions: number };

/** One message of a past session's preview, as plain text. */
export type PreviewLine = {
  role: "user" | "assistant";
  text: string;
  /** Who wrote it, when it stands as the user's but isn't. */
  by?: SaidBy;
};

/** History's preview of a past session: the message it started with, and the last ones after it. */
export type SessionPreview = { first: string | null; recent: PreviewLine[] };

/** A past session whose conversation mentions the searched words, with the words in context. */
export type SessionMatch = { sessionId: string; snippet: string };

/** Shortest query the content search runs for; shorter ones match almost every session. */
export const SEARCH_MIN = 2;

/** What Claude suggests a comment with in a read-only session; the window shows each call as a draft (decision 0052). */
export const SUGGEST_COMMENT_TOOL = "mcp__moonvane_review__suggest_comment";
