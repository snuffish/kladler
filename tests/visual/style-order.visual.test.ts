import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { builtPages } from "./diff-page.js";

/**
 * A view's own rules win over the shared ones in src/ui/components.css only because they come later. The build decides
 * that order, not the imports, so this reads it from the built pages: on 2026-12-26 a new chunk turned it around, and
 * the menu of where a session runs was half as wide as its board.
 */
const built = resolve(import.meta.dirname, "..", "..", "dist", "renderer");
const openWindow = builtPages(4206);

const data: BridgeData = {
  past: [],
  decisions: "[]",
  waiting: [],
  inbox: { state: "signed-out" },
  diffs: [],
  sessions: [{ id: "1", title: "Fix retry", cwd: "/Users/me/work/shop-web", state: "running", startedAt: Date.now() }],
  said: {},
  folder: {
    branch: null,
    uncommitted: 0,
    files: [],
    earlier: 0,
    last: null,
    worktree: { always: false, beside: [], cant: "shop-web isn't a git repository." },
    cloud: { refused: "A cloud session clones from GitHub or Azure DevOps, and this folder has no origin." },
  },
};

describe("The built pages' styles", () => {
  it.each(["index", "panel", "phone", "example"])("loads the shared styles before any other on %s.html", (name) => {
    const html = readFileSync(resolve(built, `${name}.html`), "utf8");
    const first = html.match(/<link rel="stylesheet"[^>]*href="\/([^"]+)"/)?.[1];
    if (!first) throw new Error(`${name}.html links no stylesheet`);
    const css = readFileSync(resolve(built, first), "utf8");
    expect(css).toContain(".kd-ctx{");
    expect(css).toContain("--surface-raised:");
  });

  it("gives the menu of where a session runs its own width, with its names whole", async () => {
    const page = await openWindow("mocha", "mac", data);
    await page.keyboard.press("Meta+n");
    await page.getByRole("button", { name: /^Where it runs/ }).click();
    const menu = page.getByRole("menu", { name: "Where it runs" });
    await menu.getByRole("menuitem", { name: /^Run in cloud/ }).waitFor();
    const { width, shared, cut } = await menu.evaluate((el) => ({
      width: el.getBoundingClientRect().width,
      shared: Number.parseFloat(getComputedStyle(el).getPropertyValue("--menu")),
      cut: [...el.querySelectorAll(".kd-home-folder-name")]
        .filter((name) => name.scrollWidth > name.clientWidth)
        .map((name) => name.textContent),
    }));
    expect(width).toBe(2 * shared);
    expect(cut).toEqual([]);
    await page.screenshot({ path: "/tmp/menu.png" });
  });
});
