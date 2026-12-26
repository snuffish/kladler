import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  blobBase64,
  blobLines,
  branchBase,
  diffSince,
  hunkOf,
  revertHunk,
  git as run,
  snapshot,
  withGenerated,
} from "../src/diff.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  });

function repo(files: Record<string, string | Buffer>): string {
  const cwd = mkdtempSync(join(tmpdir(), "core-diff-"));
  git(cwd, "init", "-q");
  for (const [name, body] of Object.entries(files)) writeFileSync(join(cwd, name), body);
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  return cwd;
}

const lines = (n: number, tag = "line") => Array.from({ length: n }, (_, i) => `${tag} ${i + 1}`).join("\n");

describe("git", () => {
  it("fails with git's own reason when git stops before it has read what it was sent", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    // More than a pipe holds, so the write is still going on when git ends.
    const sent = "x".repeat(4 * 1024 * 1024);
    await expect(run(cwd, ["hash-object", "--no-such-option"], undefined, sent)).rejects.toThrow(
      /git hash-object failed in .*unknown option/,
    );
  });
});

describe("diffSince", () => {
  it("numbers the lines of a changed hunk on both sides", async () => {
    const cwd = repo({ "a.txt": `${lines(10)}\n` });
    writeFileSync(join(cwd, "a.txt"), `${lines(10).replace("line 5", "five")}\n`);
    const [file] = await diffSince(cwd, "HEAD");
    expect(file).toMatchObject({ path: "a.txt", status: "modified", binary: false, added: 1, removed: 1 });
    const hunk = file?.hunks[0];
    expect(hunk).toMatchObject({ oldStart: 2, oldLines: 7, newStart: 2, newLines: 7 });
    expect(hunk?.lines.filter((l) => l.kind !== "context")).toEqual([
      { kind: "del", text: "line 5", old: 5 },
      { kind: "add", text: "five", new: 5 },
    ]);
    expect(hunk?.lines.at(-1)).toEqual({ kind: "context", text: "line 8", old: 8, new: 8 });
  });

  it("names each file's blob as it is now, so a later edit gives a new one", async () => {
    const cwd = repo({ "a.txt": "a\n", "old.txt": "same\n" });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    renameSync(join(cwd, "old.txt"), join(cwd, "new.txt"));
    const [edited, renamed] = await diffSince(cwd, "HEAD");
    expect(edited?.blob).toBe(git(cwd, "hash-object", "a.txt").trim());
    // An exact rename has no index line: the content didn't change.
    expect(renamed).toMatchObject({ path: "new.txt", blob: null });
    writeFileSync(join(cwd, "a.txt"), "c\n");
    expect((await diffSince(cwd, "HEAD"))[0]?.blob).toBe(git(cwd, "hash-object", "a.txt").trim());
  });

  it("reads a file's lines by the blob id a diff gave, and refuses anything else", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    writeFileSync(join(cwd, "a.txt"), "one\ntwo\n");
    const [file] = await diffSince(cwd, "HEAD");
    expect(await blobLines(cwd, file?.blob ?? "")).toEqual(["one", "two"]);
    await expect(blobLines(cwd, "HEAD:a.txt")).rejects.toThrow("Not a git blob id");
    await expect(blobLines(cwd, "--help")).rejects.toThrow("Not a git blob id");
  });

  it("names the blob a binary file had before, and reads both as bytes", async () => {
    const [was, now] = [Buffer.from([0, 0xff, 1]), Buffer.from([0, 0xfe, 2, 3])];
    const cwd = repo({ "a.png": was, "gone.png": was, "a.txt": "a\n" });
    writeFileSync(join(cwd, "a.png"), now);
    writeFileSync(join(cwd, "a.txt"), "b\n");
    writeFileSync(join(cwd, "new.png"), Buffer.from([0, 7]));
    rmSync(join(cwd, "gone.png"));
    const files = new Map((await diffSince(cwd, "HEAD")).map((f) => [f.path, f]));
    expect(await blobBase64(cwd, files.get("a.png")?.oldBlob ?? "")).toBe(was.toString("base64"));
    expect(await blobBase64(cwd, files.get("a.png")?.blob ?? "")).toBe(now.toString("base64"));
    expect(await blobBase64(cwd, files.get("gone.png")?.oldBlob ?? "")).toBe(was.toString("base64"));
    expect(files.get("new.png")).not.toHaveProperty("oldBlob");
    expect(files.get("a.txt")).not.toHaveProperty("oldBlob");
    await expect(blobBase64(cwd, "HEAD:a.png")).rejects.toThrow("Not a git blob id");
    await expect(blobBase64(cwd, "1".repeat(40))).rejects.toThrow(/fatal: .*1{40}/);
  });

  it("counts untracked files as added and leaves ignored ones out", async () => {
    const cwd = repo({ ".gitignore": "build/\n" });
    writeFileSync(join(cwd, "new.ts"), "export {};\n");
    mkdirSync(join(cwd, "build"));
    writeFileSync(join(cwd, "build", "out.js"), "x\n");
    const files = await diffSince(cwd, "HEAD");
    expect(files.map((f) => [f.path, f.status, f.added])).toEqual([["new.ts", "added", 1]]);
  });

  it("finds deletions, renames, binary files and paths git quotes", async () => {
    const cwd = repo({ "gone.txt": "bye\n", "old.txt": `${lines(20)}\n`, "pic.bin": Buffer.from([0, 1, 2]) });
    rmSync(join(cwd, "gone.txt"));
    renameSync(join(cwd, "old.txt"), join(cwd, "new.txt"));
    writeFileSync(join(cwd, "pic.bin"), Buffer.from([0, 9, 9]));
    writeFileSync(join(cwd, 'tab\there "ö".txt'), "hi\n");
    writeFileSync(join(cwd, "with space.txt"), "hi\n");
    const files = await diffSince(cwd, "HEAD");
    expect(files.map((f) => ({ path: f.path, oldPath: f.oldPath, status: f.status, binary: f.binary }))).toEqual([
      { path: "gone.txt", oldPath: undefined, status: "deleted", binary: false },
      { path: "new.txt", oldPath: "old.txt", status: "renamed", binary: false },
      { path: "pic.bin", oldPath: undefined, status: "modified", binary: true },
      { path: 'tab\there "ö".txt', oldPath: undefined, status: "added", binary: false },
      { path: "with space.txt", oldPath: undefined, status: "added", binary: false },
    ]);
  });

  it("marks a line that ends without a newline, mid-hunk too", async () => {
    const cwd = repo({ "a.txt": "one\ntwo" });
    writeFileSync(join(cwd, "a.txt"), "one\nthree\nfour\n");
    const lines = (await diffSince(cwd, "HEAD"))[0]?.hunks[0]?.lines;
    expect(lines).toEqual([
      { kind: "context", text: "one", old: 1, new: 1 },
      { kind: "del", text: "two", old: 2, noNewline: true },
      { kind: "add", text: "three", new: 2 },
      { kind: "add", text: "four", new: 3 },
    ]);
  });

  it("does not take a removed line that looks like a header for one", async () => {
    const cwd = repo({ "a.md": "--- a/x\n+++ b/x\nkeep\n" });
    writeFileSync(join(cwd, "a.md"), "keep\n");
    const [file] = await diffSince(cwd, "HEAD");
    expect(file?.removed).toBe(2);
    expect(file?.hunks[0]?.lines.map((l) => l.text)).toEqual(["--- a/x", "+++ b/x", "keep"]);
  });

  it("errors on a folder that is not a git checkout", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "core-diff-"));
    await expect(diffSince(cwd, "HEAD")).rejects.toThrow(/git rev-parse failed/);
  });

  it("refuses a base that git would read as an option", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    await expect(diffSince(cwd, "--output=x")).rejects.toThrow(/Not a git revision/);
  });
});

describe("snapshot", () => {
  it("shows only what changed since an earlier snapshot", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    const reviewed = await snapshot(cwd);
    writeFileSync(join(cwd, "c.txt"), "c\n");
    expect((await diffSince(cwd, reviewed)).map((f) => f.path)).toEqual(["c.txt"]);
  });

  it("sees a same-size edit made in the second the index was written", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    // Without ctime, only the index being as new as the file tells git to look again.
    git(cwd, "config", "core.trustctime", "false");
    const then = new Date(2026, 0, 1);
    utimesSync(join(cwd, "a.txt"), then, then);
    git(cwd, "update-index", "--refresh");
    writeFileSync(join(cwd, "a.txt"), "b\n");
    utimesSync(join(cwd, "a.txt"), then, then);
    utimesSync(join(cwd, ".git", "index"), then, then);
    expect((await diffSince(cwd, "HEAD")).map((f) => f.path)).toEqual(["a.txt"]);
  });

  it("leaves what the user staged as it was", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    writeFileSync(join(cwd, "a.txt"), "staged\n");
    git(cwd, "add", "a.txt");
    writeFileSync(join(cwd, "a.txt"), "not staged\n");
    writeFileSync(join(cwd, "b.txt"), "untracked\n");
    const before = git(cwd, "status", "--porcelain");
    await snapshot(cwd);
    expect(git(cwd, "status", "--porcelain")).toBe(before);
    expect(git(cwd, "diff", "--cached", "--name-only")).toBe("a.txt\n");
  });

  it("works before the first commit", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "core-diff-"));
    git(cwd, "init", "-q");
    const empty = await snapshot(cwd);
    writeFileSync(join(cwd, "a.txt"), "a\n");
    expect((await diffSince(cwd, empty)).map((f) => f.path)).toEqual(["a.txt"]);
  });

  it("captures later edits and additions across repeated snapshots on the same repository", async () => {
    const cwd = repo({ "a.txt": "one\n" });
    const first = await snapshot(cwd);
    writeFileSync(join(cwd, "a.txt"), "two\n");
    writeFileSync(join(cwd, "b.txt"), "new\n");
    const second = await snapshot(cwd);
    expect(second).not.toBe(first);
    expect((await diffSince(cwd, first)).map((f) => [f.path, f.status])).toEqual([
      ["a.txt", "modified"],
      ["b.txt", "added"],
    ]);
    writeFileSync(join(cwd, "b.txt"), "newer\n");
    expect((await diffSince(cwd, second)).map((f) => [f.path, f.status])).toEqual([["b.txt", "modified"]]);
  });
});

describe("withGenerated", () => {
  it("adds what .gitattributes say of linguist-generated, from the repository's root, and nothing where they don't", async () => {
    const cwd = repo({
      ".gitattributes":
        "*.gen.ts linguist-generated\nkept.gen.ts -linguist-generated\nout/** linguist-generated=true\n",
    });
    mkdirSync(join(cwd, "out"));
    mkdirSync(join(cwd, "app"));
    for (const name of ["a.gen.ts", "kept.gen.ts", "out/x.js", "plain.ts"]) writeFileSync(join(cwd, name), "x\n");
    const files = await withGenerated(join(cwd, "app"), await diffSince(cwd, "HEAD"));
    expect(files.map((f) => [f.path, f.generated])).toEqual([
      ["a.gen.ts", true],
      ["kept.gen.ts", false],
      ["out/x.js", true],
      ["plain.ts", undefined],
    ]);
  });
});

describe("branchBase", () => {
  it("is where the branch left main, so the diff from it holds the branch's commits and what isn't committed", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    git(cwd, "branch", "-M", "main");
    git(cwd, "switch", "-q", "-c", "feature");
    writeFileSync(join(cwd, "b.txt"), "b\n");
    git(cwd, "add", "b.txt");
    git(cwd, "commit", "-q", "-m", "b");
    git(cwd, "switch", "-q", "main");
    writeFileSync(join(cwd, "later-on-main.txt"), "x\n");
    git(cwd, "add", "--all");
    git(cwd, "commit", "-q", "-m", "main moves on");
    git(cwd, "switch", "-q", "feature");
    writeFileSync(join(cwd, "c.txt"), "c\n");
    const files = await diffSince(cwd, await branchBase(cwd));
    expect(files.map((f) => f.path)).toEqual(["b.txt", "c.txt"]);
  });

  it("prefers the branch origin/HEAD names", async () => {
    const upstream = repo({ "a.txt": "a\n" });
    git(upstream, "branch", "-M", "trunk");
    const cwd = mkdtempSync(join(tmpdir(), "core-diff-"));
    execFileSync("git", ["clone", "-q", upstream, cwd]);
    expect(await branchBase(cwd)).toBe(git(cwd, "rev-parse", "origin/trunk").trim());
  });

  it("errors when there is no main line to compare with", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    git(cwd, "branch", "-M", "work");
    await expect(branchBase(cwd)).rejects.toThrow(/No main branch/);
  });
});

describe("revertHunk", () => {
  const read = (cwd: string, name: string) => readFileSync(join(cwd, name), "utf8");

  it("takes one hunk back out and leaves the file's other changes", async () => {
    const cwd = repo({ "a.txt": `${lines(30)}\n` });
    writeFileSync(join(cwd, "a.txt"), `${lines(30).replace("line 3", "three").replace("line 27", "twenty-seven")}\n`);
    const [file] = await diffSince(cwd, "HEAD");
    expect(file?.hunks).toHaveLength(2);
    await revertHunk(cwd, "a.txt", hunkOf(file?.hunks[1]));
    expect(read(cwd, "a.txt")).toBe(`${lines(30).replace("line 3", "three")}\n`);
  });

  it("leaves what the user staged as it was", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    git(cwd, "add", "a.txt");
    const [file] = await diffSince(cwd, "HEAD");
    await revertHunk(cwd, "a.txt", hunkOf(file?.hunks[0]));
    expect(read(cwd, "a.txt")).toBe("a\n");
    expect(git(cwd, "diff", "--cached", "--name-only").trim()).toBe("a.txt");
  });

  it("works on a path git quotes, a file without a last newline, and from a folder below the top", async () => {
    const cwd = repo({ "smörgås bord.txt": "one\ntwo" });
    mkdirSync(join(cwd, "sub"));
    writeFileSync(join(cwd, "smörgås bord.txt"), "one\nTWO");
    const [file] = await diffSince(cwd, "HEAD");
    await revertHunk(join(cwd, "sub"), "smörgås bord.txt", hunkOf(file?.hunks[0]));
    expect(read(cwd, "smörgås bord.txt")).toBe("one\ntwo");
  });

  it("refuses a hunk the file has moved on from, and changes nothing", async () => {
    const cwd = repo({ "a.txt": `${lines(5)}\n` });
    writeFileSync(join(cwd, "a.txt"), `${lines(5).replace("line 3", "three")}\n`);
    const [file] = await diffSince(cwd, "HEAD");
    writeFileSync(join(cwd, "a.txt"), `${lines(5).replace("line 3", "THREE")}\n`);
    await expect(revertHunk(cwd, "a.txt", hunkOf(file?.hunks[0]))).rejects.toThrow(/no longer matches a\.txt/);
    expect(read(cwd, "a.txt")).toBe(`${lines(5).replace("line 3", "THREE")}\n`);
  });

  it("brings a deleted file back as it was, and removes a new one", async () => {
    const cwd = repo({ "gone.sh": "#!/bin/sh\necho hi" });
    chmodSync(join(cwd, "gone.sh"), 0o755);
    git(cwd, "commit", "-qam", "a program");
    rmSync(join(cwd, "gone.sh"));
    mkdirSync(join(cwd, "new"));
    writeFileSync(join(cwd, "new", "a.txt"), "a\n");
    const [gone, made] = await diffSince(cwd, "HEAD");
    await revertHunk(cwd, "gone.sh", hunkOf(gone?.hunks[0]));
    expect(read(cwd, "gone.sh")).toBe("#!/bin/sh\necho hi");
    expect(statSync(join(cwd, "gone.sh")).mode & 0o111).toBe(0o111);
    await revertHunk(cwd, "new/a.txt", hunkOf(made?.hunks[0]));
    expect(existsSync(join(cwd, "new", "a.txt"))).toBe(false);
  });

  it("neither writes over a file that is there again nor removes one with other content", async () => {
    const cwd = repo({ "gone.txt": "a\n" });
    rmSync(join(cwd, "gone.txt"));
    writeFileSync(join(cwd, "new.txt"), "1\n");
    const [gone, made] = await diffSince(cwd, "HEAD");
    writeFileSync(join(cwd, "gone.txt"), "mine\n");
    writeFileSync(join(cwd, "new.txt"), "1\n2\n");
    await expect(revertHunk(cwd, "gone.txt", hunkOf(gone?.hunks[0]))).rejects.toThrow(/no longer matches/);
    await expect(revertHunk(cwd, "new.txt", hunkOf(made?.hunks[0]))).rejects.toThrow(/no longer matches/);
    expect([read(cwd, "gone.txt"), read(cwd, "new.txt")]).toEqual(["mine\n", "1\n2\n"]);
  });

  it("refuses a path outside the repository and a hunk it can't read", async () => {
    const cwd = repo({ "a.txt": "a\n" });
    const hunk = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: "add", text: "a" }] };
    await expect(revertHunk(cwd, "../a.txt", hunkOf(hunk))).rejects.toThrow("Not a path in the repository");
    await expect(revertHunk(cwd, "/etc/hosts", hunkOf(hunk))).rejects.toThrow("Not a path in the repository");
    expect(() => hunkOf({ ...hunk, oldStart: -1 })).toThrow("can't read");
    expect(() => hunkOf({ ...hunk, lines: [{ kind: "add", text: "a\n+b" }] })).toThrow("can't read");
    expect(() => hunkOf({ ...hunk, whole: { change: "added", mode: "100644\n+x" } })).toThrow("can't read");
    expect(() => hunkOf(null)).toThrow("can't read");
  });
});
