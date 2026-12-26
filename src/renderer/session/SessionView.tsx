// One session's view: its chat, the stage beside it and its starting state over both, all of one SessionClient.

import type { ImageInput, StartAnswer } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { bridge } from "../bridge.js";
import { splitFiles } from "../chat/files.js";
import { useAttachments } from "../chat/images.js";
import { splitNotes } from "../chat/notes.js";
import { saidBy } from "../chat/said.js";
import { type SurfaceLinks, SurfaceLinksContext } from "../chat/surface-links.js";
import { parseSurfaceChatMessage } from "../chat/UserMessage.js";
import { errorText } from "../error-text.js";
import { FindInPage } from "../find/FindInPage.js";
import { Finding } from "../find/unfold.js";
import { isMac, windowKey } from "../keys.js";
import { type PanelRange, shareOfParent, usePanelSize, useWidth } from "../panel-size.js";
import { questionOf } from "../review/question.js";
import { type SurfaceWorkers, SurfaceWorkersContext } from "../surface/SectionWorker.js";
import { SourceReviewContext } from "../surface/source-review-context.js";
import { dispatchSurfaceCommand, onSurfaceCommand, type SurfaceCommand } from "../surface/surface-commands.js";
import { uncoverChat, useCoversChat } from "../window/maximize.js";
import { holdsCode, useLeavesFocus } from "./held-surfaces.js";
import { InlineSurfaceList, StageTools, SurfaceStage } from "./SurfaceStage.js";
import { bashCommand, type SessionClient } from "./session-client.js";
import { useSourceReview } from "./source-review.js";
import type { SurfaceStoreSnapshot } from "./surface-store.js";
import type { ChatSlot, StageSlot, StartingSlot } from "./types.js";
import { useUnsent } from "./unsent.js";
import "./surface-stage.css";

function extractText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" ? p.content : ""))
    .join("")
    .trim();
}

const imagesOf = (m: UIMessage): ImageInput[] =>
  m.parts.flatMap((p) =>
    p.type === "image" && p.source.type === "data" ? [{ mimeType: p.source.mimeType, data: p.source.value }] : [],
  );

function formatContextLine(client: SessionClient): string {
  const ctx = client.getSnapshot().state.context;
  if (!ctx) return "";
  if (ctx.forkOf) return `${ctx.cwd} · fork of ${ctx.forkOf.slice(0, 8)}`;
  if (ctx.sessionId) return `${ctx.cwd} · session ${ctx.sessionId.slice(0, 8)}`;
  return `${ctx.cwd} · new session`;
}

function handleSessionSurfaceCommand(
  cmd: SurfaceCommand,
  client: SessionClient,
  setStageHidden: (update: boolean | ((prev: boolean) => boolean)) => void,
  toggleMaximized: () => void,
): void {
  if (cmd.kind === "toggle-stage") {
    setStageHidden((prev) => !prev);
  } else if (cmd.kind === "maximize-stage") {
    toggleMaximized();
  } else if (cmd.kind === "show-stage") {
    setStageHidden(false);
  } else if (cmd.kind === "show-surface") {
    client.surfaces.select(cmd.id);
    setStageHidden(false);
  } else if (cmd.kind === "next-surface") {
    const snap = client.surfaces.getSnapshot();
    if (snap.stage.length === 0) return;
    const idx = snap.stage.findIndex((s) => s.id === snap.activeId);
    const next = snap.stage[(idx + 1) % snap.stage.length];
    if (next) client.surfaces.select(next.id);
    setStageHidden(false);
  } else if (cmd.kind === "pin") {
    const { activeId } = client.surfaces.getSnapshot();
    if (!activeId) return;
    client.surfaces.pin(activeId);
    setStageHidden(false);
  } else if (cmd.kind === "unpin") {
    const { activePinnedId } = client.surfaces.getSnapshot();
    if (!activePinnedId) return;
    client.surfaces.unpin(activePinnedId);
    setStageHidden(false);
  }
}

/**
 * The stage's share of a session `width` pixels wide, in percent (DESIGN.md › Divider): it keeps 300px, and the chat
 * beside it 280px and the 8px between them. Without a width, while it isn't shown, only the shares count.
 */
function stageRange(width: number): PanelRange {
  const share = (px: number) => (width === 0 ? 0 : (px / width) * 100);
  return { usual: 46, min: Math.max(28, share(300)), max: Math.min(75, 100 - share(280 + 8)) };
}

/**
 * A click or reply on a surface is DSL the user never wrote, and a question from Review would go out again without the
 * lines it is about.
 */
const writtenElsewhere = (said: string) => parseSurfaceChatMessage(said) !== null || questionOf(said).about !== null;

/** Puts a `!` command the session refused back in the message box. */
function useRefused(client: SessionClient, refused: string | null, draft: string, setDraft: (text: string) => void) {
  useEffect(() => {
    if (refused === null) return;
    const command = client.takeRefused(draft === "");
    if (command !== null) setDraft(`! ${command}`);
  }, [client, refused, draft, setDraft]);
}

function stageOf(stage: StageSlot | undefined, snap: SurfaceStoreSnapshot, hidden: boolean) {
  const hasStageContent =
    stage !== undefined || snap.stage.length > 0 || snap.pinned.length > 0 || snap.streaming !== null;
  const showStage = hasStageContent && !hidden;
  // A drawing with code would start over if its frame left the page, so a hidden stage that has one stays, unseen.
  const stageInPage = showStage || [...snap.stage, ...snap.pinned].some(holdsCode);
  return { hasStageContent, showStage, stageInPage };
}

export function SessionView({
  sessionId,
  client,
  chat,
  starting,
  visible,
  onReview,
  cwd,
  onReopenSurface,
  stage,
}: {
  sessionId: string;
  client: SessionClient;
  chat: ChatSlot;
  starting: StartingSlot;
  /** The window's keys act on this session: it isn't behind another view, nor in a quiet pane. */
  visible: boolean;
  onReview: (path?: string) => void;
  /** The session's folder as main lists it: the session's own word for it has symlinks resolved, and main refuses that. */
  cwd?: string;
  onReopenSurface?: (message: string) => Promise<void>;
  /** What the stage shows instead of surfaces, for a session that has none. */
  stage?: StageSlot | undefined;
}) {
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const surfaceSnap = useSyncExternalStore(client.surfaces.subscribe, client.surfaces.getSnapshot);
  const [draft, setDraft] = useState("");
  useRefused(client, snap.state.refused, draft, setDraft);
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachments = useAttachments(setAttachError);
  useUnsent(client, snap, [draft, setDraft], attachments);
  const [stageHidden, setStageHidden] = useState(false);
  const [stageMaximized, setStageMaximized] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const stageSize = usePanelSize("stage", stageRange(useWidth(containerRef)));
  const stagePaneRef = useRef<HTMLDivElement>(null);
  const [finding, setFinding] = useState(false);

  const { hasStageContent, showStage, stageInPage } = stageOf(stage, surfaceSnap, stageHidden);
  // Over the chat, which stays mounted: a half-written message is still there on Restore.
  const maximized = showStage && stageMaximized;
  const toggleMaximized = useCallback(() => setStageMaximized((prev) => !prev), []);
  useCoversChat(maximized && visible, stagePaneRef, toggleMaximized);
  useLeavesFocus(stagePaneRef, !showStage);

  // A stage that closes or hides gives the chat back, and comes back beside it.
  useEffect(() => {
    if (!showStage) setStageMaximized(false);
  }, [showStage]);

  useEffect(() => {
    if (surfaceSnap.waitingCount > 0 || surfaceSnap.streaming !== null) setStageHidden(false);
  }, [surfaceSnap.waitingCount, surfaceSnap.streaming]);

  useEffect(
    () =>
      onSurfaceCommand(sessionId, (cmd) => handleSessionSurfaceCommand(cmd, client, setStageHidden, toggleMaximized)),
    [sessionId, client, toggleMaximized],
  );

  // Focus composer on Mod+L and interrupt on Mod+. when this session view is visible.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || sheetOpen()) return;
      const key = windowKey(e, isMac());
      if (key === "l") {
        e.preventDefault();
        uncoverChat();
        setFocusSignal((n) => n + 1);
      } else if (key === "." && snap.state.busy) {
        e.preventDefault();
        client.send({ type: "interrupt" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, snap.state.busy, client]);

  const history = useMemo(() => {
    const out: string[] = [];
    for (const m of snap.messages) {
      if (m.role !== "user" || saidBy(m)) continue;
      const said = extractText(m);
      if (writtenElsewhere(said)) continue;
      const text = splitFiles(splitNotes(said).words).words;
      if (!text) continue;
      if (out[out.length - 1] !== text) out.push(text);
    }
    return out;
  }, [snap.messages]);

  const live = snap.state.connected && !snap.state.stopped;
  const working = snap.state.busy && snap.state.cards.length === 0 && surfaceSnap.waitingCount === 0;

  const sendChat = useCallback(
    (text: string, images: ImageInput[], answered: boolean) => {
      setAttachError(null);
      // A proposal has no Deny: what you write instead turns it down, and goes in once its turn has stopped. The same for
      // a coordinator's own question, which holds its turn open, unless your answer to it is on its way.
      const [card] = client.getSnapshot().state.cards;
      const instead =
        card?.kind === "proposal"
          ? !card.starting
          : card?.kind === "question" && card.coordinator === true && !answered;
      client.sendChat(text, images, instead);
      if (instead) client.send({ type: "interrupt" });
    },
    [client],
  );

  const sendMessage = useCallback(
    (text: string, answered = false) => {
      setAttachError(null);
      const command = bashCommand(text);
      if (command !== null && attachments.attachments.length === 0) {
        if (command) {
          client.send({ type: "bash", command });
          setDraft("");
        }
        return;
      }
      sendChat(
        text,
        attachments.take().map((a) => ({ mimeType: a.mimeType, data: a.data })),
        answered,
      );
      setDraft("");
    },
    [attachments, client, sendChat],
  );

  const hostActions = useMemo(
    () => ({
      onReview: () => onReview(),
      onOpenFile: (path: string, line: number | null) => bridge().review.open(sessionId, path, line),
      onRefresh: (id: string) => client.sendSurfaceRefresh(id),
    }),
    [onReview, sessionId, client],
  );

  const surfaceLinks = useMemo(
    (): SurfaceLinks => ({
      open: new Set([...surfaceSnap.stage, ...surfaceSnap.pinned].map((s) => s.id)),
      show: (id) => dispatchSurfaceCommand({ kind: "show-surface", id }, sessionId),
    }),
    [sessionId, surfaceSnap.stage, surfaceSnap.pinned],
  );

  // To main and not to the session, which can't start others.
  const startProposal = (id: string, answer: StartAnswer) => {
    setAttachError(null);
    bridge()
      .needsYou.answer(sessionId, { type: "answer", id, answer })
      .then(
        (took) => !took && setAttachError("Nothing started from here: the proposal was already started or closed."),
        (err: unknown) => setAttachError(`Nothing started: ${errorText(err)}`),
      );
  };

  const list = snap.state.subagents;
  const subagents = useMemo(
    (): SurfaceWorkers => ({
      list,
      stop: live ? (id) => client.send({ type: "stop-subagent", id }) : undefined,
      note: (id, text, pins) => client.send({ type: "subagent-note", id, text, pins }),
    }),
    [client, list, live],
  );
  const sourceReview = useSourceReview(
    sessionId,
    [...surfaceSnap.open, ...surfaceSnap.inlineHistory],
    { cwd: snap.state.context?.cwd, busy: snap.state.busy },
    onReview,
  );

  const showStarting = !snap.state.started && snap.state.cards.length === 0 && !snap.state.stopped;

  return (
    <SourceReviewContext.Provider value={sourceReview}>
      <SurfaceWorkersContext.Provider value={subagents}>
        <div className="kd-session-view" style={{ "--kd-stage-width": `${stageSize.value}%` } as React.CSSProperties}>
          {/* inert: no clicks, focus or keys reach the chat or the stage until Claude Code is ready. */}
          <div ref={containerRef} className="kd-session-split" inert={showStarting}>
            <Finding.Provider value={finding}>
              <div className="kd-session-chat" hidden={maximized}>
                {hasStageContent && stageHidden && (
                  <div className="kd-stage-hidden">
                    <Button variant="quiet" onClick={() => setStageHidden(false)}>
                      Show stage
                    </Button>
                  </div>
                )}
                <SurfaceLinksContext.Provider value={surfaceLinks}>
                  {chat({
                    inlineSurfaces: (
                      <InlineSurfaceList
                        store={client.surfaces}
                        onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
                        onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
                        hostActions={hostActions}
                      />
                    ),
                    messages: snap.messages,
                    busy: snap.state.busy,
                    working,
                    live,
                    loaded: snap.state.threadId !== "",
                    visible,
                    stopped: snap.state.stopped,
                    starting: showStarting,
                    draft,
                    setDraft,
                    send: sendMessage,
                    sendBeside: (text, answered = false) => sendChat(text, [], answered),
                    stop: () => client.send({ type: "interrupt" }),
                    rewind:
                      live && !snap.state.busy
                        ? (m) => {
                            client.send({ type: "rewind", messageId: m.id });
                            // The coordinator's words would go out as the user's, and a click or reply on a surface is
                            // DSL the user never wrote, so there is nothing to edit.
                            if (saidBy(m) || parseSurfaceChatMessage(extractText(m))) return;
                            // A stored message has only a placeholder for each image.
                            const words = m.parts.filter((p) => p.type !== "text" || p.content !== "[image]");
                            setDraft(extractText({ ...m, parts: words }));
                            attachments.restore(imagesOf(m));
                          }
                        : undefined,
                    errors: [attachError, snap.state.error].filter((e) => e !== null),
                    commands: snap.state.commands,
                    history,
                    queued: snap.queue.map((q) => ({ id: q.id, text: q.text })),
                    sendQueuedNow: (id) => client.sendQueuedNow(id),
                    deleteQueued: (id) => {
                      const text = snap.queue.find((q) => q.id === id)?.text;
                      client.deleteQueued(id);
                      if (text !== undefined) void bridge().plan.unqueued(sessionId, text);
                    },
                    attachments: attachments.attachments,
                    attach: (files) => {
                      setAttachError(null);
                      void attachments.attach(files);
                    },
                    removeAttachment: (id) => {
                      setAttachError(null);
                      attachments.remove(id);
                    },
                    replaceAttachment: (id, file) => {
                      setAttachError(null);
                      void attachments.replace(id, file);
                    },
                    focusSignal,
                    cards: snap.state.cards,
                    answer: (id, answer) => {
                      if ("start" in answer) startProposal(id, answer);
                      else client.send({ type: "answer", id, answer });
                    },
                    subagents: { ...subagents, noteSent: snap.state.noteSent, overlay: (children) => children },
                  })}
                </SurfaceLinksContext.Provider>
              </div>

              {showStage && !maximized && (
                <Divider
                  {...stageSize}
                  className="kd-session-splitter"
                  what="surface stage"
                  dir="row"
                  side="after"
                  step={5}
                  unit={shareOfParent}
                />
              )}
              {stageInPage && (
                <div
                  ref={stagePaneRef}
                  {...(showStage ? { className: "kd-session-stage-pane" } : { hidden: true })}
                  tabIndex={-1}
                  data-maximized={maximized || undefined}
                >
                  {stage ? (
                    stage(
                      <StageTools
                        maximized={maximized}
                        onMaximize={toggleMaximized}
                        onClose={() => setStageHidden(true)}
                      />,
                    )
                  ) : (
                    <SurfaceStage
                      store={client.surfaces}
                      sessionId={sessionId}
                      cwd={cwd}
                      onReopen={onReopenSurface}
                      onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
                      onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
                      hostActions={hostActions}
                      maximized={maximized}
                      onMaximize={toggleMaximized}
                      onClose={() => setStageHidden(true)}
                      away={!showStage}
                    />
                  )}
                </div>
              )}
            </Finding.Provider>
            <FindInPage pane={containerRef} open={finding} onOpen={setFinding} />
          </div>

          {showStarting && (
            <div className="kd-session-starting">
              {starting({
                failed: snap.state.auth === "failed",
                connected: snap.state.connected,
                projectSettings: snap.state.projectSettings,
                ready: snap.state.auth === "subscription",
                context: formatContextLine(client),
                error: snap.state.authError,
                sessionKey: snap.state.threadId,
              })}
            </div>
          )}
        </div>
      </SurfaceWorkersContext.Provider>
    </SourceReviewContext.Provider>
  );
}
