// Writing to work items (plan DO11, decision 0059). The only module that does, and only for what you approved on the
// sheet that shows it. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson, isMissingItem, type Json, postJson, send } from "./get.js";
import { CRITERIA, childIds, isBlank, type WorkItemKey } from "./item.js";
import { type Link, linkOf, linkUrl } from "./links.js";
import type { Mention } from "./mentions.js";
import { type AskedField, askedOf } from "./moves.js";
import { listOf } from "./work.js";

const API = "api-version=7.1";
/** Azure DevOps has comments only as a preview. */
const COMMENTS_API = "api-version=7.1-preview.4";
const PAGE = 50;

/**
 * A comment as the sheet shows it, with every place it names someone or links something, in order. `draft` names this one while it is
 * tried again, also with its text changed.
 */
export type ReplyTo = Said & { draft: string };
/** `links` is absent when it links nothing, as in what waits since before there were any. */
type Said = { text: string; mentions: Mention[]; links?: Link[] };

/** A comment that got no answer: each text of it that was sent, and as whom, and the newest comment before the first. */
export type SentBefore = { tries: Try[]; after: number };
type Try = { html: string; you: string };

export type Sent =
  | { state: "sent" }
  /** An earlier text of it did arrive, so this one wasn't sent. */
  | { state: "arrived" }
  /** Azure DevOps didn't take it. `mayNot`: this sign-in may not write there, to the item or to any. */
  | { state: "refused"; error: string; mayNot: "item" | "any" | null }
  /** No answer came, and it couldn't be found. It may still arrive. */
  | { state: "unsure"; error: string; before: SentBefore };

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const GUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

const isMention = (value: unknown): value is Mention =>
  isObject(value) &&
  typeof value.id === "string" &&
  GUID.test(value.id) &&
  typeof value.name === "string" &&
  Number.isInteger(value.at);

/** The words that are a link in what is sent, in order: whom it names, and what it links. */
const marksIn = ({ mentions, links = [] }: Said) =>
  [
    ...mentions.map(({ id, name, at }) => ({ at, words: `@${name}`, person: id })),
    ...links.map((link) => ({ at: link.at, words: `${link.sign}${link.id}`, link })),
  ].sort((a, b) => a.at - b.at);

/** Whether each stands in the text where it says, after the one before: nothing is named that the text doesn't show. */
function standIn(said: Said): boolean {
  let from = 0;
  return marksIn(said).every(({ words, at }) => {
    const free = at >= from && words.slice(1).trim() !== "" && said.text.startsWith(words, at);
    from = at + words.length;
    return free;
  });
}

/** What a comment links: null when that isn't a list of links. */
function linksOf(value: unknown): Link[] | null {
  if (value === undefined) return [];
  const links = Array.isArray(value) ? value.map(linkOf) : [null];
  const all = links.filter((link) => link !== null);
  return all.length === links.length ? all : null;
}

function saidOf(value: unknown): Said {
  if (isObject(value) && typeof value.text === "string" && value.text.trim()) {
    const { text } = value;
    const named = Array.isArray(value.mentions) && value.mentions.every(isMention) ? value.mentions : null;
    const mentions = named?.map(({ id, name, at }) => ({ id, name, at }));
    const links = linksOf(value.links);
    if (mentions && links) {
      const said: Said = { text, mentions, ...(links.length > 0 && { links }) };
      if (standIn(said)) return said;
    }
  }
  throw new Error("A comment is a text, the people it names and what it links");
}

/** A comment from the window, checked where it enters main. */
export function replyToOf(value: unknown): ReplyTo {
  const said = saidOf(value);
  if (!isObject(value) || typeof value.draft !== "string") throw new Error("A comment is named by its draft");
  return { draft: value.draft, ...said };
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

/** The text as typed, as HTML: Markdown would change some of it. Azure DevOps links no bare number in HTML. */
function htmlOf(said: Said, organization: string): string {
  const { text } = said;
  let html = "";
  let from = text.length - text.trimStart().length;
  for (const { at, words, ...mark } of marksIn(said)) {
    const [href, version] = "link" in mark ? [linkUrl(organization, mark.link), "1.0"] : ["#", `2.0,${mark.person}`];
    html += `${escaped(text.slice(from, at))}<a href="${href}" data-vss-mention="version:${version}">${escaped(words)}</a>`;
    from = at + words.length;
  }
  // HTML keeps no line breaks, no indents and no spaces after the first.
  const kept = (html + escaped(text.slice(from).trimEnd()))
    .replace(/\t/g, "    ")
    .replace(/(?<=^|\n| ) /g, "&nbsp;")
    .replace(/\r?\n/g, "<br>");
  return `<div>${kept}</div>`;
}

const DECODED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** What an entity stands for: a name, `#233` or `#xe9`. */
function decoded(all: string, entity: string): string {
  if (!entity.startsWith("#")) return DECODED[entity] ?? all;
  const code = /^#x/i.test(entity) ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
}

/** The words of a comment, since Azure DevOps may write its HTML in its own way. */
const wordsOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(\w+|#\d+|#x[\da-f]+);/gi, decoded)
    .replace(/\s+/g, "");

type Item = WorkItemKey & { project: string };

const orgUrl = (organization: string) => `https://dev.azure.com/${encodeURIComponent(organization)}`;
const commentsUrl = ({ organization, project, id }: Item) =>
  `${orgUrl(organization)}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments`;

/** The newest comments, back to the one with the number `after` when that is given. */
async function newest(item: Item, after: number | null, auth: string, get: typeof fetch): Promise<Json[]> {
  const said: Json[] = [];
  for (let next = ""; ; ) {
    const page = await getJson(`${commentsUrl(item)}?$top=${PAGE}&order=desc${next}&${COMMENTS_API}`, auth, get);
    if (!Array.isArray(page.comments)) throw new Error("Azure DevOps sent no comments");
    said.push(...page.comments.filter(isObject));
    const { continuationToken: token } = page;
    if (after === null || typeof token !== "string" || !token || said.some((c) => Number(c.id) <= after)) return said;
    next = `&continuationToken=${encodeURIComponent(token)}`;
  }
}

/** Which of the tries is in the discussion now, if any. */
const arrivedOf = (said: Json[], { tries, after }: SentBefore) =>
  tries.find(({ html, you }) =>
    said.some(
      (c) =>
        Number(c.id) > after &&
        isObject(c.createdBy) &&
        c.createdBy.id === you &&
        wordsOf(String(c.text)) === wordsOf(html),
    ),
  );

type Refused = Extract<Sent, { state: "refused" }>;

/** Why a change was refused. A token without the right gets 401, as one that has just run out does. */
async function refusedAs(item: Item, err: DevOpsRefused, auth: string, get: typeof fetch): Promise<Refused> {
  const refused = { state: "refused", error: err.message } as const;
  if (err.status === 401) return { ...refused, mayNot: (await stillReads(item, auth, get)) ? "any" : null };
  return { ...refused, mayNot: err.status === 403 ? "item" : null };
}

/** Whether a sign-in that was refused a change still reads the discussion, so only the right to write is missing. */
const stillReads = (item: Item, auth: string, get: typeof fetch) =>
  getJson(`${commentsUrl(item)}?$top=1&${COMMENTS_API}`, auth, get).then(
    () => true,
    () => false,
  );

const isRefused = (err: DevOpsRefused) => err.status < 500 || isMissingItem(err);

/** Sends `now`, the newest of `sending`'s tries, and looks for it when no answer comes. */
async function sendOnce(item: Item, sending: SentBefore, now: Try, auth: string, get: typeof fetch): Promise<Sent> {
  try {
    await send(`${commentsUrl(item)}?format=html&${COMMENTS_API}`, auth, get, {
      method: "POST",
      body: { text: now.html },
    });
    return { state: "sent" };
  } catch (err) {
    // A gateway that gave up says nothing about whether the comment got through.
    if (err instanceof DevOpsRefused && isRefused(err)) return refusedAs(item, err, auth, get);
    const arrived = await newest(item, sending.after, auth, get).then(
      (said) => arrivedOf(said, sending) === now,
      () => false,
    );
    return arrived ? { state: "sent" } : { state: "unsure", error: reason(err), before: sending };
  }
}

/**
 * Adds a comment to an item's discussion as you, once. When no answer comes it is looked for, and `before`, from tries
 * that ended unsure, is looked for before anything is sent: a comment sent twice would tell people twice. Throws when
 * the discussion can't be read first; then nothing more was sent.
 */
export async function postComment(
  item: Item,
  reply: ReplyTo,
  before: SentBefore | null,
  you: string,
  auth: string,
  get: typeof fetch,
): Promise<Sent> {
  const now: Try = { html: htmlOf(reply, item.organization), you };
  const said = await newest(item, before && before.after, auth, get);
  const earlier = before && arrivedOf(said, before);
  if (earlier) return { state: earlier.html === now.html && earlier.you === you ? "sent" : "arrived" };
  const sending: SentBefore = {
    tries: [now, ...(before?.tries ?? [])],
    after: before?.after ?? Math.max(0, ...said.map((c) => Number(c.id))),
  };
  return sendOnce(item, sending, now, auth, get);
}

const ASSIGNED = "System.AssignedTo";
/** What a change sets: a sprint by its path, a text in the format the item has it in. */
const FIELD = {
  state: "System.State",
  sprint: "System.IterationPath",
  title: "System.Title",
  description: "System.Description",
  criteria: CRITERIA,
} as const;

/**
 * A change as the sheet shows it: from what you saw, at the revision you saw, with a comment if you wrote one, and what
 * you filled in where a rule of the team's process asked for it.
 */
type Change = { rev: number; from: string; to: string; comment: Said | null; filled: Filled[] };
/** To another state or sprint. `unassign`: it is nobody's afterwards. */
export type Move = Change & { what: "state" | "sprint"; unassign?: true };
/** To another title or text. One that isn't there, or is cleared, is "". `markdown`: the item has the text as that. */
export type Edit = Change & { what: "title" | "description" | "criteria"; markdown: boolean };
type Filled = { field: string; value: string };

export type Moved =
  | { state: "sent" }
  /** An earlier try that was not the same did arrive, so this one wasn't sent. */
  | { state: "arrived" }
  /** It was changed since you saw it, and what you changed is `now`: maybe the same one. Nothing was sent. */
  | { state: "changed"; now: string }
  /** Azure DevOps didn't take it. `asks`: the fields it wants first. */
  | (Refused & { asks: AskedField[] })
  /** No answer came, and the item doesn't have it. It may still arrive. */
  | { state: "unsure"; error: string; tries: (Move | Edit)[] };

/** What the move itself sets, which no filled in field may say otherwise. */
const OWN = new Set(["system.state", "system.iterationpath", "system.history", "system.rev", "system.id"]);

const isFilled = (value: unknown): value is Filled =>
  isObject(value) &&
  typeof value.field === "string" &&
  /^\w+(?:\.[\w-]+)+$/.test(value.field) &&
  !OWN.has(value.field.toLowerCase()) &&
  typeof value.value === "string" &&
  value.value.trim() !== "";

/** What a change from the window has besides what it sets; null when it isn't one. */
function changeOf(value: unknown, samePlace = false): Change | null {
  const { rev, from, to, comment, filled } = isObject(value) ? value : {};
  if (
    !Number.isSafeInteger(rev) ||
    typeof from !== "string" ||
    typeof to !== "string" ||
    (!samePlace && from === to) ||
    !Array.isArray(filled) ||
    !filled.every(isFilled)
  )
    return null;
  return {
    rev: Number(rev),
    from,
    to,
    comment: comment === null ? null : saidOf(comment),
    filled: filled.map(({ field, value: text }) => ({ field, value: text })),
  };
}

const oneOf = <T extends string>(value: unknown, key: string, all: readonly T[]) =>
  isObject(value) ? all.find((one) => one === value[key]) : undefined;

/** A move from the window, checked where it enters main. */
export function moveOf(value: unknown): Move {
  const what = oneOf(value, "what", ["state", "sprint"]);
  const unassign = isObject(value) && value.unassign === true;
  const change = changeOf(value, what === "sprint" && unassign);
  if (!change?.to.trim() || !what)
    throw new Error("A move is a revision, two states or sprints and what was filled in");
  return { what, ...change, ...(unassign && { unassign: true }) };
}

const setsItself = ({ what, filled }: { what: Edit["what"]; filled: Filled[] }) =>
  filled.some(({ field }) => field.toLowerCase() === FIELD[what].toLowerCase());

/** An edited title or text from the window, checked where it enters main. */
export function editOf(value: unknown): Edit {
  const change = changeOf(value);
  const what = oneOf(value, "what", ["title", "description", "criteria"]);
  if (!change || !what || (what === "title" && !change.to.trim()) || setsItself({ what, filled: change.filled }))
    throw new Error("An edit is a revision, two texts and what was filled in, and a title is never empty");
  return { what, ...change, markdown: isObject(value) && value.markdown === true };
}

/** What a change needs besides the change. */
type Mover = { item: Item & { type: string }; you: string; auth: string; get: typeof fetch };

const itemUrl = ({ organization, id }: WorkItemKey) => `${orgUrl(organization)}/_apis/wit/workitems/${id}`;
const fieldsOf = (item: Json) => (isObject(item.fields) ? item.fields : {});

const unassigns = (change: Move | Edit) => "unassign" in change && change.unassign === true;

/** Azure DevOps refuses it unless the item still has the revision, so of all tries at one revision one can count. */
function patch({ item, auth, get }: Mover, change: Move | Edit): Promise<Response> {
  const { what, rev, from, to, comment, filled } = change;
  const add = (field: string, value: string) => ({ op: "add", path: `/fields/${field}`, value });
  const markdown = "markdown" in change && change.markdown;
  return send(`${itemUrl(item)}?${API}`, auth, get, {
    method: "PATCH",
    type: "application/json-patch+json",
    body: [
      { op: "test", path: "/rev", value: rev },
      ...(from === to ? [] : [add(FIELD[what], to)]),
      ...(unassigns(change) ? [add(ASSIGNED, "")] : []),
      // Azure DevOps takes a text for HTML unless told.
      ...(markdown ? [{ op: "add", path: `/multilineFieldsFormat/${FIELD[what]}`, value: "Markdown" }] : []),
      ...filled.map(({ field, value }) => add(field, value)),
      ...(comment ? [add("System.History", htmlOf(comment, item.organization))] : []),
    ],
  });
}

const isText = (what: keyof typeof FIELD) => what === "description" || what === "criteria";

/** What an item has where `what` changes it. */
function heldBy(what: keyof typeof FIELD, item: Json): string {
  const value = fieldsOf(item)[FIELD[what]] ?? "";
  if (typeof value !== "string") throw new Error(`Azure DevOps sent no ${what}`);
  return isText(what) && isBlank(value) ? "" : value;
}

/** Azure DevOps may write a text's HTML in its own way. */
const isSame = (what: keyof typeof FIELD, a: string, b: string) => (isText(what) ? wordsOf(a) === wordsOf(b) : a === b);

/** Whether the revision after the one you saw is this change: it can't be at any other. */
async function landed({ item, you, auth, get }: Mover, change: Move | Edit): Promise<boolean> {
  const { what, rev, from, to, comment, filled } = change;
  const url = `${orgUrl(item.organization)}/_apis/wit/workItems/${item.id}/revisions/${rev + 1}?${API}`;
  const next = await getJson(url, auth, get).catch((err: unknown) => {
    if (err instanceof DevOpsRefused && err.status === 404) return null;
    throw err;
  });
  if (!next) return false;
  const fields = fieldsOf(next);
  const now = heldBy(what, next);
  const { "System.ChangedBy": by, "System.History": history } = fields;
  return (
    // Bold words are the same words, but not the same text.
    (from === to ? unassigns(change) : now !== from) &&
    isSame(what, now, to) &&
    (!unassigns(change) || !fields[ASSIGNED]) &&
    isObject(by) &&
    by.id === you &&
    (!comment || wordsOf(String(history)) === wordsOf(htmlOf(comment, item.organization))) &&
    // A person comes back as more than the name that was filled in.
    filled.every(({ field, value }) => isObject(fields[field]) || String(fields[field]) === value)
  );
}

const same = (a: Change, b: Change) => JSON.stringify({ ...a, rev: 0 }) === JSON.stringify({ ...b, rev: 0 });

/** Which of the tries arrived, said of `change`; null when none did. */
async function arrivedAs(mover: Mover, change: Move | Edit, tries: (Move | Edit)[]): Promise<Moved | null> {
  for (const one of tries) if (await landed(mover, one)) return { state: same(one, change) ? "sent" : "arrived" };
  return null;
}

/**
 * What a refused change came to. The item is read again rather than trusting the answer: Azure DevOps doesn't document
 * how it refuses an old revision. The item's new revision when something else changed.
 */
async function sinceRefused(
  mover: Mover,
  change: Move | Edit,
  tries: (Move | Edit)[],
  refused: DevOpsRefused,
): Promise<Moved | number> {
  const { item, auth, get } = mover;
  const no = async (): Promise<Moved> => {
    const asked = await askedOf(item, refused, auth, get);
    // What it sets is changed where it was written, not in a field beside it.
    const asks = asked.asks.filter(({ field }) => field !== FIELD[change.what]);
    return { ...(await refusedAs(item, refused, auth, get)), ...asked, asks };
  };
  if (refused.status === 401 || refused.status === 403 || isMissingItem(refused)) return no();
  try {
    const arrived = await arrivedAs(mover, change, tries);
    if (arrived) return arrived;
    const now = await getJson(`${itemUrl(item)}?fields=${FIELD[change.what]}&${API}`, auth, get);
    const at = heldBy(change.what, now);
    if (typeof now.rev !== "number") throw new Error("Azure DevOps sent no revision");
    if (now.rev === change.rev) return no();
    // What you filled in may be what changed, or who has it, so that is yours to see first.
    const mine = change.filled.length === 0 && !unassigns(change);
    return at === change.from && mine ? now.rev : { state: "changed", now: at };
  } catch {
    // It was refused all the same, and Azure DevOps said why.
    return no();
  }
}

/**
 * Moves an item to another state or sprint, or edits its title or a text, as you. `before`, its tries that
 * ended unsure, are looked for before anything is sent. When only something else in the item changed, it goes once more at the new revision. Throws when the item can't be
 * read first; then nothing more was sent.
 */
export async function postChange(mover: Mover, change: Move | Edit, before: (Move | Edit)[]): Promise<Moved> {
  const earlier = await arrivedAs(mover, change, before);
  if (earlier) return earlier;
  let now = change;
  for (let again = true; ; again = false) {
    const tries = [now, ...before];
    try {
      await patch(mover, now);
      return { state: "sent" };
    } catch (err) {
      // A gateway that gave up says nothing about whether the move got through.
      if (!(err instanceof DevOpsRefused) || !isRefused(err)) {
        const arrived = await arrivedAs(mover, change, tries).catch(() => null);
        return arrived ?? { state: "unsure", error: reason(err), tries };
      }
      const since = await sinceRefused(mover, now, tries, err);
      if (typeof since !== "number") return since;
      if (!again) return { state: "changed", now: change.from };
      now = { ...change, rev: since };
    }
  }
}

/**
 * Tasks to make under an item, in order, as the sheet shows them: in the sprint you saw the item in. `children` are the
 * tasks it had then, with those that tries before this one made.
 */
export type NewTasks = { sprint: string; children: number[]; tasks: NewTask[] };
/** `who` gets it, by their id; nobody when null. */
type NewTask = { title: string; hours: number | null; who: string | null };

/** `made` are the numbers of the first tasks of those asked for; the ones after them don't exist, but for an `unsure` one. */
export type Made = { made: number[] } & (
  | { state: "sent" }
  /** The item is in another sprint now. Nothing was sent. */
  | { state: "changed" }
  | Refused
  /** No answer came for the task after those made, and it isn't under the item. It may still arrive. */
  | { state: "unsure"; error: string }
);

/** Azure DevOps refuses a longer title. */
const TITLE = 255;

const isNewTask = (value: unknown): value is NewTask =>
  isObject(value) &&
  typeof value.title === "string" &&
  value.title.trim() !== "" &&
  value.title.length <= TITLE &&
  (value.hours === null || (Number.isFinite(value.hours) && Number(value.hours) > 0)) &&
  (value.who === null || typeof value.who === "string");

/** Tasks from the window, checked where they enter main. */
export function newTasksOf(value: unknown): NewTasks {
  const { sprint, children, tasks } = isObject(value) ? value : {};
  if (
    typeof sprint !== "string" ||
    !Array.isArray(children) ||
    !children.every(Number.isSafeInteger) ||
    !Array.isArray(tasks) ||
    tasks.length === 0 ||
    !tasks.every(isNewTask)
  )
    throw new Error("Tasks to make are a sprint, the tasks there are and titles with hours and people");
  return { sprint, children, tasks: tasks.map(({ title, hours, who }) => ({ title: title.trim(), hours, who })) };
}

const parentJson = ({ item, auth, get }: Mover) => getJson(`${itemUrl(item)}?$expand=relations&${API}`, auth, get);

/** The tasks you made under the item that aren't among `known`, by title. */
async function madeSince(mover: Mover, parent: Json, known: readonly number[]): Promise<Map<string, number>> {
  const ids = childIds(parent).filter((id) => !known.includes(id));
  if (ids.length === 0) return new Map();
  const { item, you, auth, get } = mover;
  const url = `${orgUrl(item.organization)}/_apis/wit/workitemsbatch?${API}`;
  const body = { ids, fields: ["System.Title", "System.CreatedBy"], errorPolicy: "omit" };
  const yours = listOf(await postJson(url, body, auth, get)).filter((task) => {
    const by = fieldsOf(task)["System.CreatedBy"];
    return isObject(by) && by.id === you;
  });
  return new Map(yours.map((task) => [String(fieldsOf(task)["System.Title"]), Number(task.id)]));
}

const projectUrl = ({ organization, project }: Item) => `${orgUrl(organization)}/${encodeURIComponent(project)}`;

/** What the team's process calls a task. */
async function taskType({ item, auth, get }: Mover): Promise<string> {
  const url = `${projectUrl(item)}/_apis/wit/workitemtypecategories/Microsoft.TaskCategory?${API}`;
  const { defaultWorkItemType: type } = await getJson(url, auth, get);
  if (!isObject(type) || typeof type.name !== "string") throw new Error("Azure DevOps didn't say what a task is here");
  return type.name;
}

/** Makes one task under the item, in its area and sprint; its number. */
type Assigned = Omit<NewTask, "who"> & { account: string | null };

async function makeTask({ item, auth, get }: Mover, type: string, parent: Json, task: Assigned): Promise<number> {
  const { "System.AreaPath": area, "System.IterationPath": sprint } = fieldsOf(parent);
  const add = (path: string, value: unknown) => ({ op: "add", path, value });
  const url = `${projectUrl(item)}/_apis/wit/workitems/$${encodeURIComponent(type)}?${API}`;
  const res = await send(url, auth, get, {
    method: "POST",
    type: "application/json-patch+json",
    body: [
      add("/fields/System.Title", task.title),
      add("/fields/System.AreaPath", area),
      add("/fields/System.IterationPath", sprint),
      ...(task.hours === null ? [] : [add("/fields/Microsoft.VSTS.Scheduling.RemainingWork", task.hours)]),
      ...(task.account === null ? [] : [add(`/fields/${ASSIGNED}`, task.account)]),
      add("/relations/-", { rel: "System.LinkTypes.Hierarchy-Reverse", url: itemUrl(item) }),
    ],
  });
  const made: unknown = await res.json();
  if (!isObject(made) || typeof made.id !== "number") throw new Error("Azure DevOps sent no number for the task");
  return made.id;
}

/**
 * Makes the tasks under an item as you, one after the other, and stops at the first that isn't made. One you made there
 * since you saw the item is not made again: an earlier try of it that got no answer did arrive. Throws when the item
 * can't be read first; then nothing was sent. `accountOf` says what someone is assigned a task by, or throws.
 */
export async function postTasks(
  mover: Mover,
  { sprint, children, tasks }: NewTasks,
  accountOf: (id: string) => string,
): Promise<Made> {
  const assigned = tasks.map(({ who, ...task }) => ({ ...task, account: who === null ? null : accountOf(who) }));
  const parent = await parentJson(mover);
  const made: number[] = [];
  if (fieldsOf(parent)["System.IterationPath"] !== sprint) return { state: "changed", made };
  const earlier = await madeSince(mover, parent, children);
  const type = await taskType(mover);
  for (const task of assigned) {
    try {
      made.push(earlier.get(task.title) ?? (await makeTask(mover, type, parent, task)));
      earlier.delete(task.title);
    } catch (err) {
      // A gateway that gave up says nothing about whether the task was made.
      if (err instanceof DevOpsRefused && isRefused(err))
        return { ...(await refusedAs(mover.item, err, mover.auth, mover.get)), made };
      const since = await parentJson(mover)
        .then((now) => madeSince(mover, now, [...children, ...made]))
        .catch(() => new Map<string, number>());
      const arrived = since.get(task.title);
      if (arrived === undefined) return { state: "unsure", error: reason(err), made };
      made.push(arrived);
    }
  }
  return { state: "sent", made };
}

/** `sent` also when the item had the link already. No answer came when it is `unsure`; it can be sent again. */
export type Linked = { state: "sent" } | Refused | { state: "unsure"; error: string };

/** What a link to a pull request is made of. */
export type LinkedPull = { projectId: string; repositoryId: string; id: number };

/** What the window sends to link a pull request, checked where it enters main. */
export function linkedPullOf(value: unknown): LinkedPull {
  const { projectId, repositoryId, id } = isObject(value) && isObject(value.pull) ? value.pull : {};
  if (typeof projectId !== "string" || typeof repositoryId !== "string" || !Number.isSafeInteger(id))
    throw new Error("Linking a pull request needs its project, repository and number");
  return { projectId, repositoryId, id: Number(id) };
}

/** Links a pull request to an item as you. Azure DevOps takes a link once, so trying again never makes two. */
export async function postLink(item: Item, pull: LinkedPull, auth: string, get: typeof fetch): Promise<Linked> {
  const url = `vstfs:///Git/PullRequestId/${[pull.projectId, pull.repositoryId, pull.id].map(encodeURIComponent).join("%2F")}`;
  const has = async () => {
    const { relations } = await getJson(`${itemUrl(item)}?$expand=relations&${API}`, auth, get);
    const all = Array.isArray(relations) ? relations.filter(isObject) : [];
    return all.some((r) => String(r.url).toLowerCase() === url.toLowerCase());
  };
  try {
    const value = { rel: "ArtifactLink", url, attributes: { name: "Pull Request" } };
    await send(`${itemUrl(item)}?${API}`, auth, get, {
      method: "PATCH",
      type: "application/json-patch+json",
      body: [{ op: "add", path: "/relations/-", value }],
    });
    return { state: "sent" };
  } catch (err) {
    if (await has().catch(() => false)) return { state: "sent" };
    if (err instanceof DevOpsRefused && isRefused(err)) return refusedAs(item, err, auth, get);
    return { state: "unsure", error: reason(err) };
  }
}
