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

const HEAD = "^About `([^`\\n]+)`, (removed )?lines? (\\d+)(?:–(\\d+))?";
const ABOUT = new RegExp(`${HEAD}(?:, which reads?:\\n\\n(\`{3,})\\n([\\s\\S]*?)\\n\\5|:)\\n\\n`);
/** The same on one line, as Claude Code names a session by its first message, and cut short where that is long. */
const NAMED = new RegExp(`${HEAD}(?:, which reads?:\\s+(\`{3,})\\s[\\s\\S]*?\\s\\5\\s|:\\s)`);

/** The lines `text` asks about and the question; null for any other message. */
export function askedLines(text: string): AskedLines | null {
  const match = ABOUT.exec(text);
  if (!match) return null;
  const [said, path = "", removed, line, end, , code] = match;
  return {
    path,
    line: Number(line),
    ...(end ? { end: Number(end) } : {}),
    removed: removed !== undefined,
    code: code ?? null,
    question: text.slice(said.length),
  };
}

/** A session's name without the lines its first message asks about: the question, or where Claude Code cut it, the place. */
export function withoutLines(name: string): string {
  const question = name.replace(NAMED, "").trim();
  if (question !== name.trim()) return question;
  const [cut, path = "", , line, end] = new RegExp(`${HEAD}(?=, which read)`).exec(name) ?? [];
  return cut ? `A question about ${path.split("/").at(-1)} ${line}${end ? `–${end}` : ""}` : name;
}
