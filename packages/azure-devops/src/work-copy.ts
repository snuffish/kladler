// The copy of your work items, your team's sprint and the items you opened in the profile (plan DO5), so a launch
// without network still shows them, with the time they were read. No Electron import, so tests use real files.

import { rename, rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type KnownItem, knownItemsOf } from "./known-items.js";
import type { TypeStates } from "./moves.js";
import type { KnownSprint, SprintCategory, SyncFailure, WorkItemRow } from "./protocol.js";

export type WorkCopy = {
  /** The id of the account they were read as, so nobody else is shown them. */
  account: string;
  /** When they were read, ISO. */
  at: string;
  items: WorkItemRow[];
  /** Organizations whose items are missing, with why. */
  failures: SyncFailure[];
  /** The current sprint of the team you followed last; null until one was read. */
  sprint: KnownSprint | null;
  /** The items opened last, the newest at the end. */
  opened: KnownItem[];
  /** Where the types of the items opened can go, by `typeKey`. */
  types: Record<string, TypeStates>;
};

const TEXTS = ["organization", "project", "type", "title", "state", "sprint", "changed", "url"];
const CATEGORIES: unknown[] = ["proposed", "inProgress", "resolved"];

const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

const isRow = (v: unknown): v is WorkItemRow =>
  isObject(v) &&
  typeof v.id === "number" &&
  CATEGORIES.includes(v.category) &&
  TEXTS.every((k) => typeof v[k] === "string");

const isFailure = (v: unknown): v is SyncFailure =>
  isObject(v) && typeof v.organization === "string" && typeof v.error === "string" && typeof v.partial === "boolean";

const SPRINT_CATEGORIES: Record<SprintCategory, true> = {
  proposed: true,
  inProgress: true,
  resolved: true,
  finished: true,
};

const hasTexts = (v: Record<string, unknown>, keys: string[]) => keys.every((k) => typeof v[k] === "string");

const isSprintWork = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === "number" &&
  typeof v.category === "string" &&
  Object.hasOwn(SPRINT_CATEGORIES, v.category) &&
  hasTexts(v, ["type", "title", "state", "changed", "url"]) &&
  (v.column === null || typeof v.column === "string") &&
  (v.assigned === null || (isObject(v.assigned) && hasTexts(v.assigned, ["name"])));

const isSprintItem = (v: unknown): boolean =>
  isObject(v) && isSprintWork(v) && Array.isArray(v.tasks) && v.tasks.every(isSprintWork);

const isSprintName = (v: unknown): boolean => isObject(v) && hasTexts(v, ["id", "name", "path", "when"]);

const isColumn = (v: unknown): boolean =>
  isObject(v) &&
  hasTexts(v, ["name"]) &&
  typeof v.done === "boolean" &&
  (v.states === undefined || (Array.isArray(v.states) && v.states.every((s) => typeof s === "string")));

/** A sprint kept before MoonVane read the team's taskboard. */
const isWithoutBoard = (v: unknown): boolean =>
  isObject(v) && isObject(v.read) && isObject(v.read.sprint) && v.read.sprint.columns === undefined;

function isKnownSprint(v: unknown): v is KnownSprint {
  if (!isObject(v) || !isTime(v.at) || !isObject(v.read)) return false;
  const { team, sprints, sprint } = v.read;
  if (!isObject(team) || !hasTexts(team, ["organization", "projectId", "project", "id", "name"])) return false;
  if (!Array.isArray(sprints) || !sprints.every(isSprintName)) return false;
  if (sprint === null) return true;
  return (
    isObject(sprint) &&
    isSprintName(sprint) &&
    typeof sprint.stillBefore === "string" &&
    Array.isArray(sprint.columns) &&
    sprint.columns.every(isColumn) &&
    Array.isArray(sprint.items) &&
    sprint.items.every(isSprintItem)
  );
}

const isTypeStates = (v: unknown): v is TypeStates =>
  isObject(v) &&
  Array.isArray(v.states) &&
  v.states.every((s) => isObject(s) && hasTexts(s, ["name"])) &&
  isObject(v.next) &&
  Object.values(v.next).every((to) => Array.isArray(to) && to.every((t) => typeof t === "string"));

/** Those that are whole; one that isn't is read again when an item of its type is. */
const typesOf = (v: unknown) =>
  Object.fromEntries(Object.entries(isObject(v) ? v : {}).filter((e): e is [string, TypeStates] => isTypeStates(e[1])));

function copyOf(data: unknown): WorkCopy {
  if (isObject(data)) {
    const { account, at, items, failures } = data;
    // A copy from before sprints were kept has none, and one without the board is read again.
    const sprint = data.sprint === undefined || isWithoutBoard(data.sprint) ? null : data.sprint;
    const rows = Array.isArray(items) && items.every(isRow) ? items : null;
    const failed = Array.isArray(failures) && failures.every(isFailure) ? failures : null;
    if (typeof account === "string" && isTime(at) && rows && failed && (sprint === null || isKnownSprint(sprint)))
      return {
        account,
        at,
        items: rows,
        failures: failed,
        sprint,
        opened: knownItemsOf(data.opened),
        types: typesOf(data.types),
      };
  }
  throw new Error("it isn't a copy of work items");
}

/** The copy kept in `file`: one read, write or delete at a time, in the order they were asked for. */
export function workCopyFile(file: string) {
  const broken = file.replace(/\.json$/, ".broken.json");
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const done = last.then(run);
    last = done.catch(() => undefined);
    return done;
  };
  return {
    /** The copy, or null when there is none. One that can't be read is set aside, and the error says where. */
    read: (): Promise<WorkCopy | null> =>
      inTurn(async () => {
        try {
          const data = await readJsonFile(file);
          return data === undefined ? null : copyOf(data);
        } catch (err) {
          await rename(file, broken);
          const why = err instanceof Error ? err.message : String(err);
          throw new Error(`MoonVane couldn't read its copy of your work and set it aside as ${broken}: ${why}`);
        }
      }),
    // Readable by this user only: it holds the items' text in the clear (decision 0059).
    write: (copy: WorkCopy): Promise<void> => inTurn(() => writeJsonAtomic(file, copy, 0o600)),
    /** Deletes the copy, and one that was set aside. */
    clear: (): Promise<void> =>
      inTurn(async () => {
        await rm(file, { force: true });
        await rm(broken, { force: true });
        // What writeJsonAtomic leaves when MoonVane is killed in the middle of a write.
        await rm(`${file}.moonvane.tmp`, { force: true });
      }),
  };
}
