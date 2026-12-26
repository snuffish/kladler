import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Follow, Inbox, InboxPull, PullEnd } from "@moonvane/azure-devops/protocol";
import { expect, it, vi } from "vitest";
import { Follows } from "../../../src/main/pulls/follows.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

const ITEM = { organization: "acme", id: 9106 };
const PULL = {
  ...{ organization: "acme", project: "shop", projectId: "p1", repository: "web", repositoryId: "r1", id: 48 },
  ...{ source: "retries", group: "yours", created: "2026-12-22T09:00:00Z", url: "https://x/48" },
} as InboxPull;
let syncs = 0;
/** The next sync's inbox. */
const synced = (pulls: InboxPull[]): Inbox => ({
  ...{
    state: "synced",
    at: new Date(Date.UTC(2026, 11, 22) + ++syncs).toISOString(),
    pulls,
    failures: [],
    error: null,
  },
});

/** One session of item 9106, on a branch of its own. */
function started(others: Partial<SessionInfo>[] = []) {
  const cwd = mkdtempSync(join(tmpdir(), "follows-"));
  execFileSync("git", ["init", "-q", "-b", "retries", cwd]);
  execFileSync("git", ["-C", cwd, "remote", "add", "origin", "https://dev.azure.com/acme/shop/_git/web"]);
  const set = { asks: true, end: "completed" as PullEnd | "unsure" };
  const follow = vi.fn(
    async (_: unknown, { pull, when }: Pick<Follow, "pull" | "when">): Promise<Follow | null> => ({
      ...{ when, pull, changes: [], stays: null },
    }),
  );
  const session = { id: "s1", cwd, item: { ...ITEM, project: "shop", title: "Retry" } } as unknown as SessionInfo;
  const log = { warn: vi.fn(), error: vi.fn() };
  const open = () =>
    new Follows({
      file: join(cwd, "pull-follows.json"),
      sessions: () => [session, ...others.map((s) => ({ ...session, ...s }))],
      asks: () => set.asks,
      follow,
      endOf: async () => set.end,
      onChange: () => {},
      log,
    });
  return { cwd, set, follow, open, log };
}
const whens = (follows: Follows) => follows.current().map(({ item, follow }) => `${item.id} ${follow.when}`);

it("offers once when a session's branch gets a pull request, and once more when that is merged", async () => {
  const { follow, open } = started();
  const follows = open();
  await follows.look(synced([]));
  expect(whens(follows)).toEqual([]);
  const opened = synced([PULL]);
  await follows.look(opened);
  await follows.look(opened);
  expect(whens(follows)).toEqual(["9106 opened"]);
  expect(follow).toHaveBeenCalledOnce();
  await follows.answer({ item: ITEM, pull: PULL, when: "opened" });
  expect(whens(follows)).toEqual([]);
  // Also after a restart.
  const later = open();
  await later.look(synced([PULL]));
  expect(whens(later)).toEqual([]);
  await later.look(synced([]));
  expect(whens(later)).toEqual(["9106 merged"]);
  await later.answer({ item: ITEM, pull: PULL, when: "merged" });
  await later.look(synced([]));
  expect(whens(later)).toEqual([]);
  expect(follow).toHaveBeenCalledTimes(2);
});

it("takes the offer back when the pull request is abandoned, and waits while that can't be told", async () => {
  const { set, open } = started();
  const follows = open();
  await follows.look(synced([PULL]));
  set.end = "unsure";
  await follows.look(synced([]));
  expect(whens(follows)).toEqual(["9106 opened"]);
  set.end = "abandoned";
  await follows.look(synced([]));
  expect(whens(follows)).toEqual([]);
});

it("waits with a draft until it is ready", async () => {
  const { open } = started();
  const follows = open();
  await follows.look(synced([{ ...PULL, draft: true }]));
  expect(whens(follows)).toEqual([]);
  await follows.look(synced([PULL]));
  expect(follows.current()).toMatchObject([{ item: ITEM, sessions: ["s1"] }]);
});

it("offers nothing for a teammate's pull request, or when Settings says never", async () => {
  const { set, follow, open } = started();
  const follows = open();
  await follows.look(synced([{ ...PULL, group: "waiting" }]));
  set.asks = false;
  await follows.look(synced([PULL]));
  expect(whens(follows)).toEqual([]);
  expect(follow).not.toHaveBeenCalled();
});

it("asks again at the next sync when the items couldn't be read", async () => {
  const { follow, open, log } = started();
  follow.mockRejectedValueOnce(new Error("answered 503"));
  const follows = open();
  await follows.look(synced([PULL]));
  expect(whens(follows)).toEqual([]);
  expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("answered 503"));
  await follows.look(synced([PULL]));
  expect(whens(follows)).toEqual(["9106 opened"]);
});

it("reads a waiting offer again at the next sync, and drops it when there is nothing left to do", async () => {
  const { follow, open } = started();
  const follows = open();
  await follows.look(synced([PULL]));
  const [first] = follows.current();
  await follows.look(synced([PULL]));
  expect(follow).toHaveBeenCalledTimes(2);
  expect(follows.current()[0]?.at).toBe(first?.at);
  follow.mockResolvedValueOnce(null);
  await follows.look(synced([PULL]));
  expect(whens(follows)).toEqual([]);
});

it("reads the offers anew after another sign-in", async () => {
  const { open } = started();
  const follows = open();
  const inbox = synced([PULL]);
  await follows.look(inbox);
  await follows.look({ state: "syncing" });
  expect(whens(follows)).toEqual([]);
  await follows.look(inbox);
  expect(whens(follows)).toEqual(["9106 opened"]);
});

it("asks to link it after the merge only when you weren't asked before", async () => {
  const { follow, open } = started();
  const follows = open();
  await follows.look(synced([PULL]));
  await follows.look(synced([]));
  expect(follow).toHaveBeenLastCalledWith(ITEM, expect.objectContaining({ when: "merged", link: true }));
  const other = started();
  const asked = other.open();
  await asked.look(synced([PULL]));
  await asked.answer({ item: ITEM, pull: PULL, when: "opened" });
  await asked.look(synced([]));
  expect(other.follow).toHaveBeenLastCalledWith(ITEM, expect.objectContaining({ when: "merged", link: false }));
});

it("knows whose pull request it is where sessions of two items share a folder only by the branch's number", async () => {
  const item = { organization: "acme", project: "shop", id: 202, title: "Refunds" };
  const unsure = started([{ id: "s2", item }]).open();
  await unsure.look(synced([PULL]));
  expect(whens(unsure)).toEqual([]);
  // One Claude finished after the pull request was made may have opened it; one finished before can't have.
  for (const [at, offered] of [
    ["2026-12-22T09:01:00Z", []],
    ["2026-12-22T08:00:00Z", ["9106 opened"]],
  ] as const) {
    const finished = started([{ id: "s2", item, done: true, doneByClaude: Date.parse(at) }]).open();
    await finished.look(synced([PULL]));
    expect(whens(finished)).toEqual(offered);
  }
  const over = started([{ id: "s2", item, done: true }]).open();
  await over.look(synced([PULL]));
  expect(whens(over)).toEqual(["9106 opened"]);
  const { cwd, open } = started([{ id: "s2", item }]);
  execFileSync("git", ["-C", cwd, "checkout", "-q", "-b", "feature/202-refunds"]);
  const named = open();
  await named.look(synced([{ ...PULL, source: "feature/202-refunds" }]));
  expect(whens(named)).toEqual(["202 opened"]);
});

it("offers a pull request from the first session's branch when the shared folder is on the second's", async () => {
  const { mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { sessionBranch } = await import("../../../src/main/pulls/follows.js");
  const second = { organization: "acme", project: "shop", id: 202, title: "Refunds" };
  const { cwd, open } = started([{ id: "s2", item: second }]);
  // Make a commit so two local branches exist, then switch the folder to the second session's branch.
  execFileSync("git", ["-C", cwd, "config", "user.email", "t@example.com"]);
  execFileSync("git", ["-C", cwd, "config", "user.name", "Test"]);
  execFileSync("git", ["-C", cwd, "checkout", "-q", "-B", "fix/rounding"]);
  execFileSync("git", ["-C", cwd, "commit", "-q", "--allow-empty", "-m", "first"]);
  execFileSync("git", ["-C", cwd, "checkout", "-q", "-b", "feat/refunds"]);

  const projects = mkdtempSync(join(tmpdir(), "follows-projects-"));
  try {
    const slug = join(projects, "proj");
    mkdirSync(slug);
    const id1 = "11111111-1111-4111-8111-111111111111";
    const id2 = "22222222-2222-4222-8222-222222222222";
    writeFileSync(
      join(slug, `${id1}.jsonl`),
      `${JSON.stringify({ type: "user", gitBranch: "main" })}\n${JSON.stringify({ type: "assistant", gitBranch: "fix/rounding" })}\n`,
    );
    writeFileSync(join(slug, `${id2}.jsonl`), `${JSON.stringify({ type: "assistant", gitBranch: "feat/refunds" })}\n`);
    const claudeOf = (id: string) => (id === "s1" ? id1 : id2);

    const { set, follow, log } = started();
    // The folder they share is on the second one's branch now.
    const branch = { name: "feat/refunds", pushed: false };
    const s1 = { id: "s1", cwd, branch, item: { ...ITEM, project: "shop", title: "Retry" } } as unknown as SessionInfo;
    const s2 = { id: "s2", cwd, item: second } as unknown as SessionInfo;
    const follows = new Follows({
      file: join(cwd, "pull-follows-shared.json"),
      sessions: () => [s1, s2],
      branchOf: (s) => sessionBranch(s, claudeOf(s.id), projects),
      asks: () => set.asks,
      follow,
      endOf: async () => set.end,
      onChange: () => {},
      log,
    });
    await follows.look(synced([{ ...PULL, source: "fix/rounding" }]));
    expect(whens(follows)).toEqual(["9106 opened"]);

    // A numbered branch that isn't currently checked out also matches even without a transcript branch.
    execFileSync("git", ["-C", cwd, "branch", "feature/202-refunds"]);
    const numbered = open();
    await numbered.look(synced([{ ...PULL, id: 49, source: "feature/202-refunds" }]));
    expect(whens(numbered)).toEqual(["202 opened"]);
  } finally {
    rmSync(projects, { recursive: true, force: true });
  }
});
