// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { notice } from "../../../src/renderer/tour/notice.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";

const used = vi.fn((_id: string) => undefined);
let stop = () => undefined as void;
/** Takes keys as the app does: those here are acted on. */
let takes: string[] = [];
const app = (e: KeyboardEvent) => takes.includes(e.key) && e.preventDefault();

beforeAll(() => {
  // jsdom lays nothing out.
  Element.prototype.checkVisibility = function (this: Element) {
    return !this.closest("[hidden]");
  };
});
beforeEach(() => {
  stop = notice({ mac: true, keys: () => DEFAULT_KEYS, used });
  window.addEventListener("keydown", app);
});
afterEach(() => {
  stop();
  window.removeEventListener("keydown", app);
  document.body.innerHTML = "";
  used.mockClear();
  takes = [];
});

/** Draws `html`, and gives what `at` finds in it. */
function draw(html: string, at: string): HTMLElement {
  document.body.innerHTML = html;
  const found = document.querySelector<HTMLElement>(at);
  if (!found) throw new Error(`No ${at}`);
  return found;
}

/** Presses `key` and gives what was noticed by then. */
async function press(key: string, on: Element = document.body, more: KeyboardEventInit = {}): Promise<string[]> {
  on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
  await new Promise((done) => setTimeout(done));
  return used.mock.calls.map(([id]) => id);
}

describe("noticing what you use", () => {
  it("notices a key the app acts on, and none it does nothing with", async () => {
    expect(await press("k", document.body, { metaKey: true })).toEqual([]);
    takes = ["k"];
    expect(await press("k", document.body, { metaKey: true })).toEqual(["palette"]);
  });

  it("notices a key only where the feature is in sight", async () => {
    takes = ["u"];
    draw('<div class="kd-needs" hidden></div>', ".kd-needs");
    expect(await press("u")).toEqual([]);
    draw('<div class="kd-needs"></div>', ".kd-needs");
    expect(await press("u")).toEqual(["undo-an-answer"]);
  });

  it("notices keys that go one after another, by the longest that fits", async () => {
    takes = [" ", "w", "z"];
    draw('<div class="kd-workspace-panes"></div>', "div");
    await press(" ");
    await press("w");
    used.mockClear();
    expect(await press("z")).toEqual(["maximize-a-pane"]);
  });

  it("notices the leader on whatever key it is", async () => {
    for (const [leader, key, more] of [
      ["F2", "F2", {}],
      ["Mod+Shift+U", "u", { metaKey: true, shiftKey: true }],
      ["Mod+Alt+J", "∆", { metaKey: true, altKey: true, code: "KeyJ" }],
    ] as const) {
      stop();
      stop = notice({ mac: true, keys: () => ({ ...DEFAULT_KEYS, leader }), used });
      takes = [key];
      expect(await press(key, document.body, more)).toContain("leader");
      used.mockClear();
    }
  });

  it("notices them also once the leader's panel has come up over what they are for", async () => {
    takes = [" ", "w", "z"];
    draw('<div class="kd-workspace-panes"></div><div class="kd-leader" role="dialog"></div>', "div");
    for (const key of [" ", "w"]) await press(key);
    used.mockClear();
    expect(await press("z")).toEqual(["maximize-a-pane"]);
  });

  it("notices a click on a feature's control, by the name it has", () => {
    draw('<div class="kd-needs"><button>Undo <kbd>U</kbd></button></div>', "button").click();
    draw("<button>Undo</button>", "button").click();
    expect(used.mock.calls).toEqual([["undo-an-answer"]]);
  });

  it("notices a command in ⌘K and on the command line by the feature that has it", async () => {
    const palette = `<div class="kd-palette"><div class="kd-palette-find"><input></div>
      <div role="option" aria-selected="true" id="kd-palette-command-zoom-in">Zoom in</div></div>`;
    takes = ["Enter"];
    await press("Enter", draw(palette, "input"));
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("zoom"));
    used.mockClear();
    const line = draw('<input class="kd-cmd-input">', "input") as HTMLInputElement;
    line.value = "search";
    await press("Enter", line);
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("history"));
  });

  it("notices a row of Settings that you change", async () => {
    const row = '<div class="kd-settings-row"><span id="kd-row-undoWindow">Undo</span><button>5</button></div>';
    draw(row, "button").click();
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("undo-an-answer"));
  });

  it("passes on ids alone, and nothing of what you type", async () => {
    takes = ["Enter"];
    const box = draw(
      '<div class="kd-session-view"><div class="kd-composer"><textarea></textarea></div></div>',
      "textarea",
    ) as HTMLTextAreaElement;
    box.value = "!cat ~/secret.txt";
    expect(await press("Enter", box)).toEqual(["message-box", "shell-command"]);
    expect(used.mock.calls.every((args) => args.length === 1)).toBe(true);
  });

  it("notices nothing in the Tour, and nothing at all once it is stopped", async () => {
    takes = ["k"];
    const list = draw(
      '<div class="kd-tour"><nav class="kd-tour-nav"></nav><button>New worktree</button></div>',
      "button",
    );
    list.click();
    expect(await press("k", list, { metaKey: true })).toEqual([]);
    stop();
    draw("<button>New worktree</button>", "button").click();
    expect(await press("k", document.body, { metaKey: true })).toEqual([]);
  });

  it("notices the command line's picked row while its name is half typed", async () => {
    takes = ["Enter"];
    const line = draw(
      `<input class="kd-cmd-input"><div class="kd-cmd-row" aria-selected="true"><b class="kd-cmd-name">:search</b></div>`,
      "input",
    ) as HTMLInputElement;
    line.value = "sea";
    await press("Enter", line);
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("history"));
  });

  it("notices what you pick in More, the menu that has its keys beside each name", () => {
    const item = '<div role="menuitem"><span>Settings</span><span class="kd-ctx-keys">⌘,</span></div>';
    draw(`<div role="menu" class="kd-ctx" aria-label="More">${item}</div>`, '[role="menuitem"]').click();
    expect(used).toHaveBeenCalledWith("settings");
  });

  it("takes a row of the folder menu for picking a folder, and none of the menus drawn like it", () => {
    const menu = (label: string) =>
      `<div class="kd-ctx kd-home-folders" role="menu" aria-label="${label}"><div role="menuitem">Sonnet</div></div>`;
    for (const label of ["Model", "Where it runs"]) draw(menu(label), "[role=menuitem]").click();
    expect(used).not.toHaveBeenCalled();
    draw(menu("Folder"), "[role=menuitem]").click();
    expect(used.mock.calls).toEqual([["pick-a-folder"]]);
  });

  it("notices a row of History once it is opened, not while it is only picked", () => {
    const row = draw('<div class="kd-history-list"><button>Fix sheet height</button></div>', "button");
    row.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(used).not.toHaveBeenCalled();
    row.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    expect(used).toHaveBeenCalledWith("reopen-a-session");
  });

  it("notices a setting picked with the arrows, which send no click", async () => {
    const row = '<div class="kd-settings-row"><span id="kd-row-undoWindow">Undo</span><select></select></div>';
    draw(row, "select").dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(used).toHaveBeenCalledWith("undo-an-answer"));
  });

  it("takes nothing for a use that only looks like one", async () => {
    // A session that is called as a button is.
    draw('<nav class="kd-sidebar"><button>Settings page redesign</button></nav>', "button").click();
    // The palette's box, with a command picked under it.
    const palette = `<div class="kd-palette"><div class="kd-palette-find"><input></div>
      <div role="option" aria-selected="true" id="kd-palette-command-zoom-in">Zoom in</div></div>`;
    draw(palette, "input").click();
    // ⌘↵ that adds the comment you write, and ↵ with nothing written.
    takes = ["Enter", "a", " ", "f"];
    const comment = draw('<section class="kd-review"><textarea></textarea></section>', "textarea");
    await press("Enter", comment, { metaKey: true });
    const box = '<div class="kd-session-view"><div class="kd-composer"><textarea></textarea></div></div>';
    await press("Enter", draw(box, "textarea"));
    // Space A with no session, and the Tour's own ⌘F while the focus is nowhere.
    document.body.innerHTML = "";
    await press(" ");
    await press("a");
    document.body.innerHTML = '<nav class="kd-tour-nav"></nav>';
    await press("f", document.body, { metaKey: true });
    // The commands' features load only once one is used.
    await import("../../../src/renderer/tour/features/index.js");
    await new Promise((done) => setTimeout(done));
    expect(used.mock.calls).toEqual([["leader"]]);
  });

  it("notices a drop only where it lands, and only one that is taken", async () => {
    const drop = async (at: Element) => {
      at.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
      await new Promise((done) => setTimeout(done));
    };
    const box = draw('<div class="kd-composer"></div><div id="row"></div>', ".kd-composer");
    await drop(box);
    expect(used).not.toHaveBeenCalled();
    window.addEventListener("drop", (e) => e.preventDefault());
    await drop(document.querySelector("#row") as Element);
    expect(used).not.toHaveBeenCalled();
    await drop(box);
    expect(used.mock.calls).toEqual([["attach-files"]]);
  });
});
