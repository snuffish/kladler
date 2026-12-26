// The ways into Needs you and out of it (plan RO5). One module says where an entry opens, whether you come by its
// notification, the menu bar, ⌘J or ⌘K, and where it is answered.

import { type BuildEntry, type CloudEntry, type CommentsEntry, counted, type Entry } from "../../shared/cards.js";
import { threadKey } from "../devops/place.js";
import { chatOf, type Route, sessionOf, type To } from "../window/route.js";
import { filtered, type Listed, listed, type NeedsYouAt, opening, shownCard } from "./place.js";

/** The entry you land on from outside: the open one among those the filter shows, else the first. */
function landing(waiting: readonly Listed[], { filter, open }: NeedsYouAt): Listed | undefined {
  const fitting = filtered(waiting, filter);
  // A filter that shows nothing shows no card either.
  return fitting.length === 0 ? waiting[0] : shownCard(fitting, open);
}

/** The entry after the one Needs you shows (none when `inView` is false, so the first), among those the filter shows. */
function after(waiting: readonly Listed[], { filter, open }: NeedsYouAt, inView: boolean): Listed | undefined {
  const fitting = filtered(waiting, filter);
  if (fitting.length === 0) return waiting[0];
  const showing = inView ? shownCard(fitting, open) : undefined;
  return fitting[(showing ? fitting.indexOf(showing) + 1 : 0) % fitting.length];
}

/**
 * Where ⌘J goes from `from`: Needs you, at the next entry that waits. From `outside` the window (a notification, the
 * menu bar, ⌥⌘J) it goes to the entry named there while that waits, else to the open one, which hasn't been seen since.
 * Null stays.
 */
export function nextAt(waiting: readonly Entry[], from: Route, outside?: { id: string | null }): To | null {
  // A review already shown is where its push is seen, and coming back to the window has just done so.
  const seen = waiting.find((e) => "push" in e && e.push.sessionId === sessionOf(from));
  if (seen && seen.card.id === outside?.id) return null;
  const unseen = waiting.filter((e) => e !== seen);
  // Nothing quiet brings you here from another app.
  const entries = listed(outside ? counted(unseen) : unseen);
  const at = from["needs-you"];
  const named = entries.find((e) => e.card.id === outside?.id);
  const to = outside ? (named ?? landing(entries, at)) : after(entries, at, from.view === "needs-you");
  return to ? { view: "needs-you", ...opening(to.card, at) } : null;
}

/**
 * Where an entry is answered, what its ↵ or Look opens. A build's log, a pull request and a cloud session on claude.ai
 * aren't one place to go to.
 */
export function answeredAt(entry: Exclude<Entry, BuildEntry | CommentsEntry | CloudEntry>): To {
  if ("decided" in entry) return chatOf(entry.decided.sessionId, "decided");
  if ("asked" in entry) return chatOf(entry.asked.sessionId, "message");
  if ("mention" in entry) {
    const { organization, id, title } = entry.mention;
    return { view: "devops", tab: "threads", thread: threadKey(entry.mention), open: [{ organization, id, title }] };
  }
  if ("plan" in entry) return { view: "session", id: entry.plan.sessionId };
  return { view: "session", id: "push" in entry ? entry.push.sessionId : entry.sessionId };
}
