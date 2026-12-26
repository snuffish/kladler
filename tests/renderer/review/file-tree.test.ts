import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { filesUnder, type Holder, inListOrder, type Row, rowsOf, turn } from "../../../src/renderer/review/tree.js";

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: null, hunks: [] },
});
const files = [
  "src/web/pay.ts",
  "README.md",
  "package-lock.json",
  "src/api/routes/pay.ts",
  "src/web/cart/total.ts",
  "docs/a/b/pay.md",
  "src/web/Api.ts",
].map(file);
const NONE: ReadonlySet<string> = new Set();

/** The rows as the list draws them: each as far in as its depth, a folder with its slash, and + before a folded one. */
const drawn = (rows: Row[]) =>
  rows.map((row) => {
    const says = {
      file: () => (row.kind === "file" ? row.file.path.split("/").at(-1) : ""),
      folder: () => (row.kind === "folder" ? `${row.folder.name}/` : ""),
      chapter: () => (row.kind === "chapter" ? `${row.at + 1} ${row.chapter.title} (${row.files.length})` : ""),
      generated: () => (row.kind === "generated" ? `generated (${row.files.length})` : ""),
      whose: () => (row.kind === "whose" ? row.title : ""),
    }[row.kind]();
    return `${"  ".repeat(row.depth)}${row.kind !== "file" && !row.open ? "+" : ""}${says}`;
  });

describe("rowsOf", () => {
  it("puts the files under whose they are where sessions share the folder, this session's first, and folds each apart", () => {
    const by = (path: string, self: boolean, ...others: string[]) => ({ ...file(path), editors: { self, others } });
    const shared = [
      by("src/mail.ts", false, "Refund emails"),
      by("src/vat.ts", true),
      by("src/both.ts", true, "Refund emails"),
      by("dist.txt", false),
    ];
    expect(drawn(rowsOf(shared, null, { turned: new Set(["others: src/"]), at: 0 }))).toEqual([
      "This session, 2",
      "  src/",
      "    both.ts",
      "    vat.ts",
      "Not known whose, 1",
      "  dist.txt",
      "Others in this folder, 1",
      "  +src/",
    ]);
    expect(inListOrder(shared, null).map((f) => f.path)).toEqual([
      "src/both.ts",
      "src/vat.ts",
      "dist.txt",
      "src/mail.ts",
    ]);
    expect(filesUnder(shared, null)(rowsOf(shared, null, null)[1] as Holder).map((f) => f.path)).toEqual([
      "src/both.ts",
      "src/vat.ts",
    ]);
  });

  it("has each folder's folders, then its files, by name, joins a folder that holds only another, and ends on the generated files", () => {
    const rows = rowsOf(files, null, { turned: NONE, at: 0 });
    expect(drawn(rows)).toEqual([
      "docs/a/b/",
      "  pay.md",
      "src/",
      "  api/routes/",
      "    pay.ts",
      "  web/",
      "    cart/",
      "      total.ts",
      "    Api.ts",
      "    pay.ts",
      "README.md",
      "+generated (1)",
    ]);
    expect(rows.flatMap((row) => (row.kind === "folder" ? [row.folder.path] : []))).toEqual([
      ...["docs/a/b/", "src/", "src/api/routes/", "src/web/", "src/web/cart/"],
    ]);
  });

  it("leaves out what a folded row holds, and opens the generated files on a press", () => {
    const turned = ["src/web/", "docs/a/b/", "generated files"].reduce(turn, NONE);
    expect(drawn(rowsOf(files, null, { turned, at: 0 }))).toEqual([
      "+docs/a/b/",
      "src/",
      "  api/routes/",
      "    pay.ts",
      "  +web/",
      "README.md",
      "generated (1)",
      "  package-lock.json",
    ]);
    expect(turn(turn(NONE, "src/"), "src/")).toEqual(NONE);
  });

  it("keeps a deleted file apart from the folder that took its name", () => {
    const rows = rowsOf(["src/pay", "src/pay/index.ts"].map(file), null, null);
    expect(drawn(rows)).toEqual(["src/", "  pay/", "    index.ts", "  pay"]);
    expect(new Set(rows.map((row) => row.id)).size).toBe(4);
  });

  const chapters = [
    { title: "Gone", minutes: 1, paths: ["src/gone.ts"] },
    { title: "Web", minutes: 5, paths: ["src/web/pay.ts", "src/web/cart/total.ts", "src/web/Api.ts"] },
    { title: "Routes", minutes: 2, paths: ["src/api/routes/pay.ts"] },
  ];

  it("goes by Claude's chapters, one open at a time, its order inside them, and the files in none after", () => {
    expect(drawn(rowsOf(files, chapters, { turned: NONE, at: 2 }))).toEqual([
      "+2 Web (3)",
      "3 Routes (1)",
      "  src/api/routes/",
      "    pay.ts",
      "README.md",
      "docs/a/b/",
      "  pay.md",
      "+generated (1)",
    ]);
    // The first chapter has no file here, so the first that does is open.
    expect(drawn(rowsOf(files, chapters, { turned: NONE, at: 0 })).slice(0, 6)).toEqual([
      "2 Web (3)",
      "  src/web/",
      "    pay.ts",
      "    cart/",
      "      total.ts",
      "    Api.ts",
    ]);
    expect(drawn(rowsOf(files, chapters, { turned: NONE, at: null })).slice(0, 2)).toEqual([
      "+2 Web (3)",
      "+3 Routes (1)",
    ]);
  });
});

describe("inListOrder", () => {
  it("has the files as the list goes from its top, folded or not", () => {
    expect(inListOrder(files, null).map((f) => f.path)).toEqual([
      "docs/a/b/pay.md",
      "src/api/routes/pay.ts",
      "src/web/cart/total.ts",
      "src/web/Api.ts",
      "src/web/pay.ts",
      "README.md",
      "package-lock.json",
    ]);
  });
});
