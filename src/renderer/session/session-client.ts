// Native MoonVane session client: talks over MessagePort directly to a session host,
// processing AG-UI StreamChunks into both chat messages and SurfaceStore without visual-companion.

import {
  type Card,
  type CardAnswer,
  type CutBy,
  EMPTY_USAGE,
  type ImageInput,
  MESSAGE_CHARS,
  type SlashCommandInfo,
  type SubagentInfo,
  type UsageInfo,
} from "@moonvane/core/protocol";
import type { JsonObject, JsonValue } from "@moonvane/dsl";
import type { MessagePart, StreamChunk, UIMessage } from "@tanstack/ai";
import type { UnsentMessage } from "../../shared/ipc.js";
import { splitFiles } from "../chat/files.js";
import { attachmentProblem } from "../chat/images.js";
import { splitNotes } from "../chat/notes.js";
import { applyChatChunk } from "./chat-chunks.js";
import { gotToItsEnd, newestTurn, withCut } from "./cut-turn.js";
import { SurfaceStore } from "./surface-store.js";
import type { SessionSettings, SettingMsg } from "./types.js";

export type SessionAuthState = "starting" | "subscription" | "failed" | "api-key" | "unauthenticated";

export type SessionSocket = {
  readonly readyState: number;
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
};

export type SessionContextState = {
  cwd: string;
  sessionId?: string | null;
  forkOf?: string | null;
};

/** A message that waits for Claude's turn to end; `held`, from before MoonVane closed, for you to send it. */
export type QueuedTurn = { id: string; text: string; images: ImageInput[]; held?: true };

export type SessionClientState = {
  connected: boolean;
  unreachable: boolean;
  context: SessionContextState | null;
  auth: SessionAuthState;
  authError: string | null;
  projectSettings: boolean | null;
  started: boolean;
  threadId: string;
  cards: readonly Card[];
  waitingSurfaces: number;
  busy: boolean;
  usage: UsageInfo;
  commands: SlashCommandInfo[];
  stopped: boolean;
  error: string | null;
  /** The `!` command the session refused, until the message box takes it back. */
  refused: string | null;
  resumable: boolean;
  settings: SessionSettings | null;
  subagents: SubagentInfo[];
  noteSent: { id: string; n: number } | null;
};

export type SessionClientSnapshot = {
  state: SessionClientState;
  messages: readonly UIMessage[];
  queue: readonly QueuedTurn[];
  /** Messages that waited when MoonVane closed, for the message box to take up as a draft (`takeUnsent`). */
  unsent: readonly UnsentMessage[];
  /** What of them is in the message box, as you have it there now. */
  taken: UnsentMessage | null;
  /** How MoonVane closed in the middle of the newest turn, until another starts; null when it got to its end. */
  cut: CutBy | null;
};

export type SessionOutboundMsg =
  | SettingMsg
  | { type: "send"; text: string; images?: ImageInput[]; now?: true }
  | { type: "answer"; id: string; answer: CardAnswer }
  | { type: "surface-reply"; id: string; reply: string }
  | { type: "surface-action"; id: string; action: string; payload?: JsonValue; ui?: JsonObject }
  | { type: "surface-refresh"; id: string }
  | { type: "interrupt" }
  | { type: "bash"; command: string }
  | { type: "rewind"; messageId: string }
  | { type: "stop-subagent"; id: string }
  | { type: "subagent-note"; id: string; text: string; pins: number[] };

const SOCKET_OPEN = 1;
const SOCKET_CLOSED = 3;
const UNREACHABLE_AFTER = 5;
const MIN_RECONNECT_MS = 500;
const MAX_RECONNECT_MS = 30_000;
/** Outbound messages kept until hello arrives; past this, new ones surface an error rather than piling up. */
const OUTBOX_MAX = 100;
const PORT_MESSAGE = "moonvane:session-port";

function droppedNotice(reason: "session-changed" | "outbox-full", count: number): string {
  const n = count === 1 ? "A message" : `${count} messages`;
  return reason === "session-changed"
    ? `${n} typed while offline ${count === 1 ? "was" : "were"} not sent: the session changed in another tab.`
    : `${n} could not be queued while offline. Wait for the connection, then send again.`;
}

/** The thread of what was said before; a process has one of its own. */
const PAST_THREAD = "past";

export const INITIAL_CLIENT_STATE: SessionClientState = {
  connected: false,
  unreachable: false,
  context: null,
  auth: "starting",
  authError: null,
  projectSettings: null,
  started: false,
  threadId: "",
  cards: [],
  waitingSurfaces: 0,
  busy: false,
  usage: EMPTY_USAGE,
  commands: [],
  stopped: false,
  error: null,
  refused: null,
  resumable: false,
  settings: null,
  subagents: [],
  noteSent: null,
};

type PortWaiter = { id: string | undefined; deliver: (port: MessagePort | null) => void };
const portWaiters: PortWaiter[] = [];
let portInflight = 0;
let portListening = false;

function stopListeningIfIdle(): void {
  if (!portListening || portWaiters.length > 0 || portInflight > 0) return;
  window.removeEventListener("message", onPortReply);
  portListening = false;
}

function takePortWaiter(sessionId: string | null): PortWaiter | undefined {
  if (sessionId === null) return portWaiters.shift();
  const exact = portWaiters.findIndex((w) => w.id === sessionId);
  if (exact >= 0) return portWaiters.splice(exact, 1)[0];
  const fallback = portWaiters.findIndex((w) => w.id === undefined);
  if (fallback >= 0) return portWaiters.splice(fallback, 1)[0];
  return undefined;
}

function onPortReply(e: MessageEvent): void {
  const data = e.data as { type?: unknown; sessionId?: unknown; port?: unknown } | null;
  if (e.source !== window || e.origin !== location.origin || data?.type !== PORT_MESSAGE) return;
  if (portInflight > 0) portInflight -= 1;
  const port = data.port instanceof MessagePort ? data.port : null;
  const sessionId = typeof data.sessionId === "string" ? data.sessionId : null;
  const waiter = takePortWaiter(sessionId);
  if (waiter) waiter.deliver(port);
  else port?.close();
  stopListeningIfIdle();
}

/** Dials a session's `MessagePort` through `window.moonvane.connect(id)`. */
export function dialSessionPort(id?: string): SessionSocket {
  const bridge = (window as { moonvane?: { connect(sessionId?: string): void } }).moonvane;
  if (!bridge) throw new Error("SessionClient requires window.moonvane.connect");
  let port: MessagePort | null = null;
  let state = 0;
  const end = (): void => {
    if (state === SOCKET_CLOSED) return;
    state = SOCKET_CLOSED;
    const idx = portWaiters.indexOf(waiter);
    if (idx >= 0) portWaiters.splice(idx, 1);
    stopListeningIfIdle();
    if (port) {
      port.onmessage = null;
      port.removeEventListener("close", end);
      port.close();
      port = null;
    }
    socket.onclose?.();
  };
  const socket: SessionSocket = {
    get readyState() {
      return state;
    },
    send: (text) => port?.postMessage(text),
    close: end,
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const waiter: PortWaiter = {
    id,
    deliver: (incoming) => {
      if (state === SOCKET_CLOSED || !incoming) {
        incoming?.close();
        end();
        return;
      }
      port = incoming;
      port.onmessage = (m) => socket.onmessage?.(m);
      port.addEventListener("close", end);
      state = SOCKET_OPEN;
      socket.onopen?.();
    },
  };
  portWaiters.push(waiter);
  if (!portListening) {
    window.addEventListener("message", onPortReply);
    portListening = true;
  }
  queueMicrotask(() => {
    if (state === SOCKET_CLOSED) return;
    portInflight += 1;
    bridge.connect(id);
  });
  return socket;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function newLocalId(prefix: string): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function reduceHello(state: SessionClientState, msg: Record<string, unknown>): SessionClientState {
  const threadId = typeof msg.threadId === "string" ? msg.threadId : state.threadId;
  const auth = (typeof msg.auth === "string" ? msg.auth : state.auth) as SessionAuthState;
  const started = auth === "subscription" || (threadId === state.threadId && state.started);
  return {
    ...state,
    context: isObject(msg.context) ? (msg.context as SessionContextState) : state.context,
    auth,
    authError: typeof msg.authError === "string" ? msg.authError : null,
    projectSettings: typeof msg.projectSettings === "boolean" ? msg.projectSettings : state.projectSettings,
    started,
    threadId,
    cards: Array.isArray(msg.cards) ? (msg.cards as Card[]) : state.cards,
    busy: typeof msg.busy === "boolean" ? msg.busy : state.busy,
    usage: isObject(msg.usage) ? (msg.usage as UsageInfo) : state.usage,
    commands: Array.isArray(msg.commands) ? (msg.commands as SlashCommandInfo[]) : state.commands,
    stopped: typeof msg.stopped === "boolean" ? msg.stopped : state.stopped,
    resumable: typeof msg.resumable === "boolean" ? msg.resumable : state.resumable,
    settings: isObject(msg.settings) ? (msg.settings as SessionSettings) : state.settings,
    subagents: Array.isArray(msg.subagents) ? (msg.subagents as SubagentInfo[]) : state.subagents,
  };
}

function reduceCardEvent(state: SessionClientState, msg: Record<string, unknown>): SessionClientState | null {
  if (msg.type === "card" && isObject(msg.card)) {
    const incoming = msg.card as unknown as Card;
    const exists = state.cards.some((c) => c.id === incoming.id);
    if (!exists) return { ...state, cards: [...state.cards, incoming] };
    // Only a proposal comes again: as main changed it, in its place.
    return { ...state, cards: state.cards.map((c) => (c.id === incoming.id ? incoming : c)) };
  }
  if (msg.type === "card-closed" && typeof msg.id === "string") {
    return { ...state, cards: state.cards.filter((c) => c.id !== msg.id) };
  }
  return null;
}

function reduceSubagentEvent(state: SessionClientState, msg: Record<string, unknown>): SessionClientState | null {
  if (msg.type === "subagent" && isObject(msg.subagent)) {
    const incoming = msg.subagent as unknown as SubagentInfo;
    const known = state.subagents.some((s) => s.id === incoming.id);
    const subagents = known
      ? state.subagents.map((s) => (s.id === incoming.id ? incoming : s))
      : [...state.subagents, incoming];
    return { ...state, subagents };
  }
  if (msg.type === "subagent-note-sent" && typeof msg.id === "string") {
    // The count tells a second note to the same agent from the first.
    return { ...state, noteSent: { id: msg.id, n: (state.noteSent?.n ?? 0) + 1 } };
  }
  return null;
}

function reduceError(state: SessionClientState, msg: Record<string, unknown>): SessionClientState {
  if (typeof msg.message !== "string") return state;
  const { message, command } = msg;
  return { ...state, error: message, ...(typeof command === "string" && { refused: command }) };
}

function reduceSessionMeta(state: SessionClientState, msg: Record<string, unknown>): SessionClientState {
  switch (msg.type) {
    case "context":
      return isObject(msg.context) ? { ...state, context: msg.context as SessionContextState } : state;
    case "usage":
      return isObject(msg.usage) ? { ...state, usage: msg.usage as UsageInfo } : state;
    case "settings":
    case "session-settings":
      return isObject(msg.settings) ? { ...state, settings: msg.settings as SessionSettings } : state;
    case "commands":
      return Array.isArray(msg.commands) ? { ...state, commands: msg.commands as SlashCommandInfo[] } : state;
    case "stopped":
      return { ...state, stopped: true, busy: false, resumable: Boolean(msg.resumable) };
    case "error":
      return reduceError(state, msg);
    case "project-settings":
      return typeof msg.loaded === "boolean" ? { ...state, projectSettings: msg.loaded } : state;
    default:
      return state;
  }
}

function reduceSessionEvent(state: SessionClientState, msg: Record<string, unknown>): SessionClientState {
  if (msg.type === "hello") return reduceHello(state, msg);
  if (msg.type === "auth" && typeof msg.auth === "string") {
    const auth = msg.auth as SessionAuthState;
    return {
      ...state,
      auth,
      authError: typeof msg.error === "string" ? msg.error : null,
      started: auth === "subscription" || state.started,
    };
  }
  if (msg.type === "busy" && typeof msg.busy === "boolean") return { ...state, busy: msg.busy };
  return reduceCardEvent(state, msg) ?? reduceSubagentEvent(state, msg) ?? reduceSessionMeta(state, msg);
}

/** The command a `!` line runs in the session's shell, empty when it names none; null for a message to Claude, as one with notes or files is. */
export function bashCommand(text: string): string | null {
  if (splitNotes(text).notes.length > 0 || splitFiles(text).files.length > 0) return null;
  return /^\s*!([\s\S]*)$/.exec(text)?.[1]?.trim() ?? null;
}

/** Native session client owning one session's transport, AG-UI chat messages, cards, and `SurfaceStore`. */
export class SessionClient {
  readonly surfaces = new SurfaceStore({ streamCoalesceMs: 48 });
  private snap: SessionClientSnapshot = {
    state: INITIAL_CLIENT_STATE,
    messages: [],
    queue: [],
    unsent: [],
    taken: null,
    cut: null,
  };
  private listeners = new Set<() => void>();
  private cutBy: CutBy | undefined;
  private cutBeside = false;
  /** The turn that was cut off, by the message that started it. */
  private cutTurn: { id: string; by: CutBy } | null = null;
  private socket: SessionSocket | null = null;
  private outbox: { msg: SessionOutboundMsg; thread: string | null }[] = [];
  /** Thread of the last hello; null until the first one arrives. */
  private thread: string | null = null;
  /** Ready once the current socket's hello has arrived: until then outbound messages wait in `outbox`. */
  private ready = false;
  /** Explicit close(): never auto-reconnect until open() is called again. */
  private closed = false;
  private delay = MIN_RECONNECT_MS;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private running = false;
  /** Claude's last message when this run started, so the run's own words don't join it. */
  private beforeRun: string | null = null;

  constructor(private dial: () => SessionSocket = dialSessionPort) {
    this.surfaces.subscribe(() => {
      const waitingSurfaces = this.surfaces.getSnapshot().waitingCount;
      if (waitingSurfaces !== this.snap.state.waitingSurfaces) {
        this.patchState({ waitingSurfaces });
      }
    });
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): SessionClientSnapshot => this.snap;

  open(): void {
    this.teardown();
    this.closed = false;
    // Its process may be a new one, with a thread of its own that what is sent from now on is meant for.
    this.thread = null;
    this.delay = MIN_RECONNECT_MS;
    this.connect();
  }

  close(): void {
    this.closed = true;
    this.teardown();
    // Its process ended with whatever turn it ran, whose end nobody tells any more.
    this.running = false;
    const { connected, busy } = this.snap.state;
    if (connected || busy) this.patchState({ connected: false, busy: false });
  }

  /**
   * MoonVane closed in the middle of the session's last turn (`by`), or it has had another since (undefined). `beside`:
   * that turn was over, and only what ran beside it was cut off.
   */
  cutOff(by: CutBy | undefined, beside = false): void {
    if (by === this.cutBy) return;
    this.cutBy = by;
    this.cutBeside = beside;
    this.show(this.snap.messages);
    this.emit();
  }

  /**
   * Takes a conversation, with the turn that was cut off saying so, also once others have followed it. With `finds`
   * false it only goes on saying so: a turn that starts comes before main's word that the session goes on.
   */
  private show(messages: readonly UIMessage[], finds = !this.running): void {
    const { cutBy, cutBeside } = this;
    const newest = newestTurn(messages);
    if (finds && cutBy && !cutBeside && !this.cutTurn && newest && !gotToItsEnd(messages))
      this.cutTurn = { id: newest.id, by: cutBy };
    const { cutTurn } = this;
    this.snap = {
      ...this.snap,
      messages: cutTurn ? withCut(messages, cutTurn.id, cutTurn.by) : messages,
      cut: cutBy && (cutBeside || !newest || newest.id === cutTurn?.id) ? cutBy : null,
    };
  }

  /** Shows what was said before in a session that has no process to tell: only to read, until it runs. */
  showPast(messages: readonly UIMessage[], error: string | null = null): void {
    if (this.snap.state.threadId !== "") return;
    this.show(messages);
    this.patchState({ threadId: PAST_THREAD, started: true, stopped: true, error });
  }

  /** Sends what the user just did, which also puts away the error the view shows. */
  send(msg: SessionOutboundMsg): void {
    this.clearError();
    this.post(msg);
  }

  private clearError(): void {
    if (this.snap.state.error) this.patchState({ error: null });
  }

  private post(msg: SessionOutboundMsg): void {
    if (this.ready && this.socket?.readyState === SOCKET_OPEN) {
      this.socket.send(JSON.stringify(msg));
      return;
    }
    if (this.outbox.length >= OUTBOX_MAX) {
      this.patchState({ error: droppedNotice("outbox-full", 1) });
      return;
    }
    this.outbox.push({ msg, thread: this.thread });
  }

  /**
   * Hands over the command the session refused, once. With no `room` in the message box the reason names it instead:
   * put in later, or after other words, it could run with what the user writes there.
   */
  takeRefused(room: boolean): string | null {
    const { refused, error } = this.snap.state;
    if (refused === null) return null;
    this.patchState({ refused: null, error: room ? error : `! ${refused} wasn't run. ${error}` });
    return room ? refused : null;
  }

  /** Sends a user chat message, queuing locally if a turn is currently running, or about to when `behind` one sent. */
  sendChat(text: string, images: ImageInput[] = [], behind = false): void {
    this.clearError();
    if (this.running || behind) {
      this.snap = {
        ...this.snap,
        queue: [...this.snap.queue, { id: newLocalId("q"), text, images }],
      };
      this.emit();
      return;
    }
    this.dispatchChat(text, images);
  }

  /** Sends a queued message into the running turn now, instead of after it; with no turn running, sends it as usual. */
  sendQueuedNow(id: string): void {
    const queued = this.snap.queue.find((q) => q.id === id);
    if (!queued) return;
    this.clearError();
    this.snap = { ...this.snap, queue: this.snap.queue.filter((q) => q.id !== id) };
    this.dispatchChat(queued.text, queued.images, this.running);
  }

  /** Gives back the messages that waited when MoonVane closed: to `queue` where no message box takes up a draft. */
  bringBack(messages: readonly UnsentMessage[], to: "box" | "queue"): void {
    if (messages.length === 0) return;
    this.snap =
      to === "box"
        ? { ...this.snap, unsent: [...this.snap.unsent, ...messages] }
        : {
            ...this.snap,
            queue: [...messages.map((m) => ({ id: newLocalId("q"), ...m, held: true as const })), ...this.snap.queue],
          };
    this.emit();
  }

  /** Hands over what came back as one draft: as many of the messages as one message may hold, the rest the next time. */
  takeUnsent(): UnsentMessage | null {
    const [first, ...others] = this.snap.unsent;
    if (!first) return null;
    let taken = first;
    let count = 1;
    for (const m of others) {
      const both = { text: `${taken.text}\n\n${m.text}`, images: [...taken.images, ...m.images] };
      if (both.text.length > MESSAGE_CHARS || attachmentProblem(both.images) !== null) break;
      taken = both;
      count += 1;
    }
    this.snap = { ...this.snap, unsent: this.snap.unsent.slice(count), taken };
    this.emit();
    return taken;
  }

  /** What is left in the message box of the draft it took up; null once that is sent or deleted. */
  holdTaken(taken: UnsentMessage | null): void {
    this.snap = { ...this.snap, taken };
    this.emit();
  }

  /** Drops a queued message, so it is never sent. */
  deleteQueued(id: string): void {
    this.snap = { ...this.snap, queue: this.snap.queue.filter((q) => q.id !== id) };
    this.emit();
  }

  /** Sends a serialized `@moonvane/dsl` surface reply back to the session host. */
  sendSurfaceReply(id: string, reply: string): void {
    this.send({ type: "surface-reply", id, reply });
  }

  /** Sends a live `emit(...)` action from a surface back to the session host. */
  sendSurfaceAction(id: string, action: string, payload?: JsonValue, ui?: JsonObject): void {
    this.surfaces.markActionPending(id, action);
    this.send({
      type: "surface-action",
      id,
      action,
      ...(payload !== undefined ? { payload } : {}),
      ...(ui ? { ui } : {}),
    });
  }

  /** Asks the session host to read a surface's feeds now. */
  sendSurfaceRefresh(id: string): void {
    this.send({ type: "surface-refresh", id });
  }

  /** Directly feeds an inbound protocol message (useful for tests and local playback). */
  handleInbound(msg: Record<string, unknown>): void {
    if (msg.type === "hello") {
      if (typeof msg.threadId === "string" && msg.threadId !== this.snap.state.threadId) {
        this.surfaces.reset();
      }
      const nextState = reduceSessionEvent(this.snap.state, msg);
      const messages = Array.isArray(msg.messages) ? (msg.messages as UIMessage[]) : this.snap.messages;
      this.running = nextState.busy;
      this.beforeRun = null;
      this.snap = { ...this.snap, state: nextState };
      this.show(messages);
      this.emit();
      this.flushOutbox(nextState.threadId);
      return;
    }
    if ((msg.type === "agui" || msg.type === "chunk") && isObject(msg.chunk)) {
      this.handleAguiChunk(msg.chunk as StreamChunk & Record<string, unknown>);
      return;
    }
    if (msg.type === "stopped") {
      this.running = false;
      this.surfaces.clearPendingActions();
    }
    if (msg.type === "error") {
      this.surfaces.clearPendingActions();
    }
    const nextState = reduceSessionEvent(this.snap.state, msg);
    if (nextState !== this.snap.state) {
      this.snap = { ...this.snap, state: nextState };
      this.emit();
    }
  }

  private connect(): void {
    if (this.closed) return;
    const sock = this.dial();
    this.socket = sock;
    let opened = false;
    sock.onopen = () => {
      if (this.socket !== sock) return;
      opened = true;
      this.delay = MIN_RECONNECT_MS;
      this.failures = 0;
      this.patchState({ connected: true, unreachable: false });
    };
    sock.onmessage = (e) => {
      if (this.socket !== sock || typeof e.data !== "string") return;
      try {
        const parsed = JSON.parse(e.data) as unknown;
        if (isObject(parsed)) this.handleInbound(parsed);
      } catch {
        // Ignore malformed frames from a closing transport.
      }
    };
    sock.onclose = () => {
      if (this.socket !== sock) return;
      this.socket = null;
      this.ready = false;
      if (!opened) this.failures += 1;
      this.patchState({ connected: false, unreachable: this.failures >= UNREACHABLE_AFTER });
      if (this.closed || this.snap.state.stopped) return;
      const wait = Math.round(this.delay * (0.75 + Math.random() * 0.5));
      this.delay = Math.min(this.delay * 2, MAX_RECONNECT_MS);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.connect();
      }, wait);
    };
    sock.onerror = () => sock.close();
  }

  private teardown(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.ready = false;
    const sock = this.socket;
    this.socket = null;
    sock?.close();
  }

  private flushOutbox(threadId: string): void {
    this.thread = threadId;
    this.ready = true;
    const sock = this.socket;
    if (!sock || sock.readyState !== SOCKET_OPEN) return;
    const queued = this.outbox.splice(0);
    const stale = queued.filter((q) => q.thread !== null && q.thread !== threadId);
    for (const q of queued) {
      if (!stale.includes(q) && sock.readyState === SOCKET_OPEN) sock.send(JSON.stringify(q.msg));
    }
    if (stale.length > 0) this.patchState({ error: droppedNotice("session-changed", stale.length) });
  }

  private handleAguiChunk(chunk: StreamChunk & Record<string, unknown>): void {
    this.surfaces.applyChunk(chunk);
    const type = chunk.type;
    if (type === "MESSAGES_SNAPSHOT" && Array.isArray(chunk.messages)) {
      this.show(chunk.messages as UIMessage[], false);
      this.emit();
      return;
    }
    if (type === "RUN_STARTED") {
      this.running = true;
      this.beforeRun = this.snap.messages.findLast((m) => m.role === "assistant")?.id ?? null;
      return;
    }
    if (type === "RUN_FINISHED" || type === "RUN_ERROR") {
      this.running = false;
      const next = this.snap.queue.find((q) => !q.held);
      if (next) {
        this.snap = { ...this.snap, queue: this.snap.queue.filter((q) => q !== next) };
        this.dispatchChat(next.text, next.images);
      }
      return;
    }
    const messages = applyChatChunk(this.snap.messages, chunk, this.beforeRun);
    if (messages !== this.snap.messages) {
      this.snap = { ...this.snap, messages };
      this.emit();
    }
  }

  private dispatchChat(text: string, images: ImageInput[], now = false): void {
    const parts: MessagePart[] = images.map((img) => ({
      type: "image",
      source: { type: "data", value: img.data, mimeType: img.mimeType },
    }));
    if (text.trim() || parts.length === 0) parts.push({ type: "text", content: text });
    const msg: UIMessage = { id: newLocalId("u"), role: "user", parts, createdAt: new Date() };
    this.snap = { ...this.snap, messages: [...this.snap.messages, msg] };
    this.emit();
    // Not `send`: a queued message goes out by itself when a turn ends, and may do so before an error is read.
    this.post({ type: "send", text, ...(images.length > 0 ? { images } : {}), ...(now ? { now: true } : {}) });
  }

  private patchState(patch: Partial<SessionClientState>): void {
    this.snap = { ...this.snap, state: { ...this.snap.state, ...patch } };
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

/** Creates a native MoonVane session client wired to main's `moonvane:session-port` bridge. */
export function createSession(id?: string): SessionClient {
  return new SessionClient(() => dialSessionPort(id));
}
