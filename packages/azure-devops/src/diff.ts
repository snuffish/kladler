// A teammate's pull request as the review view shows it (plan M3, R4): its latest iteration's changed files, their
// blobs fetched from Azure DevOps into a cache repository in the profile, and diffed as two git trees, so the view
// gets the same `FileDiff`s as a session's review. No Electron import: main passes `fetch` in.

import { blobLines, diffTrees, type FileDiff, hasBlob, storeBlob, treeOf } from "@moonvane/core/diff";
import { get, iterationChanges, latestIteration, type PullRef, repoUrl } from "./get.js";
import type { PostComment } from "./post.js";

/**
 * Two pushes to compare (plan M3 IT3): what changed from iteration `from` (0: the target branch) to iteration `to`.
 */
export type PushRange = { from: number; to: number };

/** The window's range, checked where it enters main: none, or two pushes with `from` before `to`. */
export function rangeOf(value: unknown): PushRange | null {
  if (value === undefined || value === null) return null;
  const { from, to } = (typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (!(Number.isInteger(from) && Number.isInteger(to) && (from as number) >= 0 && (to as number) > (from as number)))
    throw new Error("A range of pushes is two iterations, the first before the second");
  return { from: from as number, to: to as number };
}

/** One changed file: where it was and is, and its blob on each side (absent where it was added or deleted). */
type Change = {
  path: string;
  oldPath: string;
  blob: string | null;
  oldBlob: string | null;
  trackingId: number | null;
};

/**
 * The changes from one push to another, every page of them: by default the latest iteration's against the target
 * branch.
 */
async function changesOf(
  ref: PullRef,
  range: PushRange | null,
  auth: string,
  fetcher: typeof fetch,
): Promise<Change[]> {
  const { from, to: last } = range ?? { from: 0, to: (await latestIteration(ref, auth, fetcher)).id };
  const entries = await iterationChanges(ref, last, from, auth, fetcher);
  return entries.map((e) => {
    const deleted = e.changeType.includes("delete");
    const added = e.changeType.includes("add");
    return {
      // Azure DevOps paths start at the repository's root with a slash; git's don't.
      path: e.path.replace(/^\//, ""),
      oldPath: e.originalPath.replace(/^\//, ""),
      // Azure DevOps can send an object id in capitals; git names objects in lower case, and the hash check compares them.
      blob: !deleted && e.objectId ? e.objectId.toLowerCase() : null,
      oldBlob: !added && e.originalObjectId ? e.originalObjectId.toLowerCase() : null,
      trackingId: e.trackingId,
    };
  });
}

/** Fetches a blob into `repo` unless it is there, and checks it is the blob Azure DevOps named. */
async function fetchBlob(repoBase: string, blob: string, auth: string, fetcher: typeof fetch, repo: string) {
  if (await hasBlob(repo, blob)) return;
  const res = await get(`${repoBase}/blobs/${blob}?$format=octetstream&api-version=7.1`, auth, fetcher);
  const stored = await storeBlob(repo, Buffer.from(await res.arrayBuffer()));
  if (stored !== blob) throw new Error(`Azure DevOps sent other content for blob ${blob}`);
}

/**
 * The pull request's changes as the review view's files, all of them or from one push to another; `repo` is the cache
 * repository its blobs go into.
 */
export async function pullDiff(
  ref: PullRef,
  range: PushRange | null,
  auth: string,
  fetcher: typeof fetch,
  repo: string,
): Promise<FileDiff[]> {
  const repoBase = repoUrl(ref);
  const changes = await changesOf(ref, range, auth, fetcher);
  for (const c of changes) {
    for (const blob of [c.oldBlob, c.blob]) if (blob) await fetchBlob(repoBase, blob, auth, fetcher, repo);
  }
  const before = await treeOf(
    repo,
    changes.flatMap((c) => (c.oldBlob ? [{ path: c.oldPath, blob: c.oldBlob }] : [])),
  );
  const after = await treeOf(
    repo,
    changes.flatMap((c) => (c.blob ? [{ path: c.path, blob: c.blob }] : [])),
  );
  return diffTrees(repo, before, after);
}

/**
 * `comments` written on the push `iteration`, with what a new thread needs there: where its last line ends, for Azure
 * DevOps to mark that line whole, and the push itself, for it to move the thread along when a newer one moves its line.
 */
export async function placedOn(
  ref: PullRef,
  iteration: number,
  comments: readonly PostComment[],
  auth: string,
  fetcher: typeof fetch,
  repo: string,
): Promise<PostComment[]> {
  if (comments.every((c) => c.thread !== undefined)) return [...comments];
  const changes = await changesOf(ref, { from: 0, to: iteration }, auth, fetcher);
  const placed: PostComment[] = [];
  for (const c of comments) {
    const change = c.thread === undefined ? changes.find((x) => x.path === c.path) : undefined;
    const blob = c.removed ? change?.oldBlob : change?.blob;
    if (blob) await fetchBlob(repoUrl(ref), blob, auth, fetcher, repo);
    const endOffset = blob ? await endOf(repo, blob, c.end ?? c.line) : null;
    placed.push({
      ...c,
      ...(endOffset === null ? {} : { endOffset }),
      ...tieOf(iteration, change),
    });
  }
  return placed;
}

/** The push a comment on `change` is tied to; nothing for a file that push doesn't change. */
const tieOf = (iteration: number, change: Change | undefined): Pick<PostComment, "on"> =>
  change?.trackingId == null ? {} : { on: { iteration, trackingId: change.trackingId } };

/** The position after a line's last character; null when the blob has no such line. */
async function endOf(repo: string, blob: string, line: number): Promise<number | null> {
  const text = (await blobLines(repo, blob))[line - 1];
  // The \r of a Windows line end isn't part of the line.
  return text === undefined ? null : text.replace(/\r$/, "").length + 1;
}
