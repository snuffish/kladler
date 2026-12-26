import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { type PaletteContext, paletteItems } from "../../../src/renderer/palette/items.js";
import { sessionShortcuts } from "../../../src/renderer/session/types.js";
import { SECTIONS } from "../../../src/renderer/settings/sections.js";
import { shortcutGroups } from "../../../src/renderer/shortcuts/shortcut-groups.js";
import { type Claims, written } from "../../../src/renderer/tour/features/feature.js";
import { FEATURE_GROUPS } from "../../../src/renderer/tour/features/index.js";
import { UNCLAIMED } from "../../../src/renderer/tour/features/unclaimed.js";
import { START } from "../../../src/renderer/window/route.js";
import { lineCommands } from "../../../src/renderer/window/Window.js";
import { DEFAULT_KEY_MAP } from "../../../src/shared/key-map.js";

const features = FEATURE_GROUPS.flatMap((g) => g.features);

/** Every command the palette can have: with a session shown, on a Mac. */
function paletteCommands(): string[] {
  const act = vi.fn();
  const context: PaletteContext = {
    ...{ mac: true, queue: [], sessions: [], numbered: [], visited: [], records: [], session: "s1", reviewable: true },
    ...{ inbox: { state: "signed-out" }, work: { state: "signed-out" }, sessionName: String },
    ...{ openPull: act, openItem: act, startItem: act, reopen: act, openDecision: act, openCard: act, go: act },
    ...{
      maximize: act,
      newSession: act,
      next: act,
      review: act,
      shortcuts: act,
      feedback: act,
      theme: act,
      zoom: act,
      settings: act,
      tour: act,
      vimKeys: true,
      keyMap: DEFAULT_KEY_MAP,
    },
  };
  return paletteItems(context)
    .filter((i) => i.group === "Commands")
    .map((i) => i.id.replace("command-", ""));
}

/** Every command the command line can have: with an ordinary session shown. */
function commandLine(): string[] {
  const props = { session: "s1", rows: [], over: null, pull: false, coordinator: false };
  return lineCommands(props as unknown as Parameters<typeof lineCommands>[0], true).map((c) => c.name);
}

/** What the app has, by the claim that names it. */
const APP: Record<keyof Claims, string[]> = {
  shortcuts: shortcutGroups(true, sessionShortcuts(true), DEFAULT_KEY_MAP).flatMap((g) =>
    g.rows.map((r) => `${g.title}: ${r.name}`),
  ),
  commands: paletteCommands(),
  // A section with no rows, such as Permissions, is one thing to know about.
  settings: SECTIONS.flatMap((s) => {
    const rows = s.groups.flatMap((g) => g.rows.map((r) => r.key));
    return rows.length > 0 ? rows : [s.id];
  }),
  line: commandLine(),
  views: Object.keys(START).filter((key) => key !== "view"),
};

const claimsOf = (kind: keyof Claims): string[] => [...features, ...UNCLAIMED].flatMap((f) => f[kind] ?? []);

describe("the Tour's list of features", () => {
  it.each(Object.keys(APP) as (keyof Claims)[])("has every one of the app's %s in one feature", (kind) => {
    const claims = claimsOf(kind);
    expect(
      APP[kind].filter((name) => !claims.includes(name)),
      "Give each of these a feature in src/renderer/tour/features, or a reason in unclaimed.ts",
    ).toEqual([]);
    expect(
      claims.filter((name) => !APP[kind].includes(name)),
      "The app no longer has these",
    ).toEqual([]);
    expect(
      claims.filter((name, i) => claims.indexOf(name) !== i),
      "Two features claim these",
    ).toEqual([]);
  });

  it("has fifteen groups, each feature with an id of its own, a name, a sentence and a way in", () => {
    expect(FEATURE_GROUPS).toHaveLength(15);
    const ids = features.map((f) => f.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual([]);
    expect(features.filter((f) => !f.name.trim()).map((f) => f.id)).toEqual([]);
    for (const text of ["does", "wayIn", "needs", "noDemonstration"] as const)
      expect(features.filter((f) => f[text] !== undefined && !/\S\.$/.test(f[text])).map((f) => f.id)).toEqual([]);
  });

  it("says why there is no demonstration, and has no place to open, for what is outside the window", () => {
    const outside = FEATURE_GROUPS.at(-1)?.features ?? [];
    expect(outside).toHaveLength(8);
    for (const f of outside) expect(f).toMatchObject({ noDemonstration: expect.stringMatching(/\.$/) });
    expect(features.filter((f) => !f.place)).toEqual(outside);
  });

  it("writes the keys of this computer, and the ones you bound", () => {
    const text = "⇧⌘P · ⌥⌘N · ⌥↵ · ⇧Z · {leader} P · {hints} · {command}";
    expect(written(text, true, DEFAULT_KEY_MAP)).toBe("⇧⌘P · ⌥⌘N · ⌥↵ · ⇧Z · Space P · F · :");
    expect(written(text, false, { ...DEFAULT_KEY_MAP, leader: "," })).toBe(
      "Ctrl⇧P · CtrlAltN · Alt↵ · ⇧Z · , P · F · :",
    );
  });

  it("has a file that plays the demonstrations of each group with some", () => {
    const files = readdirSync("src/renderer/tour/features").filter((name) =>
      readFileSync(`src/renderer/tour/features/${name}`, "utf8").includes("    demonstration: "),
    );
    expect(files.length).toBeGreaterThan(0);
    const plays = files.map((name) => `demonstrations-${name.replace(".ts", ".visual.test.ts")}`);
    expect(readdirSync("tests/visual")).toEqual(expect.arrayContaining(plays));
  });
});
