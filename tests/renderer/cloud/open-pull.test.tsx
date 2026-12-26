// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { CloudRow } from "../../../src/main/cloud/cloud-sessions.js";
import { OpenCloud } from "../../../src/renderer/cloud/OpenCloud.js";
import type { PullText } from "../../../src/shared/cloud-pull-text.js";

const DRAFT: PullText = { title: "Export the list as CSV", description: "- With tests" };

const cloud = {
  work: vi.fn(async () => null),
  draftPull: vi.fn(async (_id: string, _change: (PullText & { asked: string }) | null): Promise<PullText> => DRAFT),
  openPull: vi.fn(async (_id: string, _text: PullText) => undefined),
};
let rows = 0;
let id: string;
beforeEach(() => {
  // A row of its own per test, since the sheet keeps what a row's held.
  id = `cloud-${++rows}`;
  vi.stubGlobal("moonvane", { cloud });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  cloud.work.mockResolvedValue(null);
  cloud.draftPull.mockResolvedValue(DRAFT);
});

const pushed = (sha: string) => ({ sha, subject: "Test the CSV export", at: 2, ahead: null });
const pull = { number: 482, url: "https://dev.azure.com/contoso/shop/_git/shop-web/pullrequest/482", draft: true };
const row = (over: Partial<CloudRow> = {}): CloudRow => ({
  ...{ id, name: "CSV export", task: "Add a CSV export.", openedAt: 1, folder: "/work/shop-web" },
  ...{ repository: "dev.azure.com/contoso/shop/shop-web", branch: "claude/csv-export", from: "main" },
  ...{ pushed: pushed("9a40c57"), pull: null, home: null, readAt: 3, failed: null, unread: null },
  ...over,
});
const none = () => undefined;
const view = (over: Partial<CloudRow> = {}) => (
  <OpenCloud
    {...{ session: row(over), now: 4, onOpen: none, onRemove: none, onShowLocal: null, onError: none }}
    onHome={async () => undefined}
    asked={null}
    keys={true}
    onNotNow={() => undefined}
  />
);
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const field = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const open = async () => {
  press("Open a pull request…");
  await screen.findByRole("dialog", { name: "Open a pull request" });
};
const drafted = () => screen.findByDisplayValue(DRAFT.title);

it("has Claude draft it as the sheet opens, and sends what the sheet shows only when you press", async () => {
  render(view());
  await open();
  await drafted();
  expect(cloud.draftPull).toHaveBeenCalledExactlyOnceWith(id, null);
  expect(screen.getByText("claude/csv-export into main")).toBeTruthy();
  type("Title", "Export reports as CSV");
  expect(cloud.openPull).not.toHaveBeenCalled();
  press(/^Open pull request/);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const sent = { title: "Export reports as CSV", description: "- With tests" };
  expect(cloud.openPull).toHaveBeenCalledExactlyOnceWith(id, sent);
});

it("can't be sent while Claude writes, nor without a title", async () => {
  let come: (text: PullText) => void = none;
  cloud.draftPull.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
  render(view());
  await open();
  expect(screen.getByText(/^Claude is drafting it/)).toBeTruthy();
  fireEvent.keyDown(field("Title"), { key: "Enter", metaKey: true });
  come(DRAFT);
  await drafted();
  type("Title", " ");
  fireEvent.keyDown(field("Title"), { key: "Enter", metaKey: true });
  expect(cloud.openPull).not.toHaveBeenCalled();
});

it("has Claude change the words you have now, and takes that back", async () => {
  render(view());
  await open();
  await drafted();
  type("Description", "- With tests, and docs");
  cloud.draftPull.mockResolvedValueOnce({ title: "Export as CSV", description: "- With docs" });
  type("Ask Claude to change it", "Shorter");
  press(/^Change it/);
  await screen.findByDisplayValue("Export as CSV");
  const now = { title: DRAFT.title, description: "- With tests, and docs" };
  expect(cloud.draftPull).toHaveBeenLastCalledWith(id, { ...now, asked: "Shorter" });
  press("Undo the change");
  expect(field("Description").value).toBe("- With tests, and docs");
  expect(cloud.openPull).not.toHaveBeenCalled();
});

it("says why Claude couldn't draft it, and lets you write it yourself", async () => {
  cloud.draftPull.mockRejectedValueOnce(new Error("You are out of usage"));
  render(view());
  await open();
  expect((await screen.findByRole("alert")).textContent).toBe("Claude couldn’t draft it: You are out of usage");
  expect(button("Try again")).toBeTruthy();
  type("Title", "My own");
  // Trying again would write over it.
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  press(/^Open pull request/);
  await waitFor(() => expect(cloud.openPull).toHaveBeenCalledWith(id, { title: "My own", description: "" }));
});

it("keeps your words while it is closed, and drafts again only for a newer commit you wrote nothing on", async () => {
  const { rerender } = render(view());
  await open();
  await drafted();
  press("Cancel");
  await open();
  expect(field("Title").value).toBe(DRAFT.title);
  expect(cloud.draftPull).toHaveBeenCalledOnce();
  press("Cancel");

  rerender(view({ pushed: pushed("b71e04d") }));
  await open();
  await waitFor(() => expect(cloud.draftPull).toHaveBeenCalledTimes(2));
  await drafted();
  type("Title", "Mine");
  press("Cancel");

  rerender(view({ pushed: pushed("c0ffee1") }));
  await open();
  expect(field("Title").value).toBe("Mine");
  expect(screen.getByText(/^Written before the newest commit/)).toBeTruthy();
  expect(cloud.draftPull).toHaveBeenCalledTimes(2);
});

it("lets no older draft that comes late write over your words", async () => {
  let come: (text: PullText) => void = none;
  cloud.draftPull.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
  const { rerender } = render(view());
  await open();
  press("Cancel");
  rerender(view({ pushed: pushed("b71e04d") }));
  await open();
  await drafted();
  type("Title", "Mine");
  await act(async () => come({ title: "Older", description: "" }));
  press("Cancel");
  await open();
  expect(field("Title").value).toBe("Mine");
});

it("says why nothing was opened, and offers no second try once the branch has one", async () => {
  cloud.openPull.mockRejectedValue(new Error("Azure DevOps answered 503"));
  const { rerender } = render(view());
  await open();
  await drafted();
  press(/^Open pull request/);
  expect((await screen.findByRole("alert")).textContent).toContain("Azure DevOps answered 503");
  expect(button(/^Open pull request/).disabled).toBe(false);
  rerender(view({ pull: { ...pull, said: null } }));
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
});

it.each([
  ["has a pull request", { pull: { ...pull, said: null } }],
  ["is on GitHub", { repository: "acme/shop-web" }],
  ["has nothing pushed", { pushed: null }],
  ["has no known start branch", { from: null }],
  ["wasn't read since launch", { readAt: null }],
  ["couldn't have its pull request read", { unread: { kind: "failed" as const, why: "Not signed in" } }],
])("isn't offered on a session that %s", (_, over) => {
  render(view(over));
  expect(screen.queryByRole("button", { name: "Open a pull request…" })).toBeNull();
});
