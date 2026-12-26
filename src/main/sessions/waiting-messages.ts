// What you wrote to a session that it hasn't been sent: the messages that wait for Claude's turn to end, which only the
// window has. Kept on disk, so a quit or a crash can't lose them, by the session's link. No Electron import.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { UnsentMessage } from "../../shared/ipc.js";

const isUnsent = (v: unknown): v is UnsentMessage =>
  isObject(v) &&
  typeof v.text === "string" &&
  Array.isArray(v.images) &&
  v.images.every((i) => isObject(i) && typeof i.mimeType === "string" && typeof i.data === "string");

/** What the window sent as a session's unsent messages, checked; throws when it is anything else. */
export function unsentOf(v: unknown): UnsentMessage[] {
  if (!Array.isArray(v) || !v.every(isUnsent)) throw new Error("Not a list of messages");
  return v;
}

export class WaitingMessages {
  private kept = new Map<string, UnsentMessage[]>();
  // One write at a time: an older one that ended last would bring back a message that was sent.
  private writes: Promise<unknown> = Promise.resolve();
  private frozen = false;

  constructor(
    private file: string,
    private onError: (err: unknown) => void,
  ) {}

  /** Reads what waited when MoonVane last ran; throws naming the file when it holds anything else. */
  async load(): Promise<void> {
    const data = await readJsonFile(this.file);
    if (data === undefined) return;
    if (!isObject(data) || !Object.values(data).every((v) => Array.isArray(v) && v.every(isUnsent)))
      throw new Error(`${this.file} is not a list of messages`);
    this.kept = new Map(Object.entries(data as Record<string, UnsentMessage[]>));
  }

  /** What session `link` hasn't been sent, oldest first. */
  of(link: string): UnsentMessage[] {
    return this.kept.get(link) ?? [];
  }

  /** Session `link` now has only `messages` unsent. What is kept for sessions other than `all`, the listed ones, goes. */
  keep(link: string, messages: UnsentMessage[], all: ReadonlySet<string>): void {
    if (this.frozen) return;
    for (const id of this.kept.keys()) if (!all.has(id)) this.kept.delete(id);
    if (messages.length > 0) this.kept.set(link, messages);
    else this.kept.delete(link);
    const data = Object.fromEntries(this.kept);
    this.writes = this.writes.then(() => writeJsonAtomic(this.file, data, 0o600)).catch(this.onError);
  }

  /** Quitting ends each turn, and the window then sends what waited for that to a session that is about to stop. */
  freezeForQuit(): void {
    this.frozen = true;
  }

  /** Resolves once every write so far has settled. */
  flushed(): Promise<unknown> {
    return this.writes;
  }
}
