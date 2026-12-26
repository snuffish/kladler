// The teams whose sprint you can follow (plan DO3), and a team's current sprint: its items with their tasks, and how
// many of its working days are gone. No Electron import, so tests pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { avatarOf } from "./avatar.js";
import { DevOpsRefused, getJson, type Json, postJson, SignInRefused } from "./get.js";
import type {
  Sprint,
  SprintCategory,
  SprintColumn,
  SprintItem,
  SprintName,
  SprintSize,
  SprintWork,
  Team,
  TeamChoice,
  TeamChoices,
  Teammate,
} from "./protocol.js";

const API = "api-version=7.1";
/** The teams list is only in preview, in every version of the API. */
const TEAMS_API = "api-version=7.1-preview.3";
const MOST_TEAMS = 1000;
/** Work items per request: Azure DevOps refuses more. */
const BATCH = 200;
/** An item stands still once nothing in it moved for this many whole working days. */
const STILL_AFTER = 3;

const FIELDS = [
  "System.WorkItemType",
  "System.Title",
  "System.State",
  "System.AssignedTo",
  "System.Parent",
  "System.ChangedDate",
  "Microsoft.VSTS.CMMI.Blocked",
];

/** What makes an item of a coming sprint ready: long texts, so they are only asked for there. */
const DESCRIBED = ["Microsoft.VSTS.Common.AcceptanceCriteria", "Microsoft.VSTS.TCM.ReproSteps"];

/** What is asked for an item above the sprint's. */
const ABOVE = ["System.WorkItemType", "System.Title", "System.Parent"];

/** What is asked for to count a sprint's items. */
const SIZED = ["System.WorkItemType", "System.State", "System.Parent"];

const CATEGORIES: Record<string, SprintCategory> = {
  Proposed: "proposed",
  InProgress: "inProgress",
  Resolved: "resolved",
  Completed: "finished",
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY = 24 * 60 * 60_000;

const at = (s: string) => encodeURIComponent(s);
const orgUrl = (organization: string) => `https://dev.azure.com/${at(organization)}`;
const teamUrl = (t: Team) => `${orgUrl(t.organization)}/${at(t.projectId)}/${at(t.id)}/_apis/work`;

function listOf(answer: Json, key: string, what: string): Json[] {
  const list = answer[key];
  if (!Array.isArray(list)) throw new Error(`Azure DevOps sent no ${what}`);
  return list.filter(isObject);
}

function textOf(from: Json, key: string, what: string): string {
  const value = from[key];
  if (typeof value !== "string") throw new Error(`Azure DevOps sent ${what} without ${key}`);
  return value;
}

/** The calendar day of a sprint's or a day off's date, which Azure DevOps sends as that day's midnight in UTC. */
const dayOf = (value: unknown) => (typeof value === "string" ? value.slice(0, 10) : null);

type Iteration = {
  id: string;
  name: string;
  path: string;
  start: string | null;
  finish: string | null;
  frame: unknown;
};

/** Azure DevOps doesn't give the sign-in this team. */
export class NoAccess extends Error {
  constructor(team: Team) {
    super(`You don't have access to the team ${team.name} in ${team.project}, or it no longer exists`);
  }
}

/** The team's sprints, the first one first. */
async function iterationsOf(team: Team, auth: string, get: typeof fetch): Promise<Iteration[]> {
  const answer = await getJson(`${teamUrl(team)}/teamsettings/iterations?${API}`, auth, get).catch((err: unknown) => {
    // It answers 404 for a project you may not see, as for one that is gone.
    const noAccess = err instanceof DevOpsRefused && (err.status === 403 || err.status === 404);
    throw noAccess ? new NoAccess(team) : err;
  });
  return listOf(answer, "value", "sprints").map((i) => {
    const dates = isObject(i.attributes) ? i.attributes : {};
    return {
      id: textOf(i, "id", "a sprint"),
      name: textOf(i, "name", "a sprint"),
      path: textOf(i, "path", "a sprint"),
      start: dayOf(dates.startDate),
      finish: dayOf(dates.finishDate),
      frame: dates.timeFrame,
    };
  });
}

/** The sprint the team is in; between two, the coming one, and after the last, that one. */
const currentOf = (all: Iteration[]) =>
  all.find((i) => i.frame === "current") ?? all.find((i) => i.frame === "future") ?? all.at(-1);

/** The team's sprints by where they are from the current one: one without dates has only its place in the list. */
function namesOf(all: Iteration[]): SprintName[] {
  const now = all.findIndex((i) => i === currentOf(all));
  return all.map(({ frame: _, ...i }, at) => ({
    ...i,
    when: at === now ? "current" : at < now ? "past" : "coming",
  }));
}

type Calendar = { working: readonly string[]; off: readonly { start: string; end: string }[] };

/** Whether the team works on a day, given as its midnight in UTC: not on its days off, nor on weekends unless it says so. */
function works(time: number, { working, off }: Calendar): boolean {
  const date = new Date(time);
  const day = date.toISOString().slice(0, 10);
  return working.includes(WEEKDAYS[date.getUTCDay()] ?? "") && !off.some((o) => o.start <= day && day <= o.end);
}

/** The sprint's working days before `today`, and in all. */
export function sprintDays(start: string, finish: string, calendar: Calendar, today: string) {
  let gone = 0;
  let all = 0;
  for (let t = Date.parse(start); t <= Date.parse(finish); t += DAY) {
    if (!works(t, calendar)) continue;
    all += 1;
    if (t < Date.parse(today)) gone += 1;
  }
  return { gone, all };
}

/** The first of the last few whole working days before `today`: what moved last before it stands still. */
export function stillBefore(calendar: Calendar, today: string): string {
  let t = Date.parse(today);
  // A team that works on no weekday still gets an answer.
  if (!WEEKDAYS.some((d) => calendar.working.includes(d))) t -= STILL_AFTER * DAY;
  else
    for (let left = STILL_AFTER; left > 0; ) {
      t -= DAY;
      if (works(t, calendar)) left -= 1;
    }
  return new Date(t).toISOString().slice(0, 10);
}

/** The team's days off in a sprint: Azure DevOps keeps those with each sprint. */
async function daysOffOf({ id }: SprintName, team: Team, auth: string, get: typeof fetch): Promise<Calendar["off"]> {
  const free = await getJson(`${teamUrl(team)}/teamsettings/iterations/${at(id)}/teamdaysoff?${API}`, auth, get);
  return listOf(free, "daysOff", "days off").map((d) => ({
    start: textOf(d, "start", "a day off").slice(0, 10),
    end: textOf(d, "end", "a day off").slice(0, 10),
  }));
}

/** The team's working week, and its days off in the last of `sprints` and as far back as decides what stands still. */
async function calendarOf(
  sprints: SprintName[],
  today: string,
  team: Team,
  auth: string,
  get: typeof fetch,
): Promise<Calendar> {
  // The one before too: early in a sprint, the last working days reach back into it.
  const near = sprints.slice(-2);
  const [settings, ...free] = await Promise.all([
    getJson(`${teamUrl(team)}/teamsettings?${API}`, auth, get),
    ...near.map((s) => daysOffOf(s, team, auth, get)),
  ]);
  if (!Array.isArray(settings.workingDays)) throw new Error("Azure DevOps sent no working days for the team");
  let calendar: Calendar = { working: settings.workingDays.map(String), off: free.flat() };
  let [first] = near;
  // A holiday can cover whole sprints, so an earlier one says whether the days counted back to were worked.
  for (const before of sprints.slice(0, -2).reverse()) {
    if (!first?.start || stillBefore(calendar, today) >= first.start) break;
    calendar = { ...calendar, off: [...calendar.off, ...(await daysOffOf(before, team, auth, get))] };
    first = before;
  }
  return calendar;
}

/** How the team works: which types are tasks (bugs too, if it says so), and what each type's states mean. */
type Process = { tasks: Set<string>; states: Map<string, SprintCategory> };

async function processOf(team: Team, auth: string, get: typeof fetch): Promise<Process> {
  const config = await getJson(`${teamUrl(team)}/backlogconfiguration?${API}`, auth, get);
  const level = isObject(config.taskBacklog) ? config.taskBacklog : {};
  const states = new Map<string, SprintCategory>();
  for (const type of listOf(config, "workItemTypeMappedStates", "states")) {
    for (const [state, name] of Object.entries(isObject(type.states) ? type.states : {})) {
      const category = CATEGORIES[String(name)];
      if (category) states.set(`${type.workItemTypeName}/${state}`, category);
    }
  }
  return { tasks: new Set(listOf(level, "workItemTypes", "task types").map((t) => String(t.name))), states };
}

type Read = SprintWork & { parent: number | null; described: boolean };

function workOf(item: Json, team: Team, me: string, states: Process["states"]): Read | null {
  if (typeof item.id !== "number") throw new Error("Azure DevOps sent a work item without a number");
  const fields = isObject(item.fields) ? item.fields : {};
  const what = `work item ${item.id}`;
  const type = textOf(fields, "System.WorkItemType", what);
  const state = textOf(fields, "System.State", what);
  const category = states.get(`${type}/${state}`);
  // The team's backlogs name every state they show. What they don't name is removed, or of a type the team keeps off
  // its backlogs, such as bugs; Azure DevOps leaves those out of the sprint too.
  if (!category) return null;
  const by = isObject(fields["System.AssignedTo"]) ? fields["System.AssignedTo"] : null;
  return {
    id: item.id,
    type,
    title: textOf(fields, "System.Title", what),
    state,
    category,
    assigned: by && {
      name: textOf(by, "displayName", "a person"),
      ...avatarOf(team.organization, by),
      me: by.id === me,
    },
    changed: textOf(fields, "System.ChangedDate", what),
    blocked: fields["Microsoft.VSTS.CMMI.Blocked"] === "Yes",
    url: `${orgUrl(team.organization)}/${at(team.projectId)}/_workitems/edit/${item.id}`,
    column: null,
    // Azure DevOps leaves out a field that is empty.
    described: DESCRIBED.some((f) => fields[f] !== undefined),
    parent: parentOf(fields),
  };
}

/** Finds the item a task belongs to, however deep; one whose item isn't in the sprint is a row of its own. */
function rowOf<W extends Pick<Read, "id" | "type" | "parent">>(work: W[], tasks: Set<string>): (w: W) => W {
  const byId = new Map(work.map((w) => [w.id, w]));
  return (w) => {
    const seen = new Set<number>();
    let top = w;
    while (tasks.has(top.type) && !seen.has(top.id)) {
      seen.add(top.id);
      const parent = top.parent === null ? undefined : byId.get(top.parent);
      if (!parent) break;
      top = parent;
    }
    return top;
  };
}

/** Each task under the item it belongs to. */
function nest(work: Read[], tasks: Set<string>, epics: Map<number, string>): SprintItem[] {
  const itemOf = rowOf(work, tasks);
  const rows = new Map<number, SprintItem>();
  const under: [Read, SprintWork][] = [];
  for (const w of work) {
    const { parent: _, described: __, ...item } = w;
    const top = itemOf(w);
    if (top === w) rows.set(w.id, { ...item, tasks: [], epic: epics.get(w.id) ?? null });
    else under.push([top, item]);
  }
  for (const [top, task] of under) rows.get(top.id)?.tasks.push(task);
  return [...rows.values()];
}

/** Work items by their ids, in an order of Azure DevOps' own. */
async function batchOf(ids: unknown[], fields: string[], team: Team, auth: string, get: typeof fetch): Promise<Json[]> {
  const url = `${orgUrl(team.organization)}/_apis/wit/workitemsbatch?${API}`;
  const batches: Promise<unknown>[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    batches.push(postJson(url, { ids: ids.slice(i, i + BATCH), fields, errorPolicy: "omit" }, auth, get));
  }
  // Azure DevOps sends null for an item you may not see; listOf drops it.
  return (await Promise.all(batches)).flatMap((b) => listOf(isObject(b) ? b : {}, "value", "work items"));
}

type Above = Pick<Read, "id" | "type" | "title" | "parent">;

const parentOf = (fields: Json) => (typeof fields["System.Parent"] === "number" ? fields["System.Parent"] : null);

/** The title of the epic above each item: they are seldom in the sprint, so what is above it is read level by level. */
async function epicsOf(work: Read[], team: Team, auth: string, get: typeof fetch): Promise<Map<number, string>> {
  const known = new Map<number, Above | null>(work.map((w) => [w.id, w]));
  let level: Above[] = work;
  while (level.length > 0) {
    const ids = [...new Set(level.flatMap((w) => w.parent ?? []))].filter((id) => !known.has(id));
    // Asked for once, also when it doesn't come.
    for (const id of ids) known.set(id, null);
    level = (await batchOf(ids, ABOVE, team, auth, get)).map((item) => {
      const fields = isObject(item.fields) ? item.fields : {};
      const what = "a parent";
      if (typeof item.id !== "number") throw new Error("Azure DevOps sent a parent without a number");
      return {
        id: item.id,
        type: textOf(fields, "System.WorkItemType", what),
        title: textOf(fields, "System.Title", what),
        parent: parentOf(fields),
      };
    });
    for (const a of level) known.set(a.id, a);
  }
  const epics = new Map<number, string>();
  for (const w of work) {
    const seen = new Set([w.id]);
    let top: Above | null = null;
    let next = w.parent;
    while (next !== null && !seen.has(next) && top?.type !== "Epic") {
      seen.add(next);
      const above: Above | null = known.get(next) ?? null;
      if (!above) break;
      top = above;
      next = above.parent;
    }
    if (top) epics.set(w.id, top.title);
  }
  return epics;
}

const ORDER: readonly SprintCategory[] = ["proposed", "inProgress", "resolved", "finished"];

/** The team's own columns, and which one each of the sprint's tasks is in: two columns can stand for the same state. */
async function ownBoard(columns: Json[], states: Process["states"], url: string, auth: string, get: typeof fetch) {
  const placed = listOf(await getJson(url, auth, get), "value", "places on the taskboard");
  const order = (c: Json) => (typeof c.order === "number" ? c.order : 0);
  return {
    columns: columns
      .toSorted((a, b) => order(a) - order(b))
      .map((c): SprintColumn => {
        const mapped = listOf(c, "mappings", "states for a column");
        const finished = mapped.every((m) => states.get(`${m.workItemType}/${m.state}`) === "finished");
        const mappedStates = [...new Set(mapped.flatMap((m) => (typeof m.state === "string" ? [m.state] : [])))];
        return {
          name: textOf(c, "name", "a column"),
          done: mapped.length > 0 && finished,
          ...(mappedStates.length > 0 && { states: mappedStates }),
        };
      }),
    at: new Map(placed.map((p) => [p.workItemId, p.column])),
  };
}

/** A column for each state of the task types, by what the states mean: one that two types share is one column. */
async function stateColumns({ tasks, states }: Process, team: Team, auth: string, get: typeof fetch) {
  const types = `${orgUrl(team.organization)}/${at(team.projectId)}/_apis/wit/workitemtypes`;
  const all = await Promise.all(
    [...tasks].map(async (type) => {
      const answer = await getJson(`${types}/${at(type)}/states?${API}`, auth, get);
      return listOf(answer, "value", "states").flatMap((s) => {
        const name = textOf(s, "name", "a state");
        // One that no backlog names is for what was removed.
        const category = states.get(`${type}/${name}`);
        return category ? [{ name, category }] : [];
      });
    }),
  );
  const named = new Map<string, SprintColumn>();
  for (const { name, category } of all.flat().sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category))) {
    if (!named.has(name)) named.set(name, { name, done: category === "finished" });
  }
  return [...named.values()];
}

/** The team's taskboard, with each task of `work` put in its column: one that no column holds gets one by its state. */
async function boardOf(
  work: Read[],
  sprint: SprintName,
  process: Process,
  team: Team,
  auth: string,
  get: typeof fetch,
): Promise<SprintColumn[]> {
  const board = await getJson(`${teamUrl(team)}/taskboardcolumns?${API}`, auth, get);
  const { columns, at: placed } =
    board.isCustomized === true
      ? await ownBoard(
          listOf(board, "columns", "columns"),
          process.states,
          `${teamUrl(team)}/taskboardworkitems/${at(sprint.id)}?${API}`,
          auth,
          get,
        )
      : { columns: await stateColumns(process, team, auth, get), at: new Map<unknown, unknown>() };
  const names = new Set(columns.map((c) => c.name));
  const open = columns.filter((c) => !c.done);
  const done = columns.filter((c) => c.done);
  for (const w of work) {
    if (!process.tasks.has(w.type)) continue;
    const column = placed.get(w.id);
    w.column = typeof column === "string" && names.has(column) ? column : w.state;
    if (names.has(w.column)) continue;
    names.add(w.column);
    const finished = w.category === "finished";
    (finished ? done : open).push({ name: w.column, done: finished });
  }
  return [...open, ...done];
}

async function idsIn(id: string, team: Team, auth: string, get: typeof fetch): Promise<unknown[]> {
  const links = await getJson(`${teamUrl(team)}/teamsettings/iterations/${at(id)}/workitems?${API}`, auth, get);
  // An item under two others comes twice.
  return [
    ...new Set(
      listOf(links, "workItemRelations", "items for the sprint").map((l) => (isObject(l.target) ? l.target.id : null)),
    ),
  ];
}

async function itemsOf(
  sprint: SprintName,
  team: Team,
  auth: string,
  get: typeof fetch,
): Promise<Pick<Sprint, "columns" | "items">> {
  const base = orgUrl(team.organization);
  const [process, asked, connection] = await Promise.all([
    processOf(team, auth, get),
    idsIn(sprint.id, team, auth, get),
    getJson(`${base}/_apis/connectionData`, auth, get),
  ]);
  const me = textOf(isObject(connection.authenticatedUser) ? connection.authenticatedUser : {}, "id", "your identity");
  const coming = sprint.when === "coming";
  const fields = coming ? [...FIELDS, ...DESCRIBED] : FIELDS;
  const order = new Map(asked.map((id, i) => [id, i]));
  const work = (await batchOf(asked, fields, team, auth, get))
    .map((item) => workOf(item, team, me, process.states))
    .filter((w) => w !== null)
    // A batch comes in an order of its own.
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const [epics, columns] = await Promise.all([
    epicsOf(work, team, auth, get),
    sprint.when === "current" ? boardOf(work, sprint, process, team, auth, get) : [],
  ]);
  const items = nest(work, process.tasks, epics);
  if (!coming) return { columns, items };
  const described = new Set(work.filter((w) => w.described).map((w) => w.id));
  const missing = (i: SprintItem) => {
    // A task on its own is all there is to do.
    if (process.tasks.has(i.type)) return null;
    if (i.tasks.length === 0) return "tasks";
    return described.has(i.id) ? null : "criteria";
  };
  return { columns, items: items.map((i) => ({ ...i, missing: missing(i) })) };
}

/**
 * The team's sprints, and the one asked for with its items: the current one for null, none for a team without sprints.
 * `today` is the day where you are, `YYYY-MM-DD`.
 */
export async function readSprint(
  team: Team,
  id: string | null,
  today: string,
  auth: string,
  get: typeof fetch,
): Promise<{ sprints: SprintName[]; sprint: Sprint | null }> {
  const sprints = namesOf(await iterationsOf(team, auth, get));
  const sprint = sprints.find((s) => (id === null ? s.when === "current" : s.id === id));
  if (!sprint) {
    if (id !== null) throw new Error("The team no longer has that sprint.");
    return { sprints, sprint: null };
  }
  const until = sprints.slice(0, sprints.indexOf(sprint) + 1);
  const [{ columns, items }, calendar] = await Promise.all([
    itemsOf(sprint, team, auth, get),
    calendarOf(until, today, team, auth, get),
  ]);
  const { start, finish } = sprint;
  const days = start && finish ? sprintDays(start, finish, calendar, today) : null;
  return { sprints, sprint: { ...sprint, days, stillBefore: stillBefore(calendar, today), columns, items } };
}

/** How many items each of these sprints has, by its id, counted as the rows it shows. */
export async function sprintSizes(
  team: Team,
  ids: readonly string[],
  auth: string,
  get: typeof fetch,
): Promise<Record<string, SprintSize>> {
  const [{ tasks, states }, sprints] = await Promise.all([
    processOf(team, auth, get),
    Promise.all(ids.map((id) => idsIn(id, team, auth, get))),
  ]);
  const read = await batchOf([...new Set(sprints.flat())], SIZED, team, auth, get);
  const byId = new Map(read.map((item) => [item.id, item]));
  const sizes = sprints.map((all): SprintSize => {
    const work = all.flatMap((id) => {
      const item = byId.get(id);
      if (!item || typeof item.id !== "number") return [];
      const fields = isObject(item.fields) ? item.fields : {};
      const type = String(fields["System.WorkItemType"]);
      const category = states.get(`${type}/${fields["System.State"]}`);
      return category ? [{ id: item.id, type, category, parent: parentOf(fields) }] : [];
    });
    const itemOf = rowOf(work, tasks);
    const rows = work.filter((w) => itemOf(w) === w);
    return { items: rows.length, done: rows.filter((w) => w.category === "finished").length };
  });
  return Object.fromEntries(ids.map((id, i) => [id, sizes[i] as SprintSize]));
}

type TeamKey = Pick<Team, "organization" | "projectId" | "id">;

const membersUrl = (team: TeamKey) =>
  `${orgUrl(team.organization)}/_apis/projects/${at(team.projectId)}/teams/${at(team.id)}/members?$top=${MOST_TEAMS}&${API}`;

/** The people in a team by name; `account` is what a work item is assigned to them by. */
export async function membersOf(
  team: TeamKey,
  auth: string,
  get: typeof fetch,
): Promise<(Teammate & { account: string })[]> {
  const members = listOf(await getJson(membersUrl(team), auth, get), "value", "team members");
  return members
    .flatMap(({ identity }) => {
      // A group in the team can't have a task.
      if (!isObject(identity) || identity.isContainer === true) return [];
      const { id, displayName: name, uniqueName: account } = identity;
      if (typeof id !== "string" || typeof name !== "string" || typeof account !== "string") return [];
      return [{ id, name, account, ...avatarOf(team.organization, identity) }];
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The team that Azure DevOps makes with a project, which its people are in unless someone changed that. */
export async function defaultTeamOf(
  organization: string,
  project: string,
  auth: string,
  get: typeof fetch,
): Promise<TeamKey> {
  const read = await getJson(`${orgUrl(organization)}/_apis/projects/${at(project)}?${API}`, auth, get);
  if (!isObject(read.defaultTeam)) throw new Error(`Azure DevOps named no team of ${project}`);
  return {
    organization,
    projectId: textOf(read, "id", "a project"),
    id: textOf(read.defaultTeam, "id", "a project's team"),
  };
}

async function aboutTeam(team: Team, auth: string, get: typeof fetch) {
  const [sprints, people] = await Promise.all([iterationsOf(team, auth, get), getJson(membersUrl(team), auth, get)]);
  return { sprint: currentOf(sprints)?.name ?? null, people: listOf(people, "value", "team members").length };
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The teams you can follow in an organization: yours first, with their sprint and size, then the others by name. */
async function teamsOf(organization: string, auth: string, get: typeof fetch): Promise<TeamChoice[]> {
  const url = `${orgUrl(organization)}/_apis/teams?$top=${MOST_TEAMS}`;
  const [mine, all] = await Promise.all([
    getJson(`${url}&$mine=true&${TEAMS_API}`, auth, get),
    getJson(`${url}&${TEAMS_API}`, auth, get),
  ]);
  const teamOf = (t: Json): Team => ({
    organization,
    projectId: textOf(t, "projectId", "a team"),
    project: textOf(t, "projectName", "a team"),
    id: textOf(t, "id", "a team"),
    name: textOf(t, "name", "a team"),
  });
  const byName = (a: Team, b: Team) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name);
  const yours = listOf(mine, "value", "teams").map(teamOf).sort(byName);
  // From their own answer: a large organization's list of every team is cut, and may leave yours out.
  const others = listOf(all, "value", "teams")
    .map(teamOf)
    .filter((t) => !yours.some((y) => y.id === t.id))
    .sort(byName);
  const about = yours.map(async (t) => ({
    ...t,
    yours: await aboutTeam(t, auth, get).catch((err: unknown) => ({ error: messageOf(err) })),
  }));
  return [...(await Promise.all(about)), ...others.map((t) => ({ ...t, yours: null }))];
}

/** The teams you can follow in every organization; one that fails is named, and the others' still come. */
export async function readTeams(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
): Promise<TeamChoices> {
  const failures: TeamChoices["failures"] = [];
  const read = organizations.map((organization) =>
    teamsOf(organization, auth, get).catch((err: unknown) => {
      const error = err instanceof SignInRefused ? "The sign-in needs Project and Team (Read)." : messageOf(err);
      failures.push({ organization, error });
      return [];
    }),
  );
  return { teams: (await Promise.all(read)).flat(), failures };
}

/** Where an item can go among the followed team's sprints: `path` is what Azure DevOps calls it. */
export type SprintChoice = { kind: "sprint" | "backlog"; name: string; path: string };

/**
 * The sprint after the current one for an item in that, else the current one; and the team's backlog. Only the ones the
 * item isn't in.
 */
export async function sprintsFrom(
  item: { sprint: string },
  team: Team,
  auth: string,
  get: typeof fetch,
): Promise<SprintChoice[]> {
  const [iterations, settings] = await Promise.all([
    iterationsOf(team, auth, get),
    getJson(`${teamUrl(team)}/teamsettings?${API}`, auth, get),
  ]);
  const current = currentOf(iterations);
  // After the last sprint there is none to go to.
  const now = current?.frame === "past" ? undefined : current;
  const next = now?.path === item.sprint ? iterations[iterations.indexOf(now) + 1] : now;
  const root = isObject(settings.backlogIteration) ? settings.backlogIteration : {};
  // It leaves out the project, whose own sprint is "", where the sprints' paths start with it.
  const under = textOf(root, "path", "the team's backlog").replace(/^\\/, "");
  const backlog = under === "" ? team.project : `${team.project}\\${under}`;
  const own = under.split("\\").at(-1);
  const choices: SprintChoice[] = [
    ...(next ? [{ kind: "sprint" as const, name: next.name, path: next.path }] : []),
    { kind: "backlog", name: own ? `Backlog (${own})` : "Backlog", path: backlog },
  ];
  return choices.filter((c) => c.path !== item.sprint);
}
