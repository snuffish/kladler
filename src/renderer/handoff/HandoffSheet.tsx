// The handoff sheet (plan M4 HO1c, board I · 2 Review the handoff): Claude writes the handoff from a fork of the
// session (HO1a), you edit it, and Save only writes your edits over the file. Start (HO1d) saves them too, then starts
// the next session from the handoff with the model and mode picked under Next session.

import type { HandoffChecks, HandoffOutline } from "@moonvane/core";
import type { PermissionMode } from "@moonvane/core/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, type ReactNode, useEffect, useState } from "react";
import type { WrittenHandoff } from "../../main/plans/handoffs.js";
import { Button } from "../../ui/components/Button.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { modKey } from "../keys.js";
import { type Next, StartsWith } from "./StartsWith.js";
import { Working } from "./Working.js";

/** The outline's sections, in the file's order and with plan or standalone headings; lists are edited one item per line. */
const SECTIONS: { key: keyof HandoffOutline; plan: string; standalone: string }[] = [
  { key: "goal", plan: "Goal of the plan", standalone: "Goal" },
  { key: "done", plan: "Done in this phase", standalone: "Done" },
  { key: "decisions", plan: "Decisions and why", standalone: "Decisions and why" },
  { key: "didntWork", plan: "What didn't work", standalone: "What didn't work" },
  { key: "next", plan: "Next steps", standalone: "Next steps" },
  { key: "readFirst", plan: "Read first", standalone: "Read first" },
  { key: "questions", plan: "Open questions", standalone: "Open questions" },
];

type Draft = Record<keyof HandoffOutline, string>;

const draftOf = (o: HandoffOutline): Draft =>
  Object.fromEntries(
    SECTIONS.map(({ key }) => {
      const v = o[key];
      return [key, typeof v === "string" ? v : v.join("\n")];
    }),
  ) as Draft;

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** What the edited text saves as: one item per non-empty line in a list. */
function outlineOfDraft(d: Draft): HandoffOutline {
  return {
    goal: d.goal.trim(),
    done: d.done.trim(),
    decisions: lines(d.decisions),
    didntWork: lines(d.didntWork),
    next: lines(d.next),
    readFirst: lines(d.readFirst),
    questions: lines(d.questions),
  };
}

/** The working line while Claude writes: the working spinner, as a running turn in the chat has it, and the time so far. */
function Writing() {
  return (
    <>
      <Working>Writing the handoff…</Working>
      <p className="kd-sheet-note">
        Claude is writing it from a copy of this session, which stays as it was. This takes a minute or two.
      </p>
    </>
  );
}

/** About how many tokens the handoff costs the session that reads it: some four characters a token. */
function tokensAbout(d: Draft): string {
  const n = Math.round(Object.values(d).join("\n").length / 4);
  return n < 1000 ? `about ${n} tokens` : `about ${(n / 1000).toFixed(1)}k tokens`;
}

/** The file from the repository's root, as the board writes it: `docs/handoffs/checkout-rewrite/1-to-2.md`. */
const inRepo = (file: string) => /docs[\\/]handoffs[\\/].*$/.exec(file)?.[0].replaceAll("\\", "/") ?? file;

/** "212 passed · 1m": the last test run, how many passed if it said, and how long ago. */
function testsText(tests: HandoffChecks["tests"]): string {
  if (tests === null) return "none run";
  const count = tests.count === null ? "" : `${tests.count} `;
  const age = Number.isFinite(tests.at) ? ` · ${ageOf(Math.max(0, Date.now() - tests.at))}` : "";
  return `${count}${tests.result === "ran" ? "ran, result unknown" : tests.result}${age}`;
}

/** The pull request's row; none when nothing could tell, as with no Azure DevOps sign-in or `gh`. */
function pullRow(pull: HandoffChecks["pull"]): [string, string][] {
  if (pull === null) return [];
  return [["Pull request", pull === "none" ? "none open" : `${pull.number} · open`]];
}

function Checks({ handoff, children }: { handoff: WrittenHandoff; children: ReactNode }) {
  const c = handoff.checks;
  const inPlan = handoff.from !== null;
  const rows: [string, string][] = [
    ["Branch", c.branch ?? "none"],
    ["Last commit", c.commit ?? "none"],
    ["Uncommitted", c.uncommitted === 0 ? "none" : `${c.uncommitted} ${c.uncommitted === 1 ? "file" : "files"}`],
    ["Tests", testsText(c.tests)],
    ...pullRow(c.pull),
    [
      inPlan ? `Phase ${handoff.from} used` : "Earlier session used",
      c.tokens === null ? "unknown" : `${Math.round(c.tokens / 1000)}k tokens`,
    ],
  ];
  return (
    <aside className="kd-handoff-side" aria-labelledby="kd-handoff-checks">
      <h3 id="kd-handoff-checks" className="kd-handoff-caps">
        MoonVane checks and adds
      </h3>
      <dl className="kd-handoff-checks">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="kd-sheet-note">
        {inPlan
          ? "CLAUDE.md, your settings and plan.md load in every session anyway, so the handoff leaves them out."
          : "CLAUDE.md and your settings load in every session anyway, so the handoff leaves them out."}
      </p>
      {children}
    </aside>
  );
}

/** The sheet's buttons: Close for a handoff to read, Try again after a failed write, else Save only and Start. */
function Foot(props: {
  mac: boolean;
  readOnly: boolean;
  failed: boolean;
  ready: boolean;
  retry: () => void;
  saveOnly: () => void;
  startNext: () => void;
  onClose: () => void;
}) {
  const { mac, readOnly, failed, ready } = props;
  return (
    <footer className="kd-handoff-foot">
      <p className="kd-sheet-note">
        {readOnly ? "The session that wrote it is in History." : "This session stays open and in History."}
      </p>
      <Button variant="quiet" onClick={props.onClose}>
        {readOnly ? "Close" : "Cancel"}
      </Button>
      {readOnly ? null : failed ? (
        <Button variant="secondary" onClick={props.retry}>
          Try again
        </Button>
      ) : (
        <>
          <Button variant="secondary" kbd={modKey(mac, "S")} disabled={!ready} onClick={props.saveOnly}>
            Save only
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!ready} onClick={props.startNext}>
            Start
          </Button>
        </>
      )}
    </footer>
  );
}

/**
 * Mounted while open. `pending` is the handoff main is writing; `retry` asks for it again after a failure. Cancel (Esc)
 * keeps the file as Claude wrote it; Save only (⌘S) writes the edits over it and closes; Start (⌘↵) saves them, starts
 * the next session from the file and hands `onStarted` its id and first message, as home does.
 * `readOnly` shows a handoff a session started from, opened from its banner: the sections to read, and Close.
 */
export function HandoffSheet(props: {
  mac: boolean;
  pending: Promise<WrittenHandoff>;
  readOnly: boolean;
  retry: () => void;
  save: (file: string, outline: HandoffOutline) => Promise<WrittenHandoff>;
  /** Says where the edits went, once they are saved. */
  onSaved: (text: string) => void;
  /** The model a session starts on without a pick, in words; null while unknown. */
  defaultModel: string | null;
  start: (file: string, mode: PermissionMode | null, model: string | null) => Promise<{ id: string; message: string }>;
  onStarted: (id: string, message: string) => void;
  onClose: () => void;
}) {
  const { mac, pending, readOnly, retry, save, onSaved, defaultModel, start, onStarted, onClose } = props;
  const [handoff, setHandoff] = useState<WrittenHandoff | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [next, setNext] = useState<Next>({ model: null, mode: null });
  // A second ⌘↵ or ⌘S while the first runs would start a second session or save twice.
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let gone = false;
    setError(null);
    pending.then(
      (h) => {
        if (gone) return;
        setHandoff(h);
        setDraft(draftOf(h.outline));
      },
      (err: unknown) =>
        !gone &&
        setError(`${readOnly ? "Couldn't read the handoff" : "Claude couldn't write the handoff"}: ${errorText(err)}`),
    );
    return () => {
      gone = true;
    };
  }, [pending, readOnly]);
  const saveOnly = () => {
    if (!handoff || !draft || saving || starting || readOnly) return;
    setSaving(true);
    setError(null);
    save(handoff.file, outlineOfDraft(draft)).then(
      (saved) => {
        onSaved(`Saved the handoff to ${inRepo(saved.file)}`);
        onClose();
      },
      (err: unknown) => {
        setSaving(false);
        setError(`Couldn't save the handoff: ${errorText(err)}`);
      },
    );
  };
  const startNext = () => {
    if (!handoff || !draft || saving || starting || readOnly) return;
    setStarting(true);
    save(handoff.file, outlineOfDraft(draft))
      .then(() => start(handoff.file, next.mode, next.model))
      .then(
        ({ id, message }) => {
          onStarted(id, message);
          onClose();
        },
        (err: unknown) => {
          setStarting(false);
          setError(`Couldn't start the next session: ${errorText(err)}`);
        },
      );
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (!mod || e.shiftKey || e.altKey) return;
    if (e.key.toLowerCase() === "s") saveOnly();
    else if (e.key === "Enter") startNext();
    else return;
    e.preventDefault();
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-handoff"
        aria-label="Hand off"
        // On the handoff, not Close: Tab goes on to its first section, and ↵ closes nothing by mistake.
        initialFocus=".kd-handoff-main"
        onKeyDown={onKeyDown}
      >
        <header className="kd-handoff-head">
          <div className="kd-handoff-heading">
            <h2 className="kd-handoff-title">
              {readOnly ? "The handoff this session started from" : "Hand off to a new session"}
            </h2>
            <p className="kd-sheet-note">
              {readOnly
                ? "This session read it as its first message."
                : "Claude wrote this from this session. Edit anything; the new session reads it as its first message."}
            </p>
          </div>
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-handoff-body">
          <div className="kd-handoff-main" tabIndex={-1}>
            {handoff && draft ? (
              <>
                <p className="kd-handoff-file">
                  <span>{inRepo(handoff.file)} · git-ignored</span>
                  <span>{tokensAbout(draft)}</span>
                </p>
                <div className="kd-handoff-outline">
                  {SECTIONS.map(({ key, plan, standalone }) => (
                    <label key={key} className="kd-handoff-section">
                      <span className="kd-handoff-caps">{handoff.from !== null ? plan : standalone}</span>
                      <textarea
                        className="kd-handoff-text"
                        readOnly={readOnly}
                        value={draft[key]}
                        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              </>
            ) : (
              !error && (readOnly ? <p className="kd-sheet-note">Reading the handoff…</p> : <Writing />)
            )}
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
          {handoff && draft && (
            <Checks handoff={handoff}>
              {!readOnly && (
                <StartsWith
                  title="Next session"
                  next={next}
                  defaultModel={defaultModel}
                  folder="Same folder"
                  set={setNext}
                >
                  <p className="kd-handoff-starts">Starts fresh with this handoff, {tokensAbout(draft)}</p>
                </StartsWith>
              )}
            </Checks>
          )}
        </div>
        <Foot
          mac={mac}
          readOnly={readOnly}
          failed={error !== null && !handoff}
          ready={draft !== null && !saving && !starting}
          retry={retry}
          saveOnly={saveOnly}
          startNext={startNext}
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
