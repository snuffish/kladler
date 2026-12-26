// Main-process IPC handlers for sessions, workspaces, folders, history, review, plans and handoffs.
// No Electron import: Electron APIs enter through narrow callbacks so unit tests exercise every handler directly.

import { existsSync } from "node:fs";
import { basename } from "node:path";
import { type AzureDevOps, sessionItemOf } from "@moonvane/azure-devops";
import { claudeSources, defaultModel } from "@moonvane/core/default-model";
import { blobBase64, blobLines, hunkOf } from "@moonvane/core/diff";
import { buildSdkEnv, loadToken } from "@moonvane/core/env";
import {
  folderHistory,
  historyMessages,
  historyPreview,
  historySession,
  listHistory,
  recentFolders,
  SESSION_ID,
  searchHistory,
} from "@moonvane/core/history";
import type { StoredSession } from "@moonvane/core/protocol";
import { summarizeSurfaceHistory } from "@moonvane/core/surface-history";
import { saveTemplate } from "@moonvane/core/surface-kit";
import type { PullText } from "../../shared/cloud-pull-text.js";
import { foldersOf as itsFolders } from "../../shared/folders.js";
import type { ItemStart, PastDecision, PastScreen, PastSession, WindowControlAction } from "../../shared/ipc.js";
import type { Shown } from "../../shared/landing.js";
import { QUIT_ANSWERS } from "../../shared/quitting.js";
import type { OpenAt } from "../../shared/settings.js";
import { targetOf } from "../../shared/workspaces.js";
import type { Log } from "../app/log.js";
import type { QuitAsk } from "../app/quit-ask.js";
import { droppedFolder, type KnownFolders, modelOf, modeOf, projectFolder } from "../app/shell.js";
import {
  type HomeAnswer,
  type HomeAsk,
  homeAnswerOf,
  homeAsk,
  homeBrief,
  mergeWords,
  questionOf,
} from "../cloud/cloud-home.js";
import type { PullChange } from "../cloud/cloud-pull-draft.js";
import { type openAzurePull, pullTextOf } from "../cloud/cloud-pull-open.js";
import { type CloudSession, type CloudSessions, cloudPullLink, cloudSessionLink } from "../cloud/cloud-sessions.js";
import { readCloudStart } from "../cloud/cloud-start.js";
import { type CloudWatch, type originBranches, readBefore, readDiff, readWork } from "../cloud/cloud-watch.js";
import type { Coordinators } from "../coordinator/coordinator.js";
import type { Landings } from "../coordinator/landing.js";
import type { CoordinatorLimits } from "../coordinator/limits.js";
import type { Words } from "../coordinator/words.js";
import type { Apart, Worktrees } from "../coordinator/worktrees.js";
import type { PlanDrafts } from "../plans/drafts.js";
import type { Plans } from "../plans/plans.js";
import type { SavedPlans } from "../plans/saved-plans.js";
import type { WorkspaceStore } from "../windows/workspace-store.js";
import { adoMcpServers } from "./ado-tools.js";
import type { Looked } from "./looked.js";
import { checkoutOf, onDisk, openSessionFolder, repositoryIn, repositoryOf } from "./repository.js";
import type { ReviewScope, Reviews } from "./review.js";
import { NAMED_FILES, sessionFolder, type WorktreeOffer, worksIn } from "./session-folder.js";
import type { SessionItem, Sessions } from "./sessions.js";
import { setupChecks } from "./setup-checks.js";
import { unsentOf, type WaitingMessages } from "./waiting-messages.js";

/** The page asks for a port to its session on this channel, and gets it on SESSION_PORT (src/preload/preload.cts). */
const SESSION_CONNECT = "session:connect";
const SESSION_PORT = "session:port";
/** The window's sessions: the list and what the window can ask of them (step 2a). */
const SESSIONS_LIST = "sessions:list";
const SESSION_START = "session:start";
const ITEM_START = "item:start";
const SESSION_STOP = "session:stop";
const SESSION_RESTART = "session:restart";
const SESSION_CONVERSATION = "session:conversation";
/** What ⌘Q asks while sessions are busy. */
const QUIT_GET = "quit:get";
const QUIT_ANSWER = "quit:answer";
const SESSION_UNSENT = "session:unsent";
const SESSION_KEEP_UNSENT = "session:keep-unsent";
const SESSION_MAKE_FOLDER = "session:make-folder";
const SESSION_RENAME = "session:rename";
const SESSION_ARCHIVE = "session:archive";
const SESSION_DONE = "session:done";
const SESSION_LOOK = "session:look";
const SESSION_FOLDER = "session:folder";
const SESSION_WORKS_IN = "session:works-in";
/** The limits coordinators' sessions are held to (main.ts pushes the changes). */
const COORDINATOR_LIMITS = "coordinator:limits";
const COORDINATOR_ADD_FOLDER = "coordinator:add-folder";
const COORDINATOR_RAISE = "coordinator:raise";
/** What coordinators decided without the user, and taking one of those back (main.ts pushes the changes). */
const COORDINATOR_DECIDED = "coordinator:decided";
const COORDINATOR_TAKE_BACK = "coordinator:take-back";
/** What a coordinator may decide without the user, and the standing rules they add and remove (main.ts pushes the changes). */
const COORDINATOR_RULES = "coordinator:rules";
const COORDINATOR_ADD_RULE = "coordinator:add-rule";
const COORDINATOR_REMOVE_RULE = "coordinator:remove-rule";
/** The order a coordinator's sessions land in, and moving one in it (main.ts pushes the changes). */
const COORDINATOR_PUSH = "coordinator:push";
const COORDINATOR_COMMIT = "coordinator:commit";
const COORDINATOR_LANDING = "coordinator:landing";
const COORDINATOR_MOVE = "coordinator:move";
/** The notes of a coordinator's repository, and what the user writes, rewords and removes there (main.ts pushes the changes). */
const COORDINATOR_NOTES = "coordinator:notes";
const COORDINATOR_ADD_NOTE = "coordinator:add-note";
const COORDINATOR_EDIT_NOTE = "coordinator:edit-note";
const COORDINATOR_REMOVE_NOTE = "coordinator:remove-note";
const GONE = "Pull request no longer in your inbox";
/** The sidebar's workspaces (plan M8). */
const WORKSPACES_LIST = "workspaces:list";
const WORKSPACE_MOVE = "workspace:move";
const WORKSPACE_ACTIVATE = "workspace:activate";
const WORKSPACE_PIN = "workspace:pin";
const WORKSPACE_RESIZE = "workspace:resize";
const WORKSPACE_EVEN = "workspace:even";
/** Folders for starting a session (step 5): the system picker, dropped folders and recent folders. */
const FOLDERS_PICK = "folders:pick";
const FOLDERS_RECENT = "folders:recent";
const FOLDERS_DROPPED = "folders:dropped";
const FOLDERS_READ = "folders:read";
const CLOUD_OPEN = "cloud:open";
const CLOUD_LIST = "cloud:list";
const CLOUD_SHOW = "cloud:show";
const CLOUD_REMOVE = "cloud:remove";
const CLOUD_CHECK = "cloud:check";
const CLOUD_FOLDER = "cloud:folder";
const CLOUD_WORK = "cloud:work";
const CLOUD_PULL = "cloud:pull";
const CLOUD_PULL_DRAFT = "cloud:pull-draft";
const CLOUD_PULL_OPEN = "cloud:pull-open";
const CLOUD_DIFF = "cloud:diff";
const CLOUD_LINES = "cloud:lines";
const CLOUD_IMAGE = "cloud:image";
const CLOUD_HOME = "cloud:home";
const CLOUD_GET = "cloud:get";
const CLOUD_LEAVE = "cloud:leave";
const SETUP_CHECKS = "setup:checks";
const LAUNCH_OPEN_AT = "launch:open-at";
const CLAUDE_MODE = "claude:default-mode";
const CLAUDE_MODEL = "claude:default-model";
/** History (⌘Y): Claude Code's past sessions, a search of their transcripts, and Reopen. */
const HISTORY_LIST = "history:list";
const HISTORY_SCREENS = "history:screens";
const HISTORY_DECISIONS = "history:decisions";
const HISTORY_SEARCH = "history:search";
const HISTORY_REOPEN = "history:reopen";
const HISTORY_CONTINUE = "history:continue";
const HISTORY_BRING_BACK = "history:bring-back";
const HISTORY_KEPT = "history:kept";
const HISTORY_PREVIEW = "history:preview";
const HISTORY_ARCHIVED = "history:archived";
const HISTORY_ARCHIVE = "history:archive";
const HISTORY_PLANS = "history:plans";
/** A surface saved to its project's kit, from the stage or History. */
const SURFACE_SAVE_TEMPLATE = "surface:save-template";
/** The title bar's light/dark toggle and window controls. */
const THEME_TOGGLE = "theme:toggle";
const WINDOW_CONTROL = "window:control";
/** The Review tab's diffs (src/shared/ipc.ts's ReviewBridge). */
const REVIEW_DIFF = "review:diff";
const REVIEW_CHANGED = "review:changed";
const REVIEW_NEWER = "review:newer";
const REVIEW_DONE = "review:done";
const REVIEW_LINES = "review:lines";
const REVIEW_IMAGE = "review:image";
const REVIEW_REVERT = "review:revert";
const REVIEW_OPEN = "review:open";
/** Plan runs and handoffs (plan M4). */
const PLAN_OPEN = "plan:open";
const PLAN_RUN = "plan:run";
const PLAN_SAVE = "plan:save";
const PLAN_ENDING = "plan:ending";
const PLAN_DRAFT = "plan:draft";
const PLAN_CHANGE = "plan:change";
const PLAN_DRAFT_CANCEL = "plan:draft-cancel";
const PLAN_GET = "plan:get";
const PLAN_STOP = "plan:stop";
const PLAN_UNQUEUED = "plan:unqueued";
const PHASE_GET = "phase:get";
const HANDOFF_WRITE = "handoff:write";
const HANDOFF_SAVE = "handoff:save";
const HANDOFF_START = "handoff:start";
const HANDOFF_READ = "handoff:read";
const HANDOFF_ASK = "handoff:ask";

/** How many recent folders home offers. */
const RECENT_FOLDERS = 8;
/** How long the default model's label is cached before asking Claude Code again. */
const MODEL_LABEL_MS = 60_000;
const SCOPES: readonly ReviewScope[] = ["turn", "looked", "review", "session", "branch", "uncommitted"];

const recordOf = (arg: unknown): Record<string, unknown> =>
  typeof arg === "object" && arg !== null ? (arg as Record<string, unknown>) : {};

/** A session id the page sent, checked where it enters. */
export function idOf(arg: unknown): string {
  if (typeof arg !== "string") throw new Error("A session id must be a string");
  return arg;
}

export function parseRenameArg(arg: unknown): { id: string; title: string } {
  const { id, title } = recordOf(arg);
  if (typeof title !== "string") throw new Error("A session's name must be a string");
  return { id: idOf(id), title };
}

export function parseDoneArg(arg: unknown): { id: string; done: boolean } {
  const { id, done } = recordOf(arg);
  if (typeof done !== "boolean") throw new Error("Mark done takes whether the session is done");
  return { id: idOf(id), done };
}

export function parseResizeArg(arg: unknown): { split: string; ratio: number } {
  const { split, ratio } = recordOf(arg);
  if (typeof split !== "string" || typeof ratio !== "number") throw new Error("A divider takes its split and place");
  return { split, ratio };
}

const isTextOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

/** The folder of a coordinator's that the page acts on; whether it is one of its is main's to look up. */
function itsFolderOf(folder: unknown): string {
  if (typeof folder !== "string") throw new Error("A coordinator's folder must be a string");
  return folder;
}

/** What the Landing page had as the button was pressed. */
function shownOf(arg: unknown): Shown {
  const { folder, onto, to, pulls, leaves, rows } = recordOf(arg);
  const isRow = (row: unknown): row is Shown["rows"][number] => {
    const { session, branch, tip, opens } = recordOf(row);
    return typeof session === "string" && isTextOrNull(branch) && isTextOrNull(tip) && typeof opens === "boolean";
  };
  const isWhere = isTextOrNull(onto) && isTextOrNull(to) && typeof pulls === "boolean";
  const isIds = (all: unknown): all is string[] => Array.isArray(all) && all.every((one) => typeof one === "string");
  if (!isWhere || !isIds(leaves) || !Array.isArray(rows) || !rows.every(isRow))
    throw new Error("A push takes the order the page had");
  return {
    ...{ folder: itsFolderOf(folder), onto, to, pulls, leaves },
    rows: rows.map(({ session, branch, tip, opens }) => ({ session, branch, tip, opens })),
  };
}

/** What a start takes; the folder is checked against the ones main knows. */
function parseStartArg(arg: unknown) {
  const { cwd, mode, model, item = null, coordinate = false, worktree = null } = recordOf(arg);
  if (typeof coordinate !== "boolean") throw new Error("A start takes whether it goes to a coordinator");
  if (!isTextOrNull(worktree) || (coordinate && worktree !== null))
    throw new Error("A new worktree takes the message its branch is named after, and no coordinator");
  return { cwd, item, coordinate, worktree, mode: modeOf(mode), model: modelOf(model) };
}

export function parseHistorySearchArg(arg: unknown): { query: string; ids: string[] } {
  const { query, ids } = recordOf(arg);
  if (typeof query !== "string" || !Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
    throw new Error("A history search is a query and the session ids to look in");
  }
  return { query, ids };
}

export function parseHistoryArchiveArg(arg: unknown): { id: string; archived: boolean } {
  const { id, archived } = recordOf(arg);
  if (typeof id !== "string" || !SESSION_ID.test(id) || typeof archived !== "boolean") {
    throw new Error("Archiving takes a past session's id and whether to archive it");
  }
  return { id, archived };
}

export function parseReviewScope(scope: unknown): ReviewScope {
  const known = SCOPES.find((s) => s === scope);
  if (!known) throw new Error("MoonVane got a review request it can't read.");
  return known;
}

export function parseReviewOpenArg(
  sessionId: unknown,
  path: unknown,
  line: unknown,
): { sessionId: string; path: string; line: number | null } {
  const parsedLine = line === null ? null : typeof line === "number" && Number.isInteger(line) ? line : undefined;
  if (typeof sessionId !== "string" || typeof path !== "string" || parsedLine === undefined) {
    throw new Error("MoonVane got an open-in-editor request it can't read.");
  }
  return { sessionId, path, line: parsedLine };
}

function parseWindowControl(action: unknown): WindowControlAction {
  if (action === "close" || action === "minimize" || action === "maximize") return action;
  throw new Error("MoonVane got a window control request it can't read.");
}

/** The folders past sessions ran in that still exist: git can't find the repository of a deleted one. */
export function foldersOf(past: readonly StoredSession[], exists: (path: string) => boolean = existsSync): string[] {
  return past.map((s) => s.cwd).filter((cwd) => exists(cwd));
}

export interface MainSessionsDeps<
  Port extends { close(): void },
  OnEvent extends {
    readonly senderFrame: { readonly url: string } | null;
    readonly sender: { postMessage(channel: string, message: unknown, transfer?: Port[]): void };
  },
  HandleEvent,
> {
  ipcMain: {
    on(channel: string, listener: (e: OnEvent, ...args: unknown[]) => void): void;
    handle(channel: string, listener: (e: HandleEvent, ...args: unknown[]) => unknown): void;
  };
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  fromPage: (e: OnEvent | HandleEvent) => boolean;
  fromPanel: (e: HandleEvent) => boolean;
  makeChannel: () => { port1: Port; port2: Port };
  sessions: Sessions;
  coordinators: Pick<
    Coordinators,
    "addFolder" | "of" | "start" | "atWork" | "takeBack" | "rules" | "addRule" | "removeRule"
  > &
    Pick<Coordinators, "notes" | "addNote" | "editNote" | "removeNote">;
  limits: Pick<CoordinatorLimits, "now" | "raise">;
  words: Pick<Words, "decided">;
  landings: Pick<Landings, "of" | "move" | "push" | "commit">;
  worktrees: Pick<
    Worktrees,
    | "makeFor"
    | "makeOn"
    | "apart"
    | "offer"
    | "isOne"
    | "remove"
    | "bringBack"
    | "removedOf"
    | "keptFor"
    | "startedIn"
    | "makeAgain"
    | "takeBack"
  >;
  /** The folders you work or worked in, for the repository of a worktree that is gone. */
  workedIn: () => Promise<string[]>;
  first: string | null;
  workspaceStore: Pick<WorkspaceStore, "list" | "move" | "activate" | "pin" | "resize" | "even">;
  cloudSessions: Pick<
    CloudSessions,
    "list" | "get" | "add" | "remove" | "broughtHome" | "openedPull" | "moved" | "caughtUp"
  >;
  /** Reads GitHub for the cloud sessions' rows. */
  cloudWatch: Pick<CloudWatch, "look">;
  originBranches: typeof originBranches;
  /** The pull request of a cloud session's branch: Claude's words for it, and opening it with yours. */
  cloudPulls: {
    draft: (session: CloudSession, change: PullChange | null) => Promise<PullText>;
    open: (session: CloudSession, text: PullText) => ReturnType<typeof openAzurePull>;
  };
  knownFolders: Pick<KnownFolders, "check" | "hand">;
  /** Whether a folder holds a teammate's pull request, which isn't one to start a session in. */
  isTeammates: (cwd: string) => boolean;
  /** The pull request a folder is the worktree of, and what the inbox has of it now; null for any other folder. */
  reviewedIn: AzureDevOps["reviewedIn"];
  /** Shows the review session of a pull request, or starts it on the past conversation `resume`; its id. */
  reopenReview: (key: Parameters<AzureDevOps["review"]>[0], resume: string) => string;
  reviews: Pick<Reviews, "diff" | "changed" | "newer" | "reviewed" | "lines" | "image" | "revert" | "editorLink">;
  looked: Pick<Looked, "look">;
  waitingMessages: Pick<WaitingMessages, "of" | "keep">;
  quitAsk: Pick<QuitAsk, "quitting" | "answer">;
  plans: Pick<
    Plans,
    | "open"
    | "run"
    | "view"
    | "phaseChecks"
    | "phasesBefore"
    | "stop"
    | "unqueued"
    | "writeHandoff"
    | "saveHandoff"
    | "startHandoff"
    | "readHandoff"
    | "askPhase"
    | "past"
  >;
  savedPlans: Pick<SavedPlans, "save" | "ending">;
  drafts: Pick<PlanDrafts, "draft" | "change" | "cancel">;
  flushNeedsYou: (sessionId: string) => Promise<void>;
  /** Opens the system's folder picker, headed `title`. */
  pickFolder: (title: string) => Promise<string | null>;
  controlWindow: (action: WindowControlAction) => void;
  openExternal: (url: string) => Promise<void>;
  settings: {
    openAt: () => OpenAt;
    notifications: () => boolean;
    dockBadge: () => boolean;
    archivedSessions: () => string[];
    toggleTheme: () => Promise<void>;
    defaultMode: (cwd: string) => Promise<string | null>;
    archivePastSession: (id: string, archived: boolean) => Promise<string[]>;
    readDiscussions: () => boolean;
    itemFolder: (project: Pick<SessionItem, "organization" | "project">) => string | null;
    rememberItemFolder: (item: SessionItem, folder: string) => void;
    /** Settings' local checkout of a repository, by "organization/repository id". */
    checkoutOf: (repository: string) => string | null;
    /** Settings › Projects' Always start in a new worktree, for the repository a folder is in. */
    startsInWorktree: (folder: string) => boolean;
  };
  sessionHostPath: () => string;
  home: string;
  homedir: string;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  packaged: boolean;
  notificationsSupported: () => boolean;
  log: Log;
  exists?: (path: string) => boolean;
  now?: () => number;
  loadToken?: () => string;
  listHistory?: () => Promise<StoredSession[]>;
  searchHistory?: typeof searchHistory;
  historyPreview?: typeof historyPreview;
  historyMessages?: typeof historyMessages;
  folderHistory?: typeof folderHistory;
  historySession?: typeof historySession;
  readDefaultModel?: () => Promise<string | null>;
  readSurfaceHistory?: typeof summarizeSurfaceHistory;
}

/**
 * Registers all session, workspace, folder, setup, history, review, plan, and handoff IPC handlers.
 * Main keeps neither end of a session port: each connect makes a fresh MessageChannel tab.
 */
export function serveSessions<
  Port extends { close(): void },
  OnEvent extends {
    readonly senderFrame: { readonly url: string } | null;
    readonly sender: { postMessage(channel: string, message: unknown, transfer?: Port[]): void };
  },
  HandleEvent,
>(
  deps: MainSessionsDeps<Port, OnEvent, HandleEvent>,
): {
  currentSetupChecks: () => ReturnType<typeof setupChecks>;
  invalidateModelLabel: () => void;
  workedInSince: (since: Date) => Promise<{ title: string; folder: string }[]>;
} {
  const {
    ipcMain,
    handle,
    fromPage,
    fromPanel,
    makeChannel,
    sessions,
    coordinators,
    limits,
    words,
    landings,
    worktrees,
    workedIn,
    first,
    workspaceStore,
    cloudSessions,
    cloudWatch,
    originBranches,
    cloudPulls,
    knownFolders,
    isTeammates,
    reviewedIn,
    reopenReview,
    reviews,
    looked,
    waitingMessages,
    quitAsk,
    plans,
    savedPlans,
    drafts,
    flushNeedsYou,
    pickFolder,
    controlWindow,
    openExternal,
    settings,
    sessionHostPath,
    home,
    homedir,
    env,
    platform,
    packaged,
    notificationsSupported,
    log,
  } = deps;

  const exists = deps.exists ?? existsSync;
  const now = deps.now ?? (() => Date.now());
  const readToken = deps.loadToken ?? (() => loadToken());
  const readHistory = deps.listHistory ?? listHistory;
  const searchPast = deps.searchHistory ?? searchHistory;
  const previewPast = deps.historyPreview ?? historyPreview;
  const readPast = deps.historyMessages ?? historyMessages;
  const readFolder = deps.folderHistory ?? folderHistory;
  const findPast = deps.historySession ?? historySession;
  const readSurfaces = deps.readSurfaceHistory ?? summarizeSurfaceHistory;

  /**
   * The default model's label, kept a minute: asking takes a Claude Code process, and home and the sheet ask as they
   * show. A label only: when Claude Code can't say, the log has why and the picker says "Default model".
   */
  let modelLabel: { at: number; label: Promise<string | null> } | null = null;
  const readModelLabel = async (): Promise<string | null> => {
    try {
      return deps.readDefaultModel
        ? await deps.readDefaultModel()
        : await defaultModel(claudeSources(buildSdkEnv(env, readToken())));
    } catch (err) {
      log.warn(`couldn't tell the default model: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };

  /**
   * A review session is named after its pull request. Out of the inbox, its first message still starts with that name,
   * which two spaces end once Claude Code has put the message on one line.
   */
  const reviewed = (s: StoredSession): Pick<PastSession, "title" | "review"> => {
    const found = reviewedIn(s.cwd);
    if (!found) return { title: s.title };
    const { key, pull, ended, synced } = found;
    if (pull) return { title: `!${pull.id} ${pull.title}`, review: { where: `${pull.repository} @ ${pull.source}` } };
    const [named = ""] = (s.firstPrompt ?? "").split(/\n| {2}/);
    return {
      title: named.startsWith(`!${key.id} `) ? named : `!${key.id}`,
      review: { where: ended ? `Pull request ${ended}` : synced ? GONE : "Azure DevOps hasn't synced yet" },
    };
  };

  const pastSessions = async (): Promise<PastSession[]> => {
    const past = await readHistory();
    const { counts } = readSurfaces();
    return Promise.all(
      past.map(async (s) => {
        const c = counts.get(s.sessionId);
        const removed = await worktrees.removedOf(s.cwd).catch((err: unknown) => {
          // One bad file in the profile can't take the whole list with it; Reopen says it too.
          log.warn(`couldn't tell the repository of ${s.cwd}: ${err instanceof Error ? err.message : String(err)}`);
          return null;
        });
        const repository = removed ?? repositoryOf(s.cwd);
        return { ...s, ...reviewed(s), screens: c?.screens ?? 0, decisions: c?.decisions ?? 0, repository };
      }),
    );
  };

  const pastSession = async (id: unknown): Promise<StoredSession> => {
    if (typeof id !== "string" || !SESSION_ID.test(id)) throw new Error("Not a Claude Code session id");
    const stored = await findPast(id);
    if (!stored) throw new Error("That session is no longer in Claude Code's history");
    return stored;
  };

  const openFolders = () => sessions.list().map((s) => s.cwd);
  /** The branches queued sessions get at their turn, which git doesn't have yet. */
  const promised = () => sessions.list().flatMap((s) => (s.state === "queued" && s.branch ? [s.branch.name] : []));

  // --- Sessions & session port ---
  ipcMain.on(SESSION_CONNECT, (e, id: unknown) => {
    const target = id === undefined ? first : typeof id === "string" ? id : null;
    if (target === null || !fromPage(e)) {
      log.warn(`refused a port to session ${String(target)} for ${e.senderFrame?.url ?? "a frame that is gone"}`);
      // Answer anyway: the page waits for one answer per ask, and shows a refusal as a failed connect.
      e.sender.postMessage(SESSION_PORT, { sessionId: target });
      return;
    }
    const { port1, port2 } = makeChannel();
    if (!sessions.connectTab(target, port1)) {
      port1.close();
      port2.close();
      log.warn(`refused a port to session ${target} for ${e.senderFrame?.url ?? "a frame that is gone"}`);
      e.sender.postMessage(SESSION_PORT, { sessionId: target });
      return;
    }
    e.sender.postMessage(SESSION_PORT, { sessionId: target }, [port2]);
  });

  ipcMain.handle(SESSIONS_LIST, (e) => {
    if (!fromPage(e) && !fromPanel(e)) throw new Error(`${SESSIONS_LIST} is only for MoonVane's page`);
    return sessions.list();
  });

  handle(SESSION_START, async (arg) => {
    const { cwd, item, coordinate, worktree, ...as } = parseStartArg(arg);
    // A past session's, whose worktree went when that was archived.
    if (typeof cwd === "string") await worktrees.bringBack(cwd);
    const folder = knownFolders.check(cwd, home);
    const from = item === null ? null : sessionItemOf(item);
    // The coordinator runs in the repository's own folder, which doesn't say whose branch was asked from.
    if (coordinate && isTeammates(folder))
      throw new Error(`${folder} holds a teammate's pull request, so no coordinator starts for it.`);
    const at = worktree === null ? folder : await worktrees.makeFor(folder, worktree, promised);
    // A coordinator outlives the item it is first asked about, so the item isn't its own.
    const id = coordinate
      ? await coordinators.start(folder, as, from)
      : await sessions.start(at, as.mode, null, null, as.model, null, from);
    // Only once it runs: a folder no session can start in is no use to the next item.
    if (from) settings.rememberItemFolder(from, folder);
    return id;
  });
  const itemStartFolder = (
    organization: string,
    project: string,
    repositoryId: unknown,
    repository: unknown,
  ): string | null => {
    // A project can have many repositories, so its last folder may hold another one than the build's.
    const configured =
      typeof repositoryId === "string"
        ? settings.checkoutOf(`${organization}/${repositoryId}`)
        : settings.itemFolder({ organization, project });
    if (configured !== null && existsSync(configured)) return configured;
    if (typeof repositoryId !== "string") return null;
    const fromOpen = openSessionFolder(
      sessions.list(),
      { organization, repositoryId, repository: typeof repository === "string" ? repository : null },
      isTeammates,
    );
    return fromOpen !== null && existsSync(fromOpen) ? fromOpen : null;
  };
  handle(ITEM_START, (at): ItemStart => {
    const { organization, project, repositoryId, repository } = recordOf(at);
    if (typeof organization !== "string" || typeof project !== "string")
      throw new Error("A project has an organization and a name");
    const folder = itemStartFolder(organization, project, repositoryId, repository);
    if (folder !== null) knownFolders.hand([folder]);
    const adoTools = adoMcpServers(home, folder);
    return { folder, discussions: settings.readDiscussions(), ...(adoTools.length > 0 && { adoTools }) };
  });
  handle(SESSION_STOP, (id) => sessions.stop(idOf(id)));
  handle(SESSION_RESTART, async (arg) => {
    const id = idOf(arg);
    const session = sessions.list().find((s) => s.id === id);
    if (session?.folderGone) await worktrees.takeBack(session.cwd);
    await sessions.restart(id);
  });
  handle(SESSION_CONVERSATION, async (id) => {
    const claude = sessions.claudeSession(idOf(id));
    return claude === null ? [] : readPast(claude);
  });
  const linkOf = (id: string) => sessions.list().find((s) => s.id === id)?.link;
  handle(SESSION_UNSENT, (arg) => {
    const link = linkOf(idOf(arg));
    return link === undefined ? [] : waitingMessages.of(link);
  });
  handle(SESSION_KEEP_UNSENT, (arg) => {
    const { id, messages } = recordOf(arg);
    const unsent = unsentOf(messages);
    const link = linkOf(idOf(id));
    // Archiving ends the turn, so the window can still tell of one that is no longer listed.
    if (link === undefined) return;
    waitingMessages.keep(link, unsent, new Set(sessions.list().flatMap((s) => s.link ?? [])));
  });
  handle(QUIT_GET, () => quitAsk.quitting);
  handle(QUIT_ANSWER, (arg) => {
    const to = QUIT_ANSWERS.find((a) => a === arg);
    if (to === undefined) throw new Error("Quitting is answered with stay, now or later");
    quitAsk.answer(to);
  });
  handle(SESSION_MAKE_FOLDER, async (arg) => {
    const id = idOf(arg);
    const session = sessions.list().find((s) => s.id === id);
    if (!session) throw new Error(`No session ${id}`);
    await worktrees.makeAgain(session.cwd, { checkout: sessions.checkoutOf(id), folders: workedIn });
    await sessions.restart(id);
  });
  handle(SESSION_RENAME, (arg) => {
    const { id, title } = parseRenameArg(arg);
    sessions.rename(id, title);
  });
  handle(SESSION_DONE, (arg) => {
    const { id, done } = parseDoneArg(arg);
    sessions.markDone(id, done);
  });
  handle(SESSION_LOOK, (arg) => {
    const id = arg === null ? null : idOf(arg);
    looked.look(id);
    if (id !== null) sessions.seePush(id);
  });
  const readAt = (cwd: string) => {
    const open = sessions.open().flatMap((s) => s.resume ?? []);
    return sessionFolder(cwd, [...settings.archivedSessions(), ...open], {
      sessions: readFolder,
      conversation: readPast,
    });
  };
  /** What New session says of a new worktree of `folder` (decision 1601). */
  const worktreeFor = async (folder: string): Promise<WorktreeOffer> => {
    const checkout = checkoutOf(onDisk(folder));
    const beside = sessions
      .list()
      // A coordinator changes no file, and nor does a session that only reads.
      .filter((s) => !s.coordinator && !s.readOnly && s.state !== "queued" && checkoutOf(onDisk(s.cwd)) === checkout)
      .map((s) => s.id);
    const offer = await worktrees.offer(folder);
    // The next session in a worktree that is there, as New session in this folder starts it, means that very folder.
    const always = settings.startsInWorktree(folder) && !worktrees.isOne(folder);
    if ("cant" in offer) return { always, beside, ...offer };
    const named = (paths: string[]) => ({
      names: paths.slice(0, NAMED_FILES),
      more: Math.max(0, paths.length - NAMED_FILES),
    });
    return { always, beside, brings: named(offer.brings), misses: named(offer.misses) };
  };
  const listed = (id: unknown) => {
    const sessionId = idOf(id);
    const session = sessions.list().find((s) => s.id === sessionId);
    if (!session) throw new Error(`No session ${sessionId}`);
    return session;
  };
  handle(SESSION_WORKS_IN, (id) => Promise.all(itsFolders(listed(id)).map(worksIn)));
  handle(COORDINATOR_ADD_FOLDER, async (id) => {
    const coordinator = idOf(id);
    // Main opens the picker, so the page can't name a folder you didn't pick.
    const picked = await pickFolder("Add a folder to the coordinator");
    if (picked === null) return;
    if (isTeammates(picked))
      throw new Error(`${basename(picked)} holds a teammate's pull request, so no coordinator works there.`);
    await coordinators.addFolder(coordinator, picked);
  });
  handle(COORDINATOR_LIMITS, () => limits.now());
  handle(COORDINATOR_RAISE, () => limits.raise());
  handle(COORDINATOR_DECIDED, () => words.decided());
  handle(COORDINATOR_TAKE_BACK, async (arg) => {
    const { decision, turn } = recordOf(arg);
    if (typeof decision !== "string") throw new Error("A decision's id must be a string");
    const { since, end } = recordOf(turn);
    if (turn !== undefined && end !== "stop" && end !== "finish") throw new Error("A turn stops or finishes");
    const atWork = await coordinators.atWork(decision);
    // What you said was of the turn you were asked about, not of one that began since.
    if (atWork && atWork.since !== since) return atWork;
    coordinators.takeBack(decision, end === "stop");
    return null;
  });
  handle(COORDINATOR_RULES, (id) => coordinators.rules(idOf(id)));
  handle(COORDINATOR_ADD_RULE, (arg) => {
    const { id, folder, text } = recordOf(arg);
    if (typeof text !== "string") throw new Error("A rule must be a string");
    coordinators.addRule(idOf(id), itsFolderOf(folder), text);
  });
  handle(COORDINATOR_REMOVE_RULE, (arg) => {
    const { id, folder, rule } = recordOf(arg);
    if (typeof rule !== "string") throw new Error("A rule's id must be a string");
    coordinators.removeRule(idOf(id), itsFolderOf(folder), rule);
  });
  handle(COORDINATOR_NOTES, (id) => coordinators.notes(idOf(id)));
  handle(COORDINATOR_ADD_NOTE, (arg) => {
    const { id, folder, subject, text } = recordOf(arg);
    if (typeof subject !== "string" || typeof text !== "string") throw new Error("A note must be a string");
    coordinators.addNote(idOf(id), itsFolderOf(folder), subject, text);
  });
  handle(COORDINATOR_EDIT_NOTE, (arg) => {
    const { id, folder, note, text } = recordOf(arg);
    if (typeof note !== "string" || typeof text !== "string") throw new Error("A note must be a string");
    return coordinators.editNote(idOf(id), itsFolderOf(folder), note, text);
  });
  handle(COORDINATOR_REMOVE_NOTE, (arg) => {
    const { id, folder, note } = recordOf(arg);
    if (typeof note !== "string") throw new Error("A note's id must be a string");
    coordinators.removeNote(idOf(id), itsFolderOf(folder), note);
  });
  handle(COORDINATOR_LANDING, (id) => landings.of(idOf(id)));
  handle(COORDINATOR_MOVE, (arg) => {
    const { id, session, by } = recordOf(arg);
    if (by !== 1 && by !== -1) throw new Error("A session moves one place, by 1 or -1");
    return landings.move(idOf(id), idOf(session), by);
  });
  handle(COORDINATOR_PUSH, (arg) => {
    const { id, shown } = recordOf(arg);
    return landings.push(idOf(id), shownOf(shown));
  });
  handle(COORDINATOR_COMMIT, (arg) => {
    const { id, session, files } = recordOf(arg);
    if (typeof files !== "number") throw new Error("A commit takes how many files the page had");
    return landings.commit(idOf(id), idOf(session), files);
  });
  handle(SESSION_FOLDER, async (id) => {
    const session = listed(id);
    const read = await readAt(session.cwd);
    // It has no Review to show them in, and none of them are its own.
    return session.coordinator ? { ...read, uncommitted: 0, files: [] } : read;
  });
  handle(FOLDERS_READ, async (cwd) => {
    const folder = knownFolders.check(cwd, home);
    const [found, worktree, cloud] = await Promise.all([readAt(folder), worktreeFor(folder), readCloudStart(folder)]);
    const read = { ...found, worktree };
    const coordinator = coordinators.of(folder);
    if (!coordinator) return { ...read, cloud };
    const its = itsFolders(coordinator).find((one) => repositoryIn(one) === repositoryIn(folder));
    const running = sessions
      .list()
      .filter((s) => s.startedBy === coordinator.id && (s.state === "starting" || s.state === "running")).length;
    return { ...read, cloud, coordinator: { folder: its ?? coordinator.cwd, running, ...coordinator.coordinator } };
  });
  handle(CLOUD_OPEN, async (arg) => {
    const { cwd, task } = recordOf(arg);
    if (typeof task !== "string" || task.trim() === "") throw new Error("A cloud session needs a task");
    // Read again here, so the page can't have claude.ai opened on a repository of its own choosing.
    const folder = knownFolders.check(cwd, home);
    const cloud = await readCloudStart(folder);
    if ("refused" in cloud) throw new Error(cloud.refused);
    // The row first: once the browser has the task, nothing tells MoonVane whether it was sent.
    const origin = await originBranches(folder);
    const start = { repository: cloud.repository, folder, from: origin.start ?? cloud.from?.branch ?? null };
    const session = await cloudSessions.add(start, task, origin.claude);
    try {
      await openExternal(cloudSessionLink(session));
    } catch (err) {
      await cloudSessions.remove(session.id);
      throw err;
    }
    // The first row starts the timer.
    void cloudWatch.look();
    return session.id;
  });
  handle(CLOUD_LIST, () => cloudSessions.list());
  handle(CLOUD_SHOW, (id) => openExternal(cloudSessionLink(cloudSessions.get(idOf(id)))));
  handle(CLOUD_REMOVE, (id) => cloudSessions.remove(idOf(id)));
  handle(CLOUD_CHECK, () => cloudWatch.look());
  handle(CLOUD_FOLDER, async (arg) => {
    const { id, folder, repository } = cloudSessions.get(idOf(arg));
    const picked = await pickFolder(`Find ${basename(folder)}`);
    if (picked === null) return;
    const cloud = await readCloudStart(picked);
    if ("refused" in cloud) throw new Error(cloud.refused);
    // GitHub and Azure DevOps take a name in either case, and a clone keeps the one it was given.
    if (cloud.repository.toLowerCase() !== repository.toLowerCase())
      throw new Error(
        `${picked} has ${cloud.repository}, and this session works on ${repository}. Pick the folder that has that one.`,
      );
    await cloudSessions.moved(id, picked);
    knownFolders.hand([picked]);
    await cloudWatch.look();
  });
  handle(CLOUD_WORK, (id) => readWork(cloudSessions.get(idOf(id))));
  handle(CLOUD_PULL, (id) => openExternal(cloudPullLink(cloudSessions.get(idOf(id)))));
  handle(CLOUD_PULL_DRAFT, (id, change) => {
    const session = cloudSessions.get(idOf(id));
    if (change === null) return cloudPulls.draft(session, null);
    const { title, description, asked } = recordOf(change);
    if (typeof title !== "string" || typeof description !== "string" || typeof asked !== "string")
      throw new Error("MoonVane got a change it can't read.");
    return cloudPulls.draft(session, { now: { title, description }, asked });
  });
  handle(CLOUD_PULL_OPEN, async (id, text) => {
    const session = cloudSessions.get(idOf(id));
    const { pull, already } = await cloudPulls.open(session, pullTextOf(text));
    await cloudSessions.openedPull(session.id, pull).catch((err: unknown) => {
      const why = err instanceof Error ? err.message : String(err);
      throw new Error(`Pull request ${pull.number} is open on Azure DevOps, but MoonVane couldn't save that: ${why}`);
    });
    void cloudWatch.look();
    if (already)
      throw new Error(
        `${session.branch} has pull request ${pull.number} on Azure DevOps already, so nothing was sent.`,
      );
  });
  handle(CLOUD_DIFF, (id) => readDiff(cloudSessions.get(idOf(id))));
  handle(CLOUD_LINES, (id, blob) => {
    if (typeof blob !== "string") throw new Error("MoonVane got a lines request it can't read.");
    return blobLines(cloudSessions.get(idOf(id)).folder, blob);
  });
  handle(CLOUD_IMAGE, (id, blob) => {
    if (typeof blob !== "string") throw new Error("MoonVane got an image request it can't read.");
    return blobBase64(cloudSessions.get(idOf(id)).folder, blob);
  });
  const comingHome = new Map<string, Promise<{ session: string } | { asks: HomeAsk }>>();
  const bringHome = async (session: CloudSession, answer: HomeAnswer | null) => {
    // Asked again: the session that is in its worktree goes on as it is, and is told nothing twice.
    const there = sessions.list().find((s) => s.cwd === session.home?.cwd);
    if (there) return { session: there.id };
    const apart = await worktrees.apart(session.folder, session.branch, session.pushed?.sha);
    const asks = homeAsk(session, apart, answer);
    if (asks) return { asks };
    const sha = session.pushed?.sha;
    const cwd = await worktrees.makeOn(session.folder, session.branch, { ...(sha && { sha }), asItIs: apart !== null });
    // Before the session starts, so nothing that fails leaves one that was never told. The commits are only part of
    // the brief: where they can't be listed, it says so.
    const work = await readWork(session).catch((err: unknown) => ({
      failed: err instanceof Error ? err.message : String(err),
    }));
    // The row first: a session that doesn't get ready, or not before MoonVane quits, is listed all the same.
    await cloudSessions.broughtHome(session.id, { cwd, took: questionOf(session), sha, got: apart === null });
    const brief = homeBrief(session, work, await readBefore(session), apart && { ...apart, merge: answer === "merge" });
    return { session: await sessions.startWith(cwd, session.name, brief) };
  };
  handle(CLOUD_HOME, (arg, said) => {
    const answer = homeAnswerOf(said);
    const session = cloudSessions.get(idOf(arg));
    // Pressed again while it is on its way: both get the one session.
    const coming =
      comingHome.get(session.id) ?? bringHome(session, answer).finally(() => comingHome.delete(session.id));
    comingHome.set(session.id, coming);
    return coming;
  });
  const getting = new Map<string, Promise<Apart | null>>();
  /** Gets what the branch got since; `into` is the session that is to merge it where one asked, by its id. */
  const getSince = async (session: CloudSession, merge: boolean, into: string | null) => {
    const { folder, branch, pushed, home } = session;
    const there = sessions.list().filter((s) => s.cwd === home?.cwd);
    const cwd = there[0]?.cwd;
    if (!pushed || cwd === undefined)
      throw new Error("The session it was brought home to isn't open. Bring it home again.");
    // New files under a turn that runs aren't the ones Claude has read.
    const still = () => {
      if (sessions.worksIn(cwd)) throw new Error("Claude is at work in that worktree. Get them when it is done.");
    };
    still();
    const apart = await worktrees.apart(folder, branch, pushed.sha);
    if (apart && !merge) return apart;
    // Apart it moves nothing, and has origin's branch there to merge.
    await worktrees.makeOn(folder, branch, { sha: pushed.sha, asItIs: apart !== null, still });
    if (apart) {
      const words = mergeWords(session, apart);
      const asked = there.filter((s) => into === null || s.id === into);
      if (!asked.some((s) => sessions.say(s.id, words, { who: "moonvane", label: "from the cloud" })))
        throw new Error("The session it was brought home to isn't running. Start it again first.");
    }
    await cloudSessions.caughtUp(session.id, pushed.sha, apart === null);
    // A read that was under way may have listed them from before.
    void cloudWatch.look();
    return null;
  };
  handle(CLOUD_GET, (arg, merge, into) => {
    if (typeof merge !== "boolean" || (into !== null && typeof into !== "string"))
      throw new Error("MoonVane got a cloud session's commits asked for in a way it can't read.");
    const session = cloudSessions.get(idOf(arg));
    // Pressed twice, it is told once.
    const get = getting.get(session.id) ?? getSince(session, merge, into).finally(() => getting.delete(session.id));
    getting.set(session.id, get);
    return get;
  });
  handle(CLOUD_LEAVE, (arg) => {
    const { id, pushed } = cloudSessions.get(idOf(arg));
    if (!pushed) throw new Error("This cloud session has pushed nothing yet");
    return cloudSessions.caughtUp(id, pushed.sha, false);
  });
  // Answers still in the outbox were meant, as on quitting: they reach the session before it stops.
  handle(SESSION_ARCHIVE, async (id, goesOn) => {
    const sessionId = idOf(id);
    await flushNeedsYou(sessionId);
    const cwd = sessions.list().find((s) => s.id === sessionId)?.cwd;
    const hasRun = sessions.claudeSession(sessionId) !== null;
    await sessions.archive(sessionId);
    if (cwd === undefined || goesOn === true) return null;
    const end = await worktrees.remove(cwd, openFolders);
    // One that waited in the queue, or never started, may not have had a worktree to miss.
    return end !== null && "gone" in end && !hasRun ? null : end;
  });

  // --- Workspaces ---
  handle(WORKSPACES_LIST, () => workspaceStore.list());
  handle(WORKSPACE_MOVE, (arg) => {
    const { session, to } = recordOf(arg);
    workspaceStore.move(idOf(session), targetOf(to));
  });
  handle(WORKSPACE_ACTIVATE, (session) => workspaceStore.activate(idOf(session)));
  handle(WORKSPACE_PIN, (arg) => {
    const { session, on } = recordOf(arg);
    if (typeof on !== "boolean") throw new Error("A pin is on or off");
    workspaceStore.pin(idOf(session), on, (s) => plans.phasesBefore(s));
  });
  handle(WORKSPACE_RESIZE, (arg) => {
    const { split, ratio } = parseResizeArg(arg);
    workspaceStore.resize(split, ratio);
  });
  handle(WORKSPACE_EVEN, (row) => {
    if (typeof row !== "string") throw new Error("Even sizes takes a workspace");
    workspaceStore.even(row);
  });

  // --- Folders, setup checks, launch, settings/theme shortcuts, Claude defaults ---
  handle(FOLDERS_PICK, async () => {
    const picked = await pickFolder("Start a session in");
    if (picked) knownFolders.hand([picked]);
    return picked;
  });
  ipcMain.on(FOLDERS_DROPPED, (e, path: unknown) => {
    const dir = fromPage(e) ? droppedFolder(path) : null;
    if (dir) return knownFolders.hand([dir]);
    log.warn(`refused ${FOLDERS_DROPPED} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  handle(LAUNCH_OPEN_AT, () => settings.openAt());
  handle(FOLDERS_RECENT, async () => {
    const own = (await readHistory()).filter((s) => !isTeammates(s.cwd));
    const recent = recentFolders(await worktrees.startedIn(own), exists, RECENT_FOLDERS);
    knownFolders.hand(recent.map((f) => f.path));
    return recent;
  });
  const currentSetupChecks = () =>
    setupChecks({
      env,
      home: homedir,
      platform,
      packaged,
      exists,
      loadToken: readToken,
      sessionHost: sessionHostPath(),
      notifications: settings.notifications(),
      notificationsSupported: notificationsSupported(),
      dockBadge: settings.dockBadge(),
    });
  handle(SETUP_CHECKS, currentSetupChecks);
  handle(THEME_TOGGLE, () => settings.toggleTheme());
  handle(WINDOW_CONTROL, (action) => controlWindow(parseWindowControl(action)));
  // The session menu's Reset: read each time, since the CLI or Settings may have changed the files.
  handle(CLAUDE_MODE, (cwd) => settings.defaultMode(knownFolders.check(cwd, home)));
  handle(CLAUDE_MODEL, () => {
    const t = now();
    if (!modelLabel || t - modelLabel.at > MODEL_LABEL_MS) modelLabel = { at: t, label: readModelLabel() };
    return modelLabel.label;
  });

  // --- History ---
  handle(HISTORY_LIST, async () => {
    const past = await pastSessions();
    knownFolders.hand(past.map((s) => s.cwd));
    return past;
  });
  handle(HISTORY_DECISIONS, async (): Promise<PastDecision[]> => readSurfaces().decisions);
  handle(HISTORY_SCREENS, async (): Promise<PastScreen[]> => readSurfaces().screens);
  handle(HISTORY_SEARCH, (arg) => {
    const { query, ids } = parseHistorySearchArg(arg);
    return searchPast(query, ids);
  });
  // Core checks it is a session id before reading anything.
  handle(HISTORY_ARCHIVED, () => settings.archivedSessions());
  handle(HISTORY_ARCHIVE, (arg) => {
    const { id, archived } = parseHistoryArchiveArg(arg);
    return settings.archivePastSession(id, archived);
  });
  handle(HISTORY_PLANS, () => plans.past());
  handle(HISTORY_PREVIEW, (id) => {
    if (typeof id !== "string") throw new Error("A past session's id must be a string");
    return previewPast(id);
  });
  /** The folder a past session goes on in, with its worktree put back if archiving it removed that. */
  const folderAgain = async (cwd: string) => {
    await worktrees.bringBack(cwd);
    return projectFolder(cwd, home);
  };
  handle(HISTORY_REOPEN, async (id) => {
    const past = await pastSession(id);
    const review = reviewedIn(past.cwd);
    if (review) return reopenReview(review.key, past.sessionId);
    return sessions.reopen(await folderAgain(past.cwd), past.sessionId);
  });
  handle(HISTORY_CONTINUE, async (id) => {
    const past = await pastSession(id);
    if (reviewedIn(past.cwd)) throw new Error("A pull request has one review session. Reopen goes on with it.");
    return sessions.continueFrom(await folderAgain(past.cwd), past.sessionId);
  });

  handle(HISTORY_KEPT, async () => worktrees.keptFor(await readHistory(), openFolders()));
  handle(HISTORY_BRING_BACK, async (id) => worktrees.bringBack((await pastSession(id)).cwd));

  handle(SURFACE_SAVE_TEMPLATE, async (cwd, dsl) => {
    if (typeof dsl !== "string") throw new Error("A surface's source must be a string");
    // With the worktree gone, its repository is where a new session finds the template.
    const repository = typeof cwd === "string" ? await worktrees.removedOf(cwd) : null;
    return saveTemplate(repository ?? knownFolders.check(cwd, home), dsl);
  });

  // --- Review ---
  handle(REVIEW_DIFF, (sessionId, scope) => {
    if (typeof sessionId !== "string") throw new Error("MoonVane got a review request it can't read.");
    return reviews.diff(sessionId, parseReviewScope(scope));
  });
  handle(REVIEW_CHANGED, (sessionId) => {
    if (typeof sessionId !== "string") throw new Error("MoonVane got a review request it can't read.");
    return reviews.changed(sessionId);
  });
  handle(REVIEW_NEWER, (sessionId) => {
    if (typeof sessionId !== "string") throw new Error("MoonVane got a review request it can't read.");
    return reviews.newer(sessionId);
  });
  handle(REVIEW_DONE, (sessionId) => {
    if (typeof sessionId !== "string") throw new Error("MoonVane got a review it can't read.");
    return reviews.reviewed(sessionId);
  });
  handle(REVIEW_LINES, (sessionId, blob) => {
    if (typeof sessionId !== "string" || typeof blob !== "string")
      throw new Error("MoonVane got a lines request it can't read.");
    return reviews.lines(sessionId, blob);
  });
  handle(REVIEW_IMAGE, (sessionId, blob) => {
    if (typeof sessionId !== "string" || typeof blob !== "string")
      throw new Error("MoonVane got an image request it can't read.");
    return reviews.image(sessionId, blob);
  });
  handle(REVIEW_REVERT, (sessionId, path, hunk) => {
    if (typeof sessionId !== "string" || typeof path !== "string")
      throw new Error("MoonVane got a revert request it can't read.");
    return reviews.revert(sessionId, path, hunkOf(hunk));
  });
  handle(REVIEW_OPEN, (sessionId, path, line) => {
    const open = parseReviewOpenArg(sessionId, path, line);
    return openExternal(reviews.editorLink(open.sessionId, open.path, open.line));
  });

  // --- Plans & Handoffs ---
  handle(PLAN_OPEN, (cwd) => plans.open(cwd));
  handle(PLAN_RUN, async (arg) => {
    const { cwd, item = null } = recordOf(arg);
    const from = item === null ? null : sessionItemOf(item);
    const run = await plans.run(arg, from);
    if (run && from) settings.rememberItemFolder(from, knownFolders.check(cwd, home));
    return run;
  });
  handle(PLAN_SAVE, (cwd, draft, file) => savedPlans.save(cwd, draft, file));
  handle(PLAN_ENDING, (cwd) => savedPlans.ending(cwd));
  handle(PLAN_DRAFT, (cwd, goal) => drafts.draft(cwd, goal));
  handle(PLAN_CHANGE, (cwd, draft, asked) => drafts.change(cwd, draft, asked));
  handle(PLAN_DRAFT_CANCEL, () => drafts.cancel());
  handle(PLAN_GET, (id) => plans.view(id));
  handle(PHASE_GET, (id) => plans.phaseChecks(id));
  handle(PLAN_STOP, (id) => plans.stop(id));
  handle(PLAN_UNQUEUED, (id, text) => plans.unqueued(id, text));
  handle(HANDOFF_WRITE, (id) => plans.writeHandoff(id));
  handle(HANDOFF_SAVE, (file, outline) => plans.saveHandoff(file, outline));
  handle(HANDOFF_START, (file, mode, model) => plans.startHandoff(file, mode, model));
  handle(HANDOFF_READ, (file) => plans.readHandoff(file));
  handle(HANDOFF_ASK, async (from, question) => {
    // It is asked in the folder it ran in, which no session keeps after that.
    const past = typeof from === "string" && SESSION_ID.test(from) ? await findPast(from) : null;
    const back = past !== null && (await worktrees.bringBack(past.cwd));
    try {
      return await plans.askPhase(from, question);
    } finally {
      if (back) void worktrees.remove(past.cwd, openFolders);
    }
  });

  return {
    /** The sessions you worked in at `since` or later, newest first, without those on a teammate's pull request. */
    workedInSince: async (since: Date) =>
      (
        await worktrees.startedIn(
          (await readHistory()).filter((s) => s.lastModified >= since.getTime() && !isTeammates(s.cwd)),
        )
      ).map((s) => ({ title: s.title, folder: basename(s.cwd) })),
    currentSetupChecks,
    invalidateModelLabel: () => {
      modelLabel = null;
    },
  };
}
