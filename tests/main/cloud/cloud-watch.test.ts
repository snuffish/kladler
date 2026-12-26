import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { type CloudSession, FolderGone, type Seen } from "../../../src/main/cloud/cloud-sessions.js";
import {
  CLOUD_WATCH_MS,
  CloudWatch,
  GITHUB_WAIT_MS,
  NoAnswer,
  originBranches,
  readBefore,
  readDiff,
  readOrigin,
  readPushed,
  readWork,
} from "../../../src/main/cloud/cloud-watch.js";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-cloud-watch-")));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

const BRANCH = "claude/csv-export";
const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...identity, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** A commit in `cwd` made at `at`, in seconds, which changes one file. */
function commit(cwd: string, subject: string, at: number) {
  writeFileSync(join(cwd, "a.txt"), `${subject}\n`);
  git(cwd, "add", ".");
  const date = `@${at} +0000`;
  execFileSync("git", ["-C", cwd, ...identity, "commit", "-q", "-m", subject], {
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

/**
 * A repository as GitHub has it, the folder on this computer that was cloned from it, and the clone claude.ai works
 * in, which pushes.
 */
function repositories() {
  const origin = join(root, "origin.git");
  const work = join(root, "work");
  const cloud = join(root, "cloud");
  git(root, "init", "-q", "-b", "main", work);
  commit(work, "First", 100);
  git(root, "clone", "-q", "--bare", work, origin);
  git(work, "remote", "add", "origin", origin);
  git(work, "fetch", "-q", "origin");
  git(root, "clone", "-q", origin, cloud);
  const session = { folder: work, branch: BRANCH, from: "main", openedAt: 250_000, pushed: null, home: null };
  return { origin, work, cloud, session };
}

describe("originBranches", () => {
  it("has origin's default branch and those under claude/, also the ones this clone hasn't fetched", async () => {
    const { cloud, work } = repositories();
    // This clone was never told origin's default branch, as one that was made here and pushed.
    expect(await originBranches(work)).toEqual({ start: "main", claude: [] });
    git(cloud, "push", "-q", "origin", "main:claude/csv-export", "main:claude/nested/eslint-10", "main:feature/other");
    expect((await originBranches(work)).claude).toEqual(["claude/csv-export", "claude/nested/eslint-10"]);
    // Merged and deleted there, and still here: Bring home would find the old work on it.
    git(work, "branch", "claude/old-task", "main");
    expect((await originBranches(work)).claude).toContain("claude/old-task");
  });

  it("lists those the clone knows where origin can't be asked", async () => {
    const { cloud, origin, work } = repositories();
    git(cloud, "push", "-q", "origin", "main:claude/csv-export");
    git(work, "fetch", "-q", "origin");
    rmSync(origin, { recursive: true });
    expect(await originBranches(work)).toEqual({ start: null, claude: ["claude/csv-export"] });
  });
});

describe("readPushed", () => {
  it("has nothing before the first push", async () => {
    expect(await readPushed(repositories().session)).toBeNull();
  });

  it("counts the commits GitHub's start branch lacks, and gives the newest one's first line and time", async () => {
    const { cloud, work, session } = repositories();
    // The start branch moved on GitHub since this folder fetched it, and the cloud started from there.
    commit(cloud, "Someone else's work", 200);
    git(cloud, "push", "-q", "origin", "main");
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    const first = await readPushed(session);
    expect(first).toEqual({
      sha: git(cloud, "rev-parse", "HEAD"),
      subject: "Add the CSV writer",
      at: 300_000,
      // One line of a.txt replaced.
      ahead: { commits: 1, added: 1, removed: 1 },
    });
    // The folder's own branch and files are as they were.
    expect(git(work, "log", "-1", "--format=%s")).toBe("First");

    commit(cloud, "Export the report list as CSV\n\nWith tests.", 400);
    git(cloud, "push", "-q", "origin", BRANCH);
    const second = await readPushed({ ...session, pushed: first });
    expect(second).toMatchObject({ subject: "Export the report list as CSV", at: 400_000, ahead: { commits: 2 } });
    // Nothing new is the same news.
    expect(await readPushed({ ...session, pushed: second })).toBe(second);
  });

  it("can't count where the folder didn't know the start branch", async () => {
    const { cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect(await readPushed({ ...session, from: null })).toMatchObject({
      ahead: null,
      subject: "Add the CSV writer",
    });
  });

  it("has what Claude says in its newest commit, until it pushes another", async () => {
    const { cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Include archived reports?\n\nMoonVane: asks you", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    const asks = await readPushed(session);
    expect(asks).toMatchObject({
      subject: "Include archived reports?",
      said: { what: "asks", text: "Include archived reports?" },
    });
    commit(cloud, "Leave them out", 400);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect(await readPushed({ ...session, pushed: asks })).not.toHaveProperty("said");
  });

  it("has nothing of a branch that was pushed before its first commit, which holds the start branch's newest", async () => {
    const { cloud, session } = repositories();
    commit(cloud, "The list exports as CSV.\n\nMoonVane: done", 300);
    git(cloud, "push", "-q", "origin", "HEAD:main");
    git(cloud, "push", "-q", "origin", `HEAD:refs/heads/${BRANCH}`);
    expect(await readPushed(session)).toBeNull();
  });

  it("has what a branch did that was merged with a merge commit before MoonVane looked", async () => {
    const { cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    writeFileSync(join(cloud, "csv.ts"), "export const csv = 1;\n");
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "checkout", "-q", "main");
    git(cloud, "merge", "-q", "--no-ff", "-m", "Merge pull request 482", BRANCH);
    commit(cloud, "Someone else's work", 400);
    git(cloud, "push", "-q", "origin", "main", BRANCH);
    const pushed = await readPushed(session);
    expect(pushed).toMatchObject({ subject: "Add the CSV writer", ahead: { commits: 1, added: 2, removed: 1 } });
    expect((await readWork({ ...session, pushed }))?.commits).toHaveLength(1);
    expect((await readDiff({ ...session, pushed })).map((f) => f.path)).toEqual(["a.txt", "csv.ts"]);
  });

  it("fetches the branch it knows into another clone, which hasn't seen it (plan CF14)", async () => {
    const { origin, cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    const pushed = await readPushed(session);
    const other = join(root, "other");
    git(root, "clone", "-q", "--single-branch", "-b", "main", `file://${origin}`, other);
    expect(await readPushed({ ...session, folder: other, pushed })).toEqual(pushed);
    expect((await readWork({ ...session, folder: other, pushed }))?.commits).toHaveLength(1);
  });

  it("keeps what the branch had once it is gone from GitHub", async () => {
    const { cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    const pushed = await readPushed(session);
    git(cloud, "push", "-q", "origin", "--delete", BRANCH);
    expect(await readPushed({ ...session, pushed })).toBe(pushed);
  });

  it("says why when GitHub can't be read", async () => {
    const { origin, work, session } = repositories();
    rmSync(origin, { recursive: true });
    await expect(readPushed(session)).rejects.toThrow(`git ls-remote failed in ${work}: `);
  });

  it("has the session's page on claude.ai, which Claude Code signs its commits with there", async () => {
    const { cloud, session } = repositories();
    const page = "https://claude.ai/code/session_01AbCd";
    // It builds on what another session made before this one was opened.
    const other = "Claude-Session: https://claude.ai/code/session_01Other";
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, `Add the writers\n\n${other}`, 200);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect(await readPushed(session)).not.toHaveProperty("page");
    expect(await readPushed({ ...session, from: null })).not.toHaveProperty("page");
    commit(cloud, `Add the CSV writer\n\nCo-Authored-By: Claude <noreply@anthropic.com>\nClaude-Session: ${page}`, 300);
    // Yours on top, after Bring home.
    commit(cloud, "Name the file after the list", 400);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect(await readPushed(session)).toMatchObject({ subject: "Name the file after the list", page });
    // Without the start branch there is only the newest commit to go by.
    expect(await readPushed({ ...session, from: null })).not.toHaveProperty("page");
    commit(cloud, "Sort it\n\nClaude-Session: https://claude.ai.example.com/code/session_01AbCd", 500);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect(await readPushed({ ...session, from: null })).not.toHaveProperty("page");
  });

  it("tells your own push from the session's, whose newest commit says how it stands", async () => {
    const { cloud, work, session } = repositories();
    git(work, "config", "user.email", "me@example.com");
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "It exports.\n\nMoonVane: done", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    const done = await readPushed(session);
    expect(done).not.toHaveProperty("ownAt");
    git(work, "fetch", "-q", "origin");
    git(work, "checkout", "-q", BRANCH);
    writeFileSync(join(work, "a.txt"), "mine\n");
    const mine = (message: string, at: number, by = "me@example.com", authored = at) =>
      execFileSync("git", ["-C", work, "-c", "user.name=Me", "commit", "-q", "--allow-empty", "-am", message], {
        env: {
          ...{ ...process.env, GIT_COMMITTER_EMAIL: by },
          ...{ GIT_AUTHOR_DATE: `@${authored} +0000`, GIT_COMMITTER_DATE: `@${at} +0000` },
        },
      });
    mine("Name the file after the list", 400);
    git(work, "push", "-q", "origin", BRANCH);
    const said = { what: "done", text: "It exports." };
    const yours = { subject: "Name the file after the list", at: 400_000, ownAt: 300_000, said };
    expect(await readPushed({ ...session, pushed: done })).toMatchObject(yours);
    // Also where only the newest commit can be read.
    expect(await readPushed({ ...session, from: null, pushed: done })).toMatchObject(yours);
    // As does one made on GitHub's own pages, such as Update branch.
    mine("Merge main", 450, "noreply@github.com");
    git(work, "push", "-q", "origin", BRANCH);
    expect(await readPushed({ ...session, pushed: done })).toMatchObject({ at: 450_000, ownAt: 300_000, said });
    // A session on claude.ai that commits in your name signs with its page.
    mine("Sort it\n\nClaude-Session: https://claude.ai/code/session_01AbCd", 500);
    git(work, "push", "-q", "origin", BRANCH);
    const went = await readPushed({ ...session, pushed: done });
    expect(went).not.toHaveProperty("ownAt");
    expect(went).not.toHaveProperty("said");
    // Your rebase of it keeps when it was written.
    mine("Sort it again\n\nClaude-Session: https://claude.ai/code/session_01AbCd", 700, undefined, 500);
    git(work, "push", "-q", "origin", BRANCH);
    expect(await readPushed({ ...session, pushed: went })).toMatchObject({ at: 700_000, ownAt: 500_000 });
  });

  it("still follows the branch once the one it started from is renamed on GitHub", async () => {
    const { origin, cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    git(origin, "branch", "-m", "main", "trunk");
    // Counted against the start branch as the folder last had it.
    expect(await readPushed(session)).toMatchObject({
      subject: "Add the CSV writer",
      ahead: { commits: 1, added: 1, removed: 1 },
    });
  });

  it("gives up on a GitHub that doesn't answer, rather than hold every later read", async () => {
    const { work, session } = repositories();
    const sockets: Socket[] = [];
    const silent = createServer((socket) => sockets.push(socket));
    await new Promise<void>((listening) => silent.listen(0, "127.0.0.1", listening));
    onTestFinished(() => {
      for (const socket of sockets) socket.destroy();
      silent.close();
    });
    const address = silent.address();
    const port = typeof address === "object" && address ? address.port : 0;
    git(work, "remote", "set-url", "origin", `git://127.0.0.1:${port}/shop-web.git`);
    const asked = new Promise((connected) => silent.once("connection", connected));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const gaveUp = expect(readPushed(session)).rejects.toThrow("git ls-remote got no answer from origin in 30 seconds");
    await asked;
    vi.advanceTimersByTime(GITHUB_WAIT_MS);
    await gaveUp;
  });
});

describe("readWork", () => {
  it("lists the files and commits the branch has that its start branch lacks, oldest commit first", async () => {
    const { cloud, session } = repositories();
    expect(await readWork(session)).toBeNull();
    commit(cloud, "Someone else's work", 200);
    git(cloud, "push", "-q", "origin", "main");
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    writeFileSync(join(cloud, "csv export.ts"), "one\ntwo\n");
    writeFileSync(join(cloud, "logo.png"), Buffer.from([137, 80, 78, 71, 0, 1, 2]));
    commit(cloud, "Export the report list\tas CSV\n\nWith tests.", 400);
    git(cloud, "push", "-q", "origin", BRANCH);
    const pushed = await readPushed(session);
    expect(await readWork({ ...session, pushed })).toEqual({
      files: [
        // From where the two parted: the subject's three lines for the one line main had then.
        { path: "a.txt", added: 3, removed: 1 },
        { path: "csv export.ts", added: 2, removed: 0 },
        { path: "logo.png", added: 0, removed: 0 },
      ],
      commits: [
        { sha: git(cloud, "rev-parse", "--short", "HEAD~1"), subject: "Add the CSV writer" },
        { sha: git(cloud, "rev-parse", "--short", "HEAD"), subject: "Export the report list\tas CSV" },
      ],
    });
    // Without a start branch there is nothing to compare with.
    expect(await readWork({ ...session, from: null, pushed })).toBeNull();
  });
});

it("counts a renamed file the same way in the row as in its list of files", async () => {
  const { cloud, session } = repositories();
  git(cloud, "checkout", "-q", "-b", BRANCH);
  git(cloud, "mv", "a.txt", "b.txt");
  git(cloud, "commit", "-q", "-m", "Rename the list");
  git(cloud, "push", "-q", "origin", BRANCH);
  const pushed = await readPushed(session);
  expect(pushed?.ahead).toEqual({ commits: 1, added: 1, removed: 1 });
  expect((await readWork({ ...session, pushed }))?.files).toEqual([
    { path: "a.txt", added: 0, removed: 1 },
    { path: "b.txt", added: 1, removed: 0 },
  ]);
});

describe("readBefore", () => {
  it("has the commits of the first time it was brought home, without older ones that came in since", async () => {
    const { cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    const sha = git(cloud, "rev-parse", "HEAD");
    git(cloud, "checkout", "-q", "-b", "theirs", "main");
    writeFileSync(join(cloud, "theirs.ts"), "a colleague's\n");
    git(cloud, "add", ".");
    execFileSync("git", ["-C", cloud, ...identity, "commit", "-q", "-m", "A colleague's"], {
      env: { ...process.env, GIT_AUTHOR_DATE: "@200 +0000", GIT_COMMITTER_DATE: "@200 +0000" },
    });
    git(cloud, "checkout", "-q", BRANCH);
    git(cloud, "merge", "-q", "--no-ff", "-m", "Merge theirs", "theirs");
    git(cloud, "push", "-q", "origin", BRANCH);
    const pushed = await readPushed(session);
    const home = { cwd: "/worktrees/csv", at: 350, sha };
    expect((await readBefore({ ...session, pushed, home }))?.map((c) => c.subject)).toEqual(["Add the CSV writer"]);
    // Not brought home yet, by a MoonVane that didn't keep the commit, and one this clone doesn't have.
    expect(await readBefore({ ...session, pushed })).toBeNull();
    expect(await readBefore({ ...session, pushed, home: { cwd: "/worktrees/csv", at: 350 } })).toBeNull();
    expect(await readBefore({ ...session, pushed, home: { ...home, sha: "0".repeat(40) } })).toBeNull();
  });
});

describe("readDiff", () => {
  it("is the branch's changes since it left its start branch, without what the start branch got since", async () => {
    const { cloud, work, session } = repositories();
    await expect(readDiff(session)).rejects.toThrow("Nothing is pushed yet");
    git(cloud, "checkout", "-q", "-b", BRANCH);
    writeFileSync(join(cloud, "csv.ts"), "export const csv = 1;\n");
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    // Main moves on after the branch left it: that isn't the session's work.
    git(cloud, "checkout", "-q", "main");
    writeFileSync(join(cloud, "other.ts"), "someone else\n");
    commit(cloud, "Someone else's work", 350);
    git(cloud, "push", "-q", "origin", "main");
    const pushed = await readPushed(session);
    const files = await readDiff({ ...session, pushed });
    expect(files.map((f) => [f.path, f.status, f.added, f.removed])).toEqual([
      ["a.txt", "modified", 1, 1],
      ["csv.ts", "added", 1, 0],
    ]);
    // The folder's own files are as they were: nothing was checked out.
    expect(git(work, "status", "--porcelain")).toBe("");
    await expect(readDiff({ ...session, from: null, pushed })).rejects.toThrow("nothing to compare with");
  });
});

describe("readOrigin", () => {
  it("has the commits that the branch here lacks once it was brought home (plan CF12)", async () => {
    const { work, cloud, session } = repositories();
    const row = {
      ...{ ...session, id: "cloud-1", name: "CSV", task: "CSV", repository: "acme/shop-web", openedAt: 1 },
      ...{ pull: null, home: { cwd: "/worktrees/csv", at: 350_000 } },
    };
    const read = () => readOrigin(row, vi.fn(), async () => ({ pull: null }));
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    // No branch here by that name, so none that lacks anything.
    expect((await read()).lacks).toBeUndefined();
    git(work, "branch", BRANCH, `origin/${BRANCH}`);
    expect((await read()).lacks).toBeUndefined();
    commit(cloud, "Escape line breaks", 400);
    commit(cloud, "Quote the header row", 410);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect((await read()).lacks).toEqual(["Escape line breaks", "Quote the header row"]);
    expect((await readOrigin({ ...row, home: null }, vi.fn(), async () => ({ pull: null }))).lacks).toBeUndefined();
    // Got while the pull request was read.
    const got = async () => {
      git(work, "branch", "-f", BRANCH, `origin/${BRANCH}`);
      return { pull: null };
    };
    expect((await readOrigin(row, vi.fn(), got)).lacks).toBeUndefined();
    // Gone from GitHub, with a newest commit that this clone never had or has cleaned away.
    git(cloud, "push", "-q", "origin", `:${BRANCH}`);
    const pushed = { sha: "1".repeat(40), subject: "Quote the header row", at: 410_000, ahead: null };
    const lost = await readOrigin({ ...row, pushed }, vi.fn(), async () => ({ pull: null }));
    expect(lost).toEqual({ pushed, pull: { pull: null } });
  });

  it("says that the folder is gone, apart from a GitHub that can't be read (plan CF14)", async () => {
    const { work, session } = repositories();
    rmSync(work, { recursive: true });
    const readPull = vi.fn();
    const read = readOrigin({ ...session, pull: null } as CloudSession, readPull, readPull);
    await expect(read).rejects.toThrow(FolderGone);
    await expect(read).rejects.toThrow(`${work} isn't there`);
  });

  it("has no pull request before the branch is pushed", async () => {
    const { cloud, session } = repositories();
    const row = {
      ...{ ...session, id: "cloud-1", name: "CSV", task: "CSV", repository: "acme/shop-web", openedAt: 1 },
      home: null,
    };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said: null };
    const readPull = vi.fn(async () => ({ pull }));
    const onAzure = vi.fn(async () => ({ pull: { ...pull, number: 31 } }));
    expect(await readOrigin({ ...row, pull: null }, onAzure, readPull)).toEqual({ pushed: null, pull: { pull: null } });
    // Without gh there is nothing to say of it yet either.
    const missing = { unread: { kind: "missing" as const, why: "gh: command not found" } };
    expect(await readOrigin({ ...row, pull: null }, onAzure, async () => missing)).toEqual({
      ...{ pushed: null, pull: { pull: null } },
    });
    readPull.mockClear();

    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect(await readOrigin({ ...row, pull: null }, onAzure, readPull)).toMatchObject({
      pushed: { subject: "Add the CSV writer" },
      pull: { pull },
    });
    expect(readPull).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ repository: "acme/shop-web" }));

    expect(onAzure).not.toHaveBeenCalled();
    // gh knows nothing of Azure DevOps.
    const azure = { ...row, pull: null, repository: "dev.azure.com/contoso/shop/shop-web" };
    expect(await readOrigin(azure, onAzure, readPull)).toMatchObject({
      pushed: { ahead: { commits: 1 } },
      pull: { pull: { number: 31 } },
    });
    expect(readPull).toHaveBeenCalledOnce();
  });
});

it("finds the work of a branch that was merged and deleted before MoonVane looked", async () => {
  const { cloud, session } = repositories();
  git(cloud, "checkout", "-q", "-b", BRANCH);
  commit(cloud, "Add the CSV writer", 300);
  // GitHub keeps a pull request's commits.
  git(cloud, "push", "-q", "origin", `${BRANCH}:refs/pull/482/head`);
  const row = { ...session, id: "cloud-1", name: "CSV", task: "CSV", repository: "acme/shop-web", pull: null };
  const pull = {
    ...{ number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: false, said: null },
    ended: { how: "merged" as const, at: 400_000, into: "main" },
  };
  const seen = await readOrigin(
    row,
    async () => ({ pull: null }),
    async () => ({ pull }),
  );
  expect(seen).toMatchObject({ pushed: { subject: "Add the CSV writer", ahead: { commits: 1 } }, pull: { pull } });
  // It is read once: from then on it is a branch that is gone.
  expect(await readPushed({ ...session, pushed: seen.pushed })).toBe(seen.pushed);
});

describe("CloudWatch", () => {
  const session = (id: string): CloudSession => ({
    ...{ id, name: id, task: id, repository: "acme/shop-web", folder: "/work/shop-web" },
    ...{ branch: `claude/${id}`, from: "main", openedAt: 1, pushed: null, pull: null, home: null },
  });
  const ahead = { commits: 2, added: 111, removed: 9 };
  const news: Seen = {
    pushed: { sha: "3f9c2a1", subject: "Add the CSV writer", at: 300_000, ahead },
    pull: { pull: null },
  };

  function watching(rows: CloudSession[]) {
    const read = vi.fn(async (_: CloudSession): Promise<Seen> => news);
    const saw = vi.fn(async () => undefined);
    const failed = vi.fn();
    const watch = new CloudWatch({ sessions: () => rows, read, saw, failed });
    return { watch, read, saw, failed };
  }

  it("reads GitHub for each row when asked, and again every minute for as long as there is a row", async () => {
    vi.useFakeTimers();
    const rows = [session("a"), session("b")];
    const { watch, read, saw } = watching(rows);
    await watch.look();
    expect(saw.mock.calls).toEqual([
      ["a", news],
      ["b", news],
    ]);
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS - 1);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(4);
    // Asked in between, as when the window comes to the front: the minute starts over.
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS / 2);
    await watch.look();
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS - 1);
    expect(read).toHaveBeenCalledTimes(6);

    rows.length = 0;
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS * 3);
    expect(read).toHaveBeenCalledTimes(6);
  });

  it("puts a read that fails on its row, and reads the others", async () => {
    const { watch, read, saw, failed } = watching([session("a"), session("b")]);
    const offline = new Error("git ls-remote failed in /work/shop-web: Could not resolve host: github.com");
    read.mockRejectedValueOnce(offline);
    await watch.look();
    expect(failed).toHaveBeenCalledExactlyOnceWith("a", offline);
    expect(saw).toHaveBeenCalledExactlyOnceWith("b", news);
  });

  it("reads the clones side by side, and lets one that gives no answer hold up only its own rows, once", async () => {
    const other = { ...session("c"), repository: "acme/shop-api", folder: "/work/shop-api" };
    const { watch, read, saw, failed } = watching([session("a"), session("b"), other]);
    const stalled = new NoAnswer("git ls-remote got no answer from origin in 30 seconds");
    let giveUp: () => void = () => undefined;
    read.mockImplementationOnce(() => new Promise((_, reject) => (giveUp = () => reject(stalled))));
    const look = watch.look();
    await vi.waitFor(() => expect(saw).toHaveBeenCalledExactlyOnceWith("c", news));
    giveUp();
    await look;
    expect(failed.mock.calls).toEqual([
      ["a", stalled],
      ["b", stalled],
    ]);
    // b, of the same clone, wasn't asked for: it would have waited as long again.
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("reads the rows of one clone one at a time, also when its repository has a new name", async () => {
    const { watch, read, saw } = watching([session("a"), { ...session("b"), repository: "acme/web" }]);
    let answer: (seen: Seen) => void = () => undefined;
    read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const look = watch.look();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(read).toHaveBeenCalledOnce();
    answer(news);
    await look;
    expect(saw).toHaveBeenCalledTimes(2);
  });

  it("reads again after a look that couldn't even tell a row that its read failed", async () => {
    vi.useFakeTimers();
    const { watch, read, failed } = watching([session("a")]);
    read.mockRejectedValueOnce(new Error("offline"));
    failed.mockImplementationOnce(() => {
      throw new Error("Object has been destroyed");
    });
    await expect(watch.look()).rejects.toThrow("Object has been destroyed");
    await watch.look();
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("reads once more after the read under way, however often it was asked meanwhile", async () => {
    const { watch, read } = watching([session("a")]);
    let answer: (seen: Seen) => void = () => undefined;
    read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = watch.look();
    void watch.look();
    void watch.look();
    answer(news);
    await first;
    expect(read).toHaveBeenCalledTimes(2);
  });
});
