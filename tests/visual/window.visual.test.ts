import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type {
  Inbox,
  InboxPull,
  SprintCategory,
  SprintFound,
  SprintName,
  StateCategory,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { Card } from "@moonvane/core/protocol";
import { parseAndValidateSurface } from "@moonvane/dsl";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PhaseDone } from "../../src/main/plans/phase-checks.js";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import {
  cartFolder,
  cartHello,
  emailHello,
  printed,
  scrolledHello,
  yoursHello,
} from "../../src/renderer/example/cart.js";
import { clockAt, decidedInTurn, queuedSessions, windowFull } from "../../src/renderer/example/coordinator-data.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import type { PastAsk, Waiting } from "../../src/shared/cards.js";
import type { PastDecision, PastSession } from "../../src/shared/ipc.js";
import { details } from "../renderer/devops/work-item-details.js";
import { cursorOn } from "./diff-page.js";
import { drawn } from "./drawn.js";
import { brokenLabels } from "./labels.js";
import { pickMore } from "./more.js";
import { settingsStub } from "./settings-bridge.js";
import { windowReady } from "./window-ready.js";

/**
 * Opens the built main window (`npm run build`'s dist/renderer) in Chromium at 1440×900 with no session running and
 * a typed stub of main's bridge, then screenshots each of its views in Mocha and Latte to dist/screenshots and runs axe
 * over each. A view that calls the bridge in a way the stub lacks shows as a page error, which fails the check.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

const now = Date.now();
const past: PastSession[] = [
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    title: "Fix the Safari export button",
    cwd: "/Users/me/Projects/shop",
    lastModified: now - 2 * 3_600_000,
    gitBranch: "main",
    screens: 0,
    decisions: 1,
    repository: "/Users/me/Projects/shop",
  },
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a22",
    title: "Tidy the dotfiles",
    cwd: "/Users/me/dotfiles",
    lastModified: now - 30 * 3_600_000,
    gitBranch: null,
    screens: 0,
    decisions: 0,
    repository: "/Users/me/dotfiles",
  },
];

const LIMITER = `surface "rate-limit" title="Rate limiter for the export API" slot=stage {
  recommend "bucket" confidence=medium why="Exports come in bursts" cost="One Redis key per user"
  options {
    option "bucket" title="Token bucket" recommended=true pros=["Allows short bursts"] cons=["Needs a shared clock"]
    option "window" title="Fixed window" pros=["One counter"] cons=["Doubles the load at the edge"]
  }
}`;
const limiter = parseAndValidateSurface(LIMITER).surface;
if (!limiter) throw new Error("The example decision's surface doesn't parse");
const decisions: PastDecision[] = [
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    id: "rate-limit",
    topic: "Rate limiter for the export API",
    date: new Date(now).toISOString().slice(0, 10),
    at: now - 3 * 3_600_000,
    status: "active",
    picked: ["Token bucket"],
    recommendation: {
      choice: "Token bucket",
      confidence: "medium",
      why: "Exports come in bursts",
      cost: "One Redis key per user",
    },
    options: [
      { title: "Token bucket", pros: ["Allows short bursts"], cons: ["Needs a shared clock"], picked: true },
      { title: "Fixed window", pros: ["One counter"], cons: ["Doubles the load at the edge"], picked: false },
    ],
    comments: ["Fixed window: Too spiky at midnight"],
    note: "Keep the limit in config",
    dsl: LIMITER,
    surface: limiter,
    data: {},
  },
];

/** Each view, opened from the home screen with its keys, and what shows once it is open. */
const VIEWS: { name: string; keys: string[]; open: (page: Page) => Promise<void> }[] = [
  { name: "home", keys: [], open: (p) => p.locator(".kd-home h2").waitFor() },
  {
    name: "couldnt-be-shown",
    keys: [],
    open: async (p) => {
      await p.evaluate(`moonvane.history.list = () => {
        throw new TypeError("Cannot read properties of undefined (reading 'lastModified')");
      }`);
      await p.keyboard.press("Meta+y");
      await p.getByRole("button", { name: "What went wrong" }).click();
      await p.getByText(/It is in MoonVane's log/).waitFor();
    },
  },
  { name: "needs-you", keys: ["Meta+0"], open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor() },
  {
    name: "pull-requests",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: "Pull requests" }).waitFor(),
  },
  {
    name: "devops",
    keys: ["Meta+Shift+d"],
    open: (p) => p.getByRole("heading", { name: "3 in progress, 1 to start next." }).waitFor(),
  },
  {
    name: "devops-sprint",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Sprint" }).click();
      await p.getByRole("button", { name: "Saved cards for returning customers" }).waitFor();
    },
  },
  {
    name: "devops-board",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Sprint" }).click();
      await p.getByText("Board", { exact: true }).click();
      await p.getByRole("region", { name: "In review" }).waitFor();
    },
  },
  {
    name: "devops-board-move",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Sprint" }).click();
      await p.getByText("Board", { exact: true }).click();
      await p.getByRole("button", { name: "Say when a card has expired" }).focus();
      // With the mouse: the card's title covers what isn't above it.
      await p.getByRole("button", { name: /^Move/ }).click();
      await p.getByRole("menuitem", { name: "In review" }).waitFor();
    },
  },
  { name: "history", keys: ["Meta+y"], open: (p) => p.getByRole("heading", { name: "History" }).waitFor() },
  {
    name: "history-decision",
    keys: ["Meta+y"],
    open: async (p) => {
      await p.getByText(/^Decisions · /).click();
      await p.getByRole("heading", { name: "Your note" }).waitFor();
    },
  },
  {
    name: "history-nothing-found",
    keys: ["Meta+y"],
    open: async (p) => {
      await p.getByRole("searchbox").fill("nowhere to be found");
      await p.getByRole("button", { name: /^Clear the search/ }).waitFor();
    },
  },
  { name: "palette", keys: ["Meta+k"], open: (p) => p.getByRole("dialog").waitFor() },
  { name: "shortcuts", keys: ["?"], open: (p) => p.getByRole("dialog").waitFor() },
  {
    name: "leader",
    keys: ["Escape", " "],
    open: (p) => p.getByRole("dialog", { name: "Space: what comes next" }).waitFor(),
  },
  { name: "hints", keys: ["Escape", "f"], open: (p) => p.locator(".kd-hint").first().waitFor() },
  // The stub refuses light or dark, so Space t twice leaves two messages for Space e to list.
  {
    name: "messages",
    keys: ["Escape", " ", "t", " ", "t", " ", "e"],
    open: (p) => p.getByRole("dialog", { name: "Earlier messages" }).waitFor(),
  },
  {
    name: "command",
    keys: ["Escape", ":", "s", "e"],
    open: (p) => p.getByRole("listbox", { name: "Commands" }).waitFor(),
  },
];

const workItem = (id: number, type: string, state: string, category: StateCategory, hours: number): WorkItemRow => ({
  organization: "shop",
  project: "Payments",
  id,
  type,
  title: `Retry declined card payments, part ${id}`,
  state,
  category,
  sprint: "Payments\\Sprint 51",
  changed: new Date(now - hours * 3_600_000).toISOString(),
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
});

/** A sprint item or task, last changed `days` ago. */
const sprintWork = (id: number, title: string, category: SprintCategory, days: number, name: string | null) => ({
  id,
  type: "User Story",
  title,
  state: { proposed: "New", inProgress: "Active", resolved: "In review", finished: "Closed" }[category],
  category,
  assigned: name === null ? null : { name, me: name === "Sam Nord" },
  changed: new Date(now - days * 24 * 3_600_000).toISOString(),
  blocked: id === 9033,
  column: null,
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
});

const sprintName = (n: number, start: string, finish: string, when: SprintName["when"]): SprintName => ({
  id: `s${n}`,
  name: `Sprint ${n}`,
  path: `shop\\Sprint ${n}`,
  start,
  finish,
  when,
});
const inNow = sprintName(51, "2027-01-11", "2027-01-22", "current");

const sprint: SprintFound = {
  team: { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" },
  sprints: [
    sprintName(50, "2026-12-28", "2027-01-08", "past"),
    inNow,
    sprintName(52, "2027-01-25", "2027-02-05", "coming"),
  ],
  sprint: {
    ...inNow,
    days: { gone: 5, all: 10 },
    stillBefore: new Date(now - 3 * 24 * 3_600_000).toISOString().slice(0, 10),
    columns: [
      { name: "New", done: false },
      { name: "Active", done: false },
      { name: "In review", done: false },
      { name: "Closed", done: true },
    ],
    items: [
      {
        ...sprintWork(9055, "Alert on-call when the retry queue stands still", "inProgress", 6, "Anna Lind"),
        epic: null,
        tasks: [],
      },
      {
        ...sprintWork(9031, "Saved cards for returning customers", "inProgress", 0, "Sam Nord"),
        epic: null,
        tasks: [
          sprintWork(9032, "Keep the card's last four digits", "finished", 1, "Sam Nord"),
          sprintWork(9033, "Ask before a card is saved", "inProgress", 0, "Anna Lind"),
          sprintWork(9034, "Remove a saved card", "resolved", 0, "Sam Nord"),
          sprintWork(9035, "Say when a card has expired", "proposed", 2, null),
        ].map((t) => ({ ...t, column: t.state })),
      },
      {
        ...sprintWork(9001, "Upgrade to Node 22 in every pipeline", "finished", 2, "Anna Lind"),
        epic: null,
        tasks: [],
      },
    ],
  },
};

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4175, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("the main window in %s", (mode, colorScheme) => {
  it("has a screenshot of each view and no serious or critical axe issues", async () => {
    // A Mac's keys (⌘), and reduced motion so spinners hold still and every run looks the same.
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const data: BridgeData = {
      past,
      decisions: JSON.stringify(decisions),
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        items: [
          workItem(9012, "User Story", "Active", "inProgress", 2),
          workItem(9052, "Bug", "Active", "inProgress", 3),
          workItem(9106, "Task", "In review", "inProgress", 5),
          workItem(9108, "Task", "New", "proposed", 72),
          workItem(8412, "Task", "Active", "inProgress", 47 * 24),
        ],
        failures: [{ organization: "club", error: "Azure DevOps answered 503.", partial: false }],
        error: null,
        signInRefused: false,
        offline: false,
        next: null,
      },
      sprint,
      items: { 9035: details(9035, { title: "Say when a card has expired" }) },
      states: [
        { name: "New", category: "proposed" },
        { name: "Active", category: "inProgress" },
        { name: "In review", category: "resolved" },
        { name: "Closed", category: "finished" },
      ],
      sprints: [
        { kind: "sprint", name: "Sprint 52", path: "Payments\\Sprint 52" },
        { kind: "backlog", name: "Backlog", path: "Payments" },
      ],
      diffs: [],
    };
    await page.addInitScript(installBridge, data);
    const issues: string[] = [];
    const broken: string[] = [];
    for (const view of VIEWS) {
      await page.goto(url);
      await windowReady(page);
      for (const key of view.keys) await page.keyboard.press(key);
      await view.open(page);
      broken.push(...(await brokenLabels(page)).map((b) => `${view.name}: ${b}`));
      await page.screenshot({ path: resolve(shots, `window-${view.name}-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      // A string script: tests typecheck without the DOM lib's window.axe.
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      issues.push(
        ...results.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .flatMap((v) =>
            v.nodes.map((n) => `${view.name}: ${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`),
          ),
      );
    }
    await page.close();
    expect(errors).toEqual([]);
    expect(issues).toEqual([]);
    expect(broken).toEqual([]);
  }, 90_000);
});

describe("the palette's tabs", () => {
  const open = async (page: Page) => {
    await page.addInitScript(installBridge, {
      past,
      sessions: [],
      waiting: [],
      inbox: { state: "synced", at: new Date(now).toISOString(), pulls: pullList(now), failures: [], error: null },
      work: {
        state: "synced",
        at: new Date(now).toISOString(),
        items: [workItem(9012, "User Story", "Active", "inProgress", 2)],
        failures: [],
        error: null,
        signInRefused: false,
        offline: false,
        next: null,
      },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+k");
    await page.getByRole("tab", { name: "Work items" }).waitFor();
  };
  const rows = (page: Page) =>
    page.getByRole("tab").evaluateAll((tabs) => new Set(tabs.map((t) => (t as HTMLElement).offsetTop)).size);

  it.each([
    { width: 1440, mode: "mocha", rows: 2 },
    { width: 1440, mode: "latte", rows: 2 },
    { width: 520, mode: "mocha", rows: 2 },
  ] as const)("keep each name on one line in a window $width wide in $mode", async ({ width, mode, rows: most }) => {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      colorScheme: mode === "mocha" ? "dark" : "light",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await open(page);
    // Every tab there is, with Pull requests and Work items synced.
    expect(await page.getByRole("tab").allTextContents()).toEqual([
      "All",
      "Needs you",
      "Sessions",
      "Surfaces and decisions",
      "Pull requests",
      "Work items",
      "Commands",
      "Settings",
      "Features",
    ]);
    expect(await rows(page)).toBe(most);
    expect(await brokenLabels(page)).toEqual([]);
    await page.screenshot({ path: resolve(shots, `window-palette-tabs-${width}-${mode}.png`) });
    // A count on each tab makes them wider.
    await page.locator(".kd-palette-find").fill("e");
    await page.getByRole("tab", { name: /^All \d/ }).waitFor();
    expect(await brokenLabels(page)).toEqual([]);
    await page.close();
  });
});

describe("the shortcuts sheet's scope tabs", () => {
  /** How many rows the tabs take, how many lines their tallest name takes, and how far the ⇥ chip is past the keys. */
  const layout = (page: Page) =>
    page.evaluate(() => {
      const tabs = [...document.querySelectorAll<HTMLElement>(".kd-keys-scopes .kd-segment")];
      const right = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().right ?? Number.NaN;
      const lines = tabs.map((tab) => {
        const name = document.createRange();
        name.selectNodeContents(tab.lastChild ?? tab);
        return name.getClientRects().length;
      });
      return {
        rows: new Set(tabs.map((tab) => tab.offsetTop)).size,
        lines: Math.max(...lines),
        chipPastKeys: Math.round(right(".kd-keys-scopes > .kd-kbd") - right(".kd-keys-row .kd-kbd")),
      };
    });

  it.each([
    { width: 1440, rows: 1 },
    { width: 520, rows: 2 },
  ])(
    "keep each name on one line in a window $width wide, with the ⇥ chip over the keys",
    async ({ width, rows }) => {
      // Scrollbars drawn, as on the Mac: the list's own must not push the keys out of line.
      const drawn = await chromium.launch({
        ignoreDefaultArgs: ["--hide-scrollbars"],
        ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      });
      try {
        const page = await drawn.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
        await page.addInitScript(installBridge, {
          past,
          sessions: [],
          waiting: [],
          inbox: { state: "signed-out" },
          diffs: [],
        } satisfies BridgeData);
        await page.goto(url);
        await windowReady(page);
        for (const key of ["Escape", "?"]) await page.keyboard.press(key);
        const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
        await sheet.waitFor();
        // The picked tab is bolder, so wider: try each.
        for (const tab of await sheet.locator(".kd-segment").all()) {
          await tab.click();
          expect(await layout(page), (await tab.textContent()) ?? "").toEqual({ rows, lines: 1, chipPastKeys: 0 });
        }
      } finally {
        await drawn.close();
      }
    },
    60_000,
  );
});

/** The board Workspace · A's split: checkout-ui beside payment-api over webhooks, each saying one line on connecting. */
function splitData(): BridgeData {
  const said = (cwd: string, text: string) => [
    {
      type: "hello",
      context: { cwd, forkOf: null, sessionId: null },
      auth: "subscription",
      threadId: cwd,
      messages: [{ id: "m1", role: "assistant", parts: [{ type: "text", content: text }] }],
      cards: [],
      openScreens: [],
      busy: false,
      handover: null,
      stopped: false,
    },
  ];
  const pane = (id: string, s: string) => ({ kind: "pane" as const, id, tabs: [s], active: s });
  return {
    past,
    sessions: [
      { id: "1", title: "checkout-ui", cwd: "/Users/me/Projects/shop/web" },
      { id: "2", title: "payment-api", cwd: "/Users/me/Projects/shop/api" },
      { id: "3", title: "webhooks", cwd: "/Users/me/Projects/shop/hooks" },
    ].map((s) => ({ ...s, state: "running", startedAt: now - 3_600_000 })),
    said: {
      "1": said("/Users/me/Projects/shop/web", "Editing src/checkout/Summary.tsx."),
      "2": said("/Users/me/Projects/shop/api", "Added the refund endpoint. Its tests pass."),
      "3": said("/Users/me/Projects/shop/hooks", "One answer before I write the retry job."),
    },
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
    workspaces: [
      {
        id: "w1",
        root: {
          kind: "split",
          id: "s1",
          dir: "row",
          ratio: 0.5,
          a: pane("p1", "1"),
          b: { kind: "split", id: "s2", dir: "col", ratio: 0.5, a: pane("p2", "2"), b: pane("p3", "3") },
        },
        focus: "3",
      },
    ],
  };
}

describe("the work left in a session's folder", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("ends the row's path line, which gives up its room first, in %s", async (mode, colorScheme) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
    const hello = (cwd: string, more: object) => [
      {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: cwd,
        messages: [],
        cards: [],
        openScreens: [],
        busy: false,
        ...more,
      },
    ];
    const question = {
      kind: "question",
      id: "q1",
      sessionId: "1",
      questions: [
        { question: "Which page?", header: "Page", multiSelect: false, options: [{ label: "Home", description: "" }] },
      ],
    };
    const base = { state: "running", startedAt: now } as const;
    const long = "/Users/me/Projects/customers/contoso/web-shop-checkout";
    await page.addInitScript(installBridge, {
      past: [],
      sessions: [
        { ...base, id: "1", title: "Fix login redirect", cwd: "/Users/me/app", workLeft: { files: 3, commits: 0 } },
        { ...base, id: "2", title: "Export invoices", cwd: "/Users/me/shop", workLeft: { files: 5, commits: 1 } },
        {
          ...base,
          id: "3",
          title: "Tidy settings page",
          cwd: "/Users/me/moonvane",
          workLeft: { files: 3, commits: 2 },
        },
        { ...base, id: "4", title: "Update the README", cwd: "/Users/me/notes", done: true },
        { ...base, id: "5", title: "Speed up checkout", cwd: long, workLeft: { files: 128, commits: 12 } },
      ],
      said: {
        "1": hello("/Users/me/app", { cards: [question] }),
        "2": hello("/Users/me/shop", { busy: true }),
        "3": hello("/Users/me/moonvane", {}),
        "4": hello("/Users/me/notes", {}),
        "5": hello(long, {}),
      },
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    const row = (name: string) => page.locator(".kd-sidebar .kd-session", { hasText: name });
    await row("Tidy settings page").click();
    await row("Fix login redirect").getByText("Question").waitFor();
    await row("Export invoices").getByText("Working").waitFor();
    const words = (name: string) =>
      row(name)
        .getByRole("img")
        .evaluateAll((marks) => marks.map((m) => m.getAttribute("aria-label")));
    expect(await words("Fix login redirect")).toEqual(["3 files not committed"]);
    expect(await words("Export invoices")).toEqual(["5 files not committed", "1 commit not pushed"]);
    expect(await words("Update the README")).toEqual([]);
    // The long path is cut, and its counts end where the short ones' do.
    const ends = await page.locator(".kd-sidebar .kd-session-path").evaluateAll((lines) =>
      lines.flatMap((line) => {
        const last = line.querySelector(".kd-session-left:last-child")?.getBoundingClientRect();
        return last ? [line.getBoundingClientRect().right - last.right] : [];
      }),
    );
    expect(ends).toEqual([0, 0, 0, 0]);
    const where = row("Speed up checkout").locator(".kd-session-where");
    expect(await where.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await page.screenshot({ path: resolve(shots, `window-work-left-${mode}.png`) });
    await page.close();
  });
});

describe("how a done session's work was checked", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("stands on its row after Done, wrapped rather than cut, in %s", async (mode, colorScheme) => {
    // Twice the pixels, so the sidebar can be enlarged beside its board.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, deviceScaleFactor: 2 });
    const hello = (cwd: string, more: object) => [
      {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: cwd,
        messages: [],
        cards: [],
        openScreens: [],
        busy: false,
        ...more,
      },
    ];
    const question = {
      kind: "question",
      id: "q1",
      sessionId: "5",
      questions: [
        { question: "Which page?", header: "Page", multiSelect: false, options: [{ label: "Home", description: "" }] },
      ],
    };
    const done = { state: "running", startedAt: now, cwd: "/Users/me/moonvane", done: true } as const;
    await page.addInitScript(installBridge, {
      past: [],
      sessions: [
        { ...done, id: "1", title: "Earlier filters", checked: { tests: "passed", count: 212 } },
        { ...done, id: "2", title: "Sidebar counts", checked: { tests: "none" } },
        { ...done, id: "3", title: "Reply from Threads", checked: { tests: "failed" } },
        { ...done, id: "4", title: "Update the README", checked: null },
        { ...done, id: "5", title: "Payment retries", checked: { tests: "none" } },
      ],
      said: {
        "1": hello("/Users/me/moonvane", {}),
        "2": hello("/Users/me/moonvane", {}),
        "3": hello("/Users/me/moonvane", {}),
        "4": hello("/Users/me/moonvane", {}),
        "5": hello("/Users/me/moonvane", { cards: [question] }),
      },
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    const line = (name: string) =>
      page.locator(".kd-sidebar .kd-session", { hasText: name }).locator(".kd-session-status");
    await line("Payment retries").getByText("Question").waitFor();
    await page.locator(".kd-sidebar .kd-session", { hasText: "Sidebar counts" }).click();
    expect(await line("Earlier filters").textContent()).toBe("Done · tests ran after the last edit, 212 passed");
    expect(await line("Sidebar counts").textContent()).toBe("Done · no test run since the last edit");
    expect(await line("Reply from Threads").textContent()).toBe("Done · the last test run failed");
    // A session that edited nothing has nothing to check, and a question shows instead of Done.
    expect(await line("Update the README").textContent()).toBe("Done · now");
    expect(await line("Payment retries").textContent()).toBe("Question · now");
    for (const name of ["Earlier filters", "Sidebar counts", "Reply from Threads"]) {
      expect(
        await line(name).evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      ).toBe(true);
    }
    // On the selected row's ground the words step back to stay readable, and the mark keeps the colour.
    const colours = (name: string) =>
      line(name).evaluate((el) => [
        getComputedStyle(el).color,
        getComputedStyle(el.querySelector("svg") as Element).color,
      ]);
    const [words, mark] = await colours("Earlier filters");
    expect(words).toBe(mark);
    const [picked, pickedMark] = await colours("Sidebar counts");
    expect(picked).not.toBe(pickedMark);
    await page.screenshot({ path: resolve(shots, `window-checked-${mode}.png`) });
    await page.close();
  });
});

describe("what changed since you looked at a session", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "stands on its row, whole, and main hears which session is looked at, in %s",
    async (mode, colorScheme) => {
      // Twice the pixels, so the sidebar can be enlarged beside its board.
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, deviceScaleFactor: 2 });
      const hello = (cwd: string) => [
        {
          type: "hello",
          context: { cwd, forkOf: null, sessionId: null },
          auth: "subscription",
          threadId: cwd,
          messages: [],
          cards: [],
          openScreens: [],
          busy: false,
        },
      ];
      const base = { state: "running", startedAt: now, cwd: "/Users/me/moonvane" } as const;
      // The first began longest ago: the head names that time.
      const left = new Date(now).setHours(9, 53, 0, 0);
      const since = (added: number, removed: number, turns: number) => ({
        sinceLooked: { added, removed, turns, at: left + added * 1000 },
      });
      await page.addInitScript(installBridge, {
        past: [],
        sessions: [
          { ...base, id: "1", title: "Payment retries", ...since(182, 20, 4) },
          { ...base, id: "2", title: "Needs you groups", ...since(64, 12, 2) },
          { ...base, id: "3", title: "Sidebar counts", ...since(40, 3, 1) },
          { ...base, id: "4", title: "Reply from Threads", ...since(12, 0, 1) },
          { ...base, id: "5", title: "Earlier filters" },
        ],
        said: Object.fromEntries(["1", "2", "3", "4", "5"].map((id) => [id, hello("/Users/me/moonvane")])),
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
      } satisfies BridgeData);
      await page.goto(url);
      await windowReady(page);
      const row = (name: string) => page.locator(".kd-sidebar .kd-session", { hasText: name });
      const line = (name: string) => row(name).locator(".kd-session-since");
      await row("Payment retries").click();
      expect(await line("Payment retries").textContent()).toBe("+182 −20 since you looked · 4 turns");
      expect(await line("Reply from Threads").textContent()).toBe("+12 −0 since you looked · 1 turn");
      expect(await line("Earlier filters").count()).toBe(0);
      for (const name of ["Payment retries", "Needs you groups", "Sidebar counts", "Reply from Threads"]) {
        expect(await line(name).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      const looked = () => page.evaluate(() => (window as unknown as { looked: (string | null)[] }).looked.at(-1));
      expect(await looked()).toBe("1");
      await row("Sidebar counts").click();
      await expect.poll(looked).toBe("3");
      // Needs you is no session to look at.
      await page.locator(".kd-sidebar").getByText("Needs you", { exact: true }).click();
      await expect.poll(looked).toBeNull();
      await row("Payment retries").click();
      await expect.poll(looked).toBe("1");
      // The head counts the rows with a line, and stands whole under the heading in the sidebar's 240px.
      const head = page.locator(".kd-sidebar-head");
      const time = await page.evaluate(
        (at) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        left + 12_000,
      );
      expect(await head.locator("p").textContent()).toBe(`4 moved since ${time}`);
      expect(await head.locator("p").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const diff = page.locator(".kd-sidebar").getByRole("button", { name: /^Diff since I looked/ });
      expect(await diff.count()).toBe(1);
      const box = (el: Locator) => el.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
      const [under, words] = [await box(diff), await box(line("Payment retries"))];
      // Under the row's words, in their column, and inside the sidebar.
      expect(under.top).toBeGreaterThanOrEqual(words.bottom);
      expect(under.left).toBe(words.left);
      expect(under.right).toBeLessThanOrEqual((await box(page.locator(".kd-sidebar"))).right);
      await page.screenshot({ path: resolve(shots, `window-since-looked-${mode}.png`) });
      // The rail of a narrow window has rings only.
      await page.setViewportSize({ width: 900, height: 900 });
      await expect.poll(() => diff.isVisible()).toBe(false);
      await page.setViewportSize({ width: 1440, height: 900 });
      await diff.click();
      await expect
        .poll(() => page.getByRole("button", { name: "Since I looked", exact: true }).getAttribute("aria-pressed"))
        .toBe("true");
      await page.close();
    },
  );
});

describe("sessions whose work would conflict", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("say so on their rows, each line whole beside its mark, in %s", async (mode, colorScheme) => {
    // Twice the pixels, so the sidebar can be enlarged beside its board.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, deviceScaleFactor: 2 });
    const hello = (cwd: string) => [
      {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: cwd,
        messages: [],
        cards: [],
        openScreens: [],
        busy: false,
      },
    ];
    const base = { state: "running", startedAt: now } as const;
    const folder = (name: string) => `/Users/me/worktrees/${name}`;
    const files = ["src/renderer/needs-you/needs-you.ts"];
    await page.addInitScript(installBridge, {
      past: [],
      sessions: [
        {
          ...base,
          id: "1",
          cwd: folder("sidebar-counts"),
          title: "Sidebar counts",
          wouldConflict: [{ session: "2", files }],
        },
        {
          ...base,
          id: "2",
          cwd: folder("needs-you-groups"),
          title: "Needs you groups",
          wouldConflict: [{ session: "1", files: [...files, "README.md", "src/a.ts"] }],
        },
        {
          ...base,
          id: "3",
          cwd: "/Users/me/moonvane",
          title: "Payment retries",
          wouldConflict: [{ branch: "main", pull: 214, files: ["README.md"] }],
        },
        { ...base, id: "4", cwd: folder("earlier-filters"), title: "Earlier filters" },
      ],
      said: Object.fromEntries(
        ["sidebar-counts", "needs-you-groups", "earlier-filters"]
          .map((name, i) => [String(i === 2 ? 4 : i + 1), hello(folder(name))])
          .concat([["3", hello("/Users/me/moonvane")]]),
      ),
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    const named = (name: string) => ({
      has: page.locator(".kd-session-name", { hasText: new RegExp(`^${name}`) }),
    });
    const row = (name: string) => page.locator(".kd-sidebar .kd-session", named(name));
    const workspace = (name: string) => page.locator(".kd-sidebar .kd-workspace", named(name));
    const line = (name: string) => workspace(name).locator(".kd-workspace-under .kd-session-clash");
    const words = (name: string) => row(name).locator(".kd-session-clash");
    await row("Sidebar counts").click();
    expect(await line("Sidebar counts").textContent()).toBe("Would conflict with Needs you groups · needs-you.ts");
    expect(await line("Needs you groups").textContent()).toBe(
      "Would conflict with Sidebar counts · needs-you.ts and 2 more",
    );
    expect(await line("Payment retries").textContent()).toBe("Would conflict with main since PR 214 · README.md");
    expect(await line("Earlier filters").count()).toBe(0);
    for (const name of ["Sidebar counts", "Needs you groups", "Payment retries"]) {
      const fits = (el: Element) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
      expect(await line(name).evaluate(fits)).toBe(true);
      // The words wrap beside the mark, in the row's words' column.
      const mark = await line(name).locator("svg").boundingBox();
      const words = await line(name).boundingBox();
      expect(mark?.x).toBe(words?.x);
      expect(words?.height).toBeGreaterThan((mark?.height ?? 0) * 1.5);
    }
    // The row holds the same words for the rail, out of sight and out of the tree here.
    expect(await words("Needs you groups").isVisible()).toBe(false);
    await page.screenshot({ path: resolve(shots, `window-would-conflict-${mode}.png`) });
    // On the rail nothing stands under a row: the row keeps its rule and its height, and says the line itself.
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(() => line("Needs you groups").isVisible()).toBe(false);
    expect(await words("Needs you groups").textContent()).toBe(
      "Would conflict with Sidebar counts · needs-you.ts and 2 more",
    );
    const box = (name: string) => row(name).evaluate((el) => [el.clientHeight, getComputedStyle(el).borderBottomWidth]);
    expect(await box("Needs you groups")).toEqual(await box("Earlier filters"));
    await page.setViewportSize({ width: 1440, height: 900 });
    // Picking a line opens that session's Review on the branch's changes.
    await line("Needs you groups").click();
    expect(await row("Needs you groups").getAttribute("aria-current")).toBe("true");
    await expect
      .poll(() => page.getByRole("button", { name: "Branch vs main", exact: true }).getAttribute("aria-pressed"))
      .toBe("true");
    await page.close();
  });
});

describe("a workspace laid out in panes", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "draws each pane's view inside its frame in %s, with no serious or critical axe issues",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, splitData());
      await page.goto(url);
      await windowReady(page);
      // The split's row, once main's workspaces have come: before them, each session has a row of its own.
      await page.getByRole("button", { name: /webhooks \+2/ }).waitFor();
      await page.keyboard.press("Meta+1");
      await page.getByRole("region", { name: "webhooks pane" }).waitFor();
      await page.getByText("One answer before I write the retry job.").waitFor();
      const focusedIn = () =>
        page.evaluate(() => document.activeElement?.closest<HTMLElement>("[data-session]")?.dataset.session);
      // Opening a session leaves its message box alone; a click in the box of a quiet pane shows that one and types.
      expect(await focusedIn()).toBeUndefined();
      await page.locator("[data-session='2'] textarea.kd-composer-box").click();
      await page.locator(".kd-workspace-pane[data-focused][aria-label='payment-api pane']").waitFor();
      expect(await focusedIn()).toBe("2");
      await page.keyboard.press("Meta+1");
      await page.locator(".kd-workspace-pane[data-focused][aria-label='webhooks pane']").waitFor();
      // Each view lies in its frame, under the tab strip, and only the shown session's takes keys.
      const fits = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".kd-workspace-pane")].map((frame) => {
          const f = frame.getBoundingClientRect();
          const tabs = (frame.querySelector(".kd-workspace-tabs") as HTMLElement).getBoundingClientRect();
          const inside = [...document.querySelectorAll<HTMLElement>("[data-session]")].filter((v) => {
            const r = v.getBoundingClientRect();
            return !v.hidden && r.left >= f.left && r.right <= f.right && r.top >= tabs.bottom && r.bottom <= f.bottom;
          });
          return [frame.getAttribute("aria-label"), inside.map((v) => v.hasAttribute("data-quiet"))];
        }),
      );
      expect(fits).toEqual([
        ["checkout-ui pane", [true]],
        ["payment-api pane", [true]],
        ["webhooks pane", [false]],
      ]);
      await page.screenshot({ path: resolve(shots, `window-panes-${mode}.png`) });
      // A tab shows its session: its pane takes the outline and the keys.
      await page.getByRole("tab", { name: "payment-api" }).click();
      await page.locator(".kd-workspace-pane[data-focused][aria-label='payment-api pane']").waitFor();
      expect(await focusedIn()).toBeUndefined();
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")}`));
      await page.close();
      expect(errors).toEqual([]);
      expect(issues).toEqual([]);
    },
    60_000,
  );

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "opens Space w's pane keys and moves a session to a side of the layout in %s, with no serious or critical axe issues",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const data = splitData();
      const pane = (id: string, s: string) => ({ kind: "pane" as const, id, tabs: [s], active: s });
      // Webhooks along the whole right, as main lays it out after Space w L.
      const moved = {
        id: "w1",
        root: {
          kind: "split" as const,
          id: "s3",
          dir: "row" as const,
          ratio: 0.65,
          a: {
            kind: "split" as const,
            id: "s1",
            dir: "row" as const,
            ratio: 0.5,
            a: pane("p1", "1"),
            b: pane("p2", "2"),
          },
          b: pane("p4", "3"),
        },
        focus: "3",
      };
      await page.addInitScript(installBridge, { ...data, moved: [moved] });
      await page.goto(url);
      await windowReady(page);
      await page.getByRole("button", { name: /webhooks \+2/ }).waitFor();
      await page.keyboard.press("Meta+1");
      await page.getByRole("region", { name: "webhooks pane" }).waitFor();
      await page.keyboard.press("Escape");
      await page.keyboard.press(" ");
      await page.keyboard.press("w");
      const panel = page.getByRole("dialog", { name: "Space w: Panes" });
      await panel.waitFor();
      await page.screenshot({ path: resolve(shots, `window-pane-keys-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")}`));
      await page.keyboard.press("Shift+L");
      await panel.waitFor({ state: "detached" });
      // The webhooks pane now runs the whole height at the right, the other two beside it.
      await page.waitForFunction(() => document.querySelectorAll(".kd-workspace-divider").length === 2);
      const order = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".kd-workspace-pane")]
          .map((p) => ({ name: p.getAttribute("aria-label"), box: p.getBoundingClientRect() }))
          .sort((a, b) => a.box.left - b.box.left)
          .map((p) => [p.name, Math.round(p.box.height)]),
      );
      const moves = await page.evaluate("window.moves");
      await page.screenshot({ path: resolve(shots, `window-pane-moved-${mode}.png`) });
      await page.close();
      expect(moves).toEqual([["3", { row: "w1", side: "right" }]]);
      expect(order.map(([name]) => name)).toEqual(["checkout-ui pane", "payment-api pane", "webhooks pane"]);
      expect(new Set(order.map(([, height]) => height)).size).toBe(1);
      expect(errors).toEqual([]);
      expect(issues).toEqual([]);
    },
    60_000,
  );
});

describe("the title bar in a narrow window", () => {
  it("keeps the session's name whole: the search gives way first, then the folder", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 800 }, reducedMotion: "reduce" });
    const data: BridgeData = {
      ...splitData(),
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/shop-web", state: "running", startedAt: Date.now() },
      ],
      waiting: [
        {
          sessionId: "1",
          card: { id: "c1", kind: "approval", tool: "Bash", detail: "npm test", rule: null },
          since: Date.now(),
        },
      ],
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("ControlOrMeta+1");
    const width = (selector: string) => page.locator(selector).evaluate((el) => el.getBoundingClientRect().width);
    const [name, folder] = [await width(".kd-crumb-title"), await width(".kd-crumb-place")];
    expect(await width(".kd-titlebar-search")).toBe(320);
    for (const w of [960, 900, 640]) {
      await page.setViewportSize({ width: w, height: 800 });
      await expect.poll(() => width(".kd-crumb-title")).toBe(name);
      expect(await width(".kd-titlebar-search")).toBeLessThan(320);
      if (w > 640) expect(await width(".kd-crumb-place")).toBe(folder);
      else expect(await width(".kd-crumb-place")).toBeLessThan(folder);
      // Nothing runs into what stands beside it.
      const edges = await page.evaluate(() =>
        [".kd-crumb > :last-child", ".kd-titlebar-search", ".kd-titlebar-end"].map((s) => {
          const { left, right } = document.querySelector(s)?.getBoundingClientRect() ?? new DOMRect();
          return { left, right };
        }),
      );
      expect(edges[1]?.left).toBeGreaterThanOrEqual(edges[0]?.right ?? Number.NaN);
      expect(edges[2]?.left).toBeGreaterThanOrEqual(edges[1]?.right ?? Number.NaN);
      expect(edges[2]?.right).toBeLessThanOrEqual(w);
    }
    await page.close();
  }, 60_000);
});

describe("the sidebar's divider", () => {
  it("drags the sidebar wider, keeps it after a reload, and leaves the view its room in a narrow window", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.addInitScript(installBridge, splitData());
    await page.goto(url);
    await windowReady(page);
    const divider = page.getByRole("separator", { name: /Resize sidebar/ });
    const widths = () =>
      page.evaluate(() =>
        [".kd-sidebar", ".kd-window-main"].map((s) => document.querySelector(s)?.getBoundingClientRect().width),
      );
    expect(await widths()).toEqual([240, 1200]);
    await page.mouse.move(240, 450);
    await page.mouse.down();
    await page.mouse.move(340, 450, { steps: 4 });
    await page.screenshot({ path: resolve(shots, "window-sidebar-wide.png") });
    await page.mouse.up();
    expect(await widths()).toEqual([340, 1100]);
    await page.reload();
    await windowReady(page);
    expect(await widths()).toEqual([340, 1100]);
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect.poll(widths).toEqual([280, 720]);
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(widths).toEqual([52, 848]);
    expect(await divider.isVisible()).toBe(false);
    await page.setViewportSize({ width: 1440, height: 900 });
    await divider.dblclick();
    expect(await widths()).toEqual([240, 1200]);
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);

  it("snaps to the rail by its edge or ⇧⌘B, keeps it after a reload, and gives the view the space", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    await page.addInitScript(installBridge, splitData());
    await page.goto(url);
    await windowReady(page);
    const widths = () =>
      page.evaluate(() =>
        [".kd-sidebar", ".kd-window-main"].map((s) => document.querySelector(s)?.getBoundingClientRect().width),
      );
    const drag = async (from: number, to: number) => {
      await page.mouse.move(from, 450);
      await page.mouse.down();
      await page.mouse.move(to, 450, { steps: 4 });
      await page.mouse.up();
    };
    await drag(240, 300);
    await drag(300, 60);
    await expect.poll(widths).toEqual([52, 1228]);
    await page.reload();
    await windowReady(page);
    await expect.poll(widths).toEqual([52, 1228]);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({
        path: resolve(shots, `window-rail-1280-${colorScheme === "dark" ? "mocha" : "latte"}.png`),
      });
    }
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await expect.poll(widths).toEqual([300, 980]);
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await drag(52, 260);
    await expect.poll(widths).toEqual([260, 1020]);
    await page.close();
  }, 60_000);

  it("keeps what you read at the chat's top when the sidebar folds and unfolds", async () => {
    const page = await browser.newPage({ viewport: { width: 960, height: 500 }, reducedMotion: "reduce" });
    const now = Date.now();
    const data: BridgeData = {
      sessions: [{ id: "1", title: "checkout", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
      past: [],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [scrolledHello(now, false)] },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    const log = page.locator(".kd-chat:visible");
    const marked = log.getByText("Every line is rounded down first.");
    await marked.waitFor();
    /** How far the marked line is under the log's top. */
    const place = async () => ((await marked.boundingBox())?.y ?? 0) - ((await log.boundingBox())?.y ?? 0);
    const chatWidth = () => log.evaluate((el) => el.clientWidth);
    const by = (await place()) + 8;
    await log.evaluate((el, by) => el.scrollBy(0, by), by);
    await expect.poll(place).toBeCloseTo(-8, 0);
    const narrow = await chatWidth();
    const scrolled = await log.evaluate((el) => el.scrollTop);
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await expect.poll(chatWidth).toBeGreaterThan(narrow);
    await expect.poll(async () => Math.abs((await place()) + 8)).toBeLessThan(5);
    // The lines over it wrapped anew, so staying at the top took a scroll.
    expect(await log.evaluate((el) => el.scrollTop)).toBeLessThan(scrolled);
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await expect.poll(chatWidth).toBe(narrow);
    await expect.poll(async () => Math.abs((await place()) + 8)).toBeLessThan(5);
    // A drag changes the width in frame after frame, each with a scroll of its own.
    await page.setViewportSize({ width: 1120, height: 500 });
    await page.mouse.move(240, 250);
    await page.mouse.down();
    for (let x = 240; x <= 400; x += 8) {
      await page.mouse.move(x, 250);
      await page.evaluate(() => new Promise((next) => requestAnimationFrame(next)));
    }
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await place()) + 8)).toBeLessThan(5);
    await page.close();
  }, 60_000);
});

describe("dragging a session", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "drops a tab on a pane's side and a slide-out member on its own row in %s, with no serious or critical axe issues",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, splitData());
      await page.goto(url);
      await windowReady(page);
      await page.getByRole("button", { name: /webhooks \+2/ }).waitFor();
      await page.keyboard.press("Meta+1");
      const target = page.getByRole("region", { name: "payment-api pane" });
      await target.waitFor();
      const box = async (l: ReturnType<Page["locator"]>) => {
        const b = await l.boundingBox();
        if (!b) throw new Error("Nothing to drag to");
        return b;
      };
      const moves = () => page.evaluate(() => (window as unknown as { moves: unknown[] }).moves);
      const issues: string[] = [];
      const check = async (name: string) => {
        await page.screenshot({ path: resolve(shots, `window-drag-${name}-${mode}.png`) });
        await page.addScriptTag({ content: axe.source });
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        issues.push(
          ...results.violations
            .filter((v) => v.impact === "serious" || v.impact === "critical")
            .flatMap((v) => v.nodes.map((n) => `${name}: ${v.id} (${v.impact}): ${n.target.join(" ")}`)),
        );
      };
      // A tab over the right edge of another pane: the right half shows it would split there.
      const tab = await box(page.getByRole("tab", { name: "checkout-ui" }));
      await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2);
      await page.mouse.down();
      const pane = await box(target);
      await page.mouse.move(pane.x + pane.width - 20, pane.y + pane.height / 2, { steps: 8 });
      await page.locator(".kd-workspace-zone[data-zone='right']").getByText("Split right").waitFor();
      await check("pane");
      await page.mouse.up();
      expect(await moves()).toEqual([["1", { pane: "p2", zone: "right" }]]);
      await page.locator(".kd-workspace-drop").first().waitFor({ state: "detached" });
      // A member of the row's slide-out, onto "Drop here for its own row".
      await page.getByRole("button", { name: /webhooks \+2/ }).hover();
      const member = await box(page.locator(".kd-workspace-member", { hasText: "payment-api" }));
      await page.mouse.move(member.x + member.width / 2, member.y + member.height / 2);
      await page.mouse.down();
      await page.mouse.move(member.x + member.width / 2 + 20, member.y + member.height / 2 + 20, { steps: 4 });
      const own = page.getByText("Drop here for its own row");
      const spot = await box(own);
      await page.mouse.move(spot.x + spot.width / 2, spot.y + spot.height / 2, { steps: 8 });
      await page.locator(".kd-sidebar-own[data-over]").waitFor();
      await check("own");
      await page.mouse.up();
      expect(await moves()).toEqual([
        ["1", { pane: "p2", zone: "right" }],
        ["2", "own"],
      ]);
      await page.close();
      expect(errors).toEqual([]);
      expect(issues).toEqual([]);
    },
    60_000,
  );
});

describe("the session of your own pull request", () => {
  const yours: InboxPull = {
    organization: "contoso",
    project: "web",
    projectId: "p-web",
    repository: "web-shop",
    repositoryId: "r-web-shop",
    id: 1507,
    title: "Show retry status on the admin page",
    author: { id: "me", name: "Alex L." },
    created: new Date(now - 7_200_000).toISOString(),
    draft: false,
    source: "feature/admin-col",
    target: "main",
    head: "abc123".padEnd(40, "0"),
    conflicts: false,
    reviewers: [{ id: "jonas", name: "Jonas B.", vote: -5, required: true }],
    stats: { files: 2, added: 2, removed: 0 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
    url: "https://dev.azure.com/contoso/web/_git/web-shop/pullrequest/1507",
    me: "me",
    askedAs: null,
    group: "yours",
    firstRead: null,
    toWorkThrough: 2,
  };
  const thread = (id: number, line: number, text: string) => ({
    id,
    status: "active" as const,
    path: "src/admin/AdminTable.tsx",
    line,
    removed: false,
    iteration: null,
    comments: [{ id: 1, author: "Jonas B.", text, published: new Date(now - 3_600_000).toISOString() }],
  });
  const cwd = "/Users/me/pull-clones/contoso/r-web-shop-fix-1507";
  const { organization, repositoryId, repository, source, id, title } = yours;

  it.each(["dark", "light"] as const)(
    "shows your pull request over its chat, and sends a fix to it (%s)",
    async (mode) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: mode });
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await page.addInitScript(installBridge, {
        past: [],
        sessions: [{ id: "1", cwd: "/Users/me/Projects/shop", state: "running", startedAt: now }],
        waiting: [],
        inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [yours], failures: [], error: null },
        diffs: [],
        pullDiffs: [
          {
            path: "src/admin/AdminTable.tsx",
            status: "modified",
            binary: false,
            added: 1,
            removed: 0,
            blob: "admin",
            hunks: [
              {
                oldStart: 48,
                oldLines: 0,
                newStart: 48,
                newLines: 1,
                section: "",
                lines: [{ kind: "add", new: 48, text: "const width = 96;" }],
              },
            ],
          },
        ],
        threads: [thread(1, 48, "Amount gets clipped at 1280px."), thread(2, 12, "Could support roles see this?")],
        own: {
          id: "2",
          cwd,
          state: "running",
          startedAt: now,
          own: { organization, repositoryId, repository, source, id, title },
          sinceLooked: { added: 12, removed: 3, turns: 1, at: now },
        },
        said: {
          "2": [
            {
              type: "hello",
              context: { cwd, forkOf: null, sessionId: null },
              auth: "subscription",
              threadId: "own",
              messages: [],
            },
          ],
        },
      } satisfies BridgeData);
      await page.goto(url);
      await page.locator(".kd-sidebar .kd-session").first().waitFor();
      await page.locator(".kd-sidebar-entry", { hasText: "Pull requests" }).click();
      const author = page.getByRole("region", { name: "Your PR !1507" });
      const rows = page.locator(".kd-sidebar .kd-session");
      await page.getByRole("button", { name: /^Work through comments/ }).click();
      await author.getByText("Amount gets clipped at 1280px.").waitFor();
      expect(await rows.count()).toBe(2);
      const row = rows.filter({ hasText: "!1507" });
      expect(await row.getAttribute("aria-current")).toBe("true");
      expect(await row.locator(".kd-session-path").textContent()).toBe("web-shop @ feature/admin-col");
      await page.screenshot({ path: resolve(shots, `own-pull-${mode}.png`) });

      // Esc goes back to its row in the inbox, and opening it again shows the same session.
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: /^Work through comments/ }).click();
      await author
        .getByRole("button", { name: /^Fix in a session/ })
        .first()
        .click();
      await author.waitFor({ state: "detached" });
      expect(await rows.count()).toBe(2);
      await page.waitForFunction(() => {
        const heard = (window as unknown as { heard: [string, { type: string }][] }).heard;
        return heard.some(([to, msg]) => to === "2" && JSON.stringify(msg).includes("Amount gets clipped at 1280px."));
      });
      await page.getByRole("button", { name: "Pull request", exact: true }).waitFor();
      await page.screenshot({ path: resolve(shots, `own-pull-chat-${mode}.png`) });
      await page.getByRole("button", { name: "Pull request", exact: true }).click();
      await author.waitFor();
      // Another session and back: the chat is what a session's row opens.
      await rows.first().click();
      await row.click();
      await page.getByRole("button", { name: "Pull request", exact: true }).waitFor();
      expect(await author.count()).toBe(0);
      // Read as a reviewer would, it asks the same session (⌘L).
      await page.locator(".kd-sidebar-entry", { hasText: "Pull requests" }).click();
      await page.getByRole("button", { name: /^Start review/ }).click();
      const review = page.getByRole("region", { name: "Review !1507", exact: true });
      await review.getByRole("tab", { name: /^Files/ }).click();
      await review.getByRole("article").first().waitFor();
      expect(await rows.count()).toBe(2);
      await review.focus();
      await page.keyboard.press("ControlOrMeta+l");
      await page.keyboard.type("Why is the amount cut?");
      await page.screenshot({ path: resolve(shots, `own-pull-review-${mode}.png`) });
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => {
        const heard = (window as unknown as { heard: [string, { type: string }][] }).heard;
        return heard.some(([to, msg]) => to === "2" && JSON.stringify(msg).includes("Why is the amount cut?"));
      });
      // To the session's chat and back: the review is as it was left, with what was being typed.
      await page.keyboard.type("And on a phone");
      await page.locator(".kd-crumb-back").click();
      await review.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Pull request", exact: true }).click();
      await review.waitFor();
      expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe(
        "And on a phone",
      );
      // Diff since I looked on its row opens the session's Review tab, from under the pull request.
      await page
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^Diff since I looked/ })
        .click();
      await review.waitFor({ state: "hidden" });
      await expect
        .poll(() => page.getByRole("button", { name: "Since I looked", exact: true }).getAttribute("aria-pressed"))
        .toBe("true");
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );

  it.each(["dark", "light"] as const)(
    "needs you for a reviewer's comment, and says what an ended one never pushed (%s)",
    async (mode) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: mode });
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      const about = { organization, repositoryId, repository, source, id, title };
      const over = { ...about, id: 1490, title: "Sort the orders by date", source: "feature/sort" };
      const base = { cwd, state: "running" as const, startedAt: now };
      const hello = (session: string) => ({
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: session,
        messages: [],
      });
      await page.addInitScript(
        installBridge,
        withEntries({
          past: [],
          sessions: [
            { ...base, id: "1", cwd: "/Users/me/Projects/shop" },
            { ...base, id: "2", own: about },
            { ...base, id: "3", own: over, ended: "completed", unpushed: { commits: 2, files: 0 } },
          ],
          own: { ...base, id: "2", own: about },
          waiting: [],
          inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [yours], failures: [], error: null },
          comments: [
            {
              ...{ organization, repositoryId, pull: id, title, thread: 2, comment: 1, author: "Jonas B." },
              ...{ text: "Could support roles see this?", path: "src/admin/AdminTable.tsx", line: 12 },
              published: new Date(now).toISOString(),
            },
          ],
          diffs: [],
          threads: [thread(1, 48, "Amount gets clipped at 1280px."), thread(2, 12, "Could support roles see this?")],
          said: { "1": [hello("1")], "2": [hello("2")], "3": [hello("3")] },
        }),
      );
      await page.goto(url);
      const row = (name: string) => page.locator(".kd-sidebar .kd-session", { hasText: name });
      await row("!1507").getByText("Needs you · 1 new comment").waitFor();
      await row("!1490").getByText("Completed · 2 commits not pushed").waitFor();
      await row("!1507").click();
      const author = page.getByRole("region", { name: "Your PR !1507" });
      const current = author.locator('[aria-current="true"]');
      await current.getByText("Could support roles see this?").waitFor();
      // Picked again after you moved on, it is back on the comment.
      await author.focus();
      await page.keyboard.press("k");
      await current.getByText("Amount gets clipped at 1280px.").waitFor();
      await row("!1507").click();
      await current.getByText("Could support roles see this?").waitFor();
      // A review you left for the chat comes back as it was, not the author view.
      await page.locator(".kd-sidebar-entry", { hasText: "Pull requests" }).click();
      await page.getByRole("button", { name: /^Start review/ }).click();
      const review = page.getByRole("region", { name: "Review !1507", exact: true });
      await review.waitFor();
      await review.focus();
      await page.keyboard.press("ControlOrMeta+l");
      await page.keyboard.type("And on a phone");
      await page.locator(".kd-crumb-back").click();
      await review.waitFor({ state: "hidden" });
      await row("!1507").click();
      await review.waitFor();
      expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe(
        "And on a phone",
      );
      await row("!1490").click();
      await page.getByRole("button", { name: "Pull request", exact: true }).click();
      await page.getByText(/^Its session: 2 commits not pushed/).waitFor();
      await page.screenshot({ path: resolve(shots, `own-pull-ended-${mode}.png`) });
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );
});

describe("a review session", () => {
  // ⌘ is the shortcut key, as on a Mac.
  const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const waiting: InboxPull = {
    organization: "contoso",
    project: "web",
    projectId: "p-web",
    repository: "web-shop",
    repositoryId: "r-web-shop",
    id: 1482,
    title: "Checkout: retry failed card payments",
    author: { id: "anna", name: "Anna L." },
    created: new Date(now - 7_200_000).toISOString(),
    draft: false,
    source: "feature/payment-retry",
    target: "main",
    head: "abc123".padEnd(40, "0"),
    conflicts: false,
    reviewers: [],
    stats: { files: 2, added: 2, removed: 0 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
    url: "https://dev.azure.com/contoso/web/_git/web-shop/pullrequest/1482",
    me: "me",
    askedAs: "me",
    group: "waiting",
    firstRead: null,
    toWorkThrough: null,
  };
  const other: InboxPull = { ...waiting, id: 1490, title: "Bump the linter" };
  const changed = (path: string): FileDiff => ({
    path,
    status: "added",
    binary: false,
    added: 1,
    removed: 0,
    hunks: [
      {
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 1,
        section: "",
        lines: [{ kind: "add", text: "export const tries = 3;", new: 1 }],
      },
    ],
    blob: path,
  });
  const { organization, repositoryId, repository, source, id, title } = waiting;
  const about = { organization, repositoryId, repository, source, id, title };
  const ordinary: SessionInfo = { id: "1", cwd: "/Users/me/Projects/shop", state: "running", startedAt: now };
  const data: BridgeData = {
    past: [],
    sessions: [ordinary],
    waiting: [],
    inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [other, waiting], failures: [], error: null },
    diffs: [],
    pullDiffs: [changed("src/a.ts"), changed("src/b.ts")],
    review: {
      id: "2",
      cwd: "/Users/me/pull-clones/contoso/r-web-shop-pr-1482",
      state: "running",
      startedAt: now,
      readOnly: true,
      pull: about,
    },
  };
  const open = async (over: Partial<BridgeData> = {}) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: MAC });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.addInitScript(installBridge, withEntries({ ...data, ...over }));
    await page.goto(url);
    return { page, errors };
  };
  const row = (page: Page) => page.locator(".kd-sidebar .kd-session", { hasText: "!1482" });
  const start = async (page: Page) => {
    // The window's keys act once its first effects have run, which its row being drawn shows.
    await page.locator(".kd-sidebar .kd-session").first().waitFor();
    await page.keyboard.press("Meta+Shift+p");
    await page.locator(".kd-list-row", { hasText: "!1482" }).click();
    await page.keyboard.press("Enter");
    await page.getByRole("region", { name: "Review !1482" }).waitFor();
  };
  /** To the review's Files, since it opens on Overview. */
  const toFiles = (page: Page) =>
    page
      .getByRole("region", { name: "Review !1482", exact: true })
      .getByRole("tab", { name: /^Files/ })
      .click();

  it("opens from Start review in a row of its own, once, and Esc goes back to its row in the inbox", async () => {
    const { page, errors } = await open();
    await start(page);
    expect(await page.locator(".kd-sidebar .kd-session").count()).toBe(2);
    expect(await row(page).getAttribute("aria-current")).toBe("true");
    expect(await row(page).locator(".kd-session-name").textContent()).toBe(
      "!1482 Checkout: retry failed card payments",
    );
    expect(await row(page).locator(".kd-session-path").textContent()).toBe("web-shop @ feature/payment-retry");
    await row(page).getByText("Reviewing · 0 of 2 files").waitFor();
    await page.keyboard.press("Tab");
    await page.getByRole("article").first().waitFor();
    // The review's keys act in it, and its row follows.
    await page.keyboard.press("v");
    await row(page).getByText("Reviewing · 1 of 2 files").waitFor();
    expect(await page.locator(".kd-crumb-place").textContent()).toBe("Azure DevOps");
    expect(await page.locator(".kd-window-status").textContent()).toBe("Reviewing !1482 · 0 comments drafted");
    await page.keyboard.press("Escape");
    const picked = page.locator(".kd-list-rows > [data-picked]");
    await picked.waitFor();
    expect(await picked.textContent()).toContain("!1482");
    await page.waitForFunction(() => document.activeElement?.classList.contains("kd-list-title"));
    await page.keyboard.press("Enter");
    await row(page).getByText("Reviewing · 1 of 2 files").waitFor();
    expect(await page.locator(".kd-sidebar .kd-session").count()).toBe(2);
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("sits beside an ordinary session, and takes ⌘P only while it is the one shown", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "1" },
      ],
    });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    await review.waitFor();
    await page.keyboard.press("Meta+p");
    expect(await page.getByRole("dialog").count()).toBe(0);
    // A click in the quiet review shows it, as a click in any pane does, and moves nothing under the pointer.
    const top = (await review.boundingBox())?.y;
    await review.getByText("!1482", { exact: true }).click();
    await page.locator('.kd-workspace-pane[data-focused][aria-label^="!1482"]').waitFor();
    expect((await review.boundingBox())?.y).toBe(top);
    await page.keyboard.press("Meta+p");
    await page.getByRole("dialog").waitFor();
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it.each(["dark", "light"] as const)(
    "keeps Ask Claude's conversation in the rail, and in a sheet without it (%s)",
    async (mode) => {
      const said = (content: string) => ({ type: "text" as const, content });
      const readPay = {
        type: "tool-call" as const,
        id: "r1",
        name: "Read",
        arguments: "",
        input: { file_path: "/Users/me/pull-clones/contoso/r-web-shop-pr-1482/src/pay.ts" },
        state: "input-complete" as const,
      };
      const hello = {
        type: "hello",
        context: { cwd: "/Users/me/pull-clones/contoso/r-web-shop-pr-1482", forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: "review",
        messages: [
          { id: "u1", role: "user", parts: [said("About `src/a.ts`, line 1:\n\nWhat happens on the third failure?")] },
          {
            id: "a1",
            role: "assistant",
            parts: [
              said(
                "The order is marked **failed** and nothing tells the shopper:\n\n- `src/a.ts:1` caps the tries at 3.\n- `src/b.ts:1` gives up without a word.",
              ),
            ],
          },
          {
            id: "p1",
            role: "user",
            parts: [
              said(
                "Push 3 to !1482 came in, and the working folder is at it now.\n\nIt tells the shopper when the last try fails.\n\nThe open threads:\n\n- src/a.ts:1, answered: The cap has a test now.\n- src/b.ts:1, not answered: It still gives up without a word.",
              ),
            ],
          },
          { id: "u3", role: "user", parts: [said("Worth a comment?")] },
          {
            id: "a3",
            role: "assistant",
            parts: [
              {
                type: "tool-call",
                id: "s1",
                name: "mcp__moonvane_review__suggest_comment",
                arguments: "",
                input: { path: "src/b.ts", line: 1, text: "Should the shopper hear that the payment failed?" },
                state: "input-complete",
              },
              {
                type: "tool-result",
                toolCallId: "s1",
                content: `A draft for the reviewer at src/b.ts:1, commit ${waiting.head}. It isn't posted.`,
                state: "complete",
              },
              said("Yes, on the give-up."),
            ],
          },
          { id: "u2", role: "user", parts: [said("Is there a test for it?")] },
          { id: "a2", role: "assistant", parts: [readPay] },
        ],
        cards: [],
        openScreens: [],
        busy: true,
        handover: null,
        stopped: false,
      };
      const { page, errors } = await open({
        sessions: [ordinary, ...(data.review ? [data.review] : [])],
        said: { "2": [hello] },
      });
      await page.emulateMedia({ colorScheme: mode });
      await row(page).click();
      await toFiles(page);
      const review = page.getByRole("region", { name: "Review !1482", exact: true });
      const chat = page.getByRole("region", { name: "Ask Claude", exact: true });
      await page.getByRole("complementary", { name: "Context" }).getByText("Claude is reading pay.ts.").waitFor();
      const theme = mode === "dark" ? "mocha" : "latte";
      await page.screenshot({ path: resolve(shots, `review-chat-rail-${theme}.png`) });
      await page.addScriptTag({ content: axe.source });
      // A link to a line is named "Open src/a.ts line 1", in every chat, where it reads src/a.ts:1.
      const rules = { rules: { "label-content-name-mismatch": { enabled: false } } };
      const found = (await page.evaluate(`axe.run(".kd-pull-rail", ${JSON.stringify(rules)})`)) as axe.AxeResults;
      expect(found.violations.map((v) => v.id)).toEqual([]);
      // What Claude suggested stands at its line, folded until you open it.
      await page.getByRole("region", { name: "Claude's suggestion on line 1" }).waitFor();
      // A line it cites opens in Files.
      await chat.getByRole("button", { name: "Open src/b.ts line 1 in Files" }).first().click();
      await page.waitForFunction(
        () => document.activeElement?.closest(".kd-review-file")?.getAttribute("aria-label") === "src/b.ts",
      );
      await page.keyboard.press("Meta+\\");
      await page.getByRole("complementary", { name: "Context" }).waitFor({ state: "detached" });
      await page.keyboard.press("Meta+l");
      await page.keyboard.type("And the refund?");
      await review.getByRole("region", { name: "Ask Claude about this PR" }).waitFor();
      await page.screenshot({ path: resolve(shots, `review-chat-sheet-${theme}.png`) });
      await page.setViewportSize({ width: 900, height: 680 });
      expect(await chat.getByRole("textbox").inputValue()).toBe("And the refund?");
      await page.screenshot({ path: resolve(shots, `review-chat-narrow-${theme}.png`) });
      // Wide again with the rail still hidden: the box stays, with the focus and what is typed.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.keyboard.type(" Is it safe?");
      expect(await chat.getByRole("textbox").inputValue()).toBe("And the refund? Is it safe?");
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );

  it.each(["dark", "light"] as const)(
    "answers about picked lines in a box under them (%s)",
    async (mode) => {
      const cwd = "/Users/me/pull-clones/contoso/r-web-shop-pr-1482";
      const said = (content: string) => ({ type: "text" as const, content });
      const code = ["export const tries = 3;", "export const wait = 500;", "export const onDecline = () => stop();"];
      const lines = code.map((text, i) => ({ kind: "add" as const, text, new: i + 1 }));
      const longer = { ...changed("src/a.ts"), added: 3 };
      longer.hunks = [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 3, section: "", lines }];
      const about = `About \`src/a.ts\`, lines 1–2, which read:\n\n\`\`\`\n${code.slice(0, 2).join("\n")}\n\`\`\`\n\n`;
      const hello = {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: "review",
        messages: [
          {
            id: "u1",
            role: "user",
            parts: [said(`${about}Why three tries and not five?`)],
          },
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-call",
                id: "r1",
                name: "Read",
                arguments: "",
                input: { file_path: `${cwd}/src/b.ts`, offset: 1 },
                state: "input-complete",
              },
              { type: "tool-result", toolCallId: "r1", content: "…", state: "complete" },
              said(
                "The provider locks a card after **three** declines, so a fourth try can't succeed. `src/b.ts:1` counts them.",
              ),
            ],
          },
        ],
        cards: [],
        openScreens: [],
        busy: false,
        handover: null,
        stopped: false,
      };
      const { page, errors } = await open({
        sessions: [ordinary, ...(data.review ? [data.review] : [])],
        said: { "2": [hello] },
        pullDiffs: [longer, changed("src/b.ts")],
      });
      await page.emulateMedia({ colorScheme: mode });
      await row(page).click();
      await toFiles(page);
      const file = page.getByRole("article", { name: "src/a.ts" });
      // From the cursor, the line and the next one.
      await cursorOn(file, 1);
      await page.keyboard.press("Shift+ArrowDown");
      await page.keyboard.press("Shift+End");
      await page.keyboard.press("Meta+l");
      const box = file.getByRole("region", { name: "Ask Claude about lines 1–2" });
      await box.getByText("Why three tries and not five?").waitFor();
      await page.keyboard.type("Where is the limit set?");
      const theme = mode === "dark" ? "mocha" : "latte";
      await page.screenshot({ path: resolve(shots, `review-ask-lines-${theme}.png`) });
      await page.addScriptTag({ content: axe.source });
      // A link to a line is named "Open src/b.ts line 1", in every chat, where it reads b.ts:1.
      const rules = { rules: { "label-content-name-mismatch": { enabled: false } } };
      const found = (await page.evaluate(`axe.run(".kd-ask-under", ${JSON.stringify(rules)})`)) as axe.AxeResults;
      expect(found.violations.map((v) => v.id)).toEqual([]);
      // Between the second line and the third.
      const top = async (text: string) => (await file.getByText(text).first().boundingBox())?.y ?? 0;
      const at = (await box.boundingBox())?.y ?? 0;
      expect(at).toBeGreaterThan(await top("wait"));
      expect(at).toBeLessThan(await top("onDecline"));
      await page.keyboard.press("Enter");
      await box.getByRole("button", { name: /^Ask more/ }).waitFor();
      await page.screenshot({ path: resolve(shots, `review-ask-lines-asked-${theme}.png`) });
      await page.keyboard.press("Escape");
      await box.waitFor({ state: "detached" });
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );

  it.each(["dark", "light"] as const)("says in its row that a push needs you, until you open it (%s)", async (mode) => {
    const review = {
      ...(data.review as SessionInfo),
      push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: new Date(now - 12 * 60_000).toISOString() },
    };
    const { page, errors } = await open({ sessions: [ordinary, review] });
    await page.emulateMedia({ colorScheme: mode });
    await row(page).getByText("Needs you · push 3 answers 2 of 4 threads").waitFor();
    const theme = mode === "dark" ? "mocha" : "latte";
    await page.screenshot({ path: resolve(shots, `review-push-${theme}.png`) });
    // Needs you lists it too, and seeing it there isn't opening it.
    await page
      .getByRole("button", { name: /^Needs you/ })
      .first()
      .click();
    const card = page.getByRole("region", { name: "Your reviews" });
    await card.getByText("Pushed by Anna L.").waitFor();
    await page.screenshot({ path: resolve(shots, `review-push-needs-you-${theme}.png`) });
    const looked = () => page.evaluate(() => (window as unknown as { looked: (string | null)[] }).looked);
    expect(await looked()).not.toContain("2");
    await page.keyboard.press("Enter");
    await expect.poll(looked).toContain("2");
    await page.close();
    expect(errors).toEqual([]);
  });

  it("leaves a review where it is when its own push brings you back to the window", async () => {
    const review = {
      ...(data.review as SessionInfo),
      push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: null },
    };
    // The bridge keeps the push waiting, as main does until it hears that the review was seen.
    const { page, errors } = await open({ sessions: [ordinary, review] });
    await row(page).click();
    const shown = page.getByRole("region", { name: "Review !1482", exact: true });
    await shown.waitFor();
    await page.evaluate(() => (window as unknown as { jump: (id: string | null) => void }).jump(null));
    await drawn(page);
    expect(await shown.isVisible()).toBe(true);
    await page.close();
    expect(errors).toEqual([]);
  });

  it.each(["dark", "light"] as const)(
    "goes once its pull request ended, or asks about unsent drafts (%s)",
    async (mode) => {
      const review: SessionInfo = { ...(data.review as SessionInfo), ended: "completed" };
      const gone = { ...data.inbox, pulls: [other] } as Inbox;
      const archived = (page: Page) => page.evaluate(() => (window as unknown as { archived: string[] }).archived);
      const { page, errors } = await open({ sessions: [ordinary, review], inbox: gone });
      await page.getByText(/^!1482 .* was completed\. Its review is archived/).waitFor();
      expect(await archived(page)).toEqual(["2"]);

      const key = `${organization}/${repositoryId}/${id}`;
      const draft = { path: "src/a.ts", line: 1, removed: false, text: "Why three?", before: [], head: null };
      await page.evaluate(([k, d]) => localStorage.setItem("kladler.pullDrafts", JSON.stringify({ [k]: [d] })), [
        key,
        draft,
      ] as const);
      await page.reload();
      await page.emulateMedia({ colorScheme: mode });
      await row(page).click();
      const discard = page.getByRole("button", { name: "Discard 1 draft and archive" });
      await discard.waitFor();
      expect(await archived(page)).toEqual([]);
      await page.screenshot({ path: resolve(shots, `review-ended-${mode === "dark" ? "mocha" : "latte"}.png`) });
      await discard.click();
      await page.getByText(/^!1482 .* was completed\. Its review is archived/).waitFor();
      expect(await archived(page)).toEqual(["2"]);
      expect(await page.evaluate(() => localStorage.getItem("kladler.pullDrafts"))).toBe("{}");
      await page.close();
      expect(errors).toEqual([]);
    },
  );

  it("lays itself out for the pane it is in, not for the window", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "2" },
      ],
    });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const rail = review.getByRole("complementary", { name: "Context" });
    const tree = review.getByRole("navigation", { name: "Changed files" });
    await toFiles(page);
    // Half of a 1440px window: one column, with Finish review inside it and the files behind a button.
    await review.getByText("0 of 2 files viewed").waitFor();
    const box = await review.boundingBox();
    const finish = await review.getByRole("button", { name: /^Finish review/ }).boundingBox();
    if (!box || !finish) throw new Error("The review has no Finish review");
    expect(finish.x + finish.width).toBeLessThanOrEqual(box.x + box.width);
    expect(await tree.count()).toBe(0);
    await review.getByRole("button", { name: "Files", exact: true }).last().click();
    await tree.waitFor();
    // Over the diffs it takes their whole height, at its own width.
    const over = await tree.evaluate((nav) => {
      const beside = nav.parentElement?.parentElement?.getBoundingClientRect().height ?? 0;
      return { left: beside - nav.getBoundingClientRect().height, width: nav.getBoundingClientRect().width };
    });
    expect(over).toEqual({ left: 0, width: 300 });
    // The heads of the files under it, which stick to the top of the diffs, stay under it.
    const onTop = await tree.evaluate((nav) => {
      const { right } = nav.getBoundingClientRect();
      const heads = [...(nav.closest(".kd-pull-review")?.querySelectorAll(".kd-review-file-head") ?? [])];
      return heads.map((head) => {
        const { left, top, height } = head.getBoundingClientRect();
        return nav.contains(document.elementFromPoint((left + right) / 2, top + height / 2));
      });
    });
    expect(onTop).toEqual([true, true]);
    // The leader's panel opens over it.
    await page.keyboard.press("Space");
    const leader = page.locator(".kd-leader");
    await leader.waitFor();
    const leaderOnTop = await leader.evaluate((panel) => {
      const nav = document.querySelector(".kd-review-list-over")?.getBoundingClientRect();
      const { top } = panel.getBoundingClientRect();
      if (!nav || nav.bottom <= top) throw new Error("The leader's panel isn't over the files");
      return panel.contains(document.elementFromPoint((nav.left + nav.right) / 2, (top + nav.bottom) / 2));
    });
    expect(leaderOnTop).toBe(true);
    await page.keyboard.press("Escape");
    await leader.waitFor({ state: "detached" });
    // Half of a wider window: the tree fits beside the diffs, the rail doesn't.
    await page.setViewportSize({ width: 1920, height: 900 });
    await review.and(page.locator(":not([data-narrow])")).waitFor();
    await tree.waitFor();
    // Finish review keeps to the header's end, one --space-4 in.
    const end = (at: string) => review.locator(at).evaluate((el) => el.getBoundingClientRect().right);
    expect((await end(".kd-pull-head")) - (await end(".kd-finish"))).toBe(16);
    // The list open over the diffs doesn't open again by itself.
    for (const mode of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await page.screenshot({ path: resolve(shots, `review-split-${mode}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await tree.waitFor({ state: "detached" });
    await page.setViewportSize({ width: 1920, height: 900 });
    await tree.waitFor();
    expect(await rail.count()).toBe(0);
    // Wider still: the rail comes too.
    await page.setViewportSize({ width: 2560, height: 900 });
    await rail.waitFor();
    await review.locator(".kd-pull-progress").waitFor();
    // In the narrowest pane, the review's tabs that don't fit go to a second row.
    await page.setViewportSize({ width: 960, height: 900 });
    await review.and(page.locator("[data-narrow]")).waitFor();
    const tabs = await review.getByRole("tab").all();
    expect(new Set(await Promise.all(tabs.map(async (t) => (await t.boundingBox())?.y))).size).toBe(2);
    expect(await brokenLabels(page)).toEqual([]);
    await page.screenshot({ path: resolve(shots, "review-split-narrowest.png") });
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("keeps what you are writing, and the focus, when its pane turns narrow", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "2" },
      ],
      threads: [
        {
          id: 7,
          status: "active",
          path: "src/a.ts",
          line: 1,
          removed: false,
          iteration: 1,
          comments: [{ id: 1, author: "Jonas B.", text: "Why three?", published: new Date(now).toISOString() }],
        },
      ],
    });
    await page.setViewportSize({ width: 1920, height: 900 });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const tree = review.getByRole("navigation", { name: "Changed files" });
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    await toFiles(page);
    await tree.waitFor();
    await review.getByRole("button", { name: "Reply" }).click();
    await page.keyboard.type("Azure asks for it");
    await page.setViewportSize({ width: 1440, height: 900 });
    await tree.waitFor({ state: "detached" });
    const reply = review.getByRole("textbox", { name: "Reply in thread 7" });
    expect(await reply.inputValue()).toBe("Azure asks for it");
    await expect.poll(focused).toBe("Reply in thread 7");
    await page.keyboard.press("Escape");
    // A question, back in the wide layout and then narrow again.
    await page.setViewportSize({ width: 1920, height: 900 });
    await tree.waitFor();
    await page.keyboard.press("Meta+l");
    await page.keyboard.type("Is it safe");
    await page.setViewportSize({ width: 1440, height: 900 });
    await tree.waitFor({ state: "detached" });
    await expect.poll(focused).toBe("Ask Claude about this PR");
    expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe("Is it safe");
    // The focus on a part that goes away is the review's, so its keys still work.
    await page.setViewportSize({ width: 1920, height: 900 });
    await tree.getByRole("button").first().focus();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(focused).toBe("Review !1482");
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  // The first is open in Pull requests, the second over its session: Settings must keep both.
  it.each([
    ["Pull requests", undefined],
    ["its session", data.review],
  ] as const)("keeps what you are writing in a review in %s while you are in Settings", async (_, review) => {
    const comment = { id: 1, author: "Jonas B.", text: "Why three?", published: new Date(now).toISOString() };
    const { page, errors } = await open({
      review,
      threads: [
        { id: 7, status: "active", path: "src/a.ts", line: 1, removed: false, iteration: 1, comments: [comment] },
      ],
    });
    await start(page);
    await toFiles(page);
    const region = page.getByRole("region", { name: "Review !1482" });
    await region.getByRole("button", { name: "Reply" }).click();
    await page.keyboard.type("Azure asks for it");
    await page.evaluate(settingsStub);
    await pickMore(page, "Settings");
    await page.getByRole("heading", { level: 1, name: "General" }).waitFor();
    expect(await region.isVisible()).toBe(false);
    // Keys are Settings' now: j walks its sections, and moves nothing in the review behind.
    await page.keyboard.press("j");
    expect(await page.evaluate("document.activeElement.textContent")).toBe("Appearance");
    await page.keyboard.press("Escape");
    await region.waitFor();
    expect(await region.getByRole("textbox", { name: "Reply in thread 7" }).inputValue()).toBe("Azure asks for it");
    await page.close();
    expect(errors).toEqual([]);
  });

  it("toggles zen mode in a pane that only the hidden sidebar makes wide, and ⌘L leaves it for Ask Claude", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "2" },
      ],
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const leave = review.getByRole("button", { name: "Leave zen" });
    await toFiles(page);
    await review.getByRole("button", { name: "Ask", exact: false }).first().waitFor();
    await review.focus();
    for (const _ of [1, 2]) {
      await page.keyboard.press("Shift+Z");
      await leave.waitFor();
      await page.keyboard.press("Shift+Z");
      await leave.waitFor({ state: "detached" });
    }
    await page.keyboard.press("Shift+Z");
    await leave.waitFor();
    await page.keyboard.press("Meta+l");
    await leave.waitFor({ state: "detached" });
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label")))
      .toBe("Ask Claude about this PR");
    await page.keyboard.type("x");
    expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe("x");
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("keeps its layouts at the widths the window had them", async () => {
    const { page, errors } = await open();
    await start(page);
    await toFiles(page);
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const rail = review.getByRole("complementary", { name: "Context" });
    const tree = review.getByRole("navigation", { name: "Changed files" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await rail.waitFor();
    await page.setViewportSize({ width: 1279, height: 900 });
    await rail.waitFor({ state: "detached" });
    await page.setViewportSize({ width: 960, height: 900 });
    await tree.waitFor();
    await page.setViewportSize({ width: 959, height: 900 });
    await tree.waitFor({ state: "detached" });
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("offers no way to a session that writes, from its menus and its keys", async () => {
    const { page, errors } = await open();
    await start(page);
    await row(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Archive/ }).waitFor();
    const items = await page.getByRole("menuitem").allTextContents();
    expect(items.map((t) => t.replace(/[⌘⌫D›]+$/, ""))).toEqual([
      "Mark done",
      "Place in this workspace",
      "Pin workspace",
      "Archive",
    ]);
    await page.keyboard.press("Escape");
    expect(await page.getByRole("button", { name: "Hand off" }).count()).toBe(0);
    // The stub refuses to start, rename and hand off, which the status bar would say.
    for (const key of ["Meta+Alt+n", "Meta+r", "Meta+Shift+h", "Meta+Shift+r"]) await page.keyboard.press(key);
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(await page.locator(".kd-window-status").textContent()).toBe("Reviewing !1482 · 0 comments drafted");
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("says why there is no review once its pull request has left the inbox", async () => {
    const { page } = await open({
      sessions: data.review ? [data.review] : [],
      inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [other], failures: [], error: null },
    });
    await page.getByText(/^It isn't in your inbox any more/).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("heading", { name: "Pull requests" }).waitFor();
    await page.close();
  }, 30_000);

  it("opens the review in Pull requests when Claude may not read the code", async () => {
    const { page } = await open({ review: undefined });
    await start(page);
    expect(await page.locator(".kd-sidebar .kd-session").count()).toBe(1);
    await page.close();
  }, 30_000);

  it("shows the stopped session of a pull request Claude may no longer read, so its drafts have one place", async () => {
    const stopped: SessionInfo[] = data.review ? [{ ...data.review, state: "stopped" }] : [];
    const { page } = await open({ review: undefined, sessions: [ordinary, ...stopped] });
    await start(page);
    await row(page).and(page.locator("[aria-current]")).waitFor();
    await page
      .getByText("Settings › Accounts has Claude read no code in web-shop, so its session stays stopped.")
      .waitFor();
    await page.close();
  }, 30_000);
});

describe("home's folder menu", () => {
  it("keeps each folder on one line in a narrow window, with the full path on hover", async () => {
    const clone =
      "/Users/me/Library/Application Support/MoonVane/pull-clones/grutbildning/2c3e59ac-af1b-44a8-9e78-5715c2df44a6-pr-19574";
    const folders: PastSession[] = [
      {
        sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a20",
        title: "Review PR 19574",
        cwd: clone,
        lastModified: now - 3_600_000,
        gitBranch: null,
        screens: 0,
        decisions: 0,
        repository: clone,
      },
      ...past,
    ];
    const page = await browser.newPage({ viewport: { width: 720, height: 600 } });
    const data: BridgeData = { past: folders, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Control+o");
    const menu = page.getByRole("menu", { name: "Folder" });
    const rows = menu.getByRole("menuitem");
    await rows.first().waitFor();
    const box = (el: Element) => {
      const { left, right, height } = el.getBoundingClientRect();
      return { left, right, height };
    };
    const inside = await menu.evaluate(box);
    expect(inside.left).toBeGreaterThanOrEqual(0);
    expect(inside.right).toBeLessThanOrEqual(720);
    const { height: line } = await rows.nth(1).evaluate(box);
    for (const row of await rows.all()) {
      // A row is as tall as one line, and nothing in it spills over its edges or into the next row.
      const edge = await row.evaluate(box);
      expect(edge.height).toBe(line);
      for (const part of await row.locator("span, kbd").all()) {
        const at = await part.evaluate(box);
        expect([at.height <= line, at.left >= edge.left, at.right <= edge.right]).toEqual([true, true, true]);
      }
    }
    expect(await rows.first().getAttribute("title")).toBe(clone);
    // Opened with its key, the menu has the focus, so a number picks a folder and isn't written in the message.
    const second = await rows.nth(1).locator(".kd-home-folder-name").textContent();
    await page.keyboard.press("2");
    await page.getByRole("heading", { name: `What’s next in ${second}?` }).waitFor();
    await page.keyboard.type("Hello");
    expect(await page.getByRole("textbox", { name: "Message Claude" }).inputValue()).toBe("Hello");
    await page.close();
  }, 30_000);
});

describe("home's message box", () => {
  it.each([1440, 720, 520])(
    "keeps its buttons on one row, inside the box, at %ipx",
    async (width) => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const long = { ...past[0], cwd: "/Users/me/Projects/the-shop-with-a-long-folder-name" } as PastSession;
      const data: BridgeData = { past: [long], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      const home = page.getByRole("region", { name: "New session" });
      const where = home.getByRole("button", { name: /^Where it runs/ });
      await where.click();
      const menu = page.getByRole("menu", { name: "Where it runs" });
      await menu.waitFor();
      await page.keyboard.press("2");
      const at = async (control: Locator) => {
        const box = await control.boundingBox();
        if (!box) throw new Error("A control of home's message box isn't shown");
        return { left: box.x, right: box.x + box.width, middle: Math.round(box.y + box.height / 2) };
      };
      const row = [
        await at(home.getByRole("button", { name: /^the-shop/ })),
        await at(home.getByRole("combobox", { name: "Mode", exact: true })),
        await at(home.getByRole("button", { name: /^Model/ })),
        await at(where),
        await at(home.getByRole("button", { name: /^Send/ })),
      ];
      const frame = await at(home.locator(".kd-composer-frame"));
      expect(new Set(row.map((c) => c.middle)).size).toBe(1);
      // Each starts after the one before it ends, and the last ends inside the box.
      const edges = [frame.left, ...row.flatMap((c) => [c.left, c.right]), frame.right];
      expect(edges).toEqual(edges.toSorted((a, b) => a - b));
      expect(await brokenLabels(page)).toEqual([]);
      await page.screenshot({ path: resolve(shots, `home-row-${width}.png`) });
      await page.close();
    },
    30_000,
  );

  it("goes from where it runs to New plan with the keyboard alone", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const data: BridgeData = { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.getByRole("button", { name: /^Where it runs/ }).focus();
    await page.keyboard.press("Enter");
    const phases = page.getByRole("menuitem", { name: /^Run as phases/ });
    await phases.waitFor();
    await page.keyboard.press("ArrowUp");
    expect(await phases.getAttribute("data-highlighted")).not.toBeNull();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: /^New plan/ }).waitFor();
    await page.keyboard.press("n");
    await page.getByRole("dialog", { name: "New plan" }).waitFor();
    await page.close();
  }, 30_000);
});

describe("a past decision picked in the palette", () => {
  it("opens History on it, by click or ↵, and again while History is open", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const [first] = decisions;
    if (!first) throw new Error("The example has no decision");
    // Enough of them that the last is out of sight until it is picked.
    const topics = ["Rate limiter", "Cache", "Queue", "Retries", "Logging", "Sessions", "Uploads", "Search"];
    const many = [...topics, ...topics.map((t) => `${t} v2`)].map((topic, i) => ({
      ...first,
      id: `d${i}`,
      topic,
      at: first.at - i * 60_000,
      note: `About ${topic}`,
    }));
    const data: BridgeData = {
      past,
      decisions: JSON.stringify(many),
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    const focused = () => page.evaluate(() => document.activeElement?.textContent);
    const pick = async (query: string) => {
      await page.keyboard.press("Meta+k");
      await page.locator(".kd-palette-find").fill(query);
      await page.locator(".kd-palette-item", { hasText: query }).first().waitFor();
    };
    const preview = page.getByRole("complementary", { name: "Preview" });

    await pick("Search v2");
    await page.locator(".kd-palette-item", { hasText: "Search v2" }).click();
    await preview.getByText("About Search v2").waitFor();
    await expect.poll(focused).toBe("Search v2");
    expect(await page.getByRole("radio", { name: /^Decisions/ }).isChecked()).toBe(true);
    const row = await page.locator(".kd-history-list li[data-picked]").boundingBox();
    expect(row && row.y >= 0 && row.y + row.height <= 900).toBe(true);
    // The picked row is the one marked, not the one the click left the pointer over once that moves away.
    await page.mouse.move(0, 0);
    const marked = () =>
      page
        .locator(".kd-history-list .kd-list-row")
        .evaluateAll((rows) =>
          rows
            .filter((r) => getComputedStyle(r).backgroundColor !== "rgba(0, 0, 0, 0)")
            .map((r) => r.querySelector(".kd-list-title")?.textContent),
        );
    expect(await marked()).toEqual(["Search v2"]);
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.screenshot({ path: resolve(shots, `decision-from-palette-${mode}.png`) });
    }

    await pick("Uploads v2");
    await page.keyboard.press("Enter");
    await preview.getByText("About Uploads v2").waitFor();
    await expect.poll(focused).toBe("Uploads v2");

    // Its own key later finds History as you left it.
    await page.keyboard.press("Meta+0");
    await page.getByRole("heading", { name: "Needs you" }).waitFor();
    await page.keyboard.press("Meta+y");
    await preview.getByText("About Uploads v2").waitFor();
    await expect.poll(focused).toBe("Uploads v2");
    expect(await page.getByRole("radio", { name: /^Decisions/ }).isChecked()).toBe(true);
    await page.close();
    expect(errors).toEqual([]);
  });
});

describe("Needs you's Earlier list", () => {
  const ask = (id: string, kind: PastAsk["kind"], minutes: number, rest: Partial<PastAsk>): PastAsk => ({
    id,
    kind,
    asked: "Which layout should the session list use?",
    outcome: "answered",
    said: "One list, waiting first",
    sessionName: "Fix the Safari export button",
    cwd: "/Users/me/Projects/shop",
    claudeSession: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    since: now - (minutes + 1) * 60_000,
    at: now - minutes * 60_000,
    ...rest,
  });
  const earlier: PastAsk[] = [
    ask("e1", "approval", 3, { asked: "Approve Bash?", outcome: "approved", said: "Always" }),
    ask("e2", "question", 12, {}),
    ask("e3", "approval", 40, { asked: "Approve Edit?", outcome: "denied", said: "Keep the old export for now" }),
    ask("e4", "screen", 95, { asked: "export-dialog.html", outcome: "expired", said: "A newer screen took its place" }),
    ask("e5", "trust", 300, {
      asked: "Load this folder's settings?",
      outcome: "dismissed",
      said: "The request was interrupted.",
      sessionName: "dotfiles",
      claudeSession: null,
    }),
  ];

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "lists what left the queue below the empty state in %s",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const data: BridgeData = { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [], earlier };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+0");
      const list = page.getByRole("region", { name: "Earlier" });
      await list.waitFor();
      expect(await list.getByRole("button").count()).toBe(5);
      await page.screenshot({ path: resolve(shots, `window-needs-you-earlier-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      await page.close();
      expect(errors).toEqual([]);
      expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    },
    60_000,
  );
});

describe("a surface in Needs you", () => {
  // The choices issue 717's screenshot showed, at the width it was taken.
  const waiting: Waiting[] = [
    {
      sessionId: "1",
      since: now - 3 * 60_000,
      card: {
        kind: "surface",
        id: "pr",
        title: "PR !19654 – reviewer feedback",
        slot: "stage",
        asker: "Main",
        confidence: "medium",
        recommended: "b",
        choices: [
          { id: "b", title: "Path B: merge as pilot, uploads as follow-up" },
          { id: "a", title: "Path A: build uploads in this PR" },
          { id: "f", title: "Adjust to Friday's decision" },
          {
            id: "u",
            title: "Merge feature/uploads-pilot-behind-the-flag-for-the-reviewers-who-asked-for-it-on-friday",
          },
        ],
        multi: false,
        openedAt: now - 3 * 60_000,
      },
    },
  ];

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "lists long choices as rows, each with its key at the end of its title's line, in %s",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 980, height: 700 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const data: BridgeData = { past, sessions: [], waiting, inbox: { state: "signed-out" }, diffs: [] };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+0");
      const card = page.getByRole("region", { name: "PR !19654 – reviewer feedback" });
      await card.waitFor();
      await page.screenshot({ path: resolve(shots, `window-needs-you-surface-${mode}.png`) });
      // Each key chip sits inside its row, level with the title's first line, at the row's right.
      const rows = await card.locator(".kd-choice").evaluateAll((all) =>
        all.map((row) => {
          const box = row.getBoundingClientRect();
          const title = row.querySelector(".kd-option-label")?.getBoundingClientRect();
          const key = row.querySelector(".kd-kbd")?.getBoundingClientRect();
          if (!title || !key) return null;
          return {
            inside: key.left >= box.left && key.right <= box.right && key.bottom <= box.bottom,
            onTitleLine: key.top < title.top + 24 && key.left >= title.right,
          };
        }),
      );
      expect(rows).toEqual(Array(4).fill({ inside: true, onTitleLine: true }));
      expect(await brokenLabels(page)).toEqual([]);
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      await page.close();
      expect(errors).toEqual([]);
      expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    },
    60_000,
  );
});

/** The answer grows past the chat, and the log follows it: whether Stop is still in view. */
async function stopInViewAfterLongAnswer(page: Page): Promise<boolean> {
  await page
    .locator(".kd-turn-claude p")
    .last()
    .evaluate((p) => {
      p.textContent = "More of the answer. ".repeat(600);
    });
  const chat = page.locator(".kd-chat");
  await chat.evaluate((log) => log.scrollTo(0, log.scrollHeight));
  const [log, stop] = await Promise.all([
    chat.boundingBox(),
    page.getByRole("button", { name: /^Stop ?Esc/ }).boundingBox(),
  ]);
  if (!log || !stop) throw new Error("Stop isn't shown");
  return stop.y >= log.y && stop.y + stop.height <= log.y + log.height;
}

async function openOlder(page: Page) {
  for (const older of await page.locator(".kd-fold").all()) await older.click();
}

/** Opens the older turns and the newest one's steps, shoots those, and goes to the top, where your side doesn't stick over Claude's. */
async function openSteps(page: Page, width: number) {
  await openOlder(page);
  await page
    .getByRole("button", { name: /^All \d+ steps/ })
    .last()
    .click();
  for (const mode of ["mocha", "latte"] as const) {
    await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
    const path = resolve(shots, `steps-${width}-${mode}.png`);
    await page.locator(".kd-turn-claude").nth(2).screenshot({ path });
  }
  await page.locator(".kd-chat").evaluate((log) => log.scrollTo(0, 0));
}

describe("Settings over what you were doing", () => {
  const session = { cwd: "/Users/me/app", state: "running", startedAt: now } as const;
  const open = async (waiting: BridgeData["waiting"]) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(
      installBridge,
      withEntries({
        past: [],
        sessions: [{ ...session, id: "1", title: "Fix login redirect" }],
        waiting,
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [emailHello(now, false)] },
      }),
    );
    // The application menu's ⌘, as the window hears it.
    await page.addInitScript(`{
      window.moonvane.settings.onOpen = (fn) => {
        window.chooseSettings = fn;
        return () => {};
      };
    }`);
    await page.goto(url);
    await windowReady(page);
    return page;
  };

  it("keeps an answer half written in Needs you", async () => {
    const page = await open([
      {
        sessionId: "1",
        since: now,
        card: {
          kind: "question",
          id: "q1",
          questions: [
            {
              question: "Which page?",
              header: "Page",
              multiSelect: false,
              options: [{ label: "Home", description: "" }],
            },
          ],
        },
      },
    ]);
    await page.keyboard.press("Meta+0");
    const answer = page.getByRole("textbox", { name: "Other answer" });
    await answer.fill("The checkout");
    await page.evaluate(settingsStub);
    await page.evaluate("window.chooseSettings()");
    await page.getByRole("heading", { level: 1, name: "General" }).waitFor();
    expect(await answer.isVisible()).toBe(false);
    await page.locator(".kd-settings-section[aria-current]").press("Escape");
    await answer.waitFor();
    expect(await answer.inputValue()).toBe("The checkout");
    await page.close();
  });

  it("asks you to close an open sheet first, and leaves it as it is", async () => {
    const page = await open([]);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /Model, effort and mode/ }).click();
    await page.getByRole("button", { name: "Run as phases…" }).click();
    await page.getByRole("button", { name: /^New plan/ }).click();
    const goal = page.getByRole("textbox", { name: "What should be done at the end?" });
    await goal.fill("Orders in the customer's language");
    await page.evaluate("window.chooseSettings()");
    const notice = page.getByText("Close what is open here first, then open Settings.");
    await notice.waitFor();
    // The window hears ⌘K once the sheet has lost the focus. It closes, and Settings still doesn't open unseen.
    await page.evaluate("document.activeElement.blur()");
    await page.keyboard.press("Meta+k");
    await page.locator(".kd-palette-find").waitFor();
    await page.evaluate("window.chooseSettings()");
    await page.locator(".kd-palette-find").waitFor({ state: "detached" });
    expect(await goal.inputValue()).toBe("Orders in the customer's language");
    expect(await page.locator(".kd-settings-nav").count()).toBe(0);
    await page.close();
  });
});

describe("the chat in two sides", () => {
  it.each([
    [1200, "28px"],
    [700, "24px"],
    [448, "21px"],
  ])("sets a finished answer for reading in a chat %d wide, its result at %s", async (width, size) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, false)] },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.addStyleTag({ content: `.kd-chat { flex-basis: auto; width: ${width}px; }` });
    const answer = page.locator(".kd-turn").first().locator(".kd-turn-claude");
    await answer.locator('.kd-code[data-kind="keyword"]').first().waitFor();
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await answer.screenshot({ path: resolve(shots, `answer-${width}-${mode}.png`) });
    }
    expect(await answer.locator(".kd-result > h4").evaluate((el) => getComputedStyle(el).fontSize)).toBe(size);
    const wide = await answer.evaluate((side) => ({
      cut: side.scrollWidth > side.clientWidth,
      text: Math.max(...[...side.querySelectorAll(".kd-read p")].map((p) => p.getBoundingClientRect().width)),
    }));
    expect(wide.cut).toBe(false);
    expect(wide.text).toBeLessThanOrEqual(680);
    await page.close();
  });

  // The four widths the canvas draws: both sides from 540px, yours on top under it.
  it.each([
    [1200, 320],
    [700, 217],
    [560, 173.6],
    [448, null],
  ])("cuts and overlaps nothing in a chat %d wide", async (width, mine) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, true)] },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /^Stop ?Esc/ }).waitFor();
    await page.addStyleTag({ content: `.kd-chat { flex-basis: auto; width: ${width}px; }` });
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.locator(".kd-chat").screenshot({ path: resolve(shots, `chat-${width}-${mode}.png`) });
    }
    await openSteps(page, width);
    const turns = await page.locator(".kd-turn").evaluateAll((rows) =>
      rows.map((row) => {
        const [mine, claude] = [...row.children].map((el) => ({
          box: el.getBoundingClientRect().toJSON() as DOMRect,
          cut: el.scrollWidth > el.clientWidth,
        }));
        return { mine, claude };
      }),
    );
    expect(turns).toHaveLength(4);
    for (const t of turns.slice(0, 3)) {
      if (!t.mine || !t.claude) throw new Error("a turn lacks a side");
      expect([t.mine.cut, t.claude.cut]).toEqual([false, false]);
      if (mine === null) expect(t.claude.box.top).toBeGreaterThanOrEqual(t.mine.box.bottom);
      else {
        expect(t.mine.box.width).toBeCloseTo(mine, 0);
        expect(t.claude.box.left).toBe(t.mine.box.right);
      }
    }
    expect(await stopInViewAfterLongAnswer(page)).toBe(true);
    // Opened, a message taller than the chat scrolls on your side, and Stop still shows.
    await page
      .locator(".kd-said-more")
      .last()
      .evaluate((b: HTMLButtonElement) => b.click());
    await page
      .locator(".kd-said")
      .last()
      .evaluate((ask) => {
        ask.textContent = "More of the question. ".repeat(600);
      });
    expect(await stopInViewAfterLongAnswer(page)).toBe(true);
    await page.close();
  });
});

describe("older turns (CT8)", () => {
  it.each([700, 448])(
    "keep the reader's place in a chat %i wide, with no serious or critical axe issues",
    async (width) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const sessions = ["Cart total rounding", "Search filters"].map((title, i) => ({
        id: String(i + 1),
        title,
        cwd: "/Users/me/work/shop-web",
        state: "running" as const,
        startedAt: now,
      }));
      const data: BridgeData = {
        past,
        sessions,
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [scrolledHello(now, false)], "2": [cartHello(now, false)] },
      };
      await page.addInitScript(installBridge, data);
      await page.addInitScript((w) => {
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent = `.kd-column { flex: none; width: ${w}px; height: 784px; }`;
          document.head.append(style);
        });
      }, width);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const log = page.locator(".kd-chat:visible");
      const top = () => log.evaluate((el) => el.scrollTop);
      /** Scrolls, and waits for the log to hear of it, a frame later. */
      const scrollTo = (y: number) =>
        log.evaluate(async (el, to) => {
          el.scrollTo(0, to);
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        }, y);
      /** How far the newest turn starts under the log's top. */
      const start = () =>
        log.evaluate((el) => {
          const turn = el.querySelector(".kd-turn:not(.kd-turn-tail):nth-last-child(3)");
          return Math.round((turn?.getBoundingClientRect().top ?? 0) - el.getBoundingClientRect().top);
        });
      await expect.poll(top).toBeGreaterThan(0);
      // Two rows stand over it, whole.
      const landed = await start();
      expect(landed).toBeGreaterThan(80);
      expect(landed).toBeLessThan(784 / 3);
      const reachesTop = () =>
        log.evaluate((el) =>
          [...el.querySelectorAll(".kd-fold")].some(
            (row) => Math.abs(row.getBoundingClientRect().top - el.getBoundingClientRect().top) < 1,
          ),
        );
      expect(await reachesTop()).toBe(true);

      // Left at the end, the session comes back at the newest turn's start.
      await scrollTo(100_000);
      await page.keyboard.press("Meta+2");
      await page.keyboard.press("Meta+1");
      await expect.poll(start).toBe(landed);
      // Left among the older ones, with nothing new since, it comes back there.
      await scrollTo(90);
      await page.keyboard.press("Meta+2");
      await page.keyboard.press("Meta+1");
      await expect.poll(top).toBe(90);

      // The keyboard opens a row and folds it again, which moves neither the focus nor the row.
      const row = log.locator(".kd-fold").nth(2);
      const y = async () => Math.round((await row.boundingBox())?.y ?? 0);
      await row.focus();
      const before = await y();
      await page.keyboard.press("Enter");
      await log.getByRole("button", { name: "Fold this turn" }).waitFor();
      expect(await row.evaluate((el) => el === el.ownerDocument.activeElement)).toBe(true);
      expect(await y()).toBe(before);
      await page.addScriptTag({ content: axe.source });
      for (const colorScheme of ["dark", "light"] as const) {
        await page.emulateMedia({ colorScheme });
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }
      await page.keyboard.press("Enter");
      expect(await y()).toBe(before);

      // Sent from inside a long answer, a message folds it and comes into view.
      await log.getByText("Your three orders").evaluate((el) => el.scrollIntoView({ block: "center" }));
      await scrollTo((await top()) - 1);
      await page.locator(".kd-composer:visible").getByRole("textbox").fill("Thanks. Gift cards too?");
      await page.keyboard.press("Enter");
      await log.getByRole("button", { name: /^Fix it properly now/, expanded: false }).waitFor();
      await expect
        .poll(() => log.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight)))
        .toBe(0);
      await page.close();
    },
  );
});

describe("Look at what a coordinator decided (CO6)", () => {
  it.each(["newest", "older"] as const)("shows the list in the %s turn, each time", async (turn) => {
    const page = await browser.newPage({
      // So low that the list isn't in view by itself.
      viewport: { width: 1440, height: 420 },
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installBridge, withEntries(decidedInTurn(turn)));
    await page.goto(url);
    await windowReady(page);
    const log = page.locator(".kd-chat:visible");
    const list = log.locator("[data-decided]");
    /** How much of the list the log shows, from 0 to 1. */
    const seen = () =>
      list.evaluate((el) => {
        const [l, box] = [el.getBoundingClientRect(), el.closest(".kd-chat")?.getBoundingClientRect()];
        if (!box) return 0;
        const height = Math.min(l.bottom, box.bottom) - Math.max(l.top, box.top);
        return Math.max(0, height) / Math.min(l.height, box.height);
      });
    const look = async () => {
      await page.keyboard.press("Meta+0");
      await page.getByRole("button", { name: /^Look at what/ }).click();
      await list.waitFor();
      // It goes there two frames after the chat is shown, and stays.
      await expect.poll(seen).toBeGreaterThan(0.99);
      // Long enough for a late scroll of the chat to have moved it.
      await page.waitForTimeout(200);
      expect(await seen()).toBeGreaterThan(0.99);
      expect(await log.locator('.kd-fold[aria-expanded="true"]').count()).toBe(turn === "older" ? 1 : 0);
    };
    // Before the conversation was ever shown, then with it drawn and the turn still open.
    await look();
    await log.evaluate((el) => el.scrollTo(0, 0));
    await look();
    if (turn === "older") {
      await log.getByRole("button", { name: "Fold this turn" }).click();
      await list.waitFor({ state: "detached" });
      await look();
    }
    expect(errors).toEqual([]);
    await page.close();
  });
});

describe("a session that waits in the queue (CO10)", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "shows its brief and what it waits for, with no serious or critical axe issues, in %s",
    async (mode, scheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: scheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      await page.addInitScript(installBridge, queuedSessions());
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await page.getByRole("region", { name: /^Queued · 1/ }).waitFor();
      await page.screenshot({ path: resolve(shots, `queue-overview-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      for (const [name, says] of [
        ["Fix build 1223.4", "Nothing has run yet. MoonVane starts this session when one of the others is done."],
        ["#4231 Totals", "MoonVane couldn't start this session at its turn."],
      ] as const) {
        await page
          .locator(".kd-coordinator-overview")
          .getByRole("button", { name: new RegExp(`^${name}`) })
          .click();
        const chat = page.getByRole("region", { name: "Queued session" }).filter({ visible: true });
        await chat.getByText(says).waitFor();
        await page.screenshot({ path: resolve(shots, `queued-${says.length}-${mode}.png`) });
        // Nothing can be written to it, so it covers the message box: this is what a click there would hit.
        const covered = await page
          .getByRole("textbox", { name: "Message Claude" })
          .filter({ visible: true })
          .evaluate((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return document.elementFromPoint(x + width / 2, y + height / 2)?.closest(".kd-queue-chat") !== null;
          });
        expect(covered).toBe(true);
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
        await page.keyboard.press("Meta+1");
      }
      await page.close();
    },
  );

  it("keeps the overview's header in view while its cards scroll", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 460 }, reducedMotion: "reduce" });
    await page.addInitScript(installBridge, queuedSessions());
    await page.goto(url);
    await windowReady(page);
    await page.locator(".kd-sidebar").getByText("Coordinator · shop-web").click();
    const tools = page.getByRole("button", { name: "Maximize", exact: true });
    await tools.waitFor();
    const scrolled = await page.locator(".kd-session-stage-pane:visible").evaluate((pane) => {
      pane.scrollTo(0, pane.scrollHeight);
      return pane.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(100);
    await page.screenshot({ path: resolve(shots, "overview-scrolled.png") });
    // What a click on it would hit.
    const hit = await tools.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    });
    expect(hit).toBe(true);
    await page.close();
  });
});

describe("a coordinator that the 5-hour window holds back (CO10)", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("is raised for today by a key, with no serious or critical axe issues, in %s", async (mode, scheme) => {
    const page = await browser.newPage({
      viewport: { width: 900, height: 900 },
      colorScheme: scheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.clock.setFixedTime(clockAt(14, 9));
    await page.addInitScript(installBridge, windowFull(false));
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: "Raise for today" }).waitFor();
    await page.screenshot({ path: resolve(shots, `window-full-${mode}.png`) });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    const raised = () => page.evaluate(() => (window as unknown as { raised?: boolean }).raised === true);
    // A letter for the message as long as that has the focus.
    await page.keyboard.press("Meta+L");
    await page.keyboard.press("Shift+L");
    expect(await raised()).toBe(false);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+L");
    expect(await raised()).toBe(true);
    await page.close();
  });
});

describe("a session started from a handoff (CT8)", () => {
  it.each([700, 448])(
    "keeps the strip on top and the earlier phase's answer in view in a chat %i wide, with no serious or critical axe issues",
    async (width) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [
          {
            id: "1",
            title: "Cart total rounding",
            cwd: "/Users/me/work/shop-web",
            state: "running",
            startedAt: now,
            handoff: {
              file: "/Users/me/work/shop-web/docs/handoffs/2-to-3.md",
              phase: 2,
              tokens: 2100,
              from: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
              at: now - 3 * 60_000,
            },
          },
        ],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        answer:
          "Three: `card_declined`, `requires_action` and `network`.\n\nOnly `network` is retried.\n\n- Once\n- Then again",
        said: { "1": [scrolledHello(now, false)] },
      };
      await page.addInitScript(installBridge, data);
      await page.addInitScript((w) => {
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent = `.kd-column { flex: none; width: ${w}px; height: 784px; }`;
          document.head.append(style);
        });
      }, width);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const log = page.locator(".kd-chat:visible");
      const strip = page.locator(".kd-handoff-banner:visible");
      /** The part is whole inside the log. */
      const inView = (selector: string) =>
        log.evaluate((el, at) => {
          const part = el.querySelector(at)?.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return !!part && part.top >= box.top - 1 && part.bottom <= box.bottom + 1;
        }, selector);

      // Asked from among the older turns, the field comes into view, and so does the taller answer.
      await log.evaluate((el) => el.scrollTo(0, 0));
      await strip.getByRole("button", { name: "Ask phase 2" }).click();
      await expect.poll(() => inView(".kd-phase-ask-input")).toBe(true);
      await page.keyboard.type("Which error kinds can confirm() throw?");
      await page.keyboard.press("Enter");
      await log.getByRole("button", { name: "Add to this chat" }).waitFor();
      await expect.poll(() => inView(".kd-phase-ask")).toBe(true);
      expect(await strip.isVisible()).toBe(true);
      expect(await strip.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await log.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

      await page.addScriptTag({ content: axe.source });
      for (const colorScheme of ["dark", "light"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({
          path: resolve(shots, `ask-phase-${width}-${colorScheme === "dark" ? "mocha" : "latte"}.png`),
        });
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }

      // Added, the exchange is your next message, and its turn is gone.
      await log.getByRole("button", { name: "Add to this chat" }).click();
      await log.getByText("I asked phase 2's session: Which error kinds can confirm() throw?").waitFor();
      expect(await log.locator(".kd-phase-ask").count()).toBe(0);
      await page.close();
    },
  );
});

describe("the message box on your side (CT6)", () => {
  // The chat's width on the boards, forced on the column: the box and what stands over it follow it, not the window.
  it.each([448, 700])(
    "holds a queued message and its hints at %i, and keeps the newest output in view",
    async (width) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [
          { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
        ],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [cartHello(now, true)] },
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await page.getByRole("button", { name: /^Stop ?Esc/ }).waitFor();
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: 784px; }` });
      const box = page.getByRole("textbox", { name: "Message Claude" });
      const shoot = async (name: string) => {
        for (const mode of ["mocha", "latte"] as const) {
          await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
          await page
            .locator(".kd-column")
            .screenshot({ path: resolve(shots, `message-box-${name}-${width}-${mode}.png`) });
        }
      };
      const fromBottom = () =>
        page.locator(".kd-chat").evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
      await expect.poll(fromBottom).toBe(0);
      await box.fill("Check gift cards too, they skip the cart.");
      await box.press("Enter");
      await page.getByRole("button", { name: "Send now" }).waitFor();
      await expect.poll(fromBottom).toBe(0);
      await box.blur();
      // One line at rest, as on the board.
      expect((await box.boundingBox())?.height).toBeLessThan(30);
      await shoot("queued");
      expect(await page.locator(".kd-composer").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
      await box.fill("! npm run lint");
      await shoot("shell");
      // The text scrolls once it is 160px tall, and the band never takes the chat's last output with it.
      await box.fill("One more line\n".repeat(30));
      expect((await box.boundingBox())?.height).toBe(160);
      await expect.poll(fromBottom).toBe(0);
      // It grows when the chat gets narrower too, not only as you type.
      await box.fill("Check the gift cards too, they skip the cart today. ");
      await page.addStyleTag({ content: ".kd-column { width: 300px !important; }" });
      expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(false);
      await page.close();
    },
  );
});

describe("an empty session (CT10)", () => {
  // The trust card comes before the first message, so it stands in the sky.
  const trust = {
    id: "t1",
    kind: "trust",
    cwd: "/Users/me/work/shop-web",
    settings: { files: ["CLAUDE.md"], hooks: [], mcpServers: [], unreadable: [] },
  };
  // With all it can show and with nothing (no git, no earlier session), at the chat's widths; one as short as a split.
  it.each([
    [1200, 784, "full"],
    [700, 784, "full"],
    [700, 784, "nothing"],
    [448, 784, "full"],
    [448, 784, "nothing"],
    [300, 500, "full"],
    [700, 784, "card"],
  ] as const)(
    "draws the sky at %i by %i with %s, with no serious or critical axe issues",
    async (width, height, has) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [{ id: "1", title: "shop-web", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [{ ...cartHello(now, false), messages: [], cards: has === "card" ? [trust] : [] }] },
        ...(has === "full" ? { folder: cartFolder(now) } : {}),
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await page.getByRole("heading", { name: "What’s next in shop-web?" }).waitFor();
      if (has === "full") await page.getByRole("button", { name: "Continue Cart total rounding" }).waitFor();
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: ${height}px; }` });
      const box = page.getByRole("textbox", { name: "Message Claude" });
      if (has === "card") await page.getByRole("button", { name: /Trust and load/ }).waitFor();
      else await box.focus();
      const column = page.locator(".kd-column");
      expect(await column.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
      // Typing in a sky taller than its pane leaves it where the reader has scrolled it.
      await box.evaluate((el) => el.scrollIntoView({ block: "start" }));
      const scrolled = await column.evaluate((el) => el.scrollTop);
      await box.fill("Hi");
      expect(await column.evaluate((el) => el.scrollTop)).toBe(scrolled);
      await box.fill("");
      await column.evaluate((el) => el.scrollTo(0, 0));
      // The ground reaches the chat's foot, or stands under the rows once they scroll.
      const foot = await column.evaluate((el) => {
        const ground = el.querySelector(".kd-ground")?.getBoundingClientRect();
        return Math.abs((ground?.bottom ?? 0) + el.scrollTop - el.getBoundingClientRect().top - el.scrollHeight);
      });
      expect(foot).toBeLessThan(1);
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        await column.screenshot({ path: resolve(shots, `empty-session-${has}-${width}-${mode}.png`) });
        await page.addScriptTag({ content: axe.source });
        const results = (await page.evaluate("axe.run(document.querySelector('.kd-column'))")) as axe.AxeResults;
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }
      await page.close();
    },
  );
});

describe("the moon of an empty session (CT11)", () => {
  it.each([1200, 700, 448])("lands on the Spark beside Working in a chat %i wide", async (width) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    const data: BridgeData = {
      past,
      sessions: [{ id: "1", title: "shop-web", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, false), messages: [], subagents: [] }] },
      folder: cartFolder(now),
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await page
      .getByRole("button", { name: /shop-web/ })
      .first()
      .click();
    const box = page.getByRole("textbox", { name: "Message Claude" });
    await box.waitFor();
    await page.addStyleTag({
      content: `.kd-column { flex: none; width: ${width}px; height: 784px; } :root { --motion-send: 60000ms; --motion-rise: 50000ms; }`,
    });
    await box.fill("Gift cards skip the cart total. Fix it.");
    await box.press("Enter");
    await page.locator(".kd-sky-leaving").waitFor({ state: "attached" });
    await page.evaluate(`window.say({ type: "busy", busy: true })`);
    await page.locator(".kd-turn-state > .kd-spark").waitFor();
    const [flying, spark] = await page.locator(".kd-column").evaluate((column) => {
      for (const move of column.getAnimations({ subtree: true })) {
        if (move.effect?.getComputedTiming().duration !== 60_000) continue;
        move.pause();
        move.currentTime = 59_999;
      }
      return [".kd-sky-leaving .kd-spark-star", ".kd-turn-state .kd-spark-star"].map((at) => {
        const { left, top, width, height } = column.querySelector(at)?.getBoundingClientRect() ?? new DOMRect();
        return { x: left + width / 2, y: top + height / 2, width };
      });
    });
    expect(Math.abs((flying?.x ?? 0) - (spark?.x ?? 99))).toBeLessThan(0.5);
    expect(Math.abs((flying?.y ?? 0) - (spark?.y ?? 99))).toBeLessThan(0.5);
    expect(spark?.width).toBeGreaterThan(0);
    expect(Math.abs((flying?.width ?? 0) - (spark?.width ?? 99))).toBeLessThan(0.5);
    await page.close();
  });
});

describe("the message box in a short chat (issues 981 and 999)", () => {
  const card: Card = {
    id: "c",
    kind: "approval",
    tool: "Bash",
    detail: "npm run build && \\\n".repeat(60),
    rule: "Bash(npm run build:*)",
  };
  const handoff = {
    file: "/Users/me/work/shop-web/docs/handoffs/1-to-2.md",
    phase: 1,
    tokens: 900,
    from: "0",
    at: now,
  };
  const bottom = async (at: Locator) => {
    const b = await at.boundingBox();
    return (b?.y ?? 0) + (b?.height ?? 0);
  };
  const right = async (at: Locator) => {
    const b = await at.boundingBox();
    return (b?.x ?? 0) + (b?.width ?? 0);
  };
  const pasteInto = (box: Locator, base64: string, type = "image/png") =>
    box.evaluate(
      (el, { base64, type }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File([bytes], "shot", { type }));
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      },
      { base64, type },
    );
  /** Queued messages are down to a line each, with a whole one in sight. */
  const expectOneLine = async (queued: Locator) => {
    const first = queued.getByRole("listitem").first();
    expect((await first.boundingBox())?.height).toBeLessThan(40);
    expect(await bottom(first)).toBeLessThanOrEqual(await bottom(queued));
  };
  /** Send stands whole inside the box, and the box inside the chat. */
  const expectSendInBox = async (page: Page) => {
    const [send, frame] = await Promise.all([
      page.getByRole("button", { name: /^Send ?↵/ }).boundingBox(),
      page.locator(".kd-composer-frame").boundingBox(),
    ]);
    expect(send?.y ?? 0).toBeGreaterThan(frame?.y ?? 0);
    expect(await bottom(page.locator(".kd-composer-frame"))).toBeLessThan(await bottom(page.locator(".kd-column")));
  };
  /** The card shows all its answers, on two rows too, and the first line of the command they are for. */
  const expectAsks = async (page: Page) => {
    const [slot, command, answers] = await Promise.all([
      page.locator(".kd-band-slot").boundingBox(),
      page.locator(".kd-band .kd-card-detail").boundingBox(),
      page.locator(".kd-band .kd-card-actions").boundingBox(),
    ]);
    const top = slot?.y ?? 0;
    expect(command?.y ?? 0).toBeGreaterThan(top);
    expect((answers?.y ?? 0) - (command?.y ?? 0)).toBeGreaterThan(24);
    expect((answers?.y ?? 0) + (answers?.height ?? 0)).toBeLessThanOrEqual(top + (slot?.height ?? 0));
  };
  /** In a short or narrow chat the handoff strip is a button high, with its buttons beside the words. */
  const expectStripInLine = async (page: Page, width: number, height: number) => {
    if (height > 480 && width > 540) return;
    expect((await page.locator(".kd-handoff-banner").boundingBox())?.height).toBeLessThan(48);
  };
  /** A session at work, with the card and a handoff banner unless nothing waits. */
  const running = (waits: string): BridgeData => {
    const cards = waits === "nothing" ? [] : [card];
    return {
      past,
      sessions: [
        {
          id: "1",
          title: "Cart total rounding",
          cwd: "/Users/me/work/shop-web",
          state: "running",
          startedAt: now,
          ...(cards.length ? { handoff } : {}),
        },
      ],
      waiting: cards.map((c) => ({ sessionId: "1", since: now - 5 * 60_000, card: c })),
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards }] },
    };
  };
  it.each([
    [448, 350, "nothing"],
    [700, 350, "nothing"],
    [280, 350, "an approval under a banner"],
    [448, 350, "an approval under a banner"],
    [700, 350, "an approval under a banner"],
    // Just above and below the height where the queued messages and the images go to one line.
    [280, 480, "an approval under a banner"],
    [448, 480, "an approval under a banner"],
    [280, 481, "an approval under a banner"],
    [448, 481, "an approval under a banner"],
  ] as const)(
    "keeps Send in sight at %i by %i with %s waiting, queued messages and a long draft",
    async (width, height, waits) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      await page.addInitScript(installBridge, running(waits));
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const box = page.getByRole("textbox", { name: "Message Claude" });
      const queued = page.getByRole("list", { name: "Queued messages" });
      for (const [i, text] of ["Check gift cards too.", "Then run the refund tests.", "Say what changed."].entries()) {
        await box.fill(text);
        await box.press("Enter");
        await queued.getByRole("listitem").nth(i).waitFor();
      }
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: ${height}px; }` });
      await box.fill(Array.from({ length: 10 }, (_, i) => `Line ${i + 1} of the draft`).join("\n"));
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        const name = `message-box-short-${waits.replaceAll(" ", "-")}-${width}x${height}-${mode}.png`;
        await page.locator(".kd-column").screenshot({ path: resolve(shots, name) });
      }
      const column = await bottom(page.locator(".kd-column"));
      const frame = await bottom(page.locator(".kd-composer-frame"));
      expect(await bottom(page.locator(".kd-composer"))).toBeLessThanOrEqual(column);
      expect(frame).toBeLessThan(column);
      expect(await bottom(page.getByRole("button", { name: /^Send ?↵/ }))).toBeLessThan(frame);
      expect(await bottom(box)).toBeLessThan(frame);
      if (waits === "nothing") {
        // The queued messages give way before the text loses a line, and keep about one of theirs.
        expect((await box.boundingBox())?.height).toBeCloseTo(160, 0);
        expect((await queued.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      } else {
        await expectStripInLine(page, width, height);
        if (height <= 480) await expectOneLine(queued);
        // The buttons never squeeze the first message's words out of sight.
        else expect(await bottom(queued.locator(".kd-queued-words").first())).toBeLessThanOrEqual(await bottom(queued));
        await expectAsks(page);
      }
      // Attach files never squeezes the text to a word a line.
      expect((await box.boundingBox())?.width).toBeGreaterThan(60);
      // A pasted image stays in sight too, with the button that removes it.
      await pasteInto(box, await picture(page));
      const remove = page.getByRole("button", { name: "Remove pasted image 1" });
      await remove.waitFor();
      await page.locator(".kd-column").screenshot({
        path: resolve(shots, `message-box-short-image-${waits.replaceAll(" ", "-")}-${width}x${height}.png`),
      });
      expect(await bottom(remove)).toBeLessThanOrEqual(await bottom(page.locator(".kd-attachments")));
      expect(await bottom(page.getByRole("button", { name: /^Send ?↵/ }))).toBeLessThan(column);
      expect(await right(remove)).toBeLessThanOrEqual(await right(page.locator(".kd-attachments")));
      expect((await box.boundingBox())?.width).toBeGreaterThan(60);
      if (waits !== "nothing") await expectAsks(page);
      // Nor does saying why another one didn't go in push Send out.
      await pasteInto(box, btoa("not a picture"), "image/tiff");
      await page.locator(".kd-composer").getByRole("alert").waitFor();
      await page.locator(".kd-column").screenshot({
        path: resolve(shots, `message-box-short-error-${waits.replaceAll(" ", "-")}-${width}x${height}.png`),
      });
      await expectSendInBox(page);
      await page.close();
    },
  );
});

/** A 320×180 picture, drawn by the browser. */
const picture = (page: Page) =>
  page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 180 });
    canvas.getContext("2d")?.fillRect(0, 0, 320, 90);
    return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
  });

describe("your side of the chat", () => {
  it.each([1200, 700, 560, 448])("holds a picture, code and a long output in a chat %d wide", async (width) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1600 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const value = await picture(page);
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          yoursHello(printed("o3", Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join("\n"), 0), {
            id: "u4",
            role: "user",
            parts: [
              { type: "image", source: { type: "data", mimeType: "image/png", value } },
              { type: "text", content: `\`\`\`ts\nconst total = ${"round(order) + ".repeat(8)}0;\n\`\`\`` },
            ],
          }),
        ],
      },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: "View Image 1" }).waitFor();
    await openOlder(page);
    await page.addStyleTag({ content: `.kd-chat { flex-basis: auto; width: ${width}px; }` });
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.locator(".kd-chat").screenshot({ path: resolve(shots, `chat-yours-${width}-${mode}.png`) });
    }
    const sides = await page
      .locator(".kd-turn-mine")
      .evaluateAll((els) => els.map((el) => el.scrollWidth > el.clientWidth));
    expect(sides).not.toContain(true);
    const output = await page.locator(".kd-command-output").last().boundingBox();
    expect(output?.height).toBe(240);

    // Rewind and Copy show once the keyboard reaches them, and work from there.
    const actions = page.locator(".kd-mine-actions").first();
    await page.mouse.move(0, 0);
    await page.getByLabel("Message Claude").focus();
    expect(await actions.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    // Hidden, they leave the pointer to what stands under them, such as a command's output.
    expect(await actions.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
    // A key first, so the focus counts as the keyboard's.
    await page.keyboard.press("Shift+Tab");
    await actions.getByRole("button", { name: "Copy" }).focus();
    expect(await actions.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await page.keyboard.press("Enter");
    await page.getByText(/^(Copied|Couldn't copy) your message/).waitFor();
    await page.close();
  });
});

describe.each([
  ["mocha", "dark", ["rgb(235, 160, 172)", "rgb(186, 194, 222)", "rgb(180, 190, 254)"]],
  ["latte", "light", ["rgb(201, 37, 60)", "rgb(92, 95, 119)", "rgb(78, 94, 208)"]],
] as const)("a code block in the chat in %s", (mode, colorScheme, [parameter, doc, property]) => {
  it("takes the code roles, its parameters and comments in the bundled italic", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
    });
    const code = [
      "/** Splits a harvest into pallets. */",
      "export function split(harvest: Harvest, most = 48): Pallet[] {",
      '  if (harvest.crates.length === 0) throw new Error("No crates");',
      "  // Soft fruit goes first.",
      "  return chunk(harvest.crates, most);",
      "}",
    ].join("\n");
    const change = "-const most = 40;\n+const most = 48;";
    await page.addInitScript(installBridge, {
      past,
      sessions: [{ id: "1", title: "Pallet size", cwd: "/Users/me/work/orchard", state: "running", startedAt: now }],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          yoursHello({
            id: "a9",
            role: "assistant",
            parts: [{ type: "text", content: `\`\`\`ts\n${code}\n\`\`\`\n\n\`\`\`diff\n${change}\n\`\`\`` }],
          }),
        ],
      },
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Control+1");
    const block = page.locator(".kd-code-block", { hasText: "Splits a harvest" });
    const token = (kind: string) => block.locator(`.kd-code[data-kind="${kind}"]`).first();
    const styleOf = (kind: string) =>
      token(kind).evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).fontStyle]);
    await token("parameter").waitFor();
    expect(await styleOf("parameter")).toEqual([parameter, "italic"]);
    expect(await styleOf("doc")).toEqual([doc, "italic"]);
    expect(await styleOf("property")).toEqual([property, "normal"]);
    // Drawn by the font's own italic, not the upright slanted by the browser.
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() =>
        [...document.fonts].some(
          (f) => /JetBrains Mono/.test(f.family) && f.style === "italic" && f.status === "loaded",
        ),
      ),
    ).toBe(true);
    await block.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(shots, `chat-code-${mode}.png`) });
    await page.close();
  });
});

describe("the dialogs the chat opens", () => {
  it("fills the window with a code block but for a margin, and fits the image viewer to its image", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const value = await picture(page);
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          yoursHello({
            id: "u4",
            role: "user",
            parts: [
              { type: "image", source: { type: "data", mimeType: "image/png", value } },
              { type: "text", content: "```ts\nconst total = round(order);\n```" },
            ],
          }),
        ],
      },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    const shoot = async (name: string) => {
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        await page.screenshot({ path: resolve(shots, `${name}-${mode}.png`) });
      }
    };

    await page
      .locator(".kd-code-block", { hasText: "const total = round(order)" })
      .last()
      .getByRole("button", { name: /^Open/ })
      .click();
    const preview = page.getByRole("dialog", { name: "File preview" });
    await preview.waitFor();
    await shoot("code-preview");
    // --space-8 (32px) on every side, and the bar runs from edge to edge inside the 1px frame.
    expect(await preview.boundingBox()).toEqual({ x: 32, y: 32, width: 1376, height: 836 });
    expect(await preview.locator(".kd-preview-bar").boundingBox()).toMatchObject({ x: 33, y: 33, width: 1374 });
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });

    await page.getByRole("button", { name: "View Image 1" }).click();
    const viewer = page.getByRole("dialog", { name: "Image 1" });
    await viewer.waitFor();
    await shoot("image-viewer");
    // The 320px image and the frame, with none of the library's padding between them.
    expect((await viewer.boundingBox())?.width).toBe(322);
    await page.close();
  });
});

describe("what waits on you, over the message box (CT7)", () => {
  const options = ["Leave them", "Correct on resend", "Correct them all", "Ask each customer"].map((label) => ({
    label,
    description: "They keep the amounts the customer saw.",
  }));
  const cards: Record<string, Card> = {
    approval: {
      id: "c",
      kind: "approval",
      tool: "Bash",
      detail: "rm -rf .next && npm run build",
      rule: "Bash(npm run build:*)",
    },
    long: { id: "c", kind: "approval", tool: "Bash", detail: "npm run build && \\\n".repeat(60), rule: null },
    question: {
      id: "c",
      kind: "question",
      questions: [
        {
          question: "What should happen to receipts you already sent?",
          header: "Old receipts",
          multiSelect: false,
          options,
        },
      ],
    },
    trust: {
      id: "c",
      kind: "trust",
      cwd: "/Users/me/work/shop-web",
      settings: {
        files: [".claude/settings.json", ".mcp.json"],
        hooks: Array.from({ length: 25 }, (_, i) => ({
          event: "PostToolUse",
          matcher: "Edit",
          command: `npm run format -- ${i}`,
        })),
        mcpServers: [{ name: "shop-db", run: "npx shop-db-mcp" }],
        unreadable: [],
      },
    },
  };
  const phaseDone: PhaseDone = {
    phase: 2,
    name: "Receipts",
    plan: null,
    file: "docs/plan.md",
    ticked: true,
    tests: { command: "npm test", result: "ran", count: null, at: now - 60_000 },
    uncommitted: 0,
    pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
    tokens: 612_000,
  };
  // The chat's width on the boards, forced on the column: the band follows it, not the window.
  it.each([...Object.keys(cards), "phase"].flatMap((name) => [448, 700].map((width) => [name, width] as const)))(
    "keeps the answers of a %s in view at %i, in at most 60%% of the chat",
    async (name, width) => {
      const card = cards[name];
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [
          { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
        ],
        waiting: card ? [{ sessionId: "1", since: now - 5 * 60_000, card }] : [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [{ ...cartHello(now, card !== undefined), cards: card ? [card] : [] }] },
        phasesDone: card ? {} : { "1": phaseDone },
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const band = page.locator(".kd-band-slot");
      await band.locator(".kd-band").waitFor();
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: 784px; }` });
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        await page.locator(".kd-column").screenshot({ path: resolve(shots, `band-${name}-${width}-${mode}.png`) });
      }
      const seen = await band.evaluate((el) => {
        const at = el.getBoundingClientRect();
        const last = [...el.querySelectorAll("button")].at(-1)?.getBoundingClientRect();
        return {
          height: at.height,
          wide: el.scrollWidth > el.clientWidth,
          under: (last?.bottom ?? Infinity) - at.bottom,
        };
      });
      expect(seen.height).toBeLessThanOrEqual(0.6 * 784 + 1);
      expect(seen.wide).toBe(false);
      expect(seen.under).toBeLessThanOrEqual(0);
      await page.close();
    },
  );
});

describe("what moves in the chat (CT11)", () => {
  const approval: Card = { id: "c", kind: "approval", tool: "Bash", detail: "npm run build", rule: null };

  /** The chat with Claude at work or waiting on a card, how often something was set moving, and what still moves. */
  async function chat(waits: boolean, reducedMotion: "reduce" | "no-preference") {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: waits ? [{ sessionId: "1", since: now - 5 * 60_000, card: approval }] : [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: waits ? [approval] : [] }] },
    };
    await page.addInitScript(`
      window.chatMoves = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...how) {
        window.chatMoves++;
        return animate.apply(this, how);
      };`);
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await page
      .getByRole("button", { name: /Cart total rounding/ })
      .first()
      .click();
    await page
      .locator(waits ? ".kd-band" : ".kd-receipt-row")
      .first()
      .waitFor();
    return {
      page,
      moves: () => page.evaluate<number>("window.chatMoves"),
      moving: () =>
        page
          .locator(".kd-column")
          .evaluate((column) => column.getAnimations({ subtree: true }).map((a) => a.playState)),
    };
  }

  it("is nothing for what was there when the chat opened, nor while a card waits, the spinner included", async () => {
    const { page, moves, moving } = await chat(true, "no-preference");
    await expect.poll(moving).toEqual([]);
    expect(await moves()).toBe(0);
    await page.close();
  }, 60_000);

  /** Claude's turn ends, told as the session tells it: that it isn't busy first, then the messages. */
  async function end(page: Page) {
    const { messages } = cartHello(now, false);
    for (const msg of [
      { type: "busy", busy: false },
      { type: "agui", chunk: { type: "MESSAGES_SNAPSHOT", messages } },
    ])
      await page.evaluate(`window.say(${JSON.stringify(msg)})`);
    await page.getByText("Done in 14 min").waitFor();
  }

  it("is nothing at all with reduced motion, also when the turn ends", async () => {
    const { page, moves, moving } = await chat(false, "reduce");
    await end(page);
    expect([await moves(), await moving()]).toEqual([0, []]);
    await page.close();
  }, 60_000);

  // Scrolled to its end, and in a window tall enough for all of it.
  it.each([900, 3000])(
    "is the turn that folds, from where it stood in a window %i tall",
    async (height) => {
      const { page } = await chat(false, "no-preference");
      await page.setViewportSize({ width: 1440, height });
      await page.addStyleTag({ content: ":root { --motion-band: 60000ms; }" });
      await page.evaluate(`window.say(${JSON.stringify(cartHello(now, false))})`);
      await page.getByText("Done in 14 min").waitFor();
      const top = (at: string) => page.locator(at).evaluate((el) => el.getBoundingClientRect().top);
      await page.locator(".kd-chat").evaluate((log) => log.scrollTo(0, log.scrollHeight));
      const stood = await top('[data-turn="u3"]');
      const box = page.getByRole("textbox", { name: "Message Claude" });
      await box.fill("Now the refunds");
      await box.press("Enter");
      const leaving = '.kd-chat[data-leaving] > [data-turn="u3"]';
      await page.locator(leaving).waitFor();
      expect(Math.abs((await top(leaving)) - stood)).toBeLessThan(1);
      await page.close();
    },
    60_000,
  );

  // A short turn takes you to the log's end, which moves as the strip goes and the box shows all of your draft again.
  it.each([false, true])(
    "is the log on Jump to latest, which lands as without a glide (short: %s)",
    async (short) => {
      const over = scrolledHello(now, false);
      if (short)
        over.messages.splice(-1, 1, { id: "a3", role: "assistant", parts: [{ type: "text", content: "Fixed." }] });
      const landed: number[] = [];
      for (const reducedMotion of ["reduce", "no-preference"] as const) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
        const data: BridgeData = {
          past,
          sessions: [
            { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
          ],
          waiting: [],
          inbox: { state: "signed-out" },
          diffs: [],
          said: { "1": [scrolledHello(now, true)] },
        };
        await page.addInitScript(installBridge, data);
        await page.goto(url);
        await page
          .getByRole("button", { name: /Cart total rounding/ })
          .first()
          .click();
        await page.addStyleTag({ content: ".kd-column { flex: none; width: 700px; height: 784px; }" });
        await page.getByRole("button", { name: /^Do shipping and discounts/ }).click();
        if (short) await page.getByRole("textbox", { name: "Message Claude" }).fill("one\ntwo\nthree\nfour\nfive\nsix");
        const log = page.locator(".kd-chat").first();
        await log.evaluate((el) => el.scrollTo(0, 80));
        await page.evaluate(`window.say(${JSON.stringify(over)})`);
        await page.getByRole("button", { name: "Jump to latest" }).click();
        const place = () => log.evaluate((el) => Math.round(el.scrollTop));
        const first = await place();
        if (reducedMotion === "reduce") {
          await drawn(page);
          landed.push(await place());
        } else {
          await expect.poll(place).toBe(landed[0]);
          expect(first).toBeLessThan(landed[0] ?? 0);
        }
        await expect.poll(() => page.locator(".kd-missed").count()).toBe(0);
        await page.close();
      }
    },
    60_000,
  );

  it("is nothing of the receipt when the turn ends in a log that follows its end", async () => {
    const { page } = await chat(false, "no-preference");
    await page.addStyleTag({ content: ":root { --motion-band: 60000ms; }" });
    await end(page);
    const under = page.locator(".kd-result + *").last();
    expect(await under.evaluate((el) => el.getAnimations().length)).toBe(0);
    await page.close();
  }, 60_000);

  it("is the turn's end, with the receipt under the result line from its first frame to its last", async () => {
    const { page } = await chat(false, "no-preference");
    // Tall enough for the whole log, so it doesn't scroll.
    await page.setViewportSize({ width: 1440, height: 3000 });
    await page.addStyleTag({ content: ":root { --motion-band: 60000ms; }" });
    await end(page);
    const gaps = await page
      .locator(".kd-result")
      .last()
      .evaluate((result) => {
        const under = result.nextElementSibling;
        const moves = [result, under].flatMap((el) => el?.getAnimations() ?? []);
        return [0, 30_000, 59_999].map((at) => {
          for (const move of moves) move.currentTime = at;
          const cut = Number.parseFloat(getComputedStyle(result).clipPath.split(" ")[2] ?? "0");
          const edge = result.getBoundingClientRect().bottom - cut;
          return Math.round((under?.getBoundingClientRect().top ?? 0) - edge);
        });
      });
    expect(gaps).toEqual([12, 12, 12]);
    await page.close();
  }, 60_000);
});

describe("a session that is starting", () => {
  // Connected, but Claude Code hasn't said it runs on the subscription yet: the view shows its starting state.
  const data: BridgeData = {
    past,
    sessions: [{ id: "1", title: "checkout-ui", cwd: "/Users/me/Projects/shop/web", state: "running", startedAt: now }],
    said: {
      "1": [
        {
          type: "hello",
          context: { cwd: "/Users/me/Projects/shop/web", forkOf: null, sessionId: null },
          auth: "starting",
          threadId: "t1",
          messages: [],
          cards: [],
          openScreens: [],
          busy: false,
          handover: null,
          stopped: false,
        },
      ],
    },
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
  };

  it.each([
    ["mocha", "dark", 1000],
    ["mocha", "dark", 700],
    ["latte", "light", 1000],
    ["latte", "light", 700],
  ] as const)(
    "lays the starting state over the whole session view and the plan strip in %s (%s) at %ipx, the view under it taking no keys until it lifts",
    async (mode, colorScheme, width) => {
      const page = await browser.newPage({
        viewport: { width, height: 700 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const view = page.locator("[data-session='1'] .kd-session-view");
      const card = view.locator(".kd-starting");
      await card.waitFor();
      await page.screenshot({ path: resolve(shots, `window-session-starting-${width}-${mode}.png`) });
      const [box, split, scrim, over] = await Promise.all([
        view.boundingBox(),
        view.locator(".kd-session-split").boundingBox(),
        view.locator(".kd-session-starting").boundingBox(),
        card.boundingBox(),
      ]);
      if (!box || !split || !scrim || !over) throw new Error("the starting session view isn't shown");
      // The chat keeps the view's whole width under the starting state, which covers it and sits in its middle.
      expect(split).toEqual(box);
      expect(scrim).toEqual(box);
      expect(Math.abs(over.x + over.width / 2 - (box.x + box.width / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs(over.y + over.height / 2 - (box.y + box.height / 2))).toBeLessThanOrEqual(1);
      expect(await view.locator(".kd-session-split").evaluate((el: HTMLElement) => el.inert)).toBe(true);
      // The plan strip above the view is outside it, so it has a scrim of its own: Hand off is under it and takes no
      // click or focus until the session is ready.
      const strip = page.getByRole("region", { name: "Plan", includeHidden: true });
      const handOff = strip.locator("button", { hasText: "Hand off" });
      const hit = () =>
        handOff.evaluate((el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
      expect(await strip.evaluate((el: HTMLElement) => el.inert)).toBe(true);
      expect(await hit()).toBe(false);
      const [stripScrim, viewScrim] = await Promise.all([
        strip.evaluate((el) => getComputedStyle(el, "::after").backgroundColor),
        view.locator(".kd-session-starting").evaluate((el) => getComputedStyle(el).backgroundColor),
      ]);
      expect(stripScrim).toBe(viewScrim);
      // Once Claude Code is ready, the starting state lifts, and focus stays out of the message box.
      await page.evaluate('say({ type: "auth", auth: "subscription" })');
      await card.waitFor({ state: "detached" });
      expect(await page.evaluate("document.activeElement?.matches('main')")).toBe(true);
      expect(await strip.evaluate((el: HTMLElement) => el.inert)).toBe(false);
      expect(await hit()).toBe(true);
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      await page.close();
      expect(errors).toEqual([]);
      expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    },
    60_000,
  );

  // A plan session, so the Plan pane shows beside the view, with a handoff main would write.
  const planned: BridgeData = {
    ...data,
    plans: {
      "1": {
        file: "docs/plan.md",
        path: "/Users/me/Projects/shop/web/docs/plan.md",
        title: "Checkout rewrite",
        phases: ["Map the cart", "Payment service", "Checkout UI"].map((name, i) => ({
          number: i + 1,
          name,
          done: i < 1,
        })),
        current: 2,
        handoffs: [{ number: 1, file: "/Users/me/Projects/shop/web/docs/handoffs/1-to-2.md", tokens: 318_000 }],
        error: null,
      },
    },
    handoff: {
      file: "/Users/me/Projects/shop/web/docs/handoffs/2-to-3.md",
      title: "Checkout rewrite",
      from: 2,
      to: 3,
      outline: {
        goal: "Rewrite checkout as three steps.",
        done: "Added idempotency keys to PaymentGateway.",
        decisions: [],
        didntWork: [],
        next: ["Build the Checkout UI step."],
        readFirst: ["src/payments/gateway.ts"],
        questions: [],
      },
      checks: {
        branch: "checkout/payments",
        commit: "a41c9e2",
        uncommitted: 0,
        tokens: 612_000,
        tests: { command: "npm test", result: "passed", count: 212, at: now - 60_000 },
        pull: null,
      },
    },
  };

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "keeps the handoff sheet shut and the Plan pane under the scrim in %s (%s) until the session is ready",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1200, height: 700 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, planned);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const view = page.locator("[data-session='1'] .kd-session-view");
      const card = view.locator(".kd-starting");
      await card.waitFor();
      const pane = page.locator(".kd-plan-pane");
      await pane.waitFor();
      await page.screenshot({ path: resolve(shots, `window-session-starting-plan-${mode}.png`) });
      // Beside the pane the view is narrower than the card's own width, so the card keeps the view's inset either side.
      const [box, over, inset] = await Promise.all([
        view.boundingBox(),
        card.boundingBox(),
        // --space-6, resolved: the card's padding is the same token.
        card.evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingLeft)),
      ]);
      if (!box || !over) throw new Error("the starting session view isn't shown");
      expect(over.x - box.x).toBeCloseTo(inset, 0);
      expect(box.x + box.width - (over.x + over.width)).toBeCloseTo(inset, 0);
      // Each handoff the sheet asks main for, counted as it is asked, so a key that did nothing shows at once.
      await page.evaluate(`{
        window.handoffWrites = 0;
        const write = window.moonvane.handoff.write;
        window.moonvane.handoff.write = (id) => (window.handoffWrites++, write(id));
      }`);
      const writes = () => page.evaluate("window.handoffWrites");

      // The Plan pane sits beside the view, outside it, so it has a scrim of its own and takes no clicks.
      expect(await pane.evaluate((el: HTMLElement) => el.inert)).toBe(true);
      const [paneScrim, viewScrim] = await Promise.all([
        pane.evaluate((el) => getComputedStyle(el, "::after").backgroundColor),
        view.locator(".kd-session-starting").evaluate((el) => getComputedStyle(el).backgroundColor),
      ]);
      expect(paneScrim).toBe(viewScrim);
      // ⇧⌘H, a window key, opens no sheet while the session starts.
      await page.keyboard.press("Meta+Shift+h");
      expect(await writes()).toBe(0);
      // Nor does Hand off in the menu of its row, the plan's, which is off.
      await page
        .getByRole("navigation", { name: "Sessions" })
        .getByRole("button", { name: /Checkout rewrite/ })
        .click({
          button: "right",
        });
      const item = page.getByRole("menuitem", { name: /^Hand off/ });
      expect(await item.getAttribute("aria-disabled")).toBe("true");
      await item.click({ force: true });
      expect(await writes()).toBe(0);
      await page.keyboard.press("Escape");
      await item.waitFor({ state: "detached" });

      // Once Claude Code is ready, the pane takes clicks again and ⇧⌘H opens the sheet.
      await page.evaluate('say({ type: "auth", auth: "subscription" })');
      await card.waitFor({ state: "detached" });
      expect(await pane.evaluate((el: HTMLElement) => el.inert)).toBe(false);
      await page.keyboard.press("Meta+Shift+h");
      await page.getByRole("dialog", { name: /Hand off/ }).waitFor();
      expect(await writes()).toBe(1);
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});
