// What a coordinator is told when MoonVane opens again, and what it may do about a session that was cut off (decision
// 0089): real sessions, words, rules and files, with the process each session runs in faked.

import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { lastCalls } from "@moonvane/core/history";
import type { CoordinateCall, HostMsg, MainMsg, SaidBy } from "@moonvane/core/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { Notes } from "../../../src/main/coordinator/notes.js";
import { WAKE_MS, Wakes } from "../../../src/main/coordinator/wakes.js";
import { Words } from "../../../src/main/coordinator/words.js";
import { Worktrees } from "../../../src/main/coordinator/worktrees.js";
import { type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";

class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = new PassThrough();
  posted: MainMsg[] = [];
  say(...msgs: HostMsg[]): void {
    for (const msg of msgs) this.emit("message", msg);
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const GO_ON = "Go on after a restart";
const AGAIN = "Go on with what you were doing when MoonVane quit.";
/** The Claude Code session of each, by its title. */
const CLAUDE: Record<string, string> = {
  "#4211 Date filter": "11111111-1111-4111-8111-111111111111",
  "#4215 Report export": "22222222-2222-4222-8222-222222222222",
  "Fix build 1223.4": "33333333-3333-4333-8333-333333333333",
};

type Stored = Awaited<ReturnType<NonNullable<Parameters<typeof lastCalls>[1]>>>;
const entry = (type: "user" | "assistant", content: object[]) =>
  ({ type, uuid: "u", session_id: "s", message: { content }, parent_tool_use_id: null }) as unknown as Stored[number];
const ASKED = entry("user", [{ type: "text", text: "Add a PDF export." }]);
const EDITS = entry("assistant", [{ type: "tool_use", id: "t1", name: "Edit", input: {} }]);

const COORDINATOR = "44444444-4444-4444-8444-444444444444";

let root: string;
/** What Claude Code stored of each session. */
let stored: Record<string, Stored>;
const stores: WorkspaceStore[] = [];
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-launch-")));
  for (const name of ["shop-web", "shop-api"]) mkdirSync(join(root, name));
  stored = {};
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: new Date(2026, 11, 23, 17, 0) });
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(stores.splice(0).map((store) => store.flushed()));
  rmSync(root, { recursive: true, force: true });
});

/** MoonVane as one launch has it, wired as `main.ts` does, with what the last one kept in `root`. Not one process is ready yet. */
async function launch() {
  const processes = new Map<string, FakeProcess>();
  const failed = vi.fn();
  const words = new Words(join(root, "coordinators.json"), failed, () => undefined);
  words.load();
  const store = new WorkspaceStore({
    ...{ file: join(root, "open-sessions.json"), onChange: () => undefined, onError: () => "e1", onSaveError: failed },
  });
  stores.push(store);
  const sessions: Sessions = new Sessions(
    (_cwd, _start, id) => {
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
        coordinators.heard(id, msg);
        wakes.heard(id, msg);
      },
      exited: (id) => wakes.exited(id),
    },
    {
      ...{ isTeammates: () => false, mayRead: () => true, reviewContext: () => null },
      ...{ branchOf: () => null, branchNews: async () => null },
    },
  );
  const about = {
    ...{ sessions: () => sessions, cardWaits: () => false, conversation: async () => [], words, failed },
    nameOf: (id: string) => sessions.list().find((s) => s.id === id)?.title ?? "untitled",
    limits: () => ({ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null }),
  };
  const coordinators: Coordinators = new Coordinators({
    ...{ ...about, worktrees: new Worktrees(join(root, "worktrees")) },
    notes: new Notes(join(root, "notes"), () => undefined),
    catchUp: (id, room) => wakes.catchUp(id, room),
    tookBack: (id) => wakes.tookBack(id),
    leftQueue: (id, error) => wakes.leftQueue(id, error),
  });
  const wakes: Wakes = new Wakes({
    ...{ ...about, checked: async () => null, workLeft: async () => ({ commits: 0, files: 0 }) },
    lastCalls: (claude) => lastCalls(claude, async () => stored[claude] ?? []),
  });
  const { failures, quitAt } = await store.restore(sessions, { dir: null, baseDir: root });
  const opened = failures.then(() => wakes.opened(quitAt));

  const idOf = (title: string) => sessions.list().find((s) => s.title === title)?.id ?? "";
  const process = (title: string): FakeProcess => {
    const p = processes.get(idOf(title));
    if (!p) throw new Error(`No process for ${title}`);
    return p;
  };
  const ready = async (...titles: string[]) => {
    for (const title of titles) process(title).say({ type: "ready" });
    await vi.advanceTimersByTimeAsync(0);
  };
  const said = (title: string) =>
    process(title).posted.flatMap((m) =>
      m.type === "say" && m.by.label !== "brief" ? [{ text: m.text, by: m.by }] : [],
    );
  /** Every session is back, and what that has main do is done. */
  const back = async () => {
    await ready(...sessions.list().flatMap((s) => (s.state === "queued" ? [] : [s.title ?? ""])));
    await opened;
  };
  let asks = 0;
  /** Has the coordinator of `title` call a tool; resolves with what it gets back. */
  const call = async (title: string, what: CoordinateCall) => {
    asks += 1;
    const ask = asks;
    await coordinators.answer(idOf(title), ask, what);
    return process(title).posted.find((m) => m.type === "coordinated" && m.ask === ask);
  };
  /** Has a coordinator send a session on under `word`. */
  const sendOn = (title: string, to: string, word: string) =>
    call(title, {
      ...{ tool: "message_session", session: sessions.linkOf(idOf(to)), text: AGAIN, word },
      summary: `Told ${to} to go on with what it was doing when MoonVane quit.`,
    });
  /** Starts a coordinator in `repository`. */
  const coordinate = async (repository: string) => {
    const starting = coordinators.start(join(root, repository), { mode: null, model: null });
    await ready(`Coordinator · ${repository}`);
    return starting;
  };
  /** The coordinator `by` starts a session, and Claude Code has a conversation for it. */
  const start = async (by: string, title: string, folder = "shop-web") => {
    const starting = sessions.startFor(by, join(root, folder), title, `Do ${title}.`);
    await ready(title);
    await starting;
    process(title).say({ type: "work" }, { type: "turn" }, { type: "session", id: CLAUDE[title] ?? "" });
  };
  /** Its turn ends. */
  const ends = (title: string) => process(title).say({ type: "idle" });
  const quit = async () => {
    store.freezeForQuit();
    vi.clearAllTimers();
    await Promise.all(sessions.list().map((s) => sessions.stop(s.id)));
    await store.flushed();
  };
  /** It ends without a quit, so nothing is told and nothing written. */
  const crash = async () => {
    vi.clearAllTimers();
    await store.flushed();
  };
  return {
    ...{ sessions, coordinators, words, wakes, failed, process, idOf, ready, back, said, call, sendOn },
    ...{ coordinate, start, ends, quit, crash, opened },
  };
}

const WEB = "Coordinator · shop-web";
const EXPORT = "#4215 Report export";
const FILTER = "#4211 Date filter";
const BUILD = "Fix build 1223.4";

/** shop-web's coordinator, with #4215 and the build in a turn and #4211 between two, at 17:00. */
async function atWork() {
  const m = await launch();
  const by = await m.coordinate("shop-web");
  for (const title of [FILTER, EXPORT, BUILD]) await m.start(by, title);
  m.ends(FILTER);
  return { ...m, by };
}

/** The person quits at 17:40 and opens MoonVane at 08:05 the next day. */
async function overnight(m: { quit: () => Promise<void> }) {
  vi.setSystemTime(new Date(2026, 11, 23, 17, 40));
  await m.quit();
  vi.setSystemTime(new Date(2026, 11, 24, 8, 5));
  return launch();
}

/** The sessions a wake names. */
const named = (wake: { text: string } | undefined) =>
  [...(wake?.text ?? "").matchAll(/\[([^\]]*)\]\(session:/g)].map(([, name]) => name);

describe("the wake at a launch", () => {
  it("says when MoonVane was quit and for how long, and each session that was in a turn then", async () => {
    const before = await atWork();
    // It would have been told at 17:41.
    before.process(FILTER).say({ type: "report", done: "The filter works", left: "", learned: "" });
    const link = (title: string) => `[${title}](session:${before.sessions.linkOf(before.idOf(title))})`;
    const [report, build] = [link(EXPORT), link(BUILD)];
    stored = { [CLAUDE[EXPORT] ?? ""]: [ASKED, EDITS] };
    const after = await overnight(before);
    after.sessions.describe(after.idOf(EXPORT), "Add a PDF export");
    await after.back();
    const [wake, ...more] = after.said(WEB);
    expect(more).toEqual([]);
    expect(wake?.text.split("\n")).toEqual([
      "08:05 MoonVane opened. The person had quit it at 2026-12-23 17:40, so it was closed for 14 hours.",
      `08:05 ${report} was cut off in the middle of a turn when MoonVane closed, and has done nothing since. The last tool it called there is Edit. Its task: “Add a PDF export”.`,
      `08:05 ${build} was cut off in the middle of a turn when MoonVane closed, and has done nothing since.`,
    ]);
    const at = new Date(2026, 11, 24, 8, 5).getTime();
    expect(wake?.by).toEqual({
      ...{ who: "moonvane", label: "wake" },
      wake: { at, headline: "MoonVane opened", more: 0, sent: at, closedAt: new Date(2026, 11, 23, 17, 40).getTime() },
    });
    // MoonVane itself sends no session on.
    expect([after.said(EXPORT), after.said(BUILD)]).toEqual([[], []]);
  });

  it("says that a question or a proposal of the coordinator's own lost its card, unless it had its answer", async () => {
    const SERVER = "mcp__moonvane-coordinator__";
    const calls = (name: string, input: object) =>
      entry("assistant", [{ type: "tool_use", id: "t1", name: `${SERVER}${name}`, input }]);
    const question = calls("ask_user", {
      question: "Which gives way?",
      options: [{ label: "#4215 rebases" }, { label: "Leave both" }],
    });
    const lines = async (...last: Stored) => {
      stored = { [COORDINATOR]: [ASKED, ...last] };
      const m = await launch();
      await m.back();
      const text = m.said(WEB)[0]?.text;
      await m.crash();
      return text?.split("\n").slice(1) ?? null;
    };
    const first = await launch();
    const by = await first.coordinate("shop-web");
    first.process(WEB).say({ type: "session", id: COORDINATOR }, { type: "work" }, { type: "turn" });
    await first.crash();
    // It has no session yet, and is told all the same.
    expect(await lines(question)).toEqual([
      "17:00 Your question “Which gives way?” was open when MoonVane closed. The person hasn't answered it, and its card is gone. Its options: “#4215 rebases”, “Leave both”.",
    ]);
    const proposal = calls("start_sessions", {
      sessions: [
        { name: FILTER, branch: "lanes/4211" },
        { name: EXPORT, branch: "lanes/4215" },
      ],
    });
    expect(await lines(proposal)).toEqual([
      `17:00 Your proposal of “${FILTER}”, “${EXPORT}” was open when MoonVane closed. Nothing of it started, and its card is gone.`,
    ]);
    const answer = entry("user", [{ type: "tool_result", tool_use_id: "t1", content: "{}" }]);
    expect(await lines(question, answer)).toBeNull();
    // What Claude Code stores of a card that a quit closed.
    const stopped = entry("user", [{ type: "tool_result", tool_use_id: "t1", content: "Rejected", is_error: true }]);
    expect(await lines(question, stopped)).toHaveLength(1);
    expect(await lines(calls("list_sessions", {}))).toBeNull();

    const again = await launch();
    await again.back();
    // One of the same name on another branch isn't of this proposal.
    await again.start(again.idOf(WEB) || by, EXPORT, "lanes-4100");
    await again.start(again.idOf(WEB) || by, FILTER, "lanes-4211");
    for (const title of [EXPORT, FILTER]) again.ends(title);
    await again.crash();
    expect(await lines(proposal)).toEqual([
      `17:00 MoonVane closed as it started what you proposed. These started: “${FILTER}”. These didn't: “${EXPORT}”.`,
    ]);

    // You wrote to it before the others were back, so it had that with your message.
    stored = { [COORDINATOR]: [ASKED, question] };
    const last = await launch();
    await last.ready(WEB);
    last.process(WEB).say({ type: "work" }, { type: "turn" });
    await last.back();
    last.process(WEB).say({ type: "idle" });
    await vi.advanceTimersByTimeAsync(WAKE_MS);
    expect(last.said(WEB).filter((m) => m.text.includes("Your question"))).toEqual([]);
  });

  it("waits until the coordinator and its sessions are back, and then for no more", async () => {
    const after = await overnight(await atWork());
    await after.ready(FILTER, EXPORT, BUILD);
    await vi.advanceTimersByTimeAsync(WAKE_MS / 2);
    expect(after.said(WEB)).toEqual([]);
    await after.ready(WEB);
    await after.opened;
    expect(after.said(WEB)).toHaveLength(1);
  });

  it("names after a crash too each one Claude was in a turn in, and says that it isn't known when that was", async () => {
    const before = await atWork();
    await before.crash();
    const after = await launch();
    await after.back();
    const [wake] = after.said(WEB);
    expect(wake?.text).toMatch(/^17:00 MoonVane opened\. It had ended without a quit/);
    expect(named(wake)).toEqual([EXPORT, BUILD]);
    expect(wake?.by.wake).not.toHaveProperty("closedAt");
    // A quit after that still has them as cut off, though they did nothing meanwhile.
    const last = await overnight(after);
    await last.back();
    expect(named(last.said(WEB)[0])).toEqual([EXPORT, BUILD]);
  });

  it("names after a crash neither one that works again by then nor one that had stopped before", async () => {
    const before = await atWork();
    before.process(BUILD).say({ type: "failed", error: "Claude Code is gone", tries: 1, gone: true });
    await before.crash();
    const after = await launch();
    await after.ready(WEB, EXPORT);
    after.process(EXPORT).say({ type: "work" }, { type: "turn" });
    await after.ready(FILTER, BUILD);
    await after.opened;
    expect(named(after.said(WEB)[0])).toEqual([]);
  });

  it("still names them when you quit before every session was back from a crash", async () => {
    const before = await atWork();
    await before.crash();
    const after = await launch();
    await after.ready(WEB);
    after.opened.catch(() => undefined);
    const last = await overnight(after);
    await last.back();
    expect(named(last.said(WEB)[0])).toEqual([EXPORT, BUILD]);
  });

  it("says which couldn't start again and why, until you started it", async () => {
    const before = await atWork();
    const after = await overnight(before);
    await after.ready(WEB, BUILD);
    after.process(WEB).say({ type: "work" }, { type: "turn" });
    for (const title of [FILTER, EXPORT]) {
      after.process(title).stderr.write("no such folder");
      after.process(title).emit("exit", 1);
    }
    await after.opened;
    const starting = after.sessions.restart(after.idOf(FILTER));
    await after.ready(FILTER);
    await starting;
    after.process(WEB).say({ type: "idle" });
    const [wake] = after.said(WEB);
    expect(named(wake)).toEqual([EXPORT, BUILD, FILTER]);
    expect(wake?.text.match(/couldn't start again/g)).toHaveLength(1);
    expect(wake?.text).toMatch(/\[#4211 [^\n]* runs again: the person started it\.$/);
    expect(wake?.text).toContain(
      "couldn't start again: “no such folder”. Only the person can start it again. It was cut off in the middle of a turn when MoonVane closed.",
    );
  });

  it("has one that couldn't start again go on once you start it, as any you start again does", async () => {
    const after = await overnight(await atWork());
    await after.ready(WEB, FILTER, BUILD);
    after.process(EXPORT).emit("exit", 1);
    await after.opened;
    const starting = after.sessions.restart(after.idOf(EXPORT));
    await after.ready(EXPORT);
    await starting;
    await vi.waitFor(() => expect(after.said(EXPORT)).toHaveLength(1));
    const [note] = after.said(EXPORT);
    expect(note?.text).toMatch(/^You were stopped at 2026-12-23 17:40 and started again at 08:05\./);
    expect(note?.by).toMatchObject({ who: "moonvane", label: "restart", again: { cut: true } });
  });

  it("tells only the coordinator that you started one that was between two turns and couldn't start again", async () => {
    const after = await overnight(await atWork());
    await after.ready(WEB, EXPORT, BUILD);
    after.process(FILTER).emit("exit", 1);
    await after.opened;
    after.process(WEB).say({ type: "work" }, { type: "said" }, { type: "turn" }, { type: "idle" });
    const starting = after.sessions.restart(after.idOf(FILTER));
    await after.ready(FILTER);
    await starting;
    after.process(BUILD).say({ type: "sent", text: "Go on" });
    await vi.advanceTimersByTimeAsync(WAKE_MS);
    expect(after.said(WEB)[1]?.text).toMatch(/^08:05 \[#4211 [^\n]* runs again: the person started it\.\n/);
    expect(after.said(FILTER)).toEqual([]);
  });

  it("says of one that stopped again only that it did", async () => {
    const after = await overnight(await atWork());
    await after.ready(WEB);
    after.process(WEB).say({ type: "work" }, { type: "turn" });
    await after.ready(FILTER, EXPORT, BUILD);
    await after.opened;
    after.process(EXPORT).say({ type: "failed", error: "Claude Code is gone", tries: 1, gone: true });
    await vi.advanceTimersByTimeAsync(0);
    after.process(WEB).say({ type: "idle" });
    const [wake] = after.said(WEB);
    expect(wake?.text.match(/was cut off/g)).toHaveLength(1);
    expect(named(wake)).toEqual([BUILD, EXPORT]);
  });

  it("forgets the cut with the turn it was in, once you rewound the session", async () => {
    const after = await overnight(await atWork());
    await after.back();
    after.process(EXPORT).say({ type: "session", id: "44444444-4444-4444-8444-444444444444" });
    const last = await overnight(after);
    await last.back();
    expect(named(last.said(WEB)[0])).toEqual([BUILD]);
  });

  it("is told whole, however much happened before the coordinator could hear it", async () => {
    const after = await overnight(await atWork());
    await after.ready(WEB);
    after.process(WEB).say({ type: "work" }, { type: "turn" });
    await after.ready(FILTER, EXPORT, BUILD);
    await after.opened;
    for (let n = 0; n < 60; n += 1)
      after.process(FILTER).say({ type: "report", done: `Part ${n}`, left: "", learned: "" });
    after.process(WEB).say({ type: "idle" });
    const [wake] = after.said(WEB);
    expect(wake?.by.wake).toHaveProperty("closedAt");
    expect(named(wake)).toEqual(expect.arrayContaining([EXPORT, BUILD]));
  });

  it("names a session no more once Claude had another turn in it", async () => {
    const after = await overnight(await atWork());
    await after.back();
    after.process(EXPORT).say({ type: "work" }, { type: "turn" }, { type: "idle" });
    const last = await overnight(after);
    await last.back();
    expect(named(last.said(WEB)[0])).toEqual([BUILD]);
  });

  it("leaves out one you sent on yourself before the coordinator was free to hear of it", async () => {
    const after = await overnight(await atWork());
    await after.ready(WEB);
    after.process(WEB).say({ type: "work" }, { type: "turn" });
    await after.ready(FILTER, EXPORT, BUILD);
    await after.opened;
    after.process(EXPORT).say({ type: "work" }, { type: "turn" });
    after.process(WEB).say({ type: "idle" });
    expect(named(after.said(WEB)[0])).toEqual([BUILD]);
  });

  it("doesn't take a command of yours for a turn of Claude's, nor a session that had stopped for one", async () => {
    const before = await atWork();
    before.process(FILTER).say({ type: "turn" });
    before.process(EXPORT).say({ type: "failed", error: "Claude Code is gone", tries: 1, gone: true });
    const after = await overnight(before);
    await after.back();
    expect(named(after.said(WEB)[0])).toEqual([BUILD]);
  });

  it("goes to no coordinator whose work is done or that has none, and to nobody without one", async () => {
    const before = await atWork();
    await before.coordinate("shop-api");
    for (const title of [FILTER, EXPORT, BUILD]) before.sessions.markDone(before.idOf(title), true);
    const done = await overnight(before);
    await done.back();
    expect([done.said(WEB), done.said("Coordinator · shop-api")]).toEqual([[], []]);
    for (const title of [FILTER, EXPORT, BUILD]) done.sessions.markDone(done.idOf(title), false);
    done.process(EXPORT).say({ type: "work" }, { type: "turn" });
    await done.sessions.archive(done.idOf(WEB));
    const alone = await overnight(done);
    await alone.back();
    await vi.advanceTimersByTimeAsync(2 * WAKE_MS);
    expect([alone.said(FILTER), alone.said(EXPORT), alone.said("Coordinator · shop-api")]).toEqual([[], [], []]);
  });
});

describe("sending on what was cut off", () => {
  it("goes under the standing rule, is logged with it, and can be taken back", async () => {
    const before = await atWork();
    before.coordinators.addRule(before.by, join(root, "shop-web"), GO_ON);
    before.process(WEB).say({ type: "sent", text: "#4211 goes first if two collide." });
    const m = await overnight(before);
    await m.back();
    // The rule, your words and what they were for are there as they were.
    const listed = await m.call(WEB, { tool: "list_words" });
    const [{ id: rule = "" } = {}] = m.coordinators.rules(m.idOf(WEB)).standing;
    expect(listed).toMatchObject({ value: { standingRules: [{ word: rule, rule: GO_ON }] } });
    expect(await m.call(WEB, { tool: "note_word", quote: "#4211 goes first" })).toHaveProperty("value.word");

    const by: SaidBy = { who: "coordinator", label: "decided without you", word: GO_ON, rule: true };
    for (const title of [EXPORT, BUILD]) {
      expect(await m.sendOn(WEB, title, rule)).toHaveProperty("value.decision");
      expect(m.said(title)).toEqual([{ text: AGAIN, by }]);
    }
    const [decided = []] = Object.values(m.words.decided());
    expect(decided).toMatchObject([
      { word: GO_ON, rule: true, summary: expect.stringContaining("#4215") },
      { word: GO_ON, rule: true, summary: expect.stringContaining("1223.4") },
    ]);
    m.coordinators.takeBack(decided[0]?.id ?? "");
    expect(await m.sendOn(WEB, EXPORT, rule)).toHaveProperty("error");
  });

  it("is refused without a rule, with another repository's and with one you removed", async () => {
    const before = await atWork();
    before.coordinators.addRule(before.by, join(root, "shop-web"), GO_ON);
    const [{ id: removed = "" } = {}] = before.coordinators.rules(before.by).standing;
    before.coordinators.removeRule(before.by, join(root, "shop-web"), removed);
    const api = await before.coordinate("shop-api");
    before.coordinators.addRule(api, join(root, "shop-api"), GO_ON);
    const m = await overnight(before);
    await m.back();
    const [{ id: theirs = "" } = {}] = m.coordinators.rules(m.idOf("Coordinator · shop-api")).standing;
    expect(theirs).not.toBe("");
    for (const word of ["", GO_ON, removed, theirs]) expect(await m.sendOn(WEB, EXPORT, word)).toHaveProperty("error");
    // Nor does the other repository's coordinator reach the session with its own.
    expect(await m.sendOn("Coordinator · shop-api", EXPORT, theirs)).toHaveProperty("error");
    await vi.advanceTimersByTimeAsync(10 * WAKE_MS);
    expect([m.said(EXPORT), m.said(BUILD)]).toEqual([[], []]);
    expect(Object.values(m.words.decided()).flat()).toEqual([]);
  });

  it("goes under your reply to the coordinator, as under any word", async () => {
    const m = await overnight(await atWork());
    await m.back();
    m.process(WEB).say({ type: "sent", text: "Yes, send them both on." });
    const noted = await m.call(WEB, { tool: "note_word", quote: "send them both on" });
    const word = noted?.type === "coordinated" && "value" in noted ? String(noted.value.word) : "";
    expect(await m.sendOn(WEB, EXPORT, word)).toHaveProperty("value.decision");
  });
});
