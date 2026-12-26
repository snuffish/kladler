// What a session started from a work item gets to read (plan DO10, board start): the item's text as parts that home
// lists, each of which can be taken away.

import type { RichText, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { type ContextPart, PICTURE } from "./message.js";

/** Elements that stand on lines of their own. */
const BLOCKS = new Set(["DIV", "P", "LI", "UL", "OL", "TABLE", "PRE", "BLOCKQUOTE", "H1", "H2", "H3", "H4"]);
const LEFT_OUT = new Set(["SCRIPT", "STYLE"]);
/** Where a block begins or ends: two that meet are one new line, unlike two `<br>`. */
const EDGE = "\u2029";
/** A table's row is one line, whatever its cells hold. */
const CELL_LINES = /[\n\u2029]+/g;

/** A picture's place in the text: Claude gets its description, not the picture. */
const pictureMark = (alt: string) => (alt.trim() ? `${PICTURE}: ${alt.trim()}]` : `${PICTURE}]`);

function linesOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/[ \t\r\n]+/g, " ");
  if (LEFT_OUT.has(node.nodeName)) return "";
  if (node.nodeName === "BR") return "\n";
  if (node instanceof HTMLImageElement) return pictureMark(node.alt);
  if (node.nodeName === "PRE") return `${EDGE}${node.textContent ?? ""}${EDGE}`;
  if (node.nodeName === "TR")
    return `${EDGE}${[...(node as Element).children].map((c) => linesOf(c).replace(CELL_LINES, " ").trim()).join(" | ")}${EDGE}`;
  const text = [...node.childNodes].map(linesOf).join("");
  if (!BLOCKS.has(node.nodeName)) return text;
  return `${EDGE}${node.nodeName === "LI" ? "- " : ""}${text}${EDGE}`;
}

/** Text from Azure DevOps without its HTML; Markdown stays as it is but for its pictures. Parsed apart from the page, so nothing in it runs. */
export function plainText({ format, text }: RichText): string {
  if (format === "markdown")
    return text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => pictureMark(alt))
      .replace(/<img\b[^>]*>/gi, pictureMark(""))
      .trim();
  return linesOf(new DOMParser().parseFromString(text, "text/html").body)
    .replace(/ *\u2029[\u2029 ]*/g, "\n")
    .replaceAll("\u00a0", " ")
    .replace(/ +$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** What was written, under a heading of its own; none when nothing was. */
const section = (heading: string, text: RichText | null) => (text ? `${heading}:\n${plainText(text)}` : null);
const textOf = (...parts: (string | null)[]) => parts.filter((p) => p !== null).join("\n\n");

/** What of an item is written: "description", "acceptance criteria". */
function written(item: WorkItemDetails): string[] {
  return [
    ...(item.description ? ["description"] : []),
    ...(item.steps ? ["steps to see it"] : []),
    ...(item.criteria ? ["acceptance criteria"] : []),
  ];
}

const itemText = (item: WorkItemDetails, commentsWithheld = false) =>
  textOf(
    `#${item.id} ${item.title}\n${item.type}, ${item.state}`,
    section("Description", item.description),
    section("Steps to see it", item.steps),
    section("Acceptance criteria", item.criteria),
    commentsWithheld
      ? "Comments under this item were left out because Discussions is turned off in Settings; do not assume nothing was written under it."
      : null,
  );

function discussionOf({ comments }: WorkItemDetails): ContextPart[] {
  if (!Array.isArray(comments)) return [];
  const last = comments.at(-1);
  if (!last) return [];
  return [
    {
      kind: "discussion",
      name: "Discussion",
      detail: `${comments.length === 1 ? "1 comment" : `${comments.length} comments`}, the last by ${last.author.name}`,
      text: comments.map((c) => `${c.author.name}, ${c.created.slice(0, 10)}:\n${plainText(c.text)}`).join("\n\n"),
    },
  ];
}

/**
 * The parts for an item and, when it has one, its parent. `discussions` is Settings' say on whether Claude reads what
 * people wrote under an item.
 */
export function contextOf(item: WorkItemDetails, parent: WorkItemDetails | null, discussions: boolean): ContextPart[] {
  const own = written(item);
  const above = parent && written(parent);
  return [
    {
      kind: "item",
      name: item.type === "Bug" ? "The bug" : item.type === "Task" ? "The task" : "The item",
      detail: own.length > 0 ? `#${item.id} and its ${own.join(" and ")}` : `#${item.id}`,
      text: itemText(item, !discussions),
      type: item.type,
    },
    ...(parent && above
      ? [
          {
            kind: "parent" as const,
            name: "Its item",
            detail: above.length > 0 ? `#${parent.id}: ${above.join(" and ")}` : `#${parent.id} ${parent.title}`,
            text: itemText(parent),
            type: parent.type,
          },
        ]
      : []),
    ...(discussions ? discussionOf(item) : []),
    ...item.branches.map((branch) => ({
      kind: "branch" as const,
      name: "Branch",
      detail: branch,
      text: `The work so far is on the branch ${branch}.`,
    })),
    ...item.pulls.flatMap((p) =>
      "error" in p
        ? []
        : [
            {
              kind: "pull" as const,
              name: "Pull request",
              detail: `!${p.id} ${p.title}`,
              text: `Pull request !${p.id} ${p.title}, ${p.status}: ${p.url}`,
            },
          ],
    ),
  ];
}
