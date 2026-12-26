import type { ApprovalChange, ChangeLine } from "@moonvane/core/protocol";
import { Button } from "./Button.js";
import { FileCounts } from "./FileCounts.js";

/** The most lines a card shows of a change before you ask for the rest. */
const FIRST_LINES = 12;

const SIGN = { same: "", del: "−", add: "+" };
/** The tint and the sign say it to the eye only. */
const SAID = { same: "", del: "Out: ", add: "In: " };

/** Whether a card leaves some of it out until you press *Show all*. */
export const isLong = (change: ApprovalChange) => change.lines.length > FIRST_LINES;

function Line({ line }: { line: ChangeLine }) {
  if (line.kind === "gap")
    return (
      <div className="kd-change-line" data-kind="gap">
        <span className="kd-sr-only">Lines left out, which stay as they are</span>
      </div>
    );
  return (
    <div className="kd-change-line" data-kind={line.kind}>
      <span className="kd-change-n">{line.n}</span>
      <span className="kd-change-sign" aria-hidden="true">
        {SIGN[line.kind]}
      </span>
      <span className="kd-change-text">
        {SAID[line.kind] && <span className="kd-sr-only">{SAID[line.kind]}</span>}
        {line.text}
      </span>
    </div>
  );
}

/** What an edit asks to do to its file (board SC-edit and SC-new): the lines that go and come, as a review has them. */
export function Change(props: { change: ApprovalChange; all: boolean; onAll: () => void; kbd?: string }) {
  const { change, all, onAll, kbd } = props;
  const count = (kind: string) => change.lines.filter((l) => l.kind === kind).length;
  const lines = all ? change.lines : change.lines.slice(0, FIRST_LINES);
  return (
    <figure className="kd-change" aria-label={`The change in ${change.path}`}>
      <figcaption className="kd-change-head">
        <span>
          {change.path}
          {change.isNew && " · new file"}
        </span>
        <FileCounts adds={count("add")} dels={count("del")} />
      </figcaption>
      {change.lines.length === 0 && !change.endings && (
        <p className="kd-change-none">{change.isNew ? "An empty file" : "Changes nothing"}</p>
      )}
      {change.endings && <p className="kd-change-none">Every line will end with {change.endings}</p>}
      {lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines can repeat, and the list only grows at its end.
        <Line key={i} line={l} />
      ))}
      {isLong(change) && !all && (
        <div className="kd-change-more">
          <Button variant="quiet" {...(kbd ? { kbd } : {})} onClick={onAll}>
            Show all {change.lines.filter((l) => l.kind !== "gap").length} lines
          </Button>
        </div>
      )}
    </figure>
  );
}
