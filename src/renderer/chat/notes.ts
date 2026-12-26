// Notes on parts of the conversation, attached to a message (plan QT). Claude gets them as Markdown under the message's
// own words and a line that says what they are: what is quoted in `> ` lines, then what you wrote about it. Pure.

import { askedLines } from "@moonvane/core/asked-lines";
import { NOTES } from "../../shared/copied.js";
import { closed, openAfterEach } from "./fences.js";
import { fileName, splitFiles } from "./files.js";
import type { Place } from "./quoting.js";

export interface Note {
  /** What you selected in the conversation. */
  quote: string;
  /** What you wrote about it. */
  text: string;
}

/** A note that waits in the message box, and where its quote stands. */
export interface AttachedNote extends Note {
  id: string;
  place: Place;
}

/** A quoted line, as `withNotes` writes it. */
const QUOTED = /^ {0,3}>(?: (.*))?$/;

/** What you wrote in a note, where a line you quote yourself doesn't start the next note. */
function noteText(text: string): string {
  const lines = closed(text).split("\n");
  const inFence = openAfterEach(lines);
  return lines.map((line, i) => (inFence[i] ? line : line.replace(/^( {0,3})(\\*>)/, "$1\\$2"))).join("\n");
}

/** What a message says first: its own words, or those of its first note, or the name of its first file. */
export function gistOf(message: string): string {
  const { words: said, notes } = splitNotes(askedLines(message)?.question ?? message);
  const { words, files } = splitFiles(said);
  const [file] = files;
  return words || notes[0]?.text || notes[0]?.quote || (file ? fileName(file) : "");
}

/** The message Claude gets: your words, then the notes. `splitNotes` reads it back. */
export function withNotes(words: string, notes: readonly Note[]): string {
  if (notes.length === 0) return words;
  const parts = notes.flatMap(({ quote, text }) => [
    quote
      .split("\n")
      .map((line) => `> ${line}`.trimEnd())
      .join("\n"),
    noteText(text),
  ]);
  return [closed(words), NOTES, ...parts].filter((part) => part.trim()).join("\n\n");
}

/** A sent message's own words, and the notes attached to them. A quote you typed yourself is among your words. */
export function splitNotes(message: string): { words: string; notes: Note[] } {
  const all = message.split("\n");
  const inWords = openAfterEach(all);
  const at = all.findIndex((line, i) => line === NOTES && !inWords[i]);
  if (at < 0) return { words: message, notes: [] };
  const lines = all.slice(at + 1);
  const inFence = openAfterEach(lines);
  const found: { quote: string[]; text: string[] }[] = [];
  let quoting = false;
  lines.forEach((line, i) => {
    const quoted = inFence[i] ? null : QUOTED.exec(line);
    if (quoted && !quoting) found.push({ quote: [], text: [] });
    quoting = quoted !== null;
    if (quoted) found.at(-1)?.quote.push(quoted[1] ?? "");
    else found.at(-1)?.text.push(inFence[i] ? line : line.replace(/^( {0,3})\\(\\*>)/, "$1$2"));
  });
  const whole = (part: string[]) => part.join("\n").trim();
  return { words: whole(all.slice(0, at)), notes: found.map((n) => ({ quote: whole(n.quote), text: whole(n.text) })) };
}
