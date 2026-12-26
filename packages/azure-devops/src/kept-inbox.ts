// The last good list of pull requests, kept in pull-list.json in the profile so the inbox has something to show at
// launch before the first sync answers (decision 0060). It holds titles, names and descriptions from Azure DevOps, so only
// the user may read it and a sign-out removes it. No Electron import, so tests use real files.

import { rename, rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { GroupedPull } from "./inbox.js";
import type { SyncFailure } from "./protocol.js";

/** A sync's list, before each pull request gets its first read's state. */
export type KeptList = { at: string; pulls: GroupedPull[]; failures: SyncFailure[] };

type Check = (v: unknown) => boolean;
const text: Check = (v) => typeof v === "string";
const number: Check = (v) => typeof v === "number";
const flag: Check = (v) => typeof v === "boolean";
const orNull =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const orNone =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const orError =
  (check: Check): Check =>
  (v) =>
    (isObject(v) && text(v.error)) || check(v);
const listOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);
const having =
  (fields: Record<string, Check>): Check =>
  (v) =>
    isObject(v) && Object.entries(fields).every(([name, check]) => check(v[name]));

const failure = having({ organization: text, error: text, partial: flag });

/** Every field the window reads: a new one needs a check here, which is what tells a file from an older MoonVane. */
const PULL: Record<keyof GroupedPull, Check> = {
  organization: text,
  project: text,
  projectId: text,
  repository: text,
  repositoryId: text,
  id: number,
  title: text,
  author: having({ id: text, name: text }),
  created: text,
  draft: flag,
  source: text,
  target: text,
  head: orNull(text),
  conflicts: orNull(flag),
  reviewers: listOf(having({ id: text, name: text, vote: number, required: flag })),
  checks: orError(
    having({
      build: text,
      policies: having({ passed: number, required: number }),
      list: listOf(having({ id: text, name: text, about: text, state: text, blocking: flag })),
    }),
  ),
  stats: orError(having({ files: number, added: number, removed: number })),
  comments: orError(
    having({ open: number, yours: having({ answered: number, all: number, unanswered: orNone(text) }) }),
  ),
  tags: listOf(text),
  about: orError(
    having({
      description: text,
      workItems: listOf(
        having({
          id: number,
          title: orNull(text),
          type: orNone(text),
          openTasks: orNone(listOf(having({ id: number, title: orNull(text) }))),
        }),
      ),
      titlesError: orNull(text),
    }),
  ),
  url: text,
  me: text,
  askedAs: orNull(text),
  group: text,
};
const isKept = having({ at: text, pulls: listOf(having(PULL)), failures: listOf(failure) });

export class KeptInbox {
  readonly #file: string;
  readonly #aside: string;
  #last: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
    this.#aside = `${file}.corrupt`;
  }

  /** The list kept, or null when there is none. A broken or older file is set aside: rejects with where it went. */
  async read(): Promise<KeptList | null> {
    let why = "it isn't a list this version of MoonVane can read";
    try {
      const data = await readJsonFile(this.#file);
      if (data === undefined) return null;
      if (isKept(data)) return data as KeptList;
    } catch (err) {
      // The disk's own error: the file itself may be fine.
      if (err instanceof Error && "code" in err) throw err;
      why = err instanceof Error ? err.message : String(err);
    }
    await rename(this.#file, this.#aside);
    throw new Error(`${this.#file}: ${why}. It is set aside as ${this.#aside}`);
  }

  write(list: KeptList): Promise<void> {
    return this.#next(() => writeJsonAtomic(this.#file, list, 0o600));
  }

  /** Removes the list, one set aside and one half written; a write on its way ends first. */
  remove(): Promise<void> {
    return this.#next(async () => {
      for (const file of [this.#file, this.#aside, `${this.#file}.moonvane.tmp`]) await rm(file, { force: true });
    });
  }

  #next(run: () => Promise<void>): Promise<void> {
    const done = this.#last.then(run);
    this.#last = done.catch(() => undefined);
    return done;
  }
}
