import type { NewComment, PullEnd, Unpushed } from "@moonvane/azure-devops/protocol";
import type { CutBy } from "@moonvane/core/protocol";
import type { Pull } from "../../main/cloud/cloud-pull.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { PlanView } from "../../main/plans/plans.js";
import type { ReviewPull, SessionInfo, WouldConflict } from "../../main/sessions/sessions.js";
import { asksYou, cloudEnded, cloudSaid, pushedSince, pushWords } from "../../shared/cards.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { nameOf } from "../../shared/session-name.js";
import { boxes, dividers, type Workspace } from "../../shared/workspaces.js";
import type { Clash } from "../../ui/components/SessionRow.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { stoppedWords } from "../chat/stopped-words.js";
import { ageOf, clockTime } from "../clock.js";
import type { Reviewing } from "../pulls/count.js";
import { samePull } from "../pulls/same-pull.js";
import type { SessionState } from "../session/types.js";
import type { SessionEntry, WorkspaceEntry } from "./Window.js";

/**
 * The rows with what each one's work would conflict with, as the sidebar says it: the other row by its name, once
 * though several of its sessions share the folder (a plan's phases do), and the first file by its own name.
 */
export function withClashes(
  rows: readonly SessionEntry[],
  found: ReadonlyMap<string, readonly WouldConflict[]>,
): SessionEntry[] {
  const rowOf = (session: string) =>
    rows.find((r) => r.id === session || r.earlierPhases?.some((e) => e.id === session));
  /** Who the line names: the other session's row, or the branch with the pull request that moved it. */
  const named = (with_: WouldConflict): Pick<Clash, "id" | "name"> | undefined => {
    // No row: archived since git compared them, and main takes it off at its next look.
    if ("session" in with_) return rowOf(with_.session);
    const since = with_.pull === undefined ? "" : ` since PR ${with_.pull}`;
    return { id: `branch ${with_.branch}`, name: `${with_.branch}${since}` };
  };
  return rows.map((row) => {
    const clashes = new Map<string, Clash>();
    for (const with_ of found.get(row.id) ?? []) {
      const other = named(with_);
      const [first = "", ...rest] = with_.files;
      const file = first.slice(first.lastIndexOf("/") + 1);
      if (other) clashes.set(other.id, { id: other.id, name: other.name, file, path: first, more: rest.length });
    }
    return clashes.size === 0 ? row : { ...row, clashes: [...clashes.values()] };
  });
}

/**
 * The sidebar head's "4 moved since 09:53": how many sessions' rows count changes since you looked, and when the
 * earliest of those counts began, so "since" holds for each; null while none does.
 */
export function movedSince(rows: readonly WorkspaceEntry[], now: number): string | null {
  const began = rows.flatMap((row) => row.sessions.flatMap((s) => (s.since ? [s.since.at] : [])));
  return began.length === 0 ? null : `${began.length} moved since ${clockTime(Math.min(...began), now)}`;
}

/** What a session row says about its session: the ring and the word beside it. */
export interface SessionStatus {
  ring: RingState;
  status: string;
}

const CARD_WORDS = {
  approval: "Approval",
  question: "Question",
  trust: "Trust",
  compact: "Compact",
  proposal: "Proposal",
} as const;

/** The status of a coordinator's session that asks in its chat: quieter than what else can wait for you. */
export const ASKED_YOU = "Asked you";

/** Whether a row waits for you with more than a question in its chat. */
export const waitsAloud = ({ ring, status }: SessionStatus) => ring === "waiting" && status !== ASKED_YOU;

/** A card or a blocking surface waiting beats a running turn: the row says what needs you first. */
export function statusOf(state: SessionState): SessionStatus {
  const card = state.cards[0];
  if (card) return { ring: "waiting", status: CARD_WORDS[card.kind] };
  if (state.waitingSurfaces > 0) return { ring: "waiting", status: "Surface" };
  if (state.stopped || state.unreachable) return { ring: "idle", status: "Stopped" };
  if (!state.connected) return { ring: "idle", status: "Connecting" };
  if (state.busy) return { ring: "working", status: "Working" };
  return { ring: "idle", status: "Idle" };
}

/** The project path with the home folder as `~`, on a Mac or Linux. The renderer has no Node to ask for home. */
export function shortPath(cwd: string): string {
  return cwd.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~");
}

/** What the row of a review says once its pull request ended. */
const ENDED: Record<PullEnd, string> = {
  completed: "Completed · drafts not sent",
  abandoned: "Abandoned · drafts not sent",
  left: "Not asked any more · drafts not sent",
};

export const counted = (n: number, what: string) => (n === 1 ? `1 ${what}` : `${n} ${what}s`);

/** What the session of your own pull request never pushed, in words; null for nothing. */
export function unpushedWords(left: Unpushed | null): string | null {
  if (left === null) return "couldn't read what it hasn't pushed";
  const parts = [
    left.commits > 0 ? `${counted(left.commits, "commit")} not pushed` : null,
    left.files > 0 ? `${counted(left.files, "changed file")} not committed` : null,
  ].filter((w) => w !== null);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** What the row says once the session's pull request ended: your own is only here for what it never sent, or while shown. */
function endedWords(info: Pick<SessionInfo, "ended" | "own" | "unpushed">): string | null {
  if (!info.ended) return null;
  if (!info.own) return ENDED[info.ended];
  const left = unpushedWords(info.unpushed ?? null);
  return [info.ended === "completed" ? "Completed" : "Abandoned", left].filter((w) => w !== null).join(" · ");
}

/** The reviewers' comments on your own pull request you haven't seen. */
export const commentsOn = (own: ReviewPull, comments: readonly NewComment[]) =>
  comments.filter((c) => samePull({ ...c, id: c.pull }, own));

/**
 * The row of your own pull request's session: where it works, and the reviewers' comments you haven't seen, which wait
 * for you unless the session itself does.
 */
export function ownRow(row: SessionEntry, own: ReviewPull, comments: readonly NewComment[]): SessionEntry {
  const there: SessionEntry = { ...row, own: true, path: branchPath(own) };
  const n = commentsOn(own, comments).length;
  if (n === 0 || waitsAloud(row)) return there;
  return { ...there, ring: "waiting", status: `Needs you · ${counted(n, "new comment")}` };
}

export { nameOf };

/** The folder's own name, which names a session the user hasn't renamed. */
export function folderName(cwd: string): string {
  return cwd.split("/").filter(Boolean).at(-1) ?? cwd;
}

/** A repository and the branch checked out in one of its worktrees, in place of the worktree's path. */
export const repositoryAt = (repository: string, branch: string | undefined) =>
  branch ? `${folderName(repository)} @ ${branch}` : folderName(repository);

/**
 * What a row says of its folder's branch, a line each: that it was another until someone switched it, and that a rebase
 * is under way there.
 */
export function branchLines({ switched, branch }: Pick<SessionInfo, "switched" | "branch">, now: number): string[] {
  const lines: string[] = [];
  if (switched) {
    const age = ageOf(Math.max(0, now - switched.at));
    const was = switched.from ?? "on no branch";
    lines.push(age === "now" ? `Was ${was} until just now` : `Was ${was} until ${age} ago`);
  }
  if (branch?.rebasing) lines.push("Rebase under way");
  return lines;
}

/** Where a session works on its row: its work item, then its folder, or the repository or folder and its branch. */
export function placeOf({
  cwd,
  item,
  worktreeOf,
  branch,
}: Pick<SessionInfo, "cwd" | "item" | "worktreeOf" | "branch">) {
  const named = worktreeOf !== undefined || branch !== undefined;
  const at = named ? repositoryAt(worktreeOf?.checkout ?? cwd, branch?.name) : shortPath(cwd);
  return item ? `#${item.id}, ${at}` : at;
}

/**
 * What a session has from before MoonVane closed, how that cut its turn off and that what you had written is a draft, and
 * how many subagents work in it now.
 */
type Beside = { cut: CutBy | null; drafted: boolean; agents: number };

/** What the row of a session says that does nothing. */
function idleWords(info: Pick<SessionInfo, "startedBy" | "coordinator">, cut: CutBy | null, drafted: boolean): string {
  // A coordinator hears of its sessions that were cut off, and its row counts those that are idle.
  const heard = cut === null || info.startedBy !== undefined || info.coordinator !== undefined;
  const words = heard ? "Idle" : stoppedWords({ cut });
  return drafted ? `${words} · draft` : words;
}

const helpedBy = (agents: number): SessionStatus => ({
  ring: "working",
  status: agents === 1 ? "1 subagent works" : `${agents} subagents work`,
});

/**
 * A session's row from main's view of its process and, once it runs, its own state. A session marked done says Done
 * where it would say Idle: a card, a screen, a turn or a subagent that works on after one still shows, since each is
 * something going on in it. A push you
 * haven't opened waits for you, whatever the session does. A review whose pull request ended is only here for drafts.
 * A coordinator's session that asks in its chat waits for you, where another's question is only in Needs you.
 */
export function rowStatus(
  info: Pick<
    SessionInfo,
    | "state"
    | "stoppedAt"
    | "done"
    | "push"
    | "readingPush"
    | "ended"
    | "own"
    | "unpushed"
    | "asked"
    | "startedBy"
    | "coordinator"
  >,
  state: SessionState,
  { cut, drafted, agents }: Beside = { cut: null, drafted: false, agents: 0 },
): SessionStatus {
  if (info.push) return { ring: "waiting", status: `Needs you · ${pushWords(info.push)}` };
  const ended = endedWords(info);
  const over = ended !== null && { ring: "idle" as const, status: ended };
  if (info.state === "stopped" || info.stoppedAt !== undefined) return over || { ring: "idle", status: "Stopped" };
  if (info.state === "queued") return { ring: "idle", status: "Queued" };
  if (info.state === "starting") return { ring: "idle", status: "Starting" };
  const status = statusOf(state);
  if (status.status !== "Idle") return status;
  if (over) return over;
  if (info.readingPush) return { ring: "working", status: "Working" };
  if (asksYou(info)) return { ring: "waiting", status: ASKED_YOU };
  if (agents > 0) return helpedBy(agents);
  if (info.done) return { ring: "done", status: "Done" };
  return { ring: "idle", status: idleWords(info, cut, drafted) };
}

/** Where a pull request's session works, in place of its worktree's path. */
export const branchPath = (pull: ReviewPull) => `${pull.repository} @ ${pull.source}`;

/** What a review session's row says as it is, instead of how far its review is. */
const REVIEW_STATES = ["Stopped", "Starting", ...Object.values(ENDED)];

/**
 * A review session's row (RS2): "Reviewing · 12 of 40 files · 3 drafts", and the repository and branch in place of the
 * worktree's path. `open` is what its review last said; undefined until it is shown once.
 */
export function reviewRow(row: SessionEntry, pull: ReviewPull, open: Reviewing | undefined): SessionEntry {
  const files = open?.files ? `${open.files.viewed} of ${open.files.all} files` : null;
  const drafts = open?.drafts ? `${open.drafts} ${open.drafts === 1 ? "draft" : "drafts"}` : null;
  // Finish review leaves the drafts from an earlier push behind, so Done says that some are still here.
  const done = row.status === "Done" ? ["Done", drafts] : null;
  return {
    ...row,
    pull: true,
    path: branchPath(pull),
    status:
      REVIEW_STATES.includes(row.status) || row.ring === "waiting"
        ? row.status
        : (done ?? ["Reviewing", files, drafts]).filter((w) => w !== null).join(" · "),
  };
}

/**
 * The sidebar's WORKSPACES from main's workspaces and the session rows (decision 0026). A session with no row of its
 * own (a plan's earlier phase) leaves its pane; a pane left with none goes from the map, and a row with none goes.
 * A coordinator leads its row, before the others in the order they started, and is what the row opens.
 */
export function workspaceRows(workspaces: readonly Workspace[], entries: readonly SessionEntry[]): WorkspaceEntry[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return workspaces.flatMap((w) => {
    const all = boxes(w.root);
    const panes = all.flatMap(({ pane, x, y, w: width, h }) => {
      const tabs = pane.tabs.flatMap((t) => byId.get(t) ?? []);
      const active = byId.get(pane.active) ?? tabs[0];
      return active ? [{ id: pane.id, x, y, w: width, h, tabs, active }] : [];
    });
    const tabs = panes.flatMap((p) => p.tabs);
    const lead = tabs.find((t) => t.coordinator);
    const sessions = lead ? [lead, ...entries.filter((e) => e !== lead && tabs.includes(e))] : tabs;
    const focus = lead ?? byId.get(w.focus) ?? sessions[0];
    // A pane that went from the map would leave a divider with nothing on one side, so none then.
    const splits = panes.length === all.length ? dividers(w.root) : [];
    const lines = splits.map(({ split, x, y, w: width, h }) => ({
      split: split.id,
      dir: split.dir,
      ratio: split.ratio,
      x,
      y,
      w: width,
      h,
    }));
    if (!focus) return [];
    const pin = w.pinned !== undefined && { pinned: w.pinned };
    return [{ id: w.id, sessions, panes, dividers: lines, focus, ...pin }];
  });
}

/** Whether an id is a cloud session's: main makes them, and no session on this computer has one like it. */
export const isCloud = (id: string | null): id is string => id?.startsWith("cloud-") === true;

// After this long without a push the row gives the time of the last one: a session that waits without saying so
// looks like one with no news (decision 1546).
const NO_NEWS_MS = 60 * 60_000;

/** "draft PR 479", as a row names a cloud session's pull request. */
export const pullName = (pull: Pull) => `${pull.draft ? "draft PR" : "PR"} ${pull.number}`;

/** Why a row stops at Pushed, in a few words. */
export const UNREAD_WORDS = { missing: "gh is missing", "signed-out": "gh isn’t signed in", failed: "gh failed" };

/** What a cloud session's row says its repository shows, and for how long it has. */
function cloudStatus(s: CloudRow, now: number): Pick<SessionEntry, "ring" | "status" | "age" | "pushed"> {
  if (s.failed !== null) return { ring: "idle", status: `Can’t read ${cloudHost(s.repository)}` };
  if (!s.pushed) return { ring: "idle", status: "Opened on claude.ai", age: ageOf(Math.max(0, now - s.openedAt)) };
  const lines = s.pushed.ahead && { pushed: s.pushed.ahead };
  const ended = cloudEnded(s);
  if (ended && s.pull) {
    const pull = `PR ${s.pull.number}`;
    return ended.how === "merged"
      ? { ring: "done", status: `Merged · ${pull}`, ...lines }
      : { ring: "idle", status: `Closed · ${pull}`, ...lines };
  }
  const said = cloudSaid(s);
  if (said?.what === "asks") return { ring: "waiting", status: "Asks you", age: ageOf(Math.max(0, now - said.at)) };
  const commits = s.pushed.ahead ? ` · ${counted(s.pushed.ahead.commits, "commit")}` : "";
  if (said) return { ring: "done", status: `Done${s.pull ? ` · ${pullName(s.pull)}` : commits}`, ...lines };
  // On Azure DevOps the commits say it all, so a pull request that can't be read costs the row nothing.
  if (s.unread && cloudHost(s.repository) === "GitHub")
    return { ring: "idle", status: `Pushed · ${UNREAD_WORDS[s.unread.kind]}` };
  const since = Math.max(0, now - s.pushed.at);
  if (since > NO_NEWS_MS) return { ring: "idle", status: `Pushed · no news since ${clockTime(s.pushed.at, now)}` };
  return { ring: "idle", status: `Pushed${commits}`, age: ageOf(since) };
}

/**
 * The cloud sessions as rows of their own, newest first (decision 1546): what GitHub shows of each and since when,
 * and the repository and branch in the path's place.
 */
export function cloudRows(sessions: readonly CloudRow[], now: number): WorkspaceEntry[] {
  return sessions.map((s) => {
    const since = pushedSince(s).length;
    const entry: SessionEntry = {
      ...{ id: s.id, name: s.name, ...cloudStatus(s, now) },
      ...(s.home && { home: since > 0 ? `${since} pushed since` : clockTime(s.home.at, now) }),
      path: `cloud · ${s.repository.replace(/^.*\//, "")} @ ${s.branch.replace(/^claude\//, "")}`,
      project: "claude.ai",
      activeAt: Math.max(s.pushed?.at ?? s.openedAt, s.pull?.said?.at ?? 0, s.pull?.ended?.at ?? 0),
      cloud: true,
      ...(s.pushed && cloudEnded(s)?.how !== "merged" && { bringsHome: true }),
    };
    return { id: s.id, sessions: [entry], panes: [], dividers: [], focus: entry };
  });
}

/**
 * The rows on this computer, where the session each cloud session was brought home to stands under it: it says where
 * it is in place of the name they share. One that shares its workspace keeps its place there.
 */
export function underCloud(
  rows: readonly WorkspaceEntry[],
  cloud: readonly CloudRow[],
  sessions: readonly Pick<SessionInfo, "id" | "cwd">[],
): WorkspaceEntry[] {
  return rows.map((row) => {
    const [here, other] = row.sessions;
    // A plan's row is its newest phase, and the first one is the session that was brought home.
    const ids = here && [here, ...(here.earlierPhases ?? [])].map((s) => s.id);
    const from = cloud.find(({ home }) => {
      const local = home && sessions.find((s) => s.cwd === home.cwd);
      return local && ids?.includes(local.id);
    });
    if (!here || other || !from) return row;
    return { ...row, under: { row: from.id, name: here.name === from.name ? "On this computer" : here.name } };
  });
}

/**
 * The workspace the stage lays out in panes for the shown session (WS3): its row when it holds more than one session,
 * else null and the session shows alone. The pane holding the session shows it, as main is told to and may not have
 * answered yet. A coordinator's row in one pane needs no tabs over it: the sidebar lists its sessions. While that pane
 * is `maximized` (TL14) it is the only one, at the stage's full size.
 */
export function stageOf(
  rows: readonly WorkspaceEntry[],
  session: string | null,
  maximized: string | null = null,
): WorkspaceEntry | null {
  const row = rows.find((r) => r.sessions.some((s) => s.id === session));
  if (!row || row.sessions.length < 2 || (isLed(row) && row.panes.length === 1)) return null;
  const panes = row.panes.map((p) => {
    const shown = p.tabs.find((t) => t.id === session);
    return shown ? { ...p, active: shown } : p;
  });
  const max = panes.find((p) => p.id === maximized && p.active.id === session);
  if (max && panes.length > 1) return { ...row, panes: [{ ...max, x: 0, y: 0, w: 1, h: 1 }], dividers: [] };
  return { ...row, panes };
}

/** Whether a row is a coordinator's, which lists its sessions under it instead of sliding them out. */
export const isLed = (row: WorkspaceEntry): boolean => row.sessions[0]?.coordinator === true;

/** Each session in a row of its own, as the sidebar shows them until main's workspaces come. */
export function oneRowEach(entries: readonly SessionEntry[]): WorkspaceEntry[] {
  return entries.map((e) => ({
    id: `w${e.id}`,
    sessions: [e],
    panes: [{ id: `p${e.id}`, x: 0, y: 0, w: 1, h: 1, tabs: [e], active: e }],
    dividers: [],
    focus: e,
  }));
}

/**
 * The sidebar's rows with a plan's sessions as one (plan HO3a): each plan session named for the plan and saying which
 * phase it runs, and the row of the newest phase holding the earlier phases' sessions, which leave the list for the
 * Plan pane and History to reach.
 */
export function planRows(rows: readonly SessionEntry[], plans: ReadonlyMap<string, PlanView>): SessionEntry[] {
  const runs = new Map<string, { row: SessionEntry; phase: number }[]>();
  const named = rows.map((row) => {
    const plan = plans.get(row.id);
    if (!plan) return row;
    const of = plan.phases.length > 0 ? `/${plan.phases.length}` : "";
    const phased = { ...row, name: plan.title ?? row.name, status: `Phase ${plan.current}${of} · ${row.status}` };
    runs.set(plan.path, [...(runs.get(plan.path) ?? []), { row: phased, phase: plan.current }]);
    return phased;
  });
  const newest = new Map<string, SessionEntry>();
  for (const phases of runs.values()) {
    // Session ids count up as sessions start, so of a phase run twice the later id is the newer session.
    const newestFirst = [...phases].sort((a, b) => b.phase - a.phase || Number(b.row.id) - Number(a.row.id));
    const [last, ...earlier] = newestFirst.map((p) => p.row);
    if (last) newest.set(last.id, { ...last, earlierPhases: earlier });
  }
  return named.flatMap((row) => {
    if (!plans.has(row.id)) return [row];
    const last = newest.get(row.id);
    return last ? [last] : [];
  });
}
