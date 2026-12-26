// What becomes of a worktree when its session is archived (decision 0091), on real repositories and processes.

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Worktrees, worktreeRepository } from "../../../src/main/coordinator/worktrees.js";

const BRANCH = "lanes/4211-date-filter";
let top: string;
let root: string;
let web: string;
let tree: string;
let worktrees: Worktrees;
let running: ChildProcess[] = [];

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
const commit = (cwd: string, name: string, text = name) => {
  writeFileSync(join(cwd, name), text);
  git(cwd, "add", name);
  git(cwd, "commit", "-qm", name);
};
const make = async (branch: string) =>
  (await worktrees.make([{ name: "Date filter", branch, folder: web }], () => undefined))[0]?.folder ?? "";
const archive = (cwd = tree, open: string[] = []) => worktrees.remove(cwd, () => open);
const REMOVED = { branch: BRANCH };

beforeEach(async () => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-worktree-end-")));
  root = join(top, "profile", "worktrees");
  web = join(top, "code", "shop-web");
  mkdirSync(web, { recursive: true });
  git(web, "init", "-q", "-b", "main");
  commit(web, ".gitignore", "node_modules\ndist\n.env*\n*.log\n");
  execFileSync("git", ["init", "-q", "--bare", join(top, "remote.git")]);
  git(web, "remote", "add", "origin", join(top, "remote.git"));
  git(web, "push", "-q", "origin", "main");
  worktrees = new Worktrees(root);
  tree = await make(BRANCH);
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const child of running) {
    const gone = once(child, "exit");
    child.kill("SIGKILL");
    await gone;
  }
  running = [];
  rmSync(top, { recursive: true, force: true });
});

/** A program that goes on in `cwd`, as a dev server a session started does. */
async function run(cwd: string): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["-e", "console.log(1); setInterval(() => {}, 1000)"], { cwd });
  running.push(child);
  await once(child.stdout, "data");
  return child;
}

describe("a worktree that was removed outside MoonVane", () => {
  const folders = { checkout: undefined, folders: async () => [top, web] };

  it("comes back from its branch, by the folder's name once git has forgotten it", async () => {
    writeFileSync(join(web, ".worktreeinclude"), ".env\n");
    writeFileSync(join(web, ".env"), "PORT=3000\n");
    commit(tree, "dates.ts");
    git(web, "worktree", "remove", "--force", tree);
    expect(worktrees.isGone(tree)).toBe(true);
    expect(await worktrees.lostFrom(tree, folders)).toMatchObject({
      ...{ commits: 1, branch: { name: BRANCH, pushed: false }, worktreeOf: { checkout: web, folder: web } },
    });
    await worktrees.makeAgain(tree, folders);
    expect(worktrees.isGone(tree)).toBe(false);
    expect(worktreeRepository(root, tree)).toBe(web);
    expect([git(tree, "branch", "--show-current"), git(tree, "status", "--porcelain")]).toEqual([BRANCH, ""]);
    expect(readFileSync(join(tree, ".env"), "utf8")).toBe("PORT=3000\n");
    expect(await worktrees.removedOf(tree)).toBeNull();
  });

  it("comes back on the branch it was on when only its folder was deleted", async () => {
    git(tree, "checkout", "-qb", "fix/zones");
    commit(tree, "zones.ts");
    rmSync(tree, { recursive: true });
    await worktrees.makeAgain(tree, folders);
    expect(git(tree, "branch", "--show-current")).toBe("fix/zones");
  });

  it("can't without its branch or its repository, nor for a folder that is no worktree of MoonVane's", async () => {
    git(web, "worktree", "remove", "--force", tree);
    expect(await worktrees.lostFrom(tree, { checkout: undefined, folders: async () => [top] })).toBeNull();
    git(web, "branch", "-D", BRANCH);
    expect(await worktrees.lostFrom(tree, folders)).toBeNull();
    await expect(worktrees.makeAgain(tree, folders)).rejects.toThrow("found no branch");
    const plain = join(top, "code", "gone");
    expect(worktrees.isGone(plain)).toBe(true);
    expect(await worktrees.lostFrom(plain, folders)).toBeNull();
    await worktrees.makeAgain(plain, folders);
    expect(existsSync(plain)).toBe(false);
  });

  it("comes back from the checkout it was made from, which has its own files", async () => {
    const second = join(top, "code", "shop-web-2");
    git(web, "worktree", "add", "-q", second);
    writeFileSync(join(second, ".worktreeinclude"), ".env\n");
    writeFileSync(join(second, ".env"), "PORT=4000\n");
    git(web, "worktree", "remove", "--force", tree);
    const made = { checkout: second, folders: async () => [] };
    expect(await worktrees.lostFrom(tree, made)).toMatchObject({ worktreeOf: { checkout: second } });
    await worktrees.makeAgain(tree, made);
    expect(readFileSync(join(tree, ".env"), "utf8")).toBe("PORT=4000\n");
  });

  it("stays as it is while only a folder in it is gone, with the work in the rest", async () => {
    mkdirSync(join(tree, "api"));
    commit(tree, "api/a.ts");
    writeFileSync(join(tree, "notes.md"), "mine");
    rmSync(join(tree, "api"), { recursive: true });
    expect(worktrees.isGone(join(tree, "api"))).toBe(true);
    expect(await worktrees.lostFrom(join(tree, "api"), folders)).toBeNull();
    await expect(worktrees.makeAgain(join(tree, "api"), folders)).rejects.toThrow("found no branch");
    expect(readFileSync(join(tree, "notes.md"), "utf8")).toBe("mine");
  });

  it("isn't made again over commits that are on no branch", async () => {
    git(tree, "checkout", "-q", "--detach");
    commit(tree, "dates.ts");
    const head = git(tree, "rev-parse", "HEAD");
    rmSync(tree, { recursive: true });
    expect(await worktrees.lostFrom(tree, folders)).toBeNull();
    await expect(worktrees.makeAgain(tree, folders)).rejects.toThrow("found no branch");
    expect(git(web, "worktree", "list", "--porcelain")).toContain(head);
  });

  it("is made once when two of its sessions ask", async () => {
    git(web, "worktree", "remove", "--force", tree);
    await Promise.all([
      worktrees.makeAgain(tree, folders).then(() => writeFileSync(join(tree, "new.md"), "mine")),
      worktrees.makeAgain(tree, folders),
    ]);
    expect(readFileSync(join(tree, "new.md"), "utf8")).toBe("mine");
    expect(readdirSync(dirname(tree)).filter((name) => name.includes(".left-"))).toEqual([]);
  });

  it("says why it couldn't come back, and can be tried again", async () => {
    git(web, "worktree", "remove", "--force", tree);
    const other = join(top, "code", "other");
    git(web, "worktree", "add", "-q", other, BRANCH);
    await expect(worktrees.makeAgain(tree, folders)).rejects.toThrow(
      /^Its folder was removed outside MoonVane, and can't come back: .*other/s,
    );
    expect(worktrees.isGone(tree)).toBe(true);
    git(web, "worktree", "remove", "--force", other);
    await worktrees.makeAgain(tree, folders);
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
  });

  it("is there again once you put it back yourself, after it couldn't be made again and its branch went", async () => {
    git(web, "worktree", "remove", "--force", tree);
    const other = join(top, "code", "other");
    git(web, "worktree", "add", "-q", other, BRANCH);
    await expect(worktrees.makeAgain(tree, folders)).rejects.toThrow("can't come back");
    git(web, "worktree", "remove", "--force", other);
    git(web, "branch", "-D", BRANCH);
    await worktrees.takeBack(tree);
    expect(worktrees.isGone(tree)).toBe(true);
    git(web, "worktree", "add", "-q", "-b", "fix/zones", tree);
    await worktrees.takeBack(tree);
    expect(worktrees.isGone(tree)).toBe(false);
    expect(git(tree, "branch", "--show-current")).toBe("fix/zones");
  });
});

describe("removing an archived session's worktree", () => {
  it("removes one with everything committed and pushed, and leaves its branch", async () => {
    commit(tree, "dates.ts");
    git(tree, "push", "-q", "origin", BRANCH);
    const head = git(tree, "rev-parse", "HEAD");
    expect(await archive()).toEqual(REMOVED);
    expect(existsSync(tree)).toBe(false);
    expect(git(web, "rev-parse", BRANCH)).toBe(head);
    expect(git(web, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
  });

  it("leaves one with uncommitted files, also when your git settings hide new ones", async () => {
    git(web, "config", "status.showUntrackedFiles", "no");
    writeFileSync(join(tree, "notes.md"), "half done");
    expect(await archive()).toEqual({ stays: "1 file not committed" });
    expect(readFileSync(join(tree, "notes.md"), "utf8")).toBe("half done");
  });

  it("leaves one with commits that aren't pushed, and says both", async () => {
    commit(tree, "dates.ts");
    commit(tree, "zones.ts");
    expect(await archive()).toEqual({ stays: "2 commits not pushed" });
    writeFileSync(join(tree, "dates.ts"), "changed");
    expect(await archive()).toEqual({ stays: "1 file not committed, 2 commits not pushed" });
    expect(existsSync(tree)).toBe(true);
  });

  it("leaves one on no branch, whose commits nothing would keep", async () => {
    git(web, "remote", "remove", "origin");
    git(tree, "checkout", "-q", "--detach");
    commit(tree, "dates.ts");
    expect(await archive()).toEqual({ stays: "it is on no branch, so its commits could be lost" });
  });

  it("leaves one with an ignored file that is only there, not for what is built again or a copy", async () => {
    mkdirSync(join(tree, "node_modules"));
    writeFileSync(join(tree, "node_modules", "react.js"), "");
    writeFileSync(join(tree, "dev.log"), "");
    symlinkSync(join(web, "node_modules"), join(tree, ".env.link"));
    writeFileSync(join(tree, ".env"), "PORT=3000\n");
    writeFileSync(join(web, ".env"), "PORT=8080\n");
    expect(await archive()).toEqual({
      stays: "git ignores .env, which would be lost",
    });
    writeFileSync(join(tree, ".env.test"), "PORT=3001\n");
    expect(await archive()).toEqual({
      stays: "git ignores .env and 1 more, which would be lost",
    });
    rmSync(join(tree, ".env.test"));
    writeFileSync(join(web, ".env"), "PORT=3000\n");
    expect(await archive()).toEqual(REMOVED);
  });

  it("leaves one with an ignored folder no tool makes again, as the handoffs MoonVane writes there", async () => {
    writeFileSync(join(web, ".git", "info", "exclude"), "/docs/handoffs/\n/tmp/\n");
    // An empty one has nothing to lose.
    mkdirSync(join(tree, "tmp", "cache"), { recursive: true });
    mkdirSync(join(tree, "docs", "handoffs", "dates"), { recursive: true });
    writeFileSync(join(tree, "docs", "handoffs", "dates", "1-to-2.md"), "# Handoff");
    expect(await archive()).toEqual({
      stays: "git ignores docs/handoffs/, which would be lost",
    });
  });

  it.each(["--skip-worktree", "--assume-unchanged"])("leaves one with a file marked %s", async (mark) => {
    git(tree, "update-index", mark, ".gitignore");
    writeFileSync(join(tree, ".gitignore"), "mine");
    expect(git(tree, "status", "--porcelain")).toBe("");
    expect(await archive()).toEqual({ stays: "git was told not to look at changes to .gitignore" });
  });

  it("leaves one another session is in, whether it runs or not, and removes it with the last", async () => {
    mkdirSync(join(tree, "src"));
    expect(await archive(tree, [web, join(tree, "src")])).toEqual({ stays: "another session is in it" });
    expect(await archive(tree, [web, `${tree}-2`])).toEqual(REMOVED);
  });

  it("leaves one a session comes to while git is asked", async () => {
    const open = vi
      .fn((): string[] => [])
      .mockReturnValueOnce([])
      .mockReturnValue([tree]);
    expect(await worktrees.remove(tree, open)).toEqual({ stays: "another session is in it" });
    expect(existsSync(tree)).toBe(true);
  });

  it("leaves one a program still runs in, and waits for one that is ending", async () => {
    mkdirSync(join(tree, "src"));
    const server = await run(join(tree, "src"));
    expect(await archive()).toEqual({
      stays: expect.stringMatching(new RegExp(`\\(${server.pid}\\) still runs in it$`)),
    });
    setTimeout(() => server.kill("SIGKILL"), 300);
    expect(await archive()).toEqual(REMOVED);
    running = [];
  }, 15_000);

  it("names what would be lost before a program that still runs", async () => {
    await run(tree);
    writeFileSync(join(tree, "draft.ts"), "export {};");
    expect(await archive()).toEqual({ stays: "1 file not committed" });
  }, 15_000);

  it("says when something else had removed it already, but not when MoonVane had", async () => {
    git(web, "worktree", "remove", "--force", tree);
    expect(await archive()).toEqual({ gone: true });
    tree = await make("lanes/4212-tidy");
    expect(await archive()).toEqual({ branch: "lanes/4212-tidy" });
    expect(await archive()).toBeNull();
    expect(await archive(join(top, "code", "gone"))).toBeNull();
  });

  it("says when something else removes it while git is asked", async () => {
    const open = vi
      .fn((): string[] => [])
      .mockImplementationOnce(() => {
        git(web, "worktree", "remove", "--force", tree);
        return [];
      });
    expect(await worktrees.remove(tree, open)).toEqual({ gone: true });
  });

  it.skipIf(!existsSync("/usr/bin/lsof") && !existsSync("/usr/sbin/lsof"))(
    "asks lsof what runs there where there is no /proc, as on a Mac",
    async () => {
      const server = await run(tree);
      vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
      expect(await archive()).toEqual({ stays: expect.stringContaining(`(${server.pid}) still runs in it`) });
    },
    30_000,
  );

  it("touches no folder MoonVane didn't make: yours, a worktree of yours, one that only looks like its own", async () => {
    const yours = join(top, "code", "shop-web-next");
    git(web, "worktree", "add", "-q", "-b", "next", yours);
    const moved = join(root, "shop-web-00000000", "next");
    mkdirSync(dirname(moved));
    git(web, "worktree", "add", "-q", "-b", "next-2", moved);
    for (const folder of [web, yours, moved, dirname(tree), root, dirname(root), join(top, "gone")])
      expect(await archive(folder)).toBeNull();
    for (const folder of [web, yours, moved, tree]) expect(existsSync(folder)).toBe(true);
  });

  it("says that one is gone that something else deletes while git looks in it", async () => {
    // A git that finds the folder gone, as when a clean-up script was first.
    const bin = join(top, "bin");
    mkdirSync(bin);
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    writeFileSync(join(bin, "git"), `#!/bin/sh\nrm -rf '${tree}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
    expect(await archive()).toEqual({ gone: true });
    expect(existsSync(tree)).toBe(false);
  });

  it("says why when git won't, as for a worktree you locked, and has nothing to bring back then", async () => {
    git(web, "worktree", "lock", tree);
    expect(await archive()).toEqual({ stays: expect.stringContaining("locked") });
    expect(existsSync(tree)).toBe(true);
    rmSync(tree, { recursive: true });
    await worktrees.bringBack(tree);
    expect(existsSync(tree)).toBe(false);
  });
});

describe("bringing a worktree back", () => {
  it("puts it back where it was on its branch as that is now, once more trusted as MoonVane's", async () => {
    expect(await archive()).toEqual(REMOVED);
    git(web, "checkout", "-q", BRANCH);
    commit(web, "review.ts");
    git(web, "checkout", "-q", "main");
    await worktrees.bringBack(tree);
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
    expect(git(tree, "status", "--porcelain")).toBe("");
    expect(existsSync(join(tree, "review.ts"))).toBe(true);
    expect(worktreeRepository(root, tree)).toBe(web);
    // It can go and come back again, and what is in it is left alone when it is there.
    git(tree, "push", "-q", "origin", BRANCH);
    expect(await archive()).toEqual(REMOVED);
    await worktrees.bringBack(tree);
    writeFileSync(join(tree, "review.ts"), "changed");
    await worktrees.bringBack(tree);
    expect(readFileSync(join(tree, "review.ts"), "utf8")).toBe("changed");
  });

  it("says whose it was while it is away", async () => {
    expect(await worktrees.removedOf(tree)).toBeNull();
    await archive();
    expect(await worktrees.removedOf(tree)).toBe(web);
    expect(await worktrees.removedOf(join(top, "code", "shop-api"))).toBeNull();
    await worktrees.bringBack(tree);
    expect(await worktrees.removedOf(tree)).toBeNull();
  });

  it("waits for a removal under way", async () => {
    const removed = archive();
    await worktrees.bringBack(tree);
    expect(await removed).toEqual(REMOVED);
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
  });

  it("says why it can't: a branch that is gone or checked out elsewhere, a repository that is gone", async () => {
    await archive();
    git(web, "checkout", "-q", BRANCH);
    await expect(worktrees.bringBack(tree)).rejects.toThrow(
      /removed when it was archived, and can't come back: .*shop-web/s,
    );
    expect(existsSync(tree)).toBe(false);
    git(web, "checkout", "-q", "main");
    git(web, "branch", "-q", "-D", BRANCH);
    await expect(worktrees.bringBack(tree)).rejects.toThrow(`its branch ${BRANCH} is gone since`);
    renameSync(web, `${web}-old`);
    await expect(worktrees.bringBack(tree)).rejects.toThrow(`its repository ${web} is gone since`);
  });

  it("does nothing for any other folder that is gone", async () => {
    await worktrees.bringBack(join(top, "code", "shop-api"));
    await worktrees.bringBack(join(dirname(tree), "lanes-4215"));
    expect(existsSync(join(top, "code", "shop-api"))).toBe(false);
  });

  it("keeps its place from another session, also once its branch is gone", async () => {
    await archive();
    await expect(make("lanes-4211/date-filter")).rejects.toThrow(/was an archived session's/);
    git(web, "branch", "-q", "-D", BRANCH);
    await expect(make(BRANCH)).rejects.toThrow(/was an archived session's/);
  });

  it("comes back whole after a removal that stopped halfway, and deletes nothing that was left", async () => {
    commit(tree, "dates.ts");
    git(tree, "push", "-q", "origin", BRANCH);
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = join(top, "bin");
    mkdirSync(bin);
    // What git leaves when a file can't be deleted, such as one a container wrote as root.
    const script = [
      "#!/bin/sh",
      'case "$*" in *"worktree remove /"*)',
      `  rm "${tree}/.git" "${tree}/dates.ts"; echo "error: failed to delete: Permission denied" >&2; exit 255;;`,
      "esac",
      `exec "${real}" "$@"`,
    ];
    writeFileSync(join(bin, "git"), script.join("\n"), { mode: 0o755 });
    mkdirSync(join(tree, "dist"));
    writeFileSync(join(tree, "dist", "app.js"), "built");
    vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
    expect(await archive()).toEqual({ stays: expect.stringMatching(/^only part of it could be deleted.*Permission/) });
    vi.unstubAllEnvs();
    const left = readdirSync(dirname(tree)).find((name) => name.includes(".left-")) ?? "";
    expect(readFileSync(join(dirname(tree), left, "dist", "app.js"), "utf8")).toBe("built");
    // The branch is free again, as git no longer lists the folder.
    git(web, "checkout", "-q", BRANCH);
    git(web, "checkout", "-q", "main");
    await worktrees.bringBack(tree);
    expect(git(tree, "status", "--porcelain")).toBe("");
    expect(existsSync(join(tree, "dates.ts"))).toBe(true);
  });

  it("puts right a folder that MoonVane was quit in the middle of", async () => {
    await archive();
    mkdirSync(tree);
    writeFileSync(join(tree, "half.ts"), "");
    git(web, "checkout", "-q", BRANCH);
    await expect(worktrees.bringBack(tree)).rejects.toThrow(/What was left in its folder is in .*\.left-\d+\.$/);
    git(web, "checkout", "-q", "main");
    expect(await worktrees.bringBack(tree)).toBe(true);
    expect(await worktrees.bringBack(tree)).toBe(false);
    expect(git(tree, "status", "--porcelain")).toBe("");
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
  });

  it("goes and comes back with a session that ran in a folder of it", async () => {
    const src = join(tree, "src");
    mkdirSync(src);
    commit(tree, "src/dates.ts");
    git(tree, "push", "-q", "origin", BRANCH);
    expect(await archive(src)).toEqual(REMOVED);
    expect(await worktrees.removedOf(src)).toBe(web);
    await worktrees.bringBack(src);
    expect(existsSync(join(src, "dates.ts"))).toBe(true);
  });
});

describe("the worktrees that stayed, for History (SS12)", () => {
  const past = (sessionId: string, cwd: string) => ({ sessionId, cwd, title: "", lastModified: 0, gitBranch: null });

  it("says why each is still there, by the newest session that worked in it", async () => {
    writeFileSync(join(tree, "notes.md"), "not committed");
    const empty = await make("lanes/2-export");
    expect(
      await worktrees.keptFor([past("new", tree), past("old", tree), past("done", empty), past("own", web)], []),
    ).toEqual({
      new: "1 file not committed",
      done: "nothing in it would be lost. Reopen the session and archive it to remove it",
    });
  });

  it("names what still runs in one, and leaves out one that a session is in and one that is gone", async () => {
    const child = await run(tree);
    expect(await worktrees.keptFor([past("a", tree)], [])).toEqual({
      a: expect.stringMatching(new RegExp(`\\(${child.pid}\\) still runs in it$`)),
    });
    expect(await worktrees.keptFor([past("a", tree)], [join(tree, "src")])).toEqual({});
    git(web, "worktree", "remove", "--force", tree);
    expect(await worktrees.keptFor([past("a", tree)], [])).toEqual({});
  });
});
