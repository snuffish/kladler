// @vitest-environment jsdom

import type {
  Discussion,
  Discussions,
  ItemComment,
  KnownItem,
  ReplyDraft,
  ReplyTo,
  Sent,
  Summary,
  Work,
  WorkItemDetails,
  WorkTrouble,
} from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";
import { dayOf, threadWords } from "../../../src/renderer/devops/threads/words.js";
import { findWord } from "../../helpers/find.js";
import "../../helpers/setup-ui-sdk.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import { NOTHING_WAITS } from "./no-outbox.js";
import { details } from "./work-item-details.js";

// As the window does for every view.
beforeAll(keepFocus);

afterEach(cleanup);

const NOW = Date.parse("2026-12-22T12:00:00Z");
const HOUR = 60 * 60_000;
const anna = { name: "Anna L." };
const you = { name: "Sam N.", you: true as const };

const comment = (id: number, author: ItemComment["author"], text: string, hours: number): ItemComment => ({
  id,
  author,
  text: { format: "markdown", text },
  created: new Date(NOW - hours * HOUR).toISOString(),
  edited: false,
});

const discussion = (id: number, waits: Discussion["waits"], comments: ItemComment[]): Discussion => {
  const last = comments.at(-1) as ItemComment;
  return {
    organization: "shop",
    project: "Payments",
    id,
    type: "Task",
    title: `Item ${id}`,
    comments,
    waits,
    with: anna,
    comment: { id: last.id, author: last.author, text: last.text.text, created: last.created },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    mention: waits === "you" ? "old" : null,
  };
};

const ALL = [
  discussion(1, "you", [comment(1, you, "Done", 30), comment(2, anna, "In which language?", 2)]),
  discussion(2, "nobody", [comment(1, anna, "Shipped", 3)]),
  discussion(3, "others", [comment(1, you, "Has legal answered?", 26)]),
  discussion(4, "you", [comment(1, anna, "FYI @Sam", 50)]),
];

const read = (
  items: Discussion[],
  over: Partial<WorkTrouble & Pick<Discussions & { state: "synced" }, "failures">> = {},
) =>
  ({
    state: "synced",
    at: new Date(NOW).toISOString(),
    items,
    failures: [],
    error: null,
    signInRefused: false,
    offline: false,
    next: null,
    ...over,
  }) as Discussions;

const none: Work = {
  state: "synced",
  at: new Date(NOW).toISOString(),
  items: [],
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};

const never = () => new Promise<never>(() => {});

function View(props: {
  discussions: Discussions;
  onReadNow: () => void;
  onSetAside?: (thread: Discussion, aside: boolean) => void;
  item?: (key: { id: number }) => Promise<WorkItemDetails>;
  known?: (key: { id: number }) => Promise<KnownItem | null>;
  draft?: () => Promise<ReplyDraft>;
  sumUp?: (key: { id: number }, upTo: number) => Promise<Summary | null>;
  comment?: (key: { id: number }, reply: ReplyTo) => Promise<Sent>;
  onSignIn?: () => void;
}) {
  const { discussions, onReadNow, onSetAside = () => {}, item = never, comment = never, onSignIn = vi.fn() } = props;
  const { known = async () => null, draft = never, sumUp = never } = props;
  const [at, setAt] = useState(DEVOPS_START);
  const items = {
    known,
    read: item,
    start: vi.fn(),
    picture: vi.fn(),
    organizations: vi.fn(),
    states: vi.fn(),
    sprints: vi.fn(),
    move: vi.fn(),
    edit: vi.fn(),
    link: vi.fn(),
    comment,
    check: vi.fn(),
    history: vi.fn(),
    split: vi.fn(),
    teammates: vi.fn(),
    people: vi.fn(async () => []),
    linkables: vi.fn(async () => []),
    createTasks: vi.fn(),
    draft,
    sumUp,
  };
  return (
    <DevOpsView
      {...{ discussions, at, items, onReadNow, onSetAside }}
      work={none}
      now={NOW}
      onAt={setAt}
      search={{ find: never, more: never }}
      outbox={NOTHING_WAITS}
      sprint={{
        onTeam: () => () => {},
        read: never,
        known: never,
        sizes: never,
        teams: never,
        follow: never,
        onLooks: () => () => {},
        look: never,
      }}
      claude={{ sessions: [], onStart: () => {}, onSession: () => {} }}
      onWords={() => {}}
      onStandUp={never}
      keeping={{ onKept: () => () => {}, keep: never }}
      builds={[]}
      onFix={() => {}}
      onError={() => {}}
      onSignIn={onSignIn}
    />
  );
}

/** The view on its Threads tab, stepped to with ⇥. */
function show(discussions: Discussions) {
  const onReadNow = vi.fn();
  render(<View discussions={discussions} onReadNow={onReadNow} />);
  // Past the sprint.
  for (let i = 0; i < 2; i += 1) fireEvent.keyDown(screen.getByRole("region", { name: "DevOps" }), { key: "Tab" });
  return { onReadNow };
}

const row = (name: string) => screen.getByRole("button", { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });

it("lists the discussions by who they wait for, with the quiet ones folded, and counts yours on the tab", () => {
  show(read(ALL));
  expect(screen.getByRole("tab", { name: "Threads · 2" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
    "Waits for you, 2",
    "You wait for others, 1",
  ]);
  expect(row("Item 3").closest("li")?.textContent).toBe("ALItem 31d · 1 messageYou: Has legal answered?");
  expect(screen.getByRole("heading", { level: 2, name: "2 wait for your answer." }).nextSibling?.textContent).toBe(
    "The oldest since Sun 20.",
  );
  expect(screen.queryByRole("button", { name: "Item 2" })).toBeNull();
  fireEvent.click(row("1 quietNobody waits for anybody"));
  expect(row("Item 2")).toBeTruthy();
});

it("shows the row you move to beside the list, with the comment that waits for you standing out", () => {
  show(read(ALL));
  expect(document.activeElement).toBe(row("Item 1"));
  const pane = screen.getByRole("region", { name: "Item 1" });
  // The comment that waits says who asks, so the head only names the item.
  expect(pane.querySelector("header")?.textContent).toBe("#1 · TaskOpen↵Item 1");
  const comments = within(pane).getAllByRole("listitem");
  // The last row is where you write.
  expect(comments.slice(0, -1).map((c) => c.textContent)).toEqual([
    "SNYouMon 21Done",
    "Anna L. asks you2h agoIn which language?Not nowX",
  ]);
  fireEvent.focus(row("Item 3"));
  expect(screen.getByRole("region", { name: "Item 3" }).querySelector("header")?.textContent).toBe(
    "#3 · TaskOpen↵Item 3You asked Anna L.",
  );
});

it("goes with N to the next that waits for you, and round", () => {
  show(read(ALL));
  press("n");
  expect(document.activeElement).toBe(row("Item 4"));
  expect(screen.getByText("Anna L. mentioned you")).toBeTruthy();
  press("n");
  expect(document.activeElement).toBe(row("Item 1"));
});

it("keeps the picked discussion and the focus when a read moves it to another group", async () => {
  const { rerender } = render(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads · 2" }));
  expect(document.activeElement).toBe(row("Item 1"));
  press("n");
  const quiet = { ...(ALL[3] as Discussion), waits: "nobody" as const };
  rerender(<View discussions={read([...ALL.slice(0, 3), quiet])} onReadNow={vi.fn()} />);
  expect(screen.getByRole("region", { name: "Item 4" })).toBeTruthy();
  await Promise.resolve();
  expect(document.activeElement).toBe(row("Item 4"));
});

it("opens the folded quiet ones when the picked discussion becomes one", async () => {
  const { rerender } = render(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads · 2" }));
  const quietOnes = () => screen.getByRole("button", { name: /quietNobody/ });
  fireEvent.click(quietOnes());
  fireEvent.click(quietOnes());
  row("Item 4").focus();
  const quiet = { ...(ALL[3] as Discussion), waits: "nobody" as const };
  rerender(<View discussions={read([...ALL.slice(0, 3), quiet])} onReadNow={vi.fn()} />);
  expect(screen.getByRole("region", { name: "Item 4" })).toBeTruthy();
  await Promise.resolve();
  expect(document.activeElement).toBe(row("Item 4"));
  fireEvent.click(quietOnes());
  expect(screen.queryByRole("button", { name: "Item 4" })).toBeNull();
});

it("gives the row its focus back after a click in the discussion, so the list's keys go on", () => {
  show(read(ALL));
  press("n");
  const said = screen.getByRole("list", { name: "Discussion" });
  fireEvent.mouseDown(said);
  said.focus();
  fireEvent.mouseUp(document.body);
  expect(document.activeElement).toBe(row("Item 4"));
});

it("stays at the end of the discussion as a comment arrives, unless you scrolled up", () => {
  const { rerender } = render(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads · 2" }));
  const said = screen.getByRole("list", { name: "Discussion" });
  let tall = 500;
  Object.defineProperty(said, "scrollHeight", { get: () => tall });
  Object.defineProperty(said, "clientHeight", { value: 100 });
  const more = (id: number) => {
    tall += 200;
    const [first, ...rest] = ALL as [Discussion, ...Discussion[]];
    const comments = [...first.comments, comment(id, anna, "One more", 1)];
    rerender(<View discussions={read([{ ...first, comments }, ...rest])} onReadNow={vi.fn()} />);
  };
  more(3);
  expect(said.scrollTop).toBe(600);
  said.scrollTop = 50;
  fireEvent.scroll(said);
  more(4);
  expect(said.scrollTop).toBe(50);
});

it("opens the item with ↵ or a double-click and comes back to its row; a click only picks it", () => {
  show(read(ALL));
  fireEvent.click(row("Item 4"), { detail: 1 });
  expect(screen.getByText("Anna L. mentioned you")).toBeTruthy();
  row("Item 4").focus();
  fireEvent.click(row("Item 4"), { detail: 0 });
  expect(row("ThreadsEsc")).toBeTruthy();
  press("Escape");
  expect(document.activeElement).toBe(row("Item 4"));
  fireEvent.doubleClick(row("Item 4"));
  expect(row("ThreadsEsc")).toBeTruthy();
});

/** The view as main keeps it: what is set aside comes back so. */
function Kept() {
  const [all, setAll] = useState(ALL);
  const onSetAside = ({ id }: Discussion, aside: boolean) =>
    setAll((was) => was.map((d) => (d.id === id ? { ...d, mention: aside ? "aside" : "old" } : d)));
  return <View discussions={read(all)} onReadNow={() => {}} onSetAside={onSetAside} />;
}

it("puts a discussion among the quiet ones with X, goes to the next that waits, and takes it back with X", async () => {
  render(<Kept />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads · 2" }));
  press("x");
  expect(screen.getByRole("tab", { name: "Threads · 1" })).toBeTruthy();
  await Promise.resolve();
  expect(document.activeElement).toBe(row("Item 4"));
  // X still held down.
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "x", repeat: true });
  expect(screen.getByRole("tab", { name: "Threads · 1" })).toBeTruthy();
  expect(row("2 quietNobody waits for anybody").getAttribute("aria-expanded")).toBe("false");
  // The last one has no next, so it stays, and says where it went.
  fireEvent.click(screen.getByRole("button", { name: /^Not now/ }));
  expect(screen.getByText("Anna L. mentioned you, set aside")).toBeTruthy();
  await Promise.resolve();
  expect(document.activeElement).toBe(row("Item 4"));
  press("x");
  expect(screen.getByRole("tab", { name: "Threads · 1" })).toBeTruthy();
  expect(screen.getByText("Anna L. mentioned you")).toBeTruthy();
});

it("has nothing to set aside where nobody waits for you", () => {
  const onSetAside = vi.fn();
  render(<View discussions={read(ALL.slice(1, 3))} onReadNow={vi.fn()} onSetAside={onSetAside} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads" }));
  press("x");
  expect(onSetAside).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /^Not now/ })).toBeNull();
});

it("says why the mentions are missing over what could be read, and tries again", () => {
  const error = "Azure DevOps didn't say who mentioned you: 503";
  const { onReadNow } = show(read(ALL.slice(1), { failures: [{ organization: "shop", error, partial: true }] }));
  expect(screen.getByRole("status").textContent).toContain(`Some discussions in shop are left out. ${error}`);
  fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  expect(onReadNow).toHaveBeenCalled();
});

it("gives the first row the focus when trying again brings the discussions", async () => {
  const failed = { state: "failed", at: new Date(NOW).toISOString(), error: "503", signInRefused: false, next: null };
  const { rerender } = render(<View discussions={failed as Discussions} onReadNow={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Threads" }));
  screen.getByRole("button", { name: /Try again/ }).focus();
  rerender(<View discussions={{ state: "syncing" }} onReadNow={vi.fn()} />);
  expect(document.activeElement).toBe(document.body);
  rerender(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  await Promise.resolve();
  expect(document.activeElement).toBe(row("Item 1"));
});

it("takes the focus itself while it has no row, and gives it to the first row that comes", () => {
  const { rerender } = render(<View discussions={{ state: "syncing" }} onReadNow={vi.fn()} />);
  const view = screen.getByRole("region", { name: "DevOps" });
  view.focus();
  press("Tab");
  press("Tab");
  expect(document.activeElement).toBe(view);
  rerender(<View discussions={read(ALL)} onReadNow={vi.fn()} />);
  expect(document.activeElement).toBe(row("Item 1"));
});

it("says so when no discussion concerns you, with the way to the sprint", () => {
  show(read([]));
  expect(screen.getByText("No discussion mentions you, and none is on your items.")).toBeTruthy();
  press("Tab");
  press("Tab");
  expect(screen.getByRole("tab", { name: "My work · 0" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getByRole("tab", { name: "Threads" }));
  fireEvent.click(screen.getByRole("button", { name: "See the sprint" }));
  expect(screen.getByRole("tab", { name: "Sprint" }).getAttribute("aria-selected")).toBe("true");
});

it("says in the status bar how many wait for you", () => {
  const status = threadWords;
  expect(status(read(ALL))).toEqual({ status: "2 wait for you", crumb: "Threads" });
  expect(status(read(ALL.slice(0, 1))).status).toBe("1 waits for you");
  expect(status(read([])).status).toBe("Nothing waits for you");
  expect(status({ state: "syncing" }).status).toBe("Nothing read yet");
});

it("dates a comment by its weekday while it is recent", () => {
  expect(dayOf("2026-12-16T12:00:00Z", NOW)).toBe("Wed 16");
  expect(dayOf("2026-11-04T12:00:00Z", NOW)).toBe("4 Nov");
  expect(dayOf("2025-11-04T12:00:00Z", NOW)).toBe("4 Nov 2025");
});

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const goTo = (name: string) => act(() => row(name).focus());

/** The Threads tab where each item can be read, to write in the discussions. */
function showReplies(over: Omit<Parameters<typeof View>[0], "discussions" | "onReadNow"> = {}) {
  const view = (discussions: Discussions) => (
    <View item={async ({ id }) => details(id)} {...over} discussions={discussions} onReadNow={vi.fn()} />
  );
  const { rerender } = render(view(read(ALL)));
  fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
  return (items: Discussion[]) => rerender(view(read(items)));
}

it("writes to the picked discussion with R, and sends what its sheet shows", async () => {
  const sent: [number, string][] = [];
  showReplies({
    comment: async ({ id }, { text }) => {
      sent.push([id, text]);
      return { state: "sent" };
    },
  });
  goTo("Item 4");
  press("r");
  expect(document.activeElement).toBe(field());
  fireEvent.change(field(), { target: { value: "Thanks" } });
  const post = screen.getByRole<HTMLButtonElement>("button", { name: /^Post to #4/ });
  await waitFor(() => expect(post.disabled).toBe(false));
  fireEvent.click(post);
  const sheet = await screen.findByRole("dialog", { name: "Comment on #4" });
  expect(sent).toEqual([]);
  // A press in the sheet leaves it the focus.
  const at = document.activeElement;
  fireEvent.mouseDown(sheet);
  fireEvent.mouseUp(sheet);
  expect(document.activeElement).toBe(at);
  fireEvent.click(within(sheet).getByRole("button", { name: /^Send/ }));
  await waitFor(() => expect(field().value).toBe(""));
  expect(sent).toEqual([[4, "Thanks"]]);
  // So the list's keys go on.
  await waitFor(() => expect(document.activeElement).toBe(row("Item 4")));
});

it("keeps what you write with its discussion, also as a read moves that one or you go to another", () => {
  const becomes = showReplies();
  fireEvent.mouseDown(field());
  field().focus();
  fireEvent.mouseUp(field());
  expect(document.activeElement).toBe(field());
  fireEvent.change(field(), { target: { value: "In the customer's" } });
  // It is answered elsewhere, so it is quiet now and another comes first.
  becomes([ALL[3] as Discussion, { ...(ALL[0] as Discussion), waits: "nobody", mention: null }]);
  expect(screen.getByRole("region", { name: "Item 1" }).contains(field())).toBe(true);
  expect(document.activeElement).toBe(field());
  expect(field().value).toBe("In the customer's");
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(document.activeElement).toBe(row("Item 1"));
  goTo("Item 4");
  expect(field().value).toBe("");
  goTo("Item 1");
  expect(field().value).toBe("In the customer's");
});

it("asks for more where you wrote last", () => {
  showReplies();
  expect(field().placeholder).toBe("Write to the team, @ to name someone, # or ! to link");
  goTo("Item 3");
  expect(field().placeholder).toBe("Write more");
});

it("says why you can't reply where you may only read, or where the item can't be read", async () => {
  const onSignIn = vi.fn();
  const item = async ({ id }: { id: number }) => {
    if (id === 4) throw new Error("answered 503");
    return details(id, { readOnly: "any" });
  };
  showReplies({ item, onSignIn });
  fireEvent.click(await screen.findByRole("button", { name: "See what is missing" }));
  expect(onSignIn).toHaveBeenCalled();
  expect(field().disabled).toBe(true);
  goTo("Item 4");
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't read it from Azure DevOps: answered 503");
});

it("stays on the discussion you write to when a read no longer has it, until you leave the field", () => {
  const becomes = showReplies();
  field().focus();
  fireEvent.change(field(), { target: { value: "In the " } });
  becomes(ALL.slice(1));
  expect(screen.getByRole("region", { name: "Item 1" }).textContent).toContain(
    "Item 1No longer among your discussions",
  );
  expect(document.activeElement).toBe(field());
  expect(field().value).toBe("In the ");
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(document.activeElement).toBe(row("Item 4"));
  expect(screen.getByRole("region", { name: "Item 4" })).toBeTruthy();
});

it("can name who wrote in the discussion, also when the item was read before they did", async () => {
  const lena = { name: "Lena P.", id: "00000000-0000-4000-8000-000000000009" };
  const sent: ReplyTo[] = [];
  const comment = async (_: unknown, reply: ReplyTo): Promise<Sent> => {
    sent.push(reply);
    return { state: "sent" };
  };
  render(
    <View
      discussions={read([discussion(1, "you", [{ ...(ALL[0]?.comments[1] as ItemComment), author: lena }])])}
      onReadNow={vi.fn()}
      item={async ({ id }) => details(id)}
      comment={comment}
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
  fireEvent.change(field(), { target: { value: "@Lena P. yes" } });
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Post/ }).disabled).toBe(false));
  fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
  fireEvent.click(await screen.findByRole("button", { name: /^Send/ }));
  await waitFor(() => expect(sent[0]?.mentions).toEqual([{ ...lena, at: 0 }]));
});

it("says that the item is an older read when it couldn't be read now", async () => {
  const known = async () => ({ at: new Date(NOW - 2 * HOUR).toISOString(), item: details(1) });
  showReplies({ known, item: () => Promise.reject(new Error("answered 503")) });
  expect((await screen.findByRole("alert")).textContent).toMatch(/^This is the item as it was read .*answered 503/);
});

describe("Claude's draft", () => {
  const from = { after: 2, from: "orders.ts:18" };
  const text = "In the customer's.";
  /** The tab with Item 1's draft asked for with D. */
  async function drafting(draft: () => Promise<ReplyDraft>) {
    const sent: string[] = [];
    const onSetAside = vi.fn();
    const comment = async (_: unknown, reply: ReplyTo): Promise<Sent> => {
      sent.push(reply.text);
      return { state: "sent" };
    };
    const becomes = showReplies({ draft, comment, onSetAside });
    await screen.findByRole("button", { name: /^Draft with Claude/ });
    fireEvent.keyDown(document.body, { key: "d" });
    return { sent, onSetAside, becomes };
  }

  it("comes under the comment on D, and is sent only from the sheet", async () => {
    let give = (_: ReplyDraft) => {};
    const { sent, onSetAside } = await drafting(() => new Promise((resolve) => (give = resolve)));
    expect(screen.getByRole("status").textContent).toBe("Claude is drafting a reply…");
    // It comes also while you look at another.
    goTo("Item 4");
    await act(async () => give({ ...from, text }));
    expect(screen.queryByText(text)).toBeNull();
    goTo("Item 1");
    expect(screen.getByRole("status").textContent).toBe("Claude's draft, from orders.ts:18. Only you see it.");
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^Not now/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /^Not now/ }));
    expect(onSetAside).toHaveBeenCalledOnce();
    fireEvent.click(row("Item 1"), { detail: 1 });
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Post to #1/ }).disabled).toBe(false),
    );
    fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true });
    expect((await screen.findByRole("dialog")).textContent).toContain(text);
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    await waitFor(() => expect(sent).toEqual([text]));
    await waitFor(() => expect(field().value).toBe(""));
  });

  it("is edited with E, until you are done or it is gone", async () => {
    await drafting(async () => ({ ...from, text }));
    await screen.findByText(text);
    fireEvent.keyDown(document.body, { key: "e" });
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe(text);
    expect(screen.getByText("#1 gets exactly this text, as you.")).toBeTruthy();
    fireEvent.change(field(), { target: { value: `${text} Yes.` } });
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText(`${text} Yes.`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Edit/ }));
    fireEvent.change(field(), { target: { value: "" } });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(field(), { target: { value: "No" } });
    expect(screen.queryByText(/^Claude's draft/)).toBeNull();
  });

  it("never replaces what you write while Claude does", async () => {
    let give = (_: ReplyDraft) => {};
    await drafting(() => new Promise((resolve) => (give = resolve)));
    field().focus();
    fireEvent.change(field(), { target: { value: "Mine" } });
    await act(async () => give({ ...from, text }));
    expect(field().value).toBe("Mine");
  });

  it("says why it didn't come, and can be asked again", async () => {
    const draft = vi.fn<() => Promise<ReplyDraft>>();
    draft.mockRejectedValueOnce(new Error("out of usage")).mockResolvedValueOnce({ ...from, text });
    await drafting(draft);
    expect((await screen.findByRole("alert")).textContent).toBe("Claude couldn't draft a reply: out of usage");
    fireEvent.click(screen.getByRole("button", { name: /^Draft with Claude/ }));
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("comes also when a read drops the discussion while Claude writes", async () => {
    let give = (_: ReplyDraft) => {};
    const { becomes } = await drafting(() => new Promise((resolve) => (give = resolve)));
    becomes(ALL.slice(1));
    await act(async () => give({ ...from, text }));
    expect(within(screen.getByRole("region", { name: "Item 1" })).getByText(text)).toBeTruthy();
  });

  it("isn't called older when Claude knew a comment that doesn't show yet", async () => {
    await drafting(async () => ({ ...from, after: 3, from: null, text }));
    expect((await screen.findByText(/^Claude's draft/)).textContent).toBe("Claude's draft. Only you see it.");
  });

  it("says that it is older than the last comment", async () => {
    await drafting(async () => ({ ...from, after: 1, from: null, text }));
    expect((await screen.findByText(/^Claude's draft/)).textContent).toBe(
      "Claude's draft, written before the last comment. Only you see it.",
    );
  });

  it("leaves the reply field empty with a quiet note when nothing waits, and drafts on Draft anyway", async () => {
    const draft = vi.fn<(item?: unknown, anyway?: boolean) => Promise<ReplyDraft>>();
    draft
      .mockResolvedValueOnce({ after: 2, text: null, why: "Your last reply already answered Anna.", from: null })
      .mockResolvedValueOnce({ after: 2, text: "Pushing the PR shortly.", from: null });
    await drafting(draft);
    const note = (await screen.findByText(/Nothing waits for you\./)).closest("[role=status]");
    expect(note?.textContent).toContain("Nothing waits for you. Your last reply already answered Anna.");
    expect(field().value).toBe("");
    // Post stays disabled while the field is empty, and Draft with Claude is replaced by Draft anyway.
    expect(screen.queryByRole("button", { name: /^Draft with Claude/ })).toBeNull();
    const post = screen.getByRole<HTMLButtonElement>("button", { name: /^Post to #1/ });
    expect(post.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Draft anyway" }));
    expect(await screen.findByText("Pushing the PR shortly.")).toBeTruthy();
    expect(draft).toHaveBeenLastCalledWith(expect.objectContaining({ id: 1 }), true);
  });
});

describe("a long discussion", () => {
  const long = (id: number, count: number, waits: Discussion["waits"] = "others") =>
    discussion(
      id,
      waits,
      Array.from({ length: count }, (_, i) => comment(i + 1, anna, `Said ${i + 1}`, 24 * (count - i))),
    );
  function open(d: Discussion, sumUp: (key: { id: number }, upTo: number) => Promise<Summary | null>) {
    const item = async () => details(d.id, { comments: d.comments });
    render(<View discussions={read([d])} onReadNow={vi.fn()} item={item} sumUp={sumUp} />);
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
  }
  const said = () => screen.queryAllByText(/^Said \d+$/, { selector: ".kd-thread *" }).map((e) => e.textContent);

  it("has its earlier messages found with ⌘F, and shows them", async () => {
    open(long(21, 13), async () => null);
    expect((await findWord("Said 3")).count).toBe("1 of 1");
    expect(said()[0]).toBe("Said 1");
  });

  it("folds but for its last comments, with the others in short, and unfolds with P", async () => {
    const sumUp = vi.fn(async (_: unknown, upTo: number) => ({ upTo, text: "Agreed: the ledger's dates." }));
    open(long(21, 13), sumUp);
    expect(said()).toEqual(["Said 6", "Said 7", "Said 8", "Said 9", "Said 10", "Said 11", "Said 12", "Said 13"]);
    expect(await screen.findByText("Agreed: the ledger's dates.")).toBeTruthy();
    expect(screen.getByText("The 5 earlier messages in short. Only you see it.")).toBeTruthy();
    expect(sumUp).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 21 }), 5);
    fireEvent.keyDown(document.body, { key: "p" });
    expect(said()).toHaveLength(13);
    expect(screen.queryByText("Agreed: the ledger's dates.")).toBeNull();
    // Claude isn't asked again for the same.
    fireEvent.click(screen.getByRole("button", { name: /^Hide 5 earlier messages/ }));
    expect(await screen.findByText("Agreed: the ledger's dates.")).toBeTruthy();
    expect(sumUp).toHaveBeenCalledOnce();
  });

  it("stays where you read the earlier ones as a comment arrives", async () => {
    const d = long(25, 13);
    const { rerender } = render(<View discussions={read([d])} onReadNow={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    const list = screen.getByRole("list", { name: "Discussion" });
    Object.defineProperty(list, "scrollHeight", { get: () => list.children.length * 100 });
    Object.defineProperty(list, "clientHeight", { value: 100 });
    fireEvent.keyDown(document.body, { key: "p" });
    expect(list.scrollTop).toBe(0);
    await act(async () => {});
    list.scrollTop = 300;
    fireEvent.scroll(list);
    const comments = [...d.comments, comment(14, anna, "One more", 1)];
    rerender(<View discussions={read([{ ...d, comments }])} onReadNow={vi.fn()} />);
    expect(list.scrollTop).toBe(300);
  });

  it("asks Claude about the one you stop on, not those you pass, and again when a comment was edited", async () => {
    const sumUp = vi.fn(async ({ id }: { id: number }, upTo: number) => ({ upTo, text: `Of ${id}` }));
    const all = [long(26, 13), long(27, 13)];
    let edited = false;
    const item = async ({ id }: { id: number }) => {
      const comments = long(id, 13).comments;
      return details(id, { comments: edited ? [comment(1, anna, "Monday", 300), ...comments.slice(1)] : comments });
    };
    const known = async (key: { id: number }) => ({ at: new Date(NOW).toISOString(), item: await item(key) });
    const view = (at: number) => (
      <View
        discussions={{ ...read(all), at: new Date(at).toISOString() } as Discussions}
        onReadNow={vi.fn()}
        {...{ item, known, sumUp }}
      />
    );
    const { rerender } = render(view(NOW));
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    await act(async () => {});
    row("Item 27").focus();
    expect(await screen.findByText("Of 27")).toBeTruthy();
    expect(sumUp).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 27 }), 5);
    edited = true;
    rerender(view(NOW + HOUR));
    await waitFor(() => expect(sumUp).toHaveBeenCalledTimes(2));
  });

  it("never folds the comment that waits for you, or a short discussion", () => {
    const waits = long(22, 13, "you");
    const third = waits.comments[2] as ItemComment;
    open({ ...waits, comment: { ...waits.comment, id: third.id } }, never);
    expect(said()).toContain("Said 1");
    cleanup();
    open(long(23, 10), never);
    expect(said()).toHaveLength(10);
    expect(screen.queryByRole("button", { name: /earlier messages/ })).toBeNull();
  });

  it("says why Claude couldn't sum it up, and asks again; and says nothing when Settings has it read none", async () => {
    const sumUp = vi.fn<() => Promise<Summary | null>>();
    sumUp.mockRejectedValueOnce(new Error("out of usage")).mockResolvedValueOnce(null);
    open(long(24, 13), sumUp);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Claude couldn't sum up the 5 earlier messages: out of usage",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(sumUp).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/^Claude is summing up/)).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: /^Show 5 earlier messages/ })).toBeTruthy();
  });
});

it("gives the list from 30 to 65% of the view with its divider, and half again on a double-click", () => {
  onTestFinished(() => localStorage.clear());
  show(read(ALL));
  const divider = () => screen.getByRole("separator", { name: /Resize threads list/ });
  const list = () => divider().parentElement?.style.getPropertyValue("--threads-list");
  const step = (key: string) => {
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(divider(), { key });
  };
  expect(list()).toBe("50%");
  step("ArrowLeft");
  expect(list()).toBe("30%");
  step("ArrowRight");
  expect(list()).toBe("65%");
  fireEvent.doubleClick(divider());
  expect(list()).toBe("50%");
});

it("says over the list how many wait for your answer and since when, or how many answers you wait for", () => {
  const lead = (items: Discussion[]) => {
    cleanup();
    show(read(items));
    const sentence = screen.getByRole("heading", { level: 2, name: /for your answer\.$/ });
    return [sentence.textContent, sentence.nextSibling?.textContent ?? null];
  };
  const first = discussion(1, "you", [comment(1, anna, "In which language?", 2)]);
  const quiet = discussion(2, "nobody", [comment(1, anna, "Shipped", 3)]);
  const asked = discussion(3, "others", [comment(1, you, "Has legal answered?", 26)]);
  // Today's is named by its time, as the clock on this machine shows it.
  const at = new Date(NOW - 2 * HOUR).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  expect(lead([first, quiet])).toEqual(["1 waits for your answer.", `Since ${at}.`]);
  expect(lead([discussion(5, "you", [comment(1, anna, "And this?", 24)]), first])).toEqual([
    "2 wait for your answer.",
    "The oldest since yesterday.",
  ]);
  // A comment Azure DevOps gave no time: the sentence leaves out since when.
  expect(lead([{ ...first, comment: { ...first.comment, created: "" } }])).toEqual(["1 waits for your answer.", null]);
  expect(lead([quiet, asked])).toEqual(["Nothing waits for your answer.", "You wait for 1 answer."]);
  expect(lead([quiet])).toEqual(["Nothing waits for your answer.", null]);
});

it("names the picked discussion's item over it: its number, type and, once the item is read, its state", async () => {
  showReplies();
  const head = () => screen.getByRole("region", { name: "Item 1" }).querySelector("header")?.textContent;
  expect(head()).toBe("#1 · TaskOpen↵Item 1");
  await waitFor(() => expect(head()).toBe("#1 · Task · NewOpen↵Item 1"));
});
