// The example's page (decision 1750): the app itself on made-up data, in a frame of the Tour. It waits for the Tour to
// say what to show and says when it is there. It loads the rest only then, so it hears the Tour from its first moment:
// the frame's `load` event comes after this file has run.

import { type ExampleAnswer, type Show, showIn, windowAround } from "../../shared/example.js";
import type { KeyMap } from "../../shared/key-map.js";
import { errorText } from "../error-text.js";
import type { Step } from "../tour/features/demonstration.js";
import { wear } from "./look.js";
import { beginStep, holdTimers, keepPace } from "./pace.js";
import type { Stage } from "./play.js";
import type { Start } from "./start.js";

/** Longer than a slow computer takes to draw the window, which it can't tell from one that never will. */
const MOST_START_MS = 15_000;
const LOOK_MS = 20;

const around = windowAround(location);
const answer = (said: ExampleAnswer) => window.parent.postMessage(said, around);

/** Why it didn't start, for the user: Chromium names a file it couldn't load by its address. */
const whyNot = (err: unknown) =>
  /dynamically imported module|preload CSS/.test(errorText(err)) ? "A file of it couldn't be read." : errorText(err);

/** A feature's demonstration with its steps left to play, or none. */
type Playing = { steps: readonly Step[]; stage: Stage; at: number; entered: boolean };

/** What `id`'s demonstration starts from, and its steps; the app at work and no steps for a feature without one. */
async function demonstrationOf(id: string): Promise<{ start: Start; steps: readonly Step[] }> {
  const { FEATURE_GROUPS } = await import("../tour/features/index.js");
  const group = FEATURE_GROUPS.find((g) => g.features.some((f) => f.id === id));
  const shown = group?.features.find((f) => f.id === id)?.demonstration;
  const steps = shown?.steps ?? [];
  if (shown?.from === undefined) {
    const { start, waiting } = await import("./demo-data.js");
    return { start: { data: { ...start, waiting } }, steps };
  }
  const start = (await group?.starts?.())?.[shown.from];
  if (!start) throw new Error(`Nothing is called “${shown.from}”.`);
  return { start: start(), steps };
}

/** Starts the app on what the feature's demonstration starts from, and ends once it is drawn and hears keys. */
async function start(feature: string, bound: KeyMap): Promise<Playing> {
  const [
    { installBridge },
    { withEntries },
    { settings, vim },
    { setClock },
    { installFocus },
    { keysFor },
    { start, steps },
  ] = await Promise.all([
    import("./bridge.js"),
    import("./with-entries.js"),
    import("./settings-data.js"),
    import("./start.js"),
    import("./focus.js"),
    import("./play.js"),
    demonstrationOf(feature),
  ]);
  const keys = keysFor(steps, bound);
  if (start.at !== undefined) setClock(start.at);
  installFocus();
  installBridge(withEntries({ ...start.data, settings: { ...settings, keyMap: keys } }));
  window.moonvane.onVimKeys = (fn) => {
    fn({ ...vim, keys });
    return () => undefined;
  };
  window.moonvaneKeys = keys;
  start.answers?.(window.moonvane);
  const playing: Playing = { steps, stage: { keys, happens: start.happens ?? {} }, at: 0, entered: false };
  if (start.page) {
    await start.page();
    return playing;
  }
  let failed: string | null = null;
  // The app has main log a view it couldn't draw. An example has no log, and when it is the whole window, nothing shows.
  window.moonvane.viewFailed = async (view, text) => {
    if (view === "MoonVane") failed = text.split("\n")[0] ?? text;
    throw new Error("an example has no log");
  };
  const onError = (e: ErrorEvent) => {
    // Chromium's note on a size that changed while it measured is an event of this kind too, without an error.
    if (e.error) failed = errorText(e.error);
  };
  window.addEventListener("error", onError);
  await import("../main.js");
  const until = Date.now() + MOST_START_MS;
  const hearsKeys = () => (window as unknown as { hearsKeys?: boolean }).hearsKeys === true;
  while (!hearsKeys() && failed === null && Date.now() < until) await new Promise((r) => setTimeout(r, LOOK_MS));
  window.removeEventListener("error", onError);
  if (failed !== null) throw new Error(failed);
  if (!hearsKeys()) throw new Error("It took too long.");
  return playing;
}

holdTimers();

let started: Promise<Playing> | null = null;
/** The last thing asked for: a step waits for the one before it. */
let asked: Promise<void> = Promise.resolve();

async function show({ feature, step, pace, keys }: Show): Promise<void> {
  let playing: Playing;
  try {
    started ??= start(feature, keys);
    playing = await started;
  } catch (err) {
    answer({ type: "failed", feature, step: 0, why: `The example couldn't start. ${whyNot(err)}` });
    return;
  }
  const { steps, stage } = playing;
  if (step > steps.length) {
    answer({ type: "failed", feature, step, why: `This demonstration has no step ${step}.` });
    return;
  }
  const [{ play }, { enter, leave }] = await Promise.all([import("./play.js"), import("./pointer.js")]);
  if (steps.length > 0 && !playing.entered) enter();
  playing.entered = true;
  for (const next of steps.slice(playing.at, step)) {
    beginStep(playing.at + 1);
    try {
      await play(next, stage);
    } catch (err) {
      answer({ type: "failed", feature, step: playing.at + 1, why: errorText(err) });
      return;
    }
    playing.at += 1;
  }
  if (pace === "yours") leave();
  answer({ type: "there", feature, step });
}

window.addEventListener("message", (e: MessageEvent<unknown>) => {
  if (e.source !== window.parent || e.origin !== around) return;
  const said = showIn(e.data);
  if (!said) return;
  wear(said.look);
  // At once, also for a step that is under way.
  keepPace(said.pace, said.step);
  asked = asked.then(() => show(said));
});

// Esc gives the keyboard back, when it is the user's: a demonstration's own keys aren't trusted.
window.addEventListener("keydown", (e) => e.isTrusted && e.key === "Escape" && window.parent.focus(), true);

// The next example has another host, so what this one kept would stay in the profile for nothing.
window.addEventListener("pagehide", () => localStorage.clear());
