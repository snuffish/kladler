// A teammate's pull request's pushes (plan M3 IT1): each iteration Azure DevOps keeps, with who pushed it and when,
// its commits and how many files it changed, for the review's Iterations tab. No Electron import: main passes `fetch`.

import { isObject } from "@moonvane/core/json-file";
import type { PushRange } from "./diff.js";
import { getJson, iterationChanges, type Json, listIterations, type PullRef, pullUrl } from "./get.js";

/** One push to the pull request, oldest is 1. `reviewed`: the one whose head your vote was on. */
export type PullIteration = {
  id: number;
  author: string;
  created: string;
  /** The source branch's commit at this push. */
  head: string;
  /** The commits this push brought, without those of the pushes before it. */
  commits: { id: string; message: string }[];
  /** Files this push changed since the one before it (the first: since the target branch). */
  files: number;
  /** Their paths, without the leading slash (plan M3 PC1: a thread on one of them changed since it was written). */
  paths: string[];
  reviewed: boolean;
};

const list = (data: Json, key: string) => (Array.isArray(data[key]) ? (data[key] as unknown[]).filter(isObject) : []);

/** A commit's first line: what the board lists. */
const subjectOf = (comment: unknown) => (typeof comment === "string" ? (comment.split("\n")[0] ?? "") : "");

/**
 * Whether `to` is the pull request's latest push (plan M3 PC3): MoonVane's worktree holds only the latest, so Claude can
 * read no other.
 */
export async function isLatestPush(ref: PullRef, to: number, auth: string, fetcher: typeof fetch) {
  const iterations = await listIterations(ref, auth, fetcher);
  return iterations.at(-1)?.id === to;
}

/** The source branch's commit at a push; empty when Azure DevOps doesn't say. */
const headOf = (it: Json) =>
  isObject(it.sourceRefCommit) && typeof it.sourceRefCommit.commitId === "string" ? it.sourceRefCommit.commitId : "";

/** Who pushed it; null when Azure DevOps doesn't say. */
const authorOf = (it: Json) =>
  isObject(it.author) && typeof it.author.displayName === "string" ? it.author.displayName : null;

/** When it was pushed (ISO); null when Azure DevOps doesn't say. */
const createdOf = (it: Json) => (typeof it.createdDate === "string" ? it.createdDate : null);

/** The pull request's pushes, oldest first, without their commits and files. */
export async function pushesOf(ref: PullRef, auth: string, fetcher: typeof fetch) {
  return (await listIterations(ref, auth, fetcher)).flatMap((it) =>
    typeof it.id === "number" ? [{ id: it.id, head: headOf(it), by: authorOf(it), at: createdOf(it) }] : [],
  );
}

/** Every commit the pull request has at a push, also those of the pushes before it. */
export async function commitsAt(ref: PullRef, iteration: number, auth: string, fetcher: typeof fetch) {
  const url = `${pullUrl(ref)}/iterations/${iteration}/commits?api-version=7.1`;
  return list(await getJson(url, auth, fetcher), "value")
    .filter((c) => typeof c.commitId === "string")
    .map((c) => ({ id: String(c.commitId), message: subjectOf(c.comment) }));
}

/**
 * The pushes since the commit `since`, as a range up to the latest, with who made that one and when; the latest alone
 * when no push was at `since`. Null while the latest isn't at `head`, where the inbox has the pull request.
 */
export async function pushesSince(
  ref: PullRef,
  since: string,
  head: string,
  auth: string,
  fetcher: typeof fetch,
): Promise<{ range: PushRange; by: string | null; at: string | null } | null> {
  const pushes = await pushesOf(ref, auth, fetcher);
  const last = pushes.at(-1);
  if (last?.head !== head) return null;
  const from = pushes.findLast((p) => p.head === since)?.id ?? last.id - 1;
  return { range: { from, to: last.id }, by: last.by, at: last.at };
}

/** The pull request's pushes, oldest first; `reviewedHead` is the head your vote was on, if you voted. */
export async function pullIterations(
  ref: PullRef,
  reviewedHead: string | null,
  auth: string,
  fetcher: typeof fetch,
): Promise<PullIteration[]> {
  const base = pullUrl(ref);
  const iterations = await listIterations(ref, auth, fetcher);
  const read: PullIteration[] = [];
  // Azure DevOps answers with every commit the pull request has at an iteration, also those pushed before it.
  const before = new Set<string>();
  for (const it of iterations) {
    if (typeof it.id !== "number") continue;
    const id = it.id;
    const head = headOf(it);
    const commits = list(await getJson(`${base}/iterations/${id}/commits?api-version=7.1`, auth, fetcher), "value")
      .filter((c) => typeof c.commitId === "string")
      .map((c) => ({ id: String(c.commitId), message: subjectOf(c.comment) }))
      .filter((c) => !before.has(c.id));
    for (const c of commits) before.add(c.id);
    const paths = (await iterationChanges(ref, id, id - 1, auth, fetcher)).map((c) => c.path.replace(/^\//, ""));
    read.push({
      id,
      author: authorOf(it) ?? "Someone",
      created: createdOf(it) ?? "",
      head,
      commits,
      files: paths.length,
      paths,
      reviewed: reviewedHead !== null && head === reviewedHead,
    });
  }
  return read;
}
