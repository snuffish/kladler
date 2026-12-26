# Hand off to a new session

A long session fills its context, and Claude Code then compacts it into a summary you can't see. A handoff is the
other way: Claude writes down what the next session needs, you check and edit it, and a fresh session can start from
it with a lean context ([decision 0017](../decisions/0017-handoffs-between-phases.md)).

## See how full the context is

The plan strip across the top of a session shows **Context** with the tokens the session holds and the percent of its
window, as the status bar's `ctx` does. The tick on the bar is where Claude Code compacts on its own; hover the bar to
see the percent. In a session that runs a plan's phase, the bar turns peach once the context reaches Settings ›
Sessions' **Suggest a handoff at** (60% by default): a good time to hand off, even mid-phase.

A handoff written before the phase is done lists the phase's checkboxes still open in the plan file first in its next
steps, then anything else Claude noted, and the session that starts from it goes on with the same phase.

## Write the handoff

![The handoff sheet: Claude's handoff in sections from Goal of the plan to Open questions, ready to edit; on the right what MoonVane checked itself (branch, last commit, uncommitted files, tests, pull request, tokens used) and the next session's model and mode; Cancel, Save only and Start at the foot](images/handoff.png#gh-dark-mode-only)
![The handoff sheet: Claude's handoff in sections from Goal of the plan to Open questions, ready to edit; on the right what MoonVane checked itself (branch, last commit, uncommitted files, tests, pull request, tokens used) and the next session's model and mode; Cancel, Save only and Start at the foot](images/handoff-latte.png#gh-light-mode-only)

1. Press **Hand off** (⇧⌘H) on the strip, or **Hand off…** in the session menu at the status bar's right end. If Claude
   is in the middle of a turn, MoonVane asks first so two sessions never edit the same folder at once: **Wait for turn
   to finish**, **Stop turn & hand off** (⌘↵), or **Cancel** (Esc).
2. The handoff sheet shows Claude writing, with the working spinner and how long it has taken so far. A read-only copy
   of the session writes it, so the session itself and its chat stay as they were. This takes a minute or two.
3. Read each section: goal of the plan and done in this phase (or **Goal** and **Done** when the session isn't running
   a plan), decisions and why, what didn't work, next steps, files to read first and open questions. Edit any of them.
   In a list, each line is one item.
4. On the right, **MoonVane checks and adds** shows what MoonVane read itself rather than taking Claude's word: the
   branch, the last commit, uncommitted files, the last test run in the session, the pull request open from the
   branch (when you're signed in to Azure DevOps, or `gh` is for GitHub) and how many tokens the phase (or earlier
   session) used.

The handoff is saved as soon as Claude has written it, in `docs/handoffs/` in the session's repository (as
`<from>-to-<to>.md` for a plan phase, or `handoff-1.md` without a plan). Git ignores
it: MoonVane adds the folder to the repository's own `.git/info/exclude`, never to a file you commit. A folder that
isn't in a git repository can't keep a handoff, and the sheet says so.

## Save your edits

Press **Save only** (⌘S) to write your edits over the file. The sheet closes and the status bar says where the file
is. **Cancel** (Esc) closes the sheet and leaves the file as Claude wrote it.

If Claude couldn't write the handoff, the sheet says why and stays open; press **Try again**.

## Start the next session

Under **Next session**, pick the model and mode the next session starts with. It starts in the same folder.

Press **Start** (⌘↵). MoonVane saves your edits, then starts a fresh session: not a resumed or compacted one, so
CLAUDE.md and your settings load again and the context holds little more than the handoff. Its first message tells
Claude to read the handoff and the files under *read first*; if you edited the handoff, it also names what you added or
changed and says that your words override the plan (or the handoff). The window shows the new session; the one that wrote the
handoff stays open and in History. If the new session can't start, the sheet says why and stays open.

A strip over the new session's chat says which phase's handoff it started from (or **Started from the earlier session's
handoff** outside a plan), the file, about how many tokens it
is, and when. Press **Open** to read the handoff again; it opens in the sheet without anything to edit, and **Close**
(Esc) closes it.

![Phase 3's new session: the strip Started from the phase 2 handoff with Open and Ask phase 2, Claude's first reply, and under it a turn with a question on the left and phase 2's answer on the right, with Add to this chat and Dismiss; the context meter reads 1%](images/next-phase.png#gh-dark-mode-only)
![Phase 3's new session: the strip Started from the phase 2 handoff with Open and Ask phase 2, Claude's first reply, and under it a turn with a question on the left and phase 2's answer on the right, with Add to this chat and Dismiss; the context meter reads 1%](images/next-phase-latte.png#gh-light-mode-only)

## Ask the earlier phase or session

When the handoff leaves something out, press **Ask phase N** (or **Ask earlier session** outside a plan) on the strip,
type your question and press **Ask**.
MoonVane asks a copy of the session that wrote the handoff, which can read files but not change them, so that
session stays as it was. Your question and the answer show as a turn of their own at the end of the chat. **Add to this chat** sends the question and its answer
into this session, so Claude knows it too; **Dismiss** drops it. If the copy can't answer, the turn says why, with
**Try again**.
