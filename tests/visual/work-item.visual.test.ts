import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import {
  itemData as data,
  FOLLOWS,
  HELLO,
  ITEMS,
  LONG_DESCRIPTION,
  MOVED,
  session,
  story,
  WAITS,
  work,
} from "../../src/renderer/example/item-data.js";
import { pickMore } from "./more.js";
import { settingsStub } from "./settings-bridge.js";
import { windowReady } from "./window-ready.js";

/**
 * Opens the example items of the DevOps mockups (boards item, item-bug, item-task and item-thin, that one read only)
 * from My work in the built window, and a comment on one (board item-send), screenshots each to dist/screenshots and
 * runs axe over it.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4185, strictPort: false },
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

const openStory = async (window: Page) => {
  await window.locator(".kd-list").getByRole("button", { name: story.title, exact: true }).click({ button: "right" });
  await window.getByRole("menu").getByRole("menuitem", { name: "Open" }).click();
};

const SIZES = [
  { width: 900, height: 812 },
  { width: 1440, height: 900 },
  { width: 3440, height: 1440 },
];

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "shows each kind of item in %s, from 900 px to ultrawide, without a serious axe issue",
  async (mode, colorScheme) => {
    const wrong: string[] = [];
    const devOps = async (shown: BridgeData) => {
      const window = await browser.newPage({
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      window.on("pageerror", (e) => wrong.push(e.message));
      await window.addInitScript(installBridge, shown);
      await window.goto(url);
      await windowReady(window);
      await window.keyboard.press("Meta+Shift+d");
      await window.addScriptTag({ content: axe.source });
      return window;
    };
    const check = async (window: Page, name: string, of = "html") => {
      const results = (await window.evaluate(`axe.run("${of}")`)) as axe.AxeResults;
      for (const v of results.violations)
        if (v.impact === "serious" || v.impact === "critical")
          wrong.push(`${name}: ${v.id} ${v.nodes.map((n) => n.target).join(", ")}`);
    };
    const shoot = async (window: Page, name: string) => {
      for (const size of SIZES) {
        await window.setViewportSize(size);
        await window.screenshot({ path: resolve(shots, `${name}-${size.width}-${mode}.png`) });
        const spills = await window.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (spills) wrong.push(`${name} is wider than ${size.width}`);
        await check(window, `${name} ${size.width}`);
      }
      await window.setViewportSize({ width: 1440, height: 900 });
    };
    const window = await devOps(data);
    await window.setViewportSize({ width: 3440, height: 1440 });
    await window.getByText("The customer is never charged twice").waitFor();
    // Text beside the list can be marked while the keys stay with the list.
    await window.getByText("When a card is declined for a temporary reason").click({ clickCount: 3 });
    expect(await window.evaluate(() => getSelection()?.toString())).toContain("When a card is declined");
    expect(await window.evaluate(() => document.activeElement?.textContent)).toBe(ITEMS.item.title);
    await window.evaluate(() => getSelection()?.empty());
    await window.screenshot({ path: resolve(shots, `my-work-3440-${mode}.png`) });
    await check(window, "my work");
    await window.setViewportSize({ width: 1440, height: 900 });
    for (const [name, item] of Object.entries(ITEMS)) {
      if (item.id === story.id) await openStory(window);
      else await window.getByRole("button", { name: item.title }).press("Enter");
      await window.getByRole("complementary", { name: "Details" }).waitFor({ state: "attached" });
      await shoot(window, name);
      if (name === "item") {
        await window.keyboard.press("r");
        await window.keyboard.type("@jo");
        const people = window.getByRole("listbox", { name: "People" });
        // Who is on the item comes by the name it shows, before the rest of the team.
        expect(await people.getByRole("option").allInnerTexts()).toEqual([
          "JB\nJonas B.",
          "JE\nJohanna Ek",
          "JF\nJon Falk",
        ]);
        await window.screenshot({ path: resolve(shots, `item-mention-1440-${mode}.png`) });
        await check(window, "the people to name");
        await window.keyboard.press("ArrowDown");
        await window.keyboard.press("Enter");
        expect(await window.getByRole("textbox").inputValue()).toBe("@Johanna Ek ");
        await people.waitFor({ state: "detached" });
        // Nobody to pick, so ↵ is the field's.
        await window.keyboard.type("@nobody");
        await window.keyboard.press("Enter");
        expect(await window.getByRole("textbox").inputValue()).toBe("@Johanna Ek @nobody\n");
        await window.keyboard.type("@Jon");
        await people.waitFor();
        // Esc closes the list, and only then leaves the field; ⌘↵ posts what is written, also over the list.
        await window.keyboard.press("Escape");
        await people.waitFor({ state: "detached" });
        expect(await window.evaluate(() => document.activeElement?.tagName)).toBe("TEXTAREA");
        await window.keyboard.type(" @mi");
        await people.waitFor();
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("dialog", { name: "Comment on #9012" }).getByText("Johanna Ek, who gets").waitFor();
        await window.keyboard.press("Escape");
        await window.getByRole("textbox").fill("");
        // # finds items and ! pull requests, by their words or number.
        await window.keyboard.type("As in #card");
        const found = window.getByRole("listbox", { name: "Work items" });
        await found.getByRole("option").first().waitFor();
        expect(await found.getByRole("option").count()).toBe(2);
        await window.screenshot({ path: resolve(shots, `item-link-1440-${mode}.png`) });
        await check(window, "the items to link");
        await window.keyboard.press("ArrowDown");
        await window.keyboard.press("Enter");
        expect(await window.getByRole("textbox").inputValue()).toBe("As in #9052 ");
        await window.keyboard.type("and !1493");
        await window
          .getByRole("listbox", { name: "Pull requests" })
          .getByText("Retry declined card payments")
          .waitFor();
        await window.screenshot({ path: resolve(shots, `item-link-pull-1440-${mode}.png`) });
        await window.keyboard.press("Tab");
        // ↵ before the list has the whole number doesn't pick what its first digits found.
        await window.keyboard.type("#9052");
        await found.getByRole("option", { name: /9052/ }).waitFor();
        await window.keyboard.type("1");
        await window.keyboard.press("Enter");
        expect(await window.getByRole("textbox").inputValue()).toMatch(/ #90521\n?$/);
        await window.getByRole("textbox").fill("As in #9052 and !1493 ");
        // What comes after a number is the sentence, so ↵ is the field's.
        await window.keyboard.type("too");
        await window.getByRole("listbox").waitFor({ state: "detached" });
        await window.keyboard.press("Enter");
        expect(await window.getByRole("textbox").inputValue()).toBe("As in #9052 and !1493 too\n");
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("dialog").getByText("!1493 Retry declined card payments").waitFor();
        await window.screenshot({ path: resolve(shots, `item-link-send-1440-${mode}.png`) });
        await window.keyboard.press("Escape");
        await window.getByRole("textbox").fill("");
        await window.keyboard.type("@Anna L. in the customer’s. The order keeps the language they checked out in.");
        await window.screenshot({ path: resolve(shots, `item-reply-1440-${mode}.png`) });
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("dialog", { name: "Comment on #9012" }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-send-1440-${mode}.png`) });
        await check(window, "the sheet");
        await window.keyboard.press("Escape");
        await window.keyboard.press("Escape");
        await window.keyboard.press("m");
        await window.getByRole("menuitem", { name: /Resolved/ }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-move-1440-${mode}.png`) });
        await check(window, "the states");
        await window.keyboard.press("3");
        // In the sheet too, where Esc closes the list alone.
        await window.getByRole("textbox", { name: "Comment" }).fill("Tested, @jo");
        await people.waitFor();
        await window.screenshot({ path: resolve(shots, `item-moving-mention-1440-${mode}.png`) });
        await window.keyboard.press("Escape");
        await people.waitFor({ state: "detached" });
        await window.getByRole("textbox", { name: "Comment" }).fill("The retries are in !1493 and tested, @Anna L.");
        // Send waits until the sheet shows what the number links.
        await window.getByRole("dialog").getByText("!1493 Retry declined card payments").waitFor();
        await window.screenshot({ path: resolve(shots, `item-moving-1440-${mode}.png`) });
        // Not the page under it, whose keys the sheet has: axe asks for some there.
        await check(window, "the move", ".kd-sheet");
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("combobox", { name: "Resolved Reason" }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-refused-1440-${mode}.png`) });
        await check(window, "the refused move", ".kd-sheet");
        await window.keyboard.press("Escape");
        await vi.waitFor(async () =>
          expect(await window.evaluate(() => document.activeElement?.textContent)).toBe("ActiveM"),
        );
        await window.keyboard.press("i");
        await window.screenshot({ path: resolve(shots, `item-edit-1440-${mode}.png`) });
        await check(window, "the edit");
        const field = window.getByRole("textbox", { name: "The description of #9012" });
        await field.fill((await field.inputValue()).replace("for a while", "for up to three days"));
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("dialog", { name: "Edit #9012's description" }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-saving-1440-${mode}.png`) });
        await check(window, "the edit's sheet", ".kd-sheet");
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("button", { name: /^Keep theirs/ }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-conflict-1440-${mode}.png`) });
        await check(window, "the conflict");
        await window.keyboard.press("Enter");
      }
      await window.keyboard.press("Escape");
    }
    await window.close();
    const unchecked = await devOps({ ...data, checks: {} });
    await openStory(unchecked);
    await unchecked.getByRole("button", { name: /^Check the criteria/ }).waitFor();
    await shoot(unchecked, "item-unchecked");
    await unchecked.keyboard.press("h");
    await unchecked.getByRole("button", { name: "Show 13 older changes" }).waitFor();
    await shoot(unchecked, "item-history");
    await unchecked.close();
    const offline = await devOps({
      ...data,
      work: { ...work, error: "MoonVane can't reach Azure DevOps", offline: true },
      unsent: [WAITS],
    });
    await openStory(offline);
    await shoot(offline, "item-offline");
    await offline.keyboard.press("w");
    await offline.getByRole("dialog", { name: "Waits to go out" }).waitFor();
    await offline.screenshot({ path: resolve(shots, `outbox-1440-${mode}.png`) });
    await check(offline, "what waits", ".kd-sheet");
    await offline.close();
    const held = await devOps({ ...data, unsent: [MOVED, WAITS] });
    await held.getByText("A change wasn't sent.").waitFor();
    await held.keyboard.press("w");
    await held.getByRole("button", { name: /^Send both anyway/ }).waitFor();
    await held.screenshot({ path: resolve(shots, `outbox-held-1440-${mode}.png`) });
    await check(held, "what was held", ".kd-sheet");
    await held.close();
    expect(wrong).toEqual([]);
  },
  60_000,
);

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "offers to follow a session's pull request in %s, without a serious axe issue",
  async (mode, colorScheme) => {
    const wrong: string[] = [];
    for (const [name, follow] of Object.entries(FOLLOWS)) {
      const window = await browser.newPage({
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      window.on("pageerror", (e) => wrong.push(e.message));
      await window.addInitScript(installBridge, {
        past: [],
        sessions: [session("1", "Stop retries on cancel")],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        follows: [{ item: { organization: "shop", id: 9106 }, sessions: ["1"], at: Date.now(), follow }],
        said: { "1": [HELLO] },
      } satisfies BridgeData);
      await window.goto(url);
      await windowReady(window);
      await window.keyboard.press("Meta+1");
      await window.getByRole("button", { name: /^Send \d changes/ }).waitFor();
      await window.addScriptTag({ content: axe.source });
      for (const size of SIZES) {
        await window.setViewportSize(size);
        await window.screenshot({ path: resolve(shots, `${name}-${size.width}-${mode}.png`) });
        const results = (await window.evaluate("axe.run('.kd-follow')")) as axe.AxeResults;
        for (const v of results.violations)
          if (v.impact === "serious" || v.impact === "critical") wrong.push(`${name} ${size.width}: ${v.id}`);
      }
      await window.setViewportSize({ width: 1440, height: 900 });
      // Nothing here answers a move, so each line says that it didn't go out.
      // By key: a card that just came ignores a click, and this one may be that new.
      await window.getByRole("button", { name: /^Send \d changes/ }).press("Enter");
      await window.getByRole("button", { name: /^Try again/ }).waitFor();
      await window.screenshot({ path: resolve(shots, `${name}-failed-1440-${mode}.png`) });
      await window.close();
    }
    expect(wrong).toEqual([]);
  },
  60_000,
);

it("sets an item's whole title under a short head, and a part's name beside its text where there is room", async () => {
  const window = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await window.addInitScript(installBridge, data);
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Meta+Shift+d");
  await openStory(window);
  await window.getByRole("complementary", { name: "Details" }).waitFor({ state: "attached" });
  const laidOut = () =>
    window.evaluate(() => {
      const box = (of: string, within: ParentNode = document) => {
        const found = within.querySelector(of);
        if (!found) throw new Error(`no ${of}`);
        return found.getBoundingClientRect();
      };
      const title = document.querySelector(".kd-item-title");
      const parts = [...document.querySelectorAll(".kd-item-column > .kd-item-section")];
      const described = parts.find((part) => part.querySelector("h3")?.textContent === "Description");
      if (!title || !described) throw new Error("no title or description");
      const [name, text] = [box("h3", described), box(".kd-item-read", described)];
      return {
        head: document.querySelector(".kd-item-head")?.textContent,
        cut: title.scrollWidth > title.clientWidth,
        lines: Math.round(title.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(title).lineHeight)),
        underHead: title.getBoundingClientRect().top >= box(".kd-item-head").bottom,
        beside: text.left >= name.right && text.top < name.bottom + 40,
        over: text.left === name.left && text.top >= name.bottom,
      };
    });
  expect(await laidOut()).toEqual({
    head: "My workEsc#9012 · User Story · ActiveActiveMOpen in Azure DevOps ↗",
    cut: false,
    lines: 1,
    underHead: true,
    beside: true,
    over: false,
  });
  // Too narrow for its title on one line: it wraps, and a part's name stands over its text.
  await window.setViewportSize({ width: 640, height: 900 });
  await vi.waitFor(async () =>
    expect(await laidOut()).toMatchObject({ cut: false, lines: 2, beside: false, over: true }),
  );
  // The facts open over the text, and the title stays first.
  await window.keyboard.press("d");
  const tops = await window.evaluate(() =>
    [".kd-item-title", ".kd-item-rail", ".kd-item-fold"].map(
      (of) => document.querySelector(of)?.getBoundingClientRect().top ?? Number.NaN,
    ),
  );
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(new Set(tops).size).toBe(3);
  // A head too narrow for its words cuts them, and keeps the state's menu whole.
  await window.setViewportSize({ width: 400, height: 900 });
  const head = await window.evaluate(() => {
    const words = document.querySelector(".kd-item-head > .kd-item-mono");
    const menu = document.querySelector(".kd-item-head > .kd-item-mono + *");
    const edge = document.querySelector(".kd-item-head")?.getBoundingClientRect().right ?? Number.NaN;
    return {
      menu: menu?.textContent,
      cut: words !== null && words.scrollWidth > words.clientWidth,
      within: (menu?.getBoundingClientRect().right ?? Number.NaN) <= edge,
    };
  });
  expect(head).toEqual({ menu: "ActiveM", cut: true, within: true });
  await window.close();
});

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "folds a long description to one line for each heading in %s, and unfolds them with the arrows",
  async (mode, colorScheme) => {
    const window = await browser.newPage({
      colorScheme,
      viewport: { width: 1440, height: 900 },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const long = { ...data, items: { ...data.items, 9012: { ...ITEMS.item, description: LONG_DESCRIPTION } } };
    await window.addInitScript(installBridge, long);
    await window.goto(url);
    await windowReady(window);
    await window.keyboard.press("Meta+Shift+d");
    await openStory(window);
    await window.getByRole("complementary", { name: "Details" }).waitFor({ state: "attached" });
    await window.getByRole("button", { name: /^How to test/ }).waitFor();
    await window.addScriptTag({ content: axe.source });
    const serious = async () => {
      const results = (await window.evaluate("axe.run('.kd-item')")) as axe.AxeResults;
      return results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id);
    };
    const folds = () =>
      window.evaluate(() =>
        [...document.querySelectorAll(".kd-item-unfold")].map((line) => {
          const words = line.querySelector(".kd-item-note");
          return {
            name: line.querySelector("b")?.textContent,
            open: line.getAttribute("aria-expanded") === "true",
            high: Math.round(line.getBoundingClientRect().height),
            cut: words !== null && words.scrollWidth > words.clientWidth,
            points: line.parentElement?.querySelectorAll("li").length,
          };
        }),
      );
    const line = (name: string, cut: boolean) => ({ name, open: false, high: 32, cut, points: 0 });
    for (const width of [900, 1440]) {
      await window.setViewportSize({ width, height: 900 });
      // Every heading is one line as high as the others, however much is under it.
      expect(await folds()).toEqual([
        line("When to try again", true),
        line("What the customer sees", true),
        line("Out of scope", false),
        line("How to test", true),
      ]);
      await window.screenshot({ path: resolve(shots, `item-folded-${width}-${mode}.png`) });
    }
    expect(await serious()).toEqual([]);
    await window.keyboard.press("ArrowRight");
    expect((await folds())[0]).toEqual({ name: "When to try again", open: true, high: 32, cut: false, points: 3 });
    await window.screenshot({ path: resolve(shots, `item-unfolded-1440-${mode}.png`) });
    await window.keyboard.press("Shift+ArrowRight");
    expect((await folds()).map((part) => part.points)).toEqual([3, 2, 2, 4]);
    expect(await serious()).toEqual([]);
    await window.keyboard.press("Shift+ArrowLeft");
    expect((await folds()).map((part) => part.open)).toEqual([false, false, false, false]);
    await window.close();
  },
  60_000,
);

it("keeps a comment half written on an item while you are in Settings", async () => {
  const window = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await window.addInitScript(installBridge, data);
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Meta+Shift+d");
  await openStory(window);
  await window.getByRole("complementary", { name: "Details" }).waitFor({ state: "attached" });
  await window.keyboard.press("r");
  await window.keyboard.type("The order keeps the language");
  await window.evaluate(settingsStub);
  await pickMore(window, "Settings");
  await window.getByRole("heading", { level: 1, name: "General" }).waitFor();
  expect(await window.getByText("The order keeps the language").isVisible()).toBe(false);
  await window.locator(".kd-settings-section[aria-current]").press("Escape");
  const box = window.locator("textarea:visible, [contenteditable]:visible, input:visible");
  await box.first().waitFor();
  const said = await box.evaluateAll((all) => all.map((e) => ("value" in e ? e.value : e.textContent)));
  expect(said).toContain("The order keeps the language");
  await window.close();
});

it.each<[string, BridgeData]>([
  ["couldn't be read", { ...data, items: {} }],
  ["was read", data],
])("goes back with Esc after a click on the page of an item that %s, also on its title", async (_, shown) => {
  const window = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  await window.addInitScript(installBridge, shown);
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Control+Shift+d");
  const row = window.locator(".kd-list").getByRole("button", { name: ITEMS.item.title });
  const page = window.locator("section.kd-item");
  for (const part of [".kd-item-title", ".kd-item-body", ".kd-work-foot"]) {
    await openStory(window);
    await page.locator(part).click();
    await window.keyboard.press("Escape");
    await row.waitFor({ timeout: 5000 });
  }
  await window.close();
});
