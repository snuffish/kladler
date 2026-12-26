# See your work in Azure DevOps

See the work items assigned to you, and how your team's sprint goes, and answer your team, without leaving MoonVane.
Nothing in Azure DevOps changes until you press **Send**.

## Sign in

Sign in once in Settings › Accounts (⌘,), as the first section of
[review a teammate's pull request](review-a-teammates-pr.md) says. The token needs the right Work Items (Read), or Work Items (Read & write) to reply, move or edit.

## Open your work

Press ⇧⌘D, or **DevOps** in the sidebar, which counts your open items. They come in groups:

- **Needs you.** The latest build on one of your branches failed, and the build is for this item. A failed build that is
  for none of your items stands here by its branch. An item with a comment that waits for you stands here too, and its
  row says who asks. Answer in the panel beside the list (R), or press X for Not now, and it goes back to its group. In
  a window without the panel, press Enter to open the item and answer there. An item with a session open stays under
  With Claude.
- **With Claude.** A session you started from it is open. Press S to go to it.
- **In progress.** You or someone else started it.
- **Next.** Nobody has started it.
- **Waiting for others.** Your part is done, and it waits to be tested or closed.
- **Untouched for over a month.** Nobody has changed it for 30 days, whatever its state.

![My work: the team and the tabs on one row, a sentence that says two items need you, then the groups Needs you, With Claude, Next, Waiting for others and Untouched for over a month, one line for each item with its state, sprint and when it moved, and the picked item in a panel beside the list with the comment that waits and a field to answer it](images/devops-my-work.png#gh-dark-mode-only)
![My work: the team and the tabs on one row, a sentence that says two items need you, then the groups Needs you, With Claude, Next, Waiting for others and Untouched for over a month, one line for each item with its state, sprint and when it moved, and the picked item in a panel beside the list with the comment that waits and a field to answer it](images/devops-my-work-latte.png#gh-light-mode-only)

The groups go by what a state means in the team's process, so they work whatever your team calls its states. The row
shows the state by your team's own name, the sprint and when the item last changed. The sentence over the list says
what needs you first, then how much is with Claude, in progress and next. A long title is cut to one line while the
panel beside the list shows it whole; in a smaller window it takes two lines, and the sprint is left out.

Move with J and K, and press ↵ to open an item. When there is room, from a window about 1280 pixels wide, the
item you are on also shows in a panel beside the list, here, in the sprint and in **All items**: who has it, the
comment that waits for you with a field to answer it, its tasks under the state each is in, and its description. S starts a session
on it and M moves it, after you approve the move on its sheet. In a window at least 2000 pixels wide, **My work**
shows the whole item beside the list instead.

While the item shows beside the list, one click on a row lets you read it there, and a double-click opens it. In a smaller
window one click opens it. On a row under **With Claude**, opening the row opens its session. Right-click a row in
**My work** or **Sprint** for **Open**, **Start with Claude** (or **Go to the session**), **Move**, and **Copy link**.

Drag the edge between a list and what stands beside it to give either more room, here and in **Threads**, and the edge of an
item's details the same way. A double-click puts it back.

## Fix a failed build

1. Move to a row under **Needs you** and press L, or click its chevron. The row opens to why the build failed, as Claude read
   its log, and the lines around the failure. H closes it again.
2. Press S, or **Fix in a session**. A session starts in the repository's folder on your computer, and Claude gets the
   cause, the log and the branch. The item moves to **With Claude** while the session is open.

MoonVane takes the folder from **Local checkouts** in Settings › Accounts. Without one, New session opens with the same
filled in: pick the folder and send it.

O opens the whole log in Azure DevOps. [Needs you](answer-from-needs-you.md#failed-builds-on-your-branches) lists the same
builds, and says what the token needs for them.

## Keep an item nobody has touched, or let go of it

Move to a row under **Untouched for over a month** and press L, or click its chevron. The row asks whether the item is
still yours to do. Press Y, or **Keep it**, and it goes back to the group of its state. It asks again only when the item
has changed and then stood for another month. MoonVane remembers this itself and writes nothing to Azure DevOps.

If it isn't yours to do any more, press B to move it to the backlog of the team you follow, with nobody assigned, or X
to close it. A sheet shows what changes, with room for a comment, and nothing is sent until you press **Send**.

## Write your stand-up

1. Press **U**, or **Stand-up**, on **My work**. Claude writes what you did since the last working day, what you do today
   and what is in the way, from your items, pull requests and sessions.
2. Press **E** to change it, and ⌘↵ or Esc when you are done.
3. Press **C** to copy it, and paste it where your team talks. MoonVane sends it nowhere.

On a Monday it goes back to Friday. Pull requests in repositories that Claude may not read are left out.

## Read an item

The item's page starts with its whole title and who has it. Under that come its description, acceptance criteria, tasks
and discussion, each with its name at the left. Beside them stand its state, sprint, the
item it is part of, its sessions, branches, pull requests and attachments; in a narrow window, **Details** (D) shows those. A task also
shows what its parent item has to make true.

![A work item's page: a short head with the number, kind and state, the whole title and who has it, then Where it stands, Description and Acceptance criteria, each with its name at the left, and the item's details, sessions, code and attachments beside them](images/devops-item.png#gh-dark-mode-only)
![A work item's page: a short head with the number, kind and state, the whole title and who has it, then Where it stands, Description and Acceptance criteria, each with its name at the left, and the item's details, sessions, code and attachments beside them](images/devops-item-latte.png#gh-light-mode-only)

A long description is folded: you see what stands before its first heading, then one line for each heading. Press → to
open the next line and ← to fold the last one, with ⇧ all of them, or click a line. A long text without headings shows
its first lines and **Show all**. Folding changes nothing in Azure DevOps.

![A long description, folded: its first paragraph, then one line for each of its four headings with how many points it has and their first words](images/devops-item-folded.png#gh-dark-mode-only)
![A long description, folded: its first paragraph, then one line for each of its four headings with how many points it has and their first words](images/devops-item-folded-latte.png#gh-light-mode-only)

What waits for you stands first. When your build failed on the item, the page shows why. **Fix in a session** (S) starts
a session with the log, and O opens the log in Azure DevOps. If a session is already open for the item, S goes to it.
When someone waits for your answer, their comment stands over the field where you write it. **Not now** (X) sets it aside.

Click a task or the item it is part of to open that one. Click a pull request to see it in Pull
requests, where ↵ starts the review. One with ↗ after its title isn't in your list there, such as a closed one, and opens in Azure
DevOps. **Esc** goes back to where you came from, one link at a time. ⌘R reads the
item again. You can [reply](#reply-to-your-team), [move it](#move-a-work-item) and [edit its text](#edit-a-work-item) here.
To change anything else, such as who has it, press **Open in Azure DevOps**.

## Reply to your team

1. On an item's page or in **Threads**, press R and write. To name someone, type `@` and the start of their
   name, pick them with ↑ and ↓, and press ↵ or ⇥. The list has the people on the item first, then the team you follow,
   or the project's own team for an item of another project. You can also write the whole name yourself.
   To link a work item, type `#`, and for a pull request `!`, then its number or words from its title.
2. Press ⌘↵. A sheet shows the item, the comment and who gets an email, and what each number links. Nothing is sent yet.
3. Press **Send** (⌘↵). The comment is posted as you.

What you have written stays with the item, on its page and in **Threads**, until you send it or quit MoonVane.

**Draft with Claude** (D in **Threads**) has Claude write the reply, from the item and, when you let Claude read it, the code
of its open pull request. Only you see the draft. When nothing waits for you, the reply box stays empty and a quiet note
above it says why, with **Draft anyway** if you still want a follow-up. Press E to edit a draft, and ⌘↵ to send it the same way as your own words.
To stop drafts, turn off **Discussions** in Settings › Accounts.

In **Threads**, a discussion of more than ten comments shows its last ones, and what Claude makes of the earlier ones in a few
sentences. **Show earlier messages** (P) shows them all. Turning off **Discussions** stops these too.

When no answer comes, the comment may have arrived anyway. **Try again** looks for it first, so your team never gets it
twice. When you may only read, MoonVane says so and the field is off. If your token is why, make one with Work Items
(Read & write), and put it in with **Replace token** in Settings › Accounts.

Press **H** to see who changed what in the item, newest first. **Show older changes** goes further back, and H hides it.

## Move a work item

1. Open the work item and press **M**, or click its state at the top.
2. Pick the new state, the next sprint or the backlog. A sheet shows everything that will be sent. You can add a comment to it.
3. Press **Send** (⌘↵). The item is moved as you.

If your team's process wants another field first, such as a reason, the sheet asks for it. If someone else has moved it in the meantime, nothing is sent and the sheet says where it is now.

The sprint and the backlog are those of the team you follow, so they show only on items of its project.

## Edit a work item

1. On the item's page, press **I** to edit its description. The title and the acceptance criteria have an **Edit** of
   their own beside them.
2. Write, then press ⌘↵. A sheet shows the text as it is now and as it becomes. Nothing is sent yet.
3. Press **Send** (⌘↵). The text is changed as you. Azure DevOps keeps the old one in the item's history.

Bold shows as `**bold**`, a link as `[its name](https://…)`, a point starts with `-` and a heading with `#`. You can
write new ones the same way. A text with something that would be lost here, such as a table or a picture, has **Edit in Azure DevOps**
instead.

What you have written stays on the page until you send it, press Esc or quit MoonVane. If the same
text changed in Azure DevOps in the meantime, nothing is sent and the page shows both. **Keep theirs** (↵) drops what you
wrote, **Edit both together** (I) puts both in the field, and **Save mine over it…** opens the sheet again.

## Check the acceptance criteria

When an item has a list of acceptance criteria and an open pull request, press **Check the criteria** (C) on its page.
Claude reads the pull request's branch and says for each criterion whether it is **Met**, **Under way** or **Not
started**, with the file or test it goes by. **Couldn't tell** means that the code doesn't show it.

You can leave the page while Claude reads. What it found stays with the item. When the pull request gets new commits, or
the criteria change, the page says so and offers **Check again**.

Claude only reads: nothing changes in Azure DevOps. To keep it out of a repository, use **Per-repo opt out** in
Settings › Accounts.

## Start a session from an item

1. Press S on the item in **My work**, **Sprint** or **All items**, or **Start with Claude** (S) on its page. Or press
   ⌘K, find it by its words or by `#` and its number, and press ⌘↵.
2. Check what Claude gets to read, listed under the message box: the item, what it belongs to, its discussion, branches
   and pull requests. Press **×** to leave a part out.
3. Pick the folder if MoonVane asks for it. It remembers the folder for the project's next item.
4. Change the message if you like, and press **Send** (↵).

The session takes the item's title as its name, and its row in the sidebar shows the item's number. While it is open, the
item's mark in the lists shows how the session is doing, and S goes to it. The item's page lists its sessions in the
sidebar, done ones too.

### Link its pull request

When the session's branch gets a pull request, a card over the message box offers to link it and to move the task to
your team's review state. When the pull request is merged, it offers to close its tasks, with 0 hours left. A draft
waits until it is ready.

1. Take the tick off what you don't want sent.
2. Press **Send** (⌘↵), or **Not now** (Esc) to leave everything as it is. MoonVane doesn't ask again.

If only some of it went out, the card says which, and **Try again** sends the rest. To never be asked, pick **Never**
under **Pull requests and their tasks** in Settings › Accounts.

MoonVane itself gives Claude no access to Azure DevOps. If your own Claude Code setup has Azure DevOps tools (such as an
MCP server or the Azure CLI), they stay available by default, and the start panel offers a toggle to turn off detected
Azure DevOps MCP tools for that session. To never give Claude discussions, turn off **Discussions** in Settings › Accounts.

## Follow your team's sprint

Press ⇥ for the **Sprint** tab. The first time, pick your team in Settings › Accounts; later, switch in the menu beside
the team's name. The token needs the right Project and Team (Read).

The sentence on top says how the sprint goes, and the items come in groups:

- **Standing still.** Neither the item nor its tasks changed for three whole working days.
- **Moving.** Someone changed it since.
- **Done.** One line, until you open it.

![The Sprint tab as a list: the sprint and its dates, Everyone or Mine, List or Board, a sentence that says how the sprint goes, then the groups Standing still and Moving and a line for what is done, each item one line with who works on it, a piece for each task and when it moved, and the picked item in a panel beside the list](images/devops-sprint.png#gh-dark-mode-only)
![The Sprint tab as a list: the sprint and its dates, Everyone or Mine, List or Board, a sentence that says how the sprint goes, then the groups Standing still and Moving and a line for what is done, each item one line with who works on it, a piece for each task and when it moved, and the picked item in a panel beside the list](images/devops-sprint-latte.png#gh-light-mode-only)

MoonVane leaves out weekends and the team's days off, and it doesn't use hours. After the sentence it says how much of
the current sprint is done and how many of its working days are gone.

Each item is one row: who works on it, a piece for each of its tasks, and when it last moved. Go to an item to see its
tasks beside the list, under the state each is in, in a window that has room for the panel; click a task to open it. In
a narrower window, press ↵ to open the item's page, which lists them. **Mine** shows only the items you have, or have a
task of.

Press **V** to group the items by person, epic or type instead, and to hide the done ones or show only bugs. MoonVane
remembers what you pick for each team.

Press **B** to see the sprint as a board, in the columns of your team's own taskboard, or one for each state when the
team made none. J and K go through a column, H and L to the one beside it, and ↵ opens the task. What is done waits in
a narrow column until you open it. **V** groups the tasks by item or person, or not at all. Items without
tasks wait on one line at the foot of a column, by their state; click the line, or go to it with J and press ↵, to
see them.

![The sprint as a board: a column for each of the team's states with its tasks as cards, each with its title, its number, the item it belongs to and who has it, the columns in between stacked, what is done in a narrow column, and the picked task in a panel beside the board](images/devops-board.png#gh-dark-mode-only)
![The sprint as a board: a column for each of the team's states with its tasks as cards, each with its title, its number, the item it belongs to and who has it, the columns in between stacked, what is done in a narrow column, and the picked task in a panel beside the board](images/devops-board-latte.png#gh-light-mode-only)

Press **M** on a task to move it to another state. You see what is sent before anything is, as on its page, and the task
changes column once Azure DevOps has taken it.

In a window that is 1440 px wide or more, the task you are on also shows beside the columns, with its text, the item it
is part of, and what that item has to make true.

Press **[** for the sprint before and **]** for the one after, or pick one in the menu on the sprint's name, which
says how many items each has. **Older sprints…** there lists the rest. A
past sprint says how many of its items were finished; an item that was moved to another sprint counts there. A coming one says which items aren't ready: they have no tasks yet,
or nothing says when they are done. In a sprint without items, press **/** to find some in **All items**.

## Break an item into tasks

1. Go to an item without tasks in a coming sprint, and press **T**, or click **Tasks** on its row.
2. Claude reads the item, and how your team split others in the current sprint, and suggests tasks.
3. Click a title, the hours or the person to change it, and untick what you don't want. A task goes to nobody until
   you pick someone in your team.
4. Press ⌘↵ to create the ticked ones under the item, in its sprint.

Nothing is created before that. When Azure DevOps doesn't take one, the sheet says which tasks exist, and the next try
makes only the rest.

## See who waits for whom

Press ⇥ until **Threads** shows, or click it. It lists the discussions that mention you, and those on your own open items:

- **Waits for you.** Someone mentioned you, and you haven't written since. The tab counts these.
- **You wait for others.** You wrote last, and asked something or named someone.
- **Quiet.** Nobody waits for anybody. These are folded to one line.

A sentence over the list says how many wait for your answer, and since when. Each discussion is two lines: the item's
title, then the last words, with their age and the number of messages at the right.

![The Threads tab: a sentence that says how many wait for your answer, the discussions under Waits for you and You wait for others, two lines each, the quiet ones folded to one line, and the picked discussion beside the list with the comment that waits marked over a field to answer it](images/devops-threads.png#gh-dark-mode-only)
![The Threads tab: a sentence that says how many wait for your answer, the discussions under Waits for you and You wait for others, two lines each, the quiet ones folded to one line, and the picked discussion beside the list with the comment that waits marked over a field to answer it](images/devops-threads-latte.png#gh-light-mode-only)

J and K move through the list and show the whole discussion beside it, with what waits for you marked. N goes to the next
one that waits for you, PgUp and PgDn scroll the discussion, and ↵ opens the item. Azure DevOps remembers a mention for 30
days; after that, only discussions on your own items show here.

Press X for **Not now** when a discussion can wait: it goes to the quiet ones, until someone mentions you there again.
Pick it there and press X to put it back. Nobody else sees this.

A new mention also shows in [Needs you](answer-from-needs-you.md), and alerts like a card.

## Find any item

Press ⇥ for the **All items** tab. It lists every open item of your team's project, the newest first, one line each:
the title and number, what it is part of, who has it, its state, its sprint and when it last moved. Where the panel
beside the list leaves little room, the list leaves out what it is part of and the sprint, and the panel says both. Hover a picture for the name.

![The All items tab: a field to find an item, a sentence that says how many items are open, then one line for each item with its title and number, what it is part of, who has it, its state, its sprint and when it moved, and the picked item in a panel beside the list](images/devops-all-items.png#gh-dark-mode-only)
![The All items tab: a field to find an item, a sentence that says how many items are open, then one line for each item with its title and number, what it is part of, who has it, its state, its sprint and when it moved, and the picked item in a panel beside the list](images/devops-all-items-latte.png#gh-light-mode-only)

- **Find one.** Press / and type words from its title, or its number. Done items are found too, and the words are
  marked in the titles. **Esc** clears the words.
- **Change the list.** Press V to put what moved last first, or to show done items too.

It looks in titles and numbers only. When nothing matches, **Search there** opens the search in Azure DevOps, which also
looks in descriptions and comments.

## When it can't be read

MoonVane reads your work and your discussions every 5 minutes, and the sprint and an item's page when you open them. It
keeps the last read of your work on your computer, with your team's current sprint and the last 50 items you opened,
or stopped on in **Threads** or beside **My work**.
When a read fails, the last ones stay, all but your discussions and failed builds also after a restart, and a band
above them says why and when they were read:

- **You are offline.** MoonVane tries again by itself. Press **Try again** (⌘R) to do it now.
  Discussions and failed builds aren't kept on disk, so after an offline restart **My work** and **Needs you** note
  that what needs you there isn't known until you're back, and ⌘K searches only your kept items.
  On an item you have opened before, a reply, an edit or a move to another state waits and goes out when you are back
  (unopened items need a connection once to read first). Press W to see what waits, and to edit it or remove it. If
  someone changed the item first, you are asked before yours goes out. Moving an item to another sprint needs a
  connection.
- **Azure DevOps answered with an error.** The band says when the next try is. **Try again** (⌘R) doesn't wait for it.
- **Your Azure DevOps sign-in has run out.** Press **Sign in** (⌘,), then **Replace token** under
  Accounts, and type a new one. Don't sign out: that removes the kept items.
  If you sign in with the Azure CLI, run `az login` and press **Try again** (⌘R).

When Azure DevOps doesn't give you the team you follow, **Sprint** says that you have no access to it, or that it no
longer exists. Ask the team's administrator for access, or press **Pick another team**.

When only one organization fails, the band names it and the others are up to date. Signing out removes the kept items.
