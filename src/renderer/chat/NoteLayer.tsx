import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../answer-key.js";
import { isMac, modKey } from "../keys.js";
import type { AttachedNote } from "./notes.js";
import { findQuote, selectedQuote } from "./quoting.js";
import type { Noted } from "./use-notes.js";
import "./note-layer.css";

/** How long you point at a mark before its note opens, and how long you may be off it before it closes. */
const POINT_MS = 150;

/** A line of marked text, in the log's own coordinates, so it scrolls with it. */
interface Line {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface Mark {
  id: string;
  range: Range;
  lines: Line[];
}

function linesOf(range: Range, log: HTMLElement): Line[] {
  const pane = log.getBoundingClientRect();
  const [x, y] = [log.scrollLeft - pane.left, log.scrollTop - pane.top];
  return [...range.getClientRects()]
    .filter((r) => r.width > 0)
    .map((r) => ({ left: r.left + x, right: r.right + x, top: r.top + y, bottom: r.bottom + y }));
}

const logOf = (host: RefObject<HTMLElement | null>) => host.current?.closest<HTMLElement>(".kd-chat") ?? null;

/** The highlight all chats share, by its name in the CSS. */
function highlightOf(name: string): Highlight {
  const found = CSS.highlights.get(name) ?? new Highlight();
  CSS.highlights.set(name, found);
  return found;
}

/** Marks the notes' text: `held`'s as a selection, the others' a step under one. */
function useMarks(marks: readonly Mark[], held: string | null) {
  useLayoutEffect(() => {
    // jsdom has no highlights.
    if (!globalThis.CSS?.highlights) return;
    const lit = marks.map(({ id, range }) => ({ range, on: highlightOf(id === held ? "kd-noted-held" : "kd-noted") }));
    for (const { range, on } of lit) on.add(range);
    return () => {
      for (const { range, on } of lit) on.delete(range);
    };
  }, [marks, held]);
}

/** What stands over the conversation at `line`, pointing at it: under it, or over it where there is no room. */
function Over({ line, children }: { line: Line; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; above: boolean } | null>(null);
  // After each draw, since what is typed makes it taller.
  useLayoutEffect(() => {
    const log = logOf(box);
    if (!box.current || !log) return;
    const { offsetWidth: width, offsetHeight: height } = box.current;
    const under = log.scrollTop + log.clientHeight - line.bottom;
    const above = under < height && line.top - log.scrollTop > under;
    const left = Math.max(0, Math.min(line.left, log.clientWidth - width));
    const top = above ? line.top - height : line.bottom;
    setAt((was) => (was?.left === left && was.top === top && was.above === above ? was : { left, top, above }));
  });
  return (
    // Unseen until it is placed, but there, so the note's field can take the focus.
    <div
      ref={box}
      className="kd-noting-over"
      data-above={at?.above || undefined}
      style={at ? { left: at.left, top: at.top } : { left: 0, top: 0, opacity: 0 }}
    >
      {children}
    </div>
  );
}

interface EditorProps {
  note: AttachedNote;
  /** It is attached already, and this changes what it says. */
  attached: boolean;
  onDone: (note: AttachedNote) => void;
  onSendNow: (note: AttachedNote) => void;
  onCancel: () => void;
}

function Editor({ note, attached, onDone, onSendNow, onCancel }: EditorProps) {
  const [text, setText] = useState(note.text);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = field.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const written = { ...note, text: text.trim() };
  const sendNow = () => written.text && onSendNow(written);
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.defaultPrevented) return;
    const enter = e.key === "Enter" && !e.shiftKey && !e.altKey && e.target === field.current;
    if (e.key !== "Escape" && !enter) return;
    e.preventDefault();
    // Held since it opened the note.
    if (e.repeat) return;
    if (e.key === "Escape") onCancel();
    else if (e.metaKey || e.ctrlKey) sendNow();
    else onDone(written);
  };
  return (
    <div className="kd-noting-card" role="dialog" aria-label="Note" onKeyDown={onKey}>
      <textarea
        ref={field}
        className="kd-noting-field"
        aria-label="Your note"
        placeholder="Your note"
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="kd-noting-buttons">
        <Button variant="primary" kbd="↵" onClick={() => onDone(written)}>
          {attached ? "Save" : "Add"}
        </Button>
        <Button variant="secondary" kbd={modKey(isMac(), "↵")} disabled={!written.text} onClick={sendNow}>
          Send now
        </Button>
        <Button variant="quiet" kbd="Esc" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** Where your selection ends, once the mouse lets it go; null while there is none in the log. */
function useSelected(host: RefObject<HTMLElement | null>, on: boolean) {
  const [line, setLine] = useState<Line | null>(null);
  useEffect(() => {
    if (!on) return setLine(null);
    let pressed = false;
    const look = () => {
      const log = logOf(host);
      const selected = pressed || !log ? null : selectedQuote(log);
      setLine((log && selected && linesOf(selected.range, log).at(-1)) ?? null);
    };
    const down = (e: MouseEvent) => {
      // A press on Note itself keeps the selection, and the button.
      if (e.button === 0 && !host.current?.contains(e.target as Node)) pressed = true;
    };
    const up = () => {
      pressed = false;
      look();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("mouseup", up);
    document.addEventListener("selectionchange", look);
    // Your side stays in sight while Claude's scrolls.
    document.addEventListener("scroll", look, { capture: true, passive: true });
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("mouseup", up);
      document.removeEventListener("selectionchange", look);
      document.removeEventListener("scroll", look, { capture: true });
    };
  }, [host, on]);
  return [line, () => setLine(null)] as const;
}

/** Where the notes' text stands in the log, again each time the log draws or changes size. */
function useFound(host: RefObject<HTMLElement | null>, notes: readonly AttachedNote[]) {
  const [marks, setMarks] = useState<readonly Mark[]>([]);
  useLayoutEffect(() => {
    const log = logOf(host);
    if (!log || notes.length === 0) return setMarks([]);
    const find = () =>
      setMarks(
        notes.flatMap(({ id, quote, place }) => {
          const range = findQuote(log, quote, place);
          const lines = range ? linesOf(range, log) : [];
          return range && lines.length > 0 ? [{ id, range, lines }] : [];
        }),
      );
    find();
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(find);
    };
    // Your side stays in sight while Claude's scrolls, and may scroll by itself.
    const onScroll = () => setMarks((now) => now.map((m) => ({ ...m, lines: linesOf(m.range, log) })));
    log.addEventListener("scroll", onScroll, { capture: true, passive: true });
    const sizes = new ResizeObserver(soon);
    const watchSizes = () => {
      sizes.disconnect();
      for (const el of [log, ...log.children]) sizes.observe(el);
    };
    watchSizes();
    const drawn = new MutationObserver((changes) => {
      if (changes.every((c) => host.current?.contains(c.target))) return;
      if (changes.some((c) => c.target === log)) watchSizes();
      soon();
    });
    drawn.observe(log, { childList: true, characterData: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      log.removeEventListener("scroll", onScroll, { capture: true });
      sizes.disconnect();
      drawn.disconnect();
    };
  }, [host, notes]);
  return marks;
}

/** Which mark you point at, a moment after you do and until a moment after you leave it and its note. */
function usePointed(host: RefObject<HTMLElement | null>, marks: readonly Mark[], onPoint: (id: string | null) => void) {
  // The log draws anew many times a second while Claude writes.
  const now = useRef({ marks, onPoint });
  now.current = { marks, onPoint };
  const any = marks.length > 0;
  useEffect(() => {
    const log = logOf(host);
    if (!log || !any) return;
    let timer = 0;
    let at: string | null | undefined;
    const go = (id: string | null) => {
      if (id === at) return;
      at = id;
      clearTimeout(timer);
      timer = window.setTimeout(() => now.current.onPoint(id), POINT_MS);
    };
    const onMove = (e: PointerEvent) => {
      // A press may be the start of a selection.
      if (e.buttons !== 0) return;
      // Heard here, so a number that comes under a pointer at rest, as after Add, opens nothing.
      const number = (e.target as Element).closest<HTMLElement>("[data-note]");
      if (number) return go(number.dataset.note ?? null);
      // On an open note it stays open.
      if (host.current?.contains(e.target as Node)) {
        clearTimeout(timer);
        at = undefined;
        return;
      }
      const pane = log.getBoundingClientRect();
      const [x, y] = [e.clientX - pane.left + log.scrollLeft, e.clientY - pane.top + log.scrollTop];
      const on = (l: Line) => x >= l.left && x <= l.right && y >= l.top && y <= l.bottom;
      go(now.current.marks.find((m) => m.lines.some(on))?.id ?? null);
    };
    const onLeave = () => go(null);
    log.addEventListener("pointermove", onMove);
    log.addEventListener("pointerleave", onLeave);
    return () => {
      clearTimeout(timer);
      log.removeEventListener("pointermove", onMove);
      log.removeEventListener("pointerleave", onLeave);
    };
  }, [host, any]);
}

/**
 * Over the conversation (plan QT): Note (Q) by what you select, the note you write on it, and the marks of those that
 * wait in the message box. Nothing under it moves.
 */
export function NoteLayer({ noted }: { noted: Noted }) {
  const { notes, on, lit, writing: draft, setWriting } = noted;
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<string | null>(null);
  const written = useMemo(() => (draft ? [draft] : []), [draft]);
  const [selected, letGo] = useSelected(host, on && !draft);
  const marks = useFound(host, notes);
  const draftMarks = useFound(host, written);
  // Its turn may fold while you write: the note stays where it was.
  const draftLine = useRef<Line | undefined>(undefined);
  draftLine.current = draft ? (draftMarks[0]?.lines.at(-1) ?? draftLine.current) : undefined;
  useMarks(marks, lit);
  useMarks(draftMarks, draft?.id ?? null);
  const show = (id: string | null) => {
    setShown(id);
    noted.setLit(id);
  };
  usePointed(host, marks, show);

  const write = () => {
    const log = logOf(host);
    const found = log && selectedQuote(log);
    if (!found) return;
    draftLine.current = selected ?? undefined;
    setWriting({ id: crypto.randomUUID(), quote: found.quote, text: "", place: found.place });
    document.getSelection()?.removeAllRanges();
    letGo();
    show(null);
  };
  useSingleKey(on && selected !== null, "q", write);

  const close = (then: (note: AttachedNote) => void) => (note: AttachedNote) => {
    setWriting(null);
    then(note);
  };
  const cancel = () => {
    setWriting(null);
    // J, K and the arrow keys go on from the conversation.
    logOf(host)?.focus({ preventScroll: true });
  };
  return (
    <div ref={host} className="kd-noting" aria-live="off">
      {selected && (
        <Over line={selected}>
          <div className="kd-noting-card" data-mini>
            <Button variant="quiet" kbd="Q" onMouseDown={(e) => e.preventDefault()} onClick={write}>
              Note
            </Button>
          </div>
        </Over>
      )}
      {marks.map(({ id, lines }) => {
        const n = notes.findIndex((note) => note.id === id);
        const [note, end] = [notes[n], lines.at(-1)];
        if (!note || !end) return null;
        const open = shown === id && !draft;
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: it only hears the focus leave the number and its note.
          <div
            key={id}
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && show(null)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !open) return;
              e.preventDefault();
              show(null);
            }}
          >
            <button
              type="button"
              className="kd-noting-n"
              data-note={id}
              style={{ left: end.right, top: end.top }}
              aria-label={`Note ${n + 1}`}
              aria-expanded={open}
              onFocus={() => show(id)}
              onClick={() => show(id)}
            >
              {n + 1}
            </button>
            {open && (
              <Over line={end}>
                {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form's fields. */}
                <div className="kd-noting-card" role="group" aria-label={`Note ${n + 1}`}>
                  {note.text && <p className="kd-noting-text">{note.text}</p>}
                  <div className="kd-noting-buttons">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setWriting(note);
                        show(null);
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="quiet" onClick={() => noted.remove(id)}>
                      Remove
                    </Button>
                  </div>
                </div>
              </Over>
            )}
          </div>
        );
      })}
      {draft && draftLine.current && (
        <Over line={draftLine.current}>
          <Editor
            note={draft}
            attached={notes.some((n) => n.id === draft.id)}
            onDone={close(noted.add)}
            onSendNow={close(noted.sendAlone)}
            onCancel={cancel}
          />
        </Over>
      )}
    </div>
  );
}
