import { act } from "@testing-library/react";
import { onTestFinished } from "vitest";
import { setKeys } from "../../src/renderer/bound-keys.js";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import type { KeyMap } from "../../src/shared/key-map.js";

/** Changes shortcuts as `keys.json` does, until the test ends. */
export function bindKeys(keys: Partial<KeyMap>): void {
  act(() => setKeys({ ...DEFAULT_KEYS, ...keys }));
  onTestFinished(() => act(() => setKeys(DEFAULT_KEYS)));
}
