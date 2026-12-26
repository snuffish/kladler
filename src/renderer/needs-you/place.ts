// Where you are in Needs you: the entry that is open and the chip picked, which ⌘J goes on from as the view shows it.

import type { DecidedEntry, Entry, PastAsk } from "../../shared/cards.js";

/** What Needs you opens one at a time and ⌘J walks; what a coordinator decided has only its row. */
export type Listed = Exclude<Entry, DecidedEntry>;
type Kind = Listed["card"]["kind"] | PastAsk["kind"];

/** The entries that open, in the list's order. */
export const listed = (queue: readonly Entry[]): readonly Listed[] =>
  queue.filter((e): e is Listed => !("decided" in e));

/** Needs you's filter chips. Trust prompts count as approvals: both ask leave to go on. */
export const FILTERS = [
  { value: "all", label: "All" },
  { value: "questions", label: "Questions" },
  { value: "approvals", label: "Approvals" },
  { value: "surfaces", label: "Surfaces" },
  { value: "plans", label: "Plans" },
  { value: "devops", label: "DevOps" },
  { value: "cloud", label: "Cloud" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

/** `open`: the open entry's card id; the first is open when it is null or gone. */
export type NeedsYouAt = { open: string | null; filter: Filter };
export const NEEDS_YOU_START: NeedsYouAt = { open: null, filter: "all" };

/** Which chip an entry, or an earlier ask, falls under. */
const CHIP: Record<Kind, Filter> = {
  question: "questions",
  approval: "approvals",
  trust: "approvals",
  compact: "approvals",
  proposal: "approvals",
  screen: "surfaces",
  surface: "surfaces",
  plan: "plans",
  mention: "devops",
  build: "devops",
  push: "devops",
  comments: "devops",
  cloud: "cloud",
  asked: "questions",
};

/** Whether the filter shows the entry, or an earlier ask of its kind. */
export const fits = (card: { kind: Kind }, filter: Filter) => filter === "all" || CHIP[card.kind] === filter;

/** The entries the filter shows, in the list's order. */
export const filtered = (queue: readonly Listed[], filter: Filter): readonly Listed[] =>
  filter === "all" ? queue : queue.filter((w) => fits(w.card, filter));

/** The entry Needs you shows open: the picked one while it waits, else the first. */
export const shownCard = (queue: readonly Listed[], open: string | null): Listed | undefined =>
  queue.find((w) => w.card.id === open) ?? queue[0];

/** Needs you with `card` open: under All where the chip picked hides it, rather than another opening in its place. */
export const opening = (card: Listed["card"], { filter }: NeedsYouAt): NeedsYouAt => ({
  open: card.id,
  filter: fits(card, filter) ? filter : "all",
});
