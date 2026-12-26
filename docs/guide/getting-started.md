# Getting started

This tutorial takes you from a fresh clone to a session that has asked you something, changed a file, and had its
change reviewed. It takes about ten minutes. Keys are written for the Mac; on Linux, Ctrl stands in for ⌘.

## What you need

- macOS or Linux, Node 22 (the version in `.nvmrc`) and git.
- A clone of this repository: `git clone https://github.com/snuffish-labs/moonvane`.
- Claude Code installed, so `claude` is in `~/.local/bin`, on your `PATH` or in Homebrew's folder.
- A folder to try it on: a small git repository you don't mind Claude editing.

## 1. Sign in with your subscription

Sessions use your Claude subscription, not an API key. Run `claude setup-token` in a terminal and copy the token it
prints. Then either:

- Open MoonVane, open **Settings › Accounts** (⌘,), paste the token into **Subscription token**, and press **Save
  token**. MoonVane checks it with Claude Code and encrypts it with your system's keychain (`claude-token.json`).
- Or save it in `~/.claude/settings.api-key.json` as `{"env": {"CLAUDE_CODE_OAUTH_TOKEN": "<the token>"}}` and run
  `chmod 600 ~/.claude/settings.api-key.json`. MoonVane falls back to this file when no keychain token is saved.

Claude Code never passes this token to the commands it runs.

## 2. Build and start MoonVane

From the repository root:

```sh
npm ci
npm start
```

`npm start` builds MoonVane and its workspace packages first, so the first start takes longer. It opens on
home, where this tutorial starts.

![Home in Mocha: "What's next in shop-web?" over a message box with the folder, mode, model and Send, and the three setup checks at the foot of the sidebar](images/home.png#gh-dark-mode-only)
![Home in Latte: "What's next in shop-web?" over a message box with the folder, mode, model and Send, and the three setup checks at the foot of the sidebar](images/home-latte.png#gh-light-mode-only)

You should see a night sky with a message box, and three setup checks at the foot of the sidebar. The sky asks **What's
next in** the folder you last used Claude Code in, or **What should Claude work on?** if you haven't used it before.
Each check should show a tick:

- **Claude Code found, signed in.** If it says "not found" or "not signed in", hover it for what to do.
- **Session host ready.** If not, run `npm run core:build` and start MoonVane again.
- **Alerts.** An unsigned build on a Mac shows "Dock badge (unsigned build)" without a tick. That is expected: the
  Dock badge and a bounce stand in for notifications until the app is packaged.

## 3. Start a session

1. Press the folder in the message box (⌘O) and pick your test repository, or **Choose another folder…** if it isn't
   listed. If you haven't used Claude Code before, the button says **Choose folder…** and ⌘O goes straight to the
   system's folder picker.
2. Type a small task that needs a command, for example: "Add a short CONTRIBUTING.md, then run the tests."
3. Press **Send** (↵).

If the folder has its own hooks, MCP servers or project settings, MoonVane shows what trusting it would load first.
Read it, then press **Trust and load** (⌘↵) or **User settings only**.

A row for the session appears under `WORKSPACES` in the sidebar, and its chat opens across the window. When the
folder has files you haven't committed or commits you haven't pushed, the row ends with their numbers, after a pencil
and an arrow up. The row says **Done** once Claude has finished what you asked for and nothing is left to commit or push;
⌘D marks a session done yourself. A done session that changed files also says whether tests ran after its last edit,
and how they went. A session that changed files while you were elsewhere says how many lines, as "+182 −20 since you
looked · 4 turns", until you have looked at it and left again. Over the rows, `WORKSPACES` then says how many sessions
moved and since when. Show the session and press **Diff since I looked** on
its row to read only those changes.

![A session with a chat and a surface: your messages at the left with how each turn went, two older turns folded to a row, what Claude changed and ran over its answer, and the surface on the stage](images/chat.png#gh-dark-mode-only)
![A session with a chat and a surface: your messages at the left with how each turn went, two older turns folded to a row, what Claude changed and ran over its answer, and the surface on the stage](images/chat-latte.png#gh-light-mode-only)

What is yours stands at the left: your message, and under it whether Claude is working, waits for you or is done. What
Claude did stands at the right: the result, the files it changed and the commands it ran, then its answer. **All steps,
in order** opens every step. When you send the next message, the turn before it folds to one row; click the row to open
it again.

Claude shows what can be shown, such as a list, a comparison or a diagram, as a surface: the stage opens beside the
chat, which keeps the takeaway. **Maximize** gives it the whole session until **Restore** or Esc. **Hide stage** closes it, and **Show stage** over the chat opens it again. These buttons stay in view while
you scroll the surface.

When you ask how something works or looks, Claude can also draw it: a picture in the app's own colours, which can move
and have buttons to try. **Pause** stops a moving drawing, and **Play** starts it, also when your system is set to
reduce motion. Ask for a drawing in your own words, such as "draw how binary search finds 37". To have it changed,
press **Comment** and say what.

For something to try by hand, such as a simulation with sliders, turn on
[drawings with code](change-settings.md#let-claude-draw-with-code).

When a surface
lists open questions, press **Answer** on each, write, and press ↵, or press **Do that** where Claude recommends an answer you agree with; **Send** gives Claude all the answers at once. The status
bar at the bottom says what the session is doing. Click it, or press Space then E, to see what it said before.
Right-click a code block in Claude's reply for **Copy**, **Wrap** and **Open**, the same as the buttons on its header.
Point at one of your own messages, or right-click it, for **Rewind to here** and **Copy**; the copy says "Copied"
under the message, or why it failed. A rewind takes that message and all after it out of the chat, and puts its text
back in the message box. The surfaces on the stage go back to how they were before that message. The files Claude
changed stay as they are, and the whole conversation stays in History. Right-click an agent under **Asked** in the
chat, or in the panel that ⇧⌘A opens, for **Open** and, while it runs, **Stop**.

## 4. Answer from Needs you

When Claude wants to run a command, it asks first. The approval shows over the chat's message box, and the session's row and the
sidebar's **Needs you** count say something waits on you.

1. Press ⌘0 to open **Needs you**. The oldest card is open; the rest are folded to rows.
2. Read the command, then press ⌘↵ to allow it.
3. Press ⌘J to go to the next card that waits, if there is one.

Needs you gathers the cards of every session, so with several sessions running you answer them all from one place.
Hide the window and a new card still reaches you through the Dock badge.

## 5. Review what Claude changed

Once Claude has written the file:

1. Go back to the session (⌘1 shows the first one) and press ⇧⌘R for its **Review** tab.
2. Pick a scope at the top. **Since my review** shows everything since you last approved; **This turn** only the
   latest reply's changes.
3. Read each file and press V to mark it viewed. To ask for a change on a line, press **+** beside it and write a
   comment.
4. Press **Approve** (⌘↵), or **Request changes** (⇧⌘↵) to send your comments to Claude as one message.

## 6. Quit and come back

Quit MoonVane (⌘Q) and run `npm start` again. The sessions that were open come back where they were, conversation
included, since each one resumes its Claude Code session. When some can't, a banner names them and says why, and
**Show all** lists each with its error id.

While a session is busy, ⌘Q asks first. **Quit when they are done** (↵) lets every session finish, and **Quit now** (⌘Q
again) stops them. A session you cut off says **Stopped by quit** until you go on with it, and messages that waited for
Claude come back as a draft in its message box.

## Where to go next

- How-tos for each part: [start a session](start-a-session.md), [answer from Needs you](answer-from-needs-you.md)
  and [review Claude's changes](review-changes.md).
- [Find anything](find-anything.md) with the palette, the command line and History.
- With Azure DevOps: [review a teammate's pull request](review-a-teammates-pr.md) and
  [work through comments on your pull request](work-through-comments-on-your-pr.md).
- [Use the keyboard](use-the-keyboard.md): Space, hints and the command line. Press `?` in the window for every key
  it answers to, or read [Keyboard shortcuts](../reference/keys.md).
- [The design base](../design/README.md) describes each view and what it must do.
