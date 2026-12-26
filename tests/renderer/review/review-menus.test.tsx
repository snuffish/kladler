// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileDiffView } from "../../../src/renderer/review/FileDiffView.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { clickInLine } from "../../helpers/code-lines.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.getSelection()?.removeAllRanges();
});

beforeEach(() => localStorage.clear());

const done = () => Promise.resolve();
const never = () => Promise.reject(new Error("not part of this test"));

const file: FileDiff = {
  path: "src/a.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b1",
  hunks: [
    {
      oldStart: 4,
      oldLines: 2,
      newStart: 4,
      newLines: 2,
      section: "function a()",
      lines: [
        { kind: "context", text: "keep", old: 4, new: 4 },
        { kind: "del", text: "old line", old: 5 },
        { kind: "add", text: "new line", new: 5 },
      ],
    },
  ],
};
const other: FileDiff = { ...file, path: "src/b.ts", blob: "b2" };

function stubClipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
}

const rightClick = (el: Element) => fireEvent.contextMenu(el, { button: 2, clientX: 10, clientY: 10 });
const item = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });
/** The code of the line with this text, in the first file drawn. */
const codeOf = (text: string) => {
  const code = [...document.querySelectorAll("code.kd-diff-code")].find((c) => c.textContent === text);
  if (!code) throw new Error(`no line ${text}`);
  return code;
};
const lineRow = (text: string) => codeOf(text).closest(".kd-review-row") as Element;

function review(props: { open?: (...a: unknown[]) => Promise<void>; revert?: () => Promise<void> } = {}) {
  return render(
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      sessionId="1"
      link="9f2c41d7"
      diff={() => Promise.resolve([file, other])}
      reviewed={done}
      send={() => {}}
      lines={never}
      revert={props.revert ?? never}
      open={props.open ?? never}
    />,
  );
}

describe("a file row's menu", () => {
  const list = () => screen.findByRole("navigation", { name: "Changed files" });
  const rowOf = async (name: string) =>
    (await within(await list()).findByRole("checkbox", { name })).closest(".kd-file-menu") as HTMLElement;

  it("has no top, and opens, copies the path and marks viewed for the file it is on", async () => {
    const open = vi.fn(done);
    const writeText = vi.fn(done);
    stubClipboard(writeText);
    review({ open });
    rightClick(await rowOf("Viewed src/b.ts"));
    const menu = screen.getByRole("menu", { name: "src/b.ts" });
    expect(menu.querySelector(".kd-ctx-head, .kd-ctx-title")).toBeNull();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Open in editor", "Copy path", "Mark viewedV"]);
    fireEvent.click(item("Open in editor"));
    expect(open).toHaveBeenCalledWith("1", "src/b.ts", 4);

    rightClick(await rowOf("Viewed src/b.ts"));
    fireEvent.click(item("Copy path"));
    expect(writeText).toHaveBeenCalledWith("src/b.ts");
    expect((await screen.findByRole("status")).textContent).toBe("Copied src/b.ts");

    rightClick(await rowOf("Viewed src/b.ts"));
    fireEvent.click(item("Mark viewed"));
    expect(within(await list()).getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/b.ts" }).checked).toBe(
      true,
    );
    expect(within(await list()).getByRole<HTMLInputElement>("checkbox", { name: "Viewed src/a.ts" }).checked).toBe(
      false,
    );
    rightClick(await rowOf("Viewed src/b.ts"));
    expect(item("Mark not viewed")).toBeTruthy();
  });

  it("outlines the row it is open on and says when the copy failed", async () => {
    stubClipboard(() => Promise.reject(new Error("denied")));
    review();
    const row = await rowOf("Viewed src/a.ts");
    rightClick(row);
    expect(row.hasAttribute("data-open")).toBe(true);
    fireEvent.click(item("Copy path"));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't copy src/a.ts: denied");
  });

  it("says why a file wouldn't open", async () => {
    review({ open: () => Promise.reject(new Error("src/b.ts isn't a file in /r")) });
    rightClick(await rowOf("Viewed src/b.ts"));
    fireEvent.click(item("Open in editor"));
    expect((await screen.findByRole("alert")).textContent).toContain("isn't a file in /r");
  });
});

describe("a diff line's menu", () => {
  it("is titled with the file and the line, and acts on that line", async () => {
    const open = vi.fn(done);
    const writeText = vi.fn(done);
    stubClipboard(writeText);
    review({ open });
    await screen.findByRole("article", { name: "src/a.ts" });
    rightClick(lineRow("new line"));
    const menu = screen.getByRole("menu", { name: "src/a.ts · line 5" });
    expect(menu.querySelector(".kd-ctx-title")?.textContent).toBe("src/a.ts · line 5");
    expect(menu.querySelector(".kd-ctx-title-at")?.textContent).toBe(" · line 5");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Comment on this line", "Open in editor at this line", "Copy line", "Revert this change…"]);
    expect(item("Revert this change…").hasAttribute("data-destructive")).toBe(true);
    fireEvent.click(item("Open in editor at this line"));
    expect(open).toHaveBeenCalledWith("1", "src/a.ts", 5);

    rightClick(lineRow("new line"));
    fireEvent.click(item("Copy line"));
    expect(writeText).toHaveBeenCalledWith("new line");

    rightClick(lineRow("new line"));
    fireEvent.click(item("Comment on this line"));
    expect(await screen.findByRole("textbox", { name: "Comment on src/a.ts line 5" })).toBeTruthy();
  });

  it("is on the cursor's line with the Menu key, and doesn't open between the lines", async () => {
    review();
    const article = await screen.findByRole("article", { name: "src/a.ts" });
    clickInLine(5, { within: article });
    const head = article.querySelector(".kd-review-hunk-head") as HTMLElement;
    rightClick(head);
    expect(screen.queryByRole("menu")).toBeNull();
    rightClick(document.activeElement as HTMLElement);
    expect(screen.getByRole("menu", { name: "src/a.ts · line 5" })).toBeTruthy();
  });

  it("opens a removed line's comment on the old side", async () => {
    review();
    await screen.findByRole("article", { name: "src/a.ts" });
    rightClick(lineRow("old line"));
    expect(screen.getByRole("menu", { name: "src/a.ts · line 5" })).toBeTruthy();
    fireEvent.click(item("Comment on this line"));
    expect(await screen.findByRole("textbox", { name: "Comment on src/a.ts line 5" })).toBeTruthy();
  });

  it("opens the same ask as the hunk's Revert button", async () => {
    const revert = vi.fn(done);
    review({ revert });
    await screen.findByRole("article", { name: "src/a.ts" });
    rightClick(lineRow("keep"));
    fireEvent.click(item("Revert this change…"));
    expect(screen.getAllByText("Revert this change?")).toHaveLength(1);
    expect(revert).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(revert).toHaveBeenCalledWith("1", "src/a.ts", file.hunks[0]);
  });

  it("leaves out Revert where the hunk can't be reverted, and Comment and Open on a read-only diff", async () => {
    const added: FileDiff = { ...file, path: "new.ts", status: "added" };
    render(<FileDiffView file={added} folded={false} lines={never} split={false} />);
    rightClick(lineRow("new line"));
    expect(
      within(screen.getByRole("menu"))
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Copy line"]);
  });

  it("keeps the OS's menu on a hunk's head and on selected text", async () => {
    review();
    await screen.findByRole("article", { name: "src/a.ts" });
    rightClick(screen.getAllByText(/^hunk 1 of 1/)[0] as Element);
    expect(screen.queryByRole("menu")).toBeNull();
    const text = codeOf("new line");
    window.getSelection()?.selectAllChildren(text);
    rightClick(text);
    expect(screen.queryByRole("menu")).toBeNull();
    window.getSelection()?.removeAllRanges();
    rightClick(text);
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy());
  });
});
