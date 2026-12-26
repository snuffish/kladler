// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import type { HandoffOutline } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WrittenHandoff } from "../../../src/main/plans/handoffs.js";
import { AskPhase, askedText } from "../../../src/renderer/handoff/AskPhase.js";
import { HandoffBanner } from "../../../src/renderer/handoff/HandoffBanner.js";
import { HandoffSheet } from "../../../src/renderer/handoff/HandoffSheet.js";

afterEach(cleanup);

const written: WrittenHandoff = {
  title: "Checkout rewrite",
  from: 2,
  to: 3,
  outline: {
    goal: "Rewrite checkout as three steps.",
    done: "Payment service in src/payments/.",
    decisions: ["Idempotency key is made in the client."],
    didntWork: [],
    next: ["Cart summary component", "Payment step"],
    readFirst: ["docs/plan.md"],
    questions: [],
  },
  checks: {
    branch: "checkout/payments",
    commit: "a41c9e2",
    uncommitted: 2,
    tokens: 612_000,
    tests: { command: "npm test", result: "passed", count: 212, at: Date.now() - 60_000 },
    pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
  },
  file: "/work/shop-web/docs/handoffs/checkout-rewrite/2-to-3.md",
};

function sheet(pending: Promise<WrittenHandoff>, over: Partial<Parameters<typeof HandoffSheet>[0]> = {}) {
  const props = {
    mac: true,
    pending,
    readOnly: false,
    retry: vi.fn(),
    save: vi.fn(async (file: string, outline: HandoffOutline) => ({ ...written, file, outline })),
    onSaved: vi.fn(),
    defaultModel: "Opus 5.5 · high" as string | null,
    start: vi.fn(async () => ({ id: "4", message: "Go on from the handoff" })),
    onStarted: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
  render(<HandoffSheet {...props} />);
  return props;
}

describe("HandoffSheet", () => {
  it("shows Claude writing with the working spinner and the time so far, then the handoff and MoonVane's checks", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    let done: (h: WrittenHandoff) => void = () => undefined;
    sheet(new Promise((resolve) => (done = resolve)));
    expect(screen.getByRole("status").textContent).toBe("Writing the handoff…");
    expect(document.querySelector('.kd-working .kd-spark[data-spinner="working"]')).toBeTruthy();
    act(() => vi.advanceTimersByTime(65_000));
    expect(document.querySelector(".kd-working-time")?.textContent).toBe("1m 05s");
    vi.useRealTimers();
    expect(screen.getByRole("button", { name: /^Save only/ })).toHaveProperty("disabled", true);
    done(written);
    expect(await screen.findByText("docs/handoffs/checkout-rewrite/2-to-3.md · git-ignored")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Next steps" })).toHaveProperty(
      "value",
      "Cart summary component\nPayment step",
    );
    const checks = screen.getByRole("complementary", { name: "MoonVane checks and adds" });
    expect([...checks.querySelectorAll("dl > div")].map((r) => r.textContent)).toEqual([
      "Branchcheckout/payments",
      "Last commita41c9e2",
      "Uncommitted2 files",
      "Tests212 passed · 1m",
      "Pull request48 · open",
      "Phase 2 used612k tokens",
    ]);
  });

  it("doesn't say tests passed when their output doesn't say how they went", async () => {
    const tests = { command: "npm test | tail", result: "ran" as const, count: null, at: Date.now() - 60_000 };
    sheet(Promise.resolve({ ...written, checks: { ...written.checks, tests } }));
    const checks = await screen.findByRole("complementary", { name: "MoonVane checks and adds" });
    expect(checks.textContent).toContain("Testsran, result unknown · 1m");
  });

  it("saves the edits, not what Claude wrote, with ⌘S, and starts nothing", async () => {
    const props = sheet(Promise.resolve(written));
    const next = await screen.findByRole("textbox", { name: "Next steps" });
    fireEvent.change(next, { target: { value: "Cart summary component\n\n  Error states  " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Open questions" }), {
      target: { value: "Apple Pay in phase 3?" },
    });
    fireEvent.keyDown(next, { key: "s", metaKey: true });
    expect(props.save).toHaveBeenCalledWith(written.file, {
      ...written.outline,
      next: ["Cart summary component", "Error states"],
      questions: ["Apple Pay in phase 3?"],
    });
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(props.onSaved).toHaveBeenCalledWith("Saved the handoff to docs/handoffs/checkout-rewrite/2-to-3.md");
  });

  it("cancels without saving, which keeps the file as Claude wrote it", async () => {
    const props = sheet(Promise.resolve(written));
    fireEvent.change(await screen.findByRole("textbox", { name: "Goal of the plan" }), { target: { value: "Gone" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.save).not.toHaveBeenCalled();
  });

  it("shows why Claude couldn't write it and stays open to try again", async () => {
    const props = sheet(Promise.reject(new Error("This session has no conversation to hand off yet")));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Claude couldn't write the handoff: This session has no conversation to hand off yet",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.retry).toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("shows why a save failed and keeps the edits open", async () => {
    const props = sheet(Promise.resolve(written), { save: vi.fn(async () => Promise.reject(new Error("EACCES"))) });
    await screen.findByRole("textbox", { name: "Next steps" });
    fireEvent.click(screen.getByRole("button", { name: /^Save only/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save the handoff: EACCES");
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("saves the edits, then starts the next session with ⌘↵ in the model and mode picked, and hands it on", async () => {
    const props = sheet(Promise.resolve(written));
    const next = await screen.findByRole("textbox", { name: "Next steps" });
    fireEvent.change(next, { target: { value: "Payment step" } });
    const section = screen.getByRole("region", { name: "Next session" });
    expect(section.textContent).toContain("Same folder");
    expect(screen.getByRole("combobox", { name: "Model" })).toHaveProperty("value", "");
    expect(screen.getByRole("option", { name: "Opus 5.5 · high" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Model" }), { target: { value: "sonnet" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Mode" }), { target: { value: "acceptEdits" } });
    fireEvent.keyDown(next, { key: "Enter", metaKey: true });
    // A second ⌘↵ while it starts starts nothing more.
    fireEvent.keyDown(next, { key: "Enter", metaKey: true });
    await vi.waitFor(() => expect(props.onStarted).toHaveBeenCalledWith("4", "Go on from the handoff"));
    expect(props.save).toHaveBeenCalledWith(written.file, { ...written.outline, next: ["Payment step"] });
    expect(props.start).toHaveBeenCalledTimes(1);
    expect(props.start).toHaveBeenCalledWith(written.file, "acceptEdits", "sonnet");
    expect(props.onClose).toHaveBeenCalled();
  });

  it("shows why the next session didn't start and stays open", async () => {
    const props = sheet(Promise.resolve(written), { start: vi.fn(async () => Promise.reject(new Error("vc exited"))) });
    await screen.findByRole("textbox", { name: "Next steps" });
    fireEvent.click(screen.getByRole("button", { name: /^Start/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't start the next session: vc exited");
    expect(props.onStarted).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("shows a handoff a session started from to read only: no edits, nothing to save or start, and Close", async () => {
    const props = sheet(Promise.resolve(written), { readOnly: true });
    expect(await screen.findByRole("textbox", { name: "Next steps" })).toHaveProperty("readOnly", true);
    expect(screen.getByText("The handoff this session started from")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Save only/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Start/ })).toBeNull();
    expect(screen.queryByRole("region", { name: "Next session" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Next steps" }), { key: "Enter", metaKey: true });
    expect(props.start).not.toHaveBeenCalled();
    // The footer's Close, beside the header's Esc.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /^Close\s*Esc$/ }));
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it("shows reading copy while loading or failing in readOnly mode", async () => {
    let fail = (_err: Error) => {};
    sheet(
      new Promise<WrittenHandoff>((_, reject) => {
        fail = reject;
      }),
      { readOnly: true },
    );
    expect(screen.getByText("Reading the handoff…")).toBeTruthy();
    expect(screen.queryByText("Writing the handoff…")).toBeNull();
    fail(new Error("ENOENT"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the handoff: ENOENT");
  });

  it("guards Save only against double saves while one is in flight and shows Default mode", async () => {
    let finish = (_saved: WrittenHandoff) => {};
    const save = vi.fn(() => new Promise<WrittenHandoff>((resolve) => (finish = resolve)));
    const props = sheet(Promise.resolve(written), { save });
    expect(await screen.findByRole("textbox", { name: "Next steps" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Mode" }).textContent).toContain("Default mode");
    expect(screen.getByRole("combobox", { name: "Mode" }).textContent).not.toContain("Your mode");
    const saveButton = screen.getByRole("button", { name: /^Save only/ });
    fireEvent.click(saveButton);
    fireEvent.click(saveButton);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Next steps" }), { key: "s", metaKey: true });
    expect(save).toHaveBeenCalledTimes(1);
    expect(saveButton).toHaveProperty("disabled", true);
    finish(written);
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it("shows Goal, Done, and Earlier session used for a standalone handoff without a plan (PL13)", async () => {
    const standalone: WrittenHandoff = {
      ...written,
      title: "Fix login redirect",
      from: null,
      to: null,
      file: "/repo/docs/handoffs/fix-login-redirect/handoff-1.md",
    };
    sheet(Promise.resolve(standalone));
    expect(await screen.findByRole("textbox", { name: "Goal" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Done" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Goal of the plan" })).toBeNull();
    expect(screen.getByText("Earlier session used")).toBeTruthy();
    expect(screen.queryByText(/Phase .* used/)).toBeNull();
    expect(screen.getByText(/CLAUDE\.md and your settings load in every session anyway/)).toBeTruthy();
  });

  it("uses earlier-session wording in HandoffBanner and AskPhase when phase is null (PL13)", async () => {
    render(
      <HandoffBanner
        link={{
          file: "/repo/docs/handoffs/fix-login-redirect/handoff-1.md",
          phase: null,
          tokens: 410,
          from: "s-1",
          at: 1_000_000 - 60_000,
        }}
        now={1_000_000}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getByText("Started from the earlier session's handoff")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask earlier session" })).toBeTruthy();
    expect(screen.queryByText(/phase/i)).toBeNull();
    cleanup();

    const add = vi.fn();
    let resolveAnswer = (_text: string) => {};
    render(
      <AskPhase
        phase={null}
        ask={() => new Promise<string>((resolve) => (resolveAnswer = resolve))}
        add={add}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "Ask earlier session" })).toBeTruthy();
    const input = screen.getByLabelText("Question for earlier session");
    fireEvent.change(input, { target: { value: "Why normalizePath?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(screen.getByRole("heading", { name: "Asked earlier session" })).toBeTruthy();
    expect(screen.getByText("Earlier session")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Earlier session is reading…");
    await act(async () => resolveAnswer("Checked normalizePath."));
    fireEvent.click(screen.getByRole("button", { name: "Add to this chat" }));
    expect(add).toHaveBeenCalledWith(
      "I asked the earlier session: Why normalizePath?\n\nThe earlier session answered: Checked normalizePath.",
    );
    expect(askedText(null, "Why?", "Because.")).toBe(
      "I asked the earlier session: Why?\n\nThe earlier session answered: Because.",
    );
  });
});
