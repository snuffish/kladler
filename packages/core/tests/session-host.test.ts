import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trustFingerprint } from "../src/folder-settings.js";
import type { HostPort } from "../src/pool.js";
import type { HostMsg } from "../src/protocol.js";
import { SESSION_CAPS } from "../src/session/caps.js";
import { MOONVANE_AUTO_ALLOWED_TOOLS } from "../src/session/hub.js";
import { runSession } from "../src/session/session-host.js";
import { SURFACE_SERVER_NAME } from "../src/surfaces/feature.js";

const dirs: string[] = [];
const claudeBefore = process.env.MOONVANE_CLAUDE;

afterEach(() => {
  if (claudeBefore === undefined) delete process.env.MOONVANE_CLAUDE;
  else process.env.MOONVANE_CLAUDE = claudeBefore;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a folder's surface kit", () => {
  const WITH_MACRO = 'surface "m" wait=false { stat value=1 }';
  /** Claude Code asking MoonVane's own MCP server to open a surface. */
  const opens = (dsl: string) => ({
    type: "control_request",
    request_id: "open-1",
    request: {
      subtype: "mcp_message",
      server_name: SURFACE_SERVER_NAME,
      message: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "surface_open", arguments: { dsl } },
      },
    },
  });

  /** Runs a session in a folder with a kit; `heard` is what Claude Code was sent at its start. */
  function sessionWithKit(trusted: boolean, dsl = WITH_MACRO, argv: string[] = []) {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    const project = join(dir, "project");
    mkdirSync(join(project, ".moonvane/surfaces"), { recursive: true });
    writeFileSync(join(project, ".moonvane/surfaces/gate.kdl"), 'surface "gate" title="Release gate" { text "Hi" }');
    writeFileSync(
      join(project, ".moonvane/surfaces/macros.kdl"),
      'define "stat" params=["value"] { text $param.value }',
    );
    writeFileSync(join(project, ".moonvane/surfaces/broken.kdl"), "nonsense");
    const cli = join(dir, "listening-claude.mjs");
    writeFileSync(
      cli,
      `import { appendFileSync } from "node:fs";
appendFileSync("heard", process.argv.join(" "));
process.stdin.on("data", (d) => appendFileSync("heard", d));
process.stdin.once("data", () => console.log(${JSON.stringify(JSON.stringify(opens(dsl)))}));\n`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    const posted: unknown[] = [];
    const stopped = new AbortController();
    const done = runSession({
      argv,
      cwd: project,
      pageOrigin: "app://kladler",
      liveKey: "",
      token: "test-token",
      host: { postMessage: (msg) => posted.push(msg), on: () => undefined },
      ...(trusted ? { trustedEnv: JSON.stringify({ [project]: trustFingerprint(project) }) } : {}),
      stdout: () => undefined,
      stderr: () => undefined,
      installProcessHandlers: false,
      signal: stopped.signal,
      onExit: () => undefined,
    });
    const heard = () => (existsSync(join(project, "heard")) ? readFileSync(join(project, "heard"), "utf8") : "");
    const stop = async () => {
      stopped.abort();
      await done;
    };
    return { posted, heard, stop };
  }

  it("goes into the prompt of a session in a folder the user trusts", async () => {
    const { heard, stop } = sessionWithKit(true);
    await vi.waitFor(() => expect(heard()).toContain("surfaces/gate.kdl"), { timeout: 10_000 });
    expect(heard()).not.toContain("surfaces/broken.kdl");
    await vi.waitFor(() => expect(heard()).toContain('Surface \\"m\\" opened'), { timeout: 10_000 });
    await stop();
  }, 20_000);

  it("opens a drawing with code only in a session started with them on", async () => {
    const dsl = 'surface "m" wait=false { sandbox "<p>Hi</p>" label="Hi" }';
    const off = sessionWithKit(true, dsl);
    await vi.waitFor(() => expect(off.heard()).toContain("[sandbox-off]"), { timeout: 10_000 });
    await off.stop();
    const on = sessionWithKit(true, dsl, ["--code-drawings"]);
    await vi.waitFor(() => expect(on.heard()).toContain('Surface \\"m\\" opened'), { timeout: 10_000 });
    await on.stop();
  }, 20_000);

  it("asks for trust first in a folder that has nothing else to trust", async () => {
    const { posted, heard, stop } = sessionWithKit(false);
    await vi.waitFor(() => expect(JSON.stringify(posted)).toContain('"files":[".moonvane/surfaces"]'));
    expect(heard()).toBe("");
    await stop();
  }, 20_000);
});

describe("a session host's stop", () => {
  it("ends at once while Claude Code is still starting, without waiting on an interrupt it never answers", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    const project = join(dir, "project");
    mkdirSync(project);
    // A Claude Code CLI that starts, as one with no network does, and never answers: no account, no interrupt.
    const cli = join(dir, "silent-claude.mjs");
    writeFileSync(
      cli,
      `import { writeFileSync } from "node:fs";\nwriteFileSync("started", "");\nprocess.stdin.resume();\n`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    const host: HostPort = { postMessage: () => undefined, on: () => undefined };
    let stop = (_reason: string): void => {
      throw new Error("The session never offered its stop");
    };
    const exited: number[] = [];
    const done = runSession({
      argv: [],
      cwd: project,
      pageOrigin: "app://kladler",
      liveKey: "",
      token: "test-token",
      host,
      stdout: () => undefined,
      stderr: () => undefined,
      installProcessHandlers: false,
      onStopReady: (fn) => {
        stop = fn;
      },
      onExit: (code) => exited.push(code),
    });
    await vi.waitFor(() => expect(existsSync(join(project, "started"))).toBe(true), { timeout: 10_000 });

    stop("stopped");
    await vi.waitFor(() => expect(exited).toEqual([0]), { timeout: 1_000 });
    await done;
  }, 20_000);

  it("doesn't hand what waits for the turn's end to the Claude Code it is closing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    const project = join(dir, "project");
    mkdirSync(project);
    // It ends the turn it is told to interrupt, as Claude Code does, before it answers that.
    const cli = join(dir, "working-claude.mjs");
    writeFileSync(
      cli,
      `import { createInterface } from "node:readline";
const say = (m) => console.log(JSON.stringify(m));
const session_id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type !== "control_request") return;
  if (m.request.subtype === "interrupt") {
    const spent = { duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: {}, modelUsage: {} };
    say({ type: "result", subtype: "error_during_execution", is_error: true, errors: [], permission_denials: [], uuid: "r", session_id, ...spent });
  }
  const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
  const answer = () => say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  setTimeout(answer, m.request.subtype === "interrupt" ? 200 : 0);
});
`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    const posted: HostMsg[] = [];
    let fromMain: (e: { data: unknown }) => void = () => undefined;
    const stopped = new AbortController();
    const done = runSession({
      argv: [],
      cwd: project,
      pageOrigin: "app://kladler",
      liveKey: "",
      token: "test-token",
      host: { postMessage: (msg) => void posted.push(msg), on: (_event, fn) => void (fromMain = fn) },
      stdout: () => undefined,
      stderr: () => undefined,
      installProcessHandlers: false,
      signal: stopped.signal,
      onExit: () => undefined,
    });
    await vi.waitFor(() => expect(posted).toContainEqual({ type: "ready" }), { timeout: 10_000 });
    const by = { who: "moonvane", label: "taken back", takenBack: 1 };
    for (const id of ["a", "b"]) fromMain({ data: { type: "say", text: `Message ${id}`, by, id } });
    await vi.waitFor(() => expect(posted).toContainEqual({ type: "said", id: "a" }), { timeout: 10_000 });
    stopped.abort();
    await done;
    expect(posted.filter((m) => m.type === "idle").length).toBeGreaterThan(0);
    expect(posted.filter((m) => m.type === "said")).toEqual([{ type: "said", id: "a" }]);
  }, 20_000);
});

/**
 * A Claude Code CLI that does what the message says: "auto" or "manual" is a compact of that kind and "compacted" its
 * end, each through the session's hooks, and "phase_done", "work_done", "report {…}" or "read_notes {…}" calls that tool. "run …" is that command, before it runs. What it was told back lands in
 * the file `told`, a line each, and then the turn ends. Each user message lands in the file `got`.
 */
const OBEDIENT_CLI = `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const say = (m) => console.log(JSON.stringify(m));
const id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21";
let hooks = {};
const done = () => say({ type: "result", subtype: "success", result: "", session_id: id, total_cost_usd: 0, duration_ms: 1, usage: {}, modelUsage: {} });
const ask = (request) => say({ type: "control_request", request_id: "ask", request });
const hook = (name, input) =>
  ask({ subtype: "hook_callback", callback_id: hooks[name][0].hookCallbackIds[0], input: { hook_event_name: name, session_id: id, transcript_path: "", cwd: "", ...input } });
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_response") {
    appendFileSync("told", JSON.stringify(m.response.response) + "\\n");
    done();
  } else if (m.type === "control_request") {
    if (m.request.subtype === "initialize") hooks = m.request.hooks;
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user") {
    say({ type: "system", subtype: "init", apiKeySource: "none", session_id: id, model: "opus" });
    const text = m.message.content;
    appendFileSync("got", JSON.stringify(text) + "\\n");
    if (m.shouldQuery === false) return;
    const [, name, input] = /^(phase_done|work_done|report|read_notes) ?(.*)$/.exec(text) ?? [];
    if (name) ask({ subtype: "mcp_message", server_name: "kladler-phase", message: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: JSON.parse(input || "{}") } } });
    else if (text.startsWith("run ") && !hooks.PreToolUse) appendFileSync("told", '"as its mode says"\\n'), done();
    else if (text.startsWith("run ")) hook("PreToolUse", { tool_name: "Bash", tool_input: { command: text.slice(4) }, tool_use_id: "t1" });
    else if (text === "compacted" || text === "compacted-manual") hook("PostCompact", { trigger: text === "compacted" ? "auto" : "manual", compact_summary: "" });
    else hook("PreCompact", { trigger: text, custom_instructions: null });
  }
});
`;

/** A session on `cli` (null: there is no such program), with main's end of its port and one tab. */
function sessionOn(
  cli: string | null,
  files: Record<string, string> = {},
  argv: string[] = [],
  onPost?: (msg: HostMsg, reply: (data: object) => void) => void,
) {
  const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
  dirs.push(dir);
  const project = join(dir, "project");
  mkdirSync(join(project, ".claude"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(project, name), text);
  process.env.MOONVANE_CLAUDE = join(dir, "claude.mjs");
  if (cli !== null) writeFileSync(process.env.MOONVANE_CLAUDE, cli);
  const main = new EventEmitter();
  const tab = new EventEmitter();
  const posted: HostMsg[] = [];
  const shown: string[] = [];
  const stopped = new AbortController();
  const fromMain = (data: object) => main.emit("message", { data });
  const done = runSession({
    argv,
    cwd: project,
    pageOrigin: "app://kladler",
    liveKey: "",
    token: "test-token",
    host: {
      postMessage: (msg) => {
        posted.push(msg);
        onPost?.(msg, fromMain);
      },
      on: (e, fn) => main.on(e, fn),
    },
    stdout: () => undefined,
    stderr: () => undefined,
    installProcessHandlers: false,
    signal: stopped.signal,
    onExit: () => undefined,
  });
  main.emit("message", {
    data: { type: "tab" },
    ports: [
      {
        postMessage: (text: string) => shown.push(text),
        on: (e: string, fn: (...a: never[]) => void) => tab.on(e, fn as never),
        start: () => undefined,
      },
    ],
  });
  const idle = () => posted.filter((m) => m.type === "idle").length;
  const compactCards = () => posted.flatMap((m) => (m.type === "card" && m.card.kind === "compact" ? [m.card.id] : []));
  return {
    project,
    posted,
    shown,
    fromMain,
    fromTab: (text: string) => tab.emit("message", { data: text }),
    /** Has Claude Code do `what`, and gives what it was told back. */
    turn: async (what: string): Promise<unknown> => {
      const next = idle() + 1;
      tab.emit("message", { data: JSON.stringify({ type: "send", text: what }) });
      await vi.waitFor(() => expect(idle()).toBe(next), { timeout: 10_000 });
      return JSON.parse(readFileSync(join(project, "told"), "utf8").trim().split("\n").at(-1) ?? "");
    },
    compactCards,
    /** The "Hand off or compact?" cards still open. */
    openCompactCards: () => compactCards().filter((id) => !posted.some((m) => m.type === "card-closed" && m.id === id)),
    stop: async () => {
      stopped.abort();
      await done;
    },
  };
}

describe("a plan session's automatic compact", () => {
  it("pauses Claude in PreCompact until the user picks Compact & continue or Write handoff (PL12)", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromMain({ type: "plan" });
    let settled = false;
    const first = s.turn("auto").then((res) => {
      settled = true;
      return res;
    });
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 80));
    expect(settled).toBe(false);

    // Compact & continue: lets Claude Code compact right now and continue.
    const firstCard = s.openCompactCards()[0];
    s.fromMain({ type: "answer", id: firstCard, answer: { compact: true } });
    expect(await first).toEqual({});
    expect(s.openCompactCards()).toEqual([]);
    expect(s.posted).toContainEqual({
      type: "card-closed",
      id: firstCard,
      outcome: { answer: { compact: true } },
    });

    // A later automatic compact pauses again; Write handoff blocks the compact and stops the turn cleanly.
    const second = s.turn("auto");
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    const secondCard = s.openCompactCards()[0];
    s.fromMain({ type: "answer", id: secondCard, answer: { compact: false } });
    expect(await second).toEqual(
      expect.objectContaining({
        decision: "block",
        continue: false,
      }),
    );
    expect(s.posted).toContainEqual({
      type: "card-closed",
      id: secondCard,
      outcome: { answer: { compact: false } },
    });
    await s.stop();
  }, 20_000);

  it("closes its card as cancelled when the session stops while paused in PreCompact", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromMain({ type: "plan" });
    s.fromTab(JSON.stringify({ type: "send", text: "auto" }));
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    const cardId = s.openCompactCards()[0];
    await s.stop();
    expect(s.openCompactCards()).toEqual([]);
    const closed = s.posted.find((m) => m.type === "card-closed" && m.id === cardId);
    expect(closed).toBeDefined();
    expect(closed?.type === "card-closed" && "cancelled" in closed.outcome).toBe(true);
  }, 20_000);

  it("blocks compacting instead of compacting when the turn is interrupted while paused in PreCompact", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromMain({ type: "plan" });
    const turn = s.turn("auto");
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    const cardId = s.openCompactCards()[0];
    s.fromTab(JSON.stringify({ type: "interrupt" }));
    expect(await turn).toEqual(
      expect.objectContaining({
        decision: "block",
        continue: false,
      }),
    );
    const closed = s.posted.find((m) => m.type === "card-closed" && m.id === cardId);
    expect(closed?.type === "card-closed" && "cancelled" in closed.outcome).toBe(true);
    await s.stop();
  }, 20_000);

  it("is never held when the user asked for it, nor in a session that runs no plan", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(await s.turn("auto")).toEqual({});
    s.fromMain({ type: "plan" });
    expect(await s.turn("manual")).toEqual({});
    expect(s.compactCards()).toEqual([]);
    // Manual compact did not disable pausing on a later automatic compact.
    const auto = s.turn("auto");
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    s.fromMain({ type: "answer", id: s.openCompactCards()[0], answer: { compact: true } });
    expect(await auto).toEqual({});
    await s.stop();
  }, 20_000);
});

describe("Claude's phase_done tool", () => {
  it("tells main the phase is finished", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn("phase_done"))).toContain("Phase completion noted by MoonVane.");
    expect(s.posted).toContainEqual({ type: "phase-done" });
    await s.stop();
  }, 20_000);

  it("refuses phase_done in a plan session when main reports open checkboxes, and accepts once ticked", async () => {
    let calls = 0;
    const s = sessionOn(OBEDIENT_CLI, {}, [], (msg, reply) => {
      if (msg.type !== "phase-done" || !("ask" in msg) || typeof msg.ask !== "number") return;
      calls += 1;
      if (calls === 1) {
        reply({
          type: "phase-done-reply",
          ask: msg.ask,
          ok: false,
          phase: 2,
          name: "Checkout screens",
          file: "docs/plan.md",
          open: ["Cart", "Pay"],
        });
      } else {
        reply({ type: "phase-done-reply", ask: msg.ask, ok: true });
      }
    });
    s.fromMain({ type: "plan" });

    const refused = JSON.stringify(await s.turn("phase_done"));
    expect(refused).toContain('"isError":true');
    expect(refused).toContain("Phase 2 (Checkout screens)");
    expect(refused).toContain("- Cart");
    expect(refused).toContain("- Pay");
    expect(refused).toContain("docs/plan.md");

    const accepted = JSON.stringify(await s.turn("phase_done"));
    expect(accepted).not.toContain('"isError":true');
    expect(accepted).toContain("Phase completion noted by MoonVane.");
    await s.stop();
  }, 20_000);
});

describe("Claude's work_done tool", () => {
  it("tells main the session's work is finished, before the turn ends", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn("work_done"))).toContain("Noted by MoonVane.");
    const told = s.posted.map((m) => m.type);
    expect(told.indexOf("work-done")).toBeGreaterThan(-1);
    expect(told.indexOf("work-done")).toBeLessThan(told.lastIndexOf("idle"));
    await s.stop();
  }, 20_000);
});

describe("Claude's report tool", () => {
  const report = { done: "The export and its tests", left: "Nothing", learned: "The library is pinned" };
  const reports = (s: ReturnType<typeof sessionOn>) => s.posted.filter((m) => m.type === "report");

  it("tells main what a session a coordinator started reports, and refuses one that says nothing was done", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator"]);
    const refused = JSON.stringify(await s.turn(`report ${JSON.stringify({ ...report, done: " " })}`));
    expect(refused).toContain('"isError":true');
    expect(refused).toContain("say in `done` what you did");
    expect(reports(s)).toEqual([]);
    expect(JSON.stringify(await s.turn(`report ${JSON.stringify(report)}`))).not.toContain("isError");
    expect(reports(s)).toEqual([{ type: "report", ...report }]);
    // It marks nothing.
    expect(s.posted).not.toContainEqual({ type: "work-done" });
    await s.stop();
  }, 20_000);

  it("isn't there in any other session", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn(`report ${JSON.stringify(report)}`))).toContain("report not found");
    expect(reports(s)).toEqual([]);
    await s.stop();
  }, 20_000);
});

describe("a push", () => {
  const cards = (s: ReturnType<typeof sessionOn>) => s.posted.flatMap((m) => (m.type === "card" ? [m.card] : []));

  it("waits for you on a card in a session a coordinator started, in Auto too, and each time anew", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator", "--permission-mode", "auto"]);
    for (const [i, decision] of (["allow", "deny"] as const).entries()) {
      const told = s.turn("run git push");
      await vi.waitFor(() => expect(cards(s)).toHaveLength(i + 1), { timeout: 10_000 });
      expect(cards(s)[i]).toMatchObject({ kind: "approval", tool: "Bash", detail: "git push", rule: null });
      s.fromMain({ type: "answer", id: cards(s)[i]?.id, answer: { decision } });
      expect(await told).toMatchObject({ hookSpecificOutput: { permissionDecision: i === 0 ? "ask" : "deny" } });
    }
    expect(await s.turn("run git status")).toEqual({});
    expect(cards(s)).toHaveLength(2);
    await s.stop();
  }, 20_000);

  it("goes as its mode says in any other session", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--permission-mode", "auto"]);
    expect(await s.turn("run git push")).toBe("as its mode says");
    expect(cards(s)).toEqual([]);
    await s.stop();
  }, 20_000);
});

describe("the coordinator's notes", () => {
  it("are main's to give, to a session a coordinator started, and need no card", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator"]);
    const asks = () => s.posted.filter((m) => m.type === "coordinate");
    const read = s.turn('read_notes {"subject":"Reports"}');
    await vi.waitFor(() => expect(asks()).toHaveLength(1), { timeout: 10_000 });
    expect(asks()).toEqual([{ type: "coordinate", ask: 1, call: { tool: "read_notes", subject: "Reports" } }]);
    s.fromMain({ type: "coordinated", ask: 1, value: { subject: "Reports", notes: [] } });
    expect(JSON.stringify(await read)).toContain("Reports");
    expect(MOONVANE_AUTO_ALLOWED_TOOLS.has("mcp__kladler-phase__read_notes")).toBe(true);
    expect(JSON.stringify(await s.turn('write_note {"subject":"a"}'))).not.toContain("coordinated");
    expect(asks()).toHaveLength(1);
    await s.stop();
  }, 20_000);

  it("can't be read in any other session", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn("read_notes"))).toContain("read_notes not found");
    expect(s.posted.filter((m) => m.type === "coordinate")).toEqual([]);
    await s.stop();
  }, 20_000);

  it("reach Claude before the brief", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator"]);
    const by = { who: "moonvane", label: "notes" };
    s.fromMain({ type: "context", id: "notes", text: "- Reports: 1 line", by });
    s.fromMain({ type: "say", text: "Fix it.", by: { who: "coordinator", label: "brief" } });
    const got = join(s.project, "got");
    await vi.waitFor(() => expect(readFileSync(got, "utf8").trim().split("\n")).toHaveLength(2), { timeout: 10_000 });
    const [first, second] = readFileSync(got, "utf8").trim().split("\n");
    expect(first).toContain("- Reports: 1 line");
    expect(second).toContain("Fix it.");
    await s.stop();
  }, 20_000);
});

describe("trusting a folder", () => {
  /** Answers the folder's trust card, and gives what main then heard of it. */
  async function answered(answer: object) {
    const s = sessionOn(OBEDIENT_CLI, { ".claude/settings.json": "{}" });
    const card = await vi.waitFor(() => {
      const asked = s.posted.find((m) => m.type === "card" && m.card.kind === "trust");
      if (asked?.type !== "card") throw new Error("No trust card yet");
      return asked.card;
    });
    s.fromMain({ type: "answer", id: card.id, answer });
    await vi.waitFor(() => expect(s.posted).toContainEqual(expect.objectContaining({ type: "card-closed" })));
    const told = s.posted.filter((m) => m.type === "trust");
    const fingerprint = trustFingerprint(s.project);
    await s.stop();
    return { told, cwd: s.project, fingerprint };
  }

  it("tells main when trusted, marking whether the user asked to remember it", async () => {
    const first = await answered({ trusted: true, remember: true });
    expect(first.told).toEqual([{ type: "trust", cwd: first.cwd, fingerprint: first.fingerprint, remember: true }]);
    const second = await answered({ trusted: true });
    expect(second.told).toEqual([{ type: "trust", cwd: second.cwd, fingerprint: second.fingerprint, remember: false }]);
    expect((await answered({ trusted: false, remember: true })).told).toEqual([]);
  }, 20_000);
});

describe("a session whose Claude Code can't start", () => {
  it("says why in the chat, marks its sign-in failed and stops, rather than wait for an answer", async () => {
    const s = sessionOn(null);
    const heard = () => s.shown.map((m) => JSON.parse(m) as object);
    await vi.waitFor(() => expect(heard()).toContainEqual({ type: "stopped", resumable: false }), { timeout: 10_000 });
    expect(heard()).toContainEqual(expect.objectContaining({ type: "auth", auth: "failed" }));
    expect(s.shown.join("\n")).toContain("Claude Code could not sign in: Claude Code process exited with code 1.");
    await s.stop();
  }, 20_000);
});

describe("what a tab sends that the session can't read", () => {
  it("is refused when it is too long, and dropped when it isn't JSON, and the session goes on", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromTab("x".repeat(SESSION_CAPS.tabMessage + 1));
    expect(s.shown.at(-1)).toContain(`A message over ${SESSION_CAPS.tabMessage} characters was refused.`);
    const said = s.shown.length;
    s.fromTab("{not json");
    expect(s.shown).toHaveLength(said);
    expect(await s.turn("manual")).toEqual({});
    await s.stop();
  }, 20_000);
});
