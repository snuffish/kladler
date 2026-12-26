// What a pull request's author says about it, for the Overview (plan WO1): the whole description and the linked work
// items. Azure DevOps' list of pull requests cuts a description at 400 characters and names no work items, so each
// pull request is asked for on its own.

import { isObject } from "@moonvane/core/json-file";
import { getJson, type Json, type PullRef, pullUrl } from "./get.js";
import type { PullAbout, WorkItem } from "./protocol.js";

const API = "api-version=7.1";
/** Work items per request: Azure DevOps refuses more. */
const BATCH = 200;
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The ids of the work items a pull request links; anything that isn't a number is left out of the next address. */
function idsOf(pull: Json): number[] {
  const refs = Array.isArray(pull.workItemRefs) ? pull.workItemRefs.filter(isObject) : [];
  return refs.map((r) => Number(r.id)).filter((id) => Number.isInteger(id) && id > 0);
}

const CLOSED = /^(done|closed|removed|completed|resolved)$/i;
const CHILD_REL = "System.LinkTypes.Hierarchy-Forward";
const WORK_ITEM_URL = /\/workItems\/(\d+)$/i;

function childIdsOf(item: Json): number[] {
  const rels = Array.isArray(item.relations) ? item.relations.filter(isObject) : [];
  const ids: number[] = [];
  for (const r of rels) {
    if (r.rel !== CHILD_REL || typeof r.url !== "string") continue;
    const m = WORK_ITEM_URL.exec(r.url);
    const id = m ? Number(m[1]) : 0;
    if (Number.isInteger(id) && id > 0) ids.push(id);
  }
  return ids;
}

type ItemInfo = { title: string | null; type?: string; children: number[] };

async function readBatch(
  organization: string,
  ids: number[],
  query: string,
  auth: string,
  fetcher: typeof fetch,
): Promise<Json[]> {
  const url = `https://dev.azure.com/${encodeURIComponent(organization)}/_apis/wit/workitems`;
  const found: Json[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const some = ids.slice(i, i + BATCH).join(",");
    const data = await getJson(`${url}?ids=${some}&${query}&errorPolicy=omit&${API}`, auth, fetcher);
    if (Array.isArray(data.value)) found.push(...data.value.filter(isObject));
  }
  return found;
}

function parseItemInfo(raw: readonly Json[]) {
  const info = new Map<number, ItemInfo>();
  const allChildren = new Set<number>();
  for (const item of raw) {
    if (typeof item.id !== "number") continue;
    const fields = isObject(item.fields) ? item.fields : {};
    const title = typeof fields["System.Title"] === "string" ? fields["System.Title"] : null;
    const type = typeof fields["System.WorkItemType"] === "string" ? fields["System.WorkItemType"] : undefined;
    const children = childIdsOf(item);
    for (const c of children) allChildren.add(c);
    info.set(item.id, { title, ...(type && { type }), children });
  }
  return { info, allChildren };
}

function openTaskEntry(c: Json): { id: number; title: string | null } | null {
  if (typeof c.id !== "number") return null;
  const f = isObject(c.fields) ? c.fields : {};
  const cType = typeof f["System.WorkItemType"] === "string" ? f["System.WorkItemType"] : "";
  const cState = typeof f["System.State"] === "string" ? f["System.State"] : "";
  if (cType !== "Task" || CLOSED.test(cState)) return null;
  return { id: c.id, title: typeof f["System.Title"] === "string" ? f["System.Title"] : null };
}

async function readOpenTasks(organization: string, ids: number[], auth: string, fetcher: typeof fetch) {
  const openTasksById = new Map<number, { id: number; title: string | null }>();
  if (ids.length === 0) return openTasksById;
  const childRaw = await readBatch(
    organization,
    ids,
    "fields=System.Title,System.WorkItemType,System.State",
    auth,
    fetcher,
  ).catch(() => []);
  for (const c of childRaw) {
    const task = openTaskEntry(c);
    if (task) openTasksById.set(task.id, task);
  }
  return openTasksById;
}

/** Reads each linked work item's title, type, and any open child tasks (e.g. tasks under a User Story). */
async function itemsInfoOf(organization: string, ids: number[], auth: string, fetcher: typeof fetch) {
  const raw = await readBatch(organization, ids, "$expand=relations", auth, fetcher);
  const { info, allChildren } = parseItemInfo(raw);
  const openTasksById = await readOpenTasks(organization, [...allChildren], auth, fetcher);
  return ids.map((id): WorkItem => {
    const entry = info.get(id);
    if (!entry) return { id, title: null };
    const openTasks = entry.children.flatMap((cid) => {
      const t = openTasksById.get(cid);
      return t ? [t] : [];
    });
    return {
      id,
      title: entry.title,
      ...(entry.type && { type: entry.type }),
      ...(openTasks.length > 0 && { openTasks }),
    };
  });
}

/** One pull request's description and work items; a failure is kept on that pull request, so the others still come. */
export async function pullAbout(ref: PullRef, auth: string, fetcher: typeof fetch): Promise<PullAbout> {
  try {
    const pull = await getJson(`${pullUrl(ref)}?includeWorkItemRefs=true&${API}`, auth, fetcher);
    const description = typeof pull.description === "string" ? pull.description.trim() : "";
    const ids = idsOf(pull);
    if (ids.length === 0) return { description, workItems: [], titlesError: null };
    try {
      const workItems = await itemsInfoOf(ref.organization, ids, auth, fetcher);
      return { description, workItems, titlesError: null };
    } catch (err) {
      return { description, workItems: ids.map((id) => ({ id, title: null })), titlesError: reason(err) };
    }
  } catch (err) {
    return { error: reason(err) };
  }
}
