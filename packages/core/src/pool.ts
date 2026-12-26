import { installStopHandlers, runInSessionContext, type SessionContext, type StopProcess } from "./lifecycle.js";
import { lockFork } from "./lock.js";
import { type HostMsg, type PoolHostMsg, poolMainMsgOf } from "./protocol.js";

/** A port MoonVane's main process hands a session for its window (Electron's MessagePortMain), or a test's stand-in. */
export type TabPort = {
  postMessage(text: string): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
  on(event: "close", fn: () => void): unknown;
  start(): void;
};

/** The parent port of an Electron utilityProcess (`process.parentPort`), or a per-session MessagePort in `--pool`. */
export type HostPort = {
  postMessage(msg: HostMsg): void;
  on(event: "message", fn: (e: { data: unknown; ports?: TabPort[] }) => void): unknown;
  start?: () => void;
  close?: () => void;
};

type CloseableTabPort = TabPort & { close?: () => void };

/** Runs `fn` inside `ctx` when present, routing synchronous throws through `ctx.onError` before rethrowing. */
export function invokeInContext(ctx: SessionContext | undefined, fn: () => void): void {
  if (!ctx) {
    fn();
    return;
  }
  runInSessionContext(ctx, () => {
    try {
      fn();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (!ctx.onError?.(error)) throw err;
    }
  });
}

/**
 * Wraps a `HostPort` so every transferred `TabPort` is tracked and closed when the session ends or stops,
 * late tabs arriving after teardown are closed immediately instead of leaking inside the shared pool, and
 * port callbacks stay bound to the session's async context and error boundary.
 */
export function trackTabPorts(raw: HostPort, ctx?: SessionContext): { host: HostPort; closeTabs: () => void } {
  const openTabs = new Set<CloseableTabPort>();
  let closed = false;
  const closeOne = (tab: CloseableTabPort) => {
    if (!openTabs.delete(tab)) return;
    tab.close?.();
  };
  const wrapTab = (tab: CloseableTabPort): CloseableTabPort => {
    openTabs.add(tab);
    let closeListener: (() => void) | null = null;
    let listening = false;
    const onClosed = () => {
      openTabs.delete(tab);
      invokeInContext(ctx, () => closeListener?.());
    };
    const ensureCloseListener = () => {
      if (listening) return;
      listening = true;
      tab.on("close", onClosed);
    };
    return {
      postMessage: (text) => tab.postMessage(text),
      on: ((event: "message" | "close", fn: (...args: unknown[]) => void) => {
        if (event === "close") {
          closeListener = fn as () => void;
          ensureCloseListener();
          return;
        }
        return tab.on("message", (e) => invokeInContext(ctx, () => (fn as (ev: { data: unknown }) => void)(e)));
      }) as TabPort["on"],
      start: () => {
        ensureCloseListener();
        tab.start();
      },
      close: () => closeOne(tab),
    };
  };
  const host: HostPort = {
    postMessage: (msg) => raw.postMessage(msg),
    on: (event, fn) =>
      raw.on(event, (e) => {
        if (!e.ports?.length) {
          invokeInContext(ctx, () => fn(e));
          return;
        }
        if (closed) {
          for (const tab of e.ports as CloseableTabPort[]) tab.close?.();
          return;
        }
        const wrapped = { data: e.data, ports: (e.ports as CloseableTabPort[]).map(wrapTab) };
        invokeInContext(ctx, () => fn(wrapped));
      }),
    ...(raw.start ? { start: () => raw.start?.() } : {}),
    ...(raw.close ? { close: () => raw.close?.() } : {}),
  };
  const closeTabs = () => {
    closed = true;
    for (const tab of [...openTabs]) closeOne(tab);
  };
  return { host, closeTabs };
}

/** Tracks per-session fork locks acquired via `lockFork` so session teardown releases every lock cleanly. */
export function createLockTracker(): {
  acquire: (rootDir: string, id: string) => () => void;
  releaseAll: () => void;
} {
  const locks = new Set<() => void>();
  const acquire = (rootDir: string, id: string): (() => void) => {
    const release = lockFork(rootDir, id);
    const tracked = () => {
      locks.delete(tracked);
      release();
    };
    locks.add(tracked);
    return tracked;
  };
  const releaseAll = () => {
    for (const release of [...locks]) release();
  };
  return { acquire, releaseAll };
}

export type SessionRunOpts = {
  argv: string[];
  cwd: string;
  pageOrigin: string;
  liveKey: string;
  trustedEnv?: string | undefined;
  /** Folders trusted for this session's current plan run (PL7), JSON-encoded like `trustedEnv`. */
  planTrustedEnv?: string | undefined;
  /** Subscription OAuth token from main's keychain store; absent falls back to `loadToken()`. */
  token?: string | undefined;
  host: HostPort;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  /** Loopback ports reserved across the shared pool (sibling sessions' screen/live ports); never proxied or compared. */
  reservedPorts?: () => number[];
  /** Reports this session's bound loopback ports once listening, and `[]` on teardown. */
  onPortsChanged?: (ports: readonly number[]) => void;
  installProcessHandlers?: boolean;
  signal?: AbortSignal;
  onStopReady?: (stop: (reason: string, exitCode?: number) => void) => void;
  onExit: (code: number) => void;
};

export type PoolParentPort = {
  postMessage(msg: PoolHostMsg): void;
  on(event: "message", fn: (e: { data: unknown; ports?: HostPort[] }) => void): unknown;
};

type PoolEntry = {
  stop: ((reason: string, exitCode?: number) => void) | null;
  stopped: boolean;
  stopCode: number;
  ports: number[];
  requestStop: (reason: string, exitCode?: number) => void;
  forceTimeout: () => void;
};

/**
 * How long `runPool` waits for a session's `shutdown` after `stop` before force-cleaning its ports and reporting a
 * non-zero exit. Strictly greater than `SessionPool`'s `KILL_MS` (5 s) so main's escalation fires first instead of
 * being masked by a premature pool exit, while still reaping a hung session when siblings keep the pool alive.
 */
export const POOL_STOP_MS = 6_000;

export type PoolRuntime = {
  pageOrigin: string;
  liveKey: string;
  runSession: (opts: SessionRunOpts) => Promise<void>;
  onDrainExit: (code?: number) => void;
};

/**
 * Wires a `--pool` parent port to multiplex sessions inside one host process (decision 0030, 0031).
 * Returns `drain` so signal handlers can stop every active session before exiting.
 */
export function attachPoolPort(parentPort: PoolParentPort, runtime: PoolRuntime): (reason: string) => void {
  const active = new Map<string, PoolEntry>();
  const allPoolPorts = (): number[] => {
    const ports: number[] = [];
    for (const entry of active.values()) ports.push(...entry.ports);
    return ports;
  };
  let draining = false;
  let drainCode = 0;
  let exited = false;
  let drainTimer: ReturnType<typeof setTimeout> | null = null;
  const exitPool = (code: number) => {
    if (exited) return;
    exited = true;
    if (drainTimer) clearTimeout(drainTimer);
    drainTimer = null;
    runtime.onDrainExit(code);
  };
  const finishPoolIfDrained = () => {
    if (draining && active.size === 0) exitPool(drainCode);
  };

  parentPort.on("message", (e) => {
    const msg = poolMainMsgOf(e.data);
    if (!msg) return;
    if (msg.type === "stop") {
      active.get(msg.id)?.requestStop("stopped");
      return;
    }
    const id = msg.id;
    const port = e.ports?.[0];
    if (!port) {
      parentPort.postMessage({ type: "log", id, stream: "stderr", text: "moonvane: spawn missing session port\n" });
      parentPort.postMessage({ type: "exit", id, code: 1 });
      return;
    }
    const abort = new AbortController();
    let closed = false;
    let stopTimer: ReturnType<typeof setTimeout> | null = null;
    const sendStdout = (text: string) => {
      if (!closed) parentPort.postMessage({ type: "log", id, stream: "stdout", text });
    };
    const sendStderr = (text: string) => {
      if (closed) {
        process.stderr.write(`[session ${id}] ${text}`);
        return;
      }
      parentPort.postMessage({ type: "log", id, stream: "stderr", text });
    };
    const done = (code: number) => {
      if (closed) return;
      closed = true;
      if (stopTimer) clearTimeout(stopTimer);
      stopTimer = null;
      entry.ports = [];
      active.delete(id);
      tracked.closeTabs();
      port.close?.();
      parentPort.postMessage({ type: "exit", id, code: entry.stopCode || code });
      finishPoolIfDrained();
    };
    const forceTimeout = () => {
      if (closed) return;
      if (draining) drainCode = 1;
      runInSessionContext(ctx, () => abort.abort());
      sendStderr("moonvane: session timed out while stopping\n");
      done(1);
    };
    const invokeStop = (stop: (reason: string, exitCode?: number) => void, reason: string, exitCode = 0) => {
      try {
        runInSessionContext(ctx, () => stop(reason, exitCode));
      } catch (err) {
        sendStderr(`moonvane: ${(err as Error).stack ?? err}\n`);
        done(1);
      }
    };
    const requestStop = (reason: string, exitCode = 0) => {
      if (exitCode !== 0 && entry.stopCode === 0) entry.stopCode = exitCode;
      if (entry.stopped) return;
      entry.stopped = true;
      // Past KILL_MS: if siblings kept this pool alive after a hung stop, tear down ports/locks and report non-zero.
      stopTimer = setTimeout(forceTimeout, POOL_STOP_MS);
      stopTimer.unref();
      if (entry.stop) invokeStop(entry.stop, reason, exitCode);
    };
    // Isolates any exception attributable to this session so sibling sessions in the pool stay alive.
    const onSessionError = (err: Error): boolean => {
      if (closed) {
        process.stderr.write(`moonvane: session ${id} error after exit: ${err.stack ?? err}\n`);
        return true;
      }
      sendStderr(`moonvane: ${err.stack ?? err}\n`);
      if (entry.stop) {
        requestStop(`crash: ${err.message}`, 1);
      } else {
        entry.stopped = true;
        entry.stopCode = 1;
        runInSessionContext(ctx, () => abort.abort());
        done(1);
      }
      return true;
    };
    const ctx: SessionContext = { stderr: sendStderr, onError: onSessionError };
    const tracked = trackTabPorts(port, ctx);
    const entry: PoolEntry = { stop: null, stopped: false, stopCode: 0, ports: [], requestStop, forceTimeout };
    active.set(id, entry);
    port.start?.();
    void runInSessionContext(ctx, () => {
      try {
        return Promise.resolve(
          runtime.runSession({
            argv: msg.args,
            cwd: msg.cwd,
            pageOrigin: runtime.pageOrigin,
            liveKey: runtime.liveKey,
            trustedEnv: msg.trusted || undefined,
            ...(msg.planTrusted !== undefined ? { planTrustedEnv: msg.planTrusted } : {}),
            ...(msg.token !== undefined ? { token: msg.token } : {}),
            host: tracked.host,
            stdout: sendStdout,
            stderr: sendStderr,
            reservedPorts: allPoolPorts,
            onPortsChanged: (ports) => {
              entry.ports = ports.filter((p) => p > 0);
            },
            installProcessHandlers: false,
            signal: abort.signal,
            onStopReady: (stop) => {
              entry.stop = stop;
              if (entry.stopped && !closed) invokeStop(stop, "stopped", entry.stopCode);
            },
            onExit: done,
          }),
        );
      } catch (err) {
        return Promise.reject(err);
      }
    }).catch((err) => {
      sendStderr(`moonvane: ${(err as Error).stack ?? err}\n`);
      done(1);
    });
  });

  return (reason) => {
    if (draining) return;
    draining = true;
    drainTimer = setTimeout(() => {
      drainCode = 1;
      for (const entry of [...active.values()]) entry.forceTimeout();
      exitPool(1);
    }, POOL_STOP_MS);
    drainTimer.unref();
    for (const entry of active.values()) entry.requestStop(reason);
    finishPoolIfDrained();
  };
}

export type PoolProcess = StopProcess & {
  parentPort?: PoolParentPort | undefined;
  env: Record<string, string | undefined>;
  stderr: { write(text: string): unknown };
  exit(code?: number | string | null): unknown;
};

export type RunPoolOpts = {
  runSession: (opts: SessionRunOpts) => Promise<void>;
  /** Optional startup check (e.g. verifying built assets exist); returning an error message aborts startup. */
  preflight?: () => string | null;
  /** Process object to wire; defaults to the global Node/Electron `process`. */
  proc?: PoolProcess;
};

/**
 * Shared utilityProcess entrypoint (`--pool`): hosts every MoonVane session on its own transferred `MessagePort`
 * while sharing one Node/V8 runtime across sessions (decision 0030).
 */
export function runPool(opts: RunPoolOpts): void {
  const proc = opts.proc ?? (process as PoolProcess);
  const parentPort = proc.parentPort;
  const { MOONVANE_PAGE_ORIGIN: pageOrigin, MOONVANE_LIVE_KEY: liveKey = "" } = proc.env;
  if (!parentPort || !pageOrigin) {
    proc.stderr.write("moonvane: the session pool runs only inside MoonVane.\n");
    proc.exit(1);
    return;
  }
  const missing = opts.preflight?.();
  if (missing) {
    proc.stderr.write(`${missing}\n`);
    proc.exit(1);
    return;
  }
  delete proc.env.MOONVANE_LIVE_KEY;
  delete proc.env.MOONVANE_TRUSTED;

  const drain = attachPoolPort(parentPort, {
    pageOrigin,
    liveKey,
    runSession: opts.runSession,
    onDrainExit: (code = 0) => {
      proc.exit(proc.exitCode ?? code);
    },
  });
  installStopHandlers(proc, drain);
}
