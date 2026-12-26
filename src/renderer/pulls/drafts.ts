// Your draft comments on teammates' pull requests (plan M3 T2), kept in the page's own storage (../review/kept.ts).
// Only you see them until Post sends them.

import type { PostComment, PostSettle, SentReview } from "@moonvane/azure-devops/protocol";
import { type DraftComment, isDraftComment } from "../review/comments.js";
import { readLists, writeList } from "../review/kept.js";

/**
 * A draft with the source commit it was written on: after a push its line may hold other code. With `thread`, it is a
 * reply in that teammate's thread (T3b), and its path and line are the thread's.
 */
export type PullDraft = DraftComment & { head: string | null; thread?: number };

/** What a pull request's drafts are kept under. */
export const draftsKey = (p: { organization: string; repositoryId: string; id: number }) =>
  `${p.organization}/${p.repositoryId}/${p.id}`;

const STORE = "kladler.pullDrafts";

const isDraft = (v: unknown): v is PullDraft => {
  if (!isDraftComment(v)) return false;
  const { head, thread } = v as DraftComment & Record<string, unknown>;
  return (typeof head === "string" || head === null) && (thread === undefined || typeof thread === "number");
};

/** The threads you resolved or marked won't fix (TT2), kept until Post sends them like your comments. */
const SETTLES = "kladler.pullSettles";

const isSettle = (v: unknown): v is PostSettle => {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return typeof s.thread === "number" && (s.status === "fixed" || s.status === "wontFix");
};

const listeners = new Set<() => void>();

/** Calls `fn` after each change to what is kept here; returns its unsubscribe. */
export function onDrafts(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function write<T>(store: string, is: (v: unknown) => v is T, key: string, list: T[]): void {
  writeList(store, is, key, list);
  for (const fn of listeners) fn();
}

/** The drafts on one pull request, by its key; throws when the saved drafts can't be read. */
export function readDrafts(key: string): PullDraft[] {
  return readLists(STORE, isDraft)[key] ?? [];
}

/** Keeps the drafts on one pull request; none forgets it. Throws when the page's storage refuses them. */
export function writeDrafts(key: string, drafts: PullDraft[]): void {
  write(STORE, isDraft, key, drafts);
}

/** The thread states waiting for Post on one pull request; throws when they can't be read. */
export function readSettles(key: string): PostSettle[] {
  return readLists(SETTLES, isSettle)[key] ?? [];
}

/** Keeps the thread states waiting for Post on one pull request. Throws when the page's storage refuses them. */
export function writeSettles(key: string, settles: PostSettle[]): void {
  write(SETTLES, isSettle, key, settles);
}

/** The context rail's ticked checks (RX11), kept with the drafts so a reload keeps them; each is its chapter and item. */
const CHECKS = "kladler.pullChecks";

const isText = (v: unknown): v is string => typeof v === "string";

/** The checks ticked on one pull request; throws when they can't be read. */
export function readChecks(key: string): string[] {
  return readLists(CHECKS, isText)[key] ?? [];
}

/** Keeps the checks ticked on one pull request. Throws when the page's storage refuses them. */
export function writeChecks(key: string, checks: string[]): void {
  write(CHECKS, isText, key, checks);
}

/** Why a post that was cut off may have sent more than was put away, by pull request; Finish review says it. */
const UNSURE = "moonvane.pullUnsure";

/** What Finish review has to say before you post again, or null; throws when it can't be read. */
export function readUnsure(key: string): string | null {
  return readLists(UNSURE, isText)[key]?.[0] ?? null;
}

/** Keeps what Finish review has to say, or forgets it. Throws when the page's storage refuses it. */
export function writeUnsure(key: string, text: string | null): void {
  write(UNSURE, isText, key, text === null ? [] : [text]);
}

const isSame = (d: PullDraft, c: PostComment) =>
  d.path === c.path &&
  d.line === c.line &&
  d.end === c.end &&
  d.removed === c.removed &&
  d.text === c.text &&
  d.thread === c.thread &&
  d.part?.from === c.part?.from &&
  d.part?.to === c.part?.to;

/** Drops the drafts and thread states that a post sent before MoonVane closed. Throws when they can't be kept without. */
export function putAway(reviews: readonly SentReview[]): void {
  for (const { pull, comments, settles, unsure } of reviews) {
    const key = draftsKey(pull);
    const drafts = readDrafts(key);
    for (const c of comments) {
      const at = drafts.findIndex((d) => isSame(d, c));
      if (at >= 0) drafts.splice(at, 1);
    }
    writeDrafts(key, drafts);
    writeSettles(
      key,
      readSettles(key).filter((s) => !settles.some((gone) => gone.thread === s.thread)),
    );
    writeUnsure(key, unsure);
  }
}
