// Confirmation sheet for opening a draft pull request on Azure DevOps from a local session's pushed branch.
// Nothing is sent until the user presses Open pull request.

import { useState } from "react";
import type { SessionPullTarget } from "../../main/pulls/session-pull.js";
import { DESCRIPTION_MAX, TITLE_MAX } from "../../shared/cloud-pull-text.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { SendFrame } from "../parts/SendFrame.js";
import "./session-open-pull.css";

export function SessionOpenPullSheet(props: {
  sessionId: string;
  target: SessionPullTarget;
  onOpened: (id: number) => void;
  onClose: () => void;
}) {
  const { sessionId, target, onOpened, onClose } = props;
  const [title, setTitle] = useState(target.title);
  const [description, setDescription] = useState(target.description);
  const [sending, setSending] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);

  const send = async () => {
    setSending(true);
    setWrong(null);
    try {
      const opened = await bridge().pulls.openSessionPull(sessionId, { title, description });
      onOpened(opened.id);
    } catch (err) {
      setWrong(errorText(err));
      setSending(false);
    }
  };

  return (
    <SendFrame
      title="Open a pull request"
      wrong={wrong === null ? null : { head: "Opening the pull request didn’t finish.", why: wrong }}
      busy={sending}
      over={false}
      note="Opens as a draft on Azure DevOps, as you."
      send={sending ? "Opening…" : "Open pull request"}
      disabled={title.trim() === ""}
      onSend={() => void send()}
      onClose={onClose}
    >
      <dl className="kd-send-facts kd-session-pull">
        <dt>Title</dt>
        <dd>
          <input
            className="kd-session-pull-field"
            aria-label="Title"
            maxLength={TITLE_MAX}
            readOnly={sending}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </dd>
        <dt>Description</dt>
        <dd>
          <textarea
            className="kd-session-pull-field"
            aria-label="Description"
            maxLength={DESCRIPTION_MAX}
            readOnly={sending}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </dd>
        <dt>Branches</dt>
        <dd>
          {target.source} into {target.target} ({target.repository})
        </dd>
      </dl>
    </SendFrame>
  );
}
