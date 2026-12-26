// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { useAttachments } from "../../../src/renderer/chat/images.js";
import { SessionClient } from "../../../src/renderer/session/session-client.js";
import type { SessionViews } from "../../../src/renderer/session/session-views.js";
import { keepUnsent, useUnsent } from "../../../src/renderer/session/unsent.js";
import type { UnsentMessage } from "../../../src/shared/ipc.js";

/** What main keeps, as the file does across launches. */
let kept: Record<string, readonly UnsentMessage[]>;
let failures: string[];
let clients: SessionClient[] = [];

beforeEach(() => {
  kept = {};
  failures = [];
});
afterEach(() => {
  cleanup();
  for (const c of clients) c.close();
  clients = [];
  vi.useRealTimers();
});

const says = (text: string): UnsentMessage => ({ text, images: [] });

/** The window of a launch with these sessions listed. */
async function launch(infos: Partial<SessionInfo>[] = [{ id: "a" }]) {
  const made = new Map<string, SessionClient>();
  const listeners = new Set<() => void>();
  let listed = infos;
  let firsts: { id: string; message: UnsentMessage } | null = null;
  const views = {
    client: (id: string) => {
      const own = made.get(id) ?? new SessionClient(() => ({ readyState: 0, send() {}, close() {} }) as never);
      made.set(id, own);
      clients.push(own);
      return own;
    },
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getSnapshot: () => listed.map((info) => ({ info })),
    firstsOf: (id: string) => (id === firsts?.id ? [firsts.message] : []),
  };
  keepUnsent(views as unknown as SessionViews, {
    read: async (id) => [...(kept[id] ?? [])],
    keep: async (id, messages) => {
      kept[id] = messages;
    },
    onFailure: (what) => failures.push(what),
  });
  await act(async () => undefined);
  return {
    client: (id: string) => views.client(id),
    first: (id: string | null, text = "") => {
      firsts = id === null ? null : { id, message: says(text) };
      for (const fn of listeners) fn();
    },
    list: (next: Partial<SessionInfo>[]) => {
      listed = next;
      for (const fn of listeners) fn();
    },
  };
}

const chunk = (type: string) => ({ type: "chunk", chunk: { type, threadId: "t", runId: "r" } }) as never;
/** Writes these while Claude is in a turn, so that they wait for its end. */
function waits(client: SessionClient, ...texts: string[]) {
  client.sendChat("Start");
  client.handleInbound(chunk("RUN_STARTED"));
  for (const text of texts) client.sendChat(text);
}

/** A message box as the session's view has it. */
function Box({ client }: { client: SessionClient }) {
  const [draft, setDraft] = useState("");
  const [snap, setSnap] = useState(client.getSnapshot());
  useState(() => client.subscribe(() => setSnap(client.getSnapshot())));
  const attachments = useAttachments(() => undefined);
  useUnsent(client, snap, [draft, setDraft], attachments);
  return (
    <>
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} />
      <output>{attachments.attachments.length}</output>
      <button type="button" onClick={() => attachments.restore([])}>
        No pictures
      </button>
    </>
  );
}
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const type = (value: string) => fireEvent.change(box(), { target: { value } });

it("brings the messages that waited back as one draft after a quit, not as sent, until you send or delete it", async () => {
  waits((await launch()).client("a"), "Then the tests", "And the docs");
  expect(kept.a).toEqual([says("Then the tests"), says("And the docs")]);

  const next = (await launch()).client("a");
  render(<Box client={next} />);
  expect(box().value).toBe("Then the tests\n\nAnd the docs");
  expect(next.getSnapshot().queue).toEqual([]);
  // A second quit before it is sent keeps it too.
  expect(kept.a).toEqual([says("Then the tests\n\nAnd the docs")]);

  type("");
  expect(kept.a).toEqual([]);
});

it("keeps the draft as you change it, once you pause", async () => {
  kept.a = [says("Then the tests")];
  const next = (await launch()).client("a");
  render(<Box client={next} />);
  vi.useFakeTimers();
  type("Then the tests, all of them");
  expect(kept.a).toEqual([says("Then the tests")]);
  vi.advanceTimersByTime(300);
  expect(kept.a).toEqual([says("Then the tests, all of them")]);
});

it("waits for an empty box, and gives the pictures back", async () => {
  kept.a = [{ text: "Like this", images: [{ mimeType: "image/png", data: "iVBO" }] }];
  const next = await launch([]);
  render(<Box client={next.client("a")} />);
  type("Something I began at once");
  next.list([{ id: "a" }]);
  await act(async () => undefined);
  expect(box().value).toBe("Something I began at once");
  expect(kept.a).toHaveLength(1);
  type("");
  expect(box().value).toBe("Like this");
  expect(screen.getByRole("status").textContent).toBe("1");
});

it("doesn't lose what one message can't hold: it comes when the first is gone", async () => {
  kept.a = [says("a".repeat(15_000)), says("b".repeat(15_000))];
  render(<Box client={(await launch()).client("a")} />);
  expect(box().value[0]).toBe("a");
  expect(kept.a).toHaveLength(2);
  type("");
  expect(box().value).toBe("b".repeat(15_000));
});

it("has a review's questions wait among its lines again, which has no box for a draft", async () => {
  kept.r = [says("Why this?")];
  const next = (await launch([{ id: "r", pull: { id: 7 } as never }])).client("r");
  // Another question's end doesn't send it.
  next.sendChat("And this?");
  next.handleInbound(chunk("RUN_STARTED"));
  next.handleInbound(chunk("RUN_FINISHED"));
  expect(next.getSnapshot().queue.map((q) => q.text)).toEqual(["Why this?"]);
  expect(next.getSnapshot().unsent).toEqual([]);
});

it("keeps the first message of a session that is still starting, until it runs", async () => {
  const { first } = await launch();
  first("a", "Fix the login");
  expect(kept.a).toEqual([says("Fix the login")]);
  first(null);
  expect(kept.a).toEqual([]);
});

it("says so when a message can't be kept", async () => {
  const views = await launch();
  const { client } = views;
  Object.defineProperty(kept, "a", {
    set() {
      throw new Error("No space left");
    },
  });
  waits(client("a"), "Then the tests");
  await act(async () => undefined);
  expect(failures).toEqual(["keeping a message that waits"]);
});
