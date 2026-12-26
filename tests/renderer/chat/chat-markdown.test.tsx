// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { CommentMarkdown, ReplyMarkdown } from "../../../src/renderer/chat/Markdown.js";
import { commentPreview } from "../../../src/renderer/chat/markdown-profiles.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubClipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
}

describe("ReplyMarkdown", () => {
  it("keeps raw HTML as text", () => {
    const { container } = render(<ReplyMarkdown source={'Hi <img src="x" onerror="alert(1)"> there'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain('<img src="x"');
  });

  it("drops javascript: links and opens the rest outside the app", () => {
    render(<ReplyMarkdown source="[bad](javascript:alert(1)) [good](https://example.com)" />);
    const good = screen.getByRole("link", { name: "good" });
    expect(good.getAttribute("target")).toBe("_blank");
    expect(good.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByRole("link", { name: "bad" })?.getAttribute("href") ?? "").not.toMatch(/javascript:/i);
  });

  it("shows a code block in the code view: its language, line count and coloured code", async () => {
    const { container } = render(<ReplyMarkdown source={"```csharp\nreturn x; // done\nvar y = 1;\n```"} />);
    const block = screen.getByRole("region", { name: "csharp, 2 lines" });
    expect(block.querySelector(".kd-code-lang")?.textContent).toBe("csharp");
    await waitFor(() => expect(container.querySelector('.kd-code[data-kind="keyword"]')?.textContent).toBe("return"));
    expect(container.querySelector('.kd-code[data-kind="comment"]')?.textContent).toBe("// done");
    expect(block.querySelector("pre")?.textContent).toBe("return x; // done\nvar y = 1;");
  });

  it("wraps long lines with W or the button, and opens the block with Enter", async () => {
    render(<ReplyMarkdown source={"```\na very long line\n```"} />);
    const body = screen.getByRole("region", { name: "Code, 1 line" }).querySelector("pre");
    if (!body) throw new Error("no code body");
    expect(body.hasAttribute("data-wrap")).toBe(false);
    fireEvent.keyDown(body, { key: "w" });
    expect(body.hasAttribute("data-wrap")).toBe(true);
    expect(screen.getByRole("button", { name: /^Wrap/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^Wrap/ }));
    expect(body.hasAttribute("data-wrap")).toBe(false);
    fireEvent.keyDown(body, { key: "Enter" });
    await screen.findByRole("dialog", { name: "File preview" });
  });

  it.each([
    ["%", "%", { key: "%", shiftKey: true }],
    ["Mod+Shift+U", "Ctrl⇧U", { key: "U", ctrlKey: true, shiftKey: true }],
  ])("wraps with %s alone when that is its key, and shows it", (key, chip, press) => {
    bindKeys({ "code.wrap": key });
    render(<ReplyMarkdown source={"```\na very long line\n```"} />);
    const body = screen.getByRole("region", { name: "Code, 1 line" }).querySelector("pre") as HTMLElement;
    fireEvent.keyDown(body, { key: "w" });
    expect(body.hasAttribute("data-wrap")).toBe(false);
    fireEvent.keyDown(body, press);
    expect(body.hasAttribute("data-wrap")).toBe(true);
    expect(screen.getByRole("button", { name: /^Wrap/ }).textContent).toBe(`Wrap${chip}`);
  });

  it("shows the code blocks in a previewed Markdown file in the code view too", async () => {
    render(<ReplyMarkdown source={"````md\n# Title\n\n```ts\nconst a = 1;\n```\n````"} />);
    const outer = screen.getByRole("region", { name: "md, 5 lines" });
    // The ts block shows in the code view inline too, inside the rendered md block.
    expect(within(outer).getByRole("region", { name: "ts, 1 line" })).toBeTruthy();
    fireEvent.click(within(outer).getAllByRole("button", { name: /^Open/ })[0] ?? outer);
    const dialog = await screen.findByRole("dialog", { name: "File preview" });
    expect(within(dialog).getByRole("region", { name: "ts, 1 line" })).toBeTruthy();
  });

  it("opens a Markdown block rendered, with its coloured source a switch away", async () => {
    const { container } = render(<ReplyMarkdown source={"```md\n# Plan\n\n- one\n```"} />);
    const block = screen.getByRole("region", { name: "md, 3 lines" });
    expect(block.querySelector("h1")?.textContent).toBe("Plan");
    expect(screen.getByRole("button", { name: "Preview" }).getAttribute("aria-pressed")).toBe("true");
    // Wrap is for source; rendered Markdown wraps as text does.
    expect(screen.queryByRole("button", { name: /^Wrap/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Source" }));
    expect(screen.getByRole("button", { name: /^Wrap/ })).toBeTruthy();
    expect(block.querySelector("h1")).toBeNull();
    expect(block.querySelector("pre")?.textContent).toBe("# Plan\n\n- one");
    await waitFor(() => expect(container.querySelector(".kd-code-block .kd-code")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(block.querySelector("h1")?.textContent).toBe("Plan");
  });

  it("copies a code block and says so", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    render(<ReplyMarkdown source={"```ts\nconst a = 1;\n```"} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("const a = 1;");
    await screen.findByRole("button", { name: "Copied" });
  });

  it("has a right-click menu with the header's Copy, Wrap and Open, titled by the language", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    render(<ReplyMarkdown source={"```ts\nconst a = 1;\n```"} />);
    const block = screen.getByRole("region", { name: "ts, 1 line" });
    const body = block.querySelector("pre");
    const choose = (name: string) => fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${name}`) }));
    const menu = () => {
      fireEvent.contextMenu(block, { button: 2, clientX: 1, clientY: 1 });
      return screen.getByRole("menu", { name: "ts" });
    };
    expect(
      within(menu())
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Copy", "WrapW", "Open↵"]);
    choose("Copy");
    expect(writeText).toHaveBeenCalledWith("const a = 1;");
    await screen.findByRole("button", { name: "Copied" });
    menu();
    choose("Wrap");
    expect(body?.hasAttribute("data-wrap")).toBe(true);
    menu();
    choose("Unwrap");
    expect(body?.hasAttribute("data-wrap")).toBe(false);
    menu();
    choose("Open");
    await screen.findByRole("dialog", { name: "File preview" });
  });

  it("titles a block with no language 'text', and offers no Wrap on a Markdown block shown rendered", () => {
    render(<ReplyMarkdown source={"```\nx\n```\n\n```md\n# Hi\n```"} />);
    fireEvent.contextMenu(screen.getByRole("region", { name: "Code, 1 line" }), { button: 2, clientX: 1, clientY: 1 });
    expect(screen.getByRole("menu", { name: "text" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.contextMenu(screen.getByRole("region", { name: "md, 1 line" }), { button: 2, clientX: 1, clientY: 1 });
    const names = within(screen.getByRole("menu", { name: "md" }))
      .getAllByRole("menuitem")
      .map((i) => i.textContent);
    expect(names).toEqual(["Copy", "Open↵"]);
  });

  it("opens no menu of ours on a right-click over selected code", () => {
    render(<ReplyMarkdown source={"```ts\nconst a = 1;\n```"} />);
    const code = screen.getByRole("region", { name: "ts, 1 line" }).querySelector("code");
    if (!code) throw new Error("no code");
    window.getSelection()?.selectAllChildren(code);
    fireEvent.contextMenu(code, { button: 2, clientX: 1, clientY: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
    window.getSelection()?.removeAllRanges();
  });

  it("says when the clipboard refuses", async () => {
    stubClipboard(() => Promise.reject(new Error("denied")));
    render(<ReplyMarkdown source={"```\nx\n```"} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await screen.findByRole("button", { name: "Copy failed" });
  });

  it("previews a Markdown block rendered, with its source a tab away", async () => {
    render(<ReplyMarkdown source={"```md\n# Title\n```"} />);
    expect(document.querySelector(".kd-preview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Open/ }));
    const dialog = await screen.findByRole("dialog", { name: "File preview" });
    expect(document.querySelector(".kd-preview")).not.toBeNull();
    expect(dialog.querySelector("h1")?.textContent).toBe("Title");
    expect(screen.getByRole("tab", { name: "Source" })).toBeTruthy();
    // Closing keeps the dialog mounted while it leaves; its tabs must not lose their root and crash the page.
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: /^Open/ })).toBeTruthy();
  });

  it("previews other code as code only", async () => {
    render(<ReplyMarkdown source={"```ts\n# not a heading\n```"} />);
    fireEvent.click(screen.getByRole("button", { name: /^Open/ }));
    const dialog = await screen.findByRole("dialog", { name: "File preview" });
    expect(dialog.querySelector("h1")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

// As Azure Pipelines writes its coverage comment on a pull request.
const COVERAGE = [
  "> :heavy_check_mark: Diff coverage check succeeded.",
  ">&nbsp;&nbsp;63/64 (98.44 %) changed lines are covered up to [Update 1](https://dev.azure.com/c/p/_git/r/pullrequest/1).",
  "",
  "<details>",
  "<summary> Details </summary>",
  "",
  "|Changed&nbsp;files|Lines&nbsp;covered|",
  "|---|---|",
  "|[src/pay.ts](https://dev.azure.com/c/p/_git/r/pullrequest/1?path=%2Fsrc%2Fpay.ts)|30/36&nbsp;(83.33&nbsp;%)|",
  "",
  "</details>",
].join("\n");

describe("CommentMarkdown", () => {
  it("renders a pipeline's comment: quote, emoji, entities, link, and the table folded under its summary", () => {
    const { container } = render(<CommentMarkdown source={COVERAGE} />);
    const quote = container.querySelector("blockquote");
    expect(quote?.textContent).toContain("✔️ Diff coverage check succeeded.");
    expect(quote?.textContent).toContain("\u00a0\u00a063/64");
    expect(screen.getByRole("link", { name: "Update 1" }).getAttribute("target")).toBe("_blank");
    const details = container.querySelector("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toBe("Details");
    expect([...(details?.querySelectorAll("th") ?? [])].map((th) => th.textContent)).toEqual([
      "Changed\u00a0files",
      "Lines\u00a0covered",
    ]);
    expect(details?.querySelector("td a")?.textContent).toBe("src/pay.ts");
    expect(container.textContent).not.toMatch(/&nbsp;|<details>|<\/?summary>|:heavy_check_mark:/);
  });

  it("loads nothing from the network and runs nothing: images, other HTML and script links stay out", () => {
    const { container } = render(
      <CommentMarkdown
        source={'![chart](https://example.com/c.png) <img src="x" onerror="alert(1)"> [run](javascript:alert(1))'}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("chart");
    expect(container.textContent).toContain('<img src="x"');
    expect(container.querySelector("a")?.getAttribute("href") ?? "").not.toMatch(/javascript:/i);
  });

  it("keeps entities and shortcodes inside code as written", () => {
    const { container } = render(<CommentMarkdown source={"`a&nbsp;b :x:` and :x:"} />);
    expect(container.querySelector("code")?.textContent).toBe("a&nbsp;b :x:");
    expect(container.textContent).toContain("and ❌");
  });

  it("breaks the line at <br> and leaves unknown shortcodes and an unclosed fold readable", () => {
    const { container } = render(<CommentMarkdown source={"one<br>two :not_an_emoji:\n\n<details>\nmore"} />);
    expect(container.querySelector("br")).not.toBeNull();
    expect(container.textContent).toContain(":not_an_emoji:");
    expect(container.querySelector("details summary")?.textContent).toBe("Details");
    expect(container.querySelector("details")?.textContent).toContain("more");
  });
});

describe("commentPreview", () => {
  it("reads a comment as one line of its words, without Markdown or folds", () => {
    expect(commentPreview(COVERAGE)).toBe(
      "✔️ Diff coverage check succeeded. 63/64 (98.44 %) changed lines are covered up to Update 1. Details Changed files Lines covered src/pay.ts 30/36 (83.33 %)",
    );
  });
});

describe("clickable path:line links in Markdown", () => {
  it("renders path:line in inline code and prose as buttons when onOpenFile is provided, ignoring false positives and explicit links", () => {
    const onOpenFile = vi.fn();
    render(
      <ReplyMarkdown
        source={
          "See `src/main.ts:42`, packages/core/src/plan.ts:10-20, **README.md:5**, " +
          "not https://example.com/src/a.ts:9 or 12:30 or 127.0.0.1:8080 or [src/link.ts:7](https://example.com)."
        }
        onOpenFile={onOpenFile}
      />,
    );

    const codeBtn = screen.getByRole("button", { name: "Open src/main.ts line 42 in Antigravity" });
    expect(codeBtn.querySelector("code")?.textContent).toBe("src/main.ts:42");
    fireEvent.click(codeBtn);
    expect(onOpenFile).toHaveBeenLastCalledWith("src/main.ts", 42);

    const rangeBtn = screen.getByRole("button", { name: "Open packages/core/src/plan.ts line 10 in Antigravity" });
    expect(rangeBtn.textContent).toBe("packages/core/src/plan.ts:10-20");
    fireEvent.click(rangeBtn);
    expect(onOpenFile).toHaveBeenLastCalledWith("packages/core/src/plan.ts", 10);

    const mdBtn = screen.getByRole("button", { name: "Open README.md line 5 in Antigravity" });
    fireEvent.click(mdBtn);
    expect(onOpenFile).toHaveBeenLastCalledWith("README.md", 5);

    // Explicit markdown link stays an anchor with no nested button; URLs/timestamps/host:port are not buttons.
    expect(screen.getByRole("link", { name: "src/link.ts:7" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /link\.ts|a\.ts|12:30|127\.0\.0\.1/ })).toBeNull();
  });

  it("leaves path:line as plain text/code when onOpenFile is omitted, and works in CommentMarkdown", () => {
    const { container } = render(<ReplyMarkdown source="Look at `src/main.ts:42` and README.md:5." />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("code")?.textContent).toBe("src/main.ts:42");

    cleanup();
    const onOpenFile = vi.fn();
    render(<CommentMarkdown source="Check `src/pay.ts:18` and src/util.ts:3." onOpenFile={onOpenFile} />);
    fireEvent.click(screen.getByRole("button", { name: "Open src/pay.ts line 18 in Antigravity" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/pay.ts", 18);
    fireEvent.click(screen.getByRole("button", { name: "Open src/util.ts line 3 in Antigravity" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/util.ts", 3);
  });
});
