// Posting to Azure DevOps: a review of a teammate's pull request (plan M3, slice 3), each draft comment as a thread on
// its line, then the vote; and your reply in a reviewer's thread on your own (plan M6, YP2). Beside merge.ts, the only
// module that writes to Azure DevOps; nothing calls it but the user's Post or Reply. No Electron import: main passes
// `fetch` in.

import { DevOpsRefused, type PullRef, pullUrl, send } from "./get.js";
import type { Newer } from "./landing.js";

/** The votes Post offers, as Azure DevOps numbers them. None is picked for the user. */
export const VOTES = { approve: 10, suggestions: 5, wait: -5, reject: -10 } as const;
export type PostVote = keyof typeof VOTES;

/**
 * A draft comment on one line, or with `end` on every line from `line` to it: the new side's numbers, or the old
 * side's for removed lines. With `thread`, it is a reply in that teammate's thread instead (T3b), and its path and line
 * only say where the thread is. With `part`, the thread is on those characters only, from one of its first line up to one
 * of its last, counted from 0. Main sets `endOffset` before posting: the position after its last line's last character,
 * from `placedOn`, and `on`, the push the comment is tied to. `head` is that push's commit, as the window knows it;
 * without one it goes on the latest.
 */
export type PostComment = {
  path: string;
  line: number;
  end?: number;
  removed: boolean;
  text: string;
  part?: { from: number; to: number };
  thread?: number;
  head?: string;
  endOffset?: number;
  on?: { iteration: number; trackingId: number };
};

/** A teammate's thread to settle on Post (plan M3 TT2): resolved, or won't fix. */
export type PostSettle = { thread: number; status: "fixed" | "wontFix" };
/** The states Post can settle a thread in, as Azure DevOps numbers them. */
const SETTLED = { fixed: 2, wontFix: 3 } as const;

/**
 * A post that stopped partway: the first `posted` comments and `settled` thread states are in Azure DevOps and the ones
 * after the next are not. `unsure`: Azure DevOps never answered the request that stopped it, so that one (or the vote)
 * may be there too.
 */
export class PostError extends Error {
  constructor(
    message: string,
    readonly posted: number,
    readonly unsure: boolean,
    readonly settled: number,
  ) {
    super(message);
  }
}

/** Azure DevOps' thread status for a new comment that wants an answer. */
const ACTIVE = 1;

/**
 * A new thread on the comment's lines; removed lines are on the left (old) side. Azure DevOps marks the characters
 * between the two offsets, so a thread that ends at offset 1 leaves its last line unmarked (issue 906).
 */
function threadOf(c: PostComment) {
  const start = { line: c.line, offset: (c.part?.from ?? 0) + 1 };
  const end = { line: c.end ?? c.line, offset: c.part ? c.part.to + 1 : (c.endOffset ?? 1) };
  const side = c.removed ? { leftFileStart: start, leftFileEnd: end } : { rightFileStart: start, rightFileEnd: end };
  return {
    comments: [{ parentCommentId: 0, content: c.text.trim(), commentType: 1 }],
    status: ACTIVE,
    threadContext: { filePath: `/${c.path}`, ...side },
    // Without it the thread is on the latest push by its number alone, so on other code when that push moved the line.
    ...(c.on && {
      pullRequestThreadContext: {
        iterationContext: { firstComparingIteration: c.on.iteration, secondComparingIteration: c.on.iteration },
        changeTrackingId: c.on.trackingId,
      },
    }),
  };
}

/**
 * A reply in an existing thread, at the thread's own level (parent 0) rather than under its first comment, which may
 * have been deleted.
 */
const replyOf = (c: PostComment) => ({ parentCommentId: 0, content: c.text.trim(), commentType: 1 });

/**
 * Posts `comments` in order (a reply into its thread, the rest as new threads), then each thread state in `settles`,
 * then `vote` as `reviewerId` (the signed-in user's Azure DevOps id). Throws `PostError` with how many comments and
 * states surely went out if one fails, so the caller keeps only the rest as drafts; when Azure DevOps didn't answer, it
 * says so, since the next one may be there too. `onSent` hears how many are there after each, before the next goes.
 */
export async function postReview(
  ref: PullRef,
  reviewerId: string,
  comments: readonly PostComment[],
  settles: readonly PostSettle[],
  vote: PostVote,
  auth: string,
  fetcher: typeof fetch,
  onSent: (posted: number, settled: number) => Promise<void> = async () => undefined,
): Promise<void> {
  const base = pullUrl(ref);
  let posted = 0;
  let settled = 0;
  try {
    for (const c of comments) {
      if (c.thread === undefined)
        await send(`${base}/threads?api-version=7.1`, auth, fetcher, { method: "POST", body: threadOf(c) });
      else
        await send(`${base}/threads/${c.thread}/comments?api-version=7.1`, auth, fetcher, {
          method: "POST",
          body: replyOf(c),
        });
      posted++;
      await onSent(posted, settled);
    }
    for (const s of settles) {
      await send(`${base}/threads/${s.thread}?api-version=7.1`, auth, fetcher, {
        method: "PATCH",
        body: { status: SETTLED[s.status] },
      });
      settled++;
      await onSent(posted, settled);
    }
    await send(`${base}/reviewers/${encodeURIComponent(reviewerId)}?api-version=7.1`, auth, fetcher, {
      method: "PUT",
      body: { vote: VOTES[vote] },
    });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    const unsure = !(err instanceof DevOpsRefused);
    throw new PostError(
      `${why}: ${stoppedAt(posted, comments.length, settled, settles.length, unsure)}.`,
      posted,
      unsure,
      settled,
    );
  }
}

/** What a post sends next, once `posted` comments and `settled` thread states are there: "comment 3 of 4". */
export function stepOf(posted: number, comments: number, settled: number, settles: number): string {
  if (posted < comments) return `comment ${posted + 1} of ${comments}`;
  return settled < settles ? `thread state ${settled + 1} of ${settles}` : "the vote";
}

/** What a post that stopped left undone, or may have done when Azure DevOps didn't answer. */
function stoppedAt(posted: number, comments: number, settled: number, settles: number, unsure: boolean): string {
  if (unsure)
    return `Azure DevOps didn't answer, so ${stepOf(posted, comments, settled, settles)} may have been posted. Check the pull request before posting again`;
  const states = settles > 0 ? ", the thread states" : "";
  if (posted < comments) return `${comments - posted} of ${comments} comments${states} and the vote weren't posted`;
  if (settled < settles) return `${settles - settled} of ${settles} thread states and the vote weren't posted`;
  return "the vote wasn't posted";
}

/**
 * How a Post went, for the window: how many comments and thread states are in Azure DevOps, and why it stopped if it
 * did. With `newer`, nothing went out: someone pushed since you read, and a post that says it has seen that push goes.
 */
export type PostOutcome = { posted: number; settled: number; error: string | null; unsure: boolean; newer?: Newer };

/** The push the window shows (`read`), and the newer one it told you of (`seen`), if any, each by its commit. */
export type PostAt = { read?: string; seen?: string };

/** Your review as the window sends it. */
export type PostReview = PostAt & { comments: PostComment[]; settles: PostSettle[]; vote: PostVote };

const isVote = (v: unknown): v is PostVote => typeof v === "string" && Object.hasOwn(VOTES, v);

/**
 * The window's Post, checked where it enters main: the comments to post, the thread states, and the vote. Throws on
 * anything else.
 */
export function postOf(value: unknown): PostReview {
  const { comments, settles, vote, read, seen } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (!isVote(vote)) throw new Error(`A vote is one of ${Object.keys(VOTES).join(", ")}`);
  if (!Array.isArray(comments)) throw new Error("Post needs its comments as a list");
  if (!Array.isArray(settles)) throw new Error("Post needs its thread states as a list");
  return {
    vote,
    comments: comments.map(commentOf),
    settles: settles.map(settleOf),
    ...commitIn("read", read),
    ...commitIn("seen", seen),
  };
}

/** A push's commit under its name, checked; nothing when the window doesn't know it. */
function commitIn<Name extends string>(name: Name, value: unknown): { [N in Name]?: string } {
  if (value === undefined) return {};
  if (typeof value !== "string" || value === "") throw new Error("A push to post on needs its commit");
  return { [name]: value } as { [N in Name]?: string };
}

/** One thread state to post, checked: a thread's id, and resolved or won't fix. */
export function settleOf(s: unknown): PostSettle {
  const { thread, status } = (typeof s === "object" && s !== null ? s : {}) as Record<string, unknown>;
  if (!(Number.isInteger(thread) && (thread as number) > 0 && (status === "fixed" || status === "wontFix")))
    throw new Error("A thread state to post needs its thread and fixed or wontFix");
  return { thread: thread as number, status };
}

/** The characters a comment is on, checked; on one line, at least one of them. */
function partOf(p: unknown, oneLine: boolean): { from: number; to: number } {
  const { from, to } = (typeof p === "object" && p !== null ? p : {}) as Record<string, unknown>;
  const placed = Number.isInteger(from) && (from as number) >= 0 && Number.isInteger(to) && (to as number) > 0;
  if (!placed || (oneLine && (to as number) <= (from as number)))
    throw new Error("A comment on part of its lines needs the characters it is on");
  return { from: from as number, to: to as number };
}

/** One comment to post, checked: a reply needs its thread and text; a new thread needs its file, line and side too. */
export function commentOf(c: unknown): PostComment {
  const { path, line, end, removed, text, part, thread, head } = (
    typeof c === "object" && c !== null ? c : {}
  ) as Record<string, unknown>;
  const said = typeof text === "string" && text.trim() !== "";
  const where = typeof path === "string" && Number.isInteger(line) && typeof removed === "boolean";
  if (thread !== undefined) {
    if (!(said && where && Number.isInteger(thread) && (thread as number) > 0))
      throw new Error("A reply to post needs its thread and text");
    return {
      path: path as string,
      line: line as number,
      removed: removed as boolean,
      text: text as string,
      thread: thread as number,
    };
  }
  const range = end === undefined || (Number.isInteger(end) && (end as number) > (line as number));
  if (!(said && where && range && path !== "" && (line as number) > 0))
    throw new Error("A comment to post needs its file, line, side and text");
  return {
    path: path as string,
    line: line as number,
    ...(end === undefined ? {} : { end: end as number }),
    removed: removed as boolean,
    text: text as string,
    ...(part === undefined ? {} : { part: partOf(part, end === undefined) }),
    ...commitIn("head", head),
  };
}

/** Your reply in a reviewer's thread on your own pull request (plan M6, YP2), and whether it resolves the thread. */
export type PostReply = { thread: number; text: string; resolve: boolean };

/**
 * Posts `reply` into its thread, then marks the thread resolved if asked. Throws with what went out when it stops: the
 * reply is either surely posted, surely not, or unknown because Azure DevOps didn't answer.
 */
export async function postReply(ref: PullRef, reply: PostReply, auth: string, fetcher: typeof fetch): Promise<void> {
  const threadUrl = `${pullUrl(ref)}/threads/${reply.thread}`;
  let posted = false;
  try {
    const comment = { parentCommentId: 0, content: reply.text.trim(), commentType: 1 };
    await send(`${threadUrl}/comments?api-version=7.1`, auth, fetcher, { method: "POST", body: comment });
    posted = true;
    if (reply.resolve)
      await send(`${threadUrl}?api-version=7.1`, auth, fetcher, { method: "PATCH", body: { status: SETTLED.fixed } });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    const unsure = !(err instanceof DevOpsRefused);
    const what = !posted
      ? unsure
        ? "Azure DevOps didn't answer, so the reply may have been posted. Check the thread before posting again"
        : "the reply wasn't posted"
      : unsure
        ? "the reply was posted; Azure DevOps didn't answer whether the thread is resolved"
        : "the reply was posted, but the thread wasn't resolved";
    throw new Error(`${why}: ${what}.`);
  }
}

/** The window's reply, checked where it enters main: a thread, some text, and whether to resolve. */
export function readReply(value: unknown): PostReply {
  const { thread, text, resolve } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (!(Number.isInteger(thread) && (thread as number) > 0 && typeof text === "string" && text.trim() !== ""))
    throw new Error("A reply needs its thread and text");
  if (typeof resolve !== "boolean") throw new Error("A reply says whether it resolves its thread");
  return { thread: thread as number, text, resolve };
}

/**
 * Ask for re-review (plan M6, YP7): one new thread on the whole pull request that mentions each reviewer by id, so Azure
 * DevOps tells them, followed by your text. Throws with whether it went out when it fails.
 */
export async function postReReview(
  ref: PullRef,
  reviewers: readonly string[],
  text: string,
  auth: string,
  fetcher: typeof fetch,
): Promise<void> {
  const url = `${pullUrl(ref)}/threads?api-version=7.1`;
  const mentions = reviewers.map((id) => `@<${id}>`).join(" ");
  const content = mentions ? `${mentions} ${text.trim()}` : text.trim();
  try {
    await send(url, auth, fetcher, {
      method: "POST",
      body: { comments: [{ parentCommentId: 0, content, commentType: 1 }], status: ACTIVE },
    });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(
      err instanceof DevOpsRefused
        ? `${why}: the ask wasn't posted.`
        : `${why}: Azure DevOps didn't answer, so the ask may have been posted. Check the pull request before asking again.`,
    );
  }
}
