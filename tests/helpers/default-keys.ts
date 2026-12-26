import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";

// What the window's preload does: the keys are there before the page.
Object.assign(globalThis, { moonvaneKeys: DEFAULT_KEYS });
