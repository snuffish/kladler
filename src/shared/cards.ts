// MoonVane: the shared, browser-safe card and Needs you data types and `summaryOf`. Main, the renderer, the answer
// panel and IPC all import these without pulling Node or Electron into the browser bundle.

import type {
  Builds,
  Discussion,
  ExplainedBuild,
  FailedBuild,
  NewComment,
  ReviewPush,
} from "@moonvane/azure-devops/protocol";
import type { Card, ChatQuestion, ProposalCard, WaitingSurface } from "@moonvane/core/protocol";
import type { Ended, Pull, Said } from "../main/cloud/cloud-pull.js";
import type { CloudRow, CloudSession } from "../main/cloud/cloud-sessions.js";
import { firstWords } from "./cloud-words.js";
import { plainText } from "./plain-text.js";

/** A blocking DSL surface waiting for the user's reply, as Needs you holds it beside the cards. */
export type SurfaceAsk = WaitingSurface & { kind: "surface" };

/** Whatever waits on the user in a session: a card or a blocking DSL surface. */
export type Ask = Card | SurfaceAsk;

/** One card or surface waiting on the user, the session it blocks, and since when (ms since the epoch). */
export type Waiting = { sessionId: string; card: Ask; since: number };

/** A mention of you in a work item's discussion (plan DO8), until you answer it or set it aside. */
export type MentionEntry = { card: { id: string; kind: "mention" }; since: number; mention: Discussion };

/** A failed build on a branch of yours (plan DO17), until a later one passes. */
export type BuildEntry = { card: { id: string; kind: "build" }; since: number; build: ExplainedBuild };

/** A push to a pull request you review (plan RS4), until you open its session. */
export type PushEntry = { card: { id: string; kind: "push" }; since: number | null; push: WaitingPush };

/** The reviewers' new comments on one pull request of your own (plan YP8), oldest first, until you open it. */
export type CommentsEntry = { card: { id: string; kind: "comments" }; since: number | null; comments: NewComments };
type NewComments = readonly [NewComment, ...NewComment[]];

/** A cloud session that asks you (plan CL7), until a newer comment or a push. */
export type CloudEntry = { card: { id: string; kind: "cloud" }; since: number; cloud: CloudAsk };

/** Why a plan waits for you in Needs you (PL8): Ask handoff, stopped mid-phase, or done with failed final tests. */
export type PlanNeed = {
  sessionId: string;
  /** Plan's title, or its relative file name when titleless. */
  plan: string;
  /** Short folder name shown beside the wait time. */
  folder: string;
  state: "handoff" | "stopped" | "tests-failed";
  phase: number;
  phases: number;
  phaseName: string | null;
  nextPhase?: number;
  message: string;
  at: number;
};

/** A plan waiting for you in Needs you (PL8). */
export type PlanEntry = { card: { id: string; kind: "plan" }; since: number; plan: PlanNeed };

/** A question Claude asked in a session's chat (plan AW2), until that session gets a message. */
export type AskedEntry = { card: { id: string; kind: "asked" }; since: number; asked: AskedInChat };

/** What a coordinator decided without you (plan CO6), until you look at its conversation. */
export type DecidedEntry = { card: { id: string; kind: "decided" }; since: number; decided: DecidedAlone };

/** One thing Needs you lists: `card` says which and of what kind, `since` when it began to wait, if that is known. */
export type Entry = Waiting | PlanEntry | DevOpsEntry | CloudEntry | AskedEntry | DecidedEntry;

/** The kinds that are quiet: in no count, badge, notification, menu or panel, and never what another app brings you to. */
const QUIET = ["asked", "decided"] as const;
type Quiet = (typeof QUIET)[number];

/** An entry that counts, notifies and is in the menu bar and the answer panel. */
export type Counted = Exclude<Entry, { card: { kind: Quiet } }>;

/** The entries that count: what waits on you everywhere but in Needs you itself, which lists the quiet ones too. */
export const counted = (entries: readonly Entry[]): Counted[] =>
  entries.filter((e): e is Counted => !(QUIET as readonly string[]).includes(e.card.kind));

/** The sessions' cards among what waits: what can be answered here, or in the session itself. */
export const cardsOf = (entries: readonly Entry[]): Waiting[] => entries.filter((e) => "sessionId" in e);

/** One that comes from Azure DevOps, and not from a session. */
export type DevOpsEntry = MentionEntry | BuildEntry | PushEntry | CommentsEntry;

/** How an ask left the queue: answered, allowed or trusted, denied, cancelled by its session, or left with it. */
export type Outcome = "answered" | "approved" | "denied" | "dismissed" | "expired";

/** One ask that left Needs you, as the Earlier list shows it. */
export type PastAsk = {
  /** The card's or surface's id. */
  id: string;
  /** `screen`: a vc screen, from before surfaces took their place (decision 0033). Only a kept list still has one. */
  kind: Ask["kind"] | "screen";
  /** What it asked, one line (`summaryOf`): an approval's command is left out. */
  asked: string;
  outcome: Outcome;
  /** The answer in words (an option, "Always", a denial's note), why it was cancelled, or null. */
  said: string | null;
  /** The session's name and folder when the ask left. */
  sessionName: string;
  cwd: string;
  /** The Claude Code session it ran, which opens it again; null when it closed before the session had one. */
  claudeSession: string | null;
  /** When it started waiting and when it left, in ms since the epoch. */
  since: number;
  at: number;
};

/** Serializes a single quick-pick choice as a valid `@moonvane/dsl` reply block without pulling the DSL runtime into main. */
export function quickSurfaceReply(surfaceId: string, choiceId: string): string {
  return `reply ${JSON.stringify(surfaceId)} { pick ${JSON.stringify(choiceId)} }`;
}

/** What a proposal's Start does, on its button and, as a question, in its title. */
export const startWords = ({ sessions }: ProposalCard) =>
  `Start ${sessions.length} ${sessions.length === 1 ? "session" : "sessions"}`;

/** What an entry is called in each place that shows it. */
type Words = {
  /** Its kind, at the start of its row and over the open card (board C-queue). */
  kind: string;
  /** Its row in Needs you and in the answer panel, and a card's line in the Earlier list. */
  row: string;
  /** Its line in the menu bar's menu, with an approval's command, as Allow is never a click away from one not shown. */
  menu: string;
  /** Its notification. */
  title: string;
  body: string;
};

/** `s`, or its first `n` characters with an ellipsis for the rest. */
export const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** `s` on one line: a command of several lines reads as one. */
export const oneLine = (s: string) => s.replace(/\s+/g, " ");

/** `s` as one short line, for a menu. */
const line = (s: string) => cut(oneLine(s), 60);

/** What each kind's words are made from. */
type Subject = { [K in Ask["kind"]]: Extract<Ask, { kind: K }> } & {
  plan: PlanNeed;
  mention: Discussion;
  build: ExplainedBuild;
  push: WaitingPush;
  comments: NewComments;
  cloud: CloudAsk;
  asked: AskedInChat;
  decided: DecidedAlone;
};

/** A quiet entry is in Needs you alone. */
type WordsFor<K> = K extends Quiet ? Pick<Words, "kind" | "row"> : Words;

/** Every kind of entry, and its words. */
const WORDS: { [K in keyof Subject]: (of: Subject[K]) => WordsFor<K> } = {
  question: ({ questions: [first, ...more] }) => ({
    kind: "Question",
    row: first?.question ?? "Question",
    menu: first ? line(first.question) : "Claude has a question",
    title: first?.header ? cut(first.header, 60) : "Claude has a question",
    body:
      more.length > 0 ? `${cut(first?.question ?? "", 160)} (+${more.length} more)` : cut(first?.question ?? "", 200),
  }),
  approval: ({ tool, detail }) => ({
    kind: "Approve",
    // Without the command, so a token in it never reaches the Earlier list or the file that keeps it.
    row: `Approve ${tool}?`,
    menu: `${tool}: ${line(detail)}`,
    title: `Claude wants to use ${tool}`,
    // On one line, as the system shows only the first few of them.
    body: cut(oneLine(detail), 200),
  }),
  trust: ({ cwd }) => ({
    kind: "Trust",
    row: "Load this folder's settings?",
    menu: "Trust this folder?",
    title: "Trust this folder?",
    body: cut(cwd, 200),
  }),
  compact: () => ({
    kind: "Compact",
    row: "Hand off or compact?",
    menu: "Hand off or compact?",
    title: "Hand off or compact?",
    body: "Claude Code held its automatic compact.",
  }),
  proposal: (card) => ({
    kind: "Proposal",
    row: `${startWords(card)}?`,
    menu: `${startWords(card)}?`,
    title: `${startWords(card)}?`,
    body: cut(card.sessions.map((s) => s.name).join(", "), 200),
  }),
  surface: ({ title, asker, confidence }) => ({
    kind: "Surface",
    row: title,
    menu: line(title),
    title: cut(title, 60),
    body: confidence ? `${asker} · ${confidence} confidence` : asker,
  }),
  plan: ({ plan, state, phase, phases, message }) => {
    if (state === "handoff") {
      return {
        kind: `Phase ${phase}/${phases} · Handoff waits`,
        row: message,
        menu: `Phase ${phase} handoff waits`,
        title: `${cut(plan, 60)} · Phase ${phase} handoff waits`,
        body: cut(message, 200),
      };
    }
    if (state === "tests-failed") {
      return {
        kind: "Done · Tests failed",
        row: message,
        menu: "Final tests failed",
        title: `${cut(plan, 60)} · Final tests failed`,
        body: cut(message, 200),
      };
    }
    return {
      kind: `Phase ${phase}/${phases} · Plan stopped`,
      row: message,
      menu: `Phase ${phase} stopped`,
      title: `${cut(plan, 60)} · Plan stopped`,
      body: cut(message, 200),
    };
  },
  mention: ({ id, comment: { author, text } }) => ({
    kind: "Mention",
    row: `${author.name}: ${text}`,
    menu: `${author.name}: ${line(text)}`,
    title: `${author.name} mentioned you on #${id}`,
    body: cut(text, 200),
  }),
  build: (build) => ({
    kind: "Build",
    row: buildWords(build),
    menu: `${build.pipeline} failed`,
    title: `The build on ${cut(build.branch, 60)} failed`,
    body: build.step && "name" in build.step ? `${build.pipeline}: ${build.step.name}` : build.pipeline,
  }),
  push: ({ name, push }) => ({
    kind: "Push",
    row: push.by === null ? pushSentence(push) : `${push.by}: ${pushWords(push)}`,
    menu: pushWords(push),
    title: `Push ${push.iteration} to ${name}`,
    body: pushWords(push),
  }),
  comments: (all) => {
    const [{ author, pull, text }] = all;
    if (all.length > 1) {
      const from = new Intl.ListFormat("en").format(new Set(all.map((c) => c.author)));
      const says = `${all.length} new comments from ${from}`;
      const row = `${all.length} new from ${from}`;
      return { kind: "Comments", row, menu: says, title: says, body: cut(commentedOn(all), 200) };
    }
    return {
      kind: "Comment",
      row: `${author}: ${text}`,
      menu: `${author}: ${line(text)}`,
      title: `${author} commented on !${pull}`,
      body: cut(text, 200),
    };
  },
  cloud: (ask) => ({
    kind: "Cloud",
    row: cloudQuestion(ask),
    menu: line(cloudQuestion(ask)),
    title: `${cut(ask.name, 60)} asks you`,
    body: cut(plainText(ask.said.text), 200),
  }),
  asked: ({ question }) => ({ kind: "Asked in the chat", row: `“${question}”` }),
  decided: ({ count }) => ({ kind: "Decided without you", row: `Decided without you · ${count}` }),
};

const wordsFor = <K extends keyof Subject>(kind: K, of: Subject[K]): WordsFor<K> => WORDS[kind](of);

/** An entry's words, from the one table of them. */
export function wordsOf(entry: Counted): Words;
export function wordsOf(entry: Entry): Pick<Words, "kind" | "row">;
export function wordsOf(entry: Entry): Pick<Words, "kind" | "row"> {
  if ("plan" in entry) return wordsFor("plan", entry.plan);
  if ("asked" in entry) return wordsFor("asked", entry.asked);
  if ("decided" in entry) return wordsFor("decided", entry.decided);
  if ("mention" in entry) return wordsFor("mention", entry.mention);
  if ("build" in entry) return wordsFor("build", entry.build);
  if ("push" in entry) return wordsFor("push", entry.push);
  if ("comments" in entry) return wordsFor("comments", entry.comments);
  if ("cloud" in entry) return wordsFor("cloud", entry.cloud);
  return wordsFor(entry.card.kind, entry.card);
}

/** Where in its pull request a comment is: its line, its file, or null when it is about the whole of it. */
export const commentPlace = ({ path, line }: NewComment): string | null =>
  path === null || line === null ? path : `${path.slice(path.lastIndexOf("/") + 1)}:${line}`;

/** What new comments are on: the pull request by its title, or one comment's place in it. */
function commentedOn([first, ...more]: NewComments): string {
  const at = more.length > 0 ? first.title : commentPlace(first);
  return at === null ? `!${first.pull}` : `!${first.pull} ${at}`;
}

/** What an entry that waits outside the sessions is about: its plan, work item, branch, review, pull request or cloud session. */
export function itemOf(entry: PlanEntry | DevOpsEntry | CloudEntry): string {
  if ("plan" in entry) return entry.plan.plan;
  if ("cloud" in entry) return entry.cloud.name;
  if ("mention" in entry) return `#${entry.mention.id}`;
  if ("build" in entry) return entry.build.branch;
  if ("push" in entry) return entry.push.name;
  return commentedOn(entry.comments);
}

/** What an entry is about, as its row says it: the session it waits in, or what it names in Azure DevOps. */
export function aboutOf(entry: Entry, sessionName: (sessionId: string) => string): string {
  if ("sessionId" in entry) return sessionName(entry.sessionId);
  if ("asked" in entry) return sessionName(entry.asked.sessionId);
  if ("decided" in entry) return sessionName(entry.decided.sessionId);
  return itemOf(entry);
}

/** A card's one line when it is folded, and in Needs you's Earlier list. */
export const summaryOf = (card: Ask): string => wordsFor(card.kind, card).row;

/** The failed builds on your branches that Needs you lists (plan DO17): each until a later one passes. */
export const waitingBuilds = (read: Builds): ExplainedBuild[] => (read.state === "synced" ? read.items : []);

/** Why failed builds of yours may be missing from Needs you, or null when they all came. */
export function buildsTrouble(read: Builds): string | null {
  if (read.state === "failed") return read.error;
  if (read.state !== "synced") return null;
  return read.error ?? read.failures[0]?.error ?? null;
}

/** A failed build's id among Needs you's cards; its failed jobs can run again under the same number. */
export const buildId = (b: FailedBuild) => `build:${b.organization}/${b.project}/${b.id}/${b.finished}`;

/** The build in one line: what went wrong once Claude has read its log. */
export const buildWords = ({ cause, pipeline }: ExplainedBuild): string =>
  cause?.state === "read" ? `The build failed: ${cause.cause.title}` : `The build failed: ${pipeline}`;

/**
 * What Claude last said of a cloud session: its newest comment on the pull request, for as long as that is the last
 * news, else its newest commit's message, where that says something (plan CA2). A commit of its own after a comment
 * means the work went on; one of yours answers a question, and leaves a session that is done as it is. A commit's time
 * is the only one the branch gives: when MoonVane first saw it says nothing, since one read often sees the push and the
 * comment together.
 */
export function saidOnBranch({ pushed, pull }: Pick<CloudSession, "pushed" | "pull">): CloudSaid | null {
  if (!pushed) return null;
  const ownAt = pushed.ownAt ?? pushed.at;
  const stands = (said: Said) => said.at >= (said.what === "done" ? ownAt : pushed.at);
  if (pull?.said && stands(pull.said)) return { ...pull.said, pull };
  const inCommit = pushed.said && { ...pushed.said, at: ownAt };
  return inCommit && stands(inCommit) ? { ...inCommit, pull: null } : null;
}

/** The same, without the question that the session you brought it home to has: that one is answered there. */
export function cloudSaid(session: Pick<CloudSession, "pushed" | "pull" | "home">): CloudSaid | null {
  const said = saidOnBranch(session);
  return said?.what === "asks" && said.at <= (session.home?.took ?? 0) ? null : said;
}

/**
 * That a cloud session's pull request was merged or closed; null while it is open, and once there is more after that:
 * a commit, whoever made it, is in no other branch, and a question still waits for you.
 */
export function cloudEnded({ pushed, pull }: Pick<CloudSession, "pushed" | "pull">): Ended | null {
  if (!pushed || !pull?.ended) return null;
  const { ended, said } = pull;
  return pushed.at > ended.at || (said?.what === "asks" && said.at > ended.at) ? null : ended;
}

/**
 * The commits a cloud session's branch got after it was brought home, which its worktree lacks, by their first lines;
 * none once its work is merged, or you got them or left the newest one where it is.
 */
export const pushedSince = (row: Pick<CloudRow, "pushed" | "pull" | "home" | "lacks">): string[] =>
  row.pushed?.sha === row.home?.left || cloudEnded(row)?.how === "merged" ? [] : (row.lacks ?? []);

/** What Claude said, when, and the pull request it is a comment on; null for a commit's message. */
export type CloudSaid = Said & { pull: Pull | null };

/**
 * A cloud session's question from its pull request or its newest commit (decision 1546), answered on claude.ai: the
 * session by its row's id and name, where it works, how many commits it has pushed if git said, and Claude's words.
 */
export type CloudAsk = Pick<CloudSession, "id" | "name" | "repository" | "branch"> & {
  commits: number | null;
  said: CloudSaid;
};

/** What Claude asks, in a line: its first sentence, or that it waits when it wrote none. */
const cloudQuestion = (ask: CloudAsk) => firstWords(ask.said.text) ?? "Claude waits for you.";

/** A question Claude asked as plain text in a session's chat, which waits for a message to that session (decision 0064). */
export type AskedInChat = ChatAsk & { sessionId: string };

/** How many messages a coordinator sent without asking you since you last looked at its conversation, and when the last went. */
export type DecidedAlone = { sessionId: string; count: number; at: number };

/** What a session asks in its chat, and once its coordinator left that to you, what the coordinator says of it. */
export type ChatAsk = ChatQuestion & { passedOn?: PassedOn };

/** The question a coordinator left to you, why it may not answer it, and a standing rule it suggests; null for none. */
export type PassedOn = { question: string; why: string; rule: string | null };

/** Whether a session waits for your reply in its chat: it can take one, and isn't marked done, as with a polite last "Anything else?". */
export const waitsForReply = <S extends { state: string; stoppedAt?: number; done?: true; asked?: ChatAsk }>(
  s: S,
): s is S & { asked: ChatAsk } =>
  s.asked !== undefined && s.state === "running" && s.stoppedAt === undefined && s.done !== true;

/**
 * Whether a session a coordinator started waits for your reply. Only these say so in their row and chat: the plain rule
 * can be wrong, and an ordinary session's chat is one you are in (decision 0064).
 */
export const asksYou = <S extends Parameters<typeof waitsForReply>[0] & { startedBy?: string }>(
  s: S,
): s is S & { asked: ChatAsk } => s.startedBy !== undefined && waitsForReply(s);

/** A push to the pull request a review session is for, which waits for you to open the session. */
export type WaitingPush = { sessionId: string; name: string; push: ReviewPush };

/** `pushWords` where they stand alone: "Push 3 answers 2 of 4 threads". */
export const pushSentence = (push: ReviewPush): string => pushWords(push).replace(/^p/, "P");

/** What a push that waits for you did: "push 3 answers 2 of 4 threads". */
export function pushWords({ iteration, answered, threads }: ReviewPush): string {
  if (answered === null) return `push ${iteration} came, and Claude couldn't read it`;
  return threads === 0
    ? `push ${iteration} came`
    : `push ${iteration} answers ${answered} of ${threads} ${threads === 1 ? "thread" : "threads"}`;
}
