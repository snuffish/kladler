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

/** Why one that waited didn't go out, so that you are asked. */
export type Held =
  /** Someone changed the item, which is at `rev`. `now`: what the change sets, when that is what they changed. */
  | { why: "changed"; rev: number; now: string | null }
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
};

type Kept = { account: string; waiting: Unsent[] };

function heldOf(value: unknown): Held | null {
  if (value === null) return null;
  const { why, rev, now, error } = isObject(value) ? value : {};
  if (why === "changed" && typeof rev === "number" && (now === null || typeof now === "string"))
    return { why, rev, now };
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
  const { key, title, rev, approved, held } = isObject(value) ? value : {};
  if (typeof key !== "string" || typeof title !== "string" || typeof rev !== "number")
    throw new Error("one of its changes has no key, title or revision");
  return { ...workItemKeyOf(value), key, title, rev, approved: approvedOf(approved), held: heldOf(held) };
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

function changedTo(item: WorkItemDetails, approved: Approved): Held {
  const now = "change" in approved ? hasNow(item, approved.change) : null;
  const same = "change" in approved && now === approved.change.from;
  return { why: "changed", rev: item.rev, now: same ? null : now };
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

  /** Lets one that is held go out: to the item as you were told it is now, or once more when it was refused. */
  async release(key: string): Promise<void> {
    const one = this.waiting().find((w) => w.key === key);
    if (one?.held?.why === "refused") return this.#update({ ...one, held: null });
    if (one?.held?.why !== "changed")
      throw new Error("This can't be sent as it is. Look at the item, and send it anew");
    const { rev, now } = one.held;
    const { approved } = one;
    if ("comment" in approved) return this.#update({ ...one, rev, held: null });
    const change = { ...approved.change, rev, from: now ?? approved.change.from };
    if (change.from === change.to && !("unassign" in change && change.unassign))
      throw new Error("The item already has this change");
    await this.#update({ ...one, rev, approved: { change }, held: null });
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
    if (item.rev !== one.rev) return this.#update({ ...one, held: changedTo(item, one.approved) });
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
