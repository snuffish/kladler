// Claude's question or result from a cloud session, as its view and its card in Needs you show it (plan CF13): its first
// sentence over the rest, which stays in the Markdown it was written in.

import type { Said } from "../../main/cloud/cloud-pull.js";
import { firstWords, onOneLine, openingOf } from "../../shared/cloud-words.js";

/** A headline longer than this fills the view, so the words stand under it instead. */
const TITLE_MAX = 160;
/** A link or a picture, whose address plain text leaves out. */
const LINK = /\]\(/;

/** The headline over what Claude said, and the Markdown under it. */
export function cloudHeadline({ what, text }: Pick<Said, "what" | "text">): { title: string; rest: string } {
  const all = text.trim();
  const title = firstWords(all);
  if (title === null || title.length > TITLE_MAX)
    return { title: what === "asks" ? "Claude waits for you." : "Claude is done.", rest: all };
  const opening = openingOf(all);
  const words = onOneLine(opening);
  // Where the sentence ends in the Markdown: with the marks around it closed, it reads as the sentence does.
  const ends = [...opening.matchAll(/\s/g)].map((m) => m.index).find((at) => onOneLine(opening.slice(0, at)) === title);
  // The headline has no link to press, so the sentence stands under it too where it has one.
  if (LINK.test(title === words || ends === undefined ? opening : opening.slice(0, ends))) return { title, rest: all };
  // Marks that go on past it can't be cut in two, so what they are around is plain from there.
  const more = title === words ? "" : ends === undefined ? words.slice(title.length) : opening.slice(ends);
  return { title, rest: [more.trim(), all.slice(opening.length).trim()].filter(Boolean).join("\n\n") };
}
