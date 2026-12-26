import { describe, expect, it } from "vitest";
import { chipsNow } from "../../src/renderer/bound-keys.js";
import { leaderGroups } from "../../src/renderer/window/LeaderPanel.js";
import { DEFAULT_KEYS, type ShortcutId } from "../../src/shared/default-keys.js";
import type { KeyMap } from "../../src/shared/key-map.js";
import { holderOf, TABS } from "../../src/shared/shortcut-list.js";

const ids = Object.keys(DEFAULT_KEYS) as ShortcutId[];
const rows = TABS.flatMap((t) => t.rows);

describe("the list of shortcuts", () => {
  it("has every shortcut that can change in at least one row", () => {
    expect(ids.filter((id) => !rows.some((r) => r.id === id))).toEqual([]);
  });

  it("gives no two shortcuts one key where both work, as the defaults stand", () => {
    expect(ids.flatMap((id) => holderOf(id, DEFAULT_KEYS[id], DEFAULT_KEYS) ?? [])).toEqual([]);
  });

  it("names what holds a key: a shortcut, a fixed key, one of a range or the first of two", () => {
    for (const [id, key, tab, name] of [
      ["session.rename", "Mod+J", "Everywhere", "Go to the next card that waits"],
      ["window.palette", "Mod+R", "Session", "Rename the session"],
      ["window.palette", "Mod+3", "Everywhere", "Show workspace 1 to 9"],
      ["window.palette", "Mod+=", "Everywhere", "Zoom the whole app in or out"],
      ["leader", "J", "Everywhere", /^Move through the list/],
      ["tour.open", "J", "Everywhere", /^Move through the list/],
      ["home.worktree", "Mod+L", "Session", "Focus the message box"],
      ["pull.zen", "Z", "Review", "Fold or open the change the focus is in"],
      ["pull.zen", "]", "Review", "Open the next or previous chapter in the file tree"],
      ["pull.zen", "Shift+G", "Review", "Top or bottom of the file the focus is in"],
      ["space.zen", "W", "Space", "Pane keys"],
    ] as const) {
      expect(holderOf(id, key, DEFAULT_KEYS), `${id} on ${key}`).toEqual({
        tab,
        name: typeof name === "string" ? name : expect.stringMatching(name),
      });
    }
  });

  it("leaves a key free that only works somewhere else, or only after Space", () => {
    expect(holderOf("review.viewed", "S", DEFAULT_KEYS)).toBeNull();
    expect(holderOf("space.zen", "V", DEFAULT_KEYS)).toBeNull();
    expect(holderOf("window.palette", "Mod+Shift+K", DEFAULT_KEYS)).toBeNull();
    // Both E and ⇧R stand in two tabs, as one shortcut.
    expect(holderOf("briefs.edit", "E", DEFAULT_KEYS)).toBeNull();
  });

  it("follows the keys as they are bound", () => {
    const keys: KeyMap = { ...DEFAULT_KEYS, "session.rename": "F2" };
    expect(holderOf("window.palette", "Mod+R", keys)?.name).toMatch(/^Read your work/);
    expect(holderOf("session.done", "Mod+R", keys)).toBeNull();
    expect(holderOf("session.done", "F2", keys)?.name).toBe("Rename the session");
  });

  it("names Space's keys as its panel does", () => {
    const has = { session: true, panes: true, review: true, message: true };
    const panel = leaderGroups(true, chipsNow(true), has).flatMap((g) => g.rows);
    const space = TABS.find((t) => t.title === "Space")?.rows ?? [];
    expect(space.slice(0, panel.length).map((r) => [r.id ? DEFAULT_KEYS[r.id] : r.keys, r.name])).toEqual(
      panel.map((r) => [r.key.toUpperCase(), r.name]),
    );
  });
});
