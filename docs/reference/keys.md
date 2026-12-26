# Keyboard shortcuts

Every key MoonVane's window answers to, from `TABS` in `src/shared/shortcut-list.ts`, the same list the window's `?`
sheet shows. How to use them is in [Use the keyboard](../guide/use-the-keyboard.md).

This page shows each shortcut's own key; one you [changed](#rebinding) shows its new key in the app, on its buttons and
in the `?` sheet. Keys are written for the Mac; on Linux, Ctrl stands in for ⌘, and ⌥⌘J is Ctrl+Alt+J. `:` and `?` work
however your layout types them, Option included (Swerty on a Mac types its punctuation with ⌥).

`tests/docs/keys-reference.test.ts` fails when this page and that list disagree.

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

**While a surface shows,** `⌘K` and `:` have commands for it (`:stage`, `:surface-next`, `:surface-pin`, `:surface-unpin`,
`:surface-comment`, `:surface-diff`, `:surface-accept`, `:surface-copy`).

## Rebinding

A shortcut with an id in the tables below can have another key. The keys you changed are in `keys.json` in the
[profile folder](profile.md), by id; a shortcut the file leaves out keeps the key shown here
([decision 1997](../decisions/1997-any-shortcut-can-change.md)). Settings › Vim changes `leader`, `hints` and `command`
for you.

```json
{ "leader": ",", "window.palette": "Mod+Shift+K", "window.tour": "F2" }
```

- **How a key is written.** Any of `Mod+`, `Ctrl+`, `Alt+` and `Shift+`, then one key: a letter, a digit, a sign, `Space`,
  `Backspace`, `Delete`, `Insert` or `F1` to `F24`. `Mod` is ⌘ on a Mac and Ctrl elsewhere, `Alt` is ⌥, and `Ctrl` is
  the Mac's own ⌃. A sign is written as itself, with no `Shift`: `?`, not `Shift+/`.

- **What is refused.** A key that another shortcut has where this one works, a key of the application menu, such as ⌘C,
  and Enter, Tab, Esc, the arrows, Home, End, Page Up and Page Down. The message names what has the key. On a Mac, also ⌥
  with anything but a letter from A to Z, a digit or an F key, since ⌥ makes another sign of it.

- **From any app.** `window.nextCardAnywhere` is asked of the system, so it must be an F key, or a letter or a digit
  with ⌘, Ctrl or ⌥. When another app already has the key, a message says so and the last keys that worked stay.

- **When something in the file is wrong.** At launch, only the wrong entry is left out. When you save the file while
  MoonVane runs, the last keys that worked stay until it is right, and Settings changes no key until then. Either way a
  message says what to fix.

A row without an id is fixed: the key means the same in every app, goes ahead or back, is one of a pair or a row, or is
more than one press. The keys of Needs you, PRs, Session, Coordinator, Surface, Review and DevOps can't be changed yet
([#1986](https://github.com/snuffish-labs/moonvane/issues/1986)).

## Everywhere

| Keys | Does | Id |
| --- | --- | --- |
| ⌘K | Jump with the palette | `window.palette` |
| ⌘F | Find in what you are looking at; ↵ goes to the next match, ⇧↵ to the previous one, Esc closes | `window.find` |
| ⌘N | Start a session | `window.newSession` |
| ⇧⌘N | Show home, where a session starts | `window.home` |
| ⌘O | Pick or choose a folder, on home | `home.folder` |
| ⇧⌘O | Resume a CLI session, on home | `home.resume` |
| ⌘T | Pick New worktree on home, or take it off | `home.worktree` |
| ⌥⌘N | Start a session in the shown session's folder | `window.sessionHere` |
| ⌘0 | Show Needs you | `window.needsYou` |
| ⇧⌘P | Show pull requests | `window.pulls` |
| ⇧⌘D | Show your work in DevOps | `window.devops` |
| ⌘J | Go to the next card that waits | `window.nextCard` |
| ⌥⌘J | Go to the next card that waits, from any app | `window.nextCardAnywhere` |
| ⌘Y | Show History | `window.history` |
| ⌘↵ | Continue a past session or handoff, in History | |
| ⌘1–9 | Show workspace 1 to 9 | |
| ⇧⌘B | Fold the sidebar to a rail of icons, or unfold it | `window.sidebar` |
| ⌘+ / ⌘− | Zoom the whole app in or out | |
| ⌘, | Open Settings | `window.settings` |
| F1 | Open the Tour | `window.tour` |
| ← / → | Go to a demonstration's step before or the next one, in the Tour | |
| ↵ | Play a demonstration again, in the Tour | |
| G | Open the place where the feature is, in the Tour | `tour.open` |
| ⇧⌘F | Send feedback | `window.feedback` |
| ? | Show keyboard shortcuts | `window.shortcuts` |
| ⇥ / ⇧⇥ | Step through the tabs or filters: the palette, the shortcuts sheet, History, DevOps, the pull requests and a pull request's review | |
| ⇧F10 / Menu | Open the right-click menu for the focused row | |
| Esc | Leave the text field | |
| J / K | Move through the list: the sidebar, History, pull requests, DevOps | |
| gg / G | Go to the list's first or last row | |
| L / H | Step into a workspace's sessions in the sidebar or History's preview, or back out | |
| V / S / T | Place the sidebar's session beside, below or as a tab of the shown one | |
| D | Show the diff since you looked, on a sidebar row that counts one | `sidebar.diff` |
| W | Wrap the code block the focus is in | `code.wrap` |
| ↵ | Open the code block the focus is in, large | |
| Space | Show the keys that can follow, at the view's foot | `leader` |
| F | Label what you can click; type a label to click it | `hints` |
| : | Open the command line at the status bar | `command` |

## Needs you

| Keys | Does | Id |
| --- | --- | --- |
| ⌘↵ | Answer the open card: allow, trust and load, send, start a coordinator's sessions, or fix a failed build in a session | |
| ↵ | Deny, from the note | |
| J / K | Open the next or previous card, or move through the quiet rows when no card is open | |
| S | Skip to the next card | |
| O | Open the log of the open failed build | |
| E | Edit the briefs a coordinator proposes, or show all of a long change | |
| 1–9 | Pick a question's option | |
| ⇧R | Pick the recommended option | |
| U | Undo the last answer while it waits to send | |
| X | Not now, to a mention | |
| / | Go to the filters | |

## PRs

| Keys | Does | Id |
| --- | --- | --- |
| ↵ | Start the review, or work through the comments on your own | |
| A | Review the whole pull request, where ↵ shows only what was pushed since your review | |
| N | Go to the next one to review | |
| V | Open View: group, sort, and what to leave out; ⌫ in it has everything back | |
| / | Find a pull request; ↑ and ↓ move among them, ↵ goes to one, Esc clears | |
| R | Sync with Azure DevOps now; have Claude read again, on an open pull request whose read failed | |
| S | Have Claude start on what is in the way of your own: a conflict, a failed build or comments | |
| M | Merge your own that is ready, once you confirm it | |
| L / H | Open the row or folded group, or close the row, then fold its group | |
| Esc | Go back to the work item or session whose link led here | |

## Session

| Keys | Does | Id |
| --- | --- | --- |
| ⇧⌘R | Show the Review tab, or the session | |
| ⌘R | Rename the session | |
| ⌘D | Mark the session done, or not done | |
| ⇧⌘A | Show the subagents | |
| ⇧⌘H | Hand off to a new session | |
| ⇧⌘E | Go on with the session in a terminal | |
| ⌘S | Save the handoff, in the handoff sheet | |
| ⌘↵ | Start the next session, in the handoff sheet | |
| ⌥↵ | Add a phase, in the New plan sheet | |
| ⌥↑ / ⌥↓ | Move the phase, in the New plan sheet | |
| ⌘S | Save the plan, in the New plan sheet | |
| ⌘↵ | Draft the plan or start phase 1, in the New plan sheet | |
| ⌘. | Stop every running subagent, in the subagents panel | |
| ⌘⌫ | Archive the session | |
| ↵ | Stop the turn and archive, when Archive asks | |
| E | Archive once the turn ends, when Archive asks | |
| Esc | Keep the session, when Archive asks | |
| ↵ | Send the message | |
| ↑ ↓ | Step through messages you sent | |
| ⌘L | Focus the message box | |
| Q | Write a note on the text selected in the chat | |
| ↵ | Attach the note to the message | |
| ⌘↵ | Send the note now, by itself | |
| ⌘. | Stop Claude | |
| R | Start a session that stopped again | |

## Coordinator

| Keys | Does | Id |
| --- | --- | --- |
| E | Edit the briefs a coordinator proposes | |
| ⌘↵ | Start the sessions a coordinator proposes | |
| ↵ | Reply to the session that asks, or open the one shown, under a coordinator's turn | |
| ⇧R | Make a standing rule of a session's question, under a coordinator's turn | |
| ⇧L | Raise the share of the 5-hour window for today, under a coordinator's turn | |
| U | Take back what a coordinator decided last without you | |
| ↵ | Stop the session that works on it, when Take back asks | |
| E | Let that session end its turn first, when Take back asks | |
| Esc | Don't take it back, when Take back asks | |
| ⇧A | Add a folder a coordinator works in | |
| A | Add a standing rule, on a coordinator's Rules | |
| ⌘↵ | Open Landing, once all of a coordinator's sessions are done | |
| ⌘↵ | Push a coordinator's sessions in this order, on its Landing | |
| J / K | Move the picked session down or up the order, on a coordinator's Landing | |
| C | Commit what a session left uncommitted, on a coordinator's Landing | |
| E | Edit the note you are on, on a coordinator's Notes | |
| N | Write a note, on a coordinator's Notes | |

## Surface

A [DSL surface](dsl-surfaces.md) in a session.

| Keys | Does | Id |
| --- | --- | --- |
| 1–9 | Pick option 1–9 | |
| ⇧R | Accept recommended option | |
| ⌘↵ | Send surface reply | |
| Esc | Leave comment or edit mode | |

## Review

Shared diff, file-tree and navigation shortcuts across the Review tab, Cloud review and pull request reviews.

| Keys | Does | Id |
| --- | --- | --- |
| J / K | Next or previous change, across the files, in Review and Cloud review | |
| [ / ] | Previous or next file, in Review and Cloud review | |
| V | Mark the file viewed: the one the focus is in, else the next not viewed; in the file list, also all in a folder or chapter | |
| ↑ ↓ ← → | Move in the file list: → opens a folder or goes into it, ← folds it or goes to the one it is in | |
| Home / End | Go to the file list's first or last row | |
| ↵ | Go to the file in the diffs, or open or fold the folder or chapter, in the file list | |
| / | Filter the files; ↓ goes into the list, ↵ to the first match, Esc clears | |
| ⌘P | Filter the files too, in a session's Review, Cloud review and your own pull request | |
| ⌘B | Hide or show the file tree | |
| C | Comment on the code selected in the diff, on the cursor's line, or on Overview's step | |
| ↑ ↓ ← → | Move the cursor in the diff's code; with ⇧, select | |
| ⇥ / ⇧⇥ | Take the cursor to Split's new side, or back to its old one | |
| ⌘G | Suggest a change to the new lines, in a comment box | |
| W | Wrap the file's diff lines, or unwrap them | |
| ⌘L | Go to the chat's message box, in a session's Review | |
| ⌘↵ | Approve the changes, in a session's Review | |
| ⇧⌘↵ | Request changes, in a session's Review | |

### PR only

A teammate's pull request (its foot lists up to six keys for what has the focus, ending with `?`) and your own pull request.

| Keys | Does | Id |
| --- | --- | --- |
| ⌘P | Go to a file of the review, a symbol it adds or changes (@), or a line of the open file (:) | |
| N | Go to Claude's next suggestion | |
| A | Add the suggestion to your review | |
| E | Edit the suggestion before you add it | |
| X | Discard the suggestion; in Threads, resolve the thread | |
| ↵ | Comment on the selection or the cursor's line | |
| ⌘L | Ask Claude about the lines selected in the diff, in a box under them, or with none about the pull request; in that box, ask more | |
| C | Turn Claude's answer in that box into your comment on the lines | |
| ⌘\ | Hide or show the context rail | |
| ⇧⌘↵ | Finish review: your drafts, your vote and Post (⌘↵ too) | |
| Esc | Back to the pull requests; in zen mode, out of it first | |
| ⇧C | Go to the open chapter in the file tree, in Files | |
| ]] / [[ | Open the next or previous chapter in the file tree | |
| ]c / [c | Next or previous change, across the files | |
| ]t / [t | Next or previous thread | |
| ]s / [s | Next or previous suggestion of Claude's | |
| ]f / [f | Next or previous file | |
| gg / G | Top or bottom of the file the focus is in | |
| gd | Peek at the definition of a name in the diff; again, of the next name on the line | |
| ↵ / ⇧↵ | In a peek, go to the definition, or list the name's uses in the pull request | |
| zc / zo | Fold or open the change the focus is in | |
| ⇧Z | Zen mode: hide the sidebar, the file tree and the context rail, or show them again | |
| [ / ] | Step through the filters, in Threads | |
| ↵ | Open the step or the file in Files, in Overview | |
| J / K | Move through the threads, the pushes in Iterations, or the steps or files in Overview | |
| N | Show only what was pushed since you looked, in Overview | |
| S | Start with the riskiest file, or go on where you left off, in Overview | |
| R | Reply to the thread, in Threads; have Claude read again, in Overview after its read failed | |
| ↵ | Show the thread in Files, in Threads; open the pushes in Files, in Iterations | |
| F / T | Pick the pushes to compare from and to, in Iterations | |
| A | Show every change again, in Iterations | |
| ⇧⌘R | Ask for re-review, on your own pull request | |
| N / J / K | Move to the next or previous open thread, on your own pull request | |
| R | Reply to the picked thread, on your own pull request | |
| ↵ | Act on the picked thread, on your own pull request | |

## DevOps

| Keys | Does | Id |
| --- | --- | --- |
| ↵ | Open the work item | |
| S | Start a session from the work item, fix its failed build, or go to the session that is open | |
| R | Write in the discussion, on a work item's page and in Threads | |
| @ | Name someone, in a comment on a work item | |
| # | Link a work item, in a comment on one | |
| ! | Link a pull request, in a comment on a work item | |
| M | Move the work item to another state or sprint, from its page or the board | |
| D | Have Claude draft a reply, in Threads | |
| P | Show or hide the earlier messages of a long discussion, in Threads | |
| E | Edit Claude's draft, on a work item's page and in Threads | |
| I | Edit the text of the work item, on its page | |
| → / ← | Open the next part of a long description on a work item's page, or fold the last one; with ⇧, all of them | |
| ⇥ / ⇧⇥ | Step between My work, Sprint, Threads and All items | |
| N | Go to the next discussion that waits for you, in Threads | |
| X | Say Not now to the discussion that waits for you, or take that back, in Threads and on a work item's page | |
| PgUp / PgDn | Scroll the picked discussion, in Threads | |
| Esc | Leave the work item for what it was opened from | |
| C | Have Claude check a work item's acceptance criteria against its pull request | |
| D | Show or hide a work item's details, in a narrow window | |
| H | Show or hide a work item's history, on its page | |
| U | Write your stand-up, in My work | |
| O | Open the log of the failed build, in My work and on a work item's page | |
| L / H | Open a row in place, or close it, in My work | |
| Y | Keep the open item that nobody has touched for over a month, in My work | |
| B / X | Move that item to the backlog, or close it, on a sheet you send | |
| W | Open the waiting changes sheet (Outbox), when changes wait to go out | |
| T | Have Claude suggest the tasks of an item that has none, in Sprint | |
| B | Show the sprint as a board, or as a list, in Sprint | |
| H / L | Go to the column on the left or right, on the board | |
| [ / ] | Go to the sprint before or after, in Sprint | |
| V | Group the sprint and pick what it shows, in Sprint | |
| / | Go to the find field, in All items or from a sprint without items | |
| V | Pick the order and whether done items show, in All items | |
| ⌘R | Read your work, the sprint, your discussions, all items or the open work item from Azure DevOps again | |

## Space

| Keys | Does | Id |
| --- | --- | --- |
| N | Needs you | `space.needsYou` |
| J | Next card that waits | `space.nextCard` |
| P | Pull requests | `space.pulls` |
| D | DevOps | `space.devops` |
| Y | History | `space.history` |
| O | Home | `space.home` |
| 1–9 | Workspace 1 to 9 | |
| S | Start a session | `space.newSession` |
| R | Review or the session | `space.review` |
| A | Subagents | `space.subagents` |
| M | Message box | `space.message` |
| H | Focus the pane on the left | `space.paneLeft` |
| L | Focus the pane on the right | `space.paneRight` |
| W | Pane keys | |
| Z | Zen mode | `space.zen` |
| B | Fold or unfold the sidebar | `space.sidebar` |
| T | Light or dark | `space.theme` |
| , | Settings | `space.settings` |
| : | Command line | `space.command` |
| E | Earlier messages | `space.earlier` |
| F | Send feedback | `space.feedback` |
| ? | Every key | `space.shortcuts` |
| W H / J / K / L | Focus the pane that way | |
| W ⇧H / ⇧J / ⇧K / ⇧L | Move the session to that side of the layout | |
| W M H / J / K / L | Move the session into the pane that way, as a tab | |
| W V / S | Split the pane's tab out to the right, or below | |
| W X | Move the session to a row of its own | |
| W = | Even out the pane sizes | |
| W Z | Maximize the pane, or restore it | |
| W F | Maximize the stage or the plan beside the chat, or restore it | |
