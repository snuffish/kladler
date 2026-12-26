// @vitest-environment jsdom

import type { Discussion, StandUp, Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";
import { StandUpSheet } from "../../../src/renderer/devops/StandUpSheet.js";
import { MergeDialog, type MergePull } from "../../../src/renderer/pulls/MergeDialog.js";
import { NOTHING_WAITS } from "./no-outbox.js";

vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
afterEach(cleanup);

const HEAD = "a".repeat(40);
const NOW = Date.parse("2026-12-22T10:00:00Z");

describe("daily DevOps workflow picks", () => {
  it("shows open child tasks checked and parent User Story unchecked in MergeDialog", async () => {
    const merge = vi.fn(async () => "merged" as const);
    const pull: MergePull = {
      organization: "shop",
      repositoryId: "r1",
      id: 1493,
      title: "Retry card payments",
      repository: "shop-api",
      source: "feature/9012-retry",
      target: "main",
      conflicts: false,
      reviewers: [{ id: "u1", name: "Anna Lind", vote: 10, required: true }],
      checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
      about: {
        description: "Fixes retry",
        workItems: [
          {
            id: 9012,
            title: "Retry card payments",
            type: "User Story",
            openTasks: [
              { id: 9106, title: "Add retry loop" },
              { id: 9107, title: "Add unit test" },
            ],
          },
        ],
        titlesError: null,
      },
      head: HEAD,
    };
    render(<MergeDialog pull={pull} merge={merge} onClose={vi.fn()} onLate={vi.fn()} />);
    const task1 = screen.getByRole<HTMLInputElement>("checkbox", { name: /Close Task #9106 Add retry loop/ });
    const task2 = screen.getByRole<HTMLInputElement>("checkbox", { name: /Close Task #9107 Add unit test/ });
    const story = screen.getByRole<HTMLInputElement>("checkbox", {
      name: /Close User Story #9012 · 2 open tasks/,
    });
    expect(task1.checked).toBe(true);
    expect(task2.checked).toBe(true);
    expect(story.checked).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /^Merge into main/ }));
    await waitFor(() =>
      expect(merge).toHaveBeenCalledWith({
        head: HEAD,
        squash: true,
        deleteBranch: true,
        closeTasks: false,
        closeIds: [9106, 9107],
      }),
    );
  });

  it("lets the user step back the Stand-up Since date with the Since chip", async () => {
    const write = vi.fn(
      async (since?: string): Promise<StandUp> => ({
        since: since ? `${since}T09:00:00.000Z` : "2026-12-21T09:00:00.000Z",
        text: { did: `Worked since ${since ?? "default"}.`, next: "Finish tests.", inTheWay: "Nothing." },
        gaps: [],
      }),
    );
    render(<StandUpSheet write={write} mac={false} onClose={vi.fn()} />);
    expect(await screen.findByText("Worked since default.")).toBeTruthy();
    expect(write).toHaveBeenCalledWith(undefined);

    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "Stand-up since" });
    const options = [...select.querySelectorAll("option")].map((o) => o.value);
    const earlier = options[2] ?? "";
    expect(earlier).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    fireEvent.change(select, { target: { value: earlier } });
    expect(await screen.findByText(`Worked since ${earlier}.`)).toBeTruthy();
    expect(write).toHaveBeenLastCalledWith(earlier);
  });

  it("sets aside a waiting Needs-you mention directly from My work with X", async () => {
    const onSetAside = vi.fn();
    const row: WorkItemRow = {
      organization: "shop",
      project: "Payments",
      id: 9012,
      type: "Task",
      title: "Retry card payments",
      state: "Active",
      category: "inProgress",
      sprint: "Payments\\Sprint 50",
      changed: "2026-12-22T09:00:00Z",
      url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
    };
    const thread: Discussion = {
      organization: "shop",
      project: "Payments",
      id: 9012,
      type: "Task",
      title: "Retry card payments",
      waits: "you",
      mention: "new",
      with: { name: "Anna Lind" },
      comment: {
        id: 4,
        author: { name: "Anna Lind" },
        text: "Never mind, I found it",
        created: "2026-12-22T09:00:00Z",
      },
      comments: [
        {
          id: 4,
          author: { name: "Anna Lind" },
          text: { format: "html", text: "<p>Never mind, I found it</p>" },
          created: "2026-12-22T09:00:00Z",
          edited: false,
          mentionsYou: true,
        },
      ],
      url: row.url,
    };
    const work: Work = {
      state: "synced",
      at: "2026-12-22T09:50:00Z",
      items: [row],
      failures: [],
      error: null,
      signInRefused: false,
      offline: false,
      next: null,
    };
    const never = () => new Promise<never>(() => {});
    render(
      <DevOpsView
        work={work}
        discussions={{
          state: "synced",
          at: "2026-12-22T09:50:00Z",
          items: [thread],
          failures: [],
          error: null,
          signInRefused: false,
          offline: false,
          next: null,
        }}
        onSetAside={onSetAside}
        keeping={{ onKept: (fn) => (fn({}), () => {}), keep: vi.fn() }}
        now={NOW}
        at={DEVOPS_START}
        onAt={vi.fn()}
        search={{ find: never, more: never }}
        sprint={{
          onTeam: () => () => {},
          read: never,
          known: never,
          sizes: never,
          teams: never,
          follow: never,
          onLooks: () => () => {},
          look: never,
        }}
        outbox={NOTHING_WAITS}
        items={{} as never}
        claude={{ sessions: [], onStart: () => {}, onSession: () => {} }}
        onWords={() => {}}
        onStandUp={never}
        builds={[]}
        onFix={vi.fn()}
        onReadNow={vi.fn()}
        onSignIn={vi.fn()}
        onError={vi.fn()}
      />,
    );
    const itemBtn = await screen.findByRole("button", { name: /Retry card payments/ });
    fireEvent.keyDown(itemBtn, { key: "x" });
    expect(onSetAside).toHaveBeenCalledWith(thread, true);
  });
});
