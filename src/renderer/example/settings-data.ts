import type { DevOpsState, TeamChoices } from "@moonvane/azure-devops/protocol";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import type { DefaultEffort, Project, SettingsSnapshot } from "../../shared/ipc.js";
import { DEFAULT_SETTINGS, type VimSettings, vimOf } from "../../shared/settings.js";

/** The Vim-style keys as they are from the start. */
export const vim: VimSettings = vimOf(DEFAULT_SETTINGS);

export const settings: SettingsSnapshot = {
  ...DEFAULT_SETTINGS,
  trustedFolders: { "/home/me/Projects/shop-api": "fingerprint" },
  file: "~/.config/moonvane/settings.json",
  launchAtLogin: false,
  keyMap: DEFAULT_KEYS,
  keysFile: "~/.config/moonvane/keys.json",
  claude: {
    model: "opus",
    defaultMode: "plan",
    rules: { allow: ["Bash(npm test)", "Read(./docs/**)"], ask: [], deny: ["Bash(rm -rf:*)"] },
  },
};
export const projects: Project[] = [
  {
    path: "/home/me/Projects/shop-api",
    name: "shop-api",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: { value: "sonnet", file: "settings.local.json" }, defaultMode: null },
    newWorktree: true,
  },
  {
    path: "/home/me/Projects/kladler",
    name: "kladler",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: null, defaultMode: null },
    newWorktree: false,
  },
];

const shop = { organization: "contoso", projectId: "p1", project: "shop" };
export const teams: TeamChoices["teams"] = [
  { ...shop, id: "t1", name: "Payments", yours: { sprint: "Sprint 51", people: 6 } },
  { ...shop, id: "t2", name: "Checkout", yours: { sprint: "Sprint 51", people: 5 } },
  { ...shop, id: "t3", name: "Platform", yours: { sprint: null, people: 4 } },
];

export const effort: DefaultEffort = { model: "Opus 5.6", level: "high", levels: ["low", "medium", "high", "xhigh"] };
export const claudeAccount: ClaudeAccountState = {
  state: "signed-in",
  via: "keychain",
  account: { email: "sam@example.com", organization: null, subscriptionType: "max" },
};
export const devOpsAccount: DevOpsState = {
  state: "signed-in",
  via: "token",
  account: { id: "u-sam", name: "Sam Lind", email: "", organizations: ["contoso"] },
  sync: null,
  stops: false,
  rights: null,
};
