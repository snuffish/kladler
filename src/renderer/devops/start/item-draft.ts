// A session about to start from a work item (plan DO10) or a failed build (DO17): what home fills in. An item and its
// parent are read now.

import type { ExplainedBuild, FailedStep, WorkItemDetails, WorkItemKey } from "@moonvane/azure-devops/protocol";
import type { SessionItem } from "../../../main/sessions/sessions.js";
import { itemNamed } from "../../../shared/copied.js";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";
import { contextOf } from "./context.js";
import type { ContextPart } from "./message.js";

export type ItemDraft = {
  /** The work item the session is for; null for a failed build that is for none of yours. */
  item: SessionItem | null;
  /** What the session does with what it is from. */
  verb: "Start" | "Fix";
  /** What it is from: an item by its number, or "the failed build". */
  name: string;
  /** Whose code it is about, for when no folder is known. */
  code: string;
  /** The message it starts with, until the user writes another. */
  words: string;
  /** What Claude gets to read; the user can take parts away. */
  parts: ContextPart[];
  /** Where a session from this project started last; null when that isn't known. */
  folder: string | null;
  /** What Azure DevOps wouldn't give, so it isn't among the parts. */
  missing: string[];
  /** Azure DevOps MCP servers found in the user's own Claude Code setup, when any. */
  adoTools?: string[];
  /** User opted to turn off their own Azure DevOps MCP tools for this session (false by default). */
  blockAdoTools?: boolean;
};

/** The item's parent with all that is written in it, or why there is none though it has one. */
async function parentOf(
  { organization, related }: WorkItemDetails,
  read: ItemsBridge["read"],
): Promise<{ parent: WorkItemDetails | null; error: string | null }> {
  if ("error" in related) return { parent: null, error: `What it belongs to couldn't be read: ${related.error}` };
  if (!related.parent) return { parent: null, error: null };
  const { id } = related.parent;
  return read({ organization, id }).then(
    (parent) => ({ parent, error: null }),
    (err: unknown) => ({ parent: null, error: `#${id}, which it belongs to, couldn't be read: ${errorText(err)}` }),
  );
}

/** Reads the item for a session to start from; rejects when it can't be read. */
export async function draftFrom(key: WorkItemKey, items: Pick<ItemsBridge, "read" | "start">): Promise<ItemDraft> {
  const details = await items.read(key);
  const { organization, id, project, title, comments, pulls } = details;
  const item = { organization, id, project, title };
  const [{ parent, error }, { folder, discussions, adoTools }] = await Promise.all([
    parentOf(details, items.read),
    items.start(item),
  ]);
  const missing = [
    ...(error ? [error] : []),
    ...(discussions && "error" in comments ? [`The discussion couldn't be read: ${comments.error}`] : []),
    ...pulls.flatMap((p) => ("error" in p ? [`Pull request !${p.id} couldn't be read: ${p.error}`] : [])),
  ];
  return {
    item,
    verb: "Start",
    name: `#${id}`,
    code: project,
    words: `Do ${itemNamed(item)}.`,
    folder,
    missing,
    parts: contextOf(details, parent, discussions),
    ...(adoTools?.length && { adoTools }),
  };
}

/** What fixes a failed build: its log around the failure, the cause Claude found, and the branch it ran on. */
export async function draftOfFix(
  { organization, project, repositoryId, repository, pipeline, branch, commit, pull, cause }: ExplainedBuild,
  { name, log }: FailedStep,
  items: Pick<ItemsBridge, "start">,
  item: SessionItem | null,
): Promise<ItemDraft> {
  const { folder, adoTools } = await items.start({ organization, project, repositoryId, repository });
  const found = cause?.state === "read" ? cause.cause : null;
  return {
    item: item && { ...item, fixesBuild: true },
    verb: "Fix",
    name: "the failed build",
    code: repository,
    words: `The build on ${branch} failed. Fix the cause${found ? " Claude found" : ""}, and run what failed again.`,
    folder,
    missing: [],
    ...(adoTools?.length && { adoTools }),
    parts: [
      ...(found
        ? [{ kind: "cause" as const, name: "The cause", detail: found.title, text: `${found.title}\n\n${found.why}` }]
        : []),
      {
        kind: "log",
        name: "The log",
        detail: `${pipeline}, ${name}`,
        text: `The step "${name}" of ${pipeline}:\n${log}`,
      },
      {
        kind: "branch",
        name: "Branch",
        detail: branch,
        text: `The build ran on the branch ${branch}${pull === null ? ` at ${commit}` : ""}.`,
      },
      ...(pull === null
        ? []
        : [
            {
              kind: "pull" as const,
              name: "Pull request",
              detail: `!${pull}`,
              text: `The branch's pull request is !${pull}. A build for a pull request runs on its merge with the target branch.`,
            },
          ]),
    ],
  };
}
