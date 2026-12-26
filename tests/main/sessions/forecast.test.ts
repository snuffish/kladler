import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Forecasts } from "../../../src/main/sessions/forecast.js";
import type { SessionInfo, WouldConflict } from "../../../src/main/sessions/sessions.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  });

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-forecast-")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** A repository with a few files committed, and a worktree of it per name, each on a branch of its own. */
function repo(...worktrees: string[]): string[] {
  const main = join(root, "main");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, "needs-you.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(main, "sidebar.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(main, "schema.ts"), "generated\n");
  writeFileSync(join(main, ".gitattributes"), "schema.ts linguist-generated\n");
  git(main, "add", "--all");
  git(main, "commit", "-q", "-m", "start");
  for (const name of worktrees) git(main, "worktree", "add", "-q", join(root, name), "-b", name);
  return [main, ...worktrees.map((name) => join(root, name))];
}

/** Sessions by id in their folders, and what their rows were last told. */
function setup(folders: Record<string, string>, more: Record<string, Partial<SessionInfo>> = {}) {
  let sessions = Object.entries(folders).map(
    ([id, cwd]): SessionInfo => ({ id, cwd, state: "running", startedAt: 0, ...more[id] }),
  );
  const rows = new Map<string, WouldConflict[]>();
  const failed = vi.fn();
  let told = 0;
  /** What each session would conflict with, each time a forecast was over. */
  const found: Record<string, WouldConflict[]>[] = [];
  const forecasts = new Forecasts({
    sessions: () => sessions,
    note: (id, clashes) => {
      if (id === "1") told += 1;
      if (clashes) rows.set(id, clashes);
      else rows.delete(id);
    },
    compared: () => void found.push(Object.fromEntries(rows)),
    failed,
  });
  forecasts.track(sessions);
  // Each forecast is some thirty runs of git, which takes a while beside the rest of the suite.
  const said = (expected: Record<string, WouldConflict[]>) =>
    vi.waitFor(() => expect(Object.fromEntries(rows)).toEqual(expected), { timeout: 4000 });
  /** Resolves once `times` forecasts have ended, since each one tells every row, also of no conflict. */
  const compared = (times: number) => vi.waitFor(() => expect(told).toBe(times), { timeout: 4000 });
  const archive = (id: string) => {
    sessions = sessions.filter((s) => s.id !== id);
    rows.delete(id);
    forecasts.track(sessions);
  };
  /** Main's list changes one session, as when it stops or is brought up elsewhere. */
  const change = (id: string, to: Partial<SessionInfo>) => {
    sessions = sessions.map((s) => (s.id === id ? { ...s, ...to } : s));
    forecasts.track(sessions);
  };
  const start = (id: string, cwd: string) => {
    sessions = [...sessions, { id, cwd, state: "running", startedAt: 0 }];
    forecasts.track(sessions);
  };
  return { forecasts, failed, found, said, compared, archive, change, start };
}

describe("which sessions' work would conflict", () => {
  it("marks both sessions when their folders change the same lines, committed or not, and clears when one gives way", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    const { forecasts, said, failed } = setup({ "1": a, "2": b, "3": main });
    // Not committed in one, committed in the other, and a new file both made.
    writeFileSync(join(b, "needs-you.ts"), "one\nB\nthree\n");
    git(b, "commit", "-q", "-am", "b");
    writeFileSync(join(a, "new.ts"), "a\n");
    writeFileSync(join(b, "new.ts"), "b\n");
    forecasts.turnEnded("2");
    await said({
      "1": [{ session: "2", files: ["needs-you.ts", "new.ts"] }],
      "2": [{ session: "1", files: ["needs-you.ts", "new.ts"] }],
    });
    writeFileSync(join(a, "needs-you.ts"), "one\nB\nthree\n");
    rmSync(join(a, "new.ts"));
    forecasts.turnEnded("1");
    await said({});
    expect(failed).not.toHaveBeenCalled();
  });

  it("says that it is over once every session has what it found, also when that is what it was", async () => {
    const [, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, found } = setup({ "1": a, "2": b });
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    writeFileSync(join(b, "needs-you.ts"), "one\nB\nthree\n");
    const both = {
      "1": [{ session: "2", files: ["needs-you.ts"] }],
      "2": [{ session: "1", files: ["needs-you.ts"] }],
    };
    forecasts.turnEnded("1");
    await vi.waitFor(() => expect(found).toEqual([both]), { timeout: 4000 });
    forecasts.turnEnded("2");
    await vi.waitFor(() => expect(found).toEqual([both, both]), { timeout: 4000 });
  });

  it("marks no session while only one has changed a line", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    const { said, compared } = setup({ "1": a, "2": b, "3": main });
    await compared(1);
    await said({});
  });

  it("leaves edits to different files and to different lines of one file alone", async () => {
    const [, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, said, failed, compared } = setup({ "1": a, "2": b });
    writeFileSync(join(a, "needs-you.ts"), "ONE\ntwo\nthree\n");
    writeFileSync(join(b, "needs-you.ts"), "one\ntwo\nTHREE\n");
    writeFileSync(join(b, "sidebar.ts"), "b\n");
    forecasts.turnEnded("1");
    await compared(1);
    await said({});
    expect(failed).not.toHaveBeenCalled();
  });

  it("doesn't count a generated file, compare sessions that share a folder, or a session that only reads", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, said, compared } = setup({ "1": a, "2": a, "3": main, "4": b }, { "4": { readOnly: true } });
    writeFileSync(join(a, "schema.ts"), "a\n");
    writeFileSync(join(main, "schema.ts"), "main\n");
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(b, "sidebar.ts"), "b\n");
    forecasts.turnEnded("1");
    await compared(1);
    await said({});
    // Both sessions of the shared folder conflict with the session in the other one.
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("3");
    await said({
      "1": [{ session: "3", files: ["sidebar.ts"] }],
      "2": [{ session: "3", files: ["sidebar.ts"] }],
      "3": [
        { session: "1", files: ["sidebar.ts"] },
        { session: "2", files: ["sidebar.ts"] },
      ],
    });
  });

  it("takes an archived session off the other's row, and keeps repositories apart", async () => {
    const [main, a] = repo("a") as [string, string];
    const other = join(root, "other");
    mkdirSync(other);
    git(other, "init", "-q", "-b", "main");
    writeFileSync(join(other, "sidebar.ts"), "other\n");
    git(other, "add", "--all");
    git(other, "commit", "-q", "-m", "start");
    const { forecasts, said, archive } = setup({ "1": a, "2": main, "3": other });
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("1");
    forecasts.turnEnded("3");
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    archive("2");
    await said({});
  });

  it("compares at the first list, as after a launch, and again when a session joins or stops being compared", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    const { said, change, start } = setup({ "1": a, "2": main });
    const both = { "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] };
    await said(both);
    start("3", main);
    await said({
      "1": [...both["1"], { session: "3", files: ["sidebar.ts"] }],
      "2": both["2"],
      "3": both["2"],
    });
    // Your own pull request's session, stopped: its folder is no longer compared, and its own line goes too.
    change("2", { own: { organization: "o", repositoryId: "r", repository: "r", source: "b", id: 1, title: "t" } });
    change("2", { state: "stopped" });
    await said({ "1": [{ session: "3", files: ["sidebar.ts"] }], "3": [{ session: "1", files: ["sidebar.ts"] }] });
  });

  it("goes on past a branch with no history in common or no commit", async () => {
    const [main, a, pages] = repo("a", "pages") as [string, string, string];
    git(pages, "checkout", "-q", "--orphan", "gh-pages");
    git(pages, "rm", "-rfq", ".");
    writeFileSync(join(pages, "sidebar.ts"), "pages\n");
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    git(pages, "add", "--all");
    git(pages, "commit", "-q", "-m", "pages");
    // And a branch with no commit yet, which has nothing to merge from.
    git(main, "worktree", "add", "-q", join(root, "fresh"), "-b", "fresh");
    git(join(root, "fresh"), "checkout", "-q", "--orphan", "docs");
    const { said, failed } = setup({ "1": a, "2": main, "3": pages, "4": join(root, "fresh") });
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    expect(failed).not.toHaveBeenCalled();
  });

  it("writes nothing new for folders that didn't change", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    const { forecasts, compared } = setup({ "1": a, "2": main });
    await compared(1);
    const objects = () => git(main, "count-objects");
    const before = objects();
    forecasts.turnEnded("1");
    forecasts.turnEnded("2");
    await compared(2);
    expect(objects()).toBe(before);
  });

  it("compares again once you commit in a terminal, with no turn that ended (SS12)", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    writeFileSync(join(b, "needs-you.ts"), "one\nB\nthree\n");
    const { forecasts, said, compared } = setup({ "1": a, "2": b, "3": main });
    await said({ "1": [{ session: "2", files: ["needs-you.ts"] }], "2": [{ session: "1", files: ["needs-you.ts"] }] });
    await compared(1);
    forecasts.look();
    writeFileSync(join(a, "needs-you.ts"), "one\nB\nthree\n");
    git(a, "commit", "-q", "-am", "Take b's line");
    await vi.waitFor(
      () => {
        forecasts.look();
        return said({});
      },
      { timeout: 8000 },
    );
    // Nothing moved since, so nothing is compared.
    await compared(2);
    forecasts.look();
    await new Promise((done) => setTimeout(done, 200));
    await compared(2);
  });

  it("marks a session whose work would conflict with the branch it lands on, with the pull request that moved it", async () => {
    const [main, a] = repo("a") as [string, string];
    const { forecasts, said, failed, compared } = setup({ "1": a });
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    writeFileSync(join(a, "schema.ts"), "a\n");
    forecasts.turnEnded("1");
    await compared(1);
    await said({});
    // main moves: a pull request merged with a merge commit changes the same line, and a generated file that doesn't
    // count.
    const merge = (branch: string, subject: string, text: string) => {
      git(main, "checkout", "-q", "-b", branch);
      writeFileSync(join(main, "needs-you.ts"), text);
      writeFileSync(join(main, "schema.ts"), `${branch}\n`);
      git(main, "commit", "-q", "-am", "Work on the branch");
      git(main, "checkout", "-q", "main");
      git(main, "merge", "-q", "--no-ff", branch, "-m", subject);
    };
    merge("groups", "Merged PR 214: Count the groups", "one\nMAIN\nthree\n");
    forecasts.turnEnded("1");
    await said({ "1": [{ branch: "main", pull: 214, files: ["needs-you.ts"] }] });
    merge("fourth", "Merge pull request #215 from me/fourth", "one\nMAIN\nthree\nfour\n");
    forecasts.turnEnded("1");
    await said({ "1": [{ branch: "main", pull: 215, files: ["needs-you.ts"] }] });
    // A squashed one names itself at the subject's end, and one to another file doesn't matter.
    writeFileSync(join(main, "needs-you.ts"), "one\nMAIN\nthree\nfour\nfive\n");
    git(main, "commit", "-q", "-am", "Add a fifth (#216)");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    git(main, "commit", "-q", "-am", "Merged PR 217: Restyle the sidebar");
    forecasts.turnEnded("1");
    await said({ "1": [{ branch: "main", pull: 216, files: ["needs-you.ts"] }] });
    // A later commit to the file names no pull request.
    writeFileSync(join(main, "needs-you.ts"), "one\nMAIN\nthree\nfour\nfive\nsix\n");
    git(main, "commit", "-q", "-am", "Add a sixth");
    forecasts.turnEnded("1");
    await said({ "1": [{ branch: "main", files: ["needs-you.ts"] }] });
    // The branch takes main in and settles the file: nothing is left to say.
    git(a, "checkout", "-q", "--", "schema.ts");
    writeFileSync(join(a, "needs-you.ts"), "one\nMAIN\nthree\nfour\nfive\nsix\n");
    forecasts.turnEnded("1");
    await said({});
    expect(failed).not.toHaveBeenCalled();
  }, 20_000);

  it.each([
    ["the branch origin's HEAD names", false],
    ["origin's main where nothing says which branch is origin's", true],
  ])("goes by %s as last fetched, also for the main checkout, and names the session there as well", async (_, bare) => {
    const [origin] = repo() as [string];
    const clone = join(root, "clone");
    git(root, "clone", "-q", origin, clone);
    if (bare) git(clone, "remote", "set-head", "origin", "--delete");
    git(clone, "worktree", "add", "-q", join(root, "b"), "-b", "b");
    const { forecasts, said, failed } = setup({ "1": clone, "2": join(root, "b") });
    writeFileSync(join(origin, "sidebar.ts"), "one\nORIGIN\nthree\n");
    git(origin, "commit", "-q", "-am", "Merged PR 215: Rename the counts");
    writeFileSync(join(clone, "sidebar.ts"), "one\nCLONE\nthree\n");
    writeFileSync(join(root, "b", "sidebar.ts"), "one\nB\nthree\n");
    forecasts.turnEnded("1");
    // Not fetched yet: only the two sessions are known to collide.
    const each = { "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] };
    await said(each);
    git(clone, "fetch", "-q");
    forecasts.turnEnded("2");
    const moved = { branch: "main", pull: 215, files: ["sidebar.ts"] };
    await said({ "1": [...each["1"], moved], "2": [...each["2"], moved] });
    expect(failed).not.toHaveBeenCalled();
  });

  it("keeps no tree for a repository with one checkout, and takes the lines off when git fails", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(main, "new.ts"), "main\n");
    const alone = setup({ "1": main, "2": main });
    const before = git(main, "count-objects");
    alone.forecasts.turnEnded("1");
    await alone.compared(1);
    expect(git(main, "count-objects")).toBe(before);

    writeFileSync(join(a, "new.ts"), "a\n");
    const { forecasts, said, failed } = setup({ "1": a, "2": main });
    await said({ "1": [{ session: "2", files: ["new.ts"] }], "2": [{ session: "1", files: ["new.ts"] }] });
    rmSync(a, { recursive: true });
    forecasts.turnEnded("2");
    await said({});
    expect(failed).toHaveBeenCalledExactlyOnceWith(main, expect.any(Error));
  });

  it("asks git once for the turns that end before it has started", async () => {
    const [main, a] = repo("a") as [string, string];
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = join(root, "bin");
    mkdirSync(bin);
    // Git itself, with a mark in a file for each merge it is asked to forecast.
    const merges = join(root, "merges");
    const counting = `#!/bin/sh\nfor arg in "$@"; do [ "$arg" = merge-tree ] && echo merge >> ${merges}; done\nexec ${real} "$@"\n`;
    writeFileSync(join(bin, "git"), counting);
    chmodSync(join(bin, "git"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    const { forecasts, said, start } = setup({ "1": a, "2": main });
    for (const id of ["1", "2", "1", "2"]) forecasts.turnEnded(id);
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    // A session that joins is compared last, so any forecast too many has run once its row is told.
    start("3", main);
    await said({
      "1": ["2", "3"].map((session) => ({ session, files: ["sidebar.ts"] })),
      "2": [{ session: "1", files: ["sidebar.ts"] }],
      "3": [{ session: "1", files: ["sidebar.ts"] }],
    });
    expect(readFileSync(merges, "utf8")).toBe("merge\nmerge\n");
    forecasts.turnEnded("1");
    await vi.waitFor(() => expect(readFileSync(merges, "utf8")).toBe("merge\nmerge\nmerge\n"), { timeout: 4000 });
  });

  it("says once why it can't forecast with a git too old for it, and marks no row", async () => {
    const [main, a] = repo("a") as [string, string];
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = join(root, "bin");
    mkdirSync(bin);
    // As git before 2.38 answers: it knows no --write-tree.
    const old = `#!/bin/sh\nfor arg in "$@"; do [ "$arg" = merge-tree ] && { echo "usage: git merge-tree <base-tree> <branch1> <branch2>" >&2; exit 129; }; done\nexec ${real} "$@"\n`;
    writeFileSync(join(bin, "git"), old);
    chmodSync(join(bin, "git"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    const { forecasts, said, failed, compared } = setup({ "1": a, "2": main });
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("1");
    await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
    forecasts.turnEnded("2");
    await compared(2);
    expect(failed).toHaveBeenCalledExactlyOnceWith(main, expect.any(Error));
    expect(String(failed.mock.calls[0]?.[1])).toMatch(
      /git merge-tree failed .*usage: git merge-tree.*\. This needs git 2\.38 or newer$/,
    );
    await said({});
  });
});
