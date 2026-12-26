// SurfaceRenderer: native React renderer for `@moonvane/dsl` surfaces (streaming or committed).

import {
  type Diagnostic,
  type DslNode,
  extractSurfaceSummary,
  type JsonObject,
  type JsonValue,
  parseAndValidateSurface,
  parseDsl,
  type SurfaceReply,
  type SurfaceSummary,
  serializeReply,
  sourcesOf,
  validateSurface,
} from "@moonvane/dsl";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { typing } from "../keys.js";
import { type HostActionVerb, NodeView, type RenderCtx } from "./primitives.js";
import { QuestionCount } from "./Questions.js";
import { Diagnostics, Loading } from "./States.js";
import { SurfaceFooter, SurfaceTop } from "./SurfaceToolbar.js";
import {
  buildSurfaceReply,
  type DiffSummary,
  diffSurfaceSummary,
  type KeptDraft,
  type Revised,
  revisedAsOf,
  type SurfaceStateApi,
  useSurfaceState,
  withCurrentFeeds,
} from "./state.js";
import { onSurfaceCommand, type SurfaceCommand } from "./surface-commands.js";
import "./surface.css";

export type SurfaceRendererProps = {
  /** Pre-validated surface AST, or omit and pass raw `dsl` source. */
  surface?: DslNode;
  /** Raw DSL source string (supports `streaming` progressive rendering). */
  dsl?: string;
  /** Tolerates incomplete trailing tokens/blocks while streaming from AG-UI. */
  streaming?: boolean;
  /** Agent-owned `$data` object synchronized via AG-UI `STATE_SNAPSHOT` / `STATE_DELTA`. */
  data?: JsonObject;
  /** Optional previous version of the surface to enable structural AST diff highlighting. */
  previousSurface?: DslNode | null;
  /** The `$data` `previousSurface` last showed: Previous shows it, and Diff marks a node whose shown data changed. */
  previousData?: JsonObject | undefined;
  /** The user's reply to `previousSurface`: its token changes carry over, and its comments and edits list above. */
  previousReply?: SurfaceReply | null;
  /** When set (not undefined), subscribes to palette/command-line `SURFACE_COMMAND` events for this session. */
  commandSessionId?: string | null | undefined;
  /** Called when the user commits a blocking surface reply (Send / Accept recommended). */
  onReply?: (reply: SurfaceReply, dslText: string) => void;
  /** Called immediately when a live `emit("name", payload)` action fires. */
  onAction?: (name: string, payload: JsonValue | undefined, ui: JsonObject) => void;
  /** Called when an allow-listed host action (`open-file`, `open-review`, `copy`, `refresh`) fires. */
  onHostAction?: (verb: HostActionVerb, args: JsonValue[]) => void;
  /** Read-only replay mode (e.g. HistoryView): hides reply footer and editing/commenting tools. */
  readOnly?: boolean;
  /** Where the host keeps open surfaces' drafts by id, so this one's is there when it is shown again. */
  drafts?: Map<string, KeptDraft>;
  /** What the stage says under the title: who asked, the revision and what runs. */
  meta?: ReactNode;
  /** The stage's own buttons, last in the header. */
  tools?: ReactNode;
  /** Stands at the surface's end, inside it, so a header that stays in view stays over it too. */
  after?: ReactNode;
};

type ResolvedSurface = {
  node: DslNode | null;
  diagnostics: Diagnostic[];
  incomplete: boolean;
};

function resolveSurfaceInput(
  surface: DslNode | undefined,
  dsl: string | undefined,
  streaming: boolean,
): ResolvedSurface {
  if (surface) {
    if (surface.id) return { node: surface, diagnostics: [], incomplete: Boolean(surface.incomplete) };
    const validated = validateSurface(surface);
    return { node: validated.surface ?? surface, diagnostics: validated.diagnostics, incomplete: false };
  }
  if (!dsl) return { node: null, diagnostics: [], incomplete: false };
  if (streaming) {
    const parsed = parseDsl(dsl, { streaming: true });
    const root = parsed.nodes[0] ?? null;
    if (!root) return { node: null, diagnostics: parsed.diagnostics, incomplete: parsed.incomplete };
    const normalized = root.kind === "surface" ? (validateSurface(root).surface ?? root) : root;
    return { node: normalized, diagnostics: parsed.diagnostics, incomplete: parsed.incomplete };
  }
  const validated = parseAndValidateSurface(dsl);
  return { node: validated.surface, diagnostics: validated.diagnostics, incomplete: false };
}

function scanSurfaceFlags(root: DslNode): { hasFrames: boolean; hasEditable: boolean } {
  let hasFrames = false;
  let hasEditable = false;
  const visit = (n: DslNode): void => {
    if (n.kind === "frame") hasFrames = true;
    if (n.props.editable?.kind === "boolean" && n.props.editable.value) hasEditable = true;
    for (const c of n.children) visit(c);
  };
  visit(root);
  return { hasFrames, hasEditable };
}

function RevisionBanner({
  viewingPrevious,
  revView,
  previousSurface,
  diffSummary,
}: {
  viewingPrevious: boolean;
  revView: "current" | "previous" | "diff";
  previousSurface: DslNode | null;
  diffSummary: { added: number; changed: number; removed: { id: string; kind: string }[] };
}) {
  if (!previousSurface) return null;
  if (viewingPrevious) {
    return (
      <div className="kd-surf-rev-banner" role="status">
        Viewing previous revision ({previousSurface.id ?? "previous"})
      </div>
    );
  }
  if (revView !== "diff") return null;
  return (
    <div className="kd-surf-rev-banner" role="status">
      <span>
        +{diffSummary.added} added · {diffSummary.changed} changed · -{diffSummary.removed.length} removed
      </span>
      {diffSummary.removed.length > 0 && (
        <span className="kd-surf-mono">Removed: {diffSummary.removed.map((r) => `@${r.id}`).join(", ")}</span>
      )}
    </div>
  );
}

const REVISED: Record<Revised, { label: string; tone?: "ok" | "warn" }> = {
  changed: { label: "Changed", tone: "ok" },
  removed: { label: "Removed", tone: "warn" },
  unchanged: { label: "Not changed" },
};

function RevisedBadge({ revised }: { revised: Revised | null }) {
  if (!revised) return null;
  const { label, tone } = REVISED[revised];
  return (
    <span className="kd-surf-badge" data-tone={tone}>
      {label}
    </span>
  );
}

/**
 * The comments, pins, copy edits, note and token changes of the user's reply to the previous revision, each comment and edit
 * with what this revision did to its element, so the user can check Claude addressed them without scrolling back.
 */
function PreviousReplySummary({
  reply,
  revisedAs,
  state,
}: {
  reply: SurfaceReply;
  /** What this revision did to the element a target names; null without a previous revision. */
  revisedAs: ((target: string) => Revised | null) | null;
  state: SurfaceStateApi;
}) {
  const carried = Object.entries(state.carriedTokens).filter(([name, value]) => state.draft.tokens[name] === value);
  const comments = reply.comments ?? [];
  const pins = reply.pins ?? [];
  const edits = reply.edits ?? [];
  if (comments.length + pins.length + edits.length + carried.length === 0 && !reply.note) return null;
  return (
    <section className="kd-surf-carry" aria-label={`Your reply to ${reply.surfaceId}`}>
      <span className="kd-surf-carry-head">You asked last time</span>
      <ul className="kd-surf-carry-list">
        {comments.map((c) => (
          <li key={`comment:${c.target}`}>
            <span className="kd-surf-mono">@{c.target}</span>
            <span className="kd-surf-carry-text">{c.note}</span>
            {revisedAs && <RevisedBadge revised={revisedAs(c.target)} />}
          </li>
        ))}
        {pins.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a sent reply's pins never move, and a pin is its number.
          <li key={`pin:${i}`}>
            <span className="kd-surf-mono">
              Pin {i + 1} @{p.target}
            </span>
            <span className="kd-surf-carry-text">{p.note}</span>
            {revisedAs && <RevisedBadge revised={revisedAs(p.target)} />}
          </li>
        ))}
        {edits.map((e) => (
          <li key={`edit:${e.target}`}>
            <span className="kd-surf-mono">@{e.target}</span>
            <span className="kd-surf-carry-text">
              “{e.before}” to “{e.after}”
            </span>
            {revisedAs && <RevisedBadge revised={revisedAs(e.target)} />}
          </li>
        ))}
        {reply.note && (
          <li>
            <span className="kd-surf-carry-text">Note: {reply.note}</span>
          </li>
        )}
        {carried.length > 0 && (
          <li>
            <span className="kd-surf-carry-text">
              {carried.length === 1 ? "1 token change" : `${carried.length} token changes`} carried over (
              {carried.map(([name]) => name).join(", ")})
            </span>
            <Button variant="quiet" onClick={state.resetTokens}>
              Reset tokens
            </Button>
          </li>
        )}
      </ul>
    </section>
  );
}

/** Draft comments and copy edits whose item inside `each` a change to `$data` took away: shown so none goes silently. */
function DetachedDrafts({ state }: { state: SurfaceStateApi }) {
  const comments = state.draft.detached;
  const edits = state.draft.detachedEdits;
  if (comments.length === 0 && edits.length === 0) return null;
  return (
    <section className="kd-surf-carry" aria-label="Detached comments and edits">
      <span className="kd-surf-carry-head">
        Detached comments and edits: their item changed or is gone, so they aren't sent
      </span>
      <ul className="kd-surf-carry-list">
        {comments.map(({ id, target, note }) => (
          <li key={`comment:${id}`}>
            <span className="kd-surf-mono">@{target}</span>
            <span className="kd-surf-carry-text">{note}</span>
            <Button variant="quiet" onClick={() => state.discardDetached("comment", id)}>
              Discard
            </Button>
          </li>
        ))}
        {edits.map(({ id, target, before, after }) => (
          <li key={`edit:${id}`}>
            <span className="kd-surf-mono">@{target}</span>
            <span className="kd-surf-carry-text">
              “{before}” to “{after}”
            </span>
            <Button variant="quiet" onClick={() => state.discardDetached("edit", id)}>
              Discard
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const REV_ORDER = ["current", "diff", "previous"] as const;

type SurfaceCommandTargetOpts = {
  commandSessionId: string | null | undefined;
  readOnly: boolean;
  summaryId: string | null;
  hasPrevious: boolean;
  state: SurfaceStateApi;
  acceptRecommended: () => void;
  copyReply: () => void;
};

function runSurfaceCommand(cmd: SurfaceCommand, opts: SurfaceCommandTargetOpts): void {
  const { hasPrevious, state, acceptRecommended, copyReply } = opts;
  switch (cmd.kind) {
    case "toggle-comment":
      state.setMode(state.draft.mode === "comment" ? "interact" : "comment");
      return;
    case "cycle-rev-view": {
      if (!hasPrevious) return;
      const idx = REV_ORDER.indexOf(state.draft.revView);
      state.setRevView(REV_ORDER[(idx + 1) % REV_ORDER.length] ?? "diff");
      return;
    }
    case "accept-recommended":
      acceptRecommended();
      return;
    case "copy-reply":
      copyReply();
      return;
    default:
      return;
  }
}

function useSurfaceCommandTarget(opts: SurfaceCommandTargetOpts) {
  const { commandSessionId, readOnly, summaryId, hasPrevious, state, acceptRecommended, copyReply } = opts;
  useEffect(() => {
    if (commandSessionId === undefined || readOnly || !summaryId) return;
    return onSurfaceCommand(commandSessionId, (cmd) =>
      runSurfaceCommand(cmd, {
        commandSessionId,
        readOnly,
        summaryId,
        hasPrevious,
        state,
        acceptRecommended,
        copyReply,
      }),
    );
  }, [commandSessionId, readOnly, summaryId, hasPrevious, state, acceptRecommended, copyReply]);
}

function isPlainSurfaceKey(e: KeyboardEvent<HTMLElement>): boolean {
  return !typing(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey;
}

/** The option a number key stands for. */
function choiceAt(key: string, { choices }: SurfaceSummary): SurfaceSummary["choices"][number] | undefined {
  return key >= "1" && key <= "9" ? choices[Number(key) - 1] : undefined;
}

function useStableStreamingNode(node: DslNode | null, streaming: boolean): DslNode | null {
  const [lastGood, setLastGood] = useState<DslNode | null>(null);
  if (streaming && node && node !== lastGood) setLastGood(node);
  if (!streaming && lastGood !== null) setLastGood(null);
  return streaming ? (node ?? lastGood) : node;
}

function EmptySurfaceView({ streaming, diagnostics }: { streaming: boolean; diagnostics: readonly Diagnostic[] }) {
  const failed = !streaming && diagnostics.length > 0;
  return (
    <section className="kd-surf" aria-label={failed ? "Surface diagnostics" : "Surface preview"}>
      {failed ? <Diagnostics title="Can't draw this surface." of={diagnostics} /> : <Loading />}
    </section>
  );
}

/** Adds the source file behind each node the reply changes, so Claude edits that file without guessing. */
function withSources(surface: DslNode | null, reply: SurfaceReply): SurfaceReply {
  const sources = surface ? sourcesOf(surface, reply) : {};
  return Object.keys(sources).length > 0 ? { ...reply, sources } : reply;
}

/** Opens a frame's or part's `source`; undefined where the host takes no actions, so its file is only named. */
function sourceOpener(onHostAction: SurfaceRendererProps["onHostAction"]): RenderCtx["onOpenSource"] {
  return onHostAction && ((source) => onHostAction("open-file", [source]));
}

// One object, so a revision without previous data doesn't recompute its diff on every render.
const NO_DATA: JsonObject = {};

function useDiffSummary(
  previousSurface: DslNode | null,
  previousData: JsonObject,
  node: DslNode | null,
  data: JsonObject,
): DiffSummary {
  return useMemo(
    () =>
      node
        ? diffSurfaceSummary(previousSurface, node, previousData, data)
        : { marks: new Map(), added: 0, changed: 0, removed: [] },
    [previousSurface, node, previousData, data],
  );
}

/** Renders a `@moonvane/dsl` surface with local `$ui` interactivity, commenting, copy editing, and keyboard shortcuts. */
export function SurfaceRenderer({
  surface,
  dsl,
  streaming = false,
  data = NO_DATA,
  previousSurface = null,
  previousData = NO_DATA,
  previousReply = null,
  commandSessionId,
  onReply,
  onAction,
  onHostAction,
  readOnly = false,
  drafts,
  meta,
  tools,
  after,
}: SurfaceRendererProps) {
  const deferredDsl = useDeferredValue(dsl);
  const effectiveDsl = streaming ? deferredDsl : dsl;
  const resolved = useMemo(
    () => resolveSurfaceInput(surface, effectiveDsl, streaming),
    [surface, effectiveDsl, streaming],
  );
  const node = useStableStreamingNode(resolved.node, streaming);
  const summary = useMemo(() => (node ? extractSurfaceSummary(node) : null), [node]);
  // Read-only replay (History) shows the surface as it was sent, without the carried-over changes.
  const state = useSurfaceState(node, readOnly ? null : previousReply, data, drafts);
  const comparedData = useMemo(
    () => (previousSurface && node ? withCurrentFeeds(previousData, node, data) : previousData),
    [previousSurface, previousData, node, data],
  );
  const diffSummary = useDiffSummary(previousSurface, comparedData, node, data);
  const revisedAs = useMemo(
    () => (previousReply && previousSurface && node ? revisedAsOf(previousSurface, comparedData, node, data) : null),
    [previousReply, previousSurface, comparedData, node, data],
  );
  const flags = useMemo(() => (node ? scanSurfaceFlags(node) : { hasFrames: false, hasEditable: false }), [node]);

  const sendReply = useCallback(
    (overridePicks?: string[], explicitAction?: { name: string; input?: string }) => {
      if (!summary || readOnly) return;
      const draft = overridePicks ? { ...state.draft, picks: overridePicks } : state.draft;
      const reply = withSources(
        node,
        buildSurfaceReply(summary.id, draft, state.initialUi, state.initialTokens, explicitAction),
      );
      onReply?.(reply, serializeReply(reply));
      state.markSent();
    },
    [node, summary, readOnly, state.draft, state.initialUi, state.initialTokens, state.markSent, onReply],
  );

  const acceptRecommended = useCallback(() => {
    if (!summary?.recommended || readOnly) return;
    state.setPick(summary.recommended);
    sendReply([summary.recommended]);
  }, [summary, readOnly, state, sendReply]);

  const copyReply = useCallback(() => {
    if (!summary || readOnly) return;
    const reply = withSources(node, buildSurfaceReply(summary.id, state.draft, state.initialUi, state.initialTokens));
    const dslText = serializeReply(reply);
    if (onHostAction) {
      onHostAction("copy", [dslText]);
    } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(dslText);
    }
  }, [node, summary, readOnly, state.draft, state.initialUi, state.initialTokens, onHostAction]);

  useSurfaceCommandTarget({
    commandSessionId,
    readOnly,
    summaryId: summary?.id ?? null,
    hasPrevious: previousSurface !== null,
    state,
    acceptRecommended,
    copyReply,
  });

  const handleAgentAction = useCallback(
    (name: string, payload: JsonValue | undefined) => {
      if (readOnly) return;
      if (summary?.wait && onReply && !onAction) {
        sendReply(undefined, { name });
        return;
      }
      onAction?.(name, payload, state.draft.ui);
    },
    [readOnly, summary, onReply, onAction, sendReply, state.draft.ui],
  );

  const handleHostAction = useCallback(
    (verb: HostActionVerb, args: JsonValue[]) => {
      if (verb !== "refresh") onHostAction?.(verb, args);
      // The host reads feeds only for the open surface: not while it streams in, nor for the revision Previous shows.
      else if (summary && !streaming && state.draft.revView !== "previous") onHostAction?.(verb, [summary.id]);
    },
    [onHostAction, summary, streaming, state.draft.revView],
  );

  const handleUnmodifiedKey = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (!summary || readOnly || !isPlainSurfaceKey(e)) return;
      if (e.shiftKey && e.key.toLowerCase() === "r" && summary.recommended) {
        e.preventDefault();
        acceptRecommended();
        return;
      }
      const choice = choiceAt(e.key, summary);
      if (choice) {
        e.preventDefault();
        if (!e.repeat) state.togglePick(choice.id, choice.multi);
        return;
      }
      // Enter on a button or link is that control's own, and so it is on a button in a drawing. On the option you just
      // clicked it would send the recommended one in its place.
      const onControl = e.target instanceof Element && e.target.closest("button, a, input, [role='button']") !== null;
      if (e.key === "Enter" && summary.recommended && !onControl) {
        e.preventDefault();
        acceptRecommended();
      }
    },
    [summary, readOnly, state, acceptRecommended],
  );

  const afterRef = useRef<HTMLDivElement>(null);
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      // What stands after the surface has its own keys: ⌘↵ in a template's name doesn't send the surface.
      if (!summary || readOnly || afterRef.current?.contains(e.target as Node)) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        sendReply();
        return;
      }
      if (e.key === "Escape" && state.draft.mode !== "interact") {
        e.preventDefault();
        state.setMode("interact");
        return;
      }
      handleUnmodifiedKey(e);
    },
    [summary, readOnly, state, sendReply, handleUnmodifiedKey],
  );

  if (!node || !summary) {
    return <EmptySurfaceView streaming={streaming} diagnostics={resolved.diagnostics} />;
  }

  const viewingPrevious = state.draft.revView === "previous" && previousSurface !== null;
  const shown = viewingPrevious
    ? { surface: previousSurface, summary: extractSurfaceSummary(previousSurface), data: previousData }
    : { surface: node, summary, data };
  const effectiveReadOnly = readOnly || viewingPrevious;

  const ctx: RenderCtx = {
    ...shown,
    state,
    diffMarks: diffSummary.marks,
    onAgentAction: handleAgentAction,
    onHostAction: handleHostAction,
    onOpenSource: sourceOpener(onHostAction),
    onAcceptRecommended: acceptRecommended,
    readOnly: effectiveReadOnly,
    streaming: streaming && resolved.incomplete,
    preview: streaming,
    viewingPrevious,
  };

  return (
    <section
      className="kd-surf"
      data-slot={summary.slot}
      data-mode={state.draft.mode}
      data-readonly={effectiveReadOnly ? "true" : undefined}
      aria-label={summary.title}
      onKeyDown={handleKeyDown}
    >
      <SurfaceTop
        summary={summary}
        state={state}
        hasFrames={flags.hasFrames}
        hasEditable={flags.hasEditable}
        hasPrevious={previousSurface !== null}
        streaming={streaming && resolved.incomplete}
        readOnly={readOnly}
        takesNotes={!effectiveReadOnly}
        asks={<QuestionCount ctx={ctx} />}
        meta={meta}
        tools={tools}
      />
      <RevisionBanner
        viewingPrevious={viewingPrevious}
        revView={state.draft.revView}
        previousSurface={previousSurface}
        diffSummary={diffSummary}
      />
      {previousReply && !effectiveReadOnly && (
        <PreviousReplySummary reply={previousReply} revisedAs={revisedAs} state={state} />
      )}
      {!streaming && resolved.diagnostics.length > 0 && (
        <Diagnostics title="This surface has mistakes." of={resolved.diagnostics} />
      )}
      {!effectiveReadOnly && <DetachedDrafts state={state} />}
      <div className="kd-surf-body">
        {shown.surface.children.map((child, idx) => (
          <NodeView key={child.id ?? `${child.kind}-${idx}`} node={child} ctx={ctx} />
        ))}
      </div>
      {!effectiveReadOnly && (
        <SurfaceFooter
          summary={summary}
          state={state}
          onAcceptRecommended={acceptRecommended}
          onSend={() => sendReply()}
        />
      )}
      <div ref={afterRef} className="kd-surf-after">
        {after}
      </div>
    </section>
  );
}
