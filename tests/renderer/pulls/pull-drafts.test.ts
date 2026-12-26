// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  type PullDraft,
  putAway,
  readDrafts,
  readSettles,
  readUnsure,
  writeDrafts,
  writeSettles,
} from "../../../src/renderer/pulls/drafts.js";

const PULL = "shop/r1/7";
const draft: PullDraft = { path: "cart.ts", line: 3, removed: false, text: "Why?", head: "c1" };

beforeEach(() => localStorage.clear());

describe("the drafts kept in the page's storage", () => {
  it("leaves out what isn't a draft or a thread's state, and keeps the rest", () => {
    const { line: _line, ...lineless } = draft;
    const drafts = [null, 7, "x", lineless, { ...draft, end: 2 }, { ...draft, thread: "4" }, draft];
    localStorage.setItem("kladler.pullDrafts", JSON.stringify({ [PULL]: drafts, "shop/r1/8": "x" }));
    expect(readDrafts(PULL)).toEqual([draft]);
    expect(readDrafts("shop/r1/8")).toEqual([]);

    const settle = { thread: 4, status: "fixed" };
    const settles = [null, 7, { thread: "4", status: "fixed" }, { thread: 4, status: "closed" }, settle];
    localStorage.setItem("kladler.pullSettles", JSON.stringify({ [PULL]: settles }));
    expect(readSettles(PULL)).toEqual([settle]);
  });

  it.each(["null", "7"])(
    "says the drafts can't be read when the storage holds %s, and doesn't write over it",
    (held) => {
      localStorage.setItem("kladler.pullDrafts", held);
      expect(() => readDrafts(PULL)).toThrow("What was saved isn't a list for each review");
      expect(() => writeDrafts(PULL, [draft])).toThrow("What was saved isn't a list for each review");
      expect(localStorage.getItem("kladler.pullDrafts")).toBe(held);
    },
  );
});

it("puts away what a post sent before MoonVane closed, each once, and keeps the rest with what is unsure", () => {
  const part = { ...draft, line: 5, part: { from: 0, to: 4, text: "cart" } };
  const later = { ...draft, line: 9 };
  writeDrafts(PULL, [draft, draft, part, later]);
  writeDrafts("shop/r1/8", [draft]);
  writeSettles(PULL, [
    { thread: 1, status: "fixed" },
    { thread: 2, status: "wontFix" },
  ]);
  const comment = { path: "cart.ts", line: 3, removed: false, text: "Why?" };
  putAway([
    {
      pull: { organization: "shop", repositoryId: "r1", id: 7 },
      comments: [comment, { ...comment, line: 5, part: { from: 0, to: 4 } }],
      settles: [{ thread: 1, status: "fixed" }],
      unsure: "Comment 3 of 4 may have been posted.",
    },
  ]);
  expect(readDrafts(PULL)).toEqual([draft, later]);
  expect(readSettles(PULL)).toEqual([{ thread: 2, status: "wontFix" }]);
  expect(readUnsure(PULL)).toBe("Comment 3 of 4 may have been posted.");
  expect(readDrafts("shop/r1/8")).toEqual([draft]);
  expect(readUnsure("shop/r1/8")).toBeNull();
});
