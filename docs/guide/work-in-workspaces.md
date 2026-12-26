# Work in workspaces

Keep sessions that belong together side by side. Each row of the sidebar's WORKSPACES is a workspace: one session
alone, a group of sessions as tabs in one pane, or a split of several panes
([decision 0026](../decisions/0026-workspaces.md)). Every session is in exactly one workspace, a new session gets a row
of its own at the end, and MoonVane keeps your workspaces across launches.

![A workspace of three panes: checkout-ui beside payment-api over webhooks, webhooks outlined as the focused pane, and the sidebar's row for it with its map of panes](images/workspace.png#gh-dark-mode-only)
![A workspace of three panes: checkout-ui beside payment-api over webhooks, webhooks outlined as the focused pane, and the sidebar's row for it with its map of panes](images/workspace-latte.png#gh-light-mode-only)

## Read the sidebar

- A workspace with one session is a session row: its name, what it is doing and its folder.
- A group leads with two stacked rings and says `group · 2`. A split leads with a small map of its panes and says
  `3 panes`. Both are named after the session they focus, with `+n` for the others.
- Hover over a group or split, or reach it with J and K, and its sessions slide out to the right. L steps into them,
  H or Esc back out, and ↵ or a click opens one.
- A coordinator's row has the sessions it started under it. ⌘1–9 counts them all as one row.
  [Work with a coordinator](work-with-a-coordinator.md) says how to start one.
- ⌘1–9 opens the session a row focuses.
- A [cloud session](run-work-in-the-cloud.md) has a row of its own before the workspaces. Once you
  [bring it home](run-work-in-the-cloud.md#bring-it-home) its row says **Brought home** and when, and the session that goes
  on with it here stands under it as **On this computer**, and moves with it. It can't be dragged.
- The button beside **WORKSPACES** sorts the rows: **Your order**, or **Recent activity**, the one where Claude last
  started or ended a turn first. ⌘1–9 follow the order you see. Rows keep still while you point at the list.
- A workspace that needs you moves to the top, whatever the order. **Pin workspace**, in a row's right-click menu, keeps
  one above even those, so its ⌘ number stays the same. **Unpin workspace** puts it back.
- Right-click a session row, or focus it and press ⇧F10, for its menu: New session in this folder (⌥⌘N), Rename,
  Mark done, Hand off…, Run as phases…, Back to CLI, Place in this workspace (beside, below or as a tab), Pin workspace and Archive.
  The same menu opens on a session in a group's slide-out and on a pane's tab. It acts on the one you opened it on, not
  the session shown, and the shown session stays as it is.
- **Back to CLI** (⇧⌘E) copies the command that goes on with the session in a terminal, and archives it here so the two
  don't write to one conversation. History (⌘Y) can reopen it. While messages wait for Claude it does nothing and says
  so.
- **Archive** (⌘⌫) asks first while Claude or one of its subagents is working: stop and archive now, archive when that
  is done, or keep the session. When nothing is working, it says when messages still wait for Claude. Archive again to drop them.
- Sessions that work in one repository, each in a worktree of its own, say when their work would collide: "Would
  conflict with Needs you groups · needs-you.ts" on both rows, with the other session's name and the first file.
  MoonVane asks git each time a session ends a turn or a branch moves, on the folders as they are, committed or not. The sessions
  aren't told, so which one gives way is yours to say. Only a coordinator hears it, for the sessions it started. Pick the line to see what that session's branch did to the
  file, in Review. A row says the same when `main` has moved under it: "Would conflict with main since PR 214 ·
  README.md". That is `main` as you last fetched it, since MoonVane doesn't fetch on its own.
- Two sessions of one name are told apart by a number: "Fix the build" and "Fix the build (2)". Rename one (⌘R) to drop it.
- A session whose turn has ended while a subagent goes on says so: "1 subagent works · 4m".

## Share a folder between sessions

Sessions in one folder share its files and its branch. Their rows then name the branch, "shop-web @ main".

- When one of them switches the branch, the others' rows say "Was main until 2m ago", and a line over the message box says
  which session did it. MoonVane tells their Claude, so it asks you before it commits there.
- "Rebase under way" means that the folder is in the middle of a rebase. Finish it or abort it before you ask for more.
- [Review](review-changes.md) splits the changes by session.

To keep two sessions out of each other's way, give one [a worktree of its own](work-in-a-new-worktree.md).

## See a workspace

Pick any session in a workspace and the window shows all its panes. Each pane has a strip of tabs, one per session,
and the pane you are in has an accent outline. Only that pane's session takes your keys; a click in another pane moves
you there.

- Click a tab to show that session in its pane.
- Drag a divider between two panes to share the space differently, or focus it with Tab and move it with the arrow
  keys. A pane keeps between 15% and 85% of the space it shares. Double-click the divider to share it evenly.
- Drag the sidebar's edge the same way to give long names more room. A double-click puts it back.
- Drag it past its smallest width, or press ⇧⌘B, to fold the sidebar to a rail of icons on a small screen. ⇧⌘B again
  brings it back as wide as it was. In a window under 960px it is always a rail.
  Under each ring is a word of the session's name. Point at it, or reach it with J and K, to read the rest.
- **Maximize**, on a tab strip, lets that pane fill the workspace. **Restore**, or Esc, puts the panes back at the sizes
  they had. The hidden sessions go on meanwhile, and showing one of them restores the panes too.
- The button at the end of a tab strip moves the shown session out to a row of its own.

![The sidebar folded to a rail: icons, then a ring or a map of panes for each workspace with a word of its session's name under it, and a card beside the one pointed at with its name, key, state and folder](images/rail.png#gh-dark-mode-only)
![The sidebar folded to a rail: icons, then a ring or a map of panes for each workspace with a word of its session's name under it, and a card beside the one pointed at with its name, key, state and folder](images/rail-latte.png#gh-light-mode-only)

Below 960px wide the window shows only the session you picked.

## Shape a workspace by dragging

1. Drag a tab, a session row or a session from a group's slide-out.
2. Drop it on a pane. Near an edge, it splits the pane that way ("Split left", "Split right", "Split up", "Split
   down"). In the middle, it joins the pane as a tab ("Add as a tab").
3. Or drop it on another row to add it to that workspace, or on **Drop here for its own row**, under the rows, to take
   it out.

A pane whose last session leaves closes, and its neighbour takes the room.

## Shape a workspace with keys

![Space then W pressed in a workspace: the panel at the foot of the view lists the pane keys under Focus, Move to the side, Split and Pane, and the status bar names Space W and the sidebar's V, S and T](images/pane-keys.png#gh-dark-mode-only)
![Space then W pressed in a workspace: the panel at the foot of the view lists the pane keys under Focus, Move to the side, Split and Pane, and the status bar names Space W and the sidebar's V, S and T](images/pane-keys-latte.png#gh-light-mode-only)

The pane keys follow Vim's window keys ([decision 0028](../decisions/0028-pane-keys.md)). They need Settings › Vim's
Vim keys, which are on by default.

1. Press Space, then W. The panel at the foot of the view lists the pane keys.
2. Press one:

| After Space W | Does |
| --- | --- |
| H, J, K, L | Focus the pane on the left, below, above or on the right |
| ⇧H, ⇧J, ⇧K, ⇧L | Move the shown session to that whole side of the workspace, in a pane of its own |
| M, then H, J, K or L | Move the shown session into the pane that way, as a tab |
| V, S | Split the pane's shown tab out to the right, or below |
| X | Move the shown session to a row of its own |
| = | Even out the sizes of the panes |
| Z | Maximize the pane, or restore it |
| F | Maximize what stands beside the chat: the stage, or the plan when no stage shows |

In the sidebar, put focus on a session (with J and K, or L into a group's slide-out) and press V, S or T to place it
beside, below or as a tab of the pane you are in. A key that can't act says why in the status bar, such as "No pane
that way".

Every key is also in [Keyboard shortcuts](../reference/keys.md), and [Use the keyboard](use-the-keyboard.md) covers
the rest of the Vim-style keys.
