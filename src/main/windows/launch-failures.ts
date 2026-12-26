// What the banner says when a launch couldn't bring everything back.

import type { AppError } from "../app/error-banner.js";
import { withErrorId } from "../app/log.js";

/** Something a launch couldn't do: `session` is the one that didn't come back, null for anything else; `id` is in the log. */
export type LaunchFailure = { session: string | null; what: string; why: string; id: string };

/**
 * The banner for `failures`: how many sessions and each by its name, and anything else in its own words. One you
 * archived before it was back has no name any more and isn't told of; null when that leaves nothing.
 */
export function launchBanner(
  failures: readonly LaunchFailure[],
  { running, nameOf }: { running: boolean; nameOf: (session: string) => string | null },
): Omit<AppError, "id"> | null {
  const each = failures.flatMap(({ session, why, id }) => {
    const name = session === null ? null : nameOf(session);
    return name === null ? [] : [{ name, why: why.trim(), id }];
  });
  const rest = failures.filter((f) => f.session === null).map((f) => withErrorId(`${f.what}: ${f.why}`, f.id));
  if (each.length + rest.length === 0) return null;
  const lost = each.length === 1 ? "A session didn't come back" : `${each.length} sessions didn't come back`;
  const none = running ? "Some sessions didn't come back" : "No sessions came back";
  return {
    title: each.length > 0 ? lost : none,
    detail: [...rest, "MoonVane won't try these again on the next launch."].join("\n\n"),
    ...(each.length > 0 && { each }),
  };
}
