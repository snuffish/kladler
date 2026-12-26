import { describe, expect, it } from "vitest";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import { isBare, keyOf, keyText, type Press } from "../../src/shared/key-map.js";

const press = (key: string, code: string, mods: Partial<Press> = {}): Press => ({
  ...{ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false },
  ...mods,
});
const meta = { metaKey: true };
const ctrl = { ctrlKey: true };
const shift = { shiftKey: true };
const alt = { altKey: true };

describe("a key press", () => {
  it("is read on a Mac by what it types, with ⌥ by where it is", () => {
    for (const [e, key] of [
      [press("r", "KeyR", meta), "Mod+R"],
      [press("R", "KeyR", { ...meta, ...shift }), "Mod+Shift+R"],
      // Caps Lock types capitals with no ⇧ down.
      [press("V", "KeyV"), "V"],
      [press("v", "KeyV", shift), "Shift+V"],
      [press("Dead", "KeyN", { ...meta, ...alt }), "Mod+Alt+N"],
      [press("ª", "KeyJ", alt), "Alt+J"],
      [press("j", "KeyJ", ctrl), "Ctrl+J"],
      [press(" ", "Space"), "Space"],
      [press("Backspace", "Backspace", meta), "Mod+Backspace"],
      [press("F2", "F2"), "F2"],
      [press("å", "BracketLeft"), "Å"],
      [press("Shift", "ShiftLeft", shift), null],
      [press("Dead", "BracketRight"), null],
    ] as const) {
      expect(keyOf(e, true)).toBe(key);
    }
  });

  it("is the sign it types, whatever keys the layout has it on", () => {
    // Swerty on a Mac: / is ⇧7, [ is ⌥8 and \ is ⌥⇧7.
    expect(keyOf(press("/", "Digit7", shift), true)).toBe("/");
    expect(keyOf(press("[", "Digit8", alt), true)).toBe("[");
    expect(keyOf(press("\\", "Digit7", { ...meta, ...alt, ...shift }), true)).toBe("Mod+\\");
    expect(keyOf(press("?", "Slash", shift), true)).toBe("?");
    // On Linux AltGr types it.
    const graph = { getModifierState: (key: string) => key === "AltGraph" };
    expect(keyOf(press("[", "Digit8", { ...graph, ...ctrl, ...alt }), false)).toBe("[");
  });

  it("is a sign that isn't on a US keyboard, too, while ⌥ with a letter is that letter", () => {
    for (const mac of [true, false]) expect(keyOf(press("°", "Backquote", shift), mac)).toBe("°");
    expect(keyOf(press("∆", "KeyJ", { ...meta, ...alt }), true)).toBe("Mod+Alt+J");
  });

  it("takes Ctrl for ⌘ off a Mac, where ⌥ types nothing and ⌘ is the system's", () => {
    expect(keyOf(press("r", "KeyR", { ...ctrl, ...shift }), false)).toBe("Mod+Shift+R");
    expect(keyOf(press("j", "KeyJ", { ...ctrl, ...alt }), false)).toBe("Mod+Alt+J");
    expect(keyOf(press(",", "Comma", { ...ctrl, ...alt }), false)).toBe("Mod+Alt+,");
    expect(keyOf(press("r", "KeyR", meta), false)).toBeNull();
  });
});

describe("a key's text", () => {
  it("is + for + alone", () => {
    expect([keyText("+", true), keyText("Mod++", false)]).toEqual(["+", "Ctrl+"]);
  });

  it("is what a chip shows on this system", () => {
    expect(
      ["Mod+Shift+R", "Mod+Alt+J", "Mod+Backspace", "Shift+R", "Ctrl+J", "Mod++", "F1"].map((k) => keyText(k, true)),
    ).toEqual(["⇧⌘R", "⌥⌘J", "⌘⌫", "⇧R", "⌃J", "⌘+", "F1"]);
    expect(["Mod+Shift+R", "Mod+Alt+J", "Mod+-"].map((k) => keyText(k, false))).toEqual([
      "Ctrl⇧R",
      "CtrlAltJ",
      "Ctrl−",
    ]);
  });
});

it("types in a text field when it has no ⌘, Ctrl or ⌥ and is no F key", () => {
  expect(["R", "Shift+R", "/", "Space", "Shift+F2", "F2", "Mod+R", "Alt+R"].filter(isBare)).toEqual([
    ...["R", "Shift+R", "/", "Space"],
  ]);
  expect(isBare(DEFAULT_KEYS["window.palette"])).toBe(false);
});
