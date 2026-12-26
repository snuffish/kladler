import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import { runInThisContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MoonVaneBridge, NeedsYouBridge } from "../../src/shared/ipc.js";
import { KEYS_ARGUMENT } from "../../src/shared/key-map.js";

type Listener = (event: unknown, ...args: unknown[]) => void;

type Deferred = {
  promise: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
};

function deferred(): Deferred {
  let resolve!: (value: unknown) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function loadPreloadFile<T>(relPath: string) {
  const fullPath = resolve(import.meta.dirname, "..", "..", relPath);
  const source = readFileSync(fullPath, "utf8");
  const cjsSource = source.replace(
    /^import electron = require\("electron"\);$/m,
    'const electron = require("electron");',
  );
  if (cjsSource === source) throw new Error(`Expected ${relPath} to import electron via CommonJS require`);
  const code = stripTypeScriptTypes(cjsSource);
  const run = runInThisContext(`(function(require, process) {\n${code}\n})`, { filename: fullPath }) as (
    req: (id: string) => unknown,
    process: { argv: string[] },
  ) => void;

  const listeners = new Map<string, Set<Listener>>();
  const pending = new Map<string, Deferred[]>();
  const invokeCalls: { channel: string; args: unknown[] }[] = [];
  const sendCalls: { channel: string; args: unknown[] }[] = [];
  let exposedName: string | null = null;
  let bridge: unknown = null;

  const electron = {
    ipcRenderer: {
      on(channel: string, listener: Listener) {
        let set = listeners.get(channel);
        if (!set) {
          set = new Set();
          listeners.set(channel, set);
        }
        set.add(listener);
      },
      off(channel: string, listener: Listener) {
        listeners.get(channel)?.delete(listener);
      },
      invoke(channel: string, ...args: unknown[]) {
        invokeCalls.push({ channel, args });
        const next = deferred();
        const queue = pending.get(channel) ?? [];
        queue.push(next);
        pending.set(channel, queue);
        return next.promise;
      },
      send(channel: string, ...args: unknown[]) {
        sendCalls.push({ channel, args });
      },
    },
    contextBridge: {
      exposeInMainWorld(name: string, api: unknown) {
        // The window's keys come after its bridge.
        exposedName ??= name;
        bridge ??= api;
      },
    },
  };

  run(
    (id) => {
      if (id !== "electron") throw new Error(`Sandboxed preload may only require "electron", got "${id}"`);
      return electron;
    },
    { argv: [`${KEYS_ARGUMENT}%7B%7D`] },
  );

  if (!bridge) throw new Error(`${relPath} did not expose a bridge`);

  return {
    exposedName,
    bridge: bridge as T,
    listeners,
    invokeCalls,
    sendCalls,
    emit(channel: string, ...args: unknown[]) {
      for (const listener of [...(listeners.get(channel) ?? [])]) listener({}, ...args);
    },
    nextInvoke(channel: string): Deferred {
      const next = pending.get(channel)?.shift();
      if (!next) throw new Error(`No pending invoke for ${channel}`);
      return next;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

const PRIVILEGED_TOP_KEYS = [
  "connect",
  "start",
  "stop",
  "restart",
  "rename",
  "archive",
  "markDone",
  "folderOf",
  "folderAt",
  "cloud",
  "pathOf",
  "workspaces",
  "pickFolder",
  "recentFolders",
  "onSetupChecks",
  "openAt",
  "toggleTheme",
  "controlWindow",
  "claudeDefaultMode",
  "claudeDefaultModel",
  "history",
  "review",
  "handoff",
  "plan",
  "spendByDay",
  "onUsageWarning",
  "onHandoffAt",
  "onWorkingSpinner",
  "onCodeLook",
  "onVimKeys",
  "errors",
  "onDrawingEnded",
  "onOpenTour",
  "feedback",
] as const;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("preload.cts settings", () => {
  it("routes all Settings and DevOps calls to their IPC channels and handles stale replies cleanly", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const env = loadPreloadFile<MoonVaneBridge>("src/preload/preload.cts");

    // onChange suppresses stale initial reply when a push arrives first and cleans up on unsubscribe.
    const seen: unknown[] = [];
    const off = env.bridge.settings.onChange((s) => seen.push(s));
    const init = env.nextInvoke("settings:get");
    env.emit("settings:changed", { theme: "latte" });
    init.resolve({ theme: "mocha" });
    await flush();
    expect(seen).toEqual([{ theme: "latte" }]);
    off();
    env.emit("settings:changed", { theme: "after-off" });
    expect(seen).toEqual([{ theme: "latte" }]);

    // onChange logs initial errors while active.
    const off2 = env.bridge.settings.onChange(() => {});
    const boom = new Error("read failed");
    env.nextInvoke("settings:get").reject(boom);
    await flush();
    expect(errorSpy).toHaveBeenCalledWith("IPC settings:get failed:", boom);
    off2();

    // Every direct invoke method forwards the expected channel and arguments.
    void env.bridge.settings.set("theme", "latte");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:set", args: ["theme", "latte"] });
    void env.bridge.settings.removeRule("allow", "Bash(git status)");
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "settings:set",
      args: ["removeRule", { list: "allow", rule: "Bash(git status)" }],
    });
    void env.bridge.settings.forgetFolder("/repo");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:set", args: ["forgetFolder", "/repo"] });
    void env.bridge.settings.effort();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:effort", args: [] });
    void env.bridge.settings.repos();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:repos", args: [] });
    void env.bridge.settings.neverRead("org/proj/repo");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:set", args: ["neverRead", "org/proj/repo"] });
    void env.bridge.settings.readAgain("org/proj/repo");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:set", args: ["readAgain", "org/proj/repo"] });
    void env.bridge.settings.pickRepoCheckout("org/r1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:pick-repo-checkout", args: ["org/r1"] });
    void env.bridge.settings.clearRepoCheckout("org/r1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:set", args: ["clearRepoCheckout", "org/r1"] });
    void env.bridge.settings.openKeyMap();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:open-keys", args: [] });
    void env.bridge.settings.resetKeyMap();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:set", args: ["resetKeys", null] });
    void env.bridge.settings.revealLogs();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:reveal-logs", args: [] });
    void env.bridge.settings.about();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:about", args: [] });
    void env.bridge.settings.copyDiagnostics();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:copy-diagnostics", args: [] });
    void env.bridge.settings.projects();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:projects", args: [] });
    void env.bridge.settings.setProject("/repo", "model", "opus");
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "settings:set-project",
      args: [{ path: "/repo", key: "model", value: "opus" }],
    });
    void env.bridge.settings.claude.account();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "claude:account", args: [] });
    void env.bridge.settings.claude.setToken("tok-123");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "claude:set-token", args: ["tok-123"] });
    void env.bridge.settings.claude.clearToken();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "claude:clear-token", args: [] });
    void env.bridge.settings.devOps.account();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "devops:account", args: [] });
    void env.bridge.settings.devOps.signIn({ kind: "cli" });
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "devops:sign-in", args: [{ kind: "cli" }] });
    void env.bridge.settings.devOps.signOut(2);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "devops:sign-out", args: [2] });
  });
});

describe("preload-panel.cts (Answer Panel minimal bridge)", () => {
  type PanelBridge = Pick<MoonVaneBridge, "sessions"> & {
    needsYou: Pick<NeedsYouBridge, "onQueue" | "answer" | "open">;
  };

  it("exposes ONLY sessions, needsYou.{onQueue,answer,open} and viewFailed", () => {
    const env = loadPreloadFile<Record<string, unknown>>("src/preload/preload-panel.cts");
    expect(env.exposedName).toBe("moonvane");
    expect(Object.keys(env.bridge).sort()).toEqual(["needsYou", "sessions", "viewFailed"]);
    expect(env.listeners.size).toBe(0);

    for (const forbidden of [...PRIVILEGED_TOP_KEYS, "settings", "pulls", "discussions", "builds"]) {
      expect(env.bridge).not.toHaveProperty(forbidden);
    }

    const needsYou = env.bridge.needsYou as Record<string, unknown>;
    expect(Object.keys(needsYou).sort()).toEqual(["answer", "onQueue", "open"]);
    for (const forbidden of ["hold", "undo", "onJump", "onChime", "next", "onEarlier"]) {
      expect(needsYou).not.toHaveProperty(forbidden);
    }
  });

  it("wires sessions and needsYou queue/answer/open, and drops a stale reply", async () => {
    const env = loadPreloadFile<PanelBridge>("src/preload/preload-panel.cts");

    // sessions subscription
    const sessionLists: unknown[] = [];
    const offSessions = env.bridge.sessions((list) => sessionLists.push(list));
    const sessionsInit = env.nextInvoke("sessions:list");
    env.emit("sessions:changed", [{ id: "1" }]);
    sessionsInit.resolve([{ id: "stale" }]);
    await flush();
    expect(sessionLists).toEqual([[{ id: "1" }]]);
    offSessions();

    // needsYou.onQueue unpacks initial object and forwards pushes
    const queues: unknown[][] = [];
    const offQueue = env.bridge.needsYou.onQueue((w, s, o) => queues.push([w, s, o]));
    env.nextInvoke("needs-you:get").resolve({ waiting: [{ id: "w1" }], sending: [], order: "oldest" });
    await flush();
    expect(queues).toEqual([[[{ id: "w1" }], [], "oldest"]]);
    env.emit("needs-you:queue", [], [{ id: "s1" }], "least-sure");
    expect(queues).toHaveLength(2);
    offQueue();

    // needsYou.answer and needsYou.open
    const msg = { type: "answer", id: "c1", answer: { decision: "allow" } } as const;
    void env.bridge.needsYou.answer("s1", msg);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "needs-you:answer", args: ["s1", msg] });
    void env.bridge.needsYou.open("c1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "needs-you:open", args: ["c1"] });
  });
});
