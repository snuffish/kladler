// Reading and writing Azure DevOps's REST API with the user's sign-in, shared by every module that talks to it:
// timeout, refused sign-in and error handling, pull request URLs, iterations and paginated change entries.
// No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { type Pull, UNREACHABLE } from "./protocol.js";

export type Json = Record<string, unknown>;

/** What finds a pull request in Azure DevOps. */
export type PullRef = Pick<Pull, "organization" | "projectId" | "repositoryId" | "id">;

/** One changed file from an iteration's changes (folders, trees and submodules already dropped). */
export type IterationChange = {
  /** Path as Azure DevOps sends it (with leading slash); a deleted file's is where it was. */
  path: string;
  /** Previous path as Azure DevOps sends it (with leading slash), defaulting to `path`. */
  originalPath: string;
  changeType: string;
  objectId: string | null;
  originalObjectId: string | null;
  /** What a thread names its file by, for Azure DevOps to move it along with later pushes. */
  trackingId: number | null;
};

/** Azure DevOps answered and refused: what was asked didn't happen. */
export class DevOpsRefused extends Error {
  constructor(
    message: string,
    /** The HTTP status it answered with. */
    readonly status: number,
    /** What it sent with it, when that was JSON. */
    readonly answer: Json | null = null,
  ) {
    super(message);
  }
}

/** Azure DevOps returns 500 with TF237135 when a work item was deleted or can't be seen — a refusal, not a lost answer. */
export const isMissingItem = (err: DevOpsRefused): boolean =>
  err.message.includes("TF237135") || err.answer?.typeKey === "WorkItemUnauthorizedAccessException";

/** Azure DevOps refused the sign-in (401, 203, or its sign-in page). */
export class SignInRefused extends DevOpsRefused {
  constructor() {
    super("Azure DevOps refused the sign-in", 401);
  }
}

/** No network, or none that reaches Azure DevOps. */
export class Unreachable extends Error {
  constructor() {
    super(UNREACHABLE);
  }
}

/** What Node says when it has no connection. */
const NO_NETWORK = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "ENETDOWN",
  "EHOSTUNREACH",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** `fetch`'s failure says only "fetch failed"; its cause says why. */
function noAnswer(err: unknown): unknown {
  if (!(err instanceof TypeError) || !(err.cause instanceof Error)) return err;
  const { code } = err.cause as NodeJS.ErrnoException;
  if (code !== undefined && NO_NETWORK.has(code)) return new Unreachable();
  return new Error(`${err.message}: ${err.cause.message || code}`, { cause: err.cause });
}

const TIMEOUT_MS = 60_000;
const API = "api-version=7.1";
const CHANGES_PAGE = 2000;

const at = (s: string) => encodeURIComponent(s);
const contentType = (res: Response) => (res.headers.get("content-type") ?? "").toLowerCase();

/** The Git repository REST URL for a pull request's repository. */
export function repoUrl(ref: Pick<PullRef, "organization" | "projectId" | "repositoryId">): string {
  return `https://dev.azure.com/${at(ref.organization)}/${at(ref.projectId)}/_apis/git/repositories/${at(ref.repositoryId)}`;
}

/** The pull request's REST URL. */
export function pullUrl(ref: PullRef): string {
  return `${repoUrl(ref)}/pullRequests/${ref.id}`;
}

/** Azure DevOps's reason in a non-OK body (JSON `message`/`Message` or non-HTML plain text), and the body when JSON. */
function errorDetailOf(text: string): { why: string; answer: Json | null } {
  const trimmed = text.trim();
  try {
    const body: unknown = JSON.parse(trimmed);
    if (!isObject(body)) return { why: "", answer: null };
    const msg = typeof body.message === "string" ? body.message : typeof body.Message === "string" ? body.Message : "";
    return { why: msg ? `: ${msg}` : "", answer: body };
  } catch {
    return { why: !trimmed || trimmed.startsWith("<") ? "" : `: ${trimmed.slice(0, 300)}`, answer: null };
  }
}

/** One request to Azure DevOps that answered OK; a refused sign-in or any error status throws `DevOpsRefused`. */
export async function send(
  url: string,
  auth: string,
  fetcher: typeof fetch,
  options: { method?: "GET" | "POST" | "PUT" | "PATCH"; body?: unknown; type?: string; accept?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { Authorization: auth };
  if (options.accept) headers.Accept = options.accept;
  if (options.body !== undefined) headers["Content-Type"] = options.type ?? "application/json";
  const res = await fetcher(url, {
    ...(options.method ? { method: options.method } : {}),
    headers,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  }).catch((err: unknown) => {
    throw noAnswer(err);
  });
  // A bad token gets 203, or 200 with Azure DevOps's HTML sign-in page, not 401.
  if (res.status === 401 || res.status === 203 || (res.ok && contentType(res).includes("text/html"))) {
    throw new SignInRefused();
  }
  if (!res.ok) {
    // Azure DevOps says why it refused in the body's message, such as which file the line diff couldn't find.
    const { why, answer } = errorDetailOf(await res.text().catch(() => ""));
    throw new DevOpsRefused(
      `Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}${why}`,
      res.status,
      answer,
    );
  }
  return res;
}

/** A GET that answered OK; a refused sign-in or any other status throws `DevOpsRefused`. */
export function get(url: string, auth: string, fetcher: typeof fetch): Promise<Response> {
  return send(url, auth, fetcher);
}

async function readJson(res: Response): Promise<unknown> {
  // Azure DevOps answers some refused sign-ins with 200 and a non-JSON sign-in page.
  if (!contentType(res).includes("application/json")) throw new SignInRefused();
  return res.json();
}

/** A GET whose answer is a JSON object. */
export async function getJson(url: string, auth: string, fetcher: typeof fetch): Promise<Json> {
  const res = await send(url, auth, fetcher, { accept: "application/json" });
  const data = await readJson(res);
  if (!isObject(data)) throw new Error(`Azure DevOps sent no object for ${new URL(url).pathname}`);
  return data;
}

/** A POST with a JSON body whose answer is JSON (object or array). */
export async function postJson(url: string, body: unknown, auth: string, fetcher: typeof fetch): Promise<unknown> {
  const res = await send(url, auth, fetcher, { method: "POST", body, accept: "application/json" });
  return readJson(res);
}

/** The pull request's iterations, oldest first, as Azure DevOps lists them. */
export async function listIterations(ref: PullRef, auth: string, fetcher: typeof fetch): Promise<Json[]> {
  const data = await getJson(`${pullUrl(ref)}/iterations?${API}`, auth, fetcher);
  return Array.isArray(data.value) ? data.value.filter(isObject) : [];
}

/** The pull request's latest iteration; throws when Azure DevOps has none yet. */
export async function latestIteration(
  ref: PullRef,
  auth: string,
  fetcher: typeof fetch,
): Promise<Json & { id: number }> {
  const last = (await listIterations(ref, auth, fetcher)).at(-1);
  if (!last || typeof last.id !== "number") throw new Error(`Pull request ${ref.id} has no iterations yet`);
  return last as Json & { id: number };
}

function changeEntryOf(entry: Json): IterationChange | null {
  const item = isObject(entry.item) ? entry.item : {};
  // A pull request's change entries carry no gitObjectType on a file. A folder says isFolder, or "tree"; a submodule
  // says "commit".
  if ((item.gitObjectType ?? "blob") !== "blob" || item.isFolder === true) return null;
  const changeType = typeof entry.changeType === "string" ? entry.changeType : "";
  const originalPath = typeof entry.originalPath === "string" ? entry.originalPath : null;
  // A deleted file has no path any more: `item.path` is null, and only `originalPath` says which it was. The old side
  // of a rename (`sourceRename`) isn't one: the renamed file's own entry has both paths.
  const gone = changeType.toLowerCase().includes("sourcerename") ? null : originalPath;
  const path = typeof item.path === "string" ? item.path : gone;
  if (path === null) return null;
  return {
    path,
    originalPath: originalPath ?? path,
    changeType,
    objectId: typeof item.objectId === "string" ? item.objectId : null,
    originalObjectId: typeof item.originalObjectId === "string" ? item.originalObjectId : null,
    trackingId: typeof entry.changeTrackingId === "number" ? entry.changeTrackingId : null,
  };
}

/** Changed files in `iterationId` compared to `compareTo` (0: target branch), every page of them. */
export async function iterationChanges(
  ref: PullRef,
  iterationId: number,
  compareTo: number,
  auth: string,
  fetcher: typeof fetch,
): Promise<IterationChange[]> {
  const base = `${pullUrl(ref)}/iterations/${iterationId}/changes`;
  const changes: IterationChange[] = [];
  // Azure DevOps may send fewer than asked for and say where to go on (`nextSkip`); no `nextSkip` is the last page.
  for (let skip = 0; ; ) {
    const url = `${base}?$compareTo=${compareTo}&$top=${CHANGES_PAGE}&$skip=${skip}&${API}`;
    const page = await getJson(url, auth, fetcher);
    const entries = Array.isArray(page.changeEntries) ? page.changeEntries.filter(isObject) : [];
    for (const e of entries) {
      const change = changeEntryOf(e);
      if (change) changes.push(change);
    }
    if (typeof page.nextSkip !== "number" || page.nextSkip <= skip) return changes;
    skip = page.nextSkip;
  }
}
