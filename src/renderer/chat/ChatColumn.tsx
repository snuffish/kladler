import type { Card } from "@moonvane/core/protocol";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { HandoffLink } from "../../main/plans/handoffs.js";
import type { PhaseDone } from "../../main/plans/phase-checks.js";
import type { PlanView } from "../../main/plans/plans.js";
import { bridge } from "../bridge.js";
import { FollowCard, type FollowSource, followKey, useFollow } from "../devops/FollowCard.js";
import { AskPhase } from "../handoff/AskPhase.js";
import { HandoffBanner } from "../handoff/HandoffBanner.js";
import { PhaseDoneCard, usePhaseDone } from "../handoff/PhaseDoneCard.js";
import { PlanPausedCard } from "../handoff/PlanPausedCard.js";
import type { ChatSlotProps } from "../session/types.js";
import { uncoverChat } from "../window/maximize.js";
import { useArrival } from "./arrival.js";
import { ChatLog, type ChatLogProps } from "./ChatLog.js";
import { Composer } from "./Composer.js";
import { type EmptyActions, EmptyMore, EmptySky, useSessionFolder } from "./EmptySession.js";
import { withFiles } from "./files.js";
import { FileLinkContext, type OpenFileHandler } from "./Markdown.js";
import { NoteLayer } from "./NoteLayer.js";
import { gistOf } from "./notes.js";
import { Subagents } from "./Subagents.js";
import { subagentCalls } from "./turn-steps.js";
import { SurfaceTitles, surfaceTitles } from "./UserMessage.js";
import { useFiles } from "./use-files.js";
import { useNotes } from "./use-notes.js";
import { WaitingBand } from "./WaitingBand.js";
import { waitsFor } from "./waiting.js";

/** Tells since when each of the session's cards waits, and which are answered in Needs you and still held there. */
export type WatchWaits = (fn: (since: ReadonlyMap<string, number>, held: ReadonlySet<string>) => void) => () => void;

const NO_WAITS = { since: new Map<string, number>(), held: new Set<string>() };

/** Where a file attached to a message is: only the preload can ask Electron. */
const pathOnDisk = (file: File) => bridge().filePath(file);

/** What your side of a turn that waits on you says; null while nothing waits. */
function waitOf(props: ChatSlotProps, since: number | undefined) {
  if (!props.busy || props.working) return null;
  const [card] = props.cards;
  return { since, what: waitsFor(card), proposal: card?.kind === "proposal" ? card : null };
}

/**
 * Whether the message box is one line, for the room of what stands over it. Not under a proposal: with no Deny on it,
 * that box is where you say what you want instead. Nor under a coordinator's own question, for the same reason.
 */
function isOneLine(card: Card | undefined, after: string, missed: boolean): boolean {
  const isIts = card?.kind === "proposal" || (card?.kind === "question" && card.coordinator);
  return card ? !isIts : after !== "" || missed;
}

/** What the band shows once no card waits, for its `childId`; empty for nothing. */
function afterCards(
  phase: PhaseDone | null,
  plan: PlanView | null | undefined,
  busy: boolean,
  working: boolean,
  following: ReturnType<typeof useFollow>,
): string {
  if (phase) return `phase ${phase.phase}`;
  if (plan?.paused && !busy && !working) return `paused ${plan.paused.phase} ${plan.paused.nextPhase}`;
  return following ? followKey(following.offer) : "";
}

/** What stands there once no phase is done: a paused plan, else work items, else what the cloud pushed since. */
function lastInBand(
  { busy, working, fromCloud, plan, onContinuePaused, onLeavePaused }: ChatColumnProps,
  after: string,
  following: ReturnType<typeof useFollow>,
): { key: string; card: ReactNode } {
  if (plan?.paused && !busy && !working && onContinuePaused && onLeavePaused) {
    return {
      key: after,
      card: (
        <PlanPausedCard
          title={plan.title}
          file={plan.file}
          paused={plan.paused}
          onContinue={onContinuePaused}
          onLeavePaused={onLeavePaused}
        />
      ),
    };
  }
  if (following) return { key: after, card: <FollowCard following={following} /> };
  // Under a turn that runs the worktree stays as it is.
  return busy || working || after || !fromCloud ? { key: after, card: null } : fromCloud;
}

export type ChatColumnProps = ChatSlotProps &
  Pick<
    ChatLogProps,
    "rest" | "did" | "lookAt" | "land" | "onLanded" | "under" | "archiving" | "onKeep" | "asks" | "ended"
  > & {
    onReview: () => void;
    /** What the chat shows and offers while it has no messages. */
    empty: EmptyActions;
    /** The empty message box's words, where they aren't Claude's. */
    placeholder?: string | undefined;
    /** The plan this session runs a phase of, when it runs one. */
    plan?: PlanView | null;
    handoff: HandoffLink | undefined;
    onOpenHandoff: () => void;
    /** Asks a fork of the session that wrote the handoff one question (HO3c). */
    askPhase: (question: string) => Promise<string>;
    /** Main's checks of the session's phases, for its Phase done card (HO2c); returns an unsubscribe. */
    watchPhases: (fn: (done: PhaseDone | null) => void) => () => void;
    /** When each of the session's cards started to wait, by card id, now and on each change; returns an unsubscribe. */
    watchWaits: WatchWaits;
    /** What to do to the session's work item when its pull request opens or is merged (plan DO16). */
    follow: FollowSource;
    /** What a cloud session pushed after it was brought home to this one, and a name for it; null for nothing. */
    fromCloud?: { key: string; card: ReactNode } | null;
    /** The Phase done card's Write the handoff: the handoff sheet, as Hand off (⇧⌘H) opens it. */
    onWriteHandoff: () => void;
    /** Continues a relaunch-paused plan by writing the handoff and starting the next phase (PL4). */
    onContinuePaused?: () => Promise<void>;
    /** Dismisses the relaunch-paused prompt for this launch (PL4). */
    onLeavePaused?: () => Promise<void>;
    /** The Phase done card's Review the changes, once the plan is done: the branch in the Review tab. */
    onReviewPlan: () => void;
    /** Called when dismissing a finished plan's Phase done card, so a failed-tests Needs you entry clears (PL8). */
    onClosePlanDone?: () => void;
    /** Started on its own at a phase's end (HO4b): the strip offers Stop and Edit. */
    onItsOwn: boolean;
    /** Stop, or with `edit` Edit, on that strip. */
    onStop: (edit: boolean) => void;
    /** Optional session id for opening `path:line` links in Antigravity (otherwise read from `[data-session]`). */
    sessionId?: string;
    /** Optional override for opening a `path:line` link in Antigravity (for tests). */
    onOpenFile?: (path: string, line: number | null) => Promise<void> | void;
  };

/** How often you came to the chat to write in it, as with Needs you's Answer: the message box then takes the focus. */
function useArrivals({ land, onLanded, live, starting }: ChatColumnProps): number {
  const [arrivals, setArrivals] = useState(0);
  const landed = () => onLanded?.();
  const arrive = () => {
    let off = false;
    // What covers the chat goes at once, which React only does between two draws.
    queueMicrotask(() => {
      if (off) return;
      uncoverChat();
      setArrivals((n) => n + 1);
      landed();
    });
    return () => {
      off = true;
    };
  };
  useArrival(land === "message", live && !starting, arrive, landed);
  return arrivals;
}

/**
 * MoonVane's chat column inside vc's session view (plan 0d4c2c2): the conversation with its
 * cards, the subagents and the message box. vc still owns the session's state and hands it in.
 */
export function ChatColumn(props: ChatColumnProps) {
  const { busy, messages, stop, handoff, sessionId, onOpenFile, watchWaits } = props;
  const titles = useMemo(() => surfaceTitles(messages), [messages]);
  const agentCalls = useMemo(() => subagentCalls(messages), [messages]);
  const [waits, setWaits] = useState<{ since: ReadonlyMap<string, number>; held: ReadonlySet<string> }>(NO_WAITS);
  useEffect(() => watchWaits((since, held) => setWaits({ since, held })), [watchWaits]);
  const { phase, putAway } = usePhaseDone(props.watchPhases);
  const following = useFollow(props.follow);
  const after = afterCards(phase, props.plan, busy, props.working, following);
  const last = lastInBand(props, after, following);
  const [oldest] = props.cards;
  const since = oldest && waits.since.get(oldest.id);
  // Remounting the turn for each Ask phase N starts it on an empty question.
  const [asking, setAsking] = useState<number | null>(null);
  const [stageSession, setStageSession] = useState<string | null>(null);
  // How many messages went straight in: one that waits in the queue goes in by itself, whatever you are reading then.
  const [sent, setSent] = useState(0);
  const held = oldest !== undefined && waits.held.has(oldest.id);
  const counted = (go: ChatSlotProps["send"]) => (text: string) => {
    if (!busy) setSent((n) => n + 1);
    if (held) go(text, true);
    else go(text);
  };
  const send = counted(props.send);
  const noted = useNotes(props, { send, sendBeside: counted(props.sendBeside) });
  const files = useFiles(props, pathOnDisk);
  const [missed, setMissed] = useState(false);
  const isEmpty = messages.length === 0 && !props.working;
  const folder = useSessionFolder(props.empty.read, isEmpty && (props.live || props.stopped), props.visible);
  // A starter goes on in the message box, so each one moves the focus there.
  const [startersUsed, setStartersUsed] = useState(0);
  const arrivals = useArrivals(props);
  const columnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    columnRef.current?.setAttribute("data-opened", "");
    const id = columnRef.current?.closest<HTMLElement>("[data-session]")?.dataset.session ?? null;
    setStageSession(id);
  }, []);

  const resolvedSession = sessionId ?? stageSession;
  const handleOpenFile = useMemo<OpenFileHandler | undefined>(() => {
    if (onOpenFile) return onOpenFile;
    if (resolvedSession && typeof window !== "undefined" && typeof bridge()?.review?.open === "function") {
      return (path, line) => bridge().review.open(resolvedSession, path, line);
    }
    return undefined;
  }, [onOpenFile, resolvedSession]);

  const holdingPhase = props.plan?.holdingHandoff === "queued" ? props.plan.current : null;

  return (
    <div ref={columnRef} className="kd-column" data-empty={isEmpty || undefined} data-waiting={oldest ? "" : undefined}>
      {handoff && (
        <HandoffBanner
          link={handoff}
          now={Date.now()}
          onOpen={props.onOpenHandoff}
          onAsk={() => setAsking((n) => (n ?? 0) + 1)}
          {...(props.onItsOwn ? { onStop: () => props.onStop(false), onEdit: () => props.onStop(true) } : {})}
        />
      )}
      {isEmpty && <EmptySky cwd={props.empty.cwd} folder={folder.state} draft={props.draft} loaded={props.loaded} />}
      <FileLinkContext.Provider value={handleOpenFile}>
        <SurfaceTitles.Provider value={titles}>
          <Subagents slot={props.subagents} cards={props.cards} calls={agentCalls}>
            <ChatLog
              messages={messages}
              busy={busy}
              working={props.working}
              sent={sent}
              onStop={stop}
              onMissed={setMissed}
              onRewind={props.rewind}
              waiting={waitOf(props, since)}
              rest={props.rest}
              did={props.did}
              lookAt={props.lookAt}
              land={props.land}
              onLanded={props.onLanded}
              under={props.under}
              archiving={props.archiving}
              onKeep={props.onKeep}
              asks={props.asks === true}
              ended={props.ended}
              cards={props.inlineSurfaces}
              holds={noted.writing !== null}
              over={<NoteLayer noted={noted} />}
              asked={
                handoff &&
                asking !== null && (
                  <AskPhase
                    key={asking}
                    phase={handoff.phase}
                    ask={props.askPhase}
                    add={send}
                    onClose={() => setAsking(null)}
                  />
                )
              }
            />
          </Subagents>
        </SurfaceTitles.Provider>
      </FileLinkContext.Provider>
      <WaitingBand
        cards={props.cards}
        since={since}
        answer={props.answer}
        onReview={props.onReview}
        keys={props.visible}
        held={held}
        childId={last.key}
        inPlan={Boolean(props.plan)}
        onHandOff={(id) => {
          props.answer(id, { compact: false });
          props.onWriteHandoff();
        }}
      >
        {phase ? (
          <PhaseDoneCard
            done={phase}
            now={Date.now()}
            onWrite={props.onWriteHandoff}
            onReview={props.onReviewPlan}
            onKeep={() => {
              putAway();
              if (phase.plan !== null) props.onClosePlanDone?.();
            }}
            onCompact={() => {
              putAway();
              send("/compact");
            }}
          />
        ) : (
          last.card
        )}
      </WaitingBand>
      <HoldNotice phase={holdingPhase} />
      <Composer
        oneLine={isOneLine(oldest, after, missed)}
        value={props.draft}
        onChange={props.setDraft}
        onSend={(words) => noted.sendWith(withFiles(words, files.take()))}
        onEscape={() => {
          if (props.onKeep) props.onKeep();
          else if (busy) stop();
          return busy || props.onKeep !== undefined;
        }}
        disabled={!props.live}
        placeholder={props.placeholder}
        errors={[...props.errors, ...files.problems]}
        queued={props.queued.map((q) => ({ id: q.id, text: gistOf(q.text) }))}
        holdingPhase={holdingPhase}
        onSendNow={props.sendQueuedNow}
        onDelete={props.deleteQueued}
        commands={props.commands}
        history={props.history}
        attachments={props.attachments}
        onAttach={props.attach}
        onRemoveAttachment={props.removeAttachment}
        onReplaceAttachment={props.replaceAttachment}
        notes={noted}
        files={files}
        focusSignal={props.focusSignal + startersUsed + noted.done + arrivals}
      />
      {isEmpty && (
        <EmptyMore
          folder={folder.state}
          error={folder.error}
          onStarter={(text) => {
            props.setDraft(text);
            setStartersUsed((n) => n + 1);
          }}
          onReview={props.empty.onReview}
          onContinue={props.empty.onContinue}
        />
      )}
    </div>
  );
}

function HoldNotice({ phase }: { phase: number | null }) {
  if (phase === null) return null;
  return (
    <div className="kd-plan-hold-notice" role="status">
      <strong>Holding Phase {phase} handoff</strong> until your queued message is answered, so its decision goes into
      the handoff.
    </div>
  );
}
