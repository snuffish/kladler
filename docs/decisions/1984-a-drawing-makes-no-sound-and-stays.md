# 1984. A drawing with code makes no sound, and says where it tried to go

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

Three things in a drawing with code surprised the user in a real session
([#1971](https://github.com/snuffish-labs/moonvane/issues/1971)). A script could play a tone as the drawing opened. One that
went to another address was stopped, but left an empty place with no words. And only a small plus by the title said that a
comment goes on the whole drawing.

## Decision

Snuffish picked this from three drawn directions on 2026-12-26.

- **A drawing never makes a sound,** also not after a press, and Claude is told so. Its policy names no `media-src`, and the
  first script in its frame takes `AudioContext`, `speechSynthesis` and an element's `srcObject` away.
- **One that tries to leave is ended,** with the tile a stopped drawing already has. It says which address, shortened, since
  an address can hold a lot.
- **In Comment mode it is covered,** with one button, *Comment on the whole drawing*. A press anywhere on it is that button.

## Alternatives

- **A sound only after a press.** Fits a drawing that plays notes, but nothing on it would say that it can.
- **A sound button on each drawing that has one.** One more control for something few drawings need.
- **Muting the window.** Simpler and sure, but MoonVane's own sound for Needs you plays there.
- **Starting a drawing that leaves again by itself.** One that leaves as it opens would do that again and again.

## Consequences

A drawing can't show a video either, not even one written out in the page.
