import { beforeAll } from "vitest";

/**
 * Stubs for what ui-sdk's popups and the chat's moves need and jsdom lacks (ui-sdk's testing guide, jsdom). Import it at
 * the top of a test that opens a dialog, popover or menu, or shows a session's chat.
 */
beforeAll(() => {
  HTMLElement.prototype.showPopover = () => undefined;
  HTMLElement.prototype.hidePopover = () => undefined;
  Element.prototype.getAnimations = () => [];
  // A move is over at once (src/renderer/chat/motion.ts).
  Element.prototype.animate = () => {
    const move = { onfinish: null as (() => void) | null, cancel: () => undefined };
    queueMicrotask(() => move.onfinish?.());
    return move as unknown as Animation;
  };
  // A promise, as Chromium gives since it can say when the scroll is over.
  Element.prototype.scrollIntoView = () => Promise.resolve();
  Element.prototype.checkVisibility = () => true;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];
  globalThis.ResizeObserver ??= class {
    observe = () => undefined;
    unobserve = () => undefined;
    disconnect = () => undefined;
  };
  // A wide window unless a test says otherwise (the review's layout below 960px, src/renderer/pulls/Narrow.tsx).
  window.matchMedia ??= wideWindow;
  // jsdom is never idle, so what waits for that stays out of a test.
  window.requestIdleCallback ??= () => 0;
  document.head.append(
    Object.assign(document.createElement("style"), { textContent: "[popover] { display: block !important }" }),
  );
});

/** What `matchMedia` answers in a window `matches` says: wide (false) or below 960px (true), never changing. */
export const windowOf = (matches: boolean) => (media: string) =>
  ({
    matches,
    media,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }) as MediaQueryList;
/** What `matchMedia` answers in a window this many px wide, for each query's own `min-width`. */
export const windowAt = (width: number) => (media: string) =>
  windowOf(width >= Number(/min-width: (\d+)px/.exec(media)?.[1] ?? Number.NaN))(media);
const wideWindow = windowOf(false);
