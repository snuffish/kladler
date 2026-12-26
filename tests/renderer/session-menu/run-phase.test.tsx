// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenPlan } from "../../../src/main/plans/plans.js";
import "../../helpers/setup-ui-sdk.js";
import { RunPhase } from "../../../src/renderer/session-menu/RunPhase.js";

afterEach(cleanup);

const plan = (name: string, number = 1): OpenPlan => ({
  ...{ file: `/work/shop/docs/plans/${name}.md`, name, phases: 5 },
  next: { number, name: "Order emails" },
});
const file = (name: string) => plan(name).file;

type Props = Parameters<typeof RunPhase>[0];
async function open(over: Partial<Props> = {}) {
  const run = vi.fn<Props["run"]>(async () => true);
  const onClose = vi.fn();
  const onNew = vi.fn();
  const read = async () => [plan("Checkout", 3), plan("Node")];
  render(
    <RunPhase
      folder="shop"
      context={{ percent: 41.3 }}
      whyNot={null}
      read={read}
      run={run}
      onNew={onNew}
      onClose={onClose}
      {...over}
    />,
  );
  // Once the plans are read, the dialog says so no more.
  await waitFor(() => expect(screen.queryByText("Reading the folder's plans…")).toBeNull());
  return { run: over.run ?? run, onNew, onClose };
}
const press = (key: string, more: object = {}) =>
  fireEvent.keyDown(document.activeElement as Element, { key, ...more });
const radio = (name: RegExp) => screen.getByRole("radio", { name });
const checked = (name: RegExp) => radio(name).getAttribute("aria-checked");
const runButton = () => screen.getByRole("button", { name: /^Run (the )?phase/ }) as HTMLButtonElement;

describe("Run a phase", () => {
  it("picks the first plan and this session, and runs the plan picked instead, then closes", async () => {
    const { run, onClose } = await open();
    expect([checked(/^Checkout/), checked(/^Node/)]).toEqual(["true", "false"]);
    expect(checked(/^This session/)).toBe("true");
    expect(screen.getByText(/Context is 41% full\.$/)).toBeTruthy();
    expect(runButton().textContent).toMatch(/^Run phase 3/);
    fireEvent.click(radio(/^Node/));
    expect(runButton().textContent).toMatch(/^Run phase 1/);
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(runButton());
    expect(run).toHaveBeenCalledWith(file("Node"), "this", true);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("lets you pick Leave uncommitted and inherits a plan's recorded commit choice (PL9)", async () => {
    const { run } = await open({
      read: async () => [
        {
          file: file("Checkout"),
          name: "Checkout",
          phases: 5,
          next: { number: 3, name: "Order emails" },
          commitEachPhase: false,
        },
        { file: file("Node"), name: "Node", phases: 3, next: { number: 1, name: "Update the build" } },
      ],
    });
    expect(checked(/^Leave uncommitted/)).toBe("true");
    fireEvent.click(radio(/^Node/));
    expect(checked(/^Commit each phase's work/)).toBe("true");
    fireEvent.click(radio(/^Leave uncommitted/));
    fireEvent.click(runButton());
    expect(run).toHaveBeenCalledWith(file("Node"), "this", false);
  });

  it("works from the keyboard: a number picks a plan, Ctrl+Enter runs it and O runs any other file", async () => {
    const { run } = await open({ run: vi.fn(async () => false) });
    press("2");
    expect(checked(/^Node/)).toBe("true");
    press("Enter");
    expect(run).not.toHaveBeenCalled();
    press("Enter", { ctrlKey: true });
    expect(run).toHaveBeenLastCalledWith(file("Node"), "this", true);
    // Nothing was picked in the file picker, so the dialog stays and takes keys again.
    await waitFor(() => expect(runButton().disabled).toBe(false));
    fireEvent.click(radio(/^A new session/));
    press("o");
    expect(run).toHaveBeenLastCalledWith(null, "new", undefined);
    await waitFor(() => expect(runButton().disabled).toBe(false));
  });

  it("opens a new plan with N or its button, in the place picked", async () => {
    const { run, onNew } = await open();
    press("n");
    expect(onNew).toHaveBeenLastCalledWith("this");
    fireEvent.click(radio(/^A new session/));
    fireEvent.click(screen.getByRole("button", { name: /^New plan/ }));
    expect(onNew).toHaveBeenLastCalledWith("new");
    expect(run).not.toHaveBeenCalled();
  });

  it("offers a stopped session only a new one, and says why", async () => {
    const { run } = await open({ whyNot: "It isn't running." });
    expect([checked(/^This session/), checked(/^A new session/)]).toEqual(["false", "true"]);
    expect(screen.getByText("It isn't running.")).toBeTruthy();
    fireEvent.click(radio(/^This session/));
    fireEvent.click(runButton());
    expect(run).toHaveBeenCalledWith(file("Checkout"), "new", true);
  });

  it("says when the folder has no plan, and still takes any other file", async () => {
    const { run } = await open({ read: async () => [], context: null });
    expect(screen.getByText("shop has no plan with a phase left to do.")).toBeTruthy();
    expect(screen.queryByText(/Context is/)).toBeNull();
    expect([runButton().textContent?.startsWith("Run the phase"), runButton().disabled]).toEqual([true, true]);
    press("Enter", { ctrlKey: true });
    expect(run).not.toHaveBeenCalled();
    press("o");
    expect(run).toHaveBeenCalledWith(null, "this", undefined);
  });

  it("stays open and says why when the plans can't be read or one can't run", async () => {
    const { onClose } = await open({
      read: async () => Promise.reject(new Error("EACCES")),
      run: async () => Promise.reject(new Error("The plan has no phases")),
    });
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the folder's plans: EACCES");
    press("o");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The plan has no phases"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
