import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { written } from "../../src/renderer/tour/features/feature.js";
import { FEATURE_GROUPS } from "../../src/renderer/tour/features/index.js";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";

/** docs/reference/features.md's tables: each `## heading` with its rows as they stand. */
function pageGroups(markdown: string) {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => ({
      name: section.split("\n", 1)[0],
      rows: (section.match(/^\|.*\|$/gm) ?? []).slice(2),
    }));
}

// The page is the list people read outside the app; it must say what the Tour says, on a Mac.
it("lists the features exactly as the Tour has them", () => {
  const page = readFileSync(resolve(import.meta.dirname, "..", "..", "docs", "reference", "features.md"), "utf8");
  const text = (words: string) => written(words, true, DEFAULT_KEYS);
  expect(pageGroups(page)).toEqual(
    FEATURE_GROUPS.map((g) => ({
      name: g.name,
      rows: g.features.map((f) =>
        [f.name, f.does, f.wayIn, f.keys, f.needs].reduce<string>(
          (row, w) => `${row}${w ? ` ${text(w)} ` : " "}|`,
          "|",
        ),
      ),
    })),
  );
});
