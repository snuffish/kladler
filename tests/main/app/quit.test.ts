import { EventEmitter } from "node:events";
import { type HostProcess, STOP } from "@moonvane/core/host-ask";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostRegistry, type QuitDeps, QuitSequence } from "../../../src/main/app/quit.js";

function fakeHost(): HostProcess & { killed: boolean; emitExit(code?: number): void } {
  const emitter = new EventEmitter();
  const host = {
    pid: 1234,
    stdout: null,
    stderr: null,
    killed: false,
    postMessage: vi.fn(),
    once: emitter.once.bind(emitter),
    kill: () => {
      if (host.killed) return false;
      host.killed = true;
      return true;
    },
    emitExit: (code = 0) => {
      emitter.emit("exit", code);
    },
  };
  return host;
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function event() {
  let prevented = false;
  return {
    preventDefault: () => {
      prevented = true;
    },
    get prevented() {
      return prevented;
    },
  };
}

describe("HostRegistry", () => {
  it("stops the askHost processes still running on dispose, and resolves once they have all ended", async () => {
    const registry = new HostRegistry();
    const [handoff, read, ask] = [fakeHost(), fakeHost(), fakeHost()];
    for (const host of [handoff, read, ask]) registry.track(host);
    read.emitExit();
    expect(registry.size).toBe(2);

    const gone = vi.fn();
    const disposed = registry.dispose().then(gone);
    expect(handoff.postMessage).toHaveBeenCalledWith(STOP);
    expect(ask.postMessage).toHaveBeenCalledWith(STOP);
    expect(read.postMessage).not.toHaveBeenCalled();
    handoff.emitExit();
    await Promise.resolve();
    expect(gone).not.toHaveBeenCalled();
    ask.emitExit();
    await disposed;
  });

  it("stops an askHost process forked after dispose at once", async () => {
    const registry = new HostRegistry();
    await registry.dispose();
    const late = registry.track(fakeHost());
    expect(late.postMessage).toHaveBeenCalledWith(STOP);
    late.emitExit();
  });
});

describe("QuitSequence", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function makeHarness(overrides: Partial<QuitDeps> = {}) {
    const order: string[] = [];
    let pendingAnswers = false;
    const deps: QuitDeps = {
      mayQuit: () => true,
      hasPendingAnswers: () => pendingAnswers,
      flushAnswers: async () => {
        order.push("flushAnswers");
        pendingAnswers = false;
      },
      beginShutdown: () => order.push("beginShutdown"),
      drainSessions: async () => {
        order.push("drainSessions");
      },
      disposePool: () => order.push("disposePool"),
      flushStores: async () => {
        order.push("flushStores");
      },
      flushLogs: async () => {
        order.push("flushLogs");
      },
      retriggerQuit: () => order.push("retriggerQuit"),
      unregisterShortcuts: () => order.push("unregisterShortcuts"),
      drainTimeoutMs: 3_000,
      storeTimeoutMs: 2_000,
      logTimeoutMs: 1_000,
      ...overrides,
    };
    return {
      order,
      setPendingAnswers: (v: boolean) => {
        pendingAnswers = v;
      },
      seq: new QuitSequence(deps),
    };
  }

  it("does nothing while busy sessions have you asked first, and sends held answers only once you quit", () => {
    let may = false;
    const h = makeHarness({ mayQuit: () => may });
    h.setPendingAnswers(true);
    const first = event();
    h.seq.onBeforeQuit(first);
    expect([first.prevented, h.order]).toEqual([true, []]);
    may = true;
    h.seq.onBeforeQuit(event());
    expect(h.order).toEqual(["flushAnswers"]);
  });

  it("blocks a second ⌘Q during an in-flight outbox flush instead of killing sessions early", async () => {
    const flush = deferred();
    const h = makeHarness({
      flushAnswers: () => {
        h.order.push("flushAnswers");
        return flush.promise.then(() => h.setPendingAnswers(false));
      },
    });
    h.setPendingAnswers(true);

    const q1 = event();
    h.seq.onBeforeQuit(q1);
    expect(q1.prevented).toBe(true);
    expect(h.order).toEqual(["flushAnswers"]);

    // Second ⌘Q arrives while the first flush is still waiting for its cards to close.
    const q2 = event();
    h.seq.onBeforeQuit(q2);
    expect(q2.prevented).toBe(true);
    expect(h.order).toEqual(["flushAnswers"]);

    flush.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.order).toEqual(["flushAnswers", "retriggerQuit"]);
  });

  it("drains sessions before disposing the pool, awaits store and log flushes, then retriggers quit", async () => {
    const drain = deferred();
    const store = deferred();
    const logs = deferred();
    const h = makeHarness({
      drainSessions: () => {
        h.order.push("drainSessions:start");
        return drain.promise.then(() => {
          h.order.push("drainSessions:done");
        });
      },
      flushStores: () => {
        h.order.push("flushStores:start");
        return store.promise.then(() => {
          h.order.push("flushStores:done");
        });
      },
      flushLogs: () => {
        h.order.push("flushLogs:start");
        return logs.promise.then(() => {
          h.order.push("flushLogs:done");
        });
      },
    });

    const bq1 = event();
    h.seq.onBeforeQuit(bq1);
    expect(bq1.prevented).toBe(false);
    expect(h.order).toEqual(["beginShutdown", "flushStores:start", "drainSessions:start"]);

    // Windows close and Electron fires will-quit while drain and store flush are still in flight.
    const wq1 = event();
    h.seq.onWillQuit(wq1);
    expect(wq1.prevented).toBe(true);

    // A repeated ⌘Q during drain is prevented rather than bypassing shutdown.
    const bqRepeat = event();
    h.seq.onBeforeQuit(bqRepeat);
    expect(bqRepeat.prevented).toBe(true);
    expect(h.order).not.toContain("disposePool");

    // Pool is disposed only AFTER sessions finish draining; logs flush only AFTER pool disposal.
    drain.resolve();
    await vi.waitFor(() => expect(h.order).toContain("disposePool"));
    expect(h.order.indexOf("drainSessions:done")).toBeLessThan(h.order.indexOf("disposePool"));
    expect(h.order).not.toContain("flushLogs:start");

    // Store write lands -> logs flush starts.
    store.resolve();
    await vi.waitFor(() => expect(h.order).toContain("flushLogs:start"));
    expect(h.order).not.toContain("retriggerQuit");

    logs.resolve();
    await vi.waitFor(() => expect(h.order).toContain("retriggerQuit"));

    // Final Electron pass lets quit complete cleanly.
    const bq2 = event();
    const wq2 = event();
    h.seq.onBeforeQuit(bq2);
    h.seq.onWillQuit(wq2);
    expect(bq2.prevented).toBe(false);
    expect(wq2.prevented).toBe(false);
  });

  it("bounds hung session drain, store flush and log flush so quit never hangs forever", async () => {
    vi.useFakeTimers();
    const never = () => new Promise<void>(() => {});
    const h = makeHarness({
      drainSessions: never,
      flushStores: never,
      flushLogs: never,
      drainTimeoutMs: 3_000,
      storeTimeoutMs: 2_000,
      logTimeoutMs: 1_000,
    });

    h.seq.onBeforeQuit(event());
    const wq = event();
    h.seq.onWillQuit(wq);
    expect(wq.prevented).toBe(true);

    // Before drainTimeoutMs elapses, pool is not force-disposed yet.
    await vi.advanceTimersByTimeAsync(2_999);
    expect(h.order).not.toContain("disposePool");

    // At 3000 ms, drain times out -> pool is disposed; storeFlush already timed out at 2000 ms.
    await vi.advanceTimersByTimeAsync(1);
    expect(h.order).toContain("disposePool");
    expect(h.order).not.toContain("retriggerQuit");

    // At 4000 ms (3000 + 1000 logTimeoutMs), log flush times out and quit completes.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.order).toContain("retriggerQuit");
  });

  it("lets will-quit exit directly without retriggering when shutdown already finished", async () => {
    const h = makeHarness();
    h.seq.onBeforeQuit(event());
    // Let fast async shutdown complete before will-quit arrives.
    await vi.waitFor(() => expect(h.order).toContain("flushLogs"));
    expect(h.order).not.toContain("retriggerQuit");

    const wq = event();
    h.seq.onWillQuit(wq);
    expect(wq.prevented).toBe(false);
    expect(h.order).not.toContain("retriggerQuit");
  });
});
