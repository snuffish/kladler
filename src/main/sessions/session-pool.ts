// Runs multiple vc sessions inside one shared Electron utilityProcess (decisions 0030, 0031). Each session keeps its
// own MessageChannelMain data port and stdout/stderr streams; stopping a hung session only SIGKILLs the pool when no
// sibling session runs inside it.

import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { type MainMsg, type PoolMainMsg, poolHostMsgOf } from "@moonvane/core/protocol";
import type { SessionProcess } from "./sessions.js";

/** How long a session has to exit after `stop` before the pool escalates (SIGKILL when sole, else detach). */
export const KILL_MS = 5_000;

export type PoolPort = {
  postMessage(msg: unknown, transfer?: unknown[]): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
  start(): void;
  close(): void;
};

export type PoolProcess = {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  postMessage(msg: PoolMainMsg, transfer?: unknown[]): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

/** Kills a wedged pool process and the processes it started; `cancelled` becomes true if the session exits first. */
export type KillTree = (pid: number, cancelled: () => boolean) => Promise<{ killed: boolean; also: number[] | Error }>;

export type SessionPoolOptions = {
  fork: () => PoolProcess;
  makeChannel: () => { port1: PoolPort; port2: unknown };
  onPoolLog?: (stream: "stdout" | "stderr", chunk: Buffer | string) => void;
  /** The sole active session in the pool ignored stop for `KILL_MS`, so the pool and its descendants got SIGKILL. */
  onKilled?: (sessionId: string, pid: number, also: number[] | Error) => void;
  /** A session ignored stop for `KILL_MS` while siblings still run in the pool, so it was detached without SIGKILL. */
  onHung?: (sessionId: string) => void;
  /** Replaces `ps` + `SIGKILL` in tests so escalation runs without real processes. */
  killTree?: KillTree;
};

class SessionHandle extends EventEmitter implements SessionProcess {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  ended = false;
  stopping = false;
  stopTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly runId: string,
    readonly sessionId: string,
    readonly pool: PoolProcess,
    private port: PoolPort,
    private onKill: (handle: SessionHandle) => boolean,
  ) {
    super();
    this.port.on("message", (e) => {
      if (!this.ended) this.emit("message", e.data);
    });
    this.port.start();
  }

  get pid(): number | undefined {
    return this.pool.pid;
  }

  postMessage(msg: MainMsg, transfer?: unknown[]): void {
    if (this.ended) {
      for (const item of transfer ?? []) {
        if (typeof item === "object" && item !== null && typeof (item as { close?: unknown }).close === "function") {
          (item as { close: () => void }).close();
        }
      }
      return;
    }
    if (transfer) this.port.postMessage(msg, transfer);
    else this.port.postMessage(msg);
  }

  kill(): boolean {
    return this.onKill(this);
  }

  clearStopTimer(): void {
    if (!this.stopTimer) return;
    clearTimeout(this.stopTimer);
    this.stopTimer = null;
  }

  finish(code: number): void {
    if (this.ended) return;
    this.ended = true;
    this.clearStopTimer();
    this.port.close();
    this.stdout.end();
    this.stderr.end();
    this.emit("exit", code);
  }
}

export class SessionPool {
  private pool: PoolProcess | null = null;
  private active = new Map<string, SessionHandle>();
  private nextRunId = 1;

  constructor(private opts: SessionPoolOptions) {}

  spawn(
    sessionId: string,
    cwd: string,
    args: string[],
    trusted: string,
    token?: string,
    planTrusted?: string,
  ): SessionProcess {
    const proc = this.ensurePool();
    // Monotonic per spawn so a restarted session's late log or exit never collides with the new run.
    const runId = String(this.nextRunId++);
    const { port1, port2 } = this.opts.makeChannel();
    const handle = new SessionHandle(runId, sessionId, proc, port1, (h) => this.stopSession(h));
    this.active.set(runId, handle);
    proc.postMessage(
      {
        type: "spawn",
        id: runId,
        cwd,
        args,
        trusted,
        ...(planTrusted !== undefined ? { planTrusted } : {}),
        ...(token !== undefined ? { token } : {}),
      },
      [port2],
    );
    return handle;
  }

  dispose(): void {
    const proc = this.pool;
    this.pool = null;
    if (!proc) return;
    for (const handle of this.active.values()) {
      if (handle.pool === proc) handle.clearStopTimer();
    }
    proc.kill();
  }

  private stopSession(handle: SessionHandle): boolean {
    if (handle.ended) return false;
    if (handle.stopping) return true;
    handle.stopping = true;
    if (this.pool !== handle.pool) {
      this.active.delete(handle.runId);
      queueMicrotask(() => handle.finish(0));
      return true;
    }
    handle.stopTimer = setTimeout(() => {
      void this.escalate(handle);
    }, KILL_MS);
    handle.pool.postMessage({ type: "stop", id: handle.runId });
    return true;
  }

  private hasSiblings(handle: SessionHandle): boolean {
    for (const other of this.active.values()) {
      if (other !== handle && other.pool === handle.pool && !other.ended) return true;
    }
    return false;
  }

  private async escalate(handle: SessionHandle): Promise<void> {
    handle.stopTimer = null;
    if (handle.ended) return;
    const proc = handle.pool;
    if (this.hasSiblings(handle)) {
      this.active.delete(handle.runId);
      this.opts.onHung?.(handle.sessionId);
      handle.finish(1);
      return;
    }
    const pid = proc.pid;
    if (pid === undefined) {
      this.active.delete(handle.runId);
      this.opts.onHung?.(handle.sessionId);
      handle.finish(1);
      return;
    }
    // Retire the wedged pool before async ps so a new session forks a fresh host instead of joining one about to die.
    if (this.pool === proc) this.pool = null;
    const killTree = this.opts.killTree ?? killProcessTree;
    let result: { killed: boolean; also: number[] | Error };
    try {
      result = await killTree(pid, () => handle.ended);
    } catch (err) {
      if (!handle.ended) {
        this.opts.onKilled?.(handle.sessionId, pid, err instanceof Error ? err : new Error(String(err)));
        this.active.delete(handle.runId);
        handle.finish(1);
      }
      return;
    }
    if (result.killed) {
      this.opts.onKilled?.(handle.sessionId, pid, result.also);
      return;
    }
    if (handle.ended) {
      // The session exited cleanly while ps was running; end the retired idle pool so it doesn't linger.
      proc.kill();
      return;
    }
    this.active.delete(handle.runId);
    handle.finish(1);
  }

  private ensurePool(): PoolProcess {
    if (this.pool) return this.pool;
    const proc = this.opts.fork();
    this.pool = proc;
    proc.stdout?.on("data", (d: Buffer | string) => this.opts.onPoolLog?.("stdout", d));
    proc.stderr?.on("data", (d: Buffer | string) => this.opts.onPoolLog?.("stderr", d));
    proc.on("message", (data) => this.onPoolMessage(proc, data));
    proc.on("exit", (code) => this.onPoolExit(proc, code));
    return proc;
  }

  private onPoolMessage(proc: PoolProcess, data: unknown): void {
    const msg = poolHostMsgOf(data);
    if (!msg) return;
    const handle = this.active.get(msg.id);
    if (!handle || handle.pool !== proc) return;
    if (msg.type === "log") {
      const target = msg.stream === "stderr" ? handle.stderr : handle.stdout;
      target.write(msg.text);
      return;
    }
    this.active.delete(msg.id);
    handle.finish(msg.code);
  }

  private onPoolExit(proc: PoolProcess, code: number): void {
    if (this.pool === proc) this.pool = null;
    for (const [id, handle] of this.active) {
      if (handle.pool !== proc) continue;
      this.active.delete(id);
      handle.finish(code);
    }
  }
}

async function killProcessTree(
  pid: number,
  cancelled: () => boolean,
): Promise<{ killed: boolean; also: number[] | Error }> {
  // Listed before the host dies, while they are still its children: SIGKILL skips vc's shutdown, which is what
  // ends Claude Code and the commands it runs, and once orphaned they no longer point back at the host.
  const tree = await descendants(pid).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
  if (cancelled()) return { killed: false, also: [] };
  // Straight after listing, before the host, so a listed pid has little time to exit and go to another process.
  const also = Array.isArray(tree) ? sigkillAll(tree) : tree;
  return { killed: sigkill(pid), also };
}

/** SIGKILL, true if it went; false if the process had already exited. */
function sigkill(pid: number): boolean {
  try {
    process.kill(pid, "SIGKILL");
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw err;
  }
}

/** SIGKILL to each, going on past one that can't be signalled: the pids, or which failed and why. */
function sigkillAll(pids: number[]): number[] | Error {
  const failed: string[] = [];
  for (const p of pids) {
    try {
      sigkill(p);
    } catch (err) {
      failed.push(`${p} (${err instanceof Error ? err.message : String(err)})`);
    }
  }
  return failed.length > 0 ? new Error(`couldn't signal ${failed.join(", ")}`) : pids;
}

/** Every process under `pid`, parents before their children, from `ps`. */
async function descendants(pid: number): Promise<number[]> {
  if (process.platform === "win32") throw new Error("Windows has no ps to list them");
  const table = await new Promise<string>((resolve, reject) =>
    execFile("ps", ["-A", "-o", "pid=,ppid="], (err, out) => (err ? reject(err) : resolve(out))),
  );
  const children = new Map<number, number[]>();
  for (const line of table.split("\n")) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    if (!child || parent === undefined) continue;
    children.set(parent, [...(children.get(parent) ?? []), child]);
  }
  const found: number[] = [];
  const queue = [pid];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const c of children.get(next) ?? []) {
      found.push(c);
      queue.push(c);
    }
  }
  return found;
}
