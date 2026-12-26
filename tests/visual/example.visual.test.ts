import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { railData } from "../../src/renderer/example/rail-data.js";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import { exampleFor, lookOf, type Show } from "../../src/shared/example.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";
import { FOCUS_RULE, installAtTop } from "./top-bridge.js";
import { windowReady } from "./window-ready.js";

/** The Tour's example in a page served on localhost, as the visual tests of the Tour show it. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4430, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = local;
  browser = await chromium.launch({
    args: [FOCUS_RULE],
    ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
  });
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

/** The window with an example over it that was told `more` than to show its start, and what the example answers. */
async function open(theme: "mocha" | "latte", more: Partial<Show> = {}, prepare?: (page: Page) => Promise<unknown>) {
  const colorScheme = theme === "mocha" ? "dark" : "light";
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await installAtTop(page, railData(3));
  await prepare?.(page);
  await page.goto(url);
  await windowReady(page);
  const place = exampleFor(new URL(url));
  const show: Show = {
    type: "show",
    feature: "a",
    step: 0,
    pace: "skip",
    look: { ...lookOf(DEFAULT_SETTINGS), theme },
    keys: DEFAULT_KEYS,
    ...more,
  };
  await page.evaluate(
    ({ place, show }) => {
      const answers: unknown[] = [];
      const frame = document.createElement("iframe");
      Object.assign(frame, { id: "example", title: "Example", src: place.src });
      frame.allow = "focus-without-user-activation 'none'";
      frame.style.cssText = "position:fixed;inset:100px 0 0 240px;width:1200px;height:800px;z-index:9999;border:0";
      frame.onload = () => frame.contentWindow?.postMessage(show, place.origin);
      window.addEventListener("message", (e) => e.source === frame.contentWindow && answers.push(e.data));
      Object.assign(window, { answers });
      document.body.append(frame);
    },
    { place, show },
  );
  const answers = () => page.evaluate<unknown[]>("answers");
  await expect.poll(answers, { timeout: 20_000 }).toHaveLength(1);
  return { page, errors, box: page.frameLocator("#example"), answer: (await answers())[0] };
}

describe("the Tour's example on localhost", () => {
  it.each(["mocha", "latte"] as const)("shows the app on example data, in %s, and takes no keys", async (theme) => {
    const { page, errors, box, answer } = await open(theme);
    expect(answer).toEqual({ type: "there", feature: "a", step: 0 });
    await box.getByText("Refund emails").first().waitFor();
    expect(await page.evaluate("document.activeElement.id")).not.toBe("example");
    const kept = (of: "page" | "example") =>
      (of === "page" ? page.locator("html") : box.locator("html")).evaluate(() => Object.keys(localStorage));
    expect(await kept("example")).toContain("kladler.lastShown");
    await box.locator("html").evaluate(() => localStorage.setItem("mark", "example"));
    expect(await kept("page")).not.toContain("mark");
    await page.screenshot({ path: resolve(shots, `example-${theme}.png`) });
    expect(errors).toEqual([]);
    await page.close();
  });

  it("says why when it can't start, and that there is no further step", async () => {
    const { page, answer } = await open("mocha", {}, (page) => page.route(/demo-data/, (route) => route.abort()));
    expect(answer).toEqual({
      ...{ type: "failed", feature: "a", step: 0 },
      why: "The example couldn't start. A file of it couldn't be read.",
    });
    await page.close();
    const further = await open("mocha", { step: 3 });
    expect(further.answer).toEqual({
      ...{ type: "failed", feature: "a", step: 3 },
      why: "This demonstration has no step 3.",
    });
    await further.page.close();
  });
});
