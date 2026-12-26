# Work in a new worktree

Sessions in one folder share its files and its branch, so two that work at once can write over each other. Start the
second in a new worktree: another checkout of the same repository, with a folder and a branch of its own.

## Start one

1. Press ⌘N and pick the folder.
2. Press ⌘T, or press **This folder** in the message box and choose **New worktree** (3). When a session already works in
   the folder, the box says so and has the same button.
3. Read the lines under the buttons. They name what the worktree won't have, as only what you have committed comes along.
4. Type the task and press **Send** (↵).

![Home with New worktree picked: under the buttons it says that the branch is named after your message, that five files aren't committed and won't be in the worktree, nor .env and node_modules, and how to bring .env along](images/worktree.png#gh-dark-mode-only)
![Home with New worktree picked: under the buttons it says that the branch is named after your message, that five files aren't committed and won't be in the worktree, nor .env and node_modules, and how to bring .env along](images/worktree-latte.png#gh-light-mode-only)

The branch starts at the commit your folder is on. Its name comes from the first line of your message, and the session's
row says it: `shop-web @ round-the-order-total-once`. Hover it for the whole path.

A folder without git or without a commit can't have a worktree. The menu says why beside **New worktree**.

## Bring ignored files along

A worktree lacks the files git ignores, such as `.env`. To have MoonVane copy some, name them in a file called
`.worktreeinclude` at the root of the repository, one pattern per line, as in a `.gitignore`:

```text
.env
config/local.json
```

Only files that match a line there and that git ignores are copied. Claude Code reads the same file for the
[worktrees it makes](https://code.claude.com/docs/en/worktrees).

MoonVane never installs packages. When the task needs them, ask Claude to install them in your message.

## Always start in one

Open **Settings › Projects** (⌘,), press **Change** beside the project and turn on **Always start in a new worktree**. It
holds for the whole repository. ⌘T on home turns it off for one session.

Run as phases still runs in the folder itself, where the plan file is.

## Get the work back

The work is on the session's branch. Take it one of these ways:

- Ask the session to push the branch and open a pull request.
- Run `git merge round-the-order-total-once` in your own folder. It needs no push, only a commit in the session.
- Archive the session, then run `git switch round-the-order-total-once` in your folder. Git has a branch in one folder at a
  time, so the worktree has to go first.

## Archive it

Archive (⌘⌫) removes the worktree and keeps the branch. MoonVane never deletes a branch, nor a worktree you made yourself.

The worktree stays when something would be lost with it, and the status bar says what: a file that isn't committed, a
commit that isn't pushed, an ignored file that differs from the one in your folder, or a program that still runs there.
Work that would be lost is named before a program. When something else, such as a clean-up script, had already removed
the worktree, the status bar says that it is gone.

**Worktrees kept** in History (⌘Y) lists the ones that stayed, each with why. Take care of that, then reopen the session and
archive it again to remove its worktree.

Reopen the session in History to go on; that brings a removed worktree back.
