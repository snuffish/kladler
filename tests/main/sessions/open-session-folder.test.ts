import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openSessionFolder } from "../../../src/main/sessions/repository.js";

describe("falling back to an open session's folder for Fix in a session", () => {
  it("matches an open session's git remote to the build's Azure DevOps repository", () => {
    const root = mkdtempSync(join(tmpdir(), "moonvane-repo-fallback-"));
    const api = join(root, "shop-api");
    const web = join(root, "shop-web");
    mkdirSync(join(api, ".git"), { recursive: true });
    mkdirSync(join(web, ".git"), { recursive: true });
    writeFileSync(
      join(api, ".git", "config"),
      '[remote "origin"]\n\turl = https://dev.azure.com/shop/Payments/_git/shop-api\n',
    );
    writeFileSync(
      join(web, ".git", "config"),
      '[remote "origin"]\n\turl = https://dev.azure.com/shop/Payments/_git/shop-web\n',
    );

    expect(
      openSessionFolder(
        [
          { cwd: web, stopped: false },
          { cwd: api, stopped: true },
        ],
        { organization: "shop", repositoryId: "r1", repository: "shop-api" },
        () => false,
      ),
    ).toBeNull();

    expect(
      openSessionFolder(
        [
          { cwd: web, stopped: false },
          { cwd: api, stopped: false },
        ],
        { organization: "shop", repositoryId: "r1", repository: "shop-api" },
        () => false,
      ),
    ).toBe(api);
  });

  it("ignores teammate review clones and matches reviewPull repositoryId directly", () => {
    const root = mkdtempSync(join(tmpdir(), "moonvane-repo-fallback-2-"));
    const own = join(root, "own");
    const mate = join(root, "teammate");
    mkdirSync(join(own, ".git"), { recursive: true });
    mkdirSync(join(mate, ".git"), { recursive: true });

    expect(
      openSessionFolder(
        [
          { cwd: mate, stopped: false, reviewPull: { organization: "shop", repositoryId: "r1" } },
          { cwd: own, stopped: false, reviewPull: { organization: "shop", repositoryId: "r1" } },
        ],
        { organization: "shop", repositoryId: "r1", repository: null },
        (folder) => folder === mate,
      ),
    ).toBe(own);
  });
});
