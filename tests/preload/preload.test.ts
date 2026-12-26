import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { resolve } from "node:path";
import { runInThisContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import type { MoonVaneBridge } from "../../src/shared/ipc.js";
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

const preloadPath = resolve(import.meta.dirname, "..", "..", "src/preload/preload.cts");
const preloadSource = readFileSync(preloadPath, "utf8");
// Node's default type-stripping leaves CommonJS `import x = require(...)` unsupported, so rewrite that single line.
const cjsSource = preloadSource.replace(
  /^import electron = require\("electron"\);$/m,
  'const electron = require("electron");',
);
if (cjsSource === preloadSource) throw new Error("Expected preload.cts to import electron via CommonJS require");
const preloadCode = stripTypeScriptTypes(cjsSource);
const runPreload = runInThisContext(`(function(require, process) {\n${preloadCode}\n})`, {
  filename: preloadPath,
}) as (req: (id: string) => unknown, process: { argv: string[] }) => void;

const KEYS = { ...DEFAULT_KEYS, "window.palette": "Mod+Shift+K", command: "%" };

function loadPreload(argv = ["moonvane", KEYS_ARGUMENT + encodeURIComponent(JSON.stringify(KEYS))]) {
  const listeners = new Map<string, Set<Listener>>();
  const pending = new Map<string, Deferred[]>();
  const invokeCalls: { channel: string; args: unknown[] }[] = [];
  const exposed: Record<string, unknown> = {};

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
      send: vi.fn(),
    },
    contextBridge: {
      exposeInMainWorld(name: string, api: unknown) {
        exposed[name] = api;
      },
    },
    webUtils: {
      getPathForFile: vi.fn(() => ""),
    },
  };

  runPreload(
    (id) => {
      if (id !== "electron") throw new Error(`Sandboxed preload may only require "electron", got "${id}"`);
      return electron;
    },
    { argv },
  );

  return {
    exposed,
    bridge: exposed.moonvane as MoonVaneBridge,
    invokeCalls,
    emit(channel: string, ...args: unknown[]) {
      for (const listener of [...(listeners.get(channel) ?? [])]) {
        listener({}, ...args);
      }
    },
    emitWithEvent(channel: string, event: unknown, ...args: unknown[]) {
      for (const listener of [...(listeners.get(channel) ?? [])]) {
        listener(event, ...args);
      }
    },
    nextInvoke(channel: string): Deferred {
      const next = pending.get(channel)?.shift();
      if (!next) throw new Error(`No pending invoke for ${channel}`);
      return next;
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

let env: ReturnType<typeof loadPreload>;

beforeEach(() => {
  env = loadPreload();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("preload subscribe helpers", () => {
  it("exposes the bridge on window.moonvane and requires only electron", () => {
    expect(Object.keys(env.exposed)).toEqual(["moonvane", "moonvaneKeys"]);
    expect(env.bridge).toBeDefined();
  });

  it("gives the page its keys before it draws, as main bound them, and won't do without", () => {
    expect(env.exposed.moonvaneKeys).toEqual(KEYS);
    expect(() => loadPreload(["moonvane"])).toThrow("made without its keys");
  });

  it.each([
    {
      name: "sessions",
      pushChannel: "sessions:changed",
      getChannel: "sessions:list",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void) => b.sessions(fn as never),
    },
    {
      name: "needsYou.onEarlier",
      pushChannel: "needs-you:earlier",
      getChannel: "needs-you:earlier-get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void) => b.needsYou.onEarlier(fn as never),
    },
    {
      name: "errors.onChange",
      pushChannel: "errors:changed",
      getChannel: "errors:get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void) => b.errors.onChange(fn as never),
    },
    {
      name: "settings.onChange",
      pushChannel: "settings:changed",
      getChannel: "settings:get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void) => b.settings.onChange(fn as never),
    },
    {
      name: "workspaces.on",
      pushChannel: "workspaces:changed",
      getChannel: "workspaces:list",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.workspaces.on(fn as never, onError),
    },
    {
      name: "work.onChange",
      pushChannel: "work:changed",
      getChannel: "work:get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.work.onChange(fn as never, onError),
    },
    {
      name: "builds.onChange",
      pushChannel: "builds:changed",
      getChannel: "builds:get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.builds.onChange(fn as never, onError),
    },
    {
      name: "discussions.onChange",
      pushChannel: "discussions:changed",
      getChannel: "discussions:get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.discussions.onChange(fn as never, onError),
    },
    {
      name: "outbox.onChange",
      pushChannel: "outbox:changed",
      getChannel: "outbox:get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.outbox.onChange(fn as never, onError),
    },
    {
      name: "pulls.onChange",
      pushChannel: "pulls:changed",
      getChannel: "pulls:get",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.pulls.onChange(fn as never, onError),
    },
    {
      name: "pulls.onComments",
      pushChannel: "pulls:comments-changed",
      getChannel: "pulls:comments",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.pulls.onComments(fn as never, onError),
    },
    {
      name: "onUsageWarning",
      pushChannel: "usage:warning-changed",
      getChannel: "usage:warning",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.onUsageWarning(fn as never, onError),
    },
    {
      name: "onHandoffAt",
      pushChannel: "handoff:at-changed",
      getChannel: "handoff:at",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.onHandoffAt(fn as never, onError),
    },
    {
      name: "onWorkingSpinner",
      pushChannel: "look:spinner-changed",
      getChannel: "look:spinner",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.onWorkingSpinner(fn as never, onError),
    },
    {
      name: "onCodeLook",
      pushChannel: "look:code-changed",
      getChannel: "look:code",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.onCodeLook(fn as never, onError),
    },
    {
      name: "onVimKeys",
      pushChannel: "keys:vim-changed",
      getChannel: "keys:vim",
      start: (b: MoonVaneBridge, fn: (v: unknown) => void, onError: (err: Error) => void) =>
        b.onVimKeys(fn as never, onError),
    },
  ])("$name ignores a stale initial reply once a push arrives", async ({ pushChannel, getChannel, start }) => {
    const received: unknown[] = [];
    const errors: Error[] = [];
    const unsubscribe = start(
      env.bridge,
      (value) => received.push(value),
      (err) => errors.push(err),
    );

    const initial = env.nextInvoke(getChannel);
    const fresh = { tag: "fresh" };
    const stale = { tag: "stale" };

    env.emit(pushChannel, fresh);
    initial.resolve(stale);
    await flush();

    expect(received).toEqual([fresh]);
    expect(errors).toEqual([]);
    unsubscribe();
  });

  it("needsYou.onQueue unpacks the initial reply and suppresses it if a push arrives first", async () => {
    const firstCalls: unknown[][] = [];
    const stop1 = env.bridge.needsYou.onQueue((waiting, sending, order) => firstCalls.push([waiting, sending, order]));
    env.nextInvoke("needs-you:get").resolve({ waiting: [{ id: "w1" }], sending: [{ id: "s1" }], order: "oldest" });
    await flush();
    expect(firstCalls).toEqual([[[{ id: "w1" }], [{ id: "s1" }], "oldest"]]);
    stop1();

    const raceCalls: unknown[][] = [];
    const stop2 = env.bridge.needsYou.onQueue((waiting, sending, order) => raceCalls.push([waiting, sending, order]));
    const initial = env.nextInvoke("needs-you:get");
    env.emit("needs-you:queue", [{ id: "fresh-w" }], [{ id: "fresh-s" }], "least-sure");
    initial.resolve({ waiting: [{ id: "stale-w" }], sending: [{ id: "stale-s" }], order: "oldest" });
    await flush();
    expect(raceCalls).toEqual([[[{ id: "fresh-w" }], [{ id: "fresh-s" }], "least-sure"]]);
    stop2();
  });

  it.each([
    {
      name: "plan.watch",
      pushChannel: "plan:changed",
      getChannel: "plan:get",
      start: (b: MoonVaneBridge, id: string, fn: (v: unknown) => void) => b.plan.watch(id, fn as never),
    },
    {
      name: "plan.onPhaseDone",
      pushChannel: "phase:done",
      getChannel: "phase:get",
      start: (b: MoonVaneBridge, id: string, fn: (v: unknown) => void) => b.plan.onPhaseDone(id, fn as never),
    },
  ])(
    "$name ignores pushes for other sessions without suppressing the initial reply, and suppresses stale replies on a matching push",
    async ({ pushChannel, getChannel, start }) => {
      const otherSession: unknown[] = [];
      const stop1 = start(env.bridge, "s1", (v) => otherSession.push(v));
      expect(env.invokeCalls.at(-1)).toEqual({ channel: getChannel, args: ["s1"] });
      const initial1 = env.nextInvoke(getChannel);

      // Push for a different session must neither fire fn nor mark s1's initial reply stale.
      env.emit(pushChannel, "s2", { tag: "other" });
      initial1.resolve({ tag: "initial-s1" });
      await flush();
      expect(otherSession).toEqual([{ tag: "initial-s1" }]);
      stop1();

      const matchingPush: unknown[] = [];
      const stop2 = start(env.bridge, "s1", (v) => matchingPush.push(v));
      const initial2 = env.nextInvoke(getChannel);

      env.emit(pushChannel, "s1", { tag: "fresh-s1" });
      initial2.resolve({ tag: "stale-s1" });
      await flush();
      expect(matchingPush).toEqual([{ tag: "fresh-s1" }]);
      stop2();
    },
  );

  it("runs a phase in an open session by its id, and names no folder", () => {
    void env.bridge.plan.runIn("s1", null);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "plan:run", args: [{ session: "s1", file: null }] });
    void env.bridge.plan.unqueued("s1", "Do phase 2");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "plan:unqueued", args: ["s1", "Do phase 2"] });
  });

  it("ignores initial replies and rejections after unsubscribe and detaches the push listener", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const sessionValues: unknown[] = [];
    const stopSessions = env.bridge.sessions((list) => sessionValues.push(list));
    const sessionsReq = env.nextInvoke("sessions:list");
    stopSessions();
    sessionsReq.resolve([{ id: "late" }]);
    env.emit("sessions:changed", [{ id: "after-unsub" }]);

    const settingsValues: unknown[] = [];
    const stopSettings = env.bridge.settings.onChange((s) => settingsValues.push(s));
    const settingsReq = env.nextInvoke("settings:get");
    stopSettings();
    settingsReq.reject(new Error("late failure"));

    const workspaceValues: unknown[] = [];
    const workspaceErrors: Error[] = [];
    const stopWorkspaces = env.bridge.workspaces.on(
      (rows) => workspaceValues.push(rows),
      (err) => workspaceErrors.push(err),
    );
    const workspaceReq = env.nextInvoke("workspaces:list");
    stopWorkspaces();
    workspaceReq.reject("boom");

    await flush();

    expect(sessionValues).toEqual([]);
    expect(settingsValues).toEqual([]);
    expect(workspaceValues).toEqual([]);
    expect(workspaceErrors).toEqual([]);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("reports initial invoke rejections to onError or console.error while still current, and ignores them after a push", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    // With onError: wraps non-Error rejections and forwards Error instances as-is.
    const errors: Error[] = [];
    const stop1 = env.bridge.pulls.onChange(
      () => {},
      (err) => errors.push(err),
    );
    env.nextInvoke("pulls:get").reject("network down");
    const exactError = new Error("auth expired");
    const stop1b = env.bridge.pulls.onComments(
      () => {},
      (err) => errors.push(err),
    );
    env.nextInvoke("pulls:comments").reject(exactError);
    await flush();
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBeInstanceOf(Error);
    expect(errors[0]?.message).toBe("network down");
    expect(errors[1]).toBe(exactError);
    stop1();
    stop1b();

    // With onError, once a push arrived, a stale rejection is suppressed.
    const errorsAfterPush: Error[] = [];
    const stop2 = env.bridge.pulls.onChange(
      () => {},
      (err) => errorsAfterPush.push(err),
    );
    const req2 = env.nextInvoke("pulls:get");
    env.emit("pulls:changed", { yours: [], reviewing: [] });
    req2.reject(new Error("stale fail"));
    await flush();
    expect(errorsAfterPush).toEqual([]);
    stop2();

    // Without onError: logs via console.error while current, and stays quiet after a push.
    const stop3 = env.bridge.sessions(() => {});
    const fail = new Error("list failed");
    env.nextInvoke("sessions:list").reject(fail);
    const stop4 = env.bridge.settings.onChange(() => {});
    const req4 = env.nextInvoke("settings:get");
    env.emit("settings:changed", {});
    req4.reject(new Error("stale settings fail"));
    await flush();
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith("IPC sessions:list failed:", fail);
    stop3();
    stop4();
  });
});

describe("preload pullKey unpacking", () => {
  it("projects only organization, repositoryId and id onto every pull IPC payload", () => {
    const fullPull = {
      organization: "org",
      repositoryId: "repo-1",
      id: 42,
      title: "Extra field that must not cross IPC",
      author: "someone",
    };
    const key = { organization: "org", repositoryId: "repo-1", id: 42 };

    const keyOnly: [string, () => unknown][] = [
      ["pulls:fix-state", () => env.bridge.pulls.fixState(fullPull as never)],
      ["pulls:target", () => env.bridge.pulls.target(fullPull as never)],
      ["pulls:bring-in", () => env.bridge.pulls.bringIn(fullPull as never)],
      ["pulls:suggest", () => env.bridge.pulls.suggest(fullPull as never)],
      ["pulls:seen", () => env.bridge.pulls.seen(fullPull as never)],
      ["pulls:read", () => env.bridge.pulls.read(fullPull as never)],
      ["pulls:read-again", () => env.bridge.pulls.readAgain(fullPull as never)],
      ["pulls:own", () => env.bridge.pulls.own(fullPull as never)],
      ["pulls:threads", () => env.bridge.pulls.threads(fullPull as never)],
      ["pulls:viewed", () => env.bridge.pulls.viewed(fullPull as never)],
      ["pulls:iterations", () => env.bridge.pulls.iterations(fullPull as never)],
    ];
    for (const [channel, call] of keyOnly) {
      void call();
      expect(env.invokeCalls.at(-1)).toEqual({ channel, args: [key] });
    }

    const fullItem = { organization: "shop", id: 1, title: "Retry" };
    void env.bridge.items.known({ organization: "shop", id: 1 });
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:known", args: [{ organization: "shop", id: 1 }] });
    void env.bridge.items.read({ organization: "shop", id: 1 });
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:read", args: [{ organization: "shop", id: 1 }] });
    void env.bridge.items.picture("shop", "a");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:picture", args: [{ organization: "shop", src: "a" }] });
    void env.bridge.items.states(fullItem);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:states", args: [{ organization: "shop", id: 1 }] });
    void env.bridge.items.sprints(fullItem);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:sprints", args: [{ organization: "shop", id: 1 }] });
    const move = { what: "state" as const, rev: 2, from: "Active", to: "Closed", comment: null, filled: [] };
    void env.bridge.items.move(fullItem, move);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:move", args: [{ organization: "shop", id: 1, ...move }] });
    void env.bridge.items.teammates(fullItem);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:teammates", args: [{ organization: "shop", id: 1 }] });
    const tasks = { sprint: "Payments", children: [], tasks: [{ title: "Read the balance", hours: 3, who: null }] };
    void env.bridge.items.createTasks(fullItem, tasks);
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "item:create-tasks",
      args: [{ organization: "shop", id: 1, ...tasks }],
    });
    const edit = { ...move, what: "title" as const, markdown: false };
    void env.bridge.items.edit(fullItem, edit);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:edit", args: [{ organization: "shop", id: 1, ...edit }] });
    const pull = { organization: "shop", repositoryId: "r1", id: 7 };
    void env.bridge.items.link(fullItem, { ...pull, projectId: "p1", url: "https://x/7" });
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "item:link",
      args: [{ organization: "shop", id: 1, pull: { projectId: "p1", repositoryId: "r1", id: 7 } }],
    });
    const answer = { item: { organization: "shop", id: 1 }, pull, when: "opened" as const };
    void env.bridge.follows.answer({ ...answer, pull: { ...pull, title: "Retry" } as typeof pull });
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "follows:answer", args: [answer] });
    void env.bridge.items.check({ organization: "shop", id: 1 }, { pull: 7, criteria: ["One email"] });
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "item:check",
      args: [{ organization: "shop", id: 1, pull: 7, criteria: ["One email"] }],
    });
    void env.bridge.items.split({ organization: "shop", id: 1 });
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:split", args: [{ organization: "shop", id: 1 }] });
    void env.bridge.items.history({ organization: "shop", id: 1 }, 200);
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "item:history",
      args: [{ organization: "shop", id: 1, before: 200 }],
    });
    void env.bridge.items.draft({ organization: "shop", id: 1 });
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:draft", args: [{ organization: "shop", id: 1 }] });
    void env.bridge.items.sumUp({ organization: "shop", id: 1 }, 30);
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "item:sum-up",
      args: [{ organization: "shop", id: 1, upTo: 30 }],
    });
    void env.bridge.items.organizations();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "item:organizations", args: [] });
    void env.bridge.items.start({ organization: "shop", project: "Payments", repositoryId: "r1" });
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "item:start",
      args: [{ organization: "shop", project: "Payments", repositoryId: "r1" }],
    });
    void env.bridge.work.standUp();
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "work:stand-up", args: [] });
    const old = { organization: "shop", id: 7, changed: "2026-10-01" };
    void env.bridge.work.keep(old);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "work:keep", args: [old] });
    void env.bridge.search.find({ words: "refund", order: "created", done: false });
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "search:find",
      args: [{ words: "refund", order: "created", done: false }],
    });
    const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };
    void env.bridge.search.more(team, [9012]);
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "search:more",
      args: [{ organization: "shop", projectId: "p1", ids: [9012] }],
    });
    const aside = { organization: "shop", id: 1, comment: 5, aside: true };
    void env.bridge.discussions.setAside(aside);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "discussions:set-aside", args: [aside] });
    void env.bridge.outbox.drop("k1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "outbox:drop", args: ["k1"] });
    void env.bridge.outbox.send("k1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "outbox:send", args: ["k1"] });
    void env.bridge.pulls.avatar("org/aad.QW5h");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:avatar", args: ["org/aad.QW5h"] });

    const range = { from: 1, to: 2 };
    void env.bridge.pulls.diff(fullPull as never, range);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:diff", args: [{ ...key, range }] });

    void env.bridge.pulls.askReReview(fullPull as never, "ready");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:re-review", args: [{ ...key, text: "ready" }] });

    const merge = { head: "a".repeat(40), squash: true, deleteBranch: true, closeTasks: false };
    void env.bridge.pulls.merge(fullPull as never, merge);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:merge", args: [{ ...key, ...merge }] });

    void env.bridge.pulls.markViewed(fullPull as never, [{ path: "a.ts", blob: null, added: 3 }] as never, true);
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "pulls:mark-viewed",
      args: [{ ...key, files: [{ path: "a.ts", blob: null }], on: true }],
    });

    const reply = { threadId: 7, body: "Done", resolve: true };
    void env.bridge.pulls.reply(fullPull as never, reply as never);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:reply", args: [{ ...key, ...reply }] });

    void env.bridge.pulls.push(fullPull as never, "abc");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:push", args: [{ ...key, head: "abc" }] });

    void env.bridge.pulls.pushRead(fullPull as never, range);
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:push-read", args: [{ ...key, range }] });

    void env.bridge.pulls.post(fullPull as never, [], [], "approve" as never, { read: "abc" });
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "pulls:post",
      args: [{ ...key, comments: [], settles: [], vote: "approve", read: "abc" }],
    });
  });
});

describe("preload session:port forwarding", () => {
  it("forwards sessionId and transferred port (or null refusal) to window.postMessage", () => {
    const postMessage = vi.fn();
    vi.stubGlobal("window", { postMessage });
    vi.stubGlobal("location", { origin: "app://kladler" });
    try {
      const fakePort = { id: "port-2" };
      const fresh = loadPreload();
      fresh.emitWithEvent("session:port", { ports: [fakePort] }, { sessionId: "2" });
      expect(postMessage).toHaveBeenLastCalledWith(
        { type: "moonvane:session-port", sessionId: "2", port: fakePort },
        "app://kladler",
        [fakePort],
      );

      fresh.emitWithEvent("session:port", { ports: [] }, { sessionId: "2" });
      expect(postMessage).toHaveBeenLastCalledWith(
        { type: "moonvane:session-port", sessionId: "2", port: null },
        "app://kladler",
      );

      // Missing or invalid metadata safely normalizes sessionId to null.
      fresh.emitWithEvent("session:port", { ports: [] }, null);
      expect(postMessage).toHaveBeenLastCalledWith(
        { type: "moonvane:session-port", sessionId: null, port: null },
        "app://kladler",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("preload settings.onOpen and errors.dismiss", () => {
  it("says when the application menu asks for Settings, until unsubscribed", () => {
    const opened = vi.fn();
    const stop = env.bridge.settings.onOpen(opened);
    env.emit("settings:open");
    expect(opened).toHaveBeenCalledExactlyOnceWith();
    stop();
    env.emit("settings:open");
    expect(opened).toHaveBeenCalledTimes(1);
    // Asked before the page listens: told once it does.
    env.bridge.settings.onOpen(opened)();
    expect(opened).toHaveBeenCalledTimes(2);
    env.bridge.settings.onOpen(opened)();
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it("says when the application menu asks for the Tour, also when it was before the page listens", () => {
    const opened = vi.fn();
    const stop = env.bridge.onOpenTour(opened);
    env.emit("tour:open");
    expect(opened).toHaveBeenCalledExactlyOnceWith();
    stop();
    env.emit("tour:open");
    expect(opened).toHaveBeenCalledTimes(1);
    env.bridge.onOpenTour(opened)();
    env.bridge.onOpenTour(opened)();
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it("invokes errors:dismiss with the error id", () => {
    void env.bridge.errors.dismiss("42");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "errors:dismiss", args: ["42"] });
  });

  it("forwards pulls.openFile, pulls.onRepoCheckouts, and settings repo checkout channels", async () => {
    void env.bridge.pulls.openFile("contoso/r1", "src/main/main.ts", 42);
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "pulls:open-file",
      args: ["contoso/r1", "src/main/main.ts", 42],
    });

    const received: Record<string, string>[] = [];
    const stop = env.bridge.pulls.onRepoCheckouts((map) => received.push(map), vi.fn());
    env.nextInvoke("pulls:repo-checkouts").resolve({ "contoso/r1": "/work/r1" });
    await flush();
    expect(received).toEqual([{ "contoso/r1": "/work/r1" }]);
    env.emit("pulls:repo-checkouts-changed", { "contoso/r1": "/work/r1-v2" });
    expect(received).toEqual([{ "contoso/r1": "/work/r1" }, { "contoso/r1": "/work/r1-v2" }]);
    stop();

    void env.bridge.settings.pickRepoCheckout("contoso/r1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:pick-repo-checkout", args: ["contoso/r1"] });

    void env.bridge.settings.clearRepoCheckout("contoso/r1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "settings:set", args: ["clearRepoCheckout", "contoso/r1"] });

    void env.bridge.pulls.sessionTarget("s1");
    expect(env.invokeCalls.at(-1)).toEqual({ channel: "pulls:session-target", args: ["s1"] });

    void env.bridge.pulls.openSessionPull("s1", { title: "Fix", description: "Details" });
    expect(env.invokeCalls.at(-1)).toEqual({
      channel: "pulls:session-open",
      args: ["s1", { title: "Fix", description: "Details" }],
    });
  });
});
