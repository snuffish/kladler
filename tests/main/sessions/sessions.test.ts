import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { handoffMarkdown } from "@moonvane/core";
import type { HostMsg, MainMsg, PoolMainMsg } from "@moonvane/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startFromHandoff } from "../../../src/main/plans/handoffs.js";
import { KILL_MS, type PoolPort, type PoolProcess, SessionPool } from "../../../src/main/sessions/session-pool.js";
import {
  READY_MS,
  type SessionInfo,
  type SessionProcess,
  type SessionStart,
  Sessions,
  type WorktreeOf,
} from "../../../src/main/sessions/sessions.js";
import { nameOf } from "../../../src/shared/session-name.js";

/**
 * A session's host process: what crosses the process boundary is faked, nothing else.
 */
class FakeProcess extends EventEmitter implements SessionProcess {
  pid = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  posted: { msg: MainMsg; transfer?: unknown[] }[] = [];
  postMessage(msg: MainMsg, transfer?: unknown[]): void {
    this.posted.push(transfer ? { msg, transfer } : { msg });
  }
  ready(): void {
    this.emit("message", { type: "ready" });
  }
  exit(code: number): void {
    this.emit("exit", code);
  }
  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.exit(0));
    return true;
  }
}

function setup() {
  const forked: FakeProcess[] = [];
  const starts: SessionStart[] = [];
  const lists: SessionInfo[][] = [];
  const died: SessionInfo[] = [];
  const exited: string[] = [];
  const messages: [string, HostMsg][] = [];
  const badMessages: [string, unknown][] = [];
  /** The folders MoonVane made as a worktree, each with the one it is of. */
  const trees = new Map<string, WorktreeOf>();
  /** The folders that are gone. */
  const gone = new Set<string>();
  const sessions = new Sessions(
    (_cwd, start) => {
      starts.push(start);
      const p = new FakeProcess();
      forked.push(p);
      return p;
    },
    {
      forked: () => {},
      message: (id, msg) => messages.push([id, msg]),
      badMessage: (id, data) => badMessages.push([id, data]),
      exited: (id) => exited.push(id),
      changed: (list) => lists.push(list),
      died: (info) => died.push(info),
      worktreeOf: (cwd) => trees.get(cwd) ?? null,
      isGone: (cwd) => gone.has(cwd),
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );
  return {
    gone,
    sessions,
    forked,
    starts,
    lists,
    died,
    exited,
    messages,
    badMessages,
    trees,
    last: () => forked.at(-1) as FakeProcess,
  };
}

class FakePort extends EventEmitter implements PoolPort {
  peer: FakePort | null = null;
  postMessage(msg: unknown, transfer?: unknown[]): void {
    this.peer?.emit("message", { data: msg, ...(transfer ? { ports: transfer } : {}) });
  }
  start(): void {}
  close(): void {}
}

function makePair() {
  const port1 = new FakePort();
  const port2 = new FakePort();
  port1.peer = port2;
  port2.peer = port1;
  return { port1, port2 };
}

class FakePoolProcess extends EventEmitter implements PoolProcess {
  pid = 5150;
  stdout = new PassThrough();
  stderr = new PassThrough();
  sent: { msg: PoolMainMsg; ports: FakePort[] }[] = [];
  killed = false;
  postMessage(msg: PoolMainMsg, transfer: unknown[] = []): void {
    this.sent.push({ msg, ports: transfer as FakePort[] });
  }
  kill(): boolean {
    this.killed = true;
    return true;
  }
  crash(code: number): void {
    this.emit("exit", code);
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("Sessions wired to SessionPool", () => {
  it("detaches a hung session without killing a sibling session in the shared pool", async () => {
    vi.useFakeTimers();
    const proc = new FakePoolProcess();
    const killTree = vi.fn();
    const onKilled = vi.fn();
    const onHung = vi.fn();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, killTree, onKilled, onHung });
    const messages: [string, HostMsg][] = [];
    const sessions = new Sessions(
      (cwd, _start, id) => pool.spawn(id, cwd, [], "{}"),
      {
        forked: () => {},
        message: (id, msg) => messages.push([id, msg]),
        changed: () => {},
        died: () => {},
      },
      {
        isTeammates: () => false,
        mayRead: () => true,
        reviewContext: () => null,
        branchOf: () => null,
        branchNews: async () => null,
      },
    );

    const a = sessions.start("/work/a", null);
    const b = sessions.start("/work/b", null);
    const portA = proc.sent[0]?.ports[0] as FakePort;
    const portB = proc.sent[1]?.ports[0] as FakePort;
    portA.postMessage({ type: "ready" });
    portB.postMessage({ type: "ready" });
    await Promise.all([a, b]);

    // Session 1 hangs on stop; session 2 stays alive.
    const stopping = sessions.stop("1");
    await vi.advanceTimersByTimeAsync(KILL_MS);
    await stopping;

    expect(onHung).toHaveBeenCalledWith("1");
    expect(onKilled).not.toHaveBeenCalled();
    expect(killTree).not.toHaveBeenCalled();
    expect(proc.killed).toBe(false);
    expect(sessions.list()).toMatchObject([
      { id: "1", state: "stopped" },
      { id: "2", state: "running" },
    ]);

    portB.postMessage({ type: "turn" });
    expect(messages.at(-1)).toEqual(["2", { type: "turn" }]);
  });

  it("escalates to SIGKILL when the sole hung session in a pool ignores stop past KILL_MS", async () => {
    vi.useFakeTimers();
    const proc = new FakePoolProcess();
    const onKilled = vi.fn();
    const onHung = vi.fn();
    const killTree = vi.fn(async () => {
      queueMicrotask(() => proc.crash(137));
      return { killed: true, also: [7777] };
    });
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair, killTree, onKilled, onHung });
    const sessions = new Sessions(
      (cwd, _start, id) => pool.spawn(id, cwd, [], "{}"),
      {
        forked: () => {},
        changed: () => {},
        died: () => {},
      },
      {
        isTeammates: () => false,
        mayRead: () => true,
        reviewContext: () => null,
        branchOf: () => null,
        branchNews: async () => null,
      },
    );

    const started = sessions.start("/work/a", null);
    const port = proc.sent[0]?.ports[0];
    port?.postMessage({ type: "ready" });
    await started;

    const stopping = Promise.all([sessions.stop("1"), sessions.stop("1")]);
    await vi.advanceTimersByTimeAsync(KILL_MS);
    await stopping;

    expect(killTree).toHaveBeenCalledTimes(1);
    expect(onKilled).toHaveBeenCalledWith("1", 5150, [7777]);
    expect(onHung).not.toHaveBeenCalled();
    expect(sessions.list()).toMatchObject([{ id: "1", state: "stopped" }]);
  });

  it("keeps crashed sessions in open() and openIds() when the shared pool dies unexpectedly, while excluding stopped and archived ones", async () => {
    const proc = new FakePoolProcess();
    const pool = new SessionPool({ fork: () => proc, makeChannel: makePair });
    const died: SessionInfo[] = [];
    const sessions = new Sessions(
      (cwd, _start, id) => pool.spawn(id, cwd, [], "{}"),
      {
        forked: () => {},
        changed: () => {},
        died: (info) => died.push(info),
      },
      {
        isTeammates: () => false,
        mayRead: () => true,
        reviewContext: () => null,
        branchOf: () => null,
        branchNews: async () => null,
      },
    );

    const a = sessions.start("/work/a", "plan");
    const b = sessions.start("/work/b", null);
    const c = sessions.start("/work/c", null);
    proc.sent[0]?.ports[0]?.postMessage({ type: "ready" });
    proc.sent[1]?.ports[0]?.postMessage({ type: "ready" });
    proc.sent[2]?.ports[0]?.postMessage({ type: "ready" });
    await Promise.all([a, b, c]);

    // Explicitly stop session 2 before the crash; it must stay excluded from open().
    const stoppingB = sessions.stop("2");
    proc.emit("message", { type: "exit", id: "2", code: 0 });
    await stoppingB;

    // Shared pool crashes unexpectedly: sessions 1 and 3 die without being asked to stop.
    proc.crash(137);

    expect(died.map((d) => d.id)).toEqual(["1", "3"]);
    expect(sessions.list()).toMatchObject([
      { id: "1", state: "stopped", exitCode: 137 },
      { id: "2", state: "stopped", exitCode: 0 },
      { id: "3", state: "stopped", exitCode: 137 },
    ]);
    expect(sessions.open().map((s) => s.cwd)).toEqual(["/work/a", "/work/c"]);
    expect(sessions.openIds()).toEqual(["1", "3"]);

    // Explicitly stopping or archiving a crashed session removes it from open().
    await sessions.stop("1");
    expect(sessions.openIds()).toEqual(["3"]);
    await sessions.archive("3");
    expect(sessions.open()).toEqual([]);
    expect(sessions.openIds()).toEqual([]);
  });
});

describe("Sessions", () => {
  it("starts a session in its own process and resolves once that is ready", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null);
    expect(sessions.list()).toMatchObject([{ id: "1", cwd: "/work/a", state: "starting" }]);
    expect(sessions.send("1", { type: "plan" })).toBe(false);
    expect(sessions.connectTab("1", "port")).toBe(false);
    last().ready();
    expect(await started).toBe("1");
    expect(sessions.send("1", { type: "plan" })).toBe(true);
    expect(sessions.connectTab("1", "port")).toBe(true);
    expect(last().posted).toEqual([{ msg: { type: "plan" } }, { msg: { type: "tab" }, transfer: ["port"] }]);
    expect(lists.at(-1)).toMatchObject([{ state: "running" }]);
  });

  it("numbers the sessions of one name after the first, until their names differ (SS12)", async () => {
    const { sessions, last } = setup();
    for (const cwd of ["/work/a", "/work/a", "/work/b"]) {
      const started = sessions.start(cwd, null);
      last().ready();
      await started;
    }
    const names = () => sessions.list().map(nameOf);
    expect(names()).toEqual(["a", "a (2)", "b"]);
    sessions.describe("3", "Fix sheet height");
    sessions.describe("2", "Fix sheet height");
    expect(names()).toEqual(["a", "Fix sheet height", "Fix sheet height (2)"]);
  });

  it("says something to a running session only, with who says it", async () => {
    const { sessions, last } = setup();
    const by = { who: "coordinator", label: "brief" } as const;
    const started = sessions.start("/work/a", null);
    expect(sessions.say("1", "Fix the date filter.", by)).toBe(false);
    last().ready();
    await started;
    expect(sessions.say("1", "Fix the date filter.", by)).toBe(true);
    expect(sessions.say("9", "Fix the date filter.", by)).toBe(false);
    expect(last().posted).toEqual([{ msg: { type: "say", text: "Fix the date filter.", by } }]);
  });

  it("parses HostMsg once per message, reports badMessage for malformed payloads, and drops stale-child messages", async () => {
    const { sessions, forked, exited, messages, badMessages } = setup();
    const started = sessions.start("/work/a", null);
    const first = forked[0] as FakeProcess;
    expect(first.listenerCount("message")).toBe(1);
    first.ready();
    await started;

    first.emit("message", { type: "turn" });
    first.emit("message", { type: "spent", usd: "lots" });
    first.emit("message", "not-a-msg");
    expect(messages).toEqual([
      ["1", { type: "ready" }],
      ["1", { type: "turn" }],
    ]);
    expect(badMessages).toEqual([
      ["1", { type: "spent", usd: "lots" }],
      ["1", "not-a-msg"],
    ]);

    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    const second = forked[1] as FakeProcess;
    second.ready();
    await restarted;

    // Late valid and invalid messages and exit from the replaced child are dropped silently.
    first.emit("message", { type: "idle" });
    first.emit("message", { type: "session", id: "stale-id" });
    first.emit("message", "stale-bad");
    const exitedBefore = exited.length;
    first.exit(0);
    expect(exited).toHaveLength(exitedBefore);
    expect(messages).toEqual([
      ["1", { type: "ready" }],
      ["1", { type: "turn" }],
      ["1", { type: "ready" }],
    ]);
    expect(badMessages).toHaveLength(2);
    expect(sessions.claudeSession("1")).toBeNull();
  });

  it("notifies exited when an active host stops, restarts, archives or dies", async () => {
    const { sessions, forked, exited } = setup();
    const a = sessions.start("/work/a", null);
    forked[0]?.ready();
    await a;
    await sessions.stop("1");
    expect(exited).toEqual(["1"]);

    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    forked[1]?.ready();
    await restarted;
    forked[1]?.exit(134);
    expect(exited).toEqual(["1", "1"]);

    const b = sessions.start("/work/b", null);
    forked[2]?.ready();
    await b;
    await sessions.archive("2");
    expect(exited).toEqual(["1", "1", "2"]);
  });

  it("runs several sessions side by side", async () => {
    const { sessions, forked } = setup();
    const a = sessions.start("/work/a", null);
    const b = sessions.start("/work/b", null);
    for (const p of forked) p.ready();
    expect([await a, await b]).toEqual(["1", "2"]);
    expect(sessions.send("1", { type: "plan" })).toBe(true);
    expect(sessions.send("2", { type: "plan" })).toBe(true);
    expect(forked[0]?.posted).toEqual([{ msg: { type: "plan" } }]);
    expect(forked[1]?.posted).toEqual([{ msg: { type: "plan" } }]);
    expect(sessions.list().map((s) => s.cwd)).toEqual(["/work/a", "/work/b"]);
  });

  it("fails start with the process's stderr when it ends before it is ready", async () => {
    const { sessions, last, died } = setup();
    const started = sessions.start("/work/a", null);
    last().stderr.write("no token\n");
    await new Promise((r) => setImmediate(r));
    last().exit(1);
    await expect(started).rejects.toThrow("no token");
    expect(sessions.list()).toMatchObject([{ state: "stopped", exitCode: 1, error: "no token" }]);
    expect(died).toEqual([]);
  });

  it("fails start when the process can't be forked", async () => {
    const sessions = new Sessions(
      () => {
        throw new Error("vc is not built");
      },
      { forked: () => {}, changed: () => {}, died: () => {} },
      {
        isTeammates: () => false,
        mayRead: () => true,
        reviewContext: () => null,
        branchOf: () => null,
        branchNews: async () => null,
      },
    );
    await expect(sessions.start("/work/a", null)).rejects.toThrow("vc is not built");
    expect(sessions.list()).toMatchObject([{ state: "stopped", error: "vc is not built" }]);
  });

  it("keeps a stopped session in the list, without an error", async () => {
    const { sessions, last, died } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    await sessions.stop("1");
    expect(last().killed).toBe(true);
    expect(sessions.list()).toEqual([
      {
        id: "1",
        cwd: "/work/a",
        state: "stopped",
        startedAt: expect.any(Number),
        stoppedAt: expect.any(Number),
        activeAt: expect.any(Number),
        exitCode: 0,
        link: expect.any(String),
      },
    ]);
    expect(sessions.send("1", { type: "plan" })).toBe(false);
    expect(sessions.connectTab("1", "port")).toBe(false);
    expect(died).toEqual([]);
  });

  it("restarts a session in the same folder under the same id", async () => {
    const { sessions, forked } = setup();
    const started = sessions.start("/work/a", null);
    forked[0]?.ready();
    await started;
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    expect(forked).toHaveLength(2);
    forked[1]?.ready();
    await restarted;
    expect(forked[0]?.killed).toBe(true);
    expect(sessions.list()).toMatchObject([{ id: "1", cwd: "/work/a", state: "running" }]);
    expect(sessions.send("1", { type: "plan" })).toBe(true);
    expect(forked[0]?.posted).toEqual([]);
    expect(forked[1]?.posted).toEqual([{ msg: { type: "plan" } }]);
  });

  it("reports a running session whose process dies", async () => {
    const { sessions, last, died } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    last().stderr.write("out of memory\n");
    await new Promise((r) => setImmediate(r));
    last().exit(134);
    expect(died).toMatchObject([{ id: "1", state: "stopped", exitCode: 134, error: "out of memory" }]);
  });

  it("says a session ended when its process says nothing, and brings it back at the next launch until you stop it", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    last().exit(134);
    expect(sessions.list()).toMatchObject([{ error: "The session ended unexpectedly (exit code 134)" }]);
    expect(sessions.openIds()).toEqual(["1"]);
    const told = lists.length;
    await sessions.stop("1");
    expect(sessions.openIds()).toEqual([]);
    expect(lists).toHaveLength(told + 1);
  });

  it("notes that Claude Code ended in a running session, not that a turn of it broke, until it is started again once", async () => {
    const { sessions, forked, last } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    last().emit("message", { type: "failed", error: "API Error: 529", tries: 3, gone: false });
    expect(sessions.list()[0]).not.toHaveProperty("stoppedAt");
    last().emit("message", { type: "failed", error: "claude exited with code 137", tries: 1, gone: true });
    expect(sessions.list()).toMatchObject([
      { state: "running", error: "claude exited with code 137", stoppedAt: expect.any(Number) },
    ]);
    // Two presses, the second while the first waits for the old process.
    const again = [sessions.ensureRunning("1"), sessions.restart("1")];
    await new Promise((r) => setImmediate(r));
    last().ready();
    await Promise.all(again);
    expect(forked).toHaveLength(2);
    expect(sessions.list()[0]).not.toHaveProperty("stoppedAt");
    expect(sessions.list()[0]).not.toHaveProperty("error");
  });

  it("restarts a session that died with its conversation where it was, in the mode it started with and on the user's own model", async () => {
    const { sessions, last, starts } = setup();
    const started = sessions.start("/work/a", "plan", null, null, "sonnet");
    last().ready();
    await started;
    last().emit("message", { type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    last().exit(134);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(starts).toEqual([
      {
        resume: null,
        mode: "plan",
        model: "sonnet",
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      },
      {
        resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
        mode: "plan",
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      },
    ]);
    expect(sessions.list()).toMatchObject([{ id: "1", state: "running" }]);
    expect(sessions.open()).toMatchObject([{ mode: "plan", model: null }]);
  });

  it("starts afresh after a rewind to before the first message, not from the session it copied", async () => {
    const { sessions, last, starts } = setup();
    const forked = sessions.continueFrom("/work/a", "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
    last().ready();
    await forked;
    last().emit("message", { type: "session", id: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    last().emit("message", { type: "session", id: null });
    last().exit(134);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(starts.at(-1)).toMatchObject({ resume: null, from: null });
  });

  it("lists the open sessions with the Claude Code session each goes on with, and says when that changes", async () => {
    const { sessions, forked, lists } = setup();
    const a = sessions.start("/work/a", "plan");
    const b = sessions.start("/work/b", null, "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
    for (const p of forked) p.ready();
    await Promise.all([a, b]);
    const seen = lists.length;
    forked[0]?.emit("message", { type: "session", id: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    expect(lists.length).toBe(seen + 1);
    await sessions.stop("2");
    expect(sessions.open()).toEqual([
      {
        cwd: "/work/a",
        resume: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
        mode: "plan",
        model: null,
        title: null,
        handoff: null,
        done: false,
        doneAt: null,
        doneByClaude: null,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: null,
        coordinator: null,
        startedBy: null,
        startedIn: null,
        folders: [],
        begunAt: null,
        queued: null,
        turns: 0,
        tokens: 0,
        wakes: 0,
        link: expect.any(String),
        lookedAt: null,
        passedOn: null,
        cut: false,
        cutBeside: false,
        brief: null,
        firstMessage: null,
        activeAt: expect.any(Number),
      },
    ]);
  });

  it("says which Claude Code session a session goes on with, once it has one", async () => {
    const { sessions, last } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    expect(sessions.claudeSession("1")).toBeNull();
    last().emit("message", { type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    expect(sessions.claudeSession("1")).toBe("0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
  });

  it("starts a session that goes on with a Claude Code session", async () => {
    const { sessions, last, starts } = setup();
    const started = sessions.start("/work/a", null, "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
    last().ready();
    await started;
    expect(starts).toEqual([
      {
        resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
        mode: null,
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      },
    ]);
  });

  it("reopens a Claude Code session in the session already going on with it, starting that again if it stopped", async () => {
    const { sessions, forked, last, starts } = setup();
    const claude = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    const first = sessions.reopen("/work/a", claude);
    last().ready();
    expect(await first).toBe("1");
    // Open already: the same session, no new process.
    expect(await sessions.reopen("/work/a", claude)).toBe("1");
    expect(forked).toHaveLength(1);
    await sessions.stop("1");
    const again = sessions.reopen("/work/a", claude);
    await new Promise((r) => setImmediate(r));
    last().ready();
    expect(await again).toBe("1");
    expect(starts).toEqual([
      {
        resume: claude,
        mode: null,
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      },
      {
        resume: claude,
        mode: null,
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      },
    ]);
    expect(sessions.list()).toMatchObject([{ id: "1", state: "running" }]);
  });

  it("continues from a past session in a new one, and restarts that one as itself once it has its own", async () => {
    const { sessions, last, starts } = setup();
    const past = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    const own = "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    const started = sessions.continueFrom("/work/a", past);
    last().ready();
    expect(await started).toBe("1");
    last().emit("message", { type: "session", id: own });
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(starts).toEqual([
      {
        resume: null,
        mode: null,
        model: null,
        from: past,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      },
      {
        resume: own,
        mode: null,
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      },
    ]);
  });

  it("names a session, keeps the name across restarts and launches, and gives the folder's back for a blank one", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null, null, "Fix the login");
    last().ready();
    await started;
    expect(sessions.list()).toMatchObject([{ id: "1", title: "Fix the login" }]);
    sessions.rename("1", "  Payments  ");
    expect(lists.at(-1)).toMatchObject([{ title: "Payments" }]);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(sessions.list()).toMatchObject([{ state: "running", title: "Payments" }]);
    expect(sessions.open()).toEqual([
      {
        cwd: "/work/a",
        resume: null,
        mode: null,
        model: null,
        title: "Payments",
        handoff: null,
        done: false,
        doneAt: null,
        doneByClaude: null,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: null,
        coordinator: null,
        startedBy: null,
        startedIn: null,
        folders: [],
        begunAt: null,
        queued: null,
        turns: 0,
        tokens: 0,
        wakes: 0,
        link: expect.any(String),
        lookedAt: null,
        passedOn: null,
        cut: false,
        cutBeside: false,
        brief: null,
        firstMessage: null,
        activeAt: expect.any(Number),
      },
    ]);
    sessions.rename("1", " ");
    expect(sessions.list()[0]).not.toHaveProperty("title");
    expect(sessions.open()).toMatchObject([{ title: null }]);
  });

  it("keeps when a session was last active, a turn that starts or ends in it, across restarts and launches", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1000);
    const { sessions, last } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    const at = () => sessions.list()[0]?.activeAt;
    expect(at()).toBe(1000);
    vi.setSystemTime(2000);
    // A host that connects says it is idle, though nothing ran.
    last().emit("message", { type: "idle" });
    expect(at()).toBe(1000);
    last().emit("message", { type: "turn" });
    expect(at()).toBe(2000);
    vi.setSystemTime(3000);
    last().emit("message", { type: "idle" });
    expect(at()).toBe(3000);
    vi.setSystemTime(4000);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(at()).toBe(3000);
    // A process that dies in a turn ends it.
    last().emit("message", { type: "turn" });
    vi.setSystemTime(5000);
    last().emit("exit", 1);
    expect(at()).toBe(5000);
    const next = setup();
    next.sessions.bringBack(sessions.open());
    expect(next.sessions.list()).toMatchObject([{ activeAt: 5000 }]);
    // One saved before it was kept has none until its next turn.
    const older = setup();
    older.sessions.bringBack(sessions.open().map((s) => ({ ...s, activeAt: null })));
    expect(older.sessions.list()[0]).not.toHaveProperty("activeAt");
  });

  it("marks a session done and not done, keeping the mark across restarts and launches", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    expect(sessions.list()[0]).not.toHaveProperty("done");
    sessions.markDone("1", true);
    expect(lists.at(-1)).toMatchObject([{ done: true }]);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(sessions.list()).toMatchObject([{ state: "running", done: true }]);
    const saved = sessions.open();
    expect(saved).toMatchObject([{ done: true }]);
    // The next launch, from what this one saved.
    const next = setup();
    const [back] = next.sessions.bringBack(saved);
    next.last().ready();
    await back?.ready;
    expect(next.sessions.list()).toMatchObject([{ state: "running", done: true }]);
    next.sessions.markDone("1", false);
    expect(next.sessions.list()[0]).not.toHaveProperty("done");
    expect(next.sessions.open()).toMatchObject([{ done: false }]);
    expect(() => sessions.markDone("9", true)).toThrow("No session 9");
  });

  it("gives each session a name that no other session gets, also in the next launch", async () => {
    const { sessions, last } = setup();
    for (const cwd of ["/work/a", "/work/b"]) {
      const started = sessions.start(cwd, null);
      last().ready();
      await started;
    }
    const [a, b] = [sessions.linkOf("1"), sessions.linkOf("2")];
    expect(b).not.toBe(a);
    expect(sessions.list()).toMatchObject([{ link: a }, { link: b }]);
    // Archived, the first one's id goes to the second at the next launch, and its name to none.
    await sessions.archive("1");
    const next = setup();
    next.sessions.bringBack(sessions.open());
    expect(next.sessions.list()).toMatchObject([{ id: "1", cwd: "/work/b", link: b }]);
    expect(next.sessions.linkOf("1")).toBe(b);
  });

  it("counts how often a coordinator was woken, also across launches, and not the brief of its session", async () => {
    const { sessions, last } = setup();
    const picks = { mode: null, model: null };
    const started = sessions.start("/work/a", null, null, null, null, null, null, picks);
    last().ready();
    await started;
    expect(sessions.list()[0]).not.toHaveProperty("wakes");
    last().emit("message", { type: "said" });
    last().emit("message", { type: "said" });
    const lane = sessions.startFor("1", "/work/b", "#4211", "Fix it.");
    last().ready();
    await lane;
    last().emit("message", { type: "said" });
    expect(sessions.list()).toMatchObject([{ wakes: 2 }, { id: "2" }]);
    expect(sessions.list()[1]).not.toHaveProperty("wakes");
    const next = setup();
    next.sessions.bringBack(sessions.open());
    expect(next.sessions.list()).toMatchObject([{ wakes: 2 }, { id: "2" }]);
  });

  it("has it saved as Claude's turn starts and ends so a launch knows what was cut off", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    last().ready();
    await started;
    last().emit("message", { type: "work" });
    const lane = sessions.startFor("1", "/work/b", "#4211", "Fix it.");
    last().ready();
    await lane;
    // The coordinator itself: its turn, with a card of its own open, can be cut off too.
    expect(sessions.open().map((s) => s.cut)).toEqual([true, false]);
    /** What a save has when main is told of a change, and null when it isn't told. */
    const saves = (type: string, more = {}) => {
      const before = lists.length;
      last().emit("message", { type, ...more });
      return lists.length === before ? null : sessions.open().map((s) => s.cut);
    };
    expect(saves("work")).toEqual([true, true]);
    expect(saves("idle")).toEqual([true, false]);
    // A command of yours.
    saves("turn");
    expect(sessions.open()[1]?.cut).toBe(false);
    const yours = sessions.start("/work/c", null);
    last().ready();
    await yours;
    expect(saves("work")?.at(-1)).toBe(true);
    expect(saves("idle")?.at(-1)).toBe(false);
    // A subagent that works on after the turn goes with MoonVane too.
    expect(saves("background", { running: true })?.at(-1)).toBe(true);
    expect(sessions.open()[2]).toMatchObject({ cut: true, cutBeside: true });
    const next = setup();
    next.sessions.bringBack(sessions.open(), "quit");
    expect(next.sessions.list()[2]).toMatchObject({ cut: "quit", cutBeside: true });
    // Over again, with nothing else that changed, it is saved too.
    expect(saves("background", { running: false })?.at(-1)).toBe(false);
  });

  it("says how MoonVane closed in the middle of a turn until Claude has work again, also when it closes once more", async () => {
    const before = setup();
    const start = before.sessions.start("/work/a", null);
    before.last().ready();
    await start;
    before.last().emit("message", { type: "work" });
    const { sessions, last } = setup();
    const back = sessions.bringBack(before.sessions.open(), "quit");
    last().ready();
    await back[0]?.ready;
    expect(sessions.list()[0]).toMatchObject({ cut: "quit" });
    // A crash later on didn't cut that turn off.
    const third = setup();
    third.sessions.bringBack(sessions.open(), "crash");
    expect(third.sessions.list()[0]).toMatchObject({ cut: "quit" });
    last().emit("message", { type: "work" });
    expect(sessions.list()[0]).not.toHaveProperty("cut");
  });

  it("keeps what Claude asks in the chat until it is answered, or a new process says it again", async () => {
    const { sessions, last } = setup();
    const started = sessions.start("/work", null);
    last().ready();
    await started;
    const asked = { question: "Which one?", at: 7 };
    last().emit("message", { type: "asked", asked });
    expect(sessions.list()).toMatchObject([{ asked }]);
    last().emit("message", { type: "asked", asked: null });
    expect(sessions.list()[0]).not.toHaveProperty("asked");
    last().emit("message", { type: "asked", asked });
    const again = sessions.restart("1");
    last().emit("exit", 0);
    await vi.waitFor(() => expect(sessions.list()[0]?.state).toBe("starting"));
    expect(sessions.list()[0]).not.toHaveProperty("asked");
    last().ready();
    await again;
    // It reads the time from the history, which isn't the one it asked at.
    last().emit("message", { type: "asked", asked: { ...asked, at: 9 } });
    expect(sessions.list()).toMatchObject([{ asked }]);
    last().emit("message", { type: "asked", asked: null });
    last().emit("message", { type: "asked", asked: { ...asked, at: 11 } });
    expect(sessions.list()).toMatchObject([{ asked: { ...asked, at: 11 } }]);
    last().emit("message", { type: "turn" });
    last().emit("message", { type: "asked", asked: { ...asked, at: 13 } });
    expect(sessions.list()).toMatchObject([{ asked: { ...asked, at: 13 } }]);
  });

  describe("marking a session done because Claude said so", () => {
    /** A running session whose turn ended after Claude said its work is finished. */
    async function finished() {
      const all = setup();
      const started = all.sessions.start("/work", null);
      all.last().ready();
      await started;
      const say = (type: "work" | "turn" | "idle" | "work-done") => all.last().emit("message", { type });
      say("work");
      say("turn");
      say("work-done");
      return { ...all, say, marks: () => all.sessions.list().map((s) => [s.done, typeof s.doneByClaude]) };
    }
    const none = () => false;
    const yes = [[true, "number"]];
    const no = [[undefined, "undefined"]];

    it("waits for the turn's end, for what waits on you, and for the folder to be committed and pushed", async () => {
      const { sessions, say, marks } = await finished();
      sessions.markFinished(none);
      expect(marks()).toEqual(no);
      say("idle");
      sessions.markFinished((id) => id === "1");
      expect(marks()).toEqual(no);
      for (const left of [{ files: 0, commits: 1 }, null]) {
        sessions.noteWorkLeft("/work", left);
        sessions.markFinished(none);
        expect(marks()).toEqual(no);
      }
      sessions.noteWorkLeft("/work", { files: 0, commits: 0 });
      sessions.markFinished(none);
      expect(marks()).toEqual(yes);
    });

    describe("again, after one more thing it was told", () => {
      /** A coordinator's session that said its work is done, with `files` left to commit. */
      async function doneOnce(files = 0) {
        const { sessions, last, gone } = setup();
        const co = sessions.start("/work", null, null, null, null, null, null, { mode: null, model: null });
        last().ready();
        const started = sessions.startFor(await co, "/work/a", "#4211 Date filter", "Fix it.");
        last().ready();
        const id = await started;
        const child = last();
        const say = (...types: ("work" | "turn" | "idle" | "work-done" | "interrupted")[]) => {
          for (const type of types) child.emit("message", { type });
        };
        const settle = (left = 0) => {
          sessions.noteWorkLeft("/work/a", { files: left, commits: 2 });
          sessions.markFinished(none);
          return sessions.list().find((s) => s.id === id);
        };
        say("work", "turn", "work-done", "idle");
        settle(files);
        return { sessions, id, child, say, settle, gone };
      }

      it("is done again once that turn ends with all committed", async () => {
        const { say, settle } = await doneOnce();
        say("work", "turn");
        expect(settle()?.done).toBeUndefined();
        say("idle");
        expect(settle(1)?.done).toBeUndefined();
        expect(settle()).toMatchObject({ done: true, doneAgain: true, doneByClaude: expect.any(Number) });
        // Said once more, it is done as the first time.
        say("work", "turn", "work-done", "idle");
        expect(settle()).not.toHaveProperty("doneAgain");
      });

      it("says that only its files keep it from being done, once its work is finished", async () => {
        const { child, say, settle } = await doneOnce(2);
        expect(settle(2)).toMatchObject({ finished: true });
        child.emit("message", { type: "background", running: true });
        expect(settle(2)).not.toHaveProperty("finished");
        child.emit("message", { type: "background", running: false });
        say("work", "turn");
        expect(settle(2)).not.toHaveProperty("finished");
        say("idle");
        expect(settle(2)).toMatchObject({ finished: true });
        expect(settle()).not.toHaveProperty("finished");
      });

      it("doesn't say so at the turn's end, before what that turn asks was heard", async () => {
        const { sessions, id, child, say, settle } = await doneOnce(2);
        const its = () => sessions.list().find((s) => s.id === id);
        say("work", "turn", "idle");
        expect(its()).not.toHaveProperty("finished");
        child.emit("message", { type: "asked", asked: { question: "Both?", at: 1 } });
        expect(settle(2)).not.toHaveProperty("finished");
      });

      it("isn't done once its folder is gone with what wasn't committed", async () => {
        const { sessions, id, settle, gone } = await doneOnce(2);
        sessions.noteBranch("/work/a", { name: "lanes/a", pushed: false });
        gone.add("/work/a");
        // A folder that isn't there reads as one with nothing left, on no branch.
        sessions.noteBranch("/work/a", null);
        expect(settle()?.done).toBeUndefined();
        expect(sessions.list().find((s) => s.id === id)).toMatchObject({
          ...{ workLeft: { files: 2 }, branch: { name: "lanes/a" } },
        });
      });

      it("works in its folder while something it started runs there, until its process ends", async () => {
        const { sessions, child } = await doneOnce(2);
        child.emit("message", { type: "background", running: true });
        expect(sessions.worksIn("/work/a")).toBe(true);
        child.emit("exit", 1);
        expect(sessions.worksIn("/work/a")).toBe(false);
      });

      it("counts also when it was told to commit what held its mark back", async () => {
        const { say, settle } = await doneOnce(2);
        say("work", "turn", "idle");
        expect(settle()).toMatchObject({ done: true, doneAgain: true });
      });

      it("isn't while it asks something, nor after a turn that was stopped", async () => {
        const { child, say, settle } = await doneOnce();
        say("work", "turn");
        child.emit("message", { type: "asked", asked: { question: "Both?", at: 1 } });
        say("idle");
        expect(settle()?.done).toBeUndefined();
        say("work", "turn", "interrupted", "idle");
        child.emit("message", { type: "asked", asked: null });
        expect(settle()?.done).toBeUndefined();
      });

      it("isn't when you took back what it was told", async () => {
        const { sessions, id, say, settle } = await doneOnce();
        say("work", "turn", "idle");
        // The turn in which it is told so.
        say("work", "turn");
        sessions.waitsForWord(id);
        say("idle");
        expect(settle()?.done).toBeUndefined();
      });

      it("goes on after a stopped turn, and is done again once that turn ends well", async () => {
        const { say, settle } = await doneOnce();
        say("work", "turn", "interrupted", "idle");
        expect(settle()?.done).toBeUndefined();
        say("work", "turn", "idle");
        expect(settle()).toMatchObject({ doneAgain: true });
      });

      it("isn't while it reported something left, or something it started still runs", async () => {
        const { child, say, settle } = await doneOnce();
        say("work", "turn");
        child.emit("message", { type: "report", done: "Tried.", left: "The conflict in the lockfile", learned: "" });
        say("idle");
        expect(settle()?.done).toBeUndefined();
        // Its newest report counts, also with "nothing" as a word.
        say("work", "turn");
        child.emit("message", { type: "report", done: "Tried.", left: "The lockfile", learned: "" });
        child.emit("message", { type: "report", done: "Fixed it.", left: "Nothing.", learned: "" });
        say("idle");
        expect(settle()).toMatchObject({ doneAgain: true });
        say("work", "turn");
        child.emit("message", { type: "background", running: true });
        say("idle");
        expect(settle()?.done).toBeUndefined();
        child.emit("message", { type: "background", running: false });
        expect(settle()).toMatchObject({ doneAgain: true });
      });

      it("is done again after a relaunch in the middle of that turn, once it has gone on", async () => {
        const { sessions, say } = await doneOnce();
        say("work", "turn");
        const saved = sessions.open();
        expect(saved[1]).toMatchObject({ done: false, wasDone: true });
        const next = setup();
        const back = next.sessions.bringBack(saved);
        for (const child of next.forked) child.ready();
        await Promise.all(back.map((b) => b.ready));
        const its = () => next.sessions.list()[1];
        const settle = () => {
          next.sessions.noteWorkLeft("/work/a", { files: 0, commits: 2 });
          next.sessions.markFinished(none);
        };
        settle();
        expect(its()?.done).toBeUndefined();
        for (const type of ["work", "turn", "idle"]) next.last().emit("message", { type });
        settle();
        expect(its()).toMatchObject({ done: true, doneAgain: true });
      });

      it("counts for one you marked done, from when Claude gets the message that opened it", async () => {
        const { sessions, id, child, say, settle } = await doneOnce();
        sessions.markDone(id, true);
        say("work", "turn");
        sessions.openAgain(id, "d1");
        expect(sessions.list().find((s) => s.id === id)?.done).toBeUndefined();
        // The turn before it was stopped, and the message waits for its own.
        say("interrupted", "idle");
        expect(settle()?.done).toBeUndefined();
        say("work", "turn");
        child.emit("message", { type: "said", id: "d1" });
        say("idle");
        expect(settle()).toMatchObject({ done: true, doneAgain: true });
      });

      it("has your mark back when Claude never gets that message", async () => {
        const { sessions, id, child } = await doneOnce();
        sessions.markDone(id, true);
        const its = () => sessions.list().find((s) => s.id === id);
        const { doneAt } = its() ?? {};
        sessions.openAgain(id, "d1");
        expect(sessions.open()[1]).toMatchObject({ done: true, doneAt });
        child.emit("message", { type: "withdrawn", id: "d1" });
        expect(its()).toMatchObject({ done: true, doneAt });
        sessions.openAgain(id, "d2");
        expect(sessions.openedFrom(id)).toBe(doneAt);
        child.emit("message", { type: "failed", error: "Gone", tries: 1, gone: true });
        expect(its()).toMatchObject({ done: true, doneAt, unheard: ["d2"] });
        expect(sessions.openedFrom(id)).toBeUndefined();
      });

      it("has your mark back only once none of the messages it was sent is on its way", async () => {
        const { sessions, id, child } = await doneOnce();
        sessions.markDone(id, true);
        const its = () => sessions.list().find((s) => s.id === id);
        sessions.openAgain(id, "d1");
        sessions.openAgain(id, "d2");
        child.emit("message", { type: "withdrawn", id: "d1" });
        expect(its()).not.toHaveProperty("done");
        child.emit("message", { type: "withdrawn", id: "d2" });
        expect(its()?.done).toBe(true);
        expect(its()).not.toHaveProperty("unheard");
      });

      it("has your mark back when its process ends with that message in it", async () => {
        const { sessions, id } = await doneOnce();
        sessions.markDone(id, true);
        sessions.openAgain(id, "d1");
        await sessions.stop(id);
        expect(sessions.list().find((s) => s.id === id)).toMatchObject({ done: true, unheard: ["d1"] });
      });

      it("takes a mark of yours from before MoonVane kept its time as made now", async () => {
        const { sessions, id } = await doneOnce();
        sessions.markDone(id, true);
        const saved = sessions.open().map((s) => ({ ...s, doneAt: null }));
        const next = setup();
        next.sessions.bringBack(saved);
        expect(next.sessions.list()[1]).toMatchObject({ done: true, doneAt: expect.any(Number) });
      });

      it("isn't in a session of your own", async () => {
        const { sessions, say, marks } = await finished();
        say("idle");
        sessions.noteWorkLeft("/work", { files: 0, commits: 0 });
        sessions.markFinished(none);
        expect(marks()).toEqual(yes);
        for (const type of ["work", "turn", "idle"] as const) say(type);
        sessions.markFinished(none);
        expect(marks()).toEqual(no);
      });
    });

    it("doesn't wait for the push of a session a coordinator started, which is yours, but for all to be committed", async () => {
      const { sessions, last, forked } = setup();
      const both = (left: Parameters<typeof sessions.noteWorkLeft>[1]) => {
        for (const cwd of ["/work/a", "/work/b"]) sessions.noteWorkLeft(cwd, left);
        sessions.markFinished(none);
      };
      const co = sessions.start("/work", null, null, null, null, null, null, { mode: null, model: null });
      last().ready();
      const coordinator = await co;
      const started = sessions.startFor(coordinator, "/work/a", "#4211 Date filter", "Fix it.");
      last().ready();
      const id = await started;
      const own = sessions.start("/work/b", null);
      last().ready();
      await own;
      for (const child of forked.slice(1))
        for (const type of ["work", "turn", "work-done", "idle"]) child.emit("message", { type });
      const done = () => sessions.list().filter((s) => s.done);
      both({ files: 1, commits: 2 });
      expect(done()).toEqual([]);
      both(null);
      expect(done()).toEqual([]);
      both({ files: 0, commits: 2 });
      expect(done()).toMatchObject([{ id }]);
      // The row goes on saying what isn't pushed.
      expect(sessions.list()[1]).toMatchObject({ workLeft: { files: 0, commits: 2 } });
    });

    it("leaves a session alone when Claude said nothing, or went on working since", async () => {
      const { sessions, say, marks } = await finished();
      // Sent into the turn after Claude's word.
      say("work");
      say("idle");
      sessions.markFinished(none);
      expect(marks()).toEqual(no);
    });

    it("keeps Claude's word and the mark through a command you run yourself", async () => {
      const { sessions, say, marks } = await finished();
      say("idle");
      sessions.noteWorkLeft("/work", { files: 0, commits: 1 });
      say("turn");
      sessions.noteWorkLeft("/work", { files: 0, commits: 0 });
      say("idle");
      sessions.markFinished(none);
      expect(marks()).toEqual(yes);
      say("turn");
      expect(marks()).toEqual(yes);
    });

    it("takes the mark off at the next turn, also after a launch, but never your own", async () => {
      const { sessions, say, marks } = await finished();
      say("idle");
      sessions.markFinished(none);
      const saved = sessions.open();
      say("work");
      expect(marks()).toEqual(no);

      const next = setup();
      const [back] = next.sessions.bringBack(saved);
      next.last().ready();
      await back?.ready;
      expect(next.sessions.list()).toMatchObject([{ done: true, doneByClaude: expect.any(Number) }]);
      next.last().emit("message", { type: "work" });
      expect(next.sessions.list()[0]).not.toHaveProperty("done");

      sessions.markDone("1", true);
      say("work");
      say("work-done");
      say("idle");
      sessions.markFinished(none);
      expect(marks()).toEqual([[true, "undefined"]]);
    });

    it("stays not done once you said so", async () => {
      const { sessions, say, marks } = await finished();
      say("idle");
      sessions.markFinished(none);
      sessions.markDone("1", false);
      sessions.markFinished(none);
      expect(marks()).toEqual(no);
    });
  });

  it("says what a session is about once Claude Code names it, telling the window only of a new name", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work/a", null);
    last().ready();
    await started;
    const before = lists.length;
    sessions.describe("1", "Fix sheet height");
    sessions.describe("1", "Fix sheet height");
    sessions.describe("9", "gone");
    expect(lists.length).toBe(before + 1);
    expect(lists.at(-1)).toMatchObject([{ id: "1", task: "Fix sheet height" }]);
    const restarted = sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    expect(sessions.list()).toMatchObject([{ state: "starting", task: "Fix sheet height" }]);
    last().ready();
    await restarted;
  });

  it("archives a session: its process ends and it leaves the list and the sessions a launch brings back", async () => {
    const { sessions, forked, died, lists } = setup();
    const a = sessions.start("/work/a", null);
    const b = sessions.start("/work/b", null);
    for (const p of forked) p.ready();
    await Promise.all([a, b]);
    await sessions.archive("1");
    expect(forked[0]?.killed).toBe(true);
    expect(died).toEqual([]);
    expect(lists.at(-1)).toMatchObject([{ id: "2" }]);
    expect(sessions.list()).toHaveLength(1);
    expect(sessions.open()).toMatchObject([{ cwd: "/work/b" }]);
  });

  it("names the sessions a launch brings back by id, in the same order, leaving out a stopped one", async () => {
    const { sessions, forked } = setup();
    const started = ["/work/a", "/work/b", "/work/c"].map((cwd) => sessions.start(cwd, null));
    for (const p of forked) p.ready();
    await Promise.all(started);
    await sessions.stop("2");
    expect(sessions.open().map((s) => s.cwd)).toEqual(["/work/a", "/work/c"]);
    expect(sessions.openIds()).toEqual(["1", "3"]);
  });

  it("archives a session while it restarts or starts, leaving no process behind and saying why the start ended", async () => {
    const { sessions, forked, last } = setup();
    const a = sessions.start("/work/a", null);
    forked[0]?.ready();
    await a;
    const restarted = sessions.restart("1");
    const archived = sessions.archive("1");
    await archived;
    // Whichever of the two goes on first after the exit, the restart ends and its process with it.
    await expect(restarted).rejects.toThrow(/Session 1 was (archived|stopped before it was ready)/);
    expect(forked.every((p) => p.killed)).toBe(true);
    const b = sessions.start("/work/b", null);
    await sessions.archive("2");
    await expect(b).rejects.toThrow("Session 2 was stopped before it was ready");
    expect(last().killed).toBe(true);
    expect(sessions.list()).toEqual([]);
  });

  it("starts nothing for a restart asked while the session was being archived", async () => {
    const { sessions, forked } = setup();
    const a = sessions.start("/work/a", null);
    forked[0]?.ready();
    await a;
    const archived = sessions.archive("1");
    await expect(sessions.restart("1")).rejects.toThrow("Session 1 was archived");
    await archived;
    expect(forked).toHaveLength(1);
  });

  it("stops a session that doesn't say it is ready in time, and fails its start saying so", async () => {
    vi.useFakeTimers();
    const { sessions, last, died } = setup();
    const started = sessions.start("/work/a", null);
    const failed = expect(started).rejects.toThrow("The session didn't say it was ready within 60 s");
    await vi.advanceTimersByTimeAsync(READY_MS);
    await failed;
    expect(last().killed).toBe(true);
    // A ready that comes too late doesn't bring it back.
    last().ready();
    await vi.advanceTimersByTimeAsync(0);
    expect(sessions.list()).toMatchObject([{ state: "stopped", error: expect.stringContaining("ready within") }]);
    expect(sessions.open()).toEqual([]);
    expect(died).toEqual([]);
  });

  it("stays stopped, and tells nobody, when a process says it is ready after its time but before it exits", async () => {
    vi.useFakeTimers();
    const { sessions, last, messages } = setup();
    const started = sessions.start("/work/a", null);
    const failed = expect(started).rejects.toThrow("ready within");
    // It takes a while to end.
    last().kill = () => true;
    await vi.advanceTimersByTimeAsync(READY_MS);
    await failed;
    last().ready();
    expect(sessions.list()).toMatchObject([{ state: "stopped", error: expect.stringContaining("ready within") }]);
    expect(messages).toEqual([]);
  });

  it("brings back the last launch's sessions without waiting for them, each ready or failing on its own", async () => {
    const { sessions, forked, lists } = setup();
    const saved = ["/work/a", "/work/b", "/work/c"].map((cwd) => ({
      cwd,
      resume: `claude-${cwd}`,
      mode: null,
      model: null,
      title: null,
      handoff: null,
      done: false,
      doneAt: null,
      doneByClaude: null,
      wasDone: false,
      readOnly: false,
      pull: null,
      own: null,
      head: null,
      push: null,
      item: null,
      coordinator: null,
      startedBy: null,
      startedIn: null,
      folders: [],
      begunAt: null,
      queued: null,
      turns: 0,
      tokens: 0,
      wakes: 0,
      link: null,
      lookedAt: null,
      passedOn: null,
      cut: false,
      cutBeside: false,
      brief: null,
      firstMessage: null,
      activeAt: null,
    }));
    const back = sessions.bringBack(saved);
    // One batched changed event for all N restored sessions, not N separate notifications.
    expect(lists).toHaveLength(1);
    expect(lists[0]?.map((s) => s.id)).toEqual(["1", "2", "3"]);
    // At once, while none is ready yet: the window shows them starting.
    expect(back.map((s) => [s.id, s.cwd])).toEqual([
      ["1", "/work/a"],
      ["2", "/work/b"],
      ["3", "/work/c"],
    ]);
    expect(sessions.list().map((s) => s.state)).toEqual(["starting", "starting", "starting"]);
    forked[0]?.ready();
    forked[2]?.exit(1);
    expect(await back[0]?.ready).toBe("1");
    await expect(back[2]?.ready).rejects.toThrow("session host exited (1) before it was ready");
    expect(sessions.list().map((s) => s.state)).toEqual(["running", "starting", "stopped"]);
  });

  it("emits no changed event for an empty bringBack and still finishes the batch when one fork throws", async () => {
    const forked: FakeProcess[] = [];
    const lists: SessionInfo[][] = [];
    const sessions = new Sessions(
      (cwd) => {
        if (cwd === "/work/bad") throw new Error("spawn failed");
        const p = new FakeProcess();
        forked.push(p);
        return p;
      },
      { forked: () => {}, changed: (list) => lists.push(list), died: () => {} },
      {
        isTeammates: () => false,
        mayRead: () => true,
        reviewContext: () => null,
        branchOf: () => null,
        branchNews: async () => null,
      },
    );
    expect(sessions.bringBack([])).toEqual([]);
    expect(lists).toEqual([]);

    const saved = ["/work/a", "/work/bad", "/work/c"].map((cwd) => ({
      cwd,
      resume: null,
      mode: null,
      model: null,
      title: null,
      handoff: null,
      done: false,
      doneAt: null,
      doneByClaude: null,
      wasDone: false,
      readOnly: false,
      pull: null,
      own: null,
      head: null,
      push: null,
      item: null,
      coordinator: null,
      startedBy: null,
      startedIn: null,
      folders: [],
      begunAt: null,
      queued: null,
      turns: 0,
      tokens: 0,
      wakes: 0,
      link: null,
      lookedAt: null,
      passedOn: null,
      cut: false,
      cutBeside: false,
      brief: null,
      firstMessage: null,
      activeAt: null,
    }));
    const back = sessions.bringBack(saved);
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject([
      { id: "1", cwd: "/work/a", state: "starting" },
      { id: "2", cwd: "/work/bad", state: "stopped", error: "spawn failed" },
      { id: "3", cwd: "/work/c", state: "starting" },
    ]);
    forked[0]?.ready();
    forked[1]?.ready();
    expect(await back[0]?.ready).toBe("1");
    await expect(back[1]?.ready).rejects.toThrow("spawn failed");
    expect(await back[2]?.ready).toBe("3");
  });

  it("notes the work left on every session in the folder that can write, also that there is none", async () => {
    const { sessions, forked, lists } = setup();
    const starts = [sessions.start("/work", null), sessions.start("/work", null), sessions.start("/other", null)];
    for (const p of forked) p.ready();
    await Promise.all(starts);
    sessions.noteWorkLeft("/work", { files: 3, commits: 2 });
    const left = () => sessions.list().map((s) => s.workLeft);
    expect(left()).toEqual([{ files: 3, commits: 2 }, { files: 3, commits: 2 }, undefined]);
    // The same again tells no window.
    const told = lists.length;
    sessions.noteWorkLeft("/work", { files: 3, commits: 2 });
    expect(lists).toHaveLength(told);
    sessions.noteWorkLeft("/work", null);
    expect(left()).toEqual([null, null, undefined]);
    sessions.noteWorkLeft("/work", { files: 0, commits: 0 });
    expect(left()).toEqual([{ files: 0, commits: 0 }, { files: 0, commits: 0 }, undefined]);
  });

  it("notes what changed since you looked at a session, and drops it once there is nothing", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work", null);
    last().ready();
    await started;
    sessions.noteSinceLooked("1", { added: 182, removed: 20, turns: 4, at: 5 });
    expect(sessions.list()[0]?.sinceLooked).toEqual({ added: 182, removed: 20, turns: 4, at: 5 });
    // The same again tells no window.
    const told = lists.length;
    sessions.noteSinceLooked("1", { added: 182, removed: 20, turns: 4, at: 5 });
    expect(lists).toHaveLength(told);
    sessions.noteSinceLooked("1", undefined);
    expect(sessions.list()[0]).not.toHaveProperty("sinceLooked");
    expect(lists).toHaveLength(told + 1);
    // A session archived while git counted.
    sessions.noteSinceLooked("9", { added: 1, removed: 0, turns: 1, at: 5 });
  });

  it("notes which sessions a session's work would conflict with, and drops them once there are none", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work", null);
    last().ready();
    await started;
    const clashes = [{ session: "2", files: ["needs-you.ts", "sidebar.ts"] }];
    sessions.noteWouldConflict("1", clashes);
    expect(sessions.list()[0]?.wouldConflict).toEqual(clashes);
    // The same again tells no window.
    const told = lists.length;
    sessions.noteWouldConflict("1", [{ session: "2", files: ["needs-you.ts", "sidebar.ts"] }]);
    expect(lists).toHaveLength(told);
    sessions.noteWouldConflict("1", undefined);
    expect(sessions.list()[0]).not.toHaveProperty("wouldConflict");
    expect(lists).toHaveLength(told + 1);
    // A session archived while git compared.
    sessions.noteWouldConflict("9", clashes);
  });

  it("notes how a done session's work was checked, and forgets it with the mark", async () => {
    const { sessions, last, lists } = setup();
    const started = sessions.start("/work", null);
    last().ready();
    await started;
    const checked = () => sessions.list()[0]?.checked;
    sessions.noteChecked("1", { tests: "none" });
    expect(sessions.list()[0]).not.toHaveProperty("checked");
    sessions.markDone("1", true);
    sessions.noteChecked("1", { tests: "passed", count: 212 });
    expect(checked()).toEqual({ tests: "passed", count: 212 });
    // The same again tells no window.
    const told = lists.length;
    sessions.noteChecked("1", { tests: "passed", count: 212 });
    expect(lists).toHaveLength(told);
    sessions.noteChecked("1", null);
    expect(checked()).toBeNull();
    sessions.markDone("1", false);
    expect(sessions.list()[0]).not.toHaveProperty("checked");
    // A session archived while its transcript was read.
    sessions.noteChecked("9", { tests: "none" });
  });

  it("errors on a session it doesn't know", async () => {
    const { sessions } = setup();
    expect(() => sessions.stop("9")).toThrow("No session 9");
    await expect(sessions.restart("9")).rejects.toThrow("No session 9");
    expect(() => sessions.rename("9", "x")).toThrow("No session 9");
    await expect(sessions.archive("9")).rejects.toThrow("No session 9");
    expect(sessions.send("9", { type: "plan" })).toBe(false);
    expect(sessions.connectTab("9", "port")).toBe(false);
  });
});

describe("starting from a handoff", () => {
  const OLD = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
  /** A handoff from phase 2, written where HO1a writes it. */
  function handoffFile(cwd: string): string {
    const file = join(cwd, "2-to-3.md");
    const outline = {
      goal: "Rewrite checkout.",
      done: "The payment service.",
      decisions: [],
      didntWork: [],
      next: ["Cart summary component"],
      readFirst: ["src/payments/gateway.ts", "src/payments/errors.ts"],
      questions: [],
    };
    const checks = {
      branch: "checkout/payments",
      commit: "a41c9e2",
      uncommitted: 0,
      tokens: 612_000,
      tests: null,
      pull: null,
      own: null,
      head: null,
      push: null,
      item: null,
    };
    writeFileSync(file, handoffMarkdown({ title: "Checkout rewrite", from: 2, to: 3, outline, checks }));
    return file;
  }

  it("starts a fresh session in the same folder whose first message names the handoff and what to read first", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "kladler-from-handoff-"));
    const file = handoffFile(cwd);
    const { sessions, forked, starts } = setup();
    const old = sessions.start(cwd, null, OLD);
    forked[0]?.ready();
    await old;
    const started = startFromHandoff(sessions, file, { cwd, from: OLD }, "acceptEdits", "opus");
    await vi.waitFor(() => expect(forked).toHaveLength(2));
    forked[1]?.ready();
    const { id, message } = await started;
    expect(starts[1]).toMatchObject({ resume: null, mode: "acceptEdits", model: "opus", from: null });
    expect(message).toBe(
      "Go on from the handoff the last phase wrote: read 2-to-3.md first. Then read the files it names:\n\n" +
        "- src/payments/gateway.ts\n- src/payments/errors.ts",
    );
    expect(sessions.list().find((s) => s.id === id)?.handoff).toMatchObject({ file, phase: 2, from: OLD });
    // The session that wrote it goes on as it was.
    expect(sessions.list()[0]).toMatchObject({ id: "1", state: "running" });
    expect(sessions.claudeSession("1")).toBe(OLD);
  });

  it("keeps the work item a session was started from across a restart and into the next launch", async () => {
    const { sessions, last } = setup();
    const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
    const started = sessions.start("/work/a", null, null, null, null, null, item);
    await new Promise((r) => setImmediate(r));
    last().ready();
    const id = await started;
    expect(sessions.list()[0]?.item).toEqual(item);
    const restarted = sessions.restart(id);
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(sessions.list()[0]?.item).toEqual(item);
    expect(sessions.open()).toMatchObject([{ item }]);
  });

  it("starts a coordinator as one on every start, and keeps what its sessions start with into the next launch", async () => {
    const { sessions, forked, last, starts } = setup();
    const coordinator = { mode: "auto" as const, model: "opus" };
    const started = sessions.start("/work/a", null, null, "Coordinator · a", null, null, null, coordinator);
    last().ready();
    const id = await started;
    // Its sessions' picks are never its own.
    expect(starts[0]).toMatchObject({ mode: null, model: null, coordinator: true });
    expect(sessions.list()[0]).toMatchObject({ title: "Coordinator · a", coordinator });
    const restarted = sessions.restart(id);
    await vi.waitFor(() => expect(forked).toHaveLength(2));
    last().ready();
    await restarted;
    const next = setup();
    next.sessions.bringBack(sessions.open());
    expect(next.sessions.list()[0]).toMatchObject({ title: "Coordinator · a", coordinator });
    expect([starts[1]?.coordinator, next.starts[0]?.coordinator]).toEqual([true, true]);
  });

  it("starts a coordinator's session in its picks, and still knows who started it after a restart and a launch", async () => {
    const { sessions, forked, last, starts } = setup();
    const picks = { mode: "auto" as const, model: "opus" };
    void sessions.start("/work/b", null);
    const coordinator = sessions.start("/work/a", null, null, "Coordinator · a", null, null, null, picks);
    for (const p of forked) p.ready();
    const by = await coordinator;
    await expect(sessions.startFor("1", "/trees/a", "Dates", "Fix the dates.")).rejects.toThrow(
      "Session 1 is not a coordinator",
    );
    const started = sessions.startFor(by, "/trees/a", "Dates", "Fix the dates.");
    last().ready();
    const id = await started;
    expect(starts[2]).toMatchObject({ mode: "auto", model: "opus", coordinator: false, startedByCoordinator: true });
    expect(starts.slice(0, 2)).toMatchObject([{ startedByCoordinator: false }, { startedByCoordinator: false }]);
    expect(sessions.list()[2]).toMatchObject({ cwd: "/trees/a", title: "Dates", startedBy: by });
    expect(sessions.list()[2]).not.toHaveProperty("coordinator");
    const restarted = sessions.restart(id);
    await vi.waitFor(() => expect(forked).toHaveLength(4));
    last().ready();
    await restarted;
    expect(starts[3]).toMatchObject({ startedByCoordinator: true });

    // Ids start again at 1 each launch, and the first session doesn't come back: the place in the list says who it was.
    await sessions.stop("1");
    expect(sessions.open()).toMatchObject([{ startedBy: null }, { startedBy: 0 }]);
    const next = setup();
    next.sessions.bringBack(sessions.open());
    expect(next.sessions.list()).toMatchObject([{ id: "1", coordinator: picks }, { startedBy: "1" }]);
    expect(next.starts.map((s) => s.startedByCoordinator)).toEqual([false, true]);
  });

  it("counts a session's turns and tokens, and keeps when its coordinator started it, across a restart and a launch", async () => {
    const { sessions, forked, last } = setup();
    const coordinator = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    last().ready();
    const before = Date.now();
    const started = sessions.startFor(await coordinator, "/trees/a", "Dates", "Fix the dates.");
    last().ready();
    const id = await started;
    const { begunAt } = sessions.list()[1] ?? {};
    expect(begunAt).toBeGreaterThanOrEqual(before);
    expect(sessions.list()[1]).not.toHaveProperty("turns");
    const turn = () => {
      last().emit("message", { type: "turn" });
      last().emit("message", { type: "spent", usd: 0.1, tokens: 1000 });
      last().emit("message", { type: "idle" });
    };
    turn();
    turn();
    const restarted = sessions.restart(id);
    await vi.waitFor(() => expect(forked).toHaveLength(3));
    last().ready();
    await restarted;
    turn();
    expect(sessions.list()[1]).toMatchObject({ begunAt, turns: 3, tokens: 3000 });
    const next = setup();
    next.sessions.bringBack(sessions.open());
    expect(next.sessions.list()[1]).toMatchObject({ begunAt, turns: 3, tokens: 3000 });
    expect(next.sessions.list()[0]).not.toHaveProperty("begunAt");
  });

  it("sends a session its first message as yours at each start until Claude Code keeps its conversation", async () => {
    const { sessions, last } = setup();
    const sent = [{ msg: { type: "write", id: "first", text: "Go on with the export." } }];
    const started = sessions.startWith("/trees/a", "Export", "Go on with the export.");
    // Saved before its process is ready: a quit by then must not lose it.
    expect(sessions.open()).toMatchObject([{ title: "Export", firstMessage: "Go on with the export." }]);
    last().ready();
    await started;
    expect(last().posted).toEqual(sent);

    // MoonVane quit while it waited for you to trust the folder.
    const next = setup();
    next.sessions.bringBack(sessions.open());
    next.last().ready();
    expect(next.last().posted).toEqual(sent);
    next.last().emit("message", { type: "session", id: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    expect(next.sessions.open()).toMatchObject([{ firstMessage: null }]);
    const resumed = next.sessions.restart("1");
    await new Promise((r) => setImmediate(r));
    next.last().ready();
    await resumed;
    expect(next.last().posted).toEqual([]);
  });

  it("says a session its coordinator's brief at each start until Claude Code keeps its conversation", async () => {
    const { sessions, last } = setup();
    const coordinator = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    last().ready();
    const said = [{ msg: { type: "say", text: "Fix the dates.", by: { who: "coordinator", label: "brief" } } }];
    const started = sessions.startFor(await coordinator, "/trees/a", "Dates", "Fix the dates.");
    expect(last().posted).toEqual([]);
    last().emit("exit", 1);
    await expect(started).rejects.toThrow();
    expect(sessions.open()).toMatchObject([{ brief: null }, { brief: "Fix the dates." }]);

    // Its first process never ran, so the next launch says it.
    const next = setup();
    next.sessions.bringBack(sessions.open());
    const p = next.last();
    p.ready();
    expect(p.posted).toEqual(said);
    // Claude Code hadn't begun when that one ended.
    const again = next.sessions.restart("2");
    await new Promise((r) => setImmediate(r));
    next.last().ready();
    await again;
    expect(next.last()).not.toBe(p);
    expect(next.last().posted).toEqual(said);

    next.last().emit("message", { type: "session", id: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    expect(next.sessions.open()).toMatchObject([{ brief: null }, { brief: null }]);
    const resumed = next.sessions.restart("2");
    await new Promise((r) => setImmediate(r));
    next.last().ready();
    await resumed;
    expect(next.last().posted).toEqual([]);
  });

  it("leaves a coordinator's sessions ordinary ones once it is archived", async () => {
    const { sessions, forked, last } = setup();
    const coordinator = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    last().ready();
    const started = sessions.startFor(await coordinator, "/trees/a", "Dates", "Fix the dates.");
    last().ready();
    const id = await started;
    await sessions.archive(await coordinator);
    expect(forked).toHaveLength(2);
    expect(sessions.list()).toMatchObject([{ id, state: "running" }]);
    expect(sessions.list()[0]).not.toHaveProperty("startedBy");
  });

  it("notes the branch on a coordinator's sessions, and takes it off on a detached HEAD", async () => {
    const { sessions, last } = setup();
    const coordinator = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    last().ready();
    void sessions.startFor(await coordinator, "/trees/a", "Dates", "Fix the dates.");
    void sessions.start("/trees/a", null);
    const branch = { name: "lanes/dates", pushed: false };
    sessions.noteBranch("/trees/a", branch);
    expect(sessions.list().map((s) => s.branch)).toEqual([undefined, branch, undefined]);
    sessions.noteBranch("/trees/a", null);
    expect(sessions.list()[1]).not.toHaveProperty("branch");
  });

  describe("in a folder that sessions share (SS8)", () => {
    const main = { name: "main", pushed: true };
    const refunds = { name: "refund-emails", pushed: false };
    /** Two sessions in one folder on main, both begun, and what each was given to know of it. */
    async function two() {
      const { sessions, forked, last } = setup();
      for (const claude of ["0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b", "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b"]) {
        void sessions.start("/work/shop", null);
        last().ready();
        last().emit("message", { type: "session", id: claude });
      }
      sessions.noteBranch("/work/shop", main, { by: null });
      const [cart, refund] = sessions.list();
      if (!cart || !refund) throw new Error("no sessions");
      const told = (at: number) =>
        forked[at]?.posted.flatMap(({ msg }) => (msg.type === "context" ? [msg.text] : [])) ?? [];
      return { sessions, forked, cart, refund: { id: refund.id, name: "Refund emails" }, told };
    }

    it("shows the branch, and tells the other session who switched it until Claude has its next turn", async () => {
      const { sessions, forked, refund, told } = await two();
      expect(sessions.list().map((s) => s.branch)).toEqual([main, main]);
      sessions.noteBranch("/work/shop", refunds, { by: refund });
      const [first, second] = sessions.list();
      expect(first?.switched).toMatchObject({ from: "main", to: "refund-emails", by: "Refund emails" });
      expect(second).not.toHaveProperty("switched");
      expect(told(0)).toEqual([expect.stringContaining('from main to refund-emails by "Refund emails"')]);
      expect(told(1)).toEqual([]);
      sessions.noteBranch("/work/shop", refunds, { by: null });
      expect(told(0)).toHaveLength(1);
      forked[0]?.emit("message", { type: "turn" });
      expect(sessions.list()[0]).not.toHaveProperty("switched");
    });

    it("takes it back when the branch is there again before that, and shows none once a session is alone", async () => {
      const { sessions, refund, told } = await two();
      sessions.noteBranch("/work/shop", refunds, { by: refund });
      sessions.noteBranch("/work/shop", main, { by: null });
      expect(sessions.list()[0]).not.toHaveProperty("switched");
      expect(told(0).at(-1)).toBe("Your working folder is on main again.");
      sessions.noteBranch("/work/shop", null);
      expect(sessions.list()[0]).not.toHaveProperty("branch");
    });

    it("drops what it said once the session switches the branch itself", async () => {
      const { sessions, cart, refund, told } = await two();
      sessions.noteBranch("/work/shop", refunds, { by: refund });
      sessions.noteBranch("/work/shop", main, { by: { id: cart.id, name: "Cart" } });
      expect(sessions.list()[0]).not.toHaveProperty("switched");
      expect(told(0)).toHaveLength(1);
    });

    it("tells of a branch that comes where there was none", async () => {
      const { sessions, refund, told } = await two();
      sessions.noteBranch("/work/shop", null, { by: { id: "1", name: "Cart" } });
      sessions.noteBranch("/work/shop", refunds, { by: refund });
      expect(sessions.list()[0]?.switched).toMatchObject({ from: null, to: "refund-emails" });
      expect(told(0).at(-1)).toContain("from a detached HEAD to refund-emails");
    });

    it("counts two folders of one checkout as side by side", async () => {
      const { sessions, forked, last } = setup();
      const top = mkdtempSync(join(tmpdir(), "moonvane-side-"));
      execFileSync("git", ["init", "-q", top]);
      mkdirSync(join(top, "web"));
      for (const cwd of [top, join(top, "web")]) {
        void sessions.start(cwd, null);
        last().ready();
      }
      expect(sessions.workSideBySide()).toBe(false);
      forked[1]?.emit("message", { type: "turn" });
      expect(sessions.workSideBySide()).toBe(true);
    });
  });

  it("says which folder a session's worktree is of, as of each start, and names its branch", async () => {
    const { sessions, trees, last } = setup();
    const of = { checkout: "/work/web", folder: "/work/web" };
    trees.set("/trees/web/dates", of);
    const started = sessions.start("/trees/web/dates", null);
    last().ready();
    const id = await started;
    const branch = { name: "dates", pushed: false };
    sessions.noteBranch("/trees/web/dates", branch);
    expect(sessions.list()).toMatchObject([{ worktreeOf: of, branch }]);
    // Git no longer lists it as that repository's.
    trees.clear();
    last().emit("exit", 1);
    void sessions.restart(id);
    expect(sessions.list()[0]).not.toHaveProperty("worktreeOf");
  });

  it("ends with why when its worktree can't be read, and the others start", async () => {
    const { sessions, trees, last } = setup();
    trees.get = () => {
      throw new Error("EACCES: .git");
    };
    await expect(sessions.start("/trees/web/dates", null)).rejects.toThrow("EACCES");
    expect(sessions.list()).toMatchObject([{ state: "stopped", error: "EACCES: .git" }]);
    trees.get = () => undefined;
    void sessions.start("/work/web", null);
    last().ready();
    expect(sessions.list()[1]).toMatchObject({ state: "running" });
  });

  it("notes no work left on a coordinator, whose folder other sessions change", () => {
    const { sessions } = setup();
    void sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    void sessions.start("/work/a", null);
    sessions.noteWorkLeft("/work/a", { files: 2, commits: 0 });
    expect(sessions.list().map((s) => s.workLeft)).toEqual([undefined, { files: 2, commits: 0 }]);
  });

  it("keeps the link across a restart and in what the next launch brings back", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "kladler-from-handoff-"));
    const file = handoffFile(cwd);
    const { sessions, forked, last, starts } = setup();
    const started = startFromHandoff(sessions, file, { cwd, from: OLD }, null, null);
    await vi.waitFor(() => expect(forked).toHaveLength(1));
    last().ready();
    const { id } = await started;
    const link = sessions.list()[0]?.handoff;
    last().emit("message", { type: "session", id: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    const restarted = sessions.restart(id);
    await new Promise((r) => setImmediate(r));
    last().ready();
    await restarted;
    expect(starts.at(-1)?.resume).toBe("1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b");
    expect(sessions.list()[0]?.handoff).toEqual(link);
    expect(sessions.open()).toMatchObject([{ resume: "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b", handoff: link }]);
  });
});
