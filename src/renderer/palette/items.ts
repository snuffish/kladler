// The palette's items (plan M2 P1): what ⌘K can jump to or run, and the search over them.

import type { Inbox, Work, WorkItemDetails, WorkItemKey, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { summaryOf, type Waiting } from "../../shared/cards.js";
import type { PastDecision } from "../../shared/ipc.js";
import type { Zoom } from "../../shared/settings.js";
import { boundKeys, chipsNow } from "../bound-keys.js";
import type { OpenItem } from "../devops/item/WorkItemPage.js";
import { fuzzyScore } from "../fuzzy.js";
import { modKey } from "../keys.js";
import { byNext } from "../pulls/next.js";
import { sectionsOn } from "../settings/sections.js";
import { dispatchSurfaceCommand } from "../surface/surface-commands.js";
import { written } from "../tour/features/feature.js";
import { FEATURE_GROUPS } from "../tour/features/index.js";
import { detailOf } from "../tour/find-features.js";
import { OPEN_MESSAGES } from "../window/messages.js";
import type { Maximize } from "../window/pane-keys.js";
import { type Go, rowAt } from "../window/route.js";
import { TOGGLE_SIDEBAR } from "../window/sidebar.js";
import type { SessionEntry } from "../window/Window.js";
import type { PastRecord } from "./records.js";

/** The palette's groups, in the order it lists them (docs/design/README.md, "Palette"). */
export const PALETTE_GROUPS = [
  "Needs you",
  "Sessions",
  "Surfaces and decisions",
  "Pull requests",
  "Work items",
  "Commands",
  "Settings",
  "Features",
] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

/** One thing the palette can jump to or run. */
export interface PaletteItem {
  /** Unique across the palette. */
  id: string;
  group: PaletteGroup;
  label: string;
  /** A short id shown before the label in mono, and found as the label is: a pull request's `!1482`. */
  tag?: string;
  /** A second, quieter line: the session a card is in, a session's state and folder, a setting's section. */
  detail?: string;
  /** A work item's type, shown as its icon. Its row is one line, with `detail` at the end. */
  type?: string;
  /** Other words that find the item, not shown. */
  keywords?: string;
  /** Lower-case prose that finds the item by its words as written, not shown: what a decision decided and why. */
  text?: string;
  /** The item's own key chip, when it has one. */
  keys?: string;
  run: () => void;
  /** Starts a session from it (⌘↵): a work item. */
  start?: () => void;
}

/** Typed first, it keeps the search to pull requests, as Azure DevOps writes their ids (`!1482`). */
export const PULLS_PREFIX = "!";
/** The same for work items (`#` and its number). */
export const ITEMS_PREFIX = "#";

/** The one group that `query` keeps to, and the rest of it. */
function scopeOf(query: string): { only: PaletteGroup | null; words: string } {
  const typed = query.trimStart();
  if (typed.startsWith(PULLS_PREFIX)) return { only: "Pull requests", words: typed.slice(PULLS_PREFIX.length) };
  if (typed.startsWith(ITEMS_PREFIX)) return { only: "Work items", words: typed.slice(ITEMS_PREFIX.length) };
  return { only: null, words: query };
}

/** Whether `query` keeps to work items. */
export const itemsOnly = (query: string) => scopeOf(query).only === "Work items";

/** The work item number that `query` asks for (`#` and its number), or null. */
export function numberIn(query: string): number | null {
  const number = Number(/^\s*#([1-9]\d{0,9})\s*$/.exec(query)?.[1]);
  return number || null;
}

/**
 * How well `query` finds an item, or null when it doesn't: each word fuzzily in its tag, label, keywords or detail (see
 * fuzzyScore), or as written in its text, which adds nothing to the score, so a name beats prose.
 */
function itemScore(item: PaletteItem, query: string): number | null {
  const fields = [[item.tag, item.label, item.keywords].filter(Boolean).join(" "), item.detail ?? ""];
  let total = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const score = fuzzyScore(word, fields) ?? (item.text?.includes(word) ? 0 : null);
    if (score === null) return null;
    total += score;
  }
  return total;
}

/**
 * The items `query` finds (see itemScore), best first: each group ranked by score, and the groups by their best match,
 * with Features last. Ties keep the items' and the groups' own order, so an empty query lists everything in group order. A query that starts with `!` finds only pull requests, and one with `#` only work
 * items, by the rest of it.
 */
export function findItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
  const { only, words } = scopeOf(query);
  const number = numberIn(query);
  const scored = items.flatMap((item) => {
    if (only && item.group !== only) return [];
    const score = itemScore(item, words);
    if (score === null) return [];
    // The item with the number typed comes before those whose number only starts with it.
    return [{ item, score: number !== null && item.tag === `#${number}` ? Number.MAX_SAFE_INTEGER : score }];
  });
  const groups = PALETTE_GROUPS.map((g) => scored.filter((s) => s.item.group === g).sort((a, b) => b.score - a.score));
  // What a feature is about often has a command's words, so the features come after what you can go to: `new` then ↵
  // starts a session.
  const features = groups.pop() ?? [];
  // Array sort is stable, so groups that match as well keep the palette's order.
  groups.sort((a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0));
  return [...groups.flat(), ...features].map((s) => s.item);
}

/** The palette's tabs: everything, or one group. Tab and ⇧Tab step through them. */
const PALETTE_TABS = ["All", ...PALETTE_GROUPS] as const;
export type PaletteTab = (typeof PALETTE_TABS)[number];

/**
 * The tabs the palette offers for `found` (already searched): every tab until something is typed, but Pull requests
 * and Work items only once Azure DevOps has synced some, then All and each group with a match, with how many matches each lists.
 */
export function paletteTabs(found: readonly PaletteItem[], query: string): { tab: PaletteTab; count: number | null }[] {
  if (!query.trim()) {
    const synced = (tab: PaletteTab) => found.some((item) => item.group === tab);
    return PALETTE_TABS.filter((tab) => (tab !== "Pull requests" && tab !== "Work items") || synced(tab)).map(
      (tab) => ({ tab, count: null }),
    );
  }
  const groups = PALETTE_GROUPS.map((tab) => ({ tab, count: found.filter((item) => item.group === tab).length }));
  return [{ tab: "All", count: found.length }, ...groups.filter((g) => g.count > 0)];
}

/** How many of each group All lists before anything is typed: the newest, so the list stays short. */
export const RECENT = 5;

/**
 * What a tab lists of `found` (already searched, in group order): one group's items, or under All every group, cut
 * to its first RECENT items until something is typed. `more` counts what All left out of each group.
 */
export function tabItems(
  found: readonly PaletteItem[],
  tab: PaletteTab,
  query: string,
): { shown: PaletteItem[]; more: Map<PaletteGroup, number> } {
  const more = new Map<PaletteGroup, number>();
  if (tab !== "All") return { shown: found.filter((item) => item.group === tab), more };
  if (query.trim()) return { shown: [...found], more };
  const shown = PALETTE_GROUPS.flatMap((g) => {
    const rows = found.filter((item) => item.group === g);
    if (rows.length > RECENT) more.set(g, rows.length - RECENT);
    return rows.slice(0, RECENT);
  });
  return { shown, more };
}

/** A currently open DSL surface in a live session, offered as a direct ⌘K jump target. */
export interface LiveSurfaceEntry {
  sessionId: string;
  surfaceId: string;
  title: string;
  slot: "stage" | "inline" | "pane";
  wait: boolean;
  confidence: string | null;
}

/** What the window gives the palette to list and do. */
export interface PaletteContext {
  mac: boolean;
  queue: readonly Waiting[];
  sessions: readonly SessionEntry[];
  /** The session each of ⌘1–9 shows: each sidebar row's focused one, in the sidebar's order. */
  numbered: readonly string[];
  /** Session ids in the order they were shown, most recent first; the one shown now comes first. */
  visited: readonly string[];
  /** The selected session's id, for maximize and (when `reviewable`) its Review tab and surfaces; null with none selected. */
  session: string | null;
  /** Whether the selected session is an ordinary session (not a review, coordinator, or queued session). */
  reviewable: boolean;
  sessionName(id: string): string;
  /** Currently open DSL surfaces across active sessions. */
  openSurfaces?: readonly LiveSurfaceEntry[];
  /** Jumps to a live open surface inside its session. */
  /** Maximizes the shown session's pane, or what stands beside its chat, or restores it (TL14). */
  maximize(what: Maximize): void;
  openSurface?: (sessionId: string, surfaceId: string) => void;
  /** The pull request inbox; its pull requests are listed once it has synced. */
  inbox: Inbox;
  /** Opens a pull request, by `organization/id`, as the inbox's ↵ does. */
  openPull(key: string): void;
  /** Your open work items in Azure DevOps, listed once they are read. */
  work: Work;
  /** Opens a work item's page in DevOps. */
  openItem(item: OpenItem): void;
  /** Prepares a session from a work item, on home. */
  startItem(item: WorkItemKey): void;
  /** Past sessions' screens and decisions. */
  records: readonly PastRecord[];
  /** Goes on with a past session, as History's Reopen does. */
  reopen(sessionId: string): void;
  /** Opens History on a past decision. */
  openDecision(decision: PastDecision): void;
  openCard(item: Waiting): void;
  go: Go;
  newSession(): void;
  next(): void;
  review(): void;
  shortcuts(): void;
  /** Sends feedback, as ⇧⌘F does. */
  feedback(): void;
  /** Switches between light and dark theme. */
  theme(): void;
  /** Zooms every window, as ⌘+ and ⌘− do. */
  zoom(zoom: Zoom): void;
  /** Opens Settings; with `find`, searching for it. */
  settings(find?: string): void;
  /** Opens the Tour, at a feature by its id. */
  tour(feature?: string): void;
  /** Whether Settings › Vim's Vim keys are on, which decides whether the leader key chip shows. */
  vimKeys: boolean;
}

/**
 * The sessions to jump to, the one shown before this one first: the others shown most recent first, then those never
 * shown in sidebar order, and the one shown now last, since jumping to it goes nowhere.
 */
function recentFirst(sessions: readonly SessionEntry[], visited: readonly string[]): SessionEntry[] {
  const [now, ...before] = visited;
  const rank = (s: SessionEntry) => {
    if (s.id === now) return Number.MAX_SAFE_INTEGER;
    const at = before.indexOf(s.id);
    return at === -1 ? before.length : at;
  };
  // Array sort is stable, so sessions of the same rank keep the sidebar's order.
  return [...sessions].sort((a, b) => rank(a) - rank(b));
}

/** A work item as the palette lists it: yours, or one read by its number, which may be anyone's. */
export function workItem(
  item: WorkItemRow | WorkItemDetails,
  { openItem, startItem }: Pick<PaletteContext, "openItem" | "startItem">,
): PaletteItem {
  const who = "assigned" in item && !item.assigned?.you ? (item.assigned?.name ?? "Nobody") : "You";
  return {
    id: `item-${item.organization}/${item.id}`,
    group: "Work items",
    tag: `#${item.id}`,
    label: item.title,
    detail: `${who}, ${item.state}`,
    type: item.type,
    keywords: item.type,
    run: () => openItem(item),
    start: () => startItem(item),
  };
}

/**
 * Every item the palette lists: the cards that wait, the sessions, open live surfaces and past sessions' screens and
 * decision records, the pull requests in the inbox, your open work items, the window's commands with their keys, then every Settings row, which opens Settings searching for
 * that row.
 */
export function paletteItems(c: PaletteContext): PaletteItem[] {
  const chips = chipsNow(c.mac);
  const cards = c.queue.map((w) => ({
    id: `card-${w.card.id}`,
    group: "Needs you" as const,
    label: summaryOf(w.card),
    detail: c.sessionName(w.sessionId),
    run: () => c.openCard(w),
  }));
  const sessions = recentFirst(c.sessions, c.visited).map((s) => {
    // ⌘1–9 follow the sidebar's rows, whatever order the palette lists them in; a row's other sessions have none.
    const i = c.numbered.indexOf(s.id);
    return {
      id: `session-${s.id}`,
      group: "Sessions" as const,
      label: s.name,
      detail: `${s.status} · ${s.path}`,
      ...(i !== -1 && i < 9 ? { keys: modKey(c.mac, String(i + 1)) } : {}),
      run: () => c.go(rowAt(s.id)),
    };
  });
  const liveSurfaces = (c.openSurfaces ?? []).map((s) => {
    const status = s.wait ? "waiting" : "open";
    const conf = s.confidence ? ` · ${s.confidence}` : "";
    return {
      id: `live-surface-${s.sessionId}-${s.surfaceId}`,
      group: "Surfaces and decisions" as const,
      label: s.title || s.surfaceId,
      detail: `${c.sessionName(s.sessionId)} · ${status}${conf}`,
      keywords: `surface ${s.slot} ${s.surfaceId} ${status}`,
      run: () => (c.openSurface ? c.openSurface(s.sessionId, s.surfaceId) : c.go({ view: "session", id: s.sessionId })),
    };
  });
  const records = c.records.map((r) => ({
    id: r.id,
    group: "Surfaces and decisions" as const,
    label: r.label,
    detail: r.detail,
    ...(r.text ? { text: r.text } : {}),
    run: () => (r.decision ? c.openDecision(r.decision) : c.reopen(r.sessionId)),
  }));
  // The inbox's own order, so All's first five are the ones that want something from you.
  const synced = c.inbox.state === "synced" ? c.inbox.pulls : [];
  const pulls = byNext(synced, Date.now()).map(({ pull: p }) => {
    const key = `${p.organization}/${p.id}`;
    return {
      id: `pull-${key}`,
      group: "Pull requests" as const,
      tag: `!${p.id}`,
      label: p.title,
      detail: `${p.repository} · ${p.author.name}`,
      run: () => c.openPull(key),
    };
  });
  const work = c.work.state === "synced" ? c.work.items.map((i) => workItem(i, c)) : [];
  const command = (
    id: string,
    label: string,
    keys: string | undefined,
    run: () => void,
    keywords?: string,
  ): PaletteItem => ({
    id: `command-${id}`,
    group: "Commands",
    label,
    ...(keywords ? { keywords } : {}),
    ...(keys ? { keys } : {}),
    run,
  });
  const sessionId = c.session;
  const maximizeCommands = sessionId
    ? [
        command("maximize-pane", "Maximize or restore the pane", undefined, () => c.maximize("pane"), "full zoom"),
        command(
          "maximize-beside",
          "Maximize or restore the stage or the plan",
          undefined,
          () => c.maximize("beside"),
          "full zoom surface phases",
        ),
      ]
    : [];
  const sessionCommands =
    sessionId && c.reviewable
      ? [
          command("review", "Show the Review tab", chips("session.review"), c.review),
          command(
            "surface-stage",
            "Toggle surface stage",
            undefined,
            () => dispatchSurfaceCommand({ kind: "toggle-stage" }, sessionId),
            "surface stage pane toggle",
          ),
          command(
            "surface-next",
            "Switch to next open surface",
            undefined,
            () => dispatchSurfaceCommand({ kind: "next-surface" }, sessionId),
            "surface tab next",
          ),
          command(
            "surface-pin",
            "Pin active surface",
            undefined,
            () => dispatchSurfaceCommand({ kind: "pin" }, sessionId),
            "surface pin dock pane",
          ),
          command(
            "surface-unpin",
            "Unpin pinned surface",
            undefined,
            () => dispatchSurfaceCommand({ kind: "unpin" }, sessionId),
            "surface unpin dock pane",
          ),
          command(
            "surface-comment",
            "Toggle surface comments",
            undefined,
            () => dispatchSurfaceCommand({ kind: "toggle-comment" }, sessionId),
            "surface comment pin annotate",
          ),
          command(
            "surface-diff",
            "Switch surface revision view",
            undefined,
            () => dispatchSurfaceCommand({ kind: "cycle-rev-view" }, sessionId),
            "surface diff previous current revision",
          ),
          command(
            "surface-accept",
            "Accept recommended surface option",
            chips("question.recommended"),
            () => dispatchSurfaceCommand({ kind: "accept-recommended" }, sessionId),
            "surface recommend pick",
          ),
          command(
            "surface-copy",
            "Copy surface reply DSL",
            undefined,
            () => dispatchSurfaceCommand({ kind: "copy-reply" }, sessionId),
            "surface reply copy clipboard",
          ),
        ]
      : [];
  const commands = [
    // "new" is how docs/design/README.md says to start a session from the palette.
    command("new", "Start a session", chips("window.newSession"), c.newSession, "new session"),
    command("home", "Show home", chips("window.home"), c.newSession, "home start"),
    command("needs-you", "Show Needs you", chips("window.needsYou"), () => c.go({ view: "needs-you" })),
    command("next", "Go to the next card that waits", chips("window.nextCard"), c.next),
    command("pulls", "Show Pull requests", chips("window.pulls"), () => c.go({ view: "pulls" }), "pr inbox review"),
    command(
      "devops",
      "Show DevOps",
      chips("window.devops"),
      () => c.go({ view: "devops" }),
      "azure work items sprint board",
    ),
    command("history", "Show History", chips("window.history"), () => c.go({ view: "history" })),
    ...maximizeCommands,
    ...sessionCommands,
    command(
      "messages",
      "Show earlier messages",
      c.vimKeys ? `${chips("leader")} ${chips("space.earlier")}` : undefined,
      () => window.dispatchEvent(new Event(OPEN_MESSAGES)),
      "status bar log",
    ),
    command(
      "sidebar",
      "Fold or unfold the sidebar",
      chips("window.sidebar"),
      () => window.dispatchEvent(new Event(TOGGLE_SIDEBAR)),
      "rail narrow widen collapse expand toggle",
    ),
    command("theme", "Switch light or dark", undefined, c.theme, "theme mocha latte appearance dark light"),
    command("zoom-in", "Zoom in", modKey(c.mac, "+"), () => c.zoom("in"), "bigger larger text size"),
    command("zoom-out", "Zoom out", modKey(c.mac, "−"), () => c.zoom("out"), "smaller text size"),
    command("zoom-reset", "Zoom to actual size", undefined, () => c.zoom("reset"), "reset 100% default text size"),
    command("feedback", "Send feedback", chips("window.feedback"), c.feedback, "issue report"),
    command("shortcuts", "Show keyboard shortcuts", chips("window.shortcuts"), c.shortcuts),
    command("settings", "Open Settings", chips("window.settings"), () => c.settings()),
    command("tour", "Open the Tour", chips("window.tour"), () => c.tour(), "help features"),
  ];
  const sectionKeywords: Record<string, string> = {
    permissions: "rules allow deny ask claude",
    projects: "worktrees folders repositories overrides",
    advanced: "logs diagnostics reset troubleshooting",
    accounts: "sign in oauth azure devops claude token",
  };
  const settingsItems: PaletteItem[] = sectionsOn(c.mac).flatMap((s) => {
    const keywords = sectionKeywords[s.id];
    const sectionRow: PaletteItem[] = keywords
      ? [
          {
            id: `setting-section-${s.id}`,
            group: "Settings",
            label: s.title,
            detail: "Settings",
            keywords,
            run: () => c.settings(s.title),
          },
        ]
      : [];
    const phoneRow: PaletteItem[] = s.phone
      ? [
          {
            id: "setting-pair-phone",
            group: "Settings",
            label: "Pair a phone",
            detail: s.title,
            keywords: "iphone ios tailscale qr pairing code",
            run: () => c.settings(s.title),
          },
        ]
      : [];
    const rows: PaletteItem[] = s.groups.flatMap((g) =>
      g.rows.map((r) => ({
        id: `setting-${r.key}`,
        group: "Settings" as const,
        label: r.label,
        detail: s.title,
        run: () => c.settings(r.label),
      })),
    );
    return [...sectionRow, ...phoneRow, ...rows];
  });
  const { named, features } = featureItems(c, commands);
  return [
    ...cards,
    ...sessions,
    ...liveSurfaces,
    ...records,
    ...pulls,
    ...work,
    ...named,
    ...settingsItems,
    ...features,
  ];
}

/**
 * The Tour's features, each a row that opens the Tour on it. One that is a command here stays the command's row, which
 * is then found by the feature's name too (`named`).
 */
function featureItems({ mac, tour }: PaletteContext, commands: readonly PaletteItem[]) {
  const say = (text: string) => written(text, mac, boundKeys());
  const listed = new Map(commands.map((item) => [item.id, item]));
  const features: PaletteItem[] = [];
  for (const group of FEATURE_GROUPS) {
    for (const feature of group.features) {
      const its = (feature.commands ?? []).flatMap((id) => listed.get(`command-${id}`) ?? []);
      for (const item of its)
        listed.set(item.id, { ...item, keywords: [item.keywords, say(feature.name)].filter(Boolean).join(" ") });
      if (its.length > 0) continue;
      features.push({
        id: `feature-${feature.id}`,
        group: "Features",
        label: say(feature.name),
        detail: detailOf(feature, group.name, say),
        run: () => tour(feature.id),
      });
    }
  }
  return { named: [...listed.values()], features };
}
