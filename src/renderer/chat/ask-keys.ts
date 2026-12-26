import { useEffect, useRef, useState } from "react";
import { layerOpen } from "../../ui/sheet-open.js";
import { UNREAD_MS } from "../answer-key.js";
import { pressed, typing } from "../keys.js";

/** What each key of a question does. */
export type AskActs = Partial<Record<"Enter" | "e" | "i" | "o" | "Escape", () => void>>;

/**
 * The keys of a question in the chat's column, while `on`: before any other of the window's, as a card or a full pane may have the same
 * one. A press before you can have read it does nothing.
 */
export function useAskKeys(on: boolean, acts: AskActs) {
  const [shownAt] = useState(Date.now);
  const latest = useRef(acts);
  latest.current = acts;
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      const key = (["Enter", "e", "i", "o", "Escape"] as const).find((k) => latest.current[k] && pressed(e, k));
      if (!key || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || layerOpen()) return;
      // On a button ↵ presses that one.
      if (key === "Enter" && e.target instanceof Element && e.target.closest("button, a")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat && Date.now() - shownAt >= UNREAD_MS) latest.current[key]?.();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on, shownAt]);
}
