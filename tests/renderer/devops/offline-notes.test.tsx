// @vitest-environment jsdom

import type { Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { DEVOPS_START } from "../../../src/renderer/devops/place.js";
import { NeedsYou } from "../../../src/renderer/needs-you/NeedsYou.js";
import { Palette } from "../../../src/renderer/palette/Palette.js";
import { NOTHING_WAITS } from "./no-outbox.js";

vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
afterEach(cleanup);

const NOW = Date.parse("2026-01-20T09:13:00Z");
const READ = "2026-01-20T09:12:00Z";
const never = () => new Promise<never>(() => {});

const ROW: WorkItemRow = {
  organization: "shop",
  project: "Payments",
  id: 9012,
  type: "User Story",
  title: "Retry card payments",
  state: "Active",
  category: "inProgress",
  sprint: "Payments\\Sprint 50",
  changed: "2026-01-19T12:00:00Z",
  url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
};

const offlineWork: Work = {
  state: "synced",
  at: READ,
  items: [ROW],
  failures: [],
  error: "MoonVane can't reach Azure DevOps",
  signInRefused: false,
  offline: true,
  next: null,
};

const itemsStub = {
  known: vi.fn(async () => null),
  read: vi.fn(async () => {
    throw new Error("MoonVane can't reach Azure DevOps");
  }),
  start: vi.fn(),
  picture: vi.fn(),
  organizations: vi.fn(async () => ["shop"]),
  states: vi.fn(),
  sprints: vi.fn(),
  teammates: vi.fn(),
  people: vi.fn(async () => []),
  linkables: vi.fn(async () => []),
  move: vi.fn(),
  split: vi.fn(),
  createTasks: vi.fn(),
  link: vi.fn(),
  draft: vi.fn(),
  sumUp: vi.fn(),
  edit: vi.fn(),
  comment: vi.fn(),
  check: vi.fn(),
  history: vi.fn(),
};

describe("honest offline notes across DevOps, Needs you and Palette", () => {
  it("notes on My work that discussions and builds aren't read while offline", async () => {
    render(
      <DevOpsView
        work={offlineWork}
        discussions={{
          state: "failed",
          error: "MoonVane can't reach Azure DevOps",
          signInRefused: false,
          offline: true,
          next: null,
        }}
        onSetAside={vi.fn()}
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
        items={itemsStub}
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
    expect(
      await screen.findByText(
        /Discussions and builds aren't kept on disk, so what needs you isn't known until you're back/,
      ),
    ).toBeTruthy();
  });

  it("explains why an unopened item can't be read, commented on or moved while offline", async () => {
    render(
      <DevOpsView
        work={offlineWork}
        discussions={{ state: "failed", error: "offline", signInRefused: false, offline: true, next: null }}
        onSetAside={vi.fn()}
        keeping={{ onKept: (fn) => (fn({}), () => {}), keep: vi.fn() }}
        now={NOW}
        at={{ ...DEVOPS_START, open: [{ organization: "shop", id: 9012, title: "Retry card payments" }] }}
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
        items={itemsStub}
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
    expect(
      await screen.findByText(/You haven't opened #9012 before, so its description and discussion aren't on disk/),
    ).toBeTruthy();
  });

  it("replaces a misleading 0 on Needs you with offline and explains that discussions and builds aren't on disk", () => {
    render(
      <NeedsYou
        queue={[]}
        go={vi.fn()}
        buildsTrouble={null}
        devOpsOffline
        onFix={vi.fn()}
        onOpenCloud={vi.fn()}
        onNotNow={vi.fn()}
        sending={[]}
        said=""
        at={{ open: null, filter: "all" }}
        onAt={vi.fn()}
        answer={vi.fn()}
        undo={vi.fn()}
        sessionName={() => "Session"}
        onHandOff={vi.fn()}
        onNewSession={vi.fn()}
        mac={false}
        wrap={false}
        now={NOW}
        onOpenComment={vi.fn()}
        earlier={[]}
        onReopen={vi.fn()}
      />,
    );
    expect(screen.getByText("offline")).toBeTruthy();
    expect(
      screen.getByText(/Discussions and builds aren't kept on disk, so what needs you isn't known until you're back/),
    ).toBeTruthy();
  });

  it("tells the user in Palette when offline that search only covers kept items", () => {
    render(
      <Palette
        items={[
          { id: "w-1", group: "Work items", tag: "#9012", label: "Retry card payments", run: vi.fn() },
          { id: "w-2", group: "Work items", tag: "#9013", label: "Show refund reason", run: vi.fn() },
        ]}
        devOps={itemsStub}
        acts={{ openItem: vi.fn(), startItem: vi.fn() }}
        offline
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("Offline — searching only your 2 kept items.")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "unseen" } });
    expect(screen.getByText(/Nothing matches “unseen” among your kept items\./)).toBeTruthy();
  });
});
