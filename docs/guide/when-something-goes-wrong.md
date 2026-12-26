# When something goes wrong

Find the symptom, check what its section says, and fix it. If none fits, [send feedback](#send-feedback) with the
logs attached.

## A setup check on home has no tick

Home lists three checks at the foot of the sidebar (`src/main/sessions/setup-checks.ts`). Hover one for what to do.

| Check says | Do |
| --- | --- |
| Claude Code not found | Install Claude Code, so `claude` is in `~/.local/bin`, on your `PATH` or in Homebrew's folder, or set `MOONVANE_CLAUDE` to it. |
| Claude Code found, not signed in | Click the check to open Settings › Accounts and paste a token from `claude setup-token`, or fix `~/.claude/settings.api-key.json` as [below](#the-token-file-is-refused). |
| Session host isn't built | Run `npm run core:build` in MoonVane's folder, then start MoonVane again. `npm start` builds it for you. |
| Alerts: Dock badge (unsigned build) | Nothing to fix. macOS shows no notifications from an unsigned build; the Dock badge and a bounce stand in. |
| Alerts: no notifications | Turn **Notifications** on in Settings › Needs you & alerts, or the system can't show them. |

## The token file is refused

Sessions sign in with the `claude setup-token` subscription token kept encrypted in `claude-token.json` (set in
Settings › Accounts), or fall back to `~/.claude/settings.api-key.json` (core's `loadToken`). The message names what is
wrong:

- **No Claude subscription token saved** or **Token file … not found.** Run `claude setup-token` and paste the token in
  Settings › Accounts, or save it in `~/.claude/settings.api-key.json` as
  `{"env": {"CLAUDE_CODE_OAUTH_TOKEN": "<the token>"}}`.
- **Token file … must be private.** Run `chmod 600 ~/.claude/settings.api-key.json`.
- **Token file … is not valid JSON** or **has no env.CLAUDE_CODE_OAUTH_TOKEN.** Write the file again in the shape
  above, or save a token in Settings › Accounts instead.

## A session refuses to run

**Refusing to run: Claude Code is using an API key** or **would not use your subscription token** means Claude Code
would bill something other than your subscription, so MoonVane stops before any message goes out (core's
`assertSubscription`). The message names the source. MoonVane already drops `ANTHROPIC_API_KEY` and the cloud provider
switches from the session's environment, so the source is in Claude Code itself, such as an `apiKeyHelper` in its
settings. Remove it there, then start the session again.

## A session doesn't start

The session's view shows why, with **Start again**:

- **The end of the session's error output.** Its process ended before it was ready. Read its log, as
  [below](#find-the-logs) says.
- **Session host didn't say it was ready within 60 s, so MoonVane stopped it.** Press **Start again**; if it happens
  again, read its log.
- **Run `npm run core:build`.** The session host isn't built.

Start again resumes the same Claude Code conversation, so nothing said so far is lost.

## Claude stopped halfway

An error ended the turn, not the session. A band on top of Claude's side of that turn says what happened and shows the
error's own text (`src/renderer/chat/EndedEarly.tsx`). What Claude had done and written is still under it, and a
command the error cut short says "not finished".

- **The API was overloaded**, **had an error** or **couldn't be reached.** Send a message, such as "go on", to carry on.
- **You've reached your limit.** The error's text says when it resets. Send a message after that.
- **Your usage is used up.** Send a message once your limit resets or more usage has been added.
- **There are no funds left to pay for Claude.** Send a message once you or your admin has added funds.
- **The conversation is too long.** Send `/compact`, then carry on.

To ask again instead, press **Rewind to here** in the band. It does what the one under your message does, and puts your
message back in the message box.

"Your files are as Claude left them" shows only when Claude edited files in that turn and nothing it started was cut
short or may still be running, and never in a conversation you resumed later. Without that line, look at the Review tab
before you carry on.

When Claude Code goes on by itself after an error, the band goes and a line in the conversation says what the error was.

## A session or a coordinator stopped

A band on top of the turn it was in says so, with the error's own text (`src/renderer/chat/Stopped.tsx`). Press **Start it
again** (R), or write a message: both start it again in the same conversation.

- **The session's process ended.** Nothing it did is lost, but a turn that ran was cut short. The band says how many files
  aren't committed; look at the Review tab before you go on. If it ends again, read its log, as [below](#find-the-logs)
  says.
- **The coordinator stopped.** Its request failed, or its process ended. Its sessions keep running and their cards still
  reach Needs you, but nothing watches them and nothing is decided until you start it again. MoonVane then tells it what
  happened meanwhile. If the band says you've reached your limit, start it after the limit resets.
- **This session's folder is gone.** Its folder was moved or removed outside MoonVane. A worktree MoonVane made has **Make
  the folder again** (R), which brings it back from its branch. What wasn't committed is lost. Put any other folder back
  yourself, then press **Start it again** (R).
- **A coordinator says one of its sessions stopped.** It can't start a session itself, so press **Start it again** (R) under
  its answer, or open the session (↵) and look first. [Work with a coordinator](work-with-a-coordinator.md) has the rest.

## Review or a handoff says the folder isn't a git repository

The Review tab and handoffs read the folder with git. Run `git init` in the folder, or start the session in the
repository's root.

## A cloud session's row says gh is missing

MoonVane reads a cloud session's pull request with GitHub's CLI. Without it the row stops at **Pushed**, and can't say
when Claude asks you something or is done.

1. Open the row. The band at the top has the CLI's own words.
2. For `gh is missing`, install the CLI from [cli.github.com](https://cli.github.com). For `gh isn't signed in`, run
   `gh auth login` in a terminal.
3. Press **Check again**.

`gh failed` means the CLI ran and GitHub didn't answer it. The band says why, and MoonVane tries again every minute.

## MoonVane can't find a cloud session's folder

MoonVane follows a cloud session with git in the folder you started it from. When that folder is moved, renamed or
deleted, the row says **Can't read GitHub** and keeps what it last read. The session on claude.ai goes on.

1. Open the cloud session and press **Find the folder…**.
2. Pick the folder where it is now, or another clone of the same repository.

All cloud sessions you started from the old folder follow the new one. MoonVane refuses a folder with another repository
and says which it has. If you put the folder back instead, press **Check again**.

## A cloud session pushes nothing to Azure DevOps

The row stays at **Opened on claude.ai** while Claude can't clone the repository or push to it. MoonVane can't see why:
the session's chat can.

1. Open the session on claude.ai and read what Azure DevOps answered.
2. A refused sign-in means the environment has no token, or one that has run out or is for another organization.
   [Set up Azure DevOps](run-work-in-the-cloud.md#set-up-azure-devops) again.
3. A push that is refused means the token lacks **Code (Read & write)**, or that you may not push there yourself.
4. A blocked host means the environment's network access leaves out `dev.azure.com`. Allow it there.

## A view couldn't be shown

A fault in MoonVane stopped that view from being drawn. The sidebar, your sessions and the other views go on.

1. Press **Show it again**.
2. If it fails again, open another view, or start MoonVane again.
3. Open **What went wrong** for the error's own text and its id in the [logs](#find-the-logs), and
   [send feedback](#send-feedback) with that id.

When it says **MoonVane couldn't be shown**, the fault was outside any one view and took the whole window. Your
sessions still run, and **Show it again** brings the window back.

## The window stopped and was drawn again

The part of MoonVane that draws the window ended by itself, from a fault or too little memory. MoonVane loaded the
window again and says so on top of it. Your sessions run outside the window, so they went on. Text you hadn't sent may
be gone.

If it ends again within a minute, MoonVane stops trying and says so in a dialog. Quit MoonVane and start it again, then
[send feedback](#send-feedback) with the id it shows.

## Find the logs

An error MoonVane shows has a six-character id. The same id is in the logs, with the error's full stack.

1. Choose Help › Reveal logs, or Settings › Advanced › **Reveal logs**.
2. Open `main.log` for MoonVane itself, or `session-<id>.log` for one session's output.
3. Search for the id.

The logs are in `~/Library/Logs/MoonVane` on macOS and `~/.config/moonvane/logs` on Linux
([decision 0005](../decisions/0005-own-log-files.md)).

## Send feedback

1. Press ⇧⌘F, or choose Help › Send feedback…. MoonVane takes a picture of the window.
2. Mark what is wrong on the picture, and write what happened.
3. Send it. MoonVane saves the report in the `feedback` folder of its [profile](../reference/profile.md), then files
   it as an issue on `snuffish-labs/moonvane` with your own `gh` login
   ([decision 0014](../decisions/0014-feedback-goes-to-a-folder-and-an-issue.md)).

Without `gh`, or when GitHub refuses, the report is still saved and the status bar says why. Your home folder shows
as `~` and anything shaped like a token is taken out before the report leaves the machine.

For a bug report by hand, Help › Copy diagnostics puts the versions, each session's state and the end of `main.log`
on the clipboard.
