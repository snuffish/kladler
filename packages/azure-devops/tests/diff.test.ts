import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blobLines, cacheRepo, storeBlob } from "@moonvane/core";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { placedOn, pullDiff, rangeOf } from "../src/diff.js";

const blobId = (text: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest("hex");
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

// The cache as main makes it: a new folder in the profile, made a repository on first use.
const cache = () => cacheRepo(join(mkdtempSync(join(tmpdir(), "kd-profile-")), "pull-blobs"));

const OLD = "one\ntwo\nthree\n";
const NEW = "one\n2\nthree\n";
const GONE = "bye\n";
const ADDED = "hello\n";

/** Azure DevOps with one pull request: an edit, a delete, an add and a rename, over two pages of changes. */
function devOps(asked: string[], blobs: Record<string, string> = {}, id = (text: string) => blobId(text)) {
  const contents = { [blobId(OLD)]: OLD, [blobId(NEW)]: NEW, [blobId(GONE)]: GONE, [blobId(ADDED)]: ADDED, ...blobs };
  const entries = [
    {
      changeType: "edit",
      item: { path: "/src/a.txt", objectId: id(NEW), originalObjectId: id(OLD) },
    },
    // A deleted file has no path of its own any more.
    { changeType: "delete", originalPath: "/old.txt", item: { path: null, originalObjectId: blobId(GONE) } },
    { changeType: "add", item: { path: "/new.txt", objectId: blobId(ADDED) } },
    {
      changeType: "rename",
      originalPath: "/b.txt",
      item: { path: "/c.txt", objectId: blobId(OLD), originalObjectId: blobId(OLD) },
    },
    { changeType: "edit", item: { gitObjectType: "tree", path: "/src" } },
    { changeType: "edit", item: { isFolder: true, path: "/docs" } },
  ];
  return (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    if (url.includes("/iterations?")) return json({ value: [{ id: 1 }, { id: 2 }] });
    if (url.includes("/iterations/2/changes")) {
      const skip = Number(new URL(url).searchParams.get("$skip"));
      // Two entries a page, with nextSkip, as Azure DevOps pages a large change list.
      const next = skip + 2 < entries.length ? { nextSkip: skip + 2, nextTop: 2 } : {};
      return json({ changeEntries: entries.slice(skip, skip + 2), ...next });
    }
    const blob = /\/blobs\/([0-9a-fA-F]+)/.exec(url)?.[1]?.toLowerCase() ?? "";
    return new Response(contents[blob] ?? "", { status: contents[blob] === undefined ? 404 : 200 });
  }) as typeof fetch;
}

const ref = { organization: "shop", projectId: "p1", repositoryId: "r1", id: 7 };

describe("a pull request's diff", () => {
  it("has a repository that takes blobs, also for who asks while it is being made", async () => {
    // Git copies the template between making .git and making it a repository, so a big one holds that moment open.
    const template = mkdtempSync(join(tmpdir(), "kd-template-"));
    for (let i = 0; i < 2000; i += 1) writeFileSync(join(template, `${i}`), "");
    vi.stubEnv("GIT_TEMPLATE_DIR", template);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const repo = join(mkdtempSync(join(tmpdir(), "kd-profile-")), "pull-blobs");
    const first = cacheRepo(repo);
    await vi.waitFor(() => expect(existsSync(join(repo, ".git"))).toBe(true), { interval: 1 });
    expect(await storeBlob(await cacheRepo(repo), Buffer.from(OLD))).toBe(blobId(OLD));
    expect(await first).toBe(repo);
  });

  it("diffs its latest iteration's files, renames included, and fetches each blob once", async () => {
    const repo = await cache();
    const asked: string[] = [];
    const files = await pullDiff(ref, null, "Bearer t", devOps(asked), repo);
    expect(files.map((f) => [f.status, f.path, f.oldPath])).toEqual([
      ["renamed", "c.txt", "b.txt"],
      ["added", "new.txt", undefined],
      ["deleted", "old.txt", undefined],
      ["modified", "src/a.txt", undefined],
    ]);
    const edit = files.find((f) => f.path === "src/a.txt");
    expect(edit?.blob).toBe(blobId(NEW));
    expect(edit?.hunks[0]?.lines.map((l) => `${l.kind} ${l.text}`)).toContain("add 2");
    expect(asked[0]).toBe(
      "https://dev.azure.com/shop/p1/_apis/git/repositories/r1/pullRequests/7/iterations?api-version=7.1",
    );
    const blobsAsked = asked.filter((u) => u.includes("/blobs/"));
    expect(blobsAsked).toHaveLength(4);
    await pullDiff(ref, null, "Bearer t", devOps(asked), repo);
    expect(asked.filter((u) => u.includes("/blobs/"))).toHaveLength(4);
    expect(await blobLines(repo, blobId(OLD))).toEqual(["one", "two", "three"]);
    expect(await cacheRepo(repo)).toBe(repo);
  });

  it("diffs one push against another when asked for a range, without asking for the latest", async () => {
    const asked: string[] = [];
    const files = await pullDiff(ref, { from: 1, to: 2 }, "Bearer t", devOps(asked), await cache());
    expect(files).toHaveLength(4);
    expect(asked.some((u) => u.includes("/iterations?"))).toBe(false);
    expect(asked[0]).toContain("/iterations/2/changes?$compareTo=1&");
    expect(rangeOf(undefined)).toBeNull();
    expect(rangeOf({ from: 0, to: 2 })).toEqual({ from: 0, to: 2 });
    for (const bad of [{ from: 2, to: 1 }, { from: -1, to: 1 }, { from: "1", to: 2 }, "1..2"])
      expect(() => rangeOf(bad)).toThrow("A range of pushes");
  });

  it("reads object ids Azure DevOps sends in capitals", async () => {
    const files = await pullDiff(
      ref,
      null,
      "Bearer t",
      devOps([], {}, (t) => blobId(t).toUpperCase()),
      await cache(),
    );
    expect(files.find((f) => f.path === "src/a.txt")?.blob).toBe(blobId(NEW));
  });

  it("refuses a blob whose content isn't the one Azure DevOps named", async () => {
    await expect(
      pullDiff(ref, null, "Bearer t", devOps([], { [blobId(NEW)]: "tampered\n" }), await cache()),
    ).rejects.toThrow(`Azure DevOps sent other content for blob ${blobId(NEW)}`);
  });
});

describe("where a comment's last line ends", () => {
  it("is after the last character of the range's last line, on the side it is on", async () => {
    const at = async (c: { path: string; line: number; end?: number; removed: boolean }) =>
      (await placedOn(ref, 2, [{ ...c, text: "Why?" }], "Bearer t", devOps([]), await cache()))[0]?.endOffset;
    expect(await at({ path: "src/a.txt", line: 1, end: 3, removed: false })).toBe(6);
    expect(await at({ path: "src/a.txt", line: 2, removed: false })).toBe(2);
    expect(await at({ path: "src/a.txt", line: 1, end: 2, removed: true })).toBe(4);
    expect(await at({ path: "old.txt", line: 1, removed: true })).toBe(4);
    // A renamed file's removed lines are found under its new path, as the diff names it.
    expect(await at({ path: "c.txt", line: 3, removed: true })).toBe(6);
    // Gone since the comment was written.
    expect(await at({ path: "src/a.txt", line: 9, removed: false })).toBeUndefined();
  });

  it("leaves out a Windows line end", async () => {
    const crlf = "one\r\ntwo\r\n";
    const blob = blobId(crlf);
    const fetcher = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/iterations?")) return json({ value: [{ id: 1 }] });
      if (url.includes("/changes"))
        return json({ changeEntries: [{ changeType: "add", item: { path: "/w.txt", objectId: blob } }] });
      return new Response(crlf);
    }) as typeof fetch;
    const comment = { path: "w.txt", line: 1, end: 2, removed: false, text: "Why?" };
    const [ended] = await placedOn(ref, 1, [comment], "Bearer t", fetcher, await cache());
    expect(ended?.endOffset).toBe(4);
  });

  it("asks Azure DevOps nothing for replies alone", async () => {
    const asked: string[] = [];
    const reply = { path: "src/a.txt", line: 2, removed: false, text: "Done", thread: 4 };
    expect(await placedOn(ref, 2, [reply], "Bearer t", devOps(asked), await cache())).toEqual([reply]);
    expect(asked).toEqual([]);
  });
});
