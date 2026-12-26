// Where a pane's own text says what ⌘F looks for, read from the page. A match can run over a change of type, such as from
// a word into code, but not from one block into the next.

import { asShown } from "./query.js";

/** Not the pane's words: its buttons, key chips, what only a screen reader gets, and what is being written. */
const SKIPPED = `.kd-find, .kd-button, .kd-kbd, .kd-sr-only, .kd-steps-toggle, .kd-keys-bar, .kd-said-more, .kd-composer,
  [aria-hidden="true"], textarea, select, script, style`;

/** What a row says of a fold's own text. It is marked, but only the text itself is counted. */
const GIST = `.kd-fold, .kd-list-fold .kd-list-note, .kd-item-unfold > .kd-item-note, .kd-thread-short, .kd-board-fold,
  .kd-board-bare`;

/** Lines of a diff that are far off, plain and unseen until they come near. */
const LATER = ".kd-review-rows-later";

/**
 * `matches` in reading order, and the same words in the `gists` of folds. Static, since the page keeps every live range
 * right at each change to it: with tens of thousands of them, drawing one file of a diff takes over ten seconds.
 */
export type Found = { matches: StaticRange[]; gists: StaticRange[] };

/** `match` as a live range, which knows where on the page it is. */
export function live(match: StaticRange, range = document.createRange()): Range {
  range.setStart(match.startContainer, match.startOffset);
  range.setEnd(match.endContainer, match.endOffset);
  return range;
}

/** What an element is to find: the nearest block it is in, whether its text is left out, or a gist, and whether it keeps its lines. */
type Kind = { block: Element; skipped: boolean; gist: boolean; keepsLines: boolean };

function kindsIn(pane: Element): (el: Element) => Kind {
  const kinds = new Map<Element, Kind>([[pane, { block: pane, skipped: false, gist: false, keepsLines: false }]]);
  const kindOf = (el: Element): Kind => {
    const had = kinds.get(el);
    if (had) return had;
    const around = el.parentElement ? kindOf(el.parentElement) : { block: el, skipped: true, gist: false };
    const { display, visibility, whiteSpace } = getComputedStyle(el);
    const unseen =
      (display === "none" && !el.hasAttribute("data-folded-text")) || (visibility === "hidden" && !el.closest(LATER));
    const kind = {
      block: display.startsWith("inline") ? around.block : el,
      skipped: around.skipped || unseen || (el.matches(SKIPPED) && !el.matches(LATER)),
      gist: around.gist || el.matches(GIST),
      keepsLines: whiteSpace.startsWith("pre"),
    };
    kinds.set(el, kind);
    return kind;
  };
  return kindOf;
}

/** The point `at` characters into `texts`, which stand one after the other; at a seam, the end of the one before it. */
function pointIn(texts: readonly Text[], at: number, end: boolean): [Text, number] | null {
  let left = at;
  for (const text of texts) {
    if (left < text.length || (end && left === text.length)) return [text, left];
    left -= text.length;
  }
  return null;
}

/** Every place in `pane` that says `query`, in what stands folded too. */
export function findIn(pane: Element, query: string): Found {
  const found: Found = { matches: [], gists: [] };
  if (query.trim() === "") return found;
  const [wrapped, inLines] = [asShown(query, false), asShown(query, true)];
  const kindOf = kindsIn(pane);
  let block: Element | null = null;
  let gist = false;
  let keepsLines = false;
  let texts: Text[] = [];
  const look = () => {
    for (const m of texts
      .map((t) => t.data)
      .join("")
      .matchAll(keepsLines ? inLines : wrapped)) {
      const [from, to] = [pointIn(texts, m.index, false), pointIn(texts, m.index + m[0].length, true)];
      if (!from || !to) continue;
      const [startContainer, startOffset] = from;
      const [endContainer, endOffset] = to;
      const match = new StaticRange({ startContainer, startOffset, endContainer, endOffset });
      (gist ? found.gists : found.matches).push(match);
    }
  };
  const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    const kind = text.parentElement && kindOf(text.parentElement);
    if (!kind || kind.skipped) continue;
    if (kind.block !== block) {
      look();
      texts = [];
    }
    ({ block, gist, keepsLines } = kind);
    texts.push(text);
  }
  look();
  return found;
}

/** What `pane` shows of itself but not to find: a sealed drawing, and what other tabs hold. */
export function unreadIn(pane: Element): string[] {
  const shows = (what: string) =>
    [...pane.querySelectorAll(what)].some((el) => !el.closest("[hidden]:not([data-folded-text])"));
  return [
    ...(shows("iframe") ? ["drawings with code"] : []),
    ...(shows('[role="tab"][aria-selected="false"]') ? ["tabs that aren't open"] : []),
  ];
}

/** Whether a match at `at` is out of sight in `el`, which scrolls, or under the find box at `over`. */
function hides(el: Element, at: DOMRect, over: DOMRect | undefined): boolean {
  const view = el.getBoundingClientRect();
  const covered = over && at.top < over.bottom && at.bottom > over.top && at.right > over.left && at.left < over.right;
  return covered === true || at.top < view.top || at.bottom > view.bottom;
}

/** The rows cut off with an ellipsis that a match was brought into sight in, by pane. */
const slid = new WeakMap<Element, Element>();

/** Puts back the row that the last match in `pane` was cut off in. */
export function settle(pane: Element): void {
  slid.get(pane)?.scrollTo({ left: 0 });
  slid.delete(pane);
}

/** Scrolls what stands around a match so that it can be seen, and nothing when it can be already. */
export function bring(match: Range, pane: Element, box: Element | null): void {
  settle(pane);
  for (let el = match.startContainer.parentElement; el; el = el === pane ? null : el.parentElement) {
    const { overflow, textOverflow } = getComputedStyle(el);
    const cut = textOverflow === "ellipsis";
    if (!cut && !/auto|scroll/.test(overflow)) continue;
    const [at, view] = [match.getBoundingClientRect(), el.getBoundingClientRect()];
    if (!cut && hides(el, at, box?.getBoundingClientRect())) el.scrollTop += at.top - view.top - view.height / 2;
    if (at.left >= view.left && at.right <= view.right) continue;
    el.scrollLeft += at.left - view.left - view.width / 2;
    if (cut) slid.set(pane, el);
  }
}

/** The nearest element around `el` that scrolls up and down. */
function scrollerOf(el: Element | null): Element | null {
  for (let up = el; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
  return null;
}

/** The first match that is at or under the top of what it scrolls in, so find starts from what you read. */
export function firstInSight(matches: readonly StaticRange[]): number {
  const tops = new Map<Element | null, number>();
  const range = document.createRange();
  const topAround = (match: StaticRange) => {
    const around = match.startContainer.parentElement;
    const top = tops.get(around) ?? scrollerOf(around)?.getBoundingClientRect().top ?? 0;
    tops.set(around, top);
    return top;
  };
  const first = matches.findIndex((m) => {
    const at = live(m, range).getBoundingClientRect();
    return at.height > 0 && at.bottom > topAround(m);
  });
  return Math.max(0, first);
}
