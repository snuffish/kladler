import type { SessionDiff } from "../../shared/ipc.js";
import { whoseOf } from "./whose.js";

const LIST = new Intl.ListFormat("en");

/** The line over a file's diff that isn't this session's alone; none over one that is. */
export function WhoseNote({ file }: { file: SessionDiff }) {
  if (!file.editors) return null;
  const others = LIST.format(file.editors.others);
  const whose = whoseOf(file);
  if (whose === "session" && !others) return null;
  return (
    <p className="kd-review-whose">
      {whose === "others" && (
        <>
          <strong>Not from this session</strong> · {others} edited this. Approve and Revert leave it alone.
        </>
      )}
      {whose === "unknown" && (
        <>
          <strong>Not known whose</strong> · No session's edit made this. A command did, or you.
        </>
      )}
      {whose === "session" && (
        <>
          <strong>Not from this session alone</strong> · {others} edited this too, so Revert can take theirs back.
        </>
      )}
    </p>
  );
}
