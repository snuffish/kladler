import type { TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { SessionFolder } from "../../main/sessions/session-folder.js";

// The conversation the CT boards draw: Cart total rounding, a session with two short turns and a long one.

const MIN = 60_000;
type Part = UIMessage["parts"][number];
let calls = 0;
export const said = (content: string): Part => ({ type: "text", content });

/** A finished call: its row in the chat, and whether it failed. */
function call(name: string, input: Record<string, unknown>, failed = false, content = ""): Part[] {
  const id = `cart-${++calls}`;
  return [
    { type: "tool-call", id, name, arguments: JSON.stringify(input), input, state: "input-complete" },
    { type: "tool-result", toolCallId: id, content, state: failed ? "error" : "complete" },
  ];
}
export const read = (path: string) => call("Read", { file_path: path });
/** An edit that adds and removes as many lines as said. */
export const edit = (path: string, added: number, removed = 0) => {
  const lines = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word} ${i}`).join("\n");
  return call("Edit", { file_path: path, old_string: lines(removed, "old"), new_string: lines(added, "new") });
};
const run = (command: string, output = "", failed = false) => call("Bash", { command }, failed, output);

const asked = (id: string, text: string, startedAt: number, minutes: number | null): UIMessage => ({
  id,
  role: "user",
  parts: [said(text)],
  metadata: {
    mvTurn: { startedAt, ...(minutes === null ? {} : { endedAt: startedAt + minutes * MIN, end: "done" }) },
  },
});

const ANSWER = `The order total is now rounded once, and the receipt lines always add up to it.

The extra öre came from rounding VAT on every line and then adding up the rounded lines. I moved the rounding to the order, and share what's left over between the lines.

## What changed

- \`total.ts\` rounds the order's VAT once.
- \`vat.ts\` has a new \`splitVat\` that shares it between the lines.
- The receipt email and the refund screen read those lines.
- Stripe amounts are untouched.

\`\`\`diff
 export function orderVat(lines: Line[]) {
-  const each = lines.map((l) => round(vatOf(l)));
-  return { vat: sum(each), lines: each };
+  const vat = round(sum(lines.map(vatOf)));
+  return { vat, lines: splitVat(vat, lines) };
 }
\`\`\`

## How the leftover öre is shared

Every line is rounded down first. The öre that are left go to the lines that lost the most.

\`\`\`ts
export function splitVat(vat: Ore, lines: Line[]) {
  const exact = lines.map(vatOf);
  const out = exact.map(Math.floor);
  const left = vat - sum(out);
  const first = byRemainder(exact).slice(0, left);
  for (const i of first) out[i] += 1;
  return out;
}
\`\`\`

## Your three orders

| Order | Lines | Before | Now | Charged |
| --- | --: | --: | --: | --: |
| 10482 | 3 | 279.29 | 279.28 | 279.28 |
| 10517 | 2 | 259.71 | 259.70 | 259.70 |
| 10533 | 4 | 279.92 | 279.90 | 279.90 |

> Accounting reads the VAT per line.`;

/** What an empty session shows of the board's folder. */
export const cartFolder = (now: number): SessionFolder => ({
  branch: "main",
  uncommitted: 5,
  files: ["src/cart/vat.ts", "src/cart/total.ts", "src/mail/email.tsx"],
  earlier: 6,
  last: {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a60",
    title: "Cart total rounding",
    at: now - 61 * MIN,
    result: "The order total is now rounded once.",
    end: "done",
  },
});

const ASK =
  "Fix it properly now. Round once, on the order, not on every line. Keep the VAT per line on the receipt, because accounting reads it, but the lines have to add up to the total.\n\nCheck every place that shows money: cart, checkout, receipt email and refunds. Leave the Stripe amounts alone, they're right.";

/** What the session says on connecting; `running` leaves the last turn four minutes in, with a test run going. */
export function cartHello(now: number, running: boolean) {
  const steps: Part[] = [
    said("I'll start with where the total is made."),
    ...read("total.ts"),
    { type: "thinking", content: "VAT is rounded in vat.ts and again in total.ts. One of them has to stop." },
    ...read("vat.ts"),
    ...call("Grep", { pattern: "formatMoney" }),
    ...call("Agent", { description: "Find every place that shows money", subagent_type: "Explore" }),
    ...read("email.tsx"),
    ...read("RefundSummary.tsx"),
    ...read("checkout.ts"),
    ...edit("vat.ts", 18),
    ...edit("total.ts", 2, 2),
    ...edit("email.tsx", 7, 7),
    ...run("npm test -- cart", "Exit code 1\n Tests  2 failed | 59 passed (61)", true),
    ...edit("RefundSummary.tsx", 5, 3),
    ...edit("vat.test.ts", 42),
  ];
  const last: Part[] = running
    ? [
        ...steps,
        said(
          "Two tests failed because the refund screen still adds up its own rounded lines. I've moved it to the shared lines and I'm running the cart and refund tests again.",
        ),
        {
          type: "tool-call",
          id: "cart-running",
          name: "Bash",
          arguments: "",
          input: { command: "npm test -- cart refund", description: "Running the tests" },
          state: "input-complete",
        },
      ]
    : [
        ...steps,
        ...run("npm test -- cart refund", " Tests  61 passed (61)"),
        ...run("npm test", " Tests  212 passed (212)"),
        ...run("npm run typecheck"),
        said(ANSWER),
      ];
  const messages: UIMessage[] = [
    ...earlier(now),
    asked("u3", ASK, running ? now - 4 * MIN : now - 20 * MIN, running ? null : 14),
    { id: "a3", role: "assistant", parts: last },
  ];
  return { ...hello(messages, running), subagents: [explorer(last, now, running)] };
}

/** The session's two short turns. */
function earlier(now: number): UIMessage[] {
  return [
    asked("u1", "Why is the cart total one öre off on some orders?", now - 78 * MIN, 3),
    {
      id: "a1",
      role: "assistant",
      parts: [...read("total.ts"), said("VAT is rounded on every line and the rounded lines are then added up.")],
    },
    asked("u2", "Write a failing test for it before you fix anything.", now - 60 * MIN, 2),
    {
      id: "a2",
      role: "assistant",
      parts: [...edit("vat.test.ts", 42), said("The new test fails on order 10482 with 279.29 instead of 279.28.")],
    },
  ];
}

const SPLIT = `A discount on the whole order is split over the lines by price before VAT, so each rate gets its share.

## Mixed rates

An order with coffee at 12% and a dripper at 25% pays shipping VAT in the same proportions. The checkout already did this. The receipt didn't, so I changed \`receipt.ts\` to match.

\`\`\`ts
export function splitVat(vat: Ore, lines: Line[]) {
  const exact = lines.map(vatOf);
  const out = exact.map(Math.floor);
  const left = vat - sum(out);
  const first = byRemainder(exact).slice(0, left);
  for (const i of first) out[i] += 1;
  return out;
}
\`\`\``;

/** The board *Long session, scrolled up*: a day's turns, then one that Claude is on, or is done with. */
export function scrolledHello(now: number, running: boolean) {
  const yesterday = now - 17 * 60 * MIN;
  const older = (n: number, ask: string, ago: number, minutes: number, parts: Part[]): UIMessage[] => [
    asked(`o${n}`, ask, yesterday - ago * MIN, minutes),
    { id: `r${n}`, role: "assistant", parts },
  ];
  const work = (steps: number, files: number) => [
    ...Array.from({ length: files }, (_, i) => edit(`src/file-${i}.ts`, 3)).flat(),
    ...Array.from({ length: steps - files }, (_, i) => read(`src/read-${i}.ts`)).flat(),
  ];
  const stopped = older(3, "Move the VAT rates to config.", 26, 2 / 3, work(3, 0));
  const [move] = stopped;
  if (move) move.metadata = { mvTurn: { ...(move.metadata?.mvTurn as TurnInfo), end: "stopped" } };
  return hello(
    [
      ...older(1, "Set up the shop package from the old repo.", 75, 11, [
        ...work(22, 14),
        said("The shop builds and all its old tests pass."),
      ]),
      ...older(2, "Type the money amounts.", 54, 9, [
        ...work(18, 11),
        said("Every amount is now an Ore, checked by the compiler."),
      ]),
      ...stopped,
      ...older(4, "Only the Swedish rates, please.", 25, 3, [
        ...work(7, 2),
        said("The three Swedish rates live in vat.config.ts."),
      ]),
      ...older(5, "Do shipping and discounts carry VAT the way Skatteverket wants?", 7, 7, [said(SPLIT)]),
      asked("u3", ASK, now - 14 * MIN, running ? null : 14),
      { id: "a3", role: "assistant", parts: running ? read("total.ts") : [...read("total.ts"), said(ANSWER)] },
    ],
    running,
  );
}

/** The boards *Error* and *Stopped by you*: the long turn, broken off after six minutes. */
export function endedHello(now: number, end: "error" | "stopped") {
  const error = "API Error: 529 overloaded_error";
  const cut = "Two tests failed because the refund screen still adds up its own rounded lines. I'll move it to";
  const turn = asked("u3", ASK, now - 7 * MIN, null);
  const info = { startedAt: now - 7 * MIN, endedAt: now - MIN, end, ...(end === "error" ? { error } : {}) };
  const parts = [
    ...["total.ts", "vat.ts", "email.tsx", "RefundSummary.tsx", "checkout.ts"].flatMap(read),
    ...call("Grep", { pattern: "formatMoney" }),
    ...call("Agent", { description: "Find every place that shows money", run_in_background: false }),
    ...edit("vat.ts", 18),
    ...edit("total.ts", 2, 2),
    ...edit("email.tsx", 7, 7),
    ...run("npm test -- cart", "Exit code 1\n Tests  2 failed | 59 passed (61)", true),
    said(end === "error" ? error : cut),
  ];
  return hello([...earlier(now), { ...turn, metadata: { mvTurn: info } }, { id: "a3", role: "assistant", parts }]);
}

/** Ten calls: four files read, three changed, and the tests, the types and a push. */
const emailWork = () => [
  ...["email.tsx", "plan.md", "ReceiptLines.tsx", "vat.ts"].flatMap(read),
  ...edit("email.tsx", 38, 14),
  ...edit("ReceiptLines.tsx", 19, 6),
  ...edit("plan.md", 4),
  ...run("npm test", " Tests  212 passed (212)"),
  ...run("npm run typecheck"),
  ...run("git push"),
];

/** The board *Phase done*: a plan's phase 2, with its last message done. */
export function phaseHello(now: number) {
  return hello([
    asked("u1", "Start phase 2.", now - 130 * MIN, 22),
    {
      id: "a1",
      role: "assistant",
      parts: [...edit("ReceiptTable.tsx", 40), said("The receipt table has VAT per line.")],
    },
    asked("u2", "Finish the receipt email and open a PR.", now - 20 * MIN, 18),
    {
      id: "a2",
      role: "assistant",
      parts: [
        ...emailWork(),
        said(
          "Receipt emails show VAT per line, and PR 48 is open.\n\nThe email reads the same lines as the receipt screen, so the two can't drift apart.",
        ),
      ],
    },
  ]);
}

/** The boards *Run a phase*: a session that fixed the order email, then (`phase`) goes on with a plan's phase 3. */
export function emailHello(now: number, phase: boolean) {
  const phaseMessages: UIMessage[] = [
    asked(
      "u3",
      "Do phase 3 of docs/plans/checkout-rewrite.md: Order emails. Tick its checkboxes in the file as you finish them, then call phase_done.",
      now - 40_000,
      null,
    ),
    {
      id: "a3",
      role: "assistant",
      parts: [
        said("I already know the emails from the VAT fix, so I'm starting with the discounts missing from the lines."),
      ],
    },
  ];
  const messages: UIMessage[] = [
    asked("u1", "The order email shows the wrong total. Find out why.", now - 130 * MIN, 22),
    {
      id: "a1",
      role: "assistant",
      parts: [...edit("ReceiptTable.tsx", 40), said("The email adds VAT twice, once per line and once on the total.")],
    },
    asked("u2", "Fix it, and tell me what else the emails get wrong.", now - 20 * MIN, 18),
    {
      id: "a2",
      role: "assistant",
      parts: [
        ...emailWork(),
        said(
          "The total is right again, and two more things in the emails need work.\n\nDiscounts are missing from the lines, and a refund sends the order email a second time.",
        ),
      ],
    },
    ...(phase ? phaseMessages : []),
  ];
  return {
    ...hello(messages),
    busy: phase,
    settings: {
      ...{ model: null, effort: "high", mode: "default" },
      models: [
        {
          ...{ value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null },
          efforts: ["low", "medium", "high", "max"],
        },
      ],
    },
    usage: {
      ...{ costUsd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, turns: 2 },
      ...{ lastTurnMs: null, rateLimits: [] },
      model: "claude-opus-5-5",
      context: { tokens: 410_000, max: 1_000_000, percent: 41, autoCompact: 800_000 },
    },
  };
}

/** What the session says on connecting for the board of your side: your words, a failed command and a reply. */
export function yoursHello(...more: UIMessage[]) {
  const mine = (id: string, text: string): UIMessage => ({ id, role: "user", parts: [said(text)] });
  return hello([
    mine("u1", "Fix it properly now. Round once, on the order, not on every line."),
    mine("u2", "! npm run lint"),
    printed("o2", "src/cart/vat.ts:12\n'round' is never used", 1),
    {
      id: "a2",
      role: "assistant",
      parts: call("mcp__moonvane__surface_open", {
        dsl: 'surface "receipt" title="Receipt, before and after" {}',
      }),
    },
    mine("u3", 'reply "receipt" {\n  note "After is right. Ship it."\n}'),
    ...more,
  ]);
}

/** What a `! <cmd>` printed. */
export const printed = (id: string, output: string, exitCode: number): UIMessage => ({
  id,
  role: "system",
  parts: [said(output)],
  metadata: { vcBash: { command: "npm run lint", output, exitCode, timedOut: false } },
});

/** The subagent the last turn asked: a minute in while the turn runs, else done. */
function explorer(parts: Part[], now: number, running: boolean) {
  const call = parts.find((p) => p.type === "tool-call" && p.name === "Agent");
  const startedAt = now - 64_000;
  return {
    id: "explorer",
    toolUseId: call?.type === "tool-call" ? call.id : null,
    parentId: null,
    description: "Find every place that shows money",
    agentType: "Explore",
    prompt: null,
    status: running ? "running" : "completed",
    background: running,
    startedAt,
    endedAt: running ? null : startedAt + 130_000,
    tokens: 18_400,
    toolUses: 9,
    summary: null,
    result: running ? null : "It found 6.",
    steps: [{ kind: "tool", id: "grep", name: "Grep", detail: "formatMoney", status: running ? "running" : "done" }],
    droppedSteps: 0,
  };
}

function hello(messages: UIMessage[], busy = false) {
  return {
    type: "hello",
    context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
    auth: "subscription",
    threadId: "cart",
    messages,
    cards: [],
    openScreens: [],
    busy,
    handover: null,
    stopped: false,
  };
}
