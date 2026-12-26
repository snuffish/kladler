// MoonVane's window keys in one place (plan M2 S4): what the window answers to. What the `?` sheet lists is
// in `shortcuts/shortcut-groups.ts`, which loads with it.

import type { ShortcutId } from "../shared/default-keys.js";
import type { Chips } from "./bound-keys.js";

/** A view's scope, which the `?` sheet opens on; Space is a tab of its own that no view opens on. */
export type ShortcutScope =
  "Everywhere" | "Needs you" | "PRs" | "Session" | "Coordinator" | "Surface" | "Review" | "DevOps";

/** The key pressed with ⌘ on a Mac, or Ctrl elsewhere, "⇧" first with Shift ("⇧r"); null for anything else. */
export function windowKey(e: KeyboardEvent, mac: boolean): string | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey ? `${e.shiftKey ? "⇧" : ""}${e.key.toLowerCase()}` : null;
}

/** Whether a key press types `key`, a letter in either case. */
export function pressed(e: KeyboardEvent, key: string): boolean {
  return e.key.toLowerCase() === key.toLowerCase();
}

/** Inputs that take no text: a key pressed on one is still a shortcut. */
const PICKS = /^(radio|checkbox|button|submit|reset)$/;

/** Whether a key went into a text field, where single keys are text, not shortcuts. A review's code takes no text. */
export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !PICKS.test(target.type);
  return (
    (target.isContentEditable && !target.closest('[aria-readonly="true"]')) ||
    /^(TEXTAREA|SELECT)$/.test(target.tagName)
  );
}

/** Whether this window runs on macOS, where shortcuts use ⌘ instead of Ctrl. */
export const isMac = () => typeof navigator !== "undefined" && (navigator.userAgent?.includes("Macintosh") ?? false);

/** The chip for a ⌘ (Ctrl) key: ⌘N and ⇧⌘R on a Mac, CtrlN and Ctrl⇧R elsewhere. */
export function modKey(mac: boolean, key: string, shift = false): string {
  if (mac) return `${shift ? "⇧" : ""}⌘${key}`;
  return `Ctrl${shift ? "⇧" : ""}${key}`;
}

/** The chip for an ⌥ (Alt) key: ⌥↵ on a Mac, Alt↵ elsewhere. */
export const altKey = (mac: boolean, key: string) => `${mac ? "⌥" : "Alt"}${key}`;

/** One key the panel lists: the key after Space, what it does, and the chip of the key that does the same, if any. */
export interface LeaderRow {
  key: string;
  name: string;
  also: string;
  /** Acts on the shown session, so it does nothing while none is shown. */
  off: boolean;
}

export interface LeaderGroup {
  title: string;
  rows: LeaderRow[];
}

/**
 * The Space leader's keys as they are bound (plan M2 K3, decision 0016): the which-key panel's columns, in the board's
 * order. `review`: a teammate's pull request is open, for zen mode.
 */
export function leaderGroups(
  mac: boolean,
  chip: Chips,
  { session, panes, review, message }: { session: boolean; panes: boolean; review: boolean; message: boolean },
): LeaderGroup[] {
  const fixed = (key: string, name: string, also = "", off = false): LeaderRow => ({ key, name, also, off });
  // The panel writes a letter small, as you press it.
  const row = (id: ShortcutId, name: string, also?: ShortcutId, off = false): LeaderRow => {
    const key = chip(id);
    return fixed(key.length === 1 ? key.toLowerCase() : key, name, also && chip(also), off);
  };
  return [
    {
      title: "Go to",
      rows: [
        row("space.needsYou", "Needs you", "window.needsYou"),
        row("space.nextCard", "Next card that waits", "window.nextCard"),
        row("space.pulls", "Pull requests", "window.pulls"),
        row("space.devops", "DevOps", "window.devops"),
        row("space.history", "History", "window.history"),
        row("space.home", "Home", "window.home"),
        fixed("1–9", "Workspace 1 to 9", modKey(mac, "1–9")),
      ],
    },
    {
      title: "Session",
      rows: [
        row("space.newSession", "Start a session", "window.newSession"),
        row("space.review", "Review or the session", "session.review", !session),
        row("space.subagents", "Subagents", "session.subagents", !session),
        row("space.message", "Message box", "session.message", !message),
      ],
    },
    {
      title: "Window",
      rows: [
        row("space.paneLeft", "Focus the pane on the left"),
        row("space.paneRight", "Focus the pane on the right"),
        fixed("w", "Pane keys", "", !panes),
        row("space.zen", "Zen mode", "pull.zen", !review),
        row("space.sidebar", "Fold or unfold the sidebar", "window.sidebar"),
        row("space.theme", "Light or dark"),
        row("space.settings", "Settings", "window.settings"),
      ],
    },
    {
      title: "More",
      rows: [
        row("space.command", "Command line"),
        row("space.earlier", "Earlier messages"),
        row("space.feedback", "Send feedback", "window.feedback"),
        row("space.shortcuts", "Every key"),
      ],
    },
  ];
}

/**
 * The panel after Space w (plan M8 WS5, board *Workspace · A*): keys for the shown session's workspace. After Space w
 * m, the panes it can go into.
 */
export function paneGroups(typed: "w" | "wm"): LeaderGroup[] {
  const row = (key: string, name: string): LeaderRow => ({ key, name, also: "", off: false });
  if (typed === "wm") {
    return [
      {
        title: "Into the pane",
        rows: [row("h", "On the left"), row("j", "Below"), row("k", "Above"), row("l", "On the right")],
      },
    ];
  }
  return [
    {
      title: "Focus",
      rows: [
        row("h", "The pane on the left"),
        row("j", "The pane below"),
        row("k", "The pane above"),
        row("l", "The pane on the right"),
      ],
    },
    {
      title: "Move to the side",
      rows: [
        row("H", "Left of the layout"),
        row("J", "Foot of the layout"),
        row("K", "Top of the layout"),
        row("L", "Right of the layout"),
      ],
    },
    {
      title: "Split",
      rows: [row("v", "Its tab out to the right"), row("s", "Its tab out below"), row("m", "Into a pane, as a tab")],
    },
    {
      title: "Pane",
      rows: [
        row("x", "To a row of its own"),
        row("=", "Even out the sizes"),
        row("z", "Maximize or restore it"),
        row("f", "Maximize the stage or the plan"),
      ],
    },
  ];
}
