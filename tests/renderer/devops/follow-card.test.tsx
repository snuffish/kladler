// @vitest-environment jsdom
import type { Follow, Moved, Waits } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { ItemFollow } from "../../../src/main/pulls/follows.js";
import { FollowCard, type FollowSource, useFollow } from "../../../src/renderer/devops/FollowCard.js";

afterEach(cleanup);

const ITEM = { organization: "shop", id: 9106 };
const pull = { organization: "shop", projectId: "p1", repositoryId: "r1", id: 1493, url: "https://x/1493" };
const on = (id: number, title: string, of: string | null = null) => ({
  ...{ organization: "shop", id, title, url: `https://x/${id}`, of },
});
const move = (from: string, to: string) => ({
  ...{ what: "state" as const, rev: 4, from, to, comment: null, filled: [] },
});
const opened: Follow = {
  when: "opened",
  pull,
  changes: [
    { kind: "link", item: on(9012, "Cancel orders") },
    { kind: "move", item: on(9106, "Stop retrying"), move: move("Doing", "In review"), hours: null },
  ],
  stays: null,
};
const HOURS = "Microsoft.VSTS.Scheduling.RemainingWork";
const merged: Follow = {
  when: "merged",
  pull,
  changes: [
    {
      kind: "move",
      item: on(9106, "Stop retrying"),
      move: move("In review", "Done"),
      hours: { left: 2, field: HOURS },
    },
    { kind: "move", item: on(9111, "Retry settings", "Jonas Ek"), move: move("In review", "Done"), hours: null },
  ],
  stays: { id: 9012, state: "Active" },
};

function Host({ source }: { source: FollowSource }) {
  const following = useFollow(source);
  return following && <FollowCard following={following} mac />;
}

function shown(first: Follow) {
  const offerOf = (follow: Follow): ItemFollow => ({ item: ITEM, sessions: ["s1"], at: Date.now(), follow });
  let push: (offer: ItemFollow | null) => void = () => {};
  const source = {
    watch: (fn: typeof push) => {
      push = fn;
      fn(offerOf(first));
      return () => {};
    },
    link: vi.fn(async () => ({ state: "sent" as const })),
    move: vi.fn(async (): Promise<Moved | Waits> => ({ state: "sent" })),
    answer: vi.fn(async () => {}),
  };
  render(<Host source={source} />);
  return { ...source, push: (follow: Follow | null) => act(() => push(follow && offerOf(follow))) };
}
const card = () => screen.getByRole("region");
const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const tick = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;

it("sends every line of an opened pull request, and is done with it", async () => {
  const { link, move: moved, answer } = shown(opened);
  expect(card().getAttribute("aria-label")).toBe("!1493 is ready. Link it and move the task?");
  expect(card().textContent).toContain("This is everything that is sent, as you.");
  await press(/Send 2 changes/);
  expect(link).toHaveBeenCalledWith(expect.objectContaining({ id: 9012 }), pull);
  expect(moved).toHaveBeenCalledWith(expect.objectContaining({ id: 9106 }), move("Doing", "In review"));
  expect(answer).toHaveBeenCalledWith({ item: ITEM, pull, when: "opened" });
});

it("doesn't send what isn't ticked, and hours only with their move", async () => {
  const { move: moved, answer } = shown(merged);
  expect(card().textContent).toContain("#9012 stays Active.");
  expect(card().textContent).toContain("Retry settings, Jonas's");
  expect(screen.getByRole("button", { name: /Send 3 changes/ })).toBeTruthy();
  fireEvent.click(tick("Move #9106 to Done"));
  expect(tick("Remaining work on #9106 to 0 h").checked).toBe(false);
  expect(screen.getByRole("button", { name: /Send 1 change/ })).toBeTruthy();
  fireEvent.click(tick("Move #9106 to Done"));
  fireEvent.click(tick("Move #9111 to Done"));
  await press(/Send 2 changes/);
  expect(moved.mock.calls).toEqual([
    [expect.objectContaining({ id: 9106 }), { ...move("In review", "Done"), filled: [{ field: HOURS, value: "0" }] }],
  ]);
  expect(answer).toHaveBeenCalledOnce();
});

it("doesn't send a move again that waits until you are back online", async () => {
  const { move: moved } = shown(opened);
  moved.mockResolvedValueOnce({ state: "waits" });
  await press(/Send 2 changes/);
  expect(within(card()).getByRole("alert").textContent).toContain("it waits, and goes out when you are back");
  expect(tick("Move #9106 to In review").disabled).toBe(true);
  expect((screen.getByRole("button", { name: /Try again/ }) as HTMLButtonElement).disabled).toBe(true);
});

it("says what went out when only some did, and sends just the rest again", async () => {
  const { link, move: moved, answer } = shown(opened);
  moved.mockResolvedValueOnce({ state: "refused", error: "Reviewer is needed", mayNot: null, asks: [] });
  await press(/Send 2 changes/);
  expect(answer).not.toHaveBeenCalled();
  expect(screen.getByRole("img", { name: "Sent" })).toBeTruthy();
  expect(within(card()).getByRole("alert").textContent).toContain("Reviewer is needed");
  expect(card().textContent).toContain("Only the lines with ✓ went out.");
  await press(/Try again/);
  expect(link).toHaveBeenCalledOnce();
  expect(moved).toHaveBeenCalledTimes(2);
  expect(answer).toHaveBeenCalledOnce();
});

it("leaves nothing to send again for an item that changed since", async () => {
  const { move: moved, answer } = shown(opened);
  moved.mockResolvedValueOnce({ state: "changed", now: "Closed" });
  await press(/Send 2 changes/);
  expect(within(card()).getByRole("alert").textContent).toContain("is Closed now");
  expect((screen.getByRole("button", { name: /Try again/ }) as HTMLButtonElement).disabled).toBe(true);
  await press(/Close/);
  expect(answer).toHaveBeenCalledOnce();
});

it("answers to ⌘↵ and Esc in the card, and Esc sends nothing", async () => {
  const { link, answer } = shown(opened);
  await act(async () => {
    fireEvent.keyDown(tick("Link !1493 to #9012"), { key: "Escape" });
  });
  expect(link).not.toHaveBeenCalled();
  expect(answer).toHaveBeenCalledOnce();
  await act(async () => {
    fireEvent.keyDown(tick("Link !1493 to #9012"), { key: "Enter", metaKey: true });
  });
  expect(link).toHaveBeenCalledOnce();
});

it("starts over with everything ticked for the next offer", () => {
  const { push } = shown(opened);
  fireEvent.click(tick("Link !1493 to #9012"));
  push(merged);
  expect(card().getAttribute("aria-label")).toBe("!1493 is merged. Close its tasks?");
  expect(screen.getAllByRole("checkbox").every((box) => (box as HTMLInputElement).checked)).toBe(true);
  push(null);
  expect(screen.queryByRole("region")).toBeNull();
});

it("keeps the ticks when the same offer comes again with its items as they are by then", async () => {
  const { push, move: moved } = shown(opened);
  fireEvent.click(tick("Link !1493 to #9012"));
  moved.mockResolvedValueOnce({ state: "changed", now: "Doing" });
  await press(/Send 1 change/);
  expect(within(card()).getByRole("alert")).toBeTruthy();
  const [link, task] = opened.changes;
  if (!link || task?.kind !== "move") throw new Error("the offer has a link and a move");
  push({ ...opened, changes: [link, { ...task, move: { ...task.move, rev: 5 } }] });
  expect(within(card()).queryByRole("alert")).toBeNull();
  expect(tick("Link !1493 to #9012").checked).toBe(false);
  await press(/Send 1 change/);
  expect(moved).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ rev: 5 }));
});

it("doesn't take the answer to one offer for the next one's", async () => {
  const { push, move: moved } = shown(opened);
  let done: (answer: Moved) => void = () => {};
  moved.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
  await press(/Send 2 changes/);
  push(merged);
  await act(async () => done({ state: "sent" }));
  expect(screen.queryByRole("img", { name: "Sent" })).toBeNull();
  expect(screen.getByRole("button", { name: /Send 3 changes/ })).toBeTruthy();
});

it("closes the task on the first press when the process refuses 0 hours in a finished state", async () => {
  const { move: moved, answer } = shown({ ...merged, changes: merged.changes.slice(0, 1) });
  moved
    .mockResolvedValueOnce({
      state: "refused",
      error: "TF401320: Remaining Work must be empty",
      mayNot: null,
      asks: [],
    })
    .mockResolvedValueOnce({ state: "sent" });
  await press(/Send 2 changes/);
  expect(moved.mock.calls).toEqual([
    [expect.objectContaining({ id: 9106 }), { ...move("In review", "Done"), filled: [{ field: HOURS, value: "0" }] }],
    [expect.objectContaining({ id: 9106 }), move("In review", "Done")],
  ]);
  expect(answer).toHaveBeenCalledWith({ item: ITEM, pull, when: "merged" });
});

it("keeps the keys while what had the focus is disabled", async () => {
  const { move: moved, answer } = shown(opened);
  moved.mockResolvedValueOnce({ state: "refused", error: "No", mayNot: null, asks: [] });
  const send = screen.getByRole("button", { name: /Send 2 changes/ });
  send.focus();
  await act(async () => {
    fireEvent.keyDown(send, { key: "Enter", metaKey: true });
  });
  expect(document.activeElement).toBe(card());
  fireEvent.keyDown(card(), { key: "Escape" });
  expect(answer).toHaveBeenCalledOnce();
});
