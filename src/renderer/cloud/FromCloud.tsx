// What a cloud session pushed after it was brought home (plan CF12, board CL-since), in the band over the message box of
// the session here. Loaded when there is something to get.

import { useState } from "react";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { Apart } from "../../main/coordinator/worktrees.js";
import { pushedSince } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { useWaited } from "../chat/WaitingBand.js";
import { errorText } from "../error-text.js";
import { counted } from "../window/sessions.js";
import { gotSince, movedOn } from "./since-words.js";
import "./from-cloud.css";

/** The commits it names: a longer list is the cloud session's own view. */
const NAMED = 3;

/** The commits by their first lines, the newest where there are many. */
function lackedWords(lacks: string[]): string {
  const more = lacks.length - NAMED;
  const named = lacks.slice(-NAMED).join(", ");
  return `This worktree lacks ${lacks.length === 1 ? "it" : "them"}: ${named}${more > 0 ? ` and ${more} more` : ""}.`;
}

/** `here` is the id of the session it stands in. */
export function FromCloud({ session, here, onShow }: { session: CloudRow; here: string; onShow: () => void }) {
  const lacks = pushedSince(session);
  const time = useWaited(session.pushed?.at);
  const [apart, setApart] = useState<Apart | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = (what: Promise<Apart | null>) => {
    setBusy(true);
    setFailed(null);
    void what.then(setApart, (err: unknown) => setFailed(errorText(err))).finally(() => setBusy(false));
  };
  const title = `${gotSince(session)} ${counted(lacks.length, "commit")} after you brought it home`;
  return (
    <section className="kd-band kd-from-cloud" aria-label={title}>
      <header className="kd-band-head">
        From the cloud
        <span className="kd-band-meta">{time}</span>
      </header>
      <h3 className="kd-band-title">{title}</h3>
      <p>{apart ? movedOn(session, "This worktree", apart) : lackedWords(lacks)}</p>
      {failed && <p role="alert">{failed}</p>}
      <div className="kd-from-cloud-actions">
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => act(bridge().cloud.get(session.id, apart !== null, here))}
        >
          {apart ? "Merge them" : lacks.length === 1 ? "Get it" : "Get them"}
        </Button>
        <Button variant="secondary" onClick={onShow}>
          Show the cloud session
        </Button>
        <Button
          variant="quiet"
          disabled={busy}
          onClick={() =>
            act(
              bridge()
                .cloud.leave(session.id)
                .then(() => null),
            )
          }
        >
          Not now
        </Button>
      </div>
    </section>
  );
}
