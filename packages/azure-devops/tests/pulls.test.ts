import { describe, expect, it } from "vitest";
import { pullAbout } from "../src/about.js";
import { checksOf, pullOf, requestOf, syncPulls } from "../src/pulls.js";
import { linesOf, pullStats } from "../src/stats.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const SHA = "c0ffee".padEnd(40, "0");

const pr = (id: number, created: string, extra: Record<string, unknown> = {}) => ({
  pullRequestId: id,
  title: `PR ${id}`,
  createdBy: { id: "u-ana", displayName: "Ana" },
  creationDate: created,
  sourceRefName: "refs/heads/feature/pay",
  targetRefName: "refs/heads/main",
  lastMergeSourceCommit: { commitId: SHA },
  repository: { id: "r1", name: "web shop", project: { id: "p1", name: "Payments" } },
  reviewers: [{ id: "me", displayName: "Sam", vote: -5, isRequired: true }],
  ...extra,
});

type Groups = "ok" | "refused" | "unknown";

/**
 * You in shop's directory, directly a member of team "t-web" and group "g-all"; or a token that can't read
 * identities, or an identity the directory doesn't know. Only direct membership is answered.
 */
function identities(url: string, groups: Groups) {
  if (groups === "refused") return new Response("", { status: 401 });
  if (url.includes("identityIds=me&queryMembership=Direct&"))
    return json({ value: groups === "unknown" ? [] : [{ id: "me", memberOf: ["d-web", "d-all"] }] });
  return json({ value: url.includes("descriptors=d-web,d-all") ? [{ id: "t-web" }, { id: "g-all" }] : [] });
}

/** PR 1's policies can't be read; the others pass one blocking policy. */
function evaluations(url: string) {
  if (url.includes("%2F1&")) return new Response("", { status: 500, statusText: "Server Error" });
  return json({ value: [{ status: "approved", configuration: { isBlocking: true, type: { id: "x" } } }] });
}

/**
 * Azure DevOps as two organizations: shop knows you as "me", in team "t-web", and has one project with PRs; infra
 * refuses the sign-in. `groups` answers the identities API, or fails as a token without Identity (Read) does.
 */
function devOps(asked: string[] = [], groups: Groups = "ok", open = shopPulls) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer t");
    if (url.startsWith("https://dev.azure.com/infra/")) return new Response("<html>", { status: 203 });
    if (url.endsWith("/_apis/connectionData"))
      return json({ authenticatedUser: { id: "me", providerDisplayName: "Sam" } });
    if (url.includes("vssps.dev.azure.com/shop/_apis/identities")) return identities(url, groups);
    if (url.includes("/_apis/projects")) return json({ value: [{ id: "p1", name: "Payments" }] });
    if (url.includes("/policy/evaluations")) return evaluations(url);
    if (url.includes("/_apis/git/pullrequests?")) {
      const skip = Number(new URL(url).searchParams.get("$skip"));
      return json({ value: open.slice(skip, skip + 500) });
    }
    return json({ value: [] });
  }) as typeof fetch;
}

const team = (id: string) => [{ id, displayName: "Web team", vote: 0, isRequired: true }];
/** Shop's open PRs: you review 1, you wrote 2, your team reviews 3, and 4 is someone else's. */
const shopPulls = [
  pr(1, "2026-12-14T10:00:00Z"),
  pr(2, "2026-12-16T09:00:00Z", { createdBy: { id: "me", displayName: "Sam" }, reviewers: [] }),
  pr(3, "2026-12-15T09:00:00Z", { reviewers: team("t-web") }),
  pr(4, "2026-12-15T08:00:00Z", { reviewers: team("t-ops") }),
];

const sync = (get: typeof fetch, organizations = ["shop", "infra"]) =>
  syncPulls({ type: "sync", auth: "Bearer t", organizations }, get);

describe("a sync", () => {
  it("lists the open PRs you wrote or that ask you or your team, each once, newest first, with your id there", async () => {
    const asked: string[] = [];
    const reply = await sync(devOps(asked));
    if (reply.type !== "synced") throw new Error("no sync");
    expect(reply.pulls.map((p) => [p.id, p.me, p.askedAs])).toEqual([
      [2, "me", null],
      [3, "me", "t-web"],
      [1, "me", "me"],
    ]);
    expect(reply.failures).toEqual([
      { organization: "infra", error: "Azure DevOps refused the sign-in", partial: false },
    ]);
    expect(reply.trace).toEqual([
      "shop: signed in as me, in 2 teams and groups",
      "shop: 1 projects, 4 open pull requests, 3 yours or asking you",
    ]);
    expect(reply.pulls.find((p) => p.id === 1)?.checks).toEqual({
      error: "Azure DevOps answered 500 Server Error for /shop/p1/_apis/policy/evaluations",
    });
    expect(asked).toContain(
      "https://dev.azure.com/shop/p1/_apis/git/pullrequests?searchCriteria.status=active&$top=500&$skip=0&api-version=7.1",
    );
  });

  it("says whether any organization answered, so a sync that read nothing isn't taken for an empty list", async () => {
    const answered = async (...organizations: string[]) => {
      const reply = await sync(devOps(), organizations);
      return reply.type === "synced" && reply.answered;
    };
    expect([await answered("shop", "infra"), await answered("infra"), await answered()]).toEqual([true, false, true]);
  });

  it("says how many pull requests it found, then how many of them are read", async () => {
    const told: string[] = [];
    const ask = { type: "sync", auth: "Bearer t", organizations: ["shop", "club"] } as const;
    await syncPulls({ ...ask, organizations: [...ask.organizations] }, devOps(), new Map(), (s) =>
      told.push(`${s.read} of ${s.found}${s.all ? "" : " so far"}`),
    );
    expect(told).toEqual([
      "0 of 3 so far",
      "1 of 3 so far",
      "2 of 3 so far",
      "3 of 3 so far",
      "3 of 5",
      "4 of 5",
      "5 of 5",
    ]);
  });

  it("reads each pull request's threads once per sync, a few at a time, and says of one that can't be read why", async () => {
    const base = devOps();
    let now = 0;
    let most = 0;
    const asked: string[] = [];
    const get = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (!url.includes("/threads?")) return base(input, init);
      asked.push(url);
      now += 1;
      most = Math.max(most, now);
      await new Promise((done) => setTimeout(done, 1));
      now -= 1;
      if (url.includes("/pullRequests/3/")) return new Response("", { status: 503, statusText: "Busy" });
      return json({
        value: [{ id: 1, status: "active", comments: [{ commentType: "text", author: { id: "u-ana" } }] }],
      });
    }) as typeof fetch;
    const reply = await sync(get);
    if (reply.type !== "synced") throw new Error("no sync");
    expect(reply.pulls.map((p) => [p.id, p.comments])).toEqual([
      [2, { open: 1, yours: { answered: 0, all: 0 } }],
      [3, { error: "Azure DevOps answered 503 Busy for /shop/p1/_apis/git/repositories/r1/pullRequests/3/threads" }],
      [1, { open: 1, yours: { answered: 0, all: 0 } }],
    ]);
    expect(asked).toHaveLength(3);
    const many = Array.from({ length: 20 }, (_, i) => pr(i + 10, "2026-12-14T10:00:00Z"));
    const all = devOps([], "ok", many);
    await sync((async (input: string | URL | Request, init?: RequestInit) =>
      String(input).includes("/threads?") ? get(input, init) : all(input, init)) as typeof fetch);
    expect(asked).toHaveLength(23);
    expect(most).toBe(6);
  });

  it("knows you by your identity in the organization, not your profile's id", async () => {
    // A guest account: the organization's directory has its own id for you.
    const get = devOps([], "ok", [
      pr(5, "2026-12-16T09:00:00Z", { reviewers: [{ id: "guest-7", displayName: "Sam" }] }),
    ]);
    const guest = (async (input: string | URL | Request, init?: RequestInit) =>
      String(input).endsWith("/_apis/connectionData")
        ? json({ authenticatedUser: { id: "guest-7", providerDisplayName: "Sam" } })
        : get(input, init)) as typeof fetch;
    const reply = await sync(guest);
    expect(reply.type === "synced" && reply.pulls.map((p) => [p.id, p.me])).toEqual([[5, "guest-7"]]);
  });

  it("reads every page of a project's open pull requests", async () => {
    const many = Array.from({ length: 501 }, (_, i) => pr(i + 10, "2026-12-01T00:00:00Z", { reviewers: [] }));
    many.push(pr(9999, "2026-12-16T00:00:00Z"));
    const reply = await sync(devOps([], "ok", many));
    expect(reply.type === "synced" && reply.pulls.map((p) => p.id)).toEqual([9999]);
  });

  it("still lists the PRs that name you when your teams can't be read, and says why the team ones are missing", async () => {
    const reply = await sync(devOps([], "refused"));
    if (reply.type !== "synced") throw new Error("no sync");
    expect(reply.pulls.map((p) => p.id)).toEqual([2, 1]);
    expect(reply.failures[0]).toEqual({
      organization: "shop",
      error:
        "Couldn't read your teams, so PRs that ask only a team of yours are missing (Azure DevOps refused the sign-in). Give the token Identity (Read).",
      partial: true,
    });
  });

  it("says the team PRs are missing when the directory doesn't know your identity", async () => {
    const reply = await sync(devOps([], "unknown"));
    if (reply.type !== "synced") throw new Error("no sync");
    expect(reply.pulls.map((p) => p.id)).toEqual([2, 1]);
    expect(reply.failures[0]).toMatchObject({ organization: "shop", partial: true });
    expect(reply.failures[0]?.error).toContain("Azure DevOps doesn't know identity me");
  });

  it("asks for at most 15 groups at a time, so the address stays short", async () => {
    const asked: string[] = [];
    const descriptors = Array.from({ length: 20 }, (_, i) => `d-${i}`);
    const get = devOps(asked);
    const many = (async (input: string | URL | Request, init?: RequestInit) =>
      String(input).includes("identityIds=me")
        ? json({ value: [{ id: "me", memberOf: descriptors }] })
        : get(input, init)) as typeof fetch;
    await sync(many);
    const sizes = asked
      .filter((u) => u.includes("descriptors="))
      .map((u) => (new URL(u).searchParams.get("descriptors") ?? "").split(",").length);
    expect(sizes).toEqual([15, 5]);
  });

  it("reuses cached sizes for unchanged open PRs and drops closed PRs and older pushes", async () => {
    const sha2 = "facade".padEnd(40, "0");
    let open = [pr(1, "2026-12-14T10:00:00Z"), pr(2, "2026-12-16T09:00:00Z")];
    let diffCalls = 0;
    const base = devOps([], "ok", []);
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/_apis/git/pullrequests?")) return json({ value: open });
      if (url.includes("/iterations?"))
        return json({ value: [{ id: 1, commonRefCommit: { commitId: "b" }, sourceRefCommit: { commitId: "h" } }] });
      if (url.includes("/changes?")) return json({ changeEntries: [{ item: { path: "/a.ts" } }] });
      if (url.includes("/FileDiffs")) {
        diffCalls++;
        return json([{ lineDiffBlocks: [{ changeType: "add", modifiedLinesCount: 3, originalLinesCount: 0 }] }]);
      }
      return base(input, init);
    }) as typeof fetch;

    const sizes = new Map();
    await syncPulls({ type: "sync", auth: "Bearer t", organizations: ["shop"] }, fetcher, sizes);
    expect(diffCalls).toBe(2);
    expect([...sizes.keys()]).toEqual([`shop/r1/1@${SHA}`, `shop/r1/2@${SHA}`]);

    // PR 1 stays at the same head (cache hit), PR 2 gets a new push, and a closed PR disappears.
    open = [
      pr(1, "2026-12-14T10:00:00Z"),
      pr(2, "2026-12-16T09:00:00Z", { lastMergeSourceCommit: { commitId: sha2 } }),
    ];
    await syncPulls({ type: "sync", auth: "Bearer t", organizations: ["shop"] }, fetcher, sizes);
    expect(diffCalls).toBe(3);
    expect([...sizes.keys()]).toEqual([`shop/r1/1@${SHA}`, `shop/r1/2@${sha2}`]);

    // Closing PR 2 prunes it; an org that fails keeps its cached sizes until it answers again.
    sizes.set(`infra/r9/9@${SHA}`, { files: 1, added: 1, removed: 0 });
    open = [pr(1, "2026-12-14T10:00:00Z")];
    await syncPulls({ type: "sync", auth: "Bearer t", organizations: ["shop", "infra"] }, fetcher, sizes);
    expect(diffCalls).toBe(3);
    expect([...sizes.keys()]).toEqual([`shop/r1/1@${SHA}`, `infra/r9/9@${SHA}`]);
  });
});

it("says who declined to review, and whether it conflicts unless Azure DevOps hasn't checked or couldn't", () => {
  const reviewer = (extra: object) =>
    pullOf("shop", pr(7, "x", { reviewers: [{ id: "u", displayName: "U", ...extra }] }));
  expect(reviewer({ hasDeclined: true }).reviewers[0]?.declined).toBe(true);
  expect(reviewer({}).reviewers[0]).not.toHaveProperty("declined");
  const conflicts = (mergeStatus?: string) => pullOf("shop", pr(7, "x", { mergeStatus })).conflicts;
  expect([conflicts("conflicts"), conflicts("succeeded")]).toEqual([true, false]);
  expect(["queued", "notSet", "rejectedByPolicy", "failure", undefined].map(conflicts)).toEqual(Array(5).fill(null));
});

it("reads a pull request from Azure DevOps' answer, with its page's address", () => {
  expect(pullOf("shop", pr(7, "2026-12-16T09:00:00Z", { isDraft: true }))).toEqual({
    organization: "shop",
    project: "Payments",
    projectId: "p1",
    repository: "web shop",
    repositoryId: "r1",
    id: 7,
    title: "PR 7",
    author: { id: "u-ana", name: "Ana" },
    created: "2026-12-16T09:00:00Z",
    draft: true,
    source: "feature/pay",
    target: "main",
    conflicts: null,
    head: SHA,
    reviewers: [{ id: "me", name: "Sam", vote: -5, required: true }],
    tags: [],
    url: "https://dev.azure.com/shop/Payments/_git/web%20shop/pullrequest/7",
  });
  // A person's picture is named by the descriptor in the link Azure DevOps sends; any other address names none.
  const linked = (href: string) => ({ id: "u-ana", displayName: "Ana", _links: { avatar: { href } } });
  const base = "https://dev.azure.com/shop/_apis/GraphProfile/MemberAvatars";
  const people = pr(7, "x", { createdBy: linked(`${base}/aad.QW5h`), reviewers: [linked(`${base}/aad.QW5h`)] });
  expect(pullOf("shop", people)).toMatchObject({
    author: { avatar: "shop/aad.QW5h" },
    reviewers: [{ avatar: "shop/aad.QW5h" }],
  });
  const elsewhere = pullOf("shop", pr(7, "x", { createdBy: linked("https://elsewhere.example/a.png") }));
  expect(elsewhere.author).toEqual({ id: "u-ana", name: "Ana" });
  expect(() => pullOf("shop", { ...pr(7, "x"), title: 3 })).toThrow("Azure DevOps sent a title without text");
  expect(pullOf("shop", { ...pr(7, "x"), lastMergeSourceCommit: undefined }).head).toBeNull();
  expect(pullOf("shop", pr(7, "x", { lastMergeSourceCommit: { commitId: null } })).head).toBeNull();
});

it("takes only a commit id as the head, and only safe folder names as the organization and repository id", () => {
  expect(pullOf("shop", pr(7, "x", { lastMergeSourceCommit: { commitId: "a".repeat(64) } })).head).toBe("a".repeat(64));
  expect(() => pullOf("shop", pr(7, "x", { lastMergeSourceCommit: { commitId: "--upload-pack=x" } }))).toThrow(
    "a commit id that isn't one",
  );
  const repo = { id: "..", name: "web shop", project: { id: "p1", name: "Payments" } };
  expect(() => pullOf("shop", pr(7, "x", { repository: repo }))).toThrow(
    "a repository id that isn't a safe folder name",
  );
  expect(() => pullOf("../shop", pr(7, "x"))).toThrow("an organization that isn't a safe folder name");
});

it("takes only a branch name git would take as the source", () => {
  const source = (name: string) => () => pullOf("shop", pr(7, "x", { sourceRefName: `refs/heads/${name}` })).source;
  expect(source("feature/x")()).toBe("feature/x");
  for (const bad of ["a:b", "a..b", "-x", "a b", "a/.hidden", "x.lock", "a@{1}", "a\\b", "a/", "HEAD", "a\tb"]) {
    expect(source(bad), bad).toThrow("a branch name git doesn't take");
  }
});

it("takes only a sync request from main", () => {
  const req = { type: "sync", auth: "a", organizations: ["shop"] };
  expect(requestOf(req)).toEqual(req);
  expect(requestOf({ ...req, type: "work" })).toEqual({ ...req, type: "work" });
  expect(() => requestOf({ ...req, organizations: [1] })).toThrow(/isn't a sync request/);
});

describe("a pull request's checks", () => {
  const BUILD = { id: "0609b952-1397-4640-95ec-e00a01b2c241" };
  const build = (status: string, extra: Record<string, unknown> = {}) => ({
    status,
    configuration: { isBlocking: true, isEnabled: true, type: BUILD, ...extra },
  });
  const VOTES = "fa4e907d-c16b-4a4c-9dfa-4906e5d171dd";
  const reviewers = (status: string) => ({ status, configuration: { isBlocking: true, type: { id: VOTES } } });

  it("counts the blocking policies that pass of those that apply", () => {
    expect(checksOf([build("approved"), reviewers("rejected"), reviewers("notApplicable")])).toMatchObject({
      build: "passed",
      policies: { passed: 1, required: 2 },
    });
  });

  it("says a build failed over running, running over passed, and none without a build policy", () => {
    expect(checksOf([build("approved"), build("running"), build("broken")])).toMatchObject({ build: "failed" });
    expect(checksOf([build("approved"), build("queued")])).toMatchObject({ build: "running" });
    expect(checksOf([build("rejected", { isEnabled: false }), reviewers("approved")])).toMatchObject({ build: "none" });
  });

  it("lists each policy that applies by its name, with where it stands", () => {
    const named = (status: string, configuration: Record<string, unknown>) => ({ status, configuration });
    const checks = checksOf([
      build("queued", { id: 7, settings: { displayName: "CI" } }),
      named("rejected", { isBlocking: true, type: { id: VOTES, displayName: "Minimum number of reviewers" } }),
      named("approved", { isBlocking: false, type: { id: "w", displayName: "Work item linking" } }),
      named("notApplicable", { isBlocking: true, type: { id: "c", displayName: "Comment requirements" } }),
    ]);
    expect("list" in checks && checks.list).toEqual([
      { id: "7", name: "CI", about: "build", state: "running", blocking: true },
      {
        id: "Minimum number of reviewers",
        name: "Minimum number of reviewers",
        about: "votes",
        state: "failed",
        blocking: true,
      },
      { id: "Work item linking", name: "Work item linking", about: "other", state: "passed", blocking: false },
    ]);
  });
});

describe("a pull request's size", () => {
  const ref = { organization: "shop", projectId: "p1", repositoryId: "r1", id: 7 };
  const repoPath = "/shop/p1/_apis/git/repositories/r1";
  // As Azure DevOps sends a pull request's change entries: no gitObjectType on a file.
  const file = (path: string) => ({ item: { path } });

  it("counts an added block's new lines, a deleted block's old lines and an edited block's both", () => {
    const blocks = [
      { changeType: "add", modifiedLinesCount: 4, originalLinesCount: 0 },
      { changeType: "delete", modifiedLinesCount: 0, originalLinesCount: 2 },
      { changeType: "edit", modifiedLinesCount: 3, originalLinesCount: 1 },
      { changeType: "none", modifiedLinesCount: 9, originalLinesCount: 9 },
    ];
    expect(linesOf([{ lineDiffBlocks: blocks }, { lineDiffBlocks: [] }])).toEqual({ added: 7, removed: 3 });
  });

  it("counts the latest iteration's files over every page, and their lines from the line diff", async () => {
    const bodies: unknown[] = [];
    const get = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/FileDiffs")) {
        bodies.push(JSON.parse(String(init?.body)));
        return json([{ lineDiffBlocks: [{ changeType: "edit", modifiedLinesCount: 5, originalLinesCount: 2 }] }]);
      }
      if (url.includes("$skip=0"))
        return json({
          changeEntries: [
            file("/a.ts"),
            { item: { gitObjectType: "tree", path: "/src" } },
            { item: { isFolder: true, path: "/docs" } },
          ],
          nextSkip: 2,
        });
      if (url.includes("$skip=2")) return json({ changeEntries: [{ ...file("/b.ts"), originalPath: "/old.ts" }] });
      return json({
        value: [
          { id: 1, commonRefCommit: { commitId: "old" }, sourceRefCommit: { commitId: "x" } },
          { id: 2, commonRefCommit: { commitId: "base" }, sourceRefCommit: { commitId: "head" } },
        ],
      });
    }) as typeof fetch;
    expect(await pullStats(ref, "Bearer t", get)).toEqual({ files: 2, added: 5, removed: 2 });
    expect(bodies).toEqual([
      {
        baseVersionCommit: "base",
        targetVersionCommit: "head",
        fileDiffParams: [
          { path: "/a.ts", originalPath: "/a.ts" },
          { path: "/b.ts", originalPath: "/old.ts" },
        ],
      },
    ]);
  });

  it("says why Azure DevOps refused the line diff", async () => {
    const get = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/FileDiffs"))
        return new Response(JSON.stringify({ message: "TF401174: The item '/gone.ts' could not be found." }), {
          status: 400,
          statusText: "Bad Request",
        });
      if (url.includes("/changes")) return json({ changeEntries: [file("/gone.ts")] });
      return json({ value: [{ id: 1, commonRefCommit: { commitId: "b" }, sourceRefCommit: { commitId: "h" } }] });
    }) as typeof fetch;
    expect(await pullStats(ref, "Bearer t", get)).toEqual({
      error: `Azure DevOps answered 400 Bad Request for ${repoPath}/FileDiffs: TF401174: The item '/gone.ts' could not be found.`,
    });
  });

  it("omits originalPath for added files and path for deleted files while keeping both for edits and renames", async () => {
    type Param = { path?: string; originalPath?: string };
    const bodies: { fileDiffParams: Param[] }[] = [];
    const invalidParam = (p: Param) =>
      (p.path?.startsWith("/added") && p.originalPath !== undefined) ||
      (p.originalPath?.startsWith("/deleted") && p.path !== undefined);
    const get = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/FileDiffs")) {
        const body = JSON.parse(String(init?.body)) as { fileDiffParams: Param[] };
        bodies.push(body);
        const bad = body.fileDiffParams.find(invalidParam);
        if (bad) {
          return new Response(JSON.stringify({ message: `Invalid FileDiffs param: ${JSON.stringify(bad)}` }), {
            status: 400,
            statusText: "Bad Request",
          });
        }
        return json([
          { lineDiffBlocks: [{ changeType: "add", modifiedLinesCount: 10, originalLinesCount: 0 }] },
          { lineDiffBlocks: [{ changeType: "delete", modifiedLinesCount: 0, originalLinesCount: 4 }] },
          { lineDiffBlocks: [{ changeType: "edit", modifiedLinesCount: 3, originalLinesCount: 2 }] },
        ]);
      }
      if (url.includes("/changes")) {
        return json({
          changeEntries: [
            { changeType: "add", item: { path: "/added.ts" } },
            { changeType: "Add", item: { path: "/added-cap.ts" } },
            { changeType: "delete", originalPath: "/deleted.ts", item: { path: null } },
            { changeType: "Delete", originalPath: "/deleted-cap.ts", item: { path: null } },
            { changeType: "edit", item: { path: "/edited.ts" } },
            { changeType: "rename", originalPath: "/before.ts", item: { path: "/after.ts" } },
            { changeType: "edit, rename", originalPath: "/old-edit.ts", item: { path: "/new-edit.ts" } },
          ],
        });
      }
      return json({ value: [{ id: 1, commonRefCommit: { commitId: "b" }, sourceRefCommit: { commitId: "h" } }] });
    }) as typeof fetch;

    expect(await pullStats(ref, "Bearer t", get)).toEqual({ files: 7, added: 13, removed: 6 });
    expect(bodies).toEqual([
      {
        baseVersionCommit: "b",
        targetVersionCommit: "h",
        fileDiffParams: [
          { path: "/added.ts" },
          { path: "/added-cap.ts" },
          { originalPath: "/deleted.ts" },
          { originalPath: "/deleted-cap.ts" },
          { path: "/edited.ts", originalPath: "/edited.ts" },
          { path: "/after.ts", originalPath: "/before.ts" },
          { path: "/new-edit.ts", originalPath: "/old-edit.ts" },
        ],
      },
    ]);
  });

  it("keeps a failure as the pull request's size", async () => {
    const get = (async () => new Response("<html>", { status: 203 })) as typeof fetch;
    expect(await pullStats(ref, "Bearer t", get)).toEqual({ error: "Azure DevOps refused the sign-in" });
  });
});

it("keeps a pull request's tags, without the ones taken off it", () => {
  const labels = [{ name: "payments", active: true }, { name: "old", active: false }, { name: "release 4.2" }];
  expect(pullOf("shop", pr(7, "x", { labels })).tags).toEqual(["payments", "release 4.2"]);
});

describe("what the author says about a pull request", () => {
  const ref = { organization: "shop", projectId: "p1", repositoryId: "r1", id: 7 };
  const whole = "Cards declined for a while are tried again. ".repeat(20).trim();
  const answers = (pull: unknown, items: () => Response) => {
    const asked: string[] = [];
    const get = (async (input: string | URL | Request) => {
      asked.push(String(input));
      return String(input).includes("/wit/workitems") ? items() : json(pull);
    }) as typeof fetch;
    return { asked, get };
  };
  const refs = [{ id: "9012" }, { id: "9013" }, { id: "../x" }];

  it("reads the whole description and the work items' titles, one it may not see without its title", async () => {
    const { asked, get } = answers({ description: whole, workItemRefs: refs }, () =>
      json({ value: [{ id: 9012, fields: { "System.Title": "Fewer lost orders" } }, null] }),
    );
    expect(await pullAbout(ref, "Bearer t", get)).toEqual({
      description: whole,
      workItems: [
        { id: 9012, title: "Fewer lost orders" },
        { id: 9013, title: null },
      ],
      titlesError: null,
    });
    expect(asked).toEqual([
      "https://dev.azure.com/shop/p1/_apis/git/repositories/r1/pullRequests/7?includeWorkItemRefs=true&api-version=7.1",
      "https://dev.azure.com/shop/_apis/wit/workitems?ids=9012,9013&$expand=relations&errorPolicy=omit&api-version=7.1",
    ]);
  });

  it("reads linked item types and open child tasks under a User Story", async () => {
    const get = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/pullRequests/7")) {
        return json({ description: "Story PR", workItemRefs: [{ id: "9012" }] });
      }
      if (url.includes("$expand=relations")) {
        return json({
          value: [
            {
              id: 9012,
              fields: { "System.Title": "Retry payments", "System.WorkItemType": "User Story" },
              relations: [
                {
                  rel: "System.LinkTypes.Hierarchy-Forward",
                  url: "https://dev.azure.com/shop/_apis/wit/workItems/9106",
                },
                {
                  rel: "System.LinkTypes.Hierarchy-Forward",
                  url: "https://dev.azure.com/shop/_apis/wit/workItems/9107",
                },
              ],
            },
          ],
        });
      }
      return json({
        value: [
          {
            id: 9106,
            fields: { "System.Title": "Add retry", "System.WorkItemType": "Task", "System.State": "Active" },
          },
          { id: 9107, fields: { "System.Title": "Old task", "System.WorkItemType": "Task", "System.State": "Closed" } },
        ],
      });
    }) as typeof fetch;
    expect(await pullAbout(ref, "Bearer t", get)).toEqual({
      description: "Story PR",
      workItems: [
        {
          id: 9012,
          title: "Retry payments",
          type: "User Story",
          openTasks: [{ id: 9106, title: "Add retry" }],
        },
      ],
      titlesError: null,
    });
  });

  it("keeps the description and the ids when the titles can't be read, and says why", async () => {
    const { get } = answers(
      { description: "Retries.", workItemRefs: [{ id: "9012" }] },
      () => new Response("", { status: 401 }),
    );
    expect(await pullAbout(ref, "Bearer t", get)).toEqual({
      description: "Retries.",
      workItems: [{ id: 9012, title: null }],
      titlesError: "Azure DevOps refused the sign-in",
    });
  });

  it("asks for at most 200 titles at a time, as Azure DevOps takes no more", async () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ id: String(i + 1) }));
    const { asked, get } = answers({ workItemRefs: many }, () => json({ value: [] }));
    await pullAbout(ref, "Bearer t", get);
    const sizes = asked.slice(1).map((u) => (new URL(u).searchParams.get("ids") ?? "").split(",").length);
    expect(sizes).toEqual([200, 1]);
  });

  it("asks for no titles without work items, and has an empty description when there is none", async () => {
    const { asked, get } = answers({}, () => json({}));
    expect(await pullAbout(ref, "Bearer t", get)).toEqual({ description: "", workItems: [], titlesError: null });
    expect(asked).toHaveLength(1);
  });

  it("comes with each pull request in a sync, and a failure stays on its own pull request", async () => {
    const base = devOps();
    const get = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/pullRequests/1?")) return new Response("", { status: 500, statusText: "Server Error" });
      if (url.includes("/pullRequests/2?")) return json({ description: "Mine." });
      return base(input, init);
    }) as typeof fetch;
    const reply = await sync(get);
    if (reply.type !== "synced") throw new Error("no sync");
    const about = (id: number) => reply.pulls.find((p) => p.id === id)?.about;
    expect(about(2)).toEqual({ description: "Mine.", workItems: [], titlesError: null });
    expect(about(1)).toEqual({
      error: "Azure DevOps answered 500 Server Error for /shop/p1/_apis/git/repositories/r1/pullRequests/1",
    });
  });
});
