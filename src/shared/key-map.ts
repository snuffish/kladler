// The key map's shape and defaults (decision 0022), which main and the page both read. Main reads and checks the file:
// src/main/settings/key-map.ts.

import type { VimSettings } from "./settings.js";

/** The keys a key map rebinds: each is `Space` or one character, as `KeyboardEvent.key` gives it. */
export type KeyMap = { leader: string; hints: string; command: string };

/** What the main window's Vim-style keys read: Settings › Vim's settings and the key map. */
export type VimKeys = VimSettings & { keys: KeyMap };

export const DEFAULT_KEY_MAP: KeyMap = { leader: "Space", hints: "f", command: ":" };

/** Settings › Vim's rows that rebind a key, by the entry each changes. */
export const KEY_ROWS = { leaderKey: "leader", hintKey: "hints", commandKey: "command" } as const;
export type KeyRow = keyof typeof KEY_ROWS;

/** What a key's chip has for a key that is not its own letter or sign. */
const NAMES: Record<string, string> = {
  Backspace: "⌫",
  "-": "−",
};

/** A key as `keys.json` writes it (`Mod+Shift+R`), as its chip shows it: ⇧⌘R on a Mac, Ctrl⇧R elsewhere. */
export function keyText(key: string, mac: boolean): string {
  const last = key.slice(key.lastIndexOf("+", key.length - 2) + 1);
  const has = (mod: string) => key.startsWith(`${mod}+`) || key.includes(`+${mod}+`);
  const mods = mac
    ? `${has("Alt") ? "⌥" : ""}${has("Shift") ? "⇧" : ""}${has("Mod") ? "⌘" : ""}`
    : `${has("Mod") ? "Ctrl" : ""}${has("Alt") ? "Alt" : ""}${has("Shift") ? "⇧" : ""}`;
  return mods + (NAMES[last] ?? (last.length === 1 ? last.toUpperCase() : last));
}

/** The Mac's modifiers, in any text that names a key, as `keyText` writes them on this system. */
export const systemText = (text: string, mac: boolean): string =>
  mac
    ? text
    : text.replace(
        /[⇧⌥⌘]+/g,
        (mods) =>
          `${mods.includes("⌘") ? "Ctrl" : ""}${mods.includes("⌥") ? "Alt" : ""}${mods.includes("⇧") ? "⇧" : ""}`,
      );
