// MoonVane's renderer (plan 0d4b). It draws the window's chrome (step 2b: title bar, sidebar, status bar), Needs you
// (4b), and every session main runs (2a), each shown with vc's session view and MoonVane's own chat column in vc's
// chat slot (0d4c2c2).

import type { ImageInput, RecentFolder } from "@moonvane/core/protocol";
import {
  Activity,
  type ComponentProps,
  type ReactNode,
  StrictMode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ageOf } from "./clock.js";
import { errorText } from "./error-text.js";
import { Findable } from "./find/Findable.js";
import { lazyView } from "./lazy-view.js";
import { Linked } from "./linked.js";
import { CodeLooks, codeLookCss } from "./review/code-look.js";
import type { ReviewAsk } from "./review/ReviewView.js";
import { ReadImage } from "./review/read-image.js";
import { type SettingMsg, sessionShortcuts } from "./session/types.js";
import { settingsAt } from "./settings/place.js";
import { linksOf } from "./window/came-from.js";
import "@ui-sdk/core/web.css";
import "../ui/fonts.js";
import "../ui/tokens.css";
import "../ui/spark.css";
import "../ui/components.css";
import "./chat/chat.css";
import "./chat/reading.css";
import "./chat/turn.css";
import "./chat/fold.css";
import "./chat/composer.css";
import "./chat/mine.css";
import "./chat/band.css";
import "./chat/proposal.css";
import "./chat/receipt.css";
import "./chat/ended.css";
import "./window/window.css";
import "./needs-you/needs-you.css";
import "./review/review.css";
import "./home/home.css";
import "./usage/usage.css";
import "./session-menu/session-menu.css";
import "./handoff/handoff.css";
import "./new-plan/new-plan.css";
import type {
  Builds,
  Discussion,
  Discussions,
  ExplainedBuild,
  FailedStep,
  Inbox,
  InboxPull,
  NewComment,
  Work,
  WorkItemKey,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import type { HomeAnswer, HomeAsk } from "../main/cloud/cloud-home.js";
import type { CloudRow } from "../main/cloud/cloud-sessions.js";
import type { PhaseNext, WrittenHandoff } from "../main/plans/handoffs.js";
import type { OpenPlan, PlanView } from "../main/plans/plans.js";
import type { ReviewPull, SessionInfo, SessionItem } from "../main/sessions/sessions.js";
import type { SetupCheck } from "../main/sessions/setup-checks.js";
import {
  buildsTrouble,
  cardsOf,
  cloudEnded,
  counted,
  type Entry,
  type PastAsk,
  type Waiting,
  waitingBuilds,
} from "../shared/cards.js";
import { pickedFor } from "../shared/copied.js";
import { foldersOf, startedInOf } from "../shared/folders.js";
import { DEFAULT_KEY_MAP, type KeyMap, type VimKeys } from "../shared/key-map.js";
import type { Limits } from "../shared/limits.js";
import { type CodeLook, codeLookOf, DEFAULT_SETTINGS, type QueueOrder, vimOf, type Zoom } from "../shared/settings.js";
import { dividers, resize, type Target, type Workspace } from "../shared/workspaces.js";
import { underSheet } from "../ui/sheet-open.js";
import { bridge } from "./bridge.js";
import { PlanPane } from "./chat/PlanPane.js";
import { PlanStrip } from "./chat/PlanStrip.js";
import { chime } from "./chime.js";
import { useCoordinatorTab } from "./coordinator/coordinator-tab.js";
import type { CoordinatorTab } from "./coordinator/place.js";
import type { RuleDrafts } from "./coordinator/rule-drafts.js";
import { allSessions, type TabWords, workCount, workWords } from "./devops/groups.js";
import type { OpenItem } from "./devops/item/WorkItemPage.js";
import type { ItemDraft } from "./devops/start/item-draft.js";
import { messageWith } from "./devops/start/message.js";
import { ErrorBoundary } from "./ErrorBoundary.js";
import { drawMarks } from "./feedback/draw.js";
import type { Next } from "./handoff/StartsWith.js";
import { atDecision } from "./history/place.js";
import { FolderDrop } from "./home/FolderDrop.js";
import { type FirstMessage, Home, type HomeProps, type StartIn, useHomeDraft } from "./home/Home.js";
import { SetupChecks } from "./home/SetupChecks.js";
import type { Where } from "./home/WhereMenu.js";
import type { ShortcutScope } from "./keys.js";
import { useLaunchView } from "./launch-view.js";
import { NeedsYou } from "./needs-you/NeedsYou.js";
import { useOutbox } from "./needs-you/outbox.js";
import { opening } from "./needs-you/place.js";
import { nextAt } from "./needs-you/ways.js";
import type { PaletteContext } from "./palette/items.js";
import { ReadAvatar } from "./parts/Avatar.js";
import type { Asked } from "./pulls/asked.js";
import { pullsCount, pullsWords, type Reviewing } from "./pulls/count.js";
import { onDrafts, putAway } from "./pulls/drafts.js";
import { forget, spent } from "./pulls/ended.js";
import { fixMessage } from "./pulls/fix-message.js";
import { keyOf } from "./pulls/next.js";
import type { OwnStep } from "./pulls/own-step.js";
import { asEnter, type OpenAt } from "./pulls/place.js";
import { useRefused } from "./pulls/refused.js";
import { samePull } from "./pulls/same-pull.js";
import { useTogether } from "./pulls/together.js";
import { useSyncOnline } from "./pulls/use-sync-online.js";
import type { YoursActions } from "./pulls/YourPull.js";
import { SessionBoxes } from "./session/SessionBoxes.js";
import { type SessionSnapshot, SessionViews } from "./session/session-views.js";
import type { SessionActs } from "./session/WindowSession.js";
import type { FromSession, RunPlace } from "./session-menu/RunIn.js";
import { resetTo, SessionMenu } from "./session-menu/SessionMenu.js";
import { SurfaceHostContext } from "./surface/host.js";
import { dispatchSurfaceCommand } from "./surface/surface-commands.js";
import { LimitBanner } from "./usage/LimitBanner.js";
import { UsageMeters } from "./usage/UsageMeters.js";
import {
  afterPhase,
  archive,
  archiveEnded,
  backToCli,
  markDone,
  scopeOf,
  stopOwn,
  viewName,
  warnsOfWaiting,
} from "./window/actions.js";
import { useCloses } from "./window/closes.js";
import { coordinatorRows } from "./window/coordinator-rows.js";
import { type SessionDrag, useSessionDrag } from "./window/drag.js";
import { stageShows, uncoverChat, useEscRestores } from "./window/maximize.js";
import { useStatusMessages } from "./window/messages.js";
import { Drops, Panes } from "./window/Panes.js";
import { type Maximize, type PaneIntent, placeKey } from "./window/pane-keys.js";
import {
  behindOf,
  chatOf,
  type Go,
  holds,
  isCover,
  overOf,
  type Route,
  reviewOf,
  rowAt,
  rowOf,
  type SessionAt,
  sessionOf,
  shownOf,
  type To,
  useRoute,
} from "./window/route.js";
import type { RowActions } from "./window/row-menu.js";
import { useRowOrder } from "./window/row-order.js";
import {
  cloudRows,
  commentsOn,
  folderName,
  isCloud,
  movedSince,
  nameOf,
  oneRowEach,
  ownRow,
  placeOf,
  planRows,
  reviewRow,
  shortPath,
  stageOf,
  underCloud,
  waitsAloud,
  withClashes,
  workspaceRows,
} from "./window/sessions.js";
import { type SessionEntry, Window, type WorkspaceEntry } from "./window/Window.js";

// Views and sheets the window doesn't show at first paint load on first use, so its main chunk stays small (PB5).
const OpenCloud = lazyView(async () => (await import("./cloud/OpenCloud.js")).OpenCloud);
const ErrorBanner = lazyView(async () => (await import("./window/ErrorBanner.js")).ErrorBanner);
const FeedbackView = lazyView(async () => (await import("./feedback/FeedbackView.js")).FeedbackView);
const HandoffSheet = lazyView(async () => (await import("./handoff/HandoffSheet.js")).HandoffSheet);
const RunningHandoffDialog = lazyView(
  async () => (await import("./handoff/RunningHandoffDialog.js")).RunningHandoffDialog,
);
const NewPlanSheet = lazyView(async () => (await import("./new-plan/NewPlanSheet.js")).NewPlanSheet);
const RunPlanDialog = lazyView(async () => (await import("./session-menu/RunPlanDialog.js")).RunPlanDialog);
const HistoryView = lazyView(async () => (await import("./history/HistoryView.js")).HistoryView);
const PaletteOverlay = lazyView(async () => (await import("./palette/PaletteOverlay.js")).PaletteOverlay);
const DevOpsView = lazyView(async () => (await import("./devops/DevOpsView.js")).DevOpsView);
const OwnPull = lazyView(async () => (await import("./pulls/OwnPull.js")).OwnPull);
const PullsView = lazyView(async () => (await import("./pulls/PullsView.js")).PullsView);
const ReviewSession = lazyView(async () => (await import("./pulls/ReviewSession.js")).ReviewSession);
const RenameSheet = lazyView(async () => (await import("./session-menu/RenameSheet.js")).RenameSheet);
const RunPhase = lazyView(async () => (await import("./session-menu/RunPhase.js")).RunPhase);
const LandingPage = lazyView(async () => (await import("./coordinator/Landing.js")).LandingPage);
const NotesPage = lazyView(async () => (await import("./coordinator/Notes.js")).NotesPage);
const WorksIn = lazyView(async () => (await import("./coordinator/WorksIn.js")).WorksIn);
const RulesPage = lazyView(async () => (await import("./coordinator/Rules.js")).RulesPage);
const SettingsPage = lazyView(async () => (await import("./settings/SettingsPage.js")).SettingsPage);
const TourView = lazyView(async () => (await import("./tour/TourView.js")).TourView);
const ReviewView = lazyView(async () => (await import("./review/ReviewView.js")).ReviewView);
const ShortcutsSheet = lazyView(async () => (await import("./shortcuts/ShortcutsSheet.js")).ShortcutsSheet);

/** Ages are in whole minutes, so the rows redraw twice a minute. */
const TICK_MS = 30_000;
const mac = navigator.userAgent.includes("Macintosh");
/** The Review tab's diff from main; one function, since the view reloads when it changes. */
const reviewDiff = bridge().review.diff;
const reviewed = bridge().review.reviewed;
const reviewLines = bridge().review.lines;
const reviewImage = bridge().review.image;
const reviewRevert = bridge().review.revert;
const reviewOpen = bridge().review.open;
const spendByDay = bridge().spendByDay;
const appErrors = bridge().errors;
/** What a pull request's review asks of main, in Pull requests and in a review session. */
const { diff, iterations, pushRead, lines, definitions, threads, post, readAgain, merge } = bridge().pulls;
const pullCalls = { diff, iterations, pushRead, lines, definitions, threads, post, readAgain };

/** What the Review tab, or a teammate's review, is asked to show as you come to it. */
const askIn = ({ land }: SessionAt): ReviewAsk | null =>
  typeof land === "object" && land && "review" in land ? land.review : null;
const partIn = ({ land }: SessionAt): Asked | null =>
  typeof land === "object" && land && "part" in land ? land : null;

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The title bar's light or dark switch; main saves it as Settings' theme. */
function switchTheme(notice: (message: string) => void): void {
  bridge()
    .toggleTheme()
    .catch((err: unknown) => notice(`Couldn't switch light or dark: ${errorText(err)}`));
}

/** The palette's zoom; main steps the text size and saves it. */
function zoomApp(zoom: Zoom, notice: (message: string) => void): void {
  bridge()
    .settings.zoom(zoom)
    .catch((err: unknown) => notice(`Couldn't zoom: ${errorText(err)}`));
}

/** The title bar's traffic-light controls off macOS (close, minimise, maximise). */
function controlWindow(action: "close" | "minimize" | "maximize", notice: (message: string) => void): void {
  bridge()
    .controlWindow(action)
    .catch((err: unknown) => notice(`Couldn't ${action} the window: ${errorText(err)}`));
}

/** A dropped folder's path; null, with the status bar saying so, for one that isn't on this computer. */
function droppedPath(folder: File, notice: (message: string) => void): string | null {
  const path = bridge().pathOf(folder);
  if (!path) notice("That isn't a folder on this computer.");
  return path || null;
}

/** The status bar's word for a shown session main can't reach yet; its process may be gone, as its row also says. */
function connection(shown: SessionSnapshot | undefined): string | null {
  // A review goes on without its session, and says itself when that has stopped.
  if (!shown || shown.connected || shown.info.pull) return null;
  // Nothing connects to one that stopped or waits in the queue, which the status bar says as its row does.
  if (shown.info.stoppedAt !== undefined || shown.info.state === "queued") return null;
  return shown.unreachable ? "Can't reach the session" : "Connecting…";
}

/** The usage warning from Settings, which main pushes again whenever it changes. */
function useUsageWarning(onError: (message: string) => void): number | null {
  const [warnAt, setWarnAt] = useState<number | null>(null);
  useEffect(
    () => bridge().onUsageWarning(setWarnAt, (err) => onError(`Couldn't read the usage warning: ${err.message}`)),
    [onError],
  );
  return warnAt;
}

/** Settings › Sessions' Suggest a handoff at, for the plan strip's meter in a plan session; null outside one. */
function useHandoffAt(inPlan: boolean, onError: (message: string) => void): number | null {
  const [at, setAt] = useState<number | null>(null);
  useEffect(
    () => bridge().onHandoffAt(setAt, (err) => onError(`Couldn't read when to suggest a handoff: ${err.message}`)),
    [onError],
  );
  return inPlan ? at : null;
}

/** The working spinner from Settings, as an attribute on the page's root that spark.css reads. */
function useWorkingSpinner(onError: (message: string) => void): void {
  useEffect(
    () =>
      bridge().onWorkingSpinner(
        (spinner) => {
          document.documentElement.dataset.workingSpinner = spinner;
        },
        (err) => onError(`Couldn't read the working spinner: ${err.message}`),
      ),
    [onError],
  );
}

/** Settings › Code and diffs, for the reviews; its size and tab stops go on the page's root, where the diffs' CSS reads them. */
function useCodeLook(onError: (message: string) => void): CodeLook {
  const [look, setLook] = useState<CodeLook>(() => codeLookOf(DEFAULT_SETTINGS));
  useEffect(
    () => bridge().onCodeLook(setLook, (err) => onError(`Couldn't read how code shows: ${err.message}`)),
    [onError],
  );
  useLayoutEffect(() => {
    for (const [name, value] of Object.entries(codeLookCss(look)))
      document.documentElement.style.setProperty(name, value);
  }, [look]);
  return look;
}

/** The limits coordinators' sessions are held to, for `views` and the rows; main pushes each change. */
function useLimits(views: SessionViews, onError: (message: string) => void): void {
  useEffect(
    () =>
      bridge().limits(
        (limits) => views.setLimits(limits),
        (err) => onError(`Couldn't read the limits of coordinators' sessions: ${err.message}`),
      ),
    [views, onError],
  );
}

/** Settings › Vim's settings, which main pushes again whenever one changes; the defaults until main answers. */
function useVimKeys(onError: (message: string) => void): VimKeys {
  const [vim, setVim] = useState<VimKeys>(() => ({ ...vimOf(DEFAULT_SETTINGS), keys: DEFAULT_KEY_MAP }));
  useEffect(
    () => bridge().onVimKeys(setVim, (err) => onError(`Couldn't read the Vim settings: ${err.message}`)),
    [onError],
  );
  return vim;
}

/** The Azure DevOps pull request inbox, which main pushes again after each sync. */
function useInbox(onError: (message: string) => void): { inbox: Inbox; syncNow: () => void } {
  const [inbox, setInbox] = useState<Inbox>({ state: "syncing" });
  useEffect(
    () => bridge().pulls.onChange(setInbox, (err) => onError(`Couldn't read the pull requests: ${err.message}`)),
    [onError],
  );
  const syncNow = useCallback(
    () =>
      void bridge()
        .pulls.syncNow()
        .catch((err: unknown) => onError(`Couldn't sync your pull requests: ${errorText(err)}`)),
    [onError],
  );
  useSyncOnline(inbox, syncNow);
  return { inbox, syncNow };
}

/** Your open work items in Azure DevOps, which main pushes again after each read. */
function useWork(onError: (message: string) => void): Work {
  const [work, setWork] = useState<Work>({ state: "syncing" });
  useEffect(
    () => bridge().work.onChange(setWork, (err) => onError(`Couldn't read your work items: ${err.message}`)),
    [onError],
  );
  const readNow = useCallback(
    () =>
      void bridge()
        .work.readNow()
        .catch((err: unknown) => onError(`Couldn't read your work items: ${errorText(err)}`)),
    [onError],
  );
  useSyncOnline(work, readNow);
  return work;
}

/** The discussions on work items that concern you (plan DO8), which main pushes again after each read. */
function useDiscussions(onError: (message: string) => void): Discussions {
  const [discussions, setDiscussions] = useState<Discussions>({ state: "syncing" });
  useEffect(
    () =>
      bridge().discussions.onChange(setDiscussions, (err) => onError(`Couldn't read your discussions: ${err.message}`)),
    [onError],
  );
  const readNow = useCallback(
    () =>
      void bridge()
        .discussions.readNow()
        .catch((err: unknown) => onError(`Couldn't read your discussions: ${errorText(err)}`)),
    [onError],
  );
  useSyncOnline(discussions, readNow);
  return discussions;
}

/** The failed builds on your branches (plan DO17), which main pushes again after each read and as Claude explains them. */
function useBuilds(onError: (message: string) => void): Builds {
  const [builds, setBuilds] = useState<Builds>({ state: "syncing" });
  useEffect(
    () => bridge().builds.onChange(setBuilds, (err) => onError(`Couldn't read your failed builds: ${err.message}`)),
    [onError],
  );
  return builds;
}

/** New reviewer comments on your own pull requests (plan M6, YP8), which main pushes again after each sync. */
function useNewComments(onError: (message: string) => void): NewComment[] {
  const [comments, setComments] = useState<NewComment[]>([]);
  useEffect(
    () => bridge().pulls.onComments(setComments, (err) => onError(`Couldn't read the new comments: ${err.message}`)),
    [onError],
  );
  return comments;
}

type Queue = { waiting: readonly Entry[]; sending: readonly Waiting[]; order: QueueOrder };

/** Needs you's list as main keeps it: all it shows, and the cards whose answer is in the outbox. */
function useQueue(): Queue {
  const [queue, setQueue] = useState<Queue>({ waiting: [], sending: [], order: DEFAULT_SETTINGS.queueOrder });
  useEffect(
    () =>
      bridge().needsYou.onQueue((waiting, sending, order = DEFAULT_SETTINGS.queueOrder) =>
        setQueue({ waiting, sending, order }),
      ),
    [],
  );
  return queue;
}

/** The asks that left Needs you, newest first, as main keeps them (issue 518). */
function useEarlier(): readonly PastAsk[] {
  const [asks, setAsks] = useState<readonly PastAsk[]>([]);
  useEffect(() => bridge().needsYou.onEarlier(setAsks), []);
  return asks;
}

/** Folders from the Claude Code history, read when home shows. */
function useRecentFolders(onError: (message: string) => void): RecentFolder[] {
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  useEffect(() => {
    bridge()
      .recentFolders()
      .then(setRecent, (err: unknown) => onError(`Couldn't read recent folders: ${errorText(err)}`));
  }, [onError]);
  return recent;
}

/** The model a session starts on without a pick, in words (`Opus 5.5 · high`); null until known or when unknown. */
function useDefaultModel(onError: (message: string) => void): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    bridge()
      .claudeDefaultModel()
      .then(setLabel, (err: unknown) => onError(`Couldn't read your default model: ${errorText(err)}`));
  }, [onError]);
  return label;
}

/** Home's setup checks, read when home shows and updated live if sign-in or alert settings change. */
function useSetupChecks(
  home: boolean,
  onError: (message: string) => void,
  onOpenSettings: (find: string) => void,
): ReactNode {
  const [checks, setChecks] = useState<SetupCheck[]>([]);
  useEffect(() => {
    if (!home) return;
    return bridge().onSetupChecks(setChecks, (err) => onError(`Couldn't check the setup: ${errorText(err)}`));
  }, [home, onError]);
  return home ? <SetupChecks checks={checks} onOpenSettings={onOpenSettings} /> : null;
}

/**
 * Starts a session where home says, in the mode and on the model picked there: the folder's coordinator with `coordinate`,
 * or one in a new worktree, whose branch is named after `text`.
 */
const startAt = ({ cwd, mode, model }: StartIn, item?: SessionItem, where: Where = "folder", text = "") =>
  bridge().start(
    cwd,
    mode ?? undefined,
    model ?? undefined,
    item,
    where === "coordinate",
    where === "worktree" ? text : undefined,
  );

/** What home had when a plan was picked: its folder, picks, message and work item. */
type PlanFrom = { at: StartIn; first: FirstMessage; item: SessionItem | undefined };
/** For the New plan sheet, home's message apart: it is the plan's goal, and `first` what came with it. */
type NewPlanFrom = PlanFrom & { goal: string };

/** Runs a plan's next phase with home's message, if any, after the line naming the phase; home is then blank again. */
async function runFromHome(
  draft: HomeProps["draft"],
  { at, first, item }: PlanFrom,
  file: string | null,
  onStarted: (id: string, message: string, images?: ImageInput[]) => void,
  commitEachPhase?: boolean,
): Promise<void> {
  const { text, images } = first;
  const run = await bridge().plan.run(at.cwd, at.mode ?? undefined, at.model ?? undefined, item, file, commitEachPhase);
  if (!run) return;
  onStarted(run.id, text ? `${run.message}\n\n${text}` : run.message, images);
  draft.clear();
}

/** The New plan sheet; nothing while none is open. In the window, not in home, so a jump to a session keeps its text. */
function NewPlan(props: {
  from: NewPlanFrom | null;
  draft: HomeProps["draft"];
  notice: (text: string) => void;
  onStarted: (id: string, message: string, images?: ImageInput[]) => void;
  onClose: () => void;
}) {
  const { from, ...rest } = props;
  return from && <OpenNewPlan from={from} {...rest} />;
}

function OpenNewPlan(props: Parameters<typeof NewPlan>[0] & { from: NewPlanFrom }) {
  const { from, draft, notice, onStarted, onClose } = props;
  const { cwd, mode, model } = from.at;
  return (
    <PlanSheet
      cwd={cwd}
      from={null}
      picks={{ mode, model }}
      goal={from.goal}
      beside={from.first.text}
      notice={notice}
      start={(file, next, _where, commitEachPhase) =>
        runFromHome(draft, { ...from, at: { cwd, ...next } }, file, onStarted, commitEachPhase)
      }
      onClose={() => {
        onClose();
        draft.focus();
      }}
    />
  );
}

/** The New plan sheet on the folder `cwd`. */
function PlanSheet(
  props: Pick<ComponentProps<typeof NewPlanSheet>, "from" | "picks" | "goal" | "start" | "onClose"> & {
    cwd: string;
    /** What Claude gets to read after the goal; the plan doesn't keep it. */
    beside: string;
    notice: (text: string) => void;
  },
) {
  const { cwd, beside, notice, ...sheet } = props;
  const defaultModel = useDefaultModel(notice);
  return (
    <Suspense fallback={null}>
      <NewPlanSheet
        {...sheet}
        mac={mac}
        folder={folderName(cwd)}
        defaultModel={defaultModel}
        ending={() => bridge().plan.ending(cwd)}
        draftFrom={(goal) => bridge().plan.draft(cwd, [goal, beside].filter(Boolean).join("\n\n"))}
        change={(plan, asked) => bridge().plan.change(cwd, plan, asked)}
        cancelDraft={() =>
          void bridge()
            .plan.cancelDraft()
            .catch((err: unknown) => notice(`Couldn't stop Claude: ${errorText(err)}`))
        }
        save={(plan, file) => bridge().plan.save(cwd, plan, file)}
        onSaved={notice}
      />
    </Suspense>
  );
}

/** Home, shown whenever no session is and on ⌘N: what each of its buttons starts. */
function HomeView(
  props: Pick<HomeProps, "draft" | "lastFolder" | "now" | "covered" | "onContinue" | "onResume" | "onNewPlan"> & {
    newPlan: NewPlanFrom | null;
    views: SessionViews;
    onStarted: (id: string, message: string, images?: ImageInput[]) => void;
    /** A cloud session was opened on claude.ai: its row is the one to show. */
    onCloud: (id: string) => void;
    onReview: (id: string) => void;
    onError: (m: string) => void;
  },
) {
  const { views, onStarted, onCloud, onReview, onError, covered, newPlan, ...home } = props;
  const recent = useRecentFolders(onError);
  const defaultModel = useDefaultModel(onError);
  const listedPlans = useRef(new Map<string, OpenPlan>());
  const [confirmPlan, setConfirmPlan] = useState<{ from: PlanFrom; plan: OpenPlan } | null>(null);
  const busy = useSyncExternalStore(views.subscribe, views.getSnapshot)
    .filter((s) => s.ring === "working" || s.ring === "waiting")
    .map((s) => ({ id: s.info.id, name: nameOf(s.info) }));
  return (
    <>
      <Home
        {...home}
        covered={covered || newPlan !== null || confirmPlan !== null}
        defaultModel={defaultModel}
        mac={mac}
        recent={recent}
        pickFolder={bridge().pickFolder}
        readFolder={bridge().folderAt}
        busy={busy}
        onStart={async (at, { text, images }, where) => {
          const id = await startAt(at, home.draft.from?.item ?? undefined, where, text);
          const info = views.getSnapshot().find((s) => s.info.id === id)?.info;
          // One that works in several folders can't tell which you picked here. A worktree isn't one it knows.
          const its =
            where === "coordinate" && info?.folders ? (await bridge().folderAt(at.cwd)).coordinator?.folder : undefined;
          onStarted(id, its === undefined ? text : pickedFor(its, text), images);
          home.draft.clear();
        }}
        onOpenCloud={async (cwd, task) => {
          const id = await bridge().cloud.start(cwd, task);
          home.draft.clear();
          onCloud(id);
        }}
        openPlans={async (cwd) => {
          const list = await bridge().plan.open(cwd);
          for (const p of list) listedPlans.current.set(p.file, p);
          return list;
        }}
        onRunPlan={async (at, first, file) => {
          const from: PlanFrom = { at, first, item: home.draft.from?.item ?? undefined };
          const listed = file ? listedPlans.current.get(file) : undefined;
          if (listed && listed.commitEachPhase === undefined) {
            setConfirmPlan({ from, plan: listed });
            return;
          }
          await runFromHome(home.draft, from, file, onStarted, listed?.commitEachPhase);
        }}
        onReview={async (at) => onReview(await startAt(at))}
      />
      {confirmPlan && (
        <Suspense fallback={null}>
          <RunPlanDialog
            folder={folderName(confirmPlan.from.at.cwd)}
            cwd={confirmPlan.from.at.cwd}
            plan={confirmPlan.plan}
            mac={mac}
            onStart={(commitEachPhase) =>
              runFromHome(home.draft, confirmPlan.from, confirmPlan.plan.file, onStarted, commitEachPhase)
            }
            onClose={() => {
              setConfirmPlan(null);
              home.draft.focus();
            }}
          />
        </Suspense>
      )}
    </>
  );
}

const sessionItemOf = (item: WorkItemRow | null) =>
  item && { organization: item.organization, id: item.id, project: item.project, title: item.title };

/**
 * Reads what home starts a session from: a work item, or a failed build. Going elsewhere, or to another one, before it is
 * read leaves the user there. `notice` says it is being read, and `failed` that it couldn't be.
 */
function useStartFrom(
  shown: string,
  [said, onNotice]: readonly [string | null, (message: string | null) => void],
  open: (d: ItemDraft) => void,
) {
  const latest = useRef({ shown, open, said, asked: 0 });
  latest.current = { shown, open, said, asked: latest.current.asked };
  return useCallback(
    (
      notice: string,
      failed: string,
      read: (drafts: typeof import("./devops/start/item-draft.js")) => Promise<ItemDraft>,
    ) => {
      latest.current.asked += 1;
      const { asked, shown: from } = latest.current;
      const stays = () => latest.current.asked === asked && latest.current.shown === from;
      onNotice(notice);
      import("./devops/start/item-draft.js").then(read).then(
        (draft) => {
          if (latest.current.said === notice) onNotice(null);
          if (stays()) latest.current.open(draft);
        },
        (err: unknown) => onNotice(`${failed}: ${errorText(err)}`),
      );
    },
    [onNotice],
  );
}

/** The cloud sessions main keeps, newest first (decision 1546), and how the window removes one's row. */
function useCloudSessions(onError: (message: string) => void) {
  const [cloud, setCloud] = useState<readonly CloudRow[]>([]);
  useEffect(
    () => bridge().cloud.on(setCloud, (err) => onError(`Couldn't read the cloud sessions: ${errorText(err)}`)),
    [onError],
  );
  const remove = useCallback(
    (id: string) =>
      void bridge()
        .cloud.remove(id)
        .catch((err: unknown) => onError(`Couldn't remove the row: ${errorText(err)}`)),
    [onError],
  );
  return { cloud, remove };
}

/** A cloud session has only its row to remove; every other row's actions are its session's. */
const withCloudRows = (actions: RowActions, remove: (id: string) => void): RowActions => ({
  ...actions,
  archive: (id) => (isCloud(id) ? remove(id) : actions.archive(id)),
});

/** Opens claude.ai for a cloud session: where its question is answered, and its task is sent. */
const openCloudWith = (onError: (message: string) => void) => (id: string) =>
  void bridge()
    .cloud.show(id)
    .catch((err: unknown) => onError(`Couldn't open claude.ai: ${errorText(err)}`));

/** What a cloud session's view asks you before it does something. */
type CloudAsked = { id: string; asks: HomeAsk | "remove" };

/** The cloud session picked in the sidebar, in the stage's place; nothing while another row or view shows. */
function ShownCloud(props: {
  cloud: readonly CloudRow[];
  row: string | null;
  now: number;
  /** The open sessions, one of which a cloud session may have been brought home to. */
  sessions: readonly SessionSnapshot[];
  onRemove: (id: string, sure: boolean) => void;
  onHome: (id: string, answer: HomeAnswer | null) => Promise<void>;
  /** What bringing this one home or removing its row asks first, and whether its view is in front. */
  asked: CloudAsked | null;
  front: boolean;
  onNotNow: () => void;
  onShowSession: (id: string) => void;
  onError: (message: string) => void;
}) {
  const session = props.cloud.find((c) => c.id === props.row);
  if (!session) return null;
  const { id, home } = session;
  const local = home && props.sessions.find((s) => s.info.cwd === home.cwd);
  return (
    <ErrorBoundary key={id} view="This cloud session">
      <Suspense fallback={null}>
        <OpenCloud
          session={session}
          now={props.now}
          onOpen={() => openCloudWith(props.onError)(id)}
          onRemove={(sure) => props.onRemove(id, sure)}
          onHome={(answer) => props.onHome(id, answer)}
          asked={props.asked?.id === id ? props.asked : null}
          keys={props.front}
          onNotNow={props.onNotNow}
          onShowLocal={local ? () => props.onShowSession(local.info.id) : null}
          onError={props.onError}
        />
      </Suspense>
    </ErrorBoundary>
  );
}

/**
 * Where the window is. A session gone to from anywhere (a row, ⌘1–9, Needs you, the palette) is the one its workspace
 * shows and focuses, which main keeps (decision 0026).
 */
function useWhere(
  sessions: readonly SessionSnapshot[],
  rows: readonly SessionEntry[],
  cloud: readonly CloudRow[],
  onError: (message: string) => void,
): ReturnType<typeof useRoute> & { behind: Route } {
  const { route, go: move, change, covers, landed } = useRoute();
  const infos = sessions.map((s) => s.info);
  // Read as you go, so going stays one function while the sessions change.
  const now = useRef({ infos, session: sessionOf(route) });
  now.current = { infos, session: sessionOf(route) };
  const go: Go = useCallback(
    (to) => {
      move(to);
      if (typeof to === "function" || to.view !== "session") return;
      const { session, infos } = now.current;
      // Its Review tab, say, is no other place in the workspace. Picking the session itself tells main again, which
      // doesn't know of one the launch showed.
      if (to.id === session && (to.over !== undefined || to.page !== undefined)) return;
      if (!infos.some((s) => s.id === to.id)) return;
      bridge()
        .workspaces.activate(to.id)
        .catch((err: unknown) => onError(`Couldn't show the session in its workspace: ${errorText(err)}`));
    },
    [move, onError],
  );
  const shown = shownOf(route, infos, rows[0]?.id, cloud);
  const behind = shownOf(behindOf(route), infos, rows[0]?.id, cloud);
  useLaunchView({
    sessions: infos,
    route,
    go: move,
    shownCwd: sessions.find((s) => s.info.id === sessionOf(shown))?.info.cwd ?? null,
    readOpenAt: bridge().openAt,
    onError,
  });
  return { route: shown, behind, go, change, covers, landed };
}

/**
 * The session shown last, while it is still in the window: its folder is History's "This project", and while it runs, a
 * past surface can be opened in it.
 */
function useLastSession(session: string | null, views: SessionViews, go: Go) {
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    if (session !== null) setLast(session);
  }, [session]);
  const info = views.getSnapshot().find((s) => s.info.id === last)?.info;
  // A review session holds a teammate's code: no project of yours, and nothing past opens in it.
  if (!info || info.pull) return { folder: null, project: null, running: undefined };
  const open = async (message: string) => {
    views.sendChat(info.id, message);
    go({ view: "session", id: info.id });
  };
  // A coordinator has no tool to show a past surface with.
  const opens = info.state === "running" && !info.coordinator;
  // A session has the worktree MoonVane made for it to itself; its project is where you or its coordinator started it.
  const by = views.getSnapshot().find((s) => s.info.id === info.startedBy)?.info;
  const its = by ? startedInOf(info, by) : null;
  return {
    folder: its ?? info.worktreeOf?.folder ?? info.cwd,
    // History knows a folder's repository only from a session that ran there, as this one did.
    project: its ?? info.cwd,
    running: opens ? { name: nameOf(info), open } : undefined,
  };
}

/**
 * Tells main which session you look at: the one `shown`, while the window has the focus (plan AW3) and unless a page
 * stands in place of its conversation (`away`). Main hears of it again when a push comes to it, which you then see at
 * once.
 */
function useLooked(shown: SessionInfo | undefined, away: boolean, onError: (message: string) => void) {
  const id = shown && !away ? shown.id : null;
  const push = shown?.push?.iteration;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a push that comes is seen as when you open the session.
  useEffect(() => {
    const tell = () => {
      bridge()
        .look(document.hasFocus() ? id : null)
        .catch((err: unknown) => onError(`Couldn't note which session you look at: ${errorText(err)}`));
    };
    tell();
    window.addEventListener("focus", tell);
    window.addEventListener("blur", tell);
    return () => {
      window.removeEventListener("focus", tell);
      window.removeEventListener("blur", tell);
    };
  }, [id, push, onError]);
}

/** Archives each review whose pull request ended with nothing of yours left unsent, once; the others ask in their view. */
function useEndedReviews(sessions: readonly SessionSnapshot[], notice: (text: string) => void) {
  const gone = useRef(new Set<string>());
  useEffect(() => {
    const check = () => {
      for (const info of spent(sessions)) {
        if (!info.ended || gone.current.has(info.id)) continue;
        gone.current.add(info.id);
        archiveEnded(info, info.ended, notice);
      }
    };
    check();
    // The last draft can go without a change to the sessions: discarded, or sent as the pull request ended.
    return onDrafts(check);
  }, [sessions, notice]);
}

/** The sessions shown, most recent first, so the palette can offer the one shown before this one first. */
function useVisited(session: string | null): readonly string[] {
  const [visited, setVisited] = useState<readonly string[]>([]);
  useEffect(() => {
    if (session !== null) setVisited((v) => [session, ...v.filter((id) => id !== session)]);
  }, [session]);
  return visited;
}

/** The plan each session runs a phase of, for the sidebar's one row per plan, kept up to date as plan files change. */
function usePlans(ids: readonly string[]): ReadonlyMap<string, PlanView> {
  const [plans, setPlans] = useState<ReadonlyMap<string, PlanView>>(new Map());
  // Sorted, so the sidebar reordering its rows doesn't ask main again.
  const key = [...ids].sort().join(" ");
  useEffect(() => {
    const watched = key === "" ? [] : key.split(" ");
    const stops = watched.map((id) =>
      bridge().plan.watch(id, (view) =>
        setPlans((now) => {
          const next = new Map(now);
          if (view) next.set(id, view);
          else next.delete(id);
          return next;
        }),
      ),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [key]);
  return plans;
}

/** The sidebar's rows: a session each, and one per plan for its phases' sessions. */
function useRows(
  sessions: readonly SessionSnapshot[],
  plans: ReadonlyMap<string, PlanView>,
  now: number,
  reviews: ReadonlyMap<string, Reviewing>,
  comments: readonly NewComment[],
  limits: Limits | null,
): SessionEntry[] {
  const found = new Map(sessions.flatMap((s) => (s.info.wouldConflict ? [[s.info.id, s.info.wouldConflict]] : [])));
  const rows = planRows(
    sessions.map((s) => {
      const row = {
        id: s.info.id,
        name: nameOf(s.info),
        ring: s.ring,
        status: s.status,
        age: ageOf(Math.max(0, now - s.since)),
        path: placeOf(s.info),
        ...(s.info.worktreeOf !== undefined && { folder: shortPath(s.info.cwd) }),
        activeAt: s.info.activeAt ?? 0,
        asks: s.info.asked !== undefined && s.info.state === "running",
        done: s.info.done === true,
        stopped: s.info.state !== "running",
        starting: s.starting,
        readOnly: s.info.readOnly === true,
        coordinator: s.info.coordinator !== undefined,
        queued: s.info.state === "queued",
        ...(s.info.item && { item: s.info.item }),
        ...(s.info.sinceLooked && { since: s.info.sinceLooked }),
        // A card, a screen or a turn in a done session shows instead of Done, and so instead of how it was checked.
        ...(s.info.checked && s.status === "Done" && { checked: s.info.checked }),
        // Once its pull request ended, the status line says it in words.
        ...(s.info.workLeft !== undefined && !s.info.ended && { workLeft: s.info.workLeft }),
      };
      if (s.info.pull) return reviewRow(row, s.info.pull, reviews.get(s.info.id));
      return s.info.own ? ownRow(row, s.info.own, comments) : row;
    }),
    plans,
  );
  return withClashes(coordinatorRows(rows, sessions, limits), found);
}

/**
 * The sidebar's rows from main's workspaces (decision 0026), as it sends them after each change. Until the first
 * comes, each session has a row of its own, so the sidebar never shows none while there are sessions.
 */
function useWorkspaceRows(entries: readonly SessionEntry[], onError: (message: string) => void) {
  const [workspaces, setWorkspaces] = useState<readonly Workspace[] | null>(null);
  // A divider being dragged (WS3): drawn where the pointer is, and told to main once let go, so main saves it once.
  const [drag, setDrag] = useState<{ split: string; ratio: number } | null>(null);
  useEffect(
    () => bridge().workspaces.on(setWorkspaces, (err) => onError(`Couldn't read the workspaces: ${errorText(err)}`)),
    [onError],
  );
  const resizeTo = useCallback(
    (split: string, ratio: number, done: boolean) => {
      if (!done) return setDrag({ split, ratio });
      bridge()
        .workspaces.resize(split, ratio)
        .then(
          () => setDrag(null),
          (err: unknown) => {
            setDrag(null);
            onError(`Couldn't move the divider: ${errorText(err)}`);
          },
        );
    },
    [onError],
  );
  if (!workspaces) return { rows: oneRowEach(entries), resizeTo };
  // A split that went while it was dragged is drawn as main has it; letting go then says main has no such split.
  const held = drag && workspaces.some((w) => dividers(w.root).some((d) => d.split.id === drag.split));
  const shaped = drag && held ? resize(workspaces, drag.split, drag.ratio) : workspaces;
  return { rows: workspaceRows(shaped, entries), resizeTo };
}

/** A session's name in the sidebar, for a card or a palette row; "Session 3" once it has left the window. */
function nameIn(sessions: readonly SessionSnapshot[], id: string): string {
  const s = sessions.find((x) => x.info.id === id);
  return s ? nameOf(s.info) : `Session ${id}`;
}

/** The dialogs over the window: the `?` sheet and the ⌘K palette, one at a time. */
type Overlay = "shortcuts" | "palette" | null;

function Overlays(props: {
  open: Overlay;
  /** The key map, for the leader, hint and command line keys as bound. */
  keys: KeyMap;
  scope: ShortcutScope;
  onClose: () => void;
  palette: Omit<PaletteContext, "records">;
  /** The last shown session's folder: the palette lists its repository's decisions first. */
  folder: string | null;
  onError: (message: string) => void;
}) {
  const { open, scope, onClose, palette, onError } = props;
  // Read on each open, so a key rebound in the session view shows.
  if (open === "shortcuts")
    return (
      <Suspense fallback={null}>
        <ShortcutsSheet
          mac={mac}
          session={sessionShortcuts()}
          keys={props.keys}
          scope={scope}
          onKeyboardSettings={() => {
            onClose();
            palette.settings("Keyboard");
          }}
          onClose={onClose}
        />
      </Suspense>
    );
  if (open === "palette")
    return (
      <Suspense fallback={null}>
        <PaletteOverlay palette={palette} folder={props.folder} onClose={onClose} onError={onError} />
      </Suspense>
    );
  return null;
}

/**
 * A handoff for the handoff sheet: one main is writing from a session (HO1c), with the session's id, or one a session
 * started from, opened from its banner to read (HO1d), with the file as its id.
 */
type HandingOff = { id: string; pending: Promise<WrittenHandoff>; readOnly: boolean; again: () => void };

/** The Plan pane for a session that runs a plan's phase, while the user hasn't hidden it; nothing otherwise. */
function PlanSide(props: {
  plan: PlanView | null;
  open: boolean;
  /** The session's context, from its usage; unknown until it has read it. */
  context: { tokens: number } | null | undefined;
  maximized: boolean;
  onMaximize: () => void;
  onFailed: (failed: boolean) => void;
  onHide: () => void;
  onOpenHandoff: (file: string) => void;
  split: boolean;
  starting: boolean;
}) {
  const { plan, open, context, onFailed, ...rest } = props;
  if (!plan || !open) return null;
  return (
    <ErrorBoundary key={plan.path} view="The plan" onFailed={onFailed}>
      <PlanPane plan={plan} tokens={context?.tokens ?? null} {...rest} />
    </ErrorBoundary>
  );
}

/**
 * The strip over the stage: a coordinator's says where it works. A review session (`bare`) has no plan and no Hand off,
 * so none; in a workspace laid out in panes its bar stays, empty, so a click in it doesn't move the panes from under
 * the pointer.
 */
function StageStrip({
  shown,
  sessions,
  bare,
  split,
  tab,
  onTab,
  ...strip
}: {
  shown: SessionSnapshot | undefined;
  sessions: readonly SessionSnapshot[];
  bare: boolean;
  split: boolean;
  /** A coordinator's. */
  tab: CoordinatorTab;
  onTab: (tab: CoordinatorTab) => void;
} & ComponentProps<typeof PlanStrip>) {
  if (shown?.info.coordinator) {
    const { id } = shown.info;
    const its = sessions.filter(({ info }) => info.startedBy === id && info.state !== "queued");
    const folders = foldersOf(shown.info).map((folder) => ({
      folder,
      worktrees: its.filter(({ info }) => startedInOf(info, shown.info) === folder).length,
    }));
    return (
      <Suspense fallback={<div className="kd-plan-strip" />}>
        <WorksIn key={id} {...{ id, folders, tab, onTab }} starting={strip.starting} />
      </Suspense>
    );
  }
  if (!bare) return <PlanStrip {...strip} />;
  return split ? <div className="kd-plan-strip" /> : null;
}

/** The page of a coordinator's that its strip has in front; nothing while that is its conversation. */
function CoordinatorPage(props: {
  coordinator: SessionSnapshot | undefined;
  sessions: readonly SessionSnapshot[];
  pages: ReturnType<typeof useCoordinatorTab>;
  drafts: RuleDrafts;
  limits: Limits | null;
  now: number;
  onOpen: (session: string) => void;
}) {
  const { coordinator, sessions, pages, drafts, limits, now, onOpen } = props;
  if (!coordinator || !pages.onPage) return null;
  const { id } = coordinator.info;
  // A folder that is added brings rules and notes of its own, which the page then asks for.
  const key = [id, ...foldersOf(coordinator.info)].join("\n");
  const page =
    pages.tab === "Landing" ? (
      <Suspense fallback={null}>
        <LandingPage
          key={key}
          coordinator={coordinator.info}
          sessions={sessions}
          source={bridge().landing}
          onOpen={onOpen}
        />
      </Suspense>
    ) : pages.tab === "Notes" ? (
      <Suspense fallback={null}>
        <NotesPage key={key} {...{ id, now }} source={bridge().notes} drafts={pages.notes} onDraft={pages.draftNote} />
      </Suspense>
    ) : (
      <Suspense fallback={null}>
        <RulesPage
          key={key}
          coordinator={coordinator}
          source={bridge().rules}
          drafts={drafts}
          at={pages.draft}
          limits={limits}
          now={now}
        />
      </Suspense>
    );
  return <Findable>{page}</Findable>;
}

/** The plan session `id` runs a phase of, kept up to date as its plan file changes; null when it runs none. */
function usePlan(id: string | undefined): PlanView | null {
  const [plan, setPlan] = useState<{ id: string; view: PlanView | null } | null>(null);
  useEffect(() => {
    if (id === undefined) return;
    return bridge().plan.watch(id, (view) => setPlan({ id, view }));
  }, [id]);
  // Until the new session's plan arrives, not the last one's.
  return plan !== null && plan.id === id ? plan.view : null;
}

/**
 * The handoff sheet's state: Hand off (⇧⌘H) asks first if the session is mid-turn (PL1), otherwise asks main for a
 * handoff once, while no sheet is open, and Try again asks once more. Main is asked from the click, not from a render,
 * so React's double renders never write two handoffs.
 */
function useHandOff(views: SessionViews, compactCardOf: (id: string) => string | null) {
  const [sheet, setSheet] = useState<HandingOff | null>(null);
  const [confirming, setConfirming] = useState<{ id: string } | null>(null);
  const write = (id: string) =>
    setSheet({ id, pending: bridge().handoff.write(id), readOnly: false, again: () => write(id) });
  const read = (file: string, readOnly: boolean) =>
    setSheet({ id: file, pending: bridge().handoff.read(file), readOnly, again: () => read(file, readOnly) });
  const busy = sheet !== null || confirming !== null;
  return {
    open: sheet ?? confirming,
    sheet,
    confirming,
    start: (id: string) => {
      if (busy) return false;
      const compactCardId = compactCardOf(id);
      if (compactCardId !== null) {
        // Session is paused in PreCompact: answer immediately so the turn stops cleanly, and skip the busy modal.
        void bridge().needsYou.hold(id, { type: "answer", id: compactCardId, answer: { compact: false } });
        write(id);
        return true;
      }
      if (views.isBusy(id)) setConfirming({ id });
      else write(id);
      return true;
    },
    proceed: (id: string) => {
      setConfirming(null);
      write(id);
    },
    cancelConfirm: () => setConfirming(null),
    view: (file: string) => !busy && read(file, true),
    /** Edit on an auto-started phase's banner (HO4b): the handoff main wrote, to change and start again. */
    edit: (file: string) => !busy && read(file, false),
    retry: () => sheet?.again(),
    close: () => setSheet(null),
  };
}

/** The handoff sheet (or mid-turn confirmation dialog); nothing while neither is open. */
function HandOffSheet(props: {
  handOff: ReturnType<typeof useHandOff>;
  views: SessionViews;
  notice: (text: string) => void;
  onStarted: (id: string, message: string) => void;
}) {
  const { sheet, confirming, retry, close, proceed, cancelConfirm } = props.handOff;
  if (confirming) {
    return (
      <RunningHandOff
        key={confirming.id}
        id={confirming.id}
        views={props.views}
        onReady={() => proceed(confirming.id)}
        onGone={() => {
          cancelConfirm();
          props.notice("The session closed before its handoff could be written.");
        }}
        onCancel={cancelConfirm}
      />
    );
  }
  if (!sheet) return null;
  return <OpenHandOff key={sheet.id} open={sheet} retry={retry} close={close} {...props} />;
}

/** Wraps a mid-turn session for `RunningHandoffDialog` so it watches both turn end and session archive. */
function RunningHandOff(props: {
  id: string;
  views: SessionViews;
  onReady: () => void;
  onGone: () => void;
  onCancel: () => void;
}) {
  const { id, views, onReady, onGone, onCancel } = props;
  const plan = usePlan(id);
  const [session] = useState(() => ({
    isIdle: () => !views.isBusy(id),
    isGone: () => !views.has(id),
    subscribe: (fn: () => void) => {
      const offViews = views.subscribe(fn);
      const offClient = views.has(id) ? views.client(id).subscribe(fn) : () => undefined;
      return () => {
        offClient();
        offViews();
      };
    },
    interrupt: () => {
      if (views.has(id)) views.client(id).send({ type: "interrupt" });
    },
  }));
  return (
    <Suspense fallback={null}>
      <RunningHandoffDialog
        mac={mac}
        phase={plan?.current ?? null}
        session={session}
        onReady={onReady}
        onGone={onGone}
        onCancel={onCancel}
      />
    </Suspense>
  );
}

/** The open sheet, with the default model read as it opens for Next session's model chip. */
function OpenHandOff(props: {
  open: HandingOff;
  retry: () => void;
  close: () => void;
  notice: (text: string) => void;
  onStarted: (id: string, message: string) => void;
}) {
  const defaultModel = useDefaultModel(props.notice);
  return (
    <Suspense fallback={null}>
      <HandoffSheet
        mac={mac}
        pending={props.open.pending}
        readOnly={props.open.readOnly}
        retry={props.retry}
        save={(file, outline) => bridge().handoff.save(file, outline)}
        onSaved={props.notice}
        defaultModel={defaultModel}
        start={(file, mode, model) => bridge().handoff.start(file, mode ?? undefined, model ?? undefined)}
        onStarted={props.onStarted}
        onClose={props.close}
      />
    </Suspense>
  );
}

/** The Rename sheet for the session being renamed; nothing while none is. */
function Renaming(props: { session: SessionInfo | null; onClose: () => void }) {
  const { session, onClose } = props;
  if (!session) return null;
  return (
    <Suspense fallback={null}>
      <RenameSheet
        name={session.title ?? ""}
        unnamed={session.task ?? folderName(session.cwd)}
        rename={(title) => bridge().rename(session.id, title)}
        onClose={onClose}
      />
    </Suspense>
  );
}

/** What Run in says of a session; one that left the list can't be picked. */
function fromSession(session: SessionSnapshot | undefined): FromSession {
  if (!session) return { context: null, whyNot: "It was archived." };
  return {
    context: session.usage.context,
    whyNot: session.info.state === "stopped" ? "It isn't running." : null,
  };
}

/** What a phase run from a session does once main has it: shows the session it runs in and sends it the message. */
type AfterRun = {
  onJoined: (id: string, message: string) => void;
  onStarted: (id: string, message: string) => void;
};

/** Runs the next phase of plan `file` in a session or a new one in its folder; false when the user picks no file. */
async function runFromSession(
  { id, cwd }: Pick<SessionInfo, "id" | "cwd">,
  file: string | null,
  { where, mode, model, commitEachPhase }: Next & { where: RunPlace; commitEachPhase?: boolean | undefined },
  { onJoined, onStarted }: AfterRun,
): Promise<boolean> {
  const { plan } = bridge();
  const ran = await (where === "this"
    ? plan.runIn(id, file, commitEachPhase)
    : plan.run(cwd, mode ?? undefined, model ?? undefined, undefined, file, commitEachPhase));
  if (ran) (where === "this" ? onJoined : onStarted)(ran.id, ran.message);
  return ran !== null;
}

/** Your own model and mode, as a session starts with when nothing else is picked. */
const OWN: Next = { mode: null, model: null };

/** Run a phase, for the session its menu was opened on, and the New plan sheet it opens; nothing while none is. */
function RunningPhase(
  props: AfterRun & {
    /** The session the menu was opened on. */
    id: string | null;
    sessions: readonly SessionSnapshot[];
    notice: (text: string) => void;
    onClose: () => void;
  },
) {
  const { id, sessions, notice, onClose, ...after } = props;
  const session = sessions.find((s) => s.info.id === id);
  // The folder is kept apart: a plan you are writing outlives its session.
  const [planning, setPlanning] = useState<{ id: string; cwd: string; where: RunPlace } | null>(null);
  if (planning)
    return (
      <PlanSheet
        cwd={planning.cwd}
        from={{ ...fromSession(sessions.find((s) => s.info.id === planning.id)), where: planning.where }}
        picks={OWN}
        goal=""
        beside=""
        notice={notice}
        start={async (file, next, where, commitEachPhase) =>
          void (await runFromSession(planning, file, { ...next, where, commitEachPhase }, after))
        }
        onClose={() => setPlanning(null)}
      />
    );
  if (!session) return null;
  const { cwd } = session.info;
  return (
    <Suspense fallback={null}>
      <RunPhase
        {...fromSession(session)}
        folder={folderName(cwd)}
        read={() => bridge().plan.open(cwd)}
        run={(file, where, commitEachPhase) =>
          runFromSession(session.info, file, { ...OWN, where, commitEachPhase }, after)
        }
        onNew={(where) => {
          setPlanning({ id: session.info.id, cwd, where });
          onClose();
        }}
        onClose={onClose}
      />
    </Suspense>
  );
}

/** Help › Send feedback (⇧⌘F): the feedback view over the frozen window, while it is open. */
function Feedback({ view, onSaved }: { view: string; onSaved: (said: string) => void }) {
  const [open, setOpen] = useState<{ shot: string; folder: string; repo: string } | null>(null);
  // ⇧⌘F toggles: pressed again while the view is open, it closes it rather than stacking a screenshot of itself.
  useEffect(
    () => bridge().feedback.onOpen((shot, folder, repo) => setOpen((now) => (now ? null : { shot, folder, repo }))),
    [],
  );
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <FeedbackView
        mac={mac}
        shot={open.shot}
        folder={open.folder}
        view={view}
        draw={drawMarks}
        send={bridge().feedback.send}
        repo={open.repo}
        onSent={({ folder, issue }) => {
          setOpen(null);
          onSaved(
            "error" in issue
              ? `Feedback saved in ${folder}, but not filed as an issue: ${issue.error}`
              : `Feedback saved in ${folder} and filed as issue #${issue.number}.`,
          );
        }}
        onClose={() => setOpen(null)}
      />
    </Suspense>
  );
}

/**
 * The pane that fills its workspace (TL14), until Restore, Esc, or anything that shows another pane or moves one;
 * not kept across launches. `toggle` maximizes the pane holding a session, or restores it.
 */
function useMaximizedPane(rows: readonly WorkspaceEntry[], session: string | null, covered: boolean) {
  const [maximized, setMaximized] = useState<string | null>(null);
  const paneOf = (id: string | null) => {
    const row = rows.find((r) => r.sessions.some((s) => s.id === id));
    return row && row.panes.length > 1 ? row.panes.find((p) => p.tabs.some((t) => t.id === id))?.id : undefined;
  };
  // Settings and the inbox show no session; back from them, the pane is as it was left.
  if (maximized !== null && session !== null && paneOf(session) !== maximized) setMaximized(null);
  const restore = useCallback(() => setMaximized(null), []);
  useEscRestores(maximized !== null && session !== null && !covered, "workspace", restore);
  return { maximized, restore, toggle: (id: string) => setMaximized(maximized === null ? (paneOf(id) ?? null) : null) };
}

/** The Plan pane beside the chat: whether it is open, and whether it is maximized over the shown session (TL14). */
function usePlanSide(hasPlan: boolean, session: string | null, covered: boolean) {
  const [open, setOpen] = useState(true);
  // The session it covers, so another session's chat isn't covered with it.
  const [over, setOver] = useState<string | null>(null);
  // One that couldn't be drawn isn't maximized: its Restore, which brings the chat back, isn't there either.
  const [failed, setFailed] = useState(false);
  const stands = hasPlan && open && !failed;
  const maximized = stands && over !== null && over === session && !covered;
  return {
    open,
    maximized,
    setFailed,
    maximize: () => setOver(maximized ? null : session),
    uncover: () => setOver(null),
    close: () => {
      setOver(null);
      setOpen(false);
    },
    /** The strip's plan: from behind a maximized stage it brings the plan back, else shows or hides it. */
    toggle: () => {
      const behind = session !== null && stageShows(session, true);
      uncoverChat();
      setOver(null);
      setOpen(behind || !open);
    },
    /** Whether Space w f means the plan: while it covers the chat, or stands beside it with no stage there. */
    isBeside: (id: string) => maximized || (stands && !stageShows(id)),
  };
}

/** Maximize or Restore from a key or the palette, for the shown `session`. */
function maximizeIn(
  session: string,
  what: Maximize,
  pane: ReturnType<typeof useMaximizedPane>,
  plan: ReturnType<typeof usePlanSide>,
  notice: (text: string) => void,
): void {
  if (what === "pane") pane.toggle(session);
  else if (plan.isBeside(session)) plan.maximize();
  else if (stageShows(session)) dispatchSurfaceCommand({ kind: "maximize-stage" }, session);
  else notice("Nothing stands beside this chat to maximize");
}

/**
 * The session views, under the frames of the shown session's workspace when it is laid out in panes (WS3). A click in a
 * quiet pane's view shows its session, as its tab does.
 */
function StageArea(p: {
  stage: WorkspaceEntry | null;
  /** The shown session's workspace, which a dragged session can drop into even while the session shows alone. */
  row: WorkspaceEntry | undefined;
  session: string | null;
  drag: SessionDrag;
  onSelect: (id: string) => void;
  onResize: (split: string, ratio: number, done: boolean) => void;
  /** The maximized pane, if one is; Maximize or Restore for a session's pane. */
  maximized: string | null;
  onMaximize: (session: string) => void;
  /** The maximized plan covers the views, which stay mounted. */
  hidden: boolean;
  notice: (text: string) => void;
  /** What a tab's right-click menu does, as the sidebar rows' does. */
  menu: Pick<ComponentProps<typeof Panes>, "mac" | "vimKeys" | "actions" | "onPlace">;
  /** The session views. */
  children: ReactNode;
}) {
  const { stage, session } = p;
  return (
    <div
      className="kd-window-area"
      hidden={p.hidden}
      onPointerDownCapture={(e) => {
        const at = (e.target as Element).closest<HTMLElement>("[data-session]")?.dataset.session;
        if (stage && at && at !== session) p.onSelect(at);
      }}
    >
      {p.children}
      {stage && session && (
        <Panes
          row={stage}
          shown={session}
          onSelect={p.onSelect}
          onOwnRow={(id) =>
            bridge()
              .workspaces.move(id, "own")
              .catch((err: unknown) => p.notice(`Couldn't move the session to its own row: ${errorText(err)}`))
          }
          onResize={p.onResize}
          onMaximize={(p.row?.panes.length ?? 0) > 1 ? p.onMaximize : null}
          maximized={p.maximized !== null}
          drag={p.drag}
          {...p.menu}
        />
      )}
      {session && p.row && <Drops panes={(stage ?? p.row).panes} drag={p.drag} />}
    </div>
  );
}

/** What a pane key needs: to show a session, move one (and show it where it lands), and the status bar. */
interface PaneActs {
  select: (id: string) => void;
  moveTo: (id: string, to: Target) => void;
  maximize: (what: Maximize) => void;
  notice: (text: string | null) => void;
}

/**
 * Asks main for what a pane key wants (WS5); why a key can't act goes to the status bar, and one that can clears what
 * the last one said.
 */
function runPanes(intent: PaneIntent, p: PaneActs): void {
  if ("say" in intent) {
    p.notice(intent.say);
    return;
  }
  p.notice(null);
  if ("show" in intent) p.select(intent.show);
  else if ("move" in intent) p.moveTo(intent.move, intent.to);
  else if ("maximize" in intent) p.maximize(intent.maximize);
  else {
    bridge()
      .workspaces.even(intent.even)
      .catch((err: unknown) => p.notice(`Couldn't even out the panes: ${errorText(err)}`));
  }
}

/** What each review session's review last said of itself, by session, while its pull request is in the inbox. */
function useReviews(): [ReadonlyMap<string, Reviewing>, (id: string, r: Reviewing | null) => void] {
  const [reviews, setReviews] = useState<ReadonlyMap<string, Reviewing>>(new Map());
  const onReviewing = useCallback((id: string, r: Reviewing | null) => {
    setReviews((now) => {
      const next = new Map(now);
      if (r) next.set(id, r);
      else next.delete(id);
      return next;
    });
  }, []);
  return [reviews, onReviewing];
}

/**
 * Whether a session has no Review tab, plan or Hand off: a review of a teammate's pull request, a coordinator, or one
 * that is queued, which has no folder yet.
 */
const isBare = (info: SessionInfo | undefined) =>
  info?.pull !== undefined || info?.coordinator !== undefined || info?.state === "queued";

/** Whether the session shown is a review (RS2), and the review open there or in Pull requests with its words. */
function usePullShown(
  sessions: readonly SessionSnapshot[],
  route: Route,
  reviews: ReadonlyMap<string, Reviewing>,
  pullOpen: Reviewing | null,
  inbox: Inbox,
) {
  const shown = sessions.find((s) => s.info.id === sessionOf(route))?.info;
  const pullShown = shown?.pull !== undefined;
  // A review of your own kept behind its session's chat says nothing meanwhile.
  const drawn = pullShown || overOf(route) === "pull";
  const openReview = shown ? (drawn && reviews.get(shown.id)) || null : pullOpen;
  const words = pullsWords(openReview, inbox);
  // Until the session's review is drawn, its row's words say what it does, not the inbox's.
  const pullWords = shown && !openReview ? { ...words, status: null } : words;
  return { pullShown, bare: isBare(shown), openReview, pullWords };
}

/** The thread of the first new comment session `id`'s row says it needs you for; null for any other row. */
function commentedThread(sessions: readonly SessionSnapshot[], id: string, comments: readonly NewComment[]) {
  const s = sessions.find((one) => one.info.id === id);
  if (!s?.info.own || waitsAloud(s)) return null;
  return commentsOn(s.info.own, comments)[0]?.thread ?? null;
}

/** The session of your own pull request, started if it has none; null when Settings has Claude read no code there. */
const ownSession = ({ organization, repositoryId, id }: InboxPull) =>
  bridge().pulls.own({ organization, repositoryId, id });

/** Opening your own pull request: shows its session, and answers whether there is one. */
async function openOwn(
  pull: InboxPull,
  show: (session: string) => void,
  notice: (text: string) => void,
): Promise<boolean> {
  try {
    const session = await ownSession(pull);
    if (session !== null) show(session);
    return session !== null;
  } catch (err) {
    notice(`Couldn't start a session for !${pull.id}: ${errorText(err)}`);
    return false;
  }
}

/**
 * The next step on your own pull request, from the list (plan PL7): its session shows at once, and is told when what
 * Claude can't get by itself has been read.
 */
async function tellStep(
  pull: InboxPull,
  step: OwnStep,
  views: SessionViews,
  showChat: (session: string) => void,
  notice: (text: string) => void,
): Promise<void> {
  try {
    const id = await ownSession(pull);
    if (id === null) throw new Error(`Settings › Accounts has Claude read no code in ${pull.repository}`);
    showChat(id);
    const { stepMessage } = await import("./pulls/own-step.js");
    await views.sendWhenRunning(id, await stepMessage(pull, step, bridge().pulls));
  } catch (err) {
    notice(`Claude wasn't asked about !${pull.id}: ${errorText(err)}`);
  }
}

/** `starting`: the pull requests whose session wasn't told yet, by key; it is kept here since the list has gone by then. */
function useStartStep(views: SessionViews, showChat: (session: string) => void, notice: (text: string) => void) {
  const [starting, setStarting] = useState<readonly string[]>([]);
  const startStep = (pull: InboxPull, step: OwnStep) => {
    const key = keyOf(pull);
    setStarting((all) => [...all, key]);
    void tellStep(pull, step, views, showChat, notice).finally(() =>
      setStarting((all) => all.filter((k) => k !== key)),
    );
  };
  return { starting, startStep };
}

/** What the author view of your own pull request does: a fix goes to its session, which `showChat` then shows. */
function yoursActions(
  views: SessionViews,
  sessions: readonly SessionSnapshot[],
  showChat: (session: string) => void,
  notice: (text: string) => void,
): YoursActions {
  const { seen, read, reply, fixState, push, bringIn, askReReview, suggest } = bridge().pulls;
  return {
    ...{ seen, read, reply, fixState, push, bringIn, askReReview, suggest },
    fix: async (pull, thread, oneLine) => {
      const id = await ownSession(pull);
      if (id === null) throw new Error(`Settings › Accounts has Claude read no code in ${pull.repository}`);
      showChat(id);
      try {
        await views.sendWhenRunning(id, fixMessage(pull, thread, oneLine));
      } catch (err) {
        notice(`The comment wasn't sent to the session: ${errorText(err)}`);
        throw err;
      }
      return id;
    },
    ringOf: (id) => sessions.find((s) => s.info.id === id)?.ring ?? null,
    onOpenSession: showChat,
  };
}

/** Start review of a teammate's pull request: shows its session, and answers whether there is one. */
async function startReview(
  { organization, repositoryId, repository, id }: InboxPull,
  sessions: readonly SessionSnapshot[],
  show: (session: string) => void,
  notice: (text: string) => void,
): Promise<boolean> {
  try {
    const session = await bridge().pulls.review({ organization, repositoryId, id });
    if (session !== null) {
      show(session);
      return true;
    }
    // Claude may no longer read the code. A session from before keeps the review: two views of one pull request would
    // each keep its drafts over the other's.
    const before = sessions.find(({ info: { pull } }) => pull && samePull(pull, { organization, repositoryId, id }));
    if (!before) return false;
    show(before.info.id);
    notice(`Settings › Accounts has Claude read no code in ${repository}, so its session stays stopped.`);
    return true;
  } catch (err) {
    notice(`Couldn't start a session for the review of !${id}: ${errorText(err)}`);
    return false;
  }
}

/** A review session's view: the review of `pull`. */
function ReviewOf({
  views,
  info,
  pull,
  ...rest
}: {
  views: SessionViews;
  info: SessionInfo;
  pull: ReviewPull;
} & Pick<
  ComponentProps<typeof ReviewSession>,
  | "asked"
  | "inbox"
  | "now"
  | "shown"
  | keyof typeof pullCalls
  | "onReviewing"
  | "onBack"
  | "onStart"
  | "onDiscard"
  | "wrap"
>) {
  return (
    <ReadAvatar value={{ read: bridge().pulls.avatar, inbox: rest.inbox }}>
      <Suspense fallback={null}>
        <ReviewSession
          {...rest}
          id={info.id}
          claude={views.client(info.id)}
          pull={pull}
          stopped={info.state === "stopped" ? (info.error ?? "") : null}
          ended={info.ended}
        />
      </Suspense>
    </ReadAvatar>
  );
}

/** A session's Review tab. Opened once, it stays behind the chat with its scope and scroll, until another view shows. */
function ReviewTab({ shown, children }: { shown: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(shown);
  if (shown && !opened) setOpened(true);
  if (!opened) return null;
  return (
    <div className="kd-window-review" hidden={!shown}>
      <ErrorBoundary view="Review">
        <Suspense fallback={null}>{children}</Suspense>
      </ErrorBoundary>
    </div>
  );
}

/** Your own pull request over the chat of the session that works on it, or its review kept behind that chat. */
function OwnPullOver({
  info,
  over,
  own,
  views,
  notice,
  ...rest
}: {
  /** The session shown. */
  info: SessionInfo | undefined;
  views: SessionViews;
  notice: (text: string) => void;
} & Pick<SessionAt, "over" | "own"> &
  Omit<
    ComponentProps<typeof OwnPull>,
    | "id"
    | "pull"
    | "shown"
    | "asReviewer"
    | "thread"
    | "times"
    | "claude"
    | "stopped"
    | "ended"
    | "unpushed"
    | "onStart"
  >) {
  const box = useRef<HTMLDivElement>(null);
  const shown = over === "pull";
  useEffect(() => {
    if (shown) box.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [shown]);
  const { asReviewer, thread, times } = own ?? { asReviewer: false, thread: null, times: 0 };
  if (!info?.own || !(shown || asReviewer)) return null;
  const start = (pull: InboxPull) => {
    ownSession(pull).then(
      (id) =>
        id ??
        notice(`Settings › Accounts has Claude read no code in ${pull.repository}, so its session stays stopped.`),
      (err: unknown) => notice(`Couldn't start the session of !${pull.id}: ${errorText(err)}`),
    );
  };
  return (
    <div key={info.id} ref={box} className="kd-window-review" hidden={!shown}>
      <ErrorBoundary view="Your pull request">
        <Suspense fallback={null}>
          <ReadAvatar value={{ read: bridge().pulls.avatar, inbox: rest.inbox }}>
            <OwnPull
              {...rest}
              {...{ asReviewer, thread, times, shown }}
              id={info.id}
              pull={info.own}
              claude={views.client(info.id)}
              stopped={info.state === "stopped" ? (info.error ?? "") : null}
              ended={info.ended}
              unpushed={info.unpushed ?? null}
              onStart={start}
            />
          </ReadAvatar>
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

/** What stands behind Settings or the Tour, kept as it was with what you were writing in it, and hearing no keys meanwhile. */
function Behind({ away, children }: { away: boolean; children: ReactNode }) {
  return <Activity mode={away ? "hidden" : "visible"}>{children}</Activity>;
}

/** Settings or the Tour (`is`), while the window shows it or has it behind the other. */
function Cover({
  is,
  name,
  route,
  children,
}: {
  is: "settings" | "tour";
  name: string;
  route: Route;
  children: ReactNode;
}) {
  if (!holds(route, is)) return null;
  return (
    <Behind away={route.view !== is}>
      <ErrorBoundary view={name}>
        <Suspense fallback={null}>{children}</Suspense>
      </ErrorBoundary>
    </Behind>
  );
}

const isDevOpsOffline = (work: Work, discussions: Discussions): boolean =>
  (discussions.state === "failed" && discussions.offline) ||
  (work.state === "synced" && work.offline && discussions.state !== "synced");

function App({ views }: { views: SessionViews }) {
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  // An error from outside any one view (home's folders, a first message), until the next ⌘N.
  const [notice, setNotice, messages] = useStatusMessages();
  const now = useNow();
  const [reviews, onReviewing] = useReviews();
  const comments = useNewComments(setNotice);
  const plans = usePlans(sessions.map((s) => s.info.id));
  const entries = useRows(sessions, plans, now, reviews, comments, views.limits);
  const local = useWorkspaceRows(entries, setNotice);
  const { resizeTo } = local;
  const { cloud, remove: removeCloud } = useCloudSessions(setNotice);
  const here = underCloud(
    local.rows,
    cloud,
    sessions.map((s) => s.info),
  );
  const rows = [...cloudRows(cloud, now), ...here];
  const { route, behind, go, change, covers, landed } = useWhere(sessions, entries, cloud, setNotice);
  const session = sessionOf(route);
  const over = overOf(route);
  // The session whose review stays open, with what you were writing in it, while Settings or the Tour shows.
  const kept = sessions.find((s) => s.info.id === sessionOf(behind));
  const goToSession = useCallback((id: string) => go({ view: "session", id }), [go]);
  const last = useLastSession(session, views, go);
  const visited = useVisited(session);
  const queue = useQueue();
  const earlier = useEarlier();
  // History's Reopen, from the palette or an earlier ask in Needs you: the session that goes on with it.
  const reopen = (id: string) =>
    bridge()
      .history.reopen(id)
      .then(goToSession, (err: unknown) => setNotice(`Couldn't reopen the session: ${errorText(err)}`));
  // Continue on home and in an empty session: it shows a refusal beside the button.
  const continuePast = useCallback(
    async (past: string) => goToSession(await bridge().history.reopen(past)),
    [goToSession],
  );
  const { inbox, syncNow: syncPulls } = useInbox(setNotice);
  const work = useWork(setNotice);
  useCloses(work, inbox, change);
  const [tabWords, setTabWords] = useState<TabWords | null>(null);
  const discussions = useDiscussions(setNotice);
  const workSays = workWords(work, route.devops.open, tabWords);
  const showOver = (over: SessionAt["over"]) => session !== null && go({ view: "session", id: session, over });
  // The pull request open in Pull requests' review, for the breadcrumb and the status bar.
  const [pullOpen, setPullOpen] = useState<Reviewing | null>(null);
  const { pullShown, bare, openReview, pullWords } = usePullShown(sessions, route, reviews, pullOpen, inbox);
  const shown = sessions.find((s) => s.info.id === session);
  const pages = useCoordinatorTab(shown, route.session.page, go, mac);
  const covered = over !== null || pages.onPage;
  const [overlay, setOverlay] = useState<Overlay>(null);
  const warnAt = useUsageWarning(setNotice);
  const vim = useVimKeys(setNotice);
  useLimits(views, setNotice);
  useWorkingSpinner(setNotice);
  const codeLook = useCodeLook(setNotice);
  const buildsRead = useBuilds(setNotice);
  const builds = waitingBuilds(buildsRead);
  const setAside = ({ organization, id, comment }: Discussion, aside: boolean) =>
    void bridge()
      .discussions.setAside({ organization, id, comment: comment.id, aside })
      .catch((err: unknown) => setNotice(`Couldn't set #${id} aside: ${errorText(err)}`));
  const cards = cardsOf(queue.waiting);
  const refused = useRefused(inbox, setNotice);
  const together = useTogether({
    inbox,
    showing: openReview,
    post: refused.post(post),
    open: (next) => (next ? openPull(next, asEnter(next)) : go({ view: "pulls", open: null })),
    onNotice: setNotice,
  });
  const calls = { ...pullCalls, post: together.post };
  const openCover = useCallback(
    (name: string, to: To) => {
      // At once, so that only a sheet under ⌘K or the shortcuts is left to see. It would open unseen behind that.
      flushSync(() => setOverlay(null));
      if (underSheet()) setNotice(`Close what is open here first, then open ${name}.`);
      else go(to);
    },
    [go, setNotice],
  );
  const openSettings = useCallback(
    (find?: string) => openCover("Settings", { view: "settings", ...settingsAt(find) }),
    [openCover],
  );
  const openTour = useCallback(
    (feature?: string) => openCover("the Tour", { view: "tour", ...(feature && { feature, query: "" }) }),
    [openCover],
  );
  const [tourCrumb, setTourCrumb] = useState("");
  // One asked for while the page loaded comes as this subscribes, too early to draw at once.
  useEffect(() => bridge().settings.onOpen(() => queueMicrotask(openSettings)), [openSettings]);
  useEffect(() => bridge().onOpenTour(() => queueMicrotask(openTour)), [openTour]);
  const setup = useSetupChecks(route.view === "home", setNotice, openSettings);
  const sessionName = (id: string) => nameIn(sessions, id);
  const needsSessionName = (id: string) => {
    const p = plans.get(id);
    return p ? (p.title ?? p.file) : sessionName(id);
  };
  const outbox = useOutbox(
    {
      hold: (item, a) =>
        bridge().needsYou.hold(
          item.sessionId,
          "surfaceReply" in a
            ? { type: "surface-reply", id: item.card.id, reply: a.surfaceReply }
            : { type: "answer", id: item.card.id, answer: a },
        ),
      undo: (cardId) => bridge().needsYou.undo(cardId),
    },
    needsSessionName,
    setNotice,
  );
  const next = (outside?: { id: string | null }) => {
    const to = nextAt(queue.waiting, route, outside);
    if (to) go(to);
  };
  // ⌥⌘J from another app is ⌘J here; the listener reads the latest `land` without subscribing again.
  const land = (id: string | null) =>
    id !== null && sessions.some((s) => s.info.id === id) ? go({ view: "session", id }) : next({ id });
  const jump = useRef(land);
  jump.current = land;
  useEffect(() => bridge().needsYou.onJump((id) => jump.current(id)), []);
  useEffect(() => bridge().needsYou.onChime(chime), []);
  // From the palette: over what is open in DevOps, so Esc goes to the tab behind it.
  const openItem = ({ organization, id, title }: OpenItem) =>
    go({ view: "devops", open: [{ organization, id, title }] });
  const links = linksOf(behind, go, inbox, sessionName);
  const homeDraft = useHomeDraft();
  const [newPlan, setNewPlan] = useState<NewPlanFrom | null>(null);
  // Every way to a new session: home, on `folder` or on the one it has.
  const openHome = (folder?: string) => {
    setNotice(null);
    // A folder picked for a message that was never written is forgotten: home opens where the user is now.
    if (route.view !== "home") homeDraft.forget();
    if (folder) homeDraft.setFolder(folder);
    go({ view: "home" });
    homeDraft.focus();
  };
  // A started session runs, so a failure to send its first message is the message's, not the start's: the status bar
  // says so, since home is gone by then and a second Send would start another session.
  const sendFirst = (id: string, firstMessage: string, images: ImageInput[] = []) => {
    if (!firstMessage && images.length === 0) return;
    views.sendFirst(id, firstMessage, images).catch((err: unknown) => {
      setNotice(`The first message wasn't sent: ${errorText(err)}`);
    });
  };
  const started = (id: string, firstMessage: string, images?: ImageInput[]) => {
    goToSession(id);
    sendFirst(id, firstMessage, images);
  };
  const [cloudAsked, setCloudAsked] = useState<CloudAsked | null>(null);
  // One you went away from doesn't wait for you there, with ↵ as its key.
  useEffect(() => {
    if (cloudAsked && rowOf(behind) !== cloudAsked.id) setCloudAsked(null);
  }, [behind, cloudAsked]);
  const askInCloud = (asked: CloudAsked) => {
    setCloudAsked(asked);
    go({ view: "cloud", id: asked.id });
  };
  const removeRow = (id: string, sure: boolean) => {
    const row = cloud.find((c) => c.id === id);
    // Merged or closed, there is nothing left to follow.
    if (!sure && row && !cloudEnded(row)) return askInCloud({ id, asks: "remove" });
    setCloudAsked(null);
    removeCloud(id);
  };
  const bringHome = (id: string, answer: HomeAnswer | null) => {
    setNotice(null);
    setCloudAsked(null);
    return bridge()
      .cloud.home(id, answer)
      .then(
        (got) => {
          if ("session" in got) return goToSession(got.session);
          askInCloud({ id, asks: got.asks });
        },
        (err: unknown) => setNotice(`Couldn't bring the cloud session home: ${errorText(err)}`),
      );
  };
  // Another tab or item in DevOps is elsewhere too.
  const place = `${route.view} ${rowOf(route)} ${route.devops.tab} ${route.devops.open.at(-1)?.id}`;
  const latest = useRef({ place, notice });
  latest.current = { place, notice };
  const startFrom = useStartFrom(place, [notice, setNotice], (draft) => {
    // Home is emptied once the session it is starting runs, and what it is from would go with it.
    if (homeDraft.starting) {
      setNotice(`A session is starting. Start from ${draft.name} again once it runs.`);
      return;
    }
    const inHome = () => {
      homeDraft.startFrom(draft);
      go({ view: "home" });
      homeDraft.focus();
    };
    // A fix has nothing left to fill in once its folder is known. What to do for an item is the user's to write.
    const { folder, words } = draft;
    if (draft.verb !== "Fix" || folder === null) return inHome();
    // Starting can take a while, and whoever went elsewhere meanwhile stays there.
    const stays = () => latest.current.place === place;
    const starting = `Starting a session for ${draft.name}…`;
    setNotice(starting);
    homeDraft.setStarting(true);
    const start = async () => {
      const { worktree } = await bridge().folderAt(folder);
      const where = worktree?.always ? "worktree" : "folder";
      return startAt({ cwd: folder, mode: null, model: null }, draft.item ?? undefined, where, words);
    };
    start()
      .then(
        (id) => {
          if (latest.current.notice === starting) setNotice(null);
          (stays() ? started : sendFirst)(id, messageWith(words, draft.parts));
        },
        (err: unknown) => {
          if (!stays()) return setNotice(`The session for ${draft.name} didn't start: ${errorText(err)}`);
          setNotice(null);
          inHome();
          homeDraft.setError(errorText(err));
        },
      )
      .finally(() => homeDraft.setStarting(false));
  });
  const startItem = useCallback(
    ({ organization, id }: WorkItemKey) =>
      startFrom(`Reading #${id} from Azure DevOps…`, `Couldn't read #${id} to start from it`, ({ draftFrom }) =>
        draftFrom({ organization, id }, bridge().items),
      ),
    [startFrom],
  );
  const startFix = useCallback(
    (build: ExplainedBuild, step: FailedStep, item: WorkItemRow | null) =>
      startFrom("Looking for the build's code…", "Couldn't start from the failed build", ({ draftOfFix }) =>
        draftOfFix(build, step, bridge().items, sessionItemOf(item)),
      ),
    [startFrom],
  );
  const pane = useMaximizedPane(rows, session, covered);
  const stage = stageOf(rows, session, pane.maximized);
  // A session dropped on a pane, a row or its own row (WS4) is then the one shown, where it landed.
  const moveTo = useCallback(
    (id: string, to: Target) => {
      pane.restore();
      return bridge()
        .workspaces.move(id, to)
        .then(
          () => goToSession(id),
          (err: unknown) => setNotice(`Couldn't move the session: ${errorText(err)}`),
        );
    },
    [goToSession, setNotice, pane.restore],
  );
  const drag = useSessionDrag(moveTo);
  const order = useRowOrder(rows, drag.session !== null);
  useLooked(shown?.info, pages.onPage, setNotice);
  useEndedReviews(sessions, setNotice);
  const toldOfWaiting = useRef(new Set<string>());
  const losesMessages = (info: SessionInfo) =>
    warnsOfWaiting(info, views.toTakeAlong(info.id).queued, toldOfWaiting.current, setNotice);
  // With its drafts gone, an ended review is archived as any other is.
  const discardReview = (id: string) => {
    const info = infoOf(id);
    const pull = info?.pull ?? info?.own;
    if (!info || !pull) return;
    // Before the drafts go, so the button does both or neither. A teammate's review goes by itself once Claude is done.
    if (info.own && losesMessages(info)) return;
    try {
      forget(pull);
    } catch (err) {
      setNotice(`Couldn't discard the drafts: ${errorText(err)}`);
      return;
    }
    // Your own doesn't go by itself.
    if (info.own) archive(info, setNotice);
  };
  const [renaming, setRenaming] = useState<SessionInfo | null>(null);
  // A row's menu acts on the session it was opened on, shown or not; the keys act on the shown one.
  const infoOf = (id: string) => sessions.find((s) => s.info.id === id)?.info;
  const rename = (id: string) => setRenaming(infoOf(id) ?? null);
  const [phaseFor, setPhaseFor] = useState<string | null>(null);
  const joined = (id: string, message: string) => {
    views.goesOn(id);
    goToSession(id);
    views
      .sendWhenRunning(id, message)
      .catch((err: unknown) => setNotice(`The phase's message wasn't sent: ${errorText(err)}`));
  };
  const compactCardOf = (id: string) =>
    cards.find((w) => w.sessionId === id && w.card.kind === "compact")?.card.id ?? null;
  const handOff = useHandOff(views, compactCardOf);
  // ⌘R, ⌘D and ⌘⌫ come only while a session is shown, so `shown` is there.
  const onRename = () => shown && rename(shown.info.id);
  const onArchive = () => shown && rowActions.archive(shown.info.id);
  const onMarkDone = () => shown && markDone(shown.info, setNotice);
  // A session that is starting has nothing to hand off yet; its Hand off buttons are off or under the scrim.
  const onHandOff = () => shown && !shown.starting && !shown.info.coordinator && handOff.start(shown.info.id);
  // What follows a phase's end (HO4b, PL14), with the window as it is when main decides it.
  const phaseNext = useRef<(next: PhaseNext) => void>(() => undefined);
  phaseNext.current = (next) =>
    afterPhase(next, {
      views,
      handOff,
      started,
      sendBackground: sendFirst,
      notice: setNotice,
      viewing: (id) => {
        if (session === null || covered) return false;
        if (session === id) return true;
        const shownPath = plans.get(session)?.path;
        return shownPath !== undefined && shownPath === plans.get(id)?.path;
      },
    });
  useEffect(() => bridge().plan.onPhaseNext((next) => phaseNext.current(next)), []);
  const plan = usePlan(shown?.info.id);
  const handoffAt = useHandoffAt(plan !== null, setNotice);
  const planSide = usePlanSide(plan !== null, session, covered);
  const maximize = (what: Maximize) => {
    if (session !== null) maximizeIn(session, what, pane, planSide, setNotice);
  };
  // The session menu's changes; one the session can't take goes to the status bar, and vc's own refusals to its toast.
  const configure = (id: string, msg: SettingMsg) => {
    try {
      views.configure(id, msg);
    } catch (err) {
      setNotice(`Couldn't change the session: ${errorText(err)}`);
    }
  };
  // Reset to my settings: the mode Claude Code would start this folder in, and its own model and effort, in turn.
  const reset = async (id: string, cwd: string, readOnly: boolean) => {
    try {
      const { msgs, kept } = resetTo(await bridge().claudeDefaultMode(cwd), readOnly);
      await views.configureInTurn(id, msgs);
      setNotice(
        kept ? `Reset, but your default mode, ${kept}, isn't one MoonVane sets; the mode stays as it was.` : null,
      );
    } catch (err) {
      setNotice(`Couldn't reset the session: ${errorText(err)}`);
    }
  };
  const onPanes = (intent: PaneIntent) =>
    runPanes(intent, { select: goToSession, moveTo, maximize, notice: setNotice });
  const sessionActions: RowActions = {
    newIn: (id) => {
      const info = infoOf(id);
      if (info) openHome(info.cwd);
    },
    rename,
    diffSince: (id) => go(reviewOf(id, "looked")),
    reviewFile: (id, path) => go(reviewOf(id, { path, branch: true })),
    markDone: (id) => {
      const info = infoOf(id);
      if (info) markDone(info, setNotice);
    },
    handOff: (id) => handOff.start(id),
    runPlan: setPhaseFor,
    backToCli: (id) => {
      const info = infoOf(id);
      if (info?.state === "running") void backToCli(info, views.toTakeAlong(id), setNotice);
    },
    archive: (id) => {
      if (views.asksToArchive(id)) {
        // Nothing may cover the question: its keys answer it.
        uncoverChat();
        planSide.uncover();
        return go(chatOf(id));
      }
      const info = infoOf(id);
      if (info && !losesMessages(info)) archive(info, setNotice);
    },
    openCloud: openCloudWith(setNotice),
    bringHome: (id) => void bringHome(id, null),
    pin: (id, on) => {
      order.onPin(true);
      void bridge()
        .workspaces.pin(id, on)
        .catch((err: unknown) => {
          order.onPin(false);
          setNotice(`Couldn't ${on ? "pin" : "unpin"} the workspace: ${errorText(err)}`);
        });
    },
  };
  const rowActions = withCloudRows(sessionActions, (id) => removeRow(id, false));
  const showChat = (id: string) => go(chatOf(id));
  const answerInChat = (id: string) => go(chatOf(id, "message"));
  const asks: SessionActs = {
    goOnWith: continuePast,
    openHandoff: handOff.view,
    writeHandoff: handOff.start,
    continuePaused: async (id) => {
      try {
        const next = await bridge().plan.continuePaused(id);
        started(next.id, next.message);
      } catch (err) {
        setNotice(`Couldn't continue the plan: ${errorText(err)}`);
        throw err;
      }
    },
    acknowledgePlan: (id) =>
      void bridge()
        .look(id)
        .catch((err: unknown) => setNotice(`Couldn't note which session you look at: ${errorText(err)}`)),
    stopOwn: (id, edit) => stopOwn(id, edit, sessions, handOff, setNotice),
    archive: rowActions.archive,
    archiveNow: (id) => {
      const info = infoOf(id);
      if (info) archive(info, setNotice);
    },
    reopenSurface: async (cwd, message) => started(await bridge().start(cwd), message),
    go,
    landed,
  };
  // In one ref: they are other ones at each draw, which would draw every chat.
  const acts = useRef(asks);
  acts.current = asks;
  // The review went to the session, so what it does with it is in the chat.
  const reviewSent = (id: string) => {
    answerInChat(id);
    return reviewed(id).catch((err: unknown) => {
      setNotice(`Since my review didn't move: ${errorText(err)}`);
      throw err;
    });
  };
  const steps = useStartStep(views, showChat, setNotice);
  const yours = refused.yours(yoursActions(views, sessions, showChat, setNotice));
  /** Shows a pull request's session, starting it if it has none: a teammate's review (RS2), or your own at `at` (RS5). */
  const showPullSession = (pull: InboxPull, at: OpenAt) => {
    const { part, ...own } = at;
    if (pull.group === "yours") {
      return openOwn(pull, (id) => go({ view: "session", id, over: "pull", own }), setNotice);
    }
    return startReview(pull, sessions, (id) => go({ view: "session", id, land: part ? { part } : null }), setNotice);
  };
  /** Opens a pull request in its session. Where Claude may not read its code, or that can't start, in Pull requests. */
  const openPull = (pull: InboxPull, at: OpenAt) => {
    const key = keyOf(pull);
    // A review that opens in Pull requests leads back to the list, and on over the link that led there.
    const from = behind.view === "pulls" ? behind.pulls.from : null;
    go({ view: "pulls", row: key, open: null, from });
    void showPullSession(pull, at).then(
      (inSession) => inSession || change.pulls((was) => ({ ...was, open: { key, ...at } })),
    );
  };
  /** The same by its key: at one thread as its author, or, without one, as ↵ on its row does. */
  const openPullOf = (key: string, thread: number | null) => {
    const pull = inbox.state === "synced" ? inbox.pulls.find((p) => keyOf(p) === key) : undefined;
    const at = pull && thread === null ? asEnter(pull) : { asReviewer: false, thread };
    if (pull) openPull(pull, at);
    // It opens there once a sync brings it.
    else go({ view: "pulls", row: key, open: { key, ...at } });
  };
  // A row that needs you for a reviewer's comment opens on it, not on its chat. A review you left there comes back as it
  // was, with what you were typing; it lists the comment too.
  const pickRow = (id: string) => {
    const thread = commentedThread(sessions, id, comments);
    if (thread === null) return go(rowAt(id));
    const reading = session === id && route.session.own?.asReviewer;
    go({ view: "session", id, over: "pull", ...(!reading && { own: { asReviewer: false, thread } }) });
    if (!reading) return;
    const own = infoOf(id)?.own;
    if (own)
      yours.seen(own).catch((err: unknown) => setNotice(`Needs you may still list its comments: ${errorText(err)}`));
  };
  const backToPulls = ({ organization, id }: ReviewPull) =>
    go({ view: "pulls", row: `${organization}/${id}`, open: null });
  const dropFolder = (folder: File) => {
    const path = droppedPath(folder, setNotice);
    if (!path) return;
    // Main refuses a file, which would leave home on something no session can start in.
    bridge()
      .folderAt(path)
      .then(
        () => openHome(path),
        (err: unknown) => setNotice(`Couldn't open ${path}: ${errorText(err)}`),
      );
  };
  const content = (
    <Window
      mac={mac}
      rows={order.rows}
      order={order}
      moved={movedSince(rows, now)}
      waiting={counted(queue.waiting).length}
      pulls={pullsCount(inbox)}
      work={workCount(work)}
      workStatus={workSays.status}
      homeStatus={homeDraft.status}
      workCrumb={workSays.crumb}
      pullsStatus={pullWords.status}
      pullsCrumb={pullWords.crumb}
      zen={pullWords.zen}
      {...{ route, behind, go }}
      onPick={pickRow}
      onNext={() => next()}
      onNew={() => openHome()}
      onDropFolder={dropFolder}
      drag={drag}
      onShortcuts={() => setOverlay("shortcuts")}
      onPalette={() => setOverlay("palette")}
      onTheme={() => switchTheme(setNotice)}
      onZoom={(zoom) => zoomApp(zoom, setNotice)}
      onWindowControl={(action) => controlWindow(action, setNotice)}
      onSettings={() => openSettings()}
      onTour={() => openTour()}
      tourCrumb={tourCrumb}
      vim={vim}
      onFeedback={() => bridge().feedback.ask()}
      onRename={onRename}
      onMarkDone={onMarkDone}
      onArchive={onArchive}
      onHandOff={onHandOff}
      onPanes={onPanes}
      rowActions={rowActions}
      notice={notice ?? connection(shown)}
      onNotice={setNotice}
      messages={messages}
      banner={
        <div className="kd-window-banners">
          <ErrorBoundary view="The error banner">
            <Suspense fallback={null}>
              <ErrorBanner errors={appErrors} />
            </Suspense>
          </ErrorBoundary>
          <LimitBanner usages={sessions.map((s) => s.usage)} now={now} />
        </div>
      }
      sessionMenu={
        shown?.settings && (
          <SessionMenu
            mac={mac}
            settings={shown.settings}
            review={pullShown}
            current={shown.usage.model}
            context={shown.usage.context}
            live={shown.info.state === "running" && shown.connected}
            change={(msg) => configure(shown.info.id, msg)}
            onReset={() => {
              const { id, cwd } = shown.info;
              void reset(id, cwd, shown.settings?.readOnly ?? false);
            }}
            onCompact={() => {
              try {
                views.send(shown.info.id, "/compact");
              } catch (err) {
                setNotice(`Couldn't compact the session: ${errorText(err)}`);
              }
            }}
            onRename={onRename}
            done={shown.info.done === true}
            onMarkDone={onMarkDone}
            onArchive={onArchive}
            onBackToCli={() => rowActions.backToCli(shown.info.id)}
            onHandOff={onHandOff}
            starting={shown.starting}
            onRunPlan={() => setPhaseFor(shown.info.id)}
          />
        )
      }
      setup={setup}
      meters={
        <UsageMeters
          sessions={sessions.map((s) => ({ id: s.info.id, name: nameOf(s.info), usage: s.usage }))}
          now={now}
          spendByDay={spendByDay}
          warnAt={warnAt}
        />
      }
    >
      <Cover is="settings" name="Settings" route={route}>
        <SettingsPage at={route.settings} onAt={covers.settings} onBack={covers.back} mac={mac} />
      </Cover>
      <Cover is="tour" name="The Tour" route={route}>
        <TourView
          at={route.tour}
          onAt={covers.tour}
          onBack={covers.back}
          onShown={setTourCrumb}
          keys={vim.keys}
          acts={{ go, sessions: entries, visited, openHome: () => openHome(), setOverlay }}
          mac={mac}
        />
      </Cover>
      <Behind away={isCover(route.view)}>
        {behind.view === "pulls" && (
          <ErrorBoundary view="Pull requests">
            <Suspense fallback={null}>
              <ReadAvatar value={{ read: bridge().pulls.avatar, inbox }}>
                <PullsView
                  inbox={inbox}
                  now={now}
                  onSignIn={openSettings}
                  onSyncNow={syncPulls}
                  {...calls}
                  merge={merge}
                  onMergeFailed={setNotice}
                  at={route.pulls}
                  onAt={change.pulls}
                  onOpen={openPull}
                  {...steps}
                  onReviewing={setPullOpen}
                  onTogether={together.start}
                  wrap={vim.listWrap}
                  yours={yours}
                />
              </ReadAvatar>
            </Suspense>
          </ErrorBoundary>
        )}
        <ShownCloud
          cloud={cloud}
          row={rowOf(behind)}
          now={now}
          sessions={sessions}
          onRemove={removeRow}
          onHome={bringHome}
          asked={cloudAsked}
          front={rowOf(route) === rowOf(behind)}
          onNotNow={() => setCloudAsked(null)}
          onShowSession={goToSession}
          onError={setNotice}
        />
        {behind.view === "devops" && (
          <ErrorBoundary view="DevOps">
            <Suspense fallback={null}>
              <ReadAvatar value={{ read: bridge().pulls.avatar, inbox }}>
                <DevOpsView
                  work={work}
                  discussions={discussions}
                  onSetAside={setAside}
                  now={now}
                  onStandUp={bridge().work.standUp}
                  keeping={bridge().work}
                  builds={builds}
                  onFix={startFix}
                  sprint={bridge().sprint}
                  search={bridge().search}
                  outbox={bridge().outbox}
                  onWords={setTabWords}
                  onError={setNotice}
                  items={bridge().items}
                  claude={{ sessions: allSessions(entries), onStart: startItem, onSession: goToSession }}
                  at={route.devops}
                  onAt={change.devops}
                  onSignIn={openSettings}
                  onReadNow={() =>
                    void (route.devops.tab === "threads" ? bridge().discussions : bridge().work)
                      .readNow()
                      .catch((err: unknown) => setNotice(`Couldn't read from Azure DevOps: ${errorText(err)}`))
                  }
                />
              </ReadAvatar>
            </Suspense>
          </ErrorBoundary>
        )}
        {behind.view === "history" && (
          <ErrorBoundary key={route.history.asked} view="History">
            <Suspense fallback={null}>
              <HistoryView
                at={route.history}
                onAt={change.history}
                history={bridge().history}
                handoff={bridge().handoff}
                mac={mac}
                now={now}
                project={last.project}
                synced={inbox.state === "synced" && !inbox.kept}
                last={last.running}
                start={(cwd) => bridge().start(cwd)}
                onReopened={(id, message) => (message ? started(id, message) : goToSession(id))}
                onNew={() => openHome()}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {behind.view === "needs-you" && (
          <ErrorBoundary view="Needs you">
            <Findable>
              <NeedsYou
                go={go}
                buildsTrouble={buildsTrouble(buildsRead)}
                devOpsOffline={isDevOpsOffline(work, discussions)}
                onFix={(build, step) => startFix(build, step, null)}
                onNotNow={(d) => setAside(d, true)}
                onOpenComment={(c) => openPullOf(`${c.organization}/${c.pull}`, c.thread)}
                onOpenCloud={openCloudWith(setNotice)}
                earlier={earlier}
                onReopen={reopen}
                queue={queue.waiting}
                sending={queue.sending}
                order={queue.order}
                said={outbox.said}
                at={route["needs-you"]}
                onAt={change.needsYou}
                answer={outbox.put}
                undo={(id) => {
                  const item = queue.sending.find((w) => w.card.id === id);
                  void outbox
                    .undo(id)
                    .then((back) => back && item && change.needsYou((was) => opening(item.card, was)));
                }}
                covered={overlay !== null}
                sessionName={needsSessionName}
                inPlan={(id) => plans.has(id)}
                onHandOff={(id) => handOff.start(id)}
                onNewSession={() => openHome()}
                mac={mac}
                wrap={vim.listWrap}
                now={now}
              />
            </Findable>
          </ErrorBoundary>
        )}
        {behind.view === "home" && (
          <ErrorBoundary view="Home">
            <HomeView
              draft={homeDraft}
              lastFolder={last.folder}
              covered={overlay !== null}
              newPlan={newPlan}
              onNewPlan={(at, first, goal) => setNewPlan({ at, first, goal, item: homeDraft.from?.item ?? undefined })}
              now={now}
              views={views}
              onStarted={started}
              onCloud={(id) => go({ view: "cloud", id })}
              onReview={(id) => go(reviewOf(id, "uncommitted"))}
              onContinue={continuePast}
              onResume={() => go({ view: "history" })}
              onError={setNotice}
            />
          </ErrorBoundary>
        )}
      </Behind>
      {kept?.info.link !== undefined && (
        <ReviewTab key={kept.info.id} shown={over === "review"}>
          <ReadImage value={(blob) => reviewImage(kept.info.id, blob)}>
            <ReviewView
              sessionId={kept.info.id}
              link={kept.info.link}
              diff={reviewDiff}
              reviewed={reviewSent}
              send={(text) => views.send(kept.info.id, text)}
              lines={reviewLines}
              revert={reviewRevert}
              open={reviewOpen}
              ask={askIn(route.session)}
              onAskShown={landed}
              approvalWaiting={kept.approval ?? null}
              shown={over === "review"}
              workLeft={kept.info.workLeft}
              onChat={() => answerInChat(kept.info.id)}
            />
          </ReadImage>
        </ReviewTab>
      )}
      <OwnPullOver
        {...pullCalls}
        post={refused.post(post)}
        info={kept?.info}
        over={over}
        own={route.session.own}
        views={views}
        notice={setNotice}
        inbox={inbox}
        now={now}
        yours={yours}
        onDiscard={discardReview}
        onArchive={rowActions.archive}
        onReviewing={onReviewing}
        onBack={backToPulls}
        wrap={vim.listWrap}
      />
      <NewPlan
        from={newPlan}
        draft={homeDraft}
        notice={setNotice}
        onStarted={started}
        onClose={() => setNewPlan(null)}
      />
      <Renaming session={renaming} onClose={() => setRenaming(null)} />
      <RunningPhase
        id={phaseFor}
        sessions={sessions}
        notice={setNotice}
        onJoined={joined}
        onStarted={started}
        onClose={() => setPhaseFor(null)}
      />
      <HandOffSheet handOff={handOff} views={views} notice={setNotice} onStarted={started} />
      <Feedback view={viewName(route, shown?.info)} onSaved={setNotice} />
      <Overlays
        open={overlay}
        keys={vim.keys}
        scope={scopeOf(
          route,
          openReview !== null,
          shown?.info.coordinator !== undefined,
          session !== null && stageShows(session),
        )}
        onClose={() => setOverlay(null)}
        onError={setNotice}
        folder={last.project}
        palette={{
          mac,
          queue: cards,
          sessions: order.rows.flatMap((r) => r.sessions),
          numbered: order.rows.map((r) => r.focus.id),
          visited,
          session,
          reviewable: !bare,
          sessionName,
          openSurfaces: views.openSurfaces(),
          openSurface: (sessionId, surfaceId) => {
            go({ view: "session", id: sessionId, over: null });
            views.selectSurface(sessionId, surfaceId);
            dispatchSurfaceCommand({ kind: "show-stage" }, sessionId);
          },
          maximize,
          inbox,
          openPull: (key) => openPullOf(key, null),
          work,
          openItem,
          startItem,
          openCard: ({ card }) => go((from) => ({ view: "needs-you", ...opening(card, from["needs-you"]) })),
          go,
          reopen,
          openDecision: (decision) => go((from) => ({ view: "history", ...atDecision(decision, from.history) })),
          newSession: () => openHome(),
          next,
          review: () => showOver("review"),
          shortcuts: () => setOverlay("shortcuts"),
          feedback: () => bridge().feedback.ask(),
          theme: () => switchTheme(setNotice),
          zoom: (zoom) => zoomApp(zoom, setNotice),
          settings: openSettings,
          tour: openTour,
          vimKeys: vim.vimKeys,
          keyMap: vim.keys,
        }}
      />
      {/* The shown session's view; its Review tab and Needs you hide it. */}
      <div className="kd-window-session" hidden={session === null || over !== null}>
        <StageStrip
          shown={shown}
          sessions={sessions}
          bare={bare}
          split={stage !== null}
          mac={mac}
          plan={plan}
          context={shown?.usage.context}
          warnAt={handoffAt}
          onHandOff={onHandOff}
          pane={planSide.open}
          onPane={planSide.toggle}
          starting={Boolean(shown?.starting)}
          pausedCompact={Boolean(shown && compactCardOf(shown.info.id) !== null)}
          tab={pages.tab}
          onTab={pages.show}
        />
        <ErrorBoundary view={pages.tab} key={`${session} ${pages.tab}`}>
          <CoordinatorPage
            coordinator={shown}
            drafts={views.ruleDrafts}
            limits={views.limits}
            {...{ sessions, pages, now }}
            onOpen={goToSession}
          />
        </ErrorBoundary>
        <div className="kd-window-body" hidden={pages.onPage}>
          <StageArea
            stage={stage}
            row={rows.find((r) => r.sessions.some((s) => s.id === session))}
            session={session}
            drag={drag}
            onSelect={goToSession}
            onResize={resizeTo}
            maximized={pane.maximized}
            onMaximize={(id) => {
              goToSession(id);
              pane.toggle(id);
            }}
            hidden={planSide.maximized}
            notice={setNotice}
            menu={{
              mac,
              vimKeys: vim.vimKeys,
              actions: rowActions,
              onPlace: (id, key) => onPanes(placeKey(key, id, rows, session)),
            }}
          >
            <SessionBoxes
              views={views}
              sessions={sessions}
              shown={session}
              covered={covered}
              stage={stage}
              acts={acts}
              land={route.session.land}
              review={(info, pull) => (
                <ReviewOf
                  {...calls}
                  views={views}
                  info={info}
                  pull={pull}
                  shown={info.id === session}
                  asked={info.id === session ? partIn(route.session) : null}
                  inbox={inbox}
                  now={now}
                  onReviewing={onReviewing}
                  onBack={backToPulls}
                  onDiscard={discardReview}
                  onStart={(pull) => void startReview(pull, sessions, goToSession, setNotice)}
                  wrap={vim.listWrap}
                />
              )}
            />
          </StageArea>
          <PlanSide
            plan={plan}
            open={planSide.open}
            split={stage !== null}
            maximized={planSide.maximized}
            onMaximize={planSide.maximize}
            onFailed={planSide.setFailed}
            context={shown?.usage.context}
            onHide={planSide.close}
            onOpenHandoff={handOff.view}
            starting={Boolean(shown?.starting)}
          />
        </div>
      </div>
    </Window>
  );
  return (
    <CodeLooks value={codeLook}>
      <FolderDrop disabled={drag.session !== null} onDropFolder={dropFolder}>
        <Linked value={links}>{content}</Linked>
      </FolderDrop>
    </CodeLooks>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("MoonVane's page has no #root");
const { posted, postedPutAway } = bridge().pulls;
const draftsKept = () =>
  void postedPutAway().catch((err: unknown) => bridge().viewFailed("your drafts after a post", errorText(err)));
/** Draws the window. A function, since an `await` of the module itself has the build load most views up front. */
async function draw(at: HTMLElement): Promise<void> {
  // Before a review reads its drafts: one that shows what already went out would post it twice.
  try {
    const reviews = await posted();
    putAway(reviews);
    if (reviews.length > 0) draftsKept();
  } catch (err) {
    void bridge().viewFailed("your drafts after a post", errorText(err));
  }
  // A post's outcome drops its drafts at once, so any change to them comes after that.
  onDrafts(draftsKept);
  const views = new SessionViews();
  bridge().sessions((list) => views.sync(list));
  const { saveTemplate, onDrawingEnded } = bridge();
  const surfaceHost = { saveTemplate, onDrawingEnded };
  createRoot(at).render(
    <StrictMode>
      {/* Every pull request's diff reads its pictures from the blobs kept for pull requests; a session's review sets its own. */}
      <ErrorBoundary view="MoonVane" line="Your sessions still run.">
        <ReadImage value={bridge().pulls.image}>
          <SurfaceHostContext value={surfaceHost}>
            <App views={views} />
          </SurfaceHostContext>
        </ReadImage>
      </ErrorBoundary>
    </StrictMode>,
  );
}
void draw(root);
// The Tour marks what you have used, which the first paint needn't wait for.
requestIdleCallback(() => void import("./tour/noticing.js"));
