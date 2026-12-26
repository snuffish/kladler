// @vitest-environment jsdom

import type { Held, KnownItem, Unsent, Work, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { DEVOPS_START, type DevOpsAt } from "../../../src/renderer/devops/place.js";
import { details, html } from "./work-item-details.js";

vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
afterEach(cleanup);

const NOW = Date.parse("2026-01-20T09:13:00Z");
const READ = "2026-01-20T09:12:00Z";
const never = () => new Promise<never>(() => {});

const unsent = (key: string, approved: Unsent["approved"], held: Held | null = null, id = 9012): Unsent => ({
  ...{ key, organization: "shop", id, title: "Retry card payments", rev: 1, approved, held },
});
const reply = (text: string): Unsent["approved"] => ({ comment: { draft: "d1", text, mentions: [] } });
const nothing = { rev: 1, comment: null, filled: [] };
const move: Unsent["approved"] = { change: { ...nothing, what: "state", from: "New", to: "Active" } };
const edit: Unsent["approved"] = {
  change: { ...nothing, what: "description", from: "<p>Old</p>", to: "<p>Mine</p>", markdown: false },
};

function View({
  opened,
  ...given
}: { opened: boolean } & Pick<ComponentProps<typeof DevOpsView>, "work" | "items" | "outbox" | "onError">) {
  const page = [{ organization: "shop", id: 9012, title: "Retry card payments" }];
  const [at, setAt] = useState<DevOpsAt>({ ...DEVOPS_START, open: opened ? page : [] });
  return (
    <DevOpsView
      {...given}
      at={at}
      discussions={{ state: "syncing" }}
      onSetAside={vi.fn()}
      keeping={{ onKept: () => () => {}, keep: vi.fn() }}
      now={NOW}
      onAt={setAt}
      search={{ find: never, more: never }}
      sprint={{
        ...{ onTeam: () => () => {}, read: never, known: never, sizes: never, teams: never, follow: never },
        ...{ onLooks: () => () => {}, look: never },
      }}
      claude={{ sessions: [], onStart: () => {}, onSession: () => {} }}
      onWords={() => {}}
      onStandUp={never}
      builds={[]}
      onFix={vi.fn()}
      onReadNow={vi.fn()}
      onSignIn={vi.fn()}
    />
  );
}

/** The view with these waiting. `opened`: item 9012's page shows. Azure DevOps can't be reached while `offline`. */
function show(first: Unsent[], { opened = false, offline = true, signInRefused = false, item = details(9012) } = {}) {
  let waiting: readonly Unsent[] = first;
  let tell: (waiting: readonly Unsent[]) => void = () => {};
  const becomes = (next: readonly Unsent[]) => {
    waiting = next;
    tell(next);
  };
  const outbox = {
    onChange: (fn: typeof tell) => {
      tell = fn;
      fn(waiting);
      return () => {};
    },
    drop: vi.fn(async (key: string) => becomes(waiting.filter((w) => w.key !== key))),
    send: vi.fn(async () => undefined),
  };
  const read = vi.fn(async (): Promise<WorkItemDetails> => {
    if (offline) throw new Error("MoonVane can't reach Azure DevOps");
    if (signInRefused) throw new Error("Azure DevOps refused the sign-in");
    return item;
  });
  const items = {
    known: async (): Promise<KnownItem> => ({ at: READ, item }),
    ...{
      read,
      start: vi.fn(),
      picture: vi.fn(),
      organizations: vi.fn(),
      states: vi.fn(),
      sprints: vi.fn(),
      teammates: vi.fn(),
      people: vi.fn(async () => []),
      linkables: vi.fn(async () => []),
    },
    ...{
      move: vi.fn(),
      split: vi.fn(),
      createTasks: vi.fn(),
      link: vi.fn(),
      draft: vi.fn(),
      sumUp: vi.fn(),
      edit: vi.fn(),
      comment: vi.fn(),
      check: vi.fn(),
      history: vi.fn(),
    },
  };
  const trouble = signInRefused
    ? { error: "Azure DevOps refused the sign-in.", signInRefused: true, offline: false, next: null }
    : offline
      ? { error: "MoonVane can't reach Azure DevOps", signInRefused: false, offline, next: null }
      : { error: null, signInRefused: false, offline, next: null };
  const work = { state: "synced", at: READ, items: [], failures: [], ...trouble } as Work;
  const onError = vi.fn();
  render(<View {...{ opened, work, items, outbox, onError }} />);
  return { outbox, read, items, onError, becomes: (next: Unsent[]) => act(() => becomes(next)) };
}

const list = async () => {
  fireEvent.keyDown(document.body, { key: "w" });
  return screen.findByRole("dialog", { name: "Waits to go out" });
};
const lines = (sheet: HTMLElement) => [...sheet.querySelectorAll("li")].map((li) => li.textContent);

it("says a waiting change goes out once you sign in again when the sign-in is refused", async () => {
  show([unsent("a", reply("Later"))], { offline: false, signInRefused: true });
  expect(screen.getByText(/goes out once you sign in again/)).toBeTruthy();
  const sheet = await list();
  expect(sheet.textContent).toContain("It goes out in this order once you sign in again.");
});

it("says over an item that you are offline and what waits, and lists it as it was approved", async () => {
  show([unsent("a", reply("In the customer's")), unsent("b", move), unsent("c", edit)], { opened: true });
  const band = await screen.findByText(/What you send waits here and goes out when you are back/);
  expect(band.closest("[role=status]")?.textContent).toContain("3 wait to go out");
  // The band says it, so the page doesn't as well.
  expect(screen.queryByRole("alert")).toBeNull();
  expect(lines(await list())).toEqual([
    "Reply#9012: In the customer's",
    "Move#9012 Retry card payments, New to Active",
    "Edit#9012 Retry card payments: the description becomesMine",
  ]);
});

it("formats filled field names in readable words instead of raw Azure DevOps names", async () => {
  const withHours: Unsent["approved"] = {
    change: {
      what: "state",
      rev: 3,
      from: "Active",
      to: "Closed",
      comment: null,
      filled: [{ field: "Microsoft.VSTS.Scheduling.RemainingWork", value: "0" }],
    },
  };
  show([unsent("a", withHours)], { opened: true });
  expect(lines(await list())).toEqual(["Move#9012 Retry card payments, Active to Closed, Remaining work: 0"]);
});

it("offers to read again while you are offline and nothing waits", async () => {
  const { read } = show([], { opened: true });
  const again = await screen.findByRole("button", { name: /^Try again/ });
  expect(read).toHaveBeenCalledTimes(1);
  fireEvent.click(again);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});

it("removes the one picked with the keys, and closes once nothing waits", async () => {
  const { outbox } = show([unsent("a", reply("One")), unsent("b", reply("Two"))]);
  const sheet = await list();
  fireEvent.keyDown(sheet, { key: "j" });
  fireEvent.keyDown(sheet, { key: "Backspace" });
  expect(outbox.drop).toHaveBeenLastCalledWith("b");
  await waitFor(() => expect(lines(sheet)).toEqual(["Reply#9012: One"]));
  fireEvent.click(screen.getByRole("button", { name: /^Remove it/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByText(/to go out/)).toBeNull();
});

it("puts a reply back in its field to edit, where it waits no more", async () => {
  const { outbox } = show([unsent("a", reply("In the customer's"))]);
  fireEvent.keyDown(await list(), { key: "e" });
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Write to the team on #9012" });
  expect(field.value).toBe("In the customer's");
  expect(outbox.drop).toHaveBeenCalledWith("a");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("says what changed meanwhile, and sends only what you say to send anyway", async () => {
  const changed: Held = { why: "changed", rev: 4, now: "Resolved" };
  const { outbox } = show([unsent("a", reply("Two")), unsent("b", move, changed)], { offline: false });
  expect((await screen.findByText("A change wasn't sent.")).parentElement?.textContent).toContain(
    "#9012 was moved to Resolved since you approved this.",
  );
  const sheet = await list();
  // The one that asks is picked, and a move has nothing to edit.
  expect(sheet.querySelector("[aria-current]")?.textContent).toContain("Move");
  expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Send it anyway/ }));
  expect(outbox.send).toHaveBeenCalledWith("b");
  fireEvent.keyDown(sheet, { key: "k" });
  expect(screen.queryByRole("button", { name: /^Send it anyway/ })).toBeNull();
});

it("says that a move leaves the item nobody's, and never sends that once the item has changed", async () => {
  const change = { ...nothing, what: "sprint", from: "Payments\\Sprint 46", to: "Payments", unassign: true } as const;
  const held: Held = { why: "changed", rev: 4, now: null };
  const { outbox } = show([unsent("a", { change }), unsent("b", { change }, held, 9013)], { offline: false });
  const sheet = await list();
  expect(screen.getAllByText(/, assigned to nobody/)).toHaveLength(2);
  expect(sheet.textContent).toContain("#9013 has changed since you approved this, and someone else may have it now.");
  expect(screen.queryByRole("button", { name: /^Send it anyway/ })).toBeNull();
  fireEvent.keyDown(sheet, { key: "Enter", ctrlKey: true });
  expect(outbox.send).not.toHaveBeenCalled();
});

it("shows both texts when someone changed the one you edited, and never sends yours over it", async () => {
  const item = details(9012, { rev: 3, description: html("<p>Theirs</p>") });
  const held: Held = { why: "changed", rev: 3, now: "<p>Theirs</p>" };
  const { outbox } = show([unsent("a", edit, held)], { offline: false, item });
  const sheet = await list();
  expect(screen.queryByRole("button", { name: /^Send it anyway/ })).toBeNull();
  fireEvent.keyDown(sheet, { key: "Enter", ctrlKey: true });
  expect(outbox.send).not.toHaveBeenCalled();
  fireEvent.keyDown(sheet, { key: "e" });
  const both = await screen.findByRole("region", { name: "It changed while you wrote" });
  expect(both.textContent).toContain("Theirs");
  expect(both.textContent).toContain("Mine");
});

it("won't write over what you are writing, and says why it couldn't be sent", async () => {
  const { outbox, onError } = show([unsent("a", reply("Two"), { why: "refused", error: "Read only" })], {
    opened: true,
  });
  const field = await screen.findByRole("textbox");
  fireEvent.change(field, { target: { value: "Another" } });
  const sheet = await list();
  expect(sheet.textContent).toContain("It wasn't sent: Read only");
  fireEvent.keyDown(sheet, { key: "e" });
  await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining("another reply to #9012")));
  expect(outbox.drop).not.toHaveBeenCalled();
});

it("puts the comment that went with an edit in the reply's field", async () => {
  if (!("change" in edit)) throw new Error("not an edit");
  const said = { change: { ...edit.change, comment: { text: "Please check", mentions: [] } } };
  show([unsent("a", said)]);
  fireEvent.keyDown(await list(), { key: "e" });
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Write to the team on #9012" });
  expect(field.value).toBe("Please check");
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "The description of #9012" }).value).toBe("Mine");
});

it("still says that you are offline when a change may have arrived, without claiming it wasn't sent", async () => {
  show([unsent("a", move, { why: "unsure" })], { opened: true });
  expect(await screen.findByText("You are offline.")).toBeTruthy();
  expect(screen.getByText("A change may have arrived.")).toBeTruthy();
  expect(screen.queryByText("A change wasn't sent.")).toBeNull();
  expect(screen.getByRole("button", { name: /^Try again/ })).toBeTruthy();
});

it("shows specific teammate changes, offers Send both anyway for queued followers, and scopes the band on item pages", async () => {
  const changed: Held = {
    why: "changed",
    rev: 4,
    now: null,
    who: "Sara Holm",
    what: ['the title to "Retry card once"'],
    fields: ["title"],
  };
  // On item #9012's page, a held change for #9013 does not show a band.
  show([unsent("other", move, changed, 9013)], { opened: true, offline: false });
  await waitFor(() => expect(screen.queryByText(/Sara Holm/)).toBeNull());
  expect(screen.queryByText("A change wasn't sent.")).toBeNull();
  cleanup();

  const { outbox } = show([unsent("a", move, changed, 9012), unsent("b", reply("Done"), null, 9012)], {
    opened: true,
    offline: false,
  });
  expect(await screen.findByText(/Sara Holm changed the title to "Retry card once" on #9012/)).toBeTruthy();
  const sheet = await list();
  expect(sheet.textContent).toContain("Waits behind #9012 above — sent together if you approve.");
  fireEvent.click(screen.getByRole("button", { name: /^Send both anyway/ }));
  expect(outbox.send).toHaveBeenCalledWith("a");
});

it("reads the item again once what waited for it went out", async () => {
  const { read, becomes } = show([unsent("a", reply("One"))], { opened: true, offline: false });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  becomes([]);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});

it("loads embedded pictures in queued text edits through items.picture", async () => {
  const imgEdit: Unsent["approved"] = {
    change: {
      ...nothing,
      what: "description",
      from: "",
      to: '<p><img src="https://dev.azure.com/shop/pic.png" alt="Diagram"></p>',
      markdown: false,
    },
  };
  const { items } = show([unsent("pic", imgEdit)]);
  items.picture.mockResolvedValue("data:image/png;base64,AA==");
  await list();
  const img = await screen.findByRole<HTMLImageElement>("img", { name: "Diagram" });
  expect(items.picture).toHaveBeenCalledWith("shop", "https://dev.azure.com/shop/pic.png");
  expect(img.src).toBe("data:image/png;base64,AA==");
});

it("formats non-Error failures from onChange with errorText", () => {
  const onError = vi.fn();
  const outbox = {
    onChange: (_: unknown, onErr: (err: Error) => void) => {
      onErr("broken" as unknown as Error);
      return () => {};
    },
    drop: vi.fn(),
    send: vi.fn(),
  };
  render(
    <View
      opened={false}
      work={{ state: "syncing" }}
      items={{ known: never, read: never, picture: never } as unknown as ComponentProps<typeof DevOpsView>["items"]}
      outbox={outbox}
      onError={onError}
    />,
  );
  expect(onError).toHaveBeenCalledWith("Couldn't read what waits to go out: broken");
});
