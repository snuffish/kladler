// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settings } from "../../../src/renderer/example/settings-data.js";
import { Example } from "../../../src/renderer/tour/Example.js";
import type { Play } from "../../../src/renderer/tour/play.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import { lookOf } from "../../../src/shared/example.js";
import type { SettingsSnapshot } from "../../../src/shared/ipc.js";

/** The window side of the Tour's example. What is in the frame is played by the visual and smoke tests. */
let tell: (now: SettingsSnapshot) => void;
let resized: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  const onChange = (fn: typeof tell) => {
    tell = fn;
    fn(settings);
    return () => undefined;
  };
  Object.assign(window, { moonvane: { settings: { onChange } } });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(fit: () => void) {
        resized = fit;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const frame = () => screen.getByTitle<HTMLIFrameElement>("Undo an answer, on made-up data");
const windowIn = (of: HTMLIFrameElement) => {
  if (!of.contentWindow) throw new Error("The frame has no window");
  return of.contentWindow;
};
const originOf = (of: HTMLIFrameElement) => new URL(of.src).origin;

/** Shows the example with its page loaded, and what it was told. */
function show(needs?: string) {
  render(<Example feature="undo-an-answer" name="Undo an answer" needs={needs} keys={DEFAULT_KEYS} play={null} />);
  act(() => void vi.advanceTimersByTime(200));
  const told = vi.spyOn(windowIn(frame()), "postMessage").mockImplementation(() => undefined);
  fireEvent.load(frame());
  return told;
}
const say = (data: unknown, from: { source?: Window; origin?: string } = {}) =>
  act(() => {
    const [source, origin] = [windowIn(frame()), originOf(frame())];
    window.dispatchEvent(new MessageEvent("message", { data, source, origin, ...from }));
  });

const ignored = {
  ...{ run: 0, state: "playing", pace: "act", asks: false, hasNext: true },
  ...{ back: vi.fn(), next: vi.fn(), pause: vi.fn(), goOn: vi.fn(), onReached: () => undefined, onTaken: vi.fn() },
} satisfies Partial<Play>;

describe("the Tour's example", () => {
  it("tells the frame, at its own origin, what to show and how the window looks, again when that changes", () => {
    const told = show();
    const said = {
      type: "show",
      feature: "undo-an-answer",
      step: 0,
      pace: "skip",
      look: lookOf(settings),
      keys: DEFAULT_KEYS,
    };
    expect(told.mock.calls).toEqual([[said, originOf(frame())]]);
    act(() => tell({ ...settings, accent: "teal" }));
    expect(told).toHaveBeenLastCalledWith({ ...said, look: { ...said.look, accent: "teal" } }, originOf(frame()));
  });

  it("shows the frame once the example is there, by its own word and nobody else's", () => {
    show();
    const there = { type: "there", feature: "undo-an-answer", step: 0 };
    say(there, { source: window });
    say(there, { origin: "https://example.com" });
    say({ type: "there" });
    expect(frame().dataset.there).toBeUndefined();
    say(there);
    expect(frame().dataset.there).toBe("true");
  });

  it("asks it again now and then, and says so when it has stopped", () => {
    const told = show();
    const there = { type: "there", feature: "undo-an-answer", step: 0 };
    say(there);
    for (let i = 0; i < 6; i++) {
      told.mockClear();
      act(() => void vi.advanceTimersByTime(5000));
      expect(told).toHaveBeenCalledOnce();
      say(there);
    }
    act(() => void vi.advanceTimersByTime(10_000));
    expect(screen.getByRole("alert").textContent).toContain("It stopped by itself.");
  });

  it("starts nothing for a feature that is only passed by", () => {
    render(<Example feature="the-queue" name="The queue" needs={undefined} keys={DEFAULT_KEYS} play={null} />);
    act(() => void vi.advanceTimersByTime(199));
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("says in its place why it couldn't start, and tries again with a new one", () => {
    show();
    const { src } = frame();
    say({ type: "failed", feature: "undo-an-answer", step: 0, why: "A file of it couldn't be read." });
    expect(screen.getByRole("alert").textContent).toContain("A file of it couldn't be read.");
    fireEvent.click(screen.getByRole("button", { name: "Show it again" }));
    act(() => void vi.advanceTimersByTime(200));
    expect(frame().src).not.toBe(src);
  });

  it("says at which step a demonstration stopped, and what was missing", () => {
    const again = vi.fn();
    const play = { ...ignored, step: 2, says: ["One.", "Two."], again };
    render(
      <Example feature="undo-an-answer" name="Undo an answer" needs={undefined} keys={DEFAULT_KEYS} play={play} />,
    );
    act(() => void vi.advanceTimersByTime(200));
    say({ type: "failed", feature: "undo-an-answer", step: 2, why: "“Undo” didn't show." });
    const said = within(screen.getByRole("alert"));
    said.getByRole("heading", { name: "The demonstration stopped at step 2" });
    said.getByText("“Undo” didn't show.");
    expect(ignored.onTaken).toHaveBeenCalled();
    fireEvent.click(said.getByRole("button", { name: "Play again" }));
    expect(again).toHaveBeenCalledOnce();
  });

  it("takes a press on it while it is shown, and gives you the example only when you ask for it", () => {
    const [pause, goOn, onTaken] = [vi.fn(), vi.fn(), vi.fn()];
    const play = { ...ignored, step: 1, says: ["One.", "Two."], again: vi.fn(), pause, goOn, onTaken } satisfies Play;
    const draw = (now: Play) => (
      <Example feature="undo-an-answer" name="Undo an answer" needs={undefined} keys={DEFAULT_KEYS} play={now} />
    );
    const { rerender } = render(draw(play));
    act(() => void vi.advanceTimersByTime(200));
    expect(frame().tabIndex).toBe(-1);
    fireEvent.click(screen.getByRole("button", { name: "Pause the demonstration" }));
    expect(pause).toHaveBeenCalledOnce();
    rerender(draw({ ...play, state: "paused", pace: "hold", asks: true }));
    // However long it is on hold, that isn't an example that never answers.
    act(() => void vi.advanceTimersByTime(60_000));
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    expect(goOn).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Try it yourself" }));
    expect(onTaken).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(frame());
    rerender(draw({ ...play, state: "yours", pace: "yours" }));
    expect(screen.queryByRole("button", { name: /Pause|Try/ })).toBeNull();
    screen.getByText("Yours to try");
  });

  it("gives up on one that never answers", () => {
    show();
    act(() => void vi.advanceTimersByTime(40_000));
    expect(screen.getByRole("alert").textContent).toContain("It didn't answer.");
  });

  it("says that nothing in it is yours, or what you would need", () => {
    show();
    screen.getByText("Made-up sessions. Nothing here is yours, and nothing leaves this frame.");
    cleanup();
    show("An Azure DevOps sign-in.");
    screen.getByText("Needs an Azure DevOps sign-in. This one is made up, and nothing leaves this frame.");
    cleanup();
    show("Vim keys on.");
    screen.getByText("Needs Vim keys on. This one is made up, and nothing leaves this frame.");
  });

  it("is drawn smaller to fit where there is less room than the app needs, and never larger", () => {
    show();
    const room = frame().parentElement;
    if (!room) throw new Error("The frame has no room");
    const size = (width: number, height: number) => {
      Object.defineProperties(room, {
        clientWidth: { value: width, configurable: true },
        clientHeight: { value: height, configurable: true },
      });
      act(() => resized());
      return [frame().style.scale, frame().style.width];
    };
    expect(size(480, 700)).toEqual(["0.5", "200%"]);
    expect(size(1200, 280)).toEqual(["0.5", "200%"]);
    expect(size(1800, 1200)).toEqual(["1", "100%"]);
  });
});
