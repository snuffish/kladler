import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { MainMsg } from "@moonvane/core/protocol";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type OpenSession, type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";
import { type Layout, panes, type Workspace } from "../../../src/shared/workspaces.js";

vi.mock("node:fs/promises", { spy: true });

const ID = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const link = { file: "/work/b/docs/handoffs/b/1-to-2.md", phase: 1, tokens: 520, from: ID, at: 1_766_000_000_000 };
const A: OpenSession = {
  cwd: "/work/a",
  resume: null,
  mode: null,
  model: null,
  title: null,
  handoff: null,
  done: false,
  doneAt: null,
  doneByClaude: null,
  wasDone: false,
  readOnly: false,
  pull: null,
  own: null,
  head: null,
  push: null,
  item: null,
  coordinator: null,
  startedBy: null,
  startedIn: null,
  folders: [],
  begunAt: null,
  queued: null,
  turns: 0,
  tokens: 0,
  wakes: 0,
  link: null,
  lookedAt: null,
  passedOn: null,
  cut: false,
  brief: null,
  firstMessage: null,
  activeAt: 1000,
};

class FakeProcess extends EventEmitter implements SessionProcess {
  pid = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  postMessage(_msg: MainMsg): void {}
  ready(): void {
    this.emit("message", { type: "ready" });
  }
  exit(code: number): void {
    this.emit("exit", code);
  }
  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.exit(0));
    return true;
  }
}

function tempDir(prefix = "workspace-store-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function draw(rows: readonly Workspace[]): string[] {
  const one = (l: Layout): string =>
    l.kind === "pane"
      ? `[${l.tabs.map((t) => (t === l.active ? `${t}*` : t)).join(" ")}]`
      : `(${one(l.a)} ${l.dir === "row" ? "|" : "/"} ${one(l.b)})`;
  return rows.map((r) => `${one(r.root)} @${r.focus}`);
}

const paneOf = (rows: readonly Workspace[], session: string) =>
  rows.flatMap((r) => panes(r.root)).find((p) => p.tabs.includes(session))?.id as string;

function harness(file = join(tempDir(), "open-sessions.json")) {
  const forked: { cwd: string; proc: FakeProcess }[] = [];
  const changes: Workspace[][] = [];
  const saveErrors: unknown[] = [];
  const errors: { what: string; err: unknown }[] = [];
  let changedCalls = 0;

  const store = new WorkspaceStore({
    file,
    onChange: (next) => changes.push(next),
    onSaveError: (err) => saveErrors.push(err),
    onError: (what, err) => {
      errors.push({ what, err });
      return `e${errors.length}`;
    },
  });

  const sessions = new Sessions(
    (cwd) => {
      const proc = new FakeProcess();
      forked.push({ cwd, proc });
      return proc;
    },
    {
      forked: () => {},
      changed: () => {
        changedCalls += 1;
        store.syncSessions(sessions);
      },
      died: () => {},
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );

  return { file, store, sessions, forked, changes, saveErrors, errors, changedCalls: () => changedCalls };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("WorkspaceStore", () => {
  it("restores saved sessions and multi-pane workspaces in one batch with a single atomic write", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    const savedSessions: OpenSession[] = [
      {
        cwd: "/work/a",
        resume: ID,
        mode: "plan",
        model: "sonnet",
        title: "Fix the login",
        handoff: null,
        done: true,
        doneAt: null,
        doneByClaude: 1_766_000_000_000,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: null,
        coordinator: null,
        startedBy: null,
        startedIn: null,
        folders: [],
        begunAt: null,
        queued: null,
        turns: 0,
        tokens: 0,
        wakes: 0,
        link: "3a1b5c7d",
        lookedAt: null,
        passedOn: null,
        cut: false,
        brief: null,
        firstMessage: null,
        activeAt: 1_766_000_000_000,
      },
      {
        cwd: "/work/b",
        resume: null,
        mode: null,
        model: null,
        title: null,
        handoff: link,
        done: false,
        doneAt: null,
        doneByClaude: null,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" },
        coordinator: null,
        startedBy: 2,
        startedIn: "/work/d",
        folders: [],
        begunAt: 1_781_500_000_000,
        queued: null,
        turns: 6,
        tokens: 5200,
        wakes: 0,
        link: "9f2c41d7",
        lookedAt: null,
        passedOn: null,
        cut: false,
        brief: "Fix the dates.",
        firstMessage: null,
        activeAt: 1_766_000_000_000,
      },
      {
        cwd: "/work/c",
        resume: null,
        mode: "acceptEdits",
        model: null,
        title: null,
        handoff: null,
        done: false,
        doneAt: null,
        doneByClaude: null,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: null,
        coordinator: { mode: "auto", model: "opus" },
        startedBy: null,
        startedIn: null,
        folders: ["/work/d"],
        begunAt: null,
        queued: null,
        turns: 0,
        tokens: 0,
        wakes: 3,
        link: "70e6d2b8",
        lookedAt: 1_781_500_100_000,
        passedOn: null,
        cut: false,
        brief: null,
        firstMessage: "Go on with the export.",
        activeAt: 1_766_000_000_000,
      },
    ];
    const savedWorkspaces = [
      {
        root: { dir: "row" as const, ratio: 0.4, a: { tabs: [1, 2], active: 2 }, b: { tabs: [0], active: 0 } },
        focus: 0,
      },
    ];
    writeFileSync(file, JSON.stringify({ sessions: savedSessions, workspaces: savedWorkspaces }));

    const { store, sessions, forked, changes, changedCalls } = harness(file);
    const renameSpy = vi.mocked(fsPromises.rename);
    renameSpy.mockClear();

    const { first, failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    await store.flushed();

    expect(first).toBe("1");
    expect(changedCalls()).toBe(1);
    expect(changes).toHaveLength(1);
    expect(draw(store.list())).toEqual(["([2 3*] | [1*]) @1"]);
    // One atomic write for the whole restored batch, not N+1 writes overwriting disk with single rows.
    expect(renameSpy).toHaveBeenCalledTimes(1);
    expect(existsSync(`${file}.moonvane.tmp`)).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      ...{ sessions: savedSessions, workspaces: savedWorkspaces, quitAt: null },
    });

    for (const f of forked) f.proc.ready();
    expect(await failures).toEqual([]);
    await store.flushed();
  });

  it("reads a legacy array-only file from before workspaces, names, Mark done and model", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    writeFileSync(file, '[{"cwd":"/work/a","resume":null,"mode":null}]');

    const { store, sessions, forked } = harness(file);
    const { first, failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    await store.flushed();

    expect(first).toBe("1");
    expect(draw(store.list())).toEqual(["[1*] @1"]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      sessions: [{ ...A, activeAt: null, link: expect.any(String) }],
      workspaces: [{ root: { tabs: [0], active: 0 }, focus: 0 }],
      quitAt: null,
    });
    forked[0]?.proc.ready();
    expect(await failures).toEqual([]);
    await store.flushed();
  });

  it("reads a push from before one said who made it and when", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    const push = { iteration: 3, answered: 2, threads: 4 };
    writeFileSync(file, JSON.stringify([{ ...A, push }]));

    const { store, sessions, forked } = harness(file);
    const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    forked[0]?.proc.ready();
    expect(await failures).toEqual([]);
    expect(sessions.list()).toMatchObject([{ push: { ...push, by: null, at: null } }]);
    await store.flushed();
  });

  it("preserves an unreadable file untouched on disk when no sessions start and reports why it failed", async () => {
    const dir = tempDir();
    const cases: readonly [string, RegExp][] = [
      ["{", /JSON/],
      ['{"cwd":"/work/a"}', /is not a list of sessions/],
      ['[{"resume":null,"mode":null}]', /a session has no folder/],
      ['[{"cwd":"/a","resume":"../../etc","mode":null}]', /is not a session id/],
      ['[{"cwd":"/a","resume":null,"mode":"bypassPermissions"}]', /mode must be one of/],
      ['[{"cwd":"/a","resume":null,"mode":null,"title":3}]', /title is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"done":"yes"}]', /done is not true or false/],
      ['[{"cwd":"/a","resume":null,"mode":null,"handoff":{"file":"/a/h.md"}}]', /handoff is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"coordinator":true}]', /coordinator is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"coordinator":{"mode":"yolo"}}]', /mode must be one of/],
      ['[{"cwd":"/a","resume":null,"mode":null,"startedBy":"1"}]', /startedBy is not a place/],
      ['[{"cwd":"/a","resume":null,"mode":null,"startedBy":0}]', /started by one that is no coordinator/],
      ['[{"cwd":"/a","resume":null,"mode":null,"startedIn":1}]', /startedIn is not a folder/],
      ['[{"cwd":"/a","resume":null,"mode":null,"folders":["/b",1]}]', /folders are not a list of folders/],
      ['[{"cwd":"/a","resume":null,"mode":null,"brief":1}]', /brief is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"firstMessage":1}]', /firstMessage is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"begunAt":"now"}]', /begunAt is not a time/],
      ['[{"cwd":"/a","resume":null,"mode":null,"turns":null}]', /turns is not a number/],
      ['[{"cwd":"/a","resume":null,"mode":null,"tokens":"many"}]', /tokens is not a number/],
      ['[{"cwd":"/a","resume":null,"mode":null,"wakes":"many"}]', /wakes is not a number/],
      ['[{"cwd":"/a","resume":null,"mode":null,"link":2}]', /link is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"lookedAt":"today"}]', /lookedAt is not a time/],
      ['[{"cwd":"/a","resume":null,"mode":null,"passedOn":{"question":"Add it?"}}]', /passedOn is not a question/],
      [
        '[{"cwd":"/a","resume":null,"mode":null,"push":{"iteration":3,"answered":2,"threads":4,"by":5}}]',
        /push is not one/,
      ],
      ['[{"cwd":"/a","resume":null,"mode":null,"item":{"id":9108}}]', /named by its organization/],
      ['[{"cwd":"/a","resume":null,"mode":null,"cut":1}]', /cut is not true or false/],
      ['{"sessions":[],"quitAt":"yesterday"}', /quitAt is not a time/],
    ];
    for (const [content, pattern] of cases) {
      const file = join(tempDir(), "open-sessions.json");
      writeFileSync(file, content);
      const { store, sessions, changes } = harness(file);
      const renameSpy = vi.mocked(fsPromises.rename);
      renameSpy.mockClear();

      const { first, failures } = await store.restore(sessions, { dir: null, baseDir: dir });
      store.freezeForQuit();
      await store.flushed();

      expect(first).toBeNull();
      expect(changes).toEqual([]);
      expect(renameSpy).not.toHaveBeenCalled();
      expect(readFileSync(file, "utf8")).toBe(content);
      expect(await failures).toEqual([
        { session: null, what: expect.any(String), why: expect.stringMatching(pattern), id: "e1" },
      ]);
    }
  });

  it("falls back to single-row workspaces with a layout error when the saved workspaces section is invalid", async () => {
    const dir = tempDir();
    const savedSessions = [A, { ...A, cwd: "/work/b" }];
    const cases: readonly [unknown, RegExp][] = [
      [{ root: { tabs: [0], active: 0 }, focus: 0 }, /workspaces is not a list/],
      [[{ root: { tabs: [0], active: 0 }, focus: 1 }], /focuses a session it doesn't hold/],
      [[{ root: { tabs: [2], active: 2 }, focus: 2 }], /isn't in the list/],
      [
        [{ root: { dir: "row", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [0], active: 0 } }, focus: 0 }],
        /two places/,
      ],
      [[{ root: { tabs: [0], active: 1 }, focus: 0 }], /doesn't hold/],
      [
        [{ root: { dir: "up", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 0 }],
        /split is not one/,
      ],
    ];
    for (const [workspaces, pattern] of cases) {
      const file = join(tempDir(), "open-sessions.json");
      writeFileSync(file, JSON.stringify({ sessions: savedSessions, workspaces }));
      const { store, sessions, forked } = harness(file);

      const { first, failures } = await store.restore(sessions, { dir: null, baseDir: dir });
      expect(first).toBe("1");
      expect(draw(store.list())).toEqual(["[1*] @1", "[2*] @2"]);
      for (const f of forked) f.proc.ready();
      expect(await failures).toEqual([
        { session: null, what: expect.any(String), why: expect.stringMatching(pattern), id: "e1" },
      ]);
      await store.flushed();
    }
  });

  it("reuses a restored session matching --dir and starts a fresh one if that restored session fails ready", async () => {
    const projectA = tempDir("proj-a-");
    const fileOk = join(tempDir(), "open-sessions.json");
    writeFileSync(fileOk, JSON.stringify({ sessions: [{ ...A, cwd: projectA, resume: ID }], workspaces: [] }));

    // Case 1: restored session in --dir succeeds -> reused, no second process started.
    const ok = harness(fileOk);
    const resOk = await ok.store.restore(ok.sessions, { dir: projectA, baseDir: tmpdir() });
    expect(resOk.first).toBe("1");
    expect(ok.forked).toHaveLength(1);
    ok.forked[0]?.proc.ready();
    expect(await resOk.failures).toEqual([]);
    expect(ok.forked).toHaveLength(1);
    await ok.store.flushed();

    // Case 2: restored session in --dir fails before ready -> falls back to starting a fresh session in --dir.
    const fileFail = join(tempDir(), "open-sessions.json");
    writeFileSync(fileFail, JSON.stringify({ sessions: [{ ...A, cwd: projectA, resume: ID }], workspaces: [] }));
    const fail = harness(fileFail);
    const resFail = await fail.store.restore(fail.sessions, {
      dir: projectA,
      baseDir: tmpdir(),
    });
    expect(resFail.first).toBe("1");
    expect(fail.forked).toHaveLength(1);

    fail.forked[0]?.proc.exit(1);
    await vi.waitFor(() => expect(fail.forked).toHaveLength(2));
    expect(fail.forked[1]?.cwd).toBe(projectA);
    fail.forked[1]?.proc.ready();

    const list = await resFail.failures;
    expect(list).toMatchObject([{ session: "1", what: `Resuming the session in ${projectA}`, id: "e1" }]);
    expect(fail.sessions.list()).toMatchObject([
      { id: "1", cwd: projectA, state: "stopped" },
      { id: "2", cwd: projectA, state: "running" },
    ]);
    await fail.store.flushed();
  });

  it("opens the launch in a session of its own when only a coordinator is in --dir", async () => {
    const project = tempDir("proj-a-");
    const file = join(tempDir(), "open-sessions.json");
    const coordinator = { ...A, cwd: project, coordinator: { mode: null, model: null } };
    writeFileSync(file, JSON.stringify({ sessions: [coordinator], workspaces: [] }));
    const { store, sessions, forked } = harness(file);
    const restoring = store.restore(sessions, { dir: project, baseDir: tmpdir() });
    await vi.waitFor(() => expect(forked).toHaveLength(2));
    for (const f of forked) f.proc.ready();
    const { first, failures } = await restoring;
    expect(first).toBe("2");
    expect(await failures).toEqual([]);
    expect(sessions.list()).toMatchObject([
      { id: "1", coordinator: {} },
      { id: "2", cwd: project },
    ]);
    await store.flushed();
  });

  it("starts a new session for a --dir not in saved sessions and makes it first", async () => {
    const projectA = tempDir("proj-a-");
    const projectB = tempDir("proj-b-");
    const file = join(tempDir(), "open-sessions.json");
    writeFileSync(file, JSON.stringify({ sessions: [{ ...A, cwd: projectA }], workspaces: [] }));

    const { store, sessions, forked } = harness(file);
    const restoring = store.restore(sessions, { dir: projectB, baseDir: tmpdir() });
    await vi.waitFor(() => expect(forked).toHaveLength(2));
    forked[1]?.proc.ready();
    const { first, failures } = await restoring;
    expect(first).toBe("2");
    forked[0]?.proc.ready();
    expect(await failures).toEqual([]);
    await store.flushed();
    expect(draw(store.list())).toEqual(["[1*] @1", "[2*] @2"]);
  });

  it("opens cleanly with no session on a clean install without --dir, and starts in --dir when provided", async () => {
    const file = join(tempDir(), "open-sessions.json");
    const renameSpy = vi.mocked(fsPromises.rename);
    renameSpy.mockClear();

    const clean = harness(file);
    const r1 = await clean.store.restore(clean.sessions, {
      dir: null,
      baseDir: tmpdir(),
    });
    await clean.store.flushed();
    expect(r1.first).toBeNull();
    expect(clean.forked).toEqual([]);
    expect(await r1.failures).toEqual([]);
    expect(renameSpy).not.toHaveBeenCalled();

    const project = tempDir("proj-pick-");
    const withDir = harness(file);
    const restorePromise = withDir.store.restore(withDir.sessions, {
      dir: project,
      baseDir: tmpdir(),
    });
    await vi.waitFor(() => expect(withDir.forked).toHaveLength(1));
    withDir.forked[0]?.proc.ready();
    const r2 = await restorePromise;
    await withDir.store.flushed();
    expect(r2.first).toBe("1");
    expect(await r2.failures).toEqual([]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      sessions: [{ ...A, cwd: project, activeAt: expect.any(Number), link: expect.any(String) }],
      workspaces: [{ root: { tabs: [0], active: 0 }, focus: 0 }],
      quitAt: null,
    });
  });

  it("mutates workspaces via move, activate, resize and even, notifying listeners and persisting by session index", async () => {
    const { file, store, sessions, forked, changes } = harness();
    const started = ["/work/a", "/work/b", "/work/c"].map((cwd) => sessions.start(cwd, null));
    for (const f of forked) f.proc.ready();
    await Promise.all(started);
    changes.length = 0;

    store.move("2", { pane: paneOf(store.list(), "1"), zone: "right" });
    expect(draw(store.list())).toEqual(["([1*] | [2*]) @2", "[3*] @3"]);
    store.move("3", { pane: paneOf(store.list(), "1"), zone: "centre" });
    expect(draw(store.list())).toEqual(["([1 3*] | [2*]) @3"]);
    store.activate("1");
    expect(draw(store.list())).toEqual(["([1* 3] | [2*]) @1"]);

    const row = store.list()[0];
    const splitId = row?.root.kind === "split" ? row.root.id : "";
    store.resize(splitId, 0.3);
    store.resize(splitId, 0.72);
    await store.flushed();

    expect(changes).toHaveLength(5);
    expect(JSON.parse(readFileSync(file, "utf8")).workspaces).toEqual([
      { root: { dir: "row", ratio: 0.72, a: { tabs: [0, 2], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 0 },
    ]);

    store.even(row?.id as string);
    await store.flushed();
    expect(JSON.parse(readFileSync(file, "utf8")).workspaces).toEqual([
      { root: { dir: "row", ratio: 0.5, a: { tabs: [0, 2], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 0 },
    ]);

    const countBeforeError = changes.length;
    expect(() => store.move("99", "own")).toThrow("No session 99 in a workspace");
    expect(changes).toHaveLength(countBeforeError);
  });

  it("puts each session a coordinator starts in its row, and leaves one you moved out where it is", async () => {
    const { store, sessions, forked, file } = harness();
    const coordinator = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    forked[0]?.proc.ready();
    const by = await coordinator;
    void sessions.start("/work/b", null);
    void sessions.startFor(by, "/trees/dates", "Dates", "Fix the dates.");
    void sessions.startFor(by, "/trees/export", "Export", "Add an export.");
    expect(draw(store.list())).toEqual(["[1* 3 4] @1", "[2*] @2"]);
    store.move("3", "own");
    void sessions.startFor(by, "/trees/deps", "Upgrade", "Upgrade them.");
    expect(draw(store.list())).toEqual(["[1* 4 5] @1", "[2*] @2", "[3*] @3"]);
    await store.flushed();

    const next = harness(file);
    await next.store.restore(next.sessions, { dir: null, baseDir: "/" });
    expect(draw(next.store.list())).toEqual(["[1* 4 5] @1", "[2*] @2", "[3*] @3"]);
  });

  it("freezes persistence on freezeForQuit so stopAll leaves the last open sessions and layout intact on disk", async () => {
    const { file, store, sessions, forked } = harness();
    const started = ["/work/a", "/work/b"].map((cwd) => sessions.start(cwd, null));
    for (const f of forked) f.proc.ready();
    await Promise.all(started);
    store.move("2", { pane: paneOf(store.list(), "1"), zone: "right" });
    await store.flushed();

    const snapshot = JSON.parse(readFileSync(file, "utf8"));
    const renameSpy = vi.mocked(fsPromises.rename);
    renameSpy.mockClear();

    const before = Date.now();
    store.freezeForQuit();
    store.freezeForQuit();
    sessions.stopAll();
    // Wait for FakeProcess.kill's microtask exit events and any queued promises.
    await new Promise((r) => setImmediate(r));
    await store.flushed();

    expect(sessions.list().every((s) => s.state === "stopped")).toBe(true);
    // Once, for when it quit.
    expect(renameSpy).toHaveBeenCalledOnce();
    const { quitAt, ...kept } = JSON.parse(readFileSync(file, "utf8"));
    expect({ ...kept, quitAt: null }).toEqual(snapshot);
    expect(quitAt).toBeGreaterThanOrEqual(before);

    // It says so to the next launch alone: a crash after that is no quit.
    const next = harness(file);
    const restored = next.store.restore(next.sessions, { dir: null, baseDir: "/" });
    await vi.waitFor(() => expect(next.forked).toHaveLength(2));
    expect((await restored).quitAt).toBe(quitAt);
    await next.store.flushed();
    expect(JSON.parse(readFileSync(file, "utf8")).quitAt).toBeNull();
  });

  it("reports save failures through onSaveError only once across repeated failed writes", async () => {
    const badFile = join(tempDir(), "missing-subdir", "open-sessions.json");
    const { store, sessions, forked, saveErrors } = harness(badFile);

    const a = sessions.start("/work/a", null);
    forked[0]?.proc.ready();
    await a;
    const b = sessions.start("/work/b", null);
    forked[1]?.proc.ready();
    await b;
    await store.flushed();

    expect(saveErrors).toHaveLength(1);
    expect(saveErrors[0]).toBeInstanceOf(Error);
  });

  it("preserves open sessions and split workspaces on disk when running sessions crash unexpectedly", async () => {
    const { file, store, sessions, forked } = harness();
    const started = ["/work/a", "/work/b"].map((cwd) => sessions.start(cwd, null));
    for (const f of forked) f.proc.ready();
    await Promise.all(started);
    store.move("2", { pane: paneOf(store.list(), "1"), zone: "right" });
    await store.flushed();

    const beforeCrash = JSON.parse(readFileSync(file, "utf8"));
    const any = { ...A, activeAt: expect.any(Number), link: expect.any(String) };
    expect(beforeCrash).toEqual({
      sessions: [any, { ...any, cwd: "/work/b" }],
      workspaces: [
        { root: { dir: "row", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 1 },
      ],
      quitAt: null,
    });

    // Simulate an unexpected shared-pool crash taking every running session down together.
    for (const f of forked) f.proc.exit(137);
    await store.flushed();

    expect(sessions.list().every((s) => s.state === "stopped")).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(beforeCrash);

    // Archiving one of the crashed sessions updates open-sessions.json to keep only the remaining one.
    await sessions.archive("1");
    await store.flushed();
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      sessions: [{ ...any, cwd: "/work/b" }],
      workspaces: [{ root: { tabs: [0], active: 0 }, focus: 0 }],
      quitAt: null,
    });
  });

  it("persists and reloads standalone handoff links with phase: null and rejects invalid phase values (PL13)", async () => {
    const standaloneLink = { ...link, file: "/work/b/docs/handoffs/fix/handoff-1.md", phase: null };
    const { file, store, sessions, forked } = harness();
    const start = sessions.start("/work/b", null, null, null, null, standaloneLink);
    forked[0]?.proc.ready();
    await start;
    await store.flushed();
    const saved = JSON.parse(readFileSync(file, "utf8"));
    expect(saved.sessions[0]?.handoff).toEqual(standaloneLink);

    const { store: reloaded, sessions: fresh, forked: freshForked } = harness(file);
    const restoring = reloaded.restore(fresh, { dir: null, baseDir: tempDir() });
    await vi.waitFor(() => expect(freshForked).toHaveLength(1));
    freshForked[0]?.proc.ready();
    const res = await restoring;
    expect(await res.failures).toEqual([]);
    expect(fresh.list()[0]?.handoff).toEqual(standaloneLink);

    writeFileSync(
      file,
      JSON.stringify({ ...saved, sessions: [{ ...saved.sessions[0], handoff: { ...standaloneLink, phase: -1 } }] }),
    );
    const { store: bad, sessions: badSessions } = harness(file);
    const badRes = await bad.restore(badSessions, { dir: null, baseDir: tempDir() });
    expect((await badRes.failures)[0]?.why).toMatch(/handoff is not one/);
  });
});
