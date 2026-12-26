// Which sessions edited each file of a folder they share, for Review (SS7), and which one switched its branch (SS8):
// read from the calls in their transcripts, their subagents' too. What a command changed is nobody's, since nothing says which files it wrote. No Electron
// import, so tests read real transcripts.

import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { findTranscript } from "@moonvane/core/cwd";
import type { Editors } from "../../shared/ipc.js";
import { checkoutOf, onDisk } from "./repository.js";
import { hasWork, type SessionInfo, type Switcher } from "./sessions.js";

/** A file a call changed, by its full path, and when the call was done, in ms since the epoch. */
type Edit = { file: string; at: number };

/** A command that can switch the branch, from when it was asked for until it ended, however that went. */
type Switch = { command: string; from: number; to: number };

/** What a transcript says was done to the folder. */
type Done = { edits: Edit[]; switches: Switch[] };

type EditorsOptions = {
  sessions: () => readonly SessionInfo[];
  /** The Claude Code session a session goes on with; null before its first turn. */
  claudeSession: (id: string) => string | null;
  nameOf: (s: SessionInfo) => string;
  /** The folder Claude Code keeps its transcripts under. */
  projects: string;
};

/**
 * A session that worked here since launch: its Claude Code sessions, which `/clear` makes more of, its name, and the top
 * of its checkout, as its folder says and (`checkout`) as the disk does.
 */
type Known = { cwd: string; top: string; checkout: string; name: string; claude: Set<string>; open: boolean };

const CALL = /"name":"(?:Edit|MultiEdit|Write|NotebookEdit|Bash)"/;
/** With what it is given; `checkout -- <file>` puts files back and leaves the branch. */
const SWITCH = /\b(git|gh)\b[^|;&\n]*\b(?:checkout|switch)\b(?![^|;&\n]* -- )([^|;&\n]*)/g;
/** A command with no result yet still runs, or its session ended before it did: as long as Claude Code lets one run. */
const LONGEST_MS = 10 * 60_000;

const RESULT = /"tool_use_id":"([^"]+)"/g;

type Block = {
  type?: unknown;
  id?: unknown;
  name?: unknown;
  input?: unknown;
  tool_use_id?: unknown;
  is_error?: unknown;
};

/** The blocks of a transcript's line, and when it was written. */
function readLine(raw: string): { blocks: Block[]; at: number } {
  try {
    const line = JSON.parse(raw) as { timestamp?: unknown; message?: { content?: unknown } };
    const content = line.message?.content;
    return { blocks: Array.isArray(content) ? (content as Block[]) : [], at: Date.parse(String(line.timestamp)) };
  } catch {
    // The line Claude Code is writing right now.
    return { blocks: [], at: Number.NaN };
  }
}

/** Whether `command` can have brought the folder to `branch` (null: to none): it names it, or what names it elsewhere. */
function switchesTo(command: string, branch: string | null): boolean {
  return [...command.matchAll(SWITCH)].some(([, tool, given = ""]) => {
    const words = given.split(/[\s"']+/);
    return branch === null || tool === "gh" || words.some((w) => w === branch || w === "-" || w.endsWith(`/${branch}`));
  });
}

/** What a call asks for here: a file to edit, or a command that can switch branches; undefined for any other block. */
function workOf(block: Block, cwd: string): { file: string } | { command: string } | undefined {
  const input = block.input as { file_path?: unknown; notebook_path?: unknown; command?: unknown } | undefined;
  if (block.type !== "tool_use" || !input) return undefined;
  const { command } = input;
  if (typeof command === "string") return command.search(SWITCH) < 0 ? undefined : { command };
  const file = input.file_path ?? input.notebook_path;
  return typeof file === "string" ? { file: resolve(cwd, file) } : undefined;
}

/** What a transcript's calls did. An edit that failed, was denied or still waits did nothing; a command may have. */
function doneIn(transcript: string, cwd: string): Done {
  const lines = transcript.split("\n");
  const asked = lines
    .filter((raw) => CALL.test(raw))
    .map(readLine)
    .flatMap(({ blocks, at }) =>
      blocks.flatMap((block) => {
        const work = workOf(block, cwd);
        return work ? [{ id: block.id, at, work }] : [];
      }),
    );
  const ids = new Set(asked.map((a) => a.id));
  const ended = new Map(
    lines
      // Not every result is parsed: a file Claude read can be all of a long line.
      .filter((raw) => [...raw.matchAll(RESULT)].some(([, id]) => ids.has(id)))
      .map(readLine)
      .flatMap(({ blocks, at }) =>
        blocks.flatMap((b) => (b.type === "tool_result" ? [[b.tool_use_id, { at, failed: b.is_error === true }]] : [])),
      ),
  );
  return {
    edits: asked.flatMap(({ id, work }) => {
      const end = ended.get(id);
      return "file" in work && end && !end.failed ? [{ file: work.file, at: end.at }] : [];
    }),
    switches: asked.flatMap(({ id, at, work }) =>
      "command" in work ? [{ command: work.command, from: at, to: ended.get(id)?.at ?? at + LONGEST_MS }] : [],
    ),
  };
}

/** A Claude Code session's transcript and its subagents'; none before its first line is written. */
async function transcriptsOf(claude: string, projects: string): Promise<string[]> {
  let own: string;
  try {
    own = findTranscript(claude, projects);
  } catch {
    // Not there yet, or its folder is gone: nothing says what it edited, and Review says that of the files.
    return [];
  }
  const subagents = join(own.slice(0, -".jsonl".length), "subagents");
  if (!existsSync(subagents)) return [own];
  const inside = await readdir(subagents, { recursive: true });
  return [own, ...inside.filter((name) => name.endsWith(".jsonl")).map((name) => join(subagents, name))];
}

/** `file` as git names it from the top of the checkout, whichever way its folder was reached. */
function inCheckout(file: string, { top, checkout }: Known): string {
  const paths = [top, checkout].map((top) => relative(top, file)).filter((path) => !path.startsWith(".."));
  return (paths[0] ?? file).split(sep).join("/");
}

export class FolderEditors {
  private known = new Map<string, Known>();
  /** What each transcript held, until it grows. */
  private read = new Map<string, { size: number; done: Done }>();

  constructor(private opts: EditorsOptions) {}

  /** The sessions changed: one that leaves is remembered, since its edits are still in the folder. */
  track(): void {
    const sessions = this.opts.sessions().filter(hasWork);
    for (const known of this.known.values()) known.open = false;
    for (const s of sessions) {
      const claude = this.known.get(s.id)?.claude ?? new Set();
      const now = this.opts.claudeSession(s.id);
      if (now) claude.add(now);
      const top = checkoutOf(s.cwd);
      this.known.set(s.id, { cwd: s.cwd, top, checkout: onDisk(top), name: this.opts.nameOf(s), claude, open: true });
    }
  }

  /**
   * Who edited each file of session `id`'s checkout since `since` (ms since the epoch; null: ever), by the file's path
   * from the top, and since that file was last `committed`, where only what isn't is shown. Null when no other session works there or edited there since, so all of it is this one's.
   */
  async since(
    id: string,
    since: number | null,
    committed: ReadonlyMap<string, number> = new Map(),
  ): Promise<((path: string) => Editors) | null> {
    this.track();
    const mine = this.known.get(id);
    if (!mine) return null;
    const here = [...this.known].filter(([, k]) => k.checkout === mine.checkout);
    if (here.length < 2) return null;
    const read = await Promise.all(
      here.map(async ([by, k]) => {
        const { edits } = await this.doneBy(k);
        const files = edits
          .filter((e) => since === null || e.at >= since)
          .map(({ file, at }) => ({ path: inCheckout(file, k), at }))
          .filter(({ path, at }) => at >= (committed.get(path) ?? 0));
        return { by, name: k.name, open: k.open, files: new Set(files.map((f) => f.path)) };
      }),
    );
    const others = read.filter((r) => r.by !== id && (r.open || r.files.size > 0));
    if (others.length === 0) return null;
    const own = read.find((r) => r.by === id)?.files;
    return (path) => ({
      self: own?.has(path) === true,
      others: others.filter((r) => r.files.has(path)).map((r) => r.name),
    });
  }

  /**
   * The session that brought the checkout `cwd` is in to `branch` between `since` and now; null when none is known to
   * have, or several.
   */
  async switchedBy(cwd: string, since: number, branch: string | null): Promise<Switcher | null> {
    this.track();
    const checkout = onDisk(checkoutOf(cwd));
    const here = [...this.known].filter(([, k]) => k.checkout === checkout);
    const read = await Promise.all(here.map(async ([id, k]) => ({ id, name: k.name, ...(await this.doneBy(k)) })));
    const [by, ...more] = read.filter((r) => r.switches.some((s) => s.to >= since && switchesTo(s.command, branch)));
    return by && more.length === 0 ? { id: by.id, name: by.name } : null;
  }

  private async doneBy({ claude, cwd }: Known): Promise<Done> {
    const files = await Promise.all([...claude].map((c) => transcriptsOf(c, this.opts.projects)));
    const done = await Promise.all(files.flat().map((file) => this.doneFrom(file, cwd)));
    return { edits: done.flatMap((d) => d.edits), switches: done.flatMap((d) => d.switches) };
  }

  private async doneFrom(file: string, cwd: string): Promise<Done> {
    const { size } = await stat(file);
    const was = this.read.get(file);
    if (was?.size === size) return was.done;
    const done = doneIn(await readFile(file, "utf8"), cwd);
    this.read.set(file, { size, done });
    return done;
  }
}
