import type { Outcome, PastAsk } from "../../shared/cards.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { ageOf } from "../clock.js";
import { AskText } from "./AskText.js";

/** An outcome in words, as the row says it. */
const OUTCOME: Record<Outcome, string> = {
  answered: "Answered",
  approved: "Approved",
  denied: "Denied",
  dismissed: "Dismissed",
  expired: "Expired",
};

/** What an ask was, as the queue's rows name it. */
const KIND: Record<PastAsk["kind"], string> = {
  question: "Question",
  approval: "Approve",
  trust: "Trust",
  compact: "Compact",
  proposal: "Proposal",
  screen: "Surface",
  surface: "Surface",
};

interface EarlierProps {
  /** The asks that left the queue and fit the filter, newest first. */
  asks: readonly PastAsk[];
  /** Opens the Claude Code session an ask came from, as History's Reopen does. */
  onReopen: (claudeSession: string) => void;
  now: number;
}

/**
 * Needs you's Earlier list (issue 518): each question, approval and screen that left the queue, how it left and when,
 * newest first. A row opens its session; j/k, gg and G walk the rows once focus is in the list.
 */
export function Earlier({ asks, onReopen, now }: EarlierProps) {
  if (asks.length === 0) return null;
  return (
    <section className="kd-needs-pulls" aria-label="Earlier">
      <h2 className="kd-needs-pulls-title">Earlier</h2>
      <div className="kd-needs-earlier" data-nav-list=".kd-needs-row">
        {asks.map((a) => {
          const { claudeSession } = a;
          return (
            <button
              key={`${a.id}-${a.at}`}
              type="button"
              className="kd-needs-row kd-needs-past"
              disabled={claudeSession === null}
              // The columns cut long text short; the whole of it shows on hover.
              title={`${a.command ?? a.asked} · ${OUTCOME[a.outcome]}${a.said ? `: ${a.said}` : ""} · ${a.sessionName}${
                claudeSession === null ? " · Its session ended before it had a conversation to open" : ""
              }`}
              onClick={() => claudeSession !== null && onReopen(claudeSession)}
            >
              <StatusRing state={a.outcome === "answered" || a.outcome === "approved" ? "done" : "idle"} size={12} />
              <span className="kd-needs-kind">{KIND[a.kind]}</span>
              <AskText asked={a.asked} command={a.command ?? null} />
              <span className="kd-needs-outcome">
                {OUTCOME[a.outcome]}
                {a.said ? `: ${a.said}` : ""}
              </span>
              <span className="kd-needs-row-session kd-needs-past-session">{a.sessionName}</span>
              <span className="kd-needs-row-session">{ageOf(Math.max(0, now - a.at))}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
