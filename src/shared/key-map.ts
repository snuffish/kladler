// The key map (decisions 0022 and 1997): how a shortcut's key is written, read from a press and shown, which main and
// the page share. Main reads and checks `keys.json`: src/main/settings/key-map.ts. The defaults are apart, in
// `default-keys.ts`, so the window's first paint doesn't load them.

import type { ShortcutId } from "./default-keys.js";
import type { VimSettings } from "./settings.js";

/** Each shortcut's key as it is bound now. */
export type KeyMap = Record<ShortcutId, string>;

/** What the main window's Vim-style keys read: Settings › Vim's settings and the key map. */
export type VimKeys = VimSettings & { keys: KeyMap };

/** Settings › Vim's rows that rebind a key, by the entry each changes. */
export const KEY_ROWS = { leaderKey: "leader", hintKey: "hints", commandKey: "command" } as const;
export type KeyRow = keyof typeof KEY_ROWS;
export const isKeyRow = (key: unknown): key is KeyRow => typeof key === "string" && key in KEY_ROWS;

/** The start of the argument that gives a new window its keys, so its first paint has them. */
export const KEYS_ARGUMENT = "--moonvane-keys=";

/** What a key press has of a `KeyboardEvent`. */
export type Press = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"> & {
  getModifierState?: (key: string) => boolean;
};

/** Keys that are no key by themselves: they change the next one. */
const MODIFIERS = /^(Shift|Meta|Control|Alt|AltGraph|CapsLock|Fn|Process|Unidentified)$/;

type Mods = Record<"mod" | "ctrl" | "alt" | "shift", boolean>;

const write = ({ mod, ctrl, alt, shift }: Mods, key: string) =>
  `${mod ? "Mod+" : ""}${ctrl ? "Ctrl+" : ""}${alt ? "Alt+" : ""}${shift ? "Shift+" : ""}${key}`;

function modsOf(e: Press, mac: boolean): Mods {
  // AltGr types a sign, and Windows sends it as Ctrl+Alt.
  if (e.getModifierState?.("AltGraph")) return { mod: false, ctrl: false, alt: false, shift: e.shiftKey };
  return { mod: mac ? e.metaKey : e.ctrlKey, ctrl: mac && e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
}

/** Whether a key is one sign, in any alphabet's layout: ⇧ and ⌥ only help to type it. */
export const isSign = (key: string): boolean => /^[^\p{L}\p{N}\s]$/u.test(key);

/**
 * A key press as `keys.json` writes it: `Mod` is ⌘ on a Mac and Ctrl elsewhere, a letter is a capital, and a sign is
 * the sign itself however the layout types it. Null for a modifier alone, or a key the system has.
 */
export function keyOf(e: Press, mac: boolean): string | null {
  const { key } = e;
  // Elsewhere ⌘ is the system's own key.
  if (MODIFIERS.test(key) || (!mac && e.metaKey)) return null;
  const mods = modsOf(e, mac);
  // On a Mac ⌥ types signs too: Swerty has [ on ⌥8.
  const asSign = () => write({ ...mods, alt: mods.alt && !mac, shift: false }, key);
  if (/^[!-/:-@[-`{-~]$/.test(key)) return asSign();
  // With ⌥ a letter types another one or starts one, so its place on the keyboard says which it is.
  const place = mods.alt ? /^(?:Key|Digit)(.)$/.exec(e.code)?.[1] : undefined;
  if (place) return write(mods, place);
  if (key === "Dead") return null;
  if (isSign(key)) return asSign();
  return write(mods, key === " " ? "Space" : key.length === 1 ? key.toUpperCase() : key);
}

/** Whether a key types a letter or a sign, so that it can't act in a text field: no ⌘, Ctrl or ⌥, and no F key. */
export const isBare = (key: string): boolean => !/^(Mod|Ctrl|Alt)\+|^(Shift\+)?F\d+$/.test(key);

/**
 * Whether the system can hold a key for MoonVane, in the application menu or for every app: with ⌘, Ctrl or ⌥, or an F
 * key, or it would never reach a text field again. Of the letters and signs only those that every layout has as they are.
 */
export const fitsMenu = (key: string): boolean => !isBare(key) && /(^|\+)([A-Z\d,.]|[A-Z][a-z]+|F\d+)$/.test(key);

/** What a key's chip has for a key that is not its own letter or sign. */
const NAMES: Record<string, string> = {
  Backspace: "⌫",
  Enter: "↵",
  "-": "−",
};

/** A key as `keys.json` writes it (`Mod+Shift+R`), as its chip shows it: ⇧⌘R on a Mac, Ctrl⇧R elsewhere. */
export function keyText(key: string, mac: boolean): string {
  const last = key.replace(/^(\w+\+)*(?=.)/, "");
  const has = (mod: string, text: string) => (`+${key}`.includes(`+${mod}+`) ? text : "");
  const mods = mac
    ? has("Ctrl", "⌃") + has("Alt", "⌥") + has("Shift", "⇧") + has("Mod", "⌘")
    : has("Mod", "Ctrl") + has("Alt", "Alt") + has("Shift", "⇧");
  return mods + (NAMES[last] ?? last);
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
