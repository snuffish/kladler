// Moving an item to another state or sprint (plan DO12, decision 0059): the menu, and the sheet that shows all that is
// sent, also of an edited title or text (DO13). Only the sheet's Send sends it.

import type {
  AskedField,
  Edit,
  Move,
  Moved,
  SprintChoice,
  StateChoice,
  WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { errorText } from "../../error-text.js";
import { SendFrame } from "../../parts/SendFrame.js";
import { useGone } from "../../use-gone.js";
import { sprintOf } from "../groups.js";
import { Linked, UnreadLinks, useLinkSearch, useLinks } from "./Links.js";
import { MentionField, Named, namedIn, usePeople } from "./Mention.js";
import { RichText } from "./RichText.js";
import "./move.css";

/** Where an item can go, or why nothing can be picked. */
type Choices =
  | { item: WorkItemDetails; states: StateChoice[]; sprints: SprintChoice[] | { error: string } | null }
  | { error: string };

/** A move to ask about: from and to as Azure DevOps has them, and by the names people read. */
type Target = Pick<Move, "what" | "from" | "to"> & {
  name: string;
  /** Whether its tasks should be done by then. */
  finishes: boolean;
  /** Whether it is yours now and nobody's afterwards. */
  unassign?: true;
};
/** An edit to ask about. `name`: what people call what it edits. */
type Edited = Pick<Edit, "what" | "from" | "to" | "markdown"> & { name: string };
export type Asking = { item: WorkItemDetails; to: Target | Edited };

const isEdit = (to: Target | Edited): to is Edited => "markdown" in to;
const unassigns = (to: Target | Edited) => !isEdit(to) && to.unassign === true;

/** What people call a state, or a sprint by its path. */
export const calledOf = (what: Move["what"], value: string) =>
  what === "state" ? value : (sprintOf({ sprint: value }) ?? "no sprint");

/** Where someone can let go of an item: the backlog of the team you follow, or the first state that finishes it. */
export type Way = "backlog" | "finished";

/** The move that lets go of an item, for the sheet to show, from the item as it is now. Throws why there is none. */
export async function lettingGo(
  items: Pick<ItemsBridge, "read" | "states" | "sprints">,
  key: { organization: string; id: number },
  way: Way,
): Promise<Asking> {
  const item = await items.read(key);
  if (item.readOnly === "any") throw new Error("This sign-in may not change work items here.");
  if (way === "backlog") {
    const sprints = await items.sprints(item);
    const to = sprints.find((s) => s.kind === "backlog");
    if (!to) {
      if (item.assigned?.you)
        return {
          item,
          to: { what: "sprint", from: item.sprint, to: item.sprint, name: "Backlog", finishes: false, unassign: true },
        };
      if (sprints.length === 0)
        throw new Error("It is of another project than the team you follow, so its backlog isn't known.");
      throw new Error("It is in the backlog already.");
    }
    const unassign = item.assigned?.you ? ({ unassign: true } as const) : {};
    return {
      item,
      to: { what: "sprint", from: item.sprint, to: to.path, name: to.name, finishes: false, ...unassign },
    };
  }
  const to = (await items.states(item)).find((s) => s.category === "finished");
  if (!to) throw new Error(`The team's process doesn't let it go from ${item.state} to a state that finishes it.`);
  if (to.name === item.state) throw new Error(`It is ${item.state} already.`);
  return { item, to: { what: "state", from: item.state, to: to.name, name: to.name, finishes: true } };
}

const SPRINT_KEYS: Record<SprintChoice["kind"], string> = { sprint: "N", backlog: "B" };

/** The button that M opens to where an item can go (boards item-move, sprint-board-move). */
export function MoveMenu(props: {
  /** What the button says. */
  children?: ReactNode;
  items: Pick<ItemsBridge, "states" | "sprints">;
  button?: RefObject<HTMLButtonElement | null>;
  disabled?: boolean;
  /** Opens immediately anchored to this element without rendering a trigger button (for row context menus). */
  controlled?: { anchor: Element | null; onClose: () => void };
  /** The item as it is now, asked for each time the menu opens. */
  load: () => Promise<WorkItemDetails>;
  /** Another state or sprint than its own was picked: `useChangeSheet` asks before it is sent. */
  onPick: (asking: { item: WorkItemDetails; to: Target }) => void;
  /** The menu is gone with nothing picked. */
  onClosed: () => void;
}) {
  const { children, items, button, disabled, controlled, load, onPick, onClosed } = props;
  const [open, setOpen] = useState(controlled !== undefined);
  const [choices, setChoices] = useState<Choices | null>(null);
  // Only what the menu that is open now asked for counts.
  const turn = useRef(0);
  const read = async (show: (found: Choices) => void) => {
    const item = await load();
    if (item.readOnly === "any")
      return show({ error: "Your sign-in lacks Work Items (Read & write), so moves are off." });
    const reading = items
      .sprints(item)
      .catch((err: unknown) => ({ error: `Couldn't read the sprints. ${errorText(err)}` }));
    const states = await items.states(item);
    show({ item, states, sprints: null });
    show({ item, states, sprints: await reading });
  };
  const openIt = () => {
    turn.current += 1;
    const mine = turn.current;
    setOpen(true);
    setChoices(null);
    const show = (found: Choices) => mine === turn.current && setChoices(found);
    read(show).catch((err: unknown) => show({ error: `Couldn't read where it can go. ${errorText(err)}` }));
  };
  const started = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: controlled menus load once on mount for the row they opened on.
  useEffect(() => {
    if (!controlled || started.current) return;
    started.current = true;
    openIt();
  }, [controlled]);
  const picked = useRef(false);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!controlled && wasOpen.current && !open && !picked.current) onClosed();
    wasOpen.current = open;
    picked.current = false;
  }, [open, onClosed, controlled]);
  // It opens before there is an item in it to take the focus.
  const menu = useRef<HTMLDivElement>(null);
  const ready = choices !== null;
  useEffect(() => {
    if (open && ready) menu.current?.focus();
  }, [open, ready]);
  const found = choices && "states" in choices ? choices : null;
  const listed = found?.states ?? [];
  const sprints = Array.isArray(found?.sprints) ? found.sprints : [];
  const close = () => {
    setOpen(false);
    controlled?.onClose();
  };
  const pick = (to: Omit<Target, "from">) => {
    picked.current = true;
    close();
    const from = found?.item[to.what];
    if (!found || from === undefined || to.to === from) return;
    onPick({ item: found.item, to: { ...to, from } });
  };
  const toState = ({ name, category }: StateChoice) =>
    pick({ what: "state", to: name, name, finishes: category === "resolved" || category === "finished" });
  const toSprint = ({ name, path }: SprintChoice) => pick({ what: "sprint", to: path, name, finishes: false });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const state = /^[1-9]$/.test(e.key) ? listed[Number(e.key) - 1] : undefined;
    const sprint = sprints.find((s) => SPRINT_KEYS[s.kind].toLowerCase() === e.key);
    if (!state && !sprint) return;
    e.preventDefault();
    e.stopPropagation();
    if (state) toState(state);
    else if (sprint) toSprint(sprint);
  };
  return (
    <Menu open={open} onOpenChange={(next) => (next ? openIt() : close())}>
      {button && (
        <MenuTrigger ref={button} className="kd-button" data-variant="secondary" disabled={disabled ?? false}>
          {children}
          <Kbd keys="M" />
        </MenuTrigger>
      )}
      <MenuContent
        className="kd-ctx"
        aria-label="Move to"
        align={controlled ? "start" : "end"}
        sideOffset={4}
        {...(controlled?.anchor ? { anchor: controlled.anchor } : {})}
        finalFocus="none"
        ref={menu}
        onKeyDown={onKeyDown}
      >
        <div className="kd-ctx-title" aria-hidden="true">
          Move to
        </div>
        {listed.map((to, i) => (
          <MenuItem
            key={to.name}
            className="kd-ctx-item"
            value={to.name}
            label={to.name}
            aria-current={to.name === found?.item.state || undefined}
            onSelect={() => toState(to)}
          >
            <span className="kd-move-to">
              {to.name}
              {to.name === found?.item.state ? <span aria-hidden="true">✓</span> : "…"}
            </span>
            {i < 9 && <Kbd keys={String(i + 1)} />}
          </MenuItem>
        ))}
        {sprints.length > 0 && <MenuSeparator className="kd-ctx-rule" />}
        {sprints.map((to) => (
          <MenuItem key={to.kind} className="kd-ctx-item" value={to.path} label={to.name} onSelect={() => toSprint(to)}>
            {to.name}…
            <Kbd keys={SPRINT_KEYS[to.kind]} />
          </MenuItem>
        ))}
        {found?.sprints === null && (
          <p className="kd-move-note" role="status">
            Reading the sprints…
          </p>
        )}
        {found?.sprints && "error" in found.sprints && (
          <p className="kd-move-note" role="alert">
            {found.sprints.error}
          </p>
        )}
        {!found && (
          <p className="kd-move-note" role={choices ? "alert" : "status"}>
            {choices && "error" in choices ? choices.error : "Reading where it can go…"}
          </p>
        )}
      </MenuContent>
    </Menu>
  );
}

/**
 * The sheet a change is shown on before it is sent, in `sheet`, and `ask`, which opens it. Its comment stays with its
 * item until it is sent.
 */
export function useChangeSheet(props: {
  items: Sends;
  /** The item has changed, or is not as it shows. */
  onChanged: (item: WorkItemDetails) => void;
  /** It was sent, maybe after the sheet was gone. */
  onSent?: () => void;
  /** An edit wasn't sent, since its text is another now. The page says so, so the sheet goes. */
  onSince?: () => void;
  /** Why it wasn't sent, or may not have been, when the sheet was gone by then. */
  onLate: (why: string) => void;
  onClosed: () => void;
}): { ask: (asking: Asking) => void; sheet: ReactNode } {
  const { items, onChanged, onSent, onSince, onLate, onClosed } = props;
  const [asking, ask] = useState<Asking | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const closed = useRef(false);
  // Not before the sheet is gone: until then nothing under it takes the focus.
  useEffect(() => {
    if (asking || !closed.current) return;
    closed.current = false;
    onClosed();
  });
  if (!asking) return { ask, sheet: null };
  const { organization, id } = asking.item;
  const key = `${organization}/${id}`;
  const onText = (text: string) => setTexts((was) => ({ ...was, [key]: text }));
  const sheet = (
    <ChangeSheet
      {...asking}
      {...{ items, onText, onLate, onSince }}
      text={texts[key] ?? ""}
      onChanged={() => onChanged(asking.item)}
      onClose={(how) => {
        if (how === "sent") {
          onText("");
          onSent?.();
        }
        closed.current = true;
        ask(null);
      }}
    />
  );
  return { ask, sheet };
}

/** What Azure DevOps calls the comment that goes with a change. */
const COMMENT = "System.History";

type Answer = Exclude<Moved, { state: "sent" }> | { state: "failed"; error: string };

/** What the sheet says when the change didn't just arrive. */
function saidOf(answer: Answer, to: Asking["to"]): { head: string; why: string } {
  const edit = isEdit(to);
  switch (answer.state) {
    case "failed":
      return { head: `It wasn't ${edit ? "saved" : "moved"}`, why: answer.error };
    case "refused":
      return {
        head: "Azure DevOps didn't take it",
        why: answer.mayNot
          ? `This sign-in may not change ${answer.mayNot === "any" ? "work items here" : "this item"}.`
          : answer.error,
      };
    case "changed":
      return {
        head: "It changed since you opened this",
        why: sinceOf(answer.now, to),
      };
    case "arrived":
      return { head: "An earlier try had arrived after all", why: "This one wasn't sent. Close this to see the item." };
    case "unsure":
      return {
        head: `No answer came, so it may ${edit ? "be saved" : "have moved"}`,
        why: `${answer.error}. Try again looks first, and ${edit ? "saves it only when it isn't" : "moves it only when it hasn't"}.`,
      };
  }
}

/** What someone else did to the item, now that what you change is `now`. */
function sinceOf(now: string, to: Asking["to"]): string {
  if (now === to.from)
    return `Nothing was sent. Close this and look at it before you ${isEdit(to) ? "save" : "move"} it.`;
  if (isEdit(to)) return `Someone changed the ${to.name}. Nothing was sent, and what you wrote is still on the page.`;
  return `Someone moved it to ${calledOf(to.what, now)}. Nothing was sent.`;
}

/** Which of its tasks stay as they are when the item is resolved or finished, or goes to another sprint. */
function openTasks(item: WorkItemDetails, { what, finishes }: Target): string | null {
  if ((what === "state" && !finishes) || "error" in item.related) return null;
  // One whose state couldn't be told may well be done.
  const open = item.related.children.filter((c) => c.category !== null && c.category !== "finished");
  if (open.length === 0) return null;
  const named = new Intl.ListFormat("en").format(open.map((c) => `#${c.id}`));
  const [one, more] = what === "state" ? ["open", "open"] : ["in its sprint", "in their sprint"];
  return open.length === 1
    ? `One of its tasks isn't done: ${named}. It stays ${one}.`
    : `${open.length} of its tasks aren't done: ${named}. They stay ${more}.`;
}

/** A field that a rule of the team's process asked for. */
function Asked(props: { asked: AskedField; value: string; disabled: boolean; onValue: (value: string) => void }) {
  const { asked, value, disabled, onValue } = props;
  const shared = { "aria-label": asked.name, className: "kd-move-field", value, disabled };
  if (asked.values.length === 0) return <input type="text" {...shared} onChange={(e) => onValue(e.target.value)} />;
  return (
    <span className="kd-select">
      <select {...shared} onChange={(e) => onValue(e.target.value)}>
        <option value="">Pick one</option>
        {asked.values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </span>
  );
}

type Sends = Pick<ItemsBridge, "move" | "edit" | "people" | "linkables">;

const unassignOnly = (to: Asking["to"]) => !isEdit(to) && unassigns(to) && to.from === to.to;

/** What the sheet is about. */
const titleOf = ({ item, to }: Asking) =>
  isEdit(to)
    ? `Edit #${item.id}'s ${to.name}`
    : unassignOnly(to)
      ? `Take you off #${item.id}`
      : `Move #${item.id} to ${to.name}`;

/** Sends the change to the item as it was when the sheet opened, and keeps what came of it. */
function useSending({ item, to, items, onChanged, onSince, onLate, onClose }: SheetProps, comment: Move["comment"]) {
  const [asks, setAsks] = useState<AskedField[]>([]);
  const [filled, setFilled] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  // The comment has a field of its own.
  const [wantsComment, setWantsComment] = useState(false);
  const missing = asks.some(({ field }) => !filled[field]?.trim()) || (wantsComment && !comment);
  // Nothing more can come of this sheet: Send goes, and Close is left.
  const over =
    answer?.state === "changed" ||
    answer?.state === "arrived" ||
    (answer?.state === "refused" && answer.mayNot !== null);
  const gone = useGone();

  // One asked for before stays, since the next answer names only what is still missing.
  const ask = (all: AskedField[]) => {
    const fields = all.filter((a) => a.field !== COMMENT);
    if (fields.length < all.length) setWantsComment(true);
    setAsks((was) => [...was, ...fields.filter((a) => !was.some((w) => w.field === a.field))]);
  };
  const answered = (next: Answer) => {
    if (gone.current) {
      const { head, why } = saidOf(next, to);
      onLate(`${titleOf({ item, to })}: ${head}. ${why}`);
    }
    setBusy(false);
    setAnswer(next);
  };
  const send = () => {
    if (busy || over || missing) return;
    setBusy(true);
    setAnswer(null);
    const change = {
      ...{ rev: item.rev, from: to.from, to: to.to, comment },
      filled: asks.map(({ field }) => ({ field, value: filled[field]?.trim() ?? "" })),
    };
    const sending = isEdit(to)
      ? items.edit(item, { ...change, what: to.what, markdown: to.markdown })
      : items.move(item, { ...change, what: to.what, ...(to.unassign && { unassign: true }) });
    sending.then(
      (moved) => {
        onChanged();
        // What waits is listed over the page.
        if (moved.state === "sent" || moved.state === "waits") return onClose("sent");
        if (moved.state === "refused") ask(moved.asks);
        if (moved.state === "changed" && isEdit(to) && moved.now !== to.from) {
          onSince?.();
          if (!gone.current) return onClose("unsent");
        }
        answered(moved);
      },
      (err: unknown) => {
        // Main changes only an item it has read with this sign-in, so Try again needs it read.
        onChanged();
        answered({ state: "failed", error: errorText(err) });
      },
    );
  };
  const fill = (field: string, value: string) => setFilled({ ...filled, [field]: value });
  return { asks, filled, fill, wantsComment, answer, busy, over, missing, send };
}

type SheetProps = Asking & {
  onSince: (() => void) | undefined;
  onChanged: () => void;
  onLate: (why: string) => void;
  items: Sends;
  /** The comment as it is written. */
  text: string;
  onText: (text: string) => void;
  onClose: (how: "sent" | "unsent") => void;
};

/** What the button does: how many changes go out, or the same ones once more. */
function sends(changes: number, busy: boolean, answer: Answer | null): string {
  if (busy) return "Sending…";
  if (answer?.state === "unsure" || answer?.state === "failed") return "Try again";
  return `Send ${changes} ${changes === 1 ? "change" : "changes"}`;
}

/** What it is now, and what it becomes: a text as it will read. */
function Becomes({ to }: { to: Asking["to"] }) {
  if (unassignOnly(to)) return null;
  if (!isEdit(to) || to.what === "title") {
    const [name, was] = isEdit(to)
      ? ["Title", to.from]
      : [to.what === "state" ? "State" : "Sprint", calledOf(to.what, to.from)];
    return (
      <>
        <dt>{name}</dt>
        <dd className="kd-move-state">
          <del>{was}</del> to <strong>{isEdit(to) ? to.to : to.name}</strong>
        </dd>
      </>
    );
  }
  const shown = (text: string) =>
    text === "" ? "Nothing" : <RichText text={{ format: to.markdown ? "markdown" : "html", text }} />;
  return (
    <>
      <dt>Now</dt>
      <dd className="kd-move-now">{shown(to.from)}</dd>
      <dt>Becomes</dt>
      <dd>{shown(to.to)}</dd>
    </>
  );
}

/** Mounted while open (boards item-send, item-refused). */
function ChangeSheet(props: SheetProps) {
  const { item, to, text, onText, onClose } = props;
  const said = text.trim();
  const people = usePeople(item, "error" in item.comments ? [] : item.comments, said, props.items);
  const search = useLinkSearch(item, props.items);
  const { mentions, reading: readingTeam } = namedIn(said, people);
  const { numbered, links, reading: readingLinks } = useLinks(item, said, mentions, props.items);
  const reading = readingTeam || readingLinks;
  const sending = useSending(props, said ? { text: said, mentions, ...(links.length > 0 && { links }) } : null);
  const { asks, answer, busy, over, send } = sending;
  const stays = isEdit(to) || unassignOnly(to) ? null : openTasks(item, to);
  return (
    <SendFrame
      title={titleOf(props)}
      wrong={answer && saidOf(answer, to)}
      {...{ busy, over }}
      note="This is everything that is sent, as you."
      send={sends((unassignOnly(to) ? 0 : 1) + asks.length + (said ? 1 : 0) + (unassigns(to) ? 1 : 0), busy, answer)}
      disabled={sending.missing || reading}
      onSend={send}
      onClose={() => onClose("unsent")}
    >
      <dl className="kd-send-facts">
        <dt>Item</dt>
        <dd>
          #{item.id} {item.title}
        </dd>
        <Becomes to={to} />
        {unassigns(to) && (
          <>
            <dt>Assigned</dt>
            <dd className="kd-move-state">
              <del>You</del> to <strong>nobody</strong>
            </dd>
          </>
        )}
        {asks.map((asked) => (
          <div key={asked.field} className="kd-move-asked">
            <dt>{asked.name}</dt>
            <dd>
              <Asked
                asked={asked}
                value={sending.filled[asked.field] ?? ""}
                disabled={busy || over}
                onValue={(value) => sending.fill(asked.field, value)}
              />
            </dd>
          </div>
        ))}
        <dt>Comment</dt>
        <dd>
          <MentionField
            people={people}
            links={search}
            className="kd-move-field"
            rows={3}
            aria-label="Comment"
            placeholder={
              sending.wantsComment
                ? "Needed, @ to name someone, # or ! to link"
                : "Optional, @ to name someone, # or ! to link"
            }
            value={text}
            disabled={busy || over}
            onChange={(e) => onText(e.target.value)}
          />
          <UnreadLinks error={search.error} />
        </dd>
        <dt>Mentions</dt>
        <dd>
          <Named text={said} people={people} />
        </dd>
        <Linked numbered={numbered} />
      </dl>
      {stays && <p className="kd-move-stays">{stays}</p>}
    </SendFrame>
  );
}
