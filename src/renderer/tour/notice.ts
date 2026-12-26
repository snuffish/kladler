// Notices the first time you use a feature for real (plan TR15): it listens beside the app and is never in its way. All it
// passes on is the feature's id. Nothing you do in the Tour counts, and the example is a page of its own, which has none
// of this.

import { type KeyMap, keyText } from "../../shared/key-map.js";
import { typing } from "../keys.js";
import { CONTROLS, nameOf } from "./control-name.js";
import type { Claims } from "./features/feature.js";
import { USES, type Use } from "./uses.js";

type Of<K extends string> = Extract<Use, Record<K, unknown>>;
const ofKind = <K extends "press" | "click" | "drop">(kind: K) =>
  Object.entries(USES).flatMap(([id, uses]) =>
    uses.filter((use): use is Of<K> => kind in use).map((use) => ({ id, ...use })),
  );
const PRESSES = ofKind("press");
const CLICKS = ofKind("click");
const DROPS = ofKind("drop");
const RIGHT_CLICKS = Object.keys(USES).filter((id) => USES[id]?.some((use) => "rightClick" in use));
/** The most keys that one use has. */
const MOST = Math.max(...PRESSES.map((use) => use.press.split(" ").length));

const NAMED: Record<string, string> = {
  ...{ Enter: "↵", Tab: "⇥", Escape: "Esc", " ": "Space", Backspace: "⌫", Home: "⇱", End: "⇲" },
  ...{ ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", PageUp: "⇞", PageDown: "⇟" },
};

/** A key as `press` has it, with the Mac's modifiers on every system. */
function chipOf(e: KeyboardEvent, mac: boolean): string {
  // ⌥ on a Mac writes another letter than the key has.
  const letter = e.altKey ? /^Key([A-Z])$/.exec(e.code)?.[1] : undefined;
  const cap = NAMED[e.key] ?? letter ?? e.key.toUpperCase();
  // A sign such as ? says by itself that Shift is down.
  const shift = e.shiftKey && (e.key in NAMED || /^[A-Z]$/.test(cap));
  return `${e.altKey ? "⌥" : ""}${shift ? "⇧" : ""}${(mac ? e.metaKey : e.ctrlKey) ? "⌘" : ""}${cap}`;
}

/** The keys of a use as they are bound here, as `chipOf` has them. */
const bound = (press: string, keys: KeyMap): string[] =>
  press.replace(/\{(leader|hints|command)\}/g, (_, id: keyof KeyMap) => keyText(keys[id], true)).split(" ");
const isKey = (want: string, chip: string | undefined) =>
  want.endsWith("1–9") ? /[1-9]$/.test(chip ?? "") && chip?.slice(0, -1) === want.slice(0, -3) : want === chip;

/** Whether `where` is in sight, and in the sheet on top when there is one. The leader's panel lists keys for what is under it. */
function inSight(where: string): boolean {
  const sheet = [...document.querySelectorAll('[role="dialog"]:not(.kd-leader)')]
    .filter((el) => el.checkVisibility())
    .at(-1);
  return [...document.querySelectorAll(where)].some(
    (el) => el.checkVisibility() && (!sheet || sheet.contains(el) || el.contains(sheet)),
  );
}

const startsWith = (field: Element, typed: string) =>
  (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value.startsWith(typed);

/** ↵ in an empty field sends and runs nothing. */
const isEmpty = (field: Element) =>
  (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.value.trim() === "";

/** Whether a control named `name` is the one a use calls `click`. */
const isNamed = (name: string, click: string) =>
  click === "" || click.endsWith("…")
    ? name.startsWith(click.replace(/…$/, ""))
    : name.startsWith(click) && /^…?([\s,·(]*\d.*)?$/.test(name.slice(click.length));

/** How many keys `wants` has when they are the last of `pressed`, else 0. */
function lengthOf(wants: string[], pressed: string[]): number {
  const last = pressed.slice(-wants.length);
  return last.length === wants.length && wants.every((want, i) => isKey(want, last[i])) ? wants.length : 0;
}

const isWhere = (use: Of<"press">, target: Element): boolean =>
  (!use.at || target.closest(use.at) !== null) &&
  (!use.typed || startsWith(target, use.typed)) &&
  !(use.alone && typing(target)) &&
  !(use.press === "↵" && isEmpty(target)) &&
  (!use.in || inSight(use.in));

/** Commands and settings are claims of their features, which are loaded once one is used. */
type Claim = { kind: "commands" | "line" | "settings"; name: string };

const PALETTE_COMMAND = '[id^="kd-palette-command-"]';

/** The palette's command that a row, or something on it, is for. */
function commandOf(row: Element | null | undefined): Claim[] {
  return row ? [{ kind: "commands", name: row.id.replace("kd-palette-command-", "") }] : [];
}

/** The palette's or the command line's command that ↵ runs now. */
function commandAt(target: Element): Claim[] {
  if (target.closest(".kd-palette-find"))
    return commandOf(document.querySelector(`${PALETTE_COMMAND}[aria-selected="true"]`));
  if (!(target instanceof HTMLInputElement && target.matches(".kd-cmd-input"))) return [];
  const names = [target.value, document.querySelector('.kd-cmd-row[aria-selected="true"] .kd-cmd-name')?.textContent];
  // What is written goes before the picked row, as the line has it.
  return names.flatMap((name) =>
    name ? [{ kind: "line", name: name.trim().replace(/^:/, "").split(" ")[0] ?? "" } as const] : [],
  );
}

/** The row of Settings that `control` changes, or its section where that has no rows of settings. */
function settingAt(control: Element): Claim[] {
  const row = control.closest(".kd-settings-row")?.querySelector('[id^="kd-row-"]');
  const section = control.closest(".kd-settings-page")?.getAttribute("aria-labelledby");
  const name = row?.id.replace("kd-row-", "") ?? section?.replace("kd-settings-", "");
  return name ? [{ kind: "settings", name }] : [];
}

async function claimedBy(claims: Claim[]): Promise<string[]> {
  if (claims.length === 0) return [];
  const { FEATURE_GROUPS } = await import("./features/index.js");
  const features = FEATURE_GROUPS.flatMap((g) => g.features);
  const has = (feature: Claims, { kind, name }: Claim) =>
    (feature[kind] as readonly string[] | undefined)?.includes(name);
  const first = claims.find((claim) => features.some((f) => has(f, claim)));
  return first ? features.filter((f) => has(f, first)).map((f) => f.id) : [];
}

/** Tells `used` of each feature you use, each time. Returns what stops it. */
export function notice(on: { mac: boolean; keys: () => KeyMap; used: (id: string) => void }): () => void {
  let pressed: string[] = [];
  const tell = (ids: Iterable<string>) => {
    for (const id of new Set(ids)) on.used(id);
  };
  const tellClaimed = (claims: Claim[]) => void claimedBy(claims).then(tell);
  // The Tour's own keys and clicks are no use, also while the focus is nowhere in it.
  const mine = (e: Event) =>
    e.target instanceof Element && (e.target.closest('[role="dialog"]') !== null || !inSight(".kd-tour-nav"));

  const onKey = (e: KeyboardEvent) => {
    if (!(e.target instanceof Element) || !mine(e) || ["Shift", "Meta", "Control", "Alt"].includes(e.key)) return;
    const { target } = e;
    pressed = [...pressed, chipOf(e, on.mac)].slice(-MOST);
    const keys = on.keys();
    // Looked for before the app answers, which may take away what the key was for.
    const meant = PRESSES.flatMap((use) => {
      const length = lengthOf(bound(use.press, keys), pressed);
      return length > 0 && isWhere(use, target) ? [{ ...use, length }] : [];
    });
    const claims = e.key === "Enter" ? commandAt(target) : [];
    setTimeout(() => {
      // A key the app did nothing with is not a use, unless the application menu has it.
      const done = meant.filter((use) => e.defaultPrevented || use.menu);
      // "] C" is the next change, not C's comment.
      const most = Math.max(...done.map((use) => use.length));
      tell(done.filter((use) => use.length === most).map((use) => use.id));
      if (e.defaultPrevented) tellClaimed(claims);
    });
  };
  const onClick = (e: MouseEvent) => {
    const { target } = e;
    if (!(target instanceof Element) || !mine(e)) return;
    pressed = [];
    const control = target.closest(CONTROLS);
    const name = control ? nameOf(control) : "";
    // Where any control counts, so does what is none but is named itself, as the ruler's marks are.
    const isOn = (use: Of<"click">) =>
      !(use.opens && e.detail === 1) &&
      ((control !== null && isNamed(name, use.click) && (!use.in || control.closest(use.in) !== null)) ||
        (use.click === "" && use.in !== undefined && target.matches(use.in)));
    tell(CLICKS.filter(isOn).map((use) => use.id));
    if (control) tellClaimed([...commandOf(target.closest(PALETTE_COMMAND)), ...settingAt(control)]);
  };
  // A pick moved with the arrows, and a menu, which send no click.
  const onChange = (e: Event) => {
    if (e.target instanceof Element && mine(e)) tellClaimed(settingAt(e.target));
  };
  const onDrop = (e: Event) => {
    if (!(e.target instanceof Element) || !mine(e)) return;
    const { target } = e;
    const meant = DROPS.filter((use) => target.closest(use.drop)).map((use) => use.id);
    setTimeout(() => e.defaultPrevented && tell(meant));
  };
  const onMenu = (e: Event) => mine(e) && setTimeout(() => e.defaultPrevented && tell(RIGHT_CLICKS));

  window.addEventListener("keydown", onKey, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("change", onChange, true);
  window.addEventListener("drop", onDrop, true);
  window.addEventListener("contextmenu", onMenu, true);
  return () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("change", onChange, true);
    window.removeEventListener("drop", onDrop, true);
    window.removeEventListener("contextmenu", onMenu, true);
  };
}
