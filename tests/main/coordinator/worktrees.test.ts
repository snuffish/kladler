import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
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
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { folderOf, Worktrees, worktreeOf, worktreeRepository } from "../../../src/main/coordinator/worktrees.js";

let top: string;
let root: string;
let web: string;
let worktrees: Worktrees;

/** What `makeFor` asks for when no session is queued. */
const none = () => [];
const ran = (cwd: string) => ({ ...{ cwd, sessionId: cwd, title: "Timeouts" }, lastModified: 1, gitBranch: null });

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

function repo(path: string): string {
  mkdirSync(path, { recursive: true });
  git(path, "init", "-q", "-b", "main");
  writeFileSync(join(path, "README.md"), "# Shop\n");
  git(path, "add", ".");
  git(path, "commit", "-q", "-m", "First");
  return path;
}

beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-worktrees-")));
  root = join(top, "profile", "worktrees");
  web = repo(join(top, "code", "shop-web"));
  worktrees = new Worktrees(root);
});
afterEach(() => rmSync(top, { recursive: true, force: true }));

const wanted = (name: string, branch: string, folder = web) => ({ name, branch, folder });
/** What a start leaves: the branches but main, and the worktrees but the main checkout. */
const left = () => ({
  branches: git(web, "branch", "--format=%(refname:short)")
    .split("\n")
    .filter((b) => b !== "main"),
  worktrees:
    git(web, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((l) => l.startsWith("worktree ")).length - 1,
});
const make = (list: ReturnType<typeof wanted>[]) => worktrees.make(list, () => undefined);
const NOTHING = { branches: [], worktrees: 0 };

describe("a worktree for a session you start", () => {
  const branchOf = (folder: string) => git(folder, "branch", "--show-current");

  it("is on a new branch named after its first message, and keeps its files to itself", async () => {
    const words = "Round the order total once, on the order and not on every line.\nKeep the VAT per line.";
    // Two at once, as from two windows' Send: neither may get the other's name.
    const [first, second] = await Promise.all([
      worktrees.makeFor(web, words, none),
      worktrees.makeFor(web, words, none),
    ]);
    expect([branchOf(first), branchOf(second)]).toEqual(["round-the-order-total-once", "round-the-order-total-once-2"]);
    writeFileSync(join(first, "README.md"), "# First\n");
    writeFileSync(join(second, "README.md"), "# Second\n");
    expect([web, first, second].map((f) => readFileSync(join(f, "README.md"), "utf8"))).toEqual([
      "# Shop\n",
      "# First\n",
      "# Second\n",
    ]);
    expect(git(web, "status", "--porcelain")).toBe("");
  });

  it("has a name git and the folder have room for, whatever the message", async () => {
    git(web, "branch", "fix/rounding");
    const names: [string, string][] = [
      ["Fix", "fix-2"],
      ["  \n\nÅtgärda öresavrundning ", "atgarda-oresavrundning"],
      ["修复舍入", "new-work"],
      ["", "new-work-2"],
      ["Donaudampfschifffahrtsgesellschaft", "donaudampfschifffahrtsgesell"],
    ];
    for (const [words, branch] of names) expect(branchOf(await worktrees.makeFor(web, words, none))).toBe(branch);
  });

  it("never gets the folder an archived session had", async () => {
    const first = await worktrees.makeFor(web, "Date filter", none);
    expect(await worktrees.remove(first, () => [])).toEqual({ branch: "date-filter" });
    git(web, "branch", "-D", "date-filter");
    expect(basename(await worktrees.makeFor(web, "Date filter", none))).toBe("date-filter-2");
  });

  it("never gets the name of a branch that is only on a remote", async () => {
    git(web, "update-ref", "refs/remotes/origin/date-filter", "HEAD");
    expect(branchOf(await worktrees.makeFor(web, "Date filter", none))).toBe("date-filter-2");
  });

  it("is of your own checkout when it was made from a worktree of MoonVane's", async () => {
    const first = await worktrees.makeFor(web, "Date filter", none);
    const second = await worktrees.makeFor(first, "Timeouts", none);
    expect(worktreeOf(root, second)).toEqual({ checkout: web, folder: web });
  });

  it("asks for the queued sessions' branches at its turn, after the start before it", async () => {
    const queued: string[] = [];
    const start = worktrees.make([], () => queued.push("date-filter"));
    const tree = worktrees.makeFor(web, "Date filter", () => queued);
    await start;
    expect(branchOf(await tree)).toBe("date-filter-2");
  });

  it("leaves a queued session its branch, and git's list a folder you deleted", async () => {
    expect(branchOf(await worktrees.makeFor(web, "Date filter", () => ["date-filter"]))).toBe("date-filter-2");
    const gone = await worktrees.makeFor(web, "Timeouts", none);
    git(gone, "branch", "-m", "longer-timeouts");
    rmSync(gone, { recursive: true });
    expect(branchOf(await worktrees.makeFor(web, "Timeouts", none))).toBe("timeouts-2");
  });

  it("is of the checkout you picked, a worktree of yours too, also after it was removed and came back", async () => {
    const yours = join(top, "code", "shop-web-next");
    git(web, "worktree", "add", "-q", "-b", "next", yours);
    const tree = await worktrees.makeFor(yours, "Date filter", none);
    expect(worktreeOf(root, tree)).toEqual({ checkout: yours, folder: yours });
    await worktrees.remove(tree, () => []);
    await worktrees.bringBack(tree);
    expect(worktreeOf(root, tree)).toEqual({ checkout: yours, folder: yours });
    // Once you removed that one, the repository's own folder is what is left of it.
    git(web, "worktree", "remove", yours);
    expect(worktreeOf(root, tree)).toEqual({ checkout: web, folder: web });
    // Also when another repository took its place.
    repo(yours);
    expect(worktreeOf(root, tree)).toEqual({ checkout: web, folder: web });
    await worktrees.remove(tree, () => []);
    expect((await worktrees.startedIn([ran(tree)]))[0]?.cwd).toBe(web);
  });

  it("starts at the picked folder's HEAD and in the same subfolder", async () => {
    git(web, "switch", "-q", "-c", "next");
    mkdirSync(join(web, "api"));
    writeFileSync(join(web, "api", "index.ts"), "");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Second");
    const cwd = await worktrees.makeFor(join(web, "api"), "Timeouts", none);
    expect(cwd.endsWith(join("timeouts", "api"))).toBe(true);
    expect(git(cwd, "rev-parse", "HEAD")).toBe(git(web, "rev-parse", "HEAD"));
    expect(worktreeOf(root, cwd)).toEqual({ checkout: web, folder: join(web, "api") });
    expect(worktreeOf(root, dirname(cwd))).toEqual({ checkout: web, folder: web });
    // The branch you are on now has no such folder.
    git(web, "switch", "-q", "main");
    expect(worktreeOf(root, cwd)).toEqual({ checkout: web, folder: web });
    expect(worktreeOf(root, web)).toBeNull();
  });

  it("says beforehand what git ignores that it won't have, and not what a build leaves", async () => {
    expect(await worktrees.offer(web)).toEqual({ brings: [], misses: [] });
    writeFileSync(join(web, ".gitignore"), ".env\nnode_modules\ndist\ndata/\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Ignore");
    writeFileSync(join(web, ".env"), "KEY=1\n");
    for (const dir of ["node_modules", "api/node_modules", "dist", "data"]) {
      mkdirSync(join(web, dir), { recursive: true });
      writeFileSync(join(web, dir, "a.js"), "");
    }
    expect(await worktrees.offer(web)).toEqual({ brings: [], misses: [".env", "data", "node_modules"] });
    expect(left()).toEqual(NOTHING);
  });

  describe("with a .worktreeinclude", () => {
    const put = (path: string, words: string, folder = web) => {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), words);
    };
    const has = (tree: string, ...paths: string[]) => paths.filter((path) => existsSync(join(tree, path)));

    beforeEach(() => {
      put(".gitignore", ".env*\ndata/\nnode_modules/\n");
      put(".worktreeinclude", ".env\ndata/*\nnotes.md\nlink\n!data/big.bin\n");
      git(web, "add", ".");
      git(web, "commit", "-q", "-m", "Ignore");
      put(".env", "KEY=1\n");
      put(".env.other", "KEY=2\n");
      put("api/.env", "KEY=3\n");
      put("data/seed/a.sql", "select 1;\n");
      put("node_modules/a.js", "");
      // Named there but not ignored: that is a file you haven't committed.
      put("notes.md", "Mine\n");
    });
    const COPIED = [".env", "api/.env", "data/seed/a.sql"];

    it("has the ignored files it names, which New session says before, and no other", async () => {
      expect(await worktrees.offer(web)).toEqual({ brings: COPIED, misses: [".env.other", "node_modules"] });
      const tree = await worktrees.makeFor(web, "Date filter", none);
      expect(has(tree, ...COPIED, ".env.other", "node_modules", "notes.md")).toEqual(COPIED);
      expect(readFileSync(join(tree, "api/.env"), "utf8")).toBe("KEY=3\n");
      put("data/big.bin", "big");
      expect(await worktrees.offer(web)).toEqual({ brings: COPIED, misses: [".env.other", "data", "node_modules"] });
    });

    it("has nothing out of a folder tools make again, unless that is named", async () => {
      put("node_modules/shop/.env", "KEY=theirs\n");
      expect(await worktrees.offer(web)).toEqual({ brings: COPIED, misses: [".env.other", "node_modules"] });
      put(".worktreeinclude", "node_modules/\n");
      expect(await worktrees.offer(web)).toMatchObject({ brings: ["node_modules/a.js", "node_modules/shop/.env"] });
    });

    it("leaves nothing when MoonVane quits while they are copied", async () => {
      for (let i = 0; i < 300; i++) put(`data/${i}.sql`, "select 1;\n");
      const tree = join(dirname(await worktrees.makeFor(web, "Timeouts", none)), "date-filter");
      const refused = expect(worktrees.makeFor(web, "Date filter", none)).rejects.toThrow("aborted");
      while (!existsSync(join(tree, ".env"))) await new Promise((done) => setImmediate(done));
      await worktrees.stop();
      await refused;
      expect(existsSync(tree)).toBe(false);
      expect(git(web, "branch", "--list", "date-filter")).toBe("");
    });

    it("gets no link, nor a copy through one, as that could lead out of the repository", async () => {
      const outside = join(top, "outside");
      mkdirSync(outside);
      rmSync(join(web, ".env"));
      writeFileSync(join(outside, "secret"), "s");
      symlinkSync(join(outside, "secret"), join(web, ".env"));
      // A folder here, but still a link in the last commit.
      symlinkSync(outside, join(web, "conf"));
      git(web, "add", "conf");
      git(web, "commit", "-q", "-m", "Link");
      rmSync(join(web, "conf"));
      put("conf/.env", "KEY=4\n");
      const tree = await worktrees.makeFor(web, "Date filter", none);
      expect(has(tree, ".env", "api/.env")).toEqual(["api/.env"]);
      expect(readdirSync(outside)).toEqual(["secret"]);
      expect(await worktrees.offer(web)).toMatchObject({ misses: expect.arrayContaining([".env"]) });
    });

    it("goes at Archive while its copies are the same as yours, and comes back with them", async () => {
      rmSync(join(web, "data"), { recursive: true });
      const tree = await worktrees.makeFor(web, "Date filter", none);
      put(".env", "KEY=changed\n", tree);
      expect(await worktrees.remove(tree, () => [])).toEqual({ stays: "git ignores .env, which would be lost" });
      put(".env", "KEY=1\n", tree);
      expect(await worktrees.remove(tree, () => [])).toEqual({ branch: "date-filter" });
      await worktrees.bringBack(tree);
      expect(has(tree, ".env", "api/.env", ".env.other")).toEqual([".env", "api/.env"]);
    });

    it("is held against the checkout it was made from, and comes back from the repository once that is gone", async () => {
      const yours = join(top, "code", "shop-web-next");
      git(web, "worktree", "add", "-q", "-b", "next", yours);
      put(".env", "KEY=next\n", yours);
      const tree = await worktrees.makeFor(yours, "Date filter", none);
      expect(await worktrees.remove(tree, () => [])).toEqual({ branch: "date-filter" });
      git(web, "worktree", "remove", "--force", yours);
      await worktrees.bringBack(tree);
      expect(readFileSync(join(tree, ".env"), "utf8")).toBe("KEY=1\n");
    });

    it("can still come back after its files couldn't be copied", async () => {
      const tree = await worktrees.makeFor(web, "Date filter", none);
      rmSync(join(web, "data"), { recursive: true });
      rmSync(join(tree, "data"), { recursive: true });
      await worktrees.remove(tree, () => []);
      // On its branch since, a file stands where the copy's folder has to be.
      git(web, "switch", "-q", "date-filter");
      rmSync(join(web, "api"), { recursive: true });
      put("api", "A file\n");
      git(web, "add", "api");
      git(web, "commit", "-q", "-m", "File");
      git(web, "switch", "-q", "main");
      put("api/.env", "KEY=3\n");
      for (let again = 0; again < 2; again++)
        await expect(worktrees.bringBack(tree)).rejects.toThrow("can't come back");
      git(web, "rm", "-q", "-r", "--cached", "--ignore-unmatch", "api");
      rmSync(join(web, "api"), { recursive: true });
      expect(await worktrees.bringBack(tree)).toBe(true);
    });

    it("leaves a coordinator's session as it was, without them", async () => {
      const [made] = await make([wanted("Date filter", "lanes/4211")]);
      const tree = made?.folder ?? "";
      expect(has(tree, ...COPIED)).toEqual([]);
      await worktrees.remove(tree, () => []);
      await worktrees.bringBack(tree);
      expect(has(tree, ...COPIED)).toEqual([]);
    });
  });

  it("isn't made where it can't be, which says why and leaves nothing", async () => {
    const plain = join(top, "plain");
    mkdirSync(join(web, "new"));
    mkdirSync(plain);
    const empty = join(top, "empty");
    mkdirSync(empty);
    git(empty, "init", "-q");
    const clone = repo(join(top, "profile", "pull-clones", "shop"));
    const cases: [string, RegExp][] = [
      [plain, /plain isn't in git\.$/],
      [empty, /empty has no commit to branch from yet/],
      [clone, /is in a clone MoonVane keeps for itself/],
      [join(web, "new"), /new isn't committed, so a worktree doesn't have it\.$/],
    ];
    for (const [folder, why] of cases) {
      await expect(worktrees.makeFor(folder, "Date filter", none)).rejects.toThrow(why);
      // Known before you send too, there with the folder's name for its path.
      const offer = await worktrees.offer(folder);
      expect(offer).toEqual({ cant: expect.stringMatching(why) });
      expect(JSON.stringify(offer)).not.toContain(top);
      expect(left()).toEqual(NOTHING);
    }
    // Also through a link to the profile, before its first worktree.
    symlinkSync(join(top, "profile"), join(top, "link"));
    const linked = new Worktrees(join(top, "link", "worktrees"));
    await expect(linked.makeFor(clone, "Date filter", none)).rejects.toThrow("a clone MoonVane keeps");
  });

  it("counts as its repository in a list of folders, also once it was removed", async () => {
    mkdirSync(join(web, "api"));
    writeFileSync(join(web, "api", "index.ts"), "");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Second");
    const [open, gone] = [
      await worktrees.makeFor(join(web, "api"), "Timeouts", none),
      await worktrees.makeFor(join(web, "api"), "Date filter", none),
    ];
    await worktrees.remove(gone, () => []);
    const folders = async () => (await worktrees.startedIn([open, gone, web].map(ran))).map((s) => s.cwd);
    expect(await folders()).toEqual([join(web, "api"), join(web, "api"), web]);
    // A stored folder can name the profile through a link.
    symlinkSync(join(top, "profile"), join(top, "link"));
    const linked = new Worktrees(join(top, "link", "worktrees"));
    const through = gone.replace(root, join(top, "link", "worktrees"));
    expect((await linked.startedIn([ran(through)]))[0]?.cwd).toBe(join(web, "api"));
    // One bad file in the profile leaves the others be.
    writeFileSync(join(dirname(dirname(gone)), ".date-filter.json"), "{}");
    expect(await folders()).toEqual([join(web, "api"), gone, web]);
    rmSync(join(dirname(open), ".git"));
    mkdirSync(join(dirname(open), ".git"));
    writeFileSync(join(dirname(open), ".git", "HEAD"), "");
    expect(await folders()).toEqual([open, gone, web]);
  });
});

describe("making worktrees", () => {
  it("makes one each on a new branch at the folder's HEAD, in the profile, by repository and branch", async () => {
    git(web, "config", "branch.autoSetupMerge", "always");
    const made = await make([
      wanted("Date filter", "lanes/4211-date-filter"),
      wanted("Timeouts", "lanes/4215-timeouts"),
    ]);
    expect(made.map((m) => basename(m.folder))).toEqual(["lanes-4211-date-filter", "lanes-4215-timeouts"]);
    for (const { folder, branch } of made) {
      expect(dirname(dirname(folder))).toBe(root);
      expect(basename(dirname(folder))).toMatch(/^shop-web-[0-9a-f]{8}$/);
      expect(git(folder, "branch", "--show-current")).toBe(branch);
      expect(git(folder, "rev-parse", "HEAD")).toBe(git(web, "rev-parse", "HEAD"));
      // Nothing to follow, or a plain push from it could go to the branch it started from.
      expect(git(folder, "for-each-ref", "--format=%(upstream)", `refs/heads/${branch}`)).toBe("");
    }
    // A repository of the same name elsewhere keeps its own.
    const [other] = await make([wanted("Date filter", "lanes/4211-date-filter", repo(join(top, "old", "shop-web")))]);
    expect(other?.folder).not.toBe(made[0]?.folder);
  });

  it("branches from the HEAD of the folder it is given, not the main checkout's", async () => {
    const tree = join(top, "code", "shop-web-next");
    git(web, "worktree", "add", "-q", "-b", "next", tree);
    git(tree, "commit", "-q", "--allow-empty", "-m", "Second");
    const [made] = await make([wanted("Date filter", "lanes/4211", tree)]);
    expect(git(made?.folder ?? "", "rev-parse", "HEAD")).toBe(git(tree, "rev-parse", "HEAD"));
  });

  it("makes none when one can't be made, and says which and why", async () => {
    git(web, "branch", "taken");
    git(web, "branch", "lanes-old");
    git(web, "switch", "-q", "-c", "before");
    git(web, "switch", "-q", "main");
    const plain = join(top, "plain");
    mkdirSync(plain);
    const empty = join(top, "empty");
    mkdirSync(empty);
    git(empty, "init", "-q");
    const kept = left();
    const cases: [ReturnType<typeof wanted>, RegExp][] = [
      [wanted("Timeouts", "taken"), /^Timeouts: There is already a branch taken\.$/],
      [wanted("Timeouts", "Taken"), /beside taken/],
      [wanted("Timeouts", "taken/4215"), /beside taken/],
      [wanted("Timeouts", "bad name"), /^Timeouts: "bad name" can't be a branch's name\.$/],
      [wanted("Timeouts", "--force"), /can't be a branch's name/],
      [wanted("Timeouts", "../../out"), /can't be a branch's name/],
      // The branch checked out before this one: a name git would take, and turn into another.
      [wanted("Timeouts", "@{-1}"), /can't be a branch's name/],
      [wanted("Timeouts", "lanes/4211"), /clashes with lanes\/4211, the branch of Date filter/],
      [wanted("Timeouts", "lanes/4211/b"), /clashes with lanes\/4211, the branch of Date filter/],
      [wanted("Timeouts", "lanes-4211"), /The folder for its branch, .*lanes-4211, is taken/],
      [wanted("Timeouts", "lanes/4215", plain), /^Timeouts: .*plain isn't a git checkout/],
      [wanted("Timeouts", "lanes/4215", join(top, "gone")), /isn't a git checkout/],
      [wanted("Timeouts", "lanes/4215", empty), /empty has no commit to branch from yet/],
    ];
    for (const [second, why] of cases) {
      await expect(make([wanted("Date filter", "lanes/4211"), second])).rejects.toThrow(why);
      expect(left()).toEqual(kept);
    }
    expect(existsSync(root)).toBe(false);
  }, 30_000);

  /** The second checkout can't write its files, as when a large file's server goes away; `then` runs as it fails. */
  function failSecond(then = "true"): void {
    const count = join(top, "count");
    const filter = join(top, "filter.sh");
    const run = `echo x >> "${count}"\nif [ $(wc -l < "${count}") -eq 2 ]; then ${then}; exit 1; fi\ncat`;
    writeFileSync(filter, `#!/bin/sh\n${run}\n`);
    chmodSync(filter, 0o755);
    writeFileSync(join(web, ".gitattributes"), "*.big filter=big\n");
    writeFileSync(join(web, "a.big"), "big\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Big");
    git(web, "config", "filter.big.smudge", filter);
    git(web, "config", "filter.big.required", "true");
  }
  const three = () => [wanted("One", "lanes/1"), wanted("Two", "lanes/2"), wanted("Three", "lanes/3")];

  it("takes back what it made when git fails on a later one, so the same start works afterwards", async () => {
    failSecond();
    await expect(make(three())).rejects.toThrow(/^Two: git read-tree failed in .*a\.big/s);
    expect(left()).toEqual(NOTHING);
    expect(readdirSync(join(root, readdirSync(root)[0] ?? ""))).toEqual([]);
    expect(await make(three())).toHaveLength(3);
  });

  it("says what it couldn't take back", async () => {
    failSecond(`git -C "${web}" worktree lock "$(echo "${root}"/*/lanes-1)"`);
    await expect(make(three())).rejects.toThrow(/^Two: .*couldn't take back .*locked/s);
    expect(left()).toEqual({ branches: ["lanes/1"], worktrees: 1 });
  });

  it("takes back what it made when they are no longer wanted, and when MoonVane quits meanwhile", async () => {
    const gone = () => {
      throw new Error("Archived");
    };
    await expect(worktrees.make(three(), gone)).rejects.toThrow("Archived");
    expect(left()).toEqual(NOTHING);
    // It quits while the second one's files are written, which would never end.
    const waits = join(top, "waits");
    failSecond(`touch "${waits}"; exec sleep 60`);
    const making = expect(make(three())).rejects.toThrow("Two: MoonVane is quitting, so nothing started.");
    await vi.waitFor(() => expect(existsSync(waits)).toBe(true), { timeout: 10_000 });
    await worktrees.stop();
    await making;
    expect(left()).toEqual(NOTHING);
    expect(readdirSync(join(root, readdirSync(root)[0] ?? ""))).toEqual([]);
  });

  /** Starts `list` as a MoonVane does that is killed before the start is over: what it noted down is still there. */
  const killedIn = async (list: ReturnType<typeof wanted>[]) => {
    const notes = new Map<string, string>();
    const made = await worktrees.make(list, () => {
      const folder = join(root, readdirSync(root)[0] ?? "");
      for (const name of readdirSync(folder).filter((one) => one.endsWith(".starting.json")))
        notes.set(join(folder, name), readFileSync(join(folder, name), "utf8"));
    });
    expect([...notes.keys()].filter((note) => existsSync(note))).toEqual([]);
    for (const [note, text] of notes) writeFileSync(note, text);
    return made.map((one) => one.folder);
  };

  it("takes back at the next launch what a start had made as MoonVane was killed, so it can be tried again", async () => {
    const [, half = "", gone = ""] = await killedIn(three());
    rmSync(join(half, "README.md"));
    rmSync(gone, { recursive: true });
    // As git leaves one when it is killed while it writes it.
    git(web, "worktree", "lock", gone);
    const next = new Worktrees(root);
    void next.clearUnfinished();
    expect(await next.make(three(), () => undefined)).toHaveLength(3);
    expect(left().worktrees).toBe(3);
  });

  it("leaves a branch of such a start that has commits since, and what somebody put in its worktree", async () => {
    const [one = "", two = ""] = await killedIn([wanted("One", "lanes/1"), wanted("Two", "lanes/2")]);
    git(one, "commit", "-q", "--allow-empty", "-m", "Mine");
    writeFileSync(join(two, "mine.txt"), "mine\n");
    const next = new Worktrees(root);
    await next.clearUnfinished();
    expect(left()).toEqual({ branches: ["lanes/1"], worktrees: 1 });
    const aside = readdirSync(dirname(two)).find((name) => name.startsWith(".lanes-2.left-")) ?? "";
    expect(readFileSync(join(dirname(two), aside, "mine.txt"), "utf8")).toBe("mine\n");
    // Once is enough: the next launch has nothing to take back.
    await next.clearUnfinished();
    expect(left()).toEqual({ branches: ["lanes/1"], worktrees: 1 });
  });

  it("leaves such a branch that you checked out yourself meanwhile", async () => {
    const [one = ""] = await killedIn([wanted("One", "lanes/1")]);
    git(web, "worktree", "remove", one);
    git(web, "switch", "-q", "lanes/1");
    await new Worktrees(root).clearUnfinished();
    expect(git(web, "rev-parse", "HEAD")).toBeTruthy();
    expect(left().branches).toEqual(["lanes/1"]);
  });

  it("clears the others when one can't be, and tries that again at a later launch", async () => {
    await killedIn([wanted("One", "lanes/1"), wanted("Two", "lanes/2")]);
    const lock = join(web, ".git", "refs", "heads", "lanes", "1.lock");
    writeFileSync(lock, "");
    await expect(new Worktrees(root).clearUnfinished()).rejects.toThrow("1.lock");
    expect(left()).toEqual({ branches: ["lanes/1"], worktrees: 0 });
    rmSync(lock);
    renameSync(web, `${web}-unplugged`);
    await new Worktrees(root).clearUnfinished();
    renameSync(`${web}-unplugged`, web);
    await new Worktrees(root).clearUnfinished();
    expect(left()).toEqual(NOTHING);
  });

  it("leaves nothing however early in a start MoonVane quits", async () => {
    for (let ms = 0; ms < 40; ms += 2) {
      const quits = new Worktrees(root);
      const making = quits.make([wanted("One", "lanes/1")], () => undefined).catch((err: Error) => err.message);
      await new Promise((r) => setTimeout(r, ms));
      await quits.stop();
      const made = await making;
      // On a fast machine it can be there before the quit; anything else is a start that left nothing.
      if (Array.isArray(made)) break;
      expect(made).toBe("One: MoonVane is quitting, so nothing started.");
      expect(left()).toEqual(NOTHING);
    }
  }, 30_000);

  it("writes the files without the branch's lock, which a git stopped as it takes it would leave behind", async () => {
    // Someone else holds the lock while the files are written, so a git that wants it fails.
    const filter = join(top, "lock.sh");
    writeFileSync(filter, `#!/bin/sh\ntouch "${join(web, ".git", "refs", "heads", "lanes", "1.lock")}"\ncat\n`);
    chmodSync(filter, 0o755);
    writeFileSync(join(web, ".gitattributes"), "*.big filter=big\n");
    writeFileSync(join(web, "a.big"), "big\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Big");
    git(web, "config", "filter.big.smudge", filter);
    const [made] = await make([wanted("One", "lanes/1")]);
    expect(readFileSync(join(made?.folder ?? "", "a.big"), "utf8")).toBe("big\n");
    expect(existsSync(join(web, ".git", "refs", "heads", "lanes", "1.lock"))).toBe(true);
    expect(git(made?.folder ?? "", "status", "--porcelain")).toBe("");
  });

  it("makes one of a repository with a submodule, also when git goes into those by itself", async () => {
    git(web, "-c", "protocol.file.allow=always", "submodule", "add", "-q", repo(join(top, "code", "kit")), "kit");
    git(web, "commit", "-q", "-m", "Kit");
    git(web, "config", "submodule.recurse", "true");
    const [made] = await make([wanted("Date filter", "lanes/4211")]);
    expect(readdirSync(made?.folder ?? "").sort()).toEqual([".git", ".gitmodules", "README.md", "kit"]);
    expect(git(made?.folder ?? "", "status", "--porcelain")).toBe("");
  });

  it("refuses a submodule, whose worktrees couldn't be told to be its own", async () => {
    git(web, "-c", "protocol.file.allow=always", "submodule", "add", "-q", repo(join(top, "code", "kit")), "kit");
    await expect(make([wanted("Date filter", "lanes/4211", join(web, "kit"))])).rejects.toThrow(
      /kit keeps its git folder elsewhere, as a submodule does/,
    );
  });

  it("runs neither the repository's hooks nor its file monitor", async () => {
    const ran = join(top, "ran");
    const hook = join(web, ".git", "hooks", "post-checkout");
    writeFileSync(hook, `#!/bin/sh\ntouch "${ran}"\n`);
    chmodSync(hook, 0o755);
    git(web, "config", "core.fsmonitor", hook);
    await make([wanted("Date filter", "lanes/4211")]);
    expect(existsSync(ran)).toBe(false);
  });

  it("makes one start's at a time, so a second for the same branch is refused and the first one's stay", async () => {
    const [first, second] = await Promise.allSettled([
      make([wanted("Date filter", "lanes/4211"), wanted("Timeouts", "lanes/4215")]),
      make([wanted("Again", "lanes/4215")]),
    ]);
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ reason: { message: "Again: There is already a branch lanes/4215." } });
    expect(left()).toEqual({ branches: ["lanes/4211", "lanes/4215"], worktrees: 2 });
    // One that failed doesn't hold up the next.
    expect(await make([wanted("Again", "lanes/4220")])).toHaveLength(1);
  });
});

describe("whose worktree a folder is", () => {
  async function made() {
    const [one] = await make([wanted("Date filter", "lanes/4211")]);
    return one?.folder ?? "";
  }

  it("is its repository for one MoonVane made, also through a link to the profile", async () => {
    const tree = await made();
    expect(worktreeRepository(root, tree)).toBe(web);
    symlinkSync(join(top, "profile"), join(top, "link"));
    expect(worktreeRepository(join(top, "link", "worktrees"), join(top, "link", tree.slice(root.length - 9)))).toBe(
      web,
    );
  });

  it("is none for a folder MoonVane didn't make", async () => {
    const tree = await made();
    const lanes = dirname(tree);
    const yours = join(top, "code", "yours");
    git(web, "worktree", "add", "-q", "-b", "yours", yours);
    // One of another repository, put where this one's go.
    const api = repo(join(top, "code", "shop-api"));
    const stray = join(lanes, "stray");
    git(api, "worktree", "add", "-q", "-b", "stray", stray);
    const plain = join(lanes, "plain");
    mkdirSync(plain);
    // It has this repository's `.git` file, but git lists only the folder it was copied from.
    const copy = join(lanes, "copy");
    cpSync(tree, copy, { recursive: true });
    const link = join(lanes, "link");
    symlinkSync(yours, link);
    const inside = join(tree, "src");
    mkdirSync(inside);
    const clone = join(lanes, "clone");
    git(top, "clone", "-q", web, clone);
    for (const folder of [web, yours, stray, plain, copy, link, inside, clone, join(lanes, "gone"), root, "/"])
      expect([folder, worktreeRepository(root, folder)]).toEqual([folder, null]);
    expect(worktreeRepository(root, tree)).toBe(web);
  });

  it("is none once its .git file names another repository, or its own is gone", async () => {
    const tree = await made();
    const api = repo(join(top, "code", "shop-api"));
    const apiTree = join(top, "api-tree");
    git(api, "worktree", "add", "-q", "-b", "lane", apiTree);
    const before = readFileSync(join(tree, ".git"));
    writeFileSync(join(tree, ".git"), readFileSync(join(apiTree, ".git")));
    expect(worktreeRepository(root, tree)).toBeNull();
    writeFileSync(join(tree, ".git"), before);
    expect(worktreeRepository(root, tree)).toBe(web);
    renameSync(web, `${web}-moved`);
    expect(worktreeRepository(root, tree)).toBeNull();
  });
});

describe("a worktree on a branch that came from GitHub", () => {
  const BRANCH = "claude/csv-export";
  /** GitHub's copy of shop-web, and what a cloud session pushed there, as the folder fetched it. */
  function pushed() {
    const origin = join(top, "origin.git");
    const cloud = join(top, "cloud");
    git(top, "clone", "-q", "--bare", web, origin);
    git(web, "remote", "add", "origin", origin);
    git(top, "clone", "-q", origin, cloud);
    git(cloud, "checkout", "-q", "-b", BRANCH);
    const push = (file: string) => {
      writeFileSync(join(cloud, file), "name,total\n");
      git(cloud, "add", ".");
      git(cloud, "commit", "-q", "-m", `Add ${file}`);
      git(cloud, "push", "-q", "origin", BRANCH);
      git(web, "fetch", "-q", "origin");
    };
    push("export.csv");
    return { cloud, push };
  }

  it("has what was pushed, on a branch that follows GitHub's, and is the same one when asked again", async () => {
    pushed();
    const tree = await worktrees.makeOn(web, BRANCH);
    expect(tree).toBe(join(root, folderOf(web), "claude-csv-export"));
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
    expect(existsSync(join(tree, "export.csv"))).toBe(true);
    expect(git(tree, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe(`origin/${BRANCH}`);
    expect(worktreeOf(root, tree)).toEqual({ checkout: web, folder: web });
    // What you did there stays when you bring it home once more.
    writeFileSync(join(tree, "notes.txt"), "mine\n");
    expect(await worktrees.makeOn(web, BRANCH)).toBe(tree);
    expect(existsSync(join(tree, "notes.txt"))).toBe(true);
    expect(left()).toEqual({ branches: [BRANCH], worktrees: 1 });
  });

  it("comes back on what GitHub has now, once its session was archived", async () => {
    const { push } = pushed();
    const tree = await worktrees.makeOn(web, BRANCH);
    expect(await worktrees.remove(tree, () => [])).toEqual({ branch: BRANCH });
    push("export.test.csv");
    expect(await worktrees.makeOn(web, BRANCH)).toBe(tree);
    expect(existsSync(join(tree, "export.csv"))).toBe(true);
    expect(existsSync(join(tree, "export.test.csv"))).toBe(true);
    // Asked last, right before its files change.
    push("more.csv");
    const still = () => {
      throw new Error("Claude is at work");
    };
    await expect(worktrees.makeOn(web, BRANCH, { still })).rejects.toThrow("Claude is at work");
    expect(existsSync(join(tree, "more.csv"))).toBe(false);

    // Its branch deleted since: both are made anew from GitHub's.
    await worktrees.remove(tree, () => []);
    git(web, "branch", "-D", BRANCH);
    expect(await worktrees.makeOn(web, BRANCH)).toBe(tree);
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
    expect(left()).toEqual({ branches: [BRANCH], worktrees: 1 });
  });

  it("goes on in the worktree from before with what GitHub has since, and keeps what you did there", async () => {
    const { push } = pushed();
    const tree = await worktrees.makeOn(web, BRANCH);
    writeFileSync(join(tree, "notes.txt"), "mine\n");
    // A file you deleted and didn't commit is no reason to make the worktree again.
    rmSync(join(tree, "README.md"));
    push("export.test.csv");
    expect(await worktrees.makeOn(web, BRANCH)).toBe(tree);
    expect(existsSync(join(tree, "export.test.csv"))).toBe(true);
    expect(existsSync(join(tree, "notes.txt"))).toBe(true);
    expect(existsSync(join(tree, "README.md"))).toBe(false);

    // A commit of yours there and a newer one on GitHub: neither is given up.
    git(tree, "add", "notes.txt");
    git(tree, "commit", "-q", "-m", "Notes");
    const mine = git(tree, "rev-parse", "HEAD");
    push("more.csv");
    await expect(worktrees.makeOn(web, BRANCH)).rejects.toThrow("each have commits the other lacks");
    expect(git(tree, "rev-parse", "HEAD")).toBe(mine);
    // Asked for as it is, it opens on yours.
    expect(await worktrees.apart(web, BRANCH)).toEqual({ mine: 1, theirs: 1 });
    expect(await worktrees.makeOn(web, BRANCH, { asItIs: true })).toBe(tree);
    expect(git(tree, "rev-parse", "HEAD")).toBe(mine);
  });

  it("refuses a worktree that is on another branch now, there or when its session was archived", async () => {
    pushed();
    const tree = await worktrees.makeOn(web, BRANCH);
    git(tree, "checkout", "-q", "-b", "fix-2");
    await expect(worktrees.makeOn(web, BRANCH)).rejects.toThrow(
      `Its worktree ${tree} is on fix-2 now, not on ${BRANCH}.`,
    );
    expect(await worktrees.remove(tree, () => [])).toEqual({ branch: "fix-2" });
    await expect(worktrees.makeOn(web, BRANCH)).rejects.toThrow(
      `Its worktree was on fix-2, not on ${BRANCH}, when its session was archived. History can reopen that session.`,
    );
    expect(existsSync(tree)).toBe(false);
  });

  it("is the worktree itself where the branch no longer has the folder it was started from", async () => {
    mkdirSync(join(web, "packages", "web"), { recursive: true });
    writeFileSync(join(web, "packages", "web", "index.ts"), "export {};\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Add the web package");
    const { cloud, push } = pushed();
    const from = join(web, "packages", "web");
    const tree = join(root, folderOf(web), "claude-csv-export");
    expect(await worktrees.makeOn(from, BRANCH)).toBe(join(tree, "packages", "web"));
    git(cloud, "mv", "packages/web", "apps");
    push("moved.csv");
    expect(await worktrees.makeOn(from, BRANCH)).toBe(tree);
    expect(existsSync(join(tree, "apps", "index.ts"))).toBe(true);
  });

  it("moves a branch of yours by that name forward, and leaves one that went its own way", async () => {
    const { push } = pushed();
    git(web, "branch", "--no-track", BRANCH, `origin/${BRANCH}`);
    push("export.test.csv");
    const tree = await worktrees.makeOn(web, BRANCH);
    expect(existsSync(join(tree, "export.test.csv"))).toBe(true);
    expect(await worktrees.remove(tree, () => [])).toEqual({ branch: BRANCH });
    rmSync(join(dirname(tree), ".claude-csv-export.json"));

    git(web, "checkout", "-q", BRANCH);
    writeFileSync(join(web, "mine.txt"), "mine\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Mine");
    const mine = git(web, "rev-parse", BRANCH);
    git(web, "checkout", "-q", "main");
    push("more.csv");
    await expect(worktrees.makeOn(web, BRANCH)).rejects.toThrow(
      `Your ${BRANCH} in ${web} and origin's each have commits the other lacks.`,
    );
    expect(git(web, "rev-parse", BRANCH)).toBe(mine);
    expect(left()).toEqual({ branches: [BRANCH], worktrees: 0 });
    expect(await worktrees.apart(web, BRANCH)).toEqual({ mine: 1, theirs: 1 });
    expect(git(await worktrees.makeOn(web, BRANCH, { asItIs: true }), "rev-parse", "HEAD")).toBe(mine);
  });

  it("tells that what you didn't commit in it is in the way of what GitHub has since", async () => {
    const { cloud, push } = pushed();
    expect(await worktrees.apart(web, BRANCH)).toBeNull();
    const tree = await worktrees.makeOn(web, BRANCH);
    push("export.test.csv");
    // Only behind: it moves forward, whatever else you changed in it.
    writeFileSync(join(tree, "README.md"), "mine\n");
    expect(await worktrees.apart(web, BRANCH)).toBeNull();
    // A file you changed, one you made, and one where GitHub has a folder now.
    for (const file of ["export.csv", "more.csv", "data"]) {
      writeFileSync(join(tree, file), "mine\n");
      if (file === "data") mkdirSync(join(cloud, file));
      writeFileSync(join(cloud, file === "data" ? "data/x.csv" : file), "theirs\n");
      push("other.csv");
      expect(await worktrees.apart(web, BRANCH)).toEqual({ mine: 0, theirs: expect.any(Number) });
      expect(await worktrees.makeOn(web, BRANCH, { asItIs: true })).toBe(tree);
      expect(readFileSync(join(tree, file), "utf8")).toBe("mine\n");
      rmSync(join(tree, file));
      git(tree, "checkout", "-q", "export.csv");
      expect(await worktrees.makeOn(web, BRANCH)).toBe(tree);
    }
  });

  it("is made from the newest commit it had once its branch is gone from GitHub and from the clone", async () => {
    pushed();
    const sha = git(web, "rev-parse", `origin/${BRANCH}`);
    git(web, "push", "-q", "origin", "--delete", BRANCH);
    git(web, "fetch", "-q", "--prune", "origin");
    // Your own branch of that name went its own way: it asks as it does while GitHub has the branch, and leaves no trace.
    const mine = git(web, "commit-tree", "-p", "main", "-m", "Mine", "main^{tree}");
    git(web, "branch", BRANCH, mine);
    expect(await worktrees.apart(web, BRANCH, sha)).toEqual({ mine: 1, theirs: 1 });
    await expect(worktrees.makeOn(web, BRANCH, { sha })).rejects.toThrow("each have commits the other lacks");
    expect(git(web, "branch", "-r", "--list", `origin/${BRANCH}`)).toBe("");
    git(web, "branch", "-D", BRANCH);
    const tree = await worktrees.makeOn(web, BRANCH, { sha });
    expect(git(tree, "rev-parse", "HEAD")).toBe(sha);
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
  });

  it("says why when the folder doesn't have the branch yet, or has it checked out itself", async () => {
    pushed();
    await expect(worktrees.makeOn(web, "claude/error-texts")).rejects.toThrow(
      `${web} doesn't have origin's claude/error-texts yet.`,
    );
    git(web, "checkout", "-q", "--track", `origin/${BRANCH}`);
    await expect(worktrees.makeOn(web, BRANCH)).rejects.toThrow(
      `${BRANCH} is checked out in ${web}. Switch to another branch there, then bring it home.`,
    );
    expect(left()).toEqual({ branches: [BRANCH], worktrees: 0 });
  });
});
