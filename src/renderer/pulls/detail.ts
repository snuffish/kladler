// What is said of the picked pull request (boards PL-list and PL-own), beside the list or under its row: in a sentence
// what it does, what stands in the way or is new, and how its checks and votes stand.

import type { InboxPull, Remark, Reviewer, Vote } from "@moonvane/azure-devops/protocol";
import { firstSentence, plainText } from "../../shared/plain-text.js";
import { inTime, minutesOf, riskOf } from "./found.js";
import { count, type NextPull, shortName, unansweredOf, voters, type Why } from "./next.js";

const LIST_MARK = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const HEADING = /^\s*#/;
const hasWords = (line: string) => /\p{L}/u.test(line);

/**
 * The first sentence a description says something in, without Markdown's marks: past headings, code and the comments
 * of a template, over a paragraph's line breaks. A heading's words only when there is nothing else.
 */
function firstWords(description: string): string | null {
  const lines = description
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/^\s*```[\s\S]*?(?:^\s*```|$(?![\s\S]))/gm, "")
    .split("\n");
  const start = lines.findIndex((l) => hasWords(l) && !HEADING.test(l));
  const line = lines[start];
  if (line === undefined) {
    const heading = lines.find(hasWords);
    return heading === undefined ? null : plainText(heading);
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.trim() === "" || HEADING.test(l) || LIST_MARK.test(l));
  const paragraph = [line.replace(LIST_MARK, ""), ...rest.slice(0, end === -1 ? undefined : end)];
  return firstSentence(plainText(paragraph.join("\n")).replace(/\s+/g, " "));
}

/** What the pull request does, and whose words they are: Claude's once it has read it, else its author's. */
export function saysOf(pull: InboxPull): { by: "claude" | "author" | null; text: string } {
  if (pull.firstRead?.state === "read") {
    const { walk, summary } = pull.firstRead.read;
    return { by: "claude", text: walk?.lead ?? firstSentence(summary) };
  }
  if ("error" in pull.about) return { by: null, text: `Couldn't read the description: ${pull.about.error}` };
  const words = firstWords(pull.about.description);
  if (words !== null) return { by: "author", text: words };
  if (pull.firstRead?.state !== "failed") return { by: null, text: "It has no description." };
  const author = pull.author.id === pull.me ? "You" : shortName(pull.author.name);
  return { by: null, text: `${author} wrote no description, and Claude couldn't read this push.` };
}

/** How far Claude's read is; null once there is one, and when nobody asked it. */
export function readLine(read: InboxPull["firstRead"]): string | null {
  if (!read || read.state === "read") return null;
  if (read.state === "failed") return "No time to go by until Claude has read it.";
  return "You can start now. Claude's read joins when it's done.";
}

type ToRead = {
  heading: string;
  /** What to read, in Claude's order: its steps, or without them the files. */
  order: { title: string; path: string; remark: Remark | null }[];
  /** How much it found, and whether tests came with it. */
  found: string | null;
};

/** What Claude's read says to read, and how long it takes; null before it has read it. */
export function toReadOf(pull: InboxPull): ToRead | null {
  if (pull.firstRead?.state !== "read") return null;
  const { walk, order, signals } = pull.firstRead.read;
  const minutes = minutesOf(pull);
  const steps = walk?.steps ?? [];
  const risk = riskOf(pull.firstRead);
  const tests = signals && (signals.testsAdded ? "Tests added." : "No tests added.");
  const found = [risk && `${risk}.`, tests].filter(Boolean).join(" ") || null;
  if (steps.length + order.length === 0 && !found) return null;
  const what = steps.length + order.length > 0 ? "Read it in this order" : "Claude's first read";
  return {
    heading: minutes === null ? what : `${what}, ${inTime(minutes)}`,
    order:
      steps.length > 0
        ? steps.map(({ title, path, remark }) => ({ title, path, remark }))
        : order.map(({ why, path }) => ({ title: why, path, remark: null })),
    found,
  };
}

/** What each reason of your own means, and what gets it out of the way. */
function inTheWay(why: Why, pull: InboxPull): string {
  switch (why) {
    case "conflict":
      return `What changed in ${pull.target} clashes with yours, and Azure DevOps can't merge the two by itself.`;
    case "build": {
      const failed = "error" in pull.checks ? [] : pull.checks.list.filter((c) => c.state === "failed" && c.blocking);
      const builds = failed.filter((c) => c.about === "build").map((c) => c.name);
      return `${builds.join(" and ") || "A build"} failed on your last push. It can't be merged until a build passes.`;
    }
    case "comments":
      return "Work through them one at a time, and answer or fix each.";
    case "against":
      return "Their vote stands until they change it.";
    case "policy":
      return "Azure DevOps doesn't merge it until this passes.";
    default:
      return "Ask someone in Azure DevOps to review it.";
  }
}

/** Claude's read on its way, in place of what it found. */
const COMING: Record<"queued" | "reading", string> = {
  queued: "Claude reads this after the ones before it",
  reading: "Claude is reading this pull request",
};

/** Azure DevOps keeps a mention as the person's id, which says nothing to a reader. */
const MENTION = /@<[^>]*>\s*/g;

/** The first sentence of your oldest comment without an answer; null without one, or when it has no words. */
function notAnswered({ comments }: InboxPull): string | null {
  const text = "error" in comments ? undefined : comments.yours.unanswered;
  const words = text === undefined ? null : firstWords(text.replace(MENTION, ""));
  return words && `Not answered yet: “${words}”`;
}

/** Why Claude's read failed; null when it didn't. */
export function stoppedBy(pull: InboxPull): { label: string; text: string } | null {
  if (pull.firstRead?.state !== "failed") return null;
  // Without a description, the row's own sentence already says that the read failed.
  const saidSo = !("error" in pull.about) && firstWords(pull.about.description) === null;
  const label = saidSo ? "Why it stopped:" : "Claude couldn't read this push:";
  return { label, text: pull.firstRead.error };
}

export type News = { heading: string; what: string; more: string | null };

/** What is new in one that is yours to review, or why it is; `what`: its reason, as the row says it. */
function reviewNews(pull: InboxPull, what: string, why: Why | undefined): News {
  const read = pull.firstRead?.state;
  const coming = read === "queued" || read === "reading" ? COMING[read] : null;
  if (why === "pushed")
    return {
      heading: pull.askedAs === pull.me ? "New since your review" : "New since your team's review",
      what: `${shortName(pull.author.name)} has pushed`,
      more: notAnswered(pull) ?? (coming && `${coming}.`),
    };
  if (why === "stacked")
    return {
      heading: "Builds on another",
      what,
      more: `Its branch starts from ${pull.target}, which has a pull request of its own.`,
    };
  // The row already says why it is yours, so there is room for this.
  if (coming)
    return {
      heading: "Claude's first read",
      what: coming,
      more: "What it finds, how long a review takes and where to start show here.",
    };
  return { heading: "Why it is yours to review", what, more: null };
}

/** What is new or in the way. */
export function newsOf({ pull, group, reason }: NextPull): News {
  // Only a draft and an update that passed can have no reason: then nothing stops it.
  const what =
    reason?.text ?? (voters(pull).length === 0 ? "Nobody is asked to review it yet" : "Nothing is in its way");
  switch (group) {
    case "stuck":
      return { heading: "What's in the way", what, more: inTheWay(reason?.why ?? "rest", pull) };
    case "ready":
      return { heading: "Ready to merge", what, more: `It merges cleanly with ${pull.target}.` };
    case "drafts":
      return { heading: "Still a draft", what, more: "Publish it in Azure DevOps when it is ready for review." };
    case "others":
      return {
        heading: "What it waits for",
        what,
        more: reason?.why === "asked" || pull.group === "updated" ? notAnswered(pull) : null,
      };
    case "deps":
      if (reason?.why === "pushed") return reviewNews(pull, what, "pushed");
      return { heading: "Dependency update", what: reason ? what : "Its build passed", more: null };
    case "review":
      // A team's is ordered by who it asks, but what was pushed is the news.
      return reviewNews(pull, what, pull.group === "updated" ? "pushed" : reason?.why);
  }
}

const VOTES: Record<Vote, string> = {
  10: "approved",
  5: "approved with suggestions",
  0: "no vote yet",
  [-5]: "waits for author",
  [-10]: "rejected",
};

/** Names in a sentence, you first; from the third on they are counted. */
function named(them: Reviewer[], me: string): string {
  const names = them
    .toSorted((a, b) => Number(b.id === me) - Number(a.id === me))
    .map((r) => (r.id === me ? "you" : shortName(r.name)));
  return names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(" and ");
}

/** How the votes stand, in one sentence; `all` names every vote. Null when nobody is asked. */
export function votesOf(pull: InboxPull): { text: string; all: string } | null {
  const asked = voters(pull);
  if (asked.length === 0) return null;
  const mine = pull.group === "yours";
  const part = (fits: (r: Reviewer) => boolean, one: string, many: string): string | null => {
    const them = asked.filter(fits);
    if (them.length === 0) return null;
    return `${named(them, pull.me)} ${them.length > 1 || them[0]?.id === pull.me ? many : one}`;
  };
  const whom = mine ? "you" : "the author";
  const parts = [
    part((r) => r.vote === 10, "approved", "approved"),
    part((r) => r.vote === 5, "approved with suggestions", "approved with suggestions"),
    part((r) => r.vote === -5, `waits for ${whom}`, `wait for ${whom}`),
    part((r) => r.vote === -10, "rejected it", "rejected it"),
    part((r) => r.vote === 0 && r.required, "must still vote", "must still vote"),
    part((r) => r.vote === 0 && !r.required, "hasn't voted", "haven't voted"),
  ].filter((p) => p !== null);
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}` : (parts[0] ?? "");
  return {
    text: text.charAt(0).toUpperCase() + text.slice(1),
    all: asked
      .map((r) => `${r.id === pull.me ? "You" : r.name}${r.required ? ", required" : ""}: ${VOTES[r.vote]}`)
      .join("\n"),
  };
}

/** One line on how it stands. `mark`: its icon, `lead`: the words that name it, `more`: what is on hover. */
export type Standing = {
  id: string;
  mark: "votes" | "passed" | "failed" | "open";
  lead?: string;
  text: string;
  more?: string;
};

/** What is left of your comments, else how many are open on a teammate's, or why that isn't known; null without any. */
export function yourComments(pull: InboxPull): Standing | null {
  if ("error" in pull.comments)
    return { id: "comments", mark: "failed", text: `Couldn't read the comments: ${pull.comments.error}` };
  const { all } = pull.comments.yours;
  const { open } = pull.comments;
  const others = open > 0 && pull.group !== "yours" ? count(open, "open comment") : null;
  if (all === 0) return others === null ? null : { id: "comments", mark: "open", text: others };
  const more = others === null ? {} : { more: others };
  const left = unansweredOf(pull);
  if (left > 0)
    return {
      id: "comments",
      mark: "open",
      text: `${left} of your comments ${left === 1 ? "isn't" : "aren't"} answered`,
      ...more,
    };
  return {
    id: "comments",
    mark: "passed",
    text: all === 1 ? "Your comment is answered" : `Your ${all} comments are answered`,
    ...more,
  };
}

/**
 * The policies: those that must pass and don't, how many of the others don't, or that all do. `said`: what the reason
 * over them names already, which they leave out.
 */
export function policyLines(checks: InboxPull["checks"], said: Why | null): Standing[] {
  if ("error" in checks) return [{ id: "checks", mark: "failed", text: `Couldn't read the checks: ${checks.error}` }];
  if (checks.list.length === 0) return [];
  const left = checks.list.filter((c) => c.state !== "passed");
  if (left.length === 0) return [{ id: "checks", mark: "passed", text: "Every policy passed" }];
  const must = left.filter((c) => c.blocking);
  const named =
    said === "build"
      ? must.filter((c) => c.about === "build" && c.state === "failed")
      : said === "policy"
        ? must.filter((c) => c.about === "other" && c.state === "failed").slice(0, 1)
        : [];
  const optional = left.filter((c) => !c.blocking);
  return [
    ...must
      .filter((c) => !named.includes(c))
      .map(
        (c): Standing => ({
          id: c.id,
          mark: c.state === "failed" ? "failed" : "open",
          text: `${c.name} ${c.state === "failed" ? "failed" : "isn't done"}`,
        }),
      ),
    ...(optional.length > 0
      ? [
          {
            id: "optional",
            mark: "open" as const,
            text: `${count(optional.length, "optional check")} ${optional.length === 1 ? "hasn't" : "haven't"} passed`,
            more: optional.map((c) => `${c.name}, ${c.state === "failed" ? "failed" : "not done"}`).join("\n"),
          },
        ]
      : []),
  ];
}

/** Whether what is new says why it is yours to do, apart from how it stands. */
export const isToReview = ({ group }: NextPull) => group === "review" || group === "deps";

/** What is in the way of one that isn't yours to review, or what it waits for. */
function reasonLine(entry: NextPull, votes: string | undefined): Standing {
  const { what, more } = newsOf(entry);
  const tone = entry.reason?.tone;
  const plain = what === votes ? "votes" : "open";
  return {
    id: "why",
    mark: tone === "error" ? "failed" : tone === "success" ? "passed" : plain,
    lead: what,
    text: more ?? "",
  };
}

/** What couldn't be read, or isn't there. */
function gapsIn({ firstRead, checks, stats }: InboxPull): Standing[] {
  // Where Claude read nothing there is little else to go by; elsewhere no line is enough.
  const unbuilt = firstRead?.state === "failed" && !("error" in checks) && checks.build === "none";
  return [
    ...(unbuilt ? [{ id: "build", mark: "open" as const, text: "No build on this branch" }] : []),
    ...("error" in stats
      ? [{ id: "stats", mark: "open" as const, text: "Couldn't count the changes", more: stats.error }]
      : []),
  ];
}

/** How it stands, a line each, with what is in the way first. No line says what the one before it does. */
export function standingOf(entry: NextPull): Standing[] {
  const { pull, reason } = entry;
  const votes = votesOf(pull);
  const first = isToReview(entry) ? null : reasonLine(entry, votes?.text);
  const comments = pull.group === "yours" || reason?.why === "asked" ? null : yourComments(pull);
  return [
    first,
    votes && votes.text !== first?.lead
      ? { id: "votes", mark: "votes" as const, text: votes.text, more: votes.all }
      : null,
    comments,
    // Only of your own does the reason's line name them.
    ...policyLines(pull.checks, (pull.group === "yours" && reason?.why) || null),
    ...gapsIn(pull),
  ].filter((line) => line !== null);
}

/** Over how it stands. */
export const standingHeading = (entry: NextPull) =>
  !isToReview(entry)
    ? newsOf(entry).heading
    : entry.pull.firstRead?.state === "failed"
      ? "What we know"
      : "Checks and votes";

const HOUR = 3_600_000;

/** Its branch, how much it changes and how old it is. */
export function branchLine(pull: InboxPull, now: number): string {
  const hours = Math.floor((now - Date.parse(pull.created)) / HOUR);
  const ago =
    hours < 1
      ? "just opened"
      : `opened ${hours < 24 ? count(hours, "hour") : count(Math.floor(hours / 24), "day")} ago`;
  const { stats } = pull;
  const size = "error" in stats ? [] : [count(stats.files, "file"), `+${stats.added} −${stats.removed}`];
  return [`${pull.source} into ${pull.target}`, ...size, ago].join(", ");
}
