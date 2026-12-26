// The cloud sessions MoonVane opened on claude.ai (decision 1546), kept in the profile so their rows outlive a launch.
// A row is saved before the browser opens: MoonVane never hears from claude.ai whether the task was sent. No Electron
// import, so tests run against real temp folders.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { azureUrls, cloudHost } from "../../shared/cloud-host.js";
import { ASKS_LINE, DONE_LINE, type Pull, type PullRead, type Said, SESSION_PAGE, type Unread } from "./cloud-pull.js";
import { cloudLink } from "./cloud-start.js";

/** What GitHub has of a session's branch: its newest commit, and what the start branch doesn't have. */
export type Pushed = {
  sha: string;
  /** The newest commit's first line, and when it was made. */
  subject: string;
  at: number;
  /** Its commits, and the lines they add and remove; null where the clone didn't know the branch it started from. */
  ahead: { commits: number; added: number; removed: number } | null;
  /** When the session itself last committed, while the newest commit is yours or your rebase of its. */
  ownAt?: number;
  /** What the message of the session's own newest commit tells MoonVane, when it does (plan CA2). */
  said?: Pick<Said, "what" | "text">;
  /** The session's own page on claude.ai, when its commits say which it is. */
  page?: string;
};

/**
 * What reading GitHub for a session found: its branch, its pull request or why that couldn't be read, and once it was
 * brought home the first lines of the commits that the branch on this computer lacks, when it does.
 */
export type Seen = { pushed: Pushed | null; pull: PullRead; lacks?: string[] };

/**
 * The worktree on this computer where a session went on with a cloud session's branch, when it started, and what the
 * branch's newest commit was the first time: the ones before it are the cloud session's own. `took` is when Claude
 * asked the question that the session here got. `left` is the newest commit you know of here: the one it was brought
 * home at last, or that you got or left on GitHub since.
 */
export type Home = { cwd: string; at: number; sha?: string; took?: number; left?: string };

/** One cloud session's row: what MoonVane filled in on claude.ai, and where its work shows on GitHub. */
export type CloudSession = {
  id: string;
  /** The task's first line, which names its row and its pull request. */
  name: string;
  /** What you asked for, as you wrote it. */
  task: string;
  /** `owner/name` on GitHub, or `dev.azure.com/organization/project/repository` (`cloudHost`). */
  repository: string;
  /** The folder on this computer it was opened from, whose clone reads the branch and takes the work home. */
  folder: string;
  /** The branch the brief asks Claude to push to, which the row follows. */
  branch: string;
  /** The branch it starts from, GitHub's default; null where the clone didn't know it. */
  from: string | null;
  openedAt: number;
  /** What its branch had when GitHub was last read; null before Claude's first push. */
  pushed: Pushed | null;
  /** Its pull request as last read; null before there is one. */
  pull: Pull | null;
  /** Null until it is brought home. A session's id lasts one launch, so the row keeps where its session works. */
  home: Home | null;
};

/** A row as the window gets it: the saved session, and how reading GitHub went since launch. */
export type CloudRow = CloudSession & {
  /** When GitHub last answered; null before it has. */
  readAt: number | null;
  /** Why the last read failed, in git's words; null when it didn't. */
  failed: string | null;
  /** Only when it failed because `folder` isn't there any more. */
  gone?: true;
  /** Why the pull request couldn't be read, which leaves the row at what its branch has; null when it could. */
  unread: Unread | null;
  /** As `Seen` has it. */
  lacks?: string[];
};

/** A row's folder was moved, renamed or deleted, so there is no clone to read its branch with. */
export class FolderGone extends Error {
  constructor(folder: string) {
    super(`${folder} isn't there`);
  }
}

const NAME_MAX = 70;
const SLUG_WORDS = 5;
const SLUG_MAX = 40;

/** A task's first line, cut to a title's length: the row's name, and its pull request's title. */
function cloudName(task: string): string {
  const line = task.trim().split("\n")[0]?.trim() ?? "";
  return line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1).trimEnd()}…` : line;
}

/** A branch for a task under `claude/`, from its first words, which none of `taken` has. */
export function cloudBranch(task: string, taken: readonly string[]): string {
  const words = cloudName(task)
    // An å is an a with a ring, which goes.
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const slug = words.slice(0, SLUG_WORDS).join("-").slice(0, SLUG_MAX).replace(/-+$/, "") || "task";
  const free = (n: number) => `claude/${slug}${n === 1 ? "" : `-${n}`}`;
  let n = 1;
  while (taken.includes(free(n))) n++;
  return free(n);
}

/**
 * The task as claude.ai gets it: your words, then how to report. MoonVane follows the session from GitHub alone, so
 * the brief asks for a branch it knows, an early draft pull request and a comment whenever Claude waits or is done.
 */
function cloudTask(session: CloudSession): string {
  if (cloudHost(session.repository) === "Azure DevOps") return azureTask(session);
  return [
    session.task.trim(),
    "",
    "How to report. I follow this session from its pull request on GitHub, not from this chat.",
    `1. Work on the branch ${session.branch}. Push your first commit to it early.`,
    `2. With the first push, open a draft pull request from that branch, titled "${session.name}".`,
    `3. Before you stop to ask me anything or wait for me, first comment on the pull request. Start the comment with the line "${ASKS_LINE}", then the question.`,
    `4. When the work is done, comment on the pull request. Start the comment with the line "${DONE_LINE}", then one sentence on the result.`,
    "5. If the repository is public, keep private details out of the pull request and its comments.",
  ].join("\n");
}

/**
 * The same for a repository on Azure DevOps, which claude.ai can't clone (plan CA1): how to reach it with the token of
 * the environment, and the branch's commits as where to report. It limits nothing: a pull request is there to ask for.
 */
function azureTask({ task, repository, branch, from }: CloudSession): string {
  const { clone, api } = azureUrls(repository);
  return [
    task.trim(),
    "",
    "Where the code is. The repository is on Azure DevOps, so claude.ai hasn't cloned it.",
    `1. Clone ${clone} first, and work on the branch ${branch}, made from ${from ?? "its default branch"}.`,
    "2. This environment has a token for dev.azure.com. A network secret signs requests in by itself. Else an environment variable such as AZURE_DEVOPS_PAT holds the token, for basic sign-in with an empty user name. Never print the token, and never save it in a file, a remote's address or a commit.",
    "3. If neither works, stop and tell me here what Azure DevOps answered.",
    `4. When I ask for a pull request, a comment or anything else on Azure DevOps, use its REST API at ${api} with the same token.`,
    "",
    "How to report. I follow this session from its branch, not from this chat.",
    "1. Push your first commit to the branch early.",
    `2. Before you stop to ask me anything or wait for me, first push a commit whose message is the question, with "${ASKS_LINE}" as a line of its own after it. Use git commit --allow-empty when there is nothing to commit.`,
    `3. When the work is done, push a commit in the same way. Its message is one sentence on the result, then the line "${DONE_LINE}".`,
  ].join("\n");
}

/**
 * Where Open on claude.ai goes: the task and its brief filled in again for a session with nothing pushed, which may
 * never have been sent, and once it has pushed the page its commits name, or claude.ai's own list when they name none.
 * Throws on a task too long for a link.
 */
export const cloudSessionLink = (session: CloudSession) =>
  session.pushed
    ? (session.pushed.page ?? "https://claude.ai/code")
    : cloudLink(session.repository, cloudTask(session));

/** The session's pull request, for the browser. Throws before there is one, and on an address elsewhere. */
export function cloudPullLink({ name, repository, pull }: CloudSession): string {
  if (!pull) throw new Error(`${name} has no pull request yet`);
  // The address was kept in a file: only pages of the repository's own host are opened from it.
  const host = cloudHost(repository);
  const origin = host === "GitHub" ? "https://github.com" : "https://dev.azure.com";
  if (!URL.canParse(pull.url) || new URL(pull.url).origin !== origin)
    throw new Error(`The pull request's address isn't on ${host}: ${pull.url}`);
  return pull.url;
}

/** Opened in the browser, so nothing but a session's page on claude.ai gets in from the file. */
function pageOf(page: unknown): Pick<Pushed, "page"> {
  if (page === undefined) return {};
  if (typeof page !== "string" || !SESSION_PAGE.test(page))
    throw new Error("A cloud session's page needs an address on claude.ai");
  return { page };
}

function ownAtOf(ownAt: unknown): Pick<Pushed, "ownAt"> {
  if (ownAt === undefined) return {};
  if (typeof ownAt !== "number") throw new Error("When a cloud session last committed needs a time");
  return { ownAt };
}

function pushedOf(v: unknown): Pushed | null {
  // A row saved before its first push, or by a MoonVane that didn't read the branch yet.
  if (v === undefined || v === null) return null;
  const { sha, subject, at, ahead, said, page, ownAt } = isObject(v) ? v : {};
  const { what, text } = isObject(said) ? said : {};
  const says = (what === "asks" || what === "done") && typeof text === "string";
  const { commits, added, removed } = isObject(ahead) ? ahead : {};
  const counted = typeof commits === "number" && typeof added === "number" && typeof removed === "number";
  const named = typeof sha === "string" && typeof subject === "string" && typeof at === "number";
  if (!named || (ahead !== null && !counted) || (said !== undefined && !says))
    throw new Error("What a cloud session pushed needs a commit, its first line, when and what is new in it");
  return {
    sha,
    subject,
    at,
    ahead: counted ? { commits, added, removed } : null,
    ...(says && { said: { what, text } }),
    ...pageOf(page),
    ...ownAtOf(ownAt),
  };
}

function endedOf(v: unknown): Pick<Pull, "ended"> {
  if (v === undefined) return {};
  const { how, at, into } = isObject(v) ? v : {};
  if ((how !== "merged" && how !== "closed") || typeof at !== "number" || typeof into !== "string")
    throw new Error("A saved row says how a pull request ended in a way MoonVane can't read");
  return { ended: { how, at, into } };
}

function pullOf(v: unknown): Pull | null {
  // A row saved before its pull request was opened, or by a MoonVane that didn't read it yet.
  if (v === undefined || v === null) return null;
  const { number, url, draft, said, ended } = isObject(v) ? v : {};
  const { what, text, at } = isObject(said) ? said : {};
  const says = (what === "asks" || what === "done") && typeof text === "string" && typeof at === "number";
  if (typeof number !== "number" || typeof url !== "string" || typeof draft !== "boolean" || (said !== null && !says))
    throw new Error(
      "A cloud session's pull request needs its number, its address, whether it is a draft and what it says",
    );
  return { number, url, draft, said: says ? { what, text, at } : null, ...endedOf(ended) };
}

function homeOf(v: unknown): Home | null {
  // A row that wasn't brought home, or saved by a MoonVane that couldn't.
  if (v === undefined || v === null) return null;
  const { cwd, at, sha, took, left } = isObject(v) ? v : {};
  const commit = (c: unknown) => c === undefined || typeof c === "string";
  const more = commit(sha) && commit(left) && (took === undefined || typeof took === "number");
  if (typeof cwd !== "string" || typeof at !== "number" || !more)
    throw new Error("A cloud session that was brought home needs its worktree and when");
  return {
    ...{ cwd, at },
    ...(typeof sha === "string" && { sha }),
    ...(typeof took === "number" && { took }),
    ...(typeof left === "string" && { left }),
  };
}

function sessionOf(v: unknown): CloudSession {
  const { id, name, task, repository, folder, branch, from, openedAt, pushed, pull, home } = isObject(v) ? v : {};
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof task !== "string" ||
    typeof repository !== "string" ||
    typeof folder !== "string" ||
    typeof branch !== "string" ||
    (from !== null && typeof from !== "string") ||
    typeof openedAt !== "number"
  )
    throw new Error(
      "A cloud session needs an id, a name, a task, a repository, a folder, a branch, where it started and when",
    );
  return {
    ...{ id, name, task, repository, folder, branch, from, openedAt },
    pushed: pushedOf(pushed),
    pull: pullOf(pull),
    home: homeOf(home),
  };
}

export type CloudSessionsDeps = {
  file: string;
  /** A fresh id for a row. */
  newId: () => string;
  now: () => number;
  onChange: (rows: CloudRow[]) => void;
};

/** Owns the rows and their file. `read()` once at launch, before anything is added. */
export class CloudSessions {
  private sessions: CloudSession[] = [];
  // Not saved: a read is of this launch.
  private reads = new Map<string, Pick<CloudRow, "readAt" | "failed" | "gone" | "unread" | "lacks">>();
  private last: Promise<unknown> = Promise.resolve();
  /** Why the file couldn't be read: nothing is saved over rows that aren't shown. */
  private unread: string | null = null;

  constructor(private readonly deps: CloudSessionsDeps) {}

  /** Brings back the rows of the last launch; rejects on a file that isn't theirs, naming it. */
  async read(): Promise<void> {
    this.unread = null;
    try {
      const saved = await readJsonFile(this.deps.file);
      if (saved === undefined) return;
      if (!isObject(saved) || !Array.isArray(saved.sessions))
        throw new Error(`${this.deps.file}: expected { "sessions": [...] }`);
      this.sessions = saved.sessions.map(sessionOf);
    } catch (err) {
      this.unread = err instanceof Error ? err.message : String(err);
      throw err;
    }
    this.deps.onChange(this.list());
  }

  /** Newest first. */
  list(): CloudRow[] {
    const unread = { readAt: null, failed: null, unread: null };
    return this.sessions.map((s) => ({ ...s, ...(this.reads.get(s.id) ?? unread) }));
  }

  get(id: string): CloudSession {
    const session = this.sessions.find((s) => s.id === id);
    if (!session) throw new Error(`No cloud session ${id}`);
    return session;
  }

  /**
   * Saves a row for `task` on `repository`, on a branch that no row has and that isn't among `pushed`, the branches
   * already on GitHub. Resolves once it is in the file.
   */
  add(
    start: Pick<CloudSession, "repository" | "folder" | "from">,
    task: string,
    pushed: readonly string[],
  ): Promise<CloudSession> {
    return this.change(async () => {
      const rows = this.sessions.filter((s) => s.repository === start.repository).map((s) => s.branch);
      const branch = cloudBranch(task, [...rows, ...pushed]);
      const session = {
        ...{ id: this.deps.newId(), name: cloudName(task), task: task.trim() },
        ...{ ...start, branch, openedAt: this.deps.now(), pushed: null, pull: null, home: null },
      };
      await this.save([session, ...this.sessions]);
      return session;
    });
  }

  /** GitHub was read for a row. Saved when it has news; a pull request that couldn't be read stays as it was. */
  saw(id: string, seen: Seen): Promise<void> {
    return this.change(async () => {
      const session = this.sessions.find((s) => s.id === id);
      // Removed while GitHub was read.
      if (!session) return;
      const pull = "pull" in seen.pull ? seen.pull.pull : session.pull;
      const news = seen.pushed?.sha !== session.pushed?.sha || JSON.stringify(pull) !== JSON.stringify(session.pull);
      if (news) await this.save(this.sessions.map((s) => (s.id === id ? { ...s, pushed: seen.pushed, pull } : s)));
      const unread = "unread" in seen.pull ? seen.pull.unread : null;
      const lacks = seen.lacks && { lacks: seen.lacks };
      this.reads.set(id, { readAt: this.deps.now(), failed: null, unread, ...lacks });
    });
  }

  /**
   * A session starts in `cwd` on this computer to go on with a row's branch at its commit `sha`, and with the question
   * asked at `took` when there is one. `got` when the worktree has that commit. Resolves once that is in the file.
   */
  broughtHome(id: string, how: { cwd: string; took: number | null; sha: string | undefined; got: boolean }) {
    return this.change(async () => {
      const { cwd, took, sha: left, got } = how;
      const { home: before } = this.get(id);
      const sha = before ? before.sha : left;
      const home = {
        cwd,
        at: this.deps.now(),
        ...(sha !== undefined && { sha }),
        ...(took !== null && { took }),
        ...(left !== undefined && { left }),
      };
      await this.save(this.sessions.map((s) => (s.id === id ? { ...s, home } : s)));
      if (got) this.lacksNone(id);
    });
  }

  /** You opened a row's pull request, so it shows before the next read. Resolves once that is in the file. */
  openedPull(id: string, pull: Pull): Promise<void> {
    return this.change(async () => {
      this.get(id);
      await this.save(this.sessions.map((s) => (s.id === id ? { ...s, pull } : s)));
    });
  }

  /** You know of the branch's commit `sha`: `got` when it is in the worktree, else you left it on GitHub. */
  caughtUp(id: string, sha: string, got: boolean): Promise<void> {
    return this.change(async () => {
      const { home } = this.get(id);
      if (!home) throw new Error("This cloud session wasn't brought home");
      const next = { ...home, left: sha };
      await this.save(this.sessions.map((s) => (s.id === id ? { ...s, home: next } : s)));
      if (got) this.lacksNone(id);
    });
  }

  /** Its worktree has what the last read said it lacked. */
  private lacksNone(id: string): void {
    const { lacks: _, ...read } = this.reads.get(id) ?? { readAt: null, failed: null, unread: null };
    this.reads.set(id, read);
  }

  /** A row's folder is at `folder` now, and so it is for every row of that repository opened from the same one. */
  moved(id: string, folder: string): Promise<void> {
    return this.change(async () => {
      const { folder: before, repository } = this.get(id);
      const its = (s: CloudSession) => s.folder === before && s.repository === repository;
      const ids = this.sessions.filter(its).map((s) => s.id);
      await this.save(this.sessions.map((s) => (its(s) ? { ...s, folder } : s)));
      // Nothing was read there yet.
      for (const one of ids) this.reads.delete(one);
    });
  }

  /** GitHub couldn't be read for a row, which says so until a read succeeds. */
  failed(id: string, err: unknown): void {
    if (!this.sessions.some((s) => s.id === id)) return;
    const last = this.reads.get(id);
    const failed = err instanceof Error ? err.message : String(err);
    const gone = err instanceof FolderGone && { gone: true as const };
    const lacks = last?.lacks && { lacks: last.lacks };
    this.reads.set(id, { readAt: last?.readAt ?? null, failed, ...gone, unread: last?.unread ?? null, ...lacks });
    this.deps.onChange(this.list());
  }

  /** Takes a row away. The session on claude.ai and its branch stay as they are. */
  remove(id: string): Promise<void> {
    return this.change(async () => {
      this.get(id);
      await this.save(this.sessions.filter((s) => s.id !== id));
      this.reads.delete(id);
    });
  }

  /** One change at a time, so each starts from the rows the one before left. */
  private change<T>(how: () => Promise<T>): Promise<T> {
    // A change that failed was told to whoever asked for it.
    const next = this.last
      .catch(() => undefined)
      .then(() => {
        if (this.unread !== null)
          throw new Error(`The saved cloud sessions couldn't be read, so nothing is saved over them: ${this.unread}`);
        return how();
      })
      .then((done) => {
        this.deps.onChange(this.list());
        return done;
      });
    this.last = next;
    return next;
  }

  /** The file first: a row that shows is a row the next launch has. */
  private async save(next: CloudSession[]): Promise<void> {
    await writeJsonAtomic(this.deps.file, { sessions: next });
    this.sessions = next;
  }
}
