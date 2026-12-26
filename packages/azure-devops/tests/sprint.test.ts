import { describe, expect, it } from "vitest";
import type { Sprint, SprintItem, Team } from "../src/protocol.js";
import { readSprint, readTeams, sprintDays, sprintSizes, sprintsFrom, stillBefore } from "../src/sprint.js";

const TEAM: Team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Payments Team" };
const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday"];
const STATES = { New: "Proposed", Active: "InProgress", "Ready for test": "Resolved", Closed: "Completed" };

type Item = {
  id: number;
  type: string;
  state?: string;
  parent?: number;
  by?: string;
  blocked?: string;
  criteria?: string;
};
type Shop = {
  sprints?: { name: string; frame: string; start?: string; finish?: string }[];
  /** The types the team's backlogs hold, and which of them are tasks. */
  types?: string[];
  tasks?: string[];
  items?: Item[];
  /** What is above them, in no sprint. */
  above?: Item[];
  off?: { start: string; end: string }[];
  /** Days off in Sprint 50. */
  offBefore?: { start: string; end: string }[];
  /** Days off in Sprint 49. */
  offLongAgo?: { start: string; end: string }[];
  /** The team's own taskboard, each column with the task states it takes, and where the tasks are on it. */
  board?: [name: string, states: string[]][];
  placed?: Record<number, string>;
  /** The path of the team's backlog, without the project. */
  backlog?: string;
};

const BUG_STATES = ["New", "Triage", "Active", "Fixed", "Closed"];
const CRITERIA = "Microsoft.VSTS.Common.AcceptanceCriteria";
const NOW = { name: "Sprint 51", frame: "current", start: "2027-01-11T00:00:00Z", finish: "2027-01-22T00:00:00Z" };

/** Azure DevOps with one team; `asked` gets the ids of each batch. */
function azure(shop: Shop, asked: number[][] = []) {
  const items = shop.items ?? [];
  const answers: [RegExp, (body: { ids: number[]; fields: string[] }) => unknown][] = [
    [
      /\/iterations\?/,
      () => ({
        value: (shop.sprints ?? [NOW]).map((s) => ({
          id: s.name,
          name: s.name,
          path: `Payments\\${s.name}`,
          attributes: { startDate: s.start ?? null, finishDate: s.finish ?? null, timeFrame: s.frame },
        })),
      }),
    ],
    [/\/Sprint%2050\/teamdaysoff\?/, () => ({ daysOff: shop.offBefore ?? [] })],
    [/\/Sprint%2049\/teamdaysoff\?/, () => ({ daysOff: shop.offLongAgo ?? [] })],
    [/\/teamdaysoff\?/, () => ({ daysOff: shop.off ?? [] })],
    [/\/teamsettings\?/, () => ({ workingDays: WEEK, backlogIteration: { path: shop.backlog ?? "" } })],
    [
      /\/backlogconfiguration\?/,
      () => ({
        taskBacklog: { workItemTypes: (shop.tasks ?? ["Task"]).map((name) => ({ name })) },
        workItemTypeMappedStates: (shop.types ?? ["Story", "Bug", "Task"]).map((t) => ({
          workItemTypeName: t,
          states: t === "Bug" ? { ...STATES, Triage: "Proposed", Fixed: "Completed" } : STATES,
        })),
      }),
    ],
    [/\/iterations\/.*\/workitems\?/, () => ({ workItemRelations: items.map((i) => ({ target: { id: i.id } })) })],
    [
      /\/taskboardcolumns\?/,
      () => ({
        isCustomized: shop.board !== undefined,
        isValid: true,
        // Azure DevOps promises no order but the columns' own.
        columns: (shop.board ?? [])
          .map(([name, states], order) => ({
            name,
            order,
            mappings: states.map((state) => ({ workItemType: "Task", state })),
          }))
          .reverse(),
      }),
    ],
    [
      /\/taskboardworkitems\//,
      () => ({ value: Object.entries(shop.placed ?? {}).map(([id, column]) => ({ workItemId: Number(id), column })) }),
    ],
    [/\/workitemtypes\/Bug\/states\?/, () => ({ value: BUG_STATES.map((name) => ({ name })) })],
    [
      /\/workitemtypes\/Task\/states\?/,
      () => ({ value: [...Object.keys(STATES), "Removed"].map((name) => ({ name })) }),
    ],
    [/\/connectionData$/, () => ({ authenticatedUser: { id: "me" } })],
    [
      /\/workitemsbatch\?/,
      ({ ids, fields }) => {
        asked.push(ids);
        // Azure DevOps answers in an order of its own, with null for an item you may not see.
        const found = [...items, ...(shop.above ?? [])].filter((i) => ids.includes(i.id)).reverse();
        return {
          value: [
            null,
            ...found.map((i) => ({
              id: i.id,
              fields: {
                "System.WorkItemType": i.type,
                "System.Title": `Item ${i.id}`,
                "System.State": i.state ?? "Active",
                "System.ChangedDate": "2027-01-14T09:00:00Z",
                ...(i.parent ? { "System.Parent": i.parent } : {}),
                ...(i.by ? { "System.AssignedTo": { id: i.by, displayName: `Person ${i.by}` } } : {}),
                ...(i.criteria && fields.includes(CRITERIA) ? { [CRITERIA]: i.criteria } : {}),
                ...(i.blocked ? { "Microsoft.VSTS.CMMI.Blocked": i.blocked } : {}),
              },
            })),
          ],
        };
      },
    ],
  ];
  return (async (url: string, init: RequestInit) => {
    const answer = answers.find(([at]) => at.test(url));
    if (!answer) return new Response("", { status: 404 });
    return Response.json(answer[1](init.body ? JSON.parse(String(init.body)) : { ids: [], fields: [] }));
  }) as unknown as typeof fetch;
}

const sprintOf = async (shop: Shop, asked?: number[][]) => {
  const { sprint } = await readSprint(TEAM, null, "2027-01-18", "Basic x", azure(shop, asked));
  if (!sprint) throw new Error("No sprint came");
  return sprint;
};
const tree = (items: SprintItem[]) => items.map((i) => [i.id, i.tasks.map((t) => t.id)]);

const STORY_AND_BUG: Item[] = [
  { id: 1, type: "Story" },
  { id: 2, type: "Bug", parent: 1 },
  { id: 3, type: "Task", parent: 2 },
  { id: 4, type: "Task", parent: 1 },
];

describe("the taskboard", () => {
  const columnsOf = (sprint: Sprint) => sprint.columns.map((c) => (c.done ? `${c.name} ✓` : c.name));
  const places = (sprint: Sprint) =>
    Object.fromEntries(sprint.items.flatMap((i) => [i, ...i.tasks]).map((w) => [w.id, w.column]));

  it("has the states of the tasks as its columns when the team made none, each task in its own", async () => {
    const items: Item[] = [
      { id: 1, type: "Story" },
      { id: 2, type: "Task", parent: 1, state: "Ready for test" },
      { id: 3, type: "Task" },
    ];
    const sprint = await sprintOf({ items });
    expect(columnsOf(sprint)).toEqual(["New", "Active", "Ready for test", "Closed ✓"]);
    expect(places(sprint)).toEqual({ 1: null, 2: "Ready for test", 3: "Active" });
  });

  it("adds the states only bugs have when the team counts them as tasks", async () => {
    const sprint = await sprintOf({ items: STORY_AND_BUG, tasks: ["Task", "Bug"] });
    expect(columnsOf(sprint)).toEqual(["New", "Triage", "Active", "Ready for test", "Closed ✓", "Fixed ✓"]);
  });

  it("has the team's own columns, and tells two of the same state apart", async () => {
    const sprint = await sprintOf({
      items: [
        { id: 1, type: "Task" },
        { id: 2, type: "Task" },
      ],
      board: [
        ["Ready", ["New"]],
        ["Building", ["Active"]],
        ["Code review", ["Active", "Ready for test"]],
        ["Released", ["Closed"]],
      ],
      placed: { 1: "Building", 2: "Code review" },
    });
    expect(columnsOf(sprint)).toEqual(["Ready", "Building", "Code review", "Released ✓"]);
    expect(sprint.columns.map((c) => c.states)).toEqual([
      ["New"],
      ["Active"],
      ["Active", "Ready for test"],
      ["Closed"],
    ]);
    expect(places(sprint)).toEqual({ 1: "Building", 2: "Code review" });
  });

  it("gives a task that no column holds one by its state, before what is done", async () => {
    const sprint = await sprintOf({
      items: [
        { id: 1, type: "Task", state: "Ready for test" },
        { id: 2, type: "Task", state: "Closed" },
      ],
      board: [
        ["Ready", ["New"]],
        ["Released", ["Closed"]],
      ],
      placed: { 2: "Released" },
    });
    expect(columnsOf(sprint)).toEqual(["Ready", "Ready for test", "Released ✓"]);
    expect(places(sprint)).toEqual({ 1: "Ready for test", 2: "Released" });
  });
});

describe("a sprint's items", () => {
  it("nest a bug's tasks under the bug when bugs count as requirements", async () => {
    const { items } = await sprintOf({ items: STORY_AND_BUG });
    expect(tree(items)).toEqual([
      [1, [4]],
      [2, [3]],
    ]);
  });

  it("nest a bug and its tasks under the story when bugs count as tasks", async () => {
    const { items } = await sprintOf({ items: STORY_AND_BUG, tasks: ["Task", "Bug"] });
    expect(tree(items)).toEqual([[1, [2, 3, 4]]]);
  });

  it("leave a bug out when the team keeps bugs off its backlogs, and show its tasks on their own", async () => {
    const { items } = await sprintOf({ items: STORY_AND_BUG, types: ["Story", "Task"] });
    expect(tree(items)).toEqual([
      [1, [4]],
      [3, []],
    ]);
  });

  it("show a task on its own when its item isn't in the sprint, and survive tasks that are each other's parent", async () => {
    const { items } = await sprintOf({
      items: [
        { id: 5, type: "Task", parent: 99 },
        { id: 6, type: "Task", parent: 6 },
      ],
    });
    expect(tree(items)).toEqual([
      [5, []],
      [6, []],
    ]);
  });

  it("know the epic above them, or what is on top without one, asking for each parent once", async () => {
    const asked: number[][] = [];
    const { items } = await sprintOf(
      {
        items: [
          { id: 1, type: "Story", parent: 20 },
          { id: 2, type: "Bug", parent: 1 },
          { id: 3, type: "Story", parent: 21 },
          { id: 4, type: "Story", parent: 99 },
          { id: 5, type: "Story" },
          { id: 6, type: "Story", parent: 20 },
        ],
        above: [
          { id: 20, type: "Feature", parent: 30 },
          { id: 21, type: "Feature" },
          { id: 30, type: "Epic", parent: 40 },
          { id: 40, type: "Initiative" },
        ],
      },
      asked,
    );
    expect(items.map((i) => i.epic)).toEqual(["Item 30", "Item 30", "Item 21", null, null, "Item 30"]);
    expect(asked.slice(1)).toEqual([[20, 21, 99], [30], [40]]);
  });

  it("come in the backlog's order, however many there are", async () => {
    const items = Array.from({ length: 250 }, (_, i) => ({ id: 1000 - i, type: "Story" }));
    const asked: number[][] = [];
    const sprint = await sprintOf({ items }, asked);
    expect(sprint.items.map((i) => i.id)).toEqual(items.map((i) => i.id));
    expect(asked.map((ids) => ids.length)).toEqual([200, 50]);
  });

  it("say what a team's own state means, who has it and what is blocked", async () => {
    const { items } = await sprintOf({
      items: [
        { id: 1, type: "Story", state: "Ready for test", by: "me", blocked: "Yes" },
        { id: 2, type: "Story", state: "Removed" },
        { id: 3, type: "Story", by: "ana", blocked: "No" },
      ],
    });
    expect(items).toMatchObject([
      { id: 1, category: "resolved", assigned: { name: "Person me", me: true }, blocked: true },
      { id: 3, category: "inProgress", assigned: { name: "Person ana", me: false }, blocked: false },
    ]);
  });
});

describe("the current sprint", () => {
  it("has its dates and its working days so far", async () => {
    const sprint = await sprintOf({ off: [{ start: "2027-01-13T00:00:00Z", end: "2027-01-13T00:00:00Z" }] });
    expect(sprint).toMatchObject({ name: "Sprint 51", start: "2027-01-11", finish: "2027-01-22" });
    expect(sprint.days).toEqual({ gone: 4, all: 9 });
  });

  it("is the coming one between two sprints, and the last one after them all", async () => {
    const past = { name: "Sprint 50", frame: "past" };
    const older = { name: "Sprint 49", frame: "past" };
    expect((await sprintOf({ sprints: [past, { name: "Sprint 52", frame: "future" }] })).name).toBe("Sprint 52");
    expect((await sprintOf({ sprints: [older, past] })).name).toBe("Sprint 50");
  });

  it("counts the days off at the end of the sprint before", async () => {
    const offBefore = [{ start: "2027-01-13T00:00:00Z", end: "2027-01-15T00:00:00Z" }];
    const sprints = [
      { name: "Sprint 50", frame: "past" },
      { name: "Sprint 51", frame: "current" },
    ];
    // `sprintOf` reads on Monday 18 January.
    expect((await sprintOf({ sprints, offBefore })).stillBefore).toBe("2027-01-08");
  });

  it("counts back over a holiday that covers whole sprints", async () => {
    const day = (d: string) => `${d}T00:00:00Z`;
    const sprints = [
      { name: "Sprint 49", frame: "past", start: day("2026-12-14"), finish: day("2026-12-25") },
      { name: "Sprint 50", frame: "past", start: day("2026-12-28"), finish: day("2027-01-08") },
      { ...NOW },
    ];
    const shop = {
      sprints,
      off: [{ start: day("2027-01-11"), end: day("2027-01-15") }],
      offBefore: [{ start: day("2026-12-28"), end: day("2027-01-08") }],
      offLongAgo: [{ start: day("2026-12-21"), end: day("2026-12-25") }],
    };
    expect((await sprintOf(shop)).stillBefore).toBe("2026-12-16");
  });

  it("has no days without dates, and there is none in a team without sprints", async () => {
    expect((await sprintOf({ sprints: [{ name: "Backlog", frame: "current" }] })).days).toBeNull();
    const none = await readSprint(TEAM, null, "2027-01-18", "Basic x", azure({ sprints: [] }));
    expect(none).toEqual({ sprints: [], sprint: null });
  });
});

describe("the team's other sprints", () => {
  const sprints = [
    { name: "Sprint 50", frame: "past" },
    NOW,
    { name: "Sprint 52", frame: "future", start: "2027-01-25T00:00:00Z", finish: "2027-02-05T00:00:00Z" },
    // Without dates, only its place says that it is still to come.
    { name: "Someday", frame: "" },
  ];
  const items = [
    { id: 1, type: "Story", criteria: "<div>It works</div>" },
    { id: 2, type: "Story", criteria: "<div>It works</div>" },
    { id: 3, type: "Task", parent: 2 },
    { id: 4, type: "Story" },
    { id: 5, type: "Task", parent: 4 },
    { id: 6, type: "Task" },
  ];

  it("come with the current one, by where they are from it", async () => {
    const read = await readSprint(TEAM, null, "2027-01-18", "Basic x", azure({ sprints, items }));
    expect(read.sprints.map((s) => [s.name, s.when])).toEqual([
      ["Sprint 50", "past"],
      ["Sprint 51", "current"],
      ["Sprint 52", "coming"],
      ["Someday", "coming"],
    ]);
    expect(read.sprint?.name).toBe("Sprint 51");
    expect(read.sprint?.items[0]).not.toHaveProperty("missing");
  });

  it("are read by their id, a coming one with what its items lack", async () => {
    const read = (id: string) => readSprint(TEAM, id, "2027-01-18", "Basic x", azure({ sprints, items }));
    expect((await read("Sprint 50")).sprint).toMatchObject({ name: "Sprint 50", when: "past" });
    expect((await read("Sprint 52")).sprint?.items.map((i) => [i.id, i.missing])).toEqual([
      [1, "tasks"],
      [2, null],
      [4, "criteria"],
      [6, null],
    ]);
    await expect(read("Sprint 7")).rejects.toThrow("no longer has that sprint");
  });
});

it("counts neither weekends nor a day off across them, and today isn't gone yet", () => {
  const off = [{ start: "2027-01-15", end: "2027-01-18" }];
  expect(sprintDays("2027-01-11", "2027-01-22", { working: WEEK, off }, "2027-01-20")).toEqual({ gone: 5, all: 8 });
  expect(sprintDays("2027-01-11", "2027-01-22", { working: WEEK, off: [] }, "2027-02-01")).toEqual({
    gone: 10,
    all: 10,
  });
});

it("lets an item rest over a weekend and the team's days off before it stands still", () => {
  expect(stillBefore({ working: WEEK, off: [] }, "2027-01-22")).toBe("2027-01-19");
  expect(stillBefore({ working: WEEK, off: [] }, "2027-01-18")).toBe("2027-01-13");
  expect(stillBefore({ working: WEEK, off: [{ start: "2027-01-14", end: "2027-01-15" }] }, "2027-01-18")).toBe(
    "2027-01-11",
  );
  expect(stillBefore({ working: WEEK, off: [{ start: "2026-11-30", end: "2027-01-15" }] }, "2027-01-18")).toBe(
    "2026-11-25",
  );
  expect(stillBefore({ working: [], off: [] }, "2027-01-18")).toBe("2027-01-15");
});

it("lists your teams first, with their sprint and size, and the others by name", async () => {
  const team = (id: string, name: string) => ({ id, name, projectId: "p1", projectName: "Payments" });
  const get = (async (url: string) => {
    if (url.includes("$mine=true")) return Response.json({ value: [team("c", "Platform"), team("b", "Checkout")] });
    if (url.includes("/_apis/teams?"))
      return Response.json({
        value: [team("d", "Web"), team("c", "Platform"), team("a", "Apps"), team("b", "Checkout")],
      });
    if (url.includes("/members?")) return Response.json({ value: [{}, {}, {}] });
    const sprints = url.includes("/b/")
      ? [{ id: "s", name: "Sprint 51", path: "Payments", attributes: { timeFrame: "current" } }]
      : [];
    return Response.json({ value: sprints });
  }) as unknown as typeof fetch;
  const { teams } = await readTeams(["shop"], "Basic x", get);
  expect(teams.map((t) => [t.name, t.yours])).toEqual([
    ["Checkout", { sprint: "Sprint 51", people: 3 }],
    ["Platform", { sprint: null, people: 3 }],
    ["Apps", null],
    ["Web", null],
  ]);
});

it("names the coming sprint between two, and the last one after them all", async () => {
  const sprints: Record<string, [string, string][]> = {
    between: [
      ["Sprint 50", "past"],
      ["Sprint 51", "future"],
      ["Sprint 52", "future"],
    ],
    over: [
      ["Sprint 8", "past"],
      ["Sprint 9", "past"],
    ],
  };
  const get = (async (url: string) => {
    if (url.includes("/_apis/teams?"))
      return Response.json({
        value: Object.keys(sprints).map((id) => ({ id, name: id, projectId: "p1", projectName: "Payments" })),
      });
    if (url.includes("/members?")) return Response.json({ value: [{}] });
    const [, list = []] = Object.entries(sprints).find(([id]) => url.includes(`/${id}/`)) ?? [];
    return Response.json({
      value: list.map(([name, timeFrame]) => ({ id: name, name, path: "Payments", attributes: { timeFrame } })),
    });
  }) as unknown as typeof fetch;
  const { teams } = await readTeams(["shop"], "Basic x", get);
  expect(teams.map((t) => t.yours)).toMatchObject([{ sprint: "Sprint 51" }, { sprint: "Sprint 9" }]);
});

it("lists a team of yours that the cut list of every team leaves out", async () => {
  const get = (async (url: string) => {
    if (url.includes("$mine=true"))
      return Response.json({ value: [{ id: "a", name: "Payments", projectId: "p1", projectName: "shop" }] });
    return Response.json({ value: [] });
  }) as unknown as typeof fetch;
  const { teams } = await readTeams(["shop"], "Basic x", get);
  expect(teams.map((t) => t.name)).toEqual(["Payments"]);
});

it("still lists the rest when an organization refuses or a team's sprint can't be read", async () => {
  const get = (async (url: string) => {
    if (url.includes("/closed/")) return new Response("", { status: 401 });
    if (url.includes("/_apis/teams?"))
      return Response.json({ value: [{ id: "a", name: "Payments", projectId: "p1", projectName: "shop" }] });
    return new Response("", { status: 503 });
  }) as unknown as typeof fetch;
  expect(await readTeams(["closed", "shop"], "Basic x", get)).toMatchObject({
    teams: [{ name: "Payments", yours: { error: expect.stringContaining("503") } }],
    failures: [{ organization: "closed", error: "The sign-in needs Project and Team (Read)." }],
  });
});

it("offers an item the sprint after the current one, or the current one, and the backlog", async () => {
  const sprints = [{ ...NOW, name: "Sprint 50", frame: "past" }, NOW, { ...NOW, name: "Sprint 52", frame: "future" }];
  const from = async (sprint: string, shop: Shop = { sprints }) =>
    (await sprintsFrom({ sprint }, TEAM, "Basic x", azure(shop))).map(({ kind, name, path }) => [kind, name, path]);
  const backlog = ["backlog", "Backlog", TEAM.project];
  expect(await from("Payments\\Sprint 51")).toEqual([["sprint", "Sprint 52", "Payments\\Sprint 52"], backlog]);
  expect(await from("Payments\\Sprint 50")).toEqual([["sprint", "Sprint 51", "Payments\\Sprint 51"], backlog]);
  // In the backlog already.
  expect(await from(TEAM.project)).toEqual([["sprint", "Sprint 51", "Payments\\Sprint 51"]]);
  // The last sprint, of a team whose backlog is a sprint of its own.
  expect(await from("Payments\\Sprint 51", { backlog: "\\Later" })).toEqual([
    ["backlog", "Backlog (Later)", `${TEAM.project}\\Later`],
  ]);
  // Every sprint is over.
  expect(await from("Payments\\Sprint 50", { sprints: [{ ...NOW, frame: "past" }] })).toEqual([backlog]);
});

it("counts a sprint's items as the rows it shows, and those that are finished", async () => {
  const items = [
    { id: 1, type: "Story", state: "Closed" },
    { id: 2, type: "Task", parent: 1 },
    { id: 3, type: "Bug" },
    // Its item is in another sprint, so it is a row of its own.
    { id: 4, type: "Task", parent: 99, state: "Closed" },
    { id: 5, type: "Story", state: "Removed" },
  ];
  const asked: number[][] = [];
  expect(await sprintSizes(TEAM, ["Sprint 50", "Sprint 49"], "Basic x", azure({ items }, asked))).toEqual({
    "Sprint 50": { items: 3, done: 2 },
    "Sprint 49": { items: 3, done: 2 },
  });
  // An item in both is asked for once.
  expect(asked).toEqual([[1, 2, 3, 4, 5]]);
});
