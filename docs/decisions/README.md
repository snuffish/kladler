# Decisions

One record per engineering choice someone could reasonably question, numbered after the pull request that adds it (below
1529, in the order they were made). A record is never edited to say something else; a new one supersedes it and says
so. Design choices for views are logged at the end of the [design base](../design/README.md#decisions-log) instead. How
to write one is in the [style guide](../style.md#kinds-of-page).

| Record | Status | Date |
| --- | --- | --- |
| [0001. The development foundation: rules, checks and the life cycle of a change](0001-development-foundation.md) | Approved | 2026-12-15 |
| [0002. Klådler orchestrates every session; vc is a feature](0002-kladler-orchestrates.md) | Approved; per-session process clause superseded by 0030 | 2026-12-15 |
| [0003. The tech stack](0003-tech-stack.md) | Approved; its "no UI kit" part superseded by 0004, per-session process clause superseded by 0030 | 2026-12-15 |
| [0004. ui-sdk for the hard widgets](0004-ui-sdk-for-hard-widgets.md) | Approved | 2026-12-15 |
| [0005. Log files without a logging library](0005-own-log-files.md) | Accepted; its Linux path superseded by 0006 | 2026-12-15 |
| [0006. Klådler's own profile folder on Linux](0006-linux-profile-folder.md) | Accepted | 2026-12-15 |
| [0007. Features are packages in this repository, not runtime plugins](0007-features-are-packages.md) | Accepted; its timing for the app-area contract superseded by 0027, per-session process clause superseded by 0030, point 1 for view code superseded by 1873 | 2026-12-15 |
| [0008. Klådler serves vc's page, and how the Live pane trusts it](0008-page-from-kladler.md) | Accepted | 2026-12-15 |
| [0009. The review diff compares git trees, snapshotted with a spare index](0009-diff-snapshots.md) | Accepted | 2026-12-16 |
| [0010. Syntax colours in the review without a highlighter library](0010-own-syntax-colours.md) | Replaced by 0024 | 2026-12-16 |
| [0011. "Remember for this folder" holds to a fingerprint of what the folder can run](0011-remembered-trust.md) | Accepted | 2026-12-16 |
| [0012. Claude's first read of a teammate's PR runs in Klådler's own clone](0012-pr-clones.md) | Accepted | 2026-12-16 |
| [0013. The canvas wins on look; every UI PR shows mockup and build side by side](0013-build-what-the-board-shows.md) | Accepted | 2026-12-16 |
| [0014. Feedback goes to a local folder and a GitHub issue](0014-feedback-goes-to-a-folder-and-an-issue.md) | Accepted | 2026-12-16 |
| [0015. Docs follow Diátaxis, live in the repository, and are checked in CI](0015-docs-structure-and-checks.md) | Accepted | 2026-12-16 |
| [0016. Vim-style keys: a normal mode, a Space leader, hints and a command line](0016-vim-style-keys.md) | Accepted | 2026-12-16 |
| [0017. Handoffs start a fresh session, written by a read-only fork and kept git-ignored in the repo](0017-handoffs-between-phases.md) | Accepted | 2026-12-16 |
| [0018. Search boxes match fuzzily, by runs and word starts](0018-fuzzy-search.md) | Accepted | 2026-12-16 |
| [0019. History leaves out the sessions other tools run for themselves](0019-tool-sessions-left-out.md) | Accepted | 2026-12-16 |
| [0020. Screens get no web permissions and open links only on a press](0020-screens-get-no-web-permissions.md) | Accepted | 2026-12-16 |
| [0021. Performance budgets fail the build; trends only report](0021-performance-budgets.md) | Accepted | 2026-12-16 |
| [0022. The Vim keys are rebound in a keys.json in the profile, checked against every key that is already held](0022-key-map-file.md) | Accepted; extended by 1997, which replaces its point 3 | 2026-12-16 |
| [0023. Fixes on your own PR run in Klådler's clone on the PR's branch, and only Push sends them](0023-fixes-on-your-own-pr.md) | Accepted | 2026-12-17 |
| [0024. Code is coloured by Shiki and shown in one code view](0024-shiki-code-view.md) | Accepted | 2026-12-17 |
| [0025. Files open in Antigravity through its link, only inside a folder Klådler knows](0025-open-files-in-antigravity.md) | Accepted | 2026-12-17 |
| [0026. The sidebar's rows are workspaces: a split tree of panes with tabs, owned by main and kept by place](0026-workspaces.md) | Accepted | 2026-12-17 |
| [0027. Azure DevOps's main-side code is one class in its package; core takes the JSON-file and git-diff helpers](0027-azure-devops-class-and-core-helpers.md) | Accepted | 2026-12-17 |
| [0028. The pane keys follow Vim's window keys, except where a session can be in only one place](0028-pane-keys.md) | Accepted | 2026-12-17 |
| [0029. Right-click menus: the OS's own for text, links and images, a Mocka menu for app things](0029-right-click-menus.md) | Accepted | 2026-12-17 |
| [0030. Multiplex sessions in one shared utilityProcess](0030-shared-session-host.md) | Accepted | 2026-12-18 |
| [0031. Deepen the session host seam and isolate shared-pool termination](0031-session-host-seam-and-pool-termination.md) | Accepted | 2026-12-18 |
| [0032. Code is coloured in a Web Worker with a token cache and hunk-first diffs](0032-shiki-worker.md) | Accepted | 2026-12-18 |
| [0033. Replace Visual Companion with native AG-UI + DSL surfaces](0033-agui-dsl-surfaces.md) | Accepted | 2026-12-19 |
| [0034. A file Claude names by its absolute path opens wherever it is](0034-claude-opens-absolute-paths.md) | Accepted | 2026-12-21 |
| [0035. Finish review replaces Post and the votes in a pull request's header](0035-finish-review.md) | Accepted | 2026-12-21 |
| [0036. CI measures test coverage and fails under a floor per suite](0036-test-coverage-floors.md) | Accepted | 2026-12-21 |
| [0037. Generated files fold out of a review and leave its viewed count](0037-generated-files.md) | Accepted | 2026-12-21 |
| [0038. Klådler is renamed MoonVane](0038-rename-to-moonvane.md) | Accepted; its Spark icon clause superseded by 0039 | 2026-12-21 |
| [0039. Crescent Vane icon and Moonlit Orbit working spinner](0039-crescent-vane-and-moonlit-orbit.md) | Accepted | 2026-12-21 |
| [0040. Review motions start with a bracket, so chapters move with a double one](0040-review-motions.md) | Accepted | 2026-12-21 |
| [0041. Shiki colours every line in full, and leaves only very long lines plain](0041-shiki-no-time-limit.md) | Accepted | 2026-12-21 |
| [0042. Surfaces draw Mermaid flowcharts with our own small parser and layout](0042-own-flowchart.md) | Accepted | 2026-12-21 |
| [0043. The pages every PR edits are shaped so parallel PRs merge cleanly](0043-merge-friendly-docs.md) | Accepted; its way of numbering records superseded by 1529 | 2026-12-21 |
| [0044. A past decision is copied as a record, not written to the repository](0044-copy-decision-records.md) | Accepted | 2026-12-21 |
| [0045. Surfaces show live data from a fixed list of feeds](0045-surface-feeds.md) | Accepted | 2026-12-21 |
| [0046. The chat has two sides, yours and Claude's](0046-chat-in-two-sides.md) | Accepted | 2026-12-21 |
| [0047. A project's surface macros expand before a surface is checked](0047-surface-macros.md) | Accepted | 2026-12-21 |
| [0048. Subagents share a surface through sections they own](0048-shared-surfaces.md) | Accepted | 2026-12-22 |
| [0049. A definition is found by searching the PR's clone, not by a language server](0049-search-the-clone-for-definitions.md) | Accepted | 2026-12-21 |
| [0050. A teammate's pull request review is a read-only session](0050-review-is-a-read-only-session.md) | Accepted | 2026-12-21 |
| [0051. Claude shows an answer on the stage when it can be shown](0051-show-answers-by-default.md) | Accepted | 2026-12-22 |
| [0052. A read-only session can suggest a comment](0052-a-review-can-suggest-a-comment.md) | Accepted | 2026-12-22 |
| [0053. The Overview explains a pull request in steps, not with a picture](0053-walkthrough-instead-of-a-picture.md) | Accepted | 2026-12-22 |
| [0054. Your own pull request is one session](0054-your-own-pull-request-is-one-session.md) | Accepted | 2026-12-22 |
| [0055. Back to CLI archives the session here](0055-back-to-cli-archives-the-session.md) | Accepted | 2026-12-22 |
| [0056. The app's code is split by process, then by domain](0056-src-by-process.md) | Accepted; its long-term direction for view code superseded by 1873 | 2026-12-22 |
| [0057. Surfaces are drawn as tiles](0057-surfaces-in-tiles.md) | Accepted | 2026-12-22 |
| [0058. One screen starts a session](0058-one-new-session-screen.md) | Accepted | 2026-12-22 |
| [0060. Pull requests are ordered by what's next](0060-pull-requests-by-whats-next.md) | Accepted | 2026-12-22 |
| [0059. DevOps sends only from a sheet you approve](0059-devops-sends-only-from-a-sheet.md) | Accepted | 2026-12-22 |
| [0061. A merge from MoonVane is asked first and sent once](0061-merge-from-the-list.md) | Accepted | 2026-12-22 |
| [0062. A session opens in normal mode, not in its message box](0062-sessions-open-in-normal-mode.md) | Accepted | 2026-12-22 |
| [0063. A session marks itself done when Claude says so and MoonVane agrees](0063-a-session-marks-itself-done.md) | Accepted | 2026-12-23 |
| [0065. Panels are resized with one divider, and keep one size per kind](0065-panels-you-can-resize.md) | Accepted | 2026-12-23 |
| [0064. A question in the chat is found by a plain rule](0064-chat-questions-by-a-plain-rule.md) | Accepted | 2026-12-23 |
| [0066. You have looked at a session when the focused window showed it](0066-looked-at-a-session.md) | Accepted | 2026-12-23 |
| [0067. Closing the window quits, and asks when a session is busy](0067-closing-the-window-quits.md) | Superseded by [0070](0070-closing-leaves-the-menu-bar.md) | 2026-12-23 |
| [0068. Sessions are told apart, not told: a merge forecast on their rows](0068-forecast-merges-between-sessions.md) | Accepted | 2026-12-23 |
| [0069. A plan written in MoonVane is a file of its own in `docs/plans/`, out of git](0069-where-written-plans-are-kept.md) | Accepted | 2026-12-23 |
| [0070. Closing the window leaves MoonVane in the menu bar](0070-closing-leaves-the-menu-bar.md) | Accepted | 2026-12-23 |
| [0071. A coordinator is a session without file tools](0071-a-coordinator-is-a-session-without-file-tools.md) | Accepted | 2026-12-23 |
| [0074. Code has thirteen roles, and variables stay plain](0074-thirteen-code-roles.md) | Accepted | 2026-12-23 |
| [0075. A review's code is a read-only text field, not an editor engine](0075-a-read-only-field-for-code.md) | Accepted | 2026-12-23 |
| [0076. Review leaves out what came in from main](0076-review-leaves-out-main.md) | Accepted | 2026-12-23 |
| [0072. A coordinator's sessions work in worktrees in the profile, which inherit their repository's trust](0072-worktrees-for-a-coordinators-sessions.md) | Accepted | 2026-12-23 |
| [0079. Split is one field that opens one side at a time](0079-split-opens-one-side.md) | Accepted | 2026-12-23 |
| [0080. The plan strip says where you are, and the Plan pane lists the phases](0080-the-strip-says-where-the-pane-lists.md) | Accepted | 2026-12-23 |
| [0084. The order to land a coordinator's sessions in comes from git, and a push doesn't hold their done mark](0084-the-order-to-land-in-comes-from-git.md) | Accepted | 2026-12-24 |
| [0083. What a session learned is kept as a note, which orders nothing](0083-what-a-session-learned-is-a-note.md) | Accepted | 2026-12-24 |
| [0091. An archived session's worktree goes when nothing in it would be lost, and comes back with the session](0091-an-archived-sessions-worktree-goes.md) | Accepted | 2026-12-24 |
| [0086. A coordinator hears of a conflict, asks you which gives way, and your answer is a word](0086-a-coordinator-asks-and-your-answer-is-a-word.md) | Accepted | 2026-12-24 |
| [0089. After a quit the coordinator hears what was cut off, and only your rule sends it on](0089-a-cut-session-goes-on-only-under-your-rule.md) | Accepted | 2026-12-24 |
| [0088. MoonVane pushes a coordinator's sessions and opens their pull requests on your press, and on nothing else](0088-moonvane-pushes-on-your-press.md) | Accepted | 2026-12-24 |
| [0073. MoonVane can say something to a session, and the chat shows who spoke](0073-moonvane-can-say-something-to-a-session.md) | Accepted | 2026-12-23 |
| [0077. MoonVane wakes a coordinator with facts, and an approval's command isn't one](0077-moonvane-wakes-a-coordinator-with-facts.md) | Accepted | 2026-12-23 |
| [0078. A coordinator acts without you only under a word of yours](0078-a-coordinator-acts-only-under-your-word.md) | Accepted | 2026-12-23 |
| [0087. A coordinator's limits are held in code, and only you change them](0087-a-coordinators-limits-are-held-in-code.md) | Accepted | 2026-12-24 |
| [0092. Standing rules are the user's alone to write](0092-standing-rules-are-yours-alone.md) | Accepted | 2026-12-24 |
| [0090. A coordinator's session asks you before it pushes, merges or sends, whatever its mode](0090-a-coordinators-session-asks-before-it-sends.md) | Accepted | 2026-12-24 |
| [0093. A coordinator can work in several repositories, and what belongs to one stays apart from the other's](0093-a-coordinator-works-in-several-repositories.md) | Accepted | 2026-12-24 |
| [0081. The sidebar's rail is a choice at any window width](0081-the-rail-at-any-width.md) | Accepted | 2026-12-24 |
| [0082. A pull request's chapters stand beside its file tree, not in a view of their own](0082-chapters-stand-beside-the-tree.md) | Accepted | 2026-12-24 |
| [0085. The window sorts the workspaces, main keeps your order, and rows hold still while you reach for one](0085-the-order-of-workspaces.md) | Accepted | 2026-12-24 |
| [0094. A drawing is a checked part of SVG that MoonVane draws itself](0094-drawings-are-checked-svg.md) | Accepted | 2026-12-24 |
| [0095. A drawing with code runs sealed off, behind a setting](0095-drawings-with-code-run-sealed.md) | Accepted | 2026-12-24 |
| [1529. A decision record takes its pull request's number](1529-records-take-the-pull-requests-number.md) | Accepted | 2026-12-24 |
| [1546. A cloud session is a row that takes its state from GitHub, and its chat stays on claude.ai](1546-cloud-sessions-show-their-state-from-github.md) | Accepted | 2026-12-24 |
| [1539. Vitest runs every suite, and Playwright drives the browser](1539-vitest-runs-every-suite.md) | Accepted | 2026-12-24 |
| [1572. A big feature lands in a few combined pull requests](1572-big-features-land-in-a-few-prs.md) | Accepted | 2026-12-24 |
| [1611. Snuffish picks each design from three directions](1611-snuffish-picks-from-three-directions.md) | Accepted | 2026-12-24 |
| [1601. A session can start in a worktree of its own, when you say so](1601-a-session-can-start-in-a-worktree-of-its-own.md) | Accepted | 2026-12-24 |
| [1614. Any user picks the design, not only Snuffish](1614-any-user-picks-the-design.md) | Accepted | 2026-12-24 |
| [1651. The phone page comes from MoonVane itself, over Tailscale](1651-the-phone-page-comes-from-moonvane-over-tailscale.md) | Accepted | 2026-12-24 |
| [1639. A cloud session on Azure DevOps clones it itself, and reports in its commits](1639-a-cloud-session-on-azure-devops-reports-in-its-commits.md) | Accepted | 2026-12-24 |
| [1666. The main window changes the settings, and only its own page can](1666-the-main-window-changes-the-settings.md) | Accepted | 2026-12-24 |
| [1710. The picked pull request stands beside the list](1710-the-picked-pull-request-stands-beside-the-list.md) | Accepted | 2026-12-25 |
| [1709. One click reads an item beside its list, a double-click opens it](1709-one-click-reads-an-item-a-double-click-opens-it.md) | Accepted | 2026-12-25 |
| [1747. A new mode and model pick counts for a coordinator that exists](1747-a-new-pick-counts-for-a-coordinator-that-exists.md) | Accepted | 2026-12-25 |
| [1750. The Tour plays the app itself in a sealed frame](1750-the-tour-plays-the-app-in-a-sealed-frame.md) | Accepted | 2026-12-25 |
| [1792. The workspaces get the sidebar's room, and what you open now and then is in a menu](1792-the-workspaces-get-the-sidebar.md) | Accepted | 2026-12-26 |
| [1791. A coordinator gets how its sessions stand with every message](1791-a-coordinator-gets-how-its-sessions-stand.md) | Accepted | 2026-12-26 |
| [1813. A pointer plays each demonstration](1813-a-pointer-plays-each-demonstration.md) | Accepted | 2026-12-26 |
| [1815. A pull request's Overview is laid out as a work item's page](1815-the-overview-is-laid-out-as-a-work-items-page.md) | Accepted | 2026-12-26 |
| [1804. Take back asks what happens to a turn that is running](1804-take-back-asks-about-a-running-turn.md) | Accepted | 2026-12-26 |
| [1814. A finished session is done again by itself, and your word opens one you marked done](1814-a-session-is-done-again-and-your-word-opens-one.md) | Accepted | 2026-12-26 |
| [1817. Landing commits what a session left, and a folder that is gone is made again on your press](1817-landing-commits-and-a-gone-folder-comes-back.md) | Accepted | 2026-12-26 |
| [1852. Top-level lists have underlined tabs, as a review has](1852-top-level-lists-have-underlined-tabs.md) | Accepted | 2026-12-26 |
| [1873. View code stays in the renderer, behind boundaries a test checks](1873-views-stay-behind-boundaries.md) | Accepted | 2026-12-26 |
| [1997. Any shortcut that is one key for one thing can be changed, by its id, in keys.json](1997-any-shortcut-can-change.md) | Accepted | 2026-12-26 |
| [1975. Nothing in a drawing with code is copied](1975-nothing-in-a-drawing-is-copied.md) | Accepted | 2026-12-26 |
| [2008. A question asked in a session's Review is a turn in its chat](2008-a-question-in-review-is-a-turn-in-the-sessions-chat.md) | Accepted | 2026-12-26 |
| [2009. Quitting asks while sessions are busy, and can wait for them](2009-quitting-asks-and-can-wait.md) | Accepted | 2026-12-26 |
| [1979. A drawing with code keeps its pictures in its own process](1979-a-drawing-keeps-its-pictures-in-its-own-process.md) | Accepted | 2026-12-26 |
| [1983. Off stops every drawing with code](1983-off-stops-every-drawing-with-code.md) | Accepted | 2026-12-26 |
| [1984. A drawing with code makes no sound, and says where it tried to go](1984-a-drawing-makes-no-sound-and-stays.md) | Accepted | 2026-12-26 |

## Adding a record

Open the draft pull request first and give the record its number, in four digits. Copy the shape of the latest record
(Status, Date, then Context, Decision and Consequences), add a row here, and link the record from the pages it changes.
A pull request adds one record at most: a second decision goes in its own. A
[combined pull request](1572-big-features-land-in-a-few-prs.md) keeps the records of those it combines, under the numbers
they have. `npm run lint:docs` fails if a record
is missing from this table, if two records share a number, or if a record is listed twice. Why the number isn't the
next free one is in [1529](1529-records-take-the-pull-requests-number.md).
