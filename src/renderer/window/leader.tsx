// The Space leader (plan M2 K3, decision 0016, board *Space leader* on canvas page J): Space in normal mode opens a
// which-key panel at the foot of the view with the keys that can follow, and the next key acts and closes it.
import { Fragment, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { isKey } from "../bound-keys.js";
import type { LeaderGroup } from "../keys.js";
import { sheetOver } from "./focus.js";

/**
 * The leader key (Space, unless the key map says otherwise) in normal mode, with no sheet open, and not on a checkbox,
 * radio or switch, which Space toggles. An open sheet keeps the key even when focus has slipped out of it onto the page.
 */
function opensLeader(e: KeyboardEvent, main: HTMLElement | null, on: boolean, mac: boolean): boolean {
  if (!on || !isKey(e, "leader", mac)) return false;
  if (main && sheetOver(main)) return false;
  if (!(e.target instanceof Element)) return true;
  return (
    e.target.closest('[role="dialog"], [role="menu"], [role="menuitem"], [role="listbox"]') === null &&
    !e.target.matches('input, [role="switch"], [role="checkbox"], [role="radio"]')
  );
}

/** Keys that only modify the next one: Shift on the way to ? leaves the panel open. */
const MODIFIERS = ["Shift", "Meta", "Control", "Alt"];

/**
 * The key after Space as the panel's rows name it: a letter in lower case, as Caps Lock gives N for n, unless Shift
 * is down (Space w H). Undefined for a modifier on its way to a key (Shift for ?), null for a held Space repeating,
 * which is neither.
 */
function nextKey(e: KeyboardEvent, mac: boolean): string | null | undefined {
  if (MODIFIERS.includes(e.key)) return undefined;
  if (e.repeat && isKey(e, "leader", mac)) return null;
  return e.key.length === 1 && !e.shiftKey ? e.key.toLowerCase() : e.key;
}

/** Where the leader is: closed, waiting for its key with the panel not shown yet, or showing the panel. */
type LeaderState = "closed" | "waiting" | "open";

/**
 * Space starts the leader. Its panel shows after `pause` ms (Settings › Vim's Show what comes next after; 0 at once),
 * and a key typed before then acts all the same. While the leader waits, the next key is its alone: it is taken ahead
 * of every other listener (the view's own single keys among them), acts, and closes the panel. `act` gets the keys
 * typed since Space before this one, this key and its press, and returns true when it leads on to another key (Space w,
 * then h), which keeps the panel open for it. Esc, another key, a click outside or leaving the window only close it. `main` is
 * the window's main region, to tell a sheet over it from its own overlays. `on` is Settings › Vim's Vim keys: off,
 * Space opens nothing. Returns whether the leader waits for a key, whether its panel shows, how to close it, and the
 * keys typed since Space.
 */
export function useLeader(
  main: RefObject<HTMLElement | null>,
  act: (typed: string, key: string, press: KeyboardEvent) => boolean,
  on: boolean,
  pause: number,
  mac: boolean,
): [boolean, boolean, () => void, string] {
  const [state, setState] = useState<LeaderState>("closed");
  const [typed, setTyped] = useState("");
  const close = useCallback(() => {
    setState("closed");
    setTyped("");
  }, []);
  // The latest act, so the listeners don't come and go with each render.
  const acts = useRef(act);
  acts.current = act;
  useEffect(() => {
    if (state !== "waiting") return;
    const show = setTimeout(() => setState("open"), pause);
    return () => clearTimeout(show);
  }, [state, pause]);
  useEffect(() => {
    const active = state !== "closed";
    const start: LeaderState = pause > 0 ? "waiting" : "open";
    // A key after Space: it acts and closes the panel, unless it leads on to another key.
    const follow = (key: string, e: KeyboardEvent) => {
      if (key !== "Escape" && acts.current(typed, key, e)) setTyped(typed + key);
      else close();
    };
    const onKey = (e: KeyboardEvent) => {
      const key = active || opensLeader(e, main.current, on, mac) ? nextKey(e, mac) : undefined;
      if (key === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      if (!active) setState(start);
      else if (key !== null) follow(key, e);
    };
    const onDown = (e: PointerEvent) => {
      if (active && !(e.target instanceof Element && e.target.closest(".kd-leader"))) close();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    // Back from another app, the first key would otherwise go to a panel left open behind it.
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", close);
    };
  }, [state, typed, close, main, on, pause, mac]);
  return [state !== "closed", state === "open", close, typed];
}

/**
 * The which-key panel across the foot of the view, over its last rows. After a key that leads on (Space w), its head
 * names the keys typed so far and what they open, as `title`.
 */
export function LeaderPanel(props: {
  /** The leader key, as its chip shows it. */
  leader: string;
  typed: string;
  title: string;
  groups: readonly LeaderGroup[];
  onClose: () => void;
}) {
  const { leader, typed, title, groups, onClose } = props;
  const label = typed ? `${leader} ${[...typed].join(" ")}: ${title}` : `${leader}: what comes next`;
  return (
    <div className="kd-leader" role="dialog" aria-label={label}>
      <div className="kd-leader-head">
        <span className="kd-leader-space">
          <Kbd keys={leader} />
        </span>
        {[...typed].map((key, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the typed keys only grow at the end, so a place keeps its key.
          <Fragment key={i}>
            <span aria-hidden="true">›</span>
            <span className="kd-leader-space">
              <Kbd keys={key.length === 1 ? key.toUpperCase() : key} />
            </span>
          </Fragment>
        ))}
        <span aria-hidden="true">›</span>
        <span className="kd-leader-title">{title}</span>
        <span className="kd-leader-hint">A key below, or</span>
        <button type="button" className="kd-kbd kd-leader-esc" onClick={onClose}>
          Esc
        </button>
      </div>
      <div className="kd-leader-groups">
        {groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h2 className="kd-leader-caps">{g.title}</h2>
            <ul className="kd-leader-rows">
              {g.rows.map((r) => (
                <li key={r.key} className="kd-leader-row" aria-disabled={r.off || undefined}>
                  <span className="kd-leader-key">{r.key}</span>
                  <span className="kd-leader-name">{r.name}</span>
                  {r.also && <Kbd keys={r.also} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
