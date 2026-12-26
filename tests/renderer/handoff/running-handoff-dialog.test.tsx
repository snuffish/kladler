// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RunningHandoffDialog, type RunningTurnSession } from "../../../src/renderer/handoff/RunningHandoffDialog.js";

afterEach(cleanup);

function makeFakeSession(opts: { idle?: boolean; gone?: boolean; failInterrupt?: Error } = {}) {
  let idle = opts.idle ?? false;
  let gone = opts.gone ?? false;
  const listeners = new Set<() => void>();
  const interrupt = vi.fn(() => {
    if (opts.failInterrupt) throw opts.failInterrupt;
  });
  const session: RunningTurnSession = {
    isIdle: () => idle,
    isGone: () => gone,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    interrupt,
  };
  const emit = () => {
    for (const fn of listeners) fn();
  };
  return {
    session,
    interrupt,
    finish: () => {
      idle = true;
      emit();
    },
    archive: () => {
      gone = true;
      emit();
    },
  };
}

describe("RunningHandoffDialog (PL1)", () => {
  it("shows the phase number and shortcut chips matching the board, and cancels cleanly", () => {
    const fake = makeFakeSession();
    const onReady = vi.fn();
    const onGone = vi.fn();
    const onCancel = vi.fn();
    render(
      <RunningHandoffDialog
        mac
        phase={2}
        session={fake.session}
        onReady={onReady}
        onGone={onGone}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByRole("heading", { name: "Claude is still working" })).toBeTruthy();
    expect(screen.getByText(/Phase 2 is mid-turn/)).toBeTruthy();

    const cancel = screen.getByRole("button", { name: /Cancel/ });
    const wait = screen.getByRole("button", { name: "Wait for turn to finish" });
    const stop = screen.getByRole("button", { name: /Stop turn & hand off/ });
    expect(cancel.lastElementChild?.tagName).toBe("KBD");
    expect(cancel.lastElementChild?.textContent).toBe("Esc");
    expect(wait.querySelector("kbd")).toBeNull();
    expect(stop.lastElementChild?.tagName).toBe("KBD");
    expect(stop.lastElementChild?.textContent).toBe("⌘↵");

    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(fake.interrupt).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
  });

  it("waits for the turn to finish without interrupting, then hands off once idle", () => {
    const fake = makeFakeSession();
    const onReady = vi.fn();
    render(
      <RunningHandoffDialog
        mac={false}
        phase={null}
        session={fake.session}
        onReady={onReady}
        onGone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    expect(screen.getByText(/This session is mid-turn/)).toBeTruthy();
    const stop = screen.getByRole("button", { name: /Stop turn & hand off/ });
    expect(stop.lastElementChild?.textContent).toBe("Ctrl↵");

    fireEvent.click(screen.getByRole("button", { name: "Wait for turn to finish" }));
    expect(fake.interrupt).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toMatch(/Waiting for the turn to finish/i);

    act(() => fake.finish());
    expect(onReady).toHaveBeenCalledOnce();
  });

  it("stops the turn on Stop turn & hand off (and ⌘↵) and waits for idle before handing off", () => {
    const fake = makeFakeSession();
    const onReady = vi.fn();
    render(
      <RunningHandoffDialog
        mac
        phase={2}
        session={fake.session}
        onReady={onReady}
        onGone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Claude is still working" });
    fireEvent.keyDown(dialog, { key: "Enter", metaKey: true });
    expect(fake.interrupt).toHaveBeenCalledOnce();
    expect(onReady).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toMatch(/Stopping the turn/i);

    act(() => fake.finish());
    expect(onReady).toHaveBeenCalledOnce();
    // A second emit after settling must not fire onReady twice.
    act(() => fake.finish());
    expect(onReady).toHaveBeenCalledOnce();
  });

  it("handles a session closing while waiting and surfaces interrupt errors", () => {
    const failing = makeFakeSession({ failInterrupt: new Error("socket closed") });
    const onReady = vi.fn();
    const onGone = vi.fn();
    render(
      <RunningHandoffDialog
        mac
        phase={2}
        session={failing.session}
        onReady={onReady}
        onGone={onGone}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Stop turn & hand off/ }));
    expect(screen.getByRole("alert").textContent).toMatch(/Couldn't stop the turn: socket closed/);

    fireEvent.click(screen.getByRole("button", { name: "Wait for turn to finish" }));
    act(() => failing.archive());
    expect(onGone).toHaveBeenCalledOnce();
    expect(onReady).not.toHaveBeenCalled();
  });

  it("cancels on Escape, stops key propagation, rejects extra modifiers, and settles in ask mode if idle/gone", () => {
    const fake = makeFakeSession();
    const onCancel = vi.fn();
    const onReady = vi.fn();
    const parentKey = vi.fn();
    window.addEventListener("keydown", parentKey);
    try {
      render(
        <RunningHandoffDialog
          mac
          phase={2}
          session={fake.session}
          onReady={onReady}
          onGone={vi.fn()}
          onCancel={onCancel}
        />,
      );

      const dialog = screen.getByRole("dialog", { name: "Claude is still working" });
      // Shift+⌘↵ must not trigger Stop turn & hand off, and keys must not bubble past the dialog.
      fireEvent.keyDown(dialog, { key: "Enter", metaKey: true, shiftKey: true });
      expect(fake.interrupt).not.toHaveBeenCalled();
      expect(parentKey).not.toHaveBeenCalled();

      // If the turn finishes while still in "ask" mode, settle immediately to hand off.
      act(() => fake.finish());
      expect(onReady).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener("keydown", parentKey);
    }

    cleanup();
    const fakeEsc = makeFakeSession();
    render(
      <RunningHandoffDialog
        mac
        phase={2}
        session={fakeEsc.session}
        onReady={vi.fn()}
        onGone={vi.fn()}
        onCancel={onCancel}
      />,
    );
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Claude is still working" }), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("fires onGone (not onReady) when real SessionViews removes a busy session during sync([])", async () => {
    const { SessionViews } = await import("../../../src/renderer/session/session-views.js");
    const win = window as { moonvane?: unknown };
    const prev = win.moonvane;
    const ch = new MessageChannel();
    win.moonvane = {
      connect: (sessionId?: string) => {
        window.dispatchEvent(
          new MessageEvent("message", {
            source: window,
            origin: location.origin,
            data: { type: "moonvane:session-port", sessionId, port: ch.port1 },
          }),
        );
        ch.port2.postMessage(
          JSON.stringify({
            type: "hello",
            threadId: "t1",
            auth: "subscription",
            busy: true,
            stopped: false,
            cards: [],
            messages: [],
          }),
        );
      },
    };
    try {
      const views = new SessionViews();
      views.sync([{ id: "1", cwd: "/work/shop-web", state: "running", startedAt: 1 }]);
      await vi.waitFor(() => expect(views.isBusy("1")).toBe(true));

      const onReady = vi.fn();
      const onGone = vi.fn();
      const session: RunningTurnSession = {
        isIdle: () => !views.isBusy("1"),
        isGone: () => !views.has("1"),
        subscribe: (fn) => {
          const offViews = views.subscribe(fn);
          const offClient = views.has("1") ? views.client("1").subscribe(fn) : () => undefined;
          return () => {
            offClient();
            offViews();
          };
        },
        interrupt: () => {
          if (views.has("1")) views.client("1").send({ type: "interrupt" });
        },
      };

      render(
        <RunningHandoffDialog mac phase={2} session={session} onReady={onReady} onGone={onGone} onCancel={vi.fn()} />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Wait for turn to finish" }));

      act(() => views.sync([]));
      expect(onGone).toHaveBeenCalledOnce();
      expect(onReady).not.toHaveBeenCalled();
    } finally {
      ch.port1.close();
      ch.port2.close();
      win.moonvane = prev;
    }
  });
});
