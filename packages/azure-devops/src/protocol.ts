// What main and the Azure DevOps sync process say to each other (plan M3, R2), and the PR inbox and read shapes as the
// window gets them. Browser-safe (no Node imports), so the sync process, main and the window can each import it without
// pulling main-only or Node code.

import type { DevOpsAccount, DevOpsSignIn } from "./account.js";
import type { FirstRead } from "./first-read.js";
import type { ItemComment, NearItem, WorkItemPerson } from "./item.js";

export type { NewComment } from "./comments.js";
export type { CriteriaCheck, CriterionCheck } from "./criteria.js";
export type { PushRange } from "./diff.js";
export type { PullEnd } from "./ends.js";
export type {
  Chapter,
  FirstRead,
  FirstReadAsk,
  ReadSignals,
  Remark,
  Step,
  SuggestedComment,
} from "./first-read.js";
export { isFirstReadContext, signalsOf } from "./first-read.js";
export type { Follow, FollowChange } from "./follow.js";
export type { FieldChange, ItemChange, ItemHistory, LinkChange } from "./history.js";
export type {
  ItemComment,
  ItemPull,
  NearItem,
  RichText,
  WorkItemDetails,
  WorkItemKey,
  WorkItemPerson,
} from "./item.js";
export type { ReplyDraft, Summary } from "./item-words.js";
export type { PullIteration } from "./iterations.js";
export type { KnownItem } from "./known-items.js";
export type { Newer } from "./landing.js";
export type { Link, LinkAsk, Linkable } from "./links.js";
export {
  ambiguousMentionsIn,
  type Mention,
  mentionsIn,
  type Person,
  type Reference,
  referencesIn,
} from "./mentions.js";
export type { MergeAsk, MergeState } from "./merge.js";
export type { AskedField, StateChoice } from "./moves.js";
export type { InboxRepo, NamedRepo } from "./never-read.js";
export { followsHeld, type Held, type SeenItem, type Unsent, type Waits } from "./outbox.js";
export type { PostAt, PostComment, PostOutcome, PostReply, PostSettle, PostVote } from "./post.js";
export type { SentReview } from "./posting.js";
export type {
  AskThread,
  BranchNews,
  NextStep,
  PushRead,
  PushReadAsk,
  ReviewPush,
  ThreadNote,
  ThreadSuggestion,
  ThreadsAsk,
} from "./pull-ask.js";
export { NEXT_STEPS, newsOf } from "./pull-ask.js";
export type { FixState, Unpushed } from "./pull-clones.js";
export type { SprintChoice } from "./sprint.js";
export type { PullThread, ThreadStatus } from "./threads.js";
export type { ViewedFile } from "./viewed.js";
export type { Edit, Linked, Made, Move, Moved, NewTasks, ReplyTo, Sent } from "./write.js";
export type { DevOpsAccount, DevOpsSignIn };

/** What a read or a send says without network, which is all that is left of its error in a window. */
export const UNREACHABLE = "MoonVane can't reach Azure DevOps";

/** Main asks for one read, of the pull requests, your work items or your discussions: how to sign in, and where to look. */
export type SyncRequest = {
  type: "sync" | "work" | "discussions" | "builds";
  /** The Authorization header; main makes a fresh one each time, since the Azure CLI's lasts about an hour. */
  auth: string;
  organizations: string[];
};

/** A reviewer's vote, as Azure DevOps counts it. */
export type Vote = 10 | 5 | 0 | -5 | -10;

/** `declined`: they said they won't review it, so their vote isn't waited for. `avatar` names a person's picture for `pulls.avatar`, `organization/descriptor`; absent when Azure DevOps links none. */
export type Reviewer = { id: string; name: string; avatar?: string; vote: Vote; required: boolean; declined?: true };

/**
 * One branch policy that applies to a pull request, by the name Azure DevOps gives it, and where it stands. Two can
 * share a name, never an `id`. `about` says whether it asks for a build, for reviewers' votes or for something else.
 */
export type Policy = {
  id: string;
  name: string;
  about: "build" | "votes" | "other";
  state: "passed" | "failed" | "running";
  blocking: boolean;
};

/**
 * A pull request's build and branch policies: the build policies' outcome together (none when the branch has no build
 * policy), how many blocking policies pass of those that apply, and each of them. An error when Azure DevOps wouldn't
 * say.
 */
export type Checks =
  | {
      build: "passed" | "failed" | "running" | "none";
      policies: { passed: number; required: number };
      list: Policy[];
    }
  | { error: string };

/** A pull request's size: its latest iteration's changed files and lines, or why Azure DevOps wouldn't say. */
export type PullStats = { files: number; added: number; removed: number } | { error: string };

/**
 * A pull request's comment threads: how many are open (on your own, those others started), and of the threads you
 * started how many were answered: resolved, or with someone else's word last. `unanswered` is what you wrote last in the
 * oldest of the others. Or why Azure DevOps wouldn't say.
 */
export type PullComments =
  { open: number; yours: { answered: number; all: number; unanswered?: string } } | { error: string };

/** A work item a pull request links; `title` is null when Azure DevOps wouldn't give it. */
export type WorkItem = {
  id: number;
  title: string | null;
  /** Work item type when known (e.g. "Task", "User Story"). */
  type?: string;
  /** Open child tasks under this item when known. */
  openTasks?: { id: number; title: string | null }[];
};

/**
 * What the author says about a pull request: the whole description (empty when there is none) and its linked work
 * items, with why their titles couldn't be read; or why Azure DevOps wouldn't say.
 */
export type PullAbout = { description: string; workItems: WorkItem[]; titlesError: string | null } | { error: string };

/** One open pull request where you review or are the author. */
export type Pull = {
  organization: string;
  project: string;
  projectId: string;
  repository: string;
  repositoryId: string;
  id: number;
  title: string;
  author: { id: string; name: string; avatar?: string };
  /** ISO time. */
  created: string;
  draft: boolean;
  /** Branch names without `refs/heads/`. */
  source: string;
  target: string;
  /** The source branch's latest commit: when it moves, the pull request changed. Null until Azure DevOps has one. */
  head: string | null;
  /** Whether it conflicts with its target. Null while Azure DevOps hasn't checked, or couldn't. */
  conflicts: boolean | null;
  reviewers: Reviewer[];
  checks: Checks;
  stats: PullStats;
  comments: PullComments;
  /** Its tags in Azure DevOps, by name. */
  tags: string[];
  about: PullAbout;
  /** The PR's page in Azure DevOps. */
  url: string;
  /**
   * Your identity id in this pull request's organization, as it signs you in there: an organization backed by
   * another directory (a guest account) knows you by another id than your profile's.
   */
  me: string;
  /**
   * The reviewer that asks you: yourself if you are named, else a team or group of yours. Its vote says whether this
   * still waits on you. Null for your own pull request.
   */
  askedAs: string | null;
};

/**
 * An organization the sync couldn't fully read, with why. `partial` means its pull requests still came, with
 * something missing (such as PRs that ask only a team of yours); otherwise none of its pull requests came.
 */
export type SyncFailure = { organization: string; error: string; partial: boolean };

/** The sync process's answers: `ready` once it listens, then one answer per request. */
export type SyncReply =
  | { type: "ready" }
  /** How far a sync is. */
  | ({ type: "progress" } & SyncStep)
  | {
      type: "synced";
      pulls: Pull[];
      /** Whether any organization could be read; if not, `failures` say why. */
      answered: boolean;
      /** Organizations that failed, with why; the others' pulls still come. */
      failures: SyncFailure[];
      /** What each organization's sync found on the way, for main's log: who you are there, what was read. */
      trace: string[];
      /** How long Azure DevOps asks to be left alone from now, in milliseconds. */
      wait: number;
    }
  | {
      type: "worked";
      items: WorkItemRow[];
      failures: SyncFailure[];
      /** Whether any organization could be read; if not, `failures` say why. */
      answered: boolean;
      /** How long Azure DevOps asks to be left alone from now, in milliseconds. */
      wait: number;
    }
  | { type: "discussed"; items: ReadDiscussion[]; failures: SyncFailure[]; answered: boolean; wait: number }
  | { type: "built"; items: FailedBuild[]; failures: SyncFailure[]; answered: boolean; wait: number };

/** What a state means, whatever the team calls it. Completed and Removed items aren't listed. */
export type StateCategory = "proposed" | "inProgress" | "resolved";

/** One open work item of yours (plan DO2). */
export type WorkItemRow = {
  organization: string;
  project: string;
  id: number;
  /** The type and state by the names the team's process gives them. */
  type: string;
  title: string;
  state: string;
  category: StateCategory;
  /** The sprint's path, such as `Payments\\Sprint 51`; the project's own name when it is in none. */
  sprint: string;
  /** ISO time of its last change. */
  changed: string;
  /** The item's page in Azure DevOps. */
  url: string;
};

/** What a failed read of your work items says beside the last good ones. */
export type WorkTrouble = {
  /** Why the latest read failed. */
  error: string;
  /** Whether that was Azure DevOps refusing the kept sign-in. */
  signInRefused: boolean;
  /** Whether that was having no network. */
  offline: boolean;
  /** When they are read again, ISO; null when only a new start would. */
  next: string | null;
};

/** Your open work items, or the discussions that concern you, as main keeps them. */
type Kept<Item> =
  | { state: "signed-out" }
  /** Signed in, and no read has answered yet. */
  | { state: "syncing" }
  /** No read has worked yet, and why the last one didn't. */
  | ({ state: "failed" } & WorkTrouble)
  | ({
      state: "synced";
      /** When the last good read answered, ISO; maybe before this launch, from the copy in the profile. */
      at: string;
      items: Item[];
      /** Organizations whose items are missing, with why. */
      failures: SyncFailure[];
      /** `error` is null while the latest read is the one shown; `items` are the last good ones otherwise. */
    } & (WorkTrouble | { error: null; signInRefused: false; offline: false; next: null }));

/** The ones changed last first. */
export type Work = Kept<WorkItemRow>;

/** A discussion on a work item that mentions you, or on an open one of yours (plan DO8), as the sync reads it. */
export type ReadDiscussion = {
  organization: string;
  project: string;
  id: number;
  type: string;
  title: string;
  /** Oldest first. */
  comments: ItemComment[];
  /** Who it waits for: you, when you are mentioned and haven't written since; others, when you asked last. */
  waits: "you" | "others" | "nobody";
  /** Who it is with: who wrote that comment, or, when you did, who wrote before you; you, when nobody else has. */
  with: WorkItemPerson;
  /** The comment that says so, its words on one line. */
  comment: { id: number; author: WorkItemPerson; text: string; created: string };
  /** The item's page in Azure DevOps. */
  url: string;
};

export type Discussion = ReadDiscussion & {
  /**
   * The mention that waits for you: `new` when it was written after MoonVane first read them, which Needs you lists until you
   * answer, and `aside` when you said Not now to it. Null when none waits.
   */
  mention: "new" | "old" | "aside" | null;
};

/** Says Not now to the mention that waits in a discussion, or takes that back. */
export type SetAside = { organization: string; id: number; comment: number; aside: boolean };

/** The ones written in last first. */
export type Discussions = Kept<Discussion>;

/** The step a build failed in. `log`: the lines around its errors, and `cut` when there are more. `page`: what its address adds to the build's. */
export type FailedStep = { name: string; log: string; cut: boolean; page: string };

/** A failed build on a branch of your own (plan DO17), the latest of its pipeline there. */
export type FailedBuild = {
  organization: string;
  project: string;
  repositoryId: string;
  repository: string;
  id: number;
  pipeline: string;
  branch: string;
  /** Your open pull request it ran for, or null. */
  pull: number | null;
  /** The work items it is for, by number. */
  items: number[];
  commit: string;
  /** ISO time. */
  finished: string;
  /** The build's page in Azure DevOps. */
  url: string;
  /** Null when no step failed, such as for a pipeline that couldn't start; else why the step couldn't be read. */
  step: FailedStep | { error: string } | null;
};

/** Why a build failed, as Claude reads its log. `title` follows "The build failed:". */
export type BuildCause = { title: string; why: string };

/** How far Claude's read of a failed build's log is. */
export type CauseState =
  { state: "reading" } | { state: "read"; cause: BuildCause } | { state: "failed"; error: string };

/** A failed build with its cause: null when Claude isn't asked, as with no log or with its code kept from Claude. */
export type ExplainedBuild = FailedBuild & { cause: CauseState | null };

/** The last to fail first. */
export type Builds = Kept<ExplainedBuild>;

/** Whether a token has a right; `unknown` when Azure DevOps couldn't be asked. */
export type RightState = "has" | "missing" | "unknown";

/** A token's rights, each tried by reading (plan DO1). */
export type TokenRights = Record<"workItems" | "teams" | "builds" | "code" | "identity", RightState>;

/** The Azure DevOps sign-in as Settings › Accounts shows it (plan M3, R1): who it is, never the token. */
export type DevOpsState =
  | { state: "signed-out" }
  | {
      state: "signed-in";
      via: DevOpsSignIn["kind"];
      account: DevOpsAccount;
      sync: DevOpsSyncNote | null;
      /** A token for all accessible organizations, which Microsoft stops on 2027-01-27. */
      stops: boolean;
      /** Null for the Azure CLI, which has the rights you have, and for a token for all organizations. */
      rights: TokenRights | null;
    }
  /** `via` is null when the kept sign-in itself can't be read. */
  | { state: "error"; via: DevOpsSignIn["kind"] | null; error: string };

/** How the last sync of pull requests went (plan M3, R2): when, how many, and organizations that failed; or why it
 * couldn't run at all. */
/** A file with lines that may declare a name: its text at the pull request's commit, and those lines' numbers. */
export type FoundFile = { path: string; lines: string[]; at: number[] };

/**
 * Where a name may be declared in a pull request's code (plan RX18), the likeliest file first; `more` when there were
 * too many to send. `no-clone`: MoonVane has no copy of the pull request's commit yet.
 */
export type Definitions = { state: "found"; files: FoundFile[]; more: boolean } | { state: "no-clone" };

export type DevOpsSyncNote = { at: string; pulls: number; failures: SyncFailure[] } | { error: string };

/**
 * Where a pull request sits in the inbox (plan M3, R3). waiting: you review and haven't voted. updated: you voted and
 * its source branch moved since. reviewed: you voted, nothing new. yours: you are the author.
 */
export type InboxGroup = "waiting" | "updated" | "reviewed" | "yours";
/** Claude's first read of a pull request at its head (plan M3, F2): coming, running, done or why it failed. */
export type FirstReadState =
  { state: "queued" } | { state: "reading" } | { state: "read"; read: FirstRead } | { state: "failed"; error: string };
/**
 * A pull request in the inbox; `firstRead` is null when none is kept or coming, as for your own. `toWorkThrough` is
 * how many open reviewer threads your own pull request has; null for a teammate's, or before its threads were read.
 * `viewed` is how many of its files to read you have viewed as they are now; absent when you marked none, or while its
 * files at this head aren't read yet.
 */
export type InboxPull = Pull & {
  group: InboxGroup;
  firstRead: FirstReadState | null;
  toWorkThrough: number | null;
  viewed?: { seen: number; files: number };
};

/** Pull requests found so far, whether every organization has been counted, and how many of them are read whole. */
export type SyncStep = { found: number; all: boolean; read: number };

/** How far the first sync is, once Azure DevOps took the sign-in; `found` is null until it has counted one. */
export type SyncProgress = Omit<SyncStep, "found"> & {
  organizations: string[];
  found: number | null;
  /** Whether Claude then reads them, as Settings › Accounts has it. */
  claudeReads: boolean;
};

/** The PR inbox as main keeps it. */
export type Inbox =
  | { state: "signed-out" }
  /** Signed in, and no sync has answered yet. */
  | { state: "syncing"; progress?: SyncProgress }
  /** No sync has worked yet, and why the last one didn't; `offline` when that was having no network. */
  | { state: "failed"; error: string; signInRefused?: boolean; offline?: boolean }
  | {
      state: "synced";
      /** When the last good sync answered, ISO. */
      at: string;
      pulls: InboxPull[];
      /** Organizations that failed in it; their pull requests are missing, or some of them if `partial`. */
      failures: SyncFailure[];
      /** Why the latest sync failed after that one, or null; `pulls` are the last good ones meanwhile. */
      error: string | null;
      /** True when this is the last list of an earlier run, shown until this run's first good sync. */
      kept?: true;
      /** True when Azure DevOps refused the kept sign-in and the user needs to sign in again. */
      signInRefused?: boolean;
      /** True when the latest sync failed for want of a network. */
      offline?: boolean;
    };

/** A stand-up as Claude wrote it (plan DO20): what you did, what you do today and what is in the way. */
export type StandUpText = { did: string; next: string; inTheWay: string };

/**
 * `since`: ISO, 09:00 on the last working day. `text` is null when nothing of yours is there to write about. `gaps`: a
 * sentence for each thing Claude didn't get, with why.
 */
export type StandUp = { since: string; text: StandUpText | null; gaps: string[] };

/**
 * The tasks Claude suggests for an item (plan DO19), each with the hours it may take, null where the team fills none in.
 * `like` are the items whose tasks it went by.
 */
export type TaskSuggestion = { tasks: { title: string; hours: number | null }[]; like: number[] };

/** Someone in a team, by their id in the organization. */
export type Teammate = { id: string; name: string; avatar?: string; email?: string };

/** An item of a project, yours or not, open or done (plan DO9). */
export type FoundItem = NearItem & {
  project: string;
  /** The sprint's path, such as `Payments\\Sprint 51`; the project's own name when it is in none. */
  sprint: string;
  /** ISO times. */
  created: string;
  changed: string;
  parent: { id: number; title: string } | null;
  /** The item's page in Azure DevOps. */
  url: string;
};

/** What to look for in a project: items with all of `words`, or with none, the open ones and with `done` the rest too. */
export type WorkSearch = {
  words: string;
  /** By when they were made or last changed, the latest first. */
  order: "created" | "changed";
  done: boolean;
};

/** What a search in a project found: the first items, and the numbers of the rest in the same order. */
export type FoundWork = {
  team: Team;
  /** At most 19,999, which is all Azure DevOps gives numbers for. */
  total: number;
  /** How many are more than a year old; null for a search by words. */
  old: number | null;
  items: FoundItem[];
  rest: number[];
};

/** What a search answers: null until you follow a team; `refused` as for a {@link SprintRead}. */
export type SearchRead = FoundWork | { refused: string } | null;

/** A team in Azure DevOps whose sprint you can follow (plan DO3). */
export type Team = { organization: string; projectId: string; project: string; id: string; name: string };

/** A team to pick. `yours` when you are in it: its current sprint, null when it works without, and its size, or why not. */
export type TeamChoice = Team & { yours: { sprint: string | null; people: number } | { error: string } | null };

/** The teams you can follow, and the organizations whose teams couldn't be read, with why. */
export type TeamChoices = { teams: TeamChoice[]; failures: { organization: string; error: string }[] };

/** What a state in a sprint means, whatever the team calls it. */
export type SprintCategory = "proposed" | "inProgress" | "resolved" | "finished";

/** An item or a task in a sprint. */
export type SprintWork = {
  id: number;
  /** The type and state by the names the team's process gives them. */
  type: string;
  title: string;
  state: string;
  category: SprintCategory;
  /** Who has it, and whether that is you; null for nobody. */
  assigned: { name: string; avatar?: string; me: boolean } | null;
  /** ISO time of its last change. */
  changed: string;
  /** Whether someone marked it Blocked. */
  blocked: boolean;
  /** The column of the team's taskboard it is in, by name; null off the board, as an item that is no task is. */
  column: string | null;
  /** Its page in Azure DevOps. */
  url: string;
};

/** A column of the team's taskboard. `done`: what is in it is finished. */
export type SprintColumn = { name: string; done: boolean; states?: readonly string[] };

/** A row of the sprint: a story, a bug or a task that belongs to none, with its tasks. */
export type SprintItem = SprintWork & {
  tasks: SprintWork[];
  /** The title of the epic above it, or of what is on top where a team has no epics; null when nothing is above it. */
  epic: string | null;
  /** What keeps an item of a coming sprint from being ready, null for nothing; other sprints don't ask. */
  missing?: "tasks" | "criteria" | null;
};

/** One of a team's sprints. */
export type SprintName = {
  id: string;
  name: string;
  /** Its place in the project, such as `Payments\\Sprint 51`. */
  path: string;
  /** Its first and last day, `YYYY-MM-DD`; null when the team gave it no dates. */
  start: string | null;
  finish: string | null;
  /** `current` is the one the team is in; between two, the coming one, and after them all, the last. */
  when: "past" | "current" | "coming";
};

/** How many items a sprint has, and how many of them are finished. */
export type SprintSize = { items: number; done: number };

/** A team's sprint, its items in the backlog's order. */
export type Sprint = SprintName & {
  /** Its working days before today and in all; null without dates. */
  days: { gone: number; all: number } | null;
  /** The day before which an item's last move means that it stands still, `YYYY-MM-DD`. */
  stillBefore: string;
  /** The columns of the team's taskboard, first to last; none but for the current sprint, the only one that shows as a board. */
  columns: SprintColumn[];
  items: SprintItem[];
};

/**
 * The sprint of the team you follow. `team` is null until you pick one, and when the sign-in doesn't reach its
 * organization; `sprint` is null for a team without sprints, and `sprints` are all of them, the first one first.
 * `refused` says so when Azure DevOps no longer takes the sign-in, which only a new one fixes, and
 * `offline` when there is no network. `noAccess` says that Azure DevOps doesn't give this sign-in the team.
 */
export type SprintRead = SprintFound | { refused: string } | { offline: string } | { noAccess: string };
export type SprintFound = { team: Team | null; sprints: SprintName[]; sprint: Sprint | null };

/** The current sprint of the team you follow as last read, maybe before this launch, and when, ISO. */
export type KnownSprint = { at: string; read: SprintFound };
