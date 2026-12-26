// What each session's folder holds that isn't committed or pushed, for the counts on its row (plan SW1), and the branch
// a session in a worktree of MoonVane's is on. No Electron import, so tests read real folders.

import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Unpushed } from "@moonvane/azure-devops/protocol";
import { git, hasLanded } from "@moonvane/core/diff";
import { gitStatus } from "@moonvane/core/git-feeds";
import { checkoutOf, onDisk } from "./repository.js";
import { inGit } from "./session-folder.js";
import { type Branch, hasWork, namesBranch, type SessionInfo, type Switcher } from "./sessions.js";

/** How long after one read of the folders the next one starts, while the window is in front. */
export const WORK_LEFT_MS = 10_000;

/** Where MoonVane's own clones, which have no remote, keep the pull requests' branches and targets as fetched. */
const FETCHED = "refs/kladler";

/**
 * The commits of what is checked out that no remote has, as of the last fetch or push; 0 with nowhere to push to, and
 * once origin's main line holds what they changed: a branch squashed into it and then deleted there is on no remote.
 */
async function commitsLeft(cwd: string): Promise<number> {
  const [remotes, fetched, head] = await Promise.all([
    git(cwd, ["remote"]),
    git(cwd, ["for-each-ref", "--count=1", FETCHED]),
    // Before the first commit there is no HEAD to count from.
    git(cwd, ["rev-parse", "--verify", "-q", "HEAD"]).catch(() => ""),
  ]);
  if (!head || (!remotes && !fetched)) return 0;
  const left = Number(await git(cwd, ["rev-list", "--count", "HEAD", "--not", "--remotes", `--glob=${FETCHED}/*`]));
  // A git before 2.38 can't tell what has landed. Then they count, as any other commit does.
  return left > 0 && (await hasLanded(cwd).catch(() => false)) ? 0 : left;
}

/** The files not committed and the commits not pushed in `cwd`; none outside git. Rejects when git can't be read. */
export async function workLeftIn(cwd: string): Promise<Unpushed> {
  if (!inGit(cwd)) return { commits: 0, files: 0 };
  const [{ changed }, commits] = await Promise.all([gitStatus(cwd), commitsLeft(cwd)]);
  return { commits, files: changed };
}

/** The branch a rebase is under way on in `cwd`; null for none. Read from git's own files, since each folder is asked often. */
export function rebasedIn(cwd: string): string | null {
  const dotGit = join(checkoutOf(cwd), ".git");
  if (!existsSync(dotGit)) return null;
  const at = statSync(dotGit).isDirectory() ? null : /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
  const dir = at ? resolve(checkoutOf(cwd), at.trim()) : dotGit;
  const names = ["rebase-merge", "rebase-apply"].map((kind) => join(dir, kind, "head-name"));
  const file = names.find((name) => existsSync(name));
  return (file && /^refs\/heads\/(.+)$/m.exec(readFileSync(file, "utf8"))?.[1]) ?? null;
}

/** The folders in which more than one session works: in one checkout, though not in one folder of it. */
function sharedIn(sessions: readonly SessionInfo[]): Set<string> {
  const top = new Map([...new Set(sessions.map((s) => s.cwd))].map((cwd) => [cwd, onDisk(checkoutOf(cwd))]));
  const count = (cwd: string) => sessions.filter((s) => top.get(s.cwd) === top.get(cwd)).length;
  return new Set([...top.keys()].filter((cwd) => count(cwd) > 1));
}

/** The branch checked out in `cwd`; null outside git and on a detached HEAD. Rejects when git can't be read. */
export async function branchIn(cwd: string): Promise<Branch | null> {
  if (!inGit(cwd)) return null;
  const name = (await git(cwd, ["branch", "--show-current"])).trim();
  // A rebase takes the branch off HEAD until it is done.
  const rebased = name ? null : rebasedIn(cwd);
  const on = name || rebased;
  if (!on) return null;
  const remote = await git(cwd, ["for-each-ref", "--count=1", `refs/remotes/*/${on}`]);
  return { name: on, pushed: remote.trim() !== "", ...(rebased && { rebasing: true }) };
}

type WorkLeftOptions = {
  /** The folders are about to be read. */
  before: () => void;
  sessions: () => readonly SessionInfo[];
  read: (cwd: string) => Promise<Unpushed>;
  /** Every session in `cwd` has `left`; null when it couldn't be read. */
  note: (cwd: string, left: Unpushed | null) => void;
  readBranch: (cwd: string) => Promise<Branch | null>;
  /** The sessions in `cwd` are on `branch`, which is null too where no row says it; `shared` where they work side by side. */
  noteBranch: (cwd: string, branch: Branch | null, shared?: { by: Switcher | null }) => void;
  /** The session that brought `cwd` to `branch` between `since` and now (ms since the epoch); null when none is known to. */
  switchedBy: (cwd: string, since: number, branch: string | null) => Promise<Switcher | null>;
  /** A folder that could be read before, or never was, can't be read now. */
  failed: (cwd: string, err: unknown) => void;
  /** Every folder has been read since the last time a read was asked for. */
  settled: () => void;
  inFront: () => boolean;
};

/** Reads the sessions' folders when asked, each once however many sessions share it, and on a timer while in front. */
export class WorkLeft {
  private reading = false;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private broken = new Set<string>();
  /** The branch of each shared folder, and when it was last read. */
  private branches = new Map<string, { name: string | null; at: number }>();

  constructor(private opts: WorkLeftOptions) {}

  /** Reads now, or once more after the read under way. */
  async look(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return;
    }
    clearTimeout(this.timer);
    this.reading = true;
    do {
      this.again = false;
      this.opts.before();
      const sessions = this.opts.sessions().filter(hasWork);
      const folders = new Set(sessions.map((s) => s.cwd));
      const named = new Set(sessions.filter(namesBranch).map((s) => s.cwd));
      const shared = sharedIn(sessions);
      for (const cwd of this.branches.keys()) if (!shared.has(cwd)) this.branches.delete(cwd);
      await Promise.all([...folders].map((cwd) => this.readOne(cwd, named.has(cwd), shared.has(cwd))));
    } while (this.again);
    this.reading = false;
    this.opts.settled();
    if (this.opts.inFront()) this.timer = setTimeout(() => void this.look(), WORK_LEFT_MS);
  }

  private async readShared(cwd: string): Promise<void> {
    const at = Date.now();
    const branch = await this.opts.readBranch(cwd);
    const was = this.branches.get(cwd);
    const name = branch?.name ?? null;
    const moved = was !== undefined && was.name !== name;
    this.opts.noteBranch(cwd, branch, { by: moved ? await this.opts.switchedBy(cwd, was.at, name) : null });
    this.branches.set(cwd, { name, at });
  }

  private async readOne(cwd: string, named: boolean, shared: boolean): Promise<void> {
    try {
      if (shared) await this.readShared(cwd);
      else this.opts.noteBranch(cwd, named || rebasedIn(cwd) ? await this.opts.readBranch(cwd) : null);
      const left = await this.opts.read(cwd);
      this.broken.delete(cwd);
      this.opts.note(cwd, left);
    } catch (err) {
      if (!this.broken.has(cwd)) this.opts.failed(cwd, err);
      this.broken.add(cwd);
      this.opts.note(cwd, null);
    }
  }
}
