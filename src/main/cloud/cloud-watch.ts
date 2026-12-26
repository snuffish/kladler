// What origin, on GitHub or Azure DevOps, has of each cloud session's branch (decision 1546), read with git and the sign-in the folder's clone
// has, on a timer while a cloud session has a row. No Electron import, so tests read a real remote in a temp folder.

import { existsSync } from "node:fs";
import { diffTrees, type FileDiff, git, withGenerated } from "@moonvane/core/diff";
import { cloudHost } from "../../shared/cloud-host.js";
import { repositoryIn } from "../sessions/repository.js";
import { type PullRead, pageInCommits, readPull, saidInCommit } from "./cloud-pull.js";
import { type CloudSession, FolderGone, type Pushed, type Seen } from "./cloud-sessions.js";

/** How long after one look at GitHub the next starts. */
export const CLOUD_WATCH_MS = 60_000;

// A git that can't sign in fails, and the row says so: nobody sees a prompt in main.
const QUIET = { GIT_TERMINAL_PROMPT: "0" };

/** How long git may wait for GitHub. */
export const GITHUB_WAIT_MS = 30_000;

/** Origin didn't even say what it has. A slow fetch isn't that: it is about one row's commits. */
export class NoAnswer extends Error {}

/** git that asks origin: given up after a while, since a connection that stalls would hold every row's read for good. */
async function gitOnline(folder: string, args: string[]): Promise<string> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), GITHUB_WAIT_MS);
  try {
    return await git(folder, args, QUIET, undefined, "utf8", stop.signal);
  } catch (err) {
    if (!stop.signal.aborted) throw err;
    const why = `git ${args[0]} got no answer from origin in ${GITHUB_WAIT_MS / 1000} seconds`;
    throw args[0] === "ls-remote" ? new NoAnswer(why) : new Error(why);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What a new cloud session needs to know of origin: its default branch, where the session starts, and the branches under
 * `claude/` that are taken. Those are origin's own, which this clone may not have fetched, and the clone's, where one that
 * is gone on origin still has its work. Where origin can't be asked, `start` is null and only the clone's are there: the
 * row that follows then says itself that it can't be read.
 */
export async function originBranches(folder: string): Promise<{ start: string | null; claude: string[] }> {
  const [there, here] = await Promise.all([
    gitOnline(folder, ["ls-remote", "--symref", "origin", "HEAD", "refs/heads/claude/*"]).catch(() => ""),
    git(folder, ["for-each-ref", "--format=%(refname)", "refs/heads/claude", "refs/remotes/origin/claude"]),
  ]);
  return {
    start: /^ref: refs\/heads\/(.+)\tHEAD$/m.exec(there)?.[1] ?? null,
    claude: [...new Set(`${there}\n${here}`.match(/(?<=refs\/(?:heads|remotes\/origin)\/)claude\/.+$/gm))],
  };
}

type Commit = { at: number; authored: number; by: string; message: string };

/** The commits git lists for `range`, newest first: when each was made and written, its committer's address and its message. */
async function commitsIn(folder: string, range: string[]): Promise<Commit[]> {
  const out = await git(folder, ["log", "--format=%ct%x1f%at%x1f%ce%x1f%B%x1e", ...range]);
  return out
    .split("\x1e")
    .map((c) => c.trimStart().split("\x1f"))
    .filter((c) => c.length === 4)
    .map(([made, written, by = "", message = ""]) => ({
      ...{ at: Number(made) * 1000, authored: Number(written) * 1000 },
      ...{ by, message },
    }));
}

/** Who commits what you do on GitHub's own pages, such as Update branch or a suggestion you take. */
const GITHUB_WEB = "noreply@github.com";

/**
 * The newest of `commits`, newest first, that is the session's own, and when it made it; undefined where all are
 * yours, whose address is `me`. Claude Code signs what it commits on claude.ai, so a signed one is the session's
 * whoever committed it. Your rebase keeps the signature and when it was written.
 */
function newestOwn(commits: Commit[], me: string): { at: number; message: string } | undefined {
  const yours = (c: Commit) => c.by === me || c.by === GITHUB_WEB;
  const own = commits.find((c) => !yours(c) || pageInCommits(c.message) !== undefined);
  return own && { at: yours(own) ? own.authored : own.at, message: own.message };
}

/**
 * What origin has of a session's branch now, or of `ref` where GitHub keeps it; null before it has a commit of its own
 * there. Rejects when git can't read origin.
 */
export async function readPushed(
  session: Pick<CloudSession, "folder" | "branch" | "from" | "openedAt" | "pushed">,
  ref = `refs/heads/${session.branch}`,
): Promise<Pushed | null> {
  const { folder, branch, from, openedAt, pushed } = session;
  // Each with where the clone keeps it.
  const kept = new Map([[ref, branch], ...(from ? [[`refs/heads/${from}`, from] as const] : [])]);
  const asked = [...kept.keys()];
  const listed = (await gitOnline(folder, ["ls-remote", "origin", ...asked])).split("\n").map((l) => l.split("\t"));
  const sha = listed.find(([, name]) => name === ref)?.[0];
  // A branch that is gone after its push, as when its pull request merged: what it had stays the row's last news.
  if (!sha || (sha === pushed?.sha && (await has(folder, sha)))) return pushed;
  // The start branch too: the cloud started from GitHub's, which this clone may not have yet. Once it is renamed or
  // gone there, a fetch that names it fails, and the clone's copy is what the session left.
  const refs = [...kept]
    .filter(([asks]) => listed.some(([, name]) => name === asks))
    .map(([asks, name]) => `+${asks}:refs/remotes/origin/${name}`);
  await gitOnline(folder, ["fetch", "--quiet", "--no-tags", "origin", ...refs]);
  const start = from && (await startOf(folder, from, sha));
  const [tip, ahead, commits, me] = await Promise.all([
    git(folder, ["log", "-1", "--format=%ct%n%s", sha]),
    start ? aheadOf(folder, start, sha) : null,
    commitsIn(folder, start ? [`${start}..${sha}`] : ["-1", sha]),
    // A clone where git has no address for you has no commit of yours to tell apart.
    git(folder, ["config", "user.email"]).catch(() => ""),
  ]);
  // Pushed before its first commit, it has the start branch's newest one, which says nothing of the session.
  if (ahead?.commits === 0) return pushed;
  const [seconds = "", subject = ""] = tip.trim().split("\n");
  const at = Number(seconds) * 1000;
  const own = newestOwn(commits, me.trim());
  const ownAt = own ? own.at : (pushed?.ownAt ?? pushed?.at ?? at);
  const said = own ? saidInCommit(own.message) : pushed?.said;
  // What is older than the session is another's that it builds on, and yours come after its own.
  const since = commits.filter((c) => c.at >= Math.floor(openedAt / 1000) * 1000).toReversed();
  const page = pageInCommits(since.map((c) => c.message).join("\n")) ?? pushed?.page;
  return {
    ...{ sha, subject, at, ahead },
    ...(ownAt !== at && { ownAt }),
    ...(said && { said }),
    ...(page && { page }),
  };
}

/** Whether the clone has commit `sha`, or a ref by that name: a row pointed at another clone names one that this may never have fetched. */
const has = (folder: string, sha: string) =>
  git(folder, ["cat-file", "-e", `${sha}^{commit}`]).then(
    () => true,
    () => false,
  );

/**
 * What to compare `sha` with to see the session's own work: the start branch, or where that has the work since a merge
 * commit, the commit it was at before. That is `sha` itself for a branch with no commit of its own.
 */
async function startOf(folder: string, from: string, sha: string): Promise<string> {
  const start = `origin/${from}`;
  if ((await git(folder, ["rev-list", "--count", `${start}..${sha}`])).trim() !== "0") return start;
  // The start branch's own line of commits, newest first, down to the last one that `sha` doesn't have.
  const parents = (await git(folder, ["log", "--first-parent", "--format=%P", start, `^${sha}`])).trim();
  return parents.split("\n").at(-1)?.split(" ")[0] || sha;
}

/** The commits of `sha` that `from` lacks, and the lines they add and remove since the two parted. */
async function aheadOf(folder: string, from: string, sha: string): Promise<NonNullable<Pushed["ahead"]>> {
  const [count, stat] = await Promise.all([
    git(folder, ["rev-list", "--count", `${from}..${sha}`]),
    git(folder, ["diff", "--shortstat", "--no-renames", `${from}...${sha}`]),
  ]);
  const lines = (what: string) => Number(new RegExp(`(\\d+) ${what}`).exec(stat)?.[1] ?? 0);
  return { commits: Number(count.trim()), added: lines("insertion"), removed: lines("deletion") };
}

/** What a session's branch holds that the branch it started from lacks: its files with their lines, and its commits. */
export type CloudWork = {
  files: { path: string; added: number; removed: number }[];
  /** Oldest first, each with its short id and first line. */
  commits: { sha: string; subject: string }[];
};

/**
 * Reads that from the folder's clone as the last look at GitHub left it, so it asks the network nothing. Null before
 * the first push, and where the clone didn't know the branch it started from.
 */
export async function readWork(session: Pick<CloudSession, "folder" | "from" | "pushed">): Promise<CloudWork | null> {
  const { folder, from, pushed } = session;
  if (!pushed || !from) return null;
  const start = await startOf(folder, from, pushed.sha);
  const [stat, log] = await Promise.all([
    // A rename is a file gone and a file new, so every row is one path.
    git(folder, ["diff", "--numstat", "--no-renames", `${start}...${pushed.sha}`]),
    git(folder, ["log", "--reverse", "--format=%h%x09%s", `${start}..${pushed.sha}`]),
  ]);
  const rows = (out: string) =>
    out
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("\t"));
  return {
    // A binary file has "-" for both counts.
    files: rows(stat).map(([added, removed, ...path]) => ({
      path: path.join("\t"),
      added: Number(added) || 0,
      removed: Number(removed) || 0,
    })),
    commits: rows(log).map(([sha = "", ...subject]) => ({ sha, subject: subject.join("\t") })),
  };
}

/**
 * The commits a session's branch had when it was first brought home, read as `readWork` does. Null when that can't be
 * told: it wasn't, the row doesn't have the commit, or the clone doesn't any more.
 */
export async function readBefore(
  session: Pick<CloudSession, "folder" | "from" | "pushed" | "home">,
): Promise<CloudWork["commits"] | null> {
  const { pushed, home } = session;
  if (!pushed || !home?.sha) return null;
  const { sha } = home;
  return (await has(session.folder, sha))
    ? ((await readWork({ ...session, pushed: { ...pushed, sha } }))?.commits ?? null)
    : null;
}

/**
 * What Review shows of a session: its branch against where it left the branch it started from, read from the folder's
 * clone as `readWork` is. Rejects before the first push, and where the start branch isn't known.
 */
export async function readDiff(session: Pick<CloudSession, "folder" | "from" | "pushed">): Promise<FileDiff[]> {
  const { folder, from, pushed } = session;
  if (!pushed) throw new Error("Nothing is pushed yet, so there is nothing to review");
  if (!from)
    throw new Error("This clone didn't know the branch the session started from, so there is nothing to compare with");
  const base = (await git(folder, ["merge-base", await startOf(folder, from, pushed.sha), pushed.sha])).trim();
  return withGenerated(folder, await diffTrees(folder, base, pushed.sha));
}

/** The first lines of the commits up to `sha` that the branch on this computer lacks, oldest first; none where the clone lacks `sha`. */
async function lackedHere({ folder, branch }: CloudSession, sha: string): Promise<string[]> {
  const here = `refs/heads/${branch}`;
  if (!(await has(folder, here)) || !(await has(folder, sha))) return [];
  return (await git(folder, ["log", "--reverse", "--format=%s", `${here}..${sha}`])).split("\n").filter(Boolean);
}

type ReadPull = (session: CloudSession) => Promise<PullRead>;

/** Everything origin has of a session: its branch, and once that is pushed, its pull request there. */
export async function readOrigin(
  session: CloudSession,
  onAzure: ReadPull,
  onGitHub: ReadPull = readPull,
): Promise<Seen> {
  if (!existsSync(session.folder)) throw new FolderGone(session.folder);
  const gitHub = cloudHost(session.repository) === "GitHub";
  const pushed = await readPushed(session);
  if (pushed) {
    const pull = await (gitHub ? onGitHub : onAzure)(session);
    // Last, as they can be got meanwhile.
    const lacks = session.home ? await lackedHere(session, pushed.sha) : [];
    return { pushed, pull, ...(lacks.length > 0 && { lacks }) };
  }
  // The branch may have been merged and deleted before MoonVane looked: GitHub keeps its commits under the pull
  // request. One that can't be read says nothing yet of a session that may not have pushed.
  const read = gitHub ? await onGitHub(session) : null;
  if (!read || !("pull" in read) || !read.pull?.ended) return { pushed, pull: { pull: null } };
  return { pushed: await readPushed(session, `refs/pull/${read.pull.number}/head`), pull: read };
}

type CloudWatchDeps = {
  sessions: () => readonly CloudSession[];
  read: (session: CloudSession) => Promise<Seen>;
  /** GitHub answered for `id`. */
  saw: (id: string, seen: Seen) => Promise<void>;
  failed: (id: string, err: unknown) => void;
};

/** Reads GitHub for every cloud session when asked, and again on a timer for as long as there is one. */
export class CloudWatch {
  private reading = false;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private deps: CloudWatchDeps) {}

  /** Reads now, or once more after the read under way. */
  async look(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return;
    }
    clearTimeout(this.timer);
    this.reading = true;
    try {
      do {
        this.again = false;
        const rows = this.deps.sessions().map((session) => ({ session, clone: repositoryIn(session.folder) }));
        const read = await Promise.allSettled(
          [...new Set(rows.map((r) => r.clone))].map((clone) =>
            this.readRows(rows.filter((r) => r.clone === clone).map((r) => r.session)),
          ),
        );
        const broken = read.find((r) => r.status === "rejected");
        if (broken) throw broken.reason;
      } while (this.again);
    } finally {
      // Also when a row couldn't even be told that its read failed: the next look must still read.
      this.reading = false;
      if (this.deps.sessions().length > 0) this.timer = setTimeout(() => void this.look(), CLOUD_WATCH_MS);
    }
  }

  /**
   * Reads the rows of one clone, one at a time: two fetches in it would fight over the start branch's ref.
   * When its server gives no answer the rest aren't asked for, as each would wait as long again.
   */
  private async readRows(rows: CloudSession[]): Promise<void> {
    let silent: NoAnswer | null = null;
    for (const session of rows) {
      try {
        if (silent) throw silent;
        await this.deps.saw(session.id, await this.deps.read(session));
      } catch (err) {
        if (err instanceof NoAnswer) silent = err;
        this.deps.failed(session.id, err);
      }
    }
  }
}
