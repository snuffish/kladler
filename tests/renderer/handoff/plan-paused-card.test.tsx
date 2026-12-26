// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenPlan, PlanView } from "../../../src/main/plans/plans.js";
import { PlanPausedCard } from "../../../src/renderer/handoff/PlanPausedCard.js";
import { RunPhase } from "../../../src/renderer/session-menu/RunPhase.js";
import { planRows } from "../../../src/renderer/window/sessions.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";

afterEach(cleanup);

describe("PlanPausedCard, sidebar paused row, and RunPhase warning (PL4)", () => {
  it("renders board PL4-paused-plan copy and shortcuts, handles continue and leave paused, and surfaces errors", async () => {
    let resolveContinue: () => void = () => undefined;
    const onContinue = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveContinue = resolve;
        }),
    );
    const onLeavePaused = vi.fn(async () => undefined);

    render(
      <PlanPausedCard
        mac
        title="Checkout rewrite"
        file="docs/plan.md"
        paused={{ phase: 1, name: "Payment API", nextPhase: 2, nextName: "Checkout screens" }}
        onContinue={onContinue}
        onLeavePaused={onLeavePaused}
      />,
    );

    expect(screen.getByText(/Plan paused · Checkout rewrite/i)).toBeTruthy();
    expect(screen.getByText("closed before handoff")).toBeTruthy();
    expect(screen.getByText("Phase 1 finished while MoonVane was closed. Continue to Phase 2?")).toBeTruthy();
    expect(screen.getByText("docs/plan.md")).toBeTruthy();

    const leave = screen.getByRole("button", { name: "Leave paused" });
    const go = screen.getByRole("button", { name: /Write handoff & continue/ });
    expect(go.lastElementChild?.tagName).toBe("KBD");
    expect(go.lastElementChild?.textContent).toBe("⌘↵");

    fireEvent.click(leave);
    expect(onLeavePaused).toHaveBeenCalledOnce();

    // Pressing ⌘↵ inside the band triggers Write handoff & continue once, disabling buttons while pending.
    fireEvent.keyDown(go, { key: "Enter", metaKey: true });
    expect(onContinue).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toMatch(/Writing handoff and starting Phase 2/i);
    expect((go as HTMLButtonElement).disabled).toBe(true);
    expect((leave as HTMLButtonElement).disabled).toBe(true);

    // Second click while pending is ignored.
    fireEvent.click(go);
    expect(onContinue).toHaveBeenCalledOnce();
    await act(async () => resolveContinue());
  });

  it("shows an error alert and re-enables buttons if continuing fails", async () => {
    const onContinue = vi.fn(async () => {
      throw new Error("git repo missing");
    });
    render(
      <PlanPausedCard
        mac={false}
        title={null}
        file="docs/plan.md"
        paused={{ phase: 1, name: "Payment API", nextPhase: 2, nextName: "Checkout screens" }}
        onContinue={onContinue}
        onLeavePaused={vi.fn(async () => undefined)}
      />,
    );

    const go = screen.getByRole("button", { name: /Write handoff & continue/ });
    expect(go.lastElementChild?.textContent).toBe("Ctrl↵");
    fireEvent.click(go);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/git repo missing/));
    expect((go as HTMLButtonElement).disabled).toBe(false);
  });

  it("marks idle/done sidebar plan rows with waiting ring and Plan paused when plan.paused is set", () => {
    const row: SessionEntry = {
      id: "1",
      name: "shop-web",
      ring: "idle",
      status: "Idle",
      age: "2m",
      path: "shop-web",
    };
    const view: PlanView = {
      file: "docs/plan.md",
      path: "/work/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Payment API", done: true },
        { number: 2, name: "Checkout screens", done: false },
      ],
      current: 1,
      handoffs: [],
      error: null,
      paused: { phase: 1, name: "Payment API", nextPhase: 2, nextName: "Checkout screens" },
    };
    const [pausedRow] = planRows([row], new Map([["1", view]]));
    expect(pausedRow?.name).toBe("Checkout rewrite");
    expect(pausedRow?.ring).toBe("waiting");
    expect(pausedRow?.status).toBe("Phase 1/2 · Plan paused");

    // If the session is actively working or stopped, keep its status instead of overwriting with Plan paused.
    const [workingRow] = planRows([{ ...row, ring: "working", status: "Working" }], new Map([["1", view]]));
    expect(workingRow?.ring).toBe("working");
    expect(workingRow?.status).toBe("Phase 1/2 · Working");

    const [stoppedRow] = planRows([{ ...row, ring: "idle", status: "Stopped" }], new Map([["1", view]]));
    expect(stoppedRow?.ring).toBe("idle");
    expect(stoppedRow?.status).toBe("Phase 1/2 · Stopped");
  });

  it("ignores same-tick double clicks before React commits busy state", async () => {
    let resolveContinue: () => void = () => undefined;
    const onContinue = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveContinue = resolve;
        }),
    );
    render(
      <PlanPausedCard
        mac
        title="Checkout rewrite"
        file="docs/plan.md"
        paused={{ phase: 1, name: "Payment API", nextPhase: 2, nextName: "Checkout screens" }}
        onContinue={onContinue}
        onLeavePaused={vi.fn(async () => undefined)}
      />,
    );
    const go = screen.getByRole("button", { name: /Write handoff & continue/ });
    // Two synchronous clicks in one tick must only invoke onContinue once.
    act(() => {
      go.click();
      go.click();
    });
    expect(onContinue).toHaveBeenCalledOnce();
    await act(async () => resolveContinue());
  });

  it("warns in RunPhase when the selected plan has a finished phase without a handoff", async () => {
    const plans: OpenPlan[] = [
      {
        file: "/work/shop-web/docs/plan.md",
        name: "Checkout rewrite",
        phases: 3,
        next: { number: 2, name: "Checkout screens" },
        missingHandoff: { phase: 1, name: "Payment API" },
      },
    ];
    render(
      <RunPhase
        folder="shop-web"
        context={{ percent: 18 }}
        whyNot={null}
        read={async () => plans}
        run={async () => true}
        onNew={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const note = await screen.findByRole("note");
    expect(note.textContent).toMatch(/Phase 1 \(Payment API\) has no handoff saved yet/);
    expect(note.textContent).toMatch(/Starting Phase 2 from here skips its decisions/);
  });
});
