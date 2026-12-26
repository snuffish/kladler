// A coordinator's Landing (plan CO14, board CO-landing): its sessions in the order to push them in, and why each stands
// there, and the button that pushes them, for each repository it works in. Main works the order out from git and keeps
// the one you set, and checks once more, as you press, that what stood here may be pushed.

import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { foldersOf, startedInOf } from "../../shared/folders.js";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import { type Landing, shownIn } from "../../shared/landing.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { useAnswerKey, useSingleKey } from "../answer-key.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { Badge } from "../surface/Badge.js";
import { RowWords } from "../surface/primitives.js";
import { Problem } from "../surface/States.js";
import { nameOf } from "../window/sessions.js";
import { Card } from "./Card.js";
import { type LandingLine, linesOf, pushWords, readyIn } from "./landing-words.js";
import { startedBy } from "./overview-words.js";
import { PerFolder } from "./PerFolder.js";
import "./rules.css";
import "./landing.css";

/** The order of each repository, now and after each change, or why none can be read; empty for neither yet. */
function useLandings(source: MoonVaneBridge["landing"], id: string) {
  const [landings, setLandings] = useState<Landing[]>([]);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => source.on(id, setLandings, (err) => setUnread(errorText(err))), [source, id]);
  return { landings, unread };
}

function failedWords({ session, toPush, toOpen }: LandingLine): string {
  const name = nameOf(session.info);
  if (toPush) return `Couldn't push ${name}.`;
  return toOpen ? `Couldn't open the pull request of ${name}.` : `${name} was pushed, but then something failed.`;
}

/** A session's row, which opens it. A click on its number picks it for the buttons instead, as focus does. */
function Row(props: {
  line: LandingLine;
  place: number;
  picked: boolean;
  /** `C` commits what this one has left. */
  keyed: boolean;
  /** It is being committed, or the order is being pushed. */
  busy: boolean;
  onPick: (id: string) => void;
  onOpen: (id: string) => void;
  onCommit: () => void;
}) {
  const { line, place, picked, keyed, busy, onPick, onOpen, onCommit } = props;
  const { id } = line.session.info;
  const click = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest(".kd-landing-place")) onPick(id);
    else onOpen(line.now.info.id);
  };
  return (
    <div className="kd-surf-row" data-clicks data-tone={picked ? "accent" : undefined}>
      <button
        type="button"
        className="kd-surf-row-main"
        data-landing={id}
        aria-current={picked || undefined}
        onFocus={() => onPick(id)}
        onClick={click}
      >
        <RowWords
          icon={
            <span className="kd-landing-place" title="Pick it to move">
              {place}
            </span>
          }
          title={nameOf(line.session.info)}
          subtitle={line.why}
        />
      </button>
      <span className="kd-surf-row-beside">
        {line.badges.map(({ tone, text }) => (
          <Badge key={text} tone={tone}>
            {text}
          </Badge>
        ))}
        {line.files > 0 && (
          <Button variant="secondary" {...(keyed ? { kbd: "C" } : {})} disabled={busy} onClick={onCommit}>
            Commit
          </Button>
        )}
      </span>
    </div>
  );
}

/** What the button does, the button and what it leaves alone; it stands around what moves a session, `children`. */
function Push(props: {
  landing: Landing;
  lines: readonly LandingLine[];
  /** `⌘↵` presses it. */
  keys: boolean;
  onPush: (landing: Landing, leaves: readonly string[]) => Promise<void>;
  children: ReactNode;
}) {
  const { landing, lines, keys, onPush, children } = props;
  const [problem, setProblem] = useState<string | null>(null);
  /** From your press until main is done with it. */
  const [pressed, setPressed] = useState(false);
  const now = readyIn(lines);
  const some = now !== null && now.leaves.length > 0 && now.ready > 0;
  const can =
    !pressed &&
    landing.to !== null &&
    landing.pushing === undefined &&
    lines.length === landing.rows.length &&
    now !== null &&
    now.ready > 0;
  const push = () => {
    if (!now) return;
    setProblem(null);
    setPressed(true);
    onPush(landing, now.leaves)
      .catch((err: unknown) => setProblem(errorText(err)))
      .finally(() => setPressed(false));
  };
  useAnswerKey(can && keys, isMac(), push);
  return (
    <>
      {problem && <Problem title="Nothing was pushed.">{problem}</Problem>}
      <p role="status" title={landing.to ?? undefined}>
        {pushWords(landing, lines, Date.now())}
      </p>
      <div className="kd-surf-hstack">
        <Button variant="primary" {...(keys ? { kbd: modKey(isMac(), "↵") } : {})} disabled={!can} onClick={push}>
          {some ? `Push the ${now.ready} ready` : "Push in this order"}
        </Button>
        {children}
      </div>
      <p className="kd-surf-meta">The button is the only thing here that sends anything, and it is yours to press.</p>
    </>
  );
}

function Order(props: {
  title: string;
  note?: string;
  landing: Landing;
  lines: readonly LandingLine[];
  /** `J`, `K`, `C` and `⌘↵` act here. */
  keys: boolean;
  onPush: (landing: Landing, leaves: readonly string[]) => Promise<void>;
  onCommit: (session: string, files: number) => Promise<void>;
  onMove: (session: string, by: 1 | -1) => Promise<void>;
  onOpen: (session: string) => void;
}) {
  const { title, note, landing, lines, keys, onPush, onCommit, onMove, onOpen } = props;
  const card = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  /** The session you moved last, until its row stands in its new place. */
  const moved = useRef<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const last = lines.length - 1;
  const at = lines.findIndex((l) => l.session.info.id === picked);
  const order = lines.map((l) => l.session.info.id).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `order` is what tells that the row has moved.
  useLayoutEffect(() => {
    const line = lines[at];
    if (moved.current === null || moved.current !== line?.session.info.id) return;
    moved.current = null;
    setSaid(`${nameOf(line.session.info)} is now ${at + 1} of ${lines.length}`);
    // A row that is put elsewhere loses the focus, and so does a button that turns off.
    if (document.activeElement === document.body)
      card.current?.querySelector<HTMLElement>(`[data-landing="${line.session.info.id}"]`)?.focus();
  }, [order]);
  /** With none picked, down takes the first and up the last. */
  const from = (by: 1 | -1) => (at >= 0 ? at : by === 1 ? 0 : last);
  const can = (by: 1 | -1) => landing.pushing === undefined && last > 0 && lines[from(by) + by] !== undefined;
  const move = (by: 1 | -1) => {
    const session = lines[from(by)]?.session.info;
    if (!session || !can(by)) return;
    setProblem(null);
    setPicked(session.id);
    moved.current = session.id;
    onMove(session.id, by).catch((err: unknown) => {
      moved.current = null;
      setProblem(`${nameOf(session)}: ${errorText(err)}`);
    });
  };
  const act = useRef(move);
  act.current = move;
  const down = useCallback(() => act.current(1), []);
  const up = useCallback(() => act.current(-1), []);
  useSingleKey(keys, "j", down);
  useSingleKey(keys, "k", up);
  const [committing, setCommitting] = useState<string | null>(null);
  const [uncommitted, setUncommitted] = useState<{ name: string; why: string } | null>(null);
  /** The one `C` commits: the picked one, else the first that has something to. */
  const next = lines[at]?.files ? lines[at] : lines.find((l) => l.files > 0);
  const busy = committing !== null || landing.pushing !== undefined;
  const commit = ({ session, files }: LandingLine) => {
    if (busy) return;
    const { id } = session.info;
    setUncommitted(null);
    setCommitting(id);
    onCommit(id, files)
      .catch((err: unknown) => setUncommitted({ name: nameOf(session.info), why: errorText(err) }))
      .finally(() => setCommitting(null));
  };
  useSingleKey(keys && next !== undefined && !busy, "c", () => next && commit(next));
  return (
    <>
      <div ref={card}>
        <Card title={title} {...(note === undefined ? {} : { note })}>
          {lines.map((line, i) => {
            const { id } = line.session.info;
            return (
              <Fragment key={id}>
                <Row
                  {...{ line, onOpen, busy }}
                  place={i + 1}
                  picked={id === picked}
                  keyed={keys && line === next}
                  onPick={setPicked}
                  onCommit={() => commit(line)}
                />
                {line.failed !== undefined && (
                  <Problem title={failedWords(line)}>
                    <div className="kd-landing-said">{line.failed}</div>
                  </Problem>
                )}
              </Fragment>
            );
          })}
        </Card>
      </div>
      {problem && <Problem title="Couldn't move a session.">{problem}</Problem>}
      {uncommitted && (
        <Problem title={`Couldn't commit ${uncommitted.name}.`}>
          <div className="kd-landing-said">{uncommitted.why}</div>
        </Problem>
      )}
      <Push {...{ landing, lines, keys, onPush }}>
        <Button variant="secondary" {...(keys ? { kbd: "J" } : {})} disabled={!can(1)} onClick={down}>
          Move down
        </Button>
        <Button variant="secondary" {...(keys ? { kbd: "K" } : {})} disabled={!can(-1)} onClick={up}>
          Move up
        </Button>
        <span className="kd-sr-only" role="status">
          {said}
        </span>
      </Push>
    </>
  );
}

/** What stands for one repository: its order, or why there is none. */
function Repository(props: {
  coordinator: SessionInfo;
  sessions: readonly SessionSnapshot[];
  source: MoonVaneBridge["landing"];
  landing: Landing | undefined;
  /** None could be read, which the page says. */
  unread: boolean;
  /** Its name, where there are others. */
  name: string | null;
  keys: boolean;
  onOpen: (session: string) => void;
}) {
  const { coordinator, sessions, source, landing, unread, name, keys, onOpen } = props;
  const lines = landing ? linesOf(landing, sessions) : [];
  const title = name === null ? "Order" : `Order for ${name}`;
  return (
    <>
      {landing?.problem !== undefined && <Problem title="Couldn't tell how they merge.">{landing.problem}</Problem>}
      {landing && lines.length > 0 ? (
        <Order
          {...{ title, landing, lines, keys, onOpen }}
          {...(name === null ? {} : { note: landing.yours ? "your order" : "from the merge forecast" })}
          onPush={(shown, leaves) => source.push(coordinator.id, shownIn(shown, leaves))}
          onCommit={(session, files) => source.commit(coordinator.id, session, files)}
          onMove={(session, by) => source.move(coordinator.id, session, by)}
        />
      ) : (
        !unread && <p role="status">Working out the order {name === null ? "" : `for ${name} `}from git.</p>
      )}
    </>
  );
}

function subtitleOf(landings: readonly Landing[], folders: readonly string[]): string {
  if (folders.length > 1) return "One order per repository, each pushed by itself";
  return landings[0]?.yours ? "The order to push in, your order" : "The order to push in, from the merge forecast";
}

export function LandingPage(props: {
  coordinator: SessionInfo;
  sessions: readonly SessionSnapshot[];
  source: MoonVaneBridge["landing"];
  /** Shows a session. */
  onOpen: (session: string) => void;
}) {
  const { coordinator, sessions, source, onOpen } = props;
  const { landings, unread } = useLandings(source, coordinator.id);
  const members = startedBy(sessions, coordinator.id);
  const folders = foldersOf(coordinator);
  // One where no session started has nothing to land, and main has no row for one that waits in the queue.
  const landing = folders.filter((folder) =>
    members.some((s) => s.info.state !== "queued" && startedInOf(s.info, coordinator) === folder),
  );
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a tab's page takes focus, so the keys scroll it.
    <div className="kd-coordinator-page" role="tabpanel" aria-label="Landing" tabIndex={0} data-view-focus>
      <div className="kd-surf">
        <header>
          <h2 className="kd-surf-title">Landing</h2>
          <p className="kd-surf-meta">{subtitleOf(landings, folders)}</p>
        </header>
        {unread !== null && <Problem title="Couldn't read the order.">{unread}</Problem>}
        {landing.length === 0 && <EmptyState scene="pulls" line="Nothing to land yet. No session has started." />}
        <PerFolder folders={landing}>
          {({ folder, name, keys }) => (
            <Repository
              {...{ coordinator, sessions, source, keys, onOpen }}
              landing={landings.find((l) => l.folder === folder)}
              unread={unread !== null}
              name={folders.length === 1 ? null : name}
            />
          )}
        </PerFolder>
      </div>
    </div>
  );
}
