// MoonVane's native session host process (utilityProcess entrypoint).
// Supports `--pool` for multiplexed sessions over transferred MessagePorts, or standalone single-session mode.

import {
  createSdkMcpServer,
  forkSession,
  type Options,
  type SessionMessage,
  type SyncHookJSONOutput,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import type { UIMessage } from "@tanstack/ai";
import { Agent, type AgentConfig } from "../agent.js";
import { coordinatorFeature, STARTED_PROMPT, startedTools } from "../coordinator.js";
import { sessionCwd } from "../cwd.js";
import { buildSdkEnv, claudePath, loadToken } from "../env.js";
import type { Feature } from "../feature.js";
import { folderSettings, trustFingerprint, worktreeFingerprint } from "../folder-settings.js";
import {
  historyMessages,
  lastModel,
  promptText,
  rewindPoint,
  sessionTitle,
  storedMessages,
  toUIMessages,
} from "../history.js";
import { currentSessionContext, installStopHandlers, runInSessionContext, type SessionContext } from "../lifecycle.js";
import { type HostPort, runPool, type SessionRunOpts, trackTabPorts } from "../pool.js";
import {
  type ContextMsg,
  type HostMsg,
  PERMISSION_MODES,
  type PermissionMode,
  type PhaseDoneReplyMsg,
  SAID_FLAG,
} from "../protocol.js";
import { keepSaid, keepSaidOfCopy, unattributed } from "../said.js";
import { askBeforeSending } from "../sends.js";
import { createSurfaceFeature } from "../surfaces/feature.js";
import {
  appendShownBefore,
  appendStage,
  appendSurfaceRecord,
  readShownSurfaces,
  readStage,
} from "../surfaces/history-store.js";
import { readSurfaceKit } from "../surfaces/kit.js";
import { nextSession } from "../switch.js";
import { connectHostPort, isRemembered, rememberedTrustOf } from "./host-port.js";
import { SessionHub } from "./hub.js";
import { isMarkedReadOnly, markReadOnly } from "./read-only-mark.js";

type ParsedArgs = {
  permissionMode: PermissionMode | null;
  model: string | null;
  resume: string | null;
  fork: string | null;
  readOnly: boolean;
  coordinator: boolean;
  startedByCoordinator: boolean;
  codeDrawings: boolean;
  /** The repository whose worktree MoonVane made the folder as; null for any other folder. */
  worktreeOf: string | null;
};

function takeFlagValue(
  argv: readonly string[],
  idx: number,
  eqVal: string | undefined,
): { value: string; next: number } {
  if (eqVal !== undefined) return { value: eqVal, next: idx };
  return { value: argv[idx + 1] ?? "", next: idx + 1 };
}

function applyHostFlag(flag: string, value: string, out: ParsedArgs): void {
  if (flag === "--permission-mode" && (PERMISSION_MODES as readonly string[]).includes(value)) {
    out.permissionMode = value as PermissionMode;
  } else if (flag === "--model" && value) {
    out.model = value;
  } else if (flag === "--resume" && value) {
    out.resume = value;
  } else if (flag === "--fork" && value) {
    out.fork = value;
  } else if (flag === "--worktree-of" && value) {
    out.worktreeOf = value;
  }
}

/**
 * Whether `flag` is there, looked for anywhere, so a flag before it that lost its value can't take it and hand out write
 * tools; in any form, since `--read-only=…` ignored would do the same.
 */
const hasFlag = (argv: readonly string[], flag: string) => argv.some((arg) => arg.split("=")[0] === flag);

const VALUE_FLAGS = new Set(["--permission-mode", "--model", "--resume", "--fork", "--worktree-of"]);

function parseHostArgs(argv: readonly string[]): ParsedArgs {
  const out: ParsedArgs = {
    permissionMode: null,
    model: null,
    resume: null,
    fork: null,
    readOnly: hasFlag(argv, "--read-only"),
    coordinator: hasFlag(argv, "--coordinator"),
    startedByCoordinator: hasFlag(argv, "--started-by-coordinator"),
    codeDrawings: hasFlag(argv, "--code-drawings"),
    worktreeOf: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i] ?? "";
    const eq = raw.indexOf("=");
    const flag = eq >= 0 ? raw.slice(0, eq) : raw;
    if (!VALUE_FLAGS.has(flag)) continue;
    const taken = takeFlagValue(argv, i, eq >= 0 ? raw.slice(eq + 1) : undefined);
    i = taken.next;
    applyHostFlag(flag, taken.value, out);
  }
  return out;
}

/** How long PreCompact may wait for the user to choose Hand off or Compact, matching ASK_SECONDS. */
const COMPACT_PAUSE_SECONDS = 7 * 24 * 60 * 60;

function createCompactHold(ask: (signal: AbortSignal) => Promise<boolean | null>) {
  let inPlan = false;
  let asking: AbortController | null = null;
  const close = (reason?: string) => {
    asking?.abort(reason);
    asking = null;
  };
  return {
    plan: () => {
      inPlan = true;
    },
    reset: (reason?: string) => {
      close(reason);
    },
    before: async (trigger: "manual" | "auto", hookSignal?: AbortSignal): Promise<SyncHookJSONOutput> => {
      if (trigger !== "auto" || !inPlan || hookSignal?.aborted) return {};
      close();
      const ac = new AbortController();
      asking = ac;
      const onHookAbort = () => ac.abort("Turn stopped");
      hookSignal?.addEventListener("abort", onHookAbort, { once: true });
      try {
        const choice = await ask(ac.signal);
        if (ac.signal.aborted || choice === true) return {};
        if (choice === null) {
          return {
            decision: "block",
            continue: false,
            stopReason: "Turn stopped before compact",
            reason: "The turn was interrupted while paused before compacting.",
          };
        }
        return {
          decision: "block",
          continue: false,
          stopReason: "Handing off to a fresh session",
          reason: "The user chose to hand off to a fresh session instead of compacting.",
        };
      } finally {
        hookSignal?.removeEventListener("abort", onHookAbort);
        if (asking === ac) asking = null;
      }
    },
    after: (trigger: "manual" | "auto") =>
      close(trigger === "manual" ? "Compacted manually" : "Claude Code compacted by itself"),
  };
}

type PhaseDoneResult = { isError?: true; content: { type: "text"; text: string }[] };

const PHASE_DONE_OK: PhaseDoneResult = { content: [{ type: "text", text: "Phase completion noted by MoonVane." }] };
/** Safety cap so a missing reply from main can never wedge Claude's phase_done tool forever. */
const PHASE_DONE_TIMEOUT_MS = 15_000;

/** Formats main's refusal of an early `phase_done` call, naming the checkboxes still open in the plan file. */
function phaseDoneRefusal(reply: Extract<PhaseDoneReplyMsg, { ok: false }>): PhaseDoneResult {
  const label = reply.name ? `Phase ${reply.phase} (${reply.name})` : `Phase ${reply.phase}`;
  const items = reply.open.map((step) => `- ${step}`).join("\n");
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: `${label} isn't done yet — these checkboxes in ${reply.file} are still open:\n${items}\nFinish and tick them in ${reply.file} before calling phase_done.`,
      },
    ],
  };
}

/** Coordinates `phase_done` with main when the session runs a plan, so open checkboxes are refused before advancing. */
function createPhaseDoneCheck(post: (msg: HostMsg) => void) {
  let inPlan = false;
  let nextAsk = 1;
  const pending = new Map<
    number,
    { resolve: (reply: PhaseDoneReplyMsg) => void; timer: ReturnType<typeof setTimeout> }
  >();
  const settle = (ask: number, reply: PhaseDoneReplyMsg) => {
    const entry = pending.get(ask);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(ask);
    entry.resolve(reply);
  };
  return {
    plan: () => {
      inPlan = true;
    },
    answer: (reply: PhaseDoneReplyMsg) => settle(reply.ask, reply),
    reset: () => {
      for (const ask of [...pending.keys()]) settle(ask, { type: "phase-done-reply", ask, ok: true });
    },
    check: async (): Promise<PhaseDoneResult> => {
      if (!inPlan) {
        post({ type: "phase-done" });
        return PHASE_DONE_OK;
      }
      const ask = nextAsk++;
      const reply = await new Promise<PhaseDoneReplyMsg>((resolve) => {
        const timer = setTimeout(() => settle(ask, { type: "phase-done-reply", ask, ok: true }), PHASE_DONE_TIMEOUT_MS);
        timer.unref();
        pending.set(ask, { resolve, timer });
        try {
          post({ type: "phase-done", ask });
        } catch {
          settle(ask, { type: "phase-done-reply", ask, ok: true });
        }
      });
      return reply.ok ? PHASE_DONE_OK : phaseDoneRefusal(reply);
    },
  };
}

/** When Claude calls work_done. Its result asks nothing of Claude, so it never commits or pushes for the mark's sake. */
const WORK_DONE_PROMPT = `## When the work is finished
MoonVane marks a session done once you say its work is finished. Call \`work_done\` when everything the user asked for in this session is done and checked, and nothing is left to do, to ask or to wait for. Call it once, as the last thing in the turn, before your closing words. Don't call it after only answering a question or making a plan, for one phase of a plan with more to go (that is \`phase_done\`), or while something is unfinished or failing. It doesn't ask you to commit or push: do that only when the user wants it. Don't mention the call to the user.`;

function buildCombinedFeature(
  surfaceFeature: Feature,
  onPhaseDone: () => Promise<PhaseDoneResult>,
  onWorkDone: () => void,
  compact: ReturnType<typeof createCompactHold>,
  /** Null for a session no coordinator started: it has nobody to report to, no notes, and sends as its mode says. */
  started: { tools: ReturnType<typeof startedTools>; hooks: ReturnType<typeof askBeforeSending> } | null,
): Feature {
  const phaseServer = createSdkMcpServer({
    name: "kladler-phase",
    version: "0.1.0",
    tools: [
      tool(
        "phase_done",
        "Signal MoonVane that the current plan phase is finished so MoonVane can run its phase checks.",
        {},
        async () => onPhaseDone(),
      ),
      tool(
        "work_done",
        "Tell MoonVane that everything the user asked for in this session is finished, so it can mark the session done.",
        {},
        async () => {
          onWorkDone();
          return { content: [{ type: "text", text: "Noted by MoonVane. Nothing more is needed for it." }] };
        },
      ),
      ...(started?.tools ?? []),
    ],
  });

  const hooks: Options["hooks"] = {
    ...started?.hooks,
    PreCompact: [
      {
        timeout: COMPACT_PAUSE_SECONDS,
        hooks: [
          async (input, _toolUseId, { signal }) => {
            const trigger = (input as { trigger?: "manual" | "auto" }).trigger ?? "auto";
            return compact.before(trigger, signal);
          },
        ],
      },
    ],
    PostCompact: [
      {
        hooks: [
          async (input) => {
            const trigger = (input as { trigger?: "manual" | "auto" }).trigger ?? "auto";
            compact.after(trigger);
            return {};
          },
        ],
      },
    ],
  };

  return {
    prompt: [surfaceFeature.prompt, WORK_DONE_PROMPT, ...(started ? [STARTED_PROMPT] : [])].join("\n\n"),
    mcpServers: {
      ...surfaceFeature.mcpServers,
      "kladler-phase": phaseServer,
    },
    hooks,
  };
}

/** Why the folder's settings, which `fp` stands for, need no asking: what the chat says then. Null when they do. */
function trustedAlready(
  cwd: string,
  worktreeOf: string | null,
  remembered: ReadonlyMap<string, string>,
  planTrusted: ReadonlyMap<string, string>,
  fp: string,
): string | null {
  if (remembered.get(cwd) === fp) return "Trusted this folder's project settings, as you asked to remember.";
  // Main says whose worktree it made; whether its settings are the ones trusted there is read from the files here.
  if (worktreeOf !== null && isRemembered(remembered, worktreeOf, worktreeFingerprint(cwd, worktreeOf)))
    return `Trusted this worktree's project settings: they are the ones you asked to remember for ${worktreeOf}.`;
  if (planTrusted.get(cwd) === fp) return "Trusted this folder's project settings for this plan.";
  if (worktreeOf !== null && isRemembered(planTrusted, worktreeOf, worktreeFingerprint(cwd, worktreeOf)))
    return `Trusted this worktree's project settings for this plan (${worktreeOf}).`;
  return null;
}

/** Answers the open trust card once the user had the same settings trusted from another session's card. */
function trustedMeanwhile(
  hub: SessionHub,
  cwd: string,
  worktreeOf: string | null,
  remembered: ReadonlyMap<string, string>,
  planTrusted: ReadonlyMap<string, string>,
  setAutoTrusting: (on: boolean) => void,
) {
  const card = hub.cards.cards().find((c) => c.kind === "trust");
  const said = card && trustedAlready(cwd, worktreeOf, remembered, planTrusted, trustFingerprint(cwd));
  if (!said) return;
  setAutoTrusting(true);
  try {
    hub.cards.answer(card.id, { trusted: true });
  } finally {
    setAutoTrusting(false);
  }
  hub.notice(said);
}

async function askFolderTrust(
  hub: SessionHub,
  cwd: string,
  worktreeOf: string | null,
  remembered: ReadonlyMap<string, string>,
  planTrusted: ReadonlyMap<string, string>,
  onTrust: (cwd: string, fp: string, remember: boolean) => void,
): Promise<boolean> {
  const settings = folderSettings(cwd);
  if (settings.files.length === 0) return false;
  const fp = trustFingerprint(cwd);
  const said = trustedAlready(cwd, worktreeOf, remembered, planTrusted, fp);
  if (said) {
    hub.notice(said);
    return true;
  }
  return hub.cards.askTrust(
    cwd,
    settings,
    () => onTrust(cwd, fp, true),
    () => onTrust(cwd, fp, false),
  );
}

/** Runs one MoonVane session over `opts.host`, reporting completion via `opts.onExit`. */
export function runSession(opts: SessionRunOpts): Promise<void> {
  const errOut = opts.stderr ?? ((s: string) => process.stderr.write(s));
  const parentCtx = currentSessionContext();
  const sessionCtx: SessionContext = { stderr: errOut, ...(parentCtx?.onError ? { onError: parentCtx.onError } : {}) };
  return runInSessionContext(sessionCtx, () => runSessionInner(opts, errOut));
}

/** What a coordinator starts on: it answers in a few lines from what main tells it. */
const COORDINATOR_MODEL = "sonnet";
const COORDINATOR_EFFORT = "low";

type SessionBootstrap = {
  args: ParsedArgs;
  token: string;
  cwd: string;
  remembered: Map<string, string>;
  planTrusted: Map<string, string>;
  readOnly: boolean;
};

function loadBootstrap(opts: SessionRunOpts, errOut: (s: string) => void): SessionBootstrap | null {
  const args = parseHostArgs(opts.argv);
  // Claude Code goes on with a session's own model, which the session menu may have changed, but not with its effort.
  if (args.coordinator && !args.resume && !args.fork) args.model ??= COORDINATOR_MODEL;
  try {
    return {
      args,
      token: opts.token ?? loadToken(),
      cwd: args.fork ? sessionCwd(args.fork) : opts.cwd,
      remembered: rememberedTrustOf(opts.trustedEnv),
      planTrusted: rememberedTrustOf(opts.planTrustedEnv),
      readOnly: args.readOnly || [args.resume, args.fork].some((id) => id !== null && isMarkedReadOnly(id)),
    };
  } catch (err) {
    errOut(`moonvane: ${err instanceof Error ? err.message : String(err)}\n`);
    opts.onExit(1);
    return null;
  }
}

async function hydrateHistory(hub: SessionHub, cwd: string, args: ParsedArgs): Promise<void> {
  const fromId = args.fork ?? args.resume;
  if (!fromId) return;
  hub.surfaces.broker.rehydrate(readShownSurfaces(fromId));
  const stored = await storedMessages(fromId).catch(() => []);
  const history = await historyMessages(fromId, async () => stored).catch(() => []);
  if (history.length === 0) return;
  hub.goesOnWith(lastModel(stored));
  hub.reset({ cwd, sessionId: args.resume, forkOf: args.fork, ...(args.resume ? { resumed: true } : {}) }, history);
}

/** The conversation Claude Code starts on, and with which settings. */
type AgentStart = Pick<AgentConfig, "forkOf" | "resume" | "permissionMode" | "model" | "effort">;

/**
 * Copies `stored` up to `cut` into a session of its own, saved at once, so a restart before the next message goes on
 * there too. The copy's messages get new ids: `idOf` has each one's by its old id, for the next rewind to find.
 */
async function forkAt(from: string, cut: string, stored: SessionMessage[], cwd: string) {
  const title = await sessionTitle(from, cwd);
  const { sessionId } = await forkSession(from, { upToMessageId: cut, ...(title ? { title } : {}) });
  const copied = await storedMessages(sessionId);
  const idOf = new Map(stored.slice(0, copied.length).map((m, i) => [m.uuid, copied[i]?.uuid ?? m.uuid]));
  return { sessionId, idOf };
}

/** What a message says when the user wrote it. */
function yourWords(m: UIMessage): string[] {
  const text = promptText(m);
  return m.role === "user" && m.metadata?.[SAID_FLAG] === undefined && unattributed(text) === text ? [text] : [];
}

/**
 * The session a rewind to just before a message goes on in (null: a fresh one, before the first message), and the
 * chat up to there.
 */
async function rewound(hub: SessionHub, messageId: string, cwd: string, trusted: boolean) {
  // A fork has no id of its own until its first turn: until then its conversation is the one it copies.
  const from = hub.context.sessionId ?? hub.context.forkOf;
  if (!from) throw new Error("Claude Code hasn't saved this conversation yet.");
  const stored = await storedMessages(from);
  const { message, before, fromEnd } = hub.rewindTarget(messageId);
  const text = promptText(message);
  const next = nextSession(
    { kind: "rewind", sessionId: from, messageId, fromEnd, text, before },
    {
      here: cwd,
      current: from,
      lockedId: null,
      runningTrusted: trusted,
      trustOf: () => undefined,
      rewindAt: rewindPoint(stored, { messageId, fromEnd, text }),
    },
  );
  const fork = next.resumeAt ? await forkAt(from, next.resumeAt, stored, cwd) : null;
  // A mode picked while Claude Code starts must reach it before it ends, or the next one starts in the old mode.
  await hub.settingsSettled();
  // Again, after the waits: a message sent meanwhile stops the rewind rather than get lost in it.
  hub.rewindTarget(messageId);
  const idOf = fork?.idOf ?? new Map<string, string>();
  // The chat holds only the newest part of a long conversation, so what is left is read from the stored one too.
  const kept = stored.slice(0, stored.findIndex((m) => m.uuid === next.resumeAt) + 1);
  return {
    left: [...new Set([...toUIMessages(kept, Number.POSITIVE_INFINITY), ...next.history].flatMap(yourWords))],
    sessionId: fork?.sessionId ?? null,
    idOf,
    history: next.history.map((m) => ({ ...m, id: idOf.get(m.id) ?? m.id })),
    notice: next.notice,
  };
}

function createSessionAgent(
  hub: SessionHub,
  boot: SessionBootstrap,
  start: AgentStart,
  trusted: boolean,
  feature: Feature,
  onAgentExit: (err?: Error) => void,
): { agent: Agent; retire: () => void } {
  let retired = false;
  /** A rewound-away agent still reports its own end, which isn't the session's. */
  const whileCurrent =
    <A extends unknown[]>(fn: (...args: A) => void) =>
    (...args: A) => {
      if (!retired) fn(...args);
    };
  const keepId = (sessionId: string) => {
    try {
      // Before main hears the id, so nothing can resume it unmarked.
      if (boot.readOnly) markReadOnly(sessionId);
    } catch (err) {
      agent.close();
      onAgentExit(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    hub.setSessionId(sessionId);
  };
  const agent = new Agent(
    {
      claudePath: claudePath(),
      env: buildSdkEnv(process.env, boot.token),
      cwd: boot.cwd,
      ...start,
      trusted,
      readOnly: boot.readOnly,
      coordinator: boot.args.coordinator,
      canUseTool: hub.cards.canUseTool,
      threadId: hub.threadId,
      feature,
    },
    {
      onReady: whileCurrent((sessionId) => {
        hub.setAuth("subscription");
        if (sessionId) keepId(sessionId);
      }),
      onChunk: whileCurrent((chunk) => hub.onAgentChunk(chunk)),
      onAnswered: whileCurrent(() => hub.onAnswered()),
      onFailed: whileCurrent((error, tries) => hub.onFailed(error, tries)),
      onSessionId: whileCurrent(keepId),
      onAuthFailed: whileCurrent((err) => {
        hub.setAuth("failed", err.message);
        hub.notice(`Claude Code could not sign in: ${err.message}`);
      }),
      onBusy: whileCurrent((busy) => hub.setBusy(busy)),
      onExit: whileCurrent(onAgentExit),
      onUsage: whileCurrent((update) => hub.setUsage(update)),
      onCommands: whileCurrent((commands) => hub.setCommands(commands)),
      onSubagent: whileCurrent((subagent) => hub.setSubagent(subagent)),
      onSubagentCall: whileCurrent((toolUseId, taskId) => hub.recordSubagentCall(toolUseId, taskId)),
      onBackgroundTasks: whileCurrent((tasks) => hub.setBackgroundTasks(tasks)),
    },
  );
  return {
    agent,
    retire: () => {
      retired = true;
      agent.close();
    },
  };
}

type Launcher = {
  hub: SessionHub;
  boot: SessionBootstrap;
  trusted: boolean;
  feature: () => Feature;
  compact: ReturnType<typeof createCompactHold>;
  phaseDone: ReturnType<typeof createPhaseDoneCheck>;
  host: HostPort;
  stopping: () => boolean;
  /** The agent the session now runs, and what rewinds it. */
  onCurrent: (agent: Agent, rewind: (messageId: string) => Promise<void>) => void;
  /** Its Claude Code runs; one that couldn't start never gets here. */
  onStarted: () => void;
};

/** Keeps what the surfaces before a rewind showed in the log of the session it goes on in, for after a restart. */
function keepShown(hub: SessionHub, sessionId: string | null): void {
  const shown = hub.surfaces.broker.shown();
  if (!sessionId || shown.length === 0) return;
  try {
    appendShownBefore(sessionId, shown);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    hub.notice(`After a restart, revised surfaces won't show their earlier versions: ${why}`);
  }
}

/** Keeps who said the copied messages of a rewound session, for after a restart. */
function keepSaidBefore(hub: SessionHub, idOf: ReadonlyMap<string, string>): void {
  try {
    keepSaidOfCopy(idOf);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    hub.notice(`After a restart, the messages that aren't yours will show as yours: ${why}`);
  }
}

/** Starts the session's Claude Code, and another in its place for each rewind. */
function launcher(l: Launcher): (start: AgentStart) => Promise<void> {
  const { hub, boot, trusted } = l;
  let rewinding = false;

  /** Cuts the session, and gives what to start on the rest of it; null when the session is stopping. */
  const rewind = async (
    running: ReturnType<typeof createSessionAgent>,
    started: AgentStart,
    messageId: string,
  ): Promise<AgentStart | null> => {
    const next = await rewound(hub, messageId, boot.cwd, trusted);
    if (l.stopping()) return null;
    if (next.sessionId && boot.readOnly) markReadOnly(next.sessionId);
    const { mode, model, effort } = hub.sessionSettings();
    // Claude Code says its mode in its first turn: before that, it is the one it was started in.
    const inEffect = running.agent.mode ?? started.permissionMode ?? mode;
    running.retire();
    l.compact.reset("Session rewound");
    l.phaseDone.reset();
    hub.reset({ cwd: boot.cwd, sessionId: next.sessionId, forkOf: null }, next.history);
    hub.surfaces.broker.rewindTo(messageId, next.idOf);
    keepShown(hub, next.sessionId);
    keepSaidBefore(hub, next.idOf);
    l.host.postMessage({ type: "session", id: next.sessionId });
    if (boot.args.coordinator) l.host.postMessage({ type: "rewound", left: next.left });
    hub.setProjectSettings(trusted);
    if (next.notice) hub.notice(next.notice);
    return {
      forkOf: null,
      resume: next.sessionId ? { id: next.sessionId, fork: false } : null,
      permissionMode: PERMISSION_MODES.find((m) => m === inEffect) ?? null,
      model,
      effort,
    };
  };

  const launch = async (start: AgentStart): Promise<void> => {
    const running = createSessionAgent(hub, boot, start, trusted, l.feature(), (err) => {
      if (!l.stopping()) hub.onAgentExit(err);
    });
    l.onCurrent(running.agent, async (messageId) => {
      // A second click while the first one reads the saved session.
      if (rewinding) return;
      rewinding = true;
      const next = await rewind(running, start, messageId).finally(() => {
        rewinding = false;
      });
      // From here on another rewind may come, and ends the Claude Code this one starts.
      if (next) await launch(next);
    });
    hub.attachAgent(running.agent);
    try {
      await running.agent.start();
      if (!running.agent.isClosed) l.onStarted();
    } catch (err) {
      hub.setAuth("failed", err instanceof Error ? err.message : String(err));
      hub.notice(`Claude Code did not start: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  return launch;
}

async function runSessionInner(opts: SessionRunOpts, errOut: (s: string) => void): Promise<void> {
  const boot = loadBootstrap(opts, errOut);
  if (!boot) return;
  const { args, cwd, remembered, planTrusted, readOnly } = boot;
  // Main said it of the folder it named: a copy of a past session can run in another.
  const worktreeOf = cwd === opts.cwd ? args.worktreeOf : null;
  const effort = args.coordinator ? COORDINATOR_EFFORT : null;

  let stopping = false;
  let agent: Agent | null = null;
  let rewind: ((messageId: string) => Promise<void>) | null = null;
  let resolveDone!: () => void;
  const donePromise = new Promise<void>((r) => {
    resolveDone = r;
  });

  const hub = new SessionHub({
    context: { cwd, sessionId: args.resume, forkOf: args.fork, ...(args.resume ? { resumed: true } : {}) },
    settings: { mode: args.permissionMode, model: args.model, effort, readOnly, coordinator: args.coordinator },
    onHostMsg: (msg) => opts.host.postMessage(msg),
    onRewind: async (messageId) => {
      if (!rewind) throw new Error("Claude Code has not started yet.");
      await rewind(messageId);
    },
    onSurfaceRecord: (sessionId, record) => {
      try {
        appendSurfaceRecord(sessionId, record);
      } catch {
        // Non-fatal: surface persistence must never interrupt an active session.
      }
    },
    onSaid: (messageId, by) => {
      try {
        keepSaid(messageId, by);
      } catch (err) {
        hub.notice(
          `After a restart, the next message will show as yours: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    onStage: (sessionId, stage) => {
      try {
        appendStage(sessionId, stage);
      } catch (err) {
        hub.notice(`A resumed session won't have these surfaces: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  const compact = createCompactHold((signal) => hub.cards.askCompact(signal));
  const phaseDone = createPhaseDoneCheck((msg) => opts.host.postMessage(msg));
  const stop = async (_reason: string, exitCode = 0) => {
    if (stopping) return;
    stopping = true;
    compact.reset("Session stopped");
    phaseDone.reset();
    hub.sayNoMore();
    if (agent) {
      await agent.interrupt().catch(() => undefined);
      agent.close();
      agent = null;
    }
    hub.onAgentExit(undefined, true);
    opts.onExit(exitCode);
    resolveDone();
  };

  opts.onStopReady?.(stop);
  opts.signal?.addEventListener("abort", () => void stop("aborted", 0), { once: true });

  const out = opts.stdout ?? ((s: string) => process.stdout.write(s));
  // Main may send it before there is a Claude Code to tell, or after one couldn't start: the next one is told.
  const untold: ContextMsg[] = [];
  // Handed to a Claude Code that is still starting; null once it runs.
  let unsure: string[] | null = [];
  const told = (id: string) => opts.host.postMessage({ type: "told", id });
  const tell = (to: Agent, { id, text, by }: ContextMsg) => {
    hub.addContext(to, text, by);
    if (unsure) unsure.push(id);
    else told(id);
  };
  let autoTrusting = false;
  connectHostPort(hub, opts.host, {
    plan: () => {
      compact.plan();
      phaseDone.plan();
    },
    phaseDoneReply: (reply) => phaseDone.answer(reply),
    context: (msg) => {
      if (agent && !agent.isClosed) tell(agent, msg);
      else untold.push(msg);
    },
    trusted: (msg) => {
      for (const [folder, fp] of Object.entries(msg.folders)) remembered.set(folder, fp);
      if (msg.planFolders) {
        for (const [folder, fp] of Object.entries(msg.planFolders)) planTrusted.set(folder, fp);
      }
      trustedMeanwhile(hub, cwd, worktreeOf, remembered, planTrusted, (on) => {
        autoTrusting = on;
      });
    },
  });
  out(`MoonVane session host ready in ${cwd}\n`);

  await hydrateHistory(hub, cwd, args);

  // These load none of the folder's settings, so there is nothing to trust, remembered or not.
  const trusted =
    !readOnly &&
    !args.coordinator &&
    (await askFolderTrust(hub, cwd, worktreeOf, remembered, planTrusted, (dir, fp, remember) => {
      if (autoTrusting) return;
      if (remember) remembered.set(dir, fp);
      opts.host.postMessage({ type: "trust", cwd: dir, fingerprint: fp, remember });
    }));

  if (stopping) return donePromise;
  hub.setProjectSettings(trusted);

  const kit = trusted ? readSurfaceKit(cwd) : null;
  for (const problem of kit?.problems ?? []) hub.notice(`Claude won't see a surface file of this folder. ${problem}`);
  if (kit) hub.surfaces.broker.useMacros(kit.macros);
  if (args.codeDrawings) hub.surfaces.broker.allowCode();
  // One for each agent: an MCP server serves one connection.
  const featureFor = (): Feature =>
    args.coordinator
      ? coordinatorFeature(hub.coordinatorCalls, hub.cards, cwd)
      : buildCombinedFeature(
          createSurfaceFeature(hub.surfaces.broker, {
            ...(kit?.prompt ? { extraPrompt: kit.prompt } : {}),
            askerFor: (toolUseId) => hub.askerFor(toolUseId),
          }),
          () => phaseDone.check(),
          () => opts.host.postMessage({ type: "work-done" }),
          compact,
          args.startedByCoordinator
            ? {
                tools: startedTools(
                  hub.coordinatorCalls,
                  (report) => opts.host.postMessage({ type: "report", ...report }),
                  (toolUseId) => hub.askerFor(toolUseId),
                ),
                hooks: askBeforeSending(hub.cards),
              }
            : null,
        );

  const launch = launcher({
    hub,
    boot,
    trusted,
    feature: featureFor,
    compact,
    phaseDone,
    host: opts.host,
    stopping: () => stopping,
    onCurrent: (running, onRewind) => {
      agent = running;
      unsure = [];
      for (const msg of untold.splice(0)) tell(running, msg);
      rewind = onRewind;
    },
    onStarted: () => {
      for (const id of unsure ?? []) told(id);
      unsure = null;
    },
  });

  // Just before there is a Claude Code to take an answer: earlier, one would be lost, and later, a message that waited
  // for Claude Code would be sent with an empty stage to rewind to.
  const from = args.fork ?? args.resume;
  if (from) hub.reopenStage(readStage(from));

  await launch({
    forkOf: args.fork,
    resume: args.resume ? { id: args.resume, fork: false } : null,
    permissionMode: args.permissionMode,
    model: args.model,
    effort,
  });

  return donePromise;
}

/** Standalone single-session entrypoint when forked without `--pool`. */
function runStandalone(): void {
  const proc = process as NodeJS.Process & { parentPort?: HostPort };
  const parentPort = proc.parentPort;
  const pageOrigin = proc.env.MOONVANE_PAGE_ORIGIN;
  if (!parentPort || !pageOrigin) {
    process.stderr.write("moonvane: the session host runs only inside MoonVane.\n");
    process.exit(1);
    return;
  }
  const trustedEnv = proc.env.MOONVANE_TRUSTED;
  delete proc.env.MOONVANE_TRUSTED;
  const tracked = trackTabPorts(parentPort);
  let stopFn: ((reason: string, exitCode?: number) => void) | null = null;
  installStopHandlers(process, (reason) => {
    stopFn?.(reason, 0);
    setTimeout(() => process.exit(0), 200).unref();
  });
  void runSession({
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    pageOrigin,
    liveKey: "",
    trustedEnv,
    host: tracked.host,
    installProcessHandlers: false,
    onStopReady: (fn) => {
      stopFn = fn;
    },
    onExit: (code) => {
      tracked.closeTabs();
      process.exit(code);
    },
  });
}

const isEntrypoint =
  typeof process !== "undefined" &&
  typeof process.argv[1] === "string" &&
  /(?:^|[/\\])session-host\.[cm]?[jt]s$/.test(process.argv[1]);

if (isEntrypoint) {
  if (process.argv.includes("--pool")) runPool({ runSession });
  else runStandalone();
}
