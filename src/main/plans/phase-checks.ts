// MoonVane's own checks when a phase of a plan ends (plan M4, HO2c) or a session is marked done (plan AW1): read from
// the session's transcript, its git folder and its pull request, not taken from Claude. No Electron import, so tests
// run them on real folders.

import { execFile } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import type { OpenPull, TestRun } from "@moonvane/core";
import { type Checked, isTestCommand, testCounts } from "../../shared/test-runs.js";

/**
 * A phase that ended, with MoonVane's checks: the plan file (its name) ticks it, the last test run, how many paths are uncommitted,
 * the pull request (null when nothing could tell), and the tokens the session's context holds. `plan` names the plan
 * when every other phase of it is done too, so the plan is; null while one is left.
 */
export type PhaseDone = {
  phase: number;
  name: string;
  plan: string | null;
  file: string;
  ticked: boolean;
  tests: TestRun | null;
  uncommitted: number;
  pull: OpenPull | "none" | null;
  tokens: number | null;
  /** False when the plan was started with Leave uncommitted, hiding the uncommitted-paths warning (PL9). */
  commitEachPhase?: boolean;
};

type Block = {
  type?: unknown;
  id?: unknown;
  name?: unknown;
  input?: unknown;
  tool_use_id?: unknown;
  content?: unknown;
  is_error?: unknown;
};
type Line = { timestamp?: unknown; isSidechain?: unknown; message?: { content?: unknown } };

/** A tool result's text, whether Claude Code wrote it as a string or as text blocks. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("\n");
}

/** The session's own content blocks, each with when it was written; a subagent's runs are its own, not the phase's. */
function* blocksOf(transcript: string): Generator<{ block: Block; at: number }> {
  for (const raw of transcript.split("\n")) {
    let line: Line;
    try {
      line = JSON.parse(raw) as Line;
    } catch {
      // A blank line, or the one Claude Code is writing right now.
      continue;
    }
    if (line.isSidechain === true || !Array.isArray(line.message?.content)) continue;
    const at = typeof line.timestamp === "string" ? Date.parse(line.timestamp) : Number.NaN;
    for (const block of line.message.content as Block[]) yield { block, at };
  }
}

/** The command of a Bash call that runs tests; null for any other block. */
function testCommand(block: Block): string | null {
  const command = (block.input as { command?: unknown } | undefined)?.command;
  if (block.type !== "tool_use" || block.name !== "Bash" || typeof command !== "string") return null;
  return isTestCommand(command) ? command : null;
}

/** The last test run in a transcript (the file's text): a Bash call whose command runs tests, and its result. */
export function lastTestRun(transcript: string): TestRun | null {
  const commands = new Map<unknown, string>();
  let last: TestRun | null = null;
  for (const { block, at } of blocksOf(transcript)) {
    const command = testCommand(block);
    if (command !== null) commands.set(block.id, command);
    const ran = block.type === "tool_result" ? commands.get(block.tool_use_id) : undefined;
    if (ran === undefined) continue;
    const end = endOf(block);
    last = { command: ran, result: ranOf(end).tests, count: end.failed ? null : end.count, at };
  }
  return last;
}

/** The tools Claude changes a file with, as the chat counts them. */
const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

/**
 * A call that changes a file in `cwd`. A file outside it, such as a scratch note or a pull request's description, isn't
 * the work the tests check; a call that names no file counts, so a test run is never claimed for it.
 */
function isEdit(block: Block, cwd: string): boolean {
  if (block.type !== "tool_use" || typeof block.name !== "string" || !EDITS.has(block.name)) return false;
  const input = block.input as { file_path?: unknown; notebook_path?: unknown } | undefined;
  const file = input?.file_path ?? input?.notebook_path;
  if (typeof file !== "string") return true;
  const inside = relative(cwd, resolve(cwd, file));
  return !inside.startsWith("..") && !isAbsolute(inside);
}

/** How a test run ended, from its result; `count` is null where its output doesn't say for sure. */
function endOf(result: Block): { failed: boolean; count: number | null } {
  const counts = testCounts(textOf(result.content));
  // A run piped through `tail` exits 0 whatever the tests did, so its own count of failures says it too.
  return { failed: result.is_error === true || (counts?.failed ?? 0) > 0, count: counts?.passed ?? null };
}

/** What MoonVane says of a test run: a done row, the Phase done card and a handoff all go by this. */
function ranOf({ failed, count }: { failed: boolean; count: number | null }): Exclude<Checked, { tests: "none" }> {
  if (failed) return { tests: "failed" };
  // Exit 0 alone isn't a pass: a pipe hides the runner's own exit code.
  return count === null ? { tests: "ran" } : { tests: "passed", count };
}

/**
 * How the work in a transcript was checked, for a done session's row (plan AW1): whether a test run started after the
 * last edit in `cwd` that went through, and how it ended. Null when the session edited nothing there, so there is
 * nothing to check.
 */
export function checkedOf(transcript: string, cwd: string): Checked | null {
  const edits = new Map<unknown, number>();
  const started = new Map<unknown, number>();
  let step = 0;
  let edited = 0;
  // No run yet counts as one from before every edit.
  let last = { started: 0, failed: false, count: null as number | null };
  for (const { block } of blocksOf(transcript)) {
    step += 1;
    if (isEdit(block, cwd)) edits.set(block.id, step);
    if (testCommand(block) !== null) started.set(block.id, step);
    if (block.type !== "tool_result") continue;
    // Both count from their call: Claude Code runs the calls of one message in order, and gives their results after.
    const edit = edits.get(block.tool_use_id);
    if (edit !== undefined && block.is_error !== true) edited = Math.max(edited, edit);
    const run = started.get(block.tool_use_id);
    if (run !== undefined) last = { started: run, ...endOf(block) };
  }
  if (edited === 0) return null;
  return last.started < edited ? { tests: "none" } : ranOf(last);
}

function run(cwd: string, file: string, args: string[]): Promise<{ out: string; err: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, encoding: "utf8" }, (err, out, stderr) => {
      // A program that isn't installed can't say anything; any other failure is its answer.
      if (err && (err as NodeJS.ErrnoException).code === "ENOENT") reject(err);
      else resolve({ out, err: stderr, code: err ? (typeof err.code === "number" ? err.code : 1) : 0 });
    });
  });
}

/** The address `cwd`'s repository is fetched from; empty when it has none. */
export async function originOf(cwd: string): Promise<string> {
  return (await run(cwd, "git", ["remote", "get-url", "origin"]).catch(() => null))?.out.trim() ?? "";
}

type AzureRepo = Pick<Pull, "organization" | "project" | "repository">;

/**
 * The Azure DevOps repository at `remote`, in lower case, as its names ignore case; null when it isn't one. The four
 * addresses it gives: dev.azure.com and the older visualstudio.com, each over https and ssh. An https address leaves
 * the project out when the repository has its name.
 */
export function azureRepoOf(remote: string): AzureRepo | null {
  const address = remote.toLowerCase().replace(/\/+$/, "");
  const match =
    /^https:\/\/(?:[^/@]*@)?dev\.azure\.com\/([^/]+)\/(?:([^/]+)\/)?_git\/([^/]+)$/.exec(address) ??
    /^https:\/\/(?:[^/@]*@)?([^/.]+)\.visualstudio\.com\/(?:defaultcollection\/)?(?:([^/]+)\/)?_git\/([^/]+)$/.exec(
      address,
    ) ??
    /@(?:vs-)?ssh\.(?:dev\.azure|visualstudio)\.com(?::|:22\/)v3\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(address);
  if (!match) return null;
  const [, organization = "", project, repository = ""] = match;
  return {
    organization: decodeURIComponent(organization),
    project: decodeURIComponent(project ?? repository),
    repository: decodeURIComponent(repository),
  };
}

/** Those of `pulls` open from `branch` of `repo`: one branch can have several, each to another target. */
export function pullsFrom<P extends Pull>(repo: AzureRepo, branch: string, pulls: readonly P[]): P[] {
  return pulls.filter(
    (p) =>
      p.source === branch &&
      p.organization.toLowerCase() === repo.organization &&
      p.project.toLowerCase() === repo.project &&
      p.repository.toLowerCase() === repo.repository,
  );
}

/**
 * The pull request open from `branch`: one of the user's own in Azure DevOps (`yours`, null while signed out) for
 * this repository, else GitHub's through `gh`. Null when neither can tell (no remote it knows, signed out, `gh`
 * missing), so the card leaves the row out rather than guess; `"none"` when one can and there is none.
 */
export async function openPull(
  cwd: string,
  branch: string,
  yours: readonly Pull[] | null,
): Promise<OpenPull | "none" | null> {
  const remote = await originOf(cwd);
  const azure = azureRepoOf(remote);
  if (azure) {
    if (!yours) return null;
    const [pull] = pullsFrom(azure, branch, yours);
    return pull ? { number: pull.id, url: pull.url } : "none";
  }
  if (!remote.includes("github.com")) return null;
  const gh = await run(cwd, "gh", ["pr", "view", branch, "--json", "number,url,state"]).catch(() => null);
  if (!gh) return null;
  if (gh.code !== 0) return /no (?:open )?pull requests? found/i.test(gh.err) ? "none" : null;
  const pr = JSON.parse(gh.out) as { number: number; url: string; state: string };
  return pr.state === "OPEN" ? { number: pr.number, url: pr.url } : "none";
}
