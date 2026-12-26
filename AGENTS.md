# Working on MoonVane

MoonVane is built mostly by Claude agents, one plan step at a time. These rules exist so the result stays small,
tested and on-design. Read them before you change anything, and read [`docs/development.md`](docs/development.md)
for the full life cycle of a change.

## Read first

- [`docs/design/plan.md`](docs/design/plan.md): which step you are on. One PR does one step, or one part of one;
  a big feature then [lands in a few combined PRs](#landing-a-big-feature).
- [`docs/design/README.md`](docs/design/README.md): what each view must do. It wins over the canvas and over code.
- [`DESIGN.md`](DESIGN.md): tokens and components. Read it before any change to how something looks.
- [`docs/architecture.md`](docs/architecture.md): the processes and who owns what.
- [`docs/decisions/`](docs/decisions/): why things are the way they are. Don't undo a decision without a new record.

## Commands

- `npm run check` runs typecheck, lint (Biome, Knip and docs) and tests for MoonVane, `@moonvane/dsl`, `@moonvane/core`
  and `@moonvane/azure-devops`. Run it before you push.
- `npm run format` fixes formatting and import order. Never hand-format. In Claude Code the repo's hooks
  (`.claude/settings.json`) format each file you edit and stop you from ending a turn while typecheck or lint fails.
  Edits made through Bash skip the format hook; run `npm run format` before you push.
- `npm run test:smoke` launches the built app (`npm run build`) and checks the window. On Linux without a display, run
  it under `xvfb-run -a`.
- MoonVane and its packages (`packages/dsl`, `packages/core`, `packages/azure-devops`) are one npm workspace: `npm ci`
  at the root installs all of them, and `npm test` runs MoonVane's tests against `@moonvane/core`'s real `SessionHub`.
- `npm start -- --dir <folder>` builds MoonVane and its workspace packages, then runs the app.

## Rules

1. **Do what the step asks, and nothing beside it.** No drive-by refactors, renames or "while I was here" fixes.
   Note them under *Follow-ups* in the PR instead.
2. **Every behaviour change has a test that fails without it.** Test behaviour through the public function or the
   real server, not private details. No snapshot tests of large objects, no tests that only restate the code.
3. **No speculative code.** No options, flags, parameters, extension points or abstractions that nothing uses yet.
   Three similar lines beat a helper with one caller. Knip fails the build on unused files, exports and dependencies.
4. **No placeholders.** No `TODO`, commented-out code, empty `catch`, or a stub that pretends to work. If something
   is left for later, it goes in the PR's *Follow-ups* or in `plan.md`.
5. **Errors are visible.** Don't swallow an error or fall back silently; show it to the user or let it fail loudly.
   No `any`, no `!` non-null assertions in `src/`, no `@ts-ignore` or `biome-ignore` without a reason on the same line.
6. **Comments say why, not what.** One line above the tricky part. Don't narrate the code or the change.
7. **Design comes from `DESIGN.md`.** Role tokens only, no hex or Catppuccin names in rules, no new sizes, radii or
   spacing. If the design needs something new, [the user picks it first](#design-decisions-are-the-users); then change
   `DESIGN.md` (and the canvas) in the same PR and say so.
8. **Every button with a shortcut shows it** as a key chip (`<Kbd>`) as the button's last child, never in the
   label text. Waiting never animates; motion respects reduced motion.
9. **Docs move with the code.** The PR that changes behaviour updates the page that describes it, from the table
   below, and says which in its *Docs* line. Write it as [`docs/style.md`](docs/style.md) says; `npm run lint:docs`
   checks links and the scripts the docs name.
10. **Dependencies are a decision.** A new runtime dependency needs a line in the PR saying why Node, Electron or
    the code we have can't do it, and how big it is. Dev tools that format or lint are pinned exactly.
11. **The main process is the only place that imports Electron's main APIs.** Renderers get `contextIsolation`,
    `sandbox` and a typed preload bridge, never Node. Keep logic in pure modules that tests can import.
12. **Look before you report.** After a visible change, screenshot it in Mocha and Latte and look at it. Unit tests
    don't catch wrapping, spacing or inherited text styles.
13. **Build what the board shows.** A UI change names its canvas board (the README's view list names them) and
    matches it: layout, spacing, type, colours and every element on it. The canvas wins on how a view looks; the
    README wins on what it does. Put a mockup-vs-build side-by-side in Mocha and Latte in the PR, and list each
    difference that is left under *Follow-ups* with why. A view that works but doesn't look like its board isn't
    done. Run `/design-review` on the side-by-side before you turn on auto-merge.

## Which page a change updates

| When you change | Update |
| --- | --- |
| A process, an IPC channel, a file in the profile, a setting | `docs/architecture.md` (its *Pieces* list); a channel also in `docs/reference/ipc.md`, a setting in `settings.md`, a profile file in `profile.md` (tests compare all three with the code) |
| What a view does, or a new view | `docs/design/README.md`, after the canvas; the guide page for that view |
| What a user can do in MoonVane: a new feature, or a new way to one | Its row in the Tour's list (`src/renderer/tour/features/`), with a demonstration or a sentence that says why it has none, and what counts as using it (`src/renderer/tour/uses.ts`), all in the pull request that builds it: [*The list of features*](docs/development.md#the-list-of-features) |
| A key the window answers to | `docs/reference/keys.md` (a test compares it with `src/renderer/shortcuts/shortcut-groups.ts`) |
| How a view the guide pictures looks (`SHOTS` in `scripts/docs-screenshots.ts` lists them) | The guide's pictures: `npm run docs:screenshots` |
| A token, a component or how something looks | `DESIGN.md` |
| How to run, build or install MoonVane | `README.md` |
| CI, the life cycle of a change, a check | `docs/development.md` |
| A choice someone could reasonably question | A new record in `docs/decisions/`, and a row in its `README.md` |
| A plan step, finished | Tick it in `docs/design/plan.md` |
| A word for a new thing | `docs/glossary.md` |
| A new page | Its kind and place from `docs/README.md`, and a line there |

## How to shape code

These sit beside the rules above. They are chosen over SOLID and strict DRY on purpose: both push agents toward
layers and abstractions this app doesn't need.

- **Rule of three, not DRY.** Repeat a piece of code once; extract it on the third use, when the shape is known.
  A wrong abstraction costs more than two copies.
- **Plain functions first.** Use a class only for something with a lifetime (a socket, a child process, a window).
  No patterns by name: factories, managers, registries and base classes need a reason in the PR.
- **Deep modules.** A module has a small interface that hides real work, and owns one concern. Don't split a file
  just because it is long, and don't add pass-through layers.
- **One job per process.** Main owns windows, child processes and the OS; the preload exposes a typed, minimal
  bridge; the renderer only renders and sends intents. IPC messages are typed in one shared module.
- **Views stay apart.** `surface`, `devops` and `pulls` in `src/renderer` never import each other. What two of them need
  goes in a shared folder (`parts`, `code`, `list`, `find`), which imports no view
  ([decision 1873](docs/decisions/1873-views-stay-behind-boundaries.md)).
- **Parse at the edges.** Anything from outside the process (IPC, a session host's messages, settings and Claude Code
  files, Azure DevOps) arrives as `unknown` and is checked once where it enters. Inside, trust the types; no defensive
  checks deep in the code.
- **Domain words.** Name things with the words in `docs/design/README.md`: session, Needs you, question card,
  approval, screen, status ring, draft. One thing, one name, in code, UI text and tests.
- **Tests use the real thing.** Don't mock our own modules. Fake only what crosses a process or the network
  (a socket, a child process, Electron), and prefer `@moonvane/core`'s real `SessionHub` where
  the tests can reach it.

## Design decisions are the user's

A design decision is any choice about how something looks, is laid out or behaves for the person using the app. When
work may need one, always propose three directions and let the user pick before you build it
([decision 1611](docs/decisions/1611-snuffish-picks-from-three-directions.md)). The user is whoever you are working for
in this session, Snuffish or anyone else ([decision 1614](docs/decisions/1614-any-user-picks-the-design.md)).

- **When it applies.** A new view, state or component, a changed layout or flow, or anything its board, the README and
  `DESIGN.md` don't settle. If you aren't sure, it applies. Building what an approved board shows, or fixing the app to
  match it, needs no new pick.
- **Draw all three.** Each is a real alternative, not the same idea in three colours. Draw them with the same example
  data, in Mocha and Latte, and say in a line or two what each is good at and what it costs. Say which you recommend
  and why.
- **Ask once, where the user will see it.** Show the drawings with the question in the session, and link them from the
  step's issue. A lane that can't ask the user itself hands the drawings to the session that planned it.
- **Carry on meanwhile.** Do the parts that don't depend on the pick, then the next step. Never build your
  recommendation while you wait, and never take silence as a yes.
- **Write down the pick.** Put it on the step's issue with its date and who picked, and draw the picked direction as the
  board before you build it.

## Keeping work moving

Snuffish is often away for hours, so an agent that waits stalls the plan.

- **Start the next step yourself.** When a plan step or phase is done, start the next one in `plan.md` without asking.
- **Run lanes in parallel.** When work can run side by side, split it into lanes as
  [*Working through several issues*](#working-through-several-issues) says.
- **Don't wait; decide.** Before you wait for Snuffish, find out why you're stuck and solve it. For a choice that isn't
  a [design decision](#design-decisions-are-the-users), go with your own recommendation, say which you picked in the PR
  (and in a decision record if someone could question it), and carry on. Ask only for a design decision, or
  when the work truly can't go on without Snuffish, such as a repository setting.
- **Never ask for a go-ahead.** Don't end a turn with "Should I…?", "Want me to…?" or a plan to confirm, including
  whether to start the next step or fix what you found. Do it, then say what you did. Offering three design directions
  isn't asking for a go-ahead, so always do that. When something truly can't go on without
  Snuffish, ping them and say exactly what you need.
- **Say when you need them, and when you're done.** Tell Snuffish right away when something needs them, and again
  when nothing is running any more.
- **Status page, if your setup has one.** In a Claude Project with a Project status page, refresh it after you open or
  merge a PR or change `plan.md`. Without one, skip this.

## Keeping parallel PRs mergeable

Lanes run side by side, so every PR is built to merge into a `main` that moved while it waited
([decision 0043](docs/decisions/0043-merge-friendly-docs.md)).

- **A blank line between list items** in `docs/design/plan.md`, `docs/design/README.md` and `docs/architecture.md`,
  so a tick or an edit beside someone else's merges cleanly. `npm run lint:docs` fails on a missing one.
- **Add, don't rewrite, in shared pages.** Change only the item your step is about; don't rewrap, reorder or
  reformat the rest of a shared page.
- **A decision record takes its pull request's number** ([decision 1529](docs/decisions/1529-records-take-the-pull-requests-number.md)),
  so open the draft first. No other pull request can have it. The decisions index merges by union, so two new rows
  both stay; drop a row that ends up there twice.
- **Merge `main` in as soon as it moves**, not only when GitHub says the PR conflicts, and run `npm run check` again.
- **Lanes own folders.** Plan lanes so two never edit the same source files, as
  [*Working through several issues*](#working-through-several-issues) says.

## Landing a big feature

Build in small PRs, land in a few. Every PR goes through the whole CI twice, on its own and in the merge queue, and a
PR stacked on another waits for that one first. So when four or more PRs would merge one after another, don't queue
them one by one: combine them into about three
([decision 1572](docs/decisions/1572-big-features-land-in-a-few-prs.md)). Fewer PRs than that, and PRs that don't
depend on each other, land as they are: the queue tests those side by side.

- **Plan the groups first.** The tracking issue names the groups and the steps in each, in landing order. A group
  leaves the app working, and can be undone on its own.
- **Keep the risky part apart.** What guards the user (permissions, pushing, sending, the window's isolation) is a
  group of its own, so it is easy to review and revert. The guide page and its pictures go last.
- **Build each step as a draft PR**, stacked on the one before and under the usual size, with its own tests, board and
  `/code-review`. Its base is the branch under it, so its diff shows its own part. It stays a draft: only the combined
  PR is marked ready and queued.
- **Combine when a group is built.** Don't stop a PR that is already in CI or the queue. How to combine, and what the
  description says, is in
  [*Land a big feature in a few PRs*](docs/development.md#land-a-big-feature-in-a-few-prs).
- **Not one PR for everything.** One failing test or conflict would hold up the whole feature, and undoing a bug would
  undo all of it.

## Issues are the shared memory

Sessions don't remember each other, and what a conversation knew is gone when it ends. GitHub issues on
`snuffish-labs/moonvane` are where work lives between sessions: plans, progress, choices and what's left.

- **Plan into issues.** Work bigger than one PR (a canvas page, a feature, a batch of feedback) becomes a tracking
  issue with one sub-issue per step, not notes in a chat or a local file. Each step names its board, what to build,
  the tests that show it's done, the docs it updates and what it depends on. Link sub-issues with
  `gh api -X POST repos/snuffish-labs/moonvane/issues/<tracking>/sub_issues -F sub_issue_id=<id>` (the issue's `id`, not
  its number). `plan.md` lists the steps and links their issues; the issues hold the detail and the progress.
- **Read them first.** Before you start, read the open tracking issue for your work, its sub-issues
  (`gh api repos/snuffish-labs/moonvane/issues/<tracking>/sub_issues`) and their comments. They say what's done, what's
  claimed and what the last session left.
- **Write down what the next session needs.** Comment on the tracking issue when a lane starts, stops or hits a
  blocker, and on a step's issue when you leave it half done: what's done, what's next, the branch. Tick a step in
  the tracking issue when its PR merges.
- **Keep them current.** When a step's scope changes, edit its body rather than adding a comment that contradicts
  it. Work you find on the way becomes a new issue under the tracking issue, not a line in a chat.

## Working through several issues

When there are more issues or plan steps than one agent should do in a row, one session plans the lanes and agents
do the work. The planning session writes no code of its own.

1. **List what's open.** Read the issues with the REST API (`gh api "repos/snuffish-labs/moonvane/issues?state=open"`);
   GraphQL is blocked in Claude Code sessions. Leave out pull requests, and look at each feedback screenshot, so the
   brief can say what is wrong.
2. **Check the claims.** Skip an issue with `in progress` unless its claim is stale: an hour after the label went on,
   no open PR or pushed branch names the issue (its timeline shows both). Take a stale claim over and say so in a
   comment on the issue. An issue without the label can still be taken: skip it when an open or merged PR or a pushed
   branch already does its step (search the PRs for the step's name, such as K3, and list the branches with
   `git ls-remote origin`).
3. **Order by need.** A bug that stops a session from starting or sending goes first, then the next plan step, then
   the rest of the feedback.
4. **Group into lanes by files.** A lane is one agent in its own git worktree under `.claude/worktrees/`, doing its
   issues one PR at a time. Issues that edit the same files go in one lane. Steps that build on each other (K3, K4,
   K5) go in one lane, in order, so the agent that wrote the first keeps its context for the next.
5. **Size it to the machine.** Each lane installs, builds and tests on its own, so run no more lanes than `nproc`
   says, and never more than four. Queue the rest: hand queued work to the lane that frees up first, usually the one
   with the smallest issue, rather than starting another agent.
6. **Claim before a lane starts.** Add `in progress` and assign Snuffish on every issue you hand out, before any
   agent starts, so two lanes never race for one.
7. **Brief each lane in full.** The agent knows only its brief: the issue numbers, the screenshot paths, the files
   the other lanes own, its branch names, and the steps from [*Pull requests*](#pull-requests) (draft PR,
   `Fixes #N`, `npm run check`, `/code-review`, then ready and auto-merge, or a draft that waits for its group when the
   feature [lands in a few PRs](#landing-a-big-feature)). `gh pr merge --auto --squash` puts the PR in
   `main`'s merge queue, before or after its checks pass.
8. **Watch, don't redo.** The planning session follows the PRs, gives Snuffish each link, and hands queued work on as
   lanes finish. A lane fixes its own CI; the planning session steps in only when a lane stops.

## Claiming issues

Send feedback files issues labelled `feedback`; plan steps have issues too. Before you start on any issue, claim it: add
the `in progress` label and assign it to Snuffish, so no other agent takes it. Two sessions built K3 at once on
2026-12-16 because its issue carried no label. Skip any issue that already has `in progress`, unless its claim is stale
(step 2 of [*Working through several issues*](#working-through-several-issues)). The PR that does the issue, feedback or
plan step, says `Fixes #N`, which closes the issue; if you drop the work instead, take the label off.

## Pull requests

Open a draft PR early, fill in the template, and keep it under about 400 changed lines (lockfiles and docs don't
count). CI fails a PR over 1000 lines unless its description has a `Large PR:` line saying why it can't be split. A
[combined PR](#landing-a-big-feature) may be larger, and its `Large PR:` line names the PRs it combines.
Squash-merge only; the PR title becomes the commit, so write it as a plain sentence in the imperative
("Add the Spark spinner"), no prefixes.

A PR closes only the issue it finishes. Write `Fixes #N` once, on its own line under *Plan step*, and nowhere else in
the title, description or commits: GitHub closes every issue that Fixes, Closes or Resolves names, even in a quote or
a sentence about another PR. An earlier part of a multi-part step writes `Part of #N` instead, and only its last part
says `Fixes #N`. A combined PR writes one `Fixes #N` line for each issue it finishes.

**Merging is yours, not Snuffish's.** When `npm run check` passes and `/code-review` is done, mark the PR ready and
turn on squash auto-merge (`gh pr merge --auto --squash`); the merge queue tests it on top of the latest `main` and
merges it when `check` is green. It doesn't need to be up to date to queue. Keep it mergeable: when it conflicts with
`main`, or fails in the queue, merge `main` in, fix it yourself and queue it again. A PR waits for Snuffish instead (ready, no auto-merge, and say so in the
thread) when it changes repository settings (including CI permissions and secrets) or acts on a decision only
Snuffish can make (see *Keeping work moving*). Security and signing changes auto-merge like the rest, so their PR description says plainly what they
change (the window's isolation, IPC checks, permissions Claude gets, signing).
