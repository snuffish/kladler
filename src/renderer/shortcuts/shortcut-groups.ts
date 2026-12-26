// Every key the window has, as the `?` sheet and Settings › Keyboard list them. Apart from `keys.ts`, so the window's first
// paint doesn't load a list it doesn't show.

import type { KeyMap } from "../../shared/key-map.js";
import { fuzzyScore } from "../fuzzy.js";
import { altKey, keyLabel, leaderGroups, modKey, type ShortcutScope, startsHereKey } from "../keys.js";

/** One row of the shortcuts sheet. */
export interface Shortcut {
  keys: string;
  name: string;
}

/** A tab of the shortcuts sheet: where its keys work. */
export interface ShortcutGroup {
  title: ShortcutScope | "Space";
  rows: Shortcut[];
  /** Optional heading inserted before `rows[from]`, such as "PR only" inside Review. */
  sub?: { title: string; from: number };
}

/**
 * Every key the window has, by where it works, with the session view's native surface keys and the leader, hint and
 * command line keys as the key map binds them.
 */
export function shortcutGroups(mac: boolean, surface: readonly Shortcut[], keys: KeyMap): ShortcutGroup[] {
  const sharedReview: Shortcut[] = [
    { keys: "J / K", name: "Next or previous change, across the files, in Review and Cloud review" },
    { keys: "[ / ]", name: "Previous or next file, in Review and Cloud review" },
    {
      keys: "V",
      name: "Mark the file viewed: the one the focus is in, else the next not viewed; in the file list, also all in a folder or chapter",
    },
    {
      keys: "↑ ↓ ← →",
      name: "Move in the file list: → opens a folder or goes into it, ← folds it or goes to the one it is in",
    },
    { keys: "Home / End", name: "Go to the file list's first or last row" },
    { keys: "↵", name: "Go to the file in the diffs, or open or fold the folder or chapter, in the file list" },
    { keys: "/", name: "Filter the files; ↓ goes into the list, ↵ to the first match, Esc clears" },
    {
      keys: modKey(mac, "P"),
      name: "Filter the files too, in a session's Review, Cloud review and your own pull request",
    },
    { keys: modKey(mac, "B"), name: "Hide or show the file tree" },
    {
      keys: "C",
      name: "Comment on the code selected in the diff, on the cursor's line, or on Overview's step",
    },
    { keys: "↑ ↓ ← →", name: "Move the cursor in the diff's code; with ⇧, select" },
    { keys: "⇥ / ⇧⇥", name: "Take the cursor to Split's new side, or back to its old one" },
    { keys: modKey(mac, "G"), name: "Suggest a change to the new lines, in a comment box" },
    { keys: "W", name: "Wrap the file's diff lines, or unwrap them" },
    { keys: "R", name: "Show the newest, once files have changed under a session's Review" },
    { keys: modKey(mac, "L"), name: "Go to the chat's message box, in a session's Review" },
    { keys: modKey(mac, "↵"), name: "Approve the changes, in a session's Review" },
    { keys: modKey(mac, "↵", true), name: "Request changes, in a session's Review" },
  ];
  const prOnly: Shortcut[] = [
    {
      keys: modKey(mac, "P"),
      name: "Go to a file of the review, a symbol it adds or changes (@), or a line of the open file (:)",
    },
    { keys: "N", name: "Go to Claude's next suggestion" },
    { keys: "A", name: "Add the suggestion to your review" },
    { keys: "E", name: "Edit the suggestion before you add it" },
    { keys: "X", name: "Discard the suggestion; in Threads, resolve the thread" },
    { keys: "↵", name: "Comment on the selection or the cursor's line" },
    {
      keys: modKey(mac, "L"),
      name: "Ask Claude about the lines selected in the diff, in a box under them, or with none about the pull request; in that box, ask more",
    },
    { keys: "C", name: "Turn Claude's answer in that box into your comment on the lines" },
    { keys: modKey(mac, "\\"), name: "Hide or show the context rail" },
    {
      keys: modKey(mac, "↵", true),
      name: `Finish review: your drafts, your vote and Post (${modKey(mac, "↵")} too)`,
    },
    { keys: "Esc", name: "Back to the pull requests; in zen mode, out of it first" },
    { keys: "⇧C", name: "Go to the open chapter in the file tree, in Files" },
    { keys: "]] / [[", name: "Open the next or previous chapter in the file tree" },
    { keys: "]c / [c", name: "Next or previous change, across the files" },
    { keys: "]t / [t", name: "Next or previous thread" },
    { keys: "]s / [s", name: "Next or previous suggestion of Claude's" },
    { keys: "]f / [f", name: "Next or previous file" },
    { keys: "gg / G", name: "Top or bottom of the file the focus is in" },
    { keys: "gd", name: "Peek at the definition of a name in the diff; again, of the next name on the line" },
    { keys: "↵ / ⇧↵", name: "In a peek, go to the definition, or list the name's uses in the pull request" },
    { keys: "zc / zo", name: "Fold or open the change the focus is in" },
    { keys: "⇧Z", name: "Zen mode: hide the sidebar, the file tree and the context rail, or show them again" },
    { keys: "[ / ]", name: "Step through the filters, in Threads" },
    { keys: "↵", name: "Open the step or the file in Files, in Overview" },
    {
      keys: "J / K",
      name: "Move through the threads, the pushes in Iterations, or the steps or files in Overview",
    },
    { keys: "N", name: "Show only what was pushed since you looked, in Overview" },
    { keys: "S", name: "Start with the riskiest file, or go on where you left off, in Overview" },
    {
      keys: "R",
      name: "Reply to the thread, in Threads; have Claude read again, in Overview after its read failed",
    },
    { keys: "↵", name: "Show the thread in Files, in Threads; open the pushes in Files, in Iterations" },
    { keys: "F / T", name: "Pick the pushes to compare from and to, in Iterations" },
    { keys: "A", name: "Show every change again, in Iterations" },
    { keys: modKey(mac, "R", true), name: "Ask for re-review, on your own pull request" },
    { keys: "N / J / K", name: "Move to the next or previous open thread, on your own pull request" },
    { keys: "R", name: "Reply to the picked thread, on your own pull request" },
    { keys: "↵", name: "Act on the picked thread, on your own pull request" },
  ];
  return [
    {
      title: "Everywhere",
      rows: [
        { keys: modKey(mac, "K"), name: "Jump with the palette" },
        {
          keys: modKey(mac, "F"),
          name: "Find in what you are looking at; ↵ goes to the next match, ⇧↵ to the previous one, Esc closes",
        },
        { keys: modKey(mac, "N"), name: "Start a session" },
        { keys: modKey(mac, "N", true), name: "Show home, where a session starts" },
        { keys: modKey(mac, "O"), name: "Pick or choose a folder, on home" },
        { keys: modKey(mac, "O", true), name: "Resume a CLI session, on home" },
        { keys: modKey(mac, "T"), name: "Pick New worktree on home, or take it off" },
        { keys: startsHereKey(mac), name: "Start a session in the shown session's folder" },
        { keys: modKey(mac, "0"), name: "Show Needs you" },
        { keys: modKey(mac, "P", true), name: "Show pull requests" },
        { keys: modKey(mac, "D", true), name: "Show your work in DevOps" },
        { keys: modKey(mac, "J"), name: "Go to the next card that waits" },
        { keys: mac ? "⌥⌘J" : "CtrlAltJ", name: "Go to the next card that waits, from any app" },
        { keys: modKey(mac, "Y"), name: "Show History" },
        { keys: modKey(mac, "↵"), name: "Continue a past session or handoff, in History" },
        { keys: modKey(mac, "1–9"), name: "Show workspace 1 to 9" },
        { keys: modKey(mac, "B", true), name: "Fold the sidebar to a rail of icons, or unfold it" },
        { keys: `${modKey(mac, "+")} / ${modKey(mac, "−")}`, name: "Zoom the whole app in or out" },
        { keys: modKey(mac, ","), name: "Open Settings" },
        { keys: "F1", name: "Open the Tour" },
        { keys: "← / →", name: "Go to a demonstration's step before or the next one, in the Tour" },
        { keys: "↵", name: "Play a demonstration again, in the Tour" },
        { keys: "G", name: "Open the place where the feature is, in the Tour" },
        { keys: "?", name: "Show keyboard shortcuts" },
        {
          keys: "⇥ / ⇧⇥",
          name: "Step through the tabs or filters: the palette, the shortcuts sheet, History, DevOps, the pull requests and a pull request's review",
        },
        { keys: "⇧F10 / Menu", name: "Open the right-click menu for the focused row" },
        { keys: "Esc", name: "Leave the text field" },
        { keys: "J / K", name: "Move through the list: the sidebar, History, pull requests, DevOps" },
        { keys: "gg / G", name: "Go to the list's first or last row" },
        { keys: "L / H", name: "Step into a workspace's sessions in the sidebar or History's preview, or back out" },
        { keys: "V / S / T", name: "Place the sidebar's session beside, below or as a tab of the shown one" },
        { keys: "D", name: "Show the diff since you looked, on a sidebar row that counts one" },
        { keys: "W", name: "Wrap the code block the focus is in" },
        { keys: "↵", name: "Open the code block the focus is in, large" },
        { keys: keyLabel(keys.leader), name: "Show the keys that can follow, at the view's foot" },
        { keys: keyLabel(keys.hints), name: "Label what you can click; type a label to click it" },
        { keys: keyLabel(keys.command), name: "Open the command line at the status bar" },
      ],
    },
    {
      title: "Needs you",
      rows: [
        {
          keys: modKey(mac, "↵"),
          name: "Answer the open card: allow, trust and load, send, start a coordinator's sessions, or fix a failed build in a session",
        },
        { keys: "↵", name: "Deny, from the note" },
        { keys: "J / K", name: "Open the next or previous card, or move through the quiet rows when no card is open" },
        { keys: "S", name: "Skip to the next card" },
        { keys: "O", name: "Open the log of the open failed build" },
        { keys: "E", name: "Edit the briefs a coordinator proposes, or show all of a long change" },
        { keys: "1–9", name: "Pick a question's option" },
        { keys: "⇧R", name: "Pick the recommended option" },
        { keys: "U", name: "Undo the last answer while it waits to send" },
        { keys: "X", name: "Not now, to a mention" },
        { keys: "/", name: "Go to the filters" },
      ],
    },
    {
      title: "PRs",
      rows: [
        { keys: "↵", name: "Start the review, or work through the comments on your own" },
        { keys: "A", name: "Review the whole pull request, where ↵ shows only what was pushed since your review" },
        { keys: "N", name: "Go to the next one to review" },
        { keys: "V", name: "Open View: group, sort, and what to leave out; ⌫ in it has everything back" },
        { keys: "/", name: "Find a pull request; ↑ and ↓ move among them, ↵ goes to one, Esc clears" },
        {
          keys: "R",
          name: "Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed",
        },
        {
          keys: "S",
          name: "Have Claude start on what is in the way of your own: a conflict, a failed build or comments",
        },
        { keys: "M", name: "Merge your own that is ready, once you confirm it" },
        { keys: "L / H", name: "Open the row or folded group, or close the row, then fold its group" },
        { keys: "Esc", name: "Go back to the work item or session whose link led here" },
      ],
    },
    {
      title: "Session",
      rows: [
        { keys: modKey(mac, "R", true), name: "Show the Review tab, or the session" },
        { keys: modKey(mac, "R"), name: "Rename the session" },
        { keys: modKey(mac, "D"), name: "Mark the session done, or not done" },
        { keys: modKey(mac, "A", true), name: "Show the subagents" },
        { keys: modKey(mac, "H", true), name: "Hand off to a new session" },
        { keys: modKey(mac, "E", true), name: "Go on with the session in a terminal" },
        { keys: modKey(mac, "S"), name: "Save the handoff, in the handoff sheet" },
        { keys: modKey(mac, "↵"), name: "Start the next session, in the handoff sheet" },
        { keys: altKey(mac, "↵"), name: "Add a phase, in the New plan sheet" },
        { keys: `${altKey(mac, "↑")} / ${altKey(mac, "↓")}`, name: "Move the phase, in the New plan sheet" },
        { keys: modKey(mac, "S"), name: "Save the plan, in the New plan sheet" },
        { keys: modKey(mac, "↵"), name: "Draft the plan or start phase 1, in the New plan sheet" },
        { keys: modKey(mac, "."), name: "Stop every running subagent, in the subagents panel" },
        { keys: modKey(mac, "⌫"), name: "Archive the session" },
        { keys: "↵", name: "Stop the turn and archive, when Archive asks" },
        { keys: "E", name: "Archive once the turn ends, when Archive asks" },
        { keys: "Esc", name: "Keep the session, when Archive asks" },
        { keys: "↵", name: "Send the message" },
        { keys: "↑ ↓", name: "Step through messages you sent" },
        { keys: modKey(mac, "L"), name: "Focus the message box" },
        { keys: "Q", name: "Write a note on the text selected in the chat" },
        { keys: "↵", name: "Attach the note to the message" },
        { keys: modKey(mac, "↵"), name: "Send the note now, by itself" },
        { keys: modKey(mac, "."), name: "Stop Claude" },
        { keys: "R", name: "Start a session that stopped again" },
      ],
    },
    {
      title: "Coordinator",
      rows: [
        { keys: "E", name: "Edit the briefs a coordinator proposes" },
        { keys: modKey(mac, "↵"), name: "Start the sessions a coordinator proposes" },
        { keys: "↵", name: "Reply to the session that asks, or open the one shown, under a coordinator's turn" },
        { keys: "⇧R", name: "Make a standing rule of a session's question, under a coordinator's turn" },
        { keys: "⇧L", name: "Raise the share of the 5-hour window for today, under a coordinator's turn" },
        { keys: "U", name: "Take back what a coordinator decided last without you" },
        { keys: "↵", name: "Stop the session that works on it, when Take back asks" },
        { keys: "E", name: "Let that session end its turn first, when Take back asks" },
        { keys: "Esc", name: "Don't take it back, when Take back asks" },
        { keys: "⇧A", name: "Add a folder a coordinator works in" },
        { keys: "A", name: "Add a standing rule, on a coordinator's Rules" },
        { keys: modKey(mac, "↵"), name: "Open Landing, once all of a coordinator's sessions are done" },
        { keys: modKey(mac, "↵"), name: "Push a coordinator's sessions in this order, on its Landing" },
        { keys: "J / K", name: "Move the picked session down or up the order, on a coordinator's Landing" },
        { keys: "C", name: "Commit what a session left uncommitted, on a coordinator's Landing" },
        { keys: "E", name: "Edit the note you are on, on a coordinator's Notes" },
        { keys: "N", name: "Write a note, on a coordinator's Notes" },
      ],
    },
    {
      title: "Surface",
      rows: [...surface],
    },
    {
      title: "Review",
      rows: [...sharedReview, ...prOnly],
      sub: { title: "PR only", from: sharedReview.length },
    },
    {
      title: "DevOps",
      rows: [
        { keys: "↵", name: "Open the work item" },
        {
          keys: "S",
          name: "Start a session from the work item, fix its failed build, or go to the session that is open",
        },
        { keys: "R", name: "Write in the discussion, on a work item's page and in Threads" },
        { keys: "@", name: "Name someone, in a comment on a work item" },
        { keys: "#", name: "Link a work item, in a comment on one" },
        { keys: "!", name: "Link a pull request, in a comment on a work item" },
        { keys: "M", name: "Move the work item to another state or sprint, from its page or the board" },
        { keys: "D", name: "Have Claude draft a reply, in Threads" },
        { keys: "P", name: "Show or hide the earlier messages of a long discussion, in Threads" },
        { keys: "E", name: "Edit Claude's draft, on a work item's page and in Threads" },
        { keys: "I", name: "Edit the text of the work item, on its page" },
        {
          keys: "→ / ←",
          name: "Open the next part of a long description on a work item's page, or fold the last one; with ⇧, all of them",
        },
        { keys: "⇥ / ⇧⇥", name: "Step between My work, Sprint, Threads and All items" },
        { keys: "N", name: "Go to the next discussion that waits for you, in Threads" },
        {
          keys: "X",
          name: "Say Not now to the discussion that waits for you, or take that back, in Threads and on a work item's page",
        },
        { keys: "PgUp / PgDn", name: "Scroll the picked discussion, in Threads" },
        { keys: "Esc", name: "Leave the work item for what it was opened from" },
        { keys: "C", name: "Have Claude check a work item's acceptance criteria against its pull request" },
        { keys: "D", name: "Show or hide a work item's details, in a narrow window" },
        { keys: "H", name: "Show or hide a work item's history, on its page" },
        { keys: "U", name: "Write your stand-up, in My work" },
        { keys: "O", name: "Open the log of the failed build, in My work and on a work item's page" },
        { keys: "L / H", name: "Open a row in place, or close it, in My work" },
        { keys: "Y", name: "Keep the open item that nobody has touched for over a month, in My work" },
        { keys: "B / X", name: "Move that item to the backlog, or close it, on a sheet you send" },
        { keys: "W", name: "Open the waiting changes sheet (Outbox), when changes wait to go out" },
        { keys: "T", name: "Have Claude suggest the tasks of an item that has none, in Sprint" },
        { keys: "B", name: "Show the sprint as a board, or as a list, in Sprint" },
        { keys: "H / L", name: "Go to the column on the left or right, on the board" },
        { keys: "[ / ]", name: "Go to the sprint before or after, in Sprint" },
        { keys: "V", name: "Group the sprint and pick what it shows, in Sprint" },
        { keys: "/", name: "Go to the find field, in All items or from a sprint without items" },
        { keys: "V", name: "Pick the order and whether done items show, in All items" },
        {
          keys: modKey(mac, "R"),
          name: "Read your work, the sprint, your discussions, all items or the open work item from Azure DevOps again",
        },
      ],
    },
    {
      title: "Space",
      rows: [
        ...leaderGroups(mac, true, true, true).flatMap((g) =>
          g.rows.map((r) => ({ keys: r.key.toUpperCase(), name: r.name })),
        ),
        { keys: "W H / J / K / L", name: "Focus the pane that way" },
        { keys: "W ⇧H / ⇧J / ⇧K / ⇧L", name: "Move the session to that side of the layout" },
        { keys: "W M H / J / K / L", name: "Move the session into the pane that way, as a tab" },
        { keys: "W V / S", name: "Split the pane's tab out to the right, or below" },
        { keys: "W X", name: "Move the session to a row of its own" },
        { keys: "W =", name: "Even out the pane sizes" },
        { keys: "W Z", name: "Maximize the pane, or restore it" },
        { keys: "W F", name: "Maximize the stage or the plan beside the chat, or restore it" },
      ],
    },
  ];
}

/**
 * The groups with only the rows whose name or keys fuzzy-match `query` (see fuzzyScore), best first in each group and
 * under its `sub` heading; what is left empty goes.
 */
export function findShortcuts(groups: readonly ShortcutGroup[], query: string): ShortcutGroup[] {
  if (!query.trim()) return [...groups];
  const matches = (rows: Shortcut[]) =>
    rows
      .flatMap((r) => {
        const score = fuzzyScore(query, [r.name, r.keys]);
        return score === null ? [] : [{ r, score }];
      })
      .sort((a, b) => b.score - a.score)
      .map(({ r }) => r);
  return groups
    .map(({ sub, ...g }) => {
      if (!sub) return { ...g, rows: matches(g.rows) };
      const own = matches(g.rows.slice(0, sub.from));
      const rest = matches(g.rows.slice(sub.from));
      return {
        ...g,
        rows: [...own, ...rest],
        ...(rest.length > 0 && { sub: { title: sub.title, from: own.length } }),
      };
    })
    .filter((g) => g.rows.length > 0);
}
