// @vitest-environment jsdom
import { EventEmitter } from "node:events";
import { connectHostPort, SessionHub, Transcript } from "@moonvane/core";
import type { HostPort, TabPort } from "@moonvane/core/pool";
import type { SubagentInfo } from "@moonvane/core/protocol";
import type { StreamChunk, UIMessage } from "@tanstack/ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createSession,
  dialSessionPort,
  SessionClient,
  type SessionSocket,
} from "../../../src/renderer/session/session-client.js";

interface FakeSocket extends SessionSocket {
  sent: string[];
  setState(next: number): void;
  openNow(): void;
  receive(msg: unknown): void;
  drop(): void;
}

function makeSocket(initialState = 0): FakeSocket {
  let state = initialState;
  const sent: string[] = [];
  const sock: FakeSocket = {
    sent,
    get readyState() {
      return state;
    },
    setState(next: number) {
      state = next;
    },
    send(text: string) {
      sent.push(text);
    },
    close() {
      if (state === 3) return;
      state = 3;
      sock.onclose?.();
    },
    openNow() {
      state = 1;
      sock.onopen?.();
    },
    receive(msg: unknown) {
      sock.onmessage?.({ data: JSON.stringify(msg) });
    },
    drop() {
      state = 3;
      sock.onclose?.();
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  return sock;
}

function hello(threadId: string, extra: Record<string, unknown> = {}) {
  return {
    type: "hello",
    threadId,
    auth: "subscription",
    busy: false,
    stopped: false,
    cards: [],
    messages: [],
    ...extra,
  };
}

function makeHostPort() {
  const emitter = new EventEmitter();
  const port: HostPort = {
    postMessage: () => undefined,
    on: (event, fn) => emitter.on(event, fn),
    start: () => undefined,
  };
  return { port, emitter };
}

/** Connects a real SessionClient to a real SessionHub with an async port-delivery delay, as dialSessionPort does. */
function pairWithHub(hub: SessionHub): { client: SessionClient; deliverPort: () => void } {
  const host = makeHostPort();
  connectHostPort(hub, host.port, {
    plan: () => undefined,
    context: () => undefined,
    trusted: () => undefined,
    codeDrawings: () => undefined,
  });
  let sock: FakeSocket | null = null;
  const client = new SessionClient(() => {
    sock = makeSocket(0);
    return sock;
  });
  const deliverPort = () => {
    if (!sock) throw new Error("client.open() must be called before deliverPort()");
    const active = sock;
    const tabEmitter = new EventEmitter();
    const tabPort: TabPort = {
      postMessage: (text) => active.onmessage?.({ data: text }),
      on: (event, fn) => tabEmitter.on(event, fn),
      start: () => undefined,
    };
    active.send = (text: string) => {
      active.sent.push(text);
      tabEmitter.emit("message", { data: text });
    };
    active.openNow();
    host.emitter.emit("message", { data: { type: "tab" }, ports: [tabPort] });
  };
  return { client, deliverPort };
}

function fakeAgent() {
  const sent: string[] = [];
  const steered: string[] = [];
  return {
    sent,
    steered,
    agent: {
      isClosed: false,
      sessionId: null,
      send: (text: string) => {
        sent.push(text);
      },
      steer: (text: string) => {
        steered.push(text);
      },
      interrupt: async () => undefined,
      close: () => undefined,
      supportedModels: async () => [],
      setModel: async () => undefined,
      setEffort: async () => undefined,
      setMode: async () => undefined,
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("SessionClient outbound queue and reconnect", () => {
  it("shows what was said before in a session without a process, until its process tells it", () => {
    const sock = makeSocket(0);
    const client = new SessionClient(() => sock);
    client.showPast([{ id: "u", role: "user", parts: [] }]);
    expect(client.getSnapshot()).toMatchObject({ messages: [{ id: "u" }], state: { started: true, stopped: true } });
    client.open();
    sock.openNow();
    sock.receive({ ...hello("t1"), messages: [], stopped: false });
    expect(client.getSnapshot()).toMatchObject({ messages: [], state: { threadId: "t1", stopped: false } });
    client.showPast([{ id: "late", role: "user", parts: [] }]);
    expect(client.getSnapshot().messages).toEqual([]);
  });

  it("queues prompts sent before the port opens or hello arrives, then flushes them in order on hello", () => {
    const sock = makeSocket(0);
    const client = new SessionClient(() => sock);

    client.open();
    // Sent right after start() resolves, before dialSessionPort finishes transferring the MessagePort.
    client.send({ type: "send", text: "first prompt" });
    expect(sock.sent).toEqual([]);

    // Port opens, still waiting for server hello.
    sock.openNow();
    client.send({ type: "set-mode", mode: "plan" });
    expect(sock.sent).toEqual([]);

    // Hello arrives -> both queued messages flush in order.
    sock.receive(hello("t1"));
    expect(sock.sent.map((s) => JSON.parse(s))).toEqual([
      { type: "send", text: "first prompt" },
      { type: "set-mode", mode: "plan" },
    ]);

    // Subsequent sends go out immediately.
    client.send({ type: "send", text: "follow up" });
    expect(sock.sent.map((s) => JSON.parse(s))).toHaveLength(3);
  });

  it("keeps queued messages across close() + open() when a session transitions to running", () => {
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });

    client.send({ type: "send", text: "queued before open" });
    client.close();
    client.open();
    const active = sockets.at(-1);
    expect(active).toBeDefined();
    active?.openNow();
    active?.receive(hello("t1"));
    expect(active?.sent.map((s) => JSON.parse(s))).toEqual([{ type: "send", text: "queued before open" }]);
  });

  it("drops stale offline messages with a visible error when hello reports a different threadId", () => {
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });

    client.open();
    sockets[0]?.openNow();
    sockets[0]?.receive(hello("thread-a"));

    // Disconnect, type a message while offline for thread-a, then reconnect to a different thread-b.
    client.close();
    client.send({ type: "send", text: "stale prompt" });
    client.open();
    sockets[1]?.openNow();
    sockets[1]?.receive(hello("thread-b"));

    expect(sockets[1]?.sent).toEqual([]);
    expect(client.getSnapshot().state.error).toMatch(/session changed/i);
  });

  it("sends what you write once a session that stopped is started again, on its new thread", () => {
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });
    client.open();
    sockets[0]?.openNow();
    sockets[0]?.receive(hello("thread-a"));
    client.close();
    client.open();
    client.sendChat("Go on");
    sockets[1]?.openNow();
    sockets[1]?.receive(hello("thread-b"));
    expect(sockets[1]?.sent.map((m) => JSON.parse(m))).toEqual([{ type: "send", text: "Go on" }]);
    expect(client.getSnapshot().state.error).toBeNull();
  });

  it("surfaces an error instead of dropping silently when the offline outbox is full", () => {
    const sock = makeSocket(0);
    const client = new SessionClient(() => sock);
    client.open();
    for (let i = 0; i < 100; i += 1) client.send({ type: "send", text: `m-${i}` });
    expect(client.getSnapshot().state.error).toBeNull();

    client.send({ type: "send", text: "overflow" });
    expect(client.getSnapshot().state.error).toMatch(/could not be queued/i);
  });

  it("reconnects with backoff after an unexpected close, flushes queued prompts, and stops on explicit close", () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });

    client.open();
    client.send({ type: "send", text: "survives transient drop" });
    sockets[0]?.drop();
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    sockets[1]?.openNow();
    sockets[1]?.receive(hello("t1"));
    expect(sockets[1]?.sent.map((s) => JSON.parse(s))).toEqual([{ type: "send", text: "survives transient drop" }]);

    // Explicit close stops further reconnects.
    client.close();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
  });
});

describe("SessionClient against real SessionHub", () => {
  it("delivers the first prompt sent before the port connects to an attached agent and renders it in chat", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    const { sent, agent } = fakeAgent();
    hub.attachAgent(agent);

    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    // Exact race when creating a new session: send() runs before dialSessionPort delivers the MessagePort.
    client.send({ type: "send", text: "Fix the top toolbar" });
    expect(sent).toEqual([]);

    deliverPort();
    expect(sent).toEqual(["Fix the top toolbar"]);
    const userTexts = client
      .getSnapshot()
      .messages.filter((m) => m.role === "user")
      .flatMap((m) => m.parts.filter((p) => p.type === "text").map((p) => p.content));
    expect(userTexts).toEqual(["Fix the top toolbar"]);
  });

  it("Send now takes a queued message out of the queue and into the running turn", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    const { sent, steered, agent } = fakeAgent();
    hub.attachAgent(agent);
    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    deliverPort();

    client.sendChat("Fix the top toolbar");
    client.handleInbound({ type: "agui", chunk: { type: "RUN_STARTED" } });
    client.sendChat("Also the sidebar");
    const queued = client.getSnapshot().queue;
    expect(queued.map((q) => q.text)).toEqual(["Also the sidebar"]);

    client.sendQueuedNow(queued[0]?.id ?? "");
    expect(client.getSnapshot().queue).toEqual([]);
    expect(sent).toEqual(["Fix the top toolbar"]);
    expect(steered).toEqual(["Also the sidebar"]);
    const userTexts = client
      .getSnapshot()
      .messages.filter((m) => m.role === "user")
      .flatMap((m) => m.parts.filter((p) => p.type === "text").map((p) => p.content));
    expect(userTexts).toEqual(["Fix the top toolbar", "Also the sidebar"]);
  });

  it("holds the first prompt until the agent attaches (e.g. after folder trust) and submits it once attached", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    const { sent, agent } = fakeAgent();

    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    client.send({ type: "send", text: "First prompt waiting on trust" });
    deliverPort();

    // Hub holds the prompt while waiting for folder trust / agent startup.
    expect(sent).toEqual([]);
    hub.attachAgent(agent);
    expect(sent).toEqual(["First prompt waiting on trust"]);
    const userTexts = client
      .getSnapshot()
      .messages.filter((m) => m.role === "user")
      .flatMap((m) => m.parts.filter((p) => p.type === "text").map((p) => p.content));
    expect(userTexts).toEqual(["First prompt waiting on trust"]);
  });
});

/** A client on an open socket whose hello has arrived, so sends go straight out. */
function connected() {
  const sock = makeSocket(0);
  const client = new SessionClient(() => sock);
  client.open();
  sock.openNow();
  sock.receive(hello("t1"));
  const sends = () => sock.sent.map((s) => JSON.parse(s) as { type: string; text?: string });
  return { client, sock, sends };
}

const chunk = (type: string, extra: Record<string, unknown> = {}) => ({ type: "agui", chunk: { type, ...extra } });

describe("SessionClient subagents", () => {
  it("keeps one entry per agent, in the order they started, as the hub reports changes", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    deliverPort();

    const agent = { id: "a", status: "running" } as SubagentInfo;
    hub.setSubagent(agent);
    hub.setSubagent({ ...agent, id: "b" });
    hub.setSubagent({ ...agent, status: "completed" });
    expect(client.getSnapshot().state.subagents.map((s) => [s.id, s.status])).toEqual([
      ["a", "completed"],
      ["b", "running"],
    ]);
  });
});

describe("SessionClient subagent notes", () => {
  it("count up each time the hub says a note was sent", () => {
    const hub = new SessionHub({ context: { cwd: "/tmp/project", sessionId: null, forkOf: null } });
    hub.attachAgent(fakeAgent().agent);
    const { client, deliverPort } = pairWithHub(hub);
    client.open();
    deliverPort();
    hub.setSubagent({ id: "a", status: "running", description: "Find it", steps: [] } as unknown as SubagentInfo);

    client.send({ type: "subagent-note", id: "a", text: "skip the tests", pins: [] });
    expect(client.getSnapshot().state.noteSent).toEqual({ id: "a", n: 1 });
    client.send({ type: "subagent-note", id: "a", text: "and the docs", pins: [] });
    expect(client.getSnapshot().state.noteSent).toEqual({ id: "a", n: 2 });
  });
});

describe("a turn MoonVane closed in the middle of", () => {
  const turn = (id: string, end: "done" | "stopped", last: unknown) => [
    {
      id,
      role: "user",
      parts: [{ type: "text", content: "Fix it" }],
      metadata: { mvTurn: { startedAt: 1, endedAt: 2, end } },
    },
    { id: `${id}-a`, role: "assistant", parts: [last] },
  ];
  const call = { type: "tool-call", id: "c", name: "Bash", arguments: "{}", state: "input-complete" };
  const said = { type: "text", content: "Fixed." };
  const open = (messages: unknown[], by: "quit" | "crash" | undefined) => {
    const client = new SessionClient(() => makeSocket() as never);
    client.cutOff(by);
    client.handleInbound(hello("t", { messages }));
    const info = () =>
      client
        .getSnapshot()
        .messages.map((m) => m.metadata?.mvTurn)
        .filter(Boolean);
    return { client, info };
  };

  it("says so, also once another turn followed it", () => {
    const { client, info } = open(turn("m1", "stopped", call), "quit");
    expect([client.getSnapshot().cut, info()]).toEqual(["quit", [expect.objectContaining({ cut: "quit" })]]);
    client.cutOff(undefined);
    client.handleInbound(hello("t", { messages: [...turn("m1", "stopped", call), ...turn("m2", "done", said)] }));
    expect(client.getSnapshot().cut).toBeNull();
    expect(info()).toEqual([expect.objectContaining({ cut: "quit" }), { startedAt: 1, endedAt: 2, end: "done" }]);
  });

  it("isn't done after a crash, which Claude Code stores nothing of, unless Claude got to its end", () => {
    const cut = open(turn("m1", "done", call), "crash");
    expect(cut.info()).toEqual([expect.objectContaining({ end: "stopped", cut: "crash" })]);
    const over = open(turn("m1", "done", said), "crash");
    expect([over.client.getSnapshot().cut, over.info()]).toEqual([null, [{ startedAt: 1, endedAt: 2, end: "done" }]]);
  });

  it("still says so as the next turn starts, and not of that one", () => {
    const messages = turn("m1", "stopped", call);
    const { client, info } = open(messages, "quit");
    const next = { id: "m2", role: "user", parts: [], metadata: { mvTurn: { startedAt: 3 } } };
    const snapshot = { type: "MESSAGES_SNAPSHOT", messages: [...messages, next] };
    client.handleInbound({ type: "chunk", chunk: snapshot } as never);
    expect(info()).toEqual([expect.objectContaining({ cut: "quit" }), { startedAt: 3 }]);
    expect(client.getSnapshot().cut).toBeNull();
  });

  it("leaves a turn that was over as it was when only what ran beside it was cut off", () => {
    const client = new SessionClient(() => makeSocket() as never);
    client.cutOff("quit", true);
    client.handleInbound(hello("t", { messages: turn("m1", "done", said) }));
    const { cut, messages } = client.getSnapshot();
    expect([cut, messages[0]?.metadata?.mvTurn]).toEqual(["quit", { startedAt: 1, endedAt: 2, end: "done" }]);
  });
});

describe("SessionClient chat queue", () => {
  it("a message sent during a turn waits, and goes out when the turn finishes or fails, one per turn", () => {
    const { client, sends } = connected();
    client.sendChat("first");
    client.handleInbound(chunk("RUN_STARTED"));
    client.sendChat("second");
    client.sendChat("third");
    expect(sends().map((m) => m.text)).toEqual(["first"]);

    client.handleInbound(chunk("RUN_FINISHED"));
    expect(sends().map((m) => m.text)).toEqual(["first", "second"]);
    expect(client.getSnapshot().queue.map((q) => q.text)).toEqual(["third"]);

    client.handleInbound(chunk("RUN_STARTED"));
    client.handleInbound(chunk("RUN_ERROR", { message: "Overloaded" }));
    expect(sends().map((m) => m.text)).toEqual(["first", "second", "third"]);
    expect(client.getSnapshot().queue).toEqual([]);
  });
});

describe("SessionClient streaming", () => {
  const parts = (client: SessionClient) =>
    client.getSnapshot().messages.map((m) => [m.role, m.parts.map((p) => [p.type, "content" in p ? p.content : ""])]);
  /** What Claude Code's adapter sends for a call: its input in pieces, then whole. */
  const call = (id: string, parentMessageId: string) => [
    chunk("TOOL_CALL_START", { toolCallId: id, toolCallName: "Bash", parentMessageId }),
    chunk("TOOL_CALL_ARGS", { toolCallId: id, delta: '{"command":' }),
    chunk("TOOL_CALL_ARGS", { toolCallId: id, delta: '"npm test"}' }),
    chunk("TOOL_CALL_END", { toolCallId: id, toolCallName: "Bash", input: { command: "npm test" } }),
  ];
  const words = (messageId: string, delta: string) => [
    chunk("TEXT_MESSAGE_START", { messageId, role: "assistant" }),
    chunk("TEXT_MESSAGE_CONTENT", { messageId, delta }),
    chunk("TEXT_MESSAGE_END", { messageId }),
  ];
  const receive = (client: SessionClient, msgs: unknown[]) => {
    for (const msg of msgs) client.handleInbound(msg as Record<string, unknown>);
  };

  it("builds streamed thinking and text into one assistant message, a new part each time the kind changes", () => {
    const { client } = connected();
    client.sendChat("Explain");
    receive(client, [
      chunk("REASONING_MESSAGE_CONTENT", { messageId: "r1", delta: "Let me " }),
      chunk("REASONING_MESSAGE_CONTENT", { messageId: "r1", delta: "think." }),
      chunk("TEXT_MESSAGE_START", { messageId: "m1", role: "assistant" }),
      chunk("TEXT_MESSAGE_CONTENT", { messageId: "m1", delta: "It " }),
      chunk("TEXT_MESSAGE_CONTENT", { messageId: "m1", delta: "works." }),
    ]);

    expect(parts(client)).toEqual([
      ["user", [["text", "Explain"]]],
      [
        "assistant",
        [
          ["thinking", "Let me think."],
          ["text", "It works."],
        ],
      ],
    ]);
  });

  it("starts a new assistant message after the user's next message", () => {
    const { client } = connected();
    receive(client, words("m1", "One"));
    client.sendChat("Next");
    receive(client, words("m2", "Two"));

    expect(parts(client)).toEqual([
      ["assistant", [["text", "One"]]],
      ["user", [["text", "Next"]]],
      ["assistant", [["text", "Two"]]],
    ]);
  });

  it("shows a tool call while it runs, and its result, without waiting for a snapshot", () => {
    const { client } = connected();
    client.sendChat("Run the tests");
    receive(client, [...words("m1", "On it."), ...call("c1", "m1")]);
    const reply = () => client.getSnapshot().messages[1]?.parts;
    const bash = { type: "tool-call", id: "c1", name: "Bash", input: { command: "npm test" } };
    expect(reply()).toMatchObject([{ type: "text", content: "On it." }, bash]);

    receive(client, [chunk("TOOL_CALL_RESULT", { toolCallId: "c1", content: "2 failed", state: "output-error" })]);
    expect(reply()?.[2]).toMatchObject({ type: "tool-result", toolCallId: "c1", content: "2 failed", state: "error" });
  });

  it("draws nothing for the pieces of a call's input", () => {
    const { client } = connected();
    const [start, first, second, end] = call("c1", "m1");
    receive(client, [start]);
    let draws = 0;
    client.subscribe(() => draws++);
    receive(client, [first, second]);
    expect(draws).toBe(0);
    receive(client, [end]);
    expect(draws).toBe(1);
  });

  it("builds the same messages as the hub's transcript, so a snapshot moves nothing", () => {
    const { client } = connected();
    const transcript = new Transcript();
    const stream = [
      chunk("RUN_STARTED", { runId: "r", threadId: "t1" }),
      chunk("REASONING_MESSAGE_CONTENT", { messageId: "r1", delta: "Hm." }),
      ...words("m1", "On it."),
      ...call("c1", "m1"),
      chunk("TOOL_CALL_RESULT", { toolCallId: "c1", content: "ok" }),
      ...call("c2", "m2"),
      chunk("TOOL_CALL_RESULT", { toolCallId: "c2", content: "ok" }),
      ...words("m3", "Done."),
      chunk("RUN_FINISHED", { runId: "r", threadId: "t1", finishReason: "stop" }),
    ];
    receive(client, stream);
    for (const { chunk: c } of stream) transcript.addChunk(c as unknown as StreamChunk);

    const shape = (messages: readonly UIMessage[]) =>
      messages.map((m) => [
        m.id,
        m.parts.map((p) => {
          if (p.type === "tool-call") return [p.type, p.id, p.name, p.input, p.arguments];
          if (p.type === "tool-result") return [p.type, p.toolCallId, p.content, p.state];
          return [p.type, "content" in p ? p.content : ""];
        }),
      ]);
    expect(shape(client.getSnapshot().messages)).toEqual(shape(transcript.snapshot() as UIMessage[]));
  });

  it("goes on after a snapshot in the middle of the thinking, and keeps the earlier thinking", () => {
    const { client } = connected();
    receive(client, [chunk("REASONING_MESSAGE_CONTENT", { messageId: "r1", delta: "Plan" })]);
    const thinking = (content: string) => ({ type: "thinking", content });
    const snapshot = [{ id: "hub-1", role: "assistant", parts: [thinking("Plan")] }];
    receive(client, [
      chunk("MESSAGES_SNAPSHOT", { messages: snapshot }),
      chunk("REASONING_MESSAGE_CONTENT", { messageId: "r1", delta: " A." }),
      ...words("m1", "On it."),
      ...call("c1", "m1"),
      chunk("REASONING_MESSAGE_CONTENT", { messageId: "r2", delta: "Now B." }),
    ]);

    const { messages } = client.getSnapshot();
    expect(messages.map((m) => m.id)).toEqual(["m1"]);
    expect(messages[0]?.parts).toMatchObject([
      thinking("Plan A."),
      { type: "text", content: "On it." },
      { type: "tool-call", id: "c1" },
      thinking("Now B."),
    ]);
  });

  it("puts a result with its call when a message was sent into the turn in between", () => {
    const { client } = connected();
    receive(client, call("c1", "m1"));
    client.sendChat("Only the unit tests");
    receive(client, [chunk("TOOL_CALL_RESULT", { toolCallId: "c1", content: "ok" })]);

    expect(client.getSnapshot().messages.map((m) => m.parts.map((p) => p.type))).toEqual([
      ["tool-call", "tool-result"],
      ["text"],
    ]);
  });

  it("keeps writing above a message sent into the turn", () => {
    const { client } = connected();
    const messages = [
      { id: "u1", role: "user", parts: [{ type: "text", content: "Fix it" }] },
      { id: "hub-1", role: "assistant", parts: [{ type: "thinking", content: "Plan" }] },
      { id: "u2", role: "user", parts: [{ type: "text", content: "And test it" }], metadata: { mvSteered: true } },
    ];
    receive(client, [
      chunk("MESSAGES_SNAPSHOT", { messages }),
      chunk("REASONING_MESSAGE_CONTENT", { messageId: "r1", delta: " A." }),
      ...words("m1", "On it."),
    ]);

    expect(client.getSnapshot().messages.map((m) => m.id)).toEqual(["u1", "m1", "u2"]);
    expect(parts(client)[1]?.[1]).toEqual([
      ["thinking", "Plan A."],
      ["text", "On it."],
    ]);
  });

  it("starts a new message when Claude goes on by itself after a finished reply", () => {
    const { client } = connected();
    receive(client, [
      ...words("m1", "Started it in the background."),
      chunk("RUN_FINISHED", { runId: "r1" }),
      chunk("RUN_STARTED", { runId: "r2" }),
      chunk("REASONING_MESSAGE_CONTENT", { messageId: "r1", delta: "It ended." }),
      ...words("m2", "It is done."),
    ]);

    expect(parts(client)).toEqual([
      ["assistant", [["text", "Started it in the background."]]],
      [
        "assistant",
        [
          ["thinking", "It ended."],
          ["text", "It is done."],
        ],
      ],
    ]);
  });

  it("goes on with the call a reconnect found half written", () => {
    const { client, sock } = connected();
    const half = { type: "tool-call", id: "c1", name: "Bash", arguments: '{"com', state: "input-streaming" };
    sock.receive({ ...hello("t1"), messages: [{ id: "m1", role: "assistant", parts: [half] }], busy: true });
    receive(client, call("c1", "m1").slice(2));

    expect(client.getSnapshot().messages[0]?.parts).toMatchObject([
      { id: "c1", input: { command: "npm test" }, state: "input-complete" },
    ]);
  });

  it("goes on with the reply a reconnect found half written", () => {
    const { client, sock } = connected();
    const half = [{ id: "m1", role: "assistant", parts: [{ type: "text", content: "It " }] }];
    sock.receive({ ...hello("t1"), messages: half, busy: true });
    receive(client, [chunk("TEXT_MESSAGE_CONTENT", { messageId: "m1", delta: "works." })]);

    expect(parts(client)).toEqual([["assistant", [["text", "It works."]]]]);
  });
});

describe("SessionClient reconnect", () => {
  it("backs off between dials, says the session is unreachable after five that never open, and starts counting again on open", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });
    client.open();

    for (const wait of [500, 1_000, 2_000, 4_000]) {
      sockets.at(-1)?.drop();
      vi.advanceTimersByTime(wait - 1);
      const before = sockets.length;
      vi.advanceTimersByTime(1);
      expect(sockets.length).toBe(before + 1);
    }
    expect(client.getSnapshot().state.unreachable).toBe(false);
    sockets.at(-1)?.drop();
    expect(client.getSnapshot().state.unreachable).toBe(true);

    vi.advanceTimersByTime(8_000);
    sockets.at(-1)?.openNow();
    expect(client.getSnapshot().state).toMatchObject({ connected: true, unreachable: false });
    // An open counts the failures from zero again.
    sockets.at(-1)?.drop();
    expect(client.getSnapshot().state).toMatchObject({ connected: false, unreachable: false });
    client.close();
  });

  it("does not dial again once the session has stopped", () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const client = new SessionClient(() => {
      const s = makeSocket(0);
      sockets.push(s);
      return s;
    });
    client.open();
    sockets[0]?.openNow();
    sockets[0]?.receive(hello("t1"));
    sockets[0]?.receive({ type: "stopped", resumable: false });
    sockets[0]?.drop();

    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });
});

describe("dialSessionPort", () => {
  const connects: (string | undefined)[] = [];
  const channels: MessageChannel[] = [];

  function setupBridge() {
    connects.length = 0;
    (window as { moonvane?: unknown }).moonvane = { connect: (id?: string) => void connects.push(id) };
  }

  /** What the preload does with main's port. jsdom's window.postMessage sets neither source nor origin, so dispatch. */
  function replyPort(sessionId: string | null, origin = location.origin): MessageChannel {
    const ch = new MessageChannel();
    channels.push(ch);
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "moonvane:session-port", sessionId, port: ch.port1 },
        origin,
        source: window,
      }),
    );
    return ch;
  }

  function track(sock: SessionSocket) {
    const events: string[] = [];
    sock.onopen = () => events.push("open");
    sock.onclose = () => events.push("close");
    sock.onmessage = (e) => events.push(`message:${String(e.data)}`);
    return events;
  }

  const closedSoon = (port: MessagePort) =>
    new Promise<void>((resolve) => port.addEventListener("close", () => resolve(), { once: true }));
  const tick = () => new Promise((r) => setTimeout(r, 10));

  afterEach(() => {
    for (const ch of channels.splice(0)) {
      ch.port1.close();
      ch.port2.close();
    }
    delete (window as { moonvane?: unknown }).moonvane;
  });

  it("asks main for each session's port and hands each port to the socket that asked for it", async () => {
    setupBridge();
    const a = dialSessionPort("a");
    const b = dialSessionPort("b");
    const aEvents = track(a);
    const bEvents = track(b);
    await Promise.resolve();
    expect(connects).toEqual(["a", "b"]);

    const chB = replyPort("b");
    expect(bEvents).toEqual(["open"]);
    expect(aEvents).toEqual([]);
    const chA = replyPort("a");
    expect(aEvents).toEqual(["open"]);

    const got = new Promise((resolve) => {
      chB.port2.onmessage = (m) => resolve(m.data);
    });
    b.send("to b");
    expect(await got).toBe("to b");
    chA.port2.postMessage("from a");
    await tick();
    expect(aEvents).toEqual(["open", "message:from a"]);
    a.close();
    b.close();
  });

  it("ignores a port reply from another origin, and takes the one from its own", async () => {
    setupBridge();
    const a = dialSessionPort("a");
    const events = track(a);
    await Promise.resolve();
    replyPort("a", "http://evil.example");
    expect(events).toEqual([]);
    replyPort("a");
    expect(events).toEqual(["open"]);
    a.close();
  });

  it("gives a port for a session nobody named to a socket that asked for any, and one without a session id to the first", async () => {
    setupBridge();
    const named = dialSessionPort("a");
    const any = dialSessionPort();
    const namedEvents = track(named);
    const anyEvents = track(any);
    await Promise.resolve();
    expect(connects).toEqual(["a", undefined]);

    replyPort("new-session");
    expect(anyEvents).toEqual(["open"]);
    expect(namedEvents).toEqual([]);

    replyPort(null);
    expect(namedEvents).toEqual(["open"]);
    named.close();
    any.close();
  });

  it("closes a port that no socket is waiting for", async () => {
    setupBridge();
    const a = dialSessionPort("a");
    const events = track(a);
    await Promise.resolve();
    const stray = replyPort("b");
    await closedSoon(stray.port2);
    expect(events).toEqual([]);
    replyPort("a");
    expect(events).toEqual(["open"]);
    a.close();
  });

  it("a socket closed before its port arrives never asks main, or closes the port when it comes", async () => {
    setupBridge();
    const early = dialSessionPort("a");
    const earlyEvents = track(early);
    early.close();
    await Promise.resolve();
    expect(connects).toEqual([]);
    expect(earlyEvents).toEqual(["close"]);

    const late = dialSessionPort("b");
    const lateEvents = track(late);
    await Promise.resolve();
    expect(connects).toEqual(["b"]);
    late.close();
    const ch = replyPort("b");
    await closedSoon(ch.port2);
    expect(lateEvents).toEqual(["close"]);
  });

  it("closes the socket when main has no port for it, or when the port closes", async () => {
    setupBridge();
    const none = dialSessionPort("a");
    const noneEvents = track(none);
    await Promise.resolve();
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "moonvane:session-port", sessionId: "a", port: null },
        origin: location.origin,
        source: window,
      }),
    );
    expect(noneEvents).toEqual(["close"]);
    expect(none.readyState).toBe(3);

    const open = dialSessionPort("b");
    const openEvents = track(open);
    await Promise.resolve();
    const ch = replyPort("b");
    ch.port2.close();
    // The port tells its other end in its own time, which a busy machine makes long.
    await vi.waitFor(() => expect(openEvents).toEqual(["open", "close"]));
  });

  it("stops listening for port replies once no socket is waiting and none is in flight", async () => {
    setupBridge();
    const removed = vi.spyOn(window, "removeEventListener");
    const a = dialSessionPort("a");
    const b = dialSessionPort("b");
    await Promise.resolve();
    replyPort("a");
    expect(removed).not.toHaveBeenCalledWith("message", expect.any(Function));
    replyPort("b");
    expect(removed).toHaveBeenCalledWith("message", expect.any(Function));
    a.close();
    b.close();
    removed.mockRestore();
  });

  it("createSession talks to its session over the port main hands back", async () => {
    setupBridge();
    const client = createSession("s-1");
    client.open();
    await Promise.resolve();
    expect(connects).toEqual(["s-1"]);
    const ch = replyPort("s-1");
    const got = new Promise((resolve) => {
      ch.port2.onmessage = (m) => resolve(JSON.parse(String(m.data)));
    });
    ch.port2.postMessage(JSON.stringify(hello("t1")));
    await tick();
    expect(client.getSnapshot().state).toMatchObject({ connected: true, threadId: "t1" });

    client.sendChat("hi");
    expect(await got).toEqual({ type: "send", text: "hi" });
    client.close();
  });
});
