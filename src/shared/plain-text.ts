/**
 * A stored message as the preview shows it: plain text, with the Markdown marks a reply is written in taken out
 * (fences, headings, emphasis, inline code, link targets, quote marks), so `**bold**` reads as bold's words.
 */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^[ \t]*(```|~~~).*$\n?/gm, "")
    .replace(/^[ \t]{0,3}(#{1,6}|>)[ \t]?/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[^\w*])[*_](?=\S)([^*_\n]*?\S)[*_](?![\w*])/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .trim();
}

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

/** Where the segmenter ends a sentence and a reader doesn't: inside an address, and after an abbreviation. */
const GOES_ON = /\S$|\b(?:e\.g|i\.e|vs|cf)\.\s*$/i;

/** The first sentence of plain text. */
export function firstSentence(text: string): string {
  let first = "";
  for (const { segment } of sentences.segment(text)) {
    first += segment;
    if (!GOES_ON.test(first)) break;
  }
  return first.trim();
}
