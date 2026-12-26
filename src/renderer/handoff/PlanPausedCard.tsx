// Paused plan band (PL4, board PL4-paused-plan): shown over the message box on relaunch when a phase finished
// while MoonVane was closed without writing a handoff. One press writes the handoff and starts the next phase.

import { useCallback, useEffect, useRef, useState } from "react";
import type { PausedPlan } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { BandHead } from "../../ui/components/Card.js";
import { errorText } from "../error-text.js";
import { isMac, modKey, windowKey } from "../keys.js";

export function PlanPausedCard(props: {
  title: string | null;
  file: string;
  paused: PausedPlan;
  onContinue: () => Promise<void>;
  onLeavePaused: () => Promise<void>;
  mac?: boolean;
}) {
  const { title, file, paused, onContinue, onLeavePaused, mac = isMac() } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const go = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    onContinue().catch((err: unknown) => {
      inFlight.current = false;
      if (!mounted.current) return;
      setBusy(false);
      setError(`Couldn't continue the plan: ${errorText(err)}`);
    });
  }, [onContinue]);

  const dismiss = () => {
    if (inFlight.current) return;
    setError(null);
    onLeavePaused().catch((err: unknown) => {
      if (mounted.current) setError(`Couldn't dismiss: ${errorText(err)}`);
    });
  };

  // ⌘↵ only while focus is in the band: in the message box it adds a line.
  useEffect(() => {
    const el = box.current;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "enter") return;
      e.preventDefault();
      go();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [go, mac]);

  const head = title ? `Plan paused · ${title}` : "Plan paused";
  return (
    <section ref={box} className="kd-band kd-plan-paused" aria-label={head}>
      <BandHead ring="waiting" label={head} meta="closed before handoff" more={0} />
      <p className="kd-plan-paused-heading">
        Phase {paused.phase} finished while MoonVane was closed. Continue to Phase {paused.nextPhase}?
      </p>
      <p className="kd-plan-paused-note">
        <code>{file}</code> ticks Phase {paused.phase} ({paused.name}), with no handoff saved yet.
      </p>
      {busy && (
        <p className="kd-plan-paused-note" role="status">
          Writing handoff and starting Phase {paused.nextPhase}…
        </p>
      )}
      {error && (
        <p className="kd-plan-paused-error" role="alert">
          {error}
        </p>
      )}
      <footer className="kd-plan-paused-actions">
        <Button variant="quiet" disabled={busy} onClick={dismiss}>
          Leave paused
        </Button>
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={busy} onClick={go}>
          Write handoff &amp; continue
        </Button>
      </footer>
    </section>
  );
}
