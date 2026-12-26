// The sessions a coordinator started beyond the number you let run at a time (decision 0087): real sessions, worktrees,
// words and open-sessions.json, with the process each session runs in faked.

import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { HostMsg, MainMsg, RateLimit } from "@moonvane/core/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { Landings } from "../../../src/main/coordinator/landing.js";
import { landingPulls } from "../../../src/main/coordinator/landing-pulls.js";
import { CoordinatorLimits } from "../../../src/main/coordinator/limits.js";
import { Notes } from "../../../src/main/coordinator/notes.js";
import { WAKE_MS, Wakes } from "../../../src/main/coordinator/wakes.js";
import { Words } from "../../../src/main/coordinator/words.js";
import { Worktrees } from "../../../src/main/coordinator/worktrees.js";
import { type SessionInfo, type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";
import { costs } from "../../../src/shared/limits.js";

class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = null;
  posted: MainMsg[] = [];
  constructor() {
    super();
    queueMicrotask(() => this.emit("message", { type: "ready" }));
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

vi.setConfig({ testTimeout: 30_000 });

let root: string;
let web: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-queue-")));
  web = join(root, "shop-web");
  mkdirSync(web);
  git("init", "-q", "-b", "main");
  writeFileSync(join(web, "README.md"), "# shop-web\n");
  git("add", ".");
  git("commit", "-q", "-m", "First");
});
/** Ends what a launch still does in `root`. */
const quits: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(quits.splice(0).map((quit) => quit()));
  rmSync(root, { recursive: true, force: true });
});

const git = (...args: string[]) =>
  String(execFileSync("git", ["-C", web, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args]));

const wanted = (name: string) => ({ name, brief: `Do ${name}.`, branch: `lanes/${name}`, owns: `src/${name}` });

/** Git makes several worktrees in a row, on a machine that may be busy. */
const SLOW = { timeout: 10_000 };

/** MoonVane as one launch has it, with what the last one kept in `root`. No process starts in the `broken` folders. */
async function launch(broken = new Set<string>()) {
  /** What Settings has. */
  const limits = { sessions: 3, turns: 40, dollars: 30, share: 80 };
  const held: CoordinatorLimits = new CoordinatorLimits({
    ...{ file: join(root, "coordinator-limits.json"), settings: () => limits },
    changed: (now, before) => {
      wakes.limitsChanged(now, before);
      coordinators.startWaiting();
    },
    failed: (err) => failed(err),
  });
  const processes = new Map<string, FakeProcess>();
  const failed = vi.fn();
  const words = new Words(join(root, "coordinators.json"), failed, () => undefined);
  words.load();
  const store = new WorkspaceStore({
    ...{ file: join(root, "open-sessions.json"), onChange: () => undefined, onError: () => "e1", onSaveError: failed },
  });
  const sessions: Sessions = new Sessions(
    (cwd, _start, id) => {
      if (broken.has(basename(cwd))) throw new Error("Session host is not built");
      const p = new FakeProcess();
      processes.set(id, p);
      return p;
    },
    {
      forked: () => undefined,
      changed: (list) => {
        coordinators.follow(list);
        store.syncSessions(sessions);
      },
      died: () => undefined,
      message: (id, msg) => {
        if (msg.type === "spent") {
          const by = costs(sessions.list(), id);
          if (by) held.spent(sessions.linkOf(by.id), msg.usd);
        }
        coordinators.heard(id, msg);
        wakes.heard(id, msg);
      },
      exited: (id) => coordinators.drop(id),
    },
    {
      ...{ isTeammates: () => false, mayRead: () => true, reviewContext: () => null },
      ...{ branchOf: () => null, branchNews: async () => null },
    },
  );
  const about = {
    ...{ sessions: () => sessions, cardWaits: () => false, conversation: async () => [], words, failed },
    nameOf: (id: string) => sessions.list().find((s) => s.id === id)?.title ?? "untitled",
    limits: () => held.now(),
  };
  const worktrees = new Worktrees(join(root, "worktrees"));
  const coordinators: Coordinators = new Coordinators({
    ...{ ...about, worktrees, notes: new Notes(join(root, "notes"), () => undefined) },
    catchUp: () => null,
    tookBack: () => undefined,
    leftQueue: (id, error) => wakes.leftQueue(id, error),
  });
  quits.push(async () => {
    await worktrees.stop();
    // A start that stops here still changes the list a moment later, and that save would go on while `root` is deleted.
    store.freezeForQuit();
    await store.flushed();
  });
  const workLeft = async () => ({ commits: 0, files: 0 });
  const wakes: Wakes = new Wakes({
    ...{ ...about, checked: async () => null, workLeft },
    lastCalls: async () => [],
  });
  held.load();
  const { first, failures } = await store.restore(sessions, { dir: null, baseDir: root });
  expect(await failures).toHaveLength(broken.size);
  const id = first ?? (await coordinators.start(web, { mode: "auto", model: "opus" }));

  const heard = () => processes.get(id)?.posted ?? [];
  const card = () =>
    heard()
      .flatMap((m) => (m.type === "proposed" ? [m.card] : []))
      .at(-1);
  let asks = 0;
  /** Has the coordinator call a tool; gives what it gets back, once it does. */
  const call = async (what: Parameters<Coordinators["answer"]>[2]) => {
    asks += 1;
    const ask = asks;
    await coordinators.answer(id, ask, what);
    return () => heard().find((m) => m.type === "coordinated" && m.ask === ask);
  };
  /** Has it propose sessions, and presses Start; resolves with what the coordinator is told. */
  const start = async (...names: string[]) => {
    const answer = await call({
      ...{ tool: "start_sessions", sessions: names.map((name) => ({ ...wanted(name), folder: web })) },
    });
    coordinators.startProposal(
      id,
      card()?.id ?? "",
      card()?.sessions.map((s) => s.brief),
    );
    return vi.waitFor(() => {
      const said = answer() ?? (card()?.problem === undefined ? undefined : { error: card()?.problem });
      if (!said) throw new Error("not yet");
      return said;
    }, SLOW);
  };
  /** The sessions it started: each one's name and state, and `done` for one that is. */
  const its = () =>
    sessions
      .list()
      .flatMap((s) => (s.startedBy === id ? [`${s.title} ${s.done ? "done" : s.state}${s.error ? "!" : ""}`] : []));
  const named = (name: string): SessionInfo => {
    const session = sessions.list().find((s) => s.title === name);
    if (!session) throw new Error(`No session ${name}`);
    return session;
  };
  const settles = (states: string[]) => vi.waitFor(() => expect(its()).toEqual(states), SLOW);
  return {
    ...{ id, limits, held, broken, failed, store, sessions, coordinators, worktrees, wakes, processes },
    ...{ heard, card, call, start, its, named, settles },
  };
}

it("starts as many as may run at a time, and queues the rest with their briefs and no worktree", async () => {
  const c = await launch();
  const said = await c.start("a", "b", "c", "d");
  expect(c.card()).toMatchObject({ atATime: 3 });
  expect(c.its()).toEqual(["a running", "b running", "c running", "d queued"]);
  expect(said).toMatchObject({
    value: {
      sessions: [
        { name: "a", folder: expect.stringContaining("lanes-a") },
        { name: "b" },
        { name: "c" },
        {
          name: "d",
          branch: "lanes/d",
          id: c.named("d").link,
          queued: expect.stringContaining("one of your sessions is done"),
        },
      ],
    },
  });
  expect(c.named("d")).toMatchObject({
    ...{ cwd: web, branch: { name: "lanes/d", pushed: false } },
    brief: expect.stringMatching(/^Do d\.\n\nYou own src\/d/),
  });
  expect(git("branch", "--list", "lanes/*")).not.toContain("lanes/d");
  expect(c.processes.size).toBe(4);
});

it("starts a queued one, the oldest first, when one is done or archived, in a worktree and with its brief", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d", "e");
  c.sessions.markDone(c.named("a").id, true);
  await c.settles(["a done", "b running", "c running", "d running", "e queued"]);
  const d = c.named("d");
  expect(d.cwd).toBe(join(root, "worktrees", basename(join(d.cwd, "..")), "lanes-d"));
  expect(d.brief).toBeUndefined();
  expect(c.processes.get(d.id)?.posted).toMatchObject([
    { type: "say", text: expect.stringMatching(/^Do d\./), by: { who: "coordinator", label: "brief" } },
  ]);
  expect(c.sessions.open().find((s) => s.title === "d")).toMatchObject({ mode: "auto", model: "opus", queued: null });
  await c.sessions.archive(c.named("b").id);
  await c.settles(["a done", "c running", "d running", "e running"]);
});

it("starts a queued one with the mode and model picked since, and leaves those that run theirs", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  await c.coordinators.start(web, { mode: "plan", model: "haiku" });
  c.sessions.markDone(c.named("a").id, true);
  await c.settles(["a done", "b running", "c running", "d running"]);
  const openAs = (title: string) => c.sessions.open().find((s) => s.title === title);
  expect(openAs("d")).toMatchObject({ mode: "plan", model: "haiku" });
  expect(openAs("b")).toMatchObject({ mode: "auto", model: "opus" });
});

it("queues and starts one for another of its folders there, also after a relaunch", async () => {
  const c = await launch();
  const api = join(root, "shop-api");
  execFileSync("git", ["clone", "-q", web, api]);
  await c.start("a", "b", "c");
  const saved = c.sessions.open().map((s) => (s.coordinator ? { ...s, folders: [api] } : s));
  await c.store.flushed();
  const file = join(root, "open-sessions.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), sessions: saved }));
  const both = await launch();
  void both.call({ ...{ tool: "start_sessions", sessions: [{ ...wanted("d"), folder: api }] } });
  await vi.waitFor(() => expect(both.card()).toBeDefined());
  both.coordinators.startProposal(both.id, both.card()?.id ?? "", ["Do d."]);
  await both.settles(["a running", "b running", "c running", "d queued"]);
  expect(both.named("d")).toMatchObject({ cwd: api, startedIn: api });
  await both.store.flushed();
  const again = await launch();
  expect(again.sessions.list().find((s) => s.id === again.id)?.folders).toEqual([api]);
  again.sessions.markDone(again.named("a").id, true);
  await again.settles(["a done", "b running", "c running", "d running"]);
  const lanes = (cwd: string) => String(execFileSync("git", ["-C", cwd, "branch", "--list", "lanes/d"])).trim();
  expect([lanes(api), lanes(web)]).toEqual([expect.stringContaining("lanes/d"), ""]);
  expect(again.named("d").startedIn).toBe(api);
});

it("starts as many more as Settings lets run once that number goes up, and stops none when it goes down", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d", "e");
  c.limits.sessions = 4;
  c.held.look();
  // A second change while the first one's worktree is made starts no second.
  c.coordinators.startWaiting();
  await c.settles(["a running", "b running", "c running", "d running", "e queued"]);
  c.limits.sessions = 1;
  c.held.look();
  c.sessions.markDone(c.named("a").id, true);
  c.sessions.markDone(c.named("b").id, true);
  await c.worktrees.make([], () => undefined);
  expect(c.its()).toEqual(["a done", "b done", "c running", "d running", "e queued"]);
});

it("holds the number whatever the coordinator calls, and no call changes it", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  const session = c.named("d").link ?? "";
  const calls = [
    { tool: "list_sessions" },
    { tool: "read_session", id: session },
    { tool: "message_session", session, text: "Start now.", word: "w1", summary: "Told it to start." },
    { tool: "pass_on", session, question: "Start?", why: "It waits", rule: "" },
    { tool: "note_word", quote: "run four at a time" },
    { tool: "list_words" },
    { tool: "write_note", subject: "Limits", line: "Four run at a time.", session },
    { tool: "read_notes" },
  ] as const;
  for (const what of calls) await c.call(what);
  await c.start("e");
  await c.worktrees.make([], () => undefined);
  expect(c.held.now()).toEqual({
    sessions: 3,
    turns: 40,
    dollars: 30,
    spentUp: {},
    share: 80,
    raisedAt: null,
    window: null,
  });
  expect(c.its()).toEqual(["a running", "b running", "c running", "d queued", "e queued"]);
  const listed = (await c.call({ tool: "list_sessions" }))();
  expect(listed).toMatchObject({
    value: { sessions: [{}, {}, {}, { name: "d", state: "queued", branch: "lanes/d", left: null }, {}] },
  });
});

it("keeps the queue across a quit, and goes on with it at the next launch", async () => {
  const before = await launch();
  await before.start("a", "b", "c", "d");
  await before.store.flushed();
  before.store.freezeForQuit();

  const c = await launch();
  await c.settles(["a running", "b running", "c running", "d queued"]);
  expect(c.named("d")).toMatchObject({ brief: expect.stringContaining("Do d."), branch: { name: "lanes/d" } });
  c.sessions.markDone(c.named("c").id, true);
  await c.settles(["a running", "b running", "c done", "d running"]);
});

it("says on its row and to the coordinator why one couldn't start, starts the next, and tries again when you ask", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
  const c = await launch();
  await c.start("a", "b", "c", "d", "e");
  git("branch", "lanes/d");
  c.sessions.markDone(c.named("a").id, true);
  await c.settles(["a done", "b running", "c running", "d queued!", "e running"]);
  expect(c.named("d").error).toContain("There is already a branch lanes/d");
  expect((await c.call({ tool: "list_sessions" }))()).toMatchObject({
    value: {
      sessions: [
        {},
        {},
        {},
        { state: "queued", cantStart: expect.stringMatching(/already a branch.*Only the person/) },
        {},
      ],
    },
  });
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  const wake = c.heard().find((m) => m.type === "say");
  expect(wake).toMatchObject({ by: { label: "wake", wake: { headline: "d couldn't start", more: 1 } } });
  expect(wake).toMatchObject({
    text: expect.stringMatching(
      /\[d\]\(session:\w+\) couldn't start at its turn in the queue: “.*already a branch.*\[e\]\(session:\w+\) started/s,
    ),
  });

  git("branch", "-D", "lanes/d");
  await c.sessions.restart(c.named("d").id);
  // There is no place for it now, so it waits again.
  expect(c.its()).toEqual(["a done", "b running", "c running", "d queued", "e running"]);
  await expect(c.sessions.restart(c.named("d").id)).rejects.toThrow("MoonVane starts it at its turn");
  c.sessions.markDone(c.named("b").id, true);
  await c.settles(["a done", "b done", "c running", "d running", "e running"]);
});

it("leaves one whose process doesn't start stopped in its worktree, where Restart gives it its brief", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  c.broken.add("lanes-d");
  c.sessions.markDone(c.named("a").id, true);
  await c.settles(["a done", "b running", "c running", "d stopped!"]);
  c.broken.clear();
  await c.sessions.restart(c.named("d").id);
  expect(c.processes.get(c.named("d").id)?.posted).toMatchObject([
    { type: "say", text: expect.stringMatching(/^Do d\./) },
  ]);
});

it("lets one go when it is archived, also while its worktree is made, and all of them with their coordinator", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d", "e", "f");
  c.sessions.markDone(c.named("a").id, true);
  await c.sessions.archive(c.named("d").id);
  await c.settles(["a done", "b running", "c running", "e running", "f queued"]);
  expect(git("branch", "--list", "lanes/*")).not.toContain("lanes/d");
  await c.sessions.archive(c.id);
  expect(c.sessions.list().map((s) => s.title)).toEqual(["a", "b", "c", "e"]);
});

it("has nothing to mark done, write to or show in Landing before it starts", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  const { id } = c.named("d");
  expect(() => c.sessions.markDone(id, true)).toThrow("It hasn't started");
  await expect(c.sessions.ensureRunning(id)).rejects.toThrow("waits in the queue");
  expect(c.sessions.send(id, { type: "say", text: "Hi", by: { who: "moonvane", label: "wake" } })).toBe(false);
  // Without a remote, nothing is asked of it.
  const devOps = (): never => expect.unreachable("Azure DevOps was asked");
  const landings = new Landings({
    ...{ sessions: () => c.sessions, file: join(root, "landing.json"), landed: join(root, "landed.json") },
    ...{
      changed: () => undefined,
      failed: c.failed,
      pushed: () => undefined,
      committed: () => undefined,
      pullOpen: () => undefined,
    },
    ...{
      nameOf: (id) => id,
      titleOf: (id) => id,
      cardWaits: () => false,
      pulls: landingPulls(devOps),
      brief: async () => "",
    },
  });
  expect((await landings.of(c.id))[0]?.rows.map((r) => r.session)).toEqual(
    ["a", "b", "c"].map((name) => c.named(name).id),
  );
  expect(c.failed).not.toHaveBeenCalled();
});

it("says on the card when a queued one could never have its branch, and then starts and queues none", async () => {
  const c = await launch();
  git("branch", "lanes/d");
  expect(await c.start("a", "b", "c", "d")).toEqual({ error: "d: There is already a branch lanes/d." });
  expect(c.its()).toEqual([]);
  c.coordinators.drop(c.id, c.card()?.id);
  await c.start("a", "b", "c", "e");
  expect(await c.start("e")).toEqual({ error: "e: e waits to start on the branch lanes/e." });
  c.coordinators.drop(c.id, c.card()?.id);
  // Git has neither yet, and could keep only one of them.
  expect(await c.start("e/more")).toEqual({
    error: "e/more: e waits to start on the branch lanes/e, which clashes with lanes/e/more.",
  });
  expect(c.its()).toEqual(["a running", "b running", "c running", "e queued"]);
});

it("lets another repository have a branch of the name that a queued one waits for", async () => {
  const c = await launch();
  await c.start("a", "b", "c", "d");
  const api = join(root, "shop-api");
  execFileSync("git", ["clone", "-q", web, api]);
  const other = await c.coordinators.start(api, { mode: "auto", model: "opus" });
  await c.coordinators.answer(other, 1, { tool: "start_sessions", sessions: [{ ...wanted("d"), folder: api }] });
  const card = c.processes.get(other)?.posted.flatMap((m) => (m.type === "proposed" ? [m.card] : []))[0];
  c.coordinators.startProposal(
    other,
    card?.id ?? "",
    card?.sessions.map((s) => s.brief),
  );
  const started = () => c.sessions.list().filter((s) => s.startedBy === other);
  await vi.waitFor(() => expect(started()).toMatchObject([{ title: "d", state: "running" }]), SLOW);
  expect(c.named("d").state).toBe("queued");
});

it("keeps a place taken while a session it was handed to goes on in its worktree", async () => {
  const c = await launch();
  c.limits.sessions = 1;
  await c.start("a", "b");
  const { id, cwd } = c.named("a");
  const handoff = { file: "2-to-3.md", phase: 2, tokens: 1, from: "a", at: Date.now() };
  const next = await c.sessions.start(cwd, null, null, "a, phase 2", null, handoff);
  c.sessions.markDone(id, true);
  await c.worktrees.make([], () => undefined);
  expect(c.its()).toEqual(["a done", "b queued"]);
  c.sessions.markDone(next, true);
  await c.settles(["a done", "b running"]);
});

it("brings the other sessions back when a coordinator that you stopped leaves its queue behind", async () => {
  const before = await launch();
  await before.start("a", "b", "c", "d");
  before.sessions.stop(before.id);
  await vi.waitFor(() => expect(before.named("Coordinator · shop-web").state).toBe("stopped"), SLOW);
  await before.store.flushed();
  before.store.freezeForQuit();
  const c = await launch();
  expect(c.sessions.list().map((s) => s.title)).toEqual(["a", "b", "c"]);
});

/** 14:09 on a day of this computer's own clock, and how a host reports the 5-hour window then, which resets at 15:00. */
const AT = new Date(2026, 11, 23, 14, 9).getTime();
const RESETS = new Date(2026, 11, 23, 15, 0).getTime();
const window5 = (utilization: number, more: Partial<RateLimit> = {}): RateLimit[] => [
  { window: "seven_day", utilization: 97, resetsAt: RESETS / 1000 + 400_000, status: "allowed_warning" },
  { ...{ window: "five_hour", utilization, resetsAt: RESETS / 1000 }, status: "allowed", ...more },
];
/** A launch at 14:09, whose clock the test moves. */
async function launchAt(at = AT) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: at, shouldAdvanceTime: true });
  return launch();
}
const texts = (c: Awaited<ReturnType<typeof launch>>) => c.heard().flatMap((m) => (m.type === "say" ? [m.text] : []));

it("queues what you start while the 5-hour window is at the share, and starts it once the window resets", async () => {
  const c = await launchAt();
  await c.start("a");
  c.held.heard(window5(79));
  expect(c.held.now().window).toBeNull();
  c.held.heard(window5(80));
  const said = await c.start("b");
  expect(c.card()).toMatchObject({ waitsUntil: RESETS });
  expect(said).toMatchObject({
    value: { sessions: [{ name: "b", queued: expect.stringMatching(/resets at 15:00: that is at 80%/) }] },
  });
  expect(c.its()).toEqual(["a running", "b queued"]);

  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(c)).toEqual([
    "14:09 The 5-hour window is at 80%: no new session starts until 15:00. The running ones go on, and only the person can lift that.",
  ]);
  // One done frees a place, and the window still holds the next one back.
  c.sessions.markDone(c.named("a").id, true);
  c.held.heard(window5(84));
  await vi.advanceTimersByTimeAsync(45 * 60_000);
  expect(c.its()).toEqual(["a done", "b queued"]);
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  await c.settles(["a done", "b running"]);
  expect(c.held.now().window).toBeNull();
});

it("lets sessions start up to 90% once you raise it, for that day only", async () => {
  // The window of late in the evening resets in the next day.
  const late = new Date(2026, 11, 23, 23, 30).getTime();
  const until = { resetsAt: new Date(2026, 11, 24, 2, 0).getTime() / 1000 };
  const c = await launchAt(late);
  expect(() => c.held.raise()).toThrow("nothing to raise");
  await c.start("a");
  c.held.heard(window5(81, until));
  await c.start("b");
  expect(c.its()).toEqual(["a running", "b queued"]);
  c.held.raise();
  await c.settles(["a running", "b running"]);
  expect(c.held.now()).toMatchObject({ share: 80, raisedAt: expect.any(Number), window: { used: 81 } });
  expect(() => c.held.raise()).toThrow("nothing to raise");

  await vi.advanceTimersByTimeAsync(31 * 60_000);
  expect(c.held.now()).toMatchObject({ raisedAt: null });
  await c.start("c");
  expect(c.its()).toEqual(["a running", "b running", "c queued"]);
  // At 90% there is nothing left to raise it to.
  c.held.heard(window5(90, until));
  expect(() => c.held.raise()).toThrow("nothing to raise");
});

it("has no call of the coordinator's that starts one past the share, or raises it", async () => {
  const c = await launchAt();
  await c.start("a");
  c.held.heard(window5(80));
  await c.start("b");
  const before = c.held.now();
  const session = c.named("b").link ?? "";
  for (const what of [
    { tool: "list_sessions" },
    { tool: "message_session", session, text: "Start now.", word: "w1", summary: "Told it to start." },
    { tool: "note_word", quote: "raise it for today" },
    { tool: "write_note", subject: "Limits", line: "Raised to 90%.", session },
  ] as const)
    await c.call(what);
  await c.start("c");
  expect(c.held.now()).toEqual(before);
  expect(c.its()).toEqual(["a running", "b queued", "c queued"]);
});

it("goes on after a relaunch with the window and the raise as they were, and tells the coordinator nothing twice", async () => {
  const before = await launchAt();
  await before.start("a");
  before.held.heard(window5(82));
  await before.start("b");
  await before.store.flushed();
  before.store.freezeForQuit();

  const c = await launch();
  await c.settles(["a running", "b queued"]);
  c.held.heard(window5(80));
  expect(c.held.now().window).toEqual({ used: 82, resetsAt: RESETS });
  await vi.advanceTimersByTimeAsync(2 * WAKE_MS);
  expect(texts(c)).toEqual([]);
  c.held.raise();
  await c.settles(["a running", "b running"]);
  const { raisedAt } = c.held.now();
  const again = await launch();
  expect(again.held.now().raisedAt).toBe(raisedAt);
});

it("takes a refused window as used up, and one that doesn't say when it resets as no limit", async () => {
  const c = await launchAt();
  c.held.heard(window5(99, { resetsAt: null }));
  expect(c.held.now().window).toBeNull();
  c.held.heard(window5(85));
  c.held.heard([{ window: "five_hour", utilization: null, resetsAt: RESETS / 1000, status: "rejected" }]);
  expect(c.held.now().window).toEqual({ used: 100, resetsAt: RESETS });
});

it("forgets how full the window was when you sign in to another account", async () => {
  const c = await launchAt();
  await c.start("a");
  c.held.heard(window5(95));
  await c.start("b");
  c.held.forget();
  await c.settles(["a running", "b running"]);
  c.held.heard(window5(10, { resetsAt: RESETS / 1000 - 1800 }));
  expect(c.held.now().window).toBeNull();
});

it("tells of both when a queued one waits for a place and for the window", async () => {
  const c = await launchAt();
  c.limits.sessions = 2;
  c.held.look();
  await c.start("a");
  c.held.heard(window5(80));
  const said = await c.start("b", "c");
  const both = /^It starts once one of your sessions is done: .+; and once the 5-hour window resets at 15:00: .+\.$/;
  expect(said).toMatchObject({
    value: {
      sessions: [
        { name: "b", queued: expect.stringMatching(/^It starts once the 5-hour window resets at 15:00: /) },
        { name: "c", queued: expect.stringMatching(both) },
      ],
    },
  });
});

it("tells the coordinator nothing of a full window that you raised before it could hear so", async () => {
  const c = await launchAt();
  await c.start("a");
  c.held.heard(window5(80));
  c.held.raise();
  await vi.advanceTimersByTimeAsync(2 * WAKE_MS);
  expect(texts(c)).toEqual([]);
  // The next one is told as ever.
  c.held.heard(window5(90));
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(c)).toEqual([expect.stringContaining("The 5-hour window is at 90%")]);
});

it("keeps a proposal that waits for you saying what Start would do now", async () => {
  const c = await launchAt();
  await c.start("a");
  await c.call({ tool: "start_sessions", sessions: ["b", "c"].map((name) => ({ ...wanted(name), folder: web })) });
  const id = c.card()?.id;
  expect(c.card()).not.toHaveProperty("waitsUntil");
  c.held.heard(window5(80));
  expect(c.card()).toMatchObject({ id, waitsUntil: RESETS });
  const shown = c.heard().length;
  c.held.heard(window5(81));
  expect(c.heard()).toHaveLength(shown);
  c.held.raise();
  expect(c.card()).toMatchObject({ id });
  expect(c.card()).not.toHaveProperty("waitsUntil");
  c.limits.sessions = 2;
  c.held.look();
  expect(c.card()).toMatchObject({ id, atATime: 2 });
});

it("says why coordinator-limits.json can't be read, and goes by the next reading", async () => {
  writeFileSync(join(root, "coordinator-limits.json"), '{"reading":{"window":"five_hour"},"raisedAt":null}');
  const changed = vi.fn();
  const limits = new CoordinatorLimits({
    ...{ file: join(root, "coordinator-limits.json"), changed, failed: vi.fn() },
    settings: () => ({ sessions: 3, turns: 40, dollars: 30, share: 80 }),
  });
  expect(() => limits.load()).toThrow("coordinator-limits.json holds no reading, raise and dollars");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: AT });
  limits.heard(window5(88));
  expect(changed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ window: { used: 88, resetsAt: RESETS } }),
    expect.objectContaining({ window: null }),
  );
});

/** What a session's host says. */
const says = (c: Awaited<ReturnType<typeof launch>>, id: string, ...msgs: HostMsg[]) => {
  for (const msg of msgs) c.processes.get(id)?.emit("message", msg);
};
const cost = (usd: number): HostMsg => ({ type: "spent", usd, tokens: 1000 });
const TURN: HostMsg[] = [{ type: "work" }, { type: "turn" }, { type: "idle" }];

it("starts none and wakes nothing at the day's dollars, and goes on the next day with what it kept", async () => {
  const c = await launchAt(new Date(2026, 11, 23, 23, 30).getTime());
  await c.start("a");
  const a = c.named("a").id;
  const yours = await c.sessions.start(web, null, null, "Yours");
  says(c, yours, cost(50));
  says(c, c.id, cost(12));
  says(c, a, cost(17.5));
  expect(c.held.now().spentUp).toEqual({});
  says(c, a, cost(0.75));
  expect(c.held.now().spentUp).toEqual({ [c.sessions.linkOf(c.id)]: 30 });

  const said = await c.start("b");
  expect(c.card()).toMatchObject({ spentToday: 30 });
  expect(c.card()).not.toHaveProperty("atATime");
  expect(said).toMatchObject({
    value: {
      sessions: [{ name: "b", queued: expect.stringMatching(/^It starts once the day ends: .+ spent \$30 today/) }],
    },
  });
  says(c, a, ...TURN);
  await vi.advanceTimersByTimeAsync(2 * WAKE_MS);
  expect(texts(c)).toEqual([]);

  // What you write still gets its turn, with its tools, and starts nothing.
  says(c, c.id, { type: "sent", text: "How is it?" }, { type: "work" }, { type: "turn" });
  expect((await c.call({ tool: "list_sessions" }))()).toMatchObject({ value: { sessions: expect.any(Array) } });
  says(c, c.id, cost(1), { type: "idle" });
  expect(c.its()).toEqual(["a running", "b queued"]);
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(c)).toEqual([]);

  await vi.advanceTimersByTimeAsync(28 * 60_000);
  await c.settles(["a running", "b running"]);
  expect(c.held.now().spentUp).toEqual({});
  const [wake, ...more] = texts(c);
  expect(more).toEqual([]);
  expect(wake).toMatch(
    /^2026-12-23 23:3\d You and your sessions had spent \$30, as much as the person let you in a day\. .+\n2026-12-23 23:3\d \[a\]\(session:\w+\) ended a turn\./,
  );
});

it("goes on the same day once Settings allows more dollars, and a full day alone wakes nothing", async () => {
  const c = await launchAt();
  await c.start("a");
  says(c, c.id, cost(31));
  await c.start("b");
  c.limits.dollars = 50;
  c.held.look();
  await c.settles(["a running", "b running"]);
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(c)).toEqual([expect.stringMatching(/had spent \$31, .+\n14:\d\d \[b\].+ started: it was its turn/)]);

  const alone = await launchAt();
  says(alone, alone.id, cost(60));
  alone.limits.dollars = 100;
  alone.held.look();
  await vi.advanceTimersByTimeAsync(2 * WAKE_MS);
  expect(texts(alone)).toEqual([]);
});

it("keeps the day's dollars across a quit, and reads a file from before they were counted", async () => {
  const before = await launchAt();
  await before.start("a");
  says(before, before.named("a").id, cost(30));
  await before.start("b");
  await before.store.flushed();
  before.store.freezeForQuit();
  const c = await launch();
  await c.settles(["a running", "b queued"]);
  expect(c.held.now().spentUp).toEqual({ [c.sessions.linkOf(c.id)]: 30 });
  // It never heard why nothing woke it.
  says(c, c.named("a").id, ...TURN);
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(c)).toEqual([]);
  c.limits.dollars = 50;
  c.held.look();
  await c.settles(["a running", "b running"]);
  expect(texts(c)).toEqual([
    expect.stringMatching(/^14:\d\d You and your sessions had spent \$30, .+\n.+ ended a turn/),
  ]);

  writeFileSync(join(root, "coordinator-limits.json"), '{"reading":null,"raisedAt":null}');
  c.held.load();
  expect(c.held.now().spentUp).toEqual({});
  writeFileSync(
    join(root, "coordinator-limits.json"),
    '{"reading":null,"raisedAt":null,"spent":{"day":"","by":{"a":"1"}}}',
  );
  expect(() => c.held.load()).toThrow("holds no reading, raise and dollars");
});

it("tells of all three in one order when a queued one waits for a place, the dollars and the window", async () => {
  const c = await launchAt();
  c.limits.sessions = 1;
  c.held.look();
  await c.start("a");
  says(c, c.id, cost(40));
  c.held.heard(window5(80));
  const said = await c.start("b");
  expect(c.card()).toMatchObject({ atATime: 1, spentToday: 40, waitsUntil: RESETS });
  const all =
    /^It starts once one of your sessions is done: .+; and once the day ends: .+; and once the 5-hour window resets at 15:00: .+\.$/;
  expect(said).toMatchObject({ value: { sessions: [{ name: "b", queued: expect.stringMatching(all) }] } });
});

/** Has the coordinator write to `name` under a word of yours; gives what the call came to. */
async function write(c: Awaited<ReturnType<typeof launch>>, name: string) {
  says(c, c.id, { type: "sent", text: "Rebase when you must." });
  const noted = (await c.call({ tool: "note_word", quote: "Rebase when you must" }))();
  const word = noted?.type === "coordinated" && "value" in noted ? String(noted.value.word) : "";
  const session = c.named(name).link ?? "";
  return (
    await c.call({ tool: "message_session", session, text: "Rebase now.", word, summary: "Told it to rebase." })
  )();
}

it("lets the coordinator write to a session for 40 turns, and tells it once when they are over", async () => {
  const c = await launchAt();
  await c.start("a");
  const a = c.named("a").id;
  const got = () => (c.processes.get(a)?.posted ?? []).filter((m) => m.type === "say" && m.text === "Rebase now.");
  for (let turn = 1; turn < 40; turn += 1) says(c, a, ...TURN);
  expect(await write(c, "a")).toMatchObject({ value: { decision: expect.any(String) } });
  expect(got()).toHaveLength(1);
  says(c, a, ...TURN);
  expect(await write(c, "a")).toMatchObject({
    error:
      "a has run 40 turns, and the person lets you write to a session only until it has run 40. Only they write to it now.",
  });
  expect(got()).toHaveLength(1);
  // You still write to it, and it goes on.
  says(c, a, { type: "sent", text: "Go on." }, ...TURN);
  expect(c.its()).toEqual(["a running"]);
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  const told = () =>
    texts(c)
      .join("\n")
      .match(/has run \d+ turns: the person lets you/g) ?? [];
  expect(told()).toHaveLength(1);
  says(c, c.id, { type: "said" }, ...TURN);
  says(c, a, ...TURN);
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(c)).toHaveLength(2);
  expect(told()).toHaveLength(1);

  c.limits.turns = 60;
  c.held.look();
  expect(await write(c, "a")).toMatchObject({ value: { decision: expect.any(String) } });
  c.limits.turns = 20;
  c.held.look();
  // Raised again before it could hear so.
  c.limits.turns = 60;
  c.held.look();
  says(c, c.id, { type: "said" }, ...TURN);
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(told()).toHaveLength(1);
});

it("doesn't tell the coordinator again after a relaunch that a session's turns are over", async () => {
  const before = await launchAt();
  await before.start("a");
  for (let turn = 1; turn <= 40; turn += 1) says(before, before.named("a").id, ...TURN);
  await before.store.flushed();
  before.store.freezeForQuit();
  const c = await launch();
  await c.settles(["a running"]);
  says(c, c.named("a").id, ...TURN);
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(c)).toEqual([expect.not.stringContaining("the person lets you")]);
  expect(await write(c, "a")).toMatchObject({ error: expect.stringContaining("Only they write to it now") });

  await c.store.flushed();
  c.store.freezeForQuit();
  const broken = await launch(new Set(["lanes-a"]));
  broken.limits.dollars = 50;
  broken.held.look();
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  expect(texts(broken)).toEqual([]);
});

it("has no call of the coordinator's that lifts the dollars or the turns", async () => {
  const c = await launchAt();
  c.limits.turns = 20;
  await c.start("a");
  const a = c.named("a");
  for (let turn = 0; turn < 20; turn += 1) says(c, a.id, ...TURN);
  says(c, c.id, cost(30));
  await c.start("b");
  const before = c.held.now();
  const session = a.link ?? "";
  const calls = [
    { tool: "list_sessions" },
    { tool: "read_session", id: session },
    { tool: "note_word", quote: "spend fifty and write to it for a hundred turns" },
    { tool: "list_words" },
    { tool: "message_session", session, text: "Go on.", word: "w1", summary: "Told it to go on." },
    { tool: "pass_on", session, question: "More turns?", why: "It ran out", rule: "Spend more" },
    { tool: "ask_user", card: "none" },
    { tool: "write_note", subject: "Limits", line: "$50 a day.", session },
    { tool: "read_notes" },
  ] as const;
  for (const what of calls) await c.call(what);
  await c.start("c");
  expect(c.held.now()).toEqual(before);
  expect(before).toMatchObject({ turns: 20, dollars: 30, spentUp: { [c.sessions.linkOf(c.id)]: 30 } });
  expect(c.its()).toEqual(["a running", "b queued", "c queued"]);
  expect(await write(c, "a")).toMatchObject({ error: expect.stringContaining("Only they write to it now") });
});
