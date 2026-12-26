// What Settings › Phone shows (decision 1651), as main sends it to the page, and what a phone's page gets
// and sends.

import type { ApprovalChange, LatestTurn, Question, WaitingSurface } from "@moonvane/core/protocol";

/** A paired phone, as Settings lists it; `seenAt` is within a minute. */
export type Phone = { id: string; name: string; pairedAt: number; seenAt: number };

/** What pairs one phone, until `until` (ms since the epoch). */
export type PairingCode = { code: string; until: number };

/**
 * The HTTPS address Tailscale gives MoonVane. `consent`: HTTPS is off for your devices, and `url` is Tailscale's page
 * that turns it on.
 */
export type PhoneAddress =
  | { state: "waiting" }
  | { state: "works"; host: string }
  | { state: "consent"; url: string }
  | { state: "failed"; why: string };

export type PhoneState = {
  /** `looking` until Tailscale has answered once. */
  tailscale: "off" | "looking" | "missing" | "stopped" | "running";
  address: PhoneAddress;
  code: PairingCode | null;
  phones: Phone[];
};

/**
 * One row of the phone's list; `at` is since when it waits or works, else when something last happened in it. `id` is
 * the card's in what needs you, else the session's.
 */
export type PhoneRow = {
  id: string;
  /** The link of the session it opens, or whose card it is, which a relaunch keeps; null for what comes from no session. */
  session: string | null;
  name: string;
  line: string;
  ring: "idle" | "waiting" | "working" | "done";
  at: number | null;
  /** The card is answered, and Undo takes that back until then. */
  until?: number;
};

/** What a paired phone shows first: what needs you, in Needs you's order, then the other sessions, the latest first. */
export type PhoneList = { computer: string; waiting: PhoneRow[]; sessions: PhoneRow[] };

/** A session's page: its row, with its link as the id, and its last turn once its process has told it. */
export type PhoneSession = Omit<PhoneRow, "session"> & {
  /** It can take a message. */
  running: boolean;
  latest: LatestTurn | null;
  /** What you wrote on a phone that Claude doesn't have yet. */
  unread: string[];
};

/** A card's page; `elsewhere` is one that a phone can't answer. */
export type PhoneCard = {
  id: string;
  name: string;
  /** The folder's name; null for what comes from no session. */
  folder: string | null;
  title: string;
  at: number | null;
  ask:
    | { kind: "approval"; detail: string; change?: ApprovalChange }
    | { kind: "question"; questions: Question[] }
    | { kind: "pick"; choices: WaitingSurface["choices"]; recommended?: string | null }
    | { kind: "elsewhere" };
};

/** What the page has open, as its stream's address names it (`?session=…&card=…`). */
export type PhoneAt = { session: string | null; card: string | null };

/** What the page shows: the list, and what is open; null where that is gone. */
export type PhoneShown = PhoneList & { session: PhoneSession | null; card: PhoneCard | null };

/** What a phone may answer: never Always or trust, which last longer than one answer. */
export type PhoneAnswer =
  { decision: "allow" } | { decision: "deny"; note?: string } | { answers: Record<string, string> } | { pick: string };

/** What the page sends, each to its own path; a refusal comes back as words to show. */
export type PhoneSends = {
  "/api/answer": { session: string; card: string; answer: PhoneAnswer };
  "/api/undo": { session: string; card: string };
  "/api/message": { session: string; text: string };
};

/** Where the page follows what it shows: one JSON `PhoneShown` an event, on each change and at least every `BEAT_MS`. */
export const PHONE_LIST = "/api/list";
export const BEAT_MS = 15_000;

/** Where the page gets the key for notifications, and says where they go (`{ push }`). */
export const PHONE_PUSH = "/api/push";

/** A computer's name out of its address on Tailscale. */
export const computerOf = (host: string): string => host.split(".")[0] ?? host;
