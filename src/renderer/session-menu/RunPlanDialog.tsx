// Run plan as phases (PL9, board PL9-phase-commits): asks once when starting a plan from Home whether each phase
// should commit its own changes locally or leave them uncommitted.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { OpenPlan } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { isMac, modKey, windowKey } from "../keys.js";
import { CommitChoice } from "./CommitChoice.js";
import "./run-phase.css";

/** Relative path of `file` under `cwd` for the dialog subtitle, falling back to `file`. */
function relativePlan(cwd: string, file: string): string {
  const sep = cwd.endsWith("/") || cwd.endsWith("\\") ? "" : cwd.includes("\\") ? "\\" : "/";
  const prefix = `${cwd}${sep}`;
  return file.startsWith(prefix) ? file.slice(prefix.length) : file;
}

export function RunPlanDialog(props: {
  folder: string;
  cwd: string;
  plan: OpenPlan;
  mac?: boolean;
  onStart: (commitEachPhase: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const { folder, cwd, plan, mac = isMac(), onStart, onClose } = props;
  const [commitEachPhase, setCommitEachPhase] = useState(plan.commitEachPhase ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const main = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (busy) main.current?.focus();
  }, [busy]);

  const start = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    onStart(commitEachPhase).then(
      () => onClose(),
      (err: unknown) => {
        setBusy(false);
        setError(errorText(err));
      },
    );
  };

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (windowKey(e.nativeEvent, mac) === "enter") {
      e.preventDefault();
      start();
    }
  };

  const phasesText = `${plan.phases} ${plan.phases === 1 ? "phase" : "phases"}`;
  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-handoff kd-run-phase"
        aria-label="Run plan as phases"
        initialFocus=".kd-handoff-main"
        onKeyDown={onKeyDown}
      >
        <header className="kd-handoff-head">
          <div className="kd-handoff-heading">
            <h2 className="kd-handoff-title">Run plan as phases</h2>
            <p className="kd-sheet-note">
              {plan.name} · {relativePlan(cwd, plan.file)} · {phasesText}
            </p>
          </div>
          <span className="kd-run-phase-folder">{folder}</span>
        </header>
        <div className="kd-handoff-body">
          <div className="kd-handoff-main" ref={main} tabIndex={-1}>
            <CommitChoice value={commitEachPhase} disabled={busy} set={setCommitEachPhase} />
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
        <footer className="kd-handoff-foot">
          <span className="kd-home-gap" />
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} disabled={busy} onClick={start}>
            Start Phase {plan.next.number}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
