import { type RefObject, useEffect, useRef } from "react";
import { isAside, layerOpen, sheetOpen } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { isSelecting } from "../code/code-field.js";
import { typing } from "../keys.js";

/** Whether `pane` is what the window's keys act on: shown, ready, in the pane you are in, and under no sheet. */
const isFront = (pane: Element | null) =>
  pane !== null && !isAside(pane) && pane.closest("[data-quiet], [inert]") === null && !sheetOpen(pane);

/** Whether the focus is in a text box with an Esc of its own, not the find box's. */
const keepsEsc = (at: EventTarget | null) => typing(at) && !(at instanceof Element && at.closest(".kd-find"));

/**
 * ⌘F opens the find box of `pane`, from a text box too, and Esc closes it while it is `open`, wherever in the pane the
 * focus went meanwhile: a text box, a selection and an open menu keep their own Esc.
 */
export function useFindKey(
  pane: RefObject<Element | null>,
  open: boolean,
  acts: { onOpen: () => void; onClose: () => void },
): void {
  const latest = useRef({ open, acts });
  latest.current = { open, acts };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const finds = isKey(e, "window.find");
      const closes =
        e.key === "Escape" && latest.current.open && !keepsEsc(e.target) && !isSelecting() && !layerOpen(pane.current);
      if ((!finds && !closes) || !isFront(pane.current)) return;
      e.preventDefault();
      e.stopPropagation();
      if (finds) latest.current.acts.onOpen();
      else latest.current.acts.onClose();
    };
    // Before the view's own keys, or its Esc would leave the view as well.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pane]);
}

const nothing = () => undefined;

/** ⌘F in a view with a field of its own to find in goes to that `field`. */
export const useFindField = (field: RefObject<HTMLInputElement | null>): void =>
  useFindKey(field, false, {
    onOpen: () => {
      field.current?.focus();
      field.current?.select();
    },
    onClose: nothing,
  });
