# 1979. A drawing with code keeps its pictures in its own process

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

[Decision 0095](0095-drawings-with-code-run-sealed.md) ends a drawing that takes too much memory or keeps a core busy, and
reads both from the drawing's own process. Work on the graphics processor lands in one process that the whole window
shares ([#1964](https://github.com/snuffish-labs/moonvane/issues/1964)). A page that kept large canvases took 1.8 GB there
while its own process held 86 MB, and `ps` showed 79 MB for the graphics process. A heavy WebGL shader took the window to
15 frames a second while the drawing used no processor time.

So a number for the graphics process isn't one to build on, and it wouldn't say which drawing it is. We measured in
Electron with graphics acceleration on: a canvas made with `willReadFrequently` stands in the drawing's own process, all of
it. And 60 blurred layers in plain CSS slowed the window as much as a shader does.

## Decision

- **Canvases stand in the drawing's process.** The frame's first script makes every canvas `willReadFrequently`, so that the
  400 MB limit sees them.
- **No WebGL and no WebGPU.** What they keep can't be moved, or counted.
- **A slow window ends the drawing that worked the most.** While a drawing works, main asks how long the window's frames
  take. After 10 seconds under 20 frames a second it ends one, and the next 10 seconds later if that didn't help. The page
  ends one that sends it more than 300 messages in a second, since hearing them would slow the window too.
- **A drawing may take 0.8 of a core over time.** What it takes beyond that adds up to a limit, which an endless loop reaches
  in 10 seconds. Before, one check under 0.9 cleared the count
  ([#1965](https://github.com/snuffish-labs/moonvane/issues/1965)).

## Consequences

- A canvas that is drawn anew for each frame takes more processor time. On a slow machine it was about a third to a half of
  a core for one as wide as the stage.
- When two drawings work while the window is slow, the wrong one can go first, and when another app slows the machine, a
  drawing that works can go for nothing. Start again brings it back.
- Layers in CSS still stand in the graphics process. Chromium stops them at some 550 MB for a page: we asked for 10 GB.
- macOS can compress memory that isn't used, and it isn't checked yet that the 400 MB limit sees a canvas after that.
- We turned down a cap on the size of canvases. A page has many ways to make one larger later, and each would need a guard.
