// The strip over the chat of a session started from a handoff (plan M4 HO1d, board I · 3 The next session starts lean):
// which handoff, how big, from which phase's session and when, with Open to read it and Ask phase N (HO3c). A phase
// started on its own (HO4b) also offers Stop and Edit.

import type { HandoffLink } from "../../main/plans/handoffs.js";
import { Button } from "../../ui/components/Button.js";
import { ageOf } from "../clock.js";

/** About how many tokens, as the board writes them: `520`, `2.1k`. */
const tokens = (n: number) => (n < 1000 ? `${n}` : `${(n / 1000).toFixed(1)}k`);

/** Two phases and the handoff between them, as the board draws it. */
export const HandoffIcon = () => (
  <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true" className="kd-handoff-icon">
    <circle cx="3.5" cy="8" r="2" fill="none" />
    <circle cx="12.5" cy="8" r="2" fill="none" />
    <path d="M5.5 8h5" />
  </svg>
);

export function HandoffBanner(props: {
  link: HandoffLink;
  now: number;
  onOpen: () => void;
  onAsk: () => void;
  /** Only on a phase started on its own: ends this session, keeping the handoff. */
  onStop?: () => void;
  /** Only on a phase started on its own: ends this session and opens the handoff to change and start again. */
  onEdit?: () => void;
}) {
  const { link, now, onOpen, onAsk } = props;
  const age = ageOf(now - link.at);
  const when = age === "now" ? "just now" : `${age} ago`;
  const name = link.file.split(/[\\/]/).at(-1) ?? link.file;
  const fromText = link.phase === null ? when : `from session ${link.phase}, ${when}`;
  return (
    <div className="kd-handoff-banner">
      <HandoffIcon />
      <p className="kd-handoff-banner-text">
        <b>
          {link.phase === null
            ? "Started from the earlier session's handoff"
            : `Started from the phase ${link.phase} handoff`}
        </b>
        <span>
          {name} · {tokens(link.tokens)} tokens · {fromText}
        </span>
      </p>
      <div className="kd-handoff-banner-actions">
        <Button variant="quiet" onClick={onOpen}>
          Open
        </Button>
        <Button variant="secondary" onClick={onAsk}>
          {link.phase === null ? "Ask earlier session" : `Ask phase ${link.phase}`}
        </Button>
        {props.onEdit && (
          <Button variant="secondary" onClick={props.onEdit}>
            Edit
          </Button>
        )}
        {props.onStop && (
          <Button variant="secondary" onClick={props.onStop}>
            Stop
          </Button>
        )}
      </div>
    </div>
  );
}
