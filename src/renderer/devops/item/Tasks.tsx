// Breaking an item into tasks (plan DO19, board item-split): Claude suggests them, you edit and untick, and only the
// sheet's Create makes them in Azure DevOps (decision 0059).

import type { Made, Teammate } from "@moonvane/azure-devops/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Spark } from "../../../ui/components/Spark.js";
import { errorText } from "../../error-text.js";
import { Avatar } from "../../parts/Avatar.js";
import { SendFrame } from "../../parts/SendFrame.js";
import { useGone } from "../../use-gone.js";
import { sprintOf } from "../groups.js";
import type { OpenItem } from "./WorkItemPage.js";
import "./tasks.css";

/** A suggested task as you have it now. `made` is its number once it exists; `sent`: it may exist, so it stays as it is. */
type Row = { key: number; on: boolean; title: string; hours: string; who: string | null; made?: number; sent?: true };
/** Claude's suggestion for an item, with what you made of it. */
export type Found = {
  sprint: string;
  children: number[];
  like: number[];
  rows: Row[];
};
type Answer = Exclude<Made, { state: "sent" }> | { state: "failed"; error: string; made: number[] };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const listed = (ids: number[]) => new Intl.ListFormat("en").format(ids.map((id) => `#${id}`));

/** The hours of a field: null when it is empty, undefined when it says no number over 0. */
function hoursIn(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  const hours = Number(text.trim().replace(",", "."));
  return Number.isFinite(hours) && hours > 0 ? hours : undefined;
}

/** What the sheet says when not every task was made. `next` is the first that wasn't. */
function saidOf(answer: Answer, item: OpenItem, next: string): { head: string; why: string } {
  const so =
    answer.made.length > 0
      ? ` ${listed(answer.made)} ${answer.made.length === 1 ? "was" : "were"} made before it.`
      : "";
  switch (answer.state) {
    case "changed":
      return {
        head: `#${item.id} is in another sprint now`,
        why: "Nothing was sent. Close this and open it again to make the tasks there.",
      };
    case "refused":
      return {
        head: `Azure DevOps didn't take “${next}”`,
        why: `${answer.mayNot ? `This sign-in may not make tasks ${answer.mayNot === "any" ? "in this organization" : "here"}.` : answer.error}${so}`,
      };
    case "unsure":
      return {
        head: `No answer came for “${next}”, so it may exist`,
        why: `${answer.error}. Try again looks first, and makes it only when it doesn't.${so}`,
      };
    case "failed":
      return { head: "Nothing was made now", why: answer.error };
  }
}

/** Claude's suggestion for the item as it is now, asked for as the sheet opens and again on Try again. */
function useSuggestion({ item, items, found, onFound }: SheetProps) {
  const { organization, id } = item;
  const [error, setError] = useState<string | null>(null);
  const open = useRef(true);
  const ask = useCallback(() => {
    const read = async () => {
      const key = { organization, id };
      const now = await items.read(key);
      if (now.readOnly === "any")
        throw new Error("Your sign-in lacks Work Items (Read & write), so no tasks can be made.");
      // Without the tasks it has, one of them could pass for a new one that arrived.
      if ("error" in now.related) throw new Error(now.related.error);
      const children = now.related.children.map((c) => c.id);
      const { tasks, like } = await items.split(key);
      if (!open.current) return;
      const rows = tasks.map(({ title, hours }, key) => ({
        ...{ key, on: true, title, hours: hours?.toString() ?? "", who: null },
      }));
      onFound({ sprint: now.sprint, children, like, rows });
    };
    setError(null);
    read().catch((err: unknown) => open.current && setError(errorText(err)));
  }, [items, organization, id, onFound]);
  // One you closed is still yours: Claude isn't asked again.
  const has = useRef(found !== null);
  useEffect(() => {
    open.current = true;
    if (!has.current) ask();
    return () => {
      open.current = false;
    };
  }, [ask]);
  return { error, ask };
}

/** Who can get the tasks: read each time the sheet opens. Tasks can go to nobody without it. */
function usePeople({ item, items, found }: SheetProps): Teammate[] | { error: string } {
  const { organization, id } = item;
  const [people, setPeople] = useState<Teammate[] | { error: string }>([]);
  const ready = found !== null;
  const kept = useRef(ready);
  useEffect(() => {
    if (!ready) return;
    let shown = true;
    const key = { organization, id };
    // Main knows the people of an item it has read with this sign-in, and it may be a new one since you closed the sheet.
    const read = kept.current ? items.read(key).then(() => items.teammates(key)) : items.teammates(key);
    read.then(
      (team) => shown && setPeople(team),
      (err: unknown) => shown && setPeople({ error: errorText(err) }),
    );
    return () => {
      shown = false;
    };
  }, [items, organization, id, ready]);
  return people;
}

/** Who gets a task: Nobody until you pick someone. Colliding names show their email to tell them apart. */
function Who(props: { row: Row; people: Teammate[]; disabled: boolean; onWho: (who: string | null) => void }) {
  const { row, people, disabled, onWho } = props;
  const person = people.find((p) => p.id === row.who);
  const collides = (p: Teammate) => people.some((q) => q.id !== p.id && q.name.toLowerCase() === p.name.toLowerCase());
  return (
    <span className="kd-split-who" title={person && collides(person) ? person.email : undefined}>
      {person && <Avatar name={person.name} avatar={person.avatar} />}
      <span className="kd-select">
        <select
          aria-label={`Who gets “${row.title}”`}
          value={row.who ?? ""}
          disabled={disabled}
          onChange={(e) => onWho(e.target.value || null)}
        >
          <option value="">Nobody</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {collides(p) && p.email ? `${p.name} (${p.email})` : p.name}
            </option>
          ))}
        </select>
      </span>
    </span>
  );
}

function TaskRow(props: { row: Row; people: Teammate[]; busy: boolean; onRow: (change: Partial<Row>) => void }) {
  const { row, people, busy, onRow } = props;
  const { on, title, hours, made } = row;
  if (made !== undefined)
    return (
      <li className="kd-split-row" data-made>
        <span aria-hidden="true">✓</span>
        <span>{title}</span>
        <span className="kd-split-made">#{made}</span>
      </li>
    );
  const fixed = busy || row.sent === true;
  return (
    <li className="kd-split-row" data-off={!on || undefined}>
      <input
        type="checkbox"
        aria-label={`Make “${title}”`}
        checked={on}
        disabled={busy}
        onChange={(e) => onRow({ on: e.target.checked })}
      />
      <input
        type="text"
        aria-label="Title"
        maxLength={255}
        value={title}
        disabled={fixed}
        onChange={(e) => onRow({ title: e.target.value })}
      />
      <label className="kd-split-hours">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Hours for “${title}”`}
          aria-invalid={hoursIn(hours) === undefined || undefined}
          value={hours}
          disabled={fixed}
          onChange={(e) => onRow({ hours: e.target.value })}
        />
        h
      </label>
      {people.length > 0 && <Who {...{ row, people }} disabled={fixed} onWho={(who) => onRow({ who })} />}
    </li>
  );
}

/** What the ticked tasks come to, in words; `ready` when each has a title and its hours are a number or none. */
function sumOf(rows: Row[]) {
  const chosen = rows.filter((r) => r.on && r.made === undefined);
  const hours = chosen.map((r) => hoursIn(r.hours));
  const ready = chosen.length > 0 && chosen.every((r) => r.title.trim()) && !hours.includes(undefined);
  const timed = hours.filter((h) => h !== null && h !== undefined && h > 0).length;
  const total = Math.round(hours.reduce<number>((sum, h) => sum + (h ?? 0), 0) * 100) / 100;
  const sum = total > 0 ? `, ${total} h${timed < chosen.length ? ` on ${timed}` : ""}` : "";
  return { chosen, ready, words: `${plural(chosen.length, "task")}${sum}` };
}

/** Makes the ticked tasks, in order, and keeps which exist, so another try makes only the rest. */
function useMaking(props: SheetProps) {
  const { item, items, found, onFound, onChanged, onLate, onClose } = props;
  const [failed, setFailed] = useState<{ answer: Answer; next: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const gone = useGone();
  const answered = (answer: Answer, chosen: Row[]) => {
    const next = chosen[answer.made.length]?.title.trim() ?? "";
    if (gone.current) {
      const { head, why } = saidOf(answer, item, next);
      onLate(`Tasks for #${item.id}: ${head}. ${why}`);
    }
    setBusy(false);
    setFailed({ answer, next });
  };
  const create = () => {
    if (!found) return;
    const { chosen } = sumOf(found.rows);
    const { sprint, children } = found;
    setBusy(true);
    setFailed(null);
    const { organization, id } = item;
    const send = () =>
      items.createTasks(
        { organization, id },
        {
          sprint,
          children: [...children, ...found.rows.flatMap((r) => r.made ?? [])],
          tasks: chosen.map((r) => ({ title: r.title.trim(), hours: hoursIn(r.hours) ?? null, who: r.who })),
        },
      );
    // Main sends only to an item it has read with this sign-in, so Try again needs it read.
    const sending = failed?.answer.state === "failed" ? items.read({ organization, id }).then(send) : send();
    sending.then(
      (answer) => {
        if (answer.made.length > 0) onChanged();
        if (answer.state === "sent") {
          onFound(null);
          return onClose();
        }
        const at = new Map(chosen.map((r, i) => [r.key, answer.made[i]]));
        const unsure = answer.state === "unsure" ? chosen[answer.made.length]?.key : undefined;
        onFound({
          ...found,
          rows: found.rows.map((r): Row => {
            const made = at.get(r.key);
            if (made !== undefined) return { ...r, made };
            return r.key === unsure ? { ...r, sent: true } : r;
          }),
        });
        answered(answer, chosen);
      },
      (err: unknown) => answered({ state: "failed", error: errorText(err), made: [] }, chosen),
    );
  };
  return { failed, busy, create };
}

type SheetProps = {
  item: OpenItem;
  items: Pick<ItemsBridge, "read" | "split" | "teammates" | "createTasks">;
  /** The suggestion as it stands, which is kept while the sheet is closed. */
  found: Found | null;
  onFound: (found: Found | null) => void;
  /** The item has tasks it didn't have. */
  onChanged: () => void;
  /** Why not every task was made, when the sheet was gone by then. */
  onLate: (why: string) => void;
  onClose: () => void;
};

/** The item's title, and what Claude goes by; `like` is null until it answers. */
function Head({ title, like, failed }: { title: string; like: number[] | null; failed: boolean }) {
  const split = like?.length ? ` and how ${listed(like)} ${like.length === 1 ? "was" : "were"} split` : "";
  return (
    <div className="kd-split-head">
      <h3>{title}</h3>
      {!failed && (
        <p role="status">
          <Spark size={12} spinner={like ? "none" : "working"} />
          {like
            ? `Claude's suggestion, from the item${split}`
            : "Claude is reading the item and how others were split…"}
        </p>
      )}
    </div>
  );
}

/** What is guessed, what can be changed, and what each task gets besides what its row shows. */
function Hints({
  rows,
  sprint,
  people,
}: {
  rows: Row[];
  sprint: string | null;
  people: Teammate[] | { error: string };
}) {
  const unread = "error" in people ? people.error : null;
  const canPick = !unread && !("error" in people) && people.length > 0;
  return (
    <>
      <p className="kd-sheet-note">
        {rows.some((r) => r.hours) && "The hours are a guess from similar tasks. "}
        Click a title, the hours{canPick && " or the person"} to change it. The tasks go in the item's area and{" "}
        {sprint ?? "no sprint"}
        {canPick ? ". Azure DevOps tells whoever gets one." : ", with nobody assigned."}
      </p>
      {unread && <p className="kd-sheet-note kd-sheet-error">Couldn't read who is in the team. {unread}</p>}
    </>
  );
}

/** What the button that sends says. */
function sends(count: number, busy: boolean, answer: Answer | undefined): string {
  if (busy) return "Creating…";
  if (answer?.state === "unsure" || answer?.state === "failed") return "Try again";
  return `Create ${plural(count, "task")}`;
}

/** Mounted while open. */
export function TasksSheet(props: SheetProps) {
  const { item, found, onFound } = props;
  const { error, ask } = useSuggestion(props);
  const { failed, busy, create } = useMaking(props);
  const rows = found?.rows ?? [];
  const team = usePeople(props);
  const people = "error" in team ? [] : team;
  const { chosen, ready, words } = sumOf(rows);
  const over =
    failed?.answer.state === "changed" || (failed?.answer.state === "refused" && failed.answer.mayNot !== null);
  const change = (key: number, to: Partial<Row>) =>
    found && onFound({ ...found, rows: rows.map((r) => (r.key === key ? { ...r, ...to } : r)) });
  return (
    <SendFrame
      title={`Tasks for #${item.id}`}
      wrong={failed && saidOf(failed.answer, item, failed.next)}
      {...{ busy, over }}
      onClose={() => {
        // It was made for the sprint the item has left.
        if (failed?.answer.state === "changed") onFound(null);
        props.onClose();
      }}
      note={found ? `${words}, under #${item.id}` : "Nothing is made before you say so."}
      send={sends(chosen.length, busy, failed?.answer)}
      disabled={!ready}
      onSend={create}
    >
      <Head title={item.title} like={found && found.like} failed={error !== null} />
      {error && (
        <>
          <p className="kd-sheet-note kd-sheet-error" role="alert">
            Couldn't suggest tasks. {error}
          </p>
          <Button
            variant="secondary"
            onClick={(e) => {
              // The button goes away, and the keys must keep acting in the dialog.
              e.currentTarget.closest<HTMLElement>(".kd-sheet-body")?.focus();
              ask();
            }}
          >
            Try again
          </Button>
        </>
      )}
      {found && rows.length === 0 && <p className="kd-sheet-note">Claude found no task that is missing.</p>}
      {found && rows.length > 0 && (
        <>
          <ul className="kd-split-rows">
            {rows.map((row) => (
              <TaskRow key={row.key} {...{ row, people, busy: busy || over }} onRow={(to) => change(row.key, to)} />
            ))}
          </ul>
          <Hints rows={rows} sprint={sprintOf(found)} people={team} />
        </>
      )}
    </SendFrame>
  );
}
