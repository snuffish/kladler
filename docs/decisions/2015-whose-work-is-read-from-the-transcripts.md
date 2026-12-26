# 2015. Who edited a file and who switched the branch is read from the transcripts

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

Sessions can share a folder ([0076](0076-review-leaves-out-main.md)). Review then showed every
session the others' edits as its own, and a branch that one session switched changed under the rest without a word.
Git knows what changed, not which session changed it.

## Decision

- **A file is a session's when a call of its own edited it,** its subagents' calls too, read from Claude Code's
  transcripts. Nothing is written down beside them, so it also holds for work from before this and after a restart.
- **A switch is the session's whose command named the branch** the folder came to, between two looks at it. When
  several did, or none, MoonVane says only that it was switched.
- **What a command changed is nobody's.** A script or a formatter can write any file, so such a file is shown among
  the session's own and says nothing of who.
- **Approve and Revert leave the others' files alone.**
- **Claude is told of the switch** with your next message, or in the turn that runs, since it plans by the branch it began on.

## Consequences

- A change in how Claude Code writes its transcripts makes these files say nothing of who edited them; Review works on.
- The transcripts are read again when they have grown, which costs a moment for a long session.
