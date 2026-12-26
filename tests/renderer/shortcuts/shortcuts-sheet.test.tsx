// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShortcutScope } from "../../../src/renderer/keys.js";
import { ShortcutsSheet } from "../../../src/renderer/shortcuts/ShortcutsSheet.js";
import { DEFAULT_KEY_MAP } from "../../../src/shared/key-map.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

function sheet(mac = true, onClose = vi.fn(), scope: ShortcutScope = "Everywhere", onKeyboardSettings = vi.fn()) {
  render(
    <ShortcutsSheet
      mac={mac}
      keys={DEFAULT_KEY_MAP}
      scope={scope}
      onKeyboardSettings={onKeyboardSettings}
      onClose={onClose}
    />,
  );
  return screen.getByRole("dialog", { name: "Keyboard shortcuts" });
}

const tab = (name: string) => screen.getByRole("radio", { name });

const rowsOf = (title: string) =>
  within(screen.getByRole("region", { name: title }))
    .getAllByRole("term")
    .map((t) => `${t.textContent} ${t.nextElementSibling?.textContent}`);

describe("the shortcuts sheet", () => {
  it("shows one scope at a time, with a tab for each, the session view's keys in theirs", () => {
    sheet();
    expect(screen.getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual([
      "Everywhere",
      "Needs you",
      "PRs",
      "Session",
      "Coordinator",
      "Surface",
      "Review",
      "DevOps",
      "Space",
    ]);
    expect(tab("Everywhere").getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["Everywhere"]);
    expect(rowsOf("Everywhere")).toContain("Start a session ⌘N");
    fireEvent.click(tab("Session"));
    expect(rowsOf("Session")).toEqual(
      expect.arrayContaining(["Focus the message box ⌘L", "Start a session that stopped again R"]),
    );
    expect(rowsOf("Session").some((r) => r.includes("coordinator"))).toBe(false);
    fireEvent.click(tab("Coordinator"));
    expect(rowsOf("Coordinator")).toEqual(
      expect.arrayContaining(["Edit the briefs a coordinator proposes E", "Write a note, on a coordinator's Notes N"]),
    );
    fireEvent.click(tab("Surface"));
    expect(rowsOf("Surface")).toEqual(expect.arrayContaining(["Accept recommended option ⇧R"]));
    fireEvent.click(tab("Review"));
    expect(screen.getByRole("heading", { level: 3, name: "PR only" })).toBeTruthy();
    expect(rowsOf("Review")).toEqual(
      expect.arrayContaining([
        "Next or previous change, across the files, in Review and Cloud review J / K",
        "Go to Claude's next suggestion N",
        "Go to the open chapter in the file tree, in Files ⇧C",
        "Ask for re-review, on your own pull request ⇧⌘R",
      ]),
    );
    fireEvent.click(tab("Space"));
    expect(rowsOf("Space")).toEqual(expect.arrayContaining(["Focus the pane on the left H", "Every key ?"]));
  });

  it("opens on the scope of the view behind it", () => {
    sheet(true, vi.fn(), "Needs you");
    expect(tab("Needs you").getAttribute("aria-checked")).toBe("true");
    expect(rowsOf("Needs you")).toContain("Skip to the next card S");
    expect(screen.queryByRole("region", { name: "Everywhere" })).toBeNull();
  });

  it("names Ctrl off a Mac", () => {
    sheet(false);
    expect(rowsOf("Everywhere")).toContain("Start a session CtrlN");
    fireEvent.click(tab("Session"));
    expect(rowsOf("Session")).toContain("Show the Review tab, or the session Ctrl⇧R");
  });

  it("finds a shortcut in every scope by its name or its keys, and says when none matches", () => {
    const dialog = sheet();
    const find = within(dialog).getByRole("searchbox", { name: "Find a shortcut" });
    fireEvent.change(find, { target: { value: "surface reply" } });
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Send surface reply"]);
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Surface");
    expect(screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true")).toEqual([]);
    fireEvent.change(find, { target: { value: "⇧⌘N" } });
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Show home, where a session starts"]);
    fireEvent.change(find, { target: { value: "surfrep" } });
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Send surface reply"]);
    fireEvent.change(find, { target: { value: "zebra" } });
    expect(screen.queryAllByRole("term")).toEqual([]);
    expect(dialog.textContent).toContain("No shortcut matches “zebra”.");
    fireEvent.click(tab("Needs you"));
    expect((find as HTMLInputElement).value).toBe("");
    expect(rowsOf("Needs you")).toContain("Go to the filters /");
  });

  it("keeps a pull request's own keys under PR only in what a search finds", () => {
    sheet();
    const find = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
    find("filter the files too");
    expect(screen.queryByRole("heading", { level: 3, name: "PR only" })).toBeNull();
    find("next suggestion");
    expect(rowsOf("Review")).toContain("Go to Claude's next suggestion N");
    expect(screen.getByRole("heading", { level: 3, name: "PR only" })).toBeTruthy();
  });

  it("steps through the scopes with Tab and ⇧Tab in the search, wrapping, and shows the ⇥ chip", () => {
    const dialog = sheet(true, vi.fn(), "PRs");
    const find = within(dialog).getByRole("searchbox", { name: "Find a shortcut" });
    const picked = () => screen.getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true");
    expect(within(dialog).getByText("⇥").tagName).toBe("KBD");
    fireEvent.keyDown(find, { key: "Tab" });
    expect(picked()).toBe(tab("Session"));
    expect(rowsOf("Session")).toContain("Rename the session ⌘R");
    fireEvent.keyDown(find, { key: "Tab", shiftKey: true });
    fireEvent.keyDown(find, { key: "Tab", shiftKey: true });
    fireEvent.keyDown(find, { key: "Tab", shiftKey: true });
    expect(picked()).toBe(tab("Everywhere"));
    fireEvent.keyDown(find, { key: "Tab", shiftKey: true });
    expect(picked()).toBe(tab("Space"));
    fireEvent.keyDown(find, { key: "Tab" });
    expect(picked()).toBe(tab("Everywhere"));
    // From a search, Tab goes back to the scopes, as a click on one does.
    fireEvent.change(find, { target: { value: "live" } });
    fireEvent.keyDown(find, { key: "Tab" });
    expect((find as HTMLInputElement).value).toBe("");
    expect(picked()).toBe(tab("Needs you"));
  });

  it("opens with the search focused, so typing finds", async () => {
    const find = within(sheet()).getByRole("searchbox", { name: "Find a shortcut" });
    await waitFor(() => expect(document.activeElement).toBe(find));
  });

  it("opens Settings on its Keyboard section", () => {
    const onKeyboardSettings = vi.fn();
    sheet(true, vi.fn(), "Everywhere", onKeyboardSettings);
    fireEvent.click(screen.getByRole("button", { name: "Keyboard settings" }));
    expect(onKeyboardSettings).toHaveBeenCalledOnce();
  });

  it("closes with Close", () => {
    const onClose = vi.fn();
    sheet(true, onClose);
    fireEvent.click(screen.getByRole("button", { name: /^Close/ }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
