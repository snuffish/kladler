// The window's rules that need no React: what follows a phase's end, what Mark done and Archive report, and what the
// view shown is called. Here, not in the entry module, so tests can import them.

import type { PullEnd } from "@moonvane/azure-devops/protocol";
import type { WorktreeEnd } from "../../main/coordinator/worktrees.js";
import type { PhaseNext } from "../../main/plans/handoffs.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { copyText } from "../../ui/components/ReportButton.js";
import { bridge } from "../bridge.js";
import { cliCommand } from "../cli-command.js";
import { errorText } from "../error-text.js";
import { isMac, modKey, type ShortcutScope } from "../keys.js";
import { endWords } from "../pulls/ended.js";
import type { SessionSnapshot, SessionViews } from "../session/session-views.js";
import type { Route, View } from "./route.js";
import { nameOf } from "./sessions.js";

/** What these need of the handoff sheet's state (main.tsx's useHandOff). */
type HandOff = { open: object | null; start: (id: string) => unknown; edit: (file: string) => unknown };

/** The `?` sheet's scope for the view behind it: its keys first. `pull`: a session shows a pull request's review. */
export function scopeOf(route: Route, pull: boolean, coordinator = false, surface = false): ShortcutScope {
  if (route.view === "needs-you") return "Needs you";
  if (route.view === "devops") return "DevOps";
  if (pull) return "Review";
  if (route.view === "pulls") return route.pulls.open ? "Review" : "PRs";
  if (route.view !== "session") return "Everywhere";
  if (route.session.over !== null) return "Review";
  if (coordinator) return "Coordinator";
  return surface ? "Surface" : "Session";
}

/**
 * Whether archiving `session` now would drop messages (`queued`, their ids) the user wasn't told about: they wait
 * only in this window, also while it is stopped, for when it starts again. Says so once for each, noted in `told`, so
 * archiving again goes through.
 */
export function warnsOfWaiting(
  session: SessionInfo,
  queued: readonly string[],
  told: Set<string>,
  notice: (text: string) => void,
): boolean {
  if (queued.every((id) => told.has(id))) return false;
  for (const id of queued) told.add(id);
  notice(`${nameOf(session)} has messages waiting for Claude. Archive it again to drop them.`);
  return true;
}

/** What became of an archived session's worktree, as a sentence after the first; "" for a session without one. */
function worktreeWords(end: WorktreeEnd | null): string {
  if (end === null) return "";
  if ("stays" in end) return ` Its worktree stays: ${end.stays}.`;
  return ` Its worktree is removed; its branch ${end.branch} stays.`;
}

/** Archive (⌘⌫): main ends the session and drops it from the list; the status bar says where it and its worktree went. */
export function archive(session: SessionInfo, notice: (text: string) => void): void {
  bridge()
    .archive(session.id)
    .then(
      (worktree) => {
        notice(
          `Archived ${nameOf(session)}.${worktreeWords(worktree)} History (${modKey(isMac(), "Y")}) can reopen it.`,
        );
      },
      (err: unknown) => notice(`Couldn't archive ${nameOf(session)}: ${errorText(err)}`),
    );
}

/**
 * Back to CLI (⇧⌘E): copies the command that goes on with the session's `conversation` in a terminal, then archives it
 * here, so the two never write to one conversation at once. Where something would be lost, the session stays as it is.
 */
export async function backToCli(
  session: SessionInfo,
  { conversation, queued }: { conversation: string | null; queued: readonly string[] },
  notice: (text: string) => void,
): Promise<void> {
  const name = nameOf(session);
  if (conversation === null) {
    notice(`${name} has no conversation to go on with in a terminal yet. Send it a message first.`);
    return;
  }
  if (queued.length > 0) {
    notice(`${name} has messages waiting for Claude. Send them now or wait for Claude before you go on in a terminal.`);
    return;
  }
  const command = cliCommand({ cwd: session.cwd, sessionId: conversation });
  const copied = await copyText(command, "Copied. Paste it in a terminal to go on there.", "the command");
  if (copied.failed) {
    notice(copied.text);
    return;
  }
  try {
    await bridge().archive(session.id, true);
    notice(`${copied.text} ${name} is archived here; History (${modKey(isMac(), "Y")}) can reopen it.`);
  } catch (err) {
    notice(`Copied, but couldn't archive ${name}: ${errorText(err)}. Archive it before you go on in the terminal.`);
  }
}

/** Archives a review whose pull request ended, and says why it went. */
export function archiveEnded(session: SessionInfo, end: PullEnd, notice: (text: string) => void): void {
  bridge()
    .archive(session.id)
    .then(
      () =>
        notice(
          `${nameOf(session)} ${endWords(end)}. Its review is archived; History (${modKey(isMac(), "Y")}) keeps it.`,
        ),
      (err: unknown) => notice(`Couldn't archive ${nameOf(session)}: ${errorText(err)}`),
    );
}

function afterFailed(
  next: Extract<PhaseNext, { step: "failed" }>,
  watching: boolean,
  handOff: HandOff,
  notice: (text: string) => void,
): void {
  // A handoff already written opens to start from when looking at the phase, rather than popping over another view.
  const file = watching && !handOff.open ? next.file : null;
  if (file) handOff.edit(file);
  notice(
    `Couldn't start the next phase on its own: ${next.error}.${file ? " Start it from the handoff sheet." : " The Phase done card can still write the handoff."}`,
  );
}

function startedBackgroundNotice(next: Extract<PhaseNext, { step: "started" }>): string {
  if (next.plan && next.phase !== undefined) return `${next.plan} started phase ${next.phase} in the background.`;
  if (next.plan) return `${next.plan} started the next phase in the background.`;
  if (next.phase !== undefined) return `Started phase ${next.phase} in the background.`;
  return "Started the next phase in the background.";
}

/**
 * What follows a phase's end (HO4b, PL14): Ask opens the handoff sheet for the session that ended it when looking at
 * it; on its own, the next phase's session shows only when already viewing that plan and otherwise starts in the
 * background without stealing focus; a failure goes to the status bar.
 */
export function afterPhase(
  next: PhaseNext,
  to: {
    views: Pick<SessionViews, "startedOnItsOwn">;
    handOff: HandOff;
    started: (id: string, message: string) => void;
    /** Sends the first message without switching views, when the user is looking elsewhere (PL14). */
    sendBackground: (id: string, message: string) => void;
    notice: (text: string) => void;
    /** Whether the user is currently looking at `sessionId`'s plan (defaults to true). */
    viewing?: (sessionId: string) => boolean;
  },
): void {
  const watching = to.viewing ? to.viewing(next.from) : true;
  if (next.step === "ask") {
    if (!watching) return;
    if (to.handOff.open)
      to.notice("A phase is done. Close the open handoff sheet, then write its handoff from its card.");
    else to.handOff.start(next.from);
    return;
  }
  if (next.step === "taken") {
    to.notice(
      `Phase ${next.phase} already runs in the session "${next.session}", so no new one started. The handoff is kept.`,
    );
    return;
  }
  if (next.step === "failed") {
    afterFailed(next, watching, to.handOff, to.notice);
    return;
  }
  to.views.startedOnItsOwn(next.id);
  if (watching) {
    to.started(next.id, next.message);
  } else {
    to.sendBackground(next.id, next.message);
    to.notice(startedBackgroundNotice(next));
  }
}

/**
 * Stop and Edit on the banner of a phase started on its own: Stop ends that session and keeps its handoff; Edit ends
 * it too and opens the handoff in the sheet, to change it and start again.
 */
export function stopOwn(
  id: string,
  edit: boolean,
  sessions: readonly SessionSnapshot[],
  handOff: HandOff,
  notice: (text: string) => void,
): void {
  const file = sessions.find((s) => s.info.id === id)?.info.handoff?.file;
  // Edit opens the sheet after the session ends, so a sheet already open would leave neither.
  if (edit && handOff.open) {
    notice("Close the open handoff sheet first, then Edit.");
    return;
  }
  bridge()
    .plan.stop(id)
    .then(
      () => {
        if (edit && file) handOff.edit(file);
        else notice(`Stopped the next phase. Its handoff stays${file ? ` in ${file}` : ""}.`);
      },
      (err: unknown) => notice(`Couldn't stop the session: ${errorText(err)}`),
    );
}

/** Mark done (⌘D) and Mark not done: the one the session isn't, so the same key undoes it. */
export function markDone(session: SessionInfo, notice: (text: string) => void): void {
  bridge()
    .markDone(session.id, !session.done)
    .catch((err: unknown) => notice(`Couldn't mark ${nameOf(session)}: ${errorText(err)}`));
}

/** The window's views, by the name feedback knows them by. */
const VIEW_NAMES: Record<View, string> = {
  session: "Session",
  home: "Home",
  "needs-you": "Needs you",
  pulls: "Pull requests",
  devops: "DevOps",
  history: "History",
  cloud: "Cloud session",
  settings: "Settings",
  tour: "Tour",
};

/** What the route shows of a session: its chat, what stands over it, or a coordinator's page. */
function partOf({ over, page }: Route["session"]): string {
  if (over !== null) return over === "review" ? "Review" : "Pull request";
  return page.tab === "Conversation" ? "Session" : page.tab;
}

/** Where the window is, for feedback: the view's name, or what shows of a session, and which. */
export const viewName = (route: Route, shown: SessionInfo | undefined): string =>
  shown ? `${partOf(route.session)} · ${nameOf(shown)}` : VIEW_NAMES[route.view];
