# 0076. Review leaves out what came in from main

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

This turn, Since I looked, Since my review and Whole session compare the folder now with a snapshot of it
([decision 0009](0009-diff-snapshots.md)). When `main` is pulled or merged into the folder in between, everyone
else's work is in that difference too: a session that changed 4 files showed 82.

Main's new commits can't all be dropped, since a session's own work often comes back that way: its pull request is
squashed into `main` and pulled. The files Claude's edit tools touched don't answer it either, since commands change
files too.

## Decision

- **The snapshot is moved over main first.** What main's new commits in the folder changed is merged into the
  snapshot in git's object store, and the folder is compared with the result. A file that both main and the session
  changed shows the session's lines alone.
- **The session's own merged work stays.** Main's commit is skipped when it brought in a commit made in this folder
  since the snapshot (`HEAD`'s reflog says which): it is that commit, it merged it, or it is the first one that a
  merge of that commit changes nothing in, as after a squash or a rebase. A merge of `main` made here isn't the
  session's, though its commits are.
- **When in doubt, show it.** A file where main's changes clash with what the snapshot held shows both. Without a reflog, nothing is left out.
- **Main** is the branch `origin/HEAD` names, as last fetched, else origin's or a local `main` or `master`.

## Consequences

- The row's count of what changed since you looked leaves out main as well, since it counts the same diff.
- Work done in another checkout, such as an agent's worktree, that reaches this folder through main counts as main's.
- A squashed pull request that main or a later commit rewrote lines of isn't recognised as the session's, so its work
  leaves the diff once pulled. One that others committed to as well shows with their commits.
- What a session adds in a merge of `main` itself, such as a settled conflict, leaves the diff once that merge is on
  `main`.
- Commits from other branches than main still show, and so does switching to another branch.
- Sessions that share a folder still show each other's changes, since [decision
  2015](2015-whose-work-is-read-from-the-transcripts.md) apart and with whose they are.
- Once `HEAD` has moved, these scopes need git 2.38 or newer, as the merge forecast does
  ([decision 0068](0068-forecast-merges-between-sessions.md)).
