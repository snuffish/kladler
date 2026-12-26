// The Review tab's line comments (plan step 6c): drafts only the user sees until Approve or Request changes sends them
// to the session as one message.

/** The code a comment is about, when that isn't its lines whole: from a character of its first line up to one of its last. */
export type Part = { from: number; to: number; text: string };

/**
 * Where a comment goes: a file's line, on the new side unless the line was removed, or with `end` every line from
 * `line` to `end` on that side. With `part`, only the selected code in them (RX20).
 */
export type Spot = { path: string; line: number; end?: number; removed: boolean; part?: Part };

/** `at` without its part: the lines whole. */
export const wholeLines = <T extends Spot>({ part: _, ...lines }: T): Omit<T, "part"> => lines;

/**
 * A comment on a line of a file, or on a range of them. `before` holds the lines it was written on, whole: Claude finds
 * them by it once they have moved (SS2), and a suggested change (RX17) reads as before and after without the file.
 */
export type DraftComment = Spot & { text: string; before?: string[] };

/**
 * `d` where the lines it was written on stand in the file now, `lines`: the nearest place that has them all. It stays
 * where it is when they are gone, and names them to Claude all the same.
 */
export function movedTo<D extends DraftComment>(d: D, lines: readonly string[]): D {
  const { before } = d;
  if (d.removed || !before || before.length === 0) return d;
  const isAt = (at: number) => before.every((text, i) => lines[at - 1 + i] === text);
  const places = lines.flatMap((_, i) => (isAt(i + 1) ? [i + 1] : []));
  const [first, ...more] = places;
  if (first === undefined) return d;
  const line = more.reduce((best, at) => (Math.abs(at - d.line) < Math.abs(best - d.line) ? at : best), first);
  if (line === d.line) return d;
  return { ...d, line, ...(d.end !== undefined && { end: d.end + line - d.line }) };
}

/** How many comments are on each file, by its path; one on the whole pull request is on none. */
export function commentsByFile(comments: readonly { path: string | null }[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const { path } of comments) if (path) counts.set(path, (counts.get(path) ?? 0) + 1);
  return counts;
}

/** The line a comment shows under, as Azure DevOps shows a thread: the last one it covers. */
export const lastLine = (at: { line: number; end?: number }): number => at.end ?? at.line;

/** A comment's line number, or its range's: `21–23`. */
export const linesOf = (at: { line: number; end?: number }): string =>
  at.end === undefined ? `${at.line}` : `${at.line}–${at.end}`;

/** What tells a comment's place in its file from another's: its lines, side and selected code. */
export const placeKey = (at: { line: number; end?: number; removed: boolean; part?: Part }): string =>
  `${at.removed} ${linesOf(at)} ${at.part ? `${at.part.from}–${at.part.to}` : ""}`;

/** Whether a stored draft's `end` is one: absent, or a line after its first. */
const isEnd = (end: unknown, line: number): boolean => end === undefined || (typeof end === "number" && end > line);

/** Whether a stored draft's `part` is one: absent, or its characters and text. */
function isPart(part: unknown): boolean {
  if (part === undefined) return true;
  if (typeof part !== "object" || part === null) return false;
  const p = part as Record<string, unknown>;
  return typeof p.from === "number" && typeof p.to === "number" && typeof p.text === "string";
}

/** Whether a stored draft's `before` is one: absent, or the lines as text. */
const isBefore = (before: unknown): boolean =>
  before === undefined || (Array.isArray(before) && before.every((l) => typeof l === "string"));

/** Whether what the page's storage held is a draft comment. */
export function isDraftComment(v: unknown): v is DraftComment {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.path === "string" &&
    typeof d.line === "number" &&
    isEnd(d.end, d.line) &&
    typeof d.removed === "boolean" &&
    typeof d.text === "string" &&
    isPart(d.part) &&
    isBefore(d.before)
  );
}

/**
 * A suggested change, as Azure DevOps writes one from its light bulb and offers the author to apply: the lines that
 * replace the commented ones, in a `suggestion` fence.
 */
export const suggestionBlock = (lines: readonly string[]): string =>
  `\`\`\`suggestion\n${lines.map((l) => `${l}\n`).join("")}\`\`\``;

const SUGGESTION = /^```suggestion[ \t]*\n([\s\S]*?)^```[ \t]*$/m;

/** A comment's text without its suggestion block, and the block's lines; null when it holds no block. */
export function suggestionOf(text: string): { prose: string; after: string[] } | null {
  // Azure DevOps keeps the line ends a browser sent, which may be \r\n.
  const plain = text.replace(/\r\n/g, "\n");
  const block = SUGGESTION.exec(plain);
  if (!block) return null;
  const body = block[1] ?? "";
  const prose = `${plain.slice(0, block.index)}${plain.slice(block.index + block[0].length)}`.trim();
  return { prose, after: body === "" ? [] : body.replace(/\n$/, "").split("\n") };
}

/** A suggested change for Claude, which can't apply Azure DevOps' block: the lines as they are and as they should be. */
function beforeAndAfter(before: readonly string[], after: readonly string[]): string {
  const fence = (lines: readonly string[]) => ["  ```", ...lines.map((l) => `  ${l}`), "  ```"].join("\n");
  return `\n\n  Before:\n${fence(before)}\n  After:\n${fence(after)}`;
}

/** The code a comment is about, for Claude: on the comment's own line, or fenced under it when that can't hold it. */
function aboutCode(text: string, said: string): string {
  if (!/[`\n]/.test(text)) return `, on \`${text}\`: ${said}`;
  // Longer than any run of backticks in the code, so none of them ends it.
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length));
  const fence = "`".repeat(longest + 1);
  const code = [fence, ...text.split("\n"), fence].map((l) => `  ${l}`).join("\n");
  return `, on the code below: ${said}\n\n${code}`;
}

export type Verdict = "approve" | "changes";

/** How many lines of a long range are quoted at each end: enough to find it, and the message has a length limit. */
const ENDS = 5;

/** The code to quote with a comment: what was selected, or its lines whole; null for blank ones, which name no place. */
function codeOf({ part, before = [] }: DraftComment): string | null {
  const lines = before.length > 2 * ENDS + 1 ? [...before.slice(0, ENDS), "…", ...before.slice(-ENDS)] : before;
  const text = part?.text ?? (lines.length === 1 ? lines[0]?.trim() : lines.join("\n")) ?? "";
  return text.trim() === "" ? null : text;
}

/** Claude may have edited a file since it was read here, and then the numbers point at other lines. */
const GO_BY_CODE = "The line numbers are from the diff I read. Where the code has moved since, go by the code.";

/** One comment for Claude, under its file and line. */
function noteOf(d: DraftComment): string {
  const at = `- \`${d.path}:${linesOf(d)}\``;
  const suggested = d.before && !d.removed ? suggestionOf(d.text) : null;
  if (suggested && d.before)
    return `${at}${suggested.prose ? `: ${suggested.prose}` : ""}${beforeAndAfter(d.before, suggested.after)}`;
  const removed = d.removed ? ` (removed ${d.end === undefined ? "line" : "lines"})` : "";
  const code = codeOf(d);
  const said = d.text.trim();
  return `${at}${removed}${code === null ? `: ${said}` : aboutCode(code, said)}`;
}

/** The one message a review sends: the verdict, then each comment under its file and line, in file order. */
export function reviewMessage(verdict: Verdict, scope: string, drafts: readonly DraftComment[]): string {
  const head =
    verdict === "approve"
      ? `I reviewed your changes (${scope}) and approve them.${drafts.length > 0 ? "\n\nA few notes:" : ""}`
      : `I reviewed your changes (${scope}). Please make these changes:`;
  if (drafts.length === 0) return head;
  const goByCode = drafts.some((d) => codeOf(d) !== null) ? [GO_BY_CODE] : [];
  return [head, drafts.map(noteOf).join("\n"), ...goByCode].join("\n\n");
}
