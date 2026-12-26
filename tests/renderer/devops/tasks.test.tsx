// @vitest-environment jsdom
import type { Made, NewTasks, TaskSuggestion, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { type Found, TasksSheet } from "../../../src/renderer/devops/item/Tasks.js";
import { details } from "./work-item-details.js";

afterEach(cleanup);

const SPRINT = "Payments\\Sprint 52";
const ITEM: WorkItemDetails = {
  ...details(9063),
  sprint: SPRINT,
  related: { parent: null, children: [details(9070)] },
};
const PEOPLE = [
  { id: "u1", name: "Elif Demir" },
  { id: "u2", name: "Jonas Berg" },
];
let item = ITEM;
afterEach(() => {
  item = ITEM;
});
const SUGGESTED: TaskSuggestion = {
  tasks: [
    { title: "Read the balance", hours: 3 },
    { title: "Take the gift card first", hours: 6.5 },
    { title: "Tell support", hours: null },
  ],
  like: [9012],
};

/** The sheet, and a button that opens it again. */
function Page({ onClose, ...props }: Omit<ComponentProps<typeof TasksSheet>, "item" | "found" | "onFound">) {
  const [found, onFound] = useState<Found | null>(null);
  const [open, setOpen] = useState(true);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
    );
  return (
    <TasksSheet
      item={{ organization: "shop", id: 9063, title: "Pay with two cards" }}
      {...{ found, onFound, ...props }}
      onClose={() => {
        onClose();
        setOpen(false);
      }}
    />
  );
}

/** The sheet for #9063. `answers` are what Azure DevOps says to each Create, in turn. */
function show(...answers: (() => Promise<Made>)[]) {
  const sent: NewTasks[] = [];
  const read = vi.fn(async () => item);
  const split = vi.fn(async (): Promise<TaskSuggestion> => SUGGESTED);
  const teammates = vi.fn(async () => PEOPLE);
  const createTasks = vi.fn((_: unknown, asked: NewTasks) => {
    sent.push(asked);
    return answers[sent.length - 1]?.() ?? new Promise<Made>(() => {});
  });
  const calls = { onChanged: vi.fn(), onLate: vi.fn(), onClose: vi.fn() };
  const { unmount } = render(<Page items={{ read, split, teammates, createTasks }} {...calls} />);
  return { sent, read, split, teammates, ...calls, unmount };
}

const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const tick = (title: string) => fireEvent.click(screen.getByRole("checkbox", { name: `Make “${title}”` }));
const titles = () => screen.getAllByRole<HTMLInputElement>("textbox", { name: "Title" });
const ready = () => screen.findByRole("button", { name: /^Create 3 tasks/ });
const alert = async () => (await screen.findByRole("alert")).textContent;

it("makes only the ticked tasks, as you edited them, and only when you say so", async () => {
  const { sent, onChanged, onClose } = show(async () => ({ state: "sent", made: [9071, 9072] }));
  await ready();
  expect(screen.getByRole("status").textContent).toBe("Claude's suggestion, from the item and how #9012 was split");
  expect(screen.getByText("3 tasks, 9.5 h on 2, under #9063")).toBeTruthy();
  const [first] = titles();
  if (!first) throw new Error("no title");
  fireEvent.change(first, { target: { value: " Read both balances " } });
  fireEvent.change(screen.getByRole("textbox", { name: "Hours for “Tell support”" }), { target: { value: "0,5" } });
  // A title of its own by now.
  fireEvent.change(await screen.findByRole("combobox", { name: "Who gets “ Read both balances ”" }), {
    target: { value: "u2" },
  });
  tick("Take the gift card first");
  expect(screen.getByText("2 tasks, 3.5 h, under #9063")).toBeTruthy();
  expect(screen.getByRole("dialog").textContent).toContain("area and Sprint 52. Azure DevOps tells whoever gets one.");
  expect(sent).toEqual([]);
  press(/^Create 2 tasks/);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(sent).toEqual([
    {
      sprint: SPRINT,
      children: [9070],
      tasks: [
        { title: "Read both balances", hours: 3, who: "u2" },
        { title: "Tell support", hours: 0.5, who: null },
      ],
    },
  ]);
  expect(onChanged).toHaveBeenCalledOnce();
});

it("creates nothing while a title is empty, hours are no number, or nothing is ticked", async () => {
  const { sent } = show();
  const create = await ready();
  const off = () => (create as HTMLButtonElement).disabled;
  const hours = screen.getByRole("textbox", { name: "Hours for “Read the balance”" });
  fireEvent.change(hours, { target: { value: "a day" } });
  expect(off()).toBe(true);
  expect(hours.getAttribute("aria-invalid")).toBe("true");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", metaKey: true });
  expect(sent).toEqual([]);
  fireEvent.change(hours, { target: { value: "" } });
  expect(off()).toBe(false);
  fireEvent.change(titles()[0] as HTMLElement, { target: { value: " " } });
  expect(off()).toBe(true);
  for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
  expect(off()).toBe(true);
});

it("says which tasks exist when one is refused, and makes only the rest on the next try", async () => {
  const { sent, onChanged, onClose } = show(
    async () => ({ state: "refused", error: "Activity is needed.", mayNot: null, made: [9071] }),
    async () => ({ state: "sent", made: [9072] }),
  );
  await ready();
  press(/^Create 3 tasks/);
  expect(await alert()).toBe(
    "Azure DevOps didn't take “Take the gift card first”Activity is needed. #9071 was made before it.",
  );
  expect(onChanged).toHaveBeenCalledOnce();
  expect(screen.getByText("#9071").closest("li")?.textContent).toContain("Read the balance");
  tick("Take the gift card first");
  press(/^Create 1 task/);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(sent[1]).toEqual({
    sprint: SPRINT,
    children: [9070, 9071],
    tasks: [{ title: "Tell support", hours: null, who: null }],
  });
});

it("keeps a task that got no answer as it was sent, so the next try can find it", async () => {
  show(async () => ({ state: "unsure", error: "fetch failed", made: [] }));
  await ready();
  press(/^Create 3 tasks/);
  expect(await alert()).toContain("No answer came for “Read the balance”, so it may exist");
  expect(titles().map((t) => t.disabled)).toEqual([true, false, false]);
  expect(screen.getByRole("button", { name: /^Try again/ })).toBeTruthy();
});

it("reads the item again before another try when nothing could be sent", async () => {
  const { read, sent } = show(() => Promise.reject(new Error("#9063 has to be read again first")));
  await ready();
  press(/^Create 3 tasks/);
  expect(await alert()).toBe("Nothing was made now#9063 has to be read again first");
  press(/^Try again/);
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(read).toHaveBeenCalledTimes(2);
});

it("leaves only Close when the item went to another sprint", async () => {
  show(async () => ({ state: "changed", made: [] }));
  await ready();
  press(/^Create 3 tasks/);
  expect(await alert()).toContain("#9063 is in another sprint now");
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["CloseEsc"]);
});

it("says what came of it when the sheet was gone by then", async () => {
  let answer: (made: Made) => void = () => {};
  const { onLate, unmount } = show(() => new Promise((done) => (answer = done)));
  await ready();
  press(/^Create 3 tasks/);
  unmount();
  answer({ state: "refused", error: "No.", mayNot: null, made: [] });
  await waitFor(() =>
    expect(onLate).toHaveBeenCalledWith("Tasks for #9063: Azure DevOps didn't take “Read the balance”. No."),
  );
});

it("says why Claude couldn't suggest any, and asks again", async () => {
  const { split } = show();
  split.mockRejectedValueOnce(new Error("Claude took too long."));
  expect(await alert()).toBe("Couldn't suggest tasks. Claude took too long.");
  press(/^Try again/);
  await ready();
});

it("keeps what you made of the suggestion when you close it, until it is made", async () => {
  const { split } = show(async () => ({ state: "sent", made: [9071, 9072, 9073] }));
  await ready();
  fireEvent.change(titles()[0] as HTMLElement, { target: { value: "Read both balances" } });
  press(/^Cancel/);
  press(/^Open/);
  expect(titles()[0]?.value).toBe("Read both balances");
  expect(split).toHaveBeenCalledOnce();
  press(/^Create 3 tasks/);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  press(/^Open/);
  await ready();
  expect(split).toHaveBeenCalledTimes(2);
});

it("doesn't ask Claude when no task could be made, or the item's own tasks can't be read", async () => {
  item = { ...ITEM, readOnly: "any" };
  const { split } = show();
  expect(await alert()).toContain("lacks Work Items (Read & write)");
  item = { ...ITEM, related: { error: "Timed out" } };
  press(/^Try again/);
  // The keys keep acting in the sheet, though the button is gone.
  expect(document.activeElement?.closest("[role=dialog]")).not.toBeNull();
  expect(await alert()).toBe("Couldn't suggest tasks. Timed out");
  expect(split).not.toHaveBeenCalled();
});

it("still makes tasks for nobody when it can't be read who is in the team", async () => {
  const { read, teammates, sent } = show();
  teammates.mockRejectedValueOnce(new Error("Azure DevOps answered 503."));
  await ready();
  expect(await screen.findByText(/Couldn't read who is in the team. Azure DevOps answered 503./)).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  press(/^Cancel/);
  press(/^Open/);
  // Opened again, it asks again, for an item a new sign-in may have to read first.
  expect(await screen.findAllByRole("combobox")).toHaveLength(3);
  expect(read).toHaveBeenCalledTimes(2);
  press(/^Create 3 tasks/);
  await waitFor(() => expect(sent[0]?.tasks.map((task) => task.who)).toEqual([null, null, null]));
});

it("says how many tasks have hours when only some of the ticked tasks do", async () => {
  show();
  await ready();
  expect(screen.getByText("3 tasks, 9.5 h on 2, under #9063")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox", { name: "Hours for “Tell support”" }), { target: { value: "2" } });
  expect(screen.getByText("3 tasks, 11.5 h, under #9063")).toBeTruthy();
});
