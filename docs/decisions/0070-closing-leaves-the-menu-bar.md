# 0070. Closing the window leaves MoonVane in the menu bar

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

[0067](0067-closing-the-window-quits.md) made the red close button quit on macOS, because a hidden window with the app
still in the Dock looked like a button that didn't work. Quitting also ends the sessions and takes the Spark out of the
menu bar, which is where a waiting card shows while you work in another app.

## Decision

- **Closing the main window on macOS hides it and takes MoonVane out of the Dock.** The Spark stays in the menu bar and
  the sessions keep running, so closing never asks.
- **Opening the window brings the Dock icon back:** from the Spark's menu, ⌥⌘J, a notification or launching MoonVane
  again.
- **Quit MoonVane is in the Spark's menu.** It asks first when a session is busy: one is in a turn, runs a shell,
  subagent or workflow in the background, or its card waits for an answer. Cancel changes nothing.
- **With the Spark turned off in Settings, the Dock icon stays** when the window closes, as the way back to it. It also
  stayed while the Settings window was open, until Settings moved into the main window
  ([decision 1666](1666-the-main-window-changes-the-settings.md)).
- **The Spark never grows.** A dot shows that something waits, and the count is in the tooltip. The count used to stand
  beside it, and on a 13-inch Mac with a full menu bar macOS hid the Spark as soon as a count made it wider.
- **⌘Q quits without asking, and closing on other systems quits**, both as before. [Decision
  2009](2009-quitting-asks-and-can-wait.md) replaced the first: every way to quit asks while a session is busy, and can
  wait for it.

## Consequences

- Out of the Dock there is no badge or bounce. The Spark's dot and the notifications tell that
  something waits.
- An app with long menus in front can still push the Spark out of a full menu bar, and Electron isn't told. ⌘-dragging
  it to the right gives it a place that macOS keeps. Launching MoonVane again or ⌥⌘J opens the window without it.
- ⌘W on the main window does the same as the red button.
