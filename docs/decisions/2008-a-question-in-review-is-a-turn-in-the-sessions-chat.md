# 2008. A question asked in a session's Review is a turn in its chat

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

In a session's Review you can comment on code, but a comment is a draft that waits for Approve or Request changes.
Snuffish wants to ask Claude about a chunk of code there, without sending a review. A pull request's review has this
since RX15: ⌘L opens a box under the selected lines, and the answer comes in it. That review talks to a session that can
only read. The session behind a session's Review can edit, and may be in the middle of a turn.

Three directions were drawn in Mocha and Latte:

1. **The session answers, in a box under the lines.** The question is a turn in its chat, and the box shows that turn.
2. **A read-only copy answers, in the same box.** A fork of the session knows its conversation and can't edit. It
   answers in the middle of a turn too. It can't share the session's prompt cache, since it has other tools, so its
   first question reads the whole conversation again. That cost was reasoned, not measured. The session doesn't know
   what was said, and a fork kept for follow-ups is a new kind of session with a place of its own to keep its
   conversation.
3. **A note on the code goes to the chat,** as a note on chat text does. Claude answers there, away from the code.

Snuffish picked the first on 2026-12-26.

## Decision

- **The session answers.** A question is a message to it, sent and queued as one from the message box. While Claude works
  it waits for the turn to end, and Send now puts it into the turn under way.
- **The message carries the lines and their code,** not only their numbers, since Claude may have moved them since. It
  says that it is a question, and to change nothing unless asked.
- **The chat is the only place a question is kept.** The box finds the turns about its lines in the conversation, so it
  comes back after a restart, and there is nothing to keep in step.
- **⌘L asks when the cursor is in the code,** about the selection or else the cursor's line. In an empty box, and
  anywhere else in Review, it goes to the chat's message box as before.
- **A pull request's review and a session's Review share the box,** and both get an Ask button at a selection.

## Consequences

- One conversation: Claude knows what you discussed when the review comes, and a change is asked for in the same box.
- Nothing but its instruction stops Claude from editing when you only asked. The session's mode and cards hold as they do
  for any message.
- Each question and answer stays in the session's context.
- A question is a turn that changes no file, so the scopes that start at a turn must not go empty because of one.
- If waiting for a turn to end turns out to hurt, a read-only copy can answer in the same box for that case alone.
