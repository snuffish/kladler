import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheRepo, storeBlob } from "@moonvane/core";
import { diffTrees, treeOf } from "@moonvane/core/diff";
import { describe, expect, it } from "vitest";
import { landingOf } from "../src/landing.js";

const rows = Array.from({ length: 40 }, (_, i) => `row ${i + 1}`);

/** Git's own diff between two pushes, each a map of paths to lines. */
async function pushed(before: Record<string, string[]>, after: Record<string, string[]>) {
  const repo = await cacheRepo(join(mkdtempSync(join(tmpdir(), "kd-profile-")), "pull-blobs"));
  const tree = async (files: Record<string, string[]>) => {
    const entries: { path: string; blob: string }[] = [];
    for (const [path, lines] of Object.entries(files))
      entries.push({ path, blob: await storeBlob(repo, Buffer.from(`${lines.join("\n")}\n`)) });
    return treeOf(repo, entries);
  };
  return diffTrees(repo, await tree(before), await tree(after));
}

describe("where a comment lands after a newer push", () => {
  it("follows its line past lines added and removed above it", async () => {
    const after = ["new 1", "new 2", ...rows.slice(0, 9), ...rows.slice(10), "last"];
    const files = await pushed({ "a.ts": rows }, { "a.ts": after });
    for (const line of [1, 9, 11, 25, 40])
      expect(after[(landingOf(files, { path: "a.ts", line })?.line ?? 0) - 1]).toBe(rows[line - 1]);
    expect(landingOf(files, { path: "a.ts", line: 10 })).toBeNull();
  });

  it("is nowhere when its line was changed", async () => {
    const files = await pushed({ "a.ts": rows }, { "a.ts": rows.map((r) => (r === "row 20" ? "row twenty" : r)) });
    expect(landingOf(files, { path: "a.ts", line: 20 })).toBeNull();
    expect(landingOf(files, { path: "a.ts", line: 21 })).toEqual({ path: "a.ts", line: 21 });
  });

  it("keeps several lines together, and not when something came between them", async () => {
    const files = await pushed({ "a.ts": rows }, { "a.ts": ["new", ...rows.slice(0, 20), "between", ...rows.slice(20)] });
    expect(landingOf(files, { path: "a.ts", line: 10, end: 12 })).toEqual({ path: "a.ts", line: 11, end: 13 });
    expect(landingOf(files, { path: "a.ts", line: 19, end: 22 })).toBeNull();
  });

  it("goes along with a renamed file, stays in one nobody touched, and is nowhere in a deleted one", async () => {
    const files = await pushed(
      { "a.ts": rows, "gone.ts": ["bye"], "same.ts": ["same"] },
      { "b.ts": ["new", ...rows], "same.ts": ["same"] },
    );
    expect(landingOf(files, { path: "a.ts", line: 3 })).toEqual({ path: "b.ts", line: 4 });
    expect(landingOf(files, { path: "same.ts", line: 1 })).toEqual({ path: "same.ts", line: 1 });
    expect(landingOf(files, { path: "gone.ts", line: 1 })).toBeNull();
  });
});
