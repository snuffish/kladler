// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

// SessionClient dials a host over a port; the fake records what the store does with it.
const made = vi.hoisted(() => new Map<string, { open: number; close: number }>());
const sent = vi.hoisted(() => [] as unknown[]);
/** The sessions that are in the middle of a turn. */
const busy = vi.hoisted(() => new Set<string>());
/** The sessions with a subagent that works on beside their turns. */
const helped = vi.hoisted(() => new Set<string>());
/** The sessions that have their process on the line. */
const online = vi.hoisted(() => new Set<string>());
/** How the fake session answers a settings change: with the settings it then reports, or not at all. */
const reply = vi.hoisted(() => ({
  settings: (_m: Record<string, unknown>, s: Record<string, unknown>): Record<string, unknown> | null => s,
}));
vi.mock("../../../src/renderer/session/session-client.js", async (original) => ({
  ...(await original<typeof import("../../../src/renderer/session/session-client.js")>()),
  createSession(id: string) {
    const calls = { open: 0, close: 0 };
    made.set(id, calls);
    const listeners = new Set<() => void>();
    let state = {
      threadId: online.has(id) ? "t1" : "",
      connected: online.has(id),
      unreachable: false,
      busy: busy.has(id),
      stopped: false,
      cards: [],
      subagents: [
        { id: "done", status: "completed" },
        ...(helped.has(id) ? [{ id: "s", status: "running", startedAt: 5 }] : []),
      ],
      waitingSurfaces: 0,
      context: null,
      settings: { model: "sonnet", effort: "high", mode: "plan", models: [] } as Record<string, unknown>,
    };
    return {
      id,
      open: () => calls.open++,
      close: () => calls.close++,
      showPast: (messages: unknown[], error: string | null = null) => sent.push({ id, type: "past", messages, error }),
      sendChat: (text: string, _images: unknown[] = [], behind = false) =>
        sent.push({ id, type: "chat", text, ...(behind ? { behind } : {}) }),
      send: (m: Record<string, unknown>) => {
        sent.push({ id, ...m });
        if (m.type === "send" || m.type === "bash") return;
        const next = reply.settings(m, { ...state.settings });
        if (next === null) return;
        state = { ...state, settings: next };
        for (const fn of [...listeners]) fn();
      },
      subscribe: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      cutOff: () => undefined,
      getSnapshot: () => ({ state, cut: null, unsent: [], taken: null }),
    };
  },
}));

const { SessionViews } = await import("../../../src/renderer/session/session-views.js");

const info = (id: string, state: SessionInfo["state"]): SessionInfo => ({ id, cwd: `/p/${id}`, state, startedAt: 1 });

beforeEach(() => {
  // Takes every change, as vc does when the agent accepts it.
  reply.settings = (m, settings) => {
    const field = String(m.type).slice(4);
    return { ...settings, [field]: m[field] };
  };
  made.clear();
  online.clear();
  sent.length = 0;
});

describe("SessionViews", () => {
  it("asks before it archives a session in the middle of a turn, and not a second time once it goes later", () => {
    busy.add("a").add("r");
    const views = new SessionViews();
    const pull = { id: 7 } as NonNullable<SessionInfo["pull"]>;
    views.sync([info("a", "running"), info("b", "running"), { ...info("r", "running"), pull }]);
    busy.clear();
    const drawn = vi.fn();
    views.subscribe(drawn);
    expect(["b", "r", "gone"].map((id) => views.asksToArchive(id))).toEqual([false, false, false]);
    expect(drawn).not.toHaveBeenCalled();
    expect(views.asksToArchive("a")).toBe(true);
    expect(views.archivingOf("a")).toBe("asks");
    expect(drawn).toHaveBeenCalledOnce();
    views.setArchiving("a", "later");
    expect(views.asksToArchive("a")).toBe(false);
    views.setArchiving("a");
    expect(views.archivingOf("a")).toBeUndefined();
    expect(views.asksToArchive("a")).toBe(true);
  });

  it("asks before it archives a session in which only a subagent works, while its process runs", () => {
    helped.add("a").add("stopped");
    const views = new SessionViews();
    views.sync([info("a", "running"), info("b", "running"), info("stopped", "stopped")]);
    helped.clear();
    expect(["a", "b", "stopped"].map((id) => views.asksToArchive(id))).toEqual([true, false, false]);
    expect(views.archivingOf("a")).toBe("asks");
  });

  it("dials a session only once main reports it running, and again after a restart", () => {
    const views = new SessionViews();
    views.sync([info("1", "starting")]);
    expect(made.get("1")?.open).toBe(0);
    views.sync([info("1", "running")]);
    expect(made.get("1")?.open).toBe(1);
    views.sync([{ ...info("1", "running"), startedAt: 2 }]);
    expect(made.get("1")?.open).toBe(1);
    views.sync([info("1", "starting")]);
    views.sync([info("1", "running")]);
    expect(made.get("1")?.open).toBe(2);
  });

  it("says that a session works while only a subagent does, since that one started", () => {
    online.add("a");
    helped.add("a");
    const views = new SessionViews();
    views.sync([info("a", "running")]);
    expect(views.getSnapshot()[0]).toMatchObject({ ring: "working", status: "1 subagent works", since: 5 });
    helped.clear();
  });

  it("says a session has been idle since its last turn, which may be before the window opened", () => {
    const views = new SessionViews();
    const at = Date.now() - 3_600_000;
    for (const id of ["1", "2"]) online.add(id);
    views.sync([{ ...info("1", "running"), activeAt: at }, info("2", "running")]);
    const [first, second] = views.getSnapshot();
    expect([first?.status, first?.since]).toEqual(["Idle", at]);
    expect(second?.since).toBeGreaterThan(at);
  });

  it("sends a message to a running session, and refuses one that isn't running", () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "stopped")]);
    views.send("1", "Looks good");
    expect(sent).toEqual([{ id: "1", type: "send", text: "Looks good" }]);
    expect(() => views.send("2", "Hello")).toThrow("isn't running");
    // As the message box sends, so a running turn queues it.
    views.sendChat("1", "Show this");
    expect(sent.at(-1)).toEqual({ id: "1", type: "chat", text: "Show this" });
    expect(() => views.sendChat("2", "Hello")).toThrow("isn't running");
  });

  it("sends a started session its first message once the list shows it running, though main's start answered first", async () => {
    const views = new SessionViews();
    // Main's answer to a start can reach the window before the list that shows the session running.
    const unlisted = views.sendFirst("1", "Fix the login");
    views.sync([info("1", "starting")]);
    const starting = views.sendFirst("1", "And the logout");
    expect(sent).toEqual([]);
    views.sync([info("1", "running")]);
    await Promise.all([unlisted, starting]);
    expect(sent).toEqual([
      { id: "1", type: "send", text: "Fix the login" },
      { id: "1", type: "chat", text: "And the logout", behind: true },
    ]);
    await views.sendFirst("1", "Thanks");
    expect(sent).toHaveLength(3);
  });

  it("shows the conversation of a session that can't start because its folder is gone, once, and why not", async () => {
    const said = [{ id: "u", role: "user", parts: [] }];
    const conversationOf = vi.fn(async (_id: string) => said);
    vi.stubGlobal("moonvane", { conversationOf });
    const views = new SessionViews();
    const gone = { ...info("1", "stopped"), folderGone: {} };
    views.sync([gone]);
    views.sync([{ ...gone, folderGone: { lost: null } }]);
    await vi.waitFor(() => expect(sent).toEqual([{ id: "1", type: "past", messages: said, error: null }]));
    expect(conversationOf).toHaveBeenCalledExactlyOnceWith("1");
    // This one's process told it all before it was stopped.
    online.add("2");
    views.sync([gone, { ...info("2", "stopped"), folderGone: {} }]);
    expect(conversationOf).toHaveBeenCalledTimes(1);
    conversationOf.mockRejectedValueOnce(new Error("EACCES"));
    views.sync([gone, { ...info("3", "stopped"), folderGone: {} }]);
    await vi.waitFor(() =>
      expect(sent.at(-1)).toMatchObject({ id: "3", messages: [], error: "Couldn't read what was said here: EACCES" }),
    );
  });

  it("starts a session that stopped again, and sends what you wrote to it once it runs", async () => {
    const restart = vi.fn(async () => undefined);
    vi.stubGlobal("moonvane", { restart });
    const views = new SessionViews();
    views.sync([info("1", "stopped")]);
    await views.startAgain("1");
    // Main lists it as starting before it answers.
    views.sync([info("1", "starting")]);
    const wrote = views.startAgain("1", { text: "Go on", images: [] });
    await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(2));
    views.sync([info("1", "running")]);
    await wrote;
    expect(restart).toHaveBeenCalledWith("1");
    expect(sent).toEqual([{ id: "1", type: "send", text: "Go on" }]);
    restart.mockRejectedValueOnce(new Error("Session 1 is still starting"));
    await expect(views.startAgain("1", { text: "Hello", images: [] })).rejects.toThrow("still starting");
    expect(sent).toHaveLength(1);
  });

  it("sends a first message behind the turn a session is in the middle of", async () => {
    busy.add("1");
    const views = new SessionViews();
    views.sync([info("1", "running")]);
    await views.sendFirst("1", "Do #4211 too");
    busy.clear();
    expect(sent).toEqual([{ id: "1", type: "chat", text: "Do #4211 too", behind: true }]);
  });

  it("sends a first message's images, and runs a first ! line in the shell", async () => {
    const views = new SessionViews();
    const image = { mimeType: "image/png", data: "AAAA" };
    views.sync([info("1", "running"), info("2", "running"), info("3", "running")]);
    await views.sendFirst("1", "Like this", [image]);
    await views.sendFirst("2", "! npm test");
    // With an image it goes to Claude, `!` or not.
    await views.sendFirst("3", "! this", [image]);
    expect(sent).toEqual([
      { id: "1", type: "send", text: "Like this", images: [image] },
      { id: "2", type: "bash", command: "npm test" },
      { id: "3", type: "send", text: "! this", images: [image] },
    ]);
  });

  it("sends to a starting session once it runs, and to a running one behind its turn", async () => {
    const views = new SessionViews();
    views.sync([info("1", "starting")]);
    const first = views.sendWhenRunning("1", "Fix the login");
    views.sync([info("1", "running")]);
    await first;
    await views.sendWhenRunning("1", "And the logout");
    expect(sent).toEqual([
      { id: "1", type: "send", text: "Fix the login" },
      { id: "1", type: "chat", text: "And the logout" },
    ]);
  });

  it("fails a first message when its session stops or leaves the list before it runs", async () => {
    const views = new SessionViews();
    views.sync([info("1", "starting"), info("2", "starting")]);
    const stopped = views.sendFirst("1", "Hello");
    const archived = views.sendFirst("2", "Hello");
    views.sync([info("1", "stopped")]);
    await expect(stopped).rejects.toThrow("The session isn't running");
    await expect(archived).rejects.toThrow("The session was archived");
    await expect(views.sendFirst("1", "Hello")).rejects.toThrow("The session isn't running");
    // Its list and its removal both came before main's answer to the start.
    await expect(views.sendFirst("2", "Hello")).rejects.toThrow("The session was archived");
    expect(sent).toEqual([]);
  });

  it("makes several changes in turn, and stops at the first the session doesn't take", async () => {
    const views = new SessionViews();
    views.sync([info("1", "running")]);
    const reset = [
      { type: "set-model", model: null },
      { type: "set-effort", effort: null },
      { type: "set-mode", mode: "default" },
    ] as const;
    await views.configureInTurn("1", reset);
    expect(sent.map((m) => (m as { type: string }).type)).toEqual(["set-model", "set-effort", "set-mode"]);
    sent.length = 0;
    // vc reports its settings after a refusal too, unchanged.
    reply.settings = (_m, settings) => settings;
    const pick = [{ type: "set-model", model: "opus" }, ...reset.slice(1)] as const;
    await expect(views.configureInTurn("1", pick)).rejects.toThrow("The session kept its model");
    expect(sent).toHaveLength(1);
    reply.settings = () => null;
    await expect(views.configureInTurn("1", reset, 10)).rejects.toThrow("didn't answer");
  });

  it("changes a running session's settings, and refuses one that isn't running", () => {
    const views = new SessionViews();
    views.sync([info("1", "running"), info("2", "stopped")]);
    views.configure("1", { type: "set-mode", mode: "plan" });
    expect(sent).toEqual([{ id: "1", type: "set-mode", mode: "plan" }]);
    expect(() => views.configure("2", { type: "set-model", model: null })).toThrow("isn't running");
  });
});
