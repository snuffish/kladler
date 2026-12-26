// How the Tour notices that you used a feature (plan TR15), by the feature's id: the keys that do it and the controls you
// press for it. Apart from the features, so noticing loads none of their texts. A feature's commands and settings aren't
// here: those are its claims. Main notices ⌥⌘J, which the system gives to it alone. `tests/renderer/tour/uses.test.ts` names every feature that nothing here can notice.

/**
 * One way to use a feature. `press`: keys as a demonstration writes them, one after another, that the app acted on.
 * `click`: a control with this name, also with a count after it; one that starts with it when it ends with "…"; any
 * control when it is empty. `drop` and `rightClick`: the mouse on something. `alone`: not while you write in a field,
 * whose own key it is there. `in`: only while this is in sight for a key, only on something in this for the mouse. `at`: the focus is
 * in this. `typed`: the field that has the focus starts with it. `menu`: the application menu takes the key. `opens`:
 * not a single click, which only picks a row there; ↵ and a double-click open it.
 */
export type Use =
  | { press: string; in?: string; at?: string; typed?: string; menu?: true; alone?: true }
  | { click: string; in?: string; opens?: true }
  | { drop: string }
  | { rightClick: true };

const press = (keys: string, where: Omit<Extract<Use, { press: string }>, "press"> = {}): Use[] =>
  keys.split(" · ").map((one) => ({ press: one, ...where }));
const click = (names: string, where?: string): Use[] =>
  names.split(" · ").map((one) => ({ click: one, ...(where !== undefined && { in: where }) }));
const drop = (where: string): Use => ({ drop: where });
/** Any control in `where`. */
const inside = (where: string): Use => ({ click: "", in: where });

/** A row in `where`, once it is opened. */
const opened = (where: string): Use => ({ click: "", in: where, opens: true });

const SIDEBAR = ".kd-sidebar";
/** The menu at the sidebar's foot. */
const MORE = '.kd-ctx[aria-label="More"]';
const HOME = ".kd-home";
const SESSION = ".kd-session-view";
const COMPOSER = ".kd-composer";
const STAGE = ".kd-session-stage-pane";
const CHAT = ".kd-chat";
const NEEDS = ".kd-needs";
/** Review of a session, not of a pull request or a cloud session's branch. */
const REVIEW = '.kd-review:not(.kd-pull-review, .kd-yours, [aria-label="Review the branch"])';
const COORDINATOR = '.kd-works-in[aria-label="Works in"]';
/** What a coordinator asks over its message box, but for its proposals. */
const ITS_QUESTION = `.kd-window-session:has(${COORDINATOR}) .kd-band:not(:has(.kd-proposal-actions))`;
const CLOUD = '.kd-window-session:has([aria-label="Runs on"])';
const PULLS = ".kd-pulls";
const PULL = ".kd-pull-review";
const YOURS = ".kd-yours";
const WORK = ".kd-work, .kd-item";
const SPRINT = ".kd-sprint";
const ITEM = ".kd-item";
const THREADS = ".kd-work .kd-thread-row";
const SEARCH = ".kd-search";
const HISTORY = ".kd-history";
const PANES = ".kd-workspace-panes";
const PALETTE = ".kd-palette";

export const USES: Record<string, readonly Use[]> = {
  "new-session": [...press("⌘N · ⇧⌘N · {leader} S"), ...click("New session", SIDEBAR)],
  "pick-a-folder": [...press("⌘O", { in: HOME }), inside('.kd-home-folders[aria-label="Folder"]')],
  "resume-a-cli-session": [...press("⇧⌘O", { in: HOME }), ...click("Resume a CLI session")],
  "start-in-the-same-folder": [...press("⌥⌘N"), ...click("New session in this folder")],
  "new-worktree": [...press("⌘T", { in: HOME }), ...click("New worktree")],
  "always-a-new-worktree": [...click("Always start in a new worktree")],
  "start-from-a-work-item": [
    ...press("S", { in: WORK }),
    ...click("Start a session", WORK),
    ...press("⌘↵", { at: PALETTE, typed: "#" }),
  ],
  "fix-a-failed-build": [
    ...click("Fix in a session", NEEDS),
    ...click("Fix in a session", WORK),
    ...press("⌘↵", { in: `${NEEDS} .kd-build-log` }),
  ],
  "continue-the-last-session": [...click("Continue…", HOME)],
  "review-before-you-start": [...click("Review…", HOME)],
  starters: [inside(".kd-starters")],
  "drop-a-folder": [drop(".kd-folder-drop[data-folder-over], .kd-sidebar-empty")],
  "trust-a-folder": [...click("Trust and load"), ...press("⌘↵", { in: ".kd-trust-list" })],
  "setup-checks": [inside(".kd-setup")],
  receipt: [inside(".kd-steps-toggle, .kd-receipt")],
  "message-box": [
    ...press("⌘L", { in: SESSION }),
    ...press("{leader} M", { in: COMPOSER }),
    ...press("↵", { at: COMPOSER, in: SESSION }),
    ...click("Send", COMPOSER),
  ],
  "slash-commands": [
    inside(`${COMPOSER} [aria-label="Slash commands"]`),
    ...press("⇥ · ↵", { at: COMPOSER, typed: "/" }),
  ],
  "shell-command": [...press("↵", { at: COMPOSER, typed: "!" })],
  "attach-files": [...click("Attach files"), drop(COMPOSER)],
  "draw-on-an-image": [...press("⌘↵ · ⌘Z", { in: ".kd-image-draw" }), inside(".kd-image-draw, .kd-image-draw *")],
  "queue-a-message": [inside(".kd-queued")],
  "stop-claude": [...press("⌘.", { in: SESSION }), ...click("Stop", CHAT)],
  rewind: [...click("Rewind to here")],
  "note-on-text": [...press("Q", { in: SESSION }), inside(".kd-noting, .kd-noting-over")],
  "folded-turns": [inside(".kd-fold"), ...click("Jump to latest")],
  "waiting-band": [inside(".kd-band"), ...press("⌘↵", { in: ".kd-band", alone: true })],
  "model-effort-mode": [inside(".kd-session-menu-choices")],
  "compact-context": [...click("Compact context")],
  "quit-while-busy": click("Quit now · Quit when…"),
  "rename-done-archive": [
    ...press("⌘R · ⌘D · ⌘⌫", { in: SESSION }),
    ...click("Rename · Mark done · Mark as done · Archive"),
  ],
  "back-to-cli": [...press("⇧⌘E", { in: SESSION }), ...click("Back to CLI")],
  "context-meter": [...click("Model, effort and mode"), inside(".kd-context")],
  subagents: [
    ...press("⇧⌘A", { in: SESSION }),
    ...press("{leader} A", { in: SESSION }),
    inside(".kd-asked, .kd-agents"),
  ],
  "a-turn-that-broke": [...press("R", { in: ".kd-turn-state" }), ...click("Start again", CHAT)],
  "code-blocks": [...press("W · ↵", { at: ".kd-code-block" }), inside(".kd-code-head")],
  surfaces: [inside(".kd-stage-strip, .kd-inline-surfaces")],
  "pick-an-option": [
    ...press("1–9 · ⇧R · ⌘↵", { in: ".kd-surf-options" }),
    inside(".kd-surf-option-pick, .kd-surf-accept"),
  ],
  "mix-and-score": [inside(".kd-surf-mix-bar, .kd-surf-mix-pick, .kd-surf-matrix, .kd-surf-score")],
  "open-questions": [inside(".kd-surf-questions")],
  "comment-on-a-surface": [...click("Comment", ".kd-surf-top, .kd-surf-header")],
  "tables-charts-code": [inside(".kd-surf-table-wrap, .kd-surf-chart, .kd-surf-code")],
  drawings: [inside(".kd-surf-drawing, .kd-surf-frame, .kd-surf-flow")],
  "live-feeds": [...click("Refresh", STAGE)],
  "earlier-version": [inside(".kd-surf-rev-switch")],
  "pin-a-surface": [...click("Pin · Unpin", STAGE)],
  "show-or-hide-the-stage": [...click("Hide stage · Show stage")],
  "save-as-template": [...click("Save as template")],
  "copy-the-reply": [...click("Copy DSL")],
  "maximize-the-stage": [...press("{leader} W F", { in: STAGE }), ...click("Maximize · Restore", STAGE)],
  "the-queue": [...press("⌘0 · {leader} N"), ...click("Needs you", SIDEBAR), inside(".kd-titlebar-waiting")],
  "filter-what-waits": [...press("/", { in: NEEDS }), inside(".kd-needs-chips")],
  "answer-with-keys": [...press("J · K · 1–9 · ⇧R · ⌘↵ · S", { in: NEEDS })],
  "undo-an-answer": [...press("U", { in: NEEDS }), ...click("Undo", NEEDS)],
  "next-card": [...press("⌘J · {leader} J")],
  "asked-in-the-chat": [
    ...press("↵", { in: ".kd-needs-open.kd-needs-asked" }),
    inside(".kd-needs-asked .kd-needs-actions"),
  ],
  mentions: [...press("X", { in: NEEDS }), inside(".kd-needs-said-to-you")],
  "failed-builds": [
    ...press("O · ⌘↵", { in: `${NEEDS} .kd-build-log` }),
    ...click("Open the log · Fix in a session", NEEDS),
  ],
  "a-push-to-your-review": [
    ...press("↵", { in: '[aria-label="Your reviews"] .kd-needs-open' }),
    inside('[aria-label="Your reviews"] .kd-needs-actions'),
  ],
  "comments-on-your-pull-requests": [
    ...press("↵", { in: '[aria-label="Your pull requests"] .kd-needs-open' }),
    inside('[aria-label="Your pull requests"] .kd-needs-actions'),
  ],
  "a-cloud-session-asks": [
    ...press("↵", { in: ".kd-needs-open .kd-needs-cloud-from" }),
    ...click("Cloud", ".kd-needs-chips"),
  ],
  "a-coordinators-proposal": [...press("E", { in: NEEDS }), inside(`${NEEDS} .kd-proposal-actions`)],
  "decided-without-you": [
    ...press("↵", { in: `${NEEDS}:not(:has(.kd-needs-open)) [aria-label="Quiet, not counted"]` }),
    inside('[aria-label="Quiet, not counted"]'),
  ],
  "hand-off-or-compact": [...click("Compact · Hand off", NEEDS)],
  earlier: [inside('[aria-label="Earlier"]')],
  review: [
    ...press("⇧⌘R", { in: SESSION }),
    ...press("⇧⌘R", { in: REVIEW }),
    ...press("{leader} R", { in: SESSION }),
    ...press("{leader} R", { in: REVIEW }),
    ...click("Review", ".kd-titlebar"),
    ...click("Review this turn"),
  ],
  scopes: [inside(".kd-review-scopes")],
  "diff-since-i-looked": [...press("D", { at: SIDEBAR }), ...click("Diff since I looked")],
  "file-tree": [
    ...press("⌘P", { in: REVIEW }),
    inside(`${REVIEW} .kd-review-files`),
    ...press("↑ · ↓ · ← · → · ⇱ · ⇲", { at: `${REVIEW} .kd-review-files` }),
  ],
  "mark-viewed": [...press("V", { in: REVIEW }), inside(`${REVIEW} .kd-review-viewed`)],
  "split-and-wrap": [...press("W", { in: REVIEW }), ...click("Unified · Split · Wrap · Unwrap", REVIEW)],
  "cursor-in-the-code": [
    ...press("↑ · ↓ · ← · → · ⇧↑ · ⇧↓ · ⇧← · ⇧→", { at: `${REVIEW} .kd-review-file`, menu: true }),
  ],
  "comment-on-code": [...press("C", { in: REVIEW }), ...click("Comment", REVIEW)],
  "suggest-a-change": [...press("⌘G", { at: REVIEW }), ...click("Suggestion", REVIEW)],
  "show-the-newest": [...press("R", { in: REVIEW }), ...click("Show the newest", REVIEW)],
  "revert-a-hunk": [...click("Revert · Bring back · Remove", REVIEW)],
  "open-in-editor": [...click("Open in…", REVIEW), ...click("Open in… · Copy path · Reveal…", ".kd-ctx")],
  "overview-ruler": [inside(".kd-ruler, .kd-ruler *")],
  "changed-images": [inside(".kd-image-diff")],
  "generated-files": [...click("Generated", REVIEW)],
  "approve-or-request-changes": [
    ...press("⌘↵ · ⇧⌘↵", { in: REVIEW, alone: true }),
    ...click("Approve · Request changes", REVIEW),
  ],
  workspaces: [...press("⌘1–9 · {leader} 1–9", { in: ".kd-workspace" }), inside(".kd-workspace")],
  panes: [drop(PANES)],
  "pane-keys": [
    ...press(
      "{leader} W H · {leader} W J · {leader} W K · {leader} W L · {leader} W ⇧H · {leader} W ⇧J · {leader} W ⇧K · {leader} W ⇧L · {leader} W V · {leader} W S · {leader} W X · {leader} W =",
      { in: PANES },
    ),
    ...press("{leader} W M H · {leader} W M J · {leader} W M K · {leader} W M L · {leader} H · {leader} L", {
      in: PANES,
    }),
  ],
  "place-a-session": [...press("V · S · T", { at: SIDEBAR }), ...click("Beside… · Below… · As a tab…", ".kd-ctx")],
  "maximize-a-pane": [...press("{leader} W Z", { in: PANES }), ...click("Maximize · Restore", ".kd-workspace-tabs")],
  "fold-the-sidebar": [...press("⇧⌘B · {leader} B"), ...click("Fold sidebar · Unfold sidebar", MORE)],
  resize: [inside('[role="separator"]'), ...press("← · →", { at: '[role="separator"]' })],
  "sort-workspaces": [...click("Sort workspaces")],
  "pin-a-workspace": [...click("Pin workspace · Unpin workspace")],
  "step-into-a-workspace": [...press("L · H", { at: SIDEBAR }), inside(".kd-workspace-member")],
  "merge-forecast": [...click("Would conflict with…")],
  "right-click-menus": [{ rightClick: true }],
  "run-as-phases": [...click("Run as phases"), inside(".kd-run-phase"), ...press("P", { in: ".kd-home-way" })],
  "new-plan": [...press("⌘↵ · ⌥↵ · ⌘S · ⌥↑ · ⌥↓", { in: '[aria-label="New plan"]' }), ...click("New plan")],
  "plan-strip": [inside('.kd-plan-strip[aria-label="Plan"]'), inside(".kd-plan-pane")],
  "phase-done": [inside(".kd-phase-done")],
  "hand-off": [
    ...press("⇧⌘H", { in: SESSION }),
    ...press("⌘S · ⌘↵", { in: '[aria-label="Hand off"]' }),
    ...click("Hand off", SESSION),
    ...click("Hand off", ".kd-session-menu"),
  ],
  "ask-an-earlier-phase": [...click("Ask phase…"), inside(".kd-phase-ask")],
  "start-again-from-a-handoff": [...click("Start again from this handoff")],
  "kept-worktrees": [...click("Worktrees kept", HISTORY)],
  "plans-in-history": [...click("Plans", HISTORY)],
  coordinate: [...click("Coordinate…")],
  "its-proposal": [
    ...press("E · ⌘↵", { in: `${CHAT} .kd-proposal-actions, .kd-band .kd-proposal-actions` }),
    inside(".kd-proposal-actions"),
  ],
  "its-sessions": [inside(".kd-workspace-led")],
  "its-overview": [inside(".kd-coordinator-overview")],
  wakes: [inside(".kd-wake")],
  "take-back": [...press("U", { in: COORDINATOR }), ...click("Take back")],
  rules: [...press("A", { in: '[aria-label="Rules"]' }), ...click("Rules", SESSION)],
  "reply-to-a-session": [
    ...press("⇧R", { in: COORDINATOR }),
    ...click("Reply to #…"),
    ...click("Reply", ".kd-under-actions"),
  ],
  "coordinator-notes": [...press("N · E", { in: '[aria-label="Notes"]' }), ...click("Notes", SESSION)],
  landing: [...press("J · K", { in: '[aria-label="Landing"]' }), ...click("Landing", SESSION)],
  "push-in-this-order": [...press("⌘↵", { in: '[aria-label="Landing"]' }), ...click("Push", '[aria-label="Landing"]')],
  "several-repositories": [...press("⇧A", { in: COORDINATOR }), ...click("Add a folder", COORDINATOR)],
  "its-own-questions": [...press("1–9 · ⌘↵", { in: ITS_QUESTION }), inside(ITS_QUESTION)],
  "start-it-again": [...press("R", { in: COORDINATOR })],
  "queue-and-limits": [...press("⇧L", { in: COORDINATOR }), ...click("Raise")],
  "run-in-cloud": [...click("Run in cloud…")],
  "cloud-rows": [inside(".kd-workspace-cloud")],
  "the-open-cloud-session": [inside(".kd-workspace-cloud"), inside(CLOUD)],
  "review-a-cloud-branch": [
    ...press("⇧⌘R", { in: CLOUD }),
    ...click("Review", CLOUD),
    inside('[aria-label="Review the branch"]'),
  ],
  "bring-home": [...click("Bring home")],
  "open-a-pull-request": [...click("Open a pull request")],
  "pull-request-list": [...press("⇧⌘P · {leader} P"), ...click("Pull requests", SIDEBAR)],
  "claudes-first-read": [inside(".kd-list-row:has(.kd-pull-read)"), inside(".kd-pull-read")],
  "pull-request-beside-the-list": [...press("L · H", { in: PULLS }), inside(`${PULLS} [data-nav-list]`)],
  "pull-request-to-its-work-item": [inside("button.kd-linked")],
  "find-and-view-pull-requests": [...press("/ · V", { in: PULLS }), inside(".kd-pulls-find"), ...click("View", PULLS)],
  "next-to-review": [...press("N · R", { in: PULLS }), inside(".kd-pulls-sync")],
  "stacked-pull-requests": [inside(".kd-list-row:has(.kd-pull-elbow)")],
  "dependency-updates": [inside(".kd-list-together"), ...press("↵", { at: ".kd-list-together" })],
  "merge-your-own": [...press("M", { in: PULLS }), ...click("Merge", PULLS), inside(".kd-merge")],
  "solve-with-claude": [...press("S", { in: PULLS }), ...click("Solve with Claude · Find the cause · Draft answers")],
  "start-review": [...press("↵", { in: PULLS }), ...click("Start review")],
  walkthrough: [
    ...press("J · K · ↵ · C · S · N", { in: `${PULL} [aria-label="Overview tab"]` }),
    ...click("Overview", PULL),
  ],
  "files-by-chapter": [
    ...press("V · /", { in: PULL }),
    inside(`${PULL} .kd-review-files`),
    ...press("↑ · ↓ · ← · → · ↵", { at: `${PULL} .kd-review-files` }),
  ],
  "comment-in-a-review": [
    ...press("C · ⌘G", { in: `${PULL} .kd-review-diffs` }),
    ...click("Comment · Suggestion", PULL),
  ],
  "claudes-suggested-comments": [
    ...press("N · A · E · X", { in: `${PULL} .kd-review-diffs` }),
    inside(".kd-review-suggestion"),
  ],
  "ask-about-a-pull-request": [
    ...press("⌘L", { in: PULL }),
    ...click("Ask Claude", PULL),
    inside(".kd-ask, .kd-ask-under"),
  ],
  "go-to-file-symbol-line": [...press("⌘P", { in: PULL })],
  "peek-at-a-definition": [...press("G D", { in: PULL }), inside(".kd-peek")],
  motions: [...press("] C · [ C · ] T · [ T · ] S · [ S · ] F · [ F · Z C · Z O · G G", { in: PULL })],
  chapters: [...press("⇧C · ] ] · [ [", { in: PULL }), ...click("Read this chapter")],
  "rail-and-tree": [...press("⌘B · ⌘\\", { in: PULL })],
  "zen-mode": [...press("⇧Z", { in: PULL }), ...press("{leader} Z", { in: PULL })],
  "settle-threads": [
    ...press("J · K · R · X · [ · ] · ↵", { in: `${PULL} [aria-label="Threads tab"]` }),
    inside('[aria-label="Threads tab"]'),
  ],
  "compare-pushes": [
    ...press("F · T · ↵ · A", { in: `${PULL} [aria-label="Iterations tab"]` }),
    inside('[aria-label="Iterations tab"]'),
  ],
  "review-whats-new": [...press("A", { in: PULLS }), ...click("Review what's new · Whole pull request")],
  "finish-review": [...press("⇧⌘↵", { in: PULL }), ...click("Finish review")],
  "work-through-comments": [...click("Work through comments"), ...press("J · K · R · N · ↵", { in: YOURS })],
  "push-and-ask-again": [...press("⇧⌘R", { in: YOURS }), ...click("Push · Ask for re-review", YOURS)],
  "link-a-pull-request-to-its-item": [inside(".kd-follow")],
  "pull-requests-in-the-palette": [...press("↵", { at: PALETTE, typed: "!" })],
  "connect-azure-devops": [...click("Sign in · Follow", ".kd-settings-page")],
  "my-work": [...press("⇧⌘D · {leader} D"), ...click("DevOps", SIDEBAR)],
  "item-beside-the-list": [inside(".kd-item-panel")],
  "work-item-page": [...press("→ · ← · ⇧→ · ⇧← · D", { in: ITEM }), ...press("↵", { in: WORK }), inside(ITEM)],
  "item-history": [...press("H", { in: ITEM }), inside(".kd-item-history")],
  "write-in-the-discussion": [...press("R", { in: WORK }), inside(".kd-write")],
  "name-and-link-in-a-comment": [...press("↵ · ⇥", { in: ".kd-mention" }), inside(".kd-mention")],
  "move-an-item": [...press("M", { in: WORK }), ...click("Move", WORK)],
  "edit-an-item": [...press("I", { in: ITEM }), ...click("Edit", ITEM)],
  "check-the-criteria": [...press("C", { in: ITEM }), ...click("Check the criteria")],
  "start-with-claude": [...press("S", { in: WORK }), inside(".kd-start")],
  sprint: [...press("[ · ]", { in: SPRINT }), ...click("Sprint", ".kd-work-tabs")],
  "sprint-board": [...press("B · H · L", { in: SPRINT }), ...click("Board", SPRINT)],
  "sprint-view": [...press("V", { in: SPRINT }), ...click("View", SPRINT)],
  "suggest-tasks": [...press("T", { in: SPRINT }), ...click("Tasks", SPRINT)],
  threads: [...press("N · X · ⇞ · ⇟", { in: THREADS }), ...click("Threads", ".kd-work-tabs")],
  "draft-a-reply": [...press("D · E", { in: THREADS }), ...click("Draft with Claude", WORK)],
  "a-long-discussion": [...press("P", { in: THREADS }), inside(".kd-thread-earlier")],
  "all-items": [...press("/ · V", { in: SEARCH }), ...click("All items", ".kd-work-tabs")],
  "stand-up": [...press("U", { in: WORK }), ...click("Stand-up", WORK)],
  "a-failed-build-on-my-work": [...press("L · O · S", { in: ".kd-work-failed" }), inside(".kd-work-failed")],
  "untouched-for-a-month": [...press("Y · B · X", { in: ".kd-work-old" }), inside(".kd-work-old")],
  "work-offline": [...press("W", { in: ".kd-work-band" }), inside(".kd-work-band")],
  "work-items-in-the-palette": [...press("↵", { at: PALETTE, typed: "#" })],
  "read-again": [...press("⌘R", { in: WORK }), ...click("Try again", WORK)],
  palette: [...press("⌘K"), inside(".kd-titlebar-search")],
  "settings-in-the-palette": [
    ...click("", `${PALETTE} [id^="kd-palette-setting-"]`),
    ...press("↵", { in: `${PALETTE} [id^="kd-palette-setting-"][aria-selected="true"]` }),
  ],
  "find-in-view": [...press("⌘F")],
  history: [...press("⌘Y · {leader} Y"), ...click("History", MORE)],
  "reopen-a-session": [
    opened(".kd-history-list"),
    ...press("⌘↵", { in: HISTORY }),
    ...click("Reopen… · Continue in…", HISTORY),
  ],
  decisions: [...click("Decisions", HISTORY)],
  "copy-as-decision-record": [...click("Copy as decision record")],
  "show-a-surface-again": [...click("Open in a new session", HISTORY)],
  "shortcuts-sheet": [...press("? · {leader} ?")],
  leader: [...press("{leader}")],
  hints: [...press("{hints}")],
  "command-line": [...press("{command} · {leader} :")],
  "list-keys": [...press("J · K · G G · ⇧G", { at: "[data-nav-list]" })],
  "earlier-messages": [...press("{leader} E"), inside('[aria-label="Earlier messages"]')],
  "pair-a-phone": [...click("Pair a phone")],
  "remove-a-phone": [...click("Remove…", '.kd-settings-page[aria-labelledby="kd-settings-phone"]')],
  settings: [...press("⌘,", { menu: true }), ...press("{leader} ,"), ...click("Settings", MORE)],
  "light-or-dark": [...press("{leader} T"), ...click("Switch light or dark")],
  "subscription-token": [...click("Save token")],
  "what-claude-can-read": [...click("Add repo · Never read · Read again")],
  "usage-meters": [inside(".kd-usage-trigger, .kd-usage")],
  "at-the-limit": [inside(".kd-limit-banner")],
  "send-feedback": [...press("⇧⌘F", { menu: true }), ...press("{leader} F")],
  zoom: [...press("⌘+ · ⌘= · ⌘− · ⌘-", { menu: true })],
  "a-view-that-failed": [...click("Show it again")],
};
