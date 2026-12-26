// The plan strip over the session view (board I · 1 A phase ends, plan HO1b): how full the session's context is, with a
// tick where Claude Code compacts on its own, and Hand off (⇧⌘H, HO1c); for a session that runs a plan's phase, where
// it is in the plan (HO2b, board I-Plan).

import type { UsageInfo } from "@moonvane/core/protocol";
import type { CSSProperties } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { PlanIcon } from "../../ui/components/PlanIcon.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { modKey } from "../keys.js";

/** "612k": tokens in thousands, as the board writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/**
 * The plan strip, named Plan as the board's is: where the session is in its plan when it runs one, the context
 * meter once the session has read it, and Hand off.
 */
export function PlanStrip(props: {
  mac: boolean;
  plan: PlanView | null;
  context: UsageInfo["context"] | undefined;
  /** In a plan session, Settings' Suggest a handoff at: past it the meter turns peach (HO4c); null outside a plan. */
  warnAt: number | null;
  onHandOff: () => void;
  /** Whether the Plan pane shows, which the plan's button toggles. */
  pane: boolean;
  onPane: () => void;
  /** While the session starts, the strip lies under the starting state's scrim and takes no clicks or focus. */
  starting: boolean;
  /** True while Claude is paused in PreCompact waiting for Hand off or Compact (PL12). */
  pausedCompact?: boolean;
}) {
  return (
    <section aria-label="Plan" className="kd-plan-strip" inert={props.starting}>
      {props.plan && (
        <Where plan={props.plan} pane={props.pane} onPane={props.onPane} pausedCompact={props.pausedCompact === true} />
      )}
      {props.context && <ContextMeter context={props.context} warnAt={props.warnAt} />}
      <Button variant="secondary" kbd={modKey(props.mac, "H", true)} onClick={props.onHandOff}>
        Hand off
      </Button>
    </section>
  );
}

/** A longer plan has no rings on the strip: they would leave no room for the words, which say the same. */
const MOST_RINGS = 12;

/**
 * Where the session is in its plan, in one button that shows or hides the Plan pane, which lists the phases: the plan's
 * name, a ring per phase with this session's outlined, and `Phase 2/5 · Payment service`.
 */
function Where({
  plan,
  pane,
  onPane,
  pausedCompact,
}: {
  plan: PlanView;
  pane: boolean;
  onPane: () => void;
  pausedCompact: boolean;
}) {
  const { phases, current } = plan;
  const name = phases.find((p) => p.number === current)?.name;
  const at = `Phase ${current}${phases.length > 0 ? `/${phases.length}` : ""}${name ? ` · ${name}` : ""}`;
  const called = plan.title ?? plan.file;
  return (
    <>
      <button
        type="button"
        className="kd-plan-where"
        aria-pressed={pane}
        title={`${pane ? "Hide" : "Show"} the plan: ${called}, ${at}`}
        onClick={onPane}
      >
        <PlanIcon />
        <span className="kd-plan-name">{called}</span>{" "}
        {phases.length <= MOST_RINGS && (
          <span className="kd-plan-rings" aria-hidden="true">
            {phases.map((p) => (
              <span key={p.number} className="kd-plan-ring" data-current={p.number === current || undefined}>
                <StatusRing state={p.done ? "done" : "idle"} size={14} />
              </span>
            ))}
          </span>
        )}
        <span className="kd-plan-at">{at}</span>
      </button>
      {pausedCompact && (
        <span className="kd-plan-holding" role="status" title="Paused before compact">
          Paused before compact
        </span>
      )}
      {!pausedCompact && plan.holdingHandoff === "queued" && (
        <span className="kd-plan-holding" role="status" title="Handoff waits for queued message">
          Handoff waits for queued message
        </span>
      )}
      {plan.error && (
        <span className="kd-plan-error" title={plan.error}>
          Can't read the plan: {plan.error}
        </span>
      )}
      <span className="kd-plan-gap" />
    </>
  );
}

function ContextMeter({ context, warnAt }: { context: NonNullable<UsageInfo["context"]>; warnAt: number | null }) {
  // Rounded as the status bar's `ctx 61%` is, so the two never disagree.
  const used = Math.round(context.percent);
  const past = warnAt !== null && used >= warnAt;
  const tick = context.autoCompact === null ? null : Math.round((context.autoCompact / context.max) * 100);
  const compacts = tick === null ? "" : `Claude Code compacts at ${tick}%`;
  // A styled bar rather than <meter>, which can't hold the tick; as the footer's usage bars are.
  const meter = {
    role: "meter",
    "aria-label": "Context used",
    "aria-valuemin": 0,
    "aria-valuemax": 100,
    "aria-valuenow": used,
    "aria-valuetext": [
      `${thousands(context.tokens)} tokens, ${used}%`,
      past ? `past ${warnAt}%, a good time to hand off` : "",
      compacts,
    ]
      .filter(Boolean)
      .join("; "),
  };
  return (
    <div className="kd-context">
      <span className="kd-context-name">Context</span>
      <span className="kd-context-figure">
        {thousands(context.tokens)} · {used}%
      </span>
      <span
        className="kd-context-bar"
        data-past={past || undefined}
        // Says what the tick marks to a pointer, as the meter's text does to a screen reader.
        title={compacts || undefined}
        style={{ "--used": `${used}%` } as CSSProperties}
        {...meter}
      >
        {tick !== null && <span className="kd-context-tick" style={{ left: `${tick}%` }} />}
      </span>
    </div>
  );
}
