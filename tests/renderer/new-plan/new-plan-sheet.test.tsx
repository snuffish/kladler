// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PhaseEnding } from "../../../src/main/plans/saved-plans.js";
import { NewPlanSheet } from "../../../src/renderer/new-plan/NewPlanSheet.js";

afterEach(cleanup);

const FILE = "/work/shop-web/docs/plans/checkout-rewrite.md";

type Props = Parameters<typeof NewPlanSheet>[0];
/** The sheet as it opens, on the goal. */
async function goalStep(over: Partial<Props> = {}) {
  const props = {
    ...{ mac: true, folder: "shop-web", picks: { model: null, mode: null }, defaultModel: "Opus 5.5 · high" },
    from: null,
    goal: "",
    draftFrom: vi.fn<Props["draftFrom"]>(async () => null),
    change: vi.fn<Props["change"]>(async () => null),
    cancelDraft: vi.fn(),
    ending: vi.fn(async (): Promise<PhaseEnding> => ({ phaseEnd: "auto", git: true })),
    save: vi.fn<Props["save"]>(async () => FILE),
    onSaved: vi.fn(),
    start: vi.fn<Props["start"]>(async () => undefined),
    onClose: vi.fn(),
    ...over,
  };
  render(<NewPlanSheet {...props} />);
  await act(async () => undefined);
  return props;
}
/** The sheet once you go on to write the plan yourself. */
async function sheet(over: Partial<Props> = {}) {
  const props = await goalStep(over);
  fireEvent.click(button(/^Write it myself/));
  return props;
}
const line = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
const type = (name: string, value: string) => fireEvent.change(line(name), { target: { value } });
const button = (name: RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
/** A key where the focus is, as the user presses it. */
const press = (key: string, more: object = {}) =>
  act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more }));
const focused = () => document.activeElement?.getAttribute("aria-label");
const lines = () => screen.getAllByRole<HTMLTextAreaElement>("textbox").map((t) => t.value);

describe("NewPlanSheet", () => {
  it("writes a plan by keyboard and starts phase 1 of it once, with the picks", async () => {
    const props = await sheet({ picks: { model: "sonnet", mode: null } });
    expect(button(/^Start phase 1/).disabled).toBe(true);
    act(() => line("Plan name").focus());
    type("Plan name", "Checkout rewrite");
    await press("Enter");
    expect(focused()).toBe("Phase 1");
    type("Phase 1", "Map the cart");
    await press("Enter");
    type("Phase 1, step 1", "List");
    await press("Enter");
    expect(focused()).toBe("Phase 1, step 2");
    await press("Enter", { altKey: true });
    expect(focused()).toBe("Phase 2");
    type("Phase 2", "Pay");
    await press("ArrowUp", { altKey: true });
    expect(focused()).toBe("Phase 1");
    expect(lines()).toEqual(["Checkout rewrite", "Pay", "", "Map the cart", "List", ""]);
    fireEvent.change(screen.getByRole("combobox", { name: "Mode" }), { target: { value: "plan" } });
    fireEvent.keyDown(line("Phase 1"), { key: "Enter", metaKey: true });
    fireEvent.keyDown(line("Phase 1"), { key: "Enter", metaKey: true });
    await act(async () => undefined);
    const phases = [
      { name: "Pay", steps: [] },
      { name: "Map the cart", steps: ["List"] },
    ];
    expect(vi.mocked(props.save).mock.calls).toEqual([[{ name: "Checkout rewrite", goal: null, phases }, null]]);
    expect(vi.mocked(props.start).mock.calls).toEqual([[FILE, { model: "sonnet", mode: "plan" }, "new", true]]);
    expect(screen.queryByRole("radiogroup", { name: "Run in" })).toBeNull();
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("runs phase 1 in the session it was opened from, and asks for a model and mode only for a new one", async () => {
    const props = await sheet({ from: { context: { percent: 41.3 }, whyNot: null, where: "this" } });
    const picks = () => screen.queryByRole("combobox", { name: "Model" });
    expect(screen.getByRole("radio", { name: /^This session/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Context is 41% full\.$/)).toBeTruthy();
    expect(picks()).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^A new session/ }));
    expect(picks()).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /^This session/ }));
    type("Plan name", "Checkout rewrite");
    type("Phase 1", "Map the cart");
    await act(async () => button(/^Start phase 1/).click());
    expect(props.start).toHaveBeenCalledExactlyOnceWith(FILE, { model: null, mode: null }, "this", true);
  });

  it("starts a new session when the one it was opened from can't run the phase", async () => {
    const props = await sheet({ from: { context: null, whyNot: "It isn't running.", where: "this" } });
    expect(screen.getByText("It isn't running.")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Model" })).toBeTruthy();
    type("Plan name", "Checkout rewrite");
    type("Phase 1", "Map the cart");
    fireEvent.click(screen.getByRole("radio", { name: /^Leave uncommitted/ }));
    await act(async () => button(/^Start phase 1/).click());
    expect(props.start).toHaveBeenCalledExactlyOnceWith(FILE, { model: null, mode: null }, "new", false);
  });

  it("takes an empty step out with ⌫, but not while the key is held down", async () => {
    await sheet();
    type("Phase 1, step 1", "List");
    type("Phase 1, step 2", "Write");
    type("Phase 1, step 2", "");
    act(() => line("Phase 1, step 2").focus());
    await press("Backspace", { repeat: true });
    expect(focused()).toBe("Phase 1, step 2");
    await press("Backspace");
    expect(focused()).toBe("Phase 1, step 1");
  });

  it("keeps the focus in the sheet while a press on Start phase 1 starts it", async () => {
    await sheet({ start: () => new Promise(() => undefined) });
    type("Plan name", "Checkout rewrite");
    type("Phase 1", "Map the cart");
    button(/^Start phase 1/).focus();
    await act(async () => button(/^Start phase 1/).click());
    expect(document.activeElement?.className).toBe("kd-handoff-main");
  });

  it("saves only with ⌘S, says where, and starts nothing", async () => {
    const props = await sheet();
    type("Plan name", "Checkout rewrite");
    expect(screen.getByText("docs/plans/checkout-rewrite.md · git-ignored")).toBeTruthy();
    fireEvent.keyDown(line("Plan name"), { key: "s", metaKey: true });
    expect(props.save).not.toHaveBeenCalled();
    type("Phase 1", "Map the cart");
    await act(async () => void fireEvent.keyDown(line("Phase 1"), { key: "s", metaKey: true }));
    expect(props.onSaved).toHaveBeenCalledWith("Saved the plan to docs/plans/checkout-rewrite.md");
    expect(props.start).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("stays open when phase 1 doesn't start, and saves over the same file the next time", async () => {
    const props = await sheet({ start: vi.fn(async () => Promise.reject(new Error("vc exited"))) });
    type("Plan name", "Checkout rewrite");
    type("Phase 1", "Map the cart");
    await act(async () => button(/^Start phase 1/).click());
    expect(screen.getByRole("alert").textContent).toBe("The plan is saved, but phase 1 didn't start: vc exited");
    await act(async () => button(/^Start phase 1/).click());
    expect(vi.mocked(props.save).mock.calls.map(([, file]) => file)).toEqual([null, FILE]);
    // Nothing written since it was saved, so nothing to ask about.
    fireEvent.click(button(/^Cancel/));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("closes a blank plan at once, and asks before it discards what is written", async () => {
    const props = await sheet();
    fireEvent.click(button(/^Cancel/));
    expect(props.onClose).toHaveBeenCalledOnce();
    type("Phase 1", "Map the cart");
    await press("Escape");
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(document.activeElement?.textContent).toBe("Keep writingEsc");
    await press("Escape");
    expect(focused()).toBe("Phase 1");
    expect(line("Phase 1").value).toBe("Map the cart");
    fireEvent.click(button(/^Cancel/));
    fireEvent.click(button(/^Discard/));
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(props.save).not.toHaveBeenCalled();
  });

  it.each([
    ["auto", true, /next phase starts on its own/],
    ["ask", true, /handoff sheet opens/],
    ["off", true, /shows a Phase done card/],
    ["auto", false, /shop-web isn't in a git repository/],
  ] as const)("says what follows a phase with %s, in git: %s", async (phaseEnd, git, says) => {
    await sheet({ ending: async () => ({ phaseEnd, git }) });
    expect(screen.getByText(says)).toBeTruthy();
    expect(screen.queryByText(/git-ignored/) !== null).toBe(git);
  });

  it("reads what follows a phase again when the window has the focus back", async () => {
    let phaseEnd: PhaseEnding["phaseEnd"] = "auto";
    await sheet({ ending: async () => ({ phaseEnd, git: true }) });
    phaseEnd = "off";
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(screen.getByText(/shows a Phase done card/)).toBeTruthy();
  });
});

describe("NewPlanSheet from a goal", () => {
  const GOAL = "Rewrite the checkout as one page";
  const PLAN = { name: "Checkout rewrite", goal: "main's own", phases: [{ name: "Map the cart", steps: ["List"] }] };
  const box = () => line("What should be done at the end?");
  /** A draft that answers when the test says so. */
  function held() {
    const asks: { resolve: (plan: typeof PLAN | null) => void; reject: (err: Error) => void }[] = [];
    const draftFrom = vi.fn<Props["draftFrom"]>(() => new Promise((resolve, reject) => asks.push({ resolve, reject })));
    const answer = (what: typeof PLAN | null | Error) =>
      act(async () => {
        const ask = asks.shift();
        if (what instanceof Error) ask?.reject(what);
        else ask?.resolve(what);
      });
    return { draftFrom, answer };
  }

  it("opens on home's text, and drafts a plan to edit with ⌘↵", async () => {
    const { draftFrom, answer } = held();
    const props = await goalStep({ goal: GOAL, draftFrom });
    expect(document.activeElement).toBe(box());
    expect(box().selectionStart).toBe(GOAL.length);
    fireEvent.change(box(), { target: { value: `${GOAL}, in Dutch\n` } });
    await press("Enter", { metaKey: true });
    expect(draftFrom.mock.calls).toEqual([[`${GOAL}, in Dutch`]]);
    expect(document.activeElement?.className).toBe("kd-handoff-main");
    expect(screen.getByText("Drafting the phases…").getAttribute("role")).toBe("status");
    await answer(PLAN);
    expect(focused()).toBe("Plan name");
    expect(lines()).toEqual(["Checkout rewrite", "Map the cart", "List", "", ""]);
    expect(
      screen.getByText("Claude read shop-web and drafted this. Edit anything; nothing runs until you start it."),
    ).toBeTruthy();
    // The plan keeps your words, not what main made of them.
    await press("s", { metaKey: true });
    expect(vi.mocked(props.save).mock.calls[0]?.[0]).toEqual({ ...PLAN, goal: `${GOAL}, in Dutch` });
    expect(props.cancelDraft).not.toHaveBeenCalled();
  });

  it("doesn't draft from nothing", async () => {
    const props = await goalStep({ goal: " " });
    expect(button(/^Draft the phases/).disabled).toBe(true);
    await press("Enter", { metaKey: true });
    expect(props.draftFrom).not.toHaveBeenCalled();
  });

  it("says the time Claude has taken outside the status, so it isn't read again each second", async () => {
    vi.useFakeTimers();
    try {
      await goalStep({ goal: GOAL, draftFrom: held().draftFrom });
      await press("Enter", { metaKey: true });
      act(() => void vi.advanceTimersByTime(24_000));
      expect(screen.getByText("24s").closest("[role=status]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["Esc", () => press("Escape")],
    ["Cancel", async () => void fireEvent.click(button(/^Cancel/))],
  ])("stops Claude with %s and goes back to the goal, and a late answer changes nothing", async (_key, cancel) => {
    const { draftFrom, answer } = held();
    const props = await goalStep({ goal: GOAL, draftFrom });
    await press("Enter", { metaKey: true });
    await cancel();
    expect(props.cancelDraft).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe(GOAL);
    await answer(PLAN);
    expect(box().value).toBe(GOAL);
    // Home still has the goal, so nothing to ask.
    await press("Escape");
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("goes back to the goal when main stopped the draft itself", async () => {
    const { draftFrom, answer } = held();
    const props = await goalStep({ goal: GOAL, draftFrom });
    await press("Enter", { metaKey: true });
    await answer(null);
    expect(document.activeElement).toBe(box());
    expect(props.cancelDraft).not.toHaveBeenCalled();
  });

  it("stops Claude when the sheet goes, and only while it drafts", async () => {
    const props = await goalStep({ goal: GOAL, draftFrom: held().draftFrom });
    await press("Enter", { metaKey: true });
    cleanup();
    expect(props.cancelDraft).toHaveBeenCalledOnce();
    const idle = await goalStep({ goal: GOAL });
    cleanup();
    expect(idle.cancelDraft).not.toHaveBeenCalled();
  });

  it("keeps the goal when a draft fails, says why, and tries again", async () => {
    const { draftFrom, answer } = held();
    await goalStep({ goal: GOAL, draftFrom });
    await press("Enter", { metaKey: true });
    const why = "it took longer than 5 minutes and was stopped";
    await answer(new Error(`Error invoking remote method 'plan:draft': Error: ${why}`));
    expect(screen.getByRole("alert").textContent).toBe(`Claude couldn't draft the plan: ${why}.`);
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe(GOAL);
    fireEvent.click(button(/^Try again/));
    expect(screen.queryByRole("alert")).toBeNull();
    await answer(PLAN);
    expect(line("Plan name").value).toBe("Checkout rewrite");
  });

  it("goes on to an empty plan with Write it myself, which stops Claude and keeps the goal", async () => {
    const props = await goalStep({ goal: GOAL, draftFrom: held().draftFrom });
    await press("Enter", { metaKey: true });
    fireEvent.click(button(/^Write it myself/));
    expect(props.cancelDraft).toHaveBeenCalledOnce();
    expect(focused()).toBe("Plan name");
    expect(line("Or tell Claude what the plan is for").value).toBe(GOAL);
    type("Plan name", "Checkout");
    type("Phase 1", "Map");
    await press("s", { metaKey: true });
    const phases = [{ name: "Map", steps: [] }];
    expect(vi.mocked(props.save).mock.calls[0]?.[0]).toEqual({ name: "Checkout", goal: GOAL, phases });
  });

  it("moves the caret to the plan's name each time a plan opens", async () => {
    const { draftFrom, answer } = held();
    await goalStep({ goal: GOAL, draftFrom });
    fireEvent.click(button(/^Write it myself/));
    fireEvent.click(button(/^Draft it/));
    await answer(new Error("vc exited"));
    fireEvent.click(button(/^Write it myself/));
    expect(focused()).toBe("Plan name");
    fireEvent.click(button(/^Draft it/));
    await answer(PLAN);
    expect(focused()).toBe("Plan name");
  });

  it("asks before a goal is discarded with the plan, though its line was cleared, until it is saved", async () => {
    const start = async () => Promise.reject(new Error("vc exited"));
    const props = await goalStep({ start });
    fireEvent.change(box(), { target: { value: GOAL } });
    fireEvent.click(button(/^Write it myself/));
    type("Or tell Claude what the plan is for", "");
    await press("Escape");
    expect(props.onClose).not.toHaveBeenCalled();
    await press("Escape");
    type("Plan name", "Checkout");
    type("Phase 1", "Map");
    await press("Enter", { metaKey: true });
    fireEvent.click(button(/^Cancel/));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("asks before a goal you wrote here is discarded, and goes back to it", async () => {
    const props = await goalStep();
    fireEvent.change(box(), { target: { value: GOAL } });
    await press("Escape");
    expect(props.onClose).not.toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe("Keep writingEsc");
    await press("Escape");
    expect(document.activeElement).toBe(box());
  });

  it("drafts from the line under your own plan with ↵, and asks before it replaces one with text", async () => {
    const { draftFrom, answer } = held();
    const props = await sheet({ draftFrom });
    const ASK = "Or tell Claude what the plan is for";
    expect(button(/^Draft it/).disabled).toBe(true);
    type("Phase 1", "My own phase");
    type(ASK, GOAL);
    act(() => line(ASK).focus());
    await press("Enter");
    expect(draftFrom).not.toHaveBeenCalled();
    await press("Escape");
    expect(focused()).toBe("Phase 1");
    fireEvent.click(button(/^Draft it/));
    fireEvent.click(button(/^Replace it/));
    expect(draftFrom.mock.calls).toEqual([[GOAL]]);
    // Stopped, it is your plan again.
    await press("Escape");
    expect(props.cancelDraft).toHaveBeenCalledOnce();
    expect(focused()).toBe("Phase 1");
    expect(lines()).toEqual(["", "My own phase", "", GOAL]);
    type("Phase 1", "");
    act(() => line(ASK).focus());
    await press("Enter");
    // The first is the stopped draft's, come late.
    await answer({ ...PLAN, name: "Late" });
    await answer(PLAN);
    expect(line("Plan name").value).toBe("Checkout rewrite");
    expect(screen.queryByRole("textbox", { name: ASK })).toBeNull();
  });
});

describe("NewPlanSheet changing Claude's plan", () => {
  const ASK = "Ask Claude to change it, such as “split phase 2”";
  const map = { name: "Map the cart", steps: ["List"] };
  const pay = { name: "Payment service", steps: ["Move", "Retry"] };
  const before = { name: "Checkout rewrite", goal: "One page", phases: [map, pay] };
  const move = { name: "Move the charge", steps: ["Move"] };
  const retry = { name: "Payment service", steps: ["Retry"] };
  const did = "Claude split phase 2 into two and kept the rest.";
  const after = { plan: { ...before, phases: [map, move, retry] }, did };
  type Answer = Awaited<ReturnType<Props["change"]>>;

  /** Claude's plan, with `asked` sent; `answer` ends the change. */
  async function asked(over: Partial<Props> = {}) {
    let end = { resolve: (_: Answer) => {}, reject: (_: Error) => {} };
    const change = vi.fn<Props["change"]>(() => new Promise((resolve, reject) => (end = { resolve, reject })));
    const props = await goalStep({ goal: "One page", draftFrom: async () => before, change, ...over });
    await press("Enter", { metaKey: true });
    const ask = async () => {
      type(ASK, " Split phase 2 ");
      act(() => line(ASK).focus());
      await press("Enter");
    };
    await ask();
    const answer = (what: Answer | Error) =>
      act(async () => (what instanceof Error ? end.reject(what) : end.resolve(what)));
    return { ...props, change, ask, answer };
  }
  const marks = () => [...document.querySelectorAll(".kd-newplan-mark")].map((m) => m.textContent);

  it("keeps the plan from being edited, saved or started meanwhile, then marks what changed", async () => {
    const { answer, change, save } = await asked();
    expect(change.mock.calls).toEqual([[before, "Split phase 2"]]);
    expect(screen.getByText("Changing the plan…").getAttribute("role")).toBe("status");
    expect(screen.getAllByRole<HTMLTextAreaElement>("textbox").every((t) => t.readOnly)).toBe(true);
    for (const name of [/^Save only/, /^Start phase 1/, /^Change it/, /^Add a phase/])
      expect(button(name).disabled).toBe(true);
    await press("s", { metaKey: true });
    await press("Enter", { metaKey: true });
    await press("Enter", { altKey: true });
    await press("Enter");
    expect(save).not.toHaveBeenCalled();
    expect(change).toHaveBeenCalledOnce();
    await answer(after);
    expect(lines()).toEqual([
      ...["Checkout rewrite", "Map the cart", "List", "Move the charge", "Move", "Payment service", "Retry"],
      "",
    ]);
    expect(marks()).toEqual(["New", "Changed"]);
    expect(screen.getByText(did).getAttribute("role")).toBe("status");
    // Ready for the next change.
    expect(focused()).toBe(ASK);
    expect(line("Phase 1").readOnly).toBe(false);
  });

  it("keeps the focus in the sheet when Change it is clicked", async () => {
    const { answer, change } = await asked();
    await answer(null);
    button(/^Change it/).focus();
    await act(async () => button(/^Change it/).click());
    expect(change).toHaveBeenCalledTimes(2);
    expect(focused()).toBe(ASK);
  });

  it("undoes the change, back to the plan as it was", async () => {
    const { answer, save } = await asked();
    await answer(after);
    fireEvent.click(button(/^Undo the change/));
    expect(screen.queryByText(did)).toBeNull();
    expect(marks()).toEqual([]);
    expect(focused()).toBe(ASK);
    await press("s", { metaKey: true });
    expect(vi.mocked(save).mock.calls[0]?.[0]).toEqual(before);
  });

  it("takes the mark off a phase you edit, keeps it on one you move, and asks before undoing takes your edits", async () => {
    const { answer, save } = await asked();
    await answer(after);
    type("Phase 2", "Move the card charge");
    expect(marks()).toEqual(["Changed"]);
    act(() => line("Phase 3").focus());
    await press("ArrowUp", { altKey: true });
    expect(line("Phase 2").value).toBe("Payment service");
    expect(marks()).toEqual(["Changed"]);
    fireEvent.click(button(/^Undo the change/));
    expect(screen.getByRole("alert").textContent).toBe("Undo the change? What you wrote since goes too.");
    await press("Escape");
    expect(line("Phase 3").value).toBe("Move the card charge");
    fireEvent.click(button(/^Undo the change/));
    fireEvent.click(button(/^Undo it/));
    await press("s", { metaKey: true });
    expect(vi.mocked(save).mock.calls[0]?.[0]).toEqual(before);
  });

  it("leaves the plan and what you asked as they were when a change fails, or is stopped", async () => {
    const { answer, ask, cancelDraft, onClose } = await asked();
    const plan = ["Checkout rewrite", "Map the cart", "List", "Payment service", "Move", "Retry", " Split phase 2 "];
    await answer(new Error("Error invoking remote method 'plan:change': Error: it has no phases"));
    expect(screen.getByRole("alert").textContent).toBe("Claude couldn't change the plan: it has no phases.");
    expect(lines()).toEqual(plan);
    await ask();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(button(/^Cancel/));
    expect(cancelDraft).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    expect(focused()).toBe(ASK);
    await answer(after);
    expect(lines()).toEqual(plan);
    expect(line("Phase 1").readOnly).toBe(false);
  });
});
