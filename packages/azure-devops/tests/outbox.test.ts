import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { DevOpsRefused, Unreachable } from "../src/get.js";
import type { WorkItemDetails, WorkItemKey } from "../src/item.js";
import { type Approved, Outbox, type Unsent } from "../src/outbox.js";
import type { Move, Moved, Sent } from "../src/write.js";

const newFile = () => join(mkdtempSync(join(tmpdir(), "kd-outbox-")), "devops-outbox.json");

const move = (from: string, to: string, rev = 5): Approved => {
  const change: Move = { what: "state", rev, from, to, comment: null, filled: [] };
  return { change };
};
const reply = (text: string): Approved => ({ comment: { draft: text, text, mentions: [] } });

const waits = (key: string, approved: Approved, id = 9012, rev = 5): Omit<Unsent, "held"> => ({
  ...{ key, organization: "shop", id, title: "Retry declined cards", rev, approved },
});

async function opened(file: string) {
  const outbox = new Outbox(file, () => undefined);
  await outbox.load();
  return outbox;
}

/** Azure DevOps with items at a revision and a state, which each change that is sent moves on by one. */
function azure(items: Record<number, { rev: number; state: string }>) {
  const sent: string[] = [];
  const itemOf = ({ id }: WorkItemKey) => {
    const item = items[id];
    if (!item) throw new DevOpsRefused(`#${id} is gone`, 404);
    return item;
  };
  const read = async (key: WorkItemKey) => ({ ...itemOf(key) }) as WorkItemDetails;
  const send = vi.fn(async (one: Unsent): Promise<Sent | Moved> => {
    const item = itemOf(one);
    item.rev++;
    if ("change" in one.approved) item.state = one.approved.change.to;
    sent.push(one.key);
    return { state: "sent" };
  });
  return { items, sent, read, send, goOut: (outbox: Outbox, account = "me") => outbox.goOut(account, read, send) };
}

const heldIn = (outbox: Outbox) => outbox.waiting().map(({ key, held }) => [key, held]);

it("keeps what waits across a restart, readable by you only, and sends it in order", async () => {
  const file = newFile();
  const before = await opened(file);
  await before.add("me", waits("a", move("New", "Active")));
  await before.add("me", waits("b", reply("On it"), 9013, 2));
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const outbox = await opened(file);
  expect(outbox.waiting()).toEqual(before.waiting());
  const { goOut, sent } = azure({ 9012: { rev: 5, state: "New" }, 9013: { rev: 2, state: "New" } });
  await goOut(outbox);
  expect(sent).toEqual(["a", "b"]);
  expect(outbox.waiting()).toEqual([]);
  expect(existsSync(file)).toBe(false);
});

it("sends two changes to one item in order, the second from what the first made of it", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", move("New", "Active")));
  await outbox.add("me", waits("b", move("New", "Resolved")));
  await outbox.add("me", waits("c", reply("Done")));
  const { goOut, send, items } = azure({ 9012: { rev: 5, state: "New" } });
  await goOut(outbox);
  expect(send.mock.calls.map(([{ key, rev }]) => [key, rev])).toEqual([
    ["a", 5],
    ["b", 6],
    ["c", 7],
  ]);
  expect(send.mock.calls[1]?.[0].approved).toEqual(move("Active", "Resolved", 6));
  expect(items[9012]).toEqual({ rev: 8, state: "Resolved" });
});

it("holds a change whose item someone changed, with those after it, and sends both once you say so", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", move("New", "Resolved")));
  await outbox.add("me", waits("b", reply("Done")));
  await outbox.add("me", waits("c", reply("Hi"), 9013));
  const { goOut, sent, items } = azure({ 9012: { rev: 7, state: "Active" }, 9013: { rev: 5, state: "New" } });
  await goOut(outbox);
  expect(sent).toEqual(["c"]);
  const held = [
    ["a", { why: "changed", rev: 7, now: "Active" }],
    ["b", null],
  ];
  expect(heldIn(outbox)).toEqual(held);
  // It isn't tried again until you answer, and then only on the item you were told of.
  items[9012] = { rev: 8, state: "Active" };
  await goOut(outbox);
  expect(heldIn(outbox)).toEqual(held);
  await outbox.release("a");
  await goOut(outbox);
  expect(heldIn(outbox)[0]).toEqual(["a", { why: "changed", rev: 8, now: null }]);
  await outbox.release("a");
  await goOut(outbox);
  // One answer releases both the move and the comment behind it on the same item.
  expect(sent).toEqual(["c", "a", "b"]);
  expect(items[9012]).toEqual({ rev: 10, state: "Resolved" });
  expect(outbox.waiting()).toEqual([]);
});

it("records specifically what a teammate changed and holds a conflicting follower instead of auto-releasing it", async () => {
  const outbox = await opened(newFile());
  const seen = {
    title: "Retry declined cards",
    state: "New",
    sprint: "Payments\\Sprint 50",
    assigned: "You",
    description: "<p>Old</p>",
    criteria: "",
    comments: 1,
  };
  await outbox.add("me", { ...waits("a", move("New", "Active")), seen });
  await outbox.add("me", { ...waits("b", reply("Done")), seen });
  await outbox.add("me", {
    ...waits("c", {
      change: {
        what: "description",
        rev: 5,
        from: "<p>Old</p>",
        to: "<p>Mine</p>",
        markdown: false,
        comment: null,
        filled: [],
      },
    }),
    seen,
  });
  let rev = 7;
  const sent: string[] = [];
  const read = async (): Promise<WorkItemDetails> =>
    ({
      organization: "shop",
      id: 9012,
      rev,
      title: "Retry card once",
      state: "New",
      sprint: "Payments\\Sprint 50",
      assigned: { name: "You" },
      changedBy: "Sara Holm",
      description: { format: "html", text: "<p>Theirs</p>" },
      criteria: null,
      comments: [{ id: 1 }, { id: 2 }],
    }) as unknown as WorkItemDetails;
  const send = async (one: Unsent): Promise<Sent | Moved> => {
    rev++;
    sent.push(one.key);
    return { state: "sent" };
  };
  await outbox.goOut("me", read, send);
  expect(heldIn(outbox)[0]).toEqual([
    "a",
    {
      why: "changed",
      rev: 7,
      now: null,
      who: "Sara Holm",
      what: ['the title to "Retry card once"', "the description", "1 new comment"],
      fields: ["title", "description", "comments"],
    },
  ]);
  await outbox.release("a");
  await outbox.goOut("me", read, send);
  // Move and reply go out; description edit stays held because Sara also edited the description.
  expect(sent).toEqual(["a", "b"]);
  expect(heldIn(outbox)).toEqual([
    [
      "c",
      expect.objectContaining({
        why: "changed",
        rev: 9,
        now: "<p>Theirs</p>",
      }),
    ],
  ]);
});

it("holds the next change when someone's own came in right after the first", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", reply("One")));
  await outbox.add("me", waits("b", reply("Two")));
  const { read, send, items } = azure({ 9012: { rev: 5, state: "New" } });
  await outbox.goOut("me", read, async (one) => {
    const sent = await send(one);
    items[9012] = { rev: 7, state: "New" };
    return sent;
  });
  expect(heldIn(outbox)).toEqual([["b", { why: "changed", rev: 7, now: null }]]);
});

it("won't send again what may have arrived: without an answer, or when MoonVane quit before one", async () => {
  const file = newFile();
  const outbox = await opened(file);
  await outbox.add("me", waits("a", reply("One")));
  const { read, send, goOut } = azure({ 9012: { rev: 5, state: "New" } });
  void outbox.goOut("me", read, () => new Promise(() => undefined));
  await vi.waitFor(() => expect(readFileSync(file, "utf8")).toContain("going"));
  expect(heldIn(outbox)).toEqual([["a", { why: "going" }]]);
  const next = await opened(file);
  expect(heldIn(next)).toEqual([["a", { why: "unsure" }]]);
  await goOut(next);
  await expect(next.release("a")).rejects.toThrow("can't be sent as it is");
  expect(send).not.toHaveBeenCalled();
});

it("records an online send on disk as going without showing it as waiting, cleans up or keeps it waiting, and reloads it as unsure", async () => {
  const file = newFile();
  const changed = vi.fn();
  const outbox = new Outbox(file, changed);
  await outbox.load();
  changed.mockClear();

  await outbox.addGoing("me", waits("a", reply("Online")));
  expect(outbox.waiting()).toEqual([]);
  expect(outbox.isSending()).toBe(true);
  expect(changed).not.toHaveBeenCalled();
  expect(readFileSync(file, "utf8")).toContain('"going"');

  // Reopening the profile while it was in flight holds it as unsure, never sent again.
  const reopened = await opened(file);
  expect(heldIn(reopened)).toEqual([["a", { why: "unsure" }]]);

  // A normal answer removes the file without disturbing listeners.
  await outbox.finishGoing("a");
  expect(outbox.isSending()).toBe(false);
  expect(outbox.waiting()).toEqual([]);
  expect(existsSync(file)).toBe(false);
  expect(changed).not.toHaveBeenCalled();

  // Falling offline before reaching Azure DevOps promotes it to waiting and notifies listeners.
  await outbox.addGoing("me", waits("b", reply("Offline")));
  await outbox.keepWaiting("b");
  expect(outbox.isSending()).toBe(false);
  expect(heldIn(outbox)).toEqual([["b", null]]);
  expect(changed).toHaveBeenCalledTimes(1);
});

it("keeps waiting when Azure DevOps can't be reached, and says what it refused", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", reply("One")));
  await outbox.add("me", waits("b", reply("Two"), 1));
  const { read, goOut } = azure({ 9012: { rev: 5, state: "New" } });
  const away = async () => {
    throw new Unreachable();
  };
  await expect(outbox.goOut("me", away, vi.fn())).rejects.toThrow("can't reach");
  await expect(outbox.goOut("me", read, away)).rejects.toThrow("can't reach");
  expect(heldIn(outbox)).toEqual([
    ["a", null],
    ["b", null],
  ]);
  await outbox.goOut("me", read, async () => ({ state: "refused", error: "Read only", mayNot: null }));
  expect(heldIn(outbox)).toEqual([
    ["a", { why: "refused", error: "Read only" }],
    ["b", { why: "refused", error: "#1 is gone" }],
  ]);
  await outbox.remove("a");
  await goOut(outbox);
  expect(heldIn(outbox)).toEqual([["b", { why: "refused", error: "#1 is gone" }]]);
});

it("holds what an earlier try kept from being sent, and sends one that was refused once more when you say so", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", reply("One")));
  const { read, goOut, sent } = azure({ 9012: { rev: 5, state: "New" } });
  await outbox.goOut("me", read, async () => ({ state: "arrived" }));
  expect(heldIn(outbox)).toEqual([["a", { why: "arrived" }]]);
  await expect(outbox.release("a")).rejects.toThrow("can't be sent as it is");
  await outbox.add("me", waits("b", reply("Two"), 9013));
  await outbox.goOut("me", read, vi.fn());
  await outbox.remove("a");
  await outbox.add("me", waits("c", reply("Three")));
  await outbox.goOut("me", read, async () => {
    throw new DevOpsRefused("No comments for you", 403);
  });
  expect(heldIn(outbox).at(-1)).toEqual(["c", { why: "refused", error: "No comments for you" }]);
  await outbox.release("c");
  await goOut(outbox);
  expect(sent).toEqual(["c"]);
});

it("goes on with other items when Azure DevOps fails on one, which it tries again the next time", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", reply("One")));
  await outbox.add("me", waits("b", reply("Two")));
  await outbox.add("me", waits("c", reply("Three"), 9013));
  const { read, send, goOut, sent } = azure({ 9012: { rev: 5, state: "New" }, 9013: { rev: 5, state: "New" } });
  const failing = async (key: WorkItemKey) => {
    if (key.id === 9012) throw new DevOpsRefused("Try later", 503);
    return read(key);
  };
  await expect(outbox.goOut("me", failing, send)).rejects.toThrow("Try later");
  expect(sent).toEqual(["c"]);
  await goOut(outbox);
  expect(sent).toEqual(["c", "a", "b"]);
});

it("says when it is too late to drop one", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", reply("One")));
  const { read, send } = azure({ 9012: { rev: 5, state: "New" } });
  await outbox.goOut("me", read, async (one) => {
    await expect(outbox.remove("a")).rejects.toThrow("on its way");
    return send(one);
  });
  await expect(outbox.remove("a")).rejects.toThrow("doesn't wait any more");
});

it("doesn't send what you drop while its item is read", async () => {
  const outbox = await opened(newFile());
  await outbox.add("me", waits("a", reply("One")));
  const { read, send } = azure({ 9012: { rev: 5, state: "New" } });
  await outbox.goOut(
    "me",
    async (key) => {
      await outbox.remove("a");
      return read(key);
    },
    send,
  );
  expect(send).not.toHaveBeenCalled();
});

it("sends nothing for another account, and drops what the one before approved", async () => {
  const file = newFile();
  const outbox = await opened(file);
  await outbox.add("me", waits("a", reply("One")));
  const { goOut, sent } = azure({ 9012: { rev: 5, state: "New" } });
  await goOut(outbox, "ana");
  expect(sent).toEqual([]);
  await outbox.only("me");
  expect(outbox.waiting()).toHaveLength(1);
  await outbox.add("ana", waits("b", reply("Two")));
  expect(outbox.waiting().map((w) => w.key)).toEqual(["b"]);
  await outbox.only(null);
  expect(existsSync(file)).toBe(false);
});

it.each([
  ["not a list", '{"account":"me"}'],
  [
    "a change it can't read",
    JSON.stringify({ account: "me", waiting: [{ ...waits("a", { change: {} as Move }), held: null }] }),
  ],
])("sets a broken file aside, with %s", async (_, text) => {
  const file = newFile();
  writeFileSync(file, text);
  const outbox = new Outbox(file, () => undefined);
  await expect(outbox.load()).rejects.toThrow(`set aside as ${file}.corrupt`);
  expect(outbox.lost?.message).toContain("set aside");
  expect(existsSync(file)).toBe(false);
  await outbox.only(null);
  expect(outbox.lost).toBeNull();
  expect(existsSync(`${file}.corrupt`)).toBe(false);
});
