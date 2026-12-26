import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../answer-key.js";
import { isMac, modKey } from "../keys.js";
import { knownError } from "./known-errors.js";

/** A session that stopped, and stays so until you start it again. */
export interface Stopped {
  title: string;
  /** What broke it, as Claude Code or its process wrote it, or the folder that is gone; "" when you stopped it. */
  error: string;
  /** How the turn it cut short stands, when that isn't an error of its own. */
  state?: string | undefined;
  /** What it leaves, and what goes on without it; "" for nothing to say. */
  next: string;
  /** When, for the state of the turn it cut short. */
  when: string;
  onStart: () => void;
  /** What `onStart` does when that isn't only to start it, as the way on that is suggested. */
  start?: string | undefined;
  /** Archives it (⌘⌫); undefined where that isn't offered. */
  onArchive?: (() => void) | undefined;
  /** Its view is the shown one, so R starts it. */
  keys: boolean;
}

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const inWords = (n: number): string => NUMBERS[n] ?? String(n);

/** What became of a coordinator, and what went wrong: how often its request failed, or that its process ended. */
export function coordinatorStopped(why: { error?: string | undefined; tries?: number | undefined }): string {
  const { error = "", tries = 1 } = why;
  const often = tries === 2 ? "twice" : `${inWords(tries)} times`;
  const what = tries > 1 ? `The request failed ${often}.` : knownError(error)?.what;
  return `The coordinator stopped. ${what ?? "Its request failed."}`;
}

/** Why a session stopped, what it leaves, and Start it again: in the band an error of a turn has. */
export function StoppedBand({ title, error, next, onStart, start, onArchive, keys }: Stopped) {
  useSingleKey(keys, "r", onStart);
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">{title}</h4>
      {error && <p className="kd-ended-text">{error}</p>}
      {next && <p>{next}</p>}
      <div className="kd-ended-actions">
        <Button variant={start ? "primary" : "secondary"} kbd="R" onClick={onStart}>
          {start ?? "Start it again"}
        </Button>
        {onArchive && (
          <Button variant="secondary" kbd={modKey(isMac(), "⌫")} onClick={onArchive}>
            Archive
          </Button>
        )}
      </div>
    </div>
  );
}
