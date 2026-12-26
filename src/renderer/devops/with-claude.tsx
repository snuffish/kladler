// The sessions you work on items in, as DevOps' lists and pages show them (plan DO10): S starts one from its
// item, or goes to the one that is open.

import type { WorkItemKey } from "@moonvane/azure-devops/protocol";
import { createContext, type KeyboardEvent, type ReactNode, useContext } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import type { SessionEntry } from "../window/Window.js";
import { sessionFor } from "./groups.js";

export type WithClaude = {
  sessions: readonly SessionEntry[];
  onStart: (item: WorkItemKey) => void;
  onSession: (id: string) => void;
  /** Whether Settings allows Claude to read discussions; defaults to true when absent. */
  readDiscussions?: boolean;
};

export const Claude = createContext<WithClaude | null>(null);

export function useClaude(): WithClaude {
  const claude = useContext(Claude);
  if (!claude) throw new Error("DevOps' lists need Claude's sessions around them.");
  return claude;
}

/** Goes to the session that is open for an item, else prepares one. */
export function useStart() {
  const { sessions, onStart, onSession } = useClaude();
  return ({ organization, id }: WorkItemKey) => {
    const session = sessionFor({ organization, id }, sessions);
    if (session) onSession(session.id);
    else onStart({ organization, id });
  };
}

/** S on a row. */
export function useStartKey() {
  const start = useStart();
  return (item: WorkItemKey) => (e: KeyboardEvent) => {
    if (e.key !== "s" || e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    start(item);
  };
}

/** The item page's first button, which does what S does. */
export function StartButton({ item }: { item: WorkItemKey }) {
  const start = useStart();
  const open = sessionFor(item, useClaude().sessions);
  return (
    <Button variant="primary" kbd="S" onClick={() => start(item)}>
      {open ? "Go to the session" : "Start with Claude"}
    </Button>
  );
}

/** An item's mark in a list: the ring of the session that is open for it, else `children`, which are read out beside the ring. */
export function ItemMark({ item, children }: { item: WorkItemKey; children: ReactNode }) {
  const session = sessionFor(item, useClaude().sessions);
  if (!session) return children;
  return (
    <>
      <StatusRing state={session.ring} size={14} />
      <span className="kd-sr-only">
        {children} Session: {session.status}
      </span>
    </>
  );
}

/** What an item's session does now, which opens it. */
export function OpenSession({ session }: { session: SessionEntry }) {
  const { onSession } = useClaude();
  return (
    <button type="button" className="kd-work-session" onClick={() => onSession(session.id)}>
      {session.status} in “{session.name}”
    </button>
  );
}
