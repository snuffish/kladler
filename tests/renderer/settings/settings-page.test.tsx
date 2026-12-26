// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SETTINGS_START } from "../../../src/renderer/settings/place.js";
import { SettingsPage } from "../../../src/renderer/settings/SettingsPage.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import type { DefaultEffort, SettingsSnapshot } from "../../../src/shared/ipc.js";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const none: DefaultEffort = { model: "Opus 5.6", level: null, levels: ["low", "medium", "high", "xhigh"] };

it("reads the settings again when the window gets the focus, since the CLI may have changed Claude Code's file", async () => {
  let model = "opus";
  let listening = 0;
  const onChange = (fn: (s: SettingsSnapshot) => void) => {
    listening++;
    fn({
      ...DEFAULT_SETTINGS,
      claude: { model, defaultMode: null, rules: { allow: [], ask: [], deny: [] } },
      file: "",
      launchAtLogin: false,
      keyMap: DEFAULT_KEYS,
      keysFile: "",
    });
    return () => void listening--;
  };
  vi.stubGlobal("moonvane", { settings: { onChange, projects: async () => [], effort: async () => none } });
  const at = { ...SETTINGS_START, section: "sessions" };
  const page = render(<SettingsPage at={at} onAt={vi.fn()} onBack={vi.fn()} mac />);
  const picked = (name: string) =>
    within(screen.getByRole("radiogroup", { name: "Model" }))
      .getByRole("radio", { name })
      .getAttribute("aria-checked");
  await act(async () => undefined);
  expect(picked("Opus")).toBe("true");
  model = "sonnet";
  await act(async () => void window.dispatchEvent(new Event("focus")));
  expect(picked("Sonnet")).toBe("true");
  expect(listening).toBe(1);
  page.unmount();
  expect(listening).toBe(0);
});
