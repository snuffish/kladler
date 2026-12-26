// The Azure DevOps feature as main runs it (decision 0027): the sign-in, the sync process's lifetime, the PR inbox,
// the operations on one pull request in it, Claude's reads of them and new reviewer comments on your own. Main holds
// one and passes in everything that needs Electron, so nothing here imports it and tests pass fakes.

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blobBase64, blobLines, cacheRepo, withGenerated } from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import { askHost, type Host, type HostProcess } from "@moonvane/core/host-ask";
import { type ReadOnlyRequest, readOnlyReplyOf } from "@moonvane/core/read-only";
import { authHeader, type DevOpsSignIn, type signInFile, whoAmI } from "./account.js";
import { avatarPicture, type avatarRefOf } from "./avatar.js";
import { type BranchOf, type PullOf, pullFrom } from "./branch-pull.js";
import { BuildCauses, causeOf, causeRequest } from "./build-causes.js";
import {
  addedComments,
  allSeen,
  commentsKey,
  newComments,
  readSeenComments,
  type SeenComments,
  toWorkThrough,
  writeSeenComments,
} from "./comments.js";
import { type CriteriaCheck, criteriaOf, criteriaRequest } from "./criteria.js";
import { type DefinitionAsk, findDefinitions } from "./definitions.js";
import { type PushRange, pullDiff } from "./diff.js";
import { askEnd, endKey, type PullEnd, type PullEnds, readEnds, writeEnds } from "./ends.js";
import { type FirstRead, type FirstReadAsk, firstReadContext, firstReadOf, firstReadRequest } from "./first-read.js";
import { FirstReads } from "./first-reads.js";
import { type Follow, itemsOf, whenMerged, whenOpened } from "./follow.js";
import { type PullRef, SignInRefused, Unreachable } from "./get.js";
import { type ItemHistory, readHistory } from "./history.js";
import { type GroupedPull, groupPulls, keepVote, type PullKey, readSeen, reviewedHead, writeSeen } from "./inbox.js";
import {
  itemPicture,
  linkedPull,
  PullClosed,
  readItem,
  type WorkItemDetails,
  type WorkItemKey,
  yourId,
} from "./item.js";
import {
  commentsIn,
  draftOf,
  draftRequest,
  type ReplyDraft,
  type Summary,
  summaryOf,
  summaryRequest,
} from "./item-words.js";
import { isLatestPush, pullIterations, pushesSince } from "./iterations.js";
import { KeptInbox } from "./kept-inbox.js";
import { KEPT_ITEMS, type KnownItem } from "./known-items.js";
import { placeReview } from "./landing.js";
import { type LinkAsk, type Linkable, linkables } from "./links.js";
import { MentionNotes } from "./mention-notes.js";
import { type MergeAsk, type MergeState, mergePull } from "./merge.js";
import { type StateChoice, statesFor, type TypeStates, typeKey, typeStates } from "./moves.js";
import { type NamedRepo, readable } from "./never-read.js";
import { type DraftPull, type OpenedPull, openDraft } from "./open-pull.js";
import { type Approved, Outbox, seenOf, type Unsent, type Waits } from "./outbox.js";
import {
  PostError,
  type PostOutcome,
  type PostReply,
  type PostReview,
  postReply,
  postReReview,
  postReview,
  VOTES,
} from "./post.js";
import { PostingReviews, type SentReview } from "./posting.js";
import type {
  BuildCause,
  Builds,
  Definitions,
  DevOpsState,
  Discussion,
  Discussions,
  ExplainedBuild,
  FailedBuild,
  FoundItem,
  Inbox,
  InboxPull,
  KnownSprint,
  NewComment,
  Pull,
  SearchRead,
  SetAside,
  SprintRead,
  SprintSize,
  StandUp,
  SyncFailure,
  SyncProgress,
  TaskSuggestion,
  Team,
  TeamChoices,
  Teammate,
  Work,
  WorkSearch,
  WorkTrouble,
} from "./protocol.js";
import {
  type AskThread,
  type BranchNews,
  type PushRead,
  pushContext,
  pushReadOf,
  pushReadRequest,
  reopenedContext,
  suggestionsOf,
  type ThreadSuggestion,
  threadsReadRequest,
  unreadPushContext,
} from "./pull-ask.js";
import {
  bringInFix,
  checkoutFix,
  checkoutPull,
  fixDir,
  fixState,
  headOf,
  inPullWorktree,
  type PullCheckout,
  pruneCheckouts,
  pullOfWorktree,
  pushFix,
  readyToSolve,
  repairCheckouts,
  type Unpushed,
  unpushed,
  worktreeDir,
} from "./pull-clones.js";
import { heeding } from "./retry-after.js";
import { tokenRights } from "./rights.js";
import { findWork, type moreOf, moreWork } from "./search.js";
import { type Held, itemAt, NO_TROUBLE, SignedIn, type Unread } from "./signed-in.js";
import { splitRequest, splitsIn, tasksOf } from "./split.js";
import {
  defaultTeamOf,
  membersOf,
  NoAccess,
  readSprint,
  readTeams,
  type SprintChoice,
  sprintSizes,
  sprintsFrom,
} from "./sprint.js";
import { gapsIn, hasFacts, lastWorkday, type StandUpSession, standUpOf, standUpRequest } from "./stand-up.js";
import {
  type Asked,
  type Built,
  DevOpsSync,
  type Discussed,
  type SyncChild,
  type Synced,
  type Worked,
} from "./sync-child.js";
import { type PullThread, pullThreads } from "./threads.js";
import { type ViewedFile, ViewedFiles, viewedKey } from "./viewed.js";
import { readChanged } from "./work.js";
import { type WorkCopy, workCopyFile } from "./work-copy.js";
import {
  type Edit,
  type Linked,
  type LinkedPull,
  type Made,
  type Move,
  type Moved,
  type NewTasks,
  postChange,
  postComment,
  postLink,
  postTasks,
  type ReplyTo,
  type Sent,
  type SentBefore,
} from "./write.js";

/** The kept sign-in: `signInFile` over Electron's `safeStorage` in main. */
type SignInStore = ReturnType<typeof signInFile>;

/** What this needs of main's log. `error` logs and returns the message as the user sees it, with its error id. */
type DevOpsLog = { info(text: string): void; warn(text: string): void; error(context: string, err: unknown): string };

/** The inbox as it is now; `added` is null when the new comments didn't change, else the ones a sync just found. */
type Change = (inbox: Inbox, added: NewComment[] | null) => void;

/** Organizations whose pull requests didn't come at all: what was known of them is kept. */
const unread = (failures: SyncFailure[]) => failures.filter((f) => !f.partial).map((f) => f.organization);

/** A pull request in the inbox, the sign-in it was read with and whose inbox it is. */
type SignedPull = { pull: InboxPull; auth: string; person: SignedIn };

/** Claude's read of a push, and the open threads it was asked about. */
type ReadPush = { read: PushRead; threads: AskThread[] };

/** A pull request to open in a session: the folder its worktree has, and what puts its branch there. */
export type PullSession = { pull: InboxPull; cwd: string; checkout: () => Promise<string> };

const notYours = (id: number) => `!${id} isn't yours: only your own pull requests are worked on here`;

/** A pull request's branch in MoonVane's worktree: the folder, the commit it is at and the files it changes. */
type CheckedOut = { cwd: string; head: string; files: FirstReadAsk["files"] };

/** The worktree moved on to newer commits while Claude read it, so the answer may mix the two. */
class BranchMoved extends Error {}

const NO_READING = "Settings › Accounts has Claude read no code in this repository";
const NO_DISCUSSIONS = "Settings › Accounts has Claude read no discussions";
const SIGNED_IN_ANEW = "You are signed in anew since you opened the item, so nothing was sent. Open it again.";

/** Work items as they were read, with nothing gone wrong since. */
const shown = ({ at, items, failures }: Pick<WorkCopy, "at" | "items" | "failures">): Work => ({
  state: "synced",
  at,
  items,
  failures,
  ...NO_TROUBLE,
});

/** Whether a sync error came from Azure DevOps refusing the sign-in or an expired CLI login. */
const isSignInRefused = (error: string) => /refused the sign-in|has no sign-in MoonVane can use/i.test(error);

/** What a failed read says beside the last good one. */
const troubleOf = (error: string, next: Date | null): WorkTrouble => ({
  error,
  signInRefused: isSignInRefused(error),
  offline: error === new Unreachable().message,
  next: next?.toISOString() ?? null,
});

const forEveryOrganization = (signIn: DevOpsSignIn) => signIn.kind === "token" && signIn.organization === undefined;

/** The day where you are, `YYYY-MM-DD`: Sweden writes a date so. */
const localDay = (now: Date) => now.toLocaleDateString("sv-SE");

/** Keeps email on teammates only when two distinct people share a display name. */
function disambiguatedTeammates(
  members: readonly (Teammate & { account: string })[],
  extra: readonly { id: string; name: string }[] = [],
): Teammate[] {
  const everyone = [...members.map(({ id, name }) => ({ id, name })), ...extra];
  return members.map(({ account, ...person }) => {
    const collides = everyone.some((o) => o.id !== person.id && o.name.toLowerCase() === person.name.toLowerCase());
    return collides ? { ...person, email: account } : person;
  });
}

export class AzureDevOps {
  private readonly sync: DevOpsSync;
  /** The one signed in, as far as anyone has said, with what was read as them; before the first sync, whose the copy is. */
  private person = new SignedIn(null, { state: "signed-out" });
  /** While a new sign-in is being kept, nothing is read with the one before. */
  private signingIn = false;
  private readonly listeners: Change[] = [];
  private readonly workListeners: ((work: Work) => void)[] = [];
  /** The last good list, for the next launch. */
  private readonly keptInbox: KeptInbox;
  /** Your work items as last read, kept for a launch without network (plan DO5). */
  private readonly workCopy: ReturnType<typeof workCopyFile>;
  /** Whom each read on its way was asked for. */
  private readonly askedFor = new Map<Asked, SignedIn>();
  private readonly discussionListeners: ((discussions: Discussions, added: Discussion[]) => void)[] = [];
  /** Why each failed build failed, as Claude reads it. */
  private readonly causes = new BuildCauses(
    (build) =>
      this.causeOfBuild(build).catch((err: unknown) => {
        this.deps.log.error("Claude's read of a failed build", err);
        throw err;
      }),
    () => {
      const { builds } = this.person;
      if (builds.state === "synced") this.setBuilds({ ...builds, items: this.explained(builds.items) });
    },
  );
  private readonly buildListeners: ((builds: Builds) => void)[] = [];
  /** Which mentions in your discussions are new since the first read. */
  private readonly mentions: MentionNotes;
  /** What you approved while offline. */
  private readonly outbox: Outbox;
  private readonly outboxListeners: ((waiting: readonly Unsent[]) => void)[] = [];
  /** The worktrees Claude reads now for what you asked about an item. */
  private readonly checking = new Set<{ tree: string }>();
  /** Comments that got no answer, by draft: each is looked for before it is sent again, also after a new sign-in. */
  private readonly unsure = new Map<string, SentBefore>();
  /** Moves that got no answer, by `itemAt`, as `unsure` keeps comments. */
  private readonly unsureMoves = new Map<string, (Move | Edit)[]>();
  /** The text of each draft that has arrived, so a sheet that is still open doesn't send it again. */
  private readonly arrived = new Map<string, string>();
  /** The items a comment or a move is on its way to, by `itemAt`. */
  private readonly sending = new Set<string>();
  /** What you voted on and its head then, for the inbox's groups and the push your vote was on. */
  private readonly seenFile: string;
  /** Where MoonVane's clones of teammates' repositories and their PR worktrees live (decision 0012). */
  private readonly clones: string;
  /** Your pull requests being merged now, by `endKey`: each merge is sent once. */
  private readonly merging = new Set<string>();
  /** The search for a definition running now or last. */
  private search: AbortController | null = null;
  private readonly firstReads: FirstReads;
  /** The reviewers' comments you have seen on each of your own pull requests. */
  private readonly commentsFile: string;
  /** Settles once the last change of that file is written, or has failed. */
  private seenChanged: Promise<void> = Promise.resolve();
  /** How the pull requests that left the inbox under review ended, kept for History. */
  private readonly endsFile: string;
  private ends: PullEnds = {};
  private endsKept: Promise<void> = Promise.resolve();
  /** The files you marked viewed in each pull request. */
  private readonly viewed: ViewedFiles;
  /** How far each review you posted has come, until the window has put its drafts away. */
  private readonly posting: PostingReviews;

  constructor(
    private readonly deps: {
      /**
       * The profile folder, where pull-reviews.json, pull-comments.json, pull-viewed.json, pull-posting.json, pull-list.json,
       * first-reads.json, devops-mentions.json, devops-outbox.json, pull-blobs and pull-clones are kept.
       */
      profile: string;
      signIns: SignInStore;
      forkSync: () => SyncChild;
      /** Forks Claude's read-only host (decision 0007) in a pull request's worktree. */
      forkHost: (cwd: string) => HostProcess;
      /** Settings › Accounts' Code in PRs and branches, Per-repo opt out and team, as they are now. */
      readSettings: () => {
        readCode: boolean;
        readDiscussions: boolean;
        neverRead: Record<string, string>;
        team: Team | null;
      };
      /** The folders of the open review sessions, whose worktrees stay when their pull requests leave the inbox. */
      reviewFolders: () => readonly string[];
      fetch: typeof fetch;
      log: DevOpsLog;
    },
  ) {
    this.seenFile = join(deps.profile, "pull-reviews.json");
    this.commentsFile = join(deps.profile, "pull-comments.json");
    this.endsFile = join(deps.profile, "pull-ends.json");
    this.clones = join(deps.profile, "pull-clones");
    this.keptInbox = new KeptInbox(join(deps.profile, "pull-list.json"));
    this.workCopy = workCopyFile(join(deps.profile, "devops-work.json"));
    this.mentions = new MentionNotes(join(deps.profile, "devops-mentions.json"));
    this.outbox = new Outbox(join(deps.profile, "devops-outbox.json"), () => {
      for (const fn of this.outboxListeners) fn(this.outbox.waiting());
    });
    this.viewed = new ViewedFiles(join(deps.profile, "pull-viewed.json"));
    this.posting = new PostingReviews(join(deps.profile, "pull-posting.json"), (what, err) =>
      deps.log.error(what, err),
    );
    this.firstReads = new FirstReads(
      join(deps.profile, "first-reads.json"),
      (pull) =>
        this.firstRead(pull).catch((err: unknown) => {
          deps.log.error(`Claude's first read of pull request ${pull.id}`, err);
          throw err;
        }),
      () => {
        if (this.inbox.state === "synced") this.tell(null);
      },
    );
    this.sync = new DevOpsSync(deps.forkSync, (what) => this.request(what), {
      synced: (result) => this.synced(result),
      worked: (result) => this.worked(result),
      discussed: (result) => this.discussed(result),
      progress: (step) => {
        if (this.askedFor.get("sync") === this.person) this.progressed(step);
      },
      built: (result) => this.built(result),
      failed: (error, what, next) => {
        deps.log.warn(`azure devops: ${error}`);
        if (what.includes("work")) this.setWork(this.workFailed(error, next));
        if (what.includes("discussions")) this.setDiscussions(this.discussionsFailed(error, next));
        if (what.includes("builds")) this.setBuilds(this.buildsFailed(error, next));
        if (!what.includes("sync")) return;
        this.person.lastSync = { error };
        this.set(this.failed(error), false);
      },
    });
  }

  /** Starts the sync when a sign-in is kept; one that can't be read is shown in Settings › Accounts instead. */
  async start(): Promise<void> {
    const { person } = this;
    // Kept reads load before the first sync asks for new ones; without them every waiting PR would be read again.
    await this.firstReads.load().catch((err: unknown) => this.deps.log.error("reading first-reads.json", err));
    try {
      this.ends = await readEnds(this.endsFile);
    } catch (err) {
      this.deps.log.error("reading pull-ends.json", err);
    }
    await this.viewed.load().catch((err: unknown) => this.deps.log.error("reading pull-viewed.json", err));
    await this.mentions.load().catch((err: unknown) => this.deps.log.error("reading devops-mentions.json", err));
    await this.outbox.load().catch((err: unknown) => this.deps.log.error("reading devops-outbox.json", err));
    // Before the first sync: until it, no pull request can be opened, and nothing else touches the clones.
    await repairCheckouts(this.clones).catch((err: unknown) => this.deps.log.error("repairing PR worktrees", err));
    const signIn = await this.deps.signIns.read().catch(() => undefined);
    // Signed out, and what was read still there: the quit came between the two, or it couldn't be deleted.
    if (signIn === null) {
      await this.keptInbox.remove().catch((err: unknown) => this.deps.log.error("removing pull-list.json", err));
      await this.workCopy.clear().catch((err: unknown) => this.deps.log.error("deleting devops-work.json", err));
      await this.outbox.only(null).catch((err: unknown) => this.deps.log.error("deleting devops-outbox.json", err));
    }
    if (!signIn) return;
    const [kept, copy] = await Promise.all([
      this.keptInbox.read().catch((err: unknown) => {
        this.deps.log.error("reading pull-list.json", err);
        return null;
      }),
      this.keptWork(person),
    ]);
    // You signed in or out meanwhile, which starts or stops the sync itself, and both were the account's before.
    if (person.isOver) return;
    this.set(kept ? { ...kept, state: "synced", error: null, kept: true } : { state: "syncing" }, false);
    if (copy) {
      person.id = copy.account;
      person.takeOver({ ...copy, work: shown(copy) });
    }
    this.setWork(copy ? person.work : { state: "syncing" });
    this.setDiscussions({ state: "syncing" });
    this.setBuilds({ state: "syncing" });
    this.sync.start();
  }

  /** What the last launch read, until this one has read again. */
  private async keptWork(person: SignedIn): Promise<WorkCopy | null> {
    try {
      return await this.workCopy.read();
    } catch (err) {
      person.copyLost = this.deps.log.error("reading devops-work.json", err);
      return null;
    }
  }

  /** Stops the sync process for good, as at quit. */
  stop(): void {
    this.sync.stop();
  }

  /** Who the kept sign-in is, asked of Azure DevOps each time, since a token can be revoked or run out meanwhile. */
  async account(): Promise<DevOpsState> {
    let via: DevOpsSignIn["kind"] | null = null;
    try {
      const signIn = await this.deps.signIns.read();
      if (!signIn) return { state: "signed-out" };
      via = signIn.kind;
      const signedIn = await this.signedInAs(signIn);
      return { ...signedIn, sync: this.person.lastSync };
    } catch (err) {
      this.deps.log.error("reading the Azure DevOps sign-in", err);
      return { state: "error", via, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Signs in and syncs. Kept only once Azure DevOps takes it, so a wrong token never replaces a working sign-in. */
  async signIn(signIn: DevOpsSignIn): Promise<DevOpsState> {
    const next = await this.signedInAs(signIn);
    if (!this.outbox.isFor(next.account.id))
      throw new Error(
        "What was approved with another sign-in still waits to go out. Sign in the way you did then, or sign out, which drops it.",
      );
    // What the account before held goes before the new sign-in is kept (issue 570): a sync on its way dies with its
    // process, and an operation that finds its pull request afterwards finds none, so nothing pairs it with this one.
    this.signingIn = true;
    this.sync.stop();
    this.become(next.account.id === this.person.id ? next.account.id : null);
    try {
      await this.keptInbox.remove();
      // A new token for the same person keeps their work items and what they opened, with the time they were read.
      if (this.person.work.state !== "synced") await this.workCopy.clear();
      // With nothing that waits, what a broken file left may be anyone's.
      if (this.outbox.waiting().length === 0 && !this.outbox.isSending()) await this.outbox.only(null);
      await this.deps.signIns.write(signIn);
      // An item asked for before it was kept was read with the sign-in before.
      this.become(next.account.id);
    } finally {
      this.signingIn = false;
      // A sign-in that couldn't be kept leaves the one before, which syncs again.
      this.sync.start();
    }
    return next;
  }

  /** Asks Azure DevOps who `signIn` is and, for a token for one organization, which rights it has. */
  private async signedInAs(signIn: DevOpsSignIn): Promise<Extract<DevOpsState, { state: "signed-in" }>> {
    const auth = await authHeader(signIn);
    const account = await whoAmI(signIn, auth, this.deps.fetch);
    const [organization] = account.organizations;
    const rights =
      signIn.kind === "token" && signIn.organization !== undefined && organization !== undefined
        ? await tokenRights(organization, account.id, auth, this.deps.fetch)
        : null;
    return { state: "signed-in", via: signIn.kind, account, sync: null, stops: forEveryOrganization(signIn), rights };
  }

  /** The teams you can follow, in every organization the sign-in reaches. */
  async teams(): Promise<TeamChoices> {
    const signIn = await this.keptSignIn();
    const auth = await authHeader(signIn);
    const { organizations } = await whoAmI(signIn, auth, this.deps.fetch);
    return readTeams(organizations, auth, this.deps.fetch);
  }

  /** A sprint of the followed team, the current one for null; no team when the sign-in doesn't reach its organization. */
  async sprint(team: Team, id: string | null): Promise<SprintRead> {
    const { person } = this;
    const changed = new Error("The Azure DevOps sign-in changed while the sprint was read.");
    try {
      const signIn = await this.keptSignIn();
      const auth = await authHeader(signIn);
      const { id: account, organizations } = await whoAmI(signIn, auth, this.deps.fetch);
      if (!organizations.includes(team.organization)) return { team: null, sprints: [], sprint: null };
      const read = await readSprint(team, id, localDay(new Date()), auth, this.deps.fetch);
      if (this.person !== person && this.person.id !== account) throw changed;
      this.person.readFrom.add(team.organization);
      const found = { team, ...read };
      this.keepSprint(account, found, id === null);
      return found;
    } catch (err) {
      if (err === changed || this.person !== person) throw changed;
      const refused = err instanceof Error ? err.message : String(err);
      if (isSignInRefused(refused)) return { refused };
      if (err instanceof Unreachable) return { offline: err.message };
      if (err instanceof NoAccess) return { noAccess: err.message };
      throw err;
    }
  }

  /** What a sprint that was read as `account` leaves with who is signed in: the current one shows first the next time. */
  private keepSprint(account: string, read: KnownSprint["read"], current: boolean): void {
    const { person } = this;
    // Azure DevOps has just said it, also when no sync has asked yet.
    person.id ??= account;
    // The Azure CLI can be signed in as someone else, which no sync has noticed: their sprint isn't this one's.
    if (!current || person.id !== account) return;
    person.sprint = { at: new Date().toISOString(), read };
    this.keepCopy();
  }

  /** How many items each of these sprints of the followed team has, by its id. */
  async sprintSizes(team: Team, ids: readonly string[]): Promise<Record<string, SprintSize>> {
    return sprintSizes(team, ids, await this.auth(), this.deps.fetch);
  }

  /** The organizations the sign-in reaches, where an item with a number may be (plan DO9). */
  async organizations(): Promise<string[]> {
    const signIn = await this.keptSignIn();
    return (await whoAmI(signIn, await authHeader(signIn), this.deps.fetch)).organizations;
  }

  /** The team's current sprint as it was last read, to show while it is read again; null when it wasn't yet. */
  knownSprint(team: Team): KnownSprint | null {
    const known = this.person.sprint;
    const of = known?.read.team;
    return of?.organization === team.organization && of.id === team.id ? known : null;
  }

  /** Gives how many changes you approved still wait, which stops it unless `drops` is that many; 0 once signed out. */
  async signOut(drops = 0): Promise<number> {
    const waits = this.outbox.waiting().length;
    if (waits > 0 && waits !== drops) return waits;
    // What they held goes at once, and a sync on its way dies with its process.
    this.sync.stop();
    this.become(null, { state: "signed-out" });
    // All go even when one can't.
    const gone = await Promise.allSettled([
      this.deps.signIns.clear(),
      this.keptInbox.remove(),
      this.workCopy.clear(),
      this.outbox.only(null),
    ]);
    for (const g of gone) if (g.status === "rejected") throw g.reason;
    return 0;
  }

  /**
   * What is read from now on is read as `id`, null while nobody has said who, and until then `next` shows. The same
   * person keeps their work items and what they opened.
   */
  private become(id: string | null, next: Unread = { state: "syncing" }): void {
    const before = this.person;
    before.drop();
    const person = new SignedIn(id, next);
    this.person = person;
    if (id !== null && id === before.id) person.takeOver(before.handOn());
    this.firstReads.stop();
    const commented = before.fresh.length > 0;
    if (commented || before.inbox.state !== next.state) this.tell(commented ? [] : null);
    if (before.work.state !== next.state) this.setWork(person.work);
    if (before.discussions.state !== next.state) this.setDiscussions(next);
    if (before.builds.state !== next.state) this.setBuilds(next);
  }

  /**
   * Azure DevOps answered that someone else is signed in, `id` when it said who: everything but `reading`, which is
   * being read as them already, is read anew. Resolves once what was kept of the one before is gone too.
   */
  private async nowSomeoneElse(id: string | null, reading: Asked | null): Promise<void> {
    this.become(id);
    // At once rather than each when its turn comes, since there is nothing to show until then.
    if (this.sync.running) this.sync.syncAll(reading);
    else this.sync.start();
    await Promise.all([this.keptInbox.remove(), this.workCopy.clear()]);
  }

  private get inbox(): Held {
    return this.person.inbox;
  }

  /** The PR inbox (plan M3, R3), each pull request with its first read, and your own with its threads to work through. */
  state(): Inbox {
    const inbox = this.inbox;
    if (inbox.state !== "synced") return inbox;
    return {
      ...inbox,
      pulls: inbox.pulls.map((p) => ({
        ...p,
        firstRead: this.firstReads.stateOf(p),
        toWorkThrough: p.group === "yours" ? (this.person.workThrough.get(commentsKey(p)) ?? null) : null,
        ...this.viewedOf(p),
      })),
    };
  }

  /**
   * After Settings › Accounts' Code in PRs and branches or Per-repo opt out changed: the first reads follow, and reads
   * of what Claude may no longer read are forgotten, a running one included once it ends. The logs of failed builds too.
   */
  readSettingsChanged(): void {
    const { builds } = this.person;
    if (builds.state === "synced") {
      this.causes.want(this.readable(builds.items));
      this.setBuilds({ ...builds, items: this.explained(builds.items) });
    }
    // The list of an earlier run names old heads: the first sync asks for the reads.
    if (this.inbox.state === "synced" && !this.inbox.kept) this.wantReads(this.inbox);
    else this.firstReads.stop();
    this.forgetChecks();
  }

  /** Drops what Claude found of items' criteria in the repositories it may no longer read. */
  private forgetChecks(): void {
    this.person.forgetChecks((repository) => this.mayRead(repository));
    this.keepCopy();
  }

  /** `fn` gets the inbox on each change, and the comments a sync just added when the new comments change. */
  onChange(fn: Change): void {
    this.listeners.push(fn);
  }

  workState(): Work {
    return this.person.work;
  }

  /** `fn` gets your work items after each read, and when a read fails. */
  onWork(fn: (work: Work) => void): void {
    this.workListeners.push(fn);
  }

  /** You pressed Try again: your work items are read now, or once more after the read on its way. */
  readWorkNow(): void {
    // Before any good read there is nothing to keep showing, so the view says it is reading.
    if (this.person.work.state === "failed") this.setWork({ state: "syncing" });
    this.readNow("work", this.person.work.state === "signed-out");
  }

  /** You pressed ⌘R or Try again on My work: work items, discussions and failed builds are all read now. */
  readMyWorkNow(): void {
    this.readWorkNow();
    this.readDiscussionsNow();
    this.readBuildsNow();
  }

  /** The same for your pull requests. */
  readPullsNow(): void {
    if (this.inbox.state === "failed") this.set({ state: "syncing" }, false);
    this.readNow("sync", this.inbox.state === "signed-out");
  }

  /** Whether the sign-in may reach `organization`: you are signed in, and what it was last seen to reach has it. */
  reaches(organization: string): boolean {
    if (this.inbox.state === "signed-out") return false;
    const { reached } = this.person;
    const its = organization.toLowerCase();
    return reached === null || reached.some((one) => one.toLowerCase() === its);
  }

  /** Opens a draft pull request, as you: only your press may ask for it, on Landing or a cloud session (decision 0088). */
  async openDraft(ask: DraftPull): Promise<OpenedPull> {
    const opened = await openDraft(ask, await this.auth(), this.deps.fetch);
    this.deps.log.info(
      `azure devops: ${opened.already ? "found" : "opened draft"} pull request ${opened.pull.id} from ${ask.source}`,
    );
    this.readPullsNow();
    return opened;
  }

  /** The pull request of a branch, asked now: a cloud session's, which no sync may know yet (plan CA3). */
  async pullFrom(branch: BranchOf): Promise<PullOf | null> {
    return pullFrom(branch, await this.auth(), this.deps.fetch);
  }

  /** A process that couldn't be started is tried again; it reads everything once it is ready. */
  private readNow(what: Asked, signedOut: boolean): void {
    if (this.signingIn) return;
    if (!signedOut && !this.sync.running) this.sync.start();
    else void this.sync.sync(what);
  }

  /**
   * What Claude writes for your stand-up from your items, pull requests and `sessions` since the last working day
   * (plan DO20). `sessionsSince` gives those you worked in since a time.
   */
  async standUp(
    now: Date,
    sessionsSince: (since: Date) => Promise<StandUpSession[]>,
    sinceDay?: string,
  ): Promise<StandUp> {
    const { person } = this;
    const { work, inbox } = person;
    const parsedSince = sinceDay && /^(\d{4})-(\d{2})-(\d{2})$/.exec(sinceDay);
    const since = parsedSince
      ? new Date(Number(parsedSince[1]), Number(parsedSince[2]) - 1, Number(parsedSince[3]), 9)
      : lastWorkday(now);
    const signIn = await this.keptSignIn();
    const auth = await authHeader(signIn);
    const { id, organizations } = await whoAmI(signIn, auth, this.deps.fetch);
    if (person.id !== null && person.id !== id) {
      // The Azure CLI was signed in as someone else since the last read, so the kept items aren't theirs.
      void this.sync.sync("work");
      throw new Error("You are signed in to Azure DevOps as someone else now. Try again when their items are read.");
    }
    const [{ items: changed, failures }, sessions] = await person.read(
      () =>
        Promise.all([
          readChanged(since, organizations, auth, this.deps.fetch, person.known.states, (org) =>
            yourId(org, auth, this.deps.fetch, person.known.you),
          ),
          sessionsSince(since),
        ]),
      "The Azure DevOps sign-in changed while the stand-up was written.",
    );
    const yours = inbox.state === "synced" ? inbox.pulls.filter((p) => p.group === "yours") : [];
    const facts = {
      since,
      changed,
      open: work.state === "synced" ? work.items : [],
      pulls: readable(yours, this.deps.readSettings().neverRead),
      sessions,
    };
    const kept = { since: since.toISOString(), gaps: gapsIn(failures, work, inbox) };
    if (!hasFacts(facts)) return { ...kept, text: null };
    const text = await this.askAlone("stand-up", (cwd) => this.askRead(standUpRequest(cwd, facts), standUpOf));
    return { ...kept, text };
  }

  discussionsState(): Discussions {
    return this.person.discussions;
  }

  /** `fn` gets your discussions after each read, and when a read fails; `added` are those a read just found you mentioned in. */
  onDiscussions(fn: (discussions: Discussions, added: Discussion[]) => void): void {
    this.discussionListeners.push(fn);
  }

  /** You pressed Try again: your discussions are read now, unless a read is on its way. */
  readDiscussionsNow(): void {
    if (this.person.discussions.state === "failed") this.setDiscussions({ state: "syncing" });
    this.readNow("discussions", this.person.discussions.state === "signed-out");
  }

  /** Not now to the mention that waits in a discussion, or that taken back; rejects when it couldn't be kept. */
  async setAside({ organization, id, comment, aside }: SetAside): Promise<void> {
    const read = this.person.discussions;
    const items = read.state === "synced" ? read.items : [];
    const at = items.findIndex((d) => d.organization === organization && d.id === id && d.comment.id === comment);
    const found = items[at];
    // A read has brought an answer or a later mention since the window showed this one.
    if (read.state !== "synced" || !found) throw new Error(`#${id} has changed since. Look at it again.`);
    const { discussion, written } = this.mentions.setAside(found, aside);
    this.setDiscussions({ ...read, items: items.with(at, discussion) });
    try {
      await written;
    } catch (err) {
      throw new Error(this.deps.log.error("keeping what you set aside", err));
    }
  }

  buildsState(): Builds {
    return this.person.builds;
  }

  /** `fn` gets the failed builds on your branches after each read, and when a read fails. */
  onBuilds(fn: (builds: Builds) => void): void {
    this.buildListeners.push(fn);
  }

  /** You pressed Try again: your builds are read now, unless a read is on its way. */
  readBuildsNow(): void {
    if (this.person.builds.state === "failed") this.setBuilds({ state: "syncing" });
    this.readNow("builds", this.person.builds.state === "signed-out");
  }

  /** A work item as it was last read, to show while it is read again; null when it wasn't yet. */
  knownItem(key: WorkItemKey): KnownItem | null {
    return this.person.knownItem(key);
  }

  /** The repositories of the pull requests that the items you opened link: Claude can be asked to read them too. */
  linkedRepositories(): NamedRepo[] {
    return this.person
      .items()
      .flatMap(({ organization, pulls }) => pulls.flatMap((p) => ("error" in p ? [] : [{ ...p, organization }])));
  }

  /** A work item with all its page shows, read now (plan DO4). */
  async item(key: WorkItemKey): Promise<WorkItemDetails> {
    const { person } = this;
    const item = await person.open(key, async () => readItem(key, await this.auth(), this.deps.fetch, person.known));
    if (person.isOver) return item;
    this.keepCopy();
    // So that it can be moved without network. When it can't be read now, the menu asks again.
    if (!person.typesRead.has(typeKey(item))) this.readType(item).catch(() => undefined);
    return person.withRight(item);
  }

  /**
   * Claude holds an opened item's criteria against its open pull request (plan DO18), and what it found is kept with the
   * item. The same asked again while it runs is that one.
   */
  checkCriteria(key: WorkItemKey, pullId: number, criteria: string[]): Promise<CriteriaCheck> {
    return this.person.askOnce(["criteria", itemAt(key), pullId, criteria], () =>
      this.askCriteria(key, pullId, criteria),
    );
  }

  private async askCriteria(key: WorkItemKey, pullId: number, criteria: string[]): Promise<CriteriaCheck> {
    const { person } = this;
    const check = await this.askLinked(key, pullId, async ({ cwd, files, pull, head }) => {
      const ask = { id: pullId, title: pull.title, source: pull.source, files, criteria };
      const found = await this.askRead(criteriaRequest(cwd, ask), (output) => criteriaOf(output, cwd, criteria));
      return { at: new Date().toISOString(), pull: pullId, repositoryId: pull.repositoryId, head, criteria: found };
    });
    person.checked(key, check);
    this.keepCopy();
    return check;
  }

  /** Has Claude read the branch of an open pull request that an opened item links. Its answer goes to who asked only. */
  private async askLinked<T>(
    key: WorkItemKey,
    pullId: number,
    ask: (at: CheckedOut & { pull: Awaited<ReturnType<typeof linkedPull>> }) => Promise<T>,
  ): Promise<T> {
    const linked = this.person.item(key)?.pulls.find((p) => p.id === pullId);
    if (!linked || "error" in linked) throw new Error(`!${pullId} isn't among the item's pull requests`);
    const { organization } = key;
    const { repositoryId } = linked;
    if (!this.mayRead({ organization, repositoryId })) throw new Error(NO_READING);
    return this.forYou(async () => {
      const auth = await this.auth();
      const pull = await linkedPull({ organization, repositoryId, id: pullId }, auth, this.deps.fetch);
      // It may not be in the inbox, whose sync removes the worktrees of others.
      const reading = { tree: worktreeDir(this.clones, pull) };
      this.checking.add(reading);
      try {
        return await this.readCode(pull, null, auth, (at) => ask({ ...at, pull }));
      } finally {
        this.checking.delete(reading);
      }
    });
  }

  /** What Claude answers, unless someone else is signed in by then. */
  private forYou<T>(ask: () => Promise<T>): Promise<T> {
    return this.person.read(ask, "The Azure DevOps sign-in changed while Claude read.");
  }

  /**
   * Claude drafts your reply to the discussion of an opened item (plan DO15), from the item and, when it links an open
   * pull request that Claude may read, its code. Nothing is sent. The same asked again while it runs is that one.
   */
  draftReply(key: WorkItemKey, anyway = false): Promise<ReplyDraft> {
    return this.aboutDiscussion(key, anyway ? "anyway" : null, async (item): Promise<ReplyDraft> => {
      // The newest, whose code is the current try.
      const pull = item.pulls
        .toSorted((a, b) => b.id - a.id)
        .find(
          (p) => !("error" in p) && p.status === "active" && this.mayRead({ ...p, organization: key.organization }),
        );
      const draft = (cwd: string, source: string | null) =>
        this.askRead(draftRequest(cwd, item, source, anyway), (output) => draftOf(output, cwd, item, anyway));
      const alone = () => this.askAlone("reply", (cwd) => draft(cwd, null));
      if (!pull) return alone();
      return this.askLinked(key, pull.id, ({ cwd, pull: { source } }) => draft(cwd, source)).catch((err: unknown) => {
        // It was merged since the item was read, and the discussion is still there to answer.
        if (err instanceof PullClosed) return alone();
        throw err;
      });
    });
  }

  /** Claude sums up the discussion of an opened item, up to and with the comment `upTo` (plan DO15); null when it may read none. */
  async sumUp(key: WorkItemKey, upTo: number): Promise<Summary | null> {
    // It comes by itself with a long discussion, so there is nobody to tell that Settings says no.
    if (!this.deps.readSettings().readDiscussions) return null;
    const { summaries } = this.person;
    return this.aboutDiscussion(key, upTo, async (item) => {
      // Later comments can overturn an earlier decision, so they are part of what the summary depends on.
      const of = JSON.stringify(commentsIn(item));
      const kept = summaries.get(itemAt(key));
      if (kept?.of === of && kept.summary.upTo === upTo) return kept.summary;
      const summary = await this.askAlone("summary", (cwd) =>
        this.askRead(summaryRequest(cwd, item, upTo), (output) => summaryOf(output, upTo)),
      );
      summaries.set(itemAt(key), { of, summary });
      return summary;
    });
  }

  /** One ask of Claude about the discussion of an opened item, joined while it runs, and none where Settings says no. */
  private async aboutDiscussion<T extends ReplyDraft | Summary>(
    key: WorkItemKey,
    upTo: number | "anyway" | null,
    ask: (item: WorkItemDetails) => Promise<T>,
  ): Promise<T> {
    const refuse = () => {
      if (!this.deps.readSettings().readDiscussions) throw new Error(NO_DISCUSSIONS);
    };
    refuse();
    const item = this.person.item(key);
    if (!item) throw new Error(`#${key.id} has to be read again first`);
    const comments = commentsIn(item);
    // Claude would answer your own words, as someone else's.
    if (item.failed && !comments.some((c) => c.author.you))
      throw new Error(`Azure DevOps may not have said which comments are yours: ${item.failed}`);
    return this.person.askOnce(["discussion", itemAt(key), upTo, comments], async () => {
      const said = await this.forYou(() => ask(item));
      refuse();
      return said;
    });
  }

  /**
   * The tasks Claude suggests for an item (plan DO19), from its text as it is now and how `team`, the one you follow,
   * split others in its current sprint. Nothing is created.
   */
  async suggestTasks(key: WorkItemKey, team: Team | null): Promise<TaskSuggestion> {
    const { person } = this;
    const changed = "The Azure DevOps sign-in changed while Claude split the item.";
    const { item, like } = await person.read(() => this.splitLike(key, team), changed);
    const tasks = await person.read(
      () => this.askAlone("split", (cwd) => this.askRead(splitRequest(cwd, item, like), tasksOf)),
      changed,
    );
    return { tasks, like: like.map((l) => l.id) };
  }

  /** An item as it is now, and the items `team` split in its current sprint. */
  private async splitLike(key: WorkItemKey, team: Team | null) {
    const item = await this.item(key);
    const follows = team !== null && team.organization === item.organization && team.project === item.project;
    const read = follows ? (this.knownSprint(team)?.read ?? (await this.sprint(team, null))) : null;
    if (read && !("sprint" in read))
      throw new Error("refused" in read ? read.refused : "offline" in read ? read.offline : read.noAccess);
    const like = await splitsIn(
      item.organization,
      read?.sprint?.items ?? [],
      item.id,
      await this.auth(),
      this.deps.fetch,
    );
    return { item, like };
  }

  /** The people in the team you follow, who can get an opened item's tasks; none for an item of another project. */
  async teammates(key: WorkItemKey): Promise<Teammate[]> {
    const item = this.person.item(key);
    if (!item) throw new Error(`#${key.id} isn't open`);
    const { team } = this.deps.readSettings();
    if (team?.organization !== item.organization || team.project !== item.project) return [];
    const { accounts } = this.person;
    const members = await membersOf(team, await this.auth(), this.deps.fetch);
    for (const { id, account } of members) accounts.set(id, account);
    return disambiguatedTeammates(members);
  }

  /** The people a comment on an item can name: the team you follow, or its project's own team in another project. */
  async people(key: WorkItemKey): Promise<Teammate[]> {
    const item = this.person.item(key) ?? (await this.item(key));
    const { organization, project } = item;
    const { team } = this.deps.readSettings();
    const auth = await this.auth();
    const { fetch } = this.deps;
    const follows = team?.organization === organization && team.project === project;
    const of = follows ? team : await defaultTeamOf(organization, project, auth, fetch);
    const onItem = [
      item.assigned,
      item.createdBy,
      ...("error" in item.comments ? [] : item.comments.map((c) => c.author)),
    ].flatMap((p) => (p?.id ? [{ id: p.id, name: p.name }] : []));
    return disambiguatedTeammates(await membersOf(of, auth, fetch), onItem);
  }

  /** What a comment on an item can link: what has the number asked for, or what the words may mean in its project. */
  async linkables(key: WorkItemKey, ask: LinkAsk): Promise<Linkable[]> {
    const item = this.person.item(key) ?? (await this.item(key));
    return linkables(ask, item, await this.auth(), this.deps.fetch);
  }

  /**
   * What `search` asks for in the project of the team you follow (plan DO9); null until you follow one. Ends the
   * search before it.
   */
  async findItems(search: WorkSearch): Promise<SearchRead> {
    const { person } = this;
    const signal = person.search();
    const { team } = this.deps.readSettings();
    if (!team) return null;
    try {
      const found = await findWork(team, search, await this.auth(), this.deps.fetch, person.known, signal);
      person.readFrom.add(team.organization);
      return found;
    } catch (err) {
      const refused = err instanceof Error ? err.message : String(err);
      if (isSignInRefused(refused)) return { refused };
      throw err;
    }
  }

  /** The items of a search's `rest` with these numbers. */
  async moreItems({ ids, ...project }: ReturnType<typeof moreOf>): Promise<FoundItem[]> {
    const { known } = this.person;
    return moreWork(project, ids, await this.auth(), this.deps.fetch, known);
  }

  /** The last changes of an opened item, or those before the one numbered `before` (plan DO13). */
  async history(key: WorkItemKey, before: number | null): Promise<ItemHistory> {
    const { person } = this;
    const rev = person.item(key)?.rev ?? 0;
    return readHistory(key, { before, rev }, await this.auth(), this.deps.fetch, person.known);
  }

  /** What you approved while offline, in the order it goes out. Throws why, when what waited before this launch is lost. */
  waiting(): readonly Unsent[] {
    if (this.outbox.lost) throw this.outbox.lost;
    return this.outbox.waiting();
  }

  /** Calls `fn` each time what waits has changed. */
  onWaiting(fn: (waiting: readonly Unsent[]) => void): void {
    this.outboxListeners.push(fn);
  }

  /** Drops one that waits. */
  dropWaiting(key: string): Promise<void> {
    return this.outbox.remove(key);
  }

  /** Sends one that was held, now that you were told how the item has changed. */
  async sendHeld(key: string): Promise<void> {
    await this.outbox.release(key);
    const { id } = this.person;
    if (id !== null) this.sendWaiting(id);
  }

  private async goOut(account: string): Promise<void> {
    if (this.outbox.waiting().length === 0) return;
    // Asked anew: the Azure CLI may be signed in as someone else since, who approved none of it.
    if ((await this.signedInAs(await this.keptSignIn())).account.id !== account) return;
    await this.outbox.goOut(
      account,
      (key) => this.item(key),
      ({ organization, id, approved }) =>
        "comment" in approved
          ? this.commentNow({ organization, id }, approved.comment)
          : this.changeNow({ organization, id }, approved.change),
    );
  }

  private sendWaiting(account: string): void {
    this.goOut(account).catch((err: unknown) =>
      this.deps.log.warn(`azure devops: what waits to go out still does: ${String(err)}`),
    );
  }

  /** Sends what you approved, after what waits for the same item, and without network keeps it until there is one. */
  private async sendOrWait<T>(key: WorkItemKey, approved: Approved, send: () => Promise<T>): Promise<T | Waits> {
    const { id, auth } = this.person;
    // Before the first sync `id` can be whose the copy is, and what waits for them goes when someone else is signed in.
    if (id !== null && auth !== null && this.outbox.isNext(key) && this.person.item(key)) {
      const waits = await this.wait(key, approved, id);
      this.sendWaiting(id);
      return waits;
    }
    if (this.sending.has(itemAt(key)) || this.outbox.isSending(key))
      throw new Error(`A change is already on its way to #${key.id}`);
    const going = id !== null && this.person.item(key) ? await this.startGoing(key, approved, id) : null;
    try {
      const sent = await send();
      if (going) await this.outbox.finishGoing(going);
      return sent;
    } catch (err) {
      return this.waitIfUnreachable(key, approved, going, err);
    }
  }

  private async waitIfUnreachable(
    key: WorkItemKey,
    approved: Approved,
    going: string | null,
    err: unknown,
  ): Promise<Waits> {
    const account = this.person.id;
    if (!(err instanceof Unreachable) || account === null || !this.person.item(key)) {
      if (going) await this.outbox.finishGoing(going);
      throw err;
    }
    if (going) await this.outbox.keepWaiting(going);
    else await this.outbox.add(account, this.entryOf(key, approved));
    this.deps.log.info(`azure devops: a change to ${key.organization} #${key.id} waits to go out`);
    // It shows that you are offline, or sends it when that is over already.
    this.readWorkNow();
    return { state: "waits" };
  }

  private entryOf(key: WorkItemKey, approved: Approved): Omit<Unsent, "held"> {
    const item = this.person.item(key);
    if (!item) throw new Error(`#${key.id} isn't open`);
    const rev = "change" in approved ? approved.change.rev : item.rev;
    return { ...key, key: randomUUID(), title: item.title, rev, approved, seen: seenOf(item) };
  }

  private async startGoing(key: WorkItemKey, approved: Approved, account: string): Promise<string> {
    const one = this.entryOf(key, approved);
    await this.outbox.addGoing(account, one);
    return one.key;
  }

  private async wait(key: WorkItemKey, approved: Approved, account: string): Promise<Waits> {
    await this.outbox.add(account, this.entryOf(key, approved));
    this.deps.log.info(`azure devops: a change to ${key.organization} #${key.id} waits to go out`);
    return { state: "waits" };
  }

  comment(key: WorkItemKey, reply: ReplyTo): Promise<Sent | Waits> {
    return this.sendOrWait(key, { comment: reply }, () => this.commentNow(key, reply));
  }

  // A write to Azure DevOps: only your Send on the sheet that shows the comment leads here (decision 0059).
  private async commentNow(key: WorkItemKey, reply: ReplyTo): Promise<Sent> {
    const { draft } = reply;
    const already = this.arrived.get(draft);
    if (already !== undefined) return { state: already === reply.text ? "sent" : "arrived" };
    const before = this.unsure.get(draft) ?? null;
    const { person } = this;
    return this.sendTo(key, "comment", async () => {
      const sent = await this.sendComment(key, reply, before).catch((err: unknown): Sent => {
        // Nothing went out now, but an earlier try may still have arrived.
        if (!before) throw err;
        return { state: "unsure", error: err instanceof Error ? err.message : String(err), before };
      });
      // Someone who may not comment there may still be allowed to move the item, and the other way round.
      if (sent.state === "refused" && sent.mayNot === "item") person.readOnly.add(itemAt(key));
      this.answered(reply, sent);
      return sent;
    });
  }

  /** The states an item you opened can go to, and the one it is in. */
  async itemStates(key: WorkItemKey): Promise<StateChoice[]> {
    const item = this.person.item(key);
    if (!item) throw new Error(`#${key.id} isn't open`);
    const type = await this.readType(item).catch((err: unknown) => {
      const last = this.person.types.get(typeKey(item));
      if (last && err instanceof Unreachable) return last;
      throw err;
    });
    // The next move goes out after those that wait, so it starts where they end.
    const state = this.outbox.stateAfter(key) ?? item.state;
    const choices = statesFor({ ...item, state }, type);
    return state === item.state ? choices : choices.filter(({ name }) => name !== item.state);
  }

  private async readType(item: WorkItemDetails): Promise<TypeStates> {
    const { person } = this;
    const type = await this.withAuth((auth) => typeStates(item, auth, this.deps.fetch));
    person.types.set(typeKey(item), type);
    person.typesRead.add(typeKey(item));
    this.keepCopy();
    return type;
  }

  /** Where an opened item can go among the sprints of the team you follow; nowhere when it is of another project. */
  async itemSprints(key: WorkItemKey): Promise<SprintChoice[]> {
    const item = this.person.item(key);
    if (!item) throw new Error(`#${key.id} isn't open`);
    const { team } = this.deps.readSettings();
    if (team?.organization !== item.organization || team.project !== item.project) return [];
    return this.withAuth((auth) => sprintsFrom(item, team, auth, this.deps.fetch));
  }

  change(key: WorkItemKey, change: Move | Edit): Promise<Moved | Waits> {
    return this.sendOrWait(key, { change }, () => this.changeNow(key, change));
  }

  // A write to Azure DevOps: only your Send on the sheet that shows the change leads here (decision 0059).
  private async changeNow(key: WorkItemKey, change: Move | Edit): Promise<Moved> {
    const { unsureMoves } = this;
    const at = itemAt(key);
    const before = unsureMoves.get(at) ?? [];
    return this.sendTo(key, `change of the ${change.what}`, async () => {
      const mover = this.asYou(key).then((you) => ({ ...you, get: this.deps.fetch }));
      const moved = await mover
        .then((you) => postChange(you, change, before))
        .catch((err: unknown): Moved => {
          // Nothing went out now, but an earlier try may still have arrived.
          if (before.length === 0) throw err;
          return { state: "unsure", error: err instanceof Error ? err.message : String(err), tries: before };
        });
      if (moved.state === "unsure") unsureMoves.set(at, moved.tries);
      // One refused now may still have arrived earlier.
      else if (moved.state !== "refused") {
        unsureMoves.delete(at);
        // It stands elsewhere among your work now.
        this.readWorkNow();
        // What you answered with it no longer waits for you.
        if (change.comment) this.readDiscussionsNow();
      }
      return moved;
    });
  }

  // A write to Azure DevOps: only Create on the sheet that shows the tasks sends it (decision 0059).
  async createTasks(key: WorkItemKey, tasks: NewTasks): Promise<Made> {
    return this.sendTo(key, "split", async () => {
      const you = await this.asYou(key);
      const { person } = this;
      const { accounts } = person;
      // A new sign-in forgets them, and the sheet may have been open since before it.
      if (tasks.tasks.some(({ who }) => who !== null && !accounts.has(who))) await this.teammates(key);
      if (person.isOver) throw new Error(SIGNED_IN_ANEW);
      const sent = await postTasks({ ...you, get: this.deps.fetch }, tasks, (id) => {
        const account = accounts.get(id);
        if (!account) throw new Error("Someone you picked isn't in the team you follow now, so nothing was sent");
        return account;
      });
      if (sent.made.length > 0) this.readWorkNow();
      return sent;
    });
  }

  /**
   * What to do to the work items now that a session's pull request `pull` opened or was merged, `key` being the item it
   * started from (plan DO16). `link`: you weren't asked to link it yet. Null when there is nothing left to do.
   */
  async follow(
    key: WorkItemKey,
    { pull, when, link }: Pick<Follow, "pull" | "when"> & { link: boolean },
  ): Promise<Follow | null> {
    const read = { item: (at: WorkItemKey) => this.item(at), states: (at: WorkItemKey) => this.itemStates(at) };
    const follow =
      when === "opened"
        ? await whenOpened(key, pull, read)
        : await whenMerged(
            key,
            { pull, link, linked: await this.withAuth((auth) => itemsOf(pull, auth, this.deps.fetch)) },
            read,
          );
    return follow.changes.length > 0 ? follow : null;
  }

  // A write to Azure DevOps: only your Send on the card that shows the link sends it (decision 0059).
  async link(key: WorkItemKey, pull: LinkedPull): Promise<Linked> {
    return this.sendTo(key, "link", async () => {
      const { item, auth } = await this.asYou(key);
      return postLink(item, pull, auth, this.deps.fetch);
    });
  }

  /** Sends one change to an item at a time, and remembers when this sign-in may not. */
  private async sendTo<T extends Sent | Moved | Made | Linked>(
    key: WorkItemKey,
    what: string,
    go: () => Promise<T>,
  ): Promise<T> {
    const at = itemAt(key);
    if (this.sending.has(at)) throw new Error(`A change is already on its way to #${key.id}`);
    const { readOnly } = this.person;
    const log = `azure devops: a ${what} on ${key.organization} #${key.id} is`;
    this.sending.add(at);
    try {
      const sent = await go();
      if (sent.state === "refused" && sent.mayNot === "any") readOnly.add(key.organization);
      if ("error" in sent) this.deps.log.warn(`${log} ${sent.state}: ${sent.error}`);
      else this.deps.log.info(`${log} ${sent.state}`);
      return sent;
    } finally {
      this.sending.delete(at);
    }
  }

  /** Remembers what Azure DevOps said to a comment, for the next one. */
  private answered({ draft, text }: ReplyTo, sent: Sent): void {
    switch (sent.state) {
      case "unsure":
        this.unsure.set(draft, sent.before);
        break;
      case "refused":
        // An earlier try may still have arrived, so what is unsure stays.
        break;
      default:
        this.unsure.delete(draft);
        this.arrived.set(draft, sent.state === "sent" ? text : "");
        // What you answered no longer waits for you.
        this.readDiscussionsNow();
    }
  }

  /** Throws when it sent nothing. */
  private async sendComment(key: WorkItemKey, reply: ReplyTo, before: SentBefore | null): Promise<Sent> {
    const { item, you, auth } = await this.asYou(key);
    return postComment(item, reply, before, you, auth, this.deps.fetch);
  }

  /** An item you opened, with the sign-in to change it as who you were then. Throws for anyone else. */
  private async asYou(key: WorkItemKey): Promise<{ item: WorkItemDetails; you: string; auth: string }> {
    const { person } = this;
    const item = person.item(key);
    const unread = new Error(`#${key.id} has to be read again first, so nothing was sent`);
    if (!item) throw unread;
    const auth = await this.auth();
    // Asked anew: the Azure CLI may be signed in as someone else since you read the item.
    const you = await yourId(item.organization, auth, this.deps.fetch, new Map());
    // An item from the profile's copy, which was never read with this sign-in.
    const reader = person.known.you.get(key.organization);
    if (!reader) throw unread;
    // It would go out as someone else than who approved it.
    if (you !== (await reader) && !person.isOver)
      this.nowSomeoneElse(null, null).catch((err: unknown) => this.deps.log.error("removing the lists kept", err));
    if (person.isOver) throw new Error(SIGNED_IN_ANEW);
    return { item, you, auth };
  }

  /** A picture in a work item's text as a data URL; one outside the organization's attachments is refused. */
  async itemPicture(organization: string, src: string): Promise<string> {
    return this.withAuth((auth) => itemPicture(organization, src, auth, this.deps.fetch));
  }

  /** Reads a picture with the last sync's header. */
  private async withAuth<T>(read: (auth: string) => Promise<T>): Promise<T> {
    try {
      return await read(this.person.auth ?? (await this.auth()));
    } catch (err) {
      // The Azure CLI's token lasts an hour, so the last sync's may have run out while the computer slept.
      if (!(err instanceof SignInRefused)) throw err;
      return read(await this.auth());
    }
  }

  /** New reviewer comments on your own pull requests, oldest first per pull request. */
  comments(): NewComment[] {
    return this.person.fresh;
  }

  /** Opening your own pull request sees its comments: Needs you stops listing them. */
  async seen(key: PullKey): Promise<void> {
    const { pull, auth, person } = await this.yours(key);
    const threads = await pullThreads(pull, auth, this.deps.fetch);
    const at = commentsKey(pull);
    await this.changeSeen((seen) => ({ ...seen, [at]: allSeen(pull, threads) }));
    person.fresh = person.fresh.filter((c) => commentsKey({ ...c, id: c.pull }) !== at);
    this.tell([]);
  }

  /** Changes the file of seen comments, one change at a time: you can open a pull request while a sync reads. */
  private changeSeen(change: (seen: SeenComments) => SeenComments): Promise<void> {
    const changed = this.seenChanged.then(async () =>
      writeSeenComments(this.commentsFile, change(await readSeenComments(this.commentsFile))),
    );
    // Whoever asked for it hears of a failure; the next change is tried all the same.
    this.seenChanged = changed.catch(() => undefined);
    return changed;
  }

  /** The pull request's changed files, or those of the pushes in `range`. */
  async diff(key: PullKey, range: PushRange | null) {
    const { pull, auth, person } = await this.signed(key);
    const changed = await pullDiff(pull, range, auth, this.deps.fetch, await this.blobs());
    // The diff needs no checkout, so it doesn't wait for one; where a read made one, its .gitattributes say which files
    // are generated. Its .git file comes first, so a worktree still being added counts as none.
    const tree = worktreeDir(this.clones, pull);
    const files = existsSync(join(tree, ".git")) ? await withGenerated(tree, changed) : changed;
    if (!range) {
      const toRead = files.filter((f) => !isGenerated(f)).map(({ path, blob }) => ({ path, blob }));
      person.toRead.set(viewedKey(pull), { head: pull.head, files: toRead });
      if (this.viewed.of(pull).length > 0) this.tell(null);
    }
    return files;
  }

  /** The files you marked viewed in a pull request, each with the version you saw. */
  viewedFiles(key: PullKey): ViewedFile[] {
    return this.viewed.of(this.pull(key));
  }

  /** You marked files viewed, or not any more; rejects when that couldn't be kept for the next launch. */
  async markViewed(key: PullKey, files: readonly ViewedFile[], on: boolean): Promise<void> {
    const kept = this.viewed.mark(this.pull(key), files, on);
    this.tell(null);
    try {
      await kept;
    } catch (err) {
      throw new Error(this.deps.log.error("keeping the files you viewed", err));
    }
  }

  /** How far you are through a pull request's files to read; nothing while you marked none or its files aren't known. */
  private viewedOf(pull: Pull): Pick<InboxPull, "viewed"> {
    const marks = new Map(this.viewed.of(pull).map((f) => [f.path, f.blob]));
    const toRead = this.person.toRead.get(viewedKey(pull));
    if (marks.size === 0 || !toRead || toRead.head !== pull.head) return {};
    // A deleted file's blob is null, which a file without a mark must not match.
    const seen = toRead.files.filter((f) => marks.has(f.path) && marks.get(f.path) === f.blob).length;
    return { viewed: { seen, files: toRead.files.length } };
  }

  /**
   * After each good sync: forgets the marks on pull requests that are gone, and reads the files of those you have
   * started on, once per push, so the inbox's count is right before you open them.
   */
  private async countViewed({ pulls, failures }: Extract<Held, { state: "synced" }>): Promise<void> {
    const open = new Set(pulls.map(viewedKey));
    // A pull request may be missing only because its organization, or your teams there, couldn't be read.
    const isOpen = (key: string) => open.has(key) || failures.some((f) => key.startsWith(`${f.organization}/`));
    const { toRead } = this.person;
    for (const key of toRead.keys()) if (!isOpen(key)) toRead.delete(key);
    await this.viewed.keepOnly(isOpen);
    for (const pull of pulls) {
      if (this.viewed.of(pull).length === 0 || toRead.get(viewedKey(pull))?.head === pull.head) continue;
      await this.diff(pull, null).catch((err: unknown) =>
        this.deps.log.warn(
          `azure devops: couldn't count the files you viewed in !${pull.id}: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
    }
  }

  /** A blob's lines, from those a diff kept. */
  async lines(blob: string): Promise<string[]> {
    return blobLines(await this.blobs(), blob);
  }

  /** A picture's bytes in base64, from the blobs a diff kept. */
  async image(blob: string): Promise<string> {
    return blobBase64(await this.blobs(), blob);
  }

  /**
   * Where a name in a pull request's code may be declared (plan RX18), from MoonVane's clone at the pull request's
   * commit; it needs no sign-in, since nothing is fetched. A new search cancels the one before.
   */
  async definitions(key: PullKey, ask: DefinitionAsk): Promise<Definitions> {
    const pull = this.pull(key);
    this.search?.abort();
    this.search = new AbortController();
    return findDefinitions(this.clones, pull, ask, this.search.signal);
  }

  async threads(key: PullKey) {
    const { pull, auth } = await this.signed(key);
    return pullThreads(pull, auth, this.deps.fetch);
  }

  /** A person's picture as a data URL, in an organization a pull request, an opened item, a sprint or a search is from; why it failed is logged. */
  async avatar(ref: ReturnType<typeof avatarRefOf>): Promise<string> {
    const { person } = this;
    const pulls = person.inbox.state === "synced" ? person.inbox.pulls : [];
    const from = [...pulls, ...person.items()].map((p) => p.organization);
    if (![...from, ...person.readFrom].includes(ref.organization))
      throw new Error("Nothing read from Azure DevOps is from that person's organization");
    const at = `${ref.organization}/${ref.descriptor}`;
    const known = person.pictures.get(at);
    if (known !== undefined) return known;
    const read = this.withAuth((auth) => avatarPicture(ref, auth, this.deps.fetch));
    person.pictures.set(at, read);
    read.catch((err: unknown) =>
      this.deps.log.warn(
        `azure devops: couldn't read a person's picture in ${ref.organization}: ${err instanceof Error ? err.message : String(err)}`,
      ),
    );
    return read;
  }

  async iterations(key: PullKey) {
    const { pull, auth } = await this.signed(key);
    return pullIterations(pull, reviewedHead(await readSeen(this.seenFile), pull), auth, this.deps.fetch);
  }

  // The one write to Azure DevOps: only the user's Post sends it, for a pull request in the inbox.
  async post(key: PullKey, review: PostReview): Promise<PostOutcome> {
    this.current(key);
    const { pull, auth } = await this.stillYou(this.signed(key));
    const { settles, vote } = review;
    const { comments, newer } = await placeReview(pull, review, auth, this.deps.fetch, await this.blobs());
    if (newer && newer.head !== review.seen) {
      // For the window to show that push.
      void this.sync.sync("sync");
      return { posted: 0, settled: 0, error: null, unsure: false, newer };
    }
    const progress = await this.posting.start(key, review.comments, settles);
    try {
      // Your id in the pull request's organization, which a guest account's profile id isn't.
      await postReview(pull, pull.me, comments, settles, vote, auth, this.deps.fetch, progress.sent);
      await progress.ended(comments.length, settles.length, null);
      this.deps.log.info(
        `azure devops: posted ${comments.length} comments, ${settles.length} thread states and a vote on ${pull.organization} !${pull.id}`,
      );
      // It went out: failing here would have it posted twice.
      await keepVote(this.seenFile, pull, VOTES[vote]).catch((err: unknown) =>
        this.deps.log.error(`keeping which push of ${pull.organization} !${pull.id} you voted on`, err),
      );
      return { posted: comments.length, settled: settles.length, error: null, unsure: false };
    } catch (err) {
      if (!(err instanceof PostError)) throw err;
      const error = this.deps.log.error(`posting a review on ${pull.organization} !${pull.id}`, err);
      await progress.ended(err.posted, err.settled, err.unsure ? error : null);
      return { posted: err.posted, settled: err.settled, error, unsure: err.unsure };
    } finally {
      // The vote moves the pull request in the inbox; the next sync shows it.
      void this.sync.sync("sync");
    }
  }

  /** What of the reviews you posted the window may still have as drafts, after a quit or a crash. */
  postedReviews(): Promise<SentReview[]> {
    return this.posting.left();
  }

  /** The window has kept its drafts without what went out. */
  postedPutAway(): Promise<void> {
    return this.posting.putAway();
  }

  // A write to Azure DevOps: only your Reply sends it, in a reviewer's thread on your own pull request.
  async reply(key: PullKey, reply: PostReply): Promise<void> {
    this.current(key);
    const { pull, auth } = await this.stillYou(this.yours(key));
    try {
      await postReply(pull, reply, auth, this.deps.fetch);
    } catch (err) {
      throw new Error(
        this.deps.log.error(`replying in thread ${reply.thread} on ${pull.organization} !${pull.id}`, err),
      );
    }
    this.deps.log.info(
      `azure devops: replied in thread ${reply.thread}${reply.resolve ? " and resolved it" : ""} on ${pull.organization} !${pull.id}`,
    );
  }

  // A write to Azure DevOps: only your Post in the re-review sheet sends it. The mentions come from the synced reviewers.
  async reReview(key: PullKey, text: string): Promise<void> {
    this.current(key);
    const { pull, auth } = await this.stillYou(this.yours(key));
    await postReReview(
      pull,
      pull.reviewers.map((r) => r.id),
      text,
      auth,
      this.deps.fetch,
    );
    this.deps.log.info(
      `azure devops: asked ${pull.reviewers.length} reviewers for a new look at ${pull.organization} !${pull.id}`,
    );
  }

  // A write to Azure DevOps: only Merge in its dialog sends it, for your own pull request (decision 0061).
  async merge(key: PullKey, ask: MergeAsk): Promise<MergeState> {
    this.current(key);
    const at = endKey(key);
    if (this.merging.has(at)) throw new Error(`!${key.id} is being merged already`);
    this.merging.add(at);
    try {
      const { pull, auth } = await this.stillYou(this.yours(key));
      const state = await mergePull(pull, ask, auth, this.deps.fetch);
      this.deps.log.info(`azure devops: ${state} ${pull.organization} !${pull.id} at ${ask.head}`);
      if (ask.closeIds && ask.closeIds.length > 0) {
        await this.closeWorkItems(pull.organization, ask.closeIds);
      }
      return state;
    } catch (err) {
      throw new Error(this.deps.log.error(`merging ${key.organization} !${key.id}`, err));
    } finally {
      this.merging.delete(at);
      // Merged, it leaves the inbox; refused for a new push, it gets the new head.
      void this.sync.sync("sync");
    }
  }

  private async closeWorkItems(organization: string, ids: readonly number[]): Promise<void> {
    for (const id of ids) {
      try {
        const key = { organization, id };
        const item = await this.item(key);
        if (item.category === "finished") continue;
        const states = await this.itemStates(key);
        const done = states.find((s) => s.category === "finished" && !s.removes);
        if (!done || done.name === item.state) continue;
        const filled =
          item.remaining && item.remaining > 0
            ? [{ field: "Microsoft.VSTS.Scheduling.RemainingWork", value: "0" }]
            : [];
        await this.changeNow(key, {
          what: "state",
          rev: item.rev,
          from: item.state,
          to: done.name,
          comment: null,
          filled,
        });
      } catch (err) {
        this.deps.log.warn(`azure devops: couldn't close #${id} after merge: ${String(err)}`);
      }
    }
  }

  /**
   * A teammate's pull request to review in a session (decision 0050): the folder its worktree has, and what puts its
   * branch there. Null when Settings › Accounts has Claude read no code in its repository, so no session may start.
   */
  review(key: PullKey): PullSession | null {
    const pull = this.current(key);
    if (pull.group === "yours") throw new Error(`!${pull.id} is yours: only a teammate's is reviewed in a session`);
    if (!this.mayRead(pull)) return null;
    const checkout = async () => {
      const { pull: now, auth } = await this.signed(key);
      return checkoutPull(this.clones, now, auth);
    };
    return { pull, cwd: worktreeDir(this.clones, pull), checkout };
  }

  /** Whether a folder holds a teammate's branch, where no session that writes may start. */
  isTeammates(folder: string): boolean {
    return inPullWorktree(this.clones, folder);
  }

  /**
   * The pull request a folder is the worktree of, as the inbox has it now: `pull` is null once it has left the inbox,
   * and until the inbox is `synced`; `ended` is how it ended, when its review saw that. Null for any other folder.
   */
  reviewedIn(
    folder: string,
  ): { key: PullKey; pull: InboxPull | null; ended: PullEnds[string] | null; synced: boolean } | null {
    const key = pullOfWorktree(this.clones, folder);
    if (!key) return null;
    const ended = this.ends[endKey(key)] ?? null;
    return { key, pull: this.find(key) ?? null, ended, synced: this.inbox.state === "synced" && !this.inbox.kept };
  }

  /** What the session of your own pull request never pushed; null when it can't be read, which the log says. */
  async unpushed(pull: PullKey): Promise<Unpushed | null> {
    try {
      return await unpushed(this.clones, pull);
    } catch (err) {
      this.deps.log.error(`reading what the session of pull request ${pull.id} never pushed`, err);
      return null;
    }
  }

  /**
   * How a review's pull request ended, once a sync no longer has it: null while it is in the inbox, `unsure` when this
   * sync can't say, and the next one is asked.
   */
  async endOf(key: PullKey): Promise<PullEnd | "unsure" | null> {
    if (this.inbox.state !== "synced" || this.inbox.kept) return "unsure";
    try {
      const end = this.find(key) ? null : await this.askedEnd(key, this.inbox);
      // Open, whatever was kept of it.
      if (end !== "unsure") await this.keepEnd(key, end === "left" ? null : end);
      return end;
    } catch (err) {
      this.deps.log.error(`asking how pull request ${key.id} ended`, err);
      return "unsure";
    }
  }

  /** Asks Azure DevOps now whether a pull request was completed or abandoned, whatever the last sync had. */
  async isOver(key: PullKey): Promise<boolean> {
    return (await askEnd(key, await this.auth(), this.deps.fetch)) !== "left";
  }

  /** What Azure DevOps says of a pull request that `inbox` lacks, as far as that sync can be trusted to lack it. */
  private async askedEnd(key: PullKey, inbox: Extract<Held, { state: "synced" }>): Promise<PullEnd | "unsure" | null> {
    const { person } = this;
    const failures = inbox.failures.filter((f) => f.organization === key.organization);
    if (inbox.error || failures.some((f) => !f.partial)) return "unsure";
    const end = await askEnd(key, await this.auth(), this.deps.fetch);
    if (person.isOver) return "unsure";
    // A sync that came meanwhile can have brought it back.
    if (this.find(key)) return null;
    // Your teams couldn't be read, so a review asked of one of them only seems to have left.
    return end === "left" && failures.length > 0 ? "unsure" : end;
  }

  /** Keeps how a pull request ended, or forgets it: one write at a time, since they share a file. */
  private keepEnd(key: PullKey, end: PullEnds[string] | null): Promise<void> {
    const kept = this.endsKept.then(async () => {
      const { [endKey(key)]: old = null, ...rest } = this.ends;
      if (old === end) return;
      const ends = end ? { ...rest, [endKey(key)]: end } : rest;
      await writeEnds(this.endsFile, ends);
      this.ends = ends;
    });
    this.endsKept = kept.catch(() => undefined);
    return kept;
  }

  /** What a review session's Claude is told first: the first read the sync made; null until there is one. */
  reviewContext(key: PullKey): string | null {
    if (this.inbox.state === "synced" && this.inbox.kept) return null;
    const pull = this.find(key);
    return pull?.firstRead?.state === "read" ? firstReadContext(pull, pull.firstRead.read) : null;
  }

  /** Where a pull request's branch is, as of the last good sync; null while the inbox doesn't say. */
  branchOf(key: PullKey): { head: string; syncedAt: string } | null {
    const head = this.find(key)?.head;
    return head && this.inbox.state === "synced" && !this.inbox.kept ? { head, syncedAt: this.inbox.at } : null;
  }

  /**
   * What a review session should know of its pull request's branch, whose last known commit is `since`: Claude's read of
   * the pushes from there, or for null only that the worktree is at the branch now. The worktree moves first. Null when
   * there is nothing to tell yet: the next sync asks again.
   */
  async branchNews(key: PullKey, since: string | null): Promise<BranchNews | null> {
    const { pull, auth, person } = await this.signed(key);
    const { id, head } = pull;
    if (!head) return null;
    const pushed = since === null ? null : await pushesSince(pull, since, head, auth, this.deps.fetch);
    if (since !== null && !pushed) return null;
    await checkoutPull(this.clones, pull, auth);
    if (!pushed) return { head, text: reopenedContext(id), push: null };
    const { range, by, at } = pushed;
    const iteration = range.to;
    try {
      const { read, threads } = await this.pushRead(key, range);
      if (person.isOver) return null;
      const answered = read.threads.filter((t) => t.answered === "yes").length;
      const text = pushContext(id, iteration, read, threads);
      return { head, text, push: { iteration, answered, threads: read.threads.length, by, at } };
    } catch (err) {
      // Another push came meanwhile, maybe before a sync said so: the next read is of both.
      if (person.isOver || err instanceof BranchMoved) return null;
      const why = this.deps.log.error(`Claude's read of push ${iteration} to pull request ${id}`, err);
      const text = unreadPushContext(id, iteration, why);
      return { head, text, push: { iteration, answered: null, threads: 0, by, at } };
    }
  }

  /** The open threads, as Claude is told them. */
  private async openThreads(pull: InboxPull, auth: string): Promise<AskThread[]> {
    const threads = await pullThreads(pull, auth, this.deps.fetch);
    return threads
      .filter((t) => t.status === "active" || t.status === "pending")
      .map((t) => ({
        id: t.id,
        path: t.path,
        line: t.line,
        said: t.comments.map((c) => `${c.author}: ${c.text}`),
      }));
  }

  /**
   * Your own pull request to work on in a session (decision 0054): the folder of its fix worktree, and what checks its
   * branch out there. The session commits there, and only Push (not this) sends anything back. Null when Settings ›
   * Accounts has Claude read no code in its repository, so no session may start.
   */
  own(key: PullKey): PullSession | null {
    const pull = this.current(key);
    if (pull.group !== "yours") throw new Error(notYours(pull.id));
    if (!this.mayRead(pull)) return null;
    const checkout = async () => {
      const { pull: now, auth } = await this.yours(key);
      const cwd = await checkoutFix(this.clones, now, auth);
      this.deps.log.info(`azure devops: fix worktree for ${now.organization} !${now.id} in ${cwd}`);
      return cwd;
    };
    return { pull, cwd: fixDir(this.clones, pull), checkout };
  }

  /** Your own pull request's branch made ready for its session to merge the target; the ref that has the target. */
  async target(key: PullKey): Promise<string> {
    const { pull, auth } = await this.yours(key);
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    return readyToSolve(this.clones, pull, auth);
  }

  async fixState(key: PullKey) {
    const { pull, auth } = await this.yours(key);
    return fixState(this.clones, pull, auth);
  }

  // A write to Azure DevOps: only your Push sends the fix branch, and never forced (decision 0023).
  async push(key: PullKey, head: string): Promise<void> {
    this.current(key);
    const { pull, auth } = await this.stillYou(this.yours(key));
    await pushFix(this.clones, pull, auth, head);
    this.deps.log.info(`azure devops: pushed the fixes to ${pull.source} on ${pull.organization} !${pull.id}`);
    void this.sync.sync("sync");
  }

  async bringIn(key: PullKey): Promise<void> {
    this.current(key);
    const { pull, auth } = await this.yours(key);
    await bringInFix(this.clones, pull, auth);
  }

  /**
   * Claude's next step for each reviewer's open thread on your own pull request (plan M6 YP5), read-only in MoonVane's
   * worktree of the PR like the first read. Asked again when the branch moves or a thread gets a comment.
   */
  async suggest(key: PullKey): Promise<ThreadSuggestion[]> {
    const { person } = this;
    this.current(key);
    const { pull, auth } = await this.signed(key);
    if (pull.group !== "yours")
      throw new Error(`!${pull.id} isn't yours: Claude suggests next steps on your own pull requests`);
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    // Threads you started yourself are notes to the reviewers, as the author view leaves them out.
    const threads = (await pullThreads(pull, auth, this.deps.fetch)).filter(
      (t) => (t.status === "active" || t.status === "pending") && t.comments[0]?.author !== pull.author.name,
    );
    if (person.isOver) throw new Error("That pull request isn't in the inbox any more");
    if (threads.length === 0) return [];
    const said = threads.map((t) => [t.id, t.comments.length]);
    return person.askForGood(["next steps", endKey(pull), pull.head, said], () =>
      this.forYou(() =>
        this.readCode(pull, null, auth, ({ cwd, files }) => {
          const ask = {
            title: pull.title,
            source: pull.source,
            target: pull.target,
            files,
            threads: threads.map((t) => ({
              id: t.id,
              path: t.path,
              line: t.line,
              said: t.comments.map((c) => `${c.author}: ${c.text}`),
            })),
          };
          return this.askRead(threadsReadRequest(cwd, ask), (output) => suggestionsOf(output, ask));
        }),
      ),
    );
  }

  /**
   * Claude's read of one push against an earlier one (plan M3 PC3): what it changed and whether it answers each open
   * thread. Like the first read, it reads only in MoonVane's worktree.
   */
  async readPush(key: PullKey, range: PushRange): Promise<PushRead> {
    return (await this.pushRead(key, range)).read;
  }

  private async pushRead(key: PullKey, range: PushRange): Promise<ReadPush> {
    const pull = this.current(key);
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    return this.person.askForGood(["push", endKey(pull), pull.head, range.from, range.to], () =>
      this.forYou(() => this.askPush(pull, range)),
    );
  }

  private async askPush(found: InboxPull, range: PushRange): Promise<ReadPush> {
    const { pull, auth } = await this.signed(found);
    if (!(await isLatestPush(pull, range.to, auth, this.deps.fetch)))
      throw new Error("Claude reads only the latest push: MoonVane's copy of the branch is at that one");
    const threads = await this.openThreads(pull, auth);
    const read = await this.readCode(pull, range, auth, ({ cwd, files }) => {
      const { from, to } = range;
      const ask = { title: pull.title, author: pull.author.name, from, to, files, threads };
      return this.askRead(pushReadRequest(cwd, ask), (output) => pushReadOf(output, ask));
    });
    return { read, threads };
  }

  /** Checks the pull request out in MoonVane's clone, lists its changed files, and asks Claude for a first read. */
  private async firstRead(pull: GroupedPull): Promise<FirstRead> {
    const { auth } = await this.signed(pull);
    return this.readCode(pull, null, auth, ({ cwd, files }) => {
      const ask: FirstReadAsk = {
        title: pull.title,
        author: pull.author.name,
        source: pull.source,
        target: pull.target,
        files,
      };
      return this.askRead(firstReadRequest(cwd, ask), (output) => firstReadOf(output, ask));
    });
  }

  /** Asks Claude in an empty folder of its own: Claude Code starts in one, and the prompt holds all it needs. */
  private async askAlone<T>(what: string, ask: (cwd: string) => Promise<T>): Promise<T> {
    const cwd = await mkdtemp(join(tmpdir(), `moonvane-${what}-`));
    try {
      return await ask(cwd);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  /** Runs one read-only Claude query on a pull request in its own process (decision 0007): it answers once and ends. */
  private askRead<T>(request: ReadOnlyRequest, parse: (output: unknown) => T): Promise<T> {
    const host: Host = {
      name: request.what,
      fork: (dir) => this.deps.forkHost(dir),
      log: this.deps.log,
    };
    return askHost(host, request, (value) => parse(readOnlyReplyOf(value).structuredOutput));
  }

  /**
   * Has Claude read a pull request's code, checked out in MoonVane's worktree: every read of code goes through here, so
   * none starts, or is answered, where Settings says no by then. `range` leaves out the files other pushes changed.
   */
  private async readCode<T>(
    pull: PullCheckout & PullRef,
    range: PushRange | null,
    auth: string,
    ask: (at: CheckedOut) => Promise<T>,
  ): Promise<T> {
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    const cwd = await checkoutPull(this.clones, pull, auth);
    const head = await headOf(cwd);
    const files = await pullDiff(pull, range, auth, this.deps.fetch, await this.blobs());
    // The clone may have taken minutes, and Settings can say no meanwhile.
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    const changed = files.map(({ path, status, added, removed }) => ({ path, status, added, removed }));
    const answer = await ask({ cwd, head, files: changed });
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    // Reads of one pull request share its worktree, and the next one moves it to what was pushed since.
    if ((await headOf(cwd)) !== head)
      throw new BranchMoved(`!${pull.id} got new commits while Claude read it. Ask Claude again.`);
    return answer;
  }

  /** The pull requests Claude may read: none with Code in PRs and branches off, and none in an opted-out repository. */
  private readable<P extends Pick<Pull, "organization" | "repositoryId">>(pulls: P[]): P[] {
    const { readCode, neverRead } = this.deps.readSettings();
    return readCode ? readable(pulls, neverRead) : [];
  }

  /** Whether Settings › Accounts lets Claude read code in a pull request's repository. */
  mayRead(pull: Pick<Pull, "organization" | "repositoryId">): boolean {
    return this.readable([pull]).length > 0;
  }

  /**
   * You opened the review of your own pull request (issue 584): Claude's first read of it, with its chapters, comes
   * next. Nothing is read when Settings has Claude read no code there.
   */
  readYours(key: PullKey): void {
    const pull = this.pull(key);
    if (pull.group !== "yours")
      throw new Error(`!${pull.id} isn't yours: a teammate's pull request is read when it waits on you`);
    if (!this.mayRead(pull)) return;
    // The list of an earlier run can name an old head: read after the first sync.
    if (this.inbox.state === "synced" && this.inbox.kept) this.firstReads.askLater(pull);
    else this.firstReads.ask(pull);
  }

  /** You pressed Read again after Claude's first read of the pull request failed: it is read next. */
  readAgain(key: PullKey): void {
    const pull = this.current(key);
    if (!this.mayRead(pull)) throw new Error(NO_READING);
    this.firstReads.again(pull);
  }

  /** Queues the first reads of what waits on you; reads of what Claude may no longer read are forgotten. */
  private wantReads(inbox: Extract<Held, { state: "synced" }>): void {
    this.firstReads.want(this.readable(inbox.pulls), unread(inbox.failures));
  }

  /**
   * After each good sync: reads what waits on you and new comments on your own, and removes the worktrees of pull
   * requests no longer open.
   */
  private afterSync(): void {
    // A sync that couldn't be grouped leaves the list of an earlier run.
    if (this.inbox.state !== "synced" || this.inbox.kept) return;
    this.wantReads(this.inbox);
    this.findNewComments(this.inbox.pulls.filter((p) => p.group === "yours")).catch((err: unknown) =>
      this.deps.log.error("reading new comments on your pull requests", err),
    );
    const { at, pulls, failures } = this.inbox;
    // Without an organization's pull requests it is no good list, and the one before stays.
    if (unread(failures).length === 0)
      this.keptInbox
        .write({ at, pulls, failures })
        .catch((err: unknown) => this.deps.log.error("keeping the pull requests for the next launch", err));
    this.countViewed(this.inbox).catch((err: unknown) =>
      this.deps.log.error("forgetting the files you viewed in closed pull requests", err),
    );
    pruneCheckouts(this.clones, this.inbox.pulls, () => [
      ...this.deps.reviewFolders(),
      ...[...this.checking].map((c) => c.tree),
    ]).catch((err: unknown) => this.deps.log.error("removing old PR worktrees", err));
  }

  /**
   * Your own pull requests' threads, read for comments you haven't seen. A pull request whose threads can't be read
   * keeps the comments it had; the seen ones of pull requests no longer open are forgotten.
   */
  private async findNewComments(yours: Pull[]): Promise<void> {
    // These pull requests are the account's that synced them: after a sign-in since, they are no one's to read.
    const { person } = this;
    const signIn = await this.deps.signIns.read();
    if (!signIn || person.isOver) return;
    const auth = await authHeader(signIn);
    const read = new Map<Pull, PullThread[]>();
    // A pull request whose threads can't be read has no count: the preview still offers Work through comments.
    const workThrough = new Map<string, number>();
    for (const pull of yours) {
      try {
        const threads = await pullThreads(pull, auth, this.deps.fetch);
        read.set(pull, threads);
        workThrough.set(commentsKey(pull), toWorkThrough(pull, threads));
      } catch (err) {
        this.deps.log.warn(
          `azure devops: couldn't read the threads of !${pull.id} for new comments: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    if (person.isOver) return;
    const fresh: NewComment[] = [];
    // Compared with what you have seen by now, which can be more than when the threads were read.
    await this.changeSeen((seen) => {
      const next: SeenComments = {};
      for (const pull of yours) {
        const key = commentsKey(pull);
        const threads = read.get(pull);
        if (threads) {
          const found = newComments(pull, threads, seen[key]);
          next[key] = found.seen;
          fresh.push(...found.fresh);
        } else {
          if (seen[key]) next[key] = seen[key];
          fresh.push(...person.fresh.filter((c) => commentsKey({ ...c, id: c.pull }) === key));
        }
      }
      return next;
    });
    if (person.isOver) return;
    const added = addedComments(person.fresh, fresh);
    person.fresh = fresh;
    person.workThrough = workThrough;
    this.tell(added);
  }

  private find(key: PullKey): InboxPull | undefined {
    const inbox = this.state();
    if (inbox.state !== "synced") return undefined;
    return inbox.pulls.find(
      (p) => p.organization === key.organization && p.repositoryId === key.repositoryId && p.id === key.id,
    );
  }

  /** A pull request the window names, found in the inbox: the window can only ask for one MoonVane synced. */
  private pull(key: PullKey): InboxPull {
    const pull = this.find(key);
    if (!pull) throw new Error("That pull request isn't in the inbox any more");
    return pull;
  }

  /**
   * The same, once this run has synced: the list of an earlier run can name a pull request that is closed or has moved,
   * so nothing is sent to it and Claude doesn't start on it.
   */
  private current(key: PullKey): InboxPull {
    if (this.inbox.state === "synced" && this.inbox.kept)
      throw new Error("Azure DevOps hasn't synced your pull requests yet. Try again in a moment.");
    return this.pull(key);
  }

  /** Your own pull request in the inbox, and the sign-in for its fix branch's git commands. */
  private async yours(key: PullKey) {
    const signed = await this.signed(key);
    if (signed.pull.group !== "yours") throw new Error(notYours(signed.pull.id));
    return signed;
  }

  /** The kept sign-in's Authorization header, made afresh each time: a CLI token lasts about an hour. */
  /**
   * The sign-in's header, then the pull request `key` in the inbox, in that order: a sign-in drops the inbox before it
   * keeps the new account, so a pull request found after the header was read belongs to that header's account.
   */
  private async signed(key: PullKey): Promise<SignedPull> {
    // Looked up first too, so a pull request that was never in the inbox says so rather than that no one is signed in.
    this.pull(key);
    const auth = await this.auth();
    return { pull: this.pull(key), auth, person: this.person };
  }

  /**
   * The same for a write to it: throws unless the sign-in is still the person's it was read for. `az login` in a
   * terminal changes who that is between two syncs.
   */
  private async stillYou(read: Promise<SignedPull>): Promise<SignedPull> {
    const signed = await read;
    const { pull, auth, person } = signed;
    const you = await yourId(pull.organization, auth, this.deps.fetch, new Map());
    if (you === pull.me && !person.isOver) return signed;
    // The list goes once that says who it is, so the review says why nothing was sent until then.
    void this.sync.sync("sync");
    throw new Error(
      "Azure DevOps is signed in as someone else since your pull requests were read, so nothing was sent. MoonVane is reading them again.",
    );
  }

  private async auth(): Promise<string> {
    return authHeader(await this.keptSignIn());
  }

  private async keptSignIn(): Promise<DevOpsSignIn> {
    const signIn = await this.deps.signIns.read();
    if (!signIn) throw new Error("MoonVane is not signed in to Azure DevOps");
    return signIn;
  }

  /** Where teammates' pull requests' blobs are kept between reviews (plan M3, R4). */
  private blobs(): Promise<string> {
    return cacheRepo(join(this.deps.profile, "pull-blobs"));
  }

  /** `synced` says a sync's answer was just grouped into `next`, so what follows a sync runs. */
  private set(next: Held, synced: boolean): void {
    this.person.inbox = next;
    this.tell(null);
    if (synced) this.afterSync();
  }

  private tell(added: NewComment[] | null): void {
    const inbox = this.state();
    for (const fn of this.listeners) fn(inbox, added);
  }

  /** A failed sync keeps the last good pull requests and says why beside them: a refused sign-in, no network, or else. */
  private failed(error: string): Held {
    const trouble = {
      error,
      ...(isSignInRefused(error) ? { signInRefused: true } : {}),
      ...(error === new Unreachable().message ? { offline: true } : {}),
    };
    if (this.inbox.state !== "synced") return { state: "failed", ...trouble };
    const { signInRefused: _, offline: __, ...base } = this.inbox;
    return { ...base, ...trouble };
  }

  /** The first sync says how far it is; later ones have a list to show meanwhile. */
  private progressed(step: Partial<SyncProgress>): void {
    if (this.inbox.state !== "syncing") return;
    const start = {
      organizations: [],
      found: null,
      all: false,
      read: 0,
      claudeReads: this.deps.readSettings().readCode,
    };
    this.set({ state: "syncing", progress: { ...start, ...this.inbox.progress, ...step } }, false);
  }

  private setWork(next: Work): void {
    this.person.work = next;
    for (const fn of this.workListeners) fn(next);
  }

  private worked({ items, failures, answered, at, next }: Worked): void {
    const { person } = this;
    // The Azure CLI was signed in as someone else meanwhile: these aren't theirs, and were asked for again then.
    if (this.askedFor.get("work") !== person) return;
    this.deps.log.info(`azure devops: ${items.length} open work items`);
    for (const f of failures) this.deps.log.warn(`azure devops: work items in ${f.organization}: ${f.error}`);
    const [failure] = failures;
    if (failure && !answered) {
      this.setWork(this.workFailed(failure.error, next));
      return;
    }
    const last = person.work.state === "synced" ? person.work.items : [];
    const kept = last.filter((i) => failures.some((f) => !f.partial && f.organization === i.organization));
    // An organization that couldn't be read keeps the items it had.
    const all = [...items, ...kept].sort((a, b) => b.changed.localeCompare(a.changed));
    this.setWork(shown({ at: at.toISOString(), items: all, failures }));
    this.keepCopy();
    if (person.id !== null) this.sendWaiting(person.id);
  }

  /** Writes what is known to the profile, once your work items are. */
  private keepCopy(): void {
    const { id, work, sprint } = this.person;
    if (work.state !== "synced" || id === null) return;
    const { at, items, failures } = work;
    const { opened, types } = this.person.handOn();
    this.workCopy
      .write({ account: id, at, items, failures, sprint, opened: opened.slice(-KEPT_ITEMS), types })
      .catch((err: unknown) => this.deps.log.error("writing devops-work.json", err));
  }

  /** A failed read keeps the last good items and says why beside them. */
  private workFailed(error: string, next: Date | null): Work {
    const { work, copyLost } = this.person;
    if (work.state === "synced") return { ...work, ...troubleOf(error, next) };
    return { state: "failed", ...troubleOf(error, next), error: copyLost ? `${error}. ${copyLost}` : error };
  }

  private readonly unkept = (err: unknown) => void this.deps.log.error("writing devops-mentions.json", err);

  private setDiscussions(next: Discussions, added: Discussion[] = []): void {
    this.person.discussions = next;
    for (const fn of this.discussionListeners) fn(next, added);
  }

  private discussed({ items: read, failures, answered, at, next }: Discussed): void {
    // As for work items: asked as someone else, these aren't yours.
    if (this.askedFor.get("discussions") !== this.person) return;
    this.deps.log.info(`azure devops: ${read.length} discussions`);
    for (const f of failures) this.deps.log.warn(`azure devops: discussions in ${f.organization}: ${f.error}`);
    const [failure] = failures;
    if (failure && !answered) {
      this.setDiscussions(this.discussionsFailed(failure.error, next));
      return;
    }
    const { items, added, written } = this.mentions.read(read);
    written.catch(this.unkept);
    const { discussions: before } = this.person;
    const last = before.state === "synced" ? before.items : [];
    // Where only a part failed, the reader has put the ones it knew back itself.
    const kept = last.filter((d) => failures.some((f) => !f.partial && f.organization === d.organization));
    const all = [...items, ...kept].sort((a, b) => b.comment.created.localeCompare(a.comment.created));
    this.setDiscussions({ state: "synced", at: at.toISOString(), items: all, failures, ...NO_TROUBLE }, added);
  }

  private discussionsFailed(error: string, next: Date | null): Discussions {
    const { discussions } = this.person;
    if (discussions.state === "synced") return { ...discussions, ...troubleOf(error, next) };
    return { state: "failed", ...troubleOf(error, next) };
  }

  private setBuilds(next: Builds): void {
    if (next.state !== "synced") this.causes.want([]);
    this.person.builds = next;
    for (const fn of this.buildListeners) fn(next);
  }

  private built({ items, failures, answered, at, next }: Built): void {
    // As for work items: asked as someone else, these aren't yours.
    if (this.askedFor.get("builds") !== this.person) return;
    this.deps.log.info(`azure devops: ${items.length} failed builds on your branches`);
    for (const f of failures) this.deps.log.warn(`azure devops: builds in ${f.organization}: ${f.error}`);
    const [failure] = failures;
    if (failure && !answered) {
      this.setBuilds(this.buildsFailed(failure.error, next));
      return;
    }
    const { builds: before } = this.person;
    const last = before.state === "synced" ? before.items : [];
    const kept = last.filter((b) => failures.some((f) => !f.partial && f.organization === b.organization));
    const all = [...items, ...kept].sort((a, b) => b.finished.localeCompare(a.finished));
    this.causes.want(this.readable(all));
    this.setBuilds({ state: "synced", at: at.toISOString(), items: this.explained(all), failures, ...NO_TROUBLE });
  }

  private explained(builds: readonly FailedBuild[]): ExplainedBuild[] {
    return builds.map((b) => ({ ...b, cause: this.causes.stateOf(b) }));
  }

  private causeOfBuild({ step }: FailedBuild): Promise<BuildCause> {
    if (!step || "error" in step) throw new Error("A build without a log has nothing to read");
    return this.askAlone("build", (cwd) => this.askRead(causeRequest(cwd, step), causeOf));
  }

  private buildsFailed(error: string, next: Date | null): Builds {
    const { builds } = this.person;
    if (builds.state === "synced") return { ...builds, ...troubleOf(error, next) };
    return { state: "failed", ...troubleOf(error, next) };
  }

  /** Each sync's request, asked afresh: a CLI token lasts about an hour, and organizations come and go. */
  private async request(what: Asked) {
    const { person } = this;
    const signIn = await this.keptSignIn();
    const auth = await authHeader(signIn);
    const heed = heeding(this.deps.fetch);
    const { id, organizations } = await whoAmI(signIn, auth, heed.get).finally(() => {
      if (!person.isOver) this.sync.hold(heed.wait());
    });
    // Asked for one who is no longer signed in: it isn't noted as this one's, so the answer goes. It is asked for again.
    if (person.isOver && this.person.id !== id) return { type: what, auth, organizations };
    if (what === "discussions") this.mentions.ask(id, organizations, new Date()).catch(this.unkept);
    // The Azure CLI can be signed in as someone else now, also than who the copy is of.
    const removed = this.person.id !== null && this.person.id !== id ? this.nowSomeoneElse(id, what) : null;
    this.askedFor.set(what, this.person);
    this.person.id = id;
    this.person.auth = auth;
    this.person.reached = organizations;
    if (what === "sync") this.progressed({ organizations });
    await Promise.all([removed, this.outbox.only(id)]);
    return { type: what, auth, organizations };
  }

  private synced(result: Synced): void {
    const { log } = this.deps;
    for (const line of result.trace) log.info(`azure devops: ${line}`);
    log.info(`azure devops: ${result.pulls.length} open pull requests`);
    for (const f of result.failures) log.warn(`azure devops: ${f.organization}: ${f.error}`);
    // The Azure CLI was signed in as someone else meanwhile: these aren't theirs, and were asked for again then.
    if (this.askedFor.get("sync") !== this.person) return;
    const { person } = this;
    person.lastSync = { at: result.at.toISOString(), pulls: result.pulls.length, failures: result.failures };
    // What was only left out, such as your teams', isn't why an organization couldn't be read.
    const failure = result.failures.find((f) => !f.partial);
    if (failure && !result.answered) {
      this.set(this.failed(failure.error), false);
      return;
    }
    for (const [at, read] of person.pictures) read.catch(() => person.pictures.delete(at));
    // Signed out or in again while this was grouped: the answer was the account before's, and goes.
    const keep = (next: Held) => {
      if (!person.isOver) this.set(next, true);
    };
    this.grouped(result).then(keep, (err: unknown) => keep(this.failed(log.error("grouping the PR inbox", err))));
  }

  private async grouped(result: Synced): Promise<Held> {
    const grouped = groupPulls(result.pulls, await readSeen(this.seenFile), unread(result.failures));
    await writeSeen(this.seenFile, grouped.seen);
    return {
      state: "synced",
      at: result.at.toISOString(),
      pulls: grouped.pulls,
      failures: result.failures,
      error: null,
    };
  }
}
