// Two cards that ask to change a file (SS5): a few lines of one, and a new one that is long.

import type { ApprovalCard, ApprovalChange } from "@moonvane/core/protocol";
import type { BridgeData } from "./bridge.js";
import { cartHello, said } from "./cart.js";

const EDIT: ApprovalChange = {
  path: "src/cart/vat.ts",
  isNew: false,
  lines: [
    { kind: "same", n: 14, text: "export function orderVat(lines: Line[]) {" },
    { kind: "del", n: 15, text: "  const each = lines.map((l) => round(vatOf(l)));" },
    { kind: "del", n: 16, text: "  return { vat: sum(each), lines: each };" },
    { kind: "add", n: 15, text: "  const vat = round(sum(lines.map(vatOf)));" },
    { kind: "add", n: 16, text: "  return { vat, lines: splitVat(vat, lines) };" },
    { kind: "same", n: 17, text: "}" },
  ],
};

const NEW = `import { expect, it } from "vitest";
import { orderVat } from "./vat";

const coffee = { price: 8900, rate: 0.12, count: 2 };
const dripper = { price: 24900, rate: 0.25, count: 1 };

it("rounds the order's VAT once", () => {
  const { vat, lines } = orderVat([coffee, dripper]);
  expect(vat).toBe(7116);
  expect(lines.reduce((a, b) => a + b, 0)).toBe(vat);
});

it("gives the öre left over to the line that lost most", () => {
  const { lines } = orderVat([coffee, coffee, dripper]);
  expect(lines).toEqual([1907, 1907, 4980]);
});`.split("\n");

const TEST: ApprovalChange = {
  path: "src/cart/vat.test.ts",
  isNew: true,
  lines: NEW.map((text, i) => ({ kind: "add", n: i + 1, text })),
};

const card = (id: string, tool: string, change: ApprovalChange): ApprovalCard => ({
  ...{ id, kind: "approval", tool, detail: `/work/shop-web/${change.path}`, rule: null },
  change,
});

/** Needs you with one card, an edit or a new file, that stands in its session's chat too. */
export function changeToAllow(now: number, isNew: boolean): BridgeData {
  const asks = isNew ? card("write", "Write", TEST) : card("edit", "Edit", EDIT);
  const messages = [
    { id: "w1", role: "user", parts: [{ type: "text", content: "Round the order's VAT once, not on every line." }] },
    { id: "w2", role: "assistant", parts: [said("The VAT is rounded on each line, so the total drifts.")] },
  ];
  return {
    past: [],
    diffs: [],
    inbox: { state: "signed-out" },
    waiting: [{ sessionId: "1", card: asks, since: now - 2 * 60_000 }],
    said: { "1": [{ ...cartHello(now, true), subagents: [], messages, cards: [asks] }] },
    sessions: [{ id: "1", title: "Refund emails", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
  };
}
