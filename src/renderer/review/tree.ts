// A review's file tree (plan FT1): files in folders as a file explorer shows them, and the flat rows its list draws.

import type { FileDiff } from "@moonvane/core";
import type { SessionDiff } from "../../shared/ipc.js";
import { isGenerated } from "./generated.js";
import { groupsOf } from "./whose.js";

/** A folder: `name` is what its row says, `path` the whole folder with its slash. */
export type Folder = { path: string; name: string; inside: (Folder | FileDiff)[] };

/**
 * Files as a file explorer shows them: in each folder its folders, then its files, both by name, or with `given` both
 * where their first file comes. A folder that holds nothing but one folder shares its row, so `src/payments` is one
 * step and not two.
 */
function folderTree(files: FileDiff[], given: boolean, path = "", name = ""): Folder {
  // By name, a folder's with its slash: one can replace a file of its name.
  const under = new Map<string, FileDiff[]>();
  for (const f of files) {
    const slash = f.path.indexOf("/", path.length);
    const child = f.path.slice(path.length, slash < 0 ? undefined : slash + 1);
    const same = under.get(child);
    if (same) same.push(f);
    else under.set(child, [f]);
  }
  const isFolder = (child: string) => child.endsWith("/");
  const children = [...under];
  if (!given) children.sort(([a], [b]) => Number(isFolder(b)) - Number(isFolder(a)) || a.localeCompare(b, "en"));
  const inside = children.flatMap(([child, held]): (Folder | FileDiff)[] => {
    if (!isFolder(child)) return held;
    const folder = folderTree(held, given, `${path}${child}`, child.slice(0, -1));
    const [only, ...others] = folder.inside;
    const passes = only && "inside" in only && others.length === 0;
    return [passes ? { ...only, name: `${folder.name}/${only.name}` } : folder];
  });
  return { path, name, inside };
}

/** A chapter of Claude's first read, as far as the list shows it. */
export type ListChapter = { title: string; minutes: number; paths: string[] };

/** A row of the list. `id` names it while the files change; `depth` is how many rows hold it. */
export type Row = { id: string; depth: number } & (
  | { kind: "file"; file: FileDiff }
  | { kind: "folder"; folder: Folder; open: boolean }
  /** One of Claude's chapters, `at` its place among them, with the files shown of it. */
  | { kind: "chapter"; at: number; chapter: ListChapter; files: FileDiff[]; open: boolean }
  | { kind: "generated"; files: FileDiff[]; open: boolean }
  /** The files of this session, or of the others in its folder. */
  | { kind: "whose"; title: string; files: FileDiff[]; open: boolean }
);
export type Holder = Exclude<Row, { kind: "file" }>;

export const chapterName = ({ at, chapter }: Extract<Row, { kind: "chapter" }>) => `${at + 1} · ${chapter.title}`;

/** The files in a folder, however deep. */
const inFolder = (folder: Folder): FileDiff[] =>
  folder.inside.flatMap((entry) => ("inside" in entry ? inFolder(entry) : [entry]));
const inRow = (row: Holder) => (row.kind === "folder" ? inFolder(row.folder) : row.files);

const GENERATED = "generated files";

/**
 * Which rows are open. Folders start open and the generated files folded; `turned` holds the ones, by id, that you turned
 * from that. Of the chapters the one `at` is open, or the first with files while it has none; none is at null.
 */
export type Folds = { turned: ReadonlySet<string>; at: number | null };

/** `turned` after a press on the row. */
export function turn(turned: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(turned);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** `turned` with every folder of these files folded, or every one open. What else is in it stays: another order's rows. */
export function turnAll(
  turned: ReadonlySet<string>,
  fold: boolean,
  files: FileDiff[],
  chapters: readonly ListChapter[] | null,
): ReadonlySet<string> {
  const next = new Set(turned);
  for (const row of rowsOf(files, chapters, null)) {
    if (row.kind !== "folder") continue;
    if (fold) next.add(row.id);
    else next.delete(row.id);
  }
  return next;
}

/**
 * The list's rows from its top: the folders and files, then the generated ones under a row of their own. In Claude's
 * suggested order (`chapters`, none when its read has none) its chapters come first, and the files are in the order
 * they are given. What a folded row holds is left out; without `folds` every row is open. The files `hides` says yes to
 * have no row, nor has what holds only those; the other rows stay as they are, so what you folded stays folded. Where
 * sessions share a folder, all of that stands under whose the files are.
 */
export function rowsOf(
  files: SessionDiff[],
  chapters: readonly ListChapter[] | null,
  folds: Folds | null,
  hides: (f: FileDiff) => boolean = () => false,
): Row[] {
  const groups = groupsOf(files);
  if (!groups) return rowsIn(files, chapters, folds, hides);
  return groups.flatMap(({ whose, title, files }): Row[] => {
    const left = files.filter((f) => !hides(f));
    if (left.length === 0) return [];
    const within = `${whose}: `;
    const open = folds?.turned.has(within) !== true;
    const turned = [...(folds?.turned ?? [])]
      .filter((id) => id.startsWith(within))
      .map((id) => id.slice(within.length));
    const inside = open ? rowsIn(files, chapters, folds && { ...folds, turned: new Set(turned) }, hides) : [];
    return [
      { kind: "whose", id: within, depth: 0, title, files: left, open },
      ...inside.map((row) => ({ ...row, id: `${within}${row.id}`, depth: row.depth + 1 })),
    ];
  });
}

function rowsIn(
  files: FileDiff[],
  chapters: readonly ListChapter[] | null,
  folds: Folds | null,
  hides: (f: FileDiff) => boolean,
): Row[] {
  const rows: Row[] = [];
  const someLeft = (held: FileDiff[]) => held.some((f) => !hides(f));
  const turned = (id: string) => folds?.turned.has(id) === true;
  const add = (folder: Folder, within: string, depth: number) => {
    for (const entry of folder.inside) {
      const id = `${within}${entry.path}`;
      if (!("inside" in entry)) {
        if (!hides(entry)) rows.push({ kind: "file", id, depth, file: entry });
        continue;
      }
      if (!someLeft(inFolder(entry))) continue;
      const open = !turned(id);
      rows.push({ kind: "folder", id, depth, folder: entry, open });
      if (open) add(entry, within, depth + 1);
    }
  };
  const toRead = files.filter((f) => !isGenerated(f));
  const every = (chapters ?? []).flatMap((chapter, at) => {
    const paths = new Set(chapter.paths);
    const inside = toRead.filter((f) => paths.has(f.path));
    return inside.length === 0 ? [] : [{ at, chapter, files: inside }];
  });
  const holds = every.filter((c) => someLeft(c.files));
  const current = folds?.at === null ? null : (holds.find((c) => c.at === folds?.at) ?? holds[0]);
  for (const c of holds) {
    const id = `chapter ${c.at}`;
    const open = folds === null || c === current;
    rows.push({ kind: "chapter", id, depth: 0, ...c, open });
    if (open) add(folderTree(c.files, true), `${id}: `, 1);
  }
  const inChapters = new Set(every.flatMap((c) => c.files));
  const loose = toRead.filter((f) => !inChapters.has(f));
  add(folderTree(loose, chapters !== null), "", 0);
  const generated = files.filter(isGenerated);
  if (someLeft(generated)) {
    const open = folds === null || turned(GENERATED);
    rows.push({ kind: "generated", id: GENERATED, depth: 0, files: generated.filter((f) => !hides(f)), open });
    if (open) add(folderTree(generated, false), `${GENERATED}: `, 1);
  }
  return rows;
}

/** What each row holds of all the `files`, also of those a filter keeps out of the list. */
export function filesUnder(files: FileDiff[], chapters: readonly ListChapter[] | null): (row: Holder) => FileDiff[] {
  const held = new Map(
    rowsOf(files, chapters, null).flatMap((row) => (row.kind === "file" ? [] : [[row.id, inRow(row)] as const])),
  );
  return (row) => held.get(row.id) ?? inRow(row);
}

/**
 * The rows beside the file at `path` in the row that holds it, and what those hold: from its first to its last, and
 * their depth. Null while the list doesn't show the file, or nothing holds it.
 */
export function branchOf(rows: readonly Row[], path: string | undefined) {
  const at = rows.findIndex((row) => row.kind === "file" && row.file.path === path);
  const depth = rows[at]?.depth ?? 0;
  if (depth === 0) return null;
  const from = rows.findLastIndex((row, i) => i < at && row.depth < depth) + 1;
  const after = rows.findIndex((row, i) => i > at && row.depth < depth);
  return { from, to: (after < 0 ? rows.length : after) - 1, depth };
}

/** The files from the top of the list to its foot, folded or not: the order of the diffs. */
export const inListOrder = (files: FileDiff[], chapters: readonly ListChapter[] | null): FileDiff[] =>
  rowsOf(files, chapters, null).flatMap((row) => (row.kind === "file" ? [row.file] : []));
