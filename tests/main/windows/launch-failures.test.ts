import { expect, it } from "vitest";
import { type LaunchFailure, launchBanner } from "../../../src/main/windows/launch-failures.js";

const lost = (session: string): LaunchFailure => ({
  session,
  what: "Resuming it",
  why: "No conversation\n",
  id: `e${session}`,
});
const at = { running: true, nameOf: (id: string) => `Session ${id}` };

it("counts the sessions that didn't come back and names each, apart from what else failed", () => {
  const read = { session: null, what: "Reading the workspaces", why: "Unexpected token", id: "e9" };
  const again = "MoonVane won't try these again on the next launch.";
  expect(launchBanner([read, lost("1"), lost("2")], at)).toEqual({
    title: "2 sessions didn't come back",
    detail: `Reading the workspaces: Unexpected token\n\nError id e9. It is in the log: Help › Reveal logs.\n\n${again}`,
    each: [
      { name: "Session 1", why: "No conversation", id: "e1" },
      { name: "Session 2", why: "No conversation", id: "e2" },
    ],
  });
  expect(launchBanner([lost("1")], at)).toMatchObject({ title: "A session didn't come back", detail: again });
  // Archived while it was starting.
  const gone = { ...at, nameOf: () => null };
  expect(launchBanner([lost("1")], gone)).toBeNull();
  expect(launchBanner([read, lost("1")], gone)).toMatchObject({ title: "Some sessions didn't come back" });
  expect(launchBanner([read], at)).toMatchObject({ title: "Some sessions didn't come back" });
  expect(launchBanner([read], { ...at, running: false })).toMatchObject({ title: "No sessions came back" });
});
