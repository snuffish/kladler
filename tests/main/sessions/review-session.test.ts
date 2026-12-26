import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BranchNews, PullEnd, Unpushed } from "../../../packages/azure-devops/src/protocol.js";
import { attachPoolPort } from "../../../packages/core/src/pool.js";
import { markReadOnly } from "../../../packages/core/src/session/read-only-mark.js";
import { runSession } from "../../../packages/core/src/session/session-host.js";
import { sessionArgs } from "../../../src/main/app/shell.js";
import { type PoolPort, type PoolProcess, SessionPool } from "../../../src/main/sessions/session-pool.js";
import { type ReviewPull, Sessions } from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";

// Before the imports above run: core reads the home folder as it loads.
const before = vi.hoisted(() => {
  const { HOME, MOONVANE_CLAUDE } = process.env;
  process.env.HOME = `${process.env.TMPDIR ?? "/tmp"}/moonvane-review-${process.pid}`;
  return { HOME, MOONVANE_CLAUDE };
});
const home = process.env.HOME ?? "";
// The real path, as git gives it: macOS's temp folder is a link.
const dir = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-review-")));
/** The teammate's worktree, whose settings would allow everything and run a hook. */
const tree = join(dir, "r1-pr-7");
const own = join(dir, "own");
const file = join(dir, "open-sessions.json");
/** The folder of a test's own Claude Code CLI: one that an earlier test quit before it was up still writes to its own. */
let cli = "";
const PAST = "11111111-2222-3333-4444-555555555555";
/** The Claude Code session the CLI below makes once it gets a message. */
const TOLD = "66666666-7777-8888-9999-000000000000";
const pull: ReviewPull = {
  organization: "shop",
  repositoryId: "r1",
  id: 7,
  title: "Take card payments",
  repository: "web",
  source: "feature/pay",
};

/** A Claude Code CLI that writes down how it was started and each message it gets, which gives it a session id. */
const CLI = `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
appendFileSync(import.meta.dirname + "/heard", JSON.stringify({ cwd: process.cwd(), argv: process.argv.slice(2) }) + "\\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "user") {
    appendFileSync(import.meta.dirname + "/messages", JSON.stringify(m) + "\\n");
    console.log(JSON.stringify({ type: "system", subtype: "init", apiKeySource: "none", session_id: "${TOLD}", model: "opus" }));
    return;
  }
  if (m.type !== "control_request") return;
  const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
  const answer = { type: "control_response", response: { subtype: "success", request_id: m.request_id, response } };
  console.log(JSON.stringify(answer));
});
`;

type Start = { cwd: string; argv: string[] };
const starts = (): Start[] =>
  existsSync(join(cli, "heard"))
    ? readFileSync(join(cli, "heard"), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Start)
    : [];

/** The messages Claude Code got in all, each with whether Claude was asked to answer it. */
const told = () =>
  existsSync(join(cli, "messages"))
    ? readFileSync(join(cli, "messages"), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as { message: { content: string }; shouldQuery?: boolean })
        .map((m) => ({ text: m.message.content, asked: m.shouldQuery !== false }))
    : [];

/** The `n`th Claude Code start in all, once it came; it must have read tools only and none of the folder's settings. */
async function expectReadOnlyStart(n: number): Promise<void> {
  await vi.waitFor(() => expect(starts()).toHaveLength(n), { timeout: 10_000 });
  const { argv, cwd } = starts()[n - 1] as Start;
  const value = (flag: string) =>
    argv.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? argv[argv.indexOf(flag) + 1];
  expect(cwd).toBe(tree);
  expect(value("--tools")).toBe("Read,Grep,Glob");
  expect(value("--permission-mode")).toBe("dontAsk");
  expect(value("--setting-sources")).toBe("");
}

/** One end of a message channel; what the other end sends arrives here. */
class Port extends EventEmitter implements PoolPort {
  peer: Port | null = null;
  postMessage(data: unknown, ports?: unknown[]): void {
    // Never in the sender's turn, as between two processes.
    setImmediate(() => this.peer?.emit("message", { data, ports }));
  }
  start(): void {}
  close(): void {}
}

const pushFailed = vi.fn();

/** Where the inbox has the pull request's branch, and the news a test gives of it. */
const branchAt = (head: string | null, syncedAt = "1") => ({
  at: head === null ? null : { head, syncedAt },
  news: vi.fn(async (_since: string | null): Promise<BranchNews | null> => null),
});

/** MoonVane's sessions as main runs them, with core's real session host in this process in place of Electron's. */
function launch(reading = { on: true }, read: { text: string | null } = { text: null }, branch = branchAt(null)) {
  const pool = new SessionPool({
    fork: () => {
      const main = new EventEmitter();
      const host = new EventEmitter();
      attachPoolPort(
        { postMessage: (msg) => main.emit("message", msg), on: (e, fn) => host.on(e, fn) },
        { pageOrigin: "app://kladler", liveKey: "", runSession, onDrainExit: () => undefined },
      );
      const child: PoolProcess = {
        stdout: null,
        stderr: null,
        postMessage: (data, ports) => host.emit("message", { data, ports }),
        on: (e: string, fn: (value: never) => void) => main.on(e, fn as never),
        kill: () => true,
      };
      return child;
    },
    makeChannel: () => {
      const [port1, port2] = [new Port(), new Port()];
      port1.peer = port2;
      port2.peer = port1;
      return { port1, port2 };
    },
  });
  const store = new WorkspaceStore({
    file,
    onChange: () => undefined,
    onError: () => "e1",
    onSaveError: (err) => expect(err).toBeNull(),
  });
  const sessions: Sessions = new Sessions(
    (cwd, start, id) => pool.spawn(id, cwd, sessionArgs([], start, null), "{}", "test-token"),
    { forked: () => undefined, changed: () => store.syncSessions(sessions), died: () => undefined, pushFailed },
    {
      isTeammates: (cwd) => cwd === tree || cwd === `${tree}-moved`,
      mayRead: () => reading.on,
      reviewContext: () => read.text,
      branchOf: () => branch.at,
      branchNews: (_pull, since) => branch.news(since),
    },
  );
  const quit = async () => {
    store.freezeForQuit();
    await Promise.all(sessions.list().map((s) => sessions.stop(s.id)));
    await store.flushed();
  };
  return { sessions, store, quit };
}

beforeEach(() => {
  pushFailed.mockClear();
  rmSync(home, { recursive: true, force: true });
  rmSync(file, { force: true });
  mkdirSync(home, { recursive: true });
  mkdirSync(own, { recursive: true });
  mkdirSync(join(tree, ".claude"), { recursive: true });
  writeFileSync(join(tree, ".claude", "settings.json"), '{ "permissions": { "allow": ["Bash", "Write"] } }');
  cli = mkdtempSync(join(dir, "cli-"));
  writeFileSync(join(cli, "claude.mjs"), CLI);
  process.env.MOONVANE_CLAUDE = join(cli, "claude.mjs");
});

afterAll(() => {
  process.env.HOME = before.HOME;
  if (before.MOONVANE_CLAUDE === undefined) delete process.env.MOONVANE_CLAUDE;
  else process.env.MOONVANE_CLAUDE = before.MOONVANE_CLAUDE;
  rmSync(home, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

/** A teammate's pull request has no work of yours to push. */
const noWork = async () => null;

describe("a review session", () => {
  it("is listed at once, starts when its branch is checked out, and is the only one of its pull request", async () => {
    const { sessions, quit } = launch();
    let checkedOut = () => {};
    const { id, ready } = sessions.review(tree, pull, () => new Promise<void>((done) => (checkedOut = done)));
    expect(sessions.list()).toMatchObject([{ id, cwd: tree, state: "starting", readOnly: true, pull }]);
    expect(starts()).toEqual([]);
    // A second Start review, and a restart, wait for the same checkout.
    expect(sessions.review(tree, { ...pull, title: "Renamed" }, () => Promise.reject(new Error("again"))).id).toBe(id);
    await expect(sessions.restart(id)).rejects.toThrow(/still starting/);
    checkedOut();
    await ready;
    await expectReadOnlyStart(1);
    expect(sessions.review(tree, pull, () => Promise.reject(new Error("again"))).id).toBe(id);
    expect(sessions.list()).toHaveLength(1);
    await quit();
  });

  it("stays read-only on a restart and the next launch, though it never had a Claude Code session", async () => {
    const first = launch();
    const { id, ready } = first.sessions.review(tree, pull, async () => undefined);
    await ready;
    await expectReadOnlyStart(1);
    await first.sessions.restart(id);
    await expectReadOnlyStart(2);
    await first.quit();
    const saved = JSON.parse(readFileSync(file, "utf8")) as { sessions: unknown[] };
    expect(saved.sessions).toMatchObject([{ cwd: tree, resume: null, readOnly: true, pull }]);

    const next = launch();
    const { failures } = await next.store.restore(next.sessions, { dir: null, baseDir: dir });
    expect(await failures).toEqual([]);
    expect(next.sessions.list()).toMatchObject([{ state: "running", readOnly: true, pull }]);
    await expectReadOnlyStart(3);
    await next.quit();
  });

  it("says why its branch couldn't be checked out, and Start review tries again", async () => {
    const { sessions, quit } = launch();
    const failed = sessions.review(tree, pull, () => Promise.reject(new Error("git fetch failed")));
    await expect(failed.ready).rejects.toThrow("git fetch failed");
    expect(sessions.list()).toMatchObject([{ state: "stopped", error: "git fetch failed" }]);
    const again = sessions.review(tree, pull, async () => undefined);
    expect(again.id).toBe(failed.id);
    await again.ready;
    expect(sessions.list()).toMatchObject([{ id: failed.id, state: "running" }]);
    expect(sessions.list()[0]).not.toHaveProperty("error");
    await expectReadOnlyStart(1);
    await quit();
  });

  it("says at launch that its worktree is gone, and Start review brings it back", async () => {
    const { sessions, store, quit } = launch();
    const saved = { cwd: tree, resume: null, mode: null, readOnly: true, pull };
    writeFileSync(file, JSON.stringify({ sessions: [saved], workspaces: [] }));
    rmSync(tree, { recursive: true });
    const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    expect(await failures).toMatchObject([{ why: expect.stringMatching(/branch of !7 isn't checked out any more/) }]);
    expect(sessions.list()).toMatchObject([{ state: "stopped", pull }]);
    await sessions.review(tree, pull, async () => void mkdirSync(tree)).ready;
    await expectReadOnlyStart(1);
    await quit();
  });

  it("starts nothing when it was archived while its branch was checked out", async () => {
    const { sessions, quit } = launch();
    let checkedOut = () => {};
    const { id, ready } = sessions.review(tree, pull, () => new Promise<void>((done) => (checkedOut = done)));
    await sessions.archive(id);
    checkedOut();
    await expect(ready).rejects.toThrow(/stopped before it was ready/);
    expect(sessions.list()).toEqual([]);
    expect(starts()).toEqual([]);
    await quit();
  });

  it("is the only kind that starts in a teammate's folder, whatever asks and whatever the file says", async () => {
    const { sessions, store, quit } = launch();
    const refused = /holds a teammate's pull request/;
    await expect(sessions.start(tree, "acceptEdits")).rejects.toThrow(refused);
    await expect(sessions.reopen(tree, PAST)).rejects.toThrow(refused);
    await expect(sessions.continueFrom(tree, PAST)).rejects.toThrow(refused);
    expect(sessions.list()).toEqual([]);
    await quit();
    await store.flushed();
    const old = { cwd: tree, resume: null, mode: null };
    writeFileSync(file, JSON.stringify({ sessions: [old], workspaces: [] }));
    const next = launch();
    const { failures } = await next.store.restore(next.sessions, { dir: null, baseDir: dir });
    expect(await failures).toMatchObject([{ why: expect.stringMatching(refused) }]);
    expect(starts()).toEqual([]);
    await next.quit();
  });

  it("stays read-only when History brings one back, also once its mark is out of reach", async () => {
    markReadOnly(PAST);
    const { sessions, quit } = launch();
    const id = await sessions.reopen(tree, PAST);
    await expectReadOnlyStart(1);
    expect(sessions.open()).toMatchObject([{ resume: PAST, readOnly: true }]);
    rmSync(join(home, ".moonvane"), { recursive: true });
    await sessions.restart(id);
    await expectReadOnlyStart(2);
    await quit();
  });

  it("starts out knowing the first read, without asking Claude anything, and isn't told again", async () => {
    const read = { text: "!7 Take card payments" };
    const first = launch({ on: true }, read);
    const { id, ready } = first.sessions.review(tree, pull, async () => undefined);
    await ready;
    await vi.waitFor(() => expect(first.sessions.claudeSession(id)).toBe(TOLD), { timeout: 10_000 });
    expect(told()).toEqual([{ text: read.text, asked: false }]);
    first.sessions.tellFirstReads();
    await first.sessions.restart(id);
    await expectReadOnlyStart(2);
    await first.quit();
    const next = launch({ on: true }, read);
    await (await next.store.restore(next.sessions, { dir: null, baseDir: dir })).failures;
    await expectReadOnlyStart(3);
    expect(starts()[2]?.argv.join(" ")).toContain(TOLD);
    expect(next.sessions.open()).toMatchObject([{ resume: TOLD, pull }]);
    await next.quit();
    expect(told()).toHaveLength(1);
  });

  it("is told a first read the sync makes later, once", async () => {
    const read: { text: string | null } = { text: null };
    const { sessions, quit } = launch({ on: true }, read);
    const { id, ready } = sessions.review(tree, pull, async () => undefined);
    await ready;
    sessions.tellFirstReads();
    read.text = "!7 Take card payments";
    sessions.tellFirstReads();
    sessions.tellFirstReads();
    await vi.waitFor(() => expect(sessions.claudeSession(id)).toBe(TOLD), { timeout: 10_000 });
    expect(told()).toEqual([{ text: read.text, asked: false }]);
    await quit();
  });

  it("keeps saying why Claude Code couldn't start when a first read comes later", async () => {
    writeFileSync(join(cli, "claude.mjs"), CLI.replace("CLAUDE_CODE_OAUTH_TOKEN", "none"));
    const read: { text: string | null } = { text: null };
    const { sessions, quit } = launch({ on: true }, read);
    await sessions.review(tree, pull, async () => undefined).ready;
    await expectReadOnlyStart(1);
    // The account it answers with is refused, which ends that Claude Code but not the session.
    await new Promise((done) => setTimeout(done, 500));
    read.text = "!7 Take card payments";
    sessions.tellFirstReads();
    // Long enough for the read to have been told.
    await new Promise((done) => setTimeout(done, 200));
    expect(sessions.list()).toMatchObject([{ state: "running" }]);
    expect(told()).toEqual([]);
    await quit();
  });

  describe("when a push comes", () => {
    const push = { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: "2026-12-20T09:00:00Z" };
    const news = { head: "c2", text: "Push 3 to !7 came in", push };
    const opened = { head: "c1", text: "The review of !7 is open again", push: null };

    /** A running review whose Claude knows the first read and the branch at c1. */
    async function reviewing() {
      const branch = branchAt("c1");
      const read = { text: "!7 Take card payments" };
      branch.news.mockResolvedValueOnce(opened);
      const { sessions, store, quit } = launch({ on: true }, read, branch);
      const { id, ready } = sessions.review(tree, pull, async () => undefined);
      await ready;
      await vi.waitFor(() => expect(sessions.claudeSession(id)).toBe(TOLD), { timeout: 10_000 });
      await vi.waitFor(() => expect(sessions.open()).toMatchObject([{ head: "c1" }]));
      expect(told()).toEqual([{ text: read.text, asked: false }]);
      branch.news.mockClear();
      const pushed = (head: string, syncedAt: string) => {
        branch.at = { head, syncedAt };
        sessions.tellPushes();
      };
      return { sessions, store, quit, id, branch, read, pushed };
    }

    it("reads it as work, tells Claude once without asking anything, and waits for you to open it", async () => {
      const { sessions, quit, id, branch, pushed } = await reviewing();
      pushed("c1", "2");
      expect(branch.news).not.toHaveBeenCalled();
      // Another pull request's review changes nothing here; this one's marks the session done until the next push.
      sessions.reviewSent({ ...pull, id: 8 });
      expect(sessions.list()[0]).not.toHaveProperty("done");
      sessions.reviewSent(pull);
      expect(sessions.list()).toMatchObject([{ id, done: true }]);
      let answer = (_: BranchNews | null) => {};
      branch.news.mockImplementation(() => new Promise((done) => (answer = done)));
      pushed("c2", "3");
      sessions.tellPushes();
      expect(branch.news.mock.calls).toEqual([["c1"]]);
      expect(sessions.list()).toMatchObject([{ readingPush: true, done: true }]);
      answer(news);
      await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ push }]));
      // It isn't done any more, and Claude has read it.
      expect(sessions.list()[0]).not.toHaveProperty("done");
      expect(sessions.list()[0]).not.toHaveProperty("readingPush");
      await vi.waitFor(() => expect(told().slice(1)).toEqual([{ text: news.text, asked: false }]));
      pushed("c2", "4");
      expect(branch.news).toHaveBeenCalledTimes(1);
      sessions.seePush(id);
      expect(sessions.list()[0]).not.toHaveProperty("push");
      await quit();
    });

    it("no longer needs you once its pull request ended", async () => {
      const { sessions, quit, branch, pushed } = await reviewing();
      branch.news.mockResolvedValue(news);
      pushed("c2", "2");
      await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ push }]), { timeout: 10_000 });
      sessions.noteEnds("3", async () => "abandoned", noWork);
      await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ ended: "abandoned" }]));
      expect(sessions.list()[0]).not.toHaveProperty("push");
      await quit();
    });

    it("takes the branch as it is while the conversation hasn't begun, with nothing said", async () => {
      const branch = branchAt("c1");
      branch.news.mockResolvedValueOnce(opened).mockResolvedValueOnce({ ...opened, head: "c2" });
      const { sessions, quit } = launch({ on: true }, { text: null }, branch);
      await sessions.review(tree, pull, async () => undefined).ready;
      await vi.waitFor(() => expect(sessions.open()).toMatchObject([{ head: "c1" }]));
      branch.at = { head: "c2", syncedAt: "2" };
      sessions.tellPushes();
      await vi.waitFor(() => expect(sessions.open()).toMatchObject([{ head: "c2", push: null }]));
      expect(branch.news.mock.calls).toEqual([[null], [null]]);
      expect(told()).toEqual([]);
      await quit();
    });

    it("tells a conversation brought back from History that the code may have changed, and needs nothing of you", async () => {
      const branch = branchAt("c1");
      branch.news.mockResolvedValue(opened);
      const { sessions, quit } = launch({ on: true }, { text: null }, branch);
      await sessions.review(tree, pull, async () => undefined, PAST).ready;
      await vi.waitFor(() => expect(told()).toEqual([{ text: opened.text, asked: false }]), { timeout: 10_000 });
      await vi.waitFor(() => expect(sessions.open()).toMatchObject([{ head: "c1", push: null }]));
      await quit();
    });

    it("tells of one that came while MoonVane was closed, and one unopened still waits after a launch", async () => {
      const first = await reviewing();
      first.branch.news.mockResolvedValue(news);
      first.pushed("c2", "2");
      await vi.waitFor(() => expect(first.sessions.list()).toMatchObject([{ push }]));
      await first.quit();

      const branch = branchAt("c2");
      const next = launch({ on: true }, first.read, branch);
      await (await next.store.restore(next.sessions, { dir: null, baseDir: dir })).failures;
      expect(next.sessions.list()).toMatchObject([{ push }]);
      expect(branch.news).not.toHaveBeenCalled();
      branch.news.mockResolvedValue({ ...news, head: "c3", push: { ...push, iteration: 4 } });
      branch.at = { head: "c3", syncedAt: "2" };
      next.sessions.tellPushes();
      await vi.waitFor(() => expect(next.sessions.list()).toMatchObject([{ push: { iteration: 4 } }]));
      expect(branch.news.mock.calls).toEqual([["c2"]]);
      await next.quit();
    });

    it("asks again once per sync while it can't be fetched, and says so once", async () => {
      const { sessions, quit, id, branch, pushed } = await reviewing();
      branch.news.mockRejectedValue(new Error("git fetch failed"));
      const settled = (calls: number) =>
        vi.waitFor(() => {
          expect(branch.news).toHaveBeenCalledTimes(calls);
          expect(sessions.list()[0]).not.toHaveProperty("readingPush");
        });
      pushed("c2", "2");
      await settled(1);
      sessions.tellPushes();
      expect(branch.news).toHaveBeenCalledTimes(1);
      pushed("c2", "3");
      await settled(2);
      expect(pushFailed.mock.calls).toMatchObject([[{ id }, { message: "git fetch failed" }]]);
      expect(sessions.list()[0]).not.toHaveProperty("push");
      branch.news.mockResolvedValue(news);
      pushed("c2", "4");
      await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ push }]));
      expect(branch.news.mock.calls).toEqual([["c1"], ["c1"], ["c1"]]);
      await quit();
    });

    it("counts only what it is told after a restart, not an answer asked for before it", async () => {
      const { sessions, quit, id, branch, pushed } = await reviewing();
      let early = (_: BranchNews | null) => {};
      branch.news.mockImplementationOnce(() => new Promise((done) => (early = done)));
      pushed("c2", "2");
      branch.news.mockResolvedValue(news);
      await sessions.restart(id);
      await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ push }]), { timeout: 10_000 });
      early({ ...news, head: "c9", text: "An answer from before", push: { ...push, iteration: 9 } });
      // Long enough for the late answer to have been taken.
      await new Promise((done) => setTimeout(done, 300));
      expect(told().map((t) => t.text)).not.toContain("An answer from before");
      expect(sessions.list()).toMatchObject([{ push }]);
      expect(sessions.open()).toMatchObject([{ head: "c2" }]);
      await quit();
    });

    it("tells of it again after a restart when Claude Code never got it", async () => {
      const { sessions, quit, id, branch, pushed } = await reviewing();
      // Refused at its start, that Claude Code ends, but not the session.
      writeFileSync(join(cli, "claude.mjs"), CLI.replace("CLAUDE_CODE_OAUTH_TOKEN", "none"));
      await sessions.restart(id);
      await expectReadOnlyStart(2);
      branch.news.mockResolvedValue(news);
      pushed("c2", "2");
      // Long enough for the push to have been told.
      await new Promise((done) => setTimeout(done, 500));
      expect(sessions.list()[0]).not.toHaveProperty("push");
      expect(sessions.open()).toMatchObject([{ head: "c1" }]);
      writeFileSync(join(cli, "claude.mjs"), CLI);
      await sessions.restart(id);
      await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ push }]), { timeout: 10_000 });
      await vi.waitFor(() => expect(told().at(-1)).toEqual({ text: news.text, asked: false }));
      await quit();
    });
  });

  it("notes how its pull request ended, asked once per sync, until the inbox has it again", async () => {
    const { sessions, quit } = launch();
    const { id, ready } = sessions.review(tree, pull, async () => undefined);
    await ready;
    await expectReadOnlyStart(1);
    const settled = () => new Promise((r) => setImmediate(r));
    const endOf = vi.fn(async (): Promise<PullEnd | "unsure" | null> => "completed");
    sessions.noteEnds("1", endOf, noWork);
    sessions.noteEnds("1", endOf, noWork);
    await settled();
    expect(endOf).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: pull.id }));
    expect(sessions.list()).toMatchObject([{ id, ended: "completed" }]);
    // A sync that can't say changes nothing.
    sessions.noteEnds("2", endOf.mockResolvedValue("unsure"), noWork);
    await settled();
    expect(sessions.list()).toMatchObject([{ ended: "completed" }]);
    // An answer that comes after a later sync's counts for nothing.
    let late = (_: PullEnd) => {};
    sessions.noteEnds("3", () => new Promise((done) => (late = done)), noWork);
    sessions.noteEnds("4", endOf.mockResolvedValue(null), noWork);
    await settled();
    late("left");
    await settled();
    expect(sessions.list()[0]).not.toHaveProperty("ended");
    await quit();
  });

  it("goes on with a past review of its pull request from History, and shows the open one instead of a second", async () => {
    const { sessions, quit } = launch({ on: true }, { text: "!7 Take card payments" });
    const { id, ready } = sessions.review(tree, pull, async () => undefined, PAST);
    await ready;
    await expectReadOnlyStart(1);
    expect(starts()[0]?.argv.join(" ")).toContain(PAST);
    expect(sessions.open()).toMatchObject([{ resume: PAST, readOnly: true, pull }]);
    expect(sessions.review(tree, pull, async () => undefined, TOLD).id).toBe(id);
    expect(sessions.list()).toHaveLength(1);
    expect(sessions.reviewOf(pull)).toBe(id);
    expect(sessions.reviewOf({ ...pull, id: 8 })).toBeNull();
    expect(told()).toEqual([]);
    await sessions.stop(id);
    expect(sessions.reviewOf(pull)).toBeNull();
    await quit();
  });

  it("starts after all when Start review comes again after a stop during the checkout", async () => {
    const { sessions, quit } = launch();
    let checkedOut = () => {};
    const { id, ready } = sessions.review(tree, pull, () => new Promise<void>((done) => (checkedOut = done)));
    await sessions.stop(id);
    sessions.review(tree, pull, () => Promise.reject(new Error("again")));
    checkedOut();
    await ready;
    await expectReadOnlyStart(1);
    await quit();
  });

  it("starts afresh in its new folder once the profile has moved", async () => {
    const { sessions, store, quit } = launch();
    const saved = { cwd: `${tree}-moved`, resume: PAST, mode: null, readOnly: true, pull };
    writeFileSync(file, JSON.stringify({ sessions: [saved], workspaces: [] }));
    await (await store.restore(sessions, { dir: null, baseDir: dir })).failures;
    await sessions.review(tree, pull, async () => undefined).ready;
    await expectReadOnlyStart(1);
    expect(starts()[0]?.argv.join(" ")).not.toContain(PAST);
    await quit();
  });

  it("stops once Settings has Claude read no code there, and doesn't start again until it may", async () => {
    const reading = { on: true };
    const { sessions, quit } = launch(reading);
    const { id, ready } = sessions.review(tree, pull, async () => undefined);
    await ready;
    await expectReadOnlyStart(1);
    sessions.stopUnreadable();
    expect(sessions.list()).toMatchObject([{ state: "running" }]);
    reading.on = false;
    sessions.stopUnreadable();
    await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ state: "stopped" }]));
    await expect(sessions.restart(id)).rejects.toThrow("Settings › Accounts has Claude read no code in web.");
    expect(starts()).toHaveLength(1);
    await quit();
  });

  it("refuses an open-sessions.json that names a review that may write", async () => {
    writeFileSync(file, JSON.stringify({ sessions: [{ cwd: tree, resume: null, mode: null, pull }], workspaces: [] }));
    const { sessions, store, quit } = launch();
    const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    expect(await failures).toMatchObject([{ why: expect.stringMatching(/a review session is not read-only/) }]);
    expect(sessions.list()).toEqual([]);
    await quit();
  });
});

describe("the session of your own pull request", () => {
  const none = async () => undefined;

  it("says what it never pushed when its pull request ends", async () => {
    const { sessions, quit } = launch();
    const { ready } = sessions.own(own, pull, none);
    await ready;
    // One that quits before Claude Code runs would have it start during the next test.
    await vi.waitFor(() => expect(starts()).toHaveLength(1), { timeout: 10_000 });
    const settled = () => new Promise((r) => setImmediate(r));
    const unpushed = vi.fn(async (): Promise<Unpushed | null> => ({ commits: 2, files: 0 }));
    // Open still, though the inbox lacks it.
    sessions.noteEnds("1", async () => "left", unpushed);
    await settled();
    expect(sessions.list()[0]).not.toHaveProperty("ended");
    sessions.noteEnds("2", async () => "completed", unpushed);
    await settled();
    expect(sessions.list()).toMatchObject([{ ended: "completed", unpushed: { commits: 2, files: 0 } }]);
    // Each sync looks again.
    sessions.noteEnds("3", async () => "completed", unpushed.mockResolvedValue({ commits: 0, files: 0 }));
    await settled();
    expect(sessions.list()).toMatchObject([{ ended: "completed", unpushed: { commits: 0, files: 0 } }]);
    sessions.noteEnds("4", async () => null, unpushed);
    await settled();
    expect(sessions.list()[0]).not.toHaveProperty("ended");
    expect(sessions.list()[0]).not.toHaveProperty("unpushed");
    await quit();
  });

  it("is one ordinary session that can edit, shown again when you open it again, also on the next launch", async () => {
    const first = launch();
    const { id, ready } = first.sessions.own(own, pull, none);
    expect(first.sessions.list()).toMatchObject([{ id, cwd: own, state: "starting", own: pull }]);
    await ready;
    await vi.waitFor(() => expect(starts()).toHaveLength(1), { timeout: 10_000 });
    expect(starts()[0]?.argv.join(" ")).not.toContain("Read,Grep,Glob");
    expect(first.sessions.own(own, pull, () => Promise.reject(new Error("again"))).id).toBe(id);
    expect(first.sessions.list()).toHaveLength(1);
    await first.quit();
    const next = launch();
    await (await next.store.restore(next.sessions, { dir: null, baseDir: dir })).failures;
    const [back] = next.sessions.list();
    expect(back).toMatchObject({ own: pull });
    expect(back).not.toHaveProperty("readOnly");
    expect(next.sessions.own(own, pull, none).id).toBe(back?.id);
    await next.quit();
  });

  it("is the session already in its worktree, and a stopped one starts again", async () => {
    const { sessions, quit } = launch();
    const id = await sessions.start(own, null);
    expect(sessions.own(own, pull, none).id).toBe(id);
    expect(sessions.list()).toMatchObject([{ id, own: pull }]);
    await sessions.stop(id);
    const again = sessions.own(own, pull, none);
    await again.ready;
    expect(again.id).toBe(id);
    expect(sessions.list()).toMatchObject([{ id, state: "running" }]);
    await quit();
  });

  it("is the one that runs when several are in its worktree", async () => {
    const { sessions, quit } = launch();
    const first = await sessions.start(own, null);
    const second = await sessions.start(own, null);
    await sessions.stop(first);
    expect(sessions.own(own, pull, none).id).toBe(second);
    expect(sessions.list().map((s) => s.state)).toEqual(["stopped", "running"]);
    await quit();
  });

  it("is never the coordinator in its worktree, which can't edit", async () => {
    const { sessions, quit } = launch();
    const coordinator = await sessions.start(own, null, null, null, null, null, null, { mode: null, model: null });
    const { id, ready } = sessions.own(own, pull, none);
    expect(id).not.toBe(coordinator);
    await ready;
    expect(sessions.list()[0]).not.toHaveProperty("own");
    await quit();
  });

  it("stops, and stays stopped, when Settings has Claude read no code there", async () => {
    const reading = { on: true };
    const { sessions, quit } = launch(reading);
    const { id, ready } = sessions.own(own, pull, none);
    await ready;
    reading.on = false;
    sessions.stopUnreadable();
    await vi.waitFor(() => expect(sessions.list()).toMatchObject([{ state: "stopped" }]));
    await expect(sessions.restart(id)).rejects.toThrow("has Claude read no code in web");
    await quit();
  });
});

it("leaves an ordinary session in your own folder as it was", async () => {
  const { sessions, quit } = launch();
  await sessions.start(own, null);
  await vi.waitFor(() => expect(starts()).toHaveLength(1), { timeout: 10_000 });
  expect(starts()[0]?.argv.join(" ")).not.toContain("Read,Grep,Glob");
  expect(sessions.open()).toMatchObject([{ readOnly: false, pull: null }]);
  await quit();
});
