import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLog } from "../../../src/main/app/log.js";
import { DRAWING_CSP, EXAMPLE_CSP, PAGE_CSP, PAGE_ORIGIN, PAGE_URL, PANEL_URL } from "../../../src/main/app/shell.js";
import type { TrayEntry } from "../../../src/main/needs-you/alerts.js";
import {
  appMenuTemplate,
  type ContextMenuEventParams,
  clampPanelPosition,
  type FrameNavigateEvent,
  MainWindows,
  type MenuItemSpec,
  panelAnchor,
  serveDrawingRequest,
  serveExampleRequest,
  servePageRequest,
  type TrayHandle,
  type TrayIconSpec,
  trayIconSpec,
  trayMenuTemplate,
  type WebContentsHandle,
  type WindowCreationOptions,
  type WindowHandle,
  type WindowInputEvent,
  type WindowRect,
} from "../../../src/main/windows/main-windows.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import { KEYS_ARGUMENT, type KeyMap } from "../../../src/shared/key-map.js";

const dirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

interface FakeMenu {
  readonly template: MenuItemSpec[];
}

interface FakeWindow extends WindowHandle {
  readonly options: WindowCreationOptions;
  readonly mainFrame: { url: string; parent: null };
  readonly sent: { channel: string; args: unknown[] }[];
  readonly loadedUrls: string[];
  bounds: WindowRect;
  /** Its page. */
  loading: boolean;
  destroyed: boolean;
  minimized: boolean;
  maximized: boolean;
  fullScreen: boolean;
  visible: boolean;
  focusedCount: number;
  minimizedCount: number;
  maximizedCount: number;
  unmaximizedCount: number;
  closedCount: number;
  restoredCount: number;
  destroyedCount: number;
  position: { x: number; y: number } | null;
  buttonPositions: { x: number; y: number }[];
  windowOpenHandler: ((details: { url: string }) => { action: "deny" }) | null;
  emitWindow(event: "ready-to-show" | "leave-full-screen" | "closed" | "focus" | "blur"): void;
  emitClose(): { defaultPrevented: boolean };
  finishLoad(): void;
  emitContextMenu(params: ContextMenuEventParams): void;
  emitMouse(mouse: WindowInputEvent): void;
  emitInput(input: WindowInputEvent): { defaultPrevented: boolean };
  emitWillNavigate(url: string): { defaultPrevented: boolean };
  emitWillFrameNavigate(event: Omit<FrameNavigateEvent, "preventDefault">): { defaultPrevented: boolean };
  failNextLoad(err: Error): void;
  readonly actions: {
    replaceMisspelling: ReturnType<typeof vi.fn>;
    addWord: ReturnType<typeof vi.fn>;
    cut: ReturnType<typeof vi.fn>;
    copy: ReturnType<typeof vi.fn>;
    paste: ReturnType<typeof vi.fn>;
    selectAll: ReturnType<typeof vi.fn>;
    copyImageAt: ReturnType<typeof vi.fn>;
  };
}

function createFakeWindow(options: WindowCreationOptions): FakeWindow {
  const winOnce = new Map<string, (() => void)[]>();
  const winOn = new Map<string, ((...args: unknown[]) => void)[]>();
  const wcOnce = new Map<string, (() => void)[]>();
  const wcOn = new Map<string, ((...args: unknown[]) => void)[]>();
  const sent: { channel: string; args: unknown[] }[] = [];
  const loadedUrls: string[] = [];
  const mainFrame = { url: PAGE_URL, parent: null };
  let nextLoadError: Error | null = null;

  const actions = {
    replaceMisspelling: vi.fn(),
    addWord: vi.fn(() => true),
    cut: vi.fn(),
    copy: vi.fn(),
    paste: vi.fn(),
    selectAll: vi.fn(),
    copyImageAt: vi.fn(),
  };

  const webContents: WebContentsHandle = {
    mainFrame,
    session: { addWordToSpellCheckerDictionary: actions.addWord },
    isLoadingMainFrame: () => win.loading,
    once(event, listener) {
      const list = wcOnce.get(event) ?? [];
      list.push(listener);
      wcOnce.set(event, list);
      return webContents;
    },
    send(channel, ...args) {
      sent.push({ channel, args });
    },
    setWindowOpenHandler(handler) {
      win.windowOpenHandler = handler;
    },
    on(event: string, listener: (...args: never[]) => void) {
      const list = wcOn.get(event) ?? [];
      list.push(listener as (...args: unknown[]) => void);
      wcOn.set(event, list);
      return webContents;
    },
    replaceMisspelling: actions.replaceMisspelling,
    cut: actions.cut,
    copy: actions.copy,
    paste: actions.paste,
    selectAll: actions.selectAll,
    copyImageAt: actions.copyImageAt,
  };

  const win: FakeWindow = {
    options,
    mainFrame,
    webContents,
    sent,
    loadedUrls,
    bounds: { x: 0, y: 0, width: options.width, height: options.height },
    loading: false,
    destroyed: false,
    minimized: false,
    maximized: false,
    fullScreen: false,
    visible: options.show,
    focusedCount: 0,
    minimizedCount: 0,
    maximizedCount: 0,
    unmaximizedCount: 0,
    closedCount: 0,
    restoredCount: 0,
    destroyedCount: 0,
    position: null,
    buttonPositions: [],
    setWindowButtonPosition: (p) => void win.buttonPositions.push(p),
    windowOpenHandler: null,
    actions,
    failNextLoad(err) {
      nextLoadError = err;
    },
    async loadURL(url) {
      loadedUrls.push(url);
      mainFrame.url = url;
      if (nextLoadError) {
        const err = nextLoadError;
        nextLoadError = null;
        throw err;
      }
    },
    isDestroyed: () => win.destroyed,
    isMinimized: () => win.minimized,
    isMaximized: () => win.maximized,
    isFullScreen: () => win.fullScreen,
    setFullScreen(on) {
      win.fullScreen = on;
    },
    minimize() {
      win.minimized = true;
      win.minimizedCount += 1;
    },
    maximize() {
      win.maximized = true;
      win.maximizedCount += 1;
    },
    unmaximize() {
      win.maximized = false;
      win.unmaximizedCount += 1;
    },
    restore() {
      win.minimized = false;
      win.restoredCount += 1;
    },
    show() {
      win.visible = true;
    },
    hide() {
      win.visible = false;
    },
    focus() {
      win.focusedCount += 1;
    },
    close() {
      win.closedCount += 1;
    },
    destroy() {
      win.destroyed = true;
      win.destroyedCount += 1;
      win.emitWindow("closed");
    },
    getBounds: () => win.bounds,
    setPosition(x, y) {
      win.position = { x, y };
      win.bounds = { ...win.bounds, x, y };
    },
    once(event, listener) {
      const list = winOnce.get(event) ?? [];
      list.push(listener);
      winOnce.set(event, list);
      return win;
    },
    on(event: string, listener: (...args: never[]) => void) {
      const list = winOn.get(event) ?? [];
      list.push(listener as (...args: unknown[]) => void);
      winOn.set(event, list);
      return win;
    },
    emitWindow(event) {
      for (const fn of winOnce.get(event) ?? []) fn();
      winOnce.delete(event);
      for (const fn of winOn.get(event) ?? []) fn();
    },
    emitClose() {
      let defaultPrevented = false;
      const e = {
        preventDefault() {
          defaultPrevented = true;
        },
      };
      for (const fn of winOn.get("close") ?? []) fn(e);
      return { defaultPrevented };
    },
    finishLoad() {
      win.loading = false;
      for (const fn of wcOnce.get("did-finish-load") ?? []) fn();
      wcOnce.delete("did-finish-load");
    },
    emitContextMenu(params) {
      for (const fn of wcOn.get("context-menu") ?? []) fn({}, params);
    },
    emitMouse(mouse) {
      for (const fn of wcOn.get("before-mouse-event") ?? []) fn({}, mouse);
    },
    emitInput(input) {
      let defaultPrevented = false;
      const e = {
        preventDefault() {
          defaultPrevented = true;
        },
      };
      for (const fn of wcOn.get("before-input-event") ?? []) fn(e, input);
      return { defaultPrevented };
    },
    emitWillNavigate(url) {
      let defaultPrevented = false;
      const e = {
        preventDefault() {
          defaultPrevented = true;
        },
      };
      for (const fn of wcOn.get("will-navigate") ?? []) fn(e, url);
      return { defaultPrevented };
    },
    emitWillFrameNavigate(event) {
      let defaultPrevented = false;
      const e: FrameNavigateEvent = {
        ...event,
        preventDefault() {
          defaultPrevented = true;
        },
      };
      for (const fn of wcOn.get("will-frame-navigate") ?? []) fn(e);
      return { defaultPrevented };
    },
  };
  return win;
}

interface FakeTray extends TrayHandle<FakeMenu> {
  readonly icon: TrayIconSpec;
  image: string;
  toolTip: string;
  contextMenu: FakeMenu | null;
  poppedMenus: (FakeMenu | undefined)[];
  bounds: WindowRect;
  destroyed: boolean;
  emit(event: "click" | "right-click"): void;
}

function createFakeTray(icon: TrayIconSpec): FakeTray {
  const listeners = new Map<string, (() => void)[]>();
  const tray: FakeTray = {
    icon,
    image: "",
    toolTip: "",
    contextMenu: null,
    poppedMenus: [],
    bounds: { x: 1000, y: 0, width: 28, height: 24 },
    destroyed: false,
    setImage(path) {
      tray.image = path;
    },
    setToolTip(tip) {
      tray.toolTip = tip;
    },
    setContextMenu(menu) {
      tray.contextMenu = menu;
    },
    popUpContextMenu(menu) {
      tray.poppedMenus.push(menu);
    },
    getBounds: () => tray.bounds,
    on(event, listener) {
      const list = listeners.get(event) ?? [];
      list.push(listener);
      listeners.set(event, list);
      return tray;
    },
    destroy() {
      tray.destroyed = true;
    },
    emit(event) {
      for (const fn of listeners.get(event) ?? []) fn();
    },
  };
  return tray;
}

function createHarness(
  overrides: {
    platform?: NodeJS.Platform;
    quitting?: boolean;
    statusRing?: boolean;
    systemJump?: boolean;
    cursor?: { x: number; y: number };
    workArea?: WindowRect;
    failWindowLoad?: Error;
    openExternalError?: Error;
    keys?: KeyMap;
  } = {},
) {
  const root = tempDir("kladler-main-windows-");
  const logsDir = join(root, "logs");
  mkdirSync(logsDir, { recursive: true });
  const log = openLog(logsDir, "main", 100_000);

  let quitting = overrides.quitting ?? false;
  let mayQuit = true;
  let statusRing = overrides.statusRing ?? false;
  let systemJump = overrides.systemJump ?? true;
  const createdWindows: FakeWindow[] = [];
  const createdTrays: FakeTray[] = [];
  const poppedContextMenus: { menu: FakeMenu; window: FakeWindow }[] = [];
  let appMenu: FakeMenu | null = null;
  let appProtocolHandler: ((request: { readonly url: string }) => Promise<Response>) | null = null;
  const registeredShortcuts = new Map<string, () => void>();
  let registerShortcutReturns = true;

  const onError = vi.fn();
  const onWindowLost = vi.fn();
  const focusApp = vi.fn();
  const quit = vi.fn();
  const setInDock = vi.fn();
  const openExternal = vi.fn(async () => {
    if (overrides.openExternalError) throw overrides.openExternalError;
  });
  const writeClipboard = vi.fn();
  const revealLogs = vi.fn();
  const copyDiagnostics = vi.fn();
  const openFeedback = vi.fn();
  const zoom = vi.fn();
  const onMainWindowFocused = vi.fn();
  const answerFromOutside = vi.fn();
  const refreshTray = vi.fn();
  const onWindowsChanged = vi.fn();

  const windows = new MainWindows<FakeWindow, FakeMenu>({
    platform: overrides.platform ?? "darwin",
    appName: "MoonVane",
    iconsDir: join(root, "assets", "icons"),
    preloads: {
      main: join(root, "dist", "preload", "preload.cjs"),
      panel: join(root, "dist", "preload", "preload-panel.cjs"),
    },
    keys: () => overrides.keys ?? DEFAULT_KEYS,
    jumpChannel: "needs-you:jump",
    isQuitting: () => quitting,
    mayQuit: () => mayQuit,
    quit,
    setInDock,
    statusRingEnabled: () => statusRing,
    systemJumpEnabled: () => systemJump,
    log,
    onError,
    onWindowLost,
    focusApp,
    openExternal,
    writeClipboard,
    revealLogs,
    copyDiagnostics,
    openFeedback,
    zoom,
    registerAppProtocol(handler) {
      appProtocolHandler = handler;
    },
    registerDrawingProtocol: vi.fn(),
    registerExampleProtocol: vi.fn(),
    codeDrawings: () => false,
    watchDrawings: vi.fn(),
    createBrowserWindow(options) {
      const w = createFakeWindow(options);
      if (overrides.failWindowLoad) w.failNextLoad(overrides.failWindowLoad);
      createdWindows.push(w);
      return w;
    },
    createTray(icon) {
      const t = createFakeTray(icon);
      createdTrays.push(t);
      return t;
    },
    menu: {
      build: (template) => ({ template }),
      setApplication: (menu) => {
        appMenu = menu;
      },
      popup: (menu, w) => {
        poppedContextMenus.push({ menu, window: w });
      },
    },
    screen: {
      getCursorScreenPoint: () => overrides.cursor ?? { x: 500, y: 300 },
      getDisplayNearestPoint: () => ({
        workArea: overrides.workArea ?? { x: 0, y: 25, width: 1440, height: 875 },
      }),
    },
    globalShortcut: {
      isRegistered: (acc) => registeredShortcuts.has(acc),
      register: (acc, cb) => {
        if (!registerShortcutReturns) return false;
        registeredShortcuts.set(acc, cb);
        return true;
      },
      unregister: (acc) => void registeredShortcuts.delete(acc),
    },
    alerts: {
      onMainWindowFocused,
      answerFromOutside,
      refreshTray,
    },
    onWindowsChanged,
  });

  return {
    quit,
    setInDock,
    root,
    log,
    windows,
    createdWindows,
    createdTrays,
    poppedContextMenus,
    registeredShortcuts,
    setMayQuit: (v: boolean) => {
      mayQuit = v;
    },
    setQuitting: (v: boolean) => {
      quitting = v;
    },
    setStatusRing: (v: boolean) => {
      statusRing = v;
    },
    setSystemJump: (v: boolean) => {
      systemJump = v;
    },
    setRegisterShortcutReturns: (v: boolean) => {
      registerShortcutReturns = v;
    },
    getAppMenu: () => appMenu,
    getAppProtocolHandler: () => appProtocolHandler,
    onError,
    onWindowLost,
    focusApp,
    openExternal,
    writeClipboard,
    revealLogs,
    copyDiagnostics,
    openFeedback,
    zoom,
    onMainWindowFocused,
    answerFromOutside,
    refreshTray,
    onWindowsChanged,
  };
}

function baseContextParams(overrides: Partial<ContextMenuEventParams> = {}): ContextMenuEventParams {
  return {
    isEditable: false,
    editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
    selectionText: "",
    misspelledWord: "",
    dictionarySuggestions: [],
    linkURL: "",
    mediaType: "none",
    hasImageContents: false,
    frameURL: "app://kladler/",
    x: 0,
    y: 0,
    ...overrides,
  };
}

describe("servePage, servePageRequest, and applyLiveKeyHeader", () => {
  it("serves built HTML and assets with CSP and nosniff, and blocks traversal or unknown routes with 404", async () => {
    const root = tempDir("kladler-webdist-");
    const webDist = join(root, "renderer");
    mkdirSync(join(webDist, "assets", "highlight"), { recursive: true });
    writeFileSync(join(webDist, "index.html"), "<!doctype html><title>MoonVane</title>");
    writeFileSync(join(webDist, "assets", "app.js"), "console.log('ok');");
    writeFileSync(join(webDist, "assets", "highlight", "ts.js"), "export default 1;");
    writeFileSync(join(root, "secret.txt"), "top-secret");
    const log = openLog(join(root, "logs"), "main", 100_000);

    const indexRes = await servePageRequest(webDist, PAGE_URL, log);
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(indexRes.headers.get("Content-Security-Policy")).toBe(PAGE_CSP);
    expect(indexRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await indexRes.text()).toContain("MoonVane");

    const assetRes = await servePageRequest(webDist, `${PAGE_ORIGIN}/assets/highlight/ts.js`, log);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");

    for (const blocked of [
      `${PAGE_ORIGIN}/../secret.txt`,
      `${PAGE_ORIGIN}/assets/../secret.txt`,
      `${PAGE_ORIGIN}/assets/%2e%2e/secret.txt`,
      `${PAGE_ORIGIN}/unknown.html`,
      `${PAGE_ORIGIN}/assets/file.exe`,
      "https://evil.example/",
      "not-a-url",
    ]) {
      const res = await servePageRequest(webDist, blocked, log);
      expect(res.status, `expected 404 for ${blocked}`).toBe(404);
    }
  });

  it("serves a drawing with code under its own policy while they are on, and MoonVane's fonts to it", async () => {
    const webDist = tempDir("kladler-webdist-");
    mkdirSync(join(webDist, "assets"));
    writeFileSync(join(webDist, "assets", "figtree-400-Ab_1.woff2"), "font");
    writeFileSync(join(webDist, "assets", "app.js"), "console.log('ok');");
    const log = openLog(join(webDist, "logs"), "main", 100_000);
    const at = (path: string, on = true) => serveDrawingRequest(webDist, `drawing://d1/${path}`, on, log);

    const page = await at(`?page=${encodeURIComponent("<p>50 % & more</p>")}`);
    expect(await page.text()).toBe("<p>50 % & more</p>");
    expect(page.headers.get("Content-Security-Policy")).toBe(DRAWING_CSP);
    expect(page.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(page.headers.get("Permissions-Policy")).toBe("focus-without-user-activation=(), vertical-scroll=()");
    const off = await at("?page=secret", false);
    expect(off.status).toBe(403);

    const font = await at("font/figtree-400-Ab_1.woff2");
    expect(await font.text()).toBe("font");
    expect(font.headers.get("Access-Control-Allow-Origin")).toBe("*");
    for (const path of ["", "font/app.js", "font/none.woff2", "font/..%2fapp.js", "assets/app.js", "x?page=y"]) {
      expect((await at(path)).status, path).toBe(404);
    }
  });

  it("serves the Tour's example its page and the build's assets, under its own policy, and no other page", async () => {
    const webDist = tempDir("kladler-example-");
    const log = openLog(join(webDist, "logs"), "main", 100_000);
    mkdirSync(join(webDist, "assets"));
    for (const file of ["index.html", "example.html", "assets/a-1.js"]) writeFileSync(join(webDist, file), file);
    const at = (url: string) => serveExampleRequest(webDist, url, log);

    const page = await at("example://x-1/");
    expect(await page.text()).toBe("example.html");
    expect(page.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("Content-Security-Policy")).toBe(EXAMPLE_CSP);
    expect(page.headers.get("Permissions-Policy")).toBe("focus-without-user-activation=()");
    expect(await (await at("example://x-1/assets/a-1.js")).text()).toBe("assets/a-1.js");
    for (const path of [
      "index.html",
      "panel.html",
      "phone.html",
      "example.html",
      "assets/",
      "assets/%2e%2e/index.html",
    ])
      expect((await at(`example://x-1/${path}`)).status, path).toBe(404);
    expect((await at(PAGE_URL)).status).toBe(404);
    expect((await servePageRequest(webDist, `${PAGE_ORIGIN}/example.html`, log)).status).toBe(404);
  });

  it("returns 500 with a logged error id when a mapped built page file cannot be read", async () => {
    const root = tempDir("kladler-missing-webdist-");
    const log = openLog(join(root, "logs"), "main", 100_000);

    const res = await servePageRequest(join(root, "missing"), PAGE_URL, log);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toContain("MoonVane's renderer page could not be read");
    expect(text).toMatch(/Error id [a-f0-9]+/i);
  });
});

describe("main window creation, show/hide/close, jumpTo, and load errors", () => {
  it("creates a sandboxed main window with macOS traffic lights, hides to the menu bar on close, and destroys panel on closed", () => {
    const h = createHarness({ platform: "darwin" });
    const w = h.windows.createWindow(PAGE_URL);
    expect(h.windows.mainWindow).toBe(w);
    expect(w.options).toMatchObject({
      width: 1400,
      height: 900,
      title: "MoonVane",
      show: false,
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 16, y: 12 },
      webPreferences: {
        preload: join(h.root, "dist", "preload", "preload.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        enableBlinkFeatures: "BlockingFocusWithoutUserActivation,ExperimentalPolicies",
      },
    });
    expect(w.loadedUrls).toEqual([PAGE_URL]);
    expect(w.visible).toBe(false);

    w.emitWindow("ready-to-show");
    expect(w.visible).toBe(true);

    w.emitWindow("focus");
    expect(h.onMainWindowFocused).toHaveBeenCalledTimes(1);

    // On macOS while not quitting, closing hides; without the Spark the Dock icon stays as the way back
    expect(w.emitClose().defaultPrevented).toBe(true);
    expect(w.visible).toBe(false);
    expect(h.setInDock).not.toHaveBeenCalled();

    // showWindow restores minimized window, shows, and focuses it
    w.minimized = true;
    h.windows.showWindow();
    expect(w.restoredCount).toBe(1);
    expect(w.visible).toBe(true);
    expect(w.focusedCount).toBe(1);

    // jumpTo steals focus on macOS, shows the window, and sends needs-you:jump
    h.windows.jumpTo("card-42");
    expect(h.focusApp).toHaveBeenCalledTimes(1);
    expect(w.sent).toEqual([{ channel: "needs-you:jump", args: ["card-42"] }]);

    // Once quitting, close proceeds without preventing default
    h.setQuitting(true);
    expect(w.emitClose().defaultPrevented).toBe(false);

    // Closing the main window clears mainWindow and destroys any open panel
    const panel = h.windows.createPanel();
    w.emitWindow("closed");
    expect(h.windows.mainWindow).toBeNull();
    expect(panel.destroyedCount).toBe(1);
    expect(h.windows.panelWindow).toBeNull();
  });

  it("gives a new window the keys as they are bound now, so its first paint shows them", () => {
    const h = createHarness({ keys: { ...DEFAULT_KEYS, "window.palette": "%" } });
    const given = h.windows.createWindow(PAGE_URL).options.webPreferences.additionalArguments?.[0] ?? "";
    expect(given.startsWith(KEYS_ARGUMENT)).toBe(true);
    expect(JSON.parse(decodeURIComponent(given.slice(KEYS_ARGUMENT.length)))).toEqual({
      ...DEFAULT_KEYS,
      "window.palette": "%",
    });
  });

  it("uses a frameless window with a hidden menu bar on Linux, closes normally, and runs window controls", () => {
    const h = createHarness({ platform: "linux" });
    // Safe no-op before a main window exists.
    h.windows.controlMainWindow("minimize");

    const w = h.windows.createWindow(PAGE_URL);
    expect(w.options.frame).toBe(false);
    expect(w.options.autoHideMenuBar).toBe(true);
    expect(w.options.titleBarStyle).toBeUndefined();
    expect(w.options.trafficLightPosition).toBeUndefined();
    // Closing quits here, so it asks first in the window while a session is busy.
    h.setMayQuit(false);
    expect(w.emitClose().defaultPrevented).toBe(true);
    h.setMayQuit(true);
    expect(w.emitClose().defaultPrevented).toBe(false);

    h.windows.controlMainWindow("minimize");
    expect(w.minimizedCount).toBe(1);
    h.windows.controlMainWindow("maximize");
    expect(w.maximizedCount).toBe(1);
    expect(w.maximized).toBe(true);
    h.windows.controlMainWindow("maximize");
    expect(w.unmaximizedCount).toBe(1);
    expect(w.maximized).toBe(false);
    h.windows.controlMainWindow("close");
    expect(w.closedCount).toBe(1);

    h.windows.jumpTo(null);
    expect(h.focusApp).not.toHaveBeenCalled();
    expect(w.sent).toEqual([{ channel: "needs-you:jump", args: [null] }]);

    // Safe no-op once the window is destroyed.
    w.destroy();
    h.windows.controlMainWindow("close");
    expect(w.closedCount).toBe(1);
  });

  it("reports a load failure when the window is alive, and only logs when it was already destroyed", async () => {
    const alive = createHarness({ failWindowLoad: new Error("ERR_FAILED") });
    alive.windows.createWindow(PAGE_URL);
    await Promise.resolve();
    await Promise.resolve();
    expect(alive.onError).toHaveBeenCalledWith("MoonVane's window didn't load", expect.stringContaining("ERR_FAILED"));

    const closing = createHarness();
    const deferred: { reject: (err: Error) => void } = { reject: () => {} };
    const loadPromise = new Promise<void>((_resolve, reject) => {
      deferred.reject = reject;
    });
    const slowWin = createFakeWindow(
      alive.createdWindows[0]?.options ?? createHarness().windows.createWindow(PAGE_URL).options,
    );
    slowWin.loadURL = () => loadPromise;
    const custom = new MainWindows<FakeWindow, FakeMenu>({
      platform: "linux",
      appName: "MoonVane",
      iconsDir: join(closing.root, "icons"),
      preloads: { main: "p1", panel: "p2" },
      keys: () => DEFAULT_KEYS,
      jumpChannel: "needs-you:jump",
      isQuitting: () => false,
      mayQuit: () => true,
      quit: vi.fn(),
      setInDock: vi.fn(),
      statusRingEnabled: () => false,
      systemJumpEnabled: () => false,
      log: closing.log,
      onError: closing.onError,
      onWindowLost: vi.fn(),
      focusApp: vi.fn(),
      openExternal: vi.fn(async () => {}),
      writeClipboard: vi.fn(),
      revealLogs: vi.fn(),
      copyDiagnostics: vi.fn(),
      openFeedback: vi.fn(),
      zoom: vi.fn(),
      registerAppProtocol: vi.fn(),
      registerDrawingProtocol: vi.fn(),
      registerExampleProtocol: vi.fn(),
      codeDrawings: () => false,
      watchDrawings: vi.fn(),
      createBrowserWindow: () => slowWin,
      createTray: (icon) => createFakeTray(icon),
      menu: { build: (template) => ({ template }), setApplication: vi.fn(), popup: vi.fn() },
      screen: {
        getCursorScreenPoint: () => ({ x: 0, y: 0 }),
        getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1000, height: 800 } }),
      },
      globalShortcut: { isRegistered: () => false, register: () => true, unregister: () => undefined },
      alerts: { onMainWindowFocused: vi.fn(), answerFromOutside: vi.fn(), refreshTray: vi.fn() },
    });
    custom.createWindow(PAGE_URL);
    slowWin.destroyed = true;
    deferred.reject(new Error("ERR_ABORTED"));
    await Promise.resolve();
    await Promise.resolve();
    expect(closing.onError).not.toHaveBeenCalled();
  });

  it("draws a page that ended again and says so, but not one that ends again right away", () => {
    vi.useFakeTimers();
    try {
      const h = createHarness();
      const w = h.windows.createWindow(PAGE_URL);
      h.windows.pageEnded(PAGE_URL, "a1b2c3");
      expect(w.loadedUrls).toEqual([PAGE_URL, PAGE_URL]);
      expect(h.onError).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("drawn again"),
        expect.stringContaining("a1b2c3"),
      );

      vi.advanceTimersByTime(5_000);
      h.windows.pageEnded(PAGE_URL, "d4e5f6");
      expect(w.loadedUrls).toHaveLength(2);
      expect(h.onError).toHaveBeenCalledTimes(1);
      expect(h.onWindowLost).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("stopped again"),
        expect.stringContaining("d4e5f6"),
      );

      vi.advanceTimersByTime(3_600_000);
      h.windows.pageEnded(PAGE_URL, "a7b8c9");
      expect(w.loadedUrls).toHaveLength(3);
      expect(h.onWindowLost).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a page that ended as it is while MoonVane quits", () => {
    const h = createHarness({ quitting: true });
    const w = h.windows.createWindow(PAGE_URL);
    h.windows.pageEnded(PAGE_URL, "a1b2c3");
    expect(w.loadedUrls).toEqual([PAGE_URL]);
    expect(h.onError).not.toHaveBeenCalled();
  });
});

describe("openLinksOnPress and context menus", () => {
  it("guards window.open, will-navigate, and will-frame-navigate with user presses and scheme checks", async () => {
    const h = createHarness();
    const w = h.windows.createWindow(PAGE_URL);

    // Without a press, window.open is denied and never opens externally
    expect(w.windowOpenHandler?.({ url: "https://example.com" })).toEqual({ action: "deny" });
    expect(h.openExternal).not.toHaveBeenCalled();

    // Space key does not arm link opening
    w.emitInput({ type: "keyDown", key: " ", isAutoRepeat: false });
    expect(w.windowOpenHandler?.({ url: "https://example.com" })).toEqual({ action: "deny" });
    expect(h.openExternal).not.toHaveBeenCalled();

    // Mouse down arms exactly one external link open
    w.emitMouse({ type: "mouseDown" });
    expect(w.windowOpenHandler?.({ url: "https://example.com/docs" })).toEqual({ action: "deny" });
    expect(h.openExternal).toHaveBeenCalledTimes(1);
    expect(h.openExternal).toHaveBeenLastCalledWith("https://example.com/docs");

    // Second open without a new press is blocked
    expect(w.windowOpenHandler?.({ url: "https://example.com/second" })).toEqual({ action: "deny" });
    expect(h.openExternal).toHaveBeenCalledTimes(1);

    // Non-repeat Enter arms claude: links, while file: is always refused
    w.emitInput({ type: "keyDown", key: "Enter", isAutoRepeat: false });
    w.windowOpenHandler?.({ url: "file:///etc/passwd" });
    expect(h.openExternal).toHaveBeenCalledTimes(1);

    w.emitInput({ type: "keyDown", key: "Enter", isAutoRepeat: false });
    w.windowOpenHandler?.({ url: "claude://session/abc" });
    expect(h.openExternal).toHaveBeenCalledTimes(2);
    expect(h.openExternal).toHaveBeenLastCalledWith("claude://session/abc");

    // will-navigate allows same-origin and blocks off-origin (opening externally only when pressed)
    expect(w.emitWillNavigate(`${PAGE_ORIGIN}/panel.html`).defaultPrevented).toBe(false);
    expect(w.emitWillNavigate("https://evil.example").defaultPrevented).toBe(true);
    expect(h.openExternal).toHaveBeenCalledTimes(2);

    w.emitMouse({ type: "mouseDown" });
    expect(w.emitWillNavigate("https://docs.example/guide").defaultPrevented).toBe(true);
    expect(h.openExternal).toHaveBeenCalledTimes(3);
    expect(h.openExternal).toHaveBeenLastCalledWith("https://docs.example/guide");

    // A drawing with code and the Tour's example open nothing, press or not
    for (const url of ["drawing://d1/?page=x", "example://x-1/"]) {
      const sealed = { url, parent: w.mainFrame };
      w.emitMouse({ type: "mouseDown" });
      const nav = { url: "https://example.com/?secret", isMainFrame: false, frame: sealed, initiator: sealed };
      expect(w.emitWillFrameNavigate(nav).defaultPrevented).toBe(true);
    }
    expect(h.openExternal).toHaveBeenLastCalledWith("https://docs.example/guide");

    // will-frame-navigate ignores main frame and allows direct child loopback frame initiated by MoonVane
    expect(
      w.emitWillFrameNavigate({
        url: "https://ignored.example",
        isMainFrame: true,
        frame: w.mainFrame,
        initiator: w.mainFrame,
      }).defaultPrevented,
    ).toBe(false);

    expect(
      w.emitWillFrameNavigate({
        url: "http://127.0.0.1:41234/cap/screen.html",
        isMainFrame: false,
        frame: { url: "about:blank", parent: w.mainFrame },
        initiator: { url: PAGE_URL },
      }).defaultPrevented,
    ).toBe(false);

    // Blank subframe attempting off-origin navigation is prevented and NEVER opens a browser tab even after a press
    w.emitMouse({ type: "mouseDown" });
    expect(
      w.emitWillFrameNavigate({
        url: "https://tracker.example/ad",
        isMainFrame: false,
        frame: { url: "about:blank", parent: w.mainFrame },
        initiator: { url: "http://127.0.0.1:41234/cap/screen.html" },
      }).defaultPrevented,
    ).toBe(true);
    expect(h.openExternal).toHaveBeenCalledTimes(3);

    // Loaded subframe navigating off-origin after a press is prevented and handed to the browser
    w.emitMouse({ type: "mouseDown" });
    expect(
      w.emitWillFrameNavigate({
        url: "https://external.example/from-screen",
        isMainFrame: false,
        frame: { url: "http://127.0.0.1:41234/cap/screen.html", parent: w.mainFrame },
        initiator: { url: "http://127.0.0.1:41234/cap/screen.html" },
      }).defaultPrevented,
    ).toBe(true);
    expect(h.openExternal).toHaveBeenCalledTimes(4);
    expect(h.openExternal).toHaveBeenLastCalledWith("https://external.example/from-screen");
  });

  it("reports external link failures via onError", async () => {
    const h = createHarness({ openExternalError: new Error("no browser") });
    h.windows.openInBrowser("https://example.com", () => true);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.onError).toHaveBeenCalledWith("MoonVane couldn't open the link", expect.stringContaining("no browser"));
  });

  it("builds and dispatches context menu actions and skips empty menus", () => {
    const h = createHarness();
    const w = h.windows.createWindow(PAGE_URL);

    // Nothing to offer -> no popup
    w.emitContextMenu(baseContextParams());
    expect(h.poppedContextMenus).toHaveLength(0);

    // Editable with misspelling, link, and image -> every action wired
    w.emitContextMenu(
      baseContextParams({
        isEditable: true,
        editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true },
        misspelledWord: "teh",
        dictionarySuggestions: ["the"],
        linkURL: "https://example.com/link",
        mediaType: "image",
        hasImageContents: true,
        x: 42,
        y: 84,
      }),
    );
    expect(h.poppedContextMenus).toHaveLength(1);
    const popped = h.poppedContextMenus[0];
    expect(popped?.window).toBe(w);

    const clickItem = (label: string) => {
      const item = popped?.menu.template.find((entry) => "label" in entry && entry.label === label);
      expect(item, `missing context menu item ${label}`).toBeDefined();
      if (item && "click" in item) item.click?.();
    };

    clickItem("the");
    expect(w.actions.replaceMisspelling).toHaveBeenCalledWith("the");
    clickItem("Add to dictionary");
    expect(w.actions.addWord).toHaveBeenCalledWith("teh");
    clickItem("Cut");
    expect(w.actions.cut).toHaveBeenCalledTimes(1);
    clickItem("Copy");
    expect(w.actions.copy).toHaveBeenCalledTimes(1);
    clickItem("Paste");
    expect(w.actions.paste).toHaveBeenCalledTimes(1);
    clickItem("Select all");
    expect(w.actions.selectAll).toHaveBeenCalledTimes(1);
    clickItem("Open link");
    expect(h.openExternal).toHaveBeenCalledWith("https://example.com/link");
    clickItem("Copy link");
    expect(h.writeClipboard).toHaveBeenCalledWith("https://example.com/link");
    clickItem("Copy image");
    expect(w.actions.copyImageAt).toHaveBeenCalledWith(42, 84);
  });
});

describe("tray, status ring, answer panel, and jump shortcut", () => {
  it("picks template icon on macOS and 22px app icon on Linux", () => {
    expect(trayIconSpec("/icons", "darwin")).toEqual({ path: "/icons/trayTemplate.png", resizeHeight: null });
    expect(trayIconSpec("/icons", "linux")).toEqual({ path: "/icons/icon.png", resizeHeight: 22 });
  });

  it("closes to the Spark: out of the Dock, back with the window or when the Spark is turned off, and Quit in its menu", () => {
    const h = createHarness({ platform: "darwin", statusRing: true });
    const w = h.windows.createWindow(PAGE_URL);
    h.windows.applyStatusRing();
    h.windows.showTray(0, []);
    w.emitWindow("ready-to-show");

    w.emitClose();
    expect(w.visible).toBe(false);
    expect(h.setInDock.mock.lastCall).toEqual([false]);
    expect(h.createdTrays[0]?.destroyed).toBe(false);

    h.windows.showWindow();
    expect(w.visible).toBe(true);
    expect(h.setInDock.mock.lastCall).toEqual([true]);

    w.emitClose();
    h.createdTrays[0]?.emit("right-click");
    const quit = h.createdTrays[0]?.poppedMenus[0]?.template.at(-1);
    expect(quit).toMatchObject({ label: "Quit MoonVane" });
    if (quit && "click" in quit) quit.click?.();
    expect(h.quit).toHaveBeenCalledTimes(1);

    h.setStatusRing(false);
    h.windows.applyStatusRing();
    expect(h.setInDock.mock.lastCall).toEqual([true]);
  });

  it("leaves full screen before it hides, so no black screen stays behind", () => {
    const h = createHarness({ platform: "darwin", statusRing: true });
    const w = h.windows.createWindow(PAGE_URL);
    h.windows.applyStatusRing();
    w.emitWindow("ready-to-show");
    w.fullScreen = true;
    w.emitClose();
    expect(w.fullScreen).toBe(false);
    expect(w.visible).toBe(true);
    w.emitWindow("leave-full-screen");
    expect(w.visible).toBe(false);
    expect(h.setInDock.mock.lastCall).toEqual([false]);
  });

  it("creates and destroys the status ring tray, updates counts/menus, and escapes & on Linux", () => {
    const mac = createHarness({ platform: "darwin", statusRing: true });
    mac.windows.createWindow(PAGE_URL);
    mac.windows.applyStatusRing();
    // Idempotent second call
    mac.windows.applyStatusRing();
    expect(mac.createdTrays).toHaveLength(1);
    expect(mac.createdTrays[0]?.icon.resizeHeight).toBeNull();
    expect(mac.refreshTray).toHaveBeenCalledTimes(1);

    const entries: TrayEntry[] = [
      {
        id: "c1",
        label: "A & B — Allow bash?",
        card: { sessionId: "s1", answers: ["Allow once", "Always"] },
      },
      { id: "comments:acme/web/12", label: "PR #12 & review" },
    ];
    mac.windows.showTray(2, entries);
    const macTray = mac.createdTrays[0];
    expect(macTray?.image).toMatch(/trayWaitingTemplate\.png$/);
    expect(macTray?.toolTip).toBe("MoonVane · 2 waiting");
    // macOS does not call setContextMenu; right-click pops the menu instead
    expect(macTray?.contextMenu).toBeNull();
    macTray?.emit("right-click");
    expect(macTray?.poppedMenus).toHaveLength(1);

    const macItems = macTray?.poppedMenus[0]?.template ?? [];
    expect(macItems[0]).toMatchObject({ label: "A & B — Allow bash?" });
    expect(macItems[1]).toMatchObject({ label: "PR #12 & review" });

    // Trigger submenu actions: answerFromOutside, Open in Needs you, comment click, Open MoonVane
    const cardSubmenu = macItems[0] && "submenu" in macItems[0] ? (macItems[0].submenu ?? []) : [];
    const allowItem = cardSubmenu[0];
    if (allowItem && "click" in allowItem) allowItem.click?.();
    expect(mac.answerFromOutside).toHaveBeenCalledWith("s1", "c1", 0);

    const openNeedsYou = cardSubmenu.find((i) => "label" in i && i.label === "Open in Needs you");
    if (openNeedsYou && "click" in openNeedsYou) openNeedsYou.click?.();
    expect(mac.windows.mainWindow?.sent.at(-1)).toEqual({ channel: "needs-you:jump", args: ["c1"] });

    if (macItems[1] && "click" in macItems[1]) macItems[1].click?.();
    expect(mac.windows.mainWindow?.sent.at(-1)).toEqual({
      channel: "needs-you:jump",
      args: ["comments:acme/web/12"],
    });

    // Left-click opens the answer panel
    macTray?.emit("click");
    expect(mac.windows.panelWindow).not.toBeNull();
    expect(mac.windows.panelWindow?.visible).toBe(true);

    // Disabling status ring destroys the tray
    mac.setStatusRing(false);
    mac.windows.applyStatusRing();
    expect(macTray?.destroyed).toBe(true);

    // Linux sets context menu directly and escapes & -> &&
    const linux = createHarness({ platform: "linux", statusRing: true });
    linux.windows.applyStatusRing();
    linux.windows.showTray(0, []);
    const linuxTray = linux.createdTrays[0];
    expect(linuxTray?.icon.resizeHeight).toBe(22);
    expect(linuxTray?.image).toBe("");
    expect(linuxTray?.toolTip).toBe("MoonVane · nothing waits");
    expect(linuxTray?.contextMenu?.template[0]).toEqual({ label: "Nothing needs you", enabled: false });

    const escaped = trayMenuTemplate(entries, "linux", {
      jumpTo: vi.fn(),
      answerFromOutside: vi.fn(),
      showPanel: vi.fn(),
      showWindow: vi.fn(),
      quit: vi.fn(),
    });
    expect(escaped[0]).toMatchObject({ label: "A && B — Allow bash?" });
    expect(escaped[1]).toMatchObject({ label: "PR #12 && review" });
  });

  it("creates, positions, clamps, hides on blur, and guards senders for the answer panel", () => {
    // Pure positioning helpers
    expect(panelAnchor({ x: 1000, y: 0, width: 28, height: 24 }, () => ({ x: 50, y: 50 }))).toEqual({ x: 1014, y: 24 });
    expect(panelAnchor({ x: 0, y: 0, width: 0, height: 0 }, () => ({ x: 50, y: 60 }))).toEqual({ x: 50, y: 60 });
    expect(
      clampPanelPosition({ width: 400, height: 480 }, { x: 1420, y: 800 }, { x: 0, y: 25, width: 1440, height: 875 }),
    ).toEqual({ x: 1040, y: 420 });
    expect(
      clampPanelPosition({ width: 400, height: 480 }, { x: 10, y: 0 }, { x: 0, y: 25, width: 1440, height: 875 }),
    ).toEqual({ x: 0, y: 25 });

    const h = createHarness({ platform: "darwin", statusRing: true });
    h.windows.applyStatusRing();
    h.windows.showPanel();
    const panel = h.windows.panelWindow;
    expect(panel).not.toBeNull();
    expect(panel?.options).toMatchObject({
      width: 400,
      height: 480,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: {
        preload: join(h.root, "dist", "preload", "preload-panel.cjs"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    expect(panel?.loadedUrls).toEqual([PANEL_URL]);
    // Tray bounds default to { x: 1000, y: 0, width: 28, height: 24 } -> anchor (1014, 24), clamped to y >= 25
    expect(panel?.position).toEqual({ x: 814, y: 25 });
    expect(panel?.visible).toBe(true);
    expect(panel?.focusedCount).toBe(1);
    expect(h.focusApp).toHaveBeenCalledTimes(1);

    // Panel denies all popups and navigations
    expect(panel?.windowOpenHandler?.({ url: "https://example.com" })).toEqual({ action: "deny" });
    expect(panel?.emitWillNavigate(PAGE_URL).defaultPrevented).toBe(true);

    // fromPanel accepts only the panel's main frame on PANEL_URL
    expect(h.windows.fromPanel({ sender: panel?.webContents, senderFrame: panel?.mainFrame ?? null })).toBe(true);
    expect(h.windows.fromPanel({ sender: panel?.webContents, senderFrame: { url: PAGE_URL } })).toBe(false);
    expect(h.windows.fromPanel({ sender: {}, senderFrame: panel?.mainFrame ?? null })).toBe(false);
    expect(h.windows.fromPanel({ sender: panel?.webContents, senderFrame: null })).toBe(false);

    // Blur hides panel; closed clears reference
    panel?.emitWindow("blur");
    expect(panel?.visible).toBe(false);
    panel?.emitWindow("closed");
    expect(h.windows.panelWindow).toBeNull();
    expect(h.windows.fromPanel({ sender: panel?.webContents, senderFrame: panel?.mainFrame ?? null })).toBe(false);
  });

  it("registers the system jump shortcut once, triggers jumpTo(null), and warns when taken", () => {
    const h = createHarness({ systemJump: true });
    h.windows.createWindow(PAGE_URL);
    h.windows.applyJump();
    expect(h.registeredShortcuts.has("CommandOrControl+Alt+J")).toBe(true);
    // Calling holdJump again returns true without re-registering
    expect(h.windows.holdJump("Mod+Alt+J")).toBe(true);
    h.registeredShortcuts.get("CommandOrControl+Alt+J")?.();
    expect(h.windows.mainWindow?.sent).toEqual([{ channel: "needs-you:jump", args: [null] }]);

    const taken = createHarness({ systemJump: true });
    taken.setRegisterShortcutReturns(false);
    expect(taken.windows.holdJump("Mod+Alt+J")).toBe(false);
    taken.windows.applyJump();
    expect(taken.registeredShortcuts.size).toBe(0);
  });

  it("holds the key that is bound for every app, and lets go of one", () => {
    const h = createHarness({ systemJump: true, keys: { ...DEFAULT_KEYS, "window.nextCardAnywhere": "Ctrl+Alt+F5" } });
    h.windows.applyJump();
    expect([...h.registeredShortcuts.keys()]).toEqual(["Control+Alt+F5"]);
    h.windows.releaseJump("Ctrl+Alt+F5");
    expect(h.registeredShortcuts.size).toBe(0);
  });
});

describe("openSettings, fromSettings, and setMenu", () => {
  it("lets the main window's page use the settings by its exact address, and no frame in it or other page", () => {
    const h = createHarness();
    const w = h.windows.createWindow(PAGE_URL);
    const panel = h.windows.createPanel();
    const from = (senderFrame: { url: string } | null, sender: unknown = w.webContents) =>
      h.windows.fromSettings({ sender, senderFrame });
    expect(from(w.mainFrame)).toBe(true);

    expect(from({ url: PAGE_URL })).toBe(false);
    expect(from({ url: "drawing://one/" })).toBe(false);
    expect(from({ url: "example://x-1/" })).toBe(false);
    expect(from(null)).toBe(false);
    expect(from(w.mainFrame, {})).toBe(false);
    expect(from(panel.mainFrame, panel.webContents)).toBe(false);

    for (const url of [PANEL_URL, `${PAGE_ORIGIN}/settings.html`, `${PAGE_URL}other.html`, "https://example.com/"]) {
      w.mainFrame.url = url;
      expect(from(w.mainFrame)).toBe(false);
    }
    w.mainFrame.url = PAGE_URL;
    w.emitWindow("closed");
    expect(from(w.mainFrame)).toBe(false);
  });

  it("opens Settings in the main window, bringing a hidden or minimized one back, and never in a window of its own", () => {
    const h = createHarness();
    const w = h.windows.createWindow(PAGE_URL);
    w.visible = false;
    h.windows.openSettings();
    expect(w.visible).toBe(true);
    expect(w.sent).toEqual([{ channel: "settings:open", args: [] }]);
    h.windows.openSettings();
    expect(w.sent).toHaveLength(2);
    expect(h.createdWindows).toHaveLength(1);
  });

  it("asks for Settings once the page has loaded, when it is chosen while the page still loads", () => {
    const h = createHarness();
    const w = h.windows.createWindow(PAGE_URL);
    w.loading = true;
    h.windows.openSettings();
    expect(w.sent).toEqual([]);
    w.finishLoad();
    expect(w.sent).toEqual([{ channel: "settings:open", args: [] }]);
  });

  it("opens the Tour with F1 or Help › Tour, also with the window closed", () => {
    const h = createHarness({ platform: "darwin" });
    const w = h.windows.createWindow(PAGE_URL);
    h.windows.setMenu();
    const help = (h.getAppMenu()?.template ?? []).find((m) => "role" in m && m.role === "help");
    w.visible = false;
    expect(clickMenuLabel(submenuOf(help), "Tour")).toMatchObject({ accelerator: "F1" });
    expect(w.visible).toBe(true);
    expect(w.sent).toEqual([{ channel: "tour:open", args: [] }]);
    expect(h.createdWindows).toHaveLength(1);
  });

  const submenuOf = (item: MenuItemSpec | undefined): MenuItemSpec[] =>
    item && "submenu" in item ? (item.submenu ?? []) : [];

  const clickMenuLabel = (items: readonly MenuItemSpec[], label: string): MenuItemSpec | undefined => {
    const item = items.find((i) => "label" in i && i.label === label);
    if (item && "click" in item) item.click?.();
    return item;
  };

  it("builds the macOS application menu without Reload and wires zoom, Settings and Help actions", () => {
    const mac = createHarness({ platform: "darwin" });
    mac.windows.createWindow(PAGE_URL);
    mac.windows.setMenu();
    const macMenu = mac.getAppMenu()?.template ?? [];
    expect(macMenu[0]).toMatchObject({ label: "MoonVane" });
    expect(macMenu[1]).toEqual({ role: "fileMenu" });
    expect(macMenu[2]).toEqual({ role: "editMenu" });

    const viewMenu = macMenu.find((m) => "label" in m && m.label === "View");
    const viewRoles = submenuOf(viewMenu)
      .filter((i) => "role" in i)
      .map((i) => i.role);
    expect(viewRoles).toEqual(["toggleDevTools", "togglefullscreen"]);
    expect(viewRoles).not.toContain("reload");
    expect(viewRoles).not.toContain("forceReload");

    const view = submenuOf(viewMenu);
    expect(clickMenuLabel(view, "Zoom in")).toMatchObject({ accelerator: "CommandOrControl+Plus" });
    expect(clickMenuLabel(view, "Zoom out")).toMatchObject({ accelerator: "CommandOrControl+-" });
    // ⌘0 is Needs you's.
    expect(clickMenuLabel(view, "Actual size")).not.toHaveProperty("accelerator");
    expect(mac.zoom.mock.calls).toEqual([["in"], ["out"], ["reset"]]);

    const settingsItem = clickMenuLabel(submenuOf(macMenu[0]), "Settings…");
    expect(settingsItem).toMatchObject({ accelerator: "CommandOrControl+," });
    expect(mac.createdWindows[0]?.sent).toEqual([{ channel: "settings:open", args: [] }]);

    const helpItems = submenuOf(macMenu.find((m) => "role" in m && m.role === "help"));
    expect(clickMenuLabel(helpItems, "Reveal logs")).toBeDefined();
    expect(mac.revealLogs).toHaveBeenCalledTimes(1);
    expect(clickMenuLabel(helpItems, "Copy diagnostics")).toBeDefined();
    expect(mac.copyDiagnostics).toHaveBeenCalledTimes(1);
    expect(clickMenuLabel(helpItems, "Send feedback…")).toMatchObject({ accelerator: "CommandOrControl+Shift+F" });
    expect(mac.openFeedback).toHaveBeenCalledTimes(1);
  });

  it("zooms on ⌘ or Ctrl with the + and − a key types, once, and leaves every other key alone", () => {
    const press = (platform: NodeJS.Platform, input: Partial<WindowInputEvent>) => {
      const h = createHarness({ platform });
      h.windows.createWindow(PAGE_URL);
      const { defaultPrevented } = h.createdWindows[0]?.emitInput({ type: "keyDown", ...input }) ?? {};
      expect(defaultPrevented).toBe(h.zoom.mock.calls.length > 0);
      return h.zoom.mock.calls.flat();
    };
    // Swedish and the numeric keypad type + alone; a US layout with ⇧, or = without it.
    expect(press("linux", { key: "+", control: true })).toEqual(["in"]);
    expect(press("darwin", { key: "+", meta: true, shift: true })).toEqual(["in"]);
    expect(press("darwin", { key: "=", meta: true })).toEqual(["in"]);
    expect(press("darwin", { key: "=", code: "Equal", meta: true, shift: true })).toEqual(["in"]);
    expect(press("darwin", { key: "=", code: "Digit0", meta: true, shift: true })).toEqual([]);
    expect(press("darwin", { key: "-", meta: true })).toEqual(["out"]);
    expect(press("win32", { key: "-", control: true, isAutoRepeat: true })).toEqual(["out"]);

    expect(press("linux", { key: "-" })).toEqual([]);
    expect(press("linux", { key: "-", meta: true })).toEqual([]);
    expect(press("darwin", { key: "-", control: true })).toEqual([]);
    expect(press("linux", { key: "+", control: true, alt: true })).toEqual([]);
    expect(press("linux", { key: "0", control: true })).toEqual([]);
    expect(press("linux", { type: "keyUp", key: "+", control: true })).toEqual([]);
  });

  it("keeps macOS's traffic lights in the middle of the title bar as it zooms", () => {
    const mac = createHarness({ platform: "darwin" });
    mac.windows.placeTrafficLights(0.75);
    mac.windows.createWindow(PAGE_URL);
    for (const zoom of [0.75, 1, 1.5]) mac.windows.placeTrafficLights(zoom);
    expect(mac.createdWindows[0]?.buttonPositions).toEqual([
      { x: 16, y: 7 },
      { x: 16, y: 12 },
      { x: 16, y: 22 },
    ]);
    const linux = createHarness({ platform: "linux" });
    linux.windows.createWindow(PAGE_URL);
    linux.windows.placeTrafficLights(0.75);
    expect(linux.createdWindows[0]?.buttonPositions).toEqual([]);
  });

  it("shows the keys as they are bound in its menu, but for one that types or that not every layout has", () => {
    const keys = { ...DEFAULT_KEYS, "window.settings": "Mod+Shift+U", "window.tour": "%", "window.feedback": "Mod+Ö" };
    const h = createHarness({ platform: "darwin", keys });
    h.windows.setMenu();
    const items = (h.getAppMenu()?.template ?? []).flatMap(submenuOf);
    const itemOf = (label: string) => items.find((i) => "label" in i && i.label === label);
    expect(itemOf("Settings…")).toMatchObject({ accelerator: "CommandOrControl+Shift+U" });
    expect(itemOf("Tour")).not.toHaveProperty("accelerator");
    expect(itemOf("Send feedback…")).not.toHaveProperty("accelerator");
  });

  it("builds the Linux File menu with Settings… and Quit instead of a macOS app menu", () => {
    const linuxTemplate = appMenuTemplate({
      platform: "linux",
      appName: "MoonVane",
      openSettings: vi.fn(),
      openTour: vi.fn(),
      revealLogs: vi.fn(),
      copyDiagnostics: vi.fn(),
      openFeedback: vi.fn(),
      zoom: vi.fn(),
      keys: DEFAULT_KEYS,
    });
    expect(linuxTemplate[0]).toMatchObject({ label: "File" });
    const labels = submenuOf(linuxTemplate[0]).map((i) => ("label" in i ? i.label : "role" in i ? i.role : i.type));
    expect(labels).toEqual(["Settings…", "separator", "quit"]);
  });
});
