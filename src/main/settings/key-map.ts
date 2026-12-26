// Your key map (Settings › Vim, decision 0022): `keys.json` in the profile rebinds the window's three Vim keys, the
// leader, the hint key and the command line key. No Electron import, so tests read real files.

import { watch } from "node:fs";
import { basename, dirname } from "node:path";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type BoundKeys, DEFAULT_KEYS } from "../../shared/default-keys.js";
import { DEFAULT_KEY_MAP, KEY_ROWS, type KeyMap, type KeyRow } from "../../shared/key-map.js";
import { holderOf } from "../../shared/shortcut-list.js";

/** What each key map entry starts, as the file's errors and Settings › Vim name it. */
const NAMES: Record<keyof KeyMap, string> = { leader: "the leader", hints: "hints", command: "the command line" };

/**
 * What a key map couldn't have while MoonVane checked it against a short list of its own. A file from then may start
 * hints with a key that only some views have, such as T, and goes on working.
 */
const ALWAYS_REFUSED = "?/[]123456789GHIJKLORSUVZ";

const WHICH = Object.keys(NAMES) as (keyof KeyMap)[];

/** What has the key of `which` in `map` already, as an error says it: another entry or any other shortcut; or null. */
function heldBy(which: keyof KeyMap, map: KeyMap): string | null {
  const keys: BoundKeys = { ...DEFAULT_KEYS };
  for (const one of WHICH) keys[one] = capital(map[one]);
  const other = WHICH.find((one) => one !== which && keys[one] === keys[which]);
  if (other) return `${NAMES[other]} has it`;
  const holder = holderOf(which, keys[which], keys);
  return holder && `“${holder.name}” in ${holder.tab} has it`;
}

/** A letter as `DEFAULT_KEYS` has it; the file may have it in either case. */
const capital = (key: string) => (key.length === 1 ? key.toUpperCase() : key);

/** One entry's shape: `Space` or a single character other than a space. */
function keyOf(value: unknown, which: string, at: string): string {
  if (typeof value === "string" && (value === "Space" || ([...value].length === 1 && value.trim() !== ""))) {
    return value;
  }
  throw new Error(`${at}"${which}" must be Space or one key, not ${JSON.stringify(value)}`);
}

/** The entries of `data` over `base`, each the shape of a key; an error starts with `at`, the file it came from, if any. */
function keyMapOf(data: Record<string, unknown>, base: KeyMap, at: string): KeyMap {
  const unknown = Object.keys(data).find((k) => !WHICH.some((w) => w === k));
  if (unknown !== undefined) throw new Error(`${at}there is no key "${unknown}" to rebind`);
  const { leader = base.leader, hints = base.hints, command = base.command } = data;
  return {
    leader: keyOf(leader, "leader", at),
    hints: keyOf(hints, "hints", at),
    command: keyOf(command, "command", at),
  };
}

const taken = (map: KeyMap, which: keyof KeyMap, held: string, at = "") =>
  new Error(`${at}${capital(map[which])} can't start ${NAMES[which]}: ${held}`);

/**
 * The key map, with the default for any key not set. Throws on a file that isn't a key map, or that gives a key
 * something else holds, naming what holds it.
 */
export async function readKeyMap(file: string): Promise<KeyMap> {
  const data = await readJsonFile(file);
  if (data === undefined) return { ...DEFAULT_KEY_MAP };
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  const map = keyMapOf(data, DEFAULT_KEY_MAP, `${file}: `);
  for (const which of WHICH) {
    const held = heldBy(which, map);
    const isTwice = WHICH.some((one) => one !== which && capital(map[one]) === capital(map[which]));
    if (held && (isTwice || ALWAYS_REFUSED.includes(capital(map[which])))) throw taken(map, which, held, `${file}: `);
  }
  return map;
}

/** `map` with the row's key bound to `key`, as Settings › Vim's Change sends it; throws when something holds it. */
export function rebind(map: KeyMap, row: KeyRow, key: unknown): KeyMap {
  const which = KEY_ROWS[row];
  const next = keyMapOf({ [which]: key }, map, "");
  const held = heldBy(which, next);
  if (held) throw taken(next, which, held);
  return next;
}

/** Replaces the key map in one rename. */
export async function writeKeyMap(file: string, map: KeyMap): Promise<void> {
  await writeJsonAtomic(file, map);
}

/** How long the key map must stay unchanged before it counts as saved: an editor may write it in several steps. */
const SETTLE_MS = 200;

/**
 * Calls `saved` once `file` has been written and left alone for a moment. Watches its folder, not the file: an editor
 * that saves by renaming a new file over it would end a watch on the file. Throws when the folder can't be watched.
 * Returns how to stop.
 */
export function watchKeyMap(file: string, saved: () => void, onError: (err: Error) => void): () => void {
  let settle: NodeJS.Timeout | undefined;
  const watcher = watch(dirname(file), (_event, name) => {
    if (name !== basename(file)) return;
    clearTimeout(settle);
    settle = setTimeout(saved, SETTLE_MS);
  }).on("error", onError);
  return () => {
    clearTimeout(settle);
    watcher.close();
  };
}
