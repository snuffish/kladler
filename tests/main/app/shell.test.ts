import { mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  allowsPermission,
  appLogsDir,
  coreHome,
  devOpsSyncPath,
  droppedFolder,
  EXAMPLE_CSP,
  hasUserDataDirSwitch,
  isExample,
  KnownFolders,
  modelOf,
  modeOf,
  moveKladlerProfile,
  onWindowClose,
  opensExternally,
  PAGE_CSP,
  PAGE_ORIGIN,
  PAGE_URL,
  pageFile,
  pinnedUserDataDir,
  projectFolder,
  readOnlyHost,
  sessionArgs,
  sessionHost,
  staysInSubframe,
  staysInWindow,
  userPresses,
} from "../../../src/main/app/shell.js";
import type { SessionStart } from "../../../src/main/sessions/sessions.js";
import { exampleFor, windowAround } from "../../../src/shared/example.js";

/** A session's arguments in a folder that is no worktree of MoonVane's. */
const argsOf = (extra: string[], start: SessionStart) => sessionArgs(extra, start, null);

describe("shell.ts", () => {
  it("finds core and its session host in a packaged app's resources, else in this repository", () => {
    expect(coreHome("/p/kladler", null)).toBe("/p/kladler/packages/core");
    expect(coreHome("/p/kladler", "/Applications/MoonVane.app/Contents/Resources")).toBe(
      "/Applications/MoonVane.app/Contents/Resources/core/node_modules/@moonvane/core",
    );
    expect(sessionHost("/p/kladler", null)).toBe("/p/kladler/packages/core/dist/session/session-host.js");
    expect(sessionHost("/p/kladler", "/R")).toBe("/R/core/node_modules/@moonvane/core/dist/session/session-host.js");
  });

  it("finds the Azure DevOps sync in a packaged app's resources, else in this repository's build", () => {
    expect(devOpsSyncPath("/p/kladler", null)).toBe("/p/kladler/packages/azure-devops/dist/sync.js");
    expect(devOpsSyncPath("/p/kladler", "/R")).toBe("/R/azure-devops/dist/sync.js");
  });

  it("finds Claude's read-only host in the staged core package when packaged, else in this repository's build", () => {
    expect(readOnlyHost("/p/kladler", null)).toBe("/p/kladler/packages/core/dist/read-only-host.js");
    expect(readOnlyHost("/p/kladler", "/R")).toBe("/R/core/node_modules/@moonvane/core/dist/read-only-host.js");
  });

  it("takes the project folder from where npm start ran, and refuses one that is missing or a file", () => {
    const base = mkdtempSync(join(tmpdir(), "kladler-dir-"));
    writeFileSync(join(base, "notes.txt"), "");
    expect(projectFolder(".", base)).toBe(base);
    expect(projectFolder(base, "/elsewhere")).toBe(base);
    expect(() => projectFolder("my-app", base)).toThrow(`The project folder ${join(base, "my-app")} does not exist.`);
    expect(() => projectFolder("notes.txt", base)).toThrow("is a file, not a folder");
  });

  it("restarts a session with the launch's settings, resuming it in place instead of where it first started", () => {
    const id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    const resume = (extra: string[]) =>
      argsOf(extra, {
        resume: id,
        mode: null,
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      });
    expect(resume(["--permission-mode", "plan", "--brief", "Fix it", "--return-to=desktop"])).toEqual([
      "--permission-mode",
      "plan",
      "--return-to=desktop",
      "--resume",
      id,
    ]);
    expect(resume(["--fork=abc", "--continue", "--force"])).toEqual(["--resume", id]);
  });

  it("continues from a past session with --fork in place of where the launch starts", () => {
    const id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    expect(
      argsOf(["--brief", "Fix it", "--return-to=desktop"], {
        resume: null,
        mode: null,
        model: null,
        from: id,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      }),
    ).toEqual(["--return-to=desktop", "--fork", id]);
  });

  it("starts a read-only session in its own folder, not where the launch starts", () => {
    const start = {
      resume: null,
      mode: null,
      model: null,
      from: null,
      readOnly: true,
      coordinator: false,
      startedByCoordinator: false,
    };
    expect(argsOf(["--fork", "abc", "--return-to=desktop"], start)).toEqual(["--return-to=desktop", "--read-only"]);
  });

  it("starts a coordinator as one, in no mode and on no model the launch asked for", () => {
    const start = {
      resume: null,
      mode: null,
      model: null,
      from: null,
      readOnly: false,
      coordinator: true,
      startedByCoordinator: false,
    };
    const extra = ["--permission-mode", "auto", "--model=opus", "--brief", "Fix it", "--return-to=desktop"];
    expect(argsOf(extra, start)).toEqual(["--return-to=desktop", "--coordinator"]);
    const id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    expect(argsOf([], { ...start, resume: id })).toEqual(["--resume", id, "--coordinator"]);
  });

  it("tells a session's host that a coordinator started it, and whose worktree its folder is", () => {
    const start = { resume: null, mode: "plan", model: null, from: null, readOnly: false, coordinator: false } as const;
    // Not where the launch starts: that would run every one of them on one past conversation, in its folder.
    expect(sessionArgs(["--fork", "abc"], { ...start, startedByCoordinator: true }, "/work/shop-web")).toEqual([
      ...["--permission-mode", "plan", "--started-by-coordinator", "--worktree-of", "/work/shop-web"],
    ]);
  });

  it("starts one in its worktree, not where the launch starts, also once its coordinator is gone", () => {
    const start = { resume: null, mode: null, model: null, from: null, readOnly: false, coordinator: false };
    const args = sessionArgs(["--fork", "abc"], { ...start, startedByCoordinator: false }, "/work/shop-web");
    expect(args).toEqual(["--worktree-of", "/work/shop-web"]);
    // In a subfolder of its worktree, which is no worktree itself.
    expect(sessionArgs(["--fork", "abc"], { ...start, startedByCoordinator: false }, null, true)).toEqual([]);
  });

  it("starts a session in the sheet's mode and model instead of the launch's, and passes the launch's on otherwise", () => {
    const extra = ["--permission-mode", "plan", "--brief", "Fix it"];
    expect(
      argsOf(extra, {
        resume: null,
        mode: null,
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      }),
    ).toEqual(extra);
    expect(
      argsOf(extra, {
        resume: null,
        mode: "acceptEdits",
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      }),
    ).toEqual(["--brief", "Fix it", "--permission-mode", "acceptEdits"]);
    expect(
      argsOf(["--model", "opus", "--brief", "Fix it"], {
        resume: null,
        mode: null,
        model: "sonnet",
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
      }),
    ).toEqual(["--brief", "Fix it", "--model", "sonnet"]);
    expect(modelOf(undefined)).toBeNull();
    expect(modelOf("haiku")).toBe("haiku");
    expect(() => modelOf("--fork")).toThrow(/must be one of/);
    expect(modeOf(undefined)).toBeNull();
    expect(modeOf("auto")).toBe("auto");
    expect(() => modeOf("bypassPermissions")).toThrow(/must be one of/);
    expect(
      argsOf([], {
        resume: null,
        mode: null,
        model: null,
        from: null,
        readOnly: false,
        coordinator: false,
        startedByCoordinator: false,
        disallowedTools: ["mcp__ado", "mcp__ado__*"],
      }),
    ).toEqual(["--disallow-tool", "mcp__ado", "--disallow-tool", "mcp__ado__*"]);
  });

  it("keeps only vc's origin in the window and hands http(s) links out", () => {
    const app = "http://127.0.0.1:5173/";
    expect(staysInWindow("http://127.0.0.1:5173/?x=1", app)).toBe(true);
    expect(staysInWindow("http://127.0.0.1:5174/", app)).toBe(false);
    expect(staysInWindow("not a url", app)).toBe(false);
    expect(staysInWindow("app://kladler/?x=1", PAGE_URL)).toBe(true);
    // Node gives both of these the origin "null": comparing origins would let them in.
    expect(staysInWindow("app://evil/", PAGE_URL)).toBe(false);
    expect(staysInWindow("foo://kladler/", PAGE_URL)).toBe(false);
    expect(opensExternally("https://example.com/")).toBe(true);
    expect(opensExternally("file:///etc/passwd")).toBe(false);
    expect(opensExternally("javascript:alert(1)")).toBe(false);
    // The Claude app's links, which vc's hand-over page offers (issue 590); no other app's scheme.
    expect(opensExternally("claude://resume?session=abc")).toBe(true);
    expect(opensExternally("vscode://file/etc/passwd")).toBe(false);
  });

  it("accepts only folders main handed the page or its sessions run in, and refuses any other with a clear error", () => {
    const home = mkdtempSync(join(tmpdir(), "kladler-known-"));
    const [picked, running, other] = ["picked", "running", "other"].map((n) => join(home, n));
    for (const f of [picked, running, other]) mkdirSync(f ?? "");
    const known = new KnownFolders(() => [{ cwd: running ?? "" }]);
    expect(() => known.check(picked, home)).toThrow("isn't a folder you picked, dropped or worked in");
    known.hand([picked ?? ""]);
    expect(known.check(picked, home)).toBe(picked);
    // Relative to home, as the page may send it.
    expect(known.check("picked", home)).toBe(picked);
    expect(known.check(running, home)).toBe(running);
    // It exists, but main never handed it out.
    expect(() => known.check(other, home)).toThrow(`${other} isn't a folder you picked, dropped or worked in`);
    expect(() => known.check(join(home, "gone"), home)).toThrow("does not exist");
    expect(() => known.check(42, home)).toThrow("A session's folder must be a string");
  });

  it("knows each folder a coordinator works in, as home starts from the one a session of its is for", () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-folders-")));
    const [web, api] = [join(home, "shop-web"), join(home, "shop-api")];
    for (const folder of [web, api]) mkdirSync(folder);
    const known = new KnownFolders(() => [{ cwd: web, folders: [api] }]);
    expect([web, api].map((folder) => known.check(folder, home))).toEqual([web, api]);
    // The folder a session's worktree is of is where the next one starts.
    const tree = new KnownFolders(() => [{ cwd: api, worktreeOf: { folder: web } }]);
    expect(tree.check(web, home)).toBe(web);
  });

  it("keeps a session's folder after the session is archived, only when main saw the session run there", () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-archived-")));
    const folder = (name: string) => {
      mkdirSync(join(home, name));
      return join(home, name);
    };
    const [asked, unasked, teammates] = [folder("asked"), folder("unasked"), folder("teammates")];
    let listed = [
      { cwd: asked },
      { cwd: unasked },
      { cwd: teammates, readOnly: true, coordinator: false, startedByCoordinator: false },
    ];
    const known = new KnownFolders(() => listed);
    expect(known.check(asked, home)).toBe(asked);
    expect(known.check(teammates, home)).toBe(teammates);
    listed = [];
    expect(known.check(asked, home)).toBe(asked);
    expect(() => known.check(unasked, home)).toThrow("isn't a folder you picked, dropped or worked in");
    expect(() => known.check(teammates, home)).toThrow("isn't a folder you picked, dropped or worked in");
    // Asking doesn't make a folder known.
    expect(() => known.check(unasked, home)).toThrow("isn't a folder you picked, dropped or worked in");
  });

  it("validates and canonicalizes dropped folder paths, refusing files, missing paths and traversals", () => {
    const home = mkdtempSync(join(tmpdir(), "kladler-drop-"));
    const realDir = join(home, "real-project");
    const linkDir = join(home, "linked-project");
    const file = join(home, "readme.md");
    mkdirSync(realDir);
    symlinkSync(realDir, linkDir);
    writeFileSync(file, "hello");
    expect(droppedFolder(realDir)).toBe(realpathSync(realDir));
    // A dropped symlink canonicalizes to its real directory and still passes KnownFolders.check.
    const canonical = droppedFolder(linkDir);
    expect(canonical).toBe(realpathSync(realDir));
    const known = new KnownFolders(() => []);
    if (canonical) known.hand([canonical]);
    expect(known.check(linkDir, home)).toBe(realpathSync(realDir));
    expect(droppedFolder(file)).toBeNull();
    expect(droppedFolder(join(home, "does-not-exist"))).toBeNull();
    expect(droppedFolder("relative/path")).toBeNull();
    expect(droppedFolder(`${realDir}/../real-project`)).toBeNull();
    expect(droppedFolder(`${realDir}\0`)).toBeNull();
    expect(droppedFolder("")).toBeNull();
    expect(droppedFolder(42)).toBeNull();
  });

  it("keeps subframes on their own origin and refuses unasked external, file: or cross-port navigations", () => {
    const staysIn = (u: string) => staysInWindow(u, PAGE_URL);
    // Initial screen and Live iframe loads from MoonVane's page (with or without initiator on first mount).
    expect(
      staysInSubframe({
        target: "http://127.0.0.1:5100/cap/secret/1/",
        current: "",
        parentUrl: PAGE_URL,
        initiatorUrl: PAGE_URL,
        isDirectChild: true,
        staysIn,
      }),
    ).toBe(true);
    expect(
      staysInSubframe({
        target: "http://127.0.0.1:5200/",
        current: "about:blank",
        parentUrl: PAGE_URL,
        initiatorUrl: null,
        isDirectChild: true,
        staysIn,
      }),
    ).toBe(true);
    // Switching a direct child iframe to another loopback port when initiated by MoonVane's own page.
    expect(
      staysInSubframe({
        target: "http://127.0.0.1:5201/",
        current: "http://127.0.0.1:5200/",
        parentUrl: PAGE_URL,
        initiatorUrl: PAGE_URL,
        isDirectChild: true,
        staysIn,
      }),
    ).toBe(true);
    // In-origin navigation inside a Live iframe or nested iframe stays allowed.
    expect(
      staysInSubframe({
        target: "http://127.0.0.1:5200/settings",
        current: "http://127.0.0.1:5200/",
        parentUrl: PAGE_URL,
        initiatorUrl: "http://127.0.0.1:5200/",
        isDirectChild: true,
        staysIn,
      }),
    ).toBe(true);
    expect(
      staysInSubframe({
        target: "http://127.0.0.1:5200/nested",
        current: "",
        parentUrl: "http://127.0.0.1:5200/frame",
        initiatorUrl: "http://127.0.0.1:5200/frame",
        isDirectChild: false,
        staysIn,
      }),
    ).toBe(true);
    // Off-origin external, file:, or unauthorized loopback port navigation from a subframe is refused.
    for (const target of ["https://evil.example/", "file:///etc/passwd", "http://127.0.0.1:9999/"]) {
      expect(
        staysInSubframe({
          target,
          current: "http://127.0.0.1:5200/",
          parentUrl: PAGE_URL,
          initiatorUrl: "http://127.0.0.1:5200/",
          isDirectChild: true,
          staysIn,
        }),
      ).toBe(false);
      expect(
        staysInSubframe({
          target,
          current: "",
          parentUrl: "http://127.0.0.1:5200/frame",
          initiatorUrl: "http://127.0.0.1:5200/frame",
          isDirectChild: false,
          staysIn,
        }),
      ).toBe(false);
    }
    // A window that stays nowhere (`staysIn = () => false`) refuses loopback subframes too.
    expect(
      staysInSubframe({
        target: "http://127.0.0.1:5200/",
        current: "about:blank",
        parentUrl: "app://kladler/panel.html",
        initiatorUrl: "app://kladler/panel.html",
        isDirectChild: true,
        staysIn: () => false,
      }),
    ).toBe(false);
  });

  it("lets the page frame a drawing with code, and the drawing go nowhere", () => {
    const drawing = "drawing://d1/?page=x";
    const goes = (target: string, current: string, initiatorUrl: string | null, isDirectChild = true) =>
      staysInSubframe({
        target,
        current,
        parentUrl: PAGE_URL,
        initiatorUrl,
        isDirectChild,
        staysIn: (u) => staysInWindow(u, PAGE_URL),
      });
    expect(goes(drawing, "", PAGE_URL)).toBe(true);
    expect(goes(drawing, "", null)).toBe(true);
    expect(goes("drawing://d1/?page=y", drawing, PAGE_URL)).toBe(true);
    for (const target of ["drawing://d1/?page=y", "about:blank", PAGE_URL, "https://a.example/?secret"]) {
      expect(goes(target, drawing, drawing), target).toBe(false);
      expect(goes(target, drawing, null), target).toBe(false);
    }
    expect(goes(drawing, "", drawing, false)).toBe(false);
  });

  it("lets the page frame the Tour's example, and the example go nowhere", () => {
    const example = "example://x-1/";
    const goes = (target: string, current: string, initiatorUrl: string | null, isDirectChild = true) =>
      staysInSubframe({
        ...{ target, current, initiatorUrl, isDirectChild },
        parentUrl: PAGE_URL,
        staysIn: (u) => staysInWindow(u, PAGE_URL),
      });
    expect(goes(example, "", PAGE_URL)).toBe(true);
    expect(goes("example://x-2/", example, PAGE_URL)).toBe(true);
    for (const target of [example, "example://x-2/", "about:blank", PAGE_URL, "drawing://d1/", "https://a.example/"]) {
      expect(goes(target, example, example), target).toBe(false);
      expect(goes(target, example, null), target).toBe(false);
    }
    expect(goes(example, "", example, false)).toBe(false);
  });

  it("lets the page frame drawings and examples and nothing else, and only the page frame an example", () => {
    const sources = (csp: string, name: string) => new RegExp(`${name} ([^;]*)`).exec(csp)?.[1];
    expect(sources(PAGE_CSP, "frame-src")).toBe("'self' drawing: example:");
    expect(sources(PAGE_CSP, "frame-ancestors")).toBe("'none'");
    expect(sources(EXAMPLE_CSP, "frame-ancestors")).toBe(PAGE_ORIGIN);
    // A frame of its own would need `frame-src`, and a request `connect-src`: both fall back to this.
    expect(sources(EXAMPLE_CSP, "default-src")).toBe("'none'");
    expect(EXAMPLE_CSP).not.toMatch(/https?:|\*|drawing:|app:(?!\/\/kladler;)/);
    expect(sources(EXAMPLE_CSP, "sandbox")).toBe("allow-scripts allow-same-origin allow-forms");
  });

  it("talks to the example from the origin main serves the page on", () => {
    expect(windowAround({ protocol: "example:", port: "" })).toBe(PAGE_ORIGIN);
    const { src, origin } = exampleFor({ protocol: "app:", hostname: "kladler", port: "" });
    expect(isExample(src)).toBe(true);
    expect(src).toBe(`${origin}/`);
  });

  it("gives web permissions only to MoonVane's own pages, and only to copy text", () => {
    expect(allowsPermission("clipboard-sanitized-write", PAGE_URL)).toBe(true);
    expect(allowsPermission("clipboard-sanitized-write", "app://kladler/panel.html")).toBe(true);
    // vc's screens and the Live pane are loopback frames: they get nothing, not even the clipboard.
    expect(allowsPermission("clipboard-sanitized-write", "http://127.0.0.1:5173/screen.html")).toBe(false);
    for (const p of ["media", "geolocation", "notifications", "clipboard-read", "fullscreen"]) {
      expect(allowsPermission(p, "http://127.0.0.1:5173/")).toBe(false);
      expect(allowsPermission(p, PAGE_URL)).toBe(false);
    }
    expect(allowsPermission("clipboard-sanitized-write", "")).toBe(false);
    expect(allowsPermission("clipboard-sanitized-write", "example://x-1/")).toBe(false);
  });

  it("opens a link only right after a click or Enter (never Space while typing), and one link per press", () => {
    vi.useFakeTimers();
    try {
      const presses = userPresses();
      // A screen's window.open with no press first opens nothing.
      expect(presses.take()).toBe(false);
      presses.input({ type: "mouseMove" });
      presses.input({ type: "keyDown", key: "a" });
      // Typing Space in chat must never arm window.open.
      presses.input({ type: "keyDown", key: " " });
      expect(presses.take()).toBe(false);
      presses.input({ type: "mouseDown" });
      presses.input({ type: "mouseUp" });
      expect(presses.take()).toBe(true);
      expect(presses.take()).toBe(false);
      presses.input({ type: "keyDown", key: "Enter", isAutoRepeat: true });
      expect(presses.take()).toBe(false);
      presses.input({ type: "keyDown", key: "Enter" });
      expect(presses.take()).toBe(true);
      presses.input({ type: "keyDown", key: "Enter" });
      vi.advanceTimersByTime(5000);
      expect(presses.take()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("serves only vc's built page and its assets on the page's origin", () => {
    expect(pageFile("/w", "app://kladler/")).toEqual({ path: "/w/index.html", type: "text/html; charset=utf-8" });
    expect(pageFile("/w", "app://kladler/panel.html")?.path).toBe("/w/panel.html");
    expect(pageFile("/w", "app://kladler/other.html")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/index-1.js")).toEqual({
      path: "/w/assets/index-1.js",
      type: "text/javascript; charset=utf-8",
    });
    expect(pageFile("/w", "app://kladler/assets/f.woff2?v=1")?.path).toBe("/w/assets/f.woff2");
    expect(pageFile("/w", "app://kladler/assets/highlight/csharp-1.js")?.path).toBe("/w/assets/highlight/csharp-1.js");
    expect(PAGE_CSP).toContain("worker-src 'self'");
    expect(PAGE_CSP).not.toContain("'wasm-unsafe-eval'");
    expect(pageFile("/w", "app://kladler/assets/other/x.js")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/highlight/../../x.js")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/../../etc/passwd")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/%2e%2e%2fsecret.js")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/.hidden.js")).toBeNull();
    expect(pageFile("/w", "app://kladler/assets/x.map")).toBeNull();
    expect(pageFile("/w", "app://kladler/index.html")).toBeNull();
    expect(pageFile("/w", "app://kladler/panel.html")?.path).toBe("/w/panel.html");
    expect(pageFile("/w", "app://other/")).toBeNull();
  });

  it("closing hides on macOS until the app quits, and closes elsewhere", () => {
    expect(onWindowClose("darwin", false)).toBe("hide");
    expect(onWindowClose("darwin", true)).toBe("close");
    expect(onWindowClose("win32", false)).toBe("close");
    expect(onWindowClose("linux", false)).toBe("close");
  });

  it("pins macOS profile and logs to MoonVane and Linux profile to moonvane, unless --user-data-dir overrides", () => {
    expect(pinnedUserDataDir("darwin", "/Users/u/Library/Application Support", false)).toBe(
      "/Users/u/Library/Application Support/MoonVane",
    );
    expect(appLogsDir("darwin", "/Users/u", "/Users/u/Library/Application Support/MoonVane/logs", false)).toBe(
      "/Users/u/Library/Logs/MoonVane",
    );
    // Linux keeps an ASCII folder under appData and logs inside userData.
    expect(pinnedUserDataDir("linux", "/home/u/.config", false)).toBe("/home/u/.config/moonvane");
    expect(appLogsDir("linux", "/home/u", "/home/u/.config/moonvane/logs", false)).toBe(
      "/home/u/.config/moonvane/logs",
    );
    // Other platforms keep Electron's userData and put logs inside it.
    expect(pinnedUserDataDir("win32", "C:/AppData", false)).toBeNull();
    expect(appLogsDir("win32", "C:/Users/u", "C:/AppData/MoonVane/logs", false)).toBe("C:/AppData/MoonVane/logs");
    // Explicit --user-data-dir stays isolated on both macOS and Linux (including logs on macOS).
    expect(pinnedUserDataDir("darwin", "/Users/u/Library/Application Support", true)).toBeNull();
    expect(appLogsDir("darwin", "/Users/u", "/tmp/fresh/logs", true)).toBe("/tmp/fresh/logs");
    expect(pinnedUserDataDir("linux", "/home/u/.config", true)).toBeNull();
    expect(appLogsDir("linux", "/home/u", "/tmp/fresh/logs", true)).toBe("/tmp/fresh/logs");
  });

  describe("moveKladlerProfile", () => {
    const folder = (path: string, file = "settings.json") => {
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, file), "{}");
    };

    it("moves Klådler's macOS profile and logs to MoonVane's names", () => {
      const home = mkdtempSync(join(tmpdir(), "mv-home-"));
      const appData = join(home, "Library", "Application Support");
      folder(join(appData, "Klådler"));
      folder(join(home, "Library", "Logs", "Klådler"), "main.log");
      expect(moveKladlerProfile("darwin", appData, home, false)).toEqual([
        { from: join(appData, "Klådler"), to: join(appData, "MoonVane") },
        { from: join(home, "Library", "Logs", "Klådler"), to: join(home, "Library", "Logs", "MoonVane") },
      ]);
      expect(readdirSync(appData)).toEqual(["MoonVane"]);
      expect(readdirSync(join(appData, "MoonVane"))).toEqual(["settings.json"]);
      expect(readdirSync(join(home, "Library", "Logs"))).toEqual(["MoonVane"]);
    });

    it("moves the Linux profile, and does nothing a second time", () => {
      const appData = mkdtempSync(join(tmpdir(), "mv-config-"));
      folder(join(appData, "kladler"));
      expect(moveKladlerProfile("linux", appData, "/unused", false)).toEqual([
        { from: join(appData, "kladler"), to: join(appData, "moonvane") },
      ]);
      expect(moveKladlerProfile("linux", appData, "/unused", false)).toEqual([]);
      expect(readdirSync(appData)).toEqual(["moonvane"]);
    });

    it("moves the saved screens in ~/.kladler to ~/.moonvane", () => {
      const home = mkdtempSync(join(tmpdir(), "mv-home-"));
      folder(join(home, ".kladler", "surfaces"), "s.jsonl");
      expect(moveKladlerProfile("linux", join(home, ".config"), home, false)).toEqual([
        { from: join(home, ".kladler"), to: join(home, ".moonvane") },
      ]);
      expect(readdirSync(join(home, ".moonvane", "surfaces"))).toEqual(["s.jsonl"]);
    });

    it("leaves both folders alone when MoonVane's already exists", () => {
      const appData = mkdtempSync(join(tmpdir(), "mv-config-"));
      folder(join(appData, "kladler"), "old.json");
      folder(join(appData, "moonvane"), "new.json");
      expect(moveKladlerProfile("linux", appData, "/unused", false)).toEqual([]);
      expect(readdirSync(join(appData, "moonvane"))).toEqual(["new.json"]);
      expect(readdirSync(join(appData, "kladler"))).toEqual(["old.json"]);
    });

    it("does nothing with no old profile, under --user-data-dir, or on other systems", () => {
      const appData = mkdtempSync(join(tmpdir(), "mv-config-"));
      expect(moveKladlerProfile("linux", appData, "/unused", false)).toEqual([]);
      folder(join(appData, "kladler"));
      expect(moveKladlerProfile("linux", appData, "/unused", true)).toEqual([]);
      expect(moveKladlerProfile("win32", appData, "/unused", false)).toEqual([]);
      expect(readdirSync(appData)).toEqual(["kladler"]);
    });

    it("throws when a move fails, leaving the old profile in place", () => {
      const appData = mkdtempSync(join(tmpdir(), "mv-config-"));
      folder(join(appData, "kladler"));
      // A dangling link isn't there to existsSync, but a folder can't be renamed over it.
      symlinkSync(join(appData, "nowhere"), join(appData, "moonvane"));
      expect(() => moveKladlerProfile("linux", appData, "/unused", false)).toThrow();
      expect(readdirSync(join(appData, "kladler"))).toEqual(["settings.json"]);
    });
  });

  it("detects --user-data-dir from Chromium switch or argv before --, ignoring vc args after --", () => {
    expect(hasUserDataDirSwitch(["kladler", "--dir", "/p"], false)).toBe(false);
    expect(hasUserDataDirSwitch(["kladler", "--dir", "/p"], true)).toBe(true);
    expect(hasUserDataDirSwitch(["kladler", "--user-data-dir=/tmp/p"], false)).toBe(true);
    expect(hasUserDataDirSwitch(["kladler", "--user-data-dir", "/tmp/p"], false)).toBe(true);
    expect(hasUserDataDirSwitch(["kladler", "--dir", "/p", "--", "--user-data-dir=/tmp/vc"], false)).toBe(false);
  });
});
