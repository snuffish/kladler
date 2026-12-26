// The changes to work items you approved while offline (plan DO14), kept in devops-outbox.json in the profile until they
// go out. No Electron import, so tests use real files.

import { rename, rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { DevOpsRefused, isMissingItem } from "./get.js";
import { type WorkItemDetails, type WorkItemKey, workItemKeyOf } from "./item.js";
import { type Edit, editOf, type Move, type Moved, moveOf, type ReplyTo, replyToOf, type Sent } from "./write.js";

/** What you approved, as its sheet showed it. */
export type Approved = { comment: ReplyTo } | { change: Move | Edit };

/** There was no network, so it wasn't sent, and goes out once there is. */
export type Waits = { state: "waits" };

/** What the item looked like when you approved a change, so a later edit can say what changed. */
export type SeenItem = {
  title: string;
  state: string;
  sprint: string;
  assigned: string | null;
  description: string;
  criteria: string;
  comments: number;
};

/** Captures the fields of an item needed to explain what changed if someone edits it while your change waits. */
export function seenOf(item: WorkItemDetails): SeenItem {
  return {
    title: item.title,
    state: item.state,
    sprint: item.sprint,
    assigned: item.assigned?.name ?? null,
    description: item.description?.text ?? "",
    criteria: item.criteria?.text ?? "",
    comments: "error" in item.comments ? 0 : item.comments.length,
  };
}

/** Why one that waited didn't go out, so that you are asked. */
export type Held =
  /** Someone changed the item, which is at `rev`. `now`: what the change sets, when that is what they changed. */
  | {
      why: "changed";
      rev: number;
      now: string | null;
      /** Specific changes since you approved this, when known. */
      what?: string[];
      /** Who made the last change on the item, when Azure DevOps gave it. */
      who?: string;
      /** Field names that changed, used to tell whether later waiting changes on the same item are safe to release together. */
      fields?: string[];
    }
  | { why: "refused"; error: string }
  /** An earlier try that was not the same did arrive after all, so this one wasn't sent. */
  | { why: "arrived" }
  /** It is on its way now. */
  | { why: "going" }
  /** No answer came, or MoonVane quit before one did, so it may have arrived. */
  | { why: "unsure" };

export type Unsent = WorkItemKey & {
  /** Names it among those that wait. */
  key: string;
  title: string;
  /** The item's revision as you saw it; that of your own change before it, once that is out. */
  rev: number;
  approved: Approved;
  held: Held | null;
  /** Snapshot of the item when approved, to describe what a teammate changed. */
  seen?: SeenItem;
};

type Kept = { account: string; waiting: Unsent[] };

const stringListOf = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((s): s is string => typeof s === "string") && value.length > 0
    ? value
    : undefined;

function seenFrom(value: unknown): SeenItem | undefined {
  if (!isObject(value)) return undefined;
  const { title, state, sprint, assigned, description, criteria, comments } = value;
  if (
    typeof title !== "string" ||
    typeof state !== "string" ||
    typeof sprint !== "string" ||
    (assigned !== null && typeof assigned !== "string") ||
    typeof description !== "string" ||
    typeof criteria !== "string" ||
    typeof comments !== "number"
  )
    return undefined;
  return { title, state, sprint, assigned, description, criteria, comments };
}

function heldOf(value: unknown): Held | null {
  if (value === null) return null;
  const { why, rev, now, error, what, who, fields } = isObject(value) ? value : {};
  if (why === "changed" && typeof rev === "number" && (now === null || typeof now === "string")) {
    const whatList = stringListOf(what);
    const fieldList = stringListOf(fields);
    return {
      why,
      rev,
      now,
      ...(whatList && { what: whatList }),
      ...(typeof who === "string" && who && { who }),
      ...(fieldList && { fields: fieldList }),
    };
  }
  if (why === "refused" && typeof error === "string") return { why, error };
  if (why === "arrived") return { why };
  // One that was on its way when MoonVane quit got no answer.
  if (why === "unsure" || why === "going") return { why: "unsure" };
  throw new Error("one of its changes is held for no reason it knows");
}

function approvedOf(value: unknown): Approved {
  if (isObject(value) && isObject(value.comment)) return { comment: replyToOf(value.comment) };
  const change = isObject(value) ? value.change : null;
  const moves = isObject(change) && (change.what === "state" || change.what === "sprint");
  return { change: moves ? moveOf(change) : editOf(change) };
}

function waitingOf(value: unknown): Unsent {
  const { key, title, rev, approved, held, seen } = isObject(value) ? value : {};
  if (typeof key !== "string" || typeof title !== "string" || typeof rev !== "number")
    throw new Error("one of its changes has no key, title or revision");
  const snapshot = seenFrom(seen);
  return {
    ...workItemKeyOf(value),
    key,
    title,
    rev,
    approved: approvedOf(approved),
    held: heldOf(held),
    ...(snapshot && { seen: snapshot }),
  };
}

function keptOf(data: unknown): Kept {
  if (!isObject(data) || typeof data.account !== "string" || !Array.isArray(data.waiting))
    throw new Error("it isn't a list of changes that wait");
  return { account: data.account, waiting: data.waiting.map(waitingOf) };
}

const isSameItem = (a: WorkItemKey, b: WorkItemKey) => a.organization === b.organization && a.id === b.id;

/** What an item has where the change sets it. */
function hasNow(item: WorkItemDetails, { what }: Move | Edit): string {
  if (what === "description" || what === "criteria") return item[what]?.text ?? "";
  return item[what];
}

function diffSeen(item: WorkItemDetails, seen: SeenItem): { what: string[]; fields: string[] } {
  const sprint = typeof item.sprint === "string" ? item.sprint.split("\\").at(-1) || item.sprint : "";
  const assigned = item.assigned?.name ?? null;
  const newComments =
    item.comments && !("error" in item.comments) ? Math.max(0, item.comments.length - seen.comments) : 0;
  const checks: [boolean, string, string][] = [
    [typeof item.title === "string" && item.title !== seen.title, `the title to "${item.title}"`, "title"],
    [
      typeof item.state === "string" && item.state !== seen.state,
      `the state from ${seen.state} to ${item.state}`,
      "state",
    ],
    [typeof item.sprint === "string" && item.sprint !== seen.sprint, `the sprint to ${sprint}`, "sprint"],
    [assigned !== seen.assigned, `assignee to ${assigned ?? "nobody"}`, "assigned"],
    [(item.description?.text ?? "") !== seen.description, "the description", "description"],
    [(item.criteria?.text ?? "") !== seen.criteria, "the acceptance criteria", "criteria"],
    [newComments > 0, `${newComments} new ${newComments === 1 ? "comment" : "comments"}`, "comments"],
  ];
  const hit = checks.filter(([changed]) => changed);
  return { what: hit.map(([, label]) => label), fields: hit.map(([, , field]) => field) };
}

function changedTo(item: WorkItemDetails, one: Unsent): Held {
  const { approved } = one;
  const now = "change" in approved ? hasNow(item, approved.change) : null;
  const same = "change" in approved && now === approved.change.from;
  const { what, fields } = one.seen
    ? diffSeen(item, one.seen)
    : typeof item.title === "string" && item.title !== one.title
      ? { what: [`the title to "${item.title}"`], fields: ["title"] }
      : { what: [], fields: [] };
  const who = item.changedBy;
  return {
    why: "changed",
    rev: item.rev,
    now: same ? null : now,
    ...(what.length > 0 && { what }),
    ...(who && { who }),
    ...(fields.length > 0 && { fields }),
  };
}

/** Whether a waiting change behind a held one on the same item is safe to release with it at the new revision. */
export function followsHeld(one: Unsent, held: Extract<Held, { why: "changed" }>, baseRev: number): boolean {
  if (one.held !== null || one.rev !== baseRev) return false;
  if ("comment" in one.approved) return true;
  const { change } = one.approved;
  if ("unassign" in change && change.unassign === true) return false;
  return !(held.fields ?? []).includes(change.what);
}

/** One after your own change to the same item, which is at `rev` with it. */
function after(one: Unsent, before: Approved, rev: number): Unsent {
  const { approved } = one;
  if ("comment" in approved) return { ...one, rev };
  const { change } = approved;
  const from = "change" in before && before.change.what === change.what ? before.change.to : change.from;
  return { ...one, rev, approved: { change: { ...change, rev, from: from === change.to ? change.from : from } } };
}

type Read = (key: WorkItemKey) => Promise<WorkItemDetails>;
type Send = (one: Unsent) => Promise<Sent | Moved>;

/** The first that nothing before it to the same item holds, of an item that isn't among `failed`. */
const nextOf = (waiting: readonly Unsent[], failed: readonly Unsent[]) =>
  waiting.find((w, i) => ![...failed, ...waiting.slice(0, i + 1).filter((e) => e.held)].some((e) => isSameItem(e, w)));

export class Outbox {
  readonly #file: string;
  readonly #changed: () => void;
  #kept: Kept | null = null;
  #online = new Map<string, WorkItemKey>();
  #last: Promise<void> = Promise.resolve();
  #going = false;
  #lost: Error | null = null;

  /** `changed` is called each time what waits has. */
  constructor(file: string, changed: () => void) {
    this.#file = file;
    this.#changed = changed;
  }

  /** Reads what waits. A broken file is set aside: rejects with why and where it went. */
  async load(): Promise<void> {
    try {
      const data = await readJsonFile(this.#file);
      this.#kept = data === undefined ? null : keptOf(data);
    } catch (err) {
      const aside = `${this.#file}.corrupt`;
      await rename(this.#file, aside);
      this.#lost = new Error(`${err instanceof Error ? err.message : String(err)}. It is set aside as ${aside}`);
      throw this.#lost;
    }
    this.#changed();
  }

  /** Why what waited at the launch couldn't be read, which nothing sends any more. */
  get lost(): Error | null {
    return this.#lost;
  }

  /** What waits, in the order it goes out. */
  waiting(): readonly Unsent[] {
    return this.#kept?.waiting.filter((w) => !this.#online.has(w.key)) ?? [];
  }

  /** Whether an online change (or one to `item`) is currently recorded on disk as on its way. */
  isSending(item?: WorkItemKey): boolean {
    if (!item) return this.#online.size > 0;
    for (const one of this.#online.values()) if (isSameItem(one, item)) return true;
    return false;
  }

  /** Adds what `account` approved, once it is on disk. */
  async add(account: string, one: Omit<Unsent, "held">): Promise<void> {
    await this.#change((kept) => ({
      account,
      waiting: [...(kept?.account === account ? kept.waiting : []), { ...one, held: null }],
    }));
  }

  /** Records an online change on disk before sending, so a quit before the answer keeps it as unsure. */
  async addGoing(account: string, one: Omit<Unsent, "held">): Promise<void> {
    this.#online.set(one.key, one);
    try {
      await this.#change(
        (kept) => ({
          account,
          waiting: [...(kept?.account === account ? kept.waiting : []), { ...one, held: { why: "going" } }],
        }),
        false,
      );
    } catch (err) {
      this.#online.delete(one.key);
      throw err;
    }
  }

  /** Removes a finished online send from disk without disturbing what waits. */
  async finishGoing(key: string): Promise<void> {
    this.#online.delete(key);
    await this.#each((w) => (w.key === key ? [] : [w]), false);
  }

  /** Turns an online send that couldn't reach Azure DevOps into one that waits to go out. */
  async keepWaiting(key: string): Promise<void> {
    this.#online.delete(key);
    await this.#each((w) => [w.key === key ? { ...w, held: null } : w]);
  }

  /** Whether nothing waits that someone else than `account` approved. */
  isFor(account: string): boolean {
    return this.#kept === null || this.#kept.account === account;
  }

  /** Whether one for the item is to go out, which the next one comes after. */
  isNext(item: WorkItemKey): boolean {
    const [first] = this.waiting().filter((w) => isSameItem(w, item));
    return first !== undefined && (first.held === null || first.held.why === "going");
  }

  /** The state the item has once all that waits for it is out; null when none of it moves the item, or it is held. */
  stateAfter(item: WorkItemKey): string | null {
    if (!this.isNext(item)) return null;
    const moves = this.waiting().flatMap((w) =>
      isSameItem(w, item) && "change" in w.approved && w.approved.change.what === "state" ? [w.approved.change.to] : [],
    );
    return moves.at(-1) ?? null;
  }

  /** Rejects when it is too late. */
  remove(key: string): Promise<void> {
    return this.#change((kept) => {
      const one = kept?.waiting.find((w) => w.key === key);
      if (!kept || !one) throw new Error("It doesn't wait any more. Look at the item to see whether it arrived");
      if (one.held?.why === "going") throw new Error("It is on its way already");
      return { ...kept, waiting: kept.waiting.filter((w) => w !== one) };
    });
  }

  /** Lets one that is held go out, advancing safe waiting changes behind it on the same item to the same revision. */
  async release(key: string): Promise<void> {
    const one = this.waiting().find((w) => w.key === key);
    if (one?.held?.why === "refused") return this.#update({ ...one, held: null });
    if (one?.held?.why !== "changed")
      throw new Error("This can't be sent as it is. Look at the item, and send it anew");
    const held = one.held;
    const { rev, now } = held;
    const { approved } = one;
    let nextOne: Unsent;
    if ("comment" in approved) {
      nextOne = { ...one, rev, held: null };
    } else {
      const change = { ...approved.change, rev, from: now ?? approved.change.from };
      if (change.from === change.to && !("unassign" in change && change.unassign))
        throw new Error("The item already has this change");
      nextOne = { ...one, rev, approved: { change }, held: null };
    }
    const baseRev = one.rev;
    await this.#each((w) => {
      if (w.key === one.key) return [nextOne];
      if (!isSameItem(w, one) || !followsHeld(w, held, baseRev)) return [w];
      if ("comment" in w.approved) return [{ ...w, rev }];
      return [{ ...w, rev, approved: { change: { ...w.approved.change, rev } } }];
    });
  }

  /** Drops what anyone else than `account` approved; all of it for null. */
  async only(account: string | null): Promise<void> {
    await this.#change((kept) => (kept?.account === account ? kept : null));
    if (this.#kept === null) this.#online.clear();
    // Also what writeJsonAtomic leaves when MoonVane is killed in the middle of a write.
    if (account !== null) return;
    this.#lost = null;
    for (const left of [".corrupt", ".moonvane.tmp"]) await rm(`${this.#file}${left}`, { force: true });
  }

  /**
   * Sends what `account` has waiting, in order, each only when its item is as you saw it. One that is held holds those
   * after it to the same item, and so does one that Azure DevOps failed on, until the next time. Stops, and keeps the
   * rest, when there is no answer or no sign-in.
   */
  async goOut(account: string, read: Read, send: Send): Promise<void> {
    if (this.#going) return;
    this.#going = true;
    try {
      const failed: Unsent[] = [];
      let first: unknown = null;
      for (;;) {
        const next = nextOf(this.#kept?.account === account ? this.#kept.waiting : [], failed);
        if (!next) break;
        const err = await this.#goes(next, read, send).then(
          () => null,
          (err: unknown) => this.#stoppedBy(next, err),
        );
        if (err) failed.push(next);
        first ??= err;
      }
      if (first) throw first;
    } finally {
      this.#going = false;
    }
  }

  /** Holds one that Azure DevOps refused; gives the error when it may take it later, and throws one that stops them all. */
  async #stoppedBy(one: Unsent, err: unknown): Promise<DevOpsRefused | null> {
    if (!(err instanceof DevOpsRefused) || err.status === 401) throw err;
    if ((err.status >= 500 && !isMissingItem(err)) || err.status === 429) return err;
    await this.#update({ ...one, held: { why: "refused", error: err.message } });
    return null;
  }

  async #goes(one: Unsent, read: Read, send: Send): Promise<void> {
    const item = await read(one);
    if (item.rev !== one.rev) return this.#update({ ...one, held: changedTo(item, one) });
    // On disk first, so a quit before the answer doesn't send it twice.
    await this.#update({ ...one, held: { why: "going" } });
    // Dropped while its item was read.
    if (!this.waiting().some((w) => w.key === one.key)) return;
    const sent = await send(one).catch(async (err: unknown) => {
      // Nothing was sent.
      await this.#update(one);
      throw err;
    });
    if (sent.state === "refused") return this.#update({ ...one, held: { why: "refused", error: sent.error } });
    if (sent.state === "unsure") return this.#update({ ...one, held: { why: "unsure" } });
    if (sent.state === "arrived") return this.#update({ ...one, held: { why: "arrived" } });
    // Changed since it was read here, so it is read again.
    if (sent.state === "changed") return this.#update(one);
    // Your own change is one revision. When there are more, someone else's are among them, and the next one asks.
    const mine = one.rev + 1;
    const now = await read(one).then(
      (item) => item.rev,
      () => mine,
    );
    const rev = Math.min(now, mine);
    await this.#each((w) => {
      if (w.key === one.key) return [];
      return [isSameItem(w, one) && w.rev === one.rev ? after(w, one.approved, rev) : w];
    });
  }

  /** Changes one that still waits. */
  #update(one: Unsent): Promise<void> {
    return this.#each((w) => [w.key === one.key ? one : w]);
  }

  #each(to: (one: Unsent) => Unsent[], notify = true): Promise<void> {
    return this.#change((kept) => kept && { ...kept, waiting: kept.waiting.flatMap(to) }, notify);
  }

  /** One change at a time. What waits counts only once it is on disk; what is dropped goes at once. */
  #change(to: (kept: Kept | null) => Kept | null, notify = true): Promise<void> {
    const done = this.#last.then(async () => {
      const next = to(this.#kept);
      if (next === this.#kept) return;
      this.#lost = null;
      if (next && next.waiting.length > 0) {
        // Readable by this user only, as the copy of your work is (decision 0059).
        await writeJsonAtomic(this.#file, next, 0o600);
        this.#kept = next;
      } else {
        this.#kept = null;
        await rm(this.#file, { force: true });
      }
      if (notify) this.#changed();
    });
    this.#last = done.catch(() => undefined);
    return done;
  }
}
