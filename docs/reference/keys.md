# Keyboard shortcuts

Every key MoonVane's window answers to, from `shortcutGroups` in `src/renderer/shortcuts/shortcut-groups.ts`, the same
list the window's `?` sheet shows. How to use them is in [Use the keyboard](../guide/use-the-keyboard.md).

Keys are written for the Mac; on Linux, Ctrl stands in for ⌘, and ⌥⌘J is Ctrl+Alt+J. `:` and `?` work however your
layout types them, Option included (Swerty on a Mac types its punctuation with ⌥).

`tests/docs/keys-reference.test.ts` fails when this page and `shortcutGroups` disagree.

**Modes.** The status bar's left end names the mode the keys are in:

| Mode | When | What keys do |
| --- | --- | --- |
| INSERT | Focus is in a text field, or in a [drawing with code](dsl-surfaces.md#drawings-with-code) | Type. Single letters never act, and in a drawing no other key of the window's does either, until Esc. |
| NORMAL | Focus is anywhere else | Single keys act, as the tables below say. |
| VISUAL | Code is selected in a review | Single keys act, and C and ↵ comment on the selection. Esc lets it go. |
| SPACE | After the leader key | The next key does what the panel says; after W (and W M) the panel shows the pane keys and waits for one more. The panel shows after a pause (400 ms by default). Esc, any other key, a click outside or another app closes it. |
| HINTS | After F | A label typed clicks what it labels. Backspace takes a letter back; Esc or any other key closes them. |
| COMMAND | After : | The command line lists the commands that match, best first, with the palette's matching ([decision 0018](../decisions/0018-fuzzy-search.md)). Tab completes, ↑ and ↓ pick, ↵ runs, Esc closes. |

**Where the window's keys stop.** While a sheet is open, Space is theirs. Space toggles a focused checkbox, ↵ presses
a focused button, and Page Down pages.

**When what had the focus goes away.** A row that closes or a button that is gone gives the focus to the row picked in
its view, so J, K and ↵ go on from there.

**Rebinding.** Space, F and : are kept in `keys.json` in the [profile folder](profile.md) as `leader`, `hints` and
`command`, each `Space` or one character ([decision 0022](../decisions/0022-key-map-file.md)). A key that the window,
Needs you or Review already holds is refused. The panel and the `?` sheet show the keys as bound. The other Vim
settings are in [Settings › Vim](settings.md#vim).

**The session view** adds native chat and [DSL surface](dsl-surfaces.md) shortcuts from `sessionShortcuts`
(`src/renderer/session/types.ts`): `1` to `9` picks an option, `⇧R` accepts the recommended option, `⌘↵` sends a
blocking reply and `Esc` leaves comment or edit mode. The `?` sheet lists them under Surface,
and `⌘K` and `:` expose active-surface commands (`:stage`, `:surface-next`, `:surface-pin`, `:surface-unpin`,
`:surface-comment`, `:surface-diff`, `:surface-accept`, `:surface-copy`).

## Everywhere

| Keys | Does |
| --- | --- |
| ⌘K | Jump with the palette |
| ⌘F | Find in what you are looking at; ↵ goes to the next match, ⇧↵ to the previous one, Esc closes |
| ⌘N | Start a session |
| ⇧⌘N | Show home, where a session starts |
| ⌘O | Pick or choose a folder, on home |
| ⇧⌘O | Resume a CLI session, on home |
| ⌘T | Pick New worktree on home, or take it off |
| ⌥⌘N | Start a session in the shown session's folder |
| ⌘0 | Show Needs you |
| ⇧⌘P | Show pull requests |
| ⇧⌘D | Show your work in DevOps |
| ⌘J | Go to the next card that waits |
| ⌥⌘J | Go to the next card that waits, from any app |
| ⌘Y | Show History |
| ⌘↵ | Continue a past session or handoff, in History |
| ⌘1–9 | Show workspace 1 to 9 |
| ⇧⌘B | Fold the sidebar to a rail of icons, or unfold it |
| ⌘+ / ⌘− | Zoom the whole app in or out |
| ⌘, | Open Settings |
| F1 | Open the Tour |
| ← / → | Go to a demonstration's step before or the next one, in the Tour |
| ↵ | Play a demonstration again, in the Tour |
| G | Open the place where the feature is, in the Tour |
| ? | Show keyboard shortcuts |
| ⇥ / ⇧⇥ | Step through the tabs or filters: the palette, the shortcuts sheet, History, DevOps, the pull requests and a pull request's review |
| ⇧F10 / Menu | Open the right-click menu for the focused row |
| Esc | Leave the text field |
| J / K | Move through the list: the sidebar, History, pull requests, DevOps |
| gg / G | Go to the list's first or last row |
| L / H | Step into a workspace's sessions in the sidebar or History's preview, or back out |
| V / S / T | Place the sidebar's session beside, below or as a tab of the shown one |
| D | Show the diff since you looked, on a sidebar row that counts one |
| W | Wrap the code block the focus is in |
| ↵ | Open the code block the focus is in, large |
| Space | Show the keys that can follow, at the view's foot |
| F | Label what you can click; type a label to click it |
| : | Open the command line at the status bar |

## Needs you

| Keys | Does |
| --- | --- |
| ⌘↵ | Answer the open card: allow, trust and load, send, start a coordinator's sessions, or fix a failed build in a session |
| ↵ | Deny, from the note |
| J / K | Open the next or previous card, or move through the quiet rows when no card is open |
| S | Skip to the next card |
| O | Open the log of the open failed build |
| E | Edit the briefs a coordinator proposes, or show all of a long change |
| 1–9 | Pick a question's option |
| ⇧R | Pick the recommended option |
| U | Undo the last answer while it waits to send |
| X | Not now, to a mention |
| / | Go to the filters |

## PRs

| Keys | Does |
| --- | --- |
| ↵ | Start the review, or work through the comments on your own |
| A | Review the whole pull request, where ↵ shows only what was pushed since your review |
| N | Go to the next one to review |
| V | Open View: group, sort, and what to leave out; ⌫ in it has everything back |
| / | Find a pull request; ↑ and ↓ move among them, ↵ goes to one, Esc clears |
| R | Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed |
| S | Have Claude start on what is in the way of your own: a conflict, a failed build or comments |
| M | Merge your own that is ready, once you confirm it |
| L / H | Open the row or folded group, or close the row, then fold its group |
| Esc | Go back to the work item or session whose link led here |

## Session

| Keys | Does |
| --- | --- |
| ⇧⌘R | Show the Review tab, or the session |
| ⌘R | Rename the session |
| ⌘D | Mark the session done, or not done |
| ⇧⌘A | Show the subagents |
| ⇧⌘H | Hand off to a new session |
| ⇧⌘E | Go on with the session in a terminal |
| ⌘S | Save the handoff, in the handoff sheet |
| ⌘↵ | Start the next session, in the handoff sheet |
| ⌥↵ | Add a phase, in the New plan sheet |
| ⌥↑ / ⌥↓ | Move the phase, in the New plan sheet |
| ⌘S | Save the plan, in the New plan sheet |
| ⌘↵ | Draft the plan or start phase 1, in the New plan sheet |
| ⌘. | Stop every running subagent, in the subagents panel |
| ⌘⌫ | Archive the session |
| ↵ | Stop the turn and archive, when Archive asks |
| E | Archive once the turn ends, when Archive asks |
| Esc | Keep the session, when Archive asks |
| ↵ | Send the message |
| ↑ ↓ | Step through messages you sent |
| ⌘L | Focus the message box |
| Q | Write a note on the text selected in the chat |
| ↵ | Attach the note to the message |
| ⌘↵ | Send the note now, by itself |
| ⌘. | Stop Claude |
| R | Start a session that stopped again |

## Coordinator

| Keys | Does |
| --- | --- |
| E | Edit the briefs a coordinator proposes |
| ⌘↵ | Start the sessions a coordinator proposes |
| ↵ | Reply to the session that asks, or open the one shown, under a coordinator's turn |
| ⇧R | Make a standing rule of a session's question, under a coordinator's turn |
| ⇧L | Raise the share of the 5-hour window for today, under a coordinator's turn |
| U | Take back what a coordinator decided last without you |
| ↵ | Stop the session that works on it, when Take back asks |
| E | Let that session end its turn first, when Take back asks |
| Esc | Don't take it back, when Take back asks |
| ⇧A | Add a folder a coordinator works in |
| A | Add a standing rule, on a coordinator's Rules |
| ⌘↵ | Open Landing, once all of a coordinator's sessions are done |
| ⌘↵ | Push a coordinator's sessions in this order, on its Landing |
| J / K | Move the picked session down or up the order, on a coordinator's Landing |
| C | Commit what a session left uncommitted, on a coordinator's Landing |
| E | Edit the note you are on, on a coordinator's Notes |
| N | Write a note, on a coordinator's Notes |

## Surface

Surface shortcuts from `sessionShortcuts` are shown here inside the `?` sheet and Settings › Keyboard.

## Review

Shared diff, file-tree and navigation shortcuts across the Review tab, Cloud review and pull request reviews.

| Keys | Does |
| --- | --- |
| J / K | Next or previous change, across the files, in Review and Cloud review |
| [ / ] | Previous or next file, in Review and Cloud review |
| V | Mark the file viewed: the one the focus is in, else the next not viewed; in the file list, also all in a folder or chapter |
| ↑ ↓ ← → | Move in the file list: → opens a folder or goes into it, ← folds it or goes to the one it is in |
| Home / End | Go to the file list's first or last row |
| ↵ | Go to the file in the diffs, or open or fold the folder or chapter, in the file list |
| / | Filter the files; ↓ goes into the list, ↵ to the first match, Esc clears |
| ⌘P | Filter the files too, in a session's Review, Cloud review and your own pull request |
| ⌘B | Hide or show the file tree |
| C | Comment on the code selected in the diff, on the cursor's line, or on Overview's step |
| ↑ ↓ ← → | Move the cursor in the diff's code; with ⇧, select |
| ⇥ / ⇧⇥ | Take the cursor to Split's new side, or back to its old one |
| ⌘G | Suggest a change to the new lines, in a comment box |
| W | Wrap the file's diff lines, or unwrap them |
| R | Show the newest, once files have changed under a session's Review |
| ⌘L | Go to the chat's message box, in a session's Review |
| ⌘↵ | Approve the changes, in a session's Review |
| ⇧⌘↵ | Request changes, in a session's Review |

### PR only

A teammate's pull request (its foot lists up to six keys for what has the focus, ending with `?`) and your own pull request.

| Keys | Does |
| --- | --- |
| ⌘P | Go to a file of the review, a symbol it adds or changes (@), or a line of the open file (:) |
| N | Go to Claude's next suggestion |
| A | Add the suggestion to your review |
| E | Edit the suggestion before you add it |
| X | Discard the suggestion; in Threads, resolve the thread |
| ↵ | Comment on the selection or the cursor's line |
| ⌘L | Ask Claude about the lines selected in the diff, in a box under them, or with none about the pull request; in that box, ask more |
| C | Turn Claude's answer in that box into your comment on the lines |
| ⌘\ | Hide or show the context rail |
| ⇧⌘↵ | Finish review: your drafts, your vote and Post (⌘↵ too) |
| Esc | Back to the pull requests; in zen mode, out of it first |
| ⇧C | Go to the open chapter in the file tree, in Files |
| ]] / [[ | Open the next or previous chapter in the file tree |
| ]c / [c | Next or previous change, across the files |
| ]t / [t | Next or previous thread |
| ]s / [s | Next or previous suggestion of Claude's |
| ]f / [f | Next or previous file |
| gg / G | Top or bottom of the file the focus is in |
| gd | Peek at the definition of a name in the diff; again, of the next name on the line |
| ↵ / ⇧↵ | In a peek, go to the definition, or list the name's uses in the pull request |
| zc / zo | Fold or open the change the focus is in |
| ⇧Z | Zen mode: hide the sidebar, the file tree and the context rail, or show them again |
| [ / ] | Step through the filters, in Threads |
| ↵ | Open the step or the file in Files, in Overview |
| J / K | Move through the threads, the pushes in Iterations, or the steps or files in Overview |
| N | Show only what was pushed since you looked, in Overview |
| S | Start with the riskiest file, or go on where you left off, in Overview |
| R | Reply to the thread, in Threads; have Claude read again, in Overview after its read failed |
| ↵ | Show the thread in Files, in Threads; open the pushes in Files, in Iterations |
| F / T | Pick the pushes to compare from and to, in Iterations |
| A | Show every change again, in Iterations |
| ⇧⌘R | Ask for re-review, on your own pull request |
| N / J / K | Move to the next or previous open thread, on your own pull request |
| R | Reply to the picked thread, on your own pull request |
| ↵ | Act on the picked thread, on your own pull request |

## DevOps

| Keys | Does |
| --- | --- |
| ↵ | Open the work item |
| S | Start a session from the work item, fix its failed build, or go to the session that is open |
| R | Write in the discussion, on a work item's page and in Threads |
| @ | Name someone, in a comment on a work item |
| # | Link a work item, in a comment on one |
| ! | Link a pull request, in a comment on a work item |
| M | Move the work item to another state or sprint, from its page or the board |
| D | Have Claude draft a reply, in Threads |
| P | Show or hide the earlier messages of a long discussion, in Threads |
| E | Edit Claude's draft, on a work item's page and in Threads |
| I | Edit the text of the work item, on its page |
| → / ← | Open the next part of a long description on a work item's page, or fold the last one; with ⇧, all of them |
| ⇥ / ⇧⇥ | Step between My work, Sprint, Threads and All items |
| N | Go to the next discussion that waits for you, in Threads |
| X | Say Not now to the discussion that waits for you, or take that back, in Threads and on a work item's page |
| PgUp / PgDn | Scroll the picked discussion, in Threads |
| Esc | Leave the work item for what it was opened from |
| C | Have Claude check a work item's acceptance criteria against its pull request |
| D | Show or hide a work item's details, in a narrow window |
| H | Show or hide a work item's history, on its page |
| U | Write your stand-up, in My work |
| O | Open the log of the failed build, in My work and on a work item's page |
| L / H | Open a row in place, or close it, in My work |
| Y | Keep the open item that nobody has touched for over a month, in My work |
| B / X | Move that item to the backlog, or close it, on a sheet you send |
| W | Open the waiting changes sheet (Outbox), when changes wait to go out |
| T | Have Claude suggest the tasks of an item that has none, in Sprint |
| B | Show the sprint as a board, or as a list, in Sprint |
| H / L | Go to the column on the left or right, on the board |
| [ / ] | Go to the sprint before or after, in Sprint |
| V | Group the sprint and pick what it shows, in Sprint |
| / | Go to the find field, in All items or from a sprint without items |
| V | Pick the order and whether done items show, in All items |
| ⌘R | Read your work, the sprint, your discussions, all items or the open work item from Azure DevOps again |

## Space

| Keys | Does |
| --- | --- |
| N | Needs you |
| J | Next card that waits |
| P | Pull requests |
| D | DevOps |
| Y | History |
| O | Home |
| 1–9 | Workspace 1 to 9 |
| S | Start a session |
| R | Review or the session |
| A | Subagents |
| M | Message box |
| H | Focus the pane on the left |
| L | Focus the pane on the right |
| W | Pane keys |
| Z | Zen mode |
| B | Fold or unfold the sidebar |
| T | Light or dark |
| , | Settings |
| : | Command line |
| E | Earlier messages |
| F | Send feedback |
| ? | Every key |
| W H / J / K / L | Focus the pane that way |
| W ⇧H / ⇧J / ⇧K / ⇧L | Move the session to that side of the layout |
| W M H / J / K / L | Move the session into the pane that way, as a tab |
| W V / S | Split the pane's tab out to the right, or below |
| W X | Move the session to a row of its own |
| W = | Even out the pane sizes |
| W Z | Maximize the pane, or restore it |
| W F | Maximize the stage or the plan beside the chat, or restore it |
