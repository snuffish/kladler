import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheRepo, storeBlob } from "@moonvane/core";
import { diffTrees, treeOf } from "@moonvane/core/diff";
import { describe, expect, it } from "vitest";
import { landingOf, placeReview } from "../src/landing.js";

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
    const files = await pushed(
      { "a.ts": rows },
      { "a.ts": ["new", ...rows.slice(0, 20), "between", ...rows.slice(20)] },
    );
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

describe("a review written before a push", () => {
  const ref = { organization: "shop", projectId: "p1", repositoryId: "r1", id: 7 };
  const text = (lines: string[]) => `${lines.join("\n")}\n`;
  const blobId = (t: string) =>
    createHash("sha1")
      .update(`blob ${Buffer.byteLength(t)}\0${t}`)
      .digest("hex");
  const FIRST = text(rows);
  const SECOND = text(["new 1", "new 2", ...rows.map((r) => (r === "row 20" ? "row twenty" : r))]);
  /** Two pushes: the second puts two lines on top and changes row 20. */
  const devOps = (async (input: string | URL | Request) => {
    const url = String(input);
    const json = (body: unknown) => Response.json(body);
    const change = (from: string | null, to: string) => ({
      changeType: from === null ? "add" : "edit",
      changeTrackingId: 5,
      item: { path: "/a.ts", objectId: blobId(to), ...(from === null ? {} : { originalObjectId: blobId(from) }) },
    });
    if (url.includes("/iterations?"))
      return json({
        value: [
          { id: 1, sourceRefCommit: { commitId: "c1" }, author: { displayName: "Anna" } },
          { id: 2, sourceRefCommit: { commitId: "c2" }, author: { displayName: "Anna" } },
        ],
      });
    if (url.includes("/iterations/1/commits")) return json({ value: [{ commitId: "c1", comment: "Add rows" }] });
    if (url.includes("/iterations/2/commits"))
      return json({
        value: [
          { commitId: "c2", comment: "Add a header\n\nWhy" },
          { commitId: "c1", comment: "Add rows" },
        ],
      });
    if (url.includes("/iterations/1/changes")) return json({ changeEntries: [change(null, FIRST)] });
    if (url.includes("$compareTo=1&")) return json({ changeEntries: [change(FIRST, SECOND)] });
    if (url.includes("/iterations/2/changes")) return json({ changeEntries: [change(null, SECOND)] });
    return new Response([FIRST, SECOND].find((t) => url.includes(blobId(t))));
  }) as typeof fetch;
  const place = async (comments: Parameters<typeof placeReview>[1]["comments"], read: string) =>
    placeReview(
      ref,
      { comments, read },
      "Bearer t",
      devOps,
      await cacheRepo(join(mkdtempSync(join(tmpdir(), "kd-profile-")), "pull-blobs")),
    );
  const at = (line: number, head: string) => ({ path: "a.ts", line, removed: false, text: "Why?", head });

  it("ties each comment to its own push, and tells what was pushed since and where each lands", async () => {
    const reply = { path: "a.ts", line: 1, removed: false, text: "Yes", thread: 4 };
    const { comments, newer } = await place([at(8, "c1"), at(20, "c1"), at(10, "c2"), reply], "c1");
    expect(comments).toEqual([
      { ...at(8, "c1"), endOffset: 6, on: { iteration: 1, trackingId: 5 } },
      { ...at(20, "c1"), endOffset: 7, on: { iteration: 1, trackingId: 5 } },
      { ...at(10, "c2"), endOffset: 6, on: { iteration: 2, trackingId: 5 } },
      reply,
    ]);
    expect(newer).toEqual({
      head: "c2",
      by: "Anna",
      commits: ["Add a header"],
      range: { from: 1, to: 2 },
      landings: [{ path: "a.ts", line: 10 }, null, { path: "a.ts", line: 10 }, { path: "a.ts", line: 1 }],
    });
  });

  it("has nothing newer to tell when all of it is on the latest push, and does of a vote alone on an earlier one", async () => {
    expect((await place([at(10, "c2")], "c2")).newer).toBeNull();
    expect((await place([], "c1")).newer).toMatchObject({ head: "c2", landings: [] });
    await expect(place([at(1, "gone")], "c2")).rejects.toThrow("doesn't list the push you reviewed yet");
  });
});
