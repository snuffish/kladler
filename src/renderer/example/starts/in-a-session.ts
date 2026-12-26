// What the demonstrations of the group In a session start from: Cart total rounding, a session with two short turns and
// a long one, and two others beside it.

import type { Card, ModelOption, SubagentInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { SessionInfo } from "../../../main/sessions/sessions.js";
import type { MoonVaneBridge } from "../../../shared/ipc.js";
import type { BridgeData } from "../bridge.js";
import { cartHello, endedHello, scrolledHello } from "../cart.js";
import { FOLDER, hello, start as three } from "../demo-data.js";
import { type Chunk, came, playedSession, writes } from "../played-session.js";
import { list, queue, type Start, say } from "../start.js";

const now = Date.now();
const MIN = 60_000;
/** Cart total rounding. */
const CART = "1";
const CONVERSATION = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a60";

const model = (value: string, displayName: string): ModelOption => ({
  ...{ value, displayName, description: "", resolvedModel: null },
  efforts: ["low", "medium", "high"],
});
const settings = {
  ...{ model: null, effort: "high", mode: "default", readOnly: false },
  models: [model("default", "Opus 5.5"), model("sonnet", "Sonnet 5"), model("haiku", "Haiku 4.5")],
};
const commands = [
  { name: "compact", description: "Sum up the conversation to free context", argumentHint: "[what to keep]" },
  { name: "review", description: "Review the changes in this folder", argumentHint: "" },
  { name: "release-notes", description: "Write the release notes, a skill of shop-web", argumentHint: "[version]" },
  { name: "init", description: "Write a CLAUDE.md for this folder", argumentHint: "" },
];

/** The cart's conversation with all a session says of itself as the window connects to it. */
const cart = <T extends object>(conversation: T, tokens = 210_000) => ({
  ...hello(FOLDER, "", tokens),
  ...conversation,
  context: { cwd: FOLDER, forkOf: null, sessionId: CONVERSATION },
  ...{ settings, commands },
});
const usage = (tokens: number) => ({ type: "usage", usage: hello(FOLDER, "", tokens).usage });

const others = three.sessions.slice(1);
const row = (rest: Partial<SessionInfo> = {}): SessionInfo => ({
  ...{ id: CART, title: "Cart total rounding", cwd: FOLDER, state: "running", startedAt: now - 80 * MIN },
  ...rest,
});
const withCart = (says: object, info: SessionInfo = row()): BridgeData => ({
  ...three,
  sessions: [info, ...others],
  said: { ...three.said, [CART]: [says] },
});

/** Claude is done with the last turn, or four minutes into it. */
const done = () => cart(cartHello(now, false));
const working = () => cart(cartHello(now, true));

/** What main does with the row of a session, as the user asks for it. */
const keepsRows = (bridge: MoonVaneBridge) => {
  let rows = [row(), ...others];
  const change = (id: string, to: (was: SessionInfo) => SessionInfo[]) => {
    rows = rows.flatMap((s) => (s.id === id ? to(s) : [s]));
    list(rows);
  };
  bridge.rename = async (id, title) => change(id, (was) => [{ ...was, title }]);
  bridge.markDone = async (id, on) =>
    change(id, ({ done: _done, checked: _checked, ...was }) => [
      { ...was, ...(on && { done: true, checked: { tests: "passed", count: 212 } }) },
    ]);
  bridge.archive = async (id) => {
    change(id, () => []);
    return null;
  };
};

const answersWith = (messages: readonly UIMessage[], ...chunks: Chunk[]) => {
  const session = playedSession(CART, messages);
  return { "Claude answers": () => session.answers(chunks, () => session.ends()) };
};

const push: Card = {
  id: "push",
  kind: "approval",
  tool: "Bash",
  detail: "git push -u origin cart-rounding",
  rule: null,
};

const agent = (id: string, description: string, rest: Partial<SubagentInfo>): SubagentInfo => ({
  ...{ id, toolUseId: null, parentId: null, description, agentType: "Explore", prompt: null, status: "running" },
  ...{ background: true, startedAt: now - 64_000, endedAt: null, tokens: 18_400, toolUses: 9 },
  ...{ summary: null, result: null, steps: [], droppedSteps: 0 },
  ...rest,
});
const refunds = agent("refunds", "Check that refunds use the shared lines", {
  steps: [
    { kind: "tool", id: "s1", name: "Grep", detail: "splitVat", status: "done" },
    { kind: "text", text: "Refunds read the lines from the order, so they follow the new rounding." },
    { kind: "tool", id: "s2", name: "Read", detail: "refund.ts", status: "running" },
  ],
});

/** A picture of the receipt, as a screenshot would be pasted. */
function receiptPicture(): File {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("This browser can't draw the picture to paste");
  g.fillStyle = "white";
  g.fillRect(0, 0, 640, 360);
  g.fillStyle = "black";
  g.font = "600 28px sans-serif";
  g.fillText("Receipt, order 10482", 40, 60);
  g.font = "22px sans-serif";
  for (const [i, [what, price]] of [
    ["Coffee beans, 1 kg", "149.00"],
    ["Dripper", "74.42"],
    ["VAT", "55.86"],
    ["Total", "279.29"],
  ].entries()) {
    g.fillText(what ?? "", 40, 130 + i * 52);
    g.fillText(price ?? "", 500, 130 + i * 52);
  }
  // Not `toBlob`, which waits until the page has nothing else to do.
  const [, png = ""] = canvas.toDataURL("image/png").split(",");
  return new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], "receipt.png", { type: "image/png" });
}

/** The user's hand on the picture: an arrow to the total. */
function drawArrow(): void {
  const picture = document.querySelector(".kd-image-viewer-img");
  if (!picture) throw new Error("No picture is open to draw on");
  const { x, y, width, height } = picture.getBoundingClientRect();
  const at = (type: string, right: number, down: number) =>
    picture.dispatchEvent(
      new PointerEvent(type, {
        ...{ bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: "mouse" },
        ...{ buttons: type === "pointerup" ? 0 : 1, clientX: x + width * right, clientY: y + height * down },
      }),
    );
  at("pointerdown", 0.45, 0.45);
  at("pointermove", 0.6, 0.65);
  at("pointermove", 0.76, 0.78);
  at("pointerup", 0.76, 0.78);
}

export const starts: Record<string, () => Start> = {
  "Claude is done": () => {
    const says = done();
    return {
      data: withCart(says),
      happens: {
        ...answersWith(
          says.messages,
          ...writes("m9", "Yes. The refund email reads the same lines, so its VAT adds up too."),
        ),
        "The command has run": () =>
          playedSession(CART, says.messages).ran({
            ...{
              command: "git status --short",
              output: " M src/cart/total.ts\n M src/cart/vat.ts\n M src/mail/email.tsx",
            },
            ...{ exitCode: 0, timedOut: false },
          }),
        "The file picker answers": () => {
          const picked = new DataTransfer();
          picked.items.add(new File(["order,lines,vat\n10482,3,55.86\n"], "orders.csv", { type: "text/csv" }));
          const picker = document.querySelector<HTMLInputElement>('input[aria-label="Files to attach"]');
          if (!picker) throw new Error("There is no file picker to answer for");
          picker.files = picked.files;
          picker.dispatchEvent(new Event("change", { bubbles: true }));
        },
        "You paste a picture": () => {
          const clipboardData = new DataTransfer();
          clipboardData.items.add(receiptPicture());
          document.activeElement?.dispatchEvent(
            new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }),
          );
        },
        "You draw an arrow": drawArrow,
        "The session goes back": () => {
          const at = says.messages.findIndex((m) => m.id === "u3");
          say(CART, { ...says, threadId: "cart-2", messages: says.messages.slice(0, at), subagents: [] });
        },
        "The session takes the model": () =>
          say(CART, { type: "session-settings", settings: { ...settings, model: "sonnet" } }),
        "The session takes the mode": () =>
          say(CART, { type: "session-settings", settings: { ...settings, model: "sonnet", mode: "acceptEdits" } }),
        "Claude Code sums it up": () => {
          const session = playedSession(CART, says.messages);
          session.answers([], () => {
            say(CART, usage(24_000));
            session.ends();
          });
        },
        "Claude reads a lot": () => say(CART, usage(780_000)),
      },
      answers: (bridge) => {
        keepsRows(bridge);
        bridge.filePath = (file) => `${FOLDER}/exports/${file.name}`;
        // The example can't reach your clipboard, and shouldn't.
        navigator.clipboard.writeText = async () => undefined;
      },
    };
  },
  "Claude works": () => {
    const says = working();
    const session = playedSession(CART, says.messages);
    const end = (status: "stopped" | "completed") => {
      for (const s of says.subagents) say(CART, { type: "subagent", subagent: { ...s, status, endedAt: Date.now() } });
    };
    return {
      data: withCart(says),
      happens: {
        "Claude reads it": () =>
          session.hears(writes("m9", "I'll keep the refund test as it is and add one for discounts beside it.")),
        "The turn ends": () => session.ends("stopped"),
        "Claude asks": () => {
          say(CART, { type: "card", card: push });
          queue([{ sessionId: CART, since: Date.now(), card: push }]);
        },
        "Claude goes on": () => {
          say(CART, { type: "card-closed", id: push.id });
          queue([]);
          session.goesOn(writes("m9", "The branch is pushed. I'll open the pull request once the tests are done."));
        },
        "It has stopped": () => end("stopped"),
        "The session is done": () => {
          session.goesOn(
            [
              came("cart-running", " Tests  61 passed (61)"),
              ...writes("m9", "All of it is in and pushed, and the tests pass."),
            ],
            () => {
              end("completed");
              session.ends();
              const checked = { tests: "passed", count: 61 } as const;
              list([
                row({ done: true, doneByClaude: Date.now(), checked, workLeft: { files: 0, commits: 0 } }),
                ...others,
              ]);
            },
          );
        },
      },
    };
  },
  "a day of turns": () => {
    const long = scrolledHello(now, true);
    // With today's two short turns too, the last one starts below what a window shows from the top.
    const today = cartHello(now, true).messages.slice(0, 4);
    const says = cart({ ...long, messages: [...long.messages.slice(0, -2), ...today, ...long.messages.slice(-2)] });
    const session = playedSession(CART, says.messages);
    return {
      data: withCart(says),
      happens: {
        // Once the log has got to the turn you opened.
        "The turn ends": () =>
          setTimeout(() => {
            const answer = "The order total is now rounded once, and the receipt lines add up to it.";
            session.goesOn(writes("m9", answer), () => session.ends());
          }, 600),
      },
    };
  },
  "two subagents": () => {
    const says = working();
    return {
      data: withCart({ ...says, subagents: [...says.subagents, refunds] }),
      happens: {
        "It has stopped": () =>
          say(CART, { type: "subagent", subagent: { ...refunds, status: "stopped", endedAt: Date.now() } }),
      },
    };
  },
  "an error ended the turn": () => {
    const says = cart(endedHello(now, "error"));
    const data = withCart(says);
    return {
      data,
      happens: {
        "Claude Code ends": () => {
          say(CART, { type: "stopped", resumable: false });
          const workLeft = { files: 5, commits: 0 };
          list([
            row({ stoppedAt: Date.now(), gone: true, error: "Claude Code ran out of memory.", workLeft }),
            ...others,
          ]);
        },
      },
      answers: (bridge) => {
        bridge.restart = async () => {
          list([row({ state: "starting" }), ...others]);
          setTimeout(() => list([row({ startedAt: Date.now() }), ...others]), 300);
        };
      },
    };
  },
};
