// The sessions' views in the window's main area, each in a box of its own that never moves to another place in the
// page: moved, it would lose its scroll and its focus, and a frame in it would load again.

import { type CSSProperties, type ReactNode, type RefObject, useEffect, useState } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import type { ReviewPull, SessionInfo } from "../../main/sessions/sessions.js";
import { ErrorBoundary } from "../ErrorBoundary.js";
import type { Land } from "../window/route.js";
import type { WorkspaceEntry } from "../window/Window.js";
import type { SessionSnapshot, SessionViews } from "./session-views.js";
import type { SessionActs, WindowSession } from "./WindowSession.js";

/** The sessions of the list that were shown, in the order they were first shown; one that leaves the list is gone. */
function useOpened(drawn: readonly string[], sessions: readonly SessionSnapshot[]): readonly SessionInfo[] {
  const [opened, setOpened] = useState<readonly string[]>([]);
  const infos = new Map(sessions.map(({ info }) => [info.id, info]));
  const now = [...new Set([...opened, ...drawn])].flatMap((id) => infos.get(id) ?? []);
  if (now.length !== opened.length || now.some(({ id }, i) => id !== opened[i])) setOpened(now.map(({ id }) => id));
  return now;
}

/**
 * The view a session is drawn with, loaded once one is `wanted`, so home paints without it. Not with `lazy`, since
 * React then holds the first session back until its empty place has stood for 300 ms.
 */
function useWindowSession(wanted: boolean): typeof WindowSession | null {
  const [view, setView] = useState<typeof WindowSession | null>(null);
  useEffect(() => {
    if (wanted) void import("./WindowSession.js").then((m) => setView(() => m.WindowSession));
  }, [wanted]);
  return view;
}

/**
 * Every session's view, from the first time it is shown until the session leaves the list, hidden behind the shown one:
 * switching keeps its scroll, its surfaces and a half-written message. In a workspace laid out in panes (WS3) every
 * pane's session is drawn in its pane's place, and all but the shown one are quiet: they take no keys.
 */
export function SessionBoxes(props: {
  views: SessionViews;
  sessions: readonly SessionSnapshot[];
  plans: ReadonlyMap<string, PlanView>;
  shown: string | null;
  /** Another view stands over the shown session, such as its Review tab, so none of these takes the window's keys. */
  covered: boolean;
  /** The shown session's workspace, laid out in panes; null when it shows alone. */
  stage: WorkspaceEntry | null;
  acts: RefObject<SessionActs>;
  /** What the shown one does once it has drawn. */
  land: Land | null;
  /** A review session's view, which is the review of its pull request (RS2). */
  review: (info: SessionInfo, pull: ReviewPull) => ReactNode;
}) {
  const { views, sessions, plans, shown, covered, stage, acts, land, review } = props;
  const places = new Map(stage?.panes.map((p) => [p.active.id, p]));
  const opened = useOpened(shown === null || covered ? [] : [...places.keys(), shown], sessions);
  const View = useWindowSession(opened.some((info) => !info.pull));
  return (
    <div className="kd-window-stage" data-split={stage !== null || undefined}>
      {opened.map((info) => {
        const { id } = info;
        const at = places.get(id);
        const front = id === shown;
        return (
          <div
            key={id}
            className="kd-window-stage"
            data-session={id}
            hidden={!front && !at}
            data-quiet={(!front && at !== undefined) || undefined}
            style={at && ({ "--pane-x": at.x, "--pane-y": at.y, "--pane-w": at.w, "--pane-h": at.h } as CSSProperties)}
          >
            <ErrorBoundary view={info.pull ? `Review of !${info.pull.id}` : "This session"}>
              {info.pull
                ? review(info, info.pull)
                : View && (
                    <View
                      views={views}
                      info={info}
                      plan={plans.get(id) ?? null}
                      visible={front && !covered}
                      acts={acts}
                      land={front && !covered ? land : null}
                    />
                  )}
            </ErrorBoundary>
          </div>
        );
      })}
    </div>
  );
}
