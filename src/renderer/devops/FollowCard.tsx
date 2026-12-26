// A session's pull request opened or was merged (plan DO16, boards follow-opened and follow-merged): what to do to its
// work items, in the band over the message box. Only Send sends it, and only what is ticked (decision 0059).

import type { FollowChange, Linked, Moved, Waits } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { ItemFollow } from "../../main/pulls/follows.js";
import type { FollowsBridge, ItemsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { BandHead } from "../../ui/components/Card.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useWaited } from "../chat/WaitingBand.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { ItemLink, PullLink } from "../linked.js";
import "./follow.css";

/** Where a session's offer comes from, and how what is ticked is sent. */
export type FollowSource = Pick<ItemsBridge, "link" | "move"> &
  Pick<FollowsBridge, "answer"> & {
    /** The session's offer now and on each change; returns an unsubscribe. */
    watch: (fn: (offer: ItemFollow | null) => void) => () => void;
  };

/** What came of a change: `over` when sending it again can't help. */
type Result = { state: "sent" } | { state: "not"; why: string; over: boolean };

function resultOf(answer: Linked | Moved | Waits): Result {
  switch (answer.state) {
    case "sent":
      return { state: "sent" };
    case "arrived":
      return { state: "not", why: "An earlier try had arrived after all, so this one wasn't sent.", over: true };
    case "changed":
      return { state: "not", why: `It changed since, and is ${answer.now} now. It wasn't moved.`, over: true };
    case "refused":
      if (answer.mayNot) return { state: "not", why: "This sign-in may not change it.", over: true };
      return { state: "not", why: `Azure DevOps didn't take it: ${answer.error}`, over: false };
    case "waits":
      return { state: "not", why: "You are offline, so it waits, and goes out when you are back.", over: true };
    case "unsure":
      return { state: "not", why: `No answer came: ${answer.error}. Try again looks first.`, over: false };
  }
}

/** Names an offer: the same one can come again, with its items as they are by then. */
export const followKey = ({ follow }: ItemFollow) => `${follow.when} ${follow.pull.repositoryId} ${follow.pull.id}`;
const rowOf = ({ kind, item }: FollowChange) => `${kind} ${item.id}`;
const hoursOf = ({ item }: FollowChange) => `hours ${item.id}`;
/** What came of a change says nothing about the item once that has changed. */
const triedOf = (change: FollowChange) => `${rowOf(change)} ${change.kind === "move" ? change.move.rev : ""}`;

/** What you did to an offer: the rows without a tick, what came of the changes, and whether it is being sent. */
type Sheet = { key: string; off: ReadonlySet<string>; results: ReadonlyMap<string, Result>; busy: boolean };

/** The session's offer until it is sent or put away, with its ticks. It outlives the card, which one of Claude's covers. */
export function useFollow(source: FollowSource) {
  const { watch, link, move, answer } = source;
  const [offer, setOffer] = useState<ItemFollow | null>(null);
  const [kept, setKept] = useState<Sheet | null>(null);
  useEffect(() => watch(setOffer), [watch]);
  if (!offer) return null;

  const key = followKey(offer);
  const fresh: Sheet = { key, off: new Set(), results: new Map(), busy: false };
  const sheet = kept?.key === key ? kept : fresh;
  // An answer that comes once another offer stands here is not about that one.
  const change = (to: (was: Sheet) => Partial<Sheet>) =>
    setKept((was) => (was && was.key !== key ? was : { ...(was ?? fresh), ...to(was ?? fresh) }));
  const { off, results, busy } = sheet;
  const { item, follow } = offer;
  const { pull, when, changes } = follow;
  const resultOn = (c: FollowChange) => results.get(triedOf(c));
  const settled = (c: FollowChange) => {
    const result = resultOn(c);
    return result !== undefined && (result.state === "sent" || result.over);
  };
  const on = (c: FollowChange) => !off.has(rowOf(c));
  const withHours = (c: FollowChange) => c.kind === "move" && c.hours !== null && on(c) && !off.has(hoursOf(c));
  const left = changes.filter((c) => on(c) && !settled(c));
  const count = left.reduce((n, c) => n + (withHours(c) ? 2 : 1), 0);
  const close = () => void answer({ item, pull, when });
  const sendOne = async (c: FollowChange): Promise<Result> => {
    try {
      if (c.kind === "link") return resultOf(await link(c.item, pull));
      const hours = c.hours && withHours(c) ? c.hours : null;
      const filled = hours ? [{ field: hours.field, value: "0" }] : [];
      const first = await move(c.item, { ...c.move, filled });
      // Agile and Basic processes empty Remaining Work on close themselves and refuse 0 (TF401320).
      if (hours && first.state === "refused" && first.mayNot === null && first.asks.length === 0)
        return resultOf(await move(c.item, { ...c.move, filled: [] }));
      return resultOf(first);
    } catch (err) {
      return { state: "not", why: errorText(err), over: false };
    }
  };
  const send = async () => {
    if (busy || left.length === 0) return;
    setKept({ ...sheet, busy: true });
    let all = true;
    for (const c of left) {
      const result = await sendOne(c);
      if (result.state !== "sent") all = false;
      change((was) => ({ results: new Map(was.results).set(triedOf(c), result) }));
    }
    change(() => ({ busy: false }));
    if (all && changes.every((c) => !on(c) || left.includes(c) || resultOn(c)?.state === "sent")) close();
  };
  const toggle = (row: string) => {
    const next = new Set(off);
    if (!next.delete(row)) next.add(row);
    setKept({ ...sheet, off: next });
  };
  const tried = changes.flatMap((c) => resultOn(c)?.state ?? []);
  return { offer, on, withHours, settled, resultOn, tried, busy, count, toggle, send: () => void send(), close };
}

type Following = NonNullable<ReturnType<typeof useFollow>>;

function titleOf({ when, pull, changes }: ItemFollow["follow"]): string {
  const does = [
    changes.some((c) => c.kind === "link") && "link it",
    changes.some((c) => c.kind === "move") && (when === "merged" ? "close its tasks" : "move the task"),
  ].filter((what) => what !== false);
  const asks = does.join(" and ");
  return `!${pull.id} is ${when === "merged" ? "merged" : "ready"}. ${asks.charAt(0).toUpperCase()}${asks.slice(1)}?`;
}

/** One line of what is sent: ticked, or what came of it. */
function Row(props: {
  tick: ReactNode;
  children: ReactNode;
  /** At the right: what it becomes. */
  to: ReactNode;
  why?: string | undefined;
}) {
  return (
    <li>
      <div className="kd-follow-row">
        {props.tick}
        <span className="kd-follow-what">{props.children}</span>
        <span className="kd-follow-to">{props.to}</span>
      </div>
      {props.why && (
        <p className="kd-follow-why" role="alert">
          <StatusRing state="error" size={14} />
          {props.why}
        </p>
      )}
    </li>
  );
}

function Change({ following, change }: { following: Following; change: FollowChange }) {
  const { offer, busy, on, withHours, toggle } = following;
  const { item } = change;
  const result = following.resultOn(change);
  const tick = (row: string, checked: boolean, name: string, dead: boolean) =>
    result?.state === "sent" && checked ? (
      <span className="kd-follow-sent" role="img" aria-label="Sent">
        ✓
      </span>
    ) : (
      <input
        type="checkbox"
        aria-label={name}
        checked={checked}
        disabled={busy || dead || following.settled(change)}
        onChange={() => toggle(row)}
      />
    );
  const number = (
    <ItemLink item={item} url={item.url}>
      #{item.id}
    </ItemLink>
  );
  const why = result?.state === "not" ? result.why : undefined;
  if (change.kind === "link") {
    const { pull } = offer.follow;
    return (
      <Row
        tick={tick(rowOf(change), on(change), `Link !${pull.id} to #${item.id}`, false)}
        to={<span className="kd-follow-link">link</span>}
        why={why}
      >
        Link{" "}
        <PullLink pull={pull} url={pull.url}>
          !{pull.id}
        </PullLink>{" "}
        to {number}
      </Row>
    );
  }
  const { move, hours } = change;
  return (
    <>
      <Row
        tick={tick(rowOf(change), on(change), `Move #${item.id} to ${move.to}`, false)}
        to={
          <>
            {move.from} <span>to</span> <strong>{move.to}</strong>
          </>
        }
        why={why}
      >
        Move {number} {item.title}
        {item.of && `, ${item.of.split(" ")[0]}'s`}
      </Row>
      {hours && (
        // It goes with the move, in one change.
        <Row
          tick={tick(hoursOf(change), withHours(change), `Remaining work on #${item.id} to 0 h`, !on(change))}
          to={
            <>
              {hours.left} h <span>to</span> <strong>0 h</strong>
            </>
          }
        >
          Remaining work on #{item.id}
        </Row>
      )}
    </>
  );
}

function noteOf({ offer, tried, count }: Following): string {
  const { stays } = offer.follow;
  if (tried.includes("not")) return tried.includes("sent") ? "Only the lines with ✓ went out." : "Nothing went out.";
  if (stays) return `#${stays.id} stays ${stays.state}.`;
  return count === 0 ? "Nothing is ticked." : "This is everything that is sent, as you.";
}

function sendsOf({ busy, tried, count }: Following): string {
  if (busy) return "Sending…";
  if (tried.includes("not")) return "Try again";
  return `Send ${count} ${count === 1 ? "change" : "changes"}`;
}

export function FollowCard({ following, mac = isMac() }: { following: Following; mac?: boolean }) {
  const { offer, busy, count, tried, close } = following;
  const time = useWaited(offer.at);
  const title = titleOf(offer.follow);
  const box = useRef<HTMLElement>(null);
  const send = () => {
    // What has the focus is disabled while it sends, and the keys must keep acting here.
    if (box.current?.contains(document.activeElement)) box.current.focus();
    following.send();
  };
  // Only while the focus is in the card: in the message box Esc stops Claude.
  const onKeyDown = (e: KeyboardEvent) => {
    const sends = e.key === "Enter" && (e.metaKey || e.ctrlKey);
    if (!sends && e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || busy) return;
    if (sends) send();
    else close();
  };
  return (
    <section ref={box} tabIndex={-1} className="kd-band kd-follow" aria-label={title} onKeyDown={onKeyDown}>
      <BandHead ring="waiting" label="Azure DevOps" meta={time} more={0} />
      <h3 className="kd-band-title">{title}</h3>
      <ul className="kd-follow-list">
        {offer.follow.changes.map((change) => (
          <Change key={rowOf(change)} {...{ following, change }} />
        ))}
      </ul>
      <footer className="kd-follow-foot">
        <p>{noteOf(following)}</p>
        <Button variant="quiet" kbd="Esc" disabled={busy} onClick={close}>
          {tried.length > 0 ? "Close" : "Not now"}
        </Button>
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={busy || count === 0} onClick={send}>
          {sendsOf(following)}
        </Button>
      </footer>
    </section>
  );
}
