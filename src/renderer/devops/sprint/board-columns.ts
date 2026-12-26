// What stands in each column of the sprint's board (plan DO7, DV6).

import type { SprintColumn, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import type { BoardGroup } from "../../../shared/settings.js";

/** A task with the item it belongs to, or null for one on its own. */
export type Card = { task: SprintWork; item: SprintItem | null };
/** `title` is a person's; the cards of one item stand together without one, as each names its item. */
type Group = { key: string; title: string; cards: Card[] };
/** `bare` are the items without tasks whose state puts them here. */
export type Column = { name: string; count: number; groups: Group[]; bare: SprintItem[] };

const cardsOf = (item: SprintItem): Card[] => [
  ...(item.column === null ? [] : [{ task: item, item: null }]),
  ...item.tasks.map((task) => ({ task, item })),
];

const rankOf = ({ task }: Card) => (task.assigned ? (task.assigned.me ? 0 : 1) : 2);
const nameOf = ({ task }: Card) => task.assigned?.name ?? "Nobody";

/** You first, then the others by name, and last what nobody has; or the tasks on their own after the items'. */
const SORTS: Record<BoardGroup, (a: Card, b: Card) => number> = {
  item: (a, b) => Number(a.item === null) - Number(b.item === null),
  person: (a, b) => rankOf(a) - rankOf(b) || nameOf(a).localeCompare(nameOf(b)),
  nothing: () => 0,
};

const groupOf: Record<BoardGroup, (card: Card) => Omit<Group, "cards">> = {
  item: ({ item }) => ({ key: String(item?.id), title: "" }),
  person: (card) => ({ key: nameOf(card), title: nameOf(card) }),
  nothing: () => ({ key: "all", title: "" }),
};

function groupsOf(cards: Card[], by: BoardGroup): Group[] {
  const groups = new Map<string, Group>();
  for (const card of cards.toSorted(SORTS[by])) {
    const head = groupOf[by](card);
    const group = groups.get(head.key) ?? { ...head, cards: [] };
    group.cards.push(card);
    groups.set(head.key, group);
  }
  return [...groups.values()];
}

/**
 * Where an item without tasks stands: the column mapped to its state, else the one named as its state, else by what its
 * state means. One that is not begun is in the first column, one that is done in the first of those, and any other where
 * work begins.
 */
function placeOf(item: SprintItem, columns: SprintColumn[]): string | undefined {
  const open = columns.filter((c) => !c.done);
  const [first, second] = open;
  const done = columns.find((c) => c.done) ?? open.at(-1);
  const meant = item.category === "proposed" ? first : item.category === "finished" ? done : (second ?? first);
  return (columns.find((c) => c.states?.includes(item.state)) ?? columns.find((c) => c.name === item.state) ?? meant)
    ?.name;
}

/** The board's columns. Only a task has a card; an item without any waits on a line in its state's column. */
export function boardOf(
  columns: SprintColumn[],
  items: SprintItem[],
  { mine, group }: { mine: boolean; group: BoardGroup },
): { open: Column[]; done: Column[] } {
  const cards = items.flatMap(cardsOf).filter((c) => !mine || c.task.assigned?.me);
  const without = items.filter((i) => i.column === null && i.tasks.length === 0 && (!mine || i.assigned?.me));
  const columnOf = ({ name }: SprintColumn): Column => {
    const here = cards.filter((c) => c.task.column === name);
    return {
      name,
      count: here.length,
      groups: groupsOf(here, group),
      bare: without.filter((i) => placeOf(i, columns) === name),
    };
  };
  return {
    open: columns.filter((c) => !c.done).map(columnOf),
    done: columns.filter((c) => c.done).map(columnOf),
  };
}
