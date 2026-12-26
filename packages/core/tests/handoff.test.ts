import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import {
  askAnswerOf,
  askSessionReadRequest,
  HANDOFF_TIMEOUT_MS,
  type Handoff,
  handoffMarkdown,
  handoffReadRequest,
  outlineOf,
  readHandoff,
} from "../src/handoff.js";
import { type ReadQuery, runReadOnly } from "../src/read-only.js";

const init = { type: "system", subtype: "init", apiKeySource: "none" } as unknown as SDKMessage;
const result = (extra: Record<string, unknown>) =>
  ({ type: "result", subtype: "success", ...extra }) as unknown as SDKMessage;

const outline = {
  goal: "Rewrite checkout as three steps behind a flag, with no change to the order API.",
  done: "Payment service in src/payments/ with retries and idempotency keys. PR 48.",
  decisions: ["Idempotency key is made in the client, so a double click on Pay can't charge twice."],
  didntWork: ["Mocking Stripe hid a currency bug; tests use stripe-mock on port 12111."],
  next: ["Cart summary component", "Payment step on PaymentGateway.confirm()"],
  readFirst: ["src/payments/gateway.ts", "src/payments/errors.ts"],
  questions: [],
};

/** A query that records what it was asked and answers with `messages`, then waits until it is aborted. */
function fake(messages: SDKMessage[], hang = false) {
  const asked: { prompt: string; options: Options }[] = [];
  const query: ReadQuery = async function* (params) {
    asked.push(params);
    yield* messages;
    const signal = params.options.abortController?.signal;
    if (hang && signal)
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
  };
  return { query, asked };
}

const cfg = (query: ReadQuery) => ({ claudePath: "claude", env: {}, query });
const request = { cwd: "/work/shop-web", sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" };

describe("handoffReadRequest", () => {
  it("forks the session read-only, keeps no session of its own, and asks for the outline as data", async () => {
    const { query, asked } = fake([init, result({ structured_output: outline })]);
    const readReq = handoffReadRequest(request);
    expect(readReq.timeoutMs).toBe(HANDOFF_TIMEOUT_MS);
    const done = await runReadOnly(readReq, cfg(query));
    expect(outlineOf(done.structuredOutput)).toEqual(outline);
    expect(asked[0]?.options).toMatchObject({
      cwd: "/work/shop-web",
      resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
      forkSession: true,
      persistSession: false,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      allowedTools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
    });
    expect(asked[0]?.options.outputFormat?.type).toBe("json_schema");
    expect(asked[0]?.prompt).toContain("CLAUDE.md");
  });

  it("puts each item on one line, so the file can hold it", async () => {
    const messy = { ...outline, goal: "Two\nlines", next: ["  First\n  step ", ""] };
    const { query } = fake([init, result({ structured_output: messy })]);
    const done = await runReadOnly(handoffReadRequest(request), cfg(query));
    const got = outlineOf(done.structuredOutput);
    expect([got.goal, got.next]).toEqual(["Two lines", ["First step"]]);
  });

  it("is an error the caller sees when the fork fails, answers without the outline, or never answers", async () => {
    const failed = fake([init, { type: "result", subtype: "error_max_turns" } as unknown as SDKMessage]);
    await expect(runReadOnly(handoffReadRequest(request), cfg(failed.query))).rejects.toThrow(
      "stopped: error_max_turns",
    );
    const empty = fake([init, result({ structured_output: { goal: "g" } })]);
    const done = await runReadOnly(handoffReadRequest(request), cfg(empty.query));
    expect(() => outlineOf(done.structuredOutput)).toThrow("without its outline");
    const none = fake([init]);
    await expect(runReadOnly(handoffReadRequest(request), cfg(none.query))).rejects.toThrow("without a result");
  });

  it("stops a fork that runs past its time limit", async () => {
    const { query } = fake([init], true);
    await expect(runReadOnly({ ...handoffReadRequest(request), timeoutMs: 20 }, cfg(query))).rejects.toThrow(
      "took longer than",
    );
  });
});

describe("askSessionReadRequest", () => {
  it("asks a read-only fork that keeps no session, so the earlier session's transcript stays as it was", async () => {
    const { query, asked } = fake([init, result({ result: "  Three: card_declined, requires_action and network.\n" })]);
    const done = await runReadOnly(
      askSessionReadRequest({ ...request, question: "Which error kinds can confirm() throw?" }),
      cfg(query),
    );
    expect(askAnswerOf(done.result)).toBe("Three: card_declined, requires_action and network.");
    expect(asked[0]?.options).toMatchObject({
      cwd: "/work/shop-web",
      resume: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
      forkSession: true,
      persistSession: false,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
    });
    expect(asked[0]?.options.outputFormat).toBeUndefined();
    expect(asked[0]?.prompt).toContain("Which error kinds can confirm() throw?");
  });

  it("is an error when the fork answers with nothing or fails", async () => {
    const empty = fake([init, result({ result: " " })]);
    const done = await runReadOnly(askSessionReadRequest({ ...request, question: "Why?" }), cfg(empty.query));
    expect(() => askAnswerOf(done.result)).toThrow("answered with nothing");
    const failed = fake([init, { type: "result", subtype: "error_max_turns" } as unknown as SDKMessage]);
    await expect(
      runReadOnly(askSessionReadRequest({ ...request, question: "Why?" }), cfg(failed.query)),
    ).rejects.toThrow("stopped: error_max_turns");
  });
});

describe("the handoff file", () => {
  const handoff: Handoff = {
    title: "Checkout rewrite",
    from: 2,
    to: 3,
    outline,
    checks: {
      branch: "checkout/payments",
      commit: "a41c9e2",
      uncommitted: 3,
      tokens: 612_000,
      tests: {
        result: "passed",
        count: 212,
        at: Date.parse("2026-12-16T21:04:00Z"),
        command: "npm test -- --run · src",
      },
      pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
    },
  };

  it("reads back as the handoff it was written from", () => {
    expect(readHandoff(handoffMarkdown(handoff))).toEqual(handoff);
    const bare: Handoff = {
      ...handoff,
      outline: { ...outline, goal: "", decisions: [] },
      checks: { branch: null, commit: null, uncommitted: 0, tokens: null, tests: null, pull: null },
    };
    expect(readHandoff(handoffMarkdown(bare))).toEqual(bare);
    const failed: Handoff = {
      ...handoff,
      checks: { ...handoff.checks, tests: { result: "failed", count: null, at: 0, command: "pytest" }, pull: "none" },
    };
    expect(readHandoff(handoffMarkdown(failed))).toEqual(failed);
    const unsure: Handoff = {
      ...handoff,
      checks: { ...handoff.checks, tests: { result: "ran", count: null, at: 0, command: "npm test | tail" } },
    };
    expect(readHandoff(handoffMarkdown(unsure))).toEqual(unsure);
  });

  it("keeps a test command over several lines, and a run without a time, on the checks' one line", () => {
    const tests = { result: "passed" as const, count: null, at: Number.NaN, command: "npm test \\\n- Branch: main" };
    const md = handoffMarkdown({ ...handoff, checks: { ...handoff.checks, tests } });
    expect(readHandoff(md).checks).toMatchObject({
      branch: "checkout/payments",
      tests: { result: "passed", count: null, at: Number.NaN, command: "npm test \\ - Branch: main" },
    });
  });

  it("reads one written before MoonVane checked tests and the pull request", () => {
    const old = handoffMarkdown(handoff).replace(/- Tests: .*\n- Pull request: .*\n/, "");
    expect(readHandoff(old).checks).toMatchObject({ tokens: 612_000, tests: null, pull: null });
  });

  it("is Markdown with the outline's sections, then MoonVane's checks", () => {
    const md = handoffMarkdown(handoff);
    expect(md).toMatch(/^# Handoff 2 → 3 · Checkout rewrite\n/);
    expect(md).toContain("## Open questions\n\nNone.\n");
    expect(md).toContain("## MoonVane's checks\n\n- Branch: checkout/payments\n- Last commit: a41c9e2\n");
  });

  it("says what is missing from a file that isn't a handoff", () => {
    expect(() => readHandoff("# Notes\n")).toThrow("first line");
    const cut = handoffMarkdown(handoff).replace("## Read first", "## Reading");
    expect(() => readHandoff(cut)).toThrow('no "Read first" section');
  });

  it("writes and reads a standalone handoff without phase numbers or plan wording (PL13)", () => {
    const standalone: Handoff = { ...handoff, title: "Fix login redirect", from: null, to: null };
    const md = handoffMarkdown(standalone);
    expect(md).toMatch(/^# Handoff · Fix login redirect\n/);
    expect(md).toContain("## Goal\n\n");
    expect(md).toContain("## Done\n\n");
    expect(md).not.toContain("Goal of the plan");
    expect(md).not.toContain("Done in this phase");
    expect(readHandoff(md)).toEqual(standalone);

    const req = handoffReadRequest({ cwd: "/repo", sessionId: "s-1", inPlan: false });
    expect(req.prompt).not.toContain("goal of the plan");
    expect(req.prompt).not.toContain("phase");
    expect(JSON.stringify(req.schema)).not.toContain("whole plan");
  });
});
