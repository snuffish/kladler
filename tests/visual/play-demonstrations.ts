import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { build, preview } from "vite";
import { afterAll, beforeAll, it } from "vitest";
import { railData } from "../../src/renderer/example/rail-data.js";
import type { FeatureGroup } from "../../src/renderer/tour/features/feature.js";
import { isNoticed } from "../../src/renderer/tour/marks.js";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import { exampleFor, lookOf, type Show } from "../../src/shared/example.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";
import { FOCUS_RULE, installAtTop } from "./top-bridge.js";
import { windowReady } from "./window-ready.js";

const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots", "demonstrations");
const COMPUTERS = {
  Mac: {
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    viewport: { width: 1200, height: 760 },
  },
  // The least the Tour gives an example, as in a window of the size the app opens with.
  Linux: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)", viewport: { width: 960, height: 560 } },
};

/** Features whose demonstration says how to use them, or shows what they do, and leaves the use itself to you. */
const ONLY_TOLD = [
  ...["at-the-limit", "attach-files", "comments-on-your-pull-requests", "context-meter", "earlier"],
  ...["mode-chip", "panes", "setup-checks", "undo-an-answer"],
];

/**
 * What the Tour notices you use a feature with (`src/renderer/tour/notice.ts`), as a script for the example's page, which
 * says each id on the console. The app never notices anything there: here it proves that the keys and controls that the
 * demonstration uses are the ones that are noticed.
 */
async function noticing(): Promise<string> {
  const entry = resolve(root, "src", "renderer", "tour", "notice.ts");
  const built = await build({
    ...{ configFile: false, logLevel: "error", root },
    build: {
      write: false,
      lib: { entry, name: "tour", formats: ["iife"] },
      rollupOptions: { output: { codeSplitting: false } },
    },
  });
  const [out] = Array.isArray(built) ? built : [built];
  if (!out || !("output" in out)) throw new Error("Vite built no script");
  return `${out.output[0].code};
    if (location.protocol === "example:" || window !== top)
      tour.notice({ mac: navigator.userAgent.includes("Mac"), keys: () => (${JSON.stringify(DEFAULT_KEYS)}), used: (id) => console.info("used " + id) });`;
}

/**
 * Plays every demonstration of a group to its last step, in the example as the Tour frames it. Each step fails when what
 * it says must show doesn't, so a key that was rebound or a button that was renamed fails here, by the feature. Every
 * group calls it from a file of its own, which CI spreads over its shards.
 */
export function playsAll(group: FeatureGroup): void {
  let server: Awaited<ReturnType<typeof preview>>;
  let browser: Browser;
  let url: string;
  let notices: string;

  beforeAll(async () => {
    server = await preview({
      configFile: resolve(root, "vite.renderer.config.ts"),
      preview: { port: 4431, strictPort: false },
    });
    const local = server.resolvedUrls?.local[0];
    if (!local) throw new Error("vite preview printed no local URL");
    url = local;
    notices = await noticing();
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

  const demonstrated = group.features.flatMap((feature) =>
    feature.demonstration ? [{ id: feature.id, feature, steps: feature.demonstration.steps.length }] : [],
  );
  // The keys are written and pressed in another way off a Mac.
  const played = Object.entries(COMPUTERS).flatMap(([on, computer]) =>
    demonstrated.map((one) => ({ ...one, on, computer })),
  );
  it.for(played)("$id, on $on", async ({ id, feature, steps, on, computer }, { expect }) => {
    const page = await browser.newPage({
      ...computer,
      ...{ colorScheme: "dark", reducedMotion: "reduce" },
    });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    const used = new Set<string>();
    page.on("console", (said) => said.text().startsWith("used ") && used.add(said.text().slice(5)));
    await page.addInitScript(notices);
    await installAtTop(page, railData(3));
    await page.goto(url);
    await windowReady(page);
    const place = exampleFor(new URL(url));
    const look = { ...lookOf(DEFAULT_SETTINGS), theme: "mocha" as const };
    await page.evaluate(
      ({ src }) => {
        const frame = document.createElement("iframe");
        Object.assign(frame, { id: "example", title: "Example", src });
        frame.allow = "focus-without-user-activation 'none'";
        frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:9999;border:0";
        const answers: unknown[] = [];
        window.addEventListener("message", (e) => e.source === frame.contentWindow && answers.push(e.data));
        Object.assign(window, { answers, loaded: new Promise((done) => frame.addEventListener("load", done)) });
        document.body.append(frame);
      },
      { src: place.src },
    );
    await page.evaluate("loaded");
    for (let step = 1; step <= steps; step++) {
      const show: Show = { type: "show", feature: id, step, pace: "skip", look, keys: DEFAULT_KEYS };
      await page.evaluate(
        ({ show, origin }) =>
          document.querySelector<HTMLIFrameElement>("#example")?.contentWindow?.postMessage(show, origin),
        { show, origin: place.origin },
      );
      const answers = () => page.evaluate<unknown[]>("answers");
      await expect.poll(answers, { timeout: 25_000 }).toHaveLength(step);
      const said = (await answers()).at(-1);
      const failed = (said as { type?: string }).type !== "there";
      if (failed) await page.screenshot({ path: resolve(shots, `${id}-${step}-failed-on-${on}.png`) });
      expect(said).toEqual({ type: "there", feature: id, step });
    }
    // It never had the keyboard, as in the Tour. A picture counts as the user being in every frame, so it comes last.
    expect(await page.evaluate("document.activeElement.id")).not.toBe("example");
    if (on === "Mac") await page.screenshot({ path: resolve(shots, `${id}.png`) });
    expect(errors).toEqual([]);
    // It shows how to use the feature, so the Tour would have noticed it.
    const isUsed = isNoticed(feature) && !ONLY_TOLD.includes(id);
    expect({ [id]: used.has(id) }, `noticed only ${[...used].join(", ")}`).toEqual({ [id]: isUsed });
    await page.close();
  });
}
