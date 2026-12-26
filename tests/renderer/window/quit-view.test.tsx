// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionClient, type SessionClientSnapshot } from "../../../src/renderer/session/session-client.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import { cutWords, QuitView } from "../../../src/renderer/window/QuitView.js";
import type { Quitting } from "../../../src/shared/quitting.js";
import "../../helpers/setup-ui-sdk.js";

const answer = vi.fn(async () => undefined);
beforeEach(() => {
  answer.mockClear();
  vi.stubGlobal("moonvane", { quit: { answer } });
});
afterEach(cleanup);

const client = new SessionClient(() => ({ readyState: 0, send() {}, close() {} }) as never);
const sessions = ["Cart total", "Refund emails"].map((title, i) => ({
  info: { id: String(i + 1), cwd: "/work/shop", title },
})) as SessionSnapshot[];
const draw = (quitting: Quitting) =>
  render(<QuitView quitting={quitting} views={{ client: () => client }} sessions={sessions} notice={vi.fn()} />);
const two: Quitting = { phase: "asks", sessions: [{ id: "1" }, { id: "2", asks: true }] };

const snap = (state: object, queue = 0) =>
  ({
    ...client.getSnapshot(),
    state: { ...client.getSnapshot().state, ...state },
    queue: Array.from({ length: queue }, (_, i) => ({ id: `q${i}`, text: "Then", images: [] })),
  }) as SessionClientSnapshot;

it("names each session with what quitting cuts off there", async () => {
  draw(two);
  const dialog = await screen.findByRole("dialog", { name: "Quit while 2 sessions are busy?" });
  expect(dialog.textContent).toContain("Cart total");
  expect(dialog.textContent).toContain("Refund emailsWaits for your answer.");
});

it("says what a session does, what an Allow that hasn't left comes to, and that waiting messages become a draft", () => {
  expect(cutWords({}, snap({ busy: true }, 2))).toBe(
    "Starting. Your 2 messages that wait become a draft if you quit now.",
  );
  expect(cutWords({ allowed: { runs: "npm run migrate" }, asks: true }, snap({ busy: true }))).toBe(
    "You just allowed npm run migrate. It runs to its end if you wait, and not at all if you quit now.",
  );
  expect(cutWords({ allowed: { starts: 3 } }, snap({ busy: true }))).toContain("start 3 sessions. They start if you");
  expect(cutWords({}, snap({ busy: false, subagents: [{ status: "running" }] }))).toBe("A subagent works on.");
});

it.each([
  ["Enter", {}, "later"],
  ["q", { ctrlKey: true }, "now"],
  ["Escape", {}, "stay"],
])("answers on %s", (key, held, to) => {
  draw(two);
  fireEvent.keyDown(document.querySelector(".kd-sheet-body") as Element, { key, ...held });
  expect(answer).toHaveBeenCalledExactlyOnceWith(to);
});

it("says what it waits for once you let them finish, with a way back", () => {
  draw({ ...two, phase: "waits" });
  expect(screen.getByRole("status").textContent).toContain(
    "MoonVane quits when 2 sessions are done. Refund emails waits for your answer.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Don't quit" }));
  fireEvent.click(screen.getByRole("button", { name: "Quit now" }));
  expect(answer.mock.calls).toEqual([["stay"], ["now"]]);
});
