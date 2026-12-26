// What a session is called: its name, and a short one where that is too much, as in a coordinator's wake.

import type { SessionInfo } from "../main/sessions/sessions.js";

type Named = Pick<SessionInfo, "cwd" | "title" | "task" | "pull" | "own" | "item">;

/**
 * What a session is named after: its pull request for a review, else the name the user gave it, else your own pull
 * request it works on, else the work item it was started from, else what Claude Code says it is about, else its folder.
 */
export function givenName(info: Named): string {
  if (info.pull) return `!${info.pull.id} ${info.pull.title}`;
  if (info.own && !info.title) return `!${info.own.id} ${info.own.title}`;
  return info.title ?? info.item?.title ?? info.task ?? info.cwd.split(/[/\\]/).filter(Boolean).at(-1) ?? info.cwd;
}

/** A session's name, with its number among those of the same name: "Fix the build (2)". */
export const nameOf = (info: Named & Pick<SessionInfo, "sameName">): string =>
  info.sameName === undefined ? givenName(info) : `${givenName(info)} (${info.sameName})`;

const MOST = 60;

/** The work item's number a session's name starts with; the whole name, on one line, of one without. */
export function shortName(name: string): string {
  const line = name.replace(/\s+/g, " ").trim();
  return /^#\d+/.exec(name)?.[0] ?? (line.length > MOST ? `${line.slice(0, MOST - 1)}…` : line);
}
