import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Builds, ExplainedBuild } from "@moonvane/azure-devops/protocol";
import { afterEach, expect, it } from "vitest";
import { branchOfSession, buildsWithSessions } from "../../../src/main/devops/build-items.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repoOn(branch: string): string {
  const cwd = mkdtempSync(join(tmpdir(), "build-items-"));
  made.push(cwd);
  execFileSync("git", ["init", "-q", "-b", branch, cwd]);
  execFileSync("git", ["-C", cwd, "remote", "add", "origin", "https://dev.azure.com/shop/Payments/_git/api"]);
  return cwd;
}

const build = (items: number[], branch = "fix/rounding"): ExplainedBuild => ({
  organization: "shop",
  project: "Payments",
  repository: "api",
  repositoryId: "r1",
  id: 501,
  pipeline: "CI",
  branch,
  pull: 88,
  commit: "abc123",
  finished: "2026-12-26T09:00:00Z",
  url: "https://dev.azure.com/shop/Payments/_build/results?buildId=501",
  items,
  step: null,
  cause: null,
});

const synced = (items: ExplainedBuild[]): Builds => ({
  state: "synced",
  at: "2026-12-26T09:05:00Z",
  items,
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
});

it("attaches a failed build on a session's own branch to its item, with and without a link to its parent", async () => {
  const cwd = repoOn("fix/rounding");
  const task = {
    id: "s1",
    cwd,
    item: { organization: "shop", project: "Payments", id: 9106, title: "Fix rounding" },
  } as unknown as SessionInfo;

  // Unlinked pull request: build.items was empty, now includes the task.
  const unlinked = await buildsWithSessions(synced([build([])]), [task]);
  expect(unlinked.state === "synced" && unlinked.items[0]?.items).toEqual([9106]);

  // Pull request linked only to the parent story #9012: build.items now includes both the task and the parent.
  const parentLinked = await buildsWithSessions(synced([build([9012])]), [task]);
  expect(parentLinked.state === "synced" && parentLinked.items[0]?.items).toEqual([9106, 9012]);

  // Build on another branch stays untouched.
  const otherBranch = await buildsWithSessions(synced([build([], "feat/unrelated")]), [task]);
  expect(otherBranch.state === "synced" && otherBranch.items[0]?.items).toEqual([]);
});

it("finds the session's branch from its transcript when the shared folder is checked out on another branch", async () => {
  const cwd = repoOn("feat/other");
  const projects = mkdtempSync(join(tmpdir(), "build-items-projects-"));
  made.push(projects);
  const slug = join(projects, "proj");
  mkdirSync(slug);
  const claudeId = "11111111-1111-4111-8111-111111111111";
  writeFileSync(
    join(slug, `${claudeId}.jsonl`),
    `${JSON.stringify({ type: "assistant", gitBranch: "fix/rounding" })}\n`,
  );
  const task = {
    id: "s1",
    cwd,
    item: { organization: "shop", project: "Payments", id: 9106, title: "Fix rounding" },
    // The folder is shared, and another session switched it since.
    branch: { name: "main", pushed: false },
  } as unknown as SessionInfo;
  const result = await buildsWithSessions(synced([build([])]), [task], (s) =>
    branchOfSession(s, s.id === "s1" ? claudeId : null, projects),
  );
  expect(result.state === "synced" && result.items[0]?.items).toEqual([9106]);
});
