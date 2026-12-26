// @vitest-environment jsdom
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudRow } from "../../../src/main/cloud/cloud-sessions.js";
import { CloudReview } from "../../../src/renderer/cloud/CloudReview.js";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { FileList } from "../../../src/renderer/review/FileList.js";
import { foundInFolder, foundInName, kept } from "../../../src/renderer/review/filter.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { focusedFile } from "../../helpers/code-lines.js";
import { openFiles } from "../../helpers/open-files.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path, hunks: [] },
});
const API = "server/src/Orchard.Api";
const files = [
  `${API}/Common/Clock.cs`,
  `${API}/Common/PalletLabelV2.cs`,
  `${API}/Features/Harvests/HarvestMapper.cs`,
  `${API}/Features/Harvests/UpdateHarvestParametersEndpoint.cs`,
  "server/src/Orchard.Domain/Harvest/CrateAllocator.cs",
  "web/src/features/harvests/useHarvests.tsx",
  "web/package-lock.json",
].map(file);
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const names = (query: string) => kept(files, query).map((f) => nameOf(f.path));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the file list of a review without chapters (#1742)", () => {
  const refused = () => Promise.reject(new Error("not part of this test"));
  const session: CloudRow = {
    ...{ id: "cloud-csv", name: "CSV export", task: "Add a CSV export.", openedAt: 1, folder: "/work/shop" },
    ...{ repository: "acme/shop-web", branch: "claude/csv-export", from: "main" },
    pushed: { sha: "9a40c57", subject: "Test it", at: 2, ahead: null },
    ...{ pull: null, home: null, readAt: 3, failed: null, unread: null },
  };
  const diff = () => Promise.resolve(files);
  const onChat = vi.fn();
  const reviews = {
    session: (
      <ReviewView
        newer={() => Promise.resolve(0)}
        {...{ diff, lines: refused, revert: refused, open: refused, reviewed: refused, send: () => undefined }}
        {...{ sessionId: "1", link: "kept", onChat }}
        mac
      />
    ),
    cloud: <CloudReview session={session} diff={diff} lines={refused} onBack={() => undefined} mac />,
  };
  const nav = () => screen.queryByRole("navigation", { name: "Changed files" });
  const filterBox = () => screen.getByRole("searchbox", { name: "Filter files" });
  const show = async (kind: keyof typeof reviews) => {
    render(reviews[kind]);
    await screen.findByRole("region", { name: "Diffs" });
    return screen.getByRole("region", { name: kind === "session" ? "Review changes" : "Review the branch" });
  };
  const kinds = ["session", "cloud"] as const;

  it.each(kinds)("hides and shows it with ⌘B, and / brings it back for its filter: %s", async (kind) => {
    const review = await show(kind);
    expect(nav()).not.toBeNull();
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    expect(nav()).toBeNull();
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    expect(nav()).not.toBeNull();
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    fireEvent.keyDown(review, { key: "/" });
    expect(document.activeElement).toBe(filterBox());
    // In the box they are text.
    expect(fireEvent.keyDown(filterBox(), { key: "/" })).toBe(true);
    fireEvent.keyDown(filterBox(), { key: "b", metaKey: true });
    expect(nav()).not.toBeNull();
  });

  it.each(kinds)("leaves keys with a modifier alone: %s", async (kind) => {
    const review = await show(kind);
    for (const chord of [
      { key: "/", metaKey: true },
      { key: "v", ctrlKey: true },
      { key: "V", shiftKey: true },
      { key: "j", altKey: true },
      { key: "]", metaKey: true },
      { key: "B", metaKey: true, shiftKey: true },
    ])
      expect(fireEvent.keyDown(review, chord), JSON.stringify(chord)).toBe(true);
    expect(document.activeElement).not.toBe(filterBox());
    expect(screen.getByText("0 of 6 viewed")).toBeTruthy();
  });

  it.each(kinds)("opens it over the diffs in a narrow window, until a file is picked or Esc: %s", async (kind) => {
    vi.stubGlobal("matchMedia", windowOf(true));
    const review = await show(kind);
    expect(nav()).toBeNull();
    expect(screen.getByText("0 of 6 files viewed")).toBeTruthy();
    const over = () => screen.queryByRole("region", { name: "Pick a file" });
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(over()?.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(over()).toBeNull();
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    expect(over()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^CrateAllocator/ }));
    expect(over()).toBeNull();
    expect(focusedFile()).toMatch(/CrateAllocator\.cs$/);
    fireEvent.keyDown(review, { key: "/" });
    expect(document.activeElement).toBe(filterBox());
  });

  it.each(kinds)("picks Unified or Split in the header: %s", async (kind) => {
    const review = await show(kind);
    const header = review.querySelector("header") as HTMLElement;
    const split = within(header).getByRole("button", { name: "Split" });
    expect(split.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(split);
    expect(split.getAttribute("aria-pressed")).toBe("true");
  });

  it("goes to the chat on ⌘L wherever the focus is, and not while the chat already shows", async () => {
    const { rerender } = render(reviews.session);
    fireEvent.keyDown(document.body, { key: "l", metaKey: true });
    expect(onChat).toHaveBeenCalledOnce();
    rerender(cloneElement(reviews.session, { shown: false }));
    fireEvent.keyDown(document.body, { key: "l", metaKey: true });
    expect(onChat).toHaveBeenCalledOnce();
  });
});

describe("what the filter finds", () => {
  it("keeps a file for its name, or for a whole run in its folders, and not for letters strewn over its path", () => {
    expect(names("harv")).toEqual([
      ...["HarvestMapper.cs", "UpdateHarvestParametersEndpoint.cs", "CrateAllocator.cs", "useHarvests.tsx"],
    ]);
    expect(names("uhp")).toEqual(["UpdateHarvestParametersEndpoint.cs"]);
    expect(names("features/harv")).toHaveLength(3);
    // A path, or the end of one, finds its file.
    expect(names(files[0]?.path ?? "")).toEqual(["Clock.cs"]);
    expect(names("common/clock")).toEqual(["Clock.cs"]);
    // A run counts from the middle of a word too.
    expect(names("lock")).toEqual(["Clock.cs", "package-lock.json"]);
    expect(names("zzzz")).toEqual([]);
  });

  it("says where the letters are: a run where there is one, else the starts of words", () => {
    const at = (query: string, name: string) => [...(foundInName(query, `src/${name}`) ?? [])];
    expect(at("harv", "ListHarvests.cs")).toEqual([4, 5, 6, 7]);
    expect(at("uhp", "UpdateHarvestParameters.cs")).toEqual([0, 6, 13]);
    expect(at("vest", "useHarvests.tsx")).toEqual([6, 7, 8, 9]);
    expect(at("src/pay", "pay.ts")).toEqual([0, 1, 2]);
    expect(foundInName("src", "src/pay.ts")).toBeNull();
  });

  it("marks a folder's own name, also where the run starts in the folder over it or stood there before", () => {
    const at = (query: string, path: string, name: string) => [...foundInFolder(query, { path, name, inside: [] })];
    expect(at("harv", "server/Api/Harvests/", "Api/Harvests")).toEqual([4, 5, 6, 7]);
    expect(at("server/a", "server/Api/", "Api")).toEqual([0]);
    expect(at("web", "web/web-kit/", "web-kit")).toEqual([0, 1, 2]);
    expect(at("server", "server/Api/", "Api")).toEqual([]);
    expect(at("api/", "server/Api/", "Api")).toEqual([0, 1, 2]);
    expect(at("", "server/Api/", "Api")).toEqual([]);
  });
});

const list = () => screen.getByRole("navigation", { name: "Changed files" });
const box = () => within(list()).getByRole<HTMLInputElement>("searchbox", { name: "Filter files" });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const shown = () =>
  within(list())
    .queryAllByRole("checkbox", { name: /^Viewed / })
    .map((el) => nameOf(el.getAttribute("aria-label") ?? ""));
const marked = () => [...list().querySelectorAll(".kd-found")].map((el) => el.textContent);
const count = () => list().querySelector(".kd-tree-count")?.textContent;

describe("a session's filter", () => {
  const open = (isViewed: (f: FileDiff) => boolean = () => false) => {
    const onPick = vi.fn();
    render(
      <FileList
        {...{
          files,
          isViewed,
          onPick,
          isChanged: () => false,
          onToggleViewed: () => undefined,
          onMarkAll: () => undefined,
        }}
        comments={new Map()}
        here={undefined}
        onOpen={() => Promise.resolve()}
        filter={{ current: null }}
      />,
    );
    return onPick;
  };

  it("counts what it keeps and marks the letters, in names and folders", () => {
    open();
    expect(count()).toBe("");
    type("harv");
    expect(count()).toBe("4 of 6");
    expect(shown()).toHaveLength(4);
    expect(marked()).toEqual(["Harv", "Harv", "Harv", "Harv", "harv", "Harv"]);
    type("uhp");
    expect(marked()).toEqual(["U", "H", "P"]);
    // Over the place where a long name is cut, each part has its own letters.
    type("endpoint");
    expect(marked()).toEqual(["En", "dpoint"]);
    // Spaces alone are nothing to look for.
    type("  ");
    expect([count(), marked()]).toEqual(["", []]);
  });

  it("opens every row over a match, also the generated files', and leaves your folds alone", () => {
    open();
    fireEvent.click(within(list()).getByRole("button", { name: "server/src" }));
    expect(shown()).toEqual(["useHarvests.tsx"]);
    type("lock");
    expect(shown()).toEqual(["Clock.cs", "package-lock.json"]);
    fireEvent.click(within(list()).getByRole("button", { name: "web" }));
    type("");
    expect(shown()).toEqual(["useHarvests.tsx"]);
  });

  it("goes into the list with ↓ and to the first match with ↵", () => {
    const onPick = open();
    type("harv");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onPick.mock.calls).toEqual([[files[2]]]);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(document.activeElement?.getAttribute("aria-description")).toContain(files[2]?.path);
    // Every row stays open here, so ← only goes out, and out again.
    const levels = () => Number(document.activeElement?.getAttribute("aria-level"));
    const deep = levels();
    for (const less of [1, 2]) {
      fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
      expect(levels()).toBe(deep - less);
    }
  });

  it("says so when nothing matches, and Clear filter brings the files and the focus back", () => {
    open();
    type("zzzz");
    expect(count()).toBe("0 of 6");
    expect(within(list()).getByText("No file matches “zzzz”.")).toBeTruthy();
    fireEvent.click(within(list()).getByRole("button", { name: /^Clear filter/ }));
    expect(box().value).toBe("");
    expect(document.activeElement).toBe(box());
    expect(shown()).toHaveLength(6);
    type("zzzz");
    fireEvent.keyDown(within(list()).getByRole("button", { name: /^Clear filter/ }), { key: "Escape" });
    expect(box().value).toBe("");
  });

  it("says the matches are viewed, not that there are none, when Hide viewed hides them all", () => {
    open((f) => f.path.endsWith("Clock.cs"));
    fireEvent.click(within(list()).getByRole("button", { name: "Hide viewed" }));
    type("clock");
    expect(count()).toBe("1 of 6");
    expect(within(list()).getByText("Every match is viewed.")).toBeTruthy();
    expect(within(list()).queryByText(/No file matches/)).toBeNull();
  });
});

describe("a pull request's filter", () => {
  const pull: InboxPull = {
    ...{ organization: "contoso", project: "Orchard", projectId: "p", repositoryId: "r", repository: "orchard" },
    ...{ id: 7, title: "Book a cool room", author: { id: "anna", name: "Anna Lind" }, source: "rooms", target: "main" },
    ...{ created: "2026-12-22T10:00:00Z", draft: false, head: "abc", conflicts: false, reviewers: [], tags: [] },
    ...{ me: "me", askedAs: "me", toWorkThrough: null, group: "waiting", url: "https://dev.azure.com/contoso" },
    stats: { files: files.length, added: 7, removed: 0 },
    checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    about: { description: "", workItems: [], titlesError: null },
    firstRead: {
      state: "read",
      read: {
        ...{ summary: "", comments: [], signals: null, walk: null },
        order: files.map((f) => ({ path: f.path, why: "" })),
        chapters: [
          { title: "Clocks", story: "", note: "", minutes: 1, paths: files.slice(0, 2).map((f) => f.path) },
          { title: "Harvests", story: "", note: "", minutes: 2, paths: files.slice(2, 6).map((f) => f.path) },
        ],
      },
    },
  };
  let id = 100;
  const open = async (diff = files) => {
    const onBack = vi.fn();
    render(
      <PullReview
        pull={{ ...pull, id: ++id }}
        now={Date.parse("2026-12-22T12:00:00Z")}
        syncedAt="2026-12-22T12:00:00Z"
        diff={() => Promise.resolve(diff)}
        iterations={() => Promise.resolve([])}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={() => Promise.resolve([])}
        threads={() => Promise.resolve([])}
        post={() => Promise.reject(new Error("No post"))}
        onReviewing={() => undefined}
        readYours={undefined}
        onBack={onBack}
      />,
    );
    openFiles();
    await screen.findByRole("region", { name: "Diffs" });
    return { onBack, review: screen.getByRole("region", { name: `Review !${id}` }) };
  };
  /** Presses a key where the focus is. */
  const press = (key: string, more = {}) => fireEvent.keyDown(document.activeElement as Element, { key, ...more });

  it("takes / for the filter, looks in every chapter, and goes to the first match", async () => {
    await open();
    expect(within(list()).getByText("/")).toBeTruthy();
    // A Swedish keyboard types / with ⇧.
    press("/", { shiftKey: true });
    expect(document.activeElement).toBe(box());
    type("lock");
    expect(count()).toBe("1 of 6");
    expect(shown()).toEqual(["Clock.cs", "package-lock.json"]);
    type("harv");
    // The first chapter is the open one, and what was found is in the second.
    fireEvent.click(within(list()).getByRole("button", { name: /2 · Harvests/ }));
    expect(shown()).toHaveLength(4);
    type("");
    expect(shown()).toEqual(["Clock.cs", "PalletLabelV2.cs"]);
    type("harv");
    press("Enter");
    expect(focusedFile()).toBe(files[2]?.path);
    // The diffs went to it, so its chapter is the open one now.
    type("");
    expect(shown()).toContain("HarvestMapper.cs");
    expect(shown()).not.toContain("Clock.cs");
  });

  it("clears with Esc, and neither Esc nor a letter in it reaches the review", async () => {
    const { onBack } = await open();
    press("/");
    type("v");
    press("v");
    expect(within(list()).getByText(/^0 of 6 viewed/)).toBeTruthy();
    press("Escape");
    expect(box().value).toBe("");
    expect(document.activeElement).toBe(box());
    press("Escape");
    expect(onBack).not.toHaveBeenCalled();
  });

  it("brings the list back for / while ⌘B or zen mode hides it, and leaves / alone in the other tabs", async () => {
    const { review } = await open();
    type("harv");
    press("b", { metaKey: true });
    expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
    fireEvent.keyDown(review, { key: "/" });
    expect(document.activeElement).toBe(box());
    expect([box().value, count()]).toEqual(["harv", "4 of 6"]);
    review.focus();
    press("Z", { shiftKey: true });
    expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
    press("/");
    expect(document.activeElement).toBe(box());
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    review.focus();
    expect(press("/")).toBe(true);
    expect(document.activeElement).toBe(review);
  });

  it("opens the list over the diffs in a narrow review", async () => {
    vi.stubGlobal("matchMedia", windowOf(true));
    const { review } = await open();
    expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
    fireEvent.keyDown(review, { key: "/" });
    expect(document.activeElement).toBe(box());
    type("harv");
    press("Escape");
    // The panel stays for the filter's own Esc.
    expect(box().value).toBe("");
  });

  it("stays, with its text and the focus, when the review turns narrow around it", async () => {
    let width = 1200;
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => width);
    const resized = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly told: () => void) {}
        observe = () => resized.add(this.told);
        unobserve = () => undefined;
        disconnect = () => resized.delete(this.told);
      },
    );
    await open();
    press("/");
    type("harv");
    width = 600;
    act(() => {
      for (const told of resized) told();
    });
    expect(screen.getByRole("region", { name: "Pick a file" }).contains(box())).toBe(true);
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe("harv");
  });
});
