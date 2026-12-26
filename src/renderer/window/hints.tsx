// Hints (plan M2 K4, decision 0016, board *Hints* on canvas page J): f in normal mode puts a short label on everything
// that can be clicked in the window, or in the open sheet only; typing a label clicks it.
import { useEffect, useRef, useState } from "react";
import type { HintLetters } from "../../shared/settings.js";
import { isAside } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { typing } from "../keys.js";

/** Settings › Vim's Hint letters: home row first, so the commonest labels sit under the fingers, or a to z. */
const LETTERS: Record<HintLetters, string> = {
  "home-row": "asdfghjklqwertyuiopzxcvbnm",
  alphabet: "abcdefghijklmnopqrstuvwxyz",
};

const CLICKABLE = [
  "button:not(:disabled)",
  "a[href]",
  "input:not([type='hidden']):not(:disabled)",
  "textarea:not(:disabled)",
  "select:not(:disabled)",
  "summary",
  "[role='button']",
  "[role='tab']",
  "[role='option']",
  "[role='checkbox']",
  "[role='radio']",
  "[role='switch']",
  "[role='menuitem']",
].join(", ");

export interface Hint {
  label: string;
  el: HTMLElement;
  x: number;
  y: number;
}

/** Labels for n targets: one letter each while they fit, else two letters each, so no label starts another. */
function labels(n: number, letters: string): string[] {
  if (n <= letters.length) return [...letters.slice(0, n)];
  return Array.from(
    { length: n },
    (_, i) => `${letters[Math.floor(i / letters.length)]}${letters[i % letters.length]}`,
  );
}

type Edges = Pick<DOMRect, "left" | "top" | "right" | "bottom">;
const inBoth = (a: Edges, b: Edges): Edges => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});
/** Not a whole pixel: that is what a radio button drawn by its label keeps, and a zoomed window rounds it down. */
const isSeen = (e: Edges) => e.right - e.left >= 0.5 && e.bottom - e.top >= 0.5;

/** The part of `el` inside the window and inside every box that scrolls or clips it. */
function unclipped(el: HTMLElement): Edges {
  let part = inBoth(el.getBoundingClientRect(), {
    left: 0,
    top: 0,
    right: window.innerWidth,
    bottom: window.innerHeight,
  });
  if (!isSeen(part)) return part;
  let { position } = getComputedStyle(el);
  for (let box = el.parentElement; box && box !== document.body && position !== "fixed"; box = box.parentElement) {
    const css = getComputedStyle(box);
    // An absolute box is clipped by the one it is placed in, not by those between the two.
    if (position === "absolute" && css.position === "static") continue;
    position = css.position;
    if (css.overflow !== "visible") part = inBoth(part, box.getBoundingClientRect());
  }
  return part;
}

/** Down to where a sticky element that `el` isn't in covers a point, with what hangs under it; null where none does. */
function coveredTo(el: HTMLElement, x: number, y: number): number | null {
  let bottom = y;
  // jsdom lays nothing out, so it finds nothing at a point.
  let over = document.elementFromPoint?.(x, y) ?? null;
  while (over && !over.contains(el)) {
    bottom = Math.max(bottom, over.getBoundingClientRect().bottom);
    if (getComputedStyle(over).position === "sticky") return bottom;
    over = over.parentElement;
  }
  return null;
}

/** `part` of `el` without what is behind the headers that stick over the box it scrolls in. */
function uncovered(el: HTMLElement, part: Edges): Edges {
  let { top } = part;
  while (top < part.bottom) {
    const to = coveredTo(el, part.left + 1, top + 1);
    if (to === null) break;
    top = to;
  }
  return { ...part, top };
}

/** What can be clicked and is in sight, with where that begins: in the open sheet if there is one, else in the window. */
function hintsFor(root: ParentNode, letters: string): Hint[] {
  const shown = [...root.querySelectorAll<HTMLElement>(CLICKABLE)].flatMap((el) => {
    const inside = unclipped(el);
    if (!isSeen(inside) || el.closest('[hidden], [inert], [data-no-hints], [aria-hidden="true"]') !== null) return [];
    const part = uncovered(el, inside);
    return isSeen(part) ? [{ el, x: part.left, y: part.top }] : [];
  });
  const names = labels(shown.length, letters);
  return shown.slice(0, letters.length ** 2).map((s, i) => ({ ...s, label: names[i] ?? "" }));
}

/** A text field takes focus, as a click would put the caret there; anything else is clicked. */
function press(el: HTMLElement | SVGElement): void {
  if (typing(el)) el.focus();
  else if (el instanceof HTMLElement) el.click();
  // A button in a drawing on a surface is SVG, which has no `click`.
  else el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

/**
 * f, or the key bound to it, shows the hints; while they show, keys spell a label, Backspace takes a letter back, and
 * anything else (Esc, a key no label starts with, a click, the wheel) closes them without clicking. The listeners are
 * added once, before the Space leader's, so a key typed into a label never reaches the leader or the view, while f
 * under Space (feedback) is the leader's: it stops the key before it bubbles to the opener here. With Settings › Vim's
 * Vim keys off, f opens nothing.
 */
export function useHints(on: boolean, letters: HintLetters, mac: boolean): { hints: Hint[] | null; typed: string } {
  const [state, setState] = useState<{ hints: Hint[] | null; typed: string }>({ hints: null, typed: "" });
  const now = useRef(state);
  // Read through a ref, so the listeners stay added once, ahead of the leader's, when Settings › Vim changes.
  const settings = useRef({ on, letters, mac });
  settings.current = { on, letters, mac };
  useEffect(() => {
    const set = (next: { hints: Hint[] | null; typed: string }) => {
      now.current = next;
      setState(next);
    };
    const close = () => now.current.hints && set({ hints: null, typed: "" });
    const onOpen = (e: KeyboardEvent) => {
      const { on, letters, mac } = settings.current;
      if (!on || now.current.hints || e.defaultPrevented || e.repeat || !isKey(e, "hints", mac)) return;
      if ([...document.querySelectorAll('[role="menu"], [role="listbox"]')].some((m) => !isAside(m))) return;
      const sheet = [...document.querySelectorAll('[role="dialog"]')].filter((d) => !isAside(d));
      const hints = hintsFor(sheet.at(-1) ?? document, LETTERS[letters]);
      if (hints.length === 0) return;
      e.preventDefault();
      set({ hints, typed: "" });
    };
    const onKey = (e: KeyboardEvent) => {
      const { hints, typed } = now.current;
      if (!hints || ["Shift", "Meta", "Control", "Alt"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Backspace") return set({ hints, typed: typed.slice(0, -1) });
      const next = typed + e.key.toLowerCase();
      const left = hints.filter((h) => h.label.startsWith(next));
      if (left.length === 0) return close();
      const hit = left.find((h) => h.label === next);
      if (!hit) return set({ hints, typed: next });
      close();
      press(hit.el);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keydown", onOpen);
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("wheel", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keydown", onOpen);
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("wheel", close, true);
      window.removeEventListener("resize", close);
    };
  }, []);
  return state;
}

/** The labels over the window, each at its target's top-left corner, less the letters typed so far. */
export function HintLayer({ hints, typed }: { hints: readonly Hint[]; typed: string }) {
  return (
    <div className="kd-hints" aria-hidden="true">
      {hints
        .filter((h) => h.label.startsWith(typed))
        .map((h) => (
          <span key={h.label} className="kd-hint" style={{ left: h.x, top: h.y }}>
            {h.label.slice(typed.length)}
          </span>
        ))}
    </div>
  );
}
