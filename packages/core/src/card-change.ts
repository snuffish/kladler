// What an Edit, a MultiEdit or a Write would do to its file, as the lines of a diff for the approval card: Claude Code
// asks before it makes the change, so nothing else shows it yet.

import { readFileSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { ApprovalChange, ChangeLine } from "./protocol.js";

/** Past this many pairs of lines a change is shown as all of the old and then all of the new. */
const MOST_PAIRS = 4_000_000;

/** A file bigger than this isn't read for a card. */
const MOST_BYTES = 5_000_000;

type Swap = { old: string; new: string; all: boolean };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function swapOf(v: unknown): Swap | null {
  if (!isObj(v) || typeof v.old_string !== "string" || typeof v.new_string !== "string") return null;
  return { old: v.old_string, new: v.new_string, all: v.replace_all === true };
}

function swapsOf(tool: string, input: Record<string, unknown>): Swap[] | null {
  const all = tool === "MultiEdit" && Array.isArray(input.edits) ? input.edits.map(swapOf) : [swapOf(input)];
  return all.length > 0 && all.every((s) => s !== null) ? all : null;
}

/** The file's text; null when there is none, undefined when it can't be read. Nobody has allowed anything yet. */
function textOf(file: string): string | null | undefined {
  try {
    // A pipe or a device would never end.
    const about = statSync(file);
    return about.isFile() && about.size <= MOST_BYTES ? readFileSync(file, "utf8") : undefined;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

/** `text` with the swaps made one after another; null when one of them isn't in it. */
function swapped(text: string, swaps: readonly Swap[]): string | null {
  let now = text;
  for (const s of swaps) {
    if (s.old === "" ? now !== "" : !now.includes(s.old)) return null;
    // Taking out a whole line, Claude Code takes the end of it too.
    const old = s.new === "" && !s.old.endsWith("\n") && now.includes(`${s.old}\n`) ? `${s.old}\n` : s.old;
    // As functions: `$&` in the new text is Claude's own.
    now = s.all ? now.replaceAll(old, () => s.new) : now.replace(old, () => s.new);
  }
  return now;
}

const withLf = (text: string) => text.replaceAll("\r\n", "\n");
const linesOf = (text: string) => (text === "" ? [] : text.split("\n"));

type FileLine = { kind: "same" | "del" | "add"; text: string; n: number };

const linesAt = (kind: FileLine["kind"], lines: string[], from: number): FileLine[] =>
  lines.map((text, i) => ({ kind, text, n: from + i + 1 }));

/** `a` turned into `b`, both from line `from` on: what goes and what comes, between the lines both have. */
function between(a: string[], b: string[], from: number): FileLine[] {
  if (a.length * b.length > MOST_PAIRS) return [...linesAt("del", a, from), ...linesAt("add", b, from)];
  const width = b.length + 1;
  // The length of the longest common run of lines from (i, j) on.
  const len = new Int32Array((a.length + 1) * width);
  const at = (i: number, j: number) => len[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const out: FileLine[] = [];
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(...linesAt("same", b.slice(j, j + 1), from + j));
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) out.push(...linesAt("del", a.slice(i, ++i), from + i - 1));
    else out.push(...linesAt("add", b.slice(j, ++j), from + j - 1));
  }
  return [...out, ...linesAt("del", a.slice(i), from + i), ...linesAt("add", b.slice(j), from + j)];
}

/** The lines of both, in order, `n` being the line's number in the file: the old one for a line that goes. */
function diffed(before: string[], after: string[]): FileLine[] {
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < most - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const from = after.length - tail;
  return [
    ...linesAt("same", after.slice(0, head), 0),
    ...between(before.slice(head, before.length - tail), after.slice(head, from), head),
    ...linesAt("same", after.slice(from), from),
  ];
}

/** Only the changed lines and the one beside them, with a gap where more of the file is left out between two changes. */
function shown(lines: FileLine[]): ChangeLine[] {
  const isNear = (i: number) => [i - 1, i, i + 1].some((k) => lines[k] !== undefined && lines[k].kind !== "same");
  const out: ChangeLine[] = [];
  let last = -1;
  for (const [i, line] of lines.entries()) {
    if (!isNear(i)) continue;
    if (out.length > 0 && last !== i - 1) out.push({ kind: "gap" });
    out.push(line);
    last = i;
  }
  return out;
}

const withoutNumbers = (lines: FileLine[]): ChangeLine[] => lines.map(({ n: _, ...line }) => line);

/** Both as lines; a last newline that both have is no line of its own. */
function both(was: string, now: string): ChangeLine[] {
  const ends = [was, now].every((t) => t === "" || t.endsWith("\n"));
  const [before, after] = ends ? [was.replace(/\n$/, ""), now.replace(/\n$/, "")] : [was, now];
  return shown(diffed(linesOf(before), linesOf(after)));
}

type Changed = Pick<ApprovalChange, "lines" | "endings">;

/** What a Write of `content` changes in a file with the text `was`, as `textOf` has it. */
function written(was: string | null | undefined, content: string): Changed {
  const now = withLf(content);
  // One that can't be read is there all the same: what would stand in it, and no word of what goes.
  if (was === undefined) return { lines: withoutNumbers(linesAt("add", linesOf(now), 0)) };
  const lines = both(withLf(was ?? ""), now);
  const crlf = [was ?? "", content].map((t) => t.includes("\r\n"));
  const differ = was?.includes("\n") && now.includes("\n") && crlf[0] !== crlf[1];
  return { lines, ...(differ && { endings: crlf[1] ? "CRLF" : "LF" }) };
}

function edited(file: string | null | undefined, swaps: Swap[]): Changed {
  const was = withLf(file ?? "");
  const now = file === undefined ? null : swapped(was, swaps);
  if (now !== null) return { lines: both(was, now) };
  // Claude Code finds some text that isn't there letter by letter, so what it asks for is shown as it is.
  const each = swaps.map((s) => withoutNumbers(diffed(linesOf(s.old), linesOf(s.new))));
  return { lines: each.flatMap((l, i) => (i === 0 ? l : [{ kind: "gap" as const }, ...l])) };
}

/** What the call would change, in full; null for a call that changes no text file, or whose input isn't as expected. */
export function changeOf(tool: string, input: Record<string, unknown>, cwd: string): ApprovalChange | null {
  const { file_path: file, content } = input;
  if (typeof file !== "string") return null;
  const write = tool === "Write" && typeof content === "string" ? content : null;
  const swaps = tool === "Edit" || tool === "MultiEdit" ? swapsOf(tool, input) : null;
  if (write === null && !swaps) return null;
  const from = relative(cwd, resolve(cwd, file));
  const path = from.startsWith("..") || isAbsolute(from) ? file : from.replaceAll("\\", "/");
  // On Windows, reading a path on another computer signs you in there.
  const was = /^[\\/]{2}/.test(file) ? undefined : textOf(resolve(cwd, file));
  return { path, isNew: was === null, ...(write === null ? edited(was, swaps ?? []) : written(was, write)) };
}
