// @vitest-environment jsdom
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ChatLog } from "../../../src/renderer/chat/ChatLog.js";
import { FindInPage } from "../../../src/renderer/find/FindInPage.js";
import { Finding } from "../../../src/renderer/find/unfold.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { withHighlights } from "../../helpers/highlights.js";
import "../../helpers/setup-ui-sdk.js";

/** A pane as a session's is: what it shows, a message box and the find box. */
function Pane({ quiet = false, children }: { quiet?: boolean; children: ReactNode }) {
  const pane = useRef<HTMLDivElement>(null);
  const [finding, setFinding] = useState(false);
  return (
    <div data-quiet={quiet || undefined}>
      <div ref={pane}>
        <Finding.Provider value={finding}>{children}</Finding.Provider>
        <textarea aria-label={quiet ? "Quiet message" : "Message"} />
        <FindInPage pane={pane} open={finding} onOpen={setFinding} />
      </div>
    </div>
  );
}

const said = (content: string): MessagePart => ({ type: "text", content });
const you = (id: string, text: string): UIMessage => ({ id, role: "user", parts: [said(text)] });
const claude = (id: string, ...parts: MessagePart[]): UIMessage => ({ id, role: "assistant", parts });
const read: MessagePart = {
  ...{ type: "tool-call", id: "r", name: "Read", state: "input-complete" },
  ...{ arguments: '{"file_path":"src/pallet.ts"}', input: { file_path: "src/pallet.ts" } },
};
const thought: MessagePart = { type: "thinking", content: "The pallet label comes first" };
const chat = (messages: UIMessage[]) => (
  <ChatLog
    {...{ messages, busy: false, working: false, sent: 0, waiting: null, cards: null }}
    {...{ onStop: () => undefined, onMissed: () => undefined, onRewind: undefined }}
  />
);

const pressFind = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "f", ctrlKey: true });
const box = () => screen.queryByRole<HTMLInputElement>("textbox", { name: "Find" });
/** Finding a word goes there in a task of its own. */
async function find(text: string) {
  pressFind();
  const field = box();
  if (!field) throw new Error("No find box");
  await act(async () => fireEvent.change(field, { target: { value: text } }));
  return field;
}
const next = (field: HTMLElement, shiftKey = false) =>
  act(async () => fireEvent.keyDown(field, { key: "Enter", shiftKey }));
const count = () => document.querySelector(".kd-find-count")?.textContent;
const now = () => [...((CSS.highlights.get("kd-found-now") as Iterable<StaticRange> | undefined) ?? [])];

beforeEach(withHighlights);
afterEach(cleanup);

describe("⌘F in a session", () => {
  const messages = [
    you("u1", "Which pallet is first?\n\nThe second pallet is late."),
    claude("a1", thought, read, said("Pallet 7 goes first.\n\nIt holds the soft fruit.")),
    you("u2", "And the crates?"),
    claude("a2", said("The crates follow the pallet.")),
  ];

  it("opens on a changed key alone", () => {
    bindKeys({ "window.find": "Mod+Alt+U" });
    render(<Pane>{chat(messages)}</Pane>);
    pressFind();
    expect(box()).toBeNull();
    fireEvent.keyDown(document.body, { key: "u", code: "KeyU", ctrlKey: true, altKey: true });
    expect(box()).not.toBeNull();
  });

  it("counts what stands in a folded turn, and opens the turn and the step a match is in", async () => {
    render(<Pane>{chat(messages)}</Pane>);
    expect(screen.queryByText("The pallet label comes first")).toBeNull();
    const field = await find("pallet label");
    expect(count()).toBe("1 of 1");
    expect(now()[0]?.startContainer.parentElement?.closest("[hidden]")).toBeNull();
    fireEvent.keyDown(field, { key: "Escape" });
    // Opened, so it stands there without find.
    expect(screen.getByText("The pallet label comes first")).toBeTruthy();
  });

  it("counts a folded turn's words once, though its row says some of them too", async () => {
    render(<Pane>{chat(messages)}</Pane>);
    await find("goes first");
    expect(count()).toBe("1 of 1");
  });

  it("opens the rest of a message of yours", async () => {
    render(<Pane>{chat(messages.slice(0, 2))}</Pane>);
    expect(screen.queryByText(/is late/)).toBeNull();
    await find("is late");
    expect(count()).toBe("1 of 1");
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
  });

  it("goes on through them in reading order, and round the ends", async () => {
    render(<Pane>{chat(messages)}</Pane>);
    const field = await find("crates");
    const all = [now()[0]?.startContainer.textContent];
    await next(field);
    all.push(now()[0]?.startContainer.textContent);
    await next(field);
    expect(all).toEqual(["And the crates?", "The crates follow the pallet."]);
    expect(count()).toBe("1 of 2");
    await next(field, true);
    expect(count()).toBe("2 of 2");
  });

  it("goes back to the message box it was pressed in, with its text", async () => {
    render(<Pane>{chat(messages)}</Pane>);
    const message = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message" });
    fireEvent.change(message, { target: { value: "half a pallet" } });
    message.focus();
    const field = await find("half a pallet");
    expect(count()).toBe("No matches");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(message);
    expect(message.value).toBe("half a pallet");
  });

  it("finds what Claude goes on to say, and stays at its match", async () => {
    const { rerender } = render(<Pane>{chat(messages)}</Pane>);
    await find("follow the pallet");
    expect(count()).toBe("1 of 1");
    const more = [
      ...messages.slice(0, 3),
      claude("a2", said("They wait.\n\nThe crates follow the pallet. Follow the pallet.")),
    ];
    rerender(<Pane>{chat(more)}</Pane>);
    await waitFor(() => expect(count()).toBe("1 of 2"));
  });

  it("stays at the match it is at while Claude writes on in the same paragraph", async () => {
    const words = "A pallet, a pallet and a pallet";
    const { rerender } = render(<Pane>{chat([you("u1", "Go"), claude("a1", said(`Yes.\n\n${words}`))])}</Pane>);
    const field = await find("pallet");
    await next(field);
    await next(field);
    expect(count()).toBe("3 of 3");
    rerender(<Pane>{chat([you("u1", "Go"), claude("a1", said(`Yes.\n\n${words}, and one more pallet`))])}</Pane>);
    await waitFor(() => expect(count()).toBe("3 of 4"));
    await next(field);
    expect(count()).toBe("4 of 4");
  });

  it("doesn't open in a session that isn't ready", () => {
    render(
      <div inert>
        <Pane>{chat(messages)}</Pane>
      </div>,
    );
    pressFind();
    expect(box()).toBeNull();
  });

  it("searches only the pane you are in", async () => {
    render(
      <>
        <Pane quiet>{chat(messages)}</Pane>
        <Pane>
          <p>One pallet</p>
        </Pane>
      </>,
    );
    await find("pallet");
    expect(screen.getAllByRole("textbox", { name: "Find" })).toHaveLength(1);
    expect(count()).toBe("1 of 1");
  });
});

describe("⌘F in a page's text", () => {
  it("finds words that change type midway and over a line break, but not over two blocks", async () => {
    render(
      <Pane>
        <p>
          Run <code>npm</code> test{"\n  "}now
        </p>
        <p>then</p>
      </Pane>,
    );
    const field = await find("run npm test now");
    expect(count()).toBe("1 of 1");
    await act(async () => fireEvent.change(field, { target: { value: "nowthen" } }));
    expect(count()).toBe("No matches");
  });

  it("leaves out what isn't its text: buttons, and what is hidden", async () => {
    render(
      <Pane>
        <button type="button" className="kd-button">
          Copy
        </button>
        <p hidden>copy</p>
        <p>A copy</p>
      </Pane>,
    );
    await find("copy");
    expect(count()).toBe("1 of 1");
  });

  it("says what it can't read", async () => {
    render(
      <Pane>
        <iframe title="A drawing" />
        <div role="tablist">
          <button type="button" role="tab" aria-selected="true">
            One
          </button>
          <button type="button" role="tab" aria-selected="false">
            Two
          </button>
        </div>
      </Pane>,
    );
    await find("pallet");
    expect(screen.getByText("Drawings with code and tabs that aren't open aren't searched.")).toBeTruthy();
  });

  it("opens the details a match is in", async () => {
    render(
      <Pane>
        <details>
          <summary>More</summary>
          <p>The pallet</p>
        </details>
      </Pane>,
    );
    await find("pallet");
    expect(document.querySelector("details")?.open).toBe(true);
  });

  it("doesn't run over a line break in text that keeps its lines", async () => {
    render(
      <Pane>
        <pre style={{ whiteSpace: "pre" }}>{"one pallet\nleaves  now"}</pre>
      </Pane>,
    );
    const field = await find("pallet leaves");
    expect(count()).toBe("No matches");
    await act(async () => fireEvent.change(field, { target: { value: "leaves now" } }));
    expect(count()).toBe("1 of 1");
  });

  it("finds in a diff's lines that aren't drawn yet, and stays at the match once they are", async () => {
    const diff = (drawn: boolean) => (
      <Pane>
        <p>pallet</p>
        {drawn ? (
          <code>pallet</code>
        ) : (
          <div className="kd-review-rows-later" aria-hidden="true" style={{ visibility: "hidden" }}>
            <code>pallet</code>
          </div>
        )}
        <p>pallet</p>
      </Pane>
    );
    const { rerender } = render(diff(false));
    const field = await find("pallet");
    await next(field);
    expect(count()).toBe("2 of 3");
    rerender(diff(true));
    await waitFor(() => expect(now()[0]?.startContainer.parentElement?.tagName).toBe("CODE"));
    expect(count()).toBe("2 of 3");
  });

  it("stays at its match when one goes and another comes", async () => {
    const list = (words: string[]) => (
      <Pane>
        {words.map((w) => (
          <p key={w}>{w}</p>
        ))}
      </Pane>
    );
    const { rerender } = render(list(["pallet 1", "pallet 2", "pallet 3"]));
    await next(await find("pallet"));
    rerender(list(["pallet 2", "pallet 3", "pallet 4"]));
    await waitFor(() => expect(count()).toBe("1 of 3"));
    expect(now()[0]?.startContainer.textContent).toBe("pallet 2");
  });

  it("gives the focus back to what had it, also outside the pane", async () => {
    render(
      <div>
        <Pane>
          <p>pallet</p>
        </Pane>
        <button type="button">Outside</button>
      </div>,
    );
    const outside = screen.getByRole("button", { name: "Outside" });
    outside.focus();
    fireEvent.keyDown(await find("pallet"), { key: "Escape" });
    expect(document.activeElement).toBe(outside);
  });
});
