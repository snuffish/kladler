import { parseMacros } from "@moonvane/dsl";
import type { StreamChunk } from "@tanstack/ai";
import { describe, expect, it, vi } from "vitest";
import {
  CODE_DRAWING_PROMPT,
  createSurfaceFeature,
  formatSurfaceDiagnostics,
  isSurfaceChunk,
  SURFACE_EVENT,
  SURFACE_MCP_TOOLS,
  SURFACE_PROMPT,
  SURFACE_SERVER_NAME,
  SurfaceBroker,
  type SurfaceBrokerEvents,
  SurfaceController,
  type SurfaceHubMsg,
} from "../src/index.js";
import { type HostMsg, hostMsgOf, surfaceActionMsgOf, surfaceReplyMsgOf } from "../src/protocol.js";
import type { HubCore, SessionClient } from "../src/session/hub-core.js";
import { settle } from "../src/session/pending-work.js";
import { Transcript } from "../src/transcript.js";

type SurfaceRecord = Parameters<NonNullable<SurfaceBrokerEvents["onRecord"]>>[0];

const OPTION_DSL = `
surface "auth-flow" title="Auth Flow" slot=stage {
  recommend "b" confidence=medium why="Uses existing MessagePort."
  options {
    option "a" title="Separate WS"
    option "b" title="AG-UI over MessagePort" recommended=true
  }
}
`;

const LIVE_DSL = `
surface "build-progress" title="Build Progress" slot=stage wait=false {
  progress value=$data.step max=$data.total label="Phase 3"
  list id="steps" {
    row id="s1" title="Compile" badge="running" tone=accent
  }
}
`;

describe("SurfaceBroker", () => {
  it("rejects invalid DSL with diagnostics without emitting AG-UI events", async () => {
    const chunks: StreamChunk[] = [];
    const onWaiting = vi.fn();
    const broker = new SurfaceBroker({ onChunk: (c) => chunks.push(c), onWaiting });

    const res = await broker.open({ dsl: 'surface "bad" { bogus-node x=1 }' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.diagnostics.some((d) => d.code === "unknown-primitive")).toBe(true);
    expect(chunks).toEqual([]);
    expect(onWaiting).not.toHaveBeenCalled();
    expect(broker.snapshot()).toEqual([]);
  });

  it("opens blocking medium-confidence surfaces, notifies Needs you, and resolves on DSL reply", async () => {
    const chunks: StreamChunk[] = [];
    const waiting = vi.fn();
    const closed = vi.fn();
    const broker = new SurfaceBroker(
      { onChunk: (c) => chunks.push(c), onWaiting: waiting, onWaitingClosed: closed },
      () => 1_700_000_000_000,
    );

    const openPromise = broker.open({ dsl: OPTION_DSL });

    expect(waiting).toHaveBeenCalledWith({
      id: "auth-flow",
      title: "Auth Flow",
      slot: "stage",
      asker: "Main",
      confidence: "medium",
      recommended: "b",
      choices: [
        { id: "a", title: "Separate WS" },
        { id: "b", title: "AG-UI over MessagePort" },
      ],
      multi: false,
      openedAt: 1_700_000_000_000,
    });
    expect(chunks).toHaveLength(1);
    expect(isSurfaceChunk(chunks[0]!)).toBe(true);
    if (isSurfaceChunk(chunks[0]!)) expect(chunks[0].name).toBe(SURFACE_EVENT.OPEN);

    const replyText = 'reply "auth-flow" {\n  pick "b"\n  note "Ship it"\n}';
    const ack = broker.reply("auth-flow", replyText);
    expect(ack.ok).toBe(true);

    const settled = await openPromise;
    expect(settled).toEqual({
      ok: true,
      status: "sent",
      id: "auth-flow",
      reply: { surfaceId: "auth-flow", pick: ["b"], note: "Ship it" },
      replyDsl: replyText,
    });
    expect(closed).toHaveBeenCalledWith("auth-flow", { status: "sent", picks: ["b"] });
    expect(broker.lastReply("auth-flow")).toEqual({ surfaceId: "auth-flow", pick: ["b"], note: "Ship it" });
    expect(broker.waitingSurfaces()).toEqual([]);
  });

  it("supersedes earlier blocking surface from the same asker while keeping independent subagents open", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const first = broker.open({ dsl: OPTION_DSL, asker: { kind: "main" } });
    const sub = broker.open({
      dsl: 'surface "sub-ask" title="Sub Ask" wait=true { text "Need review" }',
      asker: { kind: "subagent", id: "t1", label: "Reviewer" },
    });
    const second = broker.open({
      dsl: 'surface "auth-flow-v2" title="Auth Flow v2" replaces="auth-flow" wait=true { text "v2" }',
      asker: { kind: "main" },
    });

    expect(await first).toMatchObject({ ok: true, status: "superseded", id: "auth-flow" });
    expect(broker.waitingSurfaces().map((s) => [s.id, s.asker])).toEqual([
      ["sub-ask", "Subagent · Reviewer"],
      ["auth-flow-v2", "Main"],
    ]);

    const v2Snap = broker.snapshot().find((s) => s.id === "auth-flow-v2");
    expect(v2Snap?.previousSurface?.id).toBe("auth-flow");

    broker.close("sub-ask");
    broker.close("auth-flow-v2");
    expect(await sub).toMatchObject({ ok: true, status: "cancelled" });
    expect(await second).toMatchObject({ ok: true, status: "cancelled" });
  });

  it("keeps what two subagents ask at the same time apart", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    for (const id of ["t1", "t2"])
      void broker.open({ dsl: `surface "${id}-ask" wait=true { text "Which?" }`, asker: { kind: "subagent", id } });
    expect(broker.waitingSurfaces().map((s) => s.id)).toEqual(["t1-ask", "t2-ask"]);
  });

  it("says which action a surface was answered with, and no action for a pick", async () => {
    const chunks: StreamChunk[] = [];
    const records: SurfaceRecord[] = [];
    const closed = vi.fn();
    const broker = new SurfaceBroker({
      onChunk: (c) => chunks.push(c),
      onRecord: (r) => records.push(r),
      onWaitingClosed: closed,
    });
    void broker.open({ dsl: 'surface "go" wait=true { button "Go" on-click=emit("deploy") }' });
    broker.reply("go", 'reply "go" { action "deploy" }');
    void broker.open({ dsl: OPTION_DSL });
    broker.reply("auth-flow", 'reply "auth-flow" { pick "b" }');

    const answers = [
      { status: "sent", picks: [], action: "deploy" },
      { status: "sent", picks: ["b"] },
    ];
    expect(closed.mock.calls.map(([, outcome]) => outcome)).toStrictEqual(answers);
    const values = chunks.flatMap((c) => (isSurfaceChunk(c) && c.name === SURFACE_EVENT.CLOSE ? [c.value] : []));
    expect(values).toStrictEqual([
      { id: "go", ...answers[0] },
      { id: "auth-flow", ...answers[1] },
    ]);
    const sent = records.filter((r) => r.status === "sent");
    expect(sent.map((r) => ["action" in r, r.action])).toEqual([
      [true, "deploy"],
      [false, undefined],
    ]);
  });

  it("refuses a reply it can only partly read, and keeps waiting for one", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    void broker.open({ dsl: OPTION_DSL });
    const ack = broker.reply("auth-flow", 'reply "auth-flow" { pick "b"; bogus "x" }');
    expect(ack).toMatchObject({ ok: false, error: expect.stringContaining("bogus") });
    expect(broker.waitingSurfaces().map((s) => s.id)).toEqual(["auth-flow"]);
  });

  it("hands a revision the user's last reply to the surface it replaces, also after a --resume", async () => {
    const chunks: StreamChunk[] = [];
    const records: Parameters<SurfaceBroker["rehydrate"]>[0][number][] = [];
    const broker = new SurfaceBroker({ onChunk: (c) => chunks.push(c), onRecord: (rec) => records.push(rec) });
    const v1 = broker.open({ dsl: OPTION_DSL });
    broker.reply("auth-flow", 'reply "auth-flow" {\n  pick "b"\n  comment @b "Name the port"\n}');
    await v1;
    const reply = { surfaceId: "auth-flow", pick: ["b"], comments: [{ target: "b", note: "Name the port" }] };

    const v2 = 'surface "auth-flow-v2" title="Auth Flow v2" replaces="auth-flow" wait=false { text "v2" }';
    await broker.open({ dsl: v2 });
    expect(broker.snapshot()[0]?.previousReply).toEqual(reply);
    const opened = chunks.at(-1);
    expect(opened && isSurfaceChunk(opened) && opened.name === SURFACE_EVENT.OPEN && opened.value).toMatchObject({
      id: "auth-flow-v2",
      previousReply: reply,
    });

    // A surface with no reply yet, no surface before it, or reopened under its own id carries none.
    await broker.open({ dsl: 'surface "auth-flow-v3" replaces="auth-flow-v2" wait=false { text "v3" }' });
    await broker.open({ dsl: 'surface "fresh" wait=false { text "new" }' });
    await broker.open({ dsl: OPTION_DSL, wait: false });
    expect(
      broker
        .snapshot()
        .filter((s) => "previousReply" in s)
        .map((s) => s.id),
    ).toEqual(["auth-flow-v2"]);

    const resumed = new SurfaceBroker({ onChunk: () => undefined });
    resumed.rehydrate(records);
    await resumed.open({ dsl: v2 });
    expect(resumed.snapshot()[0]?.previousReply).toEqual(reply);

    // A conversation rewound to a message from before the resume never had the surface it replaces.
    resumed.rewindTo("older", new Map());
    await resumed.open({ dsl: v2 });
    expect(resumed.snapshot()[0]).not.toHaveProperty("previousReply");
    expect(resumed.snapshot()[0]).not.toHaveProperty("previousSurface");

    // A reply on disk that isn't valid reply DSL never reaches a revision.
    const damaged = new SurfaceBroker({ onChunk: () => undefined });
    damaged.rehydrate(records.map((r) => (r.replyDsl ? { ...r, replyDsl: 'reply "auth-flow" { comment }' } : r)));
    await damaged.open({ dsl: v2 });
    expect(damaged.snapshot()[0]).not.toHaveProperty("previousReply");
  });

  it("takes an answer back when rewound to the message it was sent as, and lets a waiting surface be answered again", async () => {
    const sent: string[] = [];
    const records: string[] = [];
    const broker: SurfaceBroker = new SurfaceBroker({
      onChunk: () => undefined,
      onRecord: (rec) => records.push(`${rec.id} ${rec.status}`),
      // As the session does: the answer goes to Claude as a message.
      onDetachedReply: (id) => {
        broker.checkpoint(`answer-${id}`);
        sent.push(id);
      },
    });
    const subagent = broker.open({ dsl: OPTION_DSL, asker: { kind: "subagent", id: "s1" } });
    await broker.open({ dsl: LIVE_DSL });
    broker.reply("build-progress", 'reply "build-progress" { pick "a" }');
    expect(broker.lastReply("build-progress")).toBeDefined();
    broker.cancel("switch");
    await subagent;

    records.length = 0;
    broker.rewindTo("answer-build-progress", new Map());
    expect(broker.lastReply("build-progress")).toBeUndefined();
    // The rewound conversation is a session of its own, so its history gets them too.
    expect(records).toEqual(["auth-flow open", "build-progress open"]);
    // Nothing waits for the subagent's question any more, so it isn't in Needs you and its answer is a message.
    expect(broker.waitingSurfaces()).toEqual([]);
    expect(broker.reply("auth-flow", 'reply "auth-flow" { pick "b" }').ok).toBe(true);
    expect(sent).toEqual(["build-progress", "auth-flow"]);
  });

  it("hands a revision the $data the surface it replaces last showed, also after a --resume", async () => {
    const records: Parameters<SurfaceBroker["rehydrate"]>[0][number][] = [];
    const broker = new SurfaceBroker({ onChunk: () => undefined, onRecord: (rec) => records.push(rec) });
    await broker.open({ dsl: 'surface "snip" wait=false { code id="c" value=$data.src }', data: { src: "a" } });
    broker.patchData("snip", [{ op: "replace", path: "/src", value: "b" }]);
    broker.close("snip");

    const v2 = 'surface "snip-v2" replaces="snip" wait=false { code id="c" value=$data.src }';
    await broker.open({ dsl: v2, data: { src: "c" } });
    expect(broker.snapshot()[0]).toMatchObject({ id: "snip-v2", previousData: { src: "b" }, data: { src: "c" } });

    const resumed = new SurfaceBroker({ onChunk: () => undefined });
    resumed.rehydrate(records);
    await resumed.open({ dsl: v2 });
    expect(resumed.snapshot()[0]?.previousData).toEqual({ src: "b" });
  });

  it("applies surgical DSL patches and JSON Patch data updates emitting STATE_DELTA + surface.patch", async () => {
    const chunks: StreamChunk[] = [];
    const broker = new SurfaceBroker({ onChunk: (c) => chunks.push(c) }, () => 5000);

    const shown = await broker.open({ dsl: LIVE_DSL, data: { step: 1, total: 3 } });
    expect(shown).toEqual({ ok: true, status: "shown", id: "build-progress", rev: 1 });

    const patched = broker.patch(`
      patch "build-progress" {
        data /step = 2
        set @s1.badge "done"
        set @s1.tone ok
      }
    `);
    expect(patched).toEqual({ ok: true, id: "build-progress", rev: 2, applied: 3, missing: [], unseenCode: false });

    const stateDelta = chunks.find((c) => c.type === "STATE_DELTA");
    expect(stateDelta).toEqual({
      type: "STATE_DELTA",
      delta: [{ op: "replace", path: "/step", value: 2 }],
      timestamp: 5000,
    });
    const patchEvent = chunks.find((c) => isSurfaceChunk(c) && c.name === SURFACE_EVENT.PATCH);
    expect(patchEvent).toBeDefined();

    expect(broker.patchData("build-progress", [{ op: "replace", path: "/step", value: 3 }])).toBe(true);
    expect(broker.snapshot()[0]?.data).toEqual({ step: 3, total: 3 });
  });

  it("rejects a patch that breaks the surface and leaves the surface, its history and the renderer as they were", async () => {
    const chunks: StreamChunk[] = [];
    const records: SurfaceRecord[] = [];
    const broker = new SurfaceBroker({ onChunk: (c) => chunks.push(c), onRecord: (r) => records.push(r) });
    await broker.open({ dsl: LIVE_DSL, data: { step: 1, total: 3 } });
    const before = structuredClone(broker.snapshot());
    const sent = chunks.length;
    const logged = records.length;

    const res = broker.patch('patch "build-progress" {\n  data /step = 2\n  append @steps { div "x" }\n}');
    expect(res).toEqual({
      ok: false,
      diagnostics: [expect.objectContaining({ code: "unknown-primitive", line: 3 })],
    });
    expect(broker.snapshot()).toEqual(before);
    expect(chunks).toHaveLength(sent);
    expect(records).toHaveLength(logged);

    broker.close("build-progress");
    expect(records.at(-1)).toMatchObject({ rev: 1, surface: before[0]?.surface, data: { step: 1, total: 3 } });
  });

  it("sends the renderer, a reconnecting tab and the history log the same ids for nodes a patch added", async () => {
    const chunks: StreamChunk[] = [];
    const records: SurfaceRecord[] = [];
    const broker = new SurfaceBroker({ onChunk: (c) => chunks.push(c), onRecord: (r) => records.push(r) });
    await broker.open({ dsl: LIVE_DSL });

    const added = broker.patch('patch "build-progress" { append @steps { row id="s2" { text "Linking" } } }');
    expect(added).toMatchObject({ ok: true, applied: 1, missing: [], unseenCode: false });
    const later = broker.patch('patch "build-progress" { set @s2.badge "done" }');
    expect(later).toMatchObject({ ok: true, applied: 1, missing: [], unseenCode: false });
    broker.patchData("build-progress", [{ op: "replace", path: "/step", value: 2 }]);

    const surface = broker.snapshot()[0]?.surface;
    expect(surface?.children[1]?.children[1]).toMatchObject({ id: "s2", children: [{ id: "s2.text-0" }] });
    expect(chunks.at(-1)).toMatchObject({ name: SURFACE_EVENT.PATCH, value: { surface } });
    broker.close("build-progress");
    expect(records.at(-1)?.surface).toEqual(surface);
  });

  it("never gives a new node the automatic id of one an earlier patch removed", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    await broker.open({ dsl: 'surface "s" wait=false { list id="l" { row title="a"; row title="b" } }' });
    const rowIds = () => broker.snapshot()[0]?.surface.children[0]?.children.map((c) => c.id);
    broker.patch('patch "s" { remove @l.row-1 }');
    broker.patch('patch "s" { append @l { row title="c" } }');
    expect(rowIds()).toEqual(["l.row-0", "l.row-2"]);

    broker.patch('patch "s" { replace @l { list {} } }');
    broker.patch('patch "s" { append @l { row title="d" } }');
    expect(rowIds()).toEqual(["l.row-3"]);
  });

  describe("a surface shared by subagents", () => {
    const SHARED = `
surface "mig" title="Migration" wait=false {
  text id="intro" "Two parts"
  card id="api" title="API" owner="api" { list id="api-steps" { row id="a1" title="Routes" } }
  card id="web" title="Web" owner="web" { text id="w1" "Queued" }
}`;
    const worker = (name: string) => ({ kind: "subagent" as const, id: `task-${name}`, name });

    async function openShared() {
      const chunks: StreamChunk[] = [];
      const broker = new SurfaceBroker({ onChunk: (c) => chunks.push(c) });
      await broker.open({ dsl: SHARED });
      chunks.length = 0;
      return { broker, chunks };
    }
    const codes = (res: { ok: boolean; diagnostics?: { code: string }[] }) => res.diagnostics?.map((d) => d.code);

    it("keeps what each worker patches in its own section, in whatever order they report", async () => {
      const { broker } = await openShared();
      const patches = [
        ["api", 'patch "mig" { append @api-steps { row id="a2" title="Jobs" }; data /api/done = 1 }'],
        ["web", 'patch "mig" { set @w1.role muted; set @web.tone ok; data /web/done = 5 }'],
        ["api", 'patch "mig" { set @a2.badge "done"; data /api/done = 2 }'],
      ] as const;
      for (const [name, dsl] of patches) expect(broker.patch(dsl, worker(name)).ok).toBe(true);

      const [item] = broker.snapshot();
      expect(item?.data).toEqual({ api: { done: 2 }, web: { done: 5 } });
      expect(item?.rev).toBe(4);
      const [, api, web] = item?.surface.children ?? [];
      expect(api?.children[0]?.children.map((n) => n.id)).toEqual(["a1", "a2"]);
      expect(web?.props.tone).toEqual({ kind: "ident", value: "ok" });
    });

    it("refuses a worker's patch outside its section whole, and lets the opener patch everything", async () => {
      const { broker, chunks } = await openShared();
      const before = broker.snapshot();
      const refused = broker.patch(
        'patch "mig" { set @a1.badge "done"; set @w1.role muted; data /web/done = 1 }',
        worker("api"),
      );
      expect(codes(refused)).toEqual(["not-your-section", "not-your-section"]);
      const stranger = broker.patch('patch "mig" { data /api/done = 1 }', { kind: "subagent", id: "t9" });
      expect(codes(stranger)).toEqual(["not-your-section"]);
      expect(broker.snapshot()).toEqual(before);
      expect(chunks).toEqual([]);

      expect(broker.patch('patch "mig" { remove @web; set @intro.role muted }').ok).toBe(true);
    });

    it("doesn't let a worker replace the shared surface by opening its id", async () => {
      const { broker } = await openShared();
      const res = await broker.open({ dsl: 'surface "mig" wait=false { text "mine" }', asker: worker("api") });
      expect(codes(res as { ok: boolean })).toEqual(["shared-surface"]);
      expect(broker.snapshot()[0]?.summary.title).toBe("Migration");
    });

    it("lets a subagent change all of a surface that has no sections, as before", async () => {
      const broker = new SurfaceBroker({ onChunk: () => undefined });
      await broker.open({ dsl: LIVE_DSL });
      expect(broker.patch('patch "build-progress" { set @s1.badge "done" }', worker("api")).ok).toBe(true);
    });
  });

  it("integrates directly with pending-work settle() policies (interrupt keeps detached and subagent surfaces)", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    await broker.open({ dsl: LIVE_DSL });
    const mainWait = broker.open({ dsl: OPTION_DSL, asker: { kind: "main" } });
    const subWait = broker.open({
      dsl: 'surface "sub-wait" wait=true { text "bg" }',
      asker: { kind: "subagent", id: "s1" },
    });

    const cards = { cancelAll: vi.fn(() => 0) };
    const onInterrupt = settle("interrupt", cards, broker);
    expect(onInterrupt.cancelled).toBe(1);
    expect(await mainWait).toMatchObject({ ok: true, status: "cancelled", id: "auth-flow" });
    expect(broker.snapshot().map((s) => s.id)).toEqual(["build-progress", "sub-wait"]);

    const onTabLost = settle("tab-lost", cards, broker);
    expect(onTabLost.cancelled).toBe(2);
    expect(await subWait).toMatchObject({ ok: true, status: "cancelled", id: "sub-wait" });
    expect(broker.snapshot()).toEqual([]);
  });
});

describe("SurfaceController & SurfaceFeature", () => {
  it("broadcasts AG-UI chunks, syncs tabs/host, and routes inbound replies and live actions", async () => {
    const broadcast = vi.fn();
    const submit = vi.fn();
    const hostMsgs: HostMsg[] = [];
    const hub: HubCore<SurfaceHubMsg> = {
      opts: {},
      clock: { setTimeout, clearTimeout: () => undefined, now: () => 1000 },
      agent: () => ({
        send: () => undefined,
        interrupt: async () => undefined,
        close: () => undefined,
        sessionId: "s1",
      }),
      busy: () => false,
      stopped: () => false,
      broadcast,
      rehello: () => undefined,
      notice: () => undefined,
      submit,
      usageModel: () => null,
      transcript: () => new Transcript(),
      broadcastSnapshot: () => undefined,
      setBusy: () => undefined,
      setAuth: () => undefined,
      threadId: () => "t1",
    };

    const controller = new SurfaceController({
      hub,
      onHostMsg: (m) => hostMsgs.push(m),
      readFeed: async () => null,
      now: () => 1000,
    });
    await controller.broker.open({ dsl: LIVE_DSL, data: { step: 1, total: 2 } });

    const tabMsgs: SurfaceHubMsg[] = [];
    const tab: SessionClient<SurfaceHubMsg> = { send: (m) => tabMsgs.push(m) };
    controller.syncTab(tab);
    expect(tabMsgs).toHaveLength(1);
    expect(tabMsgs[0]?.type).toBe("chunk");

    controller.syncHost();
    expect(hostMsgs.at(-1)).toEqual({ type: "surfaces", surfaces: [] });

    expect(
      controller.handleMessage({ type: "surface-action", id: "build-progress", action: "inspect", payload: "s1" }, tab),
    ).toBe(true);
    expect(submit).toHaveBeenCalledWith('surface-event "build-progress" { action "inspect" payload="s1" }');

    expect(
      controller.handleMessage(
        { type: "surface-reply", id: "build-progress", reply: 'reply "build-progress" { note "ok" }' },
        tab,
      ),
    ).toBe(true);
    expect(submit).toHaveBeenCalledWith('reply "build-progress" { note "ok" }');
  });

  it("resolves a blocking surface_open with a live emit(...) click instead of queueing it behind the blocked turn", async () => {
    const submit = vi.fn();
    const hostMsgs: HostMsg[] = [];
    const hub: HubCore<SurfaceHubMsg> = {
      opts: {},
      clock: { setTimeout, clearTimeout: () => undefined, now: () => 1000 },
      agent: () => ({
        send: () => undefined,
        interrupt: async () => undefined,
        close: () => undefined,
        sessionId: "s1",
      }),
      busy: () => true,
      stopped: () => false,
      broadcast: () => undefined,
      rehello: () => undefined,
      notice: () => undefined,
      submit,
      usageModel: () => null,
      transcript: () => new Transcript(),
      broadcastSnapshot: () => undefined,
      setBusy: () => undefined,
      setAuth: () => undefined,
      threadId: () => "t1",
    };
    const controller = new SurfaceController({
      hub,
      onHostMsg: (m) => hostMsgs.push(m),
      readFeed: async () => null,
      now: () => 1000,
    });
    const pending = controller.broker.open({
      dsl: `surface "mock" title="Mockup" slot=stage wait=true { button "Activate" on-click=emit("activate") }`,
    });
    const tab: SessionClient<SurfaceHubMsg> = { send: () => undefined };
    controller.handleMessage(
      { type: "surface-action", id: "mock", action: "activate", ui: { step: "3 Validering" } },
      tab,
    );

    expect(await pending).toEqual({
      ok: true,
      status: "action",
      id: "mock",
      event: 'surface-event "mock" { action "activate" ui={"step":"3 Validering"} }',
    });
    expect(submit).not.toHaveBeenCalled();
    expect(hostMsgs).toContainEqual({
      type: "surface-closed",
      id: "mock",
      outcome: { status: "sent", picks: [], action: "activate" },
    });
    expect(controller.broker.snapshot().map((s) => [s.id, s.summary.wait])).toEqual([["mock", false]]);

    controller.handleMessage({ type: "surface-action", id: "mock", action: "activate" }, tab);
    expect(submit).toHaveBeenCalledWith('surface-event "mock" { action "activate" }');
  });

  it("creates a valid Feature with kladler_ui in-process MCP server and SURFACE_PROMPT", () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const feature = createSurfaceFeature(broker);
    expect(feature.mcpServers[SURFACE_SERVER_NAME]).toBeDefined();
    expect(feature.prompt).toBe(SURFACE_PROMPT);
    broker.codeAllowed = true;
    expect(createSurfaceFeature(broker, { extraPrompt: "Macros" }).prompt).toBe(
      `${SURFACE_PROMPT}\n\n${CODE_DRAWING_PROMPT}\n\nMacros`,
    );
    expect([...SURFACE_MCP_TOOLS]).toEqual([
      "mcp__kladler_ui__surface_open",
      "mcp__kladler_ui__surface_patch",
      "mcp__kladler_ui__surface_close",
    ]);
  });

  it("parses surface HostMsg, SurfaceReplyMsg, and SurfaceActionMsg at the protocol edge", () => {
    const waiting = {
      id: "auth-flow",
      title: "Auth Flow",
      slot: "stage",
      asker: "Main",
      confidence: "medium",
      recommended: "b",
      choices: [{ id: "b", title: "B" }],
      multi: true,
      openedAt: 10,
    };
    expect(hostMsgOf({ type: "surface", surface: waiting })).toEqual({ type: "surface", surface: waiting });
    expect(hostMsgOf({ type: "surfaces", surfaces: [waiting] })).toEqual({ type: "surfaces", surfaces: [waiting] });
    expect(hostMsgOf({ type: "surface-closed", id: "auth-flow", outcome: { status: "sent", picks: ["b"] } })).toEqual({
      type: "surface-closed",
      id: "auth-flow",
      outcome: { status: "sent", picks: ["b"] },
    });
    expect(hostMsgOf({ type: "surface", surface: { id: 123 } })).toBeNull();

    expect(surfaceReplyMsgOf({ type: "surface-reply", id: "s1", reply: 'reply "s1" {}' })).toEqual({
      type: "surface-reply",
      id: "s1",
      reply: 'reply "s1" {}',
    });
    expect(surfaceReplyMsgOf({ type: "surface-reply", id: "s1", reply: 42 })).toBeNull();

    expect(surfaceActionMsgOf({ type: "surface-action", id: "s1", action: "inspect", payload: "r1" })).toEqual({
      type: "surface-action",
      id: "s1",
      action: "inspect",
      payload: "r1",
    });
    expect(surfaceActionMsgOf({ type: "surface-action", id: 1, action: "inspect" })).toBeNull();
  });

  it("ships canonical SURFACE_PROMPT_EXAMPLES that all parse and validate with zero diagnostics", async () => {
    const { parseAndValidateSurface, parsePatch } = await import("@moonvane/dsl");
    const { SURFACE_PROMPT_EXAMPLES } = await import("../src/surfaces/prompt.js");

    for (const key of ["answer", "decision", "dashboard", "drawing", "mockup", "code"] as const) {
      const res = parseAndValidateSurface(SURFACE_PROMPT_EXAMPLES[key]);
      expect(res.diagnostics, `example ${key}`).toEqual([]);
      expect(res.surface, `example ${key}`).not.toBeNull();
    }
    const patchRes = parsePatch(SURFACE_PROMPT_EXAMPLES.patch);
    expect(patchRes.diagnostics).toEqual([]);
    expect(patchRes.patch?.surfaceId).toBe("ci-status");
  });

  it("shows in its example with code how many wait, also with the most trucks", async () => {
    const { SURFACE_PROMPT_EXAMPLES } = await import("../src/surfaces/prompt.js");
    const [, script = ""] = /<script>(.*)<\/script>/s.exec(SURFACE_PROMPT_EXAMPLES.code) ?? [];
    const [, max = ""] = /max="(\d+)"/.exec(SURFACE_PROMPT_EXAMPLES.code) ?? [];
    const hours = { innerHTML: "" };
    new Function("trucks", "rate", "hours", script)({ value: max, max }, {}, hours);
    const bars = [...hours.innerHTML.matchAll(/<rect [^>]*y="([\d.]+)"[^>]*height="([\d.]+)"/g)];
    const tall = bars.map(([, , height]) => Number(height));
    expect(tall).toHaveLength(8);
    for (const [i, height] of tall.entries()) expect(height).toBeGreaterThan(tall[i - 1] ?? 0);
    // In the picture, with room for the number over it.
    for (const [, y] of bars) expect(Number(y)).toBeGreaterThan(20);
    expect(hours.innerHTML).toContain(">224</text>");
  });

  it("tells Claude that it hears nothing of a drawing's mistakes until the user asks it to fix them", () => {
    expect(CODE_DRAWING_PROMPT).toContain("you hear of it only if they press Ask Claude to fix it");
  });

  it("attributes subagent surface calls via SessionHub and cancels waiting surfaces when the subagent completes", async () => {
    const { SessionHub } = await import("../src/index.js");
    const hub = new SessionHub({
      context: { cwd: "/tmp", sessionId: "s1", forkOf: null },
    });
    const baseSubagent = {
      id: "task-42",
      toolUseId: "agent-call-1",
      parentId: null,
      agentType: "Explore",
      description: "Inspect auth flow",
      prompt: null,
      status: "running" as const,
      background: true,
      startedAt: 100,
      endedAt: null,
      tokens: null,
      toolUses: 0,
      summary: null,
      result: null,
      steps: [],
      droppedSteps: 0,
    };
    hub.setSubagent({ ...baseSubagent, name: "auth" });
    hub.recordSubagentCall("tool-abc", "task-42");

    expect(hub.askerFor("tool-abc")).toEqual({
      kind: "subagent",
      id: "task-42",
      label: "Explore · Inspect auth flow",
      name: "auth",
    });
    expect(hub.askerFor("unknown-tool")).toEqual({ kind: "main" });

    const waitingPromise = hub.surfaces.broker.open({
      dsl: 'surface "sub-q" title="Question" wait=true { text "Need choice" }',
      asker: hub.askerFor("tool-abc"),
    });
    await hub.surfaces.broker.open({
      dsl: 'surface "sub-dash" title="Progress" wait=false { text "Live" }',
      asker: hub.askerFor("tool-abc"),
    });
    expect(hub.surfaces.broker.waitingSurfaces()[0]?.asker).toBe("Subagent · Explore · Inspect auth flow");
    await hub.surfaces.broker.open({
      dsl: 'surface "shared" wait=false { card id="a" owner="auth" { text "x" }; card id="b" owner="ui" { text "y" } }',
    });

    hub.setSubagent({
      ...baseSubagent,
      status: "completed",
      endedAt: 200,
    });

    expect(await waitingPromise).toMatchObject({ ok: true, status: "cancelled", id: "sub-q" });
    expect(hub.surfaces.broker.snapshot().map((s) => s.id)).toEqual(["sub-dash", "shared"]);
  });

  it("formats validation diagnostics with deduplicated actionable repair hints", () => {
    const out = formatSurfaceDiagnostics([
      { severity: "error", code: "unknown-primitive", message: "Unknown primitive 'div'", line: 1, col: 10 },
      { severity: "error", code: "unknown-primitive", message: "Unknown primitive 'span'", line: 2, col: 4 },
      {
        severity: "error",
        code: "invalid-action-target",
        message: "set() may only mutate $ui.* state",
        line: 3,
        col: 2,
      },
    ]);
    expect(out).toContain("1:10 [unknown-primitive]");
    expect(out).toContain("Hints:");
    expect(out.match(/no raw HTML/g)?.length).toBe(1);
    expect(out).toContain("surface_patch");
  });

  it("reports AGENT_STOPPED instead of throwing when a live surface action arrives without a running agent", async () => {
    const { SessionHub } = await import("../src/index.js");
    const hub = new SessionHub({
      context: { cwd: "/tmp", sessionId: "s-guard", forkOf: null },
    });
    await hub.surfaces.broker.open({
      dsl: `surface "dash" title="Live" slot=stage wait=false { button label="Refresh" on-click=emit("refresh") }`,
      wait: false,
    });
    const received: unknown[] = [];
    const client = { send: (msg: unknown) => received.push(msg) };
    const handled = hub.surfaces.handleMessage({ type: "surface-action", id: "dash", action: "refresh" }, client);
    expect(handled).toBe(true);
    expect(received).toContainEqual(
      expect.objectContaining({ type: "error", message: expect.stringMatching(/stopped/i) }),
    );
  });
});

/** Asks a feature's tools the way Claude Code does: JSON-RPC to its in-process MCP server. */
async function connectServer<Result>(broker: SurfaceBroker, opts: Parameters<typeof createSurfaceFeature>[1] = {}) {
  const server = createSurfaceFeature(broker, opts).mcpServers[SURFACE_SERVER_NAME];
  if (!server) throw new Error("the feature has no surface server");
  type Reply = { id: number; result: Result };
  const pending = new Map<number, (result: Result) => void>();
  const transport = {
    onmessage: undefined as ((message: object) => void) | undefined,
    start: async () => undefined,
    close: async () => undefined,
    send: async (message: object) => {
      const reply = message as Reply;
      pending.get(reply.id)?.(reply.result);
    },
  };
  await server.instance.connect(transport);
  let id = 0;
  return (method: string, params: Record<string, unknown>) => {
    id += 1;
    const answer = new Promise<Result>((resolve) => pending.set(id, resolve));
    transport.onmessage?.({ jsonrpc: "2.0", id, method, params });
    return answer;
  };
}

async function connectTools(broker: SurfaceBroker, opts: Parameters<typeof createSurfaceFeature>[1] = {}) {
  const request = await connectServer<{ content: [{ text: string }]; isError?: boolean }>(broker, opts);
  return async (name: string, args: Record<string, unknown>, meta?: Record<string, unknown>) => {
    const { content, isError } = await request("tools/call", {
      name,
      arguments: args,
      ...(meta ? { _meta: meta } : {}),
    });
    return { text: content[0].text, isError: isError ?? false };
  };
}

describe("surface tools", () => {
  const ASK = 'surface "ask" title="Ask" wait=true { button "Go" on-click=emit("go") }';
  const waiting = (broker: SurfaceBroker) => vi.waitFor(() => expect(broker.waitingSurfaces()).toHaveLength(1));

  it("keeps every surface tool in Claude's view, not behind tool search", async () => {
    type Listed = { tools: { name: string; _meta?: Record<string, unknown> }[] };
    const request = await connectServer<Listed>(new SurfaceBroker({ onChunk: () => undefined }));
    const { tools } = await request("tools/list", {});
    expect(tools.map((t) => [t.name, t._meta?.["anthropic/alwaysLoad"]])).toEqual([
      ["surface_open", true],
      ["surface_patch", true],
      ["surface_close", true],
    ]);
  });

  it("tells Claude why the DSL is invalid, with a repair hint", async () => {
    const call = await connectTools(new SurfaceBroker({ onChunk: () => undefined }));
    const out = await call("surface_open", { dsl: 'surface "bad" { bogus-node x=1 }' });
    expect(out.isError).toBe(true);
    expect(out.text).toContain("Invalid surface DSL");
    expect(out.text).toContain("[unknown-primitive]");
    expect(out.text).toContain("no raw HTML");
  });

  it("opens and patches with the project's macros, and shows only primitives", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    broker.useMacros(parseMacros('define "stat" params=["value"] { card { text $param.value } }').macros);
    const call = await connectTools(broker);
    await call("surface_open", { dsl: 'surface "m" { stat value=1 }' });
    expect((await call("surface_patch", { dsl: 'patch "m" { append @m { stat value=2 } }' })).isError).toBe(false);
    expect(broker.snapshot()[0]?.surface.children.map((n) => [n.kind, n.id])).toEqual([
      ["card", "stat-1"],
      ["card", "stat-2"],
    ]);
    const bad = await call("surface_patch", { dsl: 'patch "m" { append @m { stat val=2 } }' });
    expect(bad.text).toContain("Macro 'stat' needs value=");
    expect(bad.text).toContain("Pass every param");
  });

  it("refuses a drawing with code while they are off, opened or patched in, and says what to do", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const call = await connectTools(broker);
    const sandbox = 'sandbox "<p>Hi</p>" label="Hi"';
    const out = await call("surface_open", { dsl: `surface "s" { card { ${sandbox} } }` });
    expect(out.isError).toBe(true);
    expect(out.text).toContain("[sandbox-off]");
    expect(out.text).toContain("Draw it with `drawing`");
    await call("surface_open", { dsl: 'surface "p" wait=false { text "Hi" }' });
    const patched = await call("surface_patch", { dsl: `patch "p" { append @p { ${sandbox} } }` });
    expect(patched.text).toContain("[sandbox-off]");
    expect(broker.snapshot()[0]?.surface.children).toHaveLength(1);

    broker.codeAllowed = true;
    const now = await call("surface_patch", { dsl: `patch "p" { append @p { ${sandbox} } }` });
    expect(now.isError).toBe(false);
  });

  it("changes the rest of a surface whose drawing with code went off, and says that the user doesn't see it", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const call = await connectTools(broker);
    broker.codeAllowed = true;
    await call("surface_open", {
      dsl: 'surface "p" wait=false { text "Hi" id="said"\nsandbox "<p>Map</p>" id="map" label="Map" }',
    });
    broker.codeAllowed = false;
    const said = await call("surface_patch", { dsl: 'patch "p" { data /done = 3 }' });
    expect(said.isError).toBe(false);
    expect(said.text).toContain("they don't see the <sandbox> on it");
    const redrawn = 'patch "p" { replace @map { sandbox "<p>A harbour</p>" id="map" label="Map" } }';
    expect((await call("surface_patch", { dsl: redrawn })).text).toContain("[sandbox-off]");
    expect((await call("surface_patch", { dsl: 'patch "p" { remove @map }' })).text).not.toContain("<sandbox>");
  });

  it("answers a non-blocking open at once, passing its data on", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const call = await connectTools(broker);
    expect(await call("surface_open", { dsl: LIVE_DSL, data: { step: 1, total: 2 } })).toEqual({
      text: 'Surface "build-progress" opened (rev 1, non-blocking).',
      isError: false,
    });
    expect(broker.snapshot()[0]?.data).toEqual({ step: 1, total: 2 });
  });

  it("returns what ended a blocking open: the reply, the click, a dismissal or a newer surface", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const call = await connectTools(broker);

    const sent = call("surface_open", { dsl: ASK });
    await waiting(broker);
    broker.reply("ask", 'reply "ask" { note "yes" }');
    expect(await sent).toEqual({ text: 'reply "ask" { note "yes" }', isError: false });

    const clicked = call("surface_open", { dsl: ASK });
    await waiting(broker);
    broker.action("ask", "go");
    expect(await clicked).toEqual({ text: 'surface-event "ask" { action "go" }', isError: false });

    const closed = call("surface_open", { dsl: ASK });
    await waiting(broker);
    broker.close("ask", "cancelled", "Dismissed by the user");
    expect(await closed).toEqual({ text: 'Surface "ask" cancelled: Dismissed by the user.', isError: false });

    const superseded = call("surface_open", { dsl: ASK });
    await waiting(broker);
    void call("surface_open", { dsl: 'surface "ask-2" wait=true { text "again" }' });
    expect(await superseded).toEqual({
      text: 'Surface "ask" superseded: Superseded by a newer surface.',
      isError: false,
    });
  });

  it("reports how many patch ops applied, which targets are missing, and why a patch is invalid", async () => {
    const call = await connectTools(new SurfaceBroker({ onChunk: () => undefined }));
    await call("surface_open", { dsl: LIVE_DSL });

    expect(await call("surface_patch", { dsl: 'patch "build-progress" { set @s1.badge "done" }' })).toEqual({
      text: 'Patched "build-progress" (rev 2, 1 ops applied).',
      isError: false,
    });
    expect(
      await call("surface_patch", { dsl: 'patch "build-progress" { set @nope.badge "x"; set @gone.tone ok }' }),
    ).toEqual({
      text: 'Patched "build-progress" (rev 3, 0 ops applied). Missing targets: nope, gone.',
      isError: false,
    });
    const invalid = await call("surface_patch", { dsl: 'surface "build-progress" {}' });
    expect(invalid.isError).toBe(true);
    expect(invalid.text).toContain("Invalid patch DSL — nothing was applied, fix and retry:");
    expect(invalid.text).toContain("[expected-patch]");
  });

  it("closes an open surface, and errors for one that is not open", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const call = await connectTools(broker);
    await call("surface_open", { dsl: LIVE_DSL });

    expect(await call("surface_close", { id: "build-progress" })).toEqual({
      text: 'Closed surface "build-progress".',
      isError: false,
    });
    expect(broker.snapshot()).toEqual([]);
    expect(await call("surface_close", { id: "build-progress" })).toEqual({
      text: 'No open surface "build-progress".',
      isError: true,
    });
  });

  it("holds a worker to its section, and leaves closing the shared surface to who opened it", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const askerFor = (toolUseId: string | undefined) =>
      toolUseId ? { kind: "subagent" as const, id: "t1", name: "api" } : { kind: "main" as const };
    const call = await connectTools(broker, { askerFor });
    const asWorker = { "claudecode/toolUseId": "toolu_sub" };
    await call("surface_open", {
      dsl: 'surface "mig" wait=false { card id="a" owner="api" { text id="t" "x" }; text id="u" "y" }',
    });

    expect((await call("surface_patch", { dsl: 'patch "mig" { set @t.role muted }' }, asWorker)).isError).toBe(false);
    const outside = await call("surface_patch", { dsl: 'patch "mig" { set @u.role muted }' }, asWorker);
    expect(outside.isError).toBe(true);
    expect(outside.text).toContain("@u isn't in the section of 'api'");
    expect(outside.text).toContain("Patch nodes inside the card or part");
    expect((await call("surface_close", { id: "mig" }, asWorker)).isError).toBe(true);
    expect(broker.snapshot()).toHaveLength(1);
    expect((await call("surface_close", { id: "mig" })).isError).toBe(false);
  });

  it("names the subagent that asked from the tool use id in the call's _meta", async () => {
    const broker = new SurfaceBroker({ onChunk: () => undefined });
    const askerFor = vi.fn((toolUseId: string | undefined) =>
      toolUseId === "toolu_sub" ? { kind: "subagent" as const, id: "t1", label: "Explore" } : { kind: "main" as const },
    );
    const call = await connectTools(broker, { askerFor });

    void call("surface_open", { dsl: ASK }, { "claudecode/toolUseId": "toolu_sub" });
    await vi.waitFor(() => expect(broker.waitingSurfaces()[0]?.asker).toBe("Subagent · Explore"));
    broker.close("ask");

    await call("surface_open", { dsl: LIVE_DSL });
    expect(askerFor).toHaveBeenLastCalledWith(undefined);
  });
});
