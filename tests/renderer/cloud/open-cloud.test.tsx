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
      />,
    );
    await act(async () => undefined);
    expect(screen.getByText(/rate limited/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("Error invoking remote method");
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
      />,
    );
    scrolled.mockClear();
    await act(async () => answer({ files: [], commits: [] }));
    expect(scrolled.mock.contexts).toEqual([screen.getByRole("group", { name: "Remove the row" })]);
    scrolled.mockRestore();
  });
});
