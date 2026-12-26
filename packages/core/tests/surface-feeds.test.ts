import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FeedName, JsonValue } from "@moonvane/dsl";
import { describe, expect, it, vi } from "vitest";
import type { BackgroundTask } from "../src/background-tasks.js";
import type { HostPort } from "../src/pool.js";
import type { HostMsg } from "../src/protocol.js";
import { connectHostPort } from "../src/session/host-port.js";
import { SessionHub, type SessionServerMsg } from "../src/session/hub.js";
import { FEED_INTERVAL_MS, MAIN_FEED_MS, SurfaceFeeds } from "../src/surfaces/feeds.js";
import { gitDiffStat, gitStatus } from "../src/surfaces/git-feeds.js";

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args]);
}

/** A repository on branch `main` with `a file.txt` and `b.txt` committed. */
function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "core-feeds-"));
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "a file.txt"), "one\n");
  writeFileSync(join(cwd, "b.txt"), "a file long enough for git to see it was renamed\n");
  git(cwd, "add", "-A");
  git(cwd, "commit", "-qm", "first");
  return cwd;
}

/** A clock whose timers run when the test says so. */
function fakeClock() {
  const timers = new Map<number, () => void>();
  let next = 1;
  const clock = {
    now: () => 0,
    setTimeout: (fn: () => void, ms: number) => {
      expect([FEED_INTERVAL_MS, MAIN_FEED_MS]).toContain(ms);
      timers.set(next, fn);
      return next++;
    },
    clearTimeout: (handle: unknown) => void timers.delete(handle as number),
  };
  const tick = () => {
    const due = [...timers.values()];
    timers.clear();
    for (const fn of due) fn();
  };
  return { clock, timers, tick };
}

describe("gitStatus", () => {
  it("lists the branch and each changed file with its state, spaces and renames included", async () => {
    const cwd = repo();
    writeFileSync(join(cwd, "a file.txt"), "two\n");
    git(cwd, "mv", "b.txt", "? c.txt");
    writeFileSync(join(cwd, "new.txt"), "new\n");
    writeFileSync(join(cwd, "staged.txt"), "staged\n");
    git(cwd, "add", "staged.txt");

    const status = await gitStatus(cwd);
    expect(status.branch).toBe("main");
    expect(status.changed).toBe(4);
    expect([...status.files].sort((a, b) => a.path.localeCompare(b.path))).toEqual(
      [
        { id: "? c.txt", path: "? c.txt", state: "renamed" },
        { id: "a file.txt", path: "a file.txt", state: "modified" },
        { id: "new.txt", path: "new.txt", state: "untracked" },
        { id: "staged.txt", path: "staged.txt", state: "added" },
      ].sort((a, b) => a.path.localeCompare(b.path)),
    );
  });

  it("says a deleted and a conflicted file apart, and has no branch on a detached HEAD", async () => {
    const cwd = repo();
    git(cwd, "checkout", "-qb", "other");
    writeFileSync(join(cwd, "a file.txt"), "theirs\n");
    git(cwd, "commit", "-qam", "theirs");
    git(cwd, "checkout", "-q", "main");
    writeFileSync(join(cwd, "a file.txt"), "ours\n");
    git(cwd, "commit", "-qam", "ours");
    git(cwd, "checkout", "-q", "--detach");
    expect(() => git(cwd, "merge", "-q", "other")).toThrow();
    rmSync(join(cwd, "b.txt"));

    expect(await gitStatus(cwd)).toEqual({
      branch: null,
      changed: 2,
      files: [
        { id: "b.txt", path: "b.txt", state: "deleted" },
        { id: "a file.txt", path: "a file.txt", state: "conflicted" },
      ],
    });
  });

  it("lists the files of a new folder, whatever the user's git config hides", async () => {
    const cwd = repo();
    git(cwd, "config", "status.showUntrackedFiles", "no");
    mkdirSync(join(cwd, "new"));
    writeFileSync(join(cwd, "new", "a.txt"), "");
    writeFileSync(join(cwd, "new", "b.txt"), "");
    expect((await gitStatus(cwd)).files.map((f) => f.path)).toEqual(["new/a.txt", "new/b.txt"]);
  });

  it("gives paths open-file can open from a subfolder, absolute for a file outside it", async () => {
    const root = repo();
    const cwd = join(root, "packages", "core");
    mkdirSync(cwd, { recursive: true });
    writeFileSync(join(cwd, "in.ts"), "");
    writeFileSync(join(root, "out.ts"), "");
    expect((await gitStatus(cwd)).files.map((f) => f.path)).toEqual([join(root, "out.ts"), "in.ts"]);
  });

  it("counts every file but lists at most 200", async () => {
    const cwd = repo();
    for (let i = 0; i < 205; i += 1) writeFileSync(join(cwd, `n${i}.txt`), "");
    const status = await gitStatus(cwd);
    expect(status.changed).toBe(205);
    expect(status.files).toHaveLength(200);
  });
});

describe("gitDiffStat", () => {
  it("adds up staged and unstaged lines since the last commit, and counts a binary file without lines", async () => {
    const cwd = repo();
    expect(await gitDiffStat(cwd)).toEqual({ files: 0, added: 0, removed: 0 });
    writeFileSync(join(cwd, "a file.txt"), "two\nthree\n");
    writeFileSync(join(cwd, "staged.txt"), "staged\n");
    writeFileSync(join(cwd, "image.bin"), Buffer.from([0, 1, 2]));
    git(cwd, "add", "staged.txt", "image.bin");
    writeFileSync(join(cwd, "new.txt"), "not staged\n");
    expect(await gitDiffStat(cwd)).toEqual({ files: 3, added: 3, removed: 1 });
  });
});

describe("gitDiffStat in an unusual folder", () => {
  it("counts what is staged before the first commit", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "core-feeds-"));
    git(cwd, "init", "-q");
    writeFileSync(join(cwd, "first.txt"), "one\ntwo\n");
    git(cwd, "add", "first.txt");
    expect(await gitDiffStat(cwd)).toEqual({ files: 1, added: 2, removed: 0 });
  });

  it("covers the whole repository from a subfolder, whatever diff.relative says, and with a file named HEAD", async () => {
    const root = repo();
    git(root, "config", "diff.relative", "true");
    const cwd = join(root, "sub");
    mkdirSync(cwd);
    writeFileSync(join(cwd, "HEAD"), "x\n");
    writeFileSync(join(root, "a file.txt"), "two\n");
    expect(await gitDiffStat(cwd)).toEqual({ files: 1, added: 1, removed: 1 });
  });

  it("says in one line that a folder isn't in a repository", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "core-feeds-"));
    const error = await gitDiffStat(cwd).catch((err: Error) => err.message);
    expect(error).toMatch(/^git rev-parse failed in .*not a git repository.*$/);
  });
});

describe("SurfaceFeeds", () => {
  function setup() {
    const { clock, timers, tick } = fakeClock();
    const read = vi.fn<(name: FeedName) => Promise<JsonValue>>(async () => ({ changed: 0 }));
    const push = vi.fn();
    return { feeds: new SurfaceFeeds({ read, push, clock }), read, push, timers, tick };
  }

  it("reads once for all the surfaces that show a feed, and at once for a new one", async () => {
    const { feeds, read, push, timers, tick } = setup();
    feeds.watch("one", ["git.status"]);
    await vi.waitFor(() => expect(timers.size).toBe(1));
    expect(push.mock.calls).toEqual([["one", "git.status", { changed: 0 }]]);

    // A second surface doesn't wait for the timer.
    feeds.watch("two", ["git.status"]);
    await vi.waitFor(() => expect(timers.size).toBe(1));
    expect(push).toHaveBeenLastCalledWith("two", "git.status", { changed: 0 });
    expect(read).toHaveBeenCalledTimes(2);

    push.mockClear();
    tick();
    await vi.waitFor(() => expect(timers.size).toBe(1));
    expect(read).toHaveBeenCalledTimes(3);
    expect(push.mock.calls.map(([id]) => id)).toEqual(["one", "two"]);
  });

  it("stops reading when the last surface closes, also in the middle of a read", async () => {
    const { feeds, read, push, timers } = setup();
    feeds.watch("one", ["git.status"]);
    await vi.waitFor(() => expect(timers.size).toBe(1));
    feeds.watch("one", []);
    expect(timers.size).toBe(0);

    let finish: (v: JsonValue) => void = () => undefined;
    read.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    feeds.watch("two", ["git.status"]);
    feeds.watch("two", []);
    finish({ changed: 5 });
    await new Promise((r) => setImmediate(r));
    expect(timers.size).toBe(0);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("keeps reading one feed while another waits for its answer", async () => {
    const { feeds, read, timers, tick } = setup();
    read.mockImplementation((name) => (name === "azdo.prChecks" ? new Promise(() => undefined) : Promise.resolve({})));
    const reads = () => read.mock.calls.filter(([name]) => name === "git.status").length;
    feeds.watch("one", ["azdo.prChecks", "git.status"]);
    await vi.waitFor(() => expect(timers.size).toBe(1));
    tick();
    await vi.waitFor(() => expect(timers.size).toBe(1));
    expect(reads()).toBe(2);
    feeds.refresh("one");
    expect(reads()).toBe(3);
  });

  it("shows a read that fails as the feed's error and reads again", async () => {
    const { feeds, read, push, timers, tick } = setup();
    read.mockRejectedValueOnce(new Error("not a git repository"));
    feeds.watch("one", ["git.status"]);
    await vi.waitFor(() => expect(timers.size).toBe(1));
    expect(push).toHaveBeenLastCalledWith("one", "git.status", { error: "not a git repository" });
    tick();
    await vi.waitFor(() => expect(push).toHaveBeenLastCalledWith("one", "git.status", { changed: 0 }));
  });
});

describe("a surface with feeds in a session", () => {
  const DSL = `surface "tree" title="Working tree" slot=pane wait=false feeds=["git.status"] {
    text id="branch" $data.git.status.branch
  }`;

  it("follows the session's folder with state deltas alone, and stops when a patch drops the feed", async () => {
    const cwd = repo();
    const { clock, timers, tick } = fakeClock();
    const hub = new SessionHub({ context: { cwd, sessionId: "s-1", forkOf: null }, clock });
    // The tabs' own timer isn't under test: only the feeds set one while a tab is connected.
    const sent: SessionServerMsg[] = [];
    hub.connect({ send: (m) => void sent.push(m) });
    const chunks = () => sent.flatMap((m) => (m.type === "chunk" ? [m.chunk] : []));
    const { broker } = hub.surfaces;

    await broker.open({ dsl: DSL, data: { note: "kept" } });
    await vi.waitFor(() => expect(timers.size).toBe(1));
    sent.length = 0;
    renameSync(join(cwd, "b.txt"), join(cwd, "c.txt"));
    tick();
    await vi.waitFor(() => expect(chunks()).toHaveLength(1));

    const value = {
      branch: "main",
      changed: 2,
      files: [
        { id: "b.txt", path: "b.txt", state: "deleted" },
        { id: "c.txt", path: "c.txt", state: "untracked" },
      ],
    };
    expect(chunks()[0]).toMatchObject({
      type: "STATE_DELTA",
      delta: [{ op: "add", path: "/surfaces/tree/git/status", value }],
    });
    // A tab that connects later gets the same data in its snapshot.
    expect(broker.snapshot()[0]?.data).toEqual({ note: "kept", git: { status: value } });

    // The same value again sends nothing, unless a patch wrote over it.
    await vi.waitFor(() => expect(timers.size).toBe(1));
    tick();
    await vi.waitFor(() => expect(timers.size).toBe(1));
    expect(chunks()).toHaveLength(1);
    broker.patch('patch "tree" { data /git/status/branch = "x" }');
    tick();
    await vi.waitFor(() => expect(timers.size).toBe(1));
    expect(broker.snapshot()[0]?.data).toEqual({ note: "kept", git: { status: value } });

    expect(broker.patch('patch "tree" { set @tree.feeds [] }')).toMatchObject({ ok: true, missing: [] });
    expect(timers.size).toBe(0);
  });

  it("reads the feeds at once when the user asks, without a turn, and says when a surface has none", async () => {
    const cwd = repo();
    const { clock, timers } = fakeClock();
    const hub = new SessionHub({ context: { cwd, sessionId: "s-1", forkOf: null }, clock });
    const sent: SessionServerMsg[] = [];
    const tab = { send: (m: SessionServerMsg) => void sent.push(m) };
    hub.connect(tab);
    await hub.surfaces.broker.open({ dsl: DSL.replace('git.status"]', 'git.diffStat"]') });
    await hub.surfaces.broker.open({ dsl: 'surface "plain" wait=false { text "x" }' });
    await vi.waitFor(() => expect(timers.size).toBe(1));

    writeFileSync(join(cwd, "a file.txt"), "two\n");
    sent.length = 0;
    hub.handle(tab, { type: "surface-refresh", id: "tree" });
    const stat = { files: 1, added: 1, removed: 1 };
    await vi.waitFor(() => expect(hub.surfaces.broker.snapshot()[0]?.data).toEqual({ git: { diffStat: stat } }));
    expect(sent.map((m) => m.type)).toEqual(["chunk"]);

    hub.handle(tab, { type: "surface-refresh", id: "plain" });
    expect(sent.at(-1)).toEqual({ type: "error", message: "No live data on surface 'plain'" });
  });

  it("stops when a blocking surface is answered", async () => {
    const { clock, timers } = fakeClock();
    const hub = new SessionHub({ context: { cwd: repo(), sessionId: "s-1", forkOf: null }, clock });
    hub.connect({ send: () => undefined });
    const answer = hub.surfaces.broker.open({ dsl: DSL.replace("wait=false", "wait=true") });
    await vi.waitFor(() => expect(timers.size).toBe(1));
    hub.surfaces.broker.reply("tree", 'reply "tree" { note "ok" }');
    await answer;
    expect(timers.size).toBe(0);
  });

  it("asks main for the pull request checks, and says when main doesn't answer", async () => {
    const { clock, timers, tick } = fakeClock();
    const asked: HostMsg[] = [];
    let fromMain: (data: unknown) => void = () => undefined;
    const port: HostPort = {
      postMessage: (msg) => void asked.push(msg),
      on: (_event, fn) => {
        fromMain = (data) => fn({ data });
      },
      start: () => undefined,
    };
    const hub = new SessionHub({
      context: { cwd: "/tmp", sessionId: "s-1", forkOf: null },
      clock,
      onHostMsg: (msg) => port.postMessage(msg),
    });
    connectHostPort(hub, port, {
      plan: () => undefined,
      context: () => undefined,
      trusted: () => undefined,
      codeDrawings: () => undefined,
    });
    const asks = () => asked.filter((m) => m.type === "feed");
    const data = () => hub.surfaces.broker.snapshot()[0]?.data;

    await hub.surfaces.broker.open({ dsl: DSL.replace('git.status"]', 'azdo.prChecks"]') });
    expect(asks()).toEqual([{ type: "feed", ask: 1, name: "azdo.prChecks" }]);
    fromMain({ type: "feed", ask: 1, value: { pulls: [] } });
    await vi.waitFor(() => expect(data()).toEqual({ azdo: { prChecks: { pulls: [] } } }));

    await vi.waitFor(() => expect(timers.size).toBe(1));
    tick();
    expect(asks()).toHaveLength(2);
    tick();
    const late = { azdo: { prChecks: { error: "MoonVane didn't answer in time" } } };
    await vi.waitFor(() => expect(data()).toEqual(late));

    // The answer to the ask it gave up on isn't the answer to the next one.
    await vi.waitFor(() => expect(timers.size).toBe(1));
    tick();
    expect(asks()).toHaveLength(3);
    fromMain({ type: "feed", ask: 2, value: { pulls: ["old"] } });
    fromMain({ type: "feed", ask: 3, value: { pulls: ["new"] } });
    await vi.waitFor(() => expect(data()).toEqual({ azdo: { prChecks: { pulls: ["new"] } } }));
  });

  it("shows the session's background tasks", async () => {
    const { clock } = fakeClock();
    const hub = new SessionHub({ context: { cwd: "/tmp", sessionId: "s-1", forkOf: null }, clock });
    const task: BackgroundTask = {
      id: "t1",
      kind: "shell",
      description: "Run the tests",
      status: "running",
      startedAt: "2026-12-21T10:00:00.000Z",
      endedAt: null,
      summary: null,
    };
    const ended: BackgroundTask = { ...task, id: "t2", status: "failed", endedAt: task.startedAt };
    hub.setBackgroundTasks([ended, task]);
    await hub.surfaces.broker.open({ dsl: DSL.replace('git.status"]', 'process.task"]') });
    await vi.waitFor(() =>
      expect(hub.surfaces.broker.snapshot()[0]?.data).toEqual({
        process: { task: { running: 1, tasks: [ended, task] } },
      }),
    );

    // A rewind ends the Claude Code they ran in.
    hub.reset(hub.context);
    await hub.surfaces.broker.open({ dsl: DSL.replace('git.status"]', 'process.task"]') });
    await vi.waitFor(() =>
      expect(hub.surfaces.broker.snapshot()[0]?.data).toEqual({ process: { task: { running: 0, tasks: [] } } }),
    );
  });
});
