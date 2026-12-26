// @vitest-environment jsdom

import {
  type Discussion,
  type Discussions,
  type ExplainedBuild,
  type FoundItem,
  type Move,
  type Moved,
  type SprintChoice,
  type StandUp,
  type StateChoice,
  UNREACHABLE,
  type Waits,
  type Work,
  type WorkItemDetails,
  type WorkItemKey,
  type WorkItemRow,
  type WorkTrouble,
} from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { DevOpsView, MyWork } from "../../../src/renderer/devops/DevOpsView.js";
import {
  allSessions,
  groupWork,
  headline,
  sessionFor,
  sessionsOf,
  workWords,
} from "../../../src/renderer/devops/groups.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";
import type { SearchBridge } from "../../../src/shared/ipc.js";
import { windowAt } from "../../helpers/setup-ui-sdk.js";
import { NOTHING_WAITS } from "./no-outbox.js";
import { details } from "./work-item-details.js";

// As the window does for every view.
beforeAll(keepFocus);

/** A window at least 2000px wide, or a narrower one. */
const wide = (is: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches: is, addEventListener: vi.fn(), removeEventListener: vi.fn() }));

beforeEach(() => wide(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NOW = Date.parse("2026-12-22T12:00:00Z");
const DAY = 24 * 60 * 60_000;

const item = (id: number, days: number, over: Partial<WorkItemRow> = {}): WorkItemRow => ({
  organization: "shop",
  project: "Payments",
  id,
  type: "Task",
  title: `Item ${id}`,
  state: "Doing",
  category: "inProgress",
  sprint: "Payments\\Sprint 51",
  changed: new Date(NOW - days * DAY).toISOString(),
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
  ...over,
});

const read = (
  items: WorkItemRow[],
  over: Partial<WorkTrouble & Pick<Extract<Work, { state: "synced" }>, "at" | "failures">> = {},
): Work =>
  ({
    state: "synced",
    at: new Date(NOW - 60_000).toISOString(),
    items,
    failures: [],
    error: null,
    signInRefused: false,
    offline: false,
    next: null,
    ...over,
  }) as Work;

const never = () => new Promise<never>(() => {});

type Keeping = ComponentProps<typeof DevOpsView>["keeping"];
const onKept: Keeping["onKept"] = (fn) => {
  fn({});
  return () => {};
};

/** What the other tabs show and ask for; nothing answers. */
const OTHERS = {
  discussions: { state: "syncing" } as Discussions,
  onSetAside: () => {},
  outbox: NOTHING_WAITS,
  sprint: {
    onTeam: () => () => {},
    read: never,
    known: never,
    sizes: never,
    teams: never,
    follow: never,
    onLooks: () => () => {},
    look: never,
  },
  search: { find: never, more: never },
  onWords: () => {},
  claude: { sessions: [], onStart: () => {}, onSession: () => {} },
  onStandUp: never,
  keeping: { onKept, keep: never },
  builds: [],
  onFix: () => {},
  onError: () => {},
};

/** The view as the window shows it, which keeps the open item. */
function View(props: Omit<ComponentProps<typeof DevOpsView>, "at" | "onAt">) {
  const [at, setAt] = useState(DEVOPS_START);
  return <DevOpsView {...props} at={at} onAt={setAt} />;
}

const ITEMS = {
  known: async () => null,
  read: never,
  start: vi.fn(),
  picture: vi.fn(),
  organizations: vi.fn(),
  comment: vi.fn(),
  states: vi.fn(),
  sprints: vi.fn(),
  move: vi.fn(),
  edit: vi.fn(),
  link: vi.fn(),
  check: vi.fn(),
  history: vi.fn(),
  split: vi.fn(),
  teammates: vi.fn(),
  people: vi.fn(async () => []),
  linkables: vi.fn(async () => []),
  createTasks: vi.fn(),
  draft: vi.fn(),
  sumUp: vi.fn(),
};

function show(
  work: Work,
  read: (key: WorkItemKey) => Promise<WorkItemDetails> = never,
  find: SearchBridge["find"] = never,
  sessions: readonly SessionEntry[] = [],
  standUp: () => Promise<StandUp> = never,
  builds: readonly ExplainedBuild[] = [],
) {
  const onWords = vi.fn();
  const onReadNow = vi.fn();
  const onSignIn = vi.fn();
  const onFix = vi.fn();
  const claude = { sessions, onStart: vi.fn(), onSession: vi.fn() };
  const items = {
    known: async () => null,
    read,
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    states: vi.fn(),
    sprints: vi.fn(),
    move: vi.fn(),
    edit: vi.fn(),
    link: vi.fn(),
    check: vi.fn(),
    history: vi.fn(),
    split: vi.fn(),
    teammates: vi.fn(),
    people: vi.fn(async () => []),
    linkables: vi.fn(async () => []),
    createTasks: vi.fn(),
    draft: vi.fn(),
    sumUp: vi.fn(),
  };
  render(
    <View
      work={work}
      now={NOW}
      items={items}
      {...OTHERS}
      onStandUp={standUp}
      builds={builds}
      onFix={onFix}
      claude={claude}
      search={{ find, more: never }}
      onWords={onWords}
      onReadNow={onReadNow}
      onSignIn={onSignIn}
    />,
  );
  return { onReadNow, onSignIn, onWords, onFix, items, ...claude };
}

// Outside the view, where the focus is when it has no row.
const press = () => fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });

it("groups your items by what their state means, by its own name, with its type and sprint", () => {
  show(
    read([
      item(1, 1),
      item(2, 2, { state: "Redo", category: "proposed", sprint: "Payments" }),
      item(3, 3, { state: "Klar för test", category: "resolved", type: "Bug" }),
      item(4, 47),
    ]),
  );
  const groups = screen.getAllByRole("region").slice(1);
  expect(groups.map((g) => [g.getAttribute("aria-labelledby") && within(g).getByRole("heading").textContent])).toEqual([
    ["In progress, 1"],
    ["Next, 1"],
    ["Waiting for others, 1"],
    ["Untouched for over a month, 1"],
  ]);
  expect(within(groups[2] as HTMLElement).getByRole("listitem").textContent).toBe("Item 3#3Klar för testSprint 513d");
  expect(within(groups[2] as HTMLElement).getByRole("img", { name: "Bug" })).toBeTruthy();
  expect(within(groups[1] as HTMLElement).getByRole("listitem").textContent).toBe("Item 2#2Redo2d");
  expect(screen.getByRole("heading", { name: "1 in progress, 1 to start next." })).toBeTruthy();
  // The columns' names stand once, over the list, and not in any group's own heading.
  const list = document.querySelector(".kd-list") as HTMLElement;
  expect(list.firstElementChild?.textContent).toBe("StateSprintMoved");
  expect(list.textContent?.match(/Moved/g)).toHaveLength(1);
});

it("says so when there is nothing to start", () => {
  expect(headline(groupWork([item(1, 1, { category: "resolved" })], NOW, [], [], {}, []))).toEqual({
    lead: "Nothing to start right now.",
    rest: null,
  });
  expect(headline(groupWork([item(1, 1, { category: "proposed" })], NOW, [], [], {}, []))).toEqual({
    lead: "Nothing in progress, 1 to start next.",
    rest: null,
  });
});

it("is named by the open item in the breadcrumb and status bar", () => {
  const open = [
    { organization: "shop", id: 8801, title: "Fewer lost orders" },
    { organization: "shop", id: 9012, title: "Retry" },
  ];
  expect(workWords(read([item(1, 1)]), [], null)).toEqual({ status: "1 open item", crumb: null });
  expect(workWords(read([item(1, 1)]), open, null)).toEqual({ status: "#9012", crumb: "#9012 Retry" });
  expect(workWords({ state: "signed-out" }, [], null)).toEqual({ status: "Nothing read yet", crumb: null });
});

it("keeps one row in the Tab order: the one last moved to", () => {
  show(read([item(1, 1), item(2, 2)]));
  const [first, second] = ["Item 1", "Item 2"].map((name) => screen.getByRole("button", { name }));
  expect([first?.tabIndex, second?.tabIndex]).toEqual([0, -1]);
  fireEvent.focus(second as HTMLElement);
  expect([first?.tabIndex, second?.tabIndex]).toEqual([-1, 0]);
});

it("opens an item in place of the list, and Esc goes back to its row", () => {
  show(read([item(1, 1), item(2, 2)]));
  const row = screen.getByRole("button", { name: "Item 2" });
  row.focus();
  fireEvent.click(row);
  expect(screen.getByRole("heading", { name: "Item 2" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
});

it("goes back from an item's parent to the item, then to the list", async () => {
  const details = ({ id }: WorkItemKey): WorkItemDetails => ({
    ...item(id, 1),
    rev: 1,
    assigned: null,
    createdBy: { name: "Anna" },
    description: null,
    criteria: null,
    steps: null,
    severity: null,
    foundIn: null,
    remaining: null,
    related: {
      parent: { ...item(9, 1, { title: "Fewer lost orders" }), assigned: null, criteria: null },
      children: [],
    },
    comments: [],
    branches: [],
    pulls: [],
    morePulls: 0,
    attachments: [],
    failed: null,
  });
  show(read([item(1, 1)]), async (key) => details(key));
  fireEvent.click(screen.getByRole("button", { name: "Item 1" }));
  fireEvent.click(await screen.findByRole("button", { name: /Fewer lost orders/ }));
  fireEvent.click(screen.getByRole("button", { name: /^#1/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^My work/ }));
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
});

it("shows the item last moved to beside the list in a wide window, and opens it from there", async () => {
  wide(true);
  const asked: number[] = [];
  show(read([item(1, 1), item(2, 2), item(3, 3)]), (key) => {
    asked.push(key.id);
    return new Promise(() => {});
  });
  expect(screen.getByRole("region", { name: "#1" })).toBeTruthy();
  // Moving on through the rows reads only the one it stops at.
  fireEvent.focus(screen.getByRole("button", { name: "Item 2" }));
  fireEvent.focus(screen.getByRole("button", { name: "Item 3" }));
  await vi.waitFor(() => expect(asked).toEqual([3]));
  fireEvent.click(within(screen.getByRole("region", { name: "#3" })).getByRole("button", { name: /^Open/ }));
  expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
  expect(screen.getByRole("button", { name: /^My work/ })).toBeTruthy();
});

/** The view in a wide window, what it asked to read, and a way to show it a later read of the list. */
function showBeside(work: Work) {
  wide(true);
  const asked: number[] = [];
  const items = {
    known: async () => null,
    read: (key: WorkItemKey) => {
      asked.push(key.id);
      return new Promise<WorkItemDetails>(() => {});
    },
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    states: vi.fn(),
    sprints: vi.fn(),
    move: vi.fn(),
    edit: vi.fn(),
    link: vi.fn(),
    check: vi.fn(),
    history: vi.fn(),
    split: vi.fn(),
    teammates: vi.fn(),
    people: vi.fn(async () => []),
    linkables: vi.fn(async () => []),
    createTasks: vi.fn(),
    draft: vi.fn(),
    sumUp: vi.fn(),
  };
  const view = (now: Work) => (
    <View
      work={now}
      now={NOW}
      items={items}
      {...OTHERS}
      discussions={discussed([])}
      onReadNow={vi.fn()}
      onSignIn={vi.fn()}
    />
  );
  const { rerender } = render(view(work));
  return { asked, later: (now: Work) => rerender(view(now)) };
}

const said = (text: string) => ({ format: "markdown" as const, text });

it("shows the picked item in a panel beside My work when the window has room, and opens its page from there", async () => {
  vi.stubGlobal("matchMedia", windowAt(1440));
  const asked: number[] = [];
  const task = { ...{ organization: "shop", type: "Task", assigned: null }, state: "Doing" };
  show(read([item(1, 1), item(2, 2), item(3, 3)]), async ({ id }) => {
    asked.push(id);
    return details(id, {
      ...{
        description: said(`What ${id} says`),
        assigned: { name: "Sam Nord", you: true },
        sprint: "Payments\\Sprint 51",
      },
      related: {
        parent: null,
        children: [
          { ...task, id: 11, title: "Alert rule", category: "inProgress" },
          { ...task, id: 12, title: "Queue", state: "Done", category: "finished" },
        ],
      },
    });
  });
  const panel = screen.getByRole("complementary", { name: "#1" });
  expect(await within(panel).findByText("What 1 says")).toBeTruthy();
  expect(within(panel).getByText("You · Sprint 51 · 1 of 2 tasks done")).toBeTruthy();
  // What is left of it stands under its state, and what is done on one line.
  expect(within(panel).getByRole("heading", { name: "Doing, 1" })).toBeTruthy();
  expect(within(panel).getByRole("button", { name: /Alert rule/ })).toBeTruthy();
  expect(within(panel).queryByRole("button", { name: /Queue/ })).toBeNull();
  expect(within(panel).getByRole("button", { name: "1 done" })).toBeTruthy();
  // Only the widest window has the whole item beside the list.
  expect(screen.queryByRole("region", { name: "#1" })).toBeNull();
  // Moving on through the rows reads only the one it stops at.
  fireEvent.focus(screen.getByRole("button", { name: "Item 2" }));
  fireEvent.focus(screen.getByRole("button", { name: "Item 3" }));
  expect(await screen.findByText("What 3 says")).toBeTruthy();
  expect(asked).toEqual([1, 3]);
  fireEvent.click(within(screen.getByRole("complementary", { name: "#3" })).getByRole("button", { name: /^Open/ }));
  expect(screen.getByRole("heading", { name: "Item 3" })).toBeTruthy();
  expect(screen.queryByRole("complementary", { name: "#3" })).toBeNull();
  fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
  // A task of it opens over the item, so Esc comes back to the item first.
  fireEvent.click(await screen.findByRole("button", { name: /Alert rule/ }));
  expect(screen.getByRole("button", { name: /^#3/ })).toBeTruthy();
});

it("has no panel beside My work in a narrow window, where Enter opens the page as before", () => {
  vi.stubGlobal("matchMedia", windowAt(1000));
  show(read([item(1, 1)]));
  expect(screen.queryByRole("complementary")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Item 1" }));
  expect(screen.getByRole("heading", { name: "Item 1" })).toBeTruthy();
});

const clickOnce = (el: Element) => fireEvent.click(el, { detail: 1 });

it.each([1440, 2560])(
  "reads an item beside My work on one click, and opens it on a double-click or Enter (%i px)",
  (px) => {
    vi.stubGlobal("matchMedia", windowAt(px));
    show(read([item(1, 1), item(2, 2), item(3, 45)]));
    const beside = (id: number) => screen.queryByRole(px < 2000 ? "complementary" : "region", { name: `#${id}` });
    const row = (id: number) => screen.getByRole("button", { name: `Item ${id}` });
    const isPage = () => screen.queryByRole("button", { name: /^My work/ }) !== null;
    // The last one is an old item, whose row can open in place.
    for (const id of [2, 3]) {
      clickOnce(row(id));
      expect(beside(id)).toBeTruthy();
      expect(isPage()).toBe(false);
      fireEvent.doubleClick(row(id));
      expect(isPage()).toBe(true);
      fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    }
    // Enter clicks without a pointer.
    fireEvent.click(row(2), { detail: 0 });
    expect(isPage()).toBe(true);
  },
);

it("opens an item on one click where nothing shows beside My work", () => {
  vi.stubGlobal("matchMedia", windowAt(1000));
  show(read([item(1, 1)]));
  clickOnce(screen.getByRole("button", { name: "Item 1" }));
  expect(screen.getByRole("heading", { name: "Item 1" })).toBeTruthy();
});

/** A discussion on item `id` where Anna asks you something. */
function asks(id: number, mention: Discussion["mention"] = "old"): Discussion {
  const created = new Date(NOW - 2 * 3_600_000).toISOString();
  return {
    ...{ organization: "shop", project: "Payments", id, type: "Task", title: `Item ${id}`, waits: "you" },
    comments: [{ id: 1, author: { name: "Anna Lind" }, text: said("In which language?"), created, edited: false }],
    with: { name: "Anna Lind" },
    comment: { id: 1, author: { name: "Anna Lind" }, text: "In which language?", created },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    mention,
  };
}
const discussed = (items: Discussion[]): Discussions => ({
  ...{ state: "synced", at: new Date(NOW).toISOString(), items, failures: [] },
  ...{ error: null, signInRefused: false, offline: false, next: null },
});

it("lists an item with a comment that waits for you under Needs you, by who asks, until you say Not now", () => {
  const work = read([item(1, 1), item(2, 2), item(3, 3)]);
  const view = (items: Discussion[] | null) => (
    <View
      work={work}
      now={NOW}
      items={ITEMS}
      {...OTHERS}
      discussions={items ? discussed(items) : { state: "syncing" }}
      onReadNow={vi.fn()}
      onSignIn={vi.fn()}
    />
  );
  // Your items are read before their discussions, whose first read still decides which row the view opens on.
  const { rerender } = render(view(null));
  expect(screen.getByRole("button", { name: "Item 1" }).getAttribute("aria-current")).toBe("true");
  rerender(view([asks(2)]));
  expect(screen.getByRole("heading", { name: "1 needs you: a comment." })).toBeTruthy();
  expect(screen.getByText("Then 2 in progress.")).toBeTruthy();
  const needs = screen.getByRole("region", { name: /^Needs you, 1/ });
  expect(within(needs).getByRole("listitem").textContent).toBe("Item 2#2Anna Lind asks youSprint 512d");
  // It stands there only, and is the row the view opens on.
  expect(screen.getAllByRole("button", { name: "Item 2" })).toHaveLength(1);
  expect(within(needs).getByRole("button", { name: "Item 2" }).getAttribute("aria-current")).toBe("true");
  expect(within(screen.getByRole("region", { name: /^In progress, 2/ })).getAllByRole("listitem")).toHaveLength(2);
  rerender(view([asks(2, "aside")]));
  expect(screen.queryByRole("region", { name: /^Needs you/ })).toBeNull();
  expect(screen.getByRole("heading", { name: "3 in progress." })).toBeTruthy();
});

it("counts comments and failed builds in its sentence, and an item with both is one row", () => {
  const items = [item(1, 1), item(2, 2), item(3, 3), item(4, 4, { category: "proposed" })];
  const groups = groupWork(items, NOW, [], [failed({ items: [1] })], {}, [asks(1), asks(2), asks(3)]);
  expect(groups[0]).toMatchObject({ title: "Needs you", items: [{ id: 2 }, { id: 3 }], failed: [{ item: { id: 1 } }] });
  expect(headline(groups)).toEqual({
    lead: "3 need you: 2 comments and a failed build.",
    rest: "Then 1 to start next.",
  });
  expect(headline(groupWork(items, NOW, [], [], {}, [asks(1), asks(2)])).lead).toBe("2 need you: comments.");
  // The row of one with a session opens the session, so it stays where it is.
  const withClaude = groupWork(items, NOW, [session("a")], [], {}, [asks(2), asks(3)]);
  expect(withClaude.map((g) => [g.title, g.items.map((i) => i.id)]).slice(0, 2)).toEqual([
    ["Needs you", [3]],
    ["With Claude", [2]],
  ]);
});

it("shows the comment that waits for you in the panel, with Not now on X and Move on M, each asking first", async () => {
  vi.stubGlobal("matchMedia", windowAt(1440));
  const waits = asks(1);
  const onSetAside = vi.fn();
  const states = vi.fn(async () => [{ name: "In test", category: "inProgress" as const }]);
  const move = vi.fn();
  const sprints = async () => [];
  const items = { ...ITEMS, read: async ({ id }: WorkItemKey) => details(id), states, sprints, move };
  render(
    <View
      work={read([item(1, 1), item(2, 2)])}
      now={NOW}
      items={items}
      {...OTHERS}
      discussions={discussed([waits])}
      onSetAside={onSetAside}
      onReadNow={vi.fn()}
      onSignIn={vi.fn()}
    />,
  );
  const panel = screen.getByRole("complementary", { name: "#1" });
  expect(within(panel).getByText("In which language?")).toBeTruthy();
  // The other row has no discussion, so nothing waits beside it.
  fireEvent.focus(screen.getByRole("button", { name: "Item 2" }));
  expect(screen.queryByText("In which language?")).toBeNull();
  const row = screen.getByRole("button", { name: "Item 1" });
  act(() => row.focus());
  // A click in the field to answer stays there; one anywhere else in the panel gives the keys back to the list.
  const field = await within(screen.getByRole("complementary", { name: "#1" })).findByRole("textbox");
  fireEvent.mouseDown(field);
  act(() => field.focus());
  fireEvent.mouseUp(field);
  expect(document.activeElement).toBe(field);
  fireEvent.mouseDown(screen.getByText("In which language?"));
  fireEvent.mouseUp(document.body);
  expect(document.activeElement).toBe(row);
  await act(async () => void fireEvent.keyDown(row, { key: "m" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /In test/, hidden: true }));
  const sheet = screen.getByRole("dialog", { name: "Move #1 to In test" });
  expect(move).not.toHaveBeenCalled();
  fireEvent.click(within(sheet).getByRole("button", { name: /^Cancel/ }));
  await waitFor(() => expect(document.activeElement).toBe(row));
  fireEvent.keyDown(row, { key: "x" });
  expect(onSetAside).toHaveBeenCalledWith(waits, true);
});

it("shows the picked item beside All items too", async () => {
  vi.stubGlobal("matchMedia", windowAt(1440));
  const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };
  const one = (id: number): FoundItem => ({
    ...{ organization: "shop", project: "Payments", id, type: "Bug", title: `Refund ${id}`, state: "New" },
    ...{ category: "proposed", sprint: "Payments", parent: null, assigned: null, url: "https://dev.azure.com/x" },
    ...{ created: new Date(NOW).toISOString(), changed: new Date(NOW).toISOString() },
  });
  show(
    read([]),
    async ({ id }) => details(id, { description: said(`What ${id} says`) }),
    async () => ({ team, total: 2, old: null, items: [one(1), one(2)], rest: [] }),
  );
  fireEvent.click(screen.getByRole("tab", { name: "All items" }));
  expect(await screen.findByText("What 1 says")).toBeTruthy();
  fireEvent.focus(screen.getByRole("button", { name: "Refund 2" }));
  expect(await within(screen.getByRole("complementary", { name: "#2" })).findByText("What 2 says")).toBeTruthy();
  clickOnce(screen.getByRole("button", { name: "Refund 1" }));
  expect(screen.getByRole("complementary", { name: "#1" })).toBeTruthy();
  fireEvent.doubleClick(screen.getByRole("button", { name: "Refund 2" }));
  expect(screen.queryByRole("complementary", { name: "#2" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Refund 2" })).toBeTruthy();
});

it("reads the item beside the list again when the list was read again", async () => {
  const { asked, later } = showBeside(read([item(1, 1)]));
  await vi.waitFor(() => expect(asked).toEqual([1]));
  later(read([item(1, 0, { state: "In review" })], { at: new Date(NOW).toISOString() }));
  await vi.waitFor(() => expect(asked).toEqual([1, 1]));
});

it("keeps the item beside the list when another one comes first", () => {
  const { later } = showBeside(read([item(1, 1), item(2, 2)]));
  later(read([item(2, 0), item(1, 1)]));
  expect(screen.getByRole("region", { name: "#1" })).toBeTruthy();
});

it("leaves the keys with the list when the item beside it is clicked", () => {
  showBeside(read([item(1, 1), item(2, 2)]));
  act(() => screen.getByRole("button", { name: "Item 2" }).focus());
  const beside = within(screen.getByRole("region", { name: "#2" }));
  // A press moves focus to the nearest element around it that takes it, and may end anywhere, as when text is marked.
  for (const [pressed, ended] of [
    [beside.getByText("Reading #2…"), document.body],
    [beside.getByRole("button", { name: /Open/ }), beside.getByRole("button", { name: /Open/ })],
  ] as const) {
    fireEvent.mouseDown(pressed);
    act(() => pressed.closest<HTMLElement>("button, [tabindex]")?.focus());
    fireEvent.mouseUp(ended);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
  }
});

it("says each state of its own: reading, nothing yours, no sign-in", () => {
  show({ state: "syncing" });
  expect(screen.getByText("Reading your work items from Azure DevOps…")).toBeTruthy();
  cleanup();
  show(read([]));
  expect(screen.getByText("Nothing in Azure DevOps is yours right now.")).toBeTruthy();
  cleanup();
  const { onReadNow, onSignIn } = show({ state: "signed-out" });
  fireEvent.click(screen.getByRole("button", { name: /^Open Settings/ }));
  expect(onSignIn).toHaveBeenCalledExactlyOnceWith();
  press();
  expect(onReadNow).not.toHaveBeenCalled();
});

it("gives the picked row the focus as the rows come, when an item that closed left it on the window", () => {
  const view = (work: Work) => (
    <main tabIndex={-1}>
      <View {...OTHERS} onReadNow={() => {}} onSignIn={() => {}} work={work} now={NOW} items={ITEMS} />
    </main>
  );
  const { rerender } = render(view({ state: "syncing" }));
  screen.getByRole("main").focus();
  rerender(view(read([item(4, 1)])));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 4" }));
});

it("says that nobody waits for you once your discussions say so, and goes to the sprint", () => {
  const actions = { onReadNow: () => {}, onSignIn: () => {} };
  const view = (discussions: Work) => (
    <View {...OTHERS} {...actions} work={read([])} discussions={discussions as Discussions} now={NOW} items={ITEMS} />
  );
  const failures = [{ organization: "shop", error: "Azure DevOps answered 503.", partial: false }];
  const { rerender } = render(view(read([], { failures })));
  expect(screen.getByText("Nothing in Azure DevOps is yours right now.")).toBeTruthy();
  rerender(view(read([])));
  expect(screen.getByText("Nothing in Azure DevOps is yours right now, and nobody waits for you.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "See the sprint" }));
  expect(screen.getByRole("tab", { name: "Sprint" }).getAttribute("aria-selected")).toBe("true");
});

it("says why nothing could be read, and tries again on its button and key", () => {
  const { onReadNow } = show({
    state: "failed",
    error: "Azure DevOps answered 503.",
    signInRefused: false,
    offline: false,
    next: null,
  });
  expect(screen.getByText(/nothing was read before\. Azure DevOps answered with an error \(503\)\./)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Try again/ }));
  press();
  expect(onReadNow).toHaveBeenCalledTimes(2);
});

it("asks for a new sign-in when Azure DevOps refused this one", () => {
  const { onSignIn } = show({
    state: "failed",
    error: "Azure DevOps refused the sign-in",
    signInRefused: true,
    offline: false,
    next: null,
  });
  expect(screen.queryByRole("button", { name: /^Try again/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Sign in again/ }));
  expect(onSignIn).toHaveBeenCalledExactlyOnceWith();
});

it("keeps the last items under why a later read failed", () => {
  show(read([item(1, 1)], { error: "Azure DevOps answered 503." }));
  expect(screen.getByRole("status").textContent).toContain("Azure DevOps answered with an error (503).");
  expect(screen.getByText("read 1m ago")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Item 1" })).toBeTruthy();
  cleanup();
  show(read([item(1, 1)], { failures: [{ organization: "club", error: "503", partial: false }] }));
  expect(screen.getByRole("status").textContent).toContain("club couldn't be read.");
});

it("leaves Tab to the page while signed out, with My work's tab picked", () => {
  show({ state: "signed-out" });
  expect(fireEvent.keyDown(document.body, { key: "Tab" })).toBe(true);
  expect(screen.getByRole("tab", { name: "My work" }).getAttribute("aria-selected")).toBe("true");
});

it("finds in All items, and comes back from an item to the same words and row", async () => {
  const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };
  const one = (id: number): FoundItem => ({
    ...{ organization: "shop", project: "Payments", id, type: "Bug", title: `Refund ${id}`, state: "New" },
    ...{ category: "proposed", sprint: "Payments", parent: null, assigned: null, url: "https://dev.azure.com/x" },
    ...{ created: new Date(NOW).toISOString(), changed: new Date(NOW).toISOString() },
  });
  const find = vi.fn(async () => ({ team, total: 2, old: null, items: [one(1), one(2)], rest: [] }));
  const { onWords, onReadNow } = show(read([]), never, find);
  expect(find).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "All items" }));
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Find by words or number" });
  fireEvent.change(field, { target: { value: "refund" } });
  await screen.findByRole("heading", { name: "2 items with “refund”." });
  // The window hears about it in an effect, which comes after the heading shows.
  await waitFor(() =>
    expect(onWords).toHaveBeenLastCalledWith({ crumb: "All items", status: "2 items with “refund”" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Refund 2" }));
  const asked = find.mock.calls.length;
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Find by words or number" }).value).toBe("refund");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Refund 2" }));
  expect(find).toHaveBeenCalledTimes(asked);
  await act(async () => void press());
  expect(find).toHaveBeenCalledTimes(asked + 1);
  expect(onReadNow).not.toHaveBeenCalled();
  // What was found stays when a new read fails, and says why.
  find.mockRejectedValueOnce(new Error("Azure DevOps answered 503."));
  await act(async () => void press());
  expect(screen.getByText("Azure DevOps answered with an error (503).")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Refund 2" })).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Try again/ })));
  expect(screen.queryByText(/answered with an error/)).toBeNull();
});

it("starts a session from the row with the focus on S, in each tab", async () => {
  const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };
  const found: FoundItem = {
    ...{ organization: "shop", project: "Payments", id: 7, type: "Bug", title: "Refund 7", state: "New" },
    ...{ category: "proposed", sprint: "Payments", parent: null, assigned: null, url: "https://dev.azure.com/x" },
    ...{ created: new Date(NOW).toISOString(), changed: new Date(NOW).toISOString() },
  };
  const find = async () => ({ team, total: 1, old: null, items: [found], rest: [] });
  const { onStart } = show(read([item(1, 1), item(2, 2)]), never, find);
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 2" }), { key: "s" });
  expect(onStart).toHaveBeenLastCalledWith({ organization: "shop", id: 2 });
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 1" }), { key: "s", ctrlKey: true });
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 1" }), { key: "s", repeat: true });
  expect(onStart).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("tab", { name: "All items" }));
  fireEvent.keyDown(await screen.findByRole("button", { name: "Refund 7" }), { key: "s" });
  expect(onStart).toHaveBeenLastCalledWith({ organization: "shop", id: 7 });
});

const session = (id: string, over: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name: "Stop retries", ring: "working", status: "Working", age: "2m", path: "~/shop" },
  ...{ item: { organization: "shop", id: 2 } },
  ...over,
});

it("lists items with an open session first, by what the session does, which opens it", () => {
  const open = [
    session("a", { done: true }),
    session("b", { stopped: true }),
    session("c", { item: { organization: "other", id: 1 } }),
    session("d"),
  ];
  const { onStart, onSession } = show(read([item(1, 1), item(2, 2)]), never, never, allSessions(open));
  expect(screen.getByRole("heading", { name: "1 with Claude, 1 in progress." })).toBeTruthy();
  const [first] = screen.getAllByRole("region").slice(1);
  expect(within(first as HTMLElement).getByRole("heading").textContent).toBe("With Claude, 1");
  expect(within(first as HTMLElement).getByRole("button", { name: "Item 2" })).toBeTruthy();
  fireEvent.click(within(first as HTMLElement).getByRole("button", { name: "Working in “Stop retries”" }));
  expect(onSession).toHaveBeenCalledExactlyOnceWith("d");
  // S goes there too, instead of starting another.
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 2" }), { key: "s" });
  expect(onSession).toHaveBeenCalledTimes(2);
  expect(onStart).not.toHaveBeenCalled();
});

it("counts a session that is starting, and a plan's earlier phase, as open", () => {
  const phase = session("a", { item: { organization: "shop", id: 1 } });
  const open = allSessions([session("b", { stopped: true, starting: true, earlierPhases: [phase] })]);
  expect(sessionFor({ organization: "shop", id: 1 }, open)?.id).toBe("a");
  expect(sessionFor({ organization: "shop", id: 2 }, open)?.id).toBe("b");
});

it("goes to the newest of a plan's earlier phases that is still open", () => {
  const phases = [session("2"), session("1")];
  const all = allSessions([session("3", { done: true, earlierPhases: phases })]);
  expect(sessionsOf({ organization: "shop", id: 2 }, all).map((s) => s.id)).toEqual(["3", "2", "1"]);
  expect(sessionFor({ organization: "shop", id: 2 }, all)?.id).toBe("2");
});

it("keeps the focus on a row that moves to another group as its session starts", async () => {
  const view = (sessions: readonly SessionEntry[]) => (
    <Claude value={{ sessions, onStart: vi.fn(), onSession: vi.fn() }}>
      <MyWork
        builds={[]}
        waiting={[]}
        kept={{}}
        onKeep={vi.fn()}
        unfolded={null}
        linked={null}
        onUnfold={vi.fn()}
        onFix={vi.fn()}
        onLate={vi.fn()}
        onMove={vi.fn()}
        mine={[item(1, 1), item(2, 2)]}
        readAt=""
        items={ITEMS}
        now={NOW}
        picked="shop/2"
        onPick={vi.fn()}
        onOpen={vi.fn()}
      />
    </Claude>
  );
  const { rerender } = render(view([]));
  screen.getByRole("button", { name: "Item 2" }).focus();
  rerender(view([session("a")]));
  await Promise.resolve();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Item 2" }));
});

it("waits for what you kept, so the first row is the one picked", () => {
  let push: Parameters<Keeping["onKept"]>[0] = () => {};
  const keeping: Keeping = {
    onKept: (fn) => {
      push = fn;
      return () => {};
    },
    keep: never,
  };
  const [kept, next] = [item(4, 47), item(1, 1, { category: "proposed" })];
  render(
    <View
      {...OTHERS}
      items={ITEMS}
      now={NOW}
      keeping={keeping}
      onReadNow={vi.fn()}
      onSignIn={vi.fn()}
      work={read([next, kept])}
    />,
  );
  act(() => push({ "shop/4": kept.changed }));
  expect(screen.getByRole("button", { name: "Item 4" }).tabIndex).toBe(0);
});

it("asks whether an old item is still yours, and keeps it until it changes", async () => {
  let push: Parameters<Keeping["onKept"]>[0] = () => {};
  const keep = vi.fn(async () => {});
  const onKept = (fn: typeof push) => {
    push = fn;
    return () => {};
  };
  const keeping = { onKept, keep };
  const onError = vi.fn();
  const props = { ...OTHERS, items: ITEMS, now: NOW, keeping, onError, onReadNow: vi.fn(), onSignIn: vi.fn() };
  const old = item(4, 47);
  const { rerender } = render(<View {...props} work={read([item(1, 1), old])} />);
  act(() => push({}));
  const row = () => screen.getByRole("button", { name: "Item 4" });
  act(() => row().focus());
  expect(screen.getByText("open, close here")).toBeTruthy();
  // Y answers only what the open row asks.
  fireEvent.keyDown(row(), { key: "y" });
  expect(keep).not.toHaveBeenCalled();
  fireEvent.keyDown(row(), { key: "l" });
  expect(row().getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText(/^Is this still yours to do\? Nothing has happened since \d+ \w+( \d+)?\.$/)).toBeTruthy();
  fireEvent.keyDown(row(), { key: "h" });
  expect(screen.queryByRole("button", { name: /^Keep it/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open Item 4 here" }));
  fireEvent.keyDown(row(), { key: "y" });
  expect(keep).toHaveBeenCalledExactlyOnceWith({ organization: "shop", id: 4, changed: old.changed });
  act(() => push({ "shop/4": old.changed }));
  expect(screen.getByRole("heading", { name: "In progress, 2" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: /^Untouched/ })).toBeNull();
  await Promise.resolve();
  expect(document.activeElement).toBe(row());
  expect(screen.queryByText("open, close here")).toBeNull();
  // It changed, and then stood for over a month again.
  rerender(<View {...props} work={read([item(1, 1), item(4, 40)])} />);
  expect(screen.getByRole("heading", { name: "Untouched for over a month, 1" })).toBeTruthy();

  keep.mockRejectedValueOnce(new Error("the disk is full"));
  fireEvent.keyDown(row(), { key: "l" });
  fireEvent.click(screen.getByRole("button", { name: /^Keep it/ }));
  await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("Couldn't keep #4: the disk is full"));
});

const OLD_ITEM = details(4, {
  assigned: { name: "Mikael Ros", you: true },
  title: "Item 4",
  sprint: "Payments\\Sprint 46",
});

/** An old item, open in place, as the item it is read as says, with the moves that were sent. */
async function openedOld(over: Partial<WorkItemDetails> = {}) {
  const details = { ...OLD_ITEM, ...over };
  const onError = vi.fn();
  const items = {
    ...ITEMS,
    read: vi.fn(async () => details),
    states: vi.fn(
      async (): Promise<StateChoice[]> => [
        { name: "Doing", category: "inProgress" },
        { name: "Done", category: "finished" },
        { name: "Removed", category: "finished" },
      ],
    ),
    sprints: vi.fn(
      async (): Promise<SprintChoice[]> => [
        { kind: "sprint", name: "Sprint 52", path: "Payments\\Sprint 52" },
        { kind: "backlog", name: "Backlog", path: "Payments" },
      ],
    ),
    move: vi.fn(async (_: WorkItemKey, __: Move): Promise<Moved | Waits> => ({ state: "sent" })),
  };
  render(
    <View
      {...OTHERS}
      items={items}
      onError={onError}
      now={NOW}
      onReadNow={vi.fn()}
      onSignIn={vi.fn()}
      work={read([item(1, 1), item(4, 47)])}
    />,
  );
  const row = () => screen.getByRole("button", { name: "Item 4" });
  act(() => row().focus());
  fireEvent.keyDown(row(), { key: "l" });
  return { items, row, onError };
}

it("moves an old item to the backlog or closes it, only once its sheet is sent", async () => {
  const { items, row } = await openedOld();
  fireEvent.keyDown(row(), { key: "b" });
  expect(screen.getByText("Reading where it can go…")).toBeTruthy();
  const sheet = await screen.findByRole("dialog", { name: "Move #4 to Backlog" });
  expect(items.move).not.toHaveBeenCalled();
  fireEvent.click(within(sheet).getByRole("button", { name: /^Send 2 changes/ }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(items.move.mock.calls[0]?.[1]).toMatchObject({
    unassign: true,
    what: "sprint",
    from: "Payments\\Sprint 46",
    to: "Payments",
  });
  // The sheet gives the focus back just after it has gone.
  await vi.waitFor(() => expect(document.activeElement).toBe(row()));

  fireEvent.click(screen.getByRole("button", { name: /^Close it/ }));
  expect(await screen.findByRole("dialog", { name: "Move #4 to Done" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(items.move).toHaveBeenCalledTimes(1);
});

it("closes the sheet of an old item whose move waits for a connection, without an error", async () => {
  const { items, row, onError } = await openedOld();
  fireEvent.keyDown(row(), { key: "b" });
  const sheet = await screen.findByRole("dialog", { name: "Move #4 to Backlog" });
  items.move.mockResolvedValue({ state: "waits" });
  items.read.mockRejectedValue(new Error(UNREACHABLE));
  fireEvent.click(within(sheet).getByRole("button", { name: /^Send 2 changes/ }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(items.read).toHaveBeenCalledTimes(2);
  expect(onError).not.toHaveBeenCalled();
});

it("says in the row why an old item can't be moved, and asks nothing of a row you closed", async () => {
  const { items, row } = await openedOld({ readOnly: "any" });
  const why = async () => (await screen.findByRole("alert")).textContent;
  fireEvent.keyDown(row(), { key: "x" });
  expect(await why()).toBe("Nothing was sent. This sign-in may not change work items here.");
  items.read.mockResolvedValue({ ...OLD_ITEM, state: "Done" });
  items.states.mockResolvedValueOnce([{ name: "Done", category: "finished" }]);
  fireEvent.keyDown(row(), { key: "x" });
  await vi.waitFor(async () => expect(await why()).toBe("Nothing was sent. It is Done already."));
  items.read.mockResolvedValue({ ...OLD_ITEM, assigned: null });
  items.sprints.mockResolvedValueOnce([]);
  fireEvent.keyDown(row(), { key: "b" });
  await vi.waitFor(async () => expect(await why()).toContain("of another project than the team you follow"));
  // Main leaves out where the item is.
  items.sprints.mockResolvedValueOnce([{ kind: "sprint", name: "Sprint 52", path: "Payments\\Sprint 52" }]);
  fireEvent.keyDown(row(), { key: "b" });
  await vi.waitFor(async () => expect(await why()).toContain("It is in the backlog already."));

  // When it is yours in the backlog (or another project), B asks to take you off it.
  items.read.mockResolvedValue(OLD_ITEM);
  items.sprints.mockResolvedValueOnce([{ kind: "sprint", name: "Sprint 52", path: "Payments\\Sprint 52" }]);
  fireEvent.keyDown(row(), { key: "b" });
  const sheet = await screen.findByRole("dialog", { name: "Take you off #4" });
  expect(within(sheet).getByRole("button", { name: /^Send 1 change/ })).toBeTruthy();
  fireEvent.keyDown(sheet, { key: "Escape" });
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  items.read.mockResolvedValue(OLD_ITEM);
  fireEvent.keyDown(row(), { key: "b" });
  fireEvent.keyDown(row(), { key: "h" });
  await act(async () => {});
  expect(screen.queryByRole("dialog")).toBeNull();
  // Nor of one you left for something that opened over the list.
  fireEvent.keyDown(row(), { key: "l" });
  fireEvent.keyDown(row(), { key: "b" });
  const over = document.body.appendChild(document.createElement("button"));
  over.focus();
  await act(async () => {});
  expect(screen.queryByRole("dialog")).toBeNull();
  over.remove();
  // What you asked last counts.
  act(() => row().focus());
  fireEvent.keyDown(row(), { key: "b" });
  fireEvent.keyDown(row(), { key: "x" });
  expect(await screen.findByRole("dialog", { name: "Move #4 to Done" })).toBeTruthy();
  expect(items.move).not.toHaveBeenCalled();
});

it("writes your stand-up on U, and copies it as you edited it", async () => {
  const copied = vi.fn(async (_: string) => {});
  vi.stubGlobal("navigator", { userAgent: "", clipboard: { writeText: copied } });
  const friday = new Date(2026, 11, 18, 9);
  vi.useFakeTimers({ now: new Date(2026, 11, 21, 10), toFake: ["Date"] });
  const text = { did: "Finished the retry worker.", next: "The email.", inTheWay: "Nothing." };
  const write = vi.fn(async () => ({ since: friday.toISOString(), text, gaps: [] }));
  show(read([item(1, 1)]), undefined, undefined, undefined, write);
  fireEvent.keyDown(document.body, { key: "u" });
  const sheet = await screen.findByRole("dialog", { name: "Stand-up" });
  expect(await within(sheet).findByText("Finished the retry worker.")).toBeTruthy();
  expect(within(sheet).getByRole("heading", { name: "Stand-up, Monday 21 December" })).toBeTruthy();
  expect(write).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(sheet, { key: "e" });
  expect(document.activeElement).toBe(within(sheet).getByLabelText("Since Friday"));
  const today = within(sheet).getByLabelText("Today");
  // A letter in a field is text, not a key of the sheet.
  fireEvent.keyDown(today, { key: "c" });
  expect(copied).not.toHaveBeenCalled();
  fireEvent.change(today, { target: { value: "The email, then the build." } });
  // Esc leaves the field and keeps what you typed.
  fireEvent.keyDown(today, { key: "Escape" });
  expect(within(sheet).queryByLabelText("Today")).toBeNull();
  expect(within(sheet).getByText("The email, then the build.")).toBeTruthy();
  fireEvent.keyDown(sheet, { key: "e" });
  fireEvent.keyDown(within(sheet).getByLabelText("Today"), { key: "Enter", ctrlKey: true });
  fireEvent.keyDown(sheet, { key: "c" });
  expect(copied).toHaveBeenCalledWith(
    "Since Friday\nFinished the retry worker.\n\nToday\nThe email, then the build.\n\nIn the way\nNothing.",
  );
  expect(await within(sheet).findByText(/^Copied/)).toBeTruthy();
});

it("says that there is nothing for a stand-up, and why one couldn't be written, with another try", async () => {
  const nothing = {
    since: "2026-12-21T09:00:00Z",
    text: null,
    gaps: ["Your pull requests are left out: they aren't read yet."],
  };
  const write = vi.fn(() => Promise.reject<StandUp>(new Error("Azure DevOps didn't answer")));
  show(read([]), undefined, undefined, undefined, write);
  fireEvent.click(screen.getByRole("button", { name: /^Stand-up/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("Azure DevOps didn't answer");
  write.mockResolvedValue(nothing);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/^Nothing of yours changed since/)).toBeTruthy();
  expect(screen.getByText(/^Your pull requests are left out/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
});

const failed = (over: Partial<ExplainedBuild> = {}): ExplainedBuild => ({
  ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "shop-api", id: 5, pull: 1468 },
  ...{ pipeline: "web", items: [2], branch: "feature/mask-logs", commit: "abc123" },
  finished: new Date(NOW - 25 * 60_000).toISOString(),
  url: "https://dev.azure.com/shop/Payments/_build/results?buildId=5",
  step: { name: "npm test", log: "41 passed, 1 failed\n##[error]Exit code 1.", cut: false, page: "&view=logs" },
  cause: { state: "read", cause: { title: "a test found card digits", why: "The error path logs them." } },
  ...over,
});
const showFailed = (
  builds: ExplainedBuild[],
  sessions: readonly SessionEntry[] = [],
  work = read([item(1, 1), item(2, 2)]),
) => show(work, never, never, sessions, never, builds);
const rowsOf = (group: RegExp) => within(screen.getByRole("region", { name: group })).getAllByRole("listitem");

it("says how many need you before the rest, and only that when nothing else is yours", () => {
  const items = [item(1, 1), item(2, 2, { category: "proposed" }), item(3, 3)];
  expect(headline(groupWork(items, NOW, [], [failed({ items: [1] }), failed({ items: [3], id: 6 })], {}, []))).toEqual({
    lead: "2 need you: failed builds.",
    rest: "Then 1 to start next.",
  });
  expect(headline(groupWork([item(1, 1)], NOW, [], [failed({ items: [1] })], {}, []))).toEqual({
    lead: "1 needs you: a failed build.",
    rest: null,
  });
});

it("lists an item whose build failed first, and opens it in place to why, with a session that fixes it", () => {
  const opened = vi.fn();
  vi.stubGlobal("open", opened);
  const build = failed();
  const { onFix, onStart } = showFailed([build]);
  // What needs you is the sentence; the rest of your work follows it, quieter.
  expect(screen.getByRole("heading", { name: "1 needs you: a failed build." })).toBeTruthy();
  expect(screen.getByText("Then 1 in progress.")).toBeTruthy();
  const [row] = rowsOf(/^Needs you, 1/) as [HTMLElement];
  expect(row.textContent).toContain("✗ Build failed");
  expect(screen.queryByText("The error path logs them.")).toBeNull();
  const title = within(row).getByRole("button", { name: "Item 2" });
  fireEvent.keyDown(title, { key: "l" });
  expect(within(row).getByText("The error path logs them.")).toBeTruthy();
  expect(row.querySelector("pre")?.textContent).toContain("41 passed, 1 failed");
  expect(
    within(row)
      .getByRole("link", { name: /^Pull request !1468/ })
      .getAttribute("href"),
  ).toBe("https://dev.azure.com/shop/Payments/_git/r1/pullrequest/1468");
  fireEvent.keyDown(title, { key: "o" });
  expect(opened).toHaveBeenCalledWith(`${build.url}&view=logs`, "_blank", "noopener");
  fireEvent.keyDown(title, { key: "s" });
  expect(onFix).toHaveBeenLastCalledWith(build, build.step, expect.objectContaining({ id: 2, title: "Item 2" }));
  fireEvent.click(within(row).getByRole("button", { name: /^Fix in a session/ }));
  expect(onFix).toHaveBeenCalledTimes(2);
  expect(onStart).not.toHaveBeenCalled();
  fireEvent.keyDown(title, { key: "h" });
  expect(screen.queryByText("The error path logs them.")).toBeNull();
});

it("starts from the item with S when no session can go by the build's log", () => {
  const { onFix, onStart } = showFailed([failed({ step: null, cause: null })]);
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 2" }), { key: "s" });
  expect(onFix).not.toHaveBeenCalled();
  expect(onStart).toHaveBeenCalledExactlyOnceWith({ organization: "shop", id: 2 });
});

it("lists a failed build that is for none of your items by its branch, also when nothing else is yours", () => {
  // Another organization's item 2 is another item.
  const { onFix } = showFailed([failed({ organization: "other" })], [], read([]));
  const title = screen.getByRole("button", { name: "feature/mask-logs" });
  fireEvent.click(title);
  expect(screen.getByText("The error path logs them.")).toBeTruthy();
  fireEvent.keyDown(title, { key: "s" });
  expect(onFix).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 5 }), expect.anything(), null);
});

it("keeps the split open in the widest window on an orphan build, so one click picks an item", () => {
  vi.stubGlobal("matchMedia", windowAt(2560));
  showFailed([failed({ organization: "other" })], [], read([item(1, 1)]));
  expect(screen.getByText("This build is for none of your items.")).toBeTruthy();
  clickOnce(screen.getByRole("button", { name: "Item 1" }));
  expect(screen.getByRole("region", { name: "#1" })).toBeTruthy();
  fireEvent.doubleClick(screen.getByRole("button", { name: "Item 1" }));
  expect(screen.getByRole("button", { name: /^My work/ })).toBeTruthy();
});

it("unfolds a build for none of your items on one click, beside the panel's room too", () => {
  vi.stubGlobal("matchMedia", windowAt(1440));
  showFailed([failed({ organization: "other" })], [], read([item(1, 1)]));
  const build = screen.getByRole("button", { name: "feature/mask-logs" });
  clickOnce(build);
  expect(build.getAttribute("aria-expanded")).toBe("true");
});

it("keeps the panel's room beside a build that is for none of your items, and says so", () => {
  vi.stubGlobal("matchMedia", windowAt(1440));
  showFailed([failed({ organization: "other" })], [], read([item(1, 1)]));
  expect(screen.getByText("This build is for none of your items.")).toBeTruthy();
  expect(screen.queryByRole("complementary")).toBeNull();
  fireEvent.focus(screen.getByRole("button", { name: "Item 1" }));
  expect(screen.queryByText("This build is for none of your items.")).toBeNull();
  expect(screen.getByRole("complementary", { name: "#1" })).toBeTruthy();
});

it("moves an item whose build failed to With Claude once a session is open for it", () => {
  showFailed([failed()], [session("a")]);
  expect(screen.queryByRole("region", { name: /^Needs you/ })).toBeNull();
  expect(rowsOf(/^With Claude, 1/)[0]?.textContent).toContain("Item 2");
});

it("lists a build for two of your items once, and not while a session is open for either", () => {
  showFailed([failed({ items: [1, 2] })]);
  expect(rowsOf(/^Needs you, 1/)[0]?.textContent).toContain("Item 1");
  cleanup();
  showFailed([failed({ items: [1, 2] })], [session("a")]);
  expect(screen.queryByRole("region", { name: /^Needs you/ })).toBeNull();
});

it("keeps an open row when H is pressed on another, and the focus when a build failed again", async () => {
  const alone = failed({ id: 6, items: [] });
  const work = read([item(2, 2)]);
  const view = (builds: ExplainedBuild[]) => (
    <View work={work} now={NOW} items={ITEMS} {...OTHERS} builds={builds} onReadNow={vi.fn()} onSignIn={vi.fn()} />
  );
  const { rerender } = render(view([failed(), alone]));
  fireEvent.keyDown(screen.getByRole("button", { name: "Item 2" }), { key: "l" });
  const other = screen.getByRole("button", { name: "feature/mask-logs" });
  fireEvent.keyDown(other, { key: "h" });
  expect(screen.getByText("The error path logs them.")).toBeTruthy();
  other.focus();
  rerender(view([failed(), { ...alone, finished: new Date(NOW).toISOString() }]));
  await Promise.resolve();
  expect(document.activeElement?.className).toBe("kd-list-title");
});

it("gives My work from 30 to 70% beside an item with its divider, and has none without the item", () => {
  onTestFinished(() => localStorage.clear());
  showBeside(read([item(1, 1)]));
  const divider = () => screen.getByRole("separator", { name: /Resize my work/ });
  const list = () => divider().parentElement?.style.getPropertyValue("--work-list");
  const step = (key: string) => {
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(divider(), { key });
  };
  const usual = list();
  step("ArrowLeft");
  expect(list()).toBe("30%");
  step("ArrowRight");
  expect(list()).toBe("70%");
  fireEvent.doubleClick(divider());
  expect(list()).toBe(usual);
  cleanup();
  wide(false);
  show(read([item(1, 1)]));
  expect(screen.queryByRole("separator")).toBeNull();
});

it("uses underlined tabs with middot counts, roving tabIndex, and Arrow/Home/End keys", () => {
  show(read([item(1, 1), item(2, 2)]));
  const tablist = screen.getByRole("tablist", { name: "DevOps" });
  expect(tablist.className).toContain("kd-tab-strip");
  const workTab = screen.getByRole("tab", { name: "My work · 2" });
  const sprintTab = screen.getByRole("tab", { name: "Sprint" });
  const allTab = screen.getByRole("tab", { name: "All items" });
  expect(workTab.tabIndex).toBe(0);
  expect(sprintTab.tabIndex).toBe(-1);
  workTab.focus();
  fireEvent.keyDown(tablist, { key: "ArrowRight" });
  expect(sprintTab.getAttribute("aria-selected")).toBe("true");
  expect(sprintTab.tabIndex).toBe(0);
  expect(document.activeElement).toBe(sprintTab);
  fireEvent.keyDown(tablist, { key: "End" });
  expect(allTab.getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(allTab);
  fireEvent.keyDown(tablist, { key: "Home" });
  expect(workTab.getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(workTab);
  fireEvent.keyDown(tablist, { key: "ArrowLeft" });
  expect(allTab.getAttribute("aria-selected")).toBe("true");
});

it("opens the session when opening a With Claude row", () => {
  const { onSession } = show(read([item(1, 1), item(2, 2)]), never, never, allSessions([session("d")]));
  fireEvent.click(screen.getByRole("button", { name: "Item 2" }));
  expect(onSession).toHaveBeenCalledExactlyOnceWith("d");
  expect(screen.queryByRole("heading", { name: "Item 2" })).toBeNull();
});

it("keeps the ultrawide split open when an orphan failed build is picked", () => {
  wide(true);
  const alone = failed({ id: 9, items: [] });
  showFailed([alone], []);
  expect(document.querySelector(".kd-work-split")?.getAttribute("data-wide")).toBe("true");
  expect(screen.getByText("This build is for none of your items.")).toBeTruthy();
  expect(screen.getByRole("separator", { name: /Resize my work/ })).toBeTruthy();
});

it("provides ReadPicture, shows ReadOnly, and disables Move in ItemPanel", async () => {
  vi.stubGlobal("matchMedia", windowAt(1440));
  const { items } = show(read([item(1, 1)]), async ({ id }) =>
    details(id, {
      readOnly: "any",
      description: { format: "html", text: '<p><img src="https://dev.azure.com/shop/panel.png" alt="Panel pic"></p>' },
    }),
  );
  items.picture.mockResolvedValue("data:image/png;base64,BB==");
  const panel = screen.getByRole("complementary", { name: "#1" });
  const img = await within(panel).findByRole<HTMLImageElement>("img", { name: "Panel pic" });
  expect(items.picture).toHaveBeenCalledWith("shop", "https://dev.azure.com/shop/panel.png");
  expect(img.src).toBe("data:image/png;base64,BB==");
  expect(within(panel).getByText("You can read, not change.")).toBeTruthy();
  expect(within(panel).getByRole<HTMLButtonElement>("button", { name: /^Move/ }).disabled).toBe(true);
});

it("ignores Cmd+R while a sheet is open in DevOpsView", () => {
  const { onReadNow } = show(read([item(1, 1)]));
  fireEvent.click(screen.getByRole("button", { name: /^Stand-up/ }));
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
  expect(onReadNow).not.toHaveBeenCalled();
});

it("opens a right-click context menu on My work rows with Open, Start with Claude, Move, and Copy link", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const { onStart, items } = show(read([item(1, 1)]), async ({ id }) => details(id));
  items.states.mockResolvedValue([{ name: "Active", category: "inProgress" }]);
  items.sprints.mockResolvedValue([]);
  const row = screen.getByRole("button", { name: "Item 1" });
  fireEvent.contextMenu(row);
  const menu = await screen.findByRole("menu", { name: /#1/ });
  expect(within(menu).getByRole("menuitem", { name: /Open/ })).toBeTruthy();
  expect(within(menu).getByRole("menuitem", { name: /Start with Claude/ })).toBeTruthy();
  expect(within(menu).getByRole("menuitem", { name: /Move/ })).toBeTruthy();
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Copy link" }));
  expect(writeText).toHaveBeenCalledWith(item(1, 1).url);

  fireEvent.contextMenu(row);
  fireEvent.click(await screen.findByRole("menuitem", { name: /Start with Claude/ }));
  expect(onStart).toHaveBeenCalledWith({ organization: "shop", id: 1 });

  fireEvent.contextMenu(row);
  fireEvent.click(await screen.findByRole("menuitem", { name: /Move/ }));
  expect(await screen.findByRole("menuitem", { name: /Active/ })).toBeTruthy();
});

it("formats non-Error failures from onLooks and onKept with errorText", () => {
  const onError = vi.fn();
  render(
    <DevOpsView
      work={{ state: "syncing" }}
      discussions={discussed([])}
      onSetAside={vi.fn()}
      now={NOW}
      onStandUp={never}
      keeping={{
        onKept: (_, onErr) => {
          onErr("kept failed" as unknown as Error);
          return () => {};
        },
        keep: vi.fn(),
      }}
      builds={[]}
      onFix={vi.fn()}
      sprint={{
        ...{ onTeam: () => () => {}, read: never, known: never, sizes: never, teams: never, follow: never },
        onLooks: (_, onErr) => {
          onErr("looks failed" as unknown as Error);
          return () => {};
        },
        look: never,
      }}
      search={{ find: never, more: never }}
      outbox={{ onChange: () => () => {}, drop: vi.fn(), send: vi.fn() }}
      onWords={() => {}}
      onError={onError}
      items={ITEMS}
      claude={OTHERS.claude}
      at={DEVOPS_START}
      onAt={vi.fn()}
      onReadNow={vi.fn()}
      onSignIn={vi.fn()}
    />,
  );
  expect(onError).toHaveBeenCalledWith("Couldn't read how your sprints show: looks failed");
  expect(onError).toHaveBeenCalledWith("Couldn't read which old items you kept: kept failed");
});
