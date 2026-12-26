import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AzureDevOps, signInFile } from "@moonvane/azure-devops";
import type { Inbox, InboxPull, PostOutcome } from "@moonvane/azure-devops/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBannerQueue } from "../../../src/main/app/error-banner.js";
import { openLog } from "../../../src/main/app/log.js";
import {
  parseAnswerArg,
  parseBlob,
  parseErrorId,
  parsePushReadArg,
  parseReReviewArg,
  parseUndoCardId,
  rangeIn,
  serveClaudeAccount,
  serveDevOps,
  serveErrors,
  serveFeedback,
  serveNeedsYou,
  servePulls,
  serveSettings,
  serveSprint,
  serveUsage,
  syncedPulls,
  yourPulls,
} from "../../../src/main/pulls/main-pulls.js";

type Role = "page" | "panel" | "settings" | "other";
type FakeEvent = {
  role: Role;
  senderFrame: { url: string } | null;
};

const dirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

function makeEvent(role: Role, url: string | null = "app://kladler/"): FakeEvent {
  return { role, senderFrame: url === null ? null : { url } };
}

const VALID_PULL_KEY = { organization: "contoso", repositoryId: "repo-1", id: 42 };
const VALID_ANSWER = { type: "answer" as const, id: "card-1", answer: { decision: "allow" as const } };

function samplePull(overrides: Partial<InboxPull> = {}): InboxPull {
  return {
    organization: "contoso",
    project: "proj",
    projectId: "proj-1",
    repository: "web",
    repositoryId: "repo-1",
    id: 42,
    title: "Add feature",
    author: { id: "u-1", name: "Ada" },
    created: "2026-12-01T00:00:00Z",
    draft: false,
    source: "feat/x",
    target: "main",
    head: "abc123",
    conflicts: false,
    reviewers: [],
    checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
    stats: { files: 1, added: 5, removed: 2 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    url: "https://dev.azure.com/contoso/proj/_git/web/pullrequest/42",
    me: "u-me",
    askedAs: "u-me",
    group: "waiting",
    firstRead: { state: "queued" },
    toWorkThrough: null,
    ...overrides,
  };
}

describe("main-pulls pure edge parsers and inbox filters", () => {
  it("parses ranges, blob ids, re-review args, push-read args, error ids, answers, and undo ids", () => {
    expect(rangeIn({ range: { from: 0, to: 2 } })).toEqual({ from: 0, to: 2 });
    expect(rangeIn({ range: null })).toBeNull();
    expect(rangeIn({})).toBeNull();
    expect(rangeIn("not-an-object")).toBeNull();
    expect(() => rangeIn({ range: { from: 2, to: 1 } })).toThrow(/range of pushes/);

    expect(parseBlob("deadbeef")).toBe("deadbeef");
    expect(() => parseBlob(42)).toThrow(/blob id is text/);

    expect(parseReReviewArg({ ...VALID_PULL_KEY, text: "Ready for another look" })).toEqual({
      key: VALID_PULL_KEY,
      text: "Ready for another look",
    });
    expect(() => parseReReviewArg({ ...VALID_PULL_KEY, text: "   " })).toThrow(/needs some text/);
    expect(() => parseReReviewArg({ ...VALID_PULL_KEY, text: 123 })).toThrow(/needs some text/);
    expect(() => parseReReviewArg({ organization: "contoso", repositoryId: "r", id: "bad", text: "hi" })).toThrow();

    expect(parsePushReadArg({ ...VALID_PULL_KEY, range: { from: 1, to: 2 } })).toEqual({
      key: VALID_PULL_KEY,
      range: { from: 1, to: 2 },
    });
    expect(() => parsePushReadArg({ ...VALID_PULL_KEY })).toThrow(/reads a push against another one/);
    expect(() => parsePushReadArg({ ...VALID_PULL_KEY, range: null })).toThrow(/reads a push against another one/);

    expect(parseErrorId("err-1")).toBe("err-1");
    expect(() => parseErrorId(99)).toThrow(/error id must be a string/);

    expect(parseAnswerArg("s1", VALID_ANSWER)).toEqual({ sessionId: "s1", answer: VALID_ANSWER });
    expect(() => parseAnswerArg(42, VALID_ANSWER)).toThrow(/answer it can't read/);
    expect(() => parseAnswerArg("s1", { type: "wrong" })).toThrow(/answer it can't read/);

    expect(parseUndoCardId("card-1")).toBe("card-1");
    expect(() => parseUndoCardId(null)).toThrow(/undo it can't read/);
  });

  it("filters yourPulls and syncedPulls by inbox state", () => {
    const signedOut: Inbox = { state: "signed-out" };
    expect(yourPulls(signedOut)).toBeNull();
    expect(syncedPulls(signedOut)).toEqual([]);

    const mine = samplePull({ id: 1, group: "yours" });
    const theirs = samplePull({ id: 2, group: "waiting" });
    const synced: Inbox = {
      state: "synced",
      at: "2026-12-18T00:00:00Z",
      pulls: [mine, theirs],
      failures: [],
      error: null,
    };
    expect(yourPulls(synced)).toEqual([mine]);
    // The last run's list may be old, so it says nothing of yours yet.
    expect(yourPulls({ ...synced, kept: true })).toBeNull();
    expect(syncedPulls(synced)).toEqual([mine, theirs]);
  });
});

describe("servePulls IPC handlers", () => {
  function setupPulls(real?: AzureDevOps) {
    const pageHandlers = new Map<string, (...args: unknown[]) => unknown>();
    const root = tempDir("kladler-main-pulls-");
    const checkoutDir = join(root, "fix-checkout");
    mkdirSync(checkoutDir, { recursive: true });

    const devOps = {
      state: vi.fn<() => Inbox>(() => ({ state: "signed-out" })),
      diff: vi.fn(async () => []),
      lines: vi.fn(async () => ["line 1"]),
      image: vi.fn(async () => "iVBO"),
      threads: vi.fn(async () => []),
      avatar: vi.fn(async () => "data:image/png;base64,AA=="),
      postedReviews: vi.fn(async () => []),
      postedPutAway: vi.fn(async () => undefined),
      fixState: vi.fn(async () => ({ branch: "feat/x", ahead: 0, behind: 0, dirty: false })),
      push: vi.fn(async () => ({ pushed: true })),
      reReview: vi.fn(async () => {}),
      merge: vi.fn(async () => "merged"),
      comments: vi.fn(() => []),
      seen: vi.fn(async () => {}),
      readYours: vi.fn(async () => {}),
      readAgain: vi.fn(async () => {}),
      readPullsNow: vi.fn(),
      suggest: vi.fn(async () => []),
      target: vi.fn(async () => "refs/kladler/targets/7"),
      bringIn: vi.fn(async () => ({ merged: true })),
      reply: vi.fn(async () => {}),
      own: vi.fn<() => { cwd: string } | null>(() => ({ cwd: checkoutDir })),
      review: vi.fn<() => { cwd: string } | null>(() => ({ cwd: checkoutDir })),
      iterations: vi.fn(async () => []),
      readPush: vi.fn(async () => ({ summary: "ok", threads: [] })),
      post: vi.fn<() => Promise<PostOutcome>>(async () => ({ posted: 1, settled: 0, error: null, unsure: false })),
      viewedFiles: vi.fn(() => [{ path: "src/a.ts", blob: "a1" }]),
      markViewed: vi.fn(async () => {}),
      openDraft: vi.fn(async () => ({ pull: { organization: "contoso", repositoryId: "r1", id: 1 }, already: false })),
    };
    const repoFileLink = vi.fn(() => "antigravity://file/repo/src/a.ts:10");
    const repoCheckouts = vi.fn(() => ({ "contoso/repo-1": checkoutDir }));
    const openExternal = vi.fn(async () => {});
    const startReview = vi.fn(() => "7");
    const startOwn = vi.fn(() => "8");
    const reviewSent = vi.fn();
    const keepPageStorage = vi.fn();

    servePulls({
      handle(channel, fn) {
        pageHandlers.set(channel, fn);
      },
      devOps: real ?? (devOps as never),
      startReview,
      startOwn,
      reviewSent,
      keepPageStorage,
      repoFileLink,
      repoCheckouts,
      openExternal,
    });

    const invoke = (channel: string, ...args: unknown[]) => {
      const fn = pageHandlers.get(channel);
      if (!fn) throw new Error(`No page handler for ${channel}`);
      return fn(...args);
    };

    return {
      root,
      checkoutDir,
      devOps,
      startReview,
      startOwn,
      reviewSent,
      keepPageStorage,
      repoFileLink,
      repoCheckouts,
      openExternal,
      invoke,
    };
  }

  it("starts a review session for a pull request Claude may read, and none for one it may not", () => {
    const h = setupPulls();
    expect(h.invoke("pulls:review", VALID_PULL_KEY)).toBe("7");
    expect(h.devOps.review).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.startReview).toHaveBeenCalledWith({ cwd: h.checkoutDir });
    h.startReview.mockClear();
    h.devOps.review.mockReturnValue(null);
    expect(h.invoke("pulls:review", VALID_PULL_KEY)).toBeNull();
    expect(h.startReview).not.toHaveBeenCalled();
  });

  it("shows the session of your own pull request, and none where Claude may read no code", () => {
    const h = setupPulls();
    expect(h.invoke("pulls:own", VALID_PULL_KEY)).toBe("8");
    expect(h.devOps.own).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.startOwn).toHaveBeenCalledExactlyOnceWith({ cwd: h.checkoutDir });
    h.devOps.own.mockReturnValue(null);
    expect(h.invoke("pulls:own", VALID_PULL_KEY)).toBeNull();
    expect(h.startOwn).toHaveBeenCalledTimes(1);
  });

  it("tells the session its review was sent, once all of it went out", async () => {
    const h = setupPulls();
    const review = { ...VALID_PULL_KEY, comments: [], settles: [], vote: "approve" };
    const failed = { posted: 1, settled: 0, error: "No access", unsure: false };
    h.devOps.post.mockResolvedValueOnce(failed);
    expect(await h.invoke("pulls:post", review)).toEqual(failed);
    const newer = { head: "b", by: "Anna", commits: [], range: { from: 1, to: 2 }, landings: [] };
    h.devOps.post.mockResolvedValueOnce({ posted: 0, settled: 0, error: null, unsure: false, newer });
    await h.invoke("pulls:post", review);
    expect(h.reviewSent).not.toHaveBeenCalled();
    await h.invoke("pulls:post", review);
    expect(h.reviewSent).toHaveBeenCalledExactlyOnceWith(VALID_PULL_KEY);
  });

  it("has the drafts on disk before it forgets what was posted", async () => {
    const h = setupPulls();
    expect(await h.invoke("pulls:posted")).toEqual([]);
    await h.invoke("pulls:posted-put-away");
    expect(h.keepPageStorage).toHaveBeenCalledBefore(h.devOps.postedPutAway);
  });

  it("validates payloads at the edge", async () => {
    const h = setupPulls();

    expect(h.invoke("pulls:get")).toEqual({ state: "signed-out" });
    h.invoke("pulls:sync");
    expect(h.devOps.readPullsNow).toHaveBeenCalledOnce();

    await h.invoke("pulls:diff", { ...VALID_PULL_KEY, range: { from: 0, to: 1 } });
    expect(h.devOps.diff).toHaveBeenCalledWith(VALID_PULL_KEY, { from: 0, to: 1 });
    expect(() => h.invoke("pulls:diff", { ...VALID_PULL_KEY, range: { from: 3, to: 1 } })).toThrow(/range of pushes/);

    expect(await h.invoke("pulls:lines", "abc")).toEqual(["line 1"]);
    expect(() => h.invoke("pulls:lines", 123)).toThrow(/blob id is text/);
    expect(await h.invoke("pulls:image", "abc")).toBe("iVBO");
    expect(h.devOps.image).toHaveBeenCalledExactlyOnceWith("abc");
    expect(() => h.invoke("pulls:image", 123)).toThrow(/blob id is text/);

    await h.invoke("pulls:re-review", { ...VALID_PULL_KEY, text: "Updated" });
    expect(h.devOps.reReview).toHaveBeenCalledWith(VALID_PULL_KEY, "Updated");
    expect(() => h.invoke("pulls:re-review", { ...VALID_PULL_KEY, text: " " })).toThrow(/needs some text/);

    const merge = { head: "a".repeat(40), squash: true, deleteBranch: true, closeTasks: false };
    expect(await h.invoke("pulls:merge", { ...VALID_PULL_KEY, ...merge })).toBe("merged");
    expect(h.devOps.merge).toHaveBeenCalledExactlyOnceWith(VALID_PULL_KEY, merge);
    expect(() => h.invoke("pulls:merge", { ...VALID_PULL_KEY, ...merge, head: "main" })).toThrow(/A merge needs/);

    await h.invoke("pulls:push-read", { ...VALID_PULL_KEY, range: { from: 1, to: 2 } });
    expect(h.devOps.readPush).toHaveBeenCalledWith(VALID_PULL_KEY, { from: 1, to: 2 });
    expect(() => h.invoke("pulls:push-read", VALID_PULL_KEY)).toThrow(/reads a push against another one/);

    await h.invoke("pulls:reply", { ...VALID_PULL_KEY, thread: 7, text: "Fixed", resolve: true });
    expect(h.devOps.reply).toHaveBeenCalledWith(VALID_PULL_KEY, { thread: 7, text: "Fixed", resolve: true });
    expect(() => h.invoke("pulls:reply", { ...VALID_PULL_KEY, thread: 0, text: "Fixed", resolve: true })).toThrow();

    await h.invoke("pulls:post", { ...VALID_PULL_KEY, comments: [], settles: [], vote: "approve" });
    expect(h.devOps.post).toHaveBeenCalledWith(VALID_PULL_KEY, { comments: [], settles: [], vote: "approve" });
    await expect(
      h.invoke("pulls:post", { ...VALID_PULL_KEY, comments: [], settles: [], vote: "bogus" }),
    ).rejects.toThrow();

    // An avatar is only ever a name in Azure DevOps, never an address or a path.
    expect(await h.invoke("pulls:avatar", "contoso/aad.QW5h")).toBe("data:image/png;base64,AA==");
    expect(h.devOps.avatar).toHaveBeenCalledWith({ organization: "contoso", descriptor: "aad.QW5h" });
    for (const bad of [42, "contoso", "contoso/..", "contoso/../x", "https://elsewhere.example/a.png"])
      expect(() => h.invoke("pulls:avatar", bad)).toThrow(/named by its organization and descriptor/);

    // Remaining pull-key operations forward cleanly.
    await h.invoke("pulls:threads", VALID_PULL_KEY);
    await h.invoke("pulls:fix-state", VALID_PULL_KEY);
    const head = "a".repeat(40);
    await h.invoke("pulls:push", { ...VALID_PULL_KEY, head });
    // It goes to git as an argument, so it is only ever a commit's id.
    for (const bad of [undefined, "main", "--force"])
      expect(() => h.invoke("pulls:push", { ...VALID_PULL_KEY, head: bad })).toThrow("the last commit you saw");
    await h.invoke("pulls:seen", VALID_PULL_KEY);
    await h.invoke("pulls:read", VALID_PULL_KEY);
    await h.invoke("pulls:read-again", VALID_PULL_KEY);
    await h.invoke("pulls:suggest", VALID_PULL_KEY);
    await h.invoke("pulls:bring-in", VALID_PULL_KEY);
    expect(await h.invoke("pulls:target", VALID_PULL_KEY)).toBe("refs/kladler/targets/7");
    await h.invoke("pulls:iterations", VALID_PULL_KEY);
    expect(h.devOps.threads).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.fixState).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.push.mock.calls).toEqual([[VALID_PULL_KEY, head]]);
    expect(h.devOps.seen).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.readYours).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.readAgain).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.suggest).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.bringIn).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.target).toHaveBeenCalledWith(VALID_PULL_KEY);
    expect(h.devOps.iterations).toHaveBeenCalledWith(VALID_PULL_KEY);

    expect(h.invoke("pulls:viewed", VALID_PULL_KEY)).toEqual([{ path: "src/a.ts", blob: "a1" }]);
    await h.invoke("pulls:mark-viewed", { ...VALID_PULL_KEY, files: [{ path: "src/a.ts", blob: "a1" }], on: false });
    expect(h.devOps.markViewed).toHaveBeenCalledWith(VALID_PULL_KEY, [{ path: "src/a.ts", blob: "a1" }], false);
    expect(() => h.invoke("pulls:mark-viewed", VALID_PULL_KEY)).toThrow("needs the files");

    await h.invoke("pulls:open-file", "contoso/repo-1", "src/a.ts", 10);
    expect(h.repoFileLink).toHaveBeenCalledWith("contoso/repo-1", "src/a.ts", 10);
    expect(h.openExternal).toHaveBeenCalledWith("antigravity://file/repo/src/a.ts:10");
    expect(h.invoke("pulls:repo-checkouts")).toEqual({ "contoso/repo-1": h.checkoutDir });
  });

  it("answers pulls:definitions from a real clone of the pull request, and only for a name", async () => {
    const profile = tempDir("kladler-definitions-");
    const clone = join(profile, "pull-clones", "contoso", "repo-1");
    mkdirSync(clone, { recursive: true });
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", clone, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { encoding: "utf8" });
    git("init", "--quiet");
    writeFileSync(join(clone, "retry.ts"), "// How often\nexport function retry(n: number) {}\n");
    writeFileSync(join(clone, "use.ts"), 'import { retry } from "./retry.js";\nretry(2);\n');
    git("add", ".");
    git("commit", "--quiet", "-m", "first");
    const head = git("rev-parse", "HEAD").trim();
    // Later work in the folder isn't the pull request's: the search reads the commit.
    writeFileSync(join(clone, "retry.ts"), "");

    const sync = Object.assign(new EventEmitter(), { postMessage: vi.fn(), kill: () => true });
    const devOps = new AzureDevOps({
      profile,
      signIns: signInFile(join(profile, "devops.json"), {
        isAsyncEncryptionAvailable: async () => true,
        encryptStringAsync: async (s) => Buffer.from(s),
        decryptStringAsync: async (b) => ({ shouldReEncrypt: false, result: b.toString() }),
      }),
      forkSync: () => sync as never,
      forkHost: () => {
        throw new Error("Claude reads nothing here");
      },
      readSettings: () => ({ readCode: false, readDiscussions: false, neverRead: {}, team: null }),
      reviewFolders: () => [],
      fetch: async (url) =>
        String(url).includes("/profiles/me")
          ? Response.json({ id: "u-me", displayName: "Sam", emailAddress: "sam@shop.example", publicAlias: "sam" })
          : Response.json({ value: [{ accountName: "contoso" }] }),
      log: { info: () => undefined, warn: () => undefined, error: (_context, err) => String(err) },
    });
    const h = setupPulls(devOps);
    const ask = { ...VALID_PULL_KEY, name: "retry", path: "use.ts" };
    await expect(h.invoke("pulls:definitions", ask)).rejects.toThrow("isn't in the inbox any more");

    // The answers go to the page, where Claude's text shows: they name the account and never hold the token.
    const secret = "good-token";
    const answers = [await devOps.signIn({ kind: "token", token: secret }), await devOps.account()];
    expect(answers.map((a) => a.state)).toEqual(["signed-in", "signed-in"]);
    expect(JSON.stringify(answers)).not.toContain(secret);
    sync.emit("message", { type: "ready" });
    await vi.waitFor(() => expect(sync.postMessage).toHaveBeenCalled());
    sync.emit("message", {
      type: "synced",
      pulls: [samplePull({ head })],
      answered: true,
      failures: [],
      trace: [],
      wait: 0,
    });
    await vi.waitFor(() => expect(devOps.state().state).toBe("synced"));
    expect(await h.invoke("pulls:definitions", ask)).toEqual({
      state: "found",
      files: [{ path: "retry.ts", at: [2], lines: ["// How often", "export function retry(n: number) {}"] }],
      more: false,
    });
    expect(() => h.invoke("pulls:definitions", { ...ask, name: "--all" })).toThrow(/Only a name in the code/);

    // The peek moved on to another name: the search before it stops.
    const stale = h.invoke("pulls:definitions", ask);
    const next = h.invoke("pulls:definitions", { ...ask, name: "nowhere" });
    await expect(stale).rejects.toThrow("Another search took this one's place");
    expect(await next).toEqual({ state: "found", files: [], more: false });
    devOps.stop();
  });
});

describe("serveDevOps IPC handlers", () => {
  it("allows only MoonVane's page and validates devops:sign-in payloads", async () => {
    const handlers = new Map<string, (e: FakeEvent, ...args: unknown[]) => unknown>();
    const devOps = {
      account: vi.fn(async () => ({ state: "signed-out" as const })),
      signIn: vi.fn(async () => ({ state: "signed-in" as const })),
      signOut: vi.fn(async () => {}),
      teams: vi.fn(async () => []),
    };
    serveDevOps<FakeEvent>({
      ipcMain: { handle: (ch, fn) => void handlers.set(ch, fn) },
      fromSettings: (e) => e.role === "page",
      devOps: devOps as never,
    });

    for (const ch of ["devops:account", "devops:sign-in", "devops:sign-out", "devops:teams"]) {
      const fn = handlers.get(ch);
      expect(fn).toBeDefined();
      for (const role of ["panel", "other"] as const) {
        expect(() => fn?.(makeEvent(role), { kind: "cli" })).toThrow(`${ch} is only for MoonVane's page`);
      }
    }

    await handlers.get("devops:account")?.(makeEvent("page"));
    expect(devOps.account).toHaveBeenCalledTimes(1);

    await handlers.get("devops:sign-in")?.(makeEvent("page"), {
      kind: "token",
      token: " pat-secret ",
      organization: "shop",
    });
    expect(devOps.signIn).toHaveBeenCalledWith({ kind: "token", token: "pat-secret", organization: "shop" });

    expect(() =>
      handlers.get("devops:sign-in")?.(makeEvent("page"), { kind: "token", token: "   ", organization: "shop" }),
    ).toThrow();

    await handlers.get("devops:sign-out")?.(makeEvent("page"));
    expect(devOps.signOut).toHaveBeenLastCalledWith(0);
    await handlers.get("devops:sign-out")?.(makeEvent("page"), 2);
    expect(devOps.signOut).toHaveBeenLastCalledWith(2);

    expect(await handlers.get("devops:teams")?.(makeEvent("page"))).toEqual([]);
  });
});

describe("serveSprint IPC handlers", () => {
  it("reads the followed team's sprint, and nothing until a team is followed", async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const team = { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" };
    const settings = { current: { team: null as typeof team | null }, set: vi.fn(async () => {}) };
    const devOps = {
      sprint: vi.fn(async () => ({ team, sprints: [], sprint: null })),
      sprintSizes: vi.fn(async () => ({ s50: { items: 3, done: 2 } })),
      knownSprint: vi.fn(() => null),
      teams: vi.fn(async () => ({ teams: [], failures: [] })),
    };
    serveSprint({
      handle: (ch, fn) => void handlers.set(ch, fn),
      devOps,
      settings: settings as never,
    });
    expect(await handlers.get("sprint:team")?.()).toBeNull();
    expect(await handlers.get("sprint:read")?.(null)).toEqual({ team: null, sprints: [], sprint: null });
    expect(devOps.sprint).not.toHaveBeenCalled();
    expect(await handlers.get("sprint:sizes")?.(["s50"])).toEqual({});
    expect(await handlers.get("sprint:known")?.()).toBeNull();
    expect(devOps.knownSprint).not.toHaveBeenCalled();
    await handlers.get("sprint:follow")?.(team);
    expect(settings.set).toHaveBeenCalledWith("team", team);
    settings.current.team = team;
    expect(await handlers.get("sprint:team")?.()).toEqual(team);
    await handlers.get("sprint:look")?.("shop/t1", { group: "type" });
    expect(settings.set).toHaveBeenLastCalledWith("sprintLook", { team: "shop/t1", look: { group: "type" } });
    const kept = { organization: "shop", id: 7, changed: "2026-10-01" };
    await handlers.get("work:keep")?.(kept);
    expect(settings.set).toHaveBeenLastCalledWith("keepItem", kept);
    expect(await handlers.get("sprint:read")?.("s50")).toEqual({ team, sprints: [], sprint: null });
    expect(devOps.sprint).toHaveBeenCalledWith(team, "s50");
    expect(await handlers.get("sprint:sizes")?.(["s50"])).toEqual({ s50: { items: 3, done: 2 } });
    expect(devOps.sprintSizes).toHaveBeenCalledExactlyOnceWith(team, ["s50"]);
    expect(() => handlers.get("sprint:sizes")?.([7])).toThrow("needs the sprints' ids");
    await handlers.get("sprint:known")?.();
    expect(devOps.knownSprint).toHaveBeenCalledWith(team);
    await expect(handlers.get("sprint:read")?.(7)).rejects.toThrow("needs a sprint's id");
    expect(await handlers.get("sprint:teams")?.()).toEqual({ teams: [], failures: [] });
  });
});

describe("serveClaudeAccount IPC handlers", () => {
  it("allows only MoonVane's page and validates claude:set-token payloads", async () => {
    const handlers = new Map<string, (e: FakeEvent, ...args: unknown[]) => unknown>();
    const claudeAccount = {
      account: vi.fn(async () => ({ state: "signed-out" as const })),
      setToken: vi.fn(async () => ({
        state: "signed-in" as const,
        via: "keychain" as const,
        account: { email: "sam@example.com", organization: null, subscriptionType: "max" },
      })),
      clearToken: vi.fn(async () => ({ state: "signed-out" as const })),
    };
    serveClaudeAccount<FakeEvent>({
      ipcMain: { handle: (ch, fn) => void handlers.set(ch, fn) },
      fromSettings: (e) => e.role === "page",
      claudeAccount,
    });

    const token = `sk-ant-oat01-${"z".repeat(40)}`;
    for (const ch of ["claude:account", "claude:set-token", "claude:clear-token"]) {
      const fn = handlers.get(ch);
      expect(fn).toBeDefined();
      for (const role of ["panel", "other"] as const) {
        expect(() => fn?.(makeEvent(role), token)).toThrow(`${ch} is only for MoonVane's page`);
      }
    }

    await handlers.get("claude:account")?.(makeEvent("page"));
    expect(claudeAccount.account).toHaveBeenCalledTimes(1);

    await handlers.get("claude:set-token")?.(makeEvent("page"), `  ${token}  `);
    expect(claudeAccount.setToken).toHaveBeenCalledWith(token);

    expect(() => handlers.get("claude:set-token")?.(makeEvent("page"), "short")).toThrow(/claude setup-token/);

    await handlers.get("claude:clear-token")?.(makeEvent("page"));
    expect(claudeAccount.clearToken).toHaveBeenCalledTimes(1);
  });
});

describe("serveUsage and serveErrors IPC handlers", () => {
  it("serves usage settings and daily spend with injected clock", async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const spend = { days: vi.fn(async () => [{ day: "2026-12-18", usd: 1.5 }]) };
    serveUsage({
      handle: (ch, fn) => void handlers.set(ch, fn),
      settings: {
        usageWarning: () => 80,
        handoffAt: () => 70,
        workingSpinner: () => "twinkle",
        codeLook: () => ({ diffLayout: "split", codeSize: 14, wrapLines: false, tabWidth: 4 }),
        vimKeys: () => ({ enabled: true, overrides: {} }) as never,
      },
      spend,
      now: () => 1_700_000_000_000,
    });

    expect(handlers.get("usage:warning")?.()).toBe(80);
    expect(handlers.get("handoff:at")?.()).toBe(70);
    expect(handlers.get("look:spinner")?.()).toBe("twinkle");
    expect(handlers.get("look:code")?.()).toEqual({ diffLayout: "split", codeSize: 14, wrapLines: false, tabWidth: 4 });
    expect(handlers.get("keys:vim")?.()).toEqual({ enabled: true, overrides: {} });
    expect(await handlers.get("usage:days")?.()).toEqual([{ day: "2026-12-18", usd: 1.5 }]);
    expect(spend.days).toHaveBeenCalledWith(1_700_000_000_000);
  });

  it("lists and dismisses real ErrorBannerQueue entries and validates id", () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const queue = new ErrorBannerQueue(() => {});
    const first = queue.push("Disk full", "id abc123");
    serveErrors({
      handle: (ch, fn) => void handlers.set(ch, fn),
      errorBanners: queue,
      ipcMain: { handle: vi.fn() },
      fromOurs: () => true,
      log: { error: vi.fn() },
    });

    expect(handlers.get("errors:get")?.()).toEqual([first]);
    expect(() => handlers.get("errors:dismiss")?.(42)).toThrow(/error id must be a string/);
    handlers.get("errors:dismiss")?.(first.id);
    expect(handlers.get("errors:get")?.()).toEqual([]);
  });

  it("puts a view that couldn't be drawn in main's log, from MoonVane's own windows only", () => {
    const listeners = new Map<string, (e: FakeEvent, ...args: unknown[]) => unknown>();
    const log = openLog(tempDir("moonvane-log-"), "main", 1_000_000);
    serveErrors({
      handle: vi.fn(),
      errorBanners: new ErrorBannerQueue(() => undefined),
      ipcMain: { handle: (ch, fn) => void listeners.set(ch, fn) },
      fromOurs: (e: FakeEvent) => e.role !== "other",
      log,
    });
    const tell = (role: Role, ...args: unknown[]) =>
      listeners.get("view:failed")?.({ role, senderFrame: null }, ...args);

    for (const role of ["page", "panel", "settings"] as const) {
      const id = tell(role, "History", `Error: no end, seen by the ${role}`);
      expect(readFileSync(log.path, "utf8")).toContain(`[${id}] showing History: Error: no end, seen by the ${role}\n`);
    }
    const before = readFileSync(log.path, "utf8");
    expect(() => tell("other", "History", "Error")).toThrow(/only for MoonVane's windows/);
    expect(() => tell("page", "History", { stack: "Error" })).toThrow(/must be text/);
    expect(readFileSync(log.path, "utf8")).toBe(before);
    // One failure can't push the rest of the log out.
    tell("page", "History", "x".repeat(1_000_000));
    expect(readFileSync(log.path, "utf8").length).toBeLessThan(before.length + 25_000);
  });
});

describe("serveFeedback IPC handlers", () => {
  it("accepts feedback:ask only from the main page, logs refusals, and forwards feedback:send", async () => {
    const root = tempDir("kladler-main-feedback-");
    const log = openLog(root, "main", 100_000);
    const onHandlers = new Map<string, (e: FakeEvent, ...args: unknown[]) => void>();
    const pageHandlers = new Map<string, (...args: unknown[]) => unknown>();
    const openFeedback = vi.fn();
    const send = vi.fn(async () => ({ folder: "/tmp/fb", issue: null, error: null }));
    const file = vi.fn(async () => ({ number: 1, url: "https://github.com/snuffish-labs/moonvane/issues/1" }));
    const version = async () => "MoonVane 0.1.0";
    const diagnostics = async () => "diag";

    serveFeedback<FakeEvent>({
      ipcMain: { on: (ch, fn) => void onHandlers.set(ch, fn) },
      handle: (ch, fn) => void pageHandlers.set(ch, fn),
      fromPage: (e) => e.role === "page",
      openFeedback,
      feedbackDir: () => join(root, "feedback"),
      home: root,
      version,
      diagnostics,
      log,
      file,
      send: send as never,
    });

    onHandlers.get("feedback:ask")?.(makeEvent("other", "http://127.0.0.1:9000/"));
    onHandlers.get("feedback:ask")?.(makeEvent("other", null));
    expect(openFeedback).not.toHaveBeenCalled();

    onHandlers.get("feedback:ask")?.(makeEvent("page"));
    expect(openFeedback).toHaveBeenCalledTimes(1);

    const logText = readFileSync(log.path, "utf8");
    expect(logText).toContain("refused feedback:ask from http://127.0.0.1:9000/");
    expect(logText).toContain("refused feedback:ask from a frame that is gone");

    const payload = { summary: "Bug" };
    await pageHandlers.get("feedback:send")?.(payload);
    expect(send).toHaveBeenCalledWith(payload, {
      dir: join(root, "feedback"),
      home: root,
      version,
      diagnostics,
      file,
      log,
    });
  });
});

describe("serveNeedsYou IPC handlers", () => {
  function setupNeedsYou() {
    const root = tempDir("kladler-main-needs-you-");
    const log = openLog(root, "main", 100_000);
    const handlers = new Map<string, (e: FakeEvent, ...args: unknown[]) => unknown>();
    const entries = { list: [{ sessionId: "1", card: { id: "c1" } }, { card: { id: "push:2/3", kind: "push" } }] };
    const needsYou = {
      sending: [],
      earlier: [{ id: "p1" }],
      answer: vi.fn(() => true),
      hold: vi.fn(() => true),
      undo: vi.fn(() => true),
    };
    const hidePanel = vi.fn();
    const jumpTo = vi.fn();

    serveNeedsYou<FakeEvent>({
      ipcMain: { handle: (ch, fn) => void handlers.set(ch, fn) },
      fromPage: (e) => e.role === "page",
      fromPanel: (e) => e.role === "panel",
      entries: entries as never,
      needsYou: needsYou as never,
      queueOrder: () => "least-sure",
      hidePanel,
      jumpTo,
      log,
    });

    const invoke = (ch: string, e: FakeEvent, ...args: unknown[]) => {
      const fn = handlers.get(ch);
      if (!fn) throw new Error(`No handler for ${ch}`);
      return fn(e, ...args);
    };

    return { log, entries, needsYou, hidePanel, jumpTo, invoke };
  }

  it("enforces exact page vs panel authorization on every Needs you channel", () => {
    const h = setupNeedsYou();

    // needs-you:get — page and panel only
    expect(h.invoke("needs-you:get", makeEvent("page"))).toEqual({
      waiting: h.entries.list,
      sending: h.needsYou.sending,
      order: "least-sure",
    });
    expect(h.invoke("needs-you:get", makeEvent("panel"))).toEqual({
      waiting: h.entries.list,
      sending: h.needsYou.sending,
      order: "least-sure",
    });
    expect(() => h.invoke("needs-you:get", makeEvent("other"))).toThrow(/MoonVane refused the Needs you queue/);
    expect(() => h.invoke("needs-you:get", makeEvent("settings", null))).toThrow(
      /MoonVane refused the Needs you queue/,
    );

    // needs-you:answer — page and panel only
    expect(h.invoke("needs-you:answer", makeEvent("page"), "1", VALID_ANSWER)).toBe(true);
    expect(h.invoke("needs-you:answer", makeEvent("panel"), "1", VALID_ANSWER)).toBe(true);
    expect(() => h.invoke("needs-you:answer", makeEvent("other"), "1", VALID_ANSWER)).toThrow(
      /MoonVane refused an answer/,
    );
    expect(() => h.invoke("needs-you:answer", makeEvent("page"), 99, VALID_ANSWER)).toThrow(/answer it can't read/);

    // needs-you:hold — page only
    expect(h.invoke("needs-you:hold", makeEvent("page"), "1", VALID_ANSWER)).toBe(true);
    expect(() => h.invoke("needs-you:hold", makeEvent("panel"), "1", VALID_ANSWER)).toThrow(
      /MoonVane refused an answer/,
    );
    expect(() => h.invoke("needs-you:hold", makeEvent("page"), "1", null)).toThrow(/answer it can't read/);

    // needs-you:earlier-get — page only
    expect(h.invoke("needs-you:earlier-get", makeEvent("page"))).toEqual(h.needsYou.earlier);
    expect(() => h.invoke("needs-you:earlier-get", makeEvent("panel"))).toThrow(/refused Needs you's earlier asks/);

    // needs-you:open — panel only
    expect(() => h.invoke("needs-you:open", makeEvent("page"), "c1")).toThrow(/refused opening the window/);
    h.invoke("needs-you:open", makeEvent("panel"), "c1");
    expect(h.hidePanel).toHaveBeenCalledTimes(1);
    expect(h.jumpTo).toHaveBeenLastCalledWith("c1");
    h.invoke("needs-you:open", makeEvent("panel"), 42);
    expect(h.jumpTo).toHaveBeenLastCalledWith(null);

    // needs-you:undo — page only
    expect(h.invoke("needs-you:undo", makeEvent("page"), "c1")).toBe(true);
    expect(() => h.invoke("needs-you:undo", makeEvent("panel"), "c1")).toThrow(/refused an undo/);
    expect(() => h.invoke("needs-you:undo", makeEvent("page"), 123)).toThrow(/undo it can't read/);
  });
});

describe("serveSettings IPC handlers", () => {
  it("allows only MoonVane's page across all 11 channels and validates repo keys before picking", async () => {
    const handlers = new Map<string, (e: FakeEvent, ...args: unknown[]) => unknown>();
    const callOrder: string[] = [];
    let nextPick: string | null = "/work/web";

    const settingsStore = {
      projects: vi.fn(async () => []),
      setProject: vi.fn(async () => []),
      openKeyMap: vi.fn(async () => {}),
      defaultEffort: vi.fn(async () => ({ model: "Opus 5.6", level: null, levels: [] })),
      snapshot: vi.fn(async () => ({ settings: {} })),
      set: vi.fn(async () => {}),
      checkRepoKey: vi.fn((key: unknown) => {
        callOrder.push(`check:${String(key)}`);
        if (typeof key !== "string" || !key.includes("/")) throw new Error("bad repo key");
        return key;
      }),
      setRepoCheckout: vi.fn(async (key: unknown, folder: unknown) => {
        callOrder.push(`set:${String(key)}:${String(folder)}`);
      }),
    };
    const revealLogs = vi.fn();
    const showAbout = vi.fn();
    const writeDiagnostics = vi.fn(async () => {});
    const pickRepoCheckout = vi.fn(async () => {
      callOrder.push("pick");
      return nextPick;
    });

    const pull = samplePull({ organization: "contoso", project: "proj", repository: "web", repositoryId: "repo-1" });
    serveSettings<FakeEvent>({
      ipcMain: { handle: (ch, fn) => void handlers.set(ch, fn) },
      fromSettings: (e) => e.role === "page",
      settingsStore: settingsStore as never,
      repositories: () => [pull],
      revealLogs,
      showAbout,
      writeDiagnostics,
      pickRepoCheckout,
    });

    const allChannels = [
      "settings:reveal-logs",
      "settings:about",
      "settings:copy-diagnostics",
      "settings:projects",
      "settings:set-project",
      "settings:open-keys",
      "settings:get",
      "settings:effort",
      "settings:repos",
      "settings:set",
      "settings:pick-repo-checkout",
    ];
    for (const ch of allChannels) {
      const fn = handlers.get(ch);
      expect(fn).toBeDefined();
      for (const role of ["panel", "other"] as const) {
        if (ch === "settings:pick-repo-checkout") {
          await expect(fn?.(makeEvent(role), "contoso/repo-1")).rejects.toThrow(`${ch} is only for MoonVane's page`);
        } else {
          expect(() => fn?.(makeEvent(role), "k", "v")).toThrow(`${ch} is only for MoonVane's page`);
        }
      }
    }

    handlers.get("settings:reveal-logs")?.(makeEvent("page"));
    expect(revealLogs).toHaveBeenCalledTimes(1);

    handlers.get("settings:about")?.(makeEvent("page"));
    expect(showAbout).toHaveBeenCalledTimes(1);

    await handlers.get("settings:copy-diagnostics")?.(makeEvent("page"));
    expect(writeDiagnostics).toHaveBeenCalledTimes(1);

    await handlers.get("settings:projects")?.(makeEvent("page"));
    expect(settingsStore.projects).toHaveBeenCalledTimes(1);

    await handlers.get("settings:set-project")?.(makeEvent("page"), { cwd: "/a" });
    expect(settingsStore.setProject).toHaveBeenCalledWith({ cwd: "/a" });

    await handlers.get("settings:open-keys")?.(makeEvent("page"));
    expect(settingsStore.openKeyMap).toHaveBeenCalledTimes(1);

    await handlers.get("settings:get")?.(makeEvent("page"));
    expect(settingsStore.snapshot).toHaveBeenCalledTimes(1);

    await handlers.get("settings:effort")?.(makeEvent("page"));
    expect(settingsStore.defaultEffort).toHaveBeenCalledTimes(1);

    expect(handlers.get("settings:repos")?.(makeEvent("page"))).toEqual([
      { key: "contoso/repo-1", name: "contoso / proj / web" },
    ]);

    await handlers.get("settings:set")?.(makeEvent("page"), "theme", "dark");
    expect(settingsStore.set).toHaveBeenCalledWith("theme", "dark");

    // Invalid repo key rejects BEFORE opening the folder picker.
    await expect(handlers.get("settings:pick-repo-checkout")?.(makeEvent("page"), "invalid")).rejects.toThrow(
      /bad repo key/,
    );
    expect(pickRepoCheckout).not.toHaveBeenCalled();

    // Valid repo key checks, picks, and persists.
    callOrder.length = 0;
    expect(await handlers.get("settings:pick-repo-checkout")?.(makeEvent("page"), "contoso/repo-1")).toBe("/work/web");
    expect(callOrder).toEqual(["check:contoso/repo-1", "pick", "set:contoso/repo-1:/work/web"]);

    // Cancelling the dialog skips persistence.
    nextPick = null;
    callOrder.length = 0;
    expect(await handlers.get("settings:pick-repo-checkout")?.(makeEvent("page"), "contoso/repo-1")).toBeNull();
    expect(callOrder).toEqual(["check:contoso/repo-1", "pick"]);
  });
});
