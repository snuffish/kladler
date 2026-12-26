import type { DrawingEnd } from "../../shared/ipc.js";

/** A drawing that runs: the host of its address, which names it, and its process with what that uses. */
export type RunningDrawing = { host: string; pid: number; cpuSeconds: number; megabytes: number };

/** One uses about 110 MB before it draws anything. */
const MOST_MEGABYTES = 400;
/** The share of one core, over time, that a drawing may take: a fair animation takes some 0.55 of one. */
const FAIR = 0.8;
/** How many seconds of a core one may take beyond that before it is ended. An endless loop gets there in 10 seconds. */
const MOST_OVER = 10 * (1 - FAIR);
/** Slower than this is less than 20 frames a second. */
const SLOW_FRAME_MS = 50;
const MOST_SLOW_MS = 10_000;
const CHECK_MS = 1000;
/** An address can hold all that a drawing knows, and it is shown to the user. */
const MOST_ADDRESS = 200;

/** `over` is what it took beyond its fair share. A rest pays that back at the same rate, and doesn't clear it. */
type Seen = { at: number; cpuSeconds: number; over: number };

/**
 * Ends a drawing with code that runs away (decision 0095). Each has a process of its own, so ending that ends the drawing
 * and nothing else. It looks only while there are drawings.
 *
 * What a drawing has the graphics process do is in no number of its own process, and that process is the whole window's.
 * So when the window's frames come slowly, the drawing that worked the most goes, and then the next if that didn't help.
 */
export class DrawingGuard {
  private seen = new Map<string, Seen>();
  private timer: NodeJS.Timeout | null = null;
  private quietChecks = 0;
  /** How long the window's frames have come slowly, and what each drawing had used when that began or it came. */
  private slow: { ms: number; at: number; used: Map<string, number> } | null = null;

  constructor(
    private deps: {
      running: () => RunningDrawing[];
      end: (pid: number) => void;
      onEnd: (host: string, why: DrawingEnd) => void;
      /** Asks the window how fast its frames come; it answers with `frames`. */
      askFrames: () => void;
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
    const working = running.some(({ host, cpuSeconds }) => cpuSeconds > (this.seen.get(host)?.cpuSeconds ?? 0));
    for (const drawing of running) this.look(drawing);
    if (running.length === 0) this.slow = null;
    // A still drawing slows nothing, and asking makes the window draw.
    else if (working || this.slow) this.deps.askFrames();
    // The first one asked for may not be in its frame yet.
    this.quietChecks = running.length > 0 ? 0 : this.quietChecks + 1;
    if (this.timer && this.quietChecks > 3) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** How long each of the window's frames takes, or null when it can't tell, such as while it is hidden or busy itself. */
  frames(ms: number | null): void {
    const now = Date.now();
    const running = this.deps.running();
    if (!this.slow) {
      if (ms === null || ms < SLOW_FRAME_MS) return;
      this.slow = { ms: 0, at: now, used: new Map() };
    }
    const { slow } = this;
    const since = now - slow.at;
    slow.at = now;
    for (const { host, cpuSeconds } of running) if (!slow.used.has(host)) slow.used.set(host, cpuSeconds);
    // As for a busy core, a moment's rest pays back only as much as it lasts.
    if (ms !== null) slow.ms += ms < SLOW_FRAME_MS ? -since : since;
    if (slow.ms < 0) this.slow = null;
    if (slow.ms < MOST_SLOW_MS) return;
    const worked = ({ host, cpuSeconds }: RunningDrawing) => cpuSeconds - (slow.used.get(host) ?? cpuSeconds);
    const [most] = running.sort((a, b) => worked(b) - worked(a));
    this.slow = null;
    // One that did nothing isn't what slows the window.
    if (most && worked(most) > 0) this.stop(most.host, most.pid, "slow");
  }

  private look({ host, pid, cpuSeconds, megabytes }: RunningDrawing): void {
    const at = Date.now();
    const last = this.seen.get(host);
    const seconds = last ? (at - last.at) / 1000 : 0;
    // At most one core: more would end it sooner than the time it is promised.
    const used = last ? Math.min(cpuSeconds - last.cpuSeconds, seconds) : 0;
    const over = Math.max(0, (last?.over ?? 0) + used - FAIR * seconds);
    const why = megabytes > MOST_MEGABYTES ? "memory" : over >= MOST_OVER - 1e-6 && "busy";
    if (!why) {
      this.seen.set(host, { at, cpuSeconds, over });
      return;
    }
    this.stop(host, pid, why);
  }

  /** A drawing tried to go to `address`. The page takes its frame away as it hears that, and its process goes with it. */
  left(host: string, address: string): void {
    const shown = address.length > MOST_ADDRESS ? `${address.slice(0, MOST_ADDRESS)}…` : address;
    this.deps.onEnd(host, { left: shown });
  }

  /** Ends a drawing now, and says why in its place. */
  stop(host: string, pid: number, why: DrawingEnd): void {
    this.seen.delete(host);
    this.deps.end(pid);
    this.deps.onEnd(host, why);
  }
}
