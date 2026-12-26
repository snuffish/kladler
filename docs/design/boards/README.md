# Board renders

The canvas boards (docs/design/README.md's view list names them) rendered to PNG at 1440×900, one per theme where
the canvas draws both. `npm run compare` puts the build beside them (decision 0013).

To render a board again after the canvas changes: serve the board's `.dc.html` with the canvas type's runtime over
HTTP, open it in Playwright at 1440×900, screenshot it as `<Board>-<mocha|latte>.png` here, and say in the PR which
boards changed.

The `CT-*` boards come from the [chat canvas](https://claude.ai/artifact/2DCvcgvXvZVLH5dwLZvrEW). `CT-open`, `CT-wide`,
`CT-narrow` and `CT-phase` are whole windows, one file per theme; `CT-narrow` is 900 wide. The `CT-state-*` files show
one state each, Mocha beside Latte in one file. `CT-yours`
is the close-up *Everything on your side*, drawn in Mocha only.

The `TL-*` boards come from [Three looks for MoonVane surfaces](https://claude.ai/artifact/E6qBbMJW8jAt91kUWUKG9u),
direction *Tiles* ([decision 0057](../../decisions/0057-surfaces-in-tiles.md)). Each shows one group of surface
elements, Mocha beside Latte in one file. `TL-top` and `TL-end` are the top and the end of a whole surface, and
`TL-new-dsl` shows the ideas that need new syntax.

The `PL-*` boards draw direction 1, *List and panel*, of
[the canvas with three directions](https://claude.ai/artifact/WLbqvRn8KNdRwp6iE7uHNg)
([decision 1710](../../decisions/1710-the-picked-pull-request-stands-beside-the-list.md)). `PL-list` is the view itself
and the others show one state each, at 1440×900 in both themes. Some also come as `-narrow` (900 wide, drawn with the
whole sidebar where the app folds it) and `-ultrawide`. `PL-find-none`, `PL-first`, `PL-empty`, `PL-failed` and `PL-out`
show no list, so they are still those of
[the canvas before it](https://claude.ai/artifact/3oL65aw6AgYM32nBZzwXVw).
`PL-list`, `PL-own` and `PL-folds` were taken from the build on 2026-12-25, after the picks of
[#1730](https://github.com/snuffish-labs/moonvane/issues/1730): the counts on the tabs with their key, the keys at the foot
that act on the picked line, and in `PL-folds` the panel of the updates that go together. They win over the other `PL-*`
boards on those three. They were taken again on 2026-12-26 with underlined tabs
([decision 1852](../../decisions/1852-top-level-lists-have-underlined-tabs.md)), and win on those too.

`V-Review` and `CL-review` were taken from the build on 2026-12-26, after D3 of
[#1730](https://github.com/snuffish-labs/moonvane/issues/1730): Unified or Split in the header, `/` on the filter, and the keys at
the foot. In a narrow window both open their file list as `F-Narrow-pr` does. The `FT-*` boards of a session are older: their
filter says ⌘P.

`PRD-Overview` was drawn over the build on 2026-12-26, after direction C that Snuffish picked for
[#1809](https://github.com/snuffish-labs/moonvane/issues/1809). Its head, with the tabs beside the number, wins over the head on
the other `PRD-*` boards and `V-PR`, which are older; the rest of those boards holds.

`F-Author` was taken from the build on 2026-12-25, after the picks of
[#1730](https://github.com/snuffish-labs/moonvane/issues/1730): the page on `--surface` with the cards and the reviewers
raised on it, the tabs with their key, and the keys at the foot. The first drawing also had tabs for *Checks* and
*Iterations*, which aren't built. The tabs' counts and the foot follow the same picks in the build of the `PRD-*` and `V-PR`
boards, which are older.

`F-Author-files` is its Files tab, taken from the build on 2026-12-26: the shell every review has, after D3 of the same picks.

The `PN-*` boards come from [the *Phase plans from scratch* canvas](https://claude.ai/artifact/JWfcxBbRYkuLPWAYjpKpmt), at
1440×900 in both themes: `PN-menu` is home's, `PN-run-here` the *Run a phase* dialog over a session, and
`PN-running-here` that session once it runs the phase.

`I-Plan` is the plan strip and the Plan pane as they are now, drawn by hand on 2026-12-23 over the window around them, at
1440×900 in both themes ([#1406](https://github.com/snuffish-labs/moonvane/issues/1406)). It wins over the strip and the
pane on `I-Phase`, `I-Handoff`, `I-Next`, `CT-phase` and `PN-running-here`, which are older; the rest of those boards holds.

`CT-state-plan-done` is `CT-state-phase` with the card of a finished plan drawn over it by hand
([#1416](https://github.com/snuffish-labs/moonvane/issues/1416)).

`AW-asked` is board *5A* of the [While you're away canvas](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp), at 440×396 and
twice the pixels: a sketch of the group alone, so the build beside it is the whole window.

`New-session-model` is New session with the model's menu open, drawn from the build on 2026-12-26 after Snuffish asked for it
in the layout of the menu of where a session runs (`CO-where`).

The `CO-*` boards come from [the coordinator's clickable prototype](https://claude.ai/artifact/EjoJhRfiUJykw6NiobjYqj)
([#1333](https://github.com/snuffish-labs/moonvane/issues/1333)), at 1440×900 in both themes: one made-up day, a screen per
state. `CO-new` is home with Coordinate picked, and `CO-where` has the menu open. Both were drawn again from the build on
2026-12-24, after direction *A · One picker for where it runs* that Snuffish picked; its row of buttons wins over the one
on the older `New-session`, `New-session-folders`, `First-run`, `F-Empty-Start` and `PN-menu` boards. `CO-pick` is home
with another mode and model picked than the repository's coordinator has, drawn over the build on 2026-12-25 after the
direction the user picked ([decision 1747](../../decisions/1747-a-new-pick-counts-for-a-coordinator-that-exists.md)).
`CO-session`, `CO-session-asked`, `CO-session-ended`, `CO-folder-gone`, `CO-session-taken-back` and `CO-session-done` are a session the
coordinator started, and `CO-needs-card`, `CO-needs-asked` and `CO-needs-quiet` are Needs you. The others are the
coordinator's own view; `CO-two` is `CO-working` with a second folder in *Works in*.

`CO-archive-asks` and `CO-archive-later` are `CO-session` after ⌘⌫, drawn over the build on 2026-12-26, after direction *A · Asks first*
that Snuffish picked for [#1798](https://github.com/snuffish-labs/moonvane/issues/1798).

The `SR-*` boards are the sidebar's rail with 3, 10 and 25 made-up sessions, the left 400px of a window 800px tall, at
twice the pixels ([#1431](https://github.com/snuffish-labs/moonvane/issues/1431)). They were drawn over the build on
2026-12-24, so they are for the rail and the cards beside it; the title bar and the chat are filler. In the
app workspaces that need you come first, so Cart stands above Date there.

The `FT-*` boards come from [*File tree: three directions*](https://claude.ai/artifact/JAfG4GFL3ravYkJbFHBQ5z), direction 2
([#1400](https://github.com/snuffish-labs/moonvane/issues/1400)), at 1440×900 in both themes, with made-up files. They are
for the file list and, in `FT-suggested` and `FT-folders`, the header and the chapter's block in
the context rail; the diffs beside them are filler. `FT-states` holds a file in every state, and `FT-folded` has the keys
on a row. The filter's `/` chip is ⌘P in a session, and on the page a name that is cut leaves a gap before its ending
that the build doesn't keep.

The `QT-*` boards come from [*Quote text in a session*](https://claude.ai/artifact/WYf52v3f4bzGxpB4kLvyj9), section *A note
over the text* ([#1534](https://github.com/snuffish-labs/moonvane/issues/1534)), in both themes at twice the pixels. They
draw the chat alone, 627px wide, and `QT-sent` 1278px. They are for the notes; the turn around them is filler.

The `CL-*` boards are drawn by hand over the built window on 2026-12-24, at 1440×900 in both themes
([#1551](https://github.com/snuffish-labs/moonvane/issues/1551)): a cloud session from New session to Bring home, with
the states [decision 1546](../../decisions/1546-cloud-sessions-show-their-state-from-github.md) gives its row. The
first drawings, on [*Cloud sessions from MoonVane*](https://claude.ai/artifact/QgUT3FX53bF2sggfaeguii), show states
the record dropped; these win. `CL-new` and `CL-cant` were drawn again from the build on 2026-12-24, on the menu of where a
session runs that Snuffish picked (`CO-where`): Run in cloud is row 4 of it, and its lines stand under the buttons as a
new worktree's do. `CL-cant` has the menu open on a folder claude.ai can't clone, with the reason in the row, which
Snuffish picked from three drawings the same day ([#1552](https://github.com/snuffish-labs/moonvane/issues/1552)).
`CL-asks` was drawn again from the build on 2026-12-24: the first drawing had Skip on the only card and counted what
waits in the status bar, which no card in Needs you does.
`CL-review` is Review of a cloud session as Snuffish picked it from three drawings on 2026-12-24
([#1557](https://github.com/snuffish-labs/moonvane/issues/1557)): the branch read here, with no comments. It is taken
from the build.
`CL-home` is a cloud session that was brought home, as Snuffish picked it from three drawings on 2026-12-24
([#1558](https://github.com/snuffish-labs/moonvane/issues/1558)): a line in the cloud row, and the local session a row
of its own. That row stands right under it as "On this computer", and `CL-told` has your task on top of what that session
was told, both picked from three drawings on 2026-12-26 ([#1839](https://github.com/snuffish-labs/moonvane/issues/1839)).
`CL-home`, `CL-since` and `CL-since-open` were taken again from the build with them.
`CL-ended` is a session whose pull request was merged, with one that was closed under it, as Snuffish picked it from three
drawings on 2026-12-26 ([#1829](https://github.com/snuffish-labs/moonvane/issues/1829),
[#1831](https://github.com/snuffish-labs/moonvane/issues/1831)): the state says it, with no line for what you did since.
`CL-home-working`, `CL-home-asks` and `CL-home-apart` are what Bring home asks first, as Snuffish picked it the same day
([#1828](https://github.com/snuffish-labs/moonvane/issues/1828),
[#1830](https://github.com/snuffish-labs/moonvane/issues/1830)). `CL-home-asks` was taken again from the build, since the
drawing left the question out of Needs you's count, and so was `CL-open`, which has Bring home now. `CL-remove` is what
removing a row asks, picked the same day ([#1832](https://github.com/snuffish-labs/moonvane/issues/1832)). `CL-words` is
a longer question of Claude's: a headline, then the rest formatted
([#1836](https://github.com/snuffish-labs/moonvane/issues/1836), picked the same day), and `CL-moved` a folder that is gone
([#1837](https://github.com/snuffish-labs/moonvane/issues/1837), picked the same day). `CL-asks` and `CL-home-asks` were
taken again from the build with it. `CL-since` is what the cloud session pushed after it was brought home, in the session
here, and `CL-since-open` the same in the cloud session's view
([#1835](https://github.com/snuffish-labs/moonvane/issues/1835), picked the same day).
`CL-azure`, `CL-azure-done` and `CL-azure-pull` are the same session on Azure DevOps
([#1631](https://github.com/snuffish-labs/moonvane/issues/1631)), taken from the build on 2026-12-24. Snuffish had three
directions for what Claude may send and wanted no choice between them, so New session looks as it does for GitHub, and
the open session is the one drawn without a pull request; `CL-azure-pull` is the one drawn with it. `CL-azure-open`
([#1634](https://github.com/snuffish-labs/moonvane/issues/1634)) is the sheet Snuffish picked from three the same day,
with Claude drafting it as it opens, picked from three more. `CL-cant` was taken again the same day, with an origin that is
on neither.

The `WT-*` boards are drawn by hand over the built window on 2026-12-24, in both themes
([#1592](https://github.com/snuffish-labs/moonvane/issues/1592)): `WT-session` is a session in a worktree, at 1440×900,
and `WT-setting` is Settings › Projects, at 1120×800. The first is for the row and the title bar; the chat is filler.
Five are New session at 1440×900, over the picker of where a session runs that `CO-where` has: `WT-off` has its menu
open, `WT-on` New worktree picked, `WT-suggests` a session at work in the folder, `WT-cant` a folder without a commit, and
`WT-phases` Run as phases while New worktree is picked. Run in cloud is in their menus for its place only.

The `PH-*` boards are MoonVane on an iPhone, as Snuffish picked it from three drawings each of the screens and the pairing
on 2026-12-24 ([#1644](https://github.com/snuffish-labs/moonvane/issues/1644)): *B · The sidebar, on a phone* and *2 · A
section of its own, in steps*. `PH-list`, `PH-empty`, `PH-lost`, `PH-card`, `PH-question`, `PH-session` and `PH-code` are the
phone's page at 393×852 and twice the pixels, with the space iOS keeps for its own bars left empty. `PH-off`, `PH-setup`,
`PH-pair` and `PH-paired` are Settings › Phone at 1120×800, drawn by hand over the built window. The pick showed `PH-list`,
`PH-card`, `PH-session` and `PH-pair`; the others are the same drawing in the states it left out.
The row *Keep this computer awake* was put into those four on 2026-12-25, from direction *A* that Snuffish picked from
three ([#1650](https://github.com/snuffish-labs/moonvane/issues/1650)).

The `F-Failed` boards are drawn by hand over the built window on 2026-12-24, at 1440×900 in both themes
([#1563](https://github.com/snuffish-labs/moonvane/issues/1563)), after direction *B · Centred, like an empty view* that
Snuffish picked: History in the state every view that couldn't be shown has. `F-Failed-open` has *What went wrong* open.

`V-Keys` was taken from the build on 2026-12-25, after the tabs Snuffish picked that day
([#1739](https://github.com/snuffish-labs/moonvane/issues/1739)): Coordinator, Surface and Review are tabs of their own. The
window behind the sheet is filler.

The `NY-*` boards come from [*A push and a comment in Needs you*](https://claude.ai/artifact/HaqzBW6Vc8ZbaRoiK27KQA),
direction 2 ([#1505](https://github.com/snuffish-labs/moonvane/issues/1505)), in both themes at twice the pixels. They draw
Needs you's column alone, 760px wide, with a push open and with the comments on a pull request open. They are for those
two cards and their rows; the title and the chips are filler, and the column is 648px wide in the app.

The `SE-*` boards are drawn by hand over the built window on 2026-12-24, at 1440×900 in both themes
([#1661](https://github.com/snuffish-labs/moonvane/issues/1661)), after direction *2 · Settings takes the sidebar's place*
that Snuffish picked. `SE-settings` is Settings › Appearance. `SE-entry` is for the Settings entry at the sidebar's foot;
the session beside it is filler. They win over the older Settings boards on where the sections and rows stand.
`SE-code` is the section Code and diffs, direction 2 of [*Settings for the code and diff
view*](https://claude.ai/artifact/Gwzg3V9PCibWUxvCxNVUQp), picked on 2026-12-25. Its preview has no line with tabs yet; the
build's has one.

The `SM-*` boards are the sidebar with its rare entries in a menu, More, at the foot
([#1787](https://github.com/snuffish-labs/moonvane/issues/1787)): the left 400px of a window 800px tall, at twice the pixels,
drawn over the build on 2026-12-26 after direction *2 · A menu at the foot* that Snuffish picked from three. `SM-menu` has
the menu open and `SM-rail` is the rail. They win over every older board on the entries above and below the workspaces,
`SE-entry`, `TR-entry` and `SR-rail-*` too. The counts beside Pull requests and DevOps are made up.

The `FN-*` boards come from [the *Find* canvas](https://claude.ai/artifact/3DG8jKNrNDaWzVAMRnEutA), direction *1 · Box in the
pane* ([#1711](https://github.com/snuffish-labs/moonvane/issues/1711)), at 1440×900 in both themes: `FN-diff` over a review,
`FN-chat` over a session, `FN-none` with nothing found, and `FN-two` with two panes open. They draw the box and the marks;
the window around them is filler.

The `TR-*` boards are the Tour ([#1748](https://github.com/snuffish-labs/moonvane/issues/1748)), drawn over the build on
2026-12-25 at 1440×900 in both themes. They show direction *1 · The real window, playing on example data*, which Snuffish
picked from three, with the Tour in the sidebar's place as Settings is. `TR-play` is a demonstration playing,
`TR-coordinator` one of something you may not have, `TR-listed` a feature with no demonstration, `TR-find` the find box
with matches, `TR-pointer` and `TR-paused` the pointer that plays a demonstration and what a press on it asks, drawn over
the build on 2026-12-26 from the direction Snuffish picked ([decision 1813](../../decisions/1813-a-pointer-plays-each-demonstration.md)), `TR-marks` is `TR-play` with what you haven't tried and what is new marked, and `TR-entry` the sidebar's
entry. The window inside the dashed frame is the app itself on example sessions, so it is filler: the boards are for the
list, the head, the frame's bar and the line of steps under it. The counts are made up, and each open group shows the
names its features had when the boards were drawn.

`V-History` and `I-History` were drawn again from the build on 2026-12-26, at 1440×900 in both themes, after direction 1
of *D2* that Snuffish picked: *List and panel*, as the pull requests ([#1743](https://github.com/snuffish-labs/moonvane/issues/1743)), and once more that day with
underlined tabs ([decision 1852](../../decisions/1852-top-level-lists-have-underlined-tabs.md)).

`FR-pushed` is the Finish review sheet alone, 560px wide at twice the pixels, after someone pushed while you reviewed. It was
drawn on 2026-12-26, after direction 3, *Show and choose*, that Snuffish picked from three
([#1854](https://github.com/snuffish-labs/moonvane/issues/1854)).

The `LK-*` boards are direction *A · Go there, Esc comes back* of
[the three ways to follow a link](https://claude.ai/artifact/5GcdDAqUbWUwA7n6sYnkqq), picked on 2026-12-26
([#1805](https://github.com/snuffish-labs/moonvane/issues/1805)). They were drawn over the build and show the view without
the sidebar: `LK-item` is a work item opened from a pull request, and `LK-pull` a pull request picked from a work item.

`Not-back` is the banner when many sessions don't come back at launch, as Snuffish picked it from three drawings on
2026-12-26 ([#1839](https://github.com/snuffish-labs/moonvane/issues/1839)), and `Not-back-all` the same with the whole list
open. Both are taken from the build.

`PL8-needs-you-plans` shows plan stops, Ask handoffs and finished plans with failed final tests in Needs you under the
Plans chip, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1912](https://github.com/snuffish-labs/moonvane/issues/1912).

`PL9-phase-commits` shows the **After each phase** choice (Commit each phase's work vs Leave uncommitted) when starting
a plan, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1913](https://github.com/snuffish-labs/moonvane/issues/1913).

`PL12-compact-pause` shows the **Paused before compact** strip pill and **Hand off or compact?** band while Claude is
paused inside `PreCompact`, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1916](https://github.com/snuffish-labs/moonvane/issues/1916).

`PL13-standalone-handoff` shows a handoff from a session without a plan ("Started from the earlier session's handoff",
**Ask earlier session**, **Goal**/**Done** headings, and **Earlier session used**), drawn in Mocha and Latte after
direction A that Snuffish picked for [#1917](https://github.com/snuffish-labs/moonvane/issues/1917).

`PL14-no-focus-steal` shows another session staying focused with its composer text intact while a plan auto-advances in
the background, drawn in Mocha and Latte after direction A that Snuffish picked for
[#1918](https://github.com/snuffish-labs/moonvane/issues/1918).
