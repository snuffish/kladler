# Run work in the cloud

A cloud session is Claude Code running on claude.ai, on a clone of the repository, so the work goes on with this computer
closed. It runs on your claude.ai plan. MoonVane fills in the task, keeps a row for the session and shows what it pushes.
You write to it on claude.ai.

You need a folder whose `origin` is on GitHub and a claude.ai account that can reach that repository. To see when Claude
asks you something or is done, you also need GitHub's CLI, `gh`, signed in.

A folder whose `origin` is on Azure DevOps works too, once your claude.ai environment
[has a token for it](#set-up-azure-devops). This page says GitHub throughout;
[what differs on Azure DevOps](#what-differs-on-azure-devops) has the rest.

## Send the work

1. On home, pick the folder and type the task.
2. Press **This folder** in the message box and choose **Run in cloud** (4). The button now says **Run in cloud**, the
   line under the question says the repository and the branch the session starts from, and the mode and model are
   gone: claude.ai has its own.
3. Read the lines under the buttons. A cloud session starts from the repository's default branch on GitHub, so
   commits and files that aren't there yet are counted in a second line. Push them first if the task needs them.
4. Press **Open on claude.ai** (↵). Your browser opens claude.ai with the task and the repository filled in. After
   your words, the task asks Claude to work on a branch MoonVane named, to open a draft pull request with its first
   push, and to comment there when it waits for you or is done.
5. Press send there.

![Home with Run in cloud picked: the path line says github.com/acme/shop-web at main and that it runs on claude.ai, Send says Open on claude.ai, and the lines under the buttons say that you press send on claude.ai and that two commits here aren't on GitHub](images/cloud-new.png#gh-dark-mode-only)
![Home with Run in cloud picked: the path line says github.com/acme/shop-web at main and that it runs on claude.ai, Send says Open on claude.ai, and the lines under the buttons say that you press send on claude.ai and that two commits here aren't on GitHub](images/cloud-new-latte.png#gh-light-mode-only)

## Read its row

MoonVane keeps a row for the session at the top of `WORKSPACES`, named after the task's first line. Its last line starts
with `cloud`, then the repository and the branch Claude is asked to push to.

![The sidebar with five cloud sessions first: one opened on claude.ai, one that asks you, two that pushed and one that is done, each with cloud, the repository and its branch on its last line. The one opened on claude.ai is shown: "Nothing on GitHub yet."](images/cloud-rows.png#gh-dark-mode-only)
![The sidebar with five cloud sessions first: one opened on claude.ai, one that asks you, two that pushed and one that is done, each with cloud, the repository and its branch on its last line. The one opened on claude.ai is shown: "Nothing on GitHub yet."](images/cloud-rows-latte.png#gh-light-mode-only)

| The row says | What it means |
| --- | --- |
| **Opened on claude.ai** and how long ago | MoonVane opened claude.ai with the task, and nothing is on GitHub yet. |
| **Pushed**, how many commits and how long ago | Claude pushed to the branch. |
| **Pushed · no news since** a time | The last push is more than an hour old. |
| **Asks you**, with the waiting ring | Claude's newest comment on its pull request says it waits for you. |
| **Done** and the pull request, with the done ring | Its comment says it is done. A line under it has the lines and commits it pushed. |
| **Merged** or **Closed** and the pull request | The pull request is merged, or closed without that. The work is over. |
| **Pushed · gh is missing**, or isn't signed in | MoonVane can't read the pull request, so the row stops at Pushed. [Fix it](when-something-goes-wrong.md#a-cloud-sessions-row-says-gh-is-missing). |
| **Can't read GitHub** | Git couldn't read the branch. The row's view has git's reason and **Check again**. When the folder you started from is gone, [show MoonVane where it is](when-something-goes-wrong.md#moonvane-cant-find-a-cloud-sessions-folder). |
| **Brought home** and a time, on a line of its own | You [brought the work home](#bring-it-home) then. |
| **Brought home** and how many **pushed since** | The branch got commits that your worktree lacks. [Get them](#get-what-it-pushed-since). |

MoonVane reads GitHub every minute, with git in the folder you started from and with `gh`, so it can't see whether the
session is working now. Only comments by whoever opened the pull request count. **Done** stays while you comment or push
to the branch yourself, and goes back to **Pushed** when the session commits again. **Asks you** goes with any later
comment or push.

**Remove the row** (⌘⌫), also in the row's right-click menu, takes the row away and leaves the session and its branch
alone. MoonVane can't follow that session again, so it asks first, unless the work is merged or closed. Press **Remove
the row** (↵) or **Keep it** (Esc).

## See what it did

Press the row. Its view says where the session runs and the task you gave it. Beside that stands the newest commit, or
what Claude last said on the pull request, and under it the files and the commits on the branch.

![A cloud session that is done: the task at the left with Done under it, Claude's last word large at the right, six changed files and three pushed commits, and the buttons Review, Bring home and Open pull request 482](images/cloud-done.png#gh-dark-mode-only)
![A cloud session that is done: the task at the left with Done under it, Claude's last word large at the right, six changed files and three pushed commits, and the buttons Review, Bring home and Open pull request 482](images/cloud-done-latte.png#gh-light-mode-only)

- **Open on claude.ai** opens the task again while nothing is pushed, in case you never sent it. From the first push on
  it opens the session itself, or claude.ai's list of sessions when its commits don't say which one it is.
- **Review** (⇧⌘R) shows what the branch changed. [Review a cloud session](review-changes.md#review-a-cloud-session) says
  what it can do.
- **Open pull request** opens the pull request on GitHub.

## Answer when it asks

A session that asks you is also a card in Needs you, under the **Cloud** chip, with Claude's comment. Press **Open on
claude.ai** (↵) and answer there. [Questions from cloud sessions](answer-from-needs-you.md#questions-from-cloud-sessions)
has the rest.

![Needs you with one card from a cloud session: Claude's question from its pull request, where it comes from, "You answer on claude.ai." and the button Open on claude.ai](images/cloud-asks.png#gh-dark-mode-only)
![Needs you with one card from a cloud session: Claude's question from its pull request, where it comes from, "You answer on claude.ai." and the button Open on claude.ai](images/cloud-asks-latte.png#gh-light-mode-only)

## Bring it home

**Bring home** takes the work to this computer, to go on with it in a session here. It is beside Review and in the row's
right-click menu, from the session's first push until its work is **Merged**:

1. Press **Bring home**. MoonVane makes a [worktree](work-in-a-new-worktree.md) on the session's branch, as GitHub has
   it, and starts a session in it with the cloud session's name.
2. Read what the session answers. Its first message tells it the task, the commits, the pull request and what Claude
   last said, and asks where the work stands. The chat shows your task, and **What else this session was told** opens
   the rest. It changes nothing until you ask.

![A cloud session that was brought home: its row says Brought home and 09:40, the session that goes on with it stands under it as On this computer, and the view has Show the local session where Bring home was](images/cloud-home.png#gh-dark-mode-only)
![A cloud session that was brought home: its row says Brought home and 09:40, the session that goes on with it stands under it as On this computer, and the view has Show the local session where Bring home was](images/cloud-home-latte.png#gh-light-mode-only)

The cloud session's row stays, and says **Brought home** and when. The session that goes on with it stands under it as
**On this computer**. The cloud session's view has **Show the local session** in place of
Bring home while that session is open. Once you archive that session, **Bring home** starts another in the same
worktree, with what GitHub has since and with what you did there. A push from the worktree goes to the same pull request.

Where the session isn't done, or you both have new work, Bring home says so and asks once before it does anything:

| It says | What you can do |
| --- | --- |
| **Claude may still be at work in the cloud** | Two sessions on one branch get in each other's way. **Open on claude.ai** (O) and stop it there, then press **Bring home anyway** (↵). |
| **Answer it on this computer?** | Claude asks you something. **Bring home** (↵) has the session here ask you instead, and the question leaves Needs you. The session in the cloud goes on waiting. |
| **Your worktree and GitHub have both moved on** | You and the cloud session both have new commits, or you changed a file without committing it that GitHub has changed too. **Bring home and merge** (↵) has the session here merge GitHub's first. **Bring home as it is** (I) leaves both until you say what to do. |

**Not now** (Esc) leaves everything as it was. If you already have a branch of that name, MoonVane moves it forward to
GitHub's, and asks the same when both have new commits. When that branch is checked out in a folder of yours, Bring home
says where: switch to another branch there first.

### Get what it pushed since

The cloud session may push more after you brought it home. Its row then says **2 pushed since**, and the session on this
computer says so over its message box:

- **Get them** moves your worktree forward to those commits. The cloud session's view has the same as **Get 2 commits**.
- **Show the cloud session** opens its view, where you can read what they change with **Review**.
- **Not now** leaves them on GitHub. MoonVane says no more until the branch gets another commit.

When you have commits of your own by then, or changed a file that they change too, MoonVane asks before it does anything.
**Merge them** has Claude in the session here merge them and keep both. While Claude is at work in the worktree, wait for
its turn to end.

## Set up Azure DevOps

claude.ai can't clone from Azure DevOps, so Claude does it in the session, with a token you keep in your claude.ai
environment. You do this once for each environment. MoonVane never sees the token.

1. In Azure DevOps, open **User settings** › **Personal access tokens** and make a token for the organization the
   repository is in, with the scope **Code (Read & write)**. A cloud session can do on Azure DevOps whatever its token may
   do, in your name, so give it no more than that.
2. On [claude.ai/code](https://claude.ai/code), open the environment selector under the message box, point at the
   environment and press its settings icon.
3. Press **Network secrets**, then **Add secret**, and fill in the form for the host `dev.azure.com`. claude.ai adds the
   secret to requests outside the session, so commands there never see it. Azure DevOps takes a token as a password with
   an empty user name:
   - In the form with **Custom headers**, keep `Authorization` as the header name and write `Basic` as the prefix. For
     the value, run the command below, paste the token, press ↵ and copy what it prints. The command doesn't show the
     token, and your shell's history doesn't keep it.

     ```sh
     read -rs T; printf ':%s' "$T" | base64 | tr -d '\n'; echo; unset T
     ```

   - In the shorter form, which some Team and Enterprise members get, pick **Username and password** and put the token in
     as the password. If it asks for a user name, any will do.
4. If you can't add a secret, press **Environment variables** instead, add the line `AZURE_DEVOPS_PAT=` with the token
   after it, and press **Save changes**. Everyone who uses the environment, and every command in its sessions, can read it
   there.
5. Start a small session with **Run in cloud** and pick that environment on claude.ai before you press send.

The steps on claude.ai are from its
[documentation](https://code.claude.com/docs/en/cloud-environments#add-network-secrets) as of 2026-12-24. That a push goes
through with a network secret is not yet checked.

## What differs on Azure DevOps

- **The link has no repository.** The task that MoonVane fills in tells Claude what to clone, and how to sign in.
- **Claude opens no pull request by itself.** Ask for one in the task or in its chat on claude.ai, as for comments and
  anything else on Azure DevOps. Once there is one, the row names it.
- **Open a pull request…** in the open session does it from MoonVane. Claude drafts the title and the description from
  the commits, which uses a little of your plan. Edit them, or write what to change and press **Change it**. Nothing is
  sent until you press **Open pull request**, which opens a draft on Azure DevOps under your name.
- **Asks you** and **Done** come from Claude's newest commit instead of a comment, so you don't need `gh`. When there is
  nothing to commit, that commit is empty.
- **The pull request** is read with MoonVane's own Azure DevOps sign-in, in Settings › Accounts. Without it the row works
  the same but can't name the pull request.

When nothing is pushed for long, see
[a cloud session pushes nothing to Azure DevOps](when-something-goes-wrong.md#a-cloud-session-pushes-nothing-to-azure-devops).

## What it can't do

- **Other hosts.** A cloud session clones from GitHub or Azure DevOps. In a folder that isn't a git repository, or whose
  `origin` is elsewhere, **Run in cloud** can't be picked, and its row in the menu says why.
- **Work that isn't pushed yet.** The session starts from the default branch on GitHub or Azure DevOps. Commits you haven't pushed
  and files you haven't committed aren't in it.
- **Everything you can send a session here.** A `!` command, pasted images and a task too long for a link don't go to
  a cloud session. MoonVane says so and keeps what you wrote.
- **The conversation.** MoonVane shows what the session pushes, not its chat. You answer it, approve what it
  asks and pick its environment and model on claude.ai.
