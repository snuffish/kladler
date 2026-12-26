// What the banner says when a launch couldn't bring everything back.

import type { AppError } from "../app/error-banner.js";
import { withErrorId } from "../app/log.js";

/** Something a launch couldn't do: `session` is the one that didn't come back, null for anything else; `id` is in the log. */
export type LaunchFailure = { session: string | null; what: string; why: string; id: string };

/** The banner for `failures`: how many sessions and each by its name, and anything else in its own words. */
export function launchBanner(
  failures: readonly LaunchFailure[],
  { running, nameOf }: { running: boolean; nameOf: (session: string) => string },
): Omit<AppError, "id"> {
  const each = failures.flatMap(({ session, why, id }) =>
    session === null ? [] : [{ name: nameOf(session), why: why.trim(), id }],
  );
  const rest = failures.filter((f) => f.session === null).map((f) => withErrorId(`${f.what}: ${f.why}`, f.id));
  const lost = each.length === 1 ? "A session didn't come back" : `${each.length} sessions didn't come back`;
  const none = running ? "Some sessions didn't come back" : "No sessions came back";
  return {
    title: each.length > 0 ? lost : none,
    detail: [...rest, "MoonVane won't try these again on the next launch."].join("\n\n"),
    ...(each.length > 0 && { each }),
  };
}
