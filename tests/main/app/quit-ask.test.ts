import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuitAsk, READS_MS, SETTLE_MS } from "../../../src/main/app/quit-ask.js";
import type { QuitSession, Quitting } from "../../../src/shared/quitting.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function harness(...ids: string[]) {
  const h = { busy: ids.map((id): QuitSession => ({ id })), down: false, shows: 0, shown: null as Quitting | null };
  const log: string[] = [];
  const ask: QuitAsk = new QuitAsk({
    busy: () => h.busy,
    canAsk: () => !h.down,
    show: () => (h.shows += 1),
    changed: (quitting) => (h.shown = quitting),
    goes: () => log.push("takes back what you allowed"),
    quit: () => log.push(ask.mayQuit() ? "quits" : "asks again"),
  });
  const finish = (...left: string[]) => {
    h.busy = left.map((id) => ({ id }));
  };
  return { h, ask, log, finish };
}

describe("⌘Q", () => {
  it("quits at once when nothing is busy, and when the computer shuts down", () => {
    const idle = harness();
    expect(idle.ask.mayQuit()).toBe(true);
    const down = harness("a");
    down.h.down = true;
    expect(down.ask.mayQuit()).toBe(true);
    expect([idle.h.shows, down.h.shows]).toEqual([0, 0]);
    expect(down.log).toEqual(["takes back what you allowed"]);
  });

  it("asks while sessions are busy, and quits now on a second one, but not on the one still held down", () => {
    const { h, ask, log } = harness("a", "b");
    expect(ask.mayQuit()).toBe(false);
    expect(h.shows).toBe(1);
    expect(h.shown).toEqual({ phase: "asks", sessions: [{ id: "a" }, { id: "b" }] });
    vi.advanceTimersByTime(100);
    expect(ask.mayQuit()).toBe(false);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(ask.mayQuit()).toBe(true);
    expect([h.shown, log]).toEqual([null, ["takes back what you allowed"]]);
  });

  it("stays, and asks again the next time", () => {
    const { h, ask, log, finish } = harness("a");
    ask.mayQuit();
    ask.answer("stay");
    expect(h.shown).toBeNull();
    finish();
    ask.look();
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual([]);
    finish("a");
    expect(ask.mayQuit()).toBe(false);
  });

  it("quits once every session is done and stays so, through the turn of a message that waited", () => {
    const { h, ask, log, finish } = harness("a", "b");
    ask.mayQuit();
    ask.answer("later");
    finish("b");
    ask.look();
    expect(h.shown).toEqual({ phase: "waits", sessions: [{ id: "b" }] });
    vi.advanceTimersByTime(60_000);
    finish();
    ask.look();
    vi.advanceTimersByTime(SETTLE_MS - 1);
    // The message that waited goes in.
    finish("b");
    ask.look();
    vi.advanceTimersByTime(60_000);
    expect(log).toEqual([]);
    finish();
    ask.look();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(log).toEqual(["takes back what you allowed", "quits"]);
  });

  it("gives Claude the time to read what a subagent came to", () => {
    const { ask, log, finish } = harness("a");
    ask.mayQuit();
    ask.answer("later");
    finish();
    ask.look(READS_MS);
    // Something else changed meanwhile.
    ask.look();
    vi.advanceTimersByTime(READS_MS - 1);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(log).toHaveLength(2);
  });

  it("asks once more on ⌘Q while it waits, and quits now when you say so there", () => {
    const { h, ask, log } = harness("a");
    ask.mayQuit();
    ask.answer("later");
    expect(ask.mayQuit()).toBe(false);
    expect(h.shown?.phase).toBe("asks");
    ask.answer("later");
    ask.answer("now");
    expect(log).toEqual(["takes back what you allowed", "quits"]);
  });
});
