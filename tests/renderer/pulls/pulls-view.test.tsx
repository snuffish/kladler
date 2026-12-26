// @vitest-environment jsdom

import type {
  Definitions,
  FoundFile,
  Inbox,
  InboxPull,
  PostOutcome,
  PullIteration,
  PullThread,
  Remark,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { pointAt } from "../../../src/renderer/code/code-field.js";
import { pullsCount, pullsStatus, pullsWords } from "../../../src/renderer/pulls/count.js";
import { GoTo } from "../../../src/renderer/pulls/GoTo.js";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { sourceOf } from "../../../src/renderer/pulls/PullsView.js";
import { CodeLooks } from "../../../src/renderer/review/code-look.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import { codeLookOf, DEFAULT_SETTINGS } from "../../../src/shared/settings.js";
import {
  BOX,
  clickInLine,
  codeLine,
  commentOnLine,
  cursorLine,
  focusedFile,
  selectLines,
} from "../../helpers/code-lines.js";
import { findWord } from "../../helpers/find.js";
import { openFiles } from "../../helpers/open-files.js";
import { PullsView } from "../../helpers/pulls-view.js";
import { windowAt, windowOf } from "../../helpers/setup-ui-sdk.js";

// As the window does for every view.
beforeAll(keepFocus);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const NOW = Date.parse("2026-12-16T12:00:00Z");

const pull = (id: number, group: InboxPull["group"], over: Partial<InboxPull> = {}): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id,
  title: `Change ${id}`,
  author: { id: "anna", name: "Anna Lind" },
  created: "2026-12-16T10:00:00Z",
  draft: false,
  source: `feature/${id}`,
  target: "main",
  head: "abc",
  conflicts: false,
  reviewers: [
    { id: "me", name: "Sam K", vote: 0, required: true },
    { id: "jonas", name: "Jonas B", vote: 5, required: false },
  ],
  stats: { files: 9, added: 312, removed: 48 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 1, required: 2 }, list: [] },
  url: `https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/${id}`,
  me: "me",
  askedAs: "me",
  group,
  firstRead: null,
  toWorkThrough: null,
  ...over,
});

const synced = (pulls: InboxPull[], more: Partial<Extract<Inbox, { state: "synced" }>> = {}): Inbox => ({
  state: "synced",
  at: "2026-12-16T11:58:00Z",
  pulls,
  failures: [],
  error: null,
  ...more,
});

/** Read this chapter, in the context rail, which starts hidden here. */
const readChapter = () => {
  fireEvent.keyDown(screen.getByRole("region", { name: "Diffs" }), { key: "\\", metaKey: true });
  fireEvent.click(screen.getByRole("button", { name: "Read this chapter" }));
};

const noDiff = () => Promise.resolve([]);
const noLines = () => Promise.resolve([]);
const noIterations = () => Promise.resolve([]);
const noThreads = () => Promise.resolve([]);
const noPost = () => Promise.reject(new Error("Post isn't part of this test"));
const noMerge = () => Promise.reject(new Error("Merging isn't part of this test"));
const nope = () => Promise.reject(new Error("Your own PR's actions aren't part of this test"));
const noYours = {
  fix: nope,
  reply: nope,
  fixState: nope,
  push: nope,
  bringIn: nope,
  askReReview: nope,
  suggest: nope,
  ringOf: () => null,
  seen: () => Promise.resolve(),
  read: () => Promise.resolve(),
  onOpenSession: () => undefined,
};

const thread = (
  id: number,
  path: string | null,
  line: number | null,
  text: string,
  over: Partial<PullThread> = {},
): PullThread => ({
  id,
  status: "active",
  path,
  line,
  removed: false,
  iteration: null,
  comments: [{ id: 1, author: "Anna Lind", text, published: "2026-12-16T10:00:00Z" }],
  ...over,
});

const view = (inbox: Inbox, onSignIn = vi.fn(), onTogether = vi.fn(), diff: () => Promise<FileDiff[]> = noDiff) => {
  const onSyncNow = vi.fn();
  render(
    <PullsView
      merge={noMerge}
      onMergeFailed={() => undefined}
      startStep={() => undefined}
      starting={[]}
      onReviewing={() => undefined}
      inbox={inbox}
      now={NOW}
      onSignIn={onSignIn}
      onSyncNow={onSyncNow}
      diff={diff}
      iterations={noIterations}
      yours={noYours}
      pushRead={() => Promise.reject(new Error("No read"))}
      lines={noLines}
      threads={noThreads}
      post={noPost}
      onTogether={onTogether}
    />,
  );
  return { onSignIn, onSyncNow };
};

/** What the row with this title shows while it is open. */
const bodyOf = (title: string) =>
  within(screen.getByRole("button", { name: title }).closest("li")?.querySelector(".kd-list-body") as HTMLElement);

const changed: FileDiff = {
  path: "src/pay.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b2",
  hunks: [
    {
      oldStart: 3,
      oldLines: 1,
      newStart: 3,
      newLines: 1,
      section: "",
      lines: [
        { kind: "del", old: 3, text: "pay(card)" },
        { kind: "add", new: 3, text: "retry(() => pay(card))" },
      ],
    },
  ],
};

describe("the pull request inbox", () => {
  const props = () => ({
    inbox: synced([pull(1, "waiting"), pull(2, "waiting"), pull(3, "yours", { toWorkThrough: 0 })]),
    onReviewing: () => undefined,
    now: NOW,
    onSignIn: vi.fn(),
    onSyncNow: vi.fn(),
    diff: () => Promise.resolve([changed]),
    iterations: noIterations,
    yours: noYours,
    pushRead: () => Promise.reject(new Error("No read")),
    lines: noLines,
    threads: noThreads,
    post: noPost,
    merge: noMerge,
    onMergeFailed: () => undefined,
    startStep: () => undefined,
    starting: [],
  });

  it("says on each row who wrote it, why it stands there, and how long it takes with what Claude found", () => {
    const signals = { minutes: 28, likelyBugs: 2, testsAdded: true };
    const read = { summary: "", order: [], comments: [], signals, chapters: null, walk: null };
    view(
      synced([
        pull(1, "waiting", { firstRead: { state: "read", read } }),
        pull(2, "waiting", { firstRead: { state: "failed", error: "The clone took too long" } }),
        pull(3, "yours", { conflicts: true }),
        pull(4, "waiting", { firstRead: { state: "reading" } }),
      ]),
    );
    const said = (name: string) => {
      const ids = screen.getByRole("button", { name }).getAttribute("aria-describedby")?.split(" ") ?? [];
      return ids.map((id) => document.getElementById(id)?.textContent);
    };
    const { author, stats } = pull(1, "waiting");
    expect(said("Change 1")).toEqual(["!1", `by ${author.name} Only your vote is missing`, "2 likely bugs, 28 min"]);
    expect(said("Change 2")).toEqual(["!2", `by ${author.name} Only your vote is missing`, "couldn't read"]);
    expect(said("Change 3")).toEqual(["!3", "Conflicts with main", ""]);
    const changed = "error" in stats ? "" : `${stats.files} files, +${stats.added} −${stats.removed}`;
    expect(screen.getByTitle(`Claude found: 2 likely bugs. ${changed}`)).toBeTruthy();
    expect(screen.getByTitle(`Claude couldn't read this push: The clone took too long. ${changed}`)).toBeTruthy();
    expect(screen.getByTitle(`Claude is reading it. ${changed}`)).toBeTruthy();
    // The picture has a tooltip of its own, and picks the row as the rest of it does.
    const last = screen.getByRole("button", { name: "Change 4" });
    fireEvent.click(within(last.closest("li") as HTMLElement).getByTitle(author.name));
    expect(document.activeElement).toBe(last);
  });

  it("marks a draft that builds on the one above it, which has no reason to say so", () => {
    const draft = (id: number, source: string, target: string) => pull(id, "yours", { draft: true, source, target });
    view(synced([draft(1, "feature/a", "main"), draft(2, "feature/b", "feature/a")]));
    const elbow = (name: string) =>
      screen.getByRole("button", { name }).closest("li")?.querySelector(".kd-pull-elbow") ?? null;
    expect([elbow("Change 1"), elbow("Change 2") !== null]).toEqual([null, true]);
  });

  it("folds what needs nothing from you under Later, and nothing in a wide window", () => {
    view(synced(long()));
    const later = within(screen.getByRole("region", { name: "Later" }));
    expect(later.getByRole("button", { name: "4 waiting for others" })).toBeTruthy();
    cleanup();
    vi.stubGlobal("matchMedia", windowAt(1800));
    onTestFinished(() => void vi.unstubAllGlobals());
    view(synced(long()));
    expect(screen.queryByRole("region", { name: "Later" })).toBeNull();
    expect(screen.getByRole("region", { name: "Waiting for others, 4" })).toBeTruthy();
  });

  it("opens on the row picked last, whose review Start review asks for", () => {
    const onOpen = vi.fn();
    render(<PullsView {...props()} onOpen={onOpen} at={{ row: "contoso/2" }} />);
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: 2 }), { asReviewer: true, thread: null });
  });

  it("offers what was pushed since your review, or the whole pull request", async () => {
    const onOpen = vi.fn();
    const inbox = synced([pull(1, "updated", { viewed: { seen: 1, files: 3 } }), pull(2, "waiting")]);
    render(<PullsView {...props()} inbox={inbox} onOpen={onOpen} />);
    const buttons = () =>
      bodyOf("Change 1")
        .getAllByRole("button")
        .map((b) => [b.textContent, b.dataset.variant]);
    expect(buttons()).toEqual([
      ["Review what's new↵", "primary"],
      ["Whole pull requestA", "secondary"],
    ]);
    const asked = (id: number, part?: string) =>
      expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id }), {
        asReviewer: true,
        thread: null,
        ...(part && { part }),
      });
    const row = screen.getByRole("button", { name: "Change 1" });
    fireEvent.keyDown(row, { key: "Enter" });
    asked(1, "new");
    fireEvent.keyDown(row, { key: "a" });
    asked(1, "whole");
    fireEvent.click(screen.getByRole("button", { name: /^Whole pull request/ }));
    asked(1, "whole");
    fireEvent.contextMenu(row);
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Review what's new/ }));
    asked(1, "new");
    // A means nothing where you haven't reviewed.
    const calls = onOpen.mock.calls.length;
    const other = screen.getByRole("button", { name: "Change 2" });
    fireEvent.click(other);
    fireEvent.keyDown(other, { key: "a" });
    expect(onOpen).toHaveBeenCalledTimes(calls);
    fireEvent.keyDown(other, { key: "Enter" });
    asked(2);
  });

  it("opens a review on Overview, with the focus there so its keys work at once", async () => {
    view(synced([pull(1, "waiting")]));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Overview");
    expect(screen.getByRole("region", { name: "Overview tab" }).contains(document.activeElement)).toBe(true);
  });

  it("shows only the pushes since your review in Files, or the whole pull request on Overview", async () => {
    const push = (id: number, reviewed: boolean) => ({
      id,
      author: "Anna L.",
      created: "2026-12-16T11:00:00Z",
      head: `c${id}`,
      commits: [],
      files: 1,
      paths: ["src/pay.ts"],
      reviewed,
    });
    const diff = vi.fn((_: unknown, _range?: { from: number; to: number }) => Promise.resolve([changed]));
    const iterations = async () => [push(1, false), push(2, true), push(3, false), push(4, false)];
    const inbox = synced([pull(1, "updated")]);
    render(<PullsView {...props()} inbox={inbox} diff={diff} iterations={iterations} />);
    fireEvent.click(screen.getByRole("button", { name: /^Review what's new/ }));
    // Files from the start, not Overview until the pushes are read.
    expect(screen.getByRole("tab", { selected: true }).textContent).toMatch(/^Files/);
    const walk = () => screen.findByRole("navigation", { name: "Changed files" });
    await waitFor(async () => expect((await walk()).textContent).toContain("Iteration 2 → 4"));
    expect(diff).toHaveBeenLastCalledWith(expect.anything(), { from: 2, to: 4 });
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), { key: "Escape" });
    fireEvent.click(await screen.findByRole("button", { name: /^Whole pull request/ }));
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Overview");
    fireEvent.click(await screen.findByRole("tab", { name: "Files · 1" }));
    expect((await walk()).textContent).not.toContain("Iteration");
    await waitFor(() => expect(diff.mock.lastCall?.length).toBe(1));
  });

  it.each([
    [
      "can't be read",
      () => Promise.reject(new Error("HTTP 500")),
      "Couldn't find what's new since your review: HTTP 500",
    ],
    ["don't say which you reviewed", noIterations, "Couldn't find the push you reviewed, so this is every change."],
  ])("says so when the pushes %s, and shows every change", async (_what, iterations, says) => {
    render(<PullsView {...props()} inbox={synced([pull(1, "updated")])} iterations={iterations} />);
    fireEvent.click(screen.getByRole("button", { name: /^Review what's new/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(says);
    expect(await screen.findByRole("article", { name: "src/pay.ts" })).toBeTruthy();
  });

  it.each([
    ["waiting", "Go on reviewing"],
    ["reviewed", "Start review"],
  ] as const)("goes on with a review you started, until you have voted (%s)", (group, name) => {
    const reviewers = [{ id: "me", name: "Sam K", vote: group === "reviewed" ? 10 : 0, required: true }] as const;
    view(synced([pull(1, group, { viewed: { seen: 3, files: 3 }, reviewers: [...reviewers] })]));
    if (group === "reviewed") fireEvent.click(screen.getByRole("button", { name: "Change 1" }));
    expect(screen.getByRole("button", { name: new RegExp(`^${name}`) })).toBeTruthy();
  });

  it("groups the pull requests by what to do next, with the reason on each row, and counts them the same way", () => {
    const me = { author: { id: "me", name: "Sam K" }, askedAs: null };
    const inbox = synced([
      pull(4, "yours", { ...me, conflicts: true }),
      pull(5, "yours", { ...me, draft: true }),
      pull(1, "waiting", { created: "2026-12-13T10:00:00Z", reviewers: [] }),
      pull(3, "reviewed", { reviewers: [{ id: "me", name: "Sam K", vote: 10, required: true }] }),
      pull(2, "updated"),
      pull(6, "yours", {
        ...me,
        toWorkThrough: 0,
        reviewers: [{ id: "jonas", name: "Jonas B", vote: 10, required: false }],
      }),
    ]);
    view(inbox);
    const groups = () =>
      screen
        .getAllByRole("region")
        .filter((r) => r.closest(".kd-pulls-main"))
        .map((g) => g.querySelector("h2")?.textContent);
    const all = [
      "Review now, 2",
      "Yours, needs you, 1",
      "Yours, ready to merge, 1",
      "Waiting for others, 1",
      "Your drafts, 1",
    ];
    expect(groups()).toEqual(all);
    const rows = [...screen.getByRole("region", { name: "Review now, 2" }).querySelectorAll(".kd-list-row")];
    expect(rows.map((li) => li.querySelector(".kd-pull-why")?.textContent)).toEqual([
      "New push since your review",
      "Waited 3 days",
    ]);
    const reason = (text: string) => screen.getByText(text).getAttribute("data-tone");
    expect([reason("Conflicts with main"), reason("Approved, build passed"), reason("You approved")]).toEqual([
      "error",
      "success",
      null,
    ]);
    const drafts = within(screen.getByRole("region", { name: "Your drafts, 1" }));
    expect(drafts.getByRole("listitem").querySelector(".kd-pull-why")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Yours · 3" }));
    expect(groups()).toEqual(["Yours, needs you, 1", "Yours, ready to merge, 1", "Your drafts, 1"]);
    fireEvent.click(screen.getByRole("radio", { name: "To review · 2" }));
    expect(groups()).toEqual(["Review now, 2"]);
    fireEvent.click(screen.getByRole("radio", { name: "Everything" }));
    expect(groups()).toEqual(all);
    expect(screen.getByText("synced 2m ago")).toBeTruthy();
    cleanup();
    view(synced([], { at: "2026-12-16T11:59:40Z" }));
    expect(screen.getByText("synced just now")).toBeTruthy();
    // Two to review, one that conflicts and one to merge.
    expect(pullsCount(inbox)).toBe(4);
    expect(pullsCount({ state: "signed-out" })).toBe(0);
    expect(pullsStatus(inbox)).toBe("2 to review, 1 of yours needs you");
    expect(pullsStatus(synced([pull(1, "waiting")]))).toBe("1 to review");
    expect(pullsStatus({ state: "signed-out" })).toBeNull();
  });

  it("says when the last run's list is from, and that it is reading a new one until that fails", () => {
    const at = new Date(2026, 11, 15, 17, 42).toISOString();
    const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    view(synced([pull(1, "waiting")], { at, kept: true }));
    expect(screen.getByText(`from ${time} yesterday, reading now`)).toBeTruthy();
    cleanup();
    view(synced([pull(1, "waiting")], { at, kept: true, error: "getaddrinfo ENOTFOUND dev.azure.com" }));
    expect(screen.getByText(`from ${time} yesterday`)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Change 1/ })).toBeTruthy();
  });

  it("steps the tabs with ⇥ and ⇧⇥, wrapping, with the focus on the list or the view", () => {
    view(synced([pull(4, "yours", { author: { id: "me", name: "Sam K" } }), pull(1, "waiting")]));
    const tab = () => screen.getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true");
    const press = (shiftKey = false) => fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey });
    const named = (name: string) => screen.getByRole("radio", { name });
    act(() => screen.getByRole("button", { name: "Change 4" }).focus());
    press();
    expect(tab()).toBe(named("To review · 1"));
    // The row that had focus is gone; the first of this tab takes it, so the next Tab still steps.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 1" }));
    press();
    expect(tab()).toBe(named("Yours · 1"));
    press();
    expect(tab()).toBe(named("Everything"));
    press(true);
    expect(tab()).toBe(named("Yours · 1"));
    cleanup();
    // A tab with no pull request leaves the focus on the view and offers Show all in an EmptyState.
    view(synced([pull(1, "waiting")]));
    act(() => screen.getByRole("button", { name: "Change 1" }).focus());
    press(true);
    expect(screen.getByText("You have no pull request open.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Pull requests" }));
    press();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 1" }));
    press(true);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(tab()).toBe(named("Everything"));
  });

  it("shows GroupPanel for folded Later and batch rows instead of falling back to the first PR", () => {
    const prev = window.matchMedia;
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("min-width: 1040") || q.includes("min-width: 1280"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const onTogether = vi.fn();
    const bot = { author: { id: "bot", name: "Renovate" } };
    const update = (id: number) =>
      pull(id, "waiting", {
        ...bot,
        checks: {
          build: "passed",
          policies: { passed: 0, required: 1 },
          list: [{ id: "CI", name: "CI", about: "build", state: "passed", blocking: true }],
        },
      });
    try {
      view(synced([...long(), update(11), update(13)]), undefined, onTogether);
      const fold = screen.getByRole("button", { name: "2 dependency updates" });
      fireEvent.focus(fold);
      const panel = screen.getByRole("complementary", { name: "2 dependency updates" });
      expect(within(panel).getByText("Change 11")).toBeTruthy();
      expect(within(panel).getByText("Change 13")).toBeTruthy();
      expect(within(panel).queryByText("Change 1")).toBeNull();
      // Footer hides S on folded group rows.
      const foot = screen.getByText("all keys").closest("footer");
      expect(foot?.textContent).not.toContain("start with Claude");
      expect(foot?.textContent).toContain("unfold group");
      expect(within(panel).getByRole("button", { name: /^Unfold group/ })).toBeTruthy();
      fireEvent.keyDown(fold, { key: "Enter" });
      const batchLine = screen.getByRole("button", { name: "2 passed and can be reviewed in one go" });
      fireEvent.focus(batchLine);
      const batchPanel = screen.getByRole("complementary", { name: "2 passed and can be reviewed in one go" });
      fireEvent.click(within(batchPanel).getByRole("button", { name: /^Review 2 together/ }));
      expect(onTogether.mock.calls[0]?.[0].map((p: InboxPull) => p.id)).toEqual([11, 13]);
    } finally {
      vi.stubGlobal("matchMedia", prev);
    }
  });

  it("shows S in KeysFooter only where it starts Claude, and normalizes Azure DevOps ↗ link", () => {
    const prev = window.matchMedia;
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("min-width: 1040") || q.includes("min-width: 1280"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      const me = { author: { id: "me", name: "Sam K" } };
      view(
        synced([
          pull(1, "waiting"),
          pull(2, "yours", { ...me, conflicts: true }),
          pull(3, "yours", { ...me, draft: true }),
        ]),
      );
      const tabs = screen.getByRole("radiogroup", { name: "Show" }).parentElement;
      expect(tabs?.querySelector("kbd")?.textContent).toBe("⇥");
      const link = screen.getByRole("link", { name: "Azure DevOps ↗" });
      expect(link.querySelector("svg")).toBeNull();
      const foot = () => screen.getByText("all keys").closest("footer")?.textContent ?? "";
      expect(foot()).not.toContain("start with Claude");
      fireEvent.focus(screen.getByRole("button", { name: "Change 2" }));
      expect(foot()).toContain("start with Claude");
      // Your own draft has no next step for Claude.
      fireEvent.focus(screen.getByRole("button", { name: "Change 3" }));
      expect(foot()).not.toContain("start with Claude");
    } finally {
      vi.stubGlobal("matchMedia", prev);
    }
  });

  /** Seven that need nothing from you but one: enough for the rest to fold. */
  const long = () => [
    pull(1, "waiting"),
    ...[2, 3, 4, 5].map((id) => pull(id, "reviewed")),
    pull(6, "yours", { draft: true, created: "2026-12-04T10:00:00Z" }),
    pull(7, "updated"),
  ];

  it("puts the updates that passed under one line that reviews them, by key and by click", () => {
    const bot = { author: { id: "bot", name: "Renovate" } };
    const update = (id: number, build: "passed" | "failed" = "passed") =>
      pull(id, "waiting", {
        ...bot,
        checks: {
          build,
          policies: { passed: 0, required: 1 },
          list: [{ id: "CI", name: "CI", about: "build", state: build, blocking: true }],
        },
      });
    const onTogether = vi.fn();
    const pulls = [...long(), update(11), update(12, "failed"), update(13)];
    view(synced(pulls), undefined, onTogether);
    const fold = screen.getByRole("button", { name: "3 dependency updates" });
    expect(fold.closest("li")?.textContent).toContain("2 passed and can be reviewed in one go, 1 failed its build");
    fireEvent.click(fold);
    const line = screen.getByRole("button", { name: "2 passed and can be reviewed in one go" });
    expect(document.activeElement).toBe(line);
    const block = within(line.closest("li") as HTMLElement);
    expect(block.queryByRole("button", { name: "Change 12" })).toBeNull();
    fireEvent.keyDown(line, { key: "Enter" });
    fireEvent.click(block.getByRole("button", { name: /^Review 2 together/ }));
    expect(onTogether.mock.calls.map(([all]) => all.map((p: InboxPull) => p.id))).toEqual([
      [11, 13],
      [11, 13],
    ]);
    // Each still opens by itself.
    fireEvent.click(block.getByRole("button", { name: "Change 13" }));
    expect(block.getByRole("button", { name: "Change 13" }).getAttribute("aria-expanded")).toBe("true");
    act(() => line.focus());
    fireEvent.keyDown(line, { key: "h" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "3 dependency updates" }));
  });

  it("finds pull requests with /, also folded ones, and Esc brings the list back as it was", () => {
    view(synced([...long(), pull(8, "reviewed", { title: "Mask card data" })]));
    const row = (name: string) => screen.queryByRole("button", { name });
    const box = screen.getByRole<HTMLInputElement>("textbox", { name: "Find a pull request" });
    const type = (value: string) => fireEvent.change(box, { target: { value } });
    act(() => row("Change 7")?.focus());
    fireEvent.keyDown(row("Change 7") as Element, { key: "/" });
    expect(document.activeElement).toBe(box);
    expect(row("Mask card data")).toBeNull();
    type("CARD");
    expect(screen.getByRole("status").textContent).toBe("1 of 8 matches “CARD”It is Anna's.");
    expect(row("Mask card data")?.querySelector("mark")?.textContent).toBe("card");
    expect(row("Mask card data")?.getAttribute("aria-expanded")).toBe("false");
    expect(row("Change 7")).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.value).toBe("");
    expect(document.activeElement).toBe(row("Change 7"));
    expect(row("Change 7")?.getAttribute("aria-expanded")).toBe("true");
    expect(row("5 waiting for others")).toBeTruthy();
    // ⌘F goes there too, as in every view with a field of its own.
    fireEvent.keyDown(row("Change 7") as Element, { key: "f", ctrlKey: true });
    expect(document.activeElement).toBe(box);
    type("card");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.activeElement).toBe(row("Change 7"));
  });

  it("groups by person and leaves out what you choose in View, and keeps it for the next start", async () => {
    const click = (el: Element) => act(async () => void fireEvent.click(el));
    const press = (el: Element, key: string) => act(async () => void fireEvent.keyDown(el, { key }));
    const menu = () => screen.findByRole("menu", { name: "View" });
    const sara = { author: { id: "sara", name: "Sara K" }, repository: "shop-api", repositoryId: "r-shop-api" };
    const pulls = [...long(), pull(8, "waiting", sara), pull(9, "reviewed", sara)];
    const headings = () => screen.getAllByRole("heading", { name: /, \d+$/ }).map((h) => h.textContent);
    const row = (name: string) => screen.queryByRole("button", { name });
    view(synced(pulls));
    await press(row("Change 7") as Element, "v");
    await click(within(await menu()).getByRole("menuitemradio", { name: "Person" }));
    await click(screen.getByRole("menuitemcheckbox", { name: "Drafts" }));
    await press(await menu(), "Escape");
    expect(headings()).toEqual(["Anna, 6", "Sara, 2"]);
    // Nothing is folded, and only your draft is gone.
    expect(row("Change 9")).toBeTruthy();
    expect(row("Change 6")).toBeNull();
    cleanup();
    view(synced(pulls));
    expect(headings()).toEqual(["Anna, 6", "Sara, 2"]);
    await click(screen.getByRole("button", { name: "No drafts" }));
    // The chip is gone, and the list still takes the keys.
    expect(document.activeElement).toBe(row("Change 7"));
    expect(row("Change 6")).toBeTruthy();
    // ⌫ in the menu has everything back.
    await click(screen.getByRole("button", { name: /^Group by person/ }));
    await click(await screen.findByRole("menuitem", { name: /^Only one repository/ }));
    await click(await screen.findByRole("menuitem", { name: "shop-api" }));
    expect(row("Change 7")).toBeNull();
    expect(screen.getByRole("radio", { name: "To review · 1" })).toBeTruthy();
    await click(screen.getByRole("button", { name: /^Group by person/ }));
    await press(await menu(), "Backspace");
    await press(await menu(), "Escape");
    expect(headings()[0]).toBe("Review now, 3");
  });

  it("leaves the menu its own keys, and goes back to where you were after a search that moved", async () => {
    view(synced(long()));
    const box = screen.getByRole<HTMLInputElement>("textbox", { name: "Find a pull request" });
    const row = (name: string) => screen.queryByRole("button", { name });
    act(() => row("Change 1")?.focus());
    fireEvent.change(box, { target: { value: "change" } });
    for (let i = 0; i < 3; i++) fireEvent.keyDown(box, { key: "ArrowDown" });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Group by/ })));
    const menu = await screen.findByRole("menu", { name: "View" });
    await act(async () => void fireEvent.keyDown(menu, { key: "n" }));
    await act(async () => void fireEvent.keyDown(menu, { key: "Escape" }));
    expect(box.value).toBe("change");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.activeElement).toBe(row("Change 1"));
    expect(row("4 waiting for others")).toBeTruthy();
  });

  it("says so when the view leaves out everything, as when the one repository has none open now", () => {
    localStorage.setItem(
      "moonvane.pullView",
      JSON.stringify({ repository: { id: "contoso/r-old", name: "old-shop" } }),
    );
    view(synced([pull(1, "waiting"), pull(2, "waiting")]));
    expect(screen.getByRole("button", { name: "Only old-shop" })).toBeTruthy();
    expect(screen.getByText("The view leaves out every pull request here, 2 in all.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show them" }));
    expect(screen.getByRole("button", { name: "Change 1" })).toBeTruthy();
  });

  it("moves among what it found from the box, and ↵ opens the picked one", () => {
    view(synced(long()));
    const box = screen.getByRole("textbox", { name: "Find a pull request" });
    act(() => box.focus());
    fireEvent.change(box, { target: { value: "change" } });
    const picked = () => screen.getAllByRole("button").find((b) => b.getAttribute("aria-current"))?.textContent;
    expect(picked()).toBe("Change 7");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(picked()).toBe("Change 1");
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: "Enter" });
    const row = screen.getByRole("button", { name: "Change 1" });
    expect(document.activeElement).toBe(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    // From a row Esc clears it too, and N goes on among those found.
    fireEvent.change(box, { target: { value: "!7" } });
    fireEvent.keyDown(screen.getByRole("button", { name: "Change 7" }), { key: "n" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 7" }));
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says what it searched when nothing matches, and Clear brings the list back", () => {
    view(synced(long()));
    const box = screen.getByRole("textbox", { name: "Find a pull request" });
    fireEvent.change(box, { target: { value: "refund policy" } });
    expect(screen.getByText(/^No open pull request matches “refund policy”\. Titles, numbers, people/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /^To review/ }));
    expect(screen.getByText(/^No pull request under To review matches/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Clear/ }));
    expect(screen.getByRole("button", { name: "Change 1" })).toBeTruthy();
  });

  it("folds what needs nothing from you in a long list, and L, H and a click open and fold it", () => {
    view(synced(long()));
    const line = () => screen.getByRole("button", { name: "4 waiting for others" });
    expect(screen.queryByRole("button", { name: "Change 2" })).toBeNull();
    expect(line().closest("li")?.textContent).toContain("None of them is yours");
    expect(screen.getByRole("button", { name: "1 draft of yours" }).closest("li")?.textContent).toContain(
      "The oldest was opened 12d ago",
    );
    act(() => line().focus());
    fireEvent.keyDown(line(), { key: "l" });
    const second = screen.getByRole("button", { name: "Change 2" });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: "h" });
    expect(document.activeElement).toBe(line());
    fireEvent.click(line());
    fireEvent.click(screen.getByRole("button", { name: "Waiting for others, 4" }));
    expect(document.activeElement).toBe(line());
    // A group that needs you never folds.
    const first = screen.getByRole("button", { name: "Change 1" });
    act(() => first.focus());
    fireEvent.keyDown(first, { key: "h" });
    expect(document.activeElement).toBe(first);
    cleanup();
    // In a short list there is nothing to win.
    view(synced(long().slice(1)));
    expect(screen.getByRole("button", { name: "Change 2" })).toBeTruthy();
  });

  it("unfolds the group of the pull request that a review came back from", () => {
    render(<PullsView {...props()} inbox={synced(long())} at={{ row: "contoso/3" }} />);
    expect(screen.getByRole("button", { name: "Change 3" }).getAttribute("aria-current")).toBe("true");
  });

  it("keeps the group of the picked pull request open when a sync makes the list long or moves it there", async () => {
    const at = (pulls: InboxPull[]) => <PullsView {...props()} inbox={synced(pulls)} />;
    const shown = render(at(long().slice(1)));
    act(() => screen.getByRole("button", { name: "Change 3" }).focus());
    shown.rerender(at(long()));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 3" }));
    act(() => screen.getByRole("button", { name: "Change 1" }).focus());
    expect(screen.getByRole("button", { name: "Change 3" })).toBeTruthy();
    cleanup();
    const voted = render(at(long()));
    act(() => screen.getByRole("button", { name: "Change 1" }).focus());
    voted.rerender(at([pull(1, "reviewed"), ...long().slice(1)]));
    await Promise.resolve();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 1" }));
  });

  it("leaves ↵ to the folded group while one is picked, and picks a row from a cell with a tooltip", () => {
    view(synced(long()));
    const start = () => screen.getByRole("button", { name: /^Review what's new/ }).textContent;
    expect(start()).toBe("Review what's new↵");
    act(() => screen.getByRole("button", { name: "4 waiting for others" }).focus());
    expect(start()).toBe("Review what's new");
    const row = screen.getByRole("button", { name: "Change 1" });
    fireEvent.click(within(row.closest("li") as HTMLElement).getByTitle("Only your vote is missing"));
    expect(row.getAttribute("aria-current")).toBe("true");
    // Its keys act where the focus is.
    expect(document.activeElement).toBe(row);
  });

  it("goes to the next one to review with N, around the end and from Yours", () => {
    view(synced([pull(1, "waiting"), pull(2, "updated"), pull(3, "reviewed")]));
    const press = () => fireEvent.keyDown(document.activeElement as Element, { key: "n" });
    act(() => screen.getByRole("button", { name: "Change 3" }).focus());
    press();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 2" }));
    press();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 1" }));
    press();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 2" }));
    fireEvent.click(screen.getByRole("radio", { name: "Yours · 0" }));
    fireEvent.keyDown(screen.getByRole("region", { name: "Pull requests" }), { key: "n" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 2" }));
  });

  it("has the first one open, then the one clicked, with its reviewers' votes and a link to Azure DevOps", () => {
    view(synced([pull(1, "waiting"), pull(2, "waiting", { title: "Paginate users" })]));
    const first = screen.getByRole("button", { name: "Change 1" });
    const second = screen.getByRole("button", { name: "Paginate users" });
    expect([first, second].map((b) => b.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
    expect(
      bodyOf("Change 1")
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Jonas approved with suggestions, and you must still vote"]);
    // Pointing at a row leaves it; only the picked row is in the Tab order, so Tab can't pick the rest.
    fireEvent.mouseEnter(second);
    expect([first.tabIndex, second.tabIndex]).toEqual([0, -1]);
    fireEvent.click(second);
    expect([first, second].map((b) => b.getAttribute("aria-expanded"))).toEqual(["false", "true"]);
    expect([first.tabIndex, second.tabIndex]).toEqual([-1, 0]);
    expect(bodyOf("Paginate users").getByRole("link", { name: "Open in Azure DevOps" }).getAttribute("href")).toBe(
      "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/2",
    );
    fireEvent.click(second);
    expect(second.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".kd-list-body")).toBeNull();
  });

  it("leaves open what is open while J/K move, and opens and closes the picked row with L and H", () => {
    view(synced([pull(1, "waiting"), pull(2, "waiting"), pull(3, "reviewed")]));
    const row = (id: number) => screen.getByRole("button", { name: `Change ${id}` });
    const opened = () => [1, 2, 3].filter((id) => row(id).getAttribute("aria-expanded") === "true");
    const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
    // The window's J/K focus the next row, as Window's listKey does.
    act(() => row(2).focus());
    expect([row(2).getAttribute("aria-current"), opened()]).toEqual(["true", [1]]);
    press("l");
    expect(opened()).toEqual([2]);
    press("h");
    expect([opened(), document.activeElement]).toEqual([[], row(2)]);
    // Nothing is open now, so H folds the group where it can.
    act(() => row(3).focus());
    press("l");
    press("h");
    expect(opened()).toEqual([]);
    press("h");
    expect(screen.getByRole("button", { name: "1 waiting for others" })).toBe(document.activeElement);
  });

  it("opens the first one also when a pull request was asked for, or a folded group picked, before any showed", () => {
    const asked = { row: "contoso/9" };
    const at = (inbox: Inbox) => <PullsView {...props()} inbox={inbox} at={asked} />;
    const shown = render(at({ state: "syncing" }));
    shown.rerender(at(synced([pull(1, "waiting")])));
    expect(screen.getByRole("button", { name: "Change 1" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("goes back to the picked row when what had the focus in an open row closes with it", () => {
    view(synced([pull(1, "waiting")]));
    act(() => screen.getByRole("link", { name: "Open in Azure DevOps" }).focus());
    fireEvent.keyDown(document.activeElement as Element, { key: "h" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 1" }));
  });

  it("scrolls what it opened into sight, and leaves L and H to the window where they do nothing", () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockReturnValue();
    onTestFinished(() => scrolled.mockRestore());
    view(synced([pull(1, "waiting"), pull(2, "waiting")]));
    act(() => screen.getByRole("button", { name: "Change 2" }).focus());
    // fireEvent answers false once a key's own effect is prevented.
    const taken = (key: string) => !fireEvent.keyDown(document.activeElement as Element, { key });
    expect([taken("h"), scrolled.mock.calls.length]).toEqual([false, 0]);
    expect([taken("l"), taken("l")]).toEqual([true, false]);
    expect(scrolled.mock.contexts).toEqual([screen.getByRole("button", { name: "Change 2" }).closest("li")]);
  });

  describe("the next step on your own (PL7)", () => {
    const stuck = (id: number, over: Partial<InboxPull>) => pull(id, "yours", { toWorkThrough: 0, ...over });
    const conflict = stuck(4, { conflicts: true });
    const show = (inbox: Inbox, starting: string[] = []) => {
      const startStep = vi.fn();
      render(<PullsView {...props()} inbox={inbox} startStep={startStep} starting={starting} />);
      return { startStep };
    };
    const title = (name: string) => screen.getByRole("button", { name });
    const rowOf = (name: string) => within(title(name).closest(".kd-list-row") as HTMLElement);

    it("starts Claude on S and from the open row's button, and the row itself has none", () => {
      const { startStep } = show(synced([pull(1, "waiting"), conflict]));
      act(() => title("Change 4").focus());
      fireEvent.keyDown(title("Change 4"), { key: "s" });
      expect(startStep).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 4 }), "solve");
      expect(rowOf("Change 4").queryByRole("button", { name: /^Solve with Claude/ })).toBeNull();
      fireEvent.keyDown(title("Change 4"), { key: "l" });
      fireEvent.click(bodyOf("Change 4").getByRole("button", { name: /^Solve with Claude/ }));
      expect(startStep).toHaveBeenCalledTimes(2);
    });

    it("isn't asked twice while its session is on its way", () => {
      const { startStep } = show(synced([pull(1, "waiting"), conflict]), ["contoso/4"]);
      expect(rowOf("Change 4").getByText("Starting Claude…")).toBeTruthy();
      act(() => title("Change 4").focus());
      fireEvent.keyDown(title("Change 4"), { key: "s" });
      expect(startStep).not.toHaveBeenCalled();
    });

    it("is the open row's main button, with the ways in beside it", () => {
      const { startStep } = show(synced([stuck(4, { toWorkThrough: 2 })]));
      const main = bodyOf("Change 4").getByRole("button", { name: /^Draft answers/ });
      expect(main.dataset.variant).toBe("primary");
      expect(bodyOf("Change 4").getByRole("button", { name: /^Work through comments/ }).dataset.variant).toBe(
        "secondary",
      );
      fireEvent.click(main);
      expect(startStep).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 4 }), "answers");
    });

    it("does nothing on S on a row without a step: a teammate's, or one that waits for its reviewers", () => {
      const { startStep } = show(synced([pull(1, "waiting"), pull(2, "waiting", { conflicts: true }), stuck(4, {})]));
      for (const name of ["Change 1", "Change 2", "Change 4"]) {
        act(() => title(name).focus());
        fireEvent.keyDown(title(name), { key: "s" });
      }
      expect(startStep).not.toHaveBeenCalled();
    });

    it.each([
      ["When you're online", { error: "No network", offline: true }],
      ["When synced", { kept: true as const }],
    ])("says %s in the button's place while Claude couldn't get at it", (words, more) => {
      const { startStep } = show(synced([pull(1, "waiting"), conflict], more));
      act(() => title("Change 4").focus());
      fireEvent.keyDown(title("Change 4"), { key: "l" });
      expect(bodyOf("Change 4").getByText(words)).toBeTruthy();
      expect(rowOf("Change 4").getByText("Conflicts with main")).toBeTruthy();
      fireEvent.keyDown(title("Change 4"), { key: "s" });
      expect(startStep).not.toHaveBeenCalled();
    });
  });

  describe("merging your own that is ready", () => {
    const ready = (over: Partial<InboxPull> = {}) =>
      pull(4, "yours", {
        toWorkThrough: 0,
        reviewers: [{ id: "jonas", name: "Jonas B", vote: 10, required: false }],
        ...over,
      });
    const show = (inbox: Inbox) => {
      const merge = vi.fn(() => Promise.resolve("merged" as const));
      render(<PullsView {...props()} inbox={inbox} merge={merge} />);
      return merge;
    };
    const title = (name: string) => screen.getByRole("button", { name });
    const rowOf = (name: string) => within(title(name).closest(".kd-list-row") as HTMLElement);
    const dialog = () => screen.queryByRole("dialog", { name: "Merge !4 into main?" });

    it("asks on M, sends nothing on Esc, merges the commit it showed on ⌘↵, and gives the row its focus back", async () => {
      const merge = show(synced([pull(1, "waiting"), ready()]));
      act(() => title("Change 4").focus());
      fireEvent.keyDown(title("Change 4"), { key: "m" });
      fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" });
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(title("Change 4"));
      expect(merge).not.toHaveBeenCalled();
      fireEvent.keyDown(title("Change 4"), { key: "m" });
      await act(async () => void fireEvent.keyDown(dialog() as HTMLElement, { key: "Enter", metaKey: true }));
      expect(merge).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ organization: "contoso", id: 4 }), {
        head: "abc",
        squash: true,
        deleteBranch: true,
        closeTasks: false,
      });
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(title("Change 4"));
    });

    it("has Merge… as the main button of the open row", () => {
      show(synced([pull(1, "waiting"), ready()]));
      fireEvent.click(title("Change 4"));
      expect(rowOf("Change 4").queryByRole("button", { name: /^Merge/ })).toBeNull();
      const main = bodyOf("Change 4").getByRole("button", { name: /^Merge…/ });
      expect(main.dataset.variant).toBe("primary");
      expect(bodyOf("Change 4").getByRole("button", { name: /^Start review/ }).dataset.variant).toBe("secondary");
      fireEvent.click(main);
      expect(dialog()).not.toBeNull();
    });

    it("does nothing on M where it isn't ready: a teammate's, or your own that conflicts", () => {
      show(synced([pull(1, "waiting"), ready({ conflicts: true })]));
      for (const name of ["Change 1", "Change 4"]) {
        act(() => title(name).focus());
        fireEvent.keyDown(title(name), { key: "m" });
      }
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("button", { name: /^Merge/ })).toBeNull();
    });

    it.each([
      ["the last sync failed", { error: "No network" }],
      ["it is the last run's", { kept: true as const }],
    ])("waits for a sync while the list is old: %s", (_why, more) => {
      show(synced([pull(1, "waiting"), ready()], more));
      fireEvent.click(title("Change 4"));
      expect(bodyOf("Change 4").getByText("Merge when synced")).toBeTruthy();
      fireEvent.keyDown(title("Change 4"), { key: "m" });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it.each(["merged", "merging"] as const)("doesn't offer it again once Azure DevOps answered %s", async (state) => {
      const at = (over: Partial<InboxPull>) => (
        <PullsView
          {...props()}
          inbox={synced([pull(1, "waiting"), ready(over)])}
          merge={() => Promise.resolve(state)}
        />
      );
      const shown = render(at({}));
      act(() => title("Change 4").focus());
      fireEvent.keyDown(title("Change 4"), { key: "m" });
      await act(async () => void fireEvent.keyDown(dialog() as HTMLElement, { key: "Enter", metaKey: true }));
      if (state === "merging") fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" });
      expect(rowOf("Change 4").getByText("Merge sent")).toBeTruthy();
      fireEvent.keyDown(title("Change 4"), { key: "m" });
      expect(dialog()).toBeNull();
      // One that Azure DevOps stopped says what it needs again.
      shown.rerender(at({ conflicts: true }));
      expect(rowOf("Change 4").getByText("Conflicts with main")).toBeTruthy();
      // Another push makes it another merge.
      shown.rerender(at({ head: "def" }));
      expect(rowOf("Change 4").getByText("Approved, build passed")).toBeTruthy();
    });

    it("leaves the keys to an open right-click menu", async () => {
      show(synced([pull(1, "waiting"), ready()]));
      act(() => title("Change 4").focus());
      fireEvent.contextMenu(title("Change 1"), { button: 2, clientX: 10, clientY: 10 });
      fireEvent.keyDown(await screen.findByRole("menuitem", { name: /^Start review/ }), { key: "m" });
      expect(dialog()).toBeNull();
    });

    it("tells the window why it wasn't merged when the view is gone by then", async () => {
      let refuse: (err: Error) => void = () => undefined;
      const onLate = vi.fn();
      const merge = () => new Promise<never>((_, reject) => (refuse = reject));
      const shown = render(<PullsView {...props()} inbox={synced([ready()])} merge={merge} onMergeFailed={onLate} />);
      fireEvent.keyDown(title("Change 4"), { key: "m" });
      await act(async () => void fireEvent.keyDown(dialog() as HTMLElement, { key: "Enter", metaKey: true }));
      shown.unmount();
      await act(async () => refuse(new Error("Build must pass. !4 wasn't merged.")));
      expect(onLate).toHaveBeenCalledExactlyOnceWith("Build must pass. !4 wasn't merged.");
    });

    it("keeps the dialog open when a sync takes the pull request from the list", () => {
      const at = (pulls: InboxPull[]) => <PullsView {...props()} inbox={synced(pulls)} />;
      const shown = render(at([pull(1, "waiting"), ready()]));
      act(() => title("Change 4").focus());
      fireEvent.keyDown(title("Change 4"), { key: "m" });
      shown.rerender(at([pull(1, "waiting")]));
      expect(dialog()).not.toBeNull();
    });
  });

  it("starts the review of the picked row with ↵ while another is open, and names ↵ on the picked one's button", () => {
    view(synced([pull(1, "waiting"), pull(2, "waiting")]));
    const start = () => screen.getByRole("button", { name: /^Start review/ }).textContent;
    expect(start()).toBe("Start review↵");
    act(() => screen.getByRole("button", { name: "Change 2" }).focus());
    expect(start()).toBe("Start review");
    fireEvent.keyDown(document.activeElement as Element, { key: "Enter" });
    expect(screen.getByRole("region", { name: "Review !2" })).toBeTruthy();
  });

  it("has one main button on an open row: the review, or what Claude does about what is in the way of yours", () => {
    const me = { author: { id: "me", name: "Sam K" }, askedAs: null };
    view(
      synced([
        pull(1, "waiting"),
        pull(2, "yours", { ...me, toWorkThrough: 2 }),
        pull(3, "yours", { ...me, toWorkThrough: 0, conflicts: true }),
      ]),
    );
    const buttons = (name: string) => {
      const row = screen.getByRole("button", { name });
      if (row.getAttribute("aria-expanded") !== "true") fireEvent.click(row);
      return bodyOf(name)
        .getAllByRole("button")
        .map((b) => [b.textContent, b.dataset.variant]);
    };
    expect(buttons("Change 1")).toEqual([["Start review↵", "primary"]]);
    expect(buttons("Change 2")).toEqual([
      ["Draft answersS", "primary"],
      ["Work through comments↵", "secondary"],
      ["Start review", "secondary"],
    ]);
    expect(buttons("Change 3")).toEqual([
      ["Solve with ClaudeS", "primary"],
      ["Start review↵", "secondary"],
    ]);
  });

  it("keeps the same one open when a sync puts another first", () => {
    const at = (inbox: Inbox) => <PullsView {...props()} inbox={inbox} />;
    const shown = render(at(synced([pull(1, "waiting")])));
    act(() => screen.getByRole("button", { name: "Change 1" }).focus());
    shown.rerender(at(synced([pull(1, "waiting"), pull(2, "updated")])));
    expect(screen.getByRole("button", { name: "Change 2" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "Change 1" }).getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 1" }));
  });

  it("gives the list from 40 to 65% beside the picked one with its divider, and has none in a narrower window", () => {
    view(synced([pull(1, "waiting")]));
    expect(screen.queryByRole("separator")).toBeNull();
    cleanup();
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...windowOf(false)(query),
      matches: query.includes("min-width"),
    }));
    onTestFinished(() => {
      vi.unstubAllGlobals();
      localStorage.clear();
    });
    view(synced([pull(1, "waiting")]));
    const divider = () => screen.getByRole("separator", { name: /Resize pull request list/ });
    const list = () => divider().parentElement?.style.getPropertyValue("--pull-list");
    const step = (key: string) => {
      for (let i = 0; i < 20; i += 1) fireEvent.keyDown(divider(), { key });
    };
    expect(list()).toBe("58.5%");
    step("ArrowLeft");
    expect(list()).toBe("40%");
    step("ArrowRight");
    expect(list()).toBe("65%");
    fireEvent.doubleClick(divider());
    expect(list()).toBe("58.5%");
  });

  it("shows the picked one beside the list in a wide window, with its branch and Claude's order", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...windowOf(false)(query),
      matches: query.includes("min-width"),
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const order = [{ path: "src/pay.ts", why: "The change itself." }];
    const read = { summary: "Adds retries.", order, comments: [], signals: null, chapters: null, walk: null };
    view(synced([pull(1, "waiting"), pull(2, "waiting", { firstRead: { state: "read", read } })]));
    const second = screen.getByRole("button", { name: "Change 2" });
    expect(screen.getByRole("complementary", { name: "Change 1" })).toBeTruthy();
    act(() => second.focus());
    const panel = within(screen.getByRole("complementary", { name: "Change 2" }));
    expect(panel.getByRole("list", { name: "Read it in this order" }).textContent).toBe("1The change itself.pay.ts");
    // Its read says nothing about bugs, so neither does the panel.
    expect(panel.queryByText(/likely bug/i)).toBeNull();
    expect(panel.getByText(/^feature\/2 into main, /)).toBeTruthy();
    fireEvent.click(second, { detail: 1 });
    // It has no body of its own then, so it neither opens nor closes.
    expect(second.getAttribute("aria-expanded")).toBeNull();
    expect(document.querySelector(".kd-list-body")).toBeNull();
  });

  it("picks a row on a click and starts its review on a double click, where the picked one stands beside", () => {
    vi.stubGlobal("matchMedia", windowAt(1440));
    onTestFinished(() => void vi.unstubAllGlobals());
    view(synced([pull(1, "waiting"), pull(2, "waiting")]));
    const second = screen.getByRole("button", { name: "Change 2" });
    fireEvent.click(second, { detail: 1 });
    expect(screen.getByRole("complementary", { name: "Change 2" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Review !2" })).toBeNull();
    fireEvent.doubleClick(second);
    expect(screen.getByRole("region", { name: "Review !2" })).toBeTruthy();
  });

  it("keeps the keys on the picked row after a click on the panel's text, and has no divider at 1440px", () => {
    vi.stubGlobal("matchMedia", windowAt(1440));
    onTestFinished(() => void vi.unstubAllGlobals());
    view(synced([pull(1, "waiting"), pull(2, "waiting")]));
    expect(screen.queryByRole("separator")).toBeNull();
    const panel = screen.getByRole("complementary", { name: "Change 1" });
    act(() => panel.focus());
    fireEvent.mouseDown(within(panel).getByRole("heading", { name: "Change 1" }));
    expect(document.activeElement).toBe(panel);
    fireEvent.mouseUp(panel);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change 1" }));
    // Neither a right-click nor marked text that was dragged takes the focus from where you go next.
    const box = screen.getByRole("textbox", { name: "Find a pull request" });
    fireEvent.mouseDown(panel, { button: 2 });
    fireEvent.mouseDown(panel);
    fireEvent.dragEnd(panel);
    act(() => box.focus());
    fireEvent.mouseUp(box);
    expect(document.activeElement).toBe(box);
  });

  it("opens the picked one under its row when the view gets too narrow for the panel", () => {
    let width = 1440;
    const changed = new Set<() => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...windowAt(width)(query),
      get matches() {
        return windowAt(width)(query).matches;
      },
      addEventListener: (_: string, on: () => void) => changed.add(on),
      removeEventListener: (_: string, on: () => void) => changed.delete(on),
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    view(synced([pull(1, "waiting"), pull(2, "waiting")]));
    fireEvent.click(screen.getByRole("button", { name: "Change 2" }), { detail: 1 });
    width = 1000;
    act(() => {
      for (const on of changed) on();
    });
    expect(screen.queryByRole("complementary", { name: "Change 2" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change 2" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("shows Claude's walkthrough beside the list, with the lines of each step, and your comments and the risk", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...windowOf(false)(query),
      matches: query.includes("min-width"),
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const step = (title: string, path: string, remark: Remark | null) => ({
      ...{ title, text: "", path, from: 3, to: 3, notes: [], remark },
    });
    const steps = [
      step("The card is charged", "src/pay.ts", { kind: "ask", text: "What about a paid one?" }),
      step("It waits", "src/wait.ts", null),
    ];
    const order = [{ path: "src/pay.ts", why: "The change itself." }];
    const read = {
      ...{ summary: "", order, comments: [], signals: null, chapters: null },
      walk: { lead: "Retries.", steps },
    };
    const lines = [{ kind: "add" as const, new: 3, text: "pay(card)" }];
    const file: FileDiff = {
      ...{ path: "src/pay.ts", status: "modified", binary: false, added: 1, removed: 0, blob: null },
      hunks: [{ oldStart: 3, oldLines: 0, newStart: 3, newLines: 1, section: "", lines }],
    };
    const comments = { open: 1, yours: { all: 2, answered: 1, unanswered: "Does it wait?" } };
    const diff = vi.fn(async () => [file]);
    const walked = pull(1, "waiting", { firstRead: { state: "read", read }, comments });
    view(synced([walked]), vi.fn(), vi.fn(), diff);
    const panel = within(screen.getByRole("complementary", { name: "Change 1" }));
    // The steps are known at once, their lines only when you stay on it.
    const [first, second] = within(panel.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(first?.textContent).toContain("The card is charged");
    expect(second?.textContent).toContain("src/wait.ts");
    expect(diff).not.toHaveBeenCalled();
    expect(await panel.findByText("pay(card)")).toBeTruthy();
    expect(panel.getByText("What about a paid one?")).toBeTruthy();
    expect(panel.queryByRole("list", { name: "Read it in this order" })).toBeNull();
    // Comments are written in the review.
    expect(panel.queryByRole("button", { name: /^Comment/ })).toBeNull();
    expect(panel.getByText("1 of your comments isn't answered")).toBeTruthy();
    expect(panel.getByText("No likely bug, 1 thing worth asking.")).toBeTruthy();
  });

  it("says why the lines of the steps couldn't be read", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...windowOf(false)(query),
      matches: query.includes("min-width"),
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const steps = [{ title: "It waits", text: "", path: "src/wait.ts", from: 3, to: 3, notes: [], remark: null }];
    const read = {
      summary: "",
      order: [],
      comments: [],
      signals: null,
      chapters: null,
      walk: { lead: "Waits.", steps },
    };
    view(synced([pull(1, "waiting", { firstRead: { state: "read", read } })]), vi.fn(), vi.fn(), () =>
      Promise.reject(new Error("no clone")),
    );
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read the changes: no clone");
    expect(screen.getByText("It waits")).toBeTruthy();
  });

  it("says in the open row that the changes can't be counted, with why on hover", () => {
    view(
      synced([
        pull(1, "waiting"),
        pull(2, "waiting", { stats: { error: "Pull request 2 has no iteration to count yet" } }),
      ]),
    );
    const second = screen.getByRole("button", { name: /Change 2/ });
    fireEvent.click(second);
    expect(bodyOf("Change 2").getByTitle("Pull request 2 has no iteration to count yet").textContent).toBe(
      "Couldn't count the changes",
    );
  });

  it("keeps R for Try again while the sync failed, and a refused read with its own pull request", async () => {
    const read: InboxPull["firstRead"] = { state: "failed", error: "the clone took too long." };
    const about = { error: "403" };
    const pulls = [pull(1, "waiting", { firstRead: read }), pull(2, "waiting", { firstRead: read, about })];
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...windowOf(false)(query),
      matches: query.includes("min-width"),
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const readAgain = vi.fn(() => Promise.reject(new Error("Claude is not signed in")));
    const onSyncNow = vi.fn();
    render(
      <PullsView {...props()} inbox={synced(pulls, { error: "503" })} readAgain={readAgain} onSyncNow={onSyncNow} />,
    );
    act(() => screen.getByRole("button", { name: "Change 1" }).focus());
    fireEvent.keyDown(screen.getByRole("button", { name: "Change 1" }), { key: "r" });
    expect(onSyncNow).toHaveBeenCalledOnce();
    expect(readAgain).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Read again" }));
    expect(await screen.findByText(/^It couldn't be read again/)).toBeTruthy();
    act(() => screen.getByRole("button", { name: "Change 2" }).focus());
    expect(screen.queryByText(/^It couldn't be read again/)).toBeNull();
    // Its description couldn't be read either, so the row has to say what stopped.
    expect(screen.getByText("Claude couldn't read this push:")).toBeTruthy();
  });

  it("says what is known of one Claude couldn't read, and reads it again on R or its button", async () => {
    const failed = pull(1, "waiting", {
      firstRead: { state: "failed", error: "the clone took too long." },
      checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
    });
    const readAgain = vi.fn(() => Promise.reject(new Error("Claude is not signed in")));
    const onSyncNow = vi.fn();
    render(
      <PullsView
        {...props()}
        inbox={synced([failed, pull(2, "waiting")])}
        readAgain={readAgain}
        onSyncNow={onSyncNow}
      />,
    );
    const body = bodyOf("Change 1");
    expect(body.getByText("Anna wrote no description, and Claude couldn't read this push.")).toBeTruthy();
    expect(body.getByText("Why it stopped:").parentElement?.textContent).toBe(
      "Why it stopped: the clone took too long.",
    );
    expect(body.getByText("No build on this branch")).toBeTruthy();
    const row = screen.getByRole("button", { name: "Change 1" });
    act(() => row.focus());
    fireEvent.keyDown(row, { key: "r" });
    expect(readAgain).toHaveBeenCalledWith(failed);
    expect((await body.findByRole("alert")).textContent).toBe("It couldn't be read again: Claude is not signed in");
    fireEvent.click(body.getByRole("button", { name: /^Read again/ }));
    expect(readAgain).toHaveBeenCalledTimes(2);
    expect(onSyncNow).not.toHaveBeenCalled();
    // On another row R syncs, as the one it stands on has nothing to read again.
    const other = screen.getByRole("button", { name: "Change 2" });
    act(() => other.focus());
    fireEvent.keyDown(other, { key: "r" });
    expect(onSyncNow).toHaveBeenCalledOnce();
    expect(readAgain).toHaveBeenCalledTimes(2);
  });

  it("lists the policies or why the checks can't be read in the open row", () => {
    view(
      synced([
        pull(1, "waiting", {
          checks: {
            build: "failed",
            policies: { passed: 1, required: 2 },
            list: [
              { id: "CI", name: "CI", about: "build", state: "failed", blocking: true },
              { id: "Work item linking", name: "Work item linking", about: "other", state: "passed", blocking: true },
              {
                id: "Comment requirements",
                name: "Comment requirements",
                about: "other",
                state: "running",
                blocking: false,
              },
            ],
          },
        }),
        pull(2, "waiting", { checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] } }),
        pull(3, "yours", { checks: { error: "403" } }),
      ]),
    );
    // Its author fixes a failed build, so it isn't the first one here.
    fireEvent.click(screen.getByRole("button", { name: /Change 1/ }));
    const policies = () =>
      // After the reason, if it has one here, and the votes.
      [...document.querySelectorAll(".kd-pull-lines > li")]
        .map((li) => li.textContent)
        .filter((t) => /check|CI/.test(t));
    // Those that passed say nothing beside one that didn't.
    expect(policies()).toEqual(["CI failed", "1 optional check hasn't passed"]);
    fireEvent.click(screen.getByRole("button", { name: "Change 2" }));
    expect(policies()).toEqual([]);
    fireEvent.click(screen.getByRole("radio", { name: /^Yours/ }));
    expect(policies()).toEqual(["Couldn't read the checks: 403"]);
  });

  it("keeps the focus on the picked row when a sync moves it to another group", async () => {
    const at = (inbox: Inbox) => <PullsView {...props()} inbox={inbox} />;
    const mine = (toWorkThrough: number) =>
      pull(1, "yours", { toWorkThrough, reviewers: [{ id: "jonas", name: "Jonas B", vote: 10, required: false }] });
    const shown = render(at(synced([mine(0)])));
    act(() => screen.getByRole("button", { name: /Change 1/ }).focus());
    shown.rerender(at(synced([mine(2)])));
    const group = within(screen.getByRole("region", { name: "Yours, needs you, 1" }));
    await Promise.resolve();
    expect(group.getByRole("button", { name: "Change 1" })).toBe(document.activeElement);
  });

  it("opens the picked row with Enter", () => {
    view(synced([pull(3, "reviewed"), pull(2, "updated")]));
    const row = screen.getByRole("button", { name: /Change 3/ });
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "Enter" });
    expect(screen.getByRole("region", { name: "Review !3" })).toBeTruthy();
  });

  it("names the one project the pull requests come from, else how many, and says when a tab hides them all", () => {
    expect(sourceOf([pull(1, "waiting"), pull(2, "yours")])).toBe("contoso/Shop");
    expect(sourceOf([pull(1, "waiting"), pull(2, "yours", { project: "Infra" })])).toBe("2 projects");
    expect(sourceOf([])).toBeNull();
    view(synced([pull(1, "waiting")]));
    fireEvent.click(screen.getByRole("radio", { name: "Yours · 0" }));
    expect(screen.getByText("You have no pull request open.")).toBeTruthy();
  });

  it("asks you to sign in while signed out, and says when there is no pull request", () => {
    const { onSignIn } = view({ state: "signed-out" });
    fireEvent.click(screen.getByRole("button", { name: /^Open Settings/ }));
    expect(onSignIn).toHaveBeenCalledOnce();
    cleanup();
    view(synced([]));
    expect(screen.getByText(/^No pull request waits on you, and you have none open\./)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Find a pull request" })).toBeNull();
  });

  describe("when the pull requests aren't all there", () => {
    const steps = () =>
      screen.getAllByRole("listitem").map((li) => {
        const ring = li.querySelector("svg");
        return [ring?.getAttribute("data-state") ?? ring?.getAttribute("class"), li.textContent];
      });
    const alerts = () => screen.getAllByRole("alert").map((a) => a.textContent);
    const twoHoursAgo = new Date(NOW - 2 * 60 * 60_000).toISOString();

    it("says what the first sync has done and what is left", () => {
      const progress = { organizations: ["contoso"], found: null, all: false, read: 0, claudeReads: false };
      view({ state: "syncing", progress });
      expect(screen.getByText("first sync")).toBeTruthy();
      expect(steps()).toEqual([
        ["done", "Signed in to contoso"],
        ["kd-pull-running", "Open pull requests"],
        ["idle", "Votes, builds and comments"],
      ]);
      cleanup();
      view({ state: "syncing", progress: { ...progress, found: 3, read: 1 } });
      expect(steps().slice(1)).toEqual([
        ["kd-pull-running", "Found 3 open pull requests so far"],
        ["kd-pull-running", "Votes, builds and comments"],
      ]);
      cleanup();
      view({ state: "syncing", progress: { ...progress, found: 22, all: true, read: 14, claudeReads: true } });
      expect(steps()).toEqual([
        ["done", "Signed in to contoso"],
        ["done", "Found 22 open pull requests"],
        ["kd-pull-running", "Votes, builds and comments14 of 22"],
        ["idle", "Claude's first read of those you review"],
      ]);
    });

    it("says why nothing could be read, and tries again on R or its button", () => {
      const { onSyncNow } = view({ state: "failed", error: "503, service unavailable" });
      expect(alerts()[0]).toContain(
        "Couldn't read your pull requests. Azure DevOps said: 503, service unavailable. Your sessions still work.",
      );
      expect(screen.getByText("not synced")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /^Try again/ }));
      fireEvent.keyDown(document.body, { key: "r" });
      expect(onSyncNow).toHaveBeenCalledTimes(2);
      cleanup();
      view({ state: "failed", error: "MoonVane can't reach Azure DevOps", offline: true });
      expect(alerts()[0]).toContain("You're offline, and there is no list from before.");
    });

    it("keeps the last list while offline or after a failed sync, and says how old it is", () => {
      const { onSyncNow } = view(synced([pull(1, "waiting")], { at: twoHoursAgo, error: "no", offline: true }));
      expect(alerts()).toEqual([
        "You're offline. This is the list from 2 hours ago, and your drafts are kept. MoonVane syncs again when you're back.Try againR",
      ]);
      expect(screen.getByRole("button", { name: /Change 1/ })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /^Try again/ }));
      expect(onSyncNow).toHaveBeenCalledOnce();
      cleanup();
      view(synced([pull(1, "waiting")], { at: twoHoursAgo, error: "401 Unauthorized" }));
      expect(alerts()).toEqual([
        "The latest sync failed. This is the list from 2 hours ago, and your drafts are kept. Azure DevOps said: 401 Unauthorized.Try againR",
      ]);
    });

    it("names the organization it couldn't read, and what still shows", () => {
      view(
        synced([pull(1, "waiting")], {
          failures: [
            { organization: "fabrikam", error: "404", partial: false },
            { organization: "contoso", error: "Your teams can't be read.", partial: true },
          ],
        }),
      );
      expect(alerts()).toEqual([
        "Couldn't read fabrikam. Those from contoso still show. Azure DevOps said: 404.Try againR",
        "Some pull requests from contoso are missing. The rest still show. Azure DevOps said: Your teams can't be read.Try againR",
      ]);
    });

    it("has you sign in again once the sign-in has expired, with or without a list", () => {
      const refused = { error: "Azure DevOps refused the sign-in.", signInRefused: true };
      const signIn = () => fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
      const failed = view({ state: "failed", ...refused });
      expect(alerts()[0]).toContain("Your Azure DevOps sign-in has expired.");
      signIn();
      expect(failed.onSignIn).toHaveBeenCalledExactlyOnceWith();
      cleanup();
      const kept = view(synced([pull(1, "waiting")], refused));
      expect(alerts()[0]).toContain("Your Azure DevOps sign-in has expired.");
      signIn();
      expect(kept.onSignIn).toHaveBeenCalledOnce();
      cleanup();
      const error = "The Azure CLI has no sign-in MoonVane can use. Run az login, then try again.";
      view(synced([pull(1, "waiting")], { ...refused, error }));
      expect(alerts()[0]).toContain("Run az login, then try again.");
      expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
      expect(screen.getByRole("button", { name: /^Try again/ })).toBeTruthy();
      cleanup();
      view({ state: "failed", ...refused, error: "Azure DevOps refused the sign-in. A token needs Code (Read)." });
      expect(alerts()[0]).toContain("has expired. A token needs Code (Read). Sign in again to go on syncing.");
    });

    it("names it also once the latest sync failed, and doesn't say you're done then", () => {
      const failures = [{ organization: "fabrikam", error: "404", partial: false }];
      view(synced([pull(1, "reviewed")], { error: "no", offline: true, failures }));
      expect(alerts().map((a) => a?.split(".")[0])).toEqual(["You're offline", "Couldn't read fabrikam"]);
      expect(screen.getByText("Nothing here needs you.")).toBeTruthy();
    });

    it("leaves Tab to the button while there is no list", () => {
      view(synced([], { failures: [{ organization: "fabrikam", error: "404", partial: false }] }));
      expect(fireEvent.keyDown(screen.getByRole("button", { name: /^Try again/ }), { key: "Tab" })).toBe(true);
    });

    it("opens none of them in place when nothing needs you, until you do", () => {
      view(synced([pull(1, "reviewed"), pull(2, "reviewed")]));
      expect(screen.getByText("You're done. Nothing here needs you.")).toBeTruthy();
      const row = screen.getByRole("button", { name: "Change 1" });
      expect(row.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(row);
      expect(screen.getByRole("button", { name: "Change 1" }).getAttribute("aria-expanded")).toBe("true");
    });

    it("leaves R to what you type, to the browser and to the rest of the window", () => {
      const { onSyncNow } = view(synced([pull(1, "waiting")]));
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Find a pull request" }), { key: "r" });
      fireEvent.keyDown(document.body, { key: "r", metaKey: true });
      const aside = document.body.appendChild(document.createElement("button"));
      fireEvent.keyDown(aside, { key: "r" });
      aside.remove();
      expect(onSyncNow).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole("button", { name: /Change 1/ }), { key: "r" });
      expect(onSyncNow).toHaveBeenCalledOnce();
    });
  });

  it("opens the picked pull request's changes read-only, and goes back to the inbox", async () => {
    const diff = vi.fn((_: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise.resolve([changed]));
    const lines = vi.fn((_: string) => Promise.resolve(["one", "two", "pay(card)", "four", "five"]));
    const inbox = synced([pull(1, "waiting"), pull(2, "waiting")]);
    const { rerender } = render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={inbox}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={lines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Change 2/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();

    const review = screen.getByRole("region", { name: "Review !2" });
    expect(diff).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 2 });
    const file = await within(review).findByRole("article", { name: "src/pay.ts" });
    expect(file.textContent).toContain("retry(() => pay(card))");
    // Read-only: nothing to revert; Azure DevOps is a link away.
    expect(within(review).queryByRole("button", { name: "Revert" })).toBeNull();
    expect(within(review).getByRole("link", { name: "Open in Azure DevOps ↗" }).getAttribute("href")).toBe(
      pull(2, "waiting").url,
    );

    fireEvent.click(within(review).getByRole("button", { name: "Show 2 unchanged lines" }));
    expect(lines).toHaveBeenCalledWith("b2");
    await vi.waitFor(() => expect(file.textContent).toContain("two"));

    // A sync hands over new copies of the same pull request: the review stays, and reads again only after a push.
    rerender(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting"), pull(2, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={lines}
        threads={noThreads}
        post={noPost}
      />,
    );
    expect(diff).toHaveBeenCalledTimes(1);
    rerender(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting"), pull(2, "waiting", { head: "def" })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={lines}
        threads={noThreads}
        post={noPost}
      />,
    );
    expect(diff).toHaveBeenCalledTimes(2);

    // The focus is in the review, so its Esc works without a click into it first.
    expect(review.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(review, { key: "Escape" });
    expect(screen.getByRole("region", { name: "Pull requests" })).toBeTruthy();
    // Back on the row it came from, so J/K move through the list again.
    await Promise.resolve();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Change 2/ }));
  });

  it("says in the open row what it does: the author's words, then Claude's once it has read it, and how far that is", () => {
    const read = {
      summary: "Adds retries to payments.",
      order: [{ path: "src/pay.ts", why: "The change itself." }],
      comments: [],
      signals: { minutes: 25, likelyBugs: 1, testsAdded: true },
      chapters: null,
      walk: null,
    };
    const description = "## Why\n\nRetries a card payment three times. Then it gives up.";
    const about = { description, workItems: [], titlesError: null };
    const inbox = (firstRead: InboxPull["firstRead"]) =>
      synced([pull(1, "waiting", { firstRead, ...(firstRead ? { about } : {}) })]);
    const { rerender } = render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={inbox(null)}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={noDiff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    const says = () =>
      [...document.querySelectorAll(".kd-pull-body > .kd-pull-part > :not(.kd-pulls-actions)")].map(
        (e) => e.textContent,
      );
    expect(says()).toEqual(["It has no description."]);

    const show = (firstRead: InboxPull["firstRead"]) =>
      rerender(
        <PullsView
          merge={noMerge}
          onMergeFailed={() => undefined}
          startStep={() => undefined}
          starting={[]}
          onReviewing={() => undefined}
          inbox={inbox(firstRead)}
          now={NOW}
          onSignIn={vi.fn()}
          onSyncNow={vi.fn()}
          diff={noDiff}
          iterations={noIterations}
          yours={noYours}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={noLines}
          threads={noThreads}
          post={noPost}
        />,
      );
    const wait = "You can start now. Claude's read joins when it's done.";
    show({ state: "queued" });
    expect(says()).toEqual(["Anna writes", "Retries a card payment three times.", wait]);
    show({ state: "reading" });
    expect(says()).toEqual(["Anna writes", "Retries a card payment three times.", wait]);
    show({ state: "failed", error: "Claude is not signed in" });
    expect(says()[2]).toBe("No time to go by until Claude has read it.");
    expect(bodyOf("Change 1").getByText("Claude couldn't read this push:").parentElement?.textContent).toBe(
      "Claude couldn't read this push: Claude is not signed in",
    );
    show({ state: "read", read });
    expect(says()).toEqual(["Adds retries to payments."]);
  });

  it("walks the files in Claude's suggested order with its reasons, the ones it left out after them", async () => {
    const file = (path: string): FileDiff => ({ ...changed, path, hunks: [] });
    const diff = () => Promise.resolve([file("a.ts"), file("b.ts"), file("src/c.ts")]);
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [
          { path: "src/c.ts", why: "Start here." },
          { path: "a.ts", why: "Skim." },
        ],
        comments: [],
        signals: null,
        chapters: null,
        walk: null,
      },
    };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const walk = await screen.findByRole("navigation", { name: "Changed files" });
    // A row per file in Claude's order, under its folder: its status, name and lines; the path and why on hover.
    expect(
      within(walk)
        .getAllByRole("treeitem")
        .map((li) => li.textContent),
    ).toEqual(["src", "c.ts+1−1", "a.ts+1−1", "b.ts+1−1"]);
    expect(within(walk).getByRole("button", { name: /c\.ts/ }).title).toBe("src/c.ts: Start here.");
    expect(within(walk).getByText("0 of 3 viewed")).toBeTruthy();
    // Viewed sits in the tree and in each file's header, in the same order, and either one marks the file.
    const diffs = screen.getByRole("region", { name: "Diffs" });
    for (const where of [walk, diffs]) {
      const viewed = within(where)
        .getAllByRole("checkbox", { name: /^Viewed / })
        .map((c) => c.getAttribute("aria-label"));
      expect(viewed).toEqual(["Viewed src/c.ts", "Viewed a.ts", "Viewed b.ts"]);
    }
    fireEvent.click(within(diffs).getByRole("checkbox", { name: "Viewed a.ts" }));
    expect(within(walk).getByText("1 of 3 viewed")).toBeTruthy();
    fireEvent.click(within(walk).getByRole("checkbox", { name: "Viewed src/c.ts" }));
    expect(within(walk).getByText("2 of 3 viewed")).toBeTruthy();
    expect((within(diffs).getByRole("checkbox", { name: "Viewed src/c.ts" }) as HTMLInputElement).checked).toBe(true);
  });

  it("folds generated files at the end of the walkthrough and leaves them out of the viewed count", async () => {
    const file = (path: string): FileDiff => ({ ...changed, path, hunks: [] });
    const diff = () => Promise.resolve([file("package-lock.json"), file("src/pay.ts"), file("b.ts")]);
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const walk = await screen.findByRole("navigation", { name: "Changed files" });
    const boxes = () => within(walk).getAllByRole("checkbox", { name: /^Viewed / });
    expect(boxes().map((c) => c.getAttribute("aria-label"))).toEqual(["Viewed src/pay.ts", "Viewed b.ts"]);
    fireEvent.click(within(walk).getByRole("button", { name: "Generated · 1 file · 2 lines", expanded: false }));
    expect(boxes().at(-1)?.closest("[role=treeitem]")?.textContent).toBe("package-lock.json+1−1");
    expect(within(walk).getByText("0 of 2 viewed")).toBeTruthy();
    // Marking it viewed still works, and the count stays with the files to read.
    fireEvent.click(within(walk).getByRole("checkbox", { name: "Viewed package-lock.json" }));
    expect(within(walk).getByText("0 of 2 viewed")).toBeTruthy();
    fireEvent.click(within(walk).getByRole("checkbox", { name: "Viewed b.ts" }));
    expect(within(walk).getByText("1 of 2 viewed")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    const yours = within(screen.getByRole("region", { name: "Overview tab" })).getByRole("complementary", {
      name: "Your review",
    });
    expect(yours.textContent).toContain("Files1 of 2 viewed");
  });

  it("shows in the header how many files are viewed and the minutes of the chapters not done", async () => {
    const file = (path: string): FileDiff => ({ ...changed, path, hunks: [] });
    const chapter = (title: string, paths: string[], minutes: number) => ({
      title,
      story: "",
      note: "",
      paths,
      minutes,
    });
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [],
        comments: [],
        signals: null,
        chapters: [
          chapter("The new client", ["client.ts"], 5),
          chapter("Payments move", ["pay.ts", "package-lock.json"], 3),
          chapter("Tests", ["pay.test.ts"], 0),
          // No longer in the pull request's diff, so nothing in it is left to read.
          chapter("Docs", ["README.md"], 2),
        ],
        walk: null,
      },
    };
    const view = (id: number, read: InboxPull["firstRead"]) => (
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(id, "waiting", { firstRead: read })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() =>
          Promise.resolve([file("client.ts"), file("pay.ts"), file("package-lock.json"), file("pay.test.ts")])
        }
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />
    );
    const { unmount } = render(view(41, firstRead));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const head = (await screen.findByRole("region", { name: "Review !41" })).querySelector("header") as HTMLElement;
    // The generated lock file counts in neither: three files to read, and its chapter is done with pay.ts alone.
    expect(await within(head).findByText("0 of 3 viewed · ~8 min left")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Viewed pay.ts" }));
    expect(within(head).getByText("1 of 3 viewed · ~5 min left")).toBeTruthy();
    // A skim chapter is no minutes, done or not.
    fireEvent.click(screen.getByRole("checkbox", { name: "Viewed pay.test.ts" }));
    expect(within(head).getByText("2 of 3 viewed · ~5 min left")).toBeTruthy();
    unmount();
    // Without a first read there are no chapters to time: the count alone.
    render(view(42, null));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const bare = (await screen.findByRole("region", { name: "Review !42" })).querySelector("header") as HTMLElement;
    expect(await within(bare).findByText("0 of 3 viewed")).toBeTruthy();
  });

  it("keeps the files you viewed in main, a changed one as not viewed, and says when they can't be kept", async () => {
    const markViewed = vi.fn(async () => undefined as void);
    const prev = window.moonvane;
    const kept = [
      { path: "a.ts", blob: "a1" },
      { path: "b.ts", blob: "old" },
    ];
    window.moonvane = {
      pulls: { viewed: async (p: { id: number }) => (p.id === 43 ? kept : []), markViewed },
    } as unknown as typeof window.moonvane;
    try {
      const file = (path: string, blob: string): FileDiff => ({ ...changed, path, blob });
      const view = (at?: ComponentProps<typeof PullsView>["at"]) => (
        <PullsView
          merge={noMerge}
          onMergeFailed={() => undefined}
          startStep={() => undefined}
          starting={[]}
          onReviewing={() => undefined}
          inbox={synced([pull(43, "waiting"), pull(44, "waiting")])}
          now={NOW}
          onSignIn={vi.fn()}
          onSyncNow={vi.fn()}
          diff={() => Promise.resolve([file("a.ts", "a1"), file("b.ts", "b2")])}
          iterations={noIterations}
          yours={noYours}
          at={at}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={noLines}
          threads={noThreads}
          post={noPost}
        />
      );
      const { rerender } = render(view());
      fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
      openFiles();
      const review = await screen.findByRole("region", { name: "Review !43" });
      const walk = within(await within(review).findByRole("navigation", { name: "Changed files" }));
      expect(await walk.findByText("1 of 2 viewed")).toBeTruthy();
      const viewedBox = (path: string) =>
        fireEvent.click(screen.getAllByRole("checkbox", { name: `Viewed ${path}` })[0] as HTMLElement);
      viewedBox("b.ts");
      const key = { organization: "contoso", repositoryId: "r-web-shop", id: 43 };
      expect(markViewed).toHaveBeenLastCalledWith(key, [expect.objectContaining({ path: "b.ts", blob: "b2" })], true);
      markViewed.mockRejectedValueOnce(new Error("disk full"));
      viewedBox("a.ts");
      expect(markViewed).toHaveBeenLastCalledWith(key, [expect.objectContaining({ path: "a.ts", blob: "a1" })], false);
      expect(await screen.findByText("Couldn't keep which files you viewed: disk full")).toBeTruthy();
      expect(walk.getByText("1 of 2 viewed")).toBeTruthy();
      // Another pull request with the same files, opened from the palette over this one.
      rerender(view({ open: { key: "contoso/44", asReviewer: true, thread: null } }));
      const other = await screen.findByRole("region", { name: "Review !44" });
      openFiles(other);
      expect(await within(other).findAllByText("0 of 2 viewed")).toHaveLength(2);
      expect(within(other).queryByText(/changed since/i)).toBeNull();
    } finally {
      window.moonvane = prev;
    }
  });

  it("keeps a chapter's minutes for its files outside a range of pushes until they are viewed", async () => {
    const file = (path: string): FileDiff => ({ ...changed, path, hunks: [] });
    const chapter = (title: string, paths: string[], minutes: number) => ({
      title,
      story: "",
      note: "",
      paths,
      minutes,
    });
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [],
        comments: [],
        signals: null,
        chapters: [chapter("The new client", ["client.ts"], 5), chapter("Payments move", ["pay.ts"], 3)],
        walk: null,
      },
    };
    const push = (id: number) => ({
      id,
      author: "Anna L.",
      created: "2026-12-16T11:00:00Z",
      head: `c${id}0000000`,
      commits: [],
      files: 1,
      paths: ["pay.ts"],
      reviewed: id === 1,
    });
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(43, "updated", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={(_, range) => Promise.resolve(range ? [file("pay.ts")] : [file("client.ts"), file("pay.ts")])}
        iterations={() => Promise.resolve([push(1), push(2)])}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Whole pull request/ }));
    openFiles();
    const head = (await screen.findByRole("region", { name: "Review !43" })).querySelector("header") as HTMLElement;
    expect(await within(head).findByText("0 of 2 viewed · ~8 min left")).toBeTruthy();
    const openRange = async () => {
      fireEvent.click(screen.getByRole("tab", { name: "Iterations · 2" }));
      fireEvent.keyDown(screen.getByRole("region", { name: "Iterations tab" }), { key: "Enter" });
      await within(screen.getByRole("navigation", { name: "Changed files" })).findByText("Iteration 1 → 2");
    };
    // client.ts is outside pushes 1 → 2, so it can't be viewed there, and its chapter's minutes stay.
    await openRange();
    expect(await within(head).findByText("0 of 1 viewed · ~8 min left")).toBeTruthy();
    // Viewed in the whole diff, it counts as read in the range too.
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Changed files" })).getByRole("button", { name: "All files" }),
    );
    fireEvent.click((await screen.findAllByRole("checkbox", { name: "Viewed client.ts" }))[0] as HTMLElement);
    expect(within(head).getByText("1 of 2 viewed · ~3 min left")).toBeTruthy();
    await openRange();
    expect(await within(head).findByText("0 of 1 viewed · ~3 min left")).toBeTruthy();
  });

  it("trees the walkthrough by chapter, then folder; a chapter's ring is done once its files are viewed", async () => {
    const file = (path: string): FileDiff => ({ ...changed, path, hunks: [] });
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [],
        comments: [{ path: "src/Cli/Commands/Backfill.cs", line: 3, text: "Can this run twice?" }],
        signals: null,
        chapters: [
          { title: "Settings", story: "", note: "", paths: ["src/Cli/Settings.cs"], minutes: 0 },
          {
            title: "The backfill command",
            story: "",
            note: "",
            paths: ["src/Cli/Commands/Backfill.cs", "src/Core/Scanning/Scanner.cs"],
            minutes: 6,
          },
        ],
        walk: null,
      },
    };
    const paths = ["src/Cli/Settings.cs", "src/Cli/Commands/Backfill.cs", "src/Core/Scanning/Scanner.cs", "README.md"];
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(7, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve(paths.map(file))}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const review = await screen.findByRole("region", { name: "Review !7" });
    const walk = await screen.findByRole("navigation", { name: "Changed files" });
    const rows = () =>
      within(walk)
        .getAllByRole("treeitem")
        .map((li) => li.textContent);
    // The open chapter (the first) shows its files as a tree; the other folds to its row. A file in no chapter follows.
    const files = { settings: ["src/Cli", "Settings.cs+1−1"], readme: "README.md+1−1" };
    const [first, second] = ["1 · Settingsskim", "2 · The backfill command6 min"];
    expect(rows()).toEqual([first, ...files.settings, second, files.readme]);
    fireEvent.click(within(walk).getByRole("button", { name: /The backfill command/, expanded: false }));
    const backfill = ["src", "Cli/Commands", "Backfill.cs+1−1", "Core/Scanning", "Scanner.cs+1−1"];
    expect(rows()).toEqual([first, second, ...backfill, files.readme]);
    // A press on the open one folds it, and another opens it again.
    fireEvent.click(within(walk).getByRole("button", { name: /The backfill command/, expanded: true }));
    expect(rows()).toEqual([first, second, files.readme]);
    fireEvent.click(within(walk).getByRole("button", { name: /The backfill command/, expanded: false }));
    expect(rows()).toEqual([first, second, ...backfill, files.readme]);
    // Claude's suggested comment marks its file with a Spark.
    const marked = within(walk).getByTitle("Claude suggests a comment");
    expect(marked.querySelector(".kd-spark")).toBeTruthy();
    expect(marked.closest("[role=treeitem]")?.textContent).toContain("Backfill.cs");
    const ring = () =>
      within(walk)
        .getByRole("checkbox", { name: "All viewed in 2 · The backfill command" })
        .parentElement?.querySelector(".kd-ring");
    expect(ring()?.getAttribute("data-state")).toBe("idle");
    fireEvent.click(within(walk).getByRole("checkbox", { name: "Viewed src/Cli/Commands/Backfill.cs" }));
    expect(ring()?.getAttribute("data-state")).toBe("idle");
    fireEvent.click(within(walk).getByRole("checkbox", { name: "Viewed src/Core/Scanning/Scanner.cs" }));
    expect(ring()?.getAttribute("data-state")).toBe("done");
    // V on a row's viewed box marks that file, not the first one not viewed.
    const backfillBox = within(walk).getByRole<HTMLInputElement>("checkbox", {
      name: "Viewed src/Cli/Commands/Backfill.cs",
    });
    fireEvent.keyDown(backfillBox, { key: "v" });
    expect(backfillBox.checked).toBe(false);
    // ⌘B from a row hides the walkthrough and leaves the focus in the review, so ⌘B shows it again.
    const row = within(walk).getByRole("button", { name: /Scanner\.cs/ });
    row.focus();
    fireEvent.keyDown(row, { key: "b", metaKey: true });
    expect(document.activeElement).toBe(review);
    fireEvent.keyDown(document.activeElement as Element, { key: "b", metaKey: true });
    expect(screen.getByRole("navigation", { name: "Changed files" })).toBeTruthy();
    // ⌘B hides the walkthrough, so the diffs take its width, and shows it again.
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
    fireEvent.keyDown(review, { key: "b", ctrlKey: true });
    expect(screen.getByRole("navigation", { name: "Changed files" })).toBeTruthy();
  });

  it("lists the files by folder instead of in Claude's order, the diffs with them, and remembers it", async () => {
    const chapter = (title: string, paths: string[]) => ({ title, story: "", note: "", paths, minutes: 3 });
    const paths = ["src/web/pay.ts", "src/api/pay.ts", "README.md", "src/web/package-lock.json", "src/web/cart.ts"];
    const read = {
      summary: "",
      order: paths.map((path) => ({ path, why: "" })),
      comments: [],
      signals: null,
      chapters: [chapter("Paying", ["src/web/pay.ts", "src/api/pay.ts"]), chapter("The rest", ["src/web/cart.ts"])],
      walk: null,
    };
    const view = (firstRead: InboxPull["firstRead"]) => (
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(7, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve(paths.map((path): FileDiff => ({ ...changed, path, hunks: [] })))}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />
    );
    const open = async (firstRead: InboxPull["firstRead"]) => {
      render(view(firstRead));
      fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
      openFiles();
      return within(await screen.findByRole("navigation", { name: "Changed files" }));
    };
    const diffs = () =>
      within(screen.getByRole("region", { name: "Diffs" }))
        .getAllByRole("article")
        .map((a) => a.getAttribute("aria-label"));
    const walk = await open({ state: "read", read });
    const pressed = () => walk.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(pressed()).toEqual(["Suggested⇧C"]);
    expect(diffs()).toEqual([
      "src/web/pay.ts",
      "src/api/pay.ts",
      "src/web/cart.ts",
      "README.md",
      "src/web/package-lock.json",
    ]);

    fireEvent.click(walk.getByRole("button", { name: "Folders" }));
    expect(pressed()).toEqual(["Folders"]);
    expect(walk.queryByRole("button", { name: /Paying/ })).toBeNull();
    // The generated file stays last, under its own row.
    fireEvent.click(walk.getByRole("button", { name: /^Generated/ }));
    const inFolders = ["src/api/pay.ts", "src/web/cart.ts", "src/web/pay.ts", "README.md", "src/web/package-lock.json"];
    expect(diffs()).toEqual(inFolders);
    expect(walk.getAllByRole("checkbox", { name: /^Viewed / }).map((c) => c.getAttribute("aria-label"))).toEqual(
      inFolders.map((path) => `Viewed ${path}`),
    );
    // V goes down the list as it stands: the first file not viewed.
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !7" }), { key: "v" });
    expect(walk.getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/api/pay.ts" }).checked).toBe(true);

    // A folder folds its rows, not its diffs nor the generated files' folder, and stays folded while the tree is hidden.
    fireEvent.click(walk.getByRole("button", { name: "web", expanded: true }));
    expect(walk.queryByRole("checkbox", { name: "Viewed src/web/pay.ts" })).toBeNull();
    expect(walk.getByRole("checkbox", { name: "Viewed src/api/pay.ts" })).toBeTruthy();
    expect(walk.getByRole("checkbox", { name: "Viewed src/web/package-lock.json" })).toBeTruthy();
    expect(diffs()).toEqual(inFolders);
    const review = screen.getByRole("region", { name: "Review !7" });
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^web/, expanded: false }));
    expect(screen.getByRole("button", { name: "web", expanded: true })).toBeTruthy();

    // Another review opens the same way, until you pick Claude's order again.
    cleanup();
    const again = await open({ state: "read", read });
    expect(diffs()).toEqual(inFolders);
    fireEvent.click(again.getByRole("button", { name: /^Suggested/ }));
    expect(diffs()[0]).toBe("src/web/pay.ts");

    // Without a first read there is no order to suggest: the folders, and no switch.
    cleanup();
    const unread = await open(null);
    expect(diffs()).toEqual(inFolders);
    expect(unread.queryByRole("button", { name: "Suggested" })).toBeNull();
  });

  it("shows a context rail beside the diffs that follows the file in view; ⌘\\ hides it; ticks survive a reload", async () => {
    const backfill: FileDiff = {
      ...changed,
      path: "src/Cli/Backfill.cs",
      hunks: [
        {
          oldStart: 1,
          oldLines: 0,
          newStart: 1,
          newLines: 1,
          section: "",
          lines: [{ kind: "add", new: 1, text: "public sealed class SensitiveAuditBackfill" }],
        },
      ],
    };
    const program: FileDiff = {
      ...changed,
      path: "src/Program.cs",
      hunks: [
        {
          oldStart: 40,
          oldLines: 0,
          newStart: 41,
          newLines: 1,
          section: "",
          lines: [{ kind: "add", new: 41, text: "app.Add<SensitiveAuditBackfill>();" }],
        },
      ],
    };
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [{ path: "src/Cli/Backfill.cs", why: "--fresh deletes marks first, so it is the risky path." }],
        comments: [],
        signals: null,
        chapters: [
          {
            title: "The backfill command",
            story: "A new CLI verb.",
            note: "Limit counts distinct texts. --fresh can't run with the Worker up.",
            paths: ["src/Cli/Backfill.cs", "src/Program.cs"],
            minutes: 6,
          },
        ],
        walk: null,
      },
    };
    const view = () => (
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(7, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([backfill, program])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve([thread(4, "src/Program.cs", 41, "Register it by name?")])}
        post={noPost}
      />
    );
    // A window wide enough for the rail beside the tree (1280px or more).
    const jsdomWindow = window.matchMedia;
    window.matchMedia = windowOf(false);
    onTestFinished(() => {
      window.matchMedia = jsdomWindow;
    });
    const { unmount } = render(view());
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const review = await screen.findByRole("region", { name: "Review !7" });
    await screen.findByRole("article", { name: "src/Program.cs" });
    let rail = screen.getByRole("complementary", { name: "Context" });
    // The first file: Claude's why, the chapter's note as checks, and where its class is used.
    expect(within(rail).getByRole("region", { name: "This file" }).textContent).toContain("the risky path");
    const checks = within(rail).getAllByRole("checkbox");
    expect(checks.map((c) => c.closest("label")?.textContent)).toEqual([
      "Limit counts distinct texts.",
      "--fresh can't run with the Worker up.",
    ]);
    expect(within(rail).getByRole("region", { name: "Used in this PR" }).textContent).toBe(
      "Used in this PRProgram.cs:41",
    );
    expect(within(rail).queryByRole("region", { name: "Threads on this file" })).toBeNull();
    fireEvent.click(checks[1] as HTMLElement);
    // A use goes to its line in the other file, which takes the focus.
    const shown: Element[] = [];
    const jsdomScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    onTestFinished(() => {
      Element.prototype.scrollIntoView = jsdomScroll;
    });
    const other = screen.getByRole("article", { name: "src/Program.cs" });
    fireEvent.click(within(rail).getByTitle("SensitiveAuditBackfill in src/Program.cs, line 41"));
    expect(focusedFile()).toBe("src/Program.cs");
    expect(shown.at(-1)).toBe(codeLine(41, { within: other }));
    // Focus in the next file moves the rail to it: no why, and its thread.
    const diffs = screen.getByRole("region", { name: "Diffs" });
    act(() => within(diffs).getByRole("article", { name: "src/Program.cs" }).focus());
    expect(within(rail).queryByRole("region", { name: "This file" })).toBeNull();
    const threads = within(rail).getByRole("region", { name: "Threads on this file" });
    expect(threads.textContent).toContain("Register it by name?");
    expect(within(rail).queryByRole("region", { name: "Used in this PR" })).toBeNull();
    // Its card goes to the thread under the line, whose first button takes the focus.
    fireEvent.click(within(threads).getByRole("button"));
    const under = shown.at(-1) as HTMLElement;
    expect(other.contains(under)).toBe(true);
    expect(under.getAttribute("aria-label")).toBe("Thread 4");
    expect(document.activeElement).toBe(within(under).getAllByRole("button")[0]);
    // The overview ruler follows it too, hidden rail or not.
    const marked = () => [...review.querySelectorAll(".kd-ruler [title]")].map((m) => m.getAttribute("title"));
    expect(marked()).toEqual(["change 1 · line 41", "thread · line 41"]);
    // ⌘\ hides the rail and shows it again.
    fireEvent.keyDown(review, { key: "\\", metaKey: true });
    expect(screen.queryByRole("complementary", { name: "Context" })).toBeNull();
    fireEvent.keyDown(review, { key: "\\", ctrlKey: true });
    rail = screen.getByRole("complementary", { name: "Context" });
    // A Swedish Mac types \\ with ⌥⇧7, so ⌘⌥⇧\\ counts too.
    fireEvent.keyDown(review, { key: "\\", code: "Digit7", metaKey: true, altKey: true, shiftKey: true });
    expect(screen.queryByRole("complementary", { name: "Context" })).toBeNull();
    fireEvent.keyDown(review, { key: "\\", metaKey: true });
    // The tick is kept with the pull request's drafts, so a new window shows it ticked.
    unmount();
    render(view());
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/Program.cs" });
    rail = screen.getByRole("complementary", { name: "Context" });
    expect(
      within(rail)
        .getAllByRole<HTMLInputElement>("checkbox")
        .map((c) => c.checked),
    ).toEqual([false, true]);
  });

  it("starts the context rail hidden where the diffs would be cramped, and ⌘\\ still shows it", async () => {
    const wide = window.matchMedia;
    // 960–1279px: wide enough for the tree, too narrow for the rail beside it as well.
    window.matchMedia = (media: string) => windowOf(media.includes("1279px"))(media);
    try {
      render(
        <PullsView
          merge={noMerge}
          onMergeFailed={() => undefined}
          startStep={() => undefined}
          starting={[]}
          onReviewing={() => undefined}
          inbox={synced([pull(7, "waiting")])}
          now={NOW}
          onSignIn={vi.fn()}
          onSyncNow={vi.fn()}
          diff={() => Promise.resolve([changed])}
          iterations={noIterations}
          yours={noYours}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={noLines}
          threads={noThreads}
          post={noPost}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
      openFiles();
      const review = await screen.findByRole("region", { name: "Review !7" });
      await screen.findByRole("article", { name: "src/pay.ts" });
      expect(screen.queryByRole("complementary", { name: "Context" })).toBeNull();
      fireEvent.keyDown(review, { key: "\\", metaKey: true });
      expect(screen.getByRole("complementary", { name: "Context" })).toBeTruthy();
      // From a divider that goes away, the review keeps the focus, so its keys still work.
      const from = (what: RegExp, key: Partial<KeyboardEvent>) => {
        const divider = screen.getByRole("separator", { name: what });
        divider.focus();
        fireEvent.keyDown(divider, key);
        expect(divider.isConnected).toBe(false);
        expect(document.activeElement).toBe(review);
      };
      from(/^Resize context/, { key: "\\", metaKey: true });
      from(/^Resize file list/, { key: "Z", shiftKey: true });
      fireEvent.keyDown(review, { key: "Escape" });
      from(/^Resize file list/, { key: "b", metaKey: true });
    } finally {
      window.matchMedia = wide;
    }
  });

  it("hides the walkthrough, the rail and the tabs in zen mode (⇧Z), kept per review; ⇧Z or Esc brings them back", async () => {
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [],
        comments: [],
        signals: null,
        chapters: [{ title: "Retries", story: "", note: "", paths: ["src/pay.ts", "src/card.ts"], minutes: 3 }],
        walk: null,
      },
    };
    const onReviewing = vi.fn();
    const view = () => (
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={onReviewing}
        inbox={synced([pull(759, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed, { ...changed, path: "src/card.ts" }])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />
    );
    const jsdomWindow = window.matchMedia;
    window.matchMedia = windowOf(false);
    onTestFinished(() => {
      window.matchMedia = jsdomWindow;
    });
    const { unmount } = render(view());
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    let review = await screen.findByRole("region", { name: "Review !759" });
    await screen.findByRole("article", { name: "src/card.ts" });
    const panels = () =>
      [
        screen.queryByRole("navigation", { name: "Changed files" }),
        screen.queryByRole("complementary", { name: "Context" }),
        screen.queryByRole("tablist", { name: "Review" }),
      ].map((p) => p !== null);
    const zen = () => onReviewing.mock.lastCall?.[0]?.zen;
    expect([panels(), zen()]).toEqual([[true, true, true], false]);
    // From a row of the walkthrough, which hides, the focus goes to the review, so its keys still work.
    const row = within(screen.getByRole("navigation", { name: "Changed files" })).getByRole("button", {
      name: /card\.ts/,
    });
    row.focus();
    fireEvent.keyDown(row, { key: "Z", shiftKey: true });
    expect(document.activeElement).toBe(review);
    // One line: the id, the title, where you are, and the way out.
    const head = within(review).getByRole("heading", { name: "Change 759" }).closest("header") as HTMLElement;
    expect([panels(), zen()]).toEqual([[false, false, false], true]);
    expect(head.textContent).toBe("!759Change 759zen · 0 of 2 viewed · chapter 1/1Leave zen⇧Z");
    expect(screen.getByRole("contentinfo").textContent).toContain("Escleave zen");
    // A z alone still starts zc and zo, and doesn't leave zen.
    fireEvent.keyDown(review, { key: "z" });
    fireEvent.keyDown(review, { key: "c" });
    expect(zen()).toBe(true);
    fireEvent.keyDown(review, { key: "Z", shiftKey: true });
    expect([panels(), zen()]).toEqual([[true, true, true], false]);
    // Kept when you switch tabs, and Esc leaves zen before it leaves the review.
    fireEvent.keyDown(review, { key: "Z", shiftKey: true });
    fireEvent.keyDown(review, { key: "Tab" });
    expect(screen.getByRole("contentinfo").textContent).toContain("leave zen");
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    await screen.findByRole("article", { name: "src/card.ts" });
    expect([panels(), zen()]).toEqual([[false, false, false], true]);
    fireEvent.keyDown(review, { key: "Escape" });
    expect([panels(), zen()]).toEqual([[true, true, true], false]);
    expect(screen.getByRole("region", { name: "Review !759" })).toBe(review);
    // Kept per review while the app runs: the same review opens in zen again.
    fireEvent.keyDown(review, { key: "Z", shiftKey: true });
    unmount();
    render(view());
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    review = await screen.findByRole("region", { name: "Review !759" });
    // On Overview; zen hides the tabs, but ⇥ still steps to Files.
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    await screen.findByRole("article", { name: "src/card.ts" });
    expect([panels(), zen()]).toEqual([[false, false, false], true]);
    fireEvent.click(screen.getByRole("button", { name: /^Leave zen/ }));
    expect([panels(), zen()]).toEqual([[true, true, true], false]);
  });

  it("does nothing more in zen mode below 960px, where the review is one column already", async () => {
    const narrow = window.matchMedia;
    window.matchMedia = windowOf(true);
    onTestFinished(() => {
      window.matchMedia = narrow;
    });
    const onBack = vi.fn();
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={onBack}
        inbox={synced([pull(760, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const review = await screen.findByRole("region", { name: "Review !760" });
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.keyDown(review, { key: "Z", shiftKey: true });
    expect(screen.getByRole("tablist", { name: "Review" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Leave zen/ })).toBeNull();
    // Esc goes back to the pull requests, as it does out of zen.
    fireEvent.keyDown(review, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Review !760" })).toBeNull();
  });

  it("keeps V to the chapter's files, and the open chapter in range when a new read has fewer", async () => {
    const file = (path: string): FileDiff => ({ ...changed, path, hunks: [] });
    const chapter = (title: string, paths: string[]) => ({ title, story: "", note: "", paths, minutes: 1 });
    const readWith = (chapters: ReturnType<typeof chapter>[]): InboxPull["firstRead"] => ({
      state: "read",
      read: { summary: "", order: [], comments: [], signals: null, chapters, walk: null },
    });
    const two = readWith([chapter("First", ["a.ts"]), chapter("Second", ["b.ts"])]);
    const view = (firstRead: InboxPull["firstRead"]) => (
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([file("a.ts"), file("b.ts")])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />
    );
    const { rerender } = render(view(two));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const review = await screen.findByRole("region", { name: "Review !1" });
    await screen.findByRole("article", { name: "a.ts" });
    fireEvent.keyDown(review, { key: "]" });
    fireEvent.keyDown(review, { key: "]" });
    readChapter();
    // Narrowed to Second: V marks its file, not the first one not viewed in the whole pull request.
    fireEvent.keyDown(review, { key: "v" });
    const diffs = screen.getByRole("region", { name: "Diffs" });
    const box = (path: string) => within(diffs).getByRole<HTMLInputElement>("checkbox", { name: `Viewed ${path}` });
    expect(box("b.ts").checked).toBe(true);
    rerender(view(readWith([chapter("Only", ["a.ts", "b.ts"])])));
    expect(screen.getByRole("region", { name: "This chapter" }).textContent).toContain("Chapter 1 of 1");
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("lists every thread in the Threads tab: filters, J/K, R replies, ↵ shows it in Files", async () => {
    const said = (author: string, text: string) => ({ id: 1, author, text, published: "2026-12-16T11:20:00Z" });
    const thread = (
      id: number,
      status: PullThread["status"],
      line: number | null,
      ...comments: ReturnType<typeof said>[]
    ) => ({ id, status, path: line === null ? null : "src/pay.ts", line, removed: false, comments }) as PullThread;
    const threads = [
      thread(1, "fixed", null, said("Mira K.", "Link the work item.")),
      thread(2, "active", 3, said("Jonas B.", "Retry once?"), said("Sam K", "Twice.")),
    ];
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve(threads)}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.click(await screen.findByRole("tab", { name: "Threads · 2" }));
    const list = screen.getByRole("navigation", { name: "Threads" });
    // Open first, then resolved, each its own group.
    expect(
      within(list)
        .getAllByRole("region")
        .map((g) => g.getAttribute("aria-label")),
    ).toEqual(["Open", "Resolved"]);
    expect(within(list).getByRole("button", { name: "Open · 1" })).toBeTruthy();
    // The picked one shows its lines as they are now, and its comments.
    let open = screen.getByRole("region", { name: "Thread on pay.ts:3" });
    expect(open.textContent).toContain("retry(() => pay(card))");
    expect(open.textContent).toContain("Twice.");
    // Its lines are coloured as Files colours them.
    await waitFor(() =>
      expect(open.querySelector('.kd-threads-lines .kd-code[data-kind="function"]')?.textContent).toBe("retry"),
    );
    const tab = screen.getByRole("region", { name: "Threads tab" });
    fireEvent.keyDown(tab, { key: "j" });
    open = screen.getByRole("region", { name: "Thread on The pull request" });
    expect(open.textContent).toContain("Link the work item.");
    // Mine: the threads you wrote in (Sam K is "me" in these pull requests).
    fireEvent.click(within(list).getByRole("button", { name: "Mine" }));
    expect(within(list).queryByRole("region", { name: "Resolved" })).toBeNull();
    fireEvent.keyDown(tab, { key: "r" });
    expect(screen.getByRole("textbox", { name: "Reply in thread 2" })).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("region", { name: "Thread on pay.ts:3" })).getByRole("button", {
        name: /^Show in Files/,
      }),
    );
    expect(screen.getByRole("tab", { name: "Files · 1" }).getAttribute("aria-selected")).toBe("true");
    expect(focusedFile()).toBe("src/pay.ts");
    // Of a file marked viewed, which folds, it opens the lines the thread is on.
    const inFile = () => within(screen.getByRole("article", { name: "src/pay.ts" })).queryByText("Twice.");
    fireEvent.keyDown(document.activeElement as Element, { key: "v" });
    expect(inFile()).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Threads · 2" }));
    fireEvent.click(screen.getByRole("button", { name: /^Show in Files/ }));
    expect(focusedFile()).toBe("src/pay.ts");
    expect(inFile()).toBeTruthy();
  });

  it("steps the review's tabs with ⇥ and ⇧⇥, and the Threads filters with [ and ], leaving a text box's Tab alone", async () => {
    const threads = [
      thread(1, null, null, "Link the work item.", { status: "fixed" }),
      thread(2, "src/pay.ts", 3, "Retry once?"),
    ];
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve(threads)}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    await screen.findByRole("tab", { name: "Threads · 2" });
    const picked = () => screen.getByRole("tab", { selected: true }).textContent;
    const tabs = screen.getByRole("tablist", { name: "Review" });
    // The key's chip stands beside the tabs, not among them.
    expect(within(tabs).queryByText("⇥")).toBeNull();
    expect(within(tabs.parentElement as HTMLElement).getByText("⇥").tagName).toBe("KBD");
    // From Files, wrapping round both ways; the focus stays in the review, so the next Tab steps again.
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), { key: "Tab" });
    expect(picked()).toBe("Threads · 2");
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(picked()).toBe("Iterations · 0");
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(picked()).toBe("Overview");
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    expect(picked()).toBe("Iterations · 0");
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
    expect(picked()).toBe("Threads · 2");

    const list = screen.getByRole("navigation", { name: "Threads" });
    const filter = () => within(list).getByRole("button", { pressed: true, name: /·/ }).textContent;
    expect(within(list).getByText("[ ]").tagName).toBe("KBD");
    const tab = screen.getByRole("region", { name: "Threads tab" });
    expect(filter()).toBe("All · 2");
    fireEvent.keyDown(tab, { key: "]" });
    expect(filter()).toBe("Open · 1");
    fireEvent.keyDown(tab, { key: "[" });
    expect(filter()).toBe("All · 2");
    // Swerty types [ with ⌥.
    fireEvent.keyDown(tab, { key: "[", altKey: true });
    expect(filter()).toBe("Resolved · 1");
    fireEvent.keyDown(tab, { key: "]" });
    expect(filter()).toBe("All · 2");

    // In a box, Tab and the brackets are the box's.
    fireEvent.keyDown(tab, { key: "r" });
    const box = screen.getByRole("textbox", { name: "Reply in thread 2" });
    fireEvent.keyDown(box, { key: "Tab" });
    fireEvent.keyDown(box, { key: "]" });
    expect(picked()).toBe("Threads · 2");
    expect(filter()).toBe("All · 2");
  });

  it("counts a file's open threads and your drafts on its row, not the settled ones nor those on the whole one", async () => {
    const draft = { path: "src/pay.ts", line: 3, removed: false, text: "Log this", head: null };
    localStorage.setItem("kladler.pullDrafts", JSON.stringify({ "contoso/r-web-shop/1201": [draft] }));
    onTestFinished(() => localStorage.clear());
    const threads = [
      thread(1, "src/pay.ts", 3, "Retry once?"),
      thread(2, "src/pay.ts", 3, "Done", { status: "fixed" }),
      thread(3, null, null, "Nice work"),
    ];
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1201, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve(threads)}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const walk = await screen.findByRole("navigation", { name: "Changed files" });
    expect((await within(walk).findByTitle("2 comments")).closest("[role=treeitem]")?.textContent).toBe("pay.ts2+1−1");
  });

  it("resolves a thread with X, keeps it for Post, and sends it with the vote", async () => {
    const thread = {
      id: 2,
      status: "active",
      path: "src/pay.ts",
      line: 3,
      removed: false,
      iteration: null,
      comments: [{ id: 1, author: "Jonas B.", text: "Retry once?", published: "2026-12-16T11:20:00Z" }],
    } as PullThread;
    const post = vi.fn((..._: unknown[]) =>
      Promise.resolve<PostOutcome>({ posted: 0, settled: 1, error: null, unsure: false }),
    );
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve([thread])}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.click(await screen.findByRole("tab", { name: "Threads · 1" }));
    const tab = screen.getByRole("region", { name: "Threads tab" });
    fireEvent.keyDown(tab, { key: "x" });
    expect(tab.textContent).toContain("Resolved when you post.");
    expect(within(screen.getByRole("navigation", { name: "Threads" })).getByText("resolving")).toBeTruthy();
    // Kept like a draft: nothing went to Azure DevOps yet.
    expect(post).not.toHaveBeenCalled();
    fireEvent.keyDown(tab, { key: "Enter", metaKey: true });
    const first = await screen.findByRole("dialog", { name: "Finish review of !1" });
    expect(within(first).getByRole("listitem").textContent).toBe("Thread on pay.ts:3Resolve this threadJumpRemove");
    // Jump shows the thread in Files.
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    fireEvent.click(within(first).getByRole("button", { name: "Jump" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(scrolled.mock.contexts.at(-1)).toBe(screen.getByRole("region", { name: "Thread 2" }));
    scrolled.mockRestore();
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), { key: "Enter", metaKey: true });
    const sheet = await screen.findByRole("dialog", { name: "Finish review of !1" });
    fireEvent.click(within(sheet).getByRole("radio", { name: /^ApproveThe changes/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 1 thread and vote/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledWith(expect.anything(), [], [{ thread: 2, status: "fixed" }], "approve", {
      read: "abc",
    });
    fireEvent.click(screen.getByRole("tab", { name: "Threads · 1" }));
    expect(screen.getByRole("region", { name: "Threads tab" }).textContent).not.toContain("Resolved when you post.");
  });

  it("settles a thread from its buttons, takes it back there or in the sheet, and says when it can't be kept", async () => {
    const thread = (id: number, status: string, text: string) =>
      ({
        ...{ id, status, path: "src/pay.ts", line: 3, removed: false, iteration: null },
        comments: [{ id: 1, author: "Jonas B.", text, published: "2026-12-16T11:20:00Z" }],
      }) as PullThread;
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve([thread(2, "active", "Retry once?"), thread(3, "active", "Log it?")])}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.click(await screen.findByRole("tab", { name: "Threads · 2" }));
    const tab = screen.getByRole("region", { name: "Threads tab" });
    const list = screen.getByRole("navigation", { name: "Threads" });
    const press = (name: RegExp) => fireEvent.click(within(tab).getByRole("button", { name }));
    fireEvent.click(within(list).getByRole("button", { name: /Log it\?/ }));
    press(/^Won't fix/);
    expect(tab.textContent).toContain("Marked won't fix when you post.");
    press(/^Undo/);
    expect(tab.textContent).not.toContain("when you post.");
    press(/^Resolve(?!d)/);
    expect(tab.textContent).toContain("Resolved when you post.");

    fireEvent.keyDown(tab, { key: "Enter", metaKey: true });
    const sheet = await screen.findByRole("dialog", { name: "Finish review of !1" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Remove" }));
    expect(within(sheet).queryByRole("listitem")).toBeNull();
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(tab.textContent).not.toContain("when you post.");

    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("The quota has been exceeded.");
    });
    press(/^Resolve(?!d)/);
    full.mockRestore();
    expect(await screen.findByText("Couldn't keep your thread states: The quota has been exceeded.")).toBeTruthy();
  });

  it("compares pushes in the Iterations tab, from the one you reviewed, and opens them in Files", async () => {
    const push = (id: number, reviewed: boolean, commits: string[]) => ({
      id,
      author: "Anna L.",
      created: "2026-12-16T11:00:00Z",
      head: `c${id}0000000`,
      commits: commits.map((message, i) => ({ id: `${id}${i}abcdef0`, message })),
      files: commits.length,
      paths: id === 2 ? ["src/retry.ts"] : [],
      reviewed,
    });
    const diff = vi.fn((_: unknown, range?: { from: number; to: number }) =>
      Promise.resolve(range ? [{ ...changed, path: "src/retry.ts" }] : [changed]),
    );
    const threads = () =>
      Promise.resolve([
        { id: 9, status: "active", path: "src/retry.ts", line: 1, removed: false, comments: [], iteration: 1 },
      ] as PullThread[]);
    const pushRead = vi.fn((_: unknown, _range: { from: number; to: number }) =>
      Promise.resolve({
        summary: "Makes the retry base configurable.",
        threads: [
          {
            thread: 9,
            answered: "no" as const,
            note: "The default is still 60s.",
            reply: "The default still waits 60s.",
          },
        ],
      }),
    );
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "updated")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={() =>
          Promise.resolve([push(1, true, ["Retry payments"]), push(2, false, ["Make it configurable", "Log ids"])])
        }
        pushRead={pushRead}
        lines={noLines}
        threads={threads}
        post={noPost}
        yours={noYours}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Whole pull request/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.click(await screen.findByRole("tab", { name: "Iterations · 2" }));
    const pushes = screen.getByRole("navigation", { name: "Pushes" });
    expect(
      within(pushes)
        .getAllByRole("listitem")
        .map((b) => b.textContent?.slice(0, 12)),
    ).toEqual(["2Iteration 2", "1Iteration 1", "·mainThe bas"]);
    expect(pushes.textContent).toContain("new since your review");
    expect(pushes.textContent).toContain("Comparing 1 → 2 · only what changed since you reviewed");
    const open = screen.getByRole("region", { name: "Iteration 2" });
    expect(within(open).getByRole("region", { name: "Commits" }).textContent).toContain("Log ids");
    expect(await within(open).findByText("src/retry.ts")).toBeTruthy();
    expect(within(open).getByRole("region", { name: "Threads on these files" }).textContent).toContain(
      "src/retry.ts:1",
    );
    // Written on push 1, and push 2 changed its file.
    expect(within(open).getByRole("region", { name: "Threads on these files" }).textContent).toContain("changed since");
    expect(diff).toHaveBeenLastCalledWith(expect.anything(), { from: 1, to: 2 });
    // Claude's read of the TO push against FROM, asked once for the range.
    expect((await within(open).findByRole("region", { name: "What this push changed" })).textContent).toContain(
      "Makes the retry base configurable.",
    );
    expect(pushRead).toHaveBeenCalledWith(expect.anything(), { from: 1, to: 2 });
    // J to the target branch, F makes it FROM: every change since the PR was opened.
    const tab = screen.getByRole("region", { name: "Iterations tab" });
    fireEvent.keyDown(tab, { key: "j" });
    fireEvent.keyDown(tab, { key: "j" });
    fireEvent.keyDown(tab, { key: "f" });
    expect(pushes.textContent).toContain("Comparing main → 2");
    // An older TO: Claude's copy is at the latest push, so it reads none, and says why.
    fireEvent.keyDown(tab, { key: "k" });
    fireEvent.keyDown(tab, { key: "t" });
    expect(screen.getByRole("region", { name: "Iteration 1" }).textContent).toContain(
      "Claude reads only up to the latest push",
    );
    expect(pushRead.mock.calls.some(([, r]) => r.to === 1)).toBe(false);
    fireEvent.keyDown(tab, { key: "k" });
    fireEvent.keyDown(tab, { key: "t" });
    fireEvent.keyDown(tab, { key: "Enter" });
    const walk = await screen.findByRole("navigation", { name: "Changed files" });
    expect(walk.textContent).toContain("Iteration main → 2");
    expect(diff).toHaveBeenLastCalledWith(expect.anything(), { from: 0, to: 2 });
    fireEvent.click(within(walk).getByRole("button", { name: "All files" }));
    await waitFor(() => expect(diff.mock.lastCall?.length).toBe(1));
    // In Threads, Claude's note on the thread from the same read, and its reply as your draft.
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    const note = await screen.findByRole("region", { name: "Claude's note on this thread" });
    expect(note.textContent).toContain("Not answered yet. The default is still 60s.");
    fireEvent.click(within(note).getByRole("button", { name: "Turn into a reply" }));
    expect(screen.getByText("The default still waits 60s.").closest("article")?.textContent).toContain("draft reply");
  });

  it("keeps J/K/F/T/Enter/A shortcuts working after clicking a push row in Iterations", async () => {
    const push = (id: number, reviewed: boolean) => ({
      id,
      author: "Anna L.",
      created: "2026-12-16T11:00:00Z",
      head: `c${id}0000000`,
      commits: [{ id: `${id}0abcdef0`, message: `Commit ${id}` }],
      files: 1,
      paths: ["src/pay.ts"],
      reviewed,
    });
    const diff = vi.fn((_: unknown, range?: { from: number; to: number }) =>
      Promise.resolve(range ? [{ ...changed, path: "src/retry.ts" }] : [changed]),
    );
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "updated")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={() => Promise.resolve([push(1, true), push(2, false)])}
        pushRead={() => Promise.resolve({ summary: "Summary", threads: [] })}
        lines={noLines}
        threads={() => Promise.resolve([])}
        post={noPost}
        yours={noYours}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Whole pull request/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.click(await screen.findByRole("tab", { name: "Iterations · 2" }));
    const pushes = screen.getByRole("navigation", { name: "Pushes" });
    const row1 = within(pushes).getByRole("button", { name: /Iteration 1/ });
    // Clicking a push row moves focus to that <button>; single-key shortcuts must not deadlock.
    fireEvent.click(row1);
    row1.focus();
    // J moves to base branch (main), F sets FROM = main.
    fireEvent.keyDown(row1, { key: "j" });
    fireEvent.keyDown(row1, { key: "f" });
    expect(pushes.textContent).toContain("Comparing main → 2");
    // K moves back to Iteration 1, T sets TO = 1.
    fireEvent.keyDown(row1, { key: "k" });
    fireEvent.keyDown(row1, { key: "t" });
    expect(pushes.textContent).toContain("Comparing main → 1");
    // Enter from the focused push row opens the compared range in Files.
    fireEvent.keyDown(row1, { key: "Enter" });
    const walk = await screen.findByRole("navigation", { name: "Changed files" });
    expect(walk.textContent).toContain("Iteration main → 1");
    expect(diff).toHaveBeenLastCalledWith(expect.anything(), { from: 0, to: 1 });
    // Return to Iterations, click a push row again, and verify A opens all changes.
    fireEvent.click(screen.getByRole("tab", { name: "Iterations · 2" }));
    const pushesAgain = screen.getByRole("navigation", { name: "Pushes" });
    const row2 = within(pushesAgain).getByRole("button", { name: /Iteration 2/ });
    fireEvent.click(row2);
    row2.focus();
    // Enter on an action button ("All changes") stays with the button instead of opening the narrowed range.
    const allChanges = within(pushesAgain).getByRole("button", { name: /All changes/ });
    allChanges.focus();
    const enterOnAction = fireEvent.keyDown(allChanges, { key: "Enter" });
    expect(enterOnAction).toBe(true);
    // A from a focused push row opens all changes.
    row2.focus();
    fireEvent.keyDown(row2, { key: "a" });
    await waitFor(() => expect(diff.mock.lastCall?.length).toBe(1));
  });

  it("sums the pull request up in the Overview: the first read, where to look, what changed, your review", async () => {
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "Adds retries to payments.",
        order: [{ path: "src/pay.ts", why: "The change." }],
        comments: [{ path: "src/pay.ts", line: 3, text: "Can `charge()` run twice?" }],
        signals: { minutes: 25, likelyBugs: 1, testsAdded: true },
        chapters: [{ title: "Payments retry", story: "", note: "", paths: ["src/pay.ts"], minutes: 5 }],
        walk: null,
      },
    };
    const about = {
      description: "<details><summary>How to test</summary>\n\nPay with a card.\n\n</details>",
      workItems: [],
      titlesError: null,
    };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting", { firstRead, about })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
        yours={noYours}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    const overview = screen.getByRole("region", { name: "Overview tab" });
    expect(overview.textContent).toContain("Adds retries to payments.");
    const look = within(overview).getByRole("region", { name: "Where to look" });
    expect(look.textContent).toContain("pay.ts:3Can charge() run twice?");
    expect(within(look).getByText("charge()").tagName).toBe("CODE");
    expect(within(overview).getByRole("region", { name: "What changed" }).textContent).toBe(
      "What changedPayments retry1 file+1−1",
    );
    const yours = within(overview).getByRole("complementary", { name: "Your review" });
    expect(yours.textContent).toContain("Files0 of 1 viewedTime~5 min left");
    expect(yours.textContent).toContain("VoteNo vote yet");
    // ↵ on a fold in the description opens the fold.
    const fold = within(overview).getByText("How to test");
    expect(fireEvent.keyDown(fold, { key: "Enter" })).toBe(true);
    expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
    // ↵ starts with the riskiest file: Files, at the first in Claude's order.
    fireEvent.keyDown(overview, { key: "Enter" });
    expect(screen.getByRole("tab", { name: "Files · 1" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(focusedFile()).toBe("src/pay.ts"));
  });

  it("tallies Claude's suggestions and your drafts, and lists the keys for what has the focus", async () => {
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [],
        comments: [
          { path: "src/pay.ts", line: 3, text: "Log the retry." },
          { path: "src/pay.ts", line: 40, text: "Off screen." },
        ],
        signals: null,
        chapters: null,
        walk: null,
      },
    };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(21, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    const tally = () => screen.getByText(/^Your review:/).parentElement?.textContent;
    expect(tally()).toBe("Claude has 2 suggestions in this PR · N next suggestionYour review: 0 comments drafted");
    fireEvent.click(screen.getAllByRole("button", { name: /^Add to my review/ })[0] as HTMLElement);
    expect(tally()).toBe("Claude has 1 suggestion in this PR · N next suggestionYour review: 1 comment drafted");
    expect(screen.getByRole("button", { name: /^Finish review/ }).textContent).toBe("Finish review1 draftCtrl⇧↵");
    const foot = () => [...document.querySelectorAll(".kd-keys-bar-hints > span")].map((k) => k.textContent);
    // The review itself has the focus: the diffs' keys, at most five.
    expect(foot()).toEqual(["Vviewed", "Nnext suggestion", "Ctrl⇧↵finish review", "Escpull requests"]);
    fireEvent.click(screen.getByRole("button", { name: /^Suggested comment/ }));
    act(() => screen.getByRole("button", { name: /^Add to my review/ }).focus());
    expect(foot()).toEqual(["Aadd", "Eedit", "Xdiscard", "Nnext"]);
    // X takes the card away with the focus in it: the cursor is on its line, and the foot lists the line's keys.
    fireEvent.keyDown(screen.getByRole("button", { name: /^Add to my review/ }), { key: "x" });
    expect(foot()[0]).toBe("↵comment on the line");
    expect(screen.queryByRole("button", { name: /^Add to my review/ })).toBeNull();
    act(() => clickInLine(3));
    expect(foot()).toEqual(["↵comment on the line", "⇧+arrowsselect", "Nnext suggestion", "]cnext change", "Vviewed"]);
    const walk = screen.getByRole("navigation", { name: "Changed files" });
    const row = within(walk).getByRole("button", { name: /pay\.ts/ });
    act(() => row.focus());
    expect(foot()).toEqual(["↑↓move", "↵open", "Vviewed", "CtrlPgo to file"]);
    // V there marks the row's file.
    const viewed = () => within(walk).getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/pay.ts" });
    expect(viewed().checked).toBe(false);
    fireEvent.keyDown(row, { key: "v" });
    expect(viewed().checked).toBe(true);
    expect(document.body.textContent).not.toContain("⌘");
  });

  it("counts all viewed PR files in Overview even when Files is narrowed to one chapter", async () => {
    const second: FileDiff = { ...changed, path: "src/other.ts", blob: "b2" };
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "Splits payment retry from logging.",
        order: [
          { path: "src/pay.ts", why: "Retry logic." },
          { path: "src/other.ts", why: "Logging helper." },
        ],
        comments: [],
        signals: null,
        chapters: [
          { title: "Payments retry", story: "Adds retry.", note: "", paths: ["src/pay.ts"], minutes: 3 },
          { title: "Logging", story: "Adds logs.", note: "", paths: ["src/other.ts"], minutes: 2 },
        ],
        walk: null,
      },
    };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(99, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed, second])}
        iterations={noIterations}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
        yours={noYours}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const review = await screen.findByRole("region", { name: "Review !99" });
    await screen.findByRole("article", { name: "src/pay.ts" });
    // Mark Chapter 1's file viewed.
    const diffs = screen.getByRole("region", { name: "Diffs" });
    fireEvent.click(within(diffs).getByRole("checkbox", { name: "Viewed src/pay.ts" }));
    // Narrow Files to Chapter 2 (0 viewed in Chapter 2 alone).
    fireEvent.keyDown(review, { key: "]" });
    fireEvent.keyDown(review, { key: "]" });
    readChapter();
    await screen.findByRole("article", { name: "src/other.ts" });
    expect(screen.getByText("0 of 1 viewed")).toBeTruthy();
    // Overview must still report 1 of 2 files viewed across the whole pull request.
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    const overview = screen.getByRole("region", { name: "Overview tab" });
    const yours = within(overview).getByRole("complementary", { name: "Your review" });
    expect(yours.textContent).toContain("Files1 of 2 viewed");
  });

  it("says why Show in Files can't show a file the diff doesn't have, keeps the chapter you read, and leaves it for another chapter's", async () => {
    const second: FileDiff = { ...changed, path: "src/other.ts", blob: "b2" };
    const threads = [
      thread(1, "src/gone.ts", 3, "Still needed?"),
      thread(2, "src/other.ts", 3, "Log it once?"),
      thread(3, "src/pay.ts", 3, "Retry once?"),
    ];
    const chapters = [
      { title: "Payments retry", story: "Adds retry.", note: "", paths: ["src/pay.ts"], minutes: 3 },
      { title: "Logging", story: "Adds logs.", note: "", paths: ["src/other.ts"], minutes: 2 },
    ];
    const read = { summary: "", order: [], comments: [], signals: null, chapters, walk: null };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting", { firstRead: { state: "read", read } })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed, second])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve(threads)}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/other.ts" });
    readChapter();
    const showInFiles = async (name: string) => {
      fireEvent.click(await screen.findByRole("tab", { name: "Threads · 3" }));
      const list = screen.getByRole("navigation", { name: "Threads" });
      fireEvent.click(within(list).getByText(name));
      fireEvent.click(screen.getByRole("button", { name: /^Show in Files/ }));
    };
    const files = () => screen.getAllByRole("article", { name: /^src/ }).map((a) => a.getAttribute("aria-label"));
    await showInFiles("gone.ts:3");
    const why = "Couldn't open src/gone.ts in Files: this pull request doesn't change it.";
    expect(screen.getByRole("alert").textContent).toBe(why);
    expect(screen.getByRole("tab", { name: "Threads · 3" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "Files · 2" }));
    expect(files()).toEqual(["src/pay.ts"]);
    await showInFiles("other.ts:3");
    expect(files()).toEqual(["src/pay.ts", "src/other.ts"]);
    expect(focusedFile()).toBe("src/other.ts");
  });

  it("tells the window which pull request is open and how many drafts it has, until you go back", async () => {
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [],
        comments: [{ path: "src/pay.ts", line: 3, text: "Log the retry." }],
        signals: null,
        chapters: null,
        walk: null,
      },
    };
    const onReviewing = vi.fn();
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={onReviewing}
        inbox={synced([pull(1, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    expect(onReviewing).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    // The report goes out in an effect, which can run just after the file is on screen.
    await waitFor(() =>
      expect(onReviewing).toHaveBeenLastCalledWith({
        id: 1,
        title: pull(1, "waiting").title,
        drafts: 0,
        files: { viewed: 0, all: 1 },
        landed: null,
        zen: false,
      }),
    );
    fireEvent.keyDown(screen.getByRole("button", { name: /^Suggested comment/ }), { key: "a" });
    expect(onReviewing).toHaveBeenLastCalledWith({
      id: 1,
      title: pull(1, "waiting").title,
      drafts: 1,
      files: { viewed: 0, all: 1 },
      landed: null,
      zen: false,
    });
    fireEvent.click(screen.getByRole("button", { name: /^Pull requests/ }));
    expect(onReviewing).toHaveBeenLastCalledWith(null);
    expect(pullsWords(null, synced([pull(1, "waiting")]))).toEqual({
      status: "1 to review",
      crumb: null,
      zen: null,
    });
    expect(
      pullsWords({ id: 1482, title: "Checkout retry", drafts: 3, files: null, landed: null, zen: true }, synced([])),
    ).toEqual({
      status: "Reviewing !1482 · 3 comments drafted",
      crumb: "!1482 Checkout retry",
      zen: true,
    });
    expect(
      pullsWords(
        { id: 1482, title: "Checkout retry", drafts: 1, files: null, landed: "change 3 of 9", zen: false },
        synced([]),
      ).status,
    ).toBe("Reviewing !1482 · 1 comment drafted · change 3 of 9");
  });

  it("finishes the review from one header button, whose ▾ opens it with a vote picked; nothing goes before Post", async () => {
    const post = vi.fn((..._: unknown[]) =>
      Promise.resolve<PostOutcome>({ posted: 0, settled: 0, error: null, unsure: false }),
    );
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    // One button where Post and the four votes were.
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Finish review/ }).textContent).toBe("Finish reviewCtrl⇧↵");
    const labels = ["Approve", "Approve with suggestions", "Wait for author", "Reject"];
    for (const label of labels) {
      fireEvent.click(screen.getByRole("button", { name: "Finish with a vote" }));
      const menu = await screen.findByRole("menu", { name: "Your vote" });
      expect(
        within(menu)
          .getAllByRole("menuitem")
          .map((i) => i.textContent),
      ).toEqual(labels);
      fireEvent.click(within(menu).getByRole("menuitem", { name: label }));
      const sheet = await screen.findByRole("dialog", { name: "Finish review of !1" });
      const picked = within(sheet)
        .getAllByRole("radio")
        .filter((r) => r.getAttribute("aria-checked") === "true");
      expect(picked.map((r) => r.closest("label")?.querySelector(".kd-post-vote-label")?.textContent)).toEqual([label]);
      fireEvent.click(within(sheet).getByRole("button", { name: /^Cancel/ }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(post).not.toHaveBeenCalled();
    // Esc closes the menu, not the review.
    fireEvent.click(screen.getByRole("button", { name: "Finish with a vote" }));
    fireEvent.keyDown(await screen.findByRole("menu", { name: "Your vote" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(screen.getByRole("region", { name: "Review !1" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Finish with a vote" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Wait for author" }));
    const sheet = await screen.findByRole("dialog", { name: "Finish review of !1" });
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post your vote/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledWith(expect.anything(), [], [], "wait", { read: "abc" });
    // The button itself picks no vote for you, and nor does ⇧⌘↵.
    fireEvent.click(screen.getByRole("button", { name: /^Finish review/ }));
    const again = await screen.findByRole("dialog", { name: "Finish review of !1" });
    expect(
      within(again)
        .getByRole("button", { name: /^Post your vote/ })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.keyDown(again, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), {
      key: "Enter",
      ctrlKey: true,
      shiftKey: true,
    });
    const keyed = await screen.findByRole("dialog", { name: "Finish review of !1" });
    expect(
      within(keyed)
        .getAllByRole("radio")
        .some((r) => r.getAttribute("aria-checked") === "true"),
    ).toBe(false);
  });

  it("below 960px shows one column: the files open over the diffs, and the threads sit in a sheet", async () => {
    const wide = window.matchMedia;
    window.matchMedia = windowOf(true);
    try {
      const onLine = (id: number, author: string, text: string) =>
        ({
          id,
          status: "active",
          path: "src/pay.ts",
          line: 3,
          removed: false,
          iteration: null,
          comments: [{ id: 1, author, text, published: "2026-12-16T11:20:00Z" }],
        }) as PullThread;
      render(
        <PullsView
          merge={noMerge}
          onMergeFailed={() => undefined}
          startStep={() => undefined}
          starting={[]}
          onReviewing={() => undefined}
          inbox={synced([pull(1, "waiting")])}
          now={NOW}
          onSignIn={vi.fn()}
          onSyncNow={vi.fn()}
          diff={() => Promise.resolve([changed])}
          iterations={noIterations}
          yours={noYours}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={noLines}
          threads={() => Promise.resolve([onLine(2, "Jonas B.", "Retry once?"), onLine(3, "Anna L.", "Keep it.")])}
          post={noPost}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
      openFiles();
      const file = await screen.findByRole("article", { name: "src/pay.ts" });
      const review = screen.getByRole("region", { name: "Review !1" });
      expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
      expect(screen.getByText("0 of 1 viewed")).toBeTruthy();

      // Files opens the walkthrough over the diffs; Esc closes it and the review keeps its keys, a picked file or the
      // focus going elsewhere closes it too.
      fireEvent.click(screen.getByRole("button", { name: /^Files/ }));
      const over = screen.getByRole("region", { name: "Pick a file" });
      expect(within(over).getByRole("navigation", { name: "Changed files" })).toBeTruthy();
      expect(within(over).queryByPlaceholderText("Ask Claude about this PR…")).toBeNull();
      fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
      expect(screen.queryByRole("region", { name: "Pick a file" })).toBeNull();
      expect(document.activeElement).toBe(review);
      fireEvent.click(screen.getByRole("button", { name: /^Files/ }));
      fireEvent.click(
        within(screen.getByRole("region", { name: "Pick a file" })).getByRole("button", { name: /pay\.ts/ }),
      );
      expect(screen.queryByRole("region", { name: "Pick a file" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^Files/ }));
      fireEvent.blur(document.activeElement as Element, { relatedTarget: file });
      expect(screen.queryByRole("region", { name: "Pick a file" })).toBeNull();

      // The threads aren't under their line but in the sheet: who, where and what, then all of one once opened.
      await waitFor(() => expect(screen.getByRole("region", { name: "Threads on lines" })).toBeTruthy());
      expect(within(file).queryByText("Retry once?")).toBeNull();
      const sheet = screen.getByRole("region", { name: "Threads on lines" });
      expect(sheet.textContent).toBe("JBJonas B.line 31 of 2 threads ▴Retry once?");
      fireEvent.click(within(sheet).getByRole("button", { name: "1 of 2 threads ▴" }));
      expect(within(sheet).getByRole("button", { name: /^Reply/ })).toBeTruthy();
      fireEvent.click(within(sheet).getByRole("button", { name: "Previous thread" }));
      expect(sheet.textContent).toContain("2 of 2 threads");
      expect(sheet.textContent).toContain("Keep it.");
      fireEvent.click(within(sheet).getByRole("button", { name: "Next thread" }));
      expect(sheet.textContent).toContain("1 of 2 threads");

      // Show in Files from Threads brings the picked thread forward in the sheet.
      fireEvent.click(screen.getByRole("tab", { name: "Threads · 2" }));
      const tab = screen.getByRole("region", { name: "Threads tab" });
      fireEvent.keyDown(tab, { key: "j" });
      fireEvent.keyDown(tab, { key: "Enter" });
      await waitFor(() =>
        expect(screen.getByRole("region", { name: "Threads on lines" }).textContent).toContain("2 of 2 threads"),
      );

      // Without a session there is no one to ask, so nothing offers to.
      expect(screen.queryByRole("button", { name: /^Ask/ })).toBeNull();
      expect(fireEvent.keyDown(review, { key: "l", metaKey: true })).toBe(true);
      expect(screen.queryByRole("textbox", { name: /^Ask Claude/ })).toBeNull();
    } finally {
      window.matchMedia = wide;
    }
  });

  it("says why a pull request's changes couldn't be read, and goes back to the inbox when a sync drops it", async () => {
    const diff = () => Promise.reject(new Error("TF401019: no access to web-shop"));
    const { rerender } = render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't read the changes: TF401019: no access to web-shop",
    );
    rerender(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(3, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={diff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    expect(screen.getByRole("region", { name: "Pull requests" })).toBeTruthy();
  });

  it("shows teammates' threads under the line they are on, and the rest above the files", async () => {
    const threads = vi.fn((_: Pick<InboxPull, "organization" | "repositoryId" | "id">) =>
      Promise.resolve<PullThread[]>([
        thread(1, null, null, "Why a new endpoint?"),
        thread(2, "src/pay.ts", 3, "Retry once?", { status: "fixed" }),
        thread(3, "src/pay.ts", 3, "Keep the old call", { removed: true }),
        thread(4, "src/pay.ts", 90, "Far below the change"),
      ]),
    );
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={threads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    expect(threads).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: 1 });

    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    const onAdded = await within(file).findByRole("region", { name: "Thread 2" });
    expect(onAdded.textContent).toContain("Resolved");
    expect(onAdded.textContent).toContain("Anna Lindin DevOps · 2h");
    expect(onAdded.textContent).toContain("Retry once?");
    // The removed line 3 and the added line 3 are different lines.
    expect(within(file).getByRole("region", { name: "Thread 3" }).textContent).toContain("Keep the old call");

    const conversation = screen.getByRole("region", { name: "Conversation" });
    expect(
      within(conversation)
        .getAllByRole("region")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Thread 1", "Thread 4"]);
    expect(within(conversation).getByRole("region", { name: "Thread 4" }).textContent).toContain("src/pay.ts, line 90");
  });

  it("with no files, keeps the threads above the files to Files, so the Threads tab has the pane to itself", async () => {
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={noDiff}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve([thread(1, null, null, "> :heavy_check_mark: Coverage&nbsp;passed")])}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByText("This pull request changes no files.");
    expect(
      within(screen.getByRole("region", { name: "Conversation" })).getByRole("region", { name: "Thread 1" }),
    ).toBeTruthy();
    fireEvent.click(await screen.findByRole("tab", { name: "Threads · 1" }));
    expect(screen.queryByRole("region", { name: "Conversation" })).toBeNull();
    const open = screen.getByRole("region", { name: "Thread on The pull request" });
    // Its comment as Markdown: a quote with the emoji and the space it stands for.
    expect(open.querySelector("blockquote")?.textContent).toBe("✔️ Coverage\u00a0passed");
    const list = screen.getByRole("navigation", { name: "Threads" });
    expect(within(list).getByText("✔️ Coverage passed")).toBeTruthy();
  });

  it("puts a thread on either side of an unchanged line under it, and a viewed file's threads above", async () => {
    const withContext: FileDiff = {
      ...changed,
      hunks: [
        {
          oldStart: 2,
          oldLines: 2,
          newStart: 2,
          newLines: 3,
          section: "",
          lines: [
            { kind: "context", old: 2, new: 2, text: "const card = read()" },
            { kind: "add", new: 3, text: "log(card)" },
            { kind: "context", old: 3, new: 4, text: "pay(card)" },
          ],
        },
      ],
    };
    const props = {
      now: NOW,
      onSignIn: vi.fn(),
      onSyncNow: vi.fn(),
      diff: () => Promise.resolve([withContext]),
      iterations: noIterations,
      pushRead: () => Promise.reject(new Error("No read")),
      lines: noLines,
      threads: () => Promise.resolve([thread(1, "src/pay.ts", 3, "Left side of pay", { removed: true })]),
      post: noPost,
      merge: noMerge,
      onMergeFailed: () => undefined,
      startStep: () => undefined,
      starting: [],
      yours: noYours,
      open: null,
      onOpened: () => undefined,
    };
    render(<PullsView onReviewing={() => undefined} inbox={synced([pull(1, "waiting")])} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    // Old line 3 is the unchanged "pay(card)", new line 4.
    expect((await within(file).findByRole("region", { name: "Thread 1" })).textContent).toContain("Left side of pay");
    expect(screen.queryByRole("region", { name: "Conversation" })).toBeNull();

    fireEvent.keyDown(file, { key: "v" });
    const conversation = screen.getByRole("region", { name: "Conversation" });
    expect(within(conversation).getByRole("region", { name: "Thread 1" })).toBeTruthy();
  });

  it("shows a teammate's suggested change as a mini diff of the lines it replaces (RX17)", async () => {
    const two: FileDiff = {
      ...changed,
      hunks: [
        {
          oldStart: 3,
          oldLines: 1,
          newStart: 3,
          newLines: 2,
          section: "",
          lines: [
            { kind: "del", old: 3, text: "pay(card)" },
            { kind: "add", new: 3, text: "retry(() => pay(card))" },
            { kind: "add", new: 4, text: "log(card)" },
          ],
        },
      ],
    };
    // A pull request of its own: what earlier tests marked viewed on pull 1 would put the thread above the files.
    const text = "Log inside:\r\n```suggestion\r\nretry(() => { log(card); pay(card); })\r\n```";
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(17, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([two])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve([thread(1, "src/pay.ts", 4, text, { from: 3 })])}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const said = await screen.findByRole("region", { name: "Thread 1" });
    const diff = within(said).getByRole("figure", { name: "Suggested change" });
    expect([...diff.querySelectorAll(".kd-suggested-line")].map((l) => l.textContent)).toEqual([
      "−Out: retry(() => pay(card))",
      "−Out: log(card)",
      "+In: retry(() => { log(card); pay(card); })",
    ]);
    expect(said.textContent).toContain("Log inside:");
    expect(said.textContent).not.toContain("```");
  });

  it("reads the threads again on each sync, keeping the ones shown meanwhile", async () => {
    const threads = vi.fn((_: unknown) => Promise.resolve([thread(1, null, null, "First")]));
    const view = (at: string) => (
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")], { at })}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={threads}
        post={noPost}
      />
    );
    const { rerender } = render(view("2026-12-16T11:58:00Z"));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    expect(await screen.findByText("First")).toBeTruthy();
    threads.mockImplementation(() =>
      Promise.resolve([thread(1, null, null, "First"), thread(2, null, null, "Second")]),
    );
    rerender(view("2026-12-16T12:03:00Z"));
    expect(screen.getByText("First")).toBeTruthy();
    expect(await screen.findByText("Second")).toBeTruthy();
    expect(threads).toHaveBeenCalledTimes(2);
  });

  it("still shows the changes when the comments can't be read, and says why", async () => {
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.reject(new Error("Azure DevOps refused the sign-in"))}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't read the comments: Azure DevOps refused the sign-in",
    );
    expect(await screen.findByRole("article", { name: "src/pay.ts" })).toBeTruthy();
  });

  it("keeps your draft comments on a pull request's lines, only for you, until you discard them", async () => {
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([{ ...changed, path: "src/drafts.ts" }])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/drafts.ts" });
    commentOnLine(3, { removed: true, within: file });
    const box = within(file).getByRole("textbox", { name: "Comment on src/drafts.ts line 3" });
    fireEvent.change(box, { target: { value: "Why not retry here?" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(within(file).getByText("Why not retry here?")).toBeTruthy();
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
    // The box went away: the cursor is on the line it was under, and the draft doesn't repeat the line.
    expect(cursorLine()).toBe("src/drafts.ts old 3");

    // Back in the inbox and in again: the draft is still there.
    fireEvent.click(screen.getByRole("button", { name: /Pull requests/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const again = await screen.findByRole("article", { name: "src/drafts.ts" });
    expect(within(again).getByText("Why not retry here?")).toBeTruthy();

    fireEvent.click(within(again).getByRole("button", { name: "Discard" }));
    expect(within(again).queryByText("Why not retry here?")).toBeNull();
    expect(screen.queryByText(/draft comment/)).toBeNull();
  });

  it("offers Claude's suggested comments as drafts: A adds one, N goes to the next, X discards, and they stay handled", async () => {
    const read = {
      summary: "s",
      order: [],
      comments: [
        { path: "src/pay.ts", line: 3, text: "Retry declined cards too?" },
        { path: "src/pay.ts", line: 40, text: "Log the retry count." },
      ],
      signals: null,
      chapters: null,
      walk: null,
    };
    // Its own id: viewed marks are kept per pull request while the page lives.
    const inbox = synced([pull(31, "waiting", { firstRead: { state: "read", read } })]);
    const open = async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
      openFiles();
      return screen.findByRole("article", { name: "src/pay.ts" });
    };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={inbox}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    const file = await open();
    // Under its line when the diff shows it; above the files when it doesn't.
    expect(within(file).getByText("Retry declined cards too?")).toBeTruthy();
    const others = screen.getByRole("region", { name: "Claude's other suggestions" });
    expect(others.textContent).toContain("src/pay.ts, line 40");
    expect(screen.getAllByText("Suggested comment")).toHaveLength(2);

    const review = screen.getByRole("region", { name: "Review !31" });
    // A letter typed in a box is text, not a key.
    const box = document.createElement("textarea");
    review.append(box);
    fireEvent.keyDown(box, { key: "a" });
    expect(screen.queryByText(/draft comment ·/)).toBeNull();
    box.remove();
    // With none current, A opens the first folded one, to read; then it adds it.
    fireEvent.keyDown(review, { key: "a" });
    expect(screen.getByText("Your review: 0 comments drafted")).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? review, { key: "a" });
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
    expect(within(file).getByText("Retry declined cards too?").closest(".kd-review-suggestion")).toBeNull();
    expect(screen.getAllByText("Suggested comment")).toHaveLength(1);

    fireEvent.keyDown(review, { key: "n" });
    expect(document.activeElement?.textContent).toContain("Log the retry count.");
    fireEvent.keyDown(document.activeElement ?? review, { key: "x" });
    expect(screen.queryByRole("region", { name: "Claude's other suggestions" })).toBeNull();
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();

    // Back in the inbox and in again: handled suggestions don't come back for this push.
    fireEvent.click(screen.getByRole("button", { name: /Pull requests/ }));
    await open();
    expect(screen.queryByText("Suggested comment")).toBeNull();
  });

  it("keeps the review's keys working after a suggestion is discarded, added or its edit is cancelled", async () => {
    const comments = [
      { path: "src/pay.ts", line: 3, text: "Retry declined cards too?" },
      { path: "src/pay.ts", line: 4, text: "Log the retry count." },
      { path: "src/pay.ts", line: 5, text: "Is this ever reached?" },
      { path: "src/pay.ts", line: 40, text: "Off the diff." },
    ];
    const read = {
      summary: "",
      order: [],
      comments,
      signals: null,
      chapters: null,
      walk: null,
    };
    const lines = [
      { kind: "add" as const, new: 3, text: "retry(() => pay(card))" },
      { kind: "add" as const, new: 4, text: "log(card)" },
      { kind: "add" as const, new: 5, text: "done()" },
    ];
    const hunk = { oldStart: 3, oldLines: 0, newStart: 3, newLines: 3, section: "", lines };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(33, "waiting", { firstRead: { state: "read", read } })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([{ ...changed, hunks: [hunk] }])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    // As the browser does: a key goes to what has the focus, and to the page when nothing has it.
    const press = (key: string, more = {}) =>
      fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });
    const current = () => document.querySelector('[data-suggestion][data-current="true"]')?.textContent;
    press("n");
    press("e");
    expect(document.activeElement?.tagName).toBe("TEXTAREA");
    press("Escape");
    expect(within(file).queryByRole("textbox", BOX)).toBeNull();
    expect(current()).toContain("Retry declined cards too?");
    press("n");
    press("x");
    expect(within(file).queryByText("Log the retry count.")).toBeNull();
    // The cursor is on the line it was under, so V and the motions go on from there.
    expect(cursorLine()).toBe("src/pay.ts 4");
    // X again goes on to the next one, not back to the first, and a held X discards nothing you haven't read.
    press("x");
    expect(current()).toContain("Is this ever reached?");
    press("x", { repeat: true });
    expect(current()).toContain("Is this ever reached?");
    press("e");
    press("Enter", { metaKey: true });
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
    // One above the files is read before it is discarded too, and leaves the cursor on its last line.
    press("x");
    expect(current()).toContain("Off the diff.");
    // Its button takes the focus with it as the key does.
    const discard = within(document.activeElement as HTMLElement).getByRole("button", { name: /^Discard/ });
    discard.focus();
    fireEvent.click(discard);
    expect(cursorLine()).toBe("src/pay.ts 5");
    press("n");
    expect(current()).toContain("Retry declined cards too?");
  });

  it("folds each suggestion to one line under its line, marks the line, and opens only the current one", async () => {
    const comments = [
      { path: "src/pay.ts", line: 3, text: "Retry declined cards too?" },
      { path: "src/pay.ts", line: 4, text: "Log the retry count." },
      { path: "src/pay.ts", line: 40, text: "Off the diff." },
    ];
    const read = {
      summary: "",
      order: [],
      comments,
      signals: null,
      chapters: null,
      walk: null,
    };
    const lines = [
      { kind: "del" as const, old: 3, text: "pay(card)" },
      { kind: "add" as const, new: 3, text: "retry(() => pay(card))" },
      { kind: "add" as const, new: 4, text: "log(card)" },
      { kind: "add" as const, new: 5, text: "done()" },
    ];
    const hunk = { oldStart: 3, oldLines: 1, newStart: 3, newLines: 3, section: "", lines };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(33, "waiting", { firstRead: { state: "read", read } })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([{ ...changed, hunks: [hunk] }])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    const folded = () => within(file).queryAllByRole("button", { name: /^Suggested comment/ });
    const opened = () =>
      within(file)
        .queryByRole("button", { name: /^Add to my review/ })
        ?.closest("section");
    const marked = () =>
      [...file.querySelectorAll(".kd-review-row[data-suggested]")].map((row) => row.querySelector("code")?.textContent);
    const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
    expect(folded().map((b) => b.textContent)).toEqual([
      "Suggested commentRetry declined cards too?",
      "Suggested commentLog the retry count.",
    ]);
    expect(opened()).toBeUndefined();
    expect(marked()).toEqual(["retry(() => pay(card))", "log(card)"]);
    // The one the diff doesn't show stays whole above the files.
    const others = screen.getByRole("region", { name: "Claude's other suggestions" });
    expect(within(others).getByRole("button", { name: /^Add to my review/ })).toBeTruthy();

    // N opens the next and folds the last; so does a click. The opened card scrolls into view, by Chromium's
    // scrollIntoView, which returns a promise.
    const scrolled: Element[] = [];
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this);
      return Promise.resolve() as never;
    });
    press("n");
    expect(opened()?.textContent).toContain("Retry declined cards too?");
    expect(cursorLine()).toBe("src/pay.ts 3");
    press("n");
    expect(opened()?.textContent).toContain("Log the retry count.");
    expect(folded().map((b) => b.textContent)).toEqual(["Suggested commentRetry declined cards too?"]);
    fireEvent.click(folded()[0] as HTMLElement);
    expect(opened()?.textContent).toContain("Retry declined cards too?");
    expect(document.activeElement).toBe(opened());
    expect(scrolled.at(-1)).toBe(opened());
    spy.mockRestore();

    // A on a folded one adds that one, not the one that is open, and its line loses its Spark.
    act(() => folded()[0]?.focus());
    press("a");
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
    expect(within(file).getByText("Log the retry count.").closest(".kd-comment")?.textContent).toContain("You · draft");
    expect(opened()?.textContent).toContain("Retry declined cards too?");
    expect(marked()).toEqual(["retry(() => pay(card))"]);
  });

  it("adds a suggested comment as you edited it", async () => {
    const read = {
      summary: "s",
      order: [],
      comments: [{ path: "src/pay.ts", line: 3, text: "Retry?" }],
      signals: null,
      chapters: null,
      walk: null,
    };
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(32, "waiting", { firstRead: { state: "read", read } })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    // E on the folded suggestion opens it to edit.
    fireEvent.keyDown(within(file).getByRole("button", { name: /^Suggested comment/ }), { key: "e" });
    const box = within(file).getByRole("textbox", { name: "Edit the suggestion on src/pay.ts line 3" });
    fireEvent.change(box, { target: { value: "Should a declined card retry?" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(within(file).getByText("Should a declined card retry?")).toBeTruthy();
    expect(within(file).queryByText("Retry?")).toBeNull();
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
  });

  it("closes a line's right-click menu on Escape, and stays in the review", async () => {
    view(synced([pull(5, "waiting")]), undefined, undefined, () => Promise.resolve([changed]));
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    const code = [...file.querySelectorAll("code.kd-diff-code")].find(
      (c) => c.textContent === "retry(() => pay(card))",
    );
    fireEvent.contextMenu(code as Element, { button: 2, clientX: 10, clientY: 10 });
    fireEvent.keyDown(await screen.findByRole("menu", { name: "src/pay.ts · line 3" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(screen.getByRole("region", { name: "Review !5" })).toBeTruthy();
  });

  it("drops the comment being written on Escape, and stays in the review", async () => {
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(5, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    commentOnLine(3, { within: file });
    fireEvent.keyDown(within(file).getByRole("textbox", BOX), { key: "Escape" });
    expect(within(file).queryByRole("textbox", BOX)).toBeNull();
    expect(screen.getByRole("region", { name: "Review !5" })).toBeTruthy();
  });

  it("keeps drafts across a reload, and lists one from an earlier push above the files", async () => {
    const props = {
      now: NOW,
      onSignIn: vi.fn(),
      onSyncNow: vi.fn(),
      diff: () => Promise.resolve([changed]),
      iterations: noIterations,
      pushRead: () => Promise.reject(new Error("No read")),
      lines: noLines,
      threads: noThreads,
      post: noPost,
      merge: noMerge,
      onMergeFailed: () => undefined,
      startStep: () => undefined,
      starting: [],
      yours: noYours,
      open: null,
      onOpened: () => undefined,
    };
    const first = render(<PullsView onReviewing={() => undefined} inbox={synced([pull(7, "waiting")])} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    commentOnLine(3, { within: file });
    fireEvent.change(within(file).getByRole("textbox", BOX), { target: { value: "Log the retry" } });
    fireEvent.keyDown(within(file).getByRole("textbox", BOX), { key: "Enter", metaKey: true });
    first.unmount();

    // A reload, after the author pushed: the draft's line may hold other code now, so it waits above the files.
    render(
      <PullsView onReviewing={() => undefined} inbox={synced([pull(7, "waiting", { head: "pushed" })])} {...props} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const others = await screen.findByRole("region", { name: "Your other drafts" });
    expect(others.textContent).toContain("src/pay.ts, line 3 · written before the latest push");
    expect(others.textContent).toContain("Log the retry");
    expect(within(await screen.findByRole("article", { name: "src/pay.ts" })).queryByText("Log the retry")).toBeNull();
    fireEvent.click(within(others).getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("region", { name: "Your other drafts" })).toBeNull();
    expect(localStorage.getItem("kladler.pullDrafts")).toBe("{}");
  });

  it("loads stored drafts on one line and on a range, each under the last line it covers", async () => {
    const draft = { path: "src/pay.ts", removed: false, head: "abc" };
    const kept = [
      { ...draft, line: 3, text: "On one line" },
      { ...draft, line: 1, end: 3, text: "On a range" },
    ];
    localStorage.setItem("kladler.pullDrafts", JSON.stringify({ "contoso/r-web-shop/1201": kept }));
    const onReviewing = vi.fn();
    const twoAdded = changed.hunks.map((h) => ({
      ...h,
      newStart: 2,
      newLines: 2,
      lines: [{ kind: "add" as const, new: 2, text: "log(card)" }, ...h.lines],
    }));
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={onReviewing}
        inbox={synced([pull(1201, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([{ ...changed, hunks: twoAdded }])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const file = await screen.findByRole("article", { name: "src/pay.ts" });
    expect(within(file).getByText("On one line").parentElement?.textContent).not.toContain("lines");
    expect(within(file).getByText("On a range").parentElement?.textContent).toContain("lines 1–3");
    // The status bar says which lines a comment is being written on, while there are several.
    const landed = () => (onReviewing.mock.lastCall?.[0] as { landed: string | null } | undefined)?.landed;
    act(() => selectLines(2, 3, { within: file }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "c" });
    expect(landed()).toBe("lines 2–3 picked");
    fireEvent.keyDown(within(file).getByRole("textbox", BOX), { key: "Escape" });
    expect(landed()).toBeNull();
    // A press on another number goes back to the comment being written, as in Review a change.
    commentOnLine(3, { within: file });
    fireEvent.change(within(file).getByRole("textbox", BOX), { target: { value: "Half a thou" } });
    commentOnLine(2, { within: file });
    expect((within(file).getByRole("textbox", BOX) as HTMLTextAreaElement).value).toBe("Half a thou");
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    expect((await screen.findByRole("region", { name: "Your drafts" })).textContent).toContain("pay.ts:1–3");
  });

  it("says when the saved drafts can't be read", async () => {
    localStorage.setItem("kladler.pullDrafts", "not json");
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Couldn't read your drafts: /);
  });
});

describe("posting a review", () => {
  const key = "contoso/r-web-shop/1";
  const saved = (drafts: { line: number; end?: number; part?: object; text: string; head: string }[]) =>
    localStorage.setItem(
      "kladler.pullDrafts",
      JSON.stringify({ [key]: drafts.map((d) => ({ path: "src/pay.ts", removed: false, ...d })) }),
    );
  const open = async (post: (...args: unknown[]) => Promise<PostOutcome>) => {
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), { key: "Enter", metaKey: true });
    return screen.findByRole("dialog", { name: "Finish review of !1" });
  };

  it("sends the drafts with the vote you pick, none picked for you, and drops them once posted", async () => {
    saved([
      { line: 3, text: "Log the retry", head: "abc" },
      { line: 9, text: "Written before the push", head: "old" },
    ]);
    const post = vi.fn((..._: unknown[]) =>
      Promise.resolve<PostOutcome>({ posted: 2, settled: 0, error: null, unsure: false }),
    );
    const sheet = await open(post);
    expect(sheet.textContent).toContain("2 comments go to Azure DevOps as threads on their lines, then your vote.");
    expect(
      within(sheet)
        .getAllByRole("radio")
        .some((r) => r.getAttribute("aria-checked") === "true"),
    ).toBe(false);
    const send = within(sheet).getByRole("button", { name: /^Post 2 comments and vote/ });
    expect((send as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(sheet).getByRole("radio", { name: /^Wait for author/ }));
    fireEvent.click(send);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledWith(
      { organization: "contoso", repositoryId: "r-web-shop", id: 1 },
      [
        { path: "src/pay.ts", line: 3, removed: false, text: "Log the retry", head: "abc" },
        { path: "src/pay.ts", line: 9, removed: false, text: "Written before the push", head: "old" },
      ],
      [],
      "wait",
      { read: "abc" },
    );
    expect(JSON.parse(localStorage.getItem("kladler.pullDrafts") ?? "{}")[key]).toBeUndefined();
    expect(screen.getByText("Your review: 0 comments drafted")).toBeTruthy();
  });

  /** What Post answers when someone pushed: the first comment moved, the second one's line changed. */
  const newer: PostOutcome = {
    ...{ posted: 0, settled: 0, error: null, unsure: false },
    newer: {
      head: "def",
      by: "Anna L.",
      commits: ["Skip invoices that are paid"],
      range: { from: 1, to: 2 },
      landings: [{ path: "src/pay.ts", line: 14 }, null],
    },
  };
  const twoDrafts = () =>
    saved([
      { line: 3, text: "Log the retry", head: "abc" },
      { line: 4, text: "Make it a setting", head: "abc" },
    ]);

  it("stops once when someone pushed, shows where each comment goes, and sends them on the next Post", async () => {
    twoDrafts();
    const post = vi
      .fn((..._: unknown[]) => Promise.resolve<PostOutcome>({ posted: 2, settled: 0, error: null, unsure: false }))
      .mockResolvedValueOnce(newer);
    const sheet = await open(post);
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Wait for author/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 2 comments and vote/ }));
    expect((await within(sheet).findByRole("alert")).textContent).toBe(
      "Nothing was posted yet. Anna L. pushed 1 commit while you reviewed: “Skip invoices that are paid”. Your vote, Wait for author, would count for it too.",
    );
    const list = within(sheet).getByRole("list", { name: "Where your 2 comments go now" });
    expect(within(list).getByText("src/pay.ts:3 → 14")).toBeTruthy();
    expect(list.textContent).toContain("src/pay.ts:4 · line changed");
    expect(sheet.textContent).toContain("The comment on the changed line goes on the version you read");
    expect(within(sheet).queryByRole("radio")).toBeNull();
    expect(screen.getByText("Your review: 2 comments drafted")).toBeTruthy();

    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 2 comments and vote/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post.mock.calls.map((c) => c[4])).toEqual([{ read: "abc" }, { read: "abc", seen: "def" }]);
    expect(post.mock.calls[1]?.slice(1, 4)).toEqual(post.mock.calls[0]?.slice(1, 4));
    expect(screen.getByText("Your review: 0 comments drafted")).toBeTruthy();
  });

  const stopped = async () => {
    twoDrafts();
    const sheet = await open(() => Promise.resolve(newer));
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Approve with/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 2 comments and vote/ }));
    return { sheet, see: await within(sheet).findByRole("button", { name: /^See what changed/ }) };
  };

  it("has the focus on See what changed as soon as it stands there", async () => {
    let focused: Element | null = null;
    const seen = new MutationObserver(() => {
      if (!focused && screen.queryByRole("button", { name: /^See what changed/ })) focused = document.activeElement;
    });
    seen.observe(document.body, { childList: true, subtree: true });
    const { see } = await stopped();
    seen.disconnect();
    expect(focused).toBe(see);
  });

  it("shows what was pushed on S, and keeps the comments", async () => {
    const { see } = await stopped();
    expect(document.activeElement).toBe(see);
    fireEvent.keyDown(see, { key: "s" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText(/1 → 2/)).toBeTruthy();
    expect(screen.getByText("Your review: 2 comments drafted")).toBeTruthy();
  });

  it("keeps the focus in the sheet once every comment is removed after a push", async () => {
    const { sheet, see } = await stopped();
    see.blur();
    for (const _ of [1, 2]) {
      const [remove] = within(sheet).getAllByRole("button", { name: "Remove" });
      if (remove) fireEvent.click(remove);
    }
    await waitFor(() => expect(document.activeElement).toBe(see));
  });

  it("posts a stored draft on a range from its first line to its last, beside ones on a line and on a word", async () => {
    saved([
      { line: 3, text: "On one line", head: "abc" },
      { line: 1, end: 3, text: "On a range", head: "abc" },
      { line: 3, end: 1, text: "Not a range", head: "abc" },
      { line: 3, part: { from: 2, to: 5, text: "log" }, text: "On a word", head: "abc" },
      { line: 3, part: { from: 2 }, text: "Not a part", head: "abc" },
    ]);
    const post = vi.fn((..._: unknown[]) =>
      Promise.resolve<PostOutcome>({ posted: 3, settled: 0, error: null, unsure: false }),
    );
    const sheet = await open(post);
    expect(sheet.textContent).toContain("src/pay.ts:1–3");
    expect(sheet.textContent).not.toContain("Not a range");
    expect(sheet.textContent).not.toContain("Not a part");
    expect(sheet.textContent).toContain("src/pay.ts:3 · log");
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Wait for author/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 3 comments and vote/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post.mock.calls[0]?.[1]).toEqual([
      { path: "src/pay.ts", line: 3, removed: false, text: "On one line", head: "abc" },
      { path: "src/pay.ts", line: 1, end: 3, removed: false, text: "On a range", head: "abc" },
      { path: "src/pay.ts", line: 3, removed: false, text: "On a word", part: { from: 2, to: 5 }, head: "abc" },
    ]);
  });

  it("says before you post again what a post that was cut off left unknown, and no more once you have", async () => {
    saved([{ line: 3, text: "First", head: "abc" }]);
    localStorage.setItem("moonvane.pullUnsure", JSON.stringify({ [key]: ["Comment 2 of 3 may have been posted."] }));
    const sheet = await open(() => Promise.resolve({ posted: 1, settled: 0, error: null, unsure: false }));
    expect(within(sheet).getByRole("alert").textContent).toBe("Comment 2 of 3 may have been posted.");
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Wait for author/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 1 comment and vote/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(localStorage.getItem("moonvane.pullUnsure")).toBe("{}");
  });

  it("says why main refused a post without the words Electron puts before it", async () => {
    saved([{ line: 3, text: "First", head: "abc" }]);
    const refusal = new Error("Error invoking remote method 'pulls:post': Error: The pull request was completed");
    const sheet = await open(() => Promise.reject(refusal));
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Wait for author/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 1 comment and vote/ }));
    expect((await within(sheet).findByRole("alert")).textContent).toBe(
      "Nothing was posted: The pull request was completed",
    );
  });

  it("keeps the comments that didn't go out, says why, and sends only those again", async () => {
    saved([
      { line: 3, text: "First", head: "abc" },
      { line: 4, text: "Second", head: "abc" },
    ]);
    const post = vi
      .fn((..._: unknown[]) => Promise.resolve<PostOutcome>({ posted: 0, settled: 0, error: null, unsure: false }))
      .mockResolvedValueOnce({ posted: 1, settled: 0, error: "Azure DevOps refused the second thread", unsure: false });
    const sheet = await open(post);
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Approve with suggestions/ }));
    fireEvent.keyDown(sheet, { key: "Enter", ctrlKey: true });
    expect((await within(sheet).findByRole("alert")).textContent).toBe("Azure DevOps refused the second thread");
    expect(sheet.textContent).not.toContain("First");
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();

    fireEvent.keyDown(sheet, { key: "Enter", metaKey: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenLastCalledWith(
      expect.anything(),
      [{ path: "src/pay.ts", line: 4, removed: false, text: "Second", head: "abc" }],
      [],
      "suggestions",
      { read: "abc" },
    );
  });

  it("says nothing was posted when the post fails outright, and Esc closes the sheet but not the review", async () => {
    saved([{ line: 3, text: "Kept", head: "abc" }]);
    const sheet = await open(() => Promise.reject(new Error("Sign in to Azure DevOps first")));
    fireEvent.click(within(sheet).getByRole("radio", { name: /^Reject/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 1 comment and vote/ }));
    expect((await within(sheet).findByRole("alert")).textContent).toBe(
      "Nothing was posted: Sign in to Azure DevOps first",
    );
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("region", { name: "Review !1" })).toBeTruthy();
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
  });

  it("drafts a reply in a teammate's thread and posts it there", async () => {
    const post = vi.fn((..._: unknown[]) =>
      Promise.resolve<PostOutcome>({ posted: 1, settled: 0, error: null, unsure: false }),
    );
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve([thread(41, null, null, "Why a new endpoint?")])}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const talk = await screen.findByRole("region", { name: "Thread 41" });
    fireEvent.click(within(talk).getByRole("button", { name: "Reply" }));
    const box = within(talk).getByRole("textbox", { name: "Reply in thread 41" });
    fireEvent.change(box, { target: { value: "To keep the old one stable." } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(within(talk).getByText("To keep the old one stable.")).toBeTruthy();
    expect(within(talk).getByText(/draft reply/)).toBeTruthy();
    // The box went away; the review keeps the focus, so its keys still work.
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Review !1" }));

    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), { key: "Enter", metaKey: true });
    const sheet = await screen.findByRole("dialog", { name: "Finish review of !1" });
    expect(sheet.textContent).toContain("1 comment goes to Azure DevOps as replies in their threads, then your vote.");
    expect(sheet.textContent).toContain("reply on the pull request");
    fireEvent.click(within(sheet).getByRole("radio", { name: /^ApproveThe changes/ }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Post 1 comment and vote/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(post).toHaveBeenCalledWith(
      { organization: "contoso", repositoryId: "r-web-shop", id: 1 },
      [{ path: "", line: 0, removed: false, text: "To keep the old one stable.", thread: 41 }],
      [],
      "approve",
      { read: "abc" },
    );
    expect(within(talk).queryByText("To keep the old one stable.")).toBeNull();
  });

  it("keeps a reply whose thread isn't shown out of Post, above the files where it can be discarded", async () => {
    localStorage.setItem(
      "kladler.pullDrafts",
      JSON.stringify({
        "contoso/r-web-shop/1": [{ path: "", line: 0, removed: false, text: "Gone thread", head: "abc", thread: 99 }],
      }),
    );
    const post = vi.fn((..._: unknown[]) =>
      Promise.resolve<PostOutcome>({ posted: 0, settled: 0, error: null, unsure: false }),
    );
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.reject(new Error("offline"))}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const others = await screen.findByRole("region", { name: "Your other drafts" });
    expect(others.textContent).toContain("Reply in a thread that isn't shown");
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !1" }), { key: "Enter", metaKey: true });
    const sheet = await screen.findByRole("dialog", { name: "Finish review of !1" });
    expect(sheet.textContent).toContain(
      "Your vote goes to Azure DevOps, with no comments. 1 other draft stays, above the files.",
    );
  });

  it("lists every draft it sends at its top, and Remove drops one from the review", async () => {
    saved([
      { line: 3, text: "First", head: "abc" },
      { line: 3, text: "Second", head: "abc" },
    ]);
    const sheet = await open(noPost);
    expect(within(sheet).getByText("2 drafts")).toBeTruthy();
    const rows = () =>
      within(sheet)
        .getAllByRole("listitem")
        .map((r) => r.textContent);
    expect(rows()).toEqual(["src/pay.ts:3FirstJumpRemove", "src/pay.ts:3SecondJumpRemove"]);
    fireEvent.click(
      within(within(sheet).getAllByRole("listitem")[0] as HTMLElement).getByRole("button", { name: "Remove" }),
    );
    expect(rows()).toEqual(["src/pay.ts:3SecondJumpRemove"]);
    // The focus stays in the sheet, on the next draft's Remove.
    expect(document.activeElement).toBe(
      within(within(sheet).getByRole("listitem")).getByRole("button", { name: "Remove" }),
    );
    expect(within(sheet).getByRole("button", { name: /^Post 1 comment and vote/ })).toBeTruthy();
    // Gone from the review, not only from the sheet, which stays open.
    expect(screen.getByRole("dialog", { name: "Finish review of !1" })).toBe(sheet);
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("kladler.pullDrafts") ?? "{}")[key]).toEqual([
      { path: "src/pay.ts", line: 3, removed: false, text: "Second", head: "abc" },
    ]);
  });

  it("Jump closes the sheet and shows the draft at its line in Files, with its file focused", async () => {
    // A pull request of its own: viewed marks last while the page does, and a viewed file shows no lines.
    localStorage.setItem(
      "kladler.pullDrafts",
      JSON.stringify({
        "contoso/r-web-shop/8": [{ path: "src/pay.ts", line: 3, removed: false, text: "Log the retry", head: "abc" }],
      }),
    );
    const seen: Element[] = [];
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      seen.push(this);
    });
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(8, "waiting")])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    // From another tab: Jump goes back to Files.
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    fireEvent.keyDown(screen.getByRole("region", { name: "Review !8" }), {
      key: "Enter",
      metaKey: true,
      shiftKey: true,
    });
    const sheet = await screen.findByRole("dialog", { name: "Finish review of !8" });
    fireEvent.click(within(sheet).getByRole("button", { name: "Jump" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("tab", { name: /^Files/ }).getAttribute("aria-selected")).toBe("true");
    expect(seen.at(-1)).toBe(codeLine(3));
    expect(scrolled.mock.lastCall).toEqual([{ block: "center" }]);
    expect(cursorLine()).toBe("src/pay.ts 3");
    expect(screen.getByText("Log the retry")).toBeTruthy();
    scrolled.mockRestore();
  });
});

describe("a pull request row's menu", () => {
  const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
  const item = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });
  const rowOf = (id: number) => screen.getByRole("button", { name: `Change ${id}` }).closest("div");

  it("is headed by the title and repository, and starts the review of the row it is on, which isn't picked", async () => {
    view(synced([pull(1, "waiting"), pull(2, "waiting")]));
    expect(screen.getByRole("button", { name: "Change 1" }).getAttribute("aria-current")).toBe("true");
    const row = rowOf(2);
    rightClick(row as Element);
    const menu = screen.getByRole("menu", { name: "Change 2" });
    expect(menu.querySelector(".kd-ctx-name")?.textContent).toBe("Change 2");
    expect(menu.querySelector(".kd-ctx-folder")?.textContent).toBe("web-shop !2");
    expect(row?.hasAttribute("data-open")).toBe(true);
    // A right-click is not a pick, and ↵ starts the picked row's review only: so no ↵ on this row.
    expect(screen.getByRole("button", { name: "Change 1" }).getAttribute("aria-current")).toBe("true");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Start review"]);
    fireEvent.click(item("Start review"));
    expect(await screen.findByRole("region", { name: "Review !2" })).toBeTruthy();
  });

  it("shows ↵ on the picked row", () => {
    view(synced([pull(1, "waiting")]));
    rightClick(rowOf(1) as Element);
    expect(item("Start review").textContent).toBe("Start review↵");
  });

  it("offers the next step and Work through comments for your own pull request, with Start review beside it", async () => {
    view(synced([pull(4, "yours", { toWorkThrough: 2 })]));
    rightClick(rowOf(4) as Element);
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Draft answersS",
      "Work through comments↵",
      "Start review",
    ]);
    fireEvent.click(item("Start review"));
    expect(await screen.findByRole("region", { name: "Review !4" })).toBeTruthy();
    cleanup();
    view(synced([pull(4, "yours", { toWorkThrough: 2 })]));
    rightClick(rowOf(4) as Element);
    fireEvent.click(item("Work through comments"));
    expect(await screen.findByRole("region", { name: "Your PR !4" })).toBeTruthy();
  });

  it("opens PR diff file headers, Threads, and comment path:line links in Antigravity only when a repo checkout is mapped", async () => {
    const openFile = vi.fn(async () => undefined);
    const prev = (window as unknown as { moonvane?: unknown }).moonvane;
    const renderPr = (checkouts: Record<string, string>) => {
      (window as unknown as { moonvane?: unknown }).moonvane = {
        pulls: {
          viewed: async () => [],
          openFile,
          onRepoCheckouts: (fn: (map: Record<string, string>) => void) => {
            fn(checkouts);
            return () => {};
          },
        },
      };
      render(
        <PullsView
          merge={noMerge}
          onMergeFailed={() => undefined}
          startStep={() => undefined}
          starting={[]}
          onReviewing={() => undefined}
          inbox={synced([pull(10, "waiting")])}
          now={NOW}
          onSignIn={vi.fn()}
          onSyncNow={vi.fn()}
          diff={() => Promise.resolve([changed])}
          iterations={noIterations}
          yours={noYours}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={noLines}
          threads={() => Promise.resolve([thread(5, "src/pay.ts", 10, "Compare with `src/other.ts:22`.")])}
          post={noPost}
        />,
      );
    };
    try {
      // Unconfigured repo: no Open in Antigravity buttons or comment links.
      renderPr({});
      fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
      openFiles();
      await screen.findByRole("article", { name: "src/pay.ts" });
      expect(screen.queryByRole("button", { name: /Open in Antigravity/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /Open src\/other\.ts line 22/ })).toBeNull();

      // Configured repo: file header, comment link, and Threads tab all open via pulls.openFile.
      cleanup();
      renderPr({ "contoso/r-web-shop": "/Users/me/web-shop" });
      fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
      openFiles();
      await screen.findByRole("article", { name: "src/pay.ts" });

      fireEvent.click(screen.getByRole("button", { name: "Open in Antigravity: src/pay.ts" }));
      expect(openFile).toHaveBeenLastCalledWith("contoso/r-web-shop", "src/pay.ts", 3);

      fireEvent.click(screen.getByRole("button", { name: "Open src/other.ts line 22 in Antigravity" }));
      expect(openFile).toHaveBeenLastCalledWith("contoso/r-web-shop", "src/other.ts", 22);

      fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Open in Antigravity: src/pay.ts" }));
      expect(openFile).toHaveBeenLastCalledWith("contoso/r-web-shop", "src/pay.ts", 10);
    } finally {
      (window as unknown as { moonvane?: unknown }).moonvane = prev;
    }
  });
});

describe("going to a file, symbol or line of a review with ⌘P (RX8)", () => {
  const added: FileDiff = {
    ...changed,
    path: "src/queue.ts",
    status: "added",
    blob: "q1",
    added: 2,
    removed: 0,
    hunks: [
      {
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 2,
        section: "",
        lines: [
          { kind: "add", new: 1, text: "// The retries that wait." },
          { kind: "add", new: 2, text: "export class RetryQueue {}" },
        ],
      },
    ],
  };
  const chapter = (title: string, path: string) => ({ title, story: "", note: "", paths: [path], minutes: 1 });
  const firstRead: InboxPull["firstRead"] = {
    state: "read",
    read: {
      summary: "",
      order: [],
      comments: [],
      signals: null,
      chapters: [chapter("Payments", "src/pay.ts"), chapter("The queue", "src/queue.ts")],
      walk: null,
    },
  };
  const start = async (lines: (blob: string) => Promise<string[]> = noLines) => {
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(801, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed, added])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={lines}
        threads={noThreads}
        post={noPost}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    return screen.getByRole("region", { name: "Review !801" });
  };
  const type = (value: string) => {
    fireEvent.keyDown(document.body, { key: "p", ctrlKey: true });
    fireEvent.change(screen.getByRole("combobox"), { target: { value } });
  };

  it("opens a file of another chapter than the one read and closes; Ctrl↵ keeps the palette", async () => {
    await start();
    readChapter();
    // Only the first chapter's files show, and src/queue.ts isn't one.
    expect(screen.queryByRole("article", { name: "src/queue.ts" })).toBeNull();
    type("queue");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter", ctrlKey: true });
    expect(await screen.findByRole("article", { name: "src/queue.ts", hidden: true })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Go to" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(focusedFile()).toBe("src/queue.ts"));
  });

  it("unfolds a hunk zc folded when it goes to a line in it", async () => {
    await start();
    const file = screen.getByRole("article", { name: "src/queue.ts" });
    (file.querySelector(".kd-review-hunk-head") as HTMLElement).focus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "z" });
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "c" });
    expect(codeLine(2, { within: file })).toBeNull();
    type("@retry");
    await screen.findByRole("option", { name: /RetryQueue/ });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    await waitFor(() => expect(cursorLine()).toBe("src/queue.ts 2"));
  });

  it("lands on a symbol's line, unfolding a file marked viewed until V folds it again", async () => {
    const review = await start();
    fireEvent.click(within(review).getAllByRole("checkbox", { name: "Viewed src/queue.ts" })[0] as HTMLElement);
    expect(codeLine(2)).toBeNull();
    type("@retry");
    await screen.findByRole("option", { name: /RetryQueue/ });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    await waitFor(() => expect(cursorLine()).toBe("src/queue.ts 2"));
    // Marked not viewed, then viewed: it folds as any other file, which keeps the focus for the next key.
    const press = () => fireEvent.keyDown(document.activeElement as HTMLElement, { key: "v" });
    press();
    press();
    expect(codeLine(2)).toBeNull();
    await Promise.resolve();
    expect(document.activeElement).toBe(screen.getByRole("article", { name: "src/queue.ts" }));
  });

  it("opens the gap that hides the line :n names and lands on it; Ctrl↵ keeps the palette", async () => {
    const file = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
    const review = await start(() => Promise.resolve(file));
    // Folded, so only pay.ts has lines.
    fireEvent.click(within(review).getAllByRole("checkbox", { name: "Viewed src/queue.ts" })[0] as HTMLElement);
    expect(codeLine(1)).toBeNull();
    type(":1");
    await screen.findByRole("option", { name: /Line 1 of pay.ts/ });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    await waitFor(() => expect(cursorLine()).toBe("src/pay.ts 1"));
    expect(codeLine(30)).toBeNull();
    type(":30");
    await screen.findByRole("option", { name: /Line 30 of pay.ts/ });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(codeLine(30)).toBeTruthy());
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });

  it("says in the file why the gap that hides a line couldn't be read", async () => {
    let reads = 0;
    // The palette's own read works; the gap's fails.
    await start(() => (++reads === 1 ? Promise.resolve(["a", "b", "c"]) : Promise.reject(new Error("offline"))));
    type(":1");
    await screen.findByRole("option", { name: /Line 1 of pay.ts/ });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    const pay = screen.getByRole("article", { name: "src/pay.ts" });
    expect((await within(pay).findByRole("alert")).textContent).toBe("offline");
    expect(document.activeElement).toBe(pay);
  });

  it("says there are no files yet while the changes are read", async () => {
    render(<GoTo files={[]} chapters={null} current={undefined} lines={noLines} onGo={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("There are no files to go to yet.")).toBeTruthy();
  });

  it("doesn't open from a text field", async () => {
    await start();
    commentOnLine(2);
    fireEvent.keyDown(screen.getByRole("textbox", BOX), { key: "p", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("moving through a review by motions (RX13)", () => {
  const hunk = (at: number, text: string) => ({
    oldStart: at,
    oldLines: 1,
    newStart: at,
    newLines: 1,
    section: "",
    lines: [
      { kind: "del" as const, old: at, text: `old ${text}` },
      { kind: "add" as const, new: at, text: `new ${text}` },
    ],
  });
  const pay: FileDiff = { ...changed, hunks: [hunk(3, "pay"), hunk(20, "log")] };
  const other: FileDiff = { ...changed, path: "src/b.ts", blob: "b3", hunks: [hunk(10, "b")] };
  const firstRead: InboxPull["firstRead"] = {
    state: "read",
    read: {
      summary: "Adds retries.",
      order: [
        { path: "src/pay.ts", why: "" },
        { path: "src/b.ts", why: "" },
      ],
      comments: [
        { path: "src/b.ts", line: 10, text: "Log this." },
        { path: "src/b.ts", line: 10, text: "Name it." },
      ],
      signals: { minutes: 5, likelyBugs: 0, testsAdded: false },
      chapters: [],
      walk: null,
    },
  };
  const open = async (wrap: boolean) => {
    const onReviewing = vi.fn();
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={onReviewing}
        inbox={synced([pull(1301, "waiting", { firstRead })])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([pay, other])}
        iterations={noIterations}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={() => Promise.resolve([thread(7, "src/pay.ts", 20, "Why log here?")])}
        post={noPost}
        yours={noYours}
        wrap={wrap}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const review = await screen.findByRole("region", { name: "Review !1301" });
    await screen.findByRole("region", { name: "Thread 7" });
    const keys = (...typed: string[]) => {
      for (const key of typed) fireEvent.keyDown(document.activeElement ?? review, { key });
    };
    const landed = () => (onReviewing.mock.lastCall?.[0] as { landed: string | null } | null)?.landed;
    return { keys, landed };
  };
  const current = () => document.querySelector('[data-suggestion][data-current="true"]');
  const head = (file: string, n: number) =>
    screen.getByRole("article", { name: file }).querySelectorAll(".kd-review-hunk-head")[n];

  it("goes to the next and previous change, file, thread and suggestion, and says where it landed", async () => {
    const { keys, landed } = await open(false);
    keys("]", "c");
    expect(cursorLine()).toBe("src/pay.ts old 3");
    expect(landed()).toBe("change 1 of 3");
    keys("]", "c", "]", "c");
    expect(cursorLine()).toBe("src/b.ts old 10");
    expect(landed()).toBe("change 3 of 3");
    // Without Wrap at the ends, the last stays where it is.
    keys("]", "c");
    expect(cursorLine()).toBe("src/b.ts old 10");
    expect(landed()).toBe("No next change");
    keys("[", "c");
    expect(cursorLine()).toBe("src/pay.ts old 20");
    keys("]", "f");
    expect(focusedFile()).toBe("src/b.ts");
    expect(cursorLine()).toBeTruthy();
    expect(landed()).toBe("file 2 of 2");
    keys("[", "f");
    expect(focusedFile()).toBe("src/pay.ts");
    keys("]", "t");
    expect(cursorLine()).toBe("src/pay.ts 20");
    expect(landed()).toBe("thread 1 of 1");
    keys("]", "s");
    expect(cursorLine()).toBe("src/b.ts 10");
    expect(landed()).toBe("suggestion 1 of 2");
    // Landing on a folded suggestion opens it, and its keys work from its line, which another can share.
    expect(current()?.textContent).toContain("Log this.");
    keys("]", "s");
    expect(landed()).toBe("suggestion 2 of 2");
    expect(current()?.textContent).toContain("Name it.");
    expect(current()?.textContent).toContain("Add to my review");
    keys("a");
    expect(screen.getByText("Your review: 1 comment drafted")).toBeTruthy();
    expect(cursorLine()).toBe("src/b.ts 10");
  });

  it("goes round the ends with Wrap at the ends, and to the top and bottom of the open file with gg and G", async () => {
    const { keys, landed } = await open(true);
    keys("[", "c");
    expect(cursorLine()).toBe("src/b.ts old 10");
    keys("]", "c");
    expect(cursorLine()).toBe("src/pay.ts old 3");
    expect(landed()).toBe("change 1 of 3");
    keys("G");
    expect(cursorLine()).toBe("src/pay.ts 20");
    expect(landed()).toBe("Bottom of src/pay.ts");
    keys("g", "g");
    expect(cursorLine()).toBe("src/pay.ts old 3");
    expect(landed()).toBe("Top of src/pay.ts");
  });

  it("comments on the lines selected with C, but leaves the c of ]c to its motion", async () => {
    const { keys, landed } = await open(true);
    const file = screen.getByRole("article", { name: "src/pay.ts" });
    act(() => file.focus());
    // Colouring redraws a line, which drops a selection in it, so each press selects anew.
    const select = () => {
      const code = [...file.querySelectorAll(".kd-diff-code")].find((el) => el.textContent === "new log");
      const range = document.createRange();
      range.selectNodeContents(code as Node);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    };
    select();
    keys("]", "c");
    expect(landed()).toMatch(/^change /);
    expect(within(file).queryByRole("textbox", BOX)).toBeNull();
    select();
    keys("c");
    expect(within(file).getByRole("textbox", { name: "Comment on src/pay.ts line 20" })).toBeTruthy();
  });

  it("folds the change the focus is in with zc and opens it with zo", async () => {
    const { keys, landed } = await open(false);
    keys("]", "c", "]", "c");
    const file = screen.getByRole("article", { name: "src/pay.ts" });
    expect(file.textContent).toContain("new log");
    keys("z", "c");
    expect(file.textContent).not.toContain("new log");
    expect(file.textContent).toContain("new pay");
    expect(head("src/pay.ts", 1)?.textContent).toContain("hunk 2 of 2 · folded");
    expect(document.activeElement).toBe(head("src/pay.ts", 1));
    expect(landed()).toBe("change 2 of 3 folded");
    // Its lines go, but the thread on line 20 stays, under the head.
    expect(within(file).getByRole("region", { name: "Thread 7" })).toBeTruthy();
    keys("z", "o");
    expect(file.textContent).toContain("new log");
    expect(landed()).toBe("change 2 of 3 unfolded");
  });

  it("keeps the keys of a motion from the window's own keys, such as f for hints", async () => {
    const { keys } = await open(false);
    const seen: string[] = [];
    const reached = (e: KeyboardEvent) => seen.push(e.key);
    window.addEventListener("keydown", reached);
    try {
      keys("]", "f");
      expect(seen).toEqual([]);
      // Option types the brackets on some Mac layouts, and Option or Shift pressed alone keeps the motion begun.
      const on = document.activeElement ?? document.body;
      fireEvent.keyDown(on, { key: "Alt", altKey: true });
      fireEvent.keyDown(on, { key: "]", altKey: true });
      fireEvent.keyDown(document.activeElement ?? on, { key: "Shift", shiftKey: true });
      keys("c");
      expect(cursorLine()).toBe("src/pay.ts old 20");
      expect(seen).toEqual(["Alt", "Shift"]);
      // A key that ends no motion is the window's as before.
      keys("q");
      expect(seen).toEqual(["Alt", "Shift", "q"]);
    } finally {
      window.removeEventListener("keydown", reached);
    }
  });
});

describe("peeking at a definition (RX18)", () => {
  const STEP = {
    path: "src/retry.ts",
    at: [2],
    lines: ["// Again, up to three times.", "export function retry(f) {", "}"],
  };
  /** The review of `changed`, whose added line reads `retry(() => pay(card))`; `find` answers each name looked up. */
  const open = async (
    find: (name: string) => Promise<Definitions>,
    files: FileDiff[] = [changed],
    wrapLines = true,
  ) => {
    const definitions = vi.fn((_pull: unknown, name: string, _path: string) => find(name));
    const onReviewing = vi.fn();
    // jsdom lays nothing out, so `retry` alone is under the pointer, at the window's corner.
    const rect = { left: 0, right: 40, top: 0, bottom: 20 } as DOMRect;
    Object.assign(Range.prototype, {
      getBoundingClientRect: () => rect,
      getClientRects(this: Range) {
        return this.toString() === "retry" ? [rect] : [];
      },
    });
    render(
      <CodeLooks value={{ ...codeLookOf(DEFAULT_SETTINGS), wrapLines }}>
        <PullsView
          merge={noMerge}
          onMergeFailed={() => undefined}
          startStep={() => undefined}
          starting={[]}
          onReviewing={onReviewing}
          inbox={synced([pull(1801, "waiting")])}
          now={NOW}
          onSignIn={vi.fn()}
          onSyncNow={vi.fn()}
          diff={() => Promise.resolve(files)}
          iterations={noIterations}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={noLines}
          definitions={definitions}
          threads={noThreads}
          post={noPost}
          yours={noYours}
        />
      </CodeLooks>,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    const review = await screen.findByRole("region", { name: "Review !1801" });
    const [name] = await within(review).findAllByText("retry");
    if (!name) throw new Error("No name");
    const pay = within(review).getByRole("article", { name: "src/pay.ts" });
    /** The cursor on the line whose names gd looks up. */
    const onLine = () => clickInLine(3, { within: pay });
    const gd = () => {
      for (const key of ["g", "d"]) fireEvent.keyDown(document.activeElement ?? review, { key });
    };
    const landed = () => (onReviewing.mock.lastCall?.[0] as { landed: string | null } | null)?.landed;
    return { review, name, pay, onLine, gd, landed, definitions };
  };
  const found = (...files: FoundFile[]): Promise<Definitions> =>
    Promise.resolve({ state: "found", files, more: false });
  const peekOf = (name: string) => screen.findByRole("dialog", { name: `Definition of ${name}` });
  const noPeek = () => expect(screen.queryByRole("dialog", { name: /^Definition of/ })).toBeNull();
  /** The declaration's line as the peek marks it: its number, which is drawn, and its code. */
  const declared = (peek: HTMLElement) => {
    const line = peek.querySelector<HTMLElement>("[data-at]");
    return line && `${line.dataset.no} ${line.textContent}`;
  };

  it("wraps long lines in the peek only when Settings › Wrap long lines is on", async () => {
    for (const wraps of [true, false]) {
      const { onLine, gd } = await open(() => found(STEP), [changed], wraps);
      onLine();
      gd();
      const peek = await peekOf("retry");
      await waitFor(() => expect(peek.querySelector(".kd-peek-code")).not.toBeNull());
      expect(peek.querySelector(".kd-peek-code")?.hasAttribute("data-wrap")).toBe(wraps);
      cleanup();
    }
  });

  it("looks up a name of the cursor's line once the arrow keys took it from the one clicked", async () => {
    const { name, pay, onLine, gd, definitions } = await open(() => found(STEP));
    onLine();
    fireEvent.click(name, { clientX: 5, clientY: 5 });
    // Within one file the focus stays where it was.
    clickInLine(3, { removed: true, within: pay });
    gd();
    await waitFor(() => expect(definitions).toHaveBeenCalled());
    expect(definitions.mock.lastCall?.[1]).toBe("pay");
  });

  it("looks up the line's names in turn with gd, and Esc closes the peek but not the review", async () => {
    const { review, onLine, gd, definitions } = await open((name) =>
      name === "retry" ? found(STEP) : found({ path: "src/pay.ts", at: [3], lines: ["", "", "function pay(card) {}"] }),
    );
    onLine();
    gd();
    let peek = await peekOf("retry");
    await within(peek).findByText("src/retry.ts:2");
    expect(definitions).toHaveBeenLastCalledWith(
      { organization: "contoso", repositoryId: "r-web-shop", id: 1801 },
      "retry",
      "src/pay.ts",
    );
    // The code around it, its line marked; the pull request doesn't add it.
    expect(declared(peek)).toBe("2 export function retry(f) {");
    expect(peek.textContent).toContain("Again, up to three times.");
    expect(within(peek).getByText("not changed here")).toBeTruthy();
    gd();
    peek = await peekOf("pay");
    await within(peek).findByText("src/pay.ts:3");
    expect(within(peek).getByText("new in this PR")).toBeTruthy();
    // The review's own keys don't act from inside it.
    fireEvent.keyDown(peek, { key: "v" });
    expect(within(within(review).getByRole("article", { name: "src/pay.ts" })).getByRole("checkbox")).toHaveProperty(
      "checked",
      false,
    );
    peek.focus();
    fireEvent.keyDown(peek, { key: "G" });
    expect(document.activeElement).toBe(peek);
    fireEvent.keyDown(peek, { key: "Escape" });
    await waitFor(noPeek);
    expect(screen.getByRole("region", { name: "Review !1801" })).toBe(review);
  });

  it("takes the name selected before the one under the pointer, and that before the focused line's first", async () => {
    const { review, name, onLine, gd, definitions } = await open(() => found(STEP));
    const asked = () => definitions.mock.lastCall?.[1];
    onLine();
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    const code = name.closest(".kd-diff-code");
    if (!code) throw new Error("No code");
    const text = [...code.querySelectorAll("*"), code]
      .flatMap((el) => [...el.childNodes])
      .find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.includes("card"));
    if (!text) throw new Error("No card");
    const from = text.textContent?.indexOf("card") ?? 0;
    window.getSelection()?.setBaseAndExtent(text, from, text, from + 4);
    gd();
    await peekOf("card");
    expect(asked()).toBe("card");
    fireEvent.keyDown(review, { key: "Escape" });
    await waitFor(noPeek);
    window.getSelection()?.removeAllRanges();
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    gd();
    await peekOf("retry");
  });

  it("takes the name at the cursor before the line's others", async () => {
    const { name, onLine, gd, definitions } = await open(() => found(STEP));
    onLine();
    const code = name.closest(".kd-diff-code") as HTMLElement;
    // Between the a and the r of `card`, by the column, since colours split the line into texts.
    window.getSelection()?.collapse(...pointAt(code, (code.textContent ?? "").indexOf("card") + 2));
    gd();
    await peekOf("card");
    gd();
    await peekOf("retry");
    expect(definitions.mock.calls.map((call) => call[1])).toEqual(["card", "retry"]);
  });

  it("lists the declarations when more than one fits, and shows the one picked", async () => {
    const other = { path: "src/again.ts", at: [1], lines: ["export const retry = (f) => f();"] };
    // A line that only calls it isn't one of them, though main sent it.
    const call = { path: "src/use.ts", at: [2], lines: ["function use() {", "  retry(a,", "    b);", "}"] };
    const { onLine, gd } = await open(() => found(STEP, other, call));
    onLine();
    gd();
    const peek = await peekOf("retry");
    await within(peek).findByText("2 declarations of retry");
    expect(within(peek).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(within(peek).getByRole("button", { name: /src\/again\.ts:1/ }));
    expect(declared(peek)).toBe("1 export const retry = (f) => f();");
    fireEvent.click(within(peek).getByRole("button", { name: "All 2" }));
    expect(within(peek).getAllByRole("listitem")).toHaveLength(2);
  });

  it("says when there is no clone yet, no declaration, or the search failed", async () => {
    const { onLine, gd, landed } = await open((name) =>
      name === "retry"
        ? Promise.resolve({ state: "no-clone" })
        : name === "pay"
          ? found()
          : Promise.reject(new Error("git broke")),
    );
    gd();
    expect(landed()).toBe("No name to look up here");
    noPeek();
    onLine();
    gd();
    await within(await peekOf("retry")).findByText(/no copy of this pull request's code yet/);
    gd();
    await within(await peekOf("pay")).findByText(/No declaration of pay found/);
    gd();
    expect((await within(await peekOf("card")).findByRole("alert")).textContent).toBe(
      "Couldn't look for card: git broke",
    );
  });

  it("drops the answer about a name gd has moved on from", async () => {
    let late: (d: Definitions) => void = () => undefined;
    const { onLine, gd } = await open((name) =>
      name === "retry" ? new Promise((resolve) => (late = resolve)) : found({ ...STEP, path: "src/pay.ts" }),
    );
    onLine();
    gd();
    await within(await peekOf("retry")).findByText("Looking for retry…");
    gd();
    const peek = await peekOf("pay");
    await within(peek).findByText("src/pay.ts:2");
    await act(async () => late({ state: "found", files: [STEP], more: false }));
    expect(screen.getByRole("dialog", { name: "Definition of pay" }).textContent).toContain("src/pay.ts:2");
  });

  it("opens on a pointer resting on a name, without taking the focus, and closes once it leaves", async () => {
    const { review, name, definitions } = await open(() => found(STEP));
    const before = document.activeElement;
    // Passing over it, or pressing on it, isn't resting.
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    fireEvent.mouseMove(review, { clientX: 500, clientY: 500 });
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5, buttons: 1 });
    // Past the 400 ms a pointer rests before a peek opens.
    await new Promise((r) => setTimeout(r, 500));
    expect(definitions).not.toHaveBeenCalled();
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    const peek = await peekOf("retry");
    expect(peek.textContent).toContain("src/retry.ts:2");
    expect(document.activeElement).toBe(before);
    // On the way into the peek it stays; off both it goes.
    fireEvent.mouseMove(review, { clientX: 500, clientY: 500 });
    fireEvent.mouseMove(peek, { clientX: 500, clientY: 500 });
    // Past the 300 ms a peek waits before it closes.
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("dialog", { name: "Definition of retry" })).toBe(peek);
    fireEvent.mouseMove(review, { clientX: 500, clientY: 500 });
    await waitFor(noPeek);
  });

  it("stays when the pointer leaves it once the focus came into it, as with ⌘F", async () => {
    const { review, name } = await open(() => found(STEP));
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    const peek = await peekOf("retry");
    act(() => within(peek).getAllByRole("button")[0]?.focus());
    fireEvent.mouseMove(review, { clientX: 500, clientY: 500 });
    // Past the 300 ms a peek waits before it closes.
    await new Promise((r) => setTimeout(r, 400));
    expect(peek.isConnected).toBe(true);
  });

  it("leaves ↵ on a row of the file tree to the row", async () => {
    const { name, pay } = await open(() => found(STEP));
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    await peekOf("retry");
    const row = screen.getByRole("treeitem", { name: /^pay\.ts/ });
    act(() => row.focus());
    fireEvent.keyDown(row, { key: "Enter" });
    expect(pay.contains(document.activeElement)).toBe(true);
  });

  it("closes on Esc alone, and keeps the comment being written", async () => {
    const { review, name, pay } = await open(() => found(STEP));
    commentOnLine(3, { within: pay });
    const box = within(review).getByRole("textbox", { name: "Comment on src/pay.ts line 3" });
    fireEvent.change(box, { target: { value: "Why twice?" } });
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    await peekOf("retry");
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(noPeek);
    expect(within(review).getByDisplayValue("Why twice?")).toBe(box);
  });

  it("opens no peek for an answer that comes after the pointer left the review", async () => {
    let late: (d: Definitions) => void = () => undefined;
    const { review, name, definitions } = await open(() => new Promise((resolve) => (late = resolve)));
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    await waitFor(() => expect(definitions).toHaveBeenCalled());
    fireEvent.mouseLeave(review);
    await act(async () => late({ state: "found", files: [STEP], more: false }));
    // Long enough for the late answer to have been drawn.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    noPeek();
  });

  it("stays quiet for a resting pointer when nothing is found, and says once that there is no clone", async () => {
    const answers: Definitions[] = [
      { state: "found", files: [], more: false },
      { state: "no-clone" },
      { state: "no-clone" },
    ];
    const { review, name, definitions } = await open(() => Promise.resolve(answers.shift() ?? { state: "no-clone" }));
    const rest = async (times: number) => {
      fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
      await waitFor(() => expect(definitions).toHaveBeenCalledTimes(times));
      await act(async () => undefined);
    };
    await rest(1);
    noPeek();
    await rest(2);
    await within(await peekOf("retry")).findByText(/no copy/);
    fireEvent.mouseMove(review, { clientX: 500, clientY: 500 });
    await waitFor(noPeek);
    await rest(3);
    noPeek();
  });

  /** A new file in the pull request that holds STEP. */
  const added: FileDiff = {
    path: STEP.path,
    status: "added",
    binary: false,
    added: 3,
    removed: 0,
    blob: "b3",
    hunks: [
      {
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 3,
        section: "",
        lines: STEP.lines.map((text, i) => ({ kind: "add", new: i + 1, text })),
      },
    ],
  };
  /** `changed` without the name looked up. */
  const quiet: FileDiff = {
    ...changed,
    hunks: changed.hunks.map((h) => ({ ...h, lines: [{ kind: "add", new: 3, text: "run(card)" }] })),
  };
  const onLineOf = (review: HTMLElement, path: string, line: number) =>
    clickInLine(line, { within: within(review).getByRole("article", { name: path }) });

  it("goes to the definition's line in Files with ↵, when the diff shows it", async () => {
    const { review, name, gd } = await open(() => found(STEP), [changed, added]);
    onLineOf(review, "src/pay.ts", 3);
    gd();
    const peek = await peekOf("retry");
    await within(peek).findByRole("button", { name: /^Go to definition/ });
    fireEvent.keyDown(peek, { key: "Enter" });
    await waitFor(noPeek);
    expect(cursorLine()).toBe("src/retry.ts 2");
    expect(name.isConnected).toBe(true);
  });

  it("shows the whole file for a definition the diff doesn't show, or shows as another push has it", async () => {
    const lines = [...STEP.lines, ...Array.from({ length: 30 }, (_, i) => `const after${i} = ${i};`)];
    const { review, gd } = await open(
      () => found({ ...STEP, lines: ["// Moved down.", ...lines], at: [3] }),
      [changed, added],
    );
    onLineOf(review, "src/pay.ts", 3);
    gd();
    const peek = await peekOf("retry");
    const go = await within(peek).findByRole("button", { name: /^Go to definition/ });
    expect(peek.textContent).not.toContain("after29");
    fireEvent.click(go);
    expect(peek.textContent).toContain("const after29 = 29;");
    expect(declared(peek)).toBe("3 export function retry(f) {");
    expect(within(peek).queryByRole("button", { name: /^Go to definition/ })).toBeNull();
    // The button pressed is gone, and the file has the focus with the cursor on the declaration.
    expect(document.activeElement).toBe(within(peek).getByRole("textbox", { name: "Lines of src/retry.ts" }));
    expect(window.getSelection()?.anchorNode?.parentElement?.closest("[data-no]")).toBe(
      peek.querySelector("[data-at]"),
    );
    // ⌘F there finds in the file, not in the review behind it, and Esc closes the box alone.
    const { count, field } = await findWord("after29");
    expect(count).toBe("1 of 1");
    expect(peek.contains(field)).toBe(true);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(peek.isConnected).toBe(true);
    expect(document.activeElement).toBe(within(peek).getByRole("textbox", { name: "Lines of src/retry.ts" }));
  });

  it("lists the uses on added lines with ⇧↵, and goes to the one picked", async () => {
    const again: FileDiff = {
      ...added,
      path: "src/again.ts",
      hunks: [
        { ...added.hunks[0], lines: [{ kind: "add", new: 1, text: "log(`${retry(f)}`);" }] },
      ] as FileDiff["hunks"],
    };
    const { review, gd } = await open(() => found(STEP), [changed, added, again]);
    onLineOf(review, "src/pay.ts", 3);
    gd();
    const peek = await peekOf("retry");
    await within(peek).findByText("src/retry.ts:2");
    // Its declaration, which the pull request adds, is no use of it.
    within(peek).getByRole("button", { name: /^2 uses in this PR/ });
    fireEvent.keyDown(peek, { key: "Enter", shiftKey: true });
    const uses = within(within(peek).getByRole("list", { name: "Uses of retry in this PR" })).getAllByRole("button");
    expect(uses.map((u) => u.textContent)).toEqual([
      "src/pay.ts:3retry(() => pay(card))",
      "src/again.ts:1log(`${retry(f)}`);",
    ]);
    fireEvent.keyDown(peek, { key: "Enter", shiftKey: true });
    expect(within(peek).queryByRole("list")).toBeNull();
    fireEvent.keyDown(peek, { key: "Enter", shiftKey: true });
    fireEvent.click(within(peek).getByRole("button", { name: /src\/again\.ts:1/ }));
    await waitFor(noPeek);
    expect(cursorLine()).toBe("src/again.ts 1");
  });

  it("keeps the uses open when the search ends while they are being read", async () => {
    let late: (d: Definitions) => void = () => undefined;
    const { onLine, gd } = await open(() => new Promise((resolve) => (late = resolve)));
    onLine();
    gd();
    const peek = await peekOf("retry");
    await within(peek).findByText("Looking for retry…");
    fireEvent.keyDown(peek, { key: "Enter", shiftKey: true });
    const use = within(peek).getByRole("button", { name: /src\/pay\.ts:3/ });
    use.focus();
    await act(async () => late({ state: "found", files: [STEP], more: false }));
    await within(peek).findByText("src/retry.ts:2");
    expect(document.activeElement).toBe(use);
  });

  it("leaves ↵ to a button in focus while the pointer's peek is open, and takes it from the review itself", async () => {
    const { review, name, pay, onLine } = await open(() => found(STEP));
    const wrap = within(pay).getByRole("button", { name: /^Wrap/ });
    act(() => onLine());
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    const peek = await peekOf("retry");
    // Not prevented, so the browser presses the button.
    expect(fireEvent.keyDown(wrap, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(wrap, { key: "Enter", shiftKey: true })).toBe(true);
    // In code ↵ comments on the line, whatever the pointer rests on.
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter", shiftKey: true });
    expect(peek.textContent).not.toContain("Uses");
    fireEvent.keyDown(review, { key: "Enter", shiftKey: true });
    within(peek).getByRole("list", { name: "Uses of retry in this PR" });
    expect(document.activeElement).toBe(peek);
    // Used now, so it stays though the pointer leaves it.
    fireEvent.mouseMove(review, { clientX: 500, clientY: 500 });
    // Past the 300 ms a peek waits before it closes.
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(screen.getByRole("dialog", { name: "Definition of retry" })).toBe(peek);
  });

  it("comments on the cursor's line with ↵ while the pointer's peek is open", async () => {
    const { name, pay, onLine } = await open(() => found(STEP));
    act(() => onLine());
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    await peekOf("retry");
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" });
    expect(document.activeElement).toBe(within(pay).getByRole("textbox", BOX));
  });

  it("goes back to the definition when the answer takes away the only use, its declaration", async () => {
    let late: (d: Definitions) => void = () => undefined;
    const { review, gd } = await open(() => new Promise((resolve) => (late = resolve)), [added, quiet]);
    onLineOf(review, "src/retry.ts", 2);
    gd();
    const peek = await peekOf("retry");
    fireEvent.keyDown(peek, { key: "Enter", shiftKey: true });
    within(peek)
      .getByRole("button", { name: /src\/retry\.ts:2/ })
      .focus();
    await act(async () => late({ state: "found", files: [STEP], more: false }));
    await waitFor(() => expect(declared(peek)).toBe("2 export function retry(f) {"));
    expect(within(peek).queryByRole("button", { name: /in this PR/ })).toBeNull();
    expect(document.activeElement).toBe(peek);
  });

  it("goes on to the line's next name with gd from a peek the pointer opened", async () => {
    const { review, name, gd } = await open(() => found(STEP));
    fireEvent.mouseMove(name, { clientX: 5, clientY: 5 });
    await peekOf("retry");
    fireEvent.keyDown(review, { key: "Enter", shiftKey: true });
    gd();
    const peek = await peekOf("pay");
    expect(within(peek).queryByRole("list")).toBeNull();
  });

  it("leaves out a declaration that another push has on another line, and not the use on its line", async () => {
    const calls: FileDiff = {
      ...added,
      hunks: [
        {
          ...added.hunks[0],
          lines: [
            { kind: "add", new: 1, text: "export function retry(f) {" },
            { kind: "add", new: 2, text: "  return retry(f);" },
          ],
        },
      ] as FileDiff["hunks"],
    };
    const { review, gd } = await open(() => found(STEP), [calls, quiet]);
    onLineOf(review, "src/retry.ts", 1);
    gd();
    const peek = await peekOf("retry");
    await within(peek).findByText("src/retry.ts:2");
    fireEvent.keyDown(peek, { key: "Enter", shiftKey: true });
    expect(within(within(peek).getByRole("list")).getAllByRole("button")[0]?.textContent).toBe(
      "src/retry.ts:2return retry(f);",
    );
    expect(within(within(peek).getByRole("list")).getAllByRole("button")).toHaveLength(1);
  });
});

describe("the review's keys, menus and counts (#1741)", () => {
  const THREADS = [
    thread(1, "src/pay.ts", 3, "Retry once?"),
    thread(2, null, null, "Nice work"),
    thread(3, "src/pay.ts", 3, "And the logs?"),
  ];
  const open = async (over: Partial<Parameters<typeof PullsView>[0]> = {}, about: Partial<InboxPull> = {}) => {
    render(
      <PullsView
        merge={noMerge}
        onMergeFailed={() => undefined}
        startStep={() => undefined}
        starting={[]}
        onReviewing={() => undefined}
        inbox={synced([pull(1741, "waiting", about)])}
        now={NOW}
        onSignIn={vi.fn()}
        onSyncNow={vi.fn()}
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        yours={noYours}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
        {...over}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Start review/ }));
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    return screen.getByRole("region", { name: "Review !1741" });
  };
  const inReview = () => screen.queryByRole("region", { name: "Review !1741" }) !== null;
  const tabOf = (name: RegExp) => screen.getByRole("tab", { name });
  const press = (key: string, more = {}) => fireEvent.keyDown(document.activeElement as Element, { key, ...more });

  it("opens a file row's menu, which copies its path and marks it viewed", async () => {
    await open();
    const walk = within(screen.getByRole("navigation", { name: "Changed files" }));
    fireEvent.contextMenu(walk.getByRole("button", { name: /pay\.ts/ }));
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "Copy path" })).toBeTruthy();
    // Without a checkout of the repository there is no file to open.
    expect(menu.queryByRole("menuitem", { name: "Open in editor" })).toBeNull();
    fireEvent.click(menu.getByRole("menuitem", { name: /^Mark viewed/ }));
    expect(walk.getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/pay.ts" }).checked).toBe(true);
  });

  it("says why when a file row's Open in editor fails", async () => {
    const openFile = vi.fn(() => Promise.reject(new Error("No editor here")));
    render(
      <PullReview
        pull={pull(1741, "waiting")}
        now={NOW}
        syncedAt=""
        diff={() => Promise.resolve([changed])}
        iterations={noIterations}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={noLines}
        threads={noThreads}
        post={noPost}
        onReviewing={() => undefined}
        readYours={undefined}
        onBack={() => undefined}
        openFile={openFile}
      />,
    );
    openFiles();
    await screen.findByRole("article", { name: "src/pay.ts" });
    const walk = within(screen.getByRole("navigation", { name: "Changed files" }));
    fireEvent.contextMenu(walk.getByRole("button", { name: /pay\.ts/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Open in editor" }));
    expect(openFile).toHaveBeenCalledWith("src/pay.ts", null);
    expect((await screen.findByRole("alert")).textContent).toContain("No editor here");
  });

  it("leaves generated files out of the Files tab's count", async () => {
    await open({ diff: () => Promise.resolve([changed, { ...changed, path: "package-lock.json" }]) });
    expect(tabOf(/^Files/).textContent).toBe("Files · 1");
  });

  it("walks its tabs with the arrows, Home and End, one of them in the tab order, and keeps the focus there", async () => {
    await open();
    const picked = () => screen.getByRole("tab", { selected: true });
    act(() => tabOf(/^Files/).focus());
    // Threads and Iterations take the focus when they open with a click.
    for (const [key, name] of [
      ["ArrowRight", "Threads"],
      ["ArrowRight", "Iterations"],
      ["ArrowRight", "Overview"],
      ["ArrowLeft", "Iterations"],
      ["Home", "Overview"],
      ["End", "Iterations"],
    ] as const) {
      press(key);
      expect(picked().textContent).toContain(name);
      expect(document.activeElement).toBe(picked());
      expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toEqual([picked()]);
      expect(screen.getByRole("tabpanel", { name })).toBeTruthy();
    }
  });

  it("gives a lost focus back to the tab shown", async () => {
    const review = await open({ threads: () => Promise.resolve(THREADS) });
    const target = () => document.querySelector("[data-view-focus]");
    expect(target()).toBe(review);
    for (const name of ["Threads", "Iterations"]) {
      fireEvent.click(tabOf(new RegExp(`^${name}`)));
      expect(target()).toBe(screen.getByRole("region", { name: `${name} tab` }));
    }
    // Overview's text, which is what scrolls there, so Space and Page Down scroll it.
    fireEvent.click(tabOf(/^Overview/));
    expect(target()?.className).toBe("kd-overview-text");
    expect(document.activeElement).toBe(target());
  });

  it("walks the threads with J, K, the arrows, gg and G, round the ends only with Wrap at the ends", async () => {
    for (const wrap of [false, true]) {
      await open({ threads: () => Promise.resolve(THREADS), wrap });
      fireEvent.click(tabOf(/^Threads/));
      const list = screen.getByRole("navigation", { name: "Threads" });
      const at = () => list.querySelector('[aria-current="true"]')?.textContent;
      const first = at();
      press("ArrowUp");
      const wrapped = at();
      expect(wrapped === first).toBe(!wrap);
      press("G", { shiftKey: true });
      const last = at();
      expect(last).not.toBe(first);
      if (wrap) expect(wrapped).toBe(last);
      press("j");
      expect(at()).toBe(wrap ? first : last);
      press("End");
      press("g");
      expect(at()).toBe(last);
      press("g");
      expect(at()).toBe(first);
      press("ArrowDown");
      expect(at()).not.toBe(first);
      press("Home");
      expect(at()).toBe(first);
      cleanup();
    }
  });

  it("walks the pushes round the ends with Wrap at the ends", async () => {
    const push = (id: number): PullIteration => ({
      id,
      author: "Anna Lind",
      created: "2026-12-16T10:00:00Z",
      head: `h${id}`,
      commits: [],
      files: 1,
      paths: ["src/pay.ts"],
      reviewed: false,
    });
    for (const wrap of [false, true]) {
      await open({ iterations: () => Promise.resolve([push(1), push(2)]), wrap });
      fireEvent.click(await screen.findByRole("tab", { name: "Iterations · 2" }));
      const rows = () => [...document.querySelectorAll(".kd-pushes-row")];
      const at = () => rows().findIndex((r) => r.getAttribute("aria-current") === "true");
      press("Home");
      expect(at()).toBe(0);
      press("ArrowUp");
      expect(at()).toBe(wrap ? rows().length - 1 : 0);
      press("G", { shiftKey: true });
      expect(at()).toBe(rows().length - 1);
      cleanup();
    }
  });

  it("closes a comment, a reply and an edited suggestion on Esc from their buttons too, and stays in the review", async () => {
    const firstRead: InboxPull["firstRead"] = {
      state: "read",
      read: {
        summary: "",
        order: [],
        comments: [{ path: "src/pay.ts", line: 3, text: "Log the retry." }],
        signals: null,
        chapters: null,
        walk: null,
      },
    };
    await open({ threads: () => Promise.resolve(THREADS.slice(0, 1)) }, { firstRead });
    const file = screen.getByRole("article", { name: "src/pay.ts" });
    const escFrom = (box: HTMLElement) => {
      const button = box.closest(".kd-comment")?.querySelector("button") as HTMLElement;
      act(() => button.focus());
      fireEvent.keyDown(button, { key: "Escape" });
      expect(box.isConnected).toBe(false);
      expect(inReview()).toBe(true);
    };
    commentOnLine(3, { within: file });
    escFrom(within(file).getByRole("textbox", { name: "Comment on src/pay.ts line 3" }));
    fireEvent.click(await within(file).findByRole("button", { name: "Reply" }));
    escFrom(within(file).getByRole("textbox", { name: "Reply in thread 1" }));
    fireEvent.keyDown(within(file).getByRole("button", { name: /^Suggested comment/ }), { key: "e" });
    escFrom(within(file).getByRole("textbox", { name: "Edit the suggestion on src/pay.ts line 3" }));
  });

  it("shows R on Reply in Threads, where the key is, and not beside the code", async () => {
    await open({ threads: () => Promise.resolve(THREADS.slice(0, 1)) });
    expect((await screen.findByRole("button", { name: /^Reply/ })).textContent).toBe("Reply");
    fireEvent.click(tabOf(/^Threads/));
    expect(screen.getByRole("button", { name: /^Reply/ }).textContent).toBe("ReplyR");
  });

  it("says ⌘F looks through no comments when the only one is on the whole pull request", async () => {
    await open({ threads: () => Promise.resolve(THREADS.slice(1, 2)) });
    await screen.findByText("Nice work");
    await findWord("retry");
    expect(screen.getByText(/comments/, { selector: ".kd-find *" })).toBeTruthy();
  });

  it("leaves zen mode on Esc, but not from a text box", async () => {
    const review = await open();
    fireEvent.keyDown(review, { key: "Z", shiftKey: true });
    const zen = () => screen.queryByRole("button", { name: /^Leave zen/ }) !== null;
    const box = document.createElement("textarea");
    review.append(box);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(zen()).toBe(true);
    box.remove();
    fireEvent.keyDown(review, { key: "Escape" });
    expect(zen()).toBe(false);
  });
});
