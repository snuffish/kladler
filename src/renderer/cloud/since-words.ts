// The words for what a cloud session's branch got after it was brought home (plan CF12), in its view and in the band.

import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { Apart } from "../../main/coordinator/worktrees.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { counted } from "../window/sessions.js";

/** Who pushed the newest: the cloud session, or else someone GitHub got it from, such as you. */
export const gotSince = ({ pushed, repository }: CloudRow): string =>
  pushed?.ownAt === undefined ? "The cloud session pushed" : `${cloudHost(repository)} got`;

/** What each side has that the other lacks; `side` is what the one here is called. */
export function hasBoth(session: CloudRow, side: string, { mine, theirs }: Apart): string {
  const host = cloudHost(session.repository);
  return mine > 0
    ? `${side} has ${counted(mine, "commit")} that ${host} lacks, and ${host} has ${theirs} that it lacks.`
    : `${side} has changes you haven’t committed, in files that ${host} has changed in ${counted(theirs, "newer commit")}.`;
}

/** The same, and what merging them does. */
export const movedOn = (session: CloudRow, side: string, apart: Apart): string =>
  `${hasBoth(session, side, apart)} Claude here merges them, and both are kept.`;
