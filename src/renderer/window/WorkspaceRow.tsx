import { type FocusEvent, type KeyboardEvent, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import {
  ClashLines,
  PathLine,
  PinIcon,
  PullIcon,
  RailWord,
  SessionRow,
  SinceLine,
  StatusLine,
} from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import type { SessionDrag } from "./drag.js";
import type { Words as RailWords } from "./rail-words.js";
import { type RowActions, RowMenu } from "./row-menu.js";
import { isLed } from "./sessions.js";
import type { SessionEntry, WorkspaceEntry } from "./Window.js";

/** The order a row's ring picks from: what needs you first, as the status bar says it. */
const URGENCY: readonly RingState[] = ["waiting", "done", "working", "idle"];

/** The session that says most about a row: the first that waits, else that is done, else that works. */
export function leadOf(sessions: readonly SessionEntry[]): SessionEntry | undefined {
  return URGENCY.map((ring) => sessions.find((s) => s.ring === ring)).find(Boolean);
}

/** A row with several sessions in one line: "1 waits · 2 working", or Idle when none waits, is done or works. */
export function summaryOf(sessions: readonly SessionEntry[]): string {
  const count = (ring: RingState) => sessions.filter((s) => s.ring === ring).length;
  const parts = [
    count("waiting") && `${count("waiting")} waits`,
    count("done") && `${count("done")} done`,
    count("working") && `${count("working")} working`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "Idle";
}

interface WorkspaceRowProps {
  row: WorkspaceEntry;
  selected: string | null;
  /** On the rail, the word under each session's ring; null beside a full sidebar's names. */
  words: RailWords | null;
  kbd?: string;
  /** Settings › Vim's Vim keys: with them on, l and h step in and out as → and ← always do. */
  vimKeys: boolean;
  /** macOS: the menu's keys are ⌘'s, Ctrl's elsewhere. */
  mac: boolean;
  /** What the right-click menu of a session's row does. */
  actions: RowActions;
  onSelect: (id: string) => void;
  /** A session being dragged (WS4): a plain row and each slide-out member is one to drag, and the row takes one. */
  drag: SessionDrag;
  /** v, s or t on the row: its session (null on the row of a group or split, whose members pick one) goes beside, below or as a tab. */
  onPlace: (session: string | null, key: "v" | "s" | "t") => void;
}

const bare = (e: KeyboardEvent) => !(e.metaKey || e.ctrlKey || e.altKey);

/** v, s or t with no modifier, as the board's list takes them. */
function placeKeyOf(e: KeyboardEvent): "v" | "s" | "t" | null {
  return bare(e) && !e.shiftKey && (e.key === "v" || e.key === "s" || e.key === "t") ? e.key : null;
}

/** d with no modifier, on a row that counts what changed since you looked. */
const diffKey = (s: SessionEntry, e: KeyboardEvent) => s.since !== undefined && bare(e) && !e.shiftKey && e.key === "d";

interface UnderProps {
  session: SessionEntry;
  shown: boolean;
  vimKeys: boolean;
  actions: RowActions;
}

/**
 * What stands under a row of its own: a line to pick for each session its work would conflict with (board 1A), and
 * Diff since I looked on the shown row (board 3C). The rail has no room under a row, so the row holds the lines as
 * words too, and the styles show one of the two.
 */
function Under({ session, shown, vimKeys, actions }: UnderProps) {
  const diff = shown && session.since !== undefined;
  if (!session.clashes && !diff) return null;
  return (
    <div className="kd-workspace-under">
      <ClashLines clashes={session.clashes} onPick={(clash) => actions.reviewFile(session.id, clash.path)} />
      {diff && (
        <Button variant="secondary" {...(vimKeys ? { kbd: "D" } : {})} onClick={() => actions.diffSince(session.id)}>
          Diff since I looked
        </Button>
      )}
    </div>
  );
}

type KeyContext = Pick<WorkspaceRowProps, "vimKeys" | "actions" | "onPlace">;

/**
 * Whether the key was v, s or t, which places the row's session. Ahead of the window's listeners, so a view's own s
 * (Needs you's Skip) doesn't take it too. Single letters, so they act only with Settings › Vim's Vim keys on, as j and
 * k do.
 */
function places(session: string | null, e: KeyboardEvent, { vimKeys, onPlace }: KeyContext): boolean {
  const key = vimKeys ? placeKeyOf(e) : null;
  if (!key) return false;
  e.preventDefault();
  e.stopPropagation();
  onPlace(session, key);
  return true;
}

/** Whether the key was d, which opens what changed. A single letter, so it acts only with Vim keys on, as v, s and t do. */
function diffs(s: SessionEntry, e: KeyboardEvent, { vimKeys, actions }: KeyContext): boolean {
  if (!vimKeys || !diffKey(s, e)) return false;
  e.preventDefault();
  e.stopPropagation();
  actions.diffSince(s.id);
  return true;
}

interface PlainRowProps extends Omit<WorkspaceRowProps, "row" | "kbd"> {
  session: SessionEntry;
  kbd: string | undefined;
  /** It stands under its coordinator's row, or the cloud session's it goes on from. */
  listed?: boolean;
  /** What its row calls it in place of its name. */
  called?: string | undefined;
  /** Whether its workspace is pinned. */
  pinned: boolean;
  /** What makes the row take a dropped session; absent under a cloud session, where it isn't dragged either. */
  takes?: ReturnType<SessionDrag["target"]> & { "data-drop": boolean | undefined };
}

/** A session in a row of its own: alone in its workspace, or one of a coordinator's, which are always listed. */
function PlainRow({ session, kbd, listed, called, pinned, takes, ...p }: PlainRowProps) {
  const { selected, words, vimKeys, mac, actions, onSelect, drag, onPlace } = p;
  const current = session.id === selected || session.earlierPhases?.some((e) => e.id === selected) === true;
  return (
    <RowMenu
      className={listed ? "kd-workspace kd-workspace-listed" : "kd-workspace"}
      session={session}
      mac={mac}
      vimKeys={vimKeys}
      pinned={pinned}
      actions={actions}
      onPlace={onPlace}
      {...takes}
      {...(called === undefined && drag.source(session.id))}
    >
      <SessionRow
        name={called ?? session.name}
        word={words?.get(session.id)?.word}
        state={session.ring}
        status={session.status}
        age={session.age}
        path={session.path}
        folder={session.folder}
        checked={session.checked}
        since={session.since}
        clashes={session.clashes}
        branch={session.branch}
        workLeft={session.workLeft}
        plan={session.earlierPhases !== undefined}
        pull={session.pull === true}
        own={session.own === true}
        // The pin is the workspace's, so its first row says it for all of them.
        pinned={pinned && (!listed || called !== undefined)}
        selected={current}
        {...(kbd ? { kbd } : {})}
        onSelect={() => onSelect(session.id)}
        onKeyDown={(e) => diffs(session, e, p) || places(session.id, e, p)}
      />
      <Under session={session} shown={session.id === selected} vimKeys={vimKeys} actions={actions} />
    </RowMenu>
  );
}

/** A cloud session's row (board CL-rows): no pane takes it and it takes no session, so it is neither dragged nor dropped on. */
function CloudRow(
  p: Pick<WorkspaceRowProps, "selected" | "words" | "vimKeys" | "mac" | "actions" | "onSelect"> & {
    session: SessionEntry;
    kbd: string | undefined;
  },
) {
  const { session, kbd } = p;
  return (
    <RowMenu
      className="kd-workspace kd-workspace-cloud"
      session={session}
      mac={p.mac}
      vimKeys={p.vimKeys}
      actions={p.actions}
      onPlace={() => undefined}
    >
      <SessionRow
        name={session.name}
        word={p.words?.get(session.id)?.word}
        state={session.ring}
        status={session.status}
        age={session.age}
        pushed={session.pushed}
        home={session.home}
        path={session.path}
        selected={session.id === p.selected}
        {...(kbd ? { kbd } : {})}
        onSelect={() => p.onSelect(session.id)}
      />
    </RowMenu>
  );
}

/** A row's two-line words beside its ring or map: the focused session's name, the row's tag, a summary and a path. */
function Words({ row, tag }: { row: WorkspaceEntry; tag: string }) {
  const more = row.sessions.length - 1;
  return (
    <span className="kd-workspace-words">
      <span className="kd-session-name">
        {row.pinned !== undefined && <PinIcon />}
        {row.focus.pull && <PullIcon />}
        {row.focus.name} +{more} <span className="kd-workspace-tag">{tag}</span>
      </span>
      <span className="kd-session-status">{summaryOf(row.sessions)}</span>
      <PathLine
        path={row.focus.path}
        folder={row.focus.folder}
        workLeft={row.focus.workLeft}
        branch={row.focus.branch}
      />
    </span>
  );
}

/** The split's pane map: a small box per pane with its shown session's ring, the focused pane outlined. */
function PaneMap({ row, onSelect }: { row: WorkspaceEntry; onSelect: (id: string) => void }) {
  const pct = (n: number) => `${(n * 100).toFixed(3)}%`;
  return (
    <span className="kd-workspace-map">
      {row.panes.map((p) => (
        <button
          key={p.id}
          type="button"
          tabIndex={-1}
          className="kd-workspace-cell"
          aria-label={`Show ${p.active.name}`}
          data-focus={p.tabs.some((t) => t.id === row.focus.id) || undefined}
          style={{ left: pct(p.x), top: pct(p.y), width: pct(p.w), height: pct(p.h) }}
          onClick={() => onSelect(p.active.id)}
        >
          <StatusRing state={leadOf(p.tabs)?.ring ?? "idle"} size={12} />
        </button>
      ))}
    </span>
  );
}

/**
 * One row of WORKSPACES (board *Workspace · A*): a session alone as a session row; a group (one pane, several tabs)
 * with stacked rings; a split with its pane map. A row with several sessions slides its members out to the right
 * while the pointer or keyboard focus is on it; l or → steps into them, h, ← or Esc back. A coordinator's row lists
 * them under it instead, always (board CO-working).
 */
export function WorkspaceRow({
  row,
  selected,
  words,
  kbd,
  vimKeys,
  mac,
  actions,
  onSelect,
  drag,
  onPlace,
}: WorkspaceRowProps) {
  const [within, setWithin] = useState(false);
  const self = useRef<HTMLDivElement>(null);
  const current = row.sessions.some((s) => s.id === selected || s.earlierPhases?.some((e) => e.id === selected));
  const pinned = row.pinned !== undefined;
  const only = row.sessions.length === 1 ? row.sessions[0] : undefined;
  // A session dropped on the row joins it, as a tab of its focused pane.
  const takes = {
    "data-drop": drag.over === `row:${row.id}` || undefined,
    ...drag.target(
      () => `row:${row.id}`,
      () => ({ row: row.id }),
    ),
  };
  const plain = { selected, words, vimKeys, mac, actions, onSelect, drag, onPlace, pinned };
  if (only?.cloud) return <CloudRow session={only} {...{ selected, words, vimKeys, mac, actions, onSelect, kbd }} />;
  if (only && row.under) return <PlainRow session={only} {...plain} kbd={kbd} listed called={row.under.name} />;
  if (only) return <PlainRow session={only} {...plain} kbd={kbd} takes={takes} />;
  if (isLed(row)) {
    return (
      <section className="kd-workspace-led" aria-label={`${row.focus.name} and its sessions`} {...takes}>
        {row.sessions.map((s, i) => (
          <PlainRow key={s.id} session={s} {...plain} kbd={i === 0 ? kbd : undefined} listed={i > 0} />
        ))}
      </section>
    );
  }
  const split = row.panes.length > 1;
  // l steps into the members, which CSS shows while focus is in the row, at the session the row focuses.
  const into = (e: KeyboardEvent) => {
    if (places(null, e, plain) || (e.key !== "ArrowRight" && !(vimKeys && e.key === "l")) || !bare(e)) return;
    e.preventDefault();
    const members = self.current?.querySelectorAll<HTMLElement>(".kd-workspace-member");
    members?.[Math.max(0, row.sessions.indexOf(row.focus))]?.focus();
  };
  // Whether focus is still in the row once it leaves one of its buttons, for aria-expanded.
  const left = (e: FocusEvent) =>
    setWithin(e.relatedTarget instanceof Node && self.current?.contains(e.relatedTarget) === true);
  const back = (s: SessionEntry, e: KeyboardEvent) => {
    if (diffs(s, e, plain) || places(s.id, e, plain)) return;
    const out = e.key === "ArrowLeft" || e.key === "Escape" || (vimKeys && e.key === "h");
    if (!out || !bare(e)) return;
    e.preventDefault();
    self.current?.querySelector<HTMLElement>(".kd-workspace-main")?.focus();
  };
  return (
    <div ref={self} className="kd-workspace" {...takes}>
      <RowMenu
        className="kd-workspace-row"
        aria-current={current || undefined}
        session={row.focus}
        mac={mac}
        vimKeys={vimKeys}
        pinned={pinned}
        actions={actions}
        onPlace={onPlace}
      >
        {split ? (
          <PaneMap row={row} onSelect={onSelect} />
        ) : (
          <span className="kd-workspace-stack" aria-hidden="true">
            <StatusRing state="idle" size={14} />
            <StatusRing state={leadOf(row.sessions)?.ring ?? "idle"} size={14} />
          </span>
        )}
        <RailWord word={words?.get(row.focus.id)?.word} />
        <button
          type="button"
          className="kd-workspace-main"
          aria-expanded={within}
          onClick={() => onSelect(row.focus.id)}
          onKeyDown={into}
          onFocus={() => setWithin(true)}
          onBlur={left}
        >
          <Words row={row} tag={split ? `${row.panes.length} panes` : `group · ${row.sessions.length}`} />
          <span className="kd-workspace-end">
            {kbd && <Kbd keys={kbd} />}
            {!split && (
              <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-workspace-chevron">
                <path d="M6 4l4 4-4 4" />
              </svg>
            )}
          </span>
        </button>
      </RowMenu>
      <div className="kd-workspace-fly" data-nav-list=".kd-workspace-member">
        <div className="kd-workspace-fly-head">
          <span className="kd-sidebar-caps">{`${row.focus.name} · ${row.sessions.length}`}</span>
          <Kbd keys={vimKeys ? "l" : "→"} />
        </div>
        {row.sessions.map((s) => (
          <RowMenu
            key={s.id}
            session={s}
            mac={mac}
            vimKeys={vimKeys}
            pinned={pinned}
            actions={actions}
            onPlace={onPlace}
            // The member itself is the area, so the slide-out's list holds only its members.
            render={<button type="button" />}
            className="kd-workspace-member"
            aria-current={s.id === selected || undefined}
            onClick={() => onSelect(s.id)}
            onKeyDown={(e) => back(s, e)}
            onFocus={() => setWithin(true)}
            onBlur={left}
            {...drag.source(s.id)}
          >
            <StatusRing state={s.ring} size={14} />
            <span className="kd-workspace-words">
              <span className="kd-session-name">
                {s.pull && <PullIcon />}
                {s.name}
              </span>
              <StatusLine status={s.status} age={s.age} pull={s.pull} own={s.own} checked={s.checked} />
              <SinceLine since={s.since} />
              <ClashLines clashes={s.clashes} />
              <PathLine path={s.path} folder={s.folder} workLeft={s.workLeft} branch={s.branch} />
            </span>
            {/* The rail's row has no room for the key, which opens the session the row focuses. */}
            {words && kbd && s.id === row.focus.id && <Kbd keys={kbd} />}
            <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-workspace-grip">
              <circle cx="6" cy="4" r="1.2" />
              <circle cx="10" cy="4" r="1.2" />
              <circle cx="6" cy="8" r="1.2" />
              <circle cx="10" cy="8" r="1.2" />
              <circle cx="6" cy="12" r="1.2" />
              <circle cx="10" cy="12" r="1.2" />
            </svg>
          </RowMenu>
        ))}
        <div className="kd-workspace-fly-foot">
          <span className="kd-workspace-fly-drag">Drag onto a pane to place it</span>
          <Kbd keys="↵" />
          <span>open</span>
          <Kbd keys={vimKeys ? "h" : "←"} />
          <span>back</span>
        </div>
      </div>
    </div>
  );
}
