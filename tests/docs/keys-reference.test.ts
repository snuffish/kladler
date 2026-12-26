import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { shortcutGroups } from "../../src/renderer/shortcuts/shortcut-groups.js";
import { DEFAULT_KEY_MAP } from "../../src/shared/key-map.js";

/** docs/reference/keys.md's tables: each `## heading` with its rows' keys and names and optional `### subgroup`. */
function pageGroups(markdown: string) {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [before, after] = section.split(/^### /m);
      const parseRows = (text: string) =>
        [...text.matchAll(/^\| (.+?) \| (.+?) \|$/gm)]
          .map(([, keys, name]) => ({ keys, name }))
          .filter(({ keys }) => keys !== "Keys" && keys !== "---");
      const head = parseRows(before ?? "");
      const subTitle = after?.split("\n", 1)[0];
      return {
        title: section.split("\n", 1)[0],
        rows: after ? [...head, ...parseRows(after)] : head,
        ...(subTitle ? { sub: { title: subTitle, from: head.length } } : {}),
      };
    });
}

// The page is the list people read; it must say what the window's ? sheet says, on a Mac.
it("lists the window's keys exactly as shortcutGroups gives them", () => {
  const page = readFileSync(resolve(import.meta.dirname, "..", "..", "docs", "reference", "keys.md"), "utf8");
  expect(pageGroups(page)).toEqual(shortcutGroups(true, DEFAULT_KEY_MAP));
});
