import type { CloudAsk } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { CloudWords } from "../cloud/CloudWords.js";
import { cloudHeadline } from "../cloud/headline.js";
import { counted } from "../window/sessions.js";
import "../coordinator/under-turn.css";

/** A cloud session's open question (board CL-asks): Claude's words and where it comes from. The answer is written on claude.ai. */
export function CloudAskView({ ask, onOpen, skip }: { ask: CloudAsk; onOpen: () => void; skip: (() => void) | null }) {
  const { said } = ask;
  const { pull } = said;
  const { title, rest } = cloudHeadline(said);
  const pushed = ask.commits === null ? "" : ` · ${counted(ask.commits, "commit")} pushed`;
  return (
    <>
      <p className="kd-under-caption">Cloud · asks {pull ? "on its pull request" : "in its newest commit"}</p>
      <h2 className="kd-needs-said-to-you">{title}</h2>
      {rest && <CloudWords {...{ said, rest }} />}
      <p className="kd-under-caption kd-needs-cloud-from">
        {pull
          ? `Claude’s comment on ${pull.draft ? "draft " : ""}pull request ${pull.number}`
          : "Claude’s newest commit"}{" "}
        · {ask.repository} @ {ask.branch}
        {pushed}
      </p>
      <div className="kd-needs-actions" data-spread="">
        <span className="kd-needs-cloud-where">You answer on claude.ai.</span>
        <span>
          {skip && (
            <Button variant="quiet" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
          <Button variant="primary" kbd="↵" onClick={onOpen}>
            Open on claude.ai
          </Button>
        </span>
      </div>
    </>
  );
}
