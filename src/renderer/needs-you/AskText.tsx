import { oneLine } from "../../shared/cards.js";

/** What a folded row asks: an approval's command itself, on one line with the whole of it on hover, else the question. */
export const AskText = ({ asked, command }: { asked: string; command: string | null }) =>
  command === null ? (
    <span className="kd-needs-row-text">{asked}</span>
  ) : (
    <span className="kd-needs-row-text kd-needs-row-command" title={command}>
      {oneLine(command)}
    </span>
  );
