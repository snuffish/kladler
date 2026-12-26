# Find anything

Get to a session, a card, a past conversation or a setting without the mouse. The palette finds what is open now,
History finds what ran before, and ⌘F finds text in what you are looking at.

## Jump with the palette

1. Press ⌘K.
2. Type a few letters of what you want. The letters only need to come in order, so `startsess` and `new` both find
   Start a session ([decision 0018](../decisions/0018-fuzzy-search.md)). The best match comes first.
3. Press ↵ to open it.

The palette searches the cards in Needs you, the sessions, the surfaces and decisions, your pull requests, your
work items, the commands, every row in Settings and every feature. Pull requests show once Azure DevOps is signed in and synced. Start with `!` to
search only them: `!1482` finds pull request 1482, and ↵ opens it in Pull requests. `#` does the same for
your work items, and `#9012` finds item 9012 in Azure DevOps even when it isn't yours. ⌘↵ on a work item
[starts a session from it](see-your-work-in-azure-devops.md#start-a-session-from-an-item). Tab and ⇧Tab step through the tabs above the results, one per group. Sessions list the one you saw last
first, so ⌘K then ↵ goes back to it.

A past surface reopens its session. A past decision opens History with that decision picked, and the preview shows what
you picked and the surface as it was. Type a word from the options, the reason, the cost or your note to find it. The
decisions of the repository you were last in come first. Archived sessions' decisions are not listed.

## Find a feature

To find out whether MoonVane can do something, press ⌘K and type what it is about, such as `undo`. Under **Features**,
after the other results, each feature has its group and keys, and ↵ opens the Tour on it: what it does, where to find it
and what it needs. A feature that is a command has only the command's row, and ↵ runs it.

The Tour (F1) lists every feature. Press ⌘F there and type to keep only those whose name, group, keys or way in match.
Esc empties the field, a second Esc leaves it, and a third leaves the Tour.

## Go to a file, symbol or line of a pull request

While you review a pull request, press ⌘P and type:

| Type | To go to |
| --- | --- |
| Part of a file's name or path, such as `worker` or `pay/pol` | That file |
| `@`, then part of a name | A function, class or type the pull request adds or changes |
| `:` and a number, such as `:42` | That line of the file in view, opening the unchanged lines that hide it, or the file's last line |

↵ goes there and closes the palette. ⌘↵ goes there and keeps it open, to look at several places in a row. ⌘P does
nothing while you type in a text field: press Esc first.

Symbols are found in C#, Razor, TypeScript, JavaScript, Python, PowerShell and SQL (what a script creates or alters). In
other languages the list may be short or empty, or name something that isn't a declaration.

## Find text in what you are looking at

![The find box at the top right of a review's diffs: the word room in the field, 3 of 22, buttons with their keys for the previous match, the next and close, and each match marked in the code](images/find.png#gh-dark-mode-only)
![The find box at the top right of a review's diffs: the word room in the field, 3 of 22, buttons with their keys for the previous match, the next and close, and each match marked in the code](images/find-latte.png#gh-light-mode-only)

1. Press ⌘F, in a text box too. The box opens at the top right of the pane you are in.
2. Type what you look for. Every match is marked, and the box counts them. It takes your text as it stands, in any case.
3. Press ↵ for the next match and ⇧↵ for the previous one.
4. Press Esc to close the box. The marks go, and you are back where you were.

It works in a review's diffs, a session's chat, stage and Plan pane, a coordinator's Landing, Notes and Rules tabs, a cloud
session view, Needs you, DevOps, a pull request's tabs and a file opened large. A diff is searched whole, also the files
you haven't scrolled to and those that are folded. So are folded turns in a chat and folded parts of a description. Going
to a match opens what hides it.

What the box can't search it says under the field, such as unchanged lines that a diff hides. Open those lines, and they
are searched too. In the list of pull requests, DevOps' **All items**, History, Settings and the Tour, ⌘F goes to the
view's own search field.

## Go there without the palette

The command line (`:`), the leader (Space, then N for Needs you or Y for History) and hints (F) get you to the same
places from the keyboard. [Use the keyboard](use-the-keyboard.md) shows each.

## Find a past session

![History: past sessions newest first with their project, age and surfaces, the filters above them, and the picked session on the right with how it started, its last messages, Reopen, Continue in a new session, Back to CLI and Archive](images/history.png#gh-dark-mode-only)
![History: past sessions newest first with their project, age and surfaces, the filters above them, and the picked session on the right with how it started, its last messages, Reopen, Continue in a new session, Back to CLI and Archive](images/history-latte.png#gh-light-mode-only)

1. Press ⌘Y for History.
2. Press / or ⌘F and type to search titles, transcripts, handoffs and surfaces. ↓ or ↵ goes to what it found. Esc empties
   the search, and a second Esc goes back to the list.
3. Step through the filters with ⇥: **Sessions**, **Plans**, **Surfaces**, **Decisions**, **This project** (the repository
   you were last in, its worktrees included) and **Archived**. Each says how many it lists, and shows once there is
   something under it.
4. Pick a row with a click or J and K. The preview shows how the session started and how it ended. L goes into the
   preview, where ⇥ steps through its buttons, and H goes back.
5. Double-click the row or press **Reopen** (↵) to go on in the same conversation, or **Continue in a new session** (⌘↵) to start a new one
   from a copy of it. The old conversation stays as it was. **Back to CLI** copies the command that resumes the
   session in a terminal instead.

Drag the edge between the list and the preview to give either more room. A double-click puts it back.

A decision is a question you answered on a surface. **Decisions** lists what you picked for each, in every repository.
Search finds one by its topic, an option, the reason, the cost or the note you wrote, and the preview shows the surface
as it was. **Copy as decision record** copies it as Markdown, with the context, the options and the consequences, for
the folder where your repository keeps its decisions. It has no number: give it the next one there.

Under a decision or a surface, **Open in a new session** has Claude show it again in a new session, to go on
refining it. The button beside it does that in the session you were last in. **Copy DSL** copies the surface's source,
to paste anywhere else. **Save as template** keeps the surface in the folder's `.moonvane/surfaces/`, where Claude finds
it in new sessions.

Right-click a session's row, or focus it and press ⇧F10, for **Reopen** (↵), **Continue in a new session** (⌘↵),
**Back to CLI** and **Archive** (**Restore** under **Archived**). The menu acts on the row you clicked, even when the
preview shows another, and a right-click does not move the preview. The review of a teammate's pull request only reopens
or archives: a pull request has one review, and Claude can't write in it.

**Worktrees kept** lists the sessions whose worktree is still there with nobody in it, and the preview says why.

**Archive** hides a session from History, and **Archived** lists it again with **Restore**. Its Claude Code
conversation stays on disk either way.
