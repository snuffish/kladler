// Three sessions side by side in one folder, for the RN boards (#1934): what Review, a row, the chat, Needs you and
// History say when their work meets.

import type { DiffLine, FileDiff } from "@moonvane/core";
import type { PastAsk, Waiting } from "../../shared/cards.js";
import type { SessionDiff } from "../../shared/ipc.js";
import type { BridgeData } from "./bridge.js";
import { cartHello } from "./cart.js";
import { historyPast } from "./history-data.js";

const MIN = 60_000;
const cwd = "/Users/me/work/shop-web";
const NAMES = ["Cart total rounding", "Refund emails", "Retry failed webhooks"];

/** One hunk from line 14 on. */
function diff(path: string, lines: [DiffLine["kind"], string][], status: FileDiff["status"] = "modified"): FileDiff {
  let [before, after] = [14, 14];
  const drawn = lines.map(
    ([kind, text]): DiffLine => ({
      ...{ kind, text },
      ...(kind !== "add" && { old: before++ }),
      ...(kind !== "del" && { new: after++ }),
    }),
  );
  return {
    ...{ path, status, binary: false, blob: path },
    added: drawn.filter((l) => l.kind === "add").length,
    removed: drawn.filter((l) => l.kind === "del").length,
    hunks: [
      {
        ...{ oldStart: 14, oldLines: before - 14, newStart: 14, newLines: after - 14, section: "", lines: drawn },
        ...(status === "deleted" && { whole: { change: "deleted", mode: "100644" } as const }),
      },
    ],
  };
}

const VAT = diff("src/cart/vat.ts", [
  ["context", "export function orderVat(lines: Line[]) {"],
  ["del", "  const each = lines.map((l) => round(vatOf(l)));"],
  ["add", "  const vat = round(sum(lines.map(vatOf)));"],
  ["context", "}"],
]);
const MAIL = diff("src/mail/refund.tsx", [
  ["del", "  <p>Your refund is on its way.</p>"],
  ["add", "  <p>Your refund of {total} is on its way.</p>"],
]);
const GONE = diff(
  "src/cart/old-vat.ts",
  [
    ["del", "export const VAT = 0.25;"],
    ["del", "export const round = Math.round;"],
  ],
  "deleted",
);

/** The three sessions, the first with its last turn done, and what else the board shows. */
function side(now: number, more: Partial<BridgeData>): BridgeData {
  return {
    ...{ past: historyPast, diffs: [], inbox: { state: "signed-out" }, waiting: [] },
    said: { "1": [{ ...cartHello(now, false), subagents: [] }] },
    sessions: NAMES.map((title, i) => ({ id: `${i + 1}`, title, cwd, state: "running", startedAt: now })),
    ...more,
  };
}

/** Review of the first, whose two files have changed since it was opened. */
export const newerFiles = (now: number) => side(now, { diffs: [VAT, MAIL], newer: 2 });

const own: SessionDiff = { ...VAT, editors: { self: true, others: [] } };
const theirs: SessionDiff = { ...MAIL, editors: { self: false, others: ["Refund emails"] } };
export const sharedFolder = (now: number) => side(now, { diffs: [own, theirs] });

export const deletedFile = (now: number) => side(now, { diffs: [GONE] });

/** The second switched the branch and has a subagent at work; the third's folder is in the middle of a rebase. */
export function switchedBranch(now: number): BridgeData {
  const branch = { name: "refund-emails", pushed: false };
  const at = now - 2 * MIN - 5_000;
  const helped = cartHello(now, false);
  const [first, second, third] = NAMES.map((title, i) => ({
    ...{ id: `${i + 1}`, title, cwd, state: "running" as const, startedAt: now },
  }));
  if (!first || !second || !third) throw new Error("There are three sessions");
  return side(now, {
    said: {
      "1": [{ ...cartHello(now, false), subagents: [] }],
      "2": [
        {
          ...helped,
          subagents: helped.subagents.map((a) => ({
            ...a,
            status: "running",
            startedAt: now - 4 * MIN,
            endedAt: null,
          })),
        },
      ],
    },
    sessions: [
      { ...first, branch, switched: { from: "main", to: branch.name, at, by: "Refund emails" } },
      { ...second, branch },
      { ...third, cwd: "/Users/me/work/shop-web-hooks", branch: { name: "main", pushed: true, rebasing: true } },
    ],
  });
}

const command = (id: number, detail: string, now: number): Waiting => ({
  sessionId: `${id}`,
  since: now - id * MIN,
  card: { id: `a${id}`, kind: "approval", tool: "Bash", detail, rule: null },
});
const allowed = (minutes: number, sessionName: string, ran: string, now: number): PastAsk => ({
  ...{ id: ran, kind: "approval", asked: "Approve Bash?", command: ran, outcome: "approved", said: "Allow" },
  ...{ sessionName, cwd, claudeSession: ran, since: now - (minutes + 1) * MIN, at: now - minutes * MIN },
});

/** Needs you with three commands that wait, and two that were allowed. */
export const commandsWait = (now: number) =>
  side(now, {
    waiting: [
      command(1, "npm test", now),
      command(2, "npm run migrate -- --env staging", now),
      command(3, "git push origin retry-webhooks", now),
    ],
    earlier: [allowed(3, "Refund emails", "npm run seed", now), allowed(9, "Retry failed webhooks", "rm -r dist", now)],
  });

/** History with three worktrees that are still there. */
export const keptWorktrees = (now: number) =>
  side(now, {
    keptWorktrees: Object.fromEntries(
      ["2 files not committed", null, "3 commits not pushed", "node (4123) still runs in it"].flatMap((why, i) => {
        const id = historyPast[i]?.sessionId;
        return why && id ? [[id, why]] : [];
      }),
    ),
  });
