// Main-process controller for MoonVane's windows, page serving, context menus, link guards, tray, answer panel,
// system jump shortcut and application menu.
// No Electron import: Electron APIs enter through narrow interfaces so unit tests exercise every path directly.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ShortcutId } from "../../shared/default-keys.js";
import type { WindowControlAction } from "../../shared/ipc.js";
import { fitsMenu, KEYS_ARGUMENT, type KeyMap } from "../../shared/key-map.js";
import type { Zoom } from "../../shared/settings.js";
import { type Log, shownWith, withErrorId } from "../app/log.js";
import {
  DRAWING_CSP,
  drawingFile,
  EXAMPLE_CSP,
  exampleFile,
  isSealed,
  onWindowClose,
  opensExternally,
  PAGE_CSP,
  PAGE_URL,
  PANEL_URL,
  type PageFile,
  pageFile,
  staysInSubframe,
  staysInWindow,
  userPresses,
} from "../app/shell.js";
import type { TrayEntry } from "../needs-you/alerts.js";
import { type ContextParams, contextMenuFor } from "./context-menu.js";

export interface WindowRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WindowInputEvent {
  readonly type: string;
  readonly key?: string;
  readonly code?: string;
  readonly isAutoRepeat?: boolean;
  readonly control?: boolean;
  readonly meta?: boolean;
  readonly alt?: boolean;
  readonly shift?: boolean;
}

export type ContextMenuEventParams = ContextParams & {
  readonly x: number;
  readonly y: number;
};

export interface FrameNavigateEvent {
  preventDefault(): void;
  readonly url: string;
  readonly isMainFrame: boolean;
  readonly frame?: { readonly url: string; readonly parent: { readonly url: string } | null } | null;
  readonly initiator?: { readonly url: string } | null;
}

export interface IpcSenderEvent {
  readonly sender: unknown;
  readonly senderFrame: { readonly url: string } | null;
}

export interface WindowCreationOptions {
  width: number;
  height: number;
  title?: string;
  show: boolean;
  frame?: boolean;
  autoHideMenuBar?: boolean;
  resizable?: boolean;
  skipTaskbar?: boolean;
  alwaysOnTop?: boolean;
  titleBarStyle?: "hiddenInset";
  trafficLightPosition?: { x: number; y: number };
  webPreferences: {
    preload: string;
    contextIsolation: true;
    sandbox: true;
    nodeIntegration: false;
    backgroundThrottling?: boolean;
    enableBlinkFeatures?: string;
    additionalArguments?: string[];
  };
}

export type AppMenuRole =
  | "about"
  | "services"
  | "hide"
  | "hideOthers"
  | "unhide"
  | "quit"
  | "fileMenu"
  | "editMenu"
  | "toggleDevTools"
  | "togglefullscreen"
  | "windowMenu"
  | "help";

export type MenuItemSpec =
  | { type: "separator" }
  | { role: AppMenuRole; submenu?: MenuItemSpec[] }
  | {
      label: string;
      accelerator?: string;
      enabled?: boolean;
      click?: () => void;
      submenu?: MenuItemSpec[];
    };

export interface WebContentsHandle {
  readonly mainFrame: unknown;
  readonly session: {
    addWordToSpellCheckerDictionary(word: string): boolean;
  };
  isLoadingMainFrame(): boolean;
  once(event: "did-finish-load", listener: () => void): unknown;
  send(channel: string, ...args: unknown[]): void;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: "deny" }): void;
  on(event: "context-menu", listener: (e: unknown, params: ContextMenuEventParams) => void): unknown;
  on(event: "before-mouse-event", listener: (e: unknown, mouse: WindowInputEvent) => void): unknown;
  on(event: "before-input-event", listener: (e: { preventDefault(): void }, input: WindowInputEvent) => void): unknown;
  on(event: "will-navigate", listener: (e: { preventDefault(): void }, url: string) => void): unknown;
  on(event: "will-frame-navigate", listener: (e: FrameNavigateEvent) => void): unknown;
  replaceMisspelling(word: string): void;
  cut(): void;
  copy(): void;
  paste(): void;
  selectAll(): void;
  copyImageAt(x: number, y: number): void;
}

export interface WindowHandle {
  readonly webContents: WebContentsHandle;
  loadURL(url: string): Promise<void>;
  isDestroyed(): boolean;
  isMinimized(): boolean;
  isMaximized(): boolean;
  isFullScreen(): boolean;
  setFullScreen(on: boolean): void;
  minimize(): void;
  maximize(): void;
  unmaximize(): void;
  restore(): void;
  show(): void;
  hide(): void;
  focus(): void;
  close(): void;
  destroy(): void;
  getBounds(): WindowRect;
  setPosition(x: number, y: number): void;
  /** macOS only. */
  setWindowButtonPosition(position: { x: number; y: number }): void;
  once(event: "ready-to-show" | "leave-full-screen", listener: () => void): unknown;
  on(event: "close", listener: (e: { preventDefault(): void }) => void): unknown;
  on(event: "closed" | "focus" | "blur", listener: () => void): unknown;
}

export interface TrayIconSpec {
  readonly path: string;
  readonly resizeHeight: number | null;
}

export interface TrayHandle<MenuHandle> {
  setImage(path: string): void;
  setToolTip(toolTip: string): void;
  setContextMenu(menu: MenuHandle | null): void;
  popUpContextMenu(menu?: MenuHandle): void;
  getBounds(): WindowRect;
  on(event: "click" | "right-click", listener: () => void): unknown;
  destroy(): void;
}

export interface MainWindowsDeps<Win extends WindowHandle, MenuHandle> {
  platform: NodeJS.Platform;
  appName: string;
  iconsDir: string;
  preloads: {
    main: string;
    panel: string;
  };
  /** The keys as they are bound, for a new window. */
  keys: () => KeyMap;
  jumpChannel: string;
  isQuitting: () => boolean;
  /** Whether closing the last window may quit the app; asks in the window when it may not. */
  mayQuit: () => boolean;
  /** Quits from the Spark's menu, or asks first when that would stop a session's work. */
  quit: () => void;
  /** Shows MoonVane in the macOS Dock, or takes it out while only the Spark is left. */
  setInDock: (shown: boolean) => void;
  statusRingEnabled: () => boolean;
  systemJumpEnabled: () => boolean;
  log: Log;
  onError: (title: string, detail: string) => void;
  /** Says it outside the window, which can't show a banner. */
  onWindowLost: (title: string, detail: string) => void;
  focusApp: () => void;
  openExternal: (target: string) => Promise<void>;
  writeClipboard: (text: string) => void;
  revealLogs: () => void;
  copyDiagnostics: () => void;
  openFeedback: () => void;
  /** Steps the zoom of every window and saves it. */
  zoom: (zoom: Zoom) => void;
  registerAppProtocol: (handler: (request: { readonly url: string }) => Promise<Response>) => void;
  registerDrawingProtocol: (handler: (request: { readonly url: string }) => Promise<Response>) => void;
  registerExampleProtocol: (handler: (request: { readonly url: string }) => Promise<Response>) => void;
  /** A drawing with code is about to run. */
  watchDrawings: () => void;
  /** Settings › Sessions › Drawings with code. */
  codeDrawings: () => boolean;
  createBrowserWindow: (options: WindowCreationOptions) => Win;
  createTray: (icon: TrayIconSpec) => TrayHandle<MenuHandle>;
  menu: {
    build: (template: MenuItemSpec[]) => MenuHandle;
    setApplication: (menu: MenuHandle) => void;
    popup: (menu: MenuHandle, window: Win) => void;
  };
  screen: {
    getCursorScreenPoint: () => { x: number; y: number };
    getDisplayNearestPoint: (point: { x: number; y: number }) => { workArea: WindowRect };
  };
  globalShortcut: {
    isRegistered: (accelerator: string) => boolean;
    register: (accelerator: string, callback: () => void) => boolean;
    unregister: (accelerator: string) => void;
  };
  alerts: {
    onMainWindowFocused: () => void;
    answerFromOutside: (sessionId: string, cardId: string, index: number) => void;
    refreshTray: () => void;
  };
  onWindowsChanged?: (windows: { main: Win | null; panel: Win | null }) => void;
  readPageFile?: (path: string) => Promise<Buffer>;
}

/**
 * Serves one `app://kladler` request from `webDist` under MoonVane's CSP.
 * Paths outside the built page and assets return 404; missing or unreadable files log and return 500 with an error id.
 */
export async function servePageRequest(
  webDist: string,
  url: string,
  log: Log,
  read: (path: string) => Promise<Buffer> = readFile,
): Promise<Response> {
  return serveFile(pageFile(webDist, url), { "Content-Security-Policy": PAGE_CSP }, url, log, read);
}

/** Serves one request of the Tour's example from `webDist`, under the example's own policy (decision 1750). */
export async function serveExampleRequest(
  webDist: string,
  url: string,
  log: Log,
  read: (path: string) => Promise<Buffer> = readFile,
): Promise<Response> {
  const headers = {
    "Content-Security-Policy": EXAMPLE_CSP,
    // The keyboard is for an example the user pressed or went to with Tab: the app in it asks for it as it draws.
    "Permissions-Policy": "focus-without-user-activation=()",
  };
  return serveFile(exampleFile(webDist, url), headers, url, log, read);
}

async function serveFile(
  file: PageFile | null,
  headers: Record<string, string>,
  url: string,
  log: Log,
  read: (path: string) => Promise<Buffer>,
): Promise<Response> {
  if (!file) return new Response("Not found", { status: 404 });
  try {
    const body = new Uint8Array(await read(file.path));
    return new Response(body, {
      headers: { "Content-Type": file.type, "X-Content-Type-Options": "nosniff", ...headers },
    });
  } catch (err) {
    const id = log.error(`serving ${url}`, err);
    return new Response(
      withErrorId("MoonVane's renderer page could not be read; is the app built (npm run build)?", id),
      {
        status: 500,
      },
    );
  }
}

/** Serves one drawing with code, or a font for one, under the drawing's own policy; no drawing while they are off. */
export async function serveDrawingRequest(
  webDist: string,
  url: string,
  on: boolean,
  log: Log,
  read: (path: string) => Promise<Buffer> = readFile,
): Promise<Response> {
  const file = drawingFile(webDist, url);
  if (!file) return new Response("Not found", { status: 404 });
  if ("page" in file) {
    if (!on) return new Response("Drawings with code are off", { status: 403 });
    return new Response(file.page, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": DRAWING_CSP,
        // The keyboard is for a drawing the user pressed or went to with Tab, not for one that asks for it. And only the
        // user scrolls what is around it.
        "Permissions-Policy": "focus-without-user-activation=(), vertical-scroll=()",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  try {
    const font = new Uint8Array(await read(file.font));
    // The frame's origin is opaque, so a font is a request from elsewhere to it.
    return new Response(font, { headers: { "Content-Type": "font/woff2", "Access-Control-Allow-Origin": "*" } });
  } catch (err) {
    log.error(`serving ${file.font}`, err);
    return new Response("Not found", { status: 404 });
  }
}

/**
 * The menu bar's Spark icon spec. Only macOS recolours a template image for a light or dark menu bar; a Linux panel
 * would draw its black glyph as it is, so it gets the app icon resized to 22px, which reads on both.
 */
export function trayIconSpec(iconsDir: string, platform: NodeJS.Platform): TrayIconSpec {
  if (platform === "darwin") return { path: join(iconsDir, "trayTemplate.png"), resizeHeight: null };
  return { path: join(iconsDir, "icon.png"), resizeHeight: 22 };
}

/** Builds the tray context menu template for the current waiting entries. */
export function trayMenuTemplate(
  entries: readonly TrayEntry[],
  platform: NodeJS.Platform,
  actions: {
    jumpTo: (id: string | null) => void;
    answerFromOutside: (sessionId: string, cardId: string, index: number) => void;
    showPanel: () => void;
    showWindow: () => void;
    quit: () => void;
  },
): MenuItemSpec[] {
  const items: MenuItemSpec[] = entries.map((e) => {
    // Off macOS a menu label's `&` marks a mnemonic, so `a && b` would read `a & b`.
    const label = platform === "darwin" ? e.label : e.label.replaceAll("&", "&&");
    const { id, card } = e;
    if (!card) return { label, click: () => actions.jumpTo(id) };
    return {
      label,
      submenu: [
        ...card.answers.map((answer, index) => ({
          label: answer,
          click: () => actions.answerFromOutside(card.sessionId, id, index),
        })),
        ...(card.answers.length > 0 ? [{ type: "separator" as const }] : []),
        { label: "Open in Needs you", click: () => actions.jumpTo(id) },
      ],
    };
  });
  return [
    ...(items.length > 0 ? items : [{ label: "Nothing needs you", enabled: false }]),
    { type: "separator" },
    { label: "Answer in a panel", click: () => actions.showPanel() },
    { label: "Open MoonVane", click: () => actions.showWindow() },
    { type: "separator" },
    { label: "Quit MoonVane", click: () => actions.quit() },
  ];
}

/** Picks the screen anchor point for the answer panel: below the tray icon when it has bounds, else the pointer. */
export function panelAnchor(
  spark: WindowRect | undefined,
  cursor: () => { x: number; y: number },
): { x: number; y: number } {
  return spark && spark.width > 0 ? { x: spark.x + spark.width / 2, y: spark.y + spark.height } : cursor();
}

/** Clamps the answer panel's top-left corner inside the display's work area, centered horizontally on `anchor`. */
export function clampPanelPosition(
  panelSize: { width: number; height: number },
  anchor: { x: number; y: number },
  area: WindowRect,
): { x: number; y: number } {
  const x = Math.min(
    Math.max(Math.round(anchor.x - panelSize.width / 2), area.x),
    area.x + area.width - panelSize.width,
  );
  const y = Math.min(Math.max(Math.round(anchor.y), area.y), area.y + area.height - panelSize.height);
  return { x, y };
}

/**
 * The zoom a pressed key asks for: ⌘+ or ⌘− (Ctrl elsewhere), by what the key types, so it works on a layout where + is
 * its own key, one where it is ⇧=, and the numeric keypad. ⌘= zooms in too, as in browsers: it is ⌘+ without the ⇧.
 * A Mac can leave the ⇧ out of the key it reports, so ⇧ on the = key counts, but not ⇧0, which types = on others.
 */
export function zoomKey(input: WindowInputEvent, platform: NodeJS.Platform): Zoom | null {
  const mod = platform === "darwin" ? input.meta && !input.control : input.control && !input.meta;
  if (input.type !== "keyDown" || !mod || input.alt) return null;
  if (input.key === "+" || (input.key === "=" && (!input.shift || input.code === "Equal"))) return "in";
  return input.key === "-" ? "out" : null;
}

/**
 * Where macOS puts the traffic lights at `zoom`: in the middle of the 40px title bar as zoomed. Their buttons are 16px
 * tall around a 12px light, as measured on a Mac.
 */
export function trafficLightsAt(zoom: number): { x: number; y: number } {
  return { x: 16, y: Math.round(20 * zoom - 8) };
}

/** A key of the key map that `fitsMenu`, as Electron writes one. */
export const acceleratorOf = (key: string): string =>
  key.replace(/^Mod\+/, "CommandOrControl+").replace(/(^|\+)Ctrl\+/, "$1Control+");

/** Builds MoonVane's application menu template. */
export function appMenuTemplate(options: {
  platform: NodeJS.Platform;
  appName: string;
  openSettings: () => void;
  openTour: () => void;
  revealLogs: () => void;
  copyDiagnostics: () => void;
  openFeedback: () => void;
  zoom: (zoom: Zoom) => void;
  keys: KeyMap;
}): MenuItemSpec[] {
  // The page answers to a key that the menu can't have.
  const keyFor = (id: ShortcutId) =>
    fitsMenu(options.keys[id]) ? { accelerator: acceleratorOf(options.keys[id]) } : {};
  const settingsItem: MenuItemSpec = {
    label: "Settings…",
    ...keyFor("window.settings"),
    click: () => options.openSettings(),
  };
  return [
    // The app menu as Electron builds it, with Settings… where macOS puts it.
    ...(options.platform === "darwin"
      ? [
          {
            label: options.appName,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              settingsItem,
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
          { role: "fileMenu" as const },
        ]
      : [{ label: "File", submenu: [settingsItem, { type: "separator" as const }, { role: "quit" as const }] }]),
    { role: "editMenu" },
    // The View menu without Reload and Force Reload: their ⌘R and ⇧⌘R (Ctrl elsewhere) rename the session and open the
    // Review tab, and a menu's key wins over the page's. The zoom is MoonVane's own, as Electron's isn't saved; Actual
    // size has no key, since ⌘0 opens Needs you.
    {
      label: "View",
      submenu: [
        { role: "toggleDevTools" },
        { type: "separator" },
        { label: "Zoom in", accelerator: "CommandOrControl+Plus", click: () => options.zoom("in") },
        { label: "Zoom out", accelerator: "CommandOrControl+-", click: () => options.zoom("out") },
        { label: "Actual size", click: () => options.zoom("reset") },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Tour", ...keyFor("window.tour"), click: () => options.openTour() },
        { type: "separator" },
        { label: "Reveal logs", click: () => options.revealLogs() },
        { label: "Copy diagnostics", click: () => options.copyDiagnostics() },
        { type: "separator" },
        { label: "Send feedback…", ...keyFor("window.feedback"), click: () => options.openFeedback() },
      ],
    },
  ];
}

/** A page that ends within this of being drawn again isn't loaded once more. */
const ENDS_AGAIN_MS = 60_000;

/**
 * Owns MoonVane's main window, answer panel, menu-bar status ring tray, `app://` page serving,
 * context menus, link/navigation guards, system jump shortcut, and application menu.
 */
export class MainWindows<Win extends WindowHandle = WindowHandle, MenuHandle = unknown> {
  private readonly deps: MainWindowsDeps<Win, MenuHandle>;
  private main: Win | null = null;
  private panel: Win | null = null;
  private tray: TrayHandle<MenuHandle> | null = null;
  private trayMenu: MenuHandle | null = null;
  /** The main window was closed on macOS, so it is hidden until something opens it. */
  private closed = false;
  /** When the main window's page was last drawn again after it ended by itself. */
  private drawnAgainAt = Number.NEGATIVE_INFINITY;

  constructor(deps: MainWindowsDeps<Win, MenuHandle>) {
    this.deps = deps;
  }

  get mainWindow(): Win | null {
    return this.main;
  }

  get panelWindow(): Win | null {
    return this.panel;
  }

  private notifyWindows(): void {
    this.deps.onWindowsChanged?.({ main: this.main, panel: this.panel });
  }

  private showFailure(title: string, context: string): (err: unknown) => void {
    return shownWith(this.deps.log, context, (text) => this.deps.onError(title, text));
  }

  /** Loads `url` in `w`: a failure is shown, unless the window closed meanwhile, which aborts its load, and is logged. */
  private loadWindow(w: Win, url: string, title: string, context: string): void {
    w.loadURL(url).catch((err: unknown) => {
      if (w.isDestroyed()) this.deps.log.error(context, err);
      else this.showFailure(title, context)(err);
    });
  }

  /**
   * Draws the main window again after its page ended by itself. `id` is the log's. One that ends again soon after is
   * left as it is, so a page that can't run isn't loaded over and over.
   */
  pageEnded(url: string, id: string): void {
    const w = this.main;
    if (!w || w.isDestroyed() || this.deps.isQuitting()) return;
    if (Date.now() - this.drawnAgainAt < ENDS_AGAIN_MS) {
      this.deps.onWindowLost(
        "MoonVane's window stopped again",
        withErrorId("Your sessions still run. Quit MoonVane and start it again to get the window back.", id),
      );
      return;
    }
    this.drawnAgainAt = Date.now();
    this.loadWindow(w, url, "MoonVane's window didn't load", "loading the window's page again");
    this.deps.onError(
      "MoonVane's window stopped and was drawn again",
      withErrorId("Your sessions went on. Text you hadn't sent may be gone.", id),
    );
  }

  /** vc's built page, from `webDist`, with the policy vc's own server would send. */
  servePage(webDist: string): void {
    const read = this.deps.readPageFile ?? readFile;
    this.deps.registerExampleProtocol((req) => serveExampleRequest(webDist, req.url, this.deps.log, read));
    this.deps.registerAppProtocol((req) => servePageRequest(webDist, req.url, this.deps.log, read));
    this.deps.registerDrawingProtocol((req) => {
      this.deps.watchDrawings();
      return serveDrawingRequest(webDist, req.url, this.deps.codeDrawings(), this.deps.log, read);
    });
  }

  /** Hands a web or Claude app link to its app, when `asked` says the user wanted it: the one path every link takes. */
  openInBrowser(target: string, asked: () => boolean): void {
    if (!opensExternally(target)) {
      this.deps.log.warn(`didn't open ${target}: MoonVane opens only web and Claude app links`);
      return;
    }
    if (!asked()) {
      this.deps.log.warn(`didn't open ${target}: no click or key press asked for it`);
      return;
    }
    this.deps.openExternal(target).catch(this.showFailure("MoonVane couldn't open the link", `opening ${target}`));
  }

  /** The OS's menu for text, links and images, which Electron shows only when a window asks for it. */
  attachContextMenu(w: Win): void {
    w.webContents.on("context-menu", (_e, params) => {
      const entries = contextMenuFor(params);
      if (entries.length === 0) return;
      const wc = w.webContents;
      const items = entries.map((entry): MenuItemSpec => {
        if ("separator" in entry) return { type: "separator" };
        const { label, enabled } = entry;
        const click = (): void => {
          switch (entry.action) {
            case "replace-word":
              wc.replaceMisspelling(entry.word);
              break;
            case "add-to-dictionary":
              wc.session.addWordToSpellCheckerDictionary(params.misspelledWord);
              break;
            case "cut":
              wc.cut();
              break;
            case "copy":
              wc.copy();
              break;
            case "paste":
              wc.paste();
              break;
            case "select-all":
              wc.selectAll();
              break;
            case "open-link":
              // The menu click is the user's ask, so no press is needed as for a link the page opens.
              this.openInBrowser(params.linkURL, () => true);
              break;
            case "copy-link":
              this.deps.writeClipboard(params.linkURL);
              break;
            case "copy-image":
              wc.copyImageAt(params.x, params.y);
              break;
          }
        };
        return { label, enabled, click };
      });
      this.deps.menu.popup(this.deps.menu.build(items), w);
    });
  }

  /**
   * Hands the links `w` opens, and its navigations that leave it, to the browser, only right after a click or key
   * press in it: a screen can't open tabs by itself.
   */
  openLinksOnPress(w: Win, staysIn: (target: string) => boolean): void {
    const presses = userPresses();
    // Not `input-event`: that misses presses inside screens, which are frames of their own process.
    w.webContents.on("before-mouse-event", (_e, mouse) => presses.input(mouse));
    w.webContents.on("before-input-event", (_e, key) => presses.input(key));
    const open = (target: string) => this.openInBrowser(target, () => presses.take());
    w.webContents.setWindowOpenHandler(({ url: target }) => {
      open(target);
      return { action: "deny" };
    });
    w.webContents.on("will-navigate", (e, target) => {
      if (staysIn(target)) return;
      e.preventDefault();
      open(target);
    });
    w.webContents.on("will-frame-navigate", (e) => {
      if (e.isMainFrame) return;
      const current = e.frame?.url ?? "";
      if (
        staysInSubframe({
          target: e.url,
          current,
          parentUrl: e.frame?.parent?.url ?? null,
          initiatorUrl: e.initiator?.url ?? null,
          isDirectChild: e.frame?.parent === w.webContents.mainFrame,
          staysIn,
        })
      )
        return;
      e.preventDefault();
      // Not even on a press: an address can hold what a drawing shows, and an example's links are made up.
      if (isSealed(current)) return;
      // Only a loaded frame navigating itself can be a user clicking a link; a blank nested iframe never opens a tab.
      if (current !== "" && current !== "about:blank" && current !== "about:srcdoc") open(e.url);
    });
  }

  /** Zooms on ⌘+ and ⌘−, before a page, a drawing's frame or the menu gets the key, so one press is one step. */
  private zoomOnKeys(w: Win): void {
    w.webContents.on("before-input-event", (e, input) => {
      const zoom = zoomKey(input, this.deps.platform);
      if (!zoom) return;
      e.preventDefault();
      this.deps.zoom(zoom);
    });
  }

  /** Keeps macOS's own traffic lights, which don't zoom, in the middle of the title bar, which does. */
  placeTrafficLights(zoom: number): void {
    if (this.deps.platform !== "darwin" || !this.main || this.main.isDestroyed()) return;
    this.main.setWindowButtonPosition(trafficLightsAt(zoom));
  }

  /** Creates MoonVane's main window with split preload, sandboxed webPreferences, link guard and close behaviour. */
  createWindow(url: string): Win {
    const w = this.deps.createBrowserWindow({
      width: 1400,
      height: 900,
      title: "MoonVane",
      show: false,
      // MoonVane draws its own title bar (plan step 2b): on macOS the native traffic lights sit inside its 40px bar;
      // elsewhere the window is frameless with its menu bar hidden so MoonVane draws the same bar and traffic lights.
      ...(this.deps.platform === "darwin"
        ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: trafficLightsAt(1) }
        : { frame: false, autoHideMenuBar: true }),
      webPreferences: {
        preload: this.deps.preloads.main,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        // A hidden or minimised window keeps its timers and socket at full speed, so the app is current
        // the moment it is shown again.
        backgroundThrottling: false,
        // Chromium has the rules that keep a drawing from taking the keyboard and from scrolling the stage, but not yet
        // switched on. The second is one of its `ExperimentalPolicies`.
        enableBlinkFeatures: "BlockingFocusWithoutUserActivation,ExperimentalPolicies",
        additionalArguments: [KEYS_ARGUMENT + encodeURIComponent(JSON.stringify(this.deps.keys()))],
      },
    });
    w.once("ready-to-show", () => w.show());
    this.openLinksOnPress(w, (target) => staysInWindow(target, url));
    this.zoomOnKeys(w);
    this.attachContextMenu(w);
    w.on("close", (e) => {
      if (onWindowClose(this.deps.platform, this.deps.isQuitting()) === "hide") {
        e.preventDefault();
        const hide = () => {
          w.hide();
          this.closed = true;
          this.leaveDock();
        };
        if (w.isFullScreen()) {
          // Hidden in full screen, a window leaves its Space behind as a black screen.
          w.once("leave-full-screen", hide);
          w.setFullScreen(false);
        } else hide();
      } else if (!this.deps.isQuitting() && !this.deps.mayQuit()) {
        // Closed first, there would be no window left to ask in.
        e.preventDefault();
      }
    });
    w.on("closed", () => {
      this.main = null;
      this.notifyWindows();
      // The hidden panel would keep the app from quitting once its window is gone (Linux closes, macOS hides).
      this.panel?.destroy();
    });
    // Showing the window answers nothing; the user answers in the card there.
    w.on("focus", () => this.deps.alerts.onMainWindowFocused());
    this.main = w;
    this.notifyWindows();
    this.loadWindow(w, url, "MoonVane's window didn't load", "loading the window's page");
    return w;
  }

  /** Runs a window-chrome action on the main window for platforms where MoonVane draws the traffic lights. */
  controlMainWindow(action: WindowControlAction): void {
    if (!this.main || this.main.isDestroyed()) return;
    switch (action) {
      case "close":
        this.main.close();
        break;
      case "minimize":
        this.main.minimize();
        break;
      case "maximize":
        if (this.main.isMaximized()) this.main.unmaximize();
        else this.main.maximize();
        break;
    }
  }

  /** Takes MoonVane out of the Dock once only the Spark is left: without it, the Dock icon is the way back. */
  private leaveDock(): void {
    if (this.closed && this.tray) this.deps.setInDock(false);
  }

  showWindow(): void {
    if (!this.main) return;
    this.closed = false;
    this.deps.setInDock(true);
    if (this.main.isMinimized()) this.main.restore();
    this.main.show();
    this.main.focus();
  }

  /** Brings the window forward from another app on Needs you, open on the entry `id` or where ⌥⌘J lands. */
  jumpTo(id: string | null): void {
    // Another app is in front: on macOS, focus() alone doesn't take the keys from it.
    if (this.deps.platform === "darwin") this.deps.focusApp();
    this.showWindow();
    this.main?.webContents.send(this.deps.jumpChannel, id);
  }

  /** The menu-bar status ring: the Spark, with a dot while something waits, and a menu to answer or open them while minimised. */
  showTray(count: number, entries: readonly TrayEntry[]): void {
    if (!this.tray) return;
    // A dot, not the count beside it: in a full menu bar macOS hides an item that grows.
    if (this.deps.platform === "darwin") {
      this.tray.setImage(join(this.deps.iconsDir, count > 0 ? "trayWaitingTemplate.png" : "trayTemplate.png"));
    }
    this.tray.setToolTip(count > 0 ? `MoonVane · ${count} waiting` : "MoonVane · nothing waits");
    this.trayMenu = this.deps.menu.build(
      trayMenuTemplate(entries, this.deps.platform, {
        jumpTo: (id) => this.jumpTo(id),
        answerFromOutside: (sessionId, cardId, index) => this.deps.alerts.answerFromOutside(sessionId, cardId, index),
        showPanel: () => this.showPanel(),
        showWindow: () => this.showWindow(),
        quit: () => this.deps.quit(),
      }),
    );
    // On macOS a click opens the panel and a right-click the menu; Linux panels only ever show the menu.
    if (this.deps.platform !== "darwin") this.tray.setContextMenu(this.trayMenu);
  }

  /** Puts the Spark in the menu bar, or takes it out, as Settings › Needs you & alerts has it. */
  applyStatusRing(): void {
    if (!this.deps.statusRingEnabled()) {
      this.tray?.destroy();
      this.tray = null;
      this.deps.setInDock(true);
      return;
    }
    if (this.tray) return;
    this.tray = this.deps.createTray(trayIconSpec(this.deps.iconsDir, this.deps.platform));
    this.tray.on("click", () => this.showPanel());
    if (this.deps.platform === "darwin") {
      this.tray.on("right-click", () => this.trayMenu && this.tray?.popUpContextMenu(this.trayMenu));
    }
    this.deps.alerts.refreshTray();
  }

  /** The answer panel (DESIGN.md: 400×480) under the Spark, or near the pointer where the tray has no bounds. */
  showPanel(): void {
    if (!this.panel) this.panel = this.createPanel();
    const { width, height } = this.panel.getBounds();
    const at = panelAnchor(this.tray?.getBounds(), () => this.deps.screen.getCursorScreenPoint());
    const area = this.deps.screen.getDisplayNearestPoint(at).workArea;
    const { x, y } = clampPanelPosition({ width, height }, at, area);
    this.panel.setPosition(x, y);
    // As for ⌥⌘J: without the app's focus the panel never gets the keys, so it would never blur and go.
    if (this.deps.platform === "darwin") this.deps.focusApp();
    this.panel.show();
    this.panel.focus();
  }

  createPanel(): Win {
    const w = this.deps.createBrowserWindow({
      width: 400,
      height: 480,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: {
        preload: this.deps.preloads.panel,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    this.zoomOnKeys(w);
    this.attachContextMenu(w);
    // A panel, not a window: it goes when the user looks elsewhere.
    w.on("blur", () => w.hide());
    w.on("closed", () => {
      this.panel = null;
      this.notifyWindows();
    });
    this.panel = w;
    this.notifyWindows();
    this.loadWindow(w, PANEL_URL, "The answer panel didn't load", "loading the answer panel");
    return w;
  }

  /** Only the panel's own page. */
  fromPanel(e: IpcSenderEvent): boolean {
    return (
      this.panel !== null &&
      e.sender === this.panel.webContents &&
      e.senderFrame !== null &&
      e.senderFrame === this.panel.webContents.mainFrame &&
      e.senderFrame.url === PANEL_URL
    );
  }

  /** Holds `key`, ⌥⌘J or what is bound to it, for the whole system; false when another app holds it already. */
  holdJump(key: string): boolean {
    const accelerator = acceleratorOf(key);
    return (
      this.deps.globalShortcut.isRegistered(accelerator) ||
      this.deps.globalShortcut.register(accelerator, () => this.jumpTo(null))
    );
  }

  /** Leaves `key` to other apps again. */
  releaseJump(key: string): void {
    this.deps.globalShortcut.unregister(acceleratorOf(key));
  }

  /** At launch, ⌥⌘J as Settings › Keyboard has it; a key another app holds goes to the log. */
  applyJump(): void {
    const key = this.deps.keys()["window.nextCardAnywhere"];
    if (this.deps.systemJumpEnabled() && !this.holdJump(key)) {
      this.deps.log.warn(`${key} is taken by another app, so it won't bring MoonVane forward on the next waiting card`);
    }
  }

  /** Settings in the main window, from the application menu (⌘,). */
  openSettings(): void {
    this.askPage("settings:open");
  }

  /** The Tour in the main window, from the application menu (F1). */
  openTour(): void {
    this.askPage("tour:open");
  }

  /** Brings the main window up and has its page open a view. */
  private askPage(channel: "settings:open" | "tour:open"): void {
    this.showWindow();
    const page = this.main?.webContents;
    const ask = () => page?.send(channel);
    // A page still loading, at launch or after it ended, would never hear it.
    if (page?.isLoadingMainFrame()) page.once("did-finish-load", ask);
    else ask();
  }

  /**
   * Who may read and change the settings, sign-ins and paired phones: the main window's top frame on MoonVane's page, by
   * its exact address, so no frame in it and no other page can (decision 1666).
   */
  fromSettings(e: IpcSenderEvent): boolean {
    return (
      this.main !== null &&
      e.sender === this.main.webContents &&
      e.senderFrame !== null &&
      e.senderFrame === this.main.webContents.mainFrame &&
      e.senderFrame.url === PAGE_URL
    );
  }

  /** Installs MoonVane's application menu, with the keys as they are bound. */
  setMenu(): void {
    this.deps.menu.setApplication(
      this.deps.menu.build(
        appMenuTemplate({
          platform: this.deps.platform,
          appName: this.deps.appName,
          openSettings: () => this.openSettings(),
          openTour: () => this.openTour(),
          revealLogs: this.deps.revealLogs,
          copyDiagnostics: this.deps.copyDiagnostics,
          openFeedback: this.deps.openFeedback,
          zoom: this.deps.zoom,
          keys: this.deps.keys(),
        }),
      ),
    );
  }
}
