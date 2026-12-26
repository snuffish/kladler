import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { keysIn, readKeysFile, watchKeyMap, withKey } from "../../../src/main/settings/key-map.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";

const file = (content?: string) => {
  const f = join(mkdtempSync(join(tmpdir(), "kladler-keys-")), "keys.json");
  if (content !== undefined) writeFileSync(f, content);
  return f;
};

describe("the key map", () => {
  it("has every shortcut on its own key until keys.json says otherwise", async () => {
    expect(keysIn(await readKeysFile(file()), true)).toEqual({ keys: DEFAULT_KEYS, wrong: new Map() });
    // The three entries of an older MoonVane, in the case it wrote them.
    const older = await readKeysFile(file('{"leader":",","hints":"y","command":";"}'));
    expect(keysIn(older, true).keys).toEqual({ ...DEFAULT_KEYS, leader: ",", hints: "Y", command: ";" });
    await expect(readKeysFile(file("[]"))).rejects.toThrow(/is not an object/);
  });

  it("takes a key however it is written", () => {
    for (const [written, key] of [
      ["shift+mod+k", "Mod+Shift+K"],
      ["Mod+ö", "Mod+Ö"],
      ["Mod++", null],
      ["F9", "F9"],
      ["Shift+;", ";"],
      ["Mod+Backspace", null],
    ] as const) {
      const { keys, wrong } = keysIn({ "window.history": written }, true);
      expect([keys["window.history"], wrong.size]).toEqual(key ? [key, 0] : [DEFAULT_KEYS["window.history"], 1]);
    }
  });

  it("says what is wrong with an entry, and leaves its shortcut on its own key", () => {
    for (const [id, value, why] of [
      [
        "window.palette",
        "Mod+J",
        '"window.palette" can\'t be ⌘J: “Go to the next card that waits” in Everywhere has it',
      ],
      ["leader", "j", /^"leader" can't be J: “Move through the list: .+” in Everywhere has it$/],
      ["hints", ":", '"hints" can\'t be :: “Open the command line at the status bar” in Everywhere has it'],
      ["window.palette", "Mod+C", '"window.palette" can\'t be ⌘C: it is Copy in the menu'],
      ["window.palette", "Mod+Alt+I", '"window.palette" can\'t be ⌥⌘I: it is Developer tools in the menu'],
      ["window.palette", "Mod+Enter", '"window.palette" can\'t be ⌘↵: it means the same in every app'],
      ["window.palette", "Space", '"window.palette" can\'t be Space: it presses what has the focus'],
      ["window.palette", "Mod+Alt+/", '"window.palette" can\'t be ⌥⌘/: ⌥ makes another sign or letter of it'],
      ["window.palette", "Alt+ö", '"window.palette" can\'t be ⌥Ö: ⌥ makes another sign or letter of it'],
      ["window.nextCardAnywhere", "Y", /^"window.nextCardAnywhere" can't be Y: it works in every app/],
      ["window.palette", "Hyper+K", /^"window.palette" must be a key, such as F2, R or Mod\+Shift\+R, not "Hyper\+K"$/],
      ["window.palette", 7, /not 7$/],
      ["leader", "ab", /^"leader" must be a key/],
      ["window.palete", "F2", 'there is no shortcut "window.palete"'],
      ["queue.skip", "F2", '"queue.skip" can\'t be changed yet'],
    ] as const) {
      const { keys, wrong } = keysIn({ [id]: value }, true);
      expect(wrong.get(id)).toEqual(typeof why === "string" ? why : expect.stringMatching(why));
      expect(keys).toEqual(DEFAULT_KEYS);
    }
  });

  it("has Ctrl as a key of its own on a Mac alone", () => {
    expect(keysIn({ "window.palette": "Ctrl+K" }, true).keys["window.palette"]).toBe("Ctrl+K");
    expect(keysIn({ "window.palette": "Ctrl+K" }, false).wrong.size).toBe(1);
    expect(keysIn({ "window.palette": "Mod+H" }, false).wrong.size).toBe(0);
  });

  it("has a sign with Alt off a Mac, where Alt types nothing", () => {
    expect(keysIn({ "window.palette": "Mod+Alt+/" }, false).keys["window.palette"]).toBe("Mod+Alt+/");
  });

  it("swaps two keys, and gives one that two ask for to the first", () => {
    const swapped = { "window.palette": "Mod+J", "window.nextCard": "Mod+K" };
    expect(keysIn(swapped, true)).toEqual({ keys: { ...DEFAULT_KEYS, ...swapped }, wrong: new Map() });
    const both = keysIn({ "window.palette": "F2", "window.history": "F2" }, true);
    expect(both.keys).toEqual({ ...DEFAULT_KEYS, "window.palette": "F2" });
    expect(both.wrong.get("window.history")).toMatch(/“Jump with the palette”/);
    // The palette's own key went to another, so when it can't have the one it asks for, that one can't have it either.
    const chain = keysIn({ "window.nextCard": "Mod+K", "window.palette": "Mod+C" }, true);
    expect([chain.keys, [...chain.wrong.keys()]]).toEqual([DEFAULT_KEYS, ["window.palette", "window.nextCard"]]);
  });

  it("goes on with a file from before the check, whose Vim key only some views have", () => {
    const older = { hints: "n" };
    expect(keysIn(older, true).keys.hints).toBe("N");
    expect(withKey(older, "leader", ",", true)).toEqual({ hints: "n", leader: "," });
    expect(() => withKey({}, "hints", "n", true)).toThrow("N is taken: “Go to the next one to review” in PRs has it");
  });

  it("changes one entry, and drops it for the shortcut's own key", () => {
    const other = { "window.history": "F2", "queue.skip": "F3" };
    const changed = withKey(other, "window.palette", "mod+shift+k", true);
    expect(changed).toEqual({ ...other, "window.palette": "Mod+Shift+K" });
    expect(withKey(changed, "window.palette", "Mod+K", true)).toEqual(other);
    expect(() => withKey(other, "window.palette", "F2", true)).toThrow(
      "F2 is taken: “Show History” in Everywhere has it",
    );
    const swapped = { "window.history": "Mod+K", "window.palette": "F2" };
    expect(() => withKey(swapped, "window.palette", "Mod+K", true)).toThrow("⌘K is taken: “Show History”");
  });

  it("hears keys.json saved once, after the writes settle, and not a file beside it", async () => {
    const f = file();
    const saved = vi.fn();
    const stop = watchKeyMap(f, saved, (err) => {
      throw err;
    });
    try {
      writeFileSync(join(f, "..", "settings.json"), "{}");
      writeFileSync(f, "");
      writeFileSync(f, '{"leader":","}');
      await vi.waitFor(() => expect(saved).toHaveBeenCalled());
      // Past the 200 ms the writes have to settle.
      await new Promise((r) => setTimeout(r, 300));
      expect(saved).toHaveBeenCalledOnce();
      expect(await readKeysFile(f)).toEqual({ leader: "," });
    } finally {
      stop();
    }
  });
});
