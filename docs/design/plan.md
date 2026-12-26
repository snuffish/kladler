# Build plan

How the [design base](README.md) gets built, as a series of pull requests. Each one is mergeable on its own, leaves the app working, and meets the definition of done in [`../development.md`](../development.md): tests, screenshots in Mocha and Latte at 1440×900 compared with the canvas, and a `/design-review` pass. From phase 0a on, vc lives in this repository and every PR goes to `snuffish-labs/moonvane`.

Every step that changes a view names its board (the README's view list), and is ticked only when the build matches
that board or the PR lists what is left. Steps ticked before 2026-12-16 were checked for behaviour, not look; the
gaps found then are in the *Match the mockups* items under M1.

**Status:** approved by Snuffish on 2026-12-15; split into milestones the same day so that a thin version is usable
every day before the rest is built. Finished items are marked ✓.

The design base describes the whole app. This plan builds it in milestones: each one ends in something Snuffish
uses, and nothing from a later milestone or from [Ideas](#ideas) is built early. An idea moves into a milestone only
when Snuffish asks for it; until then it stays here, on the canvas and in the README.

## M0 · Foundation

### 1. Tokens and the Spark (`/ds-make`) ✓

- ✓ `src/ui/tokens.css`: every role in `DESIGN.md` for Mocha and Latte, type scale (with `--text-3xl`), spacing, radii, `--code-*` syntax roles. Theme follows the system through `color-scheme`; the manual override is `nativeTheme.themeSource`, set from Settings in M2.

- ✓ A contrast test in vitest over the pairs in `DESIGN.md`, so a Latte change that drops below AA fails CI.

- ✓ A test that fails on hex or Catppuccin names used outside `tokens.css`, so rules stay on role tokens.

- ✓ Figtree and JetBrains Mono bundled with `@fontsource`.

- ✓ The Spark as one SVG component, the four spinners in CSS, reduced-motion fallback.

- ✓ Icon assets: 1024 master, `.icns`, Latte appearance, menu-bar template image, Dock state variants.

- ✓ Base components: button, card, question card, status pill, status ring, pane, session row, key chip, draft comment, diff line, file row.

### Phase 0: Klådler takes over orchestration

From [decision 0002](../decisions/0002-kladler-orchestrates.md). Four PRs, each leaving vc and Klådler working with
every test green. M1 builds on it.

- ✓ **0a. One repository.** vc moves in as `packages/vc`; its CI (unit and end-to-end) runs here. No code changes.
  vc's history was left squashed (PR 10); it stays in the `snuffish/visual-companion` repository.

- ✓ **0b. The core.** The SDK session and its billing checks, the transcript, cards, subagents, history and the
  session switch rules move to `packages/core`; vc's server uses them, so vc behaves exactly as before (PRs 24–35).
  The runner, switcher and settings stay in vc's Hub until 0d: the one session API is designed there, against its
  first real caller (Snuffish, 2026-12-15).

- ✓ **0c. The feature contract.** vc's screens, compare, contracts, Live, surfaces, records, the mixed-pick gate and
  `/vc:*` skills register with a session as one `Feature`: MCP servers, hooks, a prompt append and a plugin folder.
  Written for vc only. Panes join the contract in 0d, when Klådler has a renderer to put them in. Features are
  packages in this repository, not runtime plugins ([decision 0007](../decisions/0007-features-are-packages.md)).

- ✓ **0d. Klådler runs sessions.** The core gets one session API (agent, transcript, cards, settings and switching
  behind it), built for the `utilityProcess` that runs it. Main starts each session in a `utilityProcess` with the core and the vc feature;
  the renderer shows Klådler's chat and cards with vc's panes, which the feature contract gains here. `vc-protocol.ts` and the card socket retire, and so do vc's own server, browser app, `vc` command and `vc mcp`.
  Five PRs or more, each leaving the app working:

  - ✓ **0d1. A session host in a `utilityProcess`.** Main forks vc's session (server, Hub, core `Agent` with the vc
    feature) with `utilityProcess.fork` instead of spawning `bin/vc`. The window and cards work as before.

  - ✓ **0d2. Cards over a `MessagePort`.** The host posts core `Card`s to main and takes answers back on a port; the
    `CardWatcher` WebSocket and `vc-protocol.ts` retire.

  - ✓ **0d3. The session API.** The window's page reaches its session over a port from main (`MessageChannelMain`)
    instead of a WebSocket, carrying the Hub's own typed messages. Snuffish chose to reuse the Hub's protocol over a
    new core `Session` class (2026-12-15); one comes only if a second caller needs it.

  - ✓ **0d4. Klådler's renderer.** A React renderer with a typed preload bridge to the session; it shows the chat and
    cards (moved from vc's `web/chat`) and vc's panes, which join the feature contract. The window loads it instead
    of vc's URL. Screens keep their own loopback ports (decision 0002). Four PRs:

    - ✓ **0d4a. The page comes from Klådler** ([decision 0008](../decisions/0008-page-from-kladler.md)). The window loads vc's built page from Klådler's own `app://` scheme,
      with the same content security policy vc sends, instead of vc's loopback URL; vc's server keeps only screens,
      Live and `vc show`. The Live port today lets in only same-site frames from 127.0.0.1, so it learns to trust
      Klådler's page by a per-launch key that main puts on the page's own frame loads. Smoke test: the page's origin is `app://`, chat, a screen and Live still work.

    - ✓ **0d4b. Klådler's renderer root.** `src/renderer` is Klådler's own build, served on `app://kladler`; it mounts
      vc's session view, which `packages/vc` exports as `visual-companion/session-view`. The window keeps its native
      title bar until step 2 draws Klådler's chrome.

    - ✓ **0d4c. Chat and cards in Klådler.** The chat, composer and the approval, question and trust cards move from
      vc's `web/chat` into the renderer, on the base components from step 1. vc's view keeps its panes. Three PRs,
      each with Mocha and Latte screenshots and `/design-review`:

      - ✓ **0d4c1. Session state in the renderer.** The session's connection, its reduced state and the chat stream
        are one `Session` object outside React, which Klådler's renderer makes and owns, one per window, and hands to
        vc's view (`createSession`, `mountSessionView(el, session)`); vc's own page makes its own. The code stays in
        vc's web folder until 0d4c2 and 0d4c3 move the views that read it.

      - ✓ **0d4c2. The chat in Klådler.** The message list and composer (`⌘L`) render from Klådler beside vc's stage,
        on Mocka components; vc's view stops drawing its chat column. vc's chat is about 1,300 lines that must pass
        Klådler's stricter tsconfig, Biome and Knip as they move, so three PRs:

        - ✓ **0d4c2a. Messages.** A message, its markdown, code blocks, images, tool progress and notices as Klådler
          components in `src/renderer/chat`, with tests and gallery entries; nothing uses them in the window yet.
          Three PRs:

          - [x] **0d4c2a1. Chat text.** Claude's Markdown, code blocks with Preview and Copy, and the file preview
            dialog, on ui-sdk's Dialog and Tabs (decision 0004) and TanStack Markdown.

          - [x] **0d4c2a2. Claude's turn.** Claude's side of a message from the session's chat stream: replies
            (the final one with Preview), thinking, and tool lines with their status marks, three or more folded.

          - [x] **0d4c2a3. The user's message.** The user's text with its code blocks, pasted images and their viewer,
            `!` command output and notices.

        - ✓ **0d4c2b. The composer.** Text, pasted images, slash commands and `⌘L`, as a Klådler component, the same.
          Two PRs; `⌘L` comes with the chat column, which owns the window's keys:

          - [x] **0d4c2b1. The message box.** Enter to send, new lines, ``` blocks, the `/` command menu, `!` shell
            mode, and Arrow Up and Down through sent messages.

          - [x] **0d4c2b2. Pasted images.** Paste or drop images: scaled to Claude's limits, shown as removable
            thumbnails, sent with the next message.

        - ✓ **0d4c2c. The chat column.** Klådler renders the column from the window's `Session` (`useChat` on its chat
          stream) beside vc's stage, and vc's view drops its own; subagents stay in vc's view until 0d4d. vc still
          lays out the window until 0d4d (drawer, phone tabs, the screen's Send sharing the draft), so the column
          goes into vc's layout through one slot rather than beside it. Two PRs:

          - [x] **0d4c2c1. The chat log.** The message list from a session's messages (`ClaudeTurn`, `UserMessage`,
            `SessionNote`), following new output only while the reader is at the bottom, the Working line (the
            region's one Twinkle spinner, phase, elapsed time and Stop) and the empty chat's starter chips, as
            Klådler components with tests and gallery entries.

          - [x] **0d4c2c2. The chat slot.** vc's session view takes a `chat` render function from Klådler, typed in
            `session-view.api.d.ts`: vc hands it what it still owns (the draft and its setter, so the screen's Send
            and quotes keep working, `send`, busy and live state, slash commands, the attachments, the messages
            and a focus signal for `⌘L`, and its cards, subagent bar and drawer header as rendered nodes), and
            Klådler returns the column (`ChatColumn`): the chat log and the message box. `useChat` stays in vc
            for now, because the screen's Send and the strip's unread count read the same stream; it moves with
            the layout in 0d4d. vc's own `Rail` and chat components stay only for its browser page, and go with it
            in 0d5.

      - ✓ **0d4c3. Cards in Klådler.** Approval, question and trust cards render from Klådler on the step 1
        `Card` and `QuestionCard`, answered over the same session; vc's card views go. Two PRs:

        - [x] **0d4c3a. Approval and trust cards.** vc's chat slot hands Klådler the open cards as data and an
          `answer` function; Klådler's `Approval` and `FolderTrust` render them on `Card`. Question cards still
          render through vc's prompt, which the slot passes as a render function until 0d4c3b.

        - [x] **0d4c3b. The question card.** `QuestionCard` grows what `AskUserQuestion` needs (several questions in
          steps, an Other answer, option previews in a sandboxed frame) and renders in the chat; vc's question
          prompt and card views go from the slot.

    - **0d4d. Panes join the feature contract.** Moved into M1 steps 2 and 3 (Snuffish, 2026-12-16): the pane
      contract and the window's layout are built once, against the real window (title bar, sidebar, sessions) and
      step 3's one pane model, instead of first rebuilding today's chat-and-stage layout. Until then vc's session
      view lays out the window, with Klådler's chat and cards in its slot.

  - ✓ **0d5. vc retires as an app.** Its browser entry, `vc` command and `vc mcp` go; its end-to-end tests move to the
    renderer. Three steps, the tests first so nothing goes untested while the entry goes:

    - [x] **0d5a. Klådler starts the session host itself.** Main forks vc's session host module with its options
      (folder, ports, the page origin and Live key) instead of running `bin/vc` and reading its
      `Visual Companion: <url>` line. The `vc` launcher is left only for the terminal until 0d5c.

    - [x] **0d5b. vc's end-to-end tests drive Klådler's page.** The harness serves `dist/renderer` and hands the page
      its session through an in-process bridge to a Hub tab (as the session port does), not `/ws`. Tests of the
      chat and cards now meet Klådler's; the rest keep their checks. One PR per lane of tests if it runs long.

    - ✓ **0d5c. The browser app goes.** vc's browser entry (`main.tsx`, `index.html`), `/ws`, the `vc` command and
      its subcommands, `vc mcp`, its old `desktop/` shell and their tests and docs go. Decision 0002 already
      retires them; `docs/architecture.md` and vc's docs say so. Mostly deletions, so four PRs by what goes:

      - [x] **0d5c1. `vc mcp` goes.** Its MCP server, the MCP App card runtime and its build, and the inbox that
        handed its cards to a running vc through `vc show`'s route. First, because it uses that route.

      - [x] **0d5c2. The terminal subcommands go.** `vc show` (its `/api/show` route and run files), `vc doctor`,
        `vc decisions`, `vc why` and `vc check`, with their tests. The decision log and records they read stay:
        the session's own tools and panes use them.

      - ✓ **0d5c3. The browser page and the launcher go.** Two PRs, because the page's WebSocket is what vc's page
        tests and the docs screenshots still talk to:

        - [x] **0d5c3a. The launcher.** `bin/vc`, `install.sh`, `--open`, `--dev` and its reloads, and the old
          `desktop/` shell (it ran `bin/vc`), with the launcher in Klådler's packaging.

        - ✓ **0d5c3b. The page.** Three PRs, server first, so the page never loses its only way to a session:

          - [x] **0d5c3b1. The app port.** The app port, its page, assets and `/ws` go, and the host runs only with
            Klådler's port; the e2e harness and `docs:screenshots` serve `dist/renderer` themselves. Screen frames
            and Live keep their listeners.

          - [x] **0d5c3b2. The page's entry.** vc's `main.tsx`, `index.html` and app build, and the page's WebSocket
            fallback; vc's page tests give the session a fake socket instead of stubbing `WebSocket`.

          - [x] **0d5c3b3. vc's own chat.** The chat column and cards vc's view draws when Klådler passes no chat slot.

      - [x] **0d5c4. The docs.** vc's README, guide and architecture rewritten for a feature package of Klådler.

## M1 · Daily driver

Replaces the terminal for Snuffish's own work: several sessions, the questions they ask, and a look at what Claude
changed.

### Match the mockups

Found on 2026-12-16: the views below work but don't look like their boards. One PR per view; each attaches the
mockup-vs-build side-by-side (rule 13 in `AGENTS.md`). The full list of gaps is in the PR that added this section.

- ✓ **MM1. Title bar and status bar** (*Answer from the queue*, *Review a screen*): breadcrumb with status ring,
  ⌘K search field, waiting pill, theme toggle; status bar says what the session does, then model · effort · context
  (PR 174).

- ✓ **MM2. Sidebar rows and the empty list** (*Answer from the queue*, *First run*): the session's title, not its
  folder; usage at the sidebar's foot; the dashed drop target (PR 184).

- ✓ **MM3. Session view** (*Review a screen*): chat 360px beside the stage, docked inspector, the stage header, no
  floating vc toolbars, screens in the app theme (PRs 182, 192, 197, 200, 202, 205, 213; the whole chat with no
  screen, 284). Left: the board's Split ⌘\ waits on its Ideas item, and the stage title is the screen's own title,
  not the topic's name.

- ✓ **MM4. New session sheet** (*Start a session*) and **home** (*First run*).

  - ✓ **MM4a. The sheet:** projects with session counts, Claude Code's modes, Cancel and the trust line (PR 186),
    and the model, passed at launch (PR 189).

  - ✓ **MM4b. Home's composer:** mode and model under the box, "Start here" on each folder, "Resume a CLI
    session" (⇧⌘O, opens History), and a folder dropped on home becomes its folder (PR 194).

  - ✓ **MM4c. Setup checks** at the sidebar's foot on home: Claude Code found and signed in, Visual Companion
    ready, how alerts arrive.

- ✓ **MM5. Needs you** (*Answer from the queue*), **Review** (*Review changes*) and **Pull requests** (*Pull
  requests inbox*), one PR each (PRs 176, 173, 177). Gaps the data can't fill yet are each PR's Follow-ups.

- ✓ **MM6. Settings** (*Settings · Appearance*, *Settings · Needs you*, page F settings boards).

  - [x] **MM6a. The frame:** each section's icon, the boards' order (Accounts after Permissions), "Saved as you
    change" with the file's path, and Klådler · About at the list's foot.

  - [x] **MM6b. Appearance:** Text size ✓ (a zoom on every window; Custom takes any percent from 75 to 150), Dock icon ✓ (Auto, Mocha, Latte), Reduce motion ✓ (System, On: Chromium can't force it off), Working spinner ✓ (Twinkle, Orbit, Still), Density ✓
    (Comfortable, Compact: `--density-compact`), Code font ✓ (JetBrains Mono, System), Accent ✓ (Catppuccin's seven).

  - [x] **MM6c. General:** Launch at login ✓, Open at launch ✓, the `kladler` command ✓ (`kladler .`, Dock folder drop,
    Dock "New session in ▸", and window-wide folder drop); updates and language wait for their features.

  - [x] **MM6d. Needs you & alerts and Accounts**: on/off rows drawn as the boards' switch ✓; then, as their boards, the rows whose features exist (what counts, the
    bounce, sound, quiet hours; what Claude can read per account). Left for features that don't exist yet: Done unseen,
    Work item text, Pipeline logs, Teammates' comments in Activity; Order, Sound and Quiet hours as select menus.

  - ✓ Visual Companion's section went with vc ([decision 0033](../decisions/0033-agui-dsl-surfaces.md)).

- ✓ **MM7. Board renders and `npm run compare`**: the boards rendered to PNG in the repo (`docs/design/boards`), a
  script that shoots the build with the same example data and writes side-by-sides, uploaded by CI with each PR.
  Today it covers First, C-queue and V-PRs; boards that need a running session (C-session, C-new, V-Review) or the
  Settings window join as their views can be opened with stub data.

### 2. The window and sessions

- ✓ **2a. The session manager.** One `utilityProcess` per session in the main process on top of phase 0, with start,
  stop and restart, feeding a shared state store, and the IPC the renderer needs to list, select and start sessions.
  Architecture doc updated for the session model.

- ✓ **2b. The window's chrome.** Klådler's renderer draws the window around the session view. Three PRs, the first
  needing nothing from 2a:

  - ✓ **2b1. Title bar, sidebar and footer.** A hidden-inset title bar (the traffic lights inside its 40px bar on
    macOS), the 240px sidebar with `SESSIONS` and a three-line row per session (⌘1–9 select, Ctrl off a Mac), the
    selected session's view beside it and the footer. Until 2a, the one row is the window's own session, read from
    its state.

  - ✓ **2b2. Every session in the window.** A row for each session main runs (Starting and Stopped from its process,
    then its own state), each with its own vc `Session` (`createSession(id)`) and view, kept mounted and hidden
    while another shows, so switching keeps screens and chat as they were.

  - ✓ **2b3. The home composer.** "What should Claude work on?" with the folder chip, mode and model chips and Start
    (⌘↵); folders from the Claude Code history; shown whenever no session is open. Starts a session through 2a.

- ✓ A screenshot script (Playwright against the built renderer, as vc's `scripts/screenshots.ts` does) for every view in Mocha and Latte at 1440×900, and an axe-core check of the same views in CI that fails on serious or critical issues.
  ✓ **2c:** `npm run test:visual` does this for the component gallery; each view of the renderer joins it as it lands.
  The Settings window joined it (each section), then the main window with no session running: home, Needs you,
  Pull requests, History, the palette and the shortcuts sheet, each over a typed stub of main's bridge.
  A session joined through vc's end-to-end harness (`tests/e2e/axe.e2e.ts`: the session view with an approval and a
  question card, the Review tab, Needs you with both waiting), with every axe rule on: vc's pane buttons are named by
  their own text, so a name always holds what the button shows (WCAG 2.5.3).

### 3. vc's panes in Klådler

- ✓ 3a. vc's panes on Mocka role tokens: vc's web app imports `src/ui/tokens.css`, Figtree and JetBrains Mono, and
  maps ui-sdk's roles onto Mocka's. CSS only.

- ✓ Screens Claude makes pick the tokens up (replaces the theme hook and embedded mode: vc's panes now render in
  Klådler's renderer). vc's `frame.css` imports `src/ui/tokens.css` and maps the frame's own names (`--bg-primary`,
  `--text-primary`, …) onto Mocka roles; a screen is Latte, and Mocha under the pane's Dark switch.

- ✓ **3b. One pane model.** vc's `pane-view.ts` already decides which of its panes shows; this step hands the layout to
  Klådler. Two PRs; the contract and Klådler's own layout moved to the Ideas list (Snuffish, 2026-12-16):

  - ✓ **3b1. `⌘L` for the message box** (was ⌘K, which the palette takes in M2).

  - ✓ **3b4. Hidden sessions stay alive.** Each session view's hotkeys are scoped to it, so the window can keep every
    session's view mounted and switching no longer reloads a session's panes.

### 4. Needs you

- ✓ Cross-session Needs you queue: one open card, answer, skip, `aria-live` announcements, ⌘0 and ⌘J.

- ✓ Dock badge and one bounce.
  ✓ **4a:** the queue in main (`src/needs-you.ts`): every session's cards in arrival order, ⌘J's next card, answers
  routed to the card's session, the Dock badge from its length and one bounce when it fills. The renderer's queue
  view and the ⌘0/⌘J keys join it with step 2's window.
  ✓ **4b:** the window's Needs you view (`src/renderer/needs-you`): the sidebar's Needs you entry with its count and
  ⌘0, the oldest card open and the rest folded to rows, Skip, answers sent to the card's session through main and
  announced in an `aria-live` line (or that the card was already gone), and ⌘J to the next card. Filters, the 8s
  outbox with Undo and the J/K, 1–9 and S keys come in M2 ("Needs you, the rest").

### 5. Starting a session

- ✓ ⌘N sheet and the trust prompt for a folder with hooks.
  ✓ **5a. The trust prompt:** the card lists what trusting the folder loads (each hook's event and command, the MCP
  servers, the project files; `folderSettings` in the core) with Trust and load on ⌘↵, and a folder with no project
  settings starts on the user's settings without asking. "Remember for this folder" waits for Klådler's settings file.
  ✓ **5b. The ⌘N sheet:** `NewSessionSheet` (`src/renderer/new-session/`): recent projects on 1–4, Other folder… (the
  system picker), the first message and Start (⌘↵); the bridge's `pickFolder()` and `recentFolders()`.
  ✓ **5b2. In the window:** ⌘N and the sidebar's New session open the sheet; the new session is selected once it
  runs, and the first message goes to it.
  ✓ **5c. Mode:** the sheet's mode (your default, ask first, accept edits, plan only, auto) goes to `start(folder, mode)`
  and the session's vc as `--permission-mode`, kept across restarts. The model stays in the session's model menu.

### 6. Reviewing Claude's changes

- ✓ **6a. The diff.** `snapshot` and `diffSince` in main (`src/diff.ts`): any point in a session as a git tree, untracked files
  included and the user's index untouched, and the diff from it as files, hunks and numbered lines
  ([decision 0009](../decisions/0009-diff-snapshots.md)).

- ✓ **6b. The Review tab.** Per session (⇧⌘R), on step 2's window and session manager.

  - ✓ **6b1. Diffs over IPC.** Main keeps each session's starting point and answers `moonvane.review.diff` for Whole
    session and Branch vs main.

  - ✓ **6b2. The view.** `ReviewView`: the file list with "n of m viewed" (a viewed file folds), a unified diff that
    scrolls sideways, the scope picker, and its loading, empty and git error states. The window mounts it on the
    selected session with ⇧⌘R once it shows several sessions.

  - ✓ **6b3. Syntax colours** in the diff's lines, by DESIGN.md's `--code-*` roles, read line by line without a
    library ([decision 0010](../decisions/0010-own-syntax-colours.md)).

  - ✓ **6b4. This turn.** The session's host posts `turn` when Claude starts one; main keeps the folder as it was
    then.

- ✓ **6c. Comments.**

  - ✓ **6c1. Drafts and the verdict.** Line comments as drafts (the + beside a line); Approve (⌘↵) / Request changes
    (⇧⌘↵) sends them to the session as one message, and main keeps the folder as it is then for Since my review,
    now the default scope. `ReviewView` takes the session's `send`.

  - ✓ **6c2. From the chat.** The in-chat approval card's Review this turn opens this view scoped to This turn; drafts
    and viewed marks stay.

### 7. Logs and crashes

- ✓ **7a.** One log file per process, rotated by size, and a "Reveal logs" menu item: main and vc so far
  ([decision 0005](../decisions/0005-own-log-files.md)). Each session's process has its own file since 7b.

- ✓ **7a.** Errors that reach the user carry a short id that is also in the log.

- ✓ **7b.** A session process that dies is shown as stopped with its last state, never lost silently. Open cards are settled
  the same way vc's pending work is today. Done: a died session stays listed as stopped with its exit code and the end
  of its stderr (2a), its cards leave Needs you, each session logs to `session-<id>.log`, and a restart resumes its
  Claude Code session in place (`vc --resume <id>`), so waiting screens come back as after any stop.

### 8. Feedback while testing

Asked for by Snuffish on 2026-12-16, to test the app by hand and send what they find to Claude. Board *Send feedback*
(canvas page *H · Feedback while testing*). Where it goes is [decision 0014](../decisions/0014-feedback-goes-to-a-folder-and-an-issue.md).

- ✓ **F1. Capture and save.** ⇧⌘F or Help › Send feedback… freezes the window as a screenshot; Pin (C) and Box (B)
  marks with numbered notes, "What happened?", and the context Claude needs (the view, version and commit, sessions,
  the end of `main.log`) with the home folder as `~` and tokens taken out. Send saves a folder under
  `userData/feedback`: `feedback.md`, the marked `screenshot.png` and `context.txt`.

- ✓ **F2. Pen and Arrow** marks, and ⌘Z.

- ✓ **F3. The issue.** Send also files an issue in `snuffish-labs/moonvane` labelled `feedback` with the person's `gh`
  sign-in, its screenshot stored on the repository's `feedback` branch. Without `gh`, or when it fails, the folder is
  still saved and the status bar says why.

## M2 · Comfort

Built after M1 has been used for a while, in the order Snuffish misses them.

- ✓ **Palette and history:** ⌘K across sessions, screens, decisions, commands and Settings rows; History (⌘Y) with
  search over titles, transcripts and screens, reopen and continue.

  - ✓ **H1.** History (⌘Y, at the sidebar's foot): Claude Code's past sessions in every project, searched by title,
    folder and transcript, and Reopen (in the window's session already going on with it, else a new one resuming
    it in its folder).

  - ✓ **P1.** The palette (⌘K): the cards that wait, the sessions and the window's commands, searched by every
    word, ↑ ↓ ↵.

  - ✓ **P2.** Every Settings row in the palette, opening Settings at that row.

  - ✓ **H2.** History, the rest: ✓ preview with summary and transcript match, the filters (✓ Sessions, with All mixing sessions, screens and records newest first, ✓ Screens with each session's count and a row per screen that reopens its session, ✓ Decisions with each session's count and a row per record that reopens its session,
    ✓ This project), ✓ Continue in a new session (⌘↵), ✓ Back to CLI (copies `claude --resume` for a terminal), ✓ Archive (hidden in History until restored; transcripts stay); ✓ screens and decisions in the palette (a "Screens and decisions" group whose rows reopen their session).

- ✓ **Review, the rest:** ✓ viewed state per file and blob, kept per session while the window lives, with "changed"
  on a file Claude edits after you viewed it (the scopes came in M1 step 6); ✓ V marks a file viewed; ✓ show more
  lines (the unchanged lines between hunks, read by blob id over `moonvane.review.lines`); ✓ split diff (Unified/Split, comments stay on their side's line); ✓ revert one hunk (in a changed file, after asking; `moonvane.review.revert`); ✓ images as pictures, before beside after
  (`moonvane.review.image`).

- **Settings:** the ⌘, window with search and the sections from the Settings map, plus Accounts. Klådler settings in
  one `settings.json`; Sessions and Permissions read and write Claude Code's own settings files. The `?` shortcuts
  sheet.

  - ✓ **S1.** Klådler's `settings.json`, the Settings window (⌘,) with its section list and search, and its first
    row: Appearance › Theme (System, Mocha, Latte).

  - ✓ **S2a.** Sessions: the default model and permission mode, read from and written to Claude Code's
    `~/.claude/settings.json` (its other keys and file mode kept).

  - ✓ **S2b.** Permissions: Claude Code's user rules (allowed without asking, always ask, never allowed), searchable,
    with Remove. Project rules and the default effort (Claude Code keeps it per model) are left for later.

  - ✓ **S3a.** The trust card's "Remember for this folder", kept in Klådler's settings with a fingerprint of the
    folder's settings ([decision 0011](../decisions/0011-remembered-trust.md)).

  - ✓ **S3b.** Permissions › Trusted folders: the remembered folders, with Forget.

  - ✓ **S4.** The `?` shortcuts sheet: the window's keys and the session view's (as the user bound them), by
    where they work, with search. Rebinding stays in vc's own sheet (the session's ⌨) until Settings › Keyboard.

  - **S5.** The other sections' rows as their features land (Needs you, Projects, Keyboard, Visual Companion,
    Advanced, Accounts).

    - ✓ **S5a.** Keyboard: ⌥⌘J from any app on or off, and the window's own keys listed and found by the search.
      Rebinding stays in the Ideas list.

    - ✓ **S5b.** Needs you & alerts: notifications, the badge on the app icon (and the Dock bounce), and the menu-bar
      status ring, each on or off.

    - ✓ **S5c.** Advanced: Reveal logs and Copy diagnostics, as Help's menu has them. Ports, export and import, flags
      and Reset wait for a need.

    - ✓ **S5d.** Projects: the folders Claude Code worked in, newest first, each with the model and mode it sets for
      itself and the file that sets them, found by the search.

    - ✓ **S5e.** Projects: change a project's model and mode, in its `.claude/settings.local.json`; Not set leaves it
      to the project's shared settings, then your defaults.

    - ✓ **S5f.** Visual Companion: the theme screens open in and how their options sit, vc's own preferences. The
      board's rows (docked or floating inspector, how many screens are kept, phone preview, decisions on screens)
      have no vc option behind them yet, and the phone layout retires (page G); each comes with the vc feature it
      sets. Projects' Accent, first message and Azure DevOps project wait the same way.

- ✓ **Session menu:** model, effort, mode, compact, rename, archive; the subagents panel.

  - ✓ **SM1.** At the title bar's end, the shown session's model, effort and mode, changed from a popover; they apply
    from Claude's next reply, and a refused change snaps back.

  - ✓ **SM2.** Reset to my settings (Claude Code's own model and effort, and its `defaultMode` unless it is one
    Klådler doesn't set), Compact context (sends `/compact`, as the chat's slash menu does).

  - ✓ **SM3.** Rename (⌘R) and Archive (⌘⌫), kept by main: the name lasts across launches, and an archived session
    leaves the sidebar and the sessions a launch brings back, but History can reopen it. The View menu's Reload goes,
    since its ⌘R would win over the page's.

  - ✓ **SM4a.** Klådler's own subagents bar and panel on Mocka (⇧⌘A), from the session's subagents that vc's view
    hands the chat column: each agent's task, tool, time and tokens, Stop, and a note to Claude with pinned steps.

  - ✓ **SM4b.** Stop all (⌘. in the panel, where vc's own ⌘. Stop Claude is paused) and the bar's waiting count
    ("1 waiting"): an approval or question card says which subagent asked (`agent`, from the SDK's `agentID`), waits
    in the chat and Needs you like any other, and is denied when that subagent is stopped.

- ✓ **Cost and usage:** tokens and spend per session and per day from the SDK's usage data; the usage popover, a
  warning threshold in Settings and the limit banner.

  - ✓ **U1.** The footer's 5-hour and weekly meters, read from every session's rate-limit reports (the latest
    window wins), opening a popover with reset times and each session's tokens and estimated spend.

  - ✓ **U2.** The limit banner, across the window under the title bar: at a refused window, sessions pause until it resets; reading, reviewing and answering
    still work.

  - ✓ **U3a.** The warning level in Settings › Needs you & alerts (Off, 50, 80 or 90%, default 80): a meter past it
    turns amber, as it does when the plan warns.

  - ✓ **U3b.** Spend per day, kept by main across launches (`spend.json`, a week), in the popover's By day.

- ✓ **Needs you, the rest:** filters, the 8s outbox with Undo, ⇧⌘J; the menu-bar status ring with its answer panel.

  - ✓ **N1. The outbox.** An answer in Needs you waits 8s, folded to a Sending row with Undo (U), before it is sent;
    closing the window sends what is waiting.

  - ✓ **N2. Filters and keys.**

    - ✓ **N2a.** Chips All, Questions, Approvals (trust prompts count as approvals) with counts; J/K open the next
      and previous card, S skips round. The Screens chip comes when screens join the queue.

    - ✓ **N2b.** 1–9 picks an option in the open question (each shows its number), ⇧R the recommended one, ⌘↵
      answers from anywhere in the view; ↵ opens a focused folded row; / focuses the filters.

  - ✓ **N3. From anywhere.**

    - ✓ **N3a.** ⌥⌘J (Ctrl+Alt+J elsewhere), held system-wide, brings the window forward on the next waiting card;
      the `?` sheet lists it and Needs you's single keys.

    - ✓ **N3b.** The menu-bar status ring with a panel to answer while minimised.

      - ✓ **N3b1.** The menu-bar Spark with the count of waiting cards (beside it on macOS, in the tooltip
        elsewhere) and a menu: each card under its session with the answers one click gives (as its notification
        has), and Open in Needs you.

      - ✓ **N3b2.** The answer panel: the oldest card itself, answered in a small window under the Spark (a click
        on macOS, Answer in a panel in the menu elsewhere), with how many more wait and Open Klådler.

- ✓ **Sessions that survive:** open sessions come back on launch, each resumed in place with `--resume`, kept in
  `open-sessions.json` in the profile; copy-diagnostics (Help menu: versions, sessions with their errors, the end of
  main's log).

- **Keyboard flow** (canvas page *J · Keyboard flow*: *Space leader*, *Hints*, *Command line*;
  [decision 0016](../decisions/0016-vim-style-keys.md)): asked for by Snuffish on 2026-12-16, a Neovim user, to move
  through the window with only the keyboard. Every ⌘ key stays; these add a normal mode on top.

  - [x] **K1. Focus goes where you go.** Picking a view puts focus in it (the open card, the first or picked row,
    the message box); Esc leaves a text field for its view; the status bar's mode chip (NORMAL, INSERT).

  - [x] **K2. j/k lists.** j/k (and ↑ ↓), gg/G and ↵ in the sidebar, History and the pull request list.

  - [x] **K3. The Space leader.** The which-key panel at the view's foot, its keys, and h/l to focus the pane on the
    left or right.

  - [x] **K4. Hints.** f labels everything you can click in the window or the open sheet; vc's F (maximize) moves
    to Z.

    - [x] K4a. vc's maximize moves from F to Z.

    - [x] K4b. f shows hints.

  - [x] **K5. The command line.** : at the status bar, completing the palette's commands and sessions.

  - [x] **K6. Settings › Vim** (board *4 · Settings › Vim*, tracking issue
    [#332](https://github.com/snuffish-labs/moonvane/issues/332)).

    - [x] K6a. Vim keys on or off, the mode chip, hint letters and wrap at the ends
      ([#327](https://github.com/snuffish-labs/moonvane/issues/327)).

    - [x] K6b. A second way to leave a text field: jk, jj or Ctrl-[ ([#328](https://github.com/snuffish-labs/moonvane/issues/328)).

    - [x] K6c. The leader's panel after a pause ([#329](https://github.com/snuffish-labs/moonvane/issues/329)).

    - [x] K6d. h and l between panes without Space ([#330](https://github.com/snuffish-labs/moonvane/issues/330)).

    - [x] K6e. Rebind the leader, hint and command keys, and the key map file
      ([#331](https://github.com/snuffish-labs/moonvane/issues/331)); this is the rebinding idea below.

## M3 · Teammates' pull requests (Azure DevOps)

Six slices, each usable on its own. Claude stays read-only on teammates' PRs, and nothing reaches DevOps without
Post.

1. ✓ **Read:** `packages/azure-devops` starts here, with its sync in its own `utilityProcess`
   ([decision 0007](../decisions/0007-features-are-packages.md); the app-area contract waits, as R3 says). Accounts (sign in with `az login` or a token kept with Electron `safeStorage`; pick orgs and repos); the
   PR inbox (⇧⌘P) with waiting on you, updated since your review and yours, with build and policy status; a PR opens
   in the same review view as step 6.

   - ✓ **R1.** Settings › Accounts signs in to Azure DevOps with a personal access token (kept by main, encrypted
     with `safeStorage`, never sent to a page) or the Azure CLI's own sign-in, and shows who you are, the
     organizations you can reach, and Sign out.

   - ✓ **R2.** `packages/azure-devops` and its sync process: main forks it with the sign-in and restarts it if it dies;
     it lists the open PRs where you review or are the author in every organization the sign-in reaches, every 5
     minutes, and Accounts says how the last sync went. Picking organizations and repos waits until the inbox shows
     them.

   - ✓ **R3.** The PR inbox (⇧⌘P, the sidebar's Pull requests with its count): waiting on you, updated since your
     review, yours, with build and policy status. The app-area contract planned here was never built; the PR
     inbox's main-side contract is the `AzureDevOps` class instead, from
     [Azure DevOps out of main](#azure-devops-out-of-main) ([decision 0027](../decisions/0027-azure-devops-class-and-core-helpers.md)).

     - ✓ **R3a.** The inbox's data for the window (`moonvane.pulls`): each synced pull request grouped as waiting on
       you, updated since your review (its branch moved after your vote, which main remembers), reviewed, or yours.

     - ✓ **R3b.** The inbox view, the sidebar's Pull requests entry and its count.

     - ✓ **R3c.** Build and policy status on each pull request (`checks`, from its policy evaluations).

   - ✓ **R4.** A PR opens in step 6's review view, its diff read from Azure DevOps.

     - ✓ **R4a.** The diff for the window (`moonvane.pulls.diff`, `moonvane.pulls.lines`): the latest iteration's
       files, their blobs cached in the profile, diffed as two git trees into the review view's `FileDiff`s.

     - ✓ **R4b.** Opening a PR from the inbox in the review view, read-only, with a link to it in Azure DevOps.
2. ✓ **Claude's first read:** a read-only session on the PR branch writes a summary and a suggested file order.
   It runs in Klådler's own clone ([decision 0012](../decisions/0012-pr-clones.md)).

   - ✓ **F1.** The clone: one per repository in the profile, fetched with the Azure DevOps sign-in, and a worktree at the
     PR's source commit.

   - ✓ **F2.** The read-only session in that worktree, without the branch's project settings, asked for a summary and a
     file order it hands back as data. It runs on its own for each PR that waits on you, once per push, one at a time
     (Snuffish, 2026-12-16).

     - ✓ **F2a.** The read itself (`@moonvane/core` `firstRead`) and its process (`first-read-host`).

     - ✓ **F2b.** Main reads each waiting PR in turn, keeps the reads in the profile, and puts them in the inbox.

   - ✓ **F3.** The first read in the inbox's preview, and the review view's files in its suggested order.
3. ✓ **Review and post:** draft comments only you see, teammates' threads inline and synced both ways, Post with a vote.

   - ✓ **T1.** Teammates' threads in the review view: each under the line it is on, the rest (the whole pull
     request, a file, a line the diff doesn't show) above the files, with its state.

   - ✓ **T2.** Your own draft comments on a pull request's lines (the + beside a line, as in a session's review), only
     you see them, kept per pull request in the window's own storage across reloads and launches. A draft written before
     the author's latest push waits above the files, since its line may hold other code now.

   - ✓ **T3.** Post: the drafts as new threads and replies, and a vote (Approve, Approve with suggestions, Wait for
     author, Reject; none preselected), sent to Azure DevOps only on Post.

     - ✓ **T3a.** Post… (⌘↵) in the review view: a sheet with the drafts written on the current push and a vote. Each
       draft goes out as a new thread on its line, then the vote; comments that didn't go out stay drafts.

     - ✓ **T3b.** Replies: a draft reply under a teammate's thread (Reply, ⌘↵ adds it), posted into that thread with
       the rest, whatever push it was written on.

   - ✓ **T4.** Claude's suggested comments from the first read as dashed drafts (A add, E edit, X discard, N next).

     - ✓ **T4a.** The first read also suggests comments on lines of the PR's files, kept with the read.

     - ✓ **T4b.** The review view shows them as dashed drafts only you see: A adds one to your drafts, E edits it first,
       X discards it, N goes to the next.
4. ✓ **Chapters** (Snuffish, 2026-12-17; canvas page D board *5d*, PRV-Chapters; tracking issue [#455](https://github.com/snuffish-labs/moonvane/issues/455)): Claude's first read splits a pull request into chapters, and the review reads it one chapter at a time. The rest of page D stays an idea.

   - [x] **CH1.** The first read returns chapters (a title, a one-line story, what to check, its files, about how many minutes), every changed file in one; kept with the read ([#456](https://github.com/snuffish-labs/moonvane/issues/456)).

   - [x] **CH2.** The Chapters lens (⇧C) in the review view: the list beside the open chapter, [ ] between chapters, Read this chapter ↵ ([#457](https://github.com/snuffish-labs/moonvane/issues/457)).
5. ✓ **Threads and Iterations tabs** (Snuffish, 2026-12-17; canvas page D boards *7* PRD-Threads and *8* PRD-Iterations; tracking issue [#460](https://github.com/snuffish-labs/moonvane/issues/460)): the review gets tabs Files, Threads and Iterations.

   - [x] **TT1.** The tab bar and the Threads tab: Open, Resolved, All and Mine; open, resolved and your drafts; the open thread with its lines and replies; Show in Files ↵; J/K, R.

   - [x] **TT2.** Resolve (X) and Won't fix, kept as drafts until Post, then sent after the comments and before the vote.

   - [x] **IT1.** The pull request's pushes for the window: who and when, the commits, files changed since the push before, and the one your vote was on.

   - [x] **IT2.** The Iterations tab: pushes newest first with FROM and TO (F, T), the picked push's commits, the files changed from FROM to TO and the threads on them.

   - [x] **IT3.** Open FROM → TO in Files (↵), or every change (A).
6. ✓ **Claude's part** (Snuffish, 2026-12-17; page D boards *Overview*, *7*, *8* and V-PR's Ask Claude; tracking issue [#476](https://github.com/snuffish-labs/moonvane/issues/476)): Claude stays read-only, and anything it suggests is a draft only you see.

   - [x] **PC1.** "changed since": each thread knows the push it was written on, each push the files it changed.

   - [x] **PC2.** The Overview tab: Claude's first read and tags, where to look (its suggested comments), what changed by chapter, your review so far, Start with the riskiest file ↵, policies and reviewers.

   - [x] **PC3.** Claude's read of each push: what it changed, and whether it answers each open thread (Iterations; Threads with Turn into a reply), asked once per range.

   - [x] **PC4.** Ask Claude about this PR (⌘L): a read-only conversation in Klådler's clone at the walkthrough's foot; a comment it suggests can be added as your draft.

## M4 · Handoffs between phases

Moved out of [Ideas](#ideas) on 2026-12-16, when Snuffish asked for it to be planned (tracking issue [#292](https://github.com/snuffish-labs/moonvane/issues/292),
[decision 0017](../decisions/0017-handoffs-between-phases.md)). Drawn on page *I · Handoffs between phases* of the
[canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC), boards *Overview* and *1–4*. A long plan runs as a chain
of lean sessions: at a phase's end Claude writes a handoff (goal, done, decisions and why, what didn't work, next
steps, files to read first, open questions), Klådler adds what it checks itself (branch, tests, PR), you edit it, and
the next phase starts as a fresh session with the handoff as its first message. The canvas calls the slices H1–H4;
here they are HO, since H1 and H2 are History. Each step is one PR, and its issue's *Depends on* says what comes
first.

- ✓ **HO0.** This section, decision 0017 and the glossary's words ([#293](https://github.com/snuffish-labs/moonvane/issues/293)).

- ✓ **HO1 · Hand off by hand.** Usable on its own: any session can hand off to a fresh one.

  - ✓ **HO1a.** Write a handoff from a session: a fork of it fills the outline, Klådler adds its checks, and the file
    goes in `docs/handoffs/` ([#294](https://github.com/snuffish-labs/moonvane/issues/294)).

  - ✓ **HO1b.** The context meter in the session view's plan strip ([#295](https://github.com/snuffish-labs/moonvane/issues/295)).
    Hand off (⇧⌘H) joins the strip with HO1c, the sheet it opens, so it is never a dead control.

  - ✓ **HO1c.** The handoff sheet, opened by Hand off (⇧⌘H) on the strip and in the session menu: review, edit, Save
    only ([#296](https://github.com/snuffish-labs/moonvane/issues/296)). Start and the next session's settings come with HO1d.

  - ✓ **HO1d.** Start a fresh session from a handoff, with a link back ([#297](https://github.com/snuffish-labs/moonvane/issues/297)).

- ✓ **HO2 · Plans and phases.**

  - ✓ **HO2a.** Read a plan's phases from `plan.md`, as a pure function ([#298](https://github.com/snuffish-labs/moonvane/issues/298)).

  - ✓ **HO2b.** Run a plan as phases: the plan strip and the Plan pane ([#299](https://github.com/snuffish-labs/moonvane/issues/299)).
    A done phase's row says Done; its session's tokens and its handoff link come with HO2c, which links handoffs to phases.

  - ✓ **HO2c.** Phase done: the `phase_done` tool, Klådler's checks and the card ([#300](https://github.com/snuffish-labs/moonvane/issues/300)).
    The note says what a fresh session starts with, not the board's "about 14k": Klådler can't know the handoff's size
    before it is written.

- ✓ **HO3 · The chain.**

  - ✓ **HO3a.** One sidebar row per plan, moving to the newest phase ([#301](https://github.com/snuffish-labs/moonvane/issues/301)).

  - ✓ **HO3b.** Plans in History: the chain, its handoffs and tokens by phase ([#302](https://github.com/snuffish-labs/moonvane/issues/302)).

  - ✓ **HO3c.** Ask an earlier phase as a fork ([#303](https://github.com/snuffish-labs/moonvane/issues/303)).
    From the banner of a session started from a handoff; the Plan pane and History offer it with HO2b and HO3b.

- ✓ **HO4 · Hands off on its own.**

  - ✓ **HO4a.** Settings › Sessions: what happens at a phase's end, the threshold, where handoffs are saved
    ([#304](https://github.com/snuffish-labs/moonvane/issues/304)).

  - ✓ **HO4b.** Start the next phase on its own, with Stop and Edit ([#305](https://github.com/snuffish-labs/moonvane/issues/305)).

  - ✓ **HO4c.** Suggest a handoff mid-phase past the threshold ([#306](https://github.com/snuffish-labs/moonvane/issues/306)).

  - ✓ **HO4d.** Hold the first auto-compact in a plan session: Hand off or compact? ([#307](https://github.com/snuffish-labs/moonvane/issues/307)).

Left open, for the step that meets it: a plan here is `plan.md`'s headings (HO2a). Plan mode's plan and a GitHub issue
checklist are follow-ups.

## M5 · Performance budgets

Moved out of [Ideas](#ideas) on 2026-12-16, when Snuffish chose it after the health audit (tracking issue
[#421](https://github.com/snuffish-labs/moonvane/issues/421), [decision 0021](../decisions/0021-performance-budgets.md)).
CI measures startup time, memory per session and the renderer's bundle size, each against a budget in
`perf-budgets.json`, and a number over its budget fails the build. Runs on `main` also report how the numbers move.
Each step is one PR, and its issue's *Depends on* says what comes first.

- ✓ **PB0.** This section, decision 0021 and the glossary's word ([#415](https://github.com/snuffish-labs/moonvane/issues/415)).

- ✓ **PB1.** Startup budget from measured runs, with each run's numbers kept and shown in the job summary
  ([#416](https://github.com/snuffish-labs/moonvane/issues/416)).

- ✓ **PB2.** Memory of main, the renderer and each session, with budgets
  ([#417](https://github.com/snuffish-labs/moonvane/issues/417)).

- ✓ **PB3.** How startup and memory move over `main`'s last runs, reported in the job summary
  ([#418](https://github.com/snuffish-labs/moonvane/issues/418)).

- ✓ **PB4.** A budget for the renderer's total JS and its largest chunk
  ([#419](https://github.com/snuffish-labs/moonvane/issues/419)).

- ✓ **PB5.** The renderer's main chunk split under 500 kB, with PB4's budget lowered to match
  ([#420](https://github.com/snuffish-labs/moonvane/issues/420)).

## M6 · Your own PR

Moved out of [Ideas](#ideas) on 2026-12-17, when Snuffish chose it (tracking issue
[#465](https://github.com/snuffish-labs/moonvane/issues/465), [decision 0023](../decisions/0023-fixes-on-your-own-pr.md)).
Drawn on page *F · Missing flows* of the canvas, board *1 · Your own PR*. The author side of a pull request in Azure
DevOps: each reviewer's thread gets a next step, a fix runs in a session on the PR's branch with the thread as its
first message, Claude drafts the replies, and you ask for a new look. It builds on M3: the inbox's Yours group, the
sign-in, the threads and posting, and Klådler's clones. Nothing is pushed, posted or sent to Azure DevOps until you
press for it. Each step is one PR, and its issue's *Depends on* says what comes first.

- ✓ **YP0.** This section, decision 0023 and the glossary's words ([#466](https://github.com/snuffish-labs/moonvane/issues/466)).

- ✓ **YP1.** The author view: a pull request from Yours opens it, with the reviewers' open threads as cards, Next
  comment (N), and the reviewers with their votes ([#467](https://github.com/snuffish-labs/moonvane/issues/467)).
  Read-only: each card opens its thread in Azure DevOps (↵) until YP2 and YP3 give it Reply and Fix.

- ✓ **YP2.** Reply and Push back: a reply posted into the thread only on Reply, which can also resolve it
  ([#468](https://github.com/snuffish-labs/moonvane/issues/468)).

- ✓ **YP3.** Fix in a session: a session in a worktree of Klådler's clone on the PR's branch, with the thread as its
  first message ([#469](https://github.com/snuffish-labs/moonvane/issues/469)).

- ✓ **YP4.** Push: the commits the fix sessions made, sent to the PR's branch only on Push, never forced
  ([#470](https://github.com/snuffish-labs/moonvane/issues/470)).

- ✓ **YP5.** Claude's next step for each thread (fix, one-line fix, answer, push back) and a draft reply, read-only
  ([#471](https://github.com/snuffish-labs/moonvane/issues/471)).

- ✓ **YP6.** Fix it: a one-line fix in a session, and "done in session" on its card
  ([#472](https://github.com/snuffish-labs/moonvane/issues/472)).

- ✓ **YP7.** Ask for re-review (⇧⌘R): a comment that names the reviewers and the threads that changed, posted only on
  Post ([#473](https://github.com/snuffish-labs/moonvane/issues/473)).

- ✓ **YP8.** A new comment on your pull request lands in Needs you
  ([#474](https://github.com/snuffish-labs/moonvane/issues/474)).

- ✓ **YP9.** One button per thread card, as the board draws it; R replies on any card, and a card's button opens its
  fix session once one runs. Asked for by Snuffish on 2026-12-17 ([#490](https://github.com/snuffish-labs/moonvane/issues/490)).

- ✓ **YP10.** New reviewer comments count with the cards in Needs you's count, the Dock badge and icon and the menu bar,
  and alert by Settings › Needs you & alerts. Snuffish's call, 2026-12-17 ([#493](https://github.com/snuffish-labs/moonvane/issues/493)).

## M7 · Code view

Chosen by Snuffish on 2026-12-17 from the [code-presentation canvas](https://claude.ai/artifact/6wA6yANtF5tQoXeaXfSob6), boards A, D and E, after the
content-rendering audit in PR #519 (tracking issue [#521](https://github.com/snuffish-labs/moonvane/issues/521),
[decision 0024](../decisions/0024-shiki-code-view.md)). Every code block, snippet and file is shown in one code view,
coloured by Shiki from the whole file. Each step is one PR, and its issue's *Depends on* says what comes first.

- ✓ **CV0.** This section, decision 0024 and the glossary's word ([#522](https://github.com/snuffish-labs/moonvane/issues/522)).

- ✓ **CV1.** Shiki colours code; diffs are coloured from the whole file
  ([#523](https://github.com/snuffish-labs/moonvane/issues/523)).

- ✓ **CV2.** The changed words inside a changed diff line are marked
  ([#524](https://github.com/snuffish-labs/moonvane/issues/524)).

- ✓ **CV3.** One code view for every code block: chat, comments, plans, the Threads tab's lines and the preview
  ([#525](https://github.com/snuffish-labs/moonvane/issues/525)).

- ✓ **CV4.** Markdown files open rendered, with Preview / Source
  ([#526](https://github.com/snuffish-labs/moonvane/issues/526)).

## M8 · Workspaces

Asked for by Snuffish on 2026-12-17 from the [WORKSPACE canvas](https://claude.ai/artifact/KxiXB4WQz1Cdm9H5TFCgGX),
artboard *Workspace · A* ([decision 0026](../decisions/0026-workspaces.md)). The sidebar's rows become workspaces:
layouts of panes, each a stack of session tabs, shaped by dragging or with keys, and kept across launches. It takes
the place of the Ideas list's split view. Each step is one PR.

- ✓ **WS1.** The workspaces in main: moves, tabs and dividers, saved in `open-sessions.json` by place.

- ✓ **WS2.** The sidebar's rows from workspaces: a plain row, a group that slides out (hover, j/k, l in, h or Esc out),
  a split with its pane map; `WORKSPACES`, ⌘1–9 per row.

- ✓ **WS3.** The window shows the picked workspace's panes: tab strips, the focused pane's outline, dividers that drag
  and take arrow keys ([#574](https://github.com/snuffish-labs/moonvane/issues/574)).

- ✓ **WS4.** Drag and drop: a tab, row or slide-out member onto a pane's side or middle, onto a row, or onto "its own
  row" ([#576](https://github.com/snuffish-labs/moonvane/issues/576)).

- ✓ **WS5.** Keys: Space w with h/j/k/l, H/J/K/L, m and a direction, v, s, x and =; v, s and t in the list
  ([#578](https://github.com/snuffish-labs/moonvane/issues/578)).

- ✓ **WS6.** The guide's page and pictures ([#580](https://github.com/snuffish-labs/moonvane/issues/580)).

## RX · PR review

Asked for by Snuffish on 2026-12-21 from the proposal [*PR review, IDE-grade*](https://claude.ai/artifact/4ZuuXYSbuATQNDnmMhrbwm):
its quick wins (tracking issue [#736](https://github.com/snuffish-labs/moonvane/issues/736)), its Next column
([#745](https://github.com/snuffish-labs/moonvane/issues/745)) and its Bigger bets
([#754](https://github.com/snuffish-labs/moonvane/issues/754)). The quick wins make the diff read like an editor: no tinted walls, long lines wrap, the file stays named, generated files step aside, one Finish button and keys for
what's focused. Each step is one PR, and its issue's *Depends on* says what comes first.

- ✓ **RX1.** A new or deleted file's lines get a gutter bar, not a row tint
  ([#737](https://github.com/snuffish-labs/moonvane/issues/737)).

- ✓ **RX2.** Unified diff lines soft-wrap with a hanging indent, W toggles wrap per file, and the code size is settled
  ([#738](https://github.com/snuffish-labs/moonvane/issues/738)).

- ✓ **RX3.** The file header sticks to the top of the diffs, with the path as a breadcrumb and Viewed (V)
  ([#739](https://github.com/snuffish-labs/moonvane/issues/739)).

- ✓ **RX4.** Generated files fold out of the review ([#740](https://github.com/snuffish-labs/moonvane/issues/740)).

- ✓ **RX5.** One Finish review button and a drafts tray take the header's votes' place
  ([#741](https://github.com/snuffish-labs/moonvane/issues/741)).

- ✓ **RX6.** The foot shows the keys for what's focused ([#742](https://github.com/snuffish-labs/moonvane/issues/742)).

Next ([#745](https://github.com/snuffish-labs/moonvane/issues/745)):

- ✓ **RX7.** The file list as a tree by chapter and folder ([#746](https://github.com/snuffish-labs/moonvane/issues/746)).

- ✓ **RX8.** Go to a file or symbol ([#747](https://github.com/snuffish-labs/moonvane/issues/747)).

- ✓ **RX9.** Progress and time left in the header ([#748](https://github.com/snuffish-labs/moonvane/issues/748)).

- ✓ **RX10.** Claude's suggestions folded at their line ([#749](https://github.com/snuffish-labs/moonvane/issues/749)).

- ✓ **RX11.** A context rail beside the diffs ([#750](https://github.com/snuffish-labs/moonvane/issues/750)).

- ✓ **RX12.** A gutter + and line ranges for comments ([#751](https://github.com/snuffish-labs/moonvane/issues/751)).

- ✓ **RX13.** Motions between changes and threads ([#752](https://github.com/snuffish-labs/moonvane/issues/752)).

- ✓ **RX14.** Sticky scroll: the enclosing scopes stay at the top ([#753](https://github.com/snuffish-labs/moonvane/issues/753)).

Bigger bets ([#754](https://github.com/snuffish-labs/moonvane/issues/754)):

- ✓ **RX15.** Ask about a selection, in a box under the lines ([#755](https://github.com/snuffish-labs/moonvane/issues/755)).

- ✓ **RX16.** An overview ruler beside the diffs ([#756](https://github.com/snuffish-labs/moonvane/issues/756)).

- ✓ **RX17.** Suggested changes as mini diffs ([#757](https://github.com/snuffish-labs/moonvane/issues/757)).

- ✓ **RX18.** Peek a definition ([#758](https://github.com/snuffish-labs/moonvane/issues/758)), in three parts: the search in the clone
  ([#925](https://github.com/snuffish-labs/moonvane/issues/925)), the peek
  ([#926](https://github.com/snuffish-labs/moonvane/issues/926)), and going to the definition and its uses
  ([#927](https://github.com/snuffish-labs/moonvane/issues/927)).

- ✓ **RX19.** Zen mode ([#759](https://github.com/snuffish-labs/moonvane/issues/759)).

- ✓ **RX20.** Comment on a selected part of the code ([#1306](https://github.com/snuffish-labs/moonvane/issues/1306)).

- ✓ **RX21.** Browse a pull request's files by folder ([#1380](https://github.com/snuffish-labs/moonvane/issues/1380)).

## RS · PR reviews as sessions

Asked for by Snuffish on 2026-12-21 in tracking issue [#785](https://github.com/snuffish-labs/moonvane/issues/785): the
review of a pull request becomes a session, with a row, a place in a workspace and a Claude that remembers it
([decision 0050](../decisions/0050-review-is-a-read-only-session.md)). In order; each step is one PR.

- ✓ **RS1.** A read-only session that lasts ([#786](https://github.com/snuffish-labs/moonvane/issues/786)).

- ✓ **RS2.** Start review opens a review session ([#787](https://github.com/snuffish-labs/moonvane/issues/787)).

- ✓ **RS3.** Ask Claude talks to the review session ([#788](https://github.com/snuffish-labs/moonvane/issues/788)).

- ✓ **RS4.** Pushes and the end of a pull request reach the session
  ([#789](https://github.com/snuffish-labs/moonvane/issues/789)).

- ✓ **RS5.** Your own PR as one session ([#790](https://github.com/snuffish-labs/moonvane/issues/790)).

## WO · PR overview as a walkthrough

Asked for by Snuffish on 2026-12-22 in tracking issue [#1016](https://github.com/snuffish-labs/moonvane/issues/1016): the
Overview of a teammate's pull request says within 30 seconds what it does, what is risky and where to start. Snuffish
picked the direction *E · Walkthrough* out of seven. Each step is one PR.

- ✓ **WO1.** The pull request's description, tags and work items
  ([#1017](https://github.com/snuffish-labs/moonvane/issues/1017)).

- ✓ **WO2.** Claude's first read writes a walkthrough ([#1018](https://github.com/snuffish-labs/moonvane/issues/1018)).

- ✓ **WO3.** The Overview as a walkthrough ([#1019](https://github.com/snuffish-labs/moonvane/issues/1019)).

- ✓ **WO4.** The walkthrough on a wide screen ([#1020](https://github.com/snuffish-labs/moonvane/issues/1020)).

- ✓ **WO5.** The walkthrough's states ([#1021](https://github.com/snuffish-labs/moonvane/issues/1021)).

## DL · Decision log

Tracking issue [#716](https://github.com/snuffish-labs/moonvane/issues/716): past decisions in one searchable place, so
a later session doesn't argue them again. Each step is one PR.

- ✓ **DL1.** Record what each decision decided, and search it in History
  ([#883](https://github.com/snuffish-labs/moonvane/issues/883)).

- ✓ **DL2.** Copy a past decision as a decision record ([#884](https://github.com/snuffish-labs/moonvane/issues/884)).

- ✓ **DL3.** Open a past decision from the palette in History
  ([#885](https://github.com/snuffish-labs/moonvane/issues/885)).

## LF · Live feeds

Tracking issue [#712](https://github.com/snuffish-labs/moonvane/issues/712): an open surface shows live data that MoonVane
reads itself, without a turn for Claude ([decision 0045](../decisions/0045-surface-feeds.md)). Each step is one PR.

- ✓ **LF1.** Live feeds in surfaces, with git status ([#914](https://github.com/snuffish-labs/moonvane/issues/914)).

- ✓ **LF2.** Diff totals feed and a local refresh ([#915](https://github.com/snuffish-labs/moonvane/issues/915)).

- ✓ **LF3.** Azure DevOps pull request checks feed ([#916](https://github.com/snuffish-labs/moonvane/issues/916)).

- ✓ **LF4.** Background task feed ([#917](https://github.com/snuffish-labs/moonvane/issues/917)).

## CM · Right-click menus

Asked for by Snuffish on 2026-12-17 from the [right-click canvas](https://claude.ai/artifact/6hbczEiiGtReqkojTuvgra),
boards *B1–B5* ([decision 0029](../decisions/0029-right-click-menus.md)); tracking issue
[#600](https://github.com/snuffish-labs/moonvane/issues/600). Native menus for text fields, links and images, and a Mocka
menu for app things. Each step is one PR.

- ✓ **CM0.** Decide and design: the decision, DESIGN.md's *Menu*, the README row and the glossary
  ([#601](https://github.com/snuffish-labs/moonvane/issues/601)).

- ✓ **CM1.** The native menu for text, links and images ([#602](https://github.com/snuffish-labs/moonvane/issues/602)).

- ✓ **CM2.** The Menu component and the session row menu, B1 ([#603](https://github.com/snuffish-labs/moonvane/issues/603)).
  The component, the session rows, ⌥⌘N, the slide-out's members and the pane tabs.

- ✓ **CM3.** Review: file rows, diff lines and code blocks ([#604](https://github.com/snuffish-labs/moonvane/issues/604)).
  The title-line and no-top tops, the review's file rows (B2), its diff lines (B3) and the chat's code blocks (B3).

- ✓ **CM4.** The other lists ([#605](https://github.com/snuffish-labs/moonvane/issues/605)). History, pull request, Home and
  Needs you rows (B1, B2), then the subagents, the pull request threads (B3), your own messages and the Plan pane (B2).

## CT · Chat in two sides

Chosen by Snuffish on 2026-12-21 from the [canvas](https://claude.ai/artifact/2DCvcgvXvZVLH5dwLZvrEW) *MoonVane chat,
Two sides* ([decision 0046](../decisions/0046-chat-in-two-sides.md)); tracking issue
[#935](https://github.com/snuffish-labs/moonvane/issues/935). Renders of its boards are the `CT-*` files in
[boards](boards/README.md). CT0 to CT2 go in order, and each issue's *Depends on* says the rest.

- ✓ **CT0.** Decide and plan: decision 0046, this section, the glossary's words and the board renders
  ([#936](https://github.com/snuffish-labs/moonvane/issues/936)).

- ✓ **CT1.** Know when each turn started and how it ended
  ([#937](https://github.com/snuffish-labs/moonvane/issues/937)).

- ✓ **CT2.** Lay the chat out in two sides
  ([#938](https://github.com/snuffish-labs/moonvane/issues/938)).

- ✓ **CT3.** Everything of yours on your side: `! <cmd>` runs, images, replies from a surface
  ([#939](https://github.com/snuffish-labs/moonvane/issues/939)).

- ✓ **CT4.** Claude's answer in reading size, with its result line on top
  ([#940](https://github.com/snuffish-labs/moonvane/issues/940)).

- ✓ **CT5.** The receipt in place of tool lines
  ([#941](https://github.com/snuffish-labs/moonvane/issues/941)).

- ✓ **CT6.** The message box and queued messages on your side
  ([#942](https://github.com/snuffish-labs/moonvane/issues/942)).

- ✓ **CT7.** What waits on you, and phase done, in a band over the message box
  ([#943](https://github.com/snuffish-labs/moonvane/issues/943)).

- ✓ **CT8.** Older turns fold, and coming back lands on the newest
  ([#944](https://github.com/snuffish-labs/moonvane/issues/944)).

- ✓ **CT9.** An error and a stop show in the turn they ended
  ([#945](https://github.com/snuffish-labs/moonvane/issues/945)).

- ✓ **CT10.** The empty session as a sky
  ([#946](https://github.com/snuffish-labs/moonvane/issues/946)).

- ✓ **CT11.** The motion
  ([#947](https://github.com/snuffish-labs/moonvane/issues/947)).

- ✓ **CT12.** The whole chat against its boards, and new pictures in the guide
  ([#948](https://github.com/snuffish-labs/moonvane/issues/948)).

## NS · One new-session screen

Three screens started a session: home, the ⌘N sheet and the empty session's sky. The sky becomes the only one
([decision 0058](../decisions/0058-one-new-session-screen.md)).

- ✓ **NS1.** The sky replaces home and the ⌘N sheet, with the folder, mode, model and Run as phases in its message box
  ([#1080](https://github.com/snuffish-labs/moonvane/issues/1080)).

## SW · Work left in a session's folder

Snuffish asked on 2026-12-23 for a mark on sessions with uncommitted or unpushed work, and picked *Small counts* of the
four boards on the [canvas](https://claude.ai/artifact/Fe6tLuWVUjcX5hNhB3xhnx).

- ✓ **SW1.** The files not committed and the commits not pushed, at the end of a session row's path line
  ([#1260](https://github.com/snuffish-labs/moonvane/issues/1260)).

- ✓ **SW2.** A session marks itself done when Claude says its work is finished and nothing is left to commit or push
  ([#1262](https://github.com/snuffish-labs/moonvane/issues/1262),
  [decision 0063](../decisions/0063-a-session-marks-itself-done.md)).

## VC · Views never held against their boards

Snuffish asked on 2026-12-23 which views were merged without a full mockup-vs-build comparison, and to compare them and
fix what differs ([#1264](https://github.com/snuffish-labs/moonvane/issues/1264)).

- ✓ **VC1.** Compare the missed DevOps boards and fix their small differences: a first read, one that failed, nothing yours,
  and the sprint menu
  ([#1265](https://github.com/snuffish-labs/moonvane/issues/1265)).

- ✓ **VC2.** Say when you have no access to the team you follow (board *no-access*)
  ([#1266](https://github.com/snuffish-labs/moonvane/issues/1266)).

- ✓ **VC3.** Start fixing a failed build right away (board *follow-fix*)
  ([#1267](https://github.com/snuffish-labs/moonvane/issues/1267)).

- ✓ **VC4.** Show how much each sprint holds in the sprint menu (board *sprint-picker*)
  ([#1268](https://github.com/snuffish-labs/moonvane/issues/1268)).

- ✓ **VC5.** Compare the missed Pull requests boards and fix what differs
  ([#1269](https://github.com/snuffish-labs/moonvane/issues/1269)).

- ✓ **VC6.** Add the other DevOps boards to `npm run compare`
  ([#1270](https://github.com/snuffish-labs/moonvane/issues/1270)).

- ✓ **VC7.** Add visual checks for the DevOps views without one
  ([#1271](https://github.com/snuffish-labs/moonvane/issues/1271)).

- ✓ **VC8.** Show Claude's walkthrough beside the pull request list in a wide window (board *PL-list-ultrawide*)
  ([#1281](https://github.com/snuffish-labs/moonvane/issues/1281)).

- ✓ **VC9.** Show who waits, the failed build and a lapsed sign-in on a work item's page (boards *item*, *item-bug* and
  *expired*) ([#1288](https://github.com/snuffish-labs/moonvane/issues/1288)).

- ✓ **VC10.** Offer the next sprint, the finder and *All items* where a sprint is empty or a team has none (boards
  *sprint-empty* and *sprint-none*) ([#1293](https://github.com/snuffish-labs/moonvane/issues/1293))

- ✓ **VC11.** Show the picked task beside the sprint board (board *sprint-board*)
  ([#1294](https://github.com/snuffish-labs/moonvane/issues/1294))

## DV · A calm DevOps section

With real, full data the DevOps views look messy: long titles, long descriptions and uneven columns
([#1670](https://github.com/snuffish-labs/moonvane/issues/1670)). First what is broken, then a design for the whole
section, picked from three directions; its steps come after the pick.

Picked on 2026-12-25: direction 1, *List and panel*
([the three drawn](https://claude.ai/artifact/LVvW7LyWvCBESszpobCnLE)). Every tab is a list of one-line rows with the
picked item in the same panel beside it. Each step redraws its boards in `docs/design/devops/mockups.html` first. The
steps land in three groups: DV2 and DV3, DV4 to DV8, then DV9 and DV10.

- ✓ **DV1.** Keep long titles, lists and the sprint's head whole on the Sprint tab
  ([#1671](https://github.com/snuffish-labs/moonvane/issues/1671)).

- ✓ **DV2.** One head row for the team, the tabs and the way out, and five keys at the foot with `?` for the rest
  ([#1676](https://github.com/snuffish-labs/moonvane/issues/1676)).

- ✓ **DV3.** The same panel for the picked item in every tab
  ([#1677](https://github.com/snuffish-labs/moonvane/issues/1677)).

- ✓ **DV4.** My work as one-line rows with the group at the left edge
  ([#1678](https://github.com/snuffish-labs/moonvane/issues/1678)).

- ✓ **DV4b.** A comment that waits puts its item under Needs you in My work
  ([#1691](https://github.com/snuffish-labs/moonvane/issues/1691)).

- ✓ **DV5.** The sprint's items as one-line rows, their tasks in the panel
  ([#1679](https://github.com/snuffish-labs/moonvane/issues/1679)).

- ✓ **DV6.** The sprint board sized by what its columns hold
  ([#1680](https://github.com/snuffish-labs/moonvane/issues/1680)).

- ✓ **DV7.** Threads as one-line rows beside the discussion
  ([#1681](https://github.com/snuffish-labs/moonvane/issues/1681)).

- ✓ **DV8.** All items as a one-line table
  ([#1682](https://github.com/snuffish-labs/moonvane/issues/1682)).

- ✓ **DV9.** A work item's page with a whole title and a description that folds by its headings
  ([#1683](https://github.com/snuffish-labs/moonvane/issues/1683)).

- ✓ **DV10.** The section's states and sheets on the new rows, and a last look at three widths
  ([#1684](https://github.com/snuffish-labs/moonvane/issues/1684)).

- ✓ **DV11.** Name anyone in the team in a comment, from a list that `@` opens at the caret
  ([#1702](https://github.com/snuffish-labs/moonvane/issues/1702),
  [#1703](https://github.com/snuffish-labs/moonvane/issues/1703)). Picked on 2026-12-25 from three drawn directions:
  1, *At the @*.

- ✓ **DV12.** Link items with `#` and pull requests with `!` in a comment, from the same list
  ([#1720](https://github.com/snuffish-labs/moonvane/issues/1720)).

## PV · Pull requests as a list with the picked one beside it

The Pull requests view left large parts of an open row empty and was hard to follow
([#1704](https://github.com/snuffish-labs/moonvane/issues/1704)). Picked on 2026-12-25: direction 1, *List and panel*
([the three drawn](https://claude.ai/artifact/WLbqvRn8KNdRwp6iE7uHNg),
[decision 1710](../decisions/1710-the-picked-pull-request-stands-beside-the-list.md)). The steps go in order, and the
`PL-*` boards draw where they end.

- ✓ **PV1.** The picked pull request in a panel beside the list, and under its row in a narrow view (boards *PL-list*,
  *PL-own* and *PL-missing*) ([#1705](https://github.com/snuffish-labs/moonvane/issues/1705)).

- ✓ **PV2.** One calm line for each pull request, and a small sentence over them (boards *PL-list* and *PL-folds*)
  ([#1706](https://github.com/snuffish-labs/moonvane/issues/1706)).

- ✓ **PV3.** Every state against its board, a visual test with a crowded list, and the guide's pictures
  ([#1707](https://github.com/snuffish-labs/moonvane/issues/1707)).

- ✓ **PV4.** Pull requests and work items open each other in MoonVane, and Esc comes back (boards *LK-item* and *LK-pull*)
  ([#1805](https://github.com/snuffish-labs/moonvane/issues/1805)).

## Azure DevOps out of main

From an architecture review on 2026-12-17 ([decision 0027](../decisions/0027-azure-devops-class-and-core-helpers.md),
tracking issue [#565](https://github.com/snuffish-labs/moonvane/issues/565)). The PR inbox's state and orchestration move
out of `src/main.ts` into one `AzureDevOps` class in `packages/azure-devops`, which main holds and passes everything
that needs Electron. One lane, in order; each step is one PR. Done on 2026-12-17: main keeps only the parsing at the
edge and its reactions to the class's changes.

- ✓ **AD1.** Core takes the JSON-file and git-diff helpers, and the packaged app gets the workspace packages
  ([#559](https://github.com/snuffish-labs/moonvane/issues/559)).

- ✓ **AD2.** Move the Azure DevOps files into their package ([#560](https://github.com/snuffish-labs/moonvane/issues/560)).

- ✓ **AD3.** The `AzureDevOps` class: lifetime, account and inbox ([#561](https://github.com/snuffish-labs/moonvane/issues/561)).

- ✓ **AD4.** Operations on one pull request, by pull key ([#562](https://github.com/snuffish-labs/moonvane/issues/562)).

- ✓ **AD5.** Claude's reads of pull requests through the class ([#563](https://github.com/snuffish-labs/moonvane/issues/563)).

- ✓ **AD6.** New reviewer comments through the class ([#564](https://github.com/snuffish-labs/moonvane/issues/564)).

## MV · Rename to MoonVane

Asked for by Snuffish on 2026-12-21 in tracking issue [#808](https://github.com/snuffish-labs/moonvane/issues/808)
([decision 0038](../decisions/0038-rename-to-moonvane.md)). Klådler becomes MoonVane: the name, the wordmark and the
identifiers change, and the Spark and Mocka stay. One lane, in order; each step is one PR. The name on screen
changes last, in MV4.

- ✓ **MV1.** Decide the rename ([#816](https://github.com/snuffish-labs/moonvane/issues/816)).

- ✓ **MV2.** The packages, the CLI, the env vars and the preload bridge ([#817](https://github.com/snuffish-labs/moonvane/issues/817)).

- ✓ **MV3.** Package as MoonVane and move the profile folder once ([#818](https://github.com/snuffish-labs/moonvane/issues/818)).

- ✓ **MV4.** Say MoonVane in the app and the docs ([#819](https://github.com/snuffish-labs/moonvane/issues/819)).

- ✓ **MV5.** Redraw the README's pictures ([#820](https://github.com/snuffish-labs/moonvane/issues/820)).

- ✓ **MV6.** Rename the internal names that show outside the app: the session host's process, `~/.kladler`, temp
  files, log prefixes and event names ([#826](https://github.com/snuffish-labs/moonvane/issues/826)).

- ✓ **MV7.** Make the demo play again and re-record it ([#830](https://github.com/snuffish-labs/moonvane/issues/830)).

## SL · Source layout by process

Asked for by Snuffish on 2026-12-22 ([decision 0056](../decisions/0056-src-by-process.md)); tracking issue
[#1082](https://github.com/snuffish-labs/moonvane/issues/1082). Each step is one PR.

- ✓ **SL1.** The loose `src/` files moved into `main/`, `shared/` and `preload/`
  ([#1083](https://github.com/snuffish-labs/moonvane/issues/1083)).

- ✓ **SL2.** `tests/` mirrors that layout ([#1084](https://github.com/snuffish-labs/moonvane/issues/1084)).

- ✓ **SL3.** The renderer's constants split out of `key-map.ts` and `feedback.ts`, and a test for what the renderer may
  import ([#1085](https://github.com/snuffish-labs/moonvane/issues/1085)).

## TL · Surfaces in tiles

Chosen by Snuffish on 2026-12-22 from [three looks](https://claude.ai/artifact/E6qBbMJW8jAt91kUWUKG9u)
([decision 0057](../decisions/0057-surfaces-in-tiles.md)); tracking issue
[#1109](https://github.com/snuffish-labs/moonvane/issues/1109). The boards are `docs/design/boards/TL-*`. Each step
is one PR with before and after pictures. TL14 comes right after TL1; TL11 to TL13 add to the DSL and come after the
look.

- ✓ **TL0.** Decide and plan the Tiles look for surfaces
  ([#1095](https://github.com/snuffish-labs/moonvane/issues/1095)).

- ✓ **TL1.** Build the shared system for surfaces: tiles, icons, header and stage frame
  ([#1096](https://github.com/snuffish-labs/moonvane/issues/1096)).

- ✓ **TL2.** Redraw lists, rows, badges and text in surfaces
  ([#1097](https://github.com/snuffish-labs/moonvane/issues/1097)).

- ✓ **TL3.** Let a surface's open questions take an answer
  ([#1098](https://github.com/snuffish-labs/moonvane/issues/1098)).

- ✓ **TL4.** Give surface tables columns that fit their data
  ([#1099](https://github.com/snuffish-labs/moonvane/issues/1099)).

- ✓ **TL5.** Redraw code, diffs and folder trees in surfaces
  ([#1100](https://github.com/snuffish-labs/moonvane/issues/1100)).

- ✓ **TL6.** Redraw controls and progress in surfaces
  ([#1101](https://github.com/snuffish-labs/moonvane/issues/1101)).

- ✓ **TL7.** Redraw cards and layout in surfaces ([#1102](https://github.com/snuffish-labs/moonvane/issues/1102)).

- ✓ **TL8.** Redraw decisions and approvals in surfaces
  ([#1103](https://github.com/snuffish-labs/moonvane/issues/1103)).

- ✓ **TL9.** Redraw charts, sparklines and diagrams in surfaces
  ([#1104](https://github.com/snuffish-labs/moonvane/issues/1104)).

- ✓ **TL10.** Draw every state of a surface, and redo the guide's pictures
  ([#1105](https://github.com/snuffish-labs/moonvane/issues/1105)).

- ✓ **TL11.** Let Claude recommend an answer to a surface question
  ([#1106](https://github.com/snuffish-labs/moonvane/issues/1106)).

- ✓ **TL12.** Mark moved, new and removed files in a surface's folder tree
  ([#1107](https://github.com/snuffish-labs/moonvane/issues/1107)).

- ✓ **TL13.** Say why a surface's table has no data ([#1108](https://github.com/snuffish-labs/moonvane/issues/1108)).

- ✓ **TL14.** Maximize a pane, the stage or the plan's phases
  ([#1110](https://github.com/snuffish-labs/moonvane/issues/1110)).

## DO · DevOps

Your Azure DevOps work in MoonVane: my work, sprints, items, discussions, and sessions started from them. Snuffish
approved the [mockups](https://claude.ai/artifact/WgXd2CiYwLHHCsYAwRtj6G) and the
[build plan](https://claude.ai/artifact/QQ7MJqhvEzSVb81PvjdFDj) on 2026-12-22
([decision 0059](../decisions/0059-devops-sends-only-from-a-sheet.md)); tracking issue [#1119](https://github.com/snuffish-labs/moonvane/issues/1119). The
mockups are the boards, and each issue names its own. DO1 comes first, then DO2. After them the sprint (DO3), the item
page (DO4) and what is around it (DO5) can run side by side.

Read only:

- ✓ **DO1.** Sign in to Azure DevOps with a token for one organization
  ([#1120](https://github.com/snuffish-labs/moonvane/issues/1120)).

- ✓ **DO2.** Show my work from Azure DevOps
  ([#1121](https://github.com/snuffish-labs/moonvane/issues/1121)).

- ✓ **DO3.** Show the sprint as a list, with a team picker
  ([#1122](https://github.com/snuffish-labs/moonvane/issues/1122)).

- ✓ **DO4.** Open a work item in MoonVane
  ([#1123](https://github.com/snuffish-labs/moonvane/issues/1123)).

- ✓ **DO5.** Keep a copy of my work for offline
  ([#1124](https://github.com/snuffish-labs/moonvane/issues/1124)).

- ✓ **DO6.** Browse other sprints, and group and filter a sprint
  ([#1125](https://github.com/snuffish-labs/moonvane/issues/1125)).

- ✓ **DO7.** Show the sprint as a board
  ([#1126](https://github.com/snuffish-labs/moonvane/issues/1126)).

- ✓ **DO8.** Show discussions that wait for me
  ([#1127](https://github.com/snuffish-labs/moonvane/issues/1127)).

- ✓ **DO9.** Search all items, and open one by number in ⌘K
  ([#1128](https://github.com/snuffish-labs/moonvane/issues/1128)).

- ✓ **DO10.** Start a session from a work item
  ([#1129](https://github.com/snuffish-labs/moonvane/issues/1129)).

Sending, always after an approval:

- ✓ **DO11.** Reply to a discussion from MoonVane
  ([#1130](https://github.com/snuffish-labs/moonvane/issues/1130)).

- ✓ **DO12.** Move a work item from its page and the board
  ([#1131](https://github.com/snuffish-labs/moonvane/issues/1131)).

- ✓ **DO13.** Edit a work item's text, and see its history
  ([#1132](https://github.com/snuffish-labs/moonvane/issues/1132)).

- ✓ **DO14.** Hold approved changes while offline
  ([#1133](https://github.com/snuffish-labs/moonvane/issues/1133)).

With Claude:

- ✓ **DO15.** Let Claude draft replies and sum up long discussions
  ([#1134](https://github.com/snuffish-labs/moonvane/issues/1134)).

- ✓ **DO16.** Link a pull request and move its task when it opens or is merged
  ([#1135](https://github.com/snuffish-labs/moonvane/issues/1135)).

- ✓ **DO17.** Offer to fix a failed build on my branch
  ([#1136](https://github.com/snuffish-labs/moonvane/issues/1136)).

- ✓ **DO18.** Check acceptance criteria against the pull request
  ([#1137](https://github.com/snuffish-labs/moonvane/issues/1137)).

- ✓ **DO19.** Break a story into tasks with Claude
  ([#1138](https://github.com/snuffish-labs/moonvane/issues/1138)).

- ✓ **DO20.** Write a stand-up summary
  ([#1139](https://github.com/snuffish-labs/moonvane/issues/1139)).

- ✓ **DO21.** Point out my tasks that nobody has touched
  ([#1140](https://github.com/snuffish-labs/moonvane/issues/1140)).

## PL · Pull requests by what's next

The Pull requests view says what to review next and why, and which of your own need something. Snuffish picked *A · By
what's next* on [the canvas](https://claude.ai/artifact/3oL65aw6AgYM32nBZzwXVw) and approved the
[build plan](https://claude.ai/artifact/5ZH5EaVjeiw3okqkLLjzBd) on 2026-12-22
([decision 0060](../decisions/0060-pull-requests-by-whats-next.md)); tracking issue
[#1143](https://github.com/snuffish-labs/moonvane/issues/1143). The boards are `PL-*` in [`boards/`](boards/README.md),
and each issue names its own. PL1 to PL3 go in order. After them PL4, PL5, PL6 and PL9 (the list) can run beside PL8,
PL10 and PL11 (the data behind it). PL7 comes after those, and PL12 last.

- ✓ **PL1.** Say what to review next in the pull request inbox, and why
  ([#1144](https://github.com/snuffish-labs/moonvane/issues/1144)).

- ✓ **PL2.** Show the pull requests as one list with a sentence on top
  ([#1145](https://github.com/snuffish-labs/moonvane/issues/1145)).

- ✓ **PL3.** Open a pull request in place in the list
  ([#1146](https://github.com/snuffish-labs/moonvane/issues/1146)).

- ✓ **PL4.** Show what Claude found on each pull request row
  ([#1147](https://github.com/snuffish-labs/moonvane/issues/1147)).

- ✓ **PL5.** Show stacks in order, and dependency updates together
  ([#1148](https://github.com/snuffish-labs/moonvane/issues/1148)).

- ✓ **PL6.** Find, group, sort and filter the pull requests
  ([#1149](https://github.com/snuffish-labs/moonvane/issues/1149)).

- ✓ **PL7.** Start the next step on your own pull request from the list
  ([#1150](https://github.com/snuffish-labs/moonvane/issues/1150)).

- ✓ **PL8.** Remember which files of a pull request you have viewed
  ([#1151](https://github.com/snuffish-labs/moonvane/issues/1151)).

- ✓ **PL9.** Say what is going on when the pull requests aren't there
  ([#1152](https://github.com/snuffish-labs/moonvane/issues/1152)).

- ✓ **PL10.** Show the last pull request list at start
  ([#1153](https://github.com/snuffish-labs/moonvane/issues/1153)).

- ✓ **PL11.** Count the open comments on teammates' pull requests
  ([#1154](https://github.com/snuffish-labs/moonvane/issues/1154)).

- ✓ **PL12.** Merge your own approved pull request
  ([#1155](https://github.com/snuffish-labs/moonvane/issues/1155)).

- ✓ **PL13.** Quote the unanswered comment in an open row, and offer to review only what's new
  ([#1219](https://github.com/snuffish-labs/moonvane/issues/1219)).

## AW · While you're away

Four small things for the hours when sessions work without you. Snuffish picked boards *1A*, *2A*, *3C* and *5A* of
the [canvas](https://claude.ai/artifact/84C14fQi3mNEcu5DAeC3vp) on 2026-12-23; tracking issue
[#1274](https://github.com/snuffish-labs/moonvane/issues/1274). Each board sketches the new line or group and where it
sits, and the rest of the view stays as its own board shows it. AW2 owns Needs you and can run beside the others. AW1,
AW3 and AW4 change the session row, so they go in that order.

- ✓ **AW1.** A done session's row says whether tests ran after its last edit, board *2A*
  ([#1275](https://github.com/snuffish-labs/moonvane/issues/1275)).

- ✓ **AW2.** A question Claude asks in the chat shows as a quiet row in Needs you, board *5A*
  ([#1276](https://github.com/snuffish-labs/moonvane/issues/1276)).

- ✓ **AW3.** A session's row counts what changed since you looked, and Review shows that diff, board *3C*
  ([#1277](https://github.com/snuffish-labs/moonvane/issues/1277)).

- ✓ **AW4.** A session's row says when its work would conflict with another session's or with `main`, board *1A*
  ([#1278](https://github.com/snuffish-labs/moonvane/issues/1278)).

## RZ · Resizable panels

The sidebar and the panels beside a view get the workspace panes' divider and keep their size across launches
([decision 0065](../decisions/0065-panels-you-can-resize.md)). Snuffish picked the drawn sizes on the
[canvas](https://claude.ai/artifact/NERtbnAK34goTPPny4CBcn) on 2026-12-23; tracking issue
[#1283](https://github.com/snuffish-labs/moonvane/issues/1283). RZ1 makes the divider; the others can then run side by
side.

- ✓ **RZ1.** The sidebar, 200 to 400px, and one shared divider
  ([#1284](https://github.com/snuffish-labs/moonvane/issues/1284)).

- ✓ **RZ2.** The chat and the stage, pinned surfaces and the Plan pane
  ([#1285](https://github.com/snuffish-labs/moonvane/issues/1285)).

- ✓ **RZ3.** The panels in a review
  ([#1286](https://github.com/snuffish-labs/moonvane/issues/1286)).

- ✓ **RZ4.** History, the pull request list and DevOps
  ([#1287](https://github.com/snuffish-labs/moonvane/issues/1287)).

## SR · The sidebar's rail

The sidebar folds to its rail at any window width, and the rail is something to work from: each session has a word of
its name under its ring. Snuffish asked for it on 2026-12-24 and picked the drawing with words the same day; tracking issue
[#1431](https://github.com/snuffish-labs/moonvane/issues/1431).

- ✓ **SR1.** Fold the sidebar to the rail and back by its edge, a button, ⇧⌘B and ⌘K, and remember it
  ([#1432](https://github.com/snuffish-labs/moonvane/issues/1432)).

- ✓ **SR2.** The session's name stays in the title bar of a narrow window
  ([#1433](https://github.com/snuffish-labs/moonvane/issues/1433)).

- ✓ **SR3.** A word for each session on the rail, and the Needs you count
  ([#1434](https://github.com/snuffish-labs/moonvane/issues/1434)).

- ✓ **SR4.** The name, status, folder and key of what you point at or focus on the rail
  ([#1435](https://github.com/snuffish-labs/moonvane/issues/1435)).

## PN · New plans

[Run as phases](../guide/run-a-plan-as-phases.md) needs a plan file someone already wrote. These steps go from a goal
to a running plan: Claude drafts the phases, you edit them, and phase 1 starts. The
[canvas](https://claude.ai/artifact/JWfcxBbRYkuLPWAYjpKpmt) was approved on 2026-12-23; tracking issue
[#1310](https://github.com/snuffish-labs/moonvane/issues/1310). One lane, in order.

- ✓ **PN1.** Run as phases on home is a menu of the folder's unfinished plans, or any other plan file, board `PN-menu`
  ([#1311](https://github.com/snuffish-labs/moonvane/issues/1311)).

- ✓ **PN2.** The New plan sheet: write a plan's phases and steps by hand, save it or start phase 1, board `PN-own`
  ([#1312](https://github.com/snuffish-labs/moonvane/issues/1312)).

- ✓ **PN3.** Claude drafts the phases from a goal, boards `PN-menu-none`, `PN-goal`, `PN-drafting`, `PN-failed`, `PN-draft`
  and `PN-narrow`
  ([#1313](https://github.com/snuffish-labs/moonvane/issues/1313)).

- ✓ **PN4.** Ask Claude to change the plan before it starts, and undo it, boards `PN-changing` and `PN-changed`
  ([#1314](https://github.com/snuffish-labs/moonvane/issues/1314)).

- ✓ **PN5.** New plan… in Run a phase opens the sheet for a session's folder, and the guide starts from a goal
  ([#1315](https://github.com/snuffish-labs/moonvane/issues/1315)).

- ✓ **PN6.** Run a phase in a session you have worked in, from its menus, boards `PN-run-here` and `PN-running-here`
  ([#1316](https://github.com/snuffish-labs/moonvane/issues/1316)).

- ✓ **PN7.** One place for each thing in the plan strip and the Plan pane, drawn the same way in both, board `I-Plan`
  ([#1406](https://github.com/snuffish-labs/moonvane/issues/1406)).

- ✓ **PN8.** After the last phase the card says the plan is done and leads to the review, board `CT-state-plan-done`
  ([#1416](https://github.com/snuffish-labs/moonvane/issues/1416)).

## DX · Diffs that read like an editor

A review's diff gets more contrast between the code and what surrounds it, and a read-only text cursor with the
platform's own keys, where selecting leads straight to a comment. The
[board](https://claude.ai/artifact/6kijG9ovNmv6eV3qZWpogZ), direction 2, was picked on 2026-12-23; tracking issue
[#1354](https://github.com/snuffish-labs/moonvane/issues/1354). It runs in two lanes:
DX2, DX3 and DX7, and DX4, DX5, DX6 and DX8. DX7 waits for DX5.

- ✓ **DX1.** Deeper grounds for added and removed lines, and changed words on a ground
  ([#1355](https://github.com/snuffish-labs/moonvane/issues/1355)).

- ✓ **DX2.** A quiet gutter that takes the state's colour, and 20px rows
  ([#1356](https://github.com/snuffish-labs/moonvane/issues/1356)).

- ✓ **DX3.** Thirteen code roles, with italics
  ([#1357](https://github.com/snuffish-labs/moonvane/issues/1357)).

- ✓ **DX4.** A selection of code alone, and lines that answer the pointer
  ([#1358](https://github.com/snuffish-labs/moonvane/issues/1358)).

- ✓ **DX5.** A text cursor in a review's code
  ([#1359](https://github.com/snuffish-labs/moonvane/issues/1359)).

- ✓ **DX6.** The review's keys from the cursor, and a comment straight from a selection
  ([#1360](https://github.com/snuffish-labs/moonvane/issues/1360)).

- ✓ **DX7.** Other uses of the name at the cursor
  ([#1361](https://github.com/snuffish-labs/moonvane/issues/1361)).

- ✓ **DX8.** The cursor in the split view and in whole files
  ([#1362](https://github.com/snuffish-labs/moonvane/issues/1362)).

## FT · One file tree for reviews

A session's Review and a pull request's Files get the same file tree: a status ring to mark a file viewed, bold folders
with guides, the file in view marked and followed, the arrow keys, and a filter that shows what it found. The
[page](https://claude.ai/artifact/JAfG4GFL3ravYkJbFHBQ5z), direction 2, was picked on 2026-12-23; its boards are `FT-*` in
[`boards`](boards), and the tracking issue is [#1400](https://github.com/snuffish-labs/moonvane/issues/1400). After
FT1, three lanes: FT2 and FT4 (how it looks), FT3, FT5, FT7 and FT8 (how it moves), FT6 and FT9 (the filter and the lens).

- ✓ **FT0.** The boards and this section
  ([#1390](https://github.com/snuffish-labs/moonvane/issues/1390)).

- ✓ **FT1.** One tree in both reviews, drawn from a flat list of rows, boards `FT-session` and `FT-folders`
  ([#1391](https://github.com/snuffish-labs/moonvane/issues/1391)).

- ✓ **FT2.** The row: the status ring, fixed columns and names cut in the middle, boards `FT-states` and `FT-narrow`
  ([#1392](https://github.com/snuffish-labs/moonvane/issues/1392)).

- ✓ **FT3.** The file in view is marked and followed, board `FT-session`
  ([#1393](https://github.com/snuffish-labs/moonvane/issues/1393)).

- ✓ **FT4.** What a folder and a chapter hold, and their rings, boards `FT-folded` and `FT-suggested`
  ([#1394](https://github.com/snuffish-labs/moonvane/issues/1394)).

- ✓ **FT5.** The arrow keys, board `FT-folded`
  ([#1395](https://github.com/snuffish-labs/moonvane/issues/1395)).

- ✓ **FT6.** A filter by name in both reviews, boards `FT-filter` and `FT-no-match`
  ([#1396](https://github.com/snuffish-labs/moonvane/issues/1396)).

- ✓ **FT7.** The line that names the folders scrolled away, board `FT-scrolled`
  ([#1397](https://github.com/snuffish-labs/moonvane/issues/1397)).

- ✓ **FT8.** A thousand files as quick as fifty
  ([#1398](https://github.com/snuffish-labs/moonvane/issues/1398)).

- ✓ **FT9.** The Chapters lens is retired, and a chapter's story and checks stand in the context rail, board `FT-suggested`
  ([#1399](https://github.com/snuffish-labs/moonvane/issues/1399)).

## CO · Coordinator

One Claude per repository that splits a piece of work into sessions, each in a worktree of its own, watches them
while you are away and tells you what needs you. It has tools for sessions and notes and none for files, and it writes
to a session only under a word of yours. The boards are `CO-*` in [`boards`](boards), from the prototype approved on
2026-12-23; tracking issue [#1333](https://github.com/snuffish-labs/moonvane/issues/1333), which says what can run side by side.

- ✓ **CO1.** Start a coordinator from New session, board `CO-new`
  ([#1335](https://github.com/snuffish-labs/moonvane/issues/1335)).

- ✓ **CO2.** It proposes sessions, and you start them in worktrees, boards `CO-proposes` and `CO-session`
  ([#1336](https://github.com/snuffish-labs/moonvane/issues/1336)).

- ✓ **CO3.** Its view: its sessions in the sidebar, where it works and the overview, board `CO-working`
  ([#1337](https://github.com/snuffish-labs/moonvane/issues/1337)).

- ✓ **CO4.** MoonVane wakes it with facts, boards `CO-working`, `CO-card` and `CO-needs-card`
  ([#1338](https://github.com/snuffish-labs/moonvane/issues/1338)).

- ✓ **CO5.** A session reports to it, board `CO-session-done`
  ([#1339](https://github.com/snuffish-labs/moonvane/issues/1339)).

- ✓ **CO6.** It writes to a session under your word, and you can take it back, boards `CO-decided`, `CO-taken-back`,
  `CO-session-asked`, `CO-session-taken-back` and `CO-needs-quiet`
  ([#1340](https://github.com/snuffish-labs/moonvane/issues/1340)).

- ✓ **CO7.** Rules: your words, standing rules and what is always yours, board `CO-rules`
  ([#1341](https://github.com/snuffish-labs/moonvane/issues/1341)).

- ✓ **CO8.** A question no word covers is passed on to you, boards `CO-passes-on`, `CO-rule-draft`, `CO-needs-asked` and
  `CO-session-asked`
  ([#1342](https://github.com/snuffish-labs/moonvane/issues/1342)).

- ✓ **CO9.** It asks you when two sessions would conflict, boards `CO-conflict` and `CO-session-ended`
  ([#1343](https://github.com/snuffish-labs/moonvane/issues/1343)).

- ✓ **CO10.** Limits MoonVane holds for it, boards `CO-limit` and `CO-limit-raised`
  ([#1344](https://github.com/snuffish-labs/moonvane/issues/1344)).

- ✓ **CO11.** When the coordinator or a session stops, boards `CO-stopped`, `CO-session-stopped` and `CO-session-ended`
  ([#1345](https://github.com/snuffish-labs/moonvane/issues/1345)).

- ✓ **CO12.** After MoonVane was quit, board `CO-back`
  ([#1346](https://github.com/snuffish-labs/moonvane/issues/1346)).

- ✓ **CO13.** Notes it keeps for a repository, board `CO-notes`
  ([#1347](https://github.com/snuffish-labs/moonvane/issues/1347)).

- ✓ **CO14.** Landing: the order to push in, and the push, boards `CO-landing`, `CO-landed` and `CO-done`
  ([#1348](https://github.com/snuffish-labs/moonvane/issues/1348)).

- ✓ **CO15.** A coordinator on two repositories, board `CO-two`
  ([#1349](https://github.com/snuffish-labs/moonvane/issues/1349)).

- ✓ **CO16.** The guide page and its pictures
  ([#1350](https://github.com/snuffish-labs/moonvane/issues/1350)).

## CT · What using the coordinator for real found

The coordinator was used for real on 2026-12-26, with real Claude sessions, and these are the gaps the tests don't cover.
Tracked in [#1771](https://github.com/snuffish-labs/moonvane/issues/1771). Snuffish picked
the design of CT1, CT2, CT3, CT5, CT7 and CT15 on 2026-12-26.

- ✓ **CT1.** Take back and a session that is already working on the message
  ([#1772](https://github.com/snuffish-labs/moonvane/issues/1772)).

- ✓ **CT2.** A session that gets one more message can be done again
  ([#1773](https://github.com/snuffish-labs/moonvane/issues/1773)).

- ✓ **CT3.** What a session does about commits when you didn't say
  ([#1774](https://github.com/snuffish-labs/moonvane/issues/1774)).

- ✓ **CT4.** The coordinator hears what you pushed from Landing
  ([#1775](https://github.com/snuffish-labs/moonvane/issues/1775)).

- ✓ **CT5.** A session whose folder is gone says so
  ([#1776](https://github.com/snuffish-labs/moonvane/issues/1776)).

- ✓ **CT6.** A test run with options, or sent with the edit, counts
  ([#1777](https://github.com/snuffish-labs/moonvane/issues/1777)).

- ✓ **CT7.** A follow-up for a session you marked done
  ([#1778](https://github.com/snuffish-labs/moonvane/issues/1778)).

- ✓ **CT8.** "Where are we?" is answered from how things are now
  ([#1779](https://github.com/snuffish-labs/moonvane/issues/1779)).

- ✓ **CT9.** A brief says what is a guess
  ([#1780](https://github.com/snuffish-labs/moonvane/issues/1780)).

- ✓ **CT10.** A crash while worktrees are made leaves nothing in the way
  ([#1781](https://github.com/snuffish-labs/moonvane/issues/1781)).

- ✓ **CT11.** A question or proposal that a crash took is told
  ([#1782](https://github.com/snuffish-labs/moonvane/issues/1782)).

- ✓ **CT12.** A session that is stuck reaches you
  ([#1783](https://github.com/snuffish-labs/moonvane/issues/1783)).

- ✓ **CT13.** No wake for a card you already answered
  ([#1784](https://github.com/snuffish-labs/moonvane/issues/1784)).

- ✓ **CT14.** Small things in the coordinator's words
  ([#1785](https://github.com/snuffish-labs/moonvane/issues/1785)).

- ✓ **CT15.** Archiving a session in the middle of a turn asks first
  ([#1798](https://github.com/snuffish-labs/moonvane/issues/1798)).

## WL · The workspaces list

Asked for by Snuffish on 2026-12-24: sort the sidebar's workspaces by recent activity, and with it tell same-named ones
apart, keep those that need you at the top and pin the ones you always want. Tracked in
[#1425](https://github.com/snuffish-labs/moonvane/issues/1425).

- ✓ **WL1.** A session that comes back with a conversation is named after it at once, not after its folder until the
  next turn ([#1426](https://github.com/snuffish-labs/moonvane/issues/1426)).

- ✓ **WL2.** Sort by recent activity, from the list's heading
  ([#1427](https://github.com/snuffish-labs/moonvane/issues/1427)).

- ✓ **WL3.** Workspaces that need you at the top, and pins
  ([#1428](https://github.com/snuffish-labs/moonvane/issues/1428)).

- ✓ **WL4.** More room for the list: the entries you rarely open move into a menu at the sidebar's foot, boards `SM-foot`,
  `SM-menu` and `SM-rail` ([#1787](https://github.com/snuffish-labs/moonvane/issues/1787)).

## AR · After the architecture review

A review on 2026-12-24 of what was built since 2026-12-20 looked for what parallel lanes did twice or left half-joined.
Five parts are put right here: who Azure DevOps is read as (WH), a lost focus (FB), the diffs both reviews share (DF),
what waits on you (NL) and what the window shows (RO). The choices, the lanes and what was left out are in the tracking
issue, [#1489](https://github.com/snuffish-labs/moonvane/issues/1489). WH and FB can start at once, DF after FB, NL
once the coordinator's open PRs are on `main`, and RO after NL.

- ✓ **WH1.** A review goes out only as the person whose pull requests are shown
  ([#1490](https://github.com/snuffish-labs/moonvane/issues/1490)).

- ✓ **WH2.** Every read of code by Claude keeps the same rules
  ([#1491](https://github.com/snuffish-labs/moonvane/issues/1491)).

- ✓ **WH3.** Comments you just saw don't come back as new
  ([#1492](https://github.com/snuffish-labs/moonvane/issues/1492)).

- ✓ **WH4.** What was read for one person is one object, first with the opened work items
  ([#1493](https://github.com/snuffish-labs/moonvane/issues/1493)).

- ✓ **WH5.** Your pull requests move into it
  ([#1494](https://github.com/snuffish-labs/moonvane/issues/1494)).

- ✓ **WH6.** Your work, discussions and builds move into it, and the hand checks go
  ([#1495](https://github.com/snuffish-labs/moonvane/issues/1495)).

- ✓ **FB1.** The window brings the focus back when what had it goes away
  ([#1496](https://github.com/snuffish-labs/moonvane/issues/1496)).

- ✓ **FB2.** The pull requests' and the review's own repairs go
  ([#1497](https://github.com/snuffish-labs/moonvane/issues/1497)).

- ✓ **DF1.** The file viewer gets a file of its own
  ([#1498](https://github.com/snuffish-labs/moonvane/issues/1498)).

- ✓ **DF2.** A review's file is found in one place
  ([#1499](https://github.com/snuffish-labs/moonvane/issues/1499)).

- ✓ **DF3.** Both reviews draw their diffs with one pane
  ([#1500](https://github.com/snuffish-labs/moonvane/issues/1500)).

- ✓ **DF4.** A session's review keeps its drafts and viewed files as a pull request's does
  ([#1501](https://github.com/snuffish-labs/moonvane/issues/1501)).

- ✓ **NL1.** The screen cards nothing sends any more go
  ([#1502](https://github.com/snuffish-labs/moonvane/issues/1502)).

- ✓ **NL2.** Main keeps mentions and failed builds in the one list
  ([#1504](https://github.com/snuffish-labs/moonvane/issues/1504)).

- ✓ **NL3.** Pushes and comments count, open and step like everything else that waits, boards `NY-push` and `NY-comments`
  ([#1505](https://github.com/snuffish-labs/moonvane/issues/1505)).

- ✓ **NL4.** The window, the answer panel and the menu bar read the one list
  ([#1506](https://github.com/snuffish-labs/moonvane/issues/1506)).

- ✓ **NL5.** The quiet rows join it, marked as not counted
  ([#1507](https://github.com/snuffish-labs/moonvane/issues/1507)).

- ✓ **RO1.** The session views are drawn in the window's own tree
  ([#1508](https://github.com/snuffish-labs/moonvane/issues/1508)).

- ✓ **RO2.** They get what they can ask the window to do in one go
  ([#1509](https://github.com/snuffish-labs/moonvane/issues/1509)).

- ✓ **RO3.** DevOps, Pull requests and History take their place from one module
  ([#1510](https://github.com/snuffish-labs/moonvane/issues/1510)).

- ✓ **RO4.** Sessions, their reviews and where the focus lands join it
  ([#1511](https://github.com/snuffish-labs/moonvane/issues/1511)).

- ✓ **RO5.** Needs you, notifications, ⌘J and ⌘K go through it
  ([#1512](https://github.com/snuffish-labs/moonvane/issues/1512)).

## DR · Drawings Claude makes

A surface gets a free picture: an illustration, a custom diagram, an animation. Claude writes a checked part of SVG and
MoonVane draws it ([decision 0094](../decisions/0094-drawings-are-checked-svg.md)). Direction 1 of
[*Free drawing in MoonVane*](https://claude.ai/artifact/WqsfMDtpqKmrmuu5kgrZZF), picked by Snuffish on 2026-12-24;
tracking issue [#1477](https://github.com/snuffish-labs/moonvane/issues/1477). One lane, in order.

- ✓ **DR1.** A still drawing: the checker, the renderer and the tile, board `DR-still`
  ([#1478](https://github.com/snuffish-labs/moonvane/issues/1478)).

- ✓ **DR2.** Drawings that move, follow the surface's state and can be pressed, boards `DR-moves` and `DR-pressed`
  ([#1479](https://github.com/snuffish-labs/moonvane/issues/1479)).

- ✓ **DR3.** Teach Claude to draw, and check it with real sessions
  ([#1480](https://github.com/snuffish-labs/moonvane/issues/1480)).

## SB · Drawings with code

A drawing that computes: Claude's HTML, SVG and script in a frame of its own, with no network and no way to MoonVane.
Direction 2 of the same page, picked the same day as the phase after DR; tracking issue
[#1481](https://github.com/snuffish-labs/moonvane/issues/1481). It reopens part of
[decision 0033](../decisions/0033-agui-dsl-surfaces.md); [decision 0095](../decisions/0095-drawings-with-code-run-sealed.md)
says how far. In order, after DR3.

- ✓ **SB1.** Decide on drawings with code
  ([#1482](https://github.com/snuffish-labs/moonvane/issues/1482)).

- ✓ **SB2.** Give the window no network
  ([#1483](https://github.com/snuffish-labs/moonvane/issues/1483)).

- ✓ **SB3.** Draw Claude's page in a frame of its own, behind a setting that is off, board `SB-frame`
  ([#1484](https://github.com/snuffish-labs/moonvane/issues/1484)).

- ✓ **SB4.** Run the break-out suite in CI
  ([#1485](https://github.com/snuffish-labs/moonvane/issues/1485)).

- ✓ **SB5.** Keep focus with the user, and end a drawing that runs away, board `SB-stopped`
  ([#1486](https://github.com/snuffish-labs/moonvane/issues/1486)).

- ✓ **SB6.** Let a drawing with code talk back, board `SB-mistake`, and teach Claude to use it
  ([#1487](https://github.com/snuffish-labs/moonvane/issues/1487)).

## QT · Quote text in a session

Select part of a session's conversation and write a note on it, in an overlay that points at the text. The note goes with
your next message as an attachment. Drawn in
[*Quote text in a session*](https://claude.ai/artifact/WYf52v3f4bzGxpB4kLvyj9), picked by Snuffish on 2026-12-24; tracking
issue [#1534](https://github.com/snuffish-labs/moonvane/issues/1534). In order.

- ✓ **QT1.** Show notes attached to a sent message, and never take what they quote for the user's words
  ([#1535](https://github.com/snuffish-labs/moonvane/issues/1535)).

- ✓ **QT2.** Write a note on a selection in the chat, and attach it to the message
  ([#1536](https://github.com/snuffish-labs/moonvane/issues/1536)).

## AQ · Ask Claude about code in Review

In a session's Review, ask Claude about the code selected, or about the cursor's line, in a box under it, as a pull
request's review does. The question is a turn in the session's own chat
([decision 2008](../decisions/2008-a-question-in-review-is-a-turn-in-the-sessions-chat.md)). Snuffish picked *Under the
lines, and the session answers* from three drawn directions on 2026-12-26; the boards are `AQ-select`, `AQ-line`,
`AQ-menu`, `AQ-answer` and `AQ-waits` in [`boards`](boards). How the chat shows a question, board `AQ-chat`, Snuffish
picked from three more the same day. The tracking issue is
[#1999](https://github.com/snuffish-labs/moonvane/issues/1999). In order; AQ3 to AQ5 wait for
[#1936](https://github.com/snuffish-labs/moonvane/issues/1936), which changes the same files.

- ✓ **AQ0.** The boards, this section and the decision record
  ([#2000](https://github.com/snuffish-labs/moonvane/issues/2000)).

- ✓ **AQ1.** The ask box moves out of `pulls`, so both reviews can use it
  ([#2001](https://github.com/snuffish-labs/moonvane/issues/2001)).

- ✓ **AQ2.** The session's chat shows a question about lines as the place and the words asked, boards
  `AQ-chat` and `AQ-chat-open` ([#2002](https://github.com/snuffish-labs/moonvane/issues/2002)).

- **AQ3.** ⌘L asks about the selection or the cursor's line, in a box under them, boards `AQ-line`, `AQ-answer` and
  `AQ-waits` ([#2003](https://github.com/snuffish-labs/moonvane/issues/2003)).

- **AQ4.** Start with the mouse: Ask beside Comment and the line's menu, in both reviews, boards `AQ-select` and
  `AQ-menu` ([#2004](https://github.com/snuffish-labs/moonvane/issues/2004)).

- **AQ5.** Turn into comment, and a box that stays with its code
  ([#2005](https://github.com/snuffish-labs/moonvane/issues/2005)).

- **AQ6.** The guide page, its pictures and the Tour
  ([#2006](https://github.com/snuffish-labs/moonvane/issues/2006)).

- **AQ7.** Try it in the built app, in the middle of a turn and after an edit above the lines
  ([#2007](https://github.com/snuffish-labs/moonvane/issues/2007)).

## CL · Cloud sessions

Work that goes on with the laptop closed: a cloud session is one that claude.ai runs on a clone from GitHub, on the
Claude subscription. MoonVane shows it as a row that takes its state from GitHub alone, and opens claude.ai for the chat
([decision 1546](../decisions/1546-cloud-sessions-show-their-state-from-github.md)). Found out in
[*Cloud sessions from MoonVane*](https://claude.ai/artifact/QgUT3FX53bF2sggfaeguii), picked by Snuffish on 2026-12-24;
tracking issue [#1549](https://github.com/snuffish-labs/moonvane/issues/1549). CL1 runs beside CL2 and CL3; from CL3
on it is one lane, in order.

- **CL1.** Measure how often a cloud session reports on its pull request, and fix the brief's words
  ([#1550](https://github.com/snuffish-labs/moonvane/issues/1550)).

- ✓ **CL2.** Boards and words for cloud sessions, boards `CL-*`
  ([#1551](https://github.com/snuffish-labs/moonvane/issues/1551)).

- ✓ **CL3.** Run in cloud on New session opens claude.ai, boards `CL-new` and `CL-cant`
  ([#1552](https://github.com/snuffish-labs/moonvane/issues/1552)).

- ✓ **CL4.** The cloud row, saved before claude.ai opens, board `CL-rows`
  ([#1553](https://github.com/snuffish-labs/moonvane/issues/1553)).

- ✓ **CL5.** The row follows its branch: Pushed, and since when
  ([#1554](https://github.com/snuffish-labs/moonvane/issues/1554)).

- ✓ **CL6.** Asks you and Done from the pull request, through `gh`, board `CL-no-gh`
  ([#1555](https://github.com/snuffish-labs/moonvane/issues/1555)).

- ✓ **CL7.** A cloud session that asks you is a card in Needs you, board `CL-asks`
  ([#1556](https://github.com/snuffish-labs/moonvane/issues/1556)).

- ✓ **CL8.** The open cloud session, and Review of its branch, boards `CL-open` and `CL-done`
  ([#1557](https://github.com/snuffish-labs/moonvane/issues/1557)).

- ✓ **CL9.** Bring home: a worktree on the branch and a local session in it, boards `CL-done` and `CL-home`
  ([#1558](https://github.com/snuffish-labs/moonvane/issues/1558)).

- ✓ **CL10.** Picture cloud sessions in the guide ([#1559](https://github.com/snuffish-labs/moonvane/issues/1559)).

## CA · Cloud sessions on Azure DevOps

Run in cloud for a repository on Azure DevOps, with a token in the claude.ai environment
([decision 1639](../decisions/1639-a-cloud-session-on-azure-devops-reports-in-its-commits.md)). Asked for by Snuffish on
2026-12-24; tracking issue [#1629](https://github.com/snuffish-labs/moonvane/issues/1629). One lane, in order.

- ✓ **CA1.** Run in cloud starts for a folder on Azure DevOps, board `CL-azure`
  ([#1631](https://github.com/snuffish-labs/moonvane/issues/1631)).

- ✓ **CA2.** The row reads Asks you and Done from the branch's commits, board `CL-azure-done`
  ([#1632](https://github.com/snuffish-labs/moonvane/issues/1632)).

- ✓ **CA3.** Follow the session's pull request on Azure DevOps, board `CL-azure-pull`
  ([#1633](https://github.com/snuffish-labs/moonvane/issues/1633)).

- ✓ **CA4.** Open the pull request of a session's branch from MoonVane, board `CL-azure-open`
  ([#1634](https://github.com/snuffish-labs/moonvane/issues/1634)).

- ✓ **CA5.** What the cloud environment needs, and the guide
  ([#1635](https://github.com/snuffish-labs/moonvane/issues/1635)).

## WT · Sessions in their own worktree

Several sessions in one repository without sharing files and a branch: New worktree on New session, a setting per
project, and a suggestion when another session works in the folder. Asked for by Snuffish on 2026-12-24; what each part
does is in [decision 1601](../decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md), and the tracking issue is
[#1591](https://github.com/snuffish-labs/moonvane/issues/1591). One lane, in order, landing as three pull requests: WT2
and WT3, then WT4 to WT6, then WT7 and WT8. WT4 waits for
the picker that holds where a session runs, which Snuffish picked on 2026-12-24.

- ✓ **WT1.** The decision, this plan and the boards `WT-*`
  ([#1592](https://github.com/snuffish-labs/moonvane/issues/1592)).

- ✓ **WT2.** A worktree for any session: its branch's name, its base, a subfolder, and why one can't be made
  ([#1593](https://github.com/snuffish-labs/moonvane/issues/1593)).

- ✓ **WT3.** The row, the title bar and Review say which worktree, board `WT-session`
  ([#1594](https://github.com/snuffish-labs/moonvane/issues/1594)).

- ✓ **WT4.** New worktree on New session (⌘T), and what it says won't come along
  ([#1595](https://github.com/snuffish-labs/moonvane/issues/1595)).

- ✓ **WT5.** Suggest a worktree when another session works in the folder
  ([#1596](https://github.com/snuffish-labs/moonvane/issues/1596)).

- ✓ **WT6.** Always start in a new worktree, per project, board `WT-setting`
  ([#1597](https://github.com/snuffish-labs/moonvane/issues/1597)).

- ✓ **WT7.** Bring the ignored files the repository names in `.worktreeinclude`
  ([#1598](https://github.com/snuffish-labs/moonvane/issues/1598)).

- ✓ **WT8.** The guide page, and two sessions on one file tested end to end
  ([#1599](https://github.com/snuffish-labs/moonvane/issues/1599)).

## PH · MoonVane on your iPhone

See your sessions, answer Needs you and write to a session from an iPhone, while everything keeps running on the
computer. Snuffish picked a web app over Tailscale on 2026-12-24; why, and what guards the computer, is in
[decision 1651](../decisions/1651-the-phone-page-comes-from-moonvane-over-tailscale.md), and the tracking issue is
[#1643](https://github.com/snuffish-labs/moonvane/issues/1643). PH2 lands alone, then PH3 to PH5 as one pull request, then
PH6 and PH7.

- ✓ **PH1.** The decision, this plan and the boards `PH-*`, which Snuffish picked from three directions on 2026-12-24
  ([#1644](https://github.com/snuffish-labs/moonvane/issues/1644)).

- ✓ **PH2.** A paired phone reaches MoonVane, and nothing else does
  ([#1645](https://github.com/snuffish-labs/moonvane/issues/1645)).

- ✓ **PH3.** Sessions and Needs you on the phone, read only
  ([#1646](https://github.com/snuffish-labs/moonvane/issues/1646)).

- ✓ **PH4.** Answer from the phone
  ([#1647](https://github.com/snuffish-labs/moonvane/issues/1647)).

- ✓ **PH5.** Read and write to a session from the phone
  ([#1648](https://github.com/snuffish-labs/moonvane/issues/1648)).

- ✓ **PH6.** A notification on the phone when something needs you
  ([#1649](https://github.com/snuffish-labs/moonvane/issues/1649)).

- ✓ **PH7.** Keep the computer awake while a session works, and the guide page
  ([#1650](https://github.com/snuffish-labs/moonvane/issues/1650)).

## SE · Settings inside the main window

Settings stops being a window of its own: its sections take the sidebar's place, under a button back to your sessions,
and the sidebar gets a Settings entry. Snuffish picked it from three drawn directions on 2026-12-24, with four settings a
sweep of the app found missing and settings for how code shows in reviews. Why the main window may change them is in
[decision 1666](../decisions/1666-the-main-window-changes-the-settings.md), and the tracking issue is
[#1661](https://github.com/snuffish-labs/moonvane/issues/1661). In order; SE1 lands alone.

- ✓ **SE1.** The decision, this plan, the boards `SE-*`, and the settings channels answer the main window's page
  ([#1662](https://github.com/snuffish-labs/moonvane/issues/1662)).

- ✓ **SE2.** Settings takes the sidebar's place, and its window goes, boards `SE-settings` and `SE-entry`
  ([#1663](https://github.com/snuffish-labs/moonvane/issues/1663)).

- ✓ **SE3.** Default effort, what from Azure DevOps reaches Needs you, and an alert when a session finishes
  ([#1664](https://github.com/snuffish-labs/moonvane/issues/1664)).

- ✓ **SE4.** Code and diffs, a section with a preview and settings for how code shows in reviews, board `SE-code`
  ([#1665](https://github.com/snuffish-labs/moonvane/issues/1665)).

- ✓ **ZO1.** ⌘+ and ⌘− zoom the whole app, and the level is kept as Text size
  ([#1687](https://github.com/snuffish-labs/moonvane/issues/1687)).

## FN · Find with ⌘F

⌘F finds text in what you are looking at: every match marked, a count, and ↵ and ⇧↵ to step through them. Snuffish picked
*Box in the pane* from [three drawn directions](https://claude.ai/artifact/3DG8jKNrNDaWzVAMRnEutA) on 2026-12-25. The
tracking issue is [#1711](https://github.com/snuffish-labs/moonvane/issues/1711). In order.

- ✓ **FN1.** Find in a review's diffs, in a file that is folded or not drawn too, boards `FN-diff` and `FN-none`
  ([#1712](https://github.com/snuffish-labs/moonvane/issues/1712)).

- ✓ **FN2.** Find in a session's chat and stage, boards `FN-chat` and `FN-two`
  ([#1713](https://github.com/snuffish-labs/moonvane/issues/1713)).

- ✓ **FN3.** Find in the other views, and the guide
  ([#1714](https://github.com/snuffish-labs/moonvane/issues/1714)).

## TR · Tour

A place inside MoonVane that lists every feature and demonstrates each one on example data, for finding features you
don't know you have. Snuffish asked for it and picked *The real window, playing on example data* from three drawn
directions on 2026-12-25, with the Tour in the sidebar's place as Settings is. A demonstration plays the app itself in a
sealed frame, so it can't reach your sessions, files or settings; why and how is in
[decision 1750](../decisions/1750-the-tour-plays-the-app-in-a-sealed-frame.md). The tracking issue is
[#1748](https://github.com/snuffish-labs/moonvane/issues/1748), and it says what the Tour does. TR1 lands alone, TR2 to
TR4 as one pull request, TR5 and TR6 as one, then TR7. TR8 to TR15 don't depend on each other and land side by side. TR16
is last.

- ✓ **TR1.** The decision, this plan and the boards `TR-*`
  ([#1749](https://github.com/snuffish-labs/moonvane/issues/1749)).

- ✓ **TR2.** The list of features, and the tests that keep it complete
  ([#1752](https://github.com/snuffish-labs/moonvane/issues/1752)).

- ✓ **TR3.** The Tour in the sidebar's place, with every feature listed, boards `TR-listed` and `TR-entry`
  ([#1753](https://github.com/snuffish-labs/moonvane/issues/1753)).

- ✓ **TR4.** Find in the Tour, and every feature in ⌘K, board `TR-find`
  ([#1754](https://github.com/snuffish-labs/moonvane/issues/1754)).

- ✓ **TR5.** Example data the app can load
  ([#1755](https://github.com/snuffish-labs/moonvane/issues/1755)).

- ✓ **TR6.** The example frame, sealed off from your work
  ([#1756](https://github.com/snuffish-labs/moonvane/issues/1756)).

- ✓ **TR7.** Play a demonstration, and the demonstrations of Needs you, board `TR-play`
  ([#1757](https://github.com/snuffish-labs/moonvane/issues/1757)).

- ✓ **TR8.** Demonstrations of starting a session and working in one
  ([#1758](https://github.com/snuffish-labs/moonvane/issues/1758)).

- ✓ **TR9.** Demonstrations of answers on the stage and reviewing Claude's changes
  ([#1759](https://github.com/snuffish-labs/moonvane/issues/1759)).

- ✓ **TR10.** Demonstrations of the sidebar, workspaces, plans and handoffs
  ([#1760](https://github.com/snuffish-labs/moonvane/issues/1760)).

- ✓ **TR11.** Demonstrations of the coordinator and cloud sessions, board `TR-coordinator`
  ([#1761](https://github.com/snuffish-labs/moonvane/issues/1761)).

- ✓ **TR12.** Demonstrations of pull requests
  ([#1762](https://github.com/snuffish-labs/moonvane/issues/1762)).

- ✓ **TR13.** Demonstrations of work items
  ([#1763](https://github.com/snuffish-labs/moonvane/issues/1763)).

- ✓ **TR14.** Demonstrations of finding things, Settings and your iPhone
  ([#1764](https://github.com/snuffish-labs/moonvane/issues/1764)).

- ✓ **TR15.** Mark what you haven't tried and what is new, board `TR-marks`
  ([#1765](https://github.com/snuffish-labs/moonvane/issues/1765)).

- ✓ **TR17.** A pointer plays the demonstrations, boards `TR-pointer` and `TR-paused`
  ([#1808](https://github.com/snuffish-labs/moonvane/issues/1808)).

- ✓ **TR16.** Every feature demonstrated or explained, and the guide
  ([#1766](https://github.com/snuffish-labs/moonvane/issues/1766)).

## CS · Consistency sweep

The same thing looks, reads and answers to the same key in every view. Snuffish picked the directions (D1 to D13 in the
tracking issue, [#1730](https://github.com/snuffish-labs/moonvane/issues/1730)) on 2026-12-25.

- ✓ **CS1.** Open sessions on your iPhone, and the panel's and phone's accessibility
  ([#1731](https://github.com/snuffish-labs/moonvane/issues/1731)).

- ✓ **CS2.** Keep the window's keys and Vim's hints away from an open sheet or menu
  ([#1732](https://github.com/snuffish-labs/moonvane/issues/1732)).

- ✓ **CS3.** The same guards and menus in ⌘K, the command line and a cloud session's row
  ([#1733](https://github.com/snuffish-labs/moonvane/issues/1733)).

- ✓ **CS4.** The `?` sheet by scope, and *Surface* for *Screen*
  ([#1739](https://github.com/snuffish-labs/moonvane/issues/1739)).

- ✓ **CS5.** Settings' keyboard, search and narrow window
  ([#1734](https://github.com/snuffish-labs/moonvane/issues/1734)).

- ✓ **CS6.** Files on home's message box, and fixes in the session, chat and handoff
  ([#1735](https://github.com/snuffish-labs/moonvane/issues/1735)).

- ✓ **CS7.** ⌘F and tabs in the coordinator, cloud sessions and the plan
  ([#1736](https://github.com/snuffish-labs/moonvane/issues/1736)).

- ✓ **CS8.** Needs you's keys, chips and empty states
  ([#1738](https://github.com/snuffish-labs/moonvane/issues/1738)).

- ✓ **CS9.** One keys bar and list group for every list, and DevOps' tabs and menus
  ([#1737](https://github.com/snuffish-labs/moonvane/issues/1737)).

- ✓ **CS10.** A summary beside a folded group of pull requests
  ([#1740](https://github.com/snuffish-labs/moonvane/issues/1740)).

- ✓ **CS11.** Bugs, focus and contrast in a pull request's review
  ([#1741](https://github.com/snuffish-labs/moonvane/issues/1741)).

- ✓ **CS12.** One review shell for a session, a cloud session and your own pull request
  ([#1742](https://github.com/snuffish-labs/moonvane/issues/1742)).

- ✓ **CS13.** History as a list and panel
  ([#1743](https://github.com/snuffish-labs/moonvane/issues/1743)).

- ✓ **CS14.** The last of vc's words, and docs that had drifted
  ([#1744](https://github.com/snuffish-labs/moonvane/issues/1744)).

- ✓ **CS15.** The guide's pictures, and the design docs against the picks
  ([#1745](https://github.com/snuffish-labs/moonvane/issues/1745)).

- ✓ **CS16.** What the other steps left: the rest of the rename, and keys the `?` sheet didn't name
  ([#1816](https://github.com/snuffish-labs/moonvane/issues/1816)).

## BV · Boundaries between views

Each view's code depends only on what is shared, so one can change without another. The files stay where they are:
Snuffish picked *Untangle and enforce* over new packages on 2026-12-26, after
[a trial](https://claude.ai/artifact/56vK3p1eALTWabZGpyeZKD). The tracking issue is
[#1846](https://github.com/snuffish-labs/moonvane/issues/1846). In order.

- ✓ **BV1.** A surface asks the app through a context
  ([#1847](https://github.com/snuffish-labs/moonvane/issues/1847)).

- ✓ **BV2.** Shared helpers get a shared home
  ([#1848](https://github.com/snuffish-labs/moonvane/issues/1848)).

- ✓ **BV3.** A boundary test and a decision record
  ([#1849](https://github.com/snuffish-labs/moonvane/issues/1849)).

## KB · Change any shortcut

Every shortcut that is one key for one thing can be changed in Settings › Keyboard, in the same tabs as the `?` sheet.
Snuffish asked for it on 2026-12-26 and picked *The key is the button* from
[three directions](https://claude.ai/artifact/SdocaUmMDK9NxoFrdfnxRq). The tracking issue, with what was found first,
is [#1986](https://github.com/snuffish-labs/moonvane/issues/1986). In order, landed in three groups: KB1–KB3, KB4–KB7 and KB8–KB10.

- ✓ **KB1.** One list of shortcuts, with an id, a place and a reason for each
  ([#1987](https://github.com/snuffish-labs/moonvane/issues/1987)).

- ✓ **KB2.** `keys.json` binds any shortcut, and one lookup reads it
  ([#1988](https://github.com/snuffish-labs/moonvane/issues/1988)).

- ✓ **KB3.** Everywhere and Space read the map, with the menu and the system-wide key
  ([#1989](https://github.com/snuffish-labs/moonvane/issues/1989)).

- **KB4.** Needs you and PRs read the map
  ([#1990](https://github.com/snuffish-labs/moonvane/issues/1990)).

- **KB5.** Session, Coordinator and Surface read the map
  ([#1991](https://github.com/snuffish-labs/moonvane/issues/1991)).

- **KB6.** Review reads the map
  ([#1992](https://github.com/snuffish-labs/moonvane/issues/1992)).

- **KB7.** DevOps reads the map
  ([#1993](https://github.com/snuffish-labs/moonvane/issues/1993)).

- **KB8.** Change a key in Settings › Keyboard
  ([#1994](https://github.com/snuffish-labs/moonvane/issues/1994)).

- **KB9.** The guide, its pictures and the Tour
  ([#1995](https://github.com/snuffish-labs/moonvane/issues/1995)).

- **KB10.** Test changed keys for real in the built app
  ([#1996](https://github.com/snuffish-labs/moonvane/issues/1996)).

## Docs

From [decision 0015](../decisions/0015-docs-structure-and-checks.md). A track beside the milestones, asked for by
Snuffish on 2026-12-16. Each item is one PR.

- ✓ D1. The docs index (`docs/README.md`), the style guide (`docs/style.md`), the glossary (`docs/glossary.md`), and
  the README and `architecture.md` intros brought in line with decision 0002.

- ✓ D2. A docs check in `npm run check`: every relative link and `#anchor` in Markdown resolves, and every
  `npm run <script>` named in Markdown exists. Markdown lint (markdownlint-cli2, pinned) with a config that matches
  the style guide.

- ✓ D3. Rule 9 in `AGENTS.md` says which page a change updates (IPC, settings, profile files, keys, visible behaviour),
  and the PR template asks for the page touched.

- ✓ D4a. `docs/reference/ipc.md`: every IPC channel with its bridge method, and a test that it names exactly the
  channels `src/preload.cts` uses.

- ✓ D4b. Reference out of `architecture.md`: `docs/reference/settings.md` and `profile.md`, leaving
  `architecture.md` to explain the processes.

- ✓ D5a. `docs/reference/keys.md`: the window's keys, and a test that it matches `shortcutGroups` in
  `src/renderer/keys.ts`.

- ✓ D5b. The settings page tested against `src/settings.ts`, and the profile page against the files `src/main.ts`
  names. (The IPC page is tested since D4a.)

- ✓ D6a. A getting-started tutorial (`docs/guide/getting-started.md`): from a fresh clone to a reviewed change.

- ✓ D6b. How-tos in `docs/guide/`: start a session, answer from Needs you, review Claude's changes.

- ✓ D6c. Pictures in the guide, made by a script from the build (as vc's `docs:screenshots` does), so they can be
  made again when a view changes.

- ✓ D7a. A decision index with each record's status (`docs/decisions/README.md`), and a docs check that a folder's
  README.md under `docs/` links every page beside it.

- ✓ D7b. vc's old plans in `packages/vc/docs/plans` kept as history (vc's end-to-end tests point to them), with a
  README that says they describe the retired standalone vc.

- ✓ D8. Prose lint in the docs check: em-dashes and the style guide's filler words fail it. Vale only if the list
  outgrows a few words.

- ✓ D9. A makeover of the docs, asked for by Snuffish on 2026-12-17 ([#495](https://github.com/snuffish-labs/moonvane/issues/495)).

  - ✓ D9a. The README as the front door: what Klådler does, requirements, get started, install and a docs map
    ([#496](https://github.com/snuffish-labs/moonvane/issues/496)).

  - ✓ D9b. `architecture.md` rewritten: an overview, a diagram with every process, a *Pieces* table of one-line rows
    and a section per area for the detail ([#497](https://github.com/snuffish-labs/moonvane/issues/497)).

  - ✓ D9c. How-tos for teammates' PRs, your own PR and finding things; drift in the guide fixed
    ([#498](https://github.com/snuffish-labs/moonvane/issues/498)).

  - ✓ D9d. Pictures from the build in every how-to: `npm run docs:screenshots` copies the PR, plan, handoff and
    History boards too ([#502](https://github.com/snuffish-labs/moonvane/issues/502)).

  - ✓ D9e. Diagrams for the flows the how-tos describe: a card's path, the review scopes, phases and handoffs, and the
    loop on your own pull request ([#503](https://github.com/snuffish-labs/moonvane/issues/503)).

  - ✓ D9f. A how-to for the keyboard, and `keys.md`'s intro cut to reference
    ([#504](https://github.com/snuffish-labs/moonvane/issues/504)).

  - ✓ D9g. How-tos for settings and for when something goes wrong; the glossary sorted and filled in
    ([#505](https://github.com/snuffish-labs/moonvane/issues/505)).

  - ✓ D9h. `development.md` tightened: a life-cycle diagram, one-line CI rows, no plan-step ids
    ([#506](https://github.com/snuffish-labs/moonvane/issues/506)).

  - ✓ D9i. vc's architecture and guide rewritten for life inside Klådler
    ([#507](https://github.com/snuffish-labs/moonvane/issues/507)).

  - ✓ D9j. Settings' Appearance and Needs you & alerts in the settings how-to, and vc's guide pictures shot again
    inside Klådler with alt text that says what each shows ([#513](https://github.com/snuffish-labs/moonvane/issues/513)).

## Ideas

Designed or discussed, not planned. Each stays out of the code until Snuffish moves it into a milestone.

- **Show me where**, after the Tour (TR): when a feature's button has taken you from the Tour to the real view, a ring
  points at the real control once. It was part of a direction Snuffish didn't pick, *Pointers on your own window*.

- **Klådler lays out vc's panes** (was M1 3b2 and 3b3): vc's session view tells Klådler its panes (id, title, key:
  screens, compare, Live, surfaces, decisions), and Klådler lays them out beside the chat in place of vc's own top bar
  and body layout. vc keeps its shell layout (rail, drawer, stage) until then.

- **Visual PR review**, drawn on page *D · Review a teammate's PR* of the [canvas](https://claude.ai/artifact/BhWfXCvq4WshRJYSHwC6FC):

  - 1–4: the journey in depth (first read, walking a file with Ask Claude, posting, after the author pushes).

  - 5 · the lenses: change map (5a), flow step by step (5b), contracts and who relies on them (5c), test overlay (5e),
    draw a picture of a selection (5f). (Chapters, 5d, moved into M3 slice 4.)

  - 6a see it running: screens before and after; 6b noise filter; 6c prove it with a failing test; 6d review
    coverage before you post; 6e checked against the work item; 6f who knows this code; 6g suggest a split into
    stacked PRs; 6h a summary that follows your scroll.

- **More ways in:** dropping a folder on the Dock icon, "New session in ▸", ⌥⌘N ✓ (CM2), the `kladler` command.
  (Setup checks, the sidebar and home drop targets, ⇧⌘O and Back to CLI moved into MM2, MM4 and H2.)

- **Dock and menu bar, the rest:** Dock icon states ✓ (waiting, done unseen, working, idle), the Dock menu with answer
  submenus. (⌥⌘J system-wide moved into M2 N3a.)

- **Layout:** breakpoints (inspector sheet below 1200, rail below 960). (The docked inspector moved into MM3; split
  view moved into M8 as workspaces.)

- **Update notice.** (About moved into MM6a.)

- **Audit of what an agent was allowed to do:** every approval, permission rule and mode change per session, kept
  with History.

- **Two machines:** whether settings and history sync between the Mac and Snuffish-PC, or stay per machine on purpose.

- **Approve also pushes:** whether approving a review in Klådler pushes and updates the PR (a Settings choice, off by
  default).

- **Tokens per folded turn of a coordinator**, such as "woken once, 2k tokens" ([#1333](https://github.com/snuffish-labs/moonvane/issues/1333)).

- **Files read in a coordinator's overview**, on each session's row. Main doesn't know how many there were ([#1333](https://github.com/snuffish-labs/moonvane/issues/1333)).

- **Removing a folder from a coordinator.** Today one that was added stays until the coordinator is archived.

- **Reopening a coordinator from History as one.** Today it comes back as an ordinary session.

- **Start a cloud session without the browser:** a scheduled task's start address, set up once for a repository, so
  Send starts the session itself. Decision 1546 allows it only where the link still works without it.

- **The cloud chat inside MoonVane,** once Anthropic documents a way to read a cloud session (decision 1546 turned
  the alpha stream down).

- **A coordinator's sessions in the cloud:** it proposes where each session runs and lands their branches, after
  [#1333](https://github.com/snuffish-labs/moonvane/issues/1333).

- **More for sessions in a worktree** ([decision 1601](../decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md)): start
  from the latest `main` in place of the folder's HEAD, run a plan's phases in a worktree, and one press that switches
  your folder to an archived session's branch.

## Open questions

- Packaging (picked 2026-12-15): an ad-hoc signed macOS `.app` and a Linux AppImage, no auto-update yet. A Developer ID and notarization can follow without redoing it. Until it lands, notifications stay off on the Mac and the Dock carries the state.
