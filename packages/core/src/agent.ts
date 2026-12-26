import { randomUUID } from "node:crypto";
import {
  type CanUseTool,
  type ModelUsage,
  type Options,
  type Query,
  type SDKMessage,
  type SDKRateLimitInfo,
  type SDKUserMessage,
  type SettingSource,
  query as sdkQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { EventType, type StreamChunk } from "@tanstack/ai";
import { type AgentSdkMessage, translateSdkStream } from "@tanstack/ai-claude-code";
import { Channel, normalizeResult, resultErrorText, STOPPED_CODE, toAgentSdk } from "./agui.js";
import { type BackgroundTask, BackgroundTaskTracker } from "./background-tasks.js";
import { assertAccount, assertSubscription } from "./env.js";
import { type Feature, featureOptions } from "./feature.js";
import {
  EFFORT_LEVELS,
  type EffortLevel,
  type ImageInput,
  type ModelOption,
  type RateLimit,
  type SlashCommandInfo,
  SUGGEST_COMMENT_TOOL,
  type SubagentInfo,
  type UsageInfo,
} from "./protocol.js";
import { READ_ONLY_OPTIONS, withoutMemory } from "./read-only.js";
import { SubagentTracker } from "./subagents.js";
import { suggestCommentServer } from "./suggest-comment.js";

/** A plain string, or image blocks followed by the text when the user pasted images. */
export function userContent(text: string, images: ImageInput[]): SDKUserMessage["message"]["content"] {
  if (!images.length) return text;
  return [
    ...images.map((i) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: i.mimeType as "image/png", data: i.data },
    })),
    ...(text ? [{ type: "text" as const, text }] : []),
  ];
}

export type QueryFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query;

export type AgentConfig = {
  claudePath: string;
  env: Record<string, string | undefined>;
  cwd: string;
  /** Session to fork from; null for a bare start. */
  forkOf: string | null;
  /** With forkOf: keep the forked conversation only up to this message uuid (a rewind). */
  resumeAt?: string | null;
  /**
   * Resume a session: in place (`fork: false`, the same session id goes on) or as a copy.
   * Takes the place of forkOf, which always forks.
   */
  resume?: { id: string; fork: boolean } | null;
  /** The user trusted this folder's project settings. */
  trusted: boolean;
  /** Read tools only, whatever `trusted`, `permissionMode`, `canUseTool` and `feature` say (`readOnlyOptionsFor`). */
  readOnly: boolean;
  /** A coordinator (decision 0071): the tools and the prompt of `feature` alone, whatever `trusted` and `permissionMode` say. */
  coordinator: boolean;
  /** null keeps the settings' defaultMode. */
  permissionMode?: Options["permissionMode"] | null;
  /** Model to start with; null or absent keeps the settings' default. */
  model?: string | null;
  /** Effort to start with; null or absent keeps the default. */
  effort?: EffortLevel | null;
  canUseTool: CanUseTool;
  /** AG-UI thread id of the app session. */
  threadId: string;
  /** Tool specs to explicitly disallow in this session (e.g. opt-in blocking of user's own MCP servers). */
  disallowedTools?: string[];
  /** The feature the session runs with (vc); null for a plain Claude Code session. */
  feature: Feature | null;
};

/** One reading from the agent: fields to overwrite, and/or one rate-limit window. */
export type UsageUpdate = { fields?: Partial<Omit<UsageInfo, "rateLimits">>; rateLimit?: RateLimit };

export type AgentEvents = {
  onReady: (sessionId: string | null) => void;
  /** One AG-UI chunk of the turn at the head of the queue. */
  onChunk: (chunk: StreamChunk) => void;
  /** Claude finished an answer in the turn at the head of the queue; the turn itself can still go on. */
  onAnswered?: () => void;
  /** An error ends the turn at the head of the queue, after `tries` requests: before `onBusy` and its last chunk say so. */
  onFailed?: (error: string, tries: number) => void;
  onSessionId: (sessionId: string) => void;
  onAuthFailed: (error: Error) => void;
  onBusy: (busy: boolean) => void;
  onExit: (error?: Error) => void;
  /** Model, context fill, cost estimate, tokens and plan limits as they become known. */
  onUsage?: (update: UsageUpdate) => void;
  /** The slash commands and skills the session offers. */
  onCommands?: (commands: SlashCommandInfo[]) => void;
  /** A subagent started, did something or ended. */
  onSubagent?: (subagent: SubagentInfo) => void;
  /** A subagent made the tool call `toolUseId` (AskerIndex). */
  onSubagentCall?: (toolUseId: string, taskId: string) => void;
  /** What runs beside the turns, and what recently ended, whenever it changes. */
  onBackgroundTasks?: (tasks: BackgroundTask[]) => void;
};

/** Whether the message says that the main thread's answer is whole, not cut and not on its way to a call. */
const endsAnswer = (msg: AgentSdkMessage): boolean =>
  msg.type === "stream_event" &&
  msg.parent_tool_use_id === null &&
  msg.event.type === "message_delta" &&
  (msg.event as { delta?: { stop_reason?: unknown } }).delta?.stop_reason === "end_turn";

/** True for a message a subagent produced: it belongs to its Agent tool call, not to a turn. */
export function isSubagentMessage(msg: SDKMessage): boolean {
  return Boolean((msg as { parent_tool_use_id?: string | null }).parent_tool_use_id);
}

/** The SDK's model list as switcher options; effort levels the app does not know are dropped. */
export function modelOptions(models: Awaited<ReturnType<Query["supportedModels"]>>): ModelOption[] {
  return models.map((m) => ({
    value: m.value,
    displayName: m.displayName,
    description: m.description,
    resolvedModel: m.resolvedModel ?? null,
    efforts:
      m.supportsEffort === false
        ? []
        : (m.supportedEffortLevels ?? []).filter((e): e is EffortLevel =>
            (EFFORT_LEVELS as readonly string[]).includes(e),
          ),
  }));
}

/** Token totals across every model the session used (main loop, subagents, compaction). */
export function sumModelUsage(modelUsage: Record<string, ModelUsage> | undefined): UsageInfo["tokens"] {
  const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const m of Object.values(modelUsage ?? {})) {
    t.input += m.inputTokens ?? 0;
    t.output += m.outputTokens ?? 0;
    t.cacheRead += m.cacheReadInputTokens ?? 0;
    t.cacheWrite += m.cacheCreationInputTokens ?? 0;
  }
  return t;
}

/**
 * A rate_limit_event as a meter reading. The SDK does not document the scale of `utilization`
 * on this event (the /usage API uses 0-100), so a value of 1 or less is read as a fraction.
 */
export function rateLimitReading(info: SDKRateLimitInfo): RateLimit {
  const u =
    typeof info.utilization === "number" ? (info.utilization <= 1 ? info.utilization * 100 : info.utilization) : null;
  return {
    window: info.rateLimitType ?? "plan",
    utilization: u === null ? null : Math.round(u),
    resetsAt: info.resetsAt ?? null,
    status: info.status,
  };
}

/**
 * Project and local settings run hooks on start, so they load only once the user trusts the folder. A past session is no
 * sign of that: it may have run with trust refused.
 */
export function settingSourcesFor(trusted: boolean): SettingSource[] {
  return trusted ? ["user", "project", "local"] : ["user"];
}

/**
 * A read-only session's options (decision 0050). It has no feature, since MoonVane's own MCP tools aren't read tools,
 * and no `canUseTool`, so nothing it may not do can become a card for the user to allow.
 */
/** The window makes `path:line` a link only when the path starts at the session's folder. */
const CITE_LINES = "When you point at code, write its path from the working folder and its line, as in src/app.ts:12.";

function readOnlyOptionsFor(cfg: AgentConfig): Options {
  return {
    pathToClaudeCodeExecutable: cfg.claudePath,
    env: withoutMemory(cfg.env),
    cwd: cfg.cwd,
    includePartialMessages: true,
    systemPrompt: { type: "preset", preset: "claude_code", append: CITE_LINES },
    ...startOptions(cfg),
    ...READ_ONLY_OPTIONS,
    mcpServers: suggestCommentServer(cfg.cwd),
    allowedTools: [...READ_ONLY_OPTIONS.allowedTools, SUGGEST_COMMENT_TOOL],
  };
}

/** A coordinator's options: none of Claude Code's tools or settings, and no `canUseTool`, so a call is allowed or refused. */
function coordinatorOptionsFor(cfg: AgentConfig): Options {
  const { mcpServers = {}, prompt = "", hooks } = cfg.feature ?? {};
  return {
    pathToClaudeCodeExecutable: cfg.claudePath,
    env: withoutMemory(cfg.env),
    cwd: cfg.cwd,
    includePartialMessages: true,
    systemPrompt: prompt,
    ...startOptions(cfg),
    ...READ_ONLY_OPTIONS,
    tools: [],
    mcpServers,
    ...(hooks ? { hooks } : {}),
    // Every tool of its own servers.
    allowedTools: Object.keys(mcpServers).map((server) => `mcp__${server}`),
  };
}

export function buildOptions(cfg: AgentConfig): Options {
  if (cfg.readOnly) return readOnlyOptionsFor(cfg);
  if (cfg.coordinator) return coordinatorOptionsFor(cfg);
  return {
    pathToClaudeCodeExecutable: cfg.claudePath,
    env: cfg.env,
    cwd: cfg.cwd,
    settingSources: settingSourcesFor(cfg.trusted),
    canUseTool: cfg.canUseTool,
    includePartialMessages: true,
    // The subagent viewer shows what subagents write, not only their tool calls.
    forwardSubagentText: true,
    // The viewer has a Stop per subagent (D5): the main Stop then spares background agents.
    perTaskStopAffordance: true,
    toolConfig: { askUserQuestion: { previewFormat: "html" } },
    systemPrompt: { type: "preset", preset: "claude_code" },
    ...startOptions(cfg),
    ...(cfg.permissionMode ? { permissionMode: cfg.permissionMode } : {}),
    ...(cfg.disallowedTools?.length ? { disallowedTools: cfg.disallowedTools } : {}),
    ...featureOptions(cfg.feature),
  };
}

/** The conversation, model and effort a session starts with. */
function startOptions(cfg: AgentConfig): Partial<Options> {
  return {
    ...resumeOptions(cfg),
    ...(cfg.model ? { model: cfg.model } : {}),
    ...(cfg.effort ? { effort: cfg.effort } : {}),
  };
}

/** resume, forkSession and resumeSessionAt: a fork copies the session, an in-place resume goes on in it. */
function resumeOptions(cfg: AgentConfig): Partial<Options> {
  const r = cfg.resume ?? (cfg.forkOf ? { id: cfg.forkOf, fork: true } : null);
  if (!r) return {};
  return {
    resume: r.id,
    ...(r.fork ? { forkSession: true } : {}),
    ...(cfg.resumeAt ? { resumeSessionAt: cfg.resumeAt } : {}),
  };
}

const stamp = (uuid?: string): { uuid?: NonNullable<SDKUserMessage["uuid"]> } =>
  uuid ? { uuid: uuid as NonNullable<SDKUserMessage["uuid"]> } : {};

/** One send() to result pair. Its messages go through their own translator, so each turn is one AG-UI run. */
type Turn = { chan: Channel<AgentSdkMessage>; uuid: string | undefined };

/** One SDK query with streaming input, fed by the composer. */
export class Agent {
  private queue: SDKUserMessage[] = [];
  private wake: (() => void) | undefined;
  private closed = false;
  private q: Query | null = null;
  private busy = false;
  /** Sent turns whose result has not arrived yet; the SDK answers them in order. */
  private turns: Turn[] = [];
  /** The ids of steered messages that no result has said Claude Code read. */
  private steered: string[] = [];
  /** The ids of appended messages that no result has said Claude Code has. */
  private appended: string[] = [];
  /** The session id Claude Code gave for appended messages alone, while a turn waits: it has nothing of the turn yet. */
  private early: string | null = null;
  /** How often Claude Code sent its newest request again. */
  private retries = 0;
  /** Turns translate one after another so their chunks never interleave. */
  private tail: Promise<void> = Promise.resolve();
  sessionId: string | null = null;
  /** The permission mode Claude Code last said it is in: approving a plan changes it too. Null until it says. */
  mode: string | null = null;
  private subagents: SubagentTracker;
  private tasks: BackgroundTaskTracker;

  constructor(
    private cfg: AgentConfig,
    private events: AgentEvents,
    private queryFn: QueryFn = sdkQuery as QueryFn,
  ) {
    this.subagents = new SubagentTracker(
      (s) => this.events.onSubagent?.(s),
      undefined,
      (call, task) => this.events.onSubagentCall?.(call, task),
    );
    this.tasks = new BackgroundTaskTracker((tasks) => this.events.onBackgroundTasks?.(tasks));
  }

  private async *input(): AsyncIterable<SDKUserMessage> {
    while (!this.closed) {
      const next = this.queue.shift();
      if (next) yield next;
      else await new Promise<void>((r) => (this.wake = r));
    }
  }

  /** Starts the child and checks billing before any message can reach the model. */
  async start(): Promise<void> {
    this.q = this.queryFn({ prompt: this.input(), options: buildOptions(this.cfg) });
    void this.pump(this.q);
    try {
      assertAccount(await this.q.accountInfo());
    } catch (e) {
      this.fail(e as Error);
      return;
    }
    this.events.onReady(this.sessionId);
    void this.refreshContext();
    void this.refreshCommands();
  }

  /** Lists the session's slash commands and skills for the composer's `/` menu. */
  private async refreshCommands(): Promise<void> {
    if (!this.q || this.closed || !this.events.onCommands) return;
    try {
      const list = await this.q.supportedCommands();
      this.events.onCommands(
        list.map((c) => ({ name: c.name, description: c.description ?? "", argumentHint: c.argumentHint ?? "" })),
      );
    } catch {
      // An older CLI or a closing session: the menu stays empty.
    }
  }

  private contextRefreshing = false;
  private contextAgain = false;
  private lastAssistantId: string | null = null;

  /** Asks the CLI how full the context window is; the cheap summary, no token-count calls. Coalesces overlapping calls. */
  private async refreshContext(): Promise<void> {
    if (!this.q || this.closed || !this.events.onUsage) return;
    if (this.contextRefreshing) {
      this.contextAgain = true;
      return;
    }
    this.contextRefreshing = true;
    try {
      do {
        this.contextAgain = false;
        const c = await this.q.getContextUsage({ detail: "summary" });
        if (this.closed) return;
        this.events.onUsage({
          fields: {
            model: c.model || null,
            context: {
              tokens: c.totalTokens,
              max: c.rawMaxTokens,
              percent: c.percentage,
              autoCompact: c.isAutoCompactEnabled ? (c.autoCompactThreshold ?? null) : null,
            },
          },
        });
      } while (this.contextAgain && !this.closed);
    } catch {
      // An older CLI or a closing session: the meter keeps its last reading.
    } finally {
      this.contextRefreshing = false;
    }
  }

  private turnsDone = 0;

  private onAssistantStep(msg: SDKMessage): void {
    if (isSubagentMessage(msg)) return;
    // Claude Code emits one assistant message per content block with the same message.id; refresh once per API step.
    const id = (msg as { message?: { id?: unknown } }).message?.id;
    const nonEmptyId = typeof id === "string" && id.length > 0 ? id : null;
    if (nonEmptyId !== null && nonEmptyId === this.lastAssistantId) return;
    if (nonEmptyId !== null) this.lastAssistantId = nonEmptyId;
    void this.refreshContext();
  }

  private onUsageMessage(msg: SDKMessage): void {
    if (!this.events.onUsage) return;
    if (msg.type === "system" && msg.subtype === "init") this.events.onUsage({ fields: { model: msg.model } });
    else if (msg.type === "system" && msg.subtype === "compact_boundary") void this.refreshContext();
    else if (msg.type === "rate_limit_event") this.events.onUsage({ rateLimit: rateLimitReading(msg.rate_limit_info) });
    else if (msg.type === "assistant") this.onAssistantStep(msg);
    else if (msg.type === "result") {
      this.events.onUsage({
        fields: {
          costUsd: msg.total_cost_usd,
          tokens: sumModelUsage(msg.modelUsage),
          turns: ++this.turnsDone,
          lastTurnMs: msg.duration_ms,
        },
      });
      void this.refreshContext();
    }
  }

  private fail(error: Error): void {
    this.queue = [];
    this.abortTurns(error);
    this.events.onAuthFailed(error);
    this.close();
  }

  private setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    this.events.onBusy(busy);
  }

  private async pump(q: Query): Promise<void> {
    try {
      for await (const msg of q) {
        if (!this.onMessage(msg)) return;
      }
      this.abortTurns(new Error("Claude Code stopped."));
      this.subagents.stopAll();
      this.tasks.stopAll();
      this.events.onExit();
    } catch (e) {
      this.abortTurns(e as Error);
      this.subagents.stopAll();
      this.tasks.stopAll();
      if (this.closed) this.events.onExit();
      else this.events.onExit(e as Error);
    }
  }

  /** Handles one message from the SDK; false when the billing guard failed the session. */
  private onMessage(msg: SDKMessage): boolean {
    if (msg.type === "system" && (msg.subtype === "init" || msg.subtype === "status")) {
      this.mode = msg.permissionMode ?? this.mode;
    }
    if (msg.type === "system" && msg.subtype === "init") {
      try {
        assertSubscription(msg);
      } catch (e) {
        this.fail(e as Error);
        return false;
      }
      this.sessionId = msg.session_id;
      this.nameSession(msg.session_id, this.appended.length > 0 && this.turns.length > 0);
    }
    if (msg.type === "system" && msg.subtype === "api_retry") this.retries = msg.attempt;
    // An answer comes in: that request went through.
    else if (msg.type === "stream_event" && !isSubagentMessage(msg)) this.retries = 0;
    this.onUsageMessage(msg);
    this.subagents.handle(msg);
    this.tasks.handle(msg);
    this.routeToTurn(msg);
    return true;
  }

  /** Whoever hears the id takes it that the conversation holds what was sent, such as a session's brief. */
  private nameSession(id: string, early: boolean): void {
    this.early = early ? id : null;
    if (!early) this.events.onSessionId(id);
  }

  /** A message of the turn itself: Claude Code has what was sent. */
  private hasTurn(msg: SDKMessage): void {
    if (this.early !== null && ["assistant", "stream_event", "result"].includes(msg.type))
      this.nameSession(this.early, false);
  }

  /**
   * Whether a result is only for messages that ask for no answer: Claude Code sends them one too, and no turn ends. One
   * that a turn of Claude's own took in is in that turn's result, which counts what the turn did.
   */
  private endsNoTurn(msg: SDKMessage): boolean {
    if (msg.type !== "result") return false;
    const read = msg.user_message_uuids ?? [];
    const only = msg.num_turns === 0 && read.length > 0 && read.every((id) => this.appended.includes(id));
    this.appended = this.appended.filter((id) => !read.includes(id));
    return only;
  }

  private routeToTurn(msg: SDKMessage): void {
    if (this.endsNoTurn(msg)) return;
    // A turn the CLI started on its own (a finished background task, a notice a fork carried over),
    // or output after a stray result closed the waiting turn: give it a run, so it shows and counts as busy.
    // A background subagent's output is not a turn: it has no result to end one.
    const opens = (msg.type === "assistant" || msg.type === "stream_event") && !isSubagentMessage(msg);
    const head = this.turns[0] ?? (opens ? this.openTurn() : undefined);
    if (!head) return;
    this.hasTurn(msg);
    if (msg.type !== "result") {
      head.chan.push(toAgentSdk(msg));
      return;
    }
    if (msg.is_error && msg.subtype !== STOPPED_CODE)
      this.events.onFailed?.(resultErrorText(msg) || msg.subtype, this.retries + 1);
    this.retries = 0;
    // Claude Code takes a message sent during a turn into that turn, whose result is then the only one both get.
    const read = msg.user_message_uuids;
    const ends = (t: Turn) => t === head || (t.uuid !== undefined && read?.includes(t.uuid));
    for (const turn of this.turns.filter(ends)) {
      turn.chan.push(toAgentSdk(normalizeResult(msg)));
      turn.chan.end();
    }
    this.turns = this.turns.filter((t) => !ends(t));
    // A message steered in too late for the turn gets one of its own next, before anything sent from here on.
    this.steered = read ? this.steered.filter((id) => !read.includes(id)) : [];
    if (this.steered[0] !== undefined && this.turns.length === 0) this.openTurn(undefined, this.steered[0]);
    this.setBusy(read !== undefined && this.turns.length > 0);
  }

  /** Ends every open turn with an error: the translator closes its tool calls, then we send RUN_ERROR. */
  private abortTurns(error: Error): void {
    const open = this.turns;
    this.turns = [];
    for (const t of open) t.chan.fail(error);
  }

  /** Queues a turn for the next result and starts translating it; busy until that result. */
  private openTurn(runId?: string, uuid?: string): Turn {
    const turn: Turn = { chan: new Channel<AgentSdkMessage>(), uuid };
    this.turns.push(turn);
    this.runTurn(turn, runId ?? `run-${randomUUID()}`);
    this.setBusy(true);
    return turn;
  }

  private runTurn(turn: Turn, runId: string): void {
    const onSdkMessage = (msg: AgentSdkMessage) => {
      if (endsAnswer(msg)) this.events.onAnswered?.();
    };
    const ctx = { model: "claude", runId, threadId: this.cfg.threadId, genId: () => randomUUID(), onSdkMessage };
    this.tail = this.tail.then(async () => {
      try {
        for await (const chunk of translateSdkStream(turn.chan, ctx)) this.events.onChunk(chunk as StreamChunk);
      } catch (e) {
        const message = (e as Error).message;
        this.events.onChunk({
          type: EventType.RUN_ERROR,
          runId,
          message,
          code: "agent_stopped",
          error: { message, code: "agent_stopped" },
          timestamp: Date.now(),
        } as StreamChunk);
      }
    });
  }

  /**
   * `runId` is the id the browser made for this turn; without one the server makes its own.
   * `uuid` becomes the message's id in the stored session, so a rewind can find it there.
   * `composed`: the user didn't write the text, so Claude Code runs no `/command` in it and attaches no `@file`.
   */
  send(text: string, runId?: string, images: ImageInput[] = [], uuid?: string, composed = false): void {
    if (this.closed) throw new Error("the agent has stopped");
    this.openTurn(runId, uuid);
    this.queue.push({
      type: "user",
      message: { role: "user", content: userContent(text, images) },
      parent_tool_use_id: null,
      ...(composed ? { client_composed: true as const } : {}),
      ...stamp(uuid),
    });
    this.setBusy(true);
    this.wake?.();
  }

  /**
   * Sends a user message into the running turn: Claude Code reads it at its next step, as it does a message typed
   * mid-turn, so it opens no run of its own. Should the turn end first, `routeToTurn` gives it a run.
   */
  steer(text: string, images: ImageInput[] = [], uuid?: string): void {
    if (this.closed) throw new Error("the agent has stopped");
    if (uuid) this.steered.push(uuid);
    this.queue.push({
      type: "user",
      message: { role: "user", content: userContent(text, images) },
      parent_tool_use_id: null,
      priority: "next",
      ...stamp(uuid),
    });
    this.wake?.();
  }

  /** Adds a user message to the conversation without starting a turn: Claude reads it with the next prompt. */
  append(text: string, uuid?: string): void {
    if (this.closed) throw new Error("the agent has stopped");
    if (uuid) this.appended.push(uuid);
    this.queue.push({
      type: "user",
      message: { role: "user", content: text },
      parent_tool_use_id: null,
      shouldQuery: false,
      ...stamp(uuid),
    });
    this.wake?.();
  }

  /** Interrupts the running turn. With none it asks nothing: a CLI that hasn't finished starting never answers. */
  async interrupt(): Promise<void> {
    if (this.q && !this.closed && this.busy) await this.q.interrupt().catch(() => undefined);
  }

  /** Stops one subagent (its task id), not the turn; it ends with a task_notification of status stopped. */
  async stopTask(taskId: string): Promise<void> {
    await this.live().stopTask(taskId);
  }

  private live(): Query {
    if (!this.q || this.closed) throw new Error("Claude Code has stopped.");
    return this.q;
  }

  /** The switcher's controls over the running query. Each rejects when the SDK refuses. */
  readonly control = {
    /** null goes back to the default model. */
    setModel: async (model: string | null): Promise<void> => {
      await this.live().setModel(model ?? undefined);
    },
    /** Resolves with the mode now in effect, which may differ from the one asked for. */
    setMode: async (mode: NonNullable<Options["permissionMode"]>): Promise<string> => {
      const r = await this.live().setPermissionMode(mode);
      this.mode = r?.mode ?? mode;
      return this.mode;
    },
    /** Effort has no setter on Query: it goes through the session's flag settings. null clears it. */
    setEffort: async (effort: EffortLevel | null): Promise<void> => {
      await this.live().applyFlagSettings({ effortLevel: effort });
    },
    models: async (): Promise<ModelOption[]> => modelOptions(await this.live().supportedModels()),
  };

  /** Ends input and kills the SDK child. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.wake?.();
    this.q?.close();
  }

  get isClosed(): boolean {
    return this.closed;
  }
}
