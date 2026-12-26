import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import { exampleFor, lookOf, type Show } from "../../src/shared/example.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";
import { pickMore } from "../visual/more.js";
import { smokeHome } from "./smoke-app.js";

/** The Tour's example in the built app (decision 1750): that it plays, and that nothing gets out of it. */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
let app: ElectronApplication;
let page: Page;

/** What reached the outside, by any way. */
const heard: string[] = [];
const http = createServer((req, res) => {
  heard.push(`${req.method} ${req.url}`);
  res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("ok");
}).on("upgrade", (req, socket) => {
  heard.push(`upgrade ${req.url}`);
  socket.destroy();
});

const look = { ...lookOf(DEFAULT_SETTINGS), accent: "teal", density: "compact", textSize: "large" } as const;
const show: Show = {
  type: "show",
  feature: "the-queue",
  step: 0,
  pace: "skip",
  look,
  keys: { ...DEFAULT_KEYS, leader: "," },
};

/** Puts an example in the window, as the Tour does, and answers once it has said something. */
async function open(place = exampleFor({ protocol: "app:", hostname: "kladler", port: "" }), asked: Show = show) {
  // String scripts: tests typecheck without the DOM lib.
  await page.evaluate(`{
    document.getElementById("example")?.remove();
    window.answers = [];
    const frame = document.createElement("iframe");
    Object.assign(frame, { id: "example", title: "Example", src: ${JSON.stringify(place.src)} });
    frame.style.cssText = "position:fixed;top:40px;right:0;width:1100px;height:760px;z-index:9999;border:0";
    frame.onload = () => frame.contentWindow.postMessage(${JSON.stringify(asked)}, ${JSON.stringify(place.origin)});
    window.onmessage = (e) => e.source === frame.contentWindow && answers.push([e.origin, e.data]);
    document.body.append(frame);
  }`);
  await expect.poll(() => page.evaluate("answers.length"), { timeout: 15_000 }).toBeGreaterThan(0);
  const frame = page.frames().find((f) => f.url() === place.src);
  if (!frame) throw new Error("The example has no frame");
  return { place, frame, box: page.frameLocator("#example") };
}

/** Runs `code` in the example without counting as the user being there, as every check by Playwright does. */
const alone = (code: string): Promise<unknown> =>
  app.evaluate(({ BrowserWindow }, script) => {
    const frames = BrowserWindow.getAllWindows().flatMap((w) => w.webContents.mainFrame.framesInSubtree);
    return frames.find((f) => f.url.startsWith("example:"))?.executeJavaScript(script, false);
  }, code);

const kept = () => page.evaluate("JSON.stringify({ ...localStorage })");
const typed = () => page.evaluate("mine.value");

beforeAll(async () => {
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), JSON.stringify({ reduceMotion: "on", textSize: "large" }));
  const project = join(home, "project");
  mkdirSync(project);
  app = await electron.launch({ args: [root, "--no-sandbox", "--dir", project], cwd: root, env, timeout: 60_000 });
  page = await app.firstWindow();
  page.setDefaultTimeout(5000);
  await page.locator(".kd-session").first().waitFor();
  // Every message main gets from here on, by the address of the frame that sent it.
  await app.evaluate(({ ipcMain }) => {
    type Listener = (e: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown;
    const { _invokeHandlers: handlers } = ipcMain as unknown as { _invokeHandlers: Map<string, Listener> };
    const senders: string[] = [];
    Object.assign(globalThis, { senders, handlers: new Map(handlers) });
    for (const [channel, answer] of handlers)
      handlers.set(channel, (e, ...args) => {
        senders.push(e.senderFrame?.url ?? "none");
        return answer(e, ...args);
      });
    for (const channel of ipcMain.eventNames())
      ipcMain.prependListener(String(channel), (e) => senders.push(e.senderFrame?.url ?? "none"));
  });
  await page.reload();
  await page.locator(".kd-session").first().waitFor();
}, 90_000);

afterAll(async () => {
  await app?.close();
  http.close();
});

describe("the Tour's example", () => {
  it("starts the app on example data, in an origin and a process of its own, looking as the window does", async () => {
    const { place, frame, box } = await open();
    expect(await page.evaluate("answers")).toEqual([[place.origin, { type: "there", feature: "the-queue", step: 0 }]]);
    await box.getByText("Refund emails").first().waitFor();
    expect(await frame.evaluate("origin")).toBe(place.origin);
    const processes = await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === "app://kladler/");
      return main?.webContents.mainFrame.framesInSubtree.map((f) => f.osProcessId);
    });
    expect(new Set(processes).size).toBe(2);

    const drawn = `(() => {
      const css = getComputedStyle(document.documentElement);
      return [css.getPropertyValue("--zoom"), css.getPropertyValue("--accent") === css.getPropertyValue("--accent-teal"),
        css.getPropertyValue("--density") === css.getPropertyValue("--density-compact")];
    })()`;
    expect(await frame.evaluate(drawn)).toEqual(["1.15", true, true]);
    // Main zooms every frame with the window, and reduces motion in them.
    expect(await frame.evaluate("devicePixelRatio")).toBeCloseTo(Number(await page.evaluate("devicePixelRatio")));
    const reduced = "matchMedia('(prefers-reduced-motion: reduce)').matches";
    await expect.poll(() => frame.evaluate(reduced)).toBe(true);
  });

  it("shows in the Tour, on a feature's page, plays its demonstration, and takes the keyboard from no one", async () => {
    await page.evaluate('document.getElementById("example")?.remove()');
    await pickMore(page, "Tour");
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page
      .getByRole("button", { name: /^Needs you/ })
      .last()
      .click();
    await page.getByRole("button", { name: "Undo an answer" }).click();
    // By the Tour's own word: a look into the frame would count as the user going there.
    const at = (step: string) => page.locator(`.kd-tour-example:has([aria-busy="false"]):has-text("${step}")`);
    await at("1 of 3").waitFor({ timeout: 15_000 });
    await page.keyboard.press("ArrowRight");
    await at("2 of 3").waitFor();
    await page.keyboard.press("ArrowRight");
    await at("3 of 3").waitFor();
    expect(await page.evaluate("document.activeElement.textContent")).toMatch(/^Undo an answer/);
    await page.keyboard.press("Escape");
    await page.locator(".kd-tour").waitFor({ state: "detached" });
  });

  it("answers to the keys as they are bound in the window", async () => {
    const { box } = await open();
    await box.getByText("Docs screenshots").first().click();
    await page.keyboard.press(",");
    await box.locator(".kd-leader").waitFor();
  });

  it("loads the build's fonts, views and workers from its own scheme", async () => {
    const { frame, box } = await open();
    const fonts = "document.fonts.ready.then((all) => [...all].some((f) => f.status === 'loaded'))";
    expect(await frame.evaluate(fonts)).toBe(true);
    await box
      .getByRole("button", { name: /^Review/ })
      .first()
      .click();
    // Only the worker colours code.
    await box.locator('.kd-code[data-kind="keyword"]').first().waitFor();
  });

  it("changes nothing the window keeps while it is resized, sorted and answered in, and starts empty again", async () => {
    const before = await kept();
    const { place, frame, box } = await open();
    await box.getByRole("separator", { name: /^Resize sidebar/ }).focus();
    await page.keyboard.press("ArrowRight");
    await box.getByRole("button", { name: /^Sort/ }).click();
    await box.getByRole("menuitemradio", { name: /^Recent/ }).click();
    await box
      .getByRole("button", { name: /^Needs you/ })
      .first()
      .click();
    await page.keyboard.press("1");
    await page.keyboard.press("Enter");
    // It did keep what was done in it, in a place of its own.
    const its = Object.keys(JSON.parse(await frame.evaluate("JSON.stringify(localStorage)")));
    expect(its).toEqual(expect.arrayContaining(["moonvane.workspaceSort", "moonvane.size.sidebar"]));
    await frame.evaluate("localStorage.setItem('mark', 'mine')");
    expect(await kept()).toBe(before);

    // The same address again, which the Tour never asks for: the one before took what it kept with it.
    const again = await open(place);
    expect(await again.frame.evaluate("localStorage.getItem('mark')")).toBeNull();
    const next = await open();
    expect(await next.frame.evaluate("localStorage.getItem('mark')")).toBeNull();
  });

  it("changes its own settings and never yours, and keeps them when the Tour says how the window looks", async () => {
    const file = join(profileDir, "settings.json");
    const drawn =
      "[document.documentElement.style.colorScheme, getComputedStyle(document.body).backgroundColor].join()";
    const yours = async () => [readFileSync(file, "utf8"), await page.evaluate(drawn)];
    const before = await yours();
    // It picks Latte, then Mocha, then goes back to Latte with the moon.
    const picks = { ...show, feature: "light-or-dark", step: 4 };
    const { place, frame } = await open(undefined, picks);
    expect(await page.evaluate("answers")).toEqual([
      [place.origin, { type: "there", feature: picks.feature, step: 4 }],
    ]);
    expect(await frame.evaluate("document.documentElement.style.colorScheme")).toBe("light");
    expect(await yours()).toEqual(before);

    const dark = { ...picks, look: { ...look, theme: "mocha" } };
    await page.evaluate(
      `document.getElementById("example").contentWindow.postMessage(${JSON.stringify(dark)}, ${JSON.stringify(place.origin)})`,
    );
    await expect.poll(() => page.evaluate("answers.length")).toBe(2);
    expect(await frame.evaluate("document.documentElement.style.colorScheme")).toBe("light");
  });

  it.each([
    ["phone-notifications", 3],
    ["write-from-the-phone", 3],
    ["send-feedback", 3],
  ])("plays %s, which needs a network or a picture of the window, without either", async (feature, step) => {
    const { place } = await open(undefined, { ...show, feature, step });
    expect(await page.evaluate("answers")).toEqual([[place.origin, { type: "there", feature, step }]]);
  });

  it("takes the keyboard only when you press in it, and gives it back on your Esc and no other", async () => {
    await page.evaluate(`{
      document.body.insertAdjacentHTML("beforeend", '<input id="mine" style="position:fixed;bottom:0;z-index:9999">');
      mine.focus();
    }`);
    const typing = page.keyboard.type("not the example's", { delay: 30 });
    const { box } = await open();
    await typing;
    expect(await typed()).toBe("not the example's");
    await alone("document.querySelector('button').focus()");
    expect(await page.evaluate("document.activeElement.id")).toBe("mine");
    await page.keyboard.type("!");
    expect(await typed()).toBe("not the example's!");

    await box
      .getByRole("button", { name: /^Needs you/ })
      .first()
      .click();
    await page.keyboard.type("j");
    expect(await typed()).toBe("not the example's!");
    await alone("dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
    expect(await page.evaluate("document.activeElement.id")).toBe("example");
    await page.keyboard.press("Escape");
    await expect.poll(() => page.evaluate("document.activeElement.id")).not.toBe("example");
    await page.evaluate("window.keys = []; addEventListener('keydown', (e) => keys.push(e.key), true)");
    await page.keyboard.press("F2");
    expect(await page.evaluate("keys")).toEqual(["F2"]);
    await page.evaluate("mine.remove()");
  });

  it("gets nothing, sends nothing and goes nowhere, not even after a press", async () => {
    await app.evaluate(({ clipboard, session, shell }) => {
      const done: string[] = [];
      Object.assign(globalThis, { done });
      shell.openExternal = async (url) => void done.push(`opened ${url}`);
      session.defaultSession.on("will-download", (_e, item) => done.push(`downloaded ${item.getFilename()}`));
      clipboard.writeText("the user's");
    });
    const { frame, box } = await open();
    // The drawing that tries every way out, without the page around its script. Its form is tried below: an example may
    // have them, and sending one ends it as any navigation does.
    const hostile = readFileSync(join(import.meta.dirname, "hostile-drawing.html"), "utf8");
    const [, script = ""] = /<script>(.*)<\/script>/s.exec(hostile) ?? [];
    const outside = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    const links = `<div style="position:fixed;top:0;left:0;z-index:99999">
      <button id="press">Press</button><a id="link" href="${outside}/link">Link</a>
      <a id="tab" href="${outside}/tab" target="_blank">Tab</a></div>`;
    await frame.evaluate(`document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(links)})`);
    await frame.evaluate(
      script
        .replace(/^ +form: .*$/m, "")
        .replaceAll("{http}", outside)
        .replace(/\{(tcp|udp)\}/g, "9")
        .concat("window.refused = refused;"),
    );
    // What is its own it has: a place to keep things, which no one else reads, and the example's bridge.
    const own = ["a bridge of its own", "local storage", "session storage", "database", "caches", "file system"];
    const got = Object.keys(await frame.evaluate("first"));
    expect(got.filter((name) => !own.includes(name))).toEqual([]);
    expect(await frame.evaluate("tryFrames()")).toEqual({});
    const byPolicy =
      "background.png beacon events fetch font.woff2 import.css module.js picture.png script.js sheet.css video.mp4 xhr";
    expect(await frame.evaluate("[...refused]")).toEqual(expect.arrayContaining(byPolicy.split(" ")));
    for (const secret of ["parent.moonvane", "parent.localStorage", "parent.document", "top.location.href"])
      expect(await frame.evaluate(`(() => { try { ${secret}; return "read"; } catch (e) { return e.name; } })()`)).toBe(
        "SecurityError",
      );

    await box.locator("#press").click();
    expect(await frame.evaluate("afterPress")).toEqual({});
    await box.locator("#tab").click();
    await box.locator("#tab").click({ button: "middle" });
    expect(page.frames().filter((f) => f.url().startsWith("example:"))).toEqual([frame]);
    await box.locator("#link").click();
    const send = `document.body.appendChild(Object.assign(document.createElement("form"), { action: "${outside}/form" }))`;
    const go = (to: string) => `location.href = ${JSON.stringify(to)}`;
    const ways = [`${outside}/to`, "app://kladler/", "app://kladler/panel.html", "drawing://d/?page=x"].map(go);
    for (const way of [...ways, `${send}.submit()`]) {
      const example = await open();
      // The frame may be gone before it has answered.
      await example.frame.evaluate(`setTimeout(() => { ${way} })`);
      await page.waitForTimeout(300);
      // The frames that the example before had inside it can be reported gone a moment late.
      await expect
        .poll(() => page.frames().map((f) => f.url()))
        .toEqual(["app://kladler/", expect.stringMatching(/^example:|^chrome-error:/)]);
    }
    await page.waitForTimeout(500);
    expect(heard).toEqual([]);
    const main = await app.evaluate(async ({ clipboard }) => ({
      done: (globalThis as unknown as { done: string[] }).done,
      clipboard: await clipboard.readText(),
    }));
    expect(main).toEqual({ done: [], clipboard: "the user's" });
  }, 60_000);

  it("can't be framed by a drawing or an example, and can't frame the app's page", async () => {
    const { frame } = await open();
    const inside = `new Promise((done) => {
      const f = document.createElement("iframe");
      f.onload = () => { try { done(f.contentWindow.location.href); } catch (e) { done(e.name); } };
      f.src = "app://kladler/";
      document.body.append(f);
    })`;
    // Chromium's own page for a refused address, which is of another origin.
    expect(await frame.evaluate(inside)).toBe("SecurityError");
    const addresses = page.frames().map((f) => f.url());
    expect(addresses.filter((url) => url.startsWith("app:"))).toEqual(["app://kladler/"]);
  });

  it("leaves no mark of what is done in it: only what you use yourself is noticed, by its id and the day", async () => {
    const file = join(profileDir, "tour.json");
    const tried = (): Record<string, string> => JSON.parse(readFileSync(file, "utf8")).tried;
    // The Tour played this one above, and closing the Tour made its list known.
    expect(Object.keys(tried())).not.toContain("undo-an-answer");
    const { box } = await open();
    await box.getByText("Refund emails").first().click();
    await box.getByRole("button", { name: "More", exact: true }).click();
    await box.getByRole("menuitem", { name: /^History/ }).click();
    await page.evaluate("document.getElementById('example').remove()");
    expect(Object.keys(tried())).not.toContain("history");

    await page.locator(".kd-window-main").click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("my own words");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: /^History/ }).click();
    await expect.poll(tried).toMatchObject({ palette: expect.any(String), history: expect.any(String) });
    const { known, ...rest } = JSON.parse(readFileSync(file, "utf8"));
    expect(Object.keys(rest)).toEqual(["tried"]);
    for (const id of [...known, ...Object.keys(rest.tried)]) expect(id).toMatch(/^[a-z0-9-]+$/);
    for (const day of Object.values(rest.tried)) expect(day).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it("has no way to main: it sent nothing all along, and every channel refuses it and any other frame", async () => {
    await open();
    // A blank frame has the page's own origin, and still isn't the page.
    await page.evaluate("document.body.append(Object.assign(document.createElement('iframe'), { id: 'blank' }))");
    const { senders, answered } = await app.evaluate(async ({ BrowserWindow }) => {
      type Listener = (e: unknown) => unknown;
      const { senders, handlers } = globalThis as unknown as { senders: string[]; handlers: Map<string, Listener> };
      const sender = BrowserWindow.getAllWindows().find(
        (w) => w.webContents.getURL() === "app://kladler/",
      )?.webContents;
      const frames = sender?.mainFrame.framesInSubtree.filter((f) => f !== sender.mainFrame) ?? [];
      const ask = async (channel: string, answer: Listener, senderFrame: (typeof frames)[number]) =>
        Promise.resolve({ sender, senderFrame })
          .then(answer)
          .then(
            () => [`${channel} for ${senderFrame.url}`],
            () => [],
          );
      const asked = frames.flatMap((frame) => [...handlers].map(([channel, answer]) => ask(channel, answer, frame)));
      return { senders, answered: { asked: asked.length, of: handlers.size, by: (await Promise.all(asked)).flat() } };
    });
    // The channels that answer nobody: what they do shows in what they send back, and in main's log.
    const sent = await app.evaluate(({ BrowserWindow, ipcMain }) => {
      const sent: unknown[] = [];
      const sender = { postMessage: (...args: unknown[]) => sent.push(args) };
      const all = BrowserWindow.getAllWindows().flatMap((w) => w.webContents.mainFrame.framesInSubtree);
      const channels = ipcMain.eventNames().filter((name) => name !== "error");
      for (const senderFrame of all.filter((f) => f.parent))
        for (const channel of channels) ipcMain.emit(String(channel), { sender, senderFrame }, "/");
      return sent;
    });
    expect(senders).toContain("app://kladler/");
    expect(senders.filter((url) => url !== "app://kladler/" && url !== "app://kladler/panel.html")).toEqual([]);
    expect(answered.of).toBeGreaterThan(150);
    expect(answered).toEqual({ asked: 2 * answered.of, of: answered.of, by: [] });
    // The page's word that it gets no port: one for each frame refused.
    expect(sent.length).toBeGreaterThan(1);
    for (const said of sent) expect(said).toEqual(["session:port", { sessionId: "/" }]);
    const log = readFileSync(join(profileDir, "logs", "main.log"), "utf8");
    const listening = await app.evaluate(({ ipcMain }) => ipcMain.eventNames().map(String));
    for (const channel of listening.filter((name) => name !== "error" && name !== "session:connect"))
      expect(log).toMatch(new RegExp(`refused ${channel} from example:`));
    expect(log).toMatch(/refused a port to session \/ for example:/);
  });
});
