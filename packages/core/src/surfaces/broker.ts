// SurfaceBroker: manages open, waiting, patched, and superseded DSL surfaces for one session.

import {
  applyJsonPatch,
  applySurfacePatch,
  type Diagnostic,
  type DslNode,
  extractSurfaceSummary,
  type FeedName,
  feedPointer,
  type JsonObject,
  type JsonPatchOp,
  type JsonValue,
  type MacroSet,
  NO_MACROS,
  parseAndValidateSurface,
  parsePatch,
  parseReply,
  type SurfaceReply,
  type SurfaceSummary,
  sectionOwners,
  serializeReply,
  surfaceFeeds,
} from "@moonvane/dsl";
import type { StreamChunk } from "@tanstack/ai";
import type { SurfaceOutcome, WaitingSurface } from "../protocol.js";
import type { PendingAsker, PendingEvent, ScreenCancel } from "../session/pending-work.js";
import {
  type SurfaceCloseStatus,
  type SurfaceSnapshotItem,
  surfaceCloseChunk,
  surfaceOpenChunk,
  surfacePatchChunk,
  surfaceStateDeltaChunk,
} from "./agui-events.js";
import type { ShownSurface, StageSurface, SurfaceHistoryRecord, SurfaceRecordStatus } from "./history-store.js";

export type SurfaceOpenInput = {
  dsl: string;
  data?: JsonObject;
  wait?: boolean;
  replaces?: string;
  asker?: PendingAsker;
};

export type SurfaceOpenResult =
  | { ok: false; diagnostics: Diagnostic[] }
  | { ok: true; status: "shown"; id: string; rev: number }
  | { ok: true; status: "sent"; id: string; reply: SurfaceReply; replyDsl: string }
  | { ok: true; status: "action"; id: string; event: string }
  | { ok: true; status: "superseded" | "cancelled"; id: string; reason: string };

export type SurfacePatchResult =
  | { ok: false; diagnostics: Diagnostic[]; missing?: string[] }
  | { ok: true; id: string; rev: number; applied: number; missing: string[]; unseenCode: boolean };

export type SurfaceBrokerEvents = {
  /** Emitted for every AG-UI CUSTOM or STATE_DELTA chunk produced by surface lifecycle changes. */
  onChunk: (chunk: StreamChunk) => void;
  /** Emitted when a blocking surface opens, so main can add it to Needs you. */
  onWaiting?: (surface: WaitingSurface) => void;
  /** Emitted when a blocking surface closes (sent, superseded, or cancelled). */
  onWaitingClosed?: (id: string, outcome: SurfaceOutcome) => void;
  /** Emitted when the user replies to a non-blocking (`wait: false`) surface later. */
  onDetachedReply?: (id: string, reply: SurfaceReply, replyDsl: string) => void;
  /** Emitted when the user triggers a live `emit(...)` action on an open surface. */
  onLiveAction?: (id: string, action: string, payload: unknown, ui?: Record<string, unknown>) => void;
  /** Emitted with the feeds a surface shows when it opens or is patched, and with none when it closes. */
  onFeeds?: (id: string, feeds: readonly FeedName[]) => void;
  /** Emitted when a surface snapshot/outcome should be persisted to session history. */
  onRecord?: (record: Omit<SurfaceHistoryRecord, "sessionId">) => void;
};

type LiveEntry = {
  id: string;
  rev: number;
  dsl: string;
  surface: DslNode;
  previousSurface?: DslNode;
  previousData?: JsonObject;
  previousReply?: SurfaceReply;
  summary: SurfaceSummary;
  data: JsonObject;
  /** Ids of nodes patches removed, so no new node gets one and with it the user's draft comment. */
  retiredIds: ReadonlySet<string>;
  asker: PendingAsker;
  openedAt: number;
  /** Opened again when the session was resumed. */
  reopened?: true;
  waiting: boolean;
  resolve?: (res: SurfaceOpenResult) => void;
};

/** The surfaces as they were just before one of the user's messages. */
type Checkpoint = {
  open: LiveEntry[];
  history: ReadonlyMap<string, { surface: DslNode; data: JsonObject }>;
  lastReplies: ReadonlyMap<string, SurfaceReply>;
};

/** The chat keeps no more messages than this, so no rewind asks for an older one. */
const CHECKPOINT_LIMIT = 500;

const MAIN_ASKER: PendingAsker = { kind: "main" };

function askerKey(asker: PendingAsker): string {
  return asker.kind === "subagent" ? `subagent:${asker.id ?? ""}` : "main";
}

function askerLabel(asker: PendingAsker): string {
  if (asker.kind === "subagent") return asker.label ? `Subagent · ${asker.label}` : "Subagent";
  return "Main";
}

function toWaitingSurface(entry: LiveEntry): WaitingSurface {
  return {
    id: entry.id,
    title: entry.summary.title,
    slot: entry.summary.slot,
    asker: askerLabel(entry.asker),
    confidence: entry.summary.confidence,
    recommended: entry.summary.recommended,
    choices: entry.summary.choices.map((c) => ({ id: c.id, title: c.title })),
    multi: entry.summary.choices.some((c) => c.multi),
    openedAt: entry.openedAt,
  };
}

function toSnapshotItem(entry: LiveEntry): SurfaceSnapshotItem {
  return {
    id: entry.id,
    rev: entry.rev,
    surface: entry.surface,
    ...(entry.previousSurface ? { previousSurface: entry.previousSurface } : {}),
    ...(entry.previousData ? { previousData: entry.previousData } : {}),
    ...(entry.previousReply ? { previousReply: entry.previousReply } : {}),
    summary: entry.summary,
    data: entry.data,
    asker: entry.asker,
    openedAt: entry.openedAt,
  };
}

/** Formats a live `emit(...)` click as the `surface-event` text Claude reads. */
export function formatLiveAction(id: string, action: string, payload: unknown, ui?: Record<string, unknown>): string {
  const parts = [`action "${action}"`];
  if (payload !== undefined) parts.push(`payload=${JSON.stringify(payload)}`);
  if (ui && Object.keys(ui).length > 0) parts.push(`ui=${JSON.stringify(ui)}`);
  return `surface-event "${id}" { ${parts.join(" ")} }`;
}

function formatError(code: string, message: string): Diagnostic[] {
  return [{ severity: "error", code, message, line: 1, col: 1 }];
}

const SANDBOX_OFF =
  "The user has drawings with code off, so a surface can't hold a <sandbox>, and they don't see one that is open";

const codeIn = (node: DslNode): string[] => [
  ...(node.kind === "sandbox" ? [JSON.stringify(node)] : []),
  ...node.children.flatMap(codeIn),
];

/**
 * Owns the open DSL surfaces of one session: strict pre-render validation, blocking tool-call promises,
 * surgical `$data` / AST patches, per-asker superseding, and `pending-work.ts` cancellation.
 */
export class SurfaceBroker {
  private live = new Map<string, LiveEntry>();
  /** Each surface's last tree and `$data`, so a revision can show and diff what the one it replaces showed. */
  private history = new Map<string, { surface: DslNode; data: JsonObject }>();
  /** The revision of each surface that the log had when the session was resumed. */
  private recordedRevs = new Map<string, number>();
  private lastReplies = new Map<string, SurfaceReply>();
  /** The replies that went to Claude as messages, not as a tool call's answer. */
  private sentAsMessage = new WeakSet<SurfaceReply>();
  /** By the id of the user's message each was taken before, oldest first. */
  private checkpoints = new Map<string, Checkpoint>();
  private macros: MacroSet = NO_MACROS;
  /** Whether a surface may hold a `sandbox`: the setting for drawings with code is on (decision 0095). */
  codeAllowed = false;

  constructor(
    private events: SurfaceBrokerEvents,
    private now: () => number = Date.now,
  ) {}

  /** Lets surfaces and patches from now on use the project's macros. */
  useMacros(macros: MacroSet): void {
    this.macros = macros;
  }

  /** What is wrong with a surface that gets a `sandbox` while drawings with code are off, if it does. */
  private codeOff(surface: DslNode, before?: DslNode): Diagnostic[] {
    if (this.codeAllowed) return [];
    // One that was open as they went off stays as it is, so that the rest of its surface can still change.
    const had = before ? codeIn(before) : [];
    return codeIn(surface).every((code) => had.includes(code)) ? [] : formatError("sandbox-off", SANDBOX_OFF);
  }

  private validated(dsl: string) {
    const read = parseAndValidateSurface(dsl, this.macros);
    const diagnostics = read.valid && read.surface ? this.codeOff(read.surface) : read.diagnostics;
    return { ...read, valid: read.valid && diagnostics.length === 0, diagnostics };
  }

  /** All currently open surfaces for reconnecting tabs (`moonvane.surface.snapshot`). */
  snapshot(): SurfaceSnapshotItem[] {
    return [...this.live.values()].map(toSnapshotItem);
  }

  /** All currently blocking surfaces, for main's Needs you queue. */
  waitingSurfaces(): WaitingSurface[] {
    return [...this.live.values()].filter((e) => e.waiting).map(toWaitingSurface);
  }

  /** Last committed reply for `id`, useful for `-v2` version carry-over. */
  lastReply(id: string): SurfaceReply | undefined {
    return this.lastReplies.get(id);
  }

  /** Restores prior surfaces and replies (e.g. on `--resume`) so `replaces` diffing and carry-over survive restarts. */
  rehydrate(records: readonly ShownSurface[]): void {
    for (const rec of records) {
      this.history.set(rec.id, { surface: rec.surface, data: rec.data });
      if (rec.rev !== undefined) this.recordedRevs.set(rec.id, rec.rev);
      // The reply goes to the renderer as `previousReply`, so it is parsed again from its DSL, not trusted from disk.
      const parsed = rec.replyDsl ? parseReply(rec.replyDsl) : null;
      if (parsed?.reply && parsed.diagnostics.length === 0) this.lastReplies.set(rec.id, parsed.reply);
    }
  }

  /** What each surface so far last showed and was answered, for `rehydrate` after a restart. */
  shown(): ShownSurface[] {
    return [...this.history].map(([id, { surface, data }]) => {
      const reply = this.lastReplies.get(id);
      return { id, surface, data, ...(reply ? { replyDsl: serializeReply(reply) } : {}) };
    });
  }

  /**
   * Keeps the surfaces as they are now, before Claude reads the user's message `messageId`, for a rewind to it. Taken
   * again when Claude reads a message that waited; it keeps its place among the others.
   */
  checkpoint(messageId: string): void {
    // Taken again, it leaves out replies sent as messages since: those come after this message, or are it.
    const before = this.checkpoints.get(messageId)?.lastReplies;
    const answers = [...this.lastReplies].filter(([, reply]) => !before || !this.sentAsMessage.has(reply));
    const open = [...this.live.values()].map((entry) => {
      // No tool call waits for a surface brought back, so its answer goes to Claude as a message.
      const copy = { ...entry, waiting: false, summary: { ...entry.summary, wait: false } };
      delete copy.resolve;
      return copy;
    });
    this.checkpoints.set(messageId, {
      open,
      history: new Map(this.history),
      lastReplies: new Map([...(before ?? []), ...answers]),
    });
    if (this.checkpoints.size > CHECKPOINT_LIMIT) {
      const oldest = this.checkpoints.keys().next().value;
      if (oldest !== undefined) this.checkpoints.delete(oldest);
    }
  }

  /**
   * Opens the surfaces that were open just before the message `messageId` as they were then, and drops what came
   * after: a rewound conversation never had it. Opens none for a message from before the session was resumed. `idOf`
   * has the new ids of the messages that stay.
   */
  rewindTo(messageId: string, idOf: ReadonlyMap<string, string>): void {
    const at = this.checkpoints.get(messageId);
    const ids = [...this.checkpoints.keys()];
    // Without a checkpoint of its own, the message is older than all of them.
    const earlier = [...this.checkpoints].slice(0, Math.max(0, ids.indexOf(messageId)));
    this.checkpoints = new Map(earlier.map(([id, checkpoint]) => [idOf.get(id) ?? id, checkpoint]));
    this.history = new Map(at?.history);
    this.lastReplies = new Map(at?.lastReplies);
    for (const entry of at?.open ?? []) {
      this.live.set(entry.id, entry);
      this.events.onChunk(surfaceOpenChunk(toSnapshotItem(entry), this.now()));
      this.events.onFeeds?.(entry.id, surfaceFeeds(entry.surface));
      this.emitRecord(entry, "open");
    }
  }

  /** What is on the stage, for `reopen` when the session is resumed. */
  stage(): StageSurface[] {
    return [...this.live.values()].map((e) => ({
      id: e.id,
      rev: e.rev,
      dsl: e.dsl,
      surface: e.surface,
      data: e.data,
      ...(e.previousSurface ? { previousSurface: e.previousSurface } : {}),
      ...(e.previousData ? { previousData: e.previousData } : {}),
      ...(e.previousReply ? { previousReplyDsl: serializeReply(e.previousReply) } : {}),
      retiredIds: [...e.retiredIds],
      asker: e.asker,
      openedAt: e.openedAt,
    }));
  }

  /** Opens a stage kept before the session was resumed. No tool call waits for its surfaces. */
  reopen(stage: readonly StageSurface[]): void {
    for (const { previousReplyDsl, retiredIds, ...kept } of stage) {
      const previousReply = previousReplyDsl ? parseReply(previousReplyDsl).reply : null;
      const entry: LiveEntry = {
        ...kept,
        ...(previousReply ? { previousReply } : {}),
        summary: { ...extractSurfaceSummary(kept.surface), wait: false },
        retiredIds: new Set(retiredIds),
        reopened: true,
        waiting: false,
      };
      this.live.set(entry.id, entry);
      this.remember(entry);
      this.events.onChunk(surfaceOpenChunk(toSnapshotItem(entry), this.now()));
      this.events.onFeeds?.(entry.id, surfaceFeeds(entry.surface));
    }
  }

  /** The surface `id` revises (`prevKey`), the `$data` it showed, and the user's last reply to it. */
  private previousOf(
    prevKey: string,
    id: string,
  ): { previousSurface?: DslNode; previousData?: JsonObject; previousReply?: SurfaceReply } {
    const previous = this.history.get(prevKey);
    if (!previous) return {};
    const shown = { previousSurface: previous.surface, previousData: previous.data };
    // Only a revision under a new id carries the reply over: one reopened under its own id would bring it back each time.
    const previousReply = prevKey !== id ? this.lastReplies.get(prevKey) : undefined;
    return previousReply ? { ...shown, previousReply } : shown;
  }

  private remember(entry: LiveEntry): void {
    this.history.set(entry.id, { surface: entry.surface, data: entry.data });
  }

  /**
   * The names with a section on the open surface `id`, when `asker` is a worker on it: a subagent that didn't open it.
   * Null when `asker` may change all of it, as anyone may on a surface without sections.
   */
  sharedWith(id: string, asker: PendingAsker = MAIN_ASKER): string[] | null {
    const entry = this.live.get(id);
    if (!entry || asker.kind === "main" || askerKey(asker) === askerKey(entry.asker)) return null;
    const owners = sectionOwners(entry.surface);
    return owners.length > 0 ? owners : null;
  }

  /** Validates and opens a surface; blocks until `reply()` when effective `wait` is true. */
  open(input: SurfaceOpenInput): Promise<SurfaceOpenResult> {
    const validated = this.validated(input.dsl);
    if (!validated.valid || !validated.surface || !validated.summary) {
      return Promise.resolve({ ok: false, diagnostics: validated.diagnostics });
    }

    const asker = input.asker ?? MAIN_ASKER;
    const summary: SurfaceSummary =
      input.wait !== undefined ? { ...validated.summary, wait: input.wait } : validated.summary;
    const id = summary.id;
    if (this.sharedWith(id, asker)) {
      const message = `'${id}' is a surface you share: patch your own section, or open one under another id`;
      return Promise.resolve({ ok: false, diagnostics: formatError("shared-surface", message) });
    }
    const prevKey = input.replaces ?? summary.replaces ?? id;
    const { previousSurface, previousData, previousReply } = this.previousOf(prevKey, id);
    const prevRev = this.live.get(id)?.rev ?? (previousSurface ? 1 : 0);
    const rev = prevRev + 1;

    if (summary.wait) {
      this.supersedeAsker(asker, id);
    }
    if (this.live.has(id)) {
      this.closeInternal(id, "superseded", "Replaced by a newer version", []);
    }

    const entry: LiveEntry = {
      id,
      rev,
      dsl: input.dsl,
      surface: validated.surface,
      ...(previousSurface ? { previousSurface } : {}),
      ...(previousData ? { previousData } : {}),
      ...(previousReply ? { previousReply } : {}),
      summary,
      data: input.data ? { ...input.data } : {},
      retiredIds: new Set(),
      asker,
      openedAt: this.now(),
      waiting: summary.wait,
    };
    this.live.set(id, entry);
    this.remember(entry);

    this.events.onChunk(surfaceOpenChunk(toSnapshotItem(entry), entry.openedAt));
    this.events.onFeeds?.(id, surfaceFeeds(entry.surface));
    if (entry.waiting) {
      this.events.onWaiting?.(toWaitingSurface(entry));
      return new Promise<SurfaceOpenResult>((resolve) => {
        entry.resolve = resolve;
      });
    }
    this.emitRecord(entry, "open");
    return Promise.resolve({ ok: true, status: "shown", id, rev });
  }

  /** Parses and applies a `patch "<id>" { ... }` block to an open surface; a worker on it reaches only its own section. */
  patch(patchDsl: string, asker?: PendingAsker): SurfacePatchResult {
    const parsed = parsePatch(patchDsl);
    if (!parsed.patch || parsed.diagnostics.length > 0) {
      return { ok: false, diagnostics: parsed.diagnostics };
    }
    const entry = this.live.get(parsed.patch.surfaceId);
    if (!entry) {
      return { ok: false, diagnostics: formatError("unknown-surface", `No open surface '${parsed.patch.surfaceId}'`) };
    }

    const owners = this.sharedWith(entry.id, asker);
    const owner = owners?.find((name) => name === asker?.name) ?? null;
    if (owners && owner === null) {
      const message = `You have no section on '${entry.id}': its sections belong to ${owners.join(", ")}`;
      return { ok: false, diagnostics: formatError("not-your-section", message) };
    }

    const applied = applySurfacePatch(entry.surface, entry.data, parsed.patch, entry.retiredIds, this.macros, owner);
    if (applied.diagnostics.length > 0) return { ok: false, diagnostics: applied.diagnostics };
    const off = this.codeOff(applied.surface, entry.surface);
    if (off.length > 0) return { ok: false, diagnostics: off };
    entry.surface = applied.surface;
    entry.data = applied.data;
    entry.retiredIds = applied.retiredIds;
    entry.summary = { ...extractSurfaceSummary(entry.surface), wait: entry.waiting };
    entry.rev += 1;
    this.remember(entry);

    const ts = this.now();
    const deltaOps: JsonPatchOp[] = [];
    for (const op of parsed.patch.ops) {
      if (op.op === "data") deltaOps.push({ op: "replace", path: op.path, value: op.value });
      else if (op.op === "data-remove") deltaOps.push({ op: "remove", path: op.path });
    }
    if (deltaOps.length > 0) {
      this.events.onChunk(surfaceStateDeltaChunk(deltaOps, ts));
    }
    this.events.onChunk(
      surfacePatchChunk(
        { id: entry.id, rev: entry.rev, surface: entry.surface, summary: entry.summary, data: entry.data },
        ts,
      ),
    );
    this.events.onFeeds?.(entry.id, surfaceFeeds(entry.surface));
    const unseenCode = !this.codeAllowed && codeIn(entry.surface).length > 0;
    return { ok: true, id: entry.id, rev: entry.rev, applied: applied.applied, missing: applied.missing, unseenCode };
  }

  /** Applies RFC 6902 JSON Patch updates directly to an open surface's `$data` store. */
  patchData(id: string, ops: readonly JsonPatchOp[]): boolean {
    const entry = this.live.get(id);
    if (!entry) return false;
    entry.data = applyJsonPatch(entry.data, ops);
    entry.rev += 1;
    this.remember(entry);
    const ts = this.now();
    this.events.onChunk(surfaceStateDeltaChunk([...ops], ts));
    this.events.onChunk(
      surfacePatchChunk(
        { id: entry.id, rev: entry.rev, surface: entry.surface, summary: entry.summary, data: entry.data },
        ts,
      ),
    );
    return true;
  }

  /**
   * Puts a feed's value in an open surface's `$data`; one it already shows sends nothing. Only a state delta goes
   * out: a surface patch would tell the renderer that Claude handled the action it waits on.
   */
  feed(id: string, name: FeedName, value: JsonValue): void {
    const entry = this.live.get(id);
    if (!entry) return;
    const path = feedPointer(name);
    const data = applyJsonPatch(entry.data, [{ op: "add", path, value }]);
    // Compared with what the surface holds, not with the last read: a patch may have written over it.
    if (JSON.stringify(data) === JSON.stringify(entry.data)) return;
    entry.data = data;
    this.remember(entry);
    const surfaceKey = id.replaceAll("~", "~0").replaceAll("/", "~1");
    this.events.onChunk(
      surfaceStateDeltaChunk([{ op: "add", path: `/surfaces/${surfaceKey}${path}`, value }], this.now()),
    );
  }

  /** Closes an open surface explicitly (`surface_close` tool or user dismiss). */
  close(id: string, status: SurfaceCloseStatus = "cancelled", reason = "Closed"): boolean {
    if (!this.live.has(id)) return false;
    this.closeInternal(id, status, reason, []);
    return true;
  }

  /** Resolves an open surface with a serialized DSL reply or structured `SurfaceReply`. */
  reply(
    id: string,
    replyInput: string | SurfaceReply,
  ): { ok: true; reply: SurfaceReply } | { ok: false; error: string } {
    const entry = this.live.get(id);
    if (!entry) return { ok: false, error: `No open surface '${id}'` };

    let parsed: SurfaceReply;
    let replyDsl: string;
    if (typeof replyInput === "string") {
      const res = parseReply(replyInput);
      if (!res.reply || res.diagnostics.length > 0) {
        return { ok: false, error: res.diagnostics[0]?.message ?? "Invalid reply DSL" };
      }
      parsed = res.reply;
      replyDsl = replyInput;
    } else {
      parsed = replyInput;
      replyDsl = serializeReply(replyInput);
    }

    const picks = parsed.pick ?? [];
    const actionName = parsed.action?.name;
    this.emitRecord(entry, "sent", {
      picks,
      ...(actionName !== undefined ? { action: actionName } : {}),
      reply: parsed,
      replyDsl,
    });

    if (entry.waiting) {
      this.lastReplies.set(id, parsed);
      const resolve = entry.resolve;
      this.live.delete(id);
      this.events.onFeeds?.(id, []);
      const outcome: SurfaceOutcome =
        actionName !== undefined ? { status: "sent", picks, action: actionName } : { status: "sent", picks };
      this.events.onChunk(
        surfaceCloseChunk(
          { id, status: "sent", picks, ...(actionName !== undefined ? { action: actionName } : {}) },
          this.now(),
        ),
      );
      this.events.onWaitingClosed?.(id, outcome);
      resolve?.({ ok: true, status: "sent", id, reply: parsed, replyDsl });
      return { ok: true, reply: parsed };
    }

    this.sentAsMessage.add(parsed);
    this.events.onDetachedReply?.(id, parsed, replyDsl);
    // After the message it is sent as, so a rewind to that message takes the answer back.
    this.lastReplies.set(id, parsed);
    return { ok: true, reply: parsed };
  }

  /** Forwards a live `emit(...)` action from an open surface. */
  action(id: string, action: string, payload?: unknown, ui?: Record<string, unknown>): boolean {
    const entry = this.live.get(id);
    if (!entry) return false;
    if (entry.waiting) {
      // Claude is blocked in this surface's surface_open: a submitted turn would queue behind it forever, so the
      // click ends the call instead and the surface stays open, non-blocking, for surface_patch.
      const resolve = entry.resolve;
      entry.waiting = false;
      delete entry.resolve;
      entry.summary = { ...entry.summary, wait: false };
      this.events.onWaitingClosed?.(id, { status: "sent", picks: [], action });
      resolve?.({ ok: true, status: "action", id, event: formatLiveAction(id, action, payload, ui) });
      return true;
    }
    this.events.onLiveAction?.(id, action, payload, ui);
    return true;
  }

  /** Cancels open surfaces matching `pending-work.ts`'s `settle()` policy; returns count closed. */
  cancel(reason: PendingEvent, opts: ScreenCancel = {}): number {
    let closed = 0;
    for (const entry of [...this.live.values()]) {
      if (opts.keepDetached && !entry.waiting) continue;
      if (opts.only && !opts.only(entry.asker)) continue;
      this.closeInternal(entry.id, "cancelled", reason, []);
      closed += 1;
    }
    return closed;
  }

  private supersedeAsker(asker: PendingAsker, incomingId: string): void {
    const key = askerKey(asker);
    for (const entry of [...this.live.values()]) {
      if (!entry.waiting || entry.id === incomingId) continue;
      if (askerKey(entry.asker) === key) {
        this.closeInternal(entry.id, "superseded", "Superseded by a newer surface", []);
      }
    }
  }

  private emitRecord(
    entry: LiveEntry,
    status: SurfaceRecordStatus,
    extra: { picks?: string[]; action?: string; reply?: SurfaceReply; replyDsl?: string } = {},
  ): void {
    this.events.onRecord?.({
      id: entry.id,
      rev: entry.rev,
      title: entry.summary.title || entry.id,
      slot: entry.summary.slot,
      status,
      dsl: entry.dsl,
      surface: entry.surface,
      data: entry.data,
      ...(extra.picks && extra.picks.length > 0 ? { picks: extra.picks } : {}),
      ...(extra.action !== undefined ? { action: extra.action } : {}),
      ...(extra.reply ? { reply: extra.reply } : {}),
      ...(extra.replyDsl ? { replyDsl: extra.replyDsl } : {}),
      ts: this.now(),
    });
  }

  private closeInternal(id: string, status: SurfaceCloseStatus, reason: string, picks: string[]): void {
    const entry = this.live.get(id);
    if (!entry) return;
    this.live.delete(id);
    this.events.onFeeds?.(id, []);
    // Looking at an old session's surface doesn't make it new in History, which has it unless a crash cut that short.
    if (!entry.reopened || this.recordedRevs.get(id) !== entry.rev) this.emitRecord(entry, status, { picks });
    this.events.onChunk(surfaceCloseChunk({ id, status, picks }, this.now()));
    if (entry.waiting) {
      this.events.onWaitingClosed?.(id, { status, picks });
      const resStatus = status === "superseded" ? "superseded" : "cancelled";
      entry.resolve?.({ ok: true, status: resStatus, id, reason });
    }
  }
}
