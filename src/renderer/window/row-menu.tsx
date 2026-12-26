import type { ComponentProps } from "react";
import { ContextMenu, type MenuAction, type MenuSubmenu } from "../../ui/components/Menu.js";
import { type Chips, useKeys } from "../bound-keys.js";
import type { SessionEntry } from "./Window.js";

/** What a session's right-click menu and row do to the session with this id, which may not be the one shown. */
export interface RowActions {
  /** A new session in the session's folder, as ⌥⌘N does for the shown one. */
  newIn: (id: string) => void;
  rename: (id: string) => void;
  /** Review, on what changed in the session's folder since you looked at it. */
  diffSince: (id: string) => void;
  /** Review, on one file of the session's branch: where its work would conflict with another session's. */
  reviewFile: (id: string, path: string) => void;
  markDone: (id: string) => void;
  handOff: (id: string) => void;
  runPlan: (id: string) => void;
  backToCli: (id: string) => void;
  archive: (id: string) => void;
  /** Opens claude.ai for a cloud session. */
  openCloud: (id: string) => void;
  /** Brings a cloud session home to a local session. */
  bringHome: (id: string) => void;
  /** Pins the session's workspace, or takes its pin off. */
  pin: (id: string, on: boolean) => void;
}

interface MenuContext {
  chips: Chips;
  /** Settings › Vim's Vim keys: V, S and T place a session only with them on. */
  vimKeys: boolean;
  /** Whether the session's workspace is pinned; absent outside the sidebar, whose rows a pin orders. */
  pinned?: boolean;
  actions: RowActions;
  /** v, s or t on the session's row: beside, below or as a tab of the shown session's pane. */
  onPlace: (session: string, key: "v" | "s" | "t") => void;
}

/** The groups of board B1 for one session: start, the session's own actions, place, archive. */
export function sessionMenu(s: SessionEntry, c: MenuContext): (MenuAction | MenuSubmenu)[][] {
  const { chips, vimKeys, actions } = c;
  if (s.cloud)
    return [
      [
        { label: "Open on claude.ai", onSelect: () => actions.openCloud(s.id) },
        ...(s.bringsHome ? [{ label: "Bring home", onSelect: () => actions.bringHome(s.id) }] : []),
      ],
      [
        {
          label: "Remove the row",
          keys: chips("session.archive"),
          destructive: true,
          onSelect: () => actions.archive(s.id),
        },
      ],
    ];
  const place = (label: string, key: "v" | "s" | "t"): MenuAction => ({
    label,
    ...(vimKeys ? { keys: key.toUpperCase() } : {}),
    onSelect: () => c.onPlace(s.id, key),
  });
  const done: MenuAction = {
    label: s.done ? "Mark not done" : "Mark done",
    keys: chips("session.done"),
    disabled: s.queued === true,
    onSelect: () => actions.markDone(s.id),
  };
  const { pinned } = c;
  const pin: MenuAction[] =
    pinned === undefined
      ? []
      : [{ label: pinned ? "Unpin workspace" : "Pin workspace", onSelect: () => actions.pin(s.id, !pinned) }];
  const end: (MenuAction | MenuSubmenu)[][] = [
    [
      {
        label: "Place in this workspace",
        items: [place("Beside", "v"), place("Below", "s"), place("As a tab", "t")],
      },
      ...pin,
    ],
    [{ label: "Archive", keys: chips("session.archive"), destructive: true, onSelect: () => actions.archive(s.id) }],
  ];
  // A review can't be renamed, and the rest would open a teammate's code in a session that writes.
  if (s.pull) return [[done], ...end];
  return [
    [{ label: "New session in this folder", keys: chips("window.sessionHere"), onSelect: () => actions.newIn(s.id) }],
    [
      { label: "Rename", keys: chips("session.rename"), onSelect: () => actions.rename(s.id) },
      done,
      {
        label: "Hand off…",
        keys: chips("session.handoff"),
        disabled: s.starting === true || s.coordinator === true || s.queued === true,
        onSelect: () => actions.handOff(s.id),
      },
      {
        label: "Run as phases…",
        disabled: s.readOnly === true || s.coordinator === true || s.queued === true,
        onSelect: () => actions.runPlan(s.id),
      },
      {
        label: "Back to CLI",
        keys: chips("session.terminal"),
        disabled: s.stopped === true || s.coordinator === true,
        onSelect: () => actions.backToCli(s.id),
      },
    ],
    ...end,
  ];
}

/** The area a session's right-click menu opens on, headed by the session's ring, name and folder. */
export function RowMenu({
  session,
  mac,
  vimKeys,
  pinned,
  actions,
  onPlace,
  ...area
}: Omit<MenuContext, "chips"> & { mac: boolean; session: SessionEntry } & Omit<
    ComponentProps<typeof ContextMenu>,
    "top" | "groups"
  >) {
  const chips = useKeys(mac);
  return (
    <ContextMenu
      top={{ kind: "header", ring: session.ring, name: session.name, folder: session.path }}
      groups={sessionMenu(session, { chips, vimKeys, actions, onPlace, ...(pinned === undefined ? {} : { pinned }) })}
      {...area}
    />
  );
}
