import type { FileDiff } from "@moonvane/core";
import { type CSSProperties, memo, type ReactNode, useId, useMemo, useRef } from "react";
import { CutName } from "../../ui/components/CutName.js";
import { FileMarks, FileRow, marksInWords, ViewedRing } from "../../ui/components/Diff.js";
import { FileCounts } from "../../ui/components/FileCounts.js";
import { Chevron } from "../list/ListGroup.js";
import { foundInFolder, foundInName } from "./filter.js";
import { ScrolledPath } from "./ScrolledPath.js";
import { branchOf, chapterName, type Holder, type Row } from "./tree.js";
import { useDrawn } from "./tree-drawn.js";
import { type Asked, useTreeFocus } from "./tree-focus.js";
import { placesOf } from "./tree-keys.js";
import { rowOf, useKeptInSight } from "./tree-mark.js";
import "./file-tree.css";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const sum = (files: FileDiff[], of: (f: FileDiff) => number) => files.reduce((n, f) => n + of(f), 0);

/** What the generated files' row says (decision 0037). */
function generatedLine(files: FileDiff[]): string {
  const lines = sum(files, (f) => f.added + f.removed);
  const plural = (n: number, one: string) => `${n.toLocaleString("en")} ${n === 1 ? one : `${one}s`}`;
  return `Generated · ${plural(files.length, "file")} · ${plural(lines, "line")}`;
}

/** What a row that holds others says, and what stands at its end. */
function headOf(row: Holder, query: string): { says: ReactNode; title?: string; end?: string } {
  if (row.kind === "folder") {
    const { name, path } = row.folder;
    // The folder its files are in stays; the ones over it give way.
    return {
      says: <CutName name={name} cut={name.lastIndexOf("/") + 1} found={foundInFolder(query, row.folder)} />,
      title: path,
    };
  }
  if (row.kind === "generated")
    return {
      says: <span className="kd-tree-name">{generatedLine(row.files)}</span>,
      title: "Folded, not counted.",
    };
  if (row.kind === "whose") return { says: <span className="kd-tree-name">{row.title}</span> };
  const { minutes } = row.chapter;
  return {
    says: <span className="kd-tree-name">{chapterName(row)}</span>,
    end: minutes > 0 ? `${minutes} min` : "skim",
  };
}

/** What a row's ring and signs say to a screen reader, which reads a tree's rows and not what is in them. */
const say = (checked: boolean | "mixed", ...words: string[]) => ({
  "aria-checked": checked,
  "aria-description": words.filter(Boolean).join(". "),
});

type Props = {
  rows: Row[];
  /** What the list is filtered by, "" for nothing: its letters are marked in the names. */
  query: string;
  /**
   * The path of the file in view in the diffs: its row is marked, or the folded one that holds it, and the guide of the
   * folder it is in is stronger.
   */
  here: string | undefined;
  /** All that is in a row that holds others, for its sum and its ring, also what the list leaves out (`filesUnder`). */
  filesIn: (row: Holder) => FileDiff[];
  /** A press on a row that holds others: open or fold it. */
  onTurn: (row: Holder) => void;
  isViewed: (f: FileDiff) => boolean;
  isChanged: (f: FileDiff) => boolean;
  onToggleViewed: (f: FileDiff) => void;
  /** A press on the ring of a folder or a chapter: mark all it holds as viewed, or not. */
  onMarkAll: (files: FileDiff[], on: boolean) => void;
  /** A click on a file: go to it in the diffs. */
  onPick: (f: FileDiff) => void;
  /** The files Claude suggests a comment on. */
  suggested?: ReadonlySet<string> | undefined;
  /** How many comments are on each file, by path: your drafts, and a pull request's open threads. */
  comments: ReadonlyMap<string, number>;
  /** Why Claude put a file where it is, for the row's hover. */
  why?: ReadonlyMap<string, string> | undefined;
  /** The chapter ⇧C, ]] or [[ goes to, for one draw. */
  asked?: Asked | null;
  /** What goes around a file's row, such as its right-click menu. */
  around?: ((f: FileDiff, row: ReactNode) => ReactNode) | undefined;
};

/** Marks all a row holds as viewed, or takes that back once all of it is. */
function markAll({ filesIn, isViewed, onMarkAll }: Pick<Props, "filesIn" | "isViewed" | "onMarkAll">, row: Holder) {
  const files = filesIn(row);
  onMarkAll(files, !files.every(isViewed));
}

type RowProps = Omit<Props, "rows" | "here" | "asked"> & {
  row: Row;
  /** Its place in the whole list, which has more rows than are drawn. */
  at: number;
  /** The id of what the row says, which names it. */
  id: string;
  /** Its place among the rows of the one that holds it, from 1, and how many those are. */
  place: number | undefined;
  of: number | undefined;
  /** It has the mark of the file in view. */
  marked: boolean;
  /** Tab stops at it. */
  stop: boolean;
  /** How deep the folder of the file in view is, for a row beside that file. */
  branch: number | undefined;
};

/** One row. It is drawn again only when something about it changes, so a step of the keys draws two of them. */
const TreeRow = memo(function TreeRow(props: RowProps) {
  const { row, at, id, place, of, marked, stop, branch } = props;
  const { query, filesIn, onTurn, isViewed, isChanged, onToggleViewed, onPick } = props;
  const { suggested, comments, why, around } = props;
  const titleOf = (f: FileDiff) => {
    const path = f.oldPath ? `${f.oldPath} → ${f.path}` : f.path;
    const because = why?.get(f.path);
    return because ? `${path}: ${because}` : path;
  };
  const file = (f: FileDiff) => {
    const row = (
      <FileRow
        id={id}
        status={f.status}
        name={nameOf(f.path)}
        found={foundInName(query, f.path) ?? undefined}
        oldName={f.oldPath && nameOf(f.oldPath)}
        path={f.path}
        title={titleOf(f)}
        adds={f.added}
        dels={f.removed}
        viewed={isViewed(f)}
        changed={isChanged(f)}
        suggested={suggested?.has(f.path)}
        comments={comments.get(f.path) ?? 0}
        onToggleViewed={() => onToggleViewed(f)}
        onPick={() => onPick(f)}
      />
    );
    return around ? around(f, row) : row;
  };
  const marksOf = (files: FileDiff[]) => ({
    suggested: files.some((f) => suggested?.has(f.path)),
    comments: sum(files, (f) => comments.get(f.path) ?? 0),
  });
  /** The sum of what a folded row holds. A chapter's lines aren't counted: its minutes say how long it is. */
  const held = (row: Holder) => {
    const files = filesIn(row);
    return (
      <>
        <FileMarks {...marksOf(files)} />
        {row.kind === "folder" && <FileCounts adds={sum(files, (f) => f.added)} dels={sum(files, (f) => f.removed)} />}
      </>
    );
  };
  const ring = (row: Exclude<Holder, { kind: "generated" | "whose" }>) => {
    const files = filesIn(row);
    const seen = files.filter(isViewed).length;
    const all = seen === files.length;
    return (
      <ViewedRing
        label={`All viewed in ${row.kind === "folder" ? row.folder.path : chapterName(row)}`}
        title={`${seen} of ${files.length} viewed. ${all ? "Mark them as not viewed" : "Mark them all as viewed"}`}
        state={all ? "done" : "idle"}
        partly={seen > 0 && !all}
        size={row.kind === "folder" ? 12 : 14}
        onToggle={() => markAll(props, row)}
      />
    );
  };
  const holder = (row: Holder) => {
    const { says, title, end } = headOf(row, query);
    return (
      <>
        <button
          type="button"
          id={id}
          className="kd-tree-head"
          tabIndex={-1}
          title={title}
          aria-expanded={row.open}
          onClick={() => onTurn(row)}
        >
          <Chevron open={row.open} />
          {says}
          {!row.open && row.kind !== "generated" && held(row)}
          {end && <span className="kd-tree-end">{end}</span>}
        </button>
        {row.kind !== "generated" && row.kind !== "whose" && ring(row)}
      </>
    );
  };
  const saidOf = (row: Row) => {
    if (row.kind === "generated") return {};
    if (row.kind === "file") {
      const { status } = row.file;
      const viewed = isViewed(row.file);
      const seen = viewed ? "Viewed" : isChanged(row.file) ? "Changed since you viewed it" : "Not viewed";
      const change = `${status.charAt(0).toUpperCase()}${status.slice(1)}`;
      return say(viewed, marksInWords(marksOf([row.file])), change, seen, titleOf(row.file));
    }
    const files = filesIn(row);
    const seen = files.filter(isViewed).length;
    const checked = seen === files.length || (seen > 0 && "mixed");
    return say(checked, row.open ? "" : marksInWords(marksOf(files)), `${seen} of ${files.length} viewed`);
  };
  return (
    <div
      className="kd-tree-row"
      data-kind={row.kind}
      data-at={at}
      data-here={marked || undefined}
      role="treeitem"
      tabIndex={stop ? 0 : -1}
      aria-labelledby={id}
      {...saidOf(row)}
      aria-level={row.depth + 1}
      aria-posinset={place}
      aria-setsize={of}
      aria-expanded={row.kind === "file" ? undefined : row.open}
      aria-current={marked || undefined}
      data-branch={branch !== undefined || undefined}
      style={{ "--at": at, "--depth": row.depth, "--branch": branch } as CSSProperties}
    >
      {row.kind === "file" ? file(row.file) : holder(row)}
    </div>
  );
});

/**
 * A review's files as a file explorer shows them (boards FT-session and FT-folders), the same in a session's review and
 * a pull request's: one flat list of rows of one height, each as far in as its depth says. The list follows the file
 * in view, and the arrow keys walk it without moving the diffs. Only the rows in sight are drawn, with the one Tab stops
 * at and the first file, which the filter's ↓ goes to.
 */
export function FileTree(props: Props) {
  const { rows, here, asked = null, ...each } = props;
  const branch = branchOf(rows, here);
  const list = useRef<HTMLDivElement>(null);
  const at = rowOf(rows, here);
  const part = useDrawn(list, rows);
  useKeptInSight(list, rows, at, here);
  const places = useMemo(() => placesOf(rows), [rows]);
  const named = useId();
  const { stop, keys } = useTreeFocus({ list, rows, at, here, folds: each.query === "", asked }, (step, row) => {
    if (row.kind === "file") (step === "mark" ? each.onToggleViewed : each.onPick)(row.file);
    else if (step === "turn") each.onTurn(row);
    // The generated files aren't counted, so they have no mark of their own.
    else if (row.kind !== "generated") markAll(each, row);
  });
  const firstFile = rows.findIndex((row) => row.kind === "file");
  return (
    <>
      <ScrolledPath rows={rows} list={list} />
      {/* The mark is the list's own, at its row's place, so it can glide from one row to the next. */}
      <div
        ref={list}
        className="kd-tree"
        data-marked={at >= 0 || undefined}
        role="tree"
        aria-label="Files"
        style={{ "--here": at, "--rows": rows.length } as CSSProperties}
        {...keys}
      >
        {rows.map(
          (row, i) =>
            ((i >= part.from && i < part.to) || i === stop || i === firstFile) && (
              <TreeRow
                key={row.id}
                {...each}
                row={row}
                at={i}
                id={`${named}-${i}`}
                place={places[i]?.place}
                of={places[i]?.of}
                marked={i === at}
                stop={i === stop}
                branch={branch && i >= branch.from && i <= branch.to ? branch.depth : undefined}
              />
            ),
        )}
      </div>
    </>
  );
}
