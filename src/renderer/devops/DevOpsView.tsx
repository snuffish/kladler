// DevOps (⇧⌘D, plan DO2): your open work items in Azure DevOps, by what they need from you (board my-work). A row opens
// the item's page, whose reply is all that writes to Azure DevOps.

import type {
  Discussion,
  Discussions,
  ExplainedBuild,
  FailedStep,
  StandUp,
  Team,
  Work,
  WorkItemKey,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { buildId } from "../../shared/cards.js";
import type { ItemsBridge, OutboxBridge, SearchBridge, SprintBridge, WorkBridge } from "../../shared/ipc.js";
import type { Settings, SprintLook } from "../../shared/settings.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { Findable } from "../find/Findable.js";
import { modKey, typing } from "../keys.js";
import { Linked } from "../linked.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { useRoom } from "../list/room.js";
import { shareOfParent, usePanelSize } from "../panel-size.js";
import { fixable } from "../parts/FailedBuild.js";
import { TypeIcon } from "../parts/TypeIcon.js";
import { stepTabs } from "../tabs.js";
import { FailedRow } from "./FailedRow.js";
import {
  type Failed,
  groupWork,
  headline,
  keyOf,
  NEEDS,
  OLD,
  sessionFor,
  sprintOf,
  type TabWords,
  type WorkGroup,
} from "./groups.js";
import { type Beside, BesideContext, ItemPanel, useBeside } from "./ItemPanel.js";
import type { Drafting } from "./item/Reply.js";
import { type OpenItem, WorkItemBeside, WorkItemPage } from "./item/WorkItemPage.js";
import { useMoves } from "./moves.js";
import { OldRow, useLetGo } from "./OldRow.js";
import { OutboxBand, useOutbox } from "./Outbox.js";
import { type DevOpsAt, type DevOpsTab, TAB_NAMES, threadKey } from "./place.js";
import { Reading } from "./Reading.js";
import { useRowMenu } from "./row-menu.js";
import { StandUpSheet } from "./StandUpSheet.js";
import { AllItems, allWords, readOf } from "./search/AllItems.js";
import { useSearch } from "./search/useSearch.js";
import { sprintKey } from "./sprint/SprintNav.js";
import {
  boardOf,
  canFill,
  type ReadAt,
  SprintBand,
  SprintPage,
  sprintReadAt,
  sprintReadWhen,
  sprintWords,
  teamPage,
} from "./sprint/SprintTab.js";
import { TeamMenu } from "./sprint/TeamMenu.js";
import { type SprintState, useSprint } from "./sprint/useSprint.js";
import { FIRST_LOOK, modeKey, viewKey } from "./sprint/ViewMenu.js";
import { Threads } from "./threads/Threads.js";
import { standing, threadWords, waitingCount, waitsForYou } from "./threads/words.js";
import { saidBy, WorkBand } from "./WorkBand.js";
import { ageSince, agoSince } from "./when.js";
import { Claude, ItemMark, OpenSession, useClaude, useStartKey, type WithClaude } from "./with-claude.js";
import "./devops.css";

const mac = navigator.userAgent.includes("Macintosh");

// The state gives way first where the list is at its narrowest beside the panel.
const STATE: Column = { name: "State", width: "minmax(0, 200px)", narrow: "minmax(0, 176px)" };
const SPRINT: Column = { name: "Sprint", width: "minmax(0, 200px)", narrow: "72px" };
const MOVED: Column = { name: "Moved", width: "64px", narrow: "40px", numeric: true };
/** My work's columns. A narrow list whose titles wrap gives the sprint's room to them. */
const COLUMNS = {
  cut: [STATE, SPRINT, MOVED],
  wrapped: [STATE, { ...SPRINT, wideOnly: true }, MOVED],
} as const;

const failedKey = ({ item, builds }: Failed) => (item ? keyOf(item) : buildId(builds[0]));
const keysOf = (g: WorkGroup) => [...g.failed.map(failedKey), ...g.items.map(keyOf)];

/** What a tab shows, as it was last read. */
type Read = Work | Discussions;

function readWhen(read: Read, now: number): string | null {
  if (read.state === "signed-out") return null;
  if (read.state === "syncing") return "reading…";
  if (read.state === "failed") return "not read";
  return `${read.error ? "read" : "synced"} ${agoSince(read.at, now)}`;
}

/** Where your own items are in Azure DevOps: in the project of the one that moved last. */
function yoursIn(work: Work): string | null {
  const last = work.state === "synced" ? work.items[0] : undefined;
  if (!last) return null;
  return `https://dev.azure.com/${encodeURIComponent(last.organization)}/${encodeURIComponent(last.project)}/_workitems/assignedtome`;
}

/** When what shows was read and where it is in Azure DevOps: a team's sprint and items are in its own project. */
function headOf(read: ReadAt | null, team: Team | null, page: string, synced: Read, work: Work, now: number) {
  if (!read) return { when: readWhen(synced, now), href: yoursIn(work) };
  return team ? { when: sprintReadWhen(read, now), href: teamPage(team, page) } : { when: null, href: null };
}

/** The one row over every tab (board my-work): the team you follow, the tabs, when what shows was read, the way out. */
function Head(props: {
  /** The team you follow, whose menu follows another; null shows the area's name. */
  team: Team | null;
  /** Whose teams the menu has asked for: another account's are asked for anew. */
  signed: boolean;
  menu: Omit<ComponentProps<typeof TeamMenu>, "team">;
  when: string | null;
  /** What shows, in Azure DevOps. */
  href: string | null;
  /** Null where U doesn't write your stand-up. */
  onStandUp: (() => void) | null;
  children: ReactNode;
}) {
  const { team, signed, menu, when, href, onStandUp, children } = props;
  return (
    <header className="kd-work-head">
      {team ? (
        <>
          <h1 className="kd-sr-only">{team.name}</h1>
          <TeamMenu key={String(signed)} team={team} {...menu} />
        </>
      ) : (
        <h1 className="kd-work-title">DevOps</h1>
      )}
      {children}
      <span className="kd-work-read">{when}</span>
      {onStandUp && (
        <Button variant="secondary" kbd="U" onClick={onStandUp}>
          Stand-up
        </Button>
      )}
      {href && (
        <a
          className="kd-button"
          data-variant="quiet"
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label="Open in Azure DevOps"
        >
          Azure DevOps ↗
        </a>
      )}
    </header>
  );
}

type Actions = { onReadNow: () => void; onSignIn: () => void };

/** What fixes a failed read: a new sign-in when Azure DevOps refused this one, else trying again. */
function Fix({ refused, onReadNow, onSignIn }: Actions & { refused: boolean }) {
  const chips = useKeys(mac);
  if (refused)
    return (
      <Button variant="secondary" kbd={chips("window.settings")} onClick={() => onSignIn()}>
        Sign in again
      </Button>
    );
  return (
    <Button variant="secondary" kbd={modKey(mac, "R")} onClick={onReadNow}>
      Try again
    </Button>
  );
}

/** The row last moved to, by `keyOf`, which is kept while an item is open; and what opens a row's item. */
type Rows = {
  picked: string | null;
  onPick: (key: string) => void;
  onOpen: (...items: OpenItem[]) => void;
  items: ItemsBridge;
  /** The failed builds on your branches. */
  builds: readonly ExplainedBuild[];
  /** The old items you kept. */
  kept: Settings["keptItems"];
  onKeep: (item: WorkItemRow) => void;
  /** The row that is open in place: its failed build, or what is asked of an old item. */
  unfolded: string | null;
  /** The pull request you came back from, whose link in the item beside the list gets the focus. */
  linked: number | null;
  onUnfold: (key: string | null) => void;
  onFix: OnFix;
  /** Why an item wasn't moved, when nothing here can say it. */
  onLate: (why: string) => void;
  /** Opens the Move picker for a row from its context menu. */
  onMove: (key: WorkItemKey, anchor?: Element | null) => void;
};
/** Prepares a session that fixes the build, for the item it is for. */
type OnFix = (build: ExplainedBuild, step: FailedStep, item: WorkItemRow | null) => void;

/** A chevron and the type's icon stand before the title. */
const MARK = "calc(var(--ring-md) * 2 + var(--space-3))";

/** Whether a row of `groups` opens in place. */
const unfoldable = (groups: readonly WorkGroup[]) => groups.some((g) => g.failed.length > 0 || g.title === OLD);

/** The discussions that wait for you, which put their items under Needs you; null until they are read or can't be. */
const waitingIn = (discussions: Discussions): readonly Discussion[] | null => {
  if (discussions.state === "syncing") return null;
  return discussions.state === "synced" ? discussions.items.filter(waitsForYou) : [];
};

const WIDE = "(min-width: 2000px)";

function onWide(fn: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", fn);
  return () => query.removeEventListener("change", fn);
}

/** Whether the window has room for the picked item beside the list. */
const useWide = () => useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches);

const openOf = ({ organization, id, title }: WorkItemRow): OpenItem => ({ organization, id, title });

/** My work's share of the view beside an item, in percent: five parts of eleven at first. */
const LIST = { usual: (5 / 11) * 100, min: 30, max: 70 };

export function MyWork(
  props: Rows & {
    mine: readonly WorkItemRow[];
    waiting: readonly Discussion[] | null;
    readAt: string;
    now: number;
    onSetAside?: (thread: Discussion, aside: boolean) => void;
    /** Reopened offline: discussions and failed builds aren't kept on disk, so Needs you isn't known. */
    offlineNeeds?: boolean;
  },
) {
  const { mine, readAt, items, now, picked, onPick, onOpen, builds, kept, onKeep, unfolded, onUnfold, linked } = props;
  const { onFix, onLate, onMove } = props;
  const { sessions, onSession } = useClaude();
  const startKey = useStartKey();
  const rowMenu = useRowMenu(onLate);
  const wide = useWide();
  const room = useBeside();
  const width = usePanelSize("devops-work", LIST);
  const waiting = props.waiting ?? [];
  const groups = groupWork(mine, now, sessions, builds, kept, waiting);
  const rows = groups.flatMap(keysOf);
  const shownKey = rows.find((key) => key === picked) ?? rows[0];
  const shown = mine.find((i) => keyOf(i) === shownKey);
  // Picked from the start, so a later read that puts another row first doesn't change the item beside the list. The
  // discussions' first read may still put an item under Needs you, so the pick waits for it.
  const settled = props.waiting !== null;
  useEffect(() => {
    if (shownKey !== undefined && settled) onPick(shownKey);
  }, [shownKey, settled, onPick]);
  const split = useRef<HTMLDivElement>(null);
  const toPicked = useCallback(
    () => split.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true }),
    [],
  );
  const { asked, letGo, forget, sheet } = useLetGo({
    ...{ items, onLate, onClosed: toPicked },
    here: () => document.activeElement === document.body || !!split.current?.contains(document.activeElement),
  });
  const { lead, rest } = headline(groups);
  // Keep the split open and single-line rows steady in ultrawide even when an orphan failed build is picked.
  const cut = wide || room;
  const columns = cut ? COLUMNS.cut : COLUMNS.wrapped;
  /** What a row that opens in place needs. */
  const unfolds = (key: string) => ({
    picked: key === shownKey,
    beside: cut,
    open: key === unfolded,
    onPick: () => onPick(key),
    onToggle: (open: boolean) => {
      onPick(key);
      forget();
      if (open) onUnfold(key);
      else if (key === unfolded) onUnfold(null);
    },
  });
  const failedRow = (key: string, { item, builds }: Failed) => (
    <FailedRow
      key={key}
      item={item}
      builds={builds}
      now={now}
      columns={columns}
      cells={[item && sprintOf(item), ageSince(builds[0].finished, now)]}
      {...unfolds(key)}
      onOpen={() => {
        onPick(key);
        if (item) onOpen(openOf(item));
      }}
      onFix={(build) => {
        const step = fixable(build);
        if (step) onFix(build, step, item);
      }}
      onStart={(e) => item && startKey(item)(e)}
    />
  );
  const openItem = (i: WorkItemRow) => {
    onPick(keyOf(i));
    onOpen(openOf(i));
  };
  const oldRow = (i: WorkItemRow) => (
    <OldRow
      key={keyOf(i)}
      item={i}
      now={now}
      columns={columns}
      cells={[i.state, sprintOf(i)]}
      {...unfolds(keyOf(i))}
      onOpen={() => openItem(i)}
      onKeep={() => {
        onUnfold(null);
        forget();
        onKeep(i);
      }}
      onLetGo={(way) => letGo(keyOf(i), i, way)}
      asked={asked?.key === keyOf(i) ? asked : null}
      onStart={startKey(i)}
    />
  );
  const list = (
    <div className="kd-work-page kd-work-mine">
      <div className="kd-work-sum">
        <h2>{lead}</h2>
        {rest && <p>{rest}</p>}
        {props.offlineNeeds && (
          <p className="kd-work-offline" role="status">
            <span className="kd-work-offline-pill">offline</span> Discussions and builds aren't kept on disk, so what
            needs you isn't known until you're back.
          </p>
        )}
      </div>
      <GroupedList columns={columns} {...(unfoldable(groups) ? { mark: MARK } : {})} roomy={!cut}>
        {groups.map((g) => (
          <ListGroup
            key={g.title}
            title={g.title}
            count={g.failed.length + g.items.length}
            icon={
              g.title === NEEDS && (
                <span className="kd-sprint-mark">
                  <StatusRing state="waiting" size={12} />
                </span>
              )
            }
          >
            {g.failed.map((f) => failedRow(failedKey(f), f))}
            {g.title === OLD && g.items.map(oldRow)}
            {(g.title === OLD ? [] : g.items).map((i) => {
              const session = sessionFor(i, sessions);
              const waits = g.title === NEEDS && waiting.find((d) => keyOf(d) === keyOf(i));
              const key = { organization: i.organization, id: i.id };
              return (
                <ListRow
                  key={keyOf(i)}
                  icon={
                    <span className="kd-sprint-mark">
                      <ItemMark item={i}>
                        <TypeIcon type={i.type} />
                      </ItemMark>
                    </span>
                  }
                  title={i.title}
                  number={`#${i.id}`}
                  onOpen={() => (session ? onSession(session.id) : openItem(i))}
                  onPick={cut ? () => onPick(keyOf(i)) : undefined}
                  picked={keyOf(i) === shownKey}
                  onFocus={() => onPick(keyOf(i))}
                  onKeyDown={(e) => {
                    if (
                      waits &&
                      props.onSetAside &&
                      e.key === "x" &&
                      !e.metaKey &&
                      !e.ctrlKey &&
                      !e.altKey &&
                      !e.repeat
                    ) {
                      e.preventDefault();
                      props.onSetAside(waits, true);
                      return;
                    }
                    startKey(i)(e);
                  }}
                  columns={columns}
                  cells={[
                    waits ? (
                      <span key="asks" className="kd-work-asks">
                        {standing(waits)}
                      </span>
                    ) : session ? (
                      <OpenSession key="session" session={session} />
                    ) : (
                      i.state
                    ),
                    sprintOf(i),
                    ageSince(i.changed, now),
                  ]}
                  menu={rowMenu({
                    item: i,
                    onOpen: () => openItem(i),
                    onMove: () => {
                      const anchor = document.querySelector(".kd-list-row[data-open]");
                      onPick(keyOf(i));
                      onMove(key, anchor);
                    },
                  })}
                />
              );
            })}
          </ListGroup>
        ))}
      </GroupedList>
      {/* The widest window shows the whole item beside the list instead. */}
      {room && !wide && shown && (
        <ItemPanel
          key={keyOf(shown)}
          item={openOf(shown)}
          mark={<TypeIcon type={shown.type} />}
          readAt={readAt}
          onOpen={onOpen}
        />
      )}
      {/* Its room stays, so the rows don't move under the pointer as the pick goes to an item and back. */}
      {room && !wide && !shown && (
        <div className="kd-item-panel">
          <p className="kd-item-note">This build is for none of your items.</p>
        </div>
      )}
    </div>
  );
  // The list keeps its place in the tree as the window widens, so its row keeps the focus.
  return (
    <div
      ref={split}
      className="kd-work-split"
      data-wide={wide}
      style={{ "--work-list": `${width.value}%` } as CSSProperties}
    >
      {list}
      {wide && (
        <Divider {...width} className="kd-work-divider" what="my work" dir="row" step={5} unit={shareOfParent} />
      )}
      {wide &&
        (shown ? (
          <WorkItemBeside
            key={keyOf(shown)}
            item={openOf(shown)}
            items={items}
            now={now}
            listRead={readAt}
            linked={linked}
            onRest={toPicked}
            onFull={() => onOpen(openOf(shown))}
            onOpen={(next) => onOpen(openOf(shown), next)}
          />
        ) : (
          <section className="kd-item kd-work-orphan" aria-label="No work item">
            <p className="kd-item-note">This build is for none of your items.</p>
          </section>
        ))}
      {sheet}
    </div>
  );
}

/** What a tab shows for its read as it is now: its page once there is something on it. */
function Body(props: Actions & { read: Read; what: string; empty: ReactNode; children: ReactNode }) {
  const { read, what, empty, children, ...actions } = props;
  const chips = useKeys(mac);
  if (read.state === "signed-out")
    return (
      <EmptyState scene="signed-out" line={`Sign in to Azure DevOps to see ${what} here.`}>
        <Button variant="secondary" kbd={chips("window.settings")} onClick={() => actions.onSignIn()}>
          Open Settings
        </Button>
      </EmptyState>
    );
  if (read.state === "syncing") return <Reading what={what} />;
  if (read.state === "failed")
    return (
      <EmptyState scene="signed-out" line={`Couldn't read ${what}, and nothing was read before. ${saidBy(read.error)}`}>
        <Fix refused={read.signInRefused} {...actions} />
      </EmptyState>
    );
  if (read.items.length === 0 && read.failures.length === 0 && empty !== null) return empty;
  return children;
}

/** Whose keys the foot names: a tab's, those of the sprint's board, or those of My work with a row that opens in place. */
type Keys = DevOpsTab | "board" | "opens";
const NEXT: KeyHint = [["J", "K"], "next, previous"];
const OPEN: KeyHint = [["↵"], "open"];
const START: KeyHint = [["S"], "start with Claude"];
const STAND_UP: KeyHint = [["U"], "stand-up"];
const IN_PLACE: KeyHint = [["L", "H"], "open, close here"];
/** At most five keys for where you are; `?` lists the rest. */
const FOOT: Record<Keys, readonly KeyHint[]> = {
  work: [NEXT, OPEN, START, STAND_UP],
  opens: [NEXT, IN_PLACE, OPEN, START, STAND_UP],
  sprint: [NEXT, [["[", "]"], "sprint before, after"], [["V"], "group, filter"], OPEN, START],
  board: [NEXT, [["L", "H"], "next column, previous"], [["M"], "move"], OPEN, START],
  threads: [
    NEXT,
    [["N"], "next that waits"],
    [["R"], "reply"],
    [["D"], "draft with Claude"],
    [["X"], "not now, put back"],
  ],
  all: [NEXT, [["/"], "find"], [["V"], "order, done"], OPEN, START],
};

function footOf(shown: DevOpsTab, { read }: SprintState, look: SprintLook, opens: boolean): Keys {
  if (shown === "work" && opens) return "opens";
  return shown === "sprint" && read?.sprint?.when === "current" && look.mode === "board" ? "board" : shown;
}

/** Whether My work has a row that opens in place. */
function opensIn(
  props: Pick<ComponentProps<typeof DevOpsView>, "work" | "discussions" | "now" | "claude" | "builds">,
  kept: Rows["kept"] | null,
) {
  const { work, discussions, now, claude, builds } = props;
  return (
    work.state === "synced" &&
    kept !== null &&
    unfoldable(groupWork(work.items, now, claude.sessions, builds, kept, waitingIn(discussions) ?? []))
  );
}

/** The keys that act where you are, at the view's foot. */
const Foot = ({ on }: { on: Keys }) => <KeysFooter className="kd-work-foot" hints={FOOT[on]} />;

/** The stand-up over My work: what opens it, null when there is no work to write it from, its key, and its sheet. */
function useStandUp(shown: DevOpsTab, work: Work, write: (since?: string) => Promise<StandUp>) {
  const [open, setOpen] = useState(false);
  const can = shown === "work" && work.state === "synced";
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (!can || e.key !== "u" || e.metaKey || e.ctrlKey || e.altKey) return false;
      e.preventDefault();
      setOpen(true);
      return true;
    },
    [can],
  );
  return {
    onOpen: can ? () => setOpen(true) : null,
    onKey,
    sheet: open && <StandUpSheet write={write} mac={mac} onClose={() => setOpen(false)} />,
  };
}

const TABS: readonly DevOpsTab[] = ["work", "sprint", "threads", "all"];

/** ⌘R reads what shows again, and ⇥ steps the tabs. */
function useViewKeys(
  view: RefObject<HTMLElement | null>,
  props: {
    readable: boolean;
    item: OpenItem | undefined;
    tab: DevOpsTab;
    onTab: (tab: DevOpsTab) => void;
    readNow: () => void;
    /** The keys of the tab itself: whether it took this one. */
    ownKey: (e: KeyboardEvent) => boolean;
  },
) {
  const { readable, item, tab, onTab, readNow, ownKey } = props;
  // On the window: with no row to focus, the focus is outside this view. An open item has the key for itself.
  useEffect(() => {
    if (!readable || item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== "r" || !(mac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return;
      if (sheetOpen(view.current)) return;
      e.preventDefault();
      readNow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, readable, item, readNow]);
  // On the window as above; the window's own area takes the focus when the view has no row for it.
  useEffect(() => {
    if (!readable) return;
    const onKey = (e: KeyboardEvent) => {
      const { current } = view;
      if (e.defaultPrevented || typing(e.target) || !(e.target instanceof Node) || !current) return;
      if (!current.contains(e.target) && !e.target.contains(current)) return;
      if (ownKey(e)) return;
      stepTabs(e, TABS, tab, onTab);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, readable, tab, onTab, ownKey]);
}

/** Keeps the focus on the row last moved to when another tab shows, or an item's page closes. */
function useRowFocus(
  view: RefObject<HTMLElement | null>,
  tab: DevOpsTab,
  item: OpenItem | undefined,
  /** Whether All items was asked for to find something, so its field gets the focus. */
  finding: RefObject<boolean>,
  /** Keeps roving focus inside the tablist when stepping with arrow/Home/End keys. */
  fromTablist: RefObject<boolean>,
) {
  // The tab shown before took its rows with it, so the focus goes to the new one's unless arrows moved inside the tablist.
  const before = useRef(tab);
  useEffect(() => {
    if (tab === before.current) return;
    before.current = tab;
    if (fromTablist.current) {
      fromTablist.current = false;
      return;
    }
    const to = finding.current ? ".kd-search-find input" : "[data-view-focus]";
    finding.current = false;
    (view.current?.querySelector<HTMLElement>(to) ?? view.current)?.focus({ preventScroll: true });
  }, [view, tab, finding, fromTablist]);
  // The page that had focus is gone, so focus goes back to the row it was opened from.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !item) view.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    wasOpen.current = item !== undefined;
  }, [view, item]);
}

/** Tells the window the words of the tab that shows, and gives the one that names it. */
function useWords(words: TabWords | null, onWords: (words: TabWords | null) => void): string | undefined {
  const { crumb, status } = words ?? {};
  useEffect(() => {
    onWords(crumb === undefined || status === undefined ? null : { crumb, status });
    return () => onWords(null);
  }, [crumb, status, onWords]);
  return crumb;
}

function Tabs(props: {
  work: Work;
  discussions: Discussions;
  shown: DevOpsTab;
  onTab: (tab: DevOpsTab) => void;
  onArrowTab: () => void;
}) {
  const { work, discussions, shown, onTab, onArrowTab } = props;
  const listRef = useRef<HTMLDivElement>(null);
  const waits = waitingCount(discussions);
  const names: Record<DevOpsTab, string> = {
    work: work.state === "synced" ? `My work · ${work.items.length}` : "My work",
    sprint: "Sprint",
    threads: waits > 0 ? `Threads · ${waits}` : TAB_NAMES.threads,
    all: TAB_NAMES.all,
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const at = TABS.indexOf(shown);
    let next: number;
    if (e.key === "ArrowRight") next = (at + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (at - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    else return;
    e.preventDefault();
    const target = TABS[next];
    if (!target) return;
    if (target !== shown) onArrowTab();
    onTab(target);
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className="kd-work-tabs">
      <div ref={listRef} className="kd-tab-strip" role="tablist" aria-label="DevOps" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            className="kd-tab"
            role="tab"
            aria-selected={t === shown}
            tabIndex={t === shown ? 0 : -1}
            onClick={() => onTab(t)}
          >
            {names[t]}
          </button>
        ))}
      </div>
      <Kbd keys="⇥" />
    </div>
  );
}

/** The page of a tab that shows what the sync read: your work, or the discussions. */
function ReadPage(
  props: Actions &
    Omit<Rows, "kept"> & {
      kept: Rows["kept"] | null;
      shown: DevOpsTab;
      work: Work;
      discussions: Discussions;
      now: number;
      thread: string | null;
      onPickThread: (key: string) => void;
      onSetAside: (thread: Discussion, aside: boolean) => void;
      onTab: (tab: DevOpsTab) => void;
      draftingTo: (key: string) => Drafting;
    },
) {
  const { shown, work, discussions, thread, onPickThread, onSetAside, onTab, draftingTo, kept, ...rest } = props;
  const { onReadNow, onSignIn, ...rows } = rest;
  const actions = { onReadNow, onSignIn };
  if (shown === "threads")
    return (
      <Body
        read={discussions}
        what="your discussions"
        empty={
          <EmptyState scene="calm" line="No discussion mentions you, and none is on your items.">
            <Button variant="secondary" onClick={() => onTab("sprint")}>
              See the sprint
            </Button>
          </EmptyState>
        }
        {...actions}
      >
        {discussions.state === "synced" && (
          <Threads
            threads={discussions.items}
            readAt={discussions.at}
            now={rows.now}
            items={rows.items}
            picked={thread}
            onPick={onPickThread}
            onOpen={rows.onOpen}
            onSetAside={onSetAside}
            draftingTo={draftingTo}
            onSettings={() => onSignIn()}
          />
        )}
      </Body>
    );
  // A read that left something out, or an older one, can't tell.
  const nobodyWaits =
    discussions.state === "synced" &&
    !discussions.error &&
    discussions.failures.length === 0 &&
    waitingCount(discussions) === 0;
  return (
    <Body
      read={work}
      what="your work items"
      empty={
        rows.builds.length === 0 ? (
          <EmptyState
            scene="calm"
            line={`Nothing in Azure DevOps is yours right now${nobodyWaits ? ", and nobody waits for you" : ""}.`}
          >
            <Button variant="secondary" onClick={() => onTab("sprint")}>
              See the sprint
            </Button>
          </EmptyState>
        ) : null
      }
      {...actions}
    >
      {/* Without what you kept, a row would stand in the wrong group first, and the wrong one be picked. */}
      {work.state === "synced" && kept && (
        <MyWork
          mine={work.items}
          waiting={waitingIn(discussions)}
          readAt={work.at}
          kept={kept}
          onSetAside={onSetAside}
          offlineNeeds={
            (discussions.state === "failed" && discussions.offline) || (work.offline && discussions.state !== "synced")
          }
          {...rows}
        />
      )}
    </Body>
  );
}

/** Each tab's read, and for the one that shows: how it was read, how to read it again, and its words, null for My work. */
function useReads(
  props: Actions & {
    work: Work;
    discussions: Discussions;
    sprint: SprintBridge;
    search: SearchBridge;
    at: DevOpsAt;
    onError: (message: string) => void;
  },
) {
  const { work, at, onReadNow, onError } = props;
  const shown: DevOpsTab = work.state === "signed-out" ? "work" : at.tab;
  const sprint = useSprint({ bridge: props.sprint, shown: shown === "sprint", work, onError });
  const { signed, team } = sprint;
  const all = useSearch({
    bridge: props.search,
    shown: shown === "all" && signed,
    from: `${signed} ${team?.organization}/${team?.id}`,
    work,
    asked: at.all,
  });
  const { search } = all;
  const tabs: Record<DevOpsTab, { read: ReadAt | null; words: TabWords | null; page: string; readNow: () => void }> = {
    work: { read: null, words: null, page: "_workitems/assignedtome", readNow: onReadNow },
    sprint: {
      read: sprintReadAt(sprint.state),
      words: sprintWords(sprint.state),
      page: boardOf(sprint.state, team),
      readNow: sprint.readNow,
    },
    threads: { read: null, words: threadWords(props.discussions), page: "_workitems/mentioned", readNow: onReadNow },
    all: { read: readOf(search), words: allWords(search), page: "_workitems/recentlycreated", readNow: all.readNow },
  };
  return { shown, sprint, all, ...tabs[shown] };
}

/** Your part in an item's discussion, when the sync read one. */
const threadIn = (discussions: Discussions, item: WorkItemKey) =>
  (discussions.state === "synced" && discussions.items.find((d) => keyOf(d) === keyOf(item))) || null;

/** What is yours of an item, on its page: its failed builds, how a session fixes one, and its discussion. */
function forYou(
  item: WorkItemKey,
  props: Pick<ComponentProps<typeof DevOpsView>, "work" | "discussions" | "builds" | "onFix">,
) {
  const { work, discussions, builds, onFix } = props;
  const own = work.state === "synced" ? work.items.find((i) => keyOf(i) === keyOf(item)) : undefined;
  const thread = discussions.state === "synced" && discussions.items.find((d) => keyOf(d) === keyOf(item));
  return {
    builds: builds.filter((b) => b.organization === item.organization && b.items.includes(item.id)),
    onFix: (build: ExplainedBuild) => {
      const step = fixable(build);
      if (step) onFix(build, step, own ?? null);
    },
    thread: thread || null,
  };
}

/** What was wrong with the last read of your work. */
const troubleOf = (work: Work | Discussions) => ({
  offline: work.state !== "signed-out" && work.state !== "syncing" && work.offline,
  refused: work.state !== "signed-out" && work.state !== "syncing" && work.signInRefused,
});

/** How the sprint of the team shows, as you last picked for that team. */
function useLook(sprint: SprintBridge, team: Team | null, onError: (message: string) => void) {
  const [looks, setLooks] = useState<Settings["sprintLooks"]>({});
  useEffect(
    () => sprint.onLooks(setLooks, (err) => onError(`Couldn't read how your sprints show: ${errorText(err)}`)),
    [sprint, onError],
  );
  const key = `${team?.organization}/${team?.id}`;
  const onLook = (look: SprintLook) =>
    void sprint
      .look(key, look)
      .catch((err: unknown) => onError(`Couldn't remember how the sprint shows: ${errorText(err)}`));
  return { look: looks[key] ?? FIRST_LOOK, onLook };
}

/** The old items you kept, null until main has said which, and what keeps one. */
function useKept(keeping: Pick<WorkBridge, "onKept" | "keep">, onError: (message: string) => void) {
  const [kept, setKept] = useState<Settings["keptItems"] | null>(null);
  useEffect(
    () =>
      keeping.onKept(setKept, (err) => {
        setKept({});
        onError(`Couldn't read which old items you kept: ${errorText(err)}`);
      }),
    [keeping, onError],
  );
  const onKeep = ({ organization, id, changed }: WorkItemRow) =>
    void keeping
      .keep({ organization, id, changed })
      .catch((err: unknown) => onError(`Couldn't keep #${id}: ${errorText(err)}`));
  return { kept, onKeep };
}

/** Opens items over the list, and goes back from one: to the item under it, to what you followed a link from, or to the tab. */
function useWayBack({ open, from }: DevOpsAt, onAt: (change: (was: DevOpsAt) => DevOpsAt) => void) {
  const links = useContext(Linked);
  const onOpen = (next: readonly OpenItem[]) =>
    // Closed to the list, or opened from anywhere but the item the link led to, it has no link behind it.
    onAt((was) => ({
      ...was,
      open: next,
      linked: null,
      from: next[0] && was.open[0] && threadKey(next[0]) === threadKey(was.open[0]) ? was.from : null,
    }));
  const under = open.at(-2);
  return {
    onOpen,
    onBack: () => {
      onOpen(open.slice(0, -1));
      if (!under && from) links?.onBack(from.to);
    },
    /** Where back is, by name; undefined for the tab. */
    backTo: under ? `#${under.id}` : from?.name,
  };
}

export function DevOpsView(
  props: Actions & {
    work: Work;
    discussions: Discussions;
    /** Not now to a discussion that waits, or that taken back. */
    onSetAside: (thread: Discussion, aside: boolean) => void;
    now: number;
    /** Asks Claude for your stand-up. */
    onStandUp: (since?: string) => Promise<StandUp>;
    keeping: Pick<WorkBridge, "onKept" | "keep">;
    builds: readonly ExplainedBuild[];
    onFix: OnFix;
    sprint: SprintBridge;
    search: SearchBridge;
    /** What you approved while offline. */
    outbox: OutboxBridge;
    /** The words of the tab that shows; null for My work, and as the view goes. */
    onWords: (words: TabWords | null) => void;
    onError: (message: string) => void;
    items: ItemsBridge;
    claude: WithClaude;
    at: DevOpsAt;
    onAt: (change: (was: DevOpsAt) => DevOpsAt) => void;
  },
) {
  const {
    work,
    discussions,
    now,
    onStandUp,
    onReadNow,
    onSignIn,
    sprint,
    onWords,
    onError,
    items,
    at,
    onAt,
    onSetAside,
    builds,
  } = props;
  const { tab, thread, open, picked, unfolded } = at;
  const { onOpen, onBack, backTo } = useWayBack(at, onAt);
  const setTab = useCallback((to: DevOpsTab) => onAt((was) => ({ ...was, tab: to, linked: null })), [onAt]);
  const onPick = useCallback(
    // Another row's links don't take the focus that the one you came back to does.
    (key: string) => onAt((was) => (was.picked === key ? was : { ...was, picked: key, linked: null })),
    [onAt],
  );
  const onPickThread = useCallback((key: string) => onAt((was) => ({ ...was, thread: key })), [onAt]);
  const onUnfold = (key: string | null) => onAt((was) => ({ ...was, unfolded: key }));
  const actions = { onReadNow, onSignIn };
  const item = open.at(-1);
  const readable = work.state !== "signed-out";
  const reads = useReads(props);
  const signInRefused = troubleOf(work).refused || troubleOf(discussions).refused;
  const outbox = useOutbox({
    ...{ bridge: props.outbox, items, at, signInRefused, onAt, onError },
    onOpen: (next) => onOpen([next]),
  });
  const { list } = outbox;
  const waits = outbox.waiting.length > 0;
  const { shown, read, words, page, readNow } = reads;
  const { state, team, signed, goTo } = reads.sprint;
  const synced = shown === "threads" ? discussions : work;
  const crumb = useWords(words, onWords);

  const view = useRef<HTMLElement>(null);
  const finding = useRef(false);
  const fromTablist = useRef(false);
  const onAllItems = useCallback(
    (find: boolean) => {
      finding.current = find;
      setTab("all");
    },
    [setTab],
  );
  const standUp = useStandUp(shown, work, onStandUp);
  const { onKey: standUpKey } = standUp;
  const ownKey = useCallback(
    (e: KeyboardEvent) => {
      if (waits && e.key === "w" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        list();
        return true;
      }
      if (shown !== "sprint") return standUpKey(e);
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && canFill(state)) {
        e.preventDefault();
        onAllItems(true);
        return true;
      }
      return (
        sprintKey(e, state, goTo) || (view.current !== null && (viewKey(e, view.current) || modeKey(e, view.current)))
      );
    },
    [shown, state, goTo, standUpKey, waits, list, onAllItems],
  );
  useViewKeys(view, { readable, item, tab, onTab: setTab, readNow, ownKey });
  useRowFocus(view, tab, item, finding, fromTablist);
  const keep = useKept(props.keeping, onError);
  const knowsKept = keep.kept !== null;
  const hasRows = synced.state === "synced" && synced.items.length > 0;
  // The rows come after the focus did, which rested on the view until then, or on the window when an item closed over it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a read brings the rows.
  useEffect(() => {
    const at = document.activeElement;
    if (at !== view.current && at !== view.current?.closest("main")) return;
    view.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  }, [state, hasRows, knowsKept, reads.all.search]);
  const { look, onLook } = useLook(sprint, team, onError);
  const follow = (to: Team) =>
    void sprint.follow(to).catch((err: unknown) => onError(`Couldn't follow ${to.name}: ${errorText(err)}`));
  const [picking, onPicking] = useState(false);
  const draftingTo = (key: string): Drafting => ({
    draft: at.drafts[key],
    onDraft: (change) => onAt((was) => ({ ...was, drafts: { ...was.drafts, [key]: change(was.drafts[key]) } })),
    onLate: onError,
  });
  const toRow = useCallback(
    () => view.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true }),
    [],
  );
  const moves = useMoves({ items, onSent: readNow, onLate: onError }, toRow);
  const beside: Beside = {
    ...{ items, now, root: view, move: moves.move, draftingTo, onRest: toRow, onSettings: () => onSignIn() },
    room: useRoom(view, !item),
    threadOf: (key) => threadIn(discussions, key),
    onSetAside: (waits) => onSetAside(waits, true),
  };
  if (item)
    return (
      <Claude value={props.claude}>
        <WorkItemPage
          key={`${item.organization}/${item.id}`}
          item={item}
          from={backTo ?? crumb ?? TAB_NAMES.work}
          linked={at.linked}
          items={items}
          now={now}
          onBack={onBack}
          onOpen={(next) => onOpen([...open, next])}
          drafting={draftingTo(threadKey(item))}
          editing={at.edits[threadKey(item)]}
          onEditing={(change) => {
            const key = threadKey(item);
            onAt((was) => ({ ...was, edits: { ...was.edits, [key]: change(was.edits[key]) } }));
          }}
          onSettings={() => onSignIn()}
          outbox={outbox}
          {...troubleOf(work)}
          {...forYou(item, props)}
          onSetAside={(thread) => onSetAside(thread, true)}
        />
      </Claude>
    );
  const main = (
    <div className="kd-work-main" role="tabpanel" aria-label={TAB_NAMES[shown]}>
      {shown === "all" && (
        <AllItems
          search={reads.all.search}
          at={at.all}
          now={now}
          onAt={(change) => onAt((was) => ({ ...was, all: { ...was.all, ...change } }))}
          onMore={reads.all.readMore}
          onReadNow={readNow}
          onSettings={() => onSignIn()}
          onOpen={(...next) => onOpen(next)}
        />
      )}
      {shown === "sprint" && (
        <SprintPage
          state={state}
          now={now}
          place={at.place}
          onPlace={(change) => onAt((was) => ({ ...was, place: change(was.place) }))}
          look={look}
          onLook={onLook}
          onOpen={(...next) => onOpen(next)}
          onReadNow={readNow}
          sending={{ items, onLate: onError }}
          onGoTo={goTo}
          sizes={sprint.sizes}
          onPickTeam={() => onPicking(true)}
          onAllItems={onAllItems}
          onSettings={() => onSignIn()}
        />
      )}
      {!read && (
        <ReadPage
          {...{ shown, work, discussions, now, items, picked, onPick, thread, onPickThread, onSetAside }}
          {...{
            builds,
            ...keep,
            unfolded,
            onUnfold,
            linked: at.linked,
            onFix: props.onFix,
            onLate: onError,
            onMove: moves.moveNow,
          }}
          draftingTo={draftingTo}
          onOpen={(...next) => onOpen(next)}
          onTab={setTab}
          {...actions}
        />
      )}
    </div>
  );
  return (
    <section ref={view} className="kd-work" aria-label="DevOps" tabIndex={-1} data-focus-back>
      <Head
        team={readable ? team : null}
        signed={signed}
        menu={{ teams: sprint.teams, open: picking, onOpen: onPicking, onFollow: follow, onSettings: () => onSignIn() }}
        {...headOf(read, team, page, synced, work, now)}
        onStandUp={standUp.onOpen}
      >
        <Tabs
          work={work}
          discussions={discussions}
          shown={shown}
          onTab={setTab}
          onArrowTab={() => {
            fromTablist.current = true;
          }}
        />
      </Head>
      {read && <SprintBand state={read} now={now} onRetry={readNow} onSignIn={() => onSignIn()} />}
      {!read && synced.state === "synced" && (
        <WorkBand
          work={synced}
          what={shown === "threads" ? "discussions" : "items"}
          now={now}
          onRetry={onReadNow}
          onSignIn={onSignIn}
        />
      )}
      <OutboxBand waiting={outbox.waiting} signInRefused={signInRefused} now={now} onList={list} />
      <Claude value={props.claude}>
        <BesideContext value={beside}>{shown === "all" ? main : <Findable>{main}</Findable>}</BesideContext>
      </Claude>
      {moves.sheet}
      {standUp.sheet}
      {outbox.sheet}
      {readable && <Foot on={footOf(shown, state, look, opensIn(props, keep.kept))} />}
    </section>
  );
}
