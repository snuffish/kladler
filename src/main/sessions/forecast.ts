// Whether sessions that work in one repository, each in a checkout of its own, would conflict if their folders were
// merged now, with each other or with the branch they land on as last fetched, for their rows (plan AW4). Asked of
// git at each turn's end and once a branch has moved, on the folders as they are, committed or not. No Electron import, so tests run it on real
// repositories.

import { git, landsOn, lastSubject, mergeConflicts, snapshot, withGenerated } from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import { checkoutOf, repositoryOf } from "./repository.js";
import { hasStart } from "./review.js";
import { inGit } from "./session-folder.js";
import type { SessionInfo, WouldConflict } from "./sessions.js";

type ForecastOptions = {
  sessions: () => readonly SessionInfo[];
  note: (id: string, clashes: WouldConflict[] | undefined) => void;
  /** A repository's folders were compared, and `note` heard of each of its sessions. */
  compared: () => void;
  /** A repository's folders couldn't be compared; said once per repository until they can be again. */
  failed: (repository: string, err: unknown) => void;
};

type Folder = { cwd: string; tree: string };

/** The files a checkout would conflict in, without those Review folds away as generated. */
async function clash(a: Folder, b: Folder | { commit: string }): Promise<string[]> {
  const files = (await mergeConflicts(a, b)).map((path) => ({ path }));
  return (await withGenerated(a.cwd, files)).filter((f) => !isGenerated(f)).map((f) => f.path);
}

/** Where every branch of the repository is, yours and as last fetched: a commit, a merge or a fetch changes it. */
const branchesIn = (repository: string) =>
  git(repository, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads", "refs/remotes"]);

/** Every two of `items`, once. */
const pairs = <T>(items: readonly T[]): [T, T][] =>
  items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));

/** The pull request a commit's subject names: in brackets at its end as GitHub writes it, or "Merged PR 214: …" as Azure DevOps does. */
function pullOf(subject: string | null): number | undefined {
  const number = subject
    ?.match(/\(#(\d+)\)$|^Merged PR (\d+):|^Merge pull request #(\d+) /)
    ?.slice(1)
    .find(Boolean);
  return number === undefined ? undefined : Number(number);
}

/** What a checkout would conflict in with the branch its work lands on, when that branch holds what it doesn't. */
async function landing(cwd: string, folder: () => Promise<Folder>): Promise<WouldConflict | null> {
  const target = await landsOn(cwd);
  if (!target) return null;
  const files = await clash(await folder(), target);
  const [first] = files;
  if (first === undefined) return null;
  const pull = pullOf(await lastSubject(cwd, target.commit, first));
  return { branch: target.branch, ...(pull === undefined ? {} : { pull }), files };
}

/**
 * What each session's work would conflict with: the other checkouts' sessions, then the branch it lands on. Sessions
 * that share a checkout share its conflicts.
 */
async function clashesOf(sessions: { id: string; checkout: string }[]): Promise<Map<string, WouldConflict[]>> {
  // A checkout with nothing to merge with has no tree kept: one alone whose branch holds all its target has.
  const trees = new Map<string, Promise<string>>();
  const folder = async (cwd: string): Promise<Folder> => {
    const tree = trees.get(cwd) ?? snapshot(cwd);
    trees.set(cwd, tree);
    return { cwd, tree: await tree };
  };
  const folders = [...new Set(sessions.map((s) => s.checkout))];
  const found = new Map<string, WouldConflict[]>(folders.map((cwd) => [cwd, []]));
  const sessionsIn = (cwd: string) => sessions.filter((s) => s.checkout === cwd).map((s) => s.id);
  if (folders.length > 1) await Promise.all(folders.map(folder));
  for (const [a, b] of pairs(folders)) {
    const files = await clash(await folder(a), await folder(b));
    if (files.length === 0) continue;
    found.get(a)?.push(...sessionsIn(b).map((session) => ({ session, files })));
    found.get(b)?.push(...sessionsIn(a).map((session) => ({ session, files })));
  }
  const targets = await Promise.all(folders.map((cwd) => landing(cwd, () => folder(cwd))));
  for (const [i, cwd] of folders.entries()) {
    const target = targets[i];
    if (target) found.get(cwd)?.push(target);
  }
  return new Map(sessions.map((s) => [s.id, found.get(s.checkout) ?? []]));
}

export class Forecasts {
  /** Each session that is compared, with its repository. */
  private known = new Map<string, string>();
  /** The repository of each folder seen, null outside git: asked of the disk once, since the list changes often. */
  private repositories = new Map<string, string | null>();
  private broken = new Set<string>();
  /** Where each repository's branches were when it was compared last. */
  private branches = new Map<string, string>();
  /** One repository's reads at a time. */
  private last = new Map<string, Promise<void>>();
  /** The repositories with a forecast that hasn't started: it reads the folders as they are then, so one is enough. */
  private waiting = new Set<string>();

  constructor(private opts: ForecastOptions) {}

  /**
   * The sessions changed. A repository that gained or lost a session is compared again, which also covers the first
   * list after a launch; a session that is no longer compared conflicts with none.
   */
  track(sessions: readonly SessionInfo[]): void {
    const here = new Map<string, string>();
    for (const s of sessions) {
      const repository = this.repositoryOf(s);
      if (repository) here.set(s.id, repository);
    }
    const was = this.known;
    this.known = here;
    const changed = new Set<string>();
    for (const [id, repository] of was) {
      if (here.get(id) === repository) continue;
      changed.add(repository);
      this.opts.note(id, undefined);
    }
    for (const [id, repository] of here) if (was.get(id) !== repository) changed.add(repository);
    for (const repository of changed) this.after(repository);
  }

  /** A session ended a turn: every session in its repository is compared again. */
  turnEnded(id: string): void {
    const repository = this.known.get(id);
    if (repository) this.after(repository);
  }

  /** Compares a repository again once a branch in it has moved, as a commit or a merge in a terminal does (SS12). */
  look(): void {
    for (const repository of new Set(this.known.values())) {
      const was = this.branches.get(repository);
      if (was === undefined || this.waiting.has(repository)) continue;
      branchesIn(repository).then(
        (now) => {
          if (now !== was && this.branches.get(repository) === was) this.after(repository);
        },
        // A repository that can't be read is said by the comparison itself.
        () => this.after(repository),
      );
    }
  }

  /** The repository a session's work would merge in; null for one that only reads, or works outside git. */
  private repositoryOf(s: SessionInfo): string | null {
    if (!hasStart(s)) return null;
    const seen = this.repositories.get(s.cwd);
    if (seen !== undefined) return seen;
    const found = inGit(s.cwd) ? repositoryOf(s.cwd) : null;
    this.repositories.set(s.cwd, found);
    return found;
  }

  private async forecast(repository: string): Promise<void> {
    this.branches.delete(repository);
    const branches = await branchesIn(repository);
    const sessions = [...this.known]
      .filter(([, r]) => r === repository)
      .map(([id]) => this.opts.sessions().find((s) => s.id === id))
      .flatMap((s) => (s ? [{ id: s.id, checkout: checkoutOf(s.cwd) }] : []));
    // A session that left while git compared is no longer on the list of this repository.
    for (const [id, found] of await clashesOf(sessions)) {
      if (this.known.get(id) === repository) this.opts.note(id, found.length === 0 ? undefined : found);
    }
    this.branches.set(repository, branches);
    this.opts.compared();
  }

  private after(repository: string): void {
    if (this.waiting.has(repository)) return;
    this.waiting.add(repository);
    // After the one before it, however that ended.
    const run = () => {
      this.waiting.delete(repository);
      return this.forecast(repository);
    };
    const next = (this.last.get(repository) ?? Promise.resolve()).then(run, run).then(
      () => void this.broken.delete(repository),
      (err: unknown) => {
        if (!this.broken.has(repository)) this.opts.failed(repository, err);
        this.broken.add(repository);
        // A line from an earlier forecast may no longer hold, and nothing on the row would say so.
        for (const [id, r] of this.known) if (r === repository) this.opts.note(id, undefined);
      },
    );
    this.last.set(repository, next);
  }
}
