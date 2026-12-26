import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { shortcutGroups } from "../../src/renderer/shortcuts/shortcut-groups.js";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import { isLater, TABS } from "../../src/shared/shortcut-list.js";

/** docs/reference/keys.md's tables: each `## heading` with its rows' keys, names and ids, and optional `### subgroup`. */
function pageGroups(markdown: string) {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [before, after] = section.split(/^### /m);
      const parseRows = (text: string) =>
        [...text.matchAll(/^\| (.+?) \| (.+?) \| (?:`(.+)` )?\|$/gm)]
          .map(([, keys, name, id]) => ({ keys, name, id }))
          .filter(({ keys }) => keys !== "Keys" && keys !== "---");
      const head = parseRows(before ?? "");
      const subTitle = after?.split("\n", 1)[0];
      return {
        title: section.split("\n", 1)[0],
        rows: after ? [...head, ...parseRows(after)] : head,
        ...(subTitle ? { sub: { title: subTitle, from: head.length } } : {}),
      };
    })
    .filter((group) => group.rows.length > 0);
}

/** What the window's ? sheet says on a Mac, with the id `keys.json` takes for each shortcut that can change. */
const windowGroups = shortcutGroups(true, DEFAULT_KEYS).map((group, tab) => ({
  ...group,
  rows: group.rows.map((row, i) => {
    const id = TABS[tab]?.rows[i]?.id;
    return { ...row, id: id && !isLater(id) ? id : undefined };
  }),
}));

it("lists the window's keys exactly as the ? sheet does, with the id of each that can change", () => {
  const page = readFileSync(resolve(import.meta.dirname, "..", "..", "docs", "reference", "keys.md"), "utf8");
  expect(pageGroups(page)).toEqual(windowGroups);
});
