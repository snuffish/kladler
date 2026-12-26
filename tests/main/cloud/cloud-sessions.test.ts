import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CloudRow,
  type CloudSession,
  CloudSessions,
  cloudBranch,
  cloudPullLink,
  cloudSessionLink,
  FolderGone,
} from "../../../src/main/cloud/cloud-sessions.js";
import { pushedSince } from "../../../src/shared/cards.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-cloud-sessions-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const TASK = "Add a CSV export to the report list.\nFollow the PDF export and add tests.";

function store(file = join(dir, "cloud-sessions.json")) {
  let n = 0;
  const onChange = vi.fn<(rows: CloudRow[]) => void>();
  const sessions = new CloudSessions({ file, newId: () => `cloud-${++n}`, now: () => 1_000 + n, onChange });
  return { sessions, onChange, file };
}

/** A saved session as its row before GitHub was read this launch. */
const unread = (s: CloudSession): CloudRow => ({ ...s, readAt: null, failed: null, unread: null });

describe("a cloud session's branch", () => {
  it("makes a branch under claude/ from the task's first words, which no other row has", () => {
    expect(cloudBranch(TASK, [])).toBe("claude/add-a-csv-export-to");
    expect(cloudBranch(TASK, ["claude/add-a-csv-export-to", "claude/add-a-csv-export-to-2"])).toBe(
      "claude/add-a-csv-export-to-3",
    );
    expect(cloudBranch("Översätt felmeddelandena: `E_AUTH`, 2 st!", [])).toBe(
      "claude/oversatt-felmeddelandena-e-auth-2",
    );
    expect(cloudBranch("internationalization ".repeat(4), [])).toBe("claude/internationalization-internationalizatio");
    expect(cloudBranch("修复登录", [])).toBe("claude/task");
  });
});

describe("the saved cloud sessions", () => {
  it("saves a row with its branch before it answers, newest first, and brings them back at the next launch", async () => {
    const first = store();
    const start = { repository: "acme/shop-web", folder: "/work/shop-web", from: "main" };
    const one = await first.sessions.add(start, ` ${TASK} `, []);
    expect(one).toEqual({
      ...{ id: "cloud-1", name: "Add a CSV export to the report list.", task: TASK },
      ...{ ...start, branch: "claude/add-a-csv-export-to", openedAt: 1_001, pushed: null, pull: null, home: null },
    });
    // A long first line is cut to a title's length.
    const long = await first.sessions.add(
      { repository: "acme/docs", folder: "/work/docs", from: null },
      "word ".repeat(30),
      [],
    );
    expect(long.name).toBe(`${"word ".repeat(13)}word…`);
    await first.sessions.remove(long.id);
    // In the file by the time the caller opens the browser.
    expect(JSON.parse(readFileSync(first.file, "utf8"))).toEqual({ sessions: [one] });
    const [two, other] = await Promise.all([
      first.sessions.add(start, TASK, []),
      first.sessions.add({ repository: "acme/shop-api", folder: "/work/shop-api", from: null }, TASK, []),
    ]);
    expect([two.branch, other.branch]).toEqual(["claude/add-a-csv-export-to-2", "claude/add-a-csv-export-to"]);
    expect(first.onChange).toHaveBeenLastCalledWith([other, two, one].map(unread));

    const next = store();
    await next.sessions.read();
    expect(next.sessions.list()).toEqual([other, two, one].map(unread));
    expect(next.onChange).toHaveBeenCalledExactlyOnceWith([other, two, one].map(unread));
  });

  it("keeps what GitHub had of a row's branch across a launch, and how this launch's reads went", async () => {
    const { sessions, onChange, file } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    const read = { readAt: 1_001, failed: null, unread: null };
    await sessions.saw(one.id, { pushed: null, pull: { pull: null } });
    expect(sessions.list()).toEqual([{ ...one, ...read }]);

    const ahead = { commits: 2, added: 111, removed: 9 };
    const inCommit = { what: "done" as const, text: "The CSV writer is in." };
    const pushed = { sha: "3f9c2a1", subject: "Add the CSV writer", at: 900, ahead, said: inCommit };
    await sessions.saw(one.id, { pushed, pull: { pull: null } });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ sessions: [{ ...one, pushed }] });
    sessions.failed(one.id, new Error("git ls-remote failed"));
    expect(onChange).toHaveBeenLastCalledWith([{ ...one, pushed, ...read, failed: "git ls-remote failed" }]);
    // A read that succeeds takes the failure off, also when it has nothing new.
    await sessions.saw(one.id, { pushed, pull: { pull: null } });
    expect(onChange).toHaveBeenLastCalledWith([{ ...one, pushed, ...read }]);

    // Its pull request is saved with what Claude said there, and stays when gh can't read it any more.
    const said = { what: "asks" as const, text: "Include archived reports?", at: 950 };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said };
    await sessions.saw(one.id, { pushed, pull: { pull } });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ sessions: [{ ...one, pushed, pull }] });
    const missing = { kind: "missing" as const, why: "gh: command not found" };
    await sessions.saw(one.id, { pushed, pull: { unread: missing } });
    expect(onChange).toHaveBeenLastCalledWith([{ ...one, pushed, pull, ...read, unread: missing }]);

    const next = store();
    await next.sessions.read();
    expect(next.sessions.list()).toEqual([unread({ ...one, pushed, pull })]);

    // A row removed while GitHub was read gets nothing.
    await sessions.remove(one.id);
    await sessions.saw(one.id, { pushed, pull: { pull } });
    sessions.failed(one.id, new Error("git ls-remote failed"));
    expect(sessions.list()).toEqual([]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ sessions: [] });
  });

  it("moves every row of a folder that is gone, and leaves the rest (plan CF14)", async () => {
    const { sessions, file, onChange } = store();
    const start = { repository: "acme/shop-web", folder: "/work/shop-web", from: "main" };
    const one = await sessions.add(start, TASK, []);
    const two = await sessions.add(start, "Fix the header", []);
    const other = await sessions.add({ ...start, folder: "/work/other" }, "Fix the footer", []);
    await sessions.saw(one.id, { pushed: null, pull: { pull: null } });
    for (const { id } of [one, two]) sessions.failed(id, new FolderGone("/work/shop-web"));
    expect(sessions.list().map((r) => [r.id, r.gone])).toEqual([
      [other.id, undefined],
      [two.id, true],
      [one.id, true],
    ]);
    expect(sessions.list()[2]?.readAt).not.toBeNull();
    await sessions.moved(one.id, "/code/shop-web");
    // Nothing was read there yet.
    expect(sessions.list()[2]?.readAt).toBeNull();
    expect(sessions.list().map((r) => [r.id, r.folder, r.failed, r.gone])).toEqual([
      [other.id, "/work/other", null, undefined],
      [two.id, "/code/shop-web", null, undefined],
      [one.id, "/code/shop-web", null, undefined],
    ]);
    expect(onChange).toHaveBeenLastCalledWith(sessions.list());
    expect(JSON.parse(readFileSync(file, "utf8")).sessions[2]).toEqual({ ...one, folder: "/code/shop-web" });
    await expect(sessions.moved("cloud-9", "/code")).rejects.toThrow("No cloud session cloud-9");
  });

  it("keeps the newest commit you left where it is, and what the branch here lacks (plan CF12)", async () => {
    const { sessions, file } = store();
    const { id } = await sessions.add({ repository: "acme/shop-web", folder: "/work", from: "main" }, TASK, []);
    const saw = (sha: string, lacks?: string[]) =>
      sessions.saw(id, {
        pushed: { sha, subject: "One", at: 900, ahead: null },
        pull: { pull: null },
        ...(lacks && { lacks }),
      });
    const since = () => sessions.list().map(pushedSince);
    await saw("aaa");
    await sessions.broughtHome(id, { cwd: "/tmp/csv", took: null, sha: "aaa", got: false });
    // Both sides had moved on when it came home, and you had it brought home as it is.
    await saw("aaa", ["One"]);
    expect(since()).toEqual([[]]);
    await saw("bbb", ["One", "Two"]);
    expect(since()).toEqual([["One", "Two"]]);
    await sessions.caughtUp(id, "bbb", false);
    expect(since()).toEqual([[]]);
    expect(sessions.list()[0]?.lacks).toEqual(["One", "Two"]);
    expect(JSON.parse(readFileSync(file, "utf8")).sessions[0].home).toMatchObject({ sha: "aaa", left: "bbb" });
    await saw("ccc", ["One", "Two", "Three"]);
    expect(since()).toEqual([["One", "Two", "Three"]]);
    await sessions.caughtUp(id, "ccc", true);
    expect(sessions.list()[0]?.lacks).toBeUndefined();
    const ended = { how: "merged" as const, at: 950, into: "main" };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: false, said: null, ended };
    const pushed = { sha: "ddd", subject: "Four", at: 940, ahead: null };
    await sessions.saw(id, { pushed, pull: { pull }, lacks: ["Four"] });
    expect(since()).toEqual([[]]);
  });

  it("knows of the commit it was brought home at, not of one pushed meanwhile (plan CF12)", async () => {
    const { sessions } = store();
    const { id } = await sessions.add({ repository: "acme/shop-web", folder: "/work", from: "main" }, TASK, []);
    const saw = (sha: string, lacks: string[]) =>
      sessions.saw(id, { pushed: { sha, subject: "One", at: 900, ahead: null }, pull: { pull: null }, lacks });
    await saw("bbb", ["Two"]);
    await sessions.broughtHome(id, { cwd: "/tmp/csv", took: null, sha: "aaa", got: false });
    expect(sessions.list().map(pushedSince)).toEqual([["Two"]]);
    // Its worktree has them now, so they aren't offered until the next read says otherwise.
    await sessions.broughtHome(id, { cwd: "/tmp/csv", took: null, sha: "bbb", got: true });
    expect(sessions.list()[0]?.lacks).toBeUndefined();
  });

  it("says that the folder is gone only while the newest read said so", async () => {
    const { sessions } = store();
    const { id } = await sessions.add({ repository: "acme/shop-web", folder: "/work", from: "main" }, TASK, []);
    const pushed = { sha: "aaa", subject: "One", at: 900, ahead: null };
    await sessions.saw(id, { pushed, pull: { pull: null }, lacks: ["One"] });
    sessions.failed(id, new FolderGone("/work"));
    expect(sessions.list()[0]).toMatchObject({ gone: true, lacks: ["One"] });
    sessions.failed(id, new Error("Could not resolve host: github.com"));
    expect(sessions.list()[0]).toMatchObject({ failed: "Could not resolve host: github.com", lacks: ["One"] });
    expect(sessions.list()[0]?.gone).toBeUndefined();
  });

  it("removes a row, and says when there is none to remove", async () => {
    const { sessions, file } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    await sessions.remove(one.id);
    expect(sessions.list()).toEqual([]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ sessions: [] });
    await expect(sessions.remove(one.id)).rejects.toThrow("No cloud session cloud-1");
    expect(() => sessions.get("cloud-9")).toThrow("No cloud session cloud-9");
  });

  it("keeps the worktree a row was brought home to, and reads a row saved before rows could be", async () => {
    const { sessions, onChange, file } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    await sessions.broughtHome(one.id, {
      ...{ cwd: "/profile/worktrees/shop-web/claude-csv", took: 950, sha: undefined, got: true },
    });
    const home = { cwd: "/profile/worktrees/shop-web/claude-csv", at: 1_001, took: 950 };
    expect(onChange).toHaveBeenLastCalledWith([unread({ ...one, home })]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ sessions: [{ ...one, home }] });
    const again = store(file);
    await again.sessions.read();
    expect(again.sessions.list()).toEqual([unread({ ...one, home })]);
    await expect(
      sessions.broughtHome("cloud-9", { cwd: "/tmp", took: null, sha: undefined, got: true }),
    ).rejects.toThrow("No cloud session cloud-9");

    const { home: _, ...before } = one;
    writeFileSync(file, JSON.stringify({ sessions: [before] }));
    const next = store();
    await next.sessions.read();
    expect(next.sessions.list()).toEqual([unread(one)]);
    writeFileSync(file, JSON.stringify({ sessions: [{ ...one, home: { cwd: "/tmp" } }] }));
    await expect(store().sessions.read()).rejects.toThrow(
      "A cloud session that was brought home needs its worktree and when",
    );
  });

  it("keeps the commit a row was first brought home at, also when it is brought home again", async () => {
    const { sessions, file } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    const seen = (sha: string) => ({ pushed: { sha, subject: "Add it", at: 900, ahead: null }, pull: { pull: null } });
    await sessions.saw(one.id, seen("3f9c2a1"));
    await sessions.broughtHome(one.id, { cwd: "/tmp/csv", took: null, sha: "3f9c2a1", got: true });
    await sessions.saw(one.id, seen("9a40c57"));
    await sessions.broughtHome(one.id, { cwd: "/tmp/csv", took: null, sha: "9a40c57", got: true });
    const next = store(file);
    await next.sessions.read();
    expect(next.sessions.get(one.id).home).toEqual({ cwd: "/tmp/csv", at: 1_001, sha: "3f9c2a1", left: "9a40c57" });
  });

  it("keeps how a pull request ended and when the session itself last committed", async () => {
    const { sessions, file } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    const pushed = { sha: "3f9c2a1", subject: "Yours", at: 990, ahead: null, ownAt: 900 };
    const ended = { how: "merged" as const, at: 995, into: "main" };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: false, said: null, ended };
    await sessions.saw(one.id, { pushed, pull: { pull } });
    const next = store(file);
    await next.sessions.read();
    expect(next.sessions.get(one.id)).toMatchObject({ pushed, pull });
    const bad = { ...one, pushed, pull: { ...pull, ended: { how: "lost", at: 995, into: "main" } } };
    writeFileSync(file, JSON.stringify({ sessions: [bad] }));
    await expect(store(file).sessions.read()).rejects.toThrow("how a pull request ended");
  });

  it("opens only a session's page on claude.ai from the file", async () => {
    const { sessions, file } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    const pushed = { sha: "3f9c2a1", subject: "Add it", at: 900, ahead: null, page: "file:///etc/passwd" };
    writeFileSync(file, JSON.stringify({ sessions: [{ ...one, pushed }] }));
    await expect(store(file).sessions.read()).rejects.toThrow("needs an address on claude.ai");
  });

  it("shows no row that couldn't be saved", async () => {
    const { sessions, onChange } = store(join(dir, "missing", "cloud-sessions.json"));
    await expect(
      sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []),
    ).rejects.toThrow(/ENOENT/);
    expect(sessions.list()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("starts with no rows without a file, and refuses a file that isn't its own", async () => {
    const { sessions, file } = store();
    await sessions.read();
    expect(sessions.list()).toEqual([]);
    writeFileSync(file, JSON.stringify({ sessions: [{ id: "cloud-1", task: TASK }] }));
    await expect(sessions.read()).rejects.toThrow(
      "A cloud session needs an id, a name, a task, a repository, a folder",
    );
    const whole = { id: "cloud-1", name: "A", task: TASK, repository: "acme/shop-web", folder: "/work/shop-web" };
    const saved = { ...whole, branch: "claude/a", from: null, openedAt: 1, pushed: { sha: "3f9c2a1" } };
    writeFileSync(file, JSON.stringify({ sessions: [saved] }));
    await expect(sessions.read()).rejects.toThrow("What a cloud session pushed needs a commit");
    const pushed = { sha: "3f9c2a1", subject: "Add the CSV writer", at: 900, ahead: null };
    writeFileSync(file, JSON.stringify({ sessions: [{ ...saved, pushed, pull: { number: 482 } }] }));
    await expect(sessions.read()).rejects.toThrow("A cloud session's pull request needs its number");
    writeFileSync(file, "[]");
    await expect(sessions.read()).rejects.toThrow(`${file}: expected { "sessions": [...] }`);
  });

  it("gives out no branch that is on GitHub already, as a removed row's can be", async () => {
    const { sessions } = store();
    const start = { repository: "acme/shop-web", folder: "/work/shop-web", from: "main" };
    const pushed = ["claude/add-a-csv-export-to", "claude/eslint-10"];
    expect((await sessions.add(start, TASK, pushed)).branch).toBe("claude/add-a-csv-export-to-2");
  });

  it("saves nothing over rows it couldn't read", async () => {
    const { sessions, file } = store();
    const kept = JSON.stringify({ sessions: [{ id: "cloud-1", task: TASK }] });
    writeFileSync(file, kept);
    await expect(sessions.read()).rejects.toThrow("A cloud session needs an id");
    await expect(
      sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []),
    ).rejects.toThrow(
      "The saved cloud sessions couldn't be read, so nothing is saved over them: A cloud session needs",
    );
    expect(readFileSync(file, "utf8")).toBe(kept);
  });
});

describe("the link of a saved cloud session", () => {
  it("carries the task, then the brief with its branch and its pull request's title", async () => {
    const { sessions } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    const link = new URL(cloudSessionLink(one));
    expect(link.searchParams.get("repositories")).toBe("acme/shop-web");
    const prompt = link.searchParams.get("prompt") ?? "";
    expect(prompt.startsWith(`${TASK}\n\nHow to report.`)).toBe(true);
    expect(prompt).toContain("1. Work on the branch claude/add-a-csv-export-to. Push your first commit to it early.");
    expect(prompt).toContain(
      'open a draft pull request from that branch, titled "Add a CSV export to the report list."',
    );
    expect(prompt).toContain('Start the comment with the line "MoonVane: asks you"');
    expect(prompt).toContain('Start the comment with the line "MoonVane: done"');
  });

  it("tells how to clone from Azure DevOps with the environment's token, and to report in commits", async () => {
    const { sessions } = store();
    const start = { repository: "dev.azure.com/contoso/my shop/shop-web", folder: "/work/shop-web", from: "main" };
    const link = new URL(cloudSessionLink(await sessions.add(start, TASK, [])));
    expect(link.searchParams.has("repositories")).toBe(false);
    const prompt = link.searchParams.get("prompt") ?? "";
    expect(prompt.startsWith(`${TASK}\n\nWhere the code is.`)).toBe(true);
    expect(prompt).toContain(
      "Clone https://dev.azure.com/contoso/my%20shop/_git/shop-web first, and work on the branch claude/add-a-csv-export-to, made from main.",
    );
    expect(prompt).toContain("its REST API at https://dev.azure.com/contoso/my%20shop/_apis with the same token");
    expect(prompt).toContain('with "MoonVane: asks you" as a line of its own after it');
    expect(prompt).toContain('then the line "MoonVane: done"');
  });

  it("is claude.ai's own list once the session pushed, where the task isn't sent again", async () => {
    const { sessions } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    const pushed = { sha: "3f9c2a1", subject: "Add the CSV writer", at: 900, ahead: null };
    expect(cloudSessionLink({ ...one, pushed })).toBe("https://claude.ai/code");
    // Its commits said which one it is.
    const page = "https://claude.ai/code/session_01AbCd";
    expect(cloudSessionLink({ ...one, pushed: { ...pushed, page } })).toBe(page);
  });
});

describe("cloudPullLink", () => {
  it("is the pull request's page on GitHub, and no address a changed file names elsewhere", async () => {
    const { sessions } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    expect(() => cloudPullLink(one)).toThrow("Add a CSV export to the report list. has no pull request yet");
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said: null };
    expect(cloudPullLink({ ...one, pull })).toBe(pull.url);
    for (const url of ["file:///etc/passwd", "https://github.com.evil.example/acme/shop-web/pull/482", "pull/482"])
      expect(() => cloudPullLink({ ...one, pull: { ...pull, url } })).toThrow(
        `The pull request's address isn't on GitHub: ${url}`,
      );
  });

  it("is the page on Azure DevOps for a repository there", async () => {
    const { sessions } = store();
    const repository = "dev.azure.com/contoso/shop/shop-web";
    const one = await sessions.add({ repository, folder: "/work/shop-web", from: "main" }, TASK, []);
    const url = "https://dev.azure.com/contoso/shop/_git/shop-web/pullrequest/482";
    const pull = { number: 482, url, draft: true, said: null };
    expect(cloudPullLink({ ...one, pull })).toBe(url);
    expect(() =>
      cloudPullLink({ ...one, pull: { ...pull, url: "https://github.com/acme/shop-web/pull/482" } }),
    ).toThrow("isn't on Azure DevOps");
  });
});
