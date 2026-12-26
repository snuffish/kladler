// A shortcut that can change must act and show from the key map alone (decision 1997), never from a key in the code.
import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_KEYS, type ShortcutId } from "../../src/shared/default-keys.js";
import { isLater } from "../../src/shared/shortcut-list.js";

const read = (glob: string) => globSync(glob).map((path) => ({ path, text: readFileSync(path, "utf8") }));
const changeable = (Object.keys(DEFAULT_KEYS) as ShortcutId[]).filter((id) => !isLater(id));

describe("each shortcut that can change", () => {
  it("has a test that changes it", () => {
    const tests = read("tests/**/*.test.{ts,tsx}").filter(({ text }) => /\bbindKeys\(/.test(text));
    const main = readFileSync("tests/main/windows/main-windows.test.ts", "utf8");
    const all = [main, ...tests.map(({ text }) => text)].join("\n");
    // A plain word needs no quotes as a table's key.
    const names = (id: string) => (id.includes(".") ? `"${id}"` : `${id}:`);
    expect(changeable.filter((id) => !all.includes(names(id)))).toEqual([]);
  });

  it("never has its key written in a chip by hand", () => {
    // The example answers to no key and the gallery shows components, so both draw what they like.
    const views = read("src/{renderer,ui}/**/*.{ts,tsx}").filter(({ path }) => !/\/(tour|gallery)\//.test(path));
    const keys = new Map<string, ShortcutId>(changeable.map((id) => [DEFAULT_KEYS[id], id]));
    const byHand = views.flatMap(({ path, text }) =>
      [...text.matchAll(/\bmodKey\([\w.()]+, "(.)"(, true)?\)|\b(?:kbd|keys)="(F\d+)"/g)].flatMap((chip) => {
        const [, last, shift, bare] = chip;
        const id = keys.get(bare ?? `Mod+${shift ? "Shift+" : ""}${last}`);
        return id ? [`${path}: ${chip[0]} is ${id}`] : [];
      }),
    );
    expect(byHand).toEqual([]);
  });
});
