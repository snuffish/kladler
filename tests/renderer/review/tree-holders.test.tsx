// @vitest-environment jsdom
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Walkthrough } from "../../../src/renderer/pulls/Walkthrough.js";
import { FileTree } from "../../../src/renderer/review/FileTree.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { branchOf, filesUnder, type ListChapter, rowsOf, turn, turnAll } from "../../../src/renderer/review/tree.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const file = (path: string, added = 1, removed = 0): FileDiff => ({
  path,
  status: "modified",
  binary: false,
  added,
  removed,
  blob: path,
  hunks: [],
});
const FILES = [
  file("docs/a.md", 3),
  file("src/api/pay.ts", 10, 4),
  file("src/api/refund.ts", 5, 1),
  file("src/web/cart.ts", 2, 2),
  file("README.md"),
];
const CHAPTERS: ListChapter[] = [
  { title: "Paying", minutes: 6, paths: ["src/api/pay.ts", "src/api/refund.ts"] },
  { title: "The cart", minutes: 0, paths: ["src/web/cart.ts"] },
];

const nothing = {
  isChanged: () => false,
  onToggleViewed: vi.fn(),
  onPick: vi.fn(),
  comments: new Map([
    ["src/api/pay.ts", 2],
    ["src/web/cart.ts", 1],
  ]),
};
/** The tree over FILES, keeping what is viewed and folded as a review does. */
function Tree(props: { chapters?: ListChapter[]; viewed?: string[]; here?: string }) {
  const [viewed, setViewed] = useState(new Set(props.viewed));
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  return (
    <FileTree
      {...nothing}
      rows={rowsOf(FILES, props.chapters ?? null, { turned, at: 0 })}
      query=""
      here={props.here}
      filesIn={filesUnder(FILES, props.chapters ?? null)}
      onTurn={(row) => setTurned(turn(turned, row.id))}
      isViewed={(f) => viewed.has(f.path)}
      suggested={new Set(["src/api/refund.ts", "src/web/cart.ts"])}
      onMarkAll={(files, on) => {
        const next = new Set(viewed);
        for (const f of files) on ? next.add(f.path) : next.delete(f.path);
        setViewed(next);
      }}
    />
  );
}
const texts = () => screen.getAllByRole("treeitem").map((li) => li.textContent);
const ring = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name: `All viewed in ${name}` });
const drawn = (name: string) => ring(name).parentElement?.querySelector(".kd-ring")?.getAttribute("data-state");

describe("a row that holds others", () => {
  it("sums what a folded folder holds, however deep, and says nothing of it while it is open", () => {
    render(<Tree />);
    expect(texts()).toContain("src");
    fireEvent.click(screen.getByRole("button", { name: "src" }));
    // Its three files: 3 comments, and Claude's mark for two of them.
    expect(texts()).toEqual(["docs", "a.md+3", "src3+17−7", "README.md+1"]);
    const src = screen.getByTitle("Claude suggests a comment, 3 comments").closest("[role=treeitem]");
    expect(src?.textContent).toBe("src3+17−7");
    expect(src?.getAttribute("aria-description")).toBe("Claude suggests a comment, 3 comments. 0 of 3 viewed");
  });

  it("shows a folded chapter's marks beside its length, not its lines", () => {
    render(<Tree chapters={CHAPTERS} />);
    expect(texts()).toContain("1 · Paying6 min");
    expect(texts()).toContain("2 · The cart1skim");
  });

  it("marks everything in a folder viewed with its ring, and takes that back", () => {
    render(<Tree viewed={["src/api/pay.ts"]} />);
    expect([drawn("src/"), ring("src/").checked, ring("src/").indeterminate]).toEqual(["idle", false, true]);
    expect(ring("src/").title).toBe("1 of 3 viewed. Mark them all as viewed · V");
    fireEvent.click(ring("src/"));
    expect([drawn("src/"), ring("src/").checked, ring("src/").indeterminate]).toEqual(["done", true, false]);
    expect([drawn("src/api/"), drawn("src/web/"), drawn("docs/")]).toEqual(["done", "done", "idle"]);
    expect(ring("src/").title).toBe("3 of 3 viewed. Mark them as not viewed · V");
    fireEvent.click(ring("src/"));
    expect([drawn("src/"), ring("src/").indeterminate, drawn("src/api/")]).toEqual(["idle", false, "idle"]);
  });

  it("marks a chapter's files with its ring, part ticked while some are viewed", () => {
    render(<Tree chapters={CHAPTERS} viewed={["src/api/pay.ts"]} />);
    expect(ring("1 · Paying").indeterminate).toBe(true);
    fireEvent.click(ring("1 · Paying"));
    expect([drawn("1 · Paying"), ring("1 · Paying").indeterminate]).toEqual(["done", false]);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/api/refund.ts" }).checked).toBe(true);
    expect(drawn("2 · The cart")).toBe("idle");
    fireEvent.click(ring("1 · Paying"));
    expect(drawn("1 · Paying")).toBe("idle");
  });

  it("gives the folder of the file in view a stronger guide, beside all it holds and nothing else", () => {
    render(<Tree here="src/api/pay.ts" />);
    const strong = screen.getAllByRole("treeitem").filter((li) => li.dataset.branch !== undefined);
    expect(strong.map((li) => li.textContent)).toEqual(["pay.ts2+10−4", "refund.ts+5−1"]);
  });
});

describe("the branch of a file", () => {
  const rows = rowsOf([file("src/z.ts"), ...FILES], null, null);
  const names = (path: string) => {
    const branch = branchOf(rows, path);
    return branch && rows.slice(branch.from, branch.to + 1).map((row) => row.id);
  };

  it("holds the folders beside the file too, with what is in them", () => {
    expect(names("src/z.ts")).toEqual([
      "src/api/",
      "src/api/pay.ts",
      "src/api/refund.ts",
      "src/web/",
      "src/web/cart.ts",
      "src/z.ts",
    ]);
  });

  it("is none for a file in no folder, or one the list doesn't show", () => {
    expect(names("README.md")).toBeNull();
    expect(names("gone.ts")).toBeNull();
  });
});

it("folds every folder and opens them all, and leaves the generated files as they are", () => {
  const opened = new Set(["generated files"]);
  const folded = turnAll(opened, true, FILES, null);
  expect([...folded]).toEqual(["generated files", "docs/", "src/", "src/api/", "src/web/"]);
  expect([...turnAll(folded, false, FILES, null)]).toEqual(["generated files"]);
  // By chapter the same folders are other rows, and those of the other order stay as they were.
  const both = turnAll(new Set(["src/web/"]), true, FILES, CHAPTERS);
  expect([...both]).toEqual(expect.arrayContaining(["src/web/", "chapter 1: src/web/"]));
  expect([...turnAll(both, false, FILES, CHAPTERS)]).toEqual(["src/web/"]);
});

describe("the foot of the list", () => {
  const refused = () => Promise.reject(new Error("Not part of this test"));

  it("folds and opens every folder of a session's review, and its folder's ring marks the files in the diffs", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        sessionId="holders"
        link="holders-link"
        diff={() => Promise.resolve(FILES)}
        lines={refused}
        revert={refused}
        open={refused}
        reviewed={refused}
        send={vi.fn()}
      />,
    );
    const list = within(await screen.findByRole("navigation", { name: "Changed files" }));
    const rows = () => list.getAllByRole("treeitem").map((li) => li.textContent);
    fireEvent.click(list.getByRole("button", { name: "Fold all" }));
    expect(rows()).toEqual(["docs+3", "src+17−7", "README.md+1"]);
    fireEvent.click(list.getByRole("button", { name: /^src/ }));
    // The folders in it are folded too.
    expect(rows()).toEqual(["docs+3", "src", "api+15−5", "web+2−2", "README.md+1"]);
    fireEvent.click(list.getByRole("button", { name: "Unfold all" }));
    expect(rows()).toHaveLength(9);

    fireEvent.click(list.getByRole("checkbox", { name: "All viewed in src/" }));
    expect(list.getByText("3 of 5 viewed")).toBeTruthy();
    const article = within(screen.getByRole("article", { name: "src/web/cart.ts" }));
    expect(article.getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/web/cart.ts" }).checked).toBe(true);
  });

  it("counts what the list leaves out in a folder's ring and sum, and keeps the focus in the list as rows go", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        sessionId="hidden"
        link="hidden-link"
        diff={() => Promise.resolve(FILES)}
        lines={refused}
        revert={refused}
        open={refused}
        reviewed={refused}
        send={vi.fn()}
      />,
    );
    const list = within(await screen.findByRole("navigation", { name: "Changed files" }));
    const box = (name: string) => list.getByRole<HTMLInputElement>("checkbox", { name });
    // As a click does: the focus goes to the ring, which gives it to its row.
    const rowOf = (name: string) => box(name).closest("[role=treeitem]");
    const press = (name: string) => {
      act(() => box(name).focus());
      fireEvent.click(box(name));
    };
    fireEvent.click(list.getByRole("button", { name: "Hide viewed" }));
    press("Viewed src/api/pay.ts");
    expect(box("All viewed in src/").title).toBe("1 of 3 viewed. Mark them all as viewed · V");
    expect(box("All viewed in src/").indeterminate).toBe(true);
    expect(document.activeElement).toBe(rowOf("Viewed src/api/refund.ts"));

    // The folder goes with the last file in it, and the focus is on the next file, not one past it.
    press("Viewed src/api/refund.ts");
    expect(list.queryByRole("button", { name: "api" })).toBeNull();
    expect(document.activeElement).toBe(rowOf("Viewed src/web/cart.ts"));

    fireEvent.click(list.getByRole("button", { name: "src" }));
    expect(list.getByRole("button", { name: /^src/ }).textContent).toBe("src+17−7");
    // Only web is left in it, and it is still the row you folded.
    fireEvent.click(list.getByRole("button", { name: "Hide viewed" }));
    fireEvent.click(list.getByRole("button", { name: "Hide viewed" }));
    expect(list.getByRole("button", { name: /^src/, expanded: false }).textContent).toBe("src+17−7");
    press("All viewed in src/");
    expect(document.activeElement).toBe(rowOf("Viewed README.md"));
    press("Viewed README.md");
    press("All viewed in docs/");
    expect(list.getByText("5 of 5 viewed")).toBeTruthy();
    expect(document.activeElement).toBe(list.getByRole("button", { name: "Hide viewed" }));
  });

  it("marks all of a folder while a filter shows part of it, and keeps the focus as the last match goes", async () => {
    render(
      <ReviewView
        newer={() => Promise.resolve(0)}
        onChat={() => undefined}
        sessionId="filtered"
        link="filtered-link"
        diff={() => Promise.resolve(FILES)}
        lines={refused}
        revert={refused}
        open={refused}
        reviewed={refused}
        send={vi.fn()}
      />,
    );
    const list = within(await screen.findByRole("navigation", { name: "Changed files" }));
    fireEvent.click(list.getByRole("button", { name: "Hide viewed" }));
    fireEvent.change(list.getByRole("searchbox"), { target: { value: "refund" } });
    // Every row is open for the match, so there is nothing to fold.
    fireEvent.click(list.getByRole("button", { name: "Fold all" }));
    const ring = list.getByRole("checkbox", { name: "All viewed in src/api/" });
    expect(ring.title).toBe("0 of 2 viewed. Mark them all as viewed · V");
    act(() => ring.focus());
    fireEvent.click(ring);
    expect(list.getByText("2 of 5 viewed")).toBeTruthy();
    expect(list.getByText("Every match is viewed.")).toBeTruthy();
    expect(document.activeElement).toBe(list.getByRole("button", { name: "Hide viewed" }));
    // Fold all did nothing to come back to.
    fireEvent.change(list.getByRole("searchbox"), { target: { value: "" } });
    expect(list.getByRole("checkbox", { name: "Viewed src/web/cart.ts" })).toBeTruthy();
  });

  it("hides the viewed files of a pull request, and says when none is left", () => {
    const walk = (viewed: string[], hideViewed: boolean) => (
      <Walkthrough
        {...{ onFolders: vi.fn(), onTurn: vi.fn(), onFoldAll: vi.fn(), onHideViewed: vi.fn(), onAt: vi.fn() }}
        {...{ onToggle: vi.fn(), onMarkAll: vi.fn(), onPick: vi.fn(), isChanged: () => false }}
        openFile={undefined}
        pull={{ firstRead: null, url: "https://dev.azure.com" } as InboxPull}
        files={FILES}
        filter={{ text: "", setText: vi.fn(), query: "", matches: FILES }}
        here={undefined}
        chapters={null}
        turned={new Set()}
        hideViewed={hideViewed}
        at={0}
        isViewed={(f) => viewed.includes(f.path)}
        suggested={new Set()}
        comments={new Map()}
        narrowed={null}
        chapter={null}
        ask={null}
        asked={null}
      />
    );
    const { rerender } = render(walk(["docs/a.md", "src/api/pay.ts"], false));
    expect(texts()).toHaveLength(9);
    rerender(walk(["docs/a.md", "src/api/pay.ts"], true));
    expect(texts()).toEqual(["src", "api", "refund.ts+5−1", "web", "cart.ts+2−2", "README.md+1"]);
    // The count over the list stays that of all of them.
    expect(screen.getByText("2 of 5 viewed")).toBeTruthy();
    rerender(
      walk(
        FILES.map((f) => f.path),
        true,
      ),
    );
    expect(screen.getByText("Every file is viewed.")).toBeTruthy();
  });
});
