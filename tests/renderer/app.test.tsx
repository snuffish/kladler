// @vitest-environment jsdom

import type { Inbox, InboxPull, Work } from "@moonvane/azure-devops/protocol";
import { TURN_FLAG } from "@moonvane/core/protocol";
import "../helpers/setup-ui-sdk.js";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { act, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Root } from "react-dom/client";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { HomeAsk } from "../../src/main/cloud/cloud-home.js";
import type { CloudRow } from "../../src/main/cloud/cloud-sessions.js";
import type { CloudWork } from "../../src/main/cloud/cloud-watch.js";
import type { PhaseNext } from "../../src/main/plans/handoffs.js";
import type { WorksIn } from "../../src/main/sessions/session-folder.js";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { draftsKey, readDrafts, writeDrafts } from "../../src/renderer/pulls/drafts.js";
import { SURFACE_EVENTS } from "../../src/renderer/session/surface-store.js";
import type { Waiting } from "../../src/shared/cards.js";
import type { Decided, DecidedBy } from "../../src/shared/decided.js";
import type { MoonVaneBridge, PastDecision, SettingsSnapshot } from "../../src/shared/ipc.js";
import { DEFAULT_KEY_MAP } from "../../src/shared/key-map.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";
import type { Workspace } from "../../src/shared/workspaces.js";
import { TASK } from "./devops/work-item-details.js";

// The window as `src/renderer/main.tsx` puts it together, on the visual checks' stub of main's bridge.

// The page makes its own root and never takes it down, so the test keeps it to do that.
const roots = vi.hoisted(() => [] as Root[]);
vi.mock("react-dom/client", async (original) => {
  const real = await original<typeof import("react-dom/client")>();
  return {
    ...real,
    createRoot: (...args: Parameters<typeof real.createRoot>) => {
      const root = real.createRoot(...args);
      roots.push(root);
      return root;
    },
  };
});

// Each test loads the window anew, and its views as they first show, which takes a busy machine more than a second.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

const info = (id: string, more: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  cwd: `/work/${id}`,
  title: `Session ${id}`,
  state: "running",
  startedAt: 1,
  link: `link-${id}`,
  ...more,
});

const hello = {
  type: "hello",
  auth: "subscription",
  context: { cwd: "/work/a", sessionId: null, forkOf: null },
  threadId: "t",
  messages: [],
  cards: [],
  settings: { model: "sonnet", effort: "high", mode: "plan", models: [], readOnly: false },
};

type Changes = {
  [K in keyof MoonVaneBridge]?: MoonVaneBridge[K] extends (...a: never[]) => unknown
    ? MoonVaneBridge[K]
    : Partial<MoonVaneBridge[K]>;
};

/**
 * Opens the window with `data`, and main answering as `changes` says; `heard` is what the page said
 * to each session, and `say` sends the page what a session says.
 */
async function open(data: Partial<BridgeData>, changes: Changes = {}) {
  const sessions = [...(data.sessions ?? [])];
  // Each window is a new page, which starts without a bridge.
  Reflect.deleteProperty(window, "moonvane");
  installBridge(withEntries({ past: [], waiting: [], inbox: { state: "signed-out" }, diffs: [], ...data, sessions }));
  const bridge = window.moonvane;
  const heard: [string, Record<string, unknown>][] = [];
  const ports = new Map<string, MessagePort>();
  let pushSessions: (list: SessionInfo[]) => void = () => undefined;
  let pushRows: (rows: Workspace[]) => void = () => undefined;
  // A port in a posted message isn't one in jsdom, so the page gets it in the event the browser would make.
  bridge.connect = (id = "") => {
    const { port1, port2 } = new MessageChannel();
    let settings: object = hello.settings;
    port1.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as Record<string, unknown>;
      heard.push([id, msg]);
      const [, setting] = /^set-(.*)/.exec(String(msg.type)) ?? [];
      if (!setting) return;
      // The session takes every change, and says so.
      settings = { ...settings, [setting]: msg[setting] };
      port1.postMessage(JSON.stringify({ type: "settings", settings }));
    };
    port1.postMessage(JSON.stringify(hello));
    ports.set(id, port1);
    const told = { type: "moonvane:session-port", sessionId: id, port: port2 };
    window.dispatchEvent(new MessageEvent("message", { data: told, source: window, origin: location.origin }));
  };
  const { sessions: onSessions } = bridge;
  bridge.sessions = (fn) => {
    pushSessions = fn;
    return onSessions(fn);
  };
  const { on } = bridge.workspaces;
  bridge.workspaces.on = (fn, failed) => {
    pushRows = fn;
    return on(fn, failed);
  };
  for (const [name, change] of Object.entries(changes)) {
    const known = bridge[name as keyof MoonVaneBridge];
    Object.assign(bridge, { [name]: typeof change === "function" ? change : { ...(known as object), ...change } });
  }
  document.body.innerHTML = '<div id="root"></div>';
  // A test can end while a view's code is still being read. A reset in the middle of that can leave the next read of it
  // waiting forever.
  await vi.dynamicImportSettled();
  vi.resetModules();
  await act(async () => void (await import("../../src/renderer/main.js")));
  /** Main lists `now` from here on, each session in a row of its own. */
  const list = (now: SessionInfo[]) =>
    act(async () => {
      pushSessions(now);
      pushRows(now.map(({ id }) => ({ id, focus: id, root: { kind: "pane", id, tabs: [id], active: id } })));
    });
  const say = (id: string, msg: object) => act(async () => ports.get(id)?.postMessage(JSON.stringify(msg)));
  return { heard, list, say };
}

it("drops the drafts that went out before the window closed, and tells main once they are kept without", async () => {
  const pull = { organization: "contoso", repositoryId: "r1", id: 7 };
  const comment = { path: "a.ts", line: 1, removed: false, text: "Why?" };
  writeDrafts(draftsKey(pull), [
    { ...comment, head: "c1" },
    { ...comment, line: 2, head: "c1" },
  ]);
  const postedPutAway = vi.fn(async () => undefined);
  const posted = async () => [{ pull, comments: [comment], settles: [], unsure: null }];
  await open({}, { pulls: { posted, postedPutAway } });
  await waitFor(() => expect(postedPutAway).toHaveBeenCalled());
  expect(readDrafts(draftsKey(pull)).map((d) => d.line)).toEqual([2]);
});

const status = () => document.querySelector(".kd-window-status")?.textContent;
const says = (text: string) => waitFor(() => expect(status()).toBe(text));
const click = (name: string | RegExp, within_: HTMLElement = document.body) =>
  act(async () => void fireEvent.click(within(within_).getByRole("button", { name })));
/**
 * Clicks a button in a session's view, which is loaded first: that takes a busy machine a while. It is waited for
 * outside `act`, which would hold the loaded view back until the wait is over.
 */
const clickLate = async (name: string | RegExp) => {
  const button = await screen.findByRole("button", { name }, { timeout: 5000 });
  await act(async () => void fireEvent.click(button));
};
const press = (key: string, more: object = {}) =>
  act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more }));
/** Presses `key` in the menu that opens. */
const pressInMenu = async (key: string) => {
  const menu = await screen.findByRole("menu");
  await act(async () => void fireEvent.keyDown(menu, { key }));
};
const sidebar = () => screen.getByRole("navigation", { name: "Sessions" });
/** Picks an item of More, the menu at the sidebar's foot. */
async function pickMore(name: string) {
  await click("More", sidebar());
  const item = await screen.findByRole("menuitem", { name: new RegExp(`^${name}`) });
  await act(async () => void fireEvent.click(item));
}
const row = (name: string) => within(sidebar()).getByRole("button", { name: new RegExp(`^${name}`) });
/** The session the sidebar shows as the one in front. */
const front = () => sidebar().querySelector('[aria-current="true"] .kd-session-name')?.textContent;
/** Picks `item` in the menu a right-click on session `name`'s row opens. */
async function pickFromRow(name: string, item: string) {
  fireEvent.contextMenu(row(name), { button: 2, clientX: 30, clientY: 40 });
  const found = await screen.findByRole("menuitem", { name: new RegExp(`^${item}`) });
  await act(async () => void fireEvent.click(found));
}
/** Runs a phase of a plan file the user picks, in `where`, from session `name`'s row menu. */
async function runPhase(name: string, where: string) {
  await pickFromRow(name, "Run as phases");
  const dialog = await screen.findByRole("dialog", { name: "Run a phase" });
  await act(async () => void fireEvent.click(within(dialog).getByRole("radio", { name: new RegExp(`^${where}`) })));
  await click(/^Choose a plan file/, dialog);
}
/** Sends session `a` a message while its turn runs, so it waits in the window. */
async function queueIn(w: Awaited<ReturnType<typeof open>>) {
  await w.say("a", { type: "agui", chunk: { type: "RUN_STARTED", threadId: "t", runId: "r" } });
  const box = await screen.findByRole("textbox", { name: /^Message/ });
  fireEvent.change(box, { target: { value: "Then the tests" } });
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  await screen.findByRole("list", { name: "Queued messages" });
}
/** Has Claude open the surface `id` on session `session`'s stage. */
async function openSurface(w: Awaited<ReturnType<typeof open>>, session: string, id: string, body = 'text "Body"') {
  const { surface } = parseAndValidateSurface(`surface "${id}" title="The ${id}" slot=stage { ${body} }`);
  if (!surface) throw new Error("Invalid test DSL");
  const summary = extractSurfaceSummary(surface);
  const value = { id, rev: 1, surface, summary, data: {}, asker: { kind: "main" }, openedAt: 1 };
  await w.say(session, { type: "agui", chunk: { type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value } });
}
const two = [info("a"), info("b")];
const { organization, project, id, type, title: name, sprint, url } = TASK;
const at = "2026-01-20T09:12:00Z";
/** My work with one item that isn't started. */
const withTask: Work = {
  state: "synced",
  at,
  items: [
    { organization, project, id, type, title: name, state: "New", sprint, url, category: "proposed", changed: at },
  ],
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};
/** A pull request waiting for your review, or yours, with one thread open on it. */
const pullOf = (group: InboxPull["group"]): InboxPull => ({
  ...{ organization: "contoso", project: "web", projectId: "p", repository: "shop", repositoryId: "r", id: 7 },
  ...{ title: "Retry the payment", author: { id: "anna", name: "Anna Lind" }, created: at, draft: false },
  ...{ source: "feature/retry", target: "main", head: "abc", conflicts: false, reviewers: [], tags: [] },
  ...{ stats: { files: 1, added: 1, removed: 0 }, comments: { open: 1, yours: { answered: 0, all: 0 } } },
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
  ...{ url: "https://dev.azure.com/contoso/web/_git/shop/pullrequest/7", me: "me", askedAs: "me", firstRead: null },
  ...{ group, toWorkThrough: group === "yours" ? 1 : null },
});
const question = {
  ...{ id: 1, status: "active" as const, path: null, line: null, removed: false, iteration: null },
  comments: [{ id: 1, author: "Jonas B", text: "Why retry?", published: at }],
};
const refused = () => Promise.reject(new Error("main said no"));

describe("starting a session", () => {
  const newSession = () => screen.findByRole("region", { name: "New session" });
  const title = async () => (await within(await newSession()).findByRole("heading", { level: 2 })).textContent;

  it("shows it and sends its first message once it runs, from home", async () => {
    const start = vi.fn(async () => "c");
    const w = await open({ sessions: two }, { start });
    await press("n", { ctrlKey: true });
    // The folder of the session that was in front.
    expect(await title()).toBe("What’s next in a?");
    const message = within(await newSession()).getByRole("textbox");
    expect(document.activeElement).toBe(message);
    fireEvent.change(message, { target: { value: "Fix the login" } });
    expect(start).not.toHaveBeenCalled();
    await act(async () => void fireEvent.keyDown(message, { key: "Enter" }));
    expect(start).toHaveBeenCalledWith("/work/a", undefined, undefined, undefined, false, undefined);

    await w.list([...two, info("c", { state: "starting" })]);
    expect(front()).toBe("Session c");
    expect(w.heard).toEqual([]);
    await w.list([...two, info("c")]);
    await waitFor(() => expect(w.heard).toContainEqual(["c", { type: "send", text: "Fix the login" }]));
    // The next one starts blank.
    await press("n", { ctrlKey: true });
    expect(within(await newSession()).getByRole<HTMLTextAreaElement>("textbox").value).toBe("");
  });

  it("starts a session from a work item in the palette, with the item and what Claude reads of it", async () => {
    const start = vi.fn(async () => "c");
    const w = await open(
      { sessions: two, work: withTask },
      { start, items: { read: async () => TASK, start: async () => ({ folder: "/work/shop", discussions: true }) } },
    );
    await press("k", { ctrlKey: true });
    const search = await screen.findByRole("combobox");
    fireEvent.change(search, { target: { value: "#9108" } });
    await act(async () => void fireEvent.keyDown(search, { key: "Enter", ctrlKey: true }));
    expect(await title()).toBe("Start #9108 in shop?");
    expect(screen.getByText("from #9108")).toBeTruthy();
    await act(async () => void fireEvent.keyDown(within(await newSession()).getByRole("textbox"), { key: "Enter" }));
    expect(start).toHaveBeenCalledWith(
      "/work/shop",
      undefined,
      undefined,
      { organization, id, project, title: name },
      false,
      undefined,
    );
    await w.list([...two, info("c")]);
    await waitFor(() => expect(w.heard.at(-1)?.[1].text).toContain("Which language?"));
  });

  it("gives the message to the coordinator the folder's repository has, and shows it, while Coordinate is picked", async () => {
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    const start = vi.fn(async () => "b");
    const w = await open({ sessions: [info("a"), coordinator] }, { start });
    await press("n", { ctrlKey: true });
    fireEvent.change(within(await newSession()).getByRole("textbox"), { target: { value: "Do #4211" } });
    await click(/^Where it runs/, await newSession());
    await pressInMenu("2");
    await click(/^Send/, await newSession());
    expect(start).toHaveBeenCalledExactlyOnceWith("/work/a", undefined, undefined, undefined, true, undefined);
    expect(front()).toBe("Session b");
    await waitFor(() => expect(w.heard).toContainEqual(["b", { type: "send", text: "Do #4211" }]));
    // The next message is an ordinary session's again.
    await press("n", { ctrlKey: true });
    expect(within(await newSession()).getByRole("button", { name: "Where it runs: This folder" })).toBeTruthy();
  });

  it("tells a coordinator that works in several folders which one you picked, over your message but not a command", async () => {
    const coordinator = info("b", { coordinator: { mode: null, model: null }, folders: ["/home/me/shop-api"] });
    const lane = info("c", { startedBy: "b", startedIn: "/home/me/shop-api" });
    const start = vi.fn(async () => "b");
    const folderAt = async () => ({
      ...{ branch: null, uncommitted: 0, files: [], earlier: 0, last: null },
      coordinator: { folder: "/home/me/shop-api", running: 1, mode: null, model: null },
    });
    const w = await open({ sessions: [coordinator, lane] }, { start, folderAt });
    // Home starts in the folder of the session you came from: the coordinator's second.
    await act(async () => void fireEvent.click(row("Session c")));
    await press("n", { ctrlKey: true });
    fireEvent.change(within(await newSession()).getByRole("textbox"), { target: { value: "Add a refund date" } });
    await click(/^Where it runs/, await newSession());
    await pressInMenu("2");
    await click(/^Send/, await newSession());
    expect(start).toHaveBeenCalledExactlyOnceWith(
      "/home/me/shop-api",
      undefined,
      undefined,
      undefined,
      true,
      undefined,
    );
    expect(front()).toBe("Session b");
    const text = "Picked on New session: /home/me/shop-api\n\nAdd a refund date";
    await waitFor(() => expect(w.heard).toContainEqual(["b", { type: "send", text }]));
    await press("n", { ctrlKey: true });
    fireEvent.change(within(await newSession()).getByRole("textbox"), { target: { value: "/compact" } });
    await click(/^Where it runs/, await newSession());
    await pressInMenu("2");
    await click(/^Send/, await newSession());
    await waitFor(() => expect(w.heard).toContainEqual(["b", { type: "send", text: "/compact" }]));
  });

  it("starts in a new worktree named after the message once that is picked, here for the session at work beside it", async () => {
    const start = vi.fn(async () => "b");
    const worktree = { always: false, beside: ["a"], brings: { names: [], more: 0 }, misses: { names: [], more: 0 } };
    const folderAt = async () => ({ branch: "main", uncommitted: 0, files: [], earlier: 0, last: null, worktree });
    const w = await open({ sessions: [info("a")] }, { start, folderAt });
    await press("n", { ctrlKey: true });
    fireEvent.change(within(await newSession()).getByRole("textbox"), { target: { value: "Round once" } });
    expect(screen.queryByText(/is working in a now/)).toBeNull();
    await w.say("a", { type: "busy", busy: true });
    await waitFor(() => expect(screen.getByText(/^Session a is working in a now/)).toBeTruthy());
    await click(/^New worktree/, await newSession());
    await click(/^Send/, await newSession());
    expect(start).toHaveBeenCalledExactlyOnceWith("/work/a", undefined, undefined, undefined, false, "Round once");
  });

  it("says which worktree a session works in, also over Review, and starts the next in the repository's folder", async () => {
    const cwd = "/home/me/profile/worktrees/shop-web-1a2b3c4d/round-once";
    const tree = info("a", {
      cwd,
      worktreeOf: { checkout: "/home/me/shop-web", folder: "/home/me/shop-web" },
      branch: { name: "round-once", pushed: false },
    });
    const start = vi.fn(async () => "a");
    await open({ sessions: [tree] }, { start });
    await act(async () => void fireEvent.click(row("Session a")));
    const crumb = () =>
      within(screen.getByRole("navigation", { name: "Where you are" })).getByText("shop-web @ round-once");
    const whole = "~/profile/worktrees/shop-web-1a2b3c4d/round-once";
    expect(crumb().title).toBe(whole);
    expect(within(row("Session a")).getByText("shop-web @ round-once").title).toBe(whole);
    await press("r", { ctrlKey: true, shiftKey: true });
    expect(crumb().title).toBe(whole);
    await press("n", { ctrlKey: true });
    fireEvent.change(within(await newSession()).getByRole("textbox"), { target: { value: "Add a refund date" } });
    await click(/^Send/, await newSession());
    expect(start).toHaveBeenCalledExactlyOnceWith(
      "/home/me/shop-web",
      undefined,
      undefined,
      undefined,
      false,
      undefined,
    );
  });

  it("starts the next session where the coordinator works, not in the worktree of one of its sessions", async () => {
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    const lane = info("c", { startedBy: "b" });
    const start = vi.fn(async () => "b");
    await open({ sessions: [coordinator, lane] }, { start });
    await act(async () => void fireEvent.click(row("Session c")));
    await press("n", { ctrlKey: true });
    fireEvent.change(within(await newSession()).getByRole("textbox"), { target: { value: "Fix the footer" } });
    await click(/^Send/, await newSession());
    expect(start).toHaveBeenCalledExactlyOnceWith("/work/b", undefined, undefined, undefined, false, undefined);
  });

  it("has no Review and no Hand off on a coordinator, also when another session's Review tab was open", async () => {
    const write = vi.fn(() => new Promise<never>(() => undefined));
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    await open({ sessions: [info("a"), coordinator] }, { handoff: { write } });
    await act(async () => void fireEvent.click(row("Session a")));
    await press("R", { ctrlKey: true, shiftKey: true });
    const reviewShown = () => document.querySelector(".kd-window-review:not([hidden])") !== null;
    expect(reviewShown()).toBe(true);
    await act(async () => void fireEvent.click(row("Session b")));
    expect(reviewShown()).toBe(false);
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    await press("H", { ctrlKey: true, shiftKey: true });
    expect(write).not.toHaveBeenCalled();
    // The key does nothing here, rather than turning the other session's Review tab off out of sight.
    await press("R", { ctrlKey: true, shiftKey: true });
    await act(async () => void fireEvent.click(row("Session a")));
    expect(reviewShown()).toBe(true);
  });

  it("says over a coordinator's view where it works, also why that can't be read", async () => {
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    const lanes = [info("c", { startedBy: "b" }), info("d", { startedBy: "b" })];
    const place = { folder: "/work/b", branch: null, remote: null };
    let read = async (): Promise<WorksIn[]> => [{ ...place, branch: "main", remote: "GitHub" }];
    const worksIn = vi.fn((_id: string) => read());
    await open({ sessions: [info("a"), coordinator, ...lanes] }, { worksIn });
    const strip = () => screen.queryByRole("region", { name: "Works in" });
    await act(async () => void fireEvent.click(row("Session a")));
    expect(strip()).toBeNull();
    await act(async () => void fireEvent.click(row("Session b")));
    const where = () => strip()?.querySelector(".kd-works-in-folder")?.textContent;
    await waitFor(() => expect(where()).toBe("b/work/b · main · GitHub · 2 worktrees"));
    expect(worksIn).toHaveBeenLastCalledWith("b");
    // Back in the window after a switch in a terminal, to a detached HEAD in a folder without a remote.
    read = async () => [place];
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(where()).toBe("b/work/b · 2 worktrees");
    read = async () => [{ ...place, error: "fatal: not a git repository" }];
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(where()).toBe("b/work/b · couldn't read its branch · 2 worktrees");
    expect(within(strip() as HTMLElement).getByTitle("fatal: not a git repository")).toBeTruthy();
  });

  it("names each repository a coordinator works in, with its own sessions, and its path as its tooltip", async () => {
    const folders = ["/work/shop-api"];
    const coordinator = info("b", { coordinator: { mode: null, model: null }, folders });
    const lanes = [info("c", { startedBy: "b" }), info("d", { startedBy: "b", startedIn: "/work/shop-api" })];
    const queued = info("e", { startedBy: "b", startedIn: "/work/shop-api", state: "queued" });
    const worksIn = async () => [
      { folder: "/work/b", branch: "main", remote: "Azure DevOps" },
      { folder: "/work/shop-api", branch: null, remote: null, error: "fatal: not a git repository" },
    ];
    await open({ sessions: [coordinator, ...lanes, queued] }, { worksIn });
    await act(async () => void fireEvent.click(row("Session b")));
    const strip = await screen.findByRole("region", { name: "Works in" });
    await waitFor(() =>
      expect(
        [...strip.querySelectorAll(".kd-works-in-folder")].map((f) => [f.textContent, f.getAttribute("title")]),
      ).toEqual([
        ["bmain · Azure DevOps · 1 worktree", "/work/b"],
        ["shop-apicouldn't read its branch · 1 worktree", "fatal: not a git repository"],
      ]),
    );
  });

  it("asks main for a folder to add with ⇧A or its button, and says under the strip why there is none", async () => {
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    let answer: () => Promise<void> = () => Promise.reject(new Error("shop-api has a coordinator of its own."));
    const addFolder = vi.fn((_id: string) => answer());
    const w = await open({ sessions: [coordinator, info("a")] }, { addFolder });
    await act(async () => void fireEvent.click(row("Session b")));
    const button = await screen.findByRole("button", { name: /^Add a folder/ });
    expect(button.textContent).toBe("Add a folder⇧A");
    const key = () => act(async () => void fireEvent.keyDown(window, { key: "A", shiftKey: true }));
    await key();
    expect(addFolder).toHaveBeenCalledExactlyOnceWith("b");
    expect(screen.getByRole("alert").textContent).toBe("shop-api has a coordinator of its own.");
    let picked = () => {};
    answer = () => new Promise((resolve) => (picked = resolve));
    await act(async () => void fireEvent.click(button));
    expect(screen.queryByRole("alert")).toBeNull();
    // The picker is open already.
    await key();
    expect(addFolder).toHaveBeenCalledTimes(2);
    await act(async () => picked());
    await w.list([{ ...coordinator, folders: ["/work/shop-api"] }, info("a")]);
    const names = () => [...document.querySelectorAll(".kd-works-in-folder > strong")].map((name) => name.textContent);
    expect(names()).toEqual(["b", "shop-api"]);
    await act(async () => void fireEvent.click(row("Session a")));
    await key();
    expect(addFolder).toHaveBeenCalledTimes(2);
  });

  it("shows a coordinator's overview where a session's stage stands, and opens a session from its row", async () => {
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    await open({ sessions: [coordinator, info("c", { startedBy: "b", turns: 2 })] });
    await act(async () => void fireEvent.click(row("Session b")));
    const overview = () => screen.queryByRole("region", { name: "Overview" });
    await waitFor(() => expect(overview()).not.toBeNull());
    expect(screen.getByRole("separator", { name: /surface stage/ })).toBeTruthy();
    await click(/^Hide stage/);
    expect(overview()).toBeNull();
    await click("Show stage");
    await click("Maximize");
    const chat = () => document.querySelector<HTMLElement>(".kd-session-chat");
    expect(chat()?.hidden).toBe(true);
    await click(/^Restore/);
    expect(chat()?.hidden).toBe(false);
    await click(/^Session c/, overview() as HTMLElement);
    expect(front()).toBe("Session c");
  });

  it("offers to open a past surface in the session shown last, and not in a coordinator", async () => {
    const { surface } = parseAndValidateSurface('surface "pick" title="Pick one" slot=stage { text "Body" }');
    if (!surface) throw new Error("Invalid test DSL");
    const past = { sessionId: "p", title: "Old work", cwd: "/work/a", lastModified: 1, gitBranch: null };
    const history = {
      list: async () => [{ ...past, screens: 1, decisions: 0, repository: "/work/a" }],
      screens: async () => [{ sessionId: "p", file: "/work/a/pick.json", at: 2, surfaceId: "pick", surface }],
    };
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    await open({ sessions: [info("a"), coordinator] }, { history });
    const shownFrom = async (name: string) => {
      await act(async () => void fireEvent.click(row(name)));
      await press("y", { ctrlKey: true });
      await screen.findByRole("button", { name: "Open in a new session" });
      return screen.queryAllByRole("button", { name: /^Open in “/ }).map((b) => b.textContent);
    };
    expect(await shownFrom("Session a")).toEqual(["Open in “Session a”"]);
    expect(await shownFrom("Session b")).toEqual([]);
  });

  it("says when a work item is read too late to start from, and doesn't keep saying that it is being read", async () => {
    let give = (_: typeof TASK) => {};
    const read = () => new Promise<typeof TASK>((resolve) => (give = resolve));
    const items = {
      read,
      start: async () => ({ folder: "/work/shop", discussions: true }),
      organizations: async () => [],
    };
    const start = vi.fn(() => new Promise<string>(() => undefined));
    await open({ sessions: two, work: withTask }, { start, items });
    const pickTask = async () => {
      await press("k", { ctrlKey: true });
      const search = await screen.findByRole("combobox", { name: /^Jump to/ });
      fireEvent.change(search, { target: { value: "#9108" } });
      await act(async () => void fireEvent.keyDown(search, { key: "Enter", ctrlKey: true }));
    };
    await pickTask();
    await waitFor(() => expect(status()).toContain("Reading #9108"));
    await act(async () => void fireEvent.click(row("Session b")));
    await act(async () => give(TASK));
    await waitFor(() => expect(status()).not.toContain("Reading #9108"));
    expect(front()).toBe("Session b");

    await press("n", { ctrlKey: true });
    const message = within(await newSession()).getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(message, { target: { value: "Fix the login" } });
    await act(async () => void fireEvent.keyDown(message, { key: "Enter" }));
    await pickTask();
    await waitFor(() => expect(status()).toContain("Reading #9108"));
    await act(async () => give(TASK));
    await waitFor(() => expect(status()).toContain("A session is starting. Start from #9108 again"));
    expect(message.value).toBe("Fix the login");
  });

  it("keeps what is written on home while another session is looked at, and moves it to a dropped folder", async () => {
    const start = vi.fn(async () => "c");
    await open({ sessions: two }, { start, pathOf: () => "/work/shop" });
    await press("N", { ctrlKey: true, shiftKey: true });
    fireEvent.change(within(await newSession()).getByRole("textbox"), { target: { value: "Fix the login" } });
    await act(async () => void fireEvent.click(row("Session b")));
    expect(screen.queryByRole("region", { name: "New session" })).toBeNull();
    const dropped = { dataTransfer: { types: ["Files"], files: [new File([], "shop")] } };
    await act(async () => void fireEvent.drop(sidebar(), dropped));
    expect(await title()).toBe("What’s next in shop?");
    expect(within(await newSession()).getByRole<HTMLTextAreaElement>("textbox").value).toBe("Fix the login");
    expect(start).not.toHaveBeenCalled();
  });

  it("forgets a folder picked for nothing, and doesn't move to a dropped file", async () => {
    const folderAt = vi.fn(async (cwd: string) => {
      if (cwd.endsWith(".pdf")) throw new Error("not a folder");
      return { branch: null, uncommitted: 0, files: [], earlier: 0, last: null };
    });
    await open({ sessions: two }, { folderAt, pathOf: () => "/work/notes.pdf" });
    await pickFromRow("Session b", "New session in this folder");
    expect(await title()).toBe("What’s next in b?");
    await act(async () => void fireEvent.click(row("Session a")));
    await press("n", { ctrlKey: true });
    expect(await title()).toBe("What’s next in a?");
    const dropped = { dataTransfer: { types: ["Files"], files: [new File([], "notes.pdf")] } };
    await act(async () => void fireEvent.drop(sidebar(), dropped));
    await says("Couldn't open /work/notes.pdf: not a folder");
    expect(await title()).toBe("What’s next in a?");
  });

  describe("with the New plan sheet", () => {
    const sheet = () => screen.findByRole("dialog", { name: "New plan" });
    async function openSheet() {
      await click(/^Where it runs/, await newSession());
      await pressInMenu("p");
      const menu = await screen.findByRole("menu", { name: "Run as phases" });
      await act(async () => void fireEvent.keyDown(menu, { key: "n" }));
      return sheet();
    }
    const writeMyself = async () => fireEvent.click(await screen.findByRole("button", { name: /^Write it myself/ }));
    const line = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });

    it("keeps the window's keys in the sheet", async () => {
      await open({ sessions: two });
      await press("n", { ctrlKey: true });
      const over = await openSheet();
      await writeMyself();
      const name = line("Plan name");
      act(() => name.focus());
      for (const key of ["n", "1", "0", "k", "r", "d"]) await press(key, { ctrlKey: true });
      expect(document.activeElement).toBe(name);
      expect(screen.getAllByRole("dialog")).toEqual([over]);
      expect(document.querySelector(".kd-home")).toBeTruthy();
    });

    it("drafts from home's text and its work item, and phase 1 gets the item's part alone", async () => {
      const plan = { name: "Checkout", goal: null, phases: [{ name: "Map the cart", steps: ["List"] }] };
      const draft = vi.fn(async (_cwd: string, _goal: string) => plan);
      const save = vi.fn(async () => "/work/shop/docs/plans/checkout.md");
      const run = vi.fn(async () => ({ id: "c", message: "Do phase 1" }));
      const items = { read: async () => TASK, start: async () => ({ folder: "/work/shop", discussions: true }) };
      const w = await open({ sessions: two, work: withTask }, { plan: { draft, save, run }, items });
      await press("k", { ctrlKey: true });
      const search = await screen.findByRole("combobox");
      fireEvent.change(search, { target: { value: "#9108" } });
      await act(async () => void fireEvent.keyDown(search, { key: "Enter", ctrlKey: true }));
      await title();
      await openSheet();
      const goal = line("What should be done at the end?").value;
      expect(goal).toMatch(/^Do #9108, /);
      await click(/^Draft the phases/);
      const [cwd, asked] = draft.mock.calls[0] ?? [];
      expect(cwd).toBe("/work/shop");
      const part = asked?.slice(goal.length).trim() ?? "";
      expect(asked).toBe(`${goal}\n\n${part}`);
      expect(part).toMatch(/^What follows was copied from Azure DevOps.*<\/azure-devops>$/s);
      await click(/^Start phase 1/);
      expect(save).toHaveBeenCalledWith("/work/shop", { ...plan, goal }, null);
      await w.list([...two, info("c")]);
      const text = `Do phase 1\n\n${part}`;
      await waitFor(() => expect(w.heard).toContainEqual(["c", { type: "send", text }]));
    });

    it("starts phase 1 for the work item home had as it opened, though home has forgotten it since", async () => {
      const run = vi.fn(async () => ({ id: "c", message: "Do phase 1" }));
      const save = vi.fn(async () => "/work/shop/docs/plans/checkout.md");
      const items = { read: async () => TASK, start: async () => ({ folder: "/work/shop", discussions: true }) };
      await open({ sessions: two, work: withTask }, { plan: { run, save }, items });
      await press("k", { ctrlKey: true });
      const search = await screen.findByRole("combobox");
      fireEvent.change(search, { target: { value: "#9108" } });
      await act(async () => void fireEvent.keyDown(search, { key: "Enter", ctrlKey: true }));
      expect(await title()).toBe("Start #9108 in shop?");
      await openSheet();
      await writeMyself();
      fireEvent.change(line("Plan name"), { target: { value: "Checkout" } });
      fireEvent.change(line("Phase 1"), { target: { value: "Map the cart" } });
      await act(async () => void fireEvent.click(row("Session b")));
      const entry = [...document.querySelectorAll(".kd-sidebar-entry")].find((e) =>
        e.textContent?.includes("New session"),
      );
      await act(async () => void fireEvent.click(entry as HTMLElement));
      expect(document.querySelector(".kd-home h2")?.textContent).not.toContain("#9108");
      await act(async () => void fireEvent.keyDown(line("Phase 1"), { key: "Enter", ctrlKey: true }));
      const item = { organization, id, project, title: name };
      const file = "/work/shop/docs/plans/checkout.md";
      await waitFor(() => expect(run).toHaveBeenCalledWith("/work/shop", undefined, undefined, item, file));
    });
  });

  it("reviews uncommitted files from home in a session of its own", async () => {
    const start = vi.fn(async () => "c");
    const folder = { branch: "main", uncommitted: 1, files: ["a.ts"], earlier: 0, last: null };
    const w = await open({ sessions: two, folder }, { start });
    await press("n", { ctrlKey: true });
    await clickLate(/^Review the files/);
    await w.list([...two, info("c")]);
    expect(front()).toBe("Session c");
    const crumb = screen.getByRole("navigation", { name: "Where you are" });
    expect(crumb.textContent).toMatch(/\/Review$/);
  });

  it("says in the status bar when it stops before its first message was sent", async () => {
    const run = vi.fn(async () => ({ id: "c", message: "Do phase 1" }));
    const w = await open({ sessions: two }, { plan: { run } });
    await runPhase("Session b", "A new session");
    expect(run).toHaveBeenCalledWith("/work/b", undefined, undefined, undefined, null);
    await w.list([...two, info("c", { state: "stopped" })]);
    await waitFor(() => expect(status()).toMatch(/^The first message wasn't sent: /));
  });
});

describe("what Azure DevOps refused of a pull request", () => {
  /** Opens the pull request in Pull requests, as one whose code Claude may not read; `anew` empties the inbox. */
  const openPull = async (group: InboxPull["group"], calls: Changes["pulls"]) => {
    let push: (inbox: Inbox) => void = () => undefined;
    const inbox: Inbox = { state: "synced", at, pulls: [pullOf(group)], failures: [], error: null };
    const onChange = (fn: (inbox: Inbox) => void) => {
      push = fn;
      fn(inbox);
      return () => undefined;
    };
    await open({ sessions: [] }, { pulls: { review: async () => null, own: async () => null, onChange, ...calls } });
    await click(/^Pull requests/, sidebar());
    // The view's code loads as it first opens.
    const opens = { name: group === "yours" ? /^Work through comments/ : /^Start review/ };
    fireEvent.click(await screen.findByRole("button", opens, { timeout: 4_000 }));
    return { anew: () => act(async () => push({ state: "syncing" })) };
  };

  it("is said in the status bar when the inbox starts anew under your review", async () => {
    const { anew } = await openPull("waiting", { post: refused });
    fireEvent.click(await screen.findByRole("button", { name: "Finish with a vote" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Approve" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Post your vote/ }));
    await screen.findByText("Nothing was posted: main said no");
    await anew();
    await says("Your review of !7: main said no");
  });

  it("is said there of your reply on your own pull request too", async () => {
    const { anew } = await openPull("yours", { reply: refused, threads: async () => [question] });
    const view = await screen.findByRole("region", { name: "Your PR !7" });
    await within(view).findByText("Why retry?");
    fireEvent.keyDown(view, { key: "r" });
    const box = within(view).getByRole("textbox");
    fireEvent.change(box, { target: { value: "It times out" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    await within(view).findByText(/main said no/);
    await anew();
    await says("Your reply on !7: main said no");
  });

  /** A call main refuses once `refuse` is called. */
  const onItsWay = () => {
    let refuse: () => void = () => undefined;
    const call = () => new Promise<never>((_, reject) => (refuse = () => reject(new Error("main said no"))));
    return { call, refuse: () => act(async () => refuse()) };
  };

  it.each([
    ["push to", () => fireEvent.click(screen.getByRole("button", { name: "Push 1 commit" }))],
    [
      "reply on",
      (view: HTMLElement) => {
        fireEvent.keyDown(view, { key: "r" });
        const box = within(view).getByRole("textbox");
        fireEvent.change(box, { target: { value: "It times out" } });
        fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
      },
    ],
    [
      "ask for a new look at",
      (view: HTMLElement) => {
        fireEvent.click(within(view).getByRole("button", { name: /^Ask for re-review/ }));
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Post/ }));
      },
    ],
  ])(
    "is said there at once of your %s your own pull request when you had left it by then, once",
    async (what, send) => {
      const { call, refuse } = onItsWay();
      const sends = { push: call, reply: call, askReReview: call };
      const fixState = async () => ({ head: "c1", ahead: ["Pin the amount"], behind: 0 });
      const { anew } = await openPull("yours", { ...sends, fixState, threads: async () => [question] });
      const view = await screen.findByRole("region", { name: "Your PR !7" });
      await within(view).findByText("Why retry?");
      await within(view).findByRole("button", { name: "Push 1 commit" });
      send(view);
      fireEvent.click(within(sidebar()).getByText("New session"));
      await refuse();
      await says(`Your ${what} !7: main said no`);
      fireEvent.click(within(sidebar()).getByText("New session"));
      await anew();
      expect(status()).not.toContain("main said no");
    },
  );

  it("is said there at once of a review you had left by then", async () => {
    const { call, refuse } = onItsWay();
    await openPull("waiting", { post: call });
    fireEvent.click(await screen.findByRole("button", { name: "Finish with a vote" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Approve" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Post your vote/ }));
    fireEvent.click(within(sidebar()).getByText("New session"));
    await refuse();
    await says("Your review of !7: main said no");
  });
});

describe("going from one view to another", () => {
  const show = (name: string | RegExp) => click(name, sidebar());
  const inbox = (group: InboxPull["group"]): Inbox => ({
    ...{ state: "synced", at, pulls: [pullOf(group)], failures: [], error: null },
  });
  /** Claude may read no code there, so there is no session for a pull request. */
  const noSession = { review: async () => null, own: async () => null };
  /** Runs what the palette finds for `words`. */
  const run = async (words: string) => {
    await press("k", { ctrlKey: true });
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: words } });
    const option = await screen.findByRole("option", { name: new RegExp(words) });
    await act(async () => void fireEvent.click(option));
  };

  it("shows a session in its workspace too, and says when that couldn't be", async () => {
    const activate = vi.fn(async (_id: string) => undefined);
    await open({ sessions: two }, { workspaces: { activate } });
    // Main may not know that the first is the one that shows.
    await act(async () => void fireEvent.click(row("Session a")));
    await act(async () => void fireEvent.click(row("Session b")));
    // Its Review tab is no other place in the workspace.
    await press("R", { ctrlKey: true, shiftKey: true });
    await press("R", { ctrlKey: true, shiftKey: true });
    await show(/^Pull requests/);
    await act(async () => void fireEvent.click(row("Session b")));
    expect(activate.mock.calls).toEqual([["a"], ["b"], ["b"]]);
    activate.mockRejectedValueOnce(new Error("No session a in a workspace"));
    await act(async () => void fireEvent.click(row("Session a")));
    await says("Couldn't show the session in its workspace: No session a in a workspace");
  });

  it("finds the review you left in Pull requests again, and not one a sync has dropped", async () => {
    let push: (inbox: Inbox) => void = () => undefined;
    const onChange = (fn: (inbox: Inbox) => void) => {
      push = fn;
      fn(inbox("waiting"));
      return () => undefined;
    };
    await open({ sessions: two }, { pulls: { ...noSession, onChange } });
    await show(/^Pull requests/);
    await clickLate(/^Start review/);
    const review = () => screen.findByRole("region", { name: "Review !7" });
    await review();
    await act(async () => void fireEvent.click(row("Session b")));
    expect(screen.queryByRole("region", { name: "Review !7" })).toBeNull();
    await show(/^Pull requests/);
    await review();
    await act(async () => void fireEvent.click(row("Session b")));
    await act(async () => push({ ...inbox("waiting"), pulls: [] } as Inbox));
    await act(async () => push(inbox("waiting")));
    await show(/^Pull requests/);
    await screen.findByRole("button", { name: /^Start review/ });
  });

  it("finds History as you left it, until you pick a decision in the palette", async () => {
    const past = { sessionId: "p", title: "Cart totals", cwd: "/work/a", lastModified: 1, gitBranch: null };
    const decision: PastDecision = {
      ...{ sessionId: "p", id: "limiter", topic: "Rate limiter", date: "2026-01-20", at: 2, status: "active" },
      ...{ picked: ["Token bucket"], recommendation: null, options: [], comments: [], note: "", dsl: "", data: {} },
      surface: {
        ...{ kind: "surface", id: "s", args: [], props: {}, children: [] },
        span: { line: 1, col: 1, endLine: 1, endCol: 1 },
      },
    };
    const history = {
      list: async () => [{ ...past, screens: 0, decisions: 1, repository: "/work/a" }],
      decisions: async () => [decision],
    };
    await open({ sessions: two }, { history });
    await press("y", { ctrlKey: true });
    const search = () => screen.findByRole<HTMLInputElement>("searchbox");
    fireEvent.change(await search(), { target: { value: "cart" } });
    await act(async () => void fireEvent.click(row("Session b")));
    await press("y", { ctrlKey: true });
    expect((await search()).value).toBe("cart");
    await run("Rate limiter");
    expect((await search()).value).toBe("");
    screen.getByRole("radio", { name: /^Decisions/, checked: true });
    expect(front()).toBeUndefined();
  });

  it("opens a pull request from the palette in its session, or in Pull requests where it can have none", async () => {
    const review = vi.fn(async (): Promise<string | null> => "b");
    const onChange = (fn: (inbox: Inbox) => void) => {
      fn(inbox("waiting"));
      return () => undefined;
    };
    await open({ sessions: two }, { pulls: { review, onChange } });
    await run("Retry the payment");
    await waitFor(() => expect(front()).toBe("Session b"));
    await show(/^Pull requests/);
    await screen.findByRole("button", { name: /^Start review/ });
    review.mockResolvedValue(null);
    await run("Retry the payment");
    await screen.findByRole("region", { name: "Review !7" });
  });

  it("opens your own pull request in Pull requests at the thread a card in Needs you is about", async () => {
    const thread = (id: number, text: string) => ({
      ...question,
      ...{ id, comments: [{ id: 1, author: "Jonas B", text, published: at }] },
    });
    const comment = {
      ...{ organization: "contoso", repositoryId: "r", pull: 7, title: "Retry the payment", thread: 2, comment: 1 },
      ...{ author: "Jonas B", text: "Cap it?", path: null, line: null, published: at },
    };
    const onChange = (fn: (inbox: Inbox) => void) => {
      fn(inbox("yours"));
      return () => undefined;
    };
    const threads = async () => [thread(1, "Why retry?"), thread(2, "Cap it?")];
    await open({ sessions: two, comments: [comment] }, { pulls: { ...noSession, threads, onChange } });
    await show(/^Needs you/);
    await clickLate(/^Open/);
    const view = await screen.findByRole("region", { name: "Your PR !7" });
    const current = await within(view).findByText("Cap it?");
    expect(current.closest("[aria-current]")?.getAttribute("aria-current")).toBe("true");
  });
});

describe("the Tour", () => {
  const heading = () => screen.findByRole("heading", { level: 1 });
  /** Asks for the Tour in each way the window has. */
  const ways: [string, (menu: () => void) => Promise<unknown>][] = [
    ["the sidebar", () => pickMore("Tour")],
    ["the menu, which F1 is the key of", (menu) => act(async () => menu())],
    [
      "the command line",
      async () => {
        await press(":");
        const line = await screen.findByRole("combobox", { name: "Command" });
        fireEvent.change(line, { target: { value: "tour" } });
        await act(async () => void fireEvent.keyDown(line, { key: "Enter" }));
      },
    ],
    [
      "⌘K",
      async () => {
        await press("k", { ctrlKey: true });
        fireEvent.change(await screen.findByRole("combobox"), { target: { value: "open tour" } });
        await act(async () => void fireEvent.click(await screen.findByRole("option", { name: /^Open the Tour/ })));
      },
    ],
  ];

  it.each(ways)("opens from %s in place of the sidebar, and Esc goes back to the session", async (_, ask) => {
    let menu: () => void = () => undefined;
    const onOpenTour = (fn: () => void) => {
      menu = fn;
      return () => undefined;
    };
    const newWindow = vi.spyOn(window, "open");
    await open({ sessions: two }, { onOpenTour });
    await act(async () => void fireEvent.click(row("Session b")));
    await ask(() => menu());
    expect((await heading()).textContent).toBe("New session");
    await says("Esc goes back to Session b");
    expect(screen.getByRole("navigation", { name: "Where you are" }).textContent).toBe("Tour/New session");
    await press("Escape");
    expect(front()).toBe("Session b");
    expect(screen.queryByRole("navigation", { name: "Features" })).toBeNull();
    expect(newWindow).not.toHaveBeenCalled();
  });

  it("keeps what you wrote on home, also when a feature's button opens it on Coordinate, and starts nothing", async () => {
    const start = vi.fn(refused);
    const { heard } = await open({ sessions: two }, { start });
    await press("n", { ctrlKey: true });
    const box = async () =>
      within(await screen.findByRole("region", { name: "New session" })).getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(await box(), { target: { value: "Fix the totals" } });
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    const said = heard.length;
    await pickMore("Tour");
    await heading();
    await press("Escape");
    expect((await box()).value).toBe("Fix the totals");
    act(() => (document.activeElement as HTMLElement | null)?.blur());

    await pickMore("Tour");
    await click(/^Coordinator/, await screen.findByRole("navigation", { name: "Features" }));
    await click("Coordinate");
    await press("g");
    expect((await box()).value).toBe("Fix the totals");
    expect(screen.queryByRole("button", { name: /Coordinate/ })).toBeNull();
    expect(start).not.toHaveBeenCalled();
    expect(heard).toHaveLength(said);

    // The feature you looked at last.
    await pickMore("Tour");
    expect((await heading()).textContent).toBe("Coordinate");
  });

  it("opens on the feature picked in ⌘K, over what you searched for there", async () => {
    await open({ sessions: two });
    await pickMore("Tour");
    await heading();
    fireEvent.change(await screen.findByRole("searchbox", { name: "Find a feature" }), { target: { value: "undo" } });
    await press("k", { ctrlKey: true });
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "push in this order" } });
    await act(async () => void fireEvent.click(await screen.findByRole("option", { name: /^Push in this order/ })));
    expect((await heading()).textContent).toBe("Push in this order");
    expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Find a feature" }).value).toBe("");
    await says("Esc goes back to Session a");
  });

  it("stands over Settings and Settings over it, each as you left it, one step back at a time", async () => {
    const settings: SettingsSnapshot = {
      ...{ ...DEFAULT_SETTINGS, trustedFolders: {}, file: "", launchAtLogin: false, keyMap: DEFAULT_KEY_MAP },
      ...{ keysFile: "", claude: { model: null, defaultMode: null, rules: { allow: [], ask: [], deny: [] } } },
    };
    const onChange = (fn: (now: SettingsSnapshot) => void) => {
      fn(settings);
      return () => undefined;
    };
    await open({ sessions: two }, { settings: { onChange } });
    await press("y", { ctrlKey: true });
    await pickMore("Settings");
    await clickLate("Vim");
    await press(":");
    const line = await screen.findByRole("combobox", { name: "Command" });
    fireEvent.change(line, { target: { value: "tour" } });
    await act(async () => void fireEvent.keyDown(line, { key: "Enter" }));
    await screen.findByRole("navigation", { name: "Features" });
    await says("Esc goes back to Settings");
    await press("Escape");
    await screen.findByRole("heading", { level: 1, name: "Vim" });
    await says("Esc goes back to History");
    await press("Escape");
    await screen.findByRole("searchbox", { name: /^Search titles/ });
  });
});

describe("a coordinator's tabs", () => {
  const coordinator = info("b", { coordinator: { mode: null, model: null } });
  const tab = (name: string) => screen.getByRole("tab", { name });
  const shownTab = () => screen.getByRole("tab", { selected: true }).textContent;
  const rules = () => screen.queryByRole("tabpanel", { name: "Rules" });
  /** The message box of the shown conversation; null while that is behind something. */
  const box = () => {
    const all = [...document.querySelectorAll<HTMLTextAreaElement>('[data-session="b"] .kd-composer-box')];
    return all.find((el) => el.closest("[hidden]") === null) ?? null;
  };
  /** Opens the window on the coordinator's Rules. */
  async function onRules(data: Partial<BridgeData> = {}, changes: Changes = {}) {
    const w = await open({ sessions: [info("a"), coordinator], ...data }, changes);
    await act(async () => void fireEvent.click(row("Session b")));
    await waitFor(() => expect(box()).not.toBeNull());
    // The tabs come from a file of their own, which can be read after the conversation's.
    await waitFor(() => tab("Rules"));
    await act(async () => void fireEvent.click(tab("Rules")));
    await waitFor(() => expect(rules()).not.toBeNull());
    return w;
  }

  it("go between its conversation and its pages with a click or the arrows, and keep focus on the tab", async () => {
    await onRules();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Conversation", "Landing", "Notes", "Rules"]);
    expect(box()).toBeNull();
    expect(screen.queryByRole("region", { name: "Overview" })?.closest("[hidden]")).not.toBeNull();
    tab("Rules").focus();
    await press("ArrowLeft");
    expect(rules()).toBeNull();
    await waitFor(() => expect(screen.queryByRole("tabpanel", { name: "Notes" })).not.toBeNull());
    expect(box()).toBeNull();
    await press("ArrowLeft");
    expect(document.activeElement).toBe(tab("Landing"));
    expect(box()).toBeNull();
    await press("ArrowLeft");
    expect(box()).not.toBeNull();
    expect(document.activeElement).toBe(tab("Conversation"));
    await press("End");
    expect(rules()).not.toBeNull();
    expect(document.activeElement).toBe(tab("Rules"));
  });

  it("keep what you typed in the message box, which Ctrl+L goes back to", async () => {
    await onRules();
    await press("Home");
    await act(async () => void fireEvent.click(tab("Conversation")));
    fireEvent.change(box() as HTMLElement, { target: { value: "And the footer" } });
    await act(async () => void fireEvent.click(tab("Rules")));
    await press("l", { ctrlKey: true });
    expect(shownTab()).toBe("Conversation");
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(box()?.value).toBe("And the footer");
  });

  it("land on the conversation again after another session, with the rule you were typing kept", async () => {
    await onRules();
    await press("a");
    const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "New standing rule" });
    fireEvent.change(field(), { target: { value: "Go on after" } });
    await act(async () => void fireEvent.click(row("Session a")));
    expect(screen.queryByRole("tab", { name: "Rules" })).toBeNull();
    expect(rules()).toBeNull();
    await act(async () => void fireEvent.click(row("Session b")));
    expect(shownTab()).toBe("Conversation");
    await act(async () => void fireEvent.click(tab("Rules")));
    await waitFor(() => expect(field().value).toBe("Go on after"));
  });

  it("keep the note you were typing while you look at another tab", async () => {
    await onRules();
    await act(async () => void fireEvent.click(tab("Notes")));
    const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" });
    await waitFor(() => expect(screen.queryByRole("tabpanel", { name: "Notes" })).not.toBeNull());
    await press("n");
    fireEvent.change(field(), { target: { value: "It takes 4" } });
    await act(async () => void fireEvent.click(tab("Rules")));
    await act(async () => void fireEvent.click(tab("Notes")));
    await waitFor(() => expect(field().value).toBe("It takes 4"));
  });

  it("leave you on Rules when a card arrives, and don't answer it from there", async () => {
    const answer = vi.fn(async () => true);
    const w = await onRules({}, { needsYou: { answer } });
    const lanes = [{ folder: "/work/b", name: "#4211 Date filter", brief: "Add it.", owns: "", branch: "lanes/4211" }];
    const card = { id: "k", kind: "proposal", mode: null, model: null, sessions: lanes };
    await w.say("b", { type: "card", card });
    await waitFor(() => expect(row("Session b").textContent).toContain("Proposes 1 session"));
    expect(rules()).not.toBeNull();
    // Long enough for the card to count as read.
    vi.setSystemTime(Date.now() + 1000);
    await press("Enter", { ctrlKey: true });
    expect(answer).not.toHaveBeenCalled();
    await act(async () => void fireEvent.click(tab("Conversation")));
    await press("Enter", { ctrlKey: true });
    expect(answer).toHaveBeenCalledExactlyOnceWith("b", { type: "answer", id: "k", answer: { start: ["Add it."] } });
    vi.useRealTimers();
  });

  it("don't count Rules as looking at the conversation", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const look = vi.fn(async (_id: string | null) => undefined);
    await onRules({}, { look });
    expect(look).toHaveBeenLastCalledWith(null);
    await act(async () => void fireEvent.click(tab("Conversation")));
    expect(look).toHaveBeenLastCalledWith("b");
  });

  it("go back to the conversation when the coordinator starts again, for the trust its folder may need", async () => {
    const w = await onRules();
    await w.say("b", { ...hello, auth: "starting", threadId: "t2" });
    await waitFor(() => expect(rules()).toBeNull());
    const settings = { files: ["CLAUDE.md"], hooks: [], mcpServers: [], unreadable: [] };
    await w.say("b", { type: "card", card: { id: "k", kind: "trust", cwd: "/work/b", settings } });
    await screen.findByRole("button", { name: /^Trust/ });
    expect(shownTab()).toBe("Conversation");
  });

  it("open on Landing from under its turn once its sessions are done, where a row opens its session", async () => {
    const left = { workLeft: { commits: 1, files: 0 }, branch: { name: "lanes/a", pushed: false } };
    const done = info("a", { startedBy: "b", done: true, ...left });
    const rows = [{ session: "a", branch: "lanes/a", tip: "a1", why: { is: "clean" as const, after: [] } }];
    const w = await open({
      sessions: [done, coordinator],
      landing: { b: [{ folder: "/work/b", onto: "main", to: "/srv/web.git", pulls: false, yours: false, rows }] },
    });
    await act(async () => void fireEvent.click(row("Session b")));
    const turn = { startedAt: 1, endedAt: 2, end: "done" };
    const asked = { id: "u", role: "user", parts: [{ type: "text", content: "Go" }], metadata: { [TURN_FLAG]: turn } };
    const said = { id: "a", role: "assistant", parts: [{ type: "text", content: "Done." }] };
    await w.say("b", { ...hello, messages: [asked, said] });
    await clickLate(/^Open Landing/);
    expect(shownTab()).toBe("Landing");
    await clickLate(/merges cleanly on the main/);
    expect(front()).toBe("Session a");
  });

  describe("with a session that asks in its chat", () => {
    const asked = { question: "Should I add it?", at: Date.now() - 120_000 };
    const passedOn = { question: asked.question, why: "nothing covers it", rule: "Add a dependency" };
    const lane = info("a", { startedBy: "b", asked: { ...asked, passedOn } });
    /** The coordinator's conversation, after a turn. */
    async function onAsking(changes: Changes = {}) {
      const w = await open({ sessions: [lane, coordinator] }, changes);
      await act(async () => void fireEvent.click(row("Session b")));
      const turn = { startedAt: 1, endedAt: 2, end: "done" };
      const messages = [
        { id: "u", role: "user", parts: [{ type: "text", content: "Do #4215" }], metadata: { [TURN_FLAG]: turn } },
        { id: "c", role: "assistant", parts: [{ type: "text", content: "It asks something." }] },
      ];
      await w.say("b", { type: "agui", chunk: { type: "MESSAGES_SNAPSHOT", timestamp: 1, messages } });
      await screen.findByRole("button", { name: /^Reply to Session a/ });
      return w;
    }

    it("go to that session's message box with Reply", async () => {
      await onAsking();
      await press("Enter");
      expect(front()).toBe("Session a");
      const its = document.querySelector<HTMLTextAreaElement>('[data-session="a"] .kd-composer-box');
      expect(its?.placeholder).toBe("Reply to Session a");
      await waitFor(() => expect(document.activeElement).toBe(its));
      // The Enter that is still down doesn't write.
      expect(row("Session a").textContent).toContain("Asked you · 2m");
      expect(row("Session b").textContent).toContain("1 needs you");
    });

    it("open Rules at the draft with Make it a rule, which stays as you left it over the tabs", async () => {
      const add = vi.fn(async () => undefined);
      await onAsking({ rules: { add } });
      await press("R", { shiftKey: true });
      const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Draft of a standing rule" });
      await waitFor(() => expect(document.activeElement).toBe(field().closest("form")));
      expect(shownTab()).toBe("Rules");
      fireEvent.change(field(), { target: { value: "Add a small dependency" } });
      await act(async () => void fireEvent.click(tab("Conversation")));
      expect(screen.getByText("A draft rule is waiting in Rules.")).toBeTruthy();
      await act(async () => void fireEvent.click(tab("Rules")));
      await waitFor(() => expect(field().value).toBe("Add a small dependency"));
      await click("Save rule");
      expect(add).toHaveBeenCalledExactlyOnceWith("b", "/work/b", "Add a small dependency");
      await act(async () => void fireEvent.click(tab("Conversation")));
      expect(screen.getByText(/^Saved as a standing rule/)).toBeTruthy();
    });
  });

  it("have Look in Needs you go to the conversation", async () => {
    const decided = { count: 2, at: Date.now() };
    await onRules({ sessions: [info("a"), { ...coordinator, decided }] });
    await press("0", { ctrlKey: true });
    await click("Look at what Session b decided");
    expect(front()).toBe("Session b");
    expect(rules()).toBeNull();
  });
});

describe("a card in Needs you", () => {
  const approval: Waiting = {
    sessionId: "b",
    since: 1,
    card: { id: "q1", kind: "approval", tool: "Bash", detail: "npm test", rule: null },
  };

  it("opens with Ctrl+J, and main gets the answer to hold", async () => {
    const hold = vi.fn(async () => 5000);
    await open({ sessions: two, waiting: [approval] }, { needsYou: { hold } });
    await press("j", { ctrlKey: true });
    await screen.findByRole("heading", { name: "Needs you" });
    await click(/^Allow/);
    await waitFor(() =>
      expect(hold).toHaveBeenCalledWith("b", { type: "answer", id: "q1", answer: { decision: "allow" } }),
    );
    await screen.findByText("Your answer goes to Session b in 5 seconds. U undoes it.");
  });

  it("lists what Claude asked in a chat outside the count, and Answer opens it with the message box focused", async () => {
    const asked = { question: "Which one?", at: Date.now() };
    await open({
      sessions: [info("a", { asked }), info("b", { asked }), info("c", { asked, state: "stopped" })],
      waiting: [approval],
    });
    const entry = () => within(sidebar()).getByRole("button", { name: /^Needs you/ });
    expect(entry().textContent).toContain("1");
    await press("0", { ctrlKey: true });
    // Session b's approval is what it waits for, so its question isn't listed beside it; session c has stopped and can't take
    // an answer.
    const group = await screen.findByRole("region", { name: "Asked in the chat" });
    expect(within(group).getByRole("heading").textContent).toBe("Asked in the chat · 1");
    await press("j");
    await press("Enter");
    await waitFor(() => expect(document.activeElement?.classList.contains("kd-composer-box")).toBe(true));
    expect(document.activeElement?.closest<HTMLElement>("[data-session]")?.dataset.session).toBe("a");
  });

  it("has Answer put the caret in the message box of a session you hadn't opened yet", async () => {
    await open({ sessions: [info("b"), info("a", { asked: { question: "Which one?", at: Date.now() } })] });
    await press("0", { ctrlKey: true });
    expect(document.querySelector('[data-session="a"]')).toBeNull();
    await clickLate(/^Answer/);
    await waitFor(() => expect(document.activeElement?.classList.contains("kd-composer-box")).toBe(true));
    expect(document.activeElement?.closest<HTMLElement>("[data-session]")?.dataset.session).toBe("a");
  });

  it("goes to what a coordinator decided with Look, and counts it nowhere", async () => {
    const jump = vi.fn<Parameters<MoonVaneBridge["needsYou"]["onJump"]>[0]>();
    const onJump: MoonVaneBridge["needsYou"]["onJump"] = (fn) => {
      jump.mockImplementation(fn);
      return () => undefined;
    };
    const decided = { count: 2, at: Date.now() };
    const coordinator = info("b", { coordinator: { mode: null, model: null }, decided });
    await open({ sessions: [info("a"), coordinator] }, { needsYou: { onJump } });
    await act(async () => void fireEvent.click(row("Session a")));
    // Neither another app's key nor ⌘J comes here for it.
    await act(async () => jump(null));
    await press("j", { ctrlKey: true });
    expect(front()).toBe("Session a");
    await press("0", { ctrlKey: true });
    expect(within(sidebar()).getByRole("button", { name: /^Needs you/ }).textContent).toContain("Needs you0");
    expect(screen.queryByRole("button", { name: /^waiting/ })).toBeNull();
    await click("Look at what Session b decided");
    expect(front()).toBe("Session b");
  });

  describe("on a coordinator's conversation with Look", () => {
    const LINK = "c00d1a7e";
    const made = (id: string, back?: true): Decided => ({
      ...{ id, at: 1, session: "c81d07f2", summary: `Told #4220 ${id}.`, word: "do it" },
      ...(back && { back: { at: 2, told: "never" as const } }),
    });
    /** A turn of its own that sent a message for each of `ids`. */
    const turn = (n: number, ...ids: string[]) => [
      { id: `u${n}`, role: "user", parts: [{ type: "text", content: `Turn ${n}` }] },
      {
        ...{ id: `a${n}`, role: "assistant" },
        parts: ids.flatMap((id) => [
          {
            ...{
              type: "tool-call",
              id: `m-${id}`,
              name: "mcp__moonvane-coordinator__message_session",
              arguments: "{}",
            },
            state: "input-complete",
          },
          {
            ...{ type: "tool-result", toolCallId: `m-${id}`, state: "complete" },
            content: JSON.stringify({ decision: id, at: 1 }),
          },
        ]),
      },
    ];
    afterEach(() => vi.restoreAllMocks());
    /** Looks at what the coordinator decided in `messages`; resolves with the turns that then stand, and where it went. */
    async function look(messages: object[], decided: Decided[]) {
      const went: (string | undefined)[] = [];
      vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
        if (this.hasAttribute("data-decided")) went.push(this.closest<HTMLElement>("[data-turn]")?.dataset.turn);
      });
      let tell: (by: DecidedBy) => void = () => undefined;
      const coordinator = { coordinator: { mode: null, model: null }, link: LINK, decided: { count: 1, at: 1 } };
      const w = await open(
        { sessions: [info("a"), info("b", coordinator)] },
        {
          decided: (fn) => {
            tell = fn;
            return () => undefined;
          },
        },
      );
      await act(async () => void fireEvent.click(row("Session a")));
      await press("0", { ctrlKey: true });
      await click("Look at what Session b decided");
      await w.say("b", { ...hello, messages });
      await waitFor(() => expect(document.querySelectorAll('[data-session="b"] .kd-fold')).toHaveLength(2));
      // What it decided can be read after the conversation.
      const decide = (now: Decided[]) => act(async () => tell({ [LINK]: now }));
      await decide(decided);
      await waitFor(() => expect(went).toHaveLength(1));
      const stand = [...document.querySelectorAll<HTMLElement>('[data-session="b"] [data-turn]')];
      return { went, stand: stand.map((t) => t.dataset.turn), decide };
    }

    it("opens the folded turn it decided in", async () => {
      const { went, stand } = await look([...turn(1, "d1"), ...turn(2, "d2"), ...turn(3)], [made("d1"), made("d2")]);
      expect(went).toEqual(["u2"]);
      expect(stand).toEqual(["u2", "u3"]);
    });

    it("stays in the newest turn when that decided something", async () => {
      const { went, stand } = await look([...turn(1, "d1"), ...turn(2), ...turn(3, "d3")], [made("d1"), made("d3")]);
      expect(went).toEqual(["u3"]);
      expect(stand).toEqual(["u3"]);
    });

    it("goes there once, and not to what is decided while you read it", async () => {
      const { went, decide } = await look([...turn(1, "d1"), ...turn(2, "d2"), ...turn(3)], [made("d1")]);
      await decide([made("d1"), made("d2")]);
      await act(() => new Promise((done) => setTimeout(done, 50)));
      expect(went).toEqual(["u1"]);
    });

    it("passes by a turn whose decisions you took back", async () => {
      const { went, stand } = await look(
        [...turn(1, "d1"), ...turn(2, "d2"), ...turn(3, "d3")],
        [made("d1"), made("d2", true), made("d3", true)],
      );
      expect(went).toEqual(["u1"]);
      expect(stand).toEqual(["u1", "u3"]);
    });
  });

  it("lands on the card, not on an open question from a chat, from another app", async () => {
    let jump: (id: string | null) => void = () => undefined;
    const onJump: MoonVaneBridge["needsYou"]["onJump"] = (fn) => {
      jump = fn;
      return () => undefined;
    };
    const asked = { question: "Which one?", at: Date.now() };
    await open({ sessions: [info("a", { asked }), info("b")], waiting: [approval] }, { needsYou: { onJump } });
    await press("0", { ctrlKey: true });
    await screen.findByRole("region", { name: "Asked in the chat" });
    await press("j");
    expect(screen.getByRole("button", { name: /^Answer/ })).toBeTruthy();
    await act(async () => jump(null));
    expect(screen.queryByRole("button", { name: /^Answer/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Allow/ })).toBeTruthy();
  });

  it("opens the session a notification says has finished, not the next card", async () => {
    let jump: (id: string | null) => void = () => undefined;
    const onJump: MoonVaneBridge["needsYou"]["onJump"] = (fn) => {
      jump = fn;
      return () => undefined;
    };
    await open({ sessions: two, waiting: [approval] }, { needsYou: { onJump } });
    await press("0", { ctrlKey: true });
    await screen.findByRole("heading", { name: "Needs you" });
    await act(async () => jump("a"));
    expect(screen.queryByRole("heading", { name: "Needs you" })).toBeNull();
    expect(front()).toBe("Session a");
  });

  it("allows with Ctrl+Enter, but not under a sheet, where that key is the sheet's", async () => {
    const hold = vi.fn(async () => 5000);
    await open({ sessions: two, waiting: [approval] }, { needsYou: { hold } });
    await press("j", { ctrlKey: true });
    await screen.findByRole("heading", { name: "Needs you" });
    await pickFromRow("Session b", "Rename");
    const sheet = await screen.findByRole("dialog", { name: /Rename/ });
    // Long enough for the card to count as read.
    vi.setSystemTime(Date.now() + 1000);
    await press("Enter", { ctrlKey: true });
    await act(async () => void fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true }));
    expect(hold).not.toHaveBeenCalled();
    await click(/^Cancel/, sheet);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await press("Enter", { ctrlKey: true });
    await waitFor(() =>
      expect(hold).toHaveBeenCalledWith("b", { type: "answer", id: "q1", answer: { decision: "allow" } }),
    );
    vi.useRealTimers();
  });

  it("says so when the card was gone before the answer reached main", async () => {
    await open({ sessions: two, waiting: [approval] }, { needsYou: { hold: async () => null } });
    await press("j", { ctrlKey: true });
    await screen.findByRole("heading", { name: "Needs you" });
    await click(/^Allow/);
    await says("Not sent: the card in Session b was already answered or closed.");
  });

  it("opens again when its answer is taken back, also when the filter hid it", async () => {
    const listeners = new Set<(waiting: Waiting[], sending: Waiting[]) => void>();
    const undo = vi.fn(async () => {
      for (const fn of listeners) fn([approval], []);
      return true;
    });
    const onQueue: MoonVaneBridge["needsYou"]["onQueue"] = (fn) => {
      listeners.add(fn);
      fn([], [approval]);
      return () => listeners.delete(fn);
    };
    await open({ sessions: two }, { needsYou: { onQueue, undo } });
    await press("0", { ctrlKey: true });
    fireEvent.click(await screen.findByRole("radio", { name: /^Questions/ }));
    await click(/^Undo/);
    expect(undo).toHaveBeenCalledWith("q1");
    await screen.findByText("Undone. The card is open again.");
    await screen.findByText("npm test");
    expect(screen.getByRole("radio", { name: /^All/ }).getAttribute("aria-checked")).toBe("true");
  });

  describe("with a push to a review and a comment on your own pull request waiting", () => {
    const push = { iteration: 3, answered: 1, threads: 1, by: "Anna L.", at };
    const comment = {
      ...{ organization, repositoryId: "r1", pull: 7, title: "Retry a payment", thread: 1, comment: 1 },
      ...{ author: "Jonas B", text: "Why retry?", path: null, line: null, published: at },
    };
    const opened = () => document.querySelector(".kd-needs-card-head .kd-needs-kind")?.textContent;
    let jump: (id: string | null) => void = () => undefined;
    const waiting = () =>
      open(
        { sessions: [info("a"), info("b", { push })], comments: [comment] },
        { needsYou: { onJump: (fn) => ((jump = fn), () => undefined) } },
      );

    it("counts both, walks them with Ctrl+J, and stays on them from another app", async () => {
      await waiting();
      expect(within(sidebar()).getByRole("button", { name: /^Needs you/ }).textContent).toContain("2");
      await press("j", { ctrlKey: true });
      await screen.findByRole("heading", { name: "Needs you" });
      expect(opened()).toBe("Push · Session b");
      await press("j", { ctrlKey: true });
      expect(opened()).toBe("Comment · !7");
      await act(async () => jump(null));
      expect(opened()).toBe("Comment · !7");
    });

    it("opens the one main names, but leaves a review that is already shown where it is", async () => {
      await waiting();
      act(() => jump("push:b/3"));
      await screen.findByRole("heading", { name: "Needs you" });
      expect(opened()).toBe("Push · Session b");
      await act(async () => void fireEvent.click(row("Session b")));
      act(() => jump("push:b/3"));
      expect(front()).toBe("Session b");
      act(() => jump(`comments:${organization}/r1/7`));
      await screen.findByRole("heading", { name: "Needs you" });
      expect(opened()).toBe("Comment · !7");
    });
  });
});

describe("a view that can't be drawn", () => {
  /** What fails here fails as an effect of History's runs, which React treats as it does a component that throws. */
  const broken = () => {
    const main = { fails: true, told: vi.fn(async (_view: string, _text: string) => "a1b2c3") };
    const list = () => {
      if (main.fails) throw new Error("the list has no end");
      return Promise.resolve([]);
    };
    return { main, changes: { history: { list }, viewFailed: main.told } };
  };

  it("says so in its place while the sidebar still answers, and shows again once the cause is gone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { main, changes } = broken();
    const w = await open({ sessions: [] }, changes);
    await w.list(two);
    await pickMore("History");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("History couldn't be shown");
    // The error waits behind What went wrong.
    expect(alert.textContent).not.toContain("the list has no end");
    await click(/What went wrong/);
    expect(alert.textContent).toContain("the list has no end");
    // Main has it in its log, under the id the page shows.
    expect(main.told).toHaveBeenCalledWith("History", expect.stringContaining("the list has no end"));
    await waitFor(() => expect(alert.textContent).toContain("a1b2c3"));

    fireEvent.click(row("Session b"));
    await waitFor(() => expect(front()).toBe("Session b"));
    expect(screen.queryByText("History couldn't be shown")).toBeNull();

    await pickMore("History");
    main.fails = false;
    await click("Show it again");
    expect(await screen.findByRole("searchbox")).toBeTruthy();
    expect(screen.queryByText("History couldn't be shown")).toBeNull();
  });

  it("says why when main couldn't log it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { main, changes } = broken();
    main.told.mockRejectedValue(new Error("disk full"));
    const w = await open({ sessions: [] }, changes);
    await w.list(two);
    await pickMore("History");
    await screen.findByRole("alert");
    await click(/What went wrong/);
    expect((await screen.findByText(/couldn't be written to MoonVane's log/)).textContent).toContain("disk full");
  });
});

describe("a row's menu", () => {
  it("acts on its own session, not on the one shown", async () => {
    const start = vi.fn(async () => "a");
    const markDone = vi.fn(async () => undefined);
    const archive = vi.fn(async () => null);
    await open({ sessions: two }, { start, markDone, archive });
    await pickFromRow("Session b", "Mark done");
    expect(markDone).toHaveBeenCalledWith("b", true);
    await pickFromRow("Session b", "New session in this folder");
    expect(await screen.findByRole("heading", { name: "What’s next in b?" })).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
    await pickFromRow("Session b", "Archive");
    expect(archive).toHaveBeenCalledWith("b");
    await says("Archived Session b. History (CtrlY) can reopen it.");
  });

  it("hands it to a terminal, and not one that has stopped", async () => {
    const archive = vi.fn(async () => null);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { userAgent: "Linux", clipboard: { writeText } });
    const w = await open({ sessions: two }, { archive });
    const sessionId = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21";
    await w.say("b", { type: "context", context: { cwd: "/work/b", sessionId, forkOf: null } });
    await pickFromRow("Session b", "Back to CLI");
    await says(
      "Copied. Paste it in a terminal to go on there. Session b is archived here; History (CtrlY) can reopen it.",
    );
    expect(writeText).toHaveBeenCalledWith(`cd '/work/b' && claude --resume ${sessionId}`);
    expect(archive).toHaveBeenCalledExactlyOnceWith("b", true);
    expect(front()).toBe("Session a");
    await w.list([info("a", { state: "stopped" }), info("b")]);
    await press("e", { ctrlKey: true, shiftKey: true });
    expect(writeText).toHaveBeenCalledOnce();
  });

  it("says when messages still wait, and archives it when asked again", async () => {
    const archive = vi.fn(async () => null);
    const w = await open({ sessions: two }, { archive });
    await queueIn(w);
    await pickFromRow("Session a", "Archive");
    await says("Session a has messages waiting for Claude. Archive it again to drop them.");
    expect(archive).not.toHaveBeenCalled();
    await pickFromRow("Session a", "Archive");
    await waitFor(() => expect(archive).toHaveBeenCalledExactlyOnceWith("a"));
  });

  it("keeps the drafts on your ended pull request while its messages wait", async () => {
    const archive = vi.fn(async () => null);
    const own = {
      organization: "contoso",
      repositoryId: "r",
      id: 7,
      title: "Retry",
      repository: "web",
      source: "retry",
    };
    const key = draftsKey(own);
    writeDrafts(key, [{ path: "a.ts", line: 1, removed: false, text: "Why?", before: [], head: null }]);
    const w = await open({ sessions: [info("a", { own })] }, { archive });
    await queueIn(w);
    await w.list([info("a", { own, ended: "completed" })]);
    await click("Pull request");
    await screen.findByText(/1 draft on it was never sent/);
    const discard = () => click("Discard 1 draft and archive");
    await discard();
    await says("Session a has messages waiting for Claude. Archive it again to drop them.");
    expect(readDrafts(key)).toHaveLength(1);
    await discard();
    expect(readDrafts(key)).toEqual([]);
    expect(archive).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("renames it in the sheet", async () => {
    const rename = vi.fn(async () => undefined);
    await open({ sessions: two }, { rename });
    await pickFromRow("Session b", "Rename");
    const sheet = await screen.findByRole("dialog", { name: /Rename/ });
    fireEvent.change(within(sheet).getByRole("textbox"), { target: { value: "Login" } });
    await click(/^Rename/, sheet);
    expect(rename).toHaveBeenCalledWith("b", "Login");
  });

  it("runs a phase in the row's own session, and shows it", async () => {
    const runIn = vi.fn(async (id: string) => ({ id, message: "Do phase 1" }));
    const w = await open({ sessions: two }, { plan: { runIn } });
    await runPhase("Session b", "This session");
    expect(runIn).toHaveBeenCalledWith("b", null);
    await waitFor(() => expect(front()).toBe("Session b"));
    await waitFor(() => expect(w.heard).toContainEqual(["b", { type: "send", text: "Do phase 1" }]));
    expect(screen.queryByRole("dialog", { name: "Run a phase" })).toBeNull();
  });

  it.each([
    ["This session", "b", 0],
    ["A new session", "c", 1],
  ])(
    "writes a new plan from the row's session and starts it in %s, with nothing from home",
    async (where, id, news) => {
      const runIn = vi.fn(async () => ({ id: "b", message: "Do phase 1" }));
      const run = vi.fn(async () => ({ id: "c", message: "Do phase 1" }));
      const file = "/work/b/docs/plans/checkout.md";
      const save = vi.fn(async () => file);
      const w = await open({ sessions: two }, { plan: { runIn, run, save } });
      await press("n", { ctrlKey: true });
      const message = await screen.findByRole("textbox", { name: /^Message/ });
      fireEvent.change(message, { target: { value: "Fix the login" } });
      await pickFromRow("Session b", "Run as phases");
      const dialog = await screen.findByRole("dialog", { name: "Run a phase" });
      fireEvent.click(within(dialog).getByRole("radio", { name: new RegExp(`^${where}`) }));
      await click(/^New plan/, dialog);
      const sheet = await screen.findByRole("dialog", { name: "New plan" });
      expect(screen.queryByRole("dialog", { name: "Run a phase" })).toBeNull();
      const box = (name: string) => within(sheet).getByRole<HTMLTextAreaElement>("textbox", { name });
      expect(box("What should be done at the end?").value).toBe("");
      await click(/^Write it myself/, sheet);
      fireEvent.change(box("Plan name"), { target: { value: "Checkout" } });
      fireEvent.change(box("Phase 1"), { target: { value: "Map the cart" } });
      await click(/^Start phase 1/, sheet);
      expect(save).toHaveBeenCalledWith("/work/b", expect.objectContaining({ goal: null }), null);
      expect(runIn.mock.calls).toEqual(news ? [] : [["b", file]]);
      expect(run.mock.calls).toEqual(news ? [["/work/b", undefined, undefined, undefined, file]] : []);
      await w.list(news ? [...two, info("c")] : two);
      await waitFor(() => expect(w.heard).toContainEqual([id, { type: "send", text: "Do phase 1" }]));
      expect(front()).toBe(`Session ${id}`);
    },
  );

  it("queues the phase's message while Claude works", async () => {
    const runIn = async (id: string) => ({ id, message: "Do phase 1" });
    const w = await open({ sessions: two }, { plan: { runIn } });
    await queueIn(w);
    await runPhase("Session a", "This session");
    const queued = screen.getByRole("list", { name: "Queued messages" });
    await waitFor(() => expect(queued.textContent).toContain("Do phase 1"));
    expect(w.heard.filter(([, m]) => m.type === "send")).toEqual([]);
  });

  it("says in the dialog what main refused", async () => {
    await open({ sessions: two }, { plan: { runIn: refused } });
    await runPhase("Session b", "This session");
    expect((await screen.findByRole("alert")).textContent).toBe("main said no");
  });
});

describe("the session menu", () => {
  const menu = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /Model, effort and mode/ }));
    return screen.findByRole("dialog", { name: "This session" });
  };

  it("resets the session to the user's own settings, one after the other", async () => {
    const claudeDefaultMode = vi.fn(async () => "acceptEdits");
    const w = await open({ sessions: two }, { claudeDefaultMode });
    await click("Reset to my settings", await menu());
    expect(claudeDefaultMode).toHaveBeenCalledWith("/work/a");
    await waitFor(() =>
      expect(w.heard).toEqual([
        ["a", { type: "set-model", model: null }],
        ["a", { type: "set-effort", effort: null }],
        ["a", { type: "set-mode", mode: "acceptEdits" }],
      ]),
    );
  });

  it("keeps the mode when the user's default is one MoonVane doesn't set, and says so", async () => {
    const w = await open({ sessions: two }, { claudeDefaultMode: async () => "bypassPermissions" });
    await click("Reset to my settings", await menu());
    await says("Reset, but your default mode, bypassPermissions, isn't one MoonVane sets; the mode stays as it was.");
    expect(w.heard.map(([, m]) => m.type)).toEqual(["set-model", "set-effort"]);
  });

  it("asks the shown session to compact", async () => {
    const w = await open({ sessions: two });
    await click("Compact context", await menu());
    await waitFor(() => expect(w.heard).toEqual([["a", { type: "send", text: "/compact" }]]));
  });
});

describe("the sessions' views", () => {
  /** The views in the page, in their order there. */
  const views = () => [...document.querySelectorAll<HTMLElement>("[data-session]")];
  const viewOf = (id: string) => views().find((v) => v.dataset.session === id) as HTMLElement;
  const boxIn = (id: string) =>
    waitFor(() => {
      const box = viewOf(id)?.querySelector("textarea");
      if (!box) throw new Error(`${id} has no message box yet`);
      return box;
    });
  const pick = (name: string) => act(async () => void fireEvent.click(row(name)));

  it("stay where they are in the page once shown, with their scroll and a half-written message", async () => {
    const w = await open({ sessions: [...two, info("c")] });
    fireEvent.change(await boxIn("a"), { target: { value: "half a mess" } });
    const chat = viewOf("a").querySelector(".kd-chat") as HTMLElement;
    chat.scrollTop = 40;
    expect(views()).toHaveLength(1);
    await pick("Session c");
    const c = await boxIn("c");
    await pick("Session b");
    await boxIn("b");
    const was = views();
    expect(was.map((v) => [v.dataset.session, v.hidden])).toEqual([
      ["a", true],
      ["c", true],
      ["b", false],
    ]);
    // Neither the rows' own order nor the shown one moves them.
    await w.list([info("b"), info("c"), info("a")]);
    await pick("Session a");
    expect(views()).toEqual(was);
    expect(viewOf("a").querySelector(".kd-chat")).toBe(chat);
    expect(chat.scrollTop).toBe(40);
    expect((await boxIn("a")).value).toBe("half a mess");
    await w.list([info("b"), info("c")]);
    expect(views()).toEqual([was[1], was[2]]);
    expect(await boxIn("c")).toBe(c);
  });

  it("show a queued session's brief, and once it has started, its chat in the folder it got", async () => {
    const start = vi.fn(async () => "b");
    const queued = info("a", { state: "queued", cwd: "/work/shop-web", brief: "Fix build 1223.4" });
    const w = await open({ sessions: [queued, info("b")] }, { start });
    const waits = await screen.findByRole("region", { name: "Queued session" });
    expect(waits.textContent).toContain("Fix build 1223.4");
    await w.list(two);
    await boxIn("a");
    expect(waits.isConnected).toBe(false);
    await openSurface(w, "a", "pick");
    await clickLate("Open in a new session");
    expect(start).toHaveBeenCalledExactlyOnceWith("/work/a");
  });

  it("are drawn again for news of their own session, and not for another's or the window's", async () => {
    const w = await open({ sessions: two });
    await w.list([info("a"), info("b")]);
    await boxIn("a");
    await pick("Session b");
    await boxIn("b");
    const { SessionViews } = await import("../../src/renderer/session/session-views.js");
    // Each draw of a chat asks this of its session.
    const drawn = vi.spyOn(SessionViews.prototype, "isOnItsOwn");
    onTestFinished(() => drawn.mockRestore());
    const draws = (id: string) => drawn.mock.calls.filter(([of]) => of === id).length;
    // Main sends the whole list each time, as a copy.
    await w.list([info("a", { title: "Fix the cart", turns: 1 }), info("b")]);
    await waitFor(() => expect(draws("a")).toBeGreaterThan(0));
    await press("k", { ctrlKey: true });
    await screen.findByRole("combobox");
    expect(draws("b")).toBe(0);
    await openSurface(w, "b", "pick");
    await waitFor(() => expect(draws("b")).toBeGreaterThan(0));
  });

  it("leave the others standing when one can't be drawn, which says so in its place until it is drawn again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let broken = true;
    const onPhaseDone = (id: string) => {
      if (id === "b" && broken) throw new Error("no such phase");
      return () => undefined;
    };
    await open({ sessions: two }, { plan: { onPhaseDone }, viewFailed: async () => "a1b2c3" });
    fireEvent.change(await boxIn("a"), { target: { value: "half a mess" } });
    await pick("Session b");
    expect((await screen.findByRole("alert")).textContent).toContain("This session couldn't be shown");
    await pick("Session a");
    expect((await boxIn("a")).value).toBe("half a mess");
    broken = false;
    await pick("Session b");
    await click("Show it again");
    expect(await boxIn("b")).toBeTruthy();
  });
});

describe("what a session's chat asks of the window", () => {
  const approval = { id: "k", kind: "approval", tool: "Edit", detail: "src/cart.ts", rule: null };

  it("opens Review on this turn from an approval, and at a file from a mockup", async () => {
    const diff = vi.fn(async () => []);
    const changed = async () => [{ file: "/work/a/src/Head.tsx", path: "src/Head.tsx" }];
    const w = await open({ sessions: two }, { review: { diff, changed } });
    await w.say("a", { type: "card", card: approval });
    await clickLate("Review this turn");
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("a", "turn"));
    await press("R", { ctrlKey: true, shiftKey: true });
    await openSurface(w, "a", "mock", 'frame source="./src/Head.tsx:12" { text "3" }');
    const changes = await screen.findByRole("button", { name: "Review changes to ./src/Head.tsx" });
    diff.mockClear();
    await act(async () => void fireEvent.click(changes));
    await waitFor(() => expect(diff).toHaveBeenCalled());
    expect(document.querySelector(".kd-window-review:not([hidden])")).not.toBeNull();
  });

  it("goes on with a past session from an empty one, and says there why it couldn't", async () => {
    const reopen = vi.fn(refused);
    const last = { sessionId: "past", title: "Old work", at: 1, result: null, end: null } as never;
    const folder = { branch: "main", uncommitted: 0, files: [], earlier: 1, last };
    await open({ sessions: two, folder }, { history: { reopen } });
    await clickLate("Continue Old work");
    await screen.findByText(/main said no/);
    reopen.mockImplementation((async () => "b") as never);
    await click("Continue Old work");
    expect(reopen).toHaveBeenLastCalledWith("past");
    expect(front()).toBe("Session b");
  });

  it("writes the handoff from the Phase done card, for the card's own session", async () => {
    const write = vi.fn(() => new Promise<never>(() => undefined));
    const done = { phase: 1, name: "Map the cart", plan: null, file: "docs/plan.md", ticked: true, tests: null };
    const phasesDone = { a: { ...done, uncommitted: 0, pull: null, tokens: null } };
    await open({ sessions: two, phasesDone }, { handoff: { write } });
    await clickLate(/^Write the handoff/);
    expect(write).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("stops the phase that a phase's end started on its own", async () => {
    let next: (step: PhaseNext) => void = () => undefined;
    const stop = vi.fn(async () => undefined);
    const handoff = { file: "/work/a/docs/handoffs/phase-1.md", phase: 1, tokens: 520, from: "p", at: 1 };
    const plan = { stop, onPhaseNext: (fn: typeof next) => ((next = fn), () => undefined) };
    await open({ sessions: [info("a"), info("b", { handoff })] }, { plan });
    await act(async () => next({ from: "a", step: "started", id: "b", message: "Phase 2" }));
    expect(front()).toBe("Session b");
    await clickLate("Stop");
    expect(stop).toHaveBeenCalledExactlyOnceWith("b");
    await says("Stopped the next phase. Its handoff stays in /work/a/docs/handoffs/phase-1.md.");
  });

  it("keeps the active session, composer focus, and typed text when another plan starts its next phase (PL14)", async () => {
    let next: (step: PhaseNext) => void = () => undefined;
    const handoff = { file: "/work/b/docs/handoffs/phase-1.md", phase: 1, tokens: 520, from: "p", at: 1 };
    const plan = { onPhaseNext: (fn: typeof next) => ((next = fn), () => undefined) };
    const w = await open({ sessions: [info("a"), info("b"), info("c", { handoff })] }, { plan });
    expect(front()).toBe("Session a");
    const box = (await screen.findByRole("textbox", { name: /^Message/ })) as HTMLTextAreaElement;
    box.focus();
    fireEvent.change(box, { target: { value: "Also check query params" } });
    expect(document.activeElement).toBe(box);

    await act(async () =>
      next({ from: "b", step: "started", id: "c", message: "Phase 2", plan: "Checkout rewrite", phase: 2 }),
    );
    expect(front()).toBe("Session a");
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("Also check query params");
    await says("Checkout rewrite started phase 2 in the background.");
    await waitFor(() => expect(w.heard).toContainEqual(["c", expect.objectContaining({ text: "Phase 2" })]));

    // Staying on the Review tab of the plan's own session also keeps Review open instead of jumping away.
    await press("R", { ctrlKey: true, shiftKey: true });
    expect(document.querySelector(".kd-window-review:not([hidden])")).toBeTruthy();
    await act(async () =>
      next({ from: "a", step: "started", id: "c", message: "Phase 3", plan: "Checkout rewrite", phase: 3 }),
    );
    expect(document.querySelector(".kd-window-review:not([hidden])")).toBeTruthy();
    await says("Checkout rewrite started phase 3 in the background.");
  });

  it("opens a surface again in a new session in the same folder", async () => {
    const start = vi.fn(async () => "b");
    const w = await open({ sessions: two }, { start });
    await openSurface(w, "a", "pick");
    await clickLate("Open in a new session");
    expect(start).toHaveBeenCalledExactlyOnceWith("/work/a");
    await waitFor(() => expect(front()).toBe("Session b"));
    await waitFor(() => expect(w.heard.at(-1)?.[1].text).toContain('surface "pick"'));
  });

  it("opens Review on the files not committed", async () => {
    const diff = vi.fn(async () => []);
    const folder = { branch: "main", uncommitted: 1, files: ["cart.ts"], earlier: 0, last: null };
    await open({ sessions: two, folder }, { review: { diff } });
    fireEvent.click(await screen.findByRole("button", { name: "Review the files not committed" }));
    await waitFor(() => expect(diff).toHaveBeenCalledWith("a", "uncommitted"));
  });

  it("goes back to the chat once a review is sent, while Claude works too, and says when main couldn't keep it", async () => {
    const hunk = { oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, section: "", lines: [] };
    const file = { path: "a.ts", status: "added" as const, binary: false, added: 1, removed: 0, blob: "1" };
    const reviewed = vi.fn((_id: string) => Promise.resolve());
    const w = await open({ sessions: two, diffs: [{ ...file, hunks: [hunk] }] }, { review: { reviewed } });
    await w.say("a", { type: "agui", chunk: { type: "RUN_STARTED", threadId: "t", runId: "r" } });
    const approve = async () => {
      await press("R", { ctrlKey: true, shiftKey: true });
      const button = await screen.findByRole<HTMLButtonElement>("button", { name: /^Approve/ });
      await waitFor(() => expect(button.disabled).toBe(false));
      await act(async () => void fireEvent.click(button));
      expect(document.querySelector(".kd-window-review:not([hidden])")).toBeNull();
      expect(await screen.findByRole("textbox", { name: /^Message/ })).toBeTruthy();
    };
    await approve();
    expect(reviewed).toHaveBeenCalledExactlyOnceWith("a");
    reviewed.mockRejectedValue(new Error("git failed"));
    await approve();
    await screen.findByText("Since my review didn't move: git failed");
  });

  it("goes back to the chat on ⌘L, with the caret in the message box", async () => {
    await open({ sessions: two });
    await press("R", { ctrlKey: true, shiftKey: true });
    const shown = () => document.querySelector(".kd-window-review:not([hidden])") !== null;
    expect(shown()).toBe(true);
    await press("l", { ctrlKey: true });
    expect(shown()).toBe(false);
    expect(document.activeElement).toBe(await screen.findByRole("textbox", { name: /^Message/ }));
  });

  it("opens the handoff it started from, to read", async () => {
    const file = "/work/a/docs/handoffs/phase-1.md";
    const handoff = { file, phase: 1, tokens: 520, from: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21", at: 1 };
    const read = vi.fn(refused);
    await open({ sessions: [info("a", { handoff }), info("b")] }, { handoff: { read } });
    fireEvent.click(await screen.findByRole("button", { name: "Open" }));
    await screen.findByText(/main said no/);
    expect(read).toHaveBeenCalledWith(file);
  });
});

describe("the palette", () => {
  it("opens a card in Needs you, also when the chip picked there hides it", async () => {
    const card = { id: "q1", kind: "approval", tool: "Bash", detail: "npm test", rule: null } as const;
    await open({ sessions: two, waiting: [{ sessionId: "b", since: 1, card }] });
    await press("0", { ctrlKey: true });
    fireEvent.click(await screen.findByRole("radio", { name: /^Questions/ }));
    expect(screen.queryByText("npm test")).toBeNull();
    await press("k", { ctrlKey: true });
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "Approve Bash" } });
    const option = await screen.findByRole("option", { name: /Approve Bash/ });
    await act(async () => void fireEvent.click(option));
    expect(await screen.findByText("npm test")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /^All/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("shows an open surface in its own session, on the stage", async () => {
    const w = await open({ sessions: two });
    for (const id of ["first", "second"]) await openSurface(w, "b", id);
    await press("k", { ctrlKey: true });
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "The first" } });
    const option = await screen.findByRole("option", { name: /The first/ });
    await act(async () => void fireEvent.click(option));
    expect(front()).toBe("Session b");
    expect((await screen.findByRole("tab", { selected: true })).textContent).toBe("The first");
  });
});

describe("panes side by side", () => {
  const split: Workspace = {
    id: "w1",
    focus: "a",
    root: {
      kind: "split",
      id: "s1",
      dir: "row",
      ratio: 0.5,
      a: { kind: "pane", id: "p1", tabs: ["a"], active: "a" },
      b: { kind: "pane", id: "p2", tabs: ["b"], active: "b" },
    },
  };

  it("tells main where a divider went, and says when it couldn't move", async () => {
    const resize = vi.fn(refused);
    await open({ sessions: two, workspaces: [split] }, { workspaces: { resize } });
    fireEvent.keyDown(await screen.findByRole("separator", { name: /Resize panes/ }), { key: "ArrowRight" });
    expect(resize).toHaveBeenCalledWith("s1", 0.55);
    await says("Couldn't move the divider: main said no");
  });

  /** The panes drawn, by the session each shows. */
  const drawn = () =>
    [...document.querySelectorAll<HTMLElement>(".kd-workspace-pane")].map((p) => p.getAttribute("aria-label"));
  /** The place of session `id`'s view, as its CSS reads it; null while it is out of sight. */
  const viewOf = (id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-session="${id}"]`);
    if (!el) throw new Error(`No view of ${id}`);
    return el.hidden ? null : ["x", "y", "w", "h"].map((k) => el.style.getPropertyValue(`--pane-${k}`)).join(" ");
  };
  /** The sessions beside the shown one, which take no keys. */
  const quiet = () =>
    [...document.querySelectorAll<HTMLElement>("[data-session][data-quiet]")].map((v) => v.dataset.session);
  const both = ["Session a pane", "Session b pane"];

  it("maximizes a pane from its button and puts the layout back as it was, with what was typed in the hidden pane", async () => {
    await open({ sessions: two, workspaces: [{ ...split, root: { ...split.root, ratio: 0.3 } as typeof split.root }] });
    await waitFor(() => expect(viewOf("b")).toBe("0.3 0 0.7 1"));
    const box = () => document.querySelector<HTMLTextAreaElement>('[data-session="a"] textarea') as HTMLTextAreaElement;
    await waitFor(() => expect(box()).not.toBeNull());
    fireEvent.change(box(), { target: { value: "half a mess" } });
    expect(quiet()).toEqual(["b"]);
    await click("Maximize the Session b pane");
    expect(quiet()).toEqual([]);
    expect(drawn()).toEqual(["Session b pane"]);
    expect([viewOf("a"), viewOf("b")]).toEqual([null, "0 0 1 1"]);
    expect(screen.queryByRole("separator", { name: /Resize panes/ })).toBeNull();
    await click("Restore the Session b pane");
    expect(drawn()).toEqual(both);
    expect([viewOf("a"), viewOf("b")]).toEqual(["0 0 0.3 1", "0.3 0 0.7 1"]);
    expect(quiet()).toEqual(["a"]);
    expect(box().value).toBe("half a mess");
  });

  const leader = async (...keys: string[]) => {
    screen.getByRole("main").focus();
    for (const key of [" ", ...keys]) await press(key);
  };

  /** Shows session b, in its pane beside a. */
  const showB = async () => {
    const tab = await screen.findByRole("tab", { name: /Session b/ });
    await act(async () => void fireEvent.click(tab));
    expect(drawn()).toEqual(both);
  };

  it("maximizes with Space w z, and restores with the same keys, Esc, or another pane shown", async () => {
    await open({ sessions: two, workspaces: [split] });
    await showB();
    await leader("w", "z");
    expect(drawn()).toEqual(["Session b pane"]);
    await leader("w", "z");
    expect(drawn()).toEqual(both);
    await leader("w", "z");
    await press("Escape");
    expect(drawn()).toEqual(both);
    await leader("w", "z");
    await leader("w", "h");
    expect(document.querySelector("[data-focused]")?.getAttribute("aria-label")).toBe("Session a pane");
    expect(drawn()).toEqual(both);
    await leader("w", "l");
    expect(drawn()).toEqual(both);
  });

  it("restores when the maximized session closes", async () => {
    const w = await open({ sessions: [...two, info("c")], workspaces: [split] });
    await showB();
    await leader("w", "z");
    await w.list([info("a"), info("c")]);
    expect(drawn()).toEqual([]);
    expect(document.querySelectorAll("[data-session]:not([hidden])")).toHaveLength(1);
  });

  const plan = {
    file: "docs/plan.md",
    path: "/work/a/docs/plan.md",
    title: null,
    phases: [{ number: 1, name: "Map the cart", done: false }],
    current: 1,
    handoffs: [],
    error: null,
  };
  const planPane = () => screen.queryByRole("region", { name: "Plan pane" });
  const covered = () => document.querySelector<HTMLElement>(".kd-window-area")?.hidden;

  it("maximizes the plan's phases over the chat with Space w f, takes focus there, and gives both back", async () => {
    await open({ sessions: two, plans: { b: plan } });
    await act(async () => void fireEvent.click(row("Session b")));
    await waitFor(() => expect(planPane()).not.toBeNull());
    await waitFor(() => expect(document.querySelector('[data-session="b"] .kd-composer-box')).not.toBeNull());
    await leader("w", "f");
    expect(covered()).toBe(true);
    expect(document.activeElement).toBe(planPane());
    await press("Escape");
    expect(covered()).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("main"));

    await click("Maximize");
    expect(covered()).toBe(true);
    // The message box's own keys bring the chat back first.
    await leader("m");
    expect(covered()).toBe(false);
    expect(document.activeElement?.tagName).toBe("TEXTAREA");

    await click("Maximize");
    await act(async () => void fireEvent.click(row("Session a")));
    expect(covered()).toBe(false);
  });

  it("asks in its chat before it archives one in the middle of a turn, with nothing over the question", async () => {
    const archive = vi.fn(async () => null);
    const coordinator = info("b", { coordinator: { mode: null, model: null } });
    const w = await open({ sessions: [info("a"), coordinator], plans: { a: plan } }, { archive });
    for (const id of ["a", "b"]) {
      await act(async () => void fireEvent.click(row(`Session ${id}`)));
      await waitFor(() => expect(screen.getAllByRole("button", { name: "Maximize" })).toHaveLength(1));
      await click("Maximize");
      await w.say(id, { type: "agui", chunk: { type: "TEXT_MESSAGE_START", messageId: "m", role: "user" } });
      await w.say(id, { type: "agui", chunk: { type: "TEXT_MESSAGE_CONTENT", messageId: "m", delta: "Go" } });
      await w.say(id, { type: "busy", busy: true });
      // From another session's row menu too.
      if (id === "a") await act(async () => void fireEvent.click(row("Session b")));
      await pickFromRow(`Session ${id}`, "Archive");
      const asks = await screen.findByRole("group", { name: "Archive while Claude works" });
      expect(front()).toBe(`Session ${id}`);
      expect(asks.closest("[hidden]")).toBeNull();
      expect(archive).not.toHaveBeenCalled();
      await click(/^Stop and archive/, asks);
      expect(archive).toHaveBeenCalledExactlyOnceWith(id);
      expect(asks.isConnected).toBe(false);
      archive.mockClear();
    }
  });

  it("gives the chat back when the maximized plan can't be drawn", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let fails = false;
    const file = () => {
      if (fails) throw new Error("the plan has no file");
      return plan.file;
    };
    const failing = Object.defineProperty({ ...plan, title: "Session b" }, "file", { get: file });
    await open({ sessions: two, plans: { b: failing } }, { viewFailed: async () => "a1b2c3" });
    await act(async () => void fireEvent.click(row("Session b")));
    await waitFor(() => expect(planPane()).not.toBeNull());
    fails = true;
    await click("Maximize");
    expect((await screen.findByRole("alert")).textContent).toContain("The plan couldn't be shown");
    expect(covered()).toBe(false);
    // Nor does its key hide the chat behind what has no Restore.
    await leader("w", "f");
    expect(covered()).toBe(false);
    await says("Nothing stands beside this chat to maximize");
    fails = false;
    await click("Show it again");
    expect(planPane()).not.toBeNull();
    await click(/^Restore/);
    expect(covered()).toBe(false);
  });

  it("restores the plan before the pane it is in on Esc, also back from the Review tab with a sheet left open there", async () => {
    await open({ sessions: two, workspaces: [split], plans: { b: plan } });
    await showB();
    await waitFor(() => expect(planPane()).not.toBeNull());
    await leader("w", "z");
    await leader("w", "f");
    await leader("r");
    await leader("r");
    expect(covered()).toBe(true);
    document.body.insertAdjacentHTML("beforeend", '<div hidden><div role="dialog"></div></div>');
    await press("Escape");
    expect(covered()).toBe(false);
    expect(drawn()).toEqual(["Session b pane"]);
    await press("Escape");
    expect(drawn()).toEqual(both);
  });

  it("says so when nothing stands beside the chat", async () => {
    await open({ sessions: two });
    await waitFor(() => expect(document.querySelector('[data-session="a"] textarea')).not.toBeNull());
    await leader("w", "f");
    await says("Nothing stands beside this chat to maximize");
  });
});

describe("a cloud session", () => {
  const csv: CloudRow = {
    ...{ id: "cloud-csv", name: "CSV export for reports", task: "Add a CSV export.\nFollow the PDF export." },
    ...{ repository: "acme/shop-web", folder: "/work/shop-web", branch: "claude/csv-export", from: "main" },
    ...{ openedAt: Date.now() - 90_000, pushed: null, pull: null, home: null },
    ...{ readAt: null, failed: null, unread: null },
  };
  /** Main's cloud sessions, which the test changes as main would. */
  function cloud(saved: CloudRow[], held: CloudWork | Error | null = null) {
    // The window has the rows, and each session's view what is for it.
    const watching = new Set<(list: CloudRow[]) => void>();
    const push = (list: CloudRow[]) => {
      for (const fn of watching) fn(list);
    };
    const show = vi.fn(async () => undefined);
    const remove = vi.fn(async (id: string) => act(async () => push(saved.filter((s) => s.id !== id))));
    const start = vi.fn(async () => {
      await act(async () => push([csv, ...saved]));
      return csv.id;
    });
    const on = (fn: (list: CloudRow[]) => void) => {
      watching.add(fn);
      fn(saved);
      return () => void watching.delete(fn);
    };
    const check = vi.fn(async () => undefined);
    const work = vi.fn(async () => {
      if (held instanceof Error) throw held;
      return held;
    });
    const pull = vi.fn(async () => undefined);
    const diff = vi.fn(async () => []);
    return { on, start, show, remove, check, work, pull, diff, push };
  }

  it("says so in its own place when its view can't be drawn, and the next one shows", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { ...csv, id: "cloud-broken", name: "Broken", task: {} as unknown as string };
    await open({ sessions: two }, { cloud: cloud([broken, csv]), viewFailed: async () => "e1" });
    await press("1", { ctrlKey: true });
    expect((await screen.findByRole("alert")).textContent).toContain("This cloud session couldn't be shown");
    expect(sidebar().textContent).toContain("Session a");
    await press("2", { ctrlKey: true });
    await screen.findByRole("region", { name: "Runs on" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("has a row of its own, which shows where it runs, the task and what GitHub has of it", async () => {
    const main = cloud([csv]);
    await open({ sessions: two }, { cloud: main });
    // Newest first, before the sessions on this computer; the first row still opens at launch.
    expect([...sidebar().querySelectorAll(".kd-session-name")].map((n) => n.textContent)).toEqual([
      "CSV export for reports",
      "Session a",
      "Session b",
    ]);
    expect(front()).toBe("Session a");
    // A minute or two: the row was made when this file was read, and a slow run gets here later.
    expect(row("CSV export for reports").textContent).toMatch(/Opened on claude\.ai · [12]m/);
    expect(row("CSV export for reports").textContent).toContain("cloud · shop-web @ csv-export");

    await press("1", { ctrlKey: true });
    expect(front()).toBe("CSV export for reports");
    const strip = await screen.findByRole("region", { name: "Runs on" });
    expect(strip.textContent).toContain("claude.aiacme/shop-web · claude/csv-export · from main");
    expect(screen.getByRole("heading", { name: "Nothing on GitHub yet." })).toBeTruthy();
    expect(screen.getByText(/^Add a CSV export\.\s+Follow the PDF export\.$/)).toBeTruthy();
    // Its chat is on claude.ai.
    expect(screen.queryByRole("textbox", { name: /^Message/ })).toBeNull();
    await click("Open on claude.ai", strip);
    expect(main.show).toHaveBeenCalledExactlyOnceWith("cloud-csv");
  });

  it("goes when its row is removed, from the view or the row's menu, and the first session shows again", async () => {
    const main = cloud([csv, { ...csv, id: "cloud-old", name: "Upgrade the linter" }]);
    await open({ sessions: two }, { cloud: main });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    // The view is loaded when a cloud row is first picked.
    await screen.findByRole("region", { name: "Runs on" });
    await click("Remove the row");
    const asks = () => screen.queryByRole("group", { name: "Remove the row" });
    expect(asks()?.textContent).toBe(
      "Stop following this session? If you sent the task, it goes on at claude.ai. MoonVane can’t follow it again.Remove the row↵Keep itEsc",
    );
    await click("Keep itEsc");
    expect(asks()).toBeNull();
    expect(main.remove).not.toHaveBeenCalled();
    await click("Remove the row");
    await click("Remove the row↵");
    expect(main.remove).toHaveBeenCalledExactlyOnceWith("cloud-csv");
    expect(front()).toBe("Session a");
    expect(screen.queryByRole("region", { name: "Runs on" })).toBeNull();
    // Its row offers claude.ai and Remove the row, and Bring home once it pushed.
    fireEvent.contextMenu(row("Upgrade the linter"), { button: 2, clientX: 30, clientY: 40 });
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Open on claude.ai", "Remove the rowCtrl⌫"]);
    await act(async () => void fireEvent.click(items[1] as HTMLElement));
    // It asks in the session's view, which that shows.
    expect(front()).toBe("Upgrade the linter");
    await clickLate("Remove the row↵");
    expect(main.remove).toHaveBeenLastCalledWith("cloud-old");
    expect(within(sidebar()).queryByText("Upgrade the linter")).toBeNull();
  });

  it("asks on ⌘⌫ too, over its Review, unless its work is merged or closed (plan CF9)", async () => {
    const at = Date.now() - 60_000;
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at, ahead: null };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said: null };
    const ended = { how: "closed" as const, at: at + 1000, into: "main" };
    const over = { ...csv, id: "cloud-over", name: "Upgrade the linter", pushed, pull: { ...pull, ended } };
    const main = cloud([{ ...csv, pushed, pull }, over]);
    await open({ sessions: two }, { cloud: main });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    const asks = () => screen.queryByRole("group", { name: "Remove the row" })?.textContent;
    for (const _ of ["once", "and once more"]) {
      await clickLate(/^Review/);
      await waitFor(() => expect(screen.queryByRole("region", { name: "Review the branch" })).not.toBeNull());
      await press("Backspace", { ctrlKey: true });
      expect(asks()).toBe(
        "Stop following this session? It goes on at claude.ai, and its branch stays on GitHub. MoonVane can’t follow it again.Remove the row↵Keep itEsc",
      );
    }
    expect(main.remove).not.toHaveBeenCalled();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
    await press("Escape");
    expect(asks()).toBeUndefined();
    vi.mocked(Date.now).mockRestore();

    // Going elsewhere is no answer, and it doesn't wait for you there.
    await press("Backspace", { ctrlKey: true });
    expect(asks()).toBeDefined();
    await act(async () => void fireEvent.click(row("Upgrade the linter")));
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(asks()).toBeUndefined();
    // Closed meanwhile, there is nothing left to follow.
    await press("Backspace", { ctrlKey: true });
    await act(async () => main.push([{ ...csv, pushed, pull: over.pull }, over]));
    expect(asks()).toBeUndefined();

    await act(async () => void fireEvent.click(row("Upgrade the linter")));
    await press("Backspace", { ctrlKey: true });
    expect(main.remove).toHaveBeenCalledExactlyOnceWith("cloud-over");
  });

  it("says what its branch has on GitHub, and since when once that is a while ago", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const ahead = { commits: 2, added: 111, removed: 9 };
    const pushed = { sha: "3f9c2a1", subject: "Export the report list as CSV", at: minutes(12), ahead };
    const quiet = { ...csv, id: "cloud-old", name: "Rebuild the search index" };
    const main = cloud([
      { ...csv, pushed, readAt: minutes(1) },
      { ...quiet, pushed: { ...pushed, at: minutes(150) } },
    ]);
    await open({ sessions: two }, { cloud: main });
    expect(row("CSV export for reports").textContent).toContain("Pushed · 2 commits · 12m");
    expect(row("Rebuild the search index").textContent).toMatch(/Pushed · no news since \d/);

    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(await screen.findByRole("heading", { name: "Export the report list as CSV" })).toBeTruthy();
    expect(screen.getByText(/^2 commits, the newest at \d/)).toBeTruthy();
    expect(
      screen.getByText(/^Read from GitHub at \d.*\. MoonVane can’t see whether it is working now\.$/),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Nothing on GitHub yet." })).toBeNull();
  });

  it("says Asks you and Done from what Claude wrote on its pull request, until a push comes after", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const ahead = { commits: 4, added: 212, removed: 20 };
    const pushed = { sha: "3f9c2a1", subject: "Export the report list as CSV", at: minutes(12), ahead };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said: null };
    const asks = { what: "asks" as const, text: "Include archived reports?", at: minutes(6) };
    const done = { what: "done" as const, text: "The list exports as CSV.", at: minutes(3) };
    const named = (id: string, name: string) => ({ ...csv, id, name, pushed });
    const main = cloud([
      { ...csv, pushed, pull: { ...pull, said: asks } },
      { ...named("cloud-done", "Upgrade the linter"), pull: { ...pull, number: 479, draft: false, said: done } },
      // It pushed after its question, so it went on.
      { ...named("cloud-on", "Translate the error texts"), pull: { ...pull, said: { ...asks, at: minutes(20) } } },
      {
        ...named("cloud-no-gh", "Rebuild the search index"),
        unread: { kind: "missing", why: "gh: command not found" },
      },
      {
        ...named("cloud-asked", "Asked before"),
        ...{ pull: { ...pull, said: asks }, unread: { kind: "failed", why: "gh: API rate limit exceeded" } },
      },
    ]);
    await open({ sessions: two }, { cloud: main });
    const asking = row("CSV export for reports");
    expect(asking.textContent).toContain("Asks you · 6m");
    expect(asking.querySelector('[data-state="waiting"]')).not.toBeNull();
    const finished = row("Upgrade the linter");
    expect(finished.textContent).toContain("Done · PR 479");
    expect(finished.textContent).toContain("+212 −20 pushed · 4 commits");
    expect(finished.querySelector('[data-state="done"]')).not.toBeNull();
    expect(row("Translate the error texts").textContent).toContain("Pushed · 4 commits · 12m");
    expect(row("Rebuild the search index").textContent).toContain("Pushed · gh is missing");

    await act(async () => void fireEvent.click(row("Rebuild the search index")));
    expect(await screen.findByRole("heading", { name: "MoonVane can’t read the pull request." })).toBeTruthy();
    expect(screen.getByText("gh: command not found")).toBeTruthy();
    expect(screen.getByText(/Install GitHub’s CLI and sign in with gh auth login\.$/)).toBeTruthy();
    expect(screen.getByText(/^So this row stops at Pushed/)).toBeTruthy();
    await click("Check again");
    expect(main.check).toHaveBeenCalledOnce();
    // One that asked before gh failed still says so.
    await act(async () => void fireEvent.click(row("Asked before")));
    expect(row("Asked before").textContent).toContain("Asks you");
    expect(screen.queryByText(/stops at Pushed/)).toBeNull();
    expect(screen.getByText("So this row shows what GitHub had when MoonVane last read it.")).toBeTruthy();
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(screen.getByText("Asks you")).toBeTruthy();
    expect(screen.getByText(/^its comment at \d/)).toBeTruthy();
  });

  it("says Merged and Closed once its pull request is, and stays Done after a push of yours (plan CF6, CF8)", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const ahead = { commits: 4, added: 212, removed: 20 };
    const pushed = { sha: "3f9c2a1", subject: "Move to flat config", at: minutes(40), ahead };
    const done = { what: "done" as const, text: "ESLint 10 is in.", at: minutes(38) };
    const asks = { what: "asks" as const, text: "Which rules?", at: minutes(38) };
    const pull = { number: 479, url: "https://github.com/acme/shop-web/pull/479", draft: false, said: done };
    const merged = { how: "merged" as const, at: new Date().setHours(9, 58), into: "release/2" };
    const early = { ...pushed, at: merged.at - 60_000 };
    const closed = { how: "closed" as const, at: minutes(10), into: "main" };
    const mine = { ...pushed, at: minutes(5), ownAt: minutes(40) };
    const named = (id: string, name: string, over: Partial<CloudRow>) => ({ ...csv, id, name, pushed, pull, ...over });
    const main = cloud([
      named("cloud-in", "Upgrade the linter", {
        ...{ pushed: early, pull: { ...pull, said: { ...done, at: early.at }, ended: merged }, readAt: minutes(1) },
      }),
      // Closed while it was a draft and asked: it waits for nobody now.
      named("cloud-out", "Round the total", { pull: { ...pull, draft: true, said: asks, ended: closed } }),
      named("cloud-mine", "Translate the texts", { pushed: mine }),
      // It went on after the merge.
      named("cloud-on", "Sort the list", {
        pushed: { ...pushed, at: minutes(2) },
        pull: { ...pull, ended: { ...closed, at: minutes(30) } },
      }),
      // So did you: that commit is in no branch but its own.
      named("cloud-more", "Sort the names", { pushed: mine, pull: { ...pull, ended: { ...closed, how: "merged" } } }),
      // It asks after its pull request was closed.
      named("cloud-again", "Start over", { pull: { ...pull, said: { ...asks, at: minutes(4) }, ended: closed } }),
      // What it asked is answered by a push of yours.
      named("cloud-told", "Rebuild the index", { pushed: mine, pull: { ...pull, said: asks } }),
    ]);
    await open({ sessions: two }, { cloud: main });
    const linter = row("Upgrade the linter");
    expect(linter.textContent).toContain("Merged · PR 479+212 −20 pushed · 4 commits");
    expect(linter.querySelector('[data-state="done"]')).not.toBeNull();
    const total = row("Round the total");
    expect(total.textContent).toContain("Closed · PR 479+212 −20 pushed · 4 commits");
    expect(total.querySelector('[data-state="idle"]')).not.toBeNull();
    expect(row("Translate the texts").textContent).toContain("Done · PR 479");
    expect(row("Sort the list").textContent).toContain("Pushed · 4 commits · 2m");
    expect(row("Rebuild the index").textContent).toContain("Pushed · 4 commits · 5m");
    expect(row("Sort the names").textContent).toContain("Done · PR 479");
    expect(row("Start over").textContent).toContain("Asks you · 4m");

    await act(async () => void fireEvent.click(linter));
    expect(await screen.findByRole("heading", { name: "ESLint 10 is in." })).toBeTruthy();
    expect(screen.getByText("Merged")).toBeTruthy();
    expect(screen.getByText(/^pull request 479, at 09:58( AM)?$/)).toBeTruthy();
    expect(screen.queryByText(/whether it is working now/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Bring home" })).toBeNull();
    expect(
      screen.getByText(
        "Review compares claude/csv-export with main. The work is in release/2, so there is nothing left to bring home.",
      ),
    ).toBeTruthy();
    // A closed one may still be worth going on with.
    await act(async () => void fireEvent.click(total));
    expect(await screen.findByText("Closed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bring home" })).toBeTruthy();
    // The strip's only: there is nothing to answer.
    expect(screen.getAllByRole("button", { name: "Open on claude.ai" })).toHaveLength(1);
    await click("Remove the row");
    expect(main.remove).toHaveBeenCalledExactlyOnceWith("cloud-out");
  });

  it("follows a session on Azure DevOps by its commits, which say that it asks you or is done (plan CA2)", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const azure = { ...csv, repository: "dev.azure.com/contoso/shop/shop-web" };
    const ahead = { commits: 3, added: 184, removed: 12 };
    const done = { what: "done" as const, text: "The list exports as CSV." };
    const asks = { what: "asks" as const, text: "Include archived reports?" };
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at: minutes(12), ahead };
    const rows = [
      { ...azure, pushed: { ...pushed, said: done }, readAt: minutes(1) },
      { ...azure, id: "cloud-asks", name: "Asks", pushed: { ...pushed, said: asks } },
      { ...azure, id: "cloud-new", name: "Texts" },
      { ...azure, id: "cloud-off", name: "Off", failed: "Authentication failed" },
    ];
    await open({ sessions: two }, { cloud: cloud(rows) });
    expect(row("CSV export for reports").textContent).toContain("Done · 3 commits");
    expect(row("Asks").textContent).toContain("Asks you");
    expect(row("Off").textContent).toContain("Can’t read Azure DevOps");

    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(await screen.findByRole("heading", { name: "The list exports as CSV." })).toBeTruthy();
    expect(screen.getByText(/^From Claude’s newest commit, pushed at \d/)).toBeTruthy();
    expect(screen.getByText(/^its commit at \d/)).toBeTruthy();
    // It has no pull request, so it offers to open one.
    expect(screen.queryByRole("button", { name: /^Open pull request/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Open a pull request…" })).toBeTruthy();
    await act(async () => void fireEvent.click(row("Texts")));
    expect(screen.getByRole("heading", { name: "Nothing on Azure DevOps yet." })).toBeTruthy();
  });

  it("names the pull request of a session on Azure DevOps, or says why it can't (plan CA3)", async () => {
    const at = Date.now() - 12 * 60_000;
    const said = { what: "done" as const, text: "The list exports as CSV." };
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at, ahead: null, said };
    const url = "https://dev.azure.com/contoso/shop/_git/shop-web/pullrequest/482";
    const azure = { ...csv, repository: "dev.azure.com/contoso/shop/shop-web", pushed };
    const unread = { kind: "failed" as const, why: "MoonVane is not signed in to Azure DevOps" };
    const ahead = { commits: 4, added: 1, removed: 0 };
    const main = cloud([
      { ...azure, pull: { number: 482, url, draft: true, said: null } },
      { ...azure, id: "cloud-out", name: "Signed out", pushed: { sha: "9a40c57", subject: "Test", at, ahead }, unread },
    ]);
    await open({ sessions: two }, { cloud: main });
    expect(row("CSV export for reports").textContent).toContain("Done · draft PR 482");
    // Its commits say what it does, so the row loses nothing.
    expect(row("Signed out").textContent).toContain("Pushed · 4 commits · 12m");
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(await screen.findByText(/^From Claude’s newest commit, pushed at \d/)).toBeTruthy();
    await click("Open pull request 482");
    expect(main.pull).toHaveBeenCalledOnce();
    await act(async () => void fireEvent.click(row("Signed out")));
    expect(screen.getByText("MoonVane is not signed in to Azure DevOps")).toBeTruthy();
    expect(screen.getByText(/your Azure DevOps sign-in, in Settings › Accounts\.$/)).toBeTruthy();
  });

  it("lists what its branch holds under Claude's last word, and opens its pull request (plan CL8)", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at: minutes(12), ahead: null };
    const said = { what: "done" as const, text: "The list exports as CSV.\n\nWith tests.", at: minutes(3) };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said };
    const files = Array.from({ length: 9 }, (_, i) => ({
      path: `src/file-${i}.ts`,
      added: i,
      removed: i === 0 ? 3 : 0,
    }));
    const commits = [
      { sha: "3f9c2a1", subject: "Add the CSV writer" },
      { sha: "9a40c57", subject: "Test the CSV export" },
    ];
    const read = { ...csv, pushed, pull, readAt: minutes(1) };
    const unread = { kind: "missing" as const, why: "gh: command not found" };
    const rows = [
      read,
      { ...read, id: "cloud-asks", name: "Asks", pull: { ...pull, said: null } },
      { ...read, id: "cloud-no-gh", name: "No gh", pull: null, unread },
    ];
    const main = cloud(rows, { files, commits });
    await open({ sessions: two }, { cloud: main });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(await screen.findByRole("heading", { name: "The list exports as CSV." })).toBeTruthy();
    expect(screen.getByText("With tests.")).toBeTruthy();
    expect(screen.getByText(/^Claude’s comment on draft pull request 482, \d/)).toBeTruthy();
    const changed = (await screen.findByRole("heading", { name: /^Changed 9 files/ })).closest("section");
    expect(changed?.querySelector("h4")?.textContent).toBe("Changed 9 files+36−3");
    expect([...(changed?.querySelectorAll("li") ?? [])].map((li) => li.textContent).slice(0, 2)).toEqual([
      "src/file-0.ts−3",
      "src/file-1.ts+1",
    ]);
    expect(changed?.textContent).toContain("and 1 more");
    const pushedList = screen.getByRole("heading", { name: "Pushed 2 commits" }).closest("section");
    expect([...(pushedList?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "✓Add the CSV writer3f9c2a1",
      "✓Test the CSV export9a40c57",
    ]);
    // Done is its last word: the view doesn't wonder whether it works now.
    expect(screen.queryByText(/MoonVane can’t see whether it is working now/)).toBeNull();
    expect(main.work).toHaveBeenCalledWith("cloud-csv");
    await click("Open pull request 482");
    expect(main.pull).toHaveBeenCalledExactlyOnceWith("cloud-csv");

    // Without a word from Claude that stands, the newest commit is the headline.
    await act(async () => void fireEvent.click(row("Asks")));
    expect(await screen.findByRole("heading", { name: "Test the CSV export" })).toBeTruthy();
    expect(screen.getByText(/^Its newest commit, pushed at \d/)).toBeTruthy();
    expect(screen.getByText(/^Read from GitHub at \d.*MoonVane can’t see whether it is working now\.$/)).toBeTruthy();

    // That the pull request can't be read stands over the lists, as board CL-no-gh has it.
    await act(async () => void fireEvent.click(row("No gh")));
    const band = await screen.findByRole("heading", { name: "MoonVane can’t read the pull request." });
    const lists = await screen.findByRole("heading", { name: /^Changed 9 files/ });
    expect(band.compareDocumentPosition(lists) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says in its session here what the cloud pushed since, while Claude isn't at work there (plan CF12)", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const worktree = "/profile/worktrees/shop-web/claude-csv-export";
    const pushed = { sha: "e27d810", subject: "Quote the header row", at: minutes(6), ahead: null };
    const home = { cwd: worktree, at: minutes(30), left: "9a40c57" };
    const since = { ...csv, pushed, home, readAt: minutes(1), lacks: ["Quote the header row"] };
    const main = cloud([since]);
    const w = await open(
      { sessions: [...two, info("c", { cwd: worktree, title: "The export here" })] },
      { cloud: main },
    );
    const title = "The cloud session pushed 1 commit after you brought it home";
    expect(row("CSV export for reports").textContent).toContain("Brought home · 1 pushed since");
    await act(async () => void fireEvent.click(row("The export here")));
    expect(await screen.findByRole("region", { name: title })).toBeTruthy();
    await w.say("c", { type: "busy", busy: true });
    await waitFor(() => expect(screen.queryByRole("region", { name: title })).toBeNull());
    await w.say("c", { type: "busy", busy: false });
    await screen.findByRole("region", { name: title });
    await click("Show the cloud session");
    expect(sidebar().querySelector('[aria-current="true"]')?.textContent).toContain("Brought home");
    // Got there: nothing more to say.
    await act(async () => main.push([{ ...since, home: { ...home, left: "e27d810" }, lacks: [] }]));
    expect(row("CSV export for reports").textContent).not.toContain("pushed since");
    await act(async () => void fireEvent.click(row("The export here")));
    expect(screen.queryByRole("region", { name: title })).toBeNull();
  });

  it("is brought home to a session on this computer, which its view then shows the way to (plan CL9)", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at: minutes(12), ahead: null };
    const said = { what: "done" as const, text: "The list exports as CSV.", at: minutes(3) };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said };
    const done = { ...csv, pushed, pull, readAt: minutes(1) };
    const main = cloud([done]);
    const worktree = "/profile/worktrees/shop-web/claude-csv-export";
    let arrive: (session: string) => void = () => undefined;
    const home = vi.fn(
      () => new Promise<{ session: string }>((resolve) => void (arrive = (session) => resolve({ session }))),
    );
    const w = await open({ sessions: two }, { cloud: { ...main, home } });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    const caption = "Review compares claude/csv-export with main. ";
    expect(
      screen.getByText(`${caption}Bring home makes a worktree on that branch and starts a session on this computer.`),
    ).toBeTruthy();
    const actions = [...document.querySelectorAll(".kd-under-actions button")].map((b) => b.textContent);
    expect(actions).toEqual(["ReviewCtrl⇧R", "Bring home", "Open pull request 482"]);
    await click("Bring home");
    // On its way: not asked for twice.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Bringing home…" }).disabled).toBe(true);
    expect(home).toHaveBeenCalledExactlyOnceWith("cloud-csv", null);
    await w.list([...two, info("c", { cwd: worktree, title: "CSV export for reports" })]);
    await act(async () => arrive("c"));
    // The session there is in front. Main tells it what the cloud session did.
    expect(sidebar().querySelector('[aria-current="true"]')?.textContent).toContain("Idle");

    // Main says where it was brought home to: the row says when, and the view shows the way there.
    const at = new Date().setHours(9, 40);
    await act(async () => main.push([{ ...done, home: { cwd: worktree, at } }]));
    const cloudRow = within(sidebar()).getAllByRole("button", { name: /^CSV export for reports/ })[0] as HTMLElement;
    // The clock is the machine's own: 09:40, or 09:40 AM.
    expect(cloudRow.textContent).toMatch(/Brought home · 09:40( AM)?cloud · shop-web @ csv-export$/);
    await act(async () => void fireEvent.click(cloudRow));
    expect(
      await screen.findByText(
        /^Review .* main\. Brought home at 09:40( AM)?: a worktree on that branch, with a session in it\.$/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bring home" })).toBeNull();
    await click("Show the local session");
    expect(sidebar().querySelector('[aria-current="true"]')?.textContent).toContain("Idle");
    expect(home).toHaveBeenCalledOnce();

    // A push from the worktree takes the row back to Pushed, and the way to its session stays.
    const later = { ...done, home: { cwd: worktree, at }, pushed: { ...pushed, at: minutes(2) } };
    await act(async () => main.push([later]));
    await act(async () => void fireEvent.click(cloudRow));
    expect(cloudRow.textContent).toMatch(/Pushed · [12]m/);
    expect(await screen.findByRole("button", { name: "Show the local session" })).toBeTruthy();

    // Its session archived, it can come home again.
    await w.list(two);
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    await click("Bring home");
    await act(async () => arrive("b"));
    expect(front()).toBe("Session b");
    expect(w.heard.filter(([, m]) => m.type === "send")).toEqual([]);
  });

  it("says why a cloud session couldn't be brought home, and can be asked again", async () => {
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at: Date.now() - 60_000, ahead: null };
    const said = { what: "done" as const, text: "The list exports as CSV.", at: Date.now() };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said };
    const home = vi.fn(async () => {
      throw new Error("Your claude/csv-export in /work/shop-web and GitHub's each have commits the other lacks.");
    });
    await open({ sessions: two }, { cloud: { ...cloud([{ ...csv, pushed, pull, from: null }]), home } });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    // Without the branch it started from there is no Review, and the caption names the branch itself.
    expect(
      await screen.findByText(
        "Bring home makes a worktree on claude/csv-export and starts a session on this computer.",
      ),
    ).toBeTruthy();
    await click("Bring home");
    await says(
      "Couldn't bring the cloud session home: Your claude/csv-export in /work/shop-web and GitHub's each have commits the other lacks.",
    );
    expect(front()).toBe("CSV export for reports");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Bring home" }).disabled).toBe(false);

    // Asked again, the old failure is no news.
    home.mockImplementationOnce(() => new Promise(() => undefined));
    await click("Bring home");
    expect(document.body.textContent).not.toContain("Couldn't bring the cloud session home");
  });

  it("asks before it brings home what isn't simply done, once (plan CF5, CF7)", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at: minutes(12), ahead: null };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said: null };
    const said = (what: "asks" | "done") => ({ ...pull, said: { what, text: "Archived ones too?", at: minutes(3) } });
    const works = { ...csv, pushed, pull, readAt: minutes(1) };
    const asking = { ...works, id: "cloud-asks", name: "Asks", pull: said("asks") };
    const main = cloud([works, asking, { ...csv, id: "cloud-new", name: "Just opened" }]);
    type Got = { session: string } | { asks: HomeAsk };
    const home = vi.fn(async (): Promise<Got> => ({ asks: { said: null, apart: null } }));
    await open({ sessions: two }, { cloud: { ...main, home } });
    // Before its first push there is nothing to bring home, in the view or in its row's menu.
    await act(async () => void fireEvent.click(row("Just opened")));
    await screen.findByRole("heading", { name: "Nothing on GitHub yet." });
    expect(screen.queryByRole("button", { name: "Bring home" })).toBeNull();

    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(await screen.findByText(/Bring home makes a worktree on that branch/)).toBeTruthy();
    await click("Bring home");
    const asks = () => screen.queryByRole("group", { name: "Bring home" });
    expect(asks()?.textContent).toBe(
      "Claude may still be at work in the cloud. Two sessions on one branch get in each other’s way, so stop it on claude.ai first.Bring home anyway↵Open on claude.aiONot nowEsc",
    );
    expect(document.activeElement).toBe(asks());
    // The question stands where the words on Bring home did.
    expect(screen.queryByText(/Bring home makes a worktree on that branch/)).toBeNull();
    await click("Open on claude.aiO");
    expect(main.show).toHaveBeenCalledExactlyOnceWith("cloud-csv");
    await click("Not nowEsc");
    expect(asks()).toBeNull();
    // Once Claude says it is done meanwhile, there is nothing left to ask.
    await click("Bring home");
    expect(asks()).not.toBeNull();
    await act(async () => main.push([{ ...works, pull: said("done") }, asking]));
    expect(asks()).toBeNull();
    await act(async () => main.push([works, asking]));
    home.mockResolvedValueOnce({ session: "b" });
    await click("Bring home anyway↵");
    expect(home).toHaveBeenLastCalledWith("cloud-csv", "go");
    expect(front()).toBe("Session b");

    // From the row's menu too, over its Review.
    await act(async () => void fireEvent.click(row("Asks")));
    await clickLate(/^Review/);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Review the branch" })).not.toBeNull());
    home.mockResolvedValueOnce({ asks: { said: "asks", apart: null } });
    fireEvent.contextMenu(row("Asks"));
    await act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: "Bring home" })));
    expect(asks()?.textContent).toBe(
      "Answer it on this computer? The session here gets the question, and it leaves Needs you. The one in the cloud goes on waiting.Bring home↵Open on claude.aiONot nowEsc",
    );
    // You can look at its Review first, whatever the window hears meanwhile.
    await clickLate(/^Review/);
    await act(async () => main.push([works, { ...asking, readAt: Date.now() }]));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Review the branch" })).not.toBeNull());
    await click(/^Back to the session/);
    expect(asks()).not.toBeNull();
    // Merged meanwhile, there is nothing left to bring home.
    const ended = { how: "merged" as const, at: minutes(1), into: "main" };
    await act(async () => main.push([works, { ...asking, pull: { ...asking.pull, ended } }]));
    expect(asks()).toBeNull();
    // Brought home, the question is the session's there: the row waits no more.
    const homeAt = { cwd: "/profile/worktrees/shop-web/claude-csv-export", at: minutes(1) };
    await act(async () => main.push([{ ...asking, home: { ...homeAt, took: asking.pull.said.at } }]));
    expect(row("Asks").textContent).toMatch(/Pushed · 12mBrought home/);
  });

  it("asks what to do when your side and GitHub's both moved on (plan CF5)", async () => {
    const at = Date.now() - 60_000;
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at, ahead: null };
    const said = { what: "done" as const, text: "The list exports as CSV.", at };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said };
    const done = { ...csv, pushed, pull, home: { cwd: "/profile/worktrees/shop-web/claude-csv-export", at } };
    type Got = { session: string } | { asks: HomeAsk };
    const home = vi.fn(async (): Promise<Got> => ({ asks: { said: "done", apart: { mine: 1, theirs: 2 } } }));
    const main = cloud([done]);
    const settings: SettingsSnapshot = {
      ...{ ...DEFAULT_SETTINGS, trustedFolders: {}, file: "", launchAtLogin: false, keyMap: DEFAULT_KEY_MAP },
      ...{ keysFile: "", claude: { model: null, defaultMode: null, rules: { allow: [], ask: [], deny: [] } } },
    };
    const onChange = (fn: (now: SettingsSnapshot) => void) => {
      fn(settings);
      return () => undefined;
    };
    await open({ sessions: two }, { cloud: { ...main, home }, settings: { onChange } });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    await clickLate("Bring home");
    const asks = () => screen.queryByRole("group", { name: "Bring home" })?.textContent;
    expect(asks()).toBe(
      "Your worktree and GitHub have both moved on. The worktree has 1 commit that GitHub lacks, and GitHub has 2 that it lacks. Both are kept.Bring home and merge↵Bring home as it isINot nowEsc",
    );
    await click("Bring home and merge↵");
    expect(home).toHaveBeenLastCalledWith("cloud-csv", "merge");
    // By its keys once you can have read it, and not while Settings covers it.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
    await pickMore("Settings");
    await screen.findByRole("button", { name: "Vim" });
    await press("i");
    expect(home).toHaveBeenCalledTimes(2);
    await press("Escape");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Vim" })).toBeNull());
    await press("i");
    expect(home).toHaveBeenLastCalledWith("cloud-csv", "as-is");
    vi.mocked(Date.now).mockRestore();

    // Not brought home before, it is your own branch of that name. It says too what else there is to know.
    await act(async () => main.push([{ ...done, home: null, pull: { ...pull, said: null } }]));
    home.mockResolvedValue({ asks: { said: null, apart: { mine: 2, theirs: 1 } } });
    await click("Bring home");
    expect(asks()).toContain(
      "Your branch and GitHub have both moved on. The branch has 2 commits that GitHub lacks, and GitHub has 1 that it lacks. Both are kept. Claude may still be at work in the cloud, so stop it on claude.ai first.",
    );
    await act(async () => main.push([{ ...done, pull: { ...pull, said: { ...said, what: "asks", at: Date.now() } } }]));
    home.mockResolvedValue({ asks: { said: "asks", apart: { mine: 0, theirs: 1 } } });
    await click("Bring home");
    expect(asks()).toContain(
      "The worktree has changes you haven’t committed, in files that GitHub has changed in 1 newer commit. Both are kept. The session here gets Claude’s question, and it leaves Needs you.",
    );
  });

  it("opens Review of its branch from its view or with ⇧⌘R, and goes back the same way (plan CL8)", async () => {
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at: Date.now() - 60_000, ahead: null };
    const main = cloud(
      [
        { ...csv, pushed },
        { ...csv, id: "cloud-new", name: "Error texts" },
      ],
      { files: [], commits: [] },
    );
    await open({ sessions: two }, { cloud: main });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    const review = () => screen.queryByRole("region", { name: "Review the branch" });
    await clickLate(/^Review/);
    await waitFor(() => expect(review()).not.toBeNull());
    expect(await screen.findByText("claude/csv-export has the same files as main.")).toBeTruthy();
    expect(main.diff).toHaveBeenCalledWith("cloud-csv");
    await press("r", { ctrlKey: true, shiftKey: true });
    expect(review()).toBeNull();
    await press("r", { ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(review()).not.toBeNull());
    await click(/^Back to the session/);
    expect(review()).toBeNull();

    // With nothing pushed there is nothing to review.
    await act(async () => void fireEvent.click(row("Error texts")));
    await screen.findByRole("heading", { name: "Nothing on GitHub yet." });
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    await press("r", { ctrlKey: true, shiftKey: true });
    expect(review()).toBeNull();
  });

  it("says why when what the branch holds can't be listed", async () => {
    const pushed = { sha: "9a40c57", subject: "Test the CSV export", at: Date.now() - 60_000, ahead: null };
    // Read since launch: before that, the clone may still get what it lacks.
    const read = { ...csv, pushed, readAt: Date.now() };
    const main = cloud([read], new Error("git diff failed in /work/shop-web: bad object 9a40c57"));
    await open({ sessions: two }, { cloud: main });
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(await screen.findByRole("heading", { name: "MoonVane can’t list what the branch holds." })).toBeTruthy();
    expect(screen.getByText("git diff failed in /work/shop-web: bad object 9a40c57")).toBeTruthy();
  });

  it("is a card in Needs you while it asks you, which counts and opens claude.ai", async () => {
    const minutes = (n: number) => Date.now() - n * 60_000;
    const pushed = { sha: "3f9c2a1", subject: "Add the CSV writer", at: minutes(12), ahead: null };
    const said = { what: "asks" as const, text: "Include archived reports?", at: minutes(6) };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said };
    const asks = { ...csv, pushed, pull };
    const main = cloud([asks]);
    await open({ sessions: two, cloud: [asks] }, { cloud: main });
    const entry = within(sidebar()).getByRole("button", { name: /^Needs you/ });
    expect(entry.textContent).toContain("Needs you1");
    await act(async () => void fireEvent.click(entry));
    await screen.findByRole("heading", { name: "Include archived reports?" });
    await click(/^Open on claude\.ai/);
    expect(main.show).toHaveBeenCalledExactlyOnceWith("cloud-csv");
  });

  it("says on the row and in the view when GitHub couldn't be read, and reads it again when asked", async () => {
    const why = "git ls-remote failed in /work/shop-web: Could not resolve host: github.com";
    const main = cloud([{ ...csv, failed: why }]);
    await open({ sessions: two }, { cloud: main });
    expect(row("CSV export for reports").textContent).toContain("Can’t read GitHub");
    await act(async () => void fireEvent.click(row("CSV export for reports")));
    expect(await screen.findByRole("heading", { name: "MoonVane can’t read the branch." })).toBeTruthy();
    expect(screen.getByText(why)).toBeTruthy();
    await click("Check again");
    expect(main.check).toHaveBeenCalledOnce();
  });

  it("shows its row once home opened claude.ai with the task", async () => {
    const main = cloud([]);
    const folderAt = async () => ({
      ...{ branch: "main", uncommitted: 0, files: [], earlier: 0, last: null },
      cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 0 } },
    });
    await open({ sessions: two }, { cloud: main, folderAt });
    await press("n", { ctrlKey: true });
    const home = await screen.findByRole("region", { name: "New session" });
    fireEvent.change(within(home).getByRole("textbox"), { target: { value: "Add a CSV export." } });
    await click(/^Where it runs/, home);
    const menu = await screen.findByRole("menu");
    // Its row is there once the folder is read.
    await within(menu).findByText("Run in cloud");
    await act(async () => void fireEvent.keyDown(menu, { key: "4" }));
    await click(/^Open on claude\.ai/, home);
    await waitFor(() => expect(main.start).toHaveBeenCalledExactlyOnceWith("/work/a", "Add a CSV export."));
    await waitFor(() => expect(front()).toBe("CSV export for reports"));
    expect(await screen.findByRole("heading", { name: "Nothing on GitHub yet." })).toBeTruthy();
  });
});

it("reads work items and discussions again as soon as the network comes back", async () => {
  const workRead = vi.fn(async () => undefined);
  const discussionsRead = vi.fn(async () => undefined);
  const offline = {
    state: "synced" as const,
    at: "2026-01-20T09:12:00Z",
    items: [],
    failures: [],
    error: "MoonVane can't reach Azure DevOps",
    signInRefused: false,
    offline: true,
    next: null,
  };
  await open(
    { sessions: two, work: offline, discussions: offline },
    { work: { readNow: workRead }, discussions: { readNow: discussionsRead } },
  );
  window.dispatchEvent(new Event("online"));
  await waitFor(() => expect(workRead).toHaveBeenCalledOnce());
  await waitFor(() => expect(discussionsRead).toHaveBeenCalledOnce());
});

it("restores focus inside DevOps when ⇧⌘D or the sidebar opens it with a page already open", async () => {
  await open({ sessions: two, work: withTask }, { items: { read: vi.fn(async () => TASK) } });
  // Go to DevOps and open the work item's page.
  await press("d", { ctrlKey: true, shiftKey: true });
  const itemRow = await screen.findByText(TASK.title);
  await act(async () => void fireEvent.click(itemRow));
  await screen.findByRole("region", { name: `#${TASK.id}` });

  // Move focus outside DevOps (to the sidebar), then press ⇧⌘D and Esc: Esc must close the page.
  const devopsEntry = screen.getByRole("button", { name: /^DevOps/ });
  act(() => devopsEntry.focus());
  expect(document.activeElement).toBe(devopsEntry);
  await press("d", { ctrlKey: true, shiftKey: true });
  expect(document.activeElement).not.toBe(devopsEntry);
  await act(async () => void fireEvent.keyDown(document.activeElement as Element, { key: "Escape" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: `#${TASK.id}` })).toBeNull());
});
