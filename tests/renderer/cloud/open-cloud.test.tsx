// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CloudRow } from "../../../src/main/cloud/cloud-sessions.js";
import type { CloudWork } from "../../../src/main/cloud/cloud-watch.js";
import { CloudView } from "../../../src/renderer/cloud/CloudView.js";
import { OpenCloud } from "../../../src/renderer/cloud/OpenCloud.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row: CloudRow = {
  id: "cl-1",
  name: "Add CSV export",
  task: "Add CSV export",
  repository: "acme/shop-web",
  folder: "/Users/me/work/shop-web",
  branch: "claude/csv",
  from: "main",
  openedAt: 1_000,
  pushed: { sha: "abc1234", subject: "Add CSV export", at: 1_000, ahead: null },
  pull: null,
  home: null,
  readAt: 1_500,
  failed: null,
  unread: null,
};

describe("OpenCloud and CloudView (CS7)", () => {
  it("wraps CloudView in Findable, sets data-view-focus, and guards ⇧⌘R against sheets and wrong modifiers", () => {
    vi.stubGlobal("moonvane", {
      cloud: {
        work: vi.fn(async () => ({ files: [], commits: [] })),
        diff: vi.fn(async () => ({ files: [] })),
        lines: vi.fn(async () => []),
        image: vi.fn(async () => null),
        pull: vi.fn(async () => undefined),
        check: vi.fn(async () => undefined),
      },
    });
    render(
      <OpenCloud
        session={row}
        now={2_000}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
        onHome={vi.fn(async () => undefined)}
        asked={null}
        keys={true}
        onNotNow={vi.fn()}
        onShowLocal={null}
        onError={vi.fn()}
      />,
    );
    expect(document.querySelector(".kd-findable")).not.toBeNull();
    expect(document.querySelector(".kd-window-session")?.hasAttribute("data-view-focus")).toBe(true);

    // Blocked while a sheet/dialog is open.
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    fireEvent.keyDown(window, { key: "R", ctrlKey: true, shiftKey: true });
    dialog.remove();
    expect(document.querySelector(".kd-window-review")).toBeNull();

    // Blocked on repeat or wrong platform modifier (jsdom isn't macOS).
    fireEvent.keyDown(window, { key: "R", ctrlKey: true, shiftKey: true, repeat: true });
    fireEvent.keyDown(window, { key: "R", metaKey: true, shiftKey: true });
    expect(document.querySelector(".kd-window-review")).toBeNull();

    fireEvent.keyDown(window, { key: "R", ctrlKey: true, shiftKey: true });
    expect(document.querySelector(".kd-window-review")).not.toBeNull();
  });

  it("formats work-read failures through errorText (strips IPC wrapper)", async () => {
    render(
      <CloudView
        session={row}
        now={2_000}
        onReview={null}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
        onHome={vi.fn()}
        asks={null}
        keys={true}
        onNotNow={vi.fn()}
        bringing={false}
        onShowLocal={null}
        readWork={async () => {
          throw new Error("Error invoking remote method 'cloud:work': Error: rate limited");
        }}
        onOpenPull={vi.fn()}
        onNewPull={vi.fn()}
        onCheck={vi.fn()}
        onFind={vi.fn()}
      />,
    );
    await act(async () => undefined);
    expect(screen.getByText(/rate limited/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Error invoking remote method");
  });

  it("has a comment's own lines, folds and the way to its pictures, as GitHub has (plan CF13)", () => {
    const text = [
      "Which separator?",
      "A: comma\nB: semicolon",
      "![The export](https://a.b/shot.png)",
      "<details>\n<summary>Log</summary>\n\nall green\n\n</details>",
    ].join("\n\n");
    const said = { what: "asks" as const, text, at: 1_200 };
    const pull = { number: 7, url: "https://github.com/acme/shop-web/pull/7", draft: true, said };
    const shown = (session: CloudRow) => (
      <CloudView
        session={session}
        now={2_000}
        onReview={null}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
        onHome={vi.fn()}
        asks={null}
        keys={true}
        onNotNow={vi.fn()}
        bringing={false}
        onShowLocal={null}
        readWork={async () => null}
        onOpenPull={vi.fn()}
        onNewPull={vi.fn()}
        onCheck={vi.fn()}
        onFind={vi.fn()}
      />
    );
    const { rerender } = render(shown({ ...row, pull }));
    expect(screen.getByRole("link", { name: "The export" }).getAttribute("href")).toBe("https://a.b/shot.png");
    expect(document.querySelector(".kd-reply img")).toBeNull();
    expect(screen.getByText("Log").tagName).toBe("SUMMARY");
    expect(screen.getByText(/A: comma/).closest("[data-lines]")).not.toBeNull();
    // A commit's message is wrapped by hand, so its lines say nothing.
    const { pushed } = row;
    rerender(shown({ ...row, pushed: pushed && { ...pushed, said: { what: "asks", text } } }));
    expect(screen.getByText(/A: comma/).closest("[data-lines]")).toBeNull();
  });

  it("offers to find a folder that is gone, and lists the branch from where it is then (plan CF14)", async () => {
    const work = vi.fn(
      async (): Promise<CloudWork> => ({ files: [], commits: [{ sha: "abc1234", subject: "Quote" }] }),
    );
    work.mockRejectedValueOnce(new Error("spawn git ENOENT"));
    const folder = vi.fn(async () => undefined);
    const check = vi.fn(async () => undefined);
    vi.stubGlobal("moonvane", { cloud: { work, findFolder: folder, check } });
    const onError = vi.fn();
    const shown = (session: CloudRow) => (
      <OpenCloud
        session={session}
        now={2_000}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
        onHome={vi.fn(async () => undefined)}
        asked={null}
        keys={true}
        onNotNow={vi.fn()}
        onShowLocal={null}
        onError={onError}
      />
    );
    const { rerender } = render(shown({ ...row, failed: "/Users/me/work/shop-web isn't there", gone: true }));
    await act(async () => undefined);
    const band = screen.getByRole("heading", { name: "MoonVane can’t find ~/work/shop-web." }).parentElement;
    expect(band?.textContent).toMatch(/It was moved, renamed or deleted\. This row shows what GitHub had at \d/);
    // The band says it all: the branch's files can't be listed for the same reason.
    expect(document.querySelectorAll(".kd-ended-error")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(check).toHaveBeenCalledOnce();
    folder.mockRejectedValueOnce(new Error("Error invoking remote method 'cloud:folder': Error: Another repository"));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Find the folder…" })));
    expect(folder).toHaveBeenCalledExactlyOnceWith("cl-1");
    expect(onError).toHaveBeenCalledExactlyOnceWith("Another repository");

    // Pointed at another clone, which has no commit of the branch until GitHub is read there.
    work.mockRejectedValueOnce(new Error("fatal: bad object abc1234"));
    rerender(shown({ ...row, folder: "/Users/me/code/shop-web", readAt: null }));
    await act(async () => undefined);
    expect(document.querySelector(".kd-ended-error")).toBeNull();
    rerender(shown({ ...row, folder: "/Users/me/code/shop-web", readAt: 1_900 }));
    expect(await screen.findByText("Quote")).toBeTruthy();
    expect(document.querySelector(".kd-ended-error")).toBeNull();
  });

  it("keeps what it asks in view once the lists over it are read", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    let answer: (work: CloudWork) => void = () => undefined;
    const work = new Promise<CloudWork>((resolve) => void (answer = resolve));
    render(
      <CloudView
        session={row}
        now={2_000}
        onReview={null}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
        onHome={vi.fn()}
        asks="remove"
        keys={true}
        onNotNow={vi.fn()}
        bringing={false}
        onShowLocal={null}
        readWork={() => work}
        onOpenPull={vi.fn()}
        onNewPull={vi.fn()}
        onCheck={vi.fn()}
        onFind={vi.fn()}
      />,
    );
    scrolled.mockClear();
    await act(async () => answer({ files: [], commits: [] }));
    expect(scrolled.mock.contexts).toEqual([screen.getByRole("group", { name: "Remove the row" })]);
    scrolled.mockRestore();
  });

  it("shows Claude's question as a headline over the rest of it, formatted (plan CF13)", () => {
    const text =
      "**Include `archived` reports?** They are *40%* of the rows.\n\n- With them: larger\n- Without: as the PDF";
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true };
    const view = (said: string) => (
      <CloudView
        session={{ ...row, pull: { ...pull, said: { what: "asks", text: said, at: 1_200 } } }}
        now={2_000}
        onReview={null}
        onOpen={vi.fn()}
        onRemove={vi.fn()}
        onHome={vi.fn()}
        asks={null}
        keys={true}
        onNotNow={vi.fn()}
        bringing={false}
        onShowLocal={null}
        readWork={async () => null}
        onOpenPull={vi.fn()}
        onNewPull={vi.fn()}
        onCheck={vi.fn()}
        onFind={vi.fn()}
      />
    );
    const { rerender } = render(view(text));
    expect(screen.getByRole("heading", { name: "Include archived reports?" })).toBeTruthy();
    expect(screen.getByText("40%").tagName).toBe("EM");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "With them: larger",
      "Without: as the PDF",
    ]);

    // One long sentence would fill the view.
    const long = `Should ${"every one of the reports and ".repeat(8)}the rest be in?`;
    rerender(view(long));
    expect(screen.getByRole("heading", { name: "Claude waits for you." })).toBeTruthy();
    expect(screen.getByText(long).tagName).toBe("P");
  });
});
