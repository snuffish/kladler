// @vitest-environment jsdom

import type { ReplyTo, Teammate } from "@moonvane/azure-devops/protocol";
import { ambiguousMentionsIn, mentionsIn } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { Draft } from "../../../src/renderer/devops/item/Reply.js";
import { TasksSheet } from "../../../src/renderer/devops/item/Tasks.js";
import { WorkItemPage } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import { ONLINE } from "./no-outbox.js";
import { details } from "./work-item-details.js";

afterEach(cleanup);

const ANNA_SHOP: Teammate = {
  id: "00000000-0000-4000-8000-000000000021",
  name: "Anna Lind",
  email: "anna.lind@shop.se",
};
const ANNA_PARTNER: Teammate = {
  id: "00000000-0000-4000-8000-000000000022",
  name: "Anna Lind",
  email: "anna.lind.ext@partner.se",
};
const SARA: Teammate = {
  id: "00000000-0000-4000-8000-000000000023",
  name: "Sara Holm",
  email: "sara.holm@shop.se",
};

function Page({ items }: { items: Parameters<typeof WorkItemPage>[0]["items"] }) {
  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  return (
    <Claude value={{ sessions: [], onStart: () => {}, onSession: () => {} }}>
      <WorkItemPage
        item={{ organization: "shop", id: 9012, title: "Retry card payments" }}
        from="My work"
        items={items}
        now={Date.parse("2026-12-22T12:00:00Z")}
        onBack={vi.fn()}
        onOpen={vi.fn()}
        drafting={{ draft, onDraft: setDraft, onLate: vi.fn() }}
        editing={undefined}
        onEditing={vi.fn()}
        onSettings={vi.fn()}
        {...ONLINE}
      />
    </Claude>
  );
}

describe("duplicate display names in @ mentions and Split", () => {
  it("resolves colliding names by explicit pick, falls back to a sole person on the item, and reports ambiguity otherwise", () => {
    const people = [ANNA_SHOP, ANNA_PARTNER, SARA];
    // Neither Anna is picked or on the item: ambiguous, mentions nobody.
    expect(mentionsIn("Ask @Anna Lind", people)).toEqual([]);
    expect(ambiguousMentionsIn("Ask @Anna Lind", people)).toEqual([{ name: "Anna Lind", count: 2 }]);
    // Explicit pick resolves to the exact chosen id.
    const picked = new Map([["anna lind", ANNA_PARTNER.id]]);
    expect(mentionsIn("Ask @Anna Lind", people, picked)).toEqual([{ id: ANNA_PARTNER.id, name: "Anna Lind", at: 4 }]);
    expect(ambiguousMentionsIn("Ask @Anna Lind", people, picked)).toEqual([]);
    // Without a pick, a sole matching person already on the item wins.
    const own = new Set([ANNA_SHOP.id]);
    expect(mentionsIn("Ask @Anna Lind", people, undefined, own)).toEqual([
      { id: ANNA_SHOP.id, name: "Anna Lind", at: 4 },
    ]);
  });

  it("shows both colliding teammates with email in @ mentions, confirms the picked address, and explains unpicked ambiguity", async () => {
    const sent: ReplyTo[] = [];
    const item = details(9012, { comments: [], createdBy: { name: "Sam", you: true }, assigned: null });
    const items = {
      known: vi.fn(async () => null),
      read: vi.fn(async () => item),
      start: vi.fn(),
      picture: vi.fn(),
      organizations: vi.fn(),
      states: vi.fn(),
      sprints: vi.fn(),
      teammates: vi.fn(async () => [ANNA_SHOP, ANNA_PARTNER, SARA]),
      people: vi.fn(async () => [ANNA_SHOP, ANNA_PARTNER, SARA]),
      linkables: vi.fn(async () => []),
      move: vi.fn(),
      split: vi.fn(),
      createTasks: vi.fn(),
      link: vi.fn(),
      draft: vi.fn(),
      sumUp: vi.fn(),
      edit: vi.fn(),
      comment: vi.fn(async (_key, reply: ReplyTo) => {
        sent.push(reply);
        return { state: "sent" as const };
      }),
      check: vi.fn(),
      history: vi.fn(),
    };
    render(<Page items={items} />);
    const box = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Write to the team on #9012" });
    box.focus();
    fireEvent.compositionStart(box);
    fireEvent.change(box, { target: { value: "@Anna" } });
    await waitFor(() => expect(items.people).toHaveBeenCalled());
    box.setSelectionRange(5, 5);
    fireEvent.compositionEnd(box);
    // Both colliding Annas appear with their emails; unique Sara does not show email.
    expect(await screen.findByText("anna.lind@shop.se")).toBeTruthy();
    const partnerEmail = screen.getByText("anna.lind.ext@partner.se");
    expect(partnerEmail).toBeTruthy();
    expect(screen.queryByText("sara.holm@shop.se")).toBeNull();

    // Picking the partner Anna resolves to ANNA_PARTNER and confirms the address on the Send sheet.
    fireEvent.click(partnerEmail);
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("@Anna Lind (anna.lind.ext@partner.se)");
    fireEvent.keyDown(dialog, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.mentions).toEqual([{ id: ANNA_PARTNER.id, name: "Anna Lind", at: 0 }]);
  });

  it("explains ambiguity on the Send sheet when a colliding name is typed without picking", async () => {
    const item = details(9012, { comments: [], createdBy: { name: "Sam", you: true }, assigned: null });
    const items = {
      known: vi.fn(async () => null),
      read: vi.fn(async () => item),
      start: vi.fn(),
      picture: vi.fn(),
      organizations: vi.fn(),
      states: vi.fn(),
      sprints: vi.fn(),
      teammates: vi.fn(async () => [ANNA_SHOP, ANNA_PARTNER, SARA]),
      people: vi.fn(async () => [ANNA_SHOP, ANNA_PARTNER, SARA]),
      linkables: vi.fn(async () => []),
      move: vi.fn(),
      split: vi.fn(),
      createTasks: vi.fn(),
      link: vi.fn(),
      draft: vi.fn(),
      sumUp: vi.fn(),
      edit: vi.fn(),
      comment: vi.fn(async () => ({ state: "sent" as const })),
      check: vi.fn(),
      history: vi.fn(),
    };
    render(<Page items={items} />);
    const box = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Write to the team on #9012" });
    fireEvent.change(box, { target: { value: "Ask @Anna Lind" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog.textContent).toContain("@Anna Lind matches 2 people — pick one from the @ list"));
  });

  it("shows email only for colliding names in the Split assignee picker", async () => {
    const items = {
      read: vi.fn(async () => details(9012)),
      teammates: vi.fn(async () => [ANNA_SHOP, ANNA_PARTNER, SARA]),
      split: vi.fn(async () => ({ tasks: [{ title: "Add tests", hours: 2 }], like: [] })),
      createTasks: vi.fn(),
    };
    render(
      <TasksSheet
        item={{ organization: "shop", id: 9012, title: "Retry card payments" }}
        items={items as never}
        found={{
          sprint: "Payments\\Sprint 50",
          children: [],
          like: [],
          rows: [{ key: 0, on: true, title: "Add tests", hours: "2", who: null }],
        }}
        onFound={vi.fn()}
        onChanged={vi.fn()}
        onLate={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const select = await screen.findByRole("combobox", { name: /Who gets/ });
    await waitFor(() => {
      const options = [...select.querySelectorAll("option")].map((o) => o.textContent);
      expect(options).toEqual([
        "Nobody",
        "Anna Lind (anna.lind@shop.se)",
        "Anna Lind (anna.lind.ext@partner.se)",
        "Sara Holm",
      ]);
    });
  });
});
