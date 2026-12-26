// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commentsByFile } from "../../../src/renderer/review/comments.js";
import { FileTree } from "../../../src/renderer/review/FileTree.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { rowsOf } from "../../../src/renderer/review/tree.js";
import { fileNameCut } from "../../../src/ui/components/CutName.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const file = (path: string, more: Partial<FileDiff> = {}): FileDiff => ({
  path,
  status: "modified",
  binary: false,
  added: 2,
  removed: 1,
  blob: path,
  hunks: [],
  ...more,
});

type Look = Partial<Parameters<typeof FileTree>[0]>;
const show = (f: FileDiff, look: Look = {}) =>
  render(
    <FileTree
      rows={rowsOf([f], null, null)}
      here={undefined}
      filesIn={() => []}
      onTurn={vi.fn()}
      isViewed={() => false}
      isChanged={() => false}
      onToggleViewed={vi.fn()}
      onMarkAll={vi.fn()}
      onPick={vi.fn()}
      comments={new Map()}
      query=""
      {...look}
    />,
  );
const row = () => screen.getByRole("checkbox", { name: /^Viewed / }).closest<HTMLElement>(".kd-file") as HTMLElement;
const ring = () => row().querySelector(".kd-ring")?.getAttribute("data-state");

describe("a file's row", () => {
  it("has a ring that is the viewed checkbox: hollow, ticked, or a dot once the file changed since", () => {
    const onToggleViewed = vi.fn();
    const f = file("a.ts");
    const { unmount } = show(f, { onToggleViewed });
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "Viewed a.ts" });
    expect([ring(), box.checked, box.title]).toEqual(["idle", false, "Not viewed · V"]);
    fireEvent.click(box);
    expect(onToggleViewed).toHaveBeenCalledExactlyOnceWith(f);
    unmount();

    const viewed = show(f, { isViewed: () => true });
    expect([ring(), screen.getByRole<HTMLInputElement>("checkbox").checked]).toEqual(["done", true]);
    viewed.unmount();

    show(f, { isChanged: () => true });
    expect([ring(), screen.getByRole("checkbox", { name: /^Viewed / }).title]).toEqual([
      "waiting",
      "Changed since you viewed it · V",
    ]);
  });

  it("ends with a letter for a new, deleted or renamed file, and none for a modified one", () => {
    const ends = (["added", "deleted", "renamed", "modified"] as const).map((status) => {
      const { unmount } = show(file("a.ts", { status, added: 0, removed: 0 }));
      const { textContent } = row();
      unmount();
      return textContent;
    });
    expect(ends).toEqual(["a.tsA", "a.tsD", "a.tsR", "a.ts"]);
  });

  it("shows Claude's Spark, the comments and the lines, without a 0", () => {
    const { unmount } = show(file("a.ts", { removed: 0 }), {
      suggested: new Set(["a.ts"]),
      comments: new Map([["a.ts", 3]]),
    });
    expect(row().textContent).toBe("a.ts3+2");
    expect(row().querySelector(".kd-spark")).toBeTruthy();
    unmount();
    show(file("a.ts", { added: 0 }));
    expect(row().textContent).toBe("a.ts−1");
    expect(row().querySelector(".kd-spark")).toBeNull();
  });

  it("is named by what it shows, with the name in one piece", () => {
    const path = "src/UpdateHarvestParametersEndpoint.cs";
    const { unmount } = show(file(path), { suggested: new Set([path]), comments: new Map([[path, 1]]) });
    expect(screen.getByRole("treeitem", { name: /^UpdateHarvestParametersEndpoint\.cs ?1 ?\+2 ?−1$/ })).toBeTruthy();
    unmount();
    show(file("src/rooms/New.cs", { status: "renamed", oldPath: "src/rooms/Old.cs", added: 0, removed: 0 }));
    expect(screen.getByRole("treeitem", { name: /^New\.cs ?← Old\.cs ?R$/ })).toBeTruthy();
  });

  it("says its signs in words to a screen reader, then its path", () => {
    const moved = file("src/rooms/New.cs", { status: "renamed", oldPath: "src/Old.cs" });
    const look = { comments: new Map([[moved.path, 2]]), why: new Map([[moved.path, "Start here."]]) };
    const said = () =>
      ["aria-checked", "aria-description"].map((a) => screen.getByRole("treeitem", { name: /ts|cs/ }).getAttribute(a));
    const { unmount } = show(moved, { ...look, isChanged: () => true });
    expect(said()).toEqual([
      "false",
      "2 comments. Renamed. Changed since you viewed it. src/Old.cs → src/rooms/New.cs: Start here.",
    ]);
    unmount();
    show(file("a.ts"), { suggested: new Set(["a.ts"]), isViewed: () => true });
    expect(said()).toEqual(["true", "Claude suggests a comment. Modified. Viewed. a.ts"]);
  });
});

describe("a name's cut", () => {
  const parts = (name: string) => [name.slice(0, fileNameCut(name)), name.slice(fileNameCut(name))];

  it("keeps the ending of a long name, its extension and six letters before it", () => {
    expect(parts("UpdateHarvestParametersEndpoint.cs")).toEqual(["UpdateHarvestParametersEn", "dpoint.cs"]);
    expect(parts("a-long-name-without-an-extension")).toEqual(["a-long-name-without-an-ext", "ension"]);
  });

  it("leaves a short name whole, and a start before a long extension", () => {
    expect(parts("HarvestMapper.cs")).toEqual(["HarvestMapper.cs", ""]);
    expect(parts("api.generated-by-openapi")[0]).toBe("api.gene");
  });
});

it("counts the comments on each file, and none for one on the whole pull request", () => {
  const counts = commentsByFile([{ path: "a.ts" }, { path: null }, { path: "b.ts" }, { path: "a.ts" }, { path: "" }]);
  expect([...counts]).toEqual([
    ["a.ts", 2],
    ["b.ts", 1],
  ]);
});

it("counts your drafts on a file's row in a session's review", async () => {
  const draft = { path: "a.ts", line: 1, removed: false, text: "Name this" };
  localStorage.setItem("kladler.reviewDrafts", JSON.stringify({ "s1-link": [draft, draft] }));
  onTestFinished(() => localStorage.clear());
  const refused = () => Promise.reject(new Error("Not part of this test"));
  render(
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      sessionId="s1"
      link="s1-link"
      diff={() => Promise.resolve([file("a.ts"), file("b.ts")])}
      lines={refused}
      revert={refused}
      open={refused}
      reviewed={refused}
      send={vi.fn()}
    />,
  );
  const list = await screen.findByRole("navigation", { name: "Changed files" });
  const rows = within(list).getAllByRole("treeitem");
  expect(rows.map((li) => li.textContent)).toEqual(["a.ts2+2−1", "b.ts+2−1"]);
});
