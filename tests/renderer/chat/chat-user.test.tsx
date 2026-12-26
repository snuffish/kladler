// @vitest-environment jsdom
import { BASH_FLAG, type BashResult, NOTICE_FLAG, SAID_FLAG } from "@moonvane/core/protocol";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { splitFences } from "../../../src/renderer/chat/fences.js";
import { FileLinkContext } from "../../../src/renderer/chat/Markdown.js";
import { SessionNote, SurfaceTitles, surfaceTitles, UserMessage } from "../../../src/renderer/chat/UserMessage.js";
import { clockTime } from "../../../src/renderer/clock.js";
import { questionText } from "../../../src/renderer/review/question.js";
import { NOTES } from "../../../src/shared/copied.js";
import { taskPart } from "../../../src/shared/home-task.js";

afterEach(cleanup);

const you = (parts: MessagePart[]): UIMessage => ({ id: "u", role: "user", parts });
const note = (metadata: Record<string, unknown>, content = ""): UIMessage => ({
  id: "n",
  role: "system",
  parts: [{ type: "text", content }],
  metadata,
});
const bash = (result: Partial<BashResult>) =>
  note({ [BASH_FLAG]: { command: "ls", output: "", exitCode: 0, timedOut: false, ...result } });

describe("splitFences", () => {
  it("splits text and ``` blocks, dropping the fence lines", () => {
    expect(splitFences("Look:\n```ts\nconst a = 1;\n```\nThanks")).toEqual([
      { kind: "text", text: "Look:" },
      { kind: "code", lang: "ts", code: "const a = 1;" },
      { kind: "text", text: "Thanks" },
    ]);
  });

  it("closes only on a bare fence at least as long, and runs an open block to the end", () => {
    expect(splitFences("````md\n```js\nx\n```\n````")).toEqual([{ kind: "code", lang: "md", code: "```js\nx\n```" }]);
    expect(splitFences("```\nstill open")).toEqual([{ kind: "code", lang: null, code: "still open" }]);
  });
});

describe("UserMessage", () => {
  it("keeps the user's text as typed, with no Markdown", () => {
    const { container } = render(<UserMessage message={you([{ type: "text", content: "**not bold** <b>x</b>" }])} />);
    expect(container.querySelector("strong, b")).toBeNull();
    expect(container.querySelector(".kd-said")?.textContent).toBe("**not bold** <b>x</b>");
  });

  it("puts your task on top where a cloud session was brought home, and what else it was told behind a button", () => {
    const task = "Add a CSV export.\n\nFollow the PDF export.";
    const content = `I brought it home.\n\n${taskPart(task)}\n\nIt pushed:\n\n- 3f9c2a1 Add the writer\n\n\`\`\`sh\nnpm test\n\`\`\``;
    const { container } = render(<UserMessage message={you([{ type: "text", content }])} />);
    expect(screen.getByRole("heading").textContent).toBe("You · on claude.ai");
    expect(container.querySelector(".kd-said")?.textContent).toContain("Add a CSV export.");
    expect(screen.getByRole("button", { name: "1 more paragraph" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "What else this session was told" }));
    expect(container.querySelector(".kd-said-told > span")?.textContent?.trim()).toBe(
      "I brought it home.\n\nIt pushed:\n\n- 3f9c2a1 Add the writer",
    );
    expect(container.textContent).not.toContain("<task>");
    expect(screen.getByRole("region", { name: "sh, 1 line" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide what else it was told" }));
    expect(screen.getByRole("button", { name: "What else this session was told" })).toBeTruthy();
  });

  it("shows their ``` blocks in the code view, with Copy and Open", () => {
    render(<UserMessage message={you([{ type: "text", content: "Fix:\n```ts\nlet a;\n```" }])} />);
    fireEvent.click(screen.getByRole("button", { name: "1 more paragraph" }));
    const code = within(screen.getByRole("region", { name: "ts, 1 line" }));
    expect(code.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(code.getByRole("button", { name: /^Open/ })).toBeTruthy();
  });

  it("shows a question about lines under a link to them, and their code behind a button", () => {
    const opened = vi.fn();
    const about = { path: "src/cart/vat.ts", line: 25, end: 26, removed: false };
    const content = questionText("Why round down?", about, ["const out = 1;", "const left = 2;"]);
    const { container } = render(
      <FileLinkContext.Provider value={opened}>
        <UserMessage message={you([{ type: "text", content }])} />
      </FileLinkContext.Provider>,
    );
    expect(container.querySelector(".kd-said")?.textContent).toBe("Why round down?");
    expect(container.textContent).not.toContain("which read");
    fireEvent.click(screen.getByRole("button", { name: /vat\.ts line 25/ }));
    expect(opened).toHaveBeenCalledWith("src/cart/vat.ts", 25);
    expect(screen.queryByRole("region")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the 2 lines" }));
    expect(screen.getByRole("region", { name: "ts, 2 lines" }).textContent).toContain("const left = 2;");
    fireEvent.click(screen.getByRole("button", { name: "Hide the lines" }));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("only names removed lines a question is about, which the files no longer have", () => {
    const content = questionText("Why did it go?", { path: "vat.ts", line: 3, removed: true }, ["const x = 1;"]);
    render(<UserMessage message={you([{ type: "text", content }])} />);
    expect(screen.getByText("vat.ts:3, removed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /vat\.ts/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Show the line" })).toBeTruthy();
  });

  it("shows the notes attached to their words, each with what it is about, and folds to their words", () => {
    const content = `Two things.\n\nBefore you merge.\n\n${NOTES}\n\n> It reads\n> those lines.\n\nShow me.\n\nThen go on.\n\n> Stripe\n\n>50 files`;
    const { container } = render(<UserMessage message={you([{ type: "text", content }])} />);
    expect(container.querySelector(".kd-said")?.textContent).toBe("Two things.");
    const notes = within(screen.getByRole("list", { name: "Notes" })).getAllByRole("listitem");
    const parts = notes.map((n) =>
      [".kd-note-n", ".kd-note-quote", ".kd-note-text"].map((c) => n.querySelector(c)?.textContent),
    );
    expect(parts).toEqual([
      ["1", "It reads\nthose lines.", "Show me.\n\nThen go on."],
      ["2", "Stripe", ">50 files"],
    ]);
    expect(container.querySelectorAll(".kd-note [data-folded]")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "1 more paragraph" }));
    expect(container.querySelector(".kd-said")?.textContent).toBe("Two things.\n\nBefore you merge.");
    expect(container.querySelector("[data-folded]")).toBeNull();
  });

  it("keeps a quote they typed as typed, and shows a message of notes alone without empty words", () => {
    const typed = render(<UserMessage message={you([{ type: "text", content: "> a\n\nb" }])} />);
    expect(typed.container.querySelector(".kd-said")?.textContent).toBe("> a");
    expect(screen.queryByRole("list", { name: "Notes" })).toBeNull();
    typed.unmount();
    const { container } = render(<UserMessage message={you([{ type: "text", content: `${NOTES}\n\n> a\n\nb` }])} />);
    expect(screen.getByRole("list", { name: "Notes" })).toBeTruthy();
    expect(container.querySelector(".kd-said")).toBeNull();
  });

  it("has Rewind to here, where it can, and Copy as buttons the keyboard reaches", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const message = you([{ type: "text", content: "Fix it" }]);
    const onRewind = vi.fn();
    const { rerender } = render(<UserMessage message={message} onRewind={onRewind} />);
    const rewind = screen.getByRole("button", { name: "Rewind to here" });
    rewind.focus();
    expect(document.activeElement).toBe(rewind);
    fireEvent.click(rewind);
    expect(onRewind).toHaveBeenCalledExactlyOnceWith(message);
    const copy = screen.getByRole("button", { name: "Copy" });
    copy.focus();
    expect(document.activeElement).toBe(copy);
    fireEvent.click(copy);
    expect(writeText).toHaveBeenCalledExactlyOnceWith("Fix it");
    expect((await screen.findByRole("status")).textContent).toBe("Copied your message");
    rerender(<UserMessage message={message} />);
    expect(screen.queryByRole("button", { name: "Rewind to here" })).toBeNull();
    vi.unstubAllGlobals();
  });

  it("offers no Copy on a message that is only a picture", () => {
    const image: MessagePart = { type: "image", source: { type: "data", mimeType: "image/png", value: "AAAA" } };
    render(<UserMessage message={you([image])} />);
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });

  it("marks a ! command", () => {
    const { container } = render(<UserMessage message={you([{ type: "text", content: "! ls" }])} />);
    expect(container.querySelector("[data-command]")).not.toBeNull();
  });

  it("opens a pasted image full size and closes it again", async () => {
    const image: MessagePart = { type: "image", source: { type: "data", mimeType: "image/png", value: "AAAA" } };
    render(<UserMessage message={you([image, { type: "text", content: "This one" }])} />);
    const thumb = screen.getByRole("button", { name: "View Image 1" });
    expect(screen.getByText("This one").compareDocumentPosition(thumb)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(thumb);
    const viewer = await screen.findByRole("dialog", { name: "Image 1" });
    expect(viewer.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("a message that isn't yours", () => {
  const from = (content: string): UIMessage => ({
    ...you([{ type: "text", content }]),
    metadata: { [SAID_FLAG]: { who: "coordinator", label: "brief" } },
  });

  it("shows its words as written, though they look like a command or a reply from a surface", () => {
    const { container, rerender } = render(<UserMessage message={from("! ls")} />);
    expect(container.querySelector(".kd-said")?.textContent).toBe("! ls");
    expect(container.querySelector("[data-command]")).toBeNull();
    rerender(<UserMessage message={from('reply "receipt" { note "Ship it" }')} />);
    expect(container.querySelector(".kd-said")?.textContent).toBe('reply "receipt" { note "Ship it" }');
    expect(screen.queryByRole("button", { name: "Details" })).toBeNull();
  });

  it("ends with your word when a coordinator sent it under one, also while its own words are folded", () => {
    const by = { who: "coordinator", label: "decided without you", word: "#42 goes first if two collide" };
    const message = { ...from("Build on #42's branch.\n\nIt goes first."), metadata: { [SAID_FLAG]: by } };
    const { container, rerender } = render(<UserMessage message={message} />);
    expect(screen.getByRole("heading").textContent).toBe("Coordinator · decided without you");
    expect(screen.getByRole("button", { name: "1 more paragraph" })).toBeTruthy();
    expect(container.querySelector(".kd-said-word")?.textContent).toBe("Your word: “#42 goes first if two collide”");
    rerender(<UserMessage message={from("Fix it")} />);
    expect(container.querySelector(".kd-said-word")).toBeNull();
  });

  it("says when you gave the answer that a coordinator sent it under, and quotes no word", () => {
    const at = new Date().setHours(13, 22, 0, 0);
    const by = { who: "coordinator", label: "your answer", answered: at };
    const { container } = render(<UserMessage message={{ ...from("Rebase."), metadata: { [SAID_FLAG]: by } }} />);
    expect(screen.getByRole("heading").textContent).toBe(`Coordinator · your answer at ${clockTime(at, Date.now())}`);
    expect(container.querySelector(".kd-said-word")).toBeNull();
  });

  it.each([
    ["Go on after a restart", "go on after a restart"],
    ["A lockfile is fine", "a lockfile is fine"],
    ["I want tests first", "I want tests first"],
    ["API changes wait", "API changes wait"],
    ["#42 goes first", "#42 goes first"],
  ])("ends with the standing rule %s, as part of a sentence", (word, said) => {
    const by = { who: "coordinator", label: "decided without you", word, rule: true };
    const { container } = render(<UserMessage message={{ ...from("Go on."), metadata: { [SAID_FLAG]: by } }} />);
    expect(container.querySelector(".kd-said-word")?.textContent).toBe(`Standing rule: ${said}`);
  });

  it("copies the message, not yours", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn(() => Promise.resolve()) } });
    render(<UserMessage message={from("Fix it")} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(screen.getByText("Copied the message")).toBeTruthy());
  });
});

describe("a reply from a surface", () => {
  let opens = 0;
  const open = (title: string, state: "complete" | "error" = "complete"): UIMessage => {
    const id = `open-${++opens}`;
    const dsl = `surface "receipt" title="${title}" {}`;
    return {
      id,
      role: "assistant",
      parts: [
        {
          type: "tool-call",
          id,
          name: "mcp__moonvane__surface_open",
          arguments: JSON.stringify({ dsl }),
          state: "input-complete",
        },
        { type: "tool-result", toolCallId: id, content: "", state },
      ],
    };
  };
  const reply = (content: string, after: UIMessage[] = []) => {
    const message = you([{ type: "text", content }]);
    const messages = [open("Receipt, before and after"), open("Broken", "error"), message, ...after];
    return (
      <SurfaceTitles.Provider value={surfaceTitles(messages)}>
        <UserMessage message={message} />
      </SurfaceTitles.Provider>
    );
  };

  it("keeps the title its surface had when you replied", () => {
    render(reply('reply "receipt" { note "Ship it" }', [open("Cache strategy")]));
    expect(screen.getByText("Your note on Receipt, before and after")).toBeTruthy();
  });

  it("says what you wrote and on which surface, with all Claude got behind Details", () => {
    const raw = 'reply "receipt" {\n  note "After is right. Ship it."\n}';
    render(reply(raw));
    expect(screen.getByText("Your note on Receipt, before and after")).toBeTruthy();
    expect(screen.getByText("After is right. Ship it.")).toBeTruthy();
    const details = screen.getByRole("button", { name: "Details" });
    expect(document.body.textContent).not.toContain(raw);
    fireEvent.click(details);
    expect(document.body.textContent).toContain(raw);
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    expect(document.body.textContent).not.toContain(raw);
  });

  it.each([
    ['reply "opt" {\n  pick "bucket"\n  note "Use 60 rpm"\n}', "Your pick on opt", "bucket\nUse 60 rpm"],
    ['surface-event "ci" { action "rerun-failed" ui={"q":"auth"} }', "Your action on ci", "rerun-failed"],
    ['reply "opt" {\n  pin @f "Tighter" x=10 y=20\n  note "Bolder"\n}', "Your reply on opt", "1 pin\nBolder"],
  ])("names a surface it knows no title for by its id: %s", (raw, on, words) => {
    const { container } = render(reply(raw));
    expect(screen.getByText(on)).toBeTruthy();
    expect(container.querySelector(".kd-said")?.textContent).toBe(words);
  });
});

describe("SessionNote", () => {
  it("shows a command's output, and says when there was none", () => {
    const { container, rerender } = render(<SessionNote message={bash({ output: "a.txt" })} />);
    expect(container.textContent).toBe("a.txt");
    expect(container.querySelector("[data-failed]")).toBeNull();
    rerender(<SessionNote message={bash({})} />);
    expect(container.textContent).toBe("(no output)");
  });

  it("says why a command failed", () => {
    const cases: [Partial<BashResult>, string][] = [
      [{ exitCode: 2 }, "✗ exit code 2"],
      [{ exitCode: null }, "did not run to the end"],
      [{ exitCode: null, timedOut: true }, "stopped after 2 minutes"],
    ];
    for (const [result, problem] of cases) {
      const { container, unmount } = render(<SessionNote message={bash(result)} />);
      expect(container.querySelector("[data-failed]")?.textContent).toContain(problem);
      unmount();
    }
  });

  it("shows a notice, and nothing for other session messages", () => {
    const { container, rerender } = render(<SessionNote message={note({ [NOTICE_FLAG]: true }, "Stopped.")} />);
    expect(container.textContent).toBe("Stopped.");
    rerender(<SessionNote message={note({}, "internal")} />);
    expect(container.textContent).toBe("");
  });
});
