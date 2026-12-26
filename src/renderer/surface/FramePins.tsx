// The numbered pins on a frame, and what drops one where the user clicks in Comment mode.

import type { CSSProperties, KeyboardEvent, MouseEvent } from "react";
import type { RenderCtx } from "./primitives.js";
import { type DraftPin, pinPercent } from "./state.js";

/** How far an arrow key moves a pin, in percent of the frame. */
const STEP: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

function PinButton({ pin, number, state }: { pin: DraftPin; number: number; state: RenderCtx["state"] }) {
  return (
    <button
      type="button"
      className="kd-surf-pin kd-surf-frame-pin"
      data-pin={pin.id}
      data-has-note="true"
      style={{ "--pin-x": `${pin.x}%`, "--pin-y": `${pin.y}%` } as CSSProperties}
      aria-label={`Pin ${number}${pin.note ? `: ${pin.note}` : ""}. Arrow keys move it`}
      aria-pressed={state.draft.activePin === pin.id}
      title={pin.note || undefined}
      onClick={(e: MouseEvent) => {
        e.stopPropagation();
        state.setActivePin(pin.id);
      }}
      onKeyDown={(e: KeyboardEvent) => {
        const step = STEP[e.key];
        if (!step || e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        state.updatePin(pin.id, { x: pinPercent(pin.x + step.x, 100), y: pinPercent(pin.y + step.y, 100) });
      }}
    >
      {number}
    </button>
  );
}

/** What keeps its own click in Comment mode. */
const KEEPS_CLICK = ".kd-surf-pin, .kd-surf-cover, .kd-surf-line-btn, .kd-surf-source-link";

/**
 * In Comment mode, turns a mouse click anywhere on the frame into a pin there, before the mockup's own controls get it.
 * It catches the click rather than cover the frame, so what is under the pointer still scrolls.
 */
export function pinHandlers(target: string | undefined, { state, readOnly }: RenderCtx) {
  if (!target || readOnly || state.draft.mode !== "comment") return {};
  const catches = (e: MouseEvent<HTMLElement>): boolean => {
    if (!(e.target instanceof Element) || e.target.closest(KEEPS_CLICK)) return false;
    // A frame inside this one takes its own clicks.
    return e.target.closest(".kd-surf-frame") === e.currentTarget;
  };
  return {
    "data-pinning": "true",
    onMouseDownCapture: (e: MouseEvent<HTMLElement>) => {
      // A select opens and a field takes the focus on the press, before the click.
      if (catches(e)) e.preventDefault();
    },
    onClickCapture: (e: MouseEvent<HTMLElement>) => {
      // The keyboard's click, with no detail, still works the control it is on.
      if (e.detail === 0 || !catches(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const box = e.currentTarget.querySelector(":scope > .kd-surf-pin-layer")?.getBoundingClientRect();
      if (!box) return;
      state.addPin(target, pinPercent(e.clientX - box.left, box.width), pinPercent(e.clientY - box.top, box.height));
    },
  };
}

export function FramePins({ target, ctx }: { target: string | undefined; ctx: RenderCtx }) {
  const { state, readOnly } = ctx;
  if (!target || readOnly) return null;
  return (
    <>
      {state.draft.mode === "comment" && (
        <button
          type="button"
          className="kd-surf-pin-layer"
          aria-label={`Drop a pin on ${target}`}
          onClick={(e: MouseEvent) => {
            e.stopPropagation();
            // The keyboard's click has no place, so the pin starts in the middle and the arrow keys move it.
            state.addPin(target, 50, 50);
          }}
        />
      )}
      {state.draft.pins.map((pin, i) =>
        pin.target === target ? <PinButton key={pin.id} pin={pin} number={i + 1} state={state} /> : null,
      )}
    </>
  );
}
