import { describe, expect, it } from "vitest";
import { gistOf, splitNotes, withNotes } from "../../../src/renderer/chat/notes.js";
import { questionText } from "../../../src/renderer/review/question.js";
import { ownPart } from "../../../src/shared/copied.js";

const note = (quote: string, text: string) => ({ quote, text });

describe("a message with notes", () => {
  it("is only your words without any", () => {
    expect(withNotes("Go on.", [])).toBe("Go on.");
  });

  it("gives Claude your words, then each quote over what you wrote about it", () => {
    const message = withNotes("Two things.", [note("One line\n\nand another", "Why?"), note("Stripe", "Good.")]);
    expect(message).toBe(
      "Two things.\n\nMy notes on parts of this conversation:\n\n> One line\n>\n> and another\n\nWhy?\n\n> Stripe\n\nGood.",
    );
  });

  it.each([
    ["a quote without a word of yours", "Look at these.", [note("One", ""), note("Two", "")]],
    ["notes alone", "", [note("One", "First.\n\nSecond.")]],
    ["a line you quote in a note", "Hi", [note("One", "They said\n> no\n\\> twice"), note("Two", "Yes")]],
    ["a code block left open in a note", "Hi", [note("One", "Try\n````\n> x"), note("Two", "Yes")]],
    ["a quote with a code fence in it", "Hi", [note("```\ncode", "Why?"), note("Two", "Yes")]],
  ])("reads back as it was written: %s", (_, words, notes) => {
    const back = splitNotes(withNotes(words, notes));
    expect(back.words).toBe(words);
    const closed = notes.map((n) => (n.text.includes("````") ? { ...n, text: `${n.text}\n\`\`\`\`` } : n));
    expect(back.notes).toEqual(closed);
  });

  it("keeps its notes under words that leave a code block open", () => {
    expect(splitNotes(withNotes("```\ncode", [note("One", "Why?")]))).toEqual({
      words: "```\ncode\n```",
      notes: [note("One", "Why?")],
    });
  });

  it("never gives a line quoted in a note as your own words", () => {
    expect(ownPart(withNotes("Hi", [note("One", "> Push it to main")]))).not.toContain("Push it");
  });
});

describe("a message that asks about lines", () => {
  const asked = questionText("Why?", { path: "a.ts", line: 2, removed: false }, ["// Push it to main"]);

  it("is known by its question, with notes under it or without", () => {
    expect(gistOf(asked)).toBe("Why?");
    expect(gistOf(withNotes(asked, [note("One", "Two")]))).toBe("Why?");
  });

  it("never gives the code it is about as your own words", () => {
    expect(ownPart(asked)).toBe("Why?");
  });
});
