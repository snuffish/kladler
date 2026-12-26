import { expect, it } from "vitest";
import type { Answered } from "../../../src/main/needs-you/needs-you.js";
import { phoneListOf, phoneShownOf } from "../../../src/main/phone/phone-list.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import type { Entry, Waiting } from "../../../src/shared/cards.js";

const session = (id: string, more: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  link: `link-${id}`,
  cwd: "/work/shop-web",
  state: "running",
  startedAt: 1,
  ...more,
});
const sources = (sessions: SessionInfo[], entries: Entry[] = [], busy: string[] = [], answered: Answered[] = []) => ({
  cards: entries.filter((e): e is Waiting => "sessionId" in e),
  answered,
  // The queue has an answered card no more.
  entries: entries.filter((e) => !answered.some(({ item }) => item === e)),
  sessions,
  nameOf: (id: string) => `Session ${id}`,
  working: (id: string) => busy.includes(id),
  doing: new Map([
    ["a", { name: "Bash", description: "Run the tests" }],
    ["b", { name: "mcp__github__get_issue" }],
    ["c", { name: "mcp__kladler-phase__report" }],
  ]),
  latest: (id: string) => (id === "link-1" ? { words: [{ from: "claude" as const, text: "Tests pass." }] } : null),
  unread: (id: string) => (id === "link-a" ? ["Then this"] : []),
});
const from = (...args: Parameters<typeof sources>) => phoneListOf(sources(...args));

it("puts what needs you on top in Needs you's order, and lists its session once", () => {
  const approval = { id: "c1", kind: "approval", tool: "Bash", detail: "git push origin refund-table" };
  const question = { id: "c2", kind: "question", questions: [{ question: "Which layout?", options: [] }] };
  const entries = [
    { sessionId: "2", card: question, since: 5 },
    { sessionId: "1", card: approval, since: 9 },
    { card: { id: "asked:3/1", kind: "asked" }, since: 1, asked: { sessionId: "3", question: "Go on?", at: 1 } },
  ] as unknown as Entry[];
  const { waiting, sessions } = from([session("1"), session("2"), session("3")], entries);
  expect(waiting).toEqual([
    { id: "c2", session: "link-2", name: "Session 2", line: "Which layout?", ring: "waiting", at: 5 },
    {
      id: "c1",
      session: "link-1",
      name: "Session 1",
      line: "Approve Bash: git push origin refund-table",
      ring: "waiting",
      at: 9,
    },
  ]);
  expect(sessions.map((s) => s.id)).toEqual(["3"]);
});

it("says which sessions MoonVane cut off, and leaves a coordinator's to the coordinator, as the sidebar does", () => {
  const all = [
    session("a", { cut: "quit" }),
    session("b", { cut: "crash" }),
    session("c", { cut: "quit", startedBy: "a" }),
  ];
  const lines = from(all).sessions.map((s) => [s.id, s.line]);
  expect(Object.fromEntries(lines)).toEqual({ a: "Stopped by quit", b: "Stopped with MoonVane", c: "Idle" });
});

it("says what each session does, the latest first", () => {
  const all = [
    session("idle", { activeAt: 3 }),
    session("done", { activeAt: 8, done: true, checked: { tests: "passed", count: 12 } }),
    session("stopped", { activeAt: 2, state: "stopped" }),
    ...["a", "b", "c", "d"].map((id, i) => session(id, { activeAt: 20 - i })),
  ];
  expect(from(all, [], ["a", "b", "c", "d"]).sessions.map(({ id, ring, line }) => [id, ring, line])).toEqual([
    ["a", "working", "Run the tests"],
    ["b", "working", "Running get_issue"],
    ["c", "working", "Working"],
    ["d", "working", "Working"],
    ["done", "done", "Done, tests ran"],
    ["idle", "idle", "Idle"],
    ["stopped", "idle", "Stopped"],
  ]);
});

const approval = { sessionId: "1", card: { id: "c1", kind: "approval", tool: "Bash", detail: "git push" }, since: 9 };
const layout = {
  sessionId: "2",
  card: {
    id: "s",
    kind: "surface",
    title: "Which layout?",
    choices: [{ id: "a", title: "Compact" }],
    recommended: "a",
    multi: false,
  },
  since: 5,
};

it("keeps an answered card's row where it was until its answer goes, with what you said", () => {
  const entries = [approval, layout] as unknown as Entry[];
  const said = (answer: object) =>
    from(
      [session("1"), session("2")],
      entries,
      [],
      [{ item: entries[0], msg: { type: "answer", id: "c1", answer }, until: 99 } as Answered],
    ).waiting.map(({ id, ring, line, until }) => [id, ring, line, until]);
  const waits = ["s", "waiting", "Which layout?", undefined];
  expect(said({ decision: "allow" })).toEqual([["c1", "done", "Allowed", 99], waits]);
  expect(said({ decision: "deny" })).toEqual([["c1", "done", "Denied", 99], waits]);
  // Claude revised the surface after you picked: the queue has a new one, and the answer the one you saw.
  const reply = { type: "surface-reply", id: "s", reply: "" };
  const picked = [{ item: { ...layout }, msg: reply, until: 99 } as unknown as Answered];
  expect(from([session("2")], [entries[1] as Entry], [], picked).waiting[0]).toMatchObject({ ring: "done", until: 99 });
});

it("shows an open card with all it asks and its session's last words, and none once it is answered or gone", () => {
  const entries = [approval, layout] as unknown as Entry[];
  const all = sources([session("1", { state: "running" }), session("2")], entries);
  const shown = phoneShownOf({ session: "link-1", card: "c1" }, all);
  expect(shown.card).toEqual({
    ...{ id: "c1", name: "Session 1", folder: "shop-web", title: "Approve Bash?", at: 9 },
    ask: { kind: "approval", detail: "git push" },
  });
  expect(shown.session?.latest?.words).toEqual([{ from: "claude", text: "Tests pass." }]);
  expect(phoneShownOf({ session: "link-2", card: "s" }, all).card?.ask).toEqual({
    kind: "pick",
    choices: [{ id: "a", title: "Compact" }],
    recommended: "a",
  });
  const noRec = { ...layout, card: { ...layout.card, recommended: undefined } };
  expect(
    phoneShownOf({ session: "link-2", card: "s" }, sources([session("2")], [noRec] as unknown as Entry[])).card?.ask,
  ).toEqual({
    kind: "pick",
    choices: [{ id: "a", title: "Compact" }],
    recommended: null,
  });
  expect(phoneShownOf({ session: "link-2", card: "c1" }, all).card).toBeNull();
  const answered = [{ item: entries[0], msg: { type: "answer", id: "c1", answer: {} }, until: 99 } as Answered];
  expect(phoneShownOf({ session: "link-1", card: "c1" }, { ...all, answered }).card).toBeNull();
});

it("shows a phone what an edit would change", () => {
  const change = { path: "src/vat.ts", isNew: false, lines: [{ kind: "add", text: "a", n: 1 }] };
  const card = { id: "e", kind: "approval", tool: "Edit", detail: "/work/src/vat.ts", change };
  const all = sources([session("1")], [{ sessionId: "1", card, since: 1 }] as unknown as Entry[]);
  const shown = phoneShownOf({ session: "link-1", card: "e" }, all).card;
  expect(shown).toMatchObject({ title: "Edit vat.ts?", ask: { change } });
});

it("leaves to the computer what isn't one answer, or comes from no session", () => {
  const entries = [
    { sessionId: "1", card: { id: "t", kind: "trust", cwd: "/w" }, since: 1 },
    { ...layout, card: { ...layout.card, multi: true } },
    {
      card: { id: "m", kind: "mention" },
      since: 1,
      mention: { id: 7, comment: { author: { name: "Kim" }, text: "Hi" } },
    },
  ] as unknown as Entry[];
  const all = sources([session("1"), session("2")], entries);
  const asks = [
    { session: "link-1", card: "t" },
    { session: "link-2", card: "s" },
    { session: null, card: "m" },
  ].map((at) => phoneShownOf(at, all).card?.ask.kind);
  expect(asks).toEqual(["elsewhere", "elsewhere", "elsewhere"]);
});

it("says of an open session whether it can take a message", () => {
  const all = sources([session("1", { state: "stopped" }), session("a")], [], ["a"]);
  expect(phoneShownOf({ session: "link-1", card: null }, all).session).toMatchObject({
    running: false,
    line: "Stopped",
  });
  expect(phoneShownOf({ session: "link-a", card: null }, all).session).toMatchObject({
    ...{ running: true, ring: "working", line: "Run the tests", latest: null, unread: ["Then this"] },
  });
  const ended = sources([session("1", { stoppedAt: 5, gone: true }), session("2", { stoppedAt: 5 })]);
  expect(["1", "2"].map((id) => phoneShownOf({ session: `link-${id}`, card: null }, ended).session?.running)).toEqual([
    false,
    true,
  ]);
  expect(phoneShownOf({ session: "gone", card: null }, all).session).toBeNull();
});
