// An empty session (CT10, board CT-state-empty): a sky over the message box, and under it what to start with, what to go
// on with and the ground. ChatColumn puts its log and message box between the two parts, so the box keeps its focus and
// draft when the first message turns the sky into a chat.

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { LastSession, SessionFolder } from "../../main/sessions/session-folder.js";
import { plainText } from "../../shared/plain-text.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { CRESCENT_PATH, PIVOT, VANE_PATH } from "../../ui/spark-geometry.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { folderName, shortPath } from "../window/sessions.js";
import { useMoon } from "./moon.js";
import "./empty.css";

/** What the window gives an empty session. */
export interface EmptyActions {
  /** The session's folder. */
  cwd: string;
  read: () => Promise<SessionFolder>;
  /** Opens Review where the uncommitted files show. */
  onReview: () => void;
  /** Goes on with a past session, as History's Reopen does, and shows it; rejects with why it couldn't. */
  onContinue: (sessionId: string) => Promise<void>;
}

/**
 * The session's folder, read once `ready`, and again when the view is shown again or the window gets the focus back:
 * the user may have committed or gone on with a session meanwhile. What was read stays until the new read is in, but
 * never for another folder, which has a `read` of its own.
 */
export function useSessionFolder(read: EmptyActions["read"], ready: boolean, visible: boolean) {
  const [result, setResult] = useState<{
    read: EmptyActions["read"];
    state: SessionFolder | null;
    error: string | null;
  }>({ read, state: null, error: null });
  const newest = useRef(0);
  const refresh = useCallback(() => {
    newest.current += 1;
    const mine = newest.current;
    read().then(
      (folder) => {
        if (mine !== newest.current) return;
        setResult({ read, state: folder, error: null });
      },
      (err: unknown) =>
        mine === newest.current &&
        setResult((was) => ({ read, state: was.read === read ? was.state : null, error: errorText(err) })),
    );
  }, [read]);
  useEffect(() => {
    if (!ready) return;
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [ready, refresh]);
  const wasVisible = useRef(visible);
  useEffect(() => {
    const back = visible && !wasVisible.current;
    wasVisible.current = visible;
    if (back && ready) refresh();
  }, [visible, ready, refresh]);
  return result.read === read ? result : { state: null, error: null };
}

type Star = readonly [x: number, y: number, r: number];

/** The six newest sessions, joined up, the newest last; places in the sky's 700 × 480 drawing. */
const JOINED: readonly Star[] = [
  [48, 104, 3],
  [104, 52, 3.5],
  [164, 92, 3],
  [224, 44, 4],
  [290, 112, 3.5],
  [352, 72, 5],
];
/** The sessions before those, clear of the line and the newest one's name. */
const LOOSE: readonly Star[] = [
  [72, 132, 2],
  [130, 20, 2],
  [196, 134, 2],
  [24, 36, 2],
  [262, 24, 2],
  [142, 148, 2],
  [330, 130, 2],
  [186, 18, 2],
  [22, 140, 2],
  [248, 142, 2],
  [392, 112, 2],
  [76, 14, 2],
];
/** The sky's own specks, there without any session. */
const DUST: readonly Star[] = [
  [356, 8, 1.5],
  [293, 156, 1],
  [406, 166, 1],
  [681, 345, 1.5],
  [693, 384, 1],
  [6, 424, 1],
  [18, 464, 1.5],
];

const stars = (list: readonly Star[], className: string) =>
  list.map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} className={className} cx={cx} cy={cy} r={r} />);

function Sky({ earlier, draft, loaded }: { earlier: number; draft: string; loaded: boolean }) {
  const sky = useMoon(draft, loaded);
  const joined = JOINED.slice(-Math.min(earlier, JOINED.length) || JOINED.length);
  const newest = joined.at(-1);
  return (
    <svg ref={sky} className="kd-sky-picture" viewBox="0 0 700 480" aria-hidden="true" focusable="false">
      {stars(DUST, "kd-sky-dust")}
      {loaded && (
        <g className="kd-sky-moon">
          <g className="kd-sky-face">
            <circle className="kd-sky-disc" cx={548} cy={138} r={125} />
            {Array.from({ length: 24 }, (_, i) => i * 15).map((turn) => (
              <path
                key={turn}
                className="kd-sky-tick"
                d={turn % 90 === 0 ? "M548 13V1" : "M548 13V8"}
                transform={`rotate(${turn} 548 138)`}
              />
            ))}
          </g>
          <g transform="translate(422.5 13) scale(2.5)">
            <path className="kd-spark-star" d={CRESCENT_PATH} />
            <path className="kd-spark-moon kd-sky-vane" d={VANE_PATH} />
            <circle className="kd-spark-star" {...PIVOT} />
          </g>
        </g>
      )}
      {earlier > 0 && newest && (
        <g>
          <path className="kd-sky-line" d={`M${joined.map(([x, y]) => `${x} ${y}`).join("L")}`} />
          {stars(joined.slice(0, -1), "kd-sky-star")}
          {stars(LOOSE.slice(0, Math.max(0, earlier - JOINED.length)), "kd-sky-star")}
          <circle className="kd-sky-newest" cx={newest[0]} cy={newest[1]} r={newest[2]} />
          <circle className="kd-sky-ring" cx={newest[0]} cy={newest[1]} r={11.5} />
        </g>
      )}
    </svg>
  );
}

/**
 * Over the message box: the Crescent Vane as the moon, a star for each earlier session, and the question. Home has no
 * `cwd` until a folder is picked.
 */
export function EmptySky(props: {
  cwd: string | null;
  folder: SessionFolder | null;
  draft: string;
  loaded: boolean;
  /** What the session is started for, in place of "What's next". */
  start?: string | undefined;
  /** Where the work will run when that isn't the folder, in place of its path and branch. */
  place?: string | undefined;
  /** On home, with New worktree picked: the session gets a worktree of `cwd`. */
  inWorktree?: boolean;
}) {
  const { cwd, folder, start, inWorktree = false } = props;
  return (
    <div className="kd-sky">
      <Sky earlier={folder?.earlier ?? 0} draft={props.draft} loaded={props.loaded} />
      {folder?.last && (
        <div className="kd-sky-name" aria-hidden="true">
          <p>
            <strong>{folder.last.title}</strong> <span>{ageOf(Math.max(0, Date.now() - folder.last.at))}</span>
          </p>
        </div>
      )}
      <h2 className="kd-sky-question">
        {cwd === null ? (
          start ? (
            `${start}?`
          ) : (
            "What should Claude work on?"
          )
        ) : (
          <>
            {start ?? "What’s next"} in <span>{folderName(cwd)}?</span>
          </>
        )}
      </h2>
      <p className="kd-sky-path">
        {props.place ?? (
          <>
            {cwd === null
              ? start
                ? "Choose a folder to start it in."
                : "Choose a folder and describe a task."
              : `${inWorktree ? "new worktree of " : ""}${shortPath(cwd)}`}
            {folder?.branch && `${inWorktree ? " · from" : " on"} ${folder.branch}`}
          </>
        )}
      </p>
    </div>
  );
}

/** What each starter is called, what it puts in the message box, and its drawing. */
const STARTERS: readonly { label: string; text: string; drawing: ReactNode }[] = [
  {
    label: "Explore layout options",
    text: "Compare two layout directions for ",
    drawing: <path d="M5 2.5H32V34H5ZM5 11.5H32M13.5 11.5V34M39.5 2.5H67.5V34H39.5ZM39.5 19.5H67.5M53 19.5V34" />,
  },
  {
    label: "Map this folder",
    text: "Explain how this directory is structured",
    drawing: (
      <path d="M10.5 1V32H24.5M10.5 8.5H24.5M10.5 19.5H24.5M24.5 4H44.5V13H24.5ZM24.5 15.5H36V23.5H24.5ZM24.5 28H36V36H24.5ZM36 19.5H40V30.5H49.5M49.5 26H64.5V34.5H49.5Z" />
    ),
  },
  {
    label: "Help me debug",
    text: "Help me trace why ",
    drawing: (
      <>
        <path d="M3.5 18H17.5L23.5 5L31.5 30.5L37.5 18H45M56 18H68.5" />
        <path className="kd-starter-break" d="M45.5 13L56 23.5M56 13L45.5 23.5" />
      </>
    ),
  },
];

/** The last session's mark and words: its result, unless its last turn didn't finish. */
function lastWords({ result, end }: LastSession): { mark: ReactNode; words: string } {
  if (end === "error") return { mark: <span className="kd-tool-x">✗</span>, words: "Ended with an error." };
  if (end === "stopped") return { mark: <StatusRing state="idle" size={16} />, words: "You stopped it." };
  return { mark: <StatusRing state={end ?? "idle"} size={16} />, words: result ? plainText(result) : "" };
}

function EmptyRow({ mark, title, children }: { mark: ReactNode; title: string; children: ReactNode }) {
  return (
    <li>
      <span className="kd-empty-row-mark" aria-hidden="true">
        {mark}
      </span>
      <strong>{title}</strong>
      {children}
    </li>
  );
}

function LastRow({ last, opening, onContinue }: { last: LastSession; opening: boolean; onContinue: () => void }) {
  const { mark, words } = lastWords(last);
  const age = ageOf(Math.max(0, Date.now() - last.at));
  return (
    <EmptyRow mark={mark} title={last.title}>
      <span className="kd-empty-row-detail">
        {words && <span className="kd-empty-row-words">{words}</span>}
        <span>{age === "now" ? "just now" : `${age} ago`}</span>
      </span>
      <Button variant="secondary" aria-label={`Continue ${last.title}`} disabled={opening} onClick={onContinue}>
        Continue
      </Button>
    </EmptyRow>
  );
}

function filesText({ uncommitted, files }: SessionFolder): string {
  const names = files.map(folderName).join(", ");
  return uncommitted > files.length ? `${names} and ${uncommitted - files.length} more` : names;
}

/** Why the folder, its changes or its sessions couldn't be read. */
export function FolderErrors({ folder, error }: { folder: SessionFolder | null; error: string | null }) {
  return [
    ["", error],
    ["'s changes", folder?.gitError],
    ["'s sessions", folder?.sessionsError],
  ].map(
    ([part, why]) =>
      why && (
        <p key={part} className="kd-empty-error" role="alert">
          Couldn't read this folder{part}: {why}
        </p>
      ),
  );
}

/** The ground at the foot of the sky. */
export const Ground = () => (
  <svg className="kd-ground" viewBox="0 0 700 134" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <path className="kd-ground-far" d="M0 22Q87.5-22 175 22T350 22T525 22T700 22V134H0Z" />
    <path className="kd-ground-near" d="M0 66Q87.5 98 175 66T350 66T525 66T700 66V134H0Z" />
    <path className="kd-ground-front" d="M0 108Q87.5 90 175 108T350 108T525 108T700 108V134H0Z" />
  </svg>
);

/** Under the message box: the starters, what the folder has to go on with, and the ground. */
export function EmptyMore(props: {
  folder: SessionFolder | null;
  error: string | null;
  onStarter: (text: string) => void;
  onReview: () => void;
  onContinue: EmptyActions["onContinue"];
}) {
  const { folder, error } = props;
  // Kept here, not in the row: a session that is starting counts as open, so the next read takes its row away.
  const [opening, setOpening] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const goOn = ({ sessionId, title }: LastSession) => {
    setOpening(true);
    setRefused(null);
    props
      .onContinue(sessionId)
      .catch((err: unknown) => setRefused(`Couldn't continue ${title}: ${errorText(err)}`))
      .finally(() => setOpening(false));
  };
  return (
    <>
      <div className="kd-empty-more">
        <div className="kd-starters">
          {STARTERS.map(({ label, text, drawing }) => (
            <button key={label} type="button" className="kd-starter" onClick={() => props.onStarter(text)}>
              <svg width={72} height={38} viewBox="0 0 72 38" aria-hidden="true" focusable="false">
                {drawing}
              </svg>
              <strong>{label}</strong>
              <span>{text.replace(/ $/, "\u00a0…")}</span>
            </button>
          ))}
        </div>
        <FolderErrors folder={folder} error={error} />
        {refused && (
          <p className="kd-empty-error" role="alert">
            {refused}
          </p>
        )}
        {folder && (folder.last || folder.uncommitted > 0) && (
          <ul className="kd-empty-rows" aria-label="In this folder">
            {folder.last && (
              <LastRow last={folder.last} opening={opening} onContinue={() => folder.last && goOn(folder.last)} />
            )}
            {folder.uncommitted > 0 && (
              <EmptyRow
                mark="±"
                title={`${folder.uncommitted} ${folder.uncommitted === 1 ? "file" : "files"} not committed`}
              >
                <span className="kd-empty-row-detail">
                  <span className="kd-empty-row-words">{filesText(folder)}</span>
                </span>
                <Button variant="secondary" aria-label="Review the files not committed" onClick={props.onReview}>
                  Review
                </Button>
              </EmptyRow>
            )}
          </ul>
        )}
      </div>
      <Ground />
    </>
  );
}
