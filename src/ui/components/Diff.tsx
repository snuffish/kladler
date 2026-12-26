import type { CSSProperties, ReactNode } from "react";
import { CutName, fileNameCut } from "./CutName.js";
import { FileCounts } from "./FileCounts.js";
import { Spark } from "./Spark.js";
import { StatusRing } from "./StatusRing.js";

export type CodeRole =
  | "keyword"
  | "function"
  | "type"
  | "attr"
  | "string"
  | "number"
  | "operator"
  | "property"
  | "parameter"
  | "tag"
  | "punct"
  | "comment"
  | "doc";

/** One syntax-coloured token; `inside` says it is in a comment or a string, whatever its role. */
export function Code({
  kind,
  inside,
  children,
}: {
  kind: CodeRole;
  inside?: "comment" | "string" | undefined;
  children: string;
}) {
  return (
    <span className="kd-code" data-kind={kind} data-inside={inside}>
      {children}
    </span>
  );
}

interface DiffLineProps {
  kind: "add" | "del" | "ctx";
  oldNo?: number | undefined;
  newNo?: number | undefined;
  /** The line is in a file that is all added or all removed: its bar and gutter mark it, not a row tint. */
  wholeFile?: boolean;
  children: ReactNode;
}

/** On what holds a file's diff lines: room for the longest number among them, up to `last`, so their code lines up. */
export function numbersTo(last: number): CSSProperties {
  return last > 999 ? ({ "--gutter-number": `${String(last).length}ch` } as CSSProperties) : {};
}

/**
 * A 20px mono row. Its numbers and sign are drawn by the CSS, not text, so the cursor and a selection never go into them;
 * it also says added and removed in words for screen readers, not only by colour.
 */
export function DiffLine({ kind, oldNo, newNo, wholeFile, children }: DiffLineProps) {
  return (
    <div
      className="kd-diff-line"
      data-kind={kind}
      data-whole-file={wholeFile || undefined}
      data-old={oldNo}
      data-new={newNo}
    >
      <code className="kd-diff-code">{children}</code>
    </div>
  );
}

interface FileRowProps {
  /** The id of what the row shows beside its ring, which names the row in a tree. */
  id?: string;
  status: "added" | "deleted" | "modified" | "renamed";
  name: string;
  /** The places in the name of the letters the list's filter found. */
  found?: ReadonlySet<number> | undefined;
  /** What a renamed file was called. */
  oldName?: string | undefined;
  /** The whole path, for the ring's name. */
  path: string;
  /** What the row says on hover: the path, and where the file came from or why it is read here. */
  title: string;
  adds: number;
  dels: number;
  viewed: boolean;
  /** The file changed after it was marked viewed. */
  changed: boolean;
  /** Claude suggests a comment on the file. */
  suggested?: boolean | undefined;
  /** How many comments are on it: your drafts, and the threads still open. */
  comments: number;
  onToggleViewed: () => void;
  /** A click on the row, beside its ring: go to the file in the diffs. */
  onPick: () => void;
}

/** A modified file has no letter: most are, so it would say nothing. */
const LETTER = { added: "A", deleted: "D", modified: "", renamed: "R" } as const;

/**
 * A viewed checkbox, seen as a status ring: a file's, or one for all the files in a folder or a chapter, which is
 * `partly` ticked while some of them are viewed. Tab passes it, as it does a file's name: V on the row ticks it.
 */
export function ViewedRing(props: {
  label: string;
  title: string;
  state: "idle" | "waiting" | "done";
  partly?: boolean;
  size: 12 | 14;
  onToggle: () => void;
}) {
  const { label, title, state, partly = false, size, onToggle } = props;
  return (
    <span className="kd-file-viewed" data-state={state}>
      <input
        // A press takes the half tick off, so it is put back on every draw.
        ref={(box) => {
          if (box) box.indeterminate = partly;
        }}
        type="checkbox"
        tabIndex={-1}
        aria-label={label}
        title={`${title} · V`}
        checked={state === "done"}
        onChange={onToggle}
      />
      <StatusRing state={state} size={size} />
    </span>
  );
}

type Marks = { suggested: boolean; comments: number };

/** `FileMarks` in words, "" for none. */
export function marksInWords({ suggested, comments }: Marks): string {
  const talk = comments === 1 ? "1 comment" : `${comments} comments`;
  return [suggested && "Claude suggests a comment", comments > 0 && talk].filter(Boolean).join(", ");
}

/**
 * What is on a file or in a folder: Claude's Spark when it suggests a comment, and how many comments there are. The row
 * it is in says it in words.
 */
export function FileMarks(marks: Marks) {
  const { suggested, comments } = marks;
  const says = marksInWords(marks);
  if (says === "") return null;
  return (
    // Without a number it has no text, and its title would become part of the row's name.
    <span className="kd-file-marks" title={says} aria-hidden={comments === 0 || undefined}>
      {suggested && <Spark size={12} />}
      {comments > 0 && (
        <span className="kd-file-talk">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2.5 3h11v8H7.5l-3 2.5V11h-2z" />
          </svg>
          {comments}
        </span>
      )}
    </span>
  );
}

/** One file of a review's list: its viewed ring, its name, then in columns at the right what is on it and how it changed. */
export function FileRow(props: FileRowProps) {
  const { status, name, found, oldName, path, title, adds, dels, viewed, changed, suggested = false, comments } = props;
  const { id, onToggleViewed, onPick } = props;
  return (
    <div className="kd-file" data-status={status} data-viewed={viewed || undefined}>
      <ViewedRing
        label={`Viewed ${path}`}
        title={viewed ? "Viewed" : changed ? "Changed since you viewed it" : "Not viewed"}
        state={viewed ? "done" : changed ? "waiting" : "idle"}
        size={12}
        onToggle={onToggleViewed}
      />
      <button type="button" id={id} className="kd-file-go" tabIndex={-1} title={title} onClick={onPick}>
        <CutName
          name={name}
          cut={fileNameCut(name)}
          found={found}
          after={oldName && <span className="kd-file-from">← {oldName}</span>}
        />
        <FileMarks suggested={suggested} comments={comments} />
        <FileCounts adds={adds} dels={dels} />
        <span className="kd-file-status" title={status} aria-hidden={LETTER[status] === "" || undefined}>
          {LETTER[status]}
        </span>
      </button>
    </div>
  );
}
