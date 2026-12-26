// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenPlan } from "../../../src/main/plans/plans.js";
import "../../helpers/setup-ui-sdk.js";
import { RunPlanDialog } from "../../../src/renderer/session-menu/RunPlanDialog.js";

afterEach(cleanup);

const PLAN: OpenPlan = {
  file: "/work/shop-web/docs/plan.md",
  name: "Checkout rewrite",
  phases: 4,
  next: { number: 1, name: "Cart model" },
};

describe("RunPlanDialog (PL9)", () => {
  it("defaults to Commit each phase's work, switches to Leave uncommitted, and starts on ⌘↵", async () => {
    const onStart = vi.fn(async () => {});
    const onClose = vi.fn();
    render(
      <RunPlanDialog
        folder="shop-web"
        cwd="/work/shop-web"
        plan={PLAN}
        mac={true}
        onStart={onStart}
        onClose={onClose}
      />,
    );
    expect(screen.getByText("Checkout rewrite · docs/plan.md · 4 phases")).toBeTruthy();
    expect(screen.getByText("shop-web")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^Commit each phase's work/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /^Leave uncommitted/ }));
    expect(screen.getByRole("radio", { name: /^Leave uncommitted/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", metaKey: true });
    expect(onStart).toHaveBeenCalledWith(false);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("stays open and shows an alert when starting fails", async () => {
    const onStart = vi.fn(async () => Promise.reject(new Error("Phase 1 is already running")));
    const onClose = vi.fn();
    render(
      <RunPlanDialog
        folder="shop-web"
        cwd="/work/shop-web"
        plan={PLAN}
        mac={false}
        onStart={onStart}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start Phase 1/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("Phase 1 is already running");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Cancel/ }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("blocks closing while starting is in flight", () => {
    let finish = () => {};
    const onStart = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const onClose = vi.fn();
    render(
      <RunPlanDialog
        folder="shop-web"
        cwd="/work/shop-web"
        plan={PLAN}
        mac={true}
        onStart={onStart}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start Phase 1/ }));
    const cancel = screen.getByRole("button", { name: /^Cancel/ }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.click(cancel);
    expect(onClose).not.toHaveBeenCalled();
    finish();
  });
});
