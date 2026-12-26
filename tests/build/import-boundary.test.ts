import { globSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const src = resolve(import.meta.dirname, "..", "..", "src");

// `import type` and `export type` are gone from the build. `import { type A }` isn't: verbatimModuleSyntax keeps it.
const RUNTIME_IMPORT =
  /^(?:import|export)\s+(?!type\b)[^;"'()=]*?\bfrom\s+"([^"]+)"|^import\s+"([^"]+)"|(?<!typeof )\bimport\(\s*"([^"]+)"|\bnew URL\(\s*"([^"]+)",\s*import\.meta\.url/gm;

/** What a file loads at run time that a page can't have: Node, Electron, or a file outside the page's folders. */
function outside(file: string, code: string): string[] {
  return [...code.matchAll(RUNTIME_IMPORT)]
    .map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? "")
    .filter((to) => {
      if (!to.startsWith(".")) return to === "electron" || isBuiltin(to);
      return !/^(renderer|ui|shared)\//.test(relative(src, resolve(src, file, "..", to)).replaceAll("\\", "/"));
    });
}

// Which part of the page may import which (decision 1873), types too: a type ties two parts together as a value does.
const VIEWS = ["devops", "pulls", "surface"];
const SHARED = ["code", "find", "list", "parts", "review"];
const ANY_IMPORT =
  /\bfrom\s+"([^"]+)"|\bimport\s+"([^"]+)"|\bimport\(\s*"([^"]+)"|\bnew URL\(\s*"([^"]+)",\s*import\.meta\.url/g;

/** The folder in `renderer/` that `path` is in, or null for a file beside them or outside the renderer. */
const partOf = (path: string) => /^renderer\/([^/]+)\//.exec(path)?.[1] ?? null;

/** What a view takes from another view, and what a shared folder or `ui/` takes from anything but the shared ones. */
function crossing(file: string, code: string): string[] {
  const from = partOf(file);
  const isView = from !== null && VIEWS.includes(from);
  if (!isView && !file.startsWith("ui/components/") && !(from !== null && SHARED.includes(from))) return [];
  return [...code.matchAll(ANY_IMPORT)]
    .map((m) => m[1] ?? m[2] ?? m[3] ?? m[4] ?? "")
    .filter((to) => {
      if (!to.startsWith(".")) return false;
      const into = partOf(relative(src, resolve(src, file, "..", to)).replaceAll("\\", "/"));
      if (into === null || into === from) return false;
      return isView ? VIEWS.includes(into) : !SHARED.includes(into);
    });
}

describe("what the page imports", () => {
  it("is only renderer/, ui/, shared/ and packages at run time", () => {
    const files = globSync("{renderer,ui,shared}/**/*.{ts,tsx}", { cwd: src });
    expect(files.length).toBeGreaterThan(100);
    const found = files.flatMap((f) => outside(f, readFileSync(join(src, f), "utf8")).map((to) => `${f}: ${to}`));
    expect(found).toEqual([]);
  });

  it("catches every way to load a file, and lets types through", () => {
    const at = "renderer/chat/a.ts";
    expect(outside(at, 'import {\n  MAX,\n  type Mark,\n} from "../../main/feedback/feedback.js";')).toHaveLength(1);
    expect(outside(at, 'import { type Mark } from "../../main/feedback/feedback.js";')).toHaveLength(1);
    expect(outside(at, 'export { MAX } from "../../main/feedback/feedback.js";')).toHaveLength(1);
    expect(outside(at, 'import "../../main/main.js";')).toHaveLength(1);
    expect(outside(at, 'const m = await import("../../main/main.js");')).toHaveLength(1);
    expect(outside(at, 'import { readFile } from "node:fs/promises";\nimport { app } from "electron";')).toHaveLength(
      2,
    );
    expect(outside(at, 'import type { Mark } from "../../main/feedback/feedback.js";')).toEqual([]);
    expect(outside(at, 'import { a } from "../bridge.js";\nimport { useState } from "react";')).toEqual([]);
  });
});

describe("what the parts of the page import", () => {
  it("is never another view, and for what views share, only what is shared", () => {
    for (const part of [...VIEWS, ...SHARED])
      expect(globSync(`renderer/${part}/**/*.{ts,tsx}`, { cwd: src }), part).not.toEqual([]);
    const files = globSync("{renderer,ui}/**/*.{ts,tsx}", { cwd: src }).map((f) => f.replaceAll("\\", "/"));
    const found = files.flatMap((f) => crossing(f, readFileSync(join(src, f), "utf8")).map((to) => `${f}: ${to}`));
    expect(found).toEqual([]);
  });

  it("catches a view in another view and in shared code, as a type, a style or a lazy import too", () => {
    const view = "renderer/devops/item/a.tsx";
    expect(crossing(view, 'import { count } from "../../pulls/count.js";')).toHaveLength(1);
    expect(crossing(view, 'import type { Reviewing } from "../../pulls/count.js";')).toHaveLength(1);
    expect(crossing(view, 'import "../../pulls/pulls.css";')).toHaveLength(1);
    expect(crossing(view, 'const m = await import("../../surface/state.js");')).toHaveLength(1);
    expect(crossing("renderer/review/a.ts", 'import { motion } from "../chat/motion.js";')).toHaveLength(1);
    expect(crossing("ui/components/A.tsx", 'import { b } from "../../renderer/pulls/b.js";')).toHaveLength(1);
  });

  it("lets a view use its own files, what is shared and the rest of the app, and the app use every view", () => {
    const own =
      'import { a } from "./a.js";\nimport { Avatar } from "../parts/Avatar.js";\nimport { b } from "../chat/b.js";';
    expect(crossing("renderer/pulls/a.ts", own)).toEqual([]);
    expect(crossing("renderer/find/a.ts", 'import { isMac } from "../keys.js";\nimport "../code/a.js";')).toEqual([]);
    expect(crossing("renderer/window/a.ts", 'import { count } from "../pulls/count.js";')).toEqual([]);
  });
});
