// The stand-up (U, plan DO20, board stand-up): Claude writes it from your items, pull requests and sessions; you edit
// it and copy it to where your team talks. MoonVane sends it nowhere.

import type { StandUp, StandUpText } from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { errorText } from "../error-text.js";
import { modKey, typing } from "../keys.js";
import "./stand-up.css";

const DAY_MS = 86_400_000;

/** "Friday", or "yesterday" when that is the day before `now`. */
function sinceDay(since: Date, now: Date): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded: a day is an hour shorter or longer when the clocks change.
  if (Math.round((midnight(now) - midnight(since)) / DAY_MS) === 1) return "yesterday";
  return since.toLocaleDateString("en-GB", { weekday: "long" });
}

const PARTS = ["did", "next", "inTheWay"] as const;

const namesOf = (day: string): Record<keyof StandUpText, string> => ({
  did: `Since ${day}`,
  next: "Today",
  inTheWay: "In the way",
});

/** What a key does in the sheet; E and C are letters while you type. */
function keyOf(e: KeyboardEvent<HTMLElement>, mac: boolean, editing: boolean): "edit" | "done" | "copy" | null {
  if (editing && e.key === "Enter" && (mac ? e.metaKey : e.ctrlKey)) return "done";
  if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.key === "e" && !editing) return "edit";
  return e.key === "c" ? "copy" : null;
}

/** The three parts, to read or to edit. */
function Parts(props: {
  text: StandUpText;
  names: Record<keyof StandUpText, string>;
  editing: boolean;
  onText: (text: StandUpText) => void;
}) {
  const { text, names, editing, onText } = props;
  return PARTS.map((part) => (
    <section key={part} className="kd-stand-up-part">
      <h3 id={`kd-stand-up-${part}`}>{names[part]}</h3>
      {editing ? (
        <textarea
          className="kd-sheet-message"
          aria-labelledby={`kd-stand-up-${part}`}
          rows={3}
          // biome-ignore lint/a11y/noAutofocus: the fields open because the user asked to edit in them.
          autoFocus={part === "did"}
          value={text[part]}
          onChange={(e) => onText({ ...text, [part]: e.target.value })}
        />
      ) : (
        <p>{text[part]}</p>
      )}
    </section>
  ));
}

function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function sinceChoices(now: Date): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (let back = 1; back <= 7; back++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 9);
    const label =
      back === 1
        ? `Yesterday (${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })})`
        : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    out.push({ value: localDateKey(d), label });
  }
  return out;
}

function activeSinceKey(pickedSince: string | undefined, found: StandUp | null, fallback: string): string {
  if (pickedSince !== undefined) return pickedSince;
  return found ? localDateKey(new Date(found.since)) : fallback;
}

/** Mounted while open; asks `write` for the stand-up as it opens, on Since change, and on Try again. */
export function StandUpSheet({
  write,
  mac,
  onClose,
}: {
  write: (since?: string) => Promise<StandUp>;
  mac: boolean;
  onClose: () => void;
}) {
  const [found, setFound] = useState<StandUp | null>(null);
  const [text, setText] = useState<StandUpText | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [pickedSince, setPickedSince] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState<{ says: string; failed: boolean } | null>(null);
  const [now] = useState(() => new Date());
  const open = useRef(true);
  const seq = useRef(0);
  const ask = useCallback(
    (since?: string) => {
      const id = ++seq.current;
      setLoading(true);
      setError(null);
      setCopied(null);
      write(since).then(
        (standUp) => {
          if (!open.current || seq.current !== id) return;
          setFound(standUp);
          setText(standUp.text);
          setLoading(false);
        },
        (err: unknown) => {
          if (!open.current || seq.current !== id) return;
          setError(errorText(err));
          setLoading(false);
        },
      );
    },
    [write],
  );
  useEffect(() => {
    open.current = true;
    ask(pickedSince);
    return () => {
      open.current = false;
    };
  }, [ask, pickedSince]);

  const choices = sinceChoices(now);
  const activeKey = activeSinceKey(pickedSince, found, choices[0]?.value ?? "");
  const day = found && sinceDay(new Date(found.since), now);
  const names = day === null ? null : namesOf(day);
  const copy = () => {
    if (!text || !names) return;
    navigator.clipboard.writeText(PARTS.map((part) => `${names[part]}\n${text[part].trim()}`).join("\n\n")).then(
      () => setCopied({ says: "Copied. Paste it where your team talks.", failed: false }),
      (err: unknown) => setCopied({ says: `Couldn't copy it: ${errorText(err)}`, failed: true }),
    );
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const act = text && keyOf(e, mac, editing);
    if (!act) return;
    e.preventDefault();
    if (act === "copy") copy();
    else setEditing(act === "edit");
  };
  return (
    // Esc leaves the fields first, so it can't throw away what you typed in them.
    <Dialog open onOpenChange={(next) => !next && (editing ? setEditing(false) : onClose())}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-stand-up"
        aria-label="Stand-up"
        initialFocus=".kd-stand-up-body"
        onKeyDown={onKeyDown}
      >
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">
            Stand-up, {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
          </h2>
          <label className="kd-stand-up-since">
            <span>Since</span>
            <select
              aria-label="Stand-up since"
              value={activeKey}
              disabled={loading}
              onChange={(e) => {
                setEditing(false);
                setPickedSince(e.target.value);
              }}
            >
              {choices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <Button variant="quiet" {...(editing ? {} : { kbd: "Esc" })} onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body kd-stand-up-body" tabIndex={-1}>
          {loading && (
            <p className="kd-stand-up-from" role="status">
              <Spark size={12} spinner="working" /> Claude is writing it from your items, pull requests and sessions…
            </p>
          )}
          {!loading && error && (
            <p className="kd-stand-up-error" role="alert">
              Couldn't write the stand-up: {error}
            </p>
          )}
          {!loading && found && !text && <p>Nothing of yours changed since {day} 09:00, and nothing is open.</p>}
          {!loading && names && text && (
            <>
              <p className="kd-stand-up-from">
                <Spark size={12} /> From your items, pull requests and sessions since {day} 09:00
              </p>
              <Parts text={text} names={names} editing={editing} onText={setText} />
            </>
          )}
          {!loading &&
            found?.gaps.map((gap) => (
              <p key={gap} className="kd-stand-up-error">
                {gap}
              </p>
            ))}
        </div>
        <footer className="kd-stand-up-foot">
          <p className={copied?.failed ? "kd-stand-up-error" : "kd-sheet-note"} role="status">
            {copied?.says ?? "Nothing is sent. Copy it to where your team talks."}
          </p>
          {error && (
            <Button variant="secondary" onClick={() => ask(pickedSince)}>
              Try again
            </Button>
          )}
          {!loading && text && (
            <>
              <Button
                variant="secondary"
                kbd={editing ? modKey(mac, "↵") : "E"}
                onClick={() => setEditing((was) => !was)}
              >
                {editing ? "Done" : "Edit"}
              </Button>
              <Button variant="primary" kbd="C" onClick={copy}>
                Copy
              </Button>
            </>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
