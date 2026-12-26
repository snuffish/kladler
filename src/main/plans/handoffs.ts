// Handoffs between phases (plan M4, HO1a; decision 0017): what MoonVane checks itself, and the file in the repository's
// `docs/handoffs/`, ignored through `.git/info/exclude` so MoonVane never edits a file the user commits. No Electron
// import, and no dependency on `src/main/plans/plans.ts` or `src/main/sessions/sessions.ts`.

import { execFile } from "node:child_process";
import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import {
  askAnswerOf,
  type Handoff,
  type HandoffChecks,
  type HandoffOutline,
  handoffMarkdown,
  outlineOf,
  readHandoff,
} from "@moonvane/core/handoff";
import type { PermissionMode } from "@moonvane/core/protocol";
import { readOnlyReplyOf } from "@moonvane/core/read-only";
import { slug } from "../../shared/slug.js";
import type { SessionItem } from "../sessions/sessions.js";
import { lastTestRun, openPull } from "./phase-checks.js";

/** A handoff as it was saved, with the file's absolute path. */
export type WrittenHandoff = Handoff & { file: string };

/**
 * Where a session started from (plan M4, HO1d): the handoff's file, the phase that wrote it (null outside a plan,
 * PL13), about how many tokens it is, the Claude Code session it came from, and when the new session started from it
 * (ms since the epoch).
 */
export type HandoffLink = { file: string; phase: number | null; tokens: number; from: string; at: number };

/** What follows a phase's end (plan HO4b), as the page hears it on `phase:next`. */
export type PhaseNext =
  | { from: string; step: "ask" }
  | { from: string; step: "started"; id: string; message: string; plan?: string; phase?: number }
  /** Another open session, by name, took the next phase while the handoff was written, so none was started. */
  | { from: string; step: "taken"; phase: number; session: string }
  | { from: string; step: "failed"; error: string; file: string | null };

/** Where handoffs go in a repository, and the line that keeps git from seeing them. */
const FOLDER = join("docs", "handoffs");
const EXCLUDE = "/docs/handoffs/";

/** Approximate token count for a handoff file (~4 characters a token, as the handoff sheet counts). */
export function estimateTokens(text: string): number {
  return Math.round(text.length / 4);
}

/** The read-only host's answer to a handoff request, checked where it enters main: the outline, or its error thrown. */
export function handoffReplyOf(value: unknown): HandoffOutline {
  return outlineOf(readOnlyReplyOf(value).structuredOutput);
}

/** The read-only host's answer to Ask phase N, checked where it enters main; its error thrown. */
export function answerOf(value: unknown): string {
  return askAnswerOf(readOnlyReplyOf(value).result);
}

/** Runs git in `cwd`: its output, or null when it exits 1 (git's "there is none"); any other failure throws. */
export function git(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-C", cwd, ...args], { encoding: "utf8" }, (err, out, stderr) => {
      if (!err) resolve(out.trim());
      else if (err.code === 1 && !stderr.trim()) resolve(null);
      else reject(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || err.message}`));
    });
  });
}

/** How full the session's context was at its last answer, from its transcript; null when it has none yet. */
export function contextTokens(transcript: string): number | null {
  let tokens: number | null = null;
  for (const l of transcript.split("\n")) {
    if (!l.includes('"usage"')) continue;
    let rec: { type?: unknown; isSidechain?: unknown; message?: { usage?: unknown } };
    try {
      rec = JSON.parse(l);
    } catch {
      // The line Claude Code is writing right now.
      continue;
    }
    const u = rec.message?.usage as Record<string, unknown> | undefined;
    // A subagent's turns are in the transcript too, but not in the session's context.
    if (rec.type !== "assistant" || rec.isSidechain === true || typeof u !== "object" || u === null) continue;
    const n = (k: string) => (typeof u[k] === "number" ? (u[k] as number) : 0);
    tokens = n("input_tokens") + n("cache_creation_input_tokens") + n("cache_read_input_tokens") + n("output_tokens");
  }
  return tokens;
}

/**
 * MoonVane's checks of the session's folder and its transcript (the file's text), done here, not asked of Claude. `yours`
 * is the user's own pull requests in Azure DevOps, null while signed out.
 */
export async function handoffChecks(
  cwd: string,
  transcript: string,
  yours: readonly Pull[] | null,
): Promise<HandoffChecks> {
  const [branch, commit, status] = await Promise.all([
    git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
    git(cwd, ["rev-parse", "--short", "-q", "--verify", "HEAD"]),
    git(cwd, ["status", "--porcelain"]),
  ]);
  const uncommitted = (status ?? "").split("\n").filter(Boolean).length;
  const pull = branch ? await openPull(cwd, branch, yours) : null;
  return { branch, commit, uncommitted, tokens: contextTokens(transcript), tests: lastTestRun(transcript), pull };
}

/** Adds `line`, a path from the root, to the repository's own ignore list, unless it is there. */
export async function exclude(root: string, line: string): Promise<void> {
  const file = await git(root, ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"]);
  if (!file) throw new Error(`git can't say where ${root} keeps its ignore list`);
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    await mkdir(dirname(file), { recursive: true });
  }
  if (text.split("\n").some((l) => l.trim() === line)) return;
  await appendFile(file, `${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`);
}

/** Saves `outline` over the one in the handoff `file`, keeping its title, phases and checks, and reads the file back. */
export async function editHandoff(file: string, outline: HandoffOutline): Promise<WrittenHandoff> {
  const handoff = readHandoff(await readFile(file, "utf8"));
  await writeFile(file, handoffMarkdown({ ...handoff, outline }));
  return { ...readHandoff(await readFile(file, "utf8")), file };
}

/** Writes `markdown` to `<from>-to-<to>.md` (or `<from>-to-<to>-2.md`, …) without overwriting an existing handoff. */
async function writeExclusive(folder: string, from: number, to: number, markdown: string): Promise<string> {
  for (let copy = 1; ; copy += 1) {
    const name = copy === 1 ? `${from}-to-${to}.md` : `${from}-to-${to}-${copy}.md`;
    const file = join(folder, name);
    try {
      await writeFile(file, markdown, { flag: "wx" });
      return file;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

/** Writes a standalone (non-plan) handoff to `handoff-1.md`, `handoff-2.md`, … without overwriting an existing one. */
async function writeStandaloneExclusive(folder: string, markdown: string): Promise<string> {
  const existing = (await readdir(folder))
    .map((f) => /^handoff-(\d+)\.md$/.exec(f)?.[1])
    .filter((n) => n !== undefined)
    .map(Number);
  for (let n = Math.max(0, ...existing) + 1; ; n += 1) {
    const file = join(folder, `handoff-${n}.md`);
    try {
      await writeFile(file, markdown, { flag: "wx" });
      return file;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

/**
 * Saves a handoff in `docs/handoffs/<title as a slug>/` at the root of `cwd`'s repository: `<from>-to-<to>.md` for a
 * plan phase when `phases` is given, or `handoff-N.md` without phase numbers outside a plan (PL13). Rejects for a
 * folder outside git: there is nowhere to keep it.
 */
export async function saveHandoff(
  cwd: string,
  title: string,
  outline: HandoffOutline,
  checks: HandoffChecks,
  phases?: { from: number; to: number },
): Promise<WrittenHandoff> {
  const root = await git(cwd, ["rev-parse", "--show-toplevel"]).catch((err: Error) => {
    throw new Error(`Handoffs are kept in a git repository: ${err.message}`);
  });
  if (!root) throw new Error(`git can't say which repository ${cwd} is in`);
  const folder = join(root, FOLDER, slug(title, "session"));
  await mkdir(folder, { recursive: true });
  await exclude(root, EXCLUDE);
  const file = phases
    ? await writeExclusive(
        folder,
        phases.from,
        phases.to,
        handoffMarkdown({ title, from: phases.from, to: phases.to, outline, checks }),
      )
    : await writeStandaloneExclusive(folder, handoffMarkdown({ title, from: null, to: null, outline, checks }));
  return { ...readHandoff(await readFile(file, "utf8")), file };
}

/** Changes the user made to Claude's handoff outline before starting the next session. */
export type UserHandoffEdits = {
  added: { section: string; text: string }[];
  removed: { section: string; text: string }[];
};

const LIST_SECTIONS: readonly [
  keyof Pick<HandoffOutline, "decisions" | "didntWork" | "next" | "readFirst" | "questions">,
  string,
][] = [
  ["decisions", "Decisions and why"],
  ["didntWork", "What didn't work"],
  ["next", "Next steps"],
  ["readFirst", "Read first"],
  ["questions", "Open questions"],
];

/** Matches `outlineOf`'s normalization so saving an unchanged outline never looks like a user edit. */
const normalizeText = (text: string) => text.replace(/\s+/g, " ").trim();

/** Diffs two normalized string lists: items added, items removed, and whether content or order changed. */
function diffList(
  before: readonly string[],
  after: readonly string[],
): { added: string[]; removed: string[]; changed: boolean } {
  const prev = before.map(normalizeText).filter(Boolean);
  const next = after.map(normalizeText).filter(Boolean);
  const counts = new Map<string, number>();
  for (const item of prev) counts.set(item, (counts.get(item) ?? 0) + 1);
  const added: string[] = [];
  for (const item of next) {
    const left = counts.get(item) ?? 0;
    if (left > 0) counts.set(item, left - 1);
    else added.push(item);
  }
  const removed: string[] = [];
  for (const [item, left] of counts) {
    for (let i = 0; i < left; i += 1) removed.push(item);
  }
  const reordered = prev.length === next.length && prev.some((item, i) => item !== next[i]);
  return { added, removed, changed: added.length > 0 || removed.length > 0 || reordered };
}

/** Compares Claude's original outline with the current one; null when identical, else what the user added or removed. */
export function userEditsOf(original: HandoffOutline, current: HandoffOutline, inPlan = true): UserHandoffEdits | null {
  const added: { section: string; text: string }[] = [];
  const removed: { section: string; text: string }[] = [];
  let changed = false;

  const textSections = inPlan
    ? ([
        ["goal", "Goal of the plan"],
        ["done", "Done in this phase"],
      ] as const)
    : ([
        ["goal", "Goal"],
        ["done", "Done"],
      ] as const);
  for (const [key, section] of textSections) {
    const before = normalizeText(original[key]);
    const after = normalizeText(current[key]);
    if (after === before) continue;
    changed = true;
    (after ? added : removed).push({ section, text: after || before });
  }

  for (const [key, section] of LIST_SECTIONS) {
    const diff = diffList(original[key], current[key]);
    changed ||= diff.changed;
    added.push(...diff.added.map((text) => ({ section, text })));
    removed.push(...diff.removed.map((text) => ({ section, text })));
  }

  return changed ? { added, removed } : null;
}

const formatEntries = (entries: readonly { section: string; text: string }[]) =>
  entries.map(({ section, text }) => `- ${section}: ${text.replaceAll("\n", "\n  ")}`).join("\n");

/** The first message of a session started from a handoff: where the handoff is, user edits if any, and the files to read first. */
function handoffMessage(handoff: Handoff, file: string, cwd: string, edits: UserHandoffEdits | null): string {
  const rel = relative(cwd, file);
  const files = handoff.outline.readFirst.map((f) => `- ${f}`).join("\n");
  const inPlan = handoff.from !== null;
  if (!edits) {
    const intro = inPlan
      ? `Go on from the handoff the last phase wrote: read ${rel} first.`
      : `Go on from the handoff the earlier session wrote: read ${rel} first.`;
    return files ? `${intro} Then read the files it names:\n\n${files}` : intro;
  }
  const override = inPlan
    ? "Wherever the user's edits differ from the plan or the rest of the handoff, follow the user's words — they override both."
    : "Wherever the user's edits differ from the rest of the handoff, follow the user's words — they override it.";
  const parts = [
    `Go on from the handoff at ${rel}, which the user edited before starting this session. Read ${rel} first. ${override}`,
  ];
  if (edits.added.length > 0) parts.push(`The user added or changed:\n\n${formatEntries(edits.added)}`);
  if (edits.removed.length > 0) parts.push(`The user removed:\n\n${formatEntries(edits.removed)}`);
  if (files) parts.push(`Then read the files it names:\n\n${files}`);
  return parts.join("\n\n");
}

type SessionStarter = {
  start(
    cwd: string,
    mode: PermissionMode | null,
    resume: null,
    title: null,
    model: string | null,
    handoff: HandoffLink,
    item: SessionItem | null,
  ): Promise<string>;
};

/**
 * Start in the handoff sheet (HO1d): a fresh session in `cwd`, not a resumed one, so CLAUDE.md and the settings load
 * again; it keeps the link to the handoff and to the Claude Code session `from` that wrote it, and that one's work item. Resolves with its id
 * and the first message for the page to send, as home's Send does.
 */
export async function startFromHandoff(
  sessions: SessionStarter,
  file: string,
  {
    cwd,
    from,
    item = null,
    original,
  }: { cwd: string; from: string; item?: SessionItem | null; original?: HandoffOutline },
  mode: PermissionMode | null,
  model: string | null,
): Promise<{ id: string; message: string }> {
  const text = await readFile(file, "utf8");
  const handoff = readHandoff(text);
  const link: HandoffLink = { file, phase: handoff.from, tokens: estimateTokens(text), from, at: Date.now() };
  const id = await sessions.start(cwd, mode, null, null, model, link, item);
  const edits = original ? userEditsOf(original, handoff.outline, handoff.from !== null) : null;
  return { id, message: handoffMessage(handoff, file, cwd, edits) };
}

/**
 * A handoff written before its phase ended (HO4c): its next steps start with the phase's checkboxes still open, as the
 * plan file has them, then Claude's own steps the plan doesn't list (a test it broke, an edit half done). `open` is
 * null outside a plan or once the phase ended.
 */
export function midPhase(outline: HandoffOutline, open: readonly string[] | null): HandoffOutline {
  if (!open || open.length === 0) return outline;
  return { ...outline, next: [...open, ...outline.next.filter((step) => !open.includes(step))] };
}
