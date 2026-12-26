import { useEffect, useState } from "react";
import { layerOpen } from "../ui/sheet-open.js";
import { pressed, typing, windowKey } from "./keys.js";

/** A card this new hasn't been read: a click or ⌘↵ on it was meant for the one it took the place of. */
export const UNREAD_MS = 500;

/** On these ↵ is theirs: it presses, picks or types. */
const TAKES_ENTER = "button, a, input, label, summary";

/** In a list j and k walk its rows (`focus.ts`). */
const walks = (key: string, target: EventTarget | null) =>
  (key === "j" || key === "k") && target instanceof Element && target.closest("[data-nav-list]") !== null;

/** A single key, such as R or ↵, anywhere in the window but in a text field or under a sheet, while `on`. */
/** Whether a press is `key`, `⇧R` with Shift, and no other modifier. */
function isSingle(e: KeyboardEvent, key: string): boolean {
  const shift = key.startsWith("⇧");
  return pressed(e, shift ? key.slice(1) : key) && e.shiftKey === shift && !e.metaKey && !e.ctrlKey && !e.altKey;
}

/** A single key, such as R, ⇧R or ↵, anywhere in the window but in a text field or under a sheet or menu, while `on`. */
export function useSingleKey(on: boolean, key: string, onPress: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isSingle(e, key)) return;
      if (e.defaultPrevented || e.repeat || typing(e.target) || layerOpen()) return;
      if (walks(key, e.target)) return;
      if (key === "Enter" && e.target instanceof Element && e.target.closest(TAKES_ENTER)) return;
      e.preventDefault();
      onPress();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, key, onPress]);
}

/**
 * ⌘↵ gives the open card's main answer from anywhere in the window while `on`. It never answers a card under a sheet or
 * menu, whose own ⌘↵ it may be, nor one that just took the place of another, so a held or doubled ⌘↵ answers only one.
 */
export function useAnswerKey(on: boolean, mac: boolean, onAnswer: () => void) {
  const [shownAt] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "enter" || e.defaultPrevented || e.repeat || typing(e.target) || layerOpen()) return;
      if (Date.now() - shownAt < UNREAD_MS) return;
      e.preventDefault();
      onAnswer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, mac, shownAt, onAnswer]);
}
