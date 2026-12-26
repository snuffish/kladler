// Merging your own pull request in Azure DevOps (plan PL12, decision 0061). Nothing calls it but Merge in the dialog
// that says what will happen. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson, type Json, type PullRef, pullUrl, send } from "./get.js";

/** What you chose in the merge dialog, and the commit you saw when you chose it. */
export type MergeAsk = {
  head: string;
  squash: boolean;
  deleteBranch: boolean;
  closeTasks: boolean;
  /** Specific work item ids to close after merge (used instead of Azure DevOps' all-or-nothing transitionWorkItems). */
  closeIds?: number[];
};

/** `merging`: Azure DevOps took it and is still at it, so a later sync says how it went. */
export type MergeState = "merged" | "merging";

/** The merge statuses that mean a merge Azure DevOps took came to nothing, for when it gives no reason of its own. */
const STOPPED: Record<string, string> = {
  conflicts: "it conflicts with the target branch",
  rejectedByPolicy: "a branch policy blocks it",
  failure: "the merge failed",
};

const LOOK_FOR_MS = 10_000;
const BETWEEN_LOOKS_MS = 1000;

const urlOf = (ref: PullRef) => `${pullUrl(ref)}?api-version=7.1`;
const whyOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Merges the pull request at `ask.head`, then looks until Azure DevOps says how it went, since it answers before the
 * merge is done. Sends the merge at most once, and nothing when the branch has moved. Throws with why, and whether it
 * was merged as far as Azure DevOps says.
 */
export async function mergePull(ref: PullRef, ask: MergeAsk, auth: string, fetcher: typeof fetch): Promise<MergeState> {
  const before = await stillAsSeen(ref, ask.head, auth, fetcher);
  let status = 0;
  const noted: typeof fetch = async (...asked) => {
    const res = await fetcher(...asked);
    status = res.status;
    return res;
  };
  try {
    await send(urlOf(ref), auth, noted, {
      method: "PATCH",
      body: {
        status: "completed",
        lastMergeSourceCommit: { commitId: ask.head },
        completionOptions: {
          mergeStrategy: ask.squash ? "squash" : "noFastForward",
          deleteSourceBranch: ask.deleteBranch,
          transitionWorkItems: ask.closeIds !== undefined ? false : ask.closeTasks,
          bypassPolicy: false,
        },
      },
    });
  } catch (err) {
    if (err instanceof DevOpsRefused && status < 500)
      throw new Error(`${err.message.replace(/\.$/, "")}. !${ref.id} wasn't merged.`);
    // With no answer, or a server error, it may have been merged all the same. It isn't sent again.
    return outcome(ref, before, whyOf(err), auth, fetcher);
  }
  return outcome(ref, before, null, auth, fetcher);
}

/** Throws unless the pull request is open at the commit you saw; its merge status. */
async function stillAsSeen(ref: PullRef, head: string, auth: string, fetcher: typeof fetch): Promise<unknown> {
  const now = await getJson(urlOf(ref), auth, fetcher).catch((err: unknown) => {
    throw new Error(`${whyOf(err)}: !${ref.id} wasn't merged.`);
  });
  if (now.status === "completed") throw new Error(`!${ref.id} is already merged.`);
  if (now.status === "abandoned") throw new Error(`!${ref.id} is abandoned, so it wasn't merged.`);
  // Microsoft doesn't document that Azure DevOps checks the commit it is sent, so it is compared here too.
  if (!isObject(now.lastMergeSourceCommit) || now.lastMergeSourceCommit.commitId !== head)
    throw new Error(
      `The branch has a new push you haven't seen, so !${ref.id} wasn't merged. Look at it, then merge again.`,
    );
  return now.mergeStatus;
}

/** Why Azure DevOps stopped a merge it took; null when this look doesn't say it did. */
function stoppedWhy(now: Json): string | null {
  const why = now.status === "active" ? STOPPED[String(now.mergeStatus)] : undefined;
  if (!why) return null;
  return typeof now.mergeFailureMessage === "string" && now.mergeFailureMessage ? now.mergeFailureMessage : why;
}

/**
 * Whether this look says the merge is done; throws when it came to nothing. The status an earlier merge was stopped
 * with (`before`) stays until Azure DevOps gets to this one, so only the `last` look believes it.
 */
function isMerged(now: Json, id: number, before: unknown, last: boolean): boolean {
  if (now.status === "abandoned") throw new Error(`!${id} is abandoned, so it wasn't merged.`);
  const stopped = stoppedWhy(now);
  if (stopped && (last || now.mergeStatus !== before))
    throw new Error(`Azure DevOps stopped the merge: ${stopped}. !${id} wasn't merged.`);
  return now.status === "completed" && now.mergeStatus === "succeeded";
}

/**
 * How a merge that was sent went. `before` is the merge status it had until then, and `lost` why Azure DevOps' answer
 * to the merge says nothing, or null when it took it.
 */
async function outcome(
  ref: PullRef,
  before: unknown,
  lost: string | null,
  auth: string,
  fetcher: typeof fetch,
): Promise<MergeState> {
  const until = Date.now() + LOOK_FOR_MS;
  for (;;) {
    const now = await getJson(urlOf(ref), auth, fetcher).catch(whyOf);
    const last = Date.now() >= until;
    if (typeof now !== "string" && isMerged(now, ref.id, before, last)) return "merged";
    if (last) return unfinished(now, ref.id, lost);
    await new Promise((resolve) => setTimeout(resolve, BETWEEN_LOOKS_MS));
  }
}

/** What the last look leaves to say when the merge isn't done: `now` is the pull request, or why it couldn't be read. */
function unfinished(now: Json | string, id: number, lost: string | null): MergeState {
  if (typeof now === "string") {
    const what = lost ? "It may have been merged" : "Azure DevOps took the merge, but how it went couldn't be read";
    throw new Error(`${lost ?? now}: ${what}. Check !${id} before merging again.`);
  }
  if (lost && now.status !== "completed")
    throw new Error(`${lost}: !${id} is still open. Check it before merging again.`);
  return "merging";
}

/** The window's merge, checked where it enters main: the commit you saw and your choices. */
export function mergeOf(value: unknown): MergeAsk {
  const { head, squash, deleteBranch, closeTasks, closeIds } = (
    typeof value === "object" && value !== null ? value : {}
  ) as Record<string, unknown>;
  if (
    typeof head !== "string" ||
    !/^[0-9a-f]{40,64}$/.test(head) ||
    typeof squash !== "boolean" ||
    typeof deleteBranch !== "boolean" ||
    typeof closeTasks !== "boolean" ||
    (closeIds !== undefined &&
      (!Array.isArray(closeIds) || !closeIds.every((n) => typeof n === "number" && Number.isSafeInteger(n) && n > 0)))
  )
    throw new Error("A merge needs the commit you saw and whether to squash, delete the branch and close its tasks");
  const ids = Array.isArray(closeIds) ? [...new Set(closeIds as number[])] : undefined;
  return { head, squash, deleteBranch, closeTasks, ...(ids !== undefined && { closeIds: ids }) };
}
