// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codeLine, commentOnLine } from "../../helpers/code-lines.js";
import "../../helpers/setup-ui-sdk.js";
import type { ReviewScope } from "../../../src/main/sessions/review.js";
import { type ReviewAsk, ReviewView } from "../../../src/renderer/review/ReviewView.js";

afterEach(cleanup);

const diff = vi.fn((_id: string, _scope: ReviewScope) => Promise.resolve<FileDiff[]>([]));

const LINE = { kind: "add" as const, text: "a", new: 1 };
const HUNK = { oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, section: "", lines: [LINE] };
const ADDED: FileDiff = {
  path: "a.ts",
  status: "added",
  binary: false,
  added: 1,
  removed: 0,
  blob: "1",
  hunks: [HUNK],
};

function view(ask: ReviewAsk | null, onAskShown = vi.fn(), approvalWaiting: string | null = null) {
  return (
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      sessionId="1"
      link="1-link"
      diff={diff}
      reviewed={() => Promise.resolve()}
      send={() => {}}
      lines={() => Promise.resolve([])}
      revert={() => Promise.resolve()}
      open={() => Promise.resolve()}
      ask={ask}
      onAskShown={onAskShown}
      approvalWaiting={approvalWaiting}
    />
  );
}

describe("the Review tab once a review is sent", () => {
  const review = (more: Partial<ComponentProps<typeof ReviewView>> = {}) => (
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      sessionId="1"
      link="1-link"
      diff={diff}
      reviewed={() => Promise.resolve()}
      send={() => {}}
      lines={() => Promise.resolve([])}
      revert={() => Promise.resolve()}
      open={() => Promise.resolve()}
      {...more}
    />
  );
  const approve = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Approve/ });
  const pressEnter = (more: object = {}) =>
    fireEvent.keyDown(screen.getByRole("region", { name: "Review changes" }), { key: "Enter", metaKey: true, ...more });

  it("goes to Since my review, where there is nothing left to approve", async () => {
    diff.mockImplementation((_id, scope) => Promise.resolve(scope === "looked" ? [ADDED] : []));
    const send = vi.fn();
    render(review({ send, ask: "looked" }));
    await waitFor(() => expect(approve().disabled).toBe(false));
    fireEvent.click(approve());
    await screen.findByText(/No changes in this scope/);
    expect(screen.getByRole("button", { name: "Since my review" }).getAttribute("aria-pressed")).toBe("true");
    expect(approve().disabled).toBe(true);
    pressEnter();
    expect(send).toHaveBeenCalledTimes(1);
    diff.mockResolvedValue([]);
  });

  it("doesn't send a review with a ⌘↵ held down from a comment", async () => {
    diff.mockResolvedValue([ADDED]);
    const send = vi.fn();
    render(review({ send }));
    await waitFor(() => expect(approve().disabled).toBe(false));
    pressEnter({ repeat: true });
    expect(send).not.toHaveBeenCalled();
    pressEnter();
    expect(send).toHaveBeenCalledTimes(1);
    diff.mockResolvedValue([]);
  });

  it("reads the diff again when it shows again, since Claude went on behind it", async () => {
    const { rerender } = render(review({ shown: true }));
    await screen.findByText(/No changes in this scope/);
    rerender(review({ shown: false }));
    diff.mockResolvedValue([ADDED]);
    rerender(review({ shown: true }));
    expect(await screen.findByRole("article", { name: "a.ts" })).toBeTruthy();
    diff.mockResolvedValue([]);
  });

  it("keeps a comment being written, and the diff it is on, when it shows again", async () => {
    diff.mockResolvedValue([ADDED]);
    const { rerender } = render(review({ shown: true }));
    await waitFor(() => expect(codeLine(1)).toBeTruthy());
    commentOnLine(1);
    fireEvent.change(screen.getByRole("textbox", { name: /^Comment on/ }), { target: { value: "Why?" } });
    rerender(review({ shown: false }));
    // Claude added lines above, so the hunk is another one.
    diff.mockResolvedValue([{ ...ADDED, blob: "2", hunks: [{ ...HUNK, newStart: 5, lines: [{ ...LINE, new: 5 }] }] }]);
    rerender(review({ shown: true }));
    await act(async () => {});
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Comment on/ }).value).toBe("Why?");
    diff.mockResolvedValue([]);
  });

  it("reads a file's hidden lines again once Claude has changed it", async () => {
    const at = (start: number, blob: string): FileDiff => ({
      ...ADDED,
      status: "modified",
      blob,
      hunks: [{ ...HUNK, oldStart: start, oldLines: 0, newStart: start, lines: [{ ...LINE, new: start }] }],
    });
    diff.mockResolvedValue([at(3, "1")]);
    const lines = vi.fn(async (_id: string, blob: string) => [`first of ${blob}`, "second", "a"]);
    const { rerender } = render(review({ shown: true, lines }));
    fireEvent.click(await screen.findByRole("button", { name: /^Show 2 unchanged lines/ }));
    await waitFor(() => expect(document.body.textContent).toContain("first of 1"));
    rerender(review({ shown: false, lines }));
    diff.mockResolvedValue([at(3, "2")]);
    rerender(review({ shown: true, lines }));
    fireEvent.click(await screen.findByRole("button", { name: /^Show 2 unchanged lines/ }));
    await waitFor(() => expect(document.body.textContent).toContain("first of 2"));
    expect(document.body.textContent).not.toContain("first of 1");
    diff.mockResolvedValue([]);
  });

  it("says when all it shows is committed and pushed, and not while something is left", async () => {
    diff.mockResolvedValue([ADDED]);
    const { rerender } = render(review({ workLeft: { files: 0, commits: 0 } }));
    await screen.findByRole("article", { name: "a.ts" });
    const said = () => screen.queryByText("All of this is committed already, with nothing left to push.");
    expect(said()).toBeTruthy();
    for (const workLeft of [{ files: 1, commits: 0 }, { files: 0, commits: 1 }, null, undefined]) {
      rerender(review({ workLeft }));
      expect(said()).toBeNull();
    }
    diff.mockResolvedValue([]);
  });
});

describe("the Review tab asked for from the chat", () => {
  it("switches to This turn when asked, and says it did so the ask is used once", async () => {
    const shown = vi.fn();
    const { rerender } = render(view(null, shown));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "review"));
    expect(shown).not.toHaveBeenCalled();
    rerender(view("turn", shown));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "turn"));
    expect(screen.getByRole("button", { name: "This turn" }).getAttribute("aria-pressed")).toBe("true");
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("switches to Since I looked when the session's row asks", async () => {
    render(view("looked"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "looked"));
    expect(screen.getByRole("button", { name: "Since I looked" }).getAttribute("aria-pressed")).toBe("true");
    // Nothing since then: the whole session is one press away, as from the other narrow scopes.
    const whole = await screen.findAllByRole("button", { name: "Whole session" });
    expect(whole).toHaveLength(2);
    fireEvent.click(whole[1] as HTMLElement);
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "session"));
  });

  it("switches to Branch vs main when a finished plan asks, or to the session when the work is on main itself", async () => {
    const file = { path: "a.ts", status: "added" as const, binary: false, added: 1, removed: 0, blob: "1", hunks: [] };
    diff.mockResolvedValue([file]);
    render(view("branch"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "branch"));
    const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    expect(pressed("Branch vs main")).toBe("true");
    cleanup();
    diff.mockResolvedValue([]);
    render(view("branch"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "session"));
    expect(pressed("Whole session")).toBe("true");
  });

  it("switches to Branch vs main for a file the session's work would conflict in", async () => {
    render(view({ path: "src/needs-you.ts", branch: true }));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "branch"));
    expect(screen.getByRole("button", { name: "Branch vs main" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("switches to Not committed when an empty session asks, and keeps a comment being typed when asked again", async () => {
    diff.mockResolvedValue([ADDED]);
    const { rerender } = render(view("uncommitted"));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "uncommitted"));
    expect(screen.getByRole("button", { name: "Not committed" }).getAttribute("aria-pressed")).toBe("true");
    rerender(view(null));
    await waitFor(() => expect(codeLine(1)).toBeTruthy());
    commentOnLine(1);
    const comment = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Comment on/ });
    fireEvent.change(comment, { target: { value: "Why?" } });
    const read = diff.mock.calls.length;
    rerender(view("uncommitted"));
    await waitFor(() => expect(diff.mock.calls.length).toBeGreaterThan(read));
    await act(async () => {});
    expect(comment.isConnected).toBe(true);
    expect(comment.value).toBe("Why?");
    diff.mockResolvedValue([]);
  });

  it("shows the file a mockup asked for among all the session changed, reading them again", async () => {
    const file = (path: string): FileDiff => ({
      path,
      status: "modified",
      binary: false,
      added: 0,
      removed: 0,
      blob: null,
      hunks: [],
    });
    const { rerender } = render(view({ path: "gone.ts" }));
    await waitFor(() => expect(diff).toHaveBeenLastCalledWith("1", "session"));
    rerender(view(null));
    await screen.findByText(/No changes in this scope/);

    // Changed since that read, so only a new one can show it.
    diff.mockResolvedValue([file("src/a.ts"), file("src/b.ts")]);
    rerender(view({ path: "src/b.ts" }));
    rerender(view(null));
    const shown = await screen.findByRole("article", { name: "src/b.ts" });
    await waitFor(() => expect(document.activeElement).toBe(shown));

    // Asked again in the same scope, the diffs stay while they are read, and with them what was typed.
    diff.mockReturnValue(new Promise(() => {}));
    rerender(view({ path: "src/a.ts" }));
    expect(document.activeElement).toBe(screen.getByRole("article", { name: "src/a.ts" }));
    expect(screen.getByRole("article", { name: "src/b.ts" })).toBe(shown);
    diff.mockResolvedValue([]);
  });

  it("says an approval still waits in the chat, which the verdict doesn't answer", () => {
    render(view(null, vi.fn(), "Edit"));
    expect(screen.getByRole("status").textContent).toContain("Approve Edit? is still waiting in the chat.");
  });
});
