import type { PastDecision, PastSession } from "../../shared/ipc.js";
import { shortPath } from "../window/sessions.js";
import type { HistoryRow } from "./HistoryView.js";

/**
 * What History lists: past sessions with their screens and decision records (All), only the sessions, only the screens,
 * only the decisions, what the last shown session's repository has of all three, the sessions
 * whose worktree is still there, or the archived sessions.
 */
export type Scope = "all" | "sessions" | "plans" | "screens" | "decisions" | "project" | "kept" | "archived";

/** Where you are in History: the filter, what you search for, and the row picked last, by its key. */
export type HistoryAt = {
  scope: Scope;
  query: string;
  picked: string | null;
  /** Counts what was picked elsewhere to show here, so an open History starts over on each. */
  asked: number;
};
export const HISTORY_START: HistoryAt = { scope: "all", query: "", picked: null, asked: 0 };

/** A row's key: its session, and the screen or decision record it is. */
export const rowKey = ({
  session,
  screen,
  decision,
  plan,
}: Pick<HistoryRow, "screen" | "decision" | "plan"> & { session: Pick<PastSession, "sessionId"> }) =>
  `${session.sessionId} ${screen?.file ?? ""} ${decision ? `${decision.id} ${decision.topic}` : ""} ${plan ? `${plan.plan.path} ${plan.phase?.number ?? "plan"}${plan.handoff ? " handoff" : ""}` : ""}`;

/** Under Decisions with `decision` picked. */
export const atDecision = (decision: PastDecision, { asked }: HistoryAt): HistoryAt => ({
  scope: "decisions",
  query: "",
  picked: rowKey({ session: decision, decision }),
  asked: asked + 1,
});

/** The folder a past session ran in; a review's is a clone's worktree, so its pull request's branch instead. */
export const placeOf = ({ review, cwd }: PastSession) => (review ? review.where : shortPath(cwd));
