// Ask before handing off a running turn (PL1, board PL1-running-handoff): lets the user cancel, wait for the
// current turn to finish, or interrupt it and write the handoff once the turn settles.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { errorText } from "../error-text.js";
import { modKey, windowKey } from "../keys.js";

/** What the dialog needs of the session whose turn is running. */
export interface RunningTurnSession {
  /** True once Claude is no longer mid-turn (idle or stopped). */
  isIdle: () => boolean;
  /** True if the session closed/archived before its turn settled. */
  isGone: () => boolean;
  subscribe: (fn: () => void) => () => void;
  interrupt: () => void;
}

export function RunningHandoffDialog(props: {
  mac: boolean;
  /** The phase number when the session runs a plan, else null. */
  phase: number | null;
  session: RunningTurnSession;
  /** Called once the turn has ended so the handoff sheet can write from a settled session. */
  onReady: () => void;
  /** Called if the session closed before its turn settled. */
  onGone: () => void;
  onCancel: () => void;
}) {
  const { mac, phase, session, onReady, onGone, onCancel } = props;
  const [mode, setMode] = useState<"ask" | "waiting" | "stopping">("ask");
  const [error, setError] = useState<string | null>(null);
  const settled = useRef(false);

  const settle = useCallback(
    (outcome: "ready" | "gone") => {
      if (settled.current) return;
      settled.current = true;
      if (outcome === "ready") onReady();
      else onGone();
    },
    [onGone, onReady],
  );

  useEffect(() => {
    // Watch even in "ask" mode: if the turn finishes or the session closes while the dialog is up, settle immediately.
    const check = () => {
      if (session.isGone()) settle("gone");
      else if (session.isIdle()) settle("ready");
    };
    check();
    if (settled.current) return;
    return session.subscribe(check);
  }, [session, settle]);

  const waitForTurn = () => {
    if (mode !== "ask") return;
    setError(null);
    if (session.isGone()) return settle("gone");
    if (session.isIdle()) return settle("ready");
    setMode("waiting");
  };

  const stopAndHandOff = () => {
    if (mode === "stopping") return;
    setError(null);
    if (session.isGone()) return settle("gone");
    if (session.isIdle()) return settle("ready");
    try {
      session.interrupt();
      setMode("stopping");
    } catch (err) {
      setError(`Couldn't stop the turn: ${errorText(err)}`);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (windowKey(e.nativeEvent, mac) === "enter") {
      e.preventDefault();
      stopAndHandOff();
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onCancel()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-running-handoff" aria-label="Claude is still working" onKeyDown={onKeyDown}>
        <div className="kd-running-handoff-head">
          <StatusRing state="waiting" size={14} />
          <h2 className="kd-running-handoff-title">Claude is still working</h2>
        </div>
        <p className="kd-running-handoff-copy">
          {phase !== null ? `Phase ${phase}` : "This session"} is mid-turn. Starting a new session while this one keeps
          editing would put two Claudes in the same folder.
        </p>
        {mode !== "ask" && (
          <p className="kd-sheet-note" role="status">
            {mode === "stopping" ? "Stopping the turn before writing the handoff…" : "Waiting for the turn to finish…"}
          </p>
        )}
        {error && (
          <p className="kd-sheet-note kd-sheet-error" role="alert">
            {error}
          </p>
        )}
        <footer className="kd-running-handoff-actions">
          <Button variant="quiet" kbd="Esc" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="secondary" disabled={mode !== "ask"} onClick={waitForTurn}>
            Wait for turn to finish
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} disabled={mode === "stopping"} onClick={stopAndHandOff}>
            Stop turn &amp; hand off
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
