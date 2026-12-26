// SurfaceStage & InlineSurfaceList: renders a session's open DSL surfaces (committed or streaming).

import type { SurfaceSnapshotItem } from "@moonvane/core";
import type { JsonObject, JsonValue, SurfaceReply } from "@moonvane/dsl";
import { type LucideIcon, Maximize2, Minimize2, PanelRightClose, Pin } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { StatusPill } from "../../ui/components/StatusPill.js";
import { Folded } from "../find/unfold.js";
import { usePanelSize } from "../panel-size.js";
import { CopyDslButton } from "../surface/CopyDslButton.js";
import { OpenSurfaceButton } from "../surface/OpenSurfaceButton.js";
import type { HostActionVerb } from "../surface/primitives.js";
import { SaveTemplateButton } from "../surface/SaveTemplateButton.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { onSurfaceCommand } from "../surface/surface-commands.js";
import { useHeldSurfaces, useLeavesFocus } from "./held-surfaces.js";
import { dispatchHostAction, type HostActionHandlers } from "./host-actions.js";
import {
  STREAMING_TAB_ID,
  type StreamingSurfacePreview,
  type SurfaceStore,
  type SurfaceStoreSnapshot,
} from "./surface-store.js";
import "./surface-stage.css";

export type SurfaceCallbacks = {
  /** Sends a blocking surface reply back to the session host. */
  onReply: (id: string, reply: SurfaceReply, dslText: string) => void;
  /** Sends a live `emit(...)` action back to the session host. */
  onAction: (id: string, action: string, payload: JsonValue | undefined, ui: JsonObject) => void;
  /** Allow-listed host action handlers (`open-file`, `open-review`, `copy`, `refresh`). */
  hostActions?: Omit<HostActionHandlers, "onError">;
};

export type SurfaceStageProps = SurfaceCallbacks & {
  store: SurfaceStore;
  /** Session id for routing palette / command-line surface actions. */
  sessionId?: string;
  /** The session's folder, whose kit Save as template adds to; left out until the session says it. */
  cwd?: string | undefined;
  /** Starts a session in the same folder with this first message, which has Claude show the surface there. */
  onReopen?: ((message: string) => Promise<void>) | undefined;
  /** Whether the stage fills the session, over the chat (TL14), and what its Maximize or Restore does. */
  maximized?: boolean;
  onMaximize?: () => void;
  /** Optional close callback when the user hides the stage pane. */
  onClose?: () => void;
  /** The user has hidden the stage, which is in the page only for the drawings it holds. */
  away?: boolean;
};

function formatAsker(item: SurfaceSnapshotItem): string {
  return item.asker.kind === "subagent" ? `Subagent ${item.asker.label ?? item.asker.id ?? "worker"}` : "Main session";
}

/** Moves focus and selection across a tablist on ArrowLeft, ArrowRight, Home, and End. */
function onTabKeyDown(
  e: React.KeyboardEvent<HTMLDivElement>,
  ids: readonly string[],
  activeId: string | null,
  onSelect: (id: string) => void,
): void {
  if (ids.length === 0) return;
  const current = Math.max(0, ids.indexOf(activeId ?? ""));
  const next =
    e.key === "ArrowRight"
      ? (current + 1) % ids.length
      : e.key === "ArrowLeft"
        ? (current - 1 + ids.length) % ids.length
        : e.key === "Home"
          ? 0
          : e.key === "End"
            ? ids.length - 1
            : -1;
  const id = ids[next];
  if (id === undefined) return;
  e.preventDefault();
  onSelect(id);
  e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
}

function StageSwitcher({
  surfaces,
  streaming,
  activeId,
  onSelect,
}: {
  surfaces: readonly SurfaceSnapshotItem[];
  streaming: StreamingSurfacePreview | null;
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const showStreamingTab = streaming !== null && streaming.slot !== "inline";
  const ids = [...surfaces.map((s) => s.id), ...(showStreamingTab ? [STREAMING_TAB_ID] : [])];
  if (ids.length <= 1) return null;
  const selectedId = activeId !== null && ids.includes(activeId) ? activeId : ids[0];
  return (
    <div
      className="kd-stage-strip"
      role="tablist"
      aria-label="Open surfaces"
      onKeyDown={(e) => onTabKeyDown(e, ids, selectedId ?? null, onSelect)}
    >
      {surfaces.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === selectedId}
          tabIndex={s.id === selectedId ? 0 : -1}
          className="kd-stage-tab"
          onClick={() => onSelect(s.id)}
        >
          <span className="kd-stage-tab-name" title={s.summary.title || s.id}>
            {s.summary.title || s.id}
          </span>
          {s.summary.confidence && <span className="kd-surf-badge">{s.summary.confidence}</span>}
        </button>
      ))}
      {showStreamingTab && (
        <button
          key={STREAMING_TAB_ID}
          type="button"
          role="tab"
          aria-selected={selectedId === STREAMING_TAB_ID}
          tabIndex={selectedId === STREAMING_TAB_ID ? 0 : -1}
          className="kd-stage-tab kd-stage-tab-streaming"
          onClick={() => onSelect(STREAMING_TAB_ID)}
        >
          <span className="kd-stage-tab-name">{streaming.title || streaming.surfaceId || "Streaming…"}</span>
          <span className="kd-surf-badge">{streaming.committing ? "saving" : "live"}</span>
        </button>
      )}
    </div>
  );
}

function surfaceActivityLabel(pendingAction: string | undefined, patching: boolean): string | null {
  if (patching) return "Updating…";
  if (pendingAction) return `Running ${pendingAction}…`;
  return null;
}

/** One of the stage's own buttons. In a narrow header only its icon shows, so its name is its label and tooltip too. */
function StageTool({
  label,
  Icon,
  kbd,
  onClick,
}: {
  label: string;
  Icon: LucideIcon;
  kbd?: string;
  onClick: () => void;
}) {
  return (
    <Button variant="secondary" aria-label={label} title={label} {...(kbd ? { kbd } : {})} onClick={onClick}>
      <Icon className="kd-surf-icon" aria-hidden="true" />
      <span className="kd-surf-tool-label">{label}</span>
    </Button>
  );
}

/** What every stage's head ends with: Hide stage, then Maximize or Restore. */
export function StageTools({
  maximized,
  onMaximize,
  onClose,
}: {
  maximized: boolean;
  onMaximize?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
}) {
  return (
    <>
      {onClose && <StageTool label="Hide stage" Icon={PanelRightClose} onClick={onClose} />}
      {/* Last, so Restore comes where Maximize was, under the pointer. */}
      {onMaximize &&
        (maximized ? (
          <StageTool label="Restore" Icon={Minimize2} kbd="Esc" onClick={onMaximize} />
        ) : (
          <StageTool label="Maximize" Icon={Maximize2} onClick={onMaximize} />
        ))}
    </>
  );
}

/** One of the surfaces that are in the page, seen or not. */
function Held({ shown, children }: { shown: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLeavesFocus(box, !shown);
  return (
    <div ref={box} className="kd-stage-held" hidden={!shown}>
      {children}
    </div>
  );
}

function ActiveStageSurface({
  active,
  shown,
  drafts,
  patching,
  pendingAction,
  pinned,
  sessionId,
  cwd,
  onReopen,
  onReply,
  onAction,
  onHostAction,
  onTogglePin,
  maximized,
  onMaximize,
  onClose,
}: {
  active: SurfaceSnapshotItem;
  /** Whether it is the one on show, which the palette and the command line act on. */
  shown: boolean;
  drafts: SurfaceStore["drafts"];
  patching: boolean;
  pendingAction?: string | undefined;
  pinned: boolean;
  sessionId?: string | undefined;
  cwd?: string | undefined;
  onReopen?: ((message: string) => Promise<void>) | undefined;
  onReply: SurfaceCallbacks["onReply"];
  onAction: SurfaceCallbacks["onAction"];
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
  onTogglePin: () => void;
  maximized: boolean;
  onMaximize?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
}) {
  const activity = surfaceActivityLabel(pendingAction, patching);
  return (
    <SurfaceRenderer
      surface={active.surface}
      data={active.data}
      previousSurface={active.previousSurface ?? null}
      previousData={active.previousData}
      previousReply={active.previousReply ?? null}
      drafts={drafts}
      commandSessionId={shown ? (sessionId ?? null) : undefined}
      onReply={(reply, dslText) => onReply(active.id, reply, dslText)}
      onAction={(name, payload, ui) => onAction(active.id, name, payload, ui)}
      onHostAction={onHostAction}
      meta={
        <>
          {formatAsker(active)}
          {active.rev > 1 ? `, revision ${active.rev}` : ""}
          {activity && (
            <span role="status">
              <StatusPill state="working" label={activity} />
            </span>
          )}
        </>
      }
      tools={
        <>
          <StageTool label={pinned ? "Unpin" : "Pin"} Icon={Pin} onClick={onTogglePin} />
          <StageTools maximized={maximized} onMaximize={onMaximize} onClose={onClose} />
        </>
      }
      after={
        <div className="kd-stage-reuse">
          {onReopen && (
            <OpenSurfaceButton
              label="Open in a new session"
              variant="quiet"
              surface={active.surface}
              data={active.data}
              open={onReopen}
            />
          )}
          <CopyDslButton surface={active.surface} data={active.data} />
          {cwd && <SaveTemplateButton cwd={cwd} surface={active.surface} data={active.data} />}
        </div>
      }
    />
  );
}

function PinnedSurfaceDock({
  dockRef,
  pinned,
  activePinned,
  drafts,
  patching,
  pendingAction,
  collapsed,
  onToggleCollapse,
  onSelect,
  onUnpin,
  onReply,
  onAction,
  onHostAction,
}: {
  dockRef: React.RefObject<HTMLElement | null>;
  pinned: readonly SurfaceSnapshotItem[];
  activePinned: SurfaceSnapshotItem;
  drafts: SurfaceStore["drafts"];
  patching: boolean;
  pendingAction?: string | undefined;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelect: (id: string) => void;
  onUnpin: (id: string) => void;
  onReply: SurfaceCallbacks["onReply"];
  onAction: SurfaceCallbacks["onAction"];
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
}) {
  const activity = surfaceActivityLabel(pendingAction, patching);
  const held = useHeldSurfaces(pinned, activePinned.id);
  return (
    <section ref={dockRef} className="kd-stage-dock" aria-label="Pinned surface">
      <div className="kd-stage-dock-header">
        <span className="kd-stage-meta-info">
          <span className="kd-stage-dock-label">Pinned · {activePinned.summary.title || activePinned.id}</span>
          {activePinned.rev > 1 && <span className="kd-stage-dock-rev">revision {activePinned.rev}</span>}
          {activity && (
            <span role="status">
              <StatusPill state="working" label={activity} />
            </span>
          )}
        </span>
        <span className="kd-stage-meta-actions">
          <Button variant="quiet" onClick={() => onUnpin(activePinned.id)}>
            Unpin
          </Button>
          <Button variant="quiet" aria-expanded={!collapsed} onClick={onToggleCollapse}>
            {collapsed ? "Expand" : "Collapse"}
          </Button>
        </span>
      </div>
      <Folded open={!collapsed} onUnfold={onToggleCollapse}>
        {() => (
          <>
            {pinned.length > 1 && (
              <div
                className="kd-stage-strip"
                role="tablist"
                aria-label="Pinned surfaces"
                onKeyDown={(e) =>
                  onTabKeyDown(
                    e,
                    pinned.map((s) => s.id),
                    activePinned.id,
                    onSelect,
                  )
                }
              >
                {pinned.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={s.id === activePinned.id}
                    tabIndex={s.id === activePinned.id ? 0 : -1}
                    className="kd-stage-tab"
                    onClick={() => onSelect(s.id)}
                  >
                    <span className="kd-stage-tab-name" title={s.summary.title || s.id}>
                      {s.summary.title || s.id}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="kd-stage-dock-body">
              {held.map((item) => (
                <Held key={item.id} shown={item === activePinned}>
                  <SurfaceRenderer
                    surface={item.surface}
                    data={item.data}
                    previousSurface={item.previousSurface ?? null}
                    previousData={item.previousData}
                    previousReply={item.previousReply ?? null}
                    drafts={drafts}
                    onReply={(reply, dslText) => onReply(item.id, reply, dslText)}
                    onAction={(name, payload, ui) => onAction(item.id, name, payload, ui)}
                    onHostAction={onHostAction}
                  />
                </Held>
              ))}
            </div>
          </>
        )}
      </Folded>
    </section>
  );
}

function StreamingStagePreview({
  streaming,
  onHostAction,
}: {
  streaming: StreamingSurfacePreview;
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
}) {
  return (
    <>
      <div className="kd-stage-streaming" role="status">
        <span>{streaming.committing ? "Committing surface…" : "Streaming surface preview…"}</span>
      </div>
      <SurfaceRenderer
        key={streaming.surfaceId ?? streaming.toolCallId}
        dsl={streaming.dsl}
        streaming
        data={streaming.data}
        onHostAction={onHostAction}
      />
    </>
  );
}

function resolveStageContent(snap: SurfaceStoreSnapshot) {
  const stageStreaming = snap.streaming && snap.streaming.slot !== "inline" ? snap.streaming : null;
  const viewingStreaming = stageStreaming !== null && (snap.activeId === STREAMING_TAB_ID || snap.stage.length === 0);
  const active = viewingStreaming ? null : (snap.stage.find((s) => s.id === snap.activeId) ?? snap.stage[0] ?? null);
  const activePinned = snap.pinned.find((s) => s.id === snap.activePinnedId) ?? snap.pinned[0] ?? null;
  const hasPrimary = Boolean((viewingStreaming && stageStreaming) || active);
  return {
    stageStreaming,
    viewingStreaming,
    active,
    activePinned,
    hasPrimary,
    docked: hasPrimary && activePinned !== null,
  };
}

/** The primary surface's share of a stage split with the expanded dock, in percent (DESIGN.md › Divider). */
const DOCK_SPLIT = { usual: 50, min: 15, max: 85 };

/**
 * Over a dock, the primary surface scrolls on its own; otherwise, and in a narrow session view where the split falls
 * back to one scroll, the whole stage pane scrolls.
 */
function scrollPaneOf(stage: HTMLElement | null, primary: HTMLElement | null, docked: boolean): HTMLElement | null {
  if (docked && primary && getComputedStyle(primary).overflowY === "auto") return primary;
  return stage?.parentElement ?? null;
}

function useHandoffScrollPreserve(
  stageRef: React.RefObject<HTMLElement | null>,
  primaryRef: React.RefObject<HTMLElement | null>,
  docked: boolean,
  viewingStreaming: boolean,
  streamingSurfaceId: string | null,
  activeSurfaceId: string | null,
): void {
  const lastViewRef = useRef<{
    kind: "streaming" | "active" | "empty";
    id: string | null;
    pane: HTMLElement | null;
    scrollTop: number;
  }>({ kind: "empty", id: null, pane: null, scrollTop: 0 });

  useLayoutEffect(() => {
    const pane = scrollPaneOf(stageRef.current, primaryRef.current, docked);
    const prev = lastViewRef.current;
    const nextKind = viewingStreaming ? "streaming" : activeSurfaceId ? "active" : "empty";
    const nextId = viewingStreaming ? streamingSurfaceId : activeSurfaceId;
    // A scroll top read from one pane means nothing in the other, so a handoff across a split change keeps its place.
    if (pane && pane === prev.pane && prev.kind === "streaming" && nextKind === "active" && prev.id === nextId) {
      pane.scrollTop = prev.scrollTop;
    }
    lastViewRef.current = { kind: nextKind, id: nextId, pane, scrollTop: pane?.scrollTop ?? 0 };
    if (!pane || !viewingStreaming) return;
    const onScroll = () => {
      lastViewRef.current.scrollTop = pane.scrollTop;
    };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => pane.removeEventListener("scroll", onScroll);
  }, [stageRef, primaryRef, docked, viewingStreaming, streamingSurfaceId, activeSurfaceId]);
}

function EmptyStage(props: {
  last: SurfaceStoreSnapshot["history"][number] | undefined;
  onClose: (() => void) | undefined;
}) {
  const { last, onClose } = props;
  return (
    <EmptyState
      scene="calm"
      line="No active surface. When Claude opens a decision, mockup, or live dashboard, it renders here."
    >
      {last && (
        <p className="kd-stage-last">
          Last closed: {last.title} ({last.status})
        </p>
      )}
      {onClose && (
        <Button variant="secondary" onClick={onClose}>
          Hide stage
        </Button>
      )}
    </EmptyState>
  );
}

/** Main stage pane for a session's `stage` surfaces, pinned `pane` dock, and progressive streaming previews. */
export function SurfaceStage({
  store,
  sessionId,
  cwd,
  onReopen,
  onReply,
  onAction,
  hostActions,
  maximized = false,
  onMaximize,
  onClose,
  away = false,
}: SurfaceStageProps) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const split = usePanelSize("dock", DOCK_SPLIT);
  useEffect(
    () =>
      onSurfaceCommand(sessionId, (cmd) => {
        if (cmd.kind === "show-surface" && store.getSnapshot().pinnedIds.has(cmd.id)) setDockCollapsed(false);
      }),
    [sessionId, store],
  );
  const stageRef = useRef<HTMLElement>(null);
  const primaryRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);

  const onHostAction = (verb: HostActionVerb, args: JsonValue[]) => {
    setActionError(null);
    dispatchHostAction(verb, args, { ...hostActions, onError: setActionError });
  };

  const { stageStreaming, viewingStreaming, active, activePinned, hasPrimary, docked } = resolveStageContent(snap);
  const splitWithDock = docked && !dockCollapsed;
  const showing = hasPrimary ? active : activePinned;
  const held = useHeldSurfaces(hasPrimary ? snap.stage : snap.pinned, showing?.id ?? null);
  useHandoffScrollPreserve(
    stageRef,
    primaryRef,
    docked,
    viewingStreaming,
    stageStreaming?.surfaceId ?? null,
    active?.id ?? null,
  );

  return (
    <section
      ref={stageRef}
      className="kd-stage"
      aria-label="Surface stage"
      data-docked={docked}
      data-split={splitWithDock || undefined}
      style={{ "--kd-split": split.value / 100 } as CSSProperties}
    >
      {hasPrimary ? (
        <StageSwitcher
          surfaces={snap.stage}
          streaming={stageStreaming}
          activeId={snap.activeId}
          onSelect={(id) => store.select(id)}
        />
      ) : (
        <StageSwitcher
          surfaces={snap.pinned}
          streaming={null}
          activeId={snap.activePinnedId}
          onSelect={(id) => store.selectPinned(id)}
        />
      )}

      {actionError && (
        <p className="kd-stage-alert" role="alert">
          {actionError}
        </p>
      )}

      <div ref={primaryRef} className="kd-stage-primary" tabIndex={-1}>
        {viewingStreaming && stageStreaming && (
          <StreamingStagePreview streaming={stageStreaming} onHostAction={onHostAction} />
        )}
        {held.map((item) => (
          <Held key={item.id} shown={item === showing}>
            <ActiveStageSurface
              active={item}
              shown={item === showing && !away}
              drafts={store.drafts}
              patching={snap.patchingIds.has(item.id)}
              pendingAction={snap.pendingActions.get(item.id)}
              pinned={!hasPrimary}
              sessionId={sessionId}
              cwd={cwd}
              onReopen={onReopen}
              onReply={onReply}
              onAction={onAction}
              onHostAction={onHostAction}
              onTogglePin={() => (hasPrimary ? store.pin(item.id) : store.unpin(item.id))}
              maximized={maximized}
              onMaximize={onMaximize}
              onClose={onClose}
            />
          </Held>
        ))}
        {!hasPrimary && !activePinned && <EmptyStage last={snap.history[0]} onClose={onClose} />}
      </div>

      {splitWithDock && (
        <Divider
          {...split}
          className="kd-stage-divider"
          what="pinned surface"
          dir="col"
          step={5}
          unit={() => {
            const top = primaryRef.current?.getBoundingClientRect().top ?? 0;
            return ((dockRef.current?.getBoundingClientRect().bottom ?? top) - top) / 100;
          }}
        />
      )}

      {hasPrimary && activePinned && (
        <PinnedSurfaceDock
          dockRef={dockRef}
          pinned={snap.pinned}
          activePinned={activePinned}
          drafts={store.drafts}
          patching={snap.patchingIds.has(activePinned.id)}
          pendingAction={snap.pendingActions.get(activePinned.id)}
          collapsed={dockCollapsed}
          onToggleCollapse={() => setDockCollapsed((v) => !v)}
          onSelect={(id) => store.selectPinned(id)}
          onUnpin={(id) => store.unpin(id)}
          onReply={onReply}
          onAction={onAction}
          onHostAction={onHostAction}
        />
      )}
    </section>
  );
}

function ClosedInlinePill({ record }: { record: SurfaceStoreSnapshot["inlineHistory"][number] }) {
  const [expanded, setExpanded] = useState(false);
  const summary =
    record.picks.length > 0
      ? `Picked: ${record.picks.join(", ")}`
      : record.action
        ? `Action: ${record.action}`
        : record.status;

  return (
    <div className="kd-inline-pill-wrap">
      <button type="button" className="kd-inline-pill" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
        <span className="kd-inline-pill-title">{record.title}</span>
        <span className="kd-inline-pill-outcome">{summary}</span>
        <span className="kd-inline-pill-toggle">{expanded ? "Hide" : "Expand"}</span>
      </button>
      <Folded open={expanded} onUnfold={() => setExpanded(true)}>
        {() => (
          <div className="kd-inline-pill-body">
            <SurfaceRenderer surface={record.surface} data={record.data} readOnly />
          </div>
        )}
      </Folded>
    </div>
  );
}

/** Renders open `slot="inline"` surfaces and collapsible answered pills directly inside the chat flow. */
export function InlineSurfaceList({
  store,
  onReply,
  onAction,
  hostActions,
}: SurfaceCallbacks & { store: SurfaceStore }) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);
  const inlineStreaming = snap.streaming && snap.streaming.slot === "inline" ? snap.streaming : null;
  if (snap.inline.length === 0 && snap.inlineHistory.length === 0 && !inlineStreaming) return null;

  const onHostAction = (verb: HostActionVerb, args: JsonValue[]) => {
    setActionError(null);
    dispatchHostAction(verb, args, { ...hostActions, onError: setActionError });
  };

  return (
    <div className="kd-inline-surfaces">
      {actionError && (
        <p className="kd-stage-alert" role="alert">
          {actionError}
        </p>
      )}
      {snap.inlineHistory.map((rec) => (
        <ClosedInlinePill key={`${rec.id}@${rec.closedAt}`} record={rec} />
      ))}
      {snap.inline.map((item) => (
        <SurfaceRenderer
          key={item.id}
          surface={item.surface}
          data={item.data}
          previousSurface={item.previousSurface ?? null}
          previousData={item.previousData}
          previousReply={item.previousReply ?? null}
          onReply={(reply, dslText) => onReply(item.id, reply, dslText)}
          onAction={(name, payload, ui) => onAction(item.id, name, payload, ui)}
          onHostAction={onHostAction}
        />
      ))}
      {inlineStreaming && (
        <SurfaceRenderer
          key={inlineStreaming.surfaceId ?? inlineStreaming.toolCallId}
          dsl={inlineStreaming.dsl}
          streaming
          data={inlineStreaming.data}
          onHostAction={onHostAction}
        />
      )}
    </div>
  );
}
