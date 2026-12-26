# Use the keyboard

Move through MoonVane without the mouse: open any view with Space, click anything with F and run commands with `:`.
These Vim-style keys are on by default ([decision 0016](../decisions/0016-vim-style-keys.md)); Settings › Vim turns
them off. Every key is listed in [Keyboard shortcuts](../reference/keys.md). Keys are written for the Mac; on Linux,
Ctrl stands in for ⌘.

## Know which mode the keys are in

The status bar's left end names the mode. **INSERT** means focus is in a text field, so keys type. **NORMAL** means
single keys act, and **VISUAL** that code is selected in a review: C comments on it, and Esc lets it go. Picking a view
puts focus in it: the open card, or the first or picked row. A session opens in NORMAL: press ⌘L, or Space then M, to
type in its message box. New session (⌘N) starts in its box.

- Press Esc to leave a text field. Settings › Vim's **Leave a text field** adds a second way out: J then K, J twice,
  or Ctrl-[.
- In normal mode, J and K move through a list, and gg and G go to its first and last row.

## Open a view with Space

![Space pressed over Needs you: the status bar says SPACE, and a panel at the foot lists the keys that can follow, grouped under Go to, Session, Window and More](images/leader.png#gh-dark-mode-only)
![Space pressed over Needs you: the status bar says SPACE, and a panel at the foot lists the keys that can follow, grouped under Go to, Session, Window and More](images/leader-latte.png#gh-light-mode-only)

1. Press Space. The status bar says SPACE.
2. Press the next key: N for Needs you, P for pull requests, D for DevOps, Y for History, 1–9 for a session, T for light or dark.
   If you pause, a panel at the foot of the view lists every key that can follow.
3. Press Esc to close the panel without doing anything.

Space W opens the pane keys, which shape a workspace: [Work in workspaces](work-in-workspaces.md) lists them. The next
key works before the panel shows, so once you know a key you never wait for it. While a sheet is open, or
focus is in a drawing Claude made with code, Space is theirs.

## Click with hints

![F pressed over Needs you: a short letter label on every button, row, chip and option, and HINTS in the status bar](images/hints.png#gh-dark-mode-only)
![F pressed over Needs you: a short letter label on every button, row, chip and option, and HINTS in the status bar](images/hints-latte.png#gh-light-mode-only)

1. Press F. Everything you can click gets a short label, and the status bar says HINTS.
2. Type a label to click that thing. Backspace takes a letter back; Esc closes the labels.

With a sheet open, only the sheet gets labels.

## Run a command

![The command line after typing :se: COMMAND in the status bar, and the matching commands above it, session, settings, search and send-feedback, each with what it does and its ⌘ key](images/command-line.png#gh-dark-mode-only)
![The command line after typing :se: COMMAND in the status bar, and the matching commands above it, session, settings, search and send-feedback, each with what it does and its ⌘ key](images/command-line-latte.png#gh-light-mode-only)

1. Press `:`. The command line opens in the status bar, which says COMMAND.
2. Type a few letters. They only need to come in order, so `ny` finds `needs-you`
   ([decision 0018](../decisions/0018-fuzzy-search.md)). The best match is picked.
3. Press ↵ to run it. Tab completes, ↑ and ↓ pick another, and Esc closes.

To go to a session, type `session` and its name, or letters from it. Each command shows its ⌘ key, for next time.

## Look up a key

![The Keyboard shortcuts sheet open on the Session tab: a search field for every scope, the tabs Everywhere, Needs you, PRs, Session, Coordinator, Surface, Review, DevOps and Space, and each key with what it does](images/shortcuts.png#gh-dark-mode-only)
![The Keyboard shortcuts sheet open on the Session tab: a search field for every scope, the tabs Everywhere, Needs you, PRs, Session, Coordinator, Surface, Review, DevOps and Space, and each key with what it does](images/shortcuts-latte.png#gh-light-mode-only)

Press `?`. The sheet opens on the tab for the view behind it. Type to search every tab at once; Tab and ⇧Tab step
through the tabs. **Keyboard settings** opens Settings › Keyboard.

In a teammate's pull request, the review's foot lists only the keys for what has the focus: a suggestion, the
cursor's line, or the walkthrough. It ends with `?`, whose **Review** tab (**PR only**) lists them all, with
the motions that move through the diffs: ]c to the next change, ]t to the next thread, ]f to the next file and the
others in [Review a teammate's pull request](review-a-teammates-pr.md). ⇧Z, or Space then Z, is zen mode: everything
but the code hides until you press it again or Esc.

## Change the keys

Space, F and `:` can each be another key.

1. Open Settings (⌘,) and pick **Vim**.
2. Press **Change** on the Leader key, Hint key or Command line row.
3. Press the new key, or Esc to keep the old one.

A key the window, Needs you or Review already uses is refused, and the dialog says what holds it.

The three keys are kept in `keys.json` in the [profile folder](../reference/profile.md). **Open** opens it in your
editor, and **Reset to defaults** puts the defaults back. You can edit the file yourself, also to change other shortcuts
than these three, as [*Rebinding*](../reference/keys.md#rebinding) says:

```json
{ "leader": ",", "window.palette": "Mod+Shift+K" }
```

The rest of Settings › Vim turns the Vim keys off, hides the mode chip, and sets the leader's pause, the hint letters,
whether lists wrap at their ends and whether H and L move between panes. Each is in the
[settings reference](../reference/settings.md#vim).
