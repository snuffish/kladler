// Runs by itself in MoonVane's window once it stands (`main.tsx`), apart from the first paint: hands main each feature
// the first time you use it (plan TR15), while Settings has the Tour's marks on.

import { boundKeys } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { isMac } from "../keys.js";
import { notice } from "./notice.js";

const failed = (err: Error) => {
  throw err;
};
/** Null while nothing is noticed. */
let stop: (() => void) | null = null;
let tried: Record<string, string> = {};

const used = (id: string) => {
  if (!Object.hasOwn(tried, id)) void bridge().tour.tried(id);
};

bridge().tour.marks((marks) => {
  tried = marks?.tried ?? {};
  if (marks) stop ??= notice({ mac: isMac(), keys: boundKeys, used });
  else {
    stop?.();
    stop = null;
  }
}, failed);
