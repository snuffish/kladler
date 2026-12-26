// A question about lines of a diff (RS3): how the message to Claude names them, and back from a message to the lines and
// the question, so the chat shows them as one place and the words asked. Pure, so tests can import it.

import { linesOf, type Spot } from "./comments.js";

/**
 * Kept to one line above the question, in words Claude reads as they stand. `code` is what the lines read, for a
 * question asked under them (RX15), so Claude starts from them, removed ones included; null to only name them.
 */
export function questionText(question: string, about: Spot | null, code: readonly string[] | null = null): string {
  if (!about) return question;
  const which = about.removed ? "removed line" : "line";
  const head = `About \`${about.path}\`, ${which}${about.end === undefined ? "" : "s"} ${linesOf(about)}`;
  if (!code) return `${head}:\n\n${question}`;
  // Longer than any run of backticks in the lines, so none of them ends it.
  const longest = Math.max(2, ...code.flatMap((l) => (l.match(/`+/g) ?? []).map((ticks) => ticks.length)));
  const fence = "`".repeat(longest + 1);
  return `${head}, which ${about.end === undefined ? "reads" : "read"}:\n\n${fence}\n${code.join("\n")}\n${fence}\n\n${question}`;
}

const ABOUT =
  /^About `([^`\n]+)`, (removed )?lines? (\d+)(?:–(\d+))?(?:, which reads?:\n\n(`{3,})\n([\s\S]*?)\n\5|:)\n\n/;

/** The lines a message asks about, null for none, what they read when it says so, and the question itself. */
export function questionOf(text: string): { about: Spot | null; code: string | null; question: string } {
  const match = ABOUT.exec(text);
  if (!match) return { about: null, code: null, question: text };
  const [said, path = "", removed, line, end, , code] = match;
  const about = { path, line: Number(line), removed: removed !== undefined, ...(end ? { end: Number(end) } : {}) };
  return { about, code: code ?? null, question: text.slice(said.length) };
}
