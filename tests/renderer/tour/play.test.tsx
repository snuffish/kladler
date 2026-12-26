// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keyEvent, keysFor } from "../../../src/renderer/example/play.js";
import { isMac } from "../../../src/renderer/keys.js";
import { usePlay } from "../../../src/renderer/tour/play.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import { keyOf } from "../../../src/shared/key-map.js";

const SAYS = ["One.", "Two.", "Three."];

/** Says which example it is at, in a view another can stand over, as the window has it. */
function Shown() {
  const { run, onReached } = usePlay(SAYS);
  return (
    <button type="button" onClick={onReached}>
      {run}
    </button>
  );
}
const Covered = ({ mode }: { mode: "hidden" | "visible" }) => (
  <Activity mode={mode}>
    <Shown />
  </Activity>
);

/** A demonstration of three steps, whose example gets to each step at once when `arrive` says so. */
function play(reduced = false) {
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  const { result } = renderHook(() => usePlay(SAYS));
  const at = () => [result.current.step, result.current.run];
  const does = (what: "again" | "back" | "next" | "onTaken" | "pause" | "goOn") => act(() => result.current[what]());
  const arrive = () => act(() => result.current.onReached());
  const wait = () => act(() => void vi.advanceTimersByTime(60_000));
  const how = () => [result.current.state, result.current.pace, result.current.asks];
  return { at, how, does, arrive, wait, result };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a demonstration", () => {
  it("goes on to the next step once the example is at one, and stops on the last", () => {
    const { at, arrive, wait } = play();
    wait();
    expect(at()).toEqual([1, 0]);
    for (const step of [2, 3, 3]) {
      arrive();
      wait();
      expect(at()).toEqual([step, 0]);
    }
  });

  it("goes nowhere by itself with less motion, also when it is played again", () => {
    const { at, does, arrive, wait } = play(true);
    arrive();
    wait();
    expect(at()).toEqual([1, 0]);
    does("next");
    expect(at()).toEqual([2, 0]);
    does("again");
    arrive();
    wait();
    expect(at()).toEqual([1, 1]);
  });

  it("starts over to go back, and then waits for you", () => {
    const { at, does, arrive, wait } = play();
    does("back");
    expect(at()).toEqual([1, 0]);
    does("next");
    arrive();
    does("next");
    arrive();
    does("next");
    expect(at()).toEqual([3, 0]);
    does("back");
    arrive();
    wait();
    expect(at()).toEqual([2, 1]);
  });

  it("holds a step where it is while it asks, and then goes on by itself", () => {
    const { at, how, does, arrive, wait } = play();
    arrive();
    wait();
    does("pause");
    expect(how()).toEqual(["paused", "hold", true]);
    does("goOn");
    expect(how()).toEqual(["playing", "act", false]);
    arrive();
    does("pause");
    wait();
    expect(at()).toEqual([2, 0]);
    does("goOn");
    wait();
    expect(at()).toEqual([3, 0]);
    arrive();
    expect(how()).toEqual(["played", "act", false]);
  });

  it("goes a step on when you go on with less motion", () => {
    const { at, how, does, arrive } = play(true);
    arrive();
    does("pause");
    does("goOn");
    expect(at()).toEqual([2, 0]);
    expect(how()).toEqual(["playing", "act", false]);
  });

  it("does the rest of a step at once on Next, also on the last", () => {
    const { at, how, does, arrive, wait, result } = play();
    arrive();
    does("next");
    does("next");
    expect(at()).toEqual([2, 0]);
    expect(how()).toEqual(["playing", "skip", false]);
    arrive();
    wait();
    expect(at()).toEqual([2, 0]);
    does("next");
    expect(result.current.hasNext).toBe(true);
    does("next");
    expect(how()[1]).toBe("skip");
    expect(result.current.hasNext).toBe(false);
  });

  it("stops when the example is yours, and takes a new one for the next step", () => {
    const { at, does, arrive, wait } = play();
    arrive();
    does("onTaken");
    wait();
    expect(at()).toEqual([1, 0]);
    does("next");
    expect(at()).toEqual([2, 1]);
  });

  it("has nothing more to do on the last step once it failed there or the example is yours", () => {
    const { does, arrive, result } = play();
    arrive();
    does("next");
    arrive();
    does("next");
    expect(result.current.hasNext).toBe(true);
    does("onTaken");
    expect(result.current.hasNext).toBe(false);
  });

  it("stops where it is once Reduce motion is turned on", () => {
    const { at, arrive, wait } = play();
    arrive();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    wait();
    expect(at()).toEqual([1, 0]);
  });

  it("takes a new example for a step that another view covered before it was done", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { rerender, getByRole } = render(<Covered mode="visible" />);
    const run = () => getByRole("button", { hidden: true }).textContent;
    const goAway = () => {
      rerender(<Covered mode="hidden" />);
      rerender(<Covered mode="visible" />);
    };
    goAway();
    expect(run()).toBe("1");
    act(() => getByRole("button").click());
    goAway();
    expect(run()).toBe("1");
  });
});

describe("the keys a demonstration runs with", () => {
  const steps = [{ says: "", does: [{ press: "⌘0" }, { press: "X" }], shows: "" }];
  it("are yours, unless it needs one of them for something else", () => {
    const yours = { ...DEFAULT_KEYS, leader: "," };
    expect(keysFor(steps, yours)).toEqual(yours);
    expect(keysFor(steps, { ...yours, leader: "X" })).toEqual(DEFAULT_KEYS);
  });
  it("are the first ones when it presses yours with ⇧ or ⌘ for something else", () => {
    const rename = [{ says: "", does: [{ press: "⇧R" }], shows: "" }];
    expect(keysFor(rename, { ...DEFAULT_KEYS, leader: "Shift+R" })).toEqual(DEFAULT_KEYS);
  });
  it("are pressed as you would, whatever keys they are", () => {
    for (const leader of ["Space", ",", "F2", "Backspace", "Mod+Shift+U", "Mod+Alt+J", "-"]) {
      const press = new KeyboardEvent("keydown", keyEvent("{leader}", { ...DEFAULT_KEYS, leader }));
      expect(keyOf(press, isMac())).toBe(leader);
    }
  });
  it("are the first ones for the shortcuts its steps say and press", () => {
    expect(keysFor(steps, { ...DEFAULT_KEYS, "window.needsYou": "F2" })).toEqual(DEFAULT_KEYS);
  });
});

it("has no class in its style sheet that a pull request's walkthrough has too", () => {
  const classes = (path: string) => new Set(readFileSync(path, "utf8").match(/\.kd-tour-[a-z-]+/g));
  const theirs = readdirSync("src/renderer/pulls").filter((name) => name.endsWith(".css"));
  const both = theirs.flatMap((name) => [...classes(`src/renderer/pulls/${name}`)]);
  expect([...classes("src/renderer/tour/tour.css")].filter((one) => both.includes(one))).toEqual([]);
});
