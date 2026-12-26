# Development

How a change gets from an idea to `main`. The short rules for agents are in [`AGENTS.md`](../AGENTS.md); this is
the why and the order.

## The life cycle of a change

```mermaid
flowchart TD
  step["Step in plan.md, or a bug"] --> branch["Branch from main"]
  branch --> draft["Draft PR"]
  draft --> check["npm run check"]
  check --> review["/code-review"]
  review --> ui{"Changes the UI?"}
  ui -- yes --> design["/design-review on the side-by-side"]
  ui -- no --> ready["Ready, with auto-merge on"]
  design --> ready
  ready --> ci["CI's check job"]
  ci -- green --> merge["Squash merge into main"]
  ci -- "red, or behind main" --> fix["Fix it, or merge main in"]
  fix --> check
```

1. **Start from the plan.** Work comes from a step in [`design/plan.md`](design/plan.md), or a bug. A new idea goes
   on the redesign canvas and into [`design/README.md`](design/README.md) first, then into the plan. Nothing is built
   that the design base doesn't describe. When the step may need a design decision, the user picks from three drawn
   directions first ([*Design decisions are the user's*](../AGENTS.md#design-decisions-are-the-users)).
2. **Branch from `main`.** One branch and one PR per step, or per part of a big step. When four or more would merge one
   after another, they [land in a few combined PRs](#land-a-big-feature-in-a-few-prs).
3. **Open a draft PR early** with the template filled in: which step, what changes, what is left out.
4. **Write the test first where you can.** A bug fix starts with a test that fails. New behaviour comes with tests of
   what the user or the next module sees.
5. **Build the smallest thing that does the step.** The rules in `AGENTS.md` say how.
6. **Check it.** Run `npm run check`. For anything visible, put the build beside its board, as
   [Compare a view with its board](#compare-a-view-with-its-board) says, and use what you added with the keyboard
   only. Every difference you see is fixed or listed under *Follow-ups*. A view marks its picked row with
   `data-view-focus`, and the window then brings a lost focus back to it: don't write a repair for that in the view.
7. **Review it.** Run `/code-review` on the diff and fix what it finds. For UI, also run `/design-review` on the
   side-by-side, against the board and `DESIGN.md`. Say in the PR what each found and what you changed.
8. **Mark it ready and turn on auto-merge.** GitHub squash-merges it once the `check` job is green; nothing merges
   red, since `main` is protected. The agent keeps it mergeable: it merges `main` in and fixes conflicts and failures.
   The shared pages are shaped so that this rarely conflicts, and the docs check catches a clash of decision numbers
   ([*Keeping parallel PRs mergeable*](../AGENTS.md#keeping-parallel-prs-mergeable)).
   Snuffish merges by hand only the exceptions in `AGENTS.md`: repository settings (CI permissions and secrets
   included) or a decision not made yet.

## Land a big feature in a few PRs

A big feature is built as small stacked draft PRs and merged as about three combined ones. When to do it and how to
choose the groups is in [`AGENTS.md`](../AGENTS.md#landing-a-big-feature); why is in
[decision 1572](decisions/1572-big-features-land-in-a-few-prs.md). You need every PR of the group built, reviewed and
passing `npm run check`. Then, for each group in landing order:

1. **Take the group's last PR as the combined one.** In a stack its branch already holds the PRs under it. Check each
   with `git rev-list --count origin/<last>..origin/<other>`: 0 means it is all there. Merge in any branch that isn't.
   Set the combined PR's base to `main`, or auto-merge would aim at the draft under it.
2. **Merge `main` in** and fix the conflicts. After an earlier group's squash merge, `main` has that group's code as
   one new commit, so check that the diff against `main` shows this group's changes only.
3. **Rewrite its title and description** for the whole group, from the template:
   - One `Fixes #N` line for each issue the group finishes.
   - A `Large PR:` line that names the PRs it combines, when it is over 1000 lines.
   - Under *What changes*, one line per PR it combines, with its number and what it did. Their side-by-sides and
     review notes stay in those PRs.
4. **Check the whole.** Run `npm run check`, and `/code-review` on what combining changed: the conflicts you resolved,
   and code two of the PRs both touch.
5. **Close the PRs it replaces**, each with a comment that links the combined one. Don't close one before its code is
   in the combined branch.
6. **Mark it ready and turn on auto-merge.** Build the next group while it runs, and start again at step 1 when it has
   merged.

When a combined PR fails, fix it there. If one part can't be fixed soon and the rest doesn't need it, take that part
out into a PR of its own, so it doesn't hold up the group.

## Definition of done

A PR is done when all of these hold. The PR template repeats them as a checklist.

- It does one step (or one named part of it), or combines one group of a big feature, and the PR says which.
- `npm run check` passes and CI is green.
- Every behaviour change has a test that fails without it.
- No `TODO`, commented-out code, unused exports or dependencies (Knip enforces the last two).
- Docs match the code: each page AGENTS.md's *Which page a change updates* names for the change, and `plan.md` ticked.
- For UI: it matches its canvas board, with the mockup-vs-build side-by-side in Mocha and Latte attached and each
  remaining difference under *Follow-ups*; role tokens only, keys shown as key chips, reduced motion handled,
  contrast pairs pass (`tests/ui/contrast.test.ts`), and `/design-review` run on the side-by-side.
- Anything left undone is listed under *Follow-ups*, not hidden in the code.

## What CI checks

| Gate | Tool | Fails on |
| --- | --- | --- |
| Types | `tsc` with `strict` and the extra checks in `tsconfig.json`, such as `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` | Any type error |
| Lint and format | [Biome](https://biomejs.dev) (`biome.json`) | Formatting drift, `any`, `!` in `src/`, floating promises, `console.log`, focused or skipped tests, unused imports, high cognitive complexity |
| Dead code | [Knip](https://knip.dev) (`knip.json`) | Unused files, exports and dependencies |
| Docs | `npm run lint:docs`, in a job of its own ([Docs check](#docs-check)) | Markdown that breaks the [style](style.md) rules, a link or `npm run` script that doesn't exist, a page its folder's index leaves out |
| Tests | Vitest | Any failing test in MoonVane, `packages/dsl`, `packages/core` or `packages/azure-devops`, such as a key or a setting that [no feature claims](#the-list-of-features) |
| Coverage | Vitest with `--coverage` ([Coverage](#coverage)) | A suite whose lines, statements, functions or branches fall under the floors in its vitest config |
| Build | `npm run build` | Any build error |
| App launch | `npm run test:smoke` under xvfb ([App launch](#app-launch)) | Any failing smoke test |
| Startup budget | `scripts/startup-budget.ts` ([Performance budgets](#performance-budgets)) | A startup time over its budget in `perf-budgets.json` |
| Memory budget | `scripts/memory-budget.ts` ([Performance budgets](#performance-budgets)) | Memory over its budget in `perf-budgets.json` |
| Bundle budget | `scripts/bundle-budget.ts` ([Performance budgets](#performance-budgets)) | The renderer's JS over its budget in `perf-budgets.json` |
| Performance trend | `scripts/perf-trend.ts`, on pushes to `main` only ([Performance budgets](#performance-budgets)) | Nothing: a trend only reports |
| Visual and accessibility | `npm run test:visual` ([Visual and accessibility checks](#visual-and-accessibility-checks)) | A serious or critical axe issue, or a view that throws a page error |
| Dependencies | `npm audit --omit=dev` | A high-severity advisory in what MoonVane or `@moonvane/core` ships |
| Packaged app | The Package workflow, not a required check ([The Package workflow](#the-package-workflow)) | A packaged app whose main can't load the workspace packages, or that can't load the session host, the Azure DevOps sync or the read-only host, misses an icon, packs the workspace packages' sources, or quits within 20 s of a start with a fresh profile |
| PR size | The `pr-size` job in `.github/workflows/ci.yml` | More than 1000 changed lines (lockfiles and Markdown excluded) without a `Large PR:` line in the description |

CI runs these as parallel jobs: the docs check, the visual checks (four jobs that share the files) and MoonVane's other
checks (including `@moonvane/dsl`, `@moonvane/core` and `@moonvane/azure-devops`). One job, `check`, gathers their results, and it is the status branch protection requires. A
pull request that only changes prose (`docs/` apart from `docs/design/boards/` and `docs/reference/`, and Markdown at
the root or a package's root) skips the builds and tests (`scripts/ci-scope.ts`); `check` still reports. Anything else,
the workflow included, runs them all. A push to `main` always runs everything. A newer push to a pull request cancels
its older run; runs on `main` are never cancelled, so every merge is checked.

`main` has a merge queue, so two pull requests that pass on their own can't break `main` together. Auto-merge
(`gh pr merge --auto --squash`) puts a green pull request in the queue; the queue runs the whole workflow
(`merge_group`) on the pull request on top of the latest `main` and the PRs ahead of it, and squash-merges it when
`check` passes. A pull request doesn't need to be up to date with `main` to join the queue. One that conflicts with
`main` still has to merge `main` in and resolve it first; one that fails in the queue leaves it, and has to be queued again once fixed.

### App launch

`npm run test:smoke` (`tests/smoke/app.smoke.test.ts`) has Playwright start the built Electron app with `@moonvane/core`'s
session host. Among its checks: the window opens on MoonVane's renderer (`app://kladler/`), which mounts the native
session view, the page can't reach Node, and a clicked external link reaches the browser while an unasked `window.open`
doesn't.

It then launches the app again and measures it:

- **Startup.** How long the relaunch takes to show the window and to bring its sessions back: `Startup:` in the log,
  and `dist/perf/startup.json`.
- **Memory.** With the sessions back and idle, the resident memory of main, the window's renderer and the shared
  session host, from Electron's `app.getAppMetrics()`: `Memory:` in the log, and `dist/perf/memory.json`.

`tests/smoke/break-out.smoke.test.ts` runs a hostile [drawing with code](reference/dsl-surfaces.md#drawings-with-code) in
the app (`tests/smoke/hostile-drawing.html`). It tries about 60 ways to reach the network, the page around it, the
computer and MoonVane, some of them again after a press, and the test fails when one gets something or anything is
heard outside. A new way to try is one line in that page. It fails too when the drawing's policy stops refusing an
address by itself, although the window has no network ([decision 0095](decisions/0095-drawings-with-code-run-sealed.md)).

`tests/smoke/example.smoke.test.ts` does the same with the Tour's example
([decision 1750](decisions/1750-the-tour-plays-the-app-in-a-sealed-frame.md)), whose page tries that drawing's ways too. It
also uses the example and checks that the window's `localStorage` stays as it was, that main heard nothing from the
frame, and that every IPC channel main answers refuses it. A new channel is checked without being named there.

### Coverage

CI runs each suite's tests with `--coverage` and prints its summary. Each suite's `vitest.config.ts` sets floors for
lines, statements, functions and branches, about a point under what its tests reached when they were set, and the step
fails under any of them. `npm run check` doesn't measure coverage. Why, and how the floors move, is in
[decision 0036](decisions/0036-test-coverage-floors.md). To see a suite's numbers locally:

```sh
npm test -- --coverage
npm test -w @moonvane/core -- --coverage
```

A PR that closes a gap may raise its suite's floors. One that has to lower a floor says why in its description.

### Performance budgets

Every budget is in `perf-budgets.json`. Each script below writes its numbers to the job summary and fails the job when
one is over its budget. Why budgets fail the build and trends don't is in
[decision 0021](decisions/0021-performance-budgets.md).

- **Startup budget.** `scripts/startup-budget.ts` runs after the smoke test and checks the two times in
  `dist/perf/startup.json`. Their budgets are about 1.5 × the slowest of at least 10 CI runs.
- **Memory budget.** `scripts/memory-budget.ts` runs after the smoke test and checks main, the window's renderer and
  the largest session in `dist/perf/memory.json`. The first budgets are about 1.5 × the first CI run, until at least
  10 CI runs on `main` give the numbers decision 0021 asks for.
- **Bundle budget.** `scripts/bundle-budget.ts` runs after `npm run build` and checks the renderer's total JS and its
  largest chunk in `dist/renderer/assets`. Shiki and its grammars, in `dist/renderer/assets/highlight`, load only
  when code is first coloured, so they have a budget of their own.
- **Performance trend.** On pushes to `main` only, `scripts/perf-trend.ts` downloads the `perf` artifacts of `main`'s
  last 10 finished runs (the MoonVane job reads Actions for this). It writes each startup and memory number, its median
  over those runs and this run's change in per cent to the job summary. The step can't fail the job.

CI uploads `dist/perf` as the `perf` artifact, so each run keeps its numbers. To check the bundle locally after
`npm run build`:

```sh
node --experimental-strip-types scripts/bundle-budget.ts
```

### Visual and accessibility checks

CI builds the component gallery (`npm run gallery`) and runs `npm run test:visual`, which runs every
`tests/visual/*.visual.test.ts` in Chromium with reduced motion:

- **Component gallery.** At 1440×900, a screenshot of the Mocha and the Latte half, and axe over the page.
- **The Tour's example.** The example in a page on localhost, where a subdomain gives it an origin of its own. A test
  that shows one gives only the window the stub bridge (`installAtTop` in `tests/visual/top-bridge.ts`), and starts
  Chromium with `FOCUS_RULE`, as the app does.
- **Every demonstration.** `tests/visual/demonstrations-<group>.visual.test.ts` plays each one in a group of the Tour's
  list to its last step, in the example as the Tour frames it. A step does what a person would and names what must be on
  screen after it, so a key that was rebound or a button that was renamed fails there, by the feature's name. The last
  step's picture is in `dist/screenshots/demonstrations/`. The steps stand with the feature in
  `src/renderer/tour/features/`, and what they start from in `src/renderer/example/starts/`.
- **Settings.** At 1120×800, opened from the sidebar in the main window, with a stub of main's bridge: each section in Mocha and Latte, and
  axe over each.
- **The main window.** At 1440×900, with a typed stub of main's bridge (`src/renderer/example/bridge.ts`, beside the example data): each view in Mocha and Latte, and axe over
  each. A view that calls the bridge in a way the stub lacks throws a page error, which fails the check.
- **The review's layout.** At 1440×900, a teammate's pull request with a line too long for its file
  (`tests/visual/review.visual.test.ts`): with Wrap off it scrolls inside the file and nothing else moves, in Mocha
  and Latte, and axe over it. The overview ruler's marks stay inside it, and a press or a drag on it scrolls.
- **A review's file list.** At 1440×900, the file tree beside its boards, its keys and its mark
  (`tests/visual/compare-file-tree.visual.test.ts`). A list ten times as tall as its box draws fewer than 100 rows
  wherever it is scrolled, and no frame shows a gap. The check counts rows, since times differ from machine to machine.
- **Labels on one line.** In every view the main window, Settings and Compare shoot, `brokenLabels`
  (`tests/visual/labels.ts`) fails on a tab, button or key chip whose label takes a second line or spills out. It sees
  only what is drawn, so give the example data every tab a view can have. The palette has a test of its own, in a wide
  and a narrow window.
- **The order of the styles.** A view's rules win over the shared ones in `src/ui/components.css` because they load after
  them, and the build decides that order, not the imports. `tests/visual/style-order.visual.test.ts` fails when a built
  page loads any other stylesheet first. The `small` group in `vite.renderer.config.ts` keeps the shared ones first.
- **Compare.** The side-by-sides below.

CI spreads the files over four jobs, *Visual 1/4* to *4/4*, with Vitest's `--shard`
([decision 1539](decisions/1539-vitest-runs-every-suite.md)). It deals out whole files by their paths, not by how long they
take. When one job runs much longer than the others, first give its longest file
`it.concurrent` for tests that each open a page of their own, as `compare.visual.test.ts` does. To run one job's files:

```sh
npm run test:visual -- --shard=2/4
```

The screenshots go to `dist/screenshots`. CI gathers the four jobs' in one `screenshots` artifact with each PR.

#### Compare a view with its board

`npm run compare` opens the built window with each board's example data, shoots it at 1440×900 in Mocha and Latte, and
writes it beside the board's render from `docs/design/boards` into `dist/screenshots/compare`. It covers the views the
main window shows and Settings (`tests/visual/compare.visual.test.ts`), and DevOps
(`tests/visual/compare-devops.visual.test.ts`), whose boards it draws from `docs/design/devops/mockups.html`, and a
review's diff (`tests/visual/compare-diff.visual.test.ts`), whose line colours it also measures; the diff's states, such as a selection, are
beside theirs in `tests/visual/compare-diff-states.visual.test.ts`, and the find box in
`tests/visual/compare-find.visual.test.ts`. Add your view's board there when it can. Run it
from a fresh build:

```sh
npm run build
npm run compare
```

Compare checks only that each view opens without a page error. Matching the build to the board is the PR author's job (rule 13 in
`AGENTS.md`), checked by `/design-review`. Why every UI PR shows the two side by side is in
[decision 0013](decisions/0013-build-what-the-board-shows.md).

### The list of features

`src/renderer/tour/features/` lists every feature, one file per group, and the Tour shows it.
`tests/renderer/tour/features.test.ts` fails on a row of the `?` sheet, a command of the palette or the command line, a
setting or a view that no feature claims, and names it. Add the claim to the feature it belongs to, or write a new
feature. What isn't a feature, such as Esc in a text field, goes in `unclaimed.ts` with why. An `id` never changes, as
what you tried is kept by it.

A new feature comes with these, in the pull request that builds it:

- **A demonstration**, or `noDemonstration`: one sentence that says why the Tour can't show it. A feature with neither
  doesn't compile.
- **What counts as using it**, in `src/renderer/tour/uses.ts`, unless a command or a setting it claims says that already.
  `tests/renderer/tour/uses.test.ts` names a feature that nothing can notice.

To write a demonstration, name in each step what you do and what must then be on screen, and use the example data in
`src/renderer/example/` or a new start in `src/renderer/example/starts/`. Build, then play it alone:
`npx vitest run --config vitest.visual.config.ts tests/visual/demonstrations-<group> -t "<id>"`.

Then bring [`reference/features.md`](reference/features.md) in line, which
`tests/docs/features-reference.test.ts` compares with the list.

### Docs check

`npm run lint:docs` runs [markdownlint](https://github.com/DavidAnson/markdownlint-cli2) (`.markdownlint-cli2.jsonc`)
and `scripts/check-docs.ts`. It runs in a job of its own on every pull request, prose-only ones too. It fails on:

- Markdown that breaks the [style](style.md) rules.
- A relative link or `#heading` that doesn't exist.
- An `npm run` script no `package.json` defines.
- A page under `docs/` its folder's `README.md` doesn't link.
- An em-dash, or a filler word the style guide rules out.

When the check is wrong about a line, see [When the docs check is wrong](#when-the-docs-check-is-wrong).

### The Package workflow

The Package workflow (`.github/workflows/package.yml`) builds the macOS app and the Linux AppImage for every push to
`main`, and for a pull request that touches the packaging. A newer push to a pull request cancels its older run; runs
on `main` are never cancelled, so a broken package shows within one merge. Package isn't a required check.

After `npm run package` (which runs `npm run build`, `npm run core:deps` and `electron-builder`), it copies the unpacked
app to a temporary directory outside the checkout so Node can't resolve the workspace's own `node_modules` above
`release/`. Against that isolated copy, it checks that `app.asar` holds every icon main loads, and of the workspace
packages only their `package.json` and `dist`: they are linked folders, which electron-builder packs whole, so
`electron-builder.yml` leaves the rest out by name. Because the packaged app disables the `runAsNode` fuse, the workflow
then verifies the packaged modules with `node` against the isolated copy:

- `@moonvane/core`'s session host, the Azure DevOps sync and Claude's read-only host (`read-only-host`) each load from
  the isolated resources folder, and stop with the line that says they run only inside MoonVane.
- Every workspace package entry main imports values from (`@moonvane/dsl`, `@moonvane/core` and its lean subpaths `cwd`,
  `default-model`, `diff`, `env`, `git-feeds`, `handoff`, `history`, `host-ask`, `json-file`, `plan`, `protocol`,
  `read-only`, plus `@moonvane/azure-devops` and its `protocol` subpath) resolves and imports from an extracted copy of `app.asar`.

Last, it starts the isolated packaged app itself with an empty profile (`--user-data-dir`) and an empty folder
(`--dir`), on Linux under xvfb. The app must still run 20 s later and write `main.log`. When it has quit, the step
prints its output, `main.log` and, on macOS, the newest crash report, whose stack says where it died
([issue 566](https://github.com/snuffish-labs/moonvane/issues/566)).

GitHub often has no macOS arm64 runner free. It then gives the job up after about 15 minutes, before its first step,
with "The job was not acquired by Runner of type hosted even after multiple attempts", and the run turns red. Nothing in
the change causes it. The Package again workflow (`.github/workflows/package-again.yml`) then runs that job again, up to
four times, so a run that stays red is a broken package or an hour without a runner. It leaves a run alone when a job
in it failed.

## Make the pictures again

The guide's pictures and the README's demo loop come from the build, so a change that shows in them makes them again
and commits them with the change.

### The guide's pictures

After a change to a view the guide pictures (`SHOTS` in `scripts/docs-screenshots.ts` lists each picture and its
board), run:

```sh
npm run docs:screenshots
```

It builds the window, takes `npm run compare`'s shots with each board's example data and the Settings check's shot of
each section, and copies them into `docs/guide/images`: Mocha as `<view>.png`, which GitHub shows in dark mode, and
Latte as `<view>-latte.png` for light mode (the `#gh-dark-mode-only` and `#gh-light-mode-only` ends of the image
links).

### The README's demo loop

After a change that shows in the loop, run:

```sh
npm run demo
```

It builds the window, plays one session from home to Review with the same stub bridge, then opens a teammate's pull
request and the sprint board. The example data is in `src/renderer/example/demo-data.ts`. The frames become
`assets/readme/demo.webp` (Mocha) and `assets/readme/demo-latte.webp` (Latte) with ffmpeg (it must be on your `PATH`):
lossless animated WebP at 1200 wide, about half a minute long. They stay in `dist/demo` to look at. Commit the two
files, and when the loop shows something new, change its description in `README.md` too.

It films in Playwright's Chromium, which `npx playwright-core install chromium` downloads. To use a Chrome or Chromium
you already have, set `CHROMIUM_PATH` to its program instead.

### The social preview

`assets/readme/social-preview.png` (1280×640, Mocha) is the card GitHub shows when the repository's link is pasted in
chat or a post. GitHub doesn't read it from the repository: after changing it, upload it again in the repository's
Settings › General › Social preview.

## Check how Claude writes surfaces

`npm run eval:dsl` scores the DSL that `SURFACE_PROMPT` (`packages/core/src/surfaces/prompt.ts`) teaches Claude to
write, and whether Claude shows an answer by itself. The corpus lives in `scripts/eval-dsl.ts`: surface tasks,
`surface-event` live actions that Claude answers with one `patch` block, plain questions whose answer belongs on a
surface or in the chat alone (`ANSWER_TASKS`), and malformed DSL whose diagnostics must name the fix. With no flags it checks each golden answer
and spends no tokens; `tests/docs/dsl-authoring-eval.test.ts` runs the same check in `npm test`.

After a change to `SURFACE_PROMPT`, ask Claude itself:

```sh
npm run eval:dsl -- --sdk --models sonnet,opus,haiku
```

Each model answers every task, and the eval prints a PASS or FAIL line per task, a pass rate per model, and one
Markdown table with a column per model. It exits with an error when a model passes fewer than `--min-pass` of the
tasks (0.9 by default).

- **`--sdk`** signs in with your Claude subscription and **`--cli`** runs the `claude` command. **`--live`**, or
  `--models` on its own, calls the API when `ANTHROPIC_API_KEY` is set and uses the subscription otherwise. The API
  needs full model ids in `--models`.
- **`--model <name>`** runs one model instead of `--models`.
- **`--task <id>`** runs one task, and **`--verbose`** prints each answer that fails.

## Add a kind to Needs you

Needs you, the answer panel, the menu bar, the Dock and the notifications all read one list
([Architecture](architecture.md#needs-you)). For something new to wait in it:

1. In `src/shared/cards.ts`, give it a type in `Entry`, with the subject it is about, and its words in `WORDS`. If it is
   quiet, it stands in `QUIET` too, and needs only its kind and its row.
2. In `src/shared/entries.ts`, take what its source hands over, put it in its place in `list`, and say which are
   news.
3. In `src/renderer/needs-you/`, give it its chip (`place.ts`), where its ↵ goes (`answeredAt` in `ways.ts`), and what its
   open card shows (`OpenBody` in `NeedsYou.tsx`).
4. Add it to `KINDS` in `tests/main/needs-you/alerts.test.ts`, which checks that it counts and notifies, or does neither,
   and to the table in `tests/renderer/needs-you/ways.test.tsx`, which checks where it takes you.

The compiler asks for the words, the chip, where ↵ goes and the row in `KINDS`. The counts, the badge, the menu bar, the panel and the
notifications need nothing more.

## When the docs check is wrong

Skip the line on purpose and say why:

- **A markdownlint rule.** Put `<!-- markdownlint-disable-next-line MD033 -- why -->` on the line above, naming the
  one rule.
- **The link and script check.** It reads no comments, but it ignores anything in backticks or a code block. Write a
  path or command that is meant not to exist (a file in another project, a script in a fixture) as code, and fix
  every other one.

## Agent hooks

`.claude/settings.json` gives every Claude Code session in this repo two hooks: after each edit, Biome formats the
file (`scripts/hooks/format-edited.mjs`); before a turn ends with uncommitted changes, typecheck and lint must pass
(`scripts/hooks/check-before-stop.mjs`), or the output goes back to the agent. Tests stay with `npm run check`, since
they take longer.

## Commits and branches

- Squash-merge only, so `main` has one commit per PR. The PR title is that commit's subject: a plain imperative
  sentence ("Bounce the Dock when a card opens unseen"), no `feat:` prefixes. The body says why.
- A PR closes only the issue it finishes: `Fixes #N` once, on its own line under *Plan step*, and Fixes, Closes or
  Resolves nowhere else in its title, description or commits, since GitHub closes every issue they name. An earlier
  part of a multi-part step writes `Part of #N`. A combined PR has one `Fixes #N` line for each issue it finishes.
- Agent branches are named by the session (`claude/…`); a person's branches by topic.
- No force-pushes to `main`. Merged branches are deleted.

## Dependencies

- Prefer Node, Electron and what is already here. A new runtime dependency is named and justified in the PR.
- Dependabot opens grouped updates once a week for npm and GitHub Actions. Electron majors and TypeScript majors are
  reviewed by hand, since they can change behaviour beyond what the tests see.
- Biome and Knip are pinned exactly, so a formatter update never shows up as noise in a feature PR.

## Decisions

Engineering choices go in [`decisions/`](decisions/) as short numbered records, in the same format Visual
Companion writes when a screen is approved, so both kinds sit together. Design choices for views stay in the log
at the bottom of [`design/README.md`](design/README.md). A record is never edited to say something else; a new one
supersedes it.
