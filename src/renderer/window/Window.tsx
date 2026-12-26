import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import {
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import type { WindowControlAction } from "../../shared/ipc.js";
import type { VimSettings, Zoom } from "../../shared/settings.js";
import type { Checked } from "../../shared/test-runs.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { Ahead, Clash, Since, WorkLeft } from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { boundKeys, type Chips, isKey, isMenuKey, useKeys } from "../bound-keys.js";
import { OPEN_SUBAGENTS } from "../chat/open-subagents.js";
import { ranked } from "../fuzzy.js";
import { modKey, pressed, typing, windowKey } from "../keys.js";
import { lazyView } from "../lazy-view.js";
import { TOGGLE_ZEN } from "../pulls/count.js";
import { CursorPlace } from "../review/CursorPlace.js";
import { partOfSettings } from "../settings/place.js";
import { dispatchSurfaceCommand } from "../surface/surface-commands.js";
import { CommandLine, type LineCommand, useCommandLine } from "./command-line.js";
import type { SessionDrag } from "./drag.js";
import { focusMessageBox, focusPane, keepFocus, normalKey, useKeyMode, useViewFocus } from "./focus.js";
import { HintLayer, useHints } from "./hints.js";
import { useLeader } from "./leader.js";
import { MoreMenu } from "./MoreMenu.js";
import { uncoverChat } from "./maximize.js";
import { MessagesList, type StatusMessage, useMessagesList } from "./messages.js";
import { type PaneIntent, paneKeys, placeKey } from "./pane-keys.js";
import { useRailWords } from "./rail-words.js";
import {
  backFrom,
  type Go,
  isCover,
  overOf,
  type Route,
  rowOf,
  type SessionAt,
  sessionOf,
  type View,
} from "./route.js";
import type { RowActions } from "./row-menu.js";
import type { RowOrder } from "./row-order.js";
import { SortMenu } from "./SortMenu.js";
import { stageOf, waitsAloud } from "./sessions.js";
import { useSidebar } from "./sidebar.js";
import { WorkspaceRow } from "./WorkspaceRow.js";

const LeaderPanel = lazyView(async () => (await import("./LeaderPanel.js")).LeaderPanel);

/** One row of the sidebar's SESSIONS list. */
export interface SessionEntry {
  id: string;
  name: string;
  ring: RingState;
  status: string;
  /** How long its status has read so; absent where the status says all there is, as a coordinator's on its sessions. */
  age?: string;
  path: string;
  /** Its whole folder, on hover, where `path` names a repository and branch in its place. */
  folder?: string;
  /** The folder the breadcrumb names in place of the path: where the coordinator that started it works. */
  project?: string;
  /** When a turn in it last started or ended, which Recent activity sorts by. */
  activeAt?: number;
  /** Whether Claude asked you something in its chat, which its status doesn't say. */
  asks?: boolean;
  /** What its folder holds that isn't committed or pushed; null when that couldn't be read, absent for nothing. */
  workLeft?: WorkLeft;
  /** What changed in its folder since you looked at it, and when that count began; absent for nothing. */
  since?: Since & { at: number };
  /** The sessions its work would conflict with if merged now; absent for none. */
  clashes?: readonly Clash[];
  /** How its work was checked, on a row that says Done. */
  checked?: Checked;
  /** Marked done, so its menu offers Mark not done. */
  done?: boolean;
  /** Its process isn't running, so its menu's Back to CLI is off. */
  stopped?: boolean;
  /** Its view shows the starting state, so its menu's Hand off is off. */
  starting?: boolean;
  /** Claude can't change files in it, so its menu's Run as phases is off. */
  readOnly?: boolean;
  /** A coordinator (decision 0071): it changes no file, so it has no Review tab and is neither handed off nor run as phases. */
  coordinator?: boolean;
  /** It waits to start (plan CO10): with no folder yet it has no Review tab, and can't be marked done or run as phases. */
  queued?: boolean;
  /** The work item it was started from. */
  item?: WorkItemKey;
  /** A review session (RS2): its row starts with the pull request's icon, and it isn't renamed or handed off. */
  pull?: boolean;
  /** The session of your own pull request, whose state can need a second line. */
  own?: true;
  /** A cloud session (decision 1546): claude.ai runs it, so it is in no pane and has only its row to remove. */
  cloud?: true;
  /** A cloud session with work to bring home: it pushed, and that wasn't merged. */
  bringsHome?: true;
  /** What a cloud session that is done pushed, for a line under its status. */
  pushed?: Ahead;
  /** When a cloud session was brought home, for a line under that. */
  home?: string;
  /** On a plan's row (plan HO3a): its earlier phases' sessions, which have no row of their own. */
  earlierPhases?: readonly SessionEntry[];
}

/** One pane of a workspace, for the row's pane map: its place as shares of the whole, its tabs and the one shown. */
export interface PaneEntry {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tabs: readonly SessionEntry[];
  active: SessionEntry;
}

/** A divider between a split's two sides: the split, its share, and the space both sides take as shares of the whole. */
export interface DividerEntry {
  split: string;
  dir: "row" | "col";
  ratio: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * One row of the sidebar's WORKSPACES (decision 0026): its sessions pane by pane, its panes and dividers, and the
 * session it opens.
 */
export interface WorkspaceEntry {
  id: string;
  sessions: readonly SessionEntry[];
  panes: readonly PaneEntry[];
  dividers: readonly DividerEntry[];
  focus: SessionEntry;
  /** Its place among the pinned ones, lowest first; absent while it isn't pinned. */
  pinned?: number;
  /** The row of the cloud session it goes on from, which it stands right under, and what it is called there. */
  under?: { row: string; name: string };
}

interface WindowProps {
  /** macOS: the title bar leaves room for the traffic lights, and ⌘ is the shortcut key (Ctrl elsewhere). */
  mac: boolean;
  /** In the order shown, which ⌘1–9 go by. */
  rows: readonly WorkspaceEntry[];
  /** How the rows are sorted, and what holds them still. */
  order: Omit<RowOrder, "rows" | "onPin">;
  /** "4 moved since 09:53", beside the list's heading; absent while no row counts changes. */
  moved?: string | null;
  /** How many cards wait in Needs you. */
  waiting: number;
  /** How many pull requests want something from you. */
  pulls: number;
  /** Your open work items in Azure DevOps, counted in the sidebar, and the status bar's words on them. */
  work: number;
  workStatus: string;
  /** The status bar's words on home for a work item (board start): "from" and its number. */
  homeStatus?: string | null;
  /** The breadcrumb's words while a work item is open in DevOps (board item): its number and title. */
  workCrumb: string | null;
  /** The status bar's words while Pull requests shows, once the inbox has synced, or while a review session does. */
  pullsStatus: string | null;
  /** The breadcrumb's words while a teammate's pull request is open in Pull requests (board V-PR): "!1482 Title". */
  pullsCrumb: string | null;
  /** Whether the open pull request's review is in zen mode, which hides the sidebar; null while none is open. */
  zen: boolean | null;
  /** Where the window is, which its sidebar and title bar mark, and what takes it to another view. */
  route: Route;
  /** What Settings and the Tour go back to; the same as `route` in every other view. */
  behind: Route;
  go: Go;
  /** Shows a session: a click on its row, ⌘1–9 or its name on the command line. */
  onPick: (session: string) => void;
  /** ⌘J: the next card that waits. */
  onNext: () => void;
  /** ⌘N and ⇧⌘N: home, where a session starts. */
  onNew: () => void;
  /** A folder dropped on the sidebar's "No sessions yet": home opens on it. */
  onDropFolder: (folder: File) => void;
  /** `?`: the shortcuts sheet. */
  onShortcuts: () => void;
  /** ⌘K: the palette. */
  onPalette: () => void;
  /** The title bar's light or dark switch. */
  onTheme: () => void;
  /** Zooms every window, as ⌘+ and ⌘− do (:zoom-in, :zoom-out, :zoom-reset). */
  onZoom: (zoom: Zoom) => void;
  /** The title bar's traffic-light controls off macOS (close, minimise, maximise). */
  onWindowControl?: (action: WindowControlAction) => void;
  /** ⌘, and Space ,: Settings. */
  onSettings: () => void;
  /** The sidebar's Tour and :tour. F1 is the application menu's. */
  onTour: () => void;
  /** The feature the Tour shows, by its name; empty until its list has loaded. */
  tourCrumb: string;
  /** Settings › Vim: whether the Vim-style keys act, the mode chip shows, the hints' letters, lists that wrap. */
  vim: VimSettings;
  /** Space f: Send feedback, as ⇧⌘F does. */
  onFeedback: () => void;
  /** ⌘R: rename the selected session. */
  onRename: () => void;
  /** ⌘D: mark the selected session done, or not done. */
  onMarkDone: () => void;
  /** ⌘⌫: archive the selected session. */
  onArchive: () => void;
  /** ⇧⌘H: the handoff sheet for the selected session. */
  onHandOff: () => void;
  /** A pane key: Space w and a key, or v, s or t on a sidebar row (plan M8 WS5). */
  onPanes: (intent: PaneIntent) => void;
  /** Opens the draft pull request sheet when the shown session has a pushed Azure DevOps branch with no PR yet. */
  onOpenPull?: (() => void) | undefined;
  /** Said at the status bar's left end in place of what the shown session is doing, such as an error. */
  notice: string | null;
  /** Says something of the window's own at the status bar, as `notice`. */
  onNotice: (text: string) => void;
  /** What the status bar said before, newest first: a click on it, Space e or :messages lists them. */
  messages: readonly StatusMessage[];
  /** The usage meters, at the sidebar's foot. */
  meters: ReactNode;
  /** Home's setup checks, above the meters; null on every other view. */
  setup: ReactNode;
  /** A banner across the window under the title bar, such as the plan's limit; usually nothing. */
  banner: ReactNode;
  /** The shown session's menu (model · effort · ctx), at the status bar's right end; nothing outside a session. */
  sessionMenu?: ReactNode;
  /** A session being dragged (WS4): from a row or a slide-out, onto a row or "Drop here for its own row". */
  drag: SessionDrag;
  /** What a session row's right-click menu does to the row's session, shown or not. */
  rowActions: RowActions;
  /** The selected session's view. */
  children: ReactNode;
}

/** Whether a key went to a sheet or popover, or any dialog is open over the window. */
const inDialog = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[role="dialog"]') !== null;
const underDialog = (target: EventTarget | null) => inDialog(target) || sheetOpen();
const skipsBackspace = (e: KeyboardEvent) => e.repeat || typing(e.target);
// The palette's key still opens it once focus has left an open sheet; other shortcuts wait for it to close.
const skipsKey = (e: KeyboardEvent, key: string | null, mac: boolean) =>
  inDialog(e.target) || (sheetOpen() && !isKey(e, "window.palette", mac)) || (key === "backspace" && skipsBackspace(e));
const onMainTab = (main: HTMLElement | null) => {
  const active = document.activeElement;
  return active instanceof Element && main?.contains(active) === true && active.closest('[role="tab"]') !== null;
};
/** Keeps focus on the tablist when switching Coordinator tabs by click or arrow keys. */
function useRouteFocus(main: RefObject<HTMLElement | null>, viewKey: string, tabKey: string): void {
  const at = useRef({ viewKey, tabKey, n: 0 });
  if (at.current.viewKey !== viewKey) {
    at.current = { viewKey, tabKey, n: at.current.n + 1 };
  } else if (at.current.tabKey !== tabKey) {
    at.current = { viewKey, tabKey, n: onMainTab(main.current) ? at.current.n : at.current.n + 1 };
  }
  useViewFocus(main, String(at.current.n));
}

type Over = SessionAt["over"];

/** The shown session, null while another view shows, and what stands over its chat. */
type OnShown = { session: string | null; over: Over; onOver: (over: Over) => void };

type KeyProps = OnShown &
  Pick<
    WindowProps,
    | "rows"
    | "go"
    | "onPick"
    | "onNext"
    | "onNew"
    | "onPalette"
    | "onRename"
    | "onMarkDone"
    | "onArchive"
    | "onHandOff"
    | "onSettings"
    | "onTour"
    | "onFeedback"
    | "onShortcuts"
  > & {
    /** The selected session reviews a pull request (RS2), so only Mark done and Archive act on it. */
    pull: boolean;
    /** The selected session is a coordinator or queued, so Review and Hand off don't act on it. */
    coordinator: boolean;
    /** The selected session waits to start, so Mark done doesn't act on it. */
    queued: boolean;
    /** Removes the shown cloud session row on ⌘⌫; null outside a cloud view. */
    onRemoveCloud: (() => void) | null;
    /** ⇧⌘B: the sidebar's rail, or its full width. */
    onSidebar: () => void;
  };

const blockedSessionKey = (key: string, p: KeyProps) =>
  (p.pull && key !== "d" && key !== "backspace") ||
  (p.coordinator && (key === "⇧r" || key === "⇧h")) ||
  (p.queued && key === "d");

/** The keys that act on the selected session: ⇧⌘R the Review tab, ⌘R Rename, ⌘D Mark done, ⌘⌫ Archive, ⇧⌘H Hand off. */
function sessionKey(key: string, p: KeyProps): (() => void) | undefined {
  if (p.session === null) return key === "backspace" && p.onRemoveCloud ? p.onRemoveCloud : undefined;
  if (blockedSessionKey(key, p)) return undefined;
  // There it asks for re-review.
  if (key === "⇧r") return p.over === "pull" ? undefined : () => p.onOver(p.over ? null : "review");
  if (key === "r") return p.onRename;
  if (key === "d") return p.onMarkDone;
  if (key === "backspace") return p.onArchive;
  if (key === "⇧h") return p.onHandOff;
  return undefined;
}

/** What each of the window's own shortcuts does. */
const WINDOW_ACTS = {
  "window.palette": (p) => p.onPalette(),
  "window.needsYou": (p) => p.go({ view: "needs-you" }),
  "window.nextCard": (p) => p.onNext(),
  "window.newSession": (p) => p.onNew(),
  "window.home": (p) => p.onNew(),
  "window.pulls": (p) => p.go({ view: "pulls" }),
  "window.devops": (p) => p.go({ view: "devops" }),
  "window.history": (p) => p.go({ view: "history" }),
  "window.sidebar": (p) => p.onSidebar(),
  "window.settings": (p) => p.onSettings(),
  "window.tour": (p) => p.onTour(),
  "window.feedback": (p) => p.onFeedback(),
  "window.shortcuts": (p) => p.onShortcuts(),
} satisfies Partial<Record<ShortcutId, (p: KeyProps) => void>>;
type WindowKey = keyof typeof WINDOW_ACTS;
const WINDOW_KEYS = Object.keys(WINDOW_ACTS) as WindowKey[];

/** The application menu has these too. */
const IN_MENU: readonly WindowKey[] = ["window.settings", "window.tour", "window.feedback"];

const windowShortcut = (e: KeyboardEvent, mac: boolean): WindowKey | undefined =>
  WINDOW_KEYS.find((id) => (IN_MENU.includes(id) ? isMenuKey(e, id, mac) : isKey(e, id, mac)));

/** What ⌘1–9 does, by its digit: shows that row of the sidebar. */
function workspaceAct(digit: string | null, p: KeyProps): (() => void) | undefined {
  const row = digit && /^[1-9]$/.test(digit) ? p.rows[Number(digit) - 1] : undefined;
  return row && (() => p.onPick(row.focus.id));
}

/** What a press does in the window; `key` is what `windowKey` makes of it. */
function keyAction(e: KeyboardEvent, key: string | null, mac: boolean, p: KeyProps): (() => void) | undefined {
  const id = windowShortcut(e, mac);
  if (id) return () => WINDOW_ACTS[id](p);
  return workspaceAct(key, p) ?? (key === null ? undefined : sessionKey(key, p));
}

type LeaderProps = KeyProps &
  Pick<WindowProps, "mac" | "onTheme" | "onZoom" | "onPanes" | "zen"> & {
    onCommandLine: () => void;
    onMessages: () => void;
  };

/** What each key after Space does (board *Space leader*); nothing for one that has nothing to act on. */
const SPACE_ACTS = {
  "space.needsYou": WINDOW_ACTS["window.needsYou"],
  "space.nextCard": WINDOW_ACTS["window.nextCard"],
  "space.pulls": WINDOW_ACTS["window.pulls"],
  "space.devops": WINDOW_ACTS["window.devops"],
  "space.history": WINDOW_ACTS["window.history"],
  "space.home": WINDOW_ACTS["window.home"],
  "space.newSession": WINDOW_ACTS["window.newSession"],
  "space.review": (p) => sessionKey("⇧r", p)?.(),
  "space.subagents": (p) => {
    if (p.session !== null && !p.pull && !p.coordinator) window.dispatchEvent(new Event(OPEN_SUBAGENTS));
  },
  "space.message": (_, main) => {
    uncoverChat();
    focusMessageBox(main);
  },
  "space.paneLeft": (_, main) => focusPane(main, -1),
  "space.paneRight": (_, main) => focusPane(main, 1),
  "space.zen": (p) => {
    if (p.zen !== null) window.dispatchEvent(new Event(TOGGLE_ZEN));
  },
  "space.sidebar": WINDOW_ACTS["window.sidebar"],
  "space.theme": (p) => p.onTheme(),
  "space.settings": WINDOW_ACTS["window.settings"],
  "space.command": (p) => p.onCommandLine(),
  "space.earlier": (p) => p.onMessages(),
  "space.feedback": WINDOW_ACTS["window.feedback"],
  "space.shortcuts": WINDOW_ACTS["window.shortcuts"],
} satisfies Partial<Record<ShortcutId, (p: LeaderProps, main: HTMLElement) => void>>;
const SPACE_KEYS = Object.keys(SPACE_ACTS) as (keyof typeof SPACE_ACTS)[];

/** The shortcut that a key after Space is, also with ⇧ or ⌘ still down when no other key after Space is that. */
const spaceShortcut = (e: KeyboardEvent, mac: boolean) =>
  SPACE_KEYS.find((id) => isKey(e, id, mac)) ?? SPACE_KEYS.find((id) => boundKeys()[id] === e.key.toUpperCase());

/** What the first key after Space does; true for w, which leads on to the pane keys of `shown`. */
function firstAfterLeader(e: KeyboardEvent, p: LeaderProps, shown: string | null, main: HTMLElement | null): boolean {
  const id = spaceShortcut(e, p.mac);
  if (id && main) SPACE_ACTS[id](p, main);
  else workspaceAct(e.key, p)?.();
  return !id && pressed(e, "w") && shown !== null;
}

/**
 * A key typed after Space and the keys `typed` since: Space w and Space w m lead on to the pane keys (true), for
 * `shown`, the session they act on; any other key acts, if it is one, and closes the panel. Shift picks H over h after
 * Space w.
 */
function afterLeader(
  typed: string,
  key: string,
  p: LeaderProps,
  shown: string,
  onPanes: (intent: PaneIntent) => void,
): boolean {
  const keys = typed.slice(1) + key;
  if (keys === "m") return true;
  const intent = paneKeys(keys, p.rows, shown);
  if (intent) onPanes(intent);
  return false;
}

/**
 * The sessions with a place in a row; `all`, with plans' earlier phases, which have no row of their own; and the one
 * shown: a review session (`pull`), or an `ordinary` one, with a message box and a folder to start in, and a Review tab
 * unless it is a `coordinator` or queued.
 */
function sessionsIn(rows: readonly WorkspaceEntry[], route: Route) {
  const sessions = rows.flatMap((r) => r.sessions);
  const all = sessions.flatMap((s) => [s, ...(s.earlierPhases ?? [])]);
  const shown = all.find((s) => s.id === rowOf(route));
  const pull = shown?.pull === true;
  const coordinator = shown?.coordinator === true || shown?.queued === true;
  const queued = shown?.queued === true;
  const ordinary = sessionOf(route) !== null && !pull;
  const messageReady = route.view === "home" || (ordinary && !queued);
  return {
    sessions,
    all,
    shown,
    pull,
    coordinator,
    queued,
    ordinary,
    reviewable: ordinary && !coordinator,
    messageReady,
  };
}

/** The views in the sidebar's place, by name. */
const COVERS = { settings: "Settings", tour: "Tour" };

/** What has the sidebar's place, as a sentence names it; false while it is the sidebar's own. */
const inItsPlace = (view: View) => (view === "tour" ? "the Tour" : view === "settings" && "Settings");

/** The part of Settings or the Tour that shows, for the title bar. */
const partShown = ({ route, tourCrumb }: WindowProps) =>
  route.view === "tour" ? tourCrumb : partOfSettings(route.settings);

/** What Esc in Settings and the Tour goes back to: the session by its name, or the view. */
function nameOfBack(p: WindowProps, all: readonly SessionEntry[]): string {
  const { behind } = p;
  const { view } = backFrom(p.route);
  if (isCover(view)) return COVERS[view];
  const session = all.find((s) => s.id === rowOf(behind));
  return session?.name ?? ownView(behind.view, p.pullsCrumb, p.workCrumb) ?? "New session";
}

/** The status bar's words for a view that says its own: Settings, the Tour, the item home starts from, your work, the inbox, or the open review. */
const viewWordsOf = (p: WindowProps, shown: SessionEntry | undefined, all: readonly SessionEntry[]) => {
  const { view } = p.route;
  if (isCover(view)) return `Esc goes back to ${nameOfBack(p, all)}`;
  if (view === "home") return p.homeStatus ?? null;
  if (view === "devops") return p.workStatus;
  return view === "pulls" || shown?.pull || overOf(p.route) === "pull" ? p.pullsStatus : null;
};

/** What the command line runs (board *Command line*): the palette's commands, by name, and `session <name>`. */
export function lineCommands(p: LeaderProps, chips: Chips): LineCommand[] {
  const { session: sessionId, over, mac } = p;
  const sessions = p.rows.flatMap((r) => r.sessions);
  const done = (act: () => void) => (): undefined => void act();
  const session = (name: string): string | undefined => {
    // The completion puts a whole name on the line, so a session of exactly that name wins over the best match.
    const found =
      sessions.find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? ranked(sessions, name, (s) => s.name)[0];
    if (name && found) return void p.onPick(found.id);
    return name ? `No session named "${name}"` : "Name a session, as :session and part of its name";
  };
  const hist = {
    detail: "History, by title and transcript",
    keys: chips("window.history"),
    run: done(() => p.go({ view: "history" })),
  };
  const cmd = (name: string, detail: string, run: () => void, keys?: string): LineCommand => ({
    name,
    detail,
    ...(keys ? { keys } : {}),
    run: done(run),
  });
  const maximizeCmds: LineCommand[] =
    sessionId === null
      ? []
      : [
          cmd("maximize-pane", "Maximize or restore the pane", () => p.onPanes({ maximize: "pane" })),
          cmd("maximize-beside", "Maximize or restore the stage or the plan", () => p.onPanes({ maximize: "beside" })),
        ];
  const surfaceCmds: LineCommand[] =
    sessionId === null || p.pull || p.coordinator
      ? []
      : [
          cmd(
            "review",
            "Show the Review tab or the session",
            () => p.onOver(over === "review" ? null : "review"),
            chips("session.review"),
          ),
          cmd("stage", "Show or hide the surface stage", () =>
            dispatchSurfaceCommand({ kind: "toggle-stage" }, sessionId),
          ),
          cmd("surface-next", "Switch to the next open surface", () =>
            dispatchSurfaceCommand({ kind: "next-surface" }, sessionId),
          ),
          cmd("surface-pin", "Pin the active surface", () => dispatchSurfaceCommand({ kind: "pin" }, sessionId)),
          cmd("surface-unpin", "Unpin the pinned surface", () => dispatchSurfaceCommand({ kind: "unpin" }, sessionId)),
          cmd("surface-comment", "Toggle comment mode on the active surface", () =>
            dispatchSurfaceCommand({ kind: "toggle-comment" }, sessionId),
          ),
          cmd("surface-diff", "Switch between Previous, Current and Diff surface views", () =>
            dispatchSurfaceCommand({ kind: "cycle-rev-view" }, sessionId),
          ),
          cmd(
            "surface-accept",
            "Accept the recommended surface option",
            () => dispatchSurfaceCommand({ kind: "accept-recommended" }, sessionId),
            chips("question.recommended"),
          ),
          cmd("surface-copy", "Copy the current surface reply DSL", () =>
            dispatchSurfaceCommand({ kind: "copy-reply" }, sessionId),
          ),
        ];
  return [
    { name: "session", detail: sessions.map((s) => s.name).join(", "), keys: modKey(mac, "1–9"), run: session },
    { name: "settings", detail: "Open Settings", keys: chips("window.settings"), run: done(p.onSettings) },
    { name: "tour", detail: "Every feature, and where to find it", keys: chips("window.tour"), run: done(p.onTour) },
    { name: "search", ...hist },
    { name: "history", ...hist },
    {
      name: "send-feedback",
      detail: "Mark the window and file an issue",
      keys: chips("window.feedback"),
      run: done(p.onFeedback),
    },
    { name: "theme", detail: "Light or dark", run: done(p.onTheme) },
    { name: "zoom-in", detail: "Zoom in", keys: modKey(mac, "+"), run: done(() => p.onZoom("in")) },
    { name: "zoom-out", detail: "Zoom out", keys: modKey(mac, "−"), run: done(() => p.onZoom("out")) },
    { name: "zoom-reset", detail: "Zoom to actual size", run: done(() => p.onZoom("reset")) },
    {
      name: "sidebar",
      detail: "Fold the sidebar to a rail, or unfold it",
      keys: chips("window.sidebar"),
      run: done(p.onSidebar),
    },
    { name: "messages", detail: "What the status bar said before", run: done(p.onMessages) },
    {
      name: "needs-you",
      detail: "Show Needs you",
      keys: chips("window.needsYou"),
      run: done(() => p.go({ view: "needs-you" })),
    },
    { name: "next", detail: "Go to the next card that waits", keys: chips("window.nextCard"), run: done(p.onNext) },
    { name: "new", detail: "Start a session", keys: chips("window.newSession"), run: done(p.onNew) },
    {
      name: "pulls",
      detail: "Show Pull requests",
      keys: chips("window.pulls"),
      run: done(() => p.go({ view: "pulls" })),
    },
    { name: "devops", detail: "Show DevOps", keys: chips("window.devops"), run: done(() => p.go({ view: "devops" })) },
    { name: "home", detail: "Show home", keys: chips("window.home"), run: done(p.onNew) },
    ...maximizeCmds,
    ...surfaceCmds,
    { name: "shortcuts", detail: "Show keyboard shortcuts", keys: chips("window.shortcuts"), run: done(p.onShortcuts) },
  ];
}

/** The status bar's mode chip, unless Settings › Vim turns it or the Vim keys off. */
function ModeChip({ chip, vim }: { chip: string; vim: VimSettings }) {
  if (!vim.vimKeys || !vim.modeChip) return null;
  return (
    <span
      className="kd-mode"
      data-mode={chip}
      title="Keyboard mode: INSERT while you type, NORMAL where keys act, VISUAL while code is selected, SPACE while the leader waits for a key, HINTS while labels show, COMMAND on the command line"
    >
      {chip.toUpperCase()}
    </span>
  );
}

/**
 * The status bar after the mode chip: the shown session's ring and words, or a notice, then the session menu. A click
 * on the words opens or closes the earlier messages.
 */
function StatusWords(p: {
  shown: SessionEntry | undefined;
  count: number;
  /** The inbox's or the open review's words, said instead while Pull requests or a review session shows. */
  pulls: string | null;
  notice: string | null;
  sessionMenu: ReactNode;
  /** The pane keys' chips, between the words and the session menu, while a workspace's panes show. */
  hint: ReactNode;
  messages: readonly StatusMessage[];
  listing: boolean;
  onMessages: () => void;
}) {
  return (
    <>
      {p.listing && <MessagesList messages={p.messages} />}
      {p.notice === null && p.shown && <StatusRing state={p.shown.ring} size={12} />}
      <button type="button" className="kd-window-status" title="Earlier messages" onClick={p.onMessages}>
        {p.notice ?? p.pulls ?? statusWords(p.shown, p.count)}
      </button>
      {p.hint}
      {p.sessionMenu}
      <CursorPlace />
    </>
  );
}

/**
 * The pane keys at the status bar (board *Workspace · A*): Space w, and v, s and t in the sidebar, while `shown`'s
 * workspace shows its panes and the Vim keys are on.
 */
function PaneHint(props: { mac: boolean; vim: VimSettings; rows: readonly WorkspaceEntry[]; shown: string | null }) {
  const { mac, vim, rows, shown } = props;
  const chips = useKeys(mac);
  if (!vim.vimKeys || !stageOf(rows, shown)) return null;
  return (
    <span className="kd-window-hint">
      <Kbd keys={chips("leader")} />
      <Kbd keys="W" />
      <span>pane keys</span>
      <span className="kd-window-hint-list">In the list:</span>
      <Kbd keys="V" />
      <Kbd keys="S" />
      <Kbd keys="T" />
      <span>place beside, below, as a tab</span>
    </span>
  );
}

/**
 * The status bar's words: what the shown session is doing (`Waiting on you · Question · 11m`), else how many run. One
 * that `Asked you` says itself that it waits for you.
 */
function statusWords(shown: SessionEntry | undefined, count: number): string {
  if (!shown) return count === 0 ? "No sessions running" : count === 1 ? "1 session" : `${count} sessions`;
  if (shown.age === undefined) return shown.status;
  return [waitsAloud(shown) ? "Waiting on you" : null, shown.status, shown.age].filter(Boolean).join(" · ");
}

/** While a session is dragged (WS4), under the rows: a drop here gives it a row of its own. */
function OwnRow({ drag }: { drag: SessionDrag }) {
  if (!drag.session) return null;
  return (
    <div
      className="kd-sidebar-own"
      data-over={drag.over === "own" || undefined}
      {...drag.target(
        () => "own",
        () => "own",
      )}
    >
      Drop here for its own row
    </div>
  );
}

/** While a session is dragged (WS4), the title bar says where it can go. */
function DragHint({ drag }: { drag: SessionDrag }) {
  if (!drag.session) return null;
  return <span className="kd-titlebar-drag">Drop on a pane's edge to split it, or in its middle to add a tab</span>;
}

/** Mac-style traffic lights drawn inside the title bar off macOS, where the OS frame is hidden. */
function TrafficLights({
  mac,
  onControl,
}: {
  mac: boolean;
  onControl?: ((action: WindowControlAction) => void) | undefined;
}) {
  const [focused, setFocused] = useState(() => (typeof document === "undefined" ? true : document.hasFocus()));
  useEffect(() => {
    if (mac) return;
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [mac]);
  if (mac) return null;
  return (
    <fieldset
      className="kd-traffic"
      aria-label="Window controls"
      data-no-hints=""
      data-unfocused={!focused || undefined}
    >
      <button
        type="button"
        className="kd-traffic-btn kd-traffic-close"
        aria-label="Close window"
        onClick={() => onControl?.("close")}
      >
        <svg className="kd-traffic-glyph" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M3 3l4 4M7 3 3 7" fill="none" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        className="kd-traffic-btn kd-traffic-minimize"
        aria-label="Minimize window"
        onClick={() => onControl?.("minimize")}
      >
        <svg className="kd-traffic-glyph" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 5h5" fill="none" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        className="kd-traffic-btn kd-traffic-maximize"
        aria-label="Maximize window"
        onClick={() => onControl?.("maximize")}
      >
        <svg className="kd-traffic-glyph" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 4.2v3.3h3.3zM7.5 5.8V2.5H4.2z" fill="currentColor" />
        </svg>
      </button>
    </fieldset>
  );
}

/** The sidebar's SESSIONS while there are none (board First): where a dropped folder starts one. */
function NoSessions({ onDropFolder }: { onDropFolder: (folder: File) => void }) {
  const [over, setOver] = useState(false);
  const hover = (e: DragEvent) => {
    e.preventDefault();
    setOver(true);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const folder = e.dataTransfer.files[0];
    if (folder) onDropFolder(folder);
  };
  return (
    <section
      className="kd-sidebar-empty"
      aria-label="No sessions yet"
      data-over={over || undefined}
      onDragOver={hover}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <EmptyPicture scene="sessions" />
      <span className="kd-sidebar-empty-title">No sessions yet</span>
      <span>Drop a folder here to start one.</span>
    </section>
  );
}

/** The breadcrumb's name for a view without a session. Pull requests and DevOps say what is open in them; home has none. */
function ownView(view: View, pull: string | null, item: string | null): string | null {
  const names = {
    "needs-you": "Needs you",
    pulls: pull ?? "Pull requests",
    devops: item ?? "My work",
    history: "History",
  };
  return view === "session" || view === "home" || view === "cloud" || isCover(view) ? null : names[view];
}

/** Where the breadcrumb says the shown session or view is. */
function placeOf(view: View, shown: SessionEntry | undefined): string {
  if (view === "devops") return "DevOps";
  if (isCover(view)) return COVERS[view];
  return shown?.pull || view === "pulls" ? "Azure DevOps" : (shown?.project ?? shown?.path ?? "all projects");
}

/** What can stand over a session's chat, as the breadcrumb names it. */
const OVER = { review: "Review", pull: "Pull request" };

/** The breadcrumb's end: what stands over the shown session's chat, and the buttons to what else can. */
function CrumbTabs({
  mac,
  shown,
  over,
  onOver,
  onOpenPull,
}: Omit<OnShown, "session"> & { mac: boolean; shown: SessionEntry; onOpenPull?: (() => void) | undefined }) {
  const chips = useKeys(mac);
  return (
    <>
      {over && (
        <>
          <span aria-hidden="true">/</span>
          <span className="kd-crumb-title">{OVER[over]}</span>
        </>
      )}
      {shown.own && over !== "pull" && (
        <Button variant="quiet" onClick={() => onOver("pull")}>
          Pull request
        </Button>
      )}
      {over === null && !shown.pull && !shown.coordinator && !shown.queued && !shown.cloud && (
        <Button variant="quiet" kbd={chips("session.review")} onClick={() => onOver("review")}>
          Review
        </Button>
      )}
      {onOpenPull && !shown.pull && !shown.own && !shown.coordinator && !shown.queued && !shown.cloud && (
        <Button variant="quiet" onClick={onOpenPull}>
          Open PR
        </Button>
      )}
    </>
  );
}

/**
 * Where the window is: the shown session's ring, folder and name, then its Review (⇧⌘R) to open, or Review while it
 * shows, and likewise your own pull request it works on; or one of the window's own views across all projects. Home has
 * none.
 */
function Breadcrumb(
  props: Omit<OnShown, "session"> & {
    mac: boolean;
    view: View;
    shown: SessionEntry | undefined;
    waiting: number;
    /** The teammate's pull request open in Pull requests, named in its place. */
    pull: string | null;
    /** The work item open in DevOps, named in its place. */
    item: string | null;
    /** The part of Settings or the Tour that shows. */
    part: string;
    onOpenPull?: (() => void) | undefined;
  },
) {
  const { mac, view, shown, waiting, over, onOver, onOpenPull } = props;
  const own = isCover(view) ? props.part : ownView(view, props.pull, props.item);
  if (!shown && own === null) return <div className="kd-crumb" />;
  return (
    <nav className="kd-crumb" aria-label="Where you are">
      {shown && <StatusRing state={shown.ring} size={14} />}
      {view === "needs-you" && <StatusRing state={waiting > 0 ? "waiting" : "done"} size={14} />}
      <span className="kd-crumb-path">
        <span className="kd-crumb-place" data-own={own !== null || undefined} title={shown?.folder}>
          {placeOf(view, shown)}
        </span>
        <span aria-hidden="true">/</span>
      </span>
      {over ? (
        <button type="button" className="kd-crumb-back" onClick={() => onOver(null)}>
          {shown?.name}
        </button>
      ) : (
        <span className="kd-crumb-title">{own ?? shown?.name}</span>
      )}
      {shown && <CrumbTabs {...{ mac, shown, over, onOver, onOpenPull }} />}
    </nav>
  );
}

/** A sidebar entry's name, count and key, after its icon. On the rail they are its card, where a count in words has a line. */
function EntryWords({ name, count, keys }: { name: string; count?: number | string; keys?: string }) {
  return (
    <span className="kd-sidebar-words">
      <span className="kd-sidebar-entry-name">{name}</span>
      {count !== undefined && (
        <span className="kd-sidebar-count" data-line={typeof count === "string" || undefined}>
          {count}
        </span>
      )}
      {keys && <Kbd keys={keys} />}
    </span>
  );
}

/** The sidebar's Needs you. On the rail how many wait also stands beside its ring, for the eye. */
function NeedsYouEntry(props: { waiting: number; rail: boolean; view: View; mac: boolean; go: Go }) {
  const { waiting, rail, view, mac, go } = props;
  return (
    <button
      type="button"
      className="kd-sidebar-entry"
      aria-current={view === "needs-you" || undefined}
      onClick={() => go({ view: "needs-you" })}
    >
      <StatusRing state={waiting > 0 ? "waiting" : "idle"} size={14} />
      {rail && waiting > 0 && (
        <span className="kd-rail-count" aria-hidden="true">
          {waiting}
        </span>
      )}
      <EntryWords
        name="Needs you"
        count={rail ? `${waiting} ${waiting === 1 ? "waits" : "wait"}` : waiting}
        keys={useKeys(mac)("window.needsYou")}
      />
    </button>
  );
}

/** The + at the list's heading that starts a session, marked while home shows. On the rail it is an entry like the others. */
function NewSessionEntry(props: { shown: boolean; rail: boolean; mac: boolean; onNew: () => void }) {
  const { shown, rail, mac, onNew } = props;
  return (
    <button
      type="button"
      className="kd-sidebar-entry kd-sidebar-new"
      title={rail ? undefined : "New session"}
      aria-current={shown || undefined}
      onClick={onNew}
    >
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
        <path d="M7 2v10M2 7h10" />
      </svg>
      <EntryWords name="New session" keys={useKeys(mac)("window.newSession")} />
    </button>
  );
}

/** The list's heading, its sort and New session, with how many sessions moved since you looked under them. */
function ListHead(props: { moved: string | null | undefined; order: WindowProps["order"]; children: ReactNode }) {
  const { moved, order, children } = props;
  return (
    <div className="kd-sidebar-head">
      <div className="kd-sidebar-title">
        <h2 className="kd-sidebar-caps">Workspaces</h2>
        <SortMenu sort={order.sort} onSort={order.onSort} />
      </div>
      {children}
      {moved && <p className="kd-sidebar-caps kd-sidebar-moved">{moved}</p>}
    </div>
  );
}

/** The sidebar's DevOps entry, with how many work items are yours. */
function DevOpsEntry({ view, work, mac, go }: { view: View; work: number; mac: boolean; go: Go }) {
  return (
    <button
      type="button"
      className="kd-sidebar-entry"
      aria-current={view === "devops" || undefined}
      onClick={() => go({ view: "devops" })}
    >
      {/* A board and its columns, in the same 14px box as Needs you's ring. */}
      <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
        <rect x="1.5" y="1.5" width="11" height="11" rx="1.5" fill="none" />
        <path d="M4.5 4v4M7 4v2.500M9.500 4v5.500" fill="none" />
      </svg>
      <EntryWords name="DevOps" {...(work > 0 && { count: work })} keys={useKeys(mac)("window.devops")} />
    </button>
  );
}

type Sidebar = ReturnType<typeof useSidebar>;

const SidebarEdge = ({ divider }: Sidebar) =>
  divider && <Divider {...divider} className="kd-sidebar-divider" what="sidebar" dir="row" step={16} />;

/**
 * MoonVane's window (plan step 2b, layout concept Queue; board App flows queue and session): the title bar with
 * the breadcrumb, the ⌘K search, the waiting pill and the light or dark switch; the sidebar of sessions, or its rail, with
 * ⌘1–9 and the usage at its foot; the selected session beside it, over the status bar.
 */
export function Window(props: WindowProps) {
  const {
    mac,
    rows,
    order,
    waiting,
    pulls,
    work,
    route,
    go: goRoute,
    onPick,
    onNext,
    onNew,
    onShortcuts,
    onPalette,
    onRename,
    onMarkDone,
    onArchive,
    onHandOff,
    onTheme,
    onZoom,
    onSettings,
    onTour,
    onFeedback,
    vim,
    onPanes,
    notice,
    meters,
    setup,
    banner,
    drag,
    rowActions,
    children,
  } = props;
  const main = useRef<HTMLElement>(null);
  const keys = useRef({ lastG: { at: 0 }, typed: { at: 0, field: null as HTMLElement | null } });
  const mode = useKeyMode();
  const [command, openCommand, closeCommand] = useCommandLine(vim.vimKeys, mac);
  const [listing, openMessages, toggleMessages] = useMessagesList();
  const { view } = route;
  const [visit, setVisit] = useState(0);
  const go: Go = useCallback(
    (to) => {
      const next = typeof to === "function" ? to(route) : to;
      if (next && next.view === route.view && next.view !== "session") setVisit((n) => n + 1);
      goRoute(to);
    },
    [goRoute, route],
  );
  const session = sessionOf(route);
  const cloud = route.view === "cloud" ? route.cloud.id : null;
  const onRemoveCloud = useMemo(() => (cloud === null ? null : () => rowActions.archive(cloud)), [cloud, rowActions]);
  const over = overOf(route);
  const onOver = useCallback(
    (to: Over) => session !== null && go({ view: "session", id: session, over: to }),
    [session, go],
  );
  const { sessions, all, shown, pull, coordinator, queued, ordinary, reviewable, messageReady } = sessionsIn(
    rows,
    route,
  );
  const sidebar = useSidebar(props.onNotice, inItsPlace(view));
  const onSidebar = sidebar.toggle;
  const words = useRailWords(sidebar.rail, sessions);
  const chips = useKeys(mac);
  const acts: LeaderProps = {
    mac,
    pull,
    coordinator,
    queued,
    onRemoveCloud,
    ...{ session, over, onOver, rows, go, onPick },
    onNext,
    onNew,
    onPalette,
    onRename,
    onMarkDone,
    onArchive,
    onHandOff,
    onTheme,
    onZoom,
    onSettings,
    onTour,
    onFeedback,
    onShortcuts,
    onSidebar,
    onPanes,
    zen: props.zen,
    onCommandLine: openCommand,
    onMessages: openMessages,
  };
  // Before the leader, so its key listener comes first: a key spelling a label is never the leader's.
  const { hints, typed } = useHints(vim.vimKeys, vim.hintLetters, mac);
  const hinting = hints !== null;
  const { onHints } = order;
  useEffect(() => onHints(hinting), [onHints, hinting]);
  // The session the pane keys act on: the one shown, while its view (not its Review tab or its pull request) is.
  const paneSession = over === null ? session : null;
  const [leader, leaderPanel, closeLeader, leaderTyped] = useLeader(
    main,
    (typed, key, press) =>
      typed === "" || paneSession === null
        ? firstAfterLeader(press, acts, paneSession, main.current)
        : afterLeader(typed, key, acts, paneSession, onPanes),
    vim.vimKeys,
    vim.leaderPause,
    mac,
  );
  const typedKeys = leaderTyped.toLowerCase();
  useRouteFocus(main, `${view}:${rowOf(route)}:${over}:${visit}`, route.session.page.tab);
  useEffect(keepFocus, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (normalKey(e, main.current, keys.current, vim)) return;
      const key = windowKey(e, mac);
      // ⌘⌫ in a text field deletes the line, so it archives only from outside one, and once while held.
      if (skipsKey(e, key, mac)) return;
      const act = keyAction(e, key, mac, {
        pull,
        coordinator,
        queued,
        onRemoveCloud,
        ...{ session, over, onOver, rows, go, onPick },
        onNext,
        onNew,
        onPalette,
        onRename,
        onMarkDone,
        onArchive,
        onHandOff,
        onSettings,
        onTour,
        onFeedback,
        onShortcuts,
        onSidebar,
      });
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    pull,
    coordinator,
    queued,
    onRemoveCloud,
    mac,
    rows,
    session,
    over,
    onOver,
    go,
    onPick,
    onNext,
    onNew,
    onShortcuts,
    onPalette,
    onRename,
    onMarkDone,
    onArchive,
    onHandOff,
    onSettings,
    onTour,
    onFeedback,
    onSidebar,
    vim,
  ]);
  // The row menu's keys for the shown session: ⌥⌘N, a session in its folder, and ⇧⌘E Back to CLI, which ends it here, so
  // never from under a sheet or on a coordinator.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (underDialog(e.target)) return;
      // Held down, it would go on to end the session shown next.
      const back = windowKey(e, mac) === "⇧e" && !e.repeat && !coordinator;
      if (!(back || isKey(e, "window.sessionHere", mac)) || !ordinary || session === null) return;
      e.preventDefault();
      if (back) rowActions.backToCli(session);
      else rowActions.newIn(session);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, ordinary, coordinator, session, rowActions]);

  const chip = [command && "command", leader && "space", hints && "hints"].find(Boolean) || mode;
  return (
    <div
      className="kd-window"
      data-zen={props.zen === true}
      data-rail={sidebar.rail}
      style={{ "--sidebar-width": `${sidebar.width}px` } as CSSProperties}
    >
      <header className="kd-titlebar" data-inset={mac || undefined}>
        <TrafficLights mac={mac} onControl={props.onWindowControl} />
        <span className="kd-titlebar-name">MoonVane</span>
        <Breadcrumb
          {...{ mac, view, shown, waiting, over, onOver }}
          pull={props.pullsCrumb}
          item={props.workCrumb}
          part={partShown(props)}
          onOpenPull={props.onOpenPull}
        />
        <button type="button" className="kd-titlebar-search" onClick={onPalette}>
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 14 14" />
          </svg>
          <span>Search sessions, surfaces, commands</span>
          <Kbd keys={chips("window.palette")} />
        </button>
        <div className="kd-titlebar-end">
          <DragHint drag={drag} />
          {waiting > 0 && (
            <button type="button" className="kd-titlebar-waiting" onClick={() => go({ view: "needs-you" })}>
              <StatusRing state="waiting" size={12} />
              {`waiting ${waiting}`}
            </button>
          )}
          <button type="button" className="kd-titlebar-theme" aria-label="Switch light or dark" onClick={onTheme}>
            <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z" />
            </svg>
          </button>
        </div>
      </header>
      {banner}
      <nav
        className="kd-sidebar"
        aria-label="Sessions"
        data-nav-list=".kd-sidebar-entry, .kd-workspace > .kd-session, .kd-workspace-main"
      >
        <NeedsYouEntry {...{ waiting, view, mac, go }} rail={sidebar.rail} />
        <button
          type="button"
          className="kd-sidebar-entry"
          aria-current={view === "pulls" || undefined}
          onClick={() => go({ view: "pulls" })}
        >
          {/* A branch and its merge, in the same 14px box as Needs you's ring. */}
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
            <circle cx="3.5" cy="3" r="1.5" fill="none" />
            <circle cx="3.5" cy="11" r="1.5" fill="none" />
            <circle cx="10.5" cy="11" r="1.5" fill="none" />
            <path d="M3.5 4.5v5M10.5 9.5V6a1.5 1.5 0 0 0-1.5-1.5H6.5" fill="none" />
          </svg>
          <EntryWords name="Pull requests" {...(pulls > 0 && { count: pulls })} keys={chips("window.pulls")} />
        </button>
        <DevOpsEntry {...{ view, work, mac, go }} />
        <ListHead moved={props.moved} order={order}>
          <NewSessionEntry shown={view === "home"} rail={sidebar.rail} mac={mac} onNew={onNew} />
        </ListHead>
        <div className="kd-sidebar-list" {...order.hold}>
          {rows.length === 0 && <NoSessions onDropFolder={props.onDropFolder} />}
          {rows.map((row, i) => (
            <WorkspaceRow
              key={row.id}
              row={row}
              selected={rowOf(route)}
              words={words}
              {...(i < 9 ? { kbd: modKey(mac, String(i + 1)) } : {})}
              vimKeys={vim.vimKeys}
              mac={mac}
              actions={rowActions}
              onSelect={onPick}
              drag={drag}
              onPlace={(session, key) => onPanes(placeKey(key, session, rows, paneSession))}
            />
          ))}
          <OwnRow drag={drag} />
        </div>
        {setup}
        <div className="kd-sidebar-foot">
          {meters}
          <MoreMenu
            {...{ mac, onSettings, onTour }}
            view={view}
            onHistory={() => go({ view: "history" })}
            onFold={sidebar.divider && sidebar.toggle}
            rail={sidebar.rail}
          />
        </div>
      </nav>
      <SidebarEdge {...sidebar} />
      {/* tabIndex -1: focus rests on the view itself while it has nothing better, so its keys reach it. */}
      <main ref={main} className="kd-window-main" tabIndex={-1}>
        {children}
      </main>
      {hints && <HintLayer hints={hints} typed={typed} />}
      {leaderPanel && (
        <Suspense fallback={null}>
          <LeaderPanel
            mac={mac}
            typed={typedKeys}
            has={{
              session: reviewable,
              panes: paneSession !== null,
              review: props.zen !== null,
              message: messageReady,
            }}
            onClose={closeLeader}
          />
        </Suspense>
      )}
      <footer className="kd-window-footer">
        <ModeChip chip={chip} vim={vim} />
        {command ? (
          <CommandLine
            commands={lineCommands(acts, chips)}
            sessions={sessions.map((s) => s.name)}
            wrap={vim.listWrap}
            onClose={closeCommand}
          />
        ) : (
          <StatusWords
            shown={shown}
            count={all.length}
            pulls={viewWordsOf(props, shown, all)}
            notice={notice}
            sessionMenu={props.sessionMenu}
            hint={<PaneHint mac={mac} vim={vim} rows={rows} shown={paneSession} />}
            messages={props.messages}
            listing={listing}
            onMessages={toggleMessages}
          />
        )}
      </footer>
    </div>
  );
}
