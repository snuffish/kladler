import type { Card, ImageInput, SubagentInfo, UsageInfo } from "@moonvane/core/protocol";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { asksYou } from "../../shared/cards.js";
import type { UnsentMessage } from "../../shared/ipc.js";
import type { Limits } from "../../shared/limits.js";
import { bridge } from "../bridge.js";
import { agentsAtWork } from "../chat/agents.js";
import { RuleDrafts } from "../coordinator/rule-drafts.js";
import { errorText } from "../error-text.js";
import type { LiveSurfaceEntry } from "../palette/items.js";
import { ASKED_YOU, rowStatus, type SessionStatus } from "../window/sessions.js";
import { bashCommand, createSession, type SessionClient } from "./session-client.js";
import type { SessionSettings, SettingMsg } from "./types.js";

type Session = SessionClient;

export type First = { text: string; images: ImageInput[] };

/** Sends a session's first message, or runs it when it is a `!` line; `behind` another, it waits for that one's turn. */
function sendFirstTo(session: Session, { text, images }: First, behind: boolean): void {
  const command = images.length === 0 ? bashCommand(text) : null;
  if (command !== null) session.send({ type: "bash", command });
  else if (behind) session.sendChat(text, images, true);
  else session.send({ type: "send", text, ...(images.length > 0 ? { images } : {}) });
}

/** What a session at work does once you archive it. */
export type Archiving = "asks" | "later";

/** What the sidebar shows of one session, and since when its status reads as it does. */
export interface SessionSnapshot extends SessionStatus {
  info: SessionInfo;
  connected: boolean;
  /** Several reconnects in a row failed: its process is likely gone. */
  unreachable: boolean;
  since: number;
  /** For the footer's usage meters. */
  usage: UsageInfo;
  /** The tool of the session's first approval card waiting for an answer, or null. */
  approval: string | null;
  /** The card that waits first, for its coordinator's overview; null for none. */
  card: Card | null;
  /** How many sessions a coordinator's proposal that waits would start, or null. */
  proposes: number | null;
  /** For the session menu: the model, effort and mode in effect; null until the session reports them. */
  settings: SessionSettings | null;
  /** Its view shows the starting state, so the plan strip over the view takes no clicks either. */
  starting: boolean;
}

/** When the first of the subagents that work now started. */
const startedFirst = (list: readonly SubagentInfo[]) =>
  Math.min(...list.filter((a) => a.status === "running").map((a) => a.startedAt));

const same = (a: SessionSnapshot, b: SessionSnapshot) =>
  a.info === b.info &&
  a.ring === b.ring &&
  a.status === b.status &&
  a.connected === b.connected &&
  a.unreachable === b.unreachable &&
  a.usage === b.usage &&
  a.approval === b.approval &&
  a.card === b.card &&
  a.proposes === b.proposes &&
  a.settings === b.settings &&
  a.starting === b.starting;

const isSame = (a: SessionInfo, b: SessionInfo) => JSON.stringify(a) === JSON.stringify(b);

/** The session's next report of its settings, which it sends after every change, taken or not. */
function nextSettings(session: Session, timeoutMs: number): Promise<SessionSettings | null> {
  const before = session.getSnapshot().state.settings;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error("The session didn't answer the change"));
    }, timeoutMs);
    const off = session.subscribe(() => {
      const now = session.getSnapshot().state.settings;
      if (now === before) return;
      clearTimeout(timer);
      off();
      resolve(now);
    });
  });
}

/** Whether the reported settings hold the change. */
function took(msg: SettingMsg, s: SessionSettings | null): boolean {
  if (!s) return false;
  if (msg.type === "set-model") return s.model === msg.model;
  if (msg.type === "set-effort") return s.effort === msg.effort;
  return s.mode === msg.mode;
}

interface View {
  session: Session;
  snap: SessionSnapshot;
  unsubscribe: () => void;
}

/**
 * What every session's connection says, and the way to say something back. A session's client is made the first time main
 * lists the session, and closed when it leaves the list; it is connected only while main reports its process running, so
 * a restart dials again at once.
 * A store for useSyncExternalStore: a new snapshot array on every change.
 */
export class SessionViews {
  private views = new Map<string, View>();
  private listeners = new Set<() => void>();
  /** Sessions a phase's end started on their own in this run (HO4b): their banners offer Stop and Edit. */
  private onItsOwn = new Set<string>();
  readonly ruleDrafts = new RuleDrafts();
  /** The sessions at work that you archive: its chat asks you first, or it goes later, once its turn ends (CT15). */
  private archiving = new Map<string, Archiving>();
  /** What coordinators' sessions are held to; null until main says. */
  limits: Limits | null = null;
  private snapshot: readonly SessionSnapshot[] = [];
  /** First messages for started sessions this list doesn't show running yet (`sendFirst`). */
  private firsts: (First & { id: string; sent: () => void; failed: (err: Error) => void })[] = [];
  /** Sessions that left the list. Main never reuses an id, so a first message for one of them can only fail. */
  private archived = new Set<string>();

  /** Follows main's list of sessions. */
  sync(list: readonly SessionInfo[]): void {
    const ids = new Set(list.map((info) => info.id));
    for (const [id, view] of this.views) {
      if (ids.has(id)) continue;
      view.unsubscribe();
      view.session.close();
      this.views.delete(id);
      this.archived.add(id);
    }
    for (const listed of list) {
      const known = this.views.get(listed.id);
      // Main sends each list as a copy, and a chat is drawn again for another `info`, not for what another session did.
      const info = known && isSame(known.snap.info, listed) ? known.snap.info : listed;
      const view = known ?? this.make(info);
      const wasRunning = known?.snap.info.state === "running";
      if (info.state !== "running") view.session.close();
      else if (!wasRunning) {
        view.session.close();
        view.session.open();
      }
      view.session.cutOff(info.cut, info.cutBeside);
      view.snap = this.snapOf(view, info);
      if (info.folderGone && !known?.snap.info.folderGone) void this.readPast(view, info.id);
    }
    this.sendFirsts();
    this.emit();
  }

  /** Has a session that can't start show its conversation, unless its process told it before. */
  private async readPast({ session }: View, id: string): Promise<void> {
    if (session.getSnapshot().state.threadId !== "") return;
    try {
      session.showPast(await bridge().conversationOf(id));
    } catch (err) {
      session.showPast([], `Couldn't read what was said here: ${errorText(err)}`);
    }
  }

  /** Follows the limits main holds coordinators' sessions to. */
  setLimits(limits: Limits): void {
    this.limits = limits;
    this.emit();
  }

  /** Marks session `id` as started on its own at a phase's end, before its view is drawn. */
  startedOnItsOwn(id: string): void {
    this.onItsOwn.add(id);
  }

  /** Session `id` runs a phase you gave it: its banner's Stop would end more than the phase that started on its own. */
  goesOn(id: string): void {
    this.onItsOwn.delete(id);
  }

  /** Whether session `id`'s banner has Stop and Edit. */
  isOnItsOwn(id: string): boolean {
    return this.onItsOwn.has(id);
  }

  /** Session `id`'s conversation, for the view drawn of it. */
  client(id: string): SessionClient {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    return view.session;
  }

  /** Sends `text` to session `id` as the message box does: while a turn runs, it waits in the box's queue. */
  sendChat(id: string, text: string): void {
    this.running(id).session.sendChat(text);
  }

  /** Sends `text` to session `id` as the user's message (a review's verdict and comments). */
  send(id: string, text: string): void {
    this.running(id).session.send({ type: "send", text });
  }

  private running(id: string): View {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    // A stopped session has no connection to queue on, so the message would vanish.
    if (view.snap.info.state !== "running") throw new Error("The session isn't running");
    return view;
  }

  /**
   * Sends session `id`, which main has just started, its first message. Main's answer to the start can reach the
   * window before the list that shows the session running, so the message waits for that list; it fails if the list
   * shows the session stopped or archived first.
   */
  sendFirst(id: string, text: string, images: ImageInput[] = []): Promise<void> {
    return new Promise((sent, failed) => {
      this.firsts.push({ id, text, images, sent, failed });
      this.sendFirsts();
      this.emit();
    });
  }

  /** What session `id` is sent once it runs. */
  firstsOf(id: string): UnsentMessage[] {
    return this.firsts.filter((f) => f.id === id).map(({ text, images = [] }) => ({ text, images }));
  }

  /** Sends `text` to session `id` as `sendChat` does, or as its first message once it runs when it is starting. */
  async sendWhenRunning(id: string, text: string): Promise<void> {
    if (this.views.get(id)?.snap.info.state === "running") this.sendChat(id, text);
    else await this.sendFirst(id, text);
  }

  /** Starts session `id` again, which stopped, and sends it `first` once it runs. Rejects with why it couldn't. */
  async startAgain(id: string, first?: First): Promise<void> {
    await bridge().restart(id);
    if (first) await this.sendFirst(id, first.text, first.images);
  }

  /** `startAgain` of a session whose folder is gone, with that made again first. */
  async makeFolder(id: string, first?: First): Promise<void> {
    await bridge().makeFolder(id);
    if (first) await this.sendFirst(id, first.text, first.images);
  }

  private sendFirsts(): void {
    // The session says its turn runs only later, so a second message is told to wait for it.
    const begun = new Set<string>();
    this.firsts = this.firsts.filter((first) => {
      const view = this.views.get(first.id);
      if (this.archived.has(first.id)) first.failed(new Error("The session was archived"));
      else if (view?.snap.info.state === "stopped") first.failed(new Error("The session isn't running"));
      else if (view?.snap.info.state === "running") {
        // One that ran already, as a repository's coordinator, may be in the middle of an answer.
        const busy = view.session.getSnapshot().state.busy;
        sendFirstTo(view.session, first, busy || begun.has(first.id));
        begun.add(first.id);
        first.sent();
      } else return true;
      return false;
    });
  }

  /**
   * What session `id` takes along to a terminal: the Claude Code session it runs, null until its first message gives it
   * one, and the ids of the messages that still wait here for Claude's turn to end, which no other program knows of.
   */
  toTakeAlong(id: string): { conversation: string | null; queued: string[] } {
    const snap = this.views.get(id)?.session.getSnapshot();
    return { conversation: snap?.state.context?.sessionId ?? null, queued: snap?.queue.map((q) => q.id) ?? [] };
  }

  /**
   * Whether session `id`'s chat asks before it is archived, since Claude is in a turn or a subagent works on after one.
   * Not a review, which has no chat and changes nothing, nor one you archive a second time.
   */
  asksToArchive(id: string): boolean {
    const view = this.views.get(id);
    if (!view || view.snap.info.pull || this.archivingOf(id) === "later") return false;
    const { busy, subagents } = view.session.getSnapshot().state;
    const helped = view.snap.info.state === "running" && agentsAtWork(subagents) > 0;
    if (!busy && !helped) return false;
    this.setArchiving(id, "asks");
    return true;
  }

  archivingOf(id: string): Archiving | undefined {
    return this.archiving.get(id);
  }

  /** Undefined: it stays. */
  setArchiving(id: string, to?: Archiving): void {
    if (to) this.archiving.set(id, to);
    else this.archiving.delete(id);
    this.emit();
  }

  /** Changes session `id`'s model, effort or mode; the session reports what it took, so a refusal snaps back. */
  configure(id: string, msg: SettingMsg): void {
    const view = this.views.get(id);
    if (!view) throw new Error(`No session ${id}`);
    if (view.snap.info.state !== "running") throw new Error("The session isn't running");
    view.session.send(msg);
  }

  /**
   * Makes several changes one after another, each once the session has reported the one before it in effect, and
   * stops at the first the session didn't take: vc runs changes side by side, so a refused model could otherwise
   * leave the effort and mode changed without it.
   */
  async configureInTurn(id: string, msgs: readonly SettingMsg[], timeoutMs = 10_000): Promise<void> {
    for (const msg of msgs) {
      const view = this.views.get(id);
      if (!view) throw new Error(`No session ${id}`);
      const reported = nextSettings(view.session, timeoutMs);
      this.configure(id, msg);
      const settings = await reported;
      if (!took(msg, settings)) throw new Error(`The session kept its ${msg.type.slice(4)}`);
    }
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): readonly SessionSnapshot[] => this.snapshot;

  /** Currently open DSL surfaces across all live sessions, waiting surfaces first. */
  openSurfaces(): LiveSurfaceEntry[] {
    const out: LiveSurfaceEntry[] = [];
    for (const [sessionId, view] of this.views) {
      for (const item of view.session.surfaces.getSnapshot().open) {
        out.push({
          sessionId,
          surfaceId: item.id,
          title: item.summary.title || item.id,
          slot: item.summary.slot,
          wait: item.summary.wait,
          confidence: item.summary.confidence,
        });
      }
    }
    return out.sort((a, b) => Number(b.wait) - Number(a.wait));
  }

  /** Selects `surfaceId` inside `sessionId`'s surface store so its stage focuses that tab. */
  selectSurface(sessionId: string, surfaceId: string): void {
    this.views.get(sessionId)?.session.surfaces.select(surfaceId);
  }

  private make(info: SessionInfo): View {
    const session = createSession(info.id);
    const view: View = {
      session,
      snap: {
        info,
        connected: false,
        unreachable: false,
        since: Date.now(),
        ring: "idle",
        status: "",
        usage: session.getSnapshot().state.usage,
        approval: null,
        card: null,
        proposes: null,
        settings: null,
        starting: true,
      },
      unsubscribe: () => undefined,
    };
    this.views.set(info.id, view);
    // vc's state changes with every streamed chunk; the sidebar redraws only when what it shows changes.
    view.unsubscribe = session.subscribe(() => {
      const snap = this.snapOf(view, view.snap.info);
      if (same(snap, view.snap)) return;
      view.snap = snap;
      this.emit();
    });
    return view;
  }

  private snapOf(view: View, info: SessionInfo): SessionSnapshot {
    const { state, cut, unsent, taken } = view.session.getSnapshot();
    const agents = agentsAtWork(state.subagents);
    const { ring, status } = rowStatus(info, state, { cut, drafted: unsent.length > 0 || taken !== null, agents });
    const changed = status === view.snap.status ? view.snap.since : Date.now();
    // Idle since its last turn, which main keeps across launches, not since the window opened.
    const before = ((status.startsWith("Idle") || cut !== null) && info.activeAt) || changed;
    // Also after a relaunch, and for one question right after another.
    const asked = status === ASKED_YOU && asksYou(info) ? info.asked.at : before;
    // Where only subagents work: since the first of them started, however many are left.
    const helped = agents > 0 && ring === "working" && !state.busy;
    const since = helped ? startedFirst(state.subagents) : asked;
    const approval = state.cards.find((c) => c.kind === "approval");
    const proposal = state.cards.find((c) => c.kind === "proposal");
    return {
      info,
      connected: state.connected,
      unreachable: state.unreachable,
      ring,
      status,
      since,
      usage: state.usage,
      approval: approval?.kind === "approval" ? approval.tool : null,
      card: state.cards[0] ?? null,
      proposes: proposal?.kind === "proposal" ? proposal.sessions.length : null,
      settings: state.settings,
      // As the view decides when to show its starting state.
      starting: !state.started && state.cards.length === 0 && !state.stopped,
    };
  }

  private emit(): void {
    this.snapshot = [...this.views.values()].map((v) => v.snap);
    for (const fn of this.listeners) fn();
  }
}
