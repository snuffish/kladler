import { describe, expect, it } from "vitest";
import { mentionsIn } from "../src/mentions.js";
import { statesFor, typeStates } from "../src/moves.js";
import {
  type Edit,
  editOf,
  type Move,
  moveOf,
  newTasksOf,
  postChange,
  postComment,
  postTasks,
  replyToOf,
  type SentBefore,
} from "../src/write.js";

const ANNA = "00000000-0000-4000-8000-000000000008";
const YOU = "00000000-0000-4000-8000-000000000009";
const ITEM = { organization: "shop", project: "Pay ments", id: 9012 };

type Said = { id: number; text: string; createdBy: { id: string } };

/** An item's discussion in Azure DevOps. `post` says how it answers a new comment; by default it takes it. */
function discussion(post?: (add: () => void) => Response) {
  const said: Said[] = [{ id: 1, text: "<div>Now?</div>", createdBy: { id: ANNA } }];
  const posts: { url: string; body: unknown }[] = [];
  let down = false;
  const page = (url: string) => {
    const from = Number(/continuationToken=(\d+)/.exec(url)?.[1] ?? 0);
    const comments = said.toReversed().slice(from, from + 50);
    return Response.json({ comments, ...(from + 50 < said.length && { continuationToken: String(from + 50) }) });
  };
  const get = (async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { text: string };
      posts.push({ url, body });
      const add = () => said.push({ id: said.length + 1, text: body.text, createdBy: { id: YOU } });
      if (post) return post(add);
      add();
      return Response.json({ id: said.length });
    }
    if (down) throw new TypeError("fetch failed");
    return page(url);
  }) as typeof fetch;
  return { get, said, posts, goDown: () => (down = true), comeBack: () => (down = false) };
}

const send = (get: typeof fetch, text: string, before: SentBefore | null = null, mentions = [] as never[]) =>
  postComment(ITEM, { draft: "d", text, mentions }, before, YOU, "Basic x", get);

it("sends the text as it was typed, once, with nobody's HTML in it", async () => {
  const { get, posts } = discussion();
  expect(await send(get, 'Is 1 < 2 & "so"?\n\n<b>Yes</b>')).toEqual({ state: "sent" });
  expect(posts).toEqual([
    {
      url: "https://dev.azure.com/shop/Pay%20ments/_apis/wit/workItems/9012/comments?format=html&api-version=7.1-preview.4",
      body: { text: "<div>Is 1 &lt; 2 &amp; &quot;so&quot;?<br><br>&lt;b&gt;Yes&lt;/b&gt;</div>" },
    },
  ]);
});

it("keeps indents and spaces, which HTML would drop", async () => {
  const { get, posts } = discussion();
  await send(get, "retry:\n  max:  3\n\tor");
  expect(posts[0]?.body).toEqual({
    text: "<div>retry:<br>&nbsp;&nbsp;max: &nbsp;3<br>&nbsp;&nbsp;&nbsp;&nbsp;or</div>",
  });
});

it("names nobody when it can't tell who is meant", () => {
  const anna = { id: ANNA, name: "Anna" };
  expect(mentionsIn("@Anna-Lena, can you?", [anna])).toEqual([]);
  expect(mentionsIn("@Anna, can you?", [anna, { id: YOU, name: "Anna" }])).toEqual([]);
  // Capitals don't matter, and the text keeps its own.
  expect(mentionsIn("Can you, @anna?", [anna])).toEqual([{ id: ANNA, name: "anna", at: 9 }]);
  // The same person twice is one.
  expect(mentionsIn("@Anna, can you?", [anna, { ...anna }])).toEqual([{ ...anna, at: 0 }]);
});

it("names people the way Azure DevOps knows them, and only those the text names", async () => {
  const people = [
    { id: ANNA, name: "Anna L." },
    { id: "00000000-0000-4000-8000-000000000007", name: "Anna" },
    { id: YOU, name: "Sam" },
  ];
  const text = "@Anna L. it is. @Annabel knows more, not sam@Sam";
  const mentions = mentionsIn(text, people);
  expect(mentions).toEqual([{ ...people[0], at: 0 }]);
  const { get, posts } = discussion();
  await postComment(ITEM, { draft: "d", text, mentions }, null, YOU, "Basic x", get);
  expect(posts[0]?.body).toEqual({
    text: `<div><a href="#" data-vss-mention="version:2.0,${ANNA}">@Anna L.</a> it is. @Annabel knows more, not sam@Sam</div>`,
  });
});

it("links the items and pull requests its numbers mean, beside whom it names", async () => {
  const text = "#9001 & !1493, @Anna L.";
  const item = { sign: "#", id: 9001, project: "Pay ments", at: 0 };
  const pull = { sign: "!", id: 1493, project: "Shop", repositoryId: "r1", at: 8 };
  const mentions = [{ id: ANNA, name: "Anna L.", at: 15 }];
  const reply = replyToOf({ draft: "d", text, mentions, links: [item, pull] });
  const { get, posts } = discussion();
  await postComment(ITEM, reply, null, YOU, "Basic x", get);
  const org = "https://dev.azure.com/shop";
  expect(posts[0]?.body).toEqual({
    text: `<div><a href="${org}/Pay%20ments/_workitems/edit/9001" data-vss-mention="version:1.0">#9001</a> &amp; <a href="${org}/Shop/_git/r1/pullrequest/1493" data-vss-mention="version:1.0">!1493</a>, <a href="#" data-vss-mention="version:2.0,${ANNA}">@Anna L.</a></div>`,
  });
  // Nothing is linked that the text doesn't show, or shows as something else.
  for (const links of [
    [{ ...item, id: 9002 }],
    [{ ...pull, sign: "#" }],
    [{ ...item, at: 1 }],
    [{ ...item, project: 1 }],
    "x",
  ])
    expect(() => replyToOf({ draft: "d", text, mentions, links })).toThrow("what it links");
});

it("doesn't name Anna where the text says one of two people called Anna L.", async () => {
  const people = [
    { id: YOU, name: "Anna L." },
    { id: "00000000-0000-4000-8000-000000000007", name: "Anna L." },
    { id: ANNA, name: "Anna" },
  ];
  const text = " @Anna L. and @Anna ";
  const { get, posts } = discussion();
  await postComment(ITEM, { draft: "d", text, mentions: mentionsIn(text, people) }, null, YOU, "Basic x", get);
  expect(posts[0]?.body).toEqual({
    text: `<div>@Anna L. and <a href="#" data-vss-mention="version:2.0,${ANNA}">@Anna</a></div>`,
  });
});

it("knows its comment again when Azure DevOps writes the letters as numbers", async () => {
  const { get, said } = discussion(() => {
    said.push({ id: 2, text: "<div>Caf&#233;&#160;&#x1F600; it&apos;s</div>", createdBy: { id: YOU } });
    throw new TypeError("fetch failed");
  });
  expect(await send(get, "Café 😀 it's")).toEqual({ state: "sent" });
});

it("finds what was sent as someone else before, and doesn't send it again as you", async () => {
  const { get, said, posts } = discussion(() => {
    throw new TypeError("fetch failed");
  });
  const before: SentBefore = { tries: [{ html: "<div>Yes</div>", you: ANNA }], after: 1 };
  const second = await send(get, "Yes", before);
  if (second.state !== "unsure") throw new Error(second.state);
  expect(posts).toHaveLength(1);
  said.push({ id: 2, text: "<div>Yes</div>", createdBy: { id: ANNA } });
  expect(await send(get, "Yes", second.before)).toEqual({ state: "arrived" });
  expect(posts).toHaveLength(1);
});

it("says it was sent when no answer came but the comment is there", async () => {
  const lost = discussion((add) => {
    add();
    throw new DOMException("timed out", "TimeoutError");
  });
  expect(await send(lost.get, "In the  customer's.\nYes")).toEqual({ state: "sent" });
  const gateway = discussion((add) => {
    add();
    return new Response("", { status: 502 });
  });
  expect(await send(gateway.get, "Yes")).toEqual({ state: "sent" });
});

it("treats HTTP 500 with TF237135 as a refusal with its reason instead of unsure", async () => {
  const deleted = discussion(() =>
    Response.json(
      {
        message: "TF237135: The work item does not exist, or you do not have permissions to read it.",
        typeKey: "WorkItemUnauthorizedAccessException",
      },
      { status: 500 },
    ),
  );
  expect(await send(deleted.get, "Still needed?")).toEqual({
    state: "refused",
    error: expect.stringContaining("TF237135"),
    mayNot: null,
  });
});

it("looks for the comment before it sends the same one again", async () => {
  let arrive = () => {};
  const { get, posts, goDown, comeBack } = discussion((add) => {
    arrive = add;
    goDown();
    throw new TypeError("fetch failed");
  });
  const first = await send(get, "Yes");
  if (first.state !== "unsure") throw new Error(first.state);
  // Still away: it can't tell, so it doesn't send.
  await expect(send(get, "Yes", first.before)).rejects.toThrow("fetch failed");
  expect(posts).toHaveLength(1);
  arrive();
  comeBack();
  expect(await send(get, "Yes", first.before)).toEqual({ state: "sent" });
  expect(posts).toHaveLength(1);
});

it("doesn't send a changed text when the first one did arrive, and says so", async () => {
  const { get, posts, goDown, comeBack } = discussion((add) => {
    add();
    goDown();
    throw new TypeError("fetch failed");
  });
  const first = await send(get, "Yes");
  if (first.state !== "unsure") throw new Error(first.state);
  comeBack();
  expect(await send(get, "Yes, both", first.before)).toEqual({ state: "arrived" });
  expect(posts).toHaveLength(1);
});

it("finds a comment that many others have followed since", async () => {
  const { get, said, posts } = discussion((add) => {
    add();
    throw new TypeError("fetch failed");
  });
  const before = { tries: [{ html: "<div>Yes</div>", you: YOU }], after: 1 };
  said.push({ id: 2, text: "<div>Yes</div>", createdBy: { id: YOU } });
  for (let id = 3; id < 120; id++) said.push({ id, text: "Built", createdBy: { id: ANNA } });
  expect(await send(get, "Yes", before)).toEqual({ state: "sent" });
  expect(posts).toEqual([]);
});

it("sends again once it has seen that the first one never arrived", async () => {
  let times = 0;
  const { get, said, posts } = discussion((add) => {
    if (++times === 1) throw new TypeError("fetch failed");
    add();
    return Response.json({});
  });
  const first = await send(get, "Yes");
  if (first.state !== "unsure") throw new Error(first.state);
  // Somebody else saying the same is not yours.
  said.push({ id: 5, text: "Yes", createdBy: { id: ANNA } });
  expect(await send(get, "Yes", first.before)).toEqual({ state: "sent" });
  expect(posts).toHaveLength(2);
});

it("says when the sign-in may read but not write", async () => {
  const answers = { 401: "any", 403: "item" };
  for (const [status, mayNot] of Object.entries(answers)) {
    const { get } = discussion(() => new Response("", { status: Number(status) }));
    expect(await send(get, "Yes")).toMatchObject({ state: "refused", mayNot });
  }
  const { get } = discussion(() => Response.json({ message: "Too long" }, { status: 400 }));
  expect(await send(get, "Yes")).toMatchObject({
    state: "refused",
    mayNot: null,
    error: expect.stringContaining("Too long"),
  });
});

it("doesn't take a sign-in that has just run out for one without the right", async () => {
  const { get, goDown } = discussion(() => {
    goDown();
    return new Response("", { status: 401 });
  });
  expect(await send(get, "Yes")).toMatchObject({ state: "refused", mayNot: null });
});

it("sends nothing when the discussion can't be read first", async () => {
  const { get, posts, goDown } = discussion();
  goDown();
  await expect(send(get, "Yes")).rejects.toThrow("fetch failed");
  expect(posts).toEqual([]);
});

it("takes from the window only a text and people who can be named", () => {
  const mentions = [{ id: ANNA, name: "Anna L.", at: 0 }];
  expect(replyToOf({ draft: "d", text: "@Anna L. yes", mentions, more: 1 })).toEqual({
    draft: "d",
    text: "@Anna L. yes",
    mentions,
  });
  for (const bad of [
    null,
    { text: "Yes", mentions: [] },
    { draft: "d", text: "  ", mentions: [] },
    { draft: "d", text: "Yes" },
    { draft: "d", text: "@Anna L. yes", mentions: [{ id: '"><script>', name: "Anna L.", at: 0 }] },
    // Somebody the text doesn't name would get an email the sheet doesn't show.
    { draft: "d", text: "Yes", mentions },
    { draft: "d", text: "@Anna L. yes", mentions: [...mentions, ...mentions] },
    { draft: "d", text: "@Anna L. yes", mentions: [{ id: ANNA, name: "Anna L." }] },
  ])
    expect(() => replyToOf(bad)).toThrow();
});

describe("a move", () => {
  const MOVED = { ...ITEM, type: "User Story", state: "Active" };
  const move = (more: Partial<Move> = {}): Move => ({
    ...{ what: "state" as const, rev: 23, from: "Active", to: "Resolved", comment: null, filled: [] },
    ...more,
  });
  type Rev = { state: string; by: string; assigned?: string; sprint?: string; history?: string | undefined };

  const fieldsOf = ({ state, by, assigned, sprint = "Pay ments\\Sprint 51", history }: Rev) => ({
    ...(assigned && { "System.AssignedTo": { id: assigned } }),
    "System.State": state,
    "System.IterationPath": sprint,
    "System.ChangedBy": { id: by },
    ...(history && { "System.History": history }),
  });

  /** An item at revision 23. `answer` stands in for Azure DevOps on each move; by default it goes by the revision. */
  function board(answer?: (save: () => void) => Response) {
    const revs = new Map<number, Rev>([[23, { state: "Active", by: ANNA }]]);
    const patches: { url: string; type: string | null; body: { path: string; value: unknown }[] }[] = [];
    const last = () => Math.max(...revs.keys());
    const change = (rev: Rev) => revs.set(last() + 1, rev);
    let down = false;
    const patched = (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { path: string; value: string }[];
      patches.push({ url, type: new Headers(init.headers).get("content-type"), body });
      const value = (path: string) => body.find((op) => op.path === path)?.value;
      const save = () => {
        change({
          state: value("/fields/System.State") ?? "Active",
          by: YOU,
          history: value("/fields/System.History"),
          sprint: value("/fields/System.IterationPath") ?? "Pay ments\\Sprint 51",
        });
      };
      if (Number(value("/rev")) !== last()) return Response.json({ message: "Old" }, { status: 412 });
      if (answer) return answer(save);
      save();
      return Response.json({ rev: last() });
    };
    const get = (async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return patched(url, init);
      if (down) throw new TypeError("fetch failed");
      if (url.includes("/fields/")) return Response.json({ name: "Resolved Reason", allowedValues: ["Fixed", 2] });
      const asked = /revisions\/(\d+)/.exec(url)?.[1];
      const rev = revs.get(asked ? Number(asked) : last());
      if (!rev) return Response.json({ message: "No such revision" }, { status: 404 });
      return Response.json({ rev: last(), fields: fieldsOf(rev) });
    }) as typeof fetch;
    return { get, patches, change, goDown: () => (down = true) };
  }
  const post = (get: typeof fetch, moved = move(), before: Move[] = []) =>
    postChange({ item: MOVED, you: YOU, auth: "Basic x", get }, moved, before);
  const lost = () => {
    throw new TypeError("fetch failed");
  };

  it("goes out as one change, at the revision you saw, with your comment", async () => {
    const { get, patches } = board();
    const comment = { text: "In < test", mentions: [] };
    const filled = [{ field: "Shop.Reason", value: "Fixed" }];
    expect(await post(get, move({ comment, filled }))).toEqual({ state: "sent" });
    expect(patches).toEqual([
      {
        url: "https://dev.azure.com/shop/_apis/wit/workitems/9012?api-version=7.1",
        type: "application/json-patch+json",
        body: [
          { op: "test", path: "/rev", value: 23 },
          { op: "add", path: "/fields/System.State", value: "Resolved" },
          { op: "add", path: "/fields/Shop.Reason", value: "Fixed" },
          { op: "add", path: "/fields/System.History", value: "<div>In &lt; test</div>" },
        ],
      },
    ]);
  });

  it("changes the sprint instead when that is what moves, whatever its state has become", async () => {
    const [from, to] = ["Pay ments\\Sprint 51", "Pay ments\\Sprint 52"];
    const sprint = move({ what: "sprint", from, to });
    const { get, patches, change } = board((save) => {
      save();
      return lost();
    });
    change({ state: "Closed", by: ANNA });
    expect(await post(get, sprint)).toEqual({ state: "sent" });
    expect(patches[1]?.body).toEqual([
      { op: "test", path: "/rev", value: 24 },
      { op: "add", path: "/fields/System.IterationPath", value: to },
    ]);
    const moved = board();
    moved.change({ state: "Active", by: ANNA, sprint: "Pay ments" });
    expect(await post(moved.get, sprint)).toEqual({ state: "changed", now: "Pay ments" });
  });

  it("makes it nobody's too when asked, and never takes it from someone who got it meanwhile", async () => {
    const backlog = moveOf({
      ...move({ what: "sprint", from: "Pay ments\\Sprint 51", to: "Pay ments" }),
      unassign: true,
    });
    const { get, patches } = board((save) => {
      save();
      return lost();
    });
    expect(await post(get, backlog)).toEqual({ state: "sent" });
    expect(patches[0]?.body).toContainEqual({ op: "add", path: "/fields/System.AssignedTo", value: "" });
    const taken = board();
    taken.change({ state: "Active", by: ANNA, assigned: ANNA });
    expect(await post(taken.get, backlog)).toEqual({ state: "changed", now: "Pay ments\\Sprint 51" });
    expect(taken.patches).toHaveLength(1);
    // You moved it yourself elsewhere, and kept it.
    const kept = board(lost);
    kept.change({ state: "Active", by: YOU, assigned: YOU, sprint: "Pay ments" });
    expect(await post(kept.get, backlog, [backlog])).toEqual({ state: "changed", now: "Pay ments" });
  });

  it("goes once more when only something else in the item changed", async () => {
    const { get, patches, change } = board();
    change({ state: "Active", by: ANNA });
    expect(await post(get)).toEqual({ state: "sent" });
    expect(patches.map(({ body }) => body[0]?.value)).toEqual([23, 24]);
  });

  it("isn't sent when someone has moved the item since, also to the same state", async () => {
    for (const now of ["Closed", "Resolved"]) {
      const { get, patches, change } = board();
      change({ state: now, by: ANNA });
      expect(await post(get)).toEqual({ state: "changed", now });
      expect(patches).toHaveLength(1);
    }
  });

  it("says in Azure DevOps's words what a rule wants, and what it can be", async () => {
    const { get, patches } = board(() =>
      Response.json(
        {
          message: "TF401320: Rule Error for field Resolved Reason.",
          customProperties: {
            RuleValidationErrors: [
              { fieldReferenceName: "Shop.Reason", fieldStatusFlags: "required, hasValues, invalidEmpty" },
              { fieldReferenceName: "Shop.Hours", fieldStatusFlags: "required, hasValues" },
            ],
          },
        },
        { status: 400 },
      ),
    );
    expect(await post(get)).toEqual({
      state: "refused",
      error: "TF401320: Rule Error for field Resolved Reason.",
      mayNot: null,
      asks: [{ field: "Shop.Reason", name: "Resolved Reason", values: ["Fixed", "2"] }],
    });
    expect(patches).toHaveLength(1);
  });

  it("is found when no answer came but it arrived, and else can be sent again without counting twice", async () => {
    const arrived = board((save) => {
      save();
      return lost();
    });
    expect(await post(arrived.get)).toEqual({ state: "sent" });

    let late = () => {};
    const { get, patches } = board((save) => {
      late = save;
      return lost();
    });
    expect(await post(get)).toEqual({ state: "unsure", error: "fetch failed", tries: [move()] });
    late();
    expect(await post(get, move(), [move()])).toEqual({ state: "sent" });
    // Changed meanwhile, it isn't what arrived.
    const changed = move({ comment: { text: "In test", mentions: [] } });
    expect(await post(get, changed, [move()])).toEqual({ state: "arrived" });
    expect(patches).toHaveLength(1);
  });

  it("isn't taken for sent when you made the same move elsewhere, without your comment or what you filled in", async () => {
    const more = [
      { comment: { text: "In test", mentions: [] } },
      { filled: [{ field: "Shop.Reason", value: "Fixed" }] },
    ];
    for (const with_ of more) {
      const { get, change } = board();
      change({ state: "Resolved", by: YOU });
      expect(await post(get, move(with_))).toEqual({ state: "changed", now: "Resolved" });
    }
  });

  it("asks again when the item changed and you filled something in, since that may be what changed", async () => {
    const { get, patches, change } = board();
    change({ state: "Active", by: ANNA });
    const filled = [{ field: "Shop.Reason", value: "Fixed" }];
    expect(await post(get, move({ filled }))).toEqual({ state: "changed", now: "Active" });
    expect(patches).toHaveLength(1);
  });

  it("takes an unassign-only sprint move when the item is already in the backlog", async () => {
    const unassign = moveOf({
      what: "sprint",
      rev: 23,
      from: "Pay ments\\Sprint 51",
      to: "Pay ments\\Sprint 51",
      unassign: true,
      comment: null,
      filled: [],
    });
    const { get, patches } = board();
    expect(await post(get, unassign)).toEqual({ state: "sent" });
    expect(patches.map((p) => p.body)).toEqual([
      [
        { op: "test", path: "/rev", value: 23 },
        { op: "add", path: "/fields/System.AssignedTo", value: "" },
      ],
    ]);
  });

  it("says why it was refused, also when the item can't be read after it", async () => {
    const { get, goDown } = board(() => {
      goDown();
      return Response.json({ message: "Not now" }, { status: 400 });
    });
    expect(await post(get)).toEqual({ state: "refused", error: "Not now", mayNot: null, asks: [] });
  });

  it("sends nothing when an earlier try can't be looked for", async () => {
    const { get, patches, goDown } = board();
    goDown();
    await expect(post(get, move(), [move()])).rejects.toThrow("fetch failed");
    expect(patches).toEqual([]);
  });

  it("says when the sign-in may read but not write", async () => {
    for (const [status, mayNot] of Object.entries({ 401: "any", 403: "item" })) {
      const { get } = board(() => new Response("", { status: Number(status) }));
      expect(await post(get)).toMatchObject({ state: "refused", mayNot, asks: [] });
    }
  });

  it("is taken from the window only when it is whole and sets nothing the sheet doesn't show", () => {
    const comment = { text: "In test", mentions: [] };
    const filled = [{ field: "Custom.5c8dd4e6-42b3-4f8a-a1bc-0123456789ab", value: "Fixed" }];
    expect(moveOf({ ...move({ comment, filled }), more: 1 })).toEqual(move({ comment, filled }));
    for (const bad of [
      null,
      { ...move(), rev: "23" },
      { ...move(), what: "title" },
      { ...move(), to: "Active" },
      { ...move(), comment: { text: " ", mentions: [] } },
      { ...move(), comment: undefined },
      { ...move(), filled: [{ field: "System.State", value: "Closed" }] },
      { ...move(), filled: [{ field: "System.IterationPath", value: "Pay ments" }] },
      { ...move(), filled: [{ field: "Shop/Reason", value: "Fixed" }] },
      { ...move(), filled: [{ field: "Shop.Reason", value: "" }] },
    ])
      expect(() => moveOf(bad)).toThrow();
  });
});

describe("an edited text", () => {
  const FIELD = "System.Description";
  const edit = (more: Partial<Edit> = {}): Edit => ({
    ...{
      what: "description",
      rev: 4,
      from: "<div>Try again</div>",
      to: "<div>Try <b>twice</b></div>",
      markdown: false,
    },
    ...{ comment: null, filled: [], ...more },
  });
  /** An item at revision 5, one later than what was edited, with these fields; `lose` drops the answer to a save. */
  function item(fields: Record<string, string>, lose = false) {
    const revs: Record<string, unknown>[] = [fields];
    const bodies: { op: string; path: string; value: unknown }[][] = [];
    const get = (async (url: string, init?: RequestInit) => {
      const rev = revs.length + 4;
      if (init?.method !== "PATCH") {
        const asked = Number(/revisions\/(\d+)/.exec(url)?.[1] ?? rev);
        const found = revs[asked - 5];
        return found ? Response.json({ rev, fields: found }) : new Response("", { status: 404 });
      }
      const body = JSON.parse(String(init.body)) as { op: string; path: string; value: unknown }[];
      bodies.push(body);
      if (body[0]?.value !== rev) return new Response("", { status: 412 });
      const { path = "", value } = body[1] ?? {};
      // It writes HTML in its own way.
      const kept = String(value).replace("<b>", '<b style="">');
      revs.push({ ...revs.at(-1), [path.replace("/fields/", "")]: kept, "System.ChangedBy": { id: YOU } });
      if (lose) throw new TypeError("fetch failed");
      return Response.json({});
    }) as typeof fetch;
    return { get, bodies };
  }
  const post = (get: typeof fetch, edited: Edit) =>
    postChange({ item: { ...ITEM, type: "Task" }, you: YOU, auth: "Basic x", get }, edited, []);

  it("goes out though something else changed, in the format the item has it in", async () => {
    const { get, bodies } = item({ [FIELD]: "Try again" });
    expect(await post(get, edit({ from: "Try again", to: "Try **twice**", markdown: true }))).toEqual({
      state: "sent",
    });
    expect(bodies.at(-1)).toEqual([
      { op: "test", path: "/rev", value: 5 },
      { op: "add", path: `/fields/${FIELD}`, value: "Try **twice**" },
      { op: "add", path: `/multilineFieldsFormat/${FIELD}`, value: "Markdown" },
    ]);
  });

  it("isn't sent over what someone else wrote there, and gives theirs", async () => {
    const theirs = item({ [FIELD]: "<div>Try once</div>" });
    expect(await post(theirs.get, edit())).toEqual({ state: "changed", now: "<div>Try once</div>" });
    expect(theirs.bodies).toHaveLength(1);
    // A text that was cleared is none, and so is one that never was.
    for (const fields of [{ [FIELD]: "<div><br></div>" }, {} as Record<string, string>]) {
      expect(await post(item(fields).get, edit())).toEqual({ state: "changed", now: "" });
      expect(await post(item(fields).get, edit({ from: "" }))).toEqual({ state: "sent" });
    }
  });

  it("is found when no answer came, though Azure DevOps wrote its HTML in another way", async () => {
    expect(await post(item({}, true).get, edit({ rev: 5, from: "" }))).toEqual({ state: "sent" });
  });

  it("isn't taken for sent when you changed something else and only the look of its words is new", async () => {
    const { get, bodies } = item({ [FIELD]: "<div>Try again</div>", "System.ChangedBy": { id: YOU } as never });
    expect(await post(get, edit({ to: "<div>Try <b>again</b></div>" }))).toEqual({ state: "sent" });
    expect(bodies).toHaveLength(2);
  });

  it("isn't sent over a Markdown text that is only an address", async () => {
    const link = "<https://shop.test/spec>";
    expect(await post(item({ [FIELD]: link }).get, edit({ from: "" }))).toEqual({ state: "changed", now: link });
  });

  it("doesn't ask for the text it clears, which has a field already", async () => {
    const required = (field: string) => ({
      ...{ fieldReferenceName: field, fieldStatusFlags: "required, invalidEmpty" },
    });
    const get = (async (_: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return Response.json({ rev: 4, fields: { [FIELD]: "Try again" } });
      const RuleValidationErrors = [required(FIELD), required("Shop.Reason")];
      return Response.json({ message: "Rule Error", customProperties: { RuleValidationErrors } }, { status: 400 });
    }) as typeof fetch;
    const asks = [{ field: "Shop.Reason", name: "Shop.Reason", values: [] }];
    expect(await post(get, edit({ from: "Try again", to: "" }))).toMatchObject({ state: "refused", asks });
  });

  it("is taken from the window only when it is whole, and a title is never empty", () => {
    expect(editOf({ ...edit({ to: "" }), more: 1 })).toEqual(edit({ to: "" }));
    for (const bad of [
      null,
      edit({ to: edit().from }),
      { ...edit(), what: "state" },
      edit({ what: "title", to: " " }),
      edit({ filled: [{ field: FIELD, value: "x" }] }),
    ])
      expect(() => editOf(bad)).toThrow();
  });
});

it("knows where an item can go from its state, in the process's order", async () => {
  const states = [
    { name: "New", category: "Proposed" },
    { name: "Active", category: "InProgress" },
    { name: "Resolved", category: "Resolved" },
    { name: "Closed", category: "Completed" },
    { name: "Removed", category: "Removed" },
  ];
  const transitions = { Active: [{ to: "Closed" }, { to: "New" }, { to: "Removed" }] };
  const urls: string[] = [];
  const get = (async (url: string) => {
    urls.push(url);
    return Response.json({ states, transitions });
  }) as typeof fetch;
  const story = { ...ITEM, type: "User Story", state: "Active" };
  const statesOf = async (item: typeof story) => statesFor(item, await typeStates(item, "Basic x", get));
  expect(await statesOf(story)).toEqual([
    { name: "New", category: "proposed" },
    { name: "Active", category: "inProgress" },
    { name: "Closed", category: "finished" },
    { name: "Removed", category: "finished", removes: true },
  ]);
  expect(urls).toEqual(["https://dev.azure.com/shop/Pay%20ments/_apis/wit/workitemtypes/User%20Story?api-version=7.1"]);
  await expect(statesOf({ ...story, state: "Gone" })).rejects.toThrow("Gone can go");
});

describe("making tasks", () => {
  const SPRINT = "Pay ments\\Sprint 52";
  const PARENT = { ...ITEM, type: "User Story" };
  const lost = () => {
    throw new TypeError("fetch failed");
  };

  /** An item with one task of Anna's in Azure DevOps. `answer` says how it answers a new task, by its title. */
  function story(answer: Record<string, (save: () => void) => Response> = {}, sprint = SPRINT) {
    const tasks = [{ id: 1, title: "Old one", by: ANNA }];
    const posts: { url: string; type: string | null; body: { path: string; value: unknown }[] }[] = [];
    let down = false;
    const post = (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { path: string; value: unknown }[];
      posts.push({ url, type: new Headers(init.headers).get("content-type"), body });
      const title = String(body.find((op) => op.path === "/fields/System.Title")?.value);
      const save = () => tasks.push({ id: tasks.length + 1, title, by: YOU });
      if (answer[title]) return answer[title](save);
      save();
      return Response.json({ id: tasks.length });
    };
    const batch = (init: RequestInit) => {
      const { ids } = JSON.parse(String(init.body)) as { ids: number[] };
      const value = tasks
        .filter((t) => ids.includes(t.id))
        .map((t) => ({ id: t.id, fields: { "System.Title": t.title, "System.CreatedBy": { id: t.by } } }));
      return Response.json({ value });
    };
    const get = (async (url: string, init: RequestInit = {}) => {
      if (down) return lost();
      if (url.includes("workitemsbatch")) return batch(init);
      if (init.method === "POST") return post(url, init);
      if (url.includes("TaskCategory")) return Response.json({ defaultWorkItemType: { name: "Dev Task" } });
      return Response.json({
        fields: { "System.IterationPath": sprint, "System.AreaPath": "Pay ments\\Checkout" },
        relations: tasks.map((t) => ({
          rel: "System.LinkTypes.Hierarchy-Forward",
          url: `https://dev.azure.com/shop/_apis/wit/workItems/${t.id}`,
        })),
      });
    }) as typeof fetch;
    return { get, posts, tasks, goDown: () => (down = true), comeBack: () => (down = false) };
  }
  const make = (get: typeof fetch, titles: string[], children = [1]) =>
    postTasks(
      { item: PARENT, you: YOU, auth: "Basic x", get },
      { sprint: SPRINT, children, tasks: titles.map((title) => ({ title, hours: null, who: null })) },
      () => "",
    );

  it("makes each under the item, in its area and sprint, as the kind of task the team has", async () => {
    const { get, posts } = story();
    const tasks = [
      { title: "Read the balance", hours: 2.5, who: ANNA },
      { title: "Refund both", hours: null, who: null },
    ];
    const mover = { item: PARENT, you: YOU, auth: "Basic x", get };
    const accountOf = (id: string) => (id === ANNA ? "anna@shop.test" : "");
    expect(await postTasks(mover, { sprint: SPRINT, children: [1], tasks }, accountOf)).toEqual({
      ...{ state: "sent", made: [2, 3] },
    });
    const parent = {
      op: "add",
      path: "/relations/-",
      value: {
        rel: "System.LinkTypes.Hierarchy-Reverse",
        url: "https://dev.azure.com/shop/_apis/wit/workitems/9012",
      },
    };
    expect(posts[0]).toEqual({
      url: "https://dev.azure.com/shop/Pay%20ments/_apis/wit/workitems/$Dev%20Task?api-version=7.1",
      type: "application/json-patch+json",
      body: [
        { op: "add", path: "/fields/System.Title", value: "Read the balance" },
        { op: "add", path: "/fields/System.AreaPath", value: "Pay ments\\Checkout" },
        { op: "add", path: "/fields/System.IterationPath", value: SPRINT },
        { op: "add", path: "/fields/Microsoft.VSTS.Scheduling.RemainingWork", value: 2.5 },
        { op: "add", path: "/fields/System.AssignedTo", value: "anna@shop.test" },
        parent,
      ],
    });
    // No hours are sent as none, not as 0, and nobody as nobody.
    expect(posts[1]?.body.map((op) => op.path)).not.toContain("/fields/System.AssignedTo");
    expect(posts[1]?.body.map((op) => op.path)).not.toContain("/fields/Microsoft.VSTS.Scheduling.RemainingWork");
  });

  it("stops at the first one Azure DevOps refuses, and says which were made", async () => {
    const { get, posts } = story({ B: () => Response.json({ message: "Activity is needed" }, { status: 400 }) });
    expect(await make(get, ["A", "B", "C"])).toMatchObject({
      state: "refused",
      error: expect.stringContaining("Activity is needed"),
      mayNot: null,
      made: [2],
    });
    expect(posts).toHaveLength(2);
  });

  it("goes on when no answer came but the task is there", async () => {
    const { get, posts } = story({
      A: (save) => {
        save();
        return new Response("", { status: 502 });
      },
    });
    expect(await make(get, ["A", "B"])).toEqual({ state: "sent", made: [2, 3] });
    expect(posts).toHaveLength(2);
  });

  it("makes only the rest on the next try, also when the one without an answer arrived later", async () => {
    let arrive = () => {};
    const board = story({
      B: (save) => {
        arrive = save;
        board.goDown();
        return lost();
      },
    });
    expect(await make(board.get, ["A", "B", "C"])).toMatchObject({ state: "unsure", made: [2] });
    // Still away: it can't tell, so it doesn't send.
    await expect(make(board.get, ["B", "C"], [1, 2])).rejects.toThrow("fetch failed");
    arrive();
    board.comeBack();
    expect(await make(board.get, ["B", "C"], [1, 2])).toEqual({ state: "sent", made: [3, 4] });
    expect(board.tasks.map((t) => t.title)).toEqual(["Old one", "A", "B", "C"]);
  });

  it("makes one that only someone else has made", async () => {
    const { get, tasks } = story();
    tasks.push({ id: 2, title: "A", by: ANNA });
    expect(await make(get, ["A"])).toEqual({ state: "sent", made: [3] });
  });

  it("sends nothing when the item is in another sprint than the sheet showed", async () => {
    const { get, posts } = story({}, "Pay ments\\Sprint 53");
    expect(await make(get, ["A"])).toEqual({ state: "changed", made: [] });
    expect(posts).toEqual([]);
  });

  it("takes only titles that Azure DevOps can have, and hours over none", () => {
    const ask = (task: unknown) => () => newTasksOf({ sprint: SPRINT, children: [], tasks: [task] });
    expect(ask({ title: " Read it ", hours: 1, who: null })()).toEqual({
      sprint: SPRINT,
      children: [],
      tasks: [{ title: "Read it", hours: 1, who: null }],
    });
    for (const bad of [
      { title: " ", hours: 1, who: null },
      { title: "x".repeat(256), hours: 1, who: null },
      { title: "A", hours: 0, who: null },
      { title: "A", hours: 1 },
    ])
      expect(ask(bad)).toThrow(/titles with hours/);
    expect(() => newTasksOf({ sprint: SPRINT, children: [], tasks: [] })).toThrow();
  });
});
