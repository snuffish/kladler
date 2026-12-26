import type { DrawingEnd } from "../../shared/ipc.js";

/** A drawing that runs: the host of its address, which names it, and its process with what that uses. */
export type RunningDrawing = { host: string; pid: number; cpuSeconds: number; megabytes: number };

/** One uses about 110 MB before it draws anything. */
const MOST_MEGABYTES = 400;
/** Longer than any picture takes to work out, and short enough that a fan doesn't come on for it. */
const MOST_BUSY_MS = 10_000;
/** The share of one core that counts as busy: an endless loop takes it all, and an animation far from it. */
const BUSY = 0.9;
const CHECK_MS = 1000;

type Seen = { at: number; cpuSeconds: number; busySince: number | null };

/**
 * Ends a drawing with code that runs away (decision 0095). Each has a process of its own, so ending that ends the drawing
 * and nothing else. It looks only while there are drawings.
 */
export class DrawingGuard {
  private seen = new Map<string, Seen>();
  private timer: NodeJS.Timeout | null = null;
  private quietChecks = 0;

  constructor(
    private deps: {
      running: () => RunningDrawing[];
      end: (pid: number) => void;
      onEnd: (host: string, why: DrawingEnd) => void;
    },
  ) {}

  /** A drawing is about to run. */
  watch(): void {
    this.quietChecks = 0;
    this.timer ??= setInterval(() => this.check(), CHECK_MS);
  }

  private check(): void {
    const running = this.deps.running();
    for (const host of this.seen.keys()) {
      if (running.some((drawing) => drawing.host === host)) continue;
      // Gone by itself. When the page took it away, nothing there listens for it any more.
      this.seen.delete(host);
      this.deps.onEnd(host, "crashed");
    }
    for (const drawing of running) this.look(drawing);
    // The first one asked for may not be in its frame yet.
    this.quietChecks = running.length > 0 ? 0 : this.quietChecks + 1;
    if (this.timer && this.quietChecks > 3) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private look({ host, pid, cpuSeconds, megabytes }: RunningDrawing): void {
    const at = Date.now();
    const last = this.seen.get(host);
    const busy = last && (cpuSeconds - last.cpuSeconds) * 1000 >= BUSY * (at - last.at);
    const busySince = busy ? (last.busySince ?? last.at) : null;
    const why = megabytes > MOST_MEGABYTES ? "memory" : busySince !== null && at - busySince >= MOST_BUSY_MS && "busy";
    if (!why) {
      this.seen.set(host, { at, cpuSeconds, busySince });
      return;
    }
    this.stop(host, pid, why);
  }

  /** Ends a drawing now, and says why in its place. */
  stop(host: string, pid: number, why: DrawingEnd): void {
    this.seen.delete(host);
    this.deps.end(pid);
    this.deps.onEnd(host, why);
  }
}
