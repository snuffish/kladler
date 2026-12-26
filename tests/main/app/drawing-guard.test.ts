import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrawingGuard, type RunningDrawing } from "../../../src/main/app/drawing-guard.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Drawings whose processes the test sets: how busy each keeps a core, from 0 to 1, and what it holds. */
function guarded() {
  const running = new Map<string, { pid: number; load: number; megabytes: number }>();
  const cpu = new Map<string, number>();
  const reads = vi.fn((): RunningDrawing[] =>
    [...running].map(([host, { pid, load, megabytes }]) => {
      cpu.set(host, (cpu.get(host) ?? 0) + load);
      return { host, pid, megabytes, cpuSeconds: cpu.get(host) ?? 0 };
    }),
  );
  const end = vi.fn((pid: number) => {
    for (const [host, drawing] of running) if (drawing.pid === pid) running.delete(host);
  });
  const onEnd = vi.fn();
  const askFrames = vi.fn();
  const guard = new DrawingGuard({ running: reads, end, onEnd, askFrames });
  guard.watch();
  return { running, reads, end, onEnd, askFrames, guard };
}
const seconds = (count: number) => vi.advanceTimersByTime(count * 1000);

describe("the guard on drawings with code", () => {
  it("ends one that keeps a core busy for 10 seconds on end, and lets one that rests go on", () => {
    const { running, end, onEnd } = guarded();
    running.set("loop", { pid: 11, load: 1, megabytes: 110 });
    running.set("calm", { pid: 12, load: 0.5, megabytes: 110 });
    seconds(10);
    expect(end).not.toHaveBeenCalled();
    seconds(1);
    expect(end.mock.calls).toEqual([[11]]);
    expect(onEnd.mock.calls).toEqual([["loop", "busy"]]);
    seconds(20);
    expect(end).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("isn't fooled by short rests", () => {
    const { running, end, onEnd } = guarded();
    const drawing = { pid: 11, load: 1, megabytes: 110 };
    running.set("rhythm", drawing);
    for (let i = 0; i < 5; i++) {
      drawing.load = 1;
      seconds(3);
      drawing.load = 0.7;
      seconds(1);
    }
    expect(end).toHaveBeenCalledOnce();
    expect(onEnd.mock.calls).toEqual([["rhythm", "busy"]]);
  });

  it("ends one that rests a little of every second, and never a fair animation", () => {
    const { running, onEnd } = guarded();
    running.set("most", { pid: 11, load: 0.85, megabytes: 110 });
    running.set("fair", { pid: 12, load: 0.55, megabytes: 110 });
    // More than one core counts as one.
    running.set("two cores", { pid: 13, load: 2, megabytes: 110 });
    seconds(10);
    expect(onEnd).not.toHaveBeenCalled();
    seconds(50);
    expect(onEnd.mock.calls).toEqual([
      ["two cores", "busy"],
      ["most", "busy"],
    ]);
  });

  it("starts from nothing after a real rest", () => {
    const { running, end } = guarded();
    const drawing = { pid: 11, load: 1, megabytes: 110 };
    running.set("sum", drawing);
    for (let i = 0; i < 5; i++) {
      drawing.load = 1;
      seconds(9);
      drawing.load = 0;
      seconds(3);
    }
    expect(end).not.toHaveBeenCalled();
  });

  it("ends the one that works most when the window's frames come slowly for 10 seconds, then the next", () => {
    const { running, onEnd, guard, askFrames } = guarded();
    running.set("still", { pid: 10, load: 0, megabytes: 110 });
    seconds(3);
    expect(askFrames).not.toHaveBeenCalled();
    const slowly = (count: number, ms: number | null = 66) => {
      for (let i = 0; i < count; i++) {
        seconds(1);
        guard.frames(ms);
      }
    };
    // Nothing that a drawing does.
    slowly(15);
    expect(onEnd).not.toHaveBeenCalled();
    running.set("blur", { pid: 11, load: 0.02, megabytes: 110 });
    running.set("shader", { pid: 12, load: 0.01, megabytes: 110 });
    seconds(1);
    expect(askFrames).toHaveBeenCalled();
    slowly(20, 17);
    slowly(8);
    // Neither a moment's rest nor one that tells nothing starts the count over.
    slowly(1, 17);
    slowly(1, null);
    slowly(2);
    expect(onEnd).not.toHaveBeenCalled();
    // One that just opened isn't blamed for what it took to start.
    running.set("new", { pid: 13, load: 5, megabytes: 110 });
    seconds(1);
    running.set("new", { pid: 13, load: 0, megabytes: 110 });
    guard.frames(66);
    slowly(1);
    expect(onEnd.mock.calls).toEqual([["blur", "slow"]]);
    slowly(11);
    expect(onEnd.mock.calls.slice(1)).toEqual([["shader", "slow"]]);
    slowly(30);
    expect(onEnd).toHaveBeenCalledTimes(2);
    expect([...running.keys()]).toEqual(["still", "new"]);
  });

  it("ends one that holds more than 400 MB at once", () => {
    const { running, end, onEnd } = guarded();
    running.set("hog", { pid: 13, load: 0, megabytes: 401 });
    running.set("big", { pid: 14, load: 0, megabytes: 400 });
    seconds(1);
    expect(end.mock.calls).toEqual([[13]]);
    expect(onEnd.mock.calls).toEqual([["hog", "memory"]]);
  });

  it("says where one tried to go, and shortens an address that holds a lot", () => {
    const { onEnd, guard } = guarded();
    guard.left("away", "mailto:gate@example.com");
    guard.left("full", `https://example.com/${"x".repeat(5000)}`);
    expect(onEnd.mock.calls[0]).toEqual(["away", { left: "mailto:gate@example.com" }]);
    expect(onEnd.mock.calls[1]?.[1].left).toMatch(/^https:\/\/example\.com\/x{180}…$/);
  });

  it("says when one crashed, and stops looking when none is left", () => {
    const { running, reads, end, onEnd, guard } = guarded();
    running.set("one", { pid: 11, load: 0, megabytes: 110 });
    seconds(2);
    running.clear();
    seconds(1);
    expect(end).not.toHaveBeenCalled();
    expect(onEnd.mock.calls).toEqual([["one", "crashed"]]);
    seconds(10);
    const looked = reads.mock.calls.length;
    seconds(10);
    expect(reads).toHaveBeenCalledTimes(looked);
    guard.watch();
    seconds(1);
    expect(reads).toHaveBeenCalledTimes(looked + 1);
  });
});
