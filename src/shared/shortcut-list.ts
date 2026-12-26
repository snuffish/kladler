// Every key the window has, by where it works: what the `?` sheet and Settings › Keyboard list, and what a conflict is
// checked against. Loads with those two, not with the window.

import type { ShortcutId } from "./default-keys.js";
import type { KeyMap } from "./key-map.js";

/** Why a key can't be changed. */
export type Fixed = "app" | "go" | "together" | "two" | "typed";

/**
 * Where a key acts, as finely as two keys can be the same without getting in each other's way. `everywhere` is all of
 * them but `after Space`. What has the focus comes before the view around it, as a sidebar row or a code block does.
 */
type Place =
  | "everywhere"
  | "everywhere but iterations"
  | "after Space"
  | "sidebar"
  | "code"
  | "home"
  | "tour"
  | "history"
  | "queue"
  | "pulls"
  | "session"
  | "subagents"
  | "handoff"
  | "plan"
  | "archive"
  | "coordinator"
  | "take back"
  | "rules"
  | "landing"
  | "notes"
  | "review"
  | "cloud review"
  | "files"
  | "overview"
  | "threads"
  | "iterations"
  | "own pull"
  | "answer"
  | "my work"
  | "sprint"
  | "all items"
  | "discussions"
  | "work item";

/** One row: a shortcut you can change, by its id, or a fixed key as the Mac writes it, with why. */
export type Row = {
  name: string;
  at: readonly Place[];
} & ({ id: ShortcutId; keys?: undefined } | { id?: undefined; keys: string; why: Fixed; holds: readonly string[] });

/** A tab of the `?` sheet and of Settings › Keyboard. */
export type Tab =
  "Everywhere" | "Needs you" | "PRs" | "Session" | "Coordinator" | "Surface" | "Review" | "DevOps" | "Space";

const NAMED: Record<string, string> = {
  "↵": "Enter",
  "⇥": "Tab",
  Esc: "Escape",
  "↑": "ArrowUp",
  "↓": "ArrowDown",
  "←": "ArrowLeft",
  "→": "ArrowRight",
  PgUp: "PageUp",
  PgDn: "PageDown",
  Menu: "ContextMenu",
  "−": "-",
};

/** The keys a fixed row's text names, as `keys.json` writes them. Of two keys one after the other, the first. */
function heldBy(text: string): string[] {
  if (text.startsWith("W ")) return ["W"];
  return text.split(/ \/ | /).flatMap((one) => {
    const mods = one.match(/^[⌥⇧⌘]*/)?.[0] ?? "";
    const key = one.slice(mods.length);
    const [mod, alt, shift] = [mods.includes("⌘"), mods.includes("⌥"), mods.includes("⇧")];
    const before = `${mod ? "Mod+" : ""}${alt ? "Alt+" : ""}${shift ? "Shift+" : ""}`;
    if (key === "1–9") return [..."123456789"].map((digit) => before + digit);
    const isName = key in NAMED || /^(F\d+|Home|End)$/.test(key);
    return [before + (isName ? (NAMED[key] ?? key) : key.charAt(0).toUpperCase())];
  });
}

const change = (id: ShortcutId, name: string, at: readonly Place[]): Row => ({ id, name, at });
/** `holds`: the keys it takes, where its text doesn't say them all. */
const fixed = (
  why: Fixed,
  keys: string,
  name: string,
  at: readonly Place[],
  holds: readonly string[] = why === "typed" ? [] : heldBy(keys),
): Row => ({ keys, name, at, why, holds });

const EVERYWHERE = ["everywhere"] as const;
const DEVOPS = ["my work", "sprint", "all items", "discussions", "work item"] as const;
const COORDINATOR = ["coordinator", "rules", "landing", "notes"] as const;
/** Where a key acts on the shown session: its chat, its Review tab, and the sidebar beside them. */
const SESSION = ["session", "review", "sidebar", ...COORDINATOR] as const;
const DIFFS = ["review", "cloud review", "files", "own pull"] as const;
const PULL = ["files", "overview", "threads", "iterations"] as const;
const LISTS = ["sidebar", "history", "pulls", ...DEVOPS] as const;
/** G is ⇧G, the last row or line, and g waits for another. */
const ENDS = ["G", "Shift+G"];

const everywhere: Row[] = [
  change("window.palette", "Jump with the palette", EVERYWHERE),
  change(
    "window.find",
    "Find in what you are looking at; ↵ goes to the next match, ⇧↵ to the previous one, Esc closes",
    EVERYWHERE,
  ),
  change("window.newSession", "Start a session", EVERYWHERE),
  change("window.home", "Show home, where a session starts", EVERYWHERE),
  change("home.folder", "Pick or choose a folder, on home", ["home"]),
  change("home.resume", "Resume a CLI session, on home", ["home"]),
  change("home.worktree", "Pick New worktree on home, or take it off", ["home"]),
  change("window.sessionHere", "Start a session in the shown session's folder", EVERYWHERE),
  change("window.needsYou", "Show Needs you", EVERYWHERE),
  change("window.pulls", "Show pull requests", EVERYWHERE),
  change("window.devops", "Show your work in DevOps", EVERYWHERE),
  change("window.nextCard", "Go to the next card that waits", EVERYWHERE),
  change("window.nextCardAnywhere", "Go to the next card that waits, from any app", EVERYWHERE),
  change("window.history", "Show History", EVERYWHERE),
  fixed("go", "⌘↵", "Continue a past session or handoff, in History", ["history"]),
  fixed("together", "⌘1–9", "Show workspace 1 to 9", EVERYWHERE),
  change("window.sidebar", "Fold the sidebar to a rail of icons, or unfold it", EVERYWHERE),
  // Zooming in takes = too, which is + without ⇧ on a US keyboard.
  fixed("together", "⌘+ / ⌘−", "Zoom the whole app in or out", EVERYWHERE, ["Mod++", "Mod+=", "Mod+-"]),
  change("window.settings", "Open Settings", EVERYWHERE),
  change("window.tour", "Open the Tour", EVERYWHERE),
  fixed("app", "← / →", "Go to a demonstration's step before or the next one, in the Tour", ["tour"]),
  fixed("go", "↵", "Play a demonstration again, in the Tour", ["tour"]),
  change("tour.open", "Open the place where the feature is, in the Tour", ["tour"]),
  change("window.feedback", "Send feedback", EVERYWHERE),
  change("window.shortcuts", "Show keyboard shortcuts", EVERYWHERE),
  fixed(
    "app",
    "⇥ / ⇧⇥",
    "Step through the tabs or filters: the palette, the shortcuts sheet, History, DevOps, the pull requests and a pull request's review",
    EVERYWHERE,
  ),
  fixed("app", "⇧F10 / Menu", "Open the right-click menu for the focused row", EVERYWHERE),
  fixed("app", "Esc", "Leave the text field", EVERYWHERE),
  fixed("together", "J / K", "Move through the list: the sidebar, History, pull requests, DevOps", [...LISTS, "tour"]),
  fixed("two", "gg / G", "Go to the list's first or last row", LISTS, ENDS),
  fixed("together", "L / H", "Step into a workspace's sessions in the sidebar or History's preview, or back out", [
    "sidebar",
    "history",
  ]),
  fixed("together", "V / S / T", "Place the sidebar's session beside, below or as a tab of the shown one", ["sidebar"]),
  change("sidebar.diff", "Show the diff since you looked, on a sidebar row that counts one", ["sidebar"]),
  change("code.wrap", "Wrap the code block the focus is in", ["code"]),
  fixed("go", "↵", "Open the code block the focus is in, large", ["code"]),
  change("leader", "Show the keys that can follow, at the view's foot", EVERYWHERE),
  change("hints", "Label what you can click; type a label to click it", ["everywhere but iterations"]),
  change("command", "Open the command line at the status bar", EVERYWHERE),
];

const needsYou: Row[] = [
  fixed(
    "go",
    "⌘↵",
    "Answer the open card: allow, trust and load, send, start a coordinator's sessions, or fix a failed build in a session",
    ["queue"],
  ),
  fixed("go", "↵", "Deny, from the note", ["queue"]),
  fixed("together", "J / K", "Open the next or previous card, or move through the quiet rows when no card is open", [
    "queue",
  ]),
  change("queue.skip", "Skip to the next card", ["queue"]),
  change("queue.log", "Open the log of the open failed build", ["queue"]),
  change("briefs.edit", "Edit the briefs a coordinator proposes, or show all of a long change", ["queue"]),
  fixed("together", "1–9", "Pick a question's option", ["queue"]),
  change("question.recommended", "Pick the recommended option", ["queue"]),
  change("queue.undo", "Undo the last answer while it waits to send", ["queue"]),
  change("queue.notNow", "Not now, to a mention", ["queue"]),
  change("queue.filters", "Go to the filters", ["queue"]),
];

const pulls: Row[] = [
  fixed("go", "↵", "Start the review, or work through the comments on your own", ["pulls"]),
  change("pulls.whole", "Review the whole pull request, where ↵ shows only what was pushed since your review", [
    "pulls",
  ]),
  change("pulls.next", "Go to the next one to review", ["pulls"]),
  change("pulls.view", "Open View: group, sort, and what to leave out; ⌫ in it has everything back", ["pulls"]),
  change("pulls.find", "Find a pull request; ↑ and ↓ move among them, ↵ goes to one, Esc clears", ["pulls"]),
  change(
    "pulls.sync",
    "Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed",
    ["pulls"],
  ),
  change("pulls.start", "Have Claude start on what is in the way of your own: a conflict, a failed build or comments", [
    "pulls",
  ]),
  change("pulls.merge", "Merge your own that is ready, once you confirm it", ["pulls"]),
  fixed("together", "L / H", "Open the row or folded group, or close the row, then fold its group", ["pulls"]),
  fixed("app", "Esc", "Go back to the work item or session whose link led here", ["pulls"]),
];

const session: Row[] = [
  change("session.review", "Show the Review tab, or the session", SESSION),
  change("session.rename", "Rename the session", SESSION),
  change("session.done", "Mark the session done, or not done", [...SESSION, ...PULL]),
  change("session.subagents", "Show the subagents", SESSION),
  change("session.handoff", "Hand off to a new session", SESSION),
  change("session.terminal", "Go on with the session in a terminal", SESSION),
  change("handoff.save", "Save the handoff, in the handoff sheet", ["handoff"]),
  fixed("go", "⌘↵", "Start the next session, in the handoff sheet", ["handoff"]),
  fixed("go", "⌥↵", "Add a phase, in the New plan sheet", ["plan"]),
  fixed("together", "⌥↑ / ⌥↓", "Move the phase, in the New plan sheet", ["plan"]),
  change("plan.save", "Save the plan, in the New plan sheet", ["plan"]),
  fixed("go", "⌘↵", "Draft the plan or start phase 1, in the New plan sheet", ["plan"]),
  change("subagents.stop", "Stop every running subagent, in the subagents panel", ["subagents"]),
  change("session.archive", "Archive the session", [...SESSION, ...PULL]),
  fixed("go", "↵", "Stop the turn and archive, when Archive asks", ["archive"]),
  change("session.archiveLater", "Archive once the turn ends, when Archive asks", ["archive"]),
  fixed("app", "Esc", "Keep the session, when Archive asks", ["archive"]),
  fixed("go", "↵", "Send the message", ["session"]),
  fixed("app", "↑ ↓", "Step through messages you sent", ["session"]),
  change("session.message", "Focus the message box", [...SESSION, "home"]),
  change("session.note", "Write a note on the text selected in the chat", SESSION),
  fixed("go", "↵", "Attach the note to the message", ["session"]),
  fixed("go", "⌘↵", "Send the note now, by itself", ["session"]),
  change("session.stop", "Stop Claude", SESSION),
  change("session.restart", "Start a session that stopped again", SESSION),
];

const coordinator: Row[] = [
  change("briefs.edit", "Edit the briefs a coordinator proposes", ["coordinator"]),
  fixed("go", "⌘↵", "Start the sessions a coordinator proposes", ["coordinator"]),
  fixed("go", "↵", "Reply to the session that asks, or open the one shown, under a coordinator's turn", [
    "coordinator",
  ]),
  change("coordinator.makeRule", "Make a standing rule of a session's question, under a coordinator's turn", [
    "coordinator",
  ]),
  change("coordinator.raiseShare", "Raise the share of the 5-hour window for today, under a coordinator's turn", [
    "coordinator",
  ]),
  change("coordinator.takeBack", "Take back what a coordinator decided last without you", ["coordinator"]),
  fixed("go", "↵", "Stop the session that works on it, when Take back asks", ["take back"]),
  change("coordinator.takeBackLater", "Let that session end its turn first, when Take back asks", ["take back"]),
  fixed("app", "Esc", "Don't take it back, when Take back asks", ["take back"]),
  change("coordinator.addFolder", "Add a folder a coordinator works in", COORDINATOR),
  change("rules.add", "Add a standing rule, on a coordinator's Rules", ["rules"]),
  fixed("go", "⌘↵", "Open Landing, once all of a coordinator's sessions are done", ["coordinator"]),
  fixed("go", "⌘↵", "Push a coordinator's sessions in this order, on its Landing", ["landing"]),
  fixed("together", "J / K", "Move the picked session down or up the order, on a coordinator's Landing", ["landing"]),
  change("landing.commit", "Commit what a session left uncommitted, on a coordinator's Landing", ["landing"]),
  change("notes.edit", "Edit the note you are on, on a coordinator's Notes", ["notes"]),
  change("notes.add", "Write a note, on a coordinator's Notes", ["notes"]),
];

const surface: Row[] = [
  fixed("together", "1–9", "Pick option 1–9", ["session"]),
  change("question.recommended", "Accept recommended option", ["session"]),
  fixed("go", "⌘↵", "Send surface reply", ["session"]),
  fixed("app", "Esc", "Leave comment or edit mode", ["session"]),
];

const review: Row[] = [
  fixed("together", "J / K", "Next or previous change, across the files, in Review and Cloud review", [
    "review",
    "cloud review",
  ]),
  fixed("together", "[ / ]", "Previous or next file, in Review and Cloud review", ["review", "cloud review"]),
  change(
    "review.viewed",
    "Mark the file viewed: the one the focus is in, else the next not viewed; in the file list, also all in a folder or chapter",
    DIFFS,
  ),
  fixed(
    "app",
    "↑ ↓ ← →",
    "Move in the file list: → opens a folder or goes into it, ← folds it or goes to the one it is in",
    DIFFS,
  ),
  fixed("app", "Home / End", "Go to the file list's first or last row", DIFFS),
  fixed("go", "↵", "Go to the file in the diffs, or open or fold the folder or chapter, in the file list", DIFFS),
  change("review.filter", "Filter the files; ↓ goes into the list, ↵ to the first match, Esc clears", DIFFS),
  change("review.filterToo", "Filter the files too, in a session's Review, Cloud review and your own pull request", [
    "review",
    "cloud review",
    "own pull",
  ]),
  change("review.tree", "Hide or show the file tree", DIFFS),
  change("review.comment", "Comment on the code selected in the diff, on the cursor's line, or on Overview's step", [
    ...DIFFS,
    "overview",
  ]),
  fixed("app", "↑ ↓ ← →", "Move the cursor in the diff's code; with ⇧, select", DIFFS),
  fixed("app", "⇥ / ⇧⇥", "Take the cursor to Split's new side, or back to its old one", DIFFS),
  change("review.suggest", "Suggest a change to the new lines, in a comment box", DIFFS),
  change("review.wrap", "Wrap the file's diff lines, or unwrap them", DIFFS),
  change("session.message", "Go to the chat's message box, in a session's Review", ["review"]),
  fixed("go", "⌘↵", "Approve the changes, in a session's Review", ["review"]),
  fixed("go", "⇧⌘↵", "Request changes, in a session's Review", ["review"]),
];

const pull: Row[] = [
  change(
    "pull.goTo",
    "Go to a file of the review, a symbol it adds or changes (@), or a line of the open file (:)",
    PULL,
  ),
  change("pull.nextSuggestion", "Go to Claude's next suggestion", ["files"]),
  change("pull.addSuggestion", "Add the suggestion to your review", ["files"]),
  change("pull.editSuggestion", "Edit the suggestion before you add it", ["files"]),
  change("pull.discard", "Discard the suggestion; in Threads, resolve the thread", ["files", "threads"]),
  fixed("go", "↵", "Comment on the selection or the cursor's line", ["files"]),
  change(
    "pull.ask",
    "Ask Claude about the lines selected in the diff, in a box under them, or with none about the pull request; in that box, ask more",
    [...PULL, "answer"],
  ),
  change("pull.commentAnswer", "Turn Claude's answer in that box into your comment on the lines", ["answer"]),
  change("pull.rail", "Hide or show the context rail", PULL),
  fixed("go", "⇧⌘↵", "Finish review: your drafts, your vote and Post (⌘↵ too)", PULL),
  fixed("app", "Esc", "Back to the pull requests; in zen mode, out of it first", PULL),
  change("pull.chapter", "Go to the open chapter in the file tree, in Files", ["files"]),
  fixed("two", "]] / [[", "Open the next or previous chapter in the file tree", ["files"]),
  fixed("two", "]c / [c", "Next or previous change, across the files", ["files"]),
  fixed("two", "]t / [t", "Next or previous thread", ["files"]),
  fixed("two", "]s / [s", "Next or previous suggestion of Claude's", ["files"]),
  fixed("two", "]f / [f", "Next or previous file", ["files"]),
  fixed("two", "gg / G", "Top or bottom of the file the focus is in", ["files"], ENDS),
  fixed("two", "gd", "Peek at the definition of a name in the diff; again, of the next name on the line", ["files"]),
  fixed("go", "↵ / ⇧↵", "In a peek, go to the definition, or list the name's uses in the pull request", ["files"]),
  fixed("two", "zc / zo", "Fold or open the change the focus is in", ["files"]),
  change("pull.zen", "Zen mode: hide the sidebar, the file tree and the context rail, or show them again", PULL),
  fixed("together", "[ / ]", "Step through the filters, in Threads", ["threads"]),
  fixed("go", "↵", "Open the step or the file in Files, in Overview", ["overview"]),
  fixed("together", "J / K", "Move through the threads, the pushes in Iterations, or the steps or files in Overview", [
    "threads",
    "iterations",
    "overview",
  ]),
  change("pull.onlyNew", "Show only what was pushed since you looked, in Overview", ["overview"]),
  change("pull.start", "Start with the riskiest file, or go on where you left off, in Overview", ["overview"]),
  change("pull.reply", "Reply to the thread, in Threads; have Claude read again, in Overview after its read failed", [
    "threads",
    "overview",
  ]),
  fixed("go", "↵", "Show the thread in Files, in Threads; open the pushes in Files, in Iterations", [
    "threads",
    "iterations",
  ]),
  fixed("together", "F / T", "Pick the pushes to compare from and to, in Iterations", ["iterations"]),
  change("pull.everyChange", "Show every change again, in Iterations", ["iterations"]),
  change("ownPull.askAgain", "Ask for re-review, on your own pull request", ["own pull"]),
  fixed("together", "N / J / K", "Move to the next or previous open thread, on your own pull request", ["own pull"]),
  change("ownPull.reply", "Reply to the picked thread, on your own pull request", ["own pull"]),
  fixed("go", "↵", "Act on the picked thread, on your own pull request", ["own pull"]),
];

const devops: Row[] = [
  fixed("go", "↵", "Open the work item", DEVOPS),
  change(
    "devops.start",
    "Start a session from the work item, fix its failed build, or go to the session that is open",
    DEVOPS,
  ),
  change("devops.reply", "Write in the discussion, on a work item's page and in Threads", ["work item", "discussions"]),
  fixed("typed", "@", "Name someone, in a comment on a work item", DEVOPS),
  fixed("typed", "#", "Link a work item, in a comment on one", DEVOPS),
  fixed("typed", "!", "Link a pull request, in a comment on a work item", DEVOPS),
  change("devops.move", "Move the work item to another state or sprint, from its page or the board", [
    "work item",
    "sprint",
    "my work",
  ]),
  change("devops.draft", "Have Claude draft a reply, in Threads", ["discussions"]),
  change("devops.earlier", "Show or hide the earlier messages of a long discussion, in Threads", ["discussions"]),
  change("devops.editDraft", "Edit Claude's draft, on a work item's page and in Threads", ["work item", "discussions"]),
  change("devops.edit", "Edit the text of the work item, on its page", ["work item"]),
  fixed(
    "app",
    "→ / ←",
    "Open the next part of a long description on a work item's page, or fold the last one; with ⇧, all of them",
    ["work item"],
  ),
  fixed("app", "⇥ / ⇧⇥", "Step between My work, Sprint, Threads and All items", DEVOPS),
  change("devops.nextDiscussion", "Go to the next discussion that waits for you, in Threads", ["discussions"]),
  change(
    "devops.notNow",
    "Say Not now to the discussion that waits for you, or take that back, in Threads and on a work item's page",
    ["discussions", "work item"],
  ),
  fixed("app", "PgUp / PgDn", "Scroll the picked discussion, in Threads", ["discussions"]),
  fixed("app", "Esc", "Leave the work item for what it was opened from", ["work item"]),
  change("devops.criteria", "Have Claude check a work item's acceptance criteria against its pull request", [
    "work item",
  ]),
  change("devops.details", "Show or hide a work item's details, in a narrow window", ["work item"]),
  change("devops.history", "Show or hide a work item's history, on its page", ["work item"]),
  change("devops.standUp", "Write your stand-up, in My work", ["my work"]),
  change("devops.log", "Open the log of the failed build, in My work and on a work item's page", [
    "my work",
    "work item",
  ]),
  fixed("together", "L / H", "Open a row in place, or close it, in My work", ["my work"]),
  change("devops.keep", "Keep the open item that nobody has touched for over a month, in My work", ["my work"]),
  fixed("together", "B / X", "Move that item to the backlog, or close it, on a sheet you send", ["my work"]),
  change("devops.outbox", "Open the waiting changes sheet (Outbox), when changes wait to go out", DEVOPS),
  change("devops.tasks", "Have Claude suggest the tasks of an item that has none, in Sprint", ["sprint"]),
  change("devops.board", "Show the sprint as a board, or as a list, in Sprint", ["sprint"]),
  fixed("together", "H / L", "Go to the column on the left or right, on the board", ["sprint"]),
  fixed("together", "[ / ]", "Go to the sprint before or after, in Sprint", ["sprint"]),
  change("devops.sprintView", "Group the sprint and pick what it shows, in Sprint", ["sprint"]),
  change("devops.find", "Go to the find field, in All items or from a sprint without items", ["all items", "sprint"]),
  change("devops.itemsView", "Pick the order and whether done items show, in All items", ["all items"]),
  change(
    "devops.refresh",
    "Read your work, the sprint, your discussions, all items or the open work item from Azure DevOps again",
    DEVOPS,
  ),
];

const NEXT = ["after Space"] as const;
const space: Row[] = [
  change("space.needsYou", "Needs you", NEXT),
  change("space.nextCard", "Next card that waits", NEXT),
  change("space.pulls", "Pull requests", NEXT),
  change("space.devops", "DevOps", NEXT),
  change("space.history", "History", NEXT),
  change("space.home", "Home", NEXT),
  fixed("together", "1–9", "Workspace 1 to 9", NEXT),
  change("space.newSession", "Start a session", NEXT),
  change("space.review", "Review or the session", NEXT),
  change("space.subagents", "Subagents", NEXT),
  change("space.message", "Message box", NEXT),
  change("space.paneLeft", "Focus the pane on the left", NEXT),
  change("space.paneRight", "Focus the pane on the right", NEXT),
  fixed("two", "W", "Pane keys", NEXT),
  change("space.zen", "Zen mode", NEXT),
  change("space.sidebar", "Fold or unfold the sidebar", NEXT),
  change("space.theme", "Light or dark", NEXT),
  change("space.settings", "Settings", NEXT),
  change("space.command", "Command line", NEXT),
  change("space.earlier", "Earlier messages", NEXT),
  change("space.feedback", "Send feedback", NEXT),
  change("space.shortcuts", "Every key", NEXT),
  fixed("two", "W H / J / K / L", "Focus the pane that way", NEXT),
  fixed("two", "W ⇧H / ⇧J / ⇧K / ⇧L", "Move the session to that side of the layout", NEXT),
  fixed("two", "W M H / J / K / L", "Move the session into the pane that way, as a tab", NEXT),
  fixed("two", "W V / S", "Split the pane's tab out to the right, or below", NEXT),
  fixed("two", "W X", "Move the session to a row of its own", NEXT),
  fixed("two", "W =", "Even out the pane sizes", NEXT),
  fixed("two", "W Z", "Maximize the pane, or restore it", NEXT),
  fixed("two", "W F", "Maximize the stage or the plan beside the chat, or restore it", NEXT),
];

/** The tabs in their order, each with its rows; `sub` heads the rows from `from` on. */
export const TABS: readonly { title: Tab; rows: readonly Row[]; sub?: { title: string; from: number } }[] = [
  { title: "Everywhere", rows: everywhere },
  { title: "Needs you", rows: needsYou },
  { title: "PRs", rows: pulls },
  { title: "Session", rows: session },
  { title: "Coordinator", rows: coordinator },
  { title: "Surface", rows: surface },
  { title: "Review", rows: [...review, ...pull], sub: { title: "PR only", from: review.length } },
  { title: "DevOps", rows: devops },
  { title: "Space", rows: space },
];

/** The tabs whose views don't read the key map yet (decision 1997): their keys are fixed until then. */
const LATER: readonly Tab[] = ["Needs you", "PRs", "Session", "Coordinator", "Surface", "Review", "DevOps"];

/** Whether a shortcut stands in a tab that can't be changed yet. */
export const isLater = (id: ShortcutId): boolean =>
  TABS.some(({ title, rows }) => LATER.includes(title) && rows.some((r) => r.id === id));

/** Whether two places are ever the same one. Space's next key is its alone. */
function meet(a: Place, b: Place): boolean {
  if (a === b) return true;
  if (a === "after Space" || b === "after Space") return false;
  // In Iterations F picks a push, before it is a hint key.
  if (a === "everywhere but iterations") return b !== "iterations";
  if (b === "everywhere but iterations") return a !== "iterations";
  return a === "everywhere" || b === "everywhere";
}

/** The tab and the row that has `key` where `id` works, with the keys as bound; null when it is free there. */
export function holderOf(id: ShortcutId, key: string, keys: KeyMap): { tab: Tab; name: string } | null {
  const at = TABS.flatMap((t) => t.rows.filter((r) => r.id === id).flatMap((r) => r.at));
  for (const { title, rows } of TABS) {
    const row = rows.find(
      (r) =>
        r.id !== id &&
        (r.id ? keys[r.id] === key : r.holds.includes(key)) &&
        r.at.some((one) => at.some((other) => meet(one, other))),
    );
    if (row) return { tab: title, name: row.name };
  }
  return null;
}
