// What ⌘Q asks while sessions are busy, as main tells the window.

/** A session that quitting would cut off. */
export type QuitSession = {
  id: string;
  /** What you allowed there that hasn't left yet, so it can still not run; absent for nothing. */
  allowed?: { runs: string } | { starts: number };
  /** Something there waits for your answer. */
  asks?: true;
};

/** `asks`: whether to quit now. `waits`: MoonVane quits once these are done. */
export type Quitting = { phase: "asks" | "waits"; sessions: QuitSession[] };

export const QUIT_ANSWERS = ["stay", "now", "later"] as const;
export type QuitAnswer = (typeof QUIT_ANSWERS)[number];

export interface QuitBridge {
  /** Calls `fn` with what ⌘Q asks now, then after each change, until unsubscribed; null while it asks nothing. */
  onChange(fn: (quitting: Quitting | null) => void): () => void;
  /** Quits now, once the busy sessions are done (`later`), or not at all. */
  answer(to: QuitAnswer): Promise<void>;
}
