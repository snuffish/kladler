// What the Tour lists (plan TR2): every feature a user can reach, as plain data in one file per group. Nothing of it is
// in the window's first paint. `docs/reference/features.md` is compared with it, and tests name a key, a command, a
// setting or a view that no feature here claims.

import type { SettingKey } from "../../../shared/ipc.js";
import { type KeyMap, systemText } from "../../../shared/key-map.js";
import type { DevOpsTab } from "../../devops/place.js";
import type { Start } from "../../example/start.js";
import { keyLabel } from "../../keys.js";
import type { SECTION_NAMES } from "../../settings/section-names.js";
import type { ShortcutGroup } from "../../shortcuts/shortcut-groups.js";
import type { View } from "../../window/route.js";
import type { Demonstration } from "./demonstration.js";

/** A row of the `?` sheet: its tab and its name. Not its keys, which a tab can have twice. */
export type ShortcutClaim = `${ShortcutGroup["title"]}: ${string}`;

/** What a feature is in the code. Each of these belongs to one feature, or stands in `unclaimed.ts`. */
export interface Claims {
  shortcuts?: readonly ShortcutClaim[];
  /** Commands of the palette, by their id without `command-`. */
  commands?: readonly string[];
  /** Rows of Settings, and sections that list something else than rows. */
  settings?: readonly (SettingKey | "permissions" | "projects" | "advanced")[];
  /** Commands of the command line. */
  line?: readonly string[];
  views?: readonly View[];
}

/** The real view where a feature is, which "Open …" shows. `session` is one of your own. */
export type Place =
  | "session"
  | "review"
  | "needs-you"
  | "home"
  | "pulls"
  | "history"
  | "history:decisions"
  | "history:plans"
  | "palette"
  | "shortcuts"
  | "devops"
  | `devops:${Exclude<DevOpsTab, "work">}`
  | `settings:${keyof typeof SECTION_NAMES}`;

/**
 * What a feature says of itself. Its texts have the Mac's keys, and `{leader}`, `{hints}` and `{command}` for the three
 * keys you can bind; `written` puts this computer's in.
 */
interface Described extends Claims {
  /** Never changes, also when the name does: what you tried is kept by it. */
  id: string;
  name: string;
  /** What it does, in a sentence or two. */
  does: string;
  /** Where to find it. */
  wayIn: string;
  /** Its keys, as the line under its name has them. */
  keys?: string;
  /** What it wants before it does anything, beside a folder and your Claude sign-in. */
  needs?: string;
  /** None for what is outside the window. */
  place?: Place;
}

/** With a demonstration, or else with why the Tour can't show it. One with neither doesn't compile. */
export type Feature = Described &
  (
    | { demonstration: Demonstration; noDemonstration?: undefined }
    | { demonstration?: undefined; noDemonstration: string }
  );

export interface FeatureGroup {
  name: string;
  features: readonly Feature[];
  /** What its demonstrations start from, by name; loaded in the example alone. */
  starts?: () => Promise<Record<string, () => Start>>;
}

/** A feature's text with this computer's keys, and the leader, hint and command line keys as they are bound. */
export const written = (text: string, mac: boolean, keys: KeyMap): string =>
  systemText(text, mac).replace(/\{(leader|hints|command)\}/g, (_, key: keyof KeyMap) => keyLabel(keys[key]));
