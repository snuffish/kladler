// What the session on this computer is told when a cloud session's branch is brought home (decision 1546): the task,
// what was pushed and Claude's last word, all from what MoonVane read from GitHub. No Electron import.

import { cloudEnded, saidOnBranch } from "../../shared/cards.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { taskPart } from "../../shared/home-task.js";
import type { Apart } from "../coordinator/worktrees.js";
import type { CloudSession, Home } from "./cloud-sessions.js";
import type { CloudWork } from "./cloud-watch.js";

/**
 * What Bring home asks you first: what Claude last `said`, null while it may still be at work, and what your side and
 * the repository's each have, where both moved on.
 */
export type HomeAsk = { said: "asks" | "done" | null; apart: Apart | null };

/** Your answer: go on, or where both moved on, have the session merge them or leave them. */
export type HomeAnswer = "go" | "merge" | "as-is";

export function homeAnswerOf(v: unknown): HomeAnswer | null {
  if (v === null || v === "go" || v === "merge" || v === "as-is") return v;
  throw new Error(`Bring home can't be answered with ${String(v)}`);
}

/** What to ask before `session` is brought home; null where it is simply done, or `answer` answers it. */
export function homeAsk(session: CloudSession, apart: Apart | null, answer: HomeAnswer | null): HomeAsk | null {
  const said = saidOnBranch(session)?.what ?? null;
  const over = said === "done" || cloudEnded(session) !== null;
  const answered = apart ? answer === "merge" || answer === "as-is" : over || answer !== null;
  return answered ? null : { said, apart };
}

type Work = CloudWork | { failed: string } | null;
type Commits = CloudWork["commits"];

const pullName = ({ number, draft }: { number: number; draft: boolean }) =>
  `${draft ? "draft pull request" : "pull request"} ${number}`;

/**
 * What the branch pushed, as the brief says it: its commits, nothing where there are none to list, or why not. Those
 * that weren't there when it was first brought home may as well be from this computer.
 */
function pushedWords(work: Work, home: Home | null, before: Commits | null): string[] {
  if (work === null) return [];
  if ("failed" in work) return [`MoonVane couldn't list what it pushed: ${work.failed}`];
  const list = (intro: string, commits: Commits) =>
    commits.length > 0 ? [`${intro}:\n\n${commits.map((c) => `- ${c.sha} ${c.subject}`).join("\n")}`] : [];
  if (!home) return list("It pushed", work.commits);
  if (!before) return list("The branch has these commits, from it or from here", work.commits);
  const wasThere = (c: Commits[number]) => before.some((b) => b.sha === c.sha);
  return [
    ...list("It pushed, before I first brought it home", work.commits.filter(wasThere)),
    ...list(
      "The branch got these since, from it or from here",
      work.commits.filter((c) => !wasThere(c)),
    ),
  ];
}

/** When Claude asked the question that `session` waits with, which goes home with it; null without one. */
export function questionOf(session: CloudSession): number | null {
  const said = saidOnBranch(session);
  return said?.what === "asks" ? said.at : null;
}

const commitsOf = (n: number) => `${n} commit${n === 1 ? "" : "s"}`;

/** What to do with what this side and the repository each have. */
function apartWords({ mine, theirs, merge }: Apart & { merge: boolean }, host: string, branch: string): string {
  const has =
    mine > 0
      ? `This worktree has ${commitsOf(mine)} that ${host} lacks, and ${host} has ${theirs} that it lacks.`
      : `This worktree has changes that aren't committed in files that ${host} has changed since, in ${commitsOf(theirs)} that it lacks.`;
  if (!merge) return `${has} Leave them as they are until I say what to do.`;
  const first = mine > 0 ? `Merge origin/${branch} into it first` : `Commit mine, then merge origin/${branch} into it`;
  return `${has} ${first}, and keep what both did. Don't push it yet.`;
}

/** What the session here is told when it is to merge what the branch got after it was brought home. */
export const mergeWords = ({ repository, branch }: CloudSession, apart: Apart): string =>
  `The branch got more on ${cloudHost(repository)} after it was brought home. ${apartWords({ ...apart, merge: true }, cloudHost(repository), branch)}`;

/**
 * The first message of the session that goes on with `session`'s branch in a worktree: `work` is what the branch holds,
 * or why that couldn't be read, and `before` its commits when it was first brought home, null when that isn't known.
 * `apart` is what each side has where both moved on, and whether to merge them. It asks for no other change yet.
 */
export function homeBrief(
  session: CloudSession,
  work: Work,
  before: Commits | null,
  apart: (Apart & { merge: boolean }) | null = null,
): string {
  const { branch, from, pull, home } = session;
  const said = saidOnBranch(session);
  const host = cloudHost(session.repository);
  const asks = said?.what === "asks" ? " Ask me its question again, with what you found that bears on it." : "";
  const mayWork = !said && !cloudEnded(session);
  return [
    `This worktree is on the branch ${branch}, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.`,
    ...(home ? ["I brought it home before, so this worktree may have changes that aren't committed."] : []),
    taskPart(session.task),
    ...pushedWords(work, home, before),
    ...(pull ? [`Its ${pullName(pull)}: ${pull.url}`] : []),
    ...(said
      ? [`${said.what === "asks" ? "It asked me, and I want to answer here" : "It said it was done"}:\n\n${said.text}`]
      : []),
    ...(mayWork
      ? [`It may still be at work in the cloud, so look at what ${host} has of the branch before you push.`]
      : []),
    ...(apart ? [apartWords(apart, host, branch)] : []),
    `Read what the branch changed${from ? ` since ${from}` : ""}, and tell me in a few lines where the work stands.${asks} Change nothing ${apart?.merge ? "else " : ""}yet. Answer in the language the task is written in.`,
  ].join("\n\n");
}
