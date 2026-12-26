// Ask phase N (plan M4 HO3c, board I · 3 The next session starts lean, the "Asked phase 2's session" block): one
// question to a fork of the session that wrote the handoff. It is a turn of its own at the chat's end: your question on
// your side, the answer on the other with Add to this chat and Dismiss.

import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { ReplyMarkdown } from "../chat/Markdown.js";
import { errorText } from "../error-text.js";
import { HandoffIcon } from "./HandoffBanner.js";

type Step =
  | { step: "asking" }
  | { step: "waiting"; question: string }
  | { step: "answered"; question: string; answer: string }
  | { step: "failed"; question: string; error: string };

/** The question and answer as they go into the chat, so Claude reads them as what the earlier session said. */
export function askedText(phase: number | null, question: string, answer: string): string {
  if (phase === null) return `I asked the earlier session: ${question}\n\nThe earlier session answered: ${answer}`;
  return `I asked phase ${phase}'s session: ${question}\n\nPhase ${phase} answered: ${answer}`;
}

function askLabels(phase: number | null) {
  if (phase === null) {
    return {
      who: "earlier session",
      askHeading: "Ask earlier session",
      askedHeading: "Asked earlier session",
      placeholder: "What should the earlier session tell you?",
      fromStrong: "Earlier session",
      fromNote: "a fork · the earlier session stays as it was",
      reading: "Earlier session is reading…",
    };
  }
  return {
    who: `phase ${phase}`,
    askHeading: `Ask phase ${phase}'s session`,
    askedHeading: `Asked phase ${phase}'s session`,
    placeholder: `What should phase ${phase} tell you?`,
    fromStrong: `Phase ${phase}`,
    fromNote: `a fork · session ${phase} stays as it was`,
    reading: `Phase ${phase} is reading…`,
  };
}

export function AskPhase(props: {
  phase: number | null;
  ask: (question: string) => Promise<string>;
  /** Sends text into this session's chat. */
  add: (text: string) => void;
  onClose: () => void;
}) {
  const { phase, ask, add, onClose } = props;
  const [state, setState] = useState<Step>({ step: "asking" });
  const [question, setQuestion] = useState("");

  const send = (q: string) => {
    setState({ step: "waiting", question: q });
    ask(q).then(
      (answer) => setState({ step: "answered", question: q, answer }),
      (err: unknown) => setState({ step: "failed", question: q, error: errorText(err) }),
    );
  };

  const asking = state.step === "asking";
  // The answer is taller than what stood there while it was read; seen, it stays in view, and else moves nothing.
  const turn = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each step has its own height.
  useLayoutEffect(() => {
    const at = turn.current?.getBoundingClientRect();
    const log = turn.current?.parentElement?.getBoundingClientRect();
    if (at && log && at.top < log.bottom && at.bottom > log.top) turn.current?.scrollIntoView({ block: "nearest" });
  }, [state.step]);

  const labels = askLabels(phase);
  return (
    <section ref={turn} aria-label={`Answer from ${labels.who}`} className="kd-turn kd-phase-ask">
      <div className="kd-turn-mine">
        <div className="kd-turn-stick">
          <h3 className="kd-phase-ask-to">
            <HandoffIcon />
            {asking ? labels.askHeading : labels.askedHeading}
          </h3>
          {asking ? (
            <form
              className="kd-phase-ask-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (question.trim()) send(question.trim());
              }}
            >
              <input
                className="kd-phase-ask-input"
                aria-label={`Question for ${labels.who}`}
                placeholder={labels.placeholder}
                // biome-ignore lint/a11y/noAutofocus: the field opens because the user pressed Ask phase N.
                autoFocus
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onClose();
                }}
              />
              <div className="kd-phase-ask-actions">
                <Button variant="secondary" type="submit" disabled={!question.trim()}>
                  Ask
                </Button>
                <Button variant="quiet" onClick={onClose}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <p className="kd-phase-ask-words">{state.question}</p>
          )}
        </div>
      </div>
      <div className="kd-turn-claude">
        <p className="kd-phase-ask-from">
          <strong>{labels.fromStrong}</strong> <span>{labels.fromNote}</span>
        </p>
        {state.step === "waiting" && <p role="status">{labels.reading}</p>}
        {state.step === "answered" && (
          <div className="kd-msg kd-read">
            <ReplyMarkdown source={state.answer} />
          </div>
        )}
        {state.step === "failed" && (
          <p className="kd-sheet-error" role="alert">
            {state.error}
          </p>
        )}
        {!asking && (
          <div className="kd-phase-ask-actions">
            {state.step === "answered" && (
              <Button
                variant="secondary"
                onClick={() => {
                  add(askedText(phase, state.question, state.answer));
                  onClose();
                }}
              >
                Add to this chat
              </Button>
            )}
            {state.step === "failed" && (
              <Button variant="secondary" onClick={() => send(state.question)}>
                Try again
              </Button>
            )}
            <Button variant="quiet" onClick={onClose}>
              Dismiss
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
