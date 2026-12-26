// Settings' sections and rows as plain data, kept out of SettingsView so the palette lists them without pulling the
// Settings UI into the main window's initial bundle.

import type { SettingKey } from "../../shared/ipc.js";
import {
  CODE_SIZES,
  COORDINATOR_DOLLARS,
  COORDINATOR_SESSIONS,
  COORDINATOR_SHARES,
  COORDINATOR_TURNS,
  LEADER_PAUSES,
  TAB_WIDTHS,
  UNDO_WINDOWS,
  USAGE_WARNINGS,
} from "../../shared/settings.js";
import { SECTION_NAMES } from "./section-names.js";

/** `null` is "not set": Claude Code's own default. `claude`: lives in Claude Code's own settings file. */
export type Row = {
  key: SettingKey;
  label: string;
  note: string;
  options: { value: string | null; label: string }[];
  claude?: true;
  /** Shown on a Mac only, where the thing it sets is. */
  mac?: true;
};

/**
 * `code`: shows a small diff over its rows. `claude`: the section's rows live in Claude Code's own settings file, not MoonVane's. `rules`: lists Claude Code's
 * permission rules. `keys`: lists the window's shortcuts. `advanced`: shows troubleshooting actions. `accounts`: Azure
 * DevOps sign-in. `phone`: the steps that pair a phone. `projects`: folders Claude Code worked in. `keyMap`: Your key map's Open and Reset to defaults.
 */
export type Section = {
  id: string;
  title: string;
  claude?: boolean;
  code?: boolean;
  rules?: boolean;
  keys?: boolean;
  advanced?: boolean;
  accounts?: boolean;
  phone?: boolean;
  projects?: boolean;
  keyMap?: boolean;
  /** `forget`: a button under its rows forgets what the Tour kept. */
  groups: { title: string; rows: Row[]; forget?: true }[];
};

export const ON_OFF = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

export const SWATCHES = [
  { value: "mauve", label: "Mauve", color: "var(--primary-mauve)" },
  { value: "pink", label: "Pink", color: "var(--accent-pink)" },
  { value: "blue", label: "Blue", color: "var(--accent-blue)" },
  { value: "teal", label: "Teal", color: "var(--accent-teal)" },
  { value: "green", label: "Green", color: "var(--accent-green)" },
  { value: "peach", label: "Peach", color: "var(--accent-peach)" },
  { value: "red", label: "Red", color: "var(--accent-red)" },
];

const ACCENT_OPTIONS = SWATCHES.map(({ value, label }) => ({ value, label }));

/** Every section and row, in order; the palette lists the rows too (plan M2 P2). */
export const SECTIONS: Section[] = [
  {
    id: "general",
    title: SECTION_NAMES.general,
    groups: [
      {
        title: "Start",
        rows: [
          {
            key: "openAt",
            label: "Open at launch",
            note: "What the window shows when MoonVane starts.",
            options: [
              { value: "home", label: "Home" },
              { value: "last", label: "Last session" },
              { value: "needs-you", label: "Needs you" },
            ],
          },
          { key: "launchAtLogin", label: "Launch at login", note: "Opens MoonVane when you log in.", options: ON_OFF },
        ],
      },
      {
        title: "Tour",
        forget: true,
        rows: [
          {
            key: "tourMarks",
            label: "Mark what you haven't tried",
            note: "Also marks what is new. Keeps the day you first used each feature, on this computer only.",
            options: ON_OFF,
          },
        ],
      },
    ],
  },
  {
    id: "appearance",
    title: SECTION_NAMES.appearance,
    groups: [
      {
        title: "Theme",
        rows: [
          {
            key: "theme",
            label: "Theme",
            note: "Follows your system unless you pick one. Mocha is dark, Latte is light.",
            options: [
              { value: "system", label: "System" },
              { value: "mocha", label: "Mocha" },
              { value: "latte", label: "Latte" },
            ],
          },
          {
            key: "accent",
            label: "Accent",
            note: "Buttons, picks and the Crescent Vane. Waiting stays peach in every accent.",
            options: ACCENT_OPTIONS,
          },
          {
            key: "density",
            label: "Density",
            note: "Compact fits more session rows on fine pointers; touch targets stay 36px, fine-pointer controls 28px.",
            options: [
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ],
          },
        ],
      },
      {
        title: "Type",
        rows: [
          {
            key: "textSize",
            label: "Text size",
            note: "Scales the whole window, chat and panes.",
            options: [
              { value: "small", label: "Small" },
              { value: "default", label: "Default" },
              { value: "large", label: "Large" },
            ],
          },
          {
            key: "codeFont",
            label: "Code font",
            note: "Used for paths, keys and tool lines.",
            options: [
              { value: "jetbrains-mono", label: "JetBrains Mono" },
              { value: "system", label: "System" },
            ],
          },
        ],
      },
      {
        title: "Icon and motion",
        rows: [
          {
            key: "dockIcon",
            mac: true,
            label: "Dock icon",
            note: "Auto matches the theme.",
            options: [
              { value: "auto", label: "Auto" },
              { value: "mocha", label: "Mocha" },
              { value: "latte", label: "Latte" },
            ],
          },
          {
            key: "workingSpinner",
            label: "Working spinner",
            note: "How the Crescent Vane moves while a session works.",
            options: [
              { value: "orbit", label: "Moonlit orbit" },
              { value: "turn", label: "Turn" },
              { value: "twinkle", label: "Twinkle" },
              { value: "arc", label: "Arc" },
              { value: "still", label: "Still" },
            ],
          },
          {
            key: "reduceMotion",
            label: "Reduce motion",
            note: "Still Crescent Vane, no sheen. System follows your computer's setting; On stills every window.",
            options: [
              { value: "system", label: "System" },
              { value: "on", label: "On" },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "code",
    title: SECTION_NAMES.code,
    code: true,
    groups: [
      {
        title: "In every review",
        rows: [
          {
            key: "diffLayout",
            label: "Layout",
            note: "How a review opens. Its own Unified and Split still switch it there.",
            options: [
              { value: "unified", label: "Unified" },
              { value: "split", label: "Split" },
            ],
          },
          {
            key: "codeSize",
            label: "Code size",
            note: "In diffs and whole files. Text size scales it too.",
            options: CODE_SIZES.map((s) => ({ value: String(s), label: String(s) })),
          },
          {
            key: "wrapLines",
            label: "Wrap long lines",
            note: "Off scrolls them sideways. Split always wraps.",
            options: ON_OFF,
          },
          {
            key: "tabWidth",
            label: "Tab width",
            note: "How many columns a tab takes.",
            options: TAB_WIDTHS.map((w) => ({ value: String(w), label: String(w) })),
          },
        ],
      },
    ],
  },
  {
    id: "sessions",
    title: SECTION_NAMES.sessions,
    groups: [
      {
        title: "Defaults for new sessions",
        rows: [
          {
            key: "model",
            label: "Model",
            note: "The model a session starts with. Claude Code and the CLI share it.",
            claude: true,
            options: [
              { value: null, label: "Claude Code's default" },
              { value: "opus", label: "Opus" },
              { value: "sonnet", label: "Sonnet" },
              { value: "haiku", label: "Haiku" },
            ],
          },
          {
            key: "effort",
            label: "Effort",
            note: "How hard the default model thinks before it answers. Claude Code keeps it for each model.",
            claude: true,
            options: [
              { value: null, label: "Claude Code's default" },
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
              { value: "xhigh", label: "X-high" },
            ],
          },
          {
            key: "defaultMode",
            label: "Permission mode",
            note: "What a session may do without an approval card, unless you pick another mode when you start it.",
            claude: true,
            options: [
              { value: null, label: "Claude Code's default" },
              { value: "default", label: "Ask first" },
              { value: "acceptEdits", label: "Accept edits" },
              { value: "plan", label: "Plan" },
              { value: "auto", label: "Auto" },
            ],
          },
        ],
      },
      {
        title: "Drawings",
        rows: [
          {
            key: "codeDrawings",
            label: "Drawings with code",
            note: "Claude can show a drawing that runs its own code, such as a simulation, in the sessions you start from now on. It runs sealed off: no network, no files, no way into MoonVane. Off stops every one at once.",
            options: ON_OFF,
          },
        ],
      },
      {
        title: "Handoffs between phases",
        rows: [
          {
            key: "phaseEnd",
            label: "At the end of a phase",
            note: "What happens when a plan's phase is done. Handoffs are saved in the repository's docs/handoffs/, which git ignores.",
            options: [
              { value: "auto", label: "Start the next on its own" },
              { value: "ask", label: "Ask" },
              { value: "off", label: "Off" },
            ],
          },
          {
            key: "handoffAt",
            label: "Suggest a handoff at",
            note: "How full a plan session's context gets before the meter turns peach and MoonVane suggests handing off.",
            options: [
              { value: "50", label: "50%" },
              { value: "60", label: "60%" },
              { value: "70", label: "70%" },
            ],
          },
        ],
      },
      {
        title: "Coordinator",
        rows: [
          {
            key: "coordinatorSessions",
            label: "Sessions at a time",
            note: "How many of the sessions a coordinator started run at once. One marked done doesn't count, and more wait in a queue.",
            options: COORDINATOR_SESSIONS.map((n) => ({ value: String(n), label: String(n) })),
          },
          {
            key: "coordinatorTurns",
            label: "Turns per session",
            note: "A coordinator can't write to a session of its that ran this many. You still can.",
            options: COORDINATOR_TURNS.map((n) => ({ value: String(n), label: String(n) })),
          },
          {
            key: "coordinatorDollars",
            label: "Dollars per day",
            note: "What a coordinator and its sessions cost, at API prices. Then none starts and nothing wakes it until midnight. The running ones go on.",
            options: COORDINATOR_DOLLARS.map((n) => ({ value: String(n), label: `$${n}` })),
          },
          {
            key: "coordinatorShare",
            label: "No new sessions past this share of the 5-hour window",
            note: "Those a coordinator would start wait until the window resets. The running ones go on.",
            options: COORDINATOR_SHARES.map((n) => ({ value: String(n), label: `${n}%` })),
          },
        ],
      },
    ],
  },
  {
    id: "needs-you",
    title: SECTION_NAMES["needs-you"],
    groups: [
      {
        title: "What counts",
        rows: [
          {
            key: "countScreens",
            label: "Surfaces to review",
            note: "When Claude puts a surface up and waits for a pick. Questions and approvals always count.",
            options: ON_OFF,
          },
          {
            key: "countComments",
            label: "Comments on your pull requests",
            note: "When a reviewer writes on a pull request of yours in Azure DevOps.",
            options: ON_OFF,
          },
          {
            key: "countMentions",
            label: "Mentions",
            note: "When someone mentions you in a work item's discussion.",
            options: ON_OFF,
          },
          {
            key: "countBuilds",
            label: "Failed builds",
            note: "When a build fails on a branch of yours, until a later one passes.",
            options: ON_OFF,
          },
          {
            key: "queueOrder",
            label: "Order",
            note: "How the queue sorts.",
            options: [
              { value: "least-sure", label: "Least sure first, then oldest" },
              { value: "oldest", label: "Oldest first" },
            ],
          },
        ],
      },
      {
        title: "When something arrives",
        rows: [
          {
            key: "dockBadge",
            label: "Badge on the app icon",
            note: "How many cards wait, on MoonVane's icon.",
            options: ON_OFF,
          },
          {
            key: "dockBounce",
            mac: true,
            label: "Bounce the Dock",
            note: "When the first card opens while you're away, never for working.",
            options: [
              { value: "never", label: "Never" },
              { value: "once", label: "Once" },
              { value: "until-seen", label: "Until seen" },
            ],
          },
          {
            key: "notifications",
            label: "Notifications",
            note: "A card that opens while MoonVane is out of sight shows as a notification, its answers as buttons.",
            options: ON_OFF,
          },
          {
            key: "finishNotices",
            label: "Tell me when a session finishes",
            note: "A notification when Claude is done with a turn while MoonVane is out of sight.",
            options: ON_OFF,
          },
          {
            key: "sound",
            label: "Sound",
            note: "A soft chime for waiting items, and for finished turns when Tell me when a session finishes is on, while MoonVane is out of sight.",
            options: [
              { value: "off", label: "Off" },
              { value: "chime", label: "Chime" },
            ],
          },
          {
            key: "quietHours",
            label: "Quiet hours",
            note: "Badge only: no bounce, notification or sound.",
            options: [
              { value: "off", label: "Off" },
              { value: "21:00-07:00", label: "21–07" },
              { value: "22:00-08:00", label: "22–08" },
              { value: "23:00-07:00", label: "23–07" },
            ],
          },
        ],
      },
      {
        title: "Answering",
        rows: [
          {
            key: "statusRing",
            label: "Status ring in the menu bar",
            note: "The Crescent Vane, with a dot while something waits, a menu to answer cards and the answer panel.",
            options: ON_OFF,
          },
          {
            key: "undoWindow",
            label: "Undo window",
            note: "An answer from Needs you waits this long before it is sent, so U can take it back.",
            options: [
              { value: "off", label: "Off" },
              ...UNDO_WINDOWS.filter((n) => n > 0).map((n) => ({ value: String(n), label: `${n}s` })),
            ],
          },
        ],
      },
      {
        title: "Usage",
        rows: [
          {
            key: "usageWarning",
            label: "Warn about usage at",
            note: "The footer's 5-hour and weekly meters turn amber past this. Your plan's own warning shows either way.",
            options: [
              { value: "off", label: "Off" },
              ...USAGE_WARNINGS.map((n) => ({ value: String(n), label: `${n}%` })),
            ],
          },
        ],
      },
    ],
  },
  { id: "permissions", title: SECTION_NAMES.permissions, claude: true, rules: true, groups: [] },
  {
    id: "phone",
    title: SECTION_NAMES.phone,
    phone: true,
    groups: [
      {
        title: "Your phone",
        rows: [
          {
            key: "phone",
            label: "Answer from your phone",
            note: "See your sessions, answer Needs you and write to Claude from your iPhone, over Tailscale. While it is off, nothing can reach MoonVane.",
            options: ON_OFF,
          },
          {
            key: "phoneAwake",
            label: "Keep this computer awake",
            note: "While a session works or waits for you, so your phone reaches it. The screen may turn off. Closing the lid still puts it to sleep.",
            options: ON_OFF,
          },
        ],
      },
    ],
  },
  {
    id: "accounts",
    title: SECTION_NAMES.accounts,
    accounts: true,
    groups: [
      {
        title: "What Claude can read",
        rows: [
          {
            key: "readCode",
            label: "Code in PRs and branches",
            note: "Needed for Claude's first read of the pull requests that wait on you. Off: MoonVane doesn't clone or read them, and forgets the reads it kept.",
            options: ON_OFF,
          },
          {
            key: "readDiscussions",
            label: "Discussions",
            note: "What people wrote under a work item, for the sessions you start from it, draft replies and summaries. Claude never writes to Azure DevOps.",
            options: ON_OFF,
          },
        ],
      },
      {
        title: "Pull requests and their tasks",
        rows: [
          {
            key: "followPulls",
            label: "Link and move them",
            note: "When a session you started from a work item gets a pull request, and when that is merged. Nothing is sent before you press Send.",
            options: [
              { value: "on", label: "Ask me" },
              { value: "off", label: "Never" },
            ],
          },
        ],
      },
    ],
  },
  { id: "projects", title: SECTION_NAMES.projects, projects: true, groups: [] },
  {
    id: "keyboard",
    title: SECTION_NAMES.keyboard,
    keys: true,
    groups: [
      {
        title: "System-wide",
        rows: [
          {
            key: "systemJump",
            label: "Next waiting card from any app",
            note: "Brings MoonVane forward on the next card that waits, even from another app. Off leaves the key to other apps.",
            options: ON_OFF,
          },
        ],
      },
    ],
  },
  {
    id: "vim",
    title: SECTION_NAMES.vim,
    keyMap: true,
    groups: [
      {
        title: "Vim keys",
        rows: [
          {
            key: "vimKeys",
            label: "Vim keys",
            note: "Space, f, :, j/k and gg/G where you aren't typing. Off leaves the ⌘ keys, the arrows and Esc.",
            options: ON_OFF,
          },
          {
            key: "modeChip",
            label: "Mode chip",
            note: "NORMAL, INSERT, VISUAL, SPACE, HINTS or COMMAND at the status bar's left.",
            options: ON_OFF,
          },
          {
            key: "leaveField",
            label: "Leave a text field",
            note: "Esc always works. Pick a second way that never leaves the home row.",
            options: [
              { value: "esc", label: "Esc only" },
              { value: "jk", label: "jk" },
              { value: "jj", label: "jj" },
              { value: "ctrl-[", label: "Ctrl-[" },
            ],
          },
        ],
      },
      {
        title: "Leader and command line",
        rows: [
          {
            key: "leaderKey",
            label: "Leader key",
            note: "Starts a two-key command; the panel lists what comes next.",
            options: [],
          },
          {
            key: "leaderPause",
            label: "Show what comes next after",
            note: "Keys typed before the panel opens still work.",
            options: [
              { value: "off", label: "Off" },
              ...LEADER_PAUSES.filter((n) => n > 0).map((n) => ({ value: String(n), label: `${n} ms` })),
            ],
          },
          {
            key: "commandKey",
            label: "Command line",
            note: "Opens the : line at the bottom. Tab completes, ↵ runs.",
            options: [],
          },
        ],
      },
      {
        title: "Hints",
        rows: [
          {
            key: "hintKey",
            label: "Hint key",
            note: "Puts a letter on everything you can click; type a label to click it.",
            options: [],
          },
          {
            key: "hintLetters",
            label: "Hint letters",
            note: "Home row hands out a s d f g h j k l first.",
            options: [
              { value: "home-row", label: "Home row" },
              { value: "alphabet", label: "Alphabet" },
            ],
          },
        ],
      },
      {
        title: "Moving",
        rows: [
          {
            key: "listWrap",
            label: "Wrap at the ends",
            note: "j on the last row of the sidebar, History or Pull requests goes to the first, as ↓ does in the command line.",
            options: ON_OFF,
          },
          {
            key: "hlPanes",
            label: "h and l between panes",
            note: "After Space keeps h and l free inside a view.",
            options: [
              { value: "after-space", label: "After Space" },
              { value: "always", label: "Always" },
            ],
          },
        ],
      },
    ],
  },
  { id: "advanced", title: SECTION_NAMES.advanced, advanced: true, groups: [] },
];

/** The sections with the rows this system has. */
export const sectionsOn = (mac: boolean): Section[] =>
  mac
    ? SECTIONS
    : SECTIONS.map((s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => !r.mac) })) }));
