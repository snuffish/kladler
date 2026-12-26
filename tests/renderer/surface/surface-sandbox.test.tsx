// @vitest-environment jsdom

import { parseAndValidateSurface } from "@moonvane/dsl";
import { act, cleanup, fireEvent, render as renderBare, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { type SurfaceHost, withPastEnds } from "../../../src/renderer/surface/host.js";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";
import type { SettingsSnapshot } from "../../../src/shared/ipc.js";
import { renderInApp, withCodeDrawings } from "../../helpers/surface-host.js";

const DARK = "(prefers-color-scheme: dark)";
const queries = new Map<string, EventTarget & { matches: boolean }>();
/** Main saying that a drawing ended. */
let ends: Parameters<SurfaceHost["onDrawingEnded"]>[0] = () => {};
const onDrawingEnded: SurfaceHost["onDrawingEnded"] = (fn) => {
  ends = fn;
  return () => {};
};
const render = (ui: ReactNode) => renderInApp(ui, { onDrawingEnded });
beforeEach(() => {
  queries.clear();
  vi.stubGlobal("matchMedia", (query: string) => {
    const at = queries.get(query) ?? Object.assign(new EventTarget(), { matches: false });
    queries.set(query, at);
    return at;
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const surface = (body: string) =>
  `surface "s" title="S" slot=stage wait=false {\nsandbox label="A simulation" """\n${body}\n"""\n}`;
const frame = () => screen.getByTitle<HTMLIFrameElement>("A simulation");
const pageOf = () => new URL(frame().src).searchParams.get("page") ?? "";
const says = (data: unknown, source: Window | null = frame().contentWindow) =>
  act(() => window.dispatchEvent(new MessageEvent("message", { data, source })));

describe("a drawing with code", () => {
  it("fails where no app is there to say that it ended", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => void vi.restoreAllMocks());
    expect(() => renderBare(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />)).toThrow(
      "no SurfaceHostContext is above it",
    );
  });

  it("runs in a frame that may run scripts and nothing else, at an address of its own", () => {
    render(<SurfaceRenderer dsl={surface("<b>50 % & more</b>")} />);
    expect(screen.getByRole("figure", { name: "A simulation" }).contains(frame())).toBe(true);
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame().src).toMatch(/^drawing:\/\/d-[a-f\d-]+\/\?page=/);
    expect(pageOf()).toContain("<b>50 % & more</b>");
  });

  it("stops at once when the user turns them off, and starts over when they turn them on", async () => {
    const set = vi.fn(async () => undefined);
    let flip: (on: boolean) => void = () => undefined;
    const settings: SurfaceHost["settings"] = {
      onChange: (fn) => {
        flip = (on) => act(() => fn({ codeDrawings: on } as SettingsSnapshot));
        fn({ codeDrawings: true } as SettingsSnapshot);
        return () => undefined;
      },
      set,
    };
    renderInApp(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />, { onDrawingEnded, settings });
    const { src } = frame();
    act(() => ends(new URL(src).host, "memory"));
    flip(false);
    expect(screen.queryByTitle("A simulation")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("figure", { name: "A simulation" }).textContent).toContain("Drawings with code are off.");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on" })));
    expect(set.mock.calls).toEqual([["codeDrawings", "on"]]);
    flip(true);
    expect(frame().src).not.toBe(src);
  });

  it("says why they couldn't be turned on", async () => {
    const settings = withCodeDrawings(false, () => Promise.reject(new Error("The disk is full")));
    renderInApp(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />, { onDrawingEnded, settings });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Turn on" })));
    expect(screen.getByRole("alert").textContent).toContain("The disk is full");
  });

  it("is as tall as its page says, between a least and a most, and hears only its own page", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    says({ height: 321.2 });
    expect(frame().style.height).toBe("322px");
    says({ height: 500 }, window);
    says({ height: "500" });
    says({ height: Number.NaN });
    says(null);
    expect(frame().style.height).toBe("322px");
    says({ height: 3 });
    expect(frame().style.height).toBe("80px");
    says({ height: 1e9 });
    expect(frame().style.height).toBe("900px");
  });

  it("gets a new look without starting over, and starts over with a new page", () => {
    const { rerender } = render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    const first = frame();
    const post = vi.spyOn(first.contentWindow as Window, "postMessage").mockReturnValue();
    act(() => void matchMedia(DARK).dispatchEvent(new Event("change")));
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]?.[0]).toMatchObject({ reducedMotion: false });
    fireEvent.focus(window);
    expect(post).toHaveBeenCalledTimes(2);
    expect(frame()).toBe(first);

    rerender(<SurfaceRenderer dsl={surface("<p>Bye</p>")} />);
    expect(frame()).not.toBe(first);
    expect(pageOf()).toContain("<p>Bye</p>");
  });

  it("lets the keyboard go when its page says Esc was pressed", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    // jsdom keeps the focus on a frame that is blurred.
    const blur = vi.spyOn(frame(), "blur");
    says({ leave: true }, window);
    expect(blur).not.toHaveBeenCalled();
    says({ leave: true });
    expect(blur).toHaveBeenCalledOnce();
  });

  it("brings what the user went to in it into view, and nothing its page asks for by itself", () => {
    const activation = { isActive: true };
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { userActivation: activation }));
    const shown: string[] = [];
    // jsdom has no layout, and so none of these.
    HTMLElement.prototype.scrollIntoView = function () {
      shown.push(`${this.style.top} ${this.style.height}`);
    };
    onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView"));
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    vi.spyOn(frame(), "offsetHeight", "get").mockReturnValue(500);
    says({ focused: { top: 100, bottom: 120 } });
    frame().focus();
    activation.isActive = false;
    says({ focused: { top: 100, bottom: 120 } });
    activation.isActive = true;
    says({ focused: { top: 100, bottom: 120 } }, window);
    says({ focused: null });
    says({ focused: { top: "0", bottom: Number.NaN } });
    expect(shown).toEqual([]);
    says({ focused: { top: 100, bottom: 120 } });
    says({ focused: { top: -50, bottom: 1e9 } });
    expect(shown).toEqual(["100px 20px", "0px 500px"]);
    expect(frame().parentElement?.children).toHaveLength(1);
  });

  it("says why it was ended, and starts again as a new one", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    const { host } = new URL(frame().src);
    act(() => ends("d-another", "busy"));
    expect(frame()).not.toBeNull();
    act(() => ends(host, "busy"));
    expect(screen.queryByTitle("A simulation")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "MoonVane stopped this drawing: it kept the processor busy for 10 seconds or more.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(new URL(frame().src).host).not.toBe(host);
  });

  it("says where it tried to go", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    const { host, href } = new URL(frame().src);
    act(() => ends(host, { left: "mailto:gate@example.com" }));
    expect(screen.queryByTitle("A simulation")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "MoonVane stopped this drawing: it tried to open mailto:gate@example.com.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    act(() => ends(new URL(frame().src).host, { left: href }));
    expect(screen.getByRole("alert").textContent).toContain("it tried to load itself again.");
  });

  it("is covered in Comment mode, where a press on it is a comment on all of it", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>").replace("sandbox", 'sandbox id="map"')} />);
    const whole = { name: "Comment on the whole drawing" };
    const before = frame();
    expect(screen.queryByRole("button", whole)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Comment( \(1\))?$/ }));
    expect(frame().hasAttribute("inert")).toBe(true);
    expect(screen.queryByRole("button", { name: "Comment on map" })).toBeNull();
    fireEvent.click(screen.getByRole("button", whole));
    fireEvent.change(screen.getByRole("textbox", { name: "Comment note for map" }), { target: { value: "Bigger" } });
    expect(screen.getByRole("button", { name: "Edit comment on map" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Comment( \(1\))?$/ }));
    expect(screen.queryByRole("button", whole)).toBeNull();
    expect(frame()).toBe(before);
    expect(frame().hasAttribute("inert")).toBe(false);
  });

  it("keeps the press for its own comment inside a mockup's frame", () => {
    const inFrame = `surface "s" title="S" slot=stage wait=false {\nframe id="page" {\nsandbox id="map" label="A simulation" "<p>Hi</p>"\n}\n}`;
    render(<SurfaceRenderer dsl={inFrame} />);
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Comment on the whole drawing" }));
    expect(screen.getByRole("textbox", { name: "Comment note for map" })).toBeTruthy();
  });

  it("isn't covered where the surface only shows what was", () => {
    const before = parseAndValidateSurface(surface("<p>Then</p>").replace("sandbox", 'sandbox id="map"'));
    const now = 'surface "s2" title="S" slot=stage wait=false replaces="s" {\ntext "Now"\n}';
    render(<SurfaceRenderer dsl={now} previousSurface={before.surface} />);
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(frame().hasAttribute("inert")).toBe(false);
    expect(screen.queryByRole("button", { name: "Comment on the whole drawing" })).toBeNull();
  });

  it("says why one ended while nothing listened for it, once it is shown again", () => {
    const onEnded = withPastEnds(onDrawingEnded);
    // As main tells every listener there is, and React has taken the drawing's away.
    ends("d-1", { left: "mailto:gate@example.com" });
    ends("d-1", "crashed");
    const hears = vi.fn();
    onEnded(hears);
    expect(hears.mock.calls).toEqual([["d-1", { left: "mailto:gate@example.com" }]]);
  });

  it("is ended when it says so much that hearing it slows the window", () => {
    vi.useFakeTimers();
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    const many = (count: number) => {
      for (let i = 0; i < count; i++) says({ height: 100 + (i % 2) });
    };
    for (let i = 0; i < 3; i++) {
      many(300);
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(screen.queryByRole("alert")).toBeNull();
    many(301);
    expect(screen.getByRole("alert").textContent).toContain("it slowed the whole window down.");
    expect(screen.queryByTitle("A simulation")).toBeNull();
  });

  it("tells Claude what the user presses in it, once a second, and nothing the user didn't", () => {
    vi.useFakeTimers();
    const activation = { isActive: true };
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { userActivation: activation }));
    const onAction = vi.fn();
    const { rerender } = render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} onAction={onAction} />);
    const pick = { emit: "pick-route", payload: '{"stops":[2,1]}' };
    says(pick);
    // Pressed, but not here.
    expect(onAction).not.toHaveBeenCalled();
    frame().focus();
    activation.isActive = false;
    says(pick);
    activation.isActive = true;
    says(pick, window);
    says({ ...pick, emit: "not a name" });
    says({ ...pick, payload: "{" });
    says({ ...pick, payload: { stops: 1 } });
    says({ ...pick, payload: JSON.stringify("x".repeat(2000)) });
    expect(onAction).not.toHaveBeenCalled();

    says(pick);
    says(pick);
    expect(onAction).toHaveBeenCalledExactlyOnceWith("pick-route", { stops: [2, 1] }, expect.anything());
    act(() => vi.advanceTimersByTime(1000));
    says({ emit: "again", payload: "" });
    expect(onAction).toHaveBeenLastCalledWith("again", undefined, expect.anything());

    act(() => vi.advanceTimersByTime(1000));
    rerender(<SurfaceRenderer dsl={surface("<p>Hi</p>")} onAction={onAction} readOnly />);
    says(pick);
    expect(onAction).toHaveBeenCalledTimes(2);
  });

  it("gets the surface's data when its page is ready and at each change, without starting over", () => {
    const { rerender } = render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} data={{ vans: 3 }} />);
    const first = frame();
    const post = vi.spyOn(first.contentWindow as Window, "postMessage").mockReturnValue();
    says({ ready: true });
    expect(post.mock.calls).toEqual([[{ data: { vans: 3 } }, "*"]]);
    rerender(<SurfaceRenderer dsl={surface("<p>Hi</p>")} data={{ vans: 4 }} />);
    expect(post).toHaveBeenLastCalledWith({ data: { vans: 4 } }, "*");
    expect(frame()).toBe(first);
  });

  it("shows the first mistake in its page, and asks Claude to fix it when the user says so", () => {
    const onAction = vi.fn();
    const { rerender } = render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} onAction={onAction} />);
    const line = pageOf().split("<p>Hi</p>")[0]?.split("\n").length ?? 0;
    says({ wrong: "ReferenceError: vans is not defined", line: line + 2 });
    says({ wrong: "TypeError: another", line: 1 });
    says({ wrong: { toString: "x" }, line: 1 });
    expect(screen.getByRole("alert").textContent).toContain(
      "This drawing has a mistake: ReferenceError: vans is not defined (line 3)",
    );
    expect(frame()).not.toBeNull();
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ask Claude to fix it" }));
    const problem = "ReferenceError: vans is not defined (line 3)";
    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      "fix-drawing",
      { drawing: "A simulation", problem },
      expect.anything(),
    );

    rerender(<SurfaceRenderer dsl={surface("<p>Hi</p>")} onAction={onAction} readOnly />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<SurfaceRenderer dsl={surface("<p>Fixed</p>")} onAction={onAction} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("waits until Claude has written it", () => {
    const { rerender } = render(<SurfaceRenderer streaming dsl={surface("<p>Hi</p>").slice(0, -8)} />);
    expect(screen.queryByTitle("A simulation")).toBeNull();
    expect(screen.getByText("Drawing…")).not.toBeNull();
    rerender(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    expect(pageOf()).toContain("<p>Hi</p>");
  });

  it("includes --font-mono in the look and posts live updates when head styles change", async () => {
    document.documentElement.style.setProperty("--font-mono", "ui-monospace, monospace");
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    expect(pageOf()).toContain('"monoFont":"ui-monospace, monospace"');

    const sent: unknown[] = [];
    const target = frame().contentWindow;
    const post = vi.spyOn(target as Window, "postMessage").mockImplementation((msg) => {
      sent.push(msg);
    });
    const style = document.head.appendChild(document.createElement("style"));
    try {
      document.documentElement.style.setProperty("--font-mono", "Menlo, monospace");
      await act(async () => undefined);
      expect(sent.at(-1)).toMatchObject({ monoFont: "Menlo, monospace" });
    } finally {
      post.mockRestore();
      style.remove();
      document.documentElement.style.removeProperty("--font-mono");
    }
  });
});
