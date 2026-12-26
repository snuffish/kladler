// Links failed builds on a session's own branch back to that session's work item, so a build whose pull
// request isn't linked to the task — or links only its parent story — still shows on the task. No Electron import.

import { readFile } from "node:fs/promises";
import type { Builds } from "@moonvane/azure-devops/protocol";
import { findTranscript } from "@moonvane/core/cwd";
import { git } from "@moonvane/core/diff";
import { isObject } from "@moonvane/core/json-file";
import { azureRepoOf, originOf } from "../plans/phase-checks.js";
import { namesBranch, type SessionInfo } from "../sessions/sessions.js";

type AzureRepo = NonNullable<ReturnType<typeof azureRepoOf>>;
type ItemSession = SessionInfo & { item: NonNullable<SessionInfo["item"]> };
type Owner = { repo: AzureRepo; branch: string; organization: string; id: number };

function branchFromTranscript(transcript: string): string | null {
  let last: string | null = null;
  for (const raw of transcript.split("\n")) {
    if (!raw.includes("gitBranch")) continue;
    try {
      const line: unknown = JSON.parse(raw);
      const name = isObject(line) && typeof line.gitBranch === "string" ? line.gitBranch.trim() : "";
      if (name && name !== "HEAD") last = name;
    } catch {
      // A blank line or one still being written.
    }
  }
  return last;
}

/** The branch a session worked on: its worktree branch if known (in a shared folder it can be another's), else the last gitBranch in its transcript. */
export async function branchOfSession(
  session: SessionInfo,
  claude: string | null,
  projects: string,
): Promise<string | null> {
  if (session.branch && namesBranch(session)) return session.branch.name;
  if (claude === null) return null;
  try {
    return branchFromTranscript(await readFile(findTranscript(claude, projects), "utf8"));
  } catch {
    return null;
  }
}

const sameRepo = (repo: AzureRepo, build: { organization: string; project: string; repository: string }) =>
  build.organization.toLowerCase() === repo.organization &&
  build.project.toLowerCase() === repo.project &&
  build.repository.toLowerCase() === repo.repository;

async function readFolders(
  sessions: readonly ItemSession[],
): Promise<Map<string, { repo: AzureRepo; current: string }>> {
  const folders = new Map<string, { repo: AzureRepo; current: string }>();
  for (const cwd of new Set(sessions.map((s) => s.cwd))) {
    const repo = azureRepoOf(await originOf(cwd));
    if (!repo) continue;
    const current = (await git(cwd, ["branch", "--show-current"]).catch(() => "")).trim();
    folders.set(cwd, { repo, current });
  }
  return folders;
}

function fallbackBranch(s: ItemSession, peers: readonly ItemSession[], current: string): string | null {
  if (!current) return null;
  const sameItem = peers.every((p) => p.item.organization === s.item.organization && p.item.id === s.item.id);
  const numbers: string[] = current.match(/\d+/g) ?? [];
  return sameItem || numbers.includes(String(s.item.id)) ? current : null;
}

async function ownersOf(
  sessions: readonly ItemSession[],
  branchOf: (session: SessionInfo) => Promise<string | null>,
): Promise<Owner[]> {
  const folders = await readFolders(sessions);
  const owners: Owner[] = [];
  for (const s of sessions) {
    const folder = folders.get(s.cwd);
    if (!folder) continue;
    const peers = sessions.filter((p) => p.cwd === s.cwd);
    const branch = (await branchOf(s).catch(() => null)) ?? fallbackBranch(s, peers, folder.current);
    if (branch) owners.push({ repo: folder.repo, branch, organization: s.item.organization, id: s.item.id });
  }
  return owners;
}

/**
 * Adds the work item id of any session whose repository and branch match a failed build, keeping any existing links.
 */
export async function buildsWithSessions(
  builds: Builds,
  sessions: readonly SessionInfo[],
  branchOf: (session: SessionInfo) => Promise<string | null> = async (s) => s.branch?.name ?? null,
): Promise<Builds> {
  if (builds.state !== "synced" || builds.items.length === 0) return builds;
  const withItem = sessions.filter((s): s is ItemSession => s.item !== undefined);
  if (withItem.length === 0) return builds;
  const owners = await ownersOf(withItem, branchOf);
  if (owners.length === 0) return builds;
  let changed = false;
  const items = builds.items.map((build) => {
    const extra = owners
      .filter(
        (o) =>
          o.branch === build.branch &&
          o.organization.toLowerCase() === build.organization.toLowerCase() &&
          sameRepo(o.repo, build) &&
          !build.items.includes(o.id),
      )
      .map((o) => o.id);
    if (extra.length === 0) return build;
    changed = true;
    return { ...build, items: [...new Set([...extra, ...build.items])] };
  });
  return changed ? { ...builds, items } : builds;
}
