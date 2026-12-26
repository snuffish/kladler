# 1997. Any shortcut that is one key for one thing can be changed, by its id, in keys.json

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

[Decision 0022](0022-key-map-file.md) let you change three keys, the leader, hints and the command line, and kept them
in `keys.json`. Snuffish asked to change every shortcut, grouped by the tabs of the `?` sheet
([#1986](https://github.com/snuffish-labs/moonvane/issues/1986)).

Until now a key was written in three places: the handler that compares a press with it, the chip on the button, and the
sheet's row. The check that a new key is free used a fourth list, kept by hand in main. The same key means different
things in different views (`S` starts a session in DevOps and skips a card in Needs you), so one flat list of held keys
refuses too much or too little.

## Decision

1. **One list.** `src/shared/shortcut-list.ts` has every shortcut, by tab: its id, its name, and the places where it
   acts. A key that can't change stands there with the reason: every app uses it, it goes ahead (Enter, Tab, Esc, the
   arrows), several stand together (J and K, 1–9), or it is more than one press (gg, ]c). The `?` sheet, Settings and
   the check for conflicts read this list.
2. **An id for each.** `src/shared/default-keys.ts` gives each id its key. A key is written as `Mod+Shift+R`: `Mod` is ⌘
   on a Mac and Ctrl elsewhere, a letter is a capital, and a sign is the sign itself however the layout types it.
3. **`keys.json` keeps only what you changed**, by id. A file with `leader`, `hints` and `command` works as before,
   also when it has a key that only some views use, which 0022 allowed.
4. **Two shortcuts clash when they act in the same place.** What has the key is named, by its name and tab, and keeps
   it. A key is never taken from another shortcut, and the keys of the application menu and of every app are refused.
5. **One wrong entry costs only itself at launch.** Its shortcut has its own key, and the rest of the file counts. When
   the file is saved with something wrong while MoonVane runs, the last keys that worked stay until it is right.
6. **Handlers and chips ask by id.** `isKey(event, id)` and `useKeys()` in `src/renderer/bound-keys.ts` are the only way
   to a key that can change. A new window gets the keys as an argument, so its first paint shows them, and hears of a
   change as it happens.
7. **One tab at a time.** The tabs whose views don't read the map yet are named in `LATER`, and their ids are refused.
   A shortcut that stands in two tabs can change once both have moved.

This extends 0022. It replaces its point 3: the held keys come from the list, not from one beside the check.

## Consequences

- A new shortcut gets a row in the list, and a default key when it can change. A default that clashes with another fails
  `tests/shared/shortcut-list.test.ts`.
- `keys.json` names shortcuts by id, so an id is never renamed without reading the old one too.
- `J` and `K`, `1`–`9`, the arrows and the keys after `]`, `[`, `z` and `g` stay fixed. Changing a pair or a sequence is a
  question of its own.
