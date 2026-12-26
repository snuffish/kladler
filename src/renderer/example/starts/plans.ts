// What the demonstrations of the group Plans, phases and handoffs start from.

import type { PhaseNext, WrittenHandoff } from "../../../main/plans/handoffs.js";
import type { PhaseDone } from "../../../main/plans/phase-checks.js";
import type { PlanView } from "../../../main/plans/plans.js";
import type { SessionInfo } from "../../../main/sessions/sessions.js";
import type { MoonVaneBridge } from "../../../shared/ipc.js";
import type { BridgeData } from "../bridge.js";
import { cartFolder } from "../cart.js";
import {
  emailPlan,
  handoff,
  nextHello,
  nextSessions,
  openPlans,
  pastPlan,
  phaseDone,
  phaseHello,
  phasePlan,
  phaseSessions,
  planChange,
  planDraft,
  planHello,
  planPast,
  underWay,
} from "../plans-data.js";
import { answerSettings } from "../settings-answers.js";
import { list, type Start, say } from "../start.js";

const FOLDER = "/Users/me/work/shop-web";
const said = (id: string, role: "user" | "assistant", content: string) => ({
  ...{ id, role },
  parts: [{ type: "text", content }],
});
const chat = (messages: unknown[]) => ({
  type: "chunk",
  chunk: { type: "MESSAGES_SNAPSHOT", messages, timestamp: Date.now() },
});

/** The host of session `id` takes the message that was sent to it, after what was said `before`, and Claude answers. */
function takes(id: string, answer: string, before: unknown[] = []): void {
  const all = (window as unknown as { heard: [string, { type: string; text?: string }][] }).heard;
  const sent = all.findLast(([to, { type }]) => to === id && type === "send")?.[1].text;
  if (!sent) throw new Error("The session never heard the message.");
  say(id, chat([...before, said("u9", "user", sent), said("a9", "assistant", answer)]));
}

/** The session main starts for a phase, and what it says as the window connects: nothing yet. */
const NEXT = "9";
const nextStarted = (more: Partial<SessionInfo> = {}): SessionInfo => ({
  ...{ id: NEXT, title: "Checkout rewrite", cwd: FOLDER, state: "running", startedAt: Date.now() },
  ...more,
});
const nextSaid = { ...nextHello, threadId: "next", messages: [] };

const openWindow = (more: Partial<BridgeData> = {}): BridgeData => ({
  ...{ past: planPast, sessions: phaseSessions, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  folder: cartFolder(Date.now()),
  ...more,
});
/** The sessions before the plan is made or run. */
const beforePlan = phaseSessions.map((s, i) => (i === 0 ? { ...s, title: "Search filters" } : s));
const phase2 = (more: Partial<BridgeData> = {}) =>
  openWindow({ said: { "1": [phaseHello], [NEXT]: [nextSaid] }, plans: { "1": phasePlan, [NEXT]: underWay }, ...more });

/** Lists the session of the next phase first, and gives what main gives for it: its id and first message. */
function startsNext({ sessions }: BridgeData, message: string, more?: Partial<SessionInfo>) {
  list([nextStarted(more), ...sessions]);
  return { id: NEXT, message };
}
/** As main starts a session from the handoff: it says to read the file first, and keeps the link to it. */
function startsFromHandoff(data: BridgeData, written: WrittenHandoff) {
  const files = written.outline.readFirst.map((f) => `- ${f}`).join("\n");
  return startsNext(
    data,
    `Go on from the handoff the last phase wrote: read docs/handoffs/checkout-rewrite/2-to-3.md first. Then read the files it names:\n\n${files}`,
    { handoff: { file: written.file, phase: 2, tokens: 2100, from: planPast[1]?.sessionId ?? "", at: Date.now() } },
  );
}

const READS_IT = {
  "Claude reads the handoff": () =>
    takes(NEXT, "I have the handoff and the files it names. I start with the cart summary."),
};

/** Keeps the handoff as it was edited, and starts sessions from it. */
const handsOff = (data: BridgeData) => (bridge: MoonVaneBridge) => {
  let written = handoff;
  bridge.handoff.save = async (_, outline) => {
    written = { ...written, outline };
    return written;
  };
  bridge.handoff.start = async () => startsFromHandoff(data, written);
};

/** Phase 2 while Claude is at it, and what main tells the window as it ends. */
function phase2Ends(answers: (bridge: MoonVaneBridge, data: BridgeData) => void = () => undefined) {
  const [asked, done] = phaseHello.messages;
  const working: PlanView = { ...phasePlan, phases: phasePlan.phases.map((p) => ({ ...p, done: p.number < 2 })) };
  const data = phase2({ said: { "1": [{ ...phaseHello, messages: [asked] }], [NEXT]: [nextSaid] }, handoff });
  const planWatchers = new Set<(plan: PlanView) => void>();
  let currentPlan: PlanView = working;
  const tellPlan = (next: PlanView) => {
    currentPlan = next;
    for (const fn of planWatchers) fn(next);
  };
  let ended: PhaseDone | null = null;
  let tellDone: (done: PhaseDone | null) => void = () => undefined;
  let tellNext: (next: PhaseNext) => void = () => undefined;
  return {
    data,
    answers: (bridge: MoonVaneBridge) => {
      bridge.plan.watch = (id, fn) => {
        if (id === "1") planWatchers.add(fn);
        fn(id === "1" ? currentPlan : id === NEXT ? underWay : null);
        return () => {
          if (id === "1") planWatchers.delete(fn);
        };
      };
      bridge.plan.onPhaseDone = (id, fn) => {
        if (id === "1") tellDone = fn;
        // The window asks again as it draws the session anew, and main then says what it said last.
        fn(id === "1" ? ended : null);
        return () => undefined;
      };
      bridge.plan.onPhaseNext = (fn) => {
        tellNext = fn;
        return () => undefined;
      };
      answers(bridge, data);
    },
    happens: {
      ...READS_IT,
      "Phase 2 ends": () => {
        say("1", chat([asked, done]));
        tellPlan(phasePlan);
        ended = { ...phaseDone, tests: phaseDone.tests && { ...phaseDone.tests, at: Date.now() - 60_000 } };
        tellDone(ended);
      },
      "The next phase starts": () => tellNext({ from: "1", step: "started", ...startsFromHandoff(data, handoff) }),
    },
  };
}

/** History with the plan's three phases, the third in a session that is open. */
function plansInHistory(more: Partial<BridgeData> = {}): Start {
  const data = openWindow({
    ...{ sessions: nextSessions, pastPlans: [pastPlan] },
    said: { "1": [nextHello], "5": [phaseHello], [NEXT]: [nextSaid] },
    plans: { "1": underWay, "5": phasePlan, [NEXT]: underWay },
    ...more,
  });
  return {
    data,
    answers: (bridge) => {
      bridge.handoff.start = async () => startsFromHandoff(data, handoff);
      // Both are open in the window, so main gives the sessions there are.
      bridge.history.reopen = async (past) => (past === planPast[1]?.sessionId ? "5" : "1");
    },
    happens: {
      ...READS_IT,
      "Claude takes the answer": () =>
        takes("1", "Then the payment step offers another try only for a network error.", nextHello.messages),
    },
  };
}

export const starts: Record<string, () => Start> = {
  "a folder with plans": () => {
    const plans: Record<string, PlanView> = { [NEXT]: emailPlan };
    const nodePhases = ["Update the build", "Fix what broke", "Take it into use"].map((name, i) => ({
      ...{ number: i + 1, name, done: false },
    }));
    const data = openWindow({
      sessions: beforePlan,
      openPlans,
      said: { [NEXT]: [nextSaid] },
      plans,
    });
    const first = (file: string, phase: string) =>
      `Do phase ${phase}. Tick its checkboxes in ${file} as you finish them, then call phase_done.`;
    return {
      data,
      answers: (bridge) => {
        bridge.plan.run = async (_cwd, _mode, _model, _item, file) => {
          const plan = openPlans.find((p) => p.file === file);
          if (!plan || plan.name === emailPlan.title)
            return startsNext(data, first(emailPlan.file, `3 of ${emailPlan.file}: Order emails`));
          const under = `docs/plans/${plan.name}.md`;
          plans[NEXT] = {
            ...emailPlan,
            file: under,
            path: plan.file,
            title: plan.name,
            current: 1,
            phases: nodePhases,
          };
          return startsNext(data, first(under, `1 of ${under}: ${plan.next.name}`), { title: plan.name });
        };
      },
      happens: {
        "Claude begins": () => takes(NEXT, "I've read the plan. First I look at how the order email gets its lines."),
      },
    };
  },
  "a goal for a plan": () => ({
    data: openWindow({ sessions: beforePlan, planDraft, planChange }),
    answers: (bridge) => {
      bridge.plan.save = async () => `${FOLDER}/docs/plans/checkout-rewrite.md`;
    },
  }),
  "phase 3 under way": () => {
    const watchers = new Set<(plan: PlanView) => void>();
    let current: PlanView = underWay;
    const tell = (next: PlanView) => {
      current = next;
      for (const fn of watchers) fn(next);
    };
    return {
      data: openWindow({ said: { "1": [planHello] } }),
      answers: (bridge) => {
        bridge.plan.watch = (id, fn) => {
          if (id === "1") watchers.add(fn);
          fn(id === "1" ? current : null);
          return () => {
            if (id === "1") watchers.delete(fn);
          };
        };
      },
      happens: {
        "Claude ticks phase 3": () => {
          say(
            "1",
            chat([
              ...planHello.messages,
              said("m2", "assistant", "The checkout UI has its tests, and phase 3 is ticked."),
            ]),
          );
          tell({ ...underWay, phases: underWay.phases.map((p) => ({ ...p, done: p.number <= 3 })) });
        },
      },
    };
  },
  "phase 2 is done": () => {
    const data = phase2({ handoff });
    return { data, answers: handsOff(data), happens: READS_IT };
  },
  "phase 2 about to end": () => phase2Ends((bridge, data) => handsOff(data)(bridge)),
  "phase 2 about to end, with your settings": () => phase2Ends((bridge) => void answerSettings(bridge)),
  "a session filling up": () => ({ data: phase2(), answers: answerSettings }),
  "a plan in History": () => plansInHistory(),
  "a plan in History, with an answer": () =>
    plansInHistory({ answer: "Three: card_declined, requires_action and network. Only network is retried." }),
};
