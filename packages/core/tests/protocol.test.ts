import { describe, expect, it } from "vitest";
import {
  answerMsgOf,
  contextMsgOf,
  coordinatedMsgOf,
  feedMsgOf,
  hostMsgOf,
  phaseDoneReplyMsgOf,
  poolHostMsgOf,
  poolMainMsgOf,
  proposedMsgOf,
  sayMsgOf,
  startedMsgOf,
  trustedMsgOf,
  unsayMsgOf,
} from "../src/protocol.js";

describe("protocol edge parsers", () => {
  it("parses valid HostMsg variants and rejects malformed payloads", () => {
    const card = { id: "c1", kind: "approval" as const, tool: "Bash", detail: "ls", rule: null };
    expect(hostMsgOf({ type: "ready" })).toEqual({ type: "ready" });
    expect(hostMsgOf({ type: "session", id: "abc" })).toEqual({ type: "session", id: "abc" });
    expect(hostMsgOf({ type: "session", id: null })).toEqual({ type: "session", id: null });
    expect(hostMsgOf({ type: "told", id: "c2" })).toEqual({ type: "told", id: "c2" });
    expect(hostMsgOf({ type: "turn" })).toEqual({ type: "turn" });
    expect(hostMsgOf({ type: "idle" })).toEqual({ type: "idle" });
    expect(hostMsgOf({ type: "background", running: true })).toEqual({ type: "background", running: true });
    expect(hostMsgOf({ type: "doing", call: null })).toEqual({ type: "doing", call: null });
    const call = { name: "Bash", description: "Run the tests" };
    expect(hostMsgOf({ type: "doing", call })).toEqual({ type: "doing", call });
    expect(hostMsgOf({ type: "phase-done" })).toEqual({ type: "phase-done" });
    expect(hostMsgOf({ type: "phase-done", ask: 3 })).toEqual({ type: "phase-done", ask: 3 });
    expect(hostMsgOf({ type: "phase-done", ask: "3" })).toBeNull();
    expect(phaseDoneReplyMsgOf({ type: "phase-done-reply", ask: 1, ok: true })).toEqual({
      type: "phase-done-reply",
      ask: 1,
      ok: true,
    });
    const refused = {
      type: "phase-done-reply",
      ask: 2,
      ok: false,
      phase: 2,
      name: "Checkout screens",
      file: "docs/plan.md",
      open: ["Cart", "Pay"],
    };
    expect(phaseDoneReplyMsgOf({ ...refused, extra: 1 })).toEqual(refused);
    for (const bad of [
      null,
      { type: "phase-done-reply", ask: "1", ok: true },
      { ...refused, open: [1] },
      { ...refused, phase: "2" },
    ]) {
      expect(phaseDoneReplyMsgOf(bad)).toBeNull();
    }
    expect(hostMsgOf({ type: "work" })).toEqual({ type: "work" });
    expect(hostMsgOf({ type: "sent", text: "Do phase 2" })).toEqual({ type: "sent", text: "Do phase 2" });
    expect(hostMsgOf({ type: "work-done" })).toEqual({ type: "work-done" });
    expect(hostMsgOf({ type: "interrupted" })).toEqual({ type: "interrupted" });
    const report = { type: "report", done: "The export", left: "", learned: "" };
    expect(hostMsgOf({ ...report, more: 1 })).toEqual(report);
    expect(hostMsgOf({ ...report, done: " " })).toBeNull();
    expect(hostMsgOf({ ...report, left: undefined })).toBeNull();
    const asked = { question: "Which?", at: 5 };
    expect(hostMsgOf({ type: "asked", asked })).toEqual({ type: "asked", asked });
    expect(hostMsgOf({ type: "asked", asked: null })).toEqual({ type: "asked", asked: null });
    const spent = { type: "spent", usd: 0.42, tokens: 1200 };
    expect(hostMsgOf(spent)).toEqual(spent);
    const reading = { window: "five_hour", utilization: 80, resetsAt: null, status: "allowed" };
    const read = { type: "rate-limits", rateLimits: [reading, { ...reading, utilization: null, resetsAt: 5 }] };
    expect(hostMsgOf(read)).toEqual(read);
    expect(hostMsgOf({ type: "trust", cwd: "/a", fingerprint: "fp" })).toEqual({
      type: "trust",
      cwd: "/a",
      fingerprint: "fp",
    });
    expect(hostMsgOf({ type: "cards", cards: [card] })).toEqual({ type: "cards", cards: [card] });
    expect(hostMsgOf({ type: "card", card })).toEqual({ type: "card", card });
    expect(hostMsgOf({ type: "card-closed", id: "c1", outcome: { cancelled: "stopped" } })).toEqual({
      type: "card-closed",
      id: "c1",
      outcome: { cancelled: "stopped" },
    });
    expect(hostMsgOf({ type: "card-closed", id: "c1", outcome: "bad" })).toEqual({ type: "card-closed", id: "c1" });

    for (const bad of [
      null,
      "ready",
      { type: "unknown" },
      { type: "session", id: 1 },
      { type: "told" },
      { type: "sent" },
      { type: "asked" },
      { type: "background" },
      { type: "doing" },
      { type: "doing", call: { description: "No tool" } },
      { type: "asked", asked: { question: "Which?" } },
      { type: "spent", usd: 0, tokens: 1 },
      { type: "spent", usd: Number.NaN, tokens: 1 },
      { type: "spent", usd: -1, tokens: 1 },
      { type: "spent", usd: 1 },
      { type: "spent", usd: 1, tokens: -1 },
      { type: "rate-limits" },
      { type: "rate-limits", rateLimits: [{ window: "five_hour", utilization: "80", resetsAt: 5, status: "allowed" }] },
      { type: "rate-limits", rateLimits: [{ window: "five_hour", utilization: 80, resetsAt: 5, status: "fine" }] },
      { type: "trust", cwd: "/a" },
      { type: "cards", cards: "none" },
      { type: "card", card: null },
      { type: "card-closed" },
    ]) {
      expect(hostMsgOf(bad)).toBeNull();
    }
  });

  it("parses a feed's ask and answer, for the feeds main reads alone", () => {
    const ask = { type: "feed", ask: 1, name: "azdo.prChecks" };
    expect(hostMsgOf({ ...ask, extra: 1 })).toEqual(ask);
    expect(hostMsgOf({ ...ask, name: "git.status" })).toBeNull();
    expect(hostMsgOf({ ...ask, ask: "1" })).toBeNull();
    const msg = { type: "feed", ask: 1, value: { pulls: [] } };
    expect(feedMsgOf(msg)).toEqual(msg);
    for (const bad of [null, { ...msg, ask: null }, { ...msg, value: null }, { ...msg, value: [] }]) {
      expect(feedMsgOf(bad)).toBeNull();
    }
  });

  it("parses what broke a turn or Claude Code", () => {
    const failed = { type: "failed", error: "API Error: 529", tries: 3, gone: false };
    expect(hostMsgOf({ ...failed, extra: 1 })).toEqual(failed);
    for (const bad of [{ error: null }, { tries: "3" }, { gone: undefined }]) {
      expect(hostMsgOf({ ...failed, ...bad })).toBeNull();
    }
  });

  it("parses a coordinator's ask and main's answer to it", () => {
    const ask = { type: "coordinate", ask: 1, call: { tool: "read_session", id: "2" } };
    expect(hostMsgOf({ ...ask, extra: 1 })).toEqual(ask);
    const list = { ...ask, call: { tool: "list_sessions" } };
    expect(hostMsgOf({ ...list, call: { tool: "list_sessions", id: "2" } })).toEqual(list);
    for (const call of [null, "list_sessions", { tool: "read_session" }, { tool: "stop_session", id: "2" }]) {
      expect(hostMsgOf({ ...ask, call })).toBeNull();
    }
    expect(hostMsgOf({ ...ask, ask: "1" })).toBeNull();

    const value = { type: "coordinated", ask: 1, value: { sessions: [] } };
    expect(coordinatedMsgOf({ ...value, extra: 1 })).toEqual(value);
    const refused = { type: "coordinated", ask: 1, error: "No session 2" };
    expect(coordinatedMsgOf(refused)).toEqual(refused);
    for (const bad of [null, { ...value, ask: "1" }, { ...value, value: [] }, { type: "coordinated", ask: 1 }]) {
      expect(coordinatedMsgOf(bad)).toBeNull();
    }
  });

  it("parses what a coordinator asks of words, and what is left of one that was rewound", () => {
    const ask = { type: "coordinate", ask: 1 };
    const message = {
      tool: "message_session",
      session: "3b60ae15",
      text: "Go on.",
      word: "0a1b2c3d",
      summary: "Told it.",
    };
    const passed = { tool: "pass_on", session: "3b60ae15", question: "Add it?", why: "nothing covers it", rule: "" };
    for (const call of [{ tool: "note_word", quote: "#4211 goes first" }, { tool: "list_words" }, message, passed])
      expect(hostMsgOf({ ...ask, call: { ...call, extra: 1 } })).toEqual({ ...ask, call });
    for (const call of [
      { tool: "note_word" },
      { tool: "toString" },
      ...["session", "text", "word", "summary"].map((part) => ({ ...message, [part]: undefined })),
      ...["session", "question", "why", "rule"].map((part) => ({ ...passed, [part]: undefined })),
    ])
      expect(hostMsgOf({ ...ask, call })).toBeNull();
    const rewound = { type: "rewound", left: ["Do #4211."] };
    expect(hostMsgOf({ ...rewound, extra: 1 })).toEqual(rewound);
    for (const left of [undefined, "Do #4211.", [1]]) expect(hostMsgOf({ ...rewound, left })).toBeNull();
  });

  it("parses what is asked of the notes", () => {
    const ask = { type: "coordinate", ask: 1 };
    const note = { tool: "write_note", subject: "Reports", line: "The tests take 4 minutes.", session: "3b60ae15" };
    for (const call of [note, { tool: "read_notes" }, { tool: "read_notes", subject: "Reports" }])
      expect(hostMsgOf({ ...ask, call: { ...call, extra: 1 } })).toEqual({ ...ask, call });
    for (const call of [
      { tool: "read_notes", subject: null },
      ...["subject", "line", "session"].map((part) => ({ ...note, [part]: undefined })),
    ])
      expect(hostMsgOf({ ...ask, call })).toBeNull();
  });

  it("parses what a session should know, and refuses one whose writer it can't read", () => {
    const context = { type: "context", id: "first-read", text: "Push 2 came" };
    expect(contextMsgOf({ ...context, extra: 1 })).toEqual(context);
    const signed = { ...context, by: { who: "moonvane", label: "notes" } };
    expect(contextMsgOf(signed)).toEqual(signed);
    for (const bad of [{ id: 1 }, { text: null }, { by: null }, { by: { who: "you", label: "notes" } }])
      expect(contextMsgOf({ ...context, ...bad })).toBeNull();
  });

  it("parses a proposal's ask, its card and its start, and refuses a session that isn't whole", () => {
    const session = { name: "#4211 Date filter", brief: "Fix it.", folder: "/shop-web", branch: "4211", owns: "a" };
    const ask = { type: "coordinate", ask: 1, call: { tool: "start_sessions", sessions: [session] } };
    expect(hostMsgOf({ ...ask, call: { ...ask.call, sessions: [{ ...session, extra: 1 }] } })).toEqual(ask);
    const kept = { ...ask.call, sessions: [{ ...session, uncommitted: true }] };
    expect(hostMsgOf({ ...ask, call: kept })).toEqual({ ...ask, call: kept });
    for (const sessions of [undefined, "all", [null], [session, { ...session, brief: 1 }]]) {
      expect(hostMsgOf({ ...ask, call: { ...ask.call, sessions } })).toBeNull();
    }

    const card = { id: "p1", kind: "proposal", mode: null, model: null, sessions: [] };
    expect(proposedMsgOf({ type: "proposed", ask: 1, card, extra: 1 })).toEqual({ type: "proposed", ask: 1, card });
    for (const bad of [null, { ...card, kind: "approval" }, { ...card, id: 1 }]) {
      expect(proposedMsgOf({ type: "proposed", ask: 1, card: bad })).toBeNull();
    }
    const started = { type: "started", id: "p1", start: ["Fix it."] };
    expect(startedMsgOf({ ...started, extra: 1 })).toEqual(started);
    for (const start of [undefined, "Fix it.", [1]]) expect(startedMsgOf({ ...started, start })).toBeNull();
  });

  it("parses SayMsg and refuses one that doesn't say who speaks", () => {
    const say = { type: "say", text: "Fix the date filter.", by: { who: "coordinator", label: "brief" } };
    expect(sayMsgOf({ ...say, extra: 1 })).toEqual(say);
    const wake = { at: 1, headline: "#4220 ended a turn", more: 2 };
    const waking = { ...say, by: { who: "moonvane", label: "wake", wake } };
    expect(sayMsgOf(waking)).toEqual(waking);
    const sent = { ...waking, by: { ...waking.by, wake: { ...wake, sent: 3 } } };
    expect(sayMsgOf(sent)).toEqual(sent);
    const opened = { ...sent, by: { ...sent.by, wake: { ...sent.by.wake, closedAt: 2 } } };
    expect(sayMsgOf(opened)).toEqual(opened);
    const again = { at: 2, error: "API Error: 529", tries: 3, left: "14 turns in", cut: true };
    for (const by of [
      { ...waking.by, again },
      { who: "moonvane", label: "restart", again: { at: 2 } },
    ]) {
      expect(sayMsgOf({ ...say, by })).toEqual({ ...say, by });
    }
    const under = { ...say, by: { who: "coordinator", label: "decided without you", word: "#4211 goes first" } };
    expect(sayMsgOf(under)).toEqual(under);
    const rule = { ...say, by: { ...under.by, word: "Go on after a restart", rule: true } };
    expect(sayMsgOf(rule)).toEqual(rule);
    expect(sayMsgOf({ ...under, by: { ...under.by, rule: "yes" } })).toEqual(under);
    const answer = { ...say, by: { who: "coordinator", label: "your answer", answered: 5 } };
    expect(sayMsgOf(answer)).toEqual(answer);
    for (const bad of [
      null,
      ...[null, "08:58", { ...wake, at: "08:58" }, { ...wake, more: undefined }].map((w) => ({
        ...waking,
        by: { ...waking.by, wake: w },
      })),
      { ...say, by: { ...waking.by, again: { error: "API Error: 529" } } },
      { ...say, text: 1 },
      { type: "say", text: "Hi" },
      { ...say, by: { who: "you", label: "brief" } },
      { ...say, by: { who: "moonvane" } },
      { ...under, by: { ...under.by, word: 1 } },
      { ...answer, by: { ...answer.by, answered: "13:22" } },
    ]) {
      expect(sayMsgOf(bad)).toBeNull();
    }
  });

  it("parses what takes a message back, and what a host says of the messages it was sent", () => {
    const by = { who: "moonvane", label: "taken back", takenBack: 5 };
    const say = { type: "say", text: "It no longer stands.", by, id: "d1-back" };
    expect(sayMsgOf({ ...say, extra: 1 })).toEqual(say);
    const unsay = { type: "unsay", id: "d1", instead: say };
    expect(unsayMsgOf({ ...unsay, extra: 1 })).toEqual(unsay);
    for (const bad of [
      { ...unsay, id: undefined },
      { ...unsay, instead: "It no longer stands." },
      { ...unsay, instead: { ...say, id: 1 } },
      { ...unsay, instead: { ...say, by: { ...by, takenBack: "12:12" } } },
    ])
      expect(unsayMsgOf(bad)).toBeNull();
    for (const told of [{ type: "said" }, { type: "said", id: "d1" }, { type: "withdrawn", id: "d1" }])
      expect(hostMsgOf({ ...told, extra: 1 })).toEqual(told);
    expect(hostMsgOf({ type: "withdrawn" })).toBeNull();
  });

  it("parses AnswerMsg and drops extra fields or wrong shapes", () => {
    const answer = { type: "answer", id: "a", answer: { decision: "allow" } };
    expect(answerMsgOf({ ...answer, extra: 1 })).toEqual(answer);
    for (const bad of [null, "x", { ...answer, type: "send" }, { ...answer, id: 1 }, { ...answer, answer: null }]) {
      expect(answerMsgOf(bad)).toBeNull();
    }
  });

  it("parses PoolMainMsg and rejects malformed control messages", () => {
    expect(poolMainMsgOf({ type: "stop", id: "1", extra: true })).toEqual({ type: "stop", id: "1" });
    expect(poolMainMsgOf({ type: "spawn", id: "2", cwd: "/a", args: ["--mode=plan"], trusted: "{}" })).toEqual({
      type: "spawn",
      id: "2",
      cwd: "/a",
      args: ["--mode=plan"],
      trusted: "{}",
    });
    expect(
      poolMainMsgOf({ type: "spawn", id: "2", cwd: "/a", args: ["--mode=plan"], trusted: "{}", token: "tok-123" }),
    ).toEqual({
      type: "spawn",
      id: "2",
      cwd: "/a",
      args: ["--mode=plan"],
      trusted: "{}",
      token: "tok-123",
    });
    for (const bad of [
      null,
      "stop",
      { type: "stop", id: 1 },
      { type: "spawn", id: "1", cwd: "/a", args: [1], trusted: "{}" },
      { type: "spawn", id: "1", cwd: "/a", args: [], trusted: null },
      { type: "spawn", id: "1", cwd: "/a", args: [], trusted: "{}", token: 42 },
      { type: "spawn", id: "1", args: [], trusted: "{}" },
      { type: "other", id: "1" },
    ]) {
      expect(poolMainMsgOf(bad)).toBeNull();
    }
  });

  it("parses PoolHostMsg and rejects malformed pool replies", () => {
    expect(poolHostMsgOf({ type: "log", id: "1", stream: "stdout", text: "hi\n" })).toEqual({
      type: "log",
      id: "1",
      stream: "stdout",
      text: "hi\n",
    });
    expect(poolHostMsgOf({ type: "log", id: "1", stream: "stderr", text: "err\n" })).toEqual({
      type: "log",
      id: "1",
      stream: "stderr",
      text: "err\n",
    });
    expect(poolHostMsgOf({ type: "exit", id: "1", code: 0 })).toEqual({ type: "exit", id: "1", code: 0 });
    for (const bad of [
      null,
      "exit",
      { type: "log", id: "1", stream: "other", text: "hi" },
      { type: "log", id: "1", stream: "stdout", text: 5 },
      { type: "exit", id: "1", code: "0" },
      { type: "exit", id: "1", code: Number.POSITIVE_INFINITY },
      { type: "exit", id: 1, code: 0 },
    ]) {
      expect(poolHostMsgOf(bad)).toBeNull();
    }
  });

  it("parses queued HostMsg counts and rejects invalid counts", () => {
    expect(hostMsgOf({ type: "queued", count: 0 })).toEqual({ type: "queued", count: 0 });
    expect(hostMsgOf({ type: "queued", count: 3, extra: true })).toEqual({ type: "queued", count: 3 });
    for (const bad of [
      { type: "queued" },
      { type: "queued", count: -1 },
      { type: "queued", count: 1.5 },
      { type: "queued", count: "2" },
    ]) {
      expect(hostMsgOf(bad)).toBeNull();
    }
  });

  it("parses plan-scoped trust fields on trust, trusted, and spawn messages (PL7)", () => {
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1" })).toEqual({
      type: "trust",
      cwd: "/repo",
      fingerprint: "fp1",
    });
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1", remember: true })).toEqual({
      type: "trust",
      cwd: "/repo",
      fingerprint: "fp1",
      remember: true,
    });
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1", remember: false })).toEqual({
      type: "trust",
      cwd: "/repo",
      fingerprint: "fp1",
      remember: false,
    });
    expect(hostMsgOf({ type: "trust", cwd: "/repo", fingerprint: "fp1", remember: "yes" })).toBeNull();

    expect(trustedMsgOf({ type: "trusted", folders: { "/a": "fp1" } })).toEqual({
      type: "trusted",
      folders: { "/a": "fp1" },
    });
    expect(trustedMsgOf({ type: "trusted", folders: {}, planFolders: { "/b": "fp2" } })).toEqual({
      type: "trusted",
      folders: {},
      planFolders: { "/b": "fp2" },
    });
    for (const bad of [
      { type: "trusted", folders: [] },
      { type: "trusted", folders: {}, planFolders: null },
      { type: "trusted", folders: {}, planFolders: [] },
      { type: "trusted", folders: {}, planFolders: { "/b": 123 } },
      { type: "trusted", folders: {}, planFolders: { "/b": null } },
    ]) {
      expect(trustedMsgOf(bad)).toBeNull();
    }

    expect(
      poolMainMsgOf({
        type: "spawn",
        id: "3",
        cwd: "/repo",
        args: [],
        trusted: "{}",
        planTrusted: '{"/repo":"fp1"}',
      }),
    ).toEqual({
      type: "spawn",
      id: "3",
      cwd: "/repo",
      args: [],
      trusted: "{}",
      planTrusted: '{"/repo":"fp1"}',
    });
    expect(
      poolMainMsgOf({ type: "spawn", id: "3", cwd: "/repo", args: [], trusted: "{}", planTrusted: 42 }),
    ).toBeNull();
  });
});
