// Quit durability and read-only host tracking: keeps active `askHost` utilityProcesses in one registry so app exit
// never orphans Claude CLI children, and coordinates Electron's `before-quit`/`will-quit` sequence so held answers,
// session pool drain, open-sessions.json/settings persistence and session logs finish within bounded timeouts.

import { type HostProcess, stopHost } from "@moonvane/core/host-ask";

/**
 * Tracks every live `askHost` utilityProcess (handoffs, Ask phase N, PR reads and PR questions) so quitting terminates
 * them all instead of leaving orphaned Claude CLI children behind.
 */
export class HostRegistry {
  private active = new Set<HostProcess>();
  private disposed = false;

  private empty: (() => void) | null = null;

  /** Registers `child` until it exits, and stops it at once if the app is already quitting. */
  track<T extends HostProcess>(child: T): T {
    this.active.add(child);
    child.once("exit", () => {
      this.active.delete(child);
      if (this.active.size === 0) this.empty?.();
    });
    if (this.disposed) stopHost(child);
    return child;
  }

  /** Number of tracked processes that have not exited yet. */
  get size(): number {
    return this.active.size;
  }

  /** Stops every still-running tracked process and rejects any late forks; resolves once they have all ended. */
  dispose(): Promise<void> {
    this.disposed = true;
    for (const child of this.active) stopHost(child);
    if (this.active.size === 0) return Promise.resolve();
    return new Promise((resolve) => (this.empty = resolve));
  }
}

export type QuitDeps = {
  /** Whether quitting may go on: not while busy sessions have you asked first (`QuitAsk`). */
  mayQuit(): boolean;
  /** Whether Needs you has held answers waiting to send or an in-flight flush still settling. */
  hasPendingAnswers(): boolean;
  /** Flushes held answers and any settings write they trigger, before stopping sessions. */
  flushAnswers(): Promise<void>;
  /** Marks quitting, freezes open-sessions persistence, clears alerts and stops devOps. */
  beginShutdown(): void;
  /** Stops every active session and tracked askHost child, and resolves once they have exited. */
  drainSessions(): Promise<void>;
  /** Terminates the shared session pool process once sessions have drained or timed out. */
  disposePool(): void;
  /** Resolves once queued open-sessions.json and settings writes have settled on disk. */
  flushStores(): Promise<void>;
  /** Resolves once session log files have written their final lines. */
  flushLogs(): Promise<void>;
  /** Re-invokes Electron's `app.quit()` on the next turn once an async phase finishes. */
  retriggerQuit(): void;
  /** Unregisters global shortcuts when `will-quit` runs. */
  unregisterShortcuts(): void;
  /** Bound for waiting on sessions and askHost children to end before force-disposing the pool. */
  drainTimeoutMs: number;
  /** Bound for waiting on open-sessions.json and settings writes to land. */
  storeTimeoutMs: number;
  /** Bound for waiting on session log flushes after pool disposal. */
  logTimeoutMs: number;
};

type QuitState = "idle" | "flushing" | "draining" | "done";

/** Invokes `work` immediately, catching synchronous throws into a rejected promise. */
function settle(work: () => Promise<unknown>): Promise<unknown> {
  try {
    return work();
  } catch (err) {
    return Promise.reject(err);
  }
}

/** Resolves once `work` settles or `ms` elapses, clearing its timer when `work` finishes first. */
function bounded(work: () => Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    void settle(work).then(done, done);
  });
}

/**
 * Coordinates Electron's `before-quit` and `will-quit` handlers so double-⌘Q never bypasses an in-flight outbox flush,
 * active sessions drain cleanly before the pool is killed, and pending workspace/settings/log writes land within
 * bounded timeouts.
 */
export class QuitSequence {
  private state: QuitState = "idle";
  private willQuitWaiting = false;

  constructor(private readonly deps: QuitDeps) {}

  onBeforeQuit(event: { preventDefault(): void }): void {
    if (this.state === "done") return;
    if (this.state === "flushing" || this.state === "draining") {
      event.preventDefault();
      return;
    }
    if (!this.deps.mayQuit()) {
      event.preventDefault();
      return;
    }
    if (this.deps.hasPendingAnswers()) {
      event.preventDefault();
      this.state = "flushing";
      const finish = () => {
        this.state = "idle";
        this.deps.retriggerQuit();
      };
      void settle(() => this.deps.flushAnswers()).then(finish, finish);
      return;
    }
    this.startDrain();
  }

  onWillQuit(event: { preventDefault(): void }): void {
    this.deps.unregisterShortcuts();
    if (this.state === "done") return;
    event.preventDefault();
    this.willQuitWaiting = true;
    if (this.state === "idle") this.startDrain();
  }

  private startDrain(): void {
    this.state = "draining";
    this.deps.beginShutdown();
    void this.runDrain();
  }

  private async runDrain(): Promise<void> {
    // Store writes were frozen by beginShutdown(), so they can finish in parallel while sessions drain.
    const storeFlush = bounded(() => this.deps.flushStores(), this.deps.storeTimeoutMs);
    await bounded(() => this.deps.drainSessions(), this.deps.drainTimeoutMs);
    this.deps.disposePool();
    await storeFlush;
    await bounded(() => this.deps.flushLogs(), this.deps.logTimeoutMs);
    this.state = "done";
    if (this.willQuitWaiting) {
      this.willQuitWaiting = false;
      this.deps.retriggerQuit();
    }
  }
}
