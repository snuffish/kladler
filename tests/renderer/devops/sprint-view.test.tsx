// @vitest-environment jsdom

import {
  type KnownItem,
  type KnownSprint,
  type Moved,
  type Sprint,
  type SprintChoice,
  type SprintItem,
  type SprintName,
  type SprintRead,
  type SprintSize,
  type SprintWork,
  type Team,
  type TeamChoices,
  type Teammate,
  UNREACHABLE,
  type Work,
  type WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { Settings, SprintLook } from "../../../src/shared/settings.js";
import { findWord } from "../../helpers/find.js";
import { windowAt, windowOf } from "../../helpers/setup-ui-sdk.js";
import { NOTHING_WAITS } from "./no-outbox.js";
import { details } from "./work-item-details.js";

// As the window does for every view.
beforeAll(keepFocus);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
// jsdom has none, and an opened menu scrolls to its first item.
Element.prototype.scrollIntoView = () => {};

const NOW = new Date(2027, 0, 19, 12).getTime();
const TEAM = { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" };
const OTHER = { ...TEAM, id: "t2", name: "Checkout" };

const work = (id: number, daysAgo: number, over: Partial<SprintWork> = {}): SprintWork => ({
  id,
  type: "User Story",
  title: `Item ${id}`,
  state: "Doing",
  category: "inProgress",
  assigned: null,
  changed: new Date(2027, 0, 19 - daysAgo, 9).toISOString(),
  blocked: false,
  column: null,
  url: `https://dev.azure.com/shop/_workitems/edit/${id}`,
  ...over,
});
const item = (id: number, daysAgo: number, over: Partial<SprintItem> = {}): SprintItem => ({
  ...work(id, daysAgo),
  tasks: [],
  epic: null,
  ...over,
});
const finished = { state: "Shipped", category: "finished" } as const;
const ITEMS = [
  item(1, 7, { tasks: [work(11, 6, { title: "Alert rule" }), work(12, 9, finished)] }),
  item(2, 0, { assigned: { name: "Sam Nord", me: true } }),
  item(3, 8, finished),
];
const DATES: Record<number, [string, string]> = {
  50: ["2026-12-28", "2027-01-08"],
  51: ["2027-01-11", "2027-01-22"],
  52: ["2027-01-25", "2027-02-05"],
};
const name = (n: number): SprintName => ({
  id: `s${n}`,
  name: `Sprint ${n}`,
  path: `shop\\Sprint ${n}`,
  start: DATES[n]?.[0] ?? null,
  finish: DATES[n]?.[1] ?? null,
  when: n < 51 ? "past" : n === 51 ? "current" : "coming",
});
const sprint = (over: Partial<Sprint> = {}): Sprint => ({
  ...name(51),
  days: { gone: 6, all: 10 },
  stillBefore: "2027-01-14",
  columns: [],
  items: ITEMS,
  ...over,
});

const SYNCED: Work = {
  state: "synced",
  at: new Date(NOW).toISOString(),
  items: [],
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};

const readOf = (one: Sprint | null, team = TEAM): SprintRead => ({
  team,
  sprints: one ? [name(50), name(51), name(52)] : [],
  sprint: one,
});

/** The view as the window shows it, which keeps the open item. */
function View(props: Omit<ComponentProps<typeof DevOpsView>, "at" | "onAt">) {
  const [at, setAt] = useState(DEVOPS_START);
  // As when another of the window's views shows.
  if (props.work.state === "failed") return null;
  return <DevOpsView {...props} at={at} onAt={setAt} />;
}

let looks: Settings["sprintLooks"] = {};
let known: KnownSprint | null = null;
beforeEach(() => {
  known = null;
  looks = {};
});

/** DevOps with its Sprint tab open. `answers` are what Azure DevOps says to each read, the last one from then on. */
async function show(...answers: (SprintRead | Error)[]) {
  const first = answers[0];
  let pushLooks: (all: typeof looks) => void = () => {};
  let push: (team: Team | null) => void = () => {};
  const teams = vi.fn(
    async (): Promise<TeamChoices> => ({
      teams: [
        { ...TEAM, yours: { sprint: "Sprint 51", people: 6 } },
        { ...OTHER, yours: { sprint: null, people: 5 } },
        { ...TEAM, id: "t3", name: "Not mine", yours: null },
      ],
      failures: [],
    }),
  );
  const read = vi.fn(async (_id: string | null) => {
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return answer as SprintRead;
  });
  const calls = {
    onTeam: (fn: (team: Team | null) => void) => {
      push = fn;
      fn(first && "team" in first ? first.team : TEAM);
      return () => {};
    },
    read,
    known: async () => known,
    sizes: vi.fn(async (_ids: string[]): Promise<Record<string, SprintSize>> => ({})),
    teams,
    follow: vi.fn(async (team: Team) => push(team)),
    onLooks: (fn: typeof pushLooks) => {
      pushLooks = fn;
      fn(looks);
      return () => {};
    },
    look: vi.fn(async (team: string, look: SprintLook) => {
      looks = { ...looks, [team]: look };
      pushLooks(looks);
    }),
  };
  const words = { onWords: vi.fn(), onError: vi.fn(), onSignIn: vi.fn() };
  const claude = { sessions: [], onStart: vi.fn(), onSession: vi.fn() };
  const items = {
    known: vi.fn(async (): Promise<KnownItem | null> => null),
    read: vi.fn((_: { id: number }): Promise<WorkItemDetails> => new Promise(() => {})),
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    states: vi.fn(),
    sprints: vi.fn(async (): Promise<SprintChoice[]> => []),
    move: vi.fn(),
    edit: vi.fn(),
    link: vi.fn(),
    check: vi.fn(),
    history: vi.fn(),
    split: vi.fn(),
    teammates: vi.fn(async (): Promise<Teammate[]> => []),
    people: vi.fn(async () => []),
    linkables: vi.fn(async () => []),
    createTasks: vi.fn(),
    draft: vi.fn(),
    sumUp: vi.fn(),
  };
  const view = (work: Work) => (
    <View
      work={work}
      discussions={{ state: "syncing" }}
      onSetAside={() => {}}
      outbox={NOTHING_WAITS}
      now={NOW}
      onStandUp={vi.fn()}
      keeping={{ onKept: () => () => {}, keep: vi.fn() }}
      builds={[]}
      onFix={vi.fn()}
      items={items}
      claude={claude}
      search={{ find: vi.fn(), more: vi.fn() }}
      sprint={calls}
      onReadNow={vi.fn()}
      {...words}
    />
  );
  const { rerender } = render(view(SYNCED));
  expect(read).not.toHaveBeenCalled();
  // From the page itself, where the focus is while My work has no row.
  fireEvent.keyDown(document.body, { key: "Tab" });
  await waitFor(() => expect(screen.queryByText("Reading the sprint from Azure DevOps…")).toBeNull());
  // The keys and the words the window shows hear about the sprint in effects, which come after it shows.
  await act(async () => {});
  return {
    ...calls,
    ...words,
    ...claude,
    items,
    push: (team: Team) => act(async () => push(team)),
    work: (w: Work) => rerender(view(w)),
  };
}
const groups = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const row = (name: string) => screen.getByRole("button", { name }).closest("li") as HTMLElement;

it("shows what stands still, what moves and, on one line, what is done", async () => {
  const { onWords } = await show(readOf(sprint()));
  expect(groups()).toEqual(["One item hasn’t moved for six days.", "Standing still, 1", "Moving, 1"]);
  // The columns are named once, over the list.
  expect(screen.getAllByText("Moved")).toHaveLength(1);
  // The item's task moved after it did.
  expect(row("Item 1").textContent).toContain("Nothing moved for 6 days");
  expect(row("Item 1").textContent).toMatch(/1 of 26d$/);
  // Without tasks, its state by the team's own word.
  expect(row("Item 2").textContent).toContain("Doing");
  // How far the sprint is stands in words after the sentence; the bars beside it only draw them.
  expect(screen.getByText("1 of 3 items done, with 6 of 10 days gone.")).toBeTruthy();
  expect(onWords).toHaveBeenLastCalledWith({ crumb: "Sprint 51", status: "Sprint 51, 1 of 3 items done" });

  fireEvent.click(screen.getByRole("button", { name: "1 done" }));
  expect(groups()).toContain("Done, 1");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 3" }));
});

it("has what is done found with ⌘F, in the list and on the board, and shows it", async () => {
  await show(readOf(sprint()));
  const { count, field } = await findWord("Item 3");
  expect(count).toBe("1 of 1");
  expect(groups()).toContain("Done, 1");
  // The rows that come don't take the focus from the box.
  expect(document.activeElement).toBe(field);
});

it("has the board's folded column found with ⌘F", async () => {
  await show(readOf(boardSprint()));
  await press("b");
  const { count, field } = await findWord("Task 13");
  expect(count).toBe("1 of 1");
  expect(tasksIn("Released")).toEqual(["Task 13"]);
  expect(document.activeElement).toBe(field);
});

/** A task as an item's read has it. */
const near = (id: number, title: string, state: string, category: "proposed" | "inProgress" | "finished") => ({
  ...{ organization: "shop", id, type: "Task", title, state, category },
  assigned: null,
});
/** Item 1 as its read has it, with two tasks to do, one under way and two done. */
const withTasks = (id: number) =>
  details(id, {
    description: { format: "markdown", text: `What ${id} says` },
    related: {
      parent: null,
      children: [
        near(11, "Alert rule", "Doing", "inProgress"),
        near(12, "Runbook", "Shipped", "finished"),
        near(13, "Dashboard", "New", "proposed"),
        near(14, "Staging test", "New", "proposed"),
        near(15, "Measure", "Shipped", "finished"),
      ],
    },
  });

it("says only what is done of a sprint that the team gave no dates", async () => {
  await show(readOf(sprint({ start: null, finish: null, days: null })));
  expect(screen.getByText("1 of 3 items done.")).toBeTruthy();
});

it("keeps every item on one row: nothing opens under it, and L and H are the board's", async () => {
  await show(readOf(sprint()));
  const title = screen.getByRole("button", { name: "Item 1" });
  await waitFor(() => expect(document.activeElement).toBe(title));
  fireEvent.keyDown(title, { key: "l" });
  expect(title.getAttribute("aria-expanded")).toBeNull();
  expect(screen.queryByRole("button", { name: "Alert rule" })).toBeNull();
  expect(screen.queryByRole("button", { name: /here$/ })).toBeNull();
});

it("opens a task's page from the panel beside the list, and steps back through its parent item to the sprint", async () => {
  vi.stubGlobal("matchMedia", windowAt(1300));
  const { items, read } = await show(readOf(sprint()));
  items.read.mockImplementation(async ({ id }) => withTasks(id));
  const panel = screen.getByRole("complementary", { name: "#1" });
  fireEvent.click(await within(panel).findByRole("button", { name: /Alert rule/ }));
  expect(screen.queryByRole("heading", { name: "Payments" })).toBeNull();
  expect(screen.getByRole("button", { name: /#1/ })).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(screen.getByRole("heading", { name: "Item 1" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Sprint 51/ })).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 1" }));
  expect(read).toHaveBeenCalledTimes(1);
});

it("says blocked over standing still, for a task of the item too", async () => {
  await show(readOf(sprint({ items: [item(1, 6, { tasks: [work(11, 6, { blocked: true })] })] })));
  expect(row("Item 1").textContent).toContain("✗ Blocked");
  expect(row("Item 1").textContent).not.toContain("Nothing moved");
});

it("shows only yours when asked, and says when nothing is", async () => {
  await show(readOf(sprint()));
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  expect(groups()).toEqual(["Everything of yours moves.", "Moving, 1"]);
  cleanup();
  await show(readOf(sprint({ items: [item(1, 0)] })));
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  fireEvent.click(screen.getByRole("button", { name: "Show everyone’s" }));
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("offers the next sprint and the finder from a sprint without items, and All items without sprints", async () => {
  const { read } = await show(readOf(sprint({ items: [] })));
  fireEvent.keyDown(document.body, { key: "/" });
  const find = () => screen.queryByRole("textbox", { name: "Find by words or number" });
  expect(document.activeElement).toBe(find());
  cleanup();
  const next = await show(readOf(sprint({ items: [] })));
  fireEvent.click(screen.getByRole("button", { name: /^Show Sprint 52/ }));
  expect(next.read).toHaveBeenLastCalledWith("s52");
  expect(read).toHaveBeenCalledTimes(1);
  cleanup();
  await show(readOf(sprint({ items: [] })));
  fireEvent.click(screen.getByRole("button", { name: /^Find items to add/ }));
  expect(document.activeElement).toBe(find());
  cleanup();
  // A past sprint gets no more items.
  await show(readOf(sprint({ ...name(50), items: [] })));
  expect(screen.queryByRole("button", { name: /^Find items to add/ })).toBeNull();
  fireEvent.keyDown(document.body, { key: "/" });
  expect(find()).toBeNull();
  cleanup();
  await show(readOf(null));
  const tabs = screen.getByRole("tabpanel");
  fireEvent.click(within(tabs).getByRole("button", { name: "All items" }));
  expect(find()).toBeTruthy();
  expect(document.activeElement).not.toBe(find());
});

it("leaves / alone in a sprint with items", async () => {
  await show(readOf(sprint()));
  fireEvent.keyDown(document.body, { key: "/" });
  expect(screen.getByRole("tab", { name: "Sprint" }).getAttribute("aria-selected")).toBe("true");
});

it("says when a sprint has no items, a team no sprints, and that no team is picked", async () => {
  await show(readOf(sprint({ items: [] })));
  expect(screen.getByText("Sprint 51 has no items yet.")).toBeTruthy();
  cleanup();
  await show(readOf(null));
  expect(screen.getByText(/Payments doesn't work in sprints/)).toBeTruthy();
  cleanup();
  const { onSignIn, onWords, push } = await show({ team: null, sprints: [], sprint: null }, readOf(sprint()));
  expect(onWords).toHaveBeenLastCalledWith({ crumb: "Sprint", status: "No team followed" });
  fireEvent.click(screen.getByRole("button", { name: /Open Settings/ }));
  // With no argument: main can't take the click's event.
  expect(onSignIn).toHaveBeenCalledWith();
  // The team is picked in the Settings window.
  await push(TEAM);
  expect(await screen.findByRole("heading", { name: "Payments" })).toBeTruthy();
});

it("follows another of your teams from the header", async () => {
  const { follow, read } = await show(readOf(sprint()), readOf(null, OTHER));
  fireEvent.click(screen.getByRole("button", { name: "Team: shop / Payments" }));
  const menu = await screen.findByRole("menu", { hidden: true });
  fireEvent.click(await within(menu).findByRole("menuitem", { name: /^shop \/ Checkout/, hidden: true }));
  expect(within(menu).queryByText("shop / Not mine")).toBeNull();
  expect(follow).toHaveBeenCalledWith(OTHER);
  expect(await screen.findByRole("heading", { name: "Checkout" })).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
});

it("keeps the team beside the tabs on every tab, and names five keys with the way to all of them", async () => {
  await show(readOf(sprint()));
  const head = () => screen.getByRole("tablist").closest("header") as HTMLElement;
  const foot = () => screen.getByText("all keys").closest("footer")?.textContent;
  expect(within(head()).getByRole("link", { name: "Open in Azure DevOps" })).toBeTruthy();
  expect(foot()).toBe("JKnext, previous[]sprint before, afterVgroup, filter↵openSstart with Claude?all keys");
  fireEvent.keyDown(document.body, { key: "Tab", shiftKey: true });
  expect(screen.getByRole("tab", { name: /^My work/ }).getAttribute("aria-selected")).toBe("true");
  expect(within(head()).getByRole("button", { name: "Team: shop / Payments" })).toBeTruthy();
  expect(within(head()).getByRole("heading", { name: "Payments" })).toBeTruthy();
  expect(foot()).toBe("JKnext, previous↵openSstart with ClaudeUstand-up?all keys");
});

it("shows no team's sprint as another's while the new one can't be read", async () => {
  const { follow } = await show(readOf(sprint()), new Error("Azure DevOps answered 503."));
  await act(() => follow(OTHER));
  expect(await screen.findByText(/Couldn't read the sprint/)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Checkout" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
});

it("says in the menu which organization's teams couldn't be read, and asks again the next time", async () => {
  const { teams, onSignIn } = await show(readOf(sprint()));
  teams.mockResolvedValueOnce({ teams: [], failures: [{ organization: "club", error: "It answered 503." }] });
  const button = screen.getByRole("button", { name: "Team: shop / Payments" });
  fireEvent.click(button);
  expect(await screen.findByText("Couldn't read the teams in club. It answered 503.")).toBeTruthy();
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByRole("menuitem", { name: /^shop \/ Checkout/, hidden: true });
  fireEvent.click(screen.getByRole("menuitem", { name: "Another team…", hidden: true }));
  expect(onSignIn).toHaveBeenCalledWith();
});

it("offers a new sign-in when Azure DevOps refuses this one, and reads the sprint again after it", async () => {
  const { onSignIn, work } = await show({ refused: "Azure DevOps refused the sign-in" }, readOf(sprint()));
  fireEvent.click(screen.getByRole("button", { name: /Sign in again/ }));
  expect(onSignIn).toHaveBeenCalledWith();
  work({ state: "syncing" });
  expect(screen.queryByText(/refused the sign-in/)).toBeNull();
  work(SYNCED);
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("reads the refused sprint again after a new token for the same person", async () => {
  const { read, work } = await show({ refused: "Azure DevOps refused the sign-in" }, readOf(sprint()));
  work({ ...SYNCED, error: "Azure DevOps refused the sign-in", signInRefused: true });
  expect(read).toHaveBeenCalledTimes(1);
  work({ ...SYNCED });
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
  work({ ...SYNCED });
  expect(read).toHaveBeenCalledTimes(2);
});

it("keeps the sprint read before when a new read fails, and says why", async () => {
  await show(
    readOf(sprint()),
    new Error("Error invoking remote method 'sprint:read': Error: Azure DevOps answered 503."),
    readOf(sprint()),
  );
  fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
  const band = await screen.findByRole("status");
  expect(band.textContent).toContain("Azure DevOps answered with an error (503). This is what was read");
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
});

it("opens your teams from the page that says you have no access to this one", async () => {
  const noAccess = "You don't have access to the team Payments in shop, or it no longer exists";
  const { follow } = await show({ noAccess }, readOf(null, OTHER));
  expect(screen.getByText(`${noAccess}. Ask its administrator, or pick another team.`)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Pick another team" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /^shop \/ Checkout/, hidden: true }));
  expect(follow).toHaveBeenCalledWith(OTHER);
  expect(await screen.findByRole("heading", { name: "Checkout" })).toBeTruthy();
});

it("says why when the first read fails", async () => {
  await show(new Error("Azure DevOps answered 503 Service Unavailable for /shop: Try later."));
  expect(
    screen.getByText(
      "Couldn't read the sprint, and nothing was read before. Azure DevOps answered with an error (503). Try later.",
    ),
  ).toBeTruthy();
});

it("puts the focus on the first row once Try again brought it", async () => {
  await show(new Error("Azure DevOps answered 503."), readOf(sprint()));
  const again = screen.getByRole("button", { name: /Try again/ });
  again.focus();
  fireEvent.click(again);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 1" })));
});

it("is as it was after another of the window's views", async () => {
  const { work } = await show(readOf(sprint()));
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  fireEvent.click(screen.getByRole("button", { name: "Item 2" }));
  work({ state: "failed", error: "", signInRefused: false, offline: false, next: null });
  work(SYNCED);
  fireEvent.click(await screen.findByRole("button", { name: /Sprint/ }));
  expect(await screen.findByRole("button", { name: "Item 2" })).toBeTruthy();
  expect(groups()).toEqual(["Everything of yours moves.", "Moving, 1"]);
});

it("starts another team's sprint from its start, also when the teams share it", async () => {
  const { follow } = await show(readOf(sprint()), readOf(sprint(), OTHER));
  fireEvent.click(screen.getByRole("radio", { name: "Mine" }));
  await act(() => follow(OTHER));
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("opens a task from the picture of who has it", async () => {
  await show(readOf(boardSprint()));
  await press("b");
  fireEvent.click(within(column("Test")).getByTitle("Sam Nord"));
  expect(screen.queryByRole("heading", { name: "Payments" })).toBeNull();
});

it("goes to the sprint before and after with [ and ], and says how a past one went", async () => {
  const past = sprint({ ...name(50), items: [item(1, 12, finished), item(2, 12, finished), item(3, 12)] });
  const { read, onWords } = await show(readOf(sprint()), readOf(past), readOf(sprint()));
  fireEvent.keyDown(document.body, { key: "[" });
  // It is named at once; its items come when they are read, and never another sprint's under its name.
  expect(screen.getByText("Reading Sprint 50 from Azure DevOps…")).toBeTruthy();
  expect(onWords).toHaveBeenLastCalledWith({ crumb: "Sprint 50", status: "Reading Sprint 50…" });
  expect(await screen.findByText("Sprint 50 finished two of three items.")).toBeTruthy();
  expect(read).toHaveBeenLastCalledWith("s50");
  expect(groups()).toEqual(["Sprint 50 finished two of three items.", "Not finished, 1", "Done, 2"]);
  // A sprint that is over has its sentence only.
  expect(screen.queryByText(/days gone/)).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.getByRole("link", { name: /Open in Azure DevOps/ }).getAttribute("href")).toMatch(
    /taskboard\/Payments\/shop\/Sprint%2050$/,
  );
  // There is none before it.
  fireEvent.keyDown(document.body, { key: "[" });
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Next sprint" }));
  expect(await screen.findByText("One item hasn’t moved for six days.")).toBeTruthy();
});

it("lists the two sprints before this one, and the rest from Older sprints", async () => {
  const past = [47, 48, 49, 50].map((n) => ({ ...name(50), id: `s${n}`, name: `Sprint ${n}` }));
  const found = readOf(sprint());
  const { sizes } = await show({ ...found, sprints: [...past, name(51)] });
  sizes.mockRejectedValueOnce(new Error("Azure DevOps answered 503."));
  fireEvent.click(screen.getByRole("button", { name: "Sprint: Sprint 51" }));
  const menu = await screen.findByRole("menu", { hidden: true });
  const names = () =>
    within(menu)
      .getAllByRole("menuitem", { hidden: true })
      .map((c) => c.textContent?.slice(0, 9));
  expect(names()).toEqual(["Sprint 51", "Sprint 50", "Sprint 49", "Older spr"]);
  expect(sizes).toHaveBeenCalledExactlyOnceWith(["s49", "s50"]);
  expect(
    await within(menu).findByText("Couldn't count the items. Azure DevOps answered with an error (503)."),
  ).toBeTruthy();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Older sprints…", hidden: true }));
  await waitFor(() => expect(names()).toEqual(["Sprint 51", "Sprint 50", "Sprint 49", "Sprint 48", "Sprint 47"]));
});

it("lists no more than the latest sprints between two of them", async () => {
  const past = [47, 48, 49, 50].map((n) => ({ ...name(50), id: `s${n}`, name: `Sprint ${n}` }));
  const { sizes } = await show({ ...readOf(sprint({ ...name(50), items: [] })), sprints: [...past, name(52)] });
  fireEvent.click(screen.getByRole("button", { name: "Sprint: Sprint 50" }));
  await screen.findByRole("menu", { hidden: true });
  expect(sizes).toHaveBeenCalledExactlyOnceWith(["s49", "s50", "s52"]);
});

it("shows what isn't ready in a coming sprint, picked from the menu", async () => {
  const todo = { state: "New", category: "proposed" } as const;
  const items = [
    item(1, 1, { ...todo, missing: "tasks" }),
    item(2, 1, { ...todo, missing: "criteria" }),
    item(3, 1, { ...todo, missing: null }),
    item(4, 1, { missing: "tasks" }),
  ];
  const { sizes } = await show(readOf(sprint()), readOf(sprint({ ...name(52), items })));
  sizes.mockResolvedValueOnce({ s52: { items: 5, done: 0 }, s50: { items: 11, done: 9 } });
  fireEvent.click(screen.getByRole("button", { name: "Sprint: Sprint 51" }));
  await screen.findByText("28 Dec to 8 Jan, 9 of 11 done");
  expect(sizes).toHaveBeenCalledExactlyOnceWith(["s50", "s52"]);
  const menu = await screen.findByRole("menu", { hidden: true });
  const choices = within(menu).getAllByRole("menuitem", { hidden: true });
  expect(choices.map((c) => c.textContent)).toEqual([
    "Sprint 5225 Jan to 5 Feb, 5 items",
    "Sprint 5111 to 22 Jan, now✓",
    "Sprint 5028 Dec to 8 Jan, 9 of 11 done",
  ]);
  fireEvent.click(choices[0] as HTMLElement);
  expect(await screen.findByText("Sprint 52 has two items that aren’t ready.")).toBeTruthy();
  expect(groups().slice(1)).toEqual(["Not ready, 2", "Ready, 2"]);
  expect(row("Item 1").textContent).toContain("No tasks yet");
  expect(row("Item 2").textContent).toContain("No acceptance criteria");
});

it("says which sprint couldn't be read, and lets you go to another", async () => {
  await show(readOf(sprint()), new Error("Azure DevOps answered 503."), readOf(sprint()));
  fireEvent.keyDown(document.body, { key: "]" });
  expect(await screen.findByText("Couldn't read Sprint 52. Azure DevOps answered with an error (503).")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
  fireEvent.keyDown(document.body, { key: "[" });
  expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("starts a session from an item with the focus on S", async () => {
  const { onStart } = await show(readOf(sprint()));
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 1" }), { key: "s" });
  expect(onStart).toHaveBeenCalledExactlyOnceWith({ organization: TEAM.organization, id: 1 });
});

/** Picks an item of the View menu, which V opens and which stays open for more of what it shows. */
async function pick(role: "menuitemradio" | "menuitemcheckbox", name: string | RegExp) {
  if (!screen.queryByRole("menu", { hidden: true })) fireEvent.keyDown(document.body, { key: "v" });
  const menu = await screen.findByRole("menu", { hidden: true });
  await act(async () => void fireEvent.click(within(menu).getByRole(role, { name, hidden: true })));
}
const ANA = { name: "Ana Lind", me: false };
const SAM = { name: "Sam Nord", me: true };

it("groups the sprint by person, epic or type, and is the same after a restart and in another sprint", async () => {
  const items = [
    item(1, 0),
    item(2, 7, { assigned: ANA, type: "Bug" }),
    item(4, 0, { assigned: SAM, epic: "Fewer lost payments" }),
    item(3, 8, finished),
  ];
  await show(readOf(sprint({ items })));
  await pick("menuitemradio", "Person");
  expect(groups()).toEqual(["One item hasn’t moved for seven days.", "Sam Nord, 1", "Ana Lind, 1", "Nobody, 1"]);
  expect(row("Item 2").textContent).toContain("Nothing moved for 7 days");
  expect(screen.getByRole("button", { name: "1 done" })).toBeTruthy();
  await pick("menuitemradio", "Epic");
  expect(groups().slice(1)).toEqual(["Fewer lost payments, 1", "No epic, 2"]);
  await pick("menuitemradio", "Type");
  expect(groups().slice(1)).toEqual(["Bug, 1", "User Story, 2"]);
  cleanup();

  const past = sprint({ ...name(50), items: [item(1, 12, finished), item(2, 12)] });
  await show(readOf(sprint({ items })), readOf(past));
  expect(groups().slice(1)).toEqual(["Bug, 1", "User Story, 2"]);
  fireEvent.keyDown(document.body, { key: "[" });
  expect(await screen.findByText("Sprint 50 finished one of two items.")).toBeTruthy();
  expect(groups().slice(1)).toEqual(["User Story, 2"]);
  fireEvent.keyDown(document.body, { key: "v" });
  expect(await screen.findByText("Not finished, done")).toBeTruthy();
  // Whose they are is asked only of the current sprint.
  expect(screen.queryByRole("menuitemcheckbox", { name: "Only mine", hidden: true })).toBeNull();
});

it("hides the done items or all but bugs, and says when that hides everything", async () => {
  await show(readOf(sprint()));
  await pick("menuitemcheckbox", "Done items");
  expect(screen.queryByRole("button", { name: "1 done" })).toBeNull();
  expect(screen.getByRole("button", { name: /Group by progress, filtered/ })).toBeTruthy();
  await pick("menuitemcheckbox", "Only mine");
  expect(screen.getByRole("radio", { name: "Mine", checked: true })).toBeTruthy();
  await pick("menuitemcheckbox", "Bugs only");
  expect(screen.getByText("The View menu hides every item of yours in Sprint 51.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show them all" }));
  expect(await screen.findByRole("button", { name: "Item 2" })).toBeTruthy();
});

it("says when it can't remember how the sprint shows", async () => {
  const { look, onError } = await show(readOf(sprint()));
  look.mockRejectedValueOnce(new Error("The disk is full."));
  await pick("menuitemradio", "Type");
  expect(onError).toHaveBeenCalledWith("Couldn't remember how the sprint shows: The disk is full.");
});

it("shows the sprint read before when Azure DevOps can't be reached, with when that was", async () => {
  known = {
    at: new Date(NOW - 3 * 3_600_000).toISOString(),
    read: { team: TEAM, sprints: [name(51)], sprint: sprint() },
  };
  await show({ offline: "MoonVane can't reach Azure DevOps" });
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("You are offline. This is what was read at ");
  expect(screen.getByText("read 3h ago")).toBeTruthy();
});

/** Two items with tasks, one without, and a task on its own, on a board of the team's own. */
const boardSprint = () => {
  const on = (column: string, id: number, over: Partial<SprintWork> = {}) =>
    work(id, 0, { title: `Task ${id}`, column, ...over });
  return sprint({
    columns: [
      { name: "Ready", done: false },
      { name: "Building", done: false },
      { name: "Test", done: false },
      { name: "Released", done: true },
    ],
    items: [
      item(1, 0, {
        tasks: [on("Ready", 11, { assigned: ANA }), on("Test", 12, { assigned: SAM }), on("Released", 13, finished)],
      }),
      item(2, 0),
      // A task whose item isn't in the sprint can still have tasks of its own there.
      item(3, 0, { title: "Alone", column: "Ready", assigned: SAM, tasks: [on("Building", 31)] }),
      item(4, 0, { tasks: [on("Ready", 41)] }),
    ],
  });
};
const column = (name: string) => screen.getByRole("region", { name });
const tasksIn = (name: string) =>
  within(column(name))
    .queryAllByRole("button")
    .filter((b) => b.classList.contains("kd-list-title"))
    .map((b) => b.textContent);
const press = (key: string) =>
  act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key }));

it("shows the sprint as the team's board with B, and as its list again", async () => {
  const { look } = await show(readOf(boardSprint()));
  await press("b");
  expect(look).toHaveBeenLastCalledWith("shop/t1", expect.objectContaining({ mode: "board" }));
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
    "Ready 3",
    "Building 1",
    "Test 1",
  ]);
  expect(tasksIn("Ready")).toEqual(["Task 11", "Task 41", "Alone"]);
  // A card ends in its number and its item's title, so no heading names the item; a task on its own names none.
  const card = (name: string) => screen.getByRole("button", { name }).closest("li")?.textContent;
  expect(card("Task 31")).toBe("Task 31#31Alone");
  expect(card("Task 41")).toBe("Task 41#41Item 4");
  expect(card("Alone")).toMatch(/^Alone#3SN/);
  expect(column("Ready").querySelector("p")).toBeNull();
  // The item without tasks waits on one line in the column where work begins, as its state says.
  const line = within(column("Building")).getByRole("button", { name: /^1 item without tasks/ });
  expect(line.textContent).toBe("1 item without tasksDoing");
  expect(tasksIn("Building")).toEqual(["Task 31"]);
  // M on the line moves nothing: the line is no task.
  act(() => line.focus());
  await press("m");
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(line);
  expect(tasksIn("Building")).toEqual(["Task 31", "Item 2"]);
  expect(within(column("Building")).getByText("Without tasks")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
  expect(line.getAttribute("aria-expanded")).toBe("true");
  // Closed again, the pick it hides goes to the column's last task.
  fireEvent.click(line);
  expect(tasksIn("Building")).toEqual(["Task 31"]);
  expect(screen.getByRole("button", { name: "Task 31" }).getAttribute("aria-current")).toBe("true");
  await press("b");
  expect(screen.queryByRole("region", { name: "Ready" })).toBeNull();
  expect(screen.getByRole("button", { name: "Item 2" })).toBeTruthy();
});

it("goes from column to column with L and H, past an empty one", async () => {
  await show(readOf(boardSprint()));
  await press("b");
  const task = (name: string) => screen.getByRole("button", { name });
  expect(document.activeElement).toBe(task("Task 11"));
  await pick("menuitemcheckbox", "Only mine");
  task("Alone").focus();
  await press("l");
  expect(document.activeElement).toBe(task("Task 12"));
  await press("l");
  expect(document.activeElement).toBe(task("Task 12"));
  await press("h");
  expect(document.activeElement).toBe(task("Alone"));
});

it("reaches each of a team's seven columns with L and H in the team's order, and the line of one without tasks", async () => {
  vi.stubGlobal("matchMedia", windowOf(true));
  const names = ["New", "Ready", "Building", "Review", "Test", "Staging", "Released"];
  const on = (column: string, id: number) => work(id, 0, { title: `Task ${id}`, column });
  const seven = sprint({
    columns: names.map((name) => ({ name, done: name === "Released" })),
    items: [
      item(1, 0, {
        tasks: [on("New", 11), on("Building", 12), on("Review", 13), on("Staging", 14), on("Released", 15)],
      }),
      item(2, 0, { state: "Ready" }),
      item(3, 0, { state: "Idea", category: "proposed" }),
      item(4, 0, finished),
      item(5, 0, finished),
    ],
  });
  await show(readOf(seven));
  await press("b");
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.replace(/ \d+$/, ""))).toEqual(names);
  // An item without tasks stands in the column named as its state, else by what its state means.
  const line = (name: string) => within(column(name)).getByRole("button", { expanded: false }).textContent;
  expect(line("New")).toBe("1 item without tasksIdea");
  expect(line("Released")).toBe("2 items without tasksall Shipped");
  const at = () => document.activeElement?.textContent;
  expect(at()).toBe("Task 11");
  const across: (string | undefined)[] = [];
  for (const _ of names) {
    await press("l");
    across.push(at());
  }
  // Test holds nothing, so L goes past it; at the last column it stays.
  expect(across).toEqual([
    "1 item without tasksReady",
    "Task 12",
    "Task 13",
    "Task 14",
    "Task 15",
    "Task 15",
    "Task 15",
  ]);
  await press("h");
  expect(at()).toBe("Task 14");
});

it("starts a session from a task on the board with S, and names the board's own keys at its foot", async () => {
  const { onStart } = await show(readOf(boardSprint()));
  expect(screen.getByText("group, filter")).toBeTruthy();
  await press("b");
  expect(screen.queryByText("group, filter")).toBeNull();
  expect(screen.getByText("next column, previous")).toBeTruthy();
  await press("s");
  expect(onStart).toHaveBeenLastCalledWith({ organization: TEAM.organization, id: 11 });
});

it("moves a task without network from what was last read of it", async () => {
  const { items, onError } = await show(readOf(boardSprint()));
  items.read.mockRejectedValue(new Error("Azure DevOps answered 500"));
  items.states.mockResolvedValue([{ name: "In test", category: "inProgress" }]);
  await press("b");
  await press("m");
  expect(await screen.findByText(/Couldn't read where it can go/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("menu", { hidden: true }), { key: "Escape" });
  items.known.mockResolvedValue({ at: "", item: { ...details(11), title: "Task 11", state: "New" } });
  await press("m");
  // Any other failure shows, rather than what is old.
  expect(await screen.findByText(/answered 500/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("menu", { hidden: true }), { key: "Escape" });
  items.read.mockRejectedValue(new Error(UNREACHABLE));
  items.move.mockResolvedValue({ state: "waits" });
  await press("m");
  fireEvent.click(await screen.findByRole("menuitem", { name: /In test/, hidden: true }));
  fireEvent.click(screen.getByRole("button", { name: /^Send 1 change/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(items.move).toHaveBeenCalledTimes(1);
  expect(onError).not.toHaveBeenCalled();
});

/** The board, with task 11 at the sheet that moves it from Ready to Test, whose Send is answered with `answer`. */
async function toTest(answer: Moved, after: Sprint) {
  const shown = await show(readOf(boardSprint()), readOf(after));
  const { items } = shown;
  items.read.mockResolvedValue({ ...details(11), title: "Task 11", state: "New", rev: 4 });
  items.states.mockResolvedValue([
    { name: "New", category: "proposed" },
    { name: "In test", category: "inProgress" },
  ]);
  items.move.mockResolvedValue(answer);
  await press("b");
  expect(items.read).not.toHaveBeenCalled();
  await press("m");
  await screen.findByRole("menuitem", { name: /In test/, hidden: true });
  // A click in the menu doesn't open the task under it.
  fireEvent.click(screen.getByRole("menuitem", { name: /In test/, hidden: true }));
  expect(screen.getByRole("dialog", { name: "Move #11 to In test" }).textContent).toContain("New to In test");
  expect(items.move).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^Send 1 change/ }));
  return shown;
}
const task11 = () => screen.getByRole("button", { name: "Task 11" });

it("moves a task on the board with M once Send is pressed, and shows it in its new column", async () => {
  const after = boardSprint();
  const [first] = after.items;
  if (first?.tasks[0]) first.tasks[0].column = "Test";
  const { items, read } = await toTest({ state: "sent" }, after);
  await waitFor(() => expect(tasksIn("Test")).toEqual(["Task 11", "Task 12"]));
  expect(items.move.mock.calls[0]?.[1]).toMatchObject({ rev: 4, from: "New", to: "In test" });
  expect(tasksIn("Ready")).toEqual(["Task 41", "Alone"]);
  expect(read).toHaveBeenCalledTimes(2);
  // The sheet gives the focus back once it is gone, which the read doesn't wait for.
  await waitFor(() => expect(document.activeElement).toBe(task11()));
});

const REFUSED: Moved = { state: "refused", error: "Rule Error", mayNot: null, asks: [] };

it("leaves a task where it stands when its move is refused, and reads it and the sprint again", async () => {
  const { read, items } = await toTest(REFUSED, boardSprint());
  expect((await screen.findByRole("alert")).textContent).toContain("Rule Error");
  // Main moves only what it has read with this sign-in, so Try again needs it.
  expect(items.read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
  expect(tasksIn("Ready")).toContain("Task 11");
  await waitFor(() => expect(document.activeElement).toBe(task11()));
});

it("keeps the sheet and its comment when a read puts the task in another column, and after another task was picked", async () => {
  const after = boardSprint();
  const [first] = after.items;
  if (first?.tasks[0]) first.tasks[0].column = "Test";
  await toTest(REFUSED, after);
  await waitFor(() => expect(within(column("Ready")).queryByText("Task 11")).toBeNull());
  const comment = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Comment" });
  fireEvent.change(comment(), { target: { value: "Ready to try" } });
  fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
  await waitFor(() => expect(document.activeElement).toBe(task11()));
  act(() => screen.getByRole("button", { name: "Task 12" }).focus());
  act(() => task11().focus());
  await press("m");
  fireEvent.click(await screen.findByRole("menuitem", { name: /In test/, hidden: true }));
  expect(comment().value).toBe("Ready to try");
});

it("says why a task on the board can't be moved, in its menu, and goes back to the task", async () => {
  const { items, read } = await show(readOf(boardSprint()));
  await press("b");
  items.read.mockResolvedValue({ ...details(11), readOnly: "any" });
  await press("m");
  expect((await screen.findByRole("alert", { hidden: true })).textContent).toContain("Work Items (Read & write)");
  // The menu's keys are not the board's.
  await press("l");
  await press("Escape");
  await waitFor(() => expect(document.activeElement).toBe(task11()));
  expect(items.states).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
});

it("unfolds what is done, opens a task's page, and comes back to the task", async () => {
  await show(readOf(boardSprint()));
  await press("b");
  fireEvent.click(screen.getByRole("button", { name: "Released 1, show them" }));
  expect(tasksIn("Released")).toEqual(["Task 13"]);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Task 13" }));
  fireEvent.click(screen.getByRole("button", { name: "Task 12" }));
  expect(screen.queryByRole("region", { name: "Released" })).toBeNull();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  expect(tasksIn("Released")).toEqual(["Task 13"]);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Task 12" }));
});

it("shows only your tasks on the board, and groups them by person or not at all", async () => {
  await show(readOf(boardSprint()));
  await press("b");
  await pick("menuitemradio", "Person");
  expect(column("Ready").textContent).toMatch(/Sam Nord.*Alone.*Ana Lind.*Task 11.*Nobody.*Task 41/);
  await pick("menuitemradio", "Nothing");
  expect(screen.getByRole("button", { name: /Not grouped/ })).toBeTruthy();
  expect(tasksIn("Ready")).toEqual(["Task 11", "Alone", "Task 41"]);
  // Nothing on the board is hidden by what the list hides.
  expect(screen.queryByRole("menuitemcheckbox", { name: "Bugs only", hidden: true })).toBeNull();
  await pick("menuitemcheckbox", "Only mine");
  // An empty column stays, as its name and its count alone.
  expect(column("Building").textContent).toBe("Building 0");
  expect(tasksIn("Ready")).toEqual(["Alone"]);
  expect(tasksIn("Test")).toEqual(["Task 12"]);
});

it("counts the finished items without tasks behind the fold, and opens on them when nothing else is done", async () => {
  const on = (column: string, id: number) => work(id, 0, { title: `Task ${id}`, column });
  const columns = [
    { name: "Ready", done: false },
    { name: "Released", done: true },
  ];
  await show(readOf(sprint({ columns, items: [item(1, 0, { tasks: [on("Ready", 11)] }), item(2, 0, finished)] })));
  await press("b");
  fireEvent.click(screen.getByRole("button", { name: "Released 1, show them" }));
  expect(tasksIn("Released")).toEqual(["Item 2"]);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
});

it("shows every column beside the others in an ultrawide window, what is done too", async () => {
  vi.stubGlobal("matchMedia", windowOf(true));
  await show(readOf(boardSprint()));
  await press("b");
  expect(tasksIn("Released")).toEqual(["Task 13"]);
  expect(screen.queryByRole("button", { name: "Released 1, show them" })).toBeNull();
});

it("shows the picked task beside the board in a wide window, with what it is for, and moves it from there", async () => {
  vi.stubGlobal("matchMedia", windowOf(true));
  const { items, onStart } = await show(readOf(boardSprint()));
  const said = (text: string) => ({ format: "markdown" as const, text });
  const story = { ...{ organization: "shop", id: 1, type: "Story", title: "Fewer lost orders" }, assigned: null };
  const parent = {
    ...story,
    state: "Active",
    category: "inProgress" as const,
    criteria: said("- One email\n- No double charge"),
  };
  items.read.mockImplementation(async ({ id }) =>
    details(id, { description: said(`What ${id} says`), related: { parent, children: [] } }),
  );
  await press("b");
  const panel = screen.getByRole("complementary", { name: "#11" });
  expect(await within(panel).findByText("What 11 says")).toBeTruthy();
  const wanted = within(panel).getByRole("list", { name: "What it has to make true" });
  expect(
    within(wanted)
      .getAllByRole("listitem")
      .map((li) => li.textContent),
  ).toEqual(["One email", "No double charge"]);
  fireEvent.click(within(panel).getByRole("button", { name: /^Start with Claude/ }));
  expect(onStart).toHaveBeenLastCalledWith({ organization: TEAM.organization, id: 11 });
  // Move is there alone, not on the card too.
  expect(screen.getAllByRole("button", { name: /^Move/ })).toEqual([
    within(panel).getByRole("button", { name: /^Move/ }),
  ]);
  items.states.mockResolvedValue([{ name: "In test", category: "inProgress" }]);
  await press("m");
  fireEvent.click(await screen.findByRole("menuitem", { name: /In test/, hidden: true }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Move #11 to In test" })).getByRole("button", { name: /^Cancel/ }),
  );
  act(() => screen.getByRole("button", { name: "Task 12" }).focus());
  expect(await screen.findByText("What 12 says")).toBeTruthy();
  expect(screen.queryByRole("complementary", { name: "#11" })).toBeNull();
  // One click only shows a task there, also on who has it, which leaves the keys with the task.
  fireEvent.click(screen.getByRole("button", { name: "Task 11" }), { detail: 1 });
  expect(screen.getByRole("complementary", { name: "#11" })).toBeTruthy();
  const sam = within(column("Test")).getByTitle("Sam Nord");
  fireEvent.click(sam, { detail: 1 });
  expect(document.activeElement).toBe(sam.closest("li")?.querySelector(".kd-list-title"));
  expect(screen.getByRole("complementary")).toBeTruthy();
  fireEvent.doubleClick(sam);
  expect(screen.queryByRole("region", { name: "Test" })).toBeNull();
  await press("Escape");
  fireEvent.doubleClick(screen.getByRole("button", { name: "Task 12" }));
  expect(screen.queryByRole("region", { name: "Test" })).toBeNull();
  await press("Escape");
  fireEvent.click(await screen.findByRole("button", { name: "Fewer lost orders" }));
  expect(await screen.findByText("What 1 says")).toBeTruthy();
});

it("shows the picked item beside the sprint's list when the window has room, and follows the pick", async () => {
  vi.stubGlobal("matchMedia", windowAt(1300));
  const { items } = await show(readOf(sprint()));
  items.read.mockImplementation(async ({ id }) => withTasks(id));
  const panel = within(screen.getByRole("complementary", { name: "#1" }));
  expect(await panel.findByText("What 1 says")).toBeTruthy();
  // Its tasks stand under their states, what is to start first; what is done is one line until it is opened.
  const stages = () => panel.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  expect(stages().slice(0, 2)).toEqual(["New, 2", "Doing, 1"]);
  expect(panel.queryByRole("button", { name: /Runbook/ })).toBeNull();
  // Opened with the keys, the line hands the focus to the first task it showed.
  const line = panel.getByRole("button", { name: "2 done" });
  act(() => line.focus());
  fireEvent.click(line);
  expect(stages().slice(0, 3)).toEqual(["New, 2", "Doing, 1", "Done, 2"]);
  expect(document.activeElement).toBe(panel.getByRole("button", { name: /Runbook/ }));
  act(() => screen.getByRole("button", { name: "Item 2" }).focus());
  expect(await within(screen.getByRole("complementary", { name: "#2" })).findByText("What 2 says")).toBeTruthy();
  expect(screen.queryByRole("complementary", { name: "#1" })).toBeNull();
  // The line of what is done has no item to show, and the panel's room stays.
  act(() => screen.getByRole("button", { name: "1 done" }).focus());
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(screen.getByText("What is done shows when you open this line.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Item 2" }), { detail: 1 });
  expect(screen.getByRole("complementary", { name: "#2" })).toBeTruthy();
  fireEvent.doubleClick(screen.getByRole("button", { name: "Item 2" }));
  expect(screen.queryByRole("complementary", { name: "#2" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Item 2" })).toBeTruthy();
});

it("says why the picked task couldn't be read beside the board", async () => {
  vi.stubGlobal("matchMedia", windowOf(true));
  const { items } = await show(readOf(boardSprint()));
  items.read.mockRejectedValue(new Error("Azure DevOps answered 500"));
  await press("b");
  expect(await screen.findByText("Couldn't read what it says: Azure DevOps answered 500")).toBeTruthy();
});

it("has Claude suggest the tasks of an item that has none, with T or its button, and comes back to it", async () => {
  const waits = item(4, 0, { category: "proposed", state: "New", missing: "tasks" });
  const { items, read } = await show(readOf(sprint({ items: [...ITEMS, waits] })));
  items.read.mockResolvedValue(details(4, { sprint: "shop\\Sprint 51" }));
  items.split.mockResolvedValue({ tasks: [{ title: "Read the balance", hours: null }], like: [] });
  items.createTasks.mockResolvedValue({ state: "sent", made: [5] });
  const row = screen.getByRole("button", { name: waits.title });
  // An item that has tasks, or needs none yet, has nothing to split.
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 1" }), { key: "t" });
  expect(screen.queryByRole("dialog")).toBeNull();
  act(() => row.focus());
  fireEvent.keyDown(row, { key: "t" });
  fireEvent.click(await screen.findByRole("button", { name: /^Create 1 task/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(items.createTasks.mock.calls[0]?.[0]).toEqual({ organization: "shop", id: 4 });
  expect(read).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(document.activeElement).toBe(row));
  fireEvent.click(screen.getByRole("button", { name: /^Tasks\s+for Item 4/ }));
  expect(screen.getByRole("dialog", { name: "Tasks for #4" })).toBeTruthy();
});

it("stops M on .kd-board-bare from opening Move in the ItemPanel beside the board", async () => {
  vi.stubGlobal("matchMedia", windowOf(true));
  const bare = item(9, 1, { category: "proposed", state: "New", tasks: [] });
  const baseSprint = boardSprint();
  const { items } = await show(readOf({ ...baseSprint, items: [...baseSprint.items, bare] }));
  items.read.mockResolvedValue(details(1));
  await press("b");
  const readyCol = await screen.findByRole("region", { name: "Ready" });
  const line = within(readyCol).getByRole("button", { name: /1 item without tasks/ });
  line.focus();
  fireEvent.keyDown(line, { key: "m" });
  expect(screen.queryByRole("menu", { name: "Move to" })).toBeNull();
});

it("preserves the parent item in the back-stack when opening a task from Sprint's ItemPanel", async () => {
  vi.stubGlobal("matchMedia", windowOf(true));
  const { items } = await show(readOf(sprint()));
  items.read.mockResolvedValue(
    details(1, {
      related: {
        parent: null,
        children: [
          {
            organization: "shop",
            id: 50,
            type: "Task",
            title: "Sub task",
            state: "Doing",
            category: "inProgress",
            assigned: null,
          },
        ],
      },
    }),
  );
  const panel = await screen.findByRole("complementary", { name: "#1" });
  fireEvent.click(await within(panel).findByRole("button", { name: /Sub task/ }));
  expect(await screen.findByRole("button", { name: /^#1/ })).toBeTruthy();
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  expect(await screen.findByRole("heading", { name: "Item 1" })).toBeTruthy();
});

it("opens a right-click context menu on Sprint rows with Open, Start with Claude, Move, and Copy link", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const { items } = await show(readOf(sprint()));
  items.read.mockResolvedValue(details(1));
  items.states.mockResolvedValue([{ name: "Active", category: "inProgress" }]);
  items.sprints.mockResolvedValue([]);
  const row = screen.getByRole("button", { name: "Item 1" });
  fireEvent.contextMenu(row);
  const menu = await screen.findByRole("menu", { name: /#1/ });
  expect(within(menu).getByRole("menuitem", { name: /Open/ })).toBeTruthy();
  expect(within(menu).getByRole("menuitem", { name: /Start with Claude/ })).toBeTruthy();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Copy link" }));
  expect(writeText).toHaveBeenCalledWith(ITEMS[0]?.url);
  fireEvent.contextMenu(row);
  fireEvent.click(await screen.findByRole("menuitem", { name: /Move/ }));
  expect(await screen.findByRole("menuitem", { name: /Active/ })).toBeTruthy();
});

it("places items without tasks in the column mapped to their state when column names differ from states", async () => {
  const { boardOf } = await import("../../../src/renderer/devops/sprint/board-columns.js");
  const columns = [
    { name: "Ready", done: false, states: ["New"] },
    { name: "Building", done: false, states: ["Active"] },
    { name: "Code review", done: false, states: ["Ready for test"] },
    { name: "Released", done: true, states: ["Closed"] },
  ];
  const base = ITEMS[1];
  if (!base) throw new Error("expected fixture item");
  const bare = (id: number, state: string, category: "proposed" | "inProgress" | "finished") => ({
    ...base,
    id,
    title: `Story ${id}`,
    state,
    category,
    column: null,
    tasks: [],
  });
  const board = boardOf(
    columns,
    [bare(10, "Active", "inProgress"), bare(11, "Ready for test", "inProgress"), bare(12, "Closed", "finished")],
    { mine: false, group: "item" },
  );
  expect(board.open.map((c) => [c.name, c.bare.map((i) => i.id)])).toEqual([
    ["Ready", []],
    ["Building", [10]],
    ["Code review", [11]],
  ]);
  expect(board.done.map((c) => [c.name, c.bare.map((i) => i.id)])).toEqual([["Released", [12]]]);
});
