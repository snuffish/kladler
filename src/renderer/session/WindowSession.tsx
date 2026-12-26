// A session's view as the window fills it: its chat, or a coordinator's with its overview on the stage, what they read
// from main, and what they ask of the window. Loaded with the first session that is shown (SessionBoxes.tsx).

import { memo, type RefObject, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { PlanView } from "../../main/plans/plans.js";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { cardsOf, pushedSince, type Waiting } from "../../shared/cards.js";
import { bridge } from "../bridge.js";
import type { ChatColumnProps, WatchWaits } from "../chat/ChatColumn.js";
import type { EmptyActions } from "../chat/EmptySession.js";
import { CoordinatorChat, type Decisions } from "../coordinator/CoordinatorChat.js";
import { CoordinatorOverview } from "../coordinator/Overview.js";
import { Queued } from "../coordinator/Queued.js";
import type { FollowSource } from "../devops/FollowCard.js";
import { lazyView } from "../lazy-view.js";
import type { ReviewAsk } from "../review/ReviewView.js";
import { chatOf, type Go, type Land, reviewOf } from "../window/route.js";
import { Starting } from "../window/Starting.js";
import { nameOf } from "../window/sessions.js";
import { ArchiveAsk } from "./ArchiveAsk.js";
import { infoOf, SessionChat } from "./SessionChat.js";
import { SessionView } from "./SessionView.js";
import type { SessionViews } from "./session-views.js";

const FromCloud = lazyView(async () => (await import("../cloud/FromCloud.js")).FromCloud);

/** What a session's view asks of the window. */
export interface SessionActs {
  /** Goes on with a past session, by its Claude Code id, from an empty one; rejects with why it couldn't. */
  goOnWith: (past: string) => Promise<void>;
  /** Opens a handoff's file to read (HO1d). */
  openHandoff: (file: string) => void;
  /** Writes session `id`'s handoff, at a phase's end (HO2c). */
  writeHandoff: (id: string) => void;
  /** Continues a relaunch-paused plan from session `id` in one press (PL4). */
  continuePaused: (id: string) => Promise<void>;
  /** Acknowledges a finished plan's Needs you entry when the user closes or reviews it in place (PL8). */
  acknowledgePlan: (id: string) => void;
  /** Stops the phase session `id` started on its own; with `edit`, opens its handoff to change it. */
  stopOwn: (id: string, edit: boolean) => void;
  /** Starts a session in `cwd` with `message`, which has it show a surface again. */
  reopenSurface: (cwd: string, message: string) => Promise<void>;
  /** Archives session `id`, as ⌘⌫ does. */
  archive: (id: string) => void;
  /** Archives it without a question: you answered that in its chat. */
  archiveNow: (id: string) => void;
  go: Go;
  /** The view did what it was to do once it had drawn. */
  landed: () => void;
}

const watchQueue = (fn: (waiting: readonly Waiting[]) => void) =>
  bridge().needsYou.onQueue((waiting) => fn(cardsOf(waiting)));
const decided: Decisions = {
  watch: (fn, onError) => bridge().decided(fn, onError),
  takeBack: (decision, turn) => bridge().takeBack(decision, turn),
};

/** What session `id`'s view is handed, made once for its life: the chat subscribes to some of it, and links to others. */
function linksOf(id: string, cwd: string, acts: RefObject<SessionActs>) {
  const review = (ask: ReviewAsk) => acts.current.go(reviewOf(id, ask));
  const watchWaits: WatchWaits = (fn) =>
    bridge().needsYou.onQueue((waiting, sending) => {
      const own = (cards: readonly Waiting[]) => cards.filter((w) => w.sessionId === id);
      fn(new Map(own(cardsOf(waiting)).map((w) => [w.card.id, w.since])), new Set(own(sending).map((w) => w.card.id)));
    });
  const follow: FollowSource = {
    watch: (fn) => bridge().follows.onChange((offers) => fn(offers.find((o) => o.sessions.includes(id)) ?? null)),
    link: (item, pull) => bridge().items.link(item, pull),
    move: (item, move) => bridge().items.move(item, move),
    answer: (answer) => bridge().follows.answer(answer),
  };
  const empty: EmptyActions = {
    cwd,
    read: () => bridge().folderOf(id),
    onReview: () => review("uncommitted"),
    onContinue: (past) => acts.current.goOnWith(past),
  };
  const chat = {
    onReview: () => review("turn"),
    onReviewPlan: () => {
      acts.current.acknowledgePlan(id);
      review("branch");
    },
    onClosePlanDone: () => acts.current.acknowledgePlan(id),
    empty,
    watchPhases: (fn) => bridge().plan.onPhaseDone(id, fn),
    watchWaits,
    follow,
    onLanded: () => acts.current.landed(),
    onStop: (edit) => acts.current.stopOwn(id, edit),
    onWriteHandoff: () => acts.current.writeHandoff(id),
    onContinuePaused: () => acts.current.continuePaused(id),
    onLeavePaused: () => bridge().plan.leavePaused(id),
  } satisfies Partial<ChatColumnProps>;
  const coordinator = {
    watchQueue,
    decided,
    onOpen: (session: string) => acts.current.go({ view: "session", id: session }),
    onNeedsYou: () => acts.current.go({ view: "needs-you" }),
    onReply: (session: string) => acts.current.go(chatOf(session, "message")),
    onRaise: () => bridge().raiseForToday(),
    onDraft: (draft: string) => acts.current.go({ view: "session", id, page: { tab: "Rules", draft } }),
    onLanding: () => acts.current.go({ view: "session", id, page: { tab: "Landing" } }),
  };
  return {
    chat,
    coordinator,
    /** A mockup's Review changes gives the file. */
    onReview: (path?: string) => review(path === undefined ? "turn" : { path }),
    onReopenSurface: (message: string) => acts.current.reopenSurface(cwd, message),
    retry: () => bridge().restart(id),
    onArchive: () => acts.current.archive(id),
    onArchiveNow: () => acts.current.archiveNow(id),
  };
}

/** The cloud session that was brought home to `cwd` and has pushed since; null while there is none. */
function usePushedSince(cwd: string): CloudRow | null {
  const [row, setRow] = useState<CloudRow | null>(null);
  useEffect(
    () =>
      bridge().cloud.on((rows) => setRow(rows.find((r) => r.home?.cwd === cwd && pushedSince(r).length > 0) ?? null)),
    [cwd],
  );
  return row;
}

/** Its props stay the same while only the window changes, which then doesn't draw every chat that was opened. */
export const WindowSession = memo(function WindowSession(props: {
  views: SessionViews;
  info: SessionInfo;
  /** The window's keys act on this session. */
  visible: boolean;
  acts: RefObject<SessionActs>;
  /** What to do once it has drawn; null in a view that isn't the shown one. */
  land: Land | null;
}) {
  const { views, info, visible, acts, land } = props;
  const { id, cwd, handoff } = info;
  const links = useMemo(() => linksOf(id, cwd, acts), [id, cwd, acts]);
  const [plan, setPlan] = useState<PlanView | null>(null);
  useEffect(() => bridge().plan.watch(id, setPlan), [id]);
  const since = usePushedSince(cwd);
  const archiving = useSyncExternalStore(views.subscribe, () => views.archivingOf(id));
  return (
    <SessionView
      sessionId={id}
      client={views.client(id)}
      visible={visible}
      cwd={cwd}
      onReview={links.onReview}
      onReopenSurface={links.onReopenSurface}
      starting={(slot) => (
        <Queued views={views} id={id} retry={links.retry}>
          <Starting {...slot} name={nameOf(info)} retry={links.retry} />
        </Queued>
      )}
      chat={(slot) => {
        const chat: ChatColumnProps = {
          ...slot,
          ...links.chat,
          plan,
          land,
          placeholder: info.coordinator && "Write to the coordinator",
          handoff,
          onOpenHandoff: () => handoff && acts.current.openHandoff(handoff.file),
          askPhase: (question) =>
            handoff
              ? bridge().handoff.ask(handoff.from, question)
              : Promise.reject(new Error("This session has no handoff")),
          onItsOwn: views.isOnItsOwn(id),
          archiving: archiving && (
            <ArchiveAsk
              what={archiving}
              onTo={(to) => views.setArchiving(id, to)}
              info={info}
              busy={slot.busy}
              queued={slot.queued.length}
              agents={slot.subagents.list.some((a) => a.status === "running")}
              failed={infoOf(slot.messages.findLast((m) => infoOf(m) !== undefined))?.end === "error"}
              keys={visible}
              onArchive={archiving === "asks" ? links.onArchiveNow : links.onArchive}
            />
          ),
          fromCloud: since && {
            key: `cloud ${since.id} ${since.pushed?.sha}`,
            card: (
              <Suspense fallback={null}>
                <FromCloud session={since} here={id} onShow={() => acts.current.go({ view: "cloud", id: since.id })} />
              </Suspense>
            ),
          },
          onKeep: archiving === "asks" ? () => views.setArchiving(id) : undefined,
        };
        return info.coordinator ? (
          <CoordinatorChat {...chat} {...links.coordinator} views={views} id={id} drafts={views.ruleDrafts} />
        ) : (
          <SessionChat {...chat} views={views} id={id} onArchive={links.onArchive} />
        );
      }}
      stage={
        info.coordinator &&
        ((tools) => <CoordinatorOverview views={views} id={id} tools={tools} onOpen={links.coordinator.onOpen} />)
      }
    />
  );
});
