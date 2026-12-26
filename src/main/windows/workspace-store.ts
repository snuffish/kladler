// Main's live workspaces and open-sessions persistence (plan M2, plan M8, decision 0026): owns the sidebar's
// workspaces, atomic writes to open-sessions.json, and batched launch restore. No Electron import, so tests run
// against real temp folders.

import { sessionItemOf } from "@moonvane/azure-devops";
import type { ReviewPush } from "@moonvane/azure-devops/protocol";
import { SESSION_ID } from "@moonvane/core/history";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { PassedOn } from "../../shared/cards.js";
import {
  activate,
  counter,
  even,
  fromSaved,
  join,
  move,
  pin,
  resize,
  type SavedWorkspace,
  savedWorkspacesOf,
  sessionsOf,
  sharePin,
  sync,
  type Target,
  toSaved,
  type Workspace,
} from "../../shared/workspaces.js";
import { modelOf, modeOf, projectFolder } from "../app/shell.js";
import type { HandoffLink } from "../plans/handoffs.js";
import type { OpenSession, ReviewPull, Sessions, StartsWith } from "../sessions/sessions.js";
import type { LaunchFailure } from "./launch-failures.js";

/**
 * The file: the sessions, and the sidebar's workspaces naming them by their place in that list (decision 0026).
 * `quitAt` is when MoonVane quit; null while it runs, so also after a crash.
 */
type OpenSessions = { sessions: OpenSession[]; workspaces: SavedWorkspace[]; quitAt: number | null };

/** What a launch reads: the file, and why its workspaces were left out, when they were. */
type ReadOpenSessions = OpenSessions & { layoutError: Error | null };

export type WorkspaceStoreDeps = {
  file: string;
  onChange: (workspaces: Workspace[]) => void;
  onSaveError: (err: unknown) => void;
  /** Logs what a launch couldn't do, and answers with its id in the log. */
  onError: (what: string, err: unknown) => string;
};

export type RestoreOptions = {
  dir: string | null;
  baseDir: string;
};

export type RestoreResult = {
  first: string | null;
  failures: Promise<LaunchFailure[]>;
  /** When MoonVane quit last; null when it ended without a quit. */
  quitAt: number | null;
};

/**
 * Owns the live sidebar workspaces, their serialized persistence in `open-sessions.json`, and launch restore.
 * Call `freezeForQuit()` before the sessions stop, so quitting keeps the last open set intact on disk.
 */
export class WorkspaceStore {
  private workspaces: Workspace[] = [];
  private newId = counter();
  private sessions: Sessions | null = null;
  private saving: Promise<void> = Promise.resolve();
  private saveFailed = false;
  private frozen = false;
  private restoring = false;

  constructor(private readonly deps: WorkspaceStoreDeps) {}

  list(): Workspace[] {
    return this.workspaces;
  }

  /** Resolves once every queued save so far has settled. */
  flushed(): Promise<void> {
    return this.saving;
  }

  /** Keeps when MoonVane quits, then freezes persistence, so stopping every session leaves the last open set intact on disk. */
  freezeForQuit(): void {
    // Without a session there is nothing to tell, and the file may be one that couldn't be read.
    if (!this.frozen && this.sessions && this.sessions.list().length > 0) this.save(this.sessions, Date.now());
    this.frozen = true;
  }

  move(sessionId: string, target: Target): void {
    this.mutate(move(this.workspaces, sessionId, target, this.newId));
  }

  activate(sessionId: string): void {
    this.mutate(activate(this.workspaces, sessionId));
  }

  pin(sessionId: string, on: boolean, phasesBefore: (session: string) => readonly string[]): void {
    this.mutate(pin(this.workspaces, sessionId, on, phasesBefore));
  }

  /** Gives the row of `session`, a phase of a plan, the pin of the phases `before` it. */
  sharePin(before: readonly string[], session: string): void {
    this.mutate(sharePin(this.workspaces, before, session));
  }

  resize(split: string, ratio: number): void {
    this.mutate(resize(this.workspaces, split, ratio));
  }

  even(row: string): void {
    this.mutate(even(this.workspaces, row));
  }

  /** Keeps workspaces in step with `sessions`, notifying listeners and persisting unless frozen or mid-restore. */
  syncSessions(sessions: Sessions): void {
    this.sessions = sessions;
    if (this.restoring) return;
    this.update(sessions, this.follow(this.workspaces, sessions));
  }

  /** `rows` in step with `sessions`. One a coordinator started joins its coordinator's row; you may move it from there. */
  private follow(rows: readonly Workspace[], sessions: Sessions): Workspace[] {
    const list = sessions.list();
    const placed = new Set(rows.flatMap((r) => sessionsOf(r.root)));
    let next = sync(
      rows,
      list.map((s) => s.id),
      this.newId,
    );
    for (const { id, startedBy } of list)
      if (startedBy !== undefined && !placed.has(id)) next = join(next, id, startedBy, this.newId);
    return next;
  }

  /**
   * Brings back the sessions open when MoonVane last ran, without waiting for them to be ready, and starts one in
   * `opts.dir` unless one of those works there; with neither, resolves with `first: null` so the window opens on Home.
   * Resolves with the session the page shows first, or null when there is none, and `failures`, which resolves once
   * every session has started or failed, with why each one that didn't come back failed.
   */
  async restore(sessions: Sessions, opts: RestoreOptions): Promise<RestoreResult> {
    this.sessions = sessions;
    const failures: LaunchFailure[] = [];
    const fail = (what: string, err: unknown, session: string | null = null) => {
      const why = err instanceof Error ? err.message : String(err);
      failures.push({ session, what, why, id: this.deps.onError(what, err) });
    };
    const saved = await readOpenSessions(this.deps.file).catch((err: unknown) => {
      fail("Reading the open sessions", err);
      return { sessions: [], workspaces: [], quitAt: null, layoutError: null };
    });
    const { quitAt } = saved;
    if (saved.layoutError) fail("Reading the workspaces", saved.layoutError);
    this.restoring = true;
    let started: { id: string; cwd: string; ready: Promise<string> }[];
    try {
      started = sessions.bringBack(saved.sessions, quitAt === null ? "crash" : "quit");
    } finally {
      this.restoring = false;
    }
    // Saved rows replace the defaults in one update and one write; with none back, nothing is saved so a file that
    // couldn't be read stays as it was until a session starts.
    if (started.length > 0) {
      this.update(
        sessions,
        this.follow(
          fromSaved(
            saved.workspaces,
            started.map((s) => s.id),
            this.newId,
          ),
          sessions,
        ),
      );
    }
    const back = started.map((s) => ({
      ...s,
      back: s.ready.then(
        () => true,
        (err: unknown) => {
          fail(`Resuming the session in ${s.cwd}`, err, s.id);
          return false;
        },
      ),
    }));
    const settled = (...more: Promise<unknown>[]) =>
      Promise.all([...back.map((s) => s.back), ...more]).then(() => failures);
    if (!opts.dir) return { first: back[0]?.id ?? null, failures: settled(), quitAt };
    const cwd = projectFolder(opts.dir, opts.baseDir);
    // A coordinator there can't work in the folder, and a queued one doesn't yet, so neither opens the launch.
    const works = (s: OpenSession | undefined) => s && !s.coordinator && s.queued === null;
    const there = back.find((s, i) => s.cwd === cwd && works(saved.sessions[i]));
    if (there) {
      // Should it not come back, the launch folder gets a new session all the same.
      const fresh = there.back.then((ok) =>
        ok ? null : sessions.start(cwd, null).catch((err: unknown) => fail(`Starting a session in ${cwd}`, err)),
      );
      return { first: there.id, failures: settled(fresh), quitAt };
    }
    try {
      return { first: await sessions.start(cwd, null), failures: settled(), quitAt };
    } catch (err) {
      fail(`Starting a session in ${cwd}`, err);
      return { first: back[0]?.id ?? null, failures: settled(), quitAt };
    }
  }

  private update(sessions: Sessions, next: Workspace[]): void {
    this.sessions = sessions;
    this.mutate(next);
  }

  private mutate(next: Workspace[]): void {
    this.workspaces = next;
    this.deps.onChange(next);
    if (!this.frozen && this.sessions) this.save(this.sessions);
  }

  private save(sessions: Sessions, quitAt: number | null = null): void {
    const workspaces = toSaved(this.workspaces, sessions.openIds());
    const open: OpenSessions = { sessions: sessions.open(), workspaces, quitAt };
    this.saving = this.saving
      .then(() => writeOpenSessions(this.deps.file, open))
      .catch((err: unknown) => {
        // Once: it fails the same way on every change, and the sessions themselves still work.
        if (this.saveFailed) return;
        this.saveFailed = true;
        this.deps.onSaveError(err);
      });
  }
}

/**
 * What was saved; none when the file isn't there yet. Throws on a file that isn't one. Workspaces that aren't ones
 * are left out with their error, so the sessions still come back, each in a row of its own.
 */
async function readOpenSessions(file: string): Promise<ReadOpenSessions> {
  const data = await readJsonFile(file);
  if (data === undefined) return { sessions: [], workspaces: [], quitAt: null, layoutError: null };
  // Files written before workspaces (plan M8) are the list alone; each session comes back in a row of its own.
  const {
    sessions,
    workspaces = [],
    quitAt = null,
  } = Array.isArray(data)
    ? { sessions: data }
    : typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : {};
  if (!Array.isArray(sessions)) throw new Error(`${file} is not a list of sessions`);
  const list = sessions.map((item: unknown) => openSessionOf(item, file));
  if (list.some((s) => s.startedBy !== null && !list[s.startedBy]?.coordinator))
    throw new Error(`${file}: a session was started by one that is no coordinator`);
  if (list.some((s) => s.queued !== null && (s.startedBy === null || s.brief === null)))
    throw new Error(`${file}: a queued session has no coordinator or no brief`);
  if (quitAt !== null && typeof quitAt !== "number") throw new Error(`${file}: quitAt is not a time`);
  try {
    return { sessions: list, workspaces: savedWorkspacesOf(workspaces, list.length, file), quitAt, layoutError: null };
  } catch (err) {
    const layoutError = err instanceof Error ? err : new Error(String(err));
    return { sessions: list, workspaces: [], quitAt, layoutError };
  }
}

/** Replaces what was saved in one step, so a crash mid-write leaves the old file, not half a file. */
async function writeOpenSessions(file: string, open: OpenSessions): Promise<void> {
  await writeJsonAtomic(file, open);
}

/** The work item a session was started from; files written before that was kept have none. */
const fromItemOf = (value: unknown) => (value === null ? null : sessionItemOf(value));

/** Whether a session is marked done, by whom and when; files written before one of these have it not. */
function doneOf(
  done: unknown,
  doneAt: unknown,
  doneByClaude: unknown,
  wasDone: unknown,
  file: string,
): Pick<OpenSession, "done" | "doneAt" | "doneByClaude" | "wasDone"> {
  if (typeof done !== "boolean") throw new Error(`${file}: a session's done is not true or false`);
  if (doneAt !== null && typeof doneAt !== "number") throw new Error(`${file}: a session's doneAt is not a time`);
  if (doneByClaude !== null && typeof doneByClaude !== "number")
    throw new Error(`${file}: a session's doneByClaude is not a time`);
  if (typeof wasDone !== "boolean") throw new Error(`${file}: a session's wasDone is not true or false`);
  return { done, doneAt, doneByClaude, wasDone };
}

function textOf(value: unknown, problem: string, file: string): string | null {
  if (value !== null && typeof value !== "string") throw new Error(`${file}: a session's ${problem}`);
  return value;
}

function openSessionOf(item: unknown, file: string): OpenSession {
  const {
    cwd,
    resume,
    mode,
    model = null,
    title = null,
    handoff = null,
    done = false,
    doneAt = null,
    doneByClaude = null,
    wasDone = false,
    readOnly = false,
    pull = null,
    own = null,
    head = null,
    push = null,
    item: from = null,
    coordinator = null,
    folders = [],
    startedBy = null,
    startedIn = null,
    brief = null,
    firstMessage = null,
    activeAt = null,
    begunAt = null,
    queued = null,
    turns = 0,
    tokens = 0,
    wakes = 0,
    link = null,
    lookedAt = null,
    passedOn = null,
    cut = false,
    cutBeside = false,
    checkout,
  } = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
  if (typeof cwd !== "string" || cwd === "") throw new Error(`${file}: a session has no folder`);
  if (resume !== null && !(typeof resume === "string" && SESSION_ID.test(resume))) {
    throw new Error(`${file}: "${String(resume)}" is not a session id`);
  }
  // Files written before read-only sessions have neither; core's marks still say which past ones are.
  if (typeof readOnly !== "boolean") throw new Error(`${file}: a session's readOnly is not true or false`);
  if (activeAt !== null && typeof activeAt !== "number") throw new Error(`${file}: a session's activeAt is not a time`);
  if (pull !== null && !readOnly) throw new Error(`${file}: a review session is not read-only`);
  if (typeof cut !== "boolean" && cut !== "quit" && cut !== "crash")
    throw new Error(`${file}: a session's cut is not true, false, quit or crash`);
  if (typeof cutBeside !== "boolean") throw new Error(`${file}: a session's cutBeside is not true or false`);
  // Files written before the model picker have no model.
  return {
    cwd,
    resume,
    mode: modeOf(mode),
    model: modelOf(model),
    // Files written before Rename have no title.
    title: textOf(title, "title is not text", file),
    handoff: linkOf(handoff, file),
    ...doneOf(done, doneAt, doneByClaude, wasDone, file),
    readOnly,
    pull: pullOf(pull, file),
    own: pullOf(own, file),
    // Files written before pushes reached a review have no head and no push.
    head: textOf(head, "head is not a commit", file),
    push: pushOf(push, file),
    item: fromItemOf(from),
    coordinator: startsWithOf(coordinator, file),
    // Files written before a coordinator could work in several repositories have neither.
    folders: foldersIn(folders, file),
    startedBy: placeOf(startedBy, file),
    startedIn: textOf(startedIn, "startedIn is not a folder", file),
    // Files written before a coordinator could start sessions have no brief.
    brief: textOf(brief, "brief is not text", file),
    // Files written before main sent a session's first message have none.
    firstMessage: textOf(firstMessage, "firstMessage is not text", file),
    activeAt,
    ...ranOf(begunAt, turns, tokens, wakes, file),
    // Files written before sessions waited in a queue have none that do.
    queued: textOf(queued, "queued is not a branch", file),
    // Files written before a coordinator's links kept across launches have none.
    link: textOf(link, "link is not text", file),
    lookedAt: lookedAtOf(lookedAt, file),
    passedOn: passedOnOf(passedOn, file),
    cut,
    cutBeside,
    ...checkoutIn(checkout, file),
  };
}

/** The checkout a session's worktree was made from; none for any other folder, and in files from before it was kept. */
function checkoutIn(checkout: unknown, file: string): Pick<OpenSession, "checkout"> {
  if (checkout === undefined) return {};
  if (typeof checkout !== "string") throw new Error(`${file}: a session's checkout is not a folder`);
  return { checkout };
}

/** When a coordinator started a session, and what it ran and how often it was woken; files from before that have none. */
function ranOf(
  begunAt: unknown,
  turns: unknown,
  tokens: unknown,
  wakes: unknown,
  file: string,
): Pick<OpenSession, "begunAt" | "turns" | "tokens" | "wakes"> {
  if (begunAt !== null && typeof begunAt !== "number") throw new Error(`${file}: a session's begunAt is not a time`);
  if (typeof turns !== "number") throw new Error(`${file}: a session's turns is not a number`);
  if (typeof tokens !== "number") throw new Error(`${file}: a session's tokens is not a number`);
  if (typeof wakes !== "number") throw new Error(`${file}: a session's wakes is not a number`);
  return { begunAt, turns, tokens, wakes };
}

/** When you last looked at a coordinator's conversation; files written before that was kept have none. */
function lookedAtOf(value: unknown, file: string): number | null {
  if (value !== null && typeof value !== "number") throw new Error(`${file}: a session's lookedAt is not a time`);
  return value;
}

/** The question a session's coordinator passed on; files written before it could, and every other session, have none. */
function passedOnOf(value: unknown, file: string): PassedOn | null {
  if (value === null) return null;
  const { question, why, rule } = isObject(value) ? value : {};
  if (typeof question !== "string" || typeof why !== "string" || (rule !== null && typeof rule !== "string"))
    throw new Error(`${file}: a session's passedOn is not a question that was passed on`);
  return { question, why, rule };
}

/** What a coordinator's sessions start with; files written before coordinators, and every other session, have none. */
function startsWithOf(value: unknown, file: string): StartsWith | null {
  if (value === null) return null;
  if (!isObject(value)) throw new Error(`${file}: a session's coordinator is not one`);
  return { mode: modeOf(value.mode), model: modelOf(value.model) };
}

function foldersIn(value: unknown, file: string): string[] {
  if (!Array.isArray(value) || !value.every((folder) => typeof folder === "string"))
    throw new Error(`${file}: a session's folders are not a list of folders`);
  return value;
}

/** The place in the list of the coordinator that started a session; files written before that was kept have none. */
function placeOf(value: unknown, file: string): number | null {
  if (value !== null && !Number.isInteger(value)) throw new Error(`${file}: a session's startedBy is not a place`);
  return value as number | null;
}

/** The pull request a session reviews (decision 0050), or your own it works on (decision 0054); null for neither. */
function pullOf(value: unknown, file: string): ReviewPull | null {
  if (value === null) return null;
  const { organization, repositoryId, id, title, repository, source } =
    typeof value === "object" ? (value as Record<string, unknown>) : ({} as Record<string, unknown>);
  if (
    typeof organization !== "string" ||
    typeof repositoryId !== "string" ||
    !Number.isInteger(id) ||
    typeof title !== "string" ||
    typeof repository !== "string" ||
    typeof source !== "string"
  ) {
    throw new Error(`${file}: a session's pull request is not one`);
  }
  return { organization, repositoryId, id: id as number, title, repository, source };
}

/** The push that waits for you to open a review session; null for none. */
function pushOf(value: unknown, file: string): ReviewPush | null {
  if (value === null) return null;
  const { iteration, answered, threads, by = null, at = null } = isObject(value) ? value : {};
  if (
    typeof iteration !== "number" ||
    typeof threads !== "number" ||
    (answered !== null && typeof answered !== "number") ||
    (by !== null && typeof by !== "string") ||
    (at !== null && typeof at !== "string")
  ) {
    throw new Error(`${file}: a session's push is not one`);
  }
  return { iteration, answered, threads, by, at };
}

/** A session's handoff link; files written before handoffs (HO1d) have none. */
function linkOf(value: unknown, file: string): HandoffLink | null {
  if (value === null) return null;
  const {
    file: path,
    phase,
    tokens,
    from,
    at,
  } = typeof value === "object" ? (value as Record<string, unknown>) : ({} as Record<string, unknown>);
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  if (typeof path !== "string" || !count(phase) || !count(tokens) || !count(at) || typeof from !== "string") {
    throw new Error(`${file}: a session's handoff is not one`);
  }
  return { file: path, phase, tokens, from, at };
}
