# Design: Mocka

MoonVane's look is **Mocka**: the [Catppuccin](https://catppuccin.com) palettes worn by a quiet app shell. **Mocha** is the dark theme and **Latte** the light one, so MoonVane matches a terminal and editor that already run Catppuccin. Mauve is the brand. Peach (Mocha) and amber (Latte) mean *a question is waiting*, blue means *working*, green means *done*. The theme words are *soft, cosy, pastel night*.

Chosen on 2026-12-15 from four directions (Kontaktark, Karta, Lykta, Mocka) on the [MoonVane visual directions canvas](https://claude.ai/artifact/VHtwGnJyob4KR7wgnivvqz). Its first icon concepts are replaced by the [Crescent Vane](#the-crescent-vane-and-its-spinners). This file is the input for `/ds-make`: it names every token and the base components (button, card, question card, status pill, spinner, diff and review parts). The tokens are in [`src/ui/tokens.css`](src/ui/tokens.css); the base components are in [`src/ui/components`](src/ui/components), styled by `src/ui/components.css`, and `npm run gallery` builds a page of them in both modes. The views built from them, and the rules across views, are in [`docs/design/README.md`](docs/design/README.md), drawn on the [MoonVane redesign canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC).

## Modes and tokens

- One mode at a time: in Mocha the chrome and the stage are both Mocha, in Latte both are Latte. The stage is told apart by surface step (below), not by flipping light and dark.
- The mode follows the system appearance (`nativeTheme.shouldUseDarkColors`), with a manual override.
- Surfaces that Claude shows use these tokens too ([Surfaces](#surfaces)).

Each colour token is `light-dark(<Latte>, <Mocha>)`, so the mode follows `color-scheme`, which Electron's `nativeTheme.themeSource` sets for the manual override. `data-theme="mocha"` or `"latte"` pins one subtree to a mode.

## Rules

1. **Role tokens only.** Rules use `var(--fg-2)`, `var(--surface-raised)`. Catppuccin names (`--ctp-mauve`) and hex only define roles.
2. **Elevation is tonal.** A raised surface is one step lighter in Mocha and one step whiter in Latte. No drop shadows. A popover gets a `--line-pop` hairline.
3. **State never rests on colour alone.** Every state has its own ring shape (below) or a ✓ / ✗ glyph, plus a word.
4. **Disabled is a colour shift, not opacity.**
5. **Spacing through `--space-*` and `gap`.** Containers set `gap`; children drop their own margins.
6. **No new sizes, radii or spacing values.** Change this file first.
7. **Catppuccin values are used as published, except where they fail WCAG AA.** Then the colour is darkened in OKLCH with hue and chroma kept, and the change is listed under *AA adjustments*. Never lighten text below AA to match the original.

## Colour

### Catppuccin primitives

| Name | Mocha | Latte |
| --- | --- | --- |
| crust | `#11111b` | `#dce0e8` |
| mantle | `#181825` | `#e6e9ef` |
| base | `#1e1e2e` | `#eff1f5` |
| surface0 / 1 / 2 | `#313244` `#45475a` `#585b70` | `#ccd0da` `#bcc0cc` `#acb0be` |
| overlay0 / 1 / 2 | `#6c7086` `#7f849c` `#9399b2` | `#9ca0b0` `#8c8fa1` `#7c7f93` |
| subtext0 / 1 | `#a6adc8` `#bac2de` | `#6c6f85` `#5c5f77` |
| text | `#cdd6f4` | `#4c4f69` |
| mauve | `#cba6f7` | `#8839ef` |
| lavender | `#b4befe` | `#7287fd` |
| blue | `#89b4fa` | `#1e66f5` |
| teal | `#94e2d5` | `#179299` |
| green | `#a6e3a1` | `#40a02b` |
| yellow | `#f9e2af` | `#df8e1d` |
| peach | `#fab387` | `#fe640b` |
| red | `#f38ba8` | `#d20f39` |

### Roles

`-surface` variants are the state colour mixed into base (16% in Mocha, 12–14% in Latte).

| Role | Mocha (dark) | Latte (light) | Use |
| --- | --- | --- | --- |
| `--surface` | `#181825` mantle | `#e6e9ef` mantle | Window, rail, drawer, stage |
| `--surface-raised` | `#1e1e2e` base | `#eff1f5` base | Cards, popovers, the pane, inputs |
| `--surface-high` | `#313244` surface0 | `#dce0e8` crust | Selected row, hover. `--fg` and `--fg-2` text on it, never `--fg-3` |
| `--surface-sunken` | `#11111b` crust | `#e6e9ef` mantle | Code in the chat, in place of a frame |
| `--line` | `#313244` | `#dce0e8` | Hairlines between rows and turns |
| `--line-control` | `#6c7086` overlay0 | `#828496` ‡ | Input, button and card edges (≥ 3:1) |
| `--line-frame` | `#585b70` surface2 | `#acb0be` surface2 | Stage dots, strip frames |
| `--line-pop` | `#45475a` surface1 | `#9ca0b0` overlay0 | Popover hairline |
| `--fg` | `#cdd6f4` text | `#4c4f69` text | Body text |
| `--fg-2` | `#bac2de` subtext1 | `#5c5f77` subtext1 | Secondary text |
| `--fg-3` | `#a6adc8` subtext0 | `#65687e` ‡ | Meta, timestamps |
| `--line-number` | `#81869e` | `#656879` | The numbers of a diff's unchanged lines, 4.5:1 on `--surface` and `--surface-raised` |
| `--fg-disabled` / `--line-disabled` | `#6c7086` / `#313244` | `#9ca0b0` / `#ccd0da` | Disabled text and edges |
| `--accent` | `#cba6f7` mauve | `#8737ed` ‡ | Links, pick labels |
| `--pick` / `--pick-surface` | `#cba6f7` / `#3d3652` | `#8839ef` / `#e1d7f4` | Picks on screens, the open topic, the user's side of the chat |
| `--hill-1` / `--hill-2` | `--pick-surface` with 33% / 67% `--surface-raised` | the same | The ground and the moon's disc in an empty session; decorative, never under text |
| `--focus` | `#b4befe` lavender | `#687cf1` ‡ | 2px focus outline, 2px offset |
| `--primary` | `#cba6f7` mauve | `#8839ef` mauve | Send, Answer |
| `--primary-hover` / `-active` | `#b893e3` / `#a581cf` | `#7a22dd` / `#6c00cc` | |
| `--on-primary` | `#11111b` crust | `#eff1f5` base | Text on primary |
| `--primary-disabled` | `#313244` | `#ccd0da` | With `--fg-disabled` text |
| `--waiting` / `-surface` | `#fab387` peach / `#41363c` | `#9f5200` ‡ / `#ede3d7` | A question or approval needs you |
| `--working` / `-surface` | `#89b4fa` blue / `#2f364f` | `#0d57e5` ‡ / `#d6e0f5` | An agent turn is running |
| `--done` / `-surface` | `#a6e3a1` green / `#343e40` | `#047600` ‡ / `#dae7dd` | The turn ended, unseen |
| `--error` / `-surface` | `#f38ba8` red / `#402f42` | `#c3002d` ‡ / `#ecd6de` | Stopped, failed |
| `--info` / `-surface` | `#94e2d5` teal / `#313d49` | `#006f76` ‡ / `#d5e6ea` | Neutral notices |
| `--spark-moon` | `#89dceb` sky | `#04a5e5` sky | The Crescent Vane's vane; decorative, never text |
| `--scrim` | crust at 60% | text at 40% | Behind dialogs |
| `--traffic-close` / `-minimize` / `-maximize` (and `-edge`) | `#ff5f57` / `#febc2e` / `#28c840` (`#e0443e` / `#dea123` / `#1aab29`) | `#ff5f57` / `#febc2e` / `#28c840` (`#e0443e` / `#dea123` / `#1aab29`) | Mac-style traffic-light controls (`--ring-sm` circles, `--space-2` apart) in the title bar off macOS |
| `--traffic-glyph` / `--traffic-idle` / `-edge` | `#11111b` / `#45475a` / `#585b70` | `#11111b` / `#ccd0da` / `#bcc0cc` | Hover glyphs and unfocused fill for the non-macOS traffic lights |

Settings' Accent swaps `--accent`, `--pick`, `--primary` and its states, and `--pick-surface` for one of `--accent-<pink|blue|teal|green|peach|red>` (with `--primary-<name>-hover`, `-active` and `--pick-surface-<name>`): Mocha as published, Latte darkened in OKLCH for 4.5:1 on mantle like mauve. Waiting, working, done, error and info keep their colours in every accent. ‡ darkened for AA, see below. `--success` and `--warning` are other names for `--done` and `--waiting`. Waiting and warning share a colour on purpose: both mean *look here*, and they never meet (warning is the stage banner, waiting is a ring or pill).

### AA adjustments (Latte only)

Mocha passes AA everywhere as published. These Latte colours are darkened in OKLCH, hue and chroma kept:

| Catppuccin | Published | Used | Why |
| --- | --- | --- | --- |
| subtext0 → `--fg-3` | `#6c6f85` | `#65687e` | 4.5:1 on mantle |
| overlay1 → `--line-control` | `#8c8fa1` | `#828496` | 3:1 on mantle |
| mauve → `--accent` | `#8839ef` | `#8737ed` | 4.5:1 on mantle (the primary fill keeps `#8839ef`) |
| lavender → `--focus` | `#7287fd` | `#687cf1` | 3:1 on mantle |
| blue → `--working` | `#1e66f5` | `#0d57e5` | 4.5:1 on its surface |
| green → `--done` | `#40a02b` | `#047600` | 4.5:1 |
| red → `--error` | `#d20f39` | `#c3002d` | 4.5:1 on its surface |
| teal → `--info` | `#179299` | `#006f76` | 4.5:1 |
| yellow → `--waiting` | `#df8e1d` | `#9f5200` | Peach darkened to pass turns red and merges with error, so Latte's waiting is darkened yellow |

### Chart series

A surface's `chart` colours its columns `--series-1` (mauve), `--series-2` (peach) and `--series-3` (teal), always in that
order: `#cba6f7` `#fab387` `#94e2d5` in Mocha, `#8839ef` `#c72c00` `#00747b` in Latte. Three is the most that stay apart
for colour-blind readers when lines cross, so a chart shows no fourth. They don't follow Settings' Accent, which could
match another series. Text beside a mark stays in `--fg` and `--fg-2`; the swatch carries the colour.

### Contrast (worst case over `--surface` and `--surface-raised`)

| Pair | Mocha | Latte |
| --- | --- | --- |
| `--fg` | 11.34 | 6.57 |
| `--fg-2` | 9.26 | 5.14 |
| `--fg-3` | 7.37 | 4.50 |
| `--accent` | 8.07 | 4.54 |
| `--accent` on `--surface-sunken` | 9.23 | 4.54 |
| `--fg` on `--surface-high` | 8.69 | 6.04 |
| `--on-primary` on `--primary` | 9.23 | 4.79 |
| `--waiting` / `--working` / `--done` / `--error` | 9.27 / 7.79 / 11.03 / 7.08 | 4.69 / 4.92 / 4.80 / 5.14 |
| each state on its own `-surface` | ≥ 5.32 | ≥ 4.50 |
| `--line-control` (UI, 3:1) | 3.36 | 3.03 |
| `--series-1` / `-2` / `-3` (UI, 3:1) | 8.07 / 9.27 / 11.01 | 4.45 / 4.56 / 4.56 |
| `--focus` (UI, 3:1) | 9.17 | 3.01 |

Latte sits close to the thresholds. Any change to a Latte value is re-checked before it lands. `tests/ui/contrast.test.ts` checks these pairs, and the `--code-*` roles, against `tokens.css` in CI.

## Type

- **UI:** Figtree 400/600/700 (`--font-ui`; OFL, Google Fonts, bundle with `@fontsource`). Open and round, clear at 12px.
- **Mono:** JetBrains Mono 400/600 and 400 italic (`--font-mono`; OFL), or the system's monospace font (`--font-mono-system`) when Settings' Code font is System. Figures, meters, elapsed times, key hints, receipt rows, code, session paths. A command in the chat has no ligatures, so `--` reads as the two hyphens you would type.
- **Fallbacks:** `system-ui, -apple-system, "Segoe UI", sans-serif` and `ui-monospace, SFMono-Regular, Menlo, monospace`.
- **Scale:** ratio 1.125 on 13px, in rem:

| Token | px | Leading | Use |
| --- | --- | --- | --- |
| `--text-xs` | 11 | 1.4 | Key hints, meters, pill labels (the smallest size) |
| `--text-sm` | 12 | 1.4 | Buttons, session names |
| `--text-base` | 13 | 1.5 | Body: cards, pane, Markdown outside the chat |
| `--text-md` | 14.5 | 1.3 | Pane title, dialog title, the user's words in the chat (at 1.5), Claude's (at `--leading-read` 1.6) |
| `--text-lg` | 16.5 | 1.25 | Question text |
| `--text-xl` | 18.5 | 1.2 | Window and handover titles, what Claude is doing now |
| `--text-2xl` | 21 | 1.15 | Empty-state headline, view titles, the result line when the user's side is on top |
| `--text-lead` | 24 | 1.3 | A finished turn's result line, and the question on an empty session's and home's sky |
| `--text-3xl` | 28 | 1.2 | The result line in a chat 960px wide or more |

- **Hierarchy:** weight and colour first, size second. Nothing below weight 400. Small caps labels (`WORKSPACES`) are mono, `--text-xs`, tracking +0.06em.

## Space, size and shape

- **Unit:** 4px × `--density` (1.25 under a coarse pointer; `--density-compact` 0.75 when Settings' Density is Compact, fine pointers only): `--space-half` 2, `-1` 4, `-2` 8, `-3` 12, `-4` 16, `-6` 24, `-8` 32, `-12` 48, `-16` 64.
- **Controls:** `--control-sm` 20px, `--control-md` 28px, `--bar-h` 40px (24/36/48 on touch).
- **Layout:** a **sidebar** of 240px, [resizable](#divider) (Needs you, Pull requests, DevOps, workspaces, More; a split's pane map 38px, `--pane-map`), which [folds](#divider) to a 52px rail of status rings (`--sidebar-rail`), and always is one below 960px. A review's panels are [resizable](#divider) too. Other fixed widths: the overview ruler beside the diffs 12px (`--ruler`), PR preview 420px (`--pr-preview`), the next step beside a comment on your own PR at most 330px (`--yours-side`), docked inspector 256px, home composer 680px, dialogs 560px, the palette 720px (`--palette`), so all its tabs stand on one row, the title bar's ⌘K search 320px (`--search`; under 1200px it gives way to the session's name, down to its icon and key), a list's own search box at most 360px (`--list-search`), usage popover 320px (`--usage`), session menu 320px (`--session-menu`), right-click menu 248px (`--menu`; a submenu sizes to its content), the context meter over the session view 180px (`--context-meter`), the handoff sheet 900px (`--handoff`) with its checks in a 300px column (`--handoff-checks`), the Plan pane beside a session's chat 640px (`--plan-pane`, [resizable](#divider)), a work item's text at most 720px (`--item-text`), the picked item beside its list 400px (`--item-panel`), and 480px (`--item-panel-wide`) from a 2200px window in DevOps and an 1800px one in Pull requests, a view's empty picture 144px wide (`--empty-picture`, 3:2) and the sidebar's 96px (`--empty-picture-sm`), Settings' section list the sidebar's own width, the menu-bar answer panel 400×480. In the chat: the user's side 31%, 168 to 320px (`--chat-mine`), Claude's text at most 680px (`--chat-text`), image thumbnails at most 160×120 (`--thumb-w`, `--thumb-h`), a `! <cmd>` output at most 240px tall (`--output-h`), the message box at most 160px (`--composer-h`), the slash command menu at most 260px (`--menu-h`) before they scroll, and a question option's preview 160px tall (`--preview-h`). An on/off switch is 32×18 (`--switch-w`, `--switch-h`). Settings' Dock icon picks are 48px tiles (`--dock-tile`) with the app icon's own corner (22.5% of its side). Beside the stage a session's chat is at least 280px (`--chat-min`) and the stage at least 300px (`--stage-min`), starting at 46% of the split ([resizable](#divider)). In a surface: the note field is 200px before its buttons wrap under it (`--field-min`), option columns at least 260px (`--option-min`), a code line's number 3ch (`--gutter-number`; a review's file with longer numbers widens it to fit) and its diff sign 1.2ch (`--gutter-sign`), a sparkline's and a chart line's stroke 1.75px (`--sparkline-stroke`), and a chart's plot 160px tall (`--chart-h`) with bars at most 24px wide (`--chart-bar`), 2px apart (`--chart-gap`). A surface narrower than a dialog (560px) stacks its columns.
- **Radii:**
  - `--radius-0` 0: the pane, the stage, the screen strip, the window edge.
  - `--radius-1` 4px: buttons, inputs, key chips, option rows.
  - `--radius-2` 6px: cards, question cards, popovers, dialogs.
  - `--radius-3` 10px: a [tile](#surfaces) in a surface or a [list in groups](#list-in-groups).
  - `--radius-full`: status pills, counts, dots and switches only.
- **Strokes:** an SVG line's `stroke-width` is always a stroke token, in the drawing's own units: `--stroke-1` 1.2 for the setup checklist's marks, the Tour's compass and its groups' marks, `--stroke-2` 1.4 for an icon beside a line of text (a plan, History, Settings, a handoff) and the glyphs in the title bar's traffic lights off macOS, `--stroke-3` 1.5 for an icon in the title bar, sidebar or Home and the lines of the empty and PR pictures, `--stroke-4` 3 for the empty pictures' bars, and `--stroke-icon` 2 for a surface's icons, which are drawn on 24 units, and the folder in a coordinator's strip. The status ring has its own `--ring-stroke` (1.5px) and a sparkline `--sparkline-stroke` (1.75px).
- **Rules:** `--rule` 1px for hairlines. Focus is a 2px `--focus` outline with a 2px offset.
- **Layers:** a z-index is always a layer token, lowest first: `--z-raised` (1) lifts a part over its neighbours in the view, such as a pane divider, the Space leader's panel, a feedback note or the pull request walk over its diffs; `--z-overlay` (2) covers the whole view, such as key hints, the command line's lists and a pane's drop target; `--z-flyout` (5) is the sidebar's workspace slide-out; `--z-drop` (10) is the folder drop frame over the window; and a popover that opens inside a view, such as a surface's token inspector, sits at `--z-popover` (20) over the view's own content.

## The status ring

The one "needs me" mark. It appears at 12px in pills, 14px in session rows and question headers, and 16px in the menu bar. Each state is a different shape, so it reads without colour:

| State | Shape | Colour |
| --- | --- | --- |
| Idle | Hollow ring, 1.5px stroke (`--ring-stroke`) | `--fg-2` |
| Waiting | Filled disc | `--waiting` |
| Working | The Spark, running the working spinner (below) | `--accent` |
| Done | Hollow ring with a tick inside | `--done` |
| Error | Hollow ring with a cross inside, only for a chat turn that ended with one | `--error` |

Errors elsewhere are not a ring: they are `✗` plus text. Waiting never animates, so anything moving can be ignored. A one-shot 200ms fade when a state changes is allowed.

## The Crescent Vane and its spinners

The **Crescent Vane** (a crescent moon cradling a directional northeast vane dart, with a central pivot jewel; [decision 0039](docs/decisions/0039-crescent-vane-and-moonlit-orbit.md)) is MoonVane's app icon, working mark and brand. On a 100 grid: crescent `M37.2 20.4 A34 34 0 1 0 79.6 62.8 A30 30 0 1 1 37.2 20.4 Z`, vane `M86 14 L54 30 L63 37 L70 46 Z`, pivot at (53, 47), r 4.5. Crescent and pivot in `--accent`, vane in `--spark-moon` (Catppuccin sky). In code: `<Spark size spinner label>` in `src/ui/components/Spark.tsx`, styles in `src/ui/spark.css`, durations in `--spin-*`. Where this page says *the Spark*, it means this mark, after its component.

At 16px and below the Crescent Vane is drawn on a 16 grid instead, with a fuller crescent spine, a bolder vane dart and the sub-pixel pivot omitted so the silhouette stays sharp at 12–16px. Crescent `M6.6 3 A5.7 5.7 0 1 0 13 9.4 A4.6 4.6 0 1 1 6.6 3 Z`; vane `M14.2 1.8 L8 5 L9.6 6.4 L11 8 Z`.

| Spinner | Motion | Where |
| --- | --- | --- |
| **Moonlit orbit** (`orbit`) | The Crescent Vane scales to .62 and holds poised at centre; a quarter arc and leading satellite pip in `--spark-moon` turn smoothly around it. `--spin-orbit` (1.8s) cycle. | The working spinner by default: chat "Working" line, session rows, status bar, pills, the starting state, the handoff sheet while Claude writes |
| Turn | The crescent holds steady while the directional vane gently sways on its pivot (`-22° → +16° → -10° → +8° → 0°`). `--spin-turn` (2.8s) cycle. | Working, when picked |
| Twinkle | The Crescent Vane scales to .62 and holds; four cardinal compass ticks light sequentially in opacity waves around it. `--spin-twinkle` (1.6s) cycle. | Working, when picked |
| Arc | The Crescent Vane scales to .58 and holds; a quarter arc in `--accent` turns around it. `--spin-orbit` (1.8s) cycle. | Working, when picked |
| Breathe | Scale .86 → 1 with a slow `-6° → +8°` tilt, `--spin-breathe` (3.2s). | Once at launch and while a session starts |
| Ripple | Two rings in `--spark-moon` leave the mark and fade as the vane catches a single gust. One-shot, `--spin-ripple` (1.2s). | A card just arrived in Needs you |

Settings › Appearance › Working spinner picks Moonlit orbit, Turn, Twinkle, Arc or the still Crescent Vane; every working mark follows it (`spinner="working"`). Rules: transform and opacity only; the fastest cycle is 1.2s; nothing flashes. One spinner per region. `prefers-reduced-motion` shows the still Crescent Vane, which still reads as working: its crescent-and-vane silhouette in `--accent` and `--spark-moon` is a different shape from every other state's ring. The Dock icon never animates.

## Base components

The set `/ds-make` builds first. All sizes come from the scales above.

### Button

- Height `--control-md`, inline padding `--space-3`, `--radius-1`, `--text-sm` weight 600, gap `--space-2` between icon, label and key chip.
- **Primary:** `--primary` fill, `--on-primary` text; hover and active step to `--primary-hover` / `-active`; disabled `--primary-disabled` with `--fg-disabled`. One primary per card or dialog.
- **Secondary:** transparent, 1px `--line-control` edge, `--fg` text; hover fills `--surface-high`. Home's button for where a session runs has a `--pick` edge on `--surface-high` while it says Coordinate.
- **Quiet:** no edge, `--fg-2` text; hover fills `--surface-high`. For toolbars.
- A button with a shortcut shows it as a key chip (`<Kbd>`, mono `--text-xs`, 1px edge in the text colour, `--radius-1`) as its last child. Hidden under a coarse pointer.
- The label stays on one line, since the height is fixed: a choice whose title can run long is an option row (*Question card*), not a button. A row of buttons that doesn't fit wraps to a new line rather than squeezing them.

### Switch

- For a setting that is on or off (Settings' rows, as the boards draw them): `--switch-w` × `--switch-h`, `--radius-full`, a round knob inset `--space-half`.
- **Off:** `--surface-high` track, 1px `--line-control` edge, `--fg-2` knob at the left. **On:** `--pick` track and edge, `--on-primary` knob at the right.
- A native `button` with `role="switch"` and `aria-checked`, named by its row's label; the knob moves without animating. Focus is the usual 2px `--focus` outline.

### Card

- `--surface-raised`, 1px `--line-control` edge, `--radius-2`, inset `--space-3`, vertical gap `--space-3`.
- Header row: mono `--text-xs` label in `--fg-2`, optional ring at its left.
- No shadow, no coloured left border.
- Approval and trust cards in Needs you and the menu-bar panel (the chat frames the same content as
  [what waits on you](#what-waits-on-you)): waiting ring and the question as the label (`Approve Bash?`), the command or
  folder in a mono `--text-sm` box on `--surface` (`--radius-1`, scrolls past `--output-h`), a `--text-sm` `--fg-2`
  note, then the answers right-aligned with the primary (Allow, Trust) last, in Needs you with its ⌘↵
  chip. Deny… swaps the row for a note field, Back and Deny.

### New comments on your pull request

The card in Needs you for several new comments on one pull request of yours (board `NY-comments`): how many and from whom as its title, then a line for each.

- A line has a `--line` rule over it and `--space-1` plus `--space-half` above and below: where the comment is in mono `--text-xs` `--fg-2`, who wrote it in `--text-sm` `--fg-2`, and what in `--text-base`, on one baseline.
- The columns stand `--space-6` apart. The first two are as wide as their longest line, up to 28% and 18% of the card. A long path, name or comment wraps; none is cut.

### Asked in the chat

The quiet group in Needs you (board [*5A*](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp#artboard-P5A)), under the cards and the same caps heading as *Your reviews*, with its count.

- A row has the queue's row edge and `--radius-1`, inset `--space-2` `--space-3`: a `--icon-sm` speech bubble in `--info` (`--stroke-3`), never a ring, since a ring counts. The question in quotes in `--text-md` weight 600, which wraps, and under it `session · asked 11:02 · waits 2h 10m` in `--text-base` `--fg-2`. One a coordinator left to you says `passed on by the coordinator` after the session (board `CO-needs-asked`), with why as its hover text.
- The open row is on `--pick-surface` with a `--pick` edge, and has a primary Answer (`↵`) under its words.

### Quiet, not counted

The last group in Needs you (board `CO-needs-quiet`), under the same caps heading, for what coordinators decided without you.

- A row is the queue's folded row, but nothing on it is `--waiting`: the done ring at 12px, `Decided without you · 2` in the row's caps in `--fg-2`, then `Coordinator · shop-web · the last one at 11:05` in mono `--text-xs` `--fg-2`, which wraps, and a quiet Look at the right. Only Look is a button, so the row has no hover.
- With no card, "Nothing needs you." in `--fg-2` stands over the group in place of the empty scene.

### Question card

A card for an `AskUserQuestion` in Needs you and the menu-bar panel. In the chat the same question stands in the
[band over the message box](#what-waits-on-you).

- Header: 14px waiting ring, then `QUESTION · <session>` in mono `--text-xs` weight 600, `--waiting`.
- Question text: `--text-lg` weight 600, `--fg`.
- Options: rows of radio or checkbox, `--radius-1`, 1px `--line-control` edge, inset `--space-2` `--space-3`; label `--text-base` weight 600, description `--text-sm` `--fg-2`. The chosen row's edge is `--primary`. A recommended option says so in its label.
- A surface's quick-pick choices (Needs you, the menu-bar panel) are the same rows as buttons that pick on a click: the title, wrapping inside its row; `Recommended` under it on the recommended row, in the description's style, with that row's edge `--primary`; the 1–9 key chip at the end of the title's line. Accept recommended stays the card's one primary.
- An option's preview (HTML Claude drew) sits under its text in a sandboxed frame, full width, `--preview-h`
  (160px) tall, 1px `--line-frame` edge, `--radius-0`; clicking it picks the option.
- An `AskUserQuestion` ends its options with an Other field (same edge and inset as a row, `--surface` fill); typed
  text wins over the picks. Several questions go one at a time, the header saying `<header> · 2 of 3`.
- Footer: right-aligned Skip (secondary, in Needs you only) and Answer (primary, `⌘↵` chip).
- Answered: the card collapses to one line with `✓` and the chosen label, `--done`.

### Rows of a coordinator

A coordinator's proposal (board `CO-proposes`) in the turn it was written in, and on its card in Needs you.

- A list between 1px `--line-frame` rules, at most `--chat-text` wide, `--space-4` under the headline. Each row, `--space-3` over and under: a 14px idle ring, `--space-3`, then the session's name in weight 600 and its brief after it, `--text-base`. Under them in mono `--text-xs` `--fg-2`: "owns reports/filters · branch lanes/4211-date-filter", which wraps. The text keeps `--space-3` free at the right.
- In its card, Edit a brief (quiet, `E`) stands at the left of the answers, and Start n sessions (primary, `⌘↵`) last; Needs you puts Open and Skip between them. Editing gives each brief a text box, two lines or more, under its session's name in `--text-sm` weight 600, and the button says Done editing (`Esc`). Why nothing started stands on top in `--error`.

- What a coordinator says about its sessions (board `CO-working`) is the same list in its reply: the session's ring as it is now at 14px, or `•` in `--fg-2` for a line about no open session, then its name as a link and what the line says. A second line of that item is the mono line. A session's link, there or in the text, is `--fg` in weight 600 with a `--line-control` underline, which turns `--fg` on hover. The turn's parts are `--space-4` apart.

### Decided without you

What a coordinator sent its sessions under the user's word (boards `CO-decided`, `CO-taken-back` and `CO-opened-again`), as the last part of the turn that sent it, `--space-4` under its reply.

- The head, "DECIDED WITHOUT YOU · 2": mono `--text-xs` weight 600, caps, `--fg-2`, `--space-4` more over it. Under a turn the user asked for it is "TOLD UNDER YOUR WORD · 1".
- A row per message in the [list of rows](#rows-of-a-coordinator): in place of the ring when, mono `--text-xs` `--fg-2`, then the coordinator's summary in `--text-base` with the mono line `Your word: “a new lockfile is fine”`, or `Standing rule: go on after a restart`, under it, and Take back (quiet) at the right. Only the newest that still stands has the chip, `U`. One that opened a session marked done ends its summary with "That took off its done mark."
- A row that was taken back has its summary struck through in `--fg-2`, and "Taken back 12:12" in place of the button, in the time's type.
- The notice under the list, one per message taken back: `--waiting-surface` with a `--focus-width` `--waiting` edge at the left, `--space-3` `--space-4` inside, at most `--chat-text` wide. "Taken back." in bold, then what the session was told and what it did since, and `--space-2` under that Open #4220 (secondary; `↵` on the one taken back last).
- While the session works on the message, Take back asks in the same notice before the row changes (board `CO-taking-back`): "#4215 is working on this now." in bold, then how long its turn has run and its commits, and in a row `--space-2` apart Stop it now (primary, `↵`), Let it end its turn (secondary, `E`) and Don't take back (quiet, `Esc`). While it stands, `↵` is its alone.
- Archive asks in the same notice, `--space-4` under the turn that runs (board `CO-archive-asks`): Stop and archive (primary, `↵`), Archive when its turn ends (secondary, `E`) and Keep it (quiet, `Esc`). The turn's Stop has no key chip meanwhile. One that goes later says so there (board `CO-archive-later`), with Archive now (secondary, `⌘⌫`) and Don't archive (quiet). Bring home of a cloud session asks in the same notice under the view's buttons (boards `CL-home-working`, `CL-home-asks` and `CL-home-apart`), in place of the caption there, and so does Remove the row (board `CL-remove`).

### Under a coordinator's turn

What MoonVane adds under the newest turn while none runs (boards `CO-working` and `CO-card`), on Claude's side, `--space-4` under its last part.

- The caption, mono `--text-xs` `--fg-2`: "Last woken 08:58, when #4220 ended a turn." A turn that [decided something](#decided-without-you) has none.
- While a card of its sessions waits, a row of buttons in place of the caption, `--space-2` apart: Answer in Needs you (primary, `⌘0`).
- While a session of it has stopped by itself, the same row has Start it again (primary, `R`) and Open #4215 (secondary, `↵`), after Answer in Needs you when a card waits too, which is then the only primary one (board `CO-session-stopped`).
- While a session of it asks in its chat, the row has Reply to #4215 (`↵`) and Make it a rule (secondary, `⇧R`), after Answer in Needs you and before those of a stopped session, whose Open then has no key (board `CO-passes-on`). Only the first button is primary. A caption `--space-4` under the row says what became of the rule: "A draft rule is waiting in Rules." or "Saved as a standing rule. It covers the next time, not this one."
- While the 5-hour window holds a queued session back, a notice comes first, in place of the caption (boards `CO-limit` and `CO-limit-raised`): the box a [taken back decision](#decided-without-you) has, `--waiting-surface` with a `--focus-width` `--waiting` left edge, with **Paused.** and why, and Raise for today (secondary, `⇧L`) under it. Once raised it says **Raised for today.** and has no button. For the day's dollars it is the same box with **Paused.** and no button.
- Once all its sessions are done, nothing waits and commits are left to push, Open Landing (primary, `⌘↵`) stands there instead (board `CO-done`). The turn's state then has the done ring, "Done" and "nothing is pushed".

### A coordinator's strip and overview

A coordinator's view (board `CO-working`): the strip over it, and the overview where a session's [stage](#surfaces) stands.

- The strip is the [plan strip](#plan-strip)'s bar with everything at its left: "WORKS IN" in mono `--text-xs` weight 600 caps, `--fg-2`, `--space-4` in from the bar's padding; a 14px folder in `--fg-2`; the folder's name in weight 600 `--text-base`; then `~/code/shop-web · main · Azure DevOps · 3 worktrees` in mono `--text-xs` `--fg-2`, `--space-2` apart. It stays on one line at every width: the last part is cut with an ellipsis and has the whole text on hover. With more folders (board `CO-two`) each has its own, without the path, which is on hover.
- Add a folder (quiet, `⇧A`) stands after the folders and never narrows. Why one wasn't added stands under the strip in `--text-sm` `--error`.
- The view's tabs, Conversation, Landing, Notes and Rules, are the surfaces' tab list (`src/renderer/surface/TabList.tsx`), 28px high at the strip's right end, in line with the bar's padding.
- The overview is built from the surface parts: a title with what it is under it, then a tile per group, each a card with a list. Hide stage and Maximize stand beside the title and the line under it keeps the full width.
- A row's 28px icon tile holds a 16px status ring. A session whose process ended by itself has the error ring.
- "Sessions running" is a bar with a step for each session that may run at a time (Settings), which stays `--primary` when full: three at work is no finished work.

### A queued session

The chat of a coordinator's session that waits for a free place, over the message box it has no use for yet.

- One turn fills the height: the brief as any message of the coordinator's, on `--surface-high`, with the idle ring and "Queued" under it. Claude's side says what it waits for in `--text-md` `--fg-2`.
- When it couldn't start, the ring is the error ring with "Couldn't start", and Claude's side has the band of a turn that ended with an error, with why and Try again (secondary).

### A coordinator's Rules

The page in place of the conversation and the overview (board `CO-rules`), on `--surface`, scrolling as a whole.

- One centred column as wide as the message box (`--composer`), `--space-6` from the top: "Rules" in `--text-md` weight 600, what it is about in `--text-sm` `--fg-2` `--space-1` under it, then the overview's cards. A card's note stands beside its title in `--text-sm` `--fg-2`.
- A row is a surface list's row: what it says in weight 600, when under it in `--text-sm` `--fg-2`, and a plain badge at the right for how often it was used. Only "taken back" has a colour, the `warn` badge. A standing rule has Remove (quiet) after its badge. In the Limits card the badges are the numbers that hold now, with "today" after one you raised.
- Add a rule (secondary, `A`) stands under the card on its left edge. It opens a last row in the card: a field, Discard (quiet) and Save rule (primary, `↵`), with why a rule can't be saved on a line of its own under them.
- A draft from a session's question (board `CO-rule-draft`) is a row like the rules over it: its title is a field without an edge that grows with its text, on `--surface-sunken` under the pointer, and under it "draft, from #4215's question at 12:40" in `--text-sm` `--fg-2`. Discard (quiet) and Save rule (primary) have no key chip. The page opens with the row in focus, and its ring `--space-2` outside the words.
- With several folders, Rules, Notes and Landing repeat their repository's cards and buttons per folder, `--space-3` apart, with its name in the card's title ("Standing rules for shop-api", "Order for shop-api"). Only the buttons of the folder you were in last show their key.

### A coordinator's Notes

The page behind the Notes tab (board `CO-notes`), laid out as [its Rules](#a-coordinators-rules).

- A note is a row with its words in weight 600, `from #4220 · 11:05` in `--text-sm` `--fg-2` under them and Remove (quiet) at the right. All of the row but Remove is the button that edits it, with a surface row's hover and focus.
- Edit (`E`) and New note (`N`), both secondary, stand under the card `--space-2` apart. The row they open has the fields under each other, the note's as tall as its text, then Discard (quiet) and Save note (primary, `↵`).

### A coordinator's Landing

The page in place of the conversation and the overview (board `CO-landing`), laid out as [Rules](#a-coordinators-rules).

- One card, "Order", with a surface list's row per session, all of it a button. The 28px icon tile holds its number, mono `--text-sm` weight 600 `--fg-2`. Beside it the name in weight 600 over why it stands there in `--text-sm` `--fg-2`.
- Badges at the row's right: `ready`, `pushed` and `pull request open` in `ok`, `not done`, `not committed` and `couldn't be read` in `warn`, `stopped`, `would conflict with 2`, `no branch`, `not its branch`, `no worktree`, `not pushed` and `no pull request` in `danger`, `nothing to push`, `pushing` and `opening pull request` plain. A row has two when both hold.
- A row whose work isn't committed has Commit (secondary) at its right in place of `ready`, after any badge, with the chip `C` on the one the key acts on (board `CO-uncommitted`). One built on it has `waits for 2` in `warn`.
- Under a row whose push or pull request failed, the surfaces' failure block (`Problem`) with the words of git or Azure DevOps, each of its lines on one of its own.
- The picked row, the one focused or moved last, has its tile on `--pick-surface` and its number in `--fg`. A click on a number picks its row.
- Under the card, on its left edge: what the button will do or has done, as the page's text; Push in this order or Push the 2 ready (primary, `⌘↵`), Move down (`J`) and Move up (`K`), both secondary, `--space-2` apart; and a line in `--text-sm` `--fg-2` under them.

### A view that couldn't be shown

In place of a view that failed to draw (boards `F-Failed` and `F-Failed-open`, `src/renderer/ErrorBoundary.tsx`): the main window's pages, a session, Settings or the menu-bar panel.

- An [empty state](#empty-state) in the middle of the view's place, on `--surface`, inset `--space-6` at the sides; it scrolls where it doesn't fit.
- The picture is the scene *failed*, the title "History couldn't be shown" in `--text-lg` weight 600, then a line on what still works and Show it again (secondary).
- *What went wrong*, a ▸ and words in `--text-sm` `--fg-2`, opens under itself: the error's own text in mono `--text-sm` `--fg`, and where the log has it in `--text-sm` `--fg-2`.

### Error banner

What failed outside any one view, across the window under the title bar (boards `Not-back` and `Not-back-all`, `src/renderer/window/ErrorBanner.tsx`).

- `--error-surface` over a `--rule` `--line` hairline, inset `--space-2` `--space-4`, `--text-sm`: a ✗ in `--error`, the title in weight 600, then its lines in `--fg`, and Dismiss (quiet) at the right.
- Many that failed at once are a line per reason with the first three names and how many more. Show all (quiet, before Dismiss) lists each on a line of its own, at most 33% of the window's height, which scrolls; what holds for all of them stays under the list.

### The Tour's marks

In the Tour's list (board `TR-marks`, `src/renderer/tour/TourView.tsx`).

- A `--dot` wide mark stands before each feature's name, `--space-2` from it: filled `--accent` for one you haven't tried,
  a `--rule` ring in `--fg-3` for one you have, and only its room where nothing tells.
- NEW is a chip at the row's end, as the example's EXAMPLE is, in `--info` on `--info-surface`.
- All, Not tried and New are a [segmented control](#settings-row) over the list, as wide as it.

### The Tour's example

The app on made-up data, on a feature's page in the Tour (board `TR-play`, `src/renderer/tour/Example.tsx`).

- A `--rule` dashed `--line-frame` edge, `--radius-1`, around all of it, and the same dashed line under its bar.
- The bar, `--text-xs` `--fg-2`, inset `--space-1` `--space-2`: `EXAMPLE` in mono small caps, weight 600, `--waiting` on `--waiting-surface`, `--radius-1`, then the sentence, and at the right how it stands (*Playing*, *Paused*, *Played*, *Yours to try*) in `--accent`, weight 600.
- The frame takes the page's rest. When it can't start, the empty state of [a view that couldn't be shown](#a-view-that-couldnt-be-shown) stands in its place.
- The line under it when the feature plays: a solid `--rule` `--line` edge at its top, `--surface-raised`, inset `--space-2` `--space-3`, `--space-3` between its parts. *3 of 3* in mono `--text-xs` `--fg-2`, the step's sentence in `--text-sm`, a tick per step (`--space-4` by `--space-half`, `--accent` up to the one shown and `--line-control` after it), then a quiet **Back** (←) and a secondary **Next** (→). Back is disabled on the first step and Next at the end of the last. The head then has a primary **Play again** (↵) before the button to the place.
- What plays it (boards `TR-pointer` and `TR-paused`, `src/renderer/example/pointer.ts`) stands over everything in the frame and takes no mouse. An arrow of `--pointer` (34px), `--pointer-fill` with a `--stroke-3` `--pointer-edge` in both themes. It glides 900ms from place to place in a slight bow, stands for 350ms, and presses: it dips to 82%, and a `--space-12` ring, `--stroke-4` `--accent`, spreads from its tip and fades in 420ms. The keys stand in the middle, 28% from the foot: caps `--space-16` tall and at least as wide, `--surface-raised`, a `--focus-width` `--accent` edge, `--radius-3`, mono `--text-3xl` weight 600, on a `--space-1` `--accent` base that they go down into. They fade in and out in 180ms. With reduced motion it is in each place at once and nothing fades.
- A press on it puts `--scrim` over the frame, and in its middle a `--surface-raised` box, `--line-pop` edge, `--radius-3`, inset `--space-4`: *Paused* in `--text-md` 600 over a primary **Go on** and a secondary **Try it yourself**.

### Status pill

- Height 20px, `--radius-full`, padding 0 `--space-2` 0 `--space-1`, gap `--space-1`, mono `--text-xs` weight 600.
- `--<state>-surface` fill, `--<state>` text and a 12px ring of that state at the left. Error: `✗` instead of the ring.
- Labels: `waiting`, `working`, `done`, `✗ stopped`. The pill never holds more than a word and a count (`waiting 2`), except the stage's working pills, which say what runs (`Updating…`, `Running <action>…`).

### Plan strip

- Over the session view, across the chat and the pane: `--space-12` tall, inline padding `--space-4`, gap
  `--space-3`, a `--rule` `--line` hairline below. The context meter sits at its right end; without a plan it is
  all the strip shows.
- The meter is `--context-meter` wide, mono `--text-xs`: "Context" in `--fg-2`, the figure (`612k · 61%`, the percent
  rounded as the status bar's `ctx`) in `--fg` weight 600, and under them a `--space-1` bar in `--accent` on `--line`
  with a `--space-half` `--fg-3` tick where Claude Code compacts on its own. `role="meter"`, its text the tokens, the
  percent and where it compacts. In a plan session at or past Settings' Suggest a handoff at (60% by default), the bar
  is `--waiting` (peach, as what needs you) instead of `--accent`, and its text says it's a good time to hand off.
- In a session that runs a plan's phase, the strip starts with where the session is (board `I-Plan`,
  [decision 0080](docs/decisions/0080-the-strip-says-where-the-pane-lists.md)), one button that shows or hides the Plan
  pane: `--space-8` tall, `--radius-1`, inline padding `--space-2`, gap `--space-2`, on `--surface-high` while hovered or
  while the pane shows. In it, a 14px link icon, the plan's name (its file when it has no title) in `--text-sm` weight 600
  `--fg`, a 14px status ring per phase (done or idle), and `Phase 2/5 · Payment service` in `--text-sm` `--fg-2`. This
  session's ring stands in a `--rule` `--pick` circle on `--pick-surface`. A strip
  under 800px and a plan of more than 12 phases have no rings, and what doesn't fit of the two texts is cut. A plan file that can't be read says why in `--error` `--text-xs` after
  the button, and the rest stays as last read.
- The **Plan pane** lists the phases: `--plan-pane` wide, beside the chat, a `--rule` `--line` hairline on its left. Its
  header is `--space-8` tall with inline padding `--space-4`: "Plan" `--text-sm` weight 600, `2 of 5 done` in mono
  `--text-xs` `--fg-2`, and at the right the stage's own actions, quiet: Hide plan, then Maximize with a 14px icon.
  Maximized, the pane covers the session's chat and stage, its file and rows stay `--plan-pane` wide in the middle, and the
  button is Restore with an `Esc` chip. Under the header, the plan file in mono `--text-xs` `--fg-2`, whole, on more lines
  if it needs them.
- The phases are rows in a `--line` box with `--radius-2`, padding `--space-2` `--space-3`, each with the same two lines: a
  14px status ring (done or idle), the number in mono `--fg-2` and the name `--text-base` weight 600; then in mono
  `--text-xs` `--fg-2` how it stands (Done, Under way, Handed off, Next or Not started) and the tokens its session holds or
  used (`Done · 612k tokens`). A phase that wrote a handoff ends its second line with a link to it, "Handoff 1 → 2" in
  `--accent` `--text-xs` weight 600, a button with no box that underlines on hover. This session's row is on
  `--pick-surface`.

### Phase done card

- When the plan file ticks this session's phase (board *CT-state-phase*), it stands in the chat's
  [band over the message box](#what-waits-on-you), on `--done-surface` with a 2px `--done` rule on top. A card that
  waits on you goes first, since it stops Claude. Its head: a 14px done ring, "Phase N · name is done" in
  `--text-sm` weight 600, and "checked by MoonVane" in mono `--text-xs` `--fg-2` at the right.
- MoonVane's checks as `--text-base` lines, each led by ✓ in `--done`, or ✗ in `--error`: the plan file ticks the
  phase, the last test run (✓ in `--fg-2` when its output doesn't say how it went, as on a done row), nothing left
  uncommitted (with the open pull request on the same line), and the pull request on its own line when it isn't open. A check that couldn't run has no line.
- A `--text-sm` `--fg-2` note on the tokens the session holds, then a primary **Write the handoff** with its ⌘↵ chip,
  a secondary **Keep going here** and a quiet **Compact instead**, from the left.

- When every phase of the plan is done (board *CT-state-plan-done*), the card is the plan's: "Checkout rewrite is done" in
  its head, the plan file "ticks every phase" in its first check, and no note on tokens. Its buttons are a primary
  **Review the changes** with the ⌘↵ chip and a secondary **Close**.

### Link and move card

- When the pull request of a session that started from a work item opens or is merged (boards *follow-opened* and
  *follow-merged*), it stands in the chat's [band over the message box](#what-waits-on-you), on `--waiting-surface`, after
  what waits on you and Phase done. Its head: the waiting ring, "Azure DevOps" and how long it has waited. Then the
  question in the band's title type.
- A line for each change between `--line-control` rules: a 16px checkbox in `--primary`, what changes in `--text-base` with
  the numbers as underlined links, and at the right from what to what, the new value weight 600 and "to" in `--fg-2`. Hours
  are ticked only together with their move. A sent line has ✓ in `--done` for its checkbox; one that didn't go out says
  why under it, with a 14px error ring.
- The foot: a `--fg-2` note on what stays or that this is all that is sent, quiet **Not now** with Esc and primary **Send
  n changes** with ⌘↵. Both keys act only while the focus is in the card. After a try they are **Close** and **Try again**.

### Tokens by phase

- History's plan preview (board I · *4*): a row per phase in one grid, so the bars line up: the phase's name in `--text-sm`, a `--space-2` bar in `--accent` on `--line` (`--radius-full`), filled against the fullest phase, and the tokens in mono `--text-xs`, or "unknown". The plan's header row starts with the plan strip's 14px link icon in `--fg-2`; its phases sit under it, indented `--space-6`, each followed by its handoff's row with the same link icon. A handoff's preview lists each section's items one to a line, indented `--space-4`, under the caps heads.

### Settings row

- Label in `--text-base` weight 600 over its note in `--text-sm` `--fg-2`, the control at the right. A row kept in Claude Code's own file (Settings › Sessions' Model and Permission mode) has a `~/.claude` chip after its label: mono `--text-xs` `--fg-3`, a `--rule` `--line-control` border, `--radius-1`, inline padding `--space-1`, `--space-2` from the label.

### Session row

- Three lines in the 240px sidebar: 14px ring, session name `--text-sm` weight 600, then status and age in mono `--text-xs` `--fg-2` (`Question · 2m`), then the project path in mono `--text-xs` `--fg-3` (`--fg-2` when selected). `⌘1`–`⌘9` at the right.
- What isn't committed or pushed ends the path line, at the right (board [*Small counts*](https://claude.ai/artifact/Fe6tLuWVUjcX5hNhB3xhnx)): a pencil and the number of files, then an arrow up and the number of commits, in the line's own size in `--fg`, icons 1em with `--stroke-2` lines, `--space-half` before each number and `--space-2` between the two. Hovering one says it in words. A 0 isn't drawn, `?` after the pencil means git couldn't be read, and a long path is cut before they are. The ring stays as it is: this waits on nobody.
- A done session whose work MoonVane could check says how, in place of the age (board [*2A*](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp#artboard-P2A)): a tick or a cross, 1em with `--stroke-2` lines and `--space-1` before the words, which wrap beside it, then `Done · tests ran after the last edit, 212 passed` in `--done`, `Done · no test run since the last edit` in `--waiting` or `Done · the last test run failed` in `--error`. A run whose output doesn't say how it went keeps the tick and stays `--fg-2`: `Done · tests ran after the last edit`. The line wraps rather than being cut. On a hovered or selected row the words are `--fg-2`, since `--done` and `--waiting` fall under 4.5:1 on Latte's `--surface-high`, and the mark keeps its colour.
- What changed since you looked is a line of its own between the status and the path (board [*3C*](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp#artboard-P3C)): `+182 −20 since you looked · 4 turns` in `--text-xs` `--fg-2`, the words in the UI font so the line fits, the counts in mono, `+` in `--done` and `−` in `--error` as a diff's are. It wraps rather than being cut. On a hovered or selected row the counts are `--fg-2` too. The row of the shown session, alone in its workspace, has a secondary button under its lines, **Diff since I looked** with its `D` key chip, in the words' column, `--space-2` above the row's rule and on the row's `--surface-high`; the rail of a narrow window leaves it out.
- Selected: `--surface-high` fill. Rows are separated by a `--line` hairline.
- A plan's row (one for all its phases) starts its name with the plan strip's 14px link icon in `--fg-2`, `--space-1` before the name, and its status line with the phase: `Phase 2/5 · Done · 1m`.
- A review session's row starts its name with a 14px pull request icon in `--fg-2`, `--space-1` before the name. Its status line has no age and wraps to a second line rather than being cut: `Reviewing · 12 of 40 files · 3 drafts`. The third line is `repository @ branch`.

### Head and keys of DevOps

- One row over every tab of DevOps (boards *my-work*, *sprint*, *threads* and *all-items* of the [DevOps mockups](https://claude.ai/artifact/WgXd2CiYwLHHCsYAwRtj6G), `src/renderer/devops/DevOpsView.tsx`), `--bar-h` plus `--space-1` high with a `--rule` `--line` edge below and `--space-4` at the sides. The team's name is a quiet [button](#button) in `--text-md` weight 700 with a 14px chevron, set `--space-2` to the left so its text lines up with the page. Then the tabs, as high as the row: `--text-sm` weight 600 `--fg-2`, the one that shows in `--fg` over a `--accent` rule two `--rule` thick, and the chip of ⇥ after them.
- At the right: when it was read in mono `--text-xs` `--fg-2`, secondary Stand-up on *My work*, and quiet *Azure DevOps ↗*. Under 880px of the view's own width the row leaves out when it was read; a team's name that is too long ends in an ellipsis, and nothing else in the row gives way.
- The foot under the view, over a `--rule` `--line` edge: at most five keys for where you are, each its chips and then what it does in mono `--text-xs` `--fg-2`, `--space-4` apart, and `?` all keys at the right end. It is one line high. A key that has no room wraps out of sight whole, never cut.

### Panel of the picked item

- Beside a list of DevOps, at its right edge (boards *my-work*, *sprint*, *sprint-board* and *all-items* of the [DevOps mockups](https://claude.ai/artifact/WgXd2CiYwLHHCsYAwRtj6G), `src/renderer/devops/ItemPanel.tsx`): `--item-panel` wide, `--item-panel-wide` from 2200px, as tall as the tab, on `--surface-raised` with a `--rule` `--line` edge at its left and `--space-4` inside. It stays while the list scrolls and scrolls by itself. Text is `--text-sm`; its parts are `--space-3` apart.
- From the top: the item's 14px type icon or [state ring](#work-item-page), then number, type and state in mono `--text-xs` `--fg-2`, and quiet Open with ↵ at the right. The whole title in `--text-xl` weight 700 on as many lines as it takes. Who has it in `--fg-2`: picture, name, sprint, and how many tasks are done. Primary *Start with Claude* and secondary Move, each with its key.
- Then the comment that waits for you, as on the [work item page](#work-item-page), on `--waiting-surface`. Sections follow under caps headings (`--text-xs` mono `--fg-2`): the tasks by state, the team's own word and a count over each (*To do, 2*), what is to start first, each task with its ring, its whole title and the person's picture at the right, and the finished ones as one line with a 14px chevron in `--fg-2` (*2 done*) that opens them under *Done, 2*; *Description* as one block; *From #n* for a task, with its item's title as a link and what that has to make true.
- The list's page gives the panel its room; no list keeps its own panel. A row without an item keeps that room, with one line in `--fg-2` saying why. Where the view is under 1040px wide there is none.

### Band over an earlier read

- Between a view's tabs and its content when what it shows is from an earlier read (boards *offline*, *error* and *expired* of the [DevOps mockups](https://claude.ai/artifact/WgXd2CiYwLHHCsYAwRtj6G), `src/renderer/devops/WorkBand.tsx`). One line across the view, `--space-2` `--space-6` inside (`--space-4` at the sides under 960px), with a `--rule` `--line` edge below: a 14px icon, what happened in weight 600 `--fg`, when it was read in `--fg-2`, both `--text-sm`, then one button.
- Offline is nobody's fault: `--surface-high` and the no-network icon. An error, with the reason Azure DevOps gave, and a sign-in that has run out are on `--error-surface` with the error ring. The button is secondary (Try again), and primary only for Sign in, since nothing else helps. A sign-in kept by the Azure CLI has Try again too, after its own words on running `az login`. Organizations the last read left out are named in the same line.
- A next try is a time ("Next try at 09:13"), never a countdown: waiting doesn't animate.

### Work item page

- A work item's own page (boards *item*, *item-bug*, *item-task* and *item-thin* of the [DevOps mockups](https://claude.ai/artifact/WgXd2CiYwLHHCsYAwRtj6G), `src/renderer/devops/item/`). A 48px head: back with its key, then the number, type and state in mono `--text-xs` `--fg-2`, cut where a narrow head ends, and at the right the state's menu and the way to Azure DevOps. Under it the text, and the facts in a [resizable](#divider) rail on `--surface-raised`. The text starts with the whole title in `--text-lead` weight 700, wrapping, with a quiet Edit after it, and under it who has it: the picture and the name in `--text-sm` `--fg-2`, or Nobody has it. The title scrolls with the text, and stays first when the rail folds over it.
- The people `@` lists in a comment on a work item (board *item-mention*, `src/renderer/devops/item/Mention.tsx`): a popover at the caret, under it or over it where there is no room, `--menu` wide and `--menu-h` tall before it scrolls, `--surface-raised`, 1px `--line-pop`, `--radius-2`, inset `--space-1`. A row is the picture and the name in `--text-sm`, the letters that match marked, a long name cut with an ellipsis; the highlighted row is marked as in every [list the keys move through](#dialog). When the team can't be read, a `--text-sm` `--fg-2` line under the field says so.
- The items `#` lists there and the pull requests `!` lists (board *item-link*) are the same popover, twice `--menu` wide. A row is the type's icon in `--fg-2` (a pull request's own for `!`), the number in mono `--text-xs` `--fg-2`, and the title in `--text-sm`, cut with an ellipsis, with the letters that match marked. On the sheet, *Links* has a line for each: the number in weight 600 and its title, or why it stays text.
- A section is a caps heading (as a group's in *List in groups*), then its text at `--text-md`, or rows on a `--surface-raised` `--radius-3` tile. In the text's column a section starts at a `--line` rule, `--space-4` over it and under it, with its heading at the left edge, two `--space-16` wide, and what it holds beside that; under 920px the heading stands over it. Where it stands is one sentence in `--text-md` weight 600. The description's first row says who wrote it in `--text-sm` `--fg-2`, then Edit.
- **A long description** (boards *item-folded*, *item-unfolded*, `src/renderer/devops/item/Folded.tsx`): under what stands before its first heading, a line for each heading between `--line` rules, as wide as the text and `--space-8` high: the list's chevron, the heading in `--text-md` weight 600, how much is under it in mono `--text-xs` `--fg-2`, then its first words in `--text-sm` `--fg-2`, cut to the line. Open, the chevron points down, the words go and the part stands under the line, in from the left by the chevron and its gap. A long text without headings is cut after eight lines, with quiet Show all under it. Your own open tasks are filled `--pick-surface`. Your picture without a photo is `--accent`, everyone else's `--fg-2`.
- From 1800px of its own width the tasks and the discussion stand beside the text. Under 920px the rail folds behind Details (D). In a window from 2000px, *My work* halves: the list, then the picked item with Open (↵) in its head.
- **Threads** (board *threads*, `src/renderer/devops/threads/`): list and discussion side by side, half each. Over the list stands its sentence, as over My work: `--text-md` weight 600, and since when in `--fg-2`. A row is two lines: the title in `--text-base` weight 600, cut to one line, with its age and the number of messages in mono at the right, then the last words in `--text-sm` `--fg-2`, cut to one line (board *threads-long*). The picked row is outlined, not filled. The discussion is the [panel of the picked item](#panel-of-the-picked-item), wider, on `--surface-raised` with the panel's head: the type's icon, number, type and state in mono `--text-xs` `--fg-2`, quiet Open with ↵ at the right, then the whole title in `--text-xl` weight 700, and in `--text-sm` `--fg-2` where the discussion stands when no comment in it waits for you. A comment is the picture, the name with its day in mono, then the text at `--text-md`; the one that waits for you fills a `--radius-3` box with `--waiting-surface`.
- **Reply**: the last row of the discussion's tile, a field on `--surface` with a 1px `--line-control` edge and `--radius-1`, which grows with its text, and its key after it while it is empty. Primary Post to #id comes under it, at the right, with the first letter; in *Threads* the field is the last row of the discussion, two lines high from the start, and Post is always there (board *threads-sent*). Where you may only read, its edge is `--line` and its words `--fg-disabled`, and a strip on `--surface-high` under the head says why (board *read-only*): an idle ring, the sentence with its first part in weight 600, and secondary See what is missing when a token is why.
- **Claude's draft of a reply** (boards *threads*, *threads-edit*): in place of the field, a `--radius-3` box on `--pick-surface`, joined to the bottom of the comment that waits. The Spark and what the draft goes by in `--text-sm` `--fg-2`, the text at `--text-base`, then in one row primary Post to #id, secondary Edit and, on one that waits for you, quiet Not now, which leaves the comment's own box. Edited, the text is in the field, and under it stands that the item gets exactly this text.
- **A long discussion** (board *threads-long*, `src/renderer/devops/threads/Earlier.tsx`): its first comments fold to a row between two `--line` rules, quiet Show n earlier messages (P) and, at the right in mono, since when. Under it a `--radius-3` box on `--surface-high`, a step up from the panel, has them in short: the Spark and what it is in `--text-sm` `--fg-2`, then the text as a comment's.
- **Send sheet** (board *item-send*, `src/renderer/devops/item/Reply.tsx`): a [dialog](#dialog) inset `--space-4`, with all that is sent as rows, `--space-3` apart: the name in `--fg-2`, `--space-16` wide, then the value. People it names are `--accent` weight 600. An answer that isn't yes comes in `--error` under the rows. The foot, over a `--line` rule, says "This is everything that is sent, as you.", then secondary Cancel and primary Send. A move's (boards *item-send*, *item-refused*, `Move.tsx`) strikes the old value through in `--fg-2` before the new one at weight 600; its fields are the sheet's own ground with a `--rule` `--line-control` edge and `--radius-1`. What stays as it is, and a refusal with the error ring and its reason, stand on `--error-surface`, `--radius-2`, inset `--space-3`. An edited text's (`Edit.tsx`) has the old one in `--fg-2`, then the new.
- **Text editor** (board *item-edit*, `src/renderer/devops/item/Edit.tsx`): a field in the text's place, as wide as the text and in its size, on `--surface` with a `--rule` `--line-control` edge and `--radius-1`, at least five lines high and as high as what is in it. Under it, `--space-2` down: primary Save, secondary Cancel, then who sees it in `--text-sm` `--fg-2`. What starts it is a quiet Edit right after the text's label. When the text changed meanwhile (board *item-conflict*, `Conflict.tsx`), a card on `--error-surface`, `--radius-3`, comes on top of the page: the error ring and what changed, then both versions side by side on `--surface-raised`, `--radius-2`, under a small caps label, each cut to the words around the change with that at weight 600, then primary Keep theirs and two secondary ones.
- **State ring** (`src/renderer/devops/StateRing.tsx`), 14px: what a state means, whatever a team calls it, each with its own shape. Not started is empty in `--fg-2`, in progress half and resolved three quarters filled in `--working`, done a check in `--done`, and one Azure DevOps doesn't list is dashed.

### Workspace row

- A session whose work would conflict with another's says so on a line of its own, the row's last (board [*1A*](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp#artboard-Main)): a warning triangle, 1em with `--stroke-2` lines and `--space-1` before the words, then `Would conflict with Needs you groups · needs-you.ts`, or `Would conflict with main since PR 214 · README.md` for the branch it lands on, in the UI font, `--text-xs`, `--waiting`. The words wrap beside the mark. On a hovered or selected row the words are `--fg-2`, as a check's are, and the mark keeps its colour. Under a row of its own the line is a button without a frame, `--space-1` under the row's words and on the row's ground; its words are underlined under the pointer, and it takes the focus ring. In a workspace's slide-out the line is words in the member's row, and on the rail, which has no room under a row, the row holds the words for a screen reader.
- While a row counts changes since you looked, the head of `WORKSPACES` says `4 MOVED SINCE 09:53` in the heading's own small caps and `--fg-2` (board [*3C*](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp#artboard-P3C)): under the heading, across the sidebar. The rail leaves it out with the heading.
- The sidebar's `WORKSPACES` (board *Workspace · A* on the [WORKSPACE canvas](https://claude.ai/artifact/KxiXB4WQz1Cdm9H5TFCgGX), [decision 0026](docs/decisions/0026-workspaces.md)). A workspace with one session is a session row. Rows keep the order the user arranged, unless they sort by recent activity: a `--icon-sm` icon button right of the heading, `--space-1` of padding and `--radius-1`, `--fg-2`, `--fg` under the pointer and `--accent` while the list isn't in their order. It opens a [menu](#menu) with Your order and Recent activity, a tick after the one picked. The rail leaves it out with the heading. Pinned rows stand first, then those that wait for you, with nothing between the groups; a pinned row's name starts with a 14px pin, drawn as a plan's link icon is.
- New session is a + and its key chip at the right of the `WORKSPACES` heading (board `SM-foot`), `--control-md` tall as an entry is, `--space-3` from the edge. In a sidebar under 220px it has `--space-1` around it and before its edge, since Ctrl N is wider than ⌘N.
- More is three dots at the end of the usage line, `--control-md` by `--control-sm`, filled with `--surface-high` while its [menu](#menu) is open (board `SM-menu`) and while History shows. Its rows have the entry's 14px icon before the name, `--space-2` between them, and a rule before Fold sidebar. On the rail (board `SM-rail`) the + is the last entry over the list, and More stands over the two figures.
- With several sessions the three lines are the focused session's name, then `+n` and a tag in mono `--fg-2` (`group · 2`, `3 panes`), then a summary in mono `--text-xs` `--fg-2` (`1 waits · 2 working`, else `Idle`), then the focused session's path.
- A group (one pane, several tabs) leads with two stacked 14px rings: an idle ring behind, the most urgent session's ring in front, and a chevron under the key chip that turns 90° while its members show.
- A split leads with its pane map (`--pane-map`, 38px square): a box per pane at its share of the layout, `--radius-1`, `--surface-raised` with a `--line-frame` border (`--accent` for the focused pane), the shown session's 12px ring in the middle.
- Hovering a row with several sessions, or reaching it with the keyboard, slides its members out to the right (upwards from a row low in the list); a click alone leaves them with the pointer: a `--sidebar`-wide panel on `--surface-raised` with a `--line-pop` border and `--radius-2`, a caps header with an `l` chip (`→` with Vim keys off), a session row per member (`--radius-1`, no hairline), and a foot of key chips (`↵` open, `h` or `←` back) in `--text-xs` `--fg-3`. It slides in over `--motion-state`; under reduced motion it just appears. On the rail a group or split keeps its rings or map, and the whole row is one button.
- A coordinator's row (boards `CO-working` and `CO-session`) is a session row with its sessions' rows under it, always, and no slide-out or chevron. Theirs are session rows too, indented by `--ring-md` and `--space-2` so the ring stands in the words' column of the row above; the rule and the selected fill still go across the sidebar. Only the coordinator's has a key chip. Its status line is words and no age, on one line that is cut (`3 sessions · 2 working · 1 done`, `1 stopped · 2 done` with the error ring, or `Stopped · 3 sessions keep running` with it once the coordinator itself has stopped). A session's whose tests passed is `Done · tests ran, 318 passed` in `--fg-2` with no tick, since the ring has one; a failed or missing run reads as on any row. On the rail nothing is indented, and the rule between the group's rows goes. The session a cloud session was brought home to stands under its row the same way (board `CL-home`), with its own key chip and no rule between the two; on the rail the two have the group's line down their left.
- On the sidebar's rail (boards `SR-rail-*`) a row is its ring, stacked rings or pane map, centred, with a word of the session's name `--space-half` under it: `--text-xs` weight 600 in the UI font, `--fg-2`, `--fg` on a hovered or selected row, cut with an ellipsis where it doesn't fit. A `--space-half` `--line-frame` line down the left joins a coordinator and its sessions, with no rule between them. How many wait stands `--space-3` right of the middle of Needs you's ring, in mono `--text-xs` weight 600 `--waiting`, and `--fg` on a hovered or selected entry; none at 0. The list draws no scrollbar there.
- Pointing at a row or an entry on the rail, or reaching it with the keyboard, shows what the full sidebar says of it in a card `--space-2` to its right (upwards from a row low in the list): `--sidebar` wide on `--surface-raised` with a `--line-pop` border and `--radius-2`, padding `--space-2` by `--space-3`, the name in `--text-sm` weight 600 with the key chip at the right, then the row's other lines. Needs you says how many wait there in words (`2 wait`). It comes in as a slide-out does, belongs to its button, and is gone while the button is pressed and while a right-click menu is open. A group or split keeps its slide-out, where the member its row opens has the row's key chip. "Drop here for its own row" is `--text-xs` there, `--space-1` from the edges.
- Dragging (WS4): a plain row and each slide-out member drag (a grab cursor; a member ends in a 14px six-dot grip in `--fg-3`, and the slide-out's foot starts with "Drag onto a pane to place it"). A row a session is dragged over has a `--focus-width` `--pick` outline inside its edge. Under the rows, while a drag is on, "Drop here for its own row": `--text-sm` `--fg-2`, centred, padding `--space-3`, margin `--space-2`, a `--rule` dashed `--line-frame` edge (`--pick` while a session is over it), `--radius-2`.

### Divider

- One component (`src/ui/components/Divider.tsx`, [decision 0065](docs/decisions/0065-panels-you-can-resize.md)) beside everything you can resize (canvas [*Resizable panels*](https://claude.ai/artifact/NERtbnAK34goTPPny4CBcn)).
- `--space-2` wide to grab, centred on the panel's own hairline, which is all that shows at rest. A `--focus-width` by `--space-12` bar in `--accent`, `--radius-full`, shows halfway along it on hover, focus and while it is dragged, and focus adds the focus outline inside it. The pointer is `col-resize` or `row-resize`.
- Drag it, or focus it and press the arrow keys along it: 16px a press for a width in pixels, a twentieth for a share. A double-click puts the panel back at its usual size. The size is kept for the next launch.
- What the panel stands beside keeps a least width, which lowers the panel's largest size in a narrow window. Where panels stack there is no divider.
- The sidebar's goes on past its smallest size: more than halfway to the rail it snaps there, and an arrow key takes the whole way in one press ([decision 0081](docs/decisions/0081-the-rail-at-any-width.md)). The rail keeps the divider. The sidebar changes width at once, with no motion.

The sizes, in pixels:

| Panel | Usual | Smallest | Largest | Kept beside it |
| --- | --- | --- | --- | --- |
| Sidebar | 240 | 200 | 400 | The view, 720 |
| A session's stage | 46% of the session | 28%, at least 300 | 75% | The chat, 280 |
| A stage's surface over the pinned dock | 50% of the stage's height | 15% | 85% | |
| Plan pane | 640, at most 55% | 420 | What the chat leaves | The chat, 280; a workspace split in panes, 45% |
| Review's file list and walkthrough | 300 | 220 | 480 | The diffs with their ruler, 600 |
| Review's context rail | 256 | 220 | 480 | The diffs with their ruler, 600 |
| Threads and Pushes lists | 364 | 340 | 560 | The open thread or push, 600 |
| Rail on a PR's Overview | 300 | 240 | 480 | The overview, 600 |
| Reviewers beside your own PR | 363 | 220 | 480 | The comments or files, 600 |
| History's list | Three fifths of the view | 400 | All but the preview's 400 | The preview, 400 |
| A work item's details | 300 | 240 | 480 | |

Where a review's file list and context rail don't both fit, the rail gives way first, then the list, each down to its
smallest. In less room than that the diffs give way.

Lists that share a view with what is picked in them, in percent of that view, where an arrow key moves the divider 5%:

| List | Usual | Smallest | Largest |
| --- | --- | --- | --- |
| DevOps's Threads | 50 | 30 | 65 |
| My work beside an item, from 2000px | 5 of 11 parts | 30 | 70 |
| Pull requests beside the picked one, from 2000px | 58.5 | 40 | 65 |

### Workspace panes

- The window's stage for a workspace with more than one session (board *Workspace · A*): each pane at its share of the stage, `--space-1` from its neighbours and the stage's edge, on `--surface`. A workspace with one session shows its view alone, as the session board draws it.
- A pane: a `--rule` `--line` frame (`--accent` round the shown session's pane while the workspace has more than one pane), `--radius-0`, its session's view inside.
- Its tab strip: `--tab-h` on `--surface` with a `--rule` `--line` hairline below. A tab per session: its 12px ring and name in `--text-sm` `--fg-2`, inline padding `--space-3`, gap `--space-2`, a `--line` hairline on its right, at most `--tab-max` wide with the name cut short. The shown tab is `--fg` on `--surface-raised` with a `--focus-width` `--accent` rule along its foot. At the strip's right end, `--tab-h` square quiet buttons with 14px icons: Maximize, while the workspace has more than one pane, then an arrow out of a box that moves the shown session to a row of its own. A maximized pane takes the whole stage, with no dividers or outline, and its button is Restore.
- A divider lies in the gap between two panes, `--space-2` wide along its split: the [Divider](#divider). An arrow key moves it a twentieth along its split; it stays between 15% and 85%, and a double-click evens its two sides out. The same divider splits a session's stage between its surface and the expanded pinned dock, over a `--rule` `--line` hairline that stands for the dock's top edge; below the session view's 780px it goes, the chat stacks over the stage with about half the height each, and the stage scrolls as one.
- While a session is dragged (WS4), each pane of the shown workspace takes it. The part a drop would take, the half beside the nearest edge within 28% of it or the whole pane for a tab, shows as a `--focus-width` `--pick` frame filled with `--pick` at 16%, its words ("Split right", "Add as a tab") centred in a `--radius-full` pill on `--pick-surface` in `--fg` weight 600 `--text-sm`. The title bar's right half says "Drop on a pane's edge to split it, or in its middle to add a tab" in `--accent` `--text-sm`.
- Only the shown session's view takes keys and raises alerts; the others are drawn but quiet, and a click in one shows it. Below 960px split is off: the shown session takes the whole stage.
- While panes show, the status bar names the pane keys between its words and the session menu, in `--font-ui` `--fg-2` with `--space-1` gaps: the leader's and a `w` key chip, "pane keys", then after `--space-2` "In the list:" with `v`, `s` and `t` chips and "place beside, below, as a tab". Below 960px it goes.
- Space w opens the leader's panel with the pane keys, and Space w m the panes to move into; the panel's head names each key typed so far as a chip after a `›`, then what it opens ("Panes", "Into which pane?").

### Surfaces

- The DSL surfaces Claude draws ([DSL surfaces](docs/reference/dsl-surfaces.md)), as `SurfaceStage` (`src/renderer/session/SurfaceStage.tsx`, `surface-stage.css`) and `SurfaceRenderer` (`src/renderer/surface/`, `surface.css`) build them. What Claude puts inside a surface is drawn from the same tokens; this section covers the frame around it.
- **Stage.** The pane beside the chat, on `--surface`, inset `--space-4` above and below and 2% of the session's width at the sides (`--space-3` to `--space-6`), `--space-3` between its parts. It scrolls to the end of that inset, so its last buttons never touch its foot. A `--rule` `--line` hairline on the chat side carries the [Divider](#divider), and the stage's inset starts `--space-2` from it. With more than one surface open, a tab strip leads, `--space-1` apart over a `--rule` `--line` hairline: each tab `--text-sm` `--fg-2` on `--surface-raised`, a `--rule` `--line-control` edge, `--radius-1`, inset `--space-1` `--space-2`, with the confidence as a badge. The shown tab is `--fg` weight 600 on `--pick-surface` with an `--accent` edge; a surface still streaming has a dashed edge, `--working` text and a `live` (then `saving`) badge.
- **Stage header.** The surface's own [header](#surfaces) carries it. Under the title, in `--text-sm` `--fg-2`: who asked (`Main session`, or `Subagent <label>`), `revision n` from the second one, then a status pill. After the surface's tools, secondary Pin (Unpin once pinned), Hide stage and Maximize, each with its icon; maximized, the stage takes the session's width over the chat and the Plan pane, and the button is Restore with an `Esc` chip; in a surface under 760px only the icons show, with the words as tooltip. It stays at the top while its surface scrolls, unless what scrolls is under 240px high, on `--surface`, with the comment bar when a note is open; once something has scrolled under it, a `--rule` `--line` hairline shows at its foot. While the stage is hidden, a quiet Show stage stands at the top right over the chat, inset `--space-3`. Under the surface, a row of quiet buttons with icons, `--space-1` apart, uses it again: Open in a new session, Copy DSL and Save as template, which say what they did, or why it failed, beside themselves in `--text-sm` `--fg-2` or `--error`, as History's copy buttons do.
- **Status pills.** `Updating…` while a patch for the surface streams, `Running <action>…` after a live action until a patch, a close or the turn's end clears it: a working [Status pill](#status-pill) with those words, `role="status"`. A stage still streaming its first draw says `Streaming surface preview…`, then `Committing surface…`, in a full-width row of the same colours, inset `--space-1` `--space-2`.
- **Surface.** On the stage it has no edge: the stage is its ground, and its title is `--text-2xl` weight 600. In the chat and in History it is `--surface` with a `--rule` `--line` edge, `--radius-2`, inset `--space-3`, its title `--text-md`. `--space-3` between header, body and footer, body text `--text-base`. The header has the title at the left with what the stage says of it under it, and no hairline; at the right its tools, `--space-1` apart, which move under the title once it has less than `--field-min`: viewport and frame theme selects (when it has a `frame`), then Comment (with the count), Edit copy and Tokens, each secondary with an icon, or primary while its mode is on, and the revision switcher. The footer, over a `--rule` `--line-frame` hairline, holds the note field (`--control-md`, `--text-base`), a secondary Accept `<option>` (`↵`), its title cut short at `--tab-max`, and the primary Send (`⌘↵`). A host action that fails says why over the surface: `--error` `--text-sm` on `--error-surface`, a `--rule` `--error` edge, `--radius-1`. The header's selects are as tall as its buttons, `--text-sm`, with a chevron at the end. An empty stage is a dashed `--line-control` box on `--surface-raised`, `--radius-2`, inset `--space-4`, its line in `--text-sm` `--fg-2`.
- **Tiles.** A group of content stands on one tile: `--surface-raised`, `--radius-3`, no edge ([decision 0057](docs/decisions/0057-surfaces-in-tiles.md)). A card, a list, a table, code, a disclosure, an option and an approval are tiles; a card, an option and an approval are inset `--space-4`. A tile never holds a tile: a card, list, table or disclosure inside one loses its ground and inset, and code sinks to `--surface-sunken` with `--radius-2`. A mockup's `frame` shows an app, so what is in it keeps its `--line` edges and radii.
- **Cards and layout.** A card's title is `--text-md` weight 600 with its subtitle in `--text-sm` `--fg-2` after it on the same line, and `--space-3` between its parts; a card in a card has its title in `--text-base`. A disclosure is a tile whose title, weight 600, stands after a `--fg-2` chevron that points right while it is closed and down while it is open; its content starts in line with the title, and `--fg` at 7% lies under the title on hover. A popover lies over the surface, so it keeps a `--rule` `--line-pop` edge and `--radius-2`, inset `--space-1` `--space-3`. A bar is a tile inset `--space-2` `--space-4`, or in a tile a strip over a `--rule` `--line` hairline. A divider is a `--rule` `--line-frame` hairline. A grid has the columns it asks for, or as many as leave each `--field-min`; a split stacks at `--dialog` and under, by its own width. A row wraps, after its text has given way down to `--field-min`; tiles in it share its width, down to `--option-min` each. In a mockup's `frame` nothing stacks and a row wraps only when asked to.
- **Icons.** Lucide's, by name, in the colour of the text beside them: `--icon` (16px), or `--icon-sm` (14px) in a button. A name MoonVane doesn't know is a small dot.
- **Badges.** `--pill-h` tall, `--radius-full`, inline padding `--space-2`, `--text-xs` weight 600, `--fg` on `--surface-high`. Tones: accent is `--fg` on `--pick-surface`; ok is `--done` on `--done-surface`; warn is `--waiting` on `--waiting-surface`; danger is `--error` on `--error-surface`. In what Claude puts on a surface, ok starts with a check, warn a clock (a triangle when its word is warn or warning) and danger a cross, `--icon-sm`, and a badge without a tone takes it from its word (passed, running, queued, failed). A high confidence is ok, medium accent, low warn.
- **Rows.** A list is a tile inset `--space-1` `--space-4`, its rows inset `--space-2` above and below with a `--rule` `--line` hairline between them. A row's icon stands in a `--control-md` square, `--radius-2`, on `--surface-high` or its tone's surface and colour; a list with icons keeps that column in every row, so titles start in line. Then the title in weight 600 over the subtitle in `--text-sm` `--fg-2`, the badge, the key chip, and the row's own controls, which go under it when the title would get less than `--tab-max`. A row that does something is a target all over: `--fg` at 7% under it on hover, reaching `--space-2` past its ends. A link's title ends in a small external-link mark; an action with nothing else at its end has a chevron. In a mockup's `frame`, icons and badges have no ground or glyph of their own.
- **Tables.** A tile inset `--space-1` `--space-4`, cells inset `--space-2` with a `--rule` `--line` hairline over each row and `--fg` at 7% under it on hover. A column is drawn by what most of its values are: a path in the code font, its folder in `--fg-2`, on one line unless it is long; a number at the right in tabular figures (at the left in the first column, which names its row); a word for how something went as a badge; text with the rest of the width, weight 600 in the first column and `--fg-2` in the others. The header is `--text-sm` weight 600 `--fg-2`, with an arrow on hover, on focus and on the sorted column. At 640px and under each row stacks, unless its columns fit a narrow stage as they are (40 letters across): the first cell over the rest, each after its column's name, under a *Sort by* line. Two path columns with the same file names are moves, which stack as the file, the folder it leaves, an arrow and the folder it goes to in `--done`.
- **Code and diffs.** A tile. Its head is `--control-md` tall in `--text-sm`: a file icon and the path in the code font, its folder in `--fg-2` (or the language, or Text, when it names no file), a diff's `+n −n` in `--done` and `--error`, and at the right quiet Wrap, only while lines run past the edge, and Copy. Code is mono `--text-sm` without ligatures, line numbers in `--fg-3` (`--fg-2` on changed lines) in a `--gutter-number` column; a line that runs on fades out over the last `--space-8`. A diff shows the new file's numbers, and a changed line's colour reaches the end of the longest line. One line alone has no head and no numbers and wraps, with Copy at its end; a shell command starts with a `$` in `--accent`. In a mockup's `frame` code has neither Wrap nor Copy.
- **Folder trees.** A plain code block that holds a folder listing is drawn as a tree on the same tile, inset `--space-4`, with Copy at its top right (over the tree when it is 400px wide or less, none in a mockup's `frame`). Rows are `--text-sm`, `--space-1` apart: a folder has an `--accent` icon and its name in the code font at weight 600, a file an `--fg-2` icon and its name at the usual weight, and a name the listing doesn't tell apart, such as `docs` or `LICENSE` without slashes, no icon. Icons are `--icon-sm`. A level is `--icon-sm` and `--space-1` in, with a `--rule` `--line-frame` guide from the middle of its folder's icon. Notes share a column in `--fg-2`, at least `--tab-max` in, or stand under their names at 400px or less. A line's number shows only to comment on it. A tree with marks says Moved in `--working`, New in `--done` or Removed in `--error`, weight 600, in a column between name and note (at the right at 400px or less), strikes a removed name through in `--fg-2`, and counts the three over the tree with an arrow, a plus and a minus in those colours.
- **Charts, sparklines and diagrams.** Each is a tile inset `--space-4`, and loses its ground inside another tile. A chart's and a diagram's title is `--text-md` weight 600 (`--text-base` inside another tile), a sparkline's `--text-sm` weight 600. A chart reads out the row pointed at, else the last, at the right of its title, or under it when they don't fit on one line. A sparkline says its latest value in `--text-lg` weight 600 and its range in `--fg-2`; the latest is a dot at the end of a line, or the full `--series-1` bar after bars at 75%, the least that keeps 3:1 in Latte. An area is its series at 14%. A diagram's nodes stand on tone without an edge: steps on `--surface-high`, `--radius-2` (`--radius-3` when written round), a start, end or circle on `--pick-surface`, a question on `--working-surface` as a diamond, and a store with a double `--line-control` line above and below. A diagram with `bind` makes each node a button: pointed at it gets a `--line-control` edge, and picked it is on `--pick-surface` with a `--pick` edge, like a picked option; a diamond draws both, and its focus ring, along its sides. Links are `--line-control`, a thick one `--accent`, each arrowhead in its link's colour. A diagram that runs sideways and doesn't fit its tile runs down instead when that is narrower; one that still doesn't fit scrolls in its tile. Side by side in a row the three share its width and height. In a mockup's `frame` they have no ground, and nodes keep their edges.
- **Questions.** A list whose rows all have a question icon and do nothing of their own is one tile on `--waiting-surface`, its questions inset `--space-3` `--space-4` and parted by a hairline of `--waiting` at 32%. Each has its number in a `--control-sm` disc, `--on-primary` on `--waiting`, its title in `--text-md` weight 600 over the subtitle, and an Answer button beside them, or under them when they would get less than `--tab-max`. With an answer of Claude's own, `Claude recommends` (weight 600) and that answer stand between title and subtitle after an `--accent` sparkles icon, and the buttons under them all are Do that and a quiet Say something else. The field takes the full width, up to `--chat-text`. Answered, it steps back to `--surface-high` with its number in a `--line-control` ring, and the answer stands on `--pick-surface` with Change beside it. The header counts the open ones in a `--waiting` pill; at none it says All answered in `--done`.
- **Text.** Title `--text-lg` and heading `--text-md`, both weight 600, body `--text-base`, muted `--text-sm` `--fg-2`, at most `--chat-text` wide. A file or folder in a sentence is in the code font.
- **Controls.** A field, a search field and a select are at least `--control-md` tall, `--text-base` on `--surface-raised` (`--surface-sunken` in a tile) with a `--rule` `--line-control` edge (`--fg-3` on hover) and `--radius-1`, under a `--text-sm` weight 600 label. A field whose label starts with Filter, Find or Search has a magnifier at its start, and a select a chevron at its end, `--icon-sm` in `--fg-2`. A toggle is a [Switch](#switch) with its label after it; off, its track is `--surface-raised`. A slider is a `--space-1` track, `--primary` up to the thumb and `--line-frame` after it, with a gap on both sides of the thumb and its value in mono at the label's right. Tabs stand on `--surface-high`, `--radius-2`, inset `--space-half` and as wide as they need, in `--text-sm` weight 600 `--fg-2`, the shown one `--fg` on `--surface`; the arrows, Home and End move between them, and they wrap when they don't fit. A [button](#button)'s label wraps too rather than run past a narrow stage, and a danger one is `--error` with an `--error` edge, on `--error-surface` on hover.
- **Progress.** A tile inset `--space-4`, bare inside another tile: its label in `--text-sm` weight 600, `3 of 8` at the right with the first number in weight 600 and the rest in `--fg-2`, then a `--space-2` bar, `--radius-full`, `--primary` on `--line-frame`. Up to 12 whole steps are drawn as steps, `--space-half` apart; more steps, or a part of one, are one bar. Finished, it is `--done` with a check before the count. In a mockup's `frame` it has no ground and no check, and a search field no magnifier.
- **Decisions.** Dots, `--space-2` each, show how far up a scale something is: filled ones in the colour of what they count, the rest a `--line-control` ring, with the word or number always beside them. A recommendation stands on `--pick-surface`, `--radius-3`, without an edge: an `--accent` sparkles icon, `Claude recommends <option>` in `--text-md` weight 600, its confidence as three `--accent` dots and words in `--text-sm`, why, and the cost after a bold Cost; Accept (`↵`) is at the right, or under the words when they would get less than `--option-min`. An option is a tile: its radio or checkbox (`--icon`, a `--line-control` edge), its title in `--text-md` weight 600, a Recommended badge with sparkles and its number; then a line for each pro (a `--done` plus) and con (an `--error` minus), then its content. Picked, it is on `--pick-surface` with a `--pick` edge, and the combined preview of a mix is drawn the same. The mix bar is a tile inset `--space-2` `--space-4`. A matrix is a tile set like a table; a score is dots, five to a line, and its number. Pointed at or focused it shows a chevron, for the select that lies over it; changed, its dots are `--accent` and `was n` follows. At 480px and under (760px with more than three criteria) each option stands over its scores. An approval is on `--waiting-surface`: a `--waiting` shield (with a mark in it at high risk), `Approve <tool>?`, its risk as three dots and words (low `--done`, medium `--waiting`, high `--error`), and code on `--surface-raised`. In a mockup's `frame` they keep their edges, and an approval its plain ground.
- **Drawings.** A picture Claude drew stands on the same tile as a chart, with the same title, `--space-3` over it. It is as wide as the tile, and on a wide stage in the middle at one and a half times the size it was drawn, so its words never grow past that. On a narrow one it stops at three quarters of its size and scrolls sideways, as a diagram does. Its colours are role tokens, so it follows Mocha and Latte ([decision 0094](docs/decisions/0094-drawings-are-checked-svg.md)). Words in it are `--fg` in the UI font unless it says otherwise. One that moves (board `DR-moves`) has a quiet button with an `--icon-sm` icon at the right end of its title: Pause while it plays, Play when it stands still, and Play again once it has ended. Motion in it is Claude's, so it is the only motion in a surface that may go on by itself, and it always has that button; with reduced motion it stands still until you press Play. A button in a drawing (board `DR-pressed`) looks as Claude drew it, with a `--rule` `--line-control` outline under the pointer and the focus ring round all of it. A value that can't be drawn is left out, and an error band under the drawing says which. A drawing with code (board `SB-frame`) stands on the same tile with the same title, in a frame with no edge or ground of its own, as wide as the tile and 80 to 900 pixels tall; `Drawing…` in `--fg-2` holds its place until Claude has written all of it. One that MoonVane stopped (board `SB-stopped`) keeps its title, with a quiet Start again and its `--icon-sm` arrow at the right end, over an error band that says why. One whose script fails (board `SB-mistake`) stays as it is, with the same band under it. The band ends in a quiet Ask Claude to fix it.
- **Loading, empty and wrong.** Before its first element a surface says `Claude is drawing this` in `--text-sm` `--fg-2` over the still shapes of a title, two lines and a tile, `--surface-high`, `--radius-1`. A list, a loop, a table or a chart with nothing to show is a tile inset `--space-4` with an icon and what isn't there, both `--fg-2` (a bare line inside another tile or a list): a list icon for a table, a magnifier when a filter leaves no rows, columns for a chart, else a circle. A mistake stands on `--error-surface`, `--radius-2`, inset `--space-3`, without an edge: an `--error` triangle, what went wrong in weight 600, then why, all in `--fg`. A mockup's `frame` shows no icon for what is empty. A long path breaks after a folder before it breaks inside a name.
- **Section worker.** In a card or part a subagent owns, under its title: a 12px mark (the still Spark while it runs, else the done or idle ring), then `<name> · Running` in `--text-xs` `--fg-2`, and at the right quiet Note and, while it runs, Stop. Note opens a two-line field on its own row, with a secondary Send to Claude (`⌘↵`) beside it. Without a subagent by that name, only the name shows.
- **Pinned dock.** A pinned surface sits under the stage's surface, below a `--rule` `--line` hairline with `--space-3` under it, `--space-2` between its parts. Its header is `--text-xs` `--fg-2`: `Pinned · <title>` in `--fg` weight 600, `revision n`, the status pill, then quiet Unpin and Collapse (Expand) at the right; a tab strip follows when more than one is pinned. While it is expanded, the stage splits with it at the [divider](#workspace-panes) the workspace panes use. Collapsed, it stays in view under the surface while that scrolls; where the chat stands over the stage, the two scroll as one.
- **Revision switcher.** A surface that `replaces` another has Previous, Current and Diff in its header: three quiet buttons `--space-half` apart on `--surface-high`, `--radius-2`, inset `--space-half`; the one in view is `--fg` on `--surface`.
- **Revision banner.** Under the header, in Diff and Previous: `--text-sm` `--fg` on `--working-surface`, `--radius-2`, inset `--space-2` `--space-3`. Diff says `+n added · n changed · -n removed`, then the removed ids in mono; Previous says `Viewing previous revision (<id>)`, and the surface is read-only.
- **Change marks.** In Diff, an element that changed has a `--rule` dashed `--working` edge, `--space-1` outside it (on it for a row and in a mockup's `frame`), with `Changed` on its top right corner: `--text-xs` weight 600 `--on-primary` on `--working`, `--radius-full`. A new one has both in `--done`, with `New`; what is new inside it has no mark of its own. A removed element has no mark; the banner names it.
- **You asked last time.** Under the banner, a surface that carries the user's last reply lists it, set like the banner but on the user's colour, `--pick-surface`: the head `You asked last time` in weight 600, then a line per comment and copy edit, `@id` in mono, the text in `--fg` and a badge for what the revision did to that element: Changed (ok), Removed (warn) or Not changed (no tone). The note and the carried token changes follow, the latter with a quiet Reset tokens.
- **Token inspector.** Tokens opens a popover under the header at the right, at least `--inspector` wide: `--surface-raised`, a `--rule` `--line-pop` edge, `--radius-2`, inset `--space-3`. Its head is `Tokens` in bold with a quiet Reset; each row is the token's name in mono and a field (`--control-md`, `--text-base` on `--surface-raised`, a `--rule` `--line-control` edge, `--radius-1`). A list taller than half the stage scrolls in itself.
- **Comment pins.** In Comment mode the elements with an id end in a `--control-sm` round pin, `--space-1` after them: `+` in `--fg-2` `--text-xs` on `--surface-raised`, a `--rule` `--line-control` edge. A pin with a note shows `●` in `--fg` on `--pick-surface` with an `--accent` edge, in every mode. A pin opens the comment bar over the body: `--pick-surface`, a `--rule` `--accent` edge, `--radius-2`, inset `--space-2`, holding `@id` in mono, the note field (`--control-md`, `--text-base`) and a quiet Done, which goes under the field when it would get less than `--field-min`. In a `code` or `diff` with `lines`, Comment mode makes the line numbers `--accent` buttons; a commented line is on `--pick-surface`, its number a `●`. An added line is on `--done-surface` and a removed one on `--error-surface`, as in the review's diff.
- **Answered inline surface.** In the chat, an inline surface that closed folds to a full-width row: `--text-xs` on `--surface-raised`, a `--rule` `--line` edge (`--accent` on hover), `--radius-1`, inset `--space-1` `--space-3`. The title in weight 600, what was picked or done in `--fg-2`, and Expand (Hide) in `--accent`, which shows the surface read-only under it.

### List in groups

What to do next, as rows on shared columns: the pull requests (boards `PL-*`) and DevOps (boards *my-work*, *sprint* and *parts*
of the [DevOps mockups](https://claude.ai/artifact/WgXd2CiYwLHHCsYAwRtj6G)). In code `src/renderer/list/ListGroup.tsx`.

- **Lead.** Over the list, one sentence that says what to do next, in `--text-md` weight 600, and what else there is in
  `--text-sm` `--fg-2` after it on the same line, or under it where the list has no room for both. It stands `--space-2`
  under the head.
- **Group.** A `--rule` `--line` rule, then its name with its count in mono `--text-xs` weight 600 capitals, `--fg-2`:
  `REVIEW NOW, 5`. The name stands at the left edge in a fixed `140px` column (decoupled from Compact `--density`),
  `--space-2` in, and wraps at word boundaries with the count glued to the last word (`white-space: nowrap`) so it never
  sits alone on a new line. The rows stand beside it, with `--space-1` over and under them. A group that needs you has
  the waiting ring before its name, at `--ring-sm`; one that can be folded has a chevron, and its name is the button
  that folds it.
- **Columns.** The view names them once and every group uses them, so they line up down the list. Their names stand over
  the list, in `--text-sm` `--fg-2` on a line `--space-6` high; a column whose cells speak for themselves has none.
- **Row.** 32px (`--control-md` and `--space-1`), with no tile and no hairline. The title comes first, `--text-base`
  weight 600, then its number in mono `--text-xs` `--fg-2`, which stays when the title is cut; the whole title is the
  tooltip. A row with nothing in the first column gives its title that room. Cells stay on one line and end in an
  ellipsis. The picked row and the one under the pointer are on `--surface-high` with `--radius-1`, and focus draws its
  ring inside the row.
- **Quiet when all is well.** Only what asks something of you has a colour, and in a group that waits for others nothing
  has. A row holds no button: its next step is the main button beside the list, or under the open row.
- **Tabs over the pull requests and History** (boards *PL-list* and *V-History*). The
  [tabs of DevOps](#head-and-keys-of-devops) and of a review, one class for all of them (`.kd-tab` in
  `src/ui/components.css`): no edge and no fill, as high as the head, the picked one's `--accent` rule on the head's
  bottom edge, `--space-1` between them and before the chip of ⇥. In a narrow view (640px for pull requests, 719px for
  DevOps) they stand without the gap, `--space-2` at their sides. History's search is `--list-search` at the widest and
  gives way first. With under 1000px inside the head's sides, five filters or more have a row of their own at its foot,
  and under 720px any number has.
- **A pull request's row** (boards *PL-list* and *PL-folds*). The author's picture at `--control-sm`, left out in a group
  that holds only yours; the title and its number; why it stands there in 172px, or 200px from an 1800px window; and at
  the right end in 88px how long it takes in mono `--text-xs`, after three bars when Claude found something to look
  closer at: `--error` for a likely bug, `--warning` for a question. No column has a name over it.
- **A title's lines** (`roomy` in code). The title is cut to one line while the panel shows it whole; without the panel it
  wraps to two lines and is cut after them, with its number beside its first line.
- **In DevOps** (boards *my-work*, *my-build-failed*, *my-untouched* and *sprint*). A state that asks something of you is weight 600 in its colour: a failed build in
  `--error`, a comment that waits for you in `--waiting`, which is `--fg` on a hovered or picked row, since the
  tone falls under AA on `--surface-high` in Latte. *All items* (boards *all-items* and *all-items-found*,
  `src/renderer/devops/search/AllItems.tsx`) is one group, named by its View button, so its rows start at the list's
  edge with no name beside them, and a title is one line with or without the panel. Who has an item is their avatar
  alone, with the name beside it from a list 1500px wide. Beside the panel, a list under 740px leaves out what an
  item is part of and its sprint rather than squeeze the title. The words Find found stand on `--pick-surface` with `--radius-1`.
- **In History** (boards *V-History* and *I-History*, `src/renderer/history/HistoryList.tsx`). A `--icon-sm` mark says
  what a row is: a session, a review, a screen, a decision, or a plan and its handoffs. After the title its folder, then
  what it left or where the search matched in 176px, and its age in mono at the right end. The groups are days, or plans
  under *Plans*. Beside a list with rows is always the preview, on `--surface-raised`.
- **How far a sprint is** (board *sprint*, `src/renderer/devops/sprint/SprintView.tsx`). After the lead, on
  its line: the figures in words in `--fg-2`, never cut, then at the line's end two bars with their names
  in `--text-sm` `--fg-2`, each `--space-16` wide and drawn as progress is. The bars go whole where the line has no room
  for them, and the words go under the sentence where they have none.
- **Open row** (board *PL-own-narrow*). In a view with no room for the panel, what is said of a pull request is a card
  under its row: `--surface-raised`, `--radius-3`, inset `--space-3` `--space-4`, with a `--rule` `--line-control`
  outline that is the focus ring while its row has focus. It says what it does, the same lines as [beside the list](#list-in-groups), its buttons and the way to
  Azure DevOps. One main button.
- **Find and View.** At the head's right end: how fresh the list is, a `--control-md` box to find in, and a secondary
  button that opens a [menu](#menu) with caps headings, a `--icon-sm` tick before what is chosen, and a `--fg-2` note
  last. What was found is on `--pick-surface` in the titles. What the view leaves out is a chip each under the lead:
  `--control-sm`, `--radius-full`, `--pick-surface`, `--text-sm`, with a cross.
- **What went wrong.** Over the lead, on `--error-surface`, `--radius-2`, inset `--space-2` `--space-3`: the error ring,
  what happened in weight 600, then in the same `--text-sm` line what still works and why, and the one button that
  helps at the right end. With no list to show, the [empty picture](#empty-state) says it instead.
- **First sync.** Under the empty picture and a `--text-lg` title, a line per step with its ring (done, on its way,
  not begun), `--text-sm`, and how far it is in `--fg-2` at the right. Nothing moves.
- **Nothing left to do.** The calm picture, `--empty-picture-sm` wide, stands before the lead, and no row is open.
- **Together.** Rows that can be done in one go are one block with the open row's outline: a line that says so in
  `--text-base` weight 600 with its one main button, then the rows. ↵ on the line does what the button does.
- **Builds on.** A row that builds on the one over it has an elbow in `--fg-2` before its reason.
- **Beside the list** (boards *PL-list*, *PL-own* and *PL-list-ultrawide*, `src/renderer/pulls/PullDetail.tsx`). From a
  view of 1040px the picked pull request has a panel on the right instead, and no row opens. It is `--item-panel` wide,
  `--item-panel-wide` from an 1800px window, on `--surface-raised` with a `--rule` `--line` edge at its left, `--space-3`
  over it and `--space-4` at its sides. Its parts are `--space-4` apart, each under a caps heading: a `--text-xl` title
  with what it does in `--text-md`, then `--text-sm` lines with a `--icon-sm` mark before each, the buttons, the
  numbered reading order and the branch in mono. Only what stops it is in `--error`. From 2000px it takes the rest of
  the view, and what to read stands in two thirds of it with its code.
- **Folded group.** One line with a chevron, what it holds in weight 600 and what matters in it in `--text-sm`
  `--fg-2`. Folded groups stand together at the list's end, in Pull requests under the name *Later*.
- **Row that opens in place** (board *my-build-failed*). A 14px chevron before the icon turns 90°, and what the row holds
  lies under it. An open row and its body are one block, and focus goes round both.
- **Board of tasks** (boards *sprint-board*, *sprint-board-scrum* and *sprint-board-custom*, `src/renderer/devops/sprint/Board.tsx`).
  Each column is a `--surface-raised` `--radius-3` tile, `--space-3` apart, with its name in `--text-sm` weight 600 and its
  count in mono, and scrolls by itself. An empty column is that line alone. A task is a card with `--space-2` inside and
  `--radius-1`, on `--surface-high` under the pointer: its state ring, its whole title in `--text-sm` on as many lines as
  it takes, and one last line with its number in mono, its item's title in `--text-xs` `--fg-2`, cut to the line, and
  the picture of who has it at the right. Yours has your picture in the accent and the same ground as any other. Cards
  of one person stand under the name in `--text-xs` `--fg-2` when the board is grouped by person; no other group has a
  heading. The columns between the first and what is done share one stack: each is as tall as what it holds, and the
  fullest takes the room they leave, half the stack and 160px at least. What is done folds to a `--rail`-wide tile
  with its name standing on end. From 2200px all stand side by side. Items without tasks are one line at the foot of
  their column, over a `--rule` `--line` rule: a 14px chevron, how many in weight 600 and their states in `--fg-2`; it
  opens them as cards at the end of the column's tasks, under *Without tasks* in the type of a person's name. The picked task has Move at its end, in line with its number
  (board *sprint-board-move* has it in a panel beside the board).
- **Tasks.** Pieces in a 124px strip, 8px high and `--space-half` apart, the finished ones first: `--fg-3` done,
  `--working` resolved, half `--working` in progress, `--surface-high` with a `--line-control` edge not started. The
  [state rings](#work-item-page) say the same. Progress in general is a 6px `--fg-3` bar on `--surface-high`.
- **Width.** Under 1100px of list the columns are narrower and the least needed ones go. From 1500px they are wider and
  extra ones come in. Under 640px of list, as beside the panel in a 1280px
  window, a pull request group's name, and one in History, stands over its rows instead of at their edge.

### Keys footer

The shared shortcut bar at the foot of keyboard-driven views (`src/ui/components/KeysFooter.tsx`, styles `.kd-keys-bar` in `src/ui/components.css`).

- A `--rule` `--line` rule on top, inset `--space-1` `--space-4`, in mono `--text-xs` `--fg-2`.
- Context-aware hints sit at the left in a single-line row (`--space-4` apart), each showing its `<Kbd>` chip(s) and short label (`--space-2` apart); hints that do not fit clip whole rather than wrapping.
- `[?] all keys` sits right-aligned at the end of the bar.

### Menu

- The Mocka right-click menu ([decision 0029](docs/decisions/0029-right-click-menus.md)): `--surface-raised`, 1px `--line-pop`, `--radius-2`, inset `--space-1`, `--menu` wide; a submenu sizes to its content. Opens at the pointer and flips to stay inside the window; appears without motion.
- Rows `--control-md` tall, inline padding `--space-3`, `--radius-1`, label `--text-sm` in `--fg`. Keys are plain mono text, not key chips: `--text-xs` `--fg-3` at the row's end, `--fg-2` on the highlighted row (never `--fg-3` on `--surface-high`). Destructive items are `--error`. A submenu row ends in a `›` chevron in `--fg-2` and opens beside it.
- The highlighted row is marked as in every [list the keys move through](#dialog).
- In a menu that picks where you are, such as the sprint or the team in DevOps, the row you are at is `--surface-high` and
  ends in a check.
- Groups are split by a `--line` hairline with `--space-1` above and below. A group may have a caps label: mono `--text-xs`, tracking +0.06em, `--fg-3`.
- Three tops. **Header:** a 14px status ring, the name in `--text-sm` 600 and the folder in mono `--text-xs` `--fg-3`, a `--line` rule under it, for a menu that acts on something other than what is shown. **Title line:** one caps line in mono `--text-xs` `--fg-3`, such as `SRC/MAIN.TS · LINE 1134`, when the place matters, with a rule under it as the header has; a path too long for the menu is cut at its start, so the file name and the line stay in view. **None** when what you clicked is obvious.
- Text fields, links and images get the OS's own menu, not this one.
- While it is open it takes Esc and the single keys, so none of them reaches the view under it: Esc closes the menu alone.

### Diff and review

- Diff lines: mono `--code-size` (`--text-base`, 13px, unless Settings › Code and diffs says 12, 14 or 16; the chat's code blocks stay `--text-sm`), without ligatures, rows at least 20px (`--diff-row`; 18, 22 and 24px for the other sizes), a tab `--tab-width` columns (8, or 2 or 4); hunk heads, the buttons for unchanged lines and the sticky scroll line stay 22px (`--diff-head`). The gutter is quiet on unchanged lines and carries the state on changed ones: numbers are `--line-number`, and on an added or removed line the numbers and the sign are `--done` or `--error`, with a 3px bar (`--diff-bar`) in the same colour at the row's left edge. The line's ground and its bar start at the file's edge. The numbers start `--space-4` in, which is the room for the **+** that comments on the line. Added lines on `--added-surface` with a `+`; removed on `--removed-surface` with `−`. Both are the state's hue at the plain ground's lightness, not the state surfaces, whose lighter grey would take a third of the contrast from every colour on them. The chat's diffs, a surface's and a suggested change's use the same two. A new or deleted file is all one kind of line, so its rows keep the plain code surface, and the bar, the numbers and the sign alone mark them. The tint is kept for a changed file, where it says which lines changed. Unified lines wrap at the pane's width with a hanging indent: the wrapped part starts 4ch past the line's own indentation (a tab runs to the next 8ch stop), and the numbers and sign stay on the first row. **W**, or the quiet **Wrap** (`W` chip) in the file's header, unwraps that file alone: its lines scroll sideways inside the file's box, every row as wide as the longest, while its header, hunk heads, gaps and what shows under a line (threads, drafts, suggestions) stay put at the box's width. Split view puts old and new side by side with a `--line` divider, and always wraps. In a removed line and the added line that replaces it (paired in order within a run of removed then added lines, with at least 40% of their characters in common), the words that changed stand on `--added-word-surface` or `--removed-word-surface` with `--radius-1`; words in a row share one ground, rounded at its ends alone where it wraps. The code in them takes the `--word-*` colours, a step darker in Latte, to stay at 4.5:1. A file's rows are drawn once it comes within a screen or two of the view; until then a hunk lays its lines out plain and unseen, so a wrapped line already takes the height it will take; a diff of more than 1,000 rows starts folded as *Large diff · n lines* with a quiet Show, and a generated file as *Generated · n lines* ([decision 0037](docs/decisions/0037-generated-files.md)).
- A review's code under the pointer (DX4, boards `DX-hover` and `DX-selection`): the line's ground takes a band of `--fg` at 5% (`--line-hover`) and its number steps up to `--fg-2`, and the name the pointer is on stands on `--accent` at 22% (`--name-hover`), but not a keyword, a comment, a string or a number, and not while a selection is dragged. Both answer at once, with no fade, so a sweep down the file doesn't smear. A selection is `--pick` at 34% (`--code-selection`) over the line's own ground, and holds code alone: line numbers, signs and what stands between lines take none of it. Code keeps its colours on both grounds, where they come down to about 2.8:1 in Latte, and punctuation and comments to about 2.6:1 in Mocha; neither ground outlasts the selection, the comment being written on it or the pointer. Indent guides are `--rule` lines in `--indent-guide` every 4ch from the code's left edge up to the line's own indentation; an empty line takes the lesser indentation of the lines around it, so a guide runs through it.
- The cursor in a review's code (DX5, board `DX-cursor`): the system's own text cursor, in `--accent`. Its line has a band of `--fg` at 7% (`--line-cursor`), a step over the pointer's, on which every code colour takes its `--word-*` step and keeps 4.9:1 or more, and its number is `--fg` at weight 600; the band goes with the focus. The field takes no focus ring of its own: the cursor says where the focus is. The place is said at the status bar's right end, in its own type, `--space-3` from the edge.
- The uses of a name (DX7, board `DX-uses`): while the cursor is on a name of three characters or more, or one is selected, each place in the file's drawn lines that says it as a whole word stands on `--fg` at 14% (`--name-use`), when there is more than one. A comment's and a string's count, but a keyword (`this`, `self` and `super` too), a number or a word of a comment or a string under the cursor marks nothing. They come and go at once, without a fade. The code keeps its colours there, which come down to about 3.7:1.
- The find box (⌘F, FN1, `src/renderer/find/`, board `FN-diff`) stands over its pane at the top right, `--space-3` down and `--space-4` in: `--find-box` (416px) wide, inset `--space-2`, `--surface-raised`, a `--rule` `--line-pop` edge, `--radius-2`. One row, `--space-2` between its parts: the field on `--surface`, the count in mono `--text-xs` `--fg-2` (*No matches* in `--fg` at weight 600), and quiet buttons with an icon and a key chip for previous, next and close. Under the row, in `--text-sm` `--fg-2`, stands what isn't searched. A match is `--accent` at 34% (`--found`) under the text, whose colours stay; the one gone to is `--on-primary` on `--primary`. They come and go at once, without a fade. In a session (FN2, boards `FN-chat` and `FN-two`) the box is over the chat, clear of the stage's own buttons, and over the stage while that is maximized. In the other views it is over what scrolls, under the view's own head and tabs; in Needs you, which has none, at the window's top right.
- Where a key went in a review's code (DX6): the line N, a motion or a jump goes to comes to the middle of the pane and lights up in `--accent` at 38% (`--line-landed`), which fades over `--motion-rise` (600ms). One line at a time, so a key held down leaves no trail. Under reduced motion it stands at 24% (`--line-lit`) for as long, without a fade.
- Commenting on a line (RX12): its **+** is drawn in `--accent` at the left of the numbers, over the line's ground, on the line under the pointer, and the number takes the click too. The keyboard comments from the cursor or a selection, in Split too. While a range is picked, and while its box is open, its code has a selection's ground, as below. The box, and the draft it becomes, are a card under the range's last line, from where the code starts: a `--line-control` rule with a two-rule `--accent` left edge and `--radius-2`. Its head says `You · draft lines 21–23` (`You · draft` on one line) and, at the right, `only you see it`; its buttons start at the left, **Add to my review** first. In Split the card runs under both sides, since half of the diff is too narrow for its buttons.
- Commenting on selected code (RX20, DX6, boards `DX-selection`, `DX-writing` and `DX-commented`): once the mouse lets a selection go, a secondary Comment with its `C` chip, on `--surface-raised`, stands `--space-half` under the last line of it in sight, from where its code ends; it goes with the lines. While the comment is written, its code keeps the selection's ground (`--code-selection`), and again while the pointer or the focus is on its card. At rest the code of a comment on several lines, or on part of one, stands on `--pick` at 22% (`--code-commented`), for as long as the comment is there. The marks go one per line from its first character, over the lines' own grounds, and the card doesn't quote the code. Code keeps its colours on the mark at rest, where they come down to about 3.4:1 on a changed line: in Latte most of them, in Mocha punctuation and comments.
- Suggested change (RX17): under the comment's words, a mini diff in a `--rule` `--line` box, `--radius-1`, mono `--text-sm`. Its head, over a `--rule` `--line` hairline, inset `--space-half` `--space-2`, says *Suggested change* in `--text-xs` weight 600 `--fg-2`, and at the right where it goes (*the author can apply it in Azure DevOps* on a pull request) at weight 400. Then the lines it replaces on `--removed-surface` with `−` in `--error`, and its own on `--added-surface` with `+` in `--done`, each inset `--space-2`, wrapping, without the indentation they all share. The box's buttons read Add to my review, Suggestion (secondary, `⌘G` chip), Cancel.
- Syntax colours come from Shiki ([decision 0024](docs/decisions/0024-shiki-code-view.md)), coloured from the whole file so a comment or string over several lines keeps its colour; a file MoonVane has no grammar for shows plain. Its scopes map onto thirteen roles ([decision 0074](docs/decisions/0074-thirteen-code-roles.md)), the same in every place that shows code. Variables have none: they stay `--fg`, the calm base the rest stands out from. Parameters, comments and a doc comment's words are italic. Each `--code-*` colour is at least 4.5:1 on `--surface`, `--surface-raised`, `--surface-sunken`, `--added-surface` and `--removed-surface`. Its `--word-*` step is for code on a stronger ground: a diff's changed words, a review's line under the pointer or with the cursor, the line a peek opens at, and a surface's line with a comment on `--pick-surface`. Latte is darkened in OKLCH (hue and chroma kept); Mocha is as published, but its punctuation and comments step up to subtext0 on a stronger ground:

| Role | What it colours | Catppuccin | Mocha | Latte | Latte `--word-*` |
| --- | --- | --- | --- | --- | --- |
| `--code-keyword` | Keyword | mauve | `#cba6f7` | `#8737ee` | `#7a23de` |
| `--code-function` | Function | blue | `#89b4fa` | `#155ded` | `#024fdd` |
| `--code-type` | Type | yellow | `#f9e2af` | `#a15400` | `#934700` |
| `--code-attr` | Attribute | yellow | `#f9e2af` | `#a15400` | `#934700` |
| `--code-string` | String, with its quotes | green | `#a6e3a1` | `#0f7a00` | `#006c00` |
| `--code-number` | Number, constant | peach | `#fab387` | `#c72d00` | `#b81800` |
| `--code-operator` | Operator | sky | `#89dceb` | `#006eab` | `#00609c` |
| `--code-property` | Property, enum member | lavender | `#b4befe` | `#4e5ed0` | `#4350c1` |
| `--code-parameter` | Parameter, *italic* | maroon | `#eba0ac` | `#c9253c` | `#b90b30` |
| `--code-tag` | Tag, a doc comment's too | sapphire | `#74c7ec` | `#007389` | `#00657a` |
| `--code-punct` | Punctuation | overlay2 | `#9399b2` (`--word-punct` `#a6adc8`) | `#65687b` | `#595b6e` |
| `--code-comment` | Comment, *italic* | overlay2 | `#9399b2` (`--word-comment` `#a6adc8`) | `#65687b` | `#595b6e` |
| `--code-doc` | A doc comment's words, *italic* | subtext1 | `#bac2de` | `#5c5f77` | `#585b72` |

- File header: on `--surface`, `--space-2` `--space-3`, a 1px `--line` rule under it (none on a folded file), at least `--control-md` plus its padding tall. It sticks to the top of the diffs while any of its file shows, and the next file's header pushes it out. At its left the path as crumbs in mono `--text-sm`: the folders in `--fg-3` with `›` between them, the name bold in `--fg` (a renamed file's old path first, then `→`); the folders give up their room first. A click on the name goes to the file's top. Then a pill says what happened to the file and how much: `new file` (done pill) or `deleted` (error pill), else `modified` or `renamed` on `--surface-raised` in `--fg-2` (Latte's `--done` is under 4.5:1 on `--surface-high`), then `·` and `+n` in `--done`, `−n` in `--error`. Not "changed": the file row keeps that word, and the header its waiting pill *changed since you viewed it*, for a file Claude or a push changed after you viewed it. At its right, quiet Open in Antigravity ↗, quiet Wrap (`W`), then Viewed, a checkbox with its `V` chip, in step with the file row and V; marking a file viewed partway through it folds it and brings the pane back to its header, not to files further down. A key or a jump brings its line to rest under the header, not behind it.
- Changed image (a PNG, JPEG, GIF, WebP, AVIF, BMP or ICO file): in place of lines, the picture as a thumbnail in a `--rule` `--line` edge with `--radius-1`, inset `--space-4`, never larger than its own size, the file's box or half the window's height. Over it, `--space-2` away, its size in pixels in `--text-sm` `--fg-2`. A changed one shows both, `Before · 1440 × 900` and `After · 1440 × 900`, side by side `--space-4` apart in Unified and Split alike, or stacked where each would be narrower than `--sidebar`. A click opens the chat's image viewer, and its keys stay in it. The header has no Wrap. A picture that can't be read says why in `--error`; any other binary file says "Binary file, not shown."
- Sticky scroll: while a file's header is stuck, a line hangs under it naming the declarations that enclose the top line, outermost first (`public sealed class SensitiveAuditBackfillCommand › public SensitiveAuditBackfillCommand(…)`): on `--surface`, `--diff-row` tall, inset `--space-3`, a 1px `--line` rule under it, mono `--text-xs` in `--fg-2` with each declared name in `--fg`; a parameter list shortens to `(…)`. Each part is a link to its declaration's line, opening the unchanged lines that hold it, and a line it goes to rests under the sticky scroll line. It covers the line beneath it rather than moving the lines. Found from the whole file by indentation and Shiki's declaration scopes, following the new side in a split diff; nothing at the top level or in a file with no grammar.
- Overview ruler (RX16): a strip at the right edge of the diffs, `--ruler` wide on `--surface-raised` with a `--rule` `--line` edge on its left, stands for the whole length of the file in view. Everything on it is placed by line number, so a folded hunk, a gap or rows not drawn yet hold their place. Changed hunks run down its left, `--space-1` wide: `--done` for lines added, `--error` for lines removed, half of each for both. What sits on a line is at its right, in two lanes of 3px so one never hides the other: threads in `--working`, then Claude's suggestions and your drafts in `--accent`. A mark is as tall as its lines, at least `--space-1`, and hovering it names it (`thread · line 76`), so its colour isn't the only sign. The lines in sight are a band of `--fg` at 16%, with a `--rule` `--line-control` edge at its top and foot, since the fill alone is under 3:1. A press scrolls there, a drag scrolls along, and both stop at the file's ends. Until the file is read it ends at the last hunk or mark. It is the mouse's, hidden from screen readers: the keys have `]c`, `]t` and `]s`.
- Peek (RX18): a name's definition over the diff, read only, a popover 600px (`--peek`) wide under the name on `--surface-raised` with a `--rule` `--line-pop` border and `--radius-2`. Its head, `--bar-h` tall over a `--line` hairline, holds `path:line` in mono `--text-xs` 600, a pill (`new in this PR` in done, or `not changed here` in `--fg-2` on `--surface-high`) and quiet Close with its Esc chip at the right. Under it the code in mono `--text-sm` with its line numbers in `--fg-3`, from three lines above the declaration to nine below, the declaration's line on `--surface-high`; long lines wrap, as the diff's do. With more than one declaration the head counts them, and each is a row to press, its `path:line` in `--fg-2` over its line of code; *All n* in the head goes back to them. Its foot, `--bar-h` tall under a `--line` hairline, holds quiet *Go to definition* `↵` and *n uses in this PR* `⇧↵`, pressed (`--surface-high`) while the uses show as rows like the declarations'. A definition the diff doesn't show opens in the peek as its whole file, scrolled to the declaration, and *Go to definition* goes away. The focus ring of its rows is `--focus`, inset; its code has the review's cursor instead, with the band on its line and the selection's ground, and the number of the cursor's line in `--fg` at weight 600 (DX8). Looking, nothing found, no clone and an error are a line of text in the same place, the error in `--error`.
- File row (boards `FT-states` and `FT-narrow`): a 12px [status ring](#the-status-ring), the name, then in columns at the right what is on the file, `+n` `−n` and a letter. The ring stands in a `--control-sm` square and is the viewed checkbox: hollow, ticked once viewed, and the filled dot in `--waiting` when the file changed since you viewed it; the square has a `--line-control` edge under the pointer. The name is `--text-sm` in `--fg`; a viewed one is `--fg-2`, a deleted one also struck through, and a renamed one is followed by `←` and its old name in `--fg-2` while there is room for it. A long name is cut in its middle, with nothing between the ellipsis and its last letters and extension (`UpdateHarv…dpoint.cs`), so what stands after it stays in the list; the whole path is on hover. The columns are mono `--text-xs`, `--space-1` apart: a 12px still Spark when Claude suggests a comment, a 12px speech bubble (`--stroke-2`) with how many comments are on the file in `--fg-2`, `+n` in `--done` and `−n` in `--error` (a 0 isn't shown), and a 600 weight letter for a new (`A`, `--done`), deleted (`D`, `--error`) or renamed (`R`, `--info`) file. A modified one has none, and its room is kept. A click beside the ring goes to the file's top in the diffs.
- File tree (boards `FT-session`, `FT-suggested`, `FT-folders`, `FT-folded`, `FT-scrolled`, `FT-narrow`, `FT-filter` and `FT-no-match`): the file list of a session's review and of a pull request's, one component. Over it, still while it scrolls: in a pull request with Claude's first read, a segmented control with *Suggested* (after a 12px still Spark, with its `⇧C` chip) and *Folders*; then how many files are viewed with the lines they add and take away, a bar of it, and the filter: a `--control-md` field with its key's chip (`/`) at its end, and while it has text how many files it keeps before the chip, `16 of 48` in mono `--text-xs` `--fg-2`. The letters it found are weight 700 with a `--pick` underline `--space-half` under them, in files' and folders' names. When it keeps none, *No file matches “zzzz”.* in `--text-sm` `--fg-2` and a secondary *Clear filter* `Esc` stand in the middle of the list's width, `--space-6` from its top. The tree is a flat list of rows, each `--diff-head` tall and `--space-3` further in for every row that holds it, on `--line-hover` under the pointer unless it is the marked one. In a list narrower than 260px a step is `--space-2`, and the `+n` `−n` and the old names give their room to the names. The row of the file in view in the diffs has the fill and edge of a list's highlighted row (`--surface-high`, a 2px `--pick` edge) over its whole width; its counts and status letter take `--fg` there, since the status colours fall under 4.5:1 on that fill in Latte. When its folder or chapter is folded, that row has it. It glides from row to row in `--motion-state`, and the list scrolls just enough to keep it in sight; with reduced motion both jump. Once the folders that hold the first row in sight have scrolled away, a line names them over the list, outermost first and in *Suggested* from the chapter (`server › src › Orchard.Api`): `--diff-head` tall on `--surface` over a `--rule` `--line` edge, in mono `--text-xs` `--fg-2` with the last one in `--fg`, `--space-1` around each `›`. It lies over the first row, so nothing moves as it comes and goes; a press on a name brings its row just under it, and the last name is the last to be cut. The row the keys are on has the focus ring, `--focus-width` of `--focus` inside its edges, round all of it; Tab stops once in the list, and the rings and names in a row take the pointer only. A row that holds others has a `--icon-sm` chevron where a file has its ring, turned down when open. A folder's name is `--text-sm` 600 in `--fg-2`, a step quieter than the files; one that holds only another shares its row (`common/users`), cut before its last folder when it is long, and in each its folders come first, then its files, by name. Under the chevron of every row that holds it, a row has a guide, a `--rule` hairline in `--indent-guide`; that of the folder of the file in view is in `--line-control`. A folded folder ends with the sum of what it holds in the file row's columns: the Spark, the comments, `+n` `−n`. At a folder's right end stands a 12px status ring in a `--control-sm` square, a checkbox for everything in it: ticked once all of it is viewed, and else hollow and seen only under the pointer or with the focus in the row. Under *Suggested* a chapter's row holds a 14px status ring (the same checkbox for its files, always there), "n · title" in `--text-sm` 600 `--fg` and its minutes or "skim" in mono `--text-xs` `--fg-2` at the right, after the Spark and the comments of what it holds while it is folded; one is open at a time, folders and files stand in Claude's order, and the files in no chapter follow. The generated files are the last row, folded: "Generated · n files · n lines" in `--text-sm` over a `--rule` dashed `--line-frame` edge, with "Folded, not counted." on hover. At the foot, still while the list scrolls: *Hide viewed · Fold all · Unfold all* in mono `--text-xs` `--fg-2`, and the layout switch is in the review's header. ⌘B hides the tree, and the diffs take its width.
- Context rail (board V-PR, right of the diffs): `--inspector` wide until it is [resized](#divider), a `--rule` `--line` edge on its left, inset `--space-3`, its sections `--space-4` apart. At its head is the chapter you are in (board `FT-suggested`), over a `--rule` `--line` edge with `--space-4` above it, its parts `--space-1` apart: *Chapter 1 of 4* in small caps after a 12px still Spark with its minutes or "skim" at the right in mono `--text-xs` 400, the title in `--text-base` 600 `--fg`, then in `--text-sm` `--fg-2` its story, what to check as checks and *1 of 18 files viewed*, and a secondary *Read this chapter*, which is *All files* while it is read. A narrow review has it over the tree instead, inset `--space-3`: it stays put while the list scrolls, scrolls by itself past 40% of the column, and gives way in a short window, where the list keeps five rows. Then the file's name in mono `--text-sm` 600. Each section's head is a small caps label in `--fg-2` (*This file · Claude's read* after a 12px still Spark, *Used in this PR*, *Threads on this file · n*), then `--text-sm` `--fg-2` text. A check is a checkbox (filled `--done`) and its item; ticked, the item goes `--fg-3` and struck through. A use is the file's name and `:line` in mono `--text-xs`, the line in `--fg-3` at the right. A thread is a compact card: `--surface-raised`, a `--rule` `--line` edge, `--radius-2`, `--space-2` in; the author in bold and its age in mono `--text-xs` `--fg-3`, then the first comment, at most three lines. In a review session, *Ask Claude* (after a 12px still Spark) stands under *This file*: each question bold in `--text-sm`, over it the lines it was about as a mono `--text-xs` `--accent` link, then the answer's Markdown at `--text-sm`, what Claude is doing in `--fg-2`, a secondary Stop while it works, and the box with its `⌘L` chip; the turns scroll at half the window's height. Lines going with the next question stand over the box, with a quiet Remove. ⌘\\ hides it. It starts hidden below 1280px, where the sidebar, the tree and the rail would leave the diffs too little room, and below 960px it isn't shown.
- Ask about lines (RX15): a box under the last line picked, on `--surface-raised` with a `--rule` `--line-control` edge, `--radius-2`, `--space-2` `--space-3` in, `--space-2` from the code around it. Its head is a 12px still Spark, *Ask Claude* in bold `--text-sm`, the lines (`Lines 95–97`) in mono `--text-xs` `--fg-2`, and at the right *only you see it* in `--text-sm` `--fg-2`. Then the turns as in the context rail's Ask Claude, *Read* and the files Claude read as links in mono `--text-xs`, the question's box with a `↵` chip while one is written, and the buttons from the left: Turn into comment (secondary, C), Ask more (secondary, `⌘L`), Dismiss (quiet, Esc). The C chip hides while a question is written, since C is a letter there. The lines keep the mark of picked lines while the box is open.
- Comment thread: `--surface-raised`, 2px `--accent` left edge, author line in mono `--text-xs`.
- Avatar (a person from Azure DevOps, in the pull request inbox and reviews): a `--control-sm` circle with their picture from Azure DevOps, cropped to fill it. Until it comes, and when there is none, the first letters of their first two names in `--text-xs` weight 600 `--on-primary` on `--accent`, or on `--fg-2` for everyone but you in the pull request list and its panel, and on `--fg-3` in your own pull request's threads and reviewers and in a sprint, where you are on `--pick`. Decorative: the name is beside it.
- A teammate's pull request's header (board V-PR): `!id` in mono `--fg-3`, the title bold, the author's avatar and name, then at the right the review's progress and **Finish review**. The progress is a 16px ring, a `--ring-stroke` `--line` circle with an arc of `--done` over it for the share of files viewed, drawn from the top and decorative, then `12 of 30 viewed · ~18 min left` in mono `--text-sm` `--fg-2`, `--space-2` after the ring; below 960px it goes. Finish review is one primary split button ([decision 0035](docs/decisions/0035-finish-review.md)). Its main part holds the label, how many drafts it sends as a count (mono `--text-xs` weight 600, `--primary` on `--on-primary`, `--radius-full`, inline padding `--space-2`; none at 0) and its `⇧⌘↵` key chip. The ▾ part (inline padding `--space-2`) sits past a `--rule` `--primary-active` edge, the two sharing the button's `--radius-1` corners; it opens a [menu](#menu) of the four votes, under it and aligned to its right edge, `--space-1` below. No vote is ever shown picked there: a vote opens Finish review with it chosen. Below 960px the ▾ goes and the votes wait in the sheet.
- Finish review (the sheet Finish review opens): a [dialog](#dialog) titled "Finish review · !id", then "Nothing goes to Azure DevOps until you post." in `--fg-2`. Under the label "n drafts", each comment, reply and resolve or won't fix is a row (1px `--line` edge, `--radius-1`, `--space-1` apart): its file:line in mono `--text-xs` `--fg-2` over its text in `--text-sm`, each cut to one line, then quiet Jump and Remove. Then the line on what goes, the votes as option rows, none picked unless picked from the ▾, and the primary send button saying what it posts ("Post 2 comments and vote").
- Quit question (boards `QA-asks` and `QA-waits`, `src/renderer/window/QuitView.tsx`): a [dialog](#dialog) without a header bar, inset and spaced `--space-4`, its title in `--text-md` 600. Each busy session is a row under a `--line` rule: its name in 600, then what quitting cuts off in `--fg-2`, both `--text-sm`. Cancel (`Esc`), Quit now (`⌘Q`) and the primary Quit when they are done (`↵`) stand at the right. While MoonVane waits, a strip under the title bar on `--waiting-surface`, with a `--line` rule under it and controls of `--control-sm`, says for how many sessions.
- Finish review after someone pushed (board `FR-pushed`): a notice stands first in the sheet, `--waiting-surface` with a `--focus-width` `--waiting` edge at the left, `--space-3` `--space-4` inside: "Nothing was posted yet." in bold, then who pushed what. The label is "Where your n comments go now", and each row's place ends in "→ 14", or in "· line changed" in `--waiting`. The votes go, and See what changed (secondary, `S`) stands `--space-2` before the send button.
- Merge dialog (board *Merge asks first*): a [dialog](#dialog) titled "Merge !id into main?", inset and spaced `--space-4`. The pull request's title in `--text-md` 600; who approved after a 14px done ring and the build after a 14px check, in `--text-sm`; then a checkbox (filled `--primary`) for each choice, `--space-2` apart as the lines above are; then in `--fg-2` what the merge changes. Secondary Not now and primary Merge into main stand at the right. A refusal comes in `--error` above them. While Azure DevOps is still merging, one line in `--fg-2` replaces all but the title.
- A review below 960px, or in a pane below 720px (boards F-Narrow-pr and `FT-narrow`): one column. A bar above the diffs (`--space-2` `--space-4`, a `--line` rule under it) with the viewed count in mono `--fg-2` and secondary Files and, in a pull request, Ask. The file list or walkthrough opens over the diffs on `--surface`. The threads under lines and Ask Claude (in a wide review session too, while the context rail is hidden) are sheets under the diffs: `--surface-raised`, a 1px `--line` edge, `--radius-2`, `--space-3` from the edges, at most half the height; the thread sheet's head is the first comment's avatar, author and `line n`, then "n of m threads ▴" in `--fg-2` at the right.
- Teammate's thread on a pull request (board V-PR): a card on `--surface-raised` with a 1px `--line` edge and `--radius-2`; the author's avatar, the name in bold, then "in DevOps · 40m" in mono `--text-xs` `--fg-3`, the state as a pill at the end of that line; Reply under the text.
- **Draft comment** (anything Claude wrote for you to send): 1px dashed `--accent` edge, header the Spark and "Suggested comment" in bold UI `--text-sm`, then "· draft, only you see it" in `--text-xs` `--fg-3`, the text in `--fg-2` `--text-sm`, buttons from the left: Add to my review (primary, A), Edit (E), Discard (quiet, X). In a unified diff it starts where the line's code does, and a 6px `--accent` dot (`--dot`) marks its line at the left of the numbers, where the line's + shows.
  - Folded (under its line, until it is the current one): one line in the same dashed edge, `--space-1` `--space-3` in: a 12px Spark, "Suggested comment" in bold UI `--text-sm`, then the start of its text in `--fg-2`, cut with an ellipsis; `--surface-high` on hover, no buttons or key chips. A click opens it. Nothing animates.
  - Gutter mark: a 12px still Spark at the left edge of the line it is about, in a `--space-4` column every row of a teammate's pull request keeps free, so it never moves the line and the + has its own place beside it.

### Chat text

- Claude's Markdown in the chat: `--text-md` / `--leading-read`, `--fg`, at most `--chat-text` wide (code and tables may be wider); headings weight 700 at `--text-lg` (first and second level), `--text-md`, then `--text-base`; links `--accent`; blocks `--space-3` apart. List marks are `--accent`; a quote is `--fg-2` behind a 2px `--line-frame` edge; a table is `--text-base` with a `--line` rule between rows and its head in `--text-sm` weight 600 `--fg-2`. Elsewhere (PR comments, the subagent viewer, the preview) Markdown is `--text-base` / `--leading-base` with headings at 600 and blocks `--space-2` apart.
- The result line: when a turn is done and its last reply opens with a paragraph of at most 100 characters, that paragraph titles the turn, on top of Claude's side: `--text-lead` weight 700, tracking −0.01em, `--text-3xl` in a chat 960px wide or more, `--text-2xl` when the user's side is on top. It isn't repeated below. A longer paragraph, one that ends in a colon, a heading or a list stays where it is, and there is no result line. Nothing else in the chat is that large, so large text means finished.
- A link to a file that can't open says why under its paragraph, in `--text-sm` `--error`.
- Inline code: mono `--text-sm` on `--surface-high`, `--radius-1`.
- Code blocks use the **code view** (board A, [decision 0024](docs/decisions/0024-shiki-code-view.md)), the same in Claude's replies, your messages, PR comments and the preview: a 1px `--line` frame, `--radius-1`. Its header on `--surface-raised` holds the fence's language (mono `--text-xs` weight 600, `--fg-2`, "text" without one) and the line count (mono `--text-xs`, `--fg-2`), then quiet Copy, Wrap (`W`) and Open (`↵`, the large preview). The code below is mono `--text-sm` on `--surface` in `--fg`, coloured by the `--code-*` roles, and scrolls sideways inside the block until Wrap is on. In Claude's replies in the chat the block has no frame: header and code lie on `--surface-sunken`, `--radius-2`, the code at `--leading-read`. A `diff` fence tints its added lines `--added-surface` and its removed ones `--removed-surface`, and keeps their signs. Copy copies the code alone and says "Copied" or "Copy failed" for 1.5s. A Markdown block (board E) opens rendered as chat text inside the frame, `--space-2` `--space-3` in; a Preview / Source segmented control in its header switches to the source, coloured by the Markdown grammar. The large preview names the same two tabs Preview and Source; its code has the review's cursor, band and selection (DX8), without line numbers.
- Who said it: which side it stands on. Screen readers hear a "You" and a "Claude" heading, or the label of a message that isn't yours. The turn's final reply has a quiet Preview button under it, at the right; one that a stop or an error cut has none.
- A report to the coordinator (board `CO-session-done`) is the last paragraph of the answer, in the answer's own type, after "Report to the coordinator." in bold. A reply that is only the result line has no Preview above it.
- The receipt: on top of Claude's side, under the result line or what it is doing, what the turn did in up to four groups, always in this order: Changed, Ran, Asked, Read. An empty group is left out. Each stands under a `--line-frame` rule, `--space-3` in, its head `--text-base` weight 700 with counts beside it in mono `--text-xs` `--fg-2`; one more rule closes the receipt. It follows its own width: one column under 400px, two up to 720px, then a column per group, Ran 1.4 times as wide.
- A receipt's rows: mono `--text-xs` in `--fg-2`, cut with an ellipsis, after a 12px mark: `✓` in `--done`, `✗` in `--error`, the idle ring when stopped, the still Spark while running (the turn's Working holds the region's one spinner). What it came to stands at the right: a file's lines (`+18` in `--done`, `−2` in `--error`, all files' beside Changed), a test run's count ("212 passed", "2 failed") or "exit code 1" in the mark's colour, else "failed", "stopped" or, where an error ended the turn first, "not finished" in words. A count that can't be read is left out. A changed file has a mark only when it isn't done, and opens on a click; so does a surface while it is open, on the stage, which comes back if it was hidden. A subagent's row is `--text-sm` in the UI font and wraps: what it was asked, then its tool now (mono `--text-xs`), "Waiting for you" with the waiting ring, or what it came to where that is one short paragraph; its time in mono `--text-xs` at the right, and a quiet Stop over the time on hover or focus while it runs. A click opens the panel on it, and while one runs a quiet Subagents (`⇧⌘A`) stands under the rows. Agents that run without a row are counted in a line over the message box, `--text-sm` `--fg-2` after a 12px mark, with the same button. Read is a line of the first three names, with rows only for what isn't done. At most six rows, then "n more" (`--accent`, `--text-sm` weight 600); one that failed or still runs is never left out.
- Every step: "All 17 steps, in order" under the receipt, `--accent` in `--text-base` weight 600, opens the list and folds it again ("Fold the 17 steps"). A step stands between `--line` rules, `--space-2` in: the mark, its verb in `--text-base` in a column `--space-16` wide, and what it was on in mono `--text-xs`, cut at 120 characters. What Claude thought ("Thought"), and a line it wrote on its way to a later text ("Said"), stand where they happened, without italics.
- What you answered to a question stands where Claude asked it: `✓` in `--done`, "You answered" in `--text-sm` `--fg-2` and the answer in `--fg` weight 600, between `--line-frame` rules, `--space-2` in. Several answers are parted by `·`. A coordinator's proposal you started stands the same way: "You started 3 sessions".
- The user's message: `--text-md` / `--leading-base` weight 600 on their side, as typed (line breaks kept), only their ``` blocks as code blocks, which scroll inside the side. A `! <cmd>` message is mono `--text-sm` / `--leading-base` weight 600. Pasted images stand `--space-4` under the words, thumbnails with a `--line-frame` edge, `--radius-2`, that open the image viewer, a dialog sized to the image.
- A link or a button in the text on the user's side (Details, "2 more paragraphs") is `--fg` and underlined: `--accent` on `--pick-surface` is 4.01:1 in Latte.
- A `! <cmd>` result stands under its command on the user's side: mono `--text-xs` / `--leading-base` in `--fg` on `--surface-raised`, 1px `--line-control` edge, `--radius-1`, inset `--space-2` `--space-3`; "(no output)" when empty. Past `--output-h` the output scrolls. A failure adds `✗` and its reason (exit code, stopped, did not finish) in `--error`, and the edge turns `--error`.
- A reply from a surface: behind a two-rule `--primary` line, `--space-3` in and `--space-1` apart, what it is on ("Your note on Receipt, before and after", the surface's id where its title isn't known) in `--text-sm`, what the user picked or wrote as their message is, and Details, which opens all that Claude got in a box like a command's.
- A turn that ended early says so on top of Claude's side in `--text-xl` weight 600, over the receipt and what Claude had written, which stays where it was cut. A stop: "Stopped before an answer", left out once the first paragraph of an answer was whole. An error: a band from edge to edge of that side on `--error-surface` behind a 2px `--error` edge, `--space-4` `--space-6` in (`--space-3` `--space-4` in a narrow chat), `--space-2` between its lines. It holds what happened ("Claude stopped halfway. The API was overloaded."), the error's own text in mono `--text-sm`, what the user can do in `--text-base`, and Rewind to here (secondary). All its text is `--fg`. A session that stopped has the same band (`StoppedBand`, boards `CO-stopped` and `CO-session-ended`) on top of the turn it was in, or in a row of its own when no turn was: "The session's process ended.", or "The coordinator stopped. The request failed three times."; the error; what it leaves or what goes on without it; and Start it again (secondary, `R`) in place of Rewind to here. One whose folder is gone (board `CO-folder-gone`) has where that was in the error's place, Make the folder again (primary, `R`) and Archive (secondary, `⌘⌫`) in a row `--space-2` apart, and no receipt under the band.
- Notices (what the session itself says, such as why Claude Code stopped) are centred `--text-xs` in `--fg-2`.

### Chat log

- In two sides ([decision 0046](docs/decisions/0046-chat-in-two-sides.md)), a row per turn, oldest first. What is the user's stands on `--pick-surface` at the left, `--chat-mine` wide: 31% of the chat, at least 168px and at most 320px. What Claude did stands at its right on `--surface-raised`. Text on the user's side is `--fg`, lesser text too: Latte's `--fg-2` is 4.37:1 on red's `--pick-surface`.
- Rows are parted by a `--rule`, `--line-frame` on the user's side and `--line` on Claude's. Inset `--space-6`, `--space-4` between what is the user's and `--space-3` between what is Claude's.
- The sides follow the chat's own width, not the window's. In a chat 540px wide or less the user's side moves on top of Claude's, inset `--space-3` `--space-4`.
- The user's side sticks to the top while a long answer scrolls, so how the turn goes and Stop stay in view. It is never taller than the chat (half of it when the chat is narrow): past that, their words scroll inside it.
- A message on the user's side that isn't theirs ([decision 0073](docs/decisions/0073-moonvane-can-say-something-to-a-session.md)) stands on `--surface-high`, never `--pick-surface`, with everything of its turn on that side. Over it is who wrote it and what it is, "COORDINATOR · BRIEF": mono `--text-xs` weight 600, caps, `--fg-2`, `--space-1` above the words, which are weight 400. What the user adds to its turn stands under "YOU" in the same label, in their own weight 600. What Claude does in that turn is `--space-4` apart. Its folded row is on `--surface-high` too and starts with "Coordinator · brief:". Rewind to here and Copy are in its right-click menu and take no room under it until the keyboard reaches them. A message a coordinator sent under the user's word (board `CO-session-asked`) has the label "COORDINATOR · DECIDED WITHOUT YOU", and `--space-2` under its words the line `Your word: “#4211 goes first if two collide”` or `Standing rule: go on after a restart`, in `--text-sm`, weight 400, `--fg-2`; its folded row leaves that line out. When the user took it back (board `CO-session-taken-back`), what MoonVane says then has the label "COORDINATOR · TAKEN BACK AT 12:12". A coordinator's wake has the label "MOONVANE WOKE IT" and is a button: "08:58 · #4220 ended a turn", with "and 2 more" underlined in weight 600 when there are more. It opens every fact under itself, `--text-base`, `--space-2` apart, each under its time in mono `--text-xs` `--fg-2`, and "Show less" folds them. Its folded row starts with "MoonVane woke it:". What MoonVane tells a session you started again has the label "MOONVANE" and says only "You started it again at 13:47."; its folded row is "MoonVane: You started it again at 13:47." Your task in a session brought home from claude.ai (board `CL-told`) is yours, so it stands on `--pick-surface` in weight 600, under the label "YOU · ON CLAUDE.AI". "What else this session was told" is a line of its own under it, as "Show all" is, and opens the rest `--space-2` below in weight 400, `--fg-2`.
- The user's words show their first paragraph, at most 8 lines (2 in a narrow chat); an underlined `--text-base` weight 600 button under them opens the rest ("2 more paragraphs", or "Show all") and folds it again ("Show less").
- Notes attached to a message (`src/renderer/chat/NoteCard.tsx`, drawn in [*Quote text in a session*](https://claude.ai/artifact/WYf52v3f4bzGxpB4kLvyj9)) stand under its words, `--space-2` apart, one to a row: `--surface-raised`, a `--rule` `--line-control` edge, `--radius-2`, inset `--space-2`. The number is a `--space-4` disc in `--primary`, mono `--text-xs` weight 600 in `--on-primary`; beside it what the note is about in `--text-sm` `--fg-2`, then what the user wrote in `--text-base` weight 600. Folded, the quote is one line and the note two; the button that opens the words opens them too. A folded turn's row says the user's words, never the quote.
- A question about lines (`src/renderer/chat/AskedPlace.tsx`, board `AQ-chat`) stands on your side as the place in mono `--text-xs`, a link in `--fg` since Latte's `--accent` falls under 4.5:1 on `--pick-surface`, then your words, then *Show the 3 lines* as the button that opens folded words; the code opens over that button in the code view. They stand `--space-1` apart.
- Notes on the conversation (`src/renderer/chat/NoteLayer.tsx`, boards `QT-*`) are written over it, so nothing in it moves. Under the last line of what is selected (`--code-selection`), over the first when there is no room, stands a card with an arrow at the text, `--space-2` away: `--surface-high`, a `--rule` `--line-control` edge, `--radius-2`. It holds Note (quiet, `Q`) alone, then, `--note` (340px) wide and inset `--space-3`, a field on `--surface-raised` over Add (primary, `↵`), Send now (secondary) and Cancel (quiet). An attached note's text keeps `--code-commented` and the note's number, a disc as on its card, raised past the last word. Pointing at either for 150ms shows the note in the same card with Edit (secondary) and Remove (quiet).
- Notes that wait in the message box stand with the pasted images, 80% of `--note` wide, as they do once sent but side by side and with ×. The one you point at, there or at its mark, has a `--focus-width` `--pick` outline, and its text `--code-selection`.
- What waits on you and Phase done aren't in the log but in [a band under it](#what-waits-on-you). The log follows new output only while the reader is within 48px of the bottom.
- An empty chat is a sky instead of two sides ([Empty state](#empty-state)).
- The user's message has Rewind to here (secondary) and Copy (quiet, in `--fg`), `--space-2` apart, in a row under its words on hover or focus, always under a coarse pointer. Under a `! <cmd>` with output they lie over the top of the output instead, on `--pick-surface`. "Copied your message", or why it couldn't, stands under them.
- While a turn runs, under the user's words behind a `--line-frame` rule: the 16px working Spark (the chat's one spinner), "Working" in `--text-base` weight 600, the time since the turn started, and Stop (secondary, `Esc`), which wraps under them where the side is narrow. On top of Claude's side, in `--text-xl` weight 600: what it is doing, in the command's own description where it has one ("Running the tests"), else "Running Bash", "Writing" or "Thinking".
- While something waits on you, in the same place: a 16px waiting ring, "Waiting for you" in weight 600, and how long and what for under it ("5 min, to run a command", "2 min, with a question").
- Once it is over, in the same place: a 16px ring (done, idle for a stop, or error), "Done in 14 min", "You stopped it" or "Ended with an error" in weight 600, and when under it (`10:19`, or `10:11, after 6 min`). The time says "yesterday" or the date when it wasn't today; a wait before Claude Code went on by itself doesn't count. Left out where the times aren't known. A coordinator's newest turn that is done says "Asleep" there with the idle ring and "since 08:58, until something happens", or "Waiting for you" with the waiting ring and "2 min, on #4211's card", or "no rule lets me restart a session" once one of its sessions has stopped. A session a coordinator started whose newest turn ended with a question says "Asked you" with the waiting ring and "1 min ago, in the chat" (board `CO-session-asked`). A session whose newest turn is about a message the user took back says "Waiting" with the idle ring and "for a word from you". In a session that stopped, "Ended with an error" has when it stopped under it, "13:45, after 14 turns".
- An older turn is one row, and all of it a button (`src/renderer/chat/FoldRow.tsx`), inset `--space-3` `--space-6`: your words in weight 600 on your side (mono `--text-sm` for a `! <cmd>`), and on Claude's a 14px ring for how it ended (none where that isn't known), what came of it in weight 600, and its facts under that in `--text-sm` `--fg-2` ("7 steps, 3 min, 2 files changed", and in a coordinator's session " · it asked in the chat" where it ended with a question). Your words and what came of them are at most two lines each. When it ended is at the right in mono `--text-xs` `--fg-2`, with "yesterday" or the date under it when it wasn't today. What came of it is the result line, else how the reply opens, else how the turn ended ("Stopped before an answer"); of a `! <cmd>`, "Your command ran" or "Your command failed", and "You ran a command" where that isn't known. A turn that a session of a coordinator stopped in says "The session's process ended." with "14 turns in · 3 files not committed" once you started it again. One in which a coordinator decided something says "decided twice without you" in place of its facts, one in which it asked you something itself "You answered at 13:22: #4220 first", and one that a session waiting for you woke the same, or "You replied at 12:44". Hover underlines the words. In a narrow chat your words and the time stand over the rest, inset `--space-2` `--space-4`.
- Opened, the turn stands in full under its row, which then says only "Fold this turn", underlined, on your side.
- Landing on the newest turn leaves up to two folded rows over it, when they take less than a third of the log.
- While you read older turns, what ends or waits under them shows in a strip over the message box, across both sides: a 2px rule in the state's colour over its surface (`--done-surface`, `--error-surface`, `--waiting-surface`, and `--surface` under `--line-frame` for a stop), a 16px ring, "Done 10:19" (for a `! <cmd>`, "Your command failed") in weight 600, what came of it in `--fg-2` cut with an ellipsis, and Jump to latest (secondary). The message box is one line under it.
- The New plan sheet (boards `PN-goal` to `PN-own`, `src/renderer/new-plan/`) opens on the goal, as wide as a dialog (`--dialog`) and as tall as what it holds: a mono caps label over a box of at least 96px in `--text-md` on `--surface` in a `--line-control` edge. While Claude drafts, the goal is plain `--text-base` over the working spinner with its words and time. With a plan it has the handoff sheet's frame: the file and "4 phases · 10 steps" in mono `--text-xs` over the plan on `--surface` in a `--line-control` edge, and the chips of its first session on the right. The plan reads as text until you type in it, as a handoff does: its name in `--text-lg` 700, then each phase between `--line` rules, inset `--space-3` `--space-2`, with its number in mono `--text-sm` `--fg-2`, its name in weight 600 and its steps in `--text-base` beside empty 12px boxes, indented `--space-6`. The phase you are in lies on `--pick-surface` with `--radius-1` and no rules, and has the row "Add a step" and quiet Up, Down and Remove. The goal heads the right side and scrolls past a quarter of the window's height; the side scrolls too when it doesn't fit over the foot. Under the plan, a one-line box in `--text-sm`, `--control-md` high and up to four lines, stands beside its secondary button. While Claude changes the plan, its lines are `--fg-3` and no phase is lit, with the working line over that box; after it, a phase has a New or Changed pill (`--info` on `--info-surface`, 600 `--text-xs`, `--pill-h`) at the right of its name, and what Claude did stands over the box in `--text-sm` `--fg-2` with a quiet Undo the change. Before a plan with text is discarded or replaced, or an undo takes your own edits, the foot asks, with Discard, Replace it or Undo it (quiet) and Keep writing (primary, Esc).
- A session started from a handoff has a strip over its chat, across both sides, that stays while the turns scroll (`src/renderer/handoff/HandoffBanner.tsx`): `--surface` over a `--rule` `--line` hairline, the two-phases mark in `--accent`, "Started from the phase N handoff" in `--text-sm` bold over the file, its size, the session and when in mono `--text-xs` `--fg-2`, then Open (quiet), Ask phase N, and Edit and Stop when it started on its own. In a narrow chat the buttons take their own line when they don't fit.
- Ask phase N is a turn of its own after the newest (`src/renderer/handoff/AskPhase.tsx`): "Asked phase N's session" in `--text-sm` by the mark over your question in `--text-md` weight 600 on your side, a field with Ask and Cancel until it is sent; "Phase N" in bold and "a fork · session N stays as it was" in `--text-sm` `--fg-2` over the answer on Claude's, then Add to this chat (secondary) and Dismiss (quiet). In History's preview it is a block in one column, a `--rule` `--line` edge, `--radius-2`, inset `--space-4`.
- A message sent while Claude works waits over the [message box](#message-box). Sent into the running turn, it joins the user's side of that turn.

### Empty state

- A view with nothing in it (boards *F-Empty-…*): a picture, one line in the view's words, and the action that fills
  the view, centred, `--space-3` apart, with `--space-12` above and below. `<EmptyState scene line>` in
  `src/ui/components/EmptyState.tsx`; the sidebar's no sessions yet uses its `<EmptyPicture>` alone.
- The picture is the still Spark on a `--pick-surface` halo in an abstract scene drawn on a 120 × 80 grid:
  `--line-frame` strokes, 1.5 units wide (`--stroke-3`) with round ends. Never a letter, never the "å". It is decorative
  (`aria-hidden`): the line says what it means. It never moves, since an empty view is waiting.
- The line is `--text-base` in `--fg-2`. The action is a secondary button with its key chip (New session, ⌘N).
- Scenes: *calm*, the Spark over still water (Needs you with nothing waiting or nothing under a chip, DevOps with nothing yours, a stage with no surface); *sessions*, the Spark over three idle
  rings (the sidebar with no sessions yet, a coordinator's overview before it has started one); *pulls*, two branches meeting at the Spark, their ends filled (Pull
  requests with none open, a coordinator with nothing to land); *signed-out*, the same branches dashed with hollow ends (Pull requests and DevOps before Azure
  DevOps is signed in, and DevOps when the first read failed); *same*, old and new lines side by side and alike (Review with no changes); *back*, a circle
  that comes round to where it began, the Spark inside and no halo (a session that didn't start, over Start again); *failed*,
  a `--error` cross on the halo over *calm*'s water in dashes, without the Spark ([a view that couldn't be shown](#a-view-that-couldnt-be-shown)).
- **An empty session** (board `CT-state-empty`, `src/renderer/chat/EmptySession.tsx`) is a view of its own: a sky on `--pick-surface` that scrolls as one, its content at most `--composer` wide, inset `--space-8` (`--space-4` in a chat 540px wide or less). All its text on the sky is `--fg`.
  - The sky is drawn on a 700 × 480 grid and scales with the content. The Crescent Vane is the moon, on a `--hill-1` disc with 24 `--line-control` ticks; the message box covers its foot. Each earlier session in the folder is a `--fg` star: the newest six joined by a `--rule` `--line-control` line, the newest of all in `--accent` with a ring and its name and age in `--text-xs`, and up to twelve more loose. `--fg-3` specks are there without any session.
  - "What's next in shop-web?" (the folder's name) in `--text-lead` weight 700, tracking −0.01em, the path and branch in mono `--text-xs`, then the [message box](#message-box), two lines tall at rest. [What waits on you](#what-waits-on-you) stands between them, as wide as the box, with `--radius-2`, and scrolls with the sky.
  - Three starters as tiles on `--surface-raised`, `--radius-2`, inset `--space-4`, `--space-2` apart: a drawing in `--stroke-3` `--accent` lines, the name in `--text-base` weight 600, and in `--fg-2` `--text-sm` what it writes. In a narrow chat they stack, the drawing at the left.
  - Rows over `--rule` `--line-frame` hairlines: a 16px mark, a name in weight 600 over a `--text-sm` line cut with an ellipsis, and a secondary button. A row with nothing to show is left out.
  - The ground stands at the foot, `--space-16` twice tall: waves in `--hill-1`, `--hill-2` and `--surface-raised`.
  - **Home** (boards `New-session`, `New-session-folders` and `First-run`, `src/renderer/home/Home.tsx`) is the same sky before there is a session. What a session starts with stands under the text in the message box, in place of its hints, `--space-2` apart and always on one row (boards `CO-new` and `CO-where`): the folder as a secondary button with its key chip, the mode as a select, the model and where it runs as secondary buttons with a ▾, then Send at the right. In a narrow window the buttons cut their words, the folder's first. What it says of the pick stands under them in `--text-sm` `--fg-2`, with the mode and model a coordinator's sessions change to in `--fg` at weight 600 (board `CO-pick`). Where it runs says This folder or Coordinate, the second marked as a secondary button that stays on. Its menu, like the folder's, ends at Send's right edge: each way's name in weight 600, what it does in mono `--text-xs` `--fg-2` and a number chip, the picked one on `--pick-surface`, and under a rule Run as phases with P. The model's menu (board `New-session-model`) has the same place, width and rows: the model's name, what it is for and its number. Where it runs' Run as phases turns the menu into the folder's plans (board `PN-menu`): the plan strip's 14px link icon, the plan's name in weight 600, `phase 3 of 5 · Order emails` in mono `--text-xs` `--fg-2`, and a number chip on the first four; under a rule, New plan and Choose a plan file with their keys. The folder's menu is the Mocka right-click menu ([decision 0029](docs/decisions/0029-right-click-menus.md)) hung from its button, up to 480px wide: the name in weight 600, the path and age in mono `--text-xs` `--fg-2`, and a number chip on the first four.
  - The drawings are `aria-hidden`. Nothing moves while the sky waits: only as it opens, as you type and as you send ([What moves](#what-moves)).

### PR overview

- A teammate PR's Overview tab (boards *PRD-Overview*) is laid out as a [work item's page](docs/design/README.md): the whole
  title in `--text-lead` over the author's face and name, never cut, then parts under `--rule` `--line` hairlines with the
  rail at the right. A part has its name in caps in a column twice `--space-16` wide, and what it holds beside it, its text at
  most `--chat-text` wide. In a narrow review the name stands over the part.
- The parts are *Claude's summary*, *Description* (who wrote it, the text in the comment Markdown, and a quiet Show all when
  it is longer than its first lines), *Details* (a name and a value a line: the work items as links, the branches in mono,
  the age and the tags), then one per step, *Step 1 of 6*. With a walkthrough the summary is its lead, `--text-lg` at 600.
  Every step is open. The one the keys act on has its hairline in `--primary`, and only it shows the key chips.
- A pull request read without steps has *Where to look* and *What changed* as tiles: rows on `--surface-raised`,
  `--radius-3`, a `--rule` `--line` between them.
- The rail is 300px wide until it is [resized](#divider), on `--surface-raised`, in this order: the tab's one primary button
  with its file under it, Your review (the progress bar over files viewed, minutes left, comments and your vote, a line
  each), Policies (whether it's ready in 600, then a ring and a name each, with *not met* or *waiting* in words) and
  Reviewers. An empty section is left out. In a narrow review it is a band in columns between the title and the parts.
  Finish review in the header is secondary here, and once every file is viewed it is the rail's primary button.
- The review's head is one row, `--space-12` tall, on all four tabs: the way back, the number, the tabs, the progress (not on
  Overview, whose rail has it) and Finish review. The title is in the window's bar, and whole at the top of Overview. Under
  1040px of its own width the head leaves the progress out, and under 820px the tabs have a row of their own.
- From 2040px of its own width, room for three code columns, the parts stand in at most three columns (each at least
  `--dialog` wide, `--space-8` apart): the first three beside each other, then the steps.
- Where the review stands is one note across the top of the tab, a 600 title over a line of text with its button at the
  right: `--surface-raised` while Claude reads, `--error-surface` when that failed, `--pick-surface` for a new push and
  `--done-surface` once every file is viewed. A step says *read* with the done ring, or *changed since you looked* with a
  dot in `--accent`. Files and drafts are rows under a hairline, the picked one `--surface-high`.
- What to look at is three bars and words, never colour alone: *likely bug* fills three in `--error`, *worth asking* two
  in `--waiting`. A step has it in a box on `--error-surface` or `--waiting-surface`. In the pull request list three outlined bars in `--fg-2` stand before
  why Claude couldn't read a push.
- The step's code is a box on `--surface-raised` under its path and Comment (C): the diff's own rows with one number a
  line, wrapped as in Files. Claude's notes sit under their line on `--pick-surface`, in the text font.

### What moves

Something moves in the chat only when Claude or you did something, once, and never while a card waits on you. What a chat already holds when it opens just stands there; only the moon of an empty session rises. New text and steps are there at once and never wait for a move to end. Coming in eases out, going away eases in, and what goes from one place to another eases both ways; transform, opacity and clip only, and one scroll. With reduced motion nothing moves.

| What happens | What moves | How long |
| --- | --- | --- |
| An empty session opens | The moon rises 40px into the sky | `--motion-rise` (600ms) |
| You type in an empty session | The moon's vane sways on its pivot, one sway at a time | `--motion-sway` (2.8s) |
| You send the first message | The moon flies to the Spark beside Working and becomes it, and your colour draws back to your side. Without a Working line the moon fades out (`--motion-rise`) | `--motion-send` (400ms) |
| Claude takes a step | Its row in the receipt, and a new group, fades in 6px up | `--motion-step` (250ms) |
| A count or a result in the receipt changes | The new words fade in 4px up in place of the old | `--motion-state` (200ms) |
| Something comes to wait on you, or a phase is done | The band slides out of the message box, then stands still. The next card takes its place without a move | `--motion-band` (320ms) |
| You answer the last one | The button presses in, and the band slides back into the message box | `--motion-step` (250ms) |
| The turn ends | The done ring, or the error's, comes in for the Spark and the words beside it fade in 4px up. The result line, or the error's band, opens downwards from the line that said what Claude was doing, and the receipt moves down with its edge, unless the log follows its end and so keeps the receipt where it was | `--motion-band` (320ms), the ring `--motion-step` |
| You stop Claude | Stop presses in, the idle ring comes in for the Spark, and the text stays where it was cut | `--motion-step` (250ms) |
| You send while Claude works | The queued message slides out of the message box | `--motion-band` (320ms) |
| Your next message goes in | The finished turn closes to its row, and the new turn rises with its edge | `--motion-band` (320ms) |
| The newest turn ends, or comes to wait on you, under what you read | A strip slides out of the message box. Your place doesn't move | `--motion-band` (320ms) |
| You press Jump to latest | The log scrolls to the newest turn in the browser's own smooth scroll, which your wheel stops, and the strip slides back | The browser's, the strip `--motion-step` (250ms) |

### What waits on you

- A band across both sides of the chat, between the log and the message box, so it is in view wherever the log is scrolled: an approval, a question, folder trust, or hand off or compact. `--waiting-surface` with a 2px `--waiting` rule on top, inset as the message box. It slides out of the message box and back ([What moves](#what-moves)); nothing in it moves.
- One at a time, oldest first. Its head: a 14px waiting ring, "Claude is waiting for you" (or "Claude has a question") in `--text-sm` weight 600, and at the right in mono `--text-xs` `--fg-2` how long it has waited, or the question's header (`Old receipts · 2 of 3`), then "2 more waiting".
- Under it the question in `--text-lg` weight 600, the command or folder in a mono `--text-sm` box on `--surface-raised`, the note, then the answers: right-aligned with the primary last, a quiet one (Review this turn) or Remember at the left. Deny… swaps them for a note field, Back and Deny (`↵`).
- An edit shows its change in place of that box, as every card for one does (`Change`): a `--line` frame on `--surface`, a mono `--text-xs` head with the path and the `+n −n` counts, then the lines in mono `--text-sm`: number, sign and text, on `--removed-surface` and `--added-surface`. Past 12 lines a quiet *Show all n lines* closes it.
- A question's options and its Other field are on `--surface-raised`, two side by side, or one to a row in a chat 540px wide or less. The picked one's edge is `--primary`, two rules wide. They have no number chips: 1 to 9 pick in Needs you only.
- At most 60% of the chat's height, and less in a chat too short to leave the message box its room. Past that the band scrolls as one, and its answers stay at its bottom. The next card starts at its top, and for half a second takes no pointer click, so a double-click on Allow can't answer a card you haven't read. A handoff banner over it is one line, without the file and its size, in a chat 480px tall or less, or 540px wide or less.
- A coordinator's own question (board `CO-conflict`) is the same band with "The coordinator has a question" in its head. While one about a conflict waits, the turn above ends with the caption "From the merge forecast at 13:20 · nothing is pushed", which leaves out its second half once something is.
- A coordinator's proposal has no rows and no Deny here: the [rows](#rows-of-a-coordinator) stand in the turn above, and the head says "The coordinator is waiting for you".
- What a cloud session pushed after it was brought home (board `CL-since`, `src/renderer/cloud/FromCloud.tsx`) stands in the same band after everything that waits on you, and not while Claude works. Its head is "From the cloud" with no ring, then the title, what the worktree lacks in `--fg-2`, and the answers at the left: Get them (primary), Show the cloud session (secondary) and Not now (quiet). The message box under it stays whole.
- While it shows, the message box is one line, with no hints. Under a proposal and a coordinator's own question it keeps the whole box, since what you want instead goes there; shell mode and waiting images (in a chat over 480px tall) keep the whole box.

### Message box

- A band on `--pick-surface` under both sides of the chat, inset `--space-4` (`--space-6` at the left; `--space-3` `--space-4` in a chat 540px wide or less). It never scrolls with the log. The box: `--surface-raised`, 1px `--line-control` edge, `--radius-2`, its text `--text-md` / `--leading-base`, one line tall and growing to `--composer-h`, then the text scrolls. Focus in the text is the 2px `--focus` outline round the box. Placeholder "Message Claude" in `--fg-3`, with the `⌘L` chip at the right while the box is empty.
- Inside the box, under the text: hints in `--text-sm` `--fg-2` (`/ commands`, `! shell`, `↑ earlier messages`, `paste images`; a narrow chat leaves out the third), and Send (primary, `↵`) at the right, off while there is nothing to send. In shell mode (`!` first) the text is mono `--text-base`, the edge and outline are `--waiting`, the hint says what will happen, and the button is Run (`↵`). With an image attached the line goes to Claude as a message, so the box stays out of shell mode and leaves out the `! shell` hint.
- Messages sent while Claude works stand over the box, oldest first: a dashed 1px `--line-control` edge, `--radius-2`, "Queued, goes in when Claude finishes" in `--text-sm` over the words in `--text-md` weight 600 (at most 2 lines), and Delete (quiet) and Send now (secondary) at the right, under the words in a chat 360px wide or less. Together they scroll past `--composer-h`. In a chat too short for all of it the queued messages shrink first (down to about one of them; while a card waits in a chat 480px tall or less, each is one line of its words, Delete and Send now, without the edge), then the text (to one line), then the images, which scroll, so Send stays in sight. While a card waits in a chat that short, the images stand beside the text instead, one `--control-md` tall and still uncropped, and the hints are left out, so the start of the card's command shows. In a chat 360px wide or less they are at most `--control-md` wide too, and the `⌘L` chip and Attach files give them their place.
- What didn't go through, such as an image or a request the session refused, is said over the box and the queued messages: a refusal until the user's next request, an image problem until they change the images or send; in a short chat it shrinks to a line and scrolls: `--text-sm` `--error` words on `--error-surface`, 1px `--error` edge, `--radius-1`.
- In a stopped session the box stays as it is: what you send starts the session again and goes in as it runs.
- Where the box takes files (a session's and a coordinator's chat), Attach files (quiet) stands first in the foot, before the hints, whose last says `paste or drop files`. In a chat 360px wide or less the hints are left out beside it, so Send stays in sight, and a one-line box leaves out Attach files too, so the text keeps its width; pasting and dropping still attach. An attached file waits under the text after the images as a chip: `--control-md` tall, 1px `--line-control` edge, `--radius-1`, on `--surface`, its name in `--text-sm` weight 600 cut with an ellipsis, its size in `--fg-2`, and a quiet `×`. The sent message shows the same chips without size or `×`, `--space-4` under the words, the full path on hover.
- Pasted or dropped images wait in the box under the text, uncropped and at most twice `--space-12` wide and tall (`--line` edge, `--radius-1`), each with a quiet `×` beside it to remove it. One opens in the image viewer with Pen and Arrow (a segmented pick), Undo, Cancel and Done in its bar; its lines are Send feedback's: `--pick`, two rules wide. A problem (wrong type, too many, too large) is said in words, never dropped silently.
- The slash command menu opens above the box: a popover (`--surface-raised`, 1px `--line-pop`, `--radius-2`) as wide as the box, rows of `/name` in mono, the argument hint and description in `--fg-2`; the highlighted row is marked as in every [list the keys move through](#dialog).

### Dialog

- `--scrim` behind; `--surface-raised`, 1px `--line-pop`, `--radius-2`. A header bar of `--bar-h` with a `--line` rule under it, and Close (`Esc`) at its right.
- Dialogs are `--dialog` wide. The file preview is the exception: it fills the window but for a `--space-8` margin.
- **Run a phase** (board `PN-run-here`, `src/renderer/session-menu/RunPhase.tsx`) has the handoff sheet's head and foot at `--dialog` wide, under mono caps headings. Its two picks, the plan and where to run it, are lists of radio rows in one 1px `--line-control` frame, `--radius-1`, on `--surface`, a `--line` hairline between rows and the picked one on `--pick-surface`. A plan's row is the Run as phases menu's; a place has a `--ring-md` dot, with a `--space-1` `--pick` ring when picked, its name in weight 600 and what it means in `--text-sm` `--fg-2`. A place that can't be picked has its name in `--fg-disabled` and says why instead. New plan… and Choose a plan file… are quiet buttons side by side, `--space-2` apart. Run in (`src/renderer/session-menu/RunIn.tsx`) also stands in the New plan sheet's side when it opens from a session, between the goal and what phase 1 starts with.
- Send feedback fills the whole window with no margin or edge, since it shows that window: the screenshot beside a
  `--pr-preview` panel. Its marks are `--pick` edges with numbers in `--control-sm` circles of `--primary`, and a
  mark's note is a popover `--inspector` wide.
- A tab's name never takes a second line, in any view: `src/ui/components.css` says so for every `role="tab"` and segment. A strip that doesn't fit moves whole tabs to its next row (the palette, the shortcuts sheet); a name someone else wrote is cut with an ellipsis (a session, a surface). Only the tabs inside a surface wrap, since Claude writes them at any length.
- Tabs inside a dialog are a segmented control: a 1px `--line-control` edge, `--radius-1`, tabs `--text-sm` in `--fg-2`, the selected one filled `--surface-high` in `--fg` weight 600.
- A list the keys move through while focus stays in a field (the palette, the `:` line, the slash command menu, the people `@` lists) marks the highlighted row with a `--surface-high` fill and a two-rule `--pick` edge on its left, so it shows in Latte too, and scrolls the least way that keeps that row in sight.
- The palette's pull request rows start with the id (`!1482`) in mono `--text-xs` `--fg-2` before the title, as Pull requests and the breadcrumb write it (board F *6*). Once there are any, the search's end says what its prefix finds (`! PRs`) in `--text-xs` `--fg-3`, as the placeholder is.
- In a pull request's review (⌘P), the palette's rows are one line each. They start with the file's A (`--done`), M (`--waiting`) or D (`--error`), or a symbol's mark (`ƒ` for a function, else its kind's first letter, with the kind in words for screen readers), in mono `--text-xs` weight 600; the letters the search matched are `--accent` weight 600 and underlined; and at the right, in mono `--text-xs` `--fg-2`, stand the file's folder and chapter (`src/payments · ch 2`) and its +n −n in `--done` and `--error`, or the symbol's `new` or `changed` and its `path:line`. Its search starts with the title bar's search icon and ends with the ⌘P chip, and a foot over a `--line` hairline lists its keys, `@ symbols` and `: go to line` in mono `--text-xs` `--fg-3`.
- A list in a dialog that can outgrow it, such as the shortcuts sheet's, scrolls on its own below the dialog's fixed top, and draws its scrollbar always: `--space-2` wide, a `--line-control` thumb with `--radius-1`, so a long list shows there is more below.

### On a phone

The page MoonVane serves to a paired iPhone (boards `PH-*`) uses the same role tokens as the window.

- **Type:** the page's root text is 16px where the window's is 13px, so every step of the scale is 16/13 of its size there. iOS zooms in on a field with smaller text.
- **Controls:** the touch sizes in [*Space, size and shape*](#space-size-and-shape): 48px for a button or a field at the bottom, at least 48px for a row, 36px for a link in the top line.
- **Page:** `--surface`, `--space-4` at the sides, `--space-3` between its parts, and the space iOS keeps for its bars outside it. A card's buttons stand in a bar at the bottom over a `--line` hairline, `--space-3` apart, the primary at the right.
- **Rows:** in one `--surface-raised` frame, `--rule` `--line`, `--radius-3`, a hairline between them: the status ring (the working spinner while it works), the name in weight 600, one line of `--text-sm` `--fg-2` that is cut, and the time at the right.
- **An answered row:** the done ring, what you said and `goes in 6 s` as its line, and Undo as a link at its right (board `PH-answered`).
- **The card that asks for notifications:** a frame as the rows', `--space-3` inside, its title in weight 600 with a `--text-sm` line under it, and two 48px buttons, `--space-3` apart (board `PH-notify`).
- **Links:** the way back, Open the session, Undo and Turn on notifications are `--accent` weight 600, 36px high. The top line stays while the page scrolls under it.
- **Words:** yours at the right on `--pick-surface`, `--radius-2`, at most 85% wide; Claude's across the page in `--leading-read`. What the session does now stands under them in `--text-sm`, `--working` while it works.
- **Choices:** one under the other, at least 48px high, a `--rule` `--line-control` edge and `--radius-2`; a picked one has a `--pick` edge on `--pick-surface`. A recommended option wears a `Recommended` pill beside its title (`--pick-surface`, `--rule` `--accent` edge, `--fg` text, `--radius-full`) and is never preselected.
- **Command:** mono `--text-sm` on `--surface-sunken` with a `--rule` `--line-control` edge, `--radius-2`. It wraps and is never cut, since you approve what it says.
- **Can't reach the computer:** a band on `--error-surface`, `--radius-2`, its first sentence in `--error` weight 600.

## App icon and Dock

- **Icon:** the Crescent Vane, mauve crescent and sky vane on a Mocha `base` squircle (gradient base → mantle, 1px inner edge). The Latte variant puts the Latte-mauve crescent on Latte base and is the icon's light appearance on macOS 26. A 1024px master on the macOS grid: 824px body, 185px corner. The menu bar uses a one-colour template Crescent Vane, with a dot at its lower right while something waits: the count is in its tooltip, since a number beside it makes it wider and macOS hides an item that no longer fits. The icon does not borrow Anthropic's Claude mark. The files are in `assets/icons` (master SVG and PNG, Latte, `icon.icns`, the four Dock states at 512px in Mocha and in Latte (`-latte`, the Latte state colours), `trayTemplate.png` and `trayWaitingTemplate.png` at 16 and 32px), made by `npm run icons` from its geometry (`src/ui/spark-geometry.ts`); set `CHROMIUM_PATH` if Playwright's own Chromium isn't installed.
- **Menu bar:** the Crescent Vane, with a dot while something waits and the count in its tooltip. A click opens the answer panel under it: the oldest waiting card, answered in place, then a row for each thing that waits and isn't a card (its kind and what it is about in mono `--text-xs`, over what it says), with how many more wait and Open MoonVane. Its menu (right-click on macOS, the only menu on Linux) lists every waiting card with its one-click answers; an approval whose command is cut there has none, and opens in the window.
- **Dock state:** macOS draws the Dock badge itself (its red circle, text only), so the *kind* of state goes in the icon and only the *count* goes in the badge. The icon never animates.

| State | Dock icon | Badge | Bounce |
| --- | --- | --- | --- |
| Idle | Mauve star, sky moon | none | no |
| Waiting | Star and moon peach | count of open items | once, informational, when an item opens unseen |
| Working | Moon blue | none | no |
| Done | Moon green, until the window is focused | none | no |

  With several sessions, the icon shows the most urgent: waiting, then done, then working. Unsigned builds get no notifications (`docs/architecture.md`), so this is the "needs me" signal until there is a signed app.

## Checking a change

- Check every text pair against the contrast table above in both modes; Latte has the least margin.
- Screenshot light and dark at 1440×900, and the Dock icon at 128, 64 and 32px.
- Compare against the matching board on the [MoonVane redesign canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC) (views, Spark spinners, icon) and the Mocka board on the [visual directions canvas](https://claude.ai/artifact/VHtwGnJyob4KR7wgnivvqz).
