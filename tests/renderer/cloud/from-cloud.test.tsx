// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CloudRow } from "../../../src/main/cloud/cloud-sessions.js";
import { FromCloud } from "../../../src/renderer/cloud/FromCloud.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row: CloudRow = {
  ...{ id: "cloud-1", name: "Add CSV export", task: "Add CSV export", repository: "acme/shop-web" },
  ...{ folder: "/work/shop-web", branch: "claude/csv", from: "main", openedAt: 1_000 },
  pushed: { sha: "abc1234", subject: "Quote the header", at: Date.now() - 6 * 60_000, ahead: null },
  pull: null,
  home: { cwd: "/worktrees/csv", at: 1_100, left: "aaa" },
  ...{ readAt: 1_500, failed: null, unread: null, lacks: ["Escape line breaks", "Quote the header"] },
};
const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

it("says what the cloud pushed since, gets it, and asks when both sides moved on (board CL-since)", async () => {
  const get = vi.fn(async (_id: string, merge: boolean) => (merge ? null : { mine: 0, theirs: 2 }));
  const leave = vi.fn(async () => undefined);
  vi.stubGlobal("moonvane", { cloud: { get, leave } });
  const onShow = vi.fn();
  render(<FromCloud session={row} here="2" onShow={onShow} />);
  const band = screen.getByRole("region", { name: "The cloud session pushed 2 commits after you brought it home" });
  expect(band.textContent).toContain("6 min");
  expect(band.textContent).toContain("This worktree lacks them: Escape line breaks, Quote the header.");
  await click("Show the cloud session");
  expect(onShow).toHaveBeenCalledOnce();
  await click("Not now");
  expect(leave).toHaveBeenCalledExactlyOnceWith("cloud-1");

  get.mockRejectedValueOnce(new Error("Error invoking remote method 'cloud:get': Error: Claude is at work"));
  await click("Get them");
  expect(screen.getByRole("alert").textContent).toBe("Claude is at work");
  await click("Get them");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(band.textContent).toContain("in files that GitHub has changed in 2 newer commits");
  await click("Merge them");
  expect(get.mock.calls).toEqual([
    ["cloud-1", false, "2"],
    ["cloud-1", false, "2"],
    ["cloud-1", true, "2"],
  ]);
});

it("names GitHub when the newest commit isn't the cloud session's, and only the newest of many", () => {
  const pushed = row.pushed && { ...row.pushed, ownAt: 1 };
  const { rerender } = render(
    <FromCloud session={{ ...row, pushed, lacks: ["Fix a typo"] }} here="2" onShow={vi.fn()} />,
  );
  expect(screen.getByRole("heading").textContent).toBe("GitHub got 1 commit after you brought it home");
  expect(document.body.textContent).toContain("This worktree lacks it: Fix a typo.");
  expect(screen.getByRole("button", { name: "Get it" })).toBeTruthy();
  rerender(
    <FromCloud session={{ ...row, lacks: ["One", "Two", "Three", "Four", "Five"] }} here="2" onShow={vi.fn()} />,
  );
  expect(document.body.textContent).toContain("This worktree lacks them: Three, Four, Five and 2 more.");
});
