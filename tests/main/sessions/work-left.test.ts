import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keptBy } from "../../../src/main/coordinator/keeps.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { branchIn, rebasedIn, WORK_LEFT_MS, WorkLeft, workLeftIn } from "../../../src/main/sessions/work-left.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "moonvane-left-"));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
  });
const commit = (cwd: string, name: string) => {
  writeFileSync(join(cwd, name), name);
  git(cwd, "add", name);
  git(cwd, "commit", "-qm", name);
};
function repo(): string {
  const cwd = join(root, "work");
  mkdirSync(cwd);
  git(cwd, "init", "-q", "-b", "main");
  return cwd;
}

describe("workLeftIn", () => {
  it("counts the files not committed and the commits no remote has, on a branch never pushed too", async () => {
    const cwd = repo();
    commit(cwd, "a");
    git(root, "init", "-q", "--bare", "remote.git");
    git(cwd, "remote", "add", "origin", join(root, "remote.git"));
    expect(await workLeftIn(cwd)).toEqual({ files: 0, commits: 1 });
    git(cwd, "push", "-q", "origin", "main");
    expect(await workLeftIn(cwd)).toEqual({ files: 0, commits: 0 });
    git(cwd, "checkout", "-q", "-b", "next");
    commit(cwd, "b");
    commit(cwd, "c");
    writeFileSync(join(cwd, "a"), "changed");
    writeFileSync(join(cwd, "new"), "");
    expect(await workLeftIn(cwd)).toEqual({ files: 2, commits: 2 });
  });

  it("has no commits to push without a remote, before the first commit, and outside git", async () => {
    expect(await workLeftIn(root)).toEqual({ files: 0, commits: 0 });
    const cwd = repo();
    git(cwd, "remote", "add", "origin", join(root, "remote.git"));
    writeFileSync(join(cwd, "new"), "");
    expect(await workLeftIn(cwd)).toEqual({ files: 1, commits: 0 });
    git(cwd, "remote", "remove", "origin");
    commit(cwd, "new");
    expect(await workLeftIn(cwd)).toEqual({ files: 0, commits: 0 });
  });

  it("has nothing to push once main holds a branch that was squashed into it and deleted there", async () => {
    const cwd = repo();
    commit(cwd, "a");
    git(root, "init", "-q", "--bare", "remote.git");
    git(cwd, "remote", "add", "origin", join(root, "remote.git"));
    git(cwd, "push", "-q", "origin", "main");
    git(cwd, "checkout", "-q", "-b", "next");
    commit(cwd, "b");
    commit(cwd, "c");
    git(cwd, "push", "-q", "origin", "next");
    // What a squash merge with "delete the source branch" leaves, and somebody else's commit after it.
    git(cwd, "checkout", "-q", "main");
    git(cwd, "merge", "-q", "--squash", "next");
    git(cwd, "commit", "-qm", "Next");
    commit(cwd, "d");
    git(cwd, "push", "-q", "origin", "main", ":next");
    git(cwd, "checkout", "-q", "next");
    expect(git(cwd, "branch", "-r").trim()).toBe("origin/main");
    expect(await workLeftIn(cwd)).toEqual({ files: 0, commits: 0 });
    // One more commit has landed nowhere, and nothing tells that the two before it have.
    commit(cwd, "e");
    expect(await workLeftIn(cwd)).toEqual({ files: 0, commits: 3 });
  });

  it("leaves out what MoonVane's clone fetched, which has no remote, also once the target is merged in", async () => {
    const cwd = repo();
    commit(cwd, "a");
    git(cwd, "update-ref", "refs/kladler/pulls/7", "HEAD");
    git(cwd, "checkout", "-q", "-b", "target");
    commit(cwd, "t1");
    commit(cwd, "t2");
    git(cwd, "update-ref", "refs/kladler/targets/7", "HEAD");
    git(cwd, "checkout", "-q", "main");
    commit(cwd, "b");
    expect(await workLeftIn(cwd)).toEqual({ files: 0, commits: 1 });
    // The merge is a commit of its own; the target's two aren't.
    git(cwd, "merge", "-q", "--no-edit", "target");
    expect(await workLeftIn(cwd)).toEqual({ files: 0, commits: 2 });
  });
});

describe("branchIn", () => {
  it("names the branch and says whether a remote has it, also when it has moved on since", async () => {
    const cwd = repo();
    commit(cwd, "a");
    git(root, "init", "-q", "--bare", "remote.git");
    git(cwd, "remote", "add", "origin", join(root, "remote.git"));
    git(cwd, "push", "-q", "origin", "main");
    git(cwd, "checkout", "-q", "-b", "lanes/dates");
    commit(cwd, "b");
    expect(await branchIn(cwd)).toEqual({ name: "lanes/dates", pushed: false });
    git(cwd, "push", "-q", "origin", "lanes/dates");
    commit(cwd, "c");
    expect(await branchIn(cwd)).toEqual({ name: "lanes/dates", pushed: true });
    git(cwd, "checkout", "-q", "--detach");
    expect(await branchIn(cwd)).toBeNull();
    expect(await branchIn(root)).toBeNull();
  });
});

describe("WorkLeft", () => {
  const noBranches = { before: vi.fn(), readBranch: vi.fn(), noteBranch: vi.fn(), switchedBy: vi.fn() };
  const session = (id: string, cwd: string, more: Partial<SessionInfo> = {}): SessionInfo => ({
    id,
    cwd,
    state: "running",
    startedAt: 0,
    ...more,
  });

  it("reads a shared folder once and no read-only one's or coordinator's, then again on a timer only while in front", async () => {
    vi.useFakeTimers();
    let front = true;
    const read = vi.fn(async (_cwd: string) => ({ files: 1, commits: 0 }));
    const note = vi.fn();
    const left = new WorkLeft({
      sessions: () => [
        session("1", "/a"),
        session("2", "/a"),
        session("3", "/pull", { readOnly: true }),
        session("4", "/b", { coordinator: { mode: null, model: null } }),
      ],
      read,
      note,
      ...noBranches,
      failed: vi.fn(),
      settled: vi.fn(),
      inFront: () => front,
    });
    await left.look();
    expect(read.mock.calls).toEqual([["/a"]]);
    expect(note.mock.calls).toEqual([["/a", { files: 1, commits: 0 }]]);
    front = false;
    await vi.advanceTimersByTimeAsync(WORK_LEFT_MS);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(WORK_LEFT_MS * 3);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("reads the branch of a session in a worktree MoonVane made, and says of any other that it has none to show", async () => {
    const readBranch = vi.fn(async (cwd: string) => ({ name: `lanes${cwd}`, pushed: false }));
    const noteBranch = vi.fn();
    const left = new WorkLeft({
      sessions: () => [
        session("1", "/a"),
        session("2", "/b", { startedBy: "9" }),
        session("3", "/c", { worktreeOf: { checkout: "/a", folder: "/a" } }),
      ],
      read: async () => ({ files: 0, commits: 0 }),
      note: vi.fn(),
      before: vi.fn(),
      readBranch,
      noteBranch,
      switchedBy: vi.fn(async () => null),
      failed: vi.fn(),
      settled: vi.fn(),
      inFront: () => false,
    });
    await left.look();
    expect(readBranch.mock.calls).toEqual([["/b"], ["/c"]]);
    expect(noteBranch.mock.calls).toEqual([
      ["/a", null],
      ["/b", { name: "lanes/b", pushed: false }],
      ["/c", { name: "lanes/c", pushed: false }],
    ]);
  });

  it("reads the branch where sessions share a checkout, and says who switched it since the last read", async () => {
    const cwd = repo();
    commit(cwd, "a");
    mkdirSync(join(cwd, "api"));
    const noteBranch = vi.fn();
    const switchedBy = vi.fn(async () => ({ id: "2", name: "Refund emails" }));
    const left = new WorkLeft({
      sessions: () => [session("1", cwd), session("2", join(cwd, "api"))],
      read: async () => ({ files: 0, commits: 0 }),
      note: vi.fn(),
      before: vi.fn(),
      readBranch: branchIn,
      noteBranch,
      switchedBy,
      failed: vi.fn(),
      settled: vi.fn(),
      inFront: () => false,
    });
    await left.look();
    expect(noteBranch).toHaveBeenCalledWith(cwd, { name: "main", pushed: false }, { by: null });
    expect(switchedBy).not.toHaveBeenCalled();
    git(cwd, "checkout", "-qb", "refund-emails");
    await left.look();
    expect(noteBranch).toHaveBeenLastCalledWith(
      expect.any(String),
      { name: "refund-emails", pushed: false },
      { by: { id: "2", name: "Refund emails" } },
    );
  });

  it("reads once more when asked during a read, and has settled only after that", async () => {
    const settled = vi.fn();
    let finish = () => {};
    const read = vi.fn(
      () => new Promise<{ files: number; commits: number }>((r) => (finish = () => r({ files: 0, commits: 0 }))),
    );
    const left = new WorkLeft({
      sessions: () => [session("1", "/a")],
      read,
      note: vi.fn(),
      ...noBranches,
      failed: vi.fn(),
      settled,
      inFront: () => false,
    });
    const done = left.look();
    void left.look();
    void left.look();
    finish();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(settled).not.toHaveBeenCalled();
    finish();
    await done;
    expect(settled).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("notes a folder it can't read, and says why once until it can be read again", async () => {
    const read = vi.fn(async () => ({ files: 0, commits: 0 }));
    const [note, failed] = [vi.fn(), vi.fn()];
    const left = new WorkLeft({
      sessions: () => [session("1", "/a")],
      read,
      note,
      ...noBranches,
      failed,
      settled: vi.fn(),
      inFront: () => false,
    });
    const err = new Error("not a git repository");
    read.mockRejectedValueOnce(err).mockRejectedValueOnce(err);
    await left.look();
    await left.look();
    expect(note).toHaveBeenLastCalledWith("/a", null);
    expect(failed.mock.calls).toEqual([["/a", err]]);
    await left.look();
    read.mockRejectedValueOnce(err);
    await left.look();
    expect(failed).toHaveBeenCalledTimes(2);
  });
});

describe("a rebase under way", () => {
  it("names the branch it is of, also in a worktree, until it is done", async () => {
    const cwd = repo();
    commit(cwd, "a");
    const tree = join(root, "tree");
    git(cwd, "worktree", "add", "-qb", "lane", tree);
    for (const [dir, text] of [
      [cwd, "main"],
      [tree, "lane"],
    ] as const) {
      writeFileSync(join(dir, "a"), text);
      git(dir, "commit", "-qam", text);
    }
    expect(rebasedIn(tree)).toBeNull();
    expect(() => git(tree, "rebase", "main")).toThrow();
    expect(await branchIn(tree)).toEqual({ name: "lane", pushed: false, rebasing: true });
    expect(await branchIn(cwd)).toEqual({ name: "main", pushed: false });
    // The commits it made so far are on no branch, so the folder can't go.
    expect(await keptBy(tree, cwd)).toEqual({ stays: "a rebase of lane is under way in it" });
    git(tree, "rebase", "--abort");
    expect(await branchIn(tree)).toEqual({ name: "lane", pushed: false });
  });
});
