// What a session changed in its folder, read from git for the review view (plan step 6a). A point in time is a
// tree id from `snapshot`, so every review scope (this turn, since my review, the whole session) is one
// tree-to-tree diff, and untracked files count like any other ([decision 0009](../../../docs/decisions/0009-diff-snapshots.md)).

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";

export type DiffLine = {
  kind: "context" | "add" | "del";
  text: string;
  /** Line number on the old side; absent on an added line. */
  old?: number;
  /** Line number on the new side; absent on a removed line. */
  new?: number;
  /** git's "\ No newline at end of file" follows this line. */
  noNewline?: true;
};

export type Hunk = {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** The text after the second `@@`: git's guess at the enclosing function. */
  section: string;
  lines: DiffLine[];
  /** The hunk is the whole of a file that was added or deleted, with git's mode for it (`100755` for a program). */
  whole?: { change: "added" | "deleted"; mode: string };
};

export type FileDiff = {
  path: string;
  /** The path before a rename. */
  oldPath?: string;
  status: "added" | "deleted" | "modified" | "renamed";
  binary: boolean;
  added: number;
  removed: number;
  /**
   * The file's git blob id now: the Review tab keeps "viewed" per file and blob, so an edit after viewing shows.
   * Null when git prints no index line (a rename or mode change with the same content).
   */
  blob: string | null;
  /** The git blob id a binary file had before, for its picture then; absent for a new or text file. */
  oldBlob?: string;
  hunks: Hunk[];
  /**
   * What the repository's `.gitattributes` say of `linguist-generated`: true where set, false where unset, absent
   * where nothing says, and the review's path rules decide ([decision 0037](../../../docs/decisions/0037-generated-files.md)).
   */
  generated?: boolean;
};

// Byte limit for one diff; git's output past it is an error, not a silent cut.
const MAX_OUTPUT = 64 * 1024 * 1024;

export function git(
  cwd: string,
  args: string[],
  env?: NodeJS.ProcessEnv,
  input?: string | Buffer,
  encoding: "utf8" | "base64" = "utf8",
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      ["-C", cwd, "-c", "core.quotePath=false", ...args],
      {
        ...{ encoding, maxBuffer: MAX_OUTPUT, env: env ? { ...process.env, ...env } : process.env },
        ...(signal ? { signal } : {}),
      },
      (err, out, stderr) => {
        // execFile encodes both streams alike, and git's reason is text whatever the output is.
        const why = Buffer.from(stderr, encoding).toString().trim();
        if (err) reject(new Error(`git ${args[0]} failed in ${cwd}: ${why || err.message}`));
        else resolve(out);
      },
    );
    child.stdin?.on("error", () => {
      // A git that stops before it has read it all breaks the pipe: its exit says why, and rejects above.
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

const indexPathCache = new Map<string, string>();

async function indexPathFor(cwd: string): Promise<string> {
  const cached = indexPathCache.get(cwd);
  if (cached && existsSync(dirname(cached))) return cached;
  const real = (await git(cwd, ["rev-parse", "--git-path", "index"])).trim();
  const resolved = isAbsolute(real) ? real : join(cwd, real);
  indexPathCache.set(cwd, resolved);
  return resolved;
}

/**
 * The folder as it is now, untracked files included and ignored ones left out, as a git tree id. Uses a copy of
 * the index, so what the user has staged is untouched; the new blobs land in the repository's object store. `signal`
 * ends a git that takes too long.
 */
export async function snapshot(cwd: string, signal?: AbortSignal): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "moonvane-snapshot-"));
  try {
    const index = join(dir, "index");
    try {
      await copyIndex(await indexPathFor(cwd), index);
    } catch {
      indexPathCache.delete(cwd);
      await copyIndex(await indexPathFor(cwd), index);
    }
    const env = { GIT_INDEX_FILE: index };
    await git(cwd, ["add", "--all", "--", "."], env, undefined, "utf8", signal);
    return (await git(cwd, ["write-tree"], env, undefined, "utf8", signal)).trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function copyIndex(from: string, to: string): Promise<void> {
  try {
    await copyFile(from, to);
    // Git trusts an entry whose stat matches unless the file is as new as the index; a fresh mtime on the copy
    // would hide a same-size edit made in the second the index was written.
    const { atime, mtime } = await stat(from);
    await utimes(to, atime, mtime);
  } catch (err) {
    // A repository with nothing staged yet has no index file; git then starts from an empty one.
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

/**
 * A tree of `files` (path to blob id, the blobs already in `repo`), built in a throwaway index: a teammate's pull
 * request becomes two trees this way (plan M3, R4), and the same diff as a session's.
 */
export async function treeOf(repo: string, files: { path: string; blob: string }[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "moonvane-tree-"));
  try {
    const env = { GIT_INDEX_FILE: join(dir, "index") };
    const info = files.map((f) => `100644 ${f.blob}\t${f.path}`).join("\n");
    if (info) await git(repo, ["update-index", "--add", "--index-info"], env, `${info}\n`);
    return (await git(repo, ["write-tree"], env)).trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const making = new Map<string, Promise<unknown>>();

/** A git repository at `dir`, made if there is none yet: the cache teammates' pull requests' blobs go into. */
export async function cacheRepo(dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  // Git makes .git before what makes it a repository, so whoever asks meanwhile waits for the one making it.
  if (!making.has(dir) && !existsSync(join(dir, ".git"))) {
    making.set(
      dir,
      git(dir, ["init", "--quiet"]).finally(() => making.delete(dir)),
    );
  }
  await making.get(dir);
  return dir;
}

/** Stores `content` in `repo` as a blob and returns its id. */
export async function storeBlob(repo: string, content: Buffer): Promise<string> {
  return (await git(repo, ["hash-object", "-w", "--stdin"], undefined, content)).trim();
}

/** Whether `repo` holds the blob `id` already. */
export function hasBlob(repo: string, id: string): Promise<boolean> {
  return git(repo, ["cat-file", "-e", `${id}^{blob}`]).then(
    () => true,
    () => false,
  );
}

/** What changed from tree `a` to tree `b`. */
export async function diffTrees(repo: string, a: string, b: string): Promise<FileDiff[]> {
  return parseDiff(
    await git(repo, ["diff", "--no-color", "--no-ext-diff", "--full-index", "--find-renames", a, b, "--"]),
  );
}

/** What changed from `base` (a commit, or a tree from `snapshot`) to the folder as it is now. */
export async function diffSince(cwd: string, base: string): Promise<FileDiff[]> {
  if (base.startsWith("-")) throw new Error(`Not a git revision: ${base}`);
  const now = await snapshot(cwd);
  return parseDiff(
    await git(cwd, ["diff", "--no-color", "--no-ext-diff", "--full-index", "--find-renames", base, now, "--"]),
  );
}

// commit-tree needs a name, and a machine may have none set. The date is fixed so the same tree on the same base is
// the same commit each time, and a forecast of folders that didn't change writes nothing new.
const FORECAST_ENV = {
  GIT_AUTHOR_NAME: "MoonVane",
  GIT_AUTHOR_EMAIL: "moonvane@localhost",
  GIT_AUTHOR_DATE: "@0 +0000",
  GIT_COMMITTER_NAME: "MoonVane",
  GIT_COMMITTER_EMAIL: "moonvane@localhost",
  GIT_COMMITTER_DATE: "@0 +0000",
};

/** Runs git where an exit code of 1 is an answer, not a failure: what it printed, and whether it exited with 0. */
function answer(cwd: string, args: string[], signal?: AbortSignal): Promise<{ out: string; ok: boolean }> {
  return new Promise((resolve, reject) => {
    const opts = { encoding: "utf8", maxBuffer: MAX_OUTPUT, ...(signal ? { signal } : {}) } as const;
    execFile("git", ["-C", cwd, "-c", "core.quotePath=false", ...args], opts, (err, out, stderr) => {
      if (!err || err.code === 1) resolve({ out, ok: !err });
      else reject(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || err.message}`));
    });
  });
}

/** A folder of a repository as `snapshot` kept it. */
type Folder = { cwd: string; tree: string };

/** The commit `cwd`'s `HEAD` names; none on a branch that has no commit yet, which has nothing to merge from. */
async function headOf(cwd: string): Promise<string | undefined> {
  const head = await answer(cwd, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  return head.ok ? head.out.trim() : undefined;
}

/**
 * The files that would conflict if a folder of a repository, kept as a tree by `snapshot`, were merged with another
 * folder of it or with a commit: each tree stands on its folder's `HEAD`, and the merge starts where the two sides
 * parted. None when they would merge, and none for two branches with no history in common, which nobody merges. Git
 * works it out in the object store (`merge-tree --write-tree`, git 2.38 or newer): no ref, index or working file
 * changes.
 */
export async function mergeConflicts(a: Folder, b: Folder | { commit: string }): Promise<string[]> {
  const ours = await headOf(a.cwd);
  const theirs = "commit" in b ? b.commit : await headOf(b.cwd);
  if (!ours || !theirs) return [];
  const parted = await answer(a.cwd, ["merge-base", ours, theirs]);
  if (!parted.ok) return [];
  const base = parted.out.trim();
  const other = "commit" in b ? b.commit : await onBase(a.cwd, b.tree, base);
  return (await mergeTree(a.cwd, await onBase(a.cwd, a.tree, base), other)).conflicts;
}

/** A commit of `tree` on `parents`, which no ref names: merge-tree takes commits. */
export async function onBase(cwd: string, tree: string, ...parents: string[]): Promise<string> {
  const on = parents.flatMap((parent) => ["-p", parent]);
  return (await git(cwd, ["commit-tree", tree, ...on, "-m", "MoonVane merge forecast"], FORECAST_ENV)).trim();
}

/** The tree two commits merge to, and the files in it that conflict. Changes no ref, index or working file. */
export async function mergeTree(
  cwd: string,
  ours: string,
  theirs: string,
  signal?: AbortSignal,
): Promise<{ tree: string; conflicts: string[] }> {
  const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", "--allow-unrelated-histories", "-z"];
  const merged = await answer(cwd, [...args, ours, theirs], signal).catch((err: Error) => {
    // An older git doesn't know --write-tree, and answers with how to use it.
    throw err.message.includes("usage:") ? new Error(`${err.message}. This needs git 2.38 or newer`) : err;
  });
  // The merged tree's id comes first, then the files that conflict.
  const [tree = "", ...files] = merged.out.split("\0");
  return { tree, conflicts: merged.ok ? [] : files.filter(Boolean) };
}

/** A folder at a point in time: its tree, the commit it had checked out (none before the first), and when. */
export type Point = { tree: string; head: string | undefined; at: number };

/** The folder as it is now, as a point to compare with later. */
export async function pointNow(cwd: string): Promise<Point> {
  const at = Math.floor(Date.now() / 1000);
  const head = await headOf(cwd);
  return { tree: await snapshot(cwd), head, at };
}

/**
 * What the work in the folder changed since `point`: what changed in it, without what came in from the branch it
 * lands on, such as by a pull. The point is moved over the main line's new commits first, except those that hold
 * work committed in this folder since, so a pull request merged and pulled back still shows
 * ([decision 0076](../../../docs/decisions/0076-review-leaves-out-main.md)).
 */
export async function workSince(cwd: string, point: Point): Promise<FileDiff[]> {
  return diffSince(cwd, await overMain(cwd, point));
}

// Each point's last move, since the row's count and every look at Review ask again while nothing came in.
const moved = new WeakMap<Point, { head: string; main: string; tree: string }>();

async function overMain(cwd: string, point: Point): Promise<string> {
  const [head, ref] = [await headOf(cwd), await mainLine(cwd)];
  if (!point.head || !head || !ref || head === point.head) return point.tree;
  const main = (await git(cwd, ["rev-parse", `${ref}^{commit}`])).trim();
  const last = moved.get(point);
  if (last?.head === head && last.main === main) return last.tree;
  // From the top, where git names a clash by its path in the tree.
  const tree = await moveOverMain(await repoRoot(cwd), { ...point, head: point.head }, head, main);
  moved.set(point, { head, main, tree });
  return tree;
}

async function moveOverMain(cwd: string, point: Point & { head: string }, head: string, main: string): Promise<string> {
  const had = await answer(cwd, ["merge-base", point.head, main]);
  const has = await answer(cwd, ["merge-base", head, main]);
  if (!had.ok || !has.ok) return point.tree;
  const to = has.out.trim();
  let from = had.out.trim();
  let { tree } = point;
  const owned = await ownOnMain(cwd, from, to, point.at);
  if (!owned) return tree;
  for (const [i, own] of owned.entries()) {
    // A merge commit's first parent can lack the point's own commits, so the first step starts where main parted.
    if (i === 0) from = (await git(cwd, ["merge-base", point.head, `${own}^`])).trim();
    tree = await moveOver(cwd, tree, from, `${own}^`);
    from = own;
  }
  return moveOver(cwd, tree, from, to);
}

/** `tree` with what changed from commit `from` to commit `to`; a file where the two clash stays as `tree` has it. */
async function moveOver(cwd: string, tree: string, from: string, to: string): Promise<string> {
  const target = (await git(cwd, ["rev-parse", `${to}^{tree}`])).trim();
  if (target === (await git(cwd, ["rev-parse", `${from}^{tree}`])).trim()) return tree;
  // Both on `from`, so the merge starts there also when `to` is the older one, as after switching to an old branch.
  const merged = await mergeTree(cwd, await onBase(cwd, tree, from), await onBase(cwd, target, from));
  if (merged.conflicts.length === 0) return merged.tree;
  // A file main renamed clashes under its new name, and `tree` has it under the old one.
  const renames = await git(cwd, ["diff", "--find-renames", "--diff-filter=R", "--name-status", "-z", from, target]);
  const names = renames.split("\0");
  const clashed = new Set(merged.conflicts);
  for (let i = 0; i + 2 < names.length; i += 3) if (clashed.has(names[i + 2] ?? "")) clashed.add(names[i + 1] ?? "");
  return withFilesOf(cwd, merged.tree, tree, clashed);
}

/** `tree` with each of `paths` as `source` has it, or gone where it has none. */
async function withFilesOf(cwd: string, tree: string, source: string, paths: Set<string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "moonvane-tree-"));
  try {
    const env = { GIT_INDEX_FILE: join(dir, "index") };
    await git(cwd, ["read-tree", tree], env);
    const gone = [...paths].map((path) => `0 ${"0".repeat(tree.length)}\t${path}\0`).join("");
    // Read whole and picked here: thousands of paths don't fit on a command line.
    const files = (await git(cwd, ["ls-tree", "-r", "-z", "--full-tree", source])).split("\0");
    const kept = files.filter((f) => paths.has(f.slice(f.indexOf("\t") + 1))).map((f) => `${f}\0`);
    await git(cwd, ["update-index", "-z", "--index-info"], env, gone + kept.join(""));
    return (await git(cwd, ["write-tree"], env)).trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// How HEAD's reflog words a commit made in the folder, not one that came in: a commit, a merge that made one, and a
// step of a rebase. A cherry-pick can also only move HEAD to a commit that is there already.
const MADE_HERE =
  /^(?!cherry-pick: fast-forward)(commit|cherry-pick|revert|am)\b|^[^:]*\((pick|reword|edit|squash|fixup|continue)\)|Merge made by the /;

/** The commits made in this folder since `at`, without what came in. Undefined when HEAD has no reflog, which leaves no telling. */
export async function madeIn(cwd: string, at = 0): Promise<Set<string> | undefined> {
  const log = await git(cwd, ["reflog", "--no-show-signature", "--format=%H %gd %gs", "--date=unix", "HEAD"]);
  if (!log) return undefined;
  const made = new Set<string>();
  for (const line of log.split("\n")) {
    const [, commit, when, how] = /^(\w+) \S*@\{(\d+)\} (.*)$/.exec(line) ?? [];
    if (commit && how && Number(when) >= at && MADE_HERE.test(how)) made.add(commit);
  }
  return made;
}

type Landed = { files: Set<string>; merge: boolean };

/** The commits from `from` to `to` on the main line that hold work committed in this folder since `at`, oldest first. Undefined when HEAD has no reflog, which leaves no telling. */
async function ownOnMain(cwd: string, from: string, to: string, at: number): Promise<string[] | undefined> {
  const landed = await landedOnMain(cwd, from, to);
  if (landed.size === 0) return [];
  const made = await madeIn(cwd, at);
  if (!made) return undefined;
  const own = new Set<string>();
  for (const commit of made) for (const l of await holding(cwd, commit, landed, to)) own.add(l);
  return [...landed.keys()].filter((commit) => own.has(commit));
}

/** Which of `landed` brought in `commit`, made in this folder: itself, or the merge, squash or rebase of its branch. */
async function holding(cwd: string, commit: string, landed: Map<string, Landed>, to: string): Promise<string[]> {
  const itself = landed.get(commit);
  // A merge made here has the session's line as its first parent, so what it changed there is main's.
  if (itself) return itself.merge ? [] : [commit];
  const parted = await answer(cwd, ["merge-base", commit, to]);
  if (!parted.ok) return [];
  const base = parted.out.trim();
  if (base === commit) {
    // It reached main in a merge: the first commit on the main line that came after it.
    const after = new Set((await git(cwd, ["rev-list", "--ancestry-path", `${commit}..${to}`])).split("\n"));
    return [...landed.keys()].filter((l) => after.has(l)).slice(0, 1);
  }
  const changed = await git(cwd, ["diff", "--name-only", "--no-renames", base, commit]);
  const files = new Set(changed.split("\n").filter(Boolean));
  const own: string[] = [];
  for (const [l, { files: theirs }] of landed) {
    if (within(files, theirs) && (await broughtIn(cwd, commit, l))) own.push(l);
  }
  return own;
}

// Merging is the slow part, so only where the branch's files hold the landed commit's (the last of several pull
// requests) or the other way around (a pull request others committed to as well).
const within = (a: Set<string>, b: Set<string>): boolean =>
  a.size > 0 && b.size > 0 && ([...a].every((f) => b.has(f)) || [...b].every((f) => a.has(f)));

/** Whether main held `commit`'s work from `landed` on: merging it there changes nothing, and one commit earlier it did. */
async function broughtIn(cwd: string, commit: string, landed: string): Promise<boolean> {
  // A branch that already holds the commit got it from main.
  if ((await answer(cwd, ["merge-base", "--is-ancestor", landed, commit])).ok) return false;
  return (await holds(cwd, landed, commit)) && !(await holds(cwd, `${landed}^`, commit));
}

async function holds(cwd: string, main: string, commit: string): Promise<boolean> {
  const merged = await mergeTree(cwd, main, commit);
  return merged.conflicts.length === 0 && merged.tree === (await git(cwd, ["rev-parse", `${main}^{tree}`])).trim();
}

/** The main line's commits from `from` to `to`, oldest first, each with the files it changed there. */
async function landedOnMain(cwd: string, from: string, to: string): Promise<Map<string, Landed>> {
  // The flags settle what the user's own log settings would change in the output.
  const format = ["--no-show-signature", "--diff-merges=first-parent", "--format=%x01%H %P", "--name-only"];
  const range = ["--no-renames", "--reverse", "--first-parent", `${from}..${to}`, "--"];
  const commits = (await git(cwd, ["log", ...format, ...range])).split("\x01").slice(1);
  return new Map(
    commits.map((entry) => {
      const [ids = "", ...files] = entry.split("\n").filter(Boolean);
      const [commit = "", ...parents] = ids.split(" ");
      return [commit, { files: new Set(files), merge: parents.length > 1 }];
    }),
  );
}

/**
 * The branch the work in `cwd` lands on, as last fetched: the one `origin/HEAD` names, else origin's `main` or
 * `master`, else a local one. Its name without the remote, and its commit. Null when the repository has none.
 */
export async function landingBranch(cwd: string): Promise<{ branch: string; commit: string } | null> {
  const ref = await mainLine(cwd);
  if (!ref) return null;
  const commit = (await git(cwd, ["rev-parse", `${ref}^{commit}`])).trim();
  const name = (await git(cwd, ["rev-parse", "--abbrev-ref", ref])).trim();
  return { branch: name.replace(/^origin\//, ""), commit };
}

/** The same, or null when `HEAD` already holds its commit or names none itself, which leaves nothing to merge. */
export async function landsOn(cwd: string): Promise<{ branch: string; commit: string } | null> {
  if (!(await headOf(cwd))) return null;
  const target = await landingBranch(cwd);
  if (!target || (await answer(cwd, ["merge-base", "--is-ancestor", target.commit, "HEAD"])).ok) return null;
  return target;
}

/**
 * Whether origin's main line, as last fetched, holds everything `HEAD` changed since the two parted, so that merging it
 * would change nothing there. True after a squash merge too, whose commit is none of `HEAD`'s.
 */
export async function hasLanded(cwd: string): Promise<boolean> {
  const main = await firstRef(cwd, ["origin/HEAD", "origin/main", "origin/master"]);
  if (!main) return false;
  const { tree, conflicts } = await mergeTree(cwd, main, "HEAD");
  return conflicts.length === 0 && tree === (await git(cwd, ["rev-parse", `${main}^{tree}`])).trim();
}

/** The branch the work in `cwd` lands on, as a ref: origin's as last fetched, else a local one. */
function mainLine(cwd: string): Promise<string | undefined> {
  return firstRef(cwd, ["origin/HEAD", "origin/main", "origin/master", "main", "master"]);
}

/**
 * The subject of the newest commit on `commit`'s own line that changed `path` (from the top of `cwd`'s checkout)
 * since it parted from `HEAD`; null when none did. Its own line, so a pull request merged with a merge commit answers
 * with the merge, not with a commit of its branch.
 */
export async function lastSubject(cwd: string, commit: string, path: string): Promise<string | null> {
  const log = ["log", "-1", "--first-parent", "--format=%s", `HEAD..${commit}`, "--", `:(top,literal)${path}`];
  return (await git(cwd, log)).trim() || null;
}

/** The top of `cwd`'s repository, where a diff's paths start. */
export async function repoRoot(cwd: string): Promise<string> {
  return join(cwd, (await git(cwd, ["rev-parse", "--show-cdup"])).trim());
}

/** `files` with what the `.gitattributes` in `cwd`'s repository say of `linguist-generated`, where they say anything. */
export async function withGenerated<F extends { path: string }>(
  cwd: string,
  files: F[],
): Promise<(F & { generated?: boolean })[]> {
  if (files.length === 0) return files;
  // A diff's paths start at the repository's root, and check-attr reads paths from the folder it runs in.
  const root = await repoRoot(cwd);
  const paths = files.map((f) => `${f.path}\0`).join("");
  const out = (await git(root, ["check-attr", "-z", "--stdin", "linguist-generated"], undefined, paths)).split("\0");
  const said = new Map<string, boolean>();
  for (let i = 0; i + 2 < out.length; i += 3) {
    const value = out[i + 2];
    if (value === "set" || value === "true") said.set(out[i] ?? "", true);
    if (value === "unset" || value === "false") said.set(out[i] ?? "", false);
  }
  return files.map((f) => {
    const generated = said.get(f.path);
    return generated === undefined ? f : { ...f, generated };
  });
}

/** Reads a blob by its id. An id is all hex, so nothing the page sends reaches git as a path or an option. */
async function readBlob(cwd: string, blob: string, encoding: "utf8" | "base64"): Promise<string> {
  if (!/^[0-9a-f]{40,64}$/.test(blob)) throw new Error(`Not a git blob id: ${blob}`);
  return git(cwd, ["cat-file", "blob", blob], undefined, undefined, encoding);
}

/** A file's bytes in base64, by the blob id a diff gave (`FileDiff.blob` or `oldBlob`): the picture a review shows. */
export function blobBase64(cwd: string, blob: string): Promise<string> {
  return readBlob(cwd, blob, "base64");
}

/**
 * A file's lines as git holds them, by the blob id a diff gave (`FileDiff.blob`): the Review tab's "show more lines"
 * reads the unchanged lines between hunks from it.
 */
export async function blobLines(cwd: string, blob: string): Promise<string[]> {
  const text = await readBlob(cwd, blob, "utf8");
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/**
 * Takes one hunk of a diff back out of the folder: Claude's change in it goes, the rest of the file stays; the hunk of
 * a deleted file brings it back, and that of a new one removes it, where nothing else has been written there. Works on
 * the files only, so what the user has staged is untouched. git checks the hunk's lines against the file first, so a
 * hunk the file has moved on from fails instead of landing in the wrong place.
 */
export async function revertHunk(cwd: string, path: string, hunk: Hunk): Promise<void> {
  if (isAbsolute(path) || path.split("/").includes("..")) throw new Error(`Not a path in the repository: ${path}`);
  // Diff paths are from the repository's top, and the session's folder can be below it.
  const top = (await git(cwd, ["rev-parse", "--show-toplevel"])).trim();
  const patch = join(await mkdtemp(join(tmpdir(), "moonvane-revert-")), "hunk.patch");
  try {
    await writeFile(patch, hunkPatch(path, hunk));
    await git(top, ["apply", "--reverse", "--whitespace=nowarn", patch]).catch((err: unknown) => {
      throw new Error(`That change no longer matches ${path}, so it wasn't reverted: ${(err as Error).message}`);
    });
  } finally {
    await rm(dirname(patch), { recursive: true, force: true });
  }
}

function hunkPatch(path: string, h: Hunk): string {
  const body = h.lines.flatMap((l) => {
    const line = `${{ context: " ", add: "+", del: "-" }[l.kind]}${l.text}`;
    return l.noNewline ? [line, "\\ No newline at end of file"] : [line];
  });
  const [was, is] = [quote(`a/${path}`), quote(`b/${path}`)];
  const meta = h.whole
    ? [`diff --git ${was} ${is}`, `${h.whole.change === "added" ? "new" : "deleted"} file mode ${h.whole.mode}`]
    : [];
  return [
    ...meta,
    `--- ${h.whole?.change === "added" ? "/dev/null" : was}`,
    `+++ ${h.whole?.change === "deleted" ? "/dev/null" : is}`,
    `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`,
    ...body,
    "",
  ].join("\n");
}

// git's C-style quoting, the reverse of `unquote`: every byte outside printable ASCII as an octal escape.
function quote(path: string): string {
  let out = "";
  for (const byte of Buffer.from(path)) {
    if (byte === 0x22 || byte === 0x5c) out += `\\${String.fromCharCode(byte)}`;
    else if (byte < 0x20 || byte > 0x7e) out += `\\${byte.toString(8).padStart(3, "0")}`;
    else out += String.fromCharCode(byte);
  }
  return `"${out}"`;
}

/** A hunk the page sent, checked where it enters main. */
export function hunkOf(value: unknown): Hunk {
  const h = value as Partial<Record<keyof Hunk, unknown>> | null;
  const counts = [h?.oldStart, h?.oldLines, h?.newStart, h?.newLines];
  if (!counts.every((n) => Number.isSafeInteger(n) && (n as number) >= 0) || !Array.isArray(h?.lines))
    throw new Error("MoonVane got a hunk it can't read.");
  const [oldStart, oldLines, newStart, newLines] = counts as number[];
  return {
    oldStart: oldStart ?? 0,
    oldLines: oldLines ?? 0,
    newStart: newStart ?? 0,
    newLines: newLines ?? 0,
    section: "",
    lines: h.lines.map(lineOf),
    ...(h.whole !== undefined && { whole: wholeOf(h.whole) }),
  };
}

function wholeOf(value: unknown): NonNullable<Hunk["whole"]> {
  const w = value as Partial<Record<"change" | "mode", unknown>> | null;
  if ((w?.change !== "added" && w?.change !== "deleted") || typeof w.mode !== "string" || !/^1[0-7]{5}$/.test(w.mode))
    throw new Error("MoonVane got a hunk it can't read.");
  return { change: w.change, mode: w.mode };
}

function lineOf(value: unknown): DiffLine {
  const l = value as Partial<Record<keyof DiffLine, unknown>> | null;
  const kind = (["context", "add", "del"] as const).find((k) => k === l?.kind);
  if (!kind || typeof l?.text !== "string" || l.text.includes("\n"))
    throw new Error("MoonVane got a hunk it can't read.");
  return l.noNewline === true ? { kind, text: l.text, noNewline: true } : { kind, text: l.text };
}

/**
 * Where the current branch left the repository's main line: the merge base of `HEAD` with the branch `origin/HEAD`
 * names, else a local `main` or `master`. For the Branch vs main scope.
 */
export async function branchBase(cwd: string): Promise<string> {
  const main = await firstRef(cwd, ["origin/HEAD", "main", "master"]);
  if (!main) throw new Error(`No main branch in ${cwd}: neither origin/HEAD, main nor master exists`);
  return (await git(cwd, ["merge-base", "HEAD", main])).trim();
}

async function firstRef(cwd: string, refs: string[]): Promise<string | undefined> {
  for (const ref of refs) {
    // rev-parse fails for a ref that isn't there, which is the answer here, not an error.
    const found = await git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then(
      () => true,
      () => false,
    );
    if (found) return ref;
  }
  return undefined;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

// Every line inside a hunk starts with " ", "+", "-" or "\\", so a line starting "diff --git " or "@@" is always a
// header, whatever the file's own text looks like.
function parseDiff(text: string): FileDiff[] {
  const sections: string[][] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) sections.push([line]);
    else sections.at(-1)?.push(line);
  }
  return sections.map(parseFile);
}

const MODE = /^(?:new|deleted) file mode (\d+)$/;

function parseFile([header = "", ...rest]: string[]): FileDiff {
  const file: FileDiff = {
    path: headerPath(header.slice("diff --git ".length)),
    status: "modified",
    binary: false,
    added: 0,
    removed: 0,
    blob: null,
    hunks: [],
  };
  let hunk: Hunk | undefined;
  const next = { old: 0, new: 0 };
  for (const line of rest) {
    const match = HUNK.exec(line);
    if (match) {
      hunk = startHunk(match);
      const mode = rest.find((l) => MODE.test(l))?.match(MODE)?.[1];
      if (mode && (file.status === "added" || file.status === "deleted")) hunk.whole = { change: file.status, mode };
      file.hunks.push(hunk);
      next.old = hunk.oldStart;
      next.new = hunk.newStart;
    } else if (hunk) addLine(file, hunk, line, next);
    else readMeta(file, line);
  }
  const before = rest
    .find((l) => l.startsWith("index "))
    ?.slice("index ".length)
    .split("..")[0];
  return file.binary && before && file.status !== "added" ? { ...file, oldBlob: before } : file;
}

function addLine(file: FileDiff, hunk: Hunk, line: string, next: { old: number; new: number }): void {
  const text = line.slice(1);
  if (line.startsWith("\\")) {
    const last = hunk.lines.at(-1);
    if (last) last.noNewline = true;
  } else if (line.startsWith("+")) {
    hunk.lines.push({ kind: "add", text, new: next.new++ });
    file.added++;
  } else if (line.startsWith("-")) {
    hunk.lines.push({ kind: "del", text, old: next.old++ });
    file.removed++;
  } else if (line.startsWith(" ")) hunk.lines.push({ kind: "context", text, old: next.old++, new: next.new++ });
}

function startHunk([, oldStart, oldLines, newStart, newLines, section]: RegExpExecArray): Hunk {
  return {
    oldStart: Number(oldStart),
    oldLines: oldLines === undefined ? 1 : Number(oldLines),
    newStart: Number(newStart),
    newLines: newLines === undefined ? 1 : Number(newLines),
    section: section ?? "",
    lines: [],
  };
}

function readMeta(file: FileDiff, line: string): void {
  if (line.startsWith("new file mode")) file.status = "added";
  else if (line.startsWith("deleted file mode")) file.status = "deleted";
  else if (line.startsWith("rename from ")) {
    file.status = "renamed";
    file.oldPath = unquote(line.slice("rename from ".length));
  } else if (line.startsWith("rename to ")) file.path = unquote(line.slice("rename to ".length));
  else if (line.startsWith("Binary files ")) file.binary = true;
  else if (line.startsWith("index ")) file.blob = line.slice(line.indexOf("..") + 2).split(" ")[0] ?? null;
}

// `a/<path> b/<path>`, quoted when the path has quotes or control characters. Only renames have two different
// paths, and their `rename from` and `rename to` lines win, so taking the new side is enough here.
function headerPath(rest: string): string {
  if (rest.endsWith('"')) return unquote(rest.slice(rest.lastIndexOf(' "') + 1)).slice(2);
  if (rest.startsWith('"')) return rest.slice(rest.indexOf('" ') + 2).slice(2);
  return rest.slice((rest.length + 1) / 2 + 2);
}

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };

// git's C-style quoting; octal escapes are UTF-8 bytes, so the text is rebuilt as bytes.
function unquote(path: string): string {
  if (!path.startsWith('"')) return path;
  const bytes: number[] = [];
  const chars = Array.from(path.slice(1, -1));
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i] ?? "";
    if (ch !== "\\") {
      bytes.push(...Buffer.from(ch));
      continue;
    }
    const next = chars[++i] ?? "";
    if (/[0-7]/.test(next)) {
      bytes.push(Number.parseInt(chars.slice(i, i + 3).join(""), 8));
      i += 2;
    } else bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
  }
  return Buffer.from(bytes).toString("utf8");
}
