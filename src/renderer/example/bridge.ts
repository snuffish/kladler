import type {
  Builds,
  CriteriaCheck,
  Definitions,
  Discussions,
  FoundWork,
  Inbox,
  ItemHistory,
  KnownSprint,
  Linkable,
  Made,
  Moved,
  NewComment,
  PullIteration,
  PullThread,
  PushRead,
  ReplyDraft,
  RichText,
  SprintChoice,
  SprintFound,
  SprintSize,
  StandUp,
  StateChoice,
  TaskSuggestion,
  Teammate,
  ThreadSuggestion,
  Unsent,
  Work,
  WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { PlanDraft } from "@moonvane/core/plan";
import type { PlanChange } from "@moonvane/core/plan-draft";
import type { SessionPreview } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { AppError } from "../../main/app/error-banner.js";
import type { HomeAsk } from "../../main/cloud/cloud-home.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { CloudWork } from "../../main/cloud/cloud-watch.js";
import type { WrittenHandoff } from "../../main/plans/handoffs.js";
import type { PhaseDone } from "../../main/plans/phase-checks.js";
import type { OpenPlan, PastPlan, PlanView } from "../../main/plans/plans.js";
import type { ItemFollow } from "../../main/pulls/follows.js";
import type { SessionFolder, WorksIn } from "../../main/sessions/session-folder.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { Entry, PastAsk, Waiting } from "../../shared/cards.js";
import type { PullText } from "../../shared/cloud-pull-text.js";
import type { AtWork, DecidedBy } from "../../shared/decided.js";
import type { MoonVaneBridge, PastSession, SessionDiff, SettingsSnapshot, UnsentMessage } from "../../shared/ipc.js";
import type { Landing } from "../../shared/landing.js";
import type { Limits } from "../../shared/limits.js";
import type { FolderNotes } from "../../shared/notes.js";
import type { Rules } from "../../shared/rules.js";
import type { Settings } from "../../shared/settings.js";
import type { TourMarks } from "../../shared/tour-marks.js";
import type { Workspace } from "../../shared/workspaces.js";

/**
 * What the stub bridge shows: past sessions for History, running sessions, the cards that wait, the PR inbox, and
 * every session's changes in the Review tab.
 */
export type BridgeData = {
  past: PastSession[];
  /** History's decisions (PastDecision[]) as JSON, since a surface's tree is too deep for Playwright's argument type. */
  decisions?: string;
  sessions: SessionInfo[];
  /** The window's error banners; none when left out. */
  errors?: AppError[];
  /** What the Tour marks features by; off without it, as in the example. */
  tourMarks?: TourMarks;
  /** The limits coordinators' sessions are held to; as at the first launch when left out. */
  limits?: Limits;
  /** All that waits on you, as main sends it; `withEntries` puts the rest of the data that waits in it. */
  waiting: Entry[];
  inbox: Inbox;
  /** Your open work items; signed out when left out. */
  work?: Work;
  /** The failed builds on your branches; signed out without them. */
  builds?: Builds;
  /** The discussions that concern you; signed out without them. */
  discussions?: Discussions;
  /** What Claude writes for the stand-up; refused without it. */
  standUp?: StandUp;
  /** The followed team's sprint; no team without it. */
  sprint?: SprintFound;
  /** Why the followed team's sprint can't be read; null while its first read is on its way. */
  sprintFails?: string | null;
  /** The sprint read before, when that was, and that there is no network now. */
  sprintOffline?: KnownSprint;
  /** That the sign-in has no access to the followed team. */
  sprintNoAccess?: string;
  /** What the team's other sprints hold, by their ids. */
  sprintSizes?: Record<string, SprintSize>;
  sprintLooks?: Settings["sprintLooks"];
  /** Work items as their pages show them, by number. */
  items?: Record<number, WorkItemDetails>;
  /** Why no item can be read now, so what was read last shows. */
  itemsFail?: string;
  /** Who changed what in some of them. */
  histories?: Record<number, ItemHistory>;
  /** Claude's draft reply to each, by number. */
  drafts?: Record<number, ReplyDraft>;
  /** What Claude says of the start of a long discussion, by number. */
  summaries?: Record<number, string>;
  /** What waits to go out, which also means that no item can be read. */
  unsent?: readonly Unsent[];
  /** What Claude found of the criteria of some of them, an hour or so ago. */
  checks?: Record<number, CriteriaCheck>;
  /** Where a work item can go; refused without it. */
  states?: StateChoice[];
  sprints?: SprintChoice[];
  /** The description someone else wrote while you edited it; without it an edit is refused. */
  edited?: RichText;
  /** What Azure DevOps says to a move; refused without it. */
  itemMoved?: Moved;
  /** The tasks Claude suggests, and what Azure DevOps says to them; refused without it. */
  split?: TaskSuggestion;
  tasksMade?: Made;
  /** What All items shows of the followed team's project; no team without it. */
  found?: FoundWork;
  /** Who can get them. */
  teammates?: Teammate[];
  linkables?: Linkable[];
  /** Reviewers' new comments on your own pull requests; none without it. */
  comments?: NewComment[];
  diffs: SessionDiff[];
  /** History's preview of every past session; a question about Safari without it. */
  preview?: SessionPreview;
  /** What a session's vc says as the window connects to it (its hello, usage and the rest), by session id. */
  said?: Record<string, unknown[]>;
  /** Where a coordinator works; without, outside git. */
  worksIn?: Pick<WorksIn, "branch" | "remote">[];
  /** What coordinators decided without you, by their links; none without it. */
  decided?: DecidedBy;
  /** What the session does with a decision you take back, so Take back asks first; refused without it. */
  atWork?: AtWork;
  /** What each coordinator may decide without you, by its session's id; nothing without it. */
  rules?: Record<string, Rules>;
  /** The order each coordinator's sessions land in, by its session's id; an empty one without it. */
  landing?: Record<string, Landing[]>;
  /** The notes each coordinator sees, by its session's id; none without it. */
  notes?: Record<string, FolderNotes[]>;
  /** What an empty session shows of its folder; without, no git and no earlier session. */
  folder?: SessionFolder;
  /** The cloud sessions' rows, newest first. */
  cloud?: CloudRow[];
  /** What each cloud session's branch holds, by the session's id. */
  cloudWork?: Record<string, CloudWork>;
  /** What Bring home asks first; refused without it. */
  cloudHome?: HomeAsk;
  /** What Claude drafts for a cloud session's pull request; refused without it. */
  cloudPull?: PullText;
  /** The handoff main writes for any session; without one, Hand off is refused. */
  handoff?: WrittenHandoff;
  /** What an earlier phase answers Ask phase N with; without one, the question is refused. */
  answer?: string;
  /** The plan each session runs a phase of, by session id. */
  plans?: Record<string, PlanView>;
  /** The phase each session ended, with MoonVane's checks, by session id. */
  phasesDone?: Record<string, PhaseDone>;
  /** What sessions offer to do for their pull requests. */
  follows?: ItemFollow[];
  /** Plans in any folder with a phase left to do; none without. */
  openPlans?: OpenPlan[];
  /** The plan Claude drafts, or why it couldn't; null while it is still at it, and refused without one. */
  planDraft?: PlanDraft | string | null;
  /** What Claude makes of a change to it; it is still at it without one. */
  planChange?: PlanChange;
  /** History's plans run as phases; none without. */
  pastPlans?: PastPlan[];
  /** A teammate's pull request's changes, for any one opened; without them, opening one is refused. */
  pullDiffs?: FileDiff[];
  /** Pictures in the diffs, in base64 by blob id. */
  images?: Record<string, string>;
  /** Every file's lines in a teammate's pull request, for the gaps between hunks; empty without. */
  pullLines?: string[];
  /** What main finds for a name, for the peek in a pull request's review. */
  definitions?: Record<string, Definitions>;
  /** The review session main starts for a pull request, listed from then on; without one, Claude may not read it. */
  review?: SessionInfo | undefined;
  /** The session main starts for your own pull request; without one, Claude may not read it. */
  own?: SessionInfo | undefined;
  /** The folder a session from Azure DevOps starts in, and the session; no folder is known without it. */
  starts?: SessionInfo;
  /** Teammates' threads on any pull request opened; none without. */
  threads?: PullThread[];
  /** Claude's next steps on your own pull request; none without. */
  suggestions?: ThreadSuggestion[];
  /** The pushes to any pull request opened; none without. */
  iterations?: PullIteration[];
  /** Claude's read of any push asked about; without one, the read is refused. */
  pushRead?: PushRead;
  /** What sessions hadn't been sent when MoonVane last closed, by their ids; nothing without. */
  waited?: Record<string, UnsentMessage[]>;
  /** How many files have changed since the shown session's review read them; none without. */
  newer?: number;
  /** Why a past session's worktree is still there, by the session's id. */
  keptWorktrees?: Record<string, string>;
  /** Needs you's Earlier list; empty without. */
  earlier?: PastAsk[];
  /** The sidebar's workspaces; without, each session has a row of its own. */
  workspaces?: Workspace[];
  /** The workspaces main sends after a move; without, they stay as they are. */
  moved?: Workspace[];
  /** Settings, as main tells them to the page; it never says without them. */
  settings?: SettingsSnapshot;
  /** A screenshot data URL for FeedbackView; when set, `feedback.ask()` opens the feedback dialog with it. */
  feedbackShot?: string;
};

/**
 * Gives a page that has no bridge the example one, which only answers from `data`. Playwright runs it in the page as
 * source, so it names nothing outside itself; the type keeps it in step with the real bridge.
 */
export function installBridge(data: BridgeData): void {
  if (Reflect.has(window, "moonvane"))
    throw new Error("This page already has a bridge, so it can't get the example one");
  const { past, inbox, diffs } = data;
  /** A file as it is now, as far as its hunks have it: the lines between them are blank. */
  function linesOf(files: readonly FileDiff[] = [], blob: string): string[] {
    const lines: string[] = [];
    for (const l of files.find((f) => f.blob === blob)?.hunks.flatMap((h) => h.lines) ?? [])
      if (l.new !== undefined) lines[l.new - 1] = l.text;
    return Array.from(lines, (text) => text ?? "");
  }
  // What waits, and the answers in the outbox with what sends each.
  let waiting = data.waiting;
  let sending: { item: Waiting; at: number; leaves: ReturnType<typeof setTimeout> }[] = [];
  // Main gives every session a link.
  const linked = (s: SessionInfo): SessionInfo => ({ link: `link-${s.id}`, ...s });
  const sessions = data.sessions.map(linked);
  const off = () => () => undefined;
  const refused = () => Promise.reject(new Error("this is an example, so nothing happens"));
  // Each session's end of its port stays open, so the page sees its sessions connected, as a running app's are.
  const held: [id: string | undefined, port: MessagePort][] = [];
  // For `windowReady`. The window adds all its key listeners at once, after its first draw.
  const listen = window.addEventListener.bind(window);
  window.addEventListener = (type: string, fn: EventListenerOrEventListenerObject, options?: object | boolean) => {
    listen(type, fn, options);
    if (type === "keydown") (window as unknown as { hearsKeys: boolean }).hearsKeys = true;
  };
  (window as unknown as { moves: unknown[] }).moves = [];
  (window as unknown as { looked: (string | null)[] }).looked = [];
  // What the window said to each session, by its id.
  (window as unknown as { heard: unknown[] }).heard = [];
  (window as unknown as { archived: string[] }).archived = [];
  // What the connected sessions' vc says next, for a check that moves one (`id`) or all on (`say({ type: "auth", ... })`).
  (window as unknown as { say: (msg: unknown, id?: string) => void }).say = (msg, id) => {
    for (const [of, port] of held) if (id === undefined || of === id) port.postMessage(JSON.stringify(msg));
  };
  // Where main's next workspaces go, for a move with `moved` to send.
  let pushWorkspaces: (rows: Workspace[]) => void = () => undefined;
  let pushSessions: (list: SessionInfo[]) => void = () => undefined;
  let pushLooks: (looks: Settings["sprintLooks"]) => void = () => undefined;
  let pushDiscussions: (discussions: Discussions) => void = () => undefined;
  const onQueue = new Set<(waiting: Entry[], sending: Waiting[]) => void>();
  const pushQueue = (now: Entry[]) => {
    waiting = now;
    const held = sending.map((s) => s.item);
    for (const fn of onQueue) fn(waiting, held);
  };
  // What waits from now on, for an example in which a session asks something meanwhile.
  (window as unknown as { queue: (now: Entry[]) => void }).queue = pushQueue;
  // The sessions and the sidebar's workspaces from now on, for an example in which one starts or moves meanwhile.
  (window as unknown as { list: (now: SessionInfo[]) => void }).list = (now) => {
    sessions.splice(0, sessions.length, ...now.map(linked));
    pushSessions([...sessions]);
    if (!data.workspaces) pushWorkspaces(ownRows());
  };
  (window as unknown as { arrange: (now: Workspace[]) => void }).arrange = (now) => {
    data.workspaces = now;
    pushWorkspaces(now);
  };
  const ownRows = (): Workspace[] =>
    sessions.map((s) => ({
      id: `w${s.id}`,
      root: { kind: "pane", id: `p${s.id}`, tabs: [s.id], active: s.id },
      focus: s.id,
    }));
  const folderOf = (id: string) => sessions.find((s) => s.id === id)?.cwd ?? "";
  // Asked again, main shows the session there is.
  const pullSession = (info: SessionInfo | undefined): string | null => {
    if (!info) return null;
    if (!sessions.some((s) => s.id === info.id)) sessions.push(linked(info));
    pushSessions([...sessions]);
    pushWorkspaces(data.workspaces ?? ownRows());
    return info.id;
  };
  let openFeedback: ((shot: string, folder: string, repo: string) => void) | null = null;
  const bridge: MoonVaneBridge = {
    connect: (id) => {
      const { port1, port2 } = new MessageChannel();
      held.push([id, port1]);
      port1.onmessage = (e) => (window as unknown as { heard: unknown[] }).heard.push([id, JSON.parse(e.data)]);
      for (const msg of data.said?.[id ?? ""] ?? []) port1.postMessage(JSON.stringify(msg));
      window.postMessage({ type: "moonvane:session-port", port: port2 }, location.origin, [port2]);
    },
    sessions: (fn) => {
      pushSessions = fn;
      fn(sessions);
      return () => undefined;
    },
    start: async () => pullSession(data.starts) ?? refused(),
    saveTemplate: refused,
    toggleTheme: refused,
    controlWindow: refused,
    pathOf: () => "",
    filePath: () => "",
    stop: refused,
    restart: refused,
    conversationOf: async (id) =>
      (data.said?.[id] ?? []).flatMap((msg) => (msg as { messages?: UIMessage[] }).messages ?? []),
    unsentOf: async (id) => data.waited?.[id] ?? [],
    keepUnsent: async () => undefined,
    makeFolder: refused,
    rename: refused,
    archive: async (id) => {
      (window as unknown as { archived: string[] }).archived.push(id);
      return null;
    },
    markDone: refused,
    look: async (id) => void (window as unknown as { looked: (string | null)[] }).looked.push(id),
    tour: {
      marks: (fn) => {
        fn(data.tourMarks ?? null);
        return () => undefined;
      },
      ...{ tried: refused, closed: async () => undefined, forget: refused },
    },
    limits: (fn) => {
      fn(data.limits ?? { sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null });
      return () => undefined;
    },
    raiseForToday: async () => {
      (window as unknown as { raised: boolean }).raised = true;
    },
    decided: (fn) => {
      fn(data.decided ?? {});
      return () => undefined;
    },
    takeBack: async () => data.atWork ?? refused(),
    rules: {
      on: (id, fn) => {
        fn(data.rules?.[id] ?? { words: [], standing: [] });
        return () => undefined;
      },
      add: refused,
      remove: refused,
    },
    landing: {
      on: (id, fn) => {
        fn(data.landing?.[id] ?? []);
        return () => undefined;
      },
      move: refused,
      push: refused,
      commit: refused,
    },
    notes: {
      on: (id, fn) => {
        fn(data.notes?.[id] ?? [{ folder: folderOf(id), subjects: [], unread: [] }]);
        return () => undefined;
      },
      add: refused,
      edit: refused,
      remove: refused,
    },
    worksIn: async (id) => {
      const session = sessions.find((s) => s.id === id);
      return (session ? [session.cwd, ...(session.folders ?? [])] : []).map((folder, i) => ({
        ...{ folder, branch: null, remote: null },
        ...data.worksIn?.[i],
      }));
    },
    addFolder: refused,
    folderOf: async () => data.folder ?? { branch: null, uncommitted: 0, files: [], earlier: 0, last: null },
    folderAt: async () => data.folder ?? { branch: null, uncommitted: 0, files: [], earlier: 0, last: null },
    cloud: {
      on: (fn) => {
        fn(data.cloud ?? []);
        return () => undefined;
      },
      start: refused,
      show: refused,
      remove: refused,
      check: refused,
      findFolder: refused,
      get: refused,
      leave: refused,
      home: async () => (data.cloudHome ? { asks: data.cloudHome } : refused()),
      work: async (id) => data.cloudWork?.[id] ?? null,
      pull: refused,
      draftPull: async () => data.cloudPull ?? refused(),
      openPull: refused,
      diff: async () => diffs,
      lines: refused,
      image: refused,
    },
    workspaces: {
      on: (fn) => {
        // Without workspaces of its own, each session has a row, as a launch from an older file gives.
        fn(data.workspaces ?? ownRows());
        pushWorkspaces = fn;
        return () => undefined;
      },
      // Each move the window asks for, for a check to read; the rows stay as they are, or become `moved`.
      move: async (session, to) => {
        (window as unknown as { moves: unknown[] }).moves.push([session, to]);
        if (data.moved) pushWorkspaces(data.moved);
      },
      activate: async () => undefined,
      pin: refused,
      resize: refused,
      even: refused,
    },
    pickFolder: async () => null,
    recentFolders: async () =>
      past.map((s) => ({ path: s.cwd, name: s.cwd.split("/").at(-1) ?? s.cwd, lastUsed: s.lastModified, sessions: 1 })),
    onSetupChecks: (fn) => {
      fn([
        { ok: true, label: "Claude Code found, signed in", detail: null },
        { ok: true, label: "Session host ready", detail: null },
        { ok: false, label: "Alerts: Dock badge (unsigned build)", detail: "macOS shows no notifications." },
      ]);
      return () => undefined;
    },
    openAt: async () => "last",
    claudeDefaultMode: async () => null,
    claudeDefaultModel: async () => "Opus 5.5 · high",
    needsYou: {
      onQueue: (fn) => {
        onQueue.add(fn);
        pushQueue(waiting);
        return () => onQueue.delete(fn);
      },
      answer: async () => false,
      // As main's outbox holds an answer for the undo window it starts with.
      hold: async (sessionId, msg) => {
        const at = waiting.findIndex((e) => "sessionId" in e && e.sessionId === sessionId && e.card.id === msg.id);
        const item = waiting[at];
        if (!item || !("sessionId" in item)) return null;
        const leaves = setTimeout(() => {
          sending = sending.filter((s) => s.item !== item);
          pushQueue(waiting);
        }, 8000);
        sending = [...sending, { item, at, leaves }];
        pushQueue(waiting.filter((e) => e !== item));
        return 8000;
      },
      undo: async (cardId) => {
        const held = sending.find((s) => s.item.card.id === cardId);
        if (!held) return false;
        clearTimeout(held.leaves);
        sending = sending.filter((s) => s !== held);
        pushQueue(waiting.toSpliced(held.at, 0, held.item));
        return true;
      },
      onJump: (fn) => {
        (window as unknown as { jump: typeof fn }).jump = fn;
        return off;
      },
      onChime: off,
      open: async () => undefined,
      onEarlier: (fn) => {
        fn(data.earlier ?? []);
        return () => undefined;
      },
    },
    history: {
      list: async () => past,
      screens: async () => [],
      decisions: async () => JSON.parse(data.decisions ?? "[]"),
      search: async () => [],
      archived: async () => [],
      archive: async () => [],
      preview: async () =>
        data.preview ?? { first: "The export button does nothing on Safari. Can you look?", recent: [] },
      reopen: refused,
      continueFrom: refused,
      bringBack: async () => undefined,
      kept: async () => data.keptWorktrees ?? {},
      plans: async () => data.pastPlans ?? [],
    },
    review: {
      diff: async () => diffs,
      changed: async () => [],
      newer: async () => data.newer ?? 0,
      reviewed: async () => undefined,
      lines: async (_session, blob) => linesOf(diffs, blob),
      image: async (_session, blob) => data.images?.[blob] ?? refused(),
      revert: refused,
      open: refused,
    },
    handoff: {
      write: async () => data.handoff ?? refused(),
      save: refused,
      start: refused,
      read: refused,
      ask: async () => data.answer ?? refused(),
    },
    plan: {
      open: async () => data.openPlans ?? [],
      run: refused,
      runIn: refused,
      save: refused,
      ending: async () => ({ phaseEnd: "auto", git: true }),
      draft: async () => {
        if (data.planDraft === undefined) return refused();
        if (data.planDraft === null) return new Promise<never>(() => undefined);
        if (typeof data.planDraft === "string") throw new Error(data.planDraft);
        return data.planDraft;
      },
      change: async () => data.planChange ?? new Promise<never>(() => undefined),
      cancelDraft: async () => undefined,
      stop: refused,
      unqueued: refused,
      watch: (id, fn) => {
        fn(data.plans?.[id] ?? null);
        return () => undefined;
      },
      onPhaseDone: (id, fn) => {
        fn(data.phasesDone?.[id] ?? null);
        return () => undefined;
      },
      onPhaseNext: off,
    },
    spendByDay: async () => [],
    onDrawingEnded: () => () => undefined,
    onOpenTour: () => () => undefined,
    onHandoffAt: (fn) => {
      fn(60);
      return () => undefined;
    },
    onUsageWarning: (fn) => {
      fn(80);
      return () => undefined;
    },
    onWorkingSpinner: (fn) => {
      fn("orbit");
      return () => undefined;
    },
    onCodeLook: (fn) => {
      fn({ diffLayout: "unified", codeSize: 13, wrapLines: true, tabWidth: 8 });
      return () => undefined;
    },
    onVimKeys: (fn) => {
      // Written out: the page gets this function as source, without the imports of this file.
      fn({
        vimKeys: true,
        modeChip: true,
        leaveField: "esc",
        leaderPause: 400,
        hintLetters: "home-row",
        listWrap: false,
        hlPanes: "after-space",
        keys: { leader: "Space", hints: "f", command: ":" },
      });
      return () => undefined;
    },
    quit: {
      onChange: (fn) => {
        (window as unknown as { quits: typeof fn }).quits = fn;
        return () => undefined;
      },
      answer: refused,
    },
    errors: {
      onChange: (fn) => {
        fn(data.errors ?? []);
        return () => undefined;
      },
      dismiss: async () => undefined,
    },
    viewFailed: async () => "a1b2c3",
    settings: {
      onChange: (fn) => {
        if (data.settings) fn(data.settings);
        return () => undefined;
      },
      onOpen: off,
      set: refused,
      follow: refused,
      about: refused,
      zoom: refused,
      removeRule: refused,
      forgetFolder: refused,
      effort: refused,
      repos: async () => [],
      neverRead: refused,
      readAgain: refused,
      pickRepoCheckout: refused,
      clearRepoCheckout: refused,
      revealLogs: refused,
      copyDiagnostics: refused,
      openKeyMap: refused,
      resetKeyMap: refused,
      projects: async () => [],
      setProject: refused,
      claude: { account: refused, setToken: refused, clearToken: refused },
      phone: {
        onChange: off,
        look: refused,
        offer: refused,
        withdraw: refused,
        remove: refused,
        openTailscale: refused,
      },
      devOps: { account: refused, signIn: refused, signOut: refused, teams: refused },
    },
    sprint: {
      onTeam: (fn) => {
        fn(data.sprint?.team ?? null);
        return () => undefined;
      },
      known: async () => data.sprintOffline ?? null,
      sizes: async () => data.sprintSizes ?? {},
      read: async () => {
        if (data.sprintFails === null) return new Promise(() => undefined);
        if (data.sprintOffline) return { offline: "MoonVane can't reach Azure DevOps" };
        if (data.sprintNoAccess) return { noAccess: data.sprintNoAccess };
        if (data.sprintFails) throw new Error(data.sprintFails);
        return data.sprint ?? { team: null, sprints: [], sprint: null };
      },
      teams: refused,
      follow: refused,
      onLooks: (fn) => {
        fn(data.sprintLooks ?? {});
        pushLooks = fn;
        return () => undefined;
      },
      look: async (team, look) => pushLooks({ [team]: look }),
    },
    work: {
      onChange: (fn) => {
        fn(data.work ?? { state: "signed-out" });
        return () => undefined;
      },
      readNow: refused,
      standUp: async () => data.standUp ?? refused(),
      onKept: (fn) => {
        fn({});
        return () => undefined;
      },
      keep: refused,
    },
    builds: {
      onChange: (fn) => {
        fn(data.builds ?? { state: "signed-out" });
        return () => undefined;
      },
    },
    outbox: {
      onChange: (fn) => {
        fn(data.unsent ?? []);
        return () => undefined;
      },
      drop: async () => undefined,
      send: async () => undefined,
    },
    discussions: {
      onChange: (fn) => {
        fn(data.discussions ?? { state: "signed-out" });
        pushDiscussions = fn;
        return () => undefined;
      },
      readNow: refused,
      setAside: async ({ id, aside }) => {
        const all = data.discussions;
        if (all?.state !== "synced") return refused();
        const mention = aside ? "aside" : "new";
        pushDiscussions({ ...all, items: all.items.map((d) => (d.id === id ? { ...d, mention } : d)) });
        pushQueue(waiting.filter((e) => !(aside && "mention" in e && e.mention.id === id)));
      },
    },
    items: {
      known: async ({ id }) => {
        const [item, check] = [data.items?.[id], data.checks?.[id]];
        return item && check ? { at: check.at, item, check } : null;
      },
      read: async ({ id }) => {
        if (data.itemsFail) throw new Error(data.itemsFail);
        return data.unsent ? refused() : (data.items?.[id] ?? refused());
      },
      check: refused,
      history: async ({ id }) => data.histories?.[id] ?? refused(),
      split: async () => data.split ?? refused(),
      teammates: async () => data.teammates ?? refused(),
      people: async () => data.teammates ?? [],
      linkables: async (_, { sign, query }) =>
        (data.linkables ?? []).filter((one) => {
          if (one.sign !== sign) return false;
          return /^\d+$/.test(query) ? one.id === Number(query) : one.title.toLowerCase().includes(query.toLowerCase());
        }),
      createTasks: async () => data.tasksMade ?? refused(),
      draft: async ({ id }) => data.drafts?.[id] ?? refused(),
      sumUp: async ({ id }, upTo) => {
        const text = data.summaries?.[id];
        return text ? { upTo, text } : null;
      },
      organizations: async () => ["shop"],
      picture: refused,
      start: async () => ({ folder: data.starts?.cwd ?? null, discussions: true }),
      comment: refused,
      states: async () => data.states ?? refused(),
      sprints: async () => data.sprints ?? [],
      move: async () => data.itemMoved ?? refused(),
      // Someone else wrote in it meanwhile.
      edit: async ({ id }) => {
        const theirs = data.edited;
        const had = data.items?.[id];
        if (!theirs || !had || !data.items) return refused();
        data.items[id] = { ...had, rev: had.rev + 1, description: theirs };
        return { state: "changed", now: theirs.text };
      },
      link: refused,
    },
    follows: {
      onChange: (fn) => {
        fn(data.follows ?? []);
        return () => undefined;
      },
      answer: refused,
    },
    search: {
      // By words in the title, as Azure DevOps would, and everything open without any.
      find: async ({ words }) => {
        const { found } = data;
        if (!found || words === "") return found ?? null;
        const items = found.items.filter((i) => i.title.toLowerCase().includes(words.toLowerCase()));
        return { ...found, items, total: items.length, old: null, rest: [] };
      },
      more: refused,
    },
    pulls: {
      onChange: (fn) => {
        fn(inbox);
        return () => undefined;
      },
      syncNow: async () => undefined,
      diff: async () => data.pullDiffs ?? refused(),
      lines: async (blob) => data.pullLines ?? linesOf(data.pullDiffs, blob),
      image: async (blob) => data.images?.[blob] ?? refused(),
      threads: async () => data.threads ?? [],
      avatar: refused,
      iterations: async () => data.iterations ?? [],
      definitions: async (_pull, name) => data.definitions?.[name] ?? refused(),
      pushRead: async () => data.pushRead ?? refused(),
      post: refused,
      viewed: async () => [],
      markViewed: async () => undefined,
      own: async () => pullSession(data.own),
      review: async () => pullSession(data.review),
      reply: refused,
      fixState: async () => null,
      posted: async () => [],
      postedPutAway: async () => undefined,
      push: refused,
      target: refused,
      bringIn: refused,
      merge: refused,
      askReReview: refused,
      suggest: async () => data.suggestions ?? [],
      onComments: (fn) => {
        fn(data.comments ?? []);
        return () => undefined;
      },
      seen: async () => undefined,
      read: async () => undefined,
      readAgain: async () => undefined,
      openFile: refused,
      onRepoCheckouts: (fn) => {
        fn({});
        return () => undefined;
      },
      sessionTarget: async () => null,
      openSessionPull: refused,
    },
    feedback: {
      onOpen: (fn) => {
        openFeedback = fn;
        return () => {
          openFeedback = null;
        };
      },
      send: refused,
      ask: () => {
        if (data.feedbackShot)
          openFeedback?.(data.feedbackShot, "~/.config/moonvane/feedback", "snuffish-labs/moonvane");
      },
    },
  };
  Object.assign(globalThis, { moonvane: bridge });
}
