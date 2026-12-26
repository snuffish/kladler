// The strip over a coordinator's view (plan CO3), in the plan strip's place: the folders it works in, one per repository
// (plan CO15), each with its branch, its remote and how many worktrees its sessions have there, and the view's tabs.

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorksIn as Place } from "../../main/sessions/session-folder.js";
import { Button } from "../../ui/components/Button.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { useSingleKey } from "../answer-key.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { typing } from "../keys.js";
import { TabList } from "../surface/TabList.js";
import { stepTabs } from "../tabs.js";
import { counted, shortPath } from "../window/sessions.js";
import { calledIn } from "./folder-names.js";
import { COORDINATOR_TABS, type CoordinatorTab } from "./place.js";
import "./works-in.css";

/** How often the folders are read again while the window is in front: a branch is switched in a terminal too. */
const READ_MS = 10_000;

/** What git says of each folder of coordinator `id`, read as they are shown, as the window comes to the front and every READ_MS while it is. */
function usePlaces(id: string, folders: readonly string[]): Place[] {
  const [read, setRead] = useState<Place[]>([]);
  const all = folders.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `all` says when a folder was added, which is to be read.
  useEffect(() => {
    let current = true;
    const look = () =>
      bridge()
        .worksIn(id)
        .catch((err: unknown) =>
          folders.map((folder) => ({ ...{ folder, branch: null, remote: null }, error: errorText(err) })),
        )
        .then((places) => {
          if (current) setRead(places);
        });
    void look();
    const timer = setInterval(() => document.hasFocus() && void look(), READ_MS);
    window.addEventListener("focus", look);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [id, all]);
  return read;
}

/** One folder: with others beside it its path is only its tooltip, so that each has room. */
function Folder(props: {
  name: string;
  path: string | null;
  place: Place | undefined;
  worktrees: number;
  title: string;
}) {
  const { name, path, place, worktrees, title } = props;
  const failed = place?.error;
  const where = [
    path,
    place?.branch,
    place?.remote,
    failed !== undefined && "couldn't read its branch",
    counted(worktrees, "worktree"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="kd-works-in-folder" title={failed ?? (path === null ? title : where)}>
      <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
      </svg>
      <strong>{name}</strong>
      <span className="kd-works-in-where">{where}</span>
    </div>
  );
}

export function WorksIn(props: {
  /** The coordinator's session. */
  id: string;
  /** Its folders, each with how many sessions it started there, in a worktree of its own each. */
  folders: readonly { folder: string; worktrees: number }[];
  /** While the session starts, the strip lies under the starting state's scrim. */
  starting: boolean;
  tab: CoordinatorTab;
  onTab: (tab: CoordinatorTab) => void;
}) {
  const { id, folders, starting, tab, onTab } = props;
  const paths = folders.map(({ folder }) => folder);
  const places = usePlaces(id, paths);
  const [refused, setRefused] = useState<string | null>(null);
  const asking = useRef(false);
  const strip = useRef<HTMLElement>(null);
  const add = useCallback(() => {
    // The system's folder picker is open already.
    if (asking.current) return;
    asking.current = true;
    setRefused(null);
    bridge()
      .addFolder(id)
      .catch((err: unknown) => setRefused(errorText(err)))
      .finally(() => {
        asking.current = false;
      });
  }, [id]);
  useSingleKey(!starting, "⇧a", add);
  useEffect(() => {
    if (starting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e.target) || sheetOpen() || strip.current?.closest("[hidden]")) return;
      const inTabs =
        e.target instanceof Element && e.target.getAttribute("role") === "tab" && strip.current?.contains(e.target);
      stepTabs(e, COORDINATOR_TABS, tab, (next) => {
        onTab(next);
        if (inTabs) {
          const at = COORDINATOR_TABS.indexOf(next);
          strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[at]?.focus();
        }
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [starting, tab, onTab]);
  return (
    <>
      <section ref={strip} aria-label="Works in" className="kd-plan-strip kd-works-in" inert={starting}>
        <span className="kd-works-in-caps">Works in</span>
        <div className="kd-works-in-folders">
          {folders.map(({ folder, worktrees }) => (
            <Folder
              key={folder}
              name={calledIn(folder, paths)}
              path={folders.length === 1 ? shortPath(folder) : null}
              place={places.find((place) => place.folder === folder)}
              worktrees={worktrees}
              title={shortPath(folder)}
            />
          ))}
        </div>
        <Button variant="quiet" kbd="⇧A" onClick={add}>
          Add a folder
        </Button>
        <TabList label="Coordinator" items={COORDINATOR_TABS} shown={tab} onShow={onTab} variant="underline" kbd="⇥" />
      </section>
      {refused !== null && (
        <p className="kd-works-in-refused" role="alert">
          {refused}
        </p>
      )}
    </>
  );
}
