// What ⌘Q asks while sessions are busy: quit now, or once they are done. No Electron import, so tests drive it directly.

import type { QuitAnswer, QuitSession, Quitting } from "../../shared/quitting.js";

/** A held-down ⌘Q repeats, and must not answer the question it has just asked. */
const REPEATS_MS = 500;
/** Between two turns, such as before a message that waited goes in, a session looks done for a moment. */
export const SETTLE_MS = 2_000;
/** Claude reads what a subagent came to in a turn of its own, which shows only with the first word of its answer. */
export const READS_MS = 15_000;

export type QuitAskDeps = {
  /** The sessions quitting would cut off. */
  busy(): QuitSession[];
  /** False with no window to ask in, and as the computer shuts down: the system gives no time for a question. */
  canAsk(): boolean;
  /** Brings the window up, which asks. */
  show(): void;
  /** What the window shows of it changed; null for nothing. */
  changed(quitting: Quitting | null): void;
  /** Quitting goes ahead: takes back the answers that would start work in a session that is about to stop. */
  goes(): void;
  quit(): void;
};

/** One question for every way to quit. */
export class QuitAsk {
  private phase: "no" | "asks" | "waits" | "goes" = "no";
  private askedAt = 0;
  private settling: ReturnType<typeof setTimeout> | null = null;
  /** Until when a session that isn't busy may still go on by itself. */
  private settledAt = 0;

  constructor(private readonly deps: QuitAskDeps) {}

  /** Whether the app may quit now, on every try to. Asks when it may not; tried again while it asks, it may. */
  mayQuit(): boolean {
    if (this.phase === "goes") return true;
    const again = this.phase === "asks";
    if (again && Date.now() - this.askedAt < REPEATS_MS) return false;
    if (again || !this.deps.canAsk() || this.deps.busy().length === 0) {
      this.go();
      return true;
    }
    this.askedAt = Date.now();
    this.become("asks");
    this.deps.show();
    return false;
  }

  /** Your answer, also later while it waits. */
  answer(to: QuitAnswer): void {
    if (this.phase !== "asks" && this.phase !== "waits") return;
    if (to === "now") {
      this.go();
      this.deps.quit();
    } else this.become(to === "later" ? "waits" : "no");
  }

  /** What the window shows of it; null for nothing. */
  get quitting(): Quitting | null {
    return this.phase === "asks" || this.phase === "waits" ? { phase: this.phase, sessions: this.deps.busy() } : null;
  }

  /** What a session does changed. Quits once it waits and none is busy any more, and stays so for `settleMs`. */
  look(settleMs = SETTLE_MS): void {
    this.settledAt = Math.max(this.settledAt, Date.now() + settleMs);
    if (this.phase !== "asks" && this.phase !== "waits") return;
    this.deps.changed(this.quitting);
    this.settle();
  }

  private become(phase: "no" | "asks" | "waits"): void {
    this.phase = phase;
    this.deps.changed(this.quitting);
    this.settle();
  }

  private go(): void {
    this.phase = "goes";
    this.settle();
    this.deps.changed(null);
    this.deps.goes();
  }

  private settle(): void {
    if (this.settling) clearTimeout(this.settling);
    this.settling = null;
    if (this.phase !== "waits" || this.deps.busy().length > 0) return;
    this.settling = setTimeout(() => this.answer("now"), Math.max(SETTLE_MS, this.settledAt - Date.now()));
  }
}
