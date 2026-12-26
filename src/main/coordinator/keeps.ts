// What keeps a worktree when its session is archived: work that would go with the folder, and programs that run in it
// (decision 0091). It only reads. No Electron import, so tests use real folders and processes.

import { execFile } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { git } from "@moonvane/core/diff";
import { branchIn, workLeftIn } from "../sessions/work-left.js";

/** How long an ended session's own programs get to exit. */
const EXIT_MS = 3_000;
const LOOK_MS = 200;
/** Room for every process of a busy computer. */
const MAX_OUTPUT = 16 * 1024 * 1024;

/**
 * What tools make again by themselves, by name, of the files and folders git ignores. Anything else could be the only
 * copy of something: a `.env` filled in by hand, a data folder, or the handoffs MoonVane writes to `docs/handoffs`.
 */
export const MADE_AGAIN = new RegExp(
  `(?:^|/)(?:${[
    "node_modules|bower_components|\\.venv|venv|__pycache__",
    "dist|build|out|target|bin|obj|\\.next|\\.nuxt|\\.svelte-kit|\\.gradle",
    "coverage|\\.nyc_output|test-results|playwright-report",
    "\\.[a-z]*_?cache|\\.turbo|\\.vite|\\.DS_Store|[^/]+\\.(?:log|tsbuildinfo|pyc)",
  ].join("|")})/?$`,
);

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** Whether `path` is `dir` or in it. Both as on disk. */
export const isIn = (dir: string, path: string): boolean => path === dir || path.startsWith(dir + sep);

/** The branch in the worktree `dir`, made from `checkout`, or, in words, what would be lost or left without it. */
export async function keptBy(dir: string, checkout: string): Promise<{ branch: string } | { stays: string }> {
  const branch = await branchIn(dir);
  // The branch is what keeps the commits, and what brings the folder back.
  if (!branch) return { stays: "it is on no branch, so its commits could be lost" };
  // Its branch is off HEAD meanwhile, so the commits made so far are on none.
  if (branch.rebasing) return { stays: `a rebase of ${branch.name} is under way in it` };
  const left = await workLeftIn(dir);
  const work = [
    left.files > 0 && `${counted(left.files, "file")} not committed`,
    left.commits > 0 && `${counted(left.commits, "commit")} not pushed`,
  ].filter(Boolean);
  if (work.length > 0) return { stays: work.join(", ") };
  const unwatched = await unwatchedIn(dir);
  if (unwatched) return { stays: `git was told not to look at changes to ${unwatched}` };
  const [first, ...others] = await onlyHere(dir, checkout);
  if (first === undefined) return { branch: branch.name };
  const more = others.length > 0 ? ` and ${others.length} more` : "";
  return { stays: `git ignores ${first}${more}, which would be lost` };
}

/**
 * A file in `dir` marked with `git update-index --skip-worktree` or `--assume-unchanged`; its changes are in no status,
 * so `worktree remove` would delete them too. A sparse checkout marks the files it leaves out the same way.
 */
async function unwatchedIn(dir: string): Promise<string | undefined> {
  const listed = (await git(dir, ["ls-files", "-v", "-z"])).split("\0");
  return listed
    .filter((entry) => /^[a-zS] /.test(entry))
    .map((entry) => entry.slice(2))
    .find((path) => existsSync(join(dir, path)));
}

/**
 * What git ignores in `dir` that no tool makes again and that `checkout` doesn't have just so: files,
 * and folders that are ignored as a whole, whose name ends in a slash.
 */
async function onlyHere(dir: string, checkout: string): Promise<string[]> {
  return (await ignoredIn(dir)).filter((path) => {
    if (MADE_AGAIN.test(path)) return false;
    if (path.endsWith("/")) return holdsFiles(join(dir, path));
    // A link holds nothing itself.
    return lstatSync(join(dir, path)).isFile() && !sameFile(join(dir, path), join(checkout, path));
  });
}

/** What git ignores in the checkout `dir`, by path in it: files, and folders with a slash at the end. */
export async function ignoredIn(dir: string): Promise<string[]> {
  const listed = await git(
    dir,
    ["status", "--porcelain", "-z", "--ignored=matching", "--untracked-files=all", "--no-renames"],
    { GIT_OPTIONAL_LOCKS: "0" },
  );
  return listed
    .split("\0")
    .filter((entry) => entry.startsWith("!! "))
    .map((entry) => entry.slice(3));
}

/**
 * What git ignores in the checkout `dir` that you would miss in a new worktree of it, which gets the files `included`:
 * what no tool makes again, and `node_modules`, which takes an install. Not what a build or a test run leaves.
 */
export async function missedWithout(dir: string, included: readonly string[]): Promise<string[]> {
  const comes = new Set(included);
  const ignored = (await ignoredIn(dir)).filter((path) =>
    path.endsWith("/") && included.some((file) => file.startsWith(path))
      ? !comesWhole(dir, path, comes)
      : !comes.has(path),
  );
  const installed = ignored.some((path) => /(?:^|\/)node_modules\/?$/.test(path));
  return [
    ...ignored.filter((path) => !MADE_AGAIN.test(path)).map((path) => path.replace(/\/$/, "")),
    ...(installed ? ["node_modules"] : []),
  ];
}

/** Whether all that is in the folder `path` of `dir` is in `comes`. */
const comesWhole = (dir: string, path: string, comes: ReadonlySet<string>): boolean =>
  readdirSync(join(dir, path), { withFileTypes: true }).every((entry) =>
    entry.isDirectory() ? comesWhole(dir, `${path}${entry.name}/`, comes) : comes.has(path + entry.name),
  );

const holdsFiles = (folder: string): boolean =>
  readdirSync(folder, { withFileTypes: true }).some(
    (entry) => !entry.isDirectory() || holdsFiles(join(folder, entry.name)),
  );

function sameFile(a: string, b: string): boolean {
  const other = statSync(b, { throwIfNoEntry: false });
  return !!other?.isFile() && other.size === statSync(a).size && readFileSync(a).equals(readFileSync(b));
}

/** The programs that still run in `dir` once those that were ending have had time to, such as `node (4123)`. */
export async function runningIn(dir: string): Promise<string[]> {
  for (const until = Date.now() + EXIT_MS; ; ) {
    const running = (await processes()).filter(({ cwd }) => isIn(dir, cwd));
    if (running.length === 0 || Date.now() >= until) return running.map(({ name, pid }) => `${name} (${pid})`);
    await new Promise((done) => setTimeout(done, LOOK_MS));
  }
}

/** The same, asked once: what runs there now. */
export const runsIn = async (dir: string): Promise<string[]> =>
  (await processes()).filter(({ cwd }) => isIn(dir, cwd)).map(({ name, pid }) => `${name} (${pid})`);

type Process = { pid: number; name: string; cwd: string };

/** This user's processes and the folder each is in. Linux has them as files; a Mac comes with `lsof`. */
async function processes(): Promise<Process[]> {
  if (process.platform !== "linux") return inLsof(await lsof());
  return readdirSync("/proc").flatMap((pid) => {
    if (!/^\d+$/.test(pid)) return [];
    try {
      const name = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
      return [{ pid: Number(pid), name, cwd: readlinkSync(`/proc/${pid}/cwd`) }];
    } catch (err) {
      // One that has ended meanwhile, or that is another user's.
      if (["ENOENT", "ESRCH", "EACCES", "EPERM"].includes((err as NodeJS.ErrnoException).code ?? "")) return [];
      throw err;
    }
  });
}

function lsof(): Promise<string> {
  return new Promise((done, fail) => {
    // In the C locale, which a Mac app started from the Finder has, it writes the letters of `café` as codes.
    const env = { ...process.env, LC_ALL: "en_US.UTF-8" };
    const opts = { encoding: "utf8", maxBuffer: MAX_OUTPUT, timeout: 10_000, env } as const;
    execFile("lsof", ["-w", "-d", "cwd", "-F", "pcn"], opts, (err, out) => {
      // It exits with 1 when there is one process it may not read.
      if (err && err.code !== 1) fail(new Error(`lsof couldn't list what runs there: ${err.message}`));
      else done(out);
    });
  });
}

/** `lsof -F pcn` prints a line per field: `p` and `c` start a process, `n` is its folder. */
function inLsof(out: string): Process[] {
  const found: Process[] = [];
  let pid = 0;
  let name = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("c")) name = line.slice(1);
    else if (line.startsWith("n")) found.push({ pid, name, cwd: line.slice(1) });
  }
  return found;
}
