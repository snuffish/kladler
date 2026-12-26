// Host-port bridge: connects Electron's utilityProcess parentPort (or pool MessagePort)
// to SessionHub, projecting cards, blocking DSL surfaces, turns, sessions, and spend to main.

import { existsSync, realpathSync } from "node:fs";
import { writeStderr } from "../lifecycle.js";
import type { HostPort, TabPort } from "../pool.js";
import {
  answerMsgOf,
  type ContextMsg,
  codeDrawingsMsgOf,
  contextMsgOf,
  coordinatedMsgOf,
  feedMsgOf,
  followMsgOf,
  type HostMsg,
  type PhaseDoneReplyMsg,
  phaseDoneReplyMsgOf,
  proposedMsgOf,
  type RateLimit,
  sayMsgOf,
  startedMsgOf,
  surfaceReplyMsgOf,
  type TrustedMsg,
  trustedMsgOf,
  unsayMsgOf,
  writeMsgOf,
} from "../protocol.js";
import { SESSION_CAPS } from "./caps.js";
import type { SessionHub, SessionServerMsg } from "./hub.js";
import type { SessionClient } from "./hub-core.js";

function hostMsgsOf(msg: SessionServerMsg): HostMsg[] {
  switch (msg.type) {
    case "hello":
      return [{ type: "cards", cards: msg.cards }];
    case "context":
      return msg.context.sessionId ? [{ type: "session", id: msg.context.sessionId }] : [];
    case "card":
      return [{ type: "card", card: msg.card }];
    case "card-closed":
      return [{ type: "card-closed", id: msg.id, ...(msg.outcome ? { outcome: msg.outcome } : {}) }];
    case "busy":
      return [{ type: msg.busy ? "turn" : "idle" }];
    default:
      return [];
  }
}

function isPlan(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as Record<string, unknown>).type === "plan";
}

function isTab(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as Record<string, unknown>).type === "tab";
}

/** Takes what main sends for what the host asked it, a surface's feed or a coordinator's tool; false for anything else. */
function takesAnswer(hub: SessionHub, data: unknown): boolean {
  const feed = feedMsgOf(data);
  if (feed) hub.mainFeeds.answer(feed);
  const coordinated = coordinatedMsgOf(data);
  if (coordinated) hub.coordinatorCalls.answer(coordinated);
  const proposed = proposedMsgOf(data);
  if (proposed) hub.propose(proposed);
  const started = startedMsgOf(data);
  if (started) hub.cards.started(started.id, started.start);
  return [feed, coordinated, proposed, started].some((msg) => msg !== null);
}

/** Has MoonVane say what main sends, or take back what it said; false for anything else. */
function speaks(hub: SessionHub, data: unknown): boolean {
  const say = sayMsgOf(data);
  if (say) hub.say(say);
  const unsay = unsayMsgOf(data);
  if (unsay) hub.unsay(unsay);
  // What a phone asks for through main: a message of the user's, or the session's last turn.
  const write = writeMsgOf(data);
  if (write) hub.write(write);
  const follow = followMsgOf(data);
  if (follow) hub.follow(follow.on);
  return [say, unsay, write, follow].some((msg) => msg !== null);
}

/** What the host itself does with what main sends. */
type HostHears = {
  plan: () => void;
  context: (msg: ContextMsg) => void;
  trusted: (msg: TrustedMsg) => void;
  phaseDoneReply?: (msg: PhaseDoneReplyMsg) => void;
  codeDrawings: (on: boolean) => void;
};

/** Hands the host what is for it rather than for the hub; false for anything else. */
function reaches(on: HostHears, data: unknown): boolean {
  const plan = isPlan(data);
  if (plan) on.plan();
  const trusted = trustedMsgOf(data);
  if (trusted) on.trusted(trusted);
  const context = contextMsgOf(data);
  if (context) on.context(context);
  const phaseDoneReply = phaseDoneReplyMsgOf(data);
  if (phaseDoneReply) on.phaseDoneReply?.(phaseDoneReply);
  const code = codeDrawingsMsgOf(data);
  if (code) on.codeDrawings(code.on);
  return plan || trusted !== null || context !== null || phaseDoneReply !== null || code !== null;
}

/** Attaches one Electron renderer window tab to `hub` over a transferred `MessagePort`. */
export function connectTab(hub: SessionHub, port: TabPort): void {
  const client: SessionClient<SessionServerMsg> = { send: (msg) => port.postMessage(JSON.stringify(msg)) };
  port.on("message", (e) => {
    const text = String(e.data);
    if (text.length > SESSION_CAPS.tabMessage) {
      client.send({ type: "error", message: `A message over ${SESSION_CAPS.tabMessage} characters was refused.` });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      writeStderr(`moonvane: ignored non-JSON message from window: ${text.slice(0, 200)}\n`);
      return;
    }
    try {
      hub.handle(client, parsed);
    } catch (err) {
      client.send({ type: "error", message: (err as Error).message });
    }
  });
  port.on("close", () => hub.disconnect(client));
  port.start();
  hub.connect(client);
}

/**
 * Attaches Electron main as a host client on `hub`: forwards open cards, waiting DSL surfaces, turn/session events,
 * plan windows' readings and spend deltas to main, and routes inbound tab ports, `AnswerMsg`, `SurfaceReplyMsg`, `FeedMsg`, `CoordinatedMsg`,
 * `ProposedMsg`, `StartedMsg`, `ContextMsg`, `SayMsg`, `UnsayMsg`, `WriteMsg`, `FollowMsg`, `TrustedMsg`, `PhaseDoneReplyMsg`, `CodeDrawingsMsg` and `plan` messages.
 */
export function connectHostPort(hub: SessionHub, port: HostPort, on: HostHears): void {
  let reported = 0;
  let counted = 0;
  let read: readonly RateLimit[] = [];
  const client: SessionClient<SessionServerMsg> = {
    send: (msg) => {
      for (const out of hostMsgsOf(msg)) port.postMessage(out);
      if (msg.type !== "usage") return;
      const { rateLimits } = msg.usage;
      if (rateLimits !== read && rateLimits.length > 0) port.postMessage({ type: "rate-limits", rateLimits });
      read = rateLimits;
      if (msg.usage.costUsd === reported) return;
      const usd = msg.usage.costUsd > reported ? msg.usage.costUsd - reported : msg.usage.costUsd;
      reported = msg.usage.costUsd;
      const { input, output, cacheRead, cacheWrite } = msg.usage.tokens;
      const total = input + output + cacheRead + cacheWrite;
      const tokens = total >= counted ? total - counted : total;
      counted = total;
      if (usd > 0) port.postMessage({ type: "spent", usd, tokens });
    },
  };
  hub.connect(client);
  hub.surfaces.syncHost();
  port.on("message", (e) => {
    const tab = isTab(e.data) ? e.ports?.[0] : undefined;
    if (tab) {
      connectTab(hub, tab);
      return;
    }
    const msg = answerMsgOf(e.data) ?? surfaceReplyMsgOf(e.data);
    if (msg) {
      hub.handle(client, msg);
      return;
    }
    if (takesAnswer(hub, e.data)) return;
    if (speaks(hub, e.data)) return;
    if (reaches(on, e.data)) return;
    writeStderr(`moonvane: ignored unexpected host message: ${JSON.stringify(e.data).slice(0, 200)}\n`);
  });
  port.postMessage({ type: "ready" });
}

/** Parses `MOONVANE_TRUSTED` JSON map of trusted folder -> settings fingerprint. */
export function rememberedTrustOf(env: string | undefined): Map<string, string> {
  if (env === undefined) return new Map();
  const data: unknown = JSON.parse(env);
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("MOONVANE_TRUSTED is not an object");
  }
  const entries = Object.entries(data);
  if (entries.some(([, v]) => typeof v !== "string")) {
    throw new Error("MOONVANE_TRUSTED holds a fingerprint that isn't text");
  }
  return new Map(entries as [string, string][]);
}

/** Whether the user trusted `folder` (a real path) with the settings `fingerprint` stands for, also through a link to it. */
export function isRemembered(remembered: ReadonlyMap<string, string>, folder: string, fingerprint: string): boolean {
  return [...remembered].some(([dir, fp]) => fp === fingerprint && existsSync(dir) && realpathSync(dir) === folder);
}
