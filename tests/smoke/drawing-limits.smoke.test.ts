import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isMac, smokeHome, surfaceOpener } from "./smoke-app.js";

/** Runs drawings with code that work the graphics process, which the whole window shares (decision 0095). */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
let app: ElectronApplication;

/** Has a machine without a graphics card draw as one with it does, so that a canvas may stand in the graphics process. */
const AS_WITH_A_CARD = ["gl=angle", "angle=swiftshader"]
  .map((use) => `--use-${use}`)
  .concat("--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-gpu-rasterization");

beforeAll(async () => {
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), JSON.stringify({ codeDrawings: true }));
  const project = join(home, "project");
  mkdirSync(project);
  writeFileSync(join(project, "CLAUDE.md"), "# Smoke test\n");
  const args = [root, "--no-sandbox", ...(isMac ? [] : AS_WITH_A_CARD), "--dir", project];
  app = await electron.launch({ args, cwd: root, env, timeout: 60_000 });
}, 90_000);

afterAll(() => app?.close());

it("ends a drawing that fills the graphics process or slows the window, and leaves one that moves beside it", async () => {
  const page = await app.firstWindow();
  const open = await surfaceOpener(page);
  const gl = `<p id="got"></p><script>
got.textContent = [..."webgl webgl2 experimental-webgl webgpu".split(" ").flatMap((type) =>
  [document.createElement("canvas"), new OffscreenCanvas(9, 9)].map((c) => { try { return c.getContext(type); } catch { return null; } })),
  navigator.gpu].filter(Boolean).length + " ways";
</script>`;
  const drawing = await open("gl", `sandbox label="GL" """\n${gl}\n"""`);
  await expect.poll(() => drawing.locator("#got").textContent()).toBe("0 ways");

  const canvases = `<script>const held = [];
setInterval(() => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 4096, height: 4096 });
  canvas.getContext("2d").fillRect(0, 0, 4096, 4096);
  held.push(canvas);
}, 200)</script>`;
  const blur = `<style>i { position: absolute; inset: 0; backdrop-filter: blur(30px); animation: a 1s infinite alternate }
@keyframes a { to { transform: translateX(9px) } }</style><p style="height:600px">Blur</p>
<script>for (let i = 0; i < 80; i++) document.body.append(document.createElement("i"))</script>`;
  const moves = `<style>p { animation: a 1s infinite alternate } @keyframes a { to { transform: translateX(9px) } }</style><p>Moves</p>`;
  const surfaces = Object.entries({ Canvases: canvases, Blur: blur, Moves: moves }).map(
    ([label, html]) => `sandbox label="${label}" """\n${html}\n"""`,
  );
  await open("graphics", surfaces.join("\n"));
  // Playwright gives a page up once one of its frames has crashed, so main asks it from here on.
  const ask = (script: string) =>
    app.evaluate(({ BrowserWindow }, code) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === "app://kladler/");
      return main?.webContents.executeJavaScript(code);
    }, script);
  const graphicsMegabytes = () =>
    app.evaluate(({ app }) => {
      const graphics = app.getAppMetrics().find(({ type }) => type === "GPU");
      return (graphics?.memory.workingSetSize ?? 0) / 1024;
    });
  const said = () => ask("[...document.querySelectorAll('figure [role=alert]')].map((e) => e.textContent)");
  const memory = expect.stringContaining("more than 400 MB of memory");
  await expect.poll(said, { timeout: 15_000 }).toEqual([memory]);
  expect(await graphicsMegabytes()).toBeLessThan(600);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.focus());
  await expect
    .poll(said, { timeout: 30_000 })
    .toEqual([memory, expect.stringContaining("slowed the whole window down")]);
  // The first surface's drawing is kept too, unseen.
  expect(await ask("[...document.querySelectorAll('iframe')].map((f) => f.title)")).toEqual(["GL", "Moves"]);
}, 60_000);
