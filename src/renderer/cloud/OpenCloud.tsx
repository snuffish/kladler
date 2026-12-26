// The cloud session picked in the sidebar: its view, and Review of its branch over it. Loaded when a cloud row is
// first picked, so the window's first paint carries none of it.

import { Suspense, useEffect, useState } from "react";
import type { HomeAnswer, HomeAsk } from "../../main/cloud/cloud-home.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { Apart } from "../../main/coordinator/worktrees.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { Findable } from "../find/Findable.js";
import { isMac, windowKey } from "../keys.js";
import { lazyView } from "../lazy-view.js";
import { ReadImage } from "../review/read-image.js";
import { CloudView } from "./CloudView.js";
import { OpenPullSheet } from "./OpenPullSheet.js";

const CloudReview = lazyView(async () => (await import("./CloudReview.js")).CloudReview);

const cloudWork = (id: string) => bridge().cloud.work(id);
const cloudDiff = (id: string) => bridge().cloud.diff(id);
const cloudLines = (id: string, blob: string) => bridge().cloud.lines(id, blob);

/** One session, by its row's `key`: another row starts on its own view, not on the Review that was open. */
export function OpenCloud(props: {
  session: CloudRow;
  now: number;
  /** Opens claude.ai for the session. */
  onOpen: () => void;
  /** Removes its row; false asks first, where the session may go on. */
  onRemove: (sure: boolean) => void;
  /** Brings the session home, and settles when it is there, asks first or the window has said why not. */
  onHome: (answer: HomeAnswer | null) => Promise<void>;
  /** What it asks first, a new object each time it does: that, or whether to remove the row. */
  asked: { asks: HomeAsk | "remove" } | null;
  /** Whether its keys are the window's now. */
  keys: boolean;
  onNotNow: () => void;
  /** Shows the session it was brought home to; null while none is open. */
  onShowLocal: (() => void) | null;
  onError: (message: string) => void;
}) {
  const { session, asked, onError } = props;
  const { id } = session;
  const [reviewing, setReviewing] = useState(false);
  // The newest commit as Open a pull request… was pressed; null while its sheet is closed.
  const [pullOf, setPullOf] = useState<string | null>(null);
  const [bringing, setBringing] = useState(false);
  // What each side has, once Get N commits asks whether to merge, and the newest commit then: another makes it old.
  const [apart, setApart] = useState<{ sha: string | undefined; has: Apart } | null>(null);
  const { sha } = session.pushed ?? {};
  // Review needs a pushed branch and the branch it started from to compare with.
  const reviewable = session.pushed !== null && session.from !== null;
  // Asked from the row's menu and by ⌘⌫ too, and Review would cover it.
  useEffect(() => {
    if (asked) setReviewing(false);
  }, [asked]);
  useEffect(() => {
    if (!reviewable) return setReviewing(false);
    // ⇧⌘R, as on a session: the window's own handler leaves it alone where no session shows.
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || sheetOpen() || windowKey(e, isMac()) !== "⇧r") return;
      e.preventDefault();
      setReviewing((was) => !was);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reviewable]);
  if (reviewing)
    return (
      <div className="kd-window-review">
        <Suspense fallback={null}>
          <ReadImage value={(blob) => bridge().cloud.image(id, blob)}>
            <CloudReview session={session} diff={cloudDiff} lines={cloudLines} onBack={() => setReviewing(false)} />
          </ReadImage>
        </Suspense>
      </div>
    );
  const view = (
    <Findable>
      <CloudView
        session={session}
        now={props.now}
        onReview={reviewable ? () => setReviewing(true) : null}
        onOpen={props.onOpen}
        onRemove={props.onRemove}
        onHome={(answer) => {
          setBringing(true);
          void props.onHome(answer).finally(() => setBringing(false));
        }}
        asks={asked?.asks ?? null}
        keys={props.keys}
        onNotNow={() => {
          setApart(null);
          props.onNotNow();
        }}
        onGet={(merge) => {
          setBringing(true);
          void bridge()
            .cloud.get(id, merge, null)
            .then(
              (has) => setApart(has && { sha, has }),
              (err: unknown) => onError(errorText(err)),
            )
            .finally(() => setBringing(false));
        }}
        apart={apart?.sha === sha ? (apart?.has ?? null) : null}
        bringing={bringing}
        onShowLocal={props.onShowLocal}
        readWork={cloudWork}
        onOpenPull={() =>
          void bridge()
            .cloud.pull(id)
            .catch((err: unknown) => onError(`Couldn't open the pull request: ${errorText(err)}`))
        }
        onNewPull={() => setPullOf(session.pushed?.sha ?? null)}
        onFind={() =>
          void bridge()
            .cloud.findFolder(id)
            .catch((err: unknown) => onError(errorText(err)))
        }
        onCheck={() =>
          void bridge()
            .cloud.check()
            .catch((err: unknown) => onError(errorText(err)))
        }
      />
    </Findable>
  );
  return (
    <>
      {view}
      {pullOf !== null && <OpenPullSheet session={session} sha={pullOf} onClose={() => setPullOf(null)} />}
    </>
  );
}
