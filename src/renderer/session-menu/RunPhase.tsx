// Run a phase (PN6, board PN-run-here), from a session's menus: which plan's next phase, and whether it runs in the
// session, which keeps what it knows, or in a new one.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { OpenPlan } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { KEYED_PLANS } from "../home/choices.js";
import { PlanWords } from "../home/WhereItems.js";
import { isMac, modKey, windowKey } from "../keys.js";
import { CommitChoice } from "./CommitChoice.js";
import { RunIn, type RunPlace } from "./RunIn.js";

/** Mounted while open. A failure stays in the dialog, so another plan can be picked. */
export function RunPhase(props: {
  /** The name of the session's folder. */
  folder: string;
  /** How full the session's context is; null when it isn't known. */
  context: { percent: number } | null;
  /** Why the phase can't run in this session; null when it can. */
  whyNot: string | null;
  read: () => Promise<OpenPlan[]>;
  /** Runs the next phase of a plan, or of one the user picks when `file` is null; false when they pick none. */
  run: (file: string | null, where: RunPlace, commitEachPhase?: boolean) => Promise<boolean>;
  /** Opens the New plan sheet, with the place picked so far. */
  onNew: (where: RunPlace) => void;
  onClose: () => void;
}) {
  const { folder, context, whyNot, read, run, onNew, onClose } = props;
  const [plans, setPlans] = useState<OpenPlan[] | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [picked, setPicked] = useState<RunPlace>("this");
  const [commitEachPhase, setCommitEachPhase] = useState(true);
  const [commitTouched, setCommitTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const main = useRef<HTMLDivElement>(null);
  const plan = plans?.find((p) => p.file === file);
  const where = whyNot === null ? picked : "new";
  // Read once, as the dialog opens: the window hands in a new function on every render.
  const readPlans = useRef(read);
  useEffect(() => {
    readPlans.current().then(
      (found) => {
        setPlans(found);
        setFile(found[0]?.file ?? null);
        setCommitEachPhase(found[0]?.commitEachPhase ?? true);
        setCommitTouched(false);
      },
      (err: unknown) => {
        setPlans([]);
        setError(`Couldn't read the folder's plans: ${errorText(err)}`);
      },
    );
  }, []);
  // What is disabled while a phase starts loses the focus, and the keys must keep acting in the dialog.
  useEffect(() => {
    if (busy) main.current?.focus();
  }, [busy]);

  const selectFile = (nextFile: string) => {
    setFile(nextFile);
    const nextPlan = plans?.find((p) => p.file === nextFile);
    setCommitEachPhase(nextPlan?.commitEachPhase ?? true);
    setCommitTouched(false);
  };

  const pickCommit = (nextCommit: boolean) => {
    setCommitEachPhase(nextCommit);
    setCommitTouched(true);
  };

  const start = (from: string | null) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    run(from, where, from === null && !commitTouched ? undefined : commitEachPhase).then(
      (ran) => (ran ? onClose() : setBusy(false)),
      (err: unknown) => {
        setBusy(false);
        setError(errorText(err));
      },
    );
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The window behind it has keys of its own.
    e.stopPropagation();
    if (windowKey(e.nativeEvent, isMac()) === "enter") {
      e.preventDefault();
      if (plan) start(plan.file);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || busy) return;
    const keyed = plans?.slice(0, KEYED_PLANS)[Number(e.key) - 1];
    const others = new Map([
      ["n", () => onNew(where)],
      ["o", () => start(null)],
    ]);
    const act = keyed ? () => selectFile(keyed.file) : others.get(e.key.toLowerCase());
    if (!act) return;
    e.preventDefault();
    act();
  };
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-handoff kd-run-phase"
        aria-label="Run a phase"
        initialFocus=".kd-handoff-main"
        onKeyDown={onKeyDown}
      >
        <header className="kd-handoff-head">
          <div className="kd-handoff-heading">
            <h2 className="kd-handoff-title">Run a phase</h2>
            <p className="kd-sheet-note">The next phase of a plan in {folder}.</p>
          </div>
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-handoff-body">
          <div className="kd-handoff-main" ref={main} tabIndex={-1}>
            <section className="kd-run-phase-group">
              <h3 id="kd-run-phase-plan" className="kd-handoff-caps">
                Plan
              </h3>
              {plans === null && <p className="kd-sheet-note">Reading the folder's plans…</p>}
              {plans?.length === 0 && error === null && (
                <p className="kd-sheet-note">{folder} has no plan with a phase left to do.</p>
              )}
              {plans && plans.length > 0 && (
                <RadioGroup
                  className="kd-run-phase-list"
                  aria-labelledby="kd-run-phase-plan"
                  value={file ?? ""}
                  disabled={busy}
                  onValueChange={(v) => selectFile(String(v))}
                >
                  {plans.map((p, i) => (
                    // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
                    <label key={p.file} className="kd-run-phase-plan" title={p.file}>
                      <Radio value={p.file} className="kd-sr-only" />
                      <PlanWords plan={p} at={i} />
                    </label>
                  ))}
                </RadioGroup>
              )}
              <div className="kd-run-phase-others">
                <Button variant="quiet" kbd="N" disabled={busy} onClick={() => onNew(where)}>
                  New plan…
                </Button>
                <Button variant="quiet" kbd="O" disabled={busy} onClick={() => start(null)}>
                  Choose a plan file…
                </Button>
              </div>
            </section>
            <RunIn session={{ context, whyNot }} folder={folder} where={where} disabled={busy} set={setPicked} />
            <CommitChoice value={commitEachPhase} disabled={busy} set={pickCommit} />
            {plan?.missingHandoff && (
              <p className="kd-run-phase-warn" role="note">
                Phase {plan.missingHandoff.phase}
                {plan.missingHandoff.name ? ` (${plan.missingHandoff.name})` : ""} has no handoff saved yet. Starting
                Phase {plan.next.number} from here skips its decisions; open Phase {plan.missingHandoff.phase}&apos;s
                session to write its handoff first.
              </p>
            )}
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
        <footer className="kd-handoff-foot">
          <span className="kd-home-gap" />
          <Button variant="quiet" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            kbd={modKey(isMac(), "↵")}
            disabled={!plan || busy}
            onClick={() => plan && start(plan.file)}
          >
            {plan ? `Run phase ${plan.next.number}` : "Run the phase"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
