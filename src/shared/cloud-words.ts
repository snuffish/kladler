// The first sentence of what Claude says from a cloud session, which names it in a line (plan CF13). `cloudHeadline` has
// the rest.

import { firstSentence, plainText } from "./plain-text.js";

const HEADING = /^\s{0,3}#{1,6}\s/;
/** A line of a list, a table, a quote or a block of code, or a picture, which says little on its own. */
const IN_BLOCK = /^\s*(?:!\[|[-*+]\s|\d+[.)]\s|\||>|```|~~~)/;

export const onOneLine = (markdown: string) => plainText(markdown).replace(/\s+/g, " ");

/** The lines `text` opens with that are a sentence or more: up to a blank line, or to a block right under them. */
export function openingOf(text: string): string {
  const [first = "", ...lines] = text.trim().split("\n");
  if (HEADING.test(first)) return first;
  if (IN_BLOCK.test(first)) return "";
  const end = lines.findIndex((l) => l.trim() === "" || IN_BLOCK.test(l) || HEADING.test(l));
  return [first, ...lines.slice(0, end === -1 ? undefined : end)].join("\n");
}

/** The first sentence of `text` as plain text; null where it opens with something else. */
export const firstWords = (text: string): string | null => firstSentence(onOneLine(openingOf(text))) || null;
