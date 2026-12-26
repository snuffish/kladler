import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { Quitting } from "../../shared/quitting.js";
import type { BridgeData } from "./bridge.js";
import { cartHello, edit, endedHello, said } from "./cart.js";

const MINUTE = 60_000;
const NAMES = ["Cart total rounding", "Refund emails", "Retry failed webhooks", "Docs screenshots"];

/** What you had written to Cart total rounding while its turn ran. */
export const WAITED = ["Check gift cards too, they skip the cart.", "Then run the checkout tests."];

const sessions = (now: number, more: (i: number) => Partial<SessionInfo>): SessionInfo[] =>
  NAMES.map((title, i) => ({
    ...{ id: String(i + 1), title, cwd: "/Users/me/work/shop-web", state: "running", startedAt: now - i * MINUTE },
    ...(i === 3 && { done: true }),
    ...more(i),
  }));

const asked = (words: string, mvTurn: object) => ({
  ...{ id: "w1", role: "user", parts: [{ type: "text", content: words }] },
  metadata: { mvTurn },
});

/** What ⌘Q asks of them. */
export const QUITTING: Quitting = {
  phase: "asks",
  sessions: [{ id: "1" }, { id: "2", asks: true }, { id: "3", allowed: { runs: "npm run migrate" } }],
};

/** Three sessions at work as you press ⌘Q: one runs tests, one waits for your answer, one just got your Allow. */
export function quitWhileBusy(now: number): BridgeData {
  const cart = cartHello(now, true);
  const at = (words: string, parts: object[]) => ({
    ...cart,
    subagents: [],
    messages: [asked(words, { startedAt: now - 5 * MINUTE }), { id: "w2", role: "assistant", parts }],
  });
  return {
    past: [],
    diffs: [],
    inbox: { state: "signed-out" },
    waiting: [
      {
        ...{ sessionId: "2", since: now - 3 * MINUTE },
        card: { id: "c1", kind: "approval", tool: "Bash", detail: "npm test -- refund-email", rule: null },
      },
    ],
    said: {
      "1": [cart],
      "2": [at("Send the refund email in the customer's language.", [said("The texts are in. I'll run its tests.")])],
      "3": [at("Save every failed webhook in its own table.", [...edit("retry.ts", 34, 6)])],
    },
    sessions: sessions(now, () => ({})),
  };
}

/** The same sessions after Quit now, once MoonVane is open again. */
export function backAfterQuitNow(now: number): BridgeData {
  return {
    past: [],
    diffs: [],
    inbox: { state: "signed-out" },
    waiting: [],
    said: { "1": [{ ...endedHello(now, "stopped"), subagents: [] }] },
    sessions: sessions(now, (i) => (i < 3 ? { cut: "quit", activeAt: now - (i + 1) * MINUTE } : {})),
    waited: { "1": WAITED.map((text) => ({ text, images: [] })) },
  };
}
