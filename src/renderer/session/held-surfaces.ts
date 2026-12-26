// Which surfaces the stage keeps in the page while another is shown. A drawing with code starts over once its frame leaves
// the page, with what the user set in it, so a surface that has one stays, unseen.

import type { SurfaceSnapshotItem } from "@moonvane/core";
import type { DslNode } from "@moonvane/dsl";
import { type RefObject, useLayoutEffect, useState } from "react";

/** Each drawing is a process of some 80 MB. */
const MOST_HELD = 4;

const hasCode = (node: DslNode): boolean => node.kind === "sandbox" || node.children.some(hasCode);
export const holdsCode = (item: SurfaceSnapshotItem): boolean => hasCode(item.surface);

/** Ids in the order they came to the page, and those with a drawing by when they were last shown, newest first. */
type Held = { placed: readonly string[]; shown: readonly string[] };

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

function hold(held: Held, open: readonly SurfaceSnapshotItem[], showing: string | null): Held {
  const withCode = new Set(open.filter(holdsCode).map((s) => s.id));
  const recent = showing === null ? held.shown : [showing, ...held.shown.filter((id) => id !== showing)];
  const shown = recent.filter((id) => withCode.has(id)).slice(0, MOST_HELD);
  const inPage = new Set(showing === null ? shown : [showing, ...shown]);
  const placed = [...new Set([...held.placed, ...inPage])].filter((id) => inPage.has(id));
  return same(placed, held.placed) && same(shown, held.shown) ? held : { placed, shown };
}

/**
 * The surfaces to have in the page: the one that shows, and the last ones shown before it that hold a drawing with code.
 * In the order they came, since a frame that is moved starts over too.
 */
export function useHeldSurfaces(
  open: readonly SurfaceSnapshotItem[],
  showing: string | null,
): readonly SurfaceSnapshotItem[] {
  const [held, setHeld] = useState<Held>({ placed: [], shown: [] });
  const next = hold(held, open, showing);
  if (next !== held) setHeld(next);
  return next.placed.flatMap((id) => open.find((s) => s.id === id) ?? []);
}

/** Gives the keyboard to the view when what has it in `at` is hidden, as it does when that leaves the page. */
export function useLeavesFocus(at: RefObject<HTMLElement | null>, hidden: boolean): void {
  useLayoutEffect(() => {
    if (hidden && at.current?.contains(document.activeElement))
      at.current.closest("main")?.focus({ preventScroll: true });
  }, [at, hidden]);
}
