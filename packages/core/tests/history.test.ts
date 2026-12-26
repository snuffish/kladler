import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKSessionInfo, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, vi } from "vitest";
import {
  findInTranscript,
  folderHistory,
  historyMessages,
  historyPreview,
  historySession,
  lastCalls,
  lastModel,
  listHistory,
  recentFolders,
  rewindPoint,
  searchHistory,
  sessionTitle,
  toUIMessages,
} from "../src/history.js";
import { NOTES_LEAD, STEERED_FLAG, TURN_FLAG, type TurnInfo } from "../src/protocol.js";
import { attributed, keepSaid } from "../src/said.js";
import { SURFACE_SERVER_NAME } from "../src/surfaces/feature.js";

const tempDir = () => mkdtempSync(join(tmpdir(), "core-history-"));

const ID = "11111111-2222-3333-4444-555555555555";
const ID2 = "66666666-7777-8888-9999-aaaaaaaaaaaa";

const msg = (type: "user" | "assistant", uuid: string, content: unknown, parent: string | null = null) =>
  ({ type, uuid, session_id: ID, message: { content }, parent_tool_use_id: parent }) as SessionMessage;

describe("history.ts", () => {
  it("toUIMessages keeps the conversation and drops harness wrappers and subagent turns", () => {
    const out = toUIMessages([
      msg("user", "u0", "<command-name>/clear</command-name>"),
      msg("user", "u1", [
        { type: "text", text: "Fix the build" },
        { type: "image", source: {} },
      ]),
      msg("assistant", "a1", [
        { type: "thinking", thinking: "look first" },
        { type: "tool_use", id: "t1", name: "Bash", input: { command: "npm run build" } },
      ]),
      msg("assistant", "s1", [{ type: "text", text: "subagent chatter" }], "t1"),
      msg("user", "r1", [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "ok" }] }]),
      msg("assistant", "a2", [{ type: "text", text: "Fixed." }]),
    ]);
    expect(out.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(out[0]!.parts).toEqual([
      { type: "text", content: "Fix the build" },
      { type: "text", content: "[image]" },
    ]);
    // The tool result and the following text stay on the same assistant message.
    expect(out[1]!.parts.map((p) => p.type)).toEqual(["thinking", "tool-call", "tool-result", "text"]);
    expect(JSON.stringify(out)).not.toContain("subagent chatter");
  });

  describe("a stored turn's times", () => {
    const at = (time: string, m: SessionMessage) => ({ ...m, timestamp: `2026-12-21T${time}.000Z` }) as SessionMessage;
    const ms = (time: string) => Date.parse(`2026-12-21T${time}.000Z`);
    const text = (t: string) => [{ type: "text", text: t }];
    const turnOf = (msgs: SessionMessage[]) => toUIMessages(msgs).find((m) => m.role === "user")?.metadata?.[TURN_FLAG];
    const asked = at("10:00:00", msg("user", "u1", "Fix it"));

    it("come from its entries, up to the user's next message", () => {
      const out = toUIMessages([
        asked,
        at("10:01:00", msg("assistant", "a1", text("Looking"))),
        at("10:04:00", msg("assistant", "a2", text("Fixed"))),
        at("11:00:00", msg("user", "u2", "Thanks")),
      ]);
      expect(out.filter((m) => m.role === "user").map((m) => m.metadata?.[TURN_FLAG])).toEqual([
        { startedAt: ms("10:00:00"), endedAt: ms("10:04:00"), end: "done", stored: true },
        undefined,
      ]);
    });

    it("say it was stopped, and leave Claude Code's own line about it out of the chat", () => {
      const msgs = [
        asked,
        at("10:01:00", msg("assistant", "a1", text("Looking"))),
        at("10:02:00", msg("user", "x", text("[Request interrupted by user for tool use]"))),
      ];
      expect(turnOf(msgs)).toEqual({
        startedAt: ms("10:00:00"),
        endedAt: ms("10:02:00"),
        end: "stopped",
        stored: true,
      });
      expect(JSON.stringify(toUIMessages(msgs))).not.toContain("interrupted");
    });

    it.each(["API Error: 529 overloaded_error", "You've hit your limit · resets 3pm"])(
      "say it broke when the last entry is Claude Code's own: %s",
      (line) => {
        const broke = at("10:03:00", msg("assistant", "a1", text(line)));
        (broke.message as { model?: string }).model = "<synthetic>";
        expect(turnOf([asked, broke])).toMatchObject({ endedAt: ms("10:03:00"), end: "error", error: line });
      },
    );

    it("name no error when it was a refused token, which is the session's", () => {
      const refused = at("10:03:00", msg("assistant", "a1", text("Not logged in · Please run /login")));
      (refused.message as { model?: string }).model = "<synthetic>";
      expect(turnOf([asked, refused])).toMatchObject({ endedAt: ms("10:03:00"), end: "error" });
      expect(turnOf([asked, refused])).not.toHaveProperty("error");
    });

    it("say what broke it before Claude Code went on by itself, where it happened and not as Claude's words", () => {
      const line = "API Error: 529 overloaded_error";
      const broke = at("10:03:00", msg("assistant", "a2", text(line)));
      (broke.message as { model?: string }).model = "<synthetic>";
      const msgs = [
        asked,
        at("10:01:00", msg("assistant", "a1", text("Looking"))),
        broke,
        at("10:20:00", msg("user", "n", "<task-notification>done</task-notification>")),
        at("10:21:00", msg("assistant", "a3", text("It passed"))),
      ];
      const said = toUIMessages(msgs).map((m) => [
        m.role,
        m.parts.map((p) => (p.type === "text" ? p.content : p.type)),
      ]);
      expect(said).toEqual([
        ["user", ["Fix it"]],
        ["assistant", ["Looking"]],
        ["system", [`An error stopped Claude before it went on: ${line}`]],
        ["assistant", ["It passed"]],
      ]);
      expect(turnOf(msgs)).toMatchObject({ end: "done" });
      expect(turnOf(msgs)).not.toHaveProperty("error");
    });

    it.each([
      ["end_turn", true],
      ["tool_use", undefined],
      [null, undefined],
    ])("say whether Claude had answered before a stop: stop_reason %s", (stop_reason, answered) => {
      const said = at("10:01:00", msg("assistant", "a1", text("The total is right now.")));
      (said.message as { stop_reason?: string | null }).stop_reason = stop_reason;
      const stop = at("10:02:00", msg("user", "x", text("[Request interrupted by user]")));
      expect((turnOf([asked, said, stop]) as TurnInfo).answered).toBe(answered);
    });

    it("stay as they were when only a slash command ran afterwards", () => {
      const stopped = [
        asked,
        at("10:02:00", msg("user", "x", text("[Request interrupted by user]"))),
        at("11:00:00", msg("user", "c", "<command-name>/cost</command-name>")),
        at("11:00:00", msg("user", "o", "<local-command-stdout>$1</local-command-stdout>")),
      ];
      expect(turnOf(stopped)).toMatchObject({ endedAt: ms("10:02:00"), end: "stopped" });
    });

    it("run on past a message sent into the turn, which is marked as one", () => {
      const steered = { ...at("10:03:00", msg("user", "s", "Also the tests")), isQueuedCommand: true };
      const last = at("10:10:00", msg("assistant", "a2", text("Both done")));
      const users = toUIMessages([asked, steered, last]).filter((m) => m.role === "user");
      expect(users.map((m) => m.metadata)).toEqual([
        { [TURN_FLAG]: { startedAt: ms("10:00:00"), endedAt: ms("10:10:00"), end: "done", stored: true } },
        { [STEERED_FLAG]: true },
      ]);
    });

    it("are left out when compacting took the turn's start", () => {
      const summary = {
        ...at("10:40:00", msg("user", "s", "This session is being continued")),
        isCompactSummary: true,
      };
      expect(turnOf([summary, at("10:45:00", msg("assistant", "a1", text("Done")))])).toBeUndefined();
    });

    it("don't count the wait before Claude Code went on by itself", () => {
      const turn = turnOf([
        asked,
        at("10:02:00", msg("assistant", "a1", text("Started a build"))),
        at("11:00:00", msg("user", "n", "<task-notification>done</task-notification>")),
        at("11:01:00", msg("assistant", "a2", text("It passed"))),
      ]) as TurnInfo;
      expect(turn.endedAt).toBe(ms("11:01:00"));
      expect((turn.endedAt ?? 0) - turn.startedAt).toBe(3 * 60_000);
    });

    it("are left out when an entry has none, and for a ! command", () => {
      expect(turnOf([asked, msg("assistant", "a1", text("Hi"))])).toBeUndefined();
      const bash = at("10:00:00", msg("user", "b", "<bash-input>ls</bash-input>"));
      const output = at("10:00:05", msg("user", "o", "<bash-stdout>a.txt</bash-stdout>"));
      expect(turnOf([bash, output])).toBeUndefined();
    });
  });

  it("listHistory leaves out sessions with no folder and sorts newest first", async () => {
    const list = vi.fn(
      async () =>
        [
          { sessionId: ID, summary: "Old one", cwd: "/a", lastModified: 1 },
          { sessionId: ID2, firstPrompt: "New one", cwd: "/b", lastModified: 5, gitBranch: "main" },
          { sessionId: "x", summary: "No folder", lastModified: 9 },
        ] as SDKSessionInfo[],
    );
    const out = await listHistory(list);
    expect(out.map((s) => s.title)).toEqual(["New one", "Old one"]);
    expect(out[0]).toMatchObject({ firstPrompt: "New one", cwd: "/b", gitBranch: "main" });
    expect(out[1]).toMatchObject({ gitBranch: null });
  });

  it("listHistory leaves out the sessions other tools run in folders of their own, but keeps hidden folders", async () => {
    const at = (cwd: string, lastModified: number) => ({ sessionId: ID, summary: cwd, cwd, lastModified });
    const list = vi.fn(
      async () =>
        [
          at("/u/.claude-mem/observer-sessions", 9),
          at("/u/.claude-mem/observer-sessions/kladler", 8),
          at("/u/obs/-2233", 7),
          at("/u/.dotfiles", 6),
          at("/u/Projects/shop", 1),
        ] as SDKSessionInfo[],
    );
    expect((await listHistory(list)).map((s) => s.cwd)).toEqual(["/u/.dotfiles", "/u/Projects/shop"]);
  });

  it("folderHistory asks for one folder's sessions without a limit, and historySession for one by its id", async () => {
    const at = (cwd: string) => ({ sessionId: ID, summary: "Old one", cwd, lastModified: 1 }) as SDKSessionInfo;
    const list = vi.fn(async () => [at("/a"), at("/u/.claude-mem/observer-sessions")]);
    const one = { sessionId: ID, title: "Old one", cwd: "/a", lastModified: 1, gitBranch: null };
    expect(await folderHistory("/a", list)).toEqual([one]);
    expect(list).toHaveBeenCalledWith({ dir: "/a", includeWorktrees: false });
    expect(await historySession(ID, async () => at("/a"))).toEqual(one);
    expect(await historySession(ID, async () => at("/u/.claude-mem/observer-sessions"))).toBeNull();
    expect(await historySession(ID, async () => undefined)).toBeNull();
  });

  it("sessionTitle names a live session as History will, and has none before its transcript does", async () => {
    const info = vi.fn(async (id: string) =>
      id === ID
        ? ({ sessionId: ID, customTitle: "", summary: "Fix sheet height", lastModified: 1 } as SDKSessionInfo)
        : id === ID2
          ? ({ sessionId: ID2, summary: "", lastModified: 1 } as SDKSessionInfo)
          : undefined,
    );
    expect(await sessionTitle(ID, "/a", info)).toBe("Fix sheet height");
    expect(await sessionTitle(ID2, "/a", info)).toBeNull();
    expect(await sessionTitle("gone", "/a", info)).toBeNull();
    expect(info).toHaveBeenCalledWith(ID, { dir: "/a" });
  });

  it("sessionTitle never takes the notes a session got before its brief for what it is about", async () => {
    const firstPrompt = `Message from MoonVane, not from the person you work for:  ${NOTES_LEAD}  - Reports: 1 line`;
    const about = (summary: string) => async () => ({ sessionId: ID, firstPrompt, summary, lastModified: 1 });
    // While the brief isn't stored yet Claude Code names the session after its first prompt.
    expect(await sessionTitle(ID, "/a", about(firstPrompt))).toBeNull();
    const brief = "Message from the coordinator, not from the person you work for:  Fix the dates.";
    expect(await sessionTitle(ID, "/a", about(brief))).toBe("Fix the dates.");
  });

  it("sessionTitle names a session that starts with a question about lines by the question, or by the place where that is cut", async () => {
    const about = (firstPrompt: string) => async () => ({
      sessionId: ID,
      firstPrompt,
      summary: firstPrompt,
      lastModified: 1,
    });
    // Claude Code puts the message on one line.
    const whole = "About `src/vat.ts`, lines 25–27, which read:  ```` const md = ```; ````  Why round down?";
    expect(await sessionTitle(ID, "/a", about(whole))).toBe("Why round down?");
    expect(await sessionTitle(ID, "/a", about("About `vat.ts`, removed line 3:  Why did it go?"))).toBe(
      "Why did it go?",
    );
    expect(await sessionTitle(ID, "/a", about(`${whole.slice(0, 60)}…`))).toBe("A question about vat.ts 25–27");
    expect(await sessionTitle(ID, "/a", about("About the VAT, line 3: why?"))).toBe("About the VAT, line 3: why?");
    const named = { sessionId: ID, customTitle: "About `vat.ts`, line 3: rounding", summary: "x", lastModified: 1 };
    expect(await sessionTitle(ID, "/a", async () => named)).toBe("About `vat.ts`, line 3: rounding");
  });

  it("findInTranscript matches conversation text in any case, never tool output, harness text or subagent turns", () => {
    const line = (o: unknown) => JSON.stringify(o);
    const raw = [
      line({ type: "user", message: { content: "<system-reminder>needle in a reminder</system-reminder>" } }),
      line({
        type: "user",
        message: { content: [{ type: "tool_result", tool_use_id: "t", content: "needle in tool output" }] },
      }),
      line({
        type: "assistant",
        isSidechain: true,
        message: { content: [{ type: "text", text: "needle from a subagent" }] },
      }),
      line({
        type: "assistant",
        message: { content: [{ type: "text", text: `${"x".repeat(100)} the "Needle"\nhere ${"y".repeat(100)}` }] },
      }),
    ].join("\n");
    const hit = findInTranscript(raw, 'the "needle"');
    expect(hit).toMatch(/^….*the "Needle" here.*…$/);
    expect(hit).not.toContain("\n");
    expect(findInTranscript(raw.split("\n").slice(0, 3).join("\n"), "needle")).toBeNull();
    expect(findInTranscript(raw, "absent")).toBeNull();
  });

  it("finds words that only a surface shows, in its DSL or its data, but not in another tool's input", () => {
    const use = (name: string, input: object) =>
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t", name, input }] } });
    const prs = [{ PR: "!412", Title: "Fix the login redirect" }];
    const dsl = 'surface "prs" title="Your pull requests" { table from=$data.prs }';
    const opened = use(`mcp__${SURFACE_SERVER_NAME}__surface_open`, { dsl, data: { prs } });
    expect(findInTranscript(opened, "login REDIRECT")).toBe(
      "Your pull requests · PR · Title · !412 · Fix the login redirect",
    );
    expect(findInTranscript(opened, "your pull")).not.toBeNull();
    expect(findInTranscript(opened, "from=$data")).toBeNull();
    const quoted = 'surface "q" { text "Use \\"strict\\" mode" # 27" wide\n button "Go" on-click=emit("rerun") }';
    const wired = use(`mcp__${SURFACE_SERVER_NAME}__surface_open`, { dsl: quoted });
    expect(findInTranscript(wired, '"strict" mode')).toBe('Use "strict" mode · Go');
    expect(findInTranscript(wired, "rerun")).toBeNull();
    const patched = use(`mcp__${SURFACE_SERVER_NAME}__surface_patch`, {
      dsl: 'patch "prs" { data /note = "Merged" data /total = 1482 }',
    });
    expect(findInTranscript(patched, "merged")).toContain("Merged");
    expect(findInTranscript(patched, "1482")).not.toBeNull();
    expect(findInTranscript(use("Bash", { command: "login redirect" }), "login redirect")).toBeNull();
  });

  it("searchHistory searches the listed sessions' transcripts, in list order", async () => {
    const root = tempDir();
    mkdirSync(join(root, "-p-a"));
    mkdirSync(join(root, "-p-b"));
    const say = (text: string) => JSON.stringify({ type: "user", message: { content: text } });
    writeFileSync(join(root, "-p-a", `${ID}.jsonl`), say("fix the rewind bug"));
    writeFileSync(join(root, "-p-b", `${ID2}.jsonl`), say("REWIND again"));
    const out = await searchHistory(" rewind ", [ID2, ID, "33333333-2222-3333-4444-555555555555"], { root });
    expect(out.map((m) => m.sessionId)).toEqual([ID2, ID]);
    expect(out[1]!.snippet).toBe("fix the rewind bug");
    expect(await searchHistory("r", [ID], { root })).toEqual([]);
    expect(await searchHistory("rewind", [ID, ID2], { root, stale: () => true })).toEqual([]);
  });

  it("searchHistory streams multi-line transcripts with escaped quotes, skips sidechain/harness and notices new files", async () => {
    const root = tempDir();
    const dir = join(root, "-p-stream");
    mkdirSync(dir);
    const say = (rec: object) => JSON.stringify(rec);
    writeFileSync(
      join(dir, `${ID}.jsonl`),
      [
        say({ type: "user", message: { content: "<command-name>/clear</command-name> secret" } }),
        say({ type: "assistant", isSidechain: true, message: { content: 'subagent "secret"' } }),
        say({ type: "assistant", message: { content: [{ type: "text", text: 'found "secret" here' }] } }),
        say({ type: "user", message: { content: "later noise" } }),
      ].join("\n"),
    );
    const first = await searchHistory('"secret"', [ID, ID2], { root });
    expect(first).toEqual([{ sessionId: ID, snippet: 'found "secret" here' }]);
    // A second file written right after into the same directory is still picked up.
    writeFileSync(join(dir, `${ID2}.jsonl`), say({ type: "user", message: { content: 'second "secret"' } }));
    const second = await searchHistory('"secret"', [ID, ID2], { root });
    expect(second.map((m) => m.sessionId)).toEqual([ID, ID2]);
  });

  it("searchHistory finds nothing in a missing folder or transcript, and reports any other read error", async () => {
    const root = tempDir();
    expect(await searchHistory("rewind", [ID], { root: join(root, "gone") })).toEqual([]);
    mkdirSync(join(root, "-p-a"));
    writeFileSync(join(root, "-p-a", `${ID}.jsonl`), "");
    const fail = (code: string) => () => Promise.reject(Object.assign(new Error(`${code}: read`), { code }));
    expect(await searchHistory("rewind", [ID], { root, read: fail("ENOENT") })).toEqual([]);
    await expect(searchHistory("rewind", [ID], { root, read: fail("EACCES") })).rejects.toThrow("EACCES");
  });

  it.skipIf(process.getuid?.() === 0)("searchHistory reports a projects folder it may not read", async () => {
    const root = tempDir();
    mkdirSync(join(root, "-p-a"), { mode: 0 });
    await expect(searchHistory("rewind", [ID], { root })).rejects.toThrow("EACCES");
    chmodSync(join(root, "-p-a"), 0o700);
  });

  it("historyMessages gives the newest messages, and those before them when asked for more", async () => {
    const said = (i: number) => ({
      ...{ type: "user", uuid: `u${i}`, session_id: ID, parent_tool_use_id: null },
      message: { role: "user", content: `message ${i}` },
    });
    const read = vi.fn(async () => Array.from({ length: 301 }, (_, i) => said(i)) as never);
    expect((await historyMessages(ID, read))[0]?.id).toBe("u1");
    expect((await historyMessages(ID, read, Number.POSITIVE_INFINITY))[0]?.id).toBe("u0");
  });

  it("lastCalls gives the calls of the last turn, and which of them its end cut off", async () => {
    const call = (uuid: string, name: string, ...by: string[]) =>
      msg("assistant", uuid, [{ type: "tool_use", id: `t-${uuid}`, name, input: {} }], ...by);
    const result = (of: string, isError = false) =>
      msg("user", `r-${of}`, [{ type: "tool_result", tool_use_id: `t-${of}`, content: "ok", is_error: isError }]);
    const calls = async (...entries: SessionMessage[]) =>
      (await lastCalls(ID, async () => entries)).map(({ name, open }) => (open ? `${name} open` : name));
    const turn = [msg("user", "u1", "Fix it"), call("a0", "Read"), call("a1", "Edit"), result("a0")];
    expect(await calls()).toEqual([]);
    expect(await calls(...turn)).toEqual(["Read", "Edit open"]);
    expect(await calls(...turn, result("a1"), call("s1", "Bash", "t-a1"))).toEqual(["Read", "Edit"]);
    // What Claude Code stores when it is stopped in the middle of a call.
    const stopped = msg("user", "u2", [{ type: "text", text: "[Request interrupted by user for tool use]" }]);
    expect(await calls(...turn, result("a1", true), stopped)).toEqual(["Read", "Edit open"]);
    expect(await calls(...turn, result("a1", true), call("a2", "Bash"))).toEqual(["Read", "Edit", "Bash open"]);
    expect(await calls(...turn, msg("user", "u3", "Now the tests"))).toEqual([]);
    // Sent while Claude worked, it is in the same turn.
    const steered = Object.assign(msg("user", "u4", "Look at the footer too"), { isQueuedCommand: true });
    expect(await calls(...turn, steered)).toEqual(["Read", "Edit open"]);
  });

  it("lastModel gives the model Claude itself answered with last, not a subagent's or an error's", () => {
    const by = (model: string, parent: string | null = null) =>
      Object.assign(msg("assistant", model, [], parent), { message: { model, content: [] } });
    expect(lastModel([msg("user", "u1", "Hi")])).toBeNull();
    const entries = [by("claude-opus-5-6"), by("claude-sonnet-5-6"), by("claude-haiku-5-5", "t1"), by("<synthetic>")];
    expect(lastModel(entries)).toBe("claude-sonnet-5-6");
  });

  it("historyMessages refuses anything but a session id", async () => {
    const read = vi.fn(async () => []);
    await expect(historyMessages("../../etc/passwd", read)).rejects.toThrow("not a session id");
    expect(read).not.toHaveBeenCalled();
  });
});

describe("history.ts historyPreview", () => {
  it("gives the message a session started with and its last few text messages after it, cut short", async () => {
    const long = "x".repeat(500);
    const read = vi.fn(async () => [
      msg("user", "u1", "Fix the build"),
      msg("assistant", "a1", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm run build" } }]),
      msg("user", "r1", [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "ok" }] }]),
      ...["2", "3", "4", "5"].flatMap((n) => [
        msg("user", `u${n}`, `ask ${n}`),
        msg("assistant", `a${n}`, [{ type: "text", text: `reply ${n}` }]),
      ]),
      msg("assistant", "a6", [{ type: "text", text: long }]),
    ]);
    const preview = await historyPreview(ID, read);
    expect(preview.first).toBe("Fix the build");
    // Tool calls have no words, so the turn that only ran a tool is left out.
    expect(preview.recent.map((l) => `${l.role}: ${l.text.slice(0, 7)}`)).toEqual([
      "user: ask 3",
      "assistant: reply 3",
      "user: ask 4",
      "assistant: reply 4",
      "user: ask 5",
      // Claude's two entries in a row are one message, as in the chat.
      "assistant: reply 5",
    ]);
    expect(preview.recent.at(-1)?.text).toHaveLength(400);
    expect(preview.recent.at(-1)?.text.endsWith("…")).toBe(true);
  });

  it("starts with the brief, not with the notes the session got before it", async () => {
    const notes = { who: "moonvane", label: "notes" } as const;
    const read = async () => [msg("user", "u1", attributed(NOTES_LEAD, notes)), msg("user", "u2", "Fix the dates.")];
    vi.stubEnv("HOME", tempDir());
    keepSaid("u1", notes);
    const preview = await historyPreview(ID, read);
    vi.unstubAllEnvs();
    expect(preview).toEqual({ first: "Fix the dates.", recent: [] });
  });

  it("shows a question about lines without the code it carries", async () => {
    const asked = "About `vat.ts`, lines 25–26, which read:\n\n```\nconst a = 1;\nconst b = 2;\n```\n\nWhy two?";
    expect(await historyPreview(ID, async () => [msg("user", "u1", asked)])).toEqual({ first: "Why two?", recent: [] });
  });

  it("has no first message when the stored session starts with Claude's, and refuses anything but a session id", async () => {
    const read = vi.fn(async () => [msg("assistant", "a1", [{ type: "text", text: "Summary of earlier work" }])]);
    expect(await historyPreview(ID, read)).toEqual({
      first: null,
      recent: [{ role: "assistant", text: "Summary of earlier work" }],
    });
    await expect(historyPreview("../x", read)).rejects.toThrow("not a session id");
  });
});

describe("history.ts recentFolders", () => {
  const s = (cwd: string, lastModified: number) => ({ sessionId: "x", title: "t", cwd, lastModified, gitBranch: null });

  it("lists each folder once with its session count, newest first, leaves out gone folders and stops at the limit", () => {
    const sessions = [s("/w/a", 1), s("/w/b", 5), s("/w/gone", 9), s("/w/a", 7), s("/w/c", 3)];
    const exists = (p: string) => p !== "/w/gone";
    expect(recentFolders(sessions, exists, 10)).toEqual([
      { path: "/w/a", name: "a", lastUsed: 7, sessions: 2 },
      { path: "/w/b", name: "b", lastUsed: 5, sessions: 1 },
      { path: "/w/c", name: "c", lastUsed: 3, sessions: 1 },
    ]);
    expect(recentFolders(sessions, exists, 2).map((f) => f.path)).toEqual(["/w/a", "/w/b"]);
  });
});

describe("history.ts and a message MoonVane said", () => {
  const LINE = "Message from the coordinator, not from the person you work for:\n\n";

  it("leaves the line only Claude reads out of the words it is found by", () => {
    const raw = JSON.stringify({ type: "user", message: { role: "user", content: `${LINE}Fix the date filter.` } });
    expect(findInTranscript(raw, "coordinator")).toBeNull();
    expect(findInTranscript(raw, "date filter")).toBe("Fix the date filter.");
  });

  it("finds it for a rewind by its words as the chat shows them", () => {
    const stored = [{ type: "user", uuid: "u1", message: { role: "user", content: `${LINE}Fix it.` } }];
    const raw = stored as unknown as Parameters<typeof rewindPoint>[0];
    expect(rewindPoint(raw, { messageId: "other", fromEnd: 0, text: "Fix it." })).toBeNull();
  });
});

describe("history.ts rewindPoint", () => {
  const raw = [
    msg("user", "u1", "Fix the build"),
    msg("assistant", "a1", [{ type: "tool_use", id: "t1", name: "Agent", input: {} }]),
    msg("assistant", "s1", [{ type: "text", text: "subagent chatter" }], "t1"),
    msg("user", "r1", [{ type: "tool_result", tool_use_id: "t1", content: "done" }]),
    msg("assistant", "s2", [{ type: "text", text: "more chatter" }], "t1"),
    msg("user", "u2", [
      { type: "text", text: "Now add a test" },
      { type: "image", source: {} },
    ]),
    msg("assistant", "a2", [{ type: "text", text: "Added." }]),
  ];

  it("cuts after the last main-thread entry before the message, skipping subagent turns", () => {
    expect(rewindPoint(raw, { messageId: "u2", fromEnd: 0, text: "" })).toBe("r1");
  });

  it("has no cut for the message that opened the session", () => {
    expect(rewindPoint(raw, { messageId: "u1", fromEnd: 1, text: "Fix the build" })).toBeNull();
  });

  it("finds a message with an id the session never stored by its place from the end, when its words match", () => {
    expect(rewindPoint(raw, { messageId: "live-2", fromEnd: 0, text: " Now add a test " })).toBe("r1");
    expect(rewindPoint(raw, { messageId: "live-1", fromEnd: 1, text: "Fix the build" })).toBeNull();
  });

  it("refuses a message it cannot find by id, or whose words at that place differ", () => {
    const refused = "That message is not in the saved session, so it cannot be rewound to.";
    expect(() => rewindPoint(raw, { messageId: "live-2", fromEnd: 0, text: "Something else" })).toThrow(refused);
    expect(() => rewindPoint(raw, { messageId: "live-9", fromEnd: 5, text: "Fix the build" })).toThrow(refused);
  });
});
