// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { readViewed, writeViewed } from "../../../src/renderer/review/session-kept.js";

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const LINK = "9f2c41d7";
const DRAFTS = "kladler.reviewDrafts";
const VIEWED = "moonvane.reviewViewed";
const draft = (text: string) => ({ path: "a.ts", line: 1, removed: false, text });

const file = (blob: string): FileDiff => ({
  path: "a.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 0,
  blob,
  hunks: [
    {
      oldStart: 0,
      oldLines: 0,
      newStart: 1,
      newLines: 1,
      section: "",
      lines: [{ kind: "add", text: "const a = 1;", new: 1 }],
    },
  ],
});

/** Opens the review of the session that has `link`, under the id this launch gave it; what an earlier one showed goes. */
async function open(id: string, link: string, blob = "b1") {
  cleanup();
  const none = () => Promise.reject(new Error("Not part of this test"));
  render(
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      sessionId={id}
      link={link}
      diff={() => Promise.resolve([file(blob)])}
      lines={none}
      revert={none}
      open={none}
      reviewed={none}
      send={() => undefined}
    />,
  );
  return screen.findByRole("article", { name: "a.ts" });
}

const viewed = () => screen.getByText(/^\d of 1 viewed/).textContent;
const press = (key: string) => fireEvent.keyDown(screen.getByRole("article", { name: "a.ts" }), { key });

describe("what a session's review keeps", () => {
  it("gives a session its drafts back at a launch where its id is another one", async () => {
    localStorage.setItem(DRAFTS, JSON.stringify({ [LINK]: [draft("Name this")] }));
    await open("2", "0a1b2c3d");
    expect(screen.queryByText("Name this")).toBeNull();
    await open("1", LINK);
    expect(screen.getByText("Name this")).toBeTruthy();
  });

  it("moves the drafts an older version kept under a session's id to the session that has it now, once", async () => {
    localStorage.setItem(DRAFTS, JSON.stringify({ 2: [draft("From before")], [LINK]: [draft("Since then")] }));
    await open("2", LINK);
    expect(screen.getByText("From before")).toBeTruthy();
    expect(screen.getByText("Since then")).toBeTruthy();
    await open("2", "0a1b2c3d");
    expect(screen.queryByText("From before")).toBeNull();
    await open("1", LINK);
    expect(screen.getByText("From before")).toBeTruthy();
  });

  it("keeps the files you viewed through a restart, and says which changed since", async () => {
    await open("2", LINK);
    press("v");
    expect(viewed()).toMatch(/^1 of 1/);
    await open("1", LINK);
    expect(viewed()).toMatch(/^1 of 1/);
    await open("1", LINK, "b2");
    expect(viewed()).toMatch(/^0 of 1/);
    expect(screen.getByTitle("Changed since you viewed it · V")).toBeTruthy();
    press("v");
    press("v");
    await open("1", LINK, "b2");
    expect(viewed()).toMatch(/^0 of 1/);
    expect(screen.queryByTitle("Changed since you viewed it · V")).toBeNull();
  });

  it("keeps the marks of the 50 sessions you marked files in last", () => {
    const marks = new Map([["a.ts", "b1"]]);
    for (let n = 1; n <= 50; n++) writeViewed(`s${n}`, marks);
    writeViewed("s1", marks);
    writeViewed("s51", marks);
    expect(readViewed("s2").size).toBe(0);
    for (const kept of ["s1", "s3", "s51"]) expect(readViewed(kept)).toEqual(marks);
  });

  it.each(["{broken", "7"])("says so when the viewed files can't be read or kept, with %s saved", async (held) => {
    localStorage.setItem(VIEWED, held);
    await open("1", LINK);
    expect(screen.getByRole("alert").textContent).toContain("Couldn't read which files you viewed");
    press("v");
    expect(viewed()).toMatch(/^1 of 1/);
    expect(screen.getByRole("alert").textContent).toContain("Couldn't keep which files you viewed");
    expect(localStorage.getItem(VIEWED)).toBe(held);
  });

  it("leaves out marks that aren't files with the version you saw", () => {
    const mine = { link: LINK, files: [["a.ts", null]] };
    localStorage.setItem(
      VIEWED,
      JSON.stringify([null, 7, { link: 7, files: [] }, { ...mine, files: [["a.ts"]] }, mine]),
    );
    expect(readViewed(LINK)).toEqual(new Map([["a.ts", null]]));
  });
});
