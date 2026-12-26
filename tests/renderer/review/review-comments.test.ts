import { describe, expect, it } from "vitest";
import { movedTo, reviewMessage, suggestionBlock, suggestionOf } from "../../../src/renderer/review/comments.js";

describe("reviewMessage", () => {
  it("asks for changes with each comment under its file and line", () => {
    expect(
      reviewMessage("changes", "This turn", [
        { path: "src/a.ts", line: 12, removed: false, text: "Name this for what it holds. " },
        { path: "src/b.ts", line: 3, removed: true, text: "Keep this check." },
      ]),
    ).toBe(
      "I reviewed your changes (This turn). Please make these changes:\n\n" +
        "- `src/a.ts:12`: Name this for what it holds.\n" +
        "- `src/b.ts:3` (removed line): Keep this check.",
    );
  });

  it("names a range by its first and last line", () => {
    expect(
      reviewMessage("changes", "This turn", [
        { path: "src/a.ts", line: 21, end: 23, removed: false, text: "Pull this out." },
        { path: "src/b.ts", line: 3, end: 4, removed: true, text: "Keep these." },
      ]),
    ).toBe(
      "I reviewed your changes (This turn). Please make these changes:\n\n" +
        "- `src/a.ts:21–23`: Pull this out.\n" +
        "- `src/b.ts:3–4` (removed lines): Keep these.",
    );
  });

  it("quotes the code a comment on part of its lines is about", () => {
    const at = { path: "src/a.ts", line: 4, text: "Why?" };
    expect(
      reviewMessage("changes", "This turn", [
        { ...at, removed: true, part: { from: 3, to: 9, text: "filter" } },
        { ...at, end: 5, removed: false, part: { from: 3, to: 2, text: "filter:\n #" } },
        { ...at, removed: false, part: { from: 0, to: 5, text: "```ts" } },
      ]),
    ).toBe(
      "I reviewed your changes (This turn). Please make these changes:\n\n" +
        "- `src/a.ts:4` (removed line), on `filter`: Why?\n" +
        "- `src/a.ts:4–5`, on the code below: Why?\n\n  ```\n  filter:\n   #\n  ```\n" +
        "- `src/a.ts:4`, on the code below: Why?\n\n  ````\n  ```ts\n  ````\n\n" +
        "The line numbers are from the diff I read. Where the code has moved since, go by the code.",
    );
  });

  it("quotes a whole line, so Claude finds it once it has moved, and no blank one", () => {
    const at = { path: "src/a.ts", text: "Delete this line." };
    expect(
      reviewMessage("changes", "This turn", [
        { ...at, line: 8, removed: false, before: ["  // two"] },
        { ...at, line: 9, end: 10, removed: true, before: ["  if (x) {", "    y();"] },
        { ...at, line: 11, removed: false, before: ["  "] },
      ]),
    ).toBe(
      "I reviewed your changes (This turn). Please make these changes:\n\n" +
        "- `src/a.ts:8`, on `// two`: Delete this line.\n" +
        "- `src/a.ts:9–10` (removed lines), on the code below: Delete this line.\n\n  ```\n    if (x) {\n      y();\n  ```\n" +
        "- `src/a.ts:11`: Delete this line.\n\n" +
        "The line numbers are from the diff I read. Where the code has moved since, go by the code.",
    );
  });

  it("quotes the two ends of a long range", () => {
    const before = Array.from({ length: 300 }, (_, i) => `line ${i + 1}`);
    const said = reviewMessage("changes", "This turn", [
      { path: "src/a.ts", line: 1, end: 300, removed: false, before, text: "Split this up." },
    ]);
    expect(said).toContain("  line 5\n  …\n  line 296\n");
    expect(said).not.toContain("line 6\n");
  });

  it("approves alone, or with notes", () => {
    expect(reviewMessage("approve", "Whole session", [])).toBe(
      "I reviewed your changes (Whole session) and approve them.",
    );
    expect(reviewMessage("approve", "Whole session", [{ path: "a.md", line: 1, removed: false, text: "Nice." }])).toBe(
      "I reviewed your changes (Whole session) and approve them.\n\nA few notes:\n\n- `a.md:1`: Nice.",
    );
  });
});

describe("suggested changes (RX17)", () => {
  it("reads the block Azure DevOps applies back out of a comment, with the words around it", () => {
    const text = `One loop does it:\n${suggestionBlock(["for (const v of verbs) add(v);", ""])}\nThen drop the rest.`;
    expect(suggestionOf(text)).toEqual({
      prose: "One loop does it:\n\nThen drop the rest.",
      after: ["for (const v of verbs) add(v);", ""],
    });
    expect(suggestionOf("Wrapped by a browser:\r\n```suggestion\r\nx\r\n```")?.after).toEqual(["x"]);
    expect(suggestionOf("```suggestion\n```")).toEqual({ prose: "", after: [] });
    expect(suggestionOf("```ts\nx\n```")).toBeNull();
  });

  it("tells Claude a suggested change as the lines before and after", () => {
    const text = `Register them in a loop.\n${suggestionBlock(["for (const v of verbs) add(v);"])}`;
    expect(
      reviewMessage("changes", "This turn", [
        { path: "src/a.ts", line: 21, end: 22, removed: false, text, before: ["add(scan);", "add(report);"] },
      ]),
    ).toBe(
      "I reviewed your changes (This turn). Please make these changes:\n\n" +
        "- `src/a.ts:21–22`: Register them in a loop.\n\n" +
        "  Before:\n  ```\n  add(scan);\n  add(report);\n  ```\n" +
        "  After:\n  ```\n  for (const v of verbs) add(v);\n  ```\n\n" +
        "The line numbers are from the diff I read. Where the code has moved since, go by the code.",
    );
  });
});

describe("movedTo (SS2)", () => {
  const draft = { path: "a.ts", line: 3, end: 4, removed: false, text: "Why?", before: ["x", "y"] };

  it("follows the lines to the nearest place that has them all, and stays when they are gone", () => {
    expect(movedTo(draft, ["x", "y", "", "", "x", "", "x", "y"])).toMatchObject({ line: 1, end: 2 });
    expect(movedTo(draft, ["a", "b", "x", "y"])).toBe(draft);
    expect(movedTo(draft, ["x", "", "y"])).toBe(draft);
    expect(movedTo({ ...draft, removed: true }, ["x", "y"])).toMatchObject({ line: 3, end: 4 });
  });
});
