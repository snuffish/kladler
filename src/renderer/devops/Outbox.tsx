// What you approved for work items while offline (plan DO14, board offline-outbox): the band that says so, and the sheet
// that lists it, where each can be removed, edited, or sent after all when its item has changed.

import { followsHeld, type ReplyTo, type Unsent, type WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { ItemsBridge, OutboxBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { CALLED, type Editing } from "./item/Edit.js";
import { toEdit } from "./item/editable.js";
import { calledOf } from "./item/Move.js";
import { ReadPicture, RichText } from "./item/RichText.js";
import type { OpenItem } from "./item/WorkItemPage.js";
import { type DevOpsAt, threadKey } from "./place.js";
import { Band, when } from "./WorkBand.js";
import "./outbox.css";

type Change = Extract<Unsent["approved"], { change: unknown }>["change"];

const changeOf = ({ approved }: Unsent): Change | null => ("change" in approved ? approved.change : null);
/** Whether the item is nobody's afterwards. */
const unassigns = (change: Change) => "unassign" in change && change.unassign === true;
const isMove = (change: Change) => change.what === "state" || change.what === "sprint";
/** What a change sets, by the name people read. */
const named = (change: Change, value: string) =>
  change.what === "state" || change.what === "sprint" ? calledOf(change.what, value) : value;

/** Those that you have to say something about. */
const heldOf = (waiting: readonly Unsent[]) => waiting.filter(({ held }) => held && held.why !== "going");

/** Accurate band title: unsure/arrived changes may already be in Azure DevOps, so never claim they "weren't sent". */
function heldTitle(held: readonly Unsent[]): string {
  const maybeArrived = held.some((w) => w.held?.why === "unsure" || w.held?.why === "arrived");
  if (!maybeArrived) return held.length === 1 ? "A change wasn't sent." : `${held.length} changes weren't sent.`;
  if (held.length === 1) {
    return held[0]?.held?.why === "arrived" ? "An earlier try arrived." : "A change may have arrived.";
  }
  return `${held.length} changes need a look.`;
}

function changedWhy(one: Unsent, held: Extract<NonNullable<Unsent["held"]>, { why: "changed" }>): string {
  const { id } = one;
  const change = changeOf(one);
  if (held.what && held.what.length > 0) {
    const listed = new Intl.ListFormat("en").format(held.what);
    const lead = held.who ? `${held.who} changed ${listed}` : `Changed ${listed}`;
    if (change && unassigns(change)) return `${lead} on #${id}, and someone else may have it now. Look at the item.`;
    if (change && held.now !== null && !isMove(change)) return `${lead}. Edit shows both.`;
    return `${lead} on #${id} since you approved this.`;
  }
  if (change && unassigns(change))
    return `#${id} has changed since you approved this, and someone else may have it now. Look at the item.`;
  if (!change || held.now === null) return `#${id} has changed since you approved this.`;
  if (isMove(change)) return `#${id} was moved to ${named(change, held.now)} since you approved this.`;
  return "The same text has changed since you approved this. Edit shows both.";
}

/** Why it wasn't sent, and what may help. */
function whyOf(one: Unsent): string | null {
  const { held } = one;
  switch (held?.why) {
    case undefined:
      return null;
    case "going":
      return "On its way now.";
    case "refused":
      return `It wasn't sent: ${held.error}`;
    case "arrived":
      return "An earlier try had arrived after all, so this one wasn't sent. Look at the item.";
    case "unsure":
      return "No answer came, so it may have arrived. Look at the item before you send it again.";
    case "changed":
      return changedWhy(one, held);
  }
}

/** Whether it can go out as it is to the item as it is now. */
function canSend(one: Unsent): boolean {
  const { held } = one;
  if (held?.why === "refused") return true;
  if (held?.why !== "changed") return false;
  const change = changeOf(one);
  // Nobody loses the item to a move approved before they got it.
  if (change && unassigns(change)) return false;
  // Another text of someone else isn't written over unseen.
  return !change || held.now === null || (isMove(change) && held.now !== change.to);
}

/** How many waiting changes on this item release together when `one` is approved (including `one`). */
function releaseCount(one: Unsent, waiting: readonly Unsent[]): number {
  if (one.held?.why !== "changed") return 1;
  const held = one.held;
  const key = threadKey(one);
  const idx = waiting.indexOf(one);
  let count = 1;
  for (const w of waiting.slice(idx + 1)) {
    if (threadKey(w) === key && followsHeld(w, held, one.rev)) count++;
  }
  return count;
}

function sendLabel(one: Unsent, waiting: readonly Unsent[]): string {
  if (one.held?.why === "refused") return "Try again";
  const count = releaseCount(one, waiting);
  if (count === 1) return "Send it anyway";
  return count === 2 ? "Send both anyway" : `Send all ${count} anyway`;
}

/** Whether `one` waits behind an earlier held change on the same item and will be sent with it. */
function followsEarlier(one: Unsent, waiting: readonly Unsent[]): boolean {
  if (one.held !== null) return false;
  const key = threadKey(one);
  const idx = waiting.indexOf(one);
  return waiting
    .slice(0, idx)
    .some(
      (prev) =>
        threadKey(prev) === key &&
        prev.held?.why === "changed" &&
        canSend(prev) &&
        followsHeld(one, prev.held, prev.rev),
    );
}

/** The band while something waits or was held, and over an item's page while you are `offline`, with when it was read. */
export function OutboxBand(props: {
  waiting: readonly Unsent[];
  offline?: { readAt: string; onRetry: () => void } | undefined;
  signInRefused?: boolean;
  now: number;
  onList: () => void;
}) {
  const { waiting, offline, signInRefused = false, now, onList } = props;
  const held = heldOf(waiting);
  const [first] = held;
  const button = (says: string) => (
    <Button variant="secondary" kbd="W" onClick={onList}>
      {says}
    </Button>
  );
  const wrong = first && (
    <Band tone="error" title={heldTitle(held)} action={button("Look at it")}>
      {whyOf(first)}
    </Band>
  );
  const count = waiting.length;
  const waits = `${count} ${count === 1 ? "waits" : "wait"} to go out`;
  if (offline)
    return (
      <>
        {wrong}
        <Band
          tone="plain"
          title="You are offline."
          action={
            count > 0 && !wrong ? (
              button(waits)
            ) : (
              <Button variant="secondary" kbd={modKey(isMac(), "R")} onClick={offline.onRetry}>
                Try again
              </Button>
            )
          }
        >
          This is what was read {when(offline.readAt, now)}. What you send waits here and goes out when you are back.
        </Band>
      </>
    );
  if (wrong) return wrong;
  if (count === 0) return null;
  return (
    <Band tone="plain" title={count === 1 ? "A change waits." : `${count} changes wait.`} action={button(waits)}>
      {signInRefused
        ? "It goes out once you sign in again."
        : "What you sent while offline goes out when you are back."}
    </Band>
  );
}

const Quoted = ({ said }: { said: Pick<ReplyTo, "text"> }) => <q className="kd-outbox-said">{said.text}</q>;

/** Provides `items.picture` scoped to one organization without recreating the reader callback each render. */
function OrgPicture(props: {
  organization: string;
  picture: (organization: string, src: string) => Promise<string>;
  children: ReactNode;
}) {
  const { organization, picture, children } = props;
  const read = useCallback((src: string) => picture(organization, src), [picture, organization]);
  return <ReadPicture value={read}>{children}</ReadPicture>;
}

/** "Microsoft.VSTS.Scheduling.RemainingWork" as "Remaining work". */
function fieldName(field: string): string {
  const words = (field.split(".").at(-1) ?? field)
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .trim()
    .toLowerCase();
  return words ? `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}` : field;
}

/** What it does to its item, all of it. */
function What({
  one,
  picture,
}: {
  one: Unsent;
  picture: (organization: string, src: string) => Promise<string>;
}): ReactNode {
  const { approved, id, title } = one;
  if ("comment" in approved)
    return (
      <>
        #{id}: <Quoted said={approved.comment} />
      </>
    );
  const { change } = approved;
  const { comment, filled } = change;
  const long = change.what === "description" || change.what === "criteria";
  return (
    <>
      #{id} {title}
      {long ? (
        <>
          : the {CALLED[change.what]} becomes
          <div className="kd-outbox-text">
            {change.to === "" ? (
              "Nothing"
            ) : (
              <OrgPicture organization={one.organization} picture={picture}>
                <RichText text={{ format: change.markdown ? "markdown" : "html", text: change.to }} />
              </OrgPicture>
            )}
          </div>
        </>
      ) : change.from === change.to && unassigns(change) ? null : (
        <span className="kd-move-state">
          , <del>{named(change, change.from)}</del> to <strong>{named(change, change.to)}</strong>
        </span>
      )}
      {unassigns(change) && ", assigned to nobody"}
      {filled.map(({ field, value }) => `, ${fieldName(field)}: ${value}`)}
      {comment && (
        <>
          , with <Quoted said={comment} />
        </>
      )}
    </>
  );
}

const kindOf = (one: Unsent) => {
  const change = changeOf(one);
  if (!change) return "Reply";
  return isMove(change) ? "Move" : "Edit";
};

/** Mounted while open (board offline-outbox). J and K go through what waits, and the buttons act on the one picked. */
function OutboxSheet(props: {
  waiting: readonly Unsent[];
  signInRefused: boolean;
  picture: (organization: string, src: string) => Promise<string>;
  onRemove: (one: Unsent) => void;
  onEdit: (one: Unsent) => void;
  onSend: (one: Unsent) => void;
  onOpen: (one: Unsent) => void;
  onClose: () => void;
}) {
  const { waiting, signInRefused, picture, onRemove, onEdit, onSend, onOpen, onClose } = props;
  const [key, setKey] = useState<string | null>(null);
  const [first] = waiting;
  const picked = waiting.find((w) => w.key === key) ?? heldOf(waiting)[0] ?? first;
  const body = useRef<HTMLDivElement>(null);
  // A button that goes with the one it acted on takes the focus with it.
  useEffect(() => {
    if (!body.current?.closest("[role=dialog]")?.contains(document.activeElement)) body.current?.focus();
  });
  // The one the keys act on is never out of sight.
  const pickedKey = picked?.key;
  useEffect(() => {
    if (pickedKey) body.current?.querySelector("li[aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }, [pickedKey]);
  // The last one went out, or you removed it.
  useEffect(() => {
    if (!picked) onClose();
  }, [picked, onClose]);
  if (!picked) return null;
  const change = changeOf(picked);
  const going = picked.held?.why === "going";
  const editable = !going && (!change || !isMove(change));
  const step = (by: number) => setKey(waiting[waiting.indexOf(picked) + by]?.key ?? picked.key);
  const acts: Record<string, (() => void) | false> = {
    j: () => step(1),
    k: () => step(-1),
    ArrowDown: () => step(1),
    ArrowUp: () => step(-1),
    Backspace: !going && (() => onRemove(picked)),
    e: editable && (() => onEdit(picked)),
    o: () => onOpen(picked),
  };
  // The view behind it has keys of its own.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    const mod = e.metaKey || e.ctrlKey;
    const act = mod ? e.key === "Enter" && canSend(picked) && (() => onSend(picked)) : acts[e.key];
    if (!act || e.repeat || e.altKey) return;
    e.preventDefault();
    act();
  };
  const several = waiting.length > 1;
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-send" aria-label="Waits to go out" onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Waits to go out</h2>
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body" ref={body} tabIndex={-1}>
          <p className="kd-outbox-lead">
            {signInRefused
              ? "It goes out in this order once you sign in again. If someone changed the item meanwhile, MoonVane asks you first."
              : "It goes out in this order when you are back online. If someone changed the item meanwhile, MoonVane asks you first."}
          </p>
          <ul className="kd-outbox-list">
            {waiting.map((one) => {
              const why = whyOf(one);
              const follows = followsEarlier(one, waiting);
              return (
                <li key={one.key} aria-current={(several && one === picked) || undefined}>
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: J and K pick one with the keys. */}
                  <dl className="kd-send-facts" onClick={() => setKey(one.key)}>
                    <dt>{kindOf(one)}</dt>
                    <dd>
                      <What one={one} picture={picture} />
                      {why && <p className="kd-outbox-why">{why}</p>}
                      {follows && (
                        <p className="kd-outbox-follows">
                          Waits behind #{one.id} above — sent together if you approve.
                        </p>
                      )}
                    </dd>
                  </dl>
                </li>
              );
            })}
          </ul>
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="quiet" kbd="O" onClick={() => onOpen(picked)}>
            Open #{picked.id}
          </Button>
          <span className="kd-outbox-gap" />
          <Button variant="secondary" kbd="⌫" disabled={going} onClick={() => onRemove(picked)}>
            Remove it
          </Button>
          {editable && (
            <Button variant="secondary" kbd="E" onClick={() => onEdit(picked)}>
              Edit
            </Button>
          )}
          {canSend(picked) && (
            <Button variant="primary" kbd={modKey(isMac(), "↵")} onClick={() => onSend(picked)}>
              {sendLabel(picked, waiting)}
            </Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}

type TextChange = Extract<Change, { markdown: boolean }>;

/** The item as you saw it when you approved the edit, which is what yours is held against. */
const asSeen = (item: WorkItemDetails, { what, from, rev, markdown }: TextChange) => ({
  ...item,
  rev,
  [what]: what === "title" ? from : from === "" ? null : { format: markdown ? "markdown" : "html", text: from },
});

type Place = (was: DevOpsAt) => DevOpsAt;

/** Puts a reply back in its field. Throws when you are writing another one there. */
function toDraft(one: Unsent, { draft, text }: ReplyTo, at: DevOpsAt): Place {
  const key = threadKey(one);
  if (at.drafts[key]?.text.trim()) throw new Error(`You are writing another reply to #${one.id}. Send that first.`);
  return (was) => ({ ...was, drafts: { ...was.drafts, [key]: { id: draft, text } } });
}

const asTyped = ({ what, to, markdown }: TextChange) =>
  what === "title" ? to : toEdit(to === "" ? null : { format: markdown ? "markdown" : "html", text: to });

/**
 * Puts an edited title or text back in its field, and the comment that went with it in the reply's. Throws when you are
 * writing there already.
 */
async function toEditing(one: Unsent, at: DevOpsAt, items: Pick<ItemsBridge, "known">): Promise<Place> {
  const { approved, held, id } = one;
  const key = threadKey(one);
  if (!("change" in approved) || !("markdown" in approved.change)) throw new Error("A move isn't edited");
  const { change } = approved;
  if (at.edits[key]) throw new Error(`You are editing #${id} already. Save or cancel that first.`);
  const known = await items.known(one);
  const typed = asTyped(change);
  if (!known || typed === null) throw new Error(`#${id} has to be read again first`);
  const asked = held?.why === "changed" && held.now !== null;
  const editing: Editing = { what: change.what, item: asSeen(known.item, change), typed, ...(asked && { asked }) };
  const { comment } = change;
  const reply = comment && toDraft(one, { ...comment, draft: crypto.randomUUID() }, at);
  return (was) => ({ ...(reply ? reply(was) : was), edits: { ...was.edits, [key]: editing } });
}

/** What waits, and its sheet: `list` opens it. An edit goes back to where it was written, and waits no more. */
export function useOutbox(props: {
  bridge: OutboxBridge;
  items: Pick<ItemsBridge, "known" | "picture">;
  at: DevOpsAt;
  signInRefused?: boolean;
  onAt: (change: (was: DevOpsAt) => DevOpsAt) => void;
  onOpen: (item: OpenItem) => void;
  onError: (message: string) => void;
}): { waiting: readonly Unsent[]; list: () => void; sheet: ReactNode } {
  const { bridge, items, at, signInRefused = false, onAt, onOpen, onError } = props;
  const [waiting, setWaiting] = useState<readonly Unsent[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(
    () => bridge.onChange(setWaiting, (err) => onError(`Couldn't read what waits to go out: ${errorText(err)}`)),
    [bridge, onError],
  );
  const failed = (err: unknown) => onError(errorText(err));
  const close = useCallback(() => setOpen(false), []);
  const list = useCallback(() => setOpen(true), []);
  const picture = useCallback((org: string, src: string) => items.picture(org, src), [items]);
  const show = (one: Unsent) => {
    close();
    onOpen({ organization: one.organization, id: one.id, title: one.title });
  };
  const edit = async (one: Unsent) => {
    const back = "comment" in one.approved ? toDraft(one, one.approved.comment, at) : await toEditing(one, at, items);
    await bridge.drop(one.key);
    onAt(back);
    show(one);
  };
  const sheet = open && (
    <OutboxSheet
      waiting={waiting}
      signInRefused={signInRefused}
      picture={picture}
      onRemove={(one) => void bridge.drop(one.key).catch(failed)}
      onEdit={(one) => void edit(one).catch(failed)}
      onSend={(one) => void bridge.send(one.key).catch(failed)}
      onOpen={show}
      onClose={close}
    />
  );
  return { waiting, list, sheet };
}
