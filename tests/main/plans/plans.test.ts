import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import type { HandoffChecks, HandoffOutline } from "@moonvane/core/handoff";
import type { MainMsg, PermissionMode } from "@moonvane/core/protocol";
import type { ReadOnlyRequest } from "@moonvane/core/read-only";
import { describe, expect, it, vi } from "vitest";
import { openLog } from "../../../src/main/app/log.js";
import type { HandoffLink, PhaseNext } from "../../../src/main/plans/handoffs.js";
import type { PhaseDone } from "../../../src/main/plans/phase-checks.js";
import { MAX_ASK_QUESTION, Plans, type PlansDeps, type PlanView } from "../../../src/main/plans/plans.js";
import type { SessionInfo, SessionItem } from "../../../src/main/sessions/sessions.js";
import type { PhaseEnd } from "../../../src/shared/settings.js";

const CLAUDE = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const OTHER = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2c";
const THIRD = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2d";

const PLAN = `# Checkout rewrite

## 1. Payment API
- [x] Endpoints
- [x] Tests

## 2. Checkout screens
- [ ] Cart
- [ ] Pay

## 3. Ship it
- [ ] Release notes
`;

const OUTLINE: HandoffOutline = {
  goal: "Ship checkout.",
  done: "Built cart and payment.",
  decisions: ["Keys stay in the client."],
  didntWork: [],
  next: ["Fix the cart test I broke", "Pay"],
  readFirst: ["src/payments/gateway.ts"],
  questions: [],
};

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  }).trim();

function writeTranscript(projectsDir: string, sessionId: string, cwd: string, tokens: number | null): string {
  const folder = join(projectsDir, "proj");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${sessionId}.jsonl`);
  const lines = [
    JSON.stringify({ type: "user", cwd, message: { content: "Go" } }),
    ...(tokens === null
      ? []
      : [
          JSON.stringify({
            type: "assistant",
            cwd,
            message: {
              usage: {
                input_tokens: tokens,
                cache_creation_input_tokens: 0,
                cache_read_input_tokens: 0,
                output_tokens: 0,
              },
            },
          }),
        ]),
  ];
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

type FakeSession = {
  info: SessionInfo;
  claude: string | null;
};

type HarnessOptions = {
  phaseEnd?: PhaseEnd;
  pickPlan?: (folder: string) => Promise<string | null>;
  ask?: (request: ReadOnlyRequest) => Promise<unknown>;
  check?: PlansDeps["check"];
  failStart?: Error | null;
  failArchive?: Error | null;
  yourPulls?: readonly Pull[] | null;
  turnWaitMs?: number;
  onPlanTrusted?: (id: string) => void;
  onNeedsChanged?: (needs: readonly import("../../../src/shared/cards.js").PlanNeed[], quiet?: boolean) => void;
};

/** Real temp git repo with `docs/plan.md`, temp profile `plans.json`, temp `~/.claude/projects`, and a `Plans` harness. */
function makeHarness(opts: HarnessOptions = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "plans-")));
  const cwd = join(root, "project");
  mkdirSync(join(cwd, "docs"), { recursive: true });
  git(cwd, "init", "-q", "-b", "checkout/payments");
  const plan = join(cwd, "docs", "plan.md");
  writeFileSync(plan, PLAN);
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");

  const profile = join(root, "plans.json");
  const projects = join(root, "claude-projects");
  mkdirSync(projects, { recursive: true });
  const log = openLog(join(root, "logs"), "main", 100_000);

  let nextId = 1;
  let phaseEnd: PhaseEnd = opts.phaseEnd ?? "off";
  let failStart: Error | null = opts.failStart ?? null;
  let failArchive: Error | null = opts.failArchive ?? null;
  const live = new Map<string, FakeSession>();
  const started: {
    id: string;
    cwd: string;
    mode: PermissionMode | null;
    model: string | null;
    handoff: HandoffLink | null;
  }[] = [];
  const hostMessages: [string, Exclude<MainMsg, { type: "tab" }>][] = [];
  const planChanges: [string, PlanView][] = [];
  const phaseDones: [string, PhaseDone | null][] = [];
  const phaseNexts: PhaseNext[] = [];
  // Checks and progression run git, which a loaded runner can take seconds over: tests wait for the call itself.
  const waiting = new Set<() => void>();
  const until = (list: readonly unknown[], length: number) =>
    new Promise<void>((resolve) => {
      const check = () => {
        if (list.length < length) return;
        waiting.delete(check);
        resolve();
      };
      waiting.add(check);
      check();
    });
  const heard = () => {
    for (const check of waiting) check();
  };
  const asked: ReadOnlyRequest[] = [];
  const picked: string[] = [];

  const sessions = {
    list: () => [...live.values()].map((s) => ({ ...s.info })),
    claudeSession: (id: string) => {
      const entry = live.get(id);
      if (!entry) throw new Error(`No session ${id}`);
      return entry.claude;
    },
    start: async (
      folder: string,
      mode: PermissionMode | null,
      resume: string | null = null,
      title: string | null = null,
      model: string | null = null,
      handoff: HandoffLink | null = null,
      item: SessionItem | null = null,
    ) => {
      if (failStart) throw failStart;
      const id = String(nextId++);
      live.set(id, {
        info: {
          id,
          cwd: folder,
          state: "running",
          startedAt: Date.now(),
          ...(title ? { title } : {}),
          ...(handoff ? { handoff } : {}),
          ...(item ? { item } : {}),
        },
        claude: resume,
      });
      started.push({ id, cwd: folder, mode, model, handoff });
      return id;
    },
    archive: async (id: string) => {
      if (failArchive) throw failArchive;
      if (!live.delete(id)) throw new Error(`No session ${id}`);
      await plans.sync([...live.values()].map((s) => ({ id: s.info.id, claude: s.claude })));
    },
    send: (id: string, msg: Exclude<MainMsg, { type: "tab" }>) => {
      if (!live.has(id)) return false;
      hostMessages.push([id, msg]);
      return true;
    },
  };

  const linked: [string, string[]][] = [];
  const makePlans = (overrides: Partial<PlansDeps> = {}) =>
    new Plans({
      file: profile,
      sessions: () => sessions,
      ask: async (request, parse) => {
        asked.push(request);
        const raw = opts.ask
          ? await opts.ask(request)
          : request.schema
            ? { type: "done", result: "", structuredOutput: OUTLINE }
            : { type: "done", result: "Only network errors are retried." };
        return parse(raw);
      },
      pickPlan: async (folder) => {
        picked.push(folder);
        return opts.pickPlan ? opts.pickPlan(folder) : null;
      },
      folder: (p) => p,
      yourPulls: () => opts.yourPulls ?? null,
      phaseEnd: () => phaseEnd,
      onPlanChanged: (id, view) => planChanges.push([id, view]),
      onPhaseLinked: (id, earlier) => linked.push([id, earlier]),
      onPhaseDone: (id, done) => {
        phaseDones.push([id, done]);
        heard();
      },
      onPhaseNext: (next) => {
        phaseNexts.push(next);
        heard();
      },
      onRunError: (err) => {
        throw err;
      },
      log,
      claudeProjects: projects,
      ...(opts.check ? { check: opts.check } : {}),
      ...(opts.turnWaitMs === undefined ? {} : { turnWaitMs: opts.turnWaitMs }),
      ...(opts.onPlanTrusted ? { onPlanTrusted: opts.onPlanTrusted } : {}),
      ...(opts.onNeedsChanged ? { onNeedsChanged: opts.onNeedsChanged } : {}),
      ...overrides,
    });

  const plans = makePlans();

  /** Associates Claude Code session `claude` with live session `id` and syncs `plans`. */
  const learn = async (id: string, claude: string, tokens: number | null = 612_000) => {
    const entry = live.get(id);
    if (!entry) throw new Error(`No live session ${id}`);
    entry.claude = claude;
    writeTranscript(projects, claude, entry.info.cwd, tokens);
    await plans.sync([...live.values()].map((s) => ({ id: s.info.id, claude: s.claude })));
  };

  const cleanup = async () => {
    live.clear();
    await plans.sync([]);
  };

  return {
    root,
    cwd,
    plan,
    profile,
    projects,
    plans,
    sessions,
    live,
    started,
    linked,
    hostMessages,
    planChanges,
    phaseDones,
    phaseNexts,
    /** Resolves once `onPhaseDone` has been called at least `length` times. */
    untilPhaseDones: (length: number) => until(phaseDones, length),
    /** Resolves once `onPhaseNext` has been called at least `length` times. */
    untilPhaseNexts: (length: number) => until(phaseNexts, length),
    asked,
    picked,
    learn,
    cleanup,
    makePlans,
    setPhaseEnd: (next: PhaseEnd) => {
      phaseEnd = next;
    },
    setFailStart: (err: Error | null) => {
      failStart = err;
    },
    setFailArchive: (err: Error | null) => {
      failArchive = err;
    },
  };
}

describe("Plans", () => {
  describe("run", () => {
    it("picks docs/plan.md, starts on the first phase not done, links the run and tells the host", async () => {
      const h = makeHarness();
      const result = await h.plans.run({ cwd: h.cwd, mode: "plan", model: "opus" });
      expect(result).toEqual({
        id: "1",
        message:
          "Do phase 2 of docs/plan.md: Checkout screens. Tick its checkboxes in the file as you finish them, then call phase_done.",
      });
      expect(h.started).toEqual([{ id: "1", cwd: h.cwd, mode: "plan", model: "opus", handoff: null }]);
      expect(h.picked).toEqual([]);
      expect(h.plans.view("1")).toMatchObject({ file: join("docs", "plan.md"), current: 2, title: "Checkout rewrite" });
      expect(h.planChanges).toEqual([["1", expect.objectContaining({ current: 2 })]]);
      expect(h.hostMessages).toEqual([["1", { type: "plan" }]]);
      await h.cleanup();
    });

    it("falls back to plan.md, asks the user when neither exists, cancels cleanly, and rejects all-done plans", async () => {
      const bare = mkdtempSync(join(tmpdir(), "plans-bare-"));
      const customPlan = join(bare, "custom.md");
      writeFileSync(customPlan, PLAN);

      // Neither default exists and dialog cancels.
      const cancelled = makeHarness({ pickPlan: async () => null });
      expect(await cancelled.plans.run({ cwd: bare })).toBeNull();
      expect(cancelled.picked).toEqual([bare]);
      expect(cancelled.started).toEqual([]);
      await expect(cancelled.plans.run({ cwd: 42 })).rejects.toThrow("A plan run's folder must be a string");

      // Dialog picks custom.md.
      const picked = makeHarness({ pickPlan: async () => customPlan });
      const started = await picked.plans.run({ cwd: bare });
      expect(started?.message).toContain("Do phase 2 of custom.md");
      await picked.cleanup();

      // Root plan.md is picked without dialog; all-done plan throws.
      const rootPlan = join(bare, "plan.md");
      writeFileSync(rootPlan, "# Done\n\n## 1. Finished\n- [x] Everything\n");
      const done = makeHarness();
      await expect(done.plans.run({ cwd: bare })).rejects.toThrow("Every phase of plan.md is done");
      expect(done.picked).toEqual([]);
    });
  });

  describe("open", () => {
    it("lists the plans with a phase left to do, the default one first, then the last changed", async () => {
      const h = makeHarness();
      const folder = join(h.cwd, "docs", "plans");
      mkdirSync(folder);
      const write = (name: string, text: string, at: number) => {
        writeFileSync(join(folder, name), text);
        utimesSync(join(folder, name), at, at);
      };
      write("old.md", "## 1. Build\n- [ ] Update it\n", 1000);
      write("new.md", "# Move to Node 26\n\n## 1. Build\n- [x] Update it\n\n## 2. Tests\n- [ ] Run them\n", 2000);
      write("done.md", "# Done\n\n## 1. Build\n- [x] Update it\n", 3000);
      write("notes.md", "# Notes\n\nNot a plan.\n", 4000);
      expect(await h.plans.open(h.cwd)).toEqual([
        { file: h.plan, name: "Checkout rewrite", phases: 3, next: { number: 2, name: "Checkout screens" } },
        { file: join(folder, "new.md"), name: "Move to Node 26", phases: 2, next: { number: 2, name: "Tests" } },
        {
          ...{ file: join(folder, "old.md"), name: join("docs", "plans", "old.md"), phases: 1 },
          next: { number: 1, name: "Build" },
        },
      ]);
      expect(await h.plans.open(h.root)).toEqual([]);
    });

    it("passes over a link to nothing, a folder named like a plan, and a file where docs would be", async () => {
      const h = makeHarness();
      mkdirSync(join(h.cwd, "docs", "plans", "folder.md"), { recursive: true });
      symlinkSync(join(h.root, "gone.md"), join(h.cwd, "docs", "plans", "link.md"));
      expect((await h.plans.open(h.cwd)).map((p) => p.file)).toEqual([h.plan]);
      const bare = join(h.root, "bare");
      mkdirSync(bare);
      writeFileSync(join(bare, "docs"), "");
      writeFileSync(join(bare, "plan.md"), PLAN);
      expect((await h.plans.open(bare)).map((p) => p.file)).toEqual([join(bare, "plan.md")]);
      expect((await h.plans.run({ cwd: bare }))?.message).toContain("Do phase 2 of plan.md");
      await h.cleanup();
    });

    it("runs a listed plan or one the user picks, and no other file the page names", async () => {
      const other = join(mkdtempSync(join(tmpdir(), "plans-other-")), "plan.md");
      writeFileSync(other, PLAN);
      const h = makeHarness({ pickPlan: async () => other });
      mkdirSync(join(h.cwd, "docs", "plans"));
      const file = join(h.cwd, "docs", "plans", "node.md");
      writeFileSync(file, "## 1. Build\n- [ ] Update it\n");
      expect((await h.plans.run({ cwd: h.cwd, file }))?.message).toContain(
        `Do phase 1 of ${join("docs", "plans", "node.md")}: Build.`,
      );
      // docs/plan.md is there, but null asks for a file all the same.
      await h.plans.run({ cwd: h.cwd, file: null });
      expect([h.picked, h.plans.view("2")?.path]).toEqual([[h.cwd], other]);
      await expect(h.plans.run({ cwd: h.cwd, file: other })).rejects.toThrow("runs only a plan it listed");
      await h.cleanup();
    });
  });

  describe("run in an open session", () => {
    const TICKED = PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay");
    /** Phase 2 run and ended in open session 1, which had work in it before. */
    async function ranPhase2(opts: HarnessOptions = {}) {
      const h = makeHarness(opts);
      await h.sessions.start(h.cwd, "acceptEdits", CLAUDE);
      writeTranscript(h.projects, CLAUDE, h.cwd, 90_000);
      const run = await h.plans.run({ session: "1", file: h.plan });
      expect(run).toEqual({ id: "1", message: expect.stringContaining("Do phase 2 of docs/plan.md") });
      writeFileSync(h.plan, TICKED);
      await h.untilPhaseDones(1);
      return h;
    }
    /** Runs the next phase of `file` in session `id`, whose message goes to Claude at once. */
    async function runAndSend(h: ReturnType<typeof makeHarness>, id = "1", file = h.plan) {
      const ran = await h.plans.run({ session: id, file });
      h.plans.messageSent(id, ran?.message ?? "");
      return ran;
    }
    /** Holds sessions that start until `go`; `starting` resolves once one is about to. */
    function holdStart(h: ReturnType<typeof makeHarness>) {
      const { start } = h.sessions;
      let go = () => {};
      const held = new Promise<void>((resolve) => (go = resolve));
      const starting = new Promise<void>((resolve) => {
        h.sessions.start = async (...args) => {
          resolve();
          await held;
          return start(...args);
        };
      });
      return { starting, go };
    }
    const saved = (h: ReturnType<typeof makeHarness>) =>
      h.plans.past().then((past) => past.map((p) => p.ran.map((r) => [r.number, r.session])));

    it("starts no session, runs in the session's folder and saves the phase at once", async () => {
      const h = makeHarness();
      await h.sessions.start(h.cwd, "acceptEdits", CLAUDE);
      await h.plans.run({ session: "1", file: h.plan, cwd: "/elsewhere" });
      expect(h.started).toHaveLength(1);
      expect(h.plans.view("1")).toMatchObject({ current: 2, path: h.plan });
      expect(h.hostMessages).toEqual([["1", { type: "plan" }]]);
      // No sync has come since.
      const after = h.makePlans();
      await after.load();
      expect((await after.past())[0]?.ran).toMatchObject([{ number: 2, session: CLAUDE }]);
      await h.cleanup();
    });

    it("learns the conversation of a session that had none yet", async () => {
      const h = makeHarness();
      await h.sessions.start(h.cwd, null);
      await h.plans.run({ session: "1", file: h.plan });
      await h.learn("1", CLAUDE);
      expect(await saved(h)).toEqual([[[2, CLAUDE]]]);
      await h.cleanup();
    });

    it("runs the next phase in the same session, puts the last card away, and goes on with it after a restart", async () => {
      const h = await ranPhase2();
      const next = await h.plans.run({ session: "1", file: h.plan });
      expect(next).toEqual({ id: "1", message: expect.stringContaining("Do phase 3 of docs/plan.md: Ship it.") });
      expect(h.phaseDones.at(-1)).toEqual(["1", null]);
      expect(h.plans.phaseChecks("1")).toBeNull();
      expect(h.plans.view("1")).toMatchObject({ current: 3 });
      expect(await saved(h)).toEqual([
        [
          [2, CLAUDE],
          [3, CLAUDE],
        ],
      ]);
      await h.cleanup();

      const after = h.makePlans();
      await after.load();
      await h.sessions.start(h.cwd, null, CLAUDE);
      await after.sync([{ id: "2", claude: CLAUDE }]);
      expect(after.view("2")).toMatchObject({ current: 3 });
      // Written mid-phase 3, so the handoff goes on with that phase, not with the one after the first it ran.
      const { file, outline } = await after.writeHandoff("2");
      expect(outline.next[0]).toBe("Release notes");
      expect((await after.startHandoff(file, null, null)).message).toContain("Do phase 3 of docs/plan.md");
      await after.sync([]);
    });

    it("ends the second phase as any other", async () => {
      const h = await ranPhase2({ phaseEnd: "ask" });
      await runAndSend(h);
      writeFileSync(h.plan, TICKED.replace("[ ] Release notes", "[x] Release notes"));
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      await h.untilPhaseDones(3);
      expect(h.phaseDones.at(-1)).toMatchObject(["1", { phase: 3, name: "Ship it" }]);
      // Only phase 2 asked for a handoff: phase 3 is the last.
      expect(h.phaseNexts).toHaveLength(1);
      await h.cleanup();
    });

    it("goes on after a restart with the plan it ran last, of several", async () => {
      const h = makeHarness();
      const other = join(h.cwd, "plan.md");
      writeFileSync(other, "## 1. Build\n- [ ] Update it\n");
      await h.sessions.start(h.cwd, null, CLAUDE);
      for (const file of [h.plan, other, h.plan]) await h.plans.run({ session: "1", file });
      await h.cleanup();
      const after = h.makePlans();
      await after.load();
      await after.sync([{ id: "2", claude: CLAUDE }]);
      expect(after.view("2")).toMatchObject({ path: h.plan, current: 2 });
      await after.sync([]);
    });

    it("refuses early phase_done with open checkboxes so the phase stays active until ticked", async () => {
      const h = makeHarness({ phaseEnd: "ask" });
      await h.sessions.start(h.cwd, null, CLAUDE);
      writeTranscript(h.projects, CLAUDE, h.cwd, 1000);
      await runAndSend(h);
      expect(await h.plans.calledDone("1")).toEqual({
        ok: false,
        phase: 2,
        name: "Checkout screens",
        file: join("docs", "plan.md"),
        open: ["Cart", "Pay"],
      });
      expect(h.phaseNexts).toEqual([]);
      expect((await h.plans.writeHandoff("1")).outline.next[0]).toBe("Cart");
      writeFileSync(h.plan, TICKED);
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      expect(h.phaseNexts).toHaveLength(1);
      await h.cleanup();
    });

    it("takes phase_done only once the phase's message went to Claude, behind any other in the queue", async () => {
      const h = makeHarness({ phaseEnd: "ask" });
      await h.sessions.start(h.cwd, null, CLAUDE);
      writeTranscript(h.projects, CLAUDE, h.cwd, 1000);
      const ran = await h.plans.run({ session: "1", file: h.plan });
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      h.plans.messageSent("1", "Fix the typo first");
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      expect(h.phaseNexts).toEqual([]);
      h.plans.messageSent("1", ran?.message ?? "");
      writeFileSync(h.plan, TICKED);
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      expect(h.phaseNexts).toHaveLength(1);
      await h.cleanup();
    });

    it("takes phase_done once your next message went when the phase's own was deleted from the queue", async () => {
      const h = makeHarness({ phaseEnd: "ask" });
      await h.sessions.start(h.cwd, null, CLAUDE);
      writeTranscript(h.projects, CLAUDE, h.cwd, 1000);
      const ran = await h.plans.run({ session: "1", file: h.plan });
      h.plans.unqueued("1", "Fix the typo first");
      h.plans.messageSent("1", "Run the tests");
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      h.plans.unqueued("1", ran?.message);
      // The turn that ran meanwhile is still about earlier work.
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      expect(h.plans.view("1")).toMatchObject({ current: 2 });
      h.plans.messageSent("1", "Do phase 2, the cart first");
      writeFileSync(h.plan, TICKED);
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      expect(h.phaseNexts).toHaveLength(1);
      expect(() => h.plans.unqueued("1", null)).toThrow("a queue change it can't read");
      await h.cleanup();
    });

    it("starts no next phase on its own once another open session took it, and keeps the handoff", async () => {
      let answer = () => {};
      const asking = new Promise<void>((resolve) => (answer = resolve));
      const h = await ranPhase2({
        phaseEnd: "auto",
        ask: async () => {
          await asking;
          return { type: "done", result: "", structuredOutput: OUTLINE };
        },
      });
      await h.sessions.start(h.cwd, null, OTHER, "Release work");
      await h.plans.run({ session: "2", file: h.plan });
      answer();
      await h.untilPhaseNexts(1);
      expect(h.phaseNexts).toEqual([{ from: "1", step: "taken", phase: 3, session: "Release work" }]);
      expect(h.started).toHaveLength(2);
      expect(h.plans.view("2")).toMatchObject({ current: 3, handoffs: [{ number: 2 }] });
      await h.cleanup();
    });

    it("still ends the phase on a tick when its message was deleted from the queue", async () => {
      const h = makeHarness();
      await h.sessions.start(h.cwd, null, CLAUDE);
      writeTranscript(h.projects, CLAUDE, h.cwd, 1000);
      await h.plans.run({ session: "1", file: h.plan });
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      writeFileSync(h.plan, TICKED);
      await h.untilPhaseDones(1);
      expect(h.phaseDones).toMatchObject([["1", { phase: 2, ticked: true }]]);
      await h.cleanup();
    });

    it("goes on from a handoff with the plan that wrote it, not the one the session ran since", async () => {
      const h = await ranPhase2();
      const { file } = await h.plans.writeHandoff("1");
      const other = join(h.cwd, "plan.md");
      writeFileSync(other, "## 1. Build\n- [ ] Update it\n");
      await h.plans.run({ session: "1", file: other });
      expect((await h.plans.startHandoff(file, null, null)).message).toContain("Do phase 3 of docs/plan.md");
      await h.cleanup();
    });

    it("refuses a session that stopped or was archived while the file dialog was open", async () => {
      let during = () => {};
      const h = makeHarness({
        pickPlan: async () => {
          during();
          return h.plan;
        },
      });
      await h.sessions.start(h.cwd, null, CLAUDE);
      during = () => {
        (h.live.get("1") as FakeSession).info.state = "stopped";
      };
      await expect(h.plans.run({ session: "1", file: null })).rejects.toThrow("The session isn't running");
      during = () => h.live.delete("1");
      (h.live.get("1") as FakeSession).info.state = "running";
      await expect(h.plans.run({ session: "1", file: null })).rejects.toThrow("No session 1");
      expect(h.plans.view("1")).toBeNull();
    });

    it("refuses a phase another open session still works on, naming it, until that one ends it or closes", async () => {
      const h = makeHarness();
      await h.sessions.start(h.cwd, null, CLAUDE, "Checkout work");
      await h.sessions.start(h.cwd, null, OTHER);
      for (const claude of [CLAUDE, OTHER]) writeTranscript(h.projects, claude, h.cwd, 1000);
      await runAndSend(h);
      const refused = 'Phase 2 already runs in the session "Checkout work". Run it there, or archive that one first.';
      await expect(runAndSend(h, "2")).rejects.toThrow(refused);
      expect(h.plans.view("2")).toBeNull();
      expect(await saved(h)).toEqual([[[2, CLAUDE]]]);
      // Its own session can run it again.
      await runAndSend(h);

      writeFileSync(h.plan, TICKED);
      await h.plans.calledDone("1");
      writeFileSync(h.plan, PLAN);
      await runAndSend(h, "2");
      expect(await saved(h)).toEqual([[[2, OTHER]]]);
      // The first lost it, so it is refused in turn, until the second closes.
      await expect(runAndSend(h)).rejects.toThrow("already runs in the session");
      await h.sessions.archive("2");
      await runAndSend(h);
      expect(await saved(h)).toEqual([[[2, CLAUDE]]]);
      await h.cleanup();
    });

    it("starts no new session on a phase that an open session still works on, until that one ends it or stops", async () => {
      const h = makeHarness();
      await h.sessions.start(h.cwd, null, CLAUDE, "Checkout work");
      writeTranscript(h.projects, CLAUDE, h.cwd, 1000);
      await runAndSend(h);
      const refused = 'Phase 2 already runs in the session "Checkout work". Run it there, or archive that one first.';
      await expect(h.plans.run({ cwd: h.cwd })).rejects.toThrow(refused);
      expect(h.started).toHaveLength(1);

      const first = h.live.get("1") as FakeSession;
      first.info.state = "stopped";
      expect((await h.plans.run({ cwd: h.cwd }))?.id).toBe("2");
      await h.learn("2", OTHER);
      // Started again, the first has lost the phase to the second.
      first.info.state = "running";
      await expect(runAndSend(h)).rejects.toThrow("Phase 2 already runs in the session");

      await h.sessions.archive("2");
      // The first is open again, so the phase is its own once more until it closes.
      await expect(h.plans.run({ cwd: h.cwd })).rejects.toThrow('runs in the session "Checkout work"');
      await h.sessions.archive("1");
      expect((await h.plans.run({ cwd: h.cwd }))?.id).toBe("3");
      await h.learn("3", THIRD);
      // Once ended and re-opened in the plan file, the phase runs again, and its new session holds it as the first did.
      writeFileSync(h.plan, TICKED);
      await h.plans.calledDone("3");
      writeFileSync(h.plan, PLAN);
      expect((await h.plans.run({ cwd: h.cwd }))?.id).toBe("4");
      await expect(h.plans.run({ cwd: h.cwd })).rejects.toThrow("Phase 2 already runs in the session");
      await h.cleanup();
    });

    it("ends a phase run again only for the session that has it now", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      writeFileSync(h.plan, TICKED);
      await h.plans.calledDone("1");
      await h.untilPhaseDones(1);
      writeFileSync(h.plan, PLAN);
      await vi.waitFor(() => expect(h.plans.view("1")?.phases[1]?.done).toBe(false));
      await h.plans.run({ cwd: h.cwd });
      // Also before the new session's first turn.
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      await h.learn("2", OTHER);
      await expect(h.plans.run({ cwd: h.cwd })).rejects.toThrow("Phase 2 already runs in the session");
      writeFileSync(h.plan, TICKED);
      await h.untilPhaseDones(3);
      // The first's card goes when the phase starts again.
      expect(h.phaseDones).toMatchObject([
        ["1", { phase: 2 }],
        ["1", null],
        ["2", { phase: 2, ticked: true }],
      ]);
      await h.cleanup();
    });

    it("lets a new session run a phase whose session's Claude Code ended by itself", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      (h.live.get("1") as FakeSession).info.stoppedAt = 1;
      expect((await h.plans.run({ cwd: h.cwd }))?.id).toBe("2");
      await h.cleanup();
    });

    it("gives a phase back to its first session once the one that took it over is closed", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const { file } = await h.plans.writeHandoff("1");
      await h.plans.startHandoff(file, null, null);
      await h.learn("2", OTHER);
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      await h.sessions.archive("2");
      writeFileSync(h.plan, TICKED);
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      await h.cleanup();
    });

    it("gives the phase's record back with it, so the handoff at its end starts the next phase", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const midway = await h.plans.writeHandoff("1");
      await h.plans.startHandoff(midway.file, null, null);
      await h.learn("2", OTHER);
      expect(await saved(h)).toEqual([[[2, OTHER]]]);
      await h.sessions.archive("2");
      expect(await saved(h)).toEqual([[[2, CLAUDE]]]);
      expect(h.plans.view("1")?.handoffs).toMatchObject([{ number: 2, file: midway.file }]);

      writeFileSync(h.plan, TICKED);
      await h.plans.calledDone("1");
      const { file } = await h.plans.writeHandoff("1");
      const next = await h.plans.startHandoff(file, null, null);
      expect(next.message).toContain("Do phase 3");
      expect(h.plans.view(next.id)).toMatchObject({ current: 3, handoffs: [{ number: 2, file }] });
      await h.cleanup();
    });

    it("leaves the record with a session that handed the phase on before it closed", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      await h.plans.startHandoff((await h.plans.writeHandoff("1")).file, null, null);
      await h.learn("2", OTHER);
      const { file } = await h.plans.writeHandoff("2");
      await h.sessions.archive("2");
      const next = await h.plans.startHandoff(file, null, null);
      expect(h.plans.view(next.id)).toMatchObject({ current: 2, handoffs: [{ number: 2, file }] });
      await h.cleanup();
    });

    it("leaves the record with the session that ended the phase when that one closes", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const { file } = await h.plans.writeHandoff("1");
      await h.plans.startHandoff(file, null, null);
      await h.learn("2", OTHER);
      writeFileSync(h.plan, TICKED);
      await h.plans.calledDone("2");
      await h.sessions.archive("2");
      expect(await saved(h)).toEqual([[[2, OTHER]]]);
      await h.cleanup();
    });

    it("starts the next phase once, whether from the handoff or as a run of the plan", async () => {
      const refused = "A session for phase 3 is starting already.";
      const ended = async () => {
        const h = makeHarness();
        await h.plans.run({ cwd: h.cwd });
        await h.learn("1", CLAUDE);
        writeFileSync(h.plan, TICKED);
        await h.plans.calledDone("1");
        const { file } = await h.plans.writeHandoff("1");
        return { h, file, ...holdStart(h) };
      };
      const one = await ended();
      const handoff = one.h.plans.startHandoff(one.file, null, null);
      await one.starting;
      await expect(one.h.plans.run({ cwd: one.h.cwd })).rejects.toThrow(refused);
      one.go();
      expect((await handoff).id).toBe("2");
      expect(one.h.started).toHaveLength(2);
      await one.h.cleanup();

      const other = await ended();
      const run = other.h.plans.run({ cwd: other.h.cwd });
      await other.starting;
      await expect(other.h.plans.startHandoff(other.file, null, null)).rejects.toThrow(refused);
      other.go();
      expect((await run)?.id).toBe("2");
      expect(other.h.started).toHaveLength(2);
      await other.h.cleanup();
    });

    it("starts no next phase on its own while a run of the plan starts it", async () => {
      let answer = () => {};
      const asking = new Promise<void>((resolve) => (answer = resolve));
      const h = await ranPhase2({
        phaseEnd: "auto",
        ask: async () => {
          await asking;
          return { type: "done", result: "", structuredOutput: OUTLINE };
        },
      });
      const { starting, go } = holdStart(h);
      const run = h.plans.run({ cwd: h.cwd, file: h.plan });
      await starting;
      answer();
      await h.untilPhaseNexts(1);
      expect(h.phaseNexts).toMatchObject([{ step: "failed", error: "A session for phase 3 is starting already." }]);
      go();
      expect((await run)?.id).toBe("2");
      expect(h.started).toHaveLength(2);
      await h.cleanup();
    });

    it("leaves a phase to the later session when the first one's first turn comes after it", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      const first = h.live.get("1") as FakeSession;
      first.info.state = "stopped";
      await h.plans.run({ cwd: h.cwd });
      await h.learn("2", OTHER);
      first.info.state = "running";
      await h.learn("1", CLAUDE);
      expect(await saved(h)).toEqual([[[2, OTHER]]]);
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      writeFileSync(h.plan, TICKED);
      expect(await h.plans.calledDone("2")).toEqual({ ok: true, ended: true });
      await h.cleanup();
    });

    it("starts one session when the same phase is run twice at once", async () => {
      const h = makeHarness();
      const { starting, go } = holdStart(h);
      const run = h.plans.run({ cwd: h.cwd });
      await starting;
      await expect(h.plans.run({ cwd: h.cwd })).rejects.toThrow("A session for phase 2 is starting already.");
      go();
      await run;
      expect(h.started).toHaveLength(1);
      await h.cleanup();
    });

    it("lets a session that took a phase over mid-way run it again, and not the one that handed it off", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const { file } = await h.plans.writeHandoff("1");
      await h.plans.startHandoff(file, null, null);
      await h.learn("2", OTHER);
      await expect(runAndSend(h)).rejects.toThrow("Phase 2 already runs in the session");
      expect((await runAndSend(h, "2"))?.message).toContain("Do phase 2");
      await h.cleanup();
    });

    it("leaves the phase to the session that has taken it since, when the one before it is stopped", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const first = await h.plans.writeHandoff("1");
      await h.plans.startHandoff(first.file, null, null);
      await h.learn("2", OTHER);
      const second = await h.plans.writeHandoff("2");
      await h.plans.startHandoff(second.file, null, null);
      await h.learn("3", THIRD);
      await h.plans.stop("2");
      expect(await saved(h)).toEqual([[[2, THIRD]]]);
      expect(h.linked).toEqual([
        ["2", ["1"]],
        ["3", ["1", "2"]],
      ]);
      expect(h.plans.phasesBefore("3")).toEqual(["1"]);
      expect(h.plans.phasesBefore("1")).toEqual([]);
      await h.cleanup();
    });

    it("keeps a handoff with the phase it was written for, and starts nothing on its own, once the session runs another", async () => {
      let answer = () => {};
      const asking = new Promise<void>((resolve) => (answer = resolve));
      const h = await ranPhase2({
        phaseEnd: "auto",
        ask: async () => {
          await asking;
          return { type: "done", result: "", structuredOutput: OUTLINE };
        },
      });
      await h.plans.run({ session: "1", file: h.plan });
      answer();
      await vi.waitFor(() => expect(h.plans.view("1")?.handoffs).toMatchObject([{ number: 2 }]));
      // Long enough for the phase to have been started.
      await new Promise((r) => setTimeout(r, 30));
      expect(h.started).toHaveLength(1);
      expect(h.phaseNexts).toEqual([]);
      await h.cleanup();
    });

    it("doesn't archive the session on Stop, since it had work before the phase", async () => {
      const h = await ranPhase2();
      await expect(h.plans.stop("1")).rejects.toThrow("had work in it before this phase");
      expect(h.live.has("1")).toBe(true);
      await h.cleanup();
    });

    it("refuses a read-only, stopped or unknown session, and a coordinator", async () => {
      const h = makeHarness();
      await h.sessions.start(h.cwd, null, CLAUDE);
      const { info } = h.live.get("1") as FakeSession;
      const run = () => h.plans.run({ session: "1", file: h.plan });
      info.readOnly = true;
      await expect(run()).rejects.toThrow("A read-only session can't run a phase");
      delete info.readOnly;
      info.coordinator = { mode: null, model: null };
      await expect(run()).rejects.toThrow("A coordinator can't run a phase");
      await expect(h.plans.writeHandoff("1")).rejects.toThrow("A coordinator can't hand off");
      delete info.coordinator;
      info.state = "stopped";
      await expect(run()).rejects.toThrow("The session isn't running");
      await expect(h.plans.run({ session: "9", file: h.plan })).rejects.toThrow("No session 9");
      await expect(h.plans.run({ session: null })).rejects.toThrow("A session id must be a string");
      expect(h.plans.view("1")).toBeNull();
    });
  });

  describe("persistence, sync and host ready", () => {
    it("brings a run back after a restart by Claude Code session id and notifies the host on ready", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.plans.sync([{ id: "1", claude: null }]);
      await h.learn("1", CLAUDE);
      await h.cleanup();

      const after = h.makePlans();
      await after.load();
      await h.sessions.start(h.cwd, null, CLAUDE);
      await h.sessions.start(h.cwd, null, null);
      h.hostMessages.length = 0;
      await after.sync([
        { id: "2", claude: CLAUDE },
        { id: "3", claude: null },
      ]);
      expect(after.view("2")).toEqual({
        file: join("docs", "plan.md"),
        path: h.plan,
        title: "Checkout rewrite",
        phases: [
          { number: 1, name: "Payment API", done: true },
          { number: 2, name: "Checkout screens", done: false },
          { number: 3, name: "Ship it", done: false },
        ],
        current: 2,
        handoffs: [],
        error: null,
      });
      h.hostMessages.length = 0;
      after.onHostReady("2");
      after.onHostReady("3");
      expect(h.hostMessages).toEqual([["2", { type: "plan" }]]);
      await after.sync([]);
    });

    it.each([
      ["no list", {}, /is not a list of plan runs/],
      ["a run without a folder", [{ file: "/p/plan.md", phases: [] }], /no plan file, folder or phases/],
      [
        "a phase whose session is no Claude Code session",
        [{ file: "/p/plan.md", cwd: "/p", phases: [{ phase: 1, session: "../etc" }] }],
        /a phase of \/p\/plan\.md has no number or session/,
      ],
    ])("says what is wrong with a plans.json that holds %s", async (_, saved, wrong) => {
      const h = makeHarness();
      writeFileSync(h.profile, JSON.stringify(saved));
      await expect(h.plans.load()).rejects.toThrow(wrong);
    });

    it("knows a plan that ran after a restart, also once its file is gone", async () => {
      const h = makeHarness();
      const run = await h.plans.run({ cwd: h.cwd });
      await h.plans.sync([{ id: run?.id ?? "", claude: CLAUDE }]);
      rmSync(h.plan);
      const later = h.makePlans();
      await later.load();
      expect(later.hasRun(h.plan)).toBe(true);
      expect(later.hasRun(join(h.cwd, "docs", "plans", "other.md"))).toBe(false);
    });

    it("says so when the runs can't be saved", async () => {
      const h = makeHarness();
      const onRunError = vi.fn();
      const blocker = join(h.root, "blocker");
      writeFileSync(blocker, "");
      const plans = h.makePlans({ file: join(blocker, "plans.json"), onRunError });
      const run = await plans.run({ cwd: h.cwd });
      await plans.sync([{ id: run?.id ?? "", claude: CLAUDE }]);
      expect(onRunError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: expect.any(String) }));
      await plans.sync([]);
    });

    it("says on the strip that the plan's folder is gone when a session comes back to it", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      await h.cleanup();
      rmSync(join(h.cwd, "docs"), { recursive: true });
      const after = h.makePlans();
      await after.load();
      await after.sync([{ id: "2", claude: CLAUDE }]);
      expect(after.view("2")).toMatchObject({ current: 2, phases: [], error: expect.stringContaining("ENOENT") });
      await after.sync([]);
    });

    it("refuses non-string ids on view, phaseChecks and stop", async () => {
      const h = makeHarness();
      expect(h.plans.view("1")).toBeNull();
      expect(h.plans.phaseChecks("1")).toBeNull();
      expect(() => h.plans.view(1)).toThrow("MoonVane got a plan request it can't read.");
      expect(() => h.plans.phaseChecks(1)).toThrow("MoonVane got a phase request it can't read.");
      await expect(h.plans.stop(1)).rejects.toThrow("A session id must be a string");
    });
  });

  describe("plan file watching, phase_done and concurrency", () => {
    it("follows edits, keeps last phases on parse errors, and handles half-written files before a tick", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);

      // Parse error keeps last valid phases.
      writeFileSync(h.plan, "# Just notes\n");
      await vi.waitFor(() => expect(h.plans.view("1")?.error).toMatch(/no phases/));
      expect(h.plans.view("1")?.phases).toHaveLength(3);

      // Half-written file drops phase 2; saving with phase 2 ticked still ends phase 2.
      writeFileSync(h.plan, PLAN.slice(0, PLAN.indexOf("## 2.")));
      await vi.waitFor(() => expect(h.plans.view("1")?.phases).toHaveLength(1));

      const ticked = PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay");
      writeFileSync(h.plan, ticked);
      await h.untilPhaseDones(1);
      expect(h.phaseDones[0]).toEqual([
        "1",
        expect.objectContaining({
          phase: 2,
          name: "Checkout screens",
          file: "plan.md",
          ticked: true,
          tokens: 612_000,
        }),
      ]);
      expect(h.plans.phaseChecks("1")).toEqual(h.phaseDones[0]?.[1]);

      // Unticking, re-ticking and calling phase_done after the tick don't check again.
      writeFileSync(h.plan, PLAN);
      await vi.waitFor(() => expect(h.plans.view("1")?.phases[1]?.done).toBe(false));
      writeFileSync(h.plan, ticked);
      await vi.waitFor(() => expect(h.plans.view("1")?.phases[1]?.done).toBe(true));
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      // Long enough for another check to have ended.
      await new Promise((r) => setTimeout(r, 30));
      expect(h.phaseDones).toHaveLength(1);
      await h.cleanup();
    });

    it("keeps a session on its phase when a new phase is inserted before it, without ending early", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      expect(h.plans.view("1")).toMatchObject({ current: 2 });

      // Insert a brand-new open phase first: Payment API moves 1 -> 2 (done), Checkout screens moves 2 -> 3 (open).
      const inserted = PLAN.replace("## 1. Payment API", "## 1. Readme\n- [ ] Write readme\n\n## 2. Payment API")
        .replace("## 2. Checkout screens", "## 3. Checkout screens")
        .replace("## 3. Ship it", "## 4. Ship it");
      writeFileSync(h.plan, inserted);
      await vi.waitFor(() => expect(h.plans.view("1")?.phases).toHaveLength(4));

      // Session 1 moved with "Checkout screens" to phase 3 and did NOT end when Payment API moved into slot 2.
      expect(h.plans.view("1")?.current).toBe(3);
      await new Promise((r) => setTimeout(r, 40));
      expect(h.phaseDones).toEqual([]);
      expect(h.phaseNexts).toEqual([]);

      // Ticking "Checkout screens" (now phase 3) ends phase 3 and advances to phase 4 ("Ship it").
      writeFileSync(h.plan, inserted.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.untilPhaseDones(1);
      await h.untilPhaseNexts(1);
      expect(h.phaseDones[0]?.[1]).toMatchObject({ phase: 3, name: "Checkout screens", ticked: true });
      expect(h.phaseNexts[0]).toMatchObject({
        from: "1",
        step: "started",
        message: expect.stringContaining("Do phase 4 of docs/plan.md: Ship it."),
      });
      // Handoff stays attached to phase 3 ("Checkout screens"), never phase 1 ("Readme").
      expect(h.plans.view("1")?.handoffs.map((x) => x.number)).toEqual([3]);
      await h.cleanup();
    });

    it("keeps a session on its phase when an earlier finished phase is removed, and still runs the next phase", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      const four = `# Checkout rewrite

## 1. Setup
- [ ] Init

## 2. Checkout screens
- [ ] Cart

## 3. Ship it
- [ ] Release notes
`;
      writeFileSync(h.plan, four);
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      // Finish phase 1 and auto-advance to phase 2 (so phase 1 has a recorded handoff in plans.json).
      writeFileSync(h.plan, four.replace("[ ] Init", "[x] Init"));
      await h.untilPhaseNexts(1);
      await h.learn("2", OTHER);
      expect(h.plans.view("2")).toMatchObject({ current: 2 });

      // Remove phase 1 ("Setup") while session 2 works on "Checkout screens".
      const removed = `# Checkout rewrite

## 1. Checkout screens
- [ ] Cart

## 2. Ship it
- [ ] Release notes
`;
      writeFileSync(h.plan, removed);
      await vi.waitFor(() => expect(h.plans.view("2")?.phases).toHaveLength(2));

      // Session 2 stays on "Checkout screens" (now phase 1), and Setup's old handoff doesn't attach to it.
      expect(h.plans.view("2")).toMatchObject({ current: 1, handoffs: [] });
      await new Promise((r) => setTimeout(r, 40));
      expect(h.phaseNexts).toHaveLength(1);

      // Ticking "Checkout screens" (now phase 1) advances to phase 2 ("Ship it") instead of skipping it.
      writeFileSync(h.plan, removed.replace("[ ] Cart", "[x] Cart"));
      await h.untilPhaseNexts(2);
      expect(h.phaseNexts[1]).toMatchObject({
        from: "2",
        step: "started",
        message: expect.stringContaining("Do phase 2 of docs/plan.md: Ship it."),
      });
      await h.cleanup();
    });

    it("keeps a session on its phase when that phase is renamed in place", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const renamed = PLAN.replace("## 2. Checkout screens", "## 2. Checkout UI");
      writeFileSync(h.plan, renamed);
      await vi.waitFor(() => expect(h.plans.view("1")?.phases[1]?.name).toBe("Checkout UI"));
      expect(h.plans.view("1")?.current).toBe(2);

      writeFileSync(h.plan, renamed.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.untilPhaseDones(1);
      expect(h.phaseDones[0]?.[1]).toMatchObject({ phase: 2, name: "Checkout UI", ticked: true });
      await h.cleanup();
    });

    it("loads legacy plans.json without phase names and re-locates saved named phases moved while closed", async () => {
      const h = makeHarness();
      // Legacy file with phase number only (no `name`).
      writeFileSync(h.profile, JSON.stringify([{ file: h.plan, cwd: h.cwd, phases: [{ phase: 2, session: CLAUDE }] }]));
      const legacy = h.makePlans();
      await legacy.load();
      await h.sessions.start(h.cwd, null, CLAUDE);
      await legacy.sync([{ id: "1", claude: CLAUDE }]);
      expect(legacy.view("1")?.current).toBe(2);

      // Even after loading from a legacy file, inserting an earlier phase keeps session 1 on "Checkout screens" (now 3).
      const inserted = PLAN.replace("## 1. Payment API", "## 1. Readme\n- [ ] Write readme\n\n## 2. Payment API")
        .replace("## 2. Checkout screens", "## 3. Checkout screens")
        .replace("## 3. Ship it", "## 4. Ship it");
      writeFileSync(h.plan, inserted);
      await vi.waitFor(() => expect(legacy.view("1")?.phases).toHaveLength(4));
      expect(legacy.view("1")?.current).toBe(3);
      await vi.waitFor(() => expect(JSON.parse(readFileSync(h.profile, "utf8"))[0]?.phases[0]?.phase).toBe(3));
      await legacy.sync([]);

      // New file with saved phase name: if an earlier phase is removed while closed, launch re-locates it.
      writeFileSync(h.plan, PLAN.replace("## 1. Payment API\n- [x] Endpoints\n- [x] Tests\n\n", ""));
      const after = h.makePlans();
      await after.load();
      await after.sync([{ id: "1", claude: CLAUDE }]);
      expect(after.view("1")?.current).toBe(1);
      await after.sync([]);
    });

    it("does not let a removed phase's record hijack a later rename or block a shifted phase from starting", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      const three = `# Checkout rewrite

## 1. Setup
- [ ] Init

## 2. Checkout screens
- [ ] Cart

## 3. Ship it
- [ ] Release notes
`;
      writeFileSync(h.plan, three);
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      // Finish phase 1 ("Setup") so its handoff is recorded in plans.json and session 2 runs phase 2 ("Checkout screens").
      writeFileSync(h.plan, three.replace("[ ] Init", "[x] Init"));
      await h.untilPhaseNexts(1);
      await h.learn("2", OTHER);
      // End phase 2 after ticking its checkbox while session 1 ("Setup") stays open.
      writeFileSync(h.plan, three.replace("[ ] Init", "[x] Init").replace("[ ] Cart", "[x] Cart"));
      await h.plans.calledDone("2");
      await h.untilPhaseNexts(2);

      // Edit 1: remove phase 1 ("Setup") -> "Checkout screens" moves to 1; session 1 still open must NOT wipe phase 2's state.
      const removed = `# Checkout rewrite

## 1. Checkout screens
- [ ] Cart

## 2. Ship it
- [ ] Release notes
`;
      writeFileSync(h.plan, removed);
      await vi.waitFor(() => expect(h.plans.view("2")?.phases).toHaveLength(2));
      expect(h.plans.view("2")).toMatchObject({ current: 1, handoffs: [{ number: 1 }] });

      // Ticking "Checkout screens" now must NOT trigger a second advance (its advanced state survived the shift).
      writeFileSync(h.plan, removed.replace("[ ] Cart", "[x] Cart"));
      await vi.waitFor(() => expect(h.plans.view("2")?.phases[0]?.done).toBe(true));
      await new Promise((r) => setTimeout(r, 40));
      expect(h.phaseNexts).toHaveLength(2);

      // Edit 2: rename "Checkout screens" to "Checkout UI" -> Setup's old handoff must NOT attach to "Checkout UI".
      writeFileSync(
        h.plan,
        removed.replace("[ ] Cart", "[x] Cart").replace("## 1. Checkout screens", "## 1. Checkout UI"),
      );
      await vi.waitFor(() => expect(h.plans.view("2")?.phases[0]?.name).toBe("Checkout UI"));
      expect(h.plans.view("2")?.handoffs).toHaveLength(1);

      // Now remove "Checkout UI" too while session 2 is still open; "Ship it" becomes phase 1 (session 3 ended/archived).
      await h.sessions.archive("3");
      await h.plans.sync([
        { id: "1", claude: CLAUDE },
        { id: "2", claude: OTHER },
      ]);
      writeFileSync(h.plan, "# Checkout rewrite\n\n## 1. Ship it\n- [ ] Release notes\n");
      await vi.waitFor(() => expect(h.plans.view("2")?.phases).toHaveLength(1));
      const started = await h.plans.run({ cwd: h.cwd });
      expect(started?.message).toContain("Do phase 1 of docs/plan.md: Ship it.");
      await h.cleanup();
    });

    it("updates the Phase done card and stop() rollback when phases shift mid-flight", async () => {
      let gateChecks = false;
      let releaseCheck = () => {};
      const checkGate = new Promise<void>((resolve) => {
        releaseCheck = resolve;
      });
      const h = makeHarness({
        check: async () => {
          if (gateChecks) await checkGate;
          return {
            branch: "main",
            commit: "abc1234",
            tests: null,
            uncommitted: 0,
            pull: null,
            tokens: 100,
          };
        },
      });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      // Mid-phase handoff -> session 2 takes over phase 2 ("Checkout screens"), replacing session 1's record.
      const handoff = await h.plans.writeHandoff("1");
      const next = await h.plans.startHandoff(handoff.file, null, null);
      await h.learn(next.id, OTHER);

      // End phase 2 while checks are still pending, then insert an earlier phase before checks finish.
      gateChecks = true;
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.plans.calledDone(next.id);
      const inserted = PLAN.replace("[ ] Cart", "[x] Cart")
        .replace("[ ] Pay", "[x] Pay")
        .replace("## 1. Payment API", "## 1. Readme\n- [ ] Write readme\n\n## 2. Payment API")
        .replace("## 2. Checkout screens", "## 3. Checkout screens")
        .replace("## 3. Ship it", "## 4. Ship it");
      writeFileSync(h.plan, inserted);
      await vi.waitFor(() => expect(h.plans.view(next.id)?.current).toBe(3));
      releaseCheck();
      await h.untilPhaseDones(1);
      expect(h.phaseDones[0]?.[1]).toMatchObject({ phase: 3, name: "Checkout screens" });

      // Stopping session 2 rolls back the replaced record (session 1) at the shifted phase 3.
      await h.plans.stop(next.id);
      expect(h.plans.view("1")).toMatchObject({ current: 3, handoffs: [{ number: 3, file: handoff.file }] });
      await h.cleanup();
    });

    it("waits until Claude's turn ends before checking and writing the handoff, so post-tick phase_done and tests are included", async () => {
      let seenTranscript = "";
      const h = makeHarness({
        phaseEnd: "auto",
        check: async (_cwd, transcript) => {
          seenTranscript = transcript;
          return { branch: "main", commit: "abc1234", uncommitted: 0, tokens: 612_000, tests: null, pull: null };
        },
      });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);

      // Turn starts; Claude ticks the last box mid-turn before calling phase_done and running tests.
      h.plans.turnStarted("1");
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await vi.waitFor(() => expect(h.plans.view("1")?.phases[1]?.done).toBe(true));
      await new Promise((r) => setTimeout(r, 40));
      // Neither checks nor handoff have run while the turn is still active.
      expect(h.asked).toHaveLength(0);
      expect(h.phaseDones).toHaveLength(0);
      expect(h.phaseNexts).toHaveLength(0);

      // Claude runs tests and calls phase_done before the turn finishes.
      const transcriptFile = writeTranscript(h.projects, CLAUDE, h.cwd, 612_000);
      writeFileSync(
        transcriptFile,
        `${readFileSync(transcriptFile, "utf8")}${JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "phase_done" }] } })}\n`,
      );
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      await new Promise((r) => setTimeout(r, 25));
      expect(h.asked).toHaveLength(0);

      // Once the turn ends, checks and handoff run against the settled transcript and advance to phase 3.
      h.plans.turnEnded("1");
      await h.untilPhaseDones(1);
      await h.untilPhaseNexts(1);
      expect(h.asked).toHaveLength(1);
      expect(seenTranscript).toContain("phase_done");
      expect(h.phaseNexts[0]).toMatchObject({
        from: "1",
        step: "started",
        message: expect.stringContaining("Do phase 3 of docs/plan.md: Ship it."),
      });
      await h.cleanup();
    });

    it("does not get stuck when a turn fails, is interrupted, exits, or never ends after a phase ticks", async () => {
      // 1. Failed turn: shows Phase done card and reports failed on phase:next instead of auto-starting or stalling.
      const failed = makeHarness({ phaseEnd: "auto" });
      await failed.plans.run({ cwd: failed.cwd });
      await failed.learn("1", CLAUDE);
      failed.plans.turnStarted("1");
      writeFileSync(failed.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await vi.waitFor(() => expect(failed.plans.view("1")?.phases[1]?.done).toBe(true));
      failed.plans.turnFailed("1", "API overloaded");
      failed.plans.turnEnded("1");
      await failed.untilPhaseDones(1);
      await failed.untilPhaseNexts(1);
      expect(failed.asked).toHaveLength(0);
      expect(failed.phaseNexts[0]).toEqual({
        from: "1",
        step: "failed",
        error: "The turn failed before the handoff could be written: API overloaded",
        file: null,
      });
      await failed.cleanup();

      // 2. User interrupted turn: even if a tick/phase_done arrives between interrupted and idle, checks wait for idle and no auto-advance runs.
      const stopped = makeHarness({ phaseEnd: "auto" });
      await stopped.plans.run({ cwd: stopped.cwd });
      await stopped.learn("1", CLAUDE);
      stopped.plans.turnStarted("1");
      stopped.plans.turnInterrupted("1");
      writeFileSync(stopped.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await vi.waitFor(() => expect(stopped.plans.view("1")?.phases[1]?.done).toBe(true));
      await new Promise((r) => setTimeout(r, 30));
      expect(stopped.phaseDones).toHaveLength(0);
      stopped.plans.turnEnded("1");
      await stopped.untilPhaseDones(1);
      await new Promise((r) => setTimeout(r, 30));
      expect(stopped.asked).toHaveLength(0);
      expect(stopped.phaseNexts).toEqual([]);
      await stopped.cleanup();

      // 3. Unexpected host crash fails safely; intentional stop/archive exits cleanly with no bogus failure.
      const crashed = makeHarness({ phaseEnd: "auto" });
      await crashed.plans.run({ cwd: crashed.cwd });
      await crashed.learn("1", CLAUDE);
      crashed.plans.turnStarted("1");
      writeFileSync(crashed.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await vi.waitFor(() => expect(crashed.plans.view("1")?.phases[1]?.done).toBe(true));
      crashed.plans.sessionExited("1", true);
      await crashed.untilPhaseNexts(1);
      expect(crashed.phaseNexts[0]).toMatchObject({
        from: "1",
        step: "failed",
        error: expect.stringContaining("stopped"),
        file: null,
      });
      await crashed.cleanup();

      const intentional = makeHarness({ phaseEnd: "auto" });
      await intentional.plans.run({ cwd: intentional.cwd });
      await intentional.learn("1", CLAUDE);
      intentional.plans.turnStarted("1");
      writeFileSync(intentional.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await vi.waitFor(() => expect(intentional.plans.view("1")?.phases[1]?.done).toBe(true));
      intentional.plans.sessionExited("1", false);
      await new Promise((r) => setTimeout(r, 30));
      expect(intentional.phaseNexts).toEqual([]);
      await intentional.cleanup();

      // 4. Turn never ends: safety timeout shows checks and surfaces a timeout error without spawning a second Claude beside it.
      const hung = makeHarness({ phaseEnd: "auto", turnWaitMs: 60 });
      await hung.plans.run({ cwd: hung.cwd });
      await hung.learn("1", CLAUDE);
      hung.plans.turnStarted("1");
      writeFileSync(hung.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await vi.waitFor(() => expect(hung.plans.view("1")?.phases[1]?.done).toBe(true));
      await hung.untilPhaseDones(1);
      await hung.untilPhaseNexts(1);
      expect(hung.asked).toHaveLength(0);
      expect(hung.phaseNexts[0]).toMatchObject({
        from: "1",
        step: "failed",
        error: expect.stringContaining("timeout"),
        file: null,
      });
      await hung.cleanup();

      // 5. Ask mode with an earlier open phase still reports failure on the highest phase when a turn fails, and superseding cancels the wait.
      const askPlan = `# Checkout rewrite

## 1. Payment API
- [ ] Endpoints

## 2. Ship it
- [ ] Release notes
`;
      const ask = makeHarness({ phaseEnd: "ask" });
      writeFileSync(ask.plan, askPlan.replace("[ ] Endpoints", "[x] Endpoints"));
      await ask.plans.run({ cwd: ask.cwd });
      await ask.learn("1", CLAUDE);
      writeFileSync(ask.plan, askPlan);
      await vi.waitFor(() => expect(ask.plans.view("1")?.phases[0]?.done).toBe(false));
      ask.plans.turnStarted("1");
      writeFileSync(ask.plan, askPlan.replace("[ ] Release notes", "[x] Release notes"));
      await ask.plans.calledDone("1");
      ask.plans.turnFailed("1", "rate limit");
      ask.plans.turnEnded("1");
      await ask.untilPhaseNexts(1);
      expect(ask.phaseNexts[0]).toMatchObject({
        from: "1",
        step: "failed",
        error: expect.stringContaining("rate limit"),
      });
      await ask.cleanup();

      // 6. Superseding a session waiting on turn end via run() cancels its timer so it never fires later.
      const superseded = makeHarness({ phaseEnd: "auto", turnWaitMs: 50 });
      await superseded.plans.run({ cwd: superseded.cwd });
      await superseded.learn("1", CLAUDE);
      superseded.plans.turnStarted("1");
      writeFileSync(superseded.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await superseded.plans.calledDone("1");
      writeFileSync(superseded.plan, PLAN);
      const taken = await superseded.plans.run({ cwd: superseded.cwd });
      expect(taken?.id).toBe("2");
      await new Promise((r) => setTimeout(r, 80));
      expect(superseded.phaseNexts).toEqual([]);
      await superseded.cleanup();
    });

    it("refuses early phase_done while checkboxes are open, naming the open checkboxes, and ends once ticked", async () => {
      const h = makeHarness({ phaseEnd: "ask" });
      expect(await h.plans.calledDone("99")).toEqual({ ok: true, ended: false });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);

      // All boxes open: phase_done is refused and nothing checks or advances.
      expect(await h.plans.calledDone("1")).toEqual({
        ok: false,
        phase: 2,
        name: "Checkout screens",
        file: join("docs", "plan.md"),
        open: ["Cart", "Pay"],
      });
      expect(h.phaseDones).toEqual([]);
      expect(h.phaseNexts).toEqual([]);

      // Only one box ticked, and an earlier phase inserted before the watcher fires: refusal reports the shifted phase 3 and remaining box.
      const shifted = PLAN.replace("## 1. Payment API", "## 1. Prep\n- [x] Ready\n\n## 2. Payment API")
        .replace("## 2. Checkout screens", "## 3. Checkout screens")
        .replace("[ ] Cart", "[x] Cart")
        .replace("## 3. Ship it", "## 4. Ship it");
      writeFileSync(h.plan, shifted);
      expect(await h.plans.calledDone("1")).toEqual({
        ok: false,
        phase: 3,
        name: "Checkout screens",
        file: join("docs", "plan.md"),
        open: ["Pay"],
      });
      expect(h.phaseDones).toEqual([]);
      expect(h.phaseNexts).toEqual([]);

      // All boxes ticked: phase_done syncs followed.plan, marks ticked: true immediately, and advances once.
      writeFileSync(h.plan, shifted.replace("[ ] Pay", "[x] Pay"));
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });
      await h.untilPhaseDones(1);
      expect(h.phaseDones[0]?.[1]).toMatchObject({ phase: 3, ticked: true });
      expect(h.phaseNexts).toEqual([{ from: "1", step: "ask" }]);
      await h.cleanup();

      // Stopped session never advances on calledDone even if the plan file is ticked.
      const stopped = makeHarness({ phaseEnd: "auto" });
      await stopped.plans.run({ cwd: stopped.cwd });
      await stopped.learn("1", CLAUDE);
      (stopped.live.get("1") as FakeSession).info.state = "stopped";
      writeFileSync(stopped.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      expect(await stopped.plans.calledDone("1")).toEqual({ ok: true, ended: false });
      await new Promise((r) => setTimeout(r, 30));
      expect(stopped.asked).toEqual([]);
      expect(stopped.phaseNexts).toEqual([]);
      await stopped.cleanup();
    });

    it("says the plan is done after its last phase and asks for no handoff, until the plan gets another phase", async () => {
      const h = makeHarness({ phaseEnd: "ask" });
      const allButLast = PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay");
      writeFileSync(h.plan, allButLast);
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const all = allButLast.replaceAll("[ ]", "[x]");
      writeFileSync(h.plan, all);
      await h.untilPhaseDones(1);
      expect(h.phaseDones[0]?.[1]).toMatchObject({ phase: 3, ticked: true, plan: h.plans.view("1")?.title });
      expect(h.phaseNexts).toEqual([]);

      writeFileSync(h.plan, `${all}\n## 4. Follow up\n- [ ] Tell support\n`);
      await h.untilPhaseDones(2);
      expect(h.phaseDones[1]?.[1]).toMatchObject({ phase: 3, ticked: true, plan: null });
      expect(h.plans.phaseChecks("1")).toMatchObject({ plan: null });

      // Taken out again, the file reads as a half-written one would: only the next edit says the plan is done.
      writeFileSync(h.plan, all);
      await vi.waitFor(() => expect(h.plans.view("1")?.phases).toHaveLength(3));
      expect(h.plans.phaseChecks("1")).toMatchObject({ plan: null });
      writeFileSync(h.plan, `${all}\n`);
      await h.untilPhaseDones(3);
      expect(h.phaseDones[2]?.[1]).toMatchObject({ plan: "Checkout rewrite" });

      // A box open again in the last phase itself.
      writeFileSync(h.plan, allButLast);
      await h.untilPhaseDones(4);
      expect(h.phaseDones[3]?.[1]).toMatchObject({ ticked: false, plan: null });
      await h.cleanup();
    });

    it("leaves the card of an earlier phase its own when a later one finishes the plan", async () => {
      const h = makeHarness({ phaseEnd: "off" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const two = PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay");
      writeFileSync(h.plan, two);
      await h.untilPhaseDones(1);
      writeFileSync(h.plan, two.replaceAll("[ ]", "[x]"));
      await vi.waitFor(() => expect(h.plans.view("1")?.phases.every((p) => p.done)).toBe(true));
      expect(h.plans.phaseChecks("1")).toMatchObject({ phase: 2, plan: null });
      expect(h.phaseDones).toHaveLength(1);
      await h.cleanup();
    });

    it("still asks for a handoff after the highest phase while an earlier one is open", async () => {
      const h = makeHarness({ phaseEnd: "ask" });
      const open = PLAN.replace("[x] Endpoints", "[ ] Endpoints")
        .replace("[ ] Cart", "[x] Cart")
        .replace("[ ] Pay", "[x] Pay");
      writeFileSync(h.plan, open.replace("[ ] Endpoints", "[x] Endpoints"));
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      writeFileSync(h.plan, open);
      await vi.waitFor(() => expect(h.plans.view("1")?.phases[0]?.done).toBe(false));
      writeFileSync(h.plan, open.replace("[ ] Release notes", "[x] Release notes"));
      await h.plans.calledDone("1");
      await h.untilPhaseDones(1);
      expect(h.phaseDones[0]?.[1]).toMatchObject({ phase: 3, plan: null });
      expect(h.phaseNexts).toEqual([{ from: "1", step: "ask" }]);
      await h.cleanup();
    });

    it("does not block afterPhase behind slow checks, and ignores stale checks finishing late", async () => {
      const deferredChecks: { resolve: (c: HandoffChecks) => void; reject: (err: Error) => void }[] = [];
      const h = makeHarness({
        phaseEnd: "ask",
        check: () =>
          new Promise<HandoffChecks>((resolve, reject) => {
            deferredChecks.push({ resolve, reject });
          }),
      });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);

      // Ticking phase 2 triggers check #1 (still pending!) and `ask` immediately in parallel.
      const phase2Done = PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay");
      writeFileSync(h.plan, phase2Done);
      await h.untilPhaseNexts(1);
      expect(h.phaseNexts).toEqual([{ from: "1", step: "ask" }]);
      expect(h.phaseDones).toEqual([]);
      await vi.waitFor(() => expect(deferredChecks).toHaveLength(1));

      // Starting and finishing phase 3 in the same session starts check #2 while check #1 is still in flight.
      const joined = await h.plans.run({ session: "1", file: h.plan });
      h.plans.messageSent("1", joined?.message ?? "");
      writeFileSync(h.plan, phase2Done.replace("[ ] Release notes", "[x] Release notes"));
      await vi.waitFor(() => expect(deferredChecks).toHaveLength(2));

      // Check #2 resolves first for phase 3.
      deferredChecks[1]?.resolve({
        branch: "main",
        commit: "abc",
        uncommitted: 0,
        tokens: 500,
        tests: null,
        pull: null,
      });
      await h.untilPhaseDones(1);
      expect(h.plans.phaseChecks("1")).toMatchObject({ phase: 3, ticked: true, tokens: 500 });

      // Stale check #1 resolves later and must NOT overwrite the newer phase 3 result.
      deferredChecks[0]?.resolve({
        branch: "main",
        commit: "old",
        uncommitted: 3,
        tokens: 100,
        tests: null,
        pull: null,
      });
      // Long enough for the stale answer to have been taken.
      await new Promise((r) => setTimeout(r, 20));
      expect(h.phaseDones).toHaveLength(1);
      expect(h.plans.phaseChecks("1")).toMatchObject({ phase: 3, ticked: true, tokens: 500 });
      await h.cleanup();
    });

    it("runs auto progression concurrently while check is pending, and leaves the last phase on its card", async () => {
      const gate: { release?: (c: HandoffChecks) => void } = {};
      let checkCalls = 0;
      let phaseCheckHeld = () => {};
      const held = new Promise<void>((resolve) => {
        phaseCheckHeld = resolve;
      });
      const h = makeHarness({
        phaseEnd: "auto",
        // Both checks read the transcript first, and either read can end first. The handoff asks before it checks, so
        // answering only once the phase check is held keeps the handoff's check from being the one held.
        ask: async () => {
          await held;
          return { type: "done", result: "", structuredOutput: OUTLINE };
        },
        check: (_cwd, _transcript, _yours) => {
          checkCalls++;
          // Hold the first call (from `#checkPhase`) open; let `writeHandoff`'s own check resolve right away.
          if (checkCalls === 1) {
            return new Promise<HandoffChecks>((resolve) => {
              gate.release = resolve;
              phaseCheckHeld();
            });
          }
          return Promise.resolve({
            branch: "checkout/payments",
            commit: "abc",
            uncommitted: 0,
            tokens: 612_000,
            tests: null,
            pull: null,
          });
        },
      });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);

      // Phase 2 ends: auto writes handoff and starts phase 3 BEFORE the phase check finishes!
      const phase2Done = PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay");
      writeFileSync(h.plan, phase2Done);
      await h.plans.calledDone("1");
      await h.untilPhaseNexts(1);
      expect(h.phaseDones).toEqual([]);
      expect(h.phaseNexts[0]).toEqual({
        from: "1",
        step: "started",
        id: "2",
        message: expect.stringContaining("Do phase 3 of docs/plan.md: Ship it."),
        plan: "Checkout rewrite",
        phase: 3,
      });
      expect(h.plans.view("2")).toMatchObject({ current: 3 });

      // Releasing the slow phase check still fills phase 2's card.
      gate.release?.({
        branch: "checkout/payments",
        commit: "abc",
        uncommitted: 0,
        tokens: 612_000,
        tests: null,
        pull: null,
      });
      await h.untilPhaseDones(1);

      // Ending phase 3 (the last phase) checks the card and starts no new session.
      await h.learn("2", OTHER, 200_000);
      writeFileSync(h.plan, phase2Done.replace("[ ] Release notes", "[x] Release notes"));
      await h.plans.calledDone("2");
      await h.untilPhaseDones(2);
      expect(h.phaseNexts).toHaveLength(1);
      expect(h.started).toHaveLength(2);
      await h.cleanup();
    });

    it("still advances after a phase when checks fail, and reports write/start failures on phase:next", async () => {
      const h = makeHarness({
        phaseEnd: "auto",
        ask: async () => {
          throw new Error("The fork stopped");
        },
        check: async () => {
          throw new Error("git blew up");
        },
      });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.plans.calledDone("1");
      await h.untilPhaseNexts(1);
      expect(h.phaseNexts[0]).toEqual({ from: "1", step: "failed", error: "The fork stopped", file: null });
      await h.cleanup();

      // Failure during start after handoff is written includes the handoff path so the user can retry Start.
      const h2 = makeHarness({ phaseEnd: "auto" });
      await h2.plans.run({ cwd: h2.cwd });
      await h2.learn("1", CLAUDE);
      h2.setFailStart(new Error("No session could start"));
      writeFileSync(h2.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h2.plans.calledDone("1");
      await h2.untilPhaseNexts(1);
      expect(h2.phaseNexts[0]).toEqual({
        from: "1",
        step: "failed",
        error: "No session could start",
        file: expect.stringMatching(/2-to-3\.md$/),
      });
      await h2.cleanup();
    });
  });

  describe("handoffs lifecycle, stop rollback and askPhase", () => {
    it("writes a mid-phase handoff with open checkboxes, saves edits, starts on the same phase, and rolls back on stop", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE, 400_000);
      // Tick Cart without waiting for the watcher: writeHandoff reads the plan file fresh.
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart"));

      const written = await h.plans.writeHandoff("1");
      expect(h.asked[0]).toMatchObject({
        cwd: h.cwd,
        resume: CLAUDE,
        forkSession: true,
        timeoutMs: 5 * 60_000,
        what: "Claude's handoff",
      });
      // Open checkbox "Pay" goes first, deduplicated from Claude's own list.
      expect(written.outline.next).toEqual(["Pay", "Fix the cart test I broke"]);
      expect(h.plans.view("1")?.handoffs).toEqual([{ number: 2, file: written.file, tokens: 400_000 }]);

      // Save edits over the handoff we wrote, and read it back; unknown paths are refused.
      const edited = { ...written.outline, questions: ["Apple Pay in phase 3?"] };
      expect(await h.plans.saveHandoff(written.file, edited)).toMatchObject({ file: written.file, outline: edited });
      expect(await h.plans.readHandoff(written.file)).toMatchObject({ file: written.file, outline: edited });
      const foreign = join(h.cwd, "docs", "plan.md");
      await expect(h.plans.saveHandoff(foreign, edited)).rejects.toThrow("MoonVane saves only handoffs it wrote.");
      await expect(h.plans.startHandoff(foreign, null, null)).rejects.toThrow(
        "MoonVane starts only from handoffs it wrote.",
      );
      await expect(h.plans.readHandoff(foreign)).rejects.toThrow(
        "MoonVane reads only handoffs it wrote or started from.",
      );
      await expect(h.plans.readHandoff(42)).rejects.toThrow("MoonVane reads only handoffs it wrote or started from.");

      // Mid-phase handoff starts session 2 on the SAME phase (2) and tells Claude about the user's edit.
      const started = await h.plans.startHandoff(written.file, "acceptEdits", "sonnet");
      expect(started.id).toBe("2");
      expect(started.message).toContain("user edited");
      expect(started.message).toContain("- Open questions: Apple Pay in phase 3?");
      expect(started.message).toContain("Do phase 2 of docs/plan.md: Checkout screens.");
      await h.learn("2", OTHER, 150_000);
      expect((await h.plans.past())[0]?.ran.map((r) => [r.number, r.session])).toEqual([[2, OTHER]]);

      // Writer still open: syncing in any order leaves phase 2 with session 2.
      await h.plans.sync([
        { id: "2", claude: OTHER },
        { id: "1", claude: CLAUDE },
      ]);
      expect((await h.plans.past())[0]?.ran.map((r) => [r.number, r.session])).toEqual([[2, OTHER]]);

      // Stop rolls back session 2 and restores session 1's record (including its handoff).
      await h.plans.stop("2");
      expect(h.plans.view("2")).toBeNull();
      expect((await h.plans.past())[0]?.ran.map((r) => [r.number, r.session])).toEqual([[2, CLAUDE]]);

      // After phase 2 ends, writing and starting goes on to phase 3; failed stop leaves the run intact, good stop forgets phase 3.
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.plans.calledDone("1");
      const endHandoff = await h.plans.writeHandoff("1");
      // Once ended, open checkboxes are no longer prepended.
      expect(endHandoff.outline.next).toEqual(OUTLINE.next);
      // Saving the same outline without changes (as HandoffSheet does on Start) does not claim user edits.
      await h.plans.saveHandoff(endHandoff.file, endHandoff.outline);
      const nextPhase = await h.plans.startHandoff(endHandoff.file, null, null);
      expect(nextPhase.message).not.toContain("user edited");
      expect(nextPhase.message).toContain("Do phase 3 of docs/plan.md: Ship it.");
      await h.learn(nextPhase.id, THIRD, 100_000);

      h.setFailArchive(new Error("It didn't stop"));
      await expect(h.plans.stop(nextPhase.id)).rejects.toThrow("It didn't stop");
      expect(h.plans.view(nextPhase.id)).toMatchObject({ current: 3 });

      h.setFailArchive(null);
      await h.plans.stop(nextPhase.id);
      expect(h.plans.view(nextPhase.id)).toBeNull();
      await h.cleanup();

      // Reload after restart: History's Start again starts outside the plan run, and readHandoff still allows saved handoffs.
      const reloaded = h.makePlans();
      await reloaded.load();
      expect((await reloaded.past())[0]?.ran.map((r) => [r.number, r.session])).toEqual([[2, CLAUDE]]);
      expect(await reloaded.readHandoff(endHandoff.file)).toMatchObject({ file: endHandoff.file });
      const again = await reloaded.startHandoff(endHandoff.file, null, null);
      expect(reloaded.view(again.id)).toBeNull();
      expect(again.message).not.toContain("Do phase 3");
      await reloaded.sync([]);
    });

    it("tells the restarted session what the user added after Edit on an auto-started phase, and clears the notice if reverted", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      // Auto-advance writes the handoff and starts phase 3 without any user edits.
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.untilPhaseNexts(1);
      const auto = h.phaseNexts[0];
      expect(auto).toMatchObject({ from: "1", step: "started" });
      if (auto?.step !== "started") return;
      expect(auto.message).not.toContain("user edited");
      const file = h.plans.view("1")?.handoffs[0]?.file ?? "";
      const original = (await h.plans.readHandoff(file)).outline;

      // Press Edit on the strip: stop the auto-started session, save a note in Next steps, and Start again.
      await h.plans.stop(auto.id);
      const note = "Name the new function `lowerCase`, not `lower`: I changed my mind";
      await h.plans.saveHandoff(file, { ...original, next: [...original.next, note] });
      const restarted = await h.plans.startHandoff(file, null, null);
      expect(restarted.message).toContain("user edited");
      expect(restarted.message).toContain(`- Next steps: ${note}`);
      expect(restarted.message).toContain("override both");
      expect(restarted.message).toContain("Do phase 3 of docs/plan.md: Ship it.");

      // Stopping and reverting the handoff back to Claude's original outline stops claiming user edits.
      await h.plans.stop(restarted.id);
      await h.plans.saveHandoff(file, original);
      const reverted = await h.plans.startHandoff(file, null, null);
      expect(reverted.message).not.toContain("user edited");
      await h.cleanup();
    });

    it("still starts from a handoff, outside the run, when the plan file can't be read any more", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const { file } = await h.plans.writeHandoff("1");
      await h.cleanup();
      writeFileSync(h.plan, "# Just notes\n");
      const started = await h.plans.startHandoff(file, null, null);
      expect(started.message).not.toContain("Do phase");
      expect(h.plans.view(started.id)).toBeNull();
      expect(h.live.has(started.id)).toBe(true);
    });

    it("keeps the open checkboxes it last read when the plan file is gone as a handoff is written", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      rmSync(h.plan);
      // Before the watcher's turn comes, so what was last read is the plan as it was.
      expect((await h.plans.writeHandoff("1")).outline.next.slice(0, 2)).toEqual(["Cart", "Pay"]);
      await h.cleanup();
    });

    it("says why History can't show a handoff whose file is gone, beside the phase that wrote it", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const { file } = await h.plans.writeHandoff("1");
      rmSync(file);
      expect((await h.plans.past())[0]?.ran[0]).toMatchObject({
        number: 2,
        handoff: { file, error: expect.stringContaining("ENOENT") },
      });
      await h.cleanup();
    });

    it("refuses a handoff file, and a question, that aren't text", async () => {
      const h = makeHarness();
      await expect(h.plans.startHandoff(42, null, null)).rejects.toThrow(
        "MoonVane starts only from handoffs it wrote.",
      );
      await expect(h.plans.askPhase(CLAUDE, 42)).rejects.toThrow("Ask phase N needs a question.");
    });

    it("passes on why a session couldn't be asked", async () => {
      const h = makeHarness({ ask: () => Promise.reject(new Error("Claude Code closed")) });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      await expect(h.plans.askPhase(CLAUDE, "Why?")).rejects.toThrow("Claude Code closed");
      await expect(h.plans.writeHandoff("1")).rejects.toThrow("Claude Code closed");
      await h.cleanup();
    });

    it("says it isn't ready before the sessions are, and asks none it doesn't know", async () => {
      const h = makeHarness();
      const early = h.makePlans({ sessions: () => null });
      await expect(early.writeHandoff("1")).rejects.toThrow("Sessions are not ready yet");
      await expect(early.askPhase(CLAUDE, "Why?")).rejects.toThrow("asks only sessions from a plan run or handoff");
    });

    it("won't hand off a read-only session, whose next session could write", async () => {
      const h = makeHarness();
      await h.sessions.start(h.cwd, null, null);
      await h.learn("1", CLAUDE, 300_000);
      const home = mkdtempSync(join(tmpdir(), "moonvane-marks-"));
      mkdirSync(join(home, ".moonvane", "read-only"), { recursive: true });
      writeFileSync(join(home, ".moonvane", "read-only", CLAUDE), "");
      vi.stubEnv("HOME", home);
      try {
        await expect(h.plans.writeHandoff("1")).rejects.toThrow("A read-only session can't hand off");
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("keeps the work item a phase was started from in the session its handoff starts, and names the handoff by it", async () => {
      const h = makeHarness();
      const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
      await h.plans.run({ cwd: h.cwd }, item);
      await h.learn("1", CLAUDE, 400_000);
      const written = await h.plans.writeHandoff("1");
      expect(written.title).toBe("Email the customer");
      const { id } = await h.plans.startHandoff(written.file, null, null);
      expect(h.sessions.list().find((s) => s.id === id)?.item).toEqual(item);
    });

    it("uses the plan's phase numbers and plan folder even when sessions are renamed or earlier phases wrote no handoff", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE, 400_000);
      // Claude renames the phase 2 session to something different from the plan and from phase 1.
      const s1 = h.live.get("1");
      if (s1) s1.info.title = "Custom phase two title";
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.plans.calledDone("1");

      const written = await h.plans.writeHandoff("1");
      expect(written).toMatchObject({
        title: "Checkout rewrite",
        from: 2,
        to: 3,
        file: join(h.cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3.md"),
      });

      const started = await h.plans.startHandoff(written.file, null, null);
      expect(h.started.at(-1)?.handoff).toMatchObject({ file: written.file, phase: 2 });
      expect(started.message).toContain("Do phase 3 of docs/plan.md: Ship it.");
      const past = await h.plans.past();
      expect(past[0]?.ran[0]).toMatchObject({ number: 2, handoff: { to: 3 } });
      await h.cleanup();
    });

    it("keeps handoffs of two plans in the same folder in separate plan folders even with the same session title", async () => {
      const h = makeHarness();
      mkdirSync(join(h.cwd, "docs", "plans"), { recursive: true });
      const secondPlan = join(h.cwd, "docs", "plans", "billing.md");
      writeFileSync(secondPlan, "# Billing fix\n\n## 1. Invoices\n- [ ] Generate PDF\n\n## 2. Taxes\n- [ ] VAT\n");

      await h.plans.run({ cwd: h.cwd, file: h.plan });
      await h.learn("1", CLAUDE, 300_000);
      await h.plans.run({ cwd: h.cwd, file: secondPlan });
      await h.learn("2", OTHER, 200_000);
      for (const id of ["1", "2"]) {
        const entry = h.live.get(id);
        if (entry) entry.info.title = "Same session name";
      }

      const first = await h.plans.writeHandoff("1");
      const second = await h.plans.writeHandoff("2");
      expect(first.file).toBe(join(h.cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3.md"));
      expect(second.file).toBe(join(h.cwd, "docs", "handoffs", "billing-fix", "1-to-2.md"));
      await h.cleanup();
    });

    it("separates titleless plans by path, handles renamed/shifted phases before the watcher fires, skips done phases, and falls back on corrupt markdown", async () => {
      const h = makeHarness();
      mkdirSync(join(h.cwd, "docs", "plans"), { recursive: true });
      const alpha = join(h.cwd, "docs", "plans", "alpha.md");
      const beta = join(h.cwd, "docs", "plans", "beta.md");
      writeFileSync(
        alpha,
        "## 1. Setup\n- [x] Done\n\n## 2. Core\n- [ ] Build core\n\n## 3. Skip\n- [x] Already done\n\n## 4. Ship\n- [ ] Release\n",
      );
      writeFileSync(beta, "## 1. Only\n- [ ] Work\n");

      await h.plans.run({ cwd: h.cwd, file: alpha });
      await h.learn("1", CLAUDE, 200_000);
      await h.plans.run({ cwd: h.cwd, file: beta });
      await h.learn("2", OTHER, 100_000);

      // Phase 3 is already done, so phase 2 hands off to phase 4 in docs-plans-alpha; beta uses docs-plans-beta.
      const a1 = await h.plans.writeHandoff("1");
      const b1 = await h.plans.writeHandoff("2");
      expect(a1.file).toBe(join(h.cwd, "docs", "handoffs", "docs-plans-alpha", "2-to-4.md"));
      expect(a1).toMatchObject({ from: 2, to: 4 });
      expect(b1.file).toBe(join(h.cwd, "docs", "handoffs", "docs-plans-beta", "1-to-2.md"));

      // Rename phase 2 in place immediately before writeHandoff (before watcher fires): prev phases still locate it and keep open steps.
      writeFileSync(
        alpha,
        "## 1. Setup\n- [x] Done\n\n## 2. Core renamed\n- [ ] Build core\n\n## 3. Skip\n- [x] Already done\n\n## 4. Ship\n- [ ] Release\n",
      );
      const a2 = await h.plans.writeHandoff("1");
      expect(a2.outline.next[0]).toBe("Build core");
      expect(a2).toMatchObject({ from: 2, to: 4 });

      // Corrupt/unparseable plan markdown falls back to the last parsed plan.
      await h.cleanup();
      const h2 = makeHarness();
      await h2.plans.run({ cwd: h2.cwd });
      await h2.learn("1", CLAUDE, 300_000);
      writeFileSync(h2.plan, "# No phases here\n");
      const fallback = await h2.plans.writeHandoff("1");
      expect(fallback).toMatchObject({
        title: "Checkout rewrite",
        from: 2,
        to: 3,
        file: join(h2.cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3.md"),
      });
      expect(fallback.outline.next.slice(0, 2)).toEqual(["Cart", "Pay"]);
      await h2.cleanup();
    });

    it("reads back a handoff a session started from, validates writeHandoff and answers askPhase from the transcript's cwd", async () => {
      const h = makeHarness();
      await expect(h.plans.writeHandoff(9)).rejects.toThrow("MoonVane got a handoff request it can't read.");
      await expect(h.plans.writeHandoff("9")).rejects.toThrow("No session 9");
      await h.sessions.start(h.cwd, null, null);
      await expect(h.plans.writeHandoff("1")).rejects.toThrow("This session has no conversation to hand off yet");

      // A session started from a handoff file may read it back even if Plans didn't write it in this launch.
      await h.learn("1", CLAUDE, 300_000);
      const written = await h.plans.writeHandoff("1");
      const fresh = h.makePlans();
      await h.sessions.start(h.cwd, null, null, null, null, {
        file: written.file,
        phase: 1,
        tokens: 10,
        from: CLAUDE,
        at: 0,
      });
      expect(await fresh.readHandoff(written.file)).toMatchObject({ file: written.file });

      // Ask phase N validates inputs and resolves cwd from the real transcript.
      await expect(fresh.askPhase("../etc", "Why?")).rejects.toThrow("Ask phase N needs a Claude Code session id.");
      await expect(fresh.askPhase(CLAUDE, "  ")).rejects.toThrow("Ask phase N needs a question.");
      await expect(fresh.askPhase(CLAUDE, "a".repeat(MAX_ASK_QUESTION + 1))).rejects.toThrow(
        `Ask phase N's question is longer than ${MAX_ASK_QUESTION} characters.`,
      );
      // Arbitrary UUIDs from ~/.claude/projects that belong to no plan run, handoff or live session are refused.
      writeTranscript(h.projects, THIRD, h.cwd, 50_000);
      const asksBefore = h.asked.length;
      await expect(fresh.askPhase(THIRD, "Read secrets?")).rejects.toThrow(
        "MoonVane asks only sessions from a plan run or handoff.",
      );
      expect(h.asked).toHaveLength(asksBefore);
      expect(await fresh.askPhase(CLAUDE, "  Which errors retry?  ")).toBe("Only network errors are retried.");
      expect(h.asked.at(-1)).toMatchObject({ cwd: h.cwd, resume: CLAUDE, forkSession: true });
      // Exact cap length succeeds.
      expect(await fresh.askPhase(CLAUDE, "q".repeat(MAX_ASK_QUESTION))).toBe("Only network errors are retried.");
      await h.cleanup();
    });

    it("allows askPhase for a past plan run session reloaded from plans.json even with no live sessions", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE, 200_000);
      await h.cleanup();
      h.live.clear();

      const reloaded = h.makePlans();
      await reloaded.load();
      expect(await reloaded.askPhase(CLAUDE, "Why did phase 2 choose this?")).toBe("Only network errors are retried.");
      await expect(reloaded.askPhase(OTHER, "Foreign session?")).rejects.toThrow(
        "MoonVane asks only sessions from a plan run or handoff.",
      );
    });
  });

  describe("past and cached transcript tokens", () => {
    it("lists past runs newest first with handoffs, errors, and mtime-cached transcript tokens", async () => {
      const h = makeHarness();
      const secondPlan = join(h.cwd, "plan.md");
      writeFileSync(secondPlan, PLAN);

      // Run 1: docs/plan.md with phase 2 and a handoff.
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE, 612_000);
      const handoff = await h.plans.writeHandoff("1");

      // Run 2: plan.md (picked via dialog on a second folder without docs/plan.md).
      const otherFolder = join(h.root, "other");
      mkdirSync(otherFolder, { recursive: true });
      const otherPlan = join(otherFolder, "plan.md");
      writeFileSync(otherPlan, PLAN);
      await h.plans.run({ cwd: otherFolder });
      // Associate OTHER with NO transcript file to verify per-session `tokensError`.
      const session2 = h.live.get("2");
      if (session2) session2.claude = OTHER;
      await h.plans.sync([
        { id: "1", claude: CLAUDE },
        { id: "2", claude: OTHER },
      ]);
      // Corrupt second plan file to verify per-plan error reporting.
      writeFileSync(otherPlan, "# Just notes\n");

      const firstPast = await h.plans.past();
      expect(firstPast.map((p) => [p.file, p.title, p.phases, p.error !== null])).toEqual([
        ["plan.md", null, 2, true],
        [join("docs", "plan.md"), "Checkout rewrite", 3, false],
      ]);
      expect(firstPast[0]?.ran).toEqual([
        {
          number: 2,
          name: null,
          session: OTHER,
          tokens: null,
          tokensError: expect.stringMatching(/No transcript/),
          handoff: null,
        },
      ]);
      expect(firstPast[1]?.ran[0]).toMatchObject({
        number: 2,
        name: "Checkout screens",
        session: CLAUDE,
        tokens: 612_000,
        tokensError: null,
        handoff: expect.objectContaining({ file: handoff.file, to: 3 }),
      });

      // Updating the transcript with a newer mtime invalidates the cache and reads the new token count.
      const transcriptFile = writeTranscript(h.projects, CLAUDE, h.cwd, 750_000);
      const future = new Date(Date.now() + 5_000);
      utimesSync(transcriptFile, future, future);
      const secondPast = await h.plans.past();
      expect(secondPast[1]?.ran[0]?.tokens).toBe(750_000);
      await h.cleanup();
    });
  });

  describe("queued messages when a phase ends (PL2)", () => {
    it("holds the handoff until queued user messages are answered, tells Claude not to start the next phase, then advances", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      h.plans.turnStarted("1");
      h.plans.queued("1", 1);

      // Phase 2 finishes its boxes during the turn while a user message waits in the queue.
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      expect(await h.plans.calledDone("1")).toEqual({ ok: true, ended: true });

      // Turn 1 ends, but queued count is still 1: handoff MUST hold and tell Claude not to start phase 3.
      h.plans.turnEnded("1");
      await new Promise((r) => setTimeout(r, 30));
      expect(h.phaseNexts).toEqual([]);
      expect(h.plans.view("1")?.holdingHandoff).toBe("queued");
      const holdNotes = h.hostMessages.filter(
        ([id, msg]) => id === "1" && msg.type === "context" && /do not start the next phase/i.test(msg.text),
      );
      expect(holdNotes).toHaveLength(1);

      // The queued message starts a new turn BEFORE the queue count drops to 0.
      h.plans.turnStarted("1");
      h.plans.queued("1", 0);
      await new Promise((r) => setTimeout(r, 30));
      expect(h.phaseNexts).toEqual([]);

      // When Claude finishes answering the queued message, the handoff is written and phase 3 starts.
      h.plans.turnEnded("1");
      await vi.waitFor(() => expect(h.phaseNexts).toHaveLength(1));
      expect(h.phaseNexts[0]).toMatchObject({ from: "1", step: "started" });
      expect(h.plans.view("1")?.holdingHandoff).toBeUndefined();
      await h.cleanup();
    });

    it("finishes a held phase immediately if the user deletes their queued message while idle", async () => {
      const h = makeHarness({ phaseEnd: "ask" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      h.plans.turnStarted("1");
      h.plans.queued("1", 1);
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.plans.calledDone("1");
      h.plans.turnEnded("1");
      expect(h.phaseNexts).toEqual([]);
      expect(h.plans.view("1")?.holdingHandoff).toBe("queued");

      h.plans.queued("1", 0);
      await h.untilPhaseDones(1);
      expect(h.phaseNexts).toEqual([{ from: "1", step: "ask" }]);
      expect(h.plans.view("1")?.holdingHandoff).toBeUndefined();
      await h.cleanup();
    });

    it("does not show holding state or send a handoff note when phaseEnd is off, and clears holdingHandoff on host restart", async () => {
      const off = makeHarness({ phaseEnd: "off" });
      await off.plans.run({ cwd: off.cwd });
      await off.learn("1", CLAUDE);
      off.plans.turnStarted("1");
      off.plans.queued("1", 1);
      writeFileSync(off.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await off.plans.calledDone("1");
      off.plans.turnEnded("1");
      expect(off.plans.view("1")?.holdingHandoff).toBeUndefined();
      expect(off.hostMessages.filter(([, m]) => m.type === "context")).toEqual([]);
      await off.cleanup();

      const restart = makeHarness({ phaseEnd: "auto" });
      await restart.plans.run({ cwd: restart.cwd });
      await restart.learn("1", CLAUDE);
      restart.plans.turnStarted("1");
      restart.plans.queued("1", 1);
      writeFileSync(restart.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await restart.plans.calledDone("1");
      restart.plans.turnEnded("1");
      expect(restart.plans.view("1")?.holdingHandoff).toBe("queued");
      const beforeCount = restart.planChanges.length;
      restart.plans.onHostReady("1");
      expect(restart.plans.view("1")?.holdingHandoff).toBeUndefined();
      expect(restart.planChanges.length).toBeGreaterThan(beforeCount);
      expect(restart.planChanges.at(-1)?.[1]?.holdingHandoff).toBeUndefined();
      await restart.cleanup();
    });
  });

  describe("handing off during a running turn (PL1)", () => {
    it("refuses startHandoff while the source session is mid-turn, and allows it once the turn ends", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      h.plans.turnStarted("1");

      const written = await h.plans.writeHandoff("1");
      await expect(h.plans.startHandoff(written.file, null, null)).rejects.toThrow(
        /wait for the previous session's turn to finish, or stop it/i,
      );
      expect(h.sessions.list()).toHaveLength(1);

      h.plans.turnEnded("1");
      const started = await h.plans.startHandoff(written.file, null, null);
      expect(started.id).toBe("2");
      expect(h.sessions.list()).toHaveLength(2);
      await h.cleanup();
    });

    it("refuses startHandoff from a historical plan handoff if its source session is currently busy", async () => {
      const h = makeHarness();
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      const written = await h.plans.writeHandoff("1");
      // Simulate relaunch where #files is empty but #runs holds the recorded handoff.
      const reloaded = h.makePlans();
      await reloaded.load();
      await reloaded.sync([{ id: "1", claude: CLAUDE }]);
      reloaded.turnStarted("1");

      await expect(reloaded.startHandoff(written.file, null, null)).rejects.toThrow(
        /wait for the previous session's turn to finish, or stop it/i,
      );

      reloaded.turnEnded("1");
      const started = await reloaded.startHandoff(written.file, null, null);
      expect(started.id).toBe("2");
      await reloaded.sync([]);
      await h.cleanup();
    });

    it("refuses startHandoff for a non-plan session while busy, and clears #busy on sessionExited and sync close", async () => {
      const h = makeHarness();
      const id = await h.sessions.start(h.cwd, null);
      await h.learn(id, CLAUDE);
      h.plans.turnStarted(id);

      const written = await h.plans.writeHandoff(id);
      await expect(h.plans.startHandoff(written.file, null, null)).rejects.toThrow(
        /wait for the previous session's turn to finish, or stop it/i,
      );

      // Closing the non-plan session via sync prunes #busy so starting from its handoff succeeds.
      await h.plans.sync([]);
      const started = await h.plans.startHandoff(written.file, null, null);
      expect(started.id).toBe("2");

      // sessionExited also clears #busy for a running session.
      await h.learn("2", OTHER);
      h.plans.turnStarted("2");
      const second = await h.plans.writeHandoff("2");
      await expect(h.plans.startHandoff(second.file, null, null)).rejects.toThrow(
        /wait for the previous session's turn to finish, or stop it/i,
      );
      h.plans.sessionExited("2");
      expect((await h.plans.startHandoff(second.file, null, null)).id).toBe("3");
      await h.cleanup();
    });
  });

  describe("relaunching a plan paused before handoff (PL4)", () => {
    it("marks a phase finished while closed as paused, warns in open(), and continues in one press", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      // Simulate quit/crash right as phase 2 finishes in docs/plan.md without writing its handoff.
      await h.plans.sync([]);
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));

      const reloaded = h.makePlans();
      await reloaded.load();
      await reloaded.sync([{ id: "1", claude: CLAUDE }]);

      expect(reloaded.view("1")?.paused).toEqual({
        phase: 2,
        name: "Checkout screens",
        nextPhase: 3,
        nextName: "Ship it",
      });
      // Run as phases warns that phase 2 has no handoff saved yet.
      expect(await reloaded.open(h.cwd)).toEqual([
        {
          file: h.plan,
          name: "Checkout rewrite",
          phases: 3,
          next: { number: 3, name: "Ship it" },
          missingHandoff: { phase: 2, name: "Checkout screens" },
        },
      ]);

      // Refuses continuePaused while the recovered session is mid-turn.
      reloaded.turnStarted("1");
      await expect(reloaded.continuePaused("1")).rejects.toThrow(/turn to finish, or stop it/i);
      reloaded.turnEnded("1");

      // One press writes the handoff and starts phase 3.
      const next = await reloaded.continuePaused("1");
      expect(next.id).toBe("2");
      expect(next.message).toContain("Do phase 3 of docs/plan.md");
      expect(reloaded.view("1")?.paused).toBeUndefined();
      expect(reloaded.view("2")?.current).toBe(3);
      expect((await reloaded.open(h.cwd))[0]?.missingHandoff).toBeUndefined();

      await reloaded.sync([]);
      await h.cleanup();
    });

    it("supports leavePaused, and does not mark paused when a handoff exists, a later phase ran, or the plan is done", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      await h.plans.sync([]);
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));

      const reloaded = h.makePlans();
      await reloaded.load();
      await reloaded.sync([{ id: "1", claude: CLAUDE }]);
      expect(reloaded.view("1")?.paused?.phase).toBe(2);

      reloaded.leavePaused("1");
      expect(reloaded.view("1")?.paused).toBeUndefined();
      await expect(reloaded.continuePaused("1")).rejects.toThrow(/isn't paused/i);

      // Once a handoff is written, a later relaunch does not mark it paused.
      await reloaded.writeHandoff("1");
      await reloaded.sync([]);
      const withHandoff = h.makePlans();
      await withHandoff.load();
      await withHandoff.sync([{ id: "1", claude: CLAUDE }]);
      expect(withHandoff.view("1")?.paused).toBeUndefined();
      await withHandoff.sync([]);

      // When all phases are ticked, relaunching the final phase does not mark it paused.
      const h2 = makeHarness({ phaseEnd: "auto" });
      writeFileSync(h2.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h2.plans.run({ cwd: h2.cwd });
      await h2.learn("1", CLAUDE);
      await h2.plans.sync([]);
      writeFileSync(
        h2.plan,
        PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay").replace("[ ] Delete", "[x] Delete"),
      );
      const doneReload = h2.makePlans();
      await doneReload.load();
      await doneReload.sync([{ id: "1", claude: CLAUDE }]);
      expect(doneReload.view("1")?.paused).toBeUndefined();
      await doneReload.sync([]);
      await h2.cleanup();
      await h.cleanup();
    });

    it("surfaces startHandoff failure after writeHandoff, clears paused on settle, and avoids stale missingHandoff after later phases", async () => {
      const h = makeHarness({ phaseEnd: "auto" });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      await h.plans.sync([]);
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));

      const reloaded = h.makePlans();
      await reloaded.load();
      await reloaded.sync([{ id: "1", claude: CLAUDE }]);
      expect(reloaded.view("1")?.paused?.phase).toBe(2);

      // Fail sessions.start after writeHandoff succeeds: error surfaces, handoff is kept, and paused clears on settle.
      h.setFailStart(new Error("spawn failed"));
      await expect(reloaded.continuePaused("1")).rejects.toThrow("spawn failed");
      expect(reloaded.view("1")?.paused).toBeUndefined();
      expect((await reloaded.open(h.cwd))[0]?.missingHandoff).toBeUndefined();
      h.setFailStart(null);

      // Unticking a paused phase (even when ran.ended was persisted before quit) clears paused and resets phase state so re-ticking fires #edited again.
      const h2 = makeHarness({ phaseEnd: "ask" });
      await h2.plans.run({ cwd: h2.cwd });
      await h2.learn("1", CLAUDE);
      h2.plans.turnStarted("1");
      writeFileSync(h2.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h2.plans.calledDone("1");
      // Quit while turn is still busy so ran.ended = true was persisted before any handoff was written.
      await h2.plans.sync([]);
      const r2 = h2.makePlans();
      await r2.load();
      await r2.sync([{ id: "1", claude: CLAUDE }]);
      expect(r2.view("1")?.paused?.phase).toBe(2);

      writeFileSync(h2.plan, PLAN.replace("[ ] Cart", "[x] Cart"));
      await vi.waitFor(() => expect(r2.view("1")?.paused).toBeUndefined());

      // Re-ticking phase 2 now fires phase checks/progression normally.
      writeFileSync(h2.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await vi.waitFor(() => expect(h2.phaseNexts).toEqual([{ from: "1", step: "ask" }]));
      await r2.sync([]);

      // When phase 1 had no handoff and phase 2 already started (even before finishing), open() must NOT warn about phase 1.
      const h3 = makeHarness();
      const threePhases = `# Checkout rewrite\n\n## 1. Setup\n- [ ] Init\n\n## 2. Build\n- [ ] Code\n\n## 3. Ship\n- [ ] Release\n`;
      writeFileSync(h3.plan, threePhases);
      await h3.plans.run({ cwd: h3.cwd });
      await h3.learn("1", CLAUDE);
      // Finish phase 1 without handoff, then start phase 2 in a new session.
      writeFileSync(h3.plan, threePhases.replace("[ ] Init", "[x] Init"));
      const p2 = await h3.plans.run({ cwd: h3.cwd });
      expect(p2).not.toBeNull();
      await h3.learn(p2?.id ?? "2", OTHER);
      expect((await h3.plans.open(h3.cwd))[0]?.missingHandoff).toBeUndefined();

      await reloaded.sync([]);
      await h3.cleanup();
      await h2.cleanup();
      await h.cleanup();
    });
  });

  describe("plan-scoped folder trust (PL7)", () => {
    it("carries folder trust across all phases of a plan, passes it at spawn, and cleans up once all sessions close", async () => {
      const notified: string[] = [];
      const h = makeHarness({ onPlanTrusted: (id) => notified.push(id) });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);

      // Trust phase 1's folder without ticking Remember.
      const affected = h.plans.trustFolder("1", h.cwd, "fp-v1");
      expect(affected).toContain("1");
      expect(h.plans.trustedFoldersFor("1")).toEqual({ [h.cwd]: "fp-v1" });

      // Hand off to phase 2: spawn lookup sees plan trust by handoff file before linking, and linking notifies onPlanTrusted.
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      const written = await h.plans.writeHandoff("1");
      expect(h.plans.trustedFoldersForSpawn("pending", written.file)).toEqual({ [h.cwd]: "fp-v1" });
      const next = await h.plans.startHandoff(written.file, null, null);
      expect(next.id).toBe("2");
      expect(h.plans.trustedFoldersFor("2")).toEqual({ [h.cwd]: "fp-v1" });
      expect(notified).toEqual(["2"]);

      // An unrelated non-plan session in the same folder does NOT inherit or record plan trust.
      const standalone = await h.sessions.start(h.cwd, null);
      expect(h.plans.trustedFoldersFor(standalone)).toEqual({});
      expect(h.plans.trustedFoldersForSpawn(standalone)).toEqual({});
      expect(h.plans.trustFolder(standalone, h.cwd, "fp-other")).toEqual([]);

      // Closing all sessions of the plan clears in-memory plan trust so a later run starts fresh.
      await h.plans.sync([{ id: standalone, claude: null }]);
      expect(h.plans.trustedFoldersForSpawn("fresh", written.file)).toEqual({});
      const rerun = await h.plans.run({ cwd: h.cwd });
      expect(rerun).not.toBeNull();
      expect(h.plans.trustedFoldersFor(rerun?.id ?? "")).toEqual({});

      // Stopping the only session of a plan also clears its plan trust.
      const rerunId = rerun?.id ?? "";
      h.plans.trustFolder(rerunId, h.cwd, "fp-v2");
      expect(h.plans.trustedFoldersFor(rerunId)).toEqual({ [h.cwd]: "fp-v2" });
      await h.plans.stop(rerunId);
      expect(h.plans.trustedFoldersFor(rerunId)).toEqual({});
      await h.cleanup();
    });
  });

  describe("plan items in Needs you (PL8)", () => {
    it("surfaces Ask handoffs, turn failures, unexpected exits, relaunch pauses, and failed final tests in Needs you and names sessions after their plan", async () => {
      const updates: { needs: readonly import("../../../src/shared/cards.js").PlanNeed[]; quiet: boolean }[] = [];
      const h = makeHarness({
        phaseEnd: "ask",
        onNeedsChanged: (needs, quiet = false) => updates.push({ needs, quiet }),
      });
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      expect(h.plans.planTitleFor("1")).toBe("Checkout rewrite");

      // Unrelated session has no plan title.
      const other = await h.sessions.start(h.cwd, null);
      expect(h.plans.planTitleFor(other)).toBeNull();

      // 1. Mid-phase turn failure puts the plan in Needs you as stopped, and clears when a new turn starts.
      h.plans.turnStarted("1");
      h.plans.turnFailed("1", "context limit reached");
      expect(h.plans.needs()).toMatchObject([
        {
          sessionId: "1",
          plan: "Checkout rewrite",
          state: "stopped",
          phase: 2,
          phases: 3,
          message: expect.stringContaining("context limit reached"),
        },
      ]);
      h.plans.turnStarted("1");
      expect(h.plans.needs()).toEqual([]);

      // 2. Unexpected exit puts the plan in Needs you as stopped, and clears when the host restarts ready.
      h.plans.sessionExited("1", true);
      expect(h.plans.needs()).toMatchObject([{ sessionId: "1", state: "stopped" }]);
      h.plans.onHostReady("1");
      expect(h.plans.needs()).toEqual([]);

      // 3. Ending a phase on Ask puts the waiting handoff in Needs you, and writing the handoff clears it.
      writeFileSync(h.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await h.plans.calledDone("1");
      await h.untilPhaseNexts(1);
      expect(h.plans.needs()).toMatchObject([
        {
          sessionId: "1",
          plan: "Checkout rewrite",
          state: "handoff",
          phase: 2,
          phases: 3,
          nextPhase: 3,
          message: "Phase 2 (Checkout screens) is done on Ask. Review the handoff to start Phase 3.",
        },
      ]);
      const written = await h.plans.writeHandoff("1");
      expect(h.plans.needs()).toEqual([]);

      // 4. Relaunching a paused phase puts it in Needs you quietly, and leavePaused clears it.
      await h.plans.sync([]);
      const hPaused = makeHarness({ phaseEnd: "auto" });
      await hPaused.plans.run({ cwd: hPaused.cwd });
      await hPaused.learn("1", CLAUDE);
      await hPaused.plans.sync([]);
      writeFileSync(hPaused.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      const quietEvents: boolean[] = [];
      const reloaded = hPaused.makePlans({
        onNeedsChanged: (_needs, quiet = false) => quietEvents.push(quiet),
      });
      await reloaded.load();
      await reloaded.sync([{ id: "1", claude: CLAUDE }]);
      expect(reloaded.needs()).toMatchObject([{ sessionId: "1", plan: "Checkout rewrite", state: "stopped" }]);
      expect(quietEvents).toEqual([true]);
      reloaded.leavePaused("1");
      expect(reloaded.needs()).toEqual([]);
      await reloaded.sync([]);
      await hPaused.cleanup();

      // 5. Finishing the last phase with failed final tests puts the plan in Needs you, and acknowledge clears it.
      const hFail = makeHarness({
        phaseEnd: "auto",
        check: async () => ({
          branch: "checkout/payments",
          commit: "abc1234",
          uncommitted: 0,
          tests: { command: "npm test", result: "failed", count: 2, at: Date.now() },
          pull: null,
          tokens: 100_000,
        }),
      });
      writeFileSync(hFail.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await hFail.plans.run({ cwd: hFail.cwd });
      await hFail.learn("1", CLAUDE);
      writeFileSync(
        hFail.plan,
        PLAN.replace("[ ] Cart", "[x] Cart")
          .replace("[ ] Pay", "[x] Pay")
          .replace("[ ] Release notes", "[x] Release notes"),
      );
      await hFail.plans.calledDone("1");
      await hFail.untilPhaseDones(1);
      expect(hFail.plans.needs()).toMatchObject([
        {
          sessionId: "1",
          plan: "Checkout rewrite",
          state: "tests-failed",
          message: "All 3 phases finished, but the final test run failed (2 failures).",
        },
      ]);
      hFail.plans.lookingAt("1");
      expect(hFail.plans.needs()).toEqual([]);

      // Unticking a finished plan whose tests failed clears the tests-failed entry via #replan.
      writeFileSync(hFail.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await hFail.plans.calledDone("1");
      writeFileSync(
        hFail.plan,
        PLAN.replace("[ ] Cart", "[x] Cart")
          .replace("[ ] Pay", "[x] Pay")
          .replace("[ ] Release notes", "[x] Release notes"),
      );
      await hFail.untilPhaseDones(2);
      hFail.plans.lookingAt(null);
      // Force another failed final check so tests-failed is present, then untick Phase 3.
      hFail.plans.turnFailed("1", "boom.");
      expect(hFail.plans.needs()).toEqual([]); // already-ended final phase must not raise stopped!
      hFail.plans.sessionExited("1", true);
      expect(hFail.plans.needs()).toEqual([]); // already-ended final phase must not raise stopped on exit!
      await hFail.cleanup();
      expect(written.file).toBeTruthy();
      expect(updates.length).toBeGreaterThan(0);
      await h.cleanup();
    });

    it("ignores late errors on superseded phases, clears needs on join/replan/untick, and surfaces auto-advance failures", async () => {
      const threeOpen = `# Checkout rewrite\n\n## 1. Setup\n- [ ] Init\n\n## 2. Checkout screens\n- [ ] Cart\n\n## 3. Ship it\n- [ ] Release notes\n`;
      // 1. Ask while viewing is quiet, #join clears the old handoff need, and unticking clears handoff.
      const quietFlags: boolean[] = [];
      const h = makeHarness({
        phaseEnd: "ask",
        onNeedsChanged: (_needs, quiet = false) => quietFlags.push(quiet),
      });
      writeFileSync(h.plan, threeOpen);
      await h.plans.run({ cwd: h.cwd });
      await h.learn("1", CLAUDE);
      h.plans.lookingAt("1");
      writeFileSync(h.plan, threeOpen.replace("[ ] Init", "[x] Init"));
      await h.plans.calledDone("1");
      await h.untilPhaseNexts(1);
      expect(h.plans.needs()).toMatchObject([{ sessionId: "1", state: "handoff" }]);
      expect(quietFlags.at(-1)).toBe(true);

      // Joining phase 2 in the same session clears phase 1's Ask handoff need.
      const joined = await h.plans.run({ cwd: h.cwd, session: "1" });
      expect(h.plans.needs()).toEqual([]);
      if (joined) h.plans.messageSent("1", joined.message);

      // Finishing phase 2 on Ask puts handoff in Needs you; unticking phase 2 clears it.
      const phase2Done = threeOpen.replace("[ ] Init", "[x] Init").replace("[ ] Cart", "[x] Cart");
      writeFileSync(h.plan, phase2Done);
      await h.plans.calledDone("1");
      await h.untilPhaseNexts(2);
      expect(h.plans.needs()).toMatchObject([{ sessionId: "1", state: "handoff" }]);
      writeFileSync(h.plan, threeOpen.replace("[ ] Init", "[x] Init"));
      await vi.waitFor(() => expect(h.plans.needs()).toEqual([]));

      // Late turnFailed / sessionExited on an ended earlier session does not raise stopped.
      writeFileSync(h.plan, phase2Done);
      const written = await h.plans.writeHandoff("1");
      await h.plans.startHandoff(written.file, null, null);
      h.plans.turnFailed("1", "follow-up error.");
      h.plans.sessionExited("1", true);
      expect(h.plans.needs()).toEqual([]);
      await h.cleanup();

      // 2. #replan clears tests-failed when a new phase is added to a finished plan.
      const hReplan = makeHarness({
        phaseEnd: "auto",
        check: async () => ({
          branch: "checkout/payments",
          commit: "abc1234",
          uncommitted: 0,
          tests: { command: "npm test", result: "failed", count: 1, at: Date.now() },
          pull: null,
          tokens: 50_000,
        }),
      });
      writeFileSync(hReplan.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await hReplan.plans.run({ cwd: hReplan.cwd });
      await hReplan.learn("1", CLAUDE);
      writeFileSync(
        hReplan.plan,
        PLAN.replace("[ ] Cart", "[x] Cart")
          .replace("[ ] Pay", "[x] Pay")
          .replace("[ ] Release notes", "[x] Release notes"),
      );
      await hReplan.plans.calledDone("1");
      await hReplan.untilPhaseDones(1);
      expect(hReplan.plans.needs()).toMatchObject([{ sessionId: "1", state: "tests-failed" }]);
      writeFileSync(
        hReplan.plan,
        `${PLAN.replace("[ ] Cart", "[x] Cart")
          .replace("[ ] Pay", "[x] Pay")
          .replace("[ ] Release notes", "[x] Release notes")}\n## 4. Follow-up\n- [ ] Check logs\n`,
      );
      await vi.waitFor(() => expect(hReplan.plans.needs()).toEqual([]));
      await hReplan.cleanup();

      // 3. Auto-advance failure (writeHandoff rejects) surfaces a stopped entry without double periods.
      const hAutoFail = makeHarness({
        phaseEnd: "auto",
        ask: async () => {
          throw new Error("Claude stopped.");
        },
      });
      writeFileSync(hAutoFail.plan, threeOpen);
      await hAutoFail.plans.run({ cwd: hAutoFail.cwd });
      await hAutoFail.learn("1", CLAUDE);
      writeFileSync(hAutoFail.plan, threeOpen.replace("[ ] Init", "[x] Init"));
      await hAutoFail.plans.calledDone("1");
      await hAutoFail.untilPhaseNexts(1);
      expect(hAutoFail.plans.needs()).toMatchObject([
        {
          sessionId: "1",
          state: "stopped",
          message: "Couldn't start the next phase: Claude stopped. Open the phase to continue or hand off.",
        },
      ]);
      await hAutoFail.cleanup();
    });
  });

  describe("phase commit choice (PL9)", () => {
    it("tells Claude to commit or leave uncommitted, persists the choice, and carries it to later phases and PhaseDone", async () => {
      const hCommit = makeHarness({ phaseEnd: "ask" });
      const first = await hCommit.plans.run({ cwd: hCommit.cwd, commitEachPhase: true });
      expect(first?.message).toContain("commit this phase's own changes locally");
      await hCommit.learn("1", CLAUDE);
      expect((await hCommit.plans.open(hCommit.cwd))[0]?.commitEachPhase).toBe(true);

      // Phase 2 started via handoff inherits commitEachPhase: true.
      writeFileSync(hCommit.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await hCommit.plans.calledDone("1");
      await hCommit.untilPhaseDones(1);
      expect(hCommit.phaseDones[0]?.[1]?.commitEachPhase).toBe(true);
      const written = await hCommit.plans.writeHandoff("1");
      const next = await hCommit.plans.startHandoff(written.file, null, null);
      expect(next.message).toContain("commit this phase's own changes locally");

      // Reloaded plans.json preserves commitEachPhase.
      const reloaded = hCommit.makePlans();
      await reloaded.load();
      expect((await reloaded.open(hCommit.cwd))[0]?.commitEachPhase).toBe(true);

      // Updating commitEachPhase on an existing run persists across reload.
      await hCommit.plans.run({ cwd: hCommit.cwd, session: "2", file: hCommit.plan, commitEachPhase: false });
      const reloadedAfterChange = hCommit.makePlans();
      await reloadedAfterChange.load();
      expect((await reloadedAfterChange.open(hCommit.cwd))[0]?.commitEachPhase).toBe(false);

      // Non-boolean commitEachPhase is rejected at the IPC edge.
      await expect(hCommit.plans.run({ cwd: hCommit.cwd, commitEachPhase: "yes" })).rejects.toThrow(
        "commitEachPhase must be a boolean",
      );
      await hCommit.cleanup();

      // Leave uncommitted: prompt says not to commit and PhaseDone carries commitEachPhase: false.
      const hLeave = makeHarness({ phaseEnd: "ask" });
      const leaveFirst = await hLeave.plans.run({ cwd: hLeave.cwd, commitEachPhase: false });
      expect(leaveFirst?.message).toContain("leave your changes uncommitted");
      await hLeave.learn("1", CLAUDE);
      writeFileSync(hLeave.plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
      await hLeave.plans.calledDone("1");
      await hLeave.untilPhaseDones(1);
      expect(hLeave.phaseDones[0]?.[1]?.commitEachPhase).toBe(false);
      const leaveWritten = await hLeave.plans.writeHandoff("1");
      const leaveNext = await hLeave.plans.startHandoff(leaveWritten.file, null, null);
      expect(leaveNext.message).toContain("leave your changes uncommitted");
      await hLeave.cleanup();
    });

    it("writes and starts a standalone handoff without plan or phase wording (PL13)", async () => {
      const h = makeHarness();
      const id = await h.sessions.start(h.cwd, null, null, "Fix login redirect");
      await h.learn(id, CLAUDE);
      const written = await h.plans.writeHandoff(id);
      expect(written.from).toBeNull();
      expect(written.to).toBeNull();
      expect(written.file).toMatch(/handoff-1\.md$/);
      expect(h.asked.at(-1)?.prompt).not.toContain("goal of the plan");
      expect(h.asked.at(-1)?.prompt).not.toContain("phase");
      const started = await h.plans.startHandoff(written.file, null, null);
      expect(started.message).toContain("Go on from the handoff the earlier session wrote:");
      expect(started.message).not.toContain("last phase");
      expect(h.sessions.list().find((s) => s.id === started.id)?.handoff?.phase).toBeNull();
      await h.cleanup();
    });
  });
});
