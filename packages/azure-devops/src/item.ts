// One work item as its page shows it (plan DO4): its fields, discussion, tasks, code and attachments, and the pictures
// in its text. Read when it is opened. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { avatarOf } from "./avatar.js";
import { DevOpsRefused, getJson, type Json, type PullRef, postJson, send } from "./get.js";
import type { PullKey } from "./inbox.js";
import type { StateCategory } from "./protocol.js";
import type { PullCheckout } from "./pull-clones.js";
import { branch, commitOf, segment } from "./pulls.js";
import { categories, listOf, type States, textOf } from "./work.js";

const API = "api-version=7.1";
/** Azure DevOps has comments only as a preview. */
const COMMENTS_API = "api-version=7.1-preview.4";
const PAGE = 200;
/** The most pull requests read for one item, since each is a request of its own. */
const PULLS = 10;

export type WorkItemKey = { organization: string; id: number };

/** Text as its author wrote it. The window builds it from allowed elements, never from its HTML. */
/** `named`: the text names people whom Azure DevOps has by their id there, so this isn't what it holds. */
export type RichText = { format: "html" | "markdown"; text: string; named?: true };

/** `id` is theirs in the organization, to name them by; `avatar` names their picture, as a pull request's author's does. */
export type WorkItemPerson = { name: string; id?: string; avatar?: string; email?: string; you?: true };

/** An item beside this one: its parent, a task of its own, or another task of its parent's. */
export type NearItem = WorkItemKey & {
  type: string;
  title: string;
  state: string;
  /** Null when the project no longer has the state, or its states couldn't be read. */
  category: StateCategory | "finished" | null;
  assigned: WorkItemPerson | null;
};

export type ItemComment = {
  id: number;
  author: WorkItemPerson;
  text: RichText;
  /** ISO time. */
  created: string;
  edited: boolean;
  /** It names someone, maybe you. */
  mentions?: true;
  mentionsYou?: true;
};

export type ItemPull =
  | {
      id: number;
      /** Its repository's id, which Settings › Accounts' opt out goes by. */
      repositoryId: string;
      repository: string;
      project: string;
      title: string;
      status: string;
      /** The branch's last commit; null when Azure DevOps sent none. */
      head: string | null;
      approvals: number;
      reviewers: number;
      url: string;
    }
  | { id: number; error: string };

export type WorkItemDetails = NearItem & {
  project: string;
  rev: number;
  /** The sprint's path, such as `Payments\\Sprint 51`; the project's own name when it is in none. */
  sprint: string;
  createdBy: WorkItemPerson;
  /** Who made the last change on the item, when Azure DevOps gave it. */
  changedBy?: string;
  description: RichText | null;
  criteria: RichText | null;
  /** How to see a bug. */
  steps: RichText | null;
  severity: string | null;
  foundIn: string | null;
  /** Hours left, where the team fills them in. */
  remaining: number | null;
  related: { parent: (NearItem & { criteria: RichText | null }) | null; children: NearItem[] } | { error: string };
  comments: ItemComment[] | { error: string };
  branches: string[];
  /** The pull requests linked last. */
  pulls: ItemPull[];
  /** How many more are linked, with those whose link can't be read. */
  morePulls: number;
  attachments: { name: string; size: number | null; url: string }[];
  /** Why `category` or who `you` are is missing, when Azure DevOps didn't say. */
  failed: string | null;
  /** Azure DevOps refused a change from this sign-in, which may not change this item, or any in its organization. */
  readOnly?: "item" | "any";
  /** The item's page in Azure DevOps. */
  url: string;
};

/** What is kept between reads: what each project's states mean, and your id in each organization. */
export type KnownToItems = { states: Map<string, Promise<States>>; you: Map<string, Promise<string>> };

/** What every read of one item needs. */
type Reader = {
  organization: string;
  auth: string;
  get: typeof fetch;
  categoryOf: ReturnType<typeof categories>;
  /** Null when Azure DevOps didn't say. */
  you: string | null;
};

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const orgUrl = (organization: string) => `https://dev.azure.com/${encodeURIComponent(organization)}`;
export const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const relationsOf = (item: Json) => (Array.isArray(item.relations) ? item.relations.filter(isObject) : []);
const fieldsOf = (item: Json) => (isObject(item.fields) ? item.fields : {});

/** A work item's key from the window, checked where it enters main. */
export function workItemKeyOf(value: unknown): WorkItemKey {
  if (isObject(value) && isText(value.organization) && Number.isSafeInteger(value.id)) {
    return { organization: value.organization, id: Number(value.id) };
  }
  throw new Error("A work item is named by its organization and number");
}

/** The work item a session is started from, from the window or a saved list. */
export function sessionItemOf(
  value: unknown,
): WorkItemKey & { project: string; title: string; fixesBuild?: true; blockAdoTools?: string[] } {
  const key = workItemKeyOf(value);
  const { project, title, fixesBuild, blockAdoTools } = isObject(value) ? value : {};
  if (!isText(project) || !isText(title)) throw new Error("A session's work item has a project and a title");
  const blocked = Array.isArray(blockAdoTools)
    ? [...new Set(blockAdoTools.filter((s): s is string => isText(s) && !/\s/.test(s)))]
    : [];
  return {
    ...key,
    project,
    title,
    ...(fixesBuild === true && { fixesBuild }),
    ...(blocked.length > 0 && { blockAdoTools: blocked }),
  };
}

/** A picture the window asks for, checked where it enters main. */
export function pictureOf(value: unknown): { organization: string; src: string } {
  if (isObject(value) && isText(value.organization) && isText(value.src)) {
    return { organization: value.organization, src: value.src };
  }
  throw new Error("A picture is named by its organization and address");
}

/** What reading comments needs. */
type CommentReader = Pick<Reader, "organization" | "auth" | "get" | "you">;

export function personOf(
  { organization, you }: Pick<Reader, "organization" | "you">,
  value: unknown,
): WorkItemPerson | null {
  if (!isObject(value)) return null;
  const name = isText(value.displayName) ? value.displayName : "Someone";
  const { id, uniqueName } = value;
  return {
    name,
    ...(isText(id) && { id }),
    ...avatarOf(organization, value),
    ...(isText(uniqueName) && { email: uniqueName }),
    ...(id === you && { you: true }),
  };
}

/**
 * Whether nothing is in a text: Azure DevOps keeps the empty elements of one someone cleared. A picture is something,
 * and so is an address in angle brackets, as Markdown has them.
 */
export const isBlank = (text: string) => text.replace(/<\/?(?!img\b)[a-z]\w*(?:\s[^>]*)?\/?>|&nbsp;|\s/gi, "") === "";

function richTextOf(item: Json, field: string): RichText | null {
  const text = fieldsOf(item)[field];
  if (!isText(text) || isBlank(text)) return null;
  const formats = isObject(item.multilineFieldsFormat) ? item.multilineFieldsFormat : {};
  if (formats[field] !== "markdown") return { format: "html", text };
  const named = withNames(text, null);
  return { format: "markdown", text: named, ...(named !== text && { named: true }) };
}

async function nearOf(id: unknown, fields: Json, r: Reader): Promise<NearItem> {
  if (typeof id !== "number") throw new Error("Azure DevOps sent a work item without a number");
  const { organization } = r;
  const type = textOf(fields, "System.WorkItemType");
  const state = textOf(fields, "System.State");
  const category = (await r.categoryOf(textOf(fields, "System.TeamProject"), `${type}/${state}`)) ?? null;
  const assigned = personOf(r, fields["System.AssignedTo"]);
  return { organization, id, type, title: textOf(fields, "System.Title"), state, category, assigned };
}

/** The numbers of the items a link of this kind goes to. */
function linkedIds(item: Json, rel: string): number[] {
  return relationsOf(item)
    .filter((r) => r.rel === rel)
    .map((r) => Number(/\/workItems\/(\d+)$/i.exec(String(r.url))?.[1]))
    .filter((id) => id > 0);
}

export const childIds = (item: Json) => linkedIds(item, "System.LinkTypes.Hierarchy-Forward");

/** The whole item, with its links. */
const itemJson = (id: number, r: Reader) =>
  getJson(`${orgUrl(r.organization)}/_apis/wit/workitems/${id}?$expand=all&${API}`, r.auth, r.get);

async function nearItems(ids: number[], r: Reader): Promise<NearItem[]> {
  const fields = ["TeamProject", "WorkItemType", "Title", "State", "AssignedTo"].map((name) => `System.${name}`);
  const near: NearItem[] = [];
  for (let i = 0; i < ids.length; i += PAGE) {
    const body = { ids: ids.slice(i, i + PAGE), fields, errorPolicy: "omit" };
    const url = `${orgUrl(r.organization)}/_apis/wit/workitemsbatch?${API}`;
    for (const item of listOf(await postJson(url, body, r.auth, r.get)))
      near.push(await nearOf(item.id, fieldsOf(item), r));
  }
  return near;
}

export const CRITERIA = "Microsoft.VSTS.Common.AcceptanceCriteria";

async function relatedOf(item: Json, r: Reader): Promise<WorkItemDetails["related"]> {
  try {
    const [parentId] = linkedIds(item, "System.LinkTypes.Hierarchy-Reverse");
    const parent = parentId
      ? await itemJson(parentId, r).catch((err: unknown) => {
          // One you may not see is no parent to show; any other failure is said.
          if (err instanceof DevOpsRefused && (err.status === 403 || err.status === 404)) return null;
          throw err;
        })
      : null;
    return {
      parent: parent && {
        ...(await nearOf(parentId, fieldsOf(parent), r)),
        criteria: richTextOf(parent, CRITERIA),
      },
      children: await nearItems(childIds(item), r),
    };
  } catch (err) {
    return { error: reason(err) };
  }
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** Markdown holds only the id of whom it mentions. Azure DevOps's own rendering has the name, but only comments have one. */
function withNames(text: string, rendered: unknown): string {
  const names = new Map<string, string>();
  for (const [, id, name] of String(rendered ?? "").matchAll(
    /data-vss-mention="version:2\.0,([\da-f-]{36})"[^>]*>@?([^<]*)</gi,
  )) {
    if (id && name)
      names.set(
        id.toLowerCase(),
        name.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e] ?? e),
      );
  }
  return text.replace(/@<([\da-f-]{36})>/gi, (_, id: string) => `@${names.get(id.toLowerCase()) ?? "someone"}`);
}

/** The ids of who a comment names: by a link in HTML, by the id alone in Markdown. */
const mentionsOf = (text: string) =>
  [...text.matchAll(/data-vss-mention="version:2\.0,([\da-f-]{36})"|@<([\da-f-]{36})>/gi)].map(([, html, markdown]) =>
    (html ?? markdown)?.toLowerCase(),
  );

function commentOf(r: CommentReader, c: Json): ItemComment | null {
  if (c.isDeleted === true || typeof c.id !== "number" || typeof c.text !== "string") return null;
  const created = typeof c.createdDate === "string" ? c.createdDate : "";
  const mentions = mentionsOf(c.text);
  return {
    id: c.id,
    author: personOf(r, c.createdBy) ?? { name: "Someone" },
    text:
      c.format === "markdown"
        ? { format: "markdown", text: withNames(c.text, c.renderedText) }
        : { format: "html", text: c.text },
    created,
    edited: typeof c.modifiedDate === "string" && c.modifiedDate !== created,
    ...(mentions.length > 0 && { mentions: true }),
    ...(r.you !== null && mentions.includes(r.you.toLowerCase()) && { mentionsYou: true }),
  };
}

/** An item's comments, oldest first. */
export async function commentsOf(project: string, id: number, r: CommentReader): Promise<ItemComment[]> {
  const base = `${orgUrl(r.organization)}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments`;
  const comments: ItemComment[] = [];
  for (let next = ""; ; ) {
    const url = `${base}?$top=${PAGE}&order=asc&$expand=renderedText${next}&${COMMENTS_API}`;
    const page = await getJson(url, r.auth, r.get);
    if (!Array.isArray(page.comments)) throw new Error("Azure DevOps sent no comments");
    for (const c of page.comments.filter(isObject)) {
      const comment = commentOf(r, c);
      if (comment) comments.push(comment);
    }
    if (!isText(page.continuationToken)) return comments;
    next = `&continuationToken=${encodeURIComponent(page.continuationToken)}`;
  }
}

type GitLink = [project: string, repository: string, name: string];

/** A name from a link; one that isn't encoded right is shown as it is. */
function decoded(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The parts of the links to this kind of Git thing, such as `vstfs:///Git/PullRequestId/<project>%2F<repo>%2F<id>`. */
export function gitLinks(item: Json, kind: string): GitLink[] {
  const id = "([\\da-f-]{36})(?:%2F|/)";
  const parts = new RegExp(`^vstfs:///Git/${kind}/${id}${id}(.+)$`, "i");
  return relationsOf(item).flatMap(({ url }): GitLink[] => {
    const [, project, repository, name] = parts.exec(String(url)) ?? [];
    return project && repository && name ? [[project, repository, decoded(name)]] : [];
  });
}

const headOf = ({ lastMergeSourceCommit: commit }: Json) => commitOf(isObject(commit) ? commit.commitId : null);

async function pullOf([project, repository, name]: GitLink, r: Reader): Promise<ItemPull> {
  const id = Number(name);
  try {
    const at = [project, "_apis/git/repositories", repository, "pullRequests", id].join("/");
    const pull = await getJson(`${orgUrl(r.organization)}/${at}?${API}`, r.auth, r.get);
    const repo = isObject(pull.repository) ? pull.repository : {};
    const of = isObject(repo.project) ? repo.project : {};
    if (!isText(pull.title) || !isText(repo.id) || !isText(repo.name) || !isText(of.name))
      throw new Error("Azure DevOps sent no title or repository");
    // A team among the reviewers votes with its members, so only people count.
    const people = (Array.isArray(pull.reviewers) ? pull.reviewers.filter(isObject) : []).filter((p) => !p.isContainer);
    return {
      id,
      ...{ repositoryId: repo.id, repository: repo.name, project: of.name },
      title: pull.title,
      status: String(pull.status),
      head: headOf(pull),
      approvals: people.filter((p) => Number(p.vote) > 0).length,
      reviewers: people.length,
      url: `${orgUrl(r.organization)}/${encodeURIComponent(of.name)}/_git/${encodeURIComponent(repo.name)}/pullrequest/${id}`,
    };
  } catch (err) {
    return { id, error: reason(err) };
  }
}

/** An open pull request that an item links, as it is now, with what checks its branch out. */
/** A pull request that was merged or closed: its branch may be gone. */
export class PullClosed extends Error {}

export async function linkedPull(
  { organization, repositoryId, id }: PullKey,
  auth: string,
  get: typeof fetch,
): Promise<PullCheckout & PullRef & { title: string }> {
  const at = `_apis/git/repositories/${encodeURIComponent(repositoryId)}/pullRequests/${id}`;
  const pull = await getJson(`${orgUrl(organization)}/${at}?${API}`, auth, get);
  const repo = isObject(pull.repository) ? pull.repository : {};
  const of = isObject(repo.project) ? repo.project : {};
  if (!isText(pull.title) || !isText(repo.name) || !isText(of.id) || !isText(of.name))
    throw new Error(`Azure DevOps sent !${id} without its title or repository`);
  // These name a folder, a branch and a commit for git.
  segment(organization, "an organization");
  segment(repositoryId, "a repository id");
  if (pull.status !== "active") throw new PullClosed(`!${id} isn't open any more, so its branch may be gone`);
  const { title } = pull;
  return {
    ...{ organization, project: of.name, projectId: of.id, repository: repo.name, repositoryId, id, title },
    ...{ source: branch(pull.sourceRefName), head: headOf(pull) },
  };
}

const ATTACHMENT = /\/_apis\/wit\/attachments\/([\da-f-]{36})$/i;

function attachmentsOf(organization: string, item: Json): WorkItemDetails["attachments"] {
  return relationsOf(item).flatMap((relation) => {
    const attributes = isObject(relation.attributes) ? relation.attributes : {};
    const id = relation.rel === "AttachedFile" ? ATTACHMENT.exec(String(relation.url))?.[1] : undefined;
    if (!id || !isText(attributes.name)) return [];
    const { name, resourceSize } = attributes;
    const url = `${orgUrl(organization)}/_apis/wit/attachments/${id}?fileName=${encodeURIComponent(name)}&download=true`;
    return [{ name, size: typeof resourceSize === "number" ? resourceSize : null, url }];
  });
}

/** Your id in an organization, which a guest account's profile id isn't. */
export function yourId(
  organization: string,
  auth: string,
  get: typeof fetch,
  known: KnownToItems["you"],
): Promise<string> {
  const asking =
    known.get(organization) ??
    getJson(`${orgUrl(organization)}/_apis/connectionData`, auth, get).then(({ authenticatedUser: user }) => {
      if (!isObject(user) || !isText(user.id)) throw new Error("Azure DevOps didn't say who you are");
      return user.id;
    });
  known.set(organization, asking);
  // One that failed is asked again at the next read.
  asking.catch(() => known.delete(organization));
  return asking;
}

/**
 * The item with everything its page shows. Its tasks, discussion and pull requests each fail alone. `known` keeps
 * what other reads can use.
 */
export async function readItem(
  { organization, id }: WorkItemKey,
  auth: string,
  get: typeof fetch,
  known: KnownToItems,
): Promise<WorkItemDetails> {
  let failed: string | null = null;
  const orNull = (err: unknown) => {
    failed = reason(err);
    return null;
  };
  const you = await yourId(organization, auth, get, known.you).catch(orNull);
  const lookUp = categories(organization, orgUrl(organization), auth, get, known.states);
  const categoryOf: typeof lookUp = (...state) => lookUp(...state).catch((err) => orNull(err) ?? undefined);
  const r: Reader = { organization, auth, get, categoryOf, you };
  const item = await itemJson(id, r);
  const fields = fieldsOf(item);
  const project = textOf(fields, "System.TeamProject");
  if (typeof item.rev !== "number") throw new Error("Azure DevOps sent a work item without its revision");
  const links = gitLinks(item, "PullRequestId").filter(([, , name]) => /^[1-9]\d*$/.test(name));
  const linked = relationsOf(item).filter(({ url }) => /^vstfs:\/\/\/Git\/PullRequestId\//i.test(String(url))).length;
  const read = links.slice(-PULLS);
  const [near, related, comments, pulls] = await Promise.all([
    nearOf(id, fields, r),
    relatedOf(item, r),
    commentsOf(project, id, r).catch((err: unknown) => ({ error: reason(err) })),
    Promise.all(read.map((link) => pullOf(link, r))),
  ]);
  const severity = fields["Microsoft.VSTS.Common.Severity"];
  const foundIn = fields["Microsoft.VSTS.Build.FoundIn"];
  const remaining = fields["Microsoft.VSTS.Scheduling.RemainingWork"];
  const changedBy = personOf(r, fields["System.ChangedBy"])?.name;
  return {
    ...near,
    project,
    rev: item.rev,
    sprint: textOf(fields, "System.IterationPath"),
    createdBy: personOf(r, fields["System.CreatedBy"]) ?? { name: "Someone" },
    ...(changedBy && { changedBy }),
    description: richTextOf(item, "System.Description"),
    criteria: richTextOf(item, CRITERIA),
    steps: richTextOf(item, "Microsoft.VSTS.TCM.ReproSteps"),
    severity: isText(severity) ? severity : null,
    foundIn: isText(foundIn) ? foundIn : null,
    remaining: typeof remaining === "number" ? remaining : null,
    related,
    comments,
    // A branch's link has GB before its name, a tag's GT.
    branches: gitLinks(item, "Ref").flatMap(([, , name]) => (name.startsWith("GB") ? [name.slice(2)] : [])),
    pulls,
    morePulls: linked - read.length,
    attachments: attachmentsOf(organization, item),
    failed,
    url: `${orgUrl(organization)}/${encodeURIComponent(project)}/_workitems/edit/${id}`,
  };
}

/** The pictures the window shows, by their first bytes: Azure DevOps doesn't always say what an attachment is. */
const PICTURES: [type: string, starts: RegExp][] = [
  ["image/png", /^\x89PNG\r\n/],
  ["image/jpeg", /^\xff\xd8\xff/],
  ["image/gif", /^GIF8/],
  ["image/webp", /^RIFF.{4}WEBP/s],
];

/**
 * A picture in an item's text as a data URL. Only the attachment's id is taken from the text, so the sign-in never goes
 * to an address someone wrote.
 */
export async function itemPicture(
  organization: string,
  src: string,
  auth: string,
  fetcher: typeof fetch,
): Promise<string> {
  const { origin, pathname } = URL.canParse(src) ? new URL(src) : { origin: "", pathname: "" };
  const own = pathname.toLowerCase().startsWith(`/${encodeURIComponent(organization).toLowerCase()}/`);
  const inside =
    (origin === "https://dev.azure.com" && own) || origin === `https://${organization.toLowerCase()}.visualstudio.com`;
  const id = inside ? ATTACHMENT.exec(pathname)?.[1] : undefined;
  if (!id) throw new Error("The picture isn't in Azure DevOps");
  const res = await send(`${orgUrl(organization)}/_apis/wit/attachments/${id}?${API}`, auth, fetcher);
  const bytes = Buffer.from(await res.arrayBuffer());
  const start = bytes.toString("latin1", 0, 12);
  const type = PICTURES.find(([, starts]) => starts.test(start))?.[0];
  if (!type) throw new Error("The picture isn't a PNG, JPEG, GIF or WebP");
  return `data:${type};base64,${bytes.toString("base64")}`;
}
