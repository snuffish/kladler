import type { ExplainedBuild, FailedStep } from "@moonvane/azure-devops/protocol";
import { buildWords } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { useAnswerKey } from "../answer-key.js";
import { modKey } from "../keys.js";
import { BuildLog, buildWay, fixable, logUrl, whyOf } from "../parts/FailedBuild.js";

/** The open build: what went wrong, why, and the log around it. */
export function BuildView(props: {
  build: ExplainedBuild;
  /** False while a sheet has the keys. */
  keys: boolean;
  mac: boolean;
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  skip: (() => void) | null;
}) {
  const { build, keys, mac, onFix, skip } = props;
  const step = fixable(build);
  const fix = () => step && onFix(build, step);
  useAnswerKey(keys && step !== null, mac, fix);
  return (
    <>
      <h2 className="kd-needs-said-to-you">{buildWords(build)}</h2>
      <p className="kd-needs-why">{whyOf(build)}</p>
      <BuildLog build={build} />
      <div className="kd-needs-actions" data-spread="">
        <a className="kd-button" data-variant="quiet" href={logUrl(build)} target="_blank" rel="noreferrer">
          {buildWay(build)} ↗
          <Kbd keys="O" />
        </a>
        <span>
          {skip && (
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
          {step && (
            <Button variant="primary" kbd={modKey(mac, "↵")} onClick={fix}>
              Fix in a session
            </Button>
          )}
        </span>
      </div>
    </>
  );
}
