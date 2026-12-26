// Where a comment's lines are after a newer push: a review is written on one push and posted on another when someone
// pushed in between, and a line number alone would put it on other code.

import type { FileDiff } from "@moonvane/core/diff";
import { type PushRange, placedOn, pullDiff } from "./diff.js";
import type { PullRef } from "./get.js";
import { commitsAt, pushesOf } from "./iterations.js";
import type { PostComment, PostReview } from "./post.js";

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

/**
 * What was pushed since a review was written: the latest push's commit, who made it, the commits' subject lines, the
 * pushes to compare, and where each comment lands, in the order they were sent (null: its line changed or is gone).
 */
export type Newer = { head: string; by: string; commits: string[]; range: PushRange; landings: (Lines | null)[] };

/**
 * A review's comments, each tied to the push it was written on, and what was pushed since the oldest of those and the
 * one the window shows; null when that is nothing. `repo` is the cache repository for the files' blobs.
 */
export async function placeReview(
  ref: PullRef,
  { comments, read }: Pick<PostReview, "comments" | "read">,
  auth: string,
  fetcher: typeof fetch,
  repo: string,
): Promise<{ comments: PostComment[]; newer: Newer | null }> {
  if (read === undefined && comments.every((c) => c.thread !== undefined)) return { comments, newer: null };
  const pushes = await pushesOf(ref, auth, fetcher);
  const last = pushes.at(-1);
  if (!last) throw new Error(`Pull request ${ref.id} has no iterations yet`);
  const pushAt = (head: string | undefined) => {
    const push = head === undefined ? last : pushes.findLast((p) => p.head === head);
    if (!push) throw new Error("Azure DevOps doesn't list the push you reviewed yet. Try again in a moment");
    return push.id;
  };
  const written = comments.map((c) => (c.thread === undefined ? pushAt(c.head) : last.id));
  const placed = [...comments];
  const landings: (Lines | null)[] = [...comments];
  for (const push of new Set(written)) {
    const its = [...comments.entries()].filter(([i]) => written[i] === push);
    const on = await placedOn(
      ref,
      push,
      its.map(([, c]) => c),
      auth,
      fetcher,
      repo,
    );
    const files = push === last.id ? [] : await pullDiff(ref, { from: push, to: last.id }, auth, fetcher, repo);
    for (const [n, [at, c]] of its.entries()) {
      placed[at] = on[n] ?? c;
      // A removed line is the target branch's, which a push leaves as it is.
      landings[at] = c.removed ? c : landingOf(files, c);
    }
  }
  const since = Math.min(pushAt(read), ...written);
  if (since === last.id) return { comments: placed, newer: null };
  const before = new Set((await commitsAt(ref, since, auth, fetcher)).map((c) => c.id));
  const commits = (await commitsAt(ref, last.id, auth, fetcher)).filter((c) => !before.has(c.id));
  return {
    comments: placed,
    newer: {
      head: last.head,
      by: last.by ?? "Someone",
      commits: commits.map((c) => c.message),
      range: { from: since, to: last.id },
      landings: landings.map(
        (l) => l && { path: l.path, line: l.line, ...(l.end === undefined ? {} : { end: l.end }) },
      ),
    },
  };
}
