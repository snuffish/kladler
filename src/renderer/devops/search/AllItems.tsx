// DevOps' All items (plan DO9, boards all-items, all-items-found, all-items-no-match): every open item of the project of
// the team you follow, newest first, and a field that finds any of them, done ones too.

import type { FoundItem, FoundWork, WorkSearch } from "@moonvane/azure-devops/protocol";
import { Search as Loupe } from "lucide-react";
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { layerOpen } from "../../../ui/sheet-open.js";
import { useKeys } from "../../bound-keys.js";
import { useFindField } from "../../find/find-key.js";
import { markedRuns } from "../../find/marked-runs.js";
import { modKey, typing } from "../../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../../list/ListGroup.js";
import { Avatar } from "../../parts/Avatar.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import { useNear } from "../../review/near.js";
import { sprintOf, type TabWords } from "../groups.js";
import { ItemPanel, useBeside } from "../ItemPanel.js";
import type { OpenItem } from "../item/WorkItemPage.js";
import type { AllAt } from "../place.js";
import { Reading } from "../Reading.js";
import type { ReadAt } from "../sprint/SprintTab.js";
import { saidBy } from "../WorkBand.js";
import { ageSince, agoSince } from "../when.js";
import { ItemMark, useStartKey } from "../with-claude.js";
import type { Search } from "./useSearch.js";
import { ORDERS, ViewMenu } from "./ViewMenu.js";
import "./search.css";

const mac = navigator.userAgent.includes("Macintosh");
const WEEK = 7 * 24 * 60 * 60_000;

// Who is a picture alone until the list is wide enough for names, so nothing is written over it.
const PART: Column = { name: "Part of", width: "minmax(0, 160px)", ultra: "240px" };
const WHO: Column = { name: "Who", width: "var(--control-sm)", ultra: "minmax(0, 128px)", quiet: true };
const STATE: Column = { name: "State", width: "minmax(0, 72px)", ultra: "minmax(0, 100px)" };
const SPRINT: Column = { name: "Sprint", width: "minmax(0, 72px)", ultra: "minmax(0, 128px)", numeric: true };
const MOVED: Column = { name: "Moved", width: "48px", numeric: true };
/** Beside the panel, a narrow list leaves out what an item is part of and its sprint, which the panel says. */
const COLUMNS = { all: [PART, WHO, STATE, SPRINT, MOVED], few: [WHO, STATE, MOVED] } as const;

/** Azure DevOps gives no more numbers than this for one search, so there may be more. */
const MOST = 19_999;
const items = (n: number, kind = "") =>
  `${n.toLocaleString("en-US")}${n < MOST ? "" : " or more"} ${kind}${n === 1 ? "item" : "items"}`;

/** The view's sentence: how much there is and how old, or how much was found. */
export function searchLead({ total, old }: FoundWork, { words, done }: WorkSearch): string {
  if (words) return `${total === 0 ? "No items" : items(total)} with “${words}”`;
  if (total === 0) return done ? "No items yet" : "Nothing is open";
  const all = items(total, done ? "" : "open ");
  return old ? `${all}, ${old} of them older than a year` : all;
}

/** What came in lately, and the newest of it that nobody has. */
export function newOnes({ items, rest }: FoundWork, now: number): string {
  const fresh = items.filter((i) => now - Date.parse(i.created) < WEEK);
  if (fresh.length === 0) return "None came in over the last week.";
  // Newest first: when all that was read is new, more of the rest may be.
  const least = fresh.length === items.length && rest.length > 0 ? "At least " : "";
  const free = fresh.find((i) => !i.assigned);
  return `${least}${fresh.length} came in over the last week.${free ? ` #${free.id} has nobody.` : ""}`;
}

/** The line under it: what a search looks in, else what is newest in the list's own order. */
function noteOf(work: FoundWork, { words, order }: WorkSearch, now: number): string {
  if (words) return "In title and number, open and done.";
  if (order === "created") return newOnes(work, now);
  const [last] = work.items;
  // When it moved comes first: the line is cut where it ends, and a title can be long.
  return last ? `Last moved ${agoSince(last.changed, now)}: “${last.title}”.` : "";
}

function Who({ assigned }: Pick<FoundItem, "assigned">) {
  const name = assigned ? (assigned.you ? "You" : assigned.name) : "Nobody";
  return (
    <span className="kd-search-who" data-you={assigned?.you} title={name}>
      {assigned && <Avatar name={assigned.name} avatar={assigned.avatar} />}
      <span>{name}</span>
    </span>
  );
}

/** The list's least width for all of its columns, in px: under it a title would have less room than they take. */
const ROOMY = 740;

/** Whether the list is too narrow for all of its columns. */
function useFew(list: RefObject<HTMLElement | null>): boolean {
  const [few, setFew] = useState(false);
  // Before the first paint, so a narrow list doesn't show every column first.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    // A view that isn't shown has no width: it keeps what it had.
    const measure = () => el.offsetWidth > 0 && setFew(el.offsetWidth < ROOMY);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [list]);
  return few;
}

const Marked = ({ title, words }: { title: string; words: string }) =>
  // A number is found with or without its #.
  markedRuns(
    title,
    words
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/^#/, ""))
      .filter(Boolean),
  ).map((r) => (r.on ? <mark key={r.at}>{r.text}</mark> : r.text));

/** The end of the list while there is more to read, which it asks for as you come near it. */
function More({ more, onMore }: { more: Extract<Search, { state: "found" }>["more"]; onMore: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const near = useNear(end, ".kd-work-main");
  const ready = near && more === "idle";
  useEffect(() => {
    if (ready) onMore();
  }, [ready, onMore]);
  return (
    <div ref={end} className="kd-search-more">
      {typeof more === "object" ? (
        <>
          <p role="alert">Couldn't read the next items. {more.error}</p>
          <Button variant="secondary" onClick={onMore}>
            Try again
          </Button>
        </>
      ) : (
        <p>Reading more…</p>
      )}
    </div>
  );
}

function Found(props: {
  asked: WorkSearch;
  work: FoundWork;
  more: Extract<Search, { state: "found" }>["more"];
  now: number;
  picked: number | null;
  onPick: (id: number) => void;
  onMore: () => void;
  onOpen: (...items: OpenItem[]) => void;
  /** When the items were read, so the picked one is as new as its row. */
  readAt: string;
}) {
  const { asked, work, more, now, picked, onPick, onMore, onOpen, readAt } = props;
  const startKey = useStartKey();
  const room = useBeside();
  const list = useRef<HTMLDivElement>(null);
  // Only with the panel beside it, which says what the list then leaves out.
  const few = useFew(list) && room;
  const columns = few ? COLUMNS.few : COLUMNS.all;
  const shown = work.items.find((i) => i.id === picked) ?? work.items[0];
  return (
    <>
      <div ref={list} className="kd-search-list">
        <GroupedList columns={columns}>
          <ListGroup title={asked.words ? "Found" : ORDERS[asked.order]} count={work.total}>
            {work.items.map((i) => (
              <ListRow
                key={i.id}
                icon={
                  <ItemMark item={i}>
                    <TypeIcon type={i.type} />
                  </ItemMark>
                }
                title={i.title}
                marked={asked.words && <Marked title={i.title} words={asked.words} />}
                number={`#${i.id}`}
                onOpen={() => {
                  onPick(i.id);
                  onOpen({ organization: work.team.organization, id: i.id, title: i.title });
                }}
                onPick={room ? () => onPick(i.id) : undefined}
                picked={i === shown}
                onFocus={() => onPick(i.id)}
                onKeyDown={startKey(i)}
                columns={columns}
                cells={[
                  ...(few ? [] : [i.parent?.title ?? "No parent"]),
                  <Who key="who" assigned={i.assigned} />,
                  i.state,
                  ...(few ? [] : [sprintOf(i)]),
                  ageSince(i.changed, now),
                ]}
              />
            ))}
          </ListGroup>
        </GroupedList>
      </div>
      {work.rest.length > 0 && <More key={work.rest.length} more={more} onMore={onMore} />}
      {room && shown && (
        <ItemPanel
          key={shown.id}
          item={{ organization: work.team.organization, id: shown.id, title: shown.title }}
          mark={<TypeIcon type={shown.type} />}
          readAt={readAt}
          onOpen={onOpen}
        />
      )}
    </>
  );
}

/** How the items that show were read, for the head and the band. */
export function readOf(search: Search): ReadAt {
  if (search.state !== "found") return { read: null, reading: search.state === "reading", error: null, at: "" };
  const { error, at } = search;
  return { read: search, reading: false, error: error && { ...error, offline: false, noAccess: false }, at };
}

/** What the breadcrumb and the status bar say while the tab shows. */
export function allWords(search: Search): TabWords {
  const crumb = "All items";
  if (search.state !== "found")
    return { crumb, status: search.state === "reading" ? "Reading all items…" : "Not read" };
  if (!search.work) return { crumb, status: "No team followed" };
  return { crumb, status: searchLead({ ...search.work, old: null }, search.asked) };
}

/** A bare key for this tab: from DevOps, or from the window's area around it while nothing in it has the focus. */
function isOurs(e: globalThis.KeyboardEvent, page: HTMLElement | null): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return false;
  if (!(e.target instanceof Element) || e.target.closest("dialog, [role=dialog], [role=menu]")) return false;
  if (layerOpen(page)) return false;
  const view = page?.closest("section");
  return !!view && (view.contains(e.target) || e.target.contains(view));
}

export function AllItems(props: {
  search: Search;
  at: AllAt;
  now: number;
  onAt: (change: Partial<AllAt>) => void;
  onMore: () => void;
  onReadNow: () => void;
  onSettings: () => void;
  onOpen: (...items: OpenItem[]) => void;
}) {
  const { search, at, now, onAt, onMore, onReadNow, onSettings, onOpen } = props;
  const chips = useKeys(mac);
  const { words } = at;
  // Another search starts from its first row.
  const look = (change: Partial<WorkSearch>) => onAt({ ...change, picked: null });
  const clear = () => {
    look({ words: "" });
    field.current?.focus();
  };
  const page = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const view = useRef<HTMLButtonElement>(null);
  // On the window: with no row to focus, the focus is outside this view.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isOurs(e, page.current)) return;
      if (e.key === "/") {
        field.current?.focus();
        field.current?.select();
      } else if (e.key === "v") view.current?.click();
      else if (e.key === "Escape" && words) clear();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useFindField(field);
  const onFieldKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      // The first Esc clears a non-empty query; the second blurs the field.
      e.preventDefault();
      e.stopPropagation();
      if (words) look({ words: "" });
      else field.current?.blur();
    } else if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      page.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    }
  };

  if (search.state === "found" && !search.work)
    return (
      <EmptyState scene="sessions" line="Pick the team you follow, and its project's items show here.">
        <Button variant="secondary" kbd={chips("window.settings")} onClick={onSettings}>
          Open Settings
        </Button>
      </EmptyState>
    );
  return (
    <div ref={page} className="kd-work-page kd-search">
      <div className="kd-search-head">
        <label className="kd-search-find">
          <Loupe size={14} aria-hidden="true" />
          <input
            ref={field}
            type="text"
            aria-label="Find by words or number"
            placeholder="Find by words or number"
            value={words}
            onChange={(e) => look({ words: e.target.value })}
            onKeyDown={onFieldKey}
          />
          <Kbd keys="/" />
        </label>
        <ViewMenu button={view} view={at} onView={look} />
      </div>
      {search.state === "reading" && <Reading what="all items" />}
      {search.state === "failed" && (
        <EmptyState scene="signed-out" line={`Couldn't read the items. ${saidBy(search.error.text)}`}>
          {search.error.refused ? (
            <Button variant="secondary" kbd={chips("window.settings")} onClick={onSettings}>
              Sign in again
            </Button>
          ) : (
            <Button variant="secondary" kbd={modKey(mac, "R")} onClick={onReadNow}>
              Try again
            </Button>
          )}
        </EmptyState>
      )}
      {search.state === "found" && search.work && (
        <>
          <div className="kd-work-sum" role="status">
            <h2>{searchLead(search.work, search.asked)}.</h2>
            <p>{noteOf(search.work, search.asked, now)}</p>
          </div>
          {search.work.items.length > 0 ? (
            <Found
              asked={search.asked}
              work={search.work}
              more={search.more}
              now={now}
              picked={at.picked}
              onPick={(picked) => onAt({ picked })}
              onMore={onMore}
              onOpen={onOpen}
              readAt={search.at}
            />
          ) : search.asked.words ? (
            <EmptyState scene="calm" line="Nothing matches. Azure DevOps can also look in descriptions and comments.">
              <div className="kd-search-fixes">
                <a
                  className="kd-button"
                  data-variant="secondary"
                  href={`https://dev.azure.com/${encodeURIComponent(search.work.team.organization)}/${encodeURIComponent(search.work.team.project)}/_search?type=workitem&text=${encodeURIComponent(search.asked.words)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Search there ↗
                </a>
                <Button variant="secondary" kbd="Esc" onClick={clear}>
                  Clear
                </Button>
              </div>
            </EmptyState>
          ) : (
            <EmptyState
              scene="calm"
              line={
                search.asked.done ? "This project has no work items yet." : "Nothing is open in this project right now."
              }
            >
              {!search.asked.done && (
                <Button variant="secondary" onClick={() => look({ done: true })}>
                  Show done items
                </Button>
              )}
            </EmptyState>
          )}
        </>
      )}
    </div>
  );
}
