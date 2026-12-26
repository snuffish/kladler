// Which surfaces the stage keeps in the page while another is shown. A drawing with code starts over once its frame leaves
// the page, with what the user set in it, so a surface that has one stays, unseen.

import type { SurfaceSnapshotItem } from "@moonvane/core";
import type { DslNode } from "@moonvane/dsl";
import { useState } from "react";

/** Each drawing is a process of some 80 MB. */
const MOST_HELD = 4;

const hasCode = (node: DslNode): boolean => node.kind === "sandbox" || node.children.some(hasCode);
export const holdsCode = (item: SurfaceSnapshotItem): boolean => hasCode(item.surface);

/** Ids by when they came to the page, and by when they were last shown, newest first. */
type Held = { placed: readonly string[]; shown: readonly string[] };

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

function hold(held: Held, open: readonly SurfaceSnapshotItem[], showing: string | null): Held {
  const keeps = new Set(open.filter((s) => s.id === showing || holdsCode(s)).map((s) => s.id));
  const recent = showing === null ? held.shown : [showing, ...held.shown.filter((id) => id !== showing)];
  const shown = recent.filter((id) => keeps.has(id)).slice(0, MOST_HELD);
  const placed = [...new Set([...held.placed, ...shown])].filter((id) => shown.includes(id));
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
