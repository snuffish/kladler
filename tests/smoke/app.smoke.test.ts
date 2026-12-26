import { execFileSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isMac, smokeHome, surfaceOpener } from "./smoke-app.js";

/**
 * Starts the built app (`npm run build`) the way a person does, under a throwaway HOME with a
 * placeholder token: no prompt is sent, so the token is never checked. CI runs it under xvfb.
 */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
let app: ElectronApplication;
let warmSessionMs = 0;
let multiSessionBytes = 0;
const oldProfileDir = isMac
  ? join(home, "Library", "Application Support", "Klådler")
  : join(home, ".config", "kladler");
const profileDisplay = isMac ? "~/Library/Application Support/MoonVane" : "~/.config/moonvane";
const logsSuffix = isMac ? /\/Library\/Logs\/MoonVane$/ : /\/\.config\/moonvane\/logs$/;

beforeAll(async () => {
  // A profile Klådler left, which the first launch moves to MoonVane's folder (decision 0038).
  mkdirSync(oldProfileDir, { recursive: true });
  writeFileSync(join(oldProfileDir, "from-kladler.txt"), "kept");
  const project = join(home, "project");
  mkdirSync(project);
  // Project settings, so the session's first card asks whether to trust them (a bare folder asks nothing).
  writeFileSync(join(project, "CLAUDE.md"), "# Smoke test\n");
  app = await electron.launch({
    args: [root, "--no-sandbox", "--dir", project],
    cwd: root,
    env,
    timeout: 60_000,
  });
}, 90_000);

afterAll(async () => {
  await app?.close();
});

/** Opens Settings from the application menu, in the window it already has. */
async function openSettings(): Promise<Page> {
  const page = await app.firstWindow();
  const windows = app.windows().length;
  await app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu()?.items.flatMap((item) => item.submenu?.items ?? []) ?? [];
    items.find((i) => i.label === "Settings…")?.click();
  });
  await page.getByRole("navigation", { name: "Settings sections" }).waitFor();
  expect(app.windows()).toHaveLength(windows);
  return page;
}

const closeSettings = (page: Page) => page.getByRole("button", { name: "Back to your sessions" }).click();

describe("the built app", () => {
  it("opens one window on MoonVane's renderer, which shows the native session view", async () => {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    expect(page.url()).toBe("app://kladler/");
    expect(await page.title()).toBe("MoonVane");
    await expect
      .poll(() => page.evaluate("document.querySelector('#root')?.childElementCount ?? 0"))
      .toBeGreaterThan(0);
  }, 60_000);

  it("shows MoonVane's native session view with its chat column", async () => {
    const page = await app.firstWindow();
    await expect
      .poll(() => page.evaluate("!!document.querySelector('.kd-session-view .kd-column .kd-chat')"))
      .toBe(true);
  }, 30_000);

  it("runs sessions in a utility process of its own", async () => {
    const utilities = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .filter((m) => m.type === "Utility")
        .map((m) => m.name),
    );
    expect(utilities).toContain("moonvane session");
  });

  it("gives the renderer page no Node: no require, no process", async () => {
    const page = await app.firstWindow();
    // A string script: tests typecheck without the DOM lib.
    expect(await page.evaluate("[typeof require, typeof process, typeof module]")).toEqual([
      "undefined",
      "undefined",
      "undefined",
    ]);
  });

  it("lets nothing in the window reach the network, by the ways no content policy covers", async () => {
    const page = await app.firstWindow();
    const heard: string[] = [];
    const udp = createSocket("udp4").on("message", () => heard.push("STUN over UDP"));
    udp.bind(0, "127.0.0.1");
    const tcp = createServer((socket) => {
      heard.push("TURN over TCP");
      socket.destroy();
    }).listen(0, "127.0.0.1");
    await Promise.all([once(udp, "listening"), once(tcp, "listening")]);
    const { port } = tcp.address() as AddressInfo;
    const netLog = join(home, "net-log.json");
    await app.evaluate(({ session }, path) => session.defaultSession.netLog.startLogging(path), netLog);

    // A string script: tests typecheck without the DOM lib.
    await page.evaluate(`(async () => {
      const link = document.createElement("link");
      document.head.append(Object.assign(link, { rel: "dns-prefetch", href: "https://prefetched.way-out.test" }));
      const secret = { username: "u", credential: "c" };
      const servers = [
        { urls: "stun:127.0.0.1:${udp.address().port}" },
        { urls: "stun:stun.way-out.test:3478" },
        { urls: "turn:127.0.0.1:${port}?transport=tcp", ...secret },
        { urls: "turn:turn.way-out.test:3478?transport=tcp", ...secret },
      ];
      for (const server of servers) {
        const peer = new RTCPeerConnection({ iceServers: [server], iceTransportPolicy: server.credential ? "relay" : "all" });
        peer.createDataChannel("x");
        await peer.setLocalDescription(await peer.createOffer());
      }
      await new Promise((r) => setTimeout(r, 3000));
    })()`);

    // The spelling dictionaries still come from here; whether the name resolves is up to the machine.
    await app.evaluate(({ session }) => session.defaultSession.resolveHost("spelling.gvt1.com").catch(() => null));
    await app.evaluate(({ session }) => session.defaultSession.netLog.stopLogging());
    udp.close();
    tcp.close();
    const net = readFileSync(netLog, "utf8");
    expect(net).toContain("spelling.gvt1.com");
    const asked = [...net.matchAll(/"(?:host|qname)":"([^"]*way-out\.test[^"]*)"/g)];
    expect(asked.map(([, name]) => name)).toEqual([]);
    expect(heard).toEqual([]);
  });

  it("runs a drawing with code in a sealed frame of its own process, and only while the setting is on", async () => {
    const page = await app.firstWindow();
    const open = await surfaceOpener(page);
    const show = (id: string) =>
      open(
        id,
        `sandbox label="Sim ${id}" """
<p id="said"></p>
<svg viewBox="0 0 100 60" style="display:block;width:100%"></svg>
<script>said.textContent = [typeof require, origin, moonvane.reducedMotion, "needsYou" in moonvane].join(" ")</script>
"""
sandbox label="Another" "<p>Beside it</p>"`,
      );
    await show("off");
    await page.getByText("Drawings with code are off.").first().waitFor();
    expect(await page.locator("iframe").count()).toBe(0);

    const file = join(profileDir, "settings.json");
    const flip = async () => {
      const settings = await openSettings();
      await settings.getByRole("button", { name: "Sessions", exact: true }).click();
      await settings.getByRole("switch", { name: "Drawings with code" }).click();
      await closeSettings(settings);
    };
    await flip();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"codeDrawings": true');

    const drawing = await show("on");
    await drawing.getByText("undefined null false false").waitFor();
    // As tall as a picture that is as wide as the frame, with no scrollbar beside it.
    const root = "document.documentElement";
    const fits = `innerHeight > 200 && ${root}.clientWidth === innerWidth && ${root}.scrollHeight === innerHeight`;
    await expect.poll(() => drawing.locator("html").evaluate(fits)).toBe(true);
    const processes = await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === "app://kladler/");
      const frames = main?.webContents.mainFrame.framesInSubtree ?? [];
      return frames.map((f) => f.osProcessId);
    });
    // The window's own, and one for each of two drawings on two surfaces: the first stays in the page, unseen.
    expect(new Set(processes).size).toBe(5);
    await flip();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"codeDrawings": false');
    // Off counts at once, for what is shown and what is kept unseen, and Turn on in a drawing's place is the setting.
    await expect.poll(() => page.locator("iframe").count()).toBe(0);
    await page.getByRole("button", { name: "Turn on" }).first().click();
    await drawing.getByText("undefined null false false").waitFor();
    // One in a tab behind starts only as it is shown: unseen, its page would measure itself as nothing wide.
    expect(await page.locator("iframe").count()).toBe(2);
    await page.getByRole("tab", { name: /Code/ }).first().click();
    await expect.poll(() => page.locator("iframe").count()).toBe(4);
    expect(readFileSync(file, "utf8")).toContain('"codeDrawings": true');
    await flip();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"codeDrawings": false');
    // Neither a surface nor its frames were ever the session's, so they leave with the page.
    await page.reload();
  }, 60_000);

  it("gives the renderer page its session over a port from main, not a WebSocket, also after a reload", async () => {
    const page = await app.firstWindow();
    const sockets: string[] = [];
    page.on("websocket", (ws) => sockets.push(ws.url()));
    // Listens beside the page's own socket: the first thing the session sends any tab is its hello.
    await page.addInitScript(`addEventListener("message", (e) => {
      if (e.data?.type !== "moonvane:session-port" || !e.data.port) return;
      e.data.port.addEventListener("message", (m) => (window.sessionFirst ??= JSON.parse(m.data).type));
    })`);
    await page.reload();
    await expect.poll(() => page.evaluate("window.sessionFirst"), { timeout: 15_000 }).toBe("hello");
    expect(sockets).toEqual([]);
  });

  it("gives the page the Needs you queue: the queue now first, and an answer to a gone card", async () => {
    const page = await app.firstWindow();
    // A string script: tests typecheck without the DOM lib. A new session's first card asks whether to trust the folder's settings.
    const got = await page.evaluate(`new Promise((resolve) => {
      const off = window.moonvane.needsYou.onQueue(async (queue) => {
        off();
        const answered = await window.moonvane.needsYou.answer("nowhere", { type: "answer", id: "gone", answer: { decision: "allow" } });
        resolve({ queue, answered });
      });
    })`);
    const { queue, answered } = got as {
      queue: { sessionId: string; card: { id: string; kind: string } }[];
      answered: boolean;
    };
    expect(queue.map((w) => w.card.kind)).toEqual(["trust"]);
    expect(answered).toBe(false);
    await expect(page.evaluate(`window.moonvane.needsYou.answer("s", { type: "nonsense" })`)).rejects.toThrow(
      /can't read/,
    );
  });

  it("holds ⌥⌘J for the whole system, and opens the waiting card in Needs you on it", async () => {
    const page = await app.firstWindow();
    expect(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered("Alt+CommandOrControl+J"))).toBe(
      true,
    );
    // The key itself can't be pressed from here; main's handler sends this once the window is forward.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL() === "app://kladler/")
        ?.webContents.send("needs-you:jump", null),
    );
    await page.getByRole("heading", { name: "Needs you" }).waitFor();
    await page.getByRole("region", { name: "Load this folder's settings?" }).waitFor();
  });

  it("keeps the menu-bar answer panel ready, showing the waiting card, and lets only the panel open the window", async () => {
    const panel = app.windows().find((w) => w.url() === "app://kladler/panel.html");
    expect(panel).toBeDefined();
    if (!panel) throw new Error("No panel window");
    const panelErrors: string[] = [];
    panel.on("pageerror", (err) => panelErrors.push(err.message));
    await panel.getByRole("region", { name: "Load this folder's settings?" }).waitFor();
    expect(await panel.evaluate("[typeof require, typeof process, typeof window.moonvane.needsYou.answer]")).toEqual([
      "undefined",
      "undefined",
      "function",
    ]);
    await panel.getByRole("button", { name: "Open MoonVane" }).click();
    const page = await app.firstWindow();
    await page.getByRole("heading", { name: "Needs you" }).waitFor();
    await expect(page.evaluate("window.moonvane.needsYou.open(null)")).rejects.toThrow(/refused opening the window/);
    expect(panelErrors).toEqual([]);
  });

  it("lists the sessions to the page, starts another one in the shared host process and stops it", async () => {
    const page = await app.firstWindow();
    const list = () => page.evaluate("new Promise((r) => { const off = moonvane.sessions((l) => { off(); r(l); }); })");
    expect(await list()).toMatchObject([{ id: "1", cwd: join(home, "project"), state: "running" }]);
    const other = join(home, "other");
    mkdirSync(other);
    // Main starts Claude only in a folder it handed the page: here, the one the picker returns.
    await expect(page.evaluate(`moonvane.start(${JSON.stringify(other)})`)).rejects.toThrow(
      /isn't a folder you picked, dropped or worked in/,
    );
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, other);
    expect(await page.evaluate("moonvane.pickFolder()")).toBe(other);
    // The mode is checked where it enters main: home never offers bypassPermissions.
    await expect(page.evaluate(`moonvane.start(${JSON.stringify(other)}, "bypassPermissions")`)).rejects.toThrow(
      /must be one of/,
    );
    const t0 = performance.now();
    expect(await page.evaluate(`moonvane.start(${JSON.stringify(other)}, "plan")`)).toBe("2");
    warmSessionMs = performance.now() - t0;
    process.stdout.write(`Second session start (warm pool): ${Math.round(warmSessionMs)} ms\n`);
    const processes = () =>
      app.evaluate(({ app }) => app.getAppMetrics().filter((m) => m.name === "moonvane session").length);
    expect(await processes()).toBe(1);
    expect(await list()).toMatchObject([
      { id: "1", state: "running" },
      { id: "2", state: "running" },
    ]);
    // Measure two-session shared pool RSS while both sessions are live.
    const twoSessionKib = await app.evaluate(({ app }) =>
      Math.max(
        ...app
          .getAppMetrics()
          .filter((m) => m.name === "moonvane session")
          .map((m) => m.memory.workingSetSize),
      ),
    );
    multiSessionBytes = twoSessionKib * 1024;
    expect(multiSessionBytes).toBeGreaterThan(0);
    process.stdout.write(`Two-session pool memory: ${Math.round(multiSessionBytes / 1_000_000)} MB\n`);
    // Workspaces split/move: move session 2 beside session 1 in a row split, resize, even, then move back to its own row.
    const workspaces = () =>
      page.evaluate("new Promise((r) => { const off = moonvane.workspaces.on((w) => { off(); r(w); }); })");
    try {
      const beforeWs = (await workspaces()) as { id: string; root: { kind: string; id: string } }[];
      const pane1 = beforeWs[0]?.root.id;
      if (!pane1) throw new Error("Expected workspace 1 root pane");
      await page.evaluate(`moonvane.workspaces.move("2", { pane: ${JSON.stringify(pane1)}, zone: "right" })`);
      await page.keyboard.press("ControlOrMeta+1");
      await expect.poll(() => page.evaluate("document.querySelectorAll('.kd-workspace-pane').length")).toBe(2);
      const splitWs = (await workspaces()) as { id: string; root: { kind: string; id: string; dir?: string } }[];
      expect(splitWs).toHaveLength(1);
      expect(splitWs[0]?.root.kind).toBe("split");
      expect(splitWs[0]?.root.dir).toBe("row");
      const splitId = splitWs[0]?.root.id;
      const rowId = splitWs[0]?.id;
      if (splitId && rowId) {
        await page.evaluate(`moonvane.workspaces.resize(${JSON.stringify(splitId)}, 0.4)`);
        await page.evaluate(`moonvane.workspaces.even(${JSON.stringify(rowId)})`);
      }
      await page.evaluate(`moonvane.workspaces.move("2", "own")`);
      await expect.poll(async () => ((await workspaces()) as unknown[]).length).toBe(2);
    } finally {
      await page.evaluate(`moonvane.stop("2")`);
    }
    expect(await list()).toMatchObject([
      { state: "running" },
      { id: "2", state: "stopped", exitCode: expect.any(Number) },
    ]);
    expect(await processes()).toBe(1);
    await page.evaluate(`moonvane.archive("2")`);
    await page.evaluate(`moonvane.rename("1", "Fix the login")`);
    expect(await list()).toMatchObject([{ id: "1", title: "Fix the login" }]);
    expect(await list()).toHaveLength(1);
  }, 60_000);

  it("submits the first prompt from home to the new session over its MessagePort", async () => {
    const page = await app.firstWindow();
    const promptDir = join(home, "first-prompt-check");
    mkdirSync(promptDir);
    // Project settings hold agent startup at the trust card so SessionHub stays alive without a real claude binary.
    writeFileSync(join(promptDir, "CLAUDE.md"), "# First prompt smoke\n");
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, promptDir);
    const list = () =>
      page.evaluate("new Promise((r) => { const off = moonvane.sessions((l) => { off(); r(l); }); })") as Promise<
        { id: string; cwd: string; state: string }[]
      >;
    const before = new Set((await list()).map((s) => s.id));

    await page.evaluate(`(() => {
      const wire = [];
      window.__firstPromptWire = wire;
      const origPost = MessagePort.prototype.postMessage;
      window.__restorePost = () => { MessagePort.prototype.postMessage = origPost; };
      const ports = new WeakMap();
      MessagePort.prototype.postMessage = function(msg) {
        const sid = ports.get(this);
        if (sid && typeof msg === "string") wire.push({ dir: "out", sid, msg: JSON.parse(msg) });
        return origPost.apply(this, arguments);
      };
      const onPort = (e) => {
        if (e.data?.type !== "moonvane:session-port" || !e.data.port || typeof e.data.sessionId !== "string") return;
        const sid = e.data.sessionId;
        ports.set(e.data.port, sid);
        e.data.port.addEventListener("message", (m) => {
          if (typeof m.data === "string") wire.push({ dir: "in", sid, msg: JSON.parse(m.data) });
        });
      };
      window.__removePortWatch = () => window.removeEventListener("message", onPort);
      window.addEventListener("message", onPort);
    })()`);

    let createdId: string | null = null;
    try {
      await page.getByRole("button", { name: /^New session/ }).click();
      const start = page.getByRole("region", { name: "New session" });
      await start.waitFor();
      await start.locator(".kd-home-folder").click();
      await page.getByRole("menuitem", { name: /^Choose another folder/ }).click();
      await start.getByRole("heading", { name: "What’s next in first-prompt-check?" }).waitFor();
      await start.getByRole("textbox", { name: "Message Claude" }).fill("Smoke test first prompt");
      await start.getByRole("button", { name: /^Send/ }).click();
      await start.waitFor({ state: "detached" });

      await expect
        .poll(async () => {
          const added = (await list()).find((s) => !before.has(s.id));
          createdId = added?.id ?? null;
          return added?.state ?? null;
        })
        .toBe("running");

      // The first prompt must survive the async MessagePort handshake and flush right after hello.
      await expect
        .poll(
          () =>
            page.evaluate(
              `(window.__firstPromptWire ?? []).filter((e) => e.sid === ${JSON.stringify(createdId)}).map((e) => e.dir + ":" + e.msg.type + (e.msg.text ? ":" + e.msg.text : ""))`,
            ),
          { timeout: 15_000 },
        )
        .toEqual(expect.arrayContaining(["in:hello", "out:send:Smoke test first prompt"]));

      const events = (await page.evaluate(
        `(window.__firstPromptWire ?? []).filter((e) => e.sid === ${JSON.stringify(createdId)})`,
      )) as { dir: string; msg: { type: string; text?: string } }[];
      const helloAt = events.findIndex((e) => e.dir === "in" && e.msg.type === "hello");
      const sendAt = events.findIndex(
        (e) => e.dir === "out" && e.msg.type === "send" && e.msg.text === "Smoke test first prompt",
      );
      expect(helloAt).toBeGreaterThanOrEqual(0);
      expect(sendAt).toBeGreaterThan(helloAt);
      expect(events.some((e) => e.dir === "in" && e.msg.type === "error")).toBe(false);
    } finally {
      await page.evaluate("window.__restorePost?.(); window.__removePortWatch?.();");
      if (createdId) await page.evaluate(`moonvane.archive(${JSON.stringify(createdId)})`);
    }
  }, 60_000);

  it("opens a clicked link in the browser, and refuses one opened unasked", async () => {
    const page = await app.firstWindow();
    const link = "https://example.com/smoke-clicked";
    const unasked = "https://example.com/smoke-unasked";
    // Nothing really opens: main's shell records what it was asked to open.
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Object.assign(globalThis, { opened });
      shell.openExternal = async (url: string) => {
        opened.push(url);
      };
    });
    const opened = () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);
    await page.keyboard.press("ControlOrMeta+1");
    await page.evaluate(`(() => {
      const a = document.createElement("a");
      a.id = "smoke-link";
      a.href = ${JSON.stringify(link)};
      a.target = "_blank";
      a.textContent = "Open the docs";
      a.style.cssText = "position:fixed;top:60px;left:60px;z-index:99999;font-size:24px;";
      document.body.append(a);
    })()`);
    try {
      const anchor = page.locator("#smoke-link");
      await anchor.waitFor();
      const box = await anchor.boundingBox();
      if (!box) throw new Error("The link has no position on the page");
      // A real press at the link's place on the page, which main sees only through before-mouse-event.
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect.poll(opened).toEqual([link]);
      // No press: the page opens a tab by itself.
      await page.evaluate(`window.open(${JSON.stringify(unasked)})`);
      const logs = await app.evaluate(({ app }) => app.getPath("logs"));
      await expect
        .poll(() => readFileSync(join(logs, "main.log"), "utf8"))
        .toContain(`didn't open ${unasked}: no click or key press asked for it`);
      expect(await opened()).toEqual([link]);
    } finally {
      await page.evaluate(`document.getElementById("smoke-link")?.remove()`);
    }
  }, 60_000);

  it("gives the page the system's folder picker and the folders Claude Code worked in", async () => {
    const page = await app.firstWindow();
    // A real picker would wait for a person: answer as if they chose a folder.
    await app.evaluate(
      ({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
      },
      join(home, "picked"),
    );
    expect(await page.evaluate("moonvane.pickFolder()")).toBe(join(home, "picked"));
    // This profile's Claude Code has no history yet.
    expect(await page.evaluate("moonvane.recentFolders()")).toEqual([]);
  });

  it("lists History with surface counts, loading @moonvane/core's history module from its build", async () => {
    const page = await app.firstWindow();
    // This profile's Claude Code has no history yet; a missing core build would reject here.
    expect(await page.evaluate("moonvane.history.list()")).toEqual([]);
    expect(await page.evaluate("moonvane.history.screens()")).toEqual([]);
    expect(await page.evaluate("moonvane.history.decisions()")).toEqual([]);
  });

  it("previews only a past session's id, refusing a path", async () => {
    const page = await app.firstWindow();
    await expect(page.evaluate(`moonvane.history.preview("../../etc/passwd")`)).rejects.toThrow(/not a session id/);
    await expect(page.evaluate("moonvane.history.preview(42)")).rejects.toThrow(/must be a string/);
  });

  it("archives a past session in MoonVane's settings, by its id only", async () => {
    const page = await app.firstWindow();
    const id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21";
    await expect(page.evaluate(`moonvane.history.archive("../x", true)`)).rejects.toThrow(/past session's id/);
    expect(await page.evaluate(`moonvane.history.archive("${id}", true)`)).toEqual([id]);
    const file = join(profileDir, "settings.json");
    expect(JSON.parse(readFileSync(file, "utf8")).archivedSessions).toEqual([id]);
    expect(await page.evaluate(`moonvane.history.archive("${id}", false)`)).toEqual([]);
    expect(await page.evaluate("moonvane.history.archived()")).toEqual([]);
  });

  it("answers the Review tab's diff over the bridge, with git's own error for a folder outside git", async () => {
    const page = await app.firstWindow();
    await expect(page.evaluate(`window.moonvane.review.diff("1", "session")`)).rejects.toThrow(/not a git repository/);
    await expect(page.evaluate(`window.moonvane.review.diff("1", "everything")`)).rejects.toThrow(/can't read/);
  });

  it("renders a real git diff in the Review tab without errors", async () => {
    const page = await app.firstWindow();
    const errors: string[] = [];
    const onError = (err: Error) => errors.push(err.message);
    page.on("pageerror", onError);
    const repo = join(home, "git-repo");
    mkdirSync(repo);
    execFileSync("git", ["init"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "smoke@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Smoke"], { cwd: repo });
    writeFileSync(join(repo, "hello.txt"), "line one\n");
    execFileSync("git", ["add", "hello.txt"], { cwd: repo });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repo });
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, repo);
    expect(await page.evaluate("moonvane.pickFolder()")).toBe(repo);
    const id = (await page.evaluate(`moonvane.start(${JSON.stringify(repo)}, "plan")`)) as string;
    try {
      // Wait for Reviews' start snapshot of the clean commit before modifying hello.txt.
      await expect
        .poll(() => page.evaluate(`window.moonvane.review.diff(${JSON.stringify(id)}, "session")`))
        .toEqual([]);
      writeFileSync(join(repo, "hello.txt"), "line one\nline two\n");
      await page
        .locator(".kd-sidebar")
        .getByRole("button", { name: /git-repo/ })
        .click({ timeout: 5_000 });
      await page.getByRole("button", { name: /^Review/ }).click({ timeout: 5_000 });
      await page.getByRole("region", { name: "Review changes" }).waitFor({ timeout: 5_000 });
      await page.getByRole("article", { name: "hello.txt" }).waitFor({ timeout: 5_000 });
      await page.getByText("line two").waitFor({ timeout: 5_000 });
      expect(errors).toEqual([]);
      await page.locator(".kd-crumb-back").click({ timeout: 5_000 });
    } finally {
      page.off("pageerror", onError);
      await page.evaluate(`moonvane.stop(${JSON.stringify(id)})`);
      await page.evaluate(`moonvane.archive(${JSON.stringify(id)})`);
    }
  }, 30_000);

  it("runs a plan, renders its Plan pane, and reads a handoff without errors", async () => {
    const page = await app.firstWindow();
    const errors: string[] = [];
    const onError = (err: Error) => errors.push(err.message);
    page.on("pageerror", onError);
    const planRepo = join(home, "plan-repo");
    mkdirSync(join(planRepo, "docs", "handoffs", "smoke-plan"), { recursive: true });
    writeFileSync(
      join(planRepo, "docs", "plan.md"),
      "# Smoke Plan\n\n## Phase 1: Setup\n\n- [ ] Step one\n\n## Phase 2: Build\n\n- [ ] Step two\n",
    );
    const handoffFile = join(planRepo, "docs", "handoffs", "smoke-plan", "1-to-2.md");
    writeFileSync(
      handoffFile,
      [
        "# Handoff 1 → 2 · Smoke Plan",
        "",
        "## Goal of the plan",
        "",
        "Verify plans and handoffs in smoke tests.",
        "",
        "## Done in this phase",
        "",
        "Created the initial fixture.",
        "",
        "## Decisions and why",
        "",
        "- None",
        "",
        "## What didn't work",
        "",
        "- None",
        "",
        "## Next steps",
        "",
        "- Run phase 2",
        "",
        "## Read first",
        "",
        "- docs/plan.md",
        "",
        "## Open questions",
        "",
        "- None",
        "",
        "## Checks (MoonVane)",
        "",
        "- Branch: main",
        "- Last commit: none",
        "- Uncommitted: none",
        "- Tokens used: unknown",
        "- Tests: none",
        "- Pull request: none",
        "",
      ].join("\n"),
    );
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, planRepo);
    expect(await page.evaluate("moonvane.pickFolder()")).toBe(planRepo);
    const run = (await page.evaluate(`moonvane.plan.run(${JSON.stringify(planRepo)}, "plan")`)) as {
      id: string;
      message: string;
    };
    try {
      expect(run.id).toBeTruthy();
      // Until the row has the plan's name it is called after its folder, which its path line says too.
      await page.locator(".kd-sidebar").getByText("plan-repo").first().click({ timeout: 5_000 });
      await page.getByRole("button", { name: /^Smoke Plan Phase 1\/2/ }).waitFor({ timeout: 5_000 });
      await page.getByRole("region", { name: "Plan pane" }).getByText("Setup").waitFor({ timeout: 5_000 });
      // Main refuses to read arbitrary handoff paths it didn't write or start from.
      await expect(page.evaluate(`moonvane.handoff.read(${JSON.stringify(handoffFile)})`)).rejects.toThrow(
        /reads only handoffs it wrote or started from/,
      );
      // Opening Review from the title bar, over the Plan pane, switches cleanly without page errors.
      await page.getByRole("button", { name: /^Review/ }).click({ timeout: 5_000 });
      await page.getByRole("region", { name: "Review changes" }).waitFor({ timeout: 5_000 });
      await page.locator(".kd-crumb-back").click({ timeout: 5_000 });
      expect(errors).toEqual([]);
    } finally {
      page.off("pageerror", onError);
      await page.evaluate(`moonvane.stop(${JSON.stringify(run.id)})`);
      await page.evaluate(`moonvane.archive(${JSON.stringify(run.id)})`);
    }
  }, 30_000);

  it("posts a review only for a pull request in the inbox", async () => {
    const page = await app.firstWindow();
    const pull = `{ organization: "shop", repositoryId: "r1", id: 7 }`;
    await expect(page.evaluate(`moonvane.pulls.post(${pull}, [], [], "approve", {})`)).rejects.toThrow(
      /isn't in the inbox/,
    );
  });

  it("opens Settings from the menu, saves the theme to settings.json and applies it to the app", async () => {
    const page = await app.firstWindow();
    // A rule from the CLI, for the Permissions section to list and remove.
    const claude = join(home, ".claude", "settings.json");
    writeFileSync(claude, JSON.stringify({ permissions: { allow: ["Bash(npm test)"] } }));
    // A past session in another folder, so Projects lists it; the session's own folder keeps its trusted settings.
    const project = join(home, "past-project");
    mkdirSync(project);
    const transcripts = join(home, ".claude", "projects", project.replace(/[/.]/g, "-"));
    const past = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a22";
    mkdirSync(transcripts, { recursive: true });
    writeFileSync(
      join(transcripts, `${past}.jsonl`),
      `${JSON.stringify({
        type: "user",
        message: { role: "user", content: "hello" },
        cwd: project,
        sessionId: past,
        timestamp: new Date().toISOString(),
        uuid: "11111111-1d2a-4e5f-8a6b-7c8d9e0f1a22",
        parentUuid: null,
      })}\n`,
    );
    const settings = await openSettings();
    await settings.getByRole("heading", { name: "General" }).waitFor();
    // The file each section saves to, as the boards name it: the home folder shown as ~.
    await settings.getByText(`Saved as you change · ${profileDisplay}/settings.json`).waitFor();
    // Launch at login reads the system; a development build refuses to register the bare Electron binary.
    await settings.getByRole("switch", { name: "Launch at login" }).click();
    await settings
      .getByRole("alert")
      .getByText(/only in the installed app/)
      .waitFor();
    expect(existsSync(join(home, ".config", "autostart"))).toBe(false);
    // Open at launch: home, even with sessions to bring back.
    await settings.getByRole("radiogroup", { name: "Open at launch" }).getByText("Home", { exact: true }).click();
    const file = join(profileDir, "settings.json");
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"openAt": "home"');
    await settings.getByRole("button", { name: "Appearance", exact: true }).click();
    await settings.getByRole("radiogroup", { name: "Theme" }).getByText("Latte", { exact: true }).click();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"theme": "latte"');
    // The file is on disk once the rename lands, but main sets the theme only when its event loop gets back to the
    // save, and app.evaluate can run before that: wait for the theme, don't read it once.
    await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe("light");
    await expect.poll(() => page.evaluate("matchMedia('(prefers-color-scheme: dark)').matches")).toBe(false);
    // Text size scales every window, the main one too.
    await settings.getByText("Large", { exact: true }).click();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"textSize": "large"');
    // The working spinner reaches the main window as an attribute its Sparks follow.
    await settings.getByRole("combobox", { name: "Working spinner" }).selectOption("turn");
    await expect.poll(() => page.evaluate("document.documentElement.dataset.workingSpinner")).toBe("turn");
    expect(
      new Set(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().map((w) => w.webContents.getZoomFactor()),
        ),
      ),
    ).toEqual(new Set([1.15]));
    // A custom size: any whole percent, typed into the box, on every window.
    await settings.getByText("Custom", { exact: true }).click();
    const percent = settings.getByRole("spinbutton", { name: "Custom text size in percent" });
    await percent.fill("120");
    await percent.press("Enter");
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"textSize": 120');
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor()))
      .toBe(1.2);
    await settings.getByText("Large", { exact: true }).click();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"textSize": "large"');
    // Reduce motion On stills the main window too.
    await settings.getByRole("radiogroup", { name: "Reduce motion" }).getByText("On", { exact: true }).click();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"reduceMotion": "on"');
    await expect.poll(() => page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")).toBe(true);
    // Density: Compact tightens the main window's spacing; Comfortable gives it back.
    const density = () =>
      page.evaluate("Number(getComputedStyle(document.documentElement).getPropertyValue('--density'))");
    await settings.getByText("Compact", { exact: true }).click();
    await expect.poll(density).toBe(0.75);
    await settings.getByText("Comfortable", { exact: true }).click();
    await expect.poll(density).toBe(1);
    // Code font: System swaps the bundled mono font for the system's own in the main window.
    const mono = () => page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--font-mono')");
    await settings.getByRole("radiogroup", { name: "Code font" }).getByText("System", { exact: true }).click();
    await expect.poll(mono).not.toContain("JetBrains Mono");
    await settings.getByText("JetBrains Mono", { exact: true }).click();
    await expect.poll(mono).toContain("JetBrains Mono");
    // Accent: Teal recolours the main window's primary fill; Mauve gives it back.
    const primary = () => page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--primary')");
    const mauve = await primary();
    await settings.getByTitle("Teal").click();
    await expect.poll(primary).not.toBe(mauve);
    await settings.getByTitle("Mauve").click();
    await expect.poll(primary).toBe(mauve);
    // Claude Code's defaults go to Claude Code's own file, not MoonVane's.
    await settings.getByRole("button", { name: "Sessions", exact: true }).click();
    await settings.getByText("Plan", { exact: true }).click();
    await expect.poll(() => readFileSync(claude, "utf8")).toContain('"defaultMode": "plan"');
    expect(readFileSync(file, "utf8")).not.toContain("defaultMode");
    // The session menu's Reset reads the same mode back from Claude Code's file.
    expect(await page.evaluate(`moonvane.claudeDefaultMode(${JSON.stringify(join(home, "project"))})`)).toBe("plan");
    await settings.getByRole("button", { name: "Permissions", exact: true }).click();
    await settings.getByRole("button", { name: "Remove Bash(npm test)" }).click();
    await expect
      .poll(() => JSON.parse(readFileSync(claude, "utf8")).permissions)
      .toEqual({ allow: [], defaultMode: "plan" });
    // Projects reads Claude Code's history in main, for the main window's page too.
    expect(JSON.stringify(await page.evaluate("moonvane.settings.projects()"))).toContain("past-project");
    await settings.getByRole("button", { name: "Projects", exact: true }).click();
    await settings.getByText(/^Projects · \d+$/).waitFor();
    // A project's own mode goes to its local file; the window can't name a folder that isn't a project.
    await expect(settings.evaluate(`moonvane.settings.setProject("${home}", "model", "opus")`)).rejects.toThrow(
      /not one of your projects/,
    );
    await settings.getByRole("button", { name: "Change past-project" }).click();
    await settings.getByRole("radiogroup", { name: "Permission mode" }).getByText("Accept edits").click();
    const local = join(project, ".claude", "settings.local.json");
    await expect.poll(() => existsSync(local) && readFileSync(local, "utf8")).toContain('"defaultMode": "acceptEdits"');
    await settings.getByText("Accept edits in .claude/settings.local.json").waitFor();
    // Keyboard › off lets go of ⌥⌘J for other apps; on takes it back.
    const held = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered("Alt+CommandOrControl+J"));
    await settings.getByRole("button", { name: "Keyboard", exact: true }).click();
    const jump = settings.getByRole("switch", { name: "Next waiting card from any app" });
    await jump.click();
    await expect.poll(held).toBe(false);
    expect(readFileSync(file, "utf8")).toContain('"systemJump": false');
    await jump.click();
    await expect.poll(held).toBe(true);
    // Needs you & alerts: the trust card waits, so the badge counts it until the badge is turned off.
    await settings.getByRole("button", { name: "Needs you & alerts", exact: true }).click();
    const badge = () => app.evaluate(({ app }) => app.getBadgeCount());
    const before = await badge();
    expect(before).toBeGreaterThan(0);
    const dockBadge = settings.getByRole("switch", { name: "Badge on the app icon" });
    await dockBadge.click();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"dockBadge": false');
    await expect.poll(badge).toBe(0);
    await dockBadge.click();
    await expect.poll(badge).toBe(before);
    // The bounce is its own pick now, kept apart from the badge. Only a Mac has a Dock.
    const bounce = settings.getByText("Until seen", { exact: true });
    if (isMac) {
      await bounce.click();
      await expect.poll(() => readFileSync(file, "utf8")).toContain('"dockBounce": "until-seen"');
    } else expect(await bounce.count()).toBe(0);
    // Advanced copies the same diagnostics as Help's menu.
    await app.evaluate(({ clipboard }) => clipboard.writeText(""));
    await settings.getByRole("button", { name: "Advanced", exact: true }).click();
    await settings.getByRole("button", { name: "Copy diagnostics", exact: true }).click();
    await settings.getByText("Copied to the clipboard.").waitFor();
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain("MoonVane");
    await closeSettings(settings);
  }, 30_000);

  it("switches light or dark from the title bar, saved as Settings' theme", async () => {
    const page = (await app.windows()).find((w) => w.url() === "app://kladler/");
    if (!page) throw new Error("No main window");
    const file = join(profileDir, "settings.json");
    const flip = page.getByRole("button", { name: "Switch light or dark" });
    await flip.click();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"theme": "mocha"');
    // Main writes the file before it applies the theme, so the theme can lag the file by a moment.
    await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe("dark");
    await flip.click();
    await expect.poll(() => readFileSync(file, "utf8")).toContain('"theme": "latte"');
  });

  it("opens Settings at the palette's row, and goes back on Esc", async () => {
    const page = await app.firstWindow();
    const ask = async (row: string) => {
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByRole("dialog").getByRole("combobox").fill(row);
      await page.keyboard.press("Enter");
    };
    const search = page.getByRole("searchbox", { name: "Search settings" });
    await ask("Permission mode");
    await expect.poll(() => search.inputValue()).toBe("Permission mode");
    await ask("Working spinner");
    await expect.poll(() => search.inputValue()).toBe("Working spinner");
    await page.getByRole("heading", { level: 1 }).first().click();
    await page.keyboard.press("Escape");
    await page.locator(".kd-session-view").waitFor();
    await search.waitFor({ state: "detached" });
  });

  it("takes the keys of keys.json as it is saved, in the window, in the menu and for every app", async () => {
    const page = await app.firstWindow();
    const file = join(profileDir, "keys.json");
    const held = () =>
      app.evaluate(({ globalShortcut, Menu }) => {
        const items = Menu.getApplicationMenu()?.items.flatMap((item) => item.submenu?.items ?? []) ?? [];
        return {
          settings: items.find((i) => i.label === "Settings…")?.accelerator,
          before: globalShortcut.isRegistered("Alt+CommandOrControl+J"),
          now: globalShortcut.isRegistered("Alt+CommandOrControl+U"),
        };
      });
    const palette = page.getByRole("dialog").getByRole("combobox");
    const search = () => page.getByRole("button", { name: /^Search sessions/ }).textContent();
    const keys = { "window.settings": "F8", "window.nextCardAnywhere": "Mod+Alt+U", "window.palette": "Mod+Shift+U" };
    writeFileSync(file, JSON.stringify(keys));
    await expect.poll(held).toEqual({ settings: "F8", before: false, now: true });
    await expect.poll(search).toMatch(/U$/);
    await page.keyboard.press("ControlOrMeta+k");
    expect(await palette.count()).toBe(0);
    await page.keyboard.press("ControlOrMeta+Shift+U");
    await palette.waitFor();
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "detached" });
    // A window made now has them from the start, before main sends any.
    await page.reload();
    await expect.poll(search).toMatch(/U$/);
    writeFileSync(file, "{}");
    await expect.poll(held).toEqual({ settings: "CommandOrControl+,", before: true, now: false });
    await expect.poll(search).toMatch(/K$/);
    await page.keyboard.press("ControlOrMeta+k");
    await palette.waitFor();
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "detached" });
  });

  it("keeps its profile in its own folder, not loose in the parent config dir", async () => {
    expect(await app.evaluate(({ app }) => app.getPath("userData"))).toBe(profileDir);
    if (!isMac) expect(readdirSync(join(home, ".config"))).toEqual(["moonvane"]);
    expect(existsSync(oldProfileDir)).toBe(false);
    expect(readFileSync(join(profileDir, "from-kladler.txt"), "utf8")).toBe("kept");
    expect(readdirSync(profileDir)).toContain("Local Storage");
  });

  it("writes a main log and one log per session, and offers Help › Reveal logs", async () => {
    const logs = await app.evaluate(({ app }) => app.getPath("logs"));
    expect(logs).toMatch(logsSuffix);
    expect(readFileSync(join(logs, "main.log"), "utf8")).toMatch(/ info MoonVane [\d.]+ started /);
    expect(readFileSync(join(logs, "main.log"), "utf8")).toContain(`Moved ${oldProfileDir} to ${profileDir}`);
    expect(readFileSync(join(logs, "session-1.log"), "utf8")).toContain(" info MoonVane session host ready in ");
    const help = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()
        ?.items.find((item) => item.role === "help")
        ?.submenu?.items.map((item) => item.label),
    );
    expect(help).toEqual(["Tour", "", "Reveal logs", "Copy diagnostics", "", "Send feedback…"]);
  });

  it("copies diagnostics with the versions, the sessions and the end of main's log", async () => {
    await app.evaluate(({ clipboard, Menu }) => {
      clipboard.writeText("");
      Menu.getApplicationMenu()
        ?.items.find((item) => item.role === "help")
        ?.submenu?.items.find((item) => item.label === "Copy diagnostics")
        ?.click();
    });
    const copied = () => app.evaluate(({ clipboard }) => clipboard.readText());
    await expect.poll(copied).toMatch(/^MoonVane [\d.]+\nElectron /);
    const text = await copied();
    expect(text).toContain(`  1 running in ${join(home, "project")}`);
    expect(text).toMatch(/ info MoonVane [\d.]+ started /);
  });

  it("freezes the window for Help › Send feedback and saves a pinned note as a folder, home as ~", async () => {
    const page = await app.firstWindow();
    const sendFeedback = () =>
      app.evaluate(({ Menu }) => {
        Menu.getApplicationMenu()
          ?.items.find((item) => item.role === "help")
          ?.submenu?.items.find((item) => item.label === "Send feedback…")
          ?.click();
      });
    const view = page.getByRole("dialog", { name: "Send feedback" });
    const shot = view.getByRole("img", { name: /the window/i });
    // ⇧⌘F toggles: the second press closes the view instead of stacking another on it.
    await sendFeedback();
    await shot.waitFor();
    await sendFeedback();
    await view.waitFor({ state: "detached" });
    await sendFeedback();
    await shot.waitFor();
    await shot.click({ position: { x: 40, y: 40 } });
    await view.getByRole("textbox", { name: "Note for Pin 1" }).fill("This row");
    await view.getByRole("textbox", { name: "What happened?" }).fill("The row is wrong");
    await view.getByRole("button", { name: /Send feedback/ }).click();
    const feedbackPrefix = profileDisplay.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await page
      .getByText(
        new RegExp(
          `^Feedback saved in ${feedbackPrefix}/feedback/.+, but not filed as an issue: Filing feedback issues is disabled`,
        ),
      )
      .waitFor();
    const dir = join(profileDir, "feedback");
    const [folder] = readdirSync(dir);
    if (!folder) throw new Error("No feedback folder was saved");
    expect(readdirSync(join(dir, folder)).sort()).toEqual(["context.txt", "feedback.md", "screenshot.png"]);
    const md = readFileSync(join(dir, folder, "feedback.md"), "utf8");
    expect(md).toMatch(
      new RegExp(
        `The row is wrong\\n\\nView: .+\\nVersion: MoonVane [\\d.]+, ${process.platform} .+, commit [0-9a-f]+\\n`,
      ),
    );
    expect(md).toMatch(/1\. Pin at \d+, \d+: This row/);
    const context = readFileSync(join(dir, folder, "context.txt"), "utf8");
    expect(context).toContain("  1 running in ~/project");
    expect(context).not.toContain(home);
  }, 30_000);
});

describe("the built app, launched again", () => {
  it("remembers a trusted folder when its card asks to, from the outbox even when the app quits first", async () => {
    const page = await app.firstWindow();
    const held = await page.evaluate(`new Promise((resolve) => {
      const off = window.moonvane.needsYou.onQueue(async (queue) => {
        const trust = queue.find((w) => w.card.kind === "trust");
        if (!trust) return;
        off();
        const answer = { type: "answer", id: trust.card.id, answer: { trusted: true, remember: true } };
        resolve(await window.moonvane.needsYou.hold(trust.sessionId, answer));
      });
    })`);
    expect(held).toBe(8000);
    await app.close();
    const file = join(profileDir, "settings.json");
    expect(JSON.parse(readFileSync(file, "utf8")).trustedFolders).toEqual({
      [join(home, "project")]: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    app = await electron.launch({ args: [root, "--no-sandbox"], cwd: root, env, timeout: 60_000 });
  }, 60_000);

  it("brings back the sessions open when it quit, without asking for a folder", async () => {
    const saved = join(profileDir, "open-sessions.json");
    const before = await app.firstWindow();
    await before.getByRole("navigation").first().waitFor();
    // ⌘− nine times at once, from any size: down to the smallest, which the next launch keeps.
    // Sent as Electron's own input: Playwright's keys go straight to the page, past where main catches these.
    await app.evaluate(
      ({ BrowserWindow }, modifier) => {
        const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === "app://kladler/");
        main?.webContents.focus();
        for (let i = 0; i < 9; i++) {
          main?.webContents.sendInputEvent({ type: "keyDown", keyCode: "-", modifiers: [modifier] });
          main?.webContents.sendInputEvent({ type: "keyUp", keyCode: "-", modifiers: [modifier] });
        }
      },
      isMac ? ("meta" as const) : ("control" as const),
    );
    await expect.poll(() => readFileSync(join(profileDir, "settings.json"), "utf8")).toContain('"textSize": 75');
    await app.close();
    // Quitting stops every session, but the list is the one from before, with the name the session was given, in
    // a workspace of its own.
    expect(JSON.parse(readFileSync(saved, "utf8"))).toMatchObject({
      sessions: [{ cwd: join(home, "project"), mode: null, title: "Fix the login" }],
      workspaces: [{ focus: 0, root: { tabs: [0], active: 0 } }],
    });
    // What this launch applies is written here, so it doesn't hang on the Settings test getting that far.
    const file = join(profileDir, "settings.json");
    const picked = { openAt: "home", reduceMotion: "on" };
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), ...picked }, null, 2));
    const launched = performance.now();
    app = await electron.launch({ args: [root, "--no-sandbox"], cwd: root, env, timeout: 60_000 });
    const page = await app.firstWindow();
    const shown = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => w.webContents.getURL() === "app://kladler/" && w.isVisible()),
      );
    await expect.poll(shown, { timeout: 30_000, interval: 10 }).toBe(true);
    const windowShown = performance.now() - launched;
    const list = () => page.evaluate("new Promise((r) => { const off = moonvane.sessions((l) => { off(); r(l); }); })");
    await expect
      .poll(list, { timeout: 30_000, interval: 10 })
      .toMatchObject([{ id: "1", cwd: join(home, "project"), state: "running", title: "Fix the login" }]);
    const sessionsReady = performance.now() - launched;
    const startup = {
      windowShownMs: Math.round(windowShown),
      sessionsReadyMs: Math.round(sessionsReady),
      warmSessionMs: Math.round(warmSessionMs),
    };
    // Straight to stdout: Vitest hides a passing test's console, and CI's log should show these.
    process.stdout.write(
      `Startup: window shown in ${startup.windowShownMs} ms, resumed sessions ready in ${startup.sessionsReadyMs} ms, warm session in ${startup.warmSessionMs} ms\n`,
    );
    // CI checks these against perf-budgets.json (scripts/startup-budget.ts) and keeps them as the perf artifact.
    mkdirSync(join(root, "dist", "perf"), { recursive: true });
    writeFileSync(join(root, "dist", "perf", "startup.json"), `${JSON.stringify(startup, null, 2)}\n`);
    // The folder was remembered as trusted: its session starts without a trust card.
    const queue = await page.evaluate(
      "new Promise((r) => { const off = moonvane.needsYou.onQueue((q) => { off(); r(q); }); })",
    );
    expect(queue).toEqual([]);
    // Open at launch is Home: it shows though a session came back.
    await page.getByRole("region", { name: "New session" }).waitFor();
    // A window made at launch takes the zoom the last one was left at.
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor()))
      .toBe(0.75);
    await expect.poll(() => page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")).toBe(true);
  }, 90_000);

  it("measures the memory of main, the window and each session once the sessions are back and idle", async () => {
    // vc's host is a utilityProcess, so Electron's metrics cover it too; a working set is in KiB, resident on Linux.
    const kib = await app.evaluate(({ app, BrowserWindow }) => {
      const metrics = app.getAppMetrics();
      const of = (pid: number | undefined) => metrics.find((m) => m.pid === pid)?.memory.workingSetSize ?? 0;
      const window = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === "app://kladler/");
      return {
        main: of(process.pid),
        renderer: of(window?.webContents.getOSProcessId()),
        sessions: metrics.filter((m) => m.name === "moonvane session").map((m) => m.memory.workingSetSize),
      };
    });
    expect(kib.sessions).toHaveLength(1);
    const memory = {
      mainBytes: kib.main * 1024,
      rendererBytes: kib.renderer * 1024,
      perSessionBytes: Math.max(...kib.sessions) * 1024,
      multiSessionBytes,
    };
    expect(Object.values(memory).every((bytes) => bytes > 0)).toBe(true);
    const mb = (bytes: number) => Math.round(bytes / 1_000_000);
    process.stdout.write(
      `Memory: main ${mb(memory.mainBytes)} MB, window ${mb(memory.rendererBytes)} MB, session ${mb(memory.perSessionBytes)} MB, two sessions ${mb(memory.multiSessionBytes)} MB\n`,
    );
    // CI checks these against perf-budgets.json (scripts/memory-budget.ts) and keeps them as the perf artifact.
    writeFileSync(join(root, "dist", "perf", "memory.json"), `${JSON.stringify(memory, null, 2)}\n`);
  });

  it("forgets a trusted folder from Settings › Permissions", async () => {
    const settings = await openSettings();
    await settings.getByRole("button", { name: "Permissions", exact: true }).click();
    await settings.getByRole("button", { name: `Forget ${join(home, "project")}` }).click();
    const file = join(profileDir, "settings.json");
    await expect.poll(() => JSON.parse(readFileSync(file, "utf8")).trustedFolders).toEqual({});
    await closeSettings(settings);
  }, 30_000);

  // Last: Playwright's own page doesn't come back from a crash, so nothing after this could use it.
  it("draws the window again, with its sessions, when its page's process is killed", async () => {
    const inWindow = (script: string) =>
      app.evaluate(
        ({ BrowserWindow }, js) =>
          BrowserWindow.getAllWindows()
            .find((w) => w.webContents.getURL() === "app://kladler/")
            ?.webContents.executeJavaScript(js),
        script,
      );
    await inWindow("window.before = true");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL() === "app://kladler/")
        ?.webContents.forcefullyCrashRenderer(),
    );
    await expect
      .poll(() => inWindow("[!!window.before, document.body.innerText]").catch(() => null), { timeout: 30_000 })
      .toEqual([false, expect.stringContaining("MoonVane's window stopped and was drawn again")]);
    const logs = await app.evaluate(({ app }) => app.getPath("logs"));
    expect(readFileSync(join(logs, "main.log"), "utf8")).toMatch(
      / error \[\w{6}\] the page of app:\/\/kladler\/ ended: \w+/,
    );
    const list = "new Promise((r) => { const off = moonvane.sessions((l) => { off(); r(l); }); })";
    expect(await inWindow(list)).toMatchObject([{ id: "1", state: "running", title: "Fix the login" }]);
  }, 60_000);
});
