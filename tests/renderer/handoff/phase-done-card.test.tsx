// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { PhaseDone } from "../../../src/main/plans/phase-checks.js";
import { PhaseDoneCard } from "../../../src/renderer/handoff/PhaseDoneCard.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-16T10:01:00.000Z");
const done: PhaseDone = {
  phase: 2,
  name: "Payment service",
  plan: null,
  file: "plan.md",
  ticked: true,
  tests: { command: "npm test", result: "passed", count: 212, at: NOW - 60_000 },
  uncommitted: 0,
  pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
  tokens: 612_400,
};

const lines = () => screen.getAllByRole("listitem").map((li) => li.textContent);

describe("the Phase done card", () => {
  it("shows MoonVane's checks and the tokens the session holds", () => {
    render(
      <PhaseDoneCard done={done} now={NOW} onWrite={vi.fn()} onReview={vi.fn()} onKeep={vi.fn()} onCompact={vi.fn()} />,
    );
    expect(screen.getByRole("region", { name: "Phase 2 · Payment service is done" })).toBeTruthy();
    expect(lines()).toEqual([
      "✓Passed: plan.md ticks phase 2",
      "✓Passed: Tests passed 1m ago · 212",
      "✓Passed: Nothing left uncommitted · PR 48 open",
    ]);
    expect(screen.getByText(/^This session holds 612k tokens\./)).toBeTruthy();
  });

  it("says what isn't done, and leaves out a pull request nothing could tell", () => {
    const failing = { ...done, ticked: false, tests: null, uncommitted: 3, pull: null };
    render(
      <PhaseDoneCard
        done={failing}
        now={NOW}
        onWrite={vi.fn()}
        onReview={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    expect(lines()).toEqual([
      "✗Not passed: plan.md doesn't tick phase 2",
      "✗Not passed: No test run in this session",
      "✗Not passed: 3 paths uncommitted",
    ]);
  });

  it("says MoonVane can't tell of a test run whose output doesn't say how it went", () => {
    const ran = {
      ...done,
      tests: { command: "npm test | tail", result: "ran" as const, count: null, at: NOW - 60_000 },
    };
    render(
      <PhaseDoneCard done={ran} now={NOW} onWrite={vi.fn()} onReview={vi.fn()} onKeep={vi.fn()} onCompact={vi.fn()} />,
    );
    expect(lines()[1]).toBe("✓Can't tell: Tests ran 1m ago, but their output doesn't say how they went");
  });

  it("puts an open pull request on its own line when paths are left uncommitted", () => {
    render(
      <PhaseDoneCard
        done={{ ...done, uncommitted: 1 }}
        now={NOW}
        onWrite={vi.fn()}
        onReview={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    expect(lines().slice(2)).toEqual(["✗Not passed: 1 path uncommitted", "✓Passed: PR 48 open"]);
  });

  it("hides the uncommitted-paths warning when the plan chose Leave uncommitted (PL9)", () => {
    const { rerender } = render(
      <PhaseDoneCard
        done={{ ...done, uncommitted: 4, pull: { number: 48, url: "https://example/pr/48" }, commitEachPhase: false }}
        now={NOW}
        mac={true}
        onWrite={vi.fn()}
        onReview={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    expect(lines()).toEqual([
      "✓Passed: plan.md ticks phase 2",
      "✓Passed: Tests passed 1m ago · 212",
      "✓Passed: PR 48 open",
    ]);
    rerender(
      <PhaseDoneCard
        done={{ ...done, uncommitted: 4, pull: "none", commitEachPhase: false }}
        now={NOW}
        mac={true}
        onWrite={vi.fn()}
        onReview={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    expect(lines()).toEqual([
      "✓Passed: plan.md ticks phase 2",
      "✓Passed: Tests passed 1m ago · 212",
      "✗Not passed: No pull request open",
    ]);
  });

  it("says the plan is done after its last phase, and leads to the review instead of a handoff", () => {
    const [onWrite, onReview, onKeep] = [vi.fn(), vi.fn(), vi.fn()];
    render(
      <PhaseDoneCard
        done={{ ...done, plan: "Checkout rewrite" }}
        now={NOW}
        mac={true}
        onWrite={onWrite}
        onReview={onReview}
        onKeep={onKeep}
        onCompact={vi.fn()}
      />,
    );
    expect(screen.getByRole("region", { name: "Checkout rewrite is done" })).toBeTruthy();
    expect(lines()[0]).toBe("✓Passed: plan.md ticks every phase");
    expect(screen.queryByText(/^This session holds/)).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Review the changes⌘↵", "Close"]);
    fireEvent.click(screen.getByRole("button", { name: /^Review the changes/ }));
    const close = screen.getByRole("button", { name: "Close" });
    fireEvent.keyDown(close, { key: "Enter", metaKey: true });
    expect([onReview.mock.calls.length, onWrite.mock.calls.length]).toEqual([2, 0]);
    fireEvent.click(close);
    expect(onKeep).toHaveBeenCalledOnce();
  });

  it("writes the handoff from its button or ⌘↵ inside it", () => {
    const onWrite = vi.fn();
    render(
      <PhaseDoneCard
        done={done}
        now={NOW}
        mac={true}
        onWrite={onWrite}
        onReview={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    const write = screen.getByRole("button", { name: /^Write the handoff/ });
    expect(write.textContent).toBe("Write the handoff⌘↵");
    fireEvent.click(write);
    fireEvent.keyDown(screen.getByRole("button", { name: "Keep going here" }), { key: "Enter", metaKey: true });
    expect(onWrite).toHaveBeenCalledTimes(2);
  });

  it("shows Ctrl↵ instead of ⌘↵ off macOS", () => {
    render(
      <PhaseDoneCard
        done={done}
        now={NOW}
        mac={false}
        onWrite={vi.fn()}
        onReview={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    const write = screen.getByRole("button", { name: /^Write the handoff/ });
    expect(write.textContent).toBe("Write the handoffCtrl↵");
    expect(document.body.textContent).not.toContain("⌘");
  });

  it("ignores wrong or shifted modifiers on Enter", () => {
    const onWrite = vi.fn();
    render(
      <PhaseDoneCard
        done={done}
        now={NOW}
        mac={true}
        onWrite={onWrite}
        onReview={vi.fn()}
        onKeep={vi.fn()}
        onCompact={vi.fn()}
      />,
    );
    const keep = screen.getByRole("button", { name: "Keep going here" });
    fireEvent.keyDown(keep, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(keep, { key: "Enter", metaKey: true, shiftKey: true });
    fireEvent.keyDown(keep, { key: "Enter", metaKey: true, altKey: true });
    expect(onWrite).not.toHaveBeenCalled();
  });
});
