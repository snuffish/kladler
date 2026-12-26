// History's list (board V-History): its rows on shared columns, in groups by day, or by plan under Plans.

import { Check, MessageSquare, PanelTop } from "lucide-react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import type { MenuAction } from "../../ui/components/Menu.js";
import { PullIcon } from "../../ui/components/SessionRow.js";
import { ageOf } from "../clock.js";
import { markedRuns } from "../find/marked-runs.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { folderName } from "../window/sessions.js";
import type { HistoryRow } from "./HistoryView.js";
import { placeOf, rowKey } from "./place.js";
import { planGroup, planLine } from "./plans.js";

/** Their names aren't written over them: each says what it is. */
const COLUMNS: readonly Column[] = [
  { name: "What", width: "minmax(0, 200px)", narrow: "minmax(0, 176px)", ultra: "minmax(0, 320px)", quiet: true },
  { name: "Age", width: "40px", numeric: true, quiet: true },
];

/** What a row says on the list's columns. */
export interface Line {
  icon: ReactNode;
  title: string;
  /** Right after the title: the folder, or a plan's file. */
  number: string;
  cells: readonly ReactNode[];
}

/** When a row's session ran, its screen was shown or its decision was made, in ms. */
export const rowTime = ({ session, screen, decision }: HistoryRow) => (screen ?? decision)?.at ?? session.lastModified;

/** A screen's name as History shows it: its file name without `.html`. */
const screenName = (file: string) => file.replace(/\.html$/i, "");

const count = (n: number, one: string) => (n === 0 ? [] : [`${n} ${one}${n === 1 ? "" : "s"}`]);

/** On a session whose worktree is still there with nobody in it. */
const KeptMark = ({ why }: { why: string }) => (
  <span className="kd-history-kept" title={why}>
    Worktree kept
  </span>
);

function lineOf(row: HistoryRow, now: number, kept: string | undefined): Line {
  const { session, snippet, screen, decision, plan } = row;
  if (plan) return planLine(plan, session, now);
  const age = ageOf(Math.max(0, now - rowTime(row)));
  if (screen)
    return {
      icon: <PanelTop />,
      title: screenName(screen.file),
      number: folderName(session.cwd),
      cells: [session.title, age],
    };
  if (decision)
    return {
      icon: <Check />,
      title: decision.status === "active" ? decision.topic : `${decision.topic} (${decision.status})`,
      number: folderName(session.repository),
      cells: [decision.picked.length > 0 ? `Picked ${decision.picked.join(", ")}` : session.title, age],
    };
  const left = [...count(session.screens, "surface"), ...count(session.decisions, "decision")].join(" · ");
  return {
    icon: session.review ? <PullIcon /> : <MessageSquare />,
    title: session.title,
    number: session.review ? session.review.where : folderName(session.cwd),
    cells: [snippet ?? (kept === undefined ? left || undefined : <KeptMark why={kept} />), age],
  };
}

const DAYS = ["Today", "Yesterday", "Past week", "Earlier"] as const;

/** The day a row stands under, counted in days of your own clock. */
function dayOf(at: number, now: number): (typeof DAYS)[number] {
  const back = (days: number) => {
    const day = new Date(now);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() - days).getTime();
  };
  if (at >= back(0)) return "Today";
  if (at >= back(1)) return "Yesterday";
  return at >= back(7) ? "Past week" : "Earlier";
}

/** `rows`, newest first, in groups in the order they come: by plan for a plan's rows, else by day. */
export function groupRows(rows: readonly HistoryRow[], now: number) {
  const groups: { key: string; title: string; rows: HistoryRow[] }[] = [];
  for (const row of rows) {
    const day = dayOf(rowTime(row), now);
    const { key, title } = row.plan ? planGroup(row.plan) : { key: day, title: day };
    const last = groups.at(-1);
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, title, rows: [row] });
  }
  return groups;
}

export function HistoryList(props: {
  list: RefObject<HTMLDivElement | null>;
  rows: readonly HistoryRow[];
  /** The row the preview shows. */
  shown: HistoryRow | undefined;
  /** Whether that row can take the focus yet. */
  settled: boolean;
  query: string;
  now: number;
  /** Why a session's worktree is still there, by its id; null until that is read. */
  kept: Readonly<Record<string, string>> | null;
  /** The session that is being reopened, whose rows say so. */
  opening: string | null;
  onPick: (row: HistoryRow) => void;
  onOpen: (row: HistoryRow) => void;
  onKeyDown: (e: KeyboardEvent, row: HistoryRow) => void;
  menuOf: (row: HistoryRow) => MenuAction[][];
}) {
  const { list, rows, shown, settled, query, now, kept, opening, onPick, onOpen, onKeyDown, menuOf } = props;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const drawn = (row: HistoryRow) => {
    const { icon, title, number, cells } = lineOf(row, now, kept?.[row.session.sessionId]);
    return (
      <ListRow
        key={rowKey(row)}
        icon={icon}
        title={title}
        marked={
          words.length > 0 && markedRuns(title, words).map((r) => (r.on ? <mark key={r.at}>{r.text}</mark> : r.text))
        }
        number={number}
        picked={settled && row === shown}
        onFocus={() => onPick(row)}
        onPick={() => onPick(row)}
        onOpen={() => onOpen(row)}
        onKeyDown={(e) => onKeyDown(e, row)}
        columns={COLUMNS}
        cells={opening === row.session.sessionId ? ["Opening…", cells[1]] : cells}
        {...(!row.plan && {
          menu: {
            top: { kind: "header", ring: "idle", name: row.session.title, folder: placeOf(row.session) },
            groups: menuOf(row),
          },
        })}
      />
    );
  };
  return (
    <div ref={list} className="kd-history-list">
      <GroupedList columns={COLUMNS}>
        {groupRows(rows, now).map((g) => (
          <ListGroup key={g.key} title={g.title} count={g.rows.length}>
            {g.rows.map(drawn)}
          </ListGroup>
        ))}
      </GroupedList>
    </div>
  );
}
