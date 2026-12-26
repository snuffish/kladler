// MoonVane: how the shell starts vc and treats the window. No Electron import here.

import { existsSync, realpathSync, renameSync, statSync } from "node:fs";
import { extname, isAbsolute, join, resolve } from "node:path";
import { PERMISSION_MODES, type PermissionMode } from "@moonvane/core/protocol";
import { EXAMPLE_SCHEME } from "../../shared/example.js";
import { foldersOf } from "../../shared/folders.js";
import type { SessionStart } from "../sessions/sessions.js";
import { MODELS } from "../settings/claude-settings.js";

/**
 * `@moonvane/core`'s built package folder: in a packaged app, staged under `resources/core/node_modules/@moonvane/core`;
 * else this repository's `packages/core` (`npm run core:build`).
 */
export function coreHome(kladlerRoot: string, packagedResources: string | null): string {
  return packagedResources
    ? join(packagedResources, "core", "node_modules", "@moonvane", "core")
    : resolve(kladlerRoot, "packages", "core");
}

/** MoonVane's native session host module (utilityProcess entrypoint). */
export function sessionHost(kladlerRoot: string, packagedResources: string | null): string {
  return join(coreHome(kladlerRoot, packagedResources), "dist", "session", "session-host.js");
}

/** The Azure DevOps sync process (plan M3, R2): in a packaged app, in its resources; else this repository's build. */
export function devOpsSyncPath(kladlerRoot: string, packagedResources: string | null): string {
  const home = packagedResources
    ? join(packagedResources, "azure-devops")
    : resolve(kladlerRoot, "packages", "azure-devops");
  return join(home, "dist", "sync.js");
}

/**
 * Claude's read-only host process: in a packaged app, inside the staged `@moonvane/core` package; else this
 * repository's build of core (`npm run core:build`).
 */
export function readOnlyHost(kladlerRoot: string, packagedResources: string | null): string {
  return join(coreHome(kladlerRoot, packagedResources), "dist", "read-only-host.js");
}

/**
 * The folder a session runs in, as an absolute path. A relative `--dir` is taken from where the user ran `npm start`
 * (`INIT_CWD`), not this repository. A folder that is not there fails here: a utilityProcess given a missing `cwd`
 * crashes Chromium with a bare `chdir` check.
 */
export function projectFolder(dir: string, base: string): string {
  const path = resolve(base, dir);
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat) throw new Error(`The project folder ${path} does not exist.`);
  if (!stat.isDirectory()) throw new Error(`${path} is a file, not a folder. Open a project folder.`);
  return path;
}

/**
 * A folder path from `folders:dropped`, checked where it enters main: must be an absolute path with no NUL bytes or
 * `..` traversal segments that resolves via `realpathSync` to an existing directory on disk.
 */
export function droppedFolder(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.includes("\0") || !isAbsolute(raw)) return null;
  if (raw.split(/[/\\]/).includes("..")) return null;
  try {
    const real = realpathSync(raw);
    return statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/**
 * The folders main handed the page (picked, dropped, recent, fix worktrees or from History) and the ones its sessions
 * run in or were started in, or a coordinator works in: the only folders the page may start a session or run a plan in, or ask Claude Code's settings for. A page
 * that names any other folder is refused, even one that exists. A session's folder stays known once it was checked while
 * the session was listed, so a plan being written in it can still be saved after the session is archived. A teammate's
 * pull request (`readOnly`) isn't remembered.
 */
export class KnownFolders {
  private handed = new Set<string>();

  constructor(
    private running: () => readonly {
      cwd: string;
      folders?: string[];
      worktreeOf?: { folder: string };
      readOnly?: boolean;
    }[],
  ) {}

  /** Remembers folders as main hands them to the page. */
  hand(paths: readonly string[]): void {
    for (const p of paths) this.handed.add(resolve(p));
  }

  /** The folder `cwd` the page sent, checked: a string, a folder that exists, and one main knows. */
  check(cwd: unknown, base: string): string {
    if (typeof cwd !== "string") throw new Error("A session's folder must be a string");
    const path = projectFolder(cwd, base);
    if (this.knows(path)) return path;
    // A dropped symlink is canonicalized via realpathSync before `hand`: match its real directory too.
    const real = realpathSync(path);
    if (this.knows(real)) return real;
    throw new Error(`${path} isn't a folder you picked, dropped or worked in, so MoonVane won't start Claude there.`);
  }

  private knows(path: string): boolean {
    const here = this.running().filter((s) => foldersOf(s).includes(path) || s.worktreeOf?.folder === path);
    // Main's own session list is the evidence, never the page's word for it.
    if (here.some((s) => !s.readOnly)) this.handed.add(path);
    return here.length > 0 || this.handed.has(path);
  }
}

/** vc's flags that pick where a session starts from; a restart resumes instead, so it drops them. */
const START_FLAGS = ["--fork", "--brief", "--continue", "--force"];
const TAKES_VALUE = new Set(["--fork", "--brief", "--permission-mode", "--model"]);

/**
 * vc's arguments for one session: the launch's own (after `--`), with the session's permission mode and model from
 * home in place of the launch's (step 5), and on a restart `--resume` with the Claude Code session it last
 * ran in place of the flags that start it from somewhere (plan 7b), or History's `--fork` from a past one.
 * `--read-only` goes with every start of a session that may only read (decision 0050), which never starts where the
 * launch does. `--coordinator` goes with every start of a coordinator (decision 0071), which runs in no mode and on a
 * model of its own, whatever the launch asked for. `--started-by-coordinator` goes with every start of a session one
 * started, which begins in its own worktree and not where the launch does. `worktreeOf` is the repository whose worktree MoonVane made the session's folder as; null for any other.
 * `inWorktree` holds for a folder inside such a worktree too, which begins there as well.
 */
export function sessionArgs(
  extra: readonly string[],
  start: SessionStart,
  worktreeOf: string | null,
  inWorktree = worktreeOf !== null,
): string[] {
  const { resume, mode, model, from, readOnly, coordinator, startedByCoordinator, disallowedTools } = start;
  const chosen = [...(mode ? ["--permission-mode", mode] : []), ...(model ? ["--model", model] : [])];
  const ownStart = resume || from || readOnly || coordinator || startedByCoordinator || inWorktree;
  const drop = new Set([
    ...(ownStart ? START_FLAGS : []),
    ...(coordinator ? ["--permission-mode", "--model"] : []),
    ...chosen.filter((a) => a.startsWith("--")),
  ]);
  const origin = resume ? ["--resume", resume] : from ? ["--fork", from] : [];
  const kind = [
    ...(readOnly ? ["--read-only"] : []),
    ...(coordinator ? ["--coordinator"] : []),
    ...(startedByCoordinator ? ["--started-by-coordinator"] : []),
    ...(worktreeOf !== null ? ["--worktree-of", worktreeOf] : []),
    ...(disallowedTools ?? []).flatMap((tool) => ["--disallow-tool", tool]),
  ];
  return [...without(extra, drop), ...origin, ...chosen, ...kind];
}

/** The launch's arguments without the flags in `drop` and their values. */
function without(extra: readonly string[], drop: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (let i = 0; i < extra.length; i++) {
    const arg = extra[i] ?? "";
    const flag = arg.split("=")[0] ?? arg;
    if (!drop.has(flag)) out.push(arg);
    else if (TAKES_VALUE.has(flag) && !arg.includes("=")) i++;
  }
  return out;
}

/** A model from the page or the open sessions file, checked where it enters main; null asks for the user's own. */
export function modelOf(model: unknown): (typeof MODELS)[number] | null {
  if (model === null || model === undefined) return null;
  const known = MODELS.find((m) => m === model);
  if (!known) throw new Error(`A session's model must be one of ${MODELS.join(", ")}`);
  return known;
}

/** A permission mode from the page, checked where it enters main; null asks for the user's own default. */
export function modeOf(mode: unknown): PermissionMode | null {
  if (mode === null || mode === undefined) return null;
  const known = PERMISSION_MODES.find((m) => m === mode);
  if (!known) throw new Error(`A session's mode must be one of ${PERMISSION_MODES.join(", ")}`);
  return known;
}

/** MoonVane serves vc's page itself on this origin (plan 0d4a); `app` is registered as a standard, secure scheme. */
export const PAGE_ORIGIN = "app://kladler";
export const PAGE_URL = `${PAGE_ORIGIN}/`;
const PANEL_PATH = "/panel.html";
/** The menu-bar answer panel's page (plan M2, N3b2), a second entry of the same build. */
export const PANEL_URL = `${PAGE_ORIGIN}${PANEL_PATH}`;
const PAGES: Record<string, string> = {
  "/": "index.html",
  [PANEL_PATH]: "panel.html",
};

/**
 * The page's strict Content Security Policy: native rendering only, and drawings with code and the Tour's example in
 * frames of their own.
 */
export const PAGE_CSP =
  "default-src 'self'; frame-src 'self' drawing: example:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
  "script-src 'self'; worker-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/**
 * What keeps the window off the network, whatever runs in it (decision 0095): the content policy above stops neither
 * DNS prefetch nor WebRTC. No name or address resolves, and WebRTC sends no UDP, which skips the resolver. Main's own
 * requests are Node's and don't pass here. Off macOS, Chromium still gets its spelling dictionaries from Google.
 */
export const NO_NETWORK = {
  hostRules: "MAP * ~NOTFOUND , EXCLUDE *.gvt1.com",
  webRtc: "disable_non_proxied_udp",
} as const;

const PAGE_TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/** A file of the build and what it is served as. */
export type PageFile = { path: string; type: string };

/** The built asset that `pathname` names, `/assets/<name>`; null for anything else. */
function assetFile(webDist: string, pathname: string): PageFile | null {
  // Shiki and its grammars sit in assets/highlight (decision 0024); no other folder is served.
  const [, name] = /^\/assets\/((?:highlight\/)?\w[\w.-]*)$/.exec(pathname) ?? [];
  const type = name && PAGE_TYPES[extname(name)];
  return name && type ? { path: join(webDist, "assets", name), type } : null;
}

/**
 * The file of vc's built page (`webDist`) that a page URL names: `/` is index.html, `/assets/<name>` a built asset.
 * Null for anything else, so nothing outside the build is ever served.
 */
export function pageFile(webDist: string, url: string): PageFile | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (`${u.protocol}//${u.host}` !== PAGE_ORIGIN) return null;
  const page = PAGES[u.pathname];
  return page ? { path: join(webDist, page), type: "text/html; charset=utf-8" } : assetFile(webDist, u.pathname);
}

/**
 * Whether a top-level navigation stays in the window: only the page's own scheme and host. Node gives a URL of a
 * scheme it doesn't know the origin "null", so origins can't be compared here.
 */
export function staysInWindow(target: string, pageUrl: string): boolean {
  try {
    const t = new URL(target);
    const p = new URL(pageUrl);
    return t.protocol === p.protocol && t.host === p.host;
  } catch {
    return false;
  }
}

/** A drawing with code (decision 0095): each has a host of its own, so each gets an origin and a process of its own. */
export const DRAWING_SCHEME = "drawing";

export const isDrawing = (url: string): boolean => url.startsWith(`${DRAWING_SCHEME}://`);

/** What a drawing may do: run what is written in it, and nothing that reaches past its frame. */
export const DRAWING_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
  // No `media-src`: a drawing makes no sound (`insideFrame` takes the other ways).
  "font-src drawing:; form-action 'none'; base-uri 'none'; sandbox allow-scripts; " +
  // A `javascript:` address would run in a frame before main can end the drawing for it. `insideFrame` lets the rest by.
  "require-trusted-types-for 'script'; trusted-types default";

/**
 * Answers a drawing's request: `?page=` holds the page itself, and `/font/<name>` is one of MoonVane's bundled fonts.
 * Null for anything else.
 */
export function drawingFile(webDist: string, url: string): { page: string } | { font: string } | null {
  if (!isDrawing(url)) return null;
  const { pathname, searchParams } = new URL(url);
  const [, name] = /^\/font\/(\w[\w.-]*\.woff2)$/.exec(pathname) ?? [];
  if (name) return { font: join(webDist, "assets", name) };
  const page = pathname === "/" ? searchParams.get("page") : null;
  return page === null ? null : { page };
}

/** The Tour's example (decision 1750): the app on made-up data. Each has a host of its own, so its storage starts empty. */
export const isExample = (url: string): boolean => url.startsWith(`${EXAMPLE_SCHEME}://`);

/** Whether `url` is a frame that is sealed off: it goes nowhere, opens nothing and gets nothing from the system. */
export const isSealed = (url: string): boolean => isDrawing(url) || isExample(url);

/** What the example may do: run MoonVane's own build and nothing else, inside the window's page only. */
export const EXAMPLE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; " +
  `worker-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors ${PAGE_ORIGIN}; ` +
  "sandbox allow-scripts allow-same-origin allow-forms";

/** The file an example's address names: its page, or an asset of the build. Null for anything else. */
export function exampleFile(webDist: string, url: string): PageFile | null {
  if (!isExample(url)) return null;
  const { pathname } = new URL(url);
  if (pathname === "/") return { path: join(webDist, "example.html"), type: "text/html; charset=utf-8" };
  return assetFile(webDist, pathname);
}

const BLANK_URLS = new Set(["", "about:blank", "about:srcdoc"]);

function isLoopbackHttp(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port !== "";
  } catch {
    return false;
  }
}

/**
 * Whether a subframe navigation may proceed inside its frame (`will-frame-navigate`):
 * - `about:blank` / `about:srcdoc`, or a URL that stays in the window itself
 * - Same-origin navigation within an already loaded subframe
 * - A direct child frame of the main window loaded by MoonVane's own page onto a loopback port (screens and Live)
 * - Initial load of a nested iframe staying on its parent frame's origin
 * - A drawing with code or an example that the page puts in a frame of its own; it can't go anywhere from there itself
 * Off-origin external URLs, `file:`, and unauthorized `127.0.0.1:*` ports are refused.
 */
export function staysInSubframe(nav: {
  target: string;
  current: string;
  parentUrl: string | null;
  initiatorUrl: string | null;
  isDirectChild: boolean;
  staysIn: (url: string) => boolean;
}): boolean {
  const pageInitiated = nav.initiatorUrl !== null && nav.staysIn(nav.initiatorUrl);
  if (isSealed(nav.current) && !pageInitiated) return false;
  if (BLANK_URLS.has(nav.target) || nav.staysIn(nav.target)) return true;
  if (nav.isDirectChild && (isLoopbackHttp(nav.target) || isSealed(nav.target))) {
    // The page itself may load or switch its screen/Live iframes; on initial mount Chromium may omit `initiator`.
    if (pageInitiated || (BLANK_URLS.has(nav.current) && nav.initiatorUrl === null)) return true;
  }
  if (!BLANK_URLS.has(nav.current)) return staysInWindow(nav.target, nav.current);
  if (nav.parentUrl !== null && !BLANK_URLS.has(nav.parentUrl)) return staysInWindow(nav.target, nav.parentUrl);
  return false;
}

/**
 * Links the shell hands to the system: web pages, and the Claude app's `claude:` links (vc's hand-over page, issue
 * 590). Never file:, javascript: or any other scheme.
 */
export function opensExternally(target: string): boolean {
  try {
    const { protocol } = new URL(target);
    return protocol === "http:" || protocol === "https:" || protocol === "claude:";
  } catch {
    return false;
  }
}

/**
 * Whether a frame on `requestingUrl` gets a web permission: only MoonVane's own pages, and only to copy text. vc's
 * screens and the Live pane (loopback frames) and anything they embed get no camera, microphone, location,
 * notifications or any other.
 */
export function allowsPermission(permission: string, requestingUrl: string): boolean {
  return permission === "clipboard-sanitized-write" && staysInWindow(requestingUrl, PAGE_URL);
}

/** How long a press lets a link open: as long as Chromium's own user activation lasts. */
const PRESS_MS = 5000;

/** The part of Electron's mouse and keyboard input events a press is told by. */
type Input = { type: string; key?: string; isAutoRepeat?: boolean };

/**
 * A window's presses, for opening links: a mouse button going down, or Enter (which follows a focused link),
 * in the page or in any of its frames. Space is excluded so typing prose in chat does not arm `window.open`.
 * `take` says whether one came in the last few seconds and uses it up, so a press opens one link at most.
 */
export function userPresses(): { input(e: Input): void; take(): boolean } {
  let at = Number.NEGATIVE_INFINITY;
  return {
    input(e) {
      const key = e.type === "keyDown" && !e.isAutoRepeat && e.key === "Enter";
      if (e.type === "mouseDown" || key) at = Date.now();
    },
    take() {
      const pressed = Date.now() - at < PRESS_MS;
      at = Number.NEGATIVE_INFINITY;
      return pressed;
    },
  };
}

/**
 * What closing the main window does. On macOS it hides, and MoonVane lives on in the menu bar. Once the app is
 * quitting, and always elsewhere, the window closes, and the last one closed quits the app.
 */
export function onWindowClose(platform: NodeJS.Platform, quitting: boolean): "hide" | "close" {
  return platform === "darwin" && !quitting ? "hide" : "close";
}

/** Whether the launch passed `--user-data-dir` (before any `--` forwarded to vc). */
export function hasUserDataDirSwitch(argv: readonly string[], hasCommandLineSwitch: boolean): boolean {
  if (hasCommandLineSwitch) return true;
  const stop = argv.indexOf("--");
  const own = stop === -1 ? argv : argv.slice(0, stop);
  return own.some((arg) => arg === "--user-data-dir" || arg.startsWith("--user-data-dir="));
}

/**
 * The profile folder to pin `userData` to, or null to keep Electron's own: `MoonVane` on macOS, and on Linux an ASCII
 * folder that keeps Chromium's state out of `~/.config` itself (decision 0006). An explicit `--user-data-dir` always
 * wins so fresh-profile runs stay isolated.
 */
export function pinnedUserDataDir(
  platform: NodeJS.Platform,
  appData: string,
  explicitUserDataDir: boolean,
): string | null {
  if (explicitUserDataDir) return null;
  if (platform === "darwin") return join(appData, "MoonVane");
  if (platform === "linux") return join(appData, "moonvane");
  return null;
}

/**
 * Moves the profile and log folders Klådler used, and its `~/.kladler` of saved screens, to MoonVane's names, once:
 * each move happens only when the old folder exists and the new one doesn't (decision 0038). Returns the moves it made. A move that fails throws, so the
 * launch stops instead of starting on an empty profile.
 */
export function moveKladlerProfile(
  platform: NodeJS.Platform,
  appData: string,
  home: string,
  explicitUserDataDir: boolean,
): { from: string; to: string }[] {
  if (explicitUserDataDir) return [];
  const profile =
    platform === "darwin"
      ? [
          { from: join(appData, "Klådler"), to: join(appData, "MoonVane") },
          { from: join(home, "Library", "Logs", "Klådler"), to: join(home, "Library", "Logs", "MoonVane") },
        ]
      : platform === "linux"
        ? [{ from: join(appData, "kladler"), to: join(appData, "moonvane") }]
        : [];
  const moves = [...profile, { from: join(home, ".kladler"), to: join(home, ".moonvane") }];
  const due = moves.filter(({ from, to }) => existsSync(from) && !existsSync(to));
  for (const { from, to } of due) renameSync(from, to);
  return due;
}

/**
 * Where MoonVane writes its log files: `~/Library/Logs/MoonVane` on macOS, and `profileLogs` (`<userData>/logs`) on
 * other platforms or when `--user-data-dir` isolates the run.
 */
export function appLogsDir(
  platform: NodeJS.Platform,
  home: string,
  profileLogs: string,
  explicitUserDataDir: boolean,
): string {
  return platform === "darwin" && !explicitUserDataDir ? join(home, "Library", "Logs", "MoonVane") : profileLogs;
}
