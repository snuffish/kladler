// The order of the sidebar's workspaces: the one you made, which main keeps, or by recent activity.

import { type FocusEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { WorkspaceEntry } from "./Window.js";

export type Sort = "own" | "recent";

/** Kept on this computer, as the sidebar's width is. */
const STORE = "moonvane.workspaceSort";
/** How long the rows keep still after the pointer last moved over them. */
export const STILL_MS = 3000;

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const onSort = (sort: Sort) => {
  localStorage.setItem(STORE, sort);
  for (const fn of listeners) fn();
};

/** A row's sessions, with the earlier phases of a plan, which have no row. */
const allIn = (row: WorkspaceEntry) => row.sessions.flatMap((s) => [s, ...(s.earlierPhases ?? [])]);

const activeAt = (row: WorkspaceEntry) => Math.max(...allIn(row).map((s) => s.activeAt ?? 0));

/** Pinned rows, then those with a session that waits for you, then the rest. */
function groupOf(row: WorkspaceEntry): number {
  if (row.pinned !== undefined) return 0;
  return allIn(row).some((s) => s.ring === "waiting" || s.asks) ? 1 : 2;
}

/** Each row with the one that stands under it, which moves with it. */
function heads(rows: readonly WorkspaceEntry[]): WorkspaceEntry[][] {
  const under = (row: WorkspaceEntry) => rows.find((r) => r.id === row.under?.row);
  return rows.flatMap((row) => (under(row) ? [] : [[row, ...rows.filter((r) => under(r) === row)]]));
}

/**
 * The rows as `sort` has them, the pinned ones first as you pinned them, so their ⌘ numbers hold, then those that need
 * you. Rows that tie keep your order.
 */
function sorted(rows: readonly WorkspaceEntry[], sort: Sort): readonly WorkspaceEntry[] {
  const group = (head: WorkspaceEntry[]) => Math.min(...head.map(groupOf));
  const pin = (head: WorkspaceEntry[]) => head.find((r) => r.pinned !== undefined)?.pinned;
  const active = (head: WorkspaceEntry[]) => Math.max(...head.map(activeAt));
  return heads(rows)
    .sort(
      (a, b) =>
        group(a) - group(b) ||
        (pin(a) ?? 0) - (pin(b) ?? 0) ||
        (sort === "recent" && pin(a) === undefined ? active(b) - active(a) : 0),
    )
    .flat();
}

/** The rows in the order of `ids`, the last ones shown; one that wasn't there yet comes last. */
function asShown(rows: readonly WorkspaceEntry[], ids: readonly string[]): readonly WorkspaceEntry[] {
  const place = ([row]: WorkspaceEntry[]) => {
    const at = row ? ids.indexOf(row.id) : -1;
    return at < 0 ? ids.length : at;
  };
  return heads(rows)
    .sort((a, b) => place(a) - place(b))
    .flat();
}

/** Whether the pointer or the keyboard is at work in the list, and what the list spreads on itself to tell. */
function useAtWork() {
  const [pointer, setPointer] = useState(false);
  const [focused, setFocused] = useState<Element | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const leave = () => {
    clearTimeout(timer.current);
    setPointer(false);
  };
  return {
    // A row that is archived with the focus on it goes without a blur.
    atWork: pointer || focused?.isConnected === true,
    hold: {
      onPointerMove: () => {
        clearTimeout(timer.current);
        timer.current = setTimeout(leave, STILL_MS);
        setPointer(true);
      },
      onPointerLeave: leave,
      // A click leaves focus on its row too, but then nothing walks the list.
      onFocus: (e: FocusEvent) => setFocused(e.target.matches(":focus-visible") ? e.target : null),
      onBlur: (e: FocusEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null);
      },
    },
  };
}

/**
 * The rows in the order picked at the list's heading. They don't move while you reach for one: while the pointer moves
 * over the list, the keyboard walks it, hints label it or a session is `dragged`.
 */
export function useRowOrder(all: readonly WorkspaceEntry[], dragged: boolean) {
  const sort = useSyncExternalStore<Sort>(subscribe, () =>
    localStorage.getItem(STORE) === "recent" ? "recent" : "own",
  );
  const { atWork, hold } = useAtWork();
  const [hinted, onHints] = useState(false);
  const shown = useRef<{ sort: Sort; rows: readonly WorkspaceEntry[] }>({ sort, rows: [] });
  const pinning = useRef(false);
  const wanted = sorted(all, sort);
  // Another order or a pin of yours shows at once. A plan's next phase gets a pin by itself, so that one waits.
  const picked =
    shown.current.sort !== sort ||
    (pinning.current && shown.current.rows.some((was) => all.some((r) => r.id === was.id && r.pinned !== was.pinned)));
  if (picked) pinning.current = false;
  const still = (atWork || hinted || dragged) && !picked;
  const rows = still
    ? asShown(
        wanted,
        shown.current.rows.map((r) => r.id),
      )
    : wanted;
  shown.current = { sort, rows };
  /** Tells of a pin you put on or take off, and `false` when it failed. */
  const onPin = (asked: boolean) => {
    pinning.current = asked;
  };
  return { rows, sort, onSort, onPin, hold, onHints };
}

export type RowOrder = ReturnType<typeof useRowOrder>;
