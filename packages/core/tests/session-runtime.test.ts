import { describe, expect, it, vi } from "vitest";
import { CardBroker } from "../src/cards.js";
import { EMPTY_USAGE, type ModelOption, type SubagentInfo } from "../src/protocol.js";
import {
  AGENT_STOPPED,
  AgentStatus,
  type AgentStatusMsg,
  type ErrorMsg,
  isRestorable,
  MAX_SUBAGENT_NOTE,
  NOTE_PINS_CAP,
  PENDING_POLICY,
  type PendingEvent,
  replyError,
  type SessionAgent,
  type SessionControl,
  type SettingsBroadcastMsg,
  SettingsController,
  SubagentController,
  type SubagentEvent,
  type SubagentReplyMsg,
  settle,
  subagentNoteText,
} from "../src/session-runtime.js";

const makeSubagent = (over: Partial<SubagentInfo> = {}): SubagentInfo => ({
  id: "task-1",
  toolUseId: "call-1",
  parentId: null,
  description: "Find auth code",
  agentType: "Explore",
  prompt: null,
  status: "running",
  background: false,
  startedAt: 100,
  endedAt: null,
  tokens: null,
  toolUses: 1,
  summary: null,
  result: null,
  steps: [
    { kind: "text", text: "Line one\nLine two" },
    { kind: "tool", id: "t1", name: "Grep", detail: "auth\n  login", status: "done" },
  ],
  droppedSteps: 3,
  ...over,
});

const makeAgent = (over: Partial<SessionAgent> = {}): SessionAgent => ({
  send: () => {},
  interrupt: async () => {},
  close: () => {},
  sessionId: "s1",
  isClosed: false,
  ...over,
});

describe("AgentStatus", () => {
  it("starts with clean defaults and reflects auth, project settings, commands, subagents and usage in hello()", () => {
    const sent: AgentStatusMsg[] = [];
    const status = new AgentStatus((m) => void sent.push(m));

    expect(status.hello()).toEqual({
      auth: "starting",
      projectSettings: null,
      usage: EMPTY_USAGE,
      commands: [],
      subagents: [],
    });

    status.setAuth("failed", "token expired");
    expect(status.auth).toBe("failed");
    expect(status.hello().authError).toBe("token expired");
    expect(sent.at(-1)).toEqual({ type: "auth", auth: "failed", error: "token expired" });

    // Switching away from "failed" clears authError even if an error string is passed.
    status.setAuth("subscription", "stale");
    expect(status.hello().authError).toBeUndefined();
    expect(sent.at(-1)).toEqual({ type: "auth", auth: "subscription" });

    status.setProjectSettings(true);
    expect(status.hello().projectSettings).toBe(true);
    expect(sent.at(-1)).toEqual({ type: "project-settings", loaded: true });

    const commands = [{ name: "review", description: "Review diff", argumentHint: "[branch]" }];
    status.setCommands(commands);
    expect(status.hello().commands).toEqual(commands);
    expect(sent.at(-1)).toEqual({ type: "commands", commands });

    const s1 = makeSubagent({ id: "a" });
    const s2 = makeSubagent({ id: "b", description: "Run tests" });
    const s1Updated = makeSubagent({ id: "a", status: "completed" });
    status.updateSubagent(s1);
    status.updateSubagent(s2);
    status.updateSubagent(s1Updated);
    expect(status.subagent("a")?.status).toBe("completed");
    expect(status.subagent("missing")).toBeUndefined();
    expect(status.hello().subagents.map((s) => [s.id, s.status])).toEqual([
      ["a", "completed"],
      ["b", "running"],
    ]);
  });

  it("merges partial usage updates and replaces matching rate-limit windows", () => {
    const sent: AgentStatusMsg[] = [];
    const status = new AgentStatus((m) => void sent.push(m));

    status.updateUsage({
      fields: { model: "claude-sonnet-4-6", costUsd: 0.12, turns: 1 },
      rateLimit: { window: "five_hour", utilization: 0.25, resetsAt: 1000, status: "allowed" },
    });
    status.updateUsage({
      fields: { costUsd: 0.24, turns: 2 },
      rateLimit: { window: "seven_day", utilization: 0.1, resetsAt: 2000, status: "allowed" },
    });
    status.updateUsage({
      rateLimit: { window: "five_hour", utilization: 0.5, resetsAt: 1000, status: "allowed_warning" },
    });

    expect(status.usage).toMatchObject({
      model: "claude-sonnet-4-6",
      costUsd: 0.24,
      turns: 2,
      rateLimits: [
        { window: "seven_day", utilization: 0.1, resetsAt: 2000, status: "allowed" },
        { window: "five_hour", utilization: 0.5, resetsAt: 1000, status: "allowed_warning" },
      ],
    });
    expect(sent.at(-1)).toEqual({ type: "usage", usage: status.usage });
  });
});

describe("pending-work", () => {
  it.each<[PendingEvent, boolean]>([
    ["tab-lost", true],
    ["switch", true],
    ["stopped", true],
    ["interrupt", false],
    ["back-to-cli", false],
  ])("policy %s has restorable=%s", (event, restorable) => {
    expect(PENDING_POLICY[event].restorable).toBe(restorable);
    expect(isRestorable(event)).toBe(restorable);
  });

  it("returns false from isRestorable for non-policy or undefined reasons", () => {
    expect(isRestorable(undefined)).toBe(false);
    expect(isRestorable("caller-gone")).toBe(false);
    expect(isRestorable("subagent-ended")).toBe(false);
    expect(isRestorable("unknown")).toBe(false);
  });

  it("settle cancels cards and screens using the event policy and returns counts", () => {
    const calls: unknown[] = [];
    const result = settle(
      "interrupt",
      { cancelAll: (reason) => (calls.push(["cards", reason]), 3) },
      { cancel: (reason, opts) => (calls.push(["screens", reason, opts]), 1) },
    );

    expect(result).toEqual({ denied: 3, cancelled: 1 });
    expect(calls[0]).toEqual(["cards", "The user stopped the turn."]);
    expect(calls[1]).toEqual(["screens", "interrupt", PENDING_POLICY.interrupt.screens]);
    expect(PENDING_POLICY.interrupt.screens.keepDetached).toBe(true);
    expect(PENDING_POLICY.interrupt.screens.only?.({ kind: "main" })).toBe(true);
    expect(PENDING_POLICY.interrupt.screens.only?.({ kind: "subagent", id: "s1" })).toBe(false);
  });
});

describe("hub-core helpers", () => {
  it("replyError formats Error instances and non-Error values as error messages", () => {
    const sent: ErrorMsg[] = [];
    const client = { send: (m: ErrorMsg) => void sent.push(m) };

    replyError(client, new Error("boom"));
    replyError(client, "raw failure");

    expect(sent).toEqual([
      { type: "error", message: "boom" },
      { type: "error", message: "raw failure" },
    ]);
    expect(AGENT_STOPPED).toContain("Claude Code has stopped");
  });
});

describe("SubagentController", () => {
  it("formats subagentNoteText with sorted unique pins, whitespace normalization, cap and status guidance", () => {
    const text = subagentNoteText(makeSubagent({ name: "auth-finder" }), " Check OAuth ", [4, 3, 4, 99]);
    expect(text).toBe(
      [
        "About subagent Explore · Find auth code (task task-1, name auth-finder): Check OAuth",
        "",
        "The steps the user pinned:",
        "",
        "> Line one\n> Line two\n\n> Grep · auth login (done)",
        "",
        'The user cannot reach the subagent directly. If it should hear this, pass it on with SendMessage (to: "auth-finder"); otherwise act on it yourself.',
      ].join("\n"),
    );

    expect(subagentNoteText(makeSubagent({ agentType: null, description: "" }), "hi", [])).toContain(
      "About subagent Subagent (task task-1): hi",
    );
    expect(subagentNoteText(makeSubagent({ status: "completed" }), "hi", [])).toContain(
      "The subagent has finished; act on this yourself.",
    );
    expect(subagentNoteText(makeSubagent({ status: "failed" }), "hi", [])).toContain(
      "The subagent has failed; act on this yourself.",
    );

    const bigStep = { kind: "text" as const, text: "x".repeat(3000) };
    const capped = subagentNoteText(makeSubagent({ steps: [bigStep, bigStep], droppedSteps: 0 }), "hi", [0, 1]);
    expect(capped).toContain(`(1 more pinned step left out: over ${NOTE_PINS_CAP} characters.)`);
  });

  it("stops a running subagent, cancels only its cards via CardBroker, and handles stop errors", async () => {
    const events: SubagentEvent[] = [];
    const stopped: string[] = [];
    const replies: SubagentReplyMsg[] = [];
    const client = { send: (m: SubagentReplyMsg) => void replies.push(m) };

    const cards = new CardBroker({ onCard: () => {}, onClosed: () => {} }, new Set(), "/repo");
    const signal = new AbortController().signal;
    const subagentCard = cards.canUseTool("Bash", { command: "ls" }, {
      signal,
      toolUseID: "c1",
      agentID: "task-1",
    } as never);
    void cards.canUseTool("Bash", { command: "pwd" }, { signal, toolUseID: "c2" } as never);

    let currentAgent: SessionAgent | null = makeAgent({
      stopTask: async (id) => {
        stopped.push(id);
      },
    });
    const subagents = new Map<string, SubagentInfo>([
      ["task-1", makeSubagent({ id: "task-1", background: true })],
      ["done-1", makeSubagent({ id: "done-1", status: "completed" })],
    ]);

    const ctl = new SubagentController(
      {
        agent: () => currentAgent,
        submit: () => {},
        appendEvent: (e) => void events.push(e),
      },
      (id) => subagents.get(id),
      cards,
    );

    ctl.handle(client, { type: "stop-subagent", id: "missing" });
    expect(replies.pop()).toEqual({ type: "error", message: "No such subagent." });

    // Already completed: no-op, no error.
    ctl.handle(client, { type: "stop-subagent", id: "done-1" });
    expect(replies).toEqual([]);
    expect(stopped).toEqual([]);

    // Successful stop cancels only task-1's pending card.
    ctl.handle(client, { type: "stop-subagent", id: "task-1" });
    expect(await subagentCard).toEqual({ behavior: "deny", message: "The subagent was stopped." });
    expect(stopped).toEqual(["task-1"]);
    expect(cards.cards()).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "subagent-stop", background: true });

    // Agent without stopTask capability.
    currentAgent = makeAgent();
    ctl.handle(client, { type: "stop-subagent", id: "task-1" });
    expect(replies.pop()).toEqual({ type: "error", message: "This session cannot stop one subagent." });

    // Closed agent.
    currentAgent = makeAgent({ isClosed: true, stopTask: async () => {} });
    ctl.handle(client, { type: "stop-subagent", id: "task-1" });
    expect(replies.pop()).toEqual({ type: "error", message: AGENT_STOPPED });

    // Rejecting stopTask reports a wrapped error.
    currentAgent = makeAgent({
      stopTask: async () => {
        throw new Error("rpc failed");
      },
    });
    ctl.handle(client, { type: "stop-subagent", id: "task-1" });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies.pop()).toEqual({ type: "error", message: "Could not stop the subagent: rpc failed" });
  });

  it("validates note message caps, pin filtering/limits, agent state and submits formatted notes", () => {
    const submitted: string[] = [];
    const events: SubagentEvent[] = [];
    const replies: SubagentReplyMsg[] = [];
    const client = { send: (m: SubagentReplyMsg) => void replies.push(m) };

    let currentAgent: SessionAgent | null = null;
    const subagents = new Map<string, SubagentInfo>([["task-1", makeSubagent()]]);
    const ctl = new SubagentController(
      {
        agent: () => currentAgent,
        submit: (text) => void submitted.push(text),
        appendEvent: (e) => void events.push(e),
      },
      (id) => subagents.get(id),
      { cancelAgent: () => {} },
    );

    ctl.handle(client, { type: "subagent-note", id: "missing", text: "hi" });
    expect(replies.pop()).toEqual({ type: "error", message: "No such subagent." });

    ctl.handle(client, { type: "subagent-note", id: "task-1", text: "   " });
    expect(replies.pop()).toEqual({ type: "error", message: "message is empty" });

    ctl.handle(client, { type: "subagent-note", id: "task-1", text: "a".repeat(MAX_SUBAGENT_NOTE + 1) });
    expect(replies.pop()).toEqual({
      type: "error",
      message: `message is longer than ${MAX_SUBAGENT_NOTE} characters`,
    });

    ctl.handle(client, { type: "subagent-note", id: "task-1", text: "hi" });
    expect(replies.pop()).toEqual({ type: "error", message: "Wait for Claude Code to start, then send." });

    currentAgent = makeAgent({ isClosed: true });
    ctl.handle(client, { type: "subagent-note", id: "task-1", text: "hi" });
    expect(replies.pop()).toEqual({ type: "error", message: AGENT_STOPPED });

    currentAgent = makeAgent();
    const manyPins = [-1, 1.5, ...Array.from({ length: 60 }, (_, i) => i)];
    ctl.handle(client, { type: "subagent-note", id: "task-1", text: "Focus on auth", pins: manyPins });

    expect(replies.pop()).toEqual({ type: "subagent-note-sent", id: "task-1" });
    expect(submitted).toHaveLength(1);
    expect(submitted[0]).toContain("About subagent Explore · Find auth code (task task-1): Focus on auth");
    expect(submitted[0]).toContain("> Grep · auth login (done)");
    expect(events.at(-1)).toMatchObject({ type: "subagent-note", chars: 13, pins: 50 });
  });
});

describe("SettingsController", () => {
  const models: ModelOption[] = [
    {
      value: "sonnet",
      displayName: "Sonnet",
      description: "Fast",
      resolvedModel: "claude-sonnet-4-6",
      efforts: ["low", "medium"],
    },
    {
      value: "opus",
      displayName: "Opus",
      description: "Deep",
      resolvedModel: "claude-opus-4-6",
      efforts: ["low", "medium", "high", "max"],
    },
  ];

  function createHarness(
    controlOver: Partial<SessionControl> = {},
    opts: {
      initial?: { model?: string | null; effort?: "low" | "medium" | "high" | null; mode?: string | null };
      usageModel?: string | null;
    } = {},
  ) {
    const broadcasts: SettingsBroadcastMsg[] = [];
    const errors: ErrorMsg[] = [];
    const client = { send: (m: ErrorMsg) => void errors.push(m) };
    const control: SessionControl = {
      setModel: vi.fn(async () => {}),
      setMode: vi.fn(async (m) => m),
      setEffort: vi.fn(async () => {}),
      models: vi.fn(async () => models),
      ...controlOver,
    };
    let agent: SessionAgent | null = makeAgent({ control });
    let usageModel: string | null = opts.usageModel ?? null;
    const ctl = new SettingsController(
      {
        agent: () => agent,
        broadcast: (m) => void broadcasts.push(m),
        usageModel: () => usageModel,
      },
      opts.initial,
    );
    return {
      ctl,
      control,
      client,
      broadcasts,
      errors,
      getAgent: () => agent,
      setAgent: (next: SessionAgent | null) => {
        agent = next;
      },
      setUsageModel: (m: string | null) => {
        usageModel = m;
      },
    };
  }

  it("loads models once, ignores stale agent loads, and switches model, mode and effort", async () => {
    const h = createHarness({}, { initial: { mode: "plan" }, usageModel: "claude-sonnet-4-6" });
    expect(h.ctl.current()).toEqual({ model: null, effort: null, mode: "plan", models: [], readOnly: false });

    const firstAgent = h.getAgent()!;
    expect(await h.ctl.loadModels(firstAgent)).toEqual(models);
    // Second call uses cache without hitting control.models again.
    expect(await h.ctl.loadModels(firstAgent)).toEqual(models);
    expect(h.control.models).toHaveBeenCalledTimes(1);
    expect(h.broadcasts.at(-1)?.settings.models).toEqual(models);

    // Default model resolves via usageModel ("claude-sonnet-4-6"), which allows low/medium but not max.
    await h.ctl.change(h.client, { type: "set-effort", effort: "max" });
    expect(h.errors.pop()?.message).toBe("This model does not take effort max (it takes low, medium).");

    await h.ctl.change(h.client, { type: "set-effort", effort: "medium" });
    expect(h.ctl.current().effort).toBe("medium");

    await h.ctl.change(h.client, { type: "set-model", model: "opus" });
    expect(h.ctl.current().model).toBe("opus");

    await h.ctl.change(h.client, { type: "set-effort", effort: "max" });
    expect(h.ctl.current().effort).toBe("max");

    await h.ctl.change(h.client, { type: "set-mode", mode: "acceptEdits" });
    expect(h.ctl.current().mode).toBe("acceptEdits");

    // Resetting back to default (null) is allowed.
    await h.ctl.change(h.client, { type: "set-model", model: null });
    await h.ctl.change(h.client, { type: "set-effort", effort: null });
    expect(h.ctl.current()).toMatchObject({ model: null, effort: null, mode: "acceptEdits" });
    expect(h.errors).toEqual([]);
  });

  it("rejects invalid inputs, missing/closed agents, and keeps concurrent successful changes intact on refusal", async () => {
    let failModel: (err: Error) => void = () => {};
    const h = createHarness(
      {
        setModel: () => new Promise<void>((_ok, fail) => void (failModel = fail)),
        setMode: async (m) => m,
      },
      { initial: { mode: "plan" } },
    );

    // Invalid model / mode / effort.
    await h.ctl.change(h.client, { type: "set-model", model: "nonexistent" });
    expect(h.errors.pop()?.message).toBe("Unknown model: nonexistent");

    await h.ctl.change(h.client, { type: "set-mode", mode: "bypassPermissions" });
    expect(h.errors.pop()?.message).toContain("mode must be one of:");

    await h.ctl.change(h.client, { type: "set-effort", effort: "turbo" });
    expect(h.errors.pop()?.message).toContain("effort must be one of:");

    // Concurrent refusal: set-mode lands while set-model is pending, then set-model fails.
    const pendingModel = h.ctl.change(h.client, { type: "set-model", model: "sonnet" });
    await new Promise((r) => setTimeout(r, 0));
    await h.ctl.change(h.client, { type: "set-mode", mode: "auto" });
    failModel(new Error("plan limit"));
    await pendingModel;

    expect(h.ctl.current()).toMatchObject({ model: null, mode: "auto" });
    expect(h.errors.pop()).toEqual({ type: "error", message: "plan limit" });

    // Closed agent and missing agent.
    h.setAgent(makeAgent({ control: h.control, isClosed: true }));
    await h.ctl.change(h.client, { type: "set-mode", mode: "default" });
    expect(h.errors.pop()).toEqual({ type: "error", message: AGENT_STOPPED });

    h.setAgent(null);
    await h.ctl.change(h.client, { type: "set-mode", mode: "default" });
    expect(h.errors.pop()).toEqual({ type: "error", message: "Wait for Claude Code to start." });
  });

  it("does not overwrite models when the agent changes before loadModels resolves", async () => {
    let resolveModels: (m: ModelOption[]) => void = () => {};
    const h = createHarness({
      models: () => new Promise<ModelOption[]>((resolve) => void (resolveModels = resolve)),
    });
    const oldAgent = h.getAgent()!;
    const loading = h.ctl.loadModels(oldAgent);
    h.setAgent(makeAgent());
    resolveModels(models);
    expect(await loading).toEqual(models);
    expect(h.ctl.current().models).toEqual([]);
    expect(h.broadcasts).toEqual([]);
  });
});
