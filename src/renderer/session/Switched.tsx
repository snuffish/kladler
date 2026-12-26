// Over the message box once another branch came to the folder a session shares (SS8, board RN-branch).

import type { Switched as Info } from "../../main/sessions/sessions.js";
import { useWaited } from "../chat/WaitingBand.js";
import "./switched.css";

/** `told` while a turn runs: Claude hears of it in that turn. */
export function Switched({ switched, told }: { switched: Info; told: boolean }) {
  const { from, to, at, by } = switched;
  const age = useWaited(at);
  return (
    <div className="kd-switched">
      <p role="status">
        <strong>
          This folder is on {to ?? "no branch"} now, not {from ?? "a detached HEAD"}.
        </strong>{" "}
        {by === null ? "It was switched" : `${by} switched it`} {age ? `${age} ago` : "just now"}.{" "}
        {told ? "Claude has been told." : "Claude is told with your next message."}
      </p>
    </div>
  );
}
