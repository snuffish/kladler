import type { FileDiff, Hunk, DiffLine as Line } from "@moonvane/core";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { cursorRow, fieldProps, inCode } from "../code/code-field.js";
import { errorText } from "../error-text.js";

/**
 * What a menu item says back: "Copied" for a moment, as the Copy button does, and why when a copy or an open failed,
 * which stays until the next try. `note` is the line to show, or null.
 */
export function useNote() {
  const [said, setSaid] = useState<{ text: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (!said || said.failed) return;
    const timer = setTimeout(() => setSaid(null), 1500);
    return () => clearTimeout(timer);
  }, [said]);
  const note = said && (
    <p className={said.failed ? "kd-review-error" : "kd-review-note"} role={said.failed ? "alert" : "status"}>
      {said.text}
    </p>
  );
  return {
    note,
    copy: (text: string, what: string) =>
      navigator.clipboard.writeText(text).then(
        () => setSaid({ text: `Copied ${what}`, failed: false }),
        (err: unknown) => setSaid({ text: `Couldn't copy ${what}: ${errorText(err)}`, failed: true }),
      ),
    open: (path: string, opening: Promise<void>) =>
      opening.then(
        () => setSaid(null),
        (err: unknown) => setSaid({ text: `Couldn't open ${path} in Antigravity: ${errorText(err)}`, failed: true }),
      ),
  };
}

/** Opens `file` at a line, saying why on failure; undefined where nothing opens it (no folder, or a deleted file). */
export function opener(
  file: FileDiff,
  onOpen: ((line: number | null) => Promise<void>) | undefined,
  opening: ReturnType<typeof useNote>["open"],
) {
  return onOpen && file.status !== "deleted"
    ? (line: number | null) => void opening(file.path, onOpen(line))
    : undefined;
}

/** The groups of board B2 for a file row. */
export function fileMenu(
  f: FileDiff,
  c: { viewed: boolean; onOpen: (() => void) | undefined; onCopy: () => void; onToggleViewed: () => void },
): MenuAction[][] {
  return [
    [
      // None where MoonVane has no folder with the file in it.
      ...(c.onOpen ? [{ label: "Open in editor", disabled: f.status === "deleted", onSelect: c.onOpen }] : []),
      { label: "Copy path", onSelect: c.onCopy },
    ],
    [{ label: c.viewed ? "Mark not viewed" : "Mark viewed", keys: "V", onSelect: c.onToggleViewed }],
  ];
}

/** What taking a hunk back is called: Revert in a file that was changed, by what it does to one that is new or gone. */
export function undoWords({ whole }: Hunk) {
  if (whole?.change === "deleted")
    return {
      offers: "Bring the file back",
      asks: "Bring this file back?",
      does: "Bring back",
      menu: "Bring the file back…",
    };
  if (whole) return { offers: "Remove the file", asks: "Remove this file?", does: "Remove", menu: "Remove the file…" };
  return { offers: "Revert hunk", asks: "Revert this change?", does: "Revert", menu: "Revert this change…" };
}

/** What a right-click on a diff line acts on. `hunk` is absent on an unchanged line shown between hunks. */
export type LineTarget = { line: Line; side: "both" | "old" | "new"; hunk: Hunk | undefined; commentable: boolean };

/** What a diff line's menu can do here; an action the diff can't do (read-only, a deleted file) is undefined. */
export type LineActions<Spot> = {
  comment: ((spot: Spot) => void) | undefined;
  open: ((line: number) => void) | undefined;
  copy: (text: string) => void;
  revert: ((hunk: Hunk) => void) | undefined;
};

/** The groups of board B3 for a diff line; an action the diff can't do here is left out. */
export function lineMenu<Spot extends { line: number }>(
  t: LineTarget,
  spot: Spot,
  a: LineActions<Spot>,
): MenuAction[][] {
  const items: MenuAction[] = [];
  const { comment, open, revert } = a;
  if (comment && t.commentable) items.push({ label: "Comment on this line", onSelect: () => comment(spot) });
  if (open) items.push({ label: "Open in editor at this line", onSelect: () => open(spot.line) });
  items.push({ label: "Copy line", onSelect: () => a.copy(t.line.text) });
  const { hunk } = t;
  const undo: MenuAction[][] =
    revert && hunk ? [[{ label: undoWords(hunk).menu, destructive: true, onSelect: () => revert(hunk) }]] : [];
  return [items, ...undo];
}

/**
 * The line a right-click is on, found from its row, so one menu serves a whole file's lines. A right-click on
 * anything but a line (a hunk's head, a comment box) keeps the OS's menu.
 */
export function useLineTarget() {
  const rows = useRef(new WeakMap<Element, LineTarget>());
  const [target, setTarget] = useState<LineTarget | null>(null);
  return {
    target,
    /** A row's ref: remembers what the row shows. */
    track: (t: LineTarget) => (el: Element | null) => {
      if (el) rows.current.set(el, t);
    },
    isTarget: (line: Line, side: LineTarget["side"]) => target?.line === line && target.side === side,
    pick: (e: MouseEvent) => {
      // The Menu key in code is on the cursor's line.
      const row = (e.target as Element).closest(".kd-review-row") ?? (inCode(e.target) ? cursorRow() : null);
      const hit = row && rows.current.get(row);
      if (hit) setTarget(hit);
      else e.stopPropagation();
    },
  };
}

/**
 * The one menu of a file's diff lines, over `children` (its hunks): titled `PATH · LINE n` for the line it is on. The
 * area it opens on is the lines' text field, where they are one.
 */
export function LinesMenu<Spot extends { line: number }>({
  path,
  field,
  lines,
  spotOf,
  actions,
  children,
}: {
  path: string;
  field: boolean;
  lines: ReturnType<typeof useLineTarget>;
  spotOf: (line: Line) => Spot;
  actions: LineActions<Spot>;
  children: ReactNode;
}) {
  const { target } = lines;
  const spot = target && spotOf(target.line);
  return (
    <ContextMenu
      className="kd-review-lines"
      {...(field ? fieldProps(path) : {})}
      top={{ kind: "title", title: path, ...(spot ? { at: `line ${spot.line}` } : {}) }}
      groups={target && spot ? lineMenu(target, spot, actions) : []}
      onContextMenuCapture={lines.pick}
    >
      {children}
    </ContextMenu>
  );
}
