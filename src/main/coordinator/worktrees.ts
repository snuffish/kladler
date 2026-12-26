// The worktrees MoonVane makes for the sessions a coordinator starts (decision 0072) and for those you start in one
// (decision 1601): a new branch each, checked out in the profile, until its session is archived (decision 0091). No
// Electron import, so tests use real git.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { StoredSession } from "@moonvane/core/protocol";
import { slug } from "../../shared/slug.js";
import { checkoutOf, onDisk, repositoryIn } from "../sessions/repository.js";
import { inGit } from "../sessions/session-folder.js";
import type { LostTree, WorktreeOf } from "../sessions/sessions.js";
import { copyInto, includedIn } from "./includes.js";
import { isIn, keptBy, missedWithout, runningIn, runsIn } from "./keeps.js";

/** What a session needs its worktree for: its name, for errors, the folder to branch from, and the branch. */
type Wanted = { name: string; folder: string; branch: string };

/** A worktree about to be made: the repository it is of, and where it goes. */
type Planned = Wanted & { repository: string; dir: string };

/** What became of an archived session's worktree: removed, and the branch that is left, or why it stays. */
export type WorktreeEnd = { branch: string } | { stays: string } | { gone: true };

/** Caps a git command that hangs, so one stalled checkout can't hold up every later start. */
const GIT_TIMEOUT_MS = 120_000;
const QUITTING = "MoonVane is quitting, so nothing started.";
/** Room for the names of every branch of a big repository. */
const MAX_OUTPUT = 16 * 1024 * 1024;

/** What git runs with here, whatever its settings say. */
const SETTINGS = [
  // Neither hooks nor a file monitor: they would run where nobody sees what they do, or that they hang.
  ...["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"],
  // A new worktree has no submodules yet, and a checkout that goes into them fails.
  ...["-c", "submodule.recurse=false"],
  // With these left out, `worktree remove` would delete files that were never committed without a word.
  ...["-c", "status.showUntrackedFiles=all"],
];

/** Runs git in `cwd`, until it ends or, stopped by `signal` or the timeout, has exited. */
function git(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
  return new Promise((done, fail) => {
    if (signal?.aborted) throw new Error(QUITTING);
    const child = execFile(
      "git",
      ["-C", cwd, ...SETTINGS, ...args],
      // Never asks on a terminal for a password, as a checkout that fetches large files could.
      {
        encoding: "utf8",
        maxBuffer: MAX_OUTPUT,
        timeout: GIT_TIMEOUT_MS,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (err, out, stderr) => {
        signal?.removeEventListener("abort", stop);
        if (signal?.aborted) return fail(new Error(QUITTING));
        if (!err) return done(out);
        const why = err.killed ? `it didn't finish within ${GIT_TIMEOUT_MS / 1000} s` : stderr.trim() || err.message;
        fail(new Error(`git ${args[0]} failed in ${cwd}: ${why}`));
      },
    );
    // By hand, since execFile's own signal reports back while git still runs, and what is undone then would race it.
    const stop = () => {
      child.kill();
      // A filter git had started can hold these open long after git is gone.
      child.stdout?.destroy();
      child.stderr?.destroy();
    };
    signal?.addEventListener("abort", stop);
  });
}

/** The longest name a branch gets from a session's first message: what a row has room for, about. */
const NAME_MAX = 28;

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** `<repository folder name>-<8 hex of its path's hash>`: two repositories of one name keep their worktrees apart. */
export const folderOf = (repository: string) =>
  `${basename(repository)}-${createHash("sha256").update(repository).digest("hex").slice(0, 8)}`;

/** The name of a branch's worktree. */
const treeOf = (branch: string) => branch.replaceAll("/", "-");

/** Whether `cwd` is, or was, in a worktree MoonVane made of `repository`: its path says so once it is gone too. */
export const isTreeOf = (repository: string, cwd: string): boolean => cwd.split(sep).includes(folderOf(repository));

/** Whether the worktree `cwd` is, or is in, was made for `branch`, and not for one checked out there since. */
export const isMadeFor = (cwd: string, branch: string): boolean => basename(checkoutOf(cwd)) === treeOf(branch);

/**
 * Where a removed worktree's repository and branch are kept, to bring it back from. Beside it, under a name no worktree
 * has: a branch can't start with a dot.
 */
const noteOf = (dir: string) => join(dirname(dir), `.${basename(dir)}.json`);

/** Where a start that is under way is kept, beside its worktree, for the next launch when MoonVane is killed during it. */
const startOf = (dir: string) => join(dirname(dir), `.${basename(dir)}${STARTING}`);
const STARTING = ".starting.json";

/**
 * Moves what a removal or a checkout that stopped halfway left in `dir` out of the way, deleting none of your files, and
 * takes `dir` off its repository's list. Says where it went; null when nothing was there.
 */
async function setAside(dir: string, repository: string): Promise<string | null> {
  const aside = existsSync(dir) ? join(dirname(dir), `.${basename(dir)}.left-${Date.now()}`) : null;
  if (aside !== null) {
    // A move needs no right to the files in it, such as those a container wrote as root.
    renameSync(dir, aside);
    // Without its link to the repository, or a git command in there would work on the worktree that takes its place.
    rmSync(join(aside, ".git"), { force: true });
  }
  // When git doesn't list it any more it says so here, and there is nothing to do.
  await git(repository, ["worktree", "remove", "--force", dir]).catch(() => undefined);
  return aside;
}

/** A worktree that could only be deleted in part: what is left was moved out of the way. */
class PartLeft extends Error {}

/** What a worktree is of: the repository, its branch and the checkout it was made from. */
type Made = { repository: string; branch: string; checkout: string };

/** One that was removed, with the copies it had of files that `.worktreeinclude` names. */
type Removed = Made & { brought: string[] };

/** What the worktree that was removed from `dir` was of; null when none was. */
async function removedFrom(dir: string): Promise<Removed | null> {
  const file = noteOf(dir);
  const note = await readJsonFile(file);
  if (note === undefined) return null;
  const { repository, branch, checkout, brought } = isObject(note) ? note : {};
  if (typeof repository !== "string" || typeof branch !== "string" || basename(dirname(dir)) !== folderOf(repository))
    throw new Error(`${file} doesn't say which branch was in ${dir}.`);
  return {
    ...{ repository, branch, checkout: typeof checkout === "string" ? checkout : repository },
    brought: Array.isArray(brought) ? brought.filter((path) => typeof path === "string") : [],
  };
}

/** Where git keeps what it knows of the worktree `tree`, which goes when the worktree does. */
const gitDirOf = (tree: string): string | null => {
  const named = /^gitdir: (.+)$/m.exec(readFileSync(join(tree, ".git"), "utf8"))?.[1];
  return named ? resolve(tree, named) : null;
};

/** In there, the checkout the worktree was made from: git itself only knows the repository, which can be a bare one. */
const CHECKOUT_FILE = "moonvane-checkout";

/** `checkout` while it is one of `repository`, which it may have made way for another since; else the repository itself. */
const stillOf = (checkout: string, repository: string): string =>
  existsSync(checkout) && repositoryIn(checkout) === repository ? checkout : repository;

/** The checkout that MoonVane made the worktree `tree` of `repository` from; the repository's own once that is gone. */
function checkoutFor(tree: string, repository: string): string {
  const file = join(gitDirOf(tree) ?? tree, CHECKOUT_FILE);
  return existsSync(file) ? stillOf(readFileSync(file, "utf8"), repository) : repository;
}

/** Where to look for what a worktree was made from: the checkout, where that is known, or the folders it can be among. */
type MadeFrom = { checkout: string | undefined; folders: () => Promise<readonly string[]> };

/**
 * The branch of `repository` that was checked out in its worktree `dir`, which is gone: as git still lists it when only the
 * folder was deleted, else by the folder's name. Null when it is gone too, and when it was on no branch with commits that
 * only git's list still leads to: making the worktree again would take it off that.
 */
async function branchOnceIn(repository: string, dir: string): Promise<string | null> {
  const list = (await git(repository, ["worktree", "list", "--porcelain"])).split("\n\n");
  const its = list.find((one) => one.startsWith(`worktree ${dir}\n`)) ?? "";
  const head = /^HEAD (\w+)$/m.exec(its)?.[1];
  if (head && /^detached$/m.test(its)) {
    const only = await git(repository, ["rev-list", "--count", head, "--not", "--branches", "--remotes"]);
    if (Number(only) > 0) return null;
  }
  const branches = (await git(repository, ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"])).split("\n");
  const on = /^branch refs\/heads\/(.+)$/m.exec(its)?.[1];
  return branches.find((one) => one === on) ?? branches.find((one) => one && treeOf(one) === basename(dir)) ?? null;
}

/** The place `within` a checkout; its top when the branch there now doesn't have it. */
const placeIn = (checkout: string, within: string): string => {
  const place = join(checkout, within);
  return existsSync(place) ? place : checkout;
};

const hasRef = (folder: string, ref: string): Promise<boolean> =>
  git(folder, ["rev-parse", "--verify", "--quiet", ref]).then(
    () => true,
    () => false,
  );

/** How many commits a branch or worktree of yours has that origin's lacks, and the other way round. */
export type Apart = { mine: number; theirs: number };

/** What `folder`'s clone has of origin's `branch`: its ref, else the commit `sha` it was last seen at; null for neither. */
async function theirsIn(folder: string, branch: string, sha: string | undefined): Promise<string | null> {
  const ref = `refs/remotes/origin/${branch}`;
  if (await hasRef(folder, ref)) return ref;
  return sha !== undefined && (await hasRef(folder, `${sha}^{commit}`)) ? sha : null;
}

/** Whether what isn't committed in the worktree `dir` is in files that differ in `theirs`, so git can't move it there. */
async function isInTheWay(dir: string, theirs: string): Promise<boolean> {
  const names = async (args: string[]) => (await git(dir, args)).split("\0").filter(Boolean);
  const [changed, made, moved] = await Promise.all([
    names(["diff", "--name-only", "--no-renames", "-z", "HEAD"]),
    names(["ls-files", "--others", "--exclude-standard", "--full-name", "-z"]),
    names(["diff", "--name-only", "--no-renames", "-z", "HEAD", theirs]),
  ]);
  // A file stands in the way of a folder by its name too.
  const clashes = (a: string, b: string) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
  return [...changed, ...made].some((path) => moved.some((other) => clashes(path, other)));
}

/** Where `branch` is checked out among the worktrees `folder`'s repository has, `folder`'s own checkout included. */
async function checkedOutAt(folder: string, branch: string): Promise<string | null> {
  const listed = (await git(folder, ["worktree", "list", "--porcelain"])).split("\n\n").map((w) => w.split("\n"));
  const at = listed.find((lines) => lines.includes(`branch refs/heads/${branch}`))?.[0]?.replace(/^worktree /, "");
  // Git keeps one on its list whose folder you deleted.
  return at && existsSync(at) ? at : null;
}

/** Whether your `branch` in `folder` lacks commits origin's has. Rejects when each has commits the other lacks. */
async function isBehind(folder: string, branch: string): Promise<boolean> {
  const [theirs, mine] = [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`];
  const holds = (all: string, part: string) =>
    git(folder, ["merge-base", "--is-ancestor", part, all]).then(
      () => true,
      () => false,
    );
  if (await holds(mine, theirs)) return false;
  if (!(await holds(theirs, mine)))
    throw new Error(`Your ${branch} in ${folder} and origin's each have commits the other lacks.`);
  return true;
}

/** Has `branch` in `folder` hold what origin's does: made to follow it, or yours from before moved forward, or `asItIs`. */
async function branchFromOrigin(
  folder: string,
  branch: string,
  asItIs: boolean,
  undo: (() => Promise<unknown>)[],
): Promise<void> {
  if (!(await hasRef(folder, `refs/heads/${branch}`))) {
    await git(folder, ["branch", "--quiet", "--track", branch, `origin/${branch}`]);
    undo.push(() => git(folder, ["branch", "-D", branch]));
    return;
  }
  if (!asItIs && (await isBehind(folder, branch)))
    await git(folder, ["fetch", "--quiet", ".", `refs/remotes/origin/${branch}:refs/heads/${branch}`]);
}

/**
 * Goes on in the worktree `dir`, which was made for `branch` before: as it is, with what origin has since. A merge that
 * only moves forward, so git refuses where it would write over a file you changed there. Without it when `asItIs`.
 */
async function goOnIn(dir: string, folder: string, branch: string, asItIs: boolean): Promise<void> {
  const on = (await git(dir, ["branch", "--show-current"])).trim();
  if (on !== branch) throw new Error(`Its worktree ${dir} is on ${on || "no branch"} now, not on ${branch}.`);
  if (!asItIs && (await isBehind(folder, branch)))
    await git(dir, ["merge", "--ff-only", "--quiet", `refs/remotes/origin/${branch}`]);
}

/** The worktrees MoonVane makes in one folder of the profile, `root`. */
export class Worktrees {
  /** The work before: each waits for it, so git never runs twice at once in a repository. */
  #last: Promise<unknown> = Promise.resolve();
  #quitting = new AbortController();

  constructor(private readonly root: string) {}

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#last.then(work);
    this.#last = done.catch(() => undefined);
    return done;
  }

  /**
   * Makes a worktree for each of `wanted`, on a new branch at its folder's HEAD, and gives each back with the worktree
   * as its `folder`. Checks all of them first. Rejects with the name of the session that failed and why, and then none
   * is left: what was made before it goes again, so the same start can be tried once more. The same when `stillWanted`,
   * asked once all are made, throws. `later` are made another time, and only checked along with them.
   */
  make(wanted: readonly Wanted[], stillWanted: () => void, later: readonly Wanted[] = []): Promise<Wanted[]> {
    return this.#inTurn(() => this.#make(wanted, stillWanted, later));
  }

  /**
   * Makes a worktree for one session you start in `folder`, on a new branch at its HEAD named after `words`, your first
   * message, and not by one of `promised`, which queued sessions get: asked at its turn, as a start before it can queue
   * more. Resolves with the same place in the worktree as
   * `folder` is in its checkout. Rejects with why when it can't be made, and then nothing is left of it.
   */
  makeFor(folder: string, words: string, promised: () => readonly string[]): Promise<string> {
    return this.#inTurn(async () => {
      const repository = await this.#repositoryFor(folder);
      const branches = [...(await branchesOf(folder)), ...(await pushedIn(folder)), ...promised()];
      // Git keeps one on its list whose folder you deleted, and makes no other there.
      const listed = (await git(folder, ["worktree", "list", "--porcelain"])).split("\n");
      const dirOf = (branch: string) => join(this.root, folderOf(repository), treeOf(branch));
      const isTaken = (branch: string) =>
        branches.some((b) => inTheWay(b, branch)) ||
        listed.includes(`worktree ${join(onDisk(this.root), relative(this.root, dirOf(branch)))}`) ||
        existsSync(dirOf(branch)) ||
        existsSync(noteOf(dirOf(branch)));
      const name = nameFrom(words);
      let branch = name;
      for (let n = 2; isTaken(branch); n++) branch = `${name}-${n}`;
      const dir = dirOf(branch);
      const checkout = checkoutOf(onDisk(folder));
      await this.#orNothing(async (undo) => {
        const copies = { from: checkout, files: await includedIn(checkout) };
        const made = { folder, branch, dir, checkout: this.#checkoutFrom(folder), copies };
        await makeOne({ ...made, repository }, undo, this.#quitting.signal);
      });
      rmSync(startOf(dir));
      return join(dir, relative(checkout, onDisk(folder)));
    });
  }

  /**
   * Makes a worktree on `branch` as `folder`'s clone has it from origin, such as a cloud session's (decision 1546). The
   * branch here follows origin's, so a push from the worktree goes on in the same pull request; one of yours by that
   * name is only moved forward, and so is a worktree that is there from before, which keeps what you did in it.
   * With `asItIs` neither is moved. `sha` is the newest commit origin's was seen at, for a branch that is gone there.
   * `still` is asked right before a worktree that is there changes, and stops it by throwing.
   * Resolves with the same place in the worktree as `folder` is in its checkout, or the worktree itself where the branch
   * has no such folder. Rejects with why, and then nothing new is left of it.
   */
  makeOn(
    folder: string,
    branch: string,
    how: { sha?: string; asItIs?: boolean; still?: () => void } = {},
  ): Promise<string> {
    const { sha, asItIs = false, still } = how;
    return this.#inTurn(async () => {
      const repository = await this.#repositoryFor(folder);
      const dir = join(this.root, folderOf(repository), treeOf(branch));
      const checkout = checkoutOf(onDisk(folder));
      const theirs = await theirsIn(folder, branch, sha);
      if (theirs === null) throw new Error(`${folder} doesn't have origin's ${branch} yet.`);
      const at = await checkedOutAt(folder, branch);
      if (at !== null && at !== onDisk(dir))
        throw new Error(`${branch} is checked out in ${at}. Switch to another branch there, then bring it home.`);
      await this.#orNothing(async (undo) => {
        if (theirs === sha) {
          const ref = `refs/remotes/origin/${branch}`;
          await git(folder, ["update-ref", ref, sha]);
          undo.push(() => git(folder, ["update-ref", "-d", ref]));
        }
        await this.#backOn(dir, folder, branch);
        if (worktreeRepository(this.root, dir) !== null) {
          still?.();
          await goOnIn(dir, folder, branch, asItIs);
        } else {
          await branchFromOrigin(folder, branch, asItIs, undo);
          const copies = { from: checkout, files: await includedIn(checkout) };
          const made = { folder, branch, dir, checkout: this.#checkoutFrom(folder), copies };
          await checkOut(made, undo, this.#quitting.signal);
        }
      });
      return placeIn(dir, relative(checkout, onDisk(folder)));
    });
  }

  /**
   * What stops `makeOn` from moving your `branch` forward to origin's: each has commits the other lacks, or what isn't
   * committed in its worktree is in the way, and then `mine` is 0. Null when nothing does. `sha` is as for `makeOn`.
   */
  apart(folder: string, branch: string, sha?: string): Promise<Apart | null> {
    return this.#inTurn(async () => {
      const ours = `refs/heads/${branch}`;
      const theirs = await theirsIn(folder, branch, sha);
      if (theirs === null || !(await hasRef(folder, ours))) return null;
      const counts = await git(folder, ["rev-list", "--left-right", "--count", `${ours}...${theirs}`]);
      const [mine = 0, lacks = 0] = counts.trim().split("\t").map(Number);
      if (lacks === 0) return null;
      if (mine > 0) return { mine, theirs: lacks };
      const dir = join(this.root, folderOf(await this.#repositoryFor(folder)), treeOf(branch));
      const blocked = worktreeRepository(this.root, dir) !== null && (await isInTheWay(dir, theirs));
      return blocked ? { mine, theirs: lacks } : null;
    });
  }

  /**
   * Brings back the worktree on `branch` that was removed from `dir` when its session was archived, if one was. Its
   * note goes when the branch does: `makeOn` then makes both anew from origin's.
   */
  async #backOn(dir: string, folder: string, branch: string): Promise<void> {
    const removed = await removedFrom(dir);
    if (!removed) return;
    if (removed.branch !== branch)
      throw new Error(
        `Its worktree was on ${removed.branch}, not on ${branch}, when its session was archived. History can reopen that session.`,
      );
    if (await hasRef(folder, `refs/heads/${branch}`)) await this.#bringBack(dir);
    else rmSync(noteOf(dir));
  }

  /**
   * What New session says of a worktree for a session in `folder` before there is one: what git ignores in its checkout
   * that the worktree gets a copy of, and what it wouldn't have; or why it can't have one, with folders by their name.
   */
  async offer(folder: string): Promise<{ brings: string[]; misses: string[] } | { cant: string }> {
    try {
      await this.#repositoryFor(folder);
      const checkout = checkoutOf(onDisk(folder));
      const brings = await includedIn(checkout);
      return { brings, misses: await missedWithout(checkout, brings) };
    } catch (err) {
      return { cant: errorOf(err).replaceAll(folder, basename(folder)) };
    }
  }

  /** Whether `folder` is, or is in, a worktree MoonVane made. */
  isOne(folder: string): boolean {
    return worktreeOf(this.root, folder) !== null;
  }

  /** The repository a session you start in `folder` gets a worktree of. Throws with why when there can't be one. */
  async #repositoryFor(folder: string): Promise<string> {
    if (!inGit(onDisk(folder))) throw new Error(`${folder} isn't in git.`);
    const repository = await treesOf(folder);
    // Such as the clone a pull request of yours is fixed in: it has no remote, so the work couldn't leave it.
    if (isIn(onDisk(dirname(this.root)), repository))
      throw new Error(`${folder} is in a clone MoonVane keeps for itself, which has no remote to push to.`);
    await checkCommit(folder);
    await git(folder, ["rev-parse", "--verify", "--quiet", "HEAD:./"]).catch(() => {
      throw new Error(`${folder} isn't committed, so a worktree doesn't have it.`);
    });
    return repository;
  }

  /**
   * Removes the worktree `cwd` once its session is archived, and says what is left: its branch, which is never deleted,
   * or the folder and why. It stays with anything in it that isn't committed or pushed, or that only this folder has,
   * and while a program or one of the sessions in `open()`, the folders of those that are left, is in it. `cwd` can be a
   * folder in it too. `gone` when something else removed it. Null for one MoonVane removed before, and for any folder it
   * didn't make, which it leaves alone.
   */
  async remove(cwd: string, open: () => readonly string[]): Promise<WorktreeEnd | null> {
    let dir: string | null = null;
    try {
      dir = this.#treeAt(cwd);
      // Asked before its turn too, so no other session's archive waits for a start.
      if (dir === null) return null;
      if (!existsSync(dir)) return this.#wentFrom(dir);
      if (worktreeRepository(this.root, dir) === null) return null;
      const tree = dir;
      return await this.#inTurn(() => this.#remove(tree, open));
    } catch (err) {
      // Something else deleted it meanwhile, so nothing stays.
      if (dir !== null && !existsSync(dir) && !(err instanceof PartLeft)) return this.#wentFrom(dir);
      return { stays: errorOf(err) };
    }
  }

  /**
   * Why each worktree is still there that no session in `open`, the folders of those in the window, works in: by the
   * newest of `past`, which come newest first, that worked in it (SS12).
   */
  async keptFor(past: readonly StoredSession[], open: readonly string[]): Promise<Record<string, string>> {
    const inUse = open.map(onDisk);
    const last = new Map<string, string>();
    for (const { cwd, sessionId } of past) {
      const dir = this.#treeAt(cwd);
      if (dir === null || last.has(dir) || !existsSync(dir) || inUse.some((folder) => isIn(dir, folder))) continue;
      if (worktreeRepository(this.root, dir) !== null) last.set(dir, sessionId);
    }
    return Object.fromEntries(await Promise.all([...last].map(async ([dir, id]) => [id, await this.#whyKept(dir)])));
  }

  async #whyKept(dir: string): Promise<string> {
    try {
      const repository = worktreeRepository(this.root, dir);
      if (repository === null) return "git doesn't know it any more";
      const kept = await keptBy(dir, checkoutFor(dir, repository));
      if ("stays" in kept) return kept.stays;
      const running = await runsIn(dir);
      if (running.length > 0) return `${running.join(", ")} still runs in it`;
      return "nothing in it would be lost. Reopen the session and archive it to remove it";
    } catch (err) {
      return errorOf(err);
    }
  }

  /** What there is to say of a worktree that isn't at `dir` any more: nothing when MoonVane's own note tells why. */
  #wentFrom(dir: string): WorktreeEnd | null {
    return existsSync(noteOf(dir)) ? null : { gone: true };
  }

  /**
   * Puts the worktree that `cwd` is or was in back, on its branch as that is now. Nothing for one that is there, or that
   * MoonVane never removed. Resolves with whether it did, and rejects with why when it can't come back.
   */
  async bringBack(cwd: string): Promise<boolean> {
    const dir = this.#treeAt(cwd);
    return dir !== null && (await this.#inTurn(() => this.#bringBack(dir)));
  }

  /** Whether no session can work in `cwd`: it isn't there, or what put its worktree back was stopped halfway. */
  isGone(cwd: string): boolean {
    const dir = this.#treeAt(cwd);
    return !existsSync(cwd) || (dir !== null && existsSync(noteOf(dir)));
  }

  /**
   * What can be put back of the worktree that is gone from `cwd` though MoonVane didn't remove it. It was made from
   * `made.checkout`, or else of the repository of one of `made.folders()`. Null when that or its branch can't be found,
   * while the worktree is still there, and for any other folder.
   */
  async lostFrom(cwd: string, made: MadeFrom): Promise<LostTree | null> {
    const at = this.#placeAt(cwd);
    const lost = at && (await this.#lost(at.dir, made));
    if (!lost) return null;
    const { repository, branch, checkout } = lost;
    const ref = `refs/heads/${branch}`;
    const [commits, remote] = await Promise.all([
      git(checkout, ["rev-list", "--count", ref, "--not", "HEAD"]),
      git(repository, ["for-each-ref", "--count=1", `refs/remotes/*/${branch}`]),
    ]);
    return {
      place: relative(dirname(onDisk(this.root)), at.dir),
      commits: Number(commits),
      branch: { name: branch, pushed: remote.trim() !== "" },
      worktreeOf: { checkout, folder: placeIn(checkout, at.within) },
    };
  }

  /** Puts back the worktree that `lostFrom` finds, on its branch as that is now. Nothing for one that is there. */
  async makeAgain(cwd: string, made: MadeFrom): Promise<void> {
    const dir = this.#treeAt(cwd);
    if (dir === null) return;
    await this.#inTurn(async () => {
      // Only in its turn: another session of the same worktree may have had it made just before.
      if (!this.isGone(cwd)) return;
      const lost = await this.#lost(dir, made);
      if (!lost) throw new Error(`MoonVane found no branch to make ${dir} again from.`);
      const brought = await includedIn(lost.checkout);
      // The note first: a checkout that is stopped halfway is then known not to be whole, and can be tried again.
      await writeJsonAtomic(noteOf(dir), { ...lost, brought } satisfies Removed);
      await this.#bringBack(dir, "Its folder was removed outside MoonVane");
    });
  }

  /** Counts the worktree `cwd` is in as there again when you put it back yourself after MoonVane couldn't. */
  async takeBack(cwd: string): Promise<void> {
    const dir = this.#treeAt(cwd);
    if (dir === null || !existsSync(noteOf(dir))) return;
    await this.#inTurn(async () => {
      if (await this.#isWhole(dir)) await this.#bringBack(dir);
    });
  }

  /** What the worktree that is gone from `dir` was of, while its branch is still there. */
  async #lost(dir: string, { checkout, folders }: MadeFrom): Promise<Made | null> {
    const known = await removedFrom(dir);
    if (known) return (await hasRef(known.repository, `refs/heads/${known.branch}`)) ? known : null;
    // Only a folder in it is gone, and the rest can hold work.
    if (existsSync(dir)) return null;
    const from = checkout !== undefined && existsSync(checkout) ? [checkout] : await folders();
    const repository = from.map(repositoryIn).find((one) => folderOf(one) === basename(dirname(dir)));
    const branch = repository === undefined ? null : await branchOnceIn(repository, dir);
    if (repository === undefined || branch === null) return null;
    return { repository, branch, checkout: stillOf(checkout ?? repository, repository) };
  }

  /** The repository of the worktree that was removed from `cwd`, for History to list its sessions under; else null. */
  async removedOf(cwd: string): Promise<string | null> {
    const dir = this.#treeAt(cwd);
    if (dir === null || existsSync(dir)) return null;
    return (await removedFrom(dir))?.repository ?? null;
  }

  /**
   * `sessions` with the folder you started each one in for a `cwd`, in place of a worktree of it that MoonVane made:
   * also once that was removed. For a list of the folders you work in, where a worktree is none.
   */
  startedIn(sessions: readonly StoredSession[]): Promise<StoredSession[]> {
    return Promise.all(sessions.map(async (s) => ({ ...s, cwd: await this.#startedIn(s.cwd) })));
  }

  async #startedIn(cwd: string): Promise<string> {
    const at = this.#placeAt(cwd);
    if (at === null) return cwd;
    try {
      if (existsSync(at.dir)) return worktreeOf(this.root, cwd)?.folder ?? cwd;
      const removed = await removedFrom(at.dir);
      return removed ? placeIn(stillOf(removed.checkout, removed.repository), at.within) : cwd;
    } catch {
      // A file that can't be read takes no folder off the list but its own; starting or reopening it says what is wrong.
      return cwd;
    }
  }

  /** The checkout a worktree made from `folder` is of: for one in a worktree MoonVane made, the one that is of. */
  #checkoutFrom(folder: string): string {
    return worktreeOf(this.root, folder)?.checkout ?? checkoutOf(onDisk(folder));
  }

  /** The place for a worktree that `cwd` is, or is in, there or not; null anywhere else. */
  #treeAt(cwd: string): string | null {
    return this.#placeAt(cwd)?.dir ?? null;
  }

  /** The same, with where in it `cwd` is. */
  #placeAt(cwd: string): { dir: string; within: string } | null {
    const root = onDisk(this.root);
    for (const from of [this.root, root]) {
      const [folder = "", tree, ...within] = relative(from, onDisk(cwd)).split(sep);
      if (tree && folder !== "..") return { dir: join(root, folder, tree), within: within.join(sep) };
    }
    return null;
  }

  /**
   * For a launch: takes back what starts had made that MoonVane was killed during, so that the same start can be tried
   * again. No session ever ran in one. A branch that has moved since is somebody's work, and stays with its worktree.
   */
  clearUnfinished(): Promise<void> {
    return this.#inTurn(async () => {
      const failed: string[] = [];
      const folders = existsSync(this.root) ? readdirSync(this.root) : [];
      // One that can't go stays for the next launch, and the others go.
      for (const folder of folders.map((name) => join(this.root, name)).filter((one) => statSync(one).isDirectory()))
        for (const name of readdirSync(folder).filter((one) => one.startsWith(".") && one.endsWith(STARTING)))
          await this.#clear(join(folder, name.slice(1, -STARTING.length))).catch((err: Error) =>
            failed.push(err.message),
          );
      if (failed.length > 0) throw new Error(failed.join("\n"));
    });
  }

  async #clear(dir: string): Promise<void> {
    const start = await readJsonFile(startOf(dir));
    const { repository, branch, tip } = isObject(start) ? start : {};
    if (typeof repository !== "string" || typeof branch !== "string" || typeof tip !== "string")
      throw new Error(`${startOf(dir)} doesn't say which branch ${dir} was made for.`);
    // Such as on a drive that isn't there now: a later launch can still do it.
    if (!existsSync(repository)) return;
    const ref = `refs/heads/${branch}`;
    const now = (await git(repository, ["for-each-ref", "--format=%(objectname)", ref])).trim();
    const listed = (await git(repository, ["worktree", "list", "--porcelain"])).split("\n\n");
    const isIts = (one: string) => one.startsWith(`worktree ${join(onDisk(dirname(dir)), basename(dir))}\n`);
    // Checked out anywhere else, it is somebody's by now.
    const isTaken = listed.some((one) => one.split("\n").includes(`branch ${ref}`) && !isIts(one));
    if (now === tip && !isTaken) {
      // Git locks a worktree while it writes it, and a git that was killed leaves it so.
      if (listed.some((one) => isIts(one) && /^locked/m.test(one))) await git(repository, ["worktree", "unlock", dir]);
      const isUntouched = (await this.#isWhole(dir)) && (await git(dir, ["status", "--porcelain"])) === "";
      if (isUntouched) await git(repository, ["worktree", "remove", "--force", dir]);
      // Half written, or with files that aren't the branch's: nothing tells yours from those of the start.
      else await setAside(dir, repository);
      // Only while it is where the start put it.
      await git(repository, ["update-ref", "-d", ref, tip]);
    }
    rmSync(startOf(dir));
  }

  /** For quitting: stops a start that is under way, and resolves once what it had made is gone. */
  stop(): Promise<unknown> {
    this.#quitting.abort();
    return this.#last;
  }

  async #make(wanted: readonly Wanted[], stillWanted: () => void, later: readonly Wanted[]): Promise<Wanted[]> {
    const planned: Planned[] = [];
    for (const w of [...wanted, ...later]) planned.push(await about(w, plan(this.root, w, planned)));
    planned.length = wanted.length;
    await this.#orNothing(async (undo) => {
      for (const p of planned)
        await about(p, makeOne({ ...p, checkout: this.#checkoutFrom(p.folder) }, undo, this.#quitting.signal));
      stillWanted();
    });
    for (const { dir } of planned) rmSync(startOf(dir));
    return planned.map(({ name, dir, branch }) => ({ name, folder: dir, branch }));
  }

  /** Does `work`, and when that fails takes back what it noted in `undo`, the last first. */
  async #orNothing(work: (undo: (() => Promise<unknown>)[]) => Promise<void>): Promise<void> {
    const undo: (() => Promise<unknown>)[] = [];
    try {
      await work(undo);
    } catch (err) {
      const left: string[] = [];
      for (const step of undo.reverse()) await step().catch((e: unknown) => left.push(errorOf(e)));
      const also = left.length > 0 ? ` MoonVane couldn't take back all it had made: ${left.join(" ")}` : "";
      throw new Error(`${errorOf(err)}${also}`);
    }
  }

  async #remove(dir: string, open: () => readonly string[]): Promise<WorktreeEnd | null> {
    const repository = worktreeRepository(this.root, dir);
    if (repository === null) return existsSync(dir) ? null : this.#wentFrom(dir);
    const shared = () => open().some((folder) => isIn(dir, onDisk(folder)));
    const SHARED = { stays: "another session is in it" };
    if (shared()) return SHARED;
    const running = await runningIn(dir);
    const checkout = checkoutFor(dir, repository);
    // Asked once programs had time to end, as one may still commit, but told first: you can only take care of the work.
    const kept = await keptBy(dir, checkout);
    if ("stays" in kept) return kept;
    if (running.length > 0) return { stays: `${running.join(", ")} still runs in it` };
    // Once more, as one can have started while git was asked.
    if (shared()) return SHARED;
    // Before the folder goes, or a crash in between would leave nothing to bring it back from.
    const brought = (await includedIn(checkout)).filter((path) => existsSync(join(dir, path)));
    const removed: Removed = { repository, branch: kept.branch, checkout, brought };
    await writeJsonAtomic(noteOf(dir), removed);
    try {
      // Without --force, so git looks once more by itself, and refuses one that you locked or that has submodules.
      await git(repository, ["worktree", "remove", dir]);
    } catch (err) {
      if (await this.#isWhole(dir)) rmSync(noteOf(dir));
      else {
        const aside = await setAside(dir, repository);
        if (aside) throw new PartLeft(`only part of it could be deleted, and the rest is in ${aside}: ${errorOf(err)}`);
      }
      throw err;
    }
    return kept;
  }

  /** Whether the worktree `dir` is all there: not after a removal or a checkout that stopped halfway. */
  async #isWhole(dir: string): Promise<boolean> {
    if (!existsSync(dir) || worktreeRepository(this.root, dir) === null) return false;
    const [files, deleted] = [await git(dir, ["ls-files"]), await git(dir, ["ls-files", "--deleted"])];
    return files !== "" && deleted === "";
  }

  async #bringBack(dir: string, was = "Its worktree was removed when it was archived"): Promise<boolean> {
    const removed = await removedFrom(dir);
    if (!removed) return false;
    const { repository, branch } = removed;
    const checkout = stillOf(removed.checkout, repository);
    const copies = { from: checkout, files: removed.brought };
    if (await this.#isWhole(dir)) {
      // The files git ignores may still be missing, when what stopped was the removal or the copying of those.
      await copyInto(copies, dir, this.#quitting.signal);
      rmSync(noteOf(dir));
      return false;
    }
    if (!existsSync(repository)) throw new Error(`${was}, and its repository ${repository} is gone since.`);
    await git(repository, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).catch(() => {
      throw new Error(`${was}, and its branch ${branch} is gone since.`);
    });
    const aside = await setAside(dir, repository);
    const undo: (() => Promise<unknown>)[] = [];
    try {
      await checkOut({ folder: repository, branch, dir, checkout, copies }, undo, this.#quitting.signal);
    } catch (err) {
      for (const step of undo) await step();
      const left = aside ? ` What was left in its folder is in ${aside}.` : "";
      throw new Error(`${was}, and can't come back: ${errorOf(err)}${left}`);
    }
    return true;
  }
}

/** What `done` gives, its error starting with the session's name. */
const about = <T>({ name }: Wanted, done: Promise<T>): Promise<T> =>
  done.catch((err: unknown) => {
    throw new Error(`${name}: ${errorOf(err)}`);
  });

/** Whether git can't keep both branches: `lanes` and `lanes/4211` can't both be files, nor can two that differ in case on a Mac. */
function clash(a: string, b: string): boolean {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

/** Whether one repository can't have worktrees on both branches: `a/b` and `a-b` are two branches and one folder. */
export const inTheWay = (a: string, b: string): boolean =>
  clash(a, b) || a.replaceAll("/", "-").toLowerCase() === b.replaceAll("/", "-").toLowerCase();

/** The repository `folder` is in. Throws when that can't have worktrees, whatever their branch. */
export async function treesOf(folder: string): Promise<string> {
  const found = await git(folder, ["rev-parse", "--show-toplevel", "--git-common-dir"]).catch((err: unknown) => {
    throw new Error(`${folder} isn't a git checkout: ${errorOf(err)}`);
  });
  const common = onDisk(resolve(folder, found.trim().split("\n").at(-1) ?? ""));
  const repository = repositoryIn(folder);
  // Its worktrees would name that git folder as their repository, so nothing could tell that they are this one's.
  if (repository !== (basename(common) === ".git" ? dirname(common) : common))
    throw new Error(`${folder} keeps its git folder elsewhere, as a submodule does, so it can't have worktrees here.`);
  return repository;
}

/** Throws when the repository `folder` is in has nothing to branch from. */
async function checkCommit(folder: string): Promise<void> {
  await git(folder, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]).catch(() => {
    throw new Error(`${folder} has no commit to branch from yet.`);
  });
}

const branchesOf = async (folder: string): Promise<string[]> =>
  (await git(folder, ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"])).split("\n").filter(Boolean);

/** The branches on the remotes, as last fetched, by the name they have there. */
const pushedIn = async (folder: string): Promise<string[]> =>
  (await git(folder, ["for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes"])).split("\n").filter(Boolean);

/** A branch's name from the first line of `words`, cut at a whole word; `new-work` when that leaves none. */
function nameFrom(words: string): string {
  const whole = slug(words.trim().split("\n")[0] ?? "", "new-work");
  if (whole.length <= NAME_MAX) return whole;
  const cut = whole.slice(0, NAME_MAX + 1).lastIndexOf("-");
  return whole.slice(0, cut > 0 ? cut : NAME_MAX);
}

/** Checks that `wanted` can have its worktree beside those `before` it, and says where it goes. Changes nothing. */
async function plan(root: string, wanted: Wanted, before: readonly Planned[]): Promise<Planned> {
  const { folder, branch } = wanted;
  const repository = await treesOf(folder);
  // It prints the branch a name stands for: `@{-1}` is the one before, and no name of its own.
  const valid = await git(folder, ["check-ref-format", "--branch", branch]).then(
    (name) => name.trim() === branch,
    () => false,
  );
  if (!valid) throw new Error(`"${branch}" can't be a branch's name.`);
  await checkCommit(folder);
  const taken = (await branchesOf(folder)).find((b) => clash(b, branch));
  if (taken === branch) throw new Error(`There is already a branch ${branch}.`);
  if (taken) throw new Error(`Git can't keep a branch ${branch} beside ${taken}, which is there already.`);
  const twin = before.find((p) => p.repository === repository && clash(p.branch, branch));
  if (twin) throw new Error(`Its branch ${branch} clashes with ${twin.branch}, the branch of ${twin.name}.`);
  const dir = join(root, folderOf(repository), treeOf(branch));
  // An archived session's conversation goes on in the folder it had, so that is never another session's.
  if (existsSync(noteOf(dir))) throw new Error(`The folder for its branch, ${dir}, was an archived session's.`);
  // `a/b` and `a-b` are two branches and one folder.
  if (existsSync(dir) || before.some((p) => p.dir.toLowerCase() === dir.toLowerCase()))
    throw new Error(`The folder for its branch, ${dir}, is taken.`);
  return { ...wanted, repository, dir };
}

/** A worktree to make, with the ignored files that are copied to it, if any, and the folder those come `from`. */
type ToCheckOut = Pick<Planned, "folder" | "branch" | "dir"> &
  Pick<Made, "checkout"> & { copies?: { from: string; files: readonly string[] } };

/** Makes one, noting in `undo` how to take back each thing it made. */
async function makeOne(
  planned: ToCheckOut & { repository: string },
  undo: (() => Promise<unknown>)[],
  signal: AbortSignal,
): Promise<void> {
  const { folder, branch, dir, repository } = planned;
  const tip = (await git(folder, ["rev-parse", "HEAD"])).trim();
  mkdirSync(dirname(dir), { recursive: true });
  await writeJsonAtomic(startOf(dir), { repository, branch, tip });
  undo.push(async () => rmSync(startOf(dir), { force: true }));
  // The branch in a command of its own: when that fails the branch isn't MoonVane's, and taking it back would delete
  // yours. Without a branch to follow, whatever git's settings say, or a push could go to the one it started from.
  await git(folder, ["branch", "--no-track", branch, "HEAD"]);
  undo.push(() => git(folder, ["branch", "-D", branch]));
  await checkOut(planned, undo, signal);
}

/** Makes the worktree `dir` on `branch`, which is there, of the repository `folder` is in, and notes its `checkout`. */
async function checkOut(
  { folder, branch, dir, checkout, copies }: ToCheckOut,
  undo: (() => Promise<unknown>)[],
  signal: AbortSignal,
): Promise<void> {
  await git(folder, ["worktree", "add", "--quiet", "--no-checkout", dir, branch]);
  undo.push(() => git(folder, ["worktree", "remove", "--force", dir]));
  writeFileSync(join(gitDirOf(dir) ?? dir, CHECKOUT_FILE), checkout);
  // The files last, by a git that writes them itself: one that `worktree add` starts would go on after a timeout. Only
  // this and the copying take long, so only they are stopped halfway: git may have finished a short command as it was stopped. Not
  // `reset --hard`, which also locks the branch: stopped just as it does, git leaves the lock and the branch can't go.
  await git(dir, ["read-tree", "--reset", "-u", "HEAD"], signal);
  if (copies) await copyInto(copies, dir, signal);
  // Only now, so one that was stopped halfway is still known not to be whole.
  rmSync(noteOf(dir), { force: true });
}

/**
 * The checkout that MoonVane made the worktree `cwd` is in from, and the folder in it that a session in `cwd` would work
 * in without its worktree. Null for any other folder.
 */
export function worktreeOf(root: string, cwd: string): WorktreeOf | null {
  const tree = checkoutOf(onDisk(cwd));
  const repository = worktreeRepository(root, tree);
  if (repository === null) return null;
  const checkout = checkoutFor(tree, repository);
  return { checkout, folder: placeIn(checkout, relative(tree, onDisk(cwd))) };
}

/**
 * The repository `cwd` is a worktree of, when MoonVane made that worktree in `root`; null for any other folder, one
 * inside such a worktree too. Read from git's files and not from what a session says of itself: the folder is where
 * MoonVane puts that repository's worktrees, once links are followed, and the repository lists it as one of its own.
 */
export function worktreeRepository(root: string, cwd: string): string | null {
  const tree = onDisk(cwd);
  if (dirname(dirname(tree)) !== onDisk(root) || !existsSync(join(tree, ".git"))) return null;
  const repository = repositoryIn(tree);
  if (repository === tree || basename(dirname(tree)) !== folderOf(repository)) return null;
  const gitDir = gitDirOf(tree);
  const listed = gitDir && join(gitDir, "gitdir");
  if (!listed || !existsSync(listed)) return null;
  return resolve(dirname(listed), readFileSync(listed, "utf8").trim()) === join(tree, ".git") ? repository : null;
}
