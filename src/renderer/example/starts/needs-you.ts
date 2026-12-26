// What the demonstrations of the group Needs you start from.

import type { PastAsk, Waiting } from "../../../shared/cards.js";
import type { BridgeData } from "../bridge.js";
import { cloudAsks } from "../cloud-data.js";
import { clockAt, decidedQuietly, proposesSessions } from "../coordinator-data.js";
import { FOLDER, hello, start, waiting } from "../demo-data.js";
import { failedBuild } from "../devops-data.js";
import { ITEMS } from "../item-data.js";
import { commented, pushed } from "../needs-you-data.js";
import { queue, type Start } from "../start.js";
import { discussions, THREADS } from "../thread-data.js";

const now = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const [question, approval] = waiting;
const only = (waits: Waiting | undefined): Waiting[] => (waits ? [waits] : []);

const past = (minutes: number, sessionName: string, asked: string, rest: Partial<PastAsk>): PastAsk => ({
  ...{ id: `past-${minutes}`, kind: "approval", asked, outcome: "approved", said: null, sessionName, cwd: FOLDER },
  claudeSession: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
  ...{ since: now - (minutes + 1) * MIN, at: now - minutes * MIN },
  ...rest,
});

/** What a session that has ended its turn says as the window connects to it: what it was asked, and its answer. */
const answered = (cwd: string, task: string, tokens: number, answer: string) => {
  const first = hello(cwd, task, tokens, false);
  const said = { id: "m1", role: "assistant", parts: [{ type: "text", content: answer }] };
  return [{ ...first, messages: [...first.messages, said] }];
};

const oneAsks: BridgeData = { ...start, waiting: only(question) };

export const starts: Record<string, () => Start> = {
  "one asks": () => ({
    data: oneAsks,
    happens: {
      "Refund emails asks": () => queue([...only(question), ...only(approval)]),
    },
  }),
  "asked in two chats": () => ({
    data: {
      ...start,
      sessions: start.sessions.map((s) => {
        if (s.id === "2") return { ...s, asked: { question: "Should the limit be a setting?", at: now - 34 * MIN } };
        if (s.id === "3")
          return { ...s, asked: { question: "Which account may I use as a test?", at: now - 2 * HOUR } };
        return s;
      }),
      waiting: only(approval),
      said: {
        ...start.said,
        "3": answered(
          "/Users/me/Projects/docs-site",
          "Take the docs screenshots again",
          64_000,
          "The pages behind the sign-in need an account. Which account may I use as a test?",
        ),
      },
    },
  }),
  "two mentions": () => ({
    data: { ...start, discussions: discussions(THREADS.slice(0, 2).reverse()), items: { 9012: ITEMS.item } },
  }),
  "a failed build": () => ({ data: { ...start, builds: failedBuild(now) } }),
  "a push": () => ({
    data: {
      ...start,
      sessions: [...pushed.slice(0, 1), ...start.sessions.slice(1)],
      said: {
        ...start.said,
        "1": answered(
          "/Users/me/pull-clones/shop/web",
          "Review !1482 Retry failed card payments",
          48_000,
          "Push 3 answers two of your four threads: the retry limit is a setting now, and the log no longer has the card number. The other two are as they were.",
        ),
      },
    },
  }),
  "new comments": () => ({ data: { ...start, comments: commented } }),
  "a cloud session asks": () => ({ data: cloudAsks, at: clockAt(9, 20) }),
  "a coordinator proposes": () => ({ data: proposesSessions(), at: clockAt(8, 41) }),
  "a coordinator decided": () => ({ data: decidedQuietly(), at: clockAt(12, 0) }),
  "a compact is held": () => ({
    data: { ...start, waiting: [{ sessionId: "1", since: now - MIN, card: { id: "compact", kind: "compact" } }] },
  }),
  "some have left": () => ({
    data: {
      ...oneAsks,
      earlier: [
        past(12, "Retry failed webhooks", "Which queue should failed webhooks go to?", {
          ...{ kind: "question", outcome: "answered", said: "The one refunds use" },
        }),
        past(40, "Refund emails", "Approve Bash?", { said: "Always", command: "npm run seed" }),
        past(95, "Docs screenshots", "Approve Edit?", { outcome: "denied", said: "Keep the old pictures for now" }),
      ],
    },
  }),
};
