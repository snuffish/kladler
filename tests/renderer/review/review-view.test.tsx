// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { codeLine, commentOnLine, cursorLine, gutterOf, selectLines } from "../../helpers/code-lines.js";
import { markedCode, withHighlights } from "../../helpers/highlights.js";
import "../../helpers/setup-ui-sdk.js";
import { cursorRow, putCursor } from "../../../src/renderer/code/code-field.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";

afterEach(cleanup);

/** The session under review, and what its drafts and viewed files are kept under. */
const sid = "1";
const link = "9f2c41d7";
beforeEach(() => localStorage.clear());

const done = () => Promise.resolve();
const noSend = () => {};
const noLines = () => Promise.reject(new Error("no lines in this test"));
const noRevert = () => Promise.reject(new Error("no revert in this test"));
const noOpen = () => Promise.reject(new Error("Opening a file isn't part of this test"));
/** A file's Viewed box in the file list; its header in the diffs has one too. */
const listBox = async (path: string) =>
  within(await screen.findByRole("navigation", { name: "Changed files" })).getByRole<HTMLInputElement>("checkbox", {
    name: `Viewed ${path}`,
  });

const changed: FileDiff = {
  path: "src/a.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b1",
  hunks: [
    {
      oldStart: 4,
      oldLines: 2,
      newStart: 4,
      newLines: 2,
      section: "function a()",
      lines: [
        { kind: "context", text: "keep", old: 4, new: 4 },
        { kind: "del", text: "old line", old: 5 },
        { kind: "add", text: "new line", new: 5 },
      ],
    },
  ],
};
const renamed: FileDiff = {
  path: "b.ts",
  oldPath: "old-b.ts",
  status: "renamed",
  binary: false,
  added: 0,
  removed: 0,
  blob: null,
  hunks: [],
};

describe("commenting on several lines (RX12)", () => {
  type Line = FileDiff["hunks"][number]["lines"][number];
  const lines: Line[] = [
    { kind: "context", text: "keep", old: 20, new: 20 },
    { kind: "del", text: "old one", old: 21 },
    { kind: "del", text: "old two", old: 22 },
    { kind: "add", text: "new one", new: 21 },
    { kind: "add", text: "new two", new: 22 },
    { kind: "add", text: "new three", new: 23 },
  ];
  const longer: FileDiff = {
    ...changed,
    hunks: [{ oldStart: 20, oldLines: 3, newStart: 20, newLines: 4, section: "", lines }],
  };
  const start = async (send = noSend, file = longer, whole: () => Promise<string[]> = noLines) => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={whole}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={send}
        diff={() => Promise.resolve([file])}
        mac
      />,
    );
    return screen.findByRole("article", { name: "src/a.ts" });
  };
  // Syntax colours split a line's text, so it is found by its whole code.
  const code = (text: string) =>
    [...document.querySelectorAll<HTMLElement>(".kd-diff-code")].find((el) => el.textContent === text) as HTMLElement;
  const row = (text: string) => code(text).closest(".kd-review-row") as HTMLElement;
  const number = (text: string) => gutterOf(row(text));
  const picked = () => [...document.querySelectorAll("[data-range] .kd-diff-code")].map((el) => el.textContent);
  const drag = (from: string, over: string[]) => {
    fireEvent.mouseDown(number(from));
    for (const text of over) fireEvent.mouseOver(number(text));
  };
  /** Selects from a line to the start of another, as a triple click's selection ends, which leaves that one out. */
  const select = (from: string, before: string) => {
    const range = document.createRange();
    range.setStart(code(from), 0);
    range.setEnd(code(before), 0);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  };

  it("opens a box for the lines dragged over, up or down, and sends them as one range", async () => {
    const send = vi.fn();
    const file = await start(send);
    drag("new three", ["new two", "new one"]);
    expect(picked()).toEqual(["new one", "new two", "new three"]);
    fireEvent.mouseUp(window);
    const box = within(file).getByRole("textbox", { name: "Comment on src/a.ts lines 21–23" });
    // The box sits under the range's last line, and its lines stay marked while it is open.
    expect(row("new three").parentElement?.contains(box)).toBe(true);
    const card = box.closest<HTMLElement>(".kd-review-box") as HTMLElement;
    expect(card.querySelector("header")?.textContent).toBe("You · draft lines 21–23only you see it");
    // Adding it comes first, as on a comment Claude suggests.
    expect(
      within(card)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Add to my review⌘↵", "Suggestion⌘G", "CancelEsc"]);
    expect(picked()).toHaveLength(3);
    fireEvent.change(box, { target: { value: "Pull this out" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(picked()).toEqual([]);
    expect(row("new three").parentElement?.textContent).toContain("You · draft lines 21–23");
    fireEvent.click(screen.getByRole("button", { name: /^Request changes/ }));
    expect(send.mock.calls[0]?.[0]).toContain(
      "`src/a.ts:21–23`, on the code below: Pull this out\n\n  ```\n  new one\n  new two\n  new three\n  ```",
    );
  });

  it("comments on one line from a click on its number", async () => {
    await start();
    drag("new two", []);
    fireEvent.mouseUp(window);
    expect(screen.getByRole("textbox", { name: "Comment on src/a.ts line 22" })).toBeTruthy();
  });

  it("goes back to a comment half written instead of dropping it for another line", async () => {
    const file = await start();
    drag("new two", []);
    fireEvent.mouseUp(window);
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts line 22" });
    fireEvent.change(box, { target: { value: "Half a thou" } });
    file.focus();
    drag("new one", []);
    fireEvent.mouseUp(window);
    commentOnLine(23);
    select("new one", "new three");
    fireEvent.keyDown(file, { key: "c" });
    expect(screen.getByRole("textbox", { name: /^Comment on/ })).toBe(box);
    expect((box as HTMLTextAreaElement).value).toBe("Half a thou");
    expect(document.activeElement).toBe(box);
  });

  it("leaves a Control-click on a number to the line's menu", async () => {
    await start();
    fireEvent.mouseDown(number("new two"), { ctrlKey: true });
    expect(picked()).toEqual([]);
    fireEvent.mouseUp(window);
    expect(screen.queryByRole("textbox", { name: /^Comment on/ })).toBeNull();
  });

  it("moves the focus into the box when an empty one is open under the same line", async () => {
    await start();
    drag("new three", []);
    fireEvent.mouseUp(window);
    act(() => screen.getByRole("article", { name: "src/a.ts" }).focus());
    drag("new two", ["new three"]);
    fireEvent.mouseUp(window);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Comment on src/a.ts lines 22–23" }));
  });

  // Lines 21 and 22 (20 and 21 before) sit in a gap between two hunks.
  const apart: FileDiff = {
    ...changed,
    hunks: [
      {
        oldStart: 19,
        oldLines: 1,
        newStart: 19,
        newLines: 2,
        section: "",
        lines: [
          { kind: "del", text: "old top", old: 19 },
          { kind: "add", text: "top", new: 19 },
          { kind: "add", text: "top two", new: 20 },
        ],
      },
      {
        oldStart: 22,
        oldLines: 1,
        newStart: 23,
        newLines: 1,
        section: "",
        lines: [
          { kind: "del", text: "old foot", old: 22 },
          { kind: "add", text: "foot", new: 23 },
        ],
      },
    ],
  };
  const source = [...Array.from({ length: 18 }, () => ""), "top", "top two", "hidden one", "hidden two", "foot", "end"];

  it("opens the gap a range crosses, so every line it covers is marked", async () => {
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    onTestFinished(() => void delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView);
    const file = await start(noSend, apart, () => Promise.resolve(source));
    drag("top two", ["foot"]);
    fireEvent.mouseUp(window);
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts lines 20–23" });
    await vi.waitFor(() => expect(picked()).toEqual(["top two", "hidden one", "hidden two", "foot"]));
    expect(document.activeElement).toBe(box);
    // What opened pushed the box down, so it is brought back into view.
    expect(scrolled.mock.contexts).toEqual([box.closest(".kd-review-box")]);
    // Only the gap it crosses: the ones above and below stay closed.
    expect(within(file).getAllByRole("button", { name: /^Show / })).toHaveLength(2);
  });

  it("opens the gap a range of removed lines crosses", async () => {
    const send = vi.fn();
    await start(send, apart, () => Promise.resolve(source));
    drag("old top", ["old foot"]);
    fireEvent.mouseUp(window);
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts lines 19–22" });
    await vi.waitFor(() => expect(picked()).toEqual(["old top", "hidden one", "hidden two", "old foot"]));
    // Its message quotes the removed lines and those the diff hid, by the old side's numbers.
    fireEvent.change(box, { target: { value: "Keep these" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Request changes/ }));
    expect(send.mock.calls[0]?.[0]).toContain("  old top\n  hidden one\n  hidden two\n  old foot\n");
  });

  it("opens the gap a selection crosses when C comments on it", async () => {
    const file = await start(noSend, apart, () => Promise.resolve(source));
    select("top two", "foot");
    window.getSelection()?.getRangeAt(0).selectNodeContents(code("foot"));
    window.getSelection()?.getRangeAt(0).setStart(code("top two"), 0);
    fireEvent.keyDown(file, { key: "c" });
    await vi.waitFor(() => expect(picked()).toEqual(["top two", "hidden one", "hidden two", "foot"]));
  });

  it("opens no gap for a comment on one line", async () => {
    const lines = vi.fn(() => Promise.resolve(source));
    await start(noSend, apart, lines);
    drag("top two", []);
    fireEvent.mouseUp(window);
    expect(screen.getByRole("textbox", { name: "Comment on src/a.ts line 20" })).toBeTruthy();
    expect(lines).not.toHaveBeenCalled();
  });

  it("keeps a range on the side it started on", async () => {
    await start();
    drag("old one", ["old two", "new three"]);
    expect(picked()).toEqual(["old one", "old two"]);
    fireEvent.mouseUp(window);
    expect(screen.getByRole("textbox", { name: "Comment on src/a.ts lines 21–22" })).toBeTruthy();
    expect(picked()).toEqual(["old one", "old two"]);
  });

  it("comments on the lines selected with C: the new ones when an added line is among them", async () => {
    const file = await start();
    fireEvent.keyDown(file, { key: "c" });
    expect(screen.queryByRole("textbox", { name: /^Comment on/ })).toBeNull();
    select("old two", "new three");
    fireEvent.keyDown(file, { key: "c" });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Comment on src/a.ts lines 21–22" }), { key: "Escape" });
    select("old one", "new one");
    fireEvent.keyDown(file, { key: "c" });
    expect(screen.getByRole("textbox", { name: "Comment on src/a.ts lines 21–22" })).toBeTruthy();
    expect(picked()).toEqual(["old one", "old two"]);
  });

  describe("on part of the lines (RX20)", () => {
    /** The text node that holds a character of a line, and its place there: syntax colours split a line. */
    const at = (text: string, offset: number): [Node, number] => {
      const walk = document.createTreeWalker(code(text), NodeFilter.SHOW_TEXT);
      let left = offset;
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const { length } = node.textContent ?? "";
        if (left <= length) return [node, left];
        left -= length;
      }
      throw new Error(`"${text}" has no character ${offset}`);
    };
    const selectPart = (from: [string, number], to: [string, number]) => {
      const range = document.createRange();
      range.setStart(...at(...from));
      range.setEnd(...at(...to));
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      fireEvent.mouseUp(document);
    };
    const held = () => markedCode().held.join("|");
    const quiet = () => markedCode().quiet.join("|");
    const box = () => screen.getByRole("textbox", { name: /^Comment on/ });
    const add = (text: string) => {
      fireEvent.change(box(), { target: { value: text } });
      fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    };
    // Range has no layout in jsdom: what is selected is where the pane is.
    beforeEach(() => {
      withHighlights();
      Range.prototype.getClientRects = () => [new DOMRect(0, 0, 1, 0)] as unknown as DOMRectList;
    });
    // Colouring redraws a line, which drops a selection in it, so it comes first.
    const startColoured = async (...args: Parameters<typeof start>) => {
      const file = await start(...args);
      await waitFor(() => expect(file.querySelector(".kd-code")).toBeTruthy());
      return file;
    };

    it("offers Comment at a selected word, marks the word in its line alone, and sends it with the comment", async () => {
      const send = vi.fn();
      await startColoured(send);
      expect(screen.queryByRole("button", { name: /^Comment ?C$/ })).toBeNull();
      selectPart(["new two", 4], ["new two", 7]);
      fireEvent.click(screen.getByRole("button", { name: /^Comment ?C$/ }));
      expect(box().getAttribute("aria-label")).toBe("Comment on src/a.ts line 22");
      expect(held()).toBe("two");
      expect(screen.queryByRole("button", { name: /^Comment ?C$/ })).toBeNull();
      add("Say which");
      // At rest the word stays marked in its line, and its card doesn't repeat it.
      expect(held()).toBe("");
      expect(quiet()).toBe("two");
      const card = screen.getByText("Say which").closest("article") as HTMLElement;
      expect(within(card).queryByText("two")).toBeNull();
      fireEvent.mouseEnter(card);
      expect([held(), quiet()]).toEqual(["two", ""]);
      fireEvent.mouseLeave(card);
      expect([held(), quiet()]).toEqual(["", "two"]);
      act(() => within(card).getByRole("button", { name: "Discard" }).focus());
      expect(held()).toBe("two");
      // Kept as it was written, for the next time the review opens.
      expect(JSON.parse(localStorage.getItem("kladler.reviewDrafts") ?? "{}")[link][0].part).toEqual({
        from: 4,
        to: 7,
        text: "two",
      });
      fireEvent.click(screen.getByRole("button", { name: /^Request changes/ }));
      expect(send.mock.calls[0]?.[0]).toContain("`src/a.ts:22`, on `two`: Say which");
    });

    it("hides Comment while the mouse still selects, and once nothing is selected", async () => {
      const file = await startColoured();
      const button = () => screen.queryByRole("button", { name: /^Comment ?C$/ });
      selectPart(["new two", 4], ["new two", 7]);
      expect(button()).toBeTruthy();
      fireEvent.mouseDown(file);
      fireEvent(document, new Event("selectionchange"));
      expect(button()).toBeNull();
      fireEvent.mouseUp(document);
      expect(button()).toBeTruthy();
      window.getSelection()?.removeAllRanges();
      fireEvent(document, new Event("selectionchange"));
      expect(button()).toBeNull();
    });

    it.each(["Unified", "Split"])("runs from the middle of one line to the middle of another, in %s", async (view) => {
      const blank = [
        ...lines.slice(0, 4),
        { kind: "add" as const, text: "", new: 22 },
        { ...lines[5], new: 23 },
      ] as Line[];
      const file = await startColoured(noSend, {
        ...longer,
        hunks: [{ oldStart: 20, oldLines: 3, newStart: 20, newLines: 4, section: "", lines: blank }],
      });
      fireEvent.click(screen.getByRole("button", { name: view }));
      selectPart(["new one", 4], ["new three", 3]);
      fireEvent.keyDown(file, { key: "c" });
      expect(held()).toBe("one|new");
      expect(picked()).toEqual(["new one", "", "new three"]);
    });

    it.each(["Unified", "Split"])(
      "comments on the selection from the number of a line in it, else on that line, in %s",
      async (view) => {
        await startColoured();
        fireEvent.click(screen.getByRole("button", { name: view }));
        const press = (text: string) => {
          selectPart(["new one", 4], ["new two", 3]);
          fireEvent.mouseDown(number(text));
          fireEvent.mouseUp(number(text));
        };
        press("new two");
        expect(held()).toBe("one|new");
        fireEvent.keyDown(box(), { key: "Escape" });
        press("new three");
        expect(box().getAttribute("aria-label")).toBe("Comment on src/a.ts line 23");
        expect(held()).toBe("new three");
      },
    );

    it("stays on the removed side in Split, though the page puts the new side's cells between its lines", async () => {
      const file = await startColoured();
      fireEvent.click(screen.getByRole("button", { name: "Split" }));
      fireEvent.mouseDown(code("old one"));
      selectPart(["old one", 4], ["old two", 3]);
      fireEvent.keyDown(file, { key: "c" });
      expect(picked()).toEqual(["old one", "old two"]);
      expect(held()).toBe("one|old");
    });

    it("says where lines between the selected ones are of the other side", async () => {
      const file = await startColoured(noSend, {
        ...longer,
        hunks: [
          {
            oldStart: 20,
            oldLines: 3,
            newStart: 20,
            newLines: 1,
            section: "",
            lines: [
              { kind: "del", text: "old one", old: 20 },
              { kind: "context", text: "const keep = 1;", old: 21, new: 20 },
              { kind: "del", text: "old two", old: 22 },
            ],
          },
        ],
      });
      selectPart(["old one", 4], ["old two", 3]);
      fireEvent.keyDown(file, { key: "c" });
      expect(box().getAttribute("aria-label")).toBe("Comment on src/a.ts lines 20–22");
      expect(held()).toBe("one|const keep = 1;|old");
      add("Why?");
      const [draft] = JSON.parse(localStorage.getItem("kladler.reviewDrafts") ?? "{}")[link];
      expect(draft.part.text).toBe("one\n…\nold");
    });

    it("leaves out a Windows line end", async () => {
      const windows = lines.map((l) => ({ ...l, text: `${l.text}\r` }));
      const file = await startColoured(noSend, {
        ...longer,
        hunks: [{ oldStart: 20, oldLines: 3, newStart: 20, newLines: 4, section: "", lines: windows }],
      });
      selectPart(["new one\r", 4], ["new two\r", 8]);
      fireEvent.keyDown(file, { key: "c" });
      add("Why?");
      const [draft] = JSON.parse(localStorage.getItem("kladler.reviewDrafts") ?? "{}")[link];
      expect(draft.part).toEqual({ from: 4, to: 7, text: "one\nnew two" });
    });

    it("is on the lines whole when all of their code is selected, or a change is suggested", async () => {
      const file = await startColoured();
      selectPart(["new one", 0], ["new two", 7]);
      fireEvent.keyDown(file, { key: "c" });
      expect(held()).toBe("new one|new two");
      fireEvent.keyDown(box(), { key: "Escape" });
      selectPart(["new one", 4], ["new one", 7]);
      fireEvent.keyDown(file, { key: "c" });
      expect(held()).toBe("one");
      fireEvent.keyDown(box(), { key: "g", metaKey: true });
      expect(held()).toBe("new one");
      fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
      const [draft] = JSON.parse(localStorage.getItem("kladler.reviewDrafts") ?? "{}")[link];
      expect(draft).toMatchObject({ line: 21, before: ["new one"] });
      expect(draft.part).toBeUndefined();
    });
  });
});

describe("suggesting a change (RX17)", () => {
  const file: FileDiff = {
    ...changed,
    hunks: [
      {
        oldStart: 20,
        oldLines: 1,
        newStart: 20,
        newLines: 3,
        section: "",
        lines: [
          { kind: "context", text: "keep", old: 20, new: 20 },
          { kind: "add", text: "    add(scan);", new: 21 },
          { kind: "add", text: "    add(report);", new: 22 },
        ],
      },
    ],
  };
  const start = (send = noSend) =>
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={send}
        diff={() => Promise.resolve([file])}
        mac
      />,
    );
  const rowsOf = (diff: Element) =>
    [...diff.querySelectorAll(".kd-suggested-line")].map((l) => `${l.getAttribute("data-kind")} ${l.textContent}`);

  it("fills a suggestion with the picked lines on ⌘G, shows it as a mini diff and sends it as before and after", async () => {
    const send = vi.fn();
    start(send);
    await screen.findByRole("article", { name: "src/a.ts" });
    const at = (text: string) =>
      [...document.querySelectorAll<HTMLElement>(".kd-diff-code")]
        .find((el) => el.textContent === text)
        ?.closest(".kd-review-row") as HTMLElement;
    fireEvent.mouseDown(gutterOf(at("    add(scan);")));
    fireEvent.mouseOver(gutterOf(at("    add(report);")));
    fireEvent.mouseUp(window);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Comment on src/a.ts lines 21–22" });
    fireEvent.change(box, { target: { value: "One loop:" } });
    box.setSelectionRange(9, 9);
    fireEvent.keyDown(box, { key: "g", metaKey: true });
    expect(box.value).toBe("One loop:\n```suggestion\n    add(scan);\n    add(report);\n```\n");
    fireEvent.change(box, { target: { value: "One loop:\n```suggestion\n    for (const v of all) add(v);\n```\n" } });
    const writing = within(box.closest(".kd-review-box") as HTMLElement).getByRole("figure", {
      name: "Suggested change",
    });
    // Shown without the indentation every line shares.
    expect(rowsOf(writing)).toEqual([
      "del −Out: add(scan);",
      "del −Out: add(report);",
      "add +In: for (const v of all) add(v);",
    ]);
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    // The draft shows its words, and the change as the same mini diff instead of the block.
    const draft = screen.getByRole("figure", { name: "Suggested change" });
    expect(rowsOf(draft)).toHaveLength(3);
    expect(draft.parentElement?.textContent).not.toContain("```");
    fireEvent.click(screen.getByRole("button", { name: /^Request changes/ }));
    expect(send.mock.calls[0]?.[0]).toContain(
      "`src/a.ts:21–22`: One loop:\n\n  Before:\n  ```\n      add(scan);\n      add(report);\n  ```\n  After:\n  ```\n      for (const v of all) add(v);\n  ```",
    );
  });

  it("offers no suggestion on removed lines, which Azure DevOps can't apply one to", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
        mac
      />,
    );
    await waitFor(() => expect(codeLine(5, { removed: true })).toBeTruthy());
    commentOnLine(5, { removed: true });
    expect(screen.queryByRole("button", { name: /^Suggestion/ })).toBeNull();
    commentOnLine(5);
    expect(screen.getByRole("button", { name: /^Suggestion/ })).toBeTruthy();
  });
});

describe("ReviewView", () => {
  it("lists the changed files and shows each one's lines, saying what was added and removed", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, renamed])}
      />,
    );
    const files = await screen.findByRole("navigation", { name: "Changed files" });
    // As a tree: src holds a.ts, and b.ts, in no folder, comes after it.
    const rows = () =>
      within(files)
        .getAllByRole("treeitem")
        .map((li) => li.textContent);
    expect(rows()).toEqual(["src", "a.ts+1−1", "b.ts← old-b.tsR"]);
    fireEvent.click(within(files).getByRole("button", { name: "src", expanded: true }));
    expect(rows()).toEqual(["src+1−1", "b.ts← old-b.tsR"]);
    const file = screen.getByRole("article", { name: "src/a.ts" });
    expect(file.textContent).toContain("@@ −4,2 +4,2 @@ function a()");
    // Said and shown by the style, from the line's kind, so that neither is in what is selected and copied.
    const kinds = [...file.querySelectorAll(".kd-diff-line")].map((l) => [l.getAttribute("data-kind"), l.textContent]);
    expect(kinds).toEqual([
      ["ctx", "keep"],
      ["del", "old line"],
      ["add", "new line"],
    ]);
    expect(screen.getByText(/0 of 2 viewed/)).toBeTruthy();
  });

  it("folds a file once it is marked viewed, and counts it", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, renamed])}
      />,
    );
    fireEvent.click(await listBox("src/a.ts"));
    expect(screen.getByRole("article", { name: "src/a.ts" }).textContent).not.toContain("new line");
    expect(screen.getByText(/1 of 2 viewed/)).toBeTruthy();
  });

  it("folds generated files into a group at the end, starts their diffs folded, and leaves them out of the count", async () => {
    const migration: FileDiff = {
      ...changed,
      path: "Data/Migrations/20261203180505_AddScan.cs",
      status: "added",
      added: 40,
      hunks: [
        {
          oldStart: 0,
          oldLines: 0,
          newStart: 1,
          newLines: 1,
          section: "",
          lines: [{ kind: "add", text: "x", new: 1 }],
        },
      ],
    };
    const lock: FileDiff = { ...changed, path: "web/yarn.lock", blob: "b2", added: 2, removed: 1 };
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([migration, changed, lock])}
      />,
    );
    const files = await screen.findByRole("navigation", { name: "Changed files" });
    expect(within(files).getAllByRole("checkbox", { name: /^Viewed / })).toHaveLength(1);
    fireEvent.click(within(files).getByRole("button", { name: "Generated · 2 files · 44 lines", expanded: false }));
    expect(
      within(files)
        .getAllByRole("checkbox", { name: /^Viewed / })
        .map((c) => c.getAttribute("aria-label")),
    ).toEqual(["Viewed src/a.ts", "Viewed Data/Migrations/20261203180505_AddScan.cs", "Viewed web/yarn.lock"]);
    // In the diffs too they come last, folded behind a quiet Show.
    const articles = screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"));
    expect(articles).toEqual(["src/a.ts", "Data/Migrations/20261203180505_AddScan.cs", "web/yarn.lock"]);
    const lockDiff = screen.getByRole("article", { name: "web/yarn.lock" });
    expect(lockDiff.textContent).toContain("Generated · 3 lines");
    expect(screen.getByRole("article", { name: "Data/Migrations/20261203180505_AddScan.cs" }).textContent).toContain(
      "Generated · 1 line Show",
    );
    expect(lockDiff.textContent).not.toContain("new line");
    fireEvent.click(within(lockDiff).getByRole("button", { name: "Show" }));
    expect(lockDiff.textContent).toContain("new line");
    expect(screen.getByText(/0 of 1 viewed/)).toBeTruthy();
    // Marking one viewed still works, and still leaves the count alone.
    fireEvent.click(within(files).getByRole("checkbox", { name: "Viewed web/yarn.lock" }));
    expect(screen.getByText(/0 of 1 viewed/)).toBeTruthy();
    expect(lockDiff.textContent).not.toContain("new line");
    // Filtering opens the folded row, so a match under it shows.
    const generated = () =>
      within(files)
        .getByRole("button", { name: /^Generated/ })
        .getAttribute("aria-expanded");
    fireEvent.click(within(files).getByRole("button", { name: /^Generated/ }));
    fireEvent.change(within(files).getByRole("searchbox", { name: "Filter files" }), { target: { value: "lock" } });
    expect(generated()).toBe("true");
    // It stays open for the filter: a press on it now would only show once the filter is gone.
    fireEvent.click(within(files).getByRole("button", { name: /^Generated/ }));
    fireEvent.change(within(files).getByRole("searchbox", { name: "Filter files" }), { target: { value: "" } });
    expect(generated()).toBe("false");
    // V walks the files to review first.
    fireEvent.keyDown(screen.getByRole("region", { name: "Diffs" }), { key: "v" });
    expect(screen.getByText(/1 of 1 viewed/)).toBeTruthy();
  });

  it("keeps what was viewed per session: another session starts fresh, coming back finds it", async () => {
    const diff = () => Promise.resolve([changed]);
    const viewedBox = async () => (await listBox("src/a.ts")).checked;
    const { rerender, unmount } = render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    fireEvent.click(await listBox("src/a.ts"));
    rerender(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={`${sid}-other`}
        link={`${link}-other`}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    expect(await viewedBox()).toBe(false);
    unmount();
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    expect(await viewedBox()).toBe(true);
  });

  it("shows the unchanged lines around a hunk when asked, read once from the file as it is now", async () => {
    const file = ["one", "two", "three", "keep", "new line", "six", "seven"];
    const lines = vi.fn((_id: string, _blob: string) => Promise.resolve(file));
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={lines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Show 3 unchanged lines" }));
    expect(lines).toHaveBeenCalledWith(sid, "b1");
    const article = screen.getByRole("article", { name: "src/a.ts" });
    await waitFor(() => expect(codeLine(1)).toBeTruthy());
    expect(article.textContent).toContain("three");
    fireEvent.click(screen.getByRole("button", { name: "Show the rest of the file" }));
    await waitFor(() => expect(codeLine(7)).toBeTruthy());
    expect(article.textContent).toContain("seven");
    expect(lines).toHaveBeenCalledTimes(1);
  });

  it("gives the numbers room for the longest one it shows, more once the rest of a long file is open", async () => {
    const file = Array.from({ length: 1200 }, (_, i) => `line ${i + 1}`);
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={() => Promise.resolve(file)}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    const article = await screen.findByRole("article", { name: "src/a.ts" });
    const room = () => article.style.getPropertyValue("--gutter-number");
    expect(room()).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Show the rest of the file" }));
    await waitFor(() => expect(codeLine(1200)).toBeTruthy());
    expect(room()).toBe("4ch");
  });

  it("says why the unchanged lines couldn't be read", async () => {
    const lines = () => Promise.reject(new Error("git cat-file failed"));
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={lines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Show 3 unchanged lines" }));
    expect((await screen.findByRole("alert")).textContent).toBe("git cat-file failed");
    expect(screen.getByRole("button", { name: "Show 3 unchanged lines" })).toBeTruthy();
  });

  it("V marks the file the focus is in, else the next one not viewed", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, renamed])}
      />,
    );
    const diffs = await screen.findByRole("region", { name: "Diffs" });
    fireEvent.keyDown(diffs, { key: "v" });
    expect(screen.getByText(/1 of 2 viewed/)).toBeTruthy();
    fireEvent.keyDown(diffs, { key: "v" });
    expect(screen.getByText(/2 of 2 viewed/)).toBeTruthy();
    // From inside a file, V takes that one back.
    fireEvent.keyDown(within(screen.getByRole("article", { name: "src/a.ts" })).getByRole("heading"), { key: "v" });
    expect((await listBox("src/a.ts")).checked).toBe(false);
    // Typing a comment is not a shortcut.
    commentOnLine(5, { removed: true });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), { key: "v" });
    expect(screen.getByText(/1 of 2 viewed/)).toBeTruthy();
  });

  it("shows old and new side by side in Split, and a comment still goes to its side's line", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(screen.getByRole("button", { name: "Split" }).getAttribute("aria-pressed")).toBe("true");
    const hunk = document.querySelector(".kd-review-hunk[data-split]");
    // keep | keep, then old line | new line: four cells, in reading order.
    expect([...(hunk?.querySelectorAll(".kd-diff-code") ?? [])].map((c) => c.textContent)).toEqual([
      "keep",
      "keep",
      "old line",
      "new line",
    ]);
    // A kept line takes one comment, not one per side.
    expect(codeLine(4)).toBeTruthy();
    expect(codeLine(4, { removed: true })).toBeNull();
    commentOnLine(5, { removed: true });
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" });
    fireEvent.keyDown(box, { key: "Escape" });
    // From the old side's cell of the kept line, the comment is on that same line.
    const kept = hunk?.querySelector<HTMLElement>(".kd-review-row") as HTMLElement;
    fireEvent.mouseDown(kept.querySelector(".kd-diff-code") as HTMLElement);
    act(() => void putCursor(kept));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "c" });
    expect(screen.getByRole("textbox", { name: "Comment on src/a.ts line 4" })).toBeTruthy();
  });

  it("has the cursor on Split's old side where only that has lines, and under a card of a line removed alone", async () => {
    const gone: FileDiff = {
      ...changed,
      status: "deleted",
      hunks: [
        {
          oldStart: 1,
          oldLines: 2,
          newStart: 0,
          newLines: 0,
          section: "",
          lines: [
            { kind: "del", text: "first", old: 1 },
            { kind: "del", text: "second", old: 2 },
          ],
        },
      ],
    };
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([gone])}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(screen.getByRole("textbox", { name: "Old lines of src/a.ts" })).toBeTruthy();
    expect(document.querySelectorAll('.kd-review-row[contenteditable="false"]')).toHaveLength(0);
    commentOnLine(2, { removed: true });
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts line 2" });
    fireEvent.change(box, { target: { value: "Still used?" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    selectLines(1, undefined, { removed: true });
    const discard = screen.getByRole("button", { name: "Discard" });
    await act(async () => discard.focus());
    fireEvent.click(discard);
    expect(cursorLine()).toBe("src/a.ts old 2");
  });

  it("knows a file by its path, whatever its diff says to a screen reader", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, { ...changed, path: "src/z.ts", blob: "z" }])}
      />,
    );
    const file = await screen.findByRole("article", { name: "src/z.ts" });
    file.setAttribute("aria-label", "src/z.ts, 2 lines added");
    const list = screen.getByRole("navigation", { name: "Changed files" });
    fireEvent.click(within(list).getByText("z.ts"));
    expect(file.contains(document.activeElement)).toBe(true);
    // It is the one in view, which the list marks.
    expect(list.querySelector("[aria-current]")?.textContent).toContain("z.ts");
    fireEvent.keyDown(document.activeElement ?? file, { key: "v" });
    expect((await listBox("src/z.ts")).checked).toBe(true);
    expect((await listBox("src/a.ts")).checked).toBe(false);
  });

  it("brings back a viewed file that changed since, marked changed", async () => {
    let now = changed;
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([now])}
      />,
    );
    fireEvent.click(await listBox("src/a.ts"));
    now = { ...changed, blob: "b2" };
    fireEvent.click(screen.getByRole("button", { name: "Whole session" }));
    const said = "Changed since you viewed it · V";
    const ring = await screen.findByTitle(said);
    expect(ring.getAttribute("aria-label")).toBe("Viewed src/a.ts");
    expect(screen.getByRole("article", { name: "src/a.ts" }).textContent).toContain("new line");
    expect(screen.getByText(/0 of 1 viewed/)).toBeTruthy();
    fireEvent.click(await listBox("src/a.ts"));
    expect(screen.queryByTitle(said)).toBeNull();
    expect(screen.getByText(/1 of 1 viewed/)).toBeTruthy();
  });

  it("asks for the scope picked, starting with Since my review", async () => {
    const diff = vi.fn((_id: string, _scope: string) => Promise.resolve([changed]));
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    expect(diff).toHaveBeenLastCalledWith(sid, "review");
    fireEvent.click(screen.getByRole("button", { name: "Branch vs main" }));
    expect(diff).toHaveBeenLastCalledWith(sid, "branch");
    expect(screen.getByRole("button", { name: "Branch vs main" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows git's error, and says so when nothing changed", async () => {
    const { unmount } = render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.reject(new Error("fatal: not a git repository"))}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toBe("fatal: not a git repository");
    unmount();
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([])}
      />,
    );
    expect(await screen.findByText(/^No changes in this scope\./)).toBeTruthy();
  });

  it("offers Whole session when a narrower scope has no changes", async () => {
    const diff = vi.fn((_id: string, scope: string) => Promise.resolve(scope === "session" ? [changed] : []));
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Whole session" }));
    expect(await screen.findByRole("article", { name: "src/a.ts" })).toBeTruthy();
    expect(diff).toHaveBeenLastCalledWith(sid, "session");
    expect(screen.queryByText(/^No changes in this scope/)).toBeNull();
  });

  it("drafts line comments and sends them as one message with Request changes, then reviews from there", async () => {
    const send = vi.fn((_text: string) => {});
    const reviewed = vi.fn((_id: string) => Promise.resolve());
    const diff = vi.fn((_id: string, _scope: string) => Promise.resolve([changed]));
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        diff={diff}
        reviewed={reviewed}
        send={send}
      />,
    );
    const requestChanges = await screen.findByRole("button", { name: /Request changes/ });
    expect((requestChanges as HTMLButtonElement).disabled).toBe(true);
    commentOnLine(5);
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" });
    fireEvent.change(box, { target: { value: "Keep the old name." } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText("Keep the old name.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Request changes · 1/ })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("region", { name: "Review changes" }), {
      key: "Enter",
      metaKey: true,
      shiftKey: true,
    });
    expect(send).toHaveBeenCalledWith(
      "I reviewed your changes (Since my review). Please make these changes:\n\n- `src/a.ts:5`, on `new line`: Keep the old name.\n\nThe line numbers are from the diff I read. Where the code has moved since, go by the code.",
    );
    expect(reviewed).toHaveBeenCalledWith(sid);
    await vi.waitFor(() => expect(diff).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Keep the old name.")).toBeNull();
  });

  it("approves with ⌘↵, and a comment on a removed line says so", async () => {
    const send = vi.fn((_text: string) => {});
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        diff={() => Promise.resolve([changed])}
        reviewed={done}
        send={send}
      />,
    );
    await waitFor(() => expect(codeLine(5, { removed: true })).toBeTruthy());
    commentOnLine(5, { removed: true });
    const box = screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" });
    fireEvent.change(box, { target: { value: "Fine to drop." } });
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    expect(send).toHaveBeenCalledWith(
      "I reviewed your changes (Since my review) and approve them.\n\nA few notes:\n\n- `src/a.ts:5` (removed line), on `old line`: Fine to drop.\n\nThe line numbers are from the diff I read. Where the code has moved since, go by the code.",
    );
  });

  it("keeps the drafts and says so when the review is longer than a message may be", async () => {
    const send = vi.fn();
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        diff={() => Promise.resolve([changed])}
        reviewed={done}
        send={send}
      />,
    );
    await waitFor(() => expect(codeLine(5, { removed: true })).toBeTruthy());
    commentOnLine(5, { removed: true });
    fireEvent.change(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), {
      target: { value: "a".repeat(20_001) },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    fireEvent.click(screen.getByRole("button", { name: /Request changes/ }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("longer than the 20000 characters");
    expect(screen.getByRole("button", { name: /Request changes/ }).hasAttribute("disabled")).toBe(false);
  });

  it("keeps the drafts and says why when the session can't take the review", async () => {
    const reviewed = vi.fn(done);
    const send = () => {
      throw new Error("The session isn't running");
    };
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        diff={() => Promise.resolve([changed])}
        reviewed={reviewed}
        send={send}
      />,
    );
    await waitFor(() => expect(codeLine(5, { removed: true })).toBeTruthy());
    commentOnLine(5, { removed: true });
    fireEvent.change(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), {
      target: { value: "Fine to drop." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    fireEvent.click(screen.getByRole("button", { name: /Request changes/ }));
    expect(screen.getByRole("alert").textContent).toBe("The review wasn't sent: The session isn't running");
    expect(screen.getByText("Fine to drop.")).toBeTruthy();
    expect(reviewed).not.toHaveBeenCalled();
  });

  it("says so when the review went but Since my review didn't move", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        diff={() => Promise.resolve([changed])}
        reviewed={() => Promise.reject(new Error("git failed"))}
        send={noSend}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Approve/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("didn't move: git failed");
  });
  it("opens a file in Antigravity at its first change, and says why when it can't", async () => {
    const open = vi.fn(() => Promise.resolve());
    const { unmount } = render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={open}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open in Antigravity: src/a.ts" }));
    expect(open).toHaveBeenCalledWith(sid, "src/a.ts", changed.hunks[0]?.newStart);
    unmount();
    const refused = () => Promise.reject(new Error("src/a.ts isn't a file in /r"));
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={refused}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open in Antigravity: src/a.ts" }));
    expect((await screen.findByRole("alert")).textContent).toContain("isn't a file in /r");
  });

  it("reverts a hunk after asking, and reads the diff again", async () => {
    const diff = vi.fn().mockResolvedValueOnce([changed]).mockResolvedValue([]);
    const revert = vi.fn(done);
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={revert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Revert hunk" }));
    expect(revert).not.toHaveBeenCalled();
    expect(screen.getByText("Revert this change?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(revert).toHaveBeenCalledWith(sid, "src/a.ts", changed.hunks[0]);
    expect(await screen.findByText(/^No changes in this scope\./)).toBeTruthy();
  });

  it.each([
    ["deleted", "Bring the file back", "Bring back"],
    ["added", "Remove the file", "Remove"],
  ] as const)("takes back a whole %s file, once asked", async (change, offers, does) => {
    const [hunk] = changed.hunks;
    if (!hunk) throw new Error("no hunk");
    const whole = { ...hunk, whole: { change, mode: "100644" } };
    const revert = vi.fn(() => Promise.resolve());
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={revert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([{ ...changed, status: change, hunks: [whole] }])}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: offers }));
    expect(revert).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: does }));
    await waitFor(() => expect(revert).toHaveBeenCalledWith(sid, "src/a.ts", whole));
  });

  it("says why a hunk wasn't reverted", async () => {
    const revert = () => Promise.reject(new Error("That change no longer matches src/a.ts"));
    const diff = () => Promise.resolve([changed]);
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={revert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={diff}
      />,
    );
    const buttons = await screen.findAllByRole("button", { name: "Revert hunk" });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0] as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That change no longer matches src/a.ts");
  });

  it("marks a new or deleted file's lines with a gutter bar and says so in its header; a changed file keeps the tint", async () => {
    const only = (kind: "add" | "del", n: number) => ({ kind, text: `line ${n}`, [kind === "add" ? "new" : "old"]: n });
    const added: FileDiff = {
      ...changed,
      path: "new.ts",
      status: "added",
      hunks: [
        { oldStart: 0, oldLines: 0, newStart: 1, newLines: 2, section: "", lines: [only("add", 1), only("add", 2)] },
      ],
    };
    const deleted: FileDiff = {
      ...changed,
      path: "gone.ts",
      status: "deleted",
      hunks: [{ oldStart: 1, oldLines: 1, newStart: 0, newLines: 0, section: "", lines: [only("del", 1)] }],
    };
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, added, deleted])}
      />,
    );
    const linesOf = (name: string) => [...screen.getByRole("article", { name }).querySelectorAll(".kd-diff-line")];
    const head = (name: string) => screen.getByRole("article", { name }).querySelector("header")?.textContent;
    await screen.findByRole("article", { name: "new.ts" });

    expect(linesOf("new.ts").map((l) => [l.getAttribute("data-kind"), l.hasAttribute("data-whole-file")])).toEqual([
      ["add", true],
      ["add", true],
    ]);
    expect(linesOf("gone.ts").map((l) => l.hasAttribute("data-whole-file"))).toEqual([true]);
    expect(head("new.ts")).toContain("new file");
    expect(head("gone.ts")).toContain("deleted");
    // In a changed file the tint is what says which lines changed.
    expect(linesOf("src/a.ts").some((l) => l.hasAttribute("data-whole-file"))).toBe(false);
    expect(head("src/a.ts")).not.toMatch(/new file|deleted/);
  });

  it("heads each file with its path as crumbs, what happened to it, and a Viewed box in step with the list and V", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, renamed])}
      />,
    );
    const file = await screen.findByRole("article", { name: "src/a.ts" });
    const name = within(file).getByRole("button", { name: "src/a.ts" });
    expect([...name.children].map((c) => [c.className, c.textContent])).toEqual([
      ["kd-review-crumb", "src"],
      ["kd-review-crumb", "›"],
      ["kd-review-crumb-name", "a.ts"],
    ]);
    expect(file.querySelector(".kd-review-file-state")?.textContent).toBe("modified·+1−1");
    const renamedHead = screen.getByRole("article", { name: "b.ts" });
    expect(within(renamedHead).getByRole("button", { name: "old-b.ts → b.ts" })).toBeTruthy();
    expect(renamedHead.querySelector(".kd-review-file-state")?.textContent).toBe("renamed");

    // The header's box marks the file viewed, and the list shows it; the list's box takes it back in the header.
    const box = within(file).getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/a.ts" });
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    expect((await listBox("src/a.ts")).checked).toBe(true);
    expect(screen.getByText(/1 of 2 viewed/)).toBeTruthy();
    fireEvent.click(await listBox("src/a.ts"));
    expect(box.checked).toBe(false);
    // V from inside the file ticks the header's box, and again unticks it.
    fireEvent.keyDown(name, { key: "v" });
    expect(box.checked).toBe(true);
    fireEvent.keyDown(name, { key: "v" });
    expect(box.checked).toBe(false);
    // The box takes no text, so the review's keys still work with the focus on it.
    fireEvent.click(box);
    fireEvent.keyDown(box, { key: "v" });
    expect(box.checked).toBe(false);
  });

  it("goes back to a file's header when marking it viewed partway through folds it, and stays put otherwise", async () => {
    // jsdom lays nothing out: a.ts runs across the pane's top, as when its header is stuck mid-file; b.ts is wholly
    // above the pane, and c.ts below its top.
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    try {
      render(
        <ReviewView
          newer={() => Promise.resolve(0)}
          onChat={() => undefined}
          lines={noLines}
          revert={noRevert}
          open={noOpen}
          sessionId={sid}
          link={link}
          reviewed={done}
          send={noSend}
          diff={() => Promise.resolve([{ ...changed, path: "src/b.ts" }, changed, { ...changed, path: "src/c.ts" }])}
        />,
      );
      const pane = await screen.findByRole("region", { name: "Diffs" });
      const at = (el: Element, top: number, height: number) =>
        vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 800, height));
      at(pane, 80, 800);
      const above = screen.getByRole("article", { name: "src/b.ts" });
      const inside = screen.getByRole("article", { name: "src/a.ts" });
      const below = screen.getByRole("article", { name: "src/c.ts" });
      at(above, -900, 300);
      at(inside, -600, 1000);
      at(below, 400, 300);
      fireEvent.scroll(pane);
      fireEvent.click(within(below).getByRole("checkbox", { name: "Viewed src/c.ts" }));
      fireEvent.click(await listBox("src/b.ts"));
      expect(scrolled).not.toHaveBeenCalled();
      fireEvent.click(within(inside).getByRole("checkbox", { name: "Viewed src/a.ts" }));
      expect(scrolled.mock.contexts).toEqual([inside]);
      expect(scrolled).toHaveBeenCalledWith({ block: "start" });
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  });

  it("goes to a file's top, focused, when its header's name is clicked", async () => {
    // jsdom lays nothing out, so it has no scrollIntoView; the browser's is what puts the file at the top.
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    try {
      render(
        <ReviewView
          newer={() => Promise.resolve(0)}
          onChat={() => undefined}
          lines={noLines}
          revert={noRevert}
          open={noOpen}
          sessionId={sid}
          link={link}
          reviewed={done}
          send={noSend}
          diff={() => Promise.resolve([changed, renamed])}
        />,
      );
      const file = await screen.findByRole("article", { name: "b.ts" });
      fireEvent.click(within(file).getByRole("button", { name: "old-b.ts → b.ts" }));
      expect(scrolled).toHaveBeenCalledWith({ block: "start" });
      expect(scrolled.mock.contexts).toEqual([file]);
      expect(document.activeElement).toBe(file);
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  });

  it("goes to a file's top, focused, when it is clicked in the file list, and leaves its Viewed box alone", async () => {
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    try {
      render(
        <ReviewView
          newer={() => Promise.resolve(0)}
          onChat={() => undefined}
          lines={noLines}
          revert={noRevert}
          open={noOpen}
          sessionId={sid}
          link={link}
          reviewed={done}
          send={noSend}
          diff={() => Promise.resolve([changed, { ...changed, path: "src/c.ts" }])}
        />,
      );
      const file = await screen.findByRole("article", { name: "src/c.ts" });
      const list = screen.getByRole("navigation", { name: "Changed files" });
      fireEvent.click(within(list).getByText("c.ts"));
      expect(scrolled).toHaveBeenCalledWith({ block: "start" });
      expect(scrolled.mock.contexts).toEqual([file]);
      expect(file.contains(document.activeElement)).toBe(true);
      expect((await listBox("src/c.ts")).checked).toBe(false);
      // With the focus in the file, V marks that one, not the first in the list.
      fireEvent.keyDown(document.activeElement ?? file, { key: "v" });
      expect((await listBox("src/c.ts")).checked).toBe(true);
      expect((await listBox("src/a.ts")).checked).toBe(false);
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  });

  it("pins the class and method around the top line under the stuck header, each a link to its line", async () => {
    const source = [
      'import { queue } from "./queue";',
      "",
      "export class PaymentRetryWorker {",
      "  async run(order: Order): Promise<void> {",
      "    if (isRetryable(order.code)) {",
      '      await queue.add("retry", { orderId: order.id });',
      '      log("queued");',
      "    }",
      "  }",
      "}",
    ];
    const ctx = (n: number, offset = 0) => ({
      kind: "context" as const,
      text: source[n - 1] ?? "",
      old: n - offset,
      new: n,
    });
    const worker: FileDiff = {
      path: "src/worker.ts",
      status: "modified",
      binary: false,
      added: 1,
      removed: 0,
      blob: "w1",
      hunks: [
        {
          oldStart: 5,
          oldLines: 4,
          newStart: 5,
          newLines: 5,
          section: "",
          lines: [ctx(5), ctx(6), { kind: "add", text: source[6] ?? "", new: 7 }, ctx(8, 1), ctx(9, 1)],
        },
      ],
    };
    // jsdom lays nothing out: the pane's top is 0, the header's foot 40, and line n's row runs down from there, line 6
    // first below the header once the file's top has scrolled above the pane.
    let fileTop = 10;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains("kd-review-file")) return new DOMRect(0, fileTop, 800, 400);
      if (this.classList.contains("kd-review-file-head")) return new DOMRect(0, 0, 800, 40);
      const line = this.dataset.line;
      if (line !== undefined) return new DOMRect(0, 40 + (Number(line) - 6) * 22, 800, 22);
      return new DOMRect(0, 0, 0, 0);
    });
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    const lines = vi.fn(() => Promise.resolve(source));
    try {
      render(
        <ReviewView
          newer={() => Promise.resolve(0)}
          onChat={() => undefined}
          lines={lines}
          revert={noRevert}
          open={noOpen}
          sessionId={sid}
          link={link}
          reviewed={done}
          send={noSend}
          diff={() => Promise.resolve([worker])}
        />,
      );
      const pane = await screen.findByRole("region", { name: "Diffs" });
      const article = screen.getByRole("article", { name: "src/worker.ts" });
      fireEvent.scroll(pane);
      expect(within(article).queryByRole("navigation", { name: "Enclosing declarations" })).toBeNull();
      expect(lines).not.toHaveBeenCalled();

      fileTop = -100;
      fireEvent.scroll(pane);
      const around = await within(article).findByRole("navigation", { name: "Enclosing declarations" });
      expect(lines).toHaveBeenCalledWith(sid, "w1");
      expect(
        within(around)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["export class PaymentRetryWorker", "async run(…)"]);
      expect(within(around).getByText("PaymentRetryWorker").className).toBe("kd-review-sticky-name");

      // The class's line is in the gap above the hunk: the link opens it and goes to the line.
      fireEvent.click(within(around).getByRole("button", { name: "export class PaymentRetryWorker" }));
      await vi.waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
      expect((scrolled.mock.contexts[0] as HTMLElement).dataset.line).toBe("3");
      expect(scrolled).toHaveBeenCalledWith({ block: "start" });

      // Split view follows the new side.
      fireEvent.click(screen.getByRole("button", { name: "Split" }));
      fireEvent.scroll(pane);
      const split = await within(article).findByRole("navigation", { name: "Enclosing declarations" });
      fireEvent.click(within(split).getByRole("button", { name: "async run(…)" }));
      expect((scrolled.mock.contexts[1] as HTMLElement).dataset.line).toBe("4");
      expect(lines).toHaveBeenCalledTimes(1);
    } finally {
      rect.mockRestore();
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  });

  it("marks each hunk and draft on the overview ruler, and scrolls to the line a press or a drag is on", async () => {
    const ctx = (n: number) => ({ kind: "context" as const, text: `line ${n}`, old: n, new: n });
    const hunk = (start: number) => ({
      oldStart: start,
      oldLines: 1,
      newStart: start,
      newLines: 2,
      section: "",
      lines: [ctx(start), { kind: "add" as const, text: "added", new: start + 1 }],
    });
    const long: FileDiff = { ...changed, hunks: [hunk(20), hunk(99)] };
    localStorage.setItem(
      "kladler.reviewDrafts",
      JSON.stringify({ [link]: [{ path: "src/a.ts", line: 20, removed: false, text: "Why?" }] }),
    );
    // jsdom lays nothing out: the pane shows 100px, each line is 10px tall, and the strip is 1px per line.
    let scrollTop = 0;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains("kd-review-file")) return new DOMRect(0, -scrollTop, 800, 1000);
      const { line } = this.dataset;
      if (line !== undefined) return new DOMRect(0, (Number(line) - 1) * 10 - scrollTop, 800, 10);
      if (this.matches(".kd-review-diffs, .kd-ruler")) return new DOMRect(0, 0, 800, 100);
      return new DOMRect(0, 0, 0, 0);
    });
    try {
      const { container } = render(
        <ReviewView
          newer={() => Promise.resolve(0)}
          onChat={() => undefined}
          lines={noLines}
          revert={noRevert}
          open={noOpen}
          sessionId={sid}
          link={link}
          reviewed={done}
          send={noSend}
          diff={() => Promise.resolve([long])}
        />,
      );
      const pane = await screen.findByRole("region", { name: "Diffs" });
      Object.defineProperty(pane, "scrollTop", { get: () => scrollTop, set: (v: number) => (scrollTop = v) });
      const strip = container.querySelector(".kd-ruler") as HTMLElement;
      // jsdom knows no pointer to capture.
      strip.setPointerCapture = () => {};
      expect([...strip.querySelectorAll("[title]")].map((m) => m.getAttribute("title"))).toEqual([
        "change 1 · line 21",
        "change 2 · line 100",
        "your draft · line 20",
      ]);

      // Line 100's row is at 990: it can't reach the middle, since the pane stops at the file's end.
      fireEvent.pointerDown(strip, { clientY: 99.5, button: 0 });
      expect(scrollTop).toBe(900);
      fireEvent.pointerUp(strip);
      // Line 21, in the middle of the 100px.
      fireEvent.pointerDown(strip, { clientY: 20.5, button: 0 });
      expect(scrollTop).toBe(155);
      // Let go, a move scrolls nothing; held, it does.
      fireEvent.pointerUp(strip);
      fireEvent.pointerMove(strip, { clientY: 60 });
      expect(scrollTop).toBe(155);
      fireEvent.pointerDown(strip, { clientY: 98.5, button: 0 });
      fireEvent.pointerMove(strip, { clientY: 0 });
      expect(scrollTop).toBe(0);

      // Between the hunks, where no line of the file is in the pane (as in a long deletion), the band stays.
      const band = () =>
        (strip.querySelector(".kd-ruler-band") as HTMLElement | null)?.style.getPropertyValue("--from");
      scrollTop = 500;
      fireEvent.scroll(pane);
      expect(band()).toBe("21%");
    } finally {
      rect.mockRestore();
    }
  });

  it("keeps the overview ruler on a short file while it is pressed, not on the file after it", async () => {
    // jsdom lays nothing out: a 1000px file, one of 20px and one of 300px, in a pane that shows 100px.
    const tops: Record<string, [number, number]> = { "a.ts": [0, 1000], "b.ts": [1000, 20], "c.ts": [1020, 300] };
    let scrollTop = 0;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const [top, height] = tops[this.closest(".kd-review-file")?.getAttribute("aria-label") ?? ""] ?? [0, 0];
      if (height > 0) return new DOMRect(0, top - scrollTop, 800, this.dataset.line ? 10 : height);
      if (this.matches(".kd-review-diffs, .kd-ruler")) return new DOMRect(0, 0, 800, 100);
      return new DOMRect(0, 0, 0, 0);
    });
    try {
      const at = (path: string, line: number): FileDiff => ({
        ...changed,
        path,
        blob: path,
        hunks: [
          {
            oldStart: line,
            oldLines: 0,
            newStart: line,
            newLines: 1,
            section: "",
            lines: [{ kind: "add", text: "x", new: line }],
          },
        ],
      });
      const { container } = render(
        <ReviewView
          newer={() => Promise.resolve(0)}
          onChat={() => undefined}
          lines={noLines}
          revert={noRevert}
          open={noOpen}
          sessionId={sid}
          link={link}
          reviewed={done}
          send={noSend}
          diff={() => Promise.resolve([at("a.ts", 1), at("b.ts", 2), at("c.ts", 3)])}
        />,
      );
      const pane = await screen.findByRole("region", { name: "Diffs" });
      Object.defineProperty(pane, "scrollTop", { get: () => scrollTop, set: (v: number) => (scrollTop = v) });
      const strip = container.querySelector(".kd-ruler") as HTMLElement;
      strip.setPointerCapture = () => {};
      const marks = () => [...strip.querySelectorAll("[title]")].map((m) => m.getAttribute("title"));
      scrollTop = 980;
      fireEvent.scroll(pane);
      expect(marks()).toEqual(["change 1 · line 2"]);
      for (const clientY of [0, 99]) {
        fireEvent.pointerDown(strip, { clientY, button: 0 });
        fireEvent.pointerMove(strip, { clientY: 99 - clientY });
        fireEvent.scroll(pane);
        expect(marks()).toEqual(["change 1 · line 2"]);
        fireEvent.pointerUp(strip);
      }
    } finally {
      rect.mockRestore();
    }
  });

  it("says why a file scrolled into couldn't be read for sticky scroll, and doesn't read it again on its own", async () => {
    let fileTop = -100;
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains("kd-review-file")) return new DOMRect(0, fileTop, 800, 400);
      if (this.classList.contains("kd-review-file-head")) return new DOMRect(0, 0, 800, 40);
      const line = this.dataset.line;
      if (line !== undefined) return new DOMRect(0, 40 + (Number(line) - 4) * 22, 800, 22);
      return new DOMRect(0, 0, 0, 0);
    });
    const lines = vi.fn(() => Promise.reject(new Error("git cat-file failed")));
    try {
      render(
        <ReviewView
          newer={() => Promise.resolve(0)}
          onChat={() => undefined}
          lines={lines}
          revert={noRevert}
          open={noOpen}
          sessionId={sid}
          link={link}
          reviewed={done}
          send={noSend}
          diff={() => Promise.resolve([changed])}
        />,
      );
      const pane = await screen.findByRole("region", { name: "Diffs" });
      fireEvent.scroll(pane);
      expect((await screen.findByRole("alert")).textContent).toBe("git cat-file failed");
      fileTop = 10;
      fireEvent.scroll(pane);
      fileTop = -100;
      fireEvent.scroll(pane);
      expect(lines).toHaveBeenCalledTimes(1);
    } finally {
      rect.mockRestore();
    }
  });

  it("finds files: a viewed count with a bar, a filter ⌘P focuses, and Hide viewed", async () => {
    const other: FileDiff = { ...changed, path: "tests/a.test.ts", added: 3, removed: 0 };
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, other])}
      />,
    );
    const files = await screen.findByRole("navigation", { name: "Changed files" });
    expect(files.textContent).toContain("0 of 2 viewed+4 −1");
    expect(within(files).getByRole("progressbar", { name: "Files viewed" }).getAttribute("value")).toBe("0");

    const review = screen.getByRole("region", { name: "Review changes" });
    fireEvent.keyDown(review, { key: "p", metaKey: true });
    const filter = within(files).getByRole("searchbox", { name: "Filter files" });
    expect(document.activeElement).toBe(filter);
    fireEvent.change(filter, { target: { value: "TEST" } });
    expect(within(files).queryByRole("checkbox", { name: "Viewed src/a.ts" })).toBeNull();
    fireEvent.change(filter, { target: { value: "" } });
    // While it filters, a match shows in a folder you had folded too.
    fireEvent.click(within(files).getByRole("button", { name: /^tests/ }));
    expect(within(files).queryByRole("checkbox", { name: "Viewed tests/a.test.ts" })).toBeNull();
    fireEvent.change(filter, { target: { value: "test" } });
    expect(within(files).getByRole("checkbox", { name: "Viewed tests/a.test.ts" })).toBeTruthy();
    fireEvent.change(filter, { target: { value: "" } });
    fireEvent.click(within(files).getByRole("button", { name: /^tests/ }));

    fireEvent.click(within(files).getByRole("checkbox", { name: "Viewed src/a.ts" }));
    expect(within(files).getByRole("progressbar", { name: "Files viewed" }).getAttribute("value")).toBe("1");
    fireEvent.click(within(files).getByRole("button", { name: "Hide viewed" }));
    expect(within(files).queryByRole("checkbox", { name: "Viewed src/a.ts" })).toBeNull();
    expect(within(files).getByRole("checkbox", { name: "Viewed tests/a.test.ts" })).toBeTruthy();
  });

  it("walks the diffs by keys: J K between hunks, [ ] between files, and lists the keys at its foot", async () => {
    const two: FileDiff = {
      ...changed,
      hunks: [...changed.hunks, { ...(changed.hunks[0] as FileDiff["hunks"][number]), oldStart: 20, newStart: 20 }],
    };
    const other: FileDiff = { ...changed, path: "z.ts" };
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([two, other])}
        mac={true}
      />,
    );
    const first = await screen.findByRole("article", { name: "src/a.ts" });
    expect(first.textContent).toContain("hunk 1 of 2");
    expect(first.textContent).toContain("hunk 2 of 2");
    const review = screen.getByRole("region", { name: "Review changes" });
    // The first line each hunk changes, which both hunks here number alike.
    const changes = () => [...document.querySelectorAll('.kd-review-row:has([data-kind="del"])')];
    fireEvent.keyDown(review, { key: "j" });
    expect(cursorRow()).toBe(changes()[0]);
    fireEvent.keyDown(review, { key: "j" });
    expect(cursorRow()).toBe(changes()[1]);
    fireEvent.keyDown(review, { key: "k" });
    expect(cursorRow()).toBe(changes()[0]);
    fireEvent.keyDown(review, { key: "]" });
    expect(cursorLine()).toBe("z.ts 4");
    fireEvent.keyDown(review, { key: "[" });
    expect(cursorLine()).toBe("src/a.ts 4");
    // Selected code has keys of its own, and Esc lets it go; the cursor comes back to its line from a comment's box.
    const legend = () => review.querySelector(".kd-keys-bar-hints")?.textContent;
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? review, { key });
    await act(async () => selectLines(4, 5, { within: first }));
    expect(legend()).toBe("Ccomment on the selection⌘CcopyEsclet go");
    await act(async () => void press("Escape"));
    expect(window.getSelection()?.isCollapsed).toBe(true);
    expect(cursorLine()).toBe("src/a.ts 5");
    press("c");
    press("Escape");
    expect(screen.queryByRole("textbox", { name: /^Comment on/ })).toBeNull();
    expect(cursorLine()).toBe("src/a.ts 5");
    screen.getByRole("article", { name: "z.ts" }).focus();
    expect(review.querySelector(".kd-keys-bar-hints")?.textContent).toBe(
      "JKhunk[]fileVviewed/filter files⌘Bfile list⌘Lchat",
    );
  });

  it("wraps each file's lines until W or its Wrap unwraps that file alone, hanging them past their indentation", async () => {
    const indented: FileDiff = {
      ...changed,
      path: "z.ts",
      hunks: [
        {
          ...(changed.hunks[0] as FileDiff["hunks"][number]),
          lines: [{ kind: "add", text: "\t  return a long line;", new: 5 }],
        },
      ],
    };
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed, indented])}
      />,
    );
    const first = await screen.findByRole("article", { name: "src/a.ts" });
    const second = screen.getByRole("article", { name: "z.ts" });
    const wraps = (file: HTMLElement) => file.hasAttribute("data-wrap");
    const button = (file: HTMLElement) => within(file).getByRole("button", { name: /^Wrap/ });
    expect([wraps(first), wraps(second)]).toEqual([true, true]);
    expect(button(first).getAttribute("aria-pressed")).toBe("true");
    expect(button(first).querySelector(".kd-kbd")?.textContent).toBe("W");
    // A tab runs to the next 8ch stop, then two spaces: the wrapped part hangs 4ch past that.
    expect((second.querySelector(".kd-review-row") as HTMLElement).style.getPropertyValue("--hang")).toBe("14ch");

    fireEvent.keyDown(first.querySelector(".kd-review-hunk-head") as Element, { key: "w" });
    expect([wraps(first), wraps(second)]).toEqual([false, true]);
    expect(button(first).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button(second));
    expect([wraps(first), wraps(second)]).toEqual([false, false]);
    fireEvent.keyDown(first, { key: "W" });
    expect([wraps(first), wraps(second)]).toEqual([true, false]);

    // Split lines always wrap, so there is nothing to toggle.
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(within(first).queryByRole("button", { name: /^Wrap/ })).toBeNull();
    fireEvent.keyDown(first, { key: "w" });
    expect(wraps(first)).toBe(false);
  });

  it("shows Ctrl instead of ⌘ in buttons, filter chip and legend off macOS", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
        mac={false}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    const review = screen.getByRole("region", { name: "Review changes" });
    expect(review.querySelector(".kd-keys-bar-hints")?.textContent).toBe(
      "JKhunk[]fileVviewed/filter filesCtrlBfile listCtrlLchat",
    );
    commentOnLine(5);
    expect(review.textContent).not.toContain("⌘");
  });

  it("persists draft comments per session across session switches and restarts, and clears them when submitted or discarded", async () => {
    const diff = () => Promise.resolve([changed]);
    const send = vi.fn();
    const { rerender, unmount } = render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={send}
        diff={diff}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    commentOnLine(5);
    fireEvent.change(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), {
      target: { value: "Keep the retry bounded." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    expect(screen.getByText("Keep the retry bounded.")).toBeTruthy();

    // Switching to another session shows no drafts from the first.
    rerender(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={`${sid}-other`}
        link={`${link}-other`}
        reviewed={done}
        send={send}
        diff={diff}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    expect(screen.queryByText("Keep the retry bounded.")).toBeNull();

    // Full unmount + remount (simulating a window restart) restores the first session's drafts.
    unmount();
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={send}
        diff={diff}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    expect(screen.getByText("Keep the retry bounded.")).toBeTruthy();

    // Submitting clears the persisted drafts so a subsequent mount starts empty.
    fireEvent.click(screen.getByRole("button", { name: /^Request changes · 1/ }));
    expect(send).toHaveBeenCalledOnce();
    expect(screen.queryByText("Keep the retry bounded.")).toBeNull();
    cleanup();
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={send}
        diff={diff}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    expect(screen.queryByText("Keep the retry bounded.")).toBeNull();

    // Discarding a draft also removes it from storage.
    commentOnLine(5);
    fireEvent.change(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), {
      target: { value: "Drop me." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    cleanup();
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={send}
        diff={diff}
      />,
    );
    await screen.findByRole("article", { name: "src/a.ts" });
    expect(screen.queryByText("Drop me.")).toBeNull();
  });

  it("shows a visible error when saved drafts can't be read or written, without losing in-memory drafts", async () => {
    localStorage.setItem("kladler.reviewDrafts", "{broken");
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve([changed])}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't read your drafts");
    await screen.findByRole("article", { name: "src/a.ts" });
    commentOnLine(5);
    fireEvent.change(screen.getByRole("textbox", { name: "Comment on src/a.ts line 5" }), {
      target: { value: "Still on screen." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
    expect(screen.getByText("Still on screen.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't keep your drafts");
  });
});

describe("newer changes while you read (SS2)", () => {
  /** A review whose files `now` and `count` change under it. */
  const reading = (file: FileDiff | null = changed) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    const at = { file, count: 0, error: "", lines: ["1", "2", "3", "keep", "new line"], sent: [] as string[] };
    const calls = {
      diff: async () => (at.file ? [at.file] : []),
      newer: async () => {
        if (at.error) throw new Error(at.error);
        return at.count;
      },
      lines: async () => at.lines,
    };
    render(
      <ReviewView
        {...calls}
        onChat={() => undefined}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={(text) => at.sent.push(text)}
        mac
      />,
    );
    return at;
  };
  const later = () => act(() => vi.advanceTimersByTimeAsync(5_000));

  it("stands still and says so, and R loads the newest with each draft on its own line", async () => {
    const at = reading();
    await screen.findByRole("article", { name: "src/a.ts" });
    commentOnLine(5);
    fireEvent.change(screen.getByRole("textbox", { name: /comment/i }), { target: { value: "Delete this line." } });
    fireEvent.click(screen.getByRole("button", { name: /^Add/ }));
    await later();
    expect(screen.queryByText(/changed since you opened this/)).toBeNull();

    const [hunk] = changed.hunks;
    if (!hunk) throw new Error("no hunk");
    const moved = hunk.lines.map((l) => ({ ...l, ...("new" in l && l.new ? { new: l.new + 1 } : {}) }));
    at.file = { ...changed, blob: "b2", hunks: [{ ...hunk, newStart: 5, lines: moved }] };
    at.lines = ["0", ...at.lines];
    at.count = 1;
    await later();
    expect(screen.getByRole("status").textContent).toContain("1 file has changed since you opened this.");
    expect(codeLine(5)?.textContent).toContain("new line");

    fireEvent.keyDown(window, { key: "r" });
    await waitFor(() => expect(codeLine(6)?.textContent).toContain("new line"));
    expect(screen.queryByText(/changed since you opened this/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Request changes/ }));
    expect(at.sent[0]).toContain("`src/a.ts:6`");
  });

  it("looks again after git failed once, and no longer says so", async () => {
    const at = reading();
    await screen.findByRole("article", { name: "src/a.ts" });
    at.error = "index.lock exists";
    await later();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't look for newer changes: index.lock exists");
    at.error = "";
    at.count = 1;
    await later();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("1 file has changed");
  });

  it("shows the edits by itself while there was nothing to read", async () => {
    const at = reading(null);
    await screen.findByText(/No changes in this scope/);
    at.file = changed;
    at.count = 1;
    await later();
    expect(await screen.findByRole("article", { name: "src/a.ts" })).toBeTruthy();
  });

  it("waits with the newest while you write a comment, whose line is of the diff you read", async () => {
    const at = reading();
    await screen.findByRole("article", { name: "src/a.ts" });
    commentOnLine(5);
    at.count = 2;
    await later();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Show the newest/ }).disabled).toBe(true);
  });
});

describe("a folder that sessions share (SS7)", () => {
  const at = (path: string, self: boolean, ...others: string[]) => ({ ...changed, path, editors: { self, others } });
  const shared = (files: FileDiff[]) =>
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        lines={noLines}
        revert={noRevert}
        open={noOpen}
        sessionId={sid}
        link={link}
        reviewed={done}
        send={noSend}
        diff={() => Promise.resolve(files)}
      />,
    );
  const approve = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Approve/ });

  it("shows this session's files first, and the others' apart, with whose they are and no Revert", async () => {
    shared([
      at("a.ts", false, "Refund emails"),
      at("b.ts", true),
      at("c.ts", true, "Refund emails", "Webhooks"),
      at("d.ts", false),
    ]);
    await screen.findByRole("article", { name: "a.ts" });
    expect(screen.getAllByRole("article").map((el) => el.getAttribute("aria-label"))).toEqual([
      "b.ts",
      "c.ts",
      "d.ts",
      "a.ts",
    ]);
    const said = (path: string) => screen.getByRole("article", { name: path }).previousElementSibling?.textContent;
    expect(said("a.ts")).toBe("Not from this session · Refund emails edited this. Approve and Revert leave it alone.");
    expect(said("c.ts")).toContain("Refund emails and Webhooks edited this too");
    expect(said("d.ts")).toContain("Not known whose");
    const revertable = (path: string) =>
      within(screen.getByRole("article", { name: path })).queryByRole("button", { name: "Revert hunk" }) !== null;
    expect(["a.ts", "b.ts", "c.ts", "d.ts"].map(revertable)).toEqual([false, true, true, true]);
    expect(approve().disabled).toBe(false);
  });

  it("has nothing to approve when all of it is the others'", async () => {
    shared([at("a.ts", false, "Refund emails")]);
    await screen.findByRole("article", { name: "a.ts" });
    expect(approve().disabled).toBe(true);
  });
});
