# 1983. Off stops every drawing with code

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

The setting *Drawings with code* was read at two times. A session got it when it started, so Claude could go on drawing
after you turned it off. The window got it each time a drawing's page loaded, so an open drawing ran on until then, and a
line stood in its place afterwards. In a real session Claude then said that it had added a harbour to a map that nobody
could see ([#1966](https://github.com/snuffish-labs/moonvane/issues/1966)). Turning the setting on again brought nothing
back.

## Decision

Snuffish picked this from three drawn directions on 2026-12-26. Off counts at once, everywhere.

- Every drawing with code stops, in every session. A line in its place says that they are off, with *Turn on*.
- Main tells every running session. Claude's next surface with one is refused, and the reason says that the user has them
  off and doesn't see an open one. It can still change the rest of a surface that has one, and hears each time that the
  drawing isn't seen.
- Turned on again, each drawing starts over, one in a tab behind as it is shown.

A session started while they are off isn't told how to write one, since what Claude knows of surfaces is set as it starts.

## Alternatives

- **Off counts for new sessions only,** as the guide said. Nothing you are doing is lost, but a drawing you want to stop
  runs on.
- **Off stops them, and you can run one at a time.** More control, but a second switch on every drawing.

## Consequences

What you did in a drawing is lost when you turn them off.
