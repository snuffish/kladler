// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OptOut } from "../../../src/renderer/settings/Accounts.js";
import { SETTINGS_START, settingsAt } from "../../../src/renderer/settings/place.js";
import { SettingsView } from "../../../src/renderer/settings/SettingsView.js";
import type { PhoneBridge, Project, SettingsSnapshot } from "../../../src/shared/ipc.js";
import { DEFAULT_KEY_MAP } from "../../../src/shared/key-map.js";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings.js";

afterEach(cleanup);

const rules = { allow: ["Bash(npm test)", "Read(./docs/**)"], ask: [], deny: ["Bash(rm -rf:*)"] };
const snapshot: SettingsSnapshot = {
  ...DEFAULT_SETTINGS,
  claude: { model: null, defaultMode: "plan", rules },
  file: "~/.config/moonvane/settings.json",
  launchAtLogin: false,
  keyMap: DEFAULT_KEY_MAP,
  keysFile: "~/.config/moonvane/keys.json",
};

const noOptOut: OptOut = {
  repos: vi.fn(async () => []),
  neverRead: vi.fn(async (_key: string) => undefined),
  readAgain: vi.fn(async (_key: string) => undefined),
  pickRepoCheckout: vi.fn(async (_key: string) => null),
  clearRepoCheckout: vi.fn(async (_key: string) => undefined),
};

const noPhone: PhoneBridge = {
  onChange: () => () => undefined,
  look: async () => undefined,
  offer: async () => undefined,
  withdraw: async () => undefined,
  remove: async () => undefined,
  openTailscale: async () => undefined,
};

/** Settings opened at `find`, keeping its own place as the window does. */
function View({
  find,
  onBack = vi.fn(),
  ...props
}: Omit<Parameters<typeof SettingsView>[0], "at" | "onAt" | "onBack"> & { find: string; onBack?: () => void }) {
  const [at, setAt] = useState({ ...SETTINGS_START, ...settingsAt(find) });
  return <SettingsView {...props} at={at} onAt={setAt} onBack={onBack} />;
}

function view(
  onChange = vi.fn(async () => undefined),
  settings = snapshot,
  onRemoveRule = vi.fn(async () => undefined),
  onForgetFolder = vi.fn(async () => undefined),
  onAction = vi.fn(async (_action: string) => undefined),
  find = "",
  projects: Project[] | { error: string } | null = [],
  onSetProject = vi.fn(async (_path: string, _key: string, _value: string | null) => undefined),
  onAbout = vi.fn(async () => undefined),
  optOut: OptOut = noOptOut,
  onBack = vi.fn(),
  { effort = null, mac = true }: Partial<Pick<Parameters<typeof SettingsView>[0], "effort" | "mac">> = {},
) {
  render(
    <View
      settings={settings}
      effort={effort}
      onChange={onChange}
      onRemoveRule={onRemoveRule}
      onForgetFolder={onForgetFolder}
      onAction={onAction}
      onForgetTour={vi.fn(async () => undefined)}
      accounts={<p>The Azure DevOps sign-in</p>}
      optOut={optOut}
      phone={noPhone}
      projects={projects}
      onSetProject={onSetProject}
      onAbout={onAbout}
      mac={mac}
      find={find}
      onBack={onBack}
    />,
  );
  return onChange;
}

const on = (name: string) => screen.getByRole("switch", { name }).getAttribute("aria-checked") === "true";
const checked = (name: string) =>
  screen.getAllByRole("radio", { name }).map((r) => r.getAttribute("aria-checked") === "true");

describe("Settings", () => {
  it("goes back with its button and with Esc, but not while Esc is for a field, a dialog or another listener", () => {
    const onBack = vi.fn();
    view(undefined, undefined, undefined, undefined, undefined, "", [], undefined, undefined, noOptOut, onBack);
    fireEvent.click(screen.getByRole("button", { name: /^Back to your sessions/ }));
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Search settings" }), { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "Escape", repeat: true });
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    dialog.remove();
    const taken = (e: Event) => e.preventDefault();
    document.body.addEventListener("keydown", taken);
    fireEvent.keyDown(document.body, { key: "Escape" });
    document.body.removeEventListener("keydown", taken);
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("lists the sections in the boards' order, says where a change is saved, and opens About", async () => {
    const onAbout = vi.fn(async () => undefined);
    render(
      <View
        settings={snapshot}
        effort={null}
        onChange={vi.fn(async () => undefined)}
        onRemoveRule={vi.fn(async () => undefined)}
        onForgetFolder={vi.fn(async () => undefined)}
        onAction={vi.fn(async () => undefined)}
        onForgetTour={vi.fn(async () => undefined)}
        accounts={null}
        optOut={noOptOut}
        phone={noPhone}
        projects={[]}
        onSetProject={vi.fn(async () => undefined)}
        onAbout={onAbout}
        mac
        find=""
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(
      within(nav)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "Back to your sessionsEsc",
      "General",
      "Appearance",
      "Code and diffs",
      "Sessions",
      "Needs you & alerts",
      "Permissions",
      "Phone",
      "Accounts",
      "Projects",
      "Keyboard",
      "Vim",
      "Advanced",
      "MoonVane · About",
    ]);
    expect(screen.getByText("Saved as you change · ~/.config/moonvane/settings.json")).toBeTruthy();
    fireEvent.click(within(nav).getByRole("button", { name: "MoonVane · About" }));
    expect(onAbout).toHaveBeenCalledOnce();
  });

  it("opens at General, where Launch at login shows what the system does", async () => {
    const onChange = view(undefined, { ...snapshot, launchAtLogin: true });
    expect(screen.getByRole("heading", { level: 1, name: "General" })).toBeTruthy();
    expect(on("Launch at login")).toBe(true);
    fireEvent.click(screen.getByRole("switch", { name: "Launch at login" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("launchAtLogin", "off"));
  });

  it("opens the section a find names, as the shortcuts sheet's Keyboard settings button asks", () => {
    view(undefined, undefined, undefined, undefined, undefined, "Keyboard");
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Keyboard"]);
    expect((screen.getByRole("searchbox", { name: "Search settings" }) as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("switch", { name: "Next waiting card from any app" })).toBeTruthy();
  });

  it("shows the theme and text size in Appearance and saves a pick as it is made", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    expect(screen.getByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
    const theme = screen.getByRole("radiogroup", { name: "Theme" });
    expect(within(theme).getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(theme).getByText("Latte"));
    const motion = screen.getByRole("radiogroup", { name: "Reduce motion" });
    expect(within(motion).getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(motion).getByText("On"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("reduceMotion", "on"));
    expect(checked("Comfortable")).toEqual([true]);
    fireEvent.click(screen.getByText("Compact"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("density", "compact"));
    expect(checked("JetBrains Mono")).toEqual([true]);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Code font" })).getByText("System"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("codeFont", "system"));
    const accent = screen.getByRole("radiogroup", { name: "Accent" });
    expect(within(accent).getByRole("radio", { name: "Mauve" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(accent).getByTitle("Teal"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("accent", "teal"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("theme", "latte"));
    expect(checked("Default")).toEqual([true]);
    fireEvent.click(screen.getByText("Large"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("textSize", "large"));
    // Custom starts from the size showing, as a percent.
    fireEvent.click(screen.getByText("Custom"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("textSize", "100"));
    expect(checked("Auto")).toEqual([true]);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Dock icon" })).getByText("Latte"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("dockIcon", "latte"));
    const spinner = screen.getByRole("combobox", { name: "Working spinner" }) as HTMLSelectElement;
    expect(spinner.value).toBe("orbit");
    expect([...spinner.options].map((o) => o.text)).toEqual(["Moonlit orbit", "Turn", "Twinkle", "Arc", "Still"]);
    fireEvent.change(spinner, { target: { value: "arc" } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("workingSpinner", "arc"));
  });

  it("takes a custom text size as a percent, sent on Enter", async () => {
    const onChange = view(undefined, { ...snapshot, textSize: 120 });
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    expect(checked("Custom")).toEqual([true]);
    const box = screen.getByRole("spinbutton", { name: "Custom text size in percent" }) as HTMLInputElement;
    expect(box.value).toBe("120");
    fireEvent.change(box, { target: { value: "135" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("textSize", "135"));
  });

  it("sets the usage warning under Needs you & alerts, Off included", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Needs you & alerts" }));
    expect(checked("80%")).toEqual([true]);
    const usage = screen.getByRole("radiogroup", { name: "Warn about usage at" });
    fireEvent.click(within(usage).getByText("Off"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("usageWarning", "off"));
    fireEvent.click(screen.getByText("90%"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("usageWarning", "90"));
  });

  it("says whether screens count and how the queue sorts", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Needs you & alerts" }));
    fireEvent.click(screen.getByRole("switch", { name: "Surfaces to review" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("countScreens", "off"));
    fireEvent.click(screen.getByText("Oldest first"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("queueOrder", "oldest"));
  });

  it("turns on the chime and quiet hours", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Needs you & alerts" }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Sound" })).getByText("Chime"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("sound", "chime"));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Quiet hours" })).getByText("22–08"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("quietHours", "22:00-08:00"));
  });

  it("sets how long an answer waits for Undo, Off sending at once", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Needs you & alerts" }));
    expect(checked("8s")).toEqual([true]);
    const undo = screen.getByRole("radiogroup", { name: "Undo window" });
    fireEvent.click(within(undo).getByText("Off"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("undoWindow", "off"));
  });

  it("shows why a change was refused", async () => {
    view(vi.fn(async () => Promise.reject(new Error("disk full"))));
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Theme" })).getByText("Mocha"));
    expect((await screen.findByRole("alert")).textContent).toBe("disk full");
  });

  it("searches every row, and says when nothing matches", () => {
    view();
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    fireEvent.change(search, { target: { value: "dark" } });
    expect(screen.getByText("Theme", { selector: ".kd-settings-label" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "permmode" } });
    expect(screen.getByText("Permission mode", { selector: ".kd-settings-label" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "telemetry" } });
    expect(screen.getByText("No setting matches “telemetry”.")).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("picks what happens at a phase's end and when to suggest a handoff, saved in MoonVane's own file", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
    expect(screen.getByText(`Saved as you change · ${snapshot.file}`)).toBeTruthy();
    expect(checked("Start the next on its own")).toEqual([true]);
    const at = within(screen.getByRole("radiogroup", { name: "Suggest a handoff at" }));
    expect(at.getByRole("radio", { name: "60%" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByText("Ask"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("phaseEnd", "ask"));
    fireEvent.click(at.getByText("70%"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("handoffAt", "70"));
  });

  it("picks what a coordinator is held to, each with the default picked at first", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
    const row = (name: string) => within(screen.getByRole("radiogroup", { name }));
    const sessions = row("Sessions at a time");
    const share = row("No new sessions past this share of the 5-hour window");
    expect(sessions.getByRole("radio", { name: "3" }).getAttribute("aria-checked")).toBe("true");
    expect(share.getByRole("radio", { name: "80%" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sessions.getByText("4"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("coordinatorSessions", "4"));
    fireEvent.click(share.getByText("70%"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("coordinatorShare", "70"));
    const [turns, dollars] = [row("Turns per session"), row("Dollars per day")];
    expect(turns.getByRole("radio", { name: "40" }).getAttribute("aria-checked")).toBe("true");
    expect(dollars.getByRole("radio", { name: "$30" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(turns.getByText("60"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("coordinatorTurns", "60"));
    fireEvent.click(dollars.getByText("$50"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("coordinatorDollars", "50"));
  });

  it("finds the handoff rows by search", () => {
    view();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "handoffs saved" } });
    expect(screen.getByText("At the end of a phase")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "suggest a handoff" } });
    expect(screen.getByText("Suggest a handoff at")).toBeTruthy();
  });

  it("opens searching for the row the palette asked for, in whichever section it is", () => {
    view(undefined, snapshot, undefined, undefined, undefined, "Permission mode");
    const search = screen.getByRole("searchbox", { name: "Search settings" }) as HTMLInputElement;
    expect(search.value).toBe("Permission mode");
    // The label's own words, not the ~/.claude chip beside them.
    expect(screen.getAllByText(/./, { selector: ".kd-settings-label" }).map((l) => l.firstChild?.textContent)).toEqual([
      "Permission mode",
    ]);
  });

  it("shows Claude Code's defaults under Sessions, each marked as kept in its own file", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
    expect(
      screen.getAllByText("~/.claude").map((c) => c.closest(".kd-settings-row")?.textContent?.split("~")[0]),
    ).toEqual(["Model", "Effort", "Permission mode"]);
    expect(checked("Plan")).toEqual([true]);
    // The model is unset: Claude Code's own default is the pick.
    expect(checked("Claude Code's default")).toEqual([true, false]);
    fireEvent.click(screen.getByText("Sonnet"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("model", "sonnet"));
    fireEvent.click(screen.getAllByText("Claude Code's default")[1] as HTMLElement);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("defaultMode", null));
  });

  it("shows a value set outside MoonVane without picking an option, and why Claude Code's file can't be read", () => {
    view(vi.fn(), {
      ...snapshot,
      claude: { model: "claude-opus-5-5", defaultMode: null, rules },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
    expect(screen.getByText("Set to “claude-opus-5-5” outside MoonVane. A pick here replaces it.")).toBeTruthy();
    expect(checked("Opus")).toEqual([false]);
    cleanup();
    view(vi.fn(), { ...snapshot, claude: { error: "Unexpected end of JSON input" } });
    fireEvent.click(screen.getByRole("button", { name: "Sessions" }));
    expect(screen.getAllByText("Can't read Claude Code's settings: Unexpected end of JSON input")).toHaveLength(3);
    expect(screen.queryByRole("radiogroup", { name: "Model" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Permission mode" })).toBeNull();
  });

  it("lists Claude Code's permission rules by list, and removes one", async () => {
    const onRemoveRule = vi.fn(async () => undefined);
    view(vi.fn(), snapshot, onRemoveRule);
    fireEvent.click(screen.getByRole("button", { name: "Permissions" }));
    expect(screen.getByText("Bash(npm test)")).toBeTruthy();
    expect(screen.getByText("No rule asks every time.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Bash(rm -rf:*)" }));
    await waitFor(() => expect(onRemoveRule).toHaveBeenCalledWith("deny", "Bash(rm -rf:*)"));
  });

  it("lists the folders the trust card remembered, and forgets one", async () => {
    const onForgetFolder = vi.fn(async () => undefined);
    view(vi.fn(), { ...snapshot, trustedFolders: { "/work/shop": "ab", "/work/api": "cd" } }, vi.fn(), onForgetFolder);
    fireEvent.click(screen.getByRole("button", { name: "Permissions" }));
    expect(screen.getAllByText(/^\/work\//).map((e) => e.textContent)).toEqual(["/work/api", "/work/shop"]);
    fireEvent.click(screen.getByRole("button", { name: "Forget /work/shop" }));
    await waitFor(() => expect(onForgetFolder).toHaveBeenCalledWith("/work/shop"));
    cleanup();
    view();
    fireEvent.click(screen.getByRole("button", { name: "Permissions" }));
    expect(screen.getByText("No folder is remembered. The trust card can remember one.")).toBeTruthy();
  });

  it("finds a rule by its text in the search", () => {
    view();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "docs/**" } });
    expect(screen.getByText("Read(./docs/**)")).toBeTruthy();
    expect(screen.queryByText("Bash(npm test)")).toBeNull();
    expect(screen.queryByText("Never allowed")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bnpm" } });
    expect(screen.getByText("Bash(npm test)")).toBeTruthy();
    expect(screen.queryByText("Read(./docs/**)")).toBeNull();
  });

  it("finds a remembered folder by a fuzzy search", () => {
    view(vi.fn(), { ...snapshot, trustedFolders: { "/work/shop": "ab", "/work/api": "cd" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "wshop" } });
    expect(screen.getByText("/work/shop")).toBeTruthy();
    expect(screen.queryByText("/work/api")).toBeNull();
  });

  it("turns ⌥⌘J from any app off and on under Keyboard, and lists the window's keys", async () => {
    const onChange = view(
      vi.fn(async () => undefined),
      { ...snapshot, systemJump: false },
    );
    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    expect(on("Next waiting card from any app")).toBe(false);
    fireEvent.click(screen.getByRole("switch", { name: "Next waiting card from any app" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("systemJump", "on"));
    const everywhere = screen.getByLabelText("Everywhere");
    expect(everywhere.textContent).toContain("Show History");
    expect(everywhere.textContent).toContain("⌘Y");
  });

  it("turns the Vim keys and the mode chip off, picks the way out of a field, the leader's pause and the hint letters, turns wrapping on and lets h and l always move between panes, under Vim", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Vim" }));
    expect(["Vim keys", "Mode chip", "Wrap at the ends"].map(on)).toEqual([true, true, false]);
    expect([checked("Esc only"), checked("Home row"), checked("After Space")]).toEqual([[true], [true], [true]]);
    fireEvent.click(screen.getByRole("switch", { name: "Vim keys" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("vimKeys", "off"));
    fireEvent.click(screen.getByRole("switch", { name: "Mode chip" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("modeChip", "off"));
    fireEvent.click(screen.getByRole("radio", { name: "jk" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("leaveField", "jk"));
    const pause = screen.getByRole("combobox", { name: "Show what comes next after" });
    expect(pause).toHaveProperty("value", "400");
    fireEvent.change(pause, { target: { value: "off" } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("leaderPause", "off"));
    fireEvent.click(screen.getByRole("radio", { name: "Alphabet" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("hintLetters", "alphabet"));
    fireEvent.click(screen.getByRole("switch", { name: "Wrap at the ends" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("listWrap", "on"));
    fireEvent.click(screen.getByRole("radio", { name: "Always" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("hlPanes", "always"));
  });

  it("rebinds the leader, hint and command line keys with Change, Esc keeps a key, and opens or resets the key map", async () => {
    const onChange = vi.fn(async (...[, value]: unknown[]) => {
      if (value === "j") throw new Error(`j can't start the leader: J / K, which move through lists and cards has it`);
      return undefined;
    });
    const onAction = vi.fn(async (_action: string) => undefined);
    view(onChange, { ...snapshot, keyMap: { leader: "Space", hints: "t", command: ":" } }, vi.fn(), vi.fn(), onAction);
    fireEvent.click(screen.getByRole("button", { name: "Vim" }));
    expect(screen.getByRole("button", { name: "Change hint key" }).previousElementSibling?.textContent).toBe("t");
    const press = (key: string, over: object = {}) =>
      fireEvent.keyDown(document.activeElement ?? document.body, { key, ...over });
    fireEvent.click(screen.getByRole("button", { name: "Change hint key" }));
    expect([screen.getByDisplayValue("Press a key"), screen.queryByText(/outside MoonVane/)]).toEqual([
      document.activeElement,
      null,
    ]);
    press("Shift");
    press("f", { altKey: true });
    press("Escape");
    expect([onChange.mock.calls, document.activeElement]).toEqual([
      [],
      screen.getByRole("button", { name: "Change hint key" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Change hint key" }));
    press("y");
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("hintKey", "y"));
    // One row listens at a time: starting another ends the first, so a key binds only one.
    fireEvent.click(screen.getByRole("button", { name: "Change command line" }));
    fireEvent.click(screen.getByRole("button", { name: "Change leader key" }));
    expect(screen.getAllByDisplayValue("Press a key")).toHaveLength(1);
    press("j");
    expect((await screen.findByRole("alert")).textContent).toMatch(/j can't start the leader: J \/ K/);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(screen.getByText("~/.config/moonvane/keys.json")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    await waitFor(() => expect(onAction.mock.calls).toEqual([["openKeyMap"], ["resetKeyMap"]]));
  });

  it("turns notifications, the icon's badge and the status ring off and on, and picks the bounce, under Needs you & alerts", async () => {
    const onChange = view(
      vi.fn(async () => undefined),
      { ...snapshot, dockBadge: false },
    );
    fireEvent.click(screen.getByRole("button", { name: "Needs you & alerts" }));
    expect(["Notifications", "Badge on the app icon", "Status ring in the menu bar"].map(on)).toEqual([
      true,
      false,
      true,
    ]);
    fireEvent.click(screen.getByRole("switch", { name: "Status ring in the menu bar" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("statusRing", "off"));
    fireEvent.click(screen.getByRole("switch", { name: "Badge on the app icon" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("dockBadge", "on"));
    expect(checked("Once")).toEqual([true]);
    fireEvent.click(screen.getByText("Until seen"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("dockBounce", "until-seen"));
  });

  it("reveals the logs and copies diagnostics from Advanced, saying when the copy worked or why it failed", async () => {
    const onAction = vi.fn(async (_action: string) => undefined);
    view(vi.fn(), snapshot, vi.fn(), vi.fn(), onAction);
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    fireEvent.click(screen.getByRole("button", { name: "Reveal logs" }));
    await waitFor(() => expect(onAction).toHaveBeenCalledWith("revealLogs"));
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy diagnostics" }));
    expect((await screen.findByRole("status")).textContent).toBe("Copied to the clipboard.");
    cleanup();
    view(
      vi.fn(),
      snapshot,
      vi.fn(),
      vi.fn(),
      vi.fn(async () => Promise.reject(new Error("EACCES: main.log"))),
    );
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy diagnostics" }));
    expect((await screen.findByRole("alert")).textContent).toBe("EACCES: main.log");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("finds Advanced's actions in the search", () => {
    view();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bug report" } });
    expect(screen.getByRole("button", { name: "Copy diagnostics" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reveal logs" })).toBeNull();
  });

  it("finds a shortcut by its name in the search", () => {
    view();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "archive" } });
    expect(screen.getByRole("heading", { level: 1, name: "Keyboard" })).toBeTruthy();
    expect(screen.getByText("Archive the session")).toBeTruthy();
    expect(screen.queryByText("Show History")).toBeNull();
    expect(screen.queryByText("Next waiting card from any app")).toBeNull();
  });

  it("lists a pull request's own review keys apart from those every review has", () => {
    view();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "suggestion" } });
    const own = within(screen.getByLabelText("Review, PR only"));
    expect(own.getByText("Go to Claude's next suggestion")).toBeTruthy();
    const every = screen.queryByLabelText("Review");
    expect(every?.textContent ?? "").not.toContain("Go to Claude's next suggestion");
  });

  it("focuses the search on ⌘F, as its key chip says", () => {
    vi.stubGlobal("navigator", { ...navigator, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
    try {
      view();
      fireEvent.keyDown(window, { key: "f", metaKey: true });
      expect(document.activeElement).toBe(screen.getByRole("searchbox"));
      expect(screen.getByText("⌘F")).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("finds Accounts by what it signs in to, and shows the sign-in there", () => {
    view();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "devops" } });
    expect(screen.getByRole("heading", { name: "Accounts", level: 1 })).toBeTruthy();
    expect(screen.getByText("The Azure DevOps sign-in")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "your team" } });
    expect(screen.getByRole("heading", { name: "Accounts", level: 1 })).toBeTruthy();
  });

  it("opts a repo out from the inbox's repos, and reads one again", async () => {
    const optOut: OptOut = {
      repos: vi.fn(async () => [
        { key: "shop/r1", name: "shop / Payments / api" },
        { key: "shop/r2", name: "shop / Payments / web" },
      ]),
      neverRead: vi.fn(async (_key: string) => undefined),
      readAgain: vi.fn(async (_key: string) => undefined),
      pickRepoCheckout: vi.fn(async (_key: string) => null),
      clearRepoCheckout: vi.fn(async (_key: string) => undefined),
    };
    const settings = { ...snapshot, neverRead: { "shop/r2": "shop / Payments / web" } };
    view(vi.fn(), settings, vi.fn(), vi.fn(), vi.fn(), "", [], vi.fn(), vi.fn(), optOut);
    fireEvent.click(screen.getByRole("button", { name: "Accounts" }));
    fireEvent.click(screen.getByRole("button", { name: "Add repo" }));
    // web is out already, so only api is offered.
    fireEvent.click(await screen.findByRole("button", { name: "Never read shop / Payments / api" }));
    expect(optOut.neverRead).toHaveBeenCalledWith("shop/r1");
    expect(screen.queryByRole("button", { name: "Never read shop / Payments / web" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Read shop / Payments / web again" }));
    expect(optOut.readAgain).toHaveBeenCalledWith("shop/r2");
  });

  it("picks, changes, and clears local checkouts for Azure DevOps repositories under Accounts", async () => {
    const optOut: OptOut = {
      repos: vi.fn(async () => [
        { key: "shop/r1", name: "shop / Payments / api" },
        { key: "shop/r2", name: "shop / Payments / web" },
      ]),
      neverRead: vi.fn(async (_key: string) => undefined),
      readAgain: vi.fn(async (_key: string) => undefined),
      pickRepoCheckout: vi.fn(async (_key: string) => "/Users/me/api"),
      clearRepoCheckout: vi.fn(async (_key: string) => undefined),
    };
    const settings = {
      ...snapshot,
      repoCheckouts: { "shop/r2": "/Users/me/web", "shop/r3": "/Users/me/legacy" },
    };
    view(vi.fn(), settings, vi.fn(), vi.fn(), vi.fn(), "", [], vi.fn(), vi.fn(), optOut);
    fireEvent.click(screen.getByRole("button", { name: "Accounts" }));

    fireEvent.click(await screen.findByRole("button", { name: "Choose checkout for shop / Payments / api" }));
    expect(optOut.pickRepoCheckout).toHaveBeenCalledWith("shop/r1");

    expect(screen.getByText("/Users/me/web")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change checkout for shop / Payments / web" }));
    expect(optOut.pickRepoCheckout).toHaveBeenCalledWith("shop/r2");

    fireEvent.click(screen.getByRole("button", { name: "Clear checkout for shop / Payments / web" }));
    expect(optOut.clearRepoCheckout).toHaveBeenCalledWith("shop/r2");

    // A saved checkout whose repo currently has no open PR still shows so it can be changed or cleared.
    expect(screen.getByText("/Users/me/legacy")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear checkout for shop/r3" }));
    expect(optOut.clearRepoCheckout).toHaveBeenCalledWith("shop/r3");
  });

  it("lets Claude's reading of pull request code be turned off, and links the data terms", async () => {
    const onChange = view();
    fireEvent.click(screen.getByRole("button", { name: "Accounts" }));
    fireEvent.click(screen.getByRole("switch", { name: "Code in PRs and branches" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("readCode", "off"));
    expect(screen.getByRole("link", { name: /Read the terms/ }).getAttribute("href")).toBe(
      "https://code.claude.com/docs/en/data-usage",
    );
  });

  it("lists the projects under Projects with what each sets for itself, and finds them by name or path", () => {
    const now = Date.now();
    const projects: Project[] = [
      {
        path: "/home/me/shop-api",
        name: "shop-api",
        lastUsed: now,
        sessions: 1,
        overrides: {
          model: { value: "opus", file: "settings.local.json" },
          defaultMode: { value: "plan", file: "settings.json" },
        },
      },
      {
        path: "/home/me/web",
        name: "web",
        lastUsed: now - 3 * 3_600_000,
        sessions: 1,
        overrides: { model: null, defaultMode: null },
      },
      {
        path: "/home/me/broken",
        name: "broken",
        lastUsed: now,
        sessions: 1,
        overrides: { error: "settings.json is not an object" },
      },
    ];
    view(undefined, snapshot, undefined, undefined, undefined, "", projects);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.getByText("Projects · 3")).toBeTruthy();
    expect(screen.getByText("~/shop-api · used just now")).toBeTruthy();
    const said = (text: string) => screen.getByText((_, el) => el?.tagName === "SPAN" && el.textContent === text);
    expect(said("Opus in .claude/settings.local.json")).toBeTruthy();
    expect(said("Plan in .claude/settings.json")).toBeTruthy();
    expect(screen.getByText("~/web · used 3h ago")).toBeTruthy();
    expect(screen.getByText("Uses your defaults")).toBeTruthy();
    expect(screen.getByText("Can't read its settings: settings.json is not an object")).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "me/web" } });
    expect(screen.getByText("Projects · 1")).toBeTruthy();
    expect(screen.queryByText("shop-api")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "shopapi" } });
    expect(screen.getByText("Projects · 1")).toBeTruthy();
    expect(screen.getByText("shop-api")).toBeTruthy();
  });

  it("says why the projects can't be listed", () => {
    view(undefined, snapshot, undefined, undefined, undefined, "", { error: "history is unreadable" });
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.getByText("Can't list your projects: history is unreadable")).toBeTruthy();
  });

  it("turns on a new worktree for every session of a project, only for one in git", async () => {
    const onSetProject = vi.fn(async (_path: string, _key: string, _value: string | null) => undefined);
    const project = (name: string, more: Partial<Project>): Project => ({
      ...{ path: `/home/me/${name}`, name, lastUsed: Date.now(), sessions: 1 },
      overrides: { model: null, defaultMode: null },
      ...more,
    });
    const projects = [
      project("shop-api", { newWorktree: false }),
      project("web", { newWorktree: true }),
      project("notes", {}),
    ];
    view(undefined, snapshot, undefined, undefined, undefined, "", projects, onSetProject);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.getAllByText("Starts in a new worktree")).toHaveLength(1);
    const toggle = () => screen.queryByRole("switch", { name: "Always start in a new worktree" });
    const change = (name: string) => fireEvent.click(screen.getByRole("button", { name: `Change ${name}` }));
    change("shop-api");
    expect(toggle()?.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle() as HTMLElement);
    await waitFor(() => expect(onSetProject).toHaveBeenLastCalledWith("/home/me/shop-api", "newWorktree", "on"));
    change("web");
    fireEvent.click(toggle() as HTMLElement);
    await waitFor(() => expect(onSetProject).toHaveBeenLastCalledWith("/home/me/web", "newWorktree", null));
    change("notes");
    expect(toggle()).toBeNull();
  });

  it("changes a project's own model and mode, and Not set removes one", async () => {
    const onSetProject = vi.fn(async (_path: string, _key: string, _value: string | null) => undefined);
    const projects: Project[] = [
      {
        path: "/home/me/shop-api",
        name: "shop-api",
        lastUsed: Date.now(),
        sessions: 1,
        overrides: {
          model: { value: "opus", file: "settings.local.json" },
          defaultMode: { value: "plan", file: "settings.json" },
        },
      },
    ];
    view(undefined, snapshot, undefined, undefined, undefined, "", projects, onSetProject);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    fireEvent.click(screen.getByRole("button", { name: "Change shop-api" }));
    // A project's rows save to its own file, so they carry no ~/.claude chip.
    expect(screen.queryByText("~/.claude")).toBeNull();
    // Only the local file's value is the project's pick here; the shared file's plan is shown, not picked.
    const model = screen.getByRole("radiogroup", { name: "Model" });
    const mode = screen.getByRole("radiogroup", { name: "Permission mode" });
    const on = (group: HTMLElement, name: string) =>
      within(group).getByRole("radio", { name }).getAttribute("aria-checked") === "true";
    expect(on(model, "Opus")).toBe(true);
    expect(on(mode, "Not set")).toBe(true);
    fireEvent.click(within(mode).getByText("Accept edits"));
    await waitFor(() => expect(onSetProject).toHaveBeenCalledWith("/home/me/shop-api", "defaultMode", "acceptEdits"));
    fireEvent.click(within(model).getByText("Not set"));
    await waitFor(() => expect(onSetProject).toHaveBeenCalledWith("/home/me/shop-api", "model", null));
    fireEvent.click(screen.getByRole("button", { name: "Done with shop-api" }));
    expect(screen.queryByRole("radiogroup", { name: "Model" })).toBeNull();
  });

  it("shows Ctrl instead of ⌘ in Settings off macOS", () => {
    render(
      <View
        settings={snapshot}
        effort={null}
        onChange={vi.fn(async () => undefined)}
        onRemoveRule={vi.fn(async () => undefined)}
        onForgetFolder={vi.fn(async () => undefined)}
        onAction={vi.fn(async () => undefined)}
        onForgetTour={vi.fn(async () => undefined)}
        accounts={null}
        optOut={noOptOut}
        phone={noPhone}
        projects={[]}
        onSetProject={vi.fn(async () => undefined)}
        onAbout={vi.fn(async () => undefined)}
        mac={false}
        find=""
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Vim" }));
    expect(screen.getByText(/Off leaves the Ctrl keys, the arrows and Esc\./)).toBeTruthy();
    expect(document.body.textContent).not.toContain("⌘");
  });
});

describe("the settings a system or model doesn't have", () => {
  const shown = (find: string, over: { effort?: Parameters<typeof SettingsView>[0]["effort"]; mac?: boolean }) =>
    view(undefined, undefined, undefined, undefined, undefined, find, ...rest(), over);
  const rest = () => [undefined, undefined, undefined, undefined, undefined] as const;

  it("shows Dock icon and Bounce the Dock on a Mac only", () => {
    shown("dock", { mac: true });
    expect(screen.getByText("Dock icon")).toBeDefined();
    expect(screen.getByText("Bounce the Dock")).toBeDefined();
    cleanup();
    shown("dock", { mac: false });
    expect(screen.queryByText("Dock icon")).toBeNull();
    expect(screen.queryByText("Bounce the Dock")).toBeNull();
  });

  const efforts = () => within(screen.getByRole("radiogroup", { name: /^Effort/ })).getAllByRole("radio");

  it("names the model the effort is for, and offers those it takes", () => {
    shown("Sessions", { effort: { model: "Sonnet 5.6", level: "high", levels: ["low", "medium", "high"] } });
    expect(screen.getByText(/^How hard Sonnet 5.6 thinks/)).toBeDefined();
    expect(efforts().map((r) => r.getAttribute("aria-label") ?? r.closest("label")?.textContent)).toEqual([
      "Claude Code's default",
      "Low",
      "Medium",
      "High",
    ]);
    expect(checked("High")).toEqual([true]);
  });

  it("says why there is no effort to pick", () => {
    shown("Sessions", { effort: null });
    expect(screen.getByText("Asking Claude Code which model that is today…")).toBeDefined();
    cleanup();
    shown("Sessions", { effort: { model: "Haiku 4.5", level: null, levels: [] } });
    expect(screen.getByText("Haiku 4.5 takes no effort.")).toBeDefined();
    cleanup();
    shown("Sessions", { effort: { model: "Opus 5.6", level: null, levels: ["low"], forced: "high" } });
    expect(screen.getByText("CLAUDE_CODE_EFFORT_LEVEL sets it to high for every session.")).toBeDefined();
    cleanup();
    shown("Sessions", { effort: { error: "it didn't start" } });
    expect(screen.getByText("Can't read the default model's effort: it didn't start")).toBeDefined();
    expect(screen.queryByRole("radiogroup", { name: /^Effort/ })).toBeNull();
  });
});

describe("Code and diffs", () => {
  const nine = [undefined, undefined, undefined, undefined, undefined, undefined] as const;
  const open = (over: Partial<SettingsSnapshot> = {}, find = "Code and diffs") =>
    view(...([undefined, { ...snapshot, ...over }, undefined, undefined, undefined, find] as const), ...nine.slice(1));
  const preview = () => screen.getByRole("img", { name: "A small diff, drawn with the settings below" });

  it("draws its preview as the settings are, and saves each pick", async () => {
    const onChange = open({ diffLayout: "split", codeSize: 16, wrapLines: false, tabWidth: 2 });
    expect(preview().style.getPropertyValue("--code-size")).toBe("16px");
    expect(preview().style.getPropertyValue("--tab-width")).toBe("2");
    expect(preview().querySelector("[data-split]")).not.toBeNull();
    expect([...checked("16"), ...checked("2"), ...checked("Split"), on("Wrap long lines")]).toEqual([
      ...[true, true, true, false],
    ]);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Tab width" })).getByText("4"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("tabWidth", "4"));
    fireEvent.click(screen.getByRole("switch", { name: "Wrap long lines" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("wrapLines", "on"));
  });

  it("wraps the preview's long line, and keeps the focus out of it", () => {
    open();
    expect(preview().querySelector("[data-wrap]")).not.toBeNull();
    expect(preview().firstElementChild?.hasAttribute("inert")).toBe(true);
  });
});

describe("CS5 keyboard, search, select, and project guards", () => {
  it("focuses and selects search on / and ⌘F, except while typing or a layer is open", () => {
    vi.stubGlobal("navigator", { ...navigator, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
    try {
      view(undefined, snapshot, undefined, undefined, undefined, "theme");
      const search = screen.getByRole("searchbox", { name: "Search settings" }) as HTMLInputElement;
      // Focus starts elsewhere; / focuses and selects the query.
      (document.activeElement as HTMLElement | null)?.blur?.();
      fireEvent.keyDown(document.body, { key: "/" });
      expect(document.activeElement).toBe(search);
      expect([search.selectionStart, search.selectionEnd]).toEqual([0, 5]);

      // Typing ignores /.
      const other = document.body.appendChild(document.createElement("input"));
      other.focus();
      fireEvent.keyDown(other, { key: "/" });
      expect(document.activeElement).toBe(other);
      other.remove();

      // Open menu blocks /; open dialog blocks both / and ⌘F.
      const menu = document.body.appendChild(document.createElement("div"));
      menu.setAttribute("role", "menu");
      document.body.focus();
      fireEvent.keyDown(document.body, { key: "/" });
      expect(document.activeElement).not.toBe(search);
      menu.remove();

      const dialog = document.body.appendChild(document.createElement("div"));
      dialog.setAttribute("role", "dialog");
      fireEvent.keyDown(window, { key: "f", metaKey: true });
      expect(document.activeElement).not.toBe(search);
      dialog.remove();

      fireEvent.keyDown(window, { key: "f", metaKey: true });
      expect(document.activeElement).toBe(search);
      expect([search.selectionStart, search.selectionEnd]).toEqual([0, 5]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("clears non-empty search on first Esc, blurs on second Esc, and guards view-exit Esc with layerOpen", () => {
    const onBack = vi.fn();
    view(undefined, snapshot, undefined, undefined, undefined, "theme", [], undefined, undefined, noOptOut, onBack);
    const search = screen.getByRole("searchbox", { name: "Search settings" }) as HTMLInputElement;
    search.focus();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
    expect(onBack).not.toHaveBeenCalled();

    fireEvent.keyDown(search, { key: "Escape" });
    expect(document.activeElement).not.toBe(search);
    expect(onBack).not.toHaveBeenCalled();

    for (const role of ["menu", "listbox"]) {
      const layer = document.body.appendChild(document.createElement("div"));
      layer.setAttribute("role", role);
      fireEvent.keyDown(document.body, { key: "Escape" });
      layer.remove();
    }
    expect(onBack).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("keeps data-view-focus on the search box when opened with a query, and on the active section otherwise", () => {
    view(undefined, snapshot, undefined, undefined, undefined, "Permission mode");
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    expect(search.hasAttribute("data-view-focus")).toBe(true);
    expect(
      screen.getByRole("navigation", { name: "Settings sections" }).querySelectorAll("button[data-view-focus]"),
    ).toHaveLength(0);

    cleanup();
    view();
    expect(screen.getByRole("searchbox", { name: "Search settings" }).hasAttribute("data-view-focus")).toBe(false);
    expect(screen.getByRole("button", { name: "General" }).hasAttribute("data-view-focus")).toBe(true);
  });

  it("fuzzy-matches Accounts and Phone words and hides unmatched panels when only a row matches", () => {
    view();
    const search = screen.getByRole("searchbox", { name: "Search settings" });

    fireEvent.change(search, { target: { value: "azdev" } });
    expect(screen.getByRole("heading", { level: 1, name: "Accounts" })).toBeTruthy();
    expect(screen.getByText("The Azure DevOps sign-in")).toBeTruthy();

    fireEvent.change(search, { target: { value: "read code" } });
    expect(screen.getByText("Code in PRs and branches")).toBeTruthy();
    expect(screen.queryByText("The Azure DevOps sign-in")).toBeNull();
    expect(screen.queryByText("Local checkouts")).toBeNull();

    fireEvent.change(search, { target: { value: "paph" } });
    expect(screen.getByRole("heading", { level: 1, name: "Phone" })).toBeTruthy();

    fireEvent.change(search, { target: { value: "keep this computer awake" } });
    expect(screen.getByText("Keep this computer awake")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Pair your phone" })).toBeNull();
  });

  it("keeps the worktree switch usable when a git project's Claude settings fail to parse", async () => {
    const onSetProject = vi.fn(async (_path: string, _key: string, _value: string | null) => undefined);
    const projects: Project[] = [
      {
        path: "/home/me/broken-git",
        name: "broken-git",
        lastUsed: Date.now(),
        sessions: 1,
        overrides: { error: "Unexpected token" },
        newWorktree: false,
      },
      {
        path: "/home/me/broken-plain",
        name: "broken-plain",
        lastUsed: Date.now(),
        sessions: 1,
        overrides: { error: "Unexpected token" },
      },
    ];
    view(undefined, snapshot, undefined, undefined, undefined, "", projects, onSetProject);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.queryByRole("button", { name: "Change broken-plain" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change broken-git" }));
    expect(screen.queryByRole("radiogroup", { name: "Model" })).toBeNull();
    expect(screen.getByText(/Model and mode are unavailable until the project's settings file parses\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Always start in a new worktree" }));
    await waitFor(() => expect(onSetProject).toHaveBeenCalledWith("/home/me/broken-git", "newWorktree", "on"));
  });

  it("wraps native selects in .kd-select and lists a surface's keys under Keyboard without the stale note", () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: "Appearance" }));
    expect(screen.getByRole("combobox", { name: "Working spinner" }).closest(".kd-select")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Vim" }));
    expect(screen.getByRole("combobox", { name: "Show what comes next after" }).closest(".kd-select")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    expect(screen.getByText("Accept recommended option")).toBeTruthy();
    expect(screen.queryByText(/session's own shortcuts sheet/)).toBeNull();
  });

  it("forgets what the Tour kept, says so, and has nothing to forget while its marks are off", async () => {
    const onForgetTour = vi.fn(async () => undefined);
    const shown = (tourMarks: boolean) => (
      <View
        {...{ effort: null, accounts: null, optOut: noOptOut, phone: noPhone, projects: [], mac: true }}
        settings={{ ...snapshot, tourMarks }}
        onChange={vi.fn(async () => undefined)}
        onRemoveRule={vi.fn(async () => undefined)}
        onForgetFolder={vi.fn(async () => undefined)}
        onAction={vi.fn(async () => undefined)}
        onForgetTour={onForgetTour}
        onSetProject={vi.fn(async () => undefined)}
        onAbout={vi.fn(async () => undefined)}
        find="tried"
      />
    );
    const { rerender } = render(shown(true));
    fireEvent.click(screen.getByRole("button", { name: "Forget" }));
    await screen.findByText("Forgotten. Every feature counts as not tried again.");
    expect(onForgetTour).toHaveBeenCalledOnce();
    rerender(shown(false));
    expect(screen.queryByRole("button", { name: "Forget" })).toBeNull();
  });
});
