# 1975. Nothing in a drawing with code is copied

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

[Decision 0095](0095-drawings-with-code-run-sealed.md) seals a drawing with code off, the clipboard included. Main refuses
the web permission that `navigator.clipboard` needs. The older `document.execCommand("copy")` needs only a press, and a
page's `copy` listener says what is put there. So a drawing could swap what you had copied for a command that you later
paste in a terminal ([#1972](https://github.com/snuffish-labs/moonvane/issues/1972)).

We ran a page in Electron that tried each way to get an `execCommand` back after the frame's first script took it away. A
page can't reach into a frame it makes, since each gets an origin of its own. But a page in a `srcdoc` frame, or at a
`javascript:` address, runs its own script with its own `execCommand`, and a press there copied. A document opened anew
with `document.open` lost the first script's listeners, and ⌘C there copied the page's text.

⌘C on words could stay only if MoonVane knew which words you meant. It can't: the page hears the key first and can move
the selection to other words, or hold words that don't show among those that do.

## Decision

- **Nothing in a drawing goes on the clipboard,** by the page or by you. The frame's first script takes away
  `execCommand`, `open`, `write` and `writeln`, and stops each `copy` and `cut`. The right-click menu has no Copy there.
- **A drawing holds no other page.** Main ends one that makes a frame, before the page in it can run. Trusted Types refuse
  a `javascript:` address, the one kind of page that main doesn't answer for.
- **You can still paste** into a field in a drawing, since you choose to.

## Consequences

- Words and numbers in a drawing can't be copied out. Claude is told so, and to write in the chat what you may want to copy.
- A drawing that uses `document.write` or a frame shows a mistake or is ended, and Ask Claude to fix it is there.
- The break-out suite tries each of these ways, because Chromium decides part of this.
- We turned down running MoonVane's preload in every frame. It would seal each page inside a drawing, but it would also put
  a script that can talk to main in the drawing's own process.
