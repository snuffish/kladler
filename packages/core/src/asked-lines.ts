// A question about lines of a diff, as the message Claude gets says it (`src/renderer/review/question.ts` writes it): one
// line that names them, their code in a fence when it goes with them, then the question. Pure.

export interface AskedLines {
  path: string;
  line: number;
  /** The last of several. */
  end?: number;
  /** The lines are the diff's old ones. */
  removed: boolean;
  /** What the lines read, null when the message only names them. */
  code: string | null;
  question: string;
}

const HEAD =
  "^About (?:`(?<path>[^`\\n]+)`|(?<ticks>``+) (?<ticked>[^\\n]+?) \\k<ticks>), (?<removed>removed )?lines? (?<line>\\d+)(?:–(?<end>\\d+))?";
const ABOUT = new RegExp(`${HEAD}(?:, which reads?:\\n\\n(?<fence>\`{3,})\\n(?<code>[\\s\\S]*?)\\n\\k<fence>|:)\\n\\n`);
/** The same on one line, as Claude Code names a session by its first message, and cut short where that is long. */
const NAMED = new RegExp(`${HEAD}(?:, which reads?:\\s+(?<fence>\`{3,})\\s[\\s\\S]*?\\s\\k<fence>\\s|:\\s)`);
const CUT = new RegExp(`${HEAD}, which read`);

/** A run of backticks longer than any in `text`, so none of them ends what it stands around. */
export const ticksAround = (text: string, least: number): string =>
  "`".repeat(Math.max(least - 1, ...(text.match(/`+/g) ?? []).map((ticks) => ticks.length)) + 1);

/** A path as `askedLines` reads it back, whatever backticks its name has. */
export function pathInTicks(path: string): string {
  const ticks = ticksAround(path, 1);
  return ticks === "`" ? `\`${path}\`` : `${ticks} ${path} ${ticks}`;
}

/** The lines `text` asks about and the question; null for any other message. */
export function askedLines(text: string): AskedLines | null {
  const match = ABOUT.exec(text);
  if (!match?.groups) return null;
  const { path, ticked, removed, line, end, code } = match.groups;
  return {
    path: path ?? ticked ?? "",
    line: Number(line),
    ...(end ? { end: Number(end) } : {}),
    removed: removed !== undefined,
    code: code ?? null,
    question: text.slice(match[0].length),
  };
}

/** A session's name without the lines its first message asks about: the question, or where Claude Code cut it, the place. */
export function withoutLines(name: string): string {
  const question = name.replace(NAMED, "").trim();
  if (question !== name.trim()) return question;
  const cut = CUT.exec(name)?.groups;
  if (!cut) return name;
  const file = (cut.path ?? cut.ticked ?? "").split("/").at(-1);
  return `A question about ${file} ${cut.line}${cut.end ? `–${cut.end}` : ""}`;
}
