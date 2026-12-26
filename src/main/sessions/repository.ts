// Which repository a past session's folder belongs to, for History's This project and the Decision Log. It reads git's
// own files instead of running git: History asks for hundreds of folders at once.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** What `<folder>/.git` says the repository's root is, or null when `folder` is no checkout. */
function rootAt(folder: string): string | null {
  const dotGit = join(folder, ".git");
  if (!existsSync(dotGit)) return null;
  if (statSync(dotGit).isDirectory()) return folder;
  // A worktree's `.git` is a file naming `<repository>/.git/worktrees/<name>`. A submodule's names no worktree, and is
  // a repository of its own.
  const gitDir = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
  const common = gitDir && /^(.+)[\\/]worktrees[\\/][^\\/]+$/.exec(resolve(folder, gitDir.trim()))?.[1];
  if (!common) return folder;
  return basename(common) === ".git" ? dirname(common) : common;
}

/** The top of the checkout `cwd` is in: its repository's own folder or one of its worktrees; `cwd` itself outside git. */
export function checkoutOf(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) return folder;
    if (dirname(folder) === folder) return cwd;
  }
}

/**
 * The root of the repository `cwd` is in, a git worktree counted as the repository it was made from. A folder that is
 * gone goes by the nearest one above it, so a removed worktree inside its repository still belongs there. Outside any
 * repository it is `cwd` itself.
 */
export function repositoryOf(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const root = rootAt(folder);
    if (root) return root;
    if (dirname(folder) === folder) return cwd;
  }
}

/** A folder's path as git writes it, so one opened through a link is the same repository; as given when it is gone. */
export const onDisk = (path: string): string => (existsSync(path) ? realpathSync(path) : path);

/** `repositoryOf` with links followed, so two folders of one repository always give the same path. */
export const repositoryIn = (folder: string): string => onDisk(repositoryOf(onDisk(folder)));

const ADO_REMOTE_PATTERNS = [
  /dev\.azure\.com\/([^/]+)\/[^/]+\/_git\/([^/\s]+)$/i,
  /([^/@.]+)\.visualstudio\.com\/(?:[^/]+\/)?_git\/([^/\s]+)$/i,
  /ssh\.dev\.azure\.com:v3\/([^/]+)\/[^/]+\/([^/\s]+)$/i,
];

function urlMatchesAdo(raw: string, org: string, repo: string): boolean {
  const clean = raw.trim().replace(/\.git$/i, "");
  for (const pattern of ADO_REMOTE_PATTERNS) {
    const match = pattern.exec(clean);
    if (
      match &&
      decodeURIComponent(match[1] ?? "").toLowerCase() === org &&
      decodeURIComponent(match[2] ?? "").toLowerCase() === repo
    )
      return true;
  }
  return false;
}

function remoteMatchesAdo(repoRoot: string, organization: string, repository: string): boolean {
  const cfg = join(repoRoot, ".git", "config");
  if (!existsSync(cfg)) return false;
  let text: string;
  try {
    text = readFileSync(cfg, "utf8");
  } catch {
    return false;
  }
  const org = organization.toLowerCase();
  const repo = repository.toLowerCase();
  return [...text.matchAll(/^\s*url\s*=\s*(.+)$/gim)].some((m) => urlMatchesAdo(m[1] ?? "", org, repo));
}

/**
 * Finds an open session's repository root that matches `{ organization, repositoryId, repository }` when no Local
 * checkout is configured in Settings.
 */
export function openSessionFolder(
  sessions: readonly {
    cwd: string;
    stopped?: boolean;
    readOnly?: boolean;
    reviewPull?: { organization: string; repositoryId: string };
  }[],
  target: { organization: string; repositoryId: string; repository: string | null },
  isTeammates: (folder: string) => boolean,
): string | null {
  const active = sessions.filter((s) => !s.stopped && !s.readOnly && existsSync(s.cwd) && !isTeammates(s.cwd));
  for (const s of active) {
    if (s.reviewPull?.organization === target.organization && s.reviewPull.repositoryId === target.repositoryId) {
      const root = repositoryOf(s.cwd);
      if (existsSync(root) && !isTeammates(root)) return root;
    }
  }
  if (!target.repository) return null;
  for (const s of active) {
    const root = repositoryOf(s.cwd);
    if (existsSync(root) && !isTeammates(root) && remoteMatchesAdo(root, target.organization, target.repository)) {
      return root;
    }
  }
  return null;
}
