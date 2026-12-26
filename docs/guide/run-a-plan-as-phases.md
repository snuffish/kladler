# Run a plan as phases

A big piece of work goes better as a chain of sessions, one per phase, each starting lean
([decision 0017](../decisions/0017-handoffs-between-phases.md)). Start from a goal and let Claude
draft the phases, or write the plan file yourself; MoonVane runs the phases for you.

```mermaid
flowchart TD
  Goal["Your goal"] -->|"Claude drafts, you edit"| Plan["The plan file:<br/>headings with checkboxes"]
  Plan --> Session["A session on the first phase not done:<br/>a new one, or one you have worked in"]
  Session --> Work["Claude works and ticks the phase's boxes"]
  Work --> Done["Phase done card:<br/>MoonVane checks the plan, tests, commits and PR"]
  Done -->|"Keep going here"| Work
  Done -->|"Start the next on its own<br/>(the default)"| Write["MoonVane writes the handoff"]
  Done -->|"Ask, or Write the handoff"| Sheet["The handoff sheet:<br/>you read and edit it"]
  Sheet -->|"Start"| Next["A fresh session on the next phase,<br/>starting from the handoff"]
  Write --> Next
  Next --> Work
```

## Make a plan from a goal

You say what should be done, and Claude splits the work into phases for you to edit.

1. Open a new plan in one of two places:
   - On home, pick a folder, press **This folder** in the message box, choose **Run as phases…** (P), then **New plan…**
     (N). What you typed on home is the goal.
   - From a session you have worked in, choose **Run as phases…** in the session menu at the status bar's right end, or
     right-click the session's row, then press **New plan…** (N). The goal starts empty.
2. Say what should be done at the end.
3. Press **Draft the phases** (⌘↵). Claude reads the folder, changes nothing, and splits the work into phases in a minute
   or two. Esc stops it. To write the phases without Claude, press **Write it myself** instead.

![The New plan sheet with Claude's draft: the Checkout rewrite plan with four phases and their steps, phase 2 picked with Up, Down and Remove, a line to ask Claude for a change under it, and on the right the goal, the model and mode phase 1 starts with and what happens when a phase is done](images/new-plan.png#gh-dark-mode-only)
![The New plan sheet with Claude's draft: the Checkout rewrite plan with four phases and their steps, phase 2 picked with Up, Down and Remove, a line to ask Claude for a change under it, and on the right the goal, the model and mode phase 1 starts with and what happens when a phase is done](images/new-plan-latte.png#gh-light-mode-only)

### Change it

Nothing runs until you start the plan, so make it yours first:

- **Edit it.** The name, the phases and the steps are text you type in. ↵ goes on to the next step, ⌥↵ adds a phase, ⌥↑
  and ⌥↓ move the one you are in, and ⌫ in an empty step takes it out.
- **Ask Claude.** Say what to change under the plan, such as “split phase 2”, and press ↵. Claude marks the phases that
  are new or changed, and **Undo the change** brings back the plan from before.

### Start phase 1

1. If you came from a session, pick where phase 1 runs under **Run in**: [this session or a new one](#run-the-next-phase).
2. For a new session, pick the model and mode it starts with.
3. Press **Start phase 1** (⌘↵), or **Save only** (⌘S) to run it later.

The plan is a new file in the folder's `docs/plans/`, which git ignores
([decision 0069](../decisions/0069-where-written-plans-are-kept.md)).

## Run the next phase

MoonVane starts the next phase on its own by default, as [When a phase is done](#when-a-phase-is-done) says. To run one
yourself:

- **From home**, pick a folder, press **This folder** in the message box and choose **Run as phases…** (P). The menu then
  lists the folder's plans with a phase left to do and the phase that comes next: pick one, or press its number. **Choose a plan file…** (O) runs any other. Anything you
  typed in the box goes after the line that names the phase.
- **From a session**, choose **Run as phases…** in the session menu or in the menu of the session's row. **Run a phase**
  opens with the folder's first plan picked: press a number for another, choose where to run it, and press **Run phase
  3** (⌘↵). **Choose a plan file…** (O) asks for any other file and runs it at once. A read-only session can't do this.

![Run a phase over a session: the Checkout rewrite plan picked, at phase 3 of 5, a second plan under it, New plan and Choose a plan file, Run in with This session picked and its context at 41%, or A new session, and Run phase 3](images/run-phase.png#gh-dark-mode-only)
![Run a phase over a session: the Checkout rewrite plan picked, at phase 3 of 5, a second plan under it, New plan and Choose a plan file, Run in with This session picked and its context at 41%, or A new session, and Run phase 3](images/run-phase-latte.png#gh-light-mode-only)

Under **Run in**, pick:

- **This session** to go on in the session you have worked in. Claude keeps the conversation, the model and the mode,
  and you see how full its context is.
- **A new session** to start with only the plan. A session that has stopped offers only this.

MoonVane runs the first phase not done. Its message names the phase and asks Claude to tick its checkboxes as it
finishes them, then say the phase is done.

In a session you have worked in:

- While Claude works, the phase's message waits in the queue. If you delete it there, the session keeps the phase, and
  your next message starts Claude on it.
- One session can run several phases, one after another.

If another session still works on the phase, MoonVane starts nothing and names that session, so you can run it there.
This goes for a new session too, since two sessions on one phase would write over each other's files. A session that
has stopped doesn't count. To run the phase in a new one instead, archive the session that has it first.

If MoonVane quits or crashes after a phase finishes and before its handoff is written, reopening MoonVane marks the
plan's row as **Plan paused** and shows a band over the chat offering **Write handoff & continue** (⌘↵) or **Leave
paused**. Choosing **Run as phases…** when an earlier finished phase has no handoff yet also warns so you can open that
session and write its handoff first.

If the folder has its own Claude Code settings, pressing **Trust and load** on the first phase carries across all later
phases of that plan without ticking **Remember for this folder**. Unrelated sessions in the same folder still ask, and
if the folder's settings change mid-plan MoonVane asks again.

## Write the plan file yourself

A plan is a Markdown file, so you can write one in your editor or have Claude write it in a session. Each heading with
checkboxes under it is a phase; a phase is done when all its boxes are ticked, or its heading has a ✓.

```markdown
# Checkout rewrite

## 1. Map the cart
- [x] List the cart's states
- [x] Write them to docs/cart.md

## 2. Payment service
- [ ] Retry with idempotency keys
```

MoonVane looks for `docs/plan.md`, `plan.md` and the files in `docs/plans/`, in the session's folder.

## Follow it

The plan strip across the top of the session says where it is in the plan: the plan's name, a ring per phase, ticked
once it is done, and the phase this session runs, such as **Phase 2/5 · Payment service**. It follows the file, so a box
Claude ticks shows at once.

Press it to show or hide the **Plan pane** beside the chat. It names the plan file and lists each phase as Done, Under
way, Handed off, Next or Not started; this session's row is filled and has the tokens its context holds. A phase that
wrote a handoff shows the tokens it used and a link, **Handoff 1 → 2**, that opens the handoff to read; right-click the
row for **Open handoff**. **Hide plan** hides the pane; **Maximize** gives the phases the whole session until **Restore**
or Esc.

## When a phase is done

When the plan file ticks every box of this session's phase, or Claude says the phase is done, MoonVane waits for Claude's
turn to end so the checks and handoff include any final test run or closing notes, then **Phase done** shows over the
chat's message box. MoonVane checks the phase itself rather than taking Claude's word: the plan ticks it, the last test
run in the session passed, nothing is left uncommitted (unless you picked **Leave uncommitted** when starting the plan,
which tells Claude not to commit and hides the uncommitted-paths warning), and whether a pull request is open from the
branch. A check that fails has a ✗. A grey ✓ means that tests ran, but their output doesn't say how they went. If Claude
calls `phase_done` while checkboxes of the phase are still open, MoonVane refuses the call and names those open boxes so
Claude finishes and ticks them first. If you have messages queued when a phase finishes, MoonVane holds the handoff
until Claude answers them (telling Claude not to start the next phase), then writes the handoff so your answer is
included. When you start a plan (from New session's **Run as phases**, **New plan**, or **Run a phase**), choose under
**After each phase** between **Commit each phase's work** (tells Claude to commit the phase's own changes locally before
calling `phase_done`) and **Leave uncommitted**; the choice is remembered on the run for every later phase.

![Phase 2 done: the plan strip with phases 1 and 2 ticked, the Phase done card over the message box with MoonVane's three checks, Write the handoff, Keep going here and Compact instead, and the Plan pane listing the five phases](images/phase-done.png#gh-dark-mode-only)
![Phase 2 done: the plan strip with phases 1 and 2 ticked, the Phase done card over the message box with MoonVane's three checks, Write the handoff, Keep going here and Compact instead, and the Plan pane listing the five phases](images/phase-done-latte.png#gh-light-mode-only)

- **Write the handoff** (⌘↵ while the card has focus) opens the handoff sheet, as
  [hand off to a new session](hand-off-to-a-new-session.md) says.
- **Keep going here** hides the card and the session goes on.
- **Compact instead** hides it and sends `/compact`.

What happens next is Settings › Sessions' **At the end of a phase**:

- **Start the next on its own** (the default): MoonVane writes the handoff and starts the next phase from it. The
  window switches to that new session only when you are already viewing that plan; if you are working in another
  session or view, the next phase starts in the background with a status-bar notice so your view, focus, and typing
  stay put. The strip over its chat has **Stop**, which ends it and keeps the handoff, and **Edit**,
  which ends it and opens the handoff in the sheet so you can change it and start again. Once you run another phase in
  that session both are gone, since ending it would end that work too. If another open session already runs the next
  phase, MoonVane keeps the handoff and starts none.
- **Ask**: when you are looking at the phase, the handoff sheet opens as Write the handoff does. While you are in another view, the waiting handoff lands in Needs you under **Plans** with **Open handoff** (↵) instead of popping over what you are looking at.
- **Off**: only the card.

If Claude Code is about to compact a plan session on its own, MoonVane pauses Claude in `PreCompact`, shows **Paused
before compact** on the plan strip, and asks **Hand off or compact?** over the chat and in Needs you. **Write handoff**
(⌘↵ in Needs you) blocks the compact, stops the turn, and opens the handoff sheet; **Compact & continue** lets Claude
compact right away and go on in the same session. A `/compact` you send yourself is never paused.

After the last phase there is nothing to hand off to, so none of that happens. The card says the plan is done instead,
such as **Checkout rewrite is done**: **Review the changes** (⌘↵) opens the Review tab on everything the branch changed,
and **Close** puts the card away. Add a phase to the plan file, or
open a box again, and the ordinary card comes back. If the final test run failed, Needs you also lists the finished plan
under **Plans** until you open the session.

If a phase stops on a turn error, ends unexpectedly, pauses on relaunch, or fails to advance to the next phase, Needs you
lists it under **Plans** with **Open session** (↵). Every ask from a plan session in Needs you is named after the plan,
so you can tell plans apart when several run at once.

If writing the handoff fails, the status bar
says why and the card can still write it; if the handoff was written while you are looking at the phase and the next
phase couldn't start, the sheet opens on it so you can start it from there.

MoonVane remembers which session ran which phase, so after a restart a session finds its plan again, on the last
phase it ran. To go on to the
next phase by hand, [hand off to a new session](hand-off-to-a-new-session.md): the session that starts from the
handoff runs the plan's next phase not done, and its first message names it.

## Look back at a plan

History (⌘Y) has a **Plans** filter once a plan has run. Each plan is a group: its phases' sessions in order, each with
the handoff it wrote. Pick a handoff to read its decisions, what didn't work and its next steps, and see how full each
phase's session got. From there:

![History under Plans: the Checkout rewrite plan with its phases and handoffs in order, Handoff 2 → 3 picked, and on the right its decisions, what didn't work, the next steps and a bar of tokens per phase, with Open phase 3, Reopen phase 2, Ask phase 2 and Start again from this handoff](images/history-plans.png#gh-dark-mode-only)
![History under Plans: the Checkout rewrite plan with its phases and handoffs in order, Handoff 2 → 3 picked, and on the right its decisions, what didn't work, the next steps and a bar of tokens per phase, with Open phase 3, Reopen phase 2, Ask phase 2 and Start again from this handoff](images/history-plans-latte.png#gh-light-mode-only)

- **Open phase N+1** (↵) reopens the session that started from the handoff.
- **Reopen phase N** reopens the session that wrote it. ↵ does that while the next phase has no session to open.
- **Ask phase N** asks that session one question in a copy of it. **Add to this chat** sends the answer to the phase
  after it.
- **Start again from this handoff** (⌘↵) starts a fresh session from it. It doesn't join the plan's run, so the
  phases already recorded keep their sessions and handoffs.

Search finds a handoff by its words, too.
