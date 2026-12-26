# DSL surfaces

The primitives, actions, AG-UI events, tools, storage files and reply format for MoonVane's native DSL surfaces
([decision 0033](../decisions/0033-agui-dsl-surfaces.md)). Sources: `packages/dsl/src/schema.ts`,
`packages/dsl/src/reply.ts`, `packages/core/src/surfaces/agui-events.ts`, `packages/core/src/surfaces/feature.ts` and
`packages/core/src/surfaces/history-store.ts`.

`tests/docs/dsl-reference.test.ts` fails when `packages/dsl/src/schema.ts` adds or removes a primitive or action verb that
this page doesn't match.

## Primitives

Every primitive accepts the universal modifiers `id`, `gap` (`none`, `xs`, `sm`, `md`, `lg`), `pad` (`none`, `xs`,
`sm`, `md`, `lg`), `tone` (`neutral`, `accent`, `ok`, `warn`, `danger`), `surface` (`base`, `raised`, `sunken`),
`density` (`compact`, `normal`, `airy`), `align` (`start`, `center`, `end`, `stretch`) and `editable` (boolean).

### Layout and mockup chrome

| Primitive | Props | Notes |
| --- | --- | --- |
| `frame` | `kit` (`kladler`, `wireframe`, `minimal`), `width`, `theme` (`auto`, `light`, `dark`), `source` | Device or mockup container; toolbar adds Fit/360/768/1280 viewport and Mocha/Latte toggles. `source` links it to the code it mocks up (see [Source links](#slots-persistence-and-replies)). |
| `vstack` | | Vertical stack. |
| `hstack` | `wrap` | Horizontal stack. It wraps when its parts don't fit; in a `frame` only with `wrap=true`. |
| `grid` | `cols` | Multi-column CSS grid (clamped to 1 to 6 columns). It has fewer columns where each would be under 200px, but not in a `frame`. |
| `split` | `ratio` | Two-column split container. Its parts stack when it is 560px wide or less, but not in a `frame`. |
| `bar` | `pos` (`top`, `bottom`) | Toolbar strip inside a frame or card. |
| `card` | `title`, `subtitle`, `owner` | Titled surface box; supports double-click title editing when `editable=true`. `owner` makes it a subagent's [section](#shared-surfaces). |
| `tabs` | `bind`, `items` | Leaf. Bound to a `$ui.*` variable. The arrow keys, Home and End move between them. |
| `popover` | `open`, `align` | Conditional overlay panel. |
| `divider` | | Leaf. Horizontal rule. |
| `spacer` | | Leaf. Flexible gap inside `hstack` or `bar`. |

### Content and interactive controls

| Primitive | Props | Notes |
| --- | --- | --- |
| `text` | `role` (`title`, `heading`, `body`, `muted`, `mono`), `value` | Leaf. Supports double-click copy editing when `editable=true`. |
| `badge` | `label`, `value` | Leaf. Compact status tag. |
| `icon` | `name` | Leaf. An icon from [Lucide](https://lucide.dev/icons), as are `button`'s and `row`'s `icon`. `packages/dsl/src/icons.ts` lists the names, which Claude is told; any other name shows a plain dot. |
| `button` | `label`, `icon`, `variant` (`primary`, `outline`, `ghost`, `danger`), `kbd`, `tooltip`, `disabled`, `on-click`, `href` | Leaf. Supports double-click label editing when `editable=true`. `href` opens a web page (see [Links](#links)). |
| `input` | `bind`, `label`, `placeholder`, `multiline` | Leaf. Text field bound to `$ui.*`. One line with a `label` that starts with Filter, Find or Search has a magnifier. |
| `toggle` | `bind`, `label` | Leaf. Boolean switch bound to `$ui.*`. |
| `select` | `bind`, `label`, `options` | Leaf. Select dropdown bound to `$ui.*`. |
| `slider` | `bind`, `label`, `min`, `max`, `step` | Leaf. Numeric range bound to `$ui.*`. |
| `progress` | `value`, `max`, `label` | Leaf. Says `3 of 8` over the bar. A whole `value` of a whole `max` up to 12 is drawn as steps; a finished one is green with a check. |
| `list` | `empty` | Vertical list container with empty fallback text. |
| `row` | `title`, `subtitle`, `icon`, `badge`, `kbd`, `recommend`, `on-click`, `href` | List row; clickable when `on-click` or `href` is set. `href` opens a web page (see [Links](#links)). A `list` whose rows all have `icon="help-circle"` and neither `on-click` nor `href` is drawn as numbered questions; what the user answers comes back as a comment on the row. Not in a `frame` or `each`. `recommend` on such a row is Claude's own answer, which *Do that* gives as the user's; on any other row it is a `recommend-without-question` error. |
| `code` | `lang`, `file`, `lines`, `value` | Leaf. Shiki-highlighted code block; click and Shift-click on line numbers comment on a range (`@id:start-end`); `lines=false` hides them. One line alone has none, and in a shell language it reads as a command. Without a `file`, and without a `lang` or with `text`, a folder listing is drawn as a tree: one with `├── └── │`, or an indented one whose folders end in `/`, each line one name and maybe a note after two spaces or a `#`. Its lines take comments in Comment mode by their place in the body, also with `lines=false`. What isn't clearly a listing stays code. `lang=tree` says it is one, and gives its first column to marks: `>` moved, `+` new, `-` removed, a space for the rest, so the listing itself starts in the third column. They are counted over the tree and said beside each name. The body is the positional `"""..."""` string, or `value=$data.*` (or `$ui.*`, `$item.*`) when there is none. |
| `diff` | `file`, `lang`, `lines`, `value` | Leaf. Unified diff block with Shiki highlighting and line-range comments. Its hunk heads (`@@ -12,4 +12,5 @@`) give the line numbers shown, those of the new file; a comment names the line's place in the diff. Takes its body from `value=` the same way as `code`. |
| `table` | `from`, `cols`, `sort`, `filter`, `empty`, `limit`, `link` | Leaf. Sortable, filterable table bound to `$data.*` arrays (capped at 500 rows). `link` lets each row's first cell open a web page (see [Links](#links)). A column looks like what most of its values are: a path, a number (also with a unit, `640 ms`), a status word such as `passed`, or text. A table whose columns don't fit stacks its rows. Data that is `{ "error": "..." }` instead of an array shows that text as what went wrong. |
| `disclosure` | `title`, `open` | Collapsible `<details>` section. |
| `diagram` | `value`, `label`, `bind` | Leaf. Flowchart in Mermaid's syntax ([decision 0042](../decisions/0042-own-flowchart.md)), from the positional string or `value=$data.*`: node shapes `[]`, `()`, `([])`, `(())`, `{}` and `[()]`; links `-->`, `---`, `-.->` and `==>`, with labels; chains and `&`. An `LR` or `RL` one that doesn't fit runs down instead when that is narrower. `subgraph`, styling and other Mermaid diagrams aren't supported: a static one fails validation, and a bound one shows the reason and its text. With `bind=$ui.*` each box is a button: pressing one writes its node id to that key and shows it picked, and pressing it again empties the key. |
| `drawing` | `value`, `label`, `alt` | Leaf. A picture as SVG, from the positional string or `value=$data.*` (see [Drawings](#drawings)). `label` is its title. `alt` says what it shows, for someone who can't see it; without it the surface is refused (`missing-alt`). |
| `sandbox` | `value`, `label` | Leaf. A page with its own script, as the positional string, never from `$data`, sealed off in a frame (see [Drawings with code](#drawings-with-code)). `label` is its title and is required (`missing-label`). |
| `chart` | `kind` (`bar`, `line`, `area`), `from`, `x`, `y`, `series`, `label` | Leaf. Chart over a `$data.*` array of objects (capped at 500 rows). `x` names the column under the axis; `y` names one column to plot, `series` up to three, all on one scale. Bars and areas start at zero, and a value that isn't a number leaves a gap. Pointing at a row reads out its numbers; *Show data* lists them all in a table. |
| `sparkline` | `values`, `label`, `min`, `max`, `kind` (`line`, `bar`) | Leaf. Compact SVG trend line or bar chart over numeric arrays, with the latest value and the range beside its label. |

### Workflow and reactivity

| Primitive | Props | Notes |
| --- | --- | --- |
| `surface` | `title`, `slot` (`stage`, `inline`, `pane`), `wait`, `replaces`, `feeds` | Root node. `replaces` links to a previous surface id to enable the `Previous`, `Current` and `Diff` switcher, and carries over the user's last reply to it (see [Revisions](#slots-persistence-and-replies)). |
| `state` | freeform key/value pairs | Declares default `$ui.*` state owned by the renderer. |
| `tokens` | freeform `--token "value"` entries, one value each | Scoped Mocka CSS variable overrides on the surface root. |
| `when` | `expr` | Renders children when `expr` evaluates truthy against `$data`, `$ui`, `$item` and `$index`. |
| `each` | `in`, `from`, `empty`, `limit` | Repeats children over an array (capped at 500 items), binding `$item` and `$index` per iteration. A comment on a node inside it names the item by its `$index`: `@id[1]`, or `@id[0][2]` inside nested loops. |
| `recommend` | `choice`, `confidence` (`high`, `medium`, `low`), `why`, `cost` | Leaf. Recommendation banner, which names the option by its title; `↵` or `⇧R` accepts the recommended choice on blocking surfaces. |
| `options` | `layout` (`rows`, `columns`), `mixable`, `multi` | Choice group with `1` to `9` hotkeys and optional `part` mixing. |
| `option` | `title`, `recommended`, `pros`, `cons` | Single option inside `options`. Each of `pros` and `cons` is a line with a plus or a minus. |
| `part` | `name`, `source`, `owner` | Named region inside an `option` that can be mixed across options when `mixable=true`. `source` names its file when that isn't the frame's; `owner` makes it a subagent's [section](#shared-surfaces). |
| `matrix` | `criteria`, `scale`, `scores` | Leaf. Criteria rating table across options. `scores` binds `$data.*` to Claude's starting scores, `{ [optionId]: number[] }` in criteria order; `scale` runs from 2 to 10, and a score that isn't a whole number from 1 to `scale` shows as `—`. A score the user changed says what Claude gave (`was 4`). The reply carries only the scores the user changed, with 0 for one they cleared. |
| `approval` | `tool`, `risk` (`low`, `medium`, `high`) | Approval framing container for tool confirmation surfaces. |

## Drawings

A `drawing` holds one `<svg viewBox="0 0 width height">`, and MoonVane draws it from its own list of SVG
([decision 0094](../decisions/0094-drawings-are-checked-svg.md)). It is as wide as its tile, from three quarters of its
own width, where it starts to scroll sideways, up to half again.

- **Elements:** `g`, `defs`, `use`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text`, `tspan`,
  `title` (a tooltip), `desc`, `linearGradient`, `radialGradient`, `stop`, `marker` and `clipPath`.
- **Colours** (`fill`, `stroke`, `stop-color`): a role token by its name, `none`, `currentColor` or `url(#id)`. The
  tokens are `fg`, `fg-2`, `fg-3`, `line`, `line-control`, `accent`, `on-primary`, `surface`, `surface-raised`,
  `surface-high`, `surface-sunken`, `pick-surface`, `done`, `waiting`, `working` and `error` (each also with `-surface`),
  `info`, and `series-1` to `series-3`.
- **Looks** are attributes, never `style` or `class`. `font-family` is `sans` or `mono`. Numbers and `transform` are
  plain, without CSS units or functions.
- **Ids** belong to the drawing: `href="#id"` and `url(#id)` name something in it, and two drawings can use the same ones.
- **Motion:** `animate`, `animateTransform`, `animateMotion` and `set` stand inside the shape or `g` they move, never
  straight in the `<svg>`. They change numbers, `d`, `points`, `stroke-dasharray`, `visibility` and transforms, not
  colours. `begin` and `end` are times, such as `1.5s`.
- **State:** `show="$ui.step >= 2"` draws an element only while the condition holds. An attribute can be a whole value
  from the state, as in `r="{$ui.size}"`, and words can hold one, as in `<text>{$ui.size} cm</text>`; ids, what names
  one, `viewBox` and animations can't. A value is checked each time it is drawn. One that fails is left out, and the
  reason stands under the drawing.
- **Buttons:** `on-click='set($ui.step, 2)'` on a `g`, a shape or a `text` takes the actions a `button` takes, with a
  `label` for what it is called. It is reached with Tab and pressed with Enter or Space too. A drawing from `$data` has
  no buttons, since `$data` can hold what others wrote.
- **Limits:** 100,000 characters, 40 elements deep, and 2,000 elements with each copy a `use` makes counted.

What isn't on the list is an `invalid-drawing` error with its line in the drawing, up to eight at a time. In a drawing
from `$data`, the reason stands where the drawing would.

While what a drawing shows can move, it has a button beside its title: *Pause* while it plays, *Play* when it stands
still and *Play again* once every animation has ended. With reduced motion, and while Claude writes it, it stands still,
as it is without its animations; *Play* starts it all the same. When a `show` brings another part into view, that part
plays from its start, or stands still too after *Pause*.

`SURFACE_PROMPT` has a section on drawings: when to draw rather than use a `diagram` or `chart`, how large, and the
tokens by what they are for. Claude draws 480 to 560 wide, because the stage beside the chat is about that wide.

## Drawings with code

A `sandbox` holds a page of HTML, CSS and script that Claude wrote, for a drawing that has to compute. It runs in a
frame that is sealed off from the window ([decision 0095](../decisions/0095-drawings-with-code-run-sealed.md)), and only
while *Drawings with code* is on in [Settings](settings.md#sessions). While it is off, a surface with a `sandbox` is
refused (`sandbox-off`). Turning it off counts at once, in the sessions that run too: each drawing stops, and a line in its
place says that they are off, with *Turn on*. Turned on again, each starts over
([decision 1983](../decisions/1983-off-stops-every-drawing-with-code.md)). In a session started while it is on,
`CODE_DRAWING_PROMPT` follows `SURFACE_PROMPT` and says when a drawing has to compute, and how to write one.

- **What it can reach:** nothing but itself. It has no network, no links that open, no storage and no access to the
  window. A script or picture from elsewhere doesn't load; `data:` pictures do.
- **The clipboard:** nothing in it can be copied, by the page or by you: ⌘C, ⌘X and the right-click menu do nothing there,
  since a page can change what is copied as you press the keys
  ([decision 1975](../decisions/1975-nothing-in-a-drawing-is-copied.md)). You can paste into a field. `document.execCommand`,
  `document.open` and `document.write` throw.
- **Sound:** it makes none, also after a press, and plays no video
  ([decision 1984](../decisions/1984-a-drawing-makes-no-sound-and-stays.md)). Claude is told so.
- **Going elsewhere:** a script that goes to another address, a `mailto:` or a reload too, ends the drawing. Its place says
  which address, up to 200 characters of it, and offers Start again. A link to one does nothing.
- **Comments:** they are on the whole drawing. In Comment mode it is covered, and a press anywhere on it opens the comment.
- **No page inside it:** MoonVane ends a drawing that makes an `iframe`, `object` or `embed`.
- **Its look:** MoonVane gives it the role tokens a [drawing](#drawings) has, as CSS variables with the colours showing now,
  and `--font-ui` and `--font-mono`. The page starts with no margin, on the tile's own ground, in 13px `--font-ui` and
  `--fg`. When the theme changes, the variables do, and the page gets a `moonvane-look` event, for a canvas to draw again.
- **Motion:** `moonvane.reducedMotion` is true when the user asked for less motion.
- **Size:** as wide as its tile and as tall as its content, from 80 to 900 pixels; a taller page scrolls.
- **Scrolling:** a drawing scrolls only what is inside it, never the stage. When you move to something in it with Tab,
  MoonVane brings that into view.
- **The keyboard:** it gets the keys once the user presses it or moves into it with Tab, not by `focus()` or `autofocus`.
  While it has them, the window's own keys don't act. Esc gives them back.
- **Telling Claude:** `moonvane.emit("name", payload)` does what [`emit`](#actions-and-expressions) does on a button. It
  works only in the few seconds after the user pressed something in the drawing, at most once a second, with a name of
  letters, digits, `-` and `_` and a payload of at most 2,000 characters as JSON. A second action within the second is
  dropped, and so is any in History; any other call that breaks these rules throws.
- **The surface's data:** `moonvane.onData(fn)` calls `fn` with `$data` now and each time Claude patches it. The page
  isn't started over.
- **Mistakes:** an error its script doesn't catch shows under the drawing, the first one only, with its line. Ask Claude
  to fix it sends the live action `fix-drawing` with `{ drawing, problem }`, where `drawing` is its `label`. The button is
  there when MoonVane stopped the drawing too. Until you press it Claude hears nothing, and Claude is told so.
- **Limits:** 100,000 characters (`invalid-sandbox`), 400 MB of memory, 0.8 of a processor core over time, and 10 seconds
  of slowing the whole window. An endless loop goes past the second after 10 seconds, and a short rest doesn't start the
  count over. MoonVane ends a drawing that goes past one of the last three, says so in its place and offers Start again.
- **Canvas:** the `2d` context only. WebGL and WebGPU aren't there, and a canvas counts as the drawing's own memory
  ([decision 1979](../decisions/1979-a-drawing-keeps-its-pictures-in-its-own-process.md)).

A page starts over when its text changes, and not when anything else in the surface does. Hiding the stage or looking at
another surface leaves it as it was: the stage keeps the last four surfaces with a `sandbox` that were shown in the page,
unseen, and the dock does the same with its own. It starts over when its surface is older than that, when it moves between
the stage and the dock, or when its dock is collapsed.

## Actions and expressions

Action props (`on-click`) accept calls from `ACTION_VERBS` in `packages/dsl/src/schema.ts`:

| Action | Arguments | Effect |
| --- | --- | --- |
| `set` | `$ui.<key>`, value | Updates a client-owned `$ui` field. A variable gives what it stands for where the button is, such as `$item.id` on its row, and null when it stands for nothing. A key starts with a letter or `_`; any other is rejected (`invalid-ui-key`), here and in `bind`. |
| `toggle` | `$ui.<key>` | Flips a boolean `$ui` field. |
| `emit` | `name`, optional payload | Sends an action back to Claude (immediately on non-blocking surfaces, or as the blocking reply). |
| `open-file` | `"path"` or `"path:line"` | Opens the file in the user's editor through the host bridge: a relative path inside the session's folder, an absolute path anywhere on the disk. |
| `open-review` | `"turn"` or `"session"` | Switches the session to the Review tab. |
| `copy` | `"text"` | Copies the string to the clipboard. |
| `refresh` | | Reads the surface's [feeds](#feeds) now, with no turn for Claude. On a surface without feeds it is a `refresh-without-feeds` error. |

`when` expressions (`packages/dsl/src/expr.ts`) support `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`, and the
helpers `count()`, `empty()`, `contains()` and `lower()`. Variable roots are `$data.*` (agent-owned), `$ui.*`
(client-owned), `$item` and `$index` (inside `each`).

## Links

A surface links to a web page in three places:

- **A `row` or `button`** with `href="https://..."`, or `href=$item.url` inside `each`.
- **A `table`** with `link="url"`: each row's first cell with text opens the address the row keeps under that key. The key doesn't
  need to be in `cols`, and a table without `cols` leaves it out.

A link opens in the browser, only on a click or Enter, by the same rule as a link in the chat (`openLinksOnPress` in
`src/main/windows/main-windows.ts`). Pointing at it shows the address. It works in History too.

- Only full `https` addresses are links. Another one written out is an `invalid-link` error. One from `$data` leaves a row
  or cell plain and a button disabled.
- `href` together with `on-click` or `editable=true` is an `invalid-link` error: a click does one thing.
- While Claude still writes the surface, its rows and buttons aren't links yet, since an address may be half there.

## Tools, patches and AG-UI events

`createSurfaceFeature` (`packages/core/src/surfaces/feature.ts`) registers three in-process MCP tools:

| Tool | Role |
| --- | --- |
| `surface_open` | Parses and validates a `surface` block, emits `moonvane.surface.open` and blocks when `wait` is true. |
| `surface_patch` | Applies a `patch` block (`data /path = val`, `set @id.prop val`, `append @id { ... }`, `replace @id { ... }`, `remove @id`) and emits `moonvane.surface.patch` and RFC-6902 `STATE_DELTA`. |
| `surface_close` | Closes an open surface and emits `moonvane.surface.close`. |

The tools are always in Claude's view (`alwaysLoad`), never behind tool search. `SURFACE_PROMPT` tells Claude to open a
surface for every answer that can be shown, also when nobody asked for one
([decision 0051](../decisions/0051-show-answers-by-default.md)).

A patched surface passes the same checks as an opened one, after each op but the `data` ones. If any op breaks it,
`surface_patch` returns the diagnostics, with their lines in the patch, and changes nothing: not the surface, its `$data`,
the session's log or what the user sees. An op whose target isn't there is skipped and named in the result, and the rest
still apply.

- **Nodes already there** keep their ids, also when a patch moves them up or down, because comments, edits and later
  patches name them. `set @node.id` is an error.
- **New nodes** get ids as on open: their `id=` (or the name of an `option` or `part`), else one from their place
  (`steps.row-2`), with the next number that is free and that no removed node had, so a draft comment on a removed
  node never moves to a new one. An `id=` already in use is a `duplicate-id` error; one whose node a patch removed can
  be written again. Later ops of the same patch can target a new node.
- **`replace`** gives the new node the old one's id unless it names its own, and what is inside it can get the ids
  of what was at the same place in the old one. Replacing the surface itself can't change
  its id.

The broker assigns the ids and `moonvane.surface.patch` carries the whole patched surface, so the renderer never works
them out for itself; `STATE_DELTA` carries only `$data`.

Custom AG-UI event names live in `SURFACE_EVENT` (`packages/core/src/surfaces/agui-events.ts`):
`moonvane.surface.open`, `moonvane.surface.patch`, `moonvane.surface.close` and `moonvane.surface.snapshot`. Replies and
clicks go the other way as inbound `surface-reply`, `surface-action` and `surface-refresh` messages (`packages/core/src/protocol.ts`),
not as `CUSTOM` chunks; `SurfaceController.handleMessage` (`packages/core/src/surfaces/controller.ts`) hands them to the
broker, and a refresh to the surface's feeds.

## Feeds

A surface with `feeds=["<name>"]` shows live data that MoonVane reads itself, with no turn for Claude
([decision 0045](../decisions/0045-surface-feeds.md)). A feed fills `$data` at its own name:

| Feed | `$data` | Value |
| --- | --- | --- |
| `git.status` | `$data.git.status` | `branch` (null on a detached HEAD), `changed` (the number of changed files) and `files`, the first 200 as `{ id, path, state }`. `path` is from the session's folder, absolute for a file outside it; `id` is the same path, so a comment on a file follows it when its state changes; `state` is `modified`, `added`, `deleted`, `renamed`, `untracked` or `conflicted`. |
| `git.diffStat` | `$data.git.diffStat` | `files`, `added` and `removed`: the changed tracked files and their lines since the last commit, staged or not. A new file counts once it is staged; a binary file has no lines. |
| `azdo.prChecks` | `$data.azdo.prChecks` | `pulls`, the Azure DevOps pull requests open from the session's branch, among those in the PR inbox: `{ id, title, url, target, build, passed, required, list }`. `build` is `passed`, `failed`, `running` or `none`; `passed` counts the blocking policies that pass of those `required`; `list` holds each as `{ id, name, state, blocking }`. A pull request whose checks Azure DevOps wouldn't give has `error` in place of those four. `at` is the last sync (ISO), and `syncError` why a later one failed, or null. |
| `process.task` | `$data.process.task` | What Claude runs in the background: `running` (how many run now) and `tasks`, those and the last 20 that ended, oldest first, as `{ id, kind, description, status, startedAt, endedAt, summary }`. `kind` is `shell`, `agent` or `workflow`, or Claude Code's own name for another; `status` is `running`, `paused`, `completed`, `failed` or `stopped`; the times are ISO, `endedAt` null until it ends; `summary` is Claude Code's line on how it goes or ended, or null. A command or subagent the turn waits for isn't in it. |

- **When it reads.** `SurfaceFeeds` (`packages/core/src/surfaces/feeds.ts`) reads when the surface opens, then 3 seconds
  after each read, each feed on its own timer, in the session's folder. It stops when the surface closes or a patch takes the
  feed out of `feeds`.
  `refresh()` reads at once.
- **What it sends.** Only a value other than the one the surface holds, so it also puts back what a patch wrote over, as a `STATE_DELTA` to `/surfaces/<id>/git/status`. The surface's `rev`
  stays, and so does `Running <action>…`.
- **When a read fails,** as in a folder without git, the value is `{ error }`, and it tries again.
- **Revisions.** Diff, and *Changed* on a carried-over comment, leave out what a feed read since the last revision.
- `feeds` is a list written out. A name that isn't in the table, or a `$data` binding, is an `invalid-feed` error.
- **Who reads.** The session host runs the git feeds. Main reads `azdo.prChecks` (`src/main/pulls/pull-checks.ts`), because the
  account lives there: the host sends a `feed` message and main answers with the value, from the inbox's last sync. So
  it is as fresh as the PR inbox, and a surface never makes Azure DevOps answer more often. No answer in 10 seconds is
  an error. `process.task` runs nothing: `BackgroundTaskTracker` (`packages/core/src/background-tasks.ts`) follows the
  messages Claude Code sends about its tasks.

History keeps the data a surface last showed; a replay doesn't read feeds.

## Shared surfaces

Several subagents can report on one surface ([decision 0048](../decisions/0048-shared-surfaces.md)). Whoever opens it
gives each a section: a `card` or `part` with `owner="<name>"`, the `name` in that subagent's Agent call.

```kdl
surface "migration" title="Move orders to v2" wait=false {
  card id="api" title="API" owner="api" {
    progress value=$data.api.done max=8 label="Endpoints"
  }
  card id="web" title="Web" owner="web" {
    progress value=$data.web.done max=8 label="Pages"
  }
}
```

- **What a worker may patch.** What is inside its section, the section's own props but `owner`, and `$data` under its
  name (`data /api/done = 3`). It can't replace or remove the section itself, or add `state`, `tokens` or `recommend`, which
  apply to the whole surface. Anything else is a `not-your-section` error,
  and then nothing in the patch applies.
- **What stays with the opener.** The main thread, or the subagent that opened the surface, can patch all of it. A
  worker can't close it, or open another surface under its id (`shared-surface`). On a surface without sections, any
  subagent can still patch everything.
- **Names.** An owner is written out, in letters, digits, `-` and `_`, starting with a letter or `_`. It can't be the first part of a
  [feed's](#feeds) name, or `constructor` or `prototype`, stand inside `each` (`invalid-owner`) or inside another owner's section (`nested-owner`).
- **What the section shows.** `SectionWorker` (`src/renderer/surface/SectionWorker.tsx`) names the owner and, from the
  session's subagents, says Running, Done, Failed or Stopped. When a name was used more than once, it follows the newest.
  Stop ends that subagent, and Note tells Claude something about it, both as the subagents panel does.
- **When a worker ends,** only its section's line changes: the surface and the other sections stay open. History, and a
  session reopened later, show just the name.

## Macros

A project can name a piece of a surface it uses often, in `.moonvane/surfaces/macros.kdl`, and Claude then writes that
name instead of the whole piece ([decision 0047](../decisions/0047-surface-macros.md)):

```kdl
define "stat" params=["label", "value", "tone"] {
  card title=$param.label {
    text id="value" $param.value role=title
    badge $param.label tone=$param.tone
  }
}
```

In a surface or a patch, `stat label="Open" value=$data.open tone=ok` becomes that card.

- **Only primitives.** A block holds one outer node, made of primitives and other macros. A macro can't have a
  primitive's name, or call itself. Calls may add up to 2000 nodes and list items to a surface.
- **Params.** `$param.<name>` stands where a whole value does: an argument, a prop, an item in a list or an argument of
  an action. It can't stand inside a string. Every call names all the params, and has no children. When a param is a
  binding, `$param.row.title` reads further into it. A param the block uses inside an `each` of its own can't be the
  caller's `$item` or `$index`, which would name the wrong item there.
- **Ids.** The outer node gets the call's `id`, or `stat-1`, `stat-2` and so on without one. An `id` inside the block goes
  under it: `stat-1.value`. An `option` or `part` keeps its name, so picks and mixes use the name in the block.
- **After opening.** `packages/dsl/src/macros.ts` expands the calls before the surface is checked, so replies, Diff,
  History, Copy DSL and later patches see only primitives. `replace @stat-1 { stat ... }` keeps the id. A wrong value is an error at the call.
- **While Claude writes.** The streaming preview shows a call as `<stat>` until the surface opens.
- An error in `macros.kdl` leaves all its macros out, and a notice in the chat says which line it is on.

## Slots, persistence and replies

- **Slots.** `stage` and `pane` surfaces render in `SurfaceStage` beside the chat (`src/renderer/session/SurfaceStage.tsx`).
  `inline` surfaces anchor inside `ChatLog` (`src/renderer/chat/ChatColumn.tsx`) and collapse into expandable answered
  pills once resolved.
- **Pinned dock.** A `slot=pane` surface docks in `PinnedSurfaceDock`, under the primary stage surface, so a monitor
  stays in view while Claude asks something else. With no stage surface open, the pinned surface takes the whole
  stage. Pin, in a stage surface's header, docks it; Unpin moves it back to the stage tabs. In ⌘K,
  Pin active surface docks the surface the stage shows and Unpin pinned surface moves back the one the dock shows, so
  each works while both are open. `SurfaceStore` (`src/renderer/session/surface-store.ts`) remembers the user's
  choice for as long as the surface is open. Collapse folds the dock to its header. While it is expanded, a divider
  between the two drags, or moves a twentieth with ↑ and ↓ when focused, and stays between 15% and 85%; the stage
  and the dock then scroll on their own. In a session view narrower than 780px the divider goes and the stage scrolls
  as one.
- **Status pills.** A stage or pinned surface's header shows `Updating…` while a `surface_patch` call that targets it
  streams, and `Running <action>…` after a live `emit` click until a patch, a close or the end of the turn clears it.
- **Live actions.** An `emit` click on a non-blocking surface sends `surface-action`; the broker submits it to Claude
  as a turn of its own, `surface-event "<id>" { action "<name>" payload=... ui=... }` (`formatLiveAction` in
  `packages/core/src/surfaces/broker.ts`). On a blocking surface the click ends the `surface_open` call with that
  event instead, and the surface stays open without blocking. The chat shows a `surface-event` turn, and a detached
  `reply` block, as a compact pill (`parseSurfaceChatMessage` in `src/renderer/chat/UserMessage.tsx`) with the
  surface id and what was done; Details shows the raw text.
- **Revisions.** When Claude opens a surface whose `replaces` names another id, `SurfaceBroker.open` adds the old
  surface as `previousSurface`, the `$data` it last showed as `previousData` and the user's last reply to it as
  `previousReply` on its `SurfaceSnapshotItem`. After `--resume`, `rehydrate` reads the old surface and its data from
  the stored record, and parses each stored reply again from its `replyDsl`, so this works across restarts. Previous
  shows the old surface with its own data. Diff compares each node's args and props with their `$data` bindings
  resolved, a `when` by whether it shows, and a node inside `each` with the loop's data, so a node whose shown data changed is marked changed. A node without
  an `id` gets one from its place under the surface (`billing-v1.frame-0`), so Diff matches it across revisions by
  that place without the surface id, and a revision under a new surface id doesn't show it as removed and added. Nor does it count the surface itself as
  added. A surface reopened under its own id carries
  no reply. `SurfaceRenderer` then starts the draft with that reply's token changes for tokens the new surface still
  declares at another value, and lists its comments, copy edits, note and carried token changes above the surface.
  Each comment and edit shows what the revision did to its element, the data it shows or anything inside it: Changed,
  Removed or Not changed. A comment on an item inside `each` (`@row[1]`) compares that item: it's found in the new
  data as a draft comment follows its item (see *Reply DSL*), and is Changed when its data or the node changed. An item
  that can't be found is Changed while the new list has an item at its index, and Removed when it doesn't. Reset
  tokens drops the carried token changes. History's read-only replay shows neither.
- **Persistence.** `SessionHub` appends surface snapshots and outcomes to `~/.moonvane/surfaces/<sessionId>.jsonl`
  (override with `MOONVANE_SURFACES_DIR`, `packages/core/src/surfaces/history-store.ts`). Reopening a session rehydrates
  closed surface history; History (`src/renderer/history/HistoryView.tsx`) replays recorded surfaces in read-only mode.
  When a turn or the session ends it also keeps what is on the stage there, and a resumed session opens the stage as it
  was last kept.
- **Copy DSL.** The stage, under the surface, and History's preview copy a surface as source (`printSurface`,
  `packages/dsl/src/print.ts`): as it is now, with its patches, not as Claude first wrote it. Its `$data` comes first as
  a `# $data:` comment, without what its live feeds filled in. `replaces` is left out, since it names a surface of that
  session.
- **Save as template.** Beside Copy DSL, it saves the same source to the project kit of the session's folder
  (`saveTemplate`), in a new file named after the surface's title; a taken name gets a number. New sessions there list
  it. The folder's first template changes what its project settings load, so the trust card asks about it once more.
- **Open in a new session.** The stage starts a session in the same folder and sends it the surface's source, with a
  request to show it with `surface_open` (`src/renderer/surface/reopen-message.ts`), so Claude can revise it there.
  History does the same in the past session's folder, or sends it to the session the window showed last.
  A surface too large for one chat message (20,000 characters) isn't sent, and the button says so.
- **Source links.** `source="src/App.tsx:12"` on a `frame` or `part` names the file it mocks up, as a literal path. The
  frame or part shows the file name at its top; a click opens it as `open-file` does. History only names it. Once
  the session has changed that file, Review changes beside it opens Review on Whole session at the file's diff
  (`src/renderer/session/source-review.ts`). The session's changed files are read for this (`review:changed`) when a
  surface with a source opens or closes, and when a turn starts or ends. When the
  user edits copy, comments, mixes a part or changes a token, `sourcesOf` (`packages/dsl/src/source.ts`) adds a
  `source @id "path"` line to the reply for each node changed, with the nearest `source` at or above it. A mixed part
  names both the picked option's own and the one mixed in. A token change names each frame that has one, leaving out
  options the user didn't pick. A new `source` alone doesn't count as a change in Diff.
- **Project kit.** A project can keep its own tokens, [macros](#macros) and templates in `.moonvane/surfaces/`, in the folder the session
  runs in (`packages/core/src/surfaces/kit.ts`). `tokens.kdl` holds one or more `tokens { --name "value" }` blocks,
  `macros.kdl` holds the macros, and every other `.kdl` file there is a template: one whole surface. A new session's prompt lists the tokens with their
  values, each macro's name and params, and each template's file and title. Claude reads the file of a template it wants to start from. The prompt
  takes at most 40 tokens, 40 macros and 20 templates, by file name, and says how many more there are. The kit is read once, when
  the session starts, and only when the folder's project settings load: the trust card lists `.moonvane/surfaces`. A
  token over 120 characters is listed without its value, for Claude to read in the file. A file with an error is left out, and a notice in the chat says why.
- **Pins.** In Comment mode, a click anywhere on a `frame` drops a numbered pin and opens its note. ↵ or Done closes the
  note; Delete pin takes the pin away, and so does leaving its note empty. From the keyboard, ↵ on the frame drops a pin
  in its middle, and the arrow keys move the focused pin by 1%. The reply sends each as `pin @frame "note" x=40 y=12.5`:
  `x` and `y` are percentages of the frame's width and height, from its top left. A pin on a frame inside `each`
  follows its item as a comment does, and one whose frame a patch took away moves to *Detached comments and edits*.
  A click on a node's `+`, a code line's number or a source link keeps doing its own thing. The next revision lists the pins under *Your reply*
  (`src/renderer/surface/FramePins.tsx`).
- **Reply DSL.** Blocking replies serialize with `serializeReply` (`packages/dsl/src/reply.ts`) into a `reply "<id>"`
  block carrying `pick`, `mix`, `field`, `edit @id "old" -> "new"`, `comment @id "..."`,
  `pin @id "..." x=40 y=12.5`,
  `comment @id:start-end "..."`, `token --name "value"`, `source @id "path"`, `action` and `note`. Matrix scores are
  `score option.criterion=n`. When the option or criterion isn't a plain name, such as one with a space or an option
  id with a dot, that score gets its own line with both quoted: `score "a" "Ease of use" 3`. A mix part that isn't a
  plain name does the same (`mix "Side bar" "a"`), a token name is quoted (`token "true" "8px"`), and a node id is
  quoted without its `@` after `edit`, `comment` and `source` (`comment "a.Side bar" "..."`). A surface can name an
  option, a part or an `id` anything, but a token name can't hold a space, so a `tokens` entry without exactly one
  value is rejected (`invalid-token`). `parseReply` still reads the unquoted lines older replies stored. Changed `$ui` values are
  `ui { tab="all" }`. A nested one, such as what `set($ui.a.b, 1)` makes, gets its own line with each key quoted and the
  value last: `ui "a" "b" 1`. A reply stored before that still gives the nested value as text. A comment or copy edit
  target inside `each` adds the item's `$index` after the id, such as `comment @snippet[1]:4-6 "..."` or
  `edit @label[1] "Beta" -> "Gamma"`, so every item has its own target and an edit changes only its item. The index
  is the item's place in the data when the reply is sent: when a `surface_patch` changes the data, a draft
  comment or copy edit follows its item to its new index. The item is found at the same index if it's unchanged there, else as the
  one equal item, else as the one item with the same `id` field. When two comments or two edits land on one item, the one found by the earlier rule
  keeps it; when both were found by the same rule, neither does. A comment or edit whose item can't be found that way,
  or that loses its item to another, moves to *Detached comments and edits* above the surface, which the reply leaves
  out and Discard clears one at a time. Each stays listed, even when later patches detach others from the same target.
