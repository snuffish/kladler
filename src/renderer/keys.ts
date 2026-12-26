// MoonVane's window keys in one place (plan M2 S4): what the window answers to. What the `?` sheet lists is
// in `shortcuts/shortcut-groups.ts`, which loads with it.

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
