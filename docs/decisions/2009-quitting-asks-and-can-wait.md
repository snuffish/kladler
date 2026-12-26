# 2009. Quitting asks while sessions are busy, and can wait for them

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

[0070](0070-closing-leaves-the-menu-bar.md) had only Quit in the Spark's menu ask. ⌘Q quit at once. With three or four
sessions at work it cut each one off, sent an Allow you had just given to a session that stopped a moment later, and
lost the messages that waited for a turn to end. Snuffish picked this from three drawn directions on 2026-12-26.

## Decision

- **Every way to quit asks while a session is busy:** ⌘Q, Quit in a menu, and closing the window where that quits. A
  session is busy in a turn, which one that waits for your answer is too, or while something it started works on.
- **Quit when they are done is the default.** They finish, the messages that wait go in, and MoonVane then quits by
  itself. You can go on working meanwhile, and call it off.
- **Quit now takes back an Allow or a Start that hasn't left**, so nothing is cut off right after it began. A Deny and
  an answer to a question are still sent, as 0070 had them.
- **⌘Q again quits.** The question can't keep MoonVane open when its window doesn't answer.
- **Nothing asks as the computer shuts down,** which gives an app no time for it. Windows doesn't tell in time, so there
  the question may show.
- **What was cut off says so at the next launch,** and messages that waited are a draft, never sent by themselves.

## Consequences

- This replaces the last point of 0070, that ⌘Q quits without asking, and what its Quit in the menu asked.
- A session that never gets done keeps MoonVane open while it waits. The strip under the title bar says which.
