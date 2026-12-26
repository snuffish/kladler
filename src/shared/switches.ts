// MoonVane's on/off settings, in a module of their own so the Settings page can name them without settings.ts's fs.

/**
 * `systemJump`: ⌥⌘J (Ctrl+Alt+J) brings MoonVane forward on the next waiting card from any app. `notifications`: a card
 * that opens while the window is out of sight shows as a notification. `dockBadge`: the waiting count on the app icon. `statusRing`: the Spark in the menu bar.
 * `countScreens`: a screen that waits for the user's pick counts in Needs you, its badge and its alerts.
 * `countComments`, `countMentions`, `countBuilds`: comments on your pull requests, mentions of you and failed builds on
 * your branches reach Needs you, its badge and its alerts. `finishNotices`: a turn that ends out of sight notifies.
 * `wrapLines`: long lines in a unified diff wrap until a file's own Wrap says otherwise.
 * `readCode`: Claude reads the code of pull requests that wait on you (the first read, in MoonVane's own clone).
 * `readDiscussions`: Claude gets what people wrote under a work item: in a session from it (plan DO10), for a draft reply and for a
 * summary (DO15).
 * `followPulls`: a session from a work item offers to link its pull request and move its tasks (plan DO16).
 * `codeDrawings`: a surface may hold a page of Claude's with scripts, sealed off (decision 0095); off stops those that run.
 * `phone`: phones you paired reach MoonVane over Tailscale (decision 1651). `phoneAwake`: while that is on, the computer
 * stays awake while a session works or waits for you.
 * `vimKeys`: Space, f, :, j/k and gg/G act in normal mode (decision 0016). `modeChip`: the status bar's NORMAL, INSERT…
 * chip. `listWrap`: j on a list's last row goes to its first, k on its first to its last.
 * `tourMarks`: the Tour marks what you haven't tried and what is new, by a file in the profile (plan TR15).
 */
export const SWITCHES = [
  "systemJump",
  "notifications",
  "dockBadge",
  "statusRing",
  "countScreens",
  "countComments",
  "countMentions",
  "countBuilds",
  "finishNotices",
  "wrapLines",
  "readCode",
  "readDiscussions",
  "codeDrawings",
  "followPulls",
  "phone",
  "phoneAwake",
  "vimKeys",
  "modeChip",
  "listWrap",
  "tourMarks",
] as const;
export type Switch = (typeof SWITCHES)[number];
