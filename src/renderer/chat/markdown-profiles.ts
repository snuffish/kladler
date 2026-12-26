// The Markdown the chat reads, as TanStack Markdown parse options. The same rules as vc's shared/markdown/profiles.ts,
// which goes with vc's page in 0d5: `allowHtml` is never set, so raw HTML stays escaped text and
// executable link and image URLs are dropped; heading ids are off, so Claude's text can't collide with the app's ids.

import type { BlockNode, InlineNode, MarkdownDocument, MarkdownExtension, ParseOptions } from "@tanstack/markdown";
import { streamingMarkdownExtension } from "@tanstack/markdown/extensions/streaming";
import { parseMarkdown } from "@tanstack/markdown/parser";

/**
 * Claude's text, while it streams and after: each update parses the whole text again, and the streaming extension
 * only drops a half-written trailing block. A leading `---` is a thematic break, not frontmatter.
 */
export const REPLY: Readonly<ParseOptions> = Object.freeze({
  extensions: [streamingMarkdownExtension()],
  frontmatter: false,
  headingIds: false,
});

/** A Markdown file shown in the code preview: a leading `---` block is its frontmatter, kept raw. */
export const FILE: Readonly<ParseOptions> = Object.freeze({ frontmatter: true, headingIds: false });

export function parseFile(source: string): MarkdownDocument {
  return parseMarkdown(source, FILE);
}

/** The named entities Azure DevOps comments use; the parser leaves every entity as literal text. */
const ENTITIES: Record<string, string> = { nbsp: "\u00a0", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The shortcodes Azure Pipelines and teammates write; any other stays as typed. */
const EMOJI: Record<string, string> = {
  heavy_check_mark: "✔️",
  white_check_mark: "✅",
  x: "❌",
  heavy_multiplication_x: "✖️",
  warning: "⚠️",
  information_source: "ℹ️",
  exclamation: "❗",
  question: "❓",
  bulb: "💡",
  rocket: "🚀",
  tada: "🎉",
  thumbsup: "👍",
  "+1": "👍",
  thumbsdown: "👎",
  "-1": "👎",
  red_circle: "🔴",
  green_circle: "🟢",
  yellow_circle: "🟡",
};

function codePoint(n: number, raw: string): string {
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : raw;
}

/** Text as a reader sees it: `&nbsp;`, `&#39;` and `:warning:` turned into the characters they stand for. */
export function commentText(text: string): string {
  return text
    .replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (raw, dec, hex, name) => {
      if (dec) return codePoint(Number.parseInt(dec, 10), raw);
      if (hex) return codePoint(Number.parseInt(hex, 16), raw);
      return ENTITIES[name] ?? raw;
    })
    .replace(/:([a-z0-9_+-]+):/g, (raw, name: string) => EMOJI[name] ?? raw);
}

const DETAILS_OPEN = /^\s*<details>\s*(?:<summary>(.*?)<\/summary>)?\s*$/i;
const SUMMARY = /^\s*<summary>(.*?)<\/summary>\s*$/i;
const DETAILS_CLOSE = /^\s*<\/details>\s*$/i;

/** The `<summary>` on the first line that isn't blank from `at`, and the line after it; none leaves `at` as it is. */
function summaryAfter(lines: string[], at: number): { title: string | undefined; at: number } {
  let next = at;
  while (next < lines.length && (lines[next] ?? "").trim() === "") next++;
  const summary = SUMMARY.exec(lines[next] ?? "");
  return summary ? { title: summary[1], at: next + 1 } : { title: undefined, at };
}

/**
 * The lines inside a `<details>` from `at` to its own `</details>`, and the line after that. An unclosed one runs to
 * the end, as a browser reads it.
 */
function detailsBody(lines: string[], at: number): { body: string[]; end: number } {
  const body: string[] = [];
  let depth = 1;
  for (let i = at; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (DETAILS_OPEN.test(line)) depth++;
    if (DETAILS_CLOSE.test(line) && --depth === 0) return { body, end: i + 1 };
    body.push(line);
  }
  return { body, end: lines.length };
}

/**
 * Azure DevOps comments as their bots write them: `<details>` and `<summary>` on lines of their own fold, entities
 * and shortcodes read as characters, `<br>` breaks the line. Other HTML stays text, as in the chat.
 */
const devopsComment: MarkdownExtension = {
  name: "devops-comment",
  inlineParser: {
    markers: "*_",
    parse({ source, index }) {
      const ch = source[index];
      let end = index;
      while (source[end] === ch) end++;
      if (/\s/.test(source[index - 1] ?? "") && /\s/.test(source[end] ?? "")) {
        return { node: { type: "text", value: source.slice(index, end) }, length: end - index };
      }
      return undefined;
    },
  },
  parseBlock({ lines, index, parseBlocks, consume }) {
    const open = DETAILS_OPEN.exec(lines[index] ?? "");
    if (!open) return undefined;
    const head = open[1] === undefined ? summaryAfter(lines, index + 1) : { title: open[1], at: index + 1 };
    const { body, end } = detailsBody(lines, head.at);
    consume(end - index);
    return {
      type: "callout",
      kind: "details",
      title: commentText((head.title ?? "").trim()) || "Details",
      open: false,
      children: parseBlocks(body.join("\n")),
    };
  },
  // Without allowHtml the parser leaves `<br>` inside the text.
  transformInline: (nodes) =>
    nodes.flatMap((node): InlineNode[] =>
      node.type === "text"
        ? node.value
            .split(/<br\s*\/?>/i)
            .flatMap((part, i): InlineNode[] => [
              ...(i > 0 ? [{ type: "break" } as const] : []),
              { type: "text", value: commentText(part) },
            ])
        : [node],
    ),
};

/**
 * A comment on a pull request. Images are dropped (their alt text stays), so a comment can't load anything from the
 * network into the window.
 */
export const COMMENT: Readonly<ParseOptions> = Object.freeze({
  extensions: [devopsComment],
  frontmatter: false,
  headingIds: false,
  urlTransform: (_url: string, kind: "link" | "image", safe: string) => (kind === "image" ? null : safe),
});

/** A comment whose images are kept, for a caller that draws them itself and loads nothing from their addresses. */
export const COMMENT_WITH_PICTURES: Readonly<ParseOptions> = Object.freeze({
  extensions: [devopsComment],
  frontmatter: false,
  headingIds: false,
});

function inlineText(nodes: InlineNode[]): string {
  return nodes
    .map((n) => {
      if (n.type === "text" || n.type === "inlineCode") return n.value;
      if (n.type === "image") return n.alt;
      if (n.type === "break") return " ";
      return "children" in n ? inlineText(n.children) : "";
    })
    .join("");
}

function blockText(node: BlockNode): string[] {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return [inlineText(node.children)];
    case "code":
      return [node.value];
    case "list":
      return node.items.flatMap((item) => item.children.flatMap(blockText));
    case "table":
      return [node.header, ...node.rows].map((row) => row.map((cell) => inlineText(cell.children)).join(" "));
    case "callout":
      return [node.title, ...node.children.flatMap(blockText)];
    case "blockquote":
    case "component":
      return node.children.flatMap(blockText);
    default:
      return [];
  }
}

/**
 * A comment's lines as a reader sees them, without its marks: a paragraph is one line however its source wraps, and so
 * is a point of a list, a row of a table and each line of a block of code.
 */
export function commentLines(source: string): string[] {
  return parseMarkdown(source, COMMENT)
    .children.flatMap((block) => (block.type === "code" ? block.value.split("\n") : blockText(block)))
    .flatMap((line) => line.replace(/\s+/g, " ").trim() || []);
}

const RESULT_MAX = 100;

/** A paragraph ends at the first blank line, so the rest of a reply, which can be long, isn't parsed. */
const opening = (source: string) => parseMarkdown(source.trimStart().split(/\n[ \t]*\n/, 1)[0] ?? "", REPLY).children;

/** What a reply opens with, up to its first blank line, as plain text on one line. */
export function openingText(source: string): string {
  return opening(source).flatMap(blockText).join(" ").replace(/\s+/g, " ").trim();
}

/**
 * The sentence a reply opens with as plain text, where it is short enough to title its turn. One that ends in a colon
 * introduces what follows, so it stays there.
 */
export function openingResult(source: string): string | null {
  const first = opening(source)[0];
  if (first?.type !== "paragraph") return null;
  const text = inlineText(first.children).trim();
  return text.length > 0 && text.length <= RESULT_MAX && !text.endsWith(":") ? text : null;
}

/** A comment as one line of plain text, for a list row that shows its start: no Markdown marks or folds. */
export function commentPreview(source: string): string {
  return parseMarkdown(source, COMMENT).children.flatMap(blockText).join(" ").replace(/\s+/g, " ").trim();
}
