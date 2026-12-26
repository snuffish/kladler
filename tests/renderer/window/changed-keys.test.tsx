// @vitest-environment jsdom
// The window's shortcuts, each changed to another key (decision 1997): the new key acts and the old one no more.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_SUBAGENTS } from "../../../src/renderer/chat/open-subagents.js";
import { TOGGLE_ZEN } from "../../../src/renderer/pulls/count.js";
import { useSessionDrag } from "../../../src/renderer/window/drag.js";
import { useRowOrder } from "../../../src/renderer/window/row-order.js";
import { oneRowEach } from "../../../src/renderer/window/sessions.js";
import { type SessionEntry, Window } from "../../../src/renderer/window/Window.js";
import { DEFAULT_KEYS, type ShortcutId } from "../../../src/shared/default-keys.js";
import { DEFAULT_SETTINGS, vimOf } from "../../../src/shared/settings.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { onSession } from "../../helpers/routes.js";
import { rowActions } from "../../helpers/row-actions.js";

/** What the window was asked to do, by the listener's name, with what it was given when that says which. */
const heard: string[] = [];
const hears = (name: string) => (what?: unknown) =>
  void heard.push(typeof what === "object" && what && "view" in what ? `${name} ${what.view}` : name);

const session: SessionEntry = {
  ...{ id: "a", name: "kladler", ring: "idle", status: "Idle", age: "now", path: "~/kladler" },
  since: { added: 4, removed: 2, turns: 1, at: 0 },
};

function Shown() {
  const rows = oneRowEach([session]);
  const [drag, order] = [useSessionDrag(vi.fn()), useRowOrder(rows, false)];
  return (
    <Window
      {...{ mac: true, rows, order, drag, zen: false, waiting: 0, pulls: 0, work: 0, workStatus: "", tourCrumb: "" }}
      {...{ pullsCrumb: null, workCrumb: null, pullsStatus: null, notice: null, meters: null, setup: null }}
      {...{ banner: null, messages: [], route: onSession("a"), behind: onSession("a") }}
      vim={{ ...vimOf(DEFAULT_SETTINGS), leaderPause: 0 }}
      go={hears("go")}
      onNext={hears("next")}
      onNew={hears("new")}
      onPalette={hears("palette")}
      onTheme={hears("theme")}
      onSettings={hears("settings")}
      onTour={hears("tour")}
      onFeedback={hears("feedback")}
      onShortcuts={hears("shortcuts")}
      rowActions={rowActions({ newIn: hears("new here"), diffSince: hears("diff") })}
      {...{ onPick: vi.fn(), onRename: vi.fn(), onMarkDone: vi.fn(), onArchive: vi.fn(), onHandOff: vi.fn() }}
      {...{ onPanes: vi.fn(), onZoom: vi.fn(), onDropFolder: vi.fn(), onNotice: vi.fn() }}
    >
      <textarea className="kd-composer-box" aria-label="Message Claude" />
    </Window>
  );
}

/** A key of the key map as the Mac's keyboard sends it. */
function press(key: string, on: Element = document.activeElement ?? document.body) {
  const last = key.slice(key.lastIndexOf("+", key.length - 2) + 1);
  const has = (mod: string) => key.includes(`${mod}+`);
  fireEvent.keyDown(on, {
    key: last === "Space" ? " " : last.length === 1 && !has("Shift") ? last.toLowerCase() : last,
    code: /^[A-Z]$/.test(last) ? `Key${last}` : last,
    metaKey: has("Mod"),
    altKey: has("Alt"),
    shiftKey: has("Shift"),
  });
}

const dialog = (name: RegExp) => screen.queryByRole("dialog", { name });
/** What shows or has the focus after a key that no listener hears. */
const seen = () => [
  ...heard,
  ...(dialog(/: what comes next$/) ? ["leader"] : []),
  ...(dialog(/^Earlier messages/) ? ["messages"] : []),
  ...(document.querySelector(".kd-hint") ? ["hints"] : []),
  ...(screen.queryByRole("combobox") ? ["command line"] : []),
  ...(document.querySelector('.kd-window[data-rail="true"]') ? ["rail"] : []),
];

/** The shortcuts of the window and what each comes to. */
const WINDOW: Partial<Record<ShortcutId, string>> = {
  leader: "leader",
  hints: "hints",
  command: "command line",
  "window.palette": "palette",
  "window.newSession": "new",
  "window.home": "new",
  "window.sessionHere": "new here",
  "window.needsYou": "go needs-you",
  "window.pulls": "go pulls",
  "window.devops": "go devops",
  "window.history": "go history",
  "window.nextCard": "next",
  "window.sidebar": "rail",
  "window.shortcuts": "shortcuts",
};
/** Those the application menu has, but for a key it can't. */
const MENU: Partial<Record<ShortcutId, string>> = {
  "window.settings": "settings",
  "window.tour": "tour",
  "window.feedback": "feedback",
};
/** What follows Space. */
const SPACE: Partial<Record<ShortcutId, string>> = {
  "space.needsYou": "go needs-you",
  "space.nextCard": "next",
  "space.pulls": "go pulls",
  "space.devops": "go devops",
  "space.history": "go history",
  "space.home": "new",
  "space.newSession": "new",
  "space.review": "go session",
  "space.subagents": "subagents",
  "space.zen": "zen",
  "space.sidebar": "rail",
  "space.theme": "theme",
  "space.settings": "settings",
  "space.command": "command line",
  "space.earlier": "messages",
  "space.feedback": "feedback",
  "space.shortcuts": "shortcuts",
};
const idsOf = (acts: Partial<Record<ShortcutId, string>>) => Object.entries(acts) as [ShortcutId, string][];
/** Each of them with a key that types a sign, and with one that has modifiers. */
const onNewKeys = (acts: Partial<Record<ShortcutId, string>>) =>
  idsOf(acts).flatMap(([id, what]) => ["%", "Mod+Shift+U"].map((key) => [id, key, what] as const));

const subagents = hears("subagents");
const zen = hears("zen");
/** Space's panel loads when it first shows, and shows at once from then on. */
beforeAll(async () => {
  render(<Shown />);
  press("Space");
  await screen.findByRole("dialog", { name: "Space: what comes next" });
  cleanup();
});
beforeEach(() => {
  heard.length = 0;
  window.addEventListener(OPEN_SUBAGENTS, subagents);
  window.addEventListener(TOGGLE_ZEN, zen);
  // jsdom lays nothing out, and a hint goes only on what is in sight.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 40, 20));
  document.elementFromPoint = () => null;
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  window.removeEventListener(OPEN_SUBAGENTS, subagents);
  window.removeEventListener(TOGGLE_ZEN, zen);
  vi.restoreAllMocks();
});

describe("a changed shortcut", () => {
  it.each(onNewKeys(WINDOW))("%s acts in the window on %s alone when that is its key", (id, key, what) => {
    bindKeys({ [id]: key });
    render(<Shown />);
    press(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([]);
    press(key);
    expect(seen()).toEqual([what]);
  });

  it.each(idsOf(MENU))("%s acts in the window on a key that the menu can't have", (id, what) => {
    bindKeys({ [id]: "%" });
    render(<Shown />);
    press(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([]);
    press("%");
    expect(seen()).toEqual([what]);
  });

  it.each(idsOf(WINDOW))("%s still acts on its own key while it isn't changed", (id, what) => {
    render(<Shown />);
    press(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([what]);
  });

  it.each(idsOf(MENU))("%s is the menu's alone while the menu can have its key", (id) => {
    bindKeys({ [id]: "Mod+Shift+U" });
    render(<Shown />);
    press("Mod+Shift+U");
    expect(seen()).toEqual([]);
  });

  it.each(onNewKeys(SPACE))("%s acts after Space on %s alone when that is its key", (id, key, what) => {
    bindKeys({ [id]: key });
    render(<Shown />);
    press("Space");
    press(DEFAULT_KEYS[id]);
    expect(seen()).toEqual([]);
    press("Space");
    press(key);
    expect(seen()).toEqual([what]);
  });

  it("moves the focus after Space on its new key alone", () => {
    bindKeys({ "space.message": "1", "space.paneLeft": "Backspace", "space.paneRight": "Mod+Shift+U" });
    render(<Shown />);
    const box = screen.getByRole("textbox", { name: "Message Claude" });
    const to = (key: string) => {
      press("Space", screen.getByRole("main"));
      press(key);
      return document.activeElement === box ? "box" : document.activeElement?.closest(".kd-sidebar") && "sidebar";
    };
    expect(["M", "H", "Backspace"].map(to)).toEqual([null, null, "sidebar"]);
    expect(["L", "Mod+Shift+U"].map(to)).toEqual(["sidebar", "box"]);
  });

  it.each([
    ["%", "%"],
    ["Mod+Shift+U", "⇧⌘U"],
  ])("opens what changed since you looked, from the row, on %s", (key, chip) => {
    bindKeys({ "sidebar.diff": key });
    render(<Shown />);
    const row = screen.getByRole("button", { name: /^kladler/ });
    press("D", row);
    expect(heard).toEqual([]);
    press(key, row);
    expect(heard).toEqual(["diff"]);
    expect(screen.getByRole("button", { name: /^Diff since I looked/ }).textContent).toContain(chip);
  });

  it("shows on its chips and in Space's panel", () => {
    bindKeys({ "window.newSession": "Mod+Shift+U", "space.newSession": "F2", "window.settings": "%", leader: "," });
    render(<Shown />);
    expect(screen.getByRole("button", { name: /^New session/ }).textContent).toBe("New session⇧⌘U");
    press(",");
    const rows = [...screen.getByRole("dialog").querySelectorAll("li")].map((row) => row.textContent);
    expect(rows).toEqual(expect.arrayContaining(["F2Start a session⇧⌘U", ",Settings%"]));
  });
});
