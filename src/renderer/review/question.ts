// A question about lines of a diff (RS3): how the message to Claude names them, and back from a message to the lines and
// the question, so the chat shows them as one place and the words asked. Pure, so tests can import it.

import { askedLines, pathInTicks, ticksAround } from "@moonvane/core/asked-lines";
import { linesOf, type Spot } from "./comments.js";

/**
 * Kept to one line above the question, in words Claude reads as they stand. `code` is what the lines read, for a
 * question asked under them (RX15), so Claude starts from them, removed ones included; null to only name them.
 */
export function questionText(question: string, about: Spot | null, code: readonly string[] | null = null): string {
  if (!about) return question;
  const which = about.removed ? "removed line" : "line";
  const head = `About ${pathInTicks(about.path)}, ${which}${about.end === undefined ? "" : "s"} ${linesOf(about)}`;
  if (!code) return `${head}:\n\n${question}`;
  const fence = ticksAround(code.join("\n"), 3);
  return `${head}, which ${about.end === undefined ? "reads" : "read"}:\n\n${fence}\n${code.join("\n")}\n${fence}\n\n${question}`;
}

/** The lines a message asks about, null for none, what they read when it says so, and the question itself. */
export function questionOf(text: string): { about: Spot | null; code: string | null; question: string } {
  const asked = askedLines(text);
  if (!asked) return { about: null, code: null, question: text };
  const { code, question, ...about } = asked;
  return { about, code, question };
}
