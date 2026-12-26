import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { unsentOf, WaitingMessages } from "../../../src/main/sessions/waiting-messages.js";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-waiting-"));
  file = join(dir, "waiting-messages.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const launch = async () => {
  const waiting = new WaitingMessages(file, (err) => {
    throw err;
  });
  await waiting.load();
  return waiting;
};
const says = (text: string) => ({ text, images: [] });
const both = new Set(["a", "b"]);

it("gives the next launch what each session hadn't been sent, pictures too, in a file only you can read", async () => {
  const first = await launch();
  const withPicture = { text: "Like this", images: [{ mimeType: "image/png", data: "iVBO" }] };
  first.keep("a", [says("Then the tests"), withPicture], both);
  first.keep("b", [says("And the docs")], both);
  first.keep("b", [], both);
  await first.flushed();
  const next = await launch();
  expect(next.of("a")).toEqual([says("Then the tests"), withPicture]);
  expect(next.of("b")).toEqual([]);
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

it("changes nothing once MoonVane quits, since stopping a session ends its turn and lets its messages out", async () => {
  const first = await launch();
  first.keep("a", [says("Then the tests")], both);
  first.freezeForQuit();
  first.keep("a", [], both);
  await first.flushed();
  expect((await launch()).of("a")).toEqual([says("Then the tests")]);
});

it("forgets a session that is no longer listed", async () => {
  const waiting = await launch();
  waiting.keep("a", [says("Then the tests")], both);
  waiting.keep("b", [says("And the docs")], new Set(["b"]));
  await waiting.flushed();
  expect(Object.keys(JSON.parse(readFileSync(file, "utf8")))).toEqual(["b"]);
});

it("says which file it can't read, and refuses what isn't a list of messages", async () => {
  writeFileSync(file, '{"a":[{"text":1}]}');
  await expect(launch()).rejects.toThrow("waiting-messages.json is not a list of messages");
  expect(() => unsentOf([{ text: "hi" }])).toThrow("Not a list of messages");
});
