import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ModelInfo } from "@moonvane/core/default-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLog } from "../../../src/main/app/log.js";
import { type LookTarget, MainSettings, type MainSettingsDeps } from "../../../src/main/settings/main-settings.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import type { Project, SettingsSnapshot } from "../../../src/shared/ipc.js";
import type { VimKeys } from "../../../src/shared/key-map.js";
import type { WorkingSpinner } from "../../../src/shared/settings.js";

const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

function fakeLookTarget(): LookTarget & {
  zooms: number[];
  inserted: string[];
  removed: string[];
  emulated: unknown[];
  /** What Chromium's debugger says of a frame. */
  tell: (method: string, params: unknown) => void;
} {
  let cssSeq = 0;
  let attached = false;
  const zooms: number[] = [];
  const inserted: string[] = [];
  const removed: string[] = [];
  const emulated: unknown[] = [];
  let hear: (e: unknown, method: string, params: unknown) => void = () => {};
  return {
    tell: (method, params) => hear(null, method, params),
    zooms,
    inserted,
    removed,
    emulated,
    setZoomFactor(factor) {
      zooms.push(factor);
    },
    async insertCSS(css) {
      inserted.push(css);
      return `css-${++cssSeq}`;
    },
    async removeInsertedCSS(key) {
      removed.push(key);
    },
    debugger: {
      isAttached: () => attached,
      attach() {
        attached = true;
      },
      async sendCommand(method, params, sessionId) {
        emulated.push({ method, params, ...(sessionId && { sessionId }) });
      },
      on: (_event, listener) => {
        hear = listener;
      },
    },
  };
}

const model = (value: string, resolvedModel: string): ModelInfo => ({
  ...{ value, resolvedModel, displayName: value, description: "" },
  supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
});

function harness(overrides: Partial<MainSettingsDeps> = {}) {
  const root = tempDir("kladler-main-settings-");
  const home = join(root, "home");
  const userData = join(home, ".config", "moonvane");
  const appData = join(home, ".config");
  const logs = join(userData, "logs");
  mkdirSync(userData, { recursive: true });
  mkdirSync(logs, { recursive: true });

  const errors: { title: string; detail: string }[] = [];
  const themeSources: string[] = [];
  const snapshots: SettingsSnapshot[] = [];
  const usageWarnings: (number | null)[] = [];
  const handoffAts: number[] = [];
  const spinners: WorkingSpinner[] = [];
  const vims: VimKeys[] = [];
  const codeLooks: unknown[] = [];
  const teams: unknown[] = [];
  const sprintLooks: unknown[] = [];
  const keptItems: unknown[] = [];
  const repoCheckouts: Record<string, string>[] = [];
  const target = fakeLookTarget();
  let dark = true;
  let jumpAvailable = true;
  let loginOpen = false;

  const followPulls = vi.fn();
  const phone = vi.fn();
  const limits = vi.fn();
  const codeDrawings = vi.fn();
  const onZoomed = vi.fn();
  const onSettingsChanged = vi.fn();
  const onQueueSettingsChanged = vi.fn();
  const onReadSettingsChanged = vi.fn();
  const onClaudeDefaultsChanged = vi.fn();
  /** The key held for the whole system, and those another app has. */
  const held = new Set<string>();
  const onKeysChanged = vi.fn();
  const applyStatusRing = vi.fn();
  const openPath = vi.fn(async () => "");

  const store = new MainSettings({
    settingsFile: join(userData, "settings.json"),
    keysFile: join(userData, "keys.json"),
    home,
    appData,
    platform: "darwin",
    isPackaged: true,
    linuxExecPath: "/usr/bin/moonvane",
    log: openLog(logs, "main", 100_000),
    onError: (title, detail) => errors.push({ title, detail }),
    setThemeSource: (source) => themeSources.push(source),
    isDark: () => dark,
    holdJump: (key) => jumpAvailable && Boolean(held.add(key)),
    releaseJump: (key) => void held.delete(key),
    onKeysChanged,
    applyStatusRing,
    windows: () => [target],
    sendSettingsChanged: (s) => snapshots.push(s),
    notifyMain: {
      usageWarning: (p) => usageWarnings.push(p),
      handoffAt: (p) => handoffAts.push(p),
      workingSpinner: (s) => spinners.push(s),
      codeLook: (look) => codeLooks.push(look),
      vimKeys: (v) => vims.push(v),
      team: (t) => teams.push(t),
      sprintLooks: (l) => sprintLooks.push(l),
      keptItems: (k) => keptItems.push(k),
      repoCheckouts: (c) => repoCheckouts.push(c),
      followPulls,
      phone,
      limits,
      codeDrawings,
    },
    onZoomed,
    onSettingsChanged,
    onQueueSettingsChanged,
    onReadSettingsChanged,
    onClaudeDefaultsChanged,
    env: {},
    claudeModels: async () => [
      model("default", "claude-opus-5-6"),
      model("opus", "claude-opus-5-6"),
      model("sonnet", "claude-sonnet-5-6"),
      { value: "haiku", resolvedModel: "claude-haiku-4-5-20251001", displayName: "haiku", description: "" },
    ],
    repositories: () => [],
    loginItem: {
      get: () => loginOpen,
      set: (open) => {
        loginOpen = open;
      },
    },
    openPath,
    listHistory: async () => [],
    worktrees: {
      startedIn: async (list) =>
        list.map((s) => (s.cwd.endsWith("4211-date-filter") ? { ...s, cwd: dirname(s.cwd) } : s)),
    },
    ...overrides,
  });

  return {
    root,
    home,
    userData,
    store,
    target,
    errors,
    themeSources,
    snapshots,
    usageWarnings,
    handoffAts,
    spinners,
    vims,
    codeLooks,
    teams,
    sprintLooks,
    keptItems,
    followPulls,
    phone,
    limits,
    codeDrawings,
    repoCheckouts,
    onSettingsChanged,
    onQueueSettingsChanged,
    onReadSettingsChanged,
    onClaudeDefaultsChanged,
    held,
    onKeysChanged,
    applyStatusRing,
    openPath,
    onZoomed,
    setDark: (v: boolean) => {
      dark = v;
    },
    setJumpAvailable: (v: boolean) => {
      jumpAvailable = v;
    },
  };
}

describe("MainSettings", () => {
  it("loads saved settings, reports corrupt settings.json via onError, and keeps defaults", async () => {
    const h = harness();
    writeFileSync(join(h.userData, "settings.json"), "{not valid json");
    await h.store.loadSettings();

    expect(h.store.current.theme).toBe("system");
    expect(h.themeSources).toEqual(["system"]);
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.title).toBe("MoonVane could not read its settings");
    expect(h.errors[0]?.detail).toMatch(/Error id [0-9a-f]{6}/);

    writeFileSync(join(h.userData, "settings.json"), JSON.stringify({ theme: "latte", textSize: "large" }));
    await h.store.loadSettings();
    expect(h.store.current.theme).toBe("latte");
    expect(h.store.current.textSize).toBe("large");
    expect(h.themeSources).toEqual(["system", "light"]);
  });

  it("remembers the folder of the last session from a project's work items", async () => {
    const h = harness();
    const project = { organization: "shop", project: "Payments" };
    expect(h.store.itemFolder(project)).toBeNull();
    h.store.rememberItemFolder(project, "/work/shop-api");
    await vi.waitFor(() => expect(h.store.itemFolder(project)).toBe("/work/shop-api"));
    expect(h.store.itemFolder({ ...project, project: "Search" })).toBeNull();
    // A failed build may be in another repository than the project's items.
    h.store.rememberItemFolder({ ...project, fixesBuild: true }, "/work/shop-web");
    const saved = JSON.parse(readFileSync(join(h.userData, "settings.json"), "utf8")) as Record<string, unknown>;
    expect(saved.itemFolders).toEqual({ "shop/Payments": "/work/shop-api" });
  });

  it("persists changes, notifies windows and subsystems, and refuses systemJump when another app holds it", async () => {
    const h = harness();
    await h.store.set("theme", "mocha");
    await h.store.set("textSize", "large");
    await h.store.set("workingSpinner", "arc");
    await h.store.set("usageWarning", "90");
    await h.store.set("handoffAt", "70");
    expect(h.limits).not.toHaveBeenCalled();
    await h.store.set("coordinatorSessions", "4");
    expect(h.limits).toHaveBeenCalledTimes(1);
    await h.store.set("coordinatorShare", "70");
    await h.store.set("coordinatorTurns", "60");
    await h.store.set("coordinatorDollars", "50");
    await h.store.set("queueOrder", "oldest");
    await h.store.set("countBuilds", "off");
    await h.store.set("readCode", "off");
    await h.store.set("statusRing", "off");
    await h.store.set("systemJump", "off");

    expect(h.store.current.theme).toBe("mocha");
    expect(h.target.zooms).toEqual([1.15]);
    expect(h.spinners).toEqual(["arc"]);
    expect(h.usageWarnings).toEqual([90]);
    expect(h.handoffAts).toEqual([70]);
    expect(h.limits).toHaveBeenCalledTimes(4);
    expect(h.onQueueSettingsChanged).toHaveBeenCalledTimes(2);
    expect(h.onReadSettingsChanged).toHaveBeenCalledTimes(1);
    expect(h.applyStatusRing).toHaveBeenCalledTimes(1);
    expect([...h.held]).toEqual([]);
    expect(h.snapshots.length).toBeGreaterThan(0);

    // Turning systemJump back on fails unsaved when another app holds it.
    h.setJumpAvailable(false);
    await expect(h.store.set("systemJump", "on")).rejects.toThrow(/Another app holds this key/);
    expect(h.store.current.systemJump).toBe(false);

    // Persisted file matches current state.
    const saved = JSON.parse(readFileSync(join(h.userData, "settings.json"), "utf8")) as Record<string, unknown>;
    expect(saved.theme).toBe("mocha");
    expect(saved.systemJump).toBe(false);
  });

  it("toggles theme, archives past sessions, and remembers trusted folders", async () => {
    const h = harness();
    h.setDark(true);
    await h.store.toggleTheme();
    expect(h.store.current.theme).toBe("latte");

    const id = "11111111-1111-4111-8111-111111111111";
    const archived = await h.store.archivePastSession(id, true);
    expect(archived).toEqual([id]);

    const saved = vi.fn();
    h.store.rememberTrust("/tmp/repo", "fp-123", saved);
    await h.store.flushed();
    expect(saved).toHaveBeenCalledOnce();
    expect(h.store.current.trustedFolders["/tmp/repo"]).toBe("fp-123");
  });

  it("tells the main window which team you follow, and only when it changes", async () => {
    const h = harness();
    const team = { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" };
    await h.store.set("team", team);
    await h.store.set("theme", "mocha");
    expect(h.teams).toEqual([team]);
  });

  it("tells the main window how each team's sprints show after a change", async () => {
    const h = harness();
    const look = { mode: "items", group: "person", boardGroup: "item", mine: false, done: true, bugsOnly: false };
    await h.store.set("sprintLook", { team: "shop/t1", look });
    await h.store.set("theme", "mocha");
    expect(h.sprintLooks).toEqual([{ "shop/t1": look }]);
  });

  it("tells the main window which old work items you kept after a change", async () => {
    const h = harness();
    await h.store.set("keepItem", { organization: "shop", id: 7, changed: "2026-10-01T08:00:00Z" });
    await h.store.set("theme", "mocha");
    expect(h.keptItems).toEqual([{ "shop/7": "2026-10-01T08:00:00Z" }]);
  });

  it("protects a keys.json that can't be read from a rebind until resetKeys restores the defaults", async () => {
    const h = harness();
    writeFileSync(join(h.userData, "keys.json"), '{"leader": ",",');
    await h.store.loadKeyMap("launch");

    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.title).toBe("MoonVane could not use your key map");
    await expect(h.store.set("leaderKey", ",")).rejects.toThrow(/Fix keys\.json or reset it first/);

    await h.store.set("resetKeys", null);
    expect(h.store.vimKeys().keys).toEqual(DEFAULT_KEYS);

    await h.store.set("leaderKey", ",");
    expect(h.store.vimKeys().keys.leader).toBe(",");
    expect(h.vims.at(-1)?.keys.leader).toBe(",");
  });

  it("starts with the keys that can be used, says what is wrong with the others once, and leaves them in the file", async () => {
    const h = harness();
    const keysPath = join(h.userData, "keys.json");
    writeFileSync(keysPath, JSON.stringify({ "window.history": "F2", "window.palette": "Mod+J" }));
    await h.store.loadKeyMap("launch");
    expect(h.store.vimKeys().keys).toEqual({ ...DEFAULT_KEYS, "window.history": "F2" });
    expect(h.errors[0]?.detail).toContain(
      '"window.palette" can\'t be ⌘J: “Go to the next card that waits” in Everywhere',
    );

    await h.store.set("leaderKey", ",");
    expect(JSON.parse(readFileSync(keysPath, "utf8"))).toEqual({
      ...{ "window.history": "F2", "window.palette": "Mod+J", leader: "," },
    });
    await h.store.loadKeyMap("save");
    expect(h.errors).toHaveLength(1);
  });

  it("keeps the last keys that worked when a keys.json you saved has something wrong", async () => {
    const h = harness();
    const keysPath = join(h.userData, "keys.json");
    writeFileSync(keysPath, JSON.stringify({ leader: "," }));
    await h.store.loadKeyMap("launch");
    writeFileSync(keysPath, JSON.stringify({ leader: ";", "window.palette": "Mod+J" }));
    await h.store.loadKeyMap("save");
    expect(h.store.vimKeys().keys.leader).toBe(",");
    expect(h.errors[0]?.detail).toContain("Your keys stay as they were.");
    // Settings can't write over it: it would put the shortcut that is wrong there back on its own key.
    await expect(h.store.set("hintKey", ";")).rejects.toThrow(
      /^Fix keys\.json or reset it first, so your edit there isn't lost: "window\.palette" can't be ⌘J/,
    );
    // Saved again with the same thing wrong, it still changes nothing, and says so.
    writeFileSync(keysPath, JSON.stringify({ leader: ".", "window.palette": "Mod+J" }));
    await h.store.loadKeyMap("save");
    expect(h.store.vimKeys().keys.leader).toBe(",");
    expect(h.errors).toHaveLength(2);
    writeFileSync(keysPath, JSON.stringify({ leader: ";" }));
    await h.store.loadKeyMap("save");
    expect(h.store.vimKeys().keys.leader).toBe(";");
  });

  it("moves the key for every app to the one keys.json binds, and leaves the old one to other apps", async () => {
    const h = harness();
    const keysPath = join(h.userData, "keys.json");
    await h.store.set("systemJump", "on");
    expect([...h.held]).toEqual(["Mod+Alt+J"]);
    writeFileSync(keysPath, JSON.stringify({ "window.nextCardAnywhere": "Mod+Alt+K" }));
    await h.store.loadKeyMap("save");
    expect([...h.held]).toEqual(["Mod+Alt+K"]);
    expect(h.onKeysChanged).toHaveBeenCalled();

    h.setJumpAvailable(false);
    writeFileSync(keysPath, JSON.stringify({ "window.nextCardAnywhere": "Mod+Alt+U", "window.palette": "F2" }));
    await h.store.loadKeyMap("save");
    expect([...h.held]).toEqual(["Mod+Alt+K"]);
    expect(h.store.vimKeys().keys).toMatchObject({ "window.nextCardAnywhere": "Mod+Alt+K", "window.palette": "Mod+K" });
    expect(h.errors.at(-1)?.detail).toContain("Another app has ⌥⌘U");

    // The same from Settings, whose change then isn't saved either.
    await expect(h.store.set("resetKeys", null)).rejects.toThrow("Another app has ⌥⌘J");
    expect(JSON.parse(readFileSync(keysPath, "utf8"))).toHaveProperty("window.palette");
  });

  it("binds a key for every app without holding it while that is off", async () => {
    const h = harness();
    await h.store.set("systemJump", "off");
    writeFileSync(join(h.userData, "keys.json"), JSON.stringify({ "window.nextCardAnywhere": "Mod+Alt+K" }));
    await h.store.loadKeyMap("save");
    expect([...h.held]).toEqual([]);
    await h.store.set("systemJump", "on");
    expect([...h.held]).toEqual(["Mod+Alt+K"]);
  });

  it("creates keys.json on first openKeyMap and throws if the system editor reports an error", async () => {
    const h = harness();
    const keysPath = join(h.userData, "keys.json");
    expect(existsSync(keysPath)).toBe(false);

    await h.store.openKeyMap();
    expect(existsSync(keysPath)).toBe(true);
    expect(h.openPath).toHaveBeenCalledWith(keysPath);

    h.openPath.mockResolvedValueOnce("no editor");
    await expect(h.store.openKeyMap()).rejects.toThrow(/Couldn't open/);
  });

  it("applies zoom, chained look CSS, and reduced motion on window load and setting changes", async () => {
    const h = harness();
    await h.store.set("accent", "blue");
    await h.store.set("reduceMotion", "on");

    expect(h.target.inserted.length).toBeGreaterThan(0);
    expect(h.target.emulated).toContainEqual({
      method: "Emulation.setEmulatedMedia",
      params: { features: [{ name: "prefers-reduced-motion", value: "reduce" }] },
    });

    // Reloading a window drops inserted styles, so onWindowLoaded re-applies zoom and CSS cleanly.
    h.store.onWindowLoaded(h.target);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.target.zooms.at(-1)).toBe(1);
    expect(h.target.inserted.length).toBeGreaterThanOrEqual(2);
  });

  it("reduces motion in frames of another process too, and no longer in one that is gone", async () => {
    const h = harness();
    await h.store.set("reduceMotion", "on");
    const inFrame = (value: string) => ({
      method: "Emulation.setEmulatedMedia",
      params: { features: [{ name: "prefers-reduced-motion", value }] },
      sessionId: "example",
    });
    h.target.tell("Target.attachedToTarget", { sessionId: "worker", targetInfo: { type: "worker", targetId: "w" } });
    const targetInfo = { type: "iframe", targetId: "f" };
    h.target.tell("Target.attachedToTarget", { sessionId: "example", targetInfo });
    // Its page comes in a process of its own after that, where nothing was set.
    h.target.tell("Target.targetInfoChanged", { targetInfo });
    expect(h.target.emulated.slice(-2)).toEqual([inFrame("reduce"), inFrame("reduce")]);
    await h.store.set("reduceMotion", "system");
    expect(h.target.emulated.at(-1)).toEqual(inFrame(""));
    h.target.tell("Target.detachedFromTarget", { sessionId: "example" });
    await h.store.set("reduceMotion", "on");
    expect(h.target.emulated.at(-1)).not.toHaveProperty("sessionId");
  });

  it("counts every quick zoom step, saves the last, and gives it to every window and to Settings", async () => {
    const h = harness();
    // Two more than there are steps: those save nothing.
    await Promise.all(Array.from({ length: 5 }, () => h.store.set("zoom", "out")));
    expect(h.onSettingsChanged).toHaveBeenCalledTimes(3);
    expect(h.target.zooms).toEqual([0.9, 0.8, 0.75]);
    expect(h.onZoomed.mock.calls).toEqual([[0.9], [0.8], [0.75]]);
    expect(h.snapshots.at(-1)?.textSize).toBe(75);

    const next = harness({ settingsFile: join(h.userData, "settings.json") });
    await next.store.loadSettings();
    next.store.onWindowLoaded(next.target);
    expect(next.target.zooms).toEqual([0.75]);
    expect(next.onZoomed).toHaveBeenCalledWith(0.75);
  });

  it("never leaves a window without its look while it changes", async () => {
    const h = harness();
    await h.store.set("accent", "blue");
    const order: string[] = [];
    const { insertCSS, removeInsertedCSS } = h.target;
    h.target.insertCSS = (css) => {
      order.push("insert");
      return insertCSS(css);
    };
    h.target.removeInsertedCSS = (key) => {
      order.push("remove");
      return removeInsertedCSS(key);
    };
    await h.store.set("zoom", "out");
    await expect.poll(() => order).toEqual(["insert", "remove"]);
  });

  it("formats tilde paths in snapshot, and validates project overrides", async () => {
    const projectDir = tempDir("kladler-project-");
    const h = harness({
      listHistory: async () => [
        { sessionId: "s1", cwd: projectDir, lastModified: 1000, firstPrompt: "hi", title: "Session", gitBranch: null },
      ],
    });

    const snap = await h.store.snapshot();
    expect(snap.file).toBe("~/.config/moonvane/settings.json");
    expect(snap.keysFile).toBe("~/.config/moonvane/keys.json");

    const updated = await h.store.setProject({ path: projectDir, key: "model", value: "sonnet" });
    expect(updated).toHaveLength(1);
    expect(updated[0]?.overrides).toEqual({
      model: { file: "settings.local.json", value: "sonnet" },
      defaultMode: null,
    });

    await expect(h.store.setProject({ path: "/not/a/project", key: "model", value: "sonnet" })).rejects.toThrow(
      /not one of your projects/,
    );
    await expect(h.store.setProject({ path: projectDir, key: "theme", value: "mocha" })).rejects.toThrow(
      /sets only its model and mode/,
    );
  });

  it("keeps Always start in a new worktree for a whole repository, in MoonVane's own settings", async () => {
    const repo = realpathSync(tempDir("kladler-repo-"));
    const plain = realpathSync(tempDir("kladler-plain-"));
    execFileSync("git", ["-C", repo, "init", "-q"]);
    const api = join(repo, "api");
    mkdirSync(api);
    const listHistory = async () =>
      [repo, api, plain].map((cwd, i) => ({
        sessionId: `${i}`,
        cwd,
        title: "x",
        lastModified: 9 - i,
        gitBranch: null,
      }));
    const h = harness({ listHistory });
    const on = (projects: Project[]) => projects.map((p) => p.newWorktree);
    expect(on(await h.store.projects())).toEqual([false, false, undefined]);
    const set = (path: string, value: unknown) => h.store.setProject({ path, key: "newWorktree", value });
    expect(on(await set(api, "on"))).toEqual([true, true, undefined]);
    expect(h.store.startsInWorktree(repo)).toBe(true);
    expect(JSON.parse(readFileSync(join(h.userData, "settings.json"), "utf8")).newWorktreeIn).toEqual([repo]);
    expect(existsSync(join(api, ".claude"))).toBe(false);
    await expect(set(plain, "on")).rejects.toThrow(/not one of your projects in git/);
    await expect(set(repo, "yes")).rejects.toThrow(/is on, or not set/);
    expect(on(await set(repo, null))).toEqual([false, false, undefined]);
  });

  it("persists repoCheckouts, enforces containment in repoFileLink, and notifies main on set and clear", async () => {
    const checkout = tempDir("kladler-checkout-");
    writeFileSync(join(checkout, "app.ts"), "export const x = 1;\n");
    const pull = {
      organization: "contoso",
      project: "Shop",
      repository: "web-shop",
      projectId: "p-shop",
      repositoryId: "r-web-shop",
      id: 1,
      title: "Fix",
      author: { id: "a", name: "Anna" },
      created: "2026-12-16T10:00:00Z",
      draft: false,
      source: "feat/x",
      target: "main",
      head: "abc",
      conflicts: false,
      reviewers: [],
      stats: { files: 1, added: 1, removed: 0 },
      comments: { open: 0, yours: { answered: 0, all: 0 } },
      tags: [],
      about: { description: "", workItems: [], titlesError: null },
      checks: { build: "passed" as const, policies: { passed: 0, required: 0 }, list: [] },
      url: "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1",
      me: "me",
      askedAs: "me" as const,
      group: "waiting" as const,
      firstRead: null,
      toWorkThrough: null,
    };
    const h = harness({ repositories: () => [pull] });

    // Unconfigured repo and unknown repo keys are rejected.
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "app.ts", 1)).toThrow(/No local checkout is set/);
    expect(() => h.store.repoFileLink("toString", "app.ts", 1)).toThrow(/No local checkout is set/);
    expect(() => h.store.checkRepoKey("contoso/unknown")).toThrow(/not a repository of your pull requests/);
    await expect(h.store.setRepoCheckout("contoso/r-web-shop", "relative/path")).rejects.toThrow(
      /absolute folder path/,
    );

    await h.store.setRepoCheckout("contoso/r-web-shop", checkout);
    expect(h.store.current.repoCheckouts).toEqual({ "contoso/r-web-shop": checkout });
    expect(h.repoCheckouts).toEqual([{ "contoso/r-web-shop": checkout }]);
    expect(JSON.parse(readFileSync(join(h.userData, "settings.json"), "utf8")).repoCheckouts).toEqual({
      "contoso/r-web-shop": checkout,
    });

    // In-checkout paths build an Antigravity link; escapes and malformed args are refused.
    expect(h.store.repoFileLink("contoso/r-web-shop", "app.ts", 12)).toBe(
      `antigravity-ide://file${join(checkout, "app.ts")}:12`,
    );
    expect(h.store.repoFileLink("contoso/r-web-shop", "app.ts", null)).toBe(
      `antigravity-ide://file${join(checkout, "app.ts")}`,
    );
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "../etc/passwd", 1)).toThrow(/isn't a file in/);
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "/etc/passwd", 1)).toThrow(/isn't a file in/);
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "app.ts", 1.5)).toThrow(/can't read/);

    await h.store.set("clearRepoCheckout", "contoso/r-web-shop");
    expect(h.store.current.repoCheckouts).toEqual({});
    expect(h.repoCheckouts.at(-1)).toEqual({});
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "app.ts", 1)).toThrow(/No local checkout is set/);
  });
});

describe("MainSettings launch at login", () => {
  const loginItem = () => ({ get: vi.fn(() => true), set: vi.fn() });

  it("takes only on or off", async () => {
    const item = loginItem();
    const h = harness({ loginItem: item });
    for (const value of [true, "yes", null]) {
      await expect(h.store.set("launchAtLogin", value)).rejects.toThrow(/launchAtLogin must be on or off/);
    }
    expect(item.set).not.toHaveBeenCalled();
  });

  it("refuses a development build, which would register the bare Electron binary", async () => {
    const item = loginItem();
    const h = harness({ loginItem: item, isPackaged: false });
    await expect(h.store.set("launchAtLogin", "on")).rejects.toThrow(/only in the installed app/);
    expect(item.set).not.toHaveBeenCalled();
  });

  it("writes and removes the autostart entry on Linux, and shows what the entry says", async () => {
    const item = loginItem();
    const h = harness({ loginItem: item, platform: "linux" });
    const entry = join(h.home, ".config", "autostart", "kladler.desktop");
    expect((await h.store.snapshot()).launchAtLogin).toBe(false);

    await h.store.set("launchAtLogin", "on");
    expect(readFileSync(entry, "utf8")).toContain('Exec="/usr/bin/moonvane"');
    expect(h.snapshots.at(-1)?.launchAtLogin).toBe(true);

    await h.store.set("launchAtLogin", "off");
    expect(existsSync(entry)).toBe(false);
    expect(h.snapshots.at(-1)?.launchAtLogin).toBe(false);
    expect(item.get).not.toHaveBeenCalled();
    expect(item.set).not.toHaveBeenCalled();
  });

  it("uses the system's login item elsewhere", async () => {
    const h = harness();
    await h.store.set("launchAtLogin", "on");
    expect(h.snapshots.at(-1)?.launchAtLogin).toBe(true);
    await h.store.set("launchAtLogin", "off");
    expect(h.snapshots.at(-1)?.launchAtLogin).toBe(false);
    expect(existsSync(join(h.home, ".config", "autostart"))).toBe(false);
  });
});

describe("MainSettings key map watching", () => {
  it("tells the window and Settings the keys each time keys.json is saved", async () => {
    const h = harness();
    await h.store.followKeyMap();
    try {
      writeFileSync(join(h.userData, "keys.json"), JSON.stringify({ leader: "," }));
      await vi.waitFor(() => expect(h.vims.at(-1)?.keys.leader).toBe(","));
      await vi.waitFor(() => expect(h.snapshots.at(-1)?.keyMap.leader).toBe(","));
    } finally {
      h.store.dispose();
    }
  });

  it("says so when the key map can't be watched", async () => {
    const keysFile = join(tempDir("kladler-no-keys-"), "gone", "keys.json");
    const h = harness({ keysFile });
    await h.store.followKeyMap();
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.title).toBe("MoonVane can't follow your key map");
    expect(h.errors[0]?.detail).toMatch(/after a restart.*ENOENT.*Error id [0-9a-f]{6}/s);
  });
});

describe("MainSettings Claude Code defaults and trust", () => {
  it("says so when a trusted folder can't be remembered", async () => {
    const blocker = join(tempDir("kladler-blocked-"), "file");
    writeFileSync(blocker, "");
    const h = harness({ settingsFile: join(blocker, "settings.json") });
    const saved = vi.fn();
    h.store.rememberTrust("/tmp/repo", "fp-123", saved);
    await vi.waitFor(() => expect(h.errors).toHaveLength(1));
    expect(h.errors[0]?.title).toBe("MoonVane could not remember this folder");
    expect(h.errors[0]?.detail).toMatch(/asks again next time.*Error id [0-9a-f]{6}/s);
    expect(h.store.current.trustedFolders).toEqual({});
    expect(saved).not.toHaveBeenCalled();
  });

  it("reads the mode a session in a folder starts with, the project's own over the user's", async () => {
    const h = harness();
    const project = tempDir("kladler-mode-");
    expect(await h.store.defaultMode(project)).toBeNull();

    const write = (folder: string, mode: string) => {
      mkdirSync(join(folder, ".claude"), { recursive: true });
      writeFileSync(join(folder, ".claude", "settings.json"), JSON.stringify({ permissions: { defaultMode: mode } }));
    };
    write(h.home, "plan");
    expect(await h.store.defaultMode(project)).toBe("plan");
    write(project, "acceptEdits");
    expect(await h.store.defaultMode(project)).toBe("acceptEdits");
  });
});

describe("MainSettings errors", () => {
  /** A settings.json that can't be written, as its folder is a file. */
  const unwritable = () => {
    const blocker = join(tempDir("kladler-blocked-"), "file");
    writeFileSync(blocker, "");
    return join(blocker, "settings.json");
  };
  const logged = (h: ReturnType<typeof harness>) => readFileSync(join(h.userData, "logs", "main.log"), "utf8");

  it("says so when a project's folder can't be remembered, and asks again", async () => {
    const h = harness({ settingsFile: unwritable() });
    const project = { organization: "shop", project: "Payments" };
    h.store.rememberItemFolder(project, "/work/shop-api");
    await vi.waitFor(() => expect(h.errors).toHaveLength(1));
    expect(h.errors[0]?.title).toBe("MoonVane could not remember the folder for Payments");
    expect(h.errors[0]?.detail).toMatch(/asks again next time.*Error id [0-9a-f]{6}/s);
    expect(h.store.itemFolder(project)).toBeNull();
  });

  it("shows why Claude Code's settings can't be read in their place, and the rest as it is", async () => {
    const h = harness();
    mkdirSync(join(h.home, ".claude"));
    writeFileSync(join(h.home, ".claude", "settings.json"), "{not json");
    expect(await h.store.snapshot()).toMatchObject({ theme: "system", claude: { error: expect.any(String) } });
  });

  it("shows why one project's settings can't be read on its own row, beside the others", async () => {
    const [broken, fine] = [tempDir("kladler-broken-"), tempDir("kladler-fine-")];
    mkdirSync(join(broken, ".claude"));
    writeFileSync(join(broken, ".claude", "settings.local.json"), "{not json");
    const past = (sessionId: string, cwd: string, lastModified: number) => ({
      ...{ sessionId, cwd, lastModified },
      ...{ firstPrompt: "hi", title: "Session", gitBranch: null },
    });
    // A worktree is no project of its own, and what ran in it ran in its repository.
    const lane = join(fine, "4211-date-filter");
    mkdirSync(lane);
    const h = harness({ listHistory: async () => [past("s0", lane, 3), past("s1", broken, 2), past("s2", fine, 1)] });
    expect((await h.store.projects()).map((p) => [p.path, p.overrides])).toEqual([
      [fine, { model: null, defaultMode: null }],
      [broken, { error: expect.any(String) }],
    ]);
  });

  it("refuses a repository without a name", () => {
    expect(() => harness().store.checkRepoKey(" ")).toThrow("A repository key must be a non-empty string");
  });

  it("still takes the next look after one the window refused", async () => {
    const h = harness();
    h.target.insertCSS = () => Promise.reject(new Error("The window is loading"));
    await h.store.set("accent", "blue");
    await vi.waitFor(() => expect(logged(h)).toContain("The window is loading"));
    const inserted: string[] = [];
    h.target.insertCSS = async (css) => `css-${inserted.push(css)}`;
    await h.store.set("accent", "mauve");
    await h.store.set("density", "compact");
    await vi.waitFor(() => expect(inserted.length).toBeGreaterThan(0));
  });

  it("saves Reduce motion though another DevTools client holds the window", async () => {
    const h = harness();
    h.target.debugger.attach = () => {
      throw new Error("Another debugger is already attached");
    };
    await h.store.set("reduceMotion", "on");
    expect(h.store.current.reduceMotion).toBe("on");
    expect(h.target.emulated).toEqual([]);
    expect(logged(h)).toContain("Another debugger is already attached");
  });
});

describe("Drawings with code", () => {
  it("tells the running sessions at once when they are turned on or off, and not of another setting", async () => {
    const h = harness();
    await h.store.set("codeDrawings", "on");
    await h.store.set("theme", "latte");
    await h.store.set("codeDrawings", "off");
    expect(h.codeDrawings.mock.calls).toEqual([[true], [false]]);
  });
});

describe("Code and diffs", () => {
  it("tells the window how code shows after each change, and refuses what it doesn't offer", async () => {
    const h = harness();
    const start = { diffLayout: "unified", codeSize: 13, wrapLines: true, tabWidth: 8 };
    await h.store.set("diffLayout", "split");
    await h.store.set("codeSize", "16");
    await h.store.set("wrapLines", "off");
    await h.store.set("tabWidth", "2");
    await h.store.set("theme", "latte");
    expect(h.codeLooks).toEqual([
      { ...start, diffLayout: "split" },
      { ...start, diffLayout: "split", codeSize: 16 },
      { ...start, diffLayout: "split", codeSize: 16, wrapLines: false },
      { diffLayout: "split", codeSize: 16, wrapLines: false, tabWidth: 2 },
    ]);
    await expect(h.store.set("diffLayout", "stacked")).rejects.toThrow("Layout must be one of unified, split");
    await expect(h.store.set("codeSize", "15")).rejects.toThrow("Code size must be one of 12, 13, 14, 16");
    await expect(h.store.set("tabWidth", "3")).rejects.toThrow("Tab width must be one of 2, 4, 8");
  });
});

describe("the default model's effort", () => {
  const claudeFile = (h: ReturnType<typeof harness>) => join(h.home, ".claude", "settings.json");
  const read = (h: ReturnType<typeof harness>) => JSON.parse(readFileSync(claudeFile(h), "utf8"));

  it("is kept in Claude Code's file for the model the default stands for, and nothing else there changes", async () => {
    const h = harness();
    mkdirSync(dirname(claudeFile(h)), { recursive: true });
    const modelSettings = {
      "claude-opus-5-6": { autoCompactWindow: "auto" },
      "claude-opus-5-5": { effortLevel: "low" },
    };
    writeFileSync(claudeFile(h), JSON.stringify({ theme: "dark", modelSettings }));
    const levels = ["low", "medium", "high", "xhigh"];
    expect(await h.store.defaultEffort()).toEqual({ model: "Opus 5.6", level: null, levels });

    await h.store.set("effort", "xhigh");
    expect(read(h)).toEqual({
      theme: "dark",
      modelSettings: { ...modelSettings, "claude-opus-5-6": { autoCompactWindow: "auto", effortLevel: "xhigh" } },
    });
    expect(await h.store.defaultEffort()).toMatchObject({ level: "xhigh" });
    // What home and New session say of the default model is asked anew.
    expect(h.onClaudeDefaultsChanged).toHaveBeenCalledOnce();

    // Another default model has an effort of its own.
    await h.store.set("model", "sonnet");
    expect(await h.store.defaultEffort()).toEqual({ model: "Sonnet 5.6", level: null, levels });

    await h.store.set("model", null);
    await h.store.defaultEffort();
    await h.store.set("effort", null);
    expect(read(h)).toEqual({ theme: "dark", modelSettings });
  });

  it("offers none for a model that takes none, and refuses one Claude Code doesn't keep", async () => {
    const h = harness();
    await h.store.set("model", "haiku");
    expect(await h.store.defaultEffort()).toEqual({ model: "Haiku 4.5", level: null, levels: [] });
    await expect(h.store.set("effort", "max")).rejects.toThrow("The effort must be one of low, medium, high, xhigh");
  });

  it("follows the environment, as the sessions do", async () => {
    const env = { ANTHROPIC_MODEL: "sonnet", CLAUDE_CODE_EFFORT_LEVEL: "max" };
    const h = harness({ env });
    expect(await h.store.defaultEffort()).toMatchObject({ model: "Sonnet 5.6", forced: "max" });
    await h.store.set("effort", "low");
    expect(read(h)).toEqual({ modelSettings: { "claude-sonnet-5-6": { effortLevel: "low" } } });
  });

  it("isn't saved for another model than the one it was shown for", async () => {
    const h = harness();
    await h.store.defaultEffort();
    mkdirSync(dirname(claudeFile(h)), { recursive: true });
    writeFileSync(claudeFile(h), '{"model":"sonnet"}');
    await expect(h.store.set("effort", "high")).rejects.toThrow("The default model is Sonnet 5.6 now");
    expect(read(h)).toEqual({ model: "sonnet" });
    // Settings reads it again, and the next pick is for Sonnet.
    expect(h.snapshots).not.toHaveLength(0);
    await h.store.defaultEffort();
    await h.store.set("effort", "high");
    expect(read(h).modelSettings).toEqual({ "claude-sonnet-5-6": { effortLevel: "high" } });
  });

  it("isn't saved when Claude Code doesn't say which model the default is", async () => {
    const h = harness({ claudeModels: async () => [{ value: "default", displayName: "Default", description: "" }] });
    await expect(h.store.set("effort", "high")).rejects.toThrow("Claude Code doesn't say which model Default is");
    expect(existsSync(claudeFile(h))).toBe(false);
  });

  it("shows one MoonVane doesn't offer, and takes the file's one effort from an older model too", async () => {
    const h = harness();
    mkdirSync(dirname(claudeFile(h)), { recursive: true });
    writeFileSync(claudeFile(h), '{"model":"claude-opus-4-7","effortLevel":"max"}');
    expect(await h.store.defaultEffort()).toMatchObject({ model: "Opus 4.7", level: "max" });
    await h.store.set("effort", null);
    expect(read(h).effortLevel).toBeUndefined();
    expect(await h.store.defaultEffort()).toMatchObject({ level: null });
  });

  it("never writes over a part of the file it can't read", async () => {
    const h = harness();
    mkdirSync(dirname(claudeFile(h)), { recursive: true });
    writeFileSync(claudeFile(h), '{"modelSettings": []}');
    await expect(h.store.set("effort", "low")).rejects.toThrow('"modelSettings" is not an object');
    expect(readFileSync(claudeFile(h), "utf8")).toBe('{"modelSettings": []}');
  });
});
