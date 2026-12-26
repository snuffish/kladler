import { describe, expect, it } from "vitest";
import { isLatestPush, pullIterations } from "../src/iterations.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const REF = { organization: "contoso", projectId: "p 1", repositoryId: "r-1", id: 42 };
// As Azure DevOps sends a pull request's change entries: no gitObjectType on a file.
const blob = (path: string) => ({ item: { path } });

/**
 * Azure DevOps with two pushes: Anna opened the pull request with one commit, then pushed two. Asked for a push's
 * commits, it answers with all the pull request has by then.
 */
function devOps(asked: string[]) {
  return (async (url: string | URL | Request) => {
    const at = String(url);
    asked.push(at.replace("https://dev.azure.com/contoso/p%201/_apis/git/repositories/r-1/pullRequests/42", ""));
    if (at.includes("/iterations?"))
      return json({
        value: [
          {
            id: 1,
            author: { displayName: "Anna L." },
            createdDate: "2026-12-17T00:00:00Z",
            sourceRefCommit: { commitId: "c1" },
          },
          {
            id: 2,
            author: { displayName: "Anna L." },
            createdDate: "2026-12-17T02:00:00Z",
            sourceRefCommit: { commitId: "c2" },
          },
        ],
      });
    if (at.includes("/iterations/1/commits"))
      return json({ value: [{ commitId: "a1", comment: "Retry payments\n\nWhy" }] });
    if (at.includes("/iterations/2/commits"))
      return json({
        value: [
          { commitId: "b1", comment: "Make the base configurable" },
          { commitId: "b2", comment: "Log ids" },
          { commitId: "a1", comment: "Retry payments\n\nWhy" },
        ],
      });
    if (at.includes("/iterations/1/changes"))
      return json({
        changeEntries: [
          blob("/a.ts"),
          blob("/b.ts"),
          { item: { gitObjectType: "tree" } },
          { item: { isFolder: true, path: "/src" } },
        ],
      });
    return json({ changeEntries: [blob("/a.ts")] });
  }) as typeof fetch;
}

describe("a pull request's pushes", () => {
  it("lists each push with its author, time, commits, files since the one before, and the one you reviewed", async () => {
    const asked: string[] = [];
    const pushes = await pullIterations(REF, "c1", "Basic x", devOps(asked));
    expect(pushes).toEqual([
      {
        id: 1,
        author: "Anna L.",
        created: "2026-12-17T00:00:00Z",
        head: "c1",
        commits: [{ id: "a1", message: "Retry payments" }],
        files: 2,
        paths: ["a.ts", "b.ts"],
        reviewed: true,
      },
      {
        id: 2,
        author: "Anna L.",
        created: "2026-12-17T02:00:00Z",
        head: "c2",
        commits: [
          { id: "b1", message: "Make the base configurable" },
          { id: "b2", message: "Log ids" },
        ],
        files: 1,
        paths: ["a.ts"],
        reviewed: false,
      },
    ]);
    // Each push's files are counted against the push before it; the first against the target branch.
    expect(asked).toContain("/iterations/2/changes?$compareTo=1&$top=2000&$skip=0&api-version=7.1");
    expect(asked).toContain("/iterations/1/changes?$compareTo=0&$top=2000&$skip=0&api-version=7.1");
    expect((await pullIterations(REF, null, "Basic x", devOps([]))).some((p) => p.reviewed)).toBe(false);
  });

  it("follows nextSkip across pages of an iteration's changes", async () => {
    const asked: string[] = [];
    const paged = (async (url: string | URL | Request) => {
      const at = String(url);
      asked.push(at);
      if (at.includes("/iterations?"))
        return json({
          value: [
            {
              id: 1,
              author: { displayName: "Anna L." },
              createdDate: "2026-12-17T00:00:00Z",
              sourceRefCommit: { commitId: "c1" },
            },
          ],
        });
      if (at.includes("/commits")) return json({ value: [] });
      const skip = Number(new URL(at).searchParams.get("$skip"));
      if (skip === 0)
        return json({
          changeEntries: [blob("/a.ts"), { item: { isFolder: true, path: "/src" } }],
          nextSkip: 2,
        });
      if (skip === 2) return json({ changeEntries: [blob("/b.ts")], nextSkip: 3 });
      return json({ changeEntries: [blob("/c.ts")] });
    }) as typeof fetch;
    const pushes = await pullIterations(REF, null, "Basic x", paged);
    expect(pushes[0]).toMatchObject({ files: 3, paths: ["a.ts", "b.ts", "c.ts"] });
    expect(asked.filter((u) => u.includes("/changes")).map((u) => new URL(u).searchParams.get("$skip"))).toEqual([
      "0",
      "2",
      "3",
    ]);
  });

  it("tells the latest push from an older one", async () => {
    expect(await isLatestPush(REF, 2, "Basic x", devOps([]))).toBe(true);
    expect(await isLatestPush(REF, 1, "Basic x", devOps([]))).toBe(false);
  });

  it("says when Azure DevOps refuses the sign-in", async () => {
    const refused = (async () => new Response("<html>", { status: 203 })) as typeof fetch;
    await expect(pullIterations(REF, null, "Basic x", refused)).rejects.toThrow("Azure DevOps refused the sign-in");
  });
});
