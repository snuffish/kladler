// The window's shortcuts as they are bound (decision 1997): a handler asks `isKey`, and what shows a key asks
// `useKeys`, by the shortcut's id. Neither names a key itself, so a changed one acts and shows at once.

import { useSyncExternalStore } from "react";
import type { ShortcutId } from "../shared/default-keys.js";
import { fitsMenu, isBare, type KeyMap, keyOf, keyText } from "../shared/key-map.js";
import { isMac, typing } from "./keys.js";

declare global {
  /** The keys as they were bound when the window was made, from its preload. */
  var moonvaneKeys: KeyMap;
}

/** What a shortcut's chip shows. */
export type Chips = (id: ShortcutId) => string;

const chipsOf =
  (keys: KeyMap, mac: boolean): Chips =>
  (id) =>
    keyText(keys[id], mac);
const boundTo = (keys: KeyMap) => ({ keys, mac: chipsOf(keys, true), other: chipsOf(keys, false) });

let bound: ReturnType<typeof boundTo> | undefined;
const now = () => {
  bound ??= boundTo(globalThis.moonvaneKeys);
  return bound;
};
const listeners = new Set<() => void>();

export const boundKeys = (): KeyMap => now().keys;

/** Main's keys, each time one changes. */
export function setKeys(keys: KeyMap): void {
  bound = boundTo(keys);
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** Whether a press is the shortcut's key. One that types a letter or a sign never is, in a text field. */
export function isKey(e: KeyboardEvent, id: ShortcutId, mac = isMac()): boolean {
  const key = now().keys[id];
  return keyOf(e, mac) === key && !(isBare(key) && typing(e.target));
}

/** `isKey` for a shortcut of the application menu, which the page answers to only when the menu can't have its key. */
export const isMenuKey = (e: KeyboardEvent, id: ShortcutId, mac = isMac()): boolean =>
  !fitsMenu(now().keys[id]) && isKey(e, id, mac);

/** The text of each shortcut's chip as bound now, for words that are said once, such as a notice. */
export const chipsNow = (mac = isMac()): Chips => (mac ? now().mac : now().other);

/** The text of each shortcut's chip, drawn again when a key changes. */
export function useKeys(mac = isMac()): Chips {
  const chips = () => chipsNow(mac);
  return useSyncExternalStore(subscribe, chips, chips);
}
