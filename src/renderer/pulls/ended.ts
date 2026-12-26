// What happens to a review session once its pull request is over, or no longer asks you (RS4): it is archived, unless
// drafts that never went out are still kept, which only you may drop.

import type { PullEnd } from "@moonvane/azure-devops/protocol";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { draftsKey, readDrafts, readSettles, writeChecks, writeDrafts, writeSettles, writeUnsure } from "./drafts.js";

type Pull = Parameters<typeof draftsKey>[0];

const SAID: Record<PullEnd, string> = {
  completed: "was completed",
  abandoned: "was abandoned",
  left: "no longer asks you for a review",
};

/** "was completed", after the pull request's name. */
export const endWords = (end: PullEnd) => SAID[end];

/** What on `pull` was never sent, a line each: comments, replies and settled threads; null when they can't be read. */
export function unsentOf(pull: Pull): { where: string; said: string }[] | null {
  try {
    const key = draftsKey(pull);
    return [
      ...readDrafts(key).map((d) => ({ where: `${d.path}:${d.line}`, said: d.text })),
      ...readSettles(key).map((s) => ({
        where: `thread ${s.thread}`,
        said: s.status === "fixed" ? "Resolved" : "Won't fix",
      })),
    ];
  } catch {
    // Not a failure to show here: the review stays, and says that its drafts can't be read.
    return null;
  }
}

/** Drops everything kept on `pull`: its drafts, settled threads and ticked checks. Throws when they can't be. */
export function forget(pull: Pull): void {
  const key = draftsKey(pull);
  writeDrafts(key, []);
  writeSettles(key, []);
  writeChecks(key, []);
  writeUnsure(key, null);
}

/**
 * The reviews to archive by themselves: their pull requests ended, nothing of yours was left unsent, and Claude isn't
 * in the middle of an answer. Your own pull request's session never goes by itself: it can hold work on other branches,
 * or a message you are typing.
 */
export const spent = (sessions: readonly { info: SessionInfo; ring: RingState }[]) =>
  sessions.flatMap(({ info, ring }) =>
    info.ended && info.pull && ring === "idle" && unsentOf(info.pull)?.length === 0 ? [info] : [],
  );
