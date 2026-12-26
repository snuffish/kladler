import { Fragment, type RefObject, useEffect, useState } from "react";
import { chapterName, type Row } from "./tree.js";

/**
 * Which rows the line over the list names, `scrolled` pixels down rows of one `height`: what holds the first row under
 * the line, outermost first. None before more than half of the outermost has gone, so the line covers what has scrolled
 * away and not what is still to read.
 */
export function namedOver(rows: readonly Row[], scrolled: number, height: number): number[] {
  const first = Math.min(rows.length - 1, Math.floor(scrolled / height) + 1);
  const over: number[] = [];
  let depth = rows[first]?.depth ?? 0;
  for (let i = first - 1; i >= 0 && depth > 0; i--) {
    const above = rows[i]?.depth ?? 0;
    if (above >= depth) continue;
    depth = above;
    over.unshift(i);
  }
  return over[0] !== undefined && (over[0] + 0.5) * height < scrolled ? over : [];
}

function labelOf(row: Row): string {
  if (row.kind === "folder") return row.folder.name;
  if (row.kind === "whose") return row.title;
  return row.kind === "chapter" ? chapterName(row) : "Generated";
}

/** The box the list scrolls in, its rows' height and the room over the first one. */
function measure(list: HTMLElement | null) {
  const box = list?.parentElement;
  if (!list || !box) return null;
  const css = getComputedStyle(list);
  const height = Number.parseFloat(css.getPropertyValue("--diff-head"));
  return { box, height, pad: Number.parseFloat(css.paddingTop) };
}

/**
 * The open folders that scrolled away over a review's file list, in one line that covers their place (board FT-scrolled).
 * A press on one scrolls to its row and leaves the focus where it is: the line is the pointer's, as the keys can go to
 * the rows themselves. It reckons with the rows' height, so they needn't be drawn.
 */
export function ScrolledPath({ rows, list }: { rows: readonly Row[]; list: RefObject<HTMLElement | null> }) {
  const [named, setNamed] = useState<{ rows: readonly Row[]; over: number[] }>({ rows, over: [] });
  // Not a layout effect: the list comes after this line, so its ref isn't there yet.
  useEffect(() => {
    const box = list.current?.parentElement;
    const look = () => {
      const at = measure(list.current);
      const over = at ? namedOver(rows, at.box.scrollTop - at.pad, at.height) : [];
      setNamed((was) => (was.rows === rows && was.over.join() === over.join() ? was : { rows, over }));
    };
    look();
    box?.addEventListener("scroll", look, { passive: true });
    return () => box?.removeEventListener("scroll", look);
  }, [rows, list]);
  const goTo = (i: number, depth: number) => {
    const at = measure(list.current);
    // Just under the line, which still names what this row is in.
    if (at) at.box.scrollTop = i * at.height + (depth > 0 ? at.pad - at.height : 0);
  };
  const over = named.over.flatMap((i) => {
    const row = named.rows[i];
    return row ? [{ i, row, label: labelOf(row) }] : [];
  });
  if (over.length === 0) return null;
  return (
    // A press beside a name keeps the focus too: a narrow window's file panel closes when it loses it.
    <nav className="kd-tree-over" aria-label="Folders scrolled away" onMouseDown={(e) => e.preventDefault()}>
      {over.map(({ i, row, label }, n) => (
        <Fragment key={row.id}>
          {n > 0 && <span aria-hidden="true">›</span>}
          <button type="button" tabIndex={-1} title={`Go to ${label}`} onClick={() => goTo(i, row.depth)}>
            {label}
          </button>
        </Fragment>
      ))}
    </nav>
  );
}
