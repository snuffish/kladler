// @vitest-environment jsdom
import type {
  Inbox,
  InboxPull,
  Work,
  WorkItemDetails,
  WorkItemKey,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { Card } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findItems, type PaletteContext, paletteItems } from "../../../src/renderer/palette/items.js";
import { Palette } from "../../../src/renderer/palette/Palette.js";
import { pastRecords, usePastRecords } from "../../../src/renderer/palette/records.js";
import { GoTo } from "../../../src/renderer/pulls/GoTo.js";
import { written } from "../../../src/renderer/tour/features/feature.js";
import { FEATURE_GROUPS } from "../../../src/renderer/tour/features/index.js";
import { TOGGLE_SIDEBAR } from "../../../src/renderer/window/sidebar.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import type { HistoryBridge, PastDecision, PastSession } from "../../../src/shared/ipc.js";
import "../../helpers/setup-ui-sdk.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(cleanup);

const approval: Card = { id: "c1", kind: "approval", tool: "Bash", detail: "npm test", rule: null };

function context(over: Partial<PaletteContext> = {}): PaletteContext {
  return {
    mac: true,
    queue: [{ sessionId: "2", since: 0, card: approval }],
    sessions: [
      { id: "1", name: "kladler", ring: "idle", status: "Idle", age: "now", path: "~/Projects/kladler" },
      { id: "2", name: "dotfiles", ring: "waiting", status: "Approval", age: "2m", path: "~/dotfiles" },
    ],
    numbered: ["1", "2"],
    visited: [],
    session: "1",
    reviewable: true,
    sessionName: (id) => (id === "2" ? "dotfiles" : `Session ${id}`),
    records: [],
    inbox: { state: "signed-out" },
    openPull: vi.fn(),
    work: { state: "signed-out" },
    openItem: vi.fn(),
    startItem: vi.fn(),
    reopen: vi.fn(),
    openDecision: vi.fn(),
    openCard: vi.fn(),
    go: vi.fn(),
    maximize: vi.fn(),
    newSession: vi.fn(),
    next: vi.fn(),
    review: vi.fn(),
    shortcuts: vi.fn(),
    feedback: vi.fn(),
    theme: vi.fn(),
    zoom: vi.fn(),
    settings: vi.fn(),
    tour: vi.fn(),
    vimKeys: true,
    ...over,
  };
}

it("finds every feature by its name, which opens the Tour on it, and one that is a command as that command", () => {
  const tour = vi.fn();
  const items = paletteItems(context({ tour }));
  const commands = new Set(items.filter((i) => i.group === "Commands").map((i) => i.id));
  for (const { features } of FEATURE_GROUPS) {
    for (const feature of features) {
      const its = (feature.commands ?? []).map((id) => `command-${id}`).filter((id) => commands.has(id));
      const name = written(feature.name, true, DEFAULT_KEYS);
      const found = findItems(items, name).map((i) => i.id);
      expect(found.includes(`feature-${feature.id}`), feature.id).toBe(its.length === 0);
      for (const id of its) expect(found, feature.id).toContain(id);
    }
  }
  const undo = items.find((i) => i.id === "feature-undo-an-answer");
  expect(undo).toMatchObject({ group: "Features", label: "Undo an answer", detail: "Needs you · U" });
  undo?.run();
  expect(tour).toHaveBeenCalledExactlyOnceWith("undo-an-answer");
  // A command that a session has is a feature's row while none is shown.
  const none = paletteItems(context({ session: null }));
  expect(none.some((i) => i.id === "feature-review")).toBe(true);
});

/** What the palette lists but the Tour's features, which come after everything else. */
const withoutFeatures = (c: PaletteContext) => paletteItems(c).filter((i) => i.group !== "Features");

it("lists the features after all you can go to, however well they match", () => {
  const found = findItems(paletteItems(context()), "new");
  const first = found.findIndex((i) => i.group === "Features");
  expect(found[0]?.label).toBe("Start a session");
  expect(found[first]?.label).toMatch(/^New /);
  expect(found.slice(first).every((i) => i.group === "Features")).toBe(true);
});

it("finds the zoom, with its keys", () => {
  const zoom = vi.fn();
  const items = paletteItems(context({ zoom })).filter((i) => i.id.startsWith("command-zoom"));
  expect(items.map((i) => [i.label, i.keys])).toEqual([
    ["Zoom in", "⌘+"],
    ["Zoom out", "⌘−"],
    ["Zoom to actual size", undefined],
  ]);
  for (const item of items) item.run();
  expect(zoom.mock.calls).toEqual([["in"], ["out"], ["reset"]]);
});

const past = (sessionId: string, title: string, cwd: string): PastSession => ({
  sessionId,
  title,
  cwd,
  lastModified: 1,
  gitBranch: null,
  screens: 0,
  decisions: 1,
  repository: cwd,
});

const decided = (sessionId: string, id: string, topic: string, over: Partial<PastDecision> = {}): PastDecision => ({
  sessionId,
  id,
  topic,
  date: "2026-12-16",
  at: 1,
  status: "active",
  picked: [],
  recommendation: null,
  options: [],
  comments: [],
  note: "",
  dsl: "",
  surface: {
    kind: "surface",
    id: "s",
    args: [],
    props: {},
    children: [],
    span: { line: 1, col: 1, endLine: 1, endCol: 1 },
  },
  data: {},
  ...over,
});

const pull = (id: number, title: string, group: InboxPull["group"] = "waiting"): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  projectId: "p-shop",
  repository: "web-shop",
  repositoryId: "r-web-shop",
  id,
  title,
  author: { id: "anna", name: "Anna Lind" },
  created: "2026-12-16T10:00:00Z",
  draft: false,
  source: `feature/${id}`,
  target: "main",
  head: "abc",
  conflicts: false,
  reviewers: [],
  stats: { files: 1, added: 1, removed: 0 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  url: `https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/${id}`,
  me: "me",
  askedAs: "me",
  group,
  firstRead: null,
  toWorkThrough: null,
});

const synced = (pulls: InboxPull[]): Inbox => ({
  state: "synced",
  at: "2026-12-16T11:58:00Z",
  pulls,
  failures: [],
  error: null,
});

const options = () => screen.getAllByRole("option").map((o) => o.querySelector(".kd-palette-label")?.textContent);
const noDevOps = { organizations: async () => [], read: () => Promise.reject(new Error("Nothing is read here")) };
const find = () => screen.getByRole("combobox", { name: "Jump to a card, a session, a command or a setting" });

describe("the palette", () => {
  it("lists the session shown before this one first and this one last, keeping the sidebar's keys", () => {
    const sessions = ["1", "2", "3"].map((id) => ({
      id,
      name: `session${id}`,
      ring: "idle" as const,
      status: "Idle",
      age: "now",
      path: "~/p",
    }));
    // On session1, then session3, now on session2.
    const numbered = ["1", "2", "3"];
    const items = paletteItems(context({ sessions, numbered, visited: ["2", "3", "1"] })).filter(
      (i) => i.group === "Sessions",
    );
    expect(items.map((i) => [i.label, i.keys])).toEqual([
      ["session3", "⌘3"],
      ["session1", "⌘1"],
      ["session2", "⌘2"],
    ]);
    // Never-shown sessions keep the sidebar's order, after the shown ones.
    const fresh = paletteItems(context({ sessions, numbered, visited: ["2"] })).filter((i) => i.group === "Sessions");
    expect(fresh.map((i) => i.label)).toEqual(["session1", "session3", "session2"]);
  });

  it("gives ⌘1–9 to each sidebar row's focused session, and none to the rest of its row", () => {
    const sessions = ["1", "2", "3"].map((id) => ({
      id,
      name: `session${id}`,
      ring: "idle" as const,
      status: "Idle",
      age: "now",
      path: "~/p",
    }));
    // Sessions 1 and 2 share the first row, which focuses 2.
    const items = paletteItems(context({ sessions, numbered: ["2", "3"] })).filter((i) => i.group === "Sessions");
    expect(items.map((i) => [i.label, i.keys])).toEqual([
      ["session1", undefined],
      ["session2", "⌘1"],
      ["session3", "⌘2"],
    ]);
  });

  it("lists only each group's newest under All until something is typed, and steps through tabs with Tab and ⇧Tab", () => {
    const records = Array.from({ length: 8 }, (_, i) => ({
      id: `screen-${i}`,
      sessionId: "s",
      label: `screen ${i}`,
      detail: "Old session",
    }));
    render(<Palette items={paletteItems(context({ records }))} devOps={noDevOps} acts={context()} onClose={vi.fn()} />);
    const tab = () => screen.getByRole("tab", { selected: true }).textContent;
    expect(tab()).toBe("All");
    expect(options().filter((o) => o?.startsWith("screen"))).toHaveLength(5);
    expect(screen.getByText("3 more under Surfaces and decisions")).toBeTruthy();
    // Typed words search everything, not only the newest.
    fireEvent.change(find(), { target: { value: "screen" } });
    expect(options().filter((o) => o?.startsWith("screen "))).toHaveLength(8);
    fireEvent.change(find(), { target: { value: "" } });
    fireEvent.keyDown(find(), { key: "Tab" });
    expect(tab()).toBe("Needs you");
    expect(options()).toEqual(["Approve Bash?"]);
    fireEvent.keyDown(find(), { key: "Tab" });
    fireEvent.keyDown(find(), { key: "Tab" });
    expect(tab()).toBe("Surfaces and decisions");
    expect(options()).toHaveLength(8);
    fireEvent.keyDown(find(), { key: "Tab", shiftKey: true });
    expect(tab()).toBe("Sessions");
    expect(options()).toEqual(["kladler", "dotfiles"]);
    fireEvent.click(screen.getByRole("tab", { name: "All" }));
    fireEvent.keyDown(find(), { key: "Tab", shiftKey: true });
    expect(tab()).toBe("Features");
  });

  it("offers only the tabs with matches once something is typed, each with its count, and All for a picked tab with none", () => {
    render(<Palette items={paletteItems(context())} devOps={noDevOps} acts={context()} onClose={vi.fn()} />);
    const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent);
    const tab = () => screen.getByRole("tab", { selected: true }).textContent;
    expect(tabs()).toEqual([
      "All",
      "Needs you",
      "Sessions",
      "Surfaces and decisions",
      "Commands",
      "Settings",
      "Features",
    ]);
    fireEvent.keyDown(find(), { key: "Tab" });
    fireEvent.change(find(), { target: { value: "dot" } });
    expect(tabs()).toEqual(["All 3", "Needs you 1", "Sessions 1", "Features 1"]);
    expect(tab()).toBe("Needs you 1");
    // Tab and ⇧Tab step through the tabs that are there.
    fireEvent.keyDown(find(), { key: "Tab" });
    fireEvent.keyDown(find(), { key: "Tab" });
    fireEvent.keyDown(find(), { key: "Tab" });
    expect(tab()).toBe("All 3");
    fireEvent.keyDown(find(), { key: "Tab", shiftKey: true });
    expect(tab()).toBe("Features 1");
    fireEvent.keyDown(find(), { key: "Tab", shiftKey: true });
    fireEvent.keyDown(find(), { key: "Tab", shiftKey: true });
    // Needs you has nothing for "show hist", so All lists the match; clearing the search brings Needs you back.
    fireEvent.change(find(), { target: { value: "show hist" } });
    expect(tabs()).toEqual(["All 3", "Commands 3"]);
    expect(tab()).toBe("All 3");
    expect(options()[0]).toBe("Show History");
    fireEvent.change(find(), { target: { value: "zebra" } });
    expect(tabs()).toEqual(["All 0"]);
    fireEvent.change(find(), { target: { value: "" } });
    expect(tab()).toBe("Needs you");
    expect(options()).toEqual(["Approve Bash?"]);
  });

  it("lists the cards that wait, the sessions, then the commands, each with its key", () => {
    const items = withoutFeatures(context()).filter((i) => i.group !== "Settings");
    expect(items.map((i) => [i.group, i.label, i.detail ?? "", i.keys ?? ""])).toEqual([
      ["Needs you", "Approve Bash?", "dotfiles", ""],
      ["Sessions", "kladler", "Idle · ~/Projects/kladler", "⌘1"],
      ["Sessions", "dotfiles", "Approval · ~/dotfiles", "⌘2"],
      ["Commands", "Start a session", "", "⌘N"],
      ["Commands", "Show home", "", "⇧⌘N"],
      ["Commands", "Show Needs you", "", "⌘0"],
      ["Commands", "Go to the next card that waits", "", "⌘J"],
      ["Commands", "Show Pull requests", "", "⇧⌘P"],
      ["Commands", "Show DevOps", "", "⇧⌘D"],
      ["Commands", "Show History", "", "⌘Y"],
      ["Commands", "Maximize or restore the pane", "", ""],
      ["Commands", "Maximize or restore the stage or the plan", "", ""],
      ["Commands", "Show the Review tab", "", "⇧⌘R"],
      ["Commands", "Toggle surface stage", "", ""],
      ["Commands", "Switch to next open surface", "", ""],
      ["Commands", "Pin active surface", "", ""],
      ["Commands", "Unpin pinned surface", "", ""],
      ["Commands", "Toggle surface comments", "", ""],
      ["Commands", "Switch surface revision view", "", ""],
      ["Commands", "Accept recommended surface option", "", "⇧R"],
      ["Commands", "Copy surface reply DSL", "", ""],
      ["Commands", "Show earlier messages", "", "Space E"],
      ["Commands", "Fold or unfold the sidebar", "", "⇧⌘B"],
      ["Commands", "Switch light or dark", "", ""],
      ["Commands", "Zoom in", "", "⌘+"],
      ["Commands", "Zoom out", "", "⌘−"],
      ["Commands", "Zoom to actual size", "", ""],
      ["Commands", "Send feedback", "", "⇧⌘F"],
      ["Commands", "Show keyboard shortcuts", "", "?"],
      ["Commands", "Open Settings", "", "⌘,"],
      ["Commands", "Open the Tour", "", "F1"],
    ]);
    // No selected session: no Review tab or active-surface commands to show. Ctrl off a Mac.
    const none = paletteItems(context({ session: null, mac: false }));
    expect(none.some((i) => i.label === "Show the Review tab")).toBe(false);
    expect(none.some((i) => i.label === "Toggle surface stage")).toBe(false);
    expect(none.find((i) => i.label === "Start a session")?.keys).toBe("CtrlN");
    // Nor the settings only a Mac has.
    expect(none.some((i) => i.label === "Dock icon")).toBe(false);
    expect(paletteItems(context()).some((i) => i.label === "Dock icon")).toBe(true);
  });

  it("lists past sessions' screens, which reopen their session, and decisions, which open in History", () => {
    const shop = {
      sessionId: "s-shop",
      title: "Pick the checkout layout",
      cwd: "/w/shop",
      lastModified: 1,
      gitBranch: null,
      screens: 1,
      decisions: 1,
      repository: "/w/shop",
    };
    const cart = decided("s-shop", "0004", "Cart", { status: "superseded" });
    const records = pastRecords(
      [shop],
      [
        { sessionId: "s-shop", file: "checkout-v2.html", at: 2 },
        // A session Claude Code no longer lists can't be reopened, so its screen isn't offered.
        { sessionId: "gone", file: "lost.html", at: 3 },
      ],
      [cart, decided("gone", "0005", "Lost")],
      [],
      null,
    );
    const c = context({ records });
    const items = paletteItems(c).filter((i) => i.group === "Surfaces and decisions");
    expect(items.map((i) => [i.label, i.detail])).toEqual([
      ["checkout-v2", "Pick the checkout layout"],
      ["0004 Cart (superseded)", "Pick the checkout layout"],
    ]);
    items[0]?.run();
    expect(c.reopen).toHaveBeenCalledWith("s-shop");
    items[1]?.run();
    expect(c.openDecision).toHaveBeenCalledWith(cart);
    expect(c.reopen).toHaveBeenCalledOnce();
    expect(findItems(withoutFeatures(c), "cart").map((i) => i.label)).toEqual([
      "0004 Cart (superseded)",
      "Go to the next card that waits",
    ]);
  });

  it("finds a decision by what was decided and why, as written, after what is named so", () => {
    const shop = past("s-shop", "Pick a limiter", "/w/shop-api");
    const limiter = decided("s-shop", "rate", "Limits", {
      picked: ["Token bucket"],
      recommendation: { choice: "Token bucket", confidence: null, why: "Smooth bursts", cost: "One Redis key" },
      options: [{ title: "Fixed window", pros: ["Trivial"], cons: ["Spikes at the edge"], picked: false }],
      comments: ["Mind the clock skew"],
      note: "Show it behind a flag",
    });
    const items = paletteItems(context({ records: pastRecords([shop], [], [limiter], [], null) }));
    const found = (query: string) => findItems(items, query).map((i) => i.label);
    for (const words of ["bucket", "fixed window", "trivial", "spikes", "smooth", "redis", "skew", "flag limits"]) {
      expect([words, found(words)]).toEqual([words, ["rate Limits"]]);
    }
    // Its repository's name finds it; letters scattered through the prose don't.
    expect(found("shop-api")).toEqual(["rate Limits"]);
    // A session in that repository comes before its decisions.
    const session = {
      id: "3",
      name: "Checkout",
      ring: "idle" as const,
      status: "Idle",
      age: "now",
      path: "/w/shop-api",
    };
    const both = paletteItems(context({ sessions: [session], records: pastRecords([shop], [], [limiter], [], null) }));
    expect(findItems(both, "shop-api").map((i) => i.label)).toEqual(["Checkout", "rate Limits"]);
    expect(found("btw")).toEqual([]);
    // Commands named "Show …" come before a note that holds the word.
    expect(found("show")[0]).toBe("Show home");
    const jumps = items.filter((i) => i.group !== "Features");
    expect(findItems(jumps, "show").at(-1)?.label).toBe("rate Limits");
  });

  it("lists the shown session's repository's decisions first, and none of an archived session", () => {
    const sessions = [
      past("s-dots", "Tidy up", "/w/dotfiles"),
      past("s-shop", "Checkout", "/w/shop"),
      { ...past("s-tree", "Limiter", "/w/trees/limiter"), repository: "/w/shop" },
      past("s-old", "Old", "/w/shop"),
    ];
    const records = pastRecords(
      sessions,
      [{ sessionId: "s-dots", file: "shell.html", at: 9 }],
      [
        decided("s-dots", "1", "Shell"),
        decided("s-old", "2", "Archived"),
        decided("s-shop", "3", "Cart"),
        decided("s-dots", "4", "Prompt"),
      ],
      ["s-old"],
      // A worktree counts as the repository it was made from.
      "/w/trees/limiter",
    );
    expect(records.map((r) => r.label)).toEqual(["3 Cart", "shell", "1 Shell", "4 Prompt"]);
  });

  it("reads past sessions' screens and records as it opens, and says when it can't", async () => {
    const shop = {
      sessionId: "s-shop",
      title: "Pick the checkout layout",
      cwd: "/w/shop",
      lastModified: 1,
      gitBranch: null,
      screens: 1,
      decisions: 0,
      repository: "/w/shop",
    };
    const history = {
      list: vi.fn(async () => [shop]),
      screens: vi.fn(async () => [{ sessionId: "s-shop", file: "checkout-v2.html", at: 2 }]),
      decisions: vi.fn(async () => []),
      archived: vi.fn(async () => []),
    } as unknown as HistoryBridge;
    const onError = vi.fn();
    const { result } = renderHook(() => usePastRecords(history, null, onError));
    await waitFor(() => expect(result.current.map((r) => r.label)).toEqual(["checkout-v2"]));
    const broken = { ...history, decisions: vi.fn(async () => Promise.reject(new Error("git is gone"))) };
    renderHook(() => usePastRecords(broken as HistoryBridge, null, onError));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("Couldn't read past surfaces and decisions: git is gone"));
  });

  it("lists every Settings row last, under its section, and opens Settings searching for that row", () => {
    const c = context();
    const rows = paletteItems(c).filter((i) => i.group === "Settings");
    // Other sections gain rows as their features land; these stand for the rest.
    expect(rows.map((i) => [i.label, i.detail])).toEqual(
      expect.arrayContaining([
        ["Theme", "Appearance"],
        ["Model", "Sessions"],
        ["Permission mode", "Sessions"],
        ["Next waiting card from any app", "Keyboard"],
      ]),
    );
    expect(withoutFeatures(c).at(-1)?.group).toBe("Settings");
    rows.find((i) => i.label === "Permission mode")?.run();
    expect(c.settings).toHaveBeenCalledWith("Permission mode");
    expect(findItems(paletteItems(c), "sessions permission").map((i) => i.label)).toEqual(["Permission mode"]);
  });

  it("finds by every word, in the label or the detail, a label match first", () => {
    const items = withoutFeatures(context());
    expect(findItems(items, "dot").map((i) => i.label)).toEqual(["dotfiles", "Approve Bash?"]);
    expect(findItems(items, "show hist")[0]?.label).toBe("Show History");
    expect(findItems(items, "zebra")).toEqual([]);
  });

  it("finds fuzzily, across words and skipping letters, the best match first", () => {
    const items = withoutFeatures(context());
    for (const query of ["startsess", "stse", "newses", "new"]) {
      expect(findItems(items, query)[0]?.label, query).toBe("Start a session");
    }
    expect(findItems(items, "shosh").map((i) => i.label)).toEqual(["Show keyboard shortcuts"]);
  });

  it("goes to a cloud session's own view", () => {
    const { sessions } = context();
    const csv = { ...sessions[0], id: "cloud-csv", name: "CSV export", cloud: true } as (typeof sessions)[number];
    const c = context({ sessions: [csv] });
    findItems(paletteItems(c), "csv exp")[0]?.run();
    expect(c.go).toHaveBeenCalledExactlyOnceWith({ view: "cloud", id: "cloud-csv" });
  });

  it("runs what the items stand for", () => {
    const c = context();
    const sidebar = vi.fn();
    window.addEventListener(TOGGLE_SIDEBAR, sidebar);
    for (const item of paletteItems(c)) item.run();
    window.removeEventListener(TOGGLE_SIDEBAR, sidebar);
    expect(sidebar).toHaveBeenCalledOnce();
    expect(c.openCard).toHaveBeenCalledWith({ sessionId: "2", since: 0, card: approval });
    expect(vi.mocked(c.go).mock.calls).toEqual([
      [{ view: "session", id: "1" }],
      [{ view: "session", id: "2" }],
      [{ view: "needs-you" }],
      [{ view: "pulls" }],
      [{ view: "devops" }],
      [{ view: "history" }],
    ]);
    expect(c.newSession).toHaveBeenCalledTimes(2);
    for (const f of [c.next, c.review, c.shortcuts, c.feedback, c.theme]) expect(f).toHaveBeenCalledOnce();
    // Open Settings asks for no search; each Settings row asks for its own.
    expect(vi.mocked(c.settings).mock.calls[0]).toEqual([]);
  });

  it("indexes Settings sections and Pair a phone, uses the live leader key for messages, and keeps maximize on non-reviewable sessions", () => {
    bindKeys({ leader: "G" });
    const c = context({ reviewable: false, vimKeys: true });
    const items = paletteItems(c);
    const settings = items.filter((i) => i.group === "Settings");
    for (const [label, detail, arg] of [
      ["Permissions", "Settings", "Permissions"],
      ["Projects", "Settings", "Projects"],
      ["Advanced", "Settings", "Advanced"],
      ["Accounts", "Settings", "Accounts"],
      ["Pair a phone", "Phone", "Phone"],
    ]) {
      const found = settings.find((i) => i.label === label && i.detail === detail);
      expect(found, label).toBeTruthy();
      found?.run();
      expect(c.settings).toHaveBeenLastCalledWith(arg);
    }
    expect(items.find((i) => i.id === "command-messages")?.keys).toBe("G E");
    expect(paletteItems(context({ vimKeys: false })).find((i) => i.id === "command-messages")?.keys).toBeUndefined();
    expect(items.some((i) => i.id === "command-maximize-pane")).toBe(true);
    expect(items.some((i) => i.id === "command-maximize-beside")).toBe(true);
    expect(items.some((i) => i.id === "command-review")).toBe(false);
    expect(items.some((i) => i.id === "command-surface-pin")).toBe(false);
  });

  it("moves with ↑ and ↓, runs the highlighted item with ↵ and closes", async () => {
    const c = context();
    const onClose = vi.fn();
    render(<Palette items={withoutFeatures(c)} devOps={noDevOps} acts={context()} onClose={onClose} />);
    await waitFor(() => expect(document.activeElement).toBe(find()));
    fireEvent.change(find(), { target: { value: "show" } });
    expect(options()).toEqual([
      "Show home",
      "Show Needs you",
      "Show Pull requests",
      "Show DevOps",
      "Show History",
      "Show the Review tab",
      "Show earlier messages",
      "Show keyboard shortcuts",
      // Found by their feature's name, "Show or hide the stage".
      "Toggle surface stage",
      "Switch to next open surface",
      // Settings › Vim's and Sessions' rows, which the palette finds as it finds every Settings row.
      "Show what comes next after",
      "No new sessions past this share of the 5-hour window",
    ]);
    const selected = () => screen.getByRole("option", { selected: true }).textContent;
    expect(selected()).toContain("Show home");
    fireEvent.keyDown(find(), { key: "ArrowDown" });
    expect(selected()).toContain("Show Needs you");
    for (let i = 0; i < 6; i++) fireEvent.keyDown(find(), { key: "ArrowUp" });
    expect(selected()).toContain("Show keyboard shortcuts");
    fireEvent.keyDown(find(), { key: "Enter" });
    expect(onClose).toHaveBeenCalledOnce();
    expect(c.shortcuts).toHaveBeenCalledOnce();
  });

  it("keeps the highlighted item in sight, and a pointer that didn't move doesn't take the highlight", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      seen.push(this.id);
    });
    const seen: string[] = [];
    render(<Palette items={paletteItems(context())} devOps={noDevOps} acts={context()} onClose={vi.fn()} />);
    await waitFor(() => expect(document.activeElement).toBe(find()));
    fireEvent.change(find(), { target: { value: "show" } });
    fireEvent.keyDown(find(), { key: "ArrowDown" });
    const selected = () => screen.getByRole("option", { selected: true });
    expect([selected().textContent, seen.at(-1), scrolled.mock.lastCall]).toEqual([
      expect.stringContaining("Show Needs you"),
      selected().id,
      [{ block: "nearest" }],
    ]);
    // Chromium sends a mouse move when the list scrolls under a still pointer: the same place, or the first one.
    const row = screen.getAllByRole("option")[3] as HTMLElement;
    fireEvent.mouseMove(row, { screenX: 10, screenY: 20 });
    fireEvent.mouseMove(row, { screenX: 10, screenY: 20 });
    expect(selected().textContent).toContain("Show Needs you");
    fireEvent.mouseMove(row, { screenX: 10, screenY: 24 });
    expect(selected()).toBe(row);
    scrolled.mockRestore();
  });

  it("says when nothing matches, and a click runs an item", () => {
    const c = context();
    render(<Palette items={paletteItems(c)} devOps={noDevOps} acts={context()} onClose={vi.fn()} />);
    fireEvent.change(find(), { target: { value: "zebra" } });
    expect(screen.getByText("Nothing matches “zebra”.")).toBeTruthy();
    fireEvent.change(find(), { target: { value: "kladler" } });
    fireEvent.click(screen.getByRole("option", { name: /kladler/ }));
    expect(c.go).toHaveBeenCalledWith({ view: "session", id: "1" });
  });

  it("lists the inbox's pull requests after the screens and decisions, each opening its pull request", () => {
    const openPull = vi.fn();
    const c = context({
      inbox: synced([pull(1482, "Checkout: retry failed card payments"), pull(77, "Bump deps")]),
      openPull,
    });
    const items = paletteItems(c);
    const groups = [...new Set(items.map((i) => i.group))];
    expect(groups.indexOf("Pull requests")).toBe(groups.indexOf("Commands") - 1);
    const pulls = items.filter((i) => i.group === "Pull requests");
    expect(pulls.map((i) => [i.tag, i.label, i.detail])).toEqual([
      ["!77", "Bump deps", "web-shop · Anna Lind"],
      ["!1482", "Checkout: retry failed card payments", "web-shop · Anna Lind"],
    ]);
    pulls[1]?.run();
    expect(openPull).toHaveBeenCalledWith("contoso/1482");
  });

  it("lists pull requests in the order to take them", () => {
    const inbox = synced([
      pull(1, "Mine", "yours"),
      pull(2, "Seen", "reviewed"),
      pull(3, "Moved", "updated"),
      pull(4, "Asked", "waiting"),
    ]);
    const pulls = paletteItems(context({ inbox })).filter((i) => i.group === "Pull requests");
    expect(pulls.map((i) => i.label)).toEqual(["Moved", "Asked", "Mine", "Seen"]);
  });

  it("finds pull requests by their id, and keeps to them after !", () => {
    const items = paletteItems(
      context({ inbox: synced([pull(1482, "Checkout: retry payments"), pull(77, "Settings page")]) }),
    );
    expect(findItems(items, "1482").map((i) => i.label)).toEqual(["Checkout: retry payments"]);
    // Without the prefix, "set" finds Settings rows and commands too; after it, only the pull request.
    expect(findItems(items, "set").some((i) => i.group !== "Pull requests")).toBe(true);
    expect(findItems(items, "!set").map((i) => i.label)).toEqual(["Settings page"]);
    expect(findItems(items, "!").map((i) => i.label)).toEqual(["Settings page", "Checkout: retry payments"]);
    expect(findItems(items, "!1482").map((i) => i.label)).toEqual(["Checkout: retry payments"]);
  });

  it("shows a pull request's id before its title, and says what ! finds once there are pull requests", () => {
    const { unmount } = render(
      <Palette items={paletteItems(context())} devOps={noDevOps} acts={context()} onClose={vi.fn()} />,
    );
    expect(screen.queryByText("! PRs")).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).not.toContain("Pull requests");
    unmount();
    render(
      <Palette
        items={paletteItems(context({ inbox: synced([pull(1482, "Retry payments")]) }))}
        devOps={noDevOps}
        acts={context()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("! PRs")).toBeTruthy();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toContain("Pull requests");
    fireEvent.change(find(), { target: { value: "!" } });
    expect(screen.getAllByRole("option").map((o) => o.querySelector(".kd-palette-label")?.textContent)).toEqual([
      "!1482 Retry payments",
    ]);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["All 1", "Pull requests 1"]);
  });

  it("lists currently open live surfaces ahead of past records and jumps directly to them", () => {
    const openSurface = vi.fn();
    const c = context({
      openSurfaces: [
        {
          sessionId: "2",
          surfaceId: "rate-limit",
          title: "Rate limiter strategy",
          slot: "stage",
          wait: true,
          confidence: "medium",
        },
        {
          sessionId: "1",
          surfaceId: "ci-dash",
          title: "CI Health",
          slot: "stage",
          wait: false,
          confidence: null,
        },
      ],
      openSurface,
      records: [
        {
          id: "screen-old-1",
          sessionId: "old-1",
          label: "Legacy screen",
          detail: "Past session",
        },
      ],
    });
    const screenGroup = paletteItems(c).filter((i) => i.group === "Surfaces and decisions");
    expect(screenGroup.map((i) => [i.label, i.detail])).toEqual([
      ["Rate limiter strategy", "dotfiles · waiting · medium"],
      ["CI Health", "Session 1 · open"],
      ["Legacy screen", "Past session"],
    ]);
    screenGroup[0]?.run();
    expect(openSurface).toHaveBeenCalledWith("2", "rate-limit");
  });
});

describe("the palette in a pull request's review (RX8)", () => {
  type Line = FileDiff["hunks"][number]["lines"][number];
  const file = (path: string, status: FileDiff["status"], newStart: number, lines: Line[]): FileDiff => ({
    path,
    status,
    binary: false,
    added: lines.filter((l) => l.kind === "add").length,
    removed: lines.filter((l) => l.kind === "del").length,
    blob: `blob ${path}`,
    hunks: [
      {
        oldStart: status === "added" ? 0 : newStart,
        oldLines: lines.filter((l) => l.kind !== "add").length,
        newStart,
        newLines: lines.filter((l) => l.kind !== "del").length,
        section: "",
        lines,
      },
    ],
  });
  const worker = file("src/payments/RetryWorker.ts", "modified", 41, [
    { kind: "context", old: 41, new: 41, text: "  idle() {}" },
    { kind: "del", old: 42, text: "  run() {}" },
    { kind: "add", new: 42, text: "  async run(order: Order) {}" },
    { kind: "add", new: 43, text: "  private stop(): void {}" },
  ]);
  const policy = file("src/payments/policy.ts", "added", 1, [
    { kind: "add", new: 1, text: "export type Policy = { tries: number };" },
  ]);
  const files = [worker, policy];
  const chapters = [
    { title: "The worker", story: "", note: "", paths: [worker.path], minutes: 5 },
    { title: "Limits", story: "", note: "", paths: [policy.path], minutes: 1 },
  ];
  // The worker's file now: the class around the hunk, which the diff leaves out.
  const whole = [
    "class RetryWorker {",
    ...Array.from({ length: 39 }, () => ""),
    "  idle() {}",
    "  async run(order: Order) {}",
    "  private stop(): void {}",
    "}",
  ];
  const open = (lines: (blob: string) => Promise<string[]> = () => Promise.resolve(whole)) => {
    const onGo = vi.fn();
    render(<GoTo files={files} chapters={chapters} current={worker} lines={lines} onGo={onGo} onClose={vi.fn()} />);
    const box = screen.getByRole("combobox");
    return { onGo, box, type: (value: string) => fireEvent.change(box, { target: { value } }) };
  };
  const rows = () => screen.queryAllByRole("option").map((o) => o.textContent?.replace(/\s+/g, " ").trim());

  it("lists only the pull request's files with folder, chapter and counts, and marks the letters matched", () => {
    const { onGo, box, type } = open();
    expect(rows()).toEqual(["M RetryWorker.ts src/payments · ch 1 +2−1", "A policy.ts src/payments · ch 2 +1"]);
    type("rw");
    expect(rows()).toHaveLength(1);
    expect([...document.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["R", "W"]);
    // A path finds a file too, marked in its folder and its name.
    type("pay/pol");
    expect([...document.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["pol", "pay"]);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onGo).toHaveBeenLastCalledWith({ path: policy.path, line: null }, false);
    type("");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(onGo).toHaveBeenLastCalledWith({ path: policy.path, line: null }, true);
    // A line now is one of the file ⌘↵ went to.
    type(":1");
    expect(rows()).toEqual([": Line 1 of policy.ts src/payments/policy.ts"]);
    type("zebra");
    expect(screen.getByText("No file matches “zebra”.")).toBeTruthy();
  });

  it("lists after @ the symbols declared on added lines, with their kind, state and line", async () => {
    const { onGo, box, type } = open();
    type("@");
    await waitFor(() => expect(rows()).toHaveLength(3));
    // idle(), on an unchanged line, isn't one of them.
    expect(rows()).toEqual([
      "ƒ function run changed · src/payments/RetryWorker.ts:42",
      "ƒ function stop new · src/payments/RetryWorker.ts:43",
      "T type Policy new · src/payments/policy.ts:1",
    ]);
    // Only a file’s mark has a status colour, so a delegate’s D doesn’t read as a deleted file.
    expect(document.querySelector(".kd-goto-tag[data-tag]")).toBeNull();
    // The mark is for the eye; a screen reader hears the kind.
    expect(screen.getByRole("option", { name: /^function run changed/ })).toBeTruthy();
    type("@stop");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onGo).toHaveBeenCalledWith({ path: worker.path, line: 43 }, false);
  });

  it("says which file's symbols couldn't be read, and lists the others'", async () => {
    open(() => Promise.reject(new Error("offline"))).type("@");
    expect((await screen.findByRole("alert")).textContent).toContain("src/payments/RetryWorker.ts: offline");
    expect(rows()).toEqual(["T type Policy new · src/payments/policy.ts:1"]);
  });

  it("goes with :42 to line 42 of the open file, shown or hidden, or to its last line", async () => {
    const lines = vi.fn(() => Promise.resolve(whole));
    const { onGo, box, type } = open(lines);
    type(":42");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onGo).toHaveBeenLastCalledWith({ path: worker.path, line: 42 }, false);
    // Hidden above the hunk: the file says the line is there.
    type(":7");
    await waitFor(() => expect(rows()).toEqual([": Line 7 of RetryWorker.ts src/payments/RetryWorker.ts"]));
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onGo).toHaveBeenLastCalledWith({ path: worker.path, line: 7 }, false);
    type(":900");
    expect(rows()[0]).toContain("Line 44 of RetryWorker.ts RetryWorker.ts has no line 900");
    expect(lines).toHaveBeenCalledTimes(1);
    expect(lines).toHaveBeenCalledWith("blob src/payments/RetryWorker.ts");
    type(":x");
    expect(screen.getByText("Type a line number of RetryWorker.ts.")).toBeTruthy();
  });

  it("goes to a hidden line once the file is read when ↵ came first", async () => {
    let done: (lines: string[]) => void = () => undefined;
    const { onGo, box, type } = open(() => new Promise((resolve) => (done = resolve)));
    type(":7");
    expect(screen.getByText("Reading RetryWorker.ts…")).toBeTruthy();
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(onGo).not.toHaveBeenCalled();
    done(whole);
    await waitFor(() => expect(onGo).toHaveBeenCalledWith({ path: worker.path, line: 7 }, true));
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  it("doesn't take one file's failed read for another's", async () => {
    const { box, type } = open(() => Promise.reject(new Error("offline")));
    type(":7");
    await screen.findByRole("alert");
    type("policy");
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    type(":1");
    expect(rows()).toEqual([": Line 1 of policy.ts src/payments/policy.ts"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why the file couldn't be read for a hidden line, and offers the nearest the diff shows", async () => {
    open(() => Promise.reject(new Error("offline"))).type(":900");
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read src/payments/RetryWorker.ts: offline");
    expect(rows()[0]).toContain("Line 43 of RetryWorker.ts The nearest the diff shows to line 900");
  });
});

describe("work items in the palette", () => {
  const row = (id: number, title: string): WorkItemRow => ({
    organization: "shop",
    project: "Payments",
    id,
    type: "Bug",
    title,
    state: "Active",
    category: "inProgress",
    sprint: "Payments",
    changed: "2026-12-16T10:00:00Z",
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
  });
  const work = (items: WorkItemRow[]): Work => ({
    state: "synced",
    at: "2026-12-16T11:58:00Z",
    items,
    failures: [],
    error: null,
    signInRefused: false,
    offline: false,
    next: null,
  });

  it("finds yours by words, and keeps to them after #", () => {
    const openItem = vi.fn();
    const items = paletteItems(
      context({ openItem, work: work([row(9012, "Retry payments"), row(9052, "Settings leak")]) }),
    );
    expect(findItems(items, "retry").map((i) => [i.tag, i.label, i.detail])).toEqual([
      ["#9012", "Retry payments", "You, Active"],
    ]);
    expect(findItems(items, "bug")).toHaveLength(2);
    expect(findItems(items, "#set").map((i) => i.label)).toEqual(["Settings leak"]);
    expect(findItems(items, "#90").map((i) => i.tag)).toEqual(["#9012", "#9052"]);
    findItems(items, "#9012")[0]?.run();
    expect(openItem).toHaveBeenCalledWith(expect.objectContaining({ id: 9012 }));
  });

  /** Azure DevOps with `items` by organization; one given as text fails with it, and one left out answers 404. */
  const azure = (items: Record<string, WorkItemRow | string | Promise<never> | null>) => ({
    organizations: async () => Object.keys(items),
    read: vi.fn(async ({ organization }: WorkItemKey) => {
      const item = await items[organization];
      if (typeof item === "string") throw new Error(item);
      if (!item) throw new Error("Azure DevOps answered 404 Not Found");
      return { ...item, assigned: { name: "Ana" } } as unknown as WorkItemDetails;
    }),
  });
  const mine = () => paletteItems(context({ work: work([row(9012, "Retry payments")]) }));
  const type = (value: string) => fireEvent.change(find(), { target: { value } });

  it("asks Azure DevOps for a number it doesn't have, once typing rests", async () => {
    const devOps = azure({ shop: row(8977, "Export refunds") });
    const openItem = vi.fn();
    render(<Palette items={mine()} devOps={devOps} acts={context({ openItem })} onClose={vi.fn()} />);
    expect(screen.getByText("# items")).toBeTruthy();
    for (const value of ["#9012", "#89", "#8977"]) type(value);
    expect(screen.getByRole("status").textContent).toBe("Looking for #8977…");
    await screen.findByRole("option");
    expect(options()).toEqual(["Export refunds"]);
    expect(document.querySelector("mark")?.textContent).toBe("8977");
    expect(screen.getByText("Ana, Active")).toBeTruthy();
    expect(screen.getByText("! pull requests")).toBeTruthy();
    expect(devOps.read.mock.calls).toEqual([[{ organization: "shop", id: 8977 }]]);
    fireEvent.keyDown(find(), { key: "Enter" });
    expect(openItem).toHaveBeenCalledWith(expect.objectContaining({ id: 8977 }));
  });

  it("starts a session from a work item with Ctrl+↵", () => {
    const [openItem, startItem, onClose] = [vi.fn(), vi.fn(), vi.fn()];
    const c = context({ openItem, startItem, work: work([row(9012, "Retry payments")]) });
    render(<Palette items={paletteItems(c)} devOps={noDevOps} acts={c} onClose={onClose} />);
    type("#90");
    expect(screen.getByText("start with Claude")).toBeTruthy();
    fireEvent.keyDown(find(), { key: "Enter", ctrlKey: true });
    expect(startItem).toHaveBeenCalledWith(expect.objectContaining({ id: 9012 }));
    expect(onClose).toHaveBeenCalled();
    expect(openItem).not.toHaveBeenCalled();
  });

  it("asks once for a number, however often the window draws", async () => {
    const devOps = azure({ shop: row(8977, "Export refunds") });
    const palette = () => <Palette items={mine()} devOps={devOps} acts={context()} onClose={vi.fn()} />;
    const { rerender } = render(palette());
    type("#8977");
    rerender(palette());
    await screen.findByText("Export refunds");
    rerender(palette());
    // Past the 250 ms the palette waits before it asks.
    await new Promise((r) => setTimeout(r, 300));
    expect(devOps.read).toHaveBeenCalledTimes(1);
  });

  it("puts the item with the number typed before yours that only starts with it", async () => {
    const devOps = azure({ shop: row(901, "Export refunds") });
    render(<Palette items={mine()} devOps={devOps} acts={context()} onClose={vi.fn()} />);
    type("#901");
    expect(options()).toEqual(["Retry payments"]);
    expect(screen.getByRole("status").textContent).toBe("Looking for #901…");
    await waitFor(() => expect(options()).toEqual(["Export refunds", "Retry payments"]));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows an item as soon as its organization answers", async () => {
    const devOps = azure({ club: new Promise<never>(() => {}), shop: row(8977, "Export refunds") });
    render(<Palette items={mine()} devOps={devOps} acts={context()} onClose={vi.fn()} />);
    type("#8977");
    await waitFor(() => expect(options()).toEqual(["Export refunds"]));
  });

  it("says when a number doesn't exist, or why it couldn't be read, also beside what it found", async () => {
    const show = (devOps: ReturnType<typeof azure>) =>
      render(<Palette items={mine()} devOps={devOps} acts={context()} onClose={vi.fn()} />);
    const { unmount } = show(azure({ shop: null, club: null }));
    type("#901");
    expect(await screen.findByText("There is no #901 in shop or club.")).toBeTruthy();
    expect(options()).toEqual(["Retry payments"]);
    unmount();
    const failing = show(azure({ shop: row(8977, "Export refunds"), club: "MoonVane can't reach Azure DevOps" }));
    type("#8977");
    expect(await screen.findByText("Couldn't read #8977. MoonVane can't reach Azure DevOps")).toBeTruthy();
    expect(options()).toEqual(["Export refunds"]);
    failing.unmount();
    const signedOut = { ...noDevOps, organizations: () => Promise.reject(new Error("Sign in to Azure DevOps")) };
    render(<Palette items={[]} devOps={signedOut} acts={context()} onClose={vi.fn()} />);
    type("#1");
    expect(await screen.findByText("Couldn't look for #1. Sign in to Azure DevOps")).toBeTruthy();
  });
});
