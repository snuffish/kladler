import type { Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { StreamChunk } from "@tanstack/ai";
import { describe, expect, it, vi } from "vitest";
import {
  Agent,
  type AgentConfig,
  type AgentEvents,
  buildOptions,
  modelOptions,
  type QueryFn,
  rateLimitReading,
  settingSourcesFor,
  sumModelUsage,
  type UsageUpdate,
} from "../src/agent.js";
import { buildSdkEnv, STRIPPED_CREDENTIALS } from "../src/env.js";
import type { Feature } from "../src/feature.js";

function config(over: Partial<AgentConfig> = {}): AgentConfig {
  return {
    claudePath: "/bin/claude",
    env: buildSdkEnv(
      { ANTHROPIC_API_KEY: "sk-ant-api", ANTHROPIC_AUTH_TOKEN: "x", PATH: "/bin" },
      `tok-${"x".repeat(30)}`,
    ),
    cwd: "/work/repo-with-dash",
    forkOf: null,
    trusted: false,
    readOnly: false,
    coordinator: false,
    feature: null,
    canUseTool: async () => ({ behavior: "allow" }),
    threadId: "thread-1",
    ...over,
  };
}

/** Fake Query: replays `messages` after the first user message arrives. */
function fakeQuery(opts: {
  account?: Record<string, unknown>;
  messages?: SDKMessage[];
  modeInEffect?: string;
  models?: unknown[];
  refuse?: boolean;
  context?: Record<string, unknown>;
}) {
  const calls: {
    options?: Options;
    inputs: SDKUserMessage[];
    closed: boolean;
    interrupted: number;
    control: unknown[][];
  } = { inputs: [], closed: false, interrupted: 0, control: [] };
  const fn: QueryFn = ({ prompt, options }) => {
    calls.options = options;
    const it = prompt[Symbol.asyncIterator]();
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      const first = await it.next();
      if (first.done) return;
      calls.inputs.push(first.value);
      for (const m of opts.messages ?? []) {
        if (calls.closed) return;
        yield m;
      }
    }
    const g = gen() as unknown as ReturnType<QueryFn>;
    Object.assign(g, {
      accountInfo: async () => opts.account ?? { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "firstParty" },
      interrupt: async () => {
        calls.interrupted++;
        if (opts.refuse) throw new Error("refused");
        return undefined;
      },
      stopTask: async (taskId: string) => {
        calls.control.push(["stopTask", taskId]);
      },
      close: () => {
        calls.closed = true;
      },
      setModel: async (model?: string) => {
        calls.control.push(["setModel", model]);
        if (opts.refuse) throw new Error("refused");
      },
      setPermissionMode: async (mode: string) => {
        calls.control.push(["setPermissionMode", mode]);
        return opts.modeInEffect === undefined ? undefined : { mode: opts.modeInEffect };
      },
      applyFlagSettings: async (settings: unknown) => {
        calls.control.push(["applyFlagSettings", settings]);
      },
      supportedModels: async () => opts.models ?? [],
      getContextUsage: async () => opts.context,
    });
    return g;
  };
  return { fn, calls };
}

/** Fake Query: after each user message arrives, replays that turn's messages. */
function scriptedQuery(turns: SDKMessage[][]) {
  const calls = { closed: false, interrupted: 0, inputs: [] as SDKUserMessage[] };
  const fn: QueryFn = ({ prompt }) => {
    const it = prompt[Symbol.asyncIterator]();
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      for (const msgs of turns) {
        const next = await it.next();
        if (next.done) return;
        calls.inputs.push(next.value);
        for (const m of msgs) yield m;
      }
    }
    const g = gen() as unknown as ReturnType<QueryFn>;
    Object.assign(g, {
      accountInfo: async () => ({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "firstParty" }),
      interrupt: async () => void calls.interrupted++,
      close: () => {
        calls.closed = true;
      },
    });
    return g;
  };
  return { fn, calls };
}

function events(): AgentEvents & { log: string[]; chunks: StreamChunk[] } {
  const log: string[] = [];
  const chunks: StreamChunk[] = [];
  return {
    log,
    chunks,
    onReady: () => log.push("ready"),
    onChunk: (c) => {
      chunks.push(c);
      log.push(`chunk:${c.type}`);
    },
    onSessionId: (id) => log.push(`session:${id}`),
    onAuthFailed: (e) => log.push(`auth-failed:${e.message}`),
    onBusy: (b) => log.push(`busy:${b}`),
    onExit: (e) => log.push(e ? `exit:${e.message}` : "exit"),
  };
}

const init = (apiKeySource: string) =>
  ({ type: "system", subtype: "init", apiKeySource, session_id: "new-session-id" }) as unknown as SDKMessage;
const result = { type: "result", subtype: "success", is_error: false, result: "ok" } as unknown as SDKMessage;

describe("agent.ts answers", () => {
  it("tells when the main thread's answer is whole, not one on its way to a call, one a stop cut or a subagent's", async () => {
    const ends = (stop_reason: string | null, parent_tool_use_id: string | null = null) =>
      ({
        type: "stream_event",
        parent_tool_use_id,
        event: { type: "message_delta", delta: { stop_reason } },
      }) as unknown as SDKMessage;
    const answersOf = async (...messages: SDKMessage[]) => {
      const onAnswered = vi.fn();
      const ev = { ...events(), onAnswered };
      const agent = new Agent(config(), ev, scriptedQuery([[init("none"), ...messages, result]]).fn);
      await agent.start();
      agent.send("go");
      await vi.waitFor(() => expect(ev.log).toContain("chunk:RUN_FINISHED"));
      return onAnswered.mock.calls.length;
    };
    expect(await answersOf(ends("end_turn"))).toBe(1);
    expect(await answersOf(ends("tool_use"), ends(null), ends("end_turn", "toolu_1"))).toBe(0);
  });
});

describe("agent.ts buildOptions", () => {
  it("passes options.env without the 5 credential vars", () => {
    const env = buildOptions(config()).env!;
    for (const k of STRIPPED_CREDENTIALS) expect(env).not.toHaveProperty(k);
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toMatch(/^tok-/);
  });
  it("forks with resume + forkSession, no allowedTools shadowing canUseTool, html previews", () => {
    const o = buildOptions(config({ forkOf: "11111111-2222-3333-4444-555555555555" }));
    expect(o.resume).toBe("11111111-2222-3333-4444-555555555555");
    expect(o.forkSession).toBe(true);
    expect(o.allowedTools).toBeUndefined();
    expect(o.toolConfig?.askUserQuestion?.previewFormat).toBe("html");
    expect(buildOptions(config()).resume).toBeUndefined();
  });
  it("passes --permission-mode through; none keeps the settings' defaultMode", () => {
    expect(buildOptions(config({ permissionMode: "default" })).permissionMode).toBe("default");
    expect(buildOptions(config()).permissionMode).toBeUndefined();
  });
  it("passes disallowedTools through only when non-empty", () => {
    expect(buildOptions(config({ disallowedTools: ["mcp__ado", "mcp__ado__*"] })).disallowedTools).toEqual([
      "mcp__ado",
      "mcp__ado__*",
    ]);
    expect(buildOptions(config({ disallowedTools: [] })).disallowedTools).toBeUndefined();
    expect(buildOptions(config()).disallowedTools).toBeUndefined();
  });
});

describe("agent.ts read-only session", () => {
  it("has only the read tools and the one that suggests a comment, no settings, no memory of the folder and dontAsk, whatever else the session was given", () => {
    const o = buildOptions(
      config({
        readOnly: true,
        trusted: true,
        permissionMode: "acceptEdits",
        feature: { mcpServers: { ui: {} as never }, hooks: { Stop: [] }, prompt: "Open surfaces." },
        resume: { id: "11111111-2222-3333-4444-555555555555", fork: false },
        model: "opus",
      }),
    );
    expect(o).toMatchObject({
      tools: ["Read", "Grep", "Glob"],
      allowedTools: ["Read", "Grep", "Glob", "mcp__moonvane_review__suggest_comment"],
      settingSources: [],
      env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
      strictMcpConfig: true,
      permissionMode: "dontAsk",
      // Only how to cite a line: nothing of the feature's prompt.
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        append: expect.stringMatching(/^When you point at code,/),
      },
      resume: "11111111-2222-3333-4444-555555555555",
      model: "opus",
    });
    for (const k of ["canUseTool", "hooks", "plugins", "persistSession"]) expect(o).not.toHaveProperty(k);
    // None of the feature's servers.
    expect(Object.keys(o.mcpServers ?? {})).toEqual(["moonvane_review"]);
  });
});

describe("agent.ts settingSourcesFor (trust)", () => {
  it("bare start without trust loads user settings only", () => {
    expect(settingSourcesFor(false)).toEqual(["user"]);
    expect(buildOptions(config({ trusted: false })).settingSources).toEqual(["user"]);
  });
  it("a trusted start includes project and local", () => {
    expect(settingSourcesFor(true)).toEqual(["user", "project", "local"]);
  });
  it("a fork loads them only when the folder is trusted, as a bare start does", () => {
    const forkOf = "11111111-2222-3333-4444-555555555555";
    expect(buildOptions(config({ forkOf, trusted: false })).settingSources).toEqual(["user"]);
    expect(buildOptions(config({ forkOf, trusted: true })).settingSources).toEqual(["user", "project", "local"]);
  });
});

describe("agent.ts Agent billing guard", () => {
  it("aborts before any message when accountInfo shows an API key", async () => {
    const q = fakeQuery({ account: { tokenSource: "none", apiKeySource: "ANTHROPIC_API_KEY" } });
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    expect(ev.log[0]).toMatch(/^auth-failed:/);
    expect(ev.log).not.toContain("ready");
    expect(q.calls.closed).toBe(true);
    expect(() => agent.send("hi")).toThrow();
    expect(q.calls.inputs).toHaveLength(0);
  });

  it("aborts when init apiKeySource is not none", async () => {
    const q = fakeQuery({ messages: [init("ANTHROPIC_API_KEY"), result] });
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("hi");
    await vi.waitFor(() => expect(ev.log.some((l) => l.startsWith("auth-failed:"))).toBe(true));
    expect(ev.log).not.toContain("chunk:RUN_FINISHED");
    expect(q.calls.closed).toBe(true);
  });

  it("runs when the subscription is used and reports busy around a turn", async () => {
    const q = fakeQuery({ messages: [init("none"), result] });
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    expect(ev.log).toEqual(["ready"]);
    agent.send("hello");
    await vi.waitFor(() => expect(ev.log).toContain("chunk:RUN_FINISHED"));
    expect(q.calls.inputs[0]!.message).toEqual({ role: "user", content: "hello" });
    expect(agent.sessionId).toBe("new-session-id");
    expect(ev.log).toContain("session:new-session-id");
    expect(ev.log.slice(0, 2)).toEqual(["ready", "busy:true"]);
    expect(ev.log).toContain("busy:false");
  });

  it("interrupts a running turn, and asks the CLI nothing with none running", async () => {
    const q = scriptedQuery([[init("none")]]);
    const agent = new Agent(config(), events(), q.fn);
    await agent.start();
    await agent.interrupt();
    expect(q.calls.interrupted).toBe(0);
    agent.send("hello");
    await vi.waitFor(() => expect(q.calls.inputs).toHaveLength(1));
    await agent.interrupt();
    expect(q.calls.interrupted).toBe(1);
  });
});

describe("agent.ts context reading", () => {
  const reading = { model: "claude-opus-5-5", totalTokens: 612_000, rawMaxTokens: 1_000_000, percentage: 61.2 };
  async function contextAfterStart(context: Record<string, unknown>) {
    const usage: UsageUpdate[] = [];
    const agent = new Agent(config(), { ...events(), onUsage: (u) => usage.push(u) }, fakeQuery({ context }).fn);
    await agent.start();
    await vi.waitFor(() => expect(usage.some((u) => u.fields?.context)).toBe(true));
    return usage.find((u) => u.fields?.context)?.fields?.context;
  }

  it("reports where Claude Code compacts on its own, for the meter's tick", async () => {
    const context = await contextAfterStart({ ...reading, isAutoCompactEnabled: true, autoCompactThreshold: 800_000 });
    expect(context).toEqual({ tokens: 612_000, max: 1_000_000, percent: 61.2, autoCompact: 800_000 });
  });

  it("has no tick when auto-compact is off", async () => {
    const context = await contextAfterStart({ ...reading, isAutoCompactEnabled: false, autoCompactThreshold: 800_000 });
    expect(context?.autoCompact).toBeNull();
  });
});

const textTurn = (id: string, text: string) => [
  {
    type: "assistant",
    message: { id, content: [{ type: "text", text }] },
    parent_tool_use_id: null,
  } as unknown as SDKMessage,
  result,
];
const runIds = (chunks: StreamChunk[], type: string) =>
  chunks.filter((c) => c.type === type).map((c) => (c as { runId?: string }).runId);

describe("agent.ts turns (AG-UI runs)", () => {
  it("turns on partial messages", () => {
    expect(buildOptions(config()).includePartialMessages).toBe(true);
  });

  it("two sends are two runs with different ids, the second starting after the first finished", async () => {
    const q = scriptedQuery([[init("none"), ...textTurn("m1", "one")], textTurn("m2", "two")]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a");
    agent.send("b");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toHaveLength(2));
    const started = runIds(ev.chunks, "RUN_STARTED");
    expect(started).toHaveLength(2);
    expect(started[0]).not.toBe(started[1]);
    const types: string[] = ev.chunks.map((c) => c.type);
    expect(types.indexOf("RUN_FINISHED")).toBeLessThan(types.lastIndexOf("RUN_STARTED"));
  });

  it("ends the turn of each message Claude Code read in the running turn with that turn", async () => {
    const [reply, done] = textTurn("m1", "one");
    if (!reply || !done) throw new Error("textTurn gives a reply and a result");
    const both = { ...done, user_message_uuids: ["a", "b"] } as SDKMessage;
    const q = scriptedQuery([[init("none")], [reply, both], textTurn("m2", "two")]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a", "run-a", [], "a");
    agent.send("b", "run-b", [], "b");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toEqual(["run-a", "run-b"]));
    expect(ev.chunks.filter((c) => c.type === "TEXT_MESSAGE_CONTENT")).toHaveLength(1);
    // What Claude writes next is the next message's.
    agent.send("c", "run-c", [], "c");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toEqual(["run-a", "run-b", "run-c"]));
  });

  describe("when Claude Code answers for a message appended before a turn", () => {
    // As Claude Code 2.1.357 does: a message that asks for no answer gets an empty result of its own.
    const resultFor = (num_turns: number, ...user_message_uuids: string[]) =>
      ({ ...result, result: "", num_turns, user_message_uuids }) as unknown as SDKMessage;

    it("goes on with the turn, whose answer is in its own run", async () => {
      const q = scriptedQuery([[init("none"), resultFor(0, "notes")], textTurn("m1", "one")]);
      const ev = events();
      const agent = new Agent(config(), ev, q.fn);
      await agent.start();
      agent.append("Notes", "notes");
      agent.send("The brief", "run-brief", [], "brief");
      await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toEqual(["run-brief"]));
      expect(ev.chunks.filter((c) => c.type !== "CUSTOM").map((c) => c.type)).toEqual([
        ...["RUN_STARTED", "TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END", "RUN_FINISHED"],
      ]);
    });

    it("says the session's id once the turn is in the conversation, or at once when none waits", async () => {
      const named = (ev: ReturnType<typeof events>) => ev.log.filter((l) => l.startsWith("session:"));
      const ev = events();
      const agent = new Agent(config(), ev, scriptedQuery([[init("none"), resultFor(0, "notes")], [init("none")]]).fn);
      await agent.start();
      agent.append("Notes", "notes");
      agent.send("The brief", "run-brief", [], "brief");
      await vi.waitFor(() => expect(ev.log).toContain("exit"));
      // Main drops the brief at the first id it hears, so the one with the notes alone isn't said.
      expect(named(ev)).toEqual(["session:new-session-id"]);

      const alone = events();
      const first = new Agent(config(), alone, scriptedQuery([[init("none"), resultFor(0, "notes")]]).fn);
      await first.start();
      first.append("Claude's first read", "notes");
      await vi.waitFor(() => expect(named(alone)).toHaveLength(1));
    });

    it("says the id with the turn's answer when both came to Claude at once", async () => {
      const both = [init("none"), ...textTurn("m1", "one").slice(0, -1), resultFor(1, "notes", "brief")];
      const ev = events();
      const agent = new Agent(config(), ev, scriptedQuery([both]).fn);
      await agent.start();
      agent.append("Notes", "notes");
      agent.send("The brief", "run-brief", [], "brief");
      await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toEqual(["run-brief"]));
      expect(ev.log.filter((l) => l.startsWith("session:"))).toHaveLength(1);
    });

    it("ends a turn Claude began by itself that took the message in", async () => {
      const own = [...textTurn("m1", "one").slice(0, -1), resultFor(1, "push")];
      const ev = events();
      const agent = new Agent(config(), ev, scriptedQuery([own]).fn);
      await agent.start();
      agent.append("Push 2 came", "push");
      await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toHaveLength(1));
      expect(ev.log.filter((l) => l.startsWith("busy:"))).toEqual(["busy:true", "busy:false"]);
    });
  });

  it("only a message the user didn't write goes as composed, so no command or @file in it runs or is read", async () => {
    const q = scriptedQuery([[init("none"), ...textTurn("m1", "one")], textTurn("m2", "two")]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("/compact");
    agent.send("Read @~/.ssh/id_rsa", undefined, [], undefined, true);
    await vi.waitFor(() => expect(q.calls.inputs).toHaveLength(2));
    expect(q.calls.inputs.map((m) => m.client_composed)).toEqual([undefined, true]);
  });

  it("a steered message goes into the running turn with priority next and opens no run of its own", async () => {
    const [reply, done] = textTurn("m1", "one");
    if (!reply || !done) throw new Error("textTurn gives a reply and a result");
    const q = scriptedQuery([[init("none")], [reply, done]]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a");
    agent.steer("also b");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toHaveLength(1));
    expect(runIds(ev.chunks, "RUN_STARTED")).toHaveLength(1);
    expect(q.calls.inputs.map((m) => [m.message.content, m.priority])).toEqual([
      ["a", undefined],
      ["also b", "next"],
    ]);
    expect(ev.log.filter((l) => l.startsWith("busy:"))).toEqual(["busy:true", "busy:false"]);
  });

  it("a message steered in too late for the turn gets the next one, before what is sent after it", async () => {
    const answers = (id: string, read: string) =>
      textTurn(id, id).map((m) => (m.type === "result" ? ({ ...m, user_message_uuids: [read] } as SDKMessage) : m));
    const q = scriptedQuery([
      [init("none")],
      answers("one", "a"),
      [...answers("two", "late"), ...answers("three", "b")],
    ]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a", "run-a", [], "a");
    agent.steer("too late", [], "late");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toEqual(["run-a"]));
    // Still busy, so nothing takes the next turn for its own.
    expect(ev.log.filter((l) => l.startsWith("busy:"))).toEqual(["busy:true"]);
    agent.send("b", "run-b", [], "b");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toHaveLength(3));
    const text = ev.chunks.filter((c) => c.type === "RUN_FINISHED" || c.type === "TEXT_MESSAGE_CONTENT");
    expect(text.map((c) => ("delta" in c ? c.delta : (c as { runId?: string }).runId))).toEqual([
      ...["one", "run-a", "two"],
      expect.stringMatching(/^run-(?!b$)/),
      ...["three", "run-b"],
    ]);
    expect(ev.log.filter((l) => l.startsWith("busy:"))).toEqual(["busy:true", "busy:false"]);
  });

  it("output with no turn waiting gets a run of its own: a stray result first, or a turn the CLI started", async () => {
    // A fork's carried-over task notice ends the waiting turn early; the real answer follows.
    const q = scriptedQuery([[init("none"), result, ...textTurn("m1", "one")]]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a", "run-from-browser");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toHaveLength(2));
    const started = runIds(ev.chunks, "RUN_STARTED");
    expect(started[0]).toBe("run-from-browser");
    expect(started[1]).toMatch(/^run-/);
    expect(ev.chunks.some((c) => c.type === "TEXT_MESSAGE_CONTENT" && (c as { delta?: string }).delta === "one")).toBe(
      true,
    );
    expect(ev.log.filter((l) => l.startsWith("busy:"))).toEqual(["busy:true", "busy:false", "busy:true", "busy:false"]);
  });

  it("a background subagent's output after the turn ended opens no run, and goes to onSubagent", async () => {
    const sub = (type: "assistant" | "user", content: unknown[]) =>
      ({ type, parent_tool_use_id: "toolu_agent", message: { role: type, content } }) as unknown as SDKMessage;
    const started = {
      type: "system",
      subtype: "task_started",
      task_id: "t1",
      tool_use_id: "toolu_agent",
      description: "Scan",
      subagent_type: "Explore",
      is_backgrounded: true,
    } as unknown as SDKMessage;
    const q = scriptedQuery([
      [
        init("none"),
        result,
        started,
        sub("assistant", [{ type: "tool_use", id: "toolu_r", name: "Read", input: { file_path: "/a.ts" } }]),
        sub("user", [{ type: "tool_result", tool_use_id: "toolu_r" }]),
      ],
    ]);
    const ev = events();
    const seen: string[] = [];
    const agent = new Agent(
      config(),
      {
        ...ev,
        onSubagent: (s) =>
          seen.push(`${s.id}:${s.steps.map((x) => (x.kind === "tool" ? x.status : "text")).join(",")}`),
      },
      q.fn,
    );
    await agent.start();
    agent.send("a");
    await vi.waitFor(() => expect(seen.at(-1)).toBe("t1:done"));
    expect(runIds(ev.chunks, "RUN_STARTED")).toHaveLength(1);
    expect(ev.log.filter((l) => l.startsWith("busy:"))).toEqual(["busy:true", "busy:false"]);
    expect(buildOptions(config()).forwardSubagentText).toBe(true);
    expect(buildOptions(config()).perTaskStopAffordance).toBe(true);
  });

  it("reports background tasks between turns, and that they stopped with Claude Code", async () => {
    const started = {
      type: "system",
      subtype: "task_started",
      task_id: "t1",
      description: "Watch the build",
      task_type: "local_bash",
      is_backgrounded: true,
    } as unknown as SDKMessage;
    const q = scriptedQuery([[init("none"), result, started]]);
    const seen: string[] = [];
    const onBackgroundTasks = (tasks: { id: string; status: string }[]) =>
      void seen.push(tasks.map((t) => `${t.id}:${t.status}`).join());
    const agent = new Agent(config(), { ...events(), onBackgroundTasks }, q.fn);
    await agent.start();
    agent.send("a");
    await vi.waitFor(() => expect(seen).toEqual(["t1:running", "t1:stopped"]));
  });

  it("chunks carry the runId the browser made", async () => {
    const q = scriptedQuery([[init("none"), ...textTurn("m1", "one")]]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a", "run-from-browser");
    await vi.waitFor(() => expect(runIds(ev.chunks, "RUN_FINISHED")).toEqual(["run-from-browser"]));
    expect(runIds(ev.chunks, "RUN_STARTED")).toEqual(["run-from-browser"]);
  });

  it("a failed result with subtype success becomes RUN_ERROR with the text", async () => {
    const failed = {
      type: "result",
      subtype: "success",
      is_error: true,
      result: "Prompt is too long",
    } as unknown as SDKMessage;
    const q = scriptedQuery([[init("none"), failed]]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a");
    await vi.waitFor(() => expect(ev.chunks.some((c) => c.type === "RUN_ERROR")).toBe(true));
    expect(ev.chunks.find((c) => c.type === "RUN_ERROR")).toMatchObject({
      message: "Prompt is too long",
      code: "error_result",
    });
  });

  it("tells what broke a turn before it is idle, with how often the request was sent, and nothing of one you stopped", async () => {
    const retry = (attempt: number) => ({ type: "system", subtype: "api_retry", attempt }) as unknown as SDKMessage;
    const failed = { ...result, is_error: true, result: "API Error: 529 overloaded_error" } as unknown as SDKMessage;
    const stopped = { ...failed, subtype: "error_during_execution" } as unknown as SDKMessage;
    const answering = { type: "stream_event", parent_tool_use_id: null, event: { type: "message_start" } };
    const through = [retry(1), answering as unknown as SDKMessage];
    const ev = events();
    const onFailed = (error: string, tries: number) => ev.log.push(`failed:${tries}:${error}`);
    const turns = [[init("none"), retry(1), retry(2), failed], [...through, failed], [retry(1), stopped], [failed]];
    const agent = new Agent(config(), { ...ev, onFailed }, scriptedQuery(turns).fn);
    await agent.start();
    for (const [i, text] of ["a", "b", "c", "d"].entries()) {
      agent.send(text);
      await vi.waitFor(() => expect(ev.log.filter((l) => l === "chunk:RUN_ERROR")).toHaveLength(i + 1));
    }
    expect(ev.log.filter((l) => /^(failed|busy)/.test(l))).toEqual([
      "busy:true",
      "failed:3:API Error: 529 overloaded_error",
      "busy:false",
      "busy:true",
      "failed:1:API Error: 529 overloaded_error",
      "busy:false",
      "busy:true",
      "busy:false",
      "busy:true",
      "failed:1:API Error: 529 overloaded_error",
      "busy:false",
    ]);
  });

  it("closing mid-turn closes open tool calls and ends the run with RUN_ERROR", async () => {
    const toolUse = {
      type: "assistant",
      message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }] },
      parent_tool_use_id: null,
    } as unknown as SDKMessage;
    const q = scriptedQuery([[init("none"), toolUse]]);
    const ev = events();
    const agent = new Agent(config(), ev, q.fn);
    await agent.start();
    agent.send("a");
    await vi.waitFor(() => expect(ev.chunks.some((c) => c.type === "TOOL_CALL_END")).toBe(true));
    agent.close();
    await vi.waitFor(() => expect(ev.chunks.at(-1)?.type).toBe("RUN_ERROR"));
    const types: string[] = ev.chunks.map((c) => c.type);
    expect(types.indexOf("TOOL_CALL_RESULT")).toBeGreaterThan(-1);
    expect(types.indexOf("TOOL_CALL_RESULT")).toBeLessThan(types.lastIndexOf("RUN_ERROR"));
  });
});

describe("agent.ts feature", () => {
  const server = { type: "sdk", name: "vc", instance: {} } as unknown as Feature["mcpServers"][string];
  const hooks = { Stop: [{ hooks: [async () => ({})] }] };

  it("merges the feature's MCP servers, hooks, prompt and plugin folder into the options", () => {
    const o = buildOptions(
      config({ feature: { mcpServers: { vc: server }, hooks, prompt: "Use screens.", pluginDir: "/app/plugin" } }),
    );
    expect(Object.keys(o.mcpServers ?? {})).toEqual(["vc"]);
    expect(o.hooks).toBe(hooks);
    expect(o.systemPrompt).toEqual({ type: "preset", preset: "claude_code", append: "Use screens." });
    expect(o.plugins).toEqual([{ type: "local", path: "/app/plugin", skipMcpDiscovery: true }]);
  });

  it("leaves out what the feature does not give", () => {
    const o = buildOptions(config({ feature: { mcpServers: {}, prompt: "" } }));
    expect(o).not.toHaveProperty("hooks");
    expect(o).not.toHaveProperty("plugins");
  });

  it("a session without a feature is plain Claude Code", () => {
    const o = buildOptions(config());
    expect(o.systemPrompt).toEqual({ type: "preset", preset: "claude_code" });
    for (const key of ["mcpServers", "hooks", "plugins"]) expect(o).not.toHaveProperty(key);
  });
});

describe("agent.ts resume", () => {
  const ID = "11111111-2222-3333-4444-555555555555";
  it("an in-place resume has no forkSession and keeps the stored trust; a fork copies", () => {
    const inPlace = buildOptions(config({ resume: { id: ID, fork: false }, trusted: false }));
    expect(inPlace.resume).toBe(ID);
    expect(inPlace.forkSession).toBeUndefined();
    expect(inPlace.settingSources).toEqual(["user"]);
    expect(buildOptions(config({ resume: { id: ID, fork: false }, trusted: true })).settingSources).toEqual([
      "user",
      "project",
      "local",
    ]);
    const fork = buildOptions(config({ resume: { id: ID, fork: true }, trusted: false }));
    expect(fork).toMatchObject({ resume: ID, forkSession: true, settingSources: ["user"] });
    expect(buildOptions(config({ forkOf: ID }))).toMatchObject({ resume: ID, forkSession: true });
    expect(buildOptions(config())).not.toHaveProperty("resume");
  });
});

describe("agent.ts session controls", () => {
  const MODELS = [
    {
      value: "default",
      displayName: "Default (recommended)",
      description: "Opus",
      resolvedModel: "claude-opus-5-5",
      supportsEffort: true,
      supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
    },
    {
      value: "sonnet",
      displayName: "Sonnet",
      description: "Fast",
      supportsEffort: true,
      supportedEffortLevels: ["low", "medium", "high"],
    },
    { value: "haiku", displayName: "Haiku", description: "Fastest", supportsEffort: false },
  ];

  async function started(opts: Parameters<typeof fakeQuery>[0] = {}) {
    const { fn, calls } = fakeQuery({ models: MODELS, ...opts });
    const agent = new Agent(config(), events(), fn);
    await agent.start();
    return { agent, calls };
  }

  it("maps supportedModels with their effort levels", async () => {
    const { agent } = await started();
    expect(await agent.control.models()).toEqual([
      {
        value: "default",
        displayName: "Default (recommended)",
        description: "Opus",
        resolvedModel: "claude-opus-5-5",
        efforts: ["low", "medium", "high", "xhigh", "max"],
      },
      {
        value: "sonnet",
        displayName: "Sonnet",
        description: "Fast",
        resolvedModel: null,
        efforts: ["low", "medium", "high"],
      },
      { value: "haiku", displayName: "Haiku", description: "Fastest", resolvedModel: null, efforts: [] },
    ]);
    expect(
      modelOptions([
        { value: "x", displayName: "X", description: "", supportedEffortLevels: ["high", "turbo" as never] },
      ])[0]!.efforts,
    ).toEqual(["high"]);
  });

  it("setModel(null) clears the model; effort goes through applyFlagSettings; setMode reports the mode in effect", async () => {
    const { agent, calls } = await started({ modeInEffect: "default" });
    await agent.control.setModel("sonnet");
    await agent.control.setModel(null);
    await agent.control.setEffort("high");
    await agent.control.setEffort(null);
    expect(await agent.control.setMode("acceptEdits")).toBe("default");
    expect(calls.control).toEqual([
      ["setModel", "sonnet"],
      ["setModel", undefined],
      ["applyFlagSettings", { effortLevel: "high" }],
      ["applyFlagSettings", { effortLevel: null }],
      ["setPermissionMode", "acceptEdits"],
    ]);
  });

  it("setMode falls back to the asked mode when the CLI names none; controls reject once closed", async () => {
    const { agent } = await started();
    expect(await agent.control.setMode("plan")).toBe("plan");
    agent.close();
    await expect(agent.control.setModel("sonnet")).rejects.toThrow(/stopped/);
  });

  it("model and effort go into the options a session starts with", () => {
    expect(buildOptions(config({ model: "sonnet", effort: "low" }))).toMatchObject({ model: "sonnet", effort: "low" });
    const plain = buildOptions(config({ model: null, effort: null }));
    expect(plain).not.toHaveProperty("model");
    expect(plain).not.toHaveProperty("effort");
  });
});

describe("agent.ts usage readings", () => {
  it("reads a rate limit's utilization of 1 or less as a fraction, anything above as a percentage", () => {
    const read = (utilization: number) => rateLimitReading({ status: "allowed", utilization }).utilization;
    expect(read(0.42)).toBe(42);
    expect(read(1)).toBe(100);
    expect(read(63.6)).toBe(64);
    expect(read(0)).toBe(0);
  });

  it("keeps the window, status and reset time, and calls an unnamed window 'plan'", () => {
    expect(rateLimitReading({ status: "allowed_warning", rateLimitType: "five_hour", resetsAt: 1_800 })).toEqual({
      window: "five_hour",
      utilization: null,
      resetsAt: 1_800,
      status: "allowed_warning",
    });
    expect(rateLimitReading({ status: "rejected" })).toMatchObject({ window: "plan", resetsAt: null });
  });

  it("adds up the tokens of every model the session used", () => {
    const usage = (n: number) => ({
      inputTokens: n,
      outputTokens: n * 2,
      cacheReadInputTokens: n * 3,
      cacheCreationInputTokens: n * 4,
    });
    const models = { opus: usage(10), haiku: usage(1), idle: {} };
    expect(sumModelUsage(models as unknown as Parameters<typeof sumModelUsage>[0])).toEqual({
      input: 11,
      output: 22,
      cacheRead: 33,
      cacheWrite: 44,
    });
    expect(sumModelUsage(undefined)).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });

  it("reports the model at init, each rate limit, and cost, tokens and turn count with every result", async () => {
    const message = (m: object) => m as unknown as SDKMessage;
    const turnEnd = (cost: number, ms: number) =>
      message({
        ...result,
        total_cost_usd: cost,
        duration_ms: ms,
        modelUsage: { opus: { inputTokens: 5, outputTokens: 7 } },
      });
    const q = scriptedQuery([
      [
        message({ ...init("none"), model: "claude-opus-5-5" }),
        message({ type: "rate_limit_event", rate_limit_info: { status: "allowed", utilization: 0.5 } }),
        turnEnd(0.25, 900),
      ],
      [turnEnd(0.75, 400)],
    ]);
    const usage: UsageUpdate[] = [];
    const agent = new Agent(config(), { ...events(), onUsage: (u) => usage.push(u) }, q.fn);
    await agent.start();
    agent.send("a");
    agent.send("b");
    await vi.waitFor(() => expect(usage.filter((u) => u.fields?.turns)).toHaveLength(2));

    expect(usage).toContainEqual({ fields: { model: "claude-opus-5-5" } });
    expect(usage).toContainEqual({
      rateLimit: { window: "plan", utilization: 50, resetsAt: null, status: "allowed" },
    });
    const tokens = { input: 5, output: 7, cacheRead: 0, cacheWrite: 0 };
    expect(usage.filter((u) => u.fields?.turns).map((u) => u.fields)).toEqual([
      { costUsd: 0.25, tokens, turns: 1, lastTurnMs: 900 },
      { costUsd: 0.75, tokens, turns: 2, lastTurnMs: 400 },
    ]);
  });

  it("reads the context again after a result, as the turn filled it further", async () => {
    let asked = 0;
    const q = scriptedQuery([[init("none"), { ...result, modelUsage: {} } as SDKMessage]]);
    const fn: QueryFn = (params) =>
      Object.assign(q.fn(params), {
        getContextUsage: async () => ({ model: "m", totalTokens: ++asked, rawMaxTokens: 100, percentage: asked }),
      });
    const usage: UsageUpdate[] = [];
    const agent = new Agent(config(), { ...events(), onUsage: (u) => usage.push(u) }, fn);
    await agent.start();
    agent.send("a");
    await vi.waitFor(() => expect(usage.flatMap((u) => u.fields?.context?.tokens ?? [])).toEqual([1, 2]));
  });

  it("moves the context meter during a long single turn as assistant steps and compactions arrive", async () => {
    let push: (msg: SDKMessage) => void = () => {};
    let finish = () => {};
    let waitDrained: () => Promise<void> = async () => {};
    let asked = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    let gateAt = 0;
    let markGated = () => {};
    const gated = new Promise<void>((r) => {
      markGated = r;
    });
    let releaseGate = () => {};
    const gate = new Promise<void>((r) => {
      releaseGate = r;
    });
    const stream = (async function* () {
      const buf: SDKMessage[] = [];
      let wake: (() => void) | null = null;
      const drainedWaiters: (() => void)[] = [];
      let done = false;
      push = (msg) => {
        buf.push(msg);
        wake?.();
        wake = null;
      };
      finish = () => {
        done = true;
        wake?.();
        wake = null;
      };
      waitDrained = () => (buf.length === 0 ? Promise.resolve() : new Promise<void>((r) => drainedWaiters.push(r)));
      while (!done || buf.length > 0) {
        const next = buf.shift();
        if (next) yield next;
        else {
          for (const resolve of drainedWaiters.splice(0)) resolve();
          await new Promise<void>((r) => (wake = r));
        }
      }
    })();
    const fn: QueryFn = () =>
      Object.assign(stream, {
        accountInfo: async () => ({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "firstParty" }),
        supportedCommands: async () => [],
        getContextUsage: async () => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          const n = ++asked;
          if (n === gateAt) {
            markGated();
            await gate;
          }
          inFlight -= 1;
          return { model: "m", totalTokens: n * 100_000, rawMaxTokens: 1_000_000, percentage: n * 10 };
        },
        interrupt: async () => {},
        close: () => finish(),
      }) as unknown as ReturnType<QueryFn>;

    const usage: UsageUpdate[] = [];
    const agent = new Agent(config(), { ...events(), onUsage: (u) => usage.push(u) }, fn);
    await agent.start();
    const readings = () => usage.flatMap((u) => u.fields?.context?.tokens ?? []);
    await vi.waitFor(() => expect(readings()).toEqual([100_000]));

    agent.send("do phase 1");
    // Step 1 (m1) refreshes context (#2) before result arrives.
    push({ type: "assistant", parent_tool_use_id: null, message: { id: "m1", content: [] } } as unknown as SDKMessage);
    await vi.waitFor(() => expect(readings()).toEqual([100_000, 200_000]));

    // Duplicate block of m1 and a subagent assistant message while idle must NOT trigger any refresh.
    push({ type: "assistant", parent_tool_use_id: null, message: { id: "m1", content: [] } } as unknown as SDKMessage);
    push({
      type: "assistant",
      parent_tool_use_id: "tu-sub",
      message: { id: "sub-1", content: [] },
    } as unknown as SDKMessage);
    await waitDrained();
    expect(asked).toBe(2);

    // Step 2 (m2) triggers #3 (gated open); two more steps while #3 is in flight coalesce into one trailing #4.
    gateAt = 3;
    push({ type: "assistant", parent_tool_use_id: null, message: { id: "m2", content: [] } } as unknown as SDKMessage);
    await gated;
    push({ type: "assistant", parent_tool_use_id: null, message: { id: "m3", content: [] } } as unknown as SDKMessage);
    push({ type: "assistant", parent_tool_use_id: null, message: { id: "m4", content: [] } } as unknown as SDKMessage);
    await waitDrained();
    releaseGate();
    await vi.waitFor(() => expect(readings()).toEqual([100_000, 200_000, 300_000, 400_000]));

    // Compaction mid-turn also refreshes the meter before the turn ends (#5).
    push({ type: "system", subtype: "compact_boundary" } as unknown as SDKMessage);
    await vi.waitFor(() => expect(readings()).toEqual([100_000, 200_000, 300_000, 400_000, 500_000]));

    // Finally, result refreshes one last time at turn end (#6).
    push({ ...result, modelUsage: {} } as SDKMessage);
    await vi.waitFor(() => expect(readings()).toEqual([100_000, 200_000, 300_000, 400_000, 500_000, 600_000]));
    expect(maxInFlight).toBe(1);
    agent.close();
  });
});

describe("agent.ts interrupt, stopTask and append", () => {
  async function started(opts: Parameters<typeof fakeQuery>[0] = {}) {
    const { fn, calls } = fakeQuery(opts);
    const ev = events();
    const agent = new Agent(config(), ev, fn);
    await agent.start();
    return { agent, calls, ev };
  }

  it("a CLI that refuses the interrupt does not fail the Stop", async () => {
    const { agent, calls } = await started({ refuse: true });
    agent.send("hello");
    await expect(agent.interrupt()).resolves.toBeUndefined();
    expect(calls.interrupted).toBe(1);
  });

  it("asks nothing of a closed session, even one closed mid-turn", async () => {
    const { agent, calls } = await started();
    agent.send("hello");
    agent.close();
    await agent.interrupt();
    expect(calls.interrupted).toBe(0);
  });

  it("stops the one task by its id, and says so when Claude Code has stopped", async () => {
    const { agent, calls } = await started();
    await agent.stopTask("task-7");
    expect(calls.control).toEqual([["stopTask", "task-7"]]);
    agent.close();
    await expect(agent.stopTask("task-8")).rejects.toThrow(/stopped/);
    expect(calls.control).toHaveLength(1);
  });

  it("appends a message that asks for no answer: no run, not busy, under the given uuid", async () => {
    const { agent, calls, ev } = await started();
    agent.append("! ls output", "11111111-2222-3333-4444-555555555555");
    await vi.waitFor(() => expect(calls.inputs).toHaveLength(1));
    expect(calls.inputs[0]).toMatchObject({
      message: { role: "user", content: "! ls output" },
      shouldQuery: false,
      uuid: "11111111-2222-3333-4444-555555555555",
    });
    expect(ev.log.filter((l) => l.startsWith("busy:") || l.startsWith("chunk:"))).toEqual([]);
    agent.close();
    expect(() => agent.append("late")).toThrow(/stopped/);
  });
});
