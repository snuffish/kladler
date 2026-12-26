// @vitest-environment jsdom
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { DiffLine, FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openFiles } from "../../helpers/open-files.js";
import "../../helpers/setup-ui-sdk.js";
import { orchard } from "../../../src/renderer/example/file-tree-data.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { withHighlights } from "../../helpers/highlights.js";
import { PullsView } from "../../helpers/pulls-view.js";

const file = (path: string, texts: string[], more: Partial<FileDiff> = {}): FileDiff => ({
  ...{ path, status: "added", binary: false, added: texts.length, removed: 0, blob: path },
  hunks: [
    {
      ...{ oldStart: 0, oldLines: 0, newStart: 1, newLines: texts.length, section: "" },
      lines: texts.map((text, i): DiffLine => ({ kind: "add", text, new: i + 1 })),
    },
  ],
  ...more,
});
const FILES = [
  file("src/a-first.txt", ["the first pallet", "a crate"]),
  file("src/b-viewed.txt", ["a viewed Pallet"]),
  // Folded for its size.
  file("src/c-large.txt", [...Array.from({ length: 1200 }, (_, i) => `row ${i}`), "one pallet more"]),
  ...Array.from({ length: 20 }, (_, i) => file(`src/d-more-${i}.txt`, ["nothing here"])),
  file("src/e-last.txt", ["the last pallet"]),
];
const refused = () => Promise.reject(new Error("This isn't part of this test"));
const nothing = () => Promise.resolve([]);

function openSession(files: FileDiff[], lines: string[] = [], send: () => void = () => undefined) {
  render(
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      {...{ revert: refused, open: refused, reviewed: refused, send }}
      diff={() => Promise.resolve(files)}
      lines={() => Promise.resolve(lines)}
      sessionId="find"
      link="find-link"
    />,
  );
}

function openPull(files: FileDiff[]) {
  const [first] = orchard.inbox.state === "synced" ? orchard.inbox.pulls : [];
  if (!first) throw new Error("The boards' example has no pull request");
  const pull: InboxPull = { ...first, firstRead: null };
  const yours = { fix: refused, reply: refused, fixState: refused, push: refused, bringIn: refused };
  render(
    <PullsView
      inbox={{ state: "synced", at: "2026-12-23T12:00:00Z", pulls: [pull], failures: [], error: null }}
      now={Date.parse("2026-12-23T12:00:00Z")}
      {...{ merge: refused, startStep: () => undefined, starting: [], post: refused, pushRead: refused }}
      {...{ onMergeFailed: () => undefined, onReviewing: () => undefined }}
      {...{ onSignIn: () => undefined, onSyncNow: () => undefined }}
      {...{ iterations: nothing, lines: nothing, threads: nothing, diff: () => Promise.resolve(files) }}
      yours={{
        ...yours,
        ...{ askReReview: refused, suggest: refused, ringOf: () => null, seen: () => Promise.resolve() },
        ...{ read: () => Promise.resolve(), onOpenSession: () => undefined },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
  openFiles();
}

const article = (name: string) => screen.findByRole("article", { name: `src/${name}` });
const pressFind = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "f", ctrlKey: true });
const box = () => screen.queryByRole<HTMLInputElement>("textbox", { name: "Find" });
function find(text: string) {
  pressFind();
  const field = box();
  if (!field) throw new Error("No find box");
  fireEvent.change(field, { target: { value: text } });
  return field;
}
const marked = (name: string) => [...((CSS.highlights.get(name) as Iterable<Range> | undefined) ?? [])];
/** The file and the text of the match gone to. */
const at = () =>
  marked("kd-found-now").map((r) => [r.startContainer.parentElement?.closest("article")?.dataset.path, String(r)]);
const count = () => document.querySelector(".kd-find-count")?.textContent;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(withHighlights);
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe.each(["session", "pull"] as const)("⌘F in a %s's review", (kind) => {
  beforeEach(async () => {
    if (kind === "session") openSession(FILES);
    else openPull(FILES);
    await article("e-last.txt");
  });

  it("counts and goes to a match in a file folded as viewed, one folded for its size, and one far down", async () => {
    fireEvent.click(within(await article("b-viewed.txt")).getByRole("checkbox"));
    const field = find("pallet");
    expect(count()).toBe("1 of 4");
    expect(at()).toEqual([["src/a-first.txt", "pallet"]]);
    const seen = [];
    for (let i = 0; i < 4; i++) {
      fireEvent.keyDown(field, { key: "Enter" });
      seen.push([count(), ...at()]);
    }
    expect(seen).toEqual([
      ["2 of 4", ["src/b-viewed.txt", "Pallet"]],
      ["3 of 4", ["src/c-large.txt", "pallet"]],
      ["4 of 4", ["src/e-last.txt", "pallet"]],
      ["1 of 4", ["src/a-first.txt", "pallet"]],
    ]);
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    expect(count()).toBe("4 of 4");
  });

  it("closes on Esc, with the marks gone, the cursor at the match and the review still open", async () => {
    const field = find("last");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(box()).toBeNull();
    expect([...marked("kd-found"), ...marked("kd-found-now")]).toEqual([]);
    const last = await article("e-last.txt");
    expect(last.contains(document.activeElement)).toBe(true);
    expect(window.getSelection()?.focusOffset).toBe(4);
  });

  it("closes on Esc from the code too, before the review hears it", async () => {
    find("last");
    const diffs = screen.getByRole("region", { name: "Diffs" });
    diffs.focus();
    fireEvent.keyDown(diffs, { key: "Escape" });
    expect(box()).toBeNull();
    expect(await article("e-last.txt")).toBeTruthy();
  });

  it("goes back to the text box it was pressed in", () => {
    const filter = screen.getByRole("searchbox", { name: /filter/i });
    filter.focus();
    fireEvent.keyDown(find("last"), { key: "Escape" });
    expect(document.activeElement).toBe(filter);
  });

  it("goes back to the comment being written, with its text, from a file that was folded", async () => {
    fireEvent.click(within(await article("b-viewed.txt")).getByRole("checkbox"));
    fireEvent.keyDown(find("viewed"), { key: "Escape" });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "c" });
    const comment = screen.getByRole("textbox", { name: "Comment on src/b-viewed.txt line 1" });
    fireEvent.change(comment, { target: { value: "Half a thought" } });
    const field = find("e-last");
    fireEvent.change(field, { target: { value: "the last" } });
    expect(at()).toEqual([["src/e-last.txt", "the last"]]);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(document.activeElement).toBe(comment);
    expect(screen.getByDisplayValue("Half a thought")).toBe(comment);
  });

  it("says when nothing matches", () => {
    find("no such words");
    expect(count()).toBe("No matches");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Next match/ }).disabled).toBe(true);
  });

  it("folds a viewed file again once find goes on", async () => {
    const viewed = await article("b-viewed.txt");
    fireEvent.click(within(viewed).getByRole("checkbox"));
    const field = find("viewed pallet");
    expect(viewed.querySelector(".kd-review-row")).not.toBeNull();
    fireEvent.change(field, { target: { value: "last" } });
    expect(viewed.querySelector(".kd-review-row")).toBeNull();
  });
});

it("leaves the review alone on ⌘↵ in the box, which sends it from elsewhere", async () => {
  const send = vi.fn();
  openSession(FILES, [], send);
  await article("e-last.txt");
  fireEvent.keyDown(find("pallet"), { key: "Enter", ctrlKey: true });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(await article("e-last.txt"), { key: "Enter", ctrlKey: true });
  expect(send).toHaveBeenCalled();
});

it("opened again, goes to the match nearest to where you are now", async () => {
  openSession(FILES);
  fireEvent.click(within(await article("b-viewed.txt")).getByRole("checkbox"));
  const field = find("pallet");
  fireEvent.keyDown(field, { key: "Escape" });
  expect(document.activeElement?.closest("article")?.dataset.path).toBe("src/a-first.txt");
  const row = (await article("a-first.txt")).querySelectorAll(".kd-diff-code")[1];
  window.getSelection()?.collapse(row?.firstChild ?? null, 0);
  pressFind();
  expect(count()).toBe("2 of 4");
  expect(at()).toEqual([["src/b-viewed.txt", "Pallet"]]);
});

it("starts at a removed line in sight", async () => {
  const lines = ["one crate", "two crates"].map((text, i): DiffLine => ({ kind: "del", text, old: i + 1 }));
  const hunk = { oldStart: 1, oldLines: 2, newStart: 0, newLines: 0, section: "", lines };
  openSession([file("src/a-gone.txt", [], { status: "deleted", hunks: [hunk] }), file("src/b.txt", ["a crate"])]);
  const gone = await article("a-gone.txt");
  // jsdom lays nothing out: everything from the second line on is below the pane's top.
  const second = gone.querySelectorAll(".kd-review-row")[1];
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const inFile = this === gone || this === second;
    return new DOMRect(0, 0, 10, inFile || this.closest("article") !== gone ? 10 : 0);
  });
  find("crate");
  vi.restoreAllMocks();
  expect(count()).toBe("2 of 3");
});

it("leaves an open menu its Esc", async () => {
  openSession(FILES);
  await article("e-last.txt");
  find("pallet");
  const diffs = screen.getByRole("region", { name: "Diffs" });
  diffs.focus();
  const menu = document.body.appendChild(document.createElement("div"));
  menu.setAttribute("role", "menu");
  fireEvent.keyDown(diffs, { key: "Escape" });
  expect(box()).not.toBeNull();
  menu.remove();
  fireEvent.keyDown(diffs, { key: "Escape" });
  expect(box()).toBeNull();
});

describe("a closed gap", () => {
  const lines = ["// a hidden pallet", "one", "two"];
  const changed = file("src/changed.txt", [], {
    status: "modified",
    hunks: [
      {
        ...{ oldStart: 2, oldLines: 1, newStart: 2, newLines: 2, section: "" },
        lines: [
          { kind: "context", text: "one", old: 2, new: 2 },
          { kind: "add", text: "two", new: 3 },
        ],
      },
    ],
  });

  it("isn't searched, which the box says, until it is opened", async () => {
    openSession([changed], lines);
    await article("changed.txt");
    find("pallet");
    expect(count()).toBe("No matches");
    const note = "Unchanged lines that are hidden aren't searched.";
    expect(screen.getByText(note)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show 1 unchanged line" }));
    await waitFor(() => expect(count()).toBe("1 of 1"));
    fireEvent.click(screen.getByRole("button", { name: "Show the rest of the file" }));
    await waitFor(() => expect(screen.queryByText(note)).toBeNull());
  });
});
