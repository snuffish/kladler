// Where a comment's lines are after a newer push: a review is written on one push and posted on another when someone
// pushed in between, and a line number alone would put it on other code.

import type { FileDiff } from "@moonvane/core/diff";

/** The lines a comment is on, on the new side. */
export type Lines = { path: string; line: number; end?: number };

/** The line's number after `file`'s changes, or null when they changed the line or took it away. */
function lineAfter(file: FileDiff, line: number): number | null {
  let moved = 0;
  for (const h of file.hunks) {
    // Git gives a hunk without old lines the number of the line before it, which stays where it is.
    if (line < h.oldStart || (h.oldLines === 0 && line === h.oldStart)) break;
    if (line < h.oldStart + h.oldLines) return h.lines.find((l) => l.old === line)?.new ?? null;
    moved += h.newLines - h.oldLines;
  }
  return line + moved;
}

/**
 * Where `at` is after the pushes `files` tell of (the diff from the push it was written on to the latest), in a renamed
 * file too. Null when one of its lines changed or is gone, or when something was put between them.
 */
export function landingOf(files: readonly FileDiff[], at: Lines): Lines | null {
  const file = files.find((f) => f.status !== "added" && (f.oldPath ?? f.path) === at.path);
  if (!file) return at;
  if (file.status === "deleted" || file.binary) return null;
  const last = at.end ?? at.line;
  const first = lineAfter(file, at.line);
  if (first === null) return null;
  for (let line = at.line + 1; line <= last; line += 1)
    if (lineAfter(file, line) !== first + line - at.line) return null;
  return { path: file.path, line: first, ...(at.end === undefined ? {} : { end: first + last - at.line }) };
}
