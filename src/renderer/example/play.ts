// Plays a demonstration's steps in the example (plan TR7): does what a person would do, with the keys and controls the
// app really has, and holds each step to what it says must show. So it is also what tells that a demonstration is right.

import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import { type KeyMap, keyText } from "../../shared/key-map.js";
import { UNREAD_MS } from "../chat/answer-key.js";
import { isMac } from "../keys.js";
import { CONTROLS, nameOf, plain } from "../tour/control-name.js";
import type { Act, Shown, Step } from "../tour/features/demonstration.js";
import { written } from "../tour/features/feature.js";
import { focused, pointAt } from "./focus.js";
import { rest, time } from "./pace.js";
import { aim, goTo, keyDown, keyUp, pressDown } from "./pointer.js";

/** How long what a step needs, or says must show, is waited for. */
const MOST_WAIT_MS = 4000;
const LOOK_MS = 25;
/** Between two things done, for the app to draw the first. */
const BEAT_MS = 80;
/** Between two letters, and the most that a whole text takes. */
const LETTER_MS = 48;
const TEXT_MS = 1600;
/** How long nothing is drawn before a step starts, and how long that is waited for. */
const STILL_MS = 60;
const MOST_STILL_MS = 1000;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Drawn where it can be seen, which text for a screen reader alone isn't: that is in a box of one pixel. */
function isShown(el: Element): boolean {
  const { width, height } = el.getBoundingClientRect();
  // A dropdown may lie unseen over what draws it, where a click still reaches it.
  const opacityProperty = !(el instanceof HTMLSelectElement);
  return width > 1 && height > 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty });
}

/** The shown element among `among` that is called `name`, or else the first whose name starts with it. */
function called(name: string, among: string, within: ParentNode = document): HTMLElement | undefined {
  const all = [...within.querySelectorAll<HTMLElement>(among)].filter(isShown).map((el) => ({ el, is: nameOf(el) }));
  return (all.find((c) => c.is === name) ?? all.find((c) => c.is.startsWith(name)))?.el;
}

/** `el`, or for one that leaves its layout to its children, the element that has a box around them. */
const boxOf = (el: Element | null): Element | null =>
  el && getComputedStyle(el).display === "contents" ? boxOf(el.parentElement) : el;

/** The innermost shown element that has `text`, also when it is in several parts. */
function withText(text: string, within: Element = document.body): Element | undefined {
  if (!plain(within.textContent).includes(text)) return undefined;
  const inside = [...within.children].filter((child) => plain(child.textContent).includes(text));
  if (inside.length === 0) {
    const box = boxOf(within);
    return box && isShown(box) ? box : undefined;
  }
  for (const child of inside) {
    const found = withText(text, child);
    if (found) return found;
  }
  return undefined;
}

const PICKED = '[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"], [aria-current], :checked';

function find(shown: Shown): Element | undefined {
  if (typeof shown !== "string") {
    if ("gone" in shown) return find(shown.gone) ? undefined : document.body;
    const picked = [...document.querySelectorAll(PICKED)];
    // A picked option may be hidden behind the label that draws it.
    return picked.find((el) =>
      [el, el.closest("label")].some((on) => on && isShown(on) && nameOf(on).startsWith(shown.picked)),
    );
  }
  const field = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")];
  // A button drawn as an icon alone has its words in its label.
  const icons = [...document.querySelectorAll("button[aria-label]")];
  return (
    withText(shown) ??
    field.find((f) => plain(f.value || f.placeholder).includes(shown) && isShown(f)) ??
    icons.find((b) => nameOf(b).startsWith(shown) && isShown(b))
  );
}

/** What `look` finds, once it does; throws `missing` when it never does. */
async function until<T>(look: () => T | undefined, missing: string): Promise<T> {
  const last = time() + MOST_WAIT_MS;
  for (;;) {
    const found = look();
    if (found !== undefined) return found;
    if (time() > last) throw new Error(missing);
    await wait(LOOK_MS);
  }
}

/** Ends once the page has stopped changing: code gets its colours late, and the cursor in it is then set back. */
async function still(): Promise<void> {
  const from = time();
  let changed = from;
  const watch = new MutationObserver(() => {
    changed = time();
  });
  watch.observe(document.body, { subtree: true, childList: true, characterData: true });
  while (time() - changed < STILL_MS && time() - from < MOST_STILL_MS) await wait(LOOK_MS);
  watch.disconnect();
}

const NAMED: Record<string, string> = {
  ...{ "↵": "Enter", Esc: "Escape", Tab: "Tab", Space: " ", "⌫": "Backspace", "−": "-" },
  ...{ "↑": "ArrowUp", "↓": "ArrowDown", "←": "ArrowLeft", "→": "ArrowRight" },
};

/** One press as the browser would tell it: "⇧⌘P", "J" for the letter alone, "⇧R" with Shift, or a key as it is bound. */
export function keyEvent(chip: string, keys: KeyMap): KeyboardEventInit {
  const bound = chip.replace(/^\{(leader|hints|command)\}$/, (_, id: keyof KeyMap) => keyText(keys[id], true));
  const [, mods = "", cap = ""] = /^([⌃⌥⇧⌘]*)(.+)$/u.exec(bound) ?? [];
  const shiftKey = mods.includes("⇧");
  const command = mods.includes("⌘");
  const code = /^[a-z]$/i.test(cap) ? `Key${cap.toUpperCase()}` : /^\d$/.test(cap) ? `Digit${cap}` : "";
  return {
    ...{ bubbles: true, cancelable: true, composed: true, shiftKey, altKey: mods.includes("⌥"), code },
    ...{ metaKey: command && isMac(), ctrlKey: mods.includes("⌃") || (command && !isMac()) },
    // F2 and Delete are called what their caps say.
    key: NAMED[cap] ?? (cap.length > 1 ? cap : shiftKey ? cap.toUpperCase() : cap.toLowerCase()),
  };
}

const ARROWS: Record<string, [direction: "forward" | "backward", by: "character" | "line"]> = {
  ...{ ArrowRight: ["forward", "character"], ArrowLeft: ["backward", "character"] },
  ...{ ArrowDown: ["forward", "line"], ArrowUp: ["backward", "line"] },
};

/** Does what the browser does with a key that the app left to it. */
function pressOn(on: HTMLElement, { key = "", shiftKey }: KeyboardEventInit): void {
  const [direction, by] = ARROWS[key] ?? [];
  if (on.isContentEditable && direction) getSelection()?.modify(shiftKey ? "extend" : "move", direction, by);
  else if (on.matches("button, summary, a[href]")) {
    if (key === "Enter" || (key === " " && !on.matches("a"))) on.click();
  } else if (key === "Enter" && on instanceof HTMLInputElement) on.form?.requestSubmit();
}

/** Presses a key where the focus is. */
function press(init: KeyboardEventInit): void {
  const on = focused();
  if (on.dispatchEvent(new KeyboardEvent("keydown", init)) && on instanceof HTMLElement) pressOn(on, init);
  // The browser says it only later. Code that gets its colours before that would put the cursor back where it was.
  document.dispatchEvent(new Event("selectionchange"));
  on.dispatchEvent(new KeyboardEvent("keyup", init));
}

/**
 * Moves the pointer to the middle of `el`: the element drawn there, which is one in `el` when it has any, and what a
 * mouse event there says of itself.
 */
function point(el: HTMLElement) {
  el.scrollIntoView({ block: "nearest" });
  const box = el.getBoundingClientRect();
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const drawn = document.elementFromPoint(at.clientX, at.clientY);
  const hit = drawn instanceof HTMLElement && el.contains(drawn) ? drawn : el;
  // Lists tell by the place on the screen whether the pointer moved.
  const screen = { screenX: window.screenX + at.clientX, screenY: window.screenY + at.clientY };
  const init = { bubbles: true, cancelable: true, composed: true, view: window, ...at, ...screen };
  const pointer = { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true };
  pointAt(hit);
  hit.dispatchEvent(new PointerEvent("pointerover", pointer));
  hit.dispatchEvent(new MouseEvent("mouseover", init));
  hit.dispatchEvent(new PointerEvent("pointermove", pointer));
  hit.dispatchEvent(new MouseEvent("mousemove", init));
  return { hit, init, pointer };
}

const FOCUSABLE = "button, a[href], input, textarea, select, summary, [tabindex]";

/** Presses the mouse on `el`, for the `nth` time in a row. */
function click(el: HTMLElement, nth = 1): void {
  const { hit, init, pointer } = point(el);
  const mouse = { ...init, detail: nth };
  hit.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  if (hit.dispatchEvent(new MouseEvent("mousedown", { ...mouse, buttons: 1 })))
    (hit.closest("label")?.control ?? hit.closest<HTMLElement>(FOCUSABLE))?.focus();
  hit.dispatchEvent(new PointerEvent("pointerup", pointer));
  hit.dispatchEvent(new MouseEvent("mouseup", mouse));
  hit.dispatchEvent(new MouseEvent("click", mouse));
}

function clickTwice(el: HTMLElement): void {
  click(el);
  click(el, 2);
  const { hit, init } = point(el);
  hit.dispatchEvent(new MouseEvent("dblclick", { ...init, detail: 2 }));
}

function openMenu(el: HTMLElement): void {
  const { hit, init, pointer } = point(el);
  const right = { button: 2, buttons: 2 };
  hit.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, ...right }));
  if (hit.dispatchEvent(new MouseEvent("mousedown", { ...init, ...right })))
    hit.closest<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
  hit.dispatchEvent(new MouseEvent("contextmenu", { ...init, ...right }));
  hit.dispatchEvent(new PointerEvent("pointerup", { ...pointer, button: 2 }));
  hit.dispatchEvent(new MouseEvent("mouseup", { ...init, button: 2 }));
}

/** The middle of `el`, once it is in sight. */
function middleOf(el: Element) {
  el.scrollIntoView({ block: "nearest" });
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
}

/** Where `text` is in `el`; the whole of `el` when it stands in several parts. */
function rangeOf(text: string, el: Element): Range {
  const range = document.createRange();
  range.selectNodeContents(el);
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const from = node.textContent?.indexOf(text) ?? -1;
    if (from < 0) continue;
    range.setStart(node, from);
    range.setEnd(node, from + text.length);
    break;
  }
  return range;
}

/** Selects `text` as a drag of the mouse over it does. Code that gets its colours meanwhile is drawn anew. */
async function select(text: string): Promise<void> {
  const first = await until(() => withText(text), `“${text}” wasn't there to select.`);
  const drawn = () => withText(text) ?? first;
  const take = () => {
    const range = rangeOf(text, drawn());
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return range;
  };
  first.scrollIntoView({ block: "nearest" });
  const [start] = rangeOf(text, first).getClientRects();
  if (start) await goTo({ x: start.left, y: start.top + start.height / 2 });
  await aim();
  const el = drawn();
  const { init, pointer } = point(el as HTMLElement);
  el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  if (el.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 })))
    el.closest<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
  const end = [...take().getClientRects()].at(-1);
  if (end) await goTo({ x: end.right, y: end.top + end.height / 2 });
  if (!el.isConnected) take();
  drawn().dispatchEvent(new PointerEvent("pointerup", pointer));
  drawn().dispatchEvent(new MouseEvent("mouseup", init));
}

/** Picks the option that starts with `text` in a dropdown, as typing its first letters does. */
function pickIn(field: HTMLSelectElement, text: string): void {
  const option = [...field.options].find((o) => plain(o.textContent).startsWith(text));
  if (!option) throw new Error(`“${text}” isn't one of the choices.`);
  field.value = option.value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

const isField = (el: Element) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

async function write(text: string): Promise<void> {
  // A sheet or a palette that opened just now may still be loading.
  const field = await until(() => {
    const el = focused();
    return isField(el) ? el : undefined;
  }, "No field was open to write in.");
  if (field instanceof HTMLSelectElement) {
    pickIn(field, text);
    return;
  }
  // On from what stands there when the text goes on from it, and else in its place, as typed over a selection.
  let typed = text.startsWith(field.value) && text !== field.value ? field.value.length : 0;
  while (typed < text.length) {
    typed += 1;
    const now = focused();
    // What the first letters did may have drawn the field anew.
    put(field.isConnected || !isField(now) ? field : (now as HTMLInputElement), text.slice(0, typed));
    await rest(Math.min(LETTER_MS, TEXT_MS / text.length));
  }
}

/** Has `field` hold `text`, as if it had just been typed. */
function put(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  // React keeps a field's value itself, and hears of a new one only when it is set past what it put on the element.
  const own = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  // It is told as an input method tells it: a menu that opens on what you type hears a lone input event as the app's.
  field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  Object.getOwnPropertyDescriptor(own, "value")?.set?.call(field, text);
  field.dispatchEvent(
    new InputEvent("input", { bubbles: true, data: text, inputType: "insertText", isComposing: true }),
  );
  field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: text }));
}

/**
 * The keys for these steps, which say and press the first ones: only the leader, hint and command line keys are as you
 * bound them, but where a step presses the same letter for something else, since the window would take that press.
 */
export function keysFor(steps: readonly Step[], keys: KeyMap): KeyMap {
  const pressed = steps.flatMap(({ does }) => does.flatMap((one) => ("press" in one ? one.press.split(" ") : [])));
  const { leader, hints, command } = keys;
  if ([leader, hints, command].some((key) => pressed.includes(keyText(key, true)))) return DEFAULT_KEYS;
  return { ...DEFAULT_KEYS, leader, hints, command };
}

/** What the example has for its steps: the keys as they are bound, and what can happen from outside the window. */
export type Stage = { keys: KeyMap; happens: Record<string, () => void> };

/** Finds the control `name`, once it is there, and again as it is drawn by then. */
async function control(name: string, region: string | undefined): Promise<() => HTMLElement> {
  const look = () => {
    const within = region === undefined ? document : called(region, "[aria-label], [aria-labelledby]");
    // What only the mouse uses, such as a mark on the overview ruler, is called what its tooltip says.
    return within && (called(name, CONTROLS, within) ?? called(name, "[title]", within));
  };
  const first = await until(look, `“${name}” wasn't there to click.`);
  return () => look() ?? first;
}

/** Goes to the control `name` with the pointer, and does something to it there, as it is drawn by then. */
async function on(name: string, region: string | undefined, then: (el: () => HTMLElement) => unknown): Promise<void> {
  const el = await control(name, region);
  await goTo(middleOf(el()));
  point(el());
  await aim();
  await then(el);
}

async function pressAll(chips: string, keys: KeyMap): Promise<void> {
  const all = chips.split(" ");
  for (const [i, chip] of all.entries()) {
    // As for a click on a card.
    if (chip === "⌘↵") await wait(UNREAD_MS);
    await keyDown(chip, keys, i === 0);
    press(keyEvent(chip, keys));
    await wait(BEAT_MS);
    await keyUp(i === all.length - 1);
  }
}

/** Types what the hint nearest to `el`'s corner says. Which letters those are goes by all that is in sight. */
async function typeHint(el: HTMLElement, keys: KeyMap): Promise<void> {
  const { x, y } = el.getBoundingClientRect();
  const away = (hint: HTMLElement) =>
    Math.hypot(Number.parseFloat(hint.style.left) - x, Number.parseFloat(hint.style.top) - y);
  const [nearest] = [...document.querySelectorAll<HTMLElement>(".kd-hint")].sort((a, b) => away(a) - away(b));
  if (!nearest) throw new Error("No hints were there to type.");
  await pressAll([...plain(nearest.textContent)].join(" "), keys);
}

async function act(does: Act, { keys, happens }: Stage): Promise<void> {
  if ("press" in does) {
    if (does.unless === undefined || !find(does.unless)) await pressAll(does.press, keys);
  } else if ("click" in does) {
    await on(does.click, does.in, async (el) => {
      // Nor does it take a click on one.
      if (el().closest(".kd-band")) await wait(UNREAD_MS);
      await pressDown();
      (does.twice ? clickTwice : click)(el());
    });
  } else if ("point" in does) await on(does.point, does.in, (el) => point(el()));
  else if ("menu" in does) {
    await on(does.menu, does.in, async (el) => {
      await pressDown();
      openMenu(el());
    });
  } else if ("hint" in does) await typeHint((await control(does.hint, does.in))(), keys);
  else if ("select" in does) await select(does.select);
  else if ("write" in does) await write(does.write);
  else {
    const happen = happens[does.happens];
    if (!happen) throw new Error(`Nothing is called “${does.happens}”.`);
    happen();
  }
  await wait(BEAT_MS);
}

function wordsFor(shown: Shown): string {
  if (typeof shown === "string") return `“${shown}” didn't show.`;
  return "gone" in shown ? `“${shown.gone}” didn't leave.` : `“${shown.picked}” wasn't picked.`;
}

/** What a step shows, with the keys as this computer writes them: "Cart totals⌘1" is "Cart totalsCtrl1" on Linux. */
function shownHere(shown: Shown, keys: KeyMap): Shown {
  const here = (text: string) => written(text, isMac(), keys);
  if (typeof shown === "string") return here(shown);
  return "gone" in shown ? { gone: here(shown.gone) } : { picked: here(shown.picked) };
}

/** Plays one step, and ends once what it shows is there; throws in words for the user what was missing. */
export async function play({ does, shows: wanted }: Step, stage: Stage): Promise<void> {
  const shows = shownHere(wanted, stage.keys);
  // Else the step would pass without having done anything.
  if (does.length > 0 && find(shows)) throw new Error(`What it should show was there before it.`);
  if (does.length > 0) await still();
  for (const one of does) await act(one, stage);
  const there = await until(() => find(shows), wordsFor(shows));
  there.scrollIntoView({ block: "nearest" });
  // It also scrolls a name that is cut off, which then shows without its start.
  for (let on: Element | null = there; on; on = on.parentElement)
    if (getComputedStyle(on).overflowX === "hidden") on.scrollLeft = 0;
}
