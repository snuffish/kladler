// What to do to a work item once the pull request of the session it started opens or is merged (plan DO16): offered in
// that session until you send it or say Not now, which is kept in pull-follows.json. Nothing here sends.

import { readFile } from "node:fs/promises";
import { pullKeyOf, workItemKeyOf } from "@moonvane/azure-devops";
import type { Follow, Inbox, InboxPull, PullEnd, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { findTranscript } from "@moonvane/core/cwd";
import { git } from "@moonvane/core/diff";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { azureRepoOf, originOf, pullsFrom } from "../plans/phase-checks.js";
import { namesBranch, type SessionInfo } from "../sessions/sessions.js";

/** An offer for `item`, the sessions that show it, and when MoonVane first had it. */
export type ItemFollow = { item: WorkItemKey; sessions: string[]; at: number; follow: Follow };

type PullKey = ReturnType<typeof pullKeyOf>;

/** Which offer you are done with. */
export type FollowAnswer = { item: WorkItemKey; pull: PullKey; when: Follow["when"] };

/** What the window sends of an answer, checked where it enters main. */
export function followAnswerOf(value: unknown): FollowAnswer {
  if (!isObject(value) || (value.when !== "opened" && value.when !== "merged"))
    throw new Error("An answer to an offer needs whether its pull request opened or was merged");
  return { item: workItemKeyOf(value.item), pull: pullKeyOf(value.pull), when: value.when };
}

/** A pull request opened from a session of `item`, and which of its two offers you have answered. */
type Kept = { item: WorkItemKey; pull: Follow["pull"]; opened: boolean; merged: boolean };

const keyOf = ({ organization, id }: WorkItemKey): WorkItemKey => ({ organization, id });
const pullKey = ({ organization, projectId, repositoryId, id, url }: Follow["pull"]): Follow["pull"] => ({
  ...{ organization, projectId, repositoryId, id, url },
});
const isItem = (v: unknown): v is WorkItemKey =>
  isObject(v) && typeof v.organization === "string" && Number.isSafeInteger(v.id);
const isPull = (v: unknown): v is Follow["pull"] =>
  isObject(v) &&
  isItem(v) &&
  ["projectId", "repositoryId", "url"].every((part) => typeof (v as Record<string, unknown>)[part] === "string");
const isKept = (v: unknown): v is Kept =>
  isObject(v) && isItem(v.item) && isPull(v.pull) && typeof v.opened === "boolean" && typeof v.merged === "boolean";

const sameItem = (a: WorkItemKey, b: WorkItemKey) => a.organization === b.organization && a.id === b.id;
const samePull = (a: PullKey, b: PullKey) => sameItem(a, b) && a.repositoryId === b.repositoryId;

/** The last branch Claude Code recorded in a session's transcript; null when absent or detached. */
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
export async function sessionBranch(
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

/** Your open pull requests from any local branch of `cwd`, or one a session there remembers; none without a repo. */
async function pullsOf(
  cwd: string,
  yours: readonly InboxPull[],
  remembered: readonly string[],
): Promise<{ branch: string; pull: InboxPull }[]> {
  const repo = azureRepoOf(await originOf(cwd));
  if (!repo) return [];
  const [current, refs] = await Promise.all([
    git(cwd, ["branch", "--show-current"]).catch(() => ""),
    git(cwd, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]).catch(() => ""),
  ]);
  const branches = new Set([current.trim(), ...refs.split("\n").map((b) => b.trim()), ...remembered].filter(Boolean));
  return [...branches].flatMap((branch) => pullsFrom(repo, branch, yours).map((pull) => ({ branch, pull })));
}

/**
 * The items whose work `branch` in a folder may be. A session whose own branch matches takes it even without the
 * item's number in the name; otherwise, with more than one session at work in the folder, the branch has to name the
 * item. One that Claude said is finished was at work until then, so it may have opened a pull request made before that.
 */
function itemsOn(
  branch: string,
  here: readonly SessionInfo[],
  pull: InboxPull,
  known: ReadonlyMap<string, string>,
): WorkItemKey[] {
  const going = here.filter((s) => !s.done || (s.doneByClaude ?? 0) >= Date.parse(pull.created));
  const at = going.length > 0 ? going : here;
  const owned = at.flatMap((s) => (s.item && known.get(s.id) === branch ? [s.item] : []));
  if (owned.length > 0) return owned;
  const numbers: string[] = branch.match(/\d+/g) ?? [];
  const named = at.flatMap(({ item }) => (item && numbers.includes(String(item.id)) ? [item] : []));
  const [first] = at;
  if (named.length > 0) return named;
  const one = first?.item && at.every(({ item }) => item && first.item && sameItem(item, first.item));
  return one && first.item ? [first.item] : [];
}

export class Follows {
  private kept: Kept[] = [];
  private readonly offers = new Map<Kept, { at: number; follow: Follow }>();
  private looking: Promise<void>;
  private writing: Promise<void> = Promise.resolve();
  /** The sync that was looked at last: the inbox also changes between them. */
  private syncedAt: string | null = null;

  constructor(
    private readonly deps: {
      file: string;
      /** Null until they are there. */
      sessions: () => readonly SessionInfo[] | null;
      /** The branch a session worked on, when known; defaults to `session.branch?.name`. */
      branchOf?: (session: SessionInfo) => Promise<string | null>;
      /** Whether Settings has MoonVane ask. */
      asks: () => boolean;
      /** What to send; `link`: you weren't asked to link it yet. */
      follow: (
        item: WorkItemKey,
        ask: { pull: Follow["pull"]; when: Follow["when"]; link: boolean },
      ) => Promise<Follow | null>;
      /** How a pull request that left the inbox ended. */
      endOf: (pull: Follow["pull"]) => Promise<PullEnd | "unsure" | null>;
      onChange: (offers: ItemFollow[]) => void;
      log: { warn: (what: string) => void; error: (what: string, err: unknown) => void };
    },
  ) {
    this.looking = this.read();
  }

  private async read(): Promise<void> {
    try {
      const data = await readJsonFile(this.deps.file);
      if (data !== undefined && !(Array.isArray(data) && data.every(isKept)))
        throw new Error("it is not a list of them");
      this.kept = data ?? [];
    } catch (err) {
      this.deps.log.error("reading pull-follows.json", err);
    }
  }

  /** What is offered now. */
  current(): ItemFollow[] {
    if (!this.deps.asks()) return [];
    const sessions = this.deps.sessions() ?? [];
    return [...this.offers].map(([{ item }, offer]) => ({
      ...{ item, ...offer },
      sessions: sessions.filter((s) => s.item && sameItem(s.item, item)).map((s) => s.id),
    }));
  }

  /** Looks for what to offer, one look at a time and once for each sync, or `again`. */
  look(inbox: Inbox, again = false): Promise<void> {
    this.looking = this.looking.then(() =>
      this.lookNow(inbox, again).catch((err: unknown) =>
        this.deps.log.error("looking for pull requests to follow", err),
      ),
    );
    return this.looking;
  }

  /** You sent it, or said Not now. */
  async answer({ item, pull, when }: FollowAnswer): Promise<void> {
    const at = this.kept.find((k) => sameItem(k.item, item) && samePull(k.pull, pull));
    if (!at) return;
    at[when] = true;
    if (this.offers.get(at)?.follow.when === when) this.offers.delete(at);
    this.deps.onChange(this.current());
    await this.write();
  }

  /** One at a time. What can't be kept is only offered again after the next launch. */
  private write(): Promise<void> {
    this.writing = this.writing.then(() =>
      writeJsonAtomic(this.deps.file, this.kept).catch((err: unknown) =>
        this.deps.log.error("writing pull-follows.json", err),
      ),
    );
    return this.writing;
  }

  private async lookNow(inbox: Inbox, again: boolean): Promise<void> {
    const sessions = this.deps.sessions();
    if (inbox.state === "synced") {
      if (inbox.kept || !sessions || (inbox.at === this.syncedAt && !again)) return;
      this.syncedAt = inbox.at;
      if (this.deps.asks()) await this.lookFor(sessions, inbox.pulls);
    } else {
      // Signed out or in anew: what was offered was read as someone else.
      this.offers.clear();
      this.syncedAt = null;
    }
    this.deps.onChange(this.current());
  }

  private async lookFor(sessions: readonly SessionInfo[], pulls: readonly InboxPull[]): Promise<void> {
    const yours = pulls.filter((p) => p.group === "yours");
    if (await this.found(sessions, yours)) await this.write();
    // Nobody sees the offer of an item without a session.
    const shown = this.kept.filter((k) => sessions.some((s) => s.item && sameItem(s.item, k.item)));
    for (const at of shown) await this.offer(at, yours);
  }

  /** Adds the pull requests that sessions have opened; says whether there were any. */
  private async found(sessions: readonly SessionInfo[], yours: readonly InboxPull[]): Promise<boolean> {
    const before = this.kept.length;
    const branchOf = this.deps.branchOf ?? (async (s: SessionInfo) => s.branch?.name ?? null);
    for (const cwd of new Set(sessions.flatMap((s) => (s.item ? [s.cwd] : [])))) {
      const here = sessions.filter((s) => s.cwd === cwd);
      const known = new Map<string, string>();
      for (const s of here) {
        const branch = await branchOf(s).catch(() => null);
        if (branch) known.set(s.id, branch);
      }
      const pulls = await pullsOf(cwd, yours, [...known.values()]);
      for (const { branch, pull } of pulls) for (const item of itemsOn(branch, here, pull, known)) this.add(item, pull);
    }
    return this.kept.length > before;
  }

  private add(item: WorkItemKey, pull: InboxPull): void {
    if (pull.organization !== item.organization) return;
    if (this.kept.some((k) => sameItem(k.item, item) && samePull(k.pull, pull))) return;
    this.kept.push({ item: keyOf(item), pull: pullKey(pull), opened: false, merged: false });
  }

  /** Works out the offer of one pull request, unless you have answered it. One that waits is read again. */
  private async offer(at: Kept, yours: readonly InboxPull[]): Promise<void> {
    const open = yours.find((p) => samePull(p, at.pull));
    // Nobody is asked to review a draft yet.
    if (open?.draft) return;
    const end = open ? null : await this.deps.endOf(at.pull);
    if (end === "abandoned" || (end === "completed" && at.merged)) {
      this.kept = this.kept.filter((k) => k !== at);
      this.offers.delete(at);
      return this.write();
    }
    const when = end === "completed" ? "merged" : end === null ? "opened" : null;
    if (!when || at[when]) return;
    try {
      const follow = await this.deps.follow(at.item, { pull: at.pull, when, link: !at.opened });
      // You may have answered it meanwhile.
      if (at[when]) return;
      const before = this.offers.get(at);
      if (follow)
        return void this.offers.set(at, { at: before?.follow.when === when ? before.at : Date.now(), follow });
      this.offers.delete(at);
      at[when] = true;
      await this.write();
    } catch (err) {
      // The next sync tries again.
      this.deps.log.warn(`couldn't read what to do for pull request ${at.pull.id}: ${String(err)}`);
    }
  }
}
