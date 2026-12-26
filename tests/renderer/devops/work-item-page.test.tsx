// @vitest-environment jsdom
import type {
  CriteriaCheck,
  Discussion,
  ExplainedBuild,
  ItemChange,
  ItemHistory,
  NearItem,
  WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { WorkItemPage } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";
import { ONLINE } from "./no-outbox.js";

afterEach(cleanup);

const KEY = { organization: "shop", id: 9012 };
const NOW = Date.parse("2026-12-22T12:00:00Z");
const html = (text: string) => ({ format: "html" as const, text });

const near = (id: number, title: string, category: NearItem["category"]): NearItem => ({
  organization: "shop",
  id,
  type: "Task",
  title,
  state: category === "finished" ? "Done" : "Doing",
  category,
  assigned: null,
});

const thin: WorkItemDetails = {
  ...near(9012, "Search is slow", "proposed"),
  type: "User Story",
  state: "New",
  project: "Payments",
  rev: 3,
  sprint: "Payments",
  createdBy: { name: "Anna L." },
  description: null,
  criteria: null,
  steps: null,
  severity: null,
  foundIn: null,
  remaining: null,
  related: { parent: null, children: [] },
  comments: [],
  branches: [],
  pulls: [],
  morePulls: 0,
  failed: null,
  attachments: [],
  url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
};

const full: WorkItemDetails = {
  ...thin,
  sprint: "Payments\\2026\\Sprint 51",
  assigned: { name: "Sam", you: true },
  description: html("Try the card again."),
  criteria: html("<ul><li>Never charged twice</li><li>One email</li></ul>"),
  remaining: 8,
  related: {
    parent: { ...near(8801, "Fewer lost orders", "inProgress"), criteria: null },
    children: [near(9107, "Add the queue", "finished"), near(9106, "Stop on cancel", "inProgress")],
  },
  comments: [
    { id: 1, author: { name: "Jonas B." }, text: html("A setting?"), created: "2026-12-22T10:00:00Z", edited: false },
    { id: 2, author: { name: "Sam", you: true }, text: html("Yes."), created: "2026-12-22T11:00:00Z", edited: true },
  ],
  branches: ["feature/9012-retry"],
  pulls: [
    {
      id: 1493,
      repositoryId: "r1",
      repository: "web",
      project: "Payments",
      title: "Retry cards",
      status: "active",
      head: "c1",
      approvals: 1,
      reviewers: 2,
      url: "https://dev.azure.com/p/1493",
    },
    { id: 1500, error: "answered 404" },
  ],
  morePulls: 3,
  attachments: [{ name: "codes.xlsx", size: 48_000, url: "https://dev.azure.com/a" }],
};

/** The day before, so the page says the date too. */
const READ = new Date(NOW - 24 * 3_600_000).toISOString();
const session = (id: string, name: string, over: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name, ring: "working", status: "Working", age: "12m", path: "~/shop", item: KEY },
  ...over,
});

function show(
  read: () => Promise<WorkItemDetails>,
  known: WorkItemDetails | null = null,
  sessions: SessionEntry[] = [],
  check: CriteriaCheck | null = null,
  over: Partial<ComponentProps<typeof WorkItemPage>> = {},
  readDiscussions?: boolean,
) {
  const claude = {
    sessions,
    onStart: vi.fn(),
    onSession: vi.fn(),
    ...(readDiscussions !== undefined && { readDiscussions }),
  };
  const onBack = vi.fn();
  const onOpen = vi.fn();
  const items = {
    known: async () => known && { at: READ, item: known, ...(check && { check }) },
    read,
    start: vi.fn(),
    organizations: vi.fn(),
    comment: vi.fn(),
    states: vi.fn(),
    sprints: vi.fn(),
    move: vi.fn(),
    draft: vi.fn(),
    sumUp: vi.fn(),
    edit: vi.fn(),
    link: vi.fn(),
    check: vi.fn((_: unknown, __: unknown) => new Promise<CriteriaCheck>(() => {})),
    history: vi.fn((_: unknown, __: number | null) => new Promise<ItemHistory>(() => {})),
    split: vi.fn(),
    teammates: vi.fn(),
    people: vi.fn(async () => []),
    linkables: vi.fn(async () => []),
    createTasks: vi.fn(),
    picture: () => Promise.reject(new Error("none")),
  };
  const page = (now: typeof over) => (
    <Claude value={claude}>
      <WorkItemPage
        {...ONLINE}
        item={{ ...KEY, title: "Search is slow" }}
        from="My work"
        items={items}
        now={NOW}
        onBack={onBack}
        onOpen={onOpen}
        drafting={{ draft: undefined, onDraft: vi.fn(), onLate: vi.fn() }}
        editing={undefined}
        onEditing={vi.fn()}
        onSettings={vi.fn()}
        {...now}
      />
    </Claude>
  );
  const { rerender } = render(page(over));
  return { onBack, onOpen, items, again: (now: typeof over) => rerender(page(now)), ...claude };
}
const loaded = (item: WorkItemDetails) => show(async () => item);
const headings = () => screen.getAllByRole("heading").map((h) => h.textContent);

describe("the work item page", () => {
  it("shows its text, criteria, tasks, discussion and details", async () => {
    const { onOpen } = loaded(full);
    await screen.findByText("Try the card again.");
    expect(headings()).toEqual([
      "Search is slow",
      "Where it stands",
      "1 of 2 tasks is done.",
      "Description",
      "Acceptance criteria",
      "Tasks, 1 of 2 done",
      "Discussion, 2",
      "Details",
      "Part of",
      "Code",
      "Attachments, 1",
      "History",
    ]);
    const criteria = screen.getByRole("list", { name: "Acceptance criteria" });
    expect(
      within(criteria)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Never charged twice", "One email"]);
    const details = screen.getByRole("complementary", { name: "Details" });
    expect(details.textContent).toContain("AssignedYou");
    expect(details.textContent).toContain("SprintSprint 51");
    expect(details.textContent).toContain("Left8 h");
    expect(details.textContent).toContain("1 of 2 approvals");
    expect(details.textContent).toContain("answered 404");
    expect(details.textContent).toContain("3 older pull requests");
    expect(details.textContent).toContain("48 KB");
    expect(screen.getByText("2h ago")).toBeTruthy();
    expect(screen.getByText("1h ago, edited")).toBeTruthy();
    // What is going on stands before what is done.
    const tasks = screen.getAllByRole("button", { name: /#910\d/ }).map((b) => b.textContent);
    expect(tasks).toEqual(["Stop on cancel#9106 Doing", "Add the queue#9107 Done"]);
    fireEvent.click(screen.getByRole("button", { name: /Stop on cancel/ }));
    expect(onOpen).toHaveBeenCalledWith({ organization: "shop", id: 9106, title: "Stop on cancel" });
    fireEvent.click(screen.getByRole("button", { name: /Fewer lost orders/ }));
    expect(onOpen).toHaveBeenLastCalledWith({ organization: "shop", id: 8801, title: "Fewer lost orders" });
  });

  it("names the item in a short head, and gives its whole title and who has it over the text", async () => {
    loaded(full);
    await screen.findByText("Try the card again.");
    const head = screen.getByText("#9012 · User Story · New").closest("header");
    expect(head?.textContent).not.toContain("Search is slow");
    const top = screen.getByRole("heading", { name: "Search is slow" }).closest("header");
    expect(top).not.toBe(head);
    expect(top?.textContent).toContain("You");
    // Who wrote the description stands beside its Edit, not in the section's name.
    const by = screen.getByText("Written by Anna L.");
    expect(within(by.parentElement as HTMLElement).getByRole("button", { name: /Edit the description/ })).toBeTruthy();
  });

  it("says under the title that nobody has it, and that the description is yours", async () => {
    loaded({ ...full, assigned: null, createdBy: { name: "Sam", you: true } });
    await screen.findByText("Written by you");
    const top = screen.getByRole("heading", { name: "Search is slow" }).closest("header");
    expect(screen.getByText("Nobody has it").closest("header")).toBe(top);
  });

  it("says once what an item with only a title lacks, and has no empty sections but those you can start", async () => {
    loaded(thin);
    await screen.findByText("This item is only a title so far.");
    expect(screen.getByText("No description, no acceptance criteria, no tasks and nobody on it.")).toBeTruthy();
    expect(headings()).toEqual([
      "Search is slow",
      "Where it stands",
      "This item is only a title so far.",
      "Description",
      "Discussion",
      "Details",
      "Part of",
      "History",
    ]);
    expect(screen.getByRole("complementary").textContent).toContain("SprintNot in one");
  });

  it("shows a bug's steps, and what its parent wants of a task", async () => {
    const parent = { ...near(9000, "Tell the customer", "inProgress"), criteria: html("<ul><li>One email</li></ul>") };
    loaded({
      ...thin,
      steps: html("Refund an order."),
      severity: "2 - High",
      foundIn: "4.18",
      related: { parent, children: [] },
    });
    await screen.findByText("Refund an order.");
    expect(headings()).toEqual([
      "Search is slow",
      "How to see it",
      "What it has to make true",
      "Discussion",
      "Details",
      "Part of",
      "History",
    ]);
    expect(screen.getByRole("complementary").textContent).toContain("Severity2 - High");
  });

  it("shows what is known at once, then what it says now", async () => {
    let answer: (item: WorkItemDetails) => void = () => {};
    show(() => new Promise((resolve) => (answer = resolve)), { ...full, description: html("Old text") });
    await screen.findByText("Old text");
    answer({ ...full, description: html("New text") });
    await screen.findByText("New text");
    expect(screen.queryByText("Old text")).toBeNull();
  });

  it("keeps what is known when it can't be read, and says why; with nothing known it offers to try again", async () => {
    show(() => Promise.reject(new Error("answered 503")), full);
    const said = await screen.findByText(/answered 503/);
    const day = new Date(READ).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
    expect(said.textContent).toContain(`This is the item as it was read ${day}, `);
    expect(screen.getByText("Try the card again.")).toBeTruthy();
    cleanup();
    const read = vi.fn().mockRejectedValueOnce(new Error("answered 503")).mockResolvedValue(full);
    show(read);
    await screen.findByText(/answered 503/);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByText("Try the card again.");
  });

  it("says which part couldn't be read, and shows the rest", async () => {
    loaded({ ...full, comments: { error: "comments: 503" }, related: { error: "tasks: 503" } });
    await screen.findByText(/comments: 503/);
    expect(screen.getByText(/tasks: 503/)).toBeTruthy();
    expect(screen.getByText("Try the card again.")).toBeTruthy();
    expect(screen.queryByText(/only a title/)).toBeNull();
  });

  it("says what it couldn't look up, and shows an unknown state as one", async () => {
    loaded({ ...full, failed: "states: 503", related: { parent: null, children: [near(1, "Odd", null)] } });
    expect((await screen.findByRole("alert")).textContent).toContain("states: 503");
    expect(screen.getByRole("img", { name: "Unknown state" })).toBeTruthy();
  });

  it("reads the item again on ⌘R, and keeps its keys after Try again", async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error("503")).mockResolvedValue(full);
    const { onBack } = show(read);
    const again = await screen.findByRole("button", { name: /^Try again/ });
    again.focus();
    fireEvent.click(again);
    await screen.findByText("Try the card again.");
    fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("leaves Esc to a dialog over it, a text field and the sidebar", async () => {
    const { onBack } = loaded(full);
    await screen.findByText("Try the card again.");
    for (const [tag, role] of [
      ["div", "dialog"],
      ["div", "menu"],
      ["input", "textbox"],
      ["nav", "navigation"],
    ] as const) {
      const other = document.body.appendChild(document.createElement(tag));
      other.setAttribute("role", role);
      fireEvent.keyDown(other, { key: "Escape" });
      other.remove();
    }
    expect(onBack).not.toHaveBeenCalled();
  });

  it("starts a session from the item on S and with its button, once for a held key", async () => {
    const { onStart } = loaded(thin);
    await screen.findByText("This item is only a title so far.");
    expect(screen.queryByRole("heading", { name: "Sessions" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "s" });
    fireEvent.keyDown(document.body, { key: "s", repeat: true });
    expect(onStart).toHaveBeenCalledExactlyOnceWith(KEY);
    const details = screen.getByRole("complementary", { name: "Details" });
    fireEvent.click(within(details).getByRole("button", { name: /^Start with Claude/ }));
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it("lists the item's sessions, newest first and done ones too, and goes to the open one on S", async () => {
    const { onStart, onSession } = show(async () => thin, null, [
      session("a", "Retry worker", { done: true, age: "3d" }),
      session("b", "Stop retries"),
      session("c", "Another item's", { item: { ...KEY, id: 1 } }),
      session("d", "Try again", { stopped: true }),
    ]);
    const list = (await screen.findByRole("heading", { name: "Sessions" })).parentElement as HTMLElement;
    const rows = within(list).getAllByRole("button");
    expect(rows.map((b) => b.textContent)).toEqual([
      "Try againWorking12m",
      "Stop retriesWorking12m",
      "Retry workerWorking3d",
    ]);
    fireEvent.click(rows[2] as HTMLElement);
    expect(onSession).toHaveBeenLastCalledWith("a");
    expect(screen.getAllByRole("button", { name: /^Go to the session/ })).toHaveLength(2);
    fireEvent.keyDown(document.body, { key: "s" });
    expect(onSession).toHaveBeenLastCalledWith("b");
    expect(onStart).not.toHaveBeenCalled();
  });

  it("goes back on Esc, and opens the details on D where they are folded", async () => {
    const { onBack } = loaded(full);
    await screen.findByText("Try the card again.");
    // What scrolls has the focus, so its keys scroll it; the window gives it the focus when it shows again.
    const page = document.activeElement as HTMLElement;
    expect(page.className).toBe("kd-item-main");
    expect(page.hasAttribute("data-view-focus")).toBe(true);
    const button = screen.getByRole("button", { name: /^Details/ });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.keyDown(page, { key: "d" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(page, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe("Claude's check of the criteria", () => {
  const CHECK: CriteriaCheck = {
    at: new Date(NOW - 25 * 60_000).toISOString(),
    pull: 1493,
    repositoryId: "r1",
    head: "c1",
    criteria: [
      { criterion: "Never charged twice", state: "met", path: "src/charge.test.ts", note: "Passes when it is late." },
      { criterion: "One email", state: "unclear", path: null, note: "" },
    ],
  };
  const withCheck = (item: WorkItemDetails, check = CHECK) => show(async () => item, item, [], check);
  const rows = () =>
    within(screen.getByRole("list", { name: "Acceptance criteria" }))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
  const said = () => screen.getByRole("status").textContent;
  /** The item with its pull requests in place of !1493. */
  const pulls = (...over: { id?: number; head?: string; status?: string }[]) => ({
    ...full,
    pulls: over.map((o) => ({ ...(full.pulls[0] as Exclude<(typeof full.pulls)[0], { error: string }>), ...o })),
  });

  it("runs on C, says so, and then says what is met and by which file; the page left meanwhile still shows it", async () => {
    const { items } = loaded(full);
    await screen.findByText("Claude hasn't held the criteria against !1493 yet.");
    let give: (check: CriteriaCheck) => void = () => {};
    items.check.mockImplementation(() => new Promise((resolve) => (give = resolve)));
    fireEvent.keyDown(document.body, { key: "c" });
    fireEvent.keyDown(document.body, { key: "c" });
    expect(items.check).toHaveBeenCalledExactlyOnceWith(KEY, {
      pull: 1493,
      criteria: ["Never charged twice", "One email"],
    });
    expect(said()).toBe("Claude is holding the criteria against !1493…");
    expect(screen.queryByRole("button", { name: /^Check/ })).toBeNull();
    cleanup();
    loaded(full);
    await screen.findByText("Claude is holding the criteria against !1493…");
    give(CHECK);
    await screen.findByText("1 of 2 criteria is met.");
    expect(said()).toBe("Claude held the criteria against !1493, 25m ago");
    expect(rows()).toEqual(["Never charged twicecharge.test.ts Passes when it is late.Met", "One emailCouldn't tell"]);
    expect(screen.queryByRole("button", { name: /^Check/ })).toBeNull();
  });

  it("says why it failed, and can be asked again", async () => {
    const { items } = loaded(full);
    items.check.mockRejectedValueOnce(new Error("out of usage"));
    fireEvent.click(await screen.findByRole("button", { name: /^Check the criteria/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("out of usage");
    // It says so to someone who left meanwhile, too.
    cleanup();
    const back = loaded(full);
    expect((await screen.findByRole("alert")).textContent).toContain("out of usage");
    // A push since the page was read doesn't make what Claude read old.
    back.items.check.mockResolvedValueOnce({ ...CHECK, head: "c2" });
    fireEvent.click(screen.getByRole("button", { name: /^Check the criteria/ }));
    await screen.findByText("1 of 2 criteria is met.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(said()).toBe("Claude held the criteria against !1493, 25m ago");
  });

  it.each([
    ["new commits", pulls({ head: "c2" }), "!1493 has new commits since."],
    ["a newer pull request", pulls({}, { id: 1600 }), "!1600 is newer."],
    [
      "changed criteria",
      { ...full, criteria: html("<ul><li>Never charged twice</li><li>Two emails</li></ul>") },
      "The criteria changed since.",
    ],
    ["a removed criterion", { ...full, criteria: html("<ul><li>One email</li></ul>") }, "The criteria changed since."],
    [
      "its pull request closed for an older one",
      pulls({ status: "abandoned" }, { id: 1400 }),
      "!1493 is closed, and !1400 is open.",
    ],
  ])("is old after %s, and offers to check again", async (_, item, why) => {
    withCheck(item);
    await vi.waitFor(() => expect(said()).toBe(`Claude held the criteria against !1493, 25m ago. ${why}`));
    expect(screen.getByText("1 of 2 criteria was met.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Check again/ })).toBeTruthy();
  });

  it("asks about every criterion, its lines apart and its pictures named", async () => {
    const list = "<li>Retry on:<ul><li>404</li><li>500</li></ul></li><li>A card<br>fails</li><li><img src='x'></li>";
    let give: (check: CriteriaCheck) => void = () => {};
    const { items } = loaded({ ...full, criteria: html(`<ul>${list}</ul>`) });
    items.check.mockImplementation(() => new Promise((resolve) => (give = resolve)));
    fireEvent.click(await screen.findByRole("button", { name: /^Check the criteria/ }));
    const criteria = ["Retry on: 404 500", "A card fails", "(picture: no name)"];
    expect(items.check).toHaveBeenCalledWith(KEY, { pull: 1493, criteria });
    cleanup();
    // The one on its way is named, also when another pull request is open by now.
    loaded(pulls({ id: 1600 }));
    await screen.findByText("Claude is holding the criteria against !1493…");
    give(CHECK);
    await screen.findByText(/^Claude held the criteria against !1493/);
  });

  it("stays after its pull request is merged, with nothing to check again", async () => {
    withCheck(pulls({ status: "completed", head: "c2" }));
    await screen.findByText("1 of 2 criteria was met.");
    expect(screen.queryByRole("button", { name: /^Check/ })).toBeNull();
  });

  it("offers nothing without a list of criteria, or without an open pull request", async () => {
    for (const item of [
      { ...full, criteria: null },
      { ...full, criteria: html("It works.") },
      { ...full, pulls: [] },
      pulls({ status: "completed" }),
    ]) {
      loaded(item);
      await screen.findByText("Try the card again.");
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByRole("button", { name: /^Check/ })).toBeNull();
      cleanup();
    }
  });
});

describe("the item's history", () => {
  const change = (id: number, over: Partial<ItemChange> = {}): ItemChange => ({
    ...{ id, at: "2026-12-21T09:41:00Z", by: { name: "Anna L." }, fields: [], links: [] },
    ...over,
  });
  const became = (field: string, before: string | null, after: string | null) => ({ field, before, after });
  const shown = () => screen.getByRole("region", { name: "History" });
  const rows = () =>
    within(shown())
      .getAllByRole("listitem")
      .map((li) => li.textContent?.replace(/^.*?\d\d[:.]\d\d(?: [AP]M)?(?:AL|S)/, ""));
  async function opened(...pages: ItemHistory[]) {
    const { items } = loaded(full);
    await screen.findByText("Try the card again.");
    expect(items.history).not.toHaveBeenCalled();
    for (const page of pages) items.history.mockResolvedValueOnce(page);
    fireEvent.keyDown(document.body, { key: "h" });
    await vi.waitFor(() => expect(within(shown()).queryByRole("status")).toBeNull());
    return items;
  }

  it("is read when H asks for it, says what each change did, and H closes it", async () => {
    const text = "<div>Tried three times.</div><div>One mail<br>per order.</div>";
    await opened({
      before: null,
      changes: [
        change(6, {
          links: [
            { kind: "pull", name: "1493" },
            { kind: "file", name: "codes.xlsx", removed: true },
          ],
        }),
        change(5, {
          links: [
            { kind: "task", name: "9106" },
            { kind: "task", name: "9107" },
          ],
        }),
        change(4, {
          by: { name: "Sam", you: true },
          fields: [became("state", "New", "Active"), became("assigned to", null, "Sam")],
          commented: true,
        }),
        change(3, {
          fields: [became("description", text, text.replace("mail", "email")), became("remaining work", "4", "1")],
        }),
        change(2, {
          fields: [became("iteration path", "Pay\\Sprint 52", "Pay\\Sprint 51"), became("tags", "a", null)],
        }),
        change(1, { created: true }),
      ],
    });
    expect(within(shown()).getByRole("heading").textContent).toBe("History, 6 changes");
    expect(rows()).toEqual([
      "Anna L. linked !1493and removed codes.xlsx",
      "Anna L. added the tasks #9106, #9107",
      "You moved it from New to Activeand took itand commented",
      "Anna L. changed the descriptionOne mailOne emailand changed the remaining work4 h1 h",
      "Anna L. moved it from Sprint 52 to Sprint 51and cleared the tagsa",
      "Anna L. created it",
    ]);
    expect(shown().querySelector("del")?.textContent).toBe("One mail");
    fireEvent.keyDown(document.body, { key: "h" });
    expect(screen.queryByRole("region", { name: "History" })).toBeNull();
  });

  it("says who has it now, and takes only what Azure DevOps keeps as HTML for HTML", async () => {
    const sam = { name: "Sam", you: true as const };
    await opened({
      before: null,
      changes: [
        change(5, { fields: [became("assigned to", "Jonas B.", null)] }),
        change(4, { by: sam, fields: [became("assigned to", "Jonas B.", "Sam")] }),
        change(3, { by: sam, fields: [became("assigned to", "Sam", null)] }),
        change(2, { fields: [became("title", "<img> has no text", "<img> has text")] }),
        change(1, { fields: [became("description", "One<br>\nTwo", "One<br>\nThree")] }),
      ],
    });
    expect(rows()).toEqual([
      "Anna L. took Jonas B. off it",
      "You took it from Jonas B.",
      "You gave it up",
      "Anna L. changed the title<img> has no text<img> has text",
      "Anna L. changed the descriptionTwoThree",
    ]);
  });

  it("shows ten, then the rest it read, then reads older ones", async () => {
    const saves = (from: number, to: number) =>
      Array.from({ length: from - to + 1 }, (_, i) => change(from - i, { commented: true }));
    const items = await opened({ changes: saves(24, 11), before: 10 }, { changes: saves(10, 1), before: null });
    expect(within(shown()).getByRole("heading").textContent).toBe("History");
    expect(rows()).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Show older changes" }));
    expect(rows()).toHaveLength(14);
    expect(items.history).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Show older changes" }));
    await vi.waitFor(() => expect(rows()).toHaveLength(24));
    expect(items.history).toHaveBeenLastCalledWith(expect.objectContaining(KEY), 10);
    expect(screen.queryByRole("button", { name: /older/ })).toBeNull();
  });

  it("says why it couldn't be read, and tries again", async () => {
    const { items } = loaded(full);
    items.history.mockRejectedValueOnce(new Error("answered 503"));
    fireEvent.click(await screen.findByRole("button", { name: /^Show what changed/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("answered 503");
    items.history.mockResolvedValueOnce({ changes: [change(1, { created: true })], before: null });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(rows()).toEqual(["Anna L. created it"]));
  });

  it("hides again from the button that showed it, and the page stays", async () => {
    // As Chromium's does: jsdom has none.
    Element.prototype.scrollIntoView = () => Promise.resolve();
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    const { items } = loaded(full);
    items.history.mockResolvedValueOnce({ changes: [change(1, { created: true })], before: null });
    fireEvent.click(await screen.findByRole("button", { name: /^Show what changed/ }));
    await vi.waitFor(() => expect(rows()).toEqual(["Anna L. created it"]));
    fireEvent.click(screen.getByRole("button", { name: /^Hide what changed/ }));
    expect(screen.queryByRole("region", { name: "History" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Show what changed/ })).toBeTruthy();
  });
});

it("makes the details 240 to 480px wide with their divider, wider to the left, and 300px on a double-click", async () => {
  onTestFinished(() => localStorage.clear());
  loaded(full);
  const details = await screen.findByRole("complementary", { name: "Details" });
  const divider = () => screen.getByRole("separator", { name: /Resize details/ });
  const width = () => details.style.getPropertyValue("--item-facts");
  const step = (key: string) => {
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(divider(), { key });
  };
  expect(width()).toBe("300px");
  step("ArrowLeft");
  expect(width()).toBe("480px");
  step("ArrowRight");
  expect(width()).toBe("240px");
  fireEvent.doubleClick(divider());
  expect(width()).toBe("300px");
});

describe("what of it waits for you", () => {
  const build: ExplainedBuild = {
    ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "shop-api", id: 5, pull: null },
    ...{ pipeline: "web", items: [9012], branch: "feature/fast-search", commit: "abc123" },
    finished: new Date(NOW - 25 * 60_000).toISOString(),
    url: "https://dev.azure.com/shop/Payments/_build/results?buildId=5",
    step: { name: "npm test", log: "41 passed, 1 failed", cut: false, page: "&view=logs" },
    cause: { state: "read", cause: { title: "a test found card digits", why: "The error path logs them." } },
  };
  const anna = { name: "Anna L." };
  const asks = {
    ...{ id: 7, author: anna, text: { format: "markdown" as const, text: "In which language?" } },
    ...{ created: new Date(NOW - 7_200_000).toISOString(), edited: false },
  };
  const thread: Discussion = {
    ...{ ...KEY, project: "Payments", type: "Task", title: "Search is slow", comments: [asks], waits: "you" },
    ...{ with: anna, comment: { id: 7, author: anna, text: "In which language?", created: asks.created } },
    ...{ url: thin.url, mention: null },
  };
  const withIt = (over: Partial<ComponentProps<typeof WorkItemPage>>, sessions: SessionEntry[] = []) =>
    show(async () => thin, null, sessions, null, over);
  const fields = () => screen.getAllByRole("textbox").length;

  it("shows why its build failed, and fixes it in a session with S or opens its log with O", async () => {
    const opened = vi.fn();
    vi.stubGlobal("open", opened);
    const onFix = vi.fn();
    const { onStart } = withIt({ builds: [build], onFix });
    await screen.findByText("The error path logs them.");
    expect(headings()).toContain("This item is only a title so far. Its build failed.");
    expect(screen.getByText("feature/fast-search failed")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Details" }).textContent).toContain("Build failed25m");
    fireEvent.keyDown(document.body, { key: "s" });
    fireEvent.click(screen.getAllByRole("button", { name: /^Fix the build in a session/ })[0] as HTMLElement);
    expect(onFix.mock.calls).toEqual([[build], [build]]);
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "o" });
    expect(opened).toHaveBeenCalledWith(`${build.url}&view=logs`, "_blank", "noopener");
    vi.unstubAllGlobals();
  });

  it("goes to the session that is open for it with S, though its build failed", async () => {
    const onFix = vi.fn();
    const { onSession } = withIt({ builds: [build], onFix }, [session("a", "Search")]);
    await screen.findByText("The error path logs them.");
    fireEvent.keyDown(document.body, { key: "s" });
    expect(onSession).toHaveBeenCalledOnce();
    expect(onFix).not.toHaveBeenCalled();
  });

  it("shows who waits for your answer over the one field to write it in, and sets it aside with X", async () => {
    const onSetAside = vi.fn();
    const { again } = withIt({ thread, onSetAside });
    const card = await screen.findByRole("region", { name: "Anna L. asks you" });
    expect(headings()).toContain("This item is only a title so far. Anna L. waits for your answer.");
    expect(within(card).getByText("In which language?")).toBeTruthy();
    expect(within(card).getByRole("textbox")).toBeTruthy();
    expect(fields()).toBe(1);
    fireEvent.keyDown(document.body, { key: "x" });
    expect(onSetAside).toHaveBeenCalledExactlyOnceWith(thread);
    again({ thread: { ...thread, waits: "nobody" }, onSetAside });
    expect(screen.queryByRole("region", { name: /asks you/ })).toBeNull();
    expect(fields()).toBe(1);
  });

  it("keeps the last read under a word that the sign-in ran out, and reads again after you sign in", async () => {
    const read = vi.fn(async (): Promise<WorkItemDetails> => {
      throw new Error("Azure DevOps refused the sign-in");
    });
    const onSettings = vi.fn();
    const { again } = show(read, thin, [], null, { refused: true, onSettings });
    fireEvent.click(await screen.findByRole("button", { name: /^Sign in/ }));
    expect(onSettings).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: "Details" })).toBeTruthy();
    read.mockResolvedValue(thin);
    again({ refused: false, onSettings });
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: /^Sign in/ })).toBeNull();
  });

  it("shows none of it when nothing waits", async () => {
    withIt({});
    await screen.findByRole("heading", { name: "Details" });
    expect(headings().filter((h) => /build|waits/i.test(h ?? ""))).toEqual([]);
    expect(screen.queryByRole("button", { name: /Not now|Fix the build|Sign in/ })).toBeNull();
  });

  it("shows [?] all keys in the footer and ignores Cmd+R while a sheet is open", async () => {
    const read = vi.fn(async () => thin);
    show(read);
    await screen.findByRole("heading", { name: "Details" });
    const foot = screen.getByText("all keys").closest("footer");
    expect(foot?.className).toContain("kd-keys-bar");
    expect(foot?.textContent).toContain("?all keys");
    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    document.body.append(sheet);
    try {
      const before = read.mock.calls.length;
      fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
      expect(read.mock.calls.length).toBe(before);
    } finally {
      sheet.remove();
    }
  });

  it("says S go to the session in the footer when a session is open, and hides Draft with Claude when Discussions is off", async () => {
    show(async () => full, null, [session("s1", "Fix retry")], null, {}, false);
    await screen.findByRole("heading", { name: "Details" });
    const foot = screen.getByText("all keys").closest("footer");
    expect(foot?.textContent).toContain("Sgo to the session");
    expect(foot?.textContent).not.toContain("start with Claude");
    expect(screen.queryByRole("button", { name: /Draft with Claude/ })).toBeNull();
  });
});
