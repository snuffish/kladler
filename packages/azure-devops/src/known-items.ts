// The items kept in the profile's copy (plan DO5): the last ones opened, each checked whole as it comes back from disk,
// since an item's page trusts every part of it.

import { isObject } from "@moonvane/core/json-file";
import { CRITERION_STATES, type CriteriaCheck, type CriterionCheck } from "./criteria.js";
import type { ItemComment, ItemPull, NearItem, RichText, WorkItemDetails, WorkItemPerson } from "./item.js";

/** A work item as last read, and when, ISO; `check` is what Claude last found of its criteria. */
export type KnownItem = { at: string; item: WorkItemDetails; check?: CriteriaCheck };

/** How many opened items the copy keeps. */
export const KEPT_ITEMS = 50;

type Check = (value: unknown) => boolean;
const text: Check = (v) => typeof v === "string";
const count: Check = (v) => typeof v === "number";
const flag: Check = (v) => typeof v === "boolean";
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const orNull =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const either =
  (...checks: Check[]): Check =>
  (v) =>
    checks.some((c) => c(v));
const list =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);
/** Every part has its check: a part added to the type without one doesn't compile. */
const parts =
  <T>(checks: { [K in keyof Required<T>]: Check }): Check =>
  (v) =>
    isObject(v) && Object.entries<Check>(checks).every(([key, check]) => check(v[key]));

const failed = parts<{ error: string }>({ error: text });
const rich = parts<RichText>({ format: (v) => v === "html" || v === "markdown", text, named: optional(flag) });
const person = parts<WorkItemPerson>({
  name: text,
  id: optional(text),
  avatar: optional(text),
  email: optional(text),
  you: optional(flag),
});
const CATEGORIES: unknown[] = ["proposed", "inProgress", "resolved", "finished", null] satisfies NearItem["category"][];
const NEAR = {
  organization: text,
  id: count,
  type: text,
  title: text,
  state: text,
  category: (v: unknown) => CATEGORIES.includes(v),
  assigned: orNull(person),
};
const near = parts<NearItem>(NEAR);

const details = parts<WorkItemDetails>({
  ...NEAR,
  project: text,
  rev: count,
  sprint: text,
  createdBy: person,
  changedBy: optional(text),
  description: orNull(rich),
  criteria: orNull(rich),
  steps: orNull(rich),
  severity: orNull(text),
  foundIn: orNull(text),
  remaining: orNull(count),
  related: either(
    failed,
    parts<Exclude<WorkItemDetails["related"], { error: string }>>({
      parent: orNull(parts<NearItem & { criteria: RichText | null }>({ ...NEAR, criteria: orNull(rich) })),
      children: list(near),
    }),
  ),
  comments: either(
    failed,
    list(
      parts<ItemComment>({
        id: count,
        author: person,
        text: rich,
        created: text,
        edited: flag,
        mentions: optional(flag),
        mentionsYou: optional(flag),
      }),
    ),
  ),
  branches: list(text),
  pulls: list(
    either(
      parts<Extract<ItemPull, { error: string }>>({ id: count, error: text }),
      parts<Exclude<ItemPull, { error: string }>>({
        id: count,
        repositoryId: text,
        repository: text,
        project: text,
        title: text,
        status: text,
        head: orNull(text),
        approvals: count,
        reviewers: count,
        url: text,
      }),
    ),
  ),
  morePulls: count,
  attachments: list(parts<WorkItemDetails["attachments"][number]>({ name: text, size: orNull(count), url: text })),
  failed: orNull(text),
  readOnly: optional((v) => v === "item" || v === "any"),
  url: text,
});

const checked = parts<CriteriaCheck>({
  at: text,
  pull: count,
  repositoryId: text,
  head: text,
  criteria: list(
    parts<CriterionCheck>({
      criterion: text,
      state: (v) => CRITERION_STATES.some((s) => s === v),
      path: orNull(text),
      note: text,
    }),
  ),
});

const isKnownItem = (v: unknown): v is KnownItem =>
  isObject(v) &&
  typeof v.at === "string" &&
  !Number.isNaN(Date.parse(v.at)) &&
  details(v.item) &&
  optional(checked)(v.check);

/** The kept items that are whole. One from before a part was added is left out: opening the item reads it again. */
export const knownItemsOf = (value: unknown): KnownItem[] => (Array.isArray(value) ? value.filter(isKnownItem) : []);
