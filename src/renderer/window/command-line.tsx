// The command line (plan M2 K5, decision 0016, board *Command line* on canvas page J): : in normal mode opens it at
// the status bar, with the palette's commands and the sessions as completions.
import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import { ranked } from "../fuzzy.js";
import { useActiveInView } from "../in-view.js";

/** A command the line runs: `name`, or `session <name>` for the one that takes a session. */
export interface LineCommand {
  name: string;
  detail: string;
  keys?: string;
  /** Run with what follows the name: a session's name, for `session`. Returns why it didn't run, if it didn't. */
  run: (arg: string) => string | undefined;
}

/** One row under the line: what Tab puts on the line, and what it does. */
export interface Completion {
  fill: string;
  detail: string;
  keys?: string;
}

/**
 * The rows for what is typed, matched fuzzily (decision 0018): the commands whose name it matches, or, once
 * `session ` is typed, the sessions whose name the rest matches. Best first.
 */
export function complete(commands: readonly LineCommand[], sessions: readonly string[], text: string): Completion[] {
  const [word = "", ...rest] = text.trimStart().split(" ");
  if (rest.length > 0) {
    if (word !== "session") return [];
    return ranked(sessions, rest.join(" "), (s) => s).map((s) => ({ fill: `session ${s}`, detail: "" }));
  }
  return ranked(commands, word, (c) => c.name).map((c) => ({
    fill: c.name,
    detail: c.detail,
    ...(c.keys ? { keys: c.keys } : {}),
  }));
}

/** Runs the line: the command it names, else the picked row's. Returns why nothing ran, if nothing did. */
export function runLine(
  commands: readonly LineCommand[],
  text: string,
  picked: Completion | undefined,
): string | undefined {
  const line = (commands.some((c) => c.name === text.trim().split(" ")[0]) ? text : picked?.fill) ?? text;
  const [word = "", ...rest] = line.trim().split(" ");
  const command = commands.find((c) => c.name === word);
  if (!command) return `No command "${line.trim()}"`;
  return command.run(rest.join(" ").trim());
}

/** The command line's key, outside a sheet. */
const opensLine = (e: KeyboardEvent, mac: boolean) =>
  isKey(e, "command", mac) &&
  !e.defaultPrevented &&
  !e.repeat &&
  !layerOpen() &&
  !(e.target instanceof Element && e.target.closest('[role="dialog"]'));

/**
 * : opens the line. It listens on the document as the key goes down, after the window's own capture listeners: a :
 * the Space leader or the hints took never gets here, and no listener in the page that stops the key can keep it from
 * the line, as none can keep it from the leader (issue 311). Closing puts focus back where it was. With Settings › Vim's
 * Vim keys off (`on` false), : opens nothing. Returns whether the line is open, how to open it (Space :), and how to
 * close it.
 */
export function useCommandLine(on: boolean, mac: boolean): [boolean, () => void, () => void] {
  const [open, setOpen] = useState(false);
  const back = useRef<Element | null>(null);
  const show = useCallback(() => {
    back.current = document.activeElement;
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    if (back.current instanceof HTMLElement && back.current.isConnected) back.current.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!on || !opensLine(e, mac)) return;
      e.preventDefault();
      show();
    };
    // vc hands a : from a screen frame to the window itself, where the document never sees it.
    const onPassed = (e: KeyboardEvent) => !(e.target instanceof Node) && onKey(e);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("keydown", onPassed);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keydown", onPassed);
    };
  }, [show, on, mac]);
  return [open, show, close];
}

/** The id of the row at `index`, which the line's aria-activedescendant names; by place, as two fills may differ only in punctuation. */
const rowId = (index: number) => `kd-cmd-${index}`;

/**
 * The line in the status bar and its completions above it; ↵ runs, Tab completes, ↑ and ↓ pick, Esc closes. Typing
 * picks the best match; a row picked with ↑ or ↓ stays picked, and in sight, while the list changes under it (sessions
 * come and go). With `wrap` (Settings › Vim's Wrap at the ends), ↑ and ↓ go round the ends.
 */
export function CommandLine(props: {
  commands: readonly LineCommand[];
  sessions: readonly string[];
  wrap: boolean;
  onClose: () => void;
}) {
  const { commands, sessions, wrap, onClose } = props;
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = complete(commands, sessions, text);
  const picked = rows.find((r) => r.fill === chosen) ?? rows[0];
  const at = picked ? rows.indexOf(picked) : -1;
  useActiveInView(picked && rowId(at), rows.map((r) => r.fill).join("\n"));
  const type = (next: string) => {
    setText(next);
    setChosen(null);
    setError(null);
  };
  const fill = (r: Completion) => type(r.fill === "session" ? "session " : r.fill);
  const move = (step: -1 | 1) => {
    const to = at + step;
    const next = wrap ? (to + rows.length) % rows.length : Math.max(0, Math.min(to, rows.length - 1));
    setChosen(rows[next]?.fill ?? null);
  };
  const run = () => {
    const failed = runLine(commands, text, picked);
    if (failed === undefined) onClose();
    else setError(failed);
  };
  const keys: Record<string, () => void> = {
    Escape: onClose,
    Tab: () => picked && fill(picked),
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    Enter: run,
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const act = keys[e.key];
    if (!act) return;
    // The window's own Esc (leave the field) and single keys stay out of the line.
    e.preventDefault();
    e.stopPropagation();
    act();
  };
  return (
    <>
      {rows.length > 0 && (
        // A press on a row keeps focus on the line, which closes when it loses it.
        <div
          id="kd-cmd-list"
          className="kd-cmd-list"
          role="listbox"
          aria-label="Commands"
          onMouseDown={(e) => e.preventDefault()}
        >
          {rows.map((r, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: Tab, ↑ ↓ and ↵ are handled on the line that owns this list.
            <div
              key={r.fill}
              id={rowId(i)}
              className="kd-cmd-row"
              role="option"
              tabIndex={-1}
              aria-selected={r === picked}
              onClick={() => fill(r)}
            >
              <span className="kd-cmd-name">:{r.fill}</span>
              <span className="kd-cmd-detail">{r.detail}</span>
              {r.keys && <Kbd keys={r.keys} />}
            </div>
          ))}
        </div>
      )}
      <span className="kd-cmd">
        <span aria-hidden="true">:</span>
        <input
          className="kd-cmd-input"
          role="combobox"
          aria-label="Command"
          aria-expanded={rows.length > 0}
          aria-controls="kd-cmd-list"
          aria-activedescendant={picked ? rowId(at) : undefined}
          // biome-ignore lint/a11y/noAutofocus: the line opens on : to be typed in, as the palette's search does.
          autoFocus
          spellCheck={false}
          value={text}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={onClose}
        />
      </span>
      <span className="kd-cmd-hint" role={error ? "alert" : undefined}>
        {error ?? "Tab complete · ↵ run · Esc"}
      </span>
    </>
  );
}
