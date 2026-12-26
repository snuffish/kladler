import { describe, expect, it } from "vitest";
import { PostError, postOf, postReply, postReReview, postReview, readReply } from "../src/post.js";

type Asked = { url: string; method: string; body: unknown; auth: string | null };

/** Azure DevOps taking writes; `failAt` answers that request (counting from 0) with a 500. */
function devOps(asked: Asked[], failAt = -1) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const n = asked.length;
    asked.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: JSON.parse(String(init?.body)),
      auth: new Headers(init?.headers).get("Authorization"),
    });
    return new Response("{}", n === failAt ? { status: 500, statusText: "Internal Server Error" } : { status: 200 });
  }) as typeof fetch;
}

const ref = { organization: "shop org", projectId: "p1", repositoryId: "r1", id: 7 };
const pull = "https://dev.azure.com/shop%20org/p1/_apis/git/repositories/r1/pullRequests/7";
const comments = [
  { path: "src/pay.ts", line: 12, removed: false, text: "  Retry only on 5xx?  " },
  { path: "src/old.ts", line: 3, removed: true, text: "Why was this removed?" },
];

describe("posting a review", () => {
  it("posts each comment as a thread on its line, then the vote, with the sign-in", async () => {
    const asked: Asked[] = [];
    await postReview(ref, "me-1", comments, [], "suggestions", "Bearer t", devOps(asked));
    expect(asked.map((a) => `${a.method} ${a.url}`)).toEqual([
      `POST ${pull}/threads?api-version=7.1`,
      `POST ${pull}/threads?api-version=7.1`,
      `PUT ${pull}/reviewers/me-1?api-version=7.1`,
    ]);
    expect(asked.every((a) => a.auth === "Bearer t")).toBe(true);
    expect(asked[0]?.body).toEqual({
      comments: [{ parentCommentId: 0, content: "Retry only on 5xx?", commentType: 1 }],
      status: 1,
      threadContext: {
        filePath: "/src/pay.ts",
        rightFileStart: { line: 12, offset: 1 },
        rightFileEnd: { line: 12, offset: 1 },
      },
    });
    const on = { iteration: 1, trackingId: 5 };
    await postReview(
      ref,
      "me-1",
      [{ path: "a.ts", line: 8, removed: false, text: "Why?", on }],
      [],
      "wait",
      "",
      devOps(asked),
    );
    // Azure DevOps moves the thread along with later pushes only when it has both.
    expect(asked[3]?.body).toMatchObject({
      pullRequestThreadContext: {
        iterationContext: { firstComparingIteration: 1, secondComparingIteration: 1 },
        changeTrackingId: 5,
      },
    });
    // A removed line is on the old side.
    expect(asked[1]?.body).toMatchObject({
      threadContext: { filePath: "/src/old.ts", leftFileStart: { line: 3, offset: 1 } },
    });
    expect(asked[2]?.body).toEqual({ vote: 5 });
  });

  it("posts a range from its first line to its last, on the side of its lines", async () => {
    const asked: Asked[] = [];
    const { comments: ranges } = postOf({
      settles: [],
      vote: "approve",
      comments: [
        { path: "src/pay.ts", line: 21, end: 23, removed: false, text: "Pull this out." },
        { path: "src/old.ts", line: 3, end: 4, removed: true, text: "Keep these." },
      ],
    });
    await postReview(ref, "me-1", ranges, [], "approve", "Bearer t", devOps(asked));
    expect(asked[0]?.body).toMatchObject({
      threadContext: { rightFileStart: { line: 21, offset: 1 }, rightFileEnd: { line: 23, offset: 1 } },
    });
    expect(asked[1]?.body).toMatchObject({
      threadContext: { leftFileStart: { line: 3, offset: 1 }, leftFileEnd: { line: 4, offset: 1 } },
    });
  });

  it("posts a comment on part of its lines on those characters, counted from 1, whatever its last line's end", async () => {
    const asked: Asked[] = [];
    const at = { path: "src/pay.ts", line: 4, text: "Why?" };
    const post = (comments: unknown[]) => postOf({ settles: [], vote: "approve", comments });
    const { comments } = post([
      { ...at, removed: false, part: { from: 8, to: 14, text: "filter" } },
      { ...at, end: 6, removed: true, part: { from: 8, to: 1, text: "filter\n\n#" } },
    ]);
    const ended = comments.map((c) => ({ ...c, endOffset: 40 }));
    await postReview(ref, "me-1", ended, [], "approve", "Bearer t", devOps(asked));
    expect(asked[0]?.body).toMatchObject({
      threadContext: { rightFileStart: { line: 4, offset: 9 }, rightFileEnd: { line: 4, offset: 15 } },
    });
    expect(asked[1]?.body).toMatchObject({
      threadContext: { leftFileStart: { line: 4, offset: 9 }, leftFileEnd: { line: 6, offset: 2 } },
    });
    for (const part of [null, "filter", { from: 8 }, { from: -1, to: 3 }, { from: 8, to: 8 }])
      expect(() => post([{ ...at, removed: false, part }])).toThrow("the characters it is on");
  });

  it("posts a suggested change as Azure DevOps' own suggestion block, on the new side, for the author to apply", async () => {
    const asked: Asked[] = [];
    const text = "One loop:\n```suggestion\nfor (const v of verbs) add(v);\n```";
    const { comments } = postOf({
      settles: [],
      vote: "approve",
      comments: [{ path: "src/pay.ts", line: 21, end: 22, removed: false, text }],
    });
    await postReview(ref, "me-1", comments, [], "approve", "Bearer t", devOps(asked));
    expect(asked[0]?.body).toMatchObject({
      comments: [{ content: text }],
      threadContext: { rightFileStart: { line: 21, offset: 1 }, rightFileEnd: { line: 22, offset: 1 } },
    });
  });

  it("posts a reply into its teammate's thread, in order with new threads, and counts it as posted", async () => {
    const asked: Asked[] = [];
    const reply = { path: "", line: 0, removed: false, text: " Agreed, done. ", thread: 41 };
    await postReview(ref, "me-1", [reply, comments[0] ?? reply], [], "approve", "Bearer t", devOps(asked));
    expect(asked.map((a) => `${a.method} ${a.url}`)).toEqual([
      `POST ${pull}/threads/41/comments?api-version=7.1`,
      `POST ${pull}/threads?api-version=7.1`,
      `PUT ${pull}/reviewers/me-1?api-version=7.1`,
    ]);
    expect(asked[0]?.body).toEqual({ parentCommentId: 0, content: "Agreed, done.", commentType: 1 });

    // A refused second write: the reply went out, so it is counted, and a retry never sends it twice.
    const failed: Asked[] = [];
    const err = await postReview(
      ref,
      "me-1",
      [reply, comments[0] ?? reply],
      [],
      "approve",
      "Bearer t",
      devOps(failed, 1),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PostError);
    expect((err as PostError).posted).toBe(1);
  });

  it("settles threads after the comments and before the vote, and counts them when one is refused", async () => {
    const asked: Asked[] = [];
    const settles = [
      { thread: 41, status: "fixed" as const },
      { thread: 42, status: "wontFix" as const },
    ];
    await postReview(ref, "me-1", comments.slice(0, 1), settles, "approve", "Bearer t", devOps(asked));
    expect(asked.map((a) => `${a.method} ${a.url}`)).toEqual([
      `POST ${pull}/threads?api-version=7.1`,
      `PATCH ${pull}/threads/41?api-version=7.1`,
      `PATCH ${pull}/threads/42?api-version=7.1`,
      `PUT ${pull}/reviewers/me-1?api-version=7.1`,
    ]);
    expect([asked[1]?.body, asked[2]?.body]).toEqual([{ status: 2 }, { status: 3 }]);
    const post = postReview(ref, "me-1", [], settles, "approve", "Bearer t", devOps([], 1));
    await expect(post).rejects.toMatchObject({
      posted: 0,
      settled: 1,
      message: expect.stringContaining("1 of 2 thread states and the vote weren't posted"),
    });
    expect(postOf({ comments: [], settles, vote: "wait" }).settles).toEqual(settles);
    expect(() => postOf({ comments: [], settles: [{ thread: 41, status: "closed" }], vote: "wait" })).toThrow(
      "A thread state to post needs",
    );
    expect(() => postOf({ comments: [], vote: "wait" })).toThrow("thread states as a list");
  });

  it("numbers each vote as Azure DevOps does", async () => {
    const votes = { approve: 10, suggestions: 5, wait: -5, reject: -10 } as const;
    for (const [vote, number] of Object.entries(votes)) {
      const asked: Asked[] = [];
      await postReview(ref, "me-1", [], [], vote as keyof typeof votes, "Bearer t", devOps(asked));
      expect(asked).toHaveLength(1);
      expect(asked[0]?.body).toEqual({ vote: number });
    }
  });

  it("stops at the first refused comment and says how many went out, without voting", async () => {
    const asked: Asked[] = [];
    const post = postReview(ref, "me-1", comments, [], "approve", "Bearer t", devOps(asked, 1));
    await expect(post).rejects.toThrow(PostError);
    await expect(post).rejects.toMatchObject({
      posted: 1,
      unsure: false,
      message: expect.stringContaining("1 of 2 comments and the vote weren't posted"),
    });
    expect(asked).toHaveLength(2);
  });

  it("says only the vote is missing when the comments went out", async () => {
    const post = postReview(ref, "me-1", comments, [], "reject", "Bearer t", devOps([], 2));
    await expect(post).rejects.toMatchObject({ posted: 2, message: expect.stringContaining("the vote wasn't posted") });
  });

  it("calls a refused sign-in what it is", async () => {
    const refused = (async () => new Response("<html>", { status: 203 })) as typeof fetch;
    await expect(postReview(ref, "me-1", [], [], "wait", "Basic x", refused)).rejects.toThrow(
      "Azure DevOps refused the sign-in",
    );
  });

  it("says a comment may be there when Azure DevOps doesn't answer", async () => {
    let n = 0;
    const dropped = (async () => {
      n++;
      if (n === 2) throw new TypeError("fetch failed");
      return new Response("{}");
    }) as typeof fetch;
    const post = postReview(ref, "me-1", comments, [], "approve", "Bearer t", dropped);
    await expect(post).rejects.toMatchObject({
      posted: 1,
      unsure: true,
      message: expect.stringContaining("comment 2 of 2 may have been posted"),
    });
  });
});

describe("a Post from the window", () => {
  const good = { path: "src/pay.ts", line: 3, removed: false, text: "Why?" };

  it("is read as its comments and vote", () => {
    expect(postOf({ settles: [], comments: [good], vote: "wait", other: 1 })).toEqual({
      comments: [good],
      settles: [],
      vote: "wait",
    });
    expect(postOf({ settles: [], comments: [], vote: "approve" })).toEqual({
      comments: [],
      settles: [],
      vote: "approve",
    });
  });

  it("is refused without a known vote or with a comment it can't place", () => {
    expect(() => postOf({ settles: [], comments: [], vote: null })).toThrow("A vote is one of");
    expect(() => postOf({ settles: [], comments: [], vote: "toString" })).toThrow("A vote is one of");
    for (const bad of [
      { ...good, line: 0 },
      { ...good, line: 1.5 },
      { ...good, end: good.line },
      { ...good, end: "9" },
      { ...good, path: "" },
      { ...good, text: "  " },
      { ...good, removed: "no" },
    ]) {
      expect(() => postOf({ settles: [], comments: [bad], vote: "approve" })).toThrow("A comment to post needs");
    }
    expect(() => postOf({ settles: [], comments: "all", vote: "approve" })).toThrow("as a list");
  });

  it("reads a reply by its thread, wherever the thread is, and refuses one without a thread or text", () => {
    const reply = { path: "", line: 0, removed: false, text: "Done.", thread: 41 };
    expect(postOf({ settles: [], comments: [reply], vote: "approve" }).comments).toEqual([reply]);
    expect(() => postOf({ settles: [], comments: [{ ...reply, thread: 0 }], vote: "approve" })).toThrow(
      "A reply to post needs",
    );
    expect(() => postOf({ settles: [], comments: [{ ...reply, thread: "41" }], vote: "approve" })).toThrow(
      "A reply to post needs",
    );
    expect(() => postOf({ settles: [], comments: [{ ...reply, text: " " }], vote: "approve" })).toThrow(
      "A reply to post needs",
    );
  });
});

describe("a reply on your own pull request (plan M6, YP2)", () => {
  const thread = `${pull}/threads/42`;

  it("posts the reply into its thread, and leaves the thread as it is unless asked to resolve it", async () => {
    const asked: Asked[] = [];
    await postReply(
      ref,
      { thread: 42, text: "  Fixed in the next push.  ", resolve: false },
      "Bearer t",
      devOps(asked),
    );
    expect(asked).toEqual([
      {
        url: `${thread}/comments?api-version=7.1`,
        method: "POST",
        body: { parentCommentId: 0, content: "Fixed in the next push.", commentType: 1 },
        auth: "Bearer t",
      },
    ]);
  });

  it("marks the thread resolved after the reply when asked", async () => {
    const asked: Asked[] = [];
    await postReply(ref, { thread: 42, text: "Done", resolve: true }, "Bearer t", devOps(asked));
    expect(asked.map((a) => [a.method, a.url, a.body])).toEqual([
      ["POST", `${thread}/comments?api-version=7.1`, { parentCommentId: 0, content: "Done", commentType: 1 }],
      ["PATCH", `${thread}?api-version=7.1`, { status: 2 }],
    ]);
  });

  it("says whether the reply went out when Azure DevOps refuses", async () => {
    await expect(postReply(ref, { thread: 42, text: "Done", resolve: true }, "t", devOps([], 0))).rejects.toThrow(
      "the reply wasn't posted",
    );
    await expect(postReply(ref, { thread: 42, text: "Done", resolve: true }, "t", devOps([], 1))).rejects.toThrow(
      "the reply was posted, but the thread wasn't resolved",
    );
  });

  it("says the reply may be there when Azure DevOps doesn't answer", async () => {
    const silent = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(postReply(ref, { thread: 42, text: "Done", resolve: false }, "t", silent)).rejects.toThrow(
      "the reply may have been posted",
    );
  });

  it("is read from the window as a thread, text and whether to resolve, or refused", () => {
    expect(readReply({ thread: 42, text: "Done", resolve: true })).toEqual({ thread: 42, text: "Done", resolve: true });
    expect(() => readReply({ thread: 42, text: "  ", resolve: false })).toThrow("A reply needs its thread and text");
    expect(() => readReply({ thread: 0, text: "Done", resolve: false })).toThrow("A reply needs its thread and text");
    expect(() => readReply({ thread: 42, text: "Done" })).toThrow("whether it resolves");
  });
});

describe("asking for re-review (plan M6, YP7)", () => {
  it("posts one thread on the whole pull request that mentions each reviewer, then your text", async () => {
    const asked: Asked[] = [];
    await postReReview(ref, ["id-jonas", "id-anna"], "  Ready for another look.  ", "Bearer t", devOps(asked));
    expect(asked).toEqual([
      {
        url: `${pull}/threads?api-version=7.1`,
        method: "POST",
        body: {
          comments: [{ parentCommentId: 0, content: "@<id-jonas> @<id-anna> Ready for another look.", commentType: 1 }],
          status: 1,
        },
        auth: "Bearer t",
      },
    ]);
  });

  it("says whether the ask went out when it fails", async () => {
    await expect(postReReview(ref, ["a"], "Look again", "t", devOps([], 0))).rejects.toThrow("the ask wasn't posted");
    const silent = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(postReReview(ref, ["a"], "Look again", "t", silent)).rejects.toThrow("may have been posted");
  });
});
