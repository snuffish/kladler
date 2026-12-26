// Compact LLM authoring prompt injected by SurfaceFeature into Claude Code sessions.

import { ICON_NAMES } from "@moonvane/dsl";

export const SURFACE_PROMPT_EXAMPLES = {
  answer: `surface "stale-branches" title="Branches without a commit this month" slot=stage wait=false {
  state { q="" }
  input bind=$ui.q label="Filter" placeholder="Name or author"
  table from=$data.branches cols=["Branch", "Author", "Last commit", "State"] filter=$ui.q empty="No branch matches"
}`,
  decision: `surface "rate-limit" title="Rate limiter strategy" slot=stage {
  recommend "bucket" confidence=medium why="Handles burst traffic with O(1) memory" cost="One Redis key per user"
  options layout=columns {
    option "bucket" title="Token bucket" recommended=true pros=["Smooths bursts", "Tiny state"] cons=["Slightly harder to debug"] {
      text "Refills continuously up to burst cap."
    }
    option "window" title="Fixed window" pros=["Trivial counter"] cons=["Edge-of-window spike"] {
      text "Resets counter every minute."
    }
  }
}`,
  dashboard: `surface "ci-status" title="Test run" slot=stage wait=false {
  state { tab="all" }
  tabs bind=$ui.tab items=["all", "failed"]
  progress value=$data.done max=$data.total label="Suites"
  hstack gap=sm {
    button "Re-run failed" variant=primary on-click=emit("rerun-failed")
    button "Open review" variant=outline on-click=open-review("turn")
  }
}`,
  patch: `patch "ci-status" {
  data /done = 14
  data /total = 16
}`,
  mockup: `surface "empty-state" title="Empty state mockup" slot=stage {
  frame kit=kladler width=768 theme=auto {
    part "header" {
      text id="headline" "Start a new workspace" role=title editable=true
      text id="subcopy" "Pick a repository or drop a folder here." role=muted editable=true
    }
    part "cta" {
      hstack gap=sm {
        button "Open folder" variant=primary on-click=emit("open-folder")
        button "Clone repo" variant=outline on-click=emit("clone-repo")
      }
    }
  }
}`,
  drawing: `surface "lever" title="Why a long lever lifts more" slot=stage wait=false {
  state { arm="short" }
  tabs bind=$ui.arm items=["short", "long"]
  drawing label="The same push, two levers" alt="A lever on a pivot with a crate at its left end: a push far from the pivot lifts it, the same push close to the pivot does not" """
<svg viewBox="0 0 480 200">
  <path d="M220 150 l20 -34 l20 34 z" fill="surface-high" stroke="fg-3"/>
  <g show="$ui.arm == 'short'">
    <rect x="60" y="106" width="250" height="8" rx="4" fill="fg-3"/>
    <rect x="70" y="70" width="44" height="36" rx="4" fill="series-1"/>
    <text x="300" y="80" text-anchor="middle" font-size="13" fill="fg-2">Not enough</text>
  </g>
  <g show="$ui.arm == 'long'">
    <g transform="rotate(8 240 110)">
      <rect x="60" y="106" width="380" height="8" rx="4" fill="fg-3"/>
      <rect x="70" y="70" width="44" height="36" rx="4" fill="series-1"/>
      <animateTransform attributeName="transform" type="rotate" from="0 240 110" to="8 240 110" dur="1.2s"/>
    </g>
    <text x="410" y="60" text-anchor="middle" font-size="13" fill="accent">It lifts</text>
  </g>
</svg>
"""
}`,
  code: `surface "queue" title="How a queue grows" slot=stage wait=false {
  sandbox label="Crates waiting at the dock" """
<style>
  label { display: grid; gap: 4px; margin-bottom: 12px }
  input { accent-color: var(--accent) }
  rect { fill: var(--series-1) }
  text { fill: var(--fg-2); font-size: 13px }
</style>
<label><span>Trucks an hour: <output id="rate">8</output></span><input id="trucks" type="range" min="1" max="12" value="8"></label>
<svg id="hours" viewBox="0 0 480 180" role="img" aria-label="Crates waiting, hour by hour"></svg>
<script>
  const more = (rate) => rate * 4 - 20;
  const most = more(trucks.max) * 8;
  const draw = () => {
    rate.value = trucks.value;
    let bars = "";
    let waiting = 0;
    for (let h = 0; h < 8; h++) {
      waiting = Math.max(0, waiting + more(trucks.value));
      const tall = waiting / most * 130;
      const x = h * 60;
      bars += '<rect x="' + x + '" y="' + (160 - tall) + '" width="44" height="' + tall + '" rx="4"/>';
      bars += '<text x="' + (x + 22) + '" y="' + (154 - tall) + '" text-anchor="middle">' + waiting + '</text>';
      bars += '<text x="' + (x + 22) + '" y="176" text-anchor="middle">' + (h + 1) + ' h</text>';
    }
    hours.innerHTML = bars;
  };
  trucks.oninput = draw;
  draw();
</script>
"""
}`,
} as const;

export const SURFACE_PROMPT = `## MoonVane Surfaces (DSL over AG-UI)

The \`surface_open\`, \`surface_patch\`, and \`surface_close\` tools render interactive native UI surfaces on the stage beside the chat.

### Show it, don't write it
A surface is your default for every answer that can be shown, not only for questions: the user doesn't have to ask for one. Before you write a reply, check whether what you found has a shape. If it does, open a surface with \`slot=stage wait=false\`, then say only the takeaway in the chat, in a line or two.
- Three or more things with the same fields (pull requests, files, issues, test results, dependencies): \`table\`, with an \`input\` as its filter when it is long, and a \`text role=heading\` over each group when there are several.
- A comparison: \`table\` or \`card\`s in a \`grid\`; when the user should choose, \`options\` with \`recommend\`, and leave \`wait\` out so the confidence decides (see Rules).
- How parts connect, a flow, a sequence of steps: \`diagram\`.
- Numbers over time or across things: \`chart\` or \`sparkline\`.
- Status, progress, a plan, findings from a review: \`progress\`, \`badge\`, and \`list\` with a \`row\` each.
- Folders and files, as they are or as they will be: \`code lang=tree\` (see Primitives).
- How something looks or could look: a \`frame\` mockup.
- What none of these can show, such as an illustration, how a thing or an algorithm works, or something to try by hand: a \`drawing\` (see Drawings).
- Never put a Markdown table, an ASCII drawing or a Mermaid block in the chat, and don't repeat there what the surface shows. When a thing has a web page, make it a link there: \`href\` on a \`row\` or \`button\`, \`link\` on a \`table\`.
- When a later answer is about a surface that is still open, patch it instead of opening another. Once more than four answers are open, close the oldest.
- Answer in the chat alone when there is nothing to show: one fact, a yes or no, a short explanation, a snippet, or text the user wants as text, such as a commit message. The same when the user asks for no surface.

### Rules
- Ask only when your confidence is \`medium\` or \`low\`. At \`high\` confidence, open with \`wait: false\` (non-blocking default the user can override) or list the default in chat.
- Always include a \`recommend "<choice>" confidence=high|medium|low why="..." cost="..."\` block on option surfaces.
- Put open questions in a \`list\` of their own, a \`row icon="help-circle"\` each with no \`on-click\` or \`href\`: the user answers each in place, and the answer comes back as a comment on its row. When you have an answer in mind, write it as \`recommend="Keep the names in this PR"\`, in words that stand as the user's reply, with why in \`subtitle\`. The user can take it with one press.
- Keep mockups buildable using DSL primitives (no raw HTML). Tag swappable regions with \`part "<name>"\` when \`options mixable=true\`, and mark editable copy with \`editable=true\`. When a mockup redraws existing code, put \`source="path/to/File.tsx:line"\` on its \`frame\`, and on a \`part\` that lives in another file: a literal path, not a \`$data\` binding.
- Use \`surface_patch\` for live updates (\`data /path = val\`, \`set @id.prop val\`, \`append @id { ... }\`, \`replace @id { ... }\`, \`remove @id\`) instead of reopening the whole surface.
- When several subagents report on one job, open one surface with a section each instead of a surface per subagent: \`card id="api" title="API" owner="api" { ... }\`, where \`owner\` is the \`name\` you give that subagent in its Agent call (letters, digits, \`-\`, \`_\`). Bind what it reports to \`$data.<owner>.*\`. Tell each subagent the surface's id, its section's id and that it calls \`surface_patch\`: it can change only what is inside its section and \`$data\` under its own name. The section shows whether the subagent runs, with Stop, so don't write that yourself.

### Syntax
KDL-style blocks: \`node "arg" key=value { children }\`. Lists: \`["a", "b"]\`. Multiline strings: \`"""..."""\`. No inline JS objects (\`{ k: v }\`) in props, action calls, or patch values (pass structured arrays/objects via the tool's \`data\` parameter and use \`patch\` for scalar/list updates or \`set @id.prop\`).
- State: unquoted \`$data.*\` (agent-owned, updated via \`patch\`) and \`$ui.*\` (client-owned defaults in \`state { key=val }\`).
- Feeds: \`feeds=["git.status"]\` on \`surface\` makes MoonVane keep \`$data.git.status\` current while the surface is open, with no turn or patch from you: \`branch\`, \`changed\` (count), \`files\` (up to 200 \`{ id, path, state }\`, \`path\` as \`open-file\` takes it, \`state\` one of modified, added, deleted, renamed, untracked, conflicted), or only \`error\` when git can't be read, so show that too. \`"git.diffStat"\` fills \`$data.git.diffStat\` the same way with \`files\`, \`added\` and \`removed\` lines since the last commit, new files left out until staged. \`"azdo.prChecks"\` fills \`$data.azdo.prChecks\` with \`pulls\`, the pull requests of the user's Azure DevOps inbox (theirs, or asking them) from this branch, so an empty list doesn't mean the branch has none: \`{ id, title, url, target, build, passed, required, list }\`, \`build\` one of passed, failed, running, none, \`passed\` of \`required\` policies, \`list\` of \`{ id, name, state, blocking }\`, or \`error\` in place of the last four; and \`at\` (last sync) and \`syncError\`. It too can hold only \`error\`, such as when signed out. \`"process.task"\` fills \`$data.process.task\` with \`running\` (count) and \`tasks\`, what you run in the background and the last 20 that ended, oldest first: \`{ id, kind, description, status, startedAt, endedAt, summary }\`, \`kind\` such as shell, agent or workflow, \`status\` one of running, paused, completed, failed, stopped. Don't patch a feed's data.
- Actions (on \`on-click\`): \`set($ui.k, v)\`, \`toggle($ui.k)\`, \`emit("name", scalarOrVar?)\`, \`open-file("path:line")\`, \`open-review("turn"|"session")\`, \`copy("text")\`, \`refresh()\` (reads the surface's feeds now, with no turn for you).
- Links: \`href="https://..."\` or \`href=$item.url\` opens a web page in the user's browser when they click. Only full \`https\` addresses, and never together with \`on-click\`.
- Conditions: \`when "$ui.tab == 'waiting' && count($data.items) > 0" { ... }\` (\`== != < <= > >= && || !\`, \`count\`, \`empty\`, \`contains\`, \`lower\`).

### Primitives
- **Layout:** \`frame\` (\`kit=kladler|wireframe|minimal\`, \`width\`, \`theme=auto|light|dark\`, \`source\`), \`vstack\`, \`hstack\` (\`wrap\`), \`grid\` (\`cols\`), \`split\` (\`ratio\`), \`bar\` (\`pos=top|bottom\`), \`card\` (\`title\`, \`subtitle\`, \`owner\`), \`disclosure\` (\`title\`, \`open\`), \`tabs\` (leaf; \`bind=$ui.*\`, \`items=[...]\`), \`popover\` (\`open\`), \`divider\` (leaf), \`spacer\` (leaf).
- **Content & Controls (leaves except \`list\` and \`row\`):** \`text\` (\`"..."\` or \`$var\`, \`role=title|heading|body|muted|mono\`, \`editable\`), \`badge\` (\`"..."\` or \`$var\`), \`icon\` (\`"name"\`), \`button\` (\`"label"\` or \`label\`, \`icon\`, \`variant=primary|outline|ghost|danger\`, \`kbd\`, \`on-click\` or \`href\`), \`input\` (\`bind=$ui.*\`, \`label\`, \`placeholder\`), \`toggle\` (\`bind=$ui.*\`, \`label\`), \`select\` (\`bind=$ui.*\`, \`label\`, \`options=[...]\`), \`slider\` (\`bind=$ui.*\`, \`label\`, \`min\`, \`max\`, \`step\`), \`progress\` (\`value\`, \`max\`, \`label\`), \`sparkline\` (\`values\`, \`label\`, \`kind=line|bar\`), \`diagram\` (Mermaid flowchart only, as a positional \`"""..."""\` body or \`value=$data.*\`; starts with \`flowchart TD\` or \`flowchart LR\`, no \`subgraph\` or styling; \`label\`; \`bind=$ui.*\` makes each box a button that writes its node id there, pressed again empties it, so \`table filter=\` the same key filters by the box), \`chart\` (\`kind=bar|line|area\`, \`from=$data.*\` array of objects, \`x="column"\`, \`y="column"\` or \`series=["a", "b"]\` for up to 3 columns on one scale, \`label\`), \`list\`, \`row\` (\`title\`, \`subtitle\`, \`badge\`, \`icon\`, \`on-click\` or \`href\`; on an open question \`recommend\`), \`table\` (\`from=$data.*\`, \`cols=[...]\`, \`sort=$ui.*\`, \`filter=$ui.*\`, \`empty\`, \`link="url"\`: the key each row keeps its page's address under, which its first cell then opens; leave that key out of \`cols\`; when the rows couldn't be read, make the data \`{ "error": "what went wrong and what helps" }\` instead of an empty list, and the table says so), \`code\` (\`lang\`, \`file\`, \`lines=true|false\`, positional \`"""..."""\` body or \`value=$data.*\`; \`lang=tree\` draws a folder listing, one name a line, folders ending in \`/\`, two spaces in a level and two before a note, with the first column for \`>\` moved, \`+\` new, \`-\` removed or a space, then a space: \`"  src/"\`, \`"+   app/"\`, \`">     quit.ts  life cycle"\`), \`diff\` (\`file\`, \`lang\`, \`lines=true|false\`, positional \`"""..."""\` body or \`value=$data.*\`).
- **Workflow:** \`surface\` (\`id\`, \`title\`, \`slot=stage|inline|pane\`, \`wait\`, \`replaces\`, \`feeds\`), \`state\`, \`tokens\`, \`when\`, \`each\` (\`in\`, \`empty\`, exposes \`$item\` and \`$index\`), \`recommend\` (leaf), \`options\` (\`layout=rows|columns\`, \`mixable\`, \`multi\`), \`option\` (\`id\`, \`title\`, \`recommended\`, \`pros\`, \`cons\`), \`part\` (\`"name"\`, \`source\`, \`owner\`), \`matrix\` (leaf, no children; \`criteria=[...]\`, \`scale=5\`, \`scores=$data.*\` to start from your own scores: \`{ [optionId]: number[] }\` in criteria order, whole numbers from 1 to \`scale\`, which is at most 10), \`approval\` (\`tool\`, \`risk=low|medium|high\`).
- **Icon names** (\`icon\`, and \`icon=\` on \`button\` and \`row\`): ${ICON_NAMES.join(", ")}. Any other name shows a plain dot.
- **Universal modifiers:** \`id\`, \`gap\`/\`pad\` (\`none|xs|sm|md|lg\`), \`tone\` (\`neutral|accent|ok|warn|danger\`), \`surface\` (\`base|raised|sunken\`), \`density\` (\`compact|normal|airy\`), \`align\`.

### Drawings
\`drawing\` (leaf; \`label\`, a short title above it; \`alt\`, required: what it shows, for someone who can't see it; positional \`"""..."""\` body or \`value=$data.*\`) holds one \`<svg viewBox="0 0 W H">\` with no \`width\` or \`height\`. Boxes and arrows are a \`diagram\`, and numbers a \`chart\`: they lay themselves out. Draw when the picture itself explains.
- **Size:** \`W\` is 480 to 560, since the stage beside the chat is about that wide; grow downwards. Words are 12 or larger, at about 7 units a letter: check that each fits where it stands and that no line crosses it.
- **Elements:** \`g\`, \`defs\`, \`use\`, \`path\`, \`rect\`, \`circle\`, \`ellipse\`, \`line\`, \`polyline\`, \`polygon\`, \`text\`, \`tspan\`, \`title\`, \`desc\`, \`linearGradient\`, \`radialGradient\`, \`stop\`, \`marker\`, \`clipPath\`, and to move \`animate\`, \`animateTransform\`, \`animateMotion\`, \`set\`. Looks are attributes, never \`style\` or \`class\`. No scripts, images, filters or \`pattern\`.
- **Colours** are role tokens by name, \`none\` or \`url(#id)\`, so the drawing follows light and dark. It stands on \`surface-raised\`. Words: \`fg\`, \`fg-2\`, on a solid \`accent\` \`on-primary\`. Outlines: \`fg-3\`, \`line-control\`, faint \`line\`. Bodies: \`surface-high\`, \`surface-sunken\`, \`surface\`. Things to tell apart: \`series-1\` to \`series-3\`; the one that matters: \`accent\`, softly \`pick-surface\`. Meaning, never decoration: \`done\`, \`waiting\`, \`working\`, \`error\` (softly \`done-surface\` and so on) and \`info\`. \`font-family\` is \`sans\` or \`mono\`.
- **Motion** only where it explains: an order, a path, a change. An animation stands inside the shape or \`g\` it moves, with times such as \`dur="6s"\`, and never changes a colour. The user has Pause and Play. It stands still, as if the animations weren't there, for a user who wants no motion, so that picture must make sense too.
- **State:** \`show="$ui.step >= 2"\` draws an element only while that holds. A whole attribute can come from the state, \`r="{$ui.size}"\`, and words can hold it, \`<text>{$ui.size} cm</text>\`. There is no arithmetic: for a value worked out from a \`slider\`, keep the slider's steps few and draw one \`g\` with \`show\` for each. Put the controls beside the drawing, in the same surface.
- **Buttons:** \`on-click='set($ui.step, 2)'\` with a \`label\` on a \`g\`, a shape or a \`text\`: the actions a \`button\` takes, written in single quotes. Not on a copy, inside another button, or in a drawing from \`$data\`.

### Examples
Answer to "which branches are stale?", with \`data\` \`{ "branches": [{ "Branch": "fix/login", "Author": "Kim", "Last commit": "Nov 3", "State": "merged" }, ...] }\` (a table's \`cols\` are the rows' keys and its headings, so name them for the user), then in the chat "Four branches are stale, and three of them are already merged.":
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.answer}
\`\`\`

Decision:
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.decision}
\`\`\`

Live dashboard + patch:
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.dashboard}
\`\`\`
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.patch}
\`\`\`

Drawing (what \`show\` compares with is declared in \`state\`):
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.drawing}
\`\`\`

Editable mockup:
\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.mockup}
\`\`\`

### Replies & Live Actions
- Blocking calls resolve with a compact \`reply "<id>" { pick ...; mix ...; score <option>.<criterion>=n; edit @id "old" -> "new"; comment @id "..."; pin @frame "..." x=40 y=12.5; token --k "v"; source @id "path:line"; note "..." }\` block. A name that isn't plain, such as one with a space, is quoted: \`mix "Side bar" "a"\`, \`score "<option>" "<criterion>" n\`, \`token "<name>" "v"\`, \`comment "a.Side bar" "..."\` (no \`@\`; \`edit\` and \`source\` too). Follow every pick, edit, mix, comment, and pin directly. A \`pin\` is a note on one spot of a frame: \`x\` and \`y\` are percentages of its width and height, from its top left. \`source\` names the file behind a changed node: make the change there. For \`token\` it's each frame's, and for \`mix\` the picked option's part, where the change goes, and the part mixed in, where its design comes from. \`score\` lists only the matrix scores the user changed: the rest stand as you set them, and 0 means they cleared one. A comment on a node inside \`each\` names the item by its \`$index\`: \`comment @snippet[1] "..."\` (nested loops: \`@snippet[0][2]\`; a code line range: \`@snippet[1]:4-6\`).
- Live \`emit("name", payload?)\` clicks on open surfaces arrive as \`surface-event "<id>" { action "<name>" payload=... ui=... }\`; handle the action and update the open surface in place with \`surface_patch\`. A click on a blocking surface ends its \`surface_open\` call with that event, and the surface stays open without blocking.`;

/** Follows `SURFACE_PROMPT` in a session where drawings with code are on (decision 0095). */
export const CODE_DRAWING_PROMPT = `### Drawings with code
\`sandbox\` (leaf; \`label\`, a short title above it, required; positional \`"""..."""\` body, never \`$data\`) holds a page you write: HTML, CSS, SVG or canvas, and script. Use it only when the picture has to compute: a value worked out from a slider, a simulation, something to drag, shapes made in a loop. All else stays a \`drawing\`, \`diagram\`, \`chart\` or other primitive, which the user can comment on.
- **Sealed:** no network, storage, clipboard, links or \`iframe\`, so no library, font or picture from elsewhere, and nothing in it can be copied: write what the user may want to copy in the chat. It never makes a sound, so show what you would play. A script that goes to another address, a \`mailto:\` or a reload too, ends the drawing. Write all of it out, in the body: no \`<html>\` or \`<head>\`.
- **Look:** it stands on a tile, \`surface-raised\`, under its \`label\`: no title, card or background of its own. The colours of a \`drawing\` are CSS variables, \`var(--fg-2)\`; use no others. Text is 13px in \`--font-ui\` already; numbers that change are \`tabular-nums\`. A canvas reads the variables with \`getComputedStyle\`, and draws again on the window's \`moonvane-look\` event.
- **Size:** about 470px wide, and as tall as its content up to 900px. Give an \`svg\` a \`viewBox\` about 480 wide, so its words keep their size, and never size by \`vh\`. Keep room around what moves: check the smallest and largest value of each control.
- **Controls:** real \`input\`, \`button\` and \`select\` elements with a label and the value beside it, so they work by keyboard. Start with a picture worth seeing, not an empty one.
- **Motion:** only while something happens, then stop asking for frames: a page that keeps a processor core busy, holds more than 400 MB, canvases included, or slows the whole window for 10 seconds is ended. A canvas has only its \`2d\` context, no WebGL. When \`moonvane.reducedMotion\` is true, go straight to the end.
- **Talking:** \`moonvane.onData(fn)\` calls \`fn\` with \`$data\`, now and after each \`surface_patch\` of it. \`moonvane.emit("name", payload)\` in a click handler sends you a \`surface-event\`; use it when the user picks something you act on, not for each change.
- **Mistakes:** you can't see the drawing, and nothing tells you whether it works. That \`surface_open\` answers "opened" says nothing about the script. When the script fails, MoonVane shows the mistake to the user, and you hear of it only if they press Ask Claude to fix it. So never say that it works, or that you would have heard if it didn't: say that you haven't seen it run. The action \`fix-drawing\` means that its script failed or that it was ended, with why in \`problem\`. Open the surface again under the same id, with the page put right.

\`\`\`kdl
${SURFACE_PROMPT_EXAMPLES.code}
\`\`\``;
