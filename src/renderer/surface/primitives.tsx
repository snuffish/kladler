// Native MoonVane React primitives for rendering validated `@moonvane/dsl` AST nodes.

import {
  asksQuestions,
  combineMixedOptions,
  type DslNode,
  type DslValue,
  dslValueToJson,
  type EvalScope,
  evalBoolExpr,
  type JsonObject,
  type JsonValue,
  resolveVarPath,
  type SurfaceSummary,
  splitPathLine,
  webAddress,
} from "@moonvane/dsl";
import { type CSSProperties, type MouseEvent, type ReactNode, useContext, useEffect, useId, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Badge } from "./Badge.js";
import { ChartNode } from "./ChartNode.js";
import { DiagramNode } from "./DiagramNode.js";
import { DrawingNode } from "./DrawingNode.js";
import { CodeNode, SparklineNode, TableNode } from "./data-primitives.js";
import { FramePins, pinHandlers } from "./FramePins.js";
import { Icon } from "./Icon.js";
import { Prose } from "./Prose.js";
import { QuestionList } from "./Questions.js";
import { SandboxNode } from "./SandboxNode.js";
import { Level, Score } from "./Score.js";
import { SectionWorker } from "./SectionWorker.js";
import { Empty } from "./States.js";
import { SurfaceLink } from "./SurfaceLink.js";
import { SourceReviewContext } from "./source-review-context.js";
import type { DiffMark, SurfaceStateApi } from "./state.js";
import { TabList } from "./TabList.js";

export type HostActionVerb = "open-file" | "open-review" | "copy" | "refresh";

export type RenderCtx = {
  surface: DslNode;
  summary: SurfaceSummary;
  data: JsonObject;
  state: SurfaceStateApi;
  diffMarks: ReadonlyMap<string, DiffMark>;
  onAgentAction: (name: string, payload: JsonValue | undefined) => void;
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
  onAcceptRecommended: () => void;
  /** Opens the file a frame or part names as its `source`; none where the host can't open files, such as History. */
  onOpenSource: ((source: string) => void) | undefined;
  readOnly?: boolean;
  /** True while Claude is still writing the surface, so its last line may be half there. */
  streaming?: boolean;
  /** True until the surface Claude writes is opened. What the user writes in it before that would be lost. */
  preview?: boolean;
  /** True while Previous shows the old revision. The draft belongs to the new one. */
  viewingPrevious?: boolean;
  item?: JsonValue;
  index?: number;
  /** The `$index` of each enclosing `each` item, as `[0][2]`, so a comment inside a loop names its item. */
  itemPath?: string;
  /** True inside a `frame`, where what is drawn is a picture of an app. */
  mockup?: boolean;
};

const MAX_EACH_ITEMS = 500;

export function scopeOf(ctx: RenderCtx): EvalScope {
  return {
    data: ctx.data,
    ui: ctx.state.draft.ui,
    ...(ctx.item !== undefined ? { item: ctx.item } : {}),
    ...(ctx.index !== undefined ? { index: ctx.index } : {}),
  };
}

function strOf(v: DslValue | undefined): string | undefined {
  if (!v) return undefined;
  if (v.kind === "string" || v.kind === "ident") return v.value;
  return undefined;
}

export function resolvedStrOf(v: DslValue | undefined, scope: EvalScope): string | undefined {
  if (!v) return undefined;
  if (v.kind === "var") {
    const val = resolveVarPath(scope, v.root, v.path);
    return val === undefined || val === null ? undefined : String(val);
  }
  return strOf(v);
}

function numOf(v: DslValue | undefined): number | undefined {
  return v?.kind === "number" ? v.value : undefined;
}

function boolOf(v: DslValue | undefined): boolean {
  return v?.kind === "boolean" ? v.value : false;
}

function listStringsOf(v: DslValue | undefined): string[] {
  if (v?.kind !== "list") return [];
  return v.items.map((item) => String(dslValueToJson(item)));
}

export function resolveValue(v: DslValue | undefined, scope: EvalScope): JsonValue | undefined {
  if (!v) return undefined;
  if (v.kind === "var") return resolveVarPath(scope, v.root, v.path);
  return dslValueToJson(v);
}

/** The page a row or button opens; null while Claude is still writing it, since the address may be half there. */
function linkOf(node: DslNode, ctx: RenderCtx): string | null {
  return ctx.streaming ? null : webAddress(resolveValue(node.props.href, scopeOf(ctx)));
}

export function nodeAttrs(node: DslNode, ctx: RenderCtx): Record<string, string | undefined> {
  const scope = scopeOf(ctx);
  const diff = ctx.state.draft.showDiff && node.id ? ctx.diffMarks.get(node.id) : undefined;
  return {
    "data-node-id": node.id,
    "data-gap": strOf(node.props.gap),
    "data-pad": strOf(node.props.pad),
    "data-tone": resolvedStrOf(node.props.tone, scope),
    "data-surface": strOf(node.props.surface),
    "data-density": strOf(node.props.density),
    "data-align": strOf(node.props.align),
    "data-diff": diff,
  };
}

function runAction(action: DslValue | undefined, ctx: RenderCtx): void {
  if (action?.kind !== "call") return;
  const scope = scopeOf(ctx);
  if (action.name === "set" || action.name === "toggle") {
    ctx.state.runUiCall(action, scope);
    return;
  }
  if (action.name === "emit") {
    const name = resolvedStrOf(action.args[0], scope);
    if (!name) return;
    const payload = action.args[1] ? resolveValue(action.args[1], scope) : undefined;
    ctx.onAgentAction(name, payload);
    return;
  }
  if (action.name === "refresh") ctx.onHostAction("refresh", []);
  if (action.name === "open-file" || action.name === "open-review" || action.name === "copy") {
    const resolved = action.args.map((arg) => resolveValue(arg, scope) ?? null);
    ctx.onHostAction(action.name, resolved);
  }
}

/** What a comment or copy edit on this node names: its id, and inside `each` its item, such as `snippet[1]`. */
export function itemTargetOf(id: string | undefined, ctx: RenderCtx): string | undefined {
  return id ? `${id}${ctx.itemPath ?? ""}` : undefined;
}

/** In Comment mode, how to comment on a node that is covered as a whole. */
function wholeCommentOf(id: string | undefined, ctx: RenderCtx) {
  const nodeId = itemTargetOf(id, ctx);
  const { draft, setActiveCommentTarget } = ctx.state;
  if (!nodeId || ctx.readOnly || draft.mode !== "comment") return undefined;
  return { open: () => setActiveCommentTarget(nodeId), noted: Boolean(draft.comments[nodeId]) };
}

function CommentPin({ nodeId: id, ctx }: { nodeId: string | undefined; ctx: RenderCtx }) {
  const nodeId = itemTargetOf(id, ctx);
  if (!nodeId) return null;
  const note = ctx.state.draft.comments[nodeId];
  const isCommentMode = ctx.state.draft.mode === "comment";
  if (!note && !isCommentMode) return null;

  return (
    <button
      type="button"
      className="kd-surf-pin"
      data-has-note={note ? "true" : undefined}
      aria-label={note ? `Edit comment on ${nodeId}` : `Comment on ${nodeId}`}
      title={note ?? `Comment on @${nodeId}`}
      onClick={(e: MouseEvent) => {
        e.stopPropagation();
        ctx.state.setActiveCommentTarget(nodeId);
      }}
    >
      {note ? "●" : "+"}
    </button>
  );
}

export function renderChildren(nodes: readonly DslNode[], ctx: RenderCtx): ReactNode {
  return nodes.map((child, idx) => <NodeView key={child.id ?? `${child.kind}-${idx}`} node={child} ctx={ctx} />);
}

/**
 * The file a frame or part mocks up, as its head: opens it in the editor, or only names it where nothing can, with
 * Review changes once the session has changed it.
 */
function SourceHead({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const reviewOf = useContext(SourceReviewContext);
  const source = strOf(node.props.source);
  if (!source) return null;
  const { path, line } = splitPathLine(source);
  const name = `${path.split("/").at(-1)}${line === null ? "" : `:${line}`}`;
  // While Claude is still writing it, the path may be half there.
  const open = ctx.streaming ? undefined : ctx.onOpenSource;
  const review = ctx.streaming ? null : reviewOf(source);
  return (
    <div className="kd-surf-source">
      {open ? (
        <button
          type="button"
          className="kd-surf-source-link"
          aria-label={`Open ${source} in Antigravity`}
          title={`Open ${source} in Antigravity`}
          onClick={(e: MouseEvent) => {
            e.stopPropagation();
            open(source);
          }}
        >
          {name}
        </button>
      ) : (
        <span title={source}>{name}</span>
      )}
      {review && (
        <button
          type="button"
          className="kd-surf-source-link"
          aria-label={`Review changes to ${path}`}
          onClick={(e: MouseEvent) => {
            e.stopPropagation();
            review();
          }}
        >
          Review changes
        </button>
      )}
    </div>
  );
}

function FrameNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const kit = strOf(node.props.kit) ?? "kladler";
  const rawWidth = node.props.width;
  const preset = ctx.state.draft.viewport;
  const widthPx = preset !== "fit" ? preset : numOf(rawWidth);
  const rawTheme = ctx.state.draft.frameTheme !== "auto" ? ctx.state.draft.frameTheme : strOf(node.props.theme);
  const dataTheme = rawTheme === "light" ? "latte" : rawTheme === "dark" ? "mocha" : undefined;

  const style: CSSProperties = {};
  if (widthPx) style.maxWidth = `${widthPx}px`;
  for (const [k, v] of Object.entries(ctx.state.draft.tokens)) {
    if (k.startsWith("--")) (style as Record<string, string>)[k] = v;
  }

  const target = itemTargetOf(node.id, ctx);
  return (
    <div
      className="kd-surf-frame"
      data-kit={kit}
      data-theme={dataTheme}
      style={style}
      {...nodeAttrs(node, ctx)}
      {...pinHandlers(target, ctx)}
    >
      <SourceHead node={node} ctx={ctx} />
      <CommentPin nodeId={node.id} ctx={ctx} />
      {renderChildren(node.children, { ...ctx, mockup: true })}
      <FramePins target={target} ctx={ctx} />
    </div>
  );
}

function InlineCopyField({
  id,
  value,
  multiline,
  onChange,
  onDone,
}: {
  id: string;
  value: string;
  multiline: boolean;
  onChange: (next: string) => void;
  onDone?: () => void;
}) {
  if (multiline) {
    return (
      <textarea
        className="kd-surf-inline-input kd-surf-inline-textarea"
        aria-label={`Edit ${id}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onDone}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone?.();
        }}
      />
    );
  }
  return (
    <input
      type="text"
      className="kd-surf-inline-input"
      aria-label={`Edit ${id}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "Escape") onDone?.();
      }}
    />
  );
}

/** For a moment after a press that tells Claude, so a double click tells it once. */
export function useTransientPending(ms = 450): [boolean, () => void] {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(false), ms);
    return () => clearTimeout(timer);
  }, [pending, ms]);
  return [pending, () => setPending(true)];
}

function EditableCopyTrigger({ text, hint, onStartEdit }: { text: string; hint: string; onStartEdit: () => void }) {
  return (
    <button
      type="button"
      className="kd-surf-editable-trigger"
      data-editable="true"
      title={hint}
      onDoubleClick={onStartEdit}
    >
      {text}
    </button>
  );
}

function TextNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const role = strOf(node.props.role) ?? "body";
  const baseVal = node.props.value ? resolveValue(node.props.value, scope) : resolveValue(node.args[0], scope);
  const original = baseVal === undefined || baseVal === null ? "" : String(baseVal);
  const id = itemTargetOf(node.id, ctx);
  const edited = id ? ctx.state.draft.edits[id]?.after : undefined;
  const display = edited ?? original;
  const editable = boolOf(node.props.editable) && !ctx.readOnly && Boolean(id);
  const [localEditing, setLocalEditing] = useState(false);

  if (editable && id && (ctx.state.draft.mode === "edit" || localEditing)) {
    return (
      <span className="kd-surf-text-edit-wrap" {...nodeAttrs(node, ctx)}>
        <InlineCopyField
          id={id}
          value={display}
          multiline={display.includes("\n") || original.includes("\n")}
          onChange={(next) => ctx.state.setEdit(id, original, next)}
          onDone={() => setLocalEditing(false)}
        />
      </span>
    );
  }

  return (
    <span
      className="kd-surf-text"
      data-role={role}
      data-edited={edited !== undefined && edited !== original ? "true" : undefined}
      {...nodeAttrs(node, ctx)}
    >
      {editable ? (
        <EditableCopyTrigger
          text={display}
          hint="Double-click to edit copy"
          onStartEdit={() => setLocalEditing(true)}
        />
      ) : (
        <Prose text={display} />
      )}
      <CommentPin nodeId={node.id} ctx={ctx} />
    </span>
  );
}

function resolveButtonVariant(raw: string): "primary" | "quiet" | "secondary" {
  if (raw === "primary") return "primary";
  if (raw === "ghost") return "quiet";
  return "secondary";
}

function readButtonMeta(node: DslNode, ctx: RenderCtx) {
  const scope = scopeOf(ctx);
  const id = itemTargetOf(node.id, ctx);
  const originalLabel = resolvedStrOf(node.props.label, scope) ?? resolvedStrOf(node.args[0], scope) ?? "";
  const label = (id ? ctx.state.draft.edits[id]?.after : undefined) ?? originalLabel;
  const iconName = resolvedStrOf(node.props.icon, scope);
  const rawVariant = resolvedStrOf(node.props.variant, scope) ?? "outline";
  const kbd = strOf(node.props.kbd);
  const tooltip = resolvedStrOf(node.props.tooltip, scope);
  const href = linkOf(node, ctx);
  // A link whose data holds no web address has nothing to open.
  const disabled = Boolean(resolveValue(node.props.disabled, scope)) || (node.props.href !== undefined && !href);
  const editable = boolOf(node.props.editable) && !ctx.readOnly && Boolean(id);
  const action = node.props["on-click"];
  const isEmit = action?.kind === "call" && action.name === "emit";
  return { id, originalLabel, label, iconName, rawVariant, kbd, tooltip, disabled, editable, action, isEmit, href };
}

function handleButtonClick(
  m: ReturnType<typeof readButtonMeta>,
  ctx: RenderCtx,
  detail: number,
  triggerPending: () => void,
): void {
  if (m.editable && detail >= 2) return;
  if (m.isEmit && !ctx.readOnly && !m.editable) triggerPending();
  runAction(m.action, ctx);
}

function buttonPropsOf(m: ReturnType<typeof readButtonMeta>, pending: boolean) {
  return {
    variant: resolveButtonVariant(m.rawVariant),
    ...(m.kbd ? { kbd: m.kbd } : {}),
    title: m.editable ? "Double-click to edit label" : m.tooltip,
    "aria-label": !m.label ? (m.tooltip ?? m.iconName) : undefined,
    "aria-busy": pending || undefined,
    disabled: m.disabled || (pending && !m.editable),
    "data-editable": m.editable ? "true" : undefined,
  };
}

function ButtonNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const m = readButtonMeta(node, ctx);
  const [localEditing, setLocalEditing] = useState(false);
  const [pending, triggerPending] = useTransientPending();

  if (m.editable && m.id && (ctx.state.draft.mode === "edit" || localEditing)) {
    const id = m.id;
    return (
      <span className="kd-surf-btn-wrap" {...nodeAttrs(node, ctx)}>
        <InlineCopyField
          id={id}
          value={m.label}
          multiline={false}
          onChange={(next) => ctx.state.setEdit(id, m.originalLabel, next)}
          onDone={() => setLocalEditing(false)}
        />
      </span>
    );
  }

  const face = (
    <>
      {m.iconName && <Icon name={m.iconName} />}
      {pending ? `${m.label}…` : m.label}
    </>
  );
  return (
    <span
      className="kd-surf-btn-wrap"
      data-danger={m.rawVariant === "danger" ? "true" : undefined}
      {...nodeAttrs(node, ctx)}
    >
      {m.href && !m.disabled ? (
        <SurfaceLink
          className="kd-button"
          data-variant={resolveButtonVariant(m.rawVariant)}
          aria-label={m.label ? undefined : (m.tooltip ?? m.iconName)}
          href={m.href}
          title={m.tooltip}
        >
          {face}
          {m.kbd && <Kbd keys={m.kbd} />}
        </SurfaceLink>
      ) : (
        <Button
          {...buttonPropsOf(m, pending)}
          onDoubleClick={m.editable ? () => setLocalEditing(true) : undefined}
          onClick={(e) => handleButtonClick(m, ctx, e.detail, triggerPending)}
        >
          {face}
        </Button>
      )}
      <CommentPin nodeId={node.id} ctx={ctx} />
    </span>
  );
}

function TabsNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope: EvalScope = { data: ctx.data, ui: ctx.state.draft.ui };
  const bind = node.props.bind;
  const items = listStringsOf(node.props.items);
  const current = bind?.kind === "var" ? String(resolveVarPath(scope, bind.root, bind.path) ?? items[0] ?? "") : "";
  const show = (item: string) => {
    if (bind?.kind === "var" && bind.root === "ui") ctx.state.setUiKey(bind.path, item);
  };

  return <TabList label={node.id ?? "Tabs"} items={items} shown={current} onShow={show} attrs={nodeAttrs(node, ctx)} />;
}

type FieldProps = {
  node: DslNode;
  ctx: RenderCtx;
  label: string;
  val: JsonValue | undefined;
  setBound: (next: JsonValue) => void;
};

function SliderField({ node, ctx, label, val, setBound }: FieldProps) {
  const min = numOf(node.props.min) ?? 0;
  const max = numOf(node.props.max) ?? 100;
  const step = numOf(node.props.step) ?? 1;
  const num = typeof val === "number" ? val : min;
  const share = max > min ? Math.min(1, Math.max(0, (num - min) / (max - min))) : 0;
  return (
    <label className="kd-surf-field" {...nodeAttrs(node, ctx)}>
      <span className="kd-surf-field-label">
        <span>{label}</span> <span className="kd-surf-mono">{num}</span>
      </span>
      <input
        type="range"
        className="kd-surf-slider"
        style={{ "--share": share } as CSSProperties}
        min={min}
        max={max}
        step={step}
        value={num}
        onChange={(e) => setBound(Number(e.target.value))}
      />
    </label>
  );
}

/** A field whose label says it narrows something down starts with a magnifier. */
const SEARCHES = /^(filter|find|search)\b/i;

function TextField({ node, ctx, label, val, setBound }: FieldProps) {
  const placeholder = strOf(node.props.placeholder);
  if (boolOf(node.props.multiline)) {
    return (
      <label className="kd-surf-field" {...nodeAttrs(node, ctx)}>
        <span className="kd-surf-field-label">{label}</span>
        <textarea
          className="kd-surf-input"
          placeholder={placeholder}
          value={String(val ?? "")}
          onChange={(e) => setBound(e.target.value)}
        />
      </label>
    );
  }
  // A mockup's field has only what Claude drew in it.
  const searches = !ctx.mockup && SEARCHES.test(label);
  return (
    <label className="kd-surf-field" {...nodeAttrs(node, ctx)}>
      <span className="kd-surf-field-label">{label}</span>
      <span className="kd-surf-field-box" data-icon={searches ? "start" : undefined}>
        {searches && <Icon name="search" />}
        <input
          type="text"
          className="kd-surf-input"
          placeholder={placeholder}
          value={String(val ?? "")}
          onChange={(e) => setBound(e.target.value)}
        />
      </span>
    </label>
  );
}

function ControlNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope: EvalScope = { data: ctx.data, ui: ctx.state.draft.ui };
  const bind = node.props.bind;
  const label = strOf(node.props.label) ?? strOf(node.args[0]) ?? node.id ?? node.kind;
  const val = bind?.kind === "var" ? resolveVarPath(scope, bind.root, bind.path) : undefined;
  const setBound = (next: JsonValue): void => {
    if (bind?.kind === "var" && bind.root === "ui") ctx.state.setUiKey(bind.path, next);
  };

  if (node.kind === "toggle") {
    return (
      <label className="kd-surf-toggle" {...nodeAttrs(node, ctx)}>
        <input
          type="checkbox"
          // biome-ignore lint/a11y/useAriaPropsForRole: a checkbox says whether it is on itself; aria-checked would say it twice.
          role="switch"
          className="kd-surf-switch"
          checked={Boolean(val)}
          onChange={(e) => setBound(e.target.checked)}
        />
        <span>{label}</span>
      </label>
    );
  }
  if (node.kind === "select") {
    const opts = listStringsOf(node.props.options);
    return (
      <label className="kd-surf-field" {...nodeAttrs(node, ctx)}>
        <span className="kd-surf-field-label">{label}</span>
        <span className="kd-surf-field-box" data-icon="end">
          <select
            className="kd-surf-select"
            value={String(val ?? opts[0] ?? "")}
            onChange={(e) => setBound(e.target.value)}
          >
            {opts.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" />
        </span>
      </label>
    );
  }
  const field = { node, ctx, label, val, setBound };
  return node.kind === "slider" ? <SliderField {...field} /> : <TextField {...field} />;
}

/** The most steps you can still count at a glance; more are a bar. */
const MAX_STEPS = 12;

function ProgressNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const rawVal = resolveValue(node.props.value, scope);
  const rawMax = resolveValue(node.props.max, scope);
  const value = typeof rawVal === "number" ? rawVal : 0;
  const max = typeof rawMax === "number" && rawMax > 0 ? rawMax : 100;
  const label = resolvedStrOf(node.props.label, scope) ?? resolvedStrOf(node.args[0], scope) ?? "Progress";

  const done = value >= max;

  return (
    <div className="kd-surf-progress" data-done={done || undefined} {...nodeAttrs(node, ctx)}>
      <ProgressBar label={label} value={value} max={max} ticked={done && !ctx.mockup} />
    </div>
  );
}

/** A progress bar under its label and count, in a `kd-surf-progress`: in steps while they can be counted at a glance. */
export function ProgressBar(props: { label: string; value: number; max: number; ticked?: boolean }) {
  const { label, value, max, ticked } = props;
  const stepped = max <= MAX_STEPS && Number.isInteger(max) && Number.isInteger(value);
  return (
    <>
      <div className="kd-surf-progress-head">
        <span className="kd-surf-progress-label">{label}</span>
        <span className="kd-surf-progress-count">
          {ticked && <Icon name="check" />}
          <strong>{value}</strong> of {max}
        </span>
      </div>
      <progress
        className="kd-surf-progress-bar"
        data-steps={stepped ? max : undefined}
        style={stepped ? ({ "--steps": max } as CSSProperties) : undefined}
        value={value}
        max={max}
        aria-label={label}
        aria-valuetext={`${value} of ${max}`}
      />
    </>
  );
}

/** A row's icon in its tile, and its title over the subtitle. */
export function RowWords(props: { icon?: ReactNode; title: ReactNode; subtitle?: ReactNode }) {
  const { icon, title, subtitle } = props;
  return (
    <>
      {icon && <span className="kd-surf-row-icon">{icon}</span>}
      <span className="kd-surf-row-body">
        <span className="kd-surf-row-title">{title}</span>
        {subtitle && <span className="kd-surf-row-sub">{subtitle}</span>}
      </span>
    </>
  );
}

/** What a row says: its icon, its title over the subtitle, how it stands and its key. */
function RowContent({ node, ctx, href }: { node: DslNode; ctx: RenderCtx; href: string | null }) {
  const scope = scopeOf(ctx);
  const title = resolvedStrOf(node.props.title, scope) ?? resolvedStrOf(node.args[0], scope) ?? "";
  const subtitle = resolvedStrOf(node.props.subtitle, scope);
  const icon = resolvedStrOf(node.props.icon, scope);
  const badge = resolvedStrOf(node.props.badge, scope);
  const kbd = strOf(node.props.kbd);
  const bareEnd = !badge && !kbd && node.children.length === 0;
  return (
    <>
      <RowWords
        icon={icon && <Icon name={icon} />}
        title={href ? <LinkTitle title={title} /> : <Prose text={title} />}
        subtitle={subtitle && <Prose text={subtitle} />}
      />
      {badge && <Badge tone={resolvedStrOf(node.props.tone, scope)}>{badge}</Badge>}
      {kbd && <Kbd keys={kbd} />}
      {node.props["on-click"] && !href && bareEnd && <Icon name="chevron-right" />}
    </>
  );
}

function RowNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const action = node.props["on-click"];
  const href = linkOf(node, ctx);
  const content = <RowContent node={node} ctx={ctx} href={href} />;
  return (
    <div className="kd-surf-row" data-clicks={Boolean(action || href) || undefined} {...nodeAttrs(node, ctx)}>
      {href ? (
        <SurfaceLink className="kd-surf-row-main" href={href}>
          {content}
        </SurfaceLink>
      ) : action ? (
        <button type="button" className="kd-surf-row-main" onClick={() => runAction(action, ctx)}>
          {content}
        </button>
      ) : (
        <div className="kd-surf-row-main">{content}</div>
      )}
      {/* Beside what the row does: a click on a control in it is the control's. */}
      {node.children.length > 0 && <span className="kd-surf-row-beside">{renderChildren(node.children, ctx)}</span>}
      <CommentPin nodeId={node.id} ctx={ctx} />
    </div>
  );
}

const letters = new Intl.Segmenter();

/** A title that opens a web page. Its mark holds on to the last letter, so it never starts a line alone. */
export function LinkTitle({ title }: { title: string }) {
  // A letter as the reader sees it: an emoji is several code units, which cut apart are broken characters.
  const last = [...letters.segment(title)].at(-1)?.index ?? 0;
  return (
    <>
      {title.slice(0, last)}
      <span className="kd-surf-row-last">
        {title.slice(last)}
        <Icon name="external-link" />
      </span>
    </>
  );
}

function RecommendNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const choice = strOf(node.args[0]) ?? strOf(node.props.choice) ?? "";
  const confidence = strOf(node.props.confidence) ?? "medium";
  const why = strOf(node.props.why) ?? strOf(node.args[1]) ?? "";
  const cost = strOf(node.props.cost);
  const title = ctx.summary.choices.find((c) => c.id === choice)?.title ?? choice;

  return (
    <aside
      className="kd-surf-recommend"
      data-confidence={confidence}
      aria-label="Recommendation"
      {...nodeAttrs(node, ctx)}
    >
      <Icon name="sparkles" />
      <div className="kd-surf-recommend-main">
        <div className="kd-surf-recommend-copy">
          <div className="kd-surf-recommend-head">
            <strong>Claude recommends {title}</strong>
            <Level level={confidence}>{`${confidence} confidence`}</Level>
          </div>
          {why && (
            <p>
              <Prose text={why} />
            </p>
          )}
          {cost && (
            <p>
              <b>Cost</b> <Prose text={cost} />
            </p>
          )}
        </div>
        {!ctx.readOnly && (
          <Button variant="secondary" kbd="↵" onClick={ctx.onAcceptRecommended}>
            Accept
          </Button>
        )}
      </div>
    </aside>
  );
}

function MixPartBar({
  parts,
  choices,
  ctx,
}: {
  parts: readonly string[];
  choices: SurfaceSummary["choices"];
  ctx: RenderCtx;
}) {
  if (parts.length === 0 || choices.length < 2) return null;
  return (
    <section className="kd-surf-mix-bar" aria-label="Mix and match parts">
      <span className="kd-surf-mix-label">Mix parts</span>
      {parts.map((part) => (
        <label key={part} className="kd-surf-mix-pick">
          <span>{part}</span>
          <span className="kd-surf-field-box" data-icon="end">
            <select
              className="kd-surf-select"
              aria-label={`Option for ${part}`}
              value={ctx.state.draft.mix[part] ?? ctx.state.draft.picks[0] ?? choices[0]?.id ?? ""}
              onChange={(e) => ctx.state.setMixPart(part, e.target.value)}
            >
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" />
          </span>
        </label>
      ))}
      <Button variant="quiet" onClick={ctx.state.toggleCombined}>
        {ctx.state.draft.showCombined ? "Show options" : "Show combined"}
      </Button>
    </section>
  );
}

/** What Show combined draws instead of the options, or null while the options are shown. */
export function combinedOption(node: DslNode, ctx: RenderCtx): DslNode | null {
  const base =
    ctx.state.draft.picks[0] ?? ctx.summary.recommended ?? node.children.find((c) => c.kind === "option")?.id;
  return boolOf(node.props.mixable) && ctx.state.draft.showCombined && base
    ? combineMixedOptions(ctx.surface, base, ctx.state.draft.mix)
    : null;
}

function OptionsNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const layout = strOf(node.props.layout) ?? "rows";
  const multi = boolOf(node.props.multi);
  const mixable = boolOf(node.props.mixable);
  const optionNodes = node.children.filter((c) => c.kind === "option");
  // Not the surface's id: two drawings of one surface would share a radio group, and one's pick would clear the other's.
  const group = useId();

  const baseId = ctx.state.draft.picks[0] ?? ctx.summary.recommended ?? optionNodes[0]?.id;
  const combined = combinedOption(node, ctx);

  const optionItems = optionNodes.map((opt, idx) => (
    <OptionCard
      key={opt.id ?? `${opt.kind}-${idx}`}
      node={opt}
      index={idx}
      group={multi ? undefined : group}
      ctx={ctx}
    />
  ));

  return (
    <div className="kd-surf-options-wrap" {...nodeAttrs(node, ctx)}>
      {mixable && <MixPartBar parts={ctx.summary.parts} choices={ctx.summary.choices} ctx={ctx} />}
      {combined ? (
        // An option like the ones it is made of, and picked, so what is in it is drawn as in those.
        <section className="kd-surf-option kd-surf-combined" data-picked="true" aria-label="Combined preview">
          <div className="kd-surf-combined-head">
            <span>Combined preview</span>
            <span className="kd-surf-combined-base">
              on {ctx.summary.choices.find((c) => c.id === baseId)?.title ?? baseId}
            </span>
          </div>
          {renderChildren(combined.children, ctx)}
        </section>
      ) : multi ? (
        <fieldset className="kd-surf-options kd-surf-fieldset" data-layout={layout} aria-label="Options">
          {optionItems}
        </fieldset>
      ) : (
        <div className="kd-surf-options" data-layout={layout} role="radiogroup" aria-label="Options">
          {optionItems}
        </div>
      )}
    </div>
  );
}

type OptionCardProps = {
  node: DslNode;
  index: number;
  /** The radio group's name; none when several can be picked. */
  group: string | undefined;
  ctx: RenderCtx;
};

function OptionCard({ node, index, group, ctx }: OptionCardProps) {
  const optId = node.id ?? strOf(node.args[0]) ?? String(index + 1);
  const title = strOf(node.props.title) ?? optId;
  const recommended = boolOf(node.props.recommended);
  const picked = ctx.state.draft.picks.includes(optId);
  const pros = listStringsOf(node.props.pros);
  const cons = listStringsOf(node.props.cons);

  return (
    <section className="kd-surf-option" data-picked={picked ? "true" : undefined} {...nodeAttrs(node, ctx)}>
      <div className="kd-surf-option-head">
        <label className="kd-surf-option-pick">
          <input
            type={group ? "radio" : "checkbox"}
            name={group}
            checked={picked}
            onChange={() => ctx.state.togglePick(optId, !group)}
          />
          <span className="kd-surf-option-name">
            <span className="kd-surf-option-title">{title}</span>
            {recommended && (
              <Badge tone="accent">
                <Icon name="sparkles" />
                Recommended
              </Badge>
            )}
          </span>
          {index < 9 && <Kbd keys={String(index + 1)} />}
        </label>
        <CommentPin nodeId={node.id} ctx={ctx} />
      </div>
      {(pros.length > 0 || cons.length > 0) && (
        <ul className="kd-surf-pros-cons">
          {pros.map((p) => (
            <li key={`p-${p}`} data-side="pro">
              <Icon name="plus" />
              <span>
                <span className="kd-sr-only">Pro: </span>
                <Prose text={p} />
              </span>
            </li>
          ))}
          {cons.map((c) => (
            <li key={`c-${c}`} data-side="con">
              <Icon name="minus" />
              <span>
                <span className="kd-sr-only">Con: </span>
                <Prose text={c} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="kd-surf-option-body">{renderChildren(node.children, ctx)}</div>
    </section>
  );
}

/** Claude's starting score for a cell, from `{ [optionId]: number[] }` in criteria order; 0, no score, when it isn't on the scale. */
function seededScore(seeded: JsonValue | undefined, choiceId: string, index: number, scale: number): number {
  if (seeded === null || typeof seeded !== "object" || Array.isArray(seeded)) return 0;
  const row = seeded[choiceId];
  const score = Array.isArray(row) ? row[index] : undefined;
  return typeof score === "number" && Number.isInteger(score) && score >= 1 && score <= scale ? score : 0;
}

function MatrixNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const criteria = listStringsOf(node.props.criteria);
  const scale = Math.max(2, Math.min(10, numOf(node.props.scale) ?? 5));
  const choices = ctx.summary.choices;
  const seeded = resolveValue(node.props.scores, scopeOf(ctx));
  if (criteria.length === 0 || choices.length === 0) return null;

  return (
    <div className="kd-surf-matrix-wrap" data-many={criteria.length > 3 || undefined} {...nodeAttrs(node, ctx)}>
      <table className="kd-surf-matrix" aria-label="Scoring matrix">
        <thead>
          <tr>
            <th scope="col">Option</th>
            {criteria.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {choices.map((choice) => (
            <tr key={choice.id}>
              <th scope="row">{choice.title}</th>
              {criteria.map((criterion, index) => {
                const start = seededScore(seeded, choice.id, index, scale);
                // The draft belongs to the current revision, so Previous and History show only what Claude sent.
                const own = ctx.readOnly ? undefined : ctx.state.draft.scores[choice.id]?.[criterion];
                return (
                  <td key={criterion} data-label={criterion}>
                    <Score
                      label={`Score ${choice.title} on ${criterion}`}
                      start={start}
                      own={own}
                      scale={scale}
                      disabled={ctx.readOnly}
                      onScore={(score) => ctx.state.setScore(choice.id, criterion, score)}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ApprovalNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const tool = strOf(node.props.tool) ?? "Action";
  const risk = strOf(node.props.risk) ?? "medium";
  const tone = risk === "high" ? "danger" : risk === "low" ? "ok" : "warn";

  return (
    <section className="kd-surf-approval" data-risk={risk} aria-label={`Approve ${tool}`} {...nodeAttrs(node, ctx)}>
      <header className="kd-surf-approval-head">
        <Icon name={risk === "high" ? "shield-alert" : "shield"} />
        <span className="kd-surf-approval-title">
          <strong>Approve {tool}?</strong>
          <Level level={risk} tone={tone}>{`${risk} risk`}</Level>
        </span>
      </header>
      <div className="kd-surf-approval-body">{renderChildren(node.children, ctx)}</div>
    </section>
  );
}

function CodeOrDiffNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  return (
    <CodeNode
      node={node}
      ctx={ctx}
      scope={scopeOf(ctx)}
      attrs={nodeAttrs(node, ctx)}
      headerPin={<CommentPin nodeId={node.id} ctx={ctx} />}
    />
  );
}

function CardNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const id = itemTargetOf(node.id, ctx);
  const originalTitle = resolvedStrOf(node.props.title, scope) ?? resolvedStrOf(node.args[0], scope);
  const title = (id ? ctx.state.draft.edits[id]?.after : undefined) ?? originalTitle;
  const subtitle = resolvedStrOf(node.props.subtitle, scope);
  const editable = boolOf(node.props.editable) && !ctx.readOnly && Boolean(id) && originalTitle !== undefined;
  const [localEditing, setLocalEditing] = useState(false);
  const isEditingTitle =
    editable && id !== undefined && originalTitle !== undefined && (ctx.state.draft.mode === "edit" || localEditing);

  return (
    <section className="kd-surf-card" {...nodeAttrs(node, ctx)}>
      {(title || subtitle) && (
        <header className="kd-surf-card-head">
          {isEditingTitle ? (
            <InlineCopyField
              id={id}
              value={title ?? ""}
              multiline={false}
              onChange={(next) => ctx.state.setEdit(id, originalTitle, next)}
              onDone={() => setLocalEditing(false)}
            />
          ) : (
            title && (
              <strong>
                {editable ? (
                  <EditableCopyTrigger
                    text={title}
                    hint="Double-click to edit title"
                    onStartEdit={() => setLocalEditing(true)}
                  />
                ) : (
                  title
                )}
              </strong>
            )
          )}
          {subtitle && <span className="kd-surf-muted">{subtitle}</span>}
          <CommentPin nodeId={node.id} ctx={ctx} />
        </header>
      )}
      <SectionWorker node={node} readOnly={ctx.readOnly} />
      <div className="kd-surf-card-body">{renderChildren(node.children, ctx)}</div>
    </section>
  );
}

function DisclosureNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const title = resolvedStrOf(node.props.title, scope) ?? resolvedStrOf(node.args[0], scope) ?? "Details";
  const defaultOpen = node.props.open ? Boolean(resolveValue(node.props.open, scope)) : false;
  return (
    <div className="kd-surf-disclosure-wrap" {...nodeAttrs(node, ctx)}>
      <details className="kd-surf-disclosure" open={defaultOpen || undefined}>
        <summary className="kd-surf-disclosure-summary">
          {!ctx.mockup && <Icon name="chevron-right" />}
          <span>{title}</span>
        </summary>
        <div className="kd-surf-disclosure-body">{renderChildren(node.children, ctx)}</div>
      </details>
      <CommentPin nodeId={node.id} ctx={ctx} />
    </div>
  );
}

function PopoverNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const openProp = node.props.open;
  if (openProp && !resolveValue(openProp, scope)) return null;
  return (
    <section className="kd-surf-popover" aria-label={node.id ?? "Popover"} {...nodeAttrs(node, ctx)}>
      {renderChildren(node.children, ctx)}
    </section>
  );
}

function StackNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const wrap = node.kind === "hstack" && boolOf(node.props.wrap) ? "true" : undefined;
  return (
    <div className={`kd-surf-${node.kind}`} data-wrap={wrap} {...nodeAttrs(node, ctx)}>
      {node.kind === "part" && <SourceHead node={node} ctx={ctx} />}
      {node.kind === "part" && <SectionWorker node={node} readOnly={ctx.readOnly} />}
      {renderChildren(node.children, ctx)}
    </div>
  );
}

function BadgeNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const val = node.props.value
    ? resolveValue(node.props.value, scope)
    : (resolvedStrOf(node.props.label, scope) ?? resolvedStrOf(node.args[0], scope));
  return (
    <Badge {...nodeAttrs(node, ctx)} tone={resolvedStrOf(node.props.tone, scope)}>
      {String(val ?? "")}
    </Badge>
  );
}

function IconNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const name = resolvedStrOf(node.props.name, scopeOf(ctx)) ?? resolvedStrOf(node.args[0], scopeOf(ctx)) ?? "";
  return (
    <span className="kd-surf-icon-node" {...nodeAttrs(node, ctx)}>
      <Icon name={name} />
    </span>
  );
}

function WhenNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const expr = strOf(node.args[0]) ?? strOf(node.props.expr) ?? "";
  const res = evalBoolExpr(expr, scopeOf(ctx));
  return res.value ? renderChildren(node.children, ctx) : null;
}

function EachNode({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const scope = scopeOf(ctx);
  const sourceVal = resolveValue(node.props.in ?? node.props.from ?? node.args[0], scope);
  const items = Array.isArray(sourceVal) ? sourceVal : [];
  if (items.length === 0) {
    const empty = resolvedStrOf(node.props.empty, scope);
    return empty ? <Empty icon="circle">{empty}</Empty> : null;
  }
  const limit = Math.max(1, Math.min(MAX_EACH_ITEMS, numOf(node.props.limit) ?? MAX_EACH_ITEMS));
  const slice = items.slice(0, limit);
  return (
    <>
      {slice.map((item, idx) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: each loop items may be anonymous JSON primitives or objects
        <div key={`${node.id ?? "each"}-${idx}`} className="kd-surf-each-item">
          {renderChildren(node.children, { ...ctx, item, index: idx, itemPath: `${ctx.itemPath ?? ""}[${idx}]` })}
        </div>
      ))}
      {items.length > limit && <div className="kd-surf-muted">+{items.length - limit} more</div>}
    </>
  );
}

type NodeComponent = (props: { node: DslNode; ctx: RenderCtx }) => ReactNode;

const NODE_RENDERERS: Record<string, NodeComponent> = {
  state: () => null,
  tokens: () => null,
  when: WhenNode,
  each: EachNode,
  table: ({ node, ctx }) => <TableNode node={node} ctx={ctx} scope={scopeOf(ctx)} attrs={nodeAttrs(node, ctx)} />,
  diagram: ({ node, ctx }) => {
    const scope = scopeOf(ctx);
    const bind = node.props.bind;
    const pick =
      bind?.kind === "var" && bind.root === "ui"
        ? {
            picked: resolvedStrOf(bind, scope),
            onPick: (id: string) => ctx.state.setUiKey(bind.path, id),
          }
        : undefined;
    return (
      <DiagramNode
        node={node}
        scope={scope}
        attrs={nodeAttrs(node, ctx)}
        streaming={ctx.streaming ?? false}
        pin={<CommentPin nodeId={node.id} ctx={ctx} />}
        pick={pick}
      />
    );
  },
  drawing: ({ node, ctx }) => (
    <DrawingNode
      node={node}
      scope={scopeOf(ctx)}
      attrs={nodeAttrs(node, ctx)}
      streaming={ctx.streaming ?? false}
      pin={<CommentPin nodeId={node.id} ctx={ctx} />}
      onPress={(action) => runAction(action, ctx)}
    />
  ),
  sandbox: ({ node, ctx }) => (
    <SandboxNode
      node={node}
      scope={scopeOf(ctx)}
      onAction={ctx.readOnly || ctx.preview ? undefined : ctx.onAgentAction}
      attrs={nodeAttrs(node, ctx)}
      streaming={ctx.streaming ?? false}
      pin={<CommentPin nodeId={node.id} ctx={ctx} />}
      comment={wholeCommentOf(node.id, ctx)}
    />
  ),
  chart: ({ node, ctx }) => <ChartNode node={node} scope={scopeOf(ctx)} attrs={nodeAttrs(node, ctx)} />,
  sparkline: ({ node, ctx }) => <SparklineNode node={node} scope={scopeOf(ctx)} attrs={nodeAttrs(node, ctx)} />,
  disclosure: DisclosureNode,
  frame: FrameNode,
  text: TextNode,
  badge: BadgeNode,
  icon: IconNode,
  button: ButtonNode,
  tabs: TabsNode,
  progress: ProgressNode,
  row: RowNode,
  recommend: RecommendNode,
  options: OptionsNode,
  matrix: MatrixNode,
  approval: ApprovalNode,
  code: CodeOrDiffNode,
  diff: CodeOrDiffNode,
  input: ControlNode,
  toggle: ControlNode,
  select: ControlNode,
  slider: ControlNode,
  card: CardNode,
  popover: PopoverNode,
  vstack: StackNode,
  hstack: StackNode,
  part: StackNode,
  divider: ({ node, ctx }) => <hr className="kd-surf-divider" {...nodeAttrs(node, ctx)} />,
  spacer: () => <span className="kd-surf-spacer" aria-hidden="true" />,
  bar: ({ node, ctx }) => (
    <div className="kd-surf-bar" data-pos={strOf(node.props.pos) ?? "top"} {...nodeAttrs(node, ctx)}>
      {renderChildren(node.children, ctx)}
      <CommentPin nodeId={node.id} ctx={ctx} />
    </div>
  ),
  grid: ({ node, ctx }) => {
    const cols = Math.max(1, Math.min(6, numOf(node.props.cols) ?? 2));
    return (
      <div className="kd-surf-grid" style={{ "--cols": cols } as CSSProperties} {...nodeAttrs(node, ctx)}>
        {renderChildren(node.children, ctx)}
      </div>
    );
  },
  split: ({ node, ctx }) => {
    const pct = Math.max(15, Math.min(85, Math.round((numOf(node.props.ratio) ?? 0.5) * 100)));
    return (
      <div className="kd-surf-split-room">
        <div className="kd-surf-split" style={{ "--split": `${pct}%` } as CSSProperties} {...nodeAttrs(node, ctx)}>
          {renderChildren(node.children, ctx)}
        </div>
      </div>
    );
  },
  list: ({ node, ctx }) => {
    // In a loop the rows are data, and in a mockup they are part of the picture.
    if (!ctx.mockup && ctx.itemPath === undefined && asksQuestions(node)) return <QuestionList node={node} ctx={ctx} />;
    const empty = strOf(node.props.empty) ?? "Nothing to show";
    return (
      <div className="kd-surf-list" {...nodeAttrs(node, ctx)}>
        {node.children.length > 0 ? renderChildren(node.children, ctx) : <Empty icon="circle">{empty}</Empty>}
      </div>
    );
  },
};

/** Renders any validated v1 DSL node recursively into native MoonVane UI elements. */
export function NodeView({ node, ctx }: { node: DslNode; ctx: RenderCtx }) {
  const Renderer = NODE_RENDERERS[node.kind];
  if (Renderer) return <Renderer node={node} ctx={ctx} />;
  return (
    <div className="kd-surf-fallback" {...nodeAttrs(node, ctx)}>
      <span className="kd-surf-mono">&lt;{node.kind}&gt;</span>
      {renderChildren(node.children, ctx)}
    </div>
  );
}
