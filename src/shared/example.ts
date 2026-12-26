// MoonVane: how the Tour and its example talk (decision 1750). The example is the app on made-up data, in a frame of
// another origin and process than the window's. Each side says one thing to the other and checks all that arrives.

import type { KeyMap } from "./key-map.js";
import {
  ACCENTS,
  type Accent,
  CODE_FONTS,
  type CodeFont,
  DENSITIES,
  type Density,
  TEXT_PERCENT,
  TEXT_SIZES,
  type TextSize,
  THEMES,
  type Theme,
} from "./look.js";

/** The scheme main serves the example from, which gives it an origin and a process that aren't the window's. */
export const EXAMPLE_SCHEME = "example";

/** The window's own origin, in the app. `shell.test.ts` holds it to the one main serves. */
const WINDOW_ORIGIN = "app://kladler";

/** How the window looks, by the names Settings has for it. Main reduces motion in the frame itself. */
export type ExampleLook = {
  theme: Theme;
  accent: Accent;
  density: Density;
  codeFont: CodeFont;
  textSize: TextSize;
};

/** How the step that is asked for is done: so you can follow it, on hold where it is, at once, or at once with the
 * pointer gone, since the example is the user's now. The steps before it are always done at once. */
const PACES = ["act", "hold", "skip", "yours"] as const;
export type Pace = (typeof PACES)[number];

/** What the Tour says: which feature's demonstration to show and how far to play it (0: what it starts from). `keys`
 * are the leader, hint and command line keys as they are bound here, so those the page names work in the example. */
export type Show = { type: "show"; feature: string; step: number; pace: Pace; look: ExampleLook; keys: KeyMap };

/** What the example answers: that it got there, or in words for the user why it didn't. */
export type ExampleAnswer =
  { type: "there"; feature: string; step: number } | { type: "failed"; feature: string; step: number; why: string };

/** A frame's address, and the origin to post to and to hear from. */
export type ExamplePlace = { src: string; origin: string };

/**
 * Where a new example is for the page at `page`: a host of its own, so its storage starts empty. In the app that is
 * always main's sealed scheme. The visual tests and the board comparisons serve the build on localhost, where a
 * subdomain is another origin too. No other page has an example.
 */
export function exampleFor(page: Pick<Location, "protocol" | "hostname" | "port">): ExamplePlace {
  const host = `x-${crypto.randomUUID()}`;
  if (page.protocol === new URL(WINDOW_ORIGIN).protocol) {
    const origin = `${EXAMPLE_SCHEME}://${host}`;
    return { src: `${origin}/`, origin };
  }
  if (page.protocol === "http:" && page.hostname === "localhost") {
    const origin = `http://${host}.localhost:${page.port}`;
    return { src: `${origin}/example.html`, origin };
  }
  throw new Error(`A page on ${page.protocol}//${page.hostname} can't show an example`);
}

/** The origin of the window around the example at `page`: the only one it listens and answers to. */
export function windowAround(page: Pick<Location, "protocol" | "port">): string {
  return page.protocol === `${EXAMPLE_SCHEME}:` ? WINDOW_ORIGIN : `http://localhost:${page.port}`;
}

const fieldsOf = (data: unknown): Record<string, unknown> =>
  typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};

const oneOf = <T>(list: readonly T[], value: unknown): T | undefined => list.find((one) => one === value);

function lookIn(data: unknown): ExampleLook | null {
  const look = fieldsOf(data);
  const theme = oneOf(THEMES, look.theme);
  const accent = oneOf(ACCENTS, look.accent);
  const density = oneOf(DENSITIES, look.density);
  const codeFont = oneOf(CODE_FONTS, look.codeFont);
  const { textSize: size } = look;
  const inRange = typeof size === "number" && size >= TEXT_PERCENT.min && size <= TEXT_PERCENT.max;
  const textSize = inRange ? size : oneOf(TEXT_SIZES, size);
  if (!theme || !accent || !density || !codeFont || !textSize) return null;
  return { theme, accent, density, codeFont, textSize };
}

/** A key map; whether main would take it isn't asked again. */
function keysIn(data: unknown): KeyMap | null {
  const keys = fieldsOf(data);
  const isKeys = ["leader", "hints", "command"].every((id) => typeof keys[id] === "string");
  return isKeys ? (keys as KeyMap) : null;
}

/** The feature and step both messages name; null when `data` names none. */
function placeIn({ feature, step }: Record<string, unknown>): { feature: string; step: number } | null {
  if (typeof feature !== "string" || typeof step !== "number" || !Number.isInteger(step) || step < 0) return null;
  return { feature, step };
}

/** What the window said to the example; null for anything but a whole `Show`. */
export function showIn(data: unknown): Show | null {
  const said = fieldsOf(data);
  const place = placeIn(said);
  const look = lookIn(said.look);
  const keys = keysIn(said.keys);
  const pace = oneOf(PACES, said.pace);
  return said.type === "show" && place && pace && look && keys ? { type: "show", ...place, pace, look, keys } : null;
}

/** What the example said to the window; null for anything but a whole answer. */
export function answerIn(data: unknown): ExampleAnswer | null {
  const said = fieldsOf(data);
  const place = placeIn(said);
  if (!place) return null;
  if (said.type === "there") return { type: "there", ...place };
  return said.type === "failed" && typeof said.why === "string" ? { type: "failed", ...place, why: said.why } : null;
}

/** The look to send, from Settings as main tells them to the page. */
export const lookOf = ({ theme, accent, density, codeFont, textSize }: ExampleLook): ExampleLook => ({
  ...{ theme, accent, density, codeFont, textSize },
});
