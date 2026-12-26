// Every key the window has, as the `?` sheet and Settings › Keyboard show them on this system. The list itself is
// `src/shared/shortcut-list.ts`, which main reads too.

import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import { type KeyMap, keyText, systemText } from "../../shared/key-map.js";
import { TABS, type Tab } from "../../shared/shortcut-list.js";
import { fuzzyScore } from "../fuzzy.js";

/** One row of the shortcuts sheet. */
export interface Shortcut {
  keys: string;
  name: string;
}

/** A tab of the shortcuts sheet: where its keys work. */
export interface ShortcutGroup {
  title: Tab;
  rows: Shortcut[];
  /** Optional heading inserted before `rows[from]`, such as "PR only" inside Review. */
  sub?: { title: string; from: number };
}

/** Every key the window has, by where it works, with the leader, hint and command line keys as the key map binds them. */
export function shortcutGroups(mac: boolean, keys: KeyMap): ShortcutGroup[] {
  const bound = { ...DEFAULT_KEYS, ...keys };
  return TABS.map(({ rows, ...tab }) => ({
    ...tab,
    rows: rows.map((r) => ({
      keys: r.id ? keyText(bound[r.id], mac) : systemText(r.keys, mac),
      name: systemText(r.name, mac),
    })),
  }));
}

/**
 * The groups with only the rows whose name or keys fuzzy-match `query` (see fuzzyScore), best first in each group and
 * under its `sub` heading; what is left empty goes.
 */
export function findShortcuts(groups: readonly ShortcutGroup[], query: string): ShortcutGroup[] {
  if (!query.trim()) return [...groups];
  const matches = (rows: Shortcut[]) =>
    rows
      .flatMap((r) => {
        const score = fuzzyScore(query, [r.name, r.keys]);
        return score === null ? [] : [{ r, score }];
      })
      .sort((a, b) => b.score - a.score)
      .map(({ r }) => r);
  return groups
    .map(({ sub, ...g }) => {
      if (!sub) return { ...g, rows: matches(g.rows) };
      const own = matches(g.rows.slice(0, sub.from));
      const rest = matches(g.rows.slice(sub.from));
      return {
        ...g,
        rows: [...own, ...rest],
        ...(rest.length > 0 && { sub: { title: sub.title, from: own.length } }),
      };
    })
    .filter((g) => g.rows.length > 0);
}
