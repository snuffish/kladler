import { describe, expect, it } from "vitest";
import {
  DevOpsRefused,
  get,
  getJson,
  iterationChanges,
  latestIteration,
  postJson,
  pullUrl,
  repoUrl,
  SignInRefused,
  send,
  Unreachable,
} from "../src/get.js";
import { postReview } from "../src/post.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const REF = { organization: "shop org", projectId: "p 1", repositoryId: "r/1", id: 42 };

describe("Azure DevOps HTTP helpers", () => {
  it("builds encoded repository and pull request URLs", () => {
    expect(repoUrl(REF)).toBe("https://dev.azure.com/shop%20org/p%201/_apis/git/repositories/r%2F1");
    expect(pullUrl(REF)).toBe("https://dev.azure.com/shop%20org/p%201/_apis/git/repositories/r%2F1/pullRequests/42");
  });

  it("refuses 401, 203, and 200-OK HTML sign-in pages across reads and writes", async () => {
    const html = (async () =>
      new Response("<html>Sign in</html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      })) as typeof fetch;
    const plain = (async () =>
      new Response("Sign in", { status: 200, headers: { "content-type": "text/plain" } })) as typeof fetch;
    const url = "https://dev.azure.com/shop/_apis/connectionData";

    await expect(get(url, "Bearer t", html)).rejects.toBeInstanceOf(SignInRefused);
    await expect(getJson(url, "Bearer t", html)).rejects.toBeInstanceOf(SignInRefused);
    await expect(getJson(url, "Bearer t", plain)).rejects.toBeInstanceOf(SignInRefused);
    await expect(postJson(url, { a: 1 }, "Bearer t", html)).rejects.toBeInstanceOf(SignInRefused);
    await expect(postJson(url, { a: 1 }, "Bearer t", plain)).rejects.toBeInstanceOf(SignInRefused);
    await expect(send(url, "Bearer t", html, { method: "POST", body: {} })).rejects.toBeInstanceOf(SignInRefused);
    // A write refused by a 200-OK HTML sign-in page is known not to have happened (unsure: false).
    await expect(postReview(REF, "me-1", [], [], "approve", "Bearer t", html)).rejects.toMatchObject({
      unsure: false,
      message: expect.stringContaining("Azure DevOps refused the sign-in"),
    });
  });

  it("says it can't reach Azure DevOps when there is no network, and leaves other failures as they are", async () => {
    const failing = (code: string) =>
      (async () => {
        throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
      }) as typeof fetch;
    const url = "https://dev.azure.com/shop/_apis/connectionData";
    await expect(getJson(url, "Bearer t", failing("ENOTFOUND"))).rejects.toBeInstanceOf(Unreachable);
    const timedOut = (async () => {
      // Node tries every address and says so with one error that has no message.
      throw new TypeError("fetch failed", { cause: Object.assign(new AggregateError([]), { code: "ETIMEDOUT" }) });
    }) as typeof fetch;
    await expect(getJson(url, "Bearer t", timedOut)).rejects.toBeInstanceOf(Unreachable);
    await expect(getJson(url, "Bearer t", failing("CERT_HAS_EXPIRED"))).rejects.toThrow(
      "fetch failed: CERT_HAS_EXPIRED",
    );
  });

  it("includes Azure DevOps's error message on non-OK responses and marks them refused", async () => {
    const failing = (async () =>
      new Response(JSON.stringify({ message: "TF401019: Git repository not found" }), {
        status: 404,
        statusText: "Not Found",
      })) as typeof fetch;
    const err = await getJson("https://dev.azure.com/shop/_apis/git/repositories/r1", "Bearer t", failing).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(DevOpsRefused);
    expect((err as Error).message).toBe(
      "Azure DevOps answered 404 Not Found for /shop/_apis/git/repositories/r1: TF401019: Git repository not found",
    );

    const upper = (async () =>
      new Response(JSON.stringify({ Message: "Invalid file diff parameter" }), {
        status: 400,
        statusText: "Bad Request",
      })) as typeof fetch;
    await expect(getJson("https://dev.azure.com/shop/_apis/git/FileDiffs", "Bearer t", upper)).rejects.toThrow(
      "Azure DevOps answered 400 Bad Request for /shop/_apis/git/FileDiffs: Invalid file diff parameter",
    );

    const plain = (async () =>
      new Response("Bad file path", { status: 400, statusText: "Bad Request" })) as typeof fetch;
    await expect(getJson("https://dev.azure.com/shop/_apis/git/FileDiffs", "Bearer t", plain)).rejects.toThrow(
      "Azure DevOps answered 400 Bad Request for /shop/_apis/git/FileDiffs: Bad file path",
    );

    const htmlErr = (async () =>
      new Response("<html><body>Bad Request</body></html>", {
        status: 400,
        statusText: "Bad Request",
      })) as typeof fetch;
    await expect(getJson("https://dev.azure.com/shop/_apis/git/FileDiffs", "Bearer t", htmlErr)).rejects.toThrow(
      /^Azure DevOps answered 400 Bad Request for \/shop\/_apis\/git\/FileDiffs$/,
    );
  });

  it("paginates iterationChanges through nextSkip, stops on non-advancing nextSkip, and drops folders", async () => {
    const skips: string[] = [];
    const fetcher = (async (input: string | URL | Request) => {
      const skip = new URL(String(input)).searchParams.get("$skip") ?? "";
      skips.push(skip);
      if (skip === "0") {
        return json({
          changeEntries: [
            { changeType: "add", changeTrackingId: 7, item: { path: "/src/a.ts", objectId: "111" } },
            { changeType: "edit", item: { gitObjectType: "tree", path: "/src" } },
            { changeType: "edit", item: { isFolder: true, path: "/docs" } },
            { changeType: "edit", item: { gitObjectType: "commit", path: "/sub" } },
          ],
          nextSkip: 4,
        });
      }
      // A non-advancing nextSkip ends the loop rather than spinning forever.
      return json({
        changeEntries: [
          {
            changeType: "rename",
            originalPath: "/src/old.ts",
            item: { path: "/src/b.ts", objectId: "222", originalObjectId: "111" },
          },
        ],
        nextSkip: 4,
      });
    }) as typeof fetch;

    const changes = await iterationChanges(REF, 3, 1, "Bearer t", fetcher);
    expect(skips).toEqual(["0", "4"]);
    expect(changes).toEqual([
      {
        path: "/src/a.ts",
        originalPath: "/src/a.ts",
        changeType: "add",
        objectId: "111",
        originalObjectId: null,
        trackingId: 7,
      },
      {
        path: "/src/b.ts",
        originalPath: "/src/old.ts",
        changeType: "rename",
        objectId: "222",
        originalObjectId: "111",
        trackingId: null,
      },
    ]);
  });

  it("keeps a deleted file, which has only its original path, and one entry for a renamed one", async () => {
    const fetcher = (async () =>
      json({
        changeEntries: [
          { changeType: "delete", originalPath: "/src/old.ts", item: { path: null, originalObjectId: "111" } },
          { changeType: "delete, sourceRename", originalPath: "/a.ts", item: { path: null, originalObjectId: "222" } },
          {
            changeType: "rename",
            originalPath: "/a.ts",
            item: { path: "/b.ts", objectId: "222", originalObjectId: "222" },
          },
        ],
      })) as typeof fetch;
    const changes = await iterationChanges(REF, 1, 0, "Bearer t", fetcher);
    expect(changes.map((c) => [c.changeType, c.path, c.originalPath, c.originalObjectId])).toEqual([
      ["delete", "/src/old.ts", "/src/old.ts", "111"],
      ["rename", "/b.ts", "/a.ts", "222"],
    ]);
  });

  it("throws when a pull request has no iterations yet", async () => {
    const empty = (async () => json({ value: [] })) as typeof fetch;
    await expect(latestIteration(REF, "Bearer t", empty)).rejects.toThrow("Pull request 42 has no iterations yet");
  });
});
