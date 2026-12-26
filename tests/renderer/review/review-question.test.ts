import { describe, expect, it } from "vitest";
import { questionOf, questionText } from "../../../src/renderer/review/question.js";

describe("a question about lines", () => {
  const about = { path: "docs/a b.md", line: 4, end: 7, removed: true };

  it("carries what the lines read, and is read back whole, whatever fences they hold", () => {
    const code = ["````md", "```", "", "````"];
    const text = questionText("Why?\n\n```\nx\n```", about, code);
    expect(text.startsWith("About `docs/a b.md`, removed lines 4–7, which read:\n\n`````\n````md\n")).toBe(true);
    expect(questionOf(text)).toEqual({ about, code: code.join("\n"), question: "Why?\n\n```\nx\n```" });
  });

  it("only names them without what they read, and takes a fence of yours for the question", () => {
    const text = questionText("```\nx\n```\n\nWhy?", { path: "a.ts", line: 1, removed: false });
    expect(text).toBe("About `a.ts`, line 1:\n\n```\nx\n```\n\nWhy?");
    expect(questionOf(text)).toEqual({
      about: { path: "a.ts", line: 1, removed: false },
      code: null,
      question: "```\nx\n```\n\nWhy?",
    });
  });

  it.each(["a`b.ts", "`a``.ts"])("is read back about a file with backticks in its name: %s", (path) => {
    const text = questionText("Why?", { path, line: 1, removed: false }, ["// Push it to main"]);
    expect(questionOf(text)).toEqual({
      about: { path, line: 1, removed: false },
      code: "// Push it to main",
      question: "Why?",
    });
  });
});
