// After each phase (PL9, board PL9-phase-commits): whether Claude commits each phase's own changes locally or leaves
// them uncommitted (hiding the uncommitted-paths warning on the Phase done card).

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useId } from "react";
import "./run-phase.css";

export function CommitChoice(props: { value: boolean; disabled: boolean; set: (commitEachPhase: boolean) => void }) {
  const id = useId();
  return (
    <section className="kd-run-phase-group" aria-labelledby={id}>
      <h3 id={id} className="kd-handoff-caps">
        After each phase
      </h3>
      <RadioGroup
        className="kd-run-phase-list"
        aria-labelledby={id}
        value={props.value ? "commit" : "leave"}
        disabled={props.disabled}
        onValueChange={(v) => props.set(v !== "leave")}
      >
        {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
        <label className="kd-run-phase-place" data-disabled={props.disabled || undefined}>
          <Radio value="commit" disabled={props.disabled} className="kd-sr-only" />
          <span className="kd-run-phase-dot" aria-hidden="true" />
          <span>
            <b>Commit each phase&apos;s work</b>
            <span className="kd-sheet-note">
              Tells Claude to commit the phase&apos;s own changes before calling phase_done, so each phase can be
              reviewed or reverted on its own.
            </span>
          </span>
        </label>
        {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
        <label className="kd-run-phase-place" data-disabled={props.disabled || undefined}>
          <Radio value="leave" disabled={props.disabled} className="kd-sr-only" />
          <span className="kd-run-phase-dot" aria-hidden="true" />
          <span>
            <b>Leave uncommitted</b>
            <span className="kd-sheet-note">
              Tells Claude not to commit; hides the uncommitted-paths warning on the Phase done card.
            </span>
          </span>
        </label>
      </RadioGroup>
    </section>
  );
}
