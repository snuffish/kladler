import { expect, it } from "vitest";
import { readChanged, readWork } from "../src/work.js";

const type = (name: string, states: Record<string, string>) => ({
  name,
  states: Object.entries(states).map(([state, category]) => ({ name: state, category })),
});

const TYPES: Record<string, unknown[]> = {
  Basic: [type("Issue", { "To Do": "Proposed", Doing: "InProgress", Done: "Completed" })],
  Agile: [
    type("Bug", { New: "Proposed", Active: "InProgress", Resolved: "Resolved", Closed: "Completed" }),
    type("User Story", { New: "Proposed", Active: "InProgress", Resolved: "InProgress", Closed: "Completed" }),
  ],
  Own: [type("Task", { "Ready for test": "Resolved", Shipped: "Completed" })],
};

type Item = [id: number, project: string, type: string, state: string];

/** Azure DevOps holding `items` for you in the organization shop; every other organization answers 503. */
function azure(items: Item[]) {
  const asked: string[] = [];
  const get = (async (url: string, init: RequestInit) => {
    asked.push(url);
    if (!url.startsWith("https://dev.azure.com/shop/")) return new Response("", { status: 503 });
    if (url.includes("/wiql?")) {
      const cut = String(init.body).includes("[System.State] <> 'Removed'");
      const found = items.filter((i) => !cut || i[3] !== "Removed");
      return Response.json({ workItems: found.map(([id]) => ({ id })) });
    }
    const project = /shop\/(\w+)\/_apis\/wit\/workitemtypes/.exec(url)?.[1];
    if (project) return Response.json({ value: TYPES[project] });
    const { ids } = JSON.parse(String(init.body)) as { ids: number[] };
    if (ids.length > 200) return new Response("", { status: 400 });
    return Response.json({
      value: ids.map((id) => {
        const item = items.find((i) => i[0] === id);
        // One you may not see comes as null.
        if (!item || item[1] === "Secret") return null;
        return {
          id,
          fields: {
            "System.TeamProject": item[1],
            "System.WorkItemType": item[2],
            "System.Title": `Item ${id}`,
            "System.State": item[3],
            "System.IterationPath": `${item[1]}\\Sprint 51`,
            "System.ChangedDate": new Date(Date.UTC(2026, 11, 1, 0, id)).toISOString(),
          },
        };
      }),
    });
  }) as typeof fetch;
  return { get, asked };
}

it("reads what a state means from each project's own process, and leaves out what is finished", async () => {
  const { get } = azure([
    [1, "Basic", "Issue", "Doing"],
    [2, "Agile", "Bug", "Resolved"],
    [3, "Agile", "User Story", "Resolved"],
    [4, "Own", "Task", "Ready for test"],
    [5, "Own", "Task", "Shipped"],
    [6, "Secret", "Task", "New"],
  ]);
  const { items, failures } = await readWork(["shop"], "Basic x", get, new Map());
  expect(failures).toEqual([]);
  expect(items.map((i) => [i.id, i.state, i.category])).toEqual([
    [4, "Ready for test", "resolved"],
    [3, "Resolved", "inProgress"],
    [2, "Resolved", "resolved"],
    [1, "Doing", "inProgress"],
  ]);
  expect(items[0]).toMatchObject({
    title: "Item 4",
    sprint: "Own\\Sprint 51",
    url: "https://dev.azure.com/shop/Own/_workitems/edit/4",
  });
});

it("reads more than 200 items, and a project's states only once", async () => {
  const { get, asked } = azure(Array.from({ length: 450 }, (_, i): Item => [i + 1, "Basic", "Issue", "To Do"]));
  const known = new Map();
  expect((await readWork(["shop"], "Basic x", get, known)).items).toHaveLength(450);
  await readWork(["shop"], "Basic x", get, known);
  expect(asked.filter((url) => url.includes("workitemtypes"))).toHaveLength(1);
});

it("names an organization that failed, and still gives the others' items", async () => {
  const { get } = azure([[1, "Basic", "Issue", "Doing"]]);
  const { items, failures } = await readWork(["down", "shop"], "Basic x", get, new Map());
  expect(items).toHaveLength(1);
  expect(failures).toMatchObject([{ organization: "down", partial: false }]);
});

it("reads a project's states again for one it doesn't know, and leaves out only the item still in none", async () => {
  const { get } = azure([
    [1, "Own", "Task", "Blocked"],
    [2, "Own", "Task", "Ready for test"],
  ]);
  const known = new Map([["shop/Own", Promise.resolve(new Map())]]);
  const { items, failures } = await readWork(["shop"], "Basic x", get, known);
  expect(items.map((i) => i.id)).toEqual([2]);
  expect(failures).toMatchObject([{ organization: "shop", partial: true, error: expect.stringContaining("Blocked") }]);
});

it("reads what changed since a time, finished items too but none that were cut, and fails only when no organization answers", async () => {
  const { get, asked } = azure([
    [1, "Basic", "Issue", "Doing"],
    [2, "Basic", "Issue", "Done"],
    [3, "Basic", "Issue", "Removed"],
  ]);
  const since = new Date("2026-12-18T08:00:00Z");
  const { items, failures } = await readChanged(since, ["down", "shop"], "Basic x", get, new Map());
  expect(items.map((i) => [i.id, i.category])).toEqual([
    [2, "finished"],
    [1, "inProgress"],
  ]);
  expect(failures).toMatchObject([{ organization: "down" }]);
  // Without it Azure DevOps refuses a time of day.
  expect(asked.find((url) => url.includes("/shop/_apis/wit/wiql?"))).toContain("timePrecision=true");
  await expect(readChanged(since, ["down"], "Basic x", get, new Map())).rejects.toThrow("503");
});

it("reads when a changed item entered its state and who changed it", async () => {
  const get = (async (url: string, init: RequestInit) => {
    if (url.includes("/wiql?")) return Response.json({ workItems: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    if (url.includes("/workitemtypes?")) return Response.json({ value: TYPES.Agile });
    const body = JSON.parse(String(init.body)) as { fields: string[] };
    expect(body.fields).toContain("Microsoft.VSTS.Common.StateChangeDate");
    expect(body.fields).toContain("Microsoft.VSTS.Common.ClosedBy");
    expect(body.fields).toContain("System.ChangedBy");
    return Response.json({
      value: [
        {
          id: 1,
          fields: {
            "System.TeamProject": "Agile",
            "System.WorkItemType": "User Story",
            "System.Title": "Old closed story",
            "System.State": "Closed",
            "System.IterationPath": "Agile\\Sprint 1",
            "System.ChangedDate": "2026-12-26T08:15:00Z",
            "Microsoft.VSTS.Common.StateChangeDate": "2026-12-01T10:00:00Z",
            "Microsoft.VSTS.Common.ClosedBy": { id: "me" },
            "System.ChangedBy": { id: "sara" },
          },
        },
        {
          id: 2,
          fields: {
            "System.TeamProject": "Agile",
            "System.WorkItemType": "Bug",
            "System.Title": "Closed by teammate",
            "System.State": "Closed",
            "System.IterationPath": "Agile\\Sprint 2",
            "System.ChangedDate": "2026-12-26T08:00:00Z",
            "Microsoft.VSTS.Common.StateChangeDate": "2026-12-26T08:00:00Z",
            "Microsoft.VSTS.Common.ClosedBy": { id: "sara" },
            "System.ChangedBy": { id: "sara" },
          },
        },
        {
          id: 3,
          fields: {
            "System.TeamProject": "Agile",
            "System.WorkItemType": "Bug",
            "System.Title": "Basic-style close without ClosedBy",
            "System.State": "Closed",
            "System.IterationPath": "Agile\\Sprint 2",
            "System.ChangedDate": "2026-12-26T07:50:00Z",
            "Microsoft.VSTS.Common.StateChangeDate": "2026-12-26T07:50:00Z",
            "System.ChangedBy": { id: "sara" },
          },
        },
      ],
    });
  }) as typeof fetch;
  const { items } = await readChanged(
    new Date("2026-12-25T09:00:00Z"),
    ["shop"],
    "Basic x",
    get,
    new Map(),
    async () => "me",
  );
  expect(items.map(({ id, stateChanged, stateBy, changedBy }) => ({ id, stateChanged, stateBy, changedBy }))).toEqual([
    { id: 1, stateChanged: "2026-12-01T10:00:00Z", stateBy: "you", changedBy: "other" },
    { id: 2, stateChanged: "2026-12-26T08:00:00Z", stateBy: "other", changedBy: "other" },
    { id: 3, stateChanged: "2026-12-26T07:50:00Z", stateBy: "other", changedBy: "other" },
  ]);
});
