# Review a teammate's pull request

Review an Azure DevOps pull request in MoonVane, with Claude's first read to start from. Claude reads the code and
drafts; only you post. You need an Azure DevOps account and a pull request that asks for your review.

## Sign in once

1. Open Settings › Accounts (⌘,).
2. Sign in with your organization's name and a personal access token made for it, or with the Azure CLI if `az` is
   signed in on this computer. The Azure CLI reaches every organization you are in.

Settings lists the rights a token needs and, once you are signed in, which of them yours has. It needs Project and Team (Read) to sign in, Code (Read & write) to post your review, Identity (Read) to find pull requests that ask one of your
teams, and Work Items (Read) to show the titles of linked work items, or Work Items (Read & write) to also
[reply to your team](see-your-work-in-azure-devops.md#reply-to-your-team). MoonVane keeps the token encrypted with your system's keychain, and refuses to keep it
without one. A token made for *All accessible organizations* stops working on 27 January 2027, and Settings says so if you
use one. It syncs your pull requests then, and every 5 minutes after.

## Pick a pull request

Press ⇧⌘P, or **Pull requests** in the sidebar. The list is in the order to take it, and each row says why it stands
there:

![The pull requests: a sentence that says what to review next, then the groups Review now, Yours, needs you, and Yours, ready to merge, each row with why it stands there and how long it takes, then the folded groups under Later, and the first pull request in a panel beside the list](images/pr-inbox.png#gh-dark-mode-only)
![The pull requests: a sentence that says what to review next, then the groups Review now, Yours, needs you, and Yours, ready to merge, each row with why it stands there and how long it takes, then the folded groups under Later, and the first pull request in a panel beside the list](images/pr-inbox-latte.png#gh-light-mode-only)

- **Review now.** New pushes since your vote come first, then those where only your vote is missing, then the ones that
  have waited longest, then those that ask your team. One that builds on another stands right under it, with
  **Review !n first**: its branch starts from the other one's.
- **Yours, needs you.** A conflict, a failed build, comments to answer, a vote against, or no reviewers.
  [Have Claude start on it](#have-claude-start-on-your-own) from here.
- **Yours, ready to merge.** Approved, with every policy passed and no conflict. [Merge it](#merge-your-own) from here.
- **Waiting for others.** You have voted, or someone else has something to fix or a vote to cast.
- **Dependency updates.** What Renovate and Dependabot opened. Those that passed can be reviewed in one go: **Review n
  together** opens the first, and the next one each time you post your vote. Leave a review, and it stops there. An
  update that failed or conflicts says so and is reviewed by itself.
- **Your drafts.**

The sentence on top names the one to review next, how many of your own need you, and about how long the reviews take.
When the list is long, the last three groups are folded under **Later** to a line each: picking one shows its pull
requests in the panel beside the list with **Unfold group** (↵). Click one or press L or ↵ to open it, and H on a
closed row to fold it again.

At the end of a teammate's row stands about how many minutes a review takes. Three bars before it mean that Claude found
something to look closer at: red for a likely bug, orange for something worth asking. Hover over it to see what, and how
much changed. Both come from Claude's first read, and neither changes the order. One you have started says how far you
are, such as *6 of 21 read*.

The picked pull request stands beside the list: what it does and for which work item, what is new or in the way, how the
votes and the checks stand, what to read in which order, and its branch. Hover over the votes to see each one. When its author has
pushed since your review, **Review what's new** (↵) shows only those pushes and **Whole pull request** (A) all of it,
and your oldest comment without an answer is quoted. Click a row to look at another; a double click, or ↵, opens its
review. In a wide window (from 2000 pixels) the steps show their lines too, and you can drag the edge between the two to
give either more room; a double click on it puts it back.

Click the work item to open its page in DevOps. **Esc** there comes back to the pull request.

In a narrow window the first one is open under its row instead. Click another row, or press L on it, to open that one,
and H to close it.

To find one, press / and type a part of its title, its number, a person, a repository, a branch or a task. ↑ and ↓ move
among the matches, ↵ goes to one, and Esc brings the whole list back.

**View** (V) lists them another way: grouped by person or repository, the oldest or the shortest first, without
dependency updates or drafts, or only one repository or person. A chip over the list says what is left out; click it to
have it back. MoonVane remembers your choices.

A sync runs every five minutes, and R runs one now. When one fails you keep the last list, with a line over it that says
why, how old the list is and what to do: you are offline, your sign-in has expired, or Azure DevOps answered with an
error. An organization that couldn't be read is named there too, so you know that its pull requests are missing.

Tab and ⇧Tab step through **Everything**, **To review · n** and **Yours · n**, and an empty tab offers **Show all**.
Move with J and K, or go to the next one to review with N. The key bar at the foot shows **S start with Claude** only
when Claude can start on the picked pull request's next step. Press **Start review** (↵). Right-click a row, or focus it and press ⇧F10,
for **Start review** on that row (**Work through comments**, with **Start review** beside it, on your own pull request).
Esc in a review brings you back to its row, where J and K go on. Inside a review, **Files · n** leaves out generated
files, right-clicking a file row opens its menu (Open in editor, Copy path, Mark viewed), definition peeks follow Settings ›
*Wrap long lines*, and the Threads tab shows the **R** shortcut on **Reply**.

Claude reads each pull request that waits on you in the background, in a clone MoonVane keeps for itself. Until the
read is done, the panel says so, and you can start without it. If the read fails, the panel says why it stopped, and
**Read again** (R) has Claude try once more. Settings › Accounts can turn this off, for every repository or
for one.

## Have Claude start on your own

When something is in the way of one of your own that Claude can work on, pick it. The panel has a button for it. Press it, or S:

- **Solve with Claude** merges the branch you target into yours and solves the conflicts. Claude asks you where the two
  want different things.
- **Find the cause** looks for why the build failed, and says so before it changes anything. Claude can't read the
  build's log in Azure DevOps, so it runs what the build runs.
- **Draft answers** writes an answer to each open comment, for you to read and send.

MoonVane shows the pull request's session and tells Claude what to do there. Nothing is pushed or sent: that stays with
you, as [work through comments on your pull request](work-through-comments-on-your-pr.md) says.

## Merge your own

Press M on a pull request under *Yours, ready to merge*, or **Merge…** in the panel. MoonVane asks first: the dialog says who
approved, that the build passed and that it merges cleanly, and what will happen. *Squash into one commit* and *Delete
the branch* are ticked; closing its tasks is not. **Merge into main** (⌘↵) merges it in Azure DevOps, and Esc leaves it
as it is.

If someone pushed since the list was read, or a policy says no, nothing is merged and the dialog says why. While the list
is an old one, as when you are offline, the panel says *Merge when synced*.

## Find your way in

The review has four tabs and opens on Overview; **Review what's new** opens on Files instead. Tab and ⇧Tab step through
them, unless you are typing in a box:

| Tab | Shows |
| --- | --- |
| Overview | What the pull request does in a sentence, the author's description, its work items, branches and tags, and Claude's walkthrough of the change step by step, beside your review so far, policies and reviewers. |
| Files | Every changed file as a tree, under Claude's chapters or by folder. |
| Threads | Every comment thread: open, resolved and your drafts. |
| Iterations | The pushes, newest first, and what changed between two of them. |

The walkthrough explains the change in at most eight steps, one under the other. Each has a few sentences, the real lines from the diff with
Claude's notes under them, and sometimes a likely bug or a question worth asking. J and K go to the next and previous
step, ↵ opens its lines in Files, and C drafts a comment on them without leaving the step. **Start with the riskiest file** (S), at the
right, opens the file with the first likely bug; once you have viewed a file, it continues where you left off. A pull request Claude read
before it wrote walkthroughs shows where to look and what changed by chapter instead, and ↵ starts with the riskiest
file.

A note at the top says when something needs you to know it. While Claude is still reading, or if its read failed, you get
the files biggest first instead of the walkthrough, and **Read again** (R) has Claude try once more. After a new push,
the note says who pushed and which steps to look at again, and **Show only what's new** (N) opens just those changes.
Once you have viewed every file, your comments stand before the steps to read through. Nothing is posted before you finish the review.

When Claude split the pull request into chapters, the file tree on Files lists them in the order to read them, and the
one you're in stands at the top of the rail on the right: what it does, what to check and how long it takes.
**Read this chapter** there shows only its files, and **All files** brings the others back. ⇧C goes to the open chapter
in the tree, and ]] and [[ open the next and previous one.

On Files, Vim's motions move through the diffs: ]c and [c go to the next or previous change, ]t and [t to a thread, ]s
and [s to one of Claude's suggestions, and ]f and [f to a file. gg and G go to the top and bottom of the file you are
in. The cursor goes along to the line, which lights up for a moment. zc folds the change you are in to its header (zo opens it again). The status bar says where you landed, such
as *change 3 of 9*. At the last one they stop, unless **Wrap at the ends** is on in Settings › Vim.

## Read and comment

![The Files tab: the file tree down the left, its first chapter open on its folder and file, two suggested comments on lines the diff doesn't show as dashed drafts with Add to my review, Edit and Discard, then the first two files' diffs, the second with a teammate's thread under a line marked with a purple dot, and the context rail on the right with Claude's read of the first file and Ask Claude](images/pr-review.png#gh-dark-mode-only)
![The Files tab: the file tree down the left, its first chapter open on its folder and file, two suggested comments on lines the diff doesn't show as dashed drafts with Add to my review, Edit and Discard, then the first two files' diffs, the second with a teammate's thread under a line marked with a purple dot, and the context rail on the right with Claude's read of the first file and Ask Claude](images/pr-review-latte.png#gh-light-mode-only)

1. Pick a file in the tree on the left to go to it. Claude's chapters come first, in the order to read them: click one to
   open it and see its files in their folders. The file you're reading is marked in the tree, and its chapter opens as you
   get to it. A chapter's ring is ticked once you've viewed all its files; press it
   to mark them all viewed, and again to take that back. A folder has such a ring at its end when you point at it. A
   Spark marks a file Claude suggests a comment on. A number after a speech bubble counts your drafts and the open
   threads on the file. Press the ring before a file to mark it viewed; it turns into an orange dot when the file changes
   after that. A folded folder or chapter shows the Spark and the count of what is in it. Under the list, **Hide viewed**
   leaves only what is left to view, and **Fold all** and **Unfold all** fold or open every folder.
   After a click in the tree, ↑ and ↓ move in it without moving the diffs, → and ← open and fold, ↵ goes to the file and
   V marks the file, folder or chapter you are on. To browse the files as in a file explorer instead, press **Folders** over the list:
   every file by folder, with the diffs in the same order. MoonVane remembers which one you use.
   Press / to filter the tree: type a part of a file's name, the first letters of its words or a part of its folder. ↵ goes
   to the first match, ↓ into the tree, and Esc clears the box. ⌘B hides the tree, so the diffs take the whole width, and shows it again.
2. The rail on the right starts with the chapter you're in and what to check in it (tick each item as you go; the ticks
   stay, even after a restart). Then it follows the file you're reading: why Claude put it where it is, where the names it declares are used in the rest of the
   pull request, and its threads. Click a use or a thread to go there. ⌘\\ hides the rail and shows it again.
   The strip at the diffs' right edge is the whole file: its changes, threads, suggestions and your drafts, with a band
   over the lines you see. Hover a mark for its name, press the strip to go there, or drag to scroll.
3. Read each file and press V, or tick **Viewed** in its header, to mark it viewed. The marks
   are still there after a restart, and a file that changed since counts as not viewed. The header stays at the top of the
   diffs while you read the file; press its name to go back to the file's top. Under it, a line names the class and
   method you are in; press one to go to where it starts. Long lines wrap at the pane's edge; W in a file, or its
   **Wrap**, unwraps it. ⌘P
   [goes to a file, a symbol or a line](find-anything.md#go-to-a-file-symbol-or-line-of-a-pull-request). Generated
   files, such as migrations and lock files, wait folded in the **Generated** row at the end of the list, start
   folded in the diffs, and leave the viewed count
   ([decision 0037](../decisions/0037-generated-files.md)).
4. To see what a call does without leaving the review, rest the pointer on its name: a peek shows the code around its
   definition, with the file and line and whether the pull request adds it. From the keyboard, press g then d on a line;
   press them again for the next name on it. If several declarations fit, pick one from the list. Press ↵ to go
   to the definition; a file outside the pull request opens in the peek, with a cursor to move, select and copy with. Press
   ⇧↵ to list where the pull request uses the name, and pick a line to go there. Esc closes the peek.
   MoonVane searches its own copy of the pull request's code, which it fetches for Claude's first read, by name, so a
   peek can miss a definition or list one from an unrelated class.
5. Claude's suggested comments show under their lines, folded to one line each, and a dot in the gutter marks the
   line. Press N to open the next one (the last one folds), or click one to open it. Then press A to add it to your
   review, E to edit it first, or X to discard it. Suggestions on lines the diff doesn't show wait above the files.
6. To write your own comment, press **+** beside a line, or its number. For a word or any other part of the code, select
   it and press **Comment** (C): the comment is on just that, here and in Azure DevOps. For several lines, drag down
   their numbers, or select them with ⇧ and the arrows from the cursor and press ↵; the range stays on
   one side, old lines or new. To suggest the code itself, press **Suggestion** (⌘G) on new lines and edit the lines
   it puts in the box; the change shows as a small diff, and posts as Azure DevOps' own suggestion, which the author
   applies with **Apply changes** and commits. Teammates' threads show under their lines too, with their suggested
   changes drawn the same way.
7. Press ⌘L to ask Claude about the pull request. The conversation stands beside the diffs, or in a sheet under them
   while the rail is hidden, and is still there when you come back to the review. To ask about some lines,
   select them and press ⌘L: a box opens under the last one. Its answer can
   become your comment on those lines with **Turn into comment** (C); **Ask more** (⌘L) goes on, and Esc closes the box.
   Press ⌘L on the same lines to see it again. Click a `file:line` in an answer to go to that line. A comment Claude suggests shows as a draft at its line, with the
   same keys as in step 5. Where **Settings › Accounts** has Claude read no code, there is no one to ask, so ⌘L does
   nothing.

The header shows how far through you are: how many files you have viewed and, when Claude split the pull request into
chapters, about how many minutes are left in the chapters you haven't finished.

To read with nothing beside the code, press ⇧Z for zen mode (or Space then Z). The sidebar, the file tree, the rail and
the tabs hide, and the header keeps one line: the pull request, how many files you have viewed and the chapter you're
in. Press ⇧Z or Esc to bring them back. The review stays in zen mode while MoonVane runs, also when you switch tabs or
come back to it, and starts without it after a restart. In a window narrower than 960px, or a narrow pane, the review is one column
already, so ⇧Z does nothing.

A teammate's review is a session of its own: it has a row in the sidebar with the files you have viewed and your drafts,
you can place it beside another session ([Work in workspaces](work-in-workspaces.md)), and it is there again after a
restart. Start review on the same pull request shows the same session. Claude knows its first read from the start and can
only read in it, so its menu has no Hand off, Run as phases or Back to CLI. Archive it (⌘⌫) when you are done; History
lists it by its pull request, and **Reopen** there brings it back while the pull request is open. If Settings › Accounts has Claude read no code
in the repository, the review opens in Pull requests instead and has no row.

When a push comes while the review is open, Claude reads it, and the session's row says **Needs you** with how many of
the open threads the push answers. Open the session: Ask Claude shows what changed, and what it says of each thread.

Your drafts stay in MoonVane until you post them, even after a restart. Nobody else sees them. If MoonVane closes while
it posts them, the ones that went out are gone from your drafts when you open it again, and **Finish review** says which
one may have gone out too.

The foot of the review lists the keys for what has the focus, at most six: a suggestion's A, E, X and N, a line's
↵ to comment, the tree's ↑ ↓, ↵ and V. Press `?` for every key the review answers to.

Drag the edge of the file tree or the context rail to give it more or less room, or focus the edge with Tab and use the
arrow keys. A double-click puts it back. The lists on Threads and Iterations and the rail on Overview work the same.

## Settle threads

On the Threads tab, [ and ] step through **Open**, **Resolved** and **All**, and J and K pick a thread. Here R replies and X resolves the thread. **Won't fix** closes it
without a change. These wait as drafts with your comments. **Show in Files** (↵) goes to the thread's file, which opens
even when you have viewed it. When the pull request no longer changes that file, you stay on Threads and it says so.

When the author pushed since your review, Claude reads the push and says, for each open thread, whether it answers
it. **Turn into a reply** makes Claude's reply your draft.

Right-click a thread in the list, or focus it and press ⇧F10, for its menu, titled with the file and line. It offers
**Turn into a reply** (where Claude has a reply), **Resolve** and **Won't fix** (on an open thread you haven't settled),
**Show in Files** and **Reply**, each as its button or key does. A right-click does not pick the thread.

Comments read as Azure DevOps shows them: Markdown with its links, tables, quotes and emoji, and a bot's **Details**
folded until you open it. Images in a comment show as their alt text, and other HTML as plain text.

![The Threads tab: open and resolved threads on the left, the picked thread on the right with its code as it is now, the comments, Claude's verdict that the latest push hasn't answered it with Turn into a reply, and Resolve and Won't fix](images/pr-threads.png#gh-dark-mode-only)
![The Threads tab: open and resolved threads on the left, the picked thread on the right with its code as it is now, the comments, Claude's verdict that the latest push hasn't answered it with Turn into a reply, and Resolve and Won't fix](images/pr-threads-latte.png#gh-light-mode-only)

## Compare pushes

On the Iterations tab, the push you reviewed and the latest are compared by default. Press F and T to pick the two
pushes to compare, then ↵ to read only those changes in Files. On this tab, A shows every change again.

![The Iterations tab: the pushes newest first, iteration 2 marked To and new since your review, iteration 1 marked From, Open in Files and All changes below them; on the right, what Claude says the push changed, its commits and the files changed since iteration 1](images/pr-iterations.png#gh-dark-mode-only)
![The Iterations tab: the pushes newest first, iteration 2 marked To and new since your review, iteration 1 marked From, Open in Files and All changes below them; on the right, what Claude says the push changed, its commits and the files changed since iteration 1](images/pr-iterations-latte.png#gh-light-mode-only)

## Finish your review

1. Press **Finish review** in the header (⇧⌘↵, or ⌘↵). Its count says how many drafts it sends. Its ▾ opens it
   with a vote already picked.
2. Check your drafts at the top: each comment, reply and resolved thread, with its file and line. **Jump** closes the
   sheet and shows the draft in Files; **Remove** drops it from your review.
3. Pick a vote: **Approve**, **Approve with suggestions**, **Wait for author** or **Reject**. None is picked for you.
4. Press **Post** (⌘↵). It says what it sends, such as **Post 2 comments and vote**.

MoonVane posts your comments, then the threads you settled, then your vote. If something fails, it stops there and
keeps what didn't go out as drafts, so you can post again. **Open in Azure DevOps** opens the pull request in your
browser.

If someone pushed while you were reviewing, the first **Post** sends nothing. It says who pushed and which commits, and
where each comment goes now, such as `src/pay.ts:10 → 14`, or that its line changed. **See what changed** (S) shows the
push in Files and keeps your comments. **Post** again sends them: each follows its line, and one whose line changed goes
on the version you read. If there is yet another push by then, you are told of that one too.

Once your vote is out, the review's session is marked done, until the next push or **Mark not done** (⌘D). Its row says
how many drafts it still holds.

When the pull request is completed or abandoned, or no longer asks you for a review, the session is archived by itself;
History keeps its conversation. If you still have drafts that never went out, the session stays and lists them:
**Discard 2 drafts and archive** drops them.
