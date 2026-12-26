// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { boundKeys, isKey, setKeys, useKeys } from "../../src/renderer/bound-keys.js";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";

const press = (key: string, init: KeyboardEventInit = {}, on: Element = document.body) => {
  const e = new KeyboardEvent("keydown", { key, bubbles: true, ...init });
  on.dispatchEvent(e);
  return e;
};

const Chips = () => (
  <p>
    {useKeys(true)("window.palette")} {useKeys(false)("window.palette")}
  </p>
);

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  setKeys(DEFAULT_KEYS);
});

describe("the keys as they are bound", () => {
  it("starts with the ones the preload gave the page", () => {
    expect(boundKeys()).toEqual(DEFAULT_KEYS);
  });

  it("answers to a changed key at once, and no more to the old one", () => {
    expect(isKey(press("k", { metaKey: true }), "window.palette", true)).toBe(true);
    setKeys({ ...DEFAULT_KEYS, "window.palette": "Mod+Shift+U" });
    expect(isKey(press("k", { metaKey: true }), "window.palette", true)).toBe(false);
    expect(isKey(press("U", { metaKey: true, shiftKey: true }), "window.palette", true)).toBe(true);
    expect(isKey(press("U", { ctrlKey: true, shiftKey: true }), "window.palette", false)).toBe(true);
  });

  it("leaves a letter or a sign to the field it is typed in, and takes one with ⌘ or an F key there", () => {
    const field = document.body.appendChild(document.createElement("textarea"));
    expect(isKey(press("?", { shiftKey: true }), "window.shortcuts", true)).toBe(true);
    expect(isKey(press("?", { shiftKey: true }, field), "window.shortcuts", true)).toBe(false);
    expect(isKey(press("k", { metaKey: true }, field), "window.palette", true)).toBe(true);
    expect(isKey(press("F1", {}, field), "window.tour", true)).toBe(true);
  });

  it("draws a chip again when its key changes, as this system writes it", () => {
    render(<Chips />);
    expect(screen.getByText("⌘K CtrlK")).toBeDefined();
    act(() => setKeys({ ...DEFAULT_KEYS, "window.palette": "Mod+Shift+U" }));
    expect(screen.getByText("⇧⌘U Ctrl⇧U")).toBeDefined();
  });
});
