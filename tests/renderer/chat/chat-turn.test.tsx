// @vitest-environment jsdom
import { REPORT_TOOL, STEERED_FLAG, TURN_FLAG } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { ClaudeTurn } from "../../../src/renderer/chat/ClaudeTurn.js";
import { FileLinkContext } from "../../../src/renderer/chat/Markdown.js";
import { outcomeOf } from "../../../src/renderer/chat/outcome.js";
import {
  groupTurns,
  leadLine,
  nowDoing,
  type ToolCall,
  type ToolResults,
  type ToolStatus,
  toolDetail,
  toolResults,
  turnEnding,
  turnResult,
} from "../../../src/renderer/chat/turn.js";
import { receiptGroups, turnParts } from "../../../src/renderer/chat/turn-steps.js";

afterEach(cleanup);

function call(id: string, name: string, input: Record<string, unknown>): ToolCall {
  return { type: "tool-call", id, name, arguments: JSON.stringify(input), input, state: "input-complete" };
}
const result = (toolCallId: string, state: "complete" | "error"): MessagePart => ({
  type: "tool-result",
  toolCallId,
  content: "",
  state,
});
const said = (content: string): MessagePart => ({ type: "text", content });
const claude = (id: string, parts: MessagePart[]): UIMessage => ({ id, role: "assistant", parts });
const you = (id: string, content: string): UIMessage => ({ id, role: "user", parts: [said(content)] });

const ASK_USER = "mcp__moonvane-coordinator__ask_user";
const read = (id: string) => call(id, "Read", { file_path: `src/${id}.ts` });

describe("toolDetail", () => {
  it("is what the call was on, cut at 120 characters", () => {
    expect(toolDetail(call("1", "Bash", { command: "npm test" }))).toBe("npm test");
    expect(toolDetail(call("2", "Bash", { command: "x".repeat(200) }))).toBe(`${"x".repeat(120)}…`);
    expect(toolDetail(call("3", "Agent", { subagent_type: "Explore", description: "Find the hub" }))).toBe(
      "Find the hub",
    );
  });

  it("reads arguments still streaming as no input yet", () => {
    const streaming: ToolCall = {
      type: "tool-call",
      id: "1",
      name: "Read",
      arguments: '{"file_pa',
      state: "input-streaming",
    };
    expect(toolDetail(streaming)).toBe("Read");
  });
});

const surface = (id: string, dsl: string, name = "surface_open") => call(id, `mcp__kladler_ui__${name}`, { dsl });
const bash = (id: string, command = id) => call(id, "Bash", { command });

describe("turnParts", () => {
  const keys = (messages: UIMessage[]) => {
    const { steps, shown } = turnParts(messages);
    return { steps: steps.map((s) => `${s.kind} ${s.key}`), shown: shown.map((s) => `${s.kind} ${s.key}`) };
  };

  it("lists every call, thought and remark in order, over all of the turn's messages", () => {
    const thought: MessagePart = { type: "thinking", content: "Hm" };
    const first = claude("a", [thought, said("I'll look."), read("x"), { type: "thinking", content: " " }]);
    expect(keys([first, claude("b", [bash("y"), said("Done.")])])).toEqual({
      steps: ["thinking a:0", "remark a:1", "call a:2", "call b:0"],
      shown: ["text b:1"],
    });
  });

  it("keeps the newest text in the open even when a call follows it, and leaves AskUserQuestion to its card", () => {
    const ask = call("q", "AskUserQuestion", {});
    expect(keys([claude("a", [said("Looking."), ask, read("x")])])).toEqual({
      steps: ["call a:2"],
      shown: ["text a:0"],
    });
  });

  it("shows what you answered to a question where Claude asked it, once you have", () => {
    const questions = [{ question: 'Keep "old" ones?' }, { question: "Which?" }];
    const ask = call("q", "AskUserQuestion", { questions });
    const answered = (content: string, state: "complete" | "error" = "complete") => {
      const result: MessagePart = { type: "tool-result", toolCallId: "q", content, state };
      return turnParts([claude("a", [said("Two things."), ask, result, said("Done.")])]).shown[1];
    };
    const row = (...answers: string[]) => ({ kind: "answers", key: "a:1", answers });
    const start = 'Your questions have been answered: "Keep "old" ones?"="Leave them"';
    const end = ". You can now continue with these answers in mind.";
    expect(answered(`${start}, "Which?"="The "new", then the rest"${end}`)).toEqual(
      row("Leave them", 'The "new", then the rest'),
    );
    expect(answered(`${start}, "Which?"="A, B" selected preview:\n<b>"x"</b>${end}`)).toEqual(
      row("Leave them", "A, B"),
    );
    const own =
      'The user answered: "Keep "old" ones?"="Mine" notes: none, "Which?"="A, B". Read the answers carefully — they';
    expect(answered(own)).toEqual(row("Mine", "A, B"));
    // A long result is cut in its middle.
    expect(answered(`${start}, "Which?"="A long ans\n…\nnd its end"${end}`)).toEqual(row("Leave them", "A long ans…"));
    // Dismissed, or in words MoonVane doesn't know: no row rather than a wrong one.
    expect(answered("The user did not answer.", "error")).toMatchObject({ kind: "text" });
    expect(answered('Answers: "Which?"="A')).toMatchObject({ kind: "text" });
  });

  it.each([
    ["of several lines", [said("One.\n\nTwo."), read("x"), said("Done.")]],
    ["that is long", [said("x".repeat(201)), read("x"), said("Done.")]],
    ["with only Claude's word on the work after it", [said("Done?"), call("r", REPORT_TOOL, {}), said("Told.")]],
    ["that leads up to a question", [said("Two ways to go."), call("q", "AskUserQuestion", {}), said("Done.")]],
    ["with no call right after it", [said("All good."), { type: "thinking", content: "Hm" } as const, said("Done.")]],
  ])("keeps an earlier text %s in the open", (_, parts) => {
    expect(keys([claude("a", parts)]).shown).toContain("text a:0");
  });

  it("keeps the answer in the open when Claude Code goes on by itself after it", () => {
    const resumed = claude("b", [read("x"), said("The build finished too.")]);
    expect(keys([claude("a", [said("All 212 tests pass.")]), resumed]).shown).toEqual(["text a:0", "text b:1"]);
  });

  it("keeps the session's notes between the texts", () => {
    const note: UIMessage = { id: "n", role: "system", parts: [said("Overloaded")] };
    expect(keys([claude("a", [said("Hi.")]), note]).shown).toEqual(["text a:0", "note n"]);
  });
});

describe("receiptGroups", () => {
  const groups = (calls: ToolCall[], status: (call: ToolCall) => ToolStatus) =>
    receiptGroups(calls, (c) => ({ status: status(c), word: "", lines: null }));
  const edit = (id: string, path: string) => call(id, "Edit", { file_path: path });
  const done = () => "done" as const;

  it("sorts calls into Changed, Ran, Asked and Read, in that order, and leaves empty groups out", () => {
    const agent = call("g", "Agent", { description: "Find every price" });
    const calls = [read("a"), agent, bash("npm test"), edit("e", "/w/src/vat.ts")];
    expect(groups(calls, done).map((g) => g.head)).toEqual([
      "Changed 1 file",
      "Ran 1 command",
      "Asked a subagent",
      "Read 1 file",
    ]);
    expect(groups([read("a")], done).map((g) => g.kind)).toEqual(["read"]);
  });

  it("has a row for each file once, with its folder only where two share a name", () => {
    const calls = [
      edit("1", "/w/a/index.ts"),
      edit("2", "/w/b/index.ts"),
      edit("3", "/w/a/vat.ts"),
      edit("4", "/w/a/vat.ts"),
    ];
    const [changed] = groups(calls, done);
    expect(changed?.head).toBe("Changed 3 files");
    expect(changed?.rows.map((r) => [r.label, r.path])).toEqual([
      ["a/index.ts", "/w/a/index.ts"],
      ["b/index.ts", "/w/b/index.ts"],
      ["vat.ts", "/w/a/vat.ts"],
    ]);
  });

  it("tells files apart by as many folders as it takes", () => {
    const calls = [edit("1", "/w/core/src/index.ts"), edit("2", "/w/dsl/src/index.ts")];
    expect(groups(calls, done)[0]?.rows.map((r) => r.label)).toEqual(["core/src/index.ts", "dsl/src/index.ts"]);
  });

  it("counts as changed only what an edit went through on", () => {
    const calls = [edit("1", "/w/vat.ts"), call("2", "Edit", {})];
    const head = (status: (c: ToolCall) => "done" | "error" | "running") => groups(calls, status)[0]?.head;
    expect(head((c) => (c.id === "1" ? "done" : "running"))).toBe("Changed 1 file");
    expect(head(() => "running")).toBe("Changing 2 files");
    expect(head(() => "error")).toBe("Changed nothing");
  });

  it("says an edit failed even when the next one of that file went well", () => {
    const calls = [edit("1", "/w/vat.ts"), edit("2", "/w/vat.ts")];
    const [changed] = groups(calls, (c) => (c.id === "1" ? "error" : "done"));
    expect(changed?.rows).toMatchObject([{ status: "done", failed: 1 }]);
  });

  it("names a surface by its title, once however often it was patched", () => {
    const calls = [
      surface("1", 'surface "cart" title="Cart, two ways" {}'),
      surface("2", 'patch "cart" {}', "surface_patch"),
      edit("3", "/w/vat.ts"),
    ];
    const [changed] = groups(calls, done);
    expect(changed?.head).toBe("Changed 1 file, 1 surface");
    expect(changed?.rows.map((r) => r.label)).toEqual(["Cart, two ways", "vat.ts"]);
  });

  it("shows six rows, always with the failed and the running ones, and counts the rest", () => {
    const calls = Array.from({ length: 10 }, (_, i) => bash(`c${i}`));
    const [ran] = groups(calls, (c) => (c.id === "c0" ? "error" : c.id === "c1" ? "running" : "done"));
    expect(ran?.head).toBe("Ran 9, running 1");
    expect(ran?.rows.map((r) => r.label)).toEqual(["c0", "c1", "c6", "c7", "c8", "c9"]);
    expect(ran?.more).toBe(4);
    const [failed] = groups(calls, () => "error");
    expect([failed?.rows.length, failed?.more]).toEqual([10, 0]);
  });

  it("puts tools it doesn't know under Ran, by short name", () => {
    const unknown = call("1", "mcp__tracker__create_issue", { title: "Fix VAT" });
    const [ran] = groups([unknown, bash("ls")], done);
    expect([ran?.head, ran?.rows[0]?.label]).toEqual(["Ran 2 tools", "create_issue"]);
  });

  it("counts what was read and searched, with the first names and a row for what failed", () => {
    const search = (id: string) => call(id, "Grep", { pattern: "round" });
    const calls = [...["a", "b", "c", "d", "e"].map(read), read("a"), search("s1"), search("s2")];
    const [group] = groups(calls, (c) => (c.id === "e" ? "error" : "done"));
    expect(group).toMatchObject({ head: "Read 4 files", aside: "2 searches", names: "a.ts, b.ts, c.ts and 1 more" });
    expect(group?.rows.map((r) => r.label)).toEqual(["e.ts"]);
    expect(groups([search("s1")], done)).toMatchObject([{ head: "Made 1 search", names: "round" }]);
  });

  it("adds up a file's lines over its edits, and all files' beside the head only when each is known", () => {
    const lines = new Map([
      ["1", { added: 2, removed: 1 }],
      ["2", { added: 5, removed: 0 }],
    ]);
    const outcome = (c: ToolCall) => ({ status: "done" as const, word: "", lines: lines.get(c.id) ?? null });
    const edits = [edit("1", "/w/vat.ts"), edit("2", "/w/vat.ts")];
    expect(receiptGroups(edits, outcome)[0]).toMatchObject({
      lines: { added: 7, removed: 1 },
      rows: [{ lines: { added: 7, removed: 1 } }],
    });
    const [some] = receiptGroups([...edits, edit("3", "/w/total.ts")], outcome);
    expect(some?.lines).toBeNull();
    expect(some?.rows.map((r) => r.lines)).toEqual([{ added: 7, removed: 1 }, null]);
  });
});

describe("outcomeOf", () => {
  const edited = (name: string, input: Record<string, unknown>, output = "") =>
    outcomeOf(call("e", name, { file_path: "/w/a.ts", ...input }), "done", output).lines;

  it("counts the lines an edit added and removed, not the ones it only names", () => {
    expect(edited("Edit", { old_string: "a\nb\nc", new_string: "a\nB\nB2\nc" })).toEqual({ added: 2, removed: 1 });
    const edits = [
      { old_string: "a", new_string: "a\nb" },
      { old_string: "c\nd\n", new_string: "" },
    ];
    expect(edited("MultiEdit", { edits })).toEqual({ added: 1, removed: 2 });
    expect(edited("Write", { content: "a\nb\n" }, "File created successfully at: /w/a.ts")).toEqual({
      added: 2,
      removed: 0,
    });
  });

  it("counts a piece inside a line as that line, and a blank line as one", () => {
    expect(edited("Edit", { old_string: ", extra", new_string: "" })).toEqual({ added: 1, removed: 1 });
    expect(edited("Edit", { old_string: "foo();", new_string: "foo();\n" })).toEqual({ added: 1, removed: 0 });
    expect(edited("Edit", { old_string: "", new_string: "a\nb\n" })).toEqual({ added: 2, removed: 0 });
  });

  it("has no count where the input doesn't say: a file written over, a replace-all, an edit that failed", () => {
    expect(edited("Write", { content: "a" }, "The file /w/a.ts has been updated successfully.")).toBeNull();
    expect(edited("Edit", { old_string: "a", new_string: "b", replace_all: true })).toBeNull();
    const failed = call("e", "Edit", { file_path: "/w/a.ts", old_string: "a", new_string: "b" });
    expect(outcomeOf(failed, "error", "String to replace not found").lines).toBeNull();
  });

  it("says how a command ended: its tests, else its exit code", () => {
    const ended = (command: string, status: "done" | "error", output: string) => {
      const { status: now, word } = outcomeOf(bash("b", command), status, output);
      return [now, word];
    };
    expect(ended("npm test", "done", "      Tests  212 passed (212)")).toEqual(["done", "212 passed"]);
    expect(ended("npm test", "error", "Exit code 1\n Tests  2 failed | 59 passed (61)")).toEqual(["error", "2 failed"]);
    expect(ended("npm test | tail -3", "done", " Tests  2 failed | 59 passed (61)")).toEqual(["error", "2 failed"]);
    expect(ended("npm run lint", "error", "Exit code 2\nbad")).toEqual(["error", "exit code 2"]);
    expect(ended("grep passed notes.md", "done", " Tests  212 passed (212)")).toEqual(["done", ""]);
  });
});

describe("a coordinator's start_sessions", () => {
  const start = (state: ToolCall["state"] = "input-complete"): ToolCall => ({
    ...call("s", "mcp__kladler_coordinator__start_sessions", { sessions: [{}, {}] }),
    state,
  });
  const line = "Two sessions, each in a worktree of its own. Nothing has started.";
  const turnOf = (...parts: MessagePart[]) => turnParts([claude("a", [said(line), ...parts])]);

  it("stands in the open: nothing while the card waits, then how many you started", () => {
    expect(turnOf(start())).toMatchObject({ steps: [], shown: [{ kind: "text" }] });
    expect(turnOf(start(), result("s", "complete")).shown[1]).toEqual({
      kind: "started",
      key: "a:1",
      sessions: 2,
      at: null,
      failed: false,
    });
    render(
      <ClaudeTurn
        messages={[claude("a", [start(), result("s", "complete")])]}
        results={new Map()}
        live={false}
        result={null}
      />,
    );
    expect(screen.getByText("You started").parentElement?.textContent).toContain("2 sessions");
  });

  it("is a step like any other when it was refused, with nothing said to have started", () => {
    const { steps, shown } = turnOf(start(), result("s", "error"));
    expect(steps).toMatchObject([{ kind: "call" }]);
    expect(shown.map((s) => s.kind)).toEqual(["text"]);
  });

  it("says what it does in words", () => {
    expect(nowDoing(start("input-streaming"))).toBe("Writing the briefs");
    expect(nowDoing(start())).toBe("Starting the sessions");
  });

  it("makes the line above it the turn's title, and no other tool's", () => {
    const title = (tool: ToolCall) => {
      const [turn] = groupTurns([you("u", "Do both"), claude("a", [said(line), tool])]);
      return turn && leadLine(turn);
    };
    expect(title(start())).toEqual({ key: "a:0", source: line });
    expect(title(call("q", ASK_USER, {}))).toEqual({ key: "a:0", source: line });
    expect(title(read("x"))).toBeNull();
  });
});

describe("a question of a coordinator's own", () => {
  const lead = "#4215 and #4220 would conflict. Which gives way?\n\nBoth keep working until you answer.";
  const answered = (content: string, state: "complete" | "error" = "complete"): MessagePart => ({
    ...{ type: "tool-result", toolCallId: "q", content },
    state,
  });
  const turnOf = (...rest: MessagePart[]) =>
    turnParts([claude("a", [said(lead), call("q", ASK_USER, { header: "Manifest" }), ...rest])]);

  it("is no step: what it wrote over it stays in the open, and then your answer does", () => {
    expect(turnOf()).toMatchObject({ steps: [], shown: [{ kind: "text", text: lead }] });
    const result = JSON.stringify({ answeredAt: 1, word: "0a1b2c3d", answer: 'The "upgrade" first' });
    expect(turnOf(answered(result)).shown.at(-1)).toMatchObject({ answers: ['The "upgrade" first'] });
  });

  it("is a step when it was refused, and no answer", () => {
    const { steps, shown } = turnOf(answered("You stopped the turn.", "error"));
    expect(steps).toMatchObject([{ kind: "call" }]);
    expect(shown.map((s) => s.kind)).toEqual(["text"]);
  });

  it("has its own words while it runs", () => {
    expect(nowDoing({ ...call("q", ASK_USER, {}), state: "input-streaming" })).toBe("Writing a question");
    expect(nowDoing(call("q", ASK_USER, {}))).toBe("Asking you");
  });
});

describe("nowDoing", () => {
  it("says that a session reports to its coordinator", () => {
    expect(nowDoing(call("r", REPORT_TOOL, {}))).toBe("Reporting to the coordinator");
  });

  it("says that a coordinator or its session reads the notes", () => {
    for (const server of ["moonvane-coordinator", "kladler-phase"])
      expect(nowDoing(call("r", `mcp__${server}__read_notes`, {}))).toBe("Reading the notes");
    expect(nowDoing(call("r", "mcp__tracker__read_notes", {}))).toBe("Running read_notes");
  });

  const called = (name: string, description: string): ToolCall => ({
    type: "tool-call",
    id: "c",
    name,
    arguments: "",
    input: { description },
    state: "input-complete",
  });

  it("takes a command's or an agent's own words, cut when long, and no other tool's", () => {
    expect(nowDoing(called("Bash", "Running the tests"))).toBe("Running the tests");
    expect(nowDoing(called("Agent", "Find every price"))).toBe("Find every price");
    expect(nowDoing(called("Bash", "x".repeat(200)))).toHaveLength(121);
    expect(nowDoing(called("mcp__tracker__create_issue", "A whole issue"))).toBe("Running create_issue");
  });
});

describe("groupTurns", () => {
  const ids = (messages: UIMessage[]) =>
    groupTurns(messages).map((t) => [t.user?.id ?? null, ...t.rest.map((m) => m.id)]);

  it("puts everything until the user's next message in one turn, a ! command in its own", () => {
    const output: UIMessage = { id: "out", role: "system", parts: [] };
    const all = [you("u1", "Go"), claude("a1", []), you("b", "! ls"), output, you("u2", "More"), claude("a2", [])];
    expect(ids(all)).toEqual([
      ["u1", "a1"],
      ["b", "out"],
      ["u2", "a2"],
    ]);
  });

  it("keeps a message sent into a running turn in that turn", () => {
    const steered = { ...you("s", "also this"), metadata: { [STEERED_FLAG]: true } };
    expect(ids([you("u1", "Go"), claude("a1", []), steered, claude("a2", [])])).toEqual([["u1", "a1", "s", "a2"]]);
  });

  it("keeps what stands before the first message of the user's", () => {
    expect(ids([claude("a0", []), you("u1", "Go"), claude("a1", [])])).toEqual([
      [null, "a0"],
      ["u1", "a1"],
    ]);
  });
});

describe("turnEnding", () => {
  const at = (day: number, h: number, m: number) => new Date(2026, 11, day, h, m).getTime();
  const now = at(21, 12, 0);
  const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  it("says how the turn ended, after how long and when", () => {
    const startedAt = at(21, 10, 5);
    const endedAt = at(21, 10, 19);
    const ending = (end: "done" | "stopped" | "error") => turnEnding({ startedAt, endedAt, end }, now);
    expect(ending("done")).toEqual({ end: "done", title: "Done in 14 min", detail: time(endedAt) });
    expect(ending("stopped")).toMatchObject({ title: "You stopped it", detail: `${time(endedAt)}, after 14 min` });
    expect(ending("error")).toMatchObject({ title: "Ended with an error", detail: `${time(endedAt)}, after 14 min` });
    expect(turnEnding({ startedAt }, now)).toBeNull();
    const cut = (by: "quit" | "crash") => turnEnding({ startedAt, endedAt, end: "stopped", cut: by }, now);
    expect(cut("quit")).toEqual({ end: "stopped", title: "Stopped", detail: "You quit MoonVane, 14 min in" });
    expect(cut("crash")).toMatchObject({ title: "Stopped", detail: "MoonVane ended without a quit, 14 min in" });
  });

  it("writes short and long turns, and the day when it wasn't today", () => {
    const ended = (endedAt: number, ms: number) => turnEnding({ startedAt: endedAt - ms, endedAt, end: "done" }, now);
    const yesterday = at(20, 17, 6);
    expect(ended(at(21, 9, 0), 40_000)?.title).toBe("Done in 40 s");
    expect(ended(at(21, 9, 0), 65 * 60_000)?.title).toBe("Done in 1 h 5 min");
    expect(ended(yesterday, 60_000)?.detail).toBe(`${time(yesterday)} yesterday`);
    expect(ended(at(3, 9, 0), 60_000)?.detail).toContain(
      new Date(2026, 11, 3).toLocaleDateString([], { day: "numeric", month: "short" }),
    );
  });
});

describe("turnResult", () => {
  const turn = (text: string, end: "done" | "stopped" | null = "done") => {
    const info = { startedAt: 1, ...(end ? { endedAt: 2, end } : {}) };
    const [t] = groupTurns([
      { ...you("u", "Fix it"), metadata: { [TURN_FLAG]: info } },
      claude("a", [said("Looking."), read("x"), said(text)]),
    ]);
    if (!t) throw new Error("no turn");
    return turnResult(t);
  };

  it("is the last reply when it opens with a short paragraph", () => {
    expect(turn("Fixed `round`.\n\nThe rest.")).toEqual({ key: "a:2", source: "Fixed `round`.\n\nThe rest." });
    expect(turn("x".repeat(100))?.key).toBe("a:2");
  });

  it.each([
    ["a long paragraph", `${"x".repeat(101)}\n\nMore.`],
    ["a heading", "# Fixed\n\nMore."],
    ["a list", "- Fixed\n- Tested"],
    ["a sentence that introduces what follows", "Here is what I changed:\n\n- One"],
  ])("is none when the reply opens with %s", (_, text) => {
    expect(turn(text)).toBeNull();
  });

  it("is none when the turn ended on a tool call, as at its turn limit", () => {
    const user = { ...you("u", "Fix it"), metadata: { [TURN_FLAG]: { startedAt: 1, endedAt: 2, end: "done" } } };
    const [t] = groupTurns([user, claude("a", [said("Let me look.")]), claude("b", [read("x")])]);
    expect(t && turnResult(t)).toBeNull();
  });

  it("is still the last reply when Claude reports or says it is done after it", () => {
    const after = [call("r", REPORT_TOOL, { done: "It" }), call("w", "mcp__kladler-phase__work_done", {})];
    const info = { startedAt: 1, endedAt: 2, end: "done" as const };
    const [t] = groupTurns([
      { ...you("u", "Fix it"), metadata: { [TURN_FLAG]: info } },
      claude("a", [said("Fixed.")]),
      claude("b", after),
    ]);
    expect(t && turnResult(t)).toEqual({ key: "a:0", source: "Fixed." });
  });

  it("is none while the turn runs, and when it was stopped", () => {
    expect(turn("Fixed.", null)).toBeNull();
    expect(turn("Fixed.", "stopped")).toBeNull();
  });
});

describe("ClaudeTurn", () => {
  it("tells a diff's added and removed lines apart", () => {
    const message = claude("m", [said("```diff\n@@ -1 +1 @@\n-old\n+new\n same\n```")]);
    const { container } = render(<ClaudeTurn messages={[message]} results={new Map()} live={false} result={null} />);
    const lines = [...container.querySelectorAll(".kd-code-diff")];
    expect(lines.map((l) => [l.getAttribute("data-kind"), l.textContent])).toEqual([
      ["hunk", "@@ -1 +1 @@\n"],
      ["del", "-old\n"],
      ["add", "+new\n"],
      [null, " same\n"],
    ]);
  });

  it("says what you answered between Claude's words", () => {
    const ask = call("q", "AskUserQuestion", { questions: [{ question: "Which?" }] });
    const content =
      'Your questions have been answered: "Which?"="This". You can now continue with these answers in mind.';
    const result: MessagePart = { type: "tool-result", toolCallId: "q", content, state: "complete" };
    const message = claude("m", [said("One thing."), ask, result, said("Thanks.")]);
    const { container } = render(<ClaudeTurn messages={[message]} results={new Map()} live={false} result={null} />);
    expect(container.textContent).toContain("One thing.✓You answered ThisThanks.");
  });

  const turnOf = (message: UIMessage, results: ToolResults, live = false) =>
    render(<ClaudeTurn messages={[message]} results={results} live={live} result={null} />).container;
  const rowsOf = (container: HTMLElement) =>
    [...container.querySelectorAll(".kd-receipt-row")].map((r) => r.textContent);

  const reported = (id: string, input: object, state: "complete" | "error" = "complete") =>
    [call(id, REPORT_TOOL, { ...input }), result(id, state)] as const;
  const report = { done: "src/**/*.ts,\nlib/**", left: "", learned: "The version is `pinned`." };

  it("ends the answer with what it reported to the coordinator, and has no row or step for it nor for work_done", () => {
    const parts = [
      bash("npm test"),
      result("npm test", "complete"),
      ...reported("r", report),
      call("w", "mcp__kladler-phase__work_done", {}),
      result("w", "complete"),
      said("It is in.\n\nThe rest."),
    ];
    const container = turnOf(claude("m", parts), toolResults([claude("m", parts)]));
    expect(rowsOf(container)).toEqual(["✓npm testdone"]);
    expect(screen.getByRole("button", { name: "Show the step" })).toBeTruthy();
    expect([...container.querySelectorAll(".kd-read")].map((r) => r.textContent)).toEqual([
      "It is in.The rest.",
      "Report to the coordinator. Done: src/**/*.ts, lib/**. Left: nothing. Learned: The version is pinned.",
    ]);
    expect(container.querySelector(".kd-report code")?.textContent).toBe("pinned");
    expect(container.querySelector(".kd-report strong")?.textContent).toBe("Report to the coordinator.");
  });

  it("shows a report only once it went, and one that was refused as a failed call", () => {
    const [asked] = reported("r", report);
    const waiting = turnOf(claude("m", [asked]), new Map(), true);
    expect([waiting.querySelector(".kd-report"), rowsOf(waiting)]).toEqual([null, []]);
    cleanup();
    const parts = [...reported("r", { ...report, done: "" }, "error")];
    const refused = turnOf(claude("m", parts), toolResults([claude("m", parts)]));
    expect(refused.querySelector(".kd-report")).toBeNull();
    expect(rowsOf(refused)).toEqual(["✗reportfailed"]);
  });

  it("leaves out the paragraph the result line shows", () => {
    const message = claude("m", [said("Fixed it.\n\nThe rest.")]);
    const { container } = render(<ClaudeTurn messages={[message]} results={new Map()} live={false} result="m:0" />);
    expect(container.querySelector(".kd-md")?.innerHTML).toBe("<p>The rest.</p>");
  });

  it("keeps a code block's Wrap when the turn ends and the result line takes the first paragraph", () => {
    const message = claude("m", [said("Fixed it.\n\n```ts\nconst a = 1;\n```")]);
    const shared = { messages: [message], results: new Map(), live: false };
    const { rerender } = render(<ClaudeTurn {...shared} result={null} />);
    fireEvent.click(screen.getByRole("button", { name: /Wrap/ }));
    rerender(<ClaudeTurn {...shared} result="m:0" />);
    expect(screen.queryByText("Fixed it.")).toBeNull();
    expect(screen.getByRole("button", { name: /Wrap/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says in words which commands failed, still run or were stopped", () => {
    const message = claude("m", [bash("a"), bash("b"), bash("c")]);
    const results = toolResults([claude("r", [result("a", "error"), result("b", "complete")])]);
    expect(rowsOf(turnOf(message, results, true))).toEqual(["✗afailed", "✓bdone", "crunning"]);
    cleanup();
    expect(rowsOf(turnOf(message, results))[2]).toBe("cstopped");
  });

  it("shows a file's lines and a test run's count in the receipt and beside the step", () => {
    const edit = call("e", "Edit", { file_path: "/w/vat.ts", old_string: "a", new_string: "b\nc" });
    const printed: MessagePart = {
      ...result("npm test", "complete"),
      content: " Tests  212 passed (212)",
    } as MessagePart;
    const message = claude("m", [edit, result("e", "complete"), bash("npm test"), printed]);
    const container = turnOf(message, toolResults([message]));
    expect(rowsOf(container)).toEqual(["vat.ts+2−1done", "✓npm test212 passed"]);
    fireEvent.click(screen.getByRole("button", { name: "All 2 steps, in order" }));
    expect([...container.querySelectorAll(".kd-step")].map((s) => s.textContent)).toEqual([
      "✓Edited/w/vat.ts+2−1done",
      "✓Rannpm test212 passed",
    ]);
  });

  it("says a call the run ended on was stopped, though the adapter answers for it", () => {
    const edit = call("e", "Edit", { file_path: "/w/vat.ts", old_string: "a", new_string: "b" });
    const made: MessagePart = {
      type: "tool-result",
      toolCallId: "e",
      content: '{"status":"interrupted"}',
      state: "complete",
    };
    const message = claude("m", [edit, made]);
    expect(rowsOf(turnOf(message, toolResults([message])))).toEqual(["vat.tsstopped"]);
    expect(screen.getByText("Changed nothing")).toBeTruthy();
  });

  it("opens every step in order, and folds it again", () => {
    const thinking: MessagePart = { type: "thinking", content: "Weighing it" };
    const message = claude("m", [thinking, said("I'll check."), read("a"), bash("npm test"), said("Done.")]);
    const container = turnOf(
      message,
      toolResults([claude("r", [result("a", "complete"), result("npm test", "error")])]),
    );
    expect(screen.queryByText("Weighing it")).toBeNull();
    expect(screen.queryByText("I'll check.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All 4 steps, in order" }));
    expect([...container.querySelectorAll(".kd-step")].map((s) => s.textContent)).toEqual([
      "ThoughtWeighing it",
      "SaidI'll check.",
      "✓Readsrc/a.tsdone",
      "✗Rannpm testfailed",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Fold the 4 steps" }));
    expect(container.querySelector(".kd-step")).toBeNull();
  });

  it("opens the steps from a group's rest", () => {
    turnOf(
      claude(
        "m",
        Array.from({ length: 8 }, (_, i) => bash(`c${i}`)),
      ),
      new Map(),
    );
    fireEvent.click(screen.getByRole("button", { name: "2 more" }));
    expect(screen.getByRole("button", { name: "Fold the 8 steps" })).toBeTruthy();
  });

  it("opens a changed file, and says under its group why it couldn't", async () => {
    const open = vi.fn(() => Promise.reject(new Error("it isn't a file")));
    const message = claude("m", [call("e", "Edit", { file_path: "/w/src/vat.ts" })]);
    render(
      <FileLinkContext.Provider value={open}>
        <ClaudeTurn messages={[message]} results={new Map()} live={false} result={null} />
      </FileLinkContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open /w/src/vat.ts in Antigravity" }));
    expect(open).toHaveBeenCalledWith("/w/src/vat.ts", null);
    expect((await screen.findByRole("alert")).textContent).toContain("it isn't a file");
  });

  it("gives the final reply a Preview of its Markdown", async () => {
    const message = claude("m", [said("Not yet"), said("# Done")]);
    render(<ClaudeTurn messages={[message]} results={new Map()} live={false} result={null} />);
    expect(screen.getAllByRole("button", { name: "Preview" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const dialog = await screen.findByRole("dialog", { name: "File preview" });
    expect(dialog.querySelector("h1")?.textContent).toBe("Done");
  });
});
