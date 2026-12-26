// MoonVane: an Electron window around native AG-UI + DSL sessions. The main process runs each session's host in a
// utilityProcess in a project folder (src/main/sessions/sessions.ts), serves the renderer itself, and follows each session's cards
// and surfaces over its process's port so that they reach the user as notifications while the window is hidden.

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir, release } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  AzureDevOps,
  beforeOf,
  criteriaToCheck,
  editOf,
  linkAskOf,
  linkedPullOf,
  moreOf,
  moveOf,
  newTasksOf,
  type PullSession,
  pictureOf,
  replyToOf,
  searchOf,
  setAsideOf,
  signInFile,
  upToOf,
  workItemKeyOf,
} from "@moonvane/azure-devops";
import type { Builds, InboxPull, NamedRepo } from "@moonvane/azure-devops/protocol";
import { PROJECTS_ROOT } from "@moonvane/core/cwd";
import { claudeSources, type ModelInfo } from "@moonvane/core/default-model";
import { buildSdkEnv, checkClaudeAccount } from "@moonvane/core/env";
import { historyMessages, lastCalls, listHistory, recentFolders, sessionTitle } from "@moonvane/core/history";
import { askHost, type Host, type HostProcess, STOP } from "@moonvane/core/host-ask";
import type { Doing, FollowMsg, HostMsg, WriteMsg } from "@moonvane/core/protocol";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  type MenuItemConstructorOptions,
  MessageChannelMain,
  Notification,
  nativeImage,
  nativeTheme,
  type OpenDialogOptions,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
  utilityProcess,
} from "electron";
import { waitingBuilds } from "../shared/cards.js";
import { Entries } from "../shared/entries.js";
import { EXAMPLE_SCHEME } from "../shared/example.js";
import { costs } from "../shared/limits.js";
import { givenName, nameOf } from "../shared/session-name.js";
import { codeLookOf } from "../shared/settings.js";
import { onScreenWith } from "../shared/workspaces.js";
import { dirFromArgv } from "./app/cli-launch.js";
import { diagnostics, type Versions } from "./app/diagnostics.js";
import { DrawingGuard, type RunningDrawing } from "./app/drawing-guard.js";
import { ErrorBannerQueue } from "./app/error-banner.js";
import { type LineLog, openLineLog, openLog, shownWith, withErrorId } from "./app/log.js";
import { HostRegistry, QuitSequence } from "./app/quit.js";
import { QuitAsk, READS_MS } from "./app/quit-ask.js";
import {
  allowsPermission,
  appLogsDir,
  DRAWING_SCHEME,
  devOpsSyncPath,
  hasUserDataDirSwitch,
  isDrawing,
  KnownFolders,
  moveKladlerProfile,
  NO_NETWORK,
  PAGE_ORIGIN,
  PAGE_URL,
  pinnedUserDataDir,
  readOnlyHost,
  sessionArgs,
  sessionHost,
  staysInWindow,
} from "./app/shell.js";
import { readAzurePull } from "./cloud/cloud-azure.js";
import { draftPull } from "./cloud/cloud-pull-draft.js";
import { openAzurePull } from "./cloud/cloud-pull-open.js";
import { CloudSessions } from "./cloud/cloud-sessions.js";
import { CloudWatch, originBranches, readOrigin } from "./cloud/cloud-watch.js";
import { briefIn, Coordinators } from "./coordinator/coordinator.js";
import { Landings } from "./coordinator/landing.js";
import { landingPulls } from "./coordinator/landing-pulls.js";
import { CoordinatorLimits } from "./coordinator/limits.js";
import { Notes } from "./coordinator/notes.js";
import { Wakes } from "./coordinator/wakes.js";
import { Words } from "./coordinator/words.js";
import { Worktrees, worktreeOf, worktreeRepository } from "./coordinator/worktrees.js";
import { branchOfSession, buildsWithSessions } from "./devops/build-items.js";
import { redact } from "./feedback/feedback.js";
import { FEEDBACK_REPO } from "./feedback/feedback-issue.js";
import { Alerts, type TrayEntry } from "./needs-you/alerts.js";
import { NeedsYou } from "./needs-you/needs-you.js";
import { KeepAwake } from "./phone/keep-awake.js";
import { PhoneFollows } from "./phone/phone-follows.js";
import { PHONE_PORT, PhoneLink } from "./phone/phone-link.js";
import { linkOf, phoneShownOf, sessionOf, takesMessages } from "./phone/phone-list.js";
import { PhoneMessages } from "./phone/phone-messages.js";
import { PhonePushes } from "./phone/phone-pushes.js";
import { phoneSends } from "./phone/phone-sends.js";
import { Phones } from "./phone/phones.js";
import { servePhone } from "./phone/serve-phone.js";
import { Tailscale } from "./phone/tailscale.js";
import { PlanDrafts } from "./plans/drafts.js";
import { Plans } from "./plans/plans.js";
import { SavedPlans } from "./plans/saved-plans.js";
import { Follows, followAnswerOf, sessionBranch } from "./pulls/follows.js";
import {
  serveClaudeAccount,
  serveDevOps,
  serveErrors,
  serveFeedback,
  serveNeedsYou,
  servePulls,
  serveSettings,
  serveSprint,
  serveUsage,
  syncedPulls,
  yourPulls as yourPullsOf,
} from "./pulls/main-pulls.js";
import { pullChecks } from "./pulls/pull-checks.js";
import { checkedIn, DoneChecks } from "./sessions/done-checks.js";
import { FolderEditors } from "./sessions/editors.js";
import { Forecasts } from "./sessions/forecast.js";
import { Looked } from "./sessions/looked.js";
import { serveSessions } from "./sessions/main-sessions.js";
import { hasStart, Reviews } from "./sessions/review.js";
import { SessionNames } from "./sessions/session-names.js";
import { KILL_MS, SessionPool } from "./sessions/session-pool.js";
import { type ReviewPull, Sessions } from "./sessions/sessions.js";
import { spendFile } from "./sessions/spend.js";
import { WaitingMessages } from "./sessions/waiting-messages.js";
import { branchIn, WorkLeft, workLeftIn } from "./sessions/work-left.js";
import { ClaudeAccountStore, claudeTokenFile } from "./settings/claude-token.js";
import { MainSettings } from "./settings/main-settings.js";
import { TourMarksFile } from "./settings/tour-marks.js";
import {
  createOpenFileQueue,
  DOCK_RECENT_FOLDERS,
  type DockMenuItem,
  dockFolders,
  dockMenuFor,
  folderFromSecondInstance,
} from "./windows/dock.js";
import { launchBanner } from "./windows/launch-failures.js";
import { MainWindows } from "./windows/main-windows.js";
import { WorkspaceStore } from "./windows/workspace-store.js";

/** This repository: main.js runs from dist/main/. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sessionHostPath = () => sessionHost(root, app.isPackaged ? process.resourcesPath : null);

/** 1 MB a file, two old files kept: enough for a few days of the main process. */
const LOG_BYTES = 1_000_000;
// Pin the profile and log folders (MoonVane on macOS, moonvane on Linux) unless an explicit --user-data-dir isolates
// the launch, after moving Klådler's old folders to those names once (decision 0038).
const explicitProfile = hasUserDataDirSwitch(process.argv, app.commandLine.hasSwitch("user-data-dir"));
let profileMoves: { from: string; to: string }[] = [];
try {
  profileMoves = moveKladlerProfile(process.platform, app.getPath("appData"), app.getPath("home"), explicitProfile);
} catch (err) {
  dialog.showErrorBox(
    "Couldn't move your Klådler profile",
    `${err instanceof Error ? err.message : String(err)}\n\nMove the folder by hand, or quit what holds it open, and start again.`,
  );
  // Synchronous on purpose: going on would create an empty profile, and the next launch would no longer move the old.
  process.exit(1);
}
app.commandLine.appendSwitch("host-resolver-rules", NO_NETWORK.hostRules);
app.on("web-contents-created", (_e, contents) => contents.setWebRTCIPHandlingPolicy(NO_NETWORK.webRtc));
const pinnedProfile = pinnedUserDataDir(process.platform, app.getPath("appData"), explicitProfile);
if (pinnedProfile) app.setPath("userData", pinnedProfile);
app.setAppLogsPath(
  appLogsDir(process.platform, app.getPath("home"), join(app.getPath("userData"), "logs"), explicitProfile),
);
const log = openLog(app.getPath("logs"), "main", LOG_BYTES);
log.info(`MoonVane ${app.getVersion()} started (${process.platform}, Electron ${process.versions.electron})`);
for (const { from, to } of profileMoves) log.info(`Moved ${from} to ${to}`);

/** Non-modal runtime error banners pushed to the main window (src/shared/ipc.ts's ErrorsBridge; written in src/preload/preload.cts too). */
const ERRORS_CHANGED = "errors:changed";
const QUIT_CHANGED = "quit:changed";
const SETUP_CHECKS_CHANGED = "setup:checks-changed";

const errorBanners = new ErrorBannerQueue((list) => {
  if (win && !win.isDestroyed()) win.webContents.send(ERRORS_CHANGED, list);
});

/**
 * Reports a runtime error in the main window's non-modal inline banner (buffering until the window mounts),
 * falling back to `dialog.showErrorBox` only before Electron is ready or on a fatal startup error when no window
 * can open. While quitting, non-fatal errors are only logged.
 */
function reportError(title: string, detail: string, options?: { fatal?: boolean }): void {
  if (options?.fatal || !app.isReady()) {
    dialog.showErrorBox(title, detail);
    return;
  }
  if (quitting) return;
  errorBanners.push(title, detail);
}

// An error nothing else caught still reaches the user, with an id they can find in the log.
/**
 * A catch for a promise nothing waits on: logs the error and shows it in an inline banner titled `title`, with its id.
 * While quitting it is only logged: closing a window aborts its load.
 */
const showFailure = (title: string, context: string) => shownWith(log, context, (text) => reportError(title, text));

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (err: unknown) => {
    const id = log.error(event, err);
    reportError("MoonVane hit an error", withErrorId(err instanceof Error ? err.message : String(err), id));
  });
}

// A page that died can't say so itself. "clean-exit" is a window that closed.
app.on("render-process-gone", (_e, contents, { reason, exitCode }) => {
  if (reason === "clean-exit") return;
  const id = log.error(`the page of ${contents.getURL()} ended`, `${reason} (${exitCode})`);
  if (contents === win?.webContents) windows.pageEnded(PAGE_URL, id);
});

/** Push channels main sends to the window and panel; invoke/on channels live in src/main/sessions/main-sessions.ts and src/main/pulls/main-pulls.ts. */
const SESSIONS_CHANGED = "sessions:changed";
const LIMITS_CHANGED = "coordinator:limits-changed";
const DECIDED_CHANGED = "coordinator:decided-changed";
const RULES_CHANGED = "coordinator:rules-changed";
const LANDING_CHANGED = "coordinator:landing-changed";
const NOTES_CHANGED = "coordinator:notes-changed";
/** What the Tour marks features by (src/shared/ipc.ts's TourBridge; written in src/preload/preload.cts too). */
const TOUR_MARKS = "tour:marks";
const TOUR_CHANGED = "tour:marks-changed";
const TOUR_TRIED = "tour:tried";
const TOUR_CLOSED = "tour:closed";
const TOUR_FORGET = "tour:forget";
const WORKSPACES_CHANGED = "workspaces:changed";
const CLOUD_CHANGED = "cloud:changed";
const USAGE_WARNING_CHANGED = "usage:warning-changed";
const HANDOFF_AT_CHANGED = "handoff:at-changed";
const DRAWING_ENDED = "drawing:ended";
const DRAWING_ASK_FRAMES = "drawing:ask-frames";
const DRAWING_FRAMES = "drawing:frames";
const SPINNER_CHANGED = "look:spinner-changed";
const CODE_LOOK_CHANGED = "look:code-changed";
const VIM_CHANGED = "keys:vim-changed";
const PLAN_CHANGED = "plan:changed";
const PHASE_DONE = "phase:done";
const PHASE_NEXT = "phase:next";
/** Send feedback (plan step 8): main shows the frozen window to the page, which sends back the report. */
const FEEDBACK_OPEN = "feedback:open";
const PULLS_CHANGED = "pulls:changed";
const PULLS_COMMENTS_CHANGED = "pulls:comments-changed";
/** Your open work items (src/shared/ipc.ts's WorkBridge; written in src/preload/preload.cts too). */
const WORK_GET = "work:get";
const WORK_CHANGED = "work:changed";
const WORK_READ = "work:read";
const WORK_STAND_UP = "work:stand-up";

/** The discussions that concern you (src/shared/ipc.ts's DiscussionsBridge; written in src/preload/preload.cts too). */
const DISCUSSIONS_GET = "discussions:get";
const DISCUSSIONS_CHANGED = "discussions:changed";
const DISCUSSIONS_READ = "discussions:read";
const DISCUSSIONS_SET_ASIDE = "discussions:set-aside";

/** The failed builds on your branches (src/shared/ipc.ts's BuildsBridge; written in src/preload/preload.cts too). */
const BUILDS_GET = "builds:get";
const BUILDS_CHANGED = "builds:changed";

/** One work item's page (src/shared/ipc.ts's ItemsBridge; written in src/preload/preload.cts too). */
const ITEM_KNOWN = "item:known";
const ITEM_READ = "item:read";
const ITEM_CHECK = "item:check";
const ITEM_SPLIT = "item:split";
const ITEM_HISTORY = "item:history";
const ITEM_DRAFT = "item:draft";
const ITEM_SUM_UP = "item:sum-up";
const ITEM_TEAMMATES = "item:teammates";
const ITEM_PEOPLE = "item:people";
const ITEM_LINKABLES = "item:linkables";
const ITEM_ORGANIZATIONS = "item:organizations";
const ITEM_PICTURE = "item:picture";
const OUTBOX_GET = "outbox:get";
const OUTBOX_CHANGED = "outbox:changed";
const OUTBOX_DROP = "outbox:drop";
const OUTBOX_SEND = "outbox:send";
const ITEM_COMMENT = "item:comment";
const ITEM_STATES = "item:states";
const ITEM_SPRINTS = "item:sprints";
const ITEM_MOVE = "item:move";
const ITEM_CREATE_TASKS = "item:create-tasks";
const ITEM_EDIT = "item:edit";
const ITEM_LINK = "item:link";
const FOLLOWS_GET = "follows:get";
const FOLLOWS_CHANGED = "follows:changed";
const FOLLOWS_ANSWER = "follows:answer";

/** All items (src/shared/ipc.ts's SearchBridge; written in src/preload/preload.cts too). */
const SEARCH_FIND = "search:find";
const SEARCH_MORE = "search:more";
/** The Needs you queue's push channels (src/shared/ipc.ts's NeedsYouBridge; written in src/preload/preload.cts too). */
const NEEDS_YOU_QUEUE = "needs-you:queue";
const NEEDS_YOU_JUMP = "needs-you:jump";
const NEEDS_YOU_CHIME = "needs-you:chime";
const NEEDS_YOU_EARLIER = "needs-you:earlier";
/** ⌥⌘J (Ctrl+Alt+J elsewhere): from any app, the window comes forward on the next card that waits. */
const JUMP_KEY = "Alt+CommandOrControl+J";
/** How long quitting waits for the outbox's answers to reach their sessions before it stops them. */
const QUIT_FLUSH_MS = 3000;

// Before ready: the page's scheme acts like https (its own origin, fetch, module scripts, storage).
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  // A drawing with code (decision 0095): an origin of its own, so the page may frame it and it gets nothing of the page's.
  { scheme: DRAWING_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } },
  // The Tour's example (decision 1750): the same, for the app itself on made-up data.
  { scheme: EXAMPLE_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } },
]);

let win: BrowserWindow | null = null;
let quitting = false;

// Single-instance lock is scoped per userData dir, so isolated --user-data-dir / test launches still run in parallel.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.quit();

/** `--dir <path>` or MOONVANE_DIR. Everything after `--` goes to vc. */
function projectDir(argv: string[]): string | null {
  return dirFromArgv(argv, process.env.MOONVANE_DIR);
}

/** Starts a session in `dir` from an OS entry point (Dock drop, Dock menu, or `moonvane .` second instance). */
function openFolderInSession(dir: string): void {
  knownFolders.hand([dir]);
  if (process.platform === "darwin") app.focus({ steal: true });
  showWindow();
  if (!sessions) return;
  sessions
    .start(dir, null)
    .then(() => showWindow(), showFailure("MoonVane couldn't start a session", `starting a session in ${dir}`));
}

const openFiles = createOpenFileQueue(openFolderInSession);

app.on("open-file", (e, filePath) => {
  e.preventDefault();
  const dir = openFiles.receive(filePath);
  if (!dir) log.warn(`ignored dropped item: ${filePath}`);
});

app.on("second-instance", (_e, argv, workingDirectory) => {
  if (process.platform === "darwin") app.focus({ steal: true });
  showWindow();
  const parsed = folderFromSecondInstance(argv, workingDirectory);
  if (!parsed) return;
  if ("error" in parsed) {
    reportError("MoonVane couldn't open the folder", parsed.error);
    return;
  }
  openFiles.receive(parsed.dir);
});

function dockMenuTemplate(items: readonly DockMenuItem[]): MenuItemConstructorOptions[] {
  return items.map((item): MenuItemConstructorOptions => {
    if ("submenu" in item) return { label: item.label, submenu: dockMenuTemplate(item.submenu) };
    if (item.action === "start") {
      return { label: item.label, enabled: item.enabled, click: () => openFolderInSession(item.folder) };
    }
    return { label: item.label, enabled: item.enabled };
  });
}

let dockMenuGen = 0;

/** Refreshes the macOS Dock menu ("New session in ▸") from active sessions and recent Claude Code folders. */
async function refreshDockMenu(): Promise<void> {
  if (process.platform !== "darwin" || !app.dock) return;
  const gen = ++dockMenuGen;
  try {
    const own = (await listHistory()).filter((s) => !devOps.isTeammates(s.cwd));
    const recent = recentFolders(await worktrees.startedIn(own), existsSync, DOCK_RECENT_FOLDERS);
    if (gen !== dockMenuGen) return;
    knownFolders.hand(recent.map((f) => f.path));
    const folders = dockFolders(
      sessions?.list().flatMap((s) => (s.readOnly ? [] : (s.worktreeOf?.folder ?? s.cwd))) ?? [],
      recent,
      DOCK_RECENT_FOLDERS,
    );
    app.dock.setMenu(Menu.buildFromTemplate(dockMenuTemplate(dockMenuFor(folders))));
  } catch (err) {
    log.warn(`couldn't refresh the Dock menu: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The cloud sessions opened on claude.ai, whose rows take their state from GitHub (decision 1546). */
const cloudSessions = new CloudSessions({
  file: join(app.getPath("userData"), "cloud-sessions.json"),
  newId: () => `cloud-${randomUUID()}`,
  now: Date.now,
  onChange: (next) => {
    win?.webContents.send(CLOUD_CHANGED, next);
    entries.onCloud(next);
  },
});
/** Reads their branches on GitHub and Azure DevOps; a read that fails is on the row, in git's words. */
const cloudWatch = new CloudWatch({
  sessions: () => cloudSessions.list(),
  read: (session) => readOrigin(session, (its) => readAzurePull(devOps, its)),
  saw: (id, seen) => cloudSessions.saw(id, seen),
  failed: (id, err) => cloudSessions.failed(id, err),
});

/** In the profile, beside the logs' folder: the sessions open when MoonVane last ran and their workspaces (plan M2, M8). */
const workspaceStore = new WorkspaceStore({
  file: join(app.getPath("userData"), "open-sessions.json"),
  onChange: (next) => win?.webContents.send(WORKSPACES_CHANGED, next),
  onSaveError: (err) => {
    const id = log.error("saving the open sessions", err);
    reportError(
      "MoonVane can't remember its sessions",
      withErrorId(`They won't come back on the next launch. ${err instanceof Error ? err.message : String(err)}`, id),
    );
  },
  onError: (what, err) => log.error(what, err),
});
/** What sessions spent each day, for the usage popover. */
const spend = spendFile(join(app.getPath("userData"), "spend.json"));
/** Session display details for Needs you's Earlier history and the Status ring tray. */
function sessionMeta(id: string): { sessionName: string; cwd: string; claudeSession: string | null } {
  const info = sessions?.list().find((s) => s.id === id);
  const cwd = info?.cwd ?? "";
  return {
    sessionName: info ? nameOf(info) : `Session ${id}`,
    cwd,
    claudeSession: sessions && info ? sessions.claudeSession(id) : null,
  };
}
/** Plan runs, phase checks and handoffs (plan M4, decision 0017): one deep module owning plans.json, watchers and handoffs. */
const plans = new Plans({
  file: join(app.getPath("userData"), "plans.json"),
  sessions: () => sessions,
  ask: (request, parse) => askHost(planHostOf("Claude's handoff"), request, parse),
  pickPlan: pickPlanFile,
  folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
  yourPulls: () => yourPulls(),
  phaseEnd: () => settingsStore.current.phaseEnd,
  onPlanChanged: (id, view) => win?.webContents.send(PLAN_CHANGED, id, view),
  onPhaseLinked: (id, before) => workspaceStore.sharePin(before, id),
  onPhaseDone: (id, done) => win?.webContents.send(PHASE_DONE, id, done),
  onPhaseNext: (step) => win?.webContents.send(PHASE_NEXT, step),
  onRunError: (err) => {
    const id = log.error("following a plan run", err);
    reportError("MoonVane lost track of a plan run", withErrorId(err instanceof Error ? err.message : String(err), id));
  },
  log,
});
/** The plans written in the New plan sheet (plan PN2, decision 0069). */
const savedPlans = new SavedPlans({
  folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
  phaseEnd: () => settingsStore.current.phaseEnd,
  hasRun: (file) => plans.hasRun(file),
});

/** Plans Claude drafts from a goal, before they are files. */
const drafts = new PlanDrafts({
  ask: (request, parse, signal) => askHost(planHostOf("Claude's plan"), request, parse, signal),
  folder: (cwd) => knownFolders.check(cwd, app.getPath("home")),
  log,
});

function vcPassThrough(argv: string[]): string[] {
  const i = argv.indexOf("--");
  return i >= 0 ? argv.slice(i + 1) : [];
}

/** Each session's log, kept across its restarts, so one writer ever rotates its file. */
const sessionLogs = new Map<string, LineLog>();
/** How long quitting waits for the sessions' last lines to reach their logs. */
const LOG_FLUSH_MS = 1000;

/** Session `id`'s own log file (plan 7b), written off the main thread: a session can print many lines a second. */
function sessionLogOf(id: string): LineLog {
  const known = sessionLogs.get(id);
  if (known !== undefined) return known;
  let failedOnce = false;
  const made = openLineLog(app.getPath("logs"), `session-${id}`, LOG_BYTES, (err) => {
    const errorId = log.error(`writing session ${id}'s log`, err);
    // Once per session: a full disk fails every batch the same way.
    if (failedOnce) return;
    failedOnce = true;
    reportError(
      "MoonVane can't write a session's log",
      withErrorId(err instanceof Error ? err.message : String(err), errorId),
    );
  });
  sessionLogs.set(id, made);
  return made;
}

/** Flushes any final queued lines of a removed session's log, then drops its map entry so archived sessions don't leak. */
function dropSessionLog(id: string): void {
  const entry = sessionLogs.get(id);
  if (!entry) return;
  const remove = () => {
    if (sessionLogs.get(id) === entry) sessionLogs.delete(id);
  };
  void entry.flushed().then(remove, remove);
}

/** The folders the page may name: those main handed it, and its sessions' own. */
const knownFolders = new KnownFolders(() => sessions?.list() ?? []);

/** Answers a session whose open surface shows its branch's pull request checks, from the last sync of the inbox. */
async function answerPullChecks(all: Sessions, id: string, ask: number): Promise<void> {
  const cwd = all.list().find((s) => s.id === id)?.cwd;
  if (cwd === undefined) return;
  const value = await pullChecks(cwd, devOps.state()).catch((err: unknown) => ({
    error: err instanceof Error ? err.message : String(err),
  }));
  all.send(id, { type: "feed", ask, value });
}

/**
 * Each session runs vc's session host in a utilityProcess (plan 0d1, step 2a) on Electron's own Node, so a Finder
 * launch needs no Node on PATH, and Electron reaps it when the app quits.
 */
/** What the Dock icon and closing the window need to know of a session: whether it works. */
function tellAlerts(id: string, msg: HostMsg): void {
  if (msg.type === "turn" || msg.type === "idle") alerts.onTurn(id, msg.type === "turn", wakes.onWake(id));
  if (msg.type === "background") alerts.onBackground(id, msg.running);
  keepAwake.look();
  quitAsk.look(msg.type === "background" && !msg.running ? READS_MS : undefined);
}

/**
 * Whether `msg` comes when the branch of the session's folder can be another: around its turns, and as one starts
 * beside another session's, also while no window is in front.
 */
const canSwitch = (all: Sessions, msg: HostMsg): boolean =>
  msg.type === "ready" || msg.type === "idle" || (msg.type === "turn" && all.workSideBySide());

/** A message from a session's active host about the session itself: turns, trust, spend, phase_done and title. */
function fromHost(all: Sessions, id: string, msg: HostMsg): void {
  if (msg.type === "ready") plans.onHostReady(id);
  if (msg.type === "turn") {
    void reviews.turnStarted(id);
    plans.turnStarted(id);
  }
  if (msg.type === "failed") plans.turnFailed(id, msg.error);
  if (msg.type === "interrupted") plans.turnInterrupted(id);
  tellAlerts(id, msg);
  const trust = (to: string) => all.send(to, { type: "trusted", folders: settingsStore.current.trustedFolders });
  // Another session's card may ask about the same settings, such as in a worktree of this repository.
  if (msg.type === "trust")
    settingsStore.rememberTrust(msg.cwd, msg.fingerprint, () => {
      for (const other of all.list()) trust(other.id);
    });
  // It may have been starting as you trusted one, with the folders from before, or as you changed a setting.
  if (msg.type === "ready") {
    trust(id);
    all.send(id, { type: "code-drawings", on: settingsStore.current.codeDrawings });
  }
  if (msg.type === "sent") plans.messageSent(id, msg.text);
  if (msg.type === "phase-done") plans.calledDone(id);
  if (msg.type === "feed") void answerPullChecks(all, id, msg.ask);
  // The popover reads the same file, so a failure here shows there.
  if (msg.type === "spent") {
    spend.add(msg.usd, Date.now()).catch((err: unknown) => log.error("adding spend", err));
    const by = costs(all.list(), id);
    if (by) limits.spent(all.linkOf(by.id), msg.usd);
  }
  if (msg.type === "rate-limits") limits.heard(msg.rateLimits);
  if (msg.type === "session" && msg.id !== null) void needsYou.sessionLearned(id, msg.id);
  sessionNames.heard(id, msg);
}

function sessionsFor(host: string, extra: string[]): Sessions {
  sessionPool ??= new SessionPool({
    fork: () => {
      if (!existsSync(host)) {
        throw new Error(`Session host is not built: ${host} is missing. Run npm run core:build.`);
      }
      return utilityProcess.fork(host, ["--pool"], {
        stdio: "pipe",
        serviceName: "moonvane session",
        env: {
          ...process.env,
          MOONVANE_PAGE_ORIGIN: PAGE_ORIGIN,
        },
      });
    },
    makeChannel: () => new MessageChannelMain(),
    onPoolLog: (stream, chunk) => {
      const text = chunk.toString();
      if (stream === "stderr") {
        process.stderr.write(text);
        if (text.trim()) log.warn(`session pool: ${text.trimEnd()}`);
      } else {
        process.stdout.write(text);
      }
    },
    onKilled: (id, pid, also) => {
      const started = Array.isArray(also)
        ? also.length > 0
          ? `, and the processes it started (${also.join(", ")})`
          : ""
        : `; couldn't end the processes it started, so its Claude Code may still be running: ${also.message}`;
      const said = `didn't exit within ${KILL_MS / 1000} s of stop, so MoonVane sent the pool SIGKILL (pid ${pid})${started}`;
      log.warn(`session ${id} ${said}`);
      sessionLogOf(id).warn(said);
    },
    onHung: (id) => {
      const said = `didn't exit within ${KILL_MS / 1000} s of stop while sibling sessions are running, so MoonVane detached it without killing the shared pool`;
      log.warn(`session ${id} ${said}`);
      sessionLogOf(id).warn(said);
    },
  });
  const pool = sessionPool;
  const all: Sessions = new Sessions(
    (cwd, start, id) =>
      pool.spawn(
        id,
        cwd,
        [
          ...sessionArgs(
            extra,
            start,
            worktreeRepository(worktreesDir(), cwd),
            worktreeOf(worktreesDir(), cwd) !== null,
          ),
          ...(settingsStore.current.codeDrawings ? ["--code-drawings"] : []),
        ],
        JSON.stringify(settingsStore.current.trustedFolders),
        claudeAccount.token(),
      ),
    {
      forked(id, child) {
        // Any lingering cards from a replaced run leave before the new host posts its list.
        needsYou.onSessionEnded(id);
        sessionNames.started(id);
        const sessionLog = sessionLogOf(id);
        log.info(`session ${id} started (pid ${child.pid}), logging to ${sessionLog.path}`);
        sessionLog.info(`started (pid ${child.pid})`);
        if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => sessionLog.info(l));
        if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => sessionLog.warn(l));
        child.stdout?.on("data", (d: Buffer) => process.stdout.write(d));
        child.stderr?.on("data", (d: Buffer) => process.stderr.write(d));
      },
      message(id, msg) {
        needsYou.onHostMessage(id, msg);
        fromHost(all, id, msg);
        if (msg.type === "coordinate") void coordinators.answer(id, msg.ask, msg.call).then(countDecided);
        if (msg.type === "card-closed") coordinators.drop(id, msg.id);
        coordinators.heard(id, msg);
        wakes.heard(id, msg);
        if (canSwitch(all, msg)) void workLeft.look();
        tellPhones(id, msg);
        if (msg.type === "idle") {
          plans.turnEnded(id);
          landings.turnEnded(id);
          doneChecks.turnEnded(id);
          looked.turnEnded(id);
          forecasts.turnEnded(id);
        }
      },
      badMessage(id, data) {
        log.warn(`ignored a message from the session in ${id}: ${JSON.stringify(data).slice(0, 200)}`);
      },
      exited(id, unexpected) {
        plans.sessionExited(id, unexpected);
        needsYou.onSessionEnded(id);
        coordinators.drop(id);
        wakes.exited(id);
        onDoing(id, null);
        void workLeft.look();
      },
      worktreeOf: (cwd) => worktreeOf(worktreesDir(), cwd),
      isGone: (cwd) => worktrees.isGone(cwd),
      lostFrom: ({ id, cwd }) =>
        worktrees.lostFrom(cwd, { checkout: sessions?.checkoutOf(id), folders: workedIn }).catch((err: unknown) => {
          log.error(`looking for the branch of ${cwd}, which is gone`, err);
          return null;
        }),
      beforeBrief(id) {
        try {
          return coordinators.notesFor(id);
        } catch (err) {
          // Without them it still has its brief, and can start.
          showFailure("A session started without the coordinator's notes", `reading the notes for session ${id}`)(err);
          return null;
        }
      },
      changed(list) {
        const activeIds = new Set(list.map((s) => s.id));
        for (const s of list) if (hasStart(s)) void reviews.track(s.id, s.cwd);
        reviews.prune(activeIds);
        sessionNames.prune(activeIds);
        for (const id of sessionLogs.keys()) if (!activeIds.has(id)) dropSessionLog(id);
        alerts.onSessionsChanged(list);
        quitAsk.look();
        entries.onSessions(list);
        coordinators.follow(list);
        doneChecks.look();
        looked.track(list);
        editors.track();
        forecasts.track(list);
        win?.webContents.send(SESSIONS_CHANGED, list);
        panel?.webContents.send(SESSIONS_CHANGED, list);
        phoneLink.listChanged();
        keepAwake.look();
        workspaceStore.syncSessions(all);
        const claudeSessions = list.map((s) => ({ id: s.id, claude: all.claudeSession(s.id) }));
        void plans.sync(claudeSessions);
        void refreshDockMenu();
        // Last: when it finds something new, the list is sent again.
        countDecided();
      },
      pushFailed(info, err) {
        const id = log.error(`the push to !${info.pull?.id} under review in session ${info.id}`, err);
        reportError(
          `Couldn't bring a push into the review of !${info.pull?.id}`,
          withErrorId(err instanceof Error ? err.message : String(err), id),
        );
      },
      died(info) {
        const id = log.error(`session ${info.id} in ${info.cwd} stopped (${info.exitCode})`, info.error);
        reportError("A session stopped", withErrorId(info.error ?? "", id));
      },
    },
    devOps,
  );
  return all;
}

let panel: BrowserWindow | null = null;
const sessionNames = new SessionNames({
  claudeSession: (id) => sessions?.claudeSession(id) ?? null,
  read: async (id, claude) => {
    const cwd = sessions?.list().find((s) => s.id === id)?.cwd;
    return cwd ? sessionTitle(claude, cwd) : null;
  },
  note: (id, task) => sessions?.describe(id, task),
  failed: (id, err) => log.error(`reading what session ${id} is about`, err),
});

/** Names the Spark to macOS. Any UUID will do, but it must stay the same. */
const TRAY_ID = "6f0b8a52-3c1d-4e7a-9b64-2d5e8c7f1a90";

/** MoonVane's windows, page serving, context menus, link guards, tray, answer panel and app menu (src/main/windows/main-windows.ts). */
/** The window's drawings with code, each with what its process uses. */
function runningDrawings(): RunningDrawing[] {
  if (!win || win.isDestroyed()) return [];
  const page = win.webContents.mainFrame;
  const used = new Map(app.getAppMetrics().map((metric) => [metric.pid, metric]));
  return page.framesInSubtree.flatMap((frame) => {
    if (frame.isDestroyed() || !isDrawing(frame.url) || frame.osProcessId === page.osProcessId) return [];
    const { pid, cpu, memory } = used.get(frame.osProcessId) ?? {};
    if (!pid || !cpu || !memory) return [];
    const { host } = new URL(frame.url);
    return [{ host, pid, cpuSeconds: cpu.cumulativeCPUUsage ?? 0, megabytes: memory.workingSetSize / 1024 }];
  });
}

const drawingGuard = new DrawingGuard({
  running: runningDrawings,
  end: (pid) => process.kill(pid, "SIGKILL"),
  onEnd: (host, why) => {
    if (why !== "crashed") log.warn(`ended a drawing with code: ${typeof why === "string" ? why : "left"}`);
    if (win && !win.isDestroyed()) win.webContents.send(DRAWING_ENDED, host, why);
  },
  askFrames: () => {
    if (win && !win.isDestroyed()) win.webContents.send(DRAWING_ASK_FRAMES);
  },
});

const windows = new MainWindows<BrowserWindow, Menu>({
  platform: process.platform,
  appName: app.name,
  iconsDir: join(root, "assets", "icons"),
  preloads: {
    main: join(root, "dist", "preload", "preload.cjs"),
    panel: join(root, "dist", "preload", "preload-panel.cjs"),
  },
  jumpKey: JUMP_KEY,
  jumpChannel: NEEDS_YOU_JUMP,
  isQuitting: () => quitting,
  mayQuit: () => quitAsk.mayQuit(),
  quit: () => app.quit(),
  setInDock: (shown) => {
    if (!app.dock || app.dock.isVisible() === shown) return;
    if (!shown) app.dock.hide();
    // An app back in the Dock isn't in front until it takes the focus again.
    else
      app.dock.show().then(
        () => {
          alerts.onDockShown();
          app.focus({ steal: true });
        },
        showFailure("MoonVane couldn't go back to the Dock", "showing the Dock icon"),
      );
  },
  statusRingEnabled: () => settingsStore.current.statusRing,
  systemJumpEnabled: () => settingsStore.current.systemJump,
  log,
  onError: (title, detail) => reportError(title, detail),
  onWindowLost: (title, detail) => dialog.showErrorBox(title, detail),
  focusApp: () => app.focus({ steal: true }),
  openExternal: (target) => shell.openExternal(target),
  writeClipboard: (text) => clipboard.writeText(text),
  revealLogs: () => shell.showItemInFolder(log.path),
  copyDiagnostics: () => void copyDiagnostics(),
  openFeedback: () => void openFeedback(),
  zoom: (zoom) => {
    settingsStore.set("zoom", zoom).catch(showFailure("MoonVane couldn't save the zoom", "saving the zoom"));
  },
  registerAppProtocol: (handler) => protocol.handle("app", handler),
  registerDrawingProtocol: (handler) => protocol.handle(DRAWING_SCHEME, handler),
  registerExampleProtocol: (handler) => protocol.handle(EXAMPLE_SCHEME, handler),
  watchDrawings: () => drawingGuard.watch(),
  codeDrawings: () => settingsStore.current.codeDrawings,
  createBrowserWindow: (options) => new BrowserWindow(options),
  createTray: ({ path, resizeHeight }) => {
    const icon = nativeImage.createFromPath(path);
    // The id lets macOS keep the Spark where the user dragged it (⌘-drag) the next time MoonVane starts.
    return resizeHeight === null ? new Tray(icon, TRAY_ID) : new Tray(icon.resize({ height: resizeHeight }));
  },
  menu: {
    build: (template) => Menu.buildFromTemplate(template),
    setApplication: (m) => Menu.setApplicationMenu(m),
    popup: (m, w) => m.popup({ window: w }),
  },
  screen: {
    getCursorScreenPoint: () => screen.getCursorScreenPoint(),
    getDisplayNearestPoint: (point) => screen.getDisplayNearestPoint(point),
  },
  globalShortcut: {
    isRegistered: (accelerator) => globalShortcut.isRegistered(accelerator),
    register: (accelerator, callback) =>
      globalShortcut.register(accelerator, () => {
        // The page never hears this key.
        tourMarks.tried("next-card-from-any-app");
        callback();
      }),
  },
  alerts: {
    onMainWindowFocused: () => alerts.onMainWindowFocused(),
    answerFromOutside: (sessionId, cardId, index) => alerts.answerFromOutside(sessionId, cardId, index),
    refreshTray: () => alerts.refreshTray(),
  },
  onWindowsChanged: ({ main, panel: nextPanel }) => {
    win = main;
    panel = nextPanel;
  },
});

const servePage = (webDist: string): void => windows.servePage(webDist);
const createWindow = (url: string): BrowserWindow => {
  const w = windows.createWindow(url);
  // A page in a drawing would start without MoonVane's seal on the clipboard. Its first script can't run before this:
  // main has to answer for the page, and hears of its frame first.
  w.webContents.on("frame-created", (_e, { frame }) => {
    const drawing = frame?.parent;
    if (!drawing || !isDrawing(drawing.url)) return;
    drawingGuard.stop(new URL(drawing.url).host, drawing.osProcessId, "frame");
  });
  // Wherever it goes, that is stopped, and leaves Chromium's error page or nothing in its place. Not `will-frame-navigate`:
  // that isn't told of an address that the window's own policy refuses first.
  w.webContents.on("did-start-navigation", ({ frame, url: address, isSameDocument }) => {
    if (isSameDocument || !frame || !isDrawing(frame.url)) return;
    drawingGuard.left(new URL(frame.url).host, address);
  });
  return w;
};
const showWindow = (): void => windows.showWindow();
const jumpTo = (id: string | null): void => windows.jumpTo(id);
const showTray = (count: number, entries: readonly TrayEntry[]): void => windows.showTray(count, entries);
const applyStatusRing = (): void => windows.applyStatusRing();
const createPanel = (): BrowserWindow => windows.createPanel();
const fromPanel = (e: IpcMainInvokeEvent): boolean => windows.fromPanel(e);
const holdJump = (): boolean => windows.holdJump();
const applyJump = (): void => windows.applyJump();

/** Nobody at the computer for this long isn't looking at the window in front there. */
const LEFT_ALONE_S = 120;

const alerts = new Alerts({
  showNotice(spec) {
    if (!Notification.isSupported()) return null;
    const n = new Notification({
      // Settings' chime stands in for the system sound; with Sound off the system decides, as before.
      silent: spec.silent,
      title: spec.title,
      body: spec.body,
      ...(spec.actions ? { actions: spec.actions.map((text) => ({ type: "button" as const, text })) } : {}),
    });
    n.on("failed", (_e, error) => log.error("notification failed", error));
    n.on("click", spec.onClick);
    if (spec.onAction) n.on("action", (_e, index) => spec.onAction?.(index));
    n.show();
    return { close: () => n.close() };
  },
  setBadge: (count) => app.setBadgeCount(count),
  setDockIcon: (file) => app.dock?.setIcon(nativeImage.createFromPath(join(root, "assets", "icons", file))),
  bounceDock: (type) => app.dock?.bounce(type),
  chime: () => win?.webContents.send(NEEDS_YOU_CHIME),
  hasCoordinator: (id) => sessions?.list().some((s) => s.id === id && s.startedBy !== undefined) ?? false,
  leftAlone: () => powerMonitor.getSystemIdleState(LEFT_ALONE_S) !== "active",
  tellPhones: (e) => {
    if (!settingsStore.current.phone) return;
    const id = sessionOf(e);
    const session = linkOf(id, { sessions: sessions?.list() ?? [] });
    void phonePushes.tell(id === null ? null : sessionMeta(id).sessionName, { session, card: e.card.id });
  },
  updateTray: (count, entries) => showTray(count, entries),
  jumpTo,
  windowState: () =>
    win ? { visible: win.isVisible(), minimized: win.isMinimized(), focused: win.isFocused() } : null,
  isAnyWindowFocused: () => BrowserWindow.getFocusedWindow() !== null,
  isDark: () => nativeTheme.shouldUseDarkColors,
  readSettings: () => settingsStore.current,
  sessionName: (id) => sessionMeta(id).sessionName,
  card: (sessionId, cardId) => needsYou.card(sessionId, cardId),
  answerCard: (sessionId, msg) => needsYou.answer(sessionId, msg),
});

const entries = new Entries(
  (change) => {
    alerts.onEntriesChanged(change);
    const queue = [change.entries, needsYou.sending, settingsStore.current.queueOrder];
    win?.webContents.send(NEEDS_YOU_QUEUE, ...queue);
    panel?.webContents.send(NEEDS_YOU_QUEUE, ...queue);
    phoneLink.listChanged();
    keepAwake.look();
    quitAsk.look();
  },
  (id) => sessionMeta(id).sessionName,
  () => {
    const { countComments: comments, countMentions: mentions, countBuilds: builds } = settingsStore.current;
    return { comments, mentions, builds };
  },
);

const needsYou = new NeedsYou(
  {
    changed: (...cards) => entries.onCards(...cards),
    earlierChanged: (asks) => win?.webContents.send(NEEDS_YOU_EARLIER, asks),
  },
  (sessionId, msg) =>
    // Main starts a coordinator's sessions itself, on this press alone: no session is told of it to start them.
    msg.type === "answer" && "start" in msg.answer
      ? coordinators.startProposal(sessionId, msg.id, msg.answer.start)
      : (sessions?.send(sessionId, msg) ?? false),
  () => ({
    outboxMs: settingsStore.current.undoWindow * 1000,
    screens: settingsStore.current.countScreens,
    order: settingsStore.current.queueOrder,
  }),
  {
    file: join(app.getPath("userData"), "needs-you-history.json"),
    sessionMeta,
    onError: (err) => log.error("saving needs-you-history.json", err),
  },
);

/** Only the window's top frame on the page's origin may use the bridge; vc's screens are frames on other ports. */
function fromPage(e: IpcMainEvent | IpcMainInvokeEvent, appUrl: string): boolean {
  const frame = e.senderFrame;
  return (
    win !== null &&
    frame !== null &&
    e.sender === win.webContents &&
    frame === win.webContents.mainFrame &&
    staysInWindow(frame.url, appUrl)
  );
}

/** Answers `channel` for MoonVane's page only: any other sender gets an error. */
function handle(channel: string, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (e, ...args: unknown[]) => {
    if (!fromPage(e, PAGE_URL)) throw new Error(`${channel} is only for MoonVane's page`);
    return fn(...args);
  });
}

/** Where sent feedback is kept on this computer (decision 0014). */
const feedbackDir = () => join(app.getPath("userData"), "feedback");

/** Help › Send feedback (⇧⌘F): the window as it is now, for the page's feedback view to mark up. */
async function openFeedback(): Promise<void> {
  if (!win) return;
  try {
    const shot = await win.webContents.capturePage();
    win.webContents.send(FEEDBACK_OPEN, shot.toDataURL(), redact(feedbackDir(), homedir()), FEEDBACK_REPO);
  } catch (err) {
    const id = log.error("taking the window's screenshot for feedback", err);
    reportError(
      "MoonVane could not take a screenshot",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  }
}

/** The version, and in a build from a checkout (`npm start`) the commit it was built from. */
async function versionText(): Promise<string> {
  const version = `MoonVane ${app.getVersion()}, ${process.platform} ${process.arch} ${release()}`;
  if (app.isPackaged) return version;
  // A build run outside a checkout, or without git, still sends its feedback; the text says why the commit is missing.
  const commit = await new Promise<string>((resolve) =>
    execFile("git", ["-C", app.getAppPath(), "rev-parse", "--short", "HEAD"], (err, out) =>
      resolve(err ? `unknown (${err.message.split("\n")[0]})` : out.trim()),
    ),
  );
  return `${version}, commit ${commit}`;
}

/** Who edited what in a folder that sessions share, for Review (SS7). */
const editors = new FolderEditors({
  sessions: () => sessions?.list() ?? [],
  claudeSession: (id) => sessions?.claudeSession(id) ?? null,
  nameOf: (s) => sessionMeta(s.id).sessionName,
  projects: PROJECTS_ROOT,
});

/** What each session changed, for the Review tab (plan step 6). */
const reviews = new Reviews((id, since, committed) => editors.since(id, since, committed));

/** The folders of the open sessions, and those you worked in before: one of them has the repository of a worktree that is gone. */
async function workedIn(): Promise<string[]> {
  const open = sessions?.list().flatMap((s) => [s.cwd, ...(s.folders ?? []), ...(s.startedIn ? [s.startedIn] : [])]);
  const before = await worktrees.startedIn(await listHistory());
  return [...new Set([...(open ?? []), ...before.map((s) => s.cwd)])].filter((folder) => existsSync(folder));
}

/** What each session's folder holds that isn't committed or pushed, for its row (plan SW1). */
const workLeft = new WorkLeft({
  before: () => sessions?.stopGone(),
  sessions: () => sessions?.list() ?? [],
  read: workLeftIn,
  note: (cwd, left) => sessions?.noteWorkLeft(cwd, left),
  readBranch: branchIn,
  noteBranch: (cwd, branch, shared) => sessions?.noteBranch(cwd, branch, shared),
  switchedBy: (cwd, since, branch) => editors.switchedBy(cwd, since, branch),
  failed: (cwd, err) => log.error(`reading the branch and what isn't committed or pushed in ${cwd}`, err),
  settled: () => {
    sessions?.markFinished((id) => needsYou.waiting.some((w) => w.sessionId === id));
    wakes.settled();
    void landings.look();
    forecasts.look();
  },
  // Behind other windows too while sessions work side by side: one that switches the branch does it to the others.
  inFront: () => !quitting && (win?.isFocused() === true || sessions?.workSideBySide() === true),
});

/** Which sessions' work would conflict if merged now, for their rows (plan AW4). */
const forecasts = new Forecasts({
  sessions: () => sessions?.list() ?? [],
  note: (id, clashes) => sessions?.noteWouldConflict(id, clashes),
  compared: () => wakes.compared(),
  failed: (repository, err) => log.error(`forecasting merges between the sessions in ${repository}`, err),
});

/** What changed in each session's folder since you last looked at the session, for its row (plan AW3). */
const looked = new Looked({
  sessions: () => sessions?.list() ?? [],
  onScreenWith: (id) => onScreenWith(workspaceStore.list(), id),
  keep: (id) => reviews.lookedAway(id),
  count: (id) => reviews.sinceLooked(id),
  note: (id, since) => sessions?.noteSinceLooked(id, since),
  saw: (id, at) => sessions?.noteLookedAt(id, at),
  failed: (id, err) => log.error(`counting what changed in session ${id} since you looked`, err),
  now: Date.now,
});

/** What each coordinator decided since you last looked at its conversation, for Needs you's quiet row. */
const countDecided = () => sessions?.countDecided((coordinator, at) => words.decidedSince(coordinator, at));

/** How each done session's work was checked, for its row (plan AW1). */
const doneChecks = new DoneChecks({
  sessions: () => sessions?.list() ?? [],
  claudeSession: (id) => sessions?.claudeSession(id) ?? null,
  projects: PROJECTS_ROOT,
  note: (id, checked) => sessions?.noteChecked(id, checked),
  failed: (id, err) => log.error(`reading how session ${id}'s work was checked`, err),
});

/** Every active `askHost` utilityProcess (handoffs, Ask phase N, PR reads and PR questions), stopped on quit. */
const readOnlyHosts = new HostRegistry();

/** Forks a host module of MoonVane's build in `cwd`, for one ask, passing the active Claude token over IPC. */
function forkHost(path: string, name: string, cwd: string): HostProcess {
  if (!existsSync(path)) throw new Error(`${name} is not built: ${path} is missing. Run npm run build.`);
  const child = readOnlyHosts.track(utilityProcess.fork(path, [], { stdio: "pipe", serviceName: name, cwd }));
  return {
    get pid() {
      return child.pid;
    },
    stdout: child.stdout,
    stderr: child.stderr,
    postMessage(msg: unknown) {
      // Without a token no request goes out, but the host still has to stop.
      if (msg === STOP || typeof msg !== "object" || msg === null) child.postMessage(msg);
      else child.postMessage({ ...msg, token: claudeAccount.token() });
    },
    once: (event, fn) => child.once(event as never, fn as never),
    kill: () => child.kill(),
  };
}

/**
 * Claude's read-only host in its own process: it answers once, with the outline (a handoff), the answer to a question
 * (Ask phase N) or a plan, and stops itself after 5 minutes (with main's watchdog behind it).
 */
const planHostOf = (name: string): Host => ({
  name,
  fork: (cwd) => forkHost(readOnlyHost(root, app.isPackaged ? process.resourcesPath : null), name, cwd),
  log,
});

/** Asks the user for the plan file to run in `folder`, which has no default one; null when they cancel. */
async function pickPlanFile(folder: string): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: "Run a plan as phases",
    defaultPath: folder,
    filters: [{ name: "Markdown", extensions: ["md"] }],
    properties: ["openFile"],
  };
  const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

/** The user's own pull requests in Azure DevOps; null while the inbox has none to say, as when signed out. */
const yourPulls = (): InboxPull[] | null => yourPullsOf(devOps.state());

/** Where the sessions a coordinator starts get their worktrees. */
const worktreesDir = () => join(app.getPath("userData"), "worktrees");
const worktrees = new Worktrees(worktreesDir());

let sessions: Sessions | null = null;
/** What the Tour marks features by: only its own page's channels, below, write it. */
const tourMarks = new TourMarksFile({
  file: join(app.getPath("userData"), "tour.json"),
  on: () => settingsStore.current.tourMarks,
  changed: (marks) => win?.webContents.send(TOUR_CHANGED, marks),
  failed: showFailure("MoonVane can't keep what the Tour marks", "saving tour.json"),
});
/** What a coordinator's sessions are held to (decision 0087): only Settings and Raise for today change it. */
const limits = new CoordinatorLimits({
  file: join(app.getPath("userData"), "coordinator-limits.json"),
  settings: () => ({
    sessions: settingsStore.current.coordinatorSessions,
    turns: settingsStore.current.coordinatorTurns,
    dollars: settingsStore.current.coordinatorDollars,
    share: settingsStore.current.coordinatorShare,
  }),
  changed: (now, before) => {
    win?.webContents.send(LIMITS_CHANGED, now);
    wakes.limitsChanged(now, before);
    coordinators.startWaiting();
  },
  failed: showFailure("MoonVane can't keep what your coordinators are held to", "saving coordinator-limits.json"),
});
/** What each coordinator may act under without you, and what it sent (decision 0078). */
const words = new Words(
  join(app.getPath("userData"), "coordinators.json"),
  (err) => {
    const id = log.error("saving coordinators.json", err);
    reportError(
      "MoonVane can't keep what your coordinator may do",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  },
  () => {
    win?.webContents.send(DECIDED_CHANGED, words.decided());
    // A standing rule is for every coordinator of its repository.
    for (const s of sessions?.list() ?? [])
      if (s.coordinator) win?.webContents.send(RULES_CHANGED, s.id, coordinators.rules(s.id));
    // Later, as this can run while the sessions tell of a change: counting now would have the older list sent last.
    queueMicrotask(countDecided);
  },
);
/** What a coordinator is told of its repository's sessions (decision 0071). */
const coordinators = new Coordinators({
  sessions: () => sessions,
  nameOf: (id) => sessionMeta(id).sessionName,
  cardWaits: (id) => needsYou.waitsIn(id),
  conversation: (claude) => historyMessages(claude),
  limits: () => limits.now(),
  worktrees,
  words,
  notes: new Notes(join(app.getPath("userData"), "coordinator-notes"), () => {
    for (const s of sessions?.list() ?? [])
      try {
        if (s.coordinator) win?.webContents.send(NOTES_CHANGED, s.id, coordinators.notes(s.id));
      } catch (err) {
        // The note is written: that another repository's can't be read is no reason to say that it isn't.
        showFailure("MoonVane can't read a coordinator's notes", `reading the notes of session ${s.id}`)(err);
      }
  }),
  catchUp: (id, room) => wakes.catchUp(id, room),
  tookBack: (id) => wakes.tookBack(id),
  leftQueue: (id, error) => wakes.leftQueue(id, error),
  failed: (id, err) => log.error(`counting what session ${id} did since it got a message`, err),
});
/** What happened in a coordinator's sessions, and when it is told (decision 0077). */
const wakes = new Wakes({
  sessions: () => sessions,
  nameOf: (id) => sessionMeta(id).sessionName,
  cardWaits: (id) => needsYou.waitsIn(id),
  conversation: (claude) => historyMessages(claude),
  lastCalls,
  checked: (claude, cwd) => checkedIn(claude, cwd, PROJECTS_ROOT),
  workLeft: workLeftIn,
  words,
  limits: () => limits.now(),
  failed: (id, err) => log.error(`reading what session ${id} did, for its coordinator`, err),
});
/** The order each coordinator's sessions land in (decision 0084). */
const landings = new Landings({
  sessions: () => sessions,
  nameOf: (id) => sessionMeta(id).sessionName,
  titleOf: (id) => {
    const info = sessions?.list().find((s) => s.id === id);
    return info ? givenName(info) : `Session ${id}`;
  },
  cardWaits: (id) => needsYou.waitsIn(id),
  file: join(app.getPath("userData"), "landing.json"),
  landed: join(app.getPath("userData"), "landed.json"),
  changed: (id, landings) => win?.webContents.send(LANDING_CHANGED, id, landings),
  failed: (id, err) => log.error(`working out the order the sessions of coordinator ${id} land in`, err),
  pulls: landingPulls(() => devOps),
  brief: async (id) => {
    const claude = sessions?.claudeSession(id) ?? null;
    // All of it: the brief is what the conversation begins with.
    return claude === null ? "" : briefIn(await historyMessages(claude, undefined, Number.POSITIVE_INFINITY));
  },
  pullOpen: (id, open) => sessions?.notePullOpen(id, open),
  pushed: (id, by, err) => {
    if (err === undefined) {
      log.info(`pushed the branch of session ${id}, as you pressed Push in this order`);
      wakes.pushed(id, by);
    } else log.error(`pushing the branch of session ${id} and opening its pull request`, err);
    // The rows count what isn't pushed.
    void workLeft.look();
  },
  committed: (id) => {
    log.info(`committed what session ${id} had left, as you pressed Commit on its row`);
    // With all of it committed the session can be done.
    void workLeft.look();
  },
});
/** Reads one of the profile's files; one that can't be read is said, with what goes on instead. */
function load(what: { load: () => void }, file: string, title: string, instead: string): void {
  try {
    what.load();
  } catch (err) {
    const id = log.error(`reading ${file}`, err);
    const why = err instanceof Error ? err.message : String(err);
    reportError(title, withErrorId(`${why}\n\n${instead}`, id));
  }
}

/** What you told coordinators and the orders you set, each from its file; one that can't be read starts empty. */
function loadCoordinators(): void {
  load(
    words,
    "coordinators.json",
    "MoonVane can't read what your coordinators may do",
    "What you told them before counts as no word any more.",
  );
  load(
    landings,
    "landing.json",
    "MoonVane can't read the order you set in Landing",
    "It goes by its own order until you set one again.",
  );
  load(
    limits,
    "coordinator-limits.json",
    "MoonVane can't read what your coordinators were held to",
    "It goes by the 5-hour window the next turn reports and counts today's dollars from nothing. A raise for today no longer holds.",
  );
  load(
    landings.landed,
    "landed.json",
    "MoonVane can't read what it pushed from Landing",
    "Landing goes by what git knows of the remote.",
  );
}
let sessionPool: SessionPool | null = null;

/** How long quitting waits for sessions and read-only hosts to exit cleanly before killing the shared pool process. */
const QUIT_DRAIN_MS = 3_000;
/** How long quitting waits for queued open-sessions.json and settings writes to land on disk. */
const STORE_FLUSH_MS = 2_000;

/** macOS and Linux say that they shut down right before they quit each app; one that was called off is over by then. */
const SHUTDOWN_MS = 60_000;
let shutdownAt: number | null = null;
void app.whenReady().then(() => powerMonitor.on("shutdown", () => (shutdownAt = Date.now())));

/** The sessions that get a message of yours once they run: the window has it, and quitting would cut its turn off. */
const startingWithMessage = () =>
  (sessions?.list() ?? [])
    .filter(({ link, state }) => state === "starting" && waitingMessages.of(link ?? "").length > 0)
    .map(({ id }) => id);

const quitAsk = new QuitAsk({
  busy: () =>
    [...new Set([...alerts.atWork, ...startingWithMessage()])].map((id) => {
      const allowed = needsYou.allowed(id);
      return { id, ...(allowed && { allowed }), ...(needsYou.waitsIn(id) && { asks: true as const }) };
    }),
  canAsk: () => !!win && !win.isDestroyed() && !(shutdownAt !== null && Date.now() - shutdownAt < SHUTDOWN_MS),
  show: () => {
    // Another app is in front when the Spark's menu is used.
    app.focus({ steal: true });
    showWindow();
  },
  changed: (quitting) => {
    if (win && !win.isDestroyed()) win.webContents.send(QUIT_CHANGED, quitting);
  },
  goes: () => needsYou.takeBackAllowed(),
  quit: () => app.quit(),
});

const quitSequence = new QuitSequence({
  mayQuit: () => quitAsk.mayQuit(),
  hasPendingAnswers: () => needsYou.sending.length > 0 || needsYou.flushing,
  // A trust answer's "Remember" comes back as a settings write: the quit waits for it, or it is lost.
  // Quits anyway once it has said so: a failed send must not keep the app from quitting.
  flushAnswers: () =>
    needsYou
      .flush(QUIT_FLUSH_MS)
      .then(() => settingsStore.flushed())
      .catch(showFailure("Some answers may not have reached their sessions", "sending held answers on quit"))
      .then(() => undefined),
  beginShutdown: () => {
    quitting = true;
    looked.quit();
    workspaceStore.freezeForQuit();
    waitingMessages.freezeForQuit();
    settingsStore.dispose();
    alerts.clearAll();
    devOps.stop();
  },
  drainSessions: () => {
    const active = sessions;
    const stops = (active?.list() ?? []).map((s) => Promise.resolve().then(() => active?.stop(s.id)));
    // Quitting before a host has ended would cut off its stop, and leave Claude Code running.
    return Promise.allSettled([...stops, readOnlyHosts.dispose(), worktrees.stop()]).then(() => undefined);
  },
  disposePool: () => sessionPool?.dispose(),
  flushStores: () =>
    Promise.allSettled([
      workspaceStore.flushed(),
      waitingMessages.flushed(),
      settingsStore.flushed(),
      phoneLink.quit(),
    ]).then(() => undefined),
  flushLogs: () => Promise.allSettled([...sessionLogs.values()].map((l) => l.flushed())).then(() => undefined),
  // On the next turn, not in a microtask: Electron ignores a quit until its current quit event handling returns.
  retriggerQuit: () => setImmediate(() => app.quit()),
  unregisterShortcuts: () => globalShortcut.unregisterAll(),
  drainTimeoutMs: QUIT_DRAIN_MS,
  storeTimeoutMs: STORE_FLUSH_MS,
  logTimeoutMs: LOG_FLUSH_MS,
});

app.on("before-quit", (e) => quitSequence.onBeforeQuit(e));

// Text size: the webPreferences zoom doesn't survive the page's load everywhere (it came back 1 on CI), so each
// window takes it once its page has loaded; Chromium then keeps it for the app:// origin.
app.on("browser-window-created", (_, w) => {
  w.webContents.on("did-finish-load", () => settingsStore.onWindowLoaded(w.webContents));
  settingsStore.reduceMotion(w.webContents);
});
// A finished turn is seen once any MoonVane window is in front: the main one, Settings or the answer panel.
app.on("browser-window-focus", () => {
  alerts.onAnyWindowFocused();
  void workLeft.look();
  void cloudWatch.look();
});
app.on("activate", () => showWindow());
app.on("will-quit", (e) => quitSequence.onWillQuit(e));
app.on("window-all-closed", () => app.quit());

function currentVersions(): Versions {
  return {
    app: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    os: `${process.platform} ${process.arch} ${release()}`,
  };
}

/** For a bug report: versions, the sessions and how they ended, and the end of main's log, on the clipboard. */
async function writeDiagnostics(): Promise<void> {
  const mainLog = await readFile(log.path, "utf8");
  clipboard.writeText(diagnostics(currentVersions(), sessions?.list() ?? [], app.getPath("logs"), mainLog));
}

/** Help › Copy diagnostics: a failure shows in the inline error banner. */
async function copyDiagnostics(): Promise<void> {
  try {
    await writeDiagnostics();
  } catch (err) {
    const id = log.error("copying diagnostics", err);
    reportError(
      "MoonVane could not copy diagnostics",
      withErrorId(err instanceof Error ? err.message : String(err), id),
    );
  }
}

/** MoonVane's settings, key map, Claude Code defaults and window look (src/main/settings/main-settings.ts). */
const settingsStore = new MainSettings({
  settingsFile: join(app.getPath("userData"), "settings.json"),
  keysFile: join(app.getPath("userData"), "keys.json"),
  home: app.getPath("home"),
  appData: app.getPath("appData"),
  platform: process.platform,
  isPackaged: app.isPackaged,
  // An AppImage runs from a temporary mount; the system has to start the AppImage file itself.
  linuxExecPath: process.env.APPIMAGE ?? process.execPath,
  log,
  onError: (title, detail) => reportError(title, detail),
  setThemeSource: (source) => {
    nativeTheme.themeSource = source;
  },
  isDark: () => nativeTheme.shouldUseDarkColors,
  holdJump,
  unregisterJump: () => globalShortcut.unregister(JUMP_KEY),
  applyStatusRing,
  windows: () => BrowserWindow.getAllWindows().map((w) => w.webContents),
  sendSettingsChanged: (snapshot) => win?.webContents.send("settings:changed", snapshot),
  notifyMain: {
    usageWarning: (percent) => win?.webContents.send(USAGE_WARNING_CHANGED, percent),
    handoffAt: (percent) => win?.webContents.send(HANDOFF_AT_CHANGED, percent),
    workingSpinner: (spinner) => win?.webContents.send(SPINNER_CHANGED, spinner),
    codeLook: (look) => win?.webContents.send(CODE_LOOK_CHANGED, look),
    vimKeys: (vim) => win?.webContents.send(VIM_CHANGED, vim),
    team: (team) => win?.webContents.send("sprint:team-changed", team),
    sprintLooks: (looks) => win?.webContents.send("sprint:looks-changed", looks),
    keptItems: (kept) => win?.webContents.send("work:kept-changed", kept),
    repoCheckouts: (checkouts) => win?.webContents.send("pulls:repo-checkouts-changed", checkouts),
    followPulls: () => void follows.look(devOps.state(), true),
    phone: (on) => void phoneLink.turn(on),
    limits: () => limits.look(),
    codeDrawings: (on) => {
      for (const { id } of sessions?.list() ?? []) sessions?.send(id, { type: "code-drawings", on });
    },
  },
  onZoomed: (factor) => windows.placeTrafficLights(factor),
  onSettingsChanged: () => {
    tourMarks.look();
    alerts.onSettingsChanged();
    keepAwake.look();
    pushSetupChecks();
  },
  onQueueSettingsChanged: () => {
    // First, while it still has the list as you saw it, so the notices of what no longer counts close.
    entries.recount();
    needsYou.recount();
  },
  onReadSettingsChanged: () => {
    devOps.readSettingsChanged();
    sessions?.stopUnreadable();
  },
  onClaudeDefaultsChanged: () => invalidateModelLabel(),
  claudeModels,
  env: process.env,
  repositories,
  loginItem: {
    get: () => app.getLoginItemSettings().openAtLogin,
    set: (openAtLogin) => app.setLoginItemSettings({ openAtLogin }),
  },
  openPath: (file) => shell.openPath(file),
  listHistory,
  worktrees,
});

/** The phones paired with MoonVane (decision 1651). */
const phones = new Phones(join(app.getPath("userData"), "phones.json"), () => phoneLink.tell());
/** The call under way in each session, for a phone's list. */
const doing = new Map<string, Doing>();
function onDoing(id: string, call: Doing | null): void {
  if (call) doing.set(id, call);
  else doing.delete(id);
  phoneLink.listChanged();
}
/** What a phone shows of a session: the call under way, and its last turn while one has it open. */
function tellPhones(id: string, msg: HostMsg): void {
  if (msg.type === "doing") onDoing(id, msg.call);
  const link = sessions?.linkOf(id);
  if (link === undefined) return;
  phoneFollows.heard(link, msg);
  phoneMessages.heard(link, msg);
}
const byLink = (link: string) => sessions?.list().find((s) => s.link === link);
function sendTo(link: string, msg: FollowMsg | WriteMsg): void {
  const info = byLink(link);
  if (info) sessions?.send(info.id, msg);
}
const phonePushes = new PhonePushes(join(app.getPath("userData"), "phone-push.json"), phones, (err) =>
  log.error("sending a notification to your phone", err),
);
const phoneFollows = new PhoneFollows(sendTo, () => phoneLink.listChanged());
const waitingMessages = new WaitingMessages(
  join(app.getPath("userData"), "waiting-messages.json"),
  showFailure("MoonVane can't keep the messages that wait", "writing waiting-messages.json"),
);
const phoneMessages = new PhoneMessages(join(app.getPath("userData"), "phone-messages.json"), {
  send: sendTo,
  changed: () => phoneLink.listChanged(),
  onError: (err) => log.error("keeping what you wrote on your phone", err),
});
/** Takes what you wrote on a phone to a session; false when it doesn't run. */
function writeTo(link: string, text: string): boolean {
  const info = byLink(link);
  if (!info || !takesMessages(info)) return false;
  phoneMessages.write(link, text, new Set(sessions?.list().flatMap((s) => s.link ?? [])));
  return true;
}
const keepAwake = new KeepAwake(powerSaveBlocker, {
  settings: () => settingsStore.current,
  sessions: () => sessions?.list() ?? [],
  busy: () => alerts.busySessions,
});
const phoneLink = new PhoneLink({
  phones,
  tailscale: new Tailscale(),
  webDist: join(root, "dist", "renderer"),
  port: PHONE_PORT,
  page: {
    shown: (at) =>
      phoneShownOf(at, {
        cards: needsYou.listed,
        answered: needsYou.answered,
        entries: entries.list,
        sessions: sessions?.list() ?? [],
        nameOf: (id) => sessionMeta(id).sessionName,
        working: (id) => sessions?.working(id) ?? false,
        doing,
        latest: (link) => phoneFollows.latest(link),
        unread: (link) => phoneMessages.waiting(link),
      }),
    sends: phoneSends({
      needsYou,
      sessionOf: (link) => byLink(link)?.id ?? null,
      write: writeTo,
    }),
    pushKey: () => phonePushes.key(),
    onOpen: (links) => phoneFollows.want(links),
  },
  onChange: (state) => win?.webContents.send("phone:changed", state),
  onError: (what, err) => log.error(what, err),
});

const fromSettings = (e: IpcMainInvokeEvent): boolean => windows.fromSettings(e);

/** The Azure DevOps sign-in (plan M3, R1), kept in the profile with its token encrypted by the OS keychain. */
const devOpsSignIn = () => signInFile(join(app.getPath("userData"), "devops.json"), safeStorage);

let pushSetupChecks = (): void => undefined;
let invalidateModelLabel = (): void => undefined;

/** The Claude subscription token, kept encrypted in the profile with fallback to `~/.claude/settings.api-key.json`. */
const claudeAccount = new ClaudeAccountStore({
  file: claudeTokenFile(join(app.getPath("userData"), "claude-token.json"), safeStorage),
  verify: (token) => checkClaudeAccount(buildSdkEnv(process.env, token)),
  onChange: () => {
    invalidateModelLabel();
    // Which models there are follows the plan you sign in with.
    modelList = null;
    settingsStore.pushSettings().catch((err: unknown) => log.error("couldn't send the settings again", err));
    pushSetupChecks();
    limits.forget();
  },
});

/** Claude Code's model list, asked for once while MoonVane runs: it takes a Claude Code process. */
let modelList: Promise<ModelInfo[]> | null = null;
function claudeModels(): Promise<ModelInfo[]> {
  modelList ??= claudeSources(buildSdkEnv(process.env, claudeAccount.token()))
    .models()
    .catch((err: unknown) => {
      modelList = null;
      throw err;
    });
  return modelList;
}

/** What names a repository Claude may read from, for Settings › Accounts' Per-repo opt out. */
function repositories(): NamedRepo[] {
  return [...syncedPulls(devOps.state()), ...waitingBuilds(devOps.buildsState()), ...devOps.linkedRepositories()];
}

/** The Azure DevOps feature: the sign-in, the sync process, the PR inbox, its operations and new comments (0027). */
const devOps = new AzureDevOps({
  profile: app.getPath("userData"),
  signIns: devOpsSignIn(),
  forkSync: () => {
    const path = devOpsSyncPath(root, app.isPackaged ? process.resourcesPath : null);
    if (!existsSync(path))
      throw new Error(`The Azure DevOps sync is not built: ${path} is missing. Run npm run build.`);
    const child = utilityProcess.fork(path, [], { stdio: "pipe", serviceName: "Azure DevOps sync" });
    log.info(`Azure DevOps sync started (pid ${child.pid})`);
    if (child.stdout) createInterface({ input: child.stdout }).on("line", (l) => log.info(`azure devops: ${l}`));
    if (child.stderr) createInterface({ input: child.stderr }).on("line", (l) => log.warn(`azure devops: ${l}`));
    return child;
  },
  forkHost: (cwd) =>
    forkHost(readOnlyHost(root, app.isPackaged ? process.resourcesPath : null), "Claude's read of a pull request", cwd),
  readSettings: () => settingsStore.current,
  reviewFolders: () => sessions?.list().flatMap((s) => (s.pull ? s.cwd : [])) ?? [],
  fetch,
  log: {
    info: (text) => log.info(text),
    warn: (text) => log.warn(text),
    error: (context, err) => withErrorId(err instanceof Error ? err.message : String(err), log.error(context, err)),
  },
});
/** What to do to the work items of the sessions whose pull requests opened or were merged (plan DO16). */
const follows = new Follows({
  file: join(app.getPath("userData"), "pull-follows.json"),
  sessions: () => sessions?.list() ?? null,
  branchOf: (s) => sessionBranch(s, sessions?.claudeSession(s.id) ?? null, PROJECTS_ROOT),
  asks: () => settingsStore.current.followPulls,
  follow: (item, ask) => devOps.follow(item, ask),
  endOf: (pull) => devOps.endOf(pull),
  onChange: (offers) => win?.webContents.send(FOLLOWS_CHANGED, offers),
  log,
});
devOps.onChange((inbox, added) => {
  void follows.look(inbox);
  landings
    .pullsChanged(inbox.state === "synced" && !inbox.kept ? inbox.at : null)
    .catch(showFailure("MoonVane can't keep which pull requests ended", "keeping which pull requests ended"));
  sessions?.tellPushes();
  sessions?.tellFirstReads();
  if (inbox.state === "synced")
    sessions?.noteEnds(
      inbox.at,
      (pull) => devOps.endOf(pull),
      (pull) => devOps.unpushed(pull),
    );
  win?.webContents.send(PULLS_CHANGED, inbox);
  // An empty list still changed the comments: opening a pull request saw some.
  if (added) {
    const comments = devOps.comments();
    win?.webContents.send(PULLS_COMMENTS_CHANGED, comments);
    entries.onComments(comments, added);
  }
});
devOps.onWork((work) => win?.webContents.send(WORK_CHANGED, work));
devOps.onDiscussions((discussions, added) => {
  win?.webContents.send(DISCUSSIONS_CHANGED, discussions);
  entries.onDiscussions(discussions, added);
});
devOps.onWaiting((waiting) => win?.webContents.send(OUTBOX_CHANGED, waiting));
const enrichBuilds = (builds: Builds) =>
  buildsWithSessions(builds, sessions?.list() ?? [], (s) =>
    branchOfSession(s, sessions?.claudeSession(s.id) ?? null, PROJECTS_ROOT),
  );
let buildSeq = 0;
devOps.onBuilds((builds) => {
  const seq = ++buildSeq;
  void enrichBuilds(builds)
    .catch(() => builds)
    .then((enriched) => {
      if (seq !== buildSeq) return;
      win?.webContents.send(BUILDS_CHANGED, enriched);
      entries.onBuilds(enriched);
    });
});

const setMenu = (): void => windows.setMenu();

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // Every window, frame and screen shares the default session: what isn't on the list is refused.
  session.defaultSession.setPermissionRequestHandler((_w, permission, done, d) =>
    done(allowsPermission(permission, d.requestingUrl)),
  );
  session.defaultSession.setPermissionCheckHandler((_w, permission, _origin, d) =>
    allowsPermission(permission, d.requestingUrl ?? ""),
  );
  const ipc = {
    on: (channel: string, listener: (e: IpcMainEvent, ...args: unknown[]) => void) => ipcMain.on(channel, listener),
    handle: (channel: string, listener: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
      ipcMain.handle(channel, listener),
  };
  ipcMain.on(DRAWING_FRAMES, (e, ms: unknown) => {
    if (fromPage(e, PAGE_URL)) return drawingGuard.frames(typeof ms === "number" ? ms : null);
    log.warn(`refused ${DRAWING_FRAMES} from ${e.senderFrame?.url ?? "a frame that is gone"}`);
  });
  serveSettings({
    ipcMain: ipc,
    fromSettings,
    settingsStore,
    repositories,
    revealLogs: () => shell.showItemInFolder(log.path),
    showAbout: () => app.showAboutPanel(),
    writeDiagnostics,
    pickRepoCheckout: async () => {
      const options: OpenDialogOptions = {
        title: "Choose local checkout folder",
        properties: ["openDirectory"],
      };
      const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
  });
  serveDevOps({
    ipcMain: ipc,
    fromSettings,
    devOps,
  });
  serveClaudeAccount({
    ipcMain: ipc,
    fromSettings,
    claudeAccount,
  });
  servePhone({ ipcMain: ipc, fromSettings, link: phoneLink, openExternal: (url) => shell.openExternal(url) });
  setMenu();
  servePage(join(root, "dist", "renderer"));
  const argv = process.argv.slice(app.isPackaged ? 1 : 2);
  try {
    const host = sessionHostPath();
    // Settings, key map, plans and earlier history live in separate files; loading them together before devOps or
    // sessions start preserves ordering while cutting startup latency.
    await Promise.all([
      settingsStore.loadSettings(),
      settingsStore.followKeyMap(),
      phones.load().catch((err: unknown) => {
        const id = log.error("reading phones.json", err);
        reportError(
          "MoonVane can't read your paired phones",
          withErrorId(`Pair them again in Settings › Phone. ${err instanceof Error ? err.message : String(err)}`, id),
        );
      }),
      phoneMessages.load().catch((err: unknown) => {
        const id = log.error("reading phone-messages.json", err);
        reportError(
          "MoonVane can't read what you wrote on your phone",
          withErrorId(`Claude won't get it. ${err instanceof Error ? err.message : String(err)}`, id),
        );
      }),
      waitingMessages.load().catch((err: unknown) => {
        const id = log.error("reading waiting-messages.json", err);
        reportError(
          "MoonVane can't read the messages that waited",
          withErrorId(`They don't come back. ${err instanceof Error ? err.message : String(err)}`, id),
        );
      }),
      claudeAccount.load(),
      plans.load().catch((err: unknown) => {
        const id = log.error("reading plans.json", err);
        reportError(
          "MoonVane can't read its plan runs",
          withErrorId(err instanceof Error ? err.message : String(err), id),
        );
      }),
      needsYou.loadHistory(Date.now()).catch((err: unknown) => {
        const id = log.error("reading needs-you-history.json", err);
        reportError(
          "MoonVane can't read Needs you's history",
          withErrorId(`${err instanceof Error ? err.message : String(err)}\n\nIt starts a new one.`, id),
        );
      }),
    ]);
    // Tailscale answering slowly, or not at all, is no reason to keep the window from opening.
    phoneLink
      .start(settingsStore.current.phone)
      .catch((err: unknown) => log.error("taking back the phone's address", err));
    loadCoordinators();
    load(
      tourMarks,
      "tour.json",
      "MoonVane can't read what the Tour marks",
      "Every feature counts as not tried until you use it again.",
    );
    // Before any session comes back: a queued one wants its branch.
    worktrees
      .clearUnfinished()
      .catch(
        showFailure(
          "MoonVane can't clear up a start that was cut off",
          "clearing worktrees that a start left half made",
        ),
      );
    void devOps.start();
    const all = sessionsFor(host, vcPassThrough(argv));
    sessions = all;
    const pendingOpenFiles = openFiles.ready();
    const launchDir = projectDir(argv) ?? pendingOpenFiles.shift() ?? null;
    if (launchDir) knownFolders.hand([launchDir]);
    // Their rows are no reason to keep the window from opening.
    cloudSessions
      .read()
      // A look that fails is its own trouble, with the rows there.
      .then(() => void cloudWatch.look())
      .catch((err: unknown) => {
        const id = log.error("reading the cloud sessions", err);
        const why = err instanceof Error ? err.message : String(err);
        reportError(
          "MoonVane can't show its cloud sessions",
          withErrorId(`Their rows are missing from the sidebar. ${why}`, id),
        );
      });
    const { first, failures, quitAt } = await workspaceStore.restore(all, {
      dir: launchDir,
      baseDir: process.env.INIT_CWD ?? process.cwd(),
    });
    for (const extraDir of pendingOpenFiles) {
      if (extraDir !== launchDir) openFolderInSession(extraDir);
    }
    // The window doesn't wait for the sessions coming back: they join its sidebar as each one is ready. With none
    // back (including a clean install) it opens on Home, so a session can be started from there.
    void failures.then((list) => {
      // Quitting stops the sessions still starting: that is no failure to show.
      const open = all.list();
      const banner = launchBanner(list, {
        running: open.some((s) => s.state === "running"),
        nameOf: (id) => (open.some((s) => s.id === id) ? sessionMeta(id).sessionName : null),
      });
      if (banner && !quitting) errorBanners.push(banner.title, banner.detail, banner.each);
      return wakes.opened(quitAt);
    });
    const isPage = (e: IpcMainEvent | IpcMainInvokeEvent) => fromPage(e, PAGE_URL);
    const reviewPullOf = ({ pull }: PullSession): ReviewPull => {
      const { organization, repositoryId, id, title, repository, source } = pull;
      return { organization, repositoryId, id, title, repository, source };
    };
    const showStart = ({ id, ready }: { id: string; ready: Promise<void> }, what: string) => {
      const failed = showFailure(`Claude couldn't start ${what}`, `starting session ${id}`);
      // Archived or quit while it started: that is no failure to show.
      ready.catch((err: unknown) => quitting || !all.list().some((s) => s.id === id) || failed(err));
      return id;
    };
    const startReview = (found: PullSession, resume: string | null) =>
      showStart(
        all.review(found.cwd, reviewPullOf(found), found.checkout, resume),
        `in the review of !${found.pull.id}`,
      );
    const sessionsApi = serveSessions({
      ipcMain: ipc,
      handle,
      fromPage: isPage,
      fromPanel,
      makeChannel: () => new MessageChannelMain(),
      sessions,
      coordinators,
      limits,
      landings,
      words,
      worktrees,
      workedIn,
      first,
      workspaceStore,
      cloudSessions,
      cloudWatch,
      originBranches,
      cloudPulls: {
        draft: (its, change) =>
          draftPull(its, (request, parse) => askHost(planHostOf("Claude's pull request"), request, parse), change),
        open: (its, text) => openAzurePull(devOps, its, text),
      },
      knownFolders,
      isTeammates: (cwd) => devOps.isTeammates(cwd),
      reviewedIn: (cwd) => devOps.reviewedIn(cwd),
      reopenReview: (key, resume) => {
        // An open one still keeps its drafts once the pull request has left the inbox, where there is none to start.
        const open = all.reviewOf(key);
        if (open) return open;
        if (devOps.state().state !== "synced") throw new Error("Azure DevOps hasn't synced your pull requests yet.");
        const found = devOps.review(key);
        if (!found) throw new Error("Settings › Accounts has Claude read no code in its repository.");
        return startReview(found, resume);
      },
      reviews,
      looked,
      waitingMessages,
      quitAsk,
      plans,
      savedPlans,
      drafts,
      flushNeedsYou: (id) => needsYou.flush(QUIT_FLUSH_MS, id),
      pickFolder: async (title) => {
        const options: OpenDialogOptions = {
          title,
          properties: ["openDirectory", "createDirectory"],
        };
        const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
        return r.canceled ? null : (r.filePaths[0] ?? null);
      },
      controlWindow: (action) => windows.controlMainWindow(action),
      openExternal: (url) => shell.openExternal(url),
      settings: {
        openAt: () => settingsStore.current.openAt,
        notifications: () => settingsStore.current.notifications,
        dockBadge: () => settingsStore.current.dockBadge,
        archivedSessions: () => settingsStore.current.archivedSessions,
        toggleTheme: () => settingsStore.toggleTheme(),
        defaultMode: (cwd) => settingsStore.defaultMode(cwd),
        archivePastSession: (id, archived) => settingsStore.archivePastSession(id, archived),
        readDiscussions: () => settingsStore.current.readDiscussions,
        itemFolder: (item) => settingsStore.itemFolder(item),
        rememberItemFolder: (item, folder) => settingsStore.rememberItemFolder(item, folder),
        startsInWorktree: (folder) => settingsStore.startsInWorktree(folder),
        checkoutOf: (repository) =>
          new Map(Object.entries(settingsStore.current.repoCheckouts)).get(repository) ?? null,
      },
      sessionHostPath,
      home: app.getPath("home"),
      homedir: homedir(),
      env: process.env,
      platform: process.platform,
      packaged: app.isPackaged,
      notificationsSupported: () => Notification.isSupported(),
      loadToken: () => claudeAccount.token(),
      log,
    });
    pushSetupChecks = () => {
      if (win && !win.isDestroyed()) win.webContents.send(SETUP_CHECKS_CHANGED, sessionsApi.currentSetupChecks());
    };
    invalidateModelLabel = () => sessionsApi.invalidateModelLabel();
    serveNeedsYou({
      ipcMain: ipc,
      fromPage: isPage,
      fromPanel,
      needsYou,
      entries,
      queueOrder: () => settingsStore.current.queueOrder,
      hidePanel: () => panel?.hide(),
      jumpTo,
      log,
    });
    serveUsage({
      handle,
      settings: {
        usageWarning: () => settingsStore.current.usageWarning,
        handoffAt: () => settingsStore.current.handoffAt,
        workingSpinner: () => settingsStore.current.workingSpinner,
        codeLook: () => codeLookOf(settingsStore.current),
        vimKeys: () => settingsStore.vimKeys(),
      },
      spend,
    });
    serveErrors({
      handle,
      errorBanners,
      ipcMain: ipc,
      fromOurs: (e) => isPage(e) || fromPanel(e),
      log,
    });
    serveFeedback({
      ipcMain: ipc,
      handle,
      fromPage: isPage,
      openFeedback: () => void openFeedback(),
      feedbackDir,
      home: homedir(),
      version: versionText,
      diagnostics: async () =>
        diagnostics(currentVersions(), sessions?.list() ?? [], app.getPath("logs"), await readFile(log.path, "utf8")),
      log,
    });
    serveSprint({ handle, devOps, settings: settingsStore });
    handle(TOUR_MARKS, () => tourMarks.now());
    handle(TOUR_TRIED, (id) => tourMarks.tried(id));
    handle(TOUR_CLOSED, (ids) => tourMarks.closed(ids));
    handle(TOUR_FORGET, () => tourMarks.forget());
    handle(WORK_GET, () => devOps.workState());
    handle(WORK_READ, () => devOps.readMyWorkNow());
    handle(WORK_STAND_UP, (since?: unknown) => {
      if (since !== undefined && (typeof since !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(since))) {
        throw new Error("A stand-up start date must be YYYY-MM-DD");
      }
      return devOps.standUp(new Date(), sessionsApi.workedInSince, since);
    });
    handle(DISCUSSIONS_GET, () => devOps.discussionsState());
    handle(BUILDS_GET, () => enrichBuilds(devOps.buildsState()));
    handle(DISCUSSIONS_READ, () => devOps.readDiscussionsNow());
    handle(DISCUSSIONS_SET_ASIDE, (what) => devOps.setAside(setAsideOf(what)));
    handle(OUTBOX_GET, () => devOps.waiting());
    handle(OUTBOX_DROP, (key) => devOps.dropWaiting(String(key)));
    handle(OUTBOX_SEND, (key) => devOps.sendHeld(String(key)));
    handle(ITEM_KNOWN, (item) => devOps.knownItem(workItemKeyOf(item)));
    handle(ITEM_READ, (item) => devOps.item(workItemKeyOf(item)));
    handle(ITEM_SPLIT, (item) => devOps.suggestTasks(workItemKeyOf(item), settingsStore.current.team));
    handle(ITEM_CHECK, (check) => {
      const { pull, criteria } = criteriaToCheck(check);
      return devOps.checkCriteria(workItemKeyOf(check), pull, criteria);
    });
    handle(ITEM_HISTORY, (item) => devOps.history(workItemKeyOf(item), beforeOf(item)));
    handle(ITEM_DRAFT, (ask) =>
      devOps.draftReply(
        workItemKeyOf(ask),
        typeof ask === "object" && ask !== null && "anyway" in ask && ask.anyway === true,
      ),
    );
    handle(ITEM_SUM_UP, (ask) => devOps.sumUp(workItemKeyOf(ask), upToOf(ask)));
    handle(ITEM_ORGANIZATIONS, () => devOps.organizations());
    handle(SEARCH_FIND, (search) => devOps.findItems(searchOf(search)));
    handle(SEARCH_MORE, (more) => devOps.moreItems(moreOf(more)));
    handle(ITEM_PICTURE, (picture) => {
      const { organization, src } = pictureOf(picture);
      return devOps.itemPicture(organization, src);
    });
    handle(ITEM_COMMENT, (ask) => devOps.comment(workItemKeyOf(ask), replyToOf(ask)));
    handle(ITEM_STATES, (key) => devOps.itemStates(workItemKeyOf(key)));
    handle(ITEM_SPRINTS, (key) => devOps.itemSprints(workItemKeyOf(key)));
    handle(ITEM_TEAMMATES, (item) => devOps.teammates(workItemKeyOf(item)));
    handle(ITEM_PEOPLE, (item) => devOps.people(workItemKeyOf(item)));
    handle(ITEM_LINKABLES, (ask) => devOps.linkables(workItemKeyOf(ask), linkAskOf(ask)));
    handle(ITEM_EDIT, (ask) => devOps.change(workItemKeyOf(ask), editOf(ask)));
    handle(ITEM_CREATE_TASKS, (ask) => devOps.createTasks(workItemKeyOf(ask), newTasksOf(ask)));
    handle(ITEM_LINK, (ask) => devOps.link(workItemKeyOf(ask), linkedPullOf(ask)));
    handle(FOLLOWS_GET, () => follows.current());
    handle(FOLLOWS_ANSWER, (answer) => follows.answer(followAnswerOf(answer)));
    handle(ITEM_MOVE, async (ask) => {
      const moved = await devOps.change(workItemKeyOf(ask), moveOf(ask));
      // An offer that waits has the item as it was before.
      if (moved.state === "changed") void follows.look(devOps.state(), true);
      return moved;
    });
    servePulls({
      handle,
      devOps,
      startReview: (found) => startReview(found, null),
      startOwn: (found) =>
        showStart(all.own(found.cwd, reviewPullOf(found), found.checkout), `on your pull request !${found.pull.id}`),
      reviewSent: (pull) => all.reviewSent(pull),
      keepPageStorage: () => session.defaultSession.flushStorageData(),
      repoFileLink: (repoKey, path, line) => settingsStore.repoFileLink(repoKey, path, line),
      repoCheckouts: () => settingsStore.current.repoCheckouts,
      sessionFolder: (id) => {
        const s = sessions?.list().find((entry) => entry.id === id);
        if (!s || s.pull || s.own || s.coordinator || s.readOnly || s.state === "queued") return null;
        return { cwd: s.cwd, ...(s.item?.title ? { title: s.item.title } : {}) };
      },
      openExternal: (url) => shell.openExternal(url),
    });
    win = createWindow(PAGE_URL);
    applyJump();
    alerts.onSettingsChanged();
    // Auto follows the system's appearance while the theme is System.
    nativeTheme.on("updated", () => alerts.onThemeUpdated());
    applyStatusRing();
    void refreshDockMenu();
    // Made hidden once the window has its page, when Status ring is on, so the first click shows a page that has loaded.
    win.webContents.once("did-finish-load", () => {
      if (settingsStore.current.statusRing) panel ??= createPanel();
    });
  } catch (err) {
    const id = log.error("starting MoonVane", err);
    reportError("MoonVane could not start", withErrorId(err instanceof Error ? err.message : String(err), id), {
      fatal: true,
    });
    app.quit();
  }
});
