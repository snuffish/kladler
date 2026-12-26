// What the chat's receipt and the subagents panel share: the session's agents, and how each is named and acted on.

import type { SubagentInfo } from "@moonvane/core/protocol";
import { createContext, useEffect, useState } from "react";
import type { MenuAction } from "../../ui/components/Menu.js";

export interface SessionAgents {
  list: readonly SubagentInfo[];
  /** The agents with a card waiting for the user. */
  asking: ReadonlySet<string>;
  stop: ((id: string) => void) | undefined;
  /** Opens the panel on an agent. */
  open: (id: string) => void;
}

/** The session's agents, for the receipt's rows; null where none can be shown, as in a finished chat. */
export const AgentsContext = createContext<SessionAgents | null>(null);

/** Re-renders every second while `on`, for the times. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** How many of a session's agents work now. */
export const agentsAtWork = (list: readonly SubagentInfo[]): number =>
  list.filter((a) => a.status === "running").length;

/** `Explore · Find the auth code`, or just the description. */
export const agentTitle = (s: SubagentInfo) => [s.agentType, s.description].filter(Boolean).join(" · ") || "Subagent";

/** The latest tool call, as `Read · src/app.ts`. */
export function lastTool(s: SubagentInfo): string | null {
  const step = s.steps.findLast((st) => st.kind === "tool");
  return step?.kind === "tool" ? `${step.name} · ${step.detail}` : null;
}

/** The right-click menu of board B2 for an agent: Open, as its click does, and Stop where it runs and can be stopped. */
export function agentMenu(s: SubagentInfo, open: MenuAction, stop: ((id: string) => void) | undefined): MenuAction[][] {
  return [[open, ...(stop && s.status === "running" ? [{ label: "Stop", onSelect: () => stop(s.id) }] : [])]];
}
