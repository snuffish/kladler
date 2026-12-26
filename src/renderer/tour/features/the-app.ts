import type { FeatureGroup } from "./feature.js";

export const THE_APP: FeatureGroup = {
  name: "Settings and the app",
  starts: async () => (await import("../../example/starts/the-app.js")).starts,
  features: [
    {
      id: "settings",
      name: "Settings",
      does: "Every setting in one place, with a search over all of them. A change is saved as you make it.",
      wayIn: "Settings in More, the menu at the foot of the sidebar.",
      keys: "⌘, · {leader} ,",
      shortcuts: ["Everywhere: Open Settings", "Space: Settings"],
      commands: ["settings"],
      line: ["settings"],
      views: ["settings"],
      place: "settings:general",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings, in the menu at the foot of the sidebar, opens every setting, in sections.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }],
            shows: "Open at launch",
          },
          {
            says: "⌘F and a word leave the settings it fits, from every section.",
            does: [{ press: "⌘F" }, { write: "quiet" }],
            shows: "Badge only: no bounce",
          },
          {
            says: "A change is saved as you make it. This example keeps it to itself: your own settings stay as they are.",
            does: [{ click: "22–08" }],
            shows: { picked: "22–08" },
          },
        ],
      },
    },
    {
      id: "look",
      name: "Accent, density and type",
      does: "The colour of the buttons, how much fits on screen, how large the text is and which font code has.",
      wayIn: "Settings › Appearance.",
      settings: ["accent", "density", "textSize", "codeFont"],
      place: "settings:appearance",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › Appearance has the colour, the room between rows, the text size and the font of code.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Appearance", in: "Settings sections" },
            ],
            shows: "Waiting stays peach in every accent",
          },
          {
            says: "Pick Teal, and buttons and picks turn teal at once.",
            does: [{ click: "Teal" }],
            shows: { picked: "Teal" },
          },
          {
            says: "Compact makes rows lower, so more fits on screen.",
            does: [{ click: "Compact" }],
            shows: { picked: "Compact" },
          },
        ],
      },
    },
    {
      id: "light-or-dark",
      name: "Light or dark",
      does: "Switch at once, or have it follow your computer.",
      wayIn: "The moon in the title bar, or Settings › Appearance.",
      keys: "{leader} T",
      shortcuts: ["Space: Light or dark"],
      settings: ["theme"],
      commands: ["theme"],
      line: ["theme"],
      place: "settings:appearance",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "The theme follows your computer until you pick one.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Appearance", in: "Settings sections" },
            ],
            shows: "Follows your system unless you pick one",
          },
          { says: "Latte is the light one.", does: [{ click: "Latte", in: "Theme" }], shows: { picked: "Latte" } },
          { says: "Mocha is the dark one.", does: [{ click: "Mocha", in: "Theme" }], shows: { picked: "Mocha" } },
          {
            says: "The moon in the title bar switches from any view, and so does {leader} T.",
            does: [{ click: "Switch light or dark" }],
            shows: { picked: "Latte" },
          },
        ],
      },
    },
    {
      id: "motion-and-icon",
      name: "Spinner, motion and icon",
      does: "How the mark moves while a session works, less motion everywhere, and the Dock icon's look.",
      wayIn: "Settings › Appearance.",
      settings: ["dockIcon", "workingSpinner", "reduceMotion"],
      place: "settings:appearance",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › Appearance has how the mark moves while a session works. On a Mac, the Dock icon is here too.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Appearance", in: "Settings sections" },
            ],
            shows: "How the Crescent Vane moves while a session works.",
          },
          {
            says: "On makes the mark stand still and stops other motion, whatever your computer says.",
            does: [{ click: "On", in: "Reduce motion" }],
            shows: { picked: "On" },
          },
        ],
      },
    },
    {
      id: "how-code-shows",
      name: "How code shows in reviews",
      does: "One column or two, the code's size, wrapped lines and the width of a tab, with a diff that follows each pick.",
      wayIn: "Settings › Code and diffs.",
      settings: ["diffLayout", "codeSize", "wrapLines", "tabWidth"],
      place: "settings:code",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "A small diff stands over the settings, drawn as a review draws it.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Code and diffs", in: "Settings sections" },
            ],
            shows: "MaxCratesPerPallet",
          },
          {
            says: "Split sets the old code beside the new. The diff follows each pick.",
            does: [{ click: "Split" }],
            shows: { picked: "Split" },
          },
          { says: "Code size makes the code larger or smaller.", does: [{ click: "16" }], shows: { picked: "16" } },
        ],
      },
    },
    {
      id: "at-launch",
      name: "What opens at launch",
      does: "New session, the last session or Needs you. MoonVane can also open when you log in.",
      wayIn: "Settings › General.",
      settings: ["openAt", "launchAtLogin"],
      place: "settings:general",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › General says what the window shows when MoonVane starts.",
            does: [{ click: "More" }, { click: "Settings", in: "More" }],
            shows: "Open at launch",
          },
          {
            says: "Pick Needs you, and each start begins with what waits on you.",
            does: [{ click: "Needs you", in: "Open at launch" }],
            shows: { picked: "Needs you" },
          },
          {
            says: "Launch at login opens MoonVane when you log in. In this example the switch changes nothing on your computer.",
            does: [{ click: "Launch at login" }],
            shows: { picked: "Launch at login" },
          },
        ],
      },
    },
    {
      id: "session-defaults",
      name: "What a session starts with",
      does: "The model, the effort and the permission mode, shared with Claude Code in your terminal.",
      wayIn: "Settings › Sessions.",
      settings: ["model", "effort", "defaultMode"],
      place: "settings:sessions",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "What each new session starts with. Claude Code in your terminal uses the same.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Sessions", in: "Settings sections" },
            ],
            shows: "Defaults for new sessions",
          },
          {
            says: "Pick Sonnet, and new sessions start with it.",
            does: [{ click: "Sonnet" }],
            shows: { picked: "Sonnet" },
          },
          {
            says: "Low effort answers sooner. Claude Code keeps it for each model.",
            does: [{ click: "Low" }],
            shows: { picked: "Low" },
          },
          {
            says: "With Accept edits, Claude changes files without asking first.",
            does: [{ click: "Accept edits" }],
            shows: { picked: "Accept edits" },
          },
        ],
      },
    },
    {
      id: "what-counts",
      name: "What counts in Needs you",
      does: "Whether surfaces, mentions, comments and failed builds join the queue, and how it sorts.",
      wayIn: "Settings › Needs you & alerts.",
      settings: ["countScreens", "countComments", "countMentions", "countBuilds", "queueOrder"],
      place: "settings:needs-you",
      demonstration: {
        from: "a build and a mention",
        steps: [
          {
            says: "A mention and a failed build wait on you.",
            does: [{ press: "⌘0" }],
            shows: "a test found card digits in the log",
          },
          {
            says: "Settings › Needs you & alerts says what counts.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Needs you", in: "Settings sections" },
            ],
            shows: "When a build fails on a branch of yours",
          },
          {
            says: "Turn Failed builds off. The count in the title bar goes from 2 to 1.",
            does: [{ click: "Failed builds" }],
            shows: "waiting 1",
          },
          { says: "Back in Needs you, only the mention is left.", does: [{ press: "Esc" }], shows: "least sure first" },
        ],
      },
    },
    {
      id: "alerts",
      name: "Alerts and quiet hours",
      does: "Hear when a session finishes too, and set the hours when only the badge changes.",
      wayIn: "Settings › Needs you & alerts.",
      settings: ["finishNotices", "quietHours"],
      place: "settings:needs-you",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Settings › Needs you & alerts says when MoonVane tells you something.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Needs you", in: "Settings sections" },
            ],
            shows: "Tell me when a session finishes",
          },
          {
            says: "Turn this on to hear when Claude is done too, not only when it asks.",
            does: [{ click: "Tell me when a session finishes" }],
            shows: { picked: "Tell me when a session finishes" },
          },
          {
            says: "In quiet hours only the badge changes: no notification and no sound.",
            does: [{ click: "22–08" }],
            shows: { picked: "22–08" },
          },
        ],
      },
    },
    {
      id: "permission-rules",
      name: "Permission rules",
      does: "What Claude may run without asking, always asks for or never does, and the folders you trust. Remove any of them here.",
      wayIn: "Settings › Permissions.",
      settings: ["permissions"],
      place: "settings:permissions",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Claude Code's rules: what runs without asking, what always asks and what never runs.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Permissions", in: "Settings sections" },
            ],
            shows: "Bash(rm -rf:*)",
          },
          {
            says: "Remove takes a rule out. No command is refused now.",
            does: [{ click: "Remove Bash(rm -rf:*)" }],
            shows: "No tool is refused by a rule.",
          },
          {
            says: "Forget a folder you trusted, and MoonVane asks again before a session uses its settings.",
            does: [{ click: "Forget /home/me/Projects/shop-api" }],
            shows: "No folder is remembered.",
          },
        ],
      },
    },
    {
      id: "projects",
      name: "Projects",
      does: "The folders Claude Code worked in, each with a model and a mode of its own if you want.",
      wayIn: "Settings › Projects.",
      settings: ["projects"],
      place: "settings:projects",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "The folders Claude Code worked in. shop-api has a model of its own.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Projects", in: "Settings sections" },
            ],
            shows: "Uses your defaults",
          },
          {
            says: "Change opens what a project sets for itself.",
            does: [{ click: "Change kladler" }],
            shows: "Its sessions start with this model.",
          },
          {
            says: "Pick Haiku, and sessions in kladler start with it.",
            does: [{ click: "Haiku" }],
            shows: { picked: "Haiku" },
          },
        ],
      },
    },
    {
      id: "subscription-token",
      name: "Your Claude sign-in",
      does: "The subscription token your sessions run on, checked with Claude Code and kept encrypted.",
      wayIn: "Settings › Accounts.",
      place: "settings:accounts",
      demonstration: {
        from: "signed out of Claude",
        steps: [
          {
            says: "Without a token, Settings › Accounts says how to get one from Claude Code.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Accounts", in: "Settings sections" },
            ],
            shows: "Sessions use your Claude subscription",
          },
          {
            says: "Paste the token and save it. The answer here is made up: the example checks nothing with Claude.",
            does: [{ click: "Subscription token" }, { write: "a-made-up-token" }, { click: "Save token" }],
            shows: "sam@example.com",
          },
        ],
      },
    },
    {
      id: "what-claude-can-read",
      name: "What Claude can read",
      does: "Keep Claude from the code of your pull requests or from discussions, everywhere or for one repository.",
      wayIn: "Settings › Accounts.",
      needs: "An Azure DevOps sign-in.",
      settings: ["readCode", "readDiscussions"],
      place: "settings:accounts",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Two switches say if Claude reads the code of pull requests, and the discussions under work items.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Accounts", in: "Settings sections" },
            ],
            shows: "Code in PRs and branches",
          },
          {
            says: "You can also keep it out of one repository. Add repo lists them.",
            does: [{ click: "Add repo" }],
            shows: "Never read",
          },
          {
            says: "Claude never reads shop-api from now on. Read again takes that back.",
            does: [{ click: "Never read contoso / shop / shop-api" }],
            shows: "Read again",
          },
        ],
      },
    },
    {
      id: "usage-meters",
      name: "Usage meters",
      does: "How much of your plan's 5-hour and weekly windows is used, and by which session.",
      wayIn: "The foot of the sidebar; click for the details.",
      settings: ["usageWarning"],
      place: "session",
      demonstration: {
        from: "a day's work",
        steps: [
          {
            says: "The foot of the sidebar has how much of your plan is used: the 5-hour window and the week.",
            does: [],
            shows: "5h limit 34%",
          },
          {
            says: "Click it for when each resets, and what each session and each day used.",
            does: [{ click: "Usage and limits" }],
            shows: "By session",
          },
          {
            says: "Claude works on. From 80% the meter turns amber, or from where you set it.",
            does: [{ happens: "Claude works on" }],
            shows: "5h limit 83%",
          },
        ],
      },
    },
    {
      id: "at-the-limit",
      name: "A banner at the limit",
      does: "Says when your sessions go on. You can read, review and answer meanwhile.",
      wayIn: "Shows by itself.",
      place: "session",
      demonstration: {
        from: "near the limit",
        steps: [
          { says: "Three sessions share your plan's limits.", does: [], shows: "5h limit 34%" },
          {
            says: "The 5-hour window is used up. A banner says when your sessions go on.",
            does: [{ happens: "the plan refuses" }],
            shows: "You've reached your 5-hour limit.",
          },
          {
            says: "Answering still works meanwhile: ⌘0, 2 and ⌘↵.",
            does: [{ press: "⌘0 2 ⌘↵" }],
            shows: "Sending · Retry failed webhooks",
          },
        ],
      },
    },
    {
      id: "send-feedback",
      name: "Send feedback",
      does: "Mark what is wrong on a picture of the window, and file it as an issue.",
      wayIn: "Help › Send feedback….",
      keys: "⇧⌘F · {leader} F",
      shortcuts: ["Everywhere: Send feedback", "Space: Send feedback"],
      commands: ["feedback"],
      line: ["send-feedback"],
      place: "session",
      demonstration: {
        from: "feedback to give",
        steps: [
          {
            says: "{leader} F opens Send feedback, with a picture of the window as it was.",
            does: [{ press: "{leader} F" }],
            shows: "What happened?",
          },
          {
            says: "Click on the picture where something is wrong, and write what.",
            does: [{ click: "The window when you asked" }, { write: "It says Starting and nothing more" }],
            shows: "It says Starting and nothing more",
          },
          {
            says: "⌘↵ sends it: a folder on your computer and an issue. This one is made up, and nothing left the example.",
            does: [{ press: "⌘↵" }],
            shows: "filed as issue #12",
          },
        ],
      },
    },
    {
      id: "logs-and-diagnostics",
      name: "Logs and diagnostics",
      does: "Shows the log files, or copies versions and the end of the log for a bug report.",
      wayIn: "Settings › Advanced, or the Help menu.",
      settings: ["advanced"],
      place: "settings:advanced",
      demonstration: {
        from: "your settings",
        steps: [
          {
            says: "Reveal logs shows the log files in your file manager.",
            does: [
              { click: "More" },
              { click: "Settings", in: "More" },
              { click: "Advanced", in: "Settings sections" },
            ],
            shows: "Reveal logs",
          },
          {
            says: "Copy diagnostics puts versions and the end of the log on the clipboard. In this example your clipboard stays as it is.",
            does: [{ click: "Copy diagnostics" }],
            shows: "Copied to the clipboard.",
          },
        ],
      },
    },
    {
      id: "zoom",
      name: "Zoom and full screen",
      does: "Make the whole app larger or smaller from any view.",
      wayIn: "The View menu.",
      keys: "⌘+ · ⌘−",
      shortcuts: ["Everywhere: Zoom the whole app in or out"],
      commands: ["zoom-in", "zoom-out", "zoom-reset"],
      line: ["zoom-in", "zoom-out", "zoom-reset"],
      place: "settings:appearance",
      noDemonstration: "It makes the whole window larger or smaller, and an example is only a part of that window.",
    },
    {
      id: "a-view-that-failed",
      name: "A view that couldn't be shown",
      does: "The rest of the window goes on. Show it again tries once more, and What went wrong has the error.",
      wayIn: "In the view's place.",
      place: "session",
      demonstration: {
        from: "a view that fails",
        steps: [
          {
            says: "History fails to draw here, on purpose. It says so in its place, and the sidebar still works.",
            does: [{ press: "⌘Y" }],
            shows: "History couldn't be shown",
          },
          {
            says: "What went wrong has the error.",
            does: [{ click: "▸ What went wrong" }],
            shows: "Cannot read properties of undefined",
          },
          {
            says: "Show it again tries once more. This time it works.",
            does: [{ click: "Show it again" }],
            shows: "Started with",
          },
        ],
      },
    },
    {
      id: "empty-states",
      name: "Empty views",
      does: "A view with nothing in it says what fills it, with the button that does.",
      wayIn: "Any view with nothing in it.",
      place: "needs-you",
      demonstration: {
        from: "nothing yet",
        steps: [
          {
            says: "Nothing waits on you. Needs you says what lands here, with a button that starts a session.",
            does: [{ press: "⌘0" }],
            shows: "Nothing needs you. Questions, approvals and surfaces",
          },
          {
            says: "DevOps has nothing of yours, and offers the sprint.",
            does: [{ press: "⇧⌘D" }],
            shows: "Nothing in Azure DevOps is yours right now",
          },
          {
            says: "Its button takes you there.",
            does: [{ click: "See the sprint" }],
            shows: "Saved cards for returning customers",
          },
        ],
      },
    },
  ],
};
