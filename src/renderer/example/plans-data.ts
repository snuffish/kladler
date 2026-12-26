import type { WrittenHandoff } from "../../main/plans/handoffs.js";
import type { PhaseDone } from "../../main/plans/phase-checks.js";
import type { PastPlan } from "../../main/plans/plans.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { PastSession } from "../../shared/ipc.js";

// A made-up shop's plan to rewrite its checkout: its phases, their sessions and the handoffs between them.

const now = Date.now();
const HOUR = 3_600_000;

/** The I-Phase board's sessions: a plan's phase 2 first. */
export const phaseSessions: SessionInfo[] = [
  { title: "Checkout rewrite", cwd: "/Users/me/work/shop-web" },
  { title: "Fix sheet height", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Docs screenshots", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Catppuccin for tmux", cwd: "/Users/me/dotfiles" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - HOUR }));

/** The board's plan: five phases, the first two done, phase 2 this session's. */
export const phasePlan = {
  file: "docs/plan.md",
  path: "/Users/me/work/shop-web/docs/plan.md",
  title: "Checkout rewrite",
  phases: ["Map the cart", "Payment service", "Checkout UI", "Receipts", "Clean up"].map((name, i) => ({
    number: i + 1,
    name,
    done: i < 2,
  })),
  current: 2,
  // Phase 1's session wrote the handoff phase 2 started from.
  handoffs: [{ number: 1, file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/1-to-2.md", tokens: 318_000 }],
  error: null,
};

/** Phase 2 ended a minute ago: the board's checks, 212 tests passed and PR 48 open. */
export const phaseDone: PhaseDone = {
  phase: 2,
  name: "Payment service",
  plan: null,
  file: "plan.md",
  ticked: true,
  tests: { command: "npm test", result: "passed", count: 212, at: now - 60_000 },
  uncommitted: 0,
  pull: { number: 48, url: "https://dev.azure.com/acme/shop/_git/shop-web/pullrequest/48" },
  tokens: 612_000,
};

/** What phase 2's vc says on connecting: the board's chat and a context 61% full, compacting at 80%. */
export const phaseHello = {
  type: "hello",
  context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "phase-2",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Do phase 2 of docs/plan.md: the payment service." }] },
    {
      id: "m1",
      role: "assistant",
      parts: [
        {
          type: "text",
          content:
            "Phase 2 is done. The payment service retries with idempotency keys, the Stripe client is behind `PaymentGateway`, and PR 48 is open.",
        },
      ],
    },
  ],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
  // The status bar's session menu: `Opus 5.5 · high · ctx 61%`.
  settings: {
    model: null,
    effort: "high",
    mode: "default",
    models: [{ value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null, efforts: ["high"] }],
  },
  usage: {
    model: "claude-opus-5-5",
    context: { tokens: 612_000, max: 1_000_000, percent: 61.2, autoCompact: 800_000 },
    costUsd: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    turns: 1,
    lastTurnMs: null,
    rateLimits: [],
  },
};

/**
 * The I-Next board: phase 3's session, started 3 minutes ago from phase 2's handoff, with the context near empty, and
 * phase 2's session still open behind the plan's one row.
 */
export const nextSessions: SessionInfo[] = [
  ...phaseSessions,
  {
    id: "5",
    title: "Checkout rewrite",
    cwd: "/Users/me/work/shop-web",
    state: "running" as const,
    startedAt: now - 2 * HOUR,
  },
].map((s, i) =>
  i === 0
    ? {
        ...s,
        handoff: {
          file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/2-to-3.md",
          phase: 2,
          tokens: 2100,
          from: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
          at: now - 3 * 60_000,
        },
      }
    : s,
);
export const nextHello = {
  ...phaseHello,
  threadId: "phase-3",
  messages: [
    {
      id: "m1",
      role: "assistant",
      parts: [
        {
          type: "text",
          content:
            "I have the handoff and the four files. Starting with the cart summary, then the payment step on `PaymentGateway.confirm()`.",
        },
      ],
    },
  ],
  usage: { ...phaseHello.usage, context: { tokens: 14_000, max: 1_000_000, percent: 1.4, autoCompact: 800_000 } },
};

/** The I-Plan board: phase 3 under way, the first two done and handed off, with the context a fifth full. */
export const underWay = {
  ...phasePlan,
  current: 3,
  handoffs: [...phasePlan.handoffs, { number: 2, file: "/Users/me/work/shop-web/docs/2-to-3.md", tokens: 612_000 }],
};
export const planHello = {
  ...phaseHello,
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Do phase 3 of docs/plan.md: the checkout UI." }] },
    {
      id: "m1",
      role: "assistant",
      parts: [{ type: "text", content: "The address and payment steps are on one page. Next I add its tests." }],
    },
  ],
  usage: { ...phaseHello.usage, context: { tokens: 197_000, max: 1_000_000, percent: 19.7, autoCompact: 800_000 } },
};

/** The I-Handoff board's handoff, as main writes it from phase 2. */
export const handoff: WrittenHandoff = {
  title: "Checkout rewrite",
  from: 2,
  to: 3,
  outline: {
    goal: "Rewrite checkout as three steps (cart, payment, receipt) behind a feature flag, with no change to the order API.",
    done: "Payment service in src/payments/ with retries and idempotency keys. Stripe sits behind PaymentGateway. PR 48.",
    decisions: [
      "Idempotency key is made in the client, so a double click on Pay can't charge twice.",
      "No webhook yet: phase 4 owns receipts and needs it first.",
    ],
    didntWork: ["Mocking Stripe in tests hid a currency bug. Tests now use stripe-mock on port 12111."],
    next: ["Cart summary component", "Payment step on PaymentGateway.confirm()", "Error states from PaymentError.kind"],
    readFirst: ["docs/plan.md", "src/payments/gateway.ts", "src/payments/errors.ts", "src/checkout/flags.ts"],
    questions: ["Should Apple Pay be in phase 3 or wait for phase 5?"],
  },
  checks: {
    branch: "checkout/payments",
    commit: "a41c9e2",
    uncommitted: 0,
    tokens: 612_000,
    tests: phaseDone.tests,
    pull: phaseDone.pull,
  },
  file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/2-to-3.md",
};

/** The I-History board's plan: phases 1 to 3 of five, each in its own past session, phase 3 still at work. */
export const planPast: PastSession[] = [
  ["Checkout rewrite", 2],
  ["Checkout rewrite", 4 * 60],
  ["Checkout rewrite", 26 * 60],
].map(([title, minutes], i) => ({
  sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a5${i}`,
  title: String(title),
  cwd: "/Users/me/work/shop-web",
  lastModified: now - Number(minutes) * 60_000,
  gitBranch: "checkout-rewrite",
  screens: 0,
  decisions: 0,
  repository: "/Users/me/work/shop-web",
}));
export const pastPlan: PastPlan = {
  file: "docs/plan.md",
  path: "/Users/me/work/shop-web/docs/plan.md",
  cwd: "/Users/me/work/shop-web",
  title: "Checkout rewrite",
  phases: 5,
  ran: [
    {
      number: 1,
      name: "Map the cart",
      session: planPast[2]?.sessionId ?? "",
      tokens: 318_000,
      tokensError: null,
      handoff: {
        file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/1-to-2.md",
        name: "docs/handoffs/checkout-rewrite/1-to-2.md",
        to: 2,
        tokens: 1600,
        outline: handoff.outline,
      },
    },
    {
      number: 2,
      name: "Payment service",
      session: planPast[1]?.sessionId ?? "",
      tokens: 612_000,
      tokensError: null,
      handoff: {
        file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/2-to-3.md",
        name: "docs/handoffs/checkout-rewrite/2-to-3.md",
        to: 3,
        tokens: 2100,
        outline: handoff.outline,
      },
    },
    {
      number: 3,
      name: "Checkout UI",
      session: planPast[0]?.sessionId ?? "",
      tokens: 14_000,
      tokensError: null,
      handoff: null,
    },
  ],
  error: null,
};

/** What the PN boards write on home, and the plan Claude makes of it. */
export const PLAN_GOAL =
  "Rewrite the checkout as one page, with payments in a service of their own that survives retries";
export const planDraft = {
  name: "Checkout rewrite",
  goal: null,
  phases: [
    {
      name: "Map the cart",
      steps: ["List every place that reads or writes the cart", "Write the cart's states to docs/cart.md"],
    },
    {
      name: "Payment service",
      steps: [
        "Move the card charge out of the checkout page into src/payments",
        "Retry a failed charge with the same idempotency key",
        "Test a timeout, a declined card and a double click",
      ],
    },
    {
      name: "One-page checkout",
      steps: [
        "Put address, delivery and payment on one page",
        "Keep what is typed when the session expires",
        "Test it with the keyboard only",
      ],
    },
    {
      name: "Turn it on",
      steps: ["Put the new checkout behind the checkout-v2 flag", "Remove the old checkout pages once the flag is on"],
    },
  ],
};

const [cart, , ...rest] = planDraft.phases;
export const planChange = {
  did: "Claude split phase 2 into two and kept the rest.",
  plan: {
    ...planDraft,
    goal: PLAN_GOAL,
    phases: [
      ...(cart ? [cart] : []),
      {
        name: "Move the card charge",
        steps: [
          "Move the card charge out of the checkout page into src/payments",
          "Keep the old checkout working on top of it",
        ],
      },
      {
        name: "Retry failed charges",
        steps: [
          "Retry a failed charge with the same idempotency key",
          "Test a timeout, a declined card and a double click",
        ],
      },
      ...rest,
    ],
  },
};

/** The plans the PN boards' folder has left to do. */
export const openPlans = [
  { name: "Checkout rewrite", phases: 5, next: { number: 3, name: "Order emails" }, commitEachPhase: true },
  { name: "Move to Node 26", phases: 3, next: { number: 1, name: "Update the build" } },
].map((plan) => ({ ...plan, file: `/Users/me/work/shop-web/docs/plans/${plan.name}.md` }));

export const emailPlan = {
  file: "docs/plans/checkout-rewrite.md",
  path: "/Users/me/work/shop-web/docs/plans/checkout-rewrite.md",
  title: "Checkout rewrite",
  phases: ["Map the cart", "Payment service", "Order emails", "One-page checkout", "Turn it on"].map((name, i) => ({
    ...{ number: i + 1, name },
    done: i < 2,
  })),
  ...{ current: 3, handoffs: [], error: null },
};
