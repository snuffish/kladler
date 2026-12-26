import { describe, expect, it } from "vitest";
import { DEFAULT_KEYS } from "../../src/shared/default-keys.js";
import { answerIn, exampleFor, lookOf, type Show, showIn, windowAround } from "../../src/shared/example.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";

const show: Show = {
  type: "show",
  feature: "undo-answer",
  step: 0,
  pace: "act",
  look: lookOf(DEFAULT_SETTINGS),
  keys: DEFAULT_KEYS,
};

describe("where an example is", () => {
  it("is on another host each time, so that none finds what the one before kept", () => {
    const page = { protocol: "app:", hostname: "kladler", port: "" };
    const [one, other] = [exampleFor(page), exampleFor(page)];
    expect(one.src).toMatch(/^example:\/\/x-[\w-]+\/$/);
    expect(one.origin).not.toBe(other.origin);
  });

  it("is another origin too where the build is served on localhost, and nowhere else", () => {
    const { src, origin } = exampleFor({ protocol: "http:", hostname: "localhost", port: "4173" });
    expect(src).toMatch(/^http:\/\/x-[\w-]+\.localhost:4173\/example\.html$/);
    expect(new URL(src).origin).toBe(origin);
    expect(windowAround(new URL(src))).toBe("http://localhost:4173");
    for (const [protocol, hostname] of [
      ["https:", "phone.example.ts.net"],
      ["http:", "127.0.0.1"],
      ["file:", ""],
    ] as const)
      expect(() => exampleFor({ protocol, hostname, port: "" })).toThrow("can't show an example");
  });
});

describe("what the Tour and the example say", () => {
  it("is read as it was sent", () => {
    expect(showIn(structuredClone(show))).toEqual(show);
    expect(showIn({ ...show, look: { ...show.look, textSize: 110 } })?.look.textSize).toBe(110);
    expect(showIn({ ...show, pace: "fast" })).toBeNull();
    const there = { type: "there", feature: "a", step: 2 };
    expect(answerIn(there)).toEqual(there);
    const failed = { type: "failed", feature: "a", step: 0, why: "No." };
    expect(answerIn(failed)).toEqual(failed);
  });

  it("keeps only what is known of a message, so nothing else travels with it", () => {
    expect(showIn({ ...show, more: 1, look: { ...show.look, css: "*{}" } })).toEqual(show);
    expect(answerIn({ type: "there", feature: "a", step: 0, open: "https://a.example" })).toEqual({
      ...{ type: "there", feature: "a", step: 0 },
    });
  });

  it("is dropped when it isn't whole", () => {
    const bad = [
      ...[null, "show", 1, [], {}],
      { ...show, type: "there" },
      { ...show, feature: 1 },
      { ...show, step: -1 },
      { ...show, step: 0.5 },
      { ...show, step: "0" },
      { ...show, keys: { leader: "Space" } },
      { ...show, look: null },
      { ...show, look: { ...show.look, theme: "dark" } },
      { ...show, look: { ...show.look, accent: "red; }" } },
      { ...show, look: { ...show.look, textSize: 1000 } },
    ];
    for (const data of bad) expect(showIn(data), JSON.stringify(data)).toBeNull();
    for (const data of [null, show, { type: "there", feature: "a" }, { type: "failed", feature: "a", step: 0 }])
      expect(answerIn(data), JSON.stringify(data)).toBeNull();
  });
});
