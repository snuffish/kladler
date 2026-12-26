import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, it } from "vitest";
import { changeOf } from "../src/card-change.js";
import { CardBroker } from "../src/cards.js";
import type { ApprovalCard, Card } from "../src/protocol.js";

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "mv-change-"));
});

const file = (text: string, name = "vat.ts") => {
  writeFileSync(join(cwd, name), text);
  return join(cwd, name);
};

/** What the card of this call shows, a line as "-15 text"; "…" for lines left out. */
function shown(tool: string, input: Record<string, unknown>) {
  const cards: Card[] = [];
  const broker = new CardBroker({ onCard: (c) => cards.push(c), onClosed: () => {} }, new Set(), cwd);
  void broker.canUseTool(tool, input, { signal: new AbortController().signal, toolUseID: "t" } as never);
  const { change } = cards[0] as ApprovalCard;
  if (!change) return null;
  const sign = { same: " ", add: "+", del: "-" };
  const lines = change.lines.map((l) => (l.kind === "gap" ? "…" : `${sign[l.kind]}${l.n ?? ""} ${l.text}`));
  return { path: change.path, isNew: change.isNew, lines };
}

it("shows an edit's old and new lines whole, with their numbers and the line beside them", () => {
  const file_path = file("a\nb\nconst x = old(1);\nc\nd\n");
  expect(shown("Edit", { file_path, old_string: "old(1)", new_string: "neu(1);\nmore($&)" })).toEqual({
    path: "vat.ts",
    isNew: false,
    lines: [" 2 b", "-3 const x = old(1);", "+3 const x = neu(1);", "+4 more($&);", " 5 c"],
  });
});

it("shows every place an edit changes, and each edit of several", () => {
  const file_path = file("x\n1\n2\n3\nx\n");
  const everywhere = shown("Edit", { file_path, old_string: "x", new_string: "y", replace_all: true });
  expect(everywhere?.lines).toEqual(["-1 x", "+1 y", " 2 1", "…", " 4 3", "-5 x", "+5 y"]);
  const edits = [
    { old_string: "1", new_string: "one" },
    { old_string: "one\n2", new_string: "one\ntwo" },
  ];
  expect(shown("MultiEdit", { file_path, edits })?.lines).toEqual([" 1 x", "-2 1", "-3 2", "+2 one", "+3 two", " 4 3"]);
});

it("shows a new file whole, and of one that is there only what a write changes", () => {
  const made = shown("Write", { file_path: join(cwd, "new.ts"), content: "a\nb\n" });
  expect(made).toEqual({ path: "new.ts", isNew: true, lines: ["+1 a", "+2 b"] });
  const file_path = file("a\nb\nc\nd\n");
  expect(shown("Write", { file_path, content: "a\nb\nc\nD\n" })?.lines).toEqual([" 3 c", "-4 d", "+4 D"]);
  expect(shown("Write", { file_path, content: "" })?.lines).toEqual(["-1 a", "-2 b", "-3 c", "-4 d"]);
});

it("shows what is asked for as it is when the file has no such text, or can't be read", () => {
  const file_path = file("other\n");
  expect(shown("Edit", { file_path, old_string: "a\nb", new_string: "a\nc" })?.lines).toEqual(["  a", "- b", "+ c"]);
  expect(shown("Write", { file_path: cwd, content: "a" })).toMatchObject({ isNew: false, lines: ["+ a"] });
});

it("takes a line out whole when nothing comes in its place", () => {
  const file_path = file("a\nfoo\nb\n");
  expect(shown("Edit", { file_path, old_string: "foo", new_string: "" })?.lines).toEqual([" 1 a", "-2 foo", " 2 b"]);
});

it("says that a write changes how the lines end, which no line shows", () => {
  const file_path = file("a\r\nb\r\n");
  expect(changeOf("Write", { file_path, content: "a\nb\n" }, cwd)).toMatchObject({ lines: [], endings: "LF" });
  expect(changeOf("Edit", { file_path, old_string: "a\nb", new_string: "a\nc" }, cwd)).not.toHaveProperty("endings");
});

it.skipIf(process.platform === "win32")(
  "doesn't wait for a file that never ends, nor read one on another computer",
  () => {
    const pipe = join(cwd, "pipe");
    execFileSync("mkfifo", [pipe]);
    expect(shown("Write", { file_path: pipe, content: "a" })?.lines).toEqual(["+ a"]);
    expect(shown("Write", { file_path: "//host/share/a", content: "a" })).toMatchObject({
      isNew: false,
      lines: ["+ a"],
    });
  },
);

it("names a file outside the folder by its whole path, and shows no change of a command", () => {
  expect(shown("Write", { file_path: "/nowhere/a.ts", content: "a" })?.path).toBe("/nowhere/a.ts");
  expect(shown("Bash", { command: "npm test" })).toBeNull();
});
