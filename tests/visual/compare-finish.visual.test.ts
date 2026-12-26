import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { retryDiffs, retryPull } from "../../src/renderer/example/retry-pull-data.js";
import type { MoonVaneBridge } from "../../src/shared/ipc.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** Finish review's part of `npm run compare`: what it says when someone pushed while you reviewed, beside FR-pushed. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4440, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const path = "src/billing/retry.ts";
const head = retryPull.head ?? "";
const drafts = [
  { path, line: 10, removed: false, text: "Log which attempt this is.", head },
  { path, line: 31, removed: false, text: "Can the invoice be null here?", head },
  { path, line: 44, removed: false, text: "This wait should be a setting.", head },
];

it.each(["mocha", "latte"] as const)("says what was pushed and where each comment goes, in %s", async (mode) => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  page.setDefaultTimeout(5000);
  const data: BridgeData = {
    ...{ past: [], sessions: [], waiting: [], diffs: [], pullDiffs: retryDiffs },
    inbox: { state: "synced", at: new Date().toISOString(), pulls: [retryPull], failures: [], error: null },
  };
  await page.addInitScript(installBridge, data);
  await page.addInitScript(
    ({ key, drafts }) => {
      localStorage.setItem("kladler.pullDrafts", JSON.stringify({ [key]: drafts }));
      const { pulls } = (window as unknown as { moonvane: MoonVaneBridge }).moonvane;
      pulls.post = async () => ({
        ...{ posted: 0, settled: 0, error: null, unsure: false },
        newer: {
          ...{ head: "def", by: "Anna L.", commits: ["Skip invoices that are paid"], range: { from: 1, to: 2 } },
          landings: [{ path: "src/billing/retry.ts", line: 14 }, { path: "src/billing/retry.ts", line: 35 }, null],
        },
      });
    },
    { key: `${retryPull.organization}/${retryPull.repositoryId}/${retryPull.id}`, drafts },
  );
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+p");
  await page
    .getByRole("button", { name: /^Start review/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Finish review/ })
    .first()
    .click();
  const sheet = page.getByRole("dialog", { name: /^Finish review/ });
  await sheet.getByText("Wait for author").click();
  await sheet.getByRole("button", { name: /^Post 3 comments and vote/ }).click();
  await sheet.getByText("Nothing was posted yet.").waitFor();
  expect(await page.evaluate(() => document.activeElement?.textContent)).toMatch(/^See what changed/);
  const name = `FR-pushed-${mode}`;
  const board = readFileSync(resolve(boards, `${name}.png`));
  const { width = 0, height = 0 } = (await sheet.boundingBox()) ?? {};
  const build = await sheet.screenshot({ path: resolve(out, "build", `${name}.png`) });
  await sideBySide(page, name, board, build, resolve(out, `${name}.png`), Math.round(width), Math.round(height));
  await page.close();
});
