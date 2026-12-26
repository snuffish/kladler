// MoonVane: OS alerts, Dock badge and icon state, quiet hours, and Status ring entries for what Needs you lists.
// No Electron import here: main injects a narrow OS adapter so Vitest drives it directly.

import type { AnswerMsg, SurfaceReplyMsg } from "@moonvane/core/protocol";
import {
  type Ask,
  aboutOf,
  type Counted,
  counted,
  cut,
  oneLine,
  quickSurfaceReply,
  wordsOf,
} from "../../shared/cards.js";
import { type EntriesChange, entryKey } from "../../shared/entries.js";
import type { DockIcon, QuietHours, Settings } from "../../shared/settings.js";
import type { SessionInfo } from "../sessions/sessions.js";

/** macOS shows at most a handful of buttons before it folds them away; past this, the window answers. */
const MAX_NOTICE_ACTIONS = 4;

/** The most of an answer a notification's button shows. */
const ACTION_CHARS = 40;

/**
 * The buttons on a card's notification and over it in the menu bar; pressing button `i` sends `answerFor(card, i)`.
 * Only where one press is a whole answer: Allow and Deny on an approval whose command is all in `shown`, the words
 * beside the buttons, as its end can be a push, and never on an edit, whose change only the window shows (Always adds a rule, so it stays in the window), a surface with up to
 * four choices of which you pick one, and the options of a card with one single-select question. The rest open the
 * window: a trust prompt, several questions, a question or surface that takes several picks, a proposal, whose briefs
 * are read before Start, and a held compact, whose Hand off opens a sheet.
 */
function buttonsOf(card: Ask, shown: string): string[] {
  if (card.kind === "approval")
    return !card.change && oneLine(shown).includes(oneLine(card.detail)) ? ["Allow", "Deny"] : [];
  if (card.kind === "surface") {
    const oneTap = !card.multi && card.choices.length <= MAX_NOTICE_ACTIONS;
    return oneTap ? card.choices.map((c) => cut(c.title, ACTION_CHARS)) : [];
  }
  return card.kind === "question" ? questionButtons(card) : [];
}

function questionButtons(card: Extract<Ask, { kind: "question" }>): string[] {
  const [first, ...more] = card.questions;
  if (!first || more.length > 0 || first.multiSelect || first.options.length > MAX_NOTICE_ACTIONS) return [];
  // A coordinator acts under the whole label, so nobody picks one they can't read to its end.
  if (card.coordinator && first.options.some((o) => o.label.length > ACTION_CHARS)) return [];
  return first.options.map((o) => cut(o.label, ACTION_CHARS));
}

function surfaceAnswerFor(card: Extract<Ask, { kind: "surface" }>, index: number): SurfaceReplyMsg | null {
  if (card.multi || card.choices.length > MAX_NOTICE_ACTIONS) return null;
  const choice = card.choices[index];
  return choice ? { type: "surface-reply", id: card.id, reply: quickSurfaceReply(card.id, choice.id) } : null;
}

function questionAnswerFor(card: Extract<Ask, { kind: "question" }>, index: number): AnswerMsg | null {
  if (questionButtons(card).length <= index) return null;
  const q = card.questions[0];
  const option = q?.options[index];
  return q && option ? { type: "answer", id: card.id, answer: { answers: { [q.question]: option.label } } } : null;
}

/** The message that answers `card` with notice button `index`; null when that button does not exist. */
export function answerFor(card: Ask, index: number): AnswerMsg | SurfaceReplyMsg | null {
  if (!Number.isInteger(index) || index < 0) return null;
  if (card.kind === "approval") {
    return index > 1 ? null : { type: "answer", id: card.id, answer: { decision: index === 0 ? "allow" : "deny" } };
  }
  if (card.kind === "surface") return surfaceAnswerFor(card, index);
  if (card.kind === "question") return questionAnswerFor(card, index);
  return null;
}

/** One row of the menu-bar menu: an entry of Needs you, and a card's one-click answers. */
export type TrayEntry = { id: string; label: string; card?: { sessionId: string; answers: string[] } };

const trayEntry = (e: Counted, sessionName: (id: string) => string): TrayEntry => {
  const { menu } = wordsOf(e);
  return {
    id: e.card.id,
    label: `${cut(aboutOf(e, sessionName), 60)} · ${menu}`,
    ...("sessionId" in e && { card: { sessionId: e.sessionId, answers: buttonsOf(e.card, menu) } }),
  };
};

type DockState = "idle" | "waiting" | "working" | "done";

/** Waiting beats a session that finished unseen, which beats one at work. */
function dockState(waiting: number, doneUnseen: boolean, working: number): DockState {
  if (waiting > 0) return "waiting";
  if (doneUnseen) return "done";
  return working > 0 ? "working" : "idle";
}

/** The file in assets/icons for a state, in the look Settings picks; Auto follows whether the app shows dark now. */
function dockIconFile(state: DockState, look: DockIcon, dark: boolean): string {
  const latte = look === "latte" || (look === "auto" && !dark);
  return `dock-${state}${latte ? "-latte" : ""}.png`;
}

const minutes = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Whether `at` (local time) falls in the quiet-hours span: from its start, up to but not at its end. */
function inQuietHours(quiet: QuietHours, at: Date): boolean {
  if (quiet === "off") return false;
  const [from = "", to = ""] = quiet.split("-");
  const now = at.getHours() * 60 + at.getMinutes();
  const start = minutes(from);
  const end = minutes(to);
  return start <= end ? now >= start && now < end : now >= start || now < end;
}

/** The notice that a session finished, among those of the entries. */
const FINISHED = "finished\0";
const finishKey = (sessionId: string) => `${FINISHED}${sessionId}`;

/** How often it looks whether you left an entry waiting in front of you. */
const LOOK_AGAIN_MS = 30_000;

export type WindowState = { visible: boolean; minimized: boolean; focused: boolean };

/** An entry notifies unless the user is looking at the window, where it already shows. */
function shouldNotify(w: WindowState): boolean {
  return !w.visible || w.minimized || !w.focused;
}

export type NoticeSpec = {
  title: string;
  body: string;
  silent: boolean;
  actions?: string[];
  onClick: () => void;
  onAction?: (index: number) => void;
};

export type NoticeHandle = {
  close(): void;
};

export type AlertSettings = Pick<
  Settings,
  "dockIcon" | "dockBadge" | "dockBounce" | "sound" | "quietHours" | "notifications" | "finishNotices"
>;

export type AlertsHost = {
  showNotice(spec: NoticeSpec): NoticeHandle | null;
  setBadge(count: number): void;
  setDockIcon(file: string): void;
  bounceDock(type: "informational" | "critical"): void;
  chime(): void;
  /** A coordinator started the session, and hears how its turns went in your place. */
  hasCoordinator(sessionId: string): boolean;
  /** The computer is locked, or nobody has touched it for a while. */
  leftAlone(): boolean;
  /** Something came that needs you, for the phones that want to know. */
  tellPhones(entry: Counted): void;
  updateTray(count: number, entries: readonly TrayEntry[]): void;
  /** Brings the window forward on an entry of Needs you, or on a session, by its id. */
  jumpTo(id: string): void;
  windowState(): WindowState | null;
  isAnyWindowFocused(): boolean;
  isDark(): boolean;
  readSettings(): AlertSettings;
  sessionName(id: string): string;
  card(sessionId: string, cardId: string): Ask | undefined;
  answerCard(sessionId: string, msg: AnswerMsg | SurfaceReplyMsg): boolean;
  now?(): Date;
};

/** A mention or a failed build can wait for days, so neither keeps the Dock from bouncing for what comes after it. */
const canWait = (e: Counted) => e.card.kind === "mention" || e.card.kind === "build";

/**
 * Turns what waits on you (the entries of Needs you) and session turns into OS notifications, the Dock badge and icon,
 * the Dock bounce, the chime and the Status ring menu. A notice closes once its entry no longer waits, the main window
 * focuses, or the app quits.
 */
export class Alerts {
  /** What waits on you and counts. */
  private entries: readonly Counted[] = [];
  private notices = new Map<string, NoticeHandle>();
  private working = new Set<string>();
  /** The sessions with a shell, subagent or workflow running beside their turns. */
  private background = new Set<string>();
  private doneUnseen = false;
  private dockShown = "";

  constructor(private host: AlertsHost) {}

  /** The sessions quitting would cut off: those in a turn, which one that asks you is too, or with background work. */
  get atWork(): string[] {
    return [...new Set([...this.working, ...this.background])];
  }

  /** How many sessions are busy: those in a turn, with background work, or with a card that waits. */
  get busySessions(): number {
    const asking = this.entries.flatMap((e) => ("sessionId" in e ? [e.sessionId] : []));
    return new Set([...this.working, ...this.background, ...asking]).size;
  }

  /** Applies a change to what Needs you lists: closes the notices of what is gone, and alerts for what is news. */
  onEntriesChanged({ entries, news, gone }: EntriesChange): void {
    const fills = this.entries.every(canWait);
    this.entries = counted(entries);
    for (const e of gone) this.closeNotice(entryKey(e));
    this.syncChrome();
    for (const [i, e] of news.entries()) {
      this.phone(e);
      if (this.alert(fills && i === 0)) this.notify(e);
    }
  }

  /** A session's turn started or ended, for the Dock icon; `own` for one it took by itself, whose end is no news. */
  onTurn(sessionId: string, started: boolean, own = false): void {
    if (started) {
      this.working.add(sessionId);
      this.closeNotice(finishKey(sessionId));
    }
    // Green until any MoonVane window is looked at; a turn that ends in front of the user needs no signal.
    else if (this.working.delete(sessionId) && !own && !this.host.isAnyWindowFocused()) {
      this.doneUnseen = true;
      this.notifyFinish(sessionId);
    }
    this.applyDock();
  }

  /** Says that a session is done with its turn, when Settings › Needs you & alerts asks for it. */
  private notifyFinish(sessionId: string): void {
    const s = this.host.readSettings();
    if (!s.finishNotices || this.quiet() || this.host.hasCoordinator(sessionId)) return;
    // The window plays the chime, so without one the system's own sound has to do.
    const chime = s.sound === "chime" && this.host.windowState() !== null;
    if (chime) this.host.chime();
    this.showNotice(finishKey(sessionId), {
      title: this.host.sessionName(sessionId),
      // A turn also ends on a question in the chat, or on an error.
      body: "Claude is done for now. Click to see how it went.",
      silent: chime,
      onClick: () => this.host.jumpTo(sessionId),
    });
  }

  /** A session's background work started, or the last of it ended. */
  onBackground(sessionId: string, running: boolean): void {
    if (running) this.background.add(sessionId);
    else this.background.delete(sessionId);
  }

  /** Drops sessions that no longer run from those at work, and names each by its name of now in the menu bar. */
  onSessionsChanged(list: readonly Pick<SessionInfo, "id" | "state">[]): void {
    for (const ids of [this.working, this.background]) {
      for (const id of [...ids]) if (!list.some((s) => s.id === id && s.state === "running")) ids.delete(id);
    }
    for (const key of [...this.notices.keys()]) {
      if (key.startsWith(FINISHED) && !list.some((s) => finishKey(s.id) === key)) this.closeNotice(key);
    }
    this.applyDock();
    this.refreshTray();
  }

  /** Showing the main window answers nothing; the user answers in the card there, so notices clear. */
  onMainWindowFocused(): void {
    this.clearNotices();
  }

  /** A finished turn is seen once any MoonVane window is in front: the main one, Settings or the answer panel. */
  onAnyWindowFocused(): void {
    this.doneUnseen = false;
    this.applyDock();
  }

  /** MoonVane is back in the Dock, with a new tile that needs its icon and badge again. */
  onDockShown(): void {
    this.dockShown = "";
    this.applyDock();
    this.applyBadge();
  }

  /** Re-evaluates Auto's Dock icon when the OS appearance flips. */
  onThemeUpdated(): void {
    this.applyDock();
  }

  /** Applies changed alert settings to the Dock badge and icon. */
  onSettingsChanged(): void {
    this.applyBadge();
    this.applyDock();
  }

  /** Pushes the current waiting count and everything it counts to the Status ring tray. */
  refreshTray(): void {
    const rows = this.entries.map((e) => trayEntry(e, (id) => this.host.sessionName(id)));
    this.host.updateTray(rows.length, rows);
  }

  /** Answers a card with one of its notice's buttons, from a notification or the menu bar; else the window answers. */
  answerFromOutside(sessionId: string, cardId: string, index: number): void {
    const open = this.host.card(sessionId, cardId);
    const msg = open ? answerFor(open, index) : null;
    if (!msg || !this.host.answerCard(sessionId, msg)) this.host.jumpTo(cardId);
  }

  /** Closes every open notification (on quit). */
  clearAll(): void {
    this.clearNotices();
  }

  /** Tells your phones of an entry once you aren't at the window: now, or when you leave it waiting there. */
  private phone(e: Counted): void {
    const w = this.host.windowState();
    // With no window open you aren't looking at one either.
    if (!w || shouldNotify(w) || this.host.leftAlone()) {
      if (!this.quiet()) this.host.tellPhones(e);
      return;
    }
    setTimeout(() => {
      if (this.entries.some((now) => entryKey(now) === entryKey(e))) this.phone(e);
    }, LOOK_AGAIN_MS);
  }

  private quiet(): boolean {
    return inQuietHours(this.host.readSettings().quietHours, this.host.now ? this.host.now() : new Date());
  }

  /**
   * What a new item in Needs you sets off while the window is out of sight, by Settings › Needs you & alerts: the
   * chime and one bounce when the queue fills (`first`), unless quiet hours keep it to the badge. True when a
   * notification may show.
   */
  private alert(first: boolean): boolean {
    const w = this.host.windowState();
    if (!w || !shouldNotify(w)) return false;
    const s = this.host.readSettings();
    // Quiet hours: the badge only.
    if (this.quiet()) return false;
    if (s.sound === "chime") this.host.chime();
    // One bounce when the queue fills, not one per card. An unsigned dev build gets no notifications on macOS
    // (UNErrorDomain error 1), so the bounce is what reaches the user there.
    // A critical bounce goes on until the app is activated, which is what Until seen means.
    if (first && s.dockBounce !== "never") {
      this.host.bounceDock(s.dockBounce === "until-seen" ? "critical" : "informational");
    }
    return s.notifications;
  }

  /** Shows an entry's notification: a click opens it, and a card's buttons answer where one press can. */
  private notify(e: Counted): void {
    const { title, body } = wordsOf(e);
    const silent = this.host.readSettings().sound === "chime";
    const notice = { title, body, silent, onClick: () => this.host.jumpTo(e.card.id) };
    if ("sessionId" in e) {
      const { sessionId, card } = e;
      const onAction = (index: number) => this.answerFromOutside(sessionId, card.id, index);
      this.showNotice(entryKey(e), { ...notice, actions: buttonsOf(card, body), onAction });
    } else this.showNotice(entryKey(e), notice);
  }

  private showNotice(key: string, spec: NoticeSpec): void {
    this.closeNotice(key);
    const handle = this.host.showNotice(spec);
    if (handle) this.notices.set(key, handle);
  }

  private closeNotice(key: string): void {
    const existing = this.notices.get(key);
    if (!existing) return;
    existing.close();
    this.notices.delete(key);
  }

  private clearNotices(): void {
    for (const n of this.notices.values()) n.close();
    this.notices.clear();
  }

  private syncChrome(): void {
    this.applyBadge();
    this.applyDock();
    this.refreshTray();
  }

  private applyBadge(): void {
    this.host.setBadge(this.host.readSettings().dockBadge ? this.entries.length : 0);
  }

  private applyDock(): void {
    const state = dockState(this.entries.length, this.doneUnseen, this.working.size);
    const file = dockIconFile(state, this.host.readSettings().dockIcon, this.host.isDark());
    if (file === this.dockShown) return;
    this.dockShown = file;
    this.host.setDockIcon(file);
  }
}
