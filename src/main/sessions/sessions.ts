import { type Again, heardOf, isFinished, notAgain } from "./done-again.js";
// MoonVane's sessions (plan step 2a, decision 0031): each one is a vc session hosted through `SessionPool`, started,
// stopped and restarted here. Owns the single-parse `HostMsg` seam and stale-child guard; no Electron import, so tests
// drive it directly.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import type { BranchNews, Pull, PullEnd, ReviewPush, Unpushed, WorkItemKey } from "@moonvane/azure-devops/protocol";
import {
  type ChatQuestion,
  type CutBy,
  type HostMsg,
  hostMsgOf,
  type MainMsg,
  type PermissionMode,
  type SaidBy,
} from "@moonvane/core/protocol";
import { isMarkedReadOnly } from "@moonvane/core/read-only";
import type { ChatAsk, PassedOn } from "../../shared/cards.js";
import { isCommitted } from "../../shared/landing.js";
import { givenName } from "../../shared/session-name.js";
import type { Checked } from "../../shared/test-runs.js";
import type { HandoffLink } from "../plans/handoffs.js";
import { disallowAdoTools } from "./ado-tools.js";
import { checkoutOf, onDisk } from "./repository.js";

/**
 * The pull request a session is for, a teammate's it reviews (decision 0050) or your own it works on (decision 0054):
 * what names it in Azure DevOps, and what its row says before the inbox has synced.
 */
export type ReviewPull = Pick<Pull, "organization" | "repositoryId" | "id" | "title" | "repository" | "source">;

/**
 * The work item a session was started from (plan DO10): what names it in Azure DevOps, and its title then. `fixesBuild` when
 * the session is for a failed build of the item, so it runs in that build's repository.
 */
export type SessionItem = WorkItemKey & { project: string; title: string; fixesBuild?: true; blockAdoTools?: string[] };

/** What the sessions a coordinator starts run with: the Mode and Model picked for it last; null is the user's own. */
export type StartsWith = { mode: PermissionMode | null; model: string | null };

/** A session as saved in `open-sessions.json` and passed to `Sessions.bringBack` on the next launch. */
export type OpenSession = {
  cwd: string;
  /** The Claude Code session to go on with; null when it never got one, so it starts afresh in `cwd`. */
  resume: string | null;
  mode: PermissionMode | null;
  /** The model it was started on; null is the user's own. */
  model: string | null;
  /** The name the user gave it; null names it after what it is about, else its folder. */
  title: string | null;
  /** The handoff it started from (plan M4, HO1d); null for any other start. */
  handoff: HandoffLink | null;
  /** The user marked its work finished (Mark done). */
  done: boolean;
  /** When the user made that mark; null when they didn't, and for one from before MoonVane kept this. */
  doneAt: number | null;
  /** When MoonVane made that mark because Claude said so; Claude's next work takes it off. Null when it didn't. */
  doneByClaude: number | null;
  /** It was done before the work it has now, so it can be done again without Claude saying so once more (CT2). */
  wasDone: boolean;
  /** It runs with `--read-only` on every start, since it may have ended before core could mark it. */
  readOnly: boolean;
  /** The pull request it reviews; null for any other session. */
  pull: ReviewPull | null;
  /** Your own pull request it works on; null for any other session. */
  own: ReviewPull | null;
  /** The commit of the pull request's branch its conversation knows; null until it knows one. */
  head: string | null;
  /** The push that waits for you to open the session; null for none. */
  push: ReviewPush | null;
  /** The work item it was started from; null for any other start. */
  item: SessionItem | null;
  /** It is its repository's coordinator (decision 0071), and what its sessions start with; null for any other session. */
  coordinator: StartsWith | null;
  /** The folders a coordinator works in beside `cwd` (decision 0093); empty for any other session. */
  folders: string[];
  /** The coordinator that started it, by its place in the saved list; null for any other session. */
  startedBy: number | null;
  /** Which of that one's folders it is for; null for its `cwd`, and for any other session. */
  startedIn: string | null;
  /** What its coordinator has it do, while Claude Code may not have that yet; null once it has, and for any other session. */
  brief: string | null;
  /** Its first message as yours, while Claude Code may not have that yet; null once it has, and for none that main sends. */
  firstMessage: string | null;
  /** When a turn in it last started or ended, or you started or reopened it; null in a file written before that was kept. */
  activeAt: number | null;
  /** When its coordinator started it; null for any other session. */
  begunAt: number | null;
  /**
   * It waits for a free place to start on this new branch, and `cwd` is the coordinator's folder it is for until then;
   * null for any other session.
   */
  queued: string | null;
  /** The turns it has run, a `! <cmd>` too. */
  turns: number;
  /** The tokens its turns took. */
  tokens: number;
  /** How often MoonVane woke it; 0 for any session but a coordinator. */
  wakes: number;
  /** What it is known by across launches (`linkOf`); null in a file written before every session had one. */
  link: string | null;
  /** When you last looked at a coordinator's conversation; null before that, and for any other session. */
  lookedAt: number | null;
  /** The question it asks in the chat that its coordinator left to you; null for none. */
  passedOn: PassedOn | null;
  /**
   * True: Claude is in a turn, which a launch reads as cut off, by a quit or a crash. How MoonVane closed: it was cut off
   * before this run, and Claude has had no turn since.
   */
  cut: boolean | CutBy;
  /** `cut` is only about what ran beside its turns: the last one was over. */
  cutBeside: boolean;
  /** The checkout that MoonVane made its worktree from, to make that again should it go; absent for any other folder. */
  checkout?: string;
};

/**
 * What changed in a session's folder since you last looked at the session (plan AW3): lines added and removed, the
 * turns the session ended, and when the count began.
 */
export type SinceLooked = { added: number; removed: number; turns: number; at: number };

/** What a coordinator decided since you last looked at its conversation: how many messages it sent, and when the last one went. */
export type QuietCount = { count: number; at: number };

/**
 * What a session's folder would conflict with if the two were merged now (plan AW4), and the files it would conflict
 * in: another session's folder, a different checkout of the same repository, or the branch its work lands on as last
 * fetched, with the pull request that last changed the first file there when its commit names one.
 */
export type WouldConflict = { files: string[] } & ({ session: string } | { branch: string; pull?: number });

/**
 * The branch checked out in a folder, and whether a remote has a branch of that name, as of the last fetch or push.
 * `rebasing` while a rebase of it is under way there.
 */
export type Branch = { name: string; pushed: boolean; rebasing?: true };

/** The session that switched the branch of a folder it shares. */
export type Switcher = { id: string; name: string };

/** A folder that sessions share left the branch `from` at `at`: for `to` (null: none), by the session named `by`, if known. */
export type Switched = { from: string | null; to: string | null; at: number; by: string | null };

/** The checkout a worktree was made from, and the folder there that is the same place as the session's. */
export type WorktreeOf = { checkout: string; folder: string };

/** What is left of a worktree that is gone though MoonVane didn't remove it: enough to make it again. */
export type LostTree = {
  /** Where it was, from the profile's folder: `worktrees/shop-web-1a2b3c4d/lanes-42`. */
  place: string;
  /** How many commits its branch has that the checkout it was made from doesn't. */
  commits: number;
  branch: Branch;
  worktreeOf: WorktreeOf;
};

/** A session's folder isn't there any more. */
export type FolderGone = {
  /** MoonVane found so as it opened. */
  atLaunch?: true;
  /** What Make the folder again starts from; null when it can't, absent until that is known. */
  lost?: Pick<LostTree, "place" | "commits"> | null;
};

export type SessionInfo = {
  id: string;
  /** The folder Claude Code works in. */
  cwd: string;
  /** The name the user gave it (Rename, ⌘R); absent, the window names it after what it is about, or its folder. */
  title?: string;
  /** What it is about, as Claude Code names its session (title, summary or first prompt); absent until it has one. */
  task?: string;
  /**
   * `queued`: a session its coordinator started that waits for a free place. It has no worktree yet, and `cwd` is the
   * coordinator's folder it is for.
   */
  state: "queued" | "starting" | "running" | "stopped";
  /** When its process last started, in ms since the epoch. */
  startedAt: number;
  /**
   * When a turn in it last started or ended, or you started or reopened it, kept across restarts and launches; absent
   * until the next one for a session saved before that was kept.
   */
  activeAt?: number;
  /** How the process last ended; absent while it runs. */
  exitCode?: number;
  /**
   * Why it stopped, when it was not asked to: the end of its stderr, or what ended Claude Code or a coordinator's turn.
   * Of a queued one, why it couldn't start at its turn: it then waits for you to try again.
   */
  error?: string;
  /**
   * When it stopped, until it starts again: its process ended, or Claude Code in it. Or an error ended a coordinator's
   * turn, until its next one: nothing but you or a wake has it take one, and it gets no wake.
   */
  stoppedAt?: number;
  /** Claude Code ended in it, so it needs a restart to go on, though its process may still run. */
  gone?: true;
  /** It stopped because its folder is gone, and can't start until that is there again (CT5). */
  folderGone?: FolderGone;
  /** The handoff it started from (plan M4, HO1d), kept across restarts and launches. */
  handoff?: HandoffLink;
  /** How MoonVane closed in the middle of a turn of Claude's here, until it has another; absent when it didn't. */
  cut?: CutBy;
  /** That is only about what ran beside its turns. */
  cutBeside?: true;
  /** The user marked its work finished (Mark done, ⌘D), kept across restarts and launches; absent until then. */
  done?: true;
  /** When the user made that mark: what they say after it opens the session again (CT7). */
  doneAt?: number;
  /** MoonVane made that mark because Claude said the work is finished (decision 0063), and when: Claude's next work takes it off. */
  doneByClaude?: number;
  /**
   * It was done before, and is so again after one more thing it was told (CT2), without Claude saying so once more. Not
   * kept across launches.
   */
  doneAgain?: true;
  /**
   * The messages under your word that went with its process before Claude got them, so its done mark is back. Your word
   * for them stands, though all else is done. Not kept across launches.
   */
  unheard?: readonly string[];
  /** Its work is finished, and only files that aren't committed keep it from being done. */
  finished?: true;
  /** It can only read (decision 0050), on every start; absent for any other session. */
  readOnly?: true;
  /** The teammate's pull request it reviews, kept across restarts and launches; absent for any other session. */
  pull?: ReviewPull;
  /** Your own pull request it works on, kept across restarts and launches; absent for any other session. */
  own?: ReviewPull;
  /** What Claude asks in the chat and waits to hear on; absent while it asks nothing there. */
  asked?: ChatAsk;
  /** A push came to that pull request, and you haven't opened the session since. */
  push?: ReviewPush;
  /** Claude is reading a push for it now. */
  readingPush?: true;
  /** How that pull request ended, once a sync no longer had it. */
  ended?: PullEnd;
  /** What its session never pushed, once your own pull request ended; null when that couldn't be read. */
  unpushed?: Unpushed | null;
  /** What its folder holds that isn't committed or pushed; null when that couldn't be read, absent until it is read. */
  workLeft?: Unpushed | null;
  /** What changed in its folder since you last looked at it; absent for nothing. */
  sinceLooked?: SinceLooked;
  /** The sessions its work would conflict with; absent for none. */
  wouldConflict?: WouldConflict[];
  /** How a done session's work was checked, read from its transcript; null when it edited nothing or that can't be read, absent until it is read. */
  checked?: Checked | null;
  /** The work item it was started from, kept across restarts and launches; absent for any other session. */
  item?: SessionItem;
  /** It is its repository's coordinator, kept across restarts and launches, and what its sessions start with; absent for any other session. */
  coordinator?: StartsWith;
  /** The folders a coordinator works in beside `cwd`, one per repository, kept likewise; absent for none. */
  folders?: string[];
  /** The id of the coordinator that started it, kept until that one is archived; absent for any other session. */
  startedBy?: string;
  /** Its number from 2 among the sessions of the same name, in the order they started; absent on the first. */
  sameName?: number;
  /** What the worktree it works in is of, when MoonVane made that; absent for any other session. */
  worktreeOf?: WorktreeOf;
  /** Which of that one's folders it is for, kept as long; absent for the coordinator's `cwd`. */
  startedIn?: string;
  /** When its coordinator started it, kept across restarts and launches; absent for any other session. */
  begunAt?: number;
  /** The turns it has run, a `! <cmd>` too, kept across restarts and launches; absent for none. */
  turns?: number;
  /** The tokens its turns took, kept as they are; absent for none. */
  tokens?: number;
  /** How often MoonVane woke it, for a coordinator; absent for never. */
  wakes?: number;
  /** What a coordinator and your review's drafts know it by, kept across launches as `id` isn't; `Sessions` gives each one. */
  link?: string;
  /** What a coordinator decided without you since you last looked at its conversation; absent for nothing. */
  decided?: QuietCount;
  /**
   * The branch in its folder, on a session in a worktree MoonVane made or in a folder that others work in too, and while
   * one is rebased, or the one a queued one gets; absent until it is read, and on a detached HEAD.
   */
  branch?: Branch;
  /** Another branch came to the folder it shares, and Claude has had no turn since. */
  switched?: Switched;
  /** Its branch has a pull request that is open in Azure DevOps, on a session a coordinator started. */
  pullOpen?: true;
  /** What it is told first, while it is queued. */
  brief?: string;
};

/** How a session's process starts: going on with `resume`, or from a copy of `from`, in `mode` (null: the default). */
export type SessionStart = {
  resume: string | null;
  mode: PermissionMode | null;
  /** The model it starts on (a Claude Code alias); null is the user's own. */
  model: string | null;
  from: string | null;
  /** Read tools only, and none of the folder's settings. */
  readOnly: boolean;
  /** A coordinator's tools only, and none of the folder's settings (decision 0071). */
  coordinator: boolean;
  /** A coordinator started it and may write to it. */
  startedByCoordinator: boolean;
  /** Tool specs to disallow via `--disallow-tool` when the user opted in. */
  disallowedTools?: string[];
};

/** The part of a session host process `Sessions` uses (a `SessionPool` handle or a test fake). */
export type SessionProcess = {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  postMessage(msg: MainMsg, transfer?: unknown[]): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

/** Where Claude may work and what it already read, as the Azure DevOps feature knows it. */
export type ReadRules = {
  /** Whether a folder holds a teammate's branch, where only a read-only session may start. */
  isTeammates(cwd: string): boolean;
  /** Whether Settings lets Claude read code in the pull request's repository. */
  mayRead(pull: ReviewPull): boolean;
  /** Claude's first read of the pull request, as a review's first message; null until the sync has made it. */
  reviewContext(pull: ReviewPull): string | null;
  /** Where the pull request's branch is, as of the last sync; null while the inbox doesn't say. */
  branchOf(pull: ReviewPull): { head: string; syncedAt: string } | null;
  /** What to tell a conversation that knows the branch at `since`, with the worktree moved; null for nothing yet. */
  branchNews(pull: ReviewPull, since: string | null): Promise<BranchNews | null>;
};

export type SessionEvents = {
  /** Its process was forked: main clears lingering cards and follows its log here, before the first message. */
  forked(id: string, child: SessionProcess): void;
  /** A valid message from the session's active host, parsed once at the seam. */
  message?(id: string, msg: HostMsg): void;
  /** A payload from the session's active host that didn't parse as a `HostMsg`. */
  badMessage?(id: string, data: unknown): void;
  /** The session's active host process exited (stopped, archived, restarted, timed out or died). `unexpected` is true when it died without MoonVane stopping it. */
  exited?(id: string, unexpected: boolean): void;
  /** The list after every change of any session, also when one learns its Claude Code session (see `open`). */
  changed(list: SessionInfo[]): void;
  /** What the worktree `cwd` is in is of, when MoonVane made it; null for any other folder. */
  worktreeOf?(cwd: string): WorktreeOf | null;
  /** Whether no session can work in `cwd` any more. */
  isGone?(cwd: string): boolean;
  /** What is left of the worktree of a session whose folder is gone; null when it can't be made again. */
  lostFrom?(info: SessionInfo): Promise<LostTree | null>;
  /** What a session gets to know right before its brief; null for nothing. */
  beforeBrief?(id: string): string | null;
  /** A push to a session's pull request couldn't be fetched; the next sync tries again. */
  pushFailed?(info: SessionInfo, err: unknown): void;
  /** A running session's process ended without being asked to. One that ends while starting fails `start` instead. */
  died(info: SessionInfo): void;
};

/**
 * `resume`: the Claude Code session its process last ran, which a restart resumes; null until it has one. `mode`: the
 * permission mode it was started in, kept for restarts; null is the user's default.
 */
type Entry = {
  info: SessionInfo & { link: string };
  child: SessionProcess | null;
  stopping: boolean;
  resume: string | null;
  /** History's Continue in a new session: the Claude Code session it starts from, until it has its own. */
  from: string | null;
  mode: PermissionMode | null;
  /** The model it starts on, until it has a Claude Code session of its own; null is the user's own. */
  model: string | null;
  /** A review's process was given the first read; it is saved once Claude Code gives the session an id. */
  told: boolean;
  /** The commit of its pull request's branch the conversation knows; null until it knows one. */
  head: string | null;
  /** The branch's news on its way: being read (null), or sent and not yet with Claude Code. */
  telling: { news: BranchNews | null } | null;
  /** The sync whose branch was last asked about, so a failure waits for the next one. */
  asked: string | null;
  /** The sync that was last asked how its pull request ended. */
  endAsked: string | null;
  /** Between a turn's start and its end; a `! <cmd>` is one too. */
  turning: boolean;
  /** Claude has something to do: from its work's start to the turn's end, without a `! <cmd>`. */
  busy: boolean;
  /** Its last start: resolves once it was ready, rejects with why it wasn't. */
  ready: Promise<void>;
  /** Claude said the work is finished, and MoonVane's checks haven't agreed yet. */
  claimed: boolean;
  /** The folders were read since its last turn: by then main has also heard what that turn asks. */
  settled: boolean;
  again: Again;
  /** The commit whose failure was said, so it is said once. */
  failed: string | null;
  /** The first message a coordinator gave it, until Claude Code keeps the conversation it is in; null for none. */
  brief: string | null;
  /** The first message main sends it as yours, kept as long as `brief` is; null for none. */
  firstMessage: string | null;
  /** When you last looked at a coordinator's conversation; null before that, and for any other session. */
  lookedAt: number | null;
  /** What it asked in its chat last, until that is answered. A new process reads another time for it from the history. */
  lastAsked: ChatQuestion | null;
  /** The question its coordinator passed on, kept apart from `info.asked`: that comes again only once the session runs. */
  passedOn: PassedOn | null;
  /** The checkout its worktree was made from, where MoonVane made one: kept, since a worktree that is gone doesn't tell. */
  checkout: string | undefined;
  /** Its folder was gone since Claude last ran in it, so Claude is to hear that what wasn't committed is lost. */
  lostFiles: boolean;
  /** The branch its conversation knows its folder on (null: none), while others work there; undefined until one is read. */
  knows: string | null | undefined;
};

/** A session's `activeAt`: none while none is known. */
const activeSince = (activeAt: number | null) => (activeAt === null ? {} : { activeAt });

/** A session's `title` field: none for a blank name, which leaves the folder's. */
function titled(title: string | null): { title?: string } {
  const t = title?.trim();
  return t ? { title: t } : {};
}

/** A session's `done` field: none while it isn't. */
function marked(done: boolean): { done?: true } {
  return done ? { done } : {};
}

/** The done mark a session comes back with. When the user made one from before MoonVane kept that, it is as of now. */
function marksOf({ done, doneAt, doneByClaude }: OpenSession): Pick<SessionInfo, "done" | "doneAt" | "doneByClaude"> {
  if (!done) return {};
  return doneByClaude === null ? { done, doneAt: doneAt ?? Date.now() } : { done, doneByClaude };
}

/** The done mark to save: a message on its way to Claude that took it off goes when MoonVane ends. */
function savedMarks({ info, again }: Entry): Pick<OpenSession, "done" | "doneAt" | "doneByClaude" | "wasDone"> {
  const { done, doneAt = null, doneByClaude = null } = again.opening?.mark ?? info;
  return { done: done === true, doneAt, doneByClaude, wasDone: again.wasDone };
}

/** A session's info without its done mark, and what goes with that. */
function notDone(from: Entry["info"]): Entry["info"] {
  const { done: _, doneAt: _at, doneByClaude: _by, doneAgain: _again, unheard: _lost, checked: _how, ...info } = from;
  return info;
}

/** The state a session is listed in, and what a queued one waits with. */
function atFirst(queued: string | null, brief: string | null): Pick<SessionInfo, "state" | "branch" | "brief"> {
  if (queued === null || brief === null) return { state: "starting" };
  return { state: "queued", branch: { name: queued, pushed: false }, brief };
}

/** The folders a coordinator has beside its own, and which of them a session one started is for. */
const worksIn = (folders: string[], startedIn: string | null): Pick<SessionInfo, "folders" | "startedIn"> => ({
  ...(folders.length > 0 ? { folders } : {}),
  ...(startedIn !== null ? { startedIn } : {}),
});

/** What a session has run, as it is kept. */
const ranOf = ({ begunAt, turns = 0, tokens = 0, wakes = 0 }: SessionInfo) => ({
  begunAt: begunAt ?? null,
  turns,
  tokens,
  wakes,
});

/** A session whose process has ended, since when it stopped if Claude Code had ended before it. */
/** The error of a session whose process ended with `stderr`, unless it was stopped on purpose. */
const whyEnded = ({ stopping, info }: Entry, stderr: string, code: number): { error?: string } =>
  stopping || info.folderGone ? {} : { error: stderr.trim() || `The session ended unexpectedly (exit code ${code})` };

/** Why a session stopped or couldn't start, when `folderGone` says the rest. */
const FOLDER_GONE = "The session's folder is gone.";

/** What Claude is told once it works again after that: its conversation still says that it made those edits. */
const FOLDER_BACK =
  "Your working folder was removed while you were stopped, and is there again now. Changes you hadn't committed are most likely lost, so check with git what is there before you go on.";

/** What Claude is told when another branch comes to the folder it works in. */
function switchedText({ from, to, by }: Switched): string {
  const who = by === null ? "" : ` by "${by}", another session that works in the same folder`;
  const lands = to === null ? "Commits you make now land on no branch." : `Commits you make now land on ${to}.`;
  return `Your working folder was switched from ${from ?? "a detached HEAD"} to ${to ?? "a detached HEAD"}${who}. ${lands} Ask the user before you commit or switch it back.`;
}

/** How long a folder has to be gone before its session is stopped: git takes one away for a moment as it switches branches. */
export const GONE_MS = 2_000;

function ended(info: Entry["info"]): Entry["info"] {
  return { ...info, state: "stopped", stoppedAt: info.stoppedAt ?? Date.now() };
}

/** `OpenSession`'s `cut` of a session, should MoonVane end now. */
function cutNow({ busy, again, info }: Entry): boolean | CutBy {
  if (info.state !== "running" || info.stoppedAt !== undefined) return info.cut ?? false;
  return busy || helped({ again, info }) || (info.cut ?? false);
}

/** Whether something runs beside its turns. A coordinator hears of its sessions' turns, and not of that. */
const helped = ({ again, info }: Pick<Entry, "again" | "info">) =>
  again.background && info.startedBy === undefined && info.coordinator === undefined;

/** `OpenSession`'s `cutBeside` of a session, should MoonVane end now. */
const besideNow = (e: Entry) => !e.busy && (cutNow(e) === true || e.info.cutBeside === true);

const notCut = ({ cut: _, cutBeside: __, ...info }: Entry["info"]): Entry["info"] => info;

/** What a session starts with unless its caller says otherwise. */
const FRESH: Omit<OpenSession, "cwd"> = {
  resume: null,
  mode: null,
  model: null,
  title: null,
  handoff: null,
  done: false,
  doneAt: null,
  doneByClaude: null,
  wasDone: false,
  readOnly: false,
  pull: null,
  own: null,
  head: null,
  push: null,
  item: null,
  coordinator: null,
  folders: [],
  startedBy: null,
  startedIn: null,
  brief: null,
  firstMessage: null,
  activeAt: null,
  begunAt: null,
  queued: null,
  turns: 0,
  tokens: 0,
  wakes: 0,
  link: null,
  lookedAt: null,
  passedOn: null,
  cut: false,
  cutBeside: false,
};

/** The branch a queued session is to start on; null for one that isn't queued. */
const queuedOn = ({ state, branch }: SessionInfo): string | null => (state === "queued" && branch?.name) || null;

/**
 * Whether a session can have work of its own in its folder: neither a read-only one nor a coordinator changes a file, and
 * a queued one has no folder yet, and another's can be gone.
 */
export const hasWork = (s: SessionInfo): boolean =>
  !s.readOnly && !s.coordinator && s.state !== "queued" && s.folderGone === undefined;

/** Whether a session's row names its branch: a coordinator started it, or it is in a worktree MoonVane made. */
export const namesBranch = (s: SessionInfo): boolean => s.startedBy !== undefined || s.worktreeOf !== undefined;

/**
 * Whether nothing in a session's folder holds its done mark back. The push of a session a coordinator started is the
 * user's, once all of that one's sessions are done, so commits that wait for it don't (decision 0084). `theirs` are the
 * folders such sessions started in, where another can go on with the work.
 */
const isPutAway = (s: SessionInfo, theirs: ReadonlySet<string>): boolean =>
  isCommitted(s) && (theirs.has(s.cwd) || !s.workLeft?.commits);

type PullId = Pick<ReviewPull, "organization" | "repositoryId" | "id">;
const samePull = (a: PullId | undefined, b: PullId) =>
  a?.organization === b.organization && a.repositoryId === b.repositoryId && a.id === b.id;

/** Whether a session may only read: it did before, or it goes on from one core marked. */
function isReadOnly(start: { readOnly?: boolean; resume: string | null }, from: string | null): boolean {
  return start.readOnly === true || [start.resume, from].some((id) => id !== null && isMarkedReadOnly(id));
}

/** Why a session's start failed: it was stopped (archived) on purpose, or its process ended with `stderr`. */
function notReady(id: string, stopped: boolean, stderr: string, code: number): Error {
  if (stopped) return new Error(`Session ${id} was stopped before it was ready`);
  return new Error(stderr.trim() || `session host exited (${code}) before it was ready`);
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Characters of a process's stderr kept to explain why it stopped. */
const ERROR_TAIL = 2000;

/** How long a session's process has to say it is ready before it is stopped and its start fails. */
export const READY_MS = 60_000;

export class Sessions {
  private entries = new Map<string, Entry>();
  private nextId = 1;
  private batching = false;

  constructor(
    /** Forks a session's process in `cwd`; with `resume`, that Claude Code session goes on in place. */
    private fork: (cwd: string, start: SessionStart, id: string) => SessionProcess,
    private events: SessionEvents,
    private rules: ReadRules,
  ) {}

  list(): SessionInfo[] {
    const named = new Map<string, number>();
    return [...this.entries.values()].map((e) => {
      const name = givenName(e.info);
      const sameName = (named.get(name) ?? 0) + 1;
      named.set(name, sameName);
      return {
        ...e.info,
        ...(this.isHeldByFolder(e) && { finished: true }),
        ...(sameName > 1 && { sameName }),
      };
    });
  }

  private isHeldByFolder({ claimed, again, settled, turning, info }: Entry): boolean {
    if (again.opening !== null || again.background || turning || !settled || info.done || info.asked) return false;
    return (claimed || isFinished(again)) && info.state === "running" && (info.workLeft?.files ?? 0) > 0;
  }

  /** Sends a control message to a running session's host; false when the session is absent or not running. */
  send(id: string, msg: Exclude<MainMsg, { type: "tab" }>): boolean {
    const entry = this.entries.get(id);
    if (entry?.info.state !== "running" || !entry.child) return false;
    entry.child.postMessage(msg);
    return true;
  }

  /**
   * Has Claude take a turn in a running session on what `by` wrote, after the one that runs; false when it isn't running.
   * The session says that Claude got it with `as`, and by that it can be taken back.
   */
  say(id: string, text: string, by: SaidBy, as?: string): boolean {
    return this.send(id, { type: "say", text, by, ...(as === undefined ? {} : { id: as }) });
  }

  /** Hands a window tab port to a running session's host; false when the session is absent or not running. */
  connectTab(id: string, port: unknown): boolean {
    const entry = this.entries.get(id);
    if (entry?.info.state !== "running" || !entry.child) return false;
    entry.child.postMessage({ type: "tab" }, [port]);
    return true;
  }

  /**
   * Starts a session in `cwd`, in `mode` and on `model` or the user's own (null), going on with the Claude Code
   * session `resume` when given, and linked to the `handoff` or work `item` it started from; with `coordinator`, as the
   * repository's coordinator. Resolves with its id once it is ready, rejects if its process ends first or isn't ready
   * within `READY_MS`, which stops it.
   */
  start(
    cwd: string,
    mode: PermissionMode | null,
    resume: string | null = null,
    title: string | null = null,
    model: string | null = null,
    handoff: HandoffLink | null = null,
    item: SessionItem | null = null,
    coordinator: StartsWith | null = null,
  ): Promise<string> {
    return this.begin({ ...FRESH, cwd, mode, resume, title, model, handoff, item, coordinator }, null);
  }

  /**
   * Starts a session named `title` in `cwd` and sends it `firstMessage` as yours as soon as it runs: also when that is
   * only after a Restart or the next launch. Resolves and rejects as `start` does.
   */
  startWith(cwd: string, title: string, firstMessage: string): Promise<string> {
    return this.begin({ ...FRESH, cwd, title, firstMessage }, null);
  }

  /**
   * Starts a session named `title` in `cwd` for coordinator `by`, in the mode and on the model kept with it, and says
   * `brief` to it as soon as it runs: also when that is only after a Restart or the next launch. `folder` is the
   * coordinator's folder it is for, when that isn't the one it runs in.
   */
  async startFor(by: string, cwd: string, title: string, brief: string, folder?: string): Promise<string> {
    return this.begin({ ...this.startOf(by, title, brief, folder), cwd }, null, by);
  }

  /** What a session of coordinator `by` for its `folder` starts with. */
  private startOf(by: string, title: string, brief: string, folder?: string): OpenSession {
    const { cwd, coordinator } = this.entry(by).info;
    if (!coordinator) throw new Error(`Session ${by} is not a coordinator`);
    const startedIn = folder === undefined || folder === cwd ? null : folder;
    return { ...FRESH, cwd: folder ?? cwd, title, ...coordinator, startedIn, brief, begunAt: Date.now() };
  }

  /** Coordinator `id` works in `folder` too from now on. Whether it may is `Coordinators.addFolder`'s to say. */
  addFolder(id: string, folder: string): void {
    const entry = this.entry(id);
    entry.info = { ...entry.info, folders: [...(entry.info.folders ?? []), folder] };
    this.changed();
  }

  /** The sessions coordinator `id` starts from now on, those in its queue too, start with `coordinator`; the others keep theirs. */
  setStartsWith(id: string, coordinator: StartsWith): void {
    const entry = this.entry(id);
    entry.info = { ...entry.info, coordinator };
    for (const e of this.entries.values())
      if (e.info.startedBy === id && e.info.state === "queued") Object.assign(e, coordinator);
    this.changed();
  }

  /** Lists a session as `startFor` starts one, which waits for `startQueued`, also across launches. Gives its id. */
  queue(by: string, branch: string, title: string, brief: string, folder?: string): string {
    const { id } = this.register({ ...this.startOf(by, title, brief, folder), queued: branch }, null, by).info;
    this.changed();
    return id;
  }

  /** Starts queued session `id` in its worktree `cwd`, now that it has one. Rejects as `start` does. */
  async startQueued(id: string, cwd: string): Promise<void> {
    const entry = this.entry(id);
    const { brief: _, ...info } = entry.info;
    entry.info = { ...info, cwd, state: "starting", begunAt: Date.now() };
    await this.spawn(entry);
  }

  /** Queued session `id` couldn't start: it keeps its place in the list, and Restart puts it back in the queue. */
  noteCantStart(id: string, error: string): void {
    const entry = this.entry(id);
    entry.info = { ...entry.info, error };
    this.changed();
  }

  /** The listed session that reviews `pull`, unless it stopped; null without one. */
  reviewOf(pull: PullId): string | null {
    const open = [...this.entries.values()].find((e) => samePull(e.info.pull, pull));
    return open && open.info.state !== "stopped" ? open.info.id : null;
  }

  /**
   * Start review: the session reviewing `pull`, or a new read-only one in `cwd`, listed at once and started when
   * `checkout` has put the pull request's branch there. A stopped one starts again the same way. `ready` resolves once
   * it runs, and rejects with why it doesn't. A new one goes on with the Claude Code session `resume`, a past review of
   * the same pull request that History reopens.
   */
  review(
    cwd: string,
    pull: ReviewPull,
    checkout: () => Promise<unknown>,
    resume: string | null = null,
  ): { id: string; ready: Promise<void> } {
    const open = [...this.entries.values()].find((e) => samePull(e.info.pull, pull));
    return this.bringUp(open, { ...FRESH, cwd, resume, readOnly: true, pull }, checkout);
  }

  /**
   * Opening your own pull request: the session that works on `pull`, or a new one in `cwd`, an ordinary one that can
   * edit. One already in that folder, such as one History reopened, becomes the pull request's. It starts, and starts
   * again, as `review` says.
   */
  own(cwd: string, pull: ReviewPull, checkout: () => Promise<unknown>): { id: string; ready: Promise<void> } {
    const all = [...this.entries.values()];
    // Of several there, one that runs: a stopped one started beside it would edit the same files.
    // Nor a coordinator, which can't edit them at all.
    const here = all.filter((e) => e.info.cwd === cwd && !e.info.coordinator && e.info.state !== "queued");
    const running = here.findLast((e) => e.child || e.info.state !== "stopped");
    const open = all.find((e) => samePull(e.info.own, pull)) ?? running ?? here.at(-1);
    if (open && !open.info.own) {
      open.info = { ...open.info, own: pull };
      this.changed();
    }
    return this.bringUp(open, { ...FRESH, cwd, own: pull }, checkout);
  }

  /** The pull request session `open`, or a new one as `start` says, running once `checkout` has put its branch there. */
  private bringUp(
    open: Entry | undefined,
    start: OpenSession,
    checkout: () => Promise<unknown>,
  ): { id: string; ready: Promise<void> } {
    // One that was stopped but hasn't exited yet still holds its conversation.
    if (open && (open.child || open.info.state !== "stopped")) {
      // Stopped while its branch was checked out: it starts after all.
      if (!open.child) open.stopping = false;
      return { id: open.info.id, ready: Promise.resolve() };
    }
    const { cwd, resume } = start;
    const entry = open ?? this.register({ ...start, activeAt: Date.now() }, null);
    const { exitCode: _code, error: _error, stoppedAt: _at, gone: _gone, ...info } = entry.info;
    // The profile moved since: Claude Code keeps a conversation by its folder, so a new one starts there.
    if (info.cwd !== cwd) entry.resume = null;
    entry.resume ??= resume;
    entry.info = { ...info, cwd, state: "starting", startedAt: Date.now() };
    entry.stopping = false;
    this.changed();
    return { id: info.id, ready: this.spawnAfter(entry, checkout) };
  }

  private async spawnAfter(entry: Entry, checkout: () => Promise<unknown>): Promise<void> {
    try {
      await checkout();
      if (entry.stopping) throw notReady(entry.info.id, true, "", 0);
    } catch (err) {
      entry.info = { ...ended(entry.info), ...(entry.stopping ? {} : { error: errorOf(err) }) };
      this.changed();
      throw err;
    }
    await this.spawn(entry);
  }

  /**
   * Starts again the sessions `open` listed when MoonVane last ran, without waiting for them: registers and spawns
   * every entry before emitting one `changed` event, answering at once with each one's id and folder and `ready`,
   * which resolves once it is ready and rejects as `start` does. A queued one is only listed, and is ready as it is.
   */
  bringBack(saved: OpenSession[], closed: CutBy = "crash"): { id: string; cwd: string; ready: Promise<string> }[] {
    if (saved.length === 0) return [];
    const batch = saved.map((s) => this.register({ ...s, cut: s.cut === true ? closed : s.cut }, null));
    for (const [i, { startedBy }] of saved.entries()) {
      const [entry, by] = [batch[i], startedBy === null ? undefined : batch[startedBy]];
      if (entry && by) entry.info = { ...entry.info, startedBy: by.info.id };
    }
    this.batching = true;
    try {
      return batch.map((entry) => ({
        id: entry.info.id,
        cwd: entry.info.cwd,
        ready: (entry.info.state === "queued" ? entry.ready : this.spawn(entry)).then(() => entry.info.id),
      }));
    } finally {
      this.batching = false;
      this.changed();
    }
  }

  /**
   * History's Continue in a new session: a new session in `cwd` that starts with a copy of the Claude Code session
   * `from`'s conversation and goes on as a session of its own, leaving `from` as it was.
   */
  continueFrom(cwd: string, from: string): Promise<string> {
    return this.begin({ ...FRESH, cwd }, from);
  }

  /** Lists a session; `startedBy` is the coordinator that started it, since the place in `start` is a saved list's. */
  private register(start: OpenSession, from: string | null, startedBy: string | null = null): Entry {
    const {
      cwd,
      resume,
      mode,
      model,
      title,
      handoff,
      wasDone,
      readOnly,
      pull,
      own,
      head,
      push,
      item,
      coordinator,
      folders,
      startedIn,
      brief,
      firstMessage,
      activeAt,
      begunAt,
      queued,
      turns,
      tokens,
      wakes,
      link,
      lookedAt,
      passedOn,
      cut,
      cutBeside,
      checkout,
    } = start;
    const id = String(this.nextId++);
    const entry: Entry = {
      info: {
        id,
        cwd,
        startedAt: 0,
        ...activeSince(activeAt),
        ...titled(title),
        ...(handoff ? { handoff } : {}),
        ...marksOf(start),
        ...(readOnly ? { readOnly } : {}),
        ...(pull ? { pull } : {}),
        ...(own ? { own } : {}),
        ...(push ? { push } : {}),
        ...(item ? { item } : {}),
        ...(coordinator ? { coordinator } : {}),
        ...worksIn(folders, startedIn),
        ...(startedBy !== null ? { startedBy } : {}),
        ...(begunAt !== null ? { begunAt } : {}),
        ...(turns > 0 ? { turns } : {}),
        ...(tokens > 0 ? { tokens } : {}),
        ...(wakes > 0 ? { wakes } : {}),
        ...(typeof cut === "string" ? { cut, ...(cutBeside && { cutBeside }) } : {}),
        link: link ?? randomBytes(4).toString("hex"),
        ...atFirst(queued, brief),
      },
      child: null,
      stopping: false,
      resume,
      from,
      mode,
      model,
      told: false,
      head,
      telling: null,
      asked: null,
      endAsked: null,
      turning: false,
      busy: false,
      checkout,
      lostFiles: false,
      knows: undefined,
      ready: Promise.resolve(),
      claimed: false,
      settled: false,
      again: notAgain(wasDone),
      failed: null,
      brief,
      firstMessage,
      lookedAt,
      lastAsked: null,
      passedOn,
    };
    this.entries.set(id, entry);
    return entry;
  }

  private async begin(start: OpenSession, from: string | null, startedBy: string | null = null): Promise<string> {
    // Refused before it is listed: a row for it would only fail again, at each launch too.
    this.refuse(start.cwd, isReadOnly(start, from));
    const entry = this.register({ ...start, activeAt: Date.now() }, from, startedBy);
    await this.spawn(entry);
    return entry.info.id;
  }

  /** Throws when a session in `cwd` could write to a teammate's pull request. */
  private refuse(cwd: string, readOnly: boolean): void {
    if (readOnly || !this.rules.isTeammates(cwd)) return;
    throw new Error(`${cwd} holds a teammate's pull request, so only a review that can't write starts there.`);
  }

  /**
   * Gives each running review that has no conversation yet the first read the sync made, so Claude needn't read the
   * pull request again. Called again as the inbox changes, for a read that came after its review started.
   */
  tellFirstReads(): void {
    for (const entry of this.entries.values()) {
      const { pull, id } = entry.info;
      if (!pull || entry.resume !== null || entry.told) continue;
      const text = this.rules.reviewContext(pull);
      if (text !== null) entry.told = this.send(id, { type: "context", id: "first-read", text });
    }
  }

  /**
   * Tells each running review where its pull request's branch has moved to: a push then waits for you to open the
   * session. Called as the inbox changes, and asks once per sync.
   */
  tellPushes(): void {
    for (const entry of this.entries.values()) {
      const { pull, state } = entry.info;
      if (!pull || state !== "running" || entry.telling) continue;
      const branch = this.rules.branchOf(pull);
      if (!branch || branch.head === entry.head || branch.syncedAt === entry.asked) continue;
      entry.asked = branch.syncedAt;
      void this.tellPush(entry, pull, branch.head);
    }
  }

  private async tellPush(entry: Entry, pull: ReviewPull, to: string): Promise<void> {
    // A conversation that hasn't begun has nothing to compare with: its first message reads the branch as it is.
    const begun = entry.resume !== null || entry.told;
    const since = begun ? entry.head : null;
    const telling: NonNullable<Entry["telling"]> = { news: null };
    entry.telling = telling;
    if (since !== null) {
      entry.info = { ...entry.info, readingPush: true };
      this.changed();
    }
    const found = await this.rules.branchNews(pull, since).then(
      (news) => ({ news, error: null }),
      (error: unknown) => ({ news: null, error: { error } }),
    );
    // Started again meanwhile: its new process asks for itself.
    if (entry.telling !== telling) return;
    const { readingPush: _, ...info } = entry.info;
    entry.info = info;
    entry.telling = null;
    if (found.error && entry.failed !== to) {
      entry.failed = to;
      this.events.pushFailed?.({ ...entry.info }, found.error.error);
    }
    const { news } = found;
    if (news && !begun) entry.head = news.head;
    else if (news && this.send(info.id, { type: "context", id: news.head, text: news.text })) entry.telling = { news };
    this.changed();
  }

  /** Claude Code has the news it was sent, so the conversation knows the branch from here on. */
  private onTold(entry: Entry, id: string): void {
    const news = entry.telling?.news;
    if (news?.head !== id) return;
    entry.telling = null;
    entry.head = news.head;
    if (news.push && !entry.info.ended) {
      const { done: _, checked: _how, ...info } = entry.info;
      entry.info = { ...info, push: news.push };
    }
    this.changed();
    // Another may have come while Claude read this one.
    this.tellPushes();
  }

  /** You look at the session, so its push no longer waits for you. The window can tell of one that was just archived. */
  seePush(id: string): void {
    const entry = this.entries.get(id);
    if (!entry?.info.push) return;
    const { push: _, ...info } = entry.info;
    entry.info = info;
    this.changed();
  }

  /** Stops the pull requests' sessions Settings no longer lets Claude read, as when code reading was turned off. */
  stopUnreadable(): void {
    for (const { info } of this.entries.values()) {
      const pull = info.pull ?? info.own;
      if (info.state !== "stopped" && pull && !this.rules.mayRead(pull)) void this.stop(info.id);
    }
  }

  /** The sessions a launch would bring back: starting, running, or stopped unexpectedly (crashed). */
  open(): OpenSession[] {
    const opened = this.opened();
    const placeOf = (id: string | undefined) => {
      const place = opened.findIndex((e) => e.info.id === id);
      return place < 0 ? null : place;
    };
    return opened.map((e) => ({
      cwd: e.info.cwd,
      resume: e.resume,
      mode: e.mode,
      model: e.model,
      title: e.info.title ?? null,
      handoff: e.info.handoff ?? null,
      ...savedMarks(e),
      readOnly: e.info.readOnly === true,
      pull: e.info.pull ?? null,
      own: e.info.own ?? null,
      head: e.head,
      push: e.info.push ?? null,
      item: e.info.item ?? null,
      coordinator: e.info.coordinator ?? null,
      folders: e.info.folders ?? [],
      startedBy: placeOf(e.info.startedBy),
      startedIn: e.info.startedIn ?? null,
      brief: e.brief,
      firstMessage: e.firstMessage,
      activeAt: e.info.activeAt ?? null,
      ...ranOf(e.info),
      queued: queuedOn(e.info),
      link: e.info.link,
      lookedAt: e.lookedAt,
      passedOn: e.passedOn,
      cut: cutNow(e),
      cutBeside: besideNow(e),
      ...(e.checkout !== undefined && { checkout: e.checkout }),
    }));
  }

  /** Whether MoonVane closed in the middle of a turn of session `id`, and Claude has had none since. */
  wasCut(id: string): boolean {
    return this.entries.get(id)?.info.cut !== undefined;
  }

  /** The ids of the sessions `open` lists, in its order, so the saved workspaces can name them by place. */
  openIds(): string[] {
    return this.opened().map((e) => e.info.id);
  }

  /**
   * The entries a launch would bring back, in the list's order: `open` and `openIds` both read them.
   * Crashed sessions (`!stopping`) stay open so an unexpected pool exit does not wipe `open-sessions.json`. A queued one
   * goes with its coordinator, since nothing else would start it.
   */
  private opened(): Entry[] {
    const stays = (e: Entry | undefined) => e !== undefined && (e.info.state !== "stopped" || !e.stopping);
    return [...this.entries.values()].filter(
      (e) => stays(e) && (e.info.state !== "queued" || stays(this.entries.get(e.info.startedBy ?? ""))),
    );
  }

  /** The Claude Code session a session goes on with; null until its first turn has made one. */
  claudeSession(id: string): string | null {
    return this.entry(id).resume;
  }

  /**
   * What a coordinator's tools, facts and links name session `id` by. Ids start again at 1 each launch, and what a
   * coordinator wrote stays in its conversation, so an old link holding an id could open another session.
   */
  linkOf(id: string): string {
    return this.entry(id).info.link;
  }

  /** The checkout that MoonVane made the worktree of session `id` from; undefined in any other folder. */
  checkoutOf(id: string): string | undefined {
    return this.entries.get(id)?.checkout;
  }

  /** Whether Claude works in a session now: a turn of its runs. */
  working(id: string): boolean {
    return this.entry(id).turning;
  }

  /** Whether a session is at work in a folder that another works in too. */
  workSideBySide(): boolean {
    const working = [...this.entries.values()].filter((e) => hasWork(e.info));
    if (!working.some((e) => e.turning)) return false;
    // In one checkout, though maybe not in one folder of it.
    const top = working.map((e) => ({ turning: e.turning, at: onDisk(checkoutOf(e.info.cwd)) }));
    return top.some((one) => one.turning && top.filter((e) => e.at === one.at).length > 1);
  }

  /** Whether something works in a folder now: a turn of a session there, or what one started and still runs beside it. */
  worksIn(cwd: string): boolean {
    return [...this.entries.values()].some(
      (e) => e.info.cwd === cwd && e.child !== null && (e.turning || e.again.background),
    );
  }

  /** Names a session; a blank name gives it back its folder's. */
  rename(id: string, title: string): void {
    const entry = this.entry(id);
    const { title: _old, ...info } = entry.info;
    entry.info = { ...info, ...titled(title) };
    this.changed();
  }

  /** Mark done (⌘D) and Mark not done: whether the session's work is finished. It keeps running either way. */
  markDone(id: string, done: boolean): void {
    const entry = this.entry(id);
    if (entry.info.state === "queued") throw new Error("It hasn't started. Archive it to take it out of the queue.");
    const { push: _seen, ...info } = notDone(entry.info);
    entry.claimed = false;
    entry.again = { ...notAgain(), background: entry.again.background };
    entry.info = { ...info, ...marked(done), ...(done ? { doneAt: Date.now() } : {}) };
    this.changed();
  }

  /** When session `id` was marked done, while what opened it since still waits for Claude; undefined when none does. */
  openedFrom(id: string): number | undefined {
    const mark = this.entry(id).again.opening?.mark;
    return mark?.doneAt ?? mark?.doneByClaude;
  }

  /** A session marked done was sent `message` under the user's word, so it is open until it did that (CT7). */
  openAgain(id: string, message: string): void {
    const entry = this.entry(id);
    const { done, doneAt, doneByClaude } = entry.info;
    const { opening } = entry.again;
    if (opening) entry.again = { ...entry.again, opening: { ...opening, messages: [...opening.messages, message] } };
    if (!done) return;
    const mark = { done, ...(doneAt === undefined ? {} : { doneAt }), ...(doneByClaude ? { doneByClaude } : {}) };
    entry.again = { ...entry.again, opening: { messages: [message], mark } };
    entry.info = notDone(entry.info);
    this.changed();
  }

  /** Puts back the done mark that messages took off which Claude never gets: `unheard` went with its process. */
  private closeAgain(entry: Entry, unheard: readonly string[] = []): void {
    const { opening } = entry.again;
    if (!opening) return;
    entry.again = { ...entry.again, opening: null };
    entry.info = { ...entry.info, ...opening.mark, ...(unheard.length > 0 ? { unheard } : {}) };
    this.changed();
  }

  /** Message `id` was withdrawn. The mark comes back once no other message is on its way. */
  private onWithdrawn(entry: Entry, id: string): void {
    const { opening } = entry.again;
    if (!opening?.messages.includes(id)) return;
    const messages = opening.messages.filter((m) => m !== id);
    if (messages.length === 0) this.closeAgain(entry);
    else entry.again = { ...entry.again, opening: { ...opening, messages } };
  }

  /** A session was told that a message no longer stands and to wait for the user, so it isn't done again by itself. */
  waitsForWord(id: string): void {
    const entry = this.entry(id);
    entry.again = { ...entry.again, wasDone: false };
    this.changed();
  }

  /**
   * Notes on each pull request's session how the pull request ended, as `endOf` says, once per sync (`syncedAt`), and
   * what your own never pushed (`unpushed`). The window then archives a review, unless something in it never went out.
   */
  noteEnds(
    syncedAt: string,
    endOf: (pull: ReviewPull) => Promise<PullEnd | "unsure" | null>,
    unpushed: (pull: ReviewPull) => Promise<Unpushed | null>,
  ): void {
    for (const entry of this.entries.values()) {
      const { pull, own, id } = entry.info;
      const about = pull ?? own;
      if (!about || entry.endAsked === syncedAt) continue;
      entry.endAsked = syncedAt;
      const asked = async () => {
        const end = await endOf(about);
        if (!own || end === "unsure" || end === null) return { end };
        // Your own can't stop asking you: Azure DevOps has it open, and the inbox will too.
        return end === "left" ? { end: null } : { end, unpushed: await unpushed(own) };
      };
      void asked().then(({ end, ...left }) => {
        const { ended, unpushed: before, ...info } = entry.info;
        // A later sync asked again meanwhile: its answer counts.
        if (entry.endAsked !== syncedAt || this.entries.get(id) !== entry) return;
        if (end === "unsure") return;
        if (end === (ended ?? null) && JSON.stringify(before) === JSON.stringify(left.unpushed)) return;
        // A push to it is no longer anything to look at.
        const { push: _, ...over } = info;
        entry.info = end ? { ...over, ...left, ended: end } : info;
        this.changed();
      });
    }
  }

  /**
   * Marks done each session whose work Claude said is finished, once its turn is over, nothing in it `waits` for you and
   * its folder has nothing left to commit or push (`isPutAway`). The others keep Claude's word until Claude has work
   * again. A session a coordinator started keeps it also then: it is done again once that is over in the same way, and it
   * asks nothing in its chat (CT2).
   */
  markFinished(waits: (id: string) => boolean): void {
    let changed = false;
    const theirs = new Set(this.list().flatMap((s) => (s.startedBy === undefined ? [] : [s.cwd])));
    for (const entry of this.entries.values()) {
      const held = this.isHeldByFolder(entry);
      entry.settled = !entry.turning;
      if (this.isHeldByFolder(entry) !== held) changed = true;
      const { id, state, done, asked } = entry.info;
      const again = isFinished(entry.again) && !asked;
      if (
        !(entry.claimed || again) ||
        entry.again.opening !== null ||
        entry.turning ||
        state !== "running" ||
        // Before it is stopped for that: what was in it may be lost.
        this.events.isGone?.(entry.info.cwd) ||
        !isPutAway(entry.info, theirs) ||
        waits(id)
      )
        continue;
      const { doneAgain: _, ...info } = entry.info;
      const said = entry.claimed;
      entry.claimed = false;
      entry.again = { ...entry.again, wasDone: false };
      if (done) continue;
      entry.info = { ...info, done: true, doneByClaude: Date.now(), ...(said ? {} : { doneAgain: true }) };
      changed = true;
    }
    if (changed) this.changed();
  }

  /** Claude Code ended in a session, or an error ended a coordinator's turn. An ordinary session's waits for you either way. */
  private onFailed(entry: Entry, { error, gone }: Extract<HostMsg, { type: "failed" }>): void {
    if (!gone && !entry.info.coordinator) return;
    entry.info = { ...entry.info, error, stoppedAt: Date.now(), ...(gone && { gone }) };
    this.changed();
  }

  /** A coordinator that stopped goes on: you wrote to it, or rewound it to before the turn that failed. */
  private goesOn(entry: Entry): void {
    const { stoppedAt, error: _, gone: _gone, ...going } = entry.info;
    if (stoppedAt === undefined) return;
    entry.info = going;
    this.changed();
  }

  /** Claude has work again, so what it said of the work before no longer holds. */
  private onWork(entry: Entry): void {
    if (entry.info.startedBy !== undefined && (entry.claimed || entry.info.doneByClaude !== undefined))
      entry.again = { ...entry.again, wasDone: true };
    entry.claimed = false;
    entry.busy = true;
    entry.info = notCut(entry.info);
    this.goesOn(entry);
    if (entry.info.doneByClaude !== undefined) entry.info = notDone(entry.info);
    // Also with the list as it was: main saves that Claude is in a turn, which a crash can't tell it.
    this.changed();
  }

  /** A turn or a `! <cmd>` ended. A turn's end is saved, as its start is. */
  private onIdle(entry: Entry): void {
    if (!entry.busy) return;
    entry.busy = false;
    this.changed();
  }

  /** Notes on every session in `cwd` that can write what the folder holds that isn't committed or pushed. */
  noteWorkLeft(cwd: string, left: Unpushed | null): void {
    // It reads as one with nothing left to commit.
    if (this.events.isGone?.(cwd)) return;
    let changed = false;
    for (const entry of this.entries.values()) {
      const { info } = entry;
      if (info.cwd !== cwd || !hasWork(info) || JSON.stringify(info.workLeft) === JSON.stringify(left)) continue;
      entry.info = { ...info, workLeft: left };
      changed = true;
    }
    if (changed) this.changed();
  }

  /**
   * Stops each running session whose folder is gone: nothing Claude does there works, and its process would stay in the
   * deleted folder also once that is back. A pull request's checkout is for its own start to put back.
   */
  stopGone(): void {
    const isGone = ({ info, child, stopping }: Entry) =>
      info.state === "running" && child && !stopping && !info.pull && !info.own && this.events.isGone?.(info.cwd);
    for (const entry of this.entries.values()) {
      const { child } = entry;
      if (!isGone(entry)) continue;
      setTimeout(() => {
        if (entry.child !== child || !isGone(entry)) return;
        this.noteGone(entry, false);
        entry.info = { ...entry.info, error: FOLDER_GONE };
        void this.stop(entry.info.id);
      }, GONE_MS);
    }
  }

  /** The folder of `entry` is gone. What it held is no longer known, and what can be made again of it is still to be read. */
  private noteGone(entry: Entry, atLaunch: boolean): void {
    const { workLeft: _left, sinceLooked: _since, wouldConflict: _clashes, ...info } = entry.info;
    const folderGone: FolderGone = atLaunch ? { atLaunch: true } : {};
    entry.info = { ...info, folderGone };
    entry.lostFiles = true;
    void (this.events.lostFrom?.({ ...entry.info }) ?? Promise.resolve(null)).then((found) => {
      // Started again meanwhile.
      if (entry.info.folderGone !== folderGone) return;
      const { place, commits, ...its } = found ?? {};
      const lost = place === undefined || commits === undefined ? null : { place, commits };
      entry.info = { ...entry.info, ...its, folderGone: { ...folderGone, lost } };
      this.changed();
    });
  }

  /**
   * Notes on the sessions in `cwd` which branch is checked out there, where their rows say it. `shared` where sessions
   * work side by side, with the one that switched the branch since the last note: the others are told.
   */
  noteBranch(cwd: string, branch: Branch | null, shared?: { by: Switcher | null }): void {
    if (this.events.isGone?.(cwd)) return;
    let changed = false;
    for (const entry of this.entries.values()) {
      if (entry.info.cwd !== cwd || entry.info.state === "queued") continue;
      const switched = this.noteSwitch(entry, branch, shared);
      const { branch: before, ...info } = entry.info;
      const said = namesBranch(info) || shared || branch?.rebasing ? branch : null;
      const moved = JSON.stringify(before ?? null) !== JSON.stringify(said);
      entry.info = said ? { ...info, branch: said } : info;
      changed ||= moved || switched;
    }
    if (changed) this.changed();
  }

  /** Tells a session that its folder is on another branch than it knows, or on that one again; whether its row changes. */
  private noteSwitch(entry: Entry, branch: Branch | null, shared: { by: Switcher | null } | undefined): boolean {
    const to = branch?.name ?? null;
    const from = entry.knows;
    entry.knows = shared ? to : undefined;
    // Claude begins with the branch as it is.
    if (!shared || from === undefined || from === to || entry.resume === null) return false;
    const { switched: was, ...info } = entry.info;
    // One that switched it knows, and what it was told before is over.
    if (shared.by?.id === info.id) {
      entry.info = info;
      return was !== undefined;
    }
    const known = was ? was.from : from;
    const switched = known === to ? undefined : { from: known, to, at: Date.now(), by: shared.by?.name ?? null };
    entry.info = switched ? { ...info, switched } : info;
    this.send(info.id, {
      type: "context",
      id: "branch",
      text: switched ? switchedText(switched) : `Your working folder is on ${to ?? "no branch"} again.`,
    });
    return true;
  }

  /** Notes on a session whether the pull request of its branch is open; a gone session is left be. */
  notePullOpen(id: string, open: boolean): void {
    const entry = this.entries.get(id);
    if (!entry || (entry.info.pullOpen === true) === open) return;
    const { pullOpen: _, ...info } = entry.info;
    entry.info = open ? { ...info, pullOpen: true } : info;
    this.changed();
  }

  /** Notes on a session what changed in its folder since you looked at it, or nothing; a gone session is left be. */
  noteSinceLooked(id: string, since: SinceLooked | undefined): void {
    const entry = this.entries.get(id);
    if (!entry || JSON.stringify(entry.info.sinceLooked) === JSON.stringify(since)) return;
    const { sinceLooked: _, ...info } = entry.info;
    entry.info = since ? { ...info, sinceLooked: since } : info;
    this.changed();
  }

  /** You looked at a session until `at`. Only a coordinator's is kept: what it decided since then is counted. */
  noteLookedAt(id: string, at: number): void {
    const entry = this.entries.get(id);
    if (!entry?.info.coordinator) return;
    entry.lookedAt = at;
    this.changed();
  }

  /** Its coordinator leaves what session `id` asks in its chat to you. That holds for as long as this question waits. */
  passOn(id: string, { why, rule }: Omit<PassedOn, "question">): void {
    const entry = this.entry(id);
    const { asked } = entry.info;
    if (!asked) throw new Error("The session asks nothing in its chat");
    entry.passedOn = { question: asked.question, why, rule };
    entry.info = { ...entry.info, asked: { ...asked, passedOn: entry.passedOn } };
    this.changed();
  }

  /** Counts anew what each coordinator decided, by its link, since you last looked at its conversation. */
  countDecided(decidedSince: (coordinator: string, at: number) => QuietCount | null): void {
    let changed = false;
    for (const entry of this.entries.values()) {
      const { decided: before, ...info } = entry.info;
      if (!info.coordinator) continue;
      const decided = decidedSince(info.link, entry.lookedAt ?? 0);
      if (JSON.stringify(before ?? null) === JSON.stringify(decided)) continue;
      entry.info = decided ? { ...info, decided } : info;
      changed = true;
    }
    if (changed) this.changed();
  }

  /** Notes on a session which sessions its work would conflict with, or none; a gone session is left be. */
  noteWouldConflict(id: string, clashes: WouldConflict[] | undefined): void {
    const entry = this.entries.get(id);
    if (!entry || JSON.stringify(entry.info.wouldConflict) === JSON.stringify(clashes)) return;
    const { wouldConflict: _, ...info } = entry.info;
    entry.info = clashes ? { ...info, wouldConflict: clashes } : info;
    this.changed();
  }

  /** Notes on a done session how its work was checked; a session no longer done, or gone, is left be. */
  noteChecked(id: string, checked: Checked | null): void {
    const entry = this.entries.get(id);
    if (!entry?.info.done || JSON.stringify(entry.info.checked) === JSON.stringify(checked)) return;
    entry.info = { ...entry.info, checked };
    this.changed();
  }

  /** Finish review sent the review of `pull`: its session, if it has one, is marked done until the next push. */
  reviewSent(pull: PullId): void {
    const open = [...this.entries.values()].find((e) => samePull(e.info.pull, pull));
    if (open) this.markDone(open.info.id, true);
  }

  /** Says what a session is about, as Claude Code's session for it is named now; a gone session is left be. */
  describe(id: string, task: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.info.task === task) return;
    entry.info = { ...entry.info, task };
    this.changed();
  }

  /**
   * Archive (⌘⌫): ends a session's process and takes it out of the list. Its conversation stays in Claude Code's
   * history, so History can reopen it. Resolves once it has left the list.
   */
  async archive(id: string): Promise<void> {
    const entry = this.entry(id);
    if (entry.child) await this.stop(id);
    this.entries.delete(id);
    // A restart waiting on the same exit may have forked again first; that process goes too.
    entry.stopping = true;
    entry.child?.kill();
    // A coordinator's sessions go on as ordinary ones: no other coordinator started them.
    for (const other of [...this.entries.values()]) {
      const { startedBy, startedIn: _, asked, ...info } = other.info;
      if (startedBy !== id) continue;
      // Nothing would start this one any more.
      if (info.state === "queued") this.entries.delete(info.id);
      other.passedOn = null;
      other.info = asked ? { ...info, asked: { question: asked.question, at: asked.at } } : info;
    }
    this.changed();
  }

  /**
   * History's Reopen: the session already going on with the Claude Code session `resume` (started again if it
   * stopped), or a new one resuming it in `cwd`. Resolves with its id once it runs.
   */
  async reopen(cwd: string, resume: string): Promise<string> {
    const entry = [...this.entries.values()].find((e) => e.resume === resume);
    if (!entry) return this.start(cwd, null, resume);
    if (entry.info.state === "stopped") await this.restart(entry.info.id);
    return entry.info.id;
  }

  /** Ends a session's process; it stays in the list as stopped. Resolves once the process has exited. */
  stop(id: string): Promise<void> {
    const entry = this.entry(id);
    const child = entry.child;
    if (!child) {
      if (!entry.stopping) {
        entry.stopping = true;
        this.changed();
      }
      return Promise.resolve();
    }
    entry.stopping = true;
    const exited = new Promise<void>((resolve) => child.on("exit", () => resolve()));
    child.kill();
    return exited;
  }

  /**
   * Stops a session if it runs and starts it again in the same folder, under the same id. Its conversation goes on
   * where it was, also after its process died (plan 7b). A queued one that couldn't start waits for its turn again.
   */
  async restart(id: string): Promise<void> {
    const entry = this.entry(id);
    if (entry.info.state === "queued") {
      const { error, ...info } = entry.info;
      if (error === undefined) throw new Error("It waits in the queue, and MoonVane starts it at its turn.");
      entry.info = info;
      this.changed();
      return;
    }
    // A review waiting for its branch starts once that is there; a second start now would run in half a checkout.
    if (!entry.child && entry.info.state === "starting") throw new Error(`Session ${id} is still starting`);
    if (entry.child) await this.stop(id);
    if (this.entries.get(id) !== entry) throw new Error(`Session ${id} was archived`);
    // Another restart waited for the same exit and was first.
    if (entry.child) return entry.ready;
    await this.spawn(entry);
  }

  /**
   * Resolves once a session runs: as it does, once its start is done, or started again when it stopped (`stoppedAt`) or
   * is stopping.
   * Rejects as `start` does, and when it was archived.
   */
  async ensureRunning(id: string): Promise<void> {
    const entry = this.entry(id);
    if (entry.stopping && entry.child) await this.stop(id);
    if (this.entries.get(id) !== entry) throw new Error(`Session ${id} was archived`);
    if (entry.info.state === "queued") throw new Error("It waits in the queue, and MoonVane starts it at its turn.");
    // With its process gone it forks at once, so a second call finds it starting and waits for that same start.
    if (entry.info.state === "stopped" || entry.info.stoppedAt !== undefined) await this.restart(id);
    else await entry.ready;
  }

  /** Ends every process without waiting, for quitting the app. */
  stopAll(): void {
    for (const entry of this.entries.values()) {
      entry.stopping = true;
      entry.child?.kill();
    }
  }

  private entry(id: string): Entry {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`No session ${id}`);
    return entry;
  }

  private spawn(entry: Entry): Promise<void> {
    entry.ready = this.fresh(entry);
    return entry.ready;
  }

  /** What a session hears first once it runs: that its files are gone, its first message, a coordinator's brief after the notes. */
  private tellStart(entry: Entry): void {
    const { id } = entry.info;
    if (entry.lostFiles && entry.resume !== null) this.send(id, { type: "context", id: "folder", text: FOLDER_BACK });
    entry.lostFiles = false;
    const { switched } = entry.info;
    if (switched) this.send(id, { type: "context", id: "branch", text: switchedText(switched) });
    if (entry.firstMessage !== null) this.send(id, { type: "write", id: "first", text: entry.firstMessage });
    if (entry.brief === null) return;
    const text = this.events.beforeBrief?.(id) ?? null;
    const by: SaidBy = { who: "moonvane", label: "notes" };
    if (text !== null) this.send(id, { type: "context", id: "notes", text, by });
    this.say(id, entry.brief, { who: "coordinator", label: "brief" });
  }

  /** What worktree `cwd` is in, and the way back to that once it is gone. */
  private noteWorktree(entry: Entry): void {
    const of = this.events.worktreeOf?.(entry.info.cwd);
    if (!of) return;
    entry.info.worktreeOf = of;
    entry.checkout = of.checkout;
  }

  private fresh(entry: Entry): Promise<void> {
    const { exitCode: _code, error: _error, stoppedAt, gone: _gone, folderGone, ...before } = entry.info;
    const { readingPush: _reading, asked: _asked, worktreeOf: _of, ...info } = before;
    const { id, cwd } = info;
    entry.stopping = false;
    entry.telling = null;
    entry.asked = null;
    entry.turning = false;
    entry.busy = false;
    entry.claimed = false;
    entry.again = notAgain(entry.again.wasDone);
    entry.info = { ...info, state: "starting", startedAt: Date.now() };
    let child: SessionProcess;
    try {
      this.noteWorktree(entry);
      // Kept from then on: a copy of a marked session has no mark of its own until it has an id.
      if (isReadOnly({ ...info, resume: entry.resume }, entry.from)) entry.info.readOnly = true;
      this.refuse(cwd, entry.info.readOnly === true);
      const pull = info.pull ?? info.own;
      if (pull && !this.rules.mayRead(pull)) {
        throw new Error(`Settings › Accounts has Claude read no code in ${pull.repository}.`);
      }
      if (pull && !existsSync(cwd)) {
        const again = info.pull ? "Start review checks" : "Opening it in Pull requests checks";
        throw new Error(`The branch of !${pull.id} isn't checked out any more. ${again} it out again.`);
      }
      if (this.events.isGone?.(cwd)) {
        // Only a launch starts sessions in a batch.
        this.noteGone(entry, this.batching || folderGone?.atLaunch === true);
        // A start that failed on it once more is still the same stop.
        entry.info = { ...entry.info, ...(folderGone && stoppedAt !== undefined && { stoppedAt }) };
        throw new Error(FOLDER_GONE);
      }
      const blocked = entry.info.item?.blockAdoTools;
      // Once it has a session of its own, a restart resumes that, not the one it started from.
      child = this.fork(
        cwd,
        {
          resume: entry.resume,
          mode: entry.mode,
          model: entry.model,
          from: entry.resume ? null : entry.from,
          readOnly: entry.info.readOnly === true,
          coordinator: entry.info.coordinator !== undefined,
          startedByCoordinator: entry.info.startedBy !== undefined,
          ...(blocked?.length && { disallowedTools: disallowAdoTools(blocked) }),
        },
        id,
      );
    } catch (err) {
      entry.info = { ...ended(entry.info), error: errorOf(err) };
      this.changed();
      return Promise.reject(err);
    }
    entry.child = child;
    entry.told = false;
    this.events.forked(id, child);
    this.changed();
    let err = "";
    child.stderr?.on("data", (d: Buffer | string) => {
      err = (err + d.toString()).slice(-ERROR_TAIL);
    });
    return new Promise((resolve, reject) => {
      // A host that hangs without exiting would otherwise keep its start, and the launch waiting on it, forever. It
      // keeps its process until that exits, so a restart waits for it rather than running two on one conversation.
      let late: string | null = null;
      const timer = setTimeout(() => {
        late = `The session didn't say it was ready within ${READY_MS / 1000} s, so MoonVane stopped it`;
        entry.info = { ...ended(entry.info), error: late };
        // Stopped on purpose, so its exit keeps this error.
        entry.stopping = true;
        child.kill();
        this.changed();
        reject(new Error(late));
      }, READY_MS);
      child.on("message", (data) =>
        this.onHostMessage(entry, child, data, () => {
          if (late !== null || entry.info.state !== "starting") return;
          clearTimeout(timer);
          entry.info = { ...entry.info, state: "running" };
          this.changed();
          // Before the first read begins the conversation: until then there is no push to tell of.
          this.tellPushes();
          this.tellFirstReads();
          this.tellStart(entry);
          resolve();
        }),
      );
      child.on("exit", (code) => {
        if (entry.child !== child) return;
        clearTimeout(timer);
        const wasReady = entry.info.state === "running";
        entry.child = null;
        this.onTurn(entry, false);
        entry.info = { ...ended(entry.info), exitCode: code };
        // MoonVane stopped it without you asking, so it stays open, and the next launch has it too.
        if (entry.info.folderGone) entry.stopping = false;
        entry.info = { ...entry.info, ...whyEnded(entry, err, code) };
        this.closeAgain(entry, entry.again.opening?.messages);
        this.changed();
        this.events.exited?.(id, wasReady && !entry.stopping);
        if (!wasReady) reject(notReady(id, entry.stopping, err, code));
        else if (!entry.stopping) this.events.died({ ...entry.info });
      });
    });
  }

  /** A turn started or ended. A host also says it is idle when nothing ran, which is no activity. */
  private onTurn(entry: Entry, turning: boolean): void {
    if (entry.turning === turning) return;
    entry.turning = turning;
    if (turning) entry.settled = false;
    // Claude has what it was told with this turn, so the row and the chat needn't say it any more.
    const { switched: _, ...info } = entry.info;
    entry.info = { ...(turning ? info : entry.info), activeAt: Date.now() };
    this.changed();
  }

  /** How the session's work goes: its turns, what Claude said of them, and what it asks at their end. */
  private onProgress(entry: Entry, msg: HostMsg): void {
    if (msg.type === "turn" || msg.type === "idle") this.onTurn(entry, msg.type === "turn");
    if (msg.type === "idle") this.onIdle(entry);
    // What it asks at this turn's end is another question, though it may read the same.
    if (msg.type === "turn") entry.lastAsked = null;
    if (msg.type === "turn") {
      entry.info = { ...entry.info, turns: (entry.info.turns ?? 0) + 1 };
      this.changed();
    }
    if (msg.type === "spent") {
      entry.info = { ...entry.info, tokens: (entry.info.tokens ?? 0) + msg.tokens };
      this.changed();
    }
    // All that MoonVane says to a coordinator wakes it.
    if (msg.type === "said" && entry.info.coordinator) {
      entry.info = { ...entry.info, wakes: (entry.info.wakes ?? 0) + 1 };
      this.changed();
    }
    if (msg.type === "failed") this.onFailed(entry, msg);
    this.onAgain(entry, msg);
    if (msg.type === "work") this.onWork(entry);
    if (msg.type === "work-done") entry.claimed = true;
    if (msg.type === "asked") this.onAsked(entry, msg.asked);
  }

  private onAgain(entry: Entry, msg: HostMsg): void {
    if (msg.type === "withdrawn") this.onWithdrawn(entry, msg.id);
    if (msg.type === "failed" && msg.gone) this.closeAgain(entry, entry.again.opening?.messages);
    const before = entry.again;
    entry.again = heardOf(before, msg);
    // What runs beside a turn is saved too: a crash would cut it off.
    if (isFinished(entry.again) !== isFinished(before) || entry.again.background !== before.background) this.changed();
  }

  private onAsked(entry: Entry, asked: ChatQuestion | null): void {
    const { asked: _, ...info } = entry.info;
    if (asked?.question !== entry.lastAsked?.question) entry.lastAsked = asked;
    // After a relaunch the same question comes back, and with it that it was passed on.
    if (asked?.question !== entry.passedOn?.question) entry.passedOn = null;
    const passed = entry.passedOn ? { passedOn: entry.passedOn } : {};
    entry.info = entry.lastAsked ? { ...info, asked: { ...entry.lastAsked, ...passed } } : info;
    this.changed();
  }

  private onHostMessage(entry: Entry, child: SessionProcess, data: unknown, onReady: () => void): void {
    const { id } = entry.info;
    if (this.entries.get(id) !== entry || entry.child !== child) return;
    const msg = hostMsgOf(data);
    if (!msg) {
      this.events.badMessage?.(id, data);
      return;
    }
    // A change too, though the list looks the same: main saves which Claude Code session to resume.
    if (msg.type === "session" && msg.id !== entry.resume) {
      entry.resume = msg.id;
      // Rewound to before its first message, it starts afresh rather than from the copy it began as.
      if (msg.id === null) entry.from = null;
      // The sheet's model only starts it: the session menu may change it later, which main doesn't see.
      entry.model = null;
      // A restart goes on with the conversation, brief and all.
      entry.brief = null;
      entry.firstMessage = null;
      // Rewound, it may no longer hold the turn that was cut off.
      entry.info = notCut(entry.info);
      this.goesOn(entry);
      this.changed();
    }
    if (msg.type === "told") this.onTold(entry, msg.id);
    this.onProgress(entry, msg);
    if (msg.type === "ready") {
      onReady();
      if (entry.info.state !== "running") return;
    }
    this.events.message?.(id, msg);
  }

  private changed(): void {
    if (this.batching) return;
    this.events.changed(this.list());
  }
}
