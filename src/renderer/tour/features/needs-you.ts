import type { FeatureGroup } from "./feature.js";

export const NEEDS_YOU: FeatureGroup = {
  name: "Needs you",
  starts: async () => (await import("../../example/starts/needs-you.js")).starts,
  features: [
    {
      id: "the-queue",
      name: "The queue",
      does: "Every question, approval and screen from every session waits in one list, least sure first.",
      wayIn: "Needs you in the sidebar.",
      keys: "⌘0 · {leader} N",
      shortcuts: ["Everywhere: Show Needs you", "Space: Needs you"],
      commands: ["needs-you"],
      line: ["needs-you"],
      views: ["needs-you"],
      place: "needs-you",
      demonstration: {
        from: "one asks",
        steps: [
          {
            says: "Retry failed webhooks asks you something. The sidebar and the title bar count it.",
            does: [],
            shows: "waiting 1",
          },
          {
            says: "Refund emails asks too, to run a command. Now two wait.",
            does: [{ happens: "Refund emails asks" }],
            shows: "waiting 2",
          },
          {
            says: "⌘0 opens the queue. Both are in one list, and the first is open.",
            does: [{ press: "⌘0" }],
            shows: "least sure first",
          },
        ],
      },
    },
    {
      id: "filter-what-waits",
      name: "Filter what waits",
      does: "Show only questions, approvals, surfaces, plans, or what comes from DevOps or the cloud.",
      wayIn: "The chips over the cards.",
      keys: "/",
      shortcuts: ["Needs you: Go to the filters"],
      place: "needs-you",
      demonstration: {
        steps: [
          {
            says: "Two sessions ask something: one a question, one an approval.",
            does: [{ press: "⌘0" }],
            shows: "How long should a failed webhook be retried?",
          },
          {
            says: "/ goes to the chips, and → picks the next one. Approvals leaves only what a session wants to do.",
            does: [{ press: "/ → →" }],
            shows: "npm test -- refund-email",
          },
        ],
      },
    },
    {
      id: "answer-with-keys",
      name: "Answer a card with keys",
      does: "Go through the cards, pick an answer and send it without the mouse.",
      wayIn: "The keys stand under the cards.",
      keys: "J K · 1–9 · ⇧R · ⌘↵ · S skips",
      shortcuts: [
        "Needs you: Answer the open card: allow, trust and load, send, start a coordinator's sessions, or fix a failed build in a session",
        "Needs you: Deny, from the note",
        "Needs you: Open the next or previous card, or move through the quiet rows when no card is open",
        "Needs you: Skip to the next card",
        "Needs you: Pick a question's option",
        "Needs you: Pick the recommended option",
      ],
      place: "needs-you",
      demonstration: {
        steps: [
          {
            says: "The first card is open. The keys for it stand under the cards.",
            does: [{ press: "⌘0" }],
            shows: "One day (Recommended)",
          },
          {
            says: "J opens the next card, and K the one before.",
            does: [{ press: "J" }],
            shows: "npm test -- refund-email",
          },
          {
            says: "Back on the question, 2 picks its second answer.",
            does: [{ press: "K 2" }],
            shows: { picked: "One day" },
          },
          {
            says: "⌘↵ sends it, and the next card opens.",
            does: [{ press: "⌘↵" }],
            shows: "Sending · Retry failed webhooks",
          },
        ],
      },
    },
    {
      id: "undo-an-answer",
      name: "Undo an answer",
      does: "An answer from Needs you waits 8 seconds before it is sent. U takes it back.",
      wayIn: "Undo on the answered card. Settings › Needs you & alerts sets how long it waits.",
      keys: "U",
      shortcuts: ["Needs you: Undo the last answer while it waits to send"],
      settings: ["undoWindow"],
      place: "needs-you",
      demonstration: {
        steps: [
          {
            says: "A question from Retry failed webhooks waits in Needs you.",
            does: [{ press: "⌘0" }],
            shows: "How long should a failed webhook be retried?",
          },
          { says: "2 picks an answer. Nothing is sent yet.", does: [{ press: "2" }], shows: { picked: "One day" } },
          {
            says: "The card folds with Undo while the answer waits. Press U, or let it go.",
            does: [{ press: "⌘↵" }],
            shows: "Sending · Retry failed webhooks",
          },
        ],
      },
    },
    {
      id: "next-card",
      name: "Go to the next card that waits",
      does: "Takes you from any view to what waits, one card after the other.",
      wayIn: "“next” in ⌘K, or the key from any view.",
      keys: "⌘J · {leader} J",
      shortcuts: ["Everywhere: Go to the next card that waits", "Space: Next card that waits"],
      commands: ["next"],
      line: ["next"],
      place: "needs-you",
      demonstration: {
        steps: [
          {
            says: "You are in a session, and two others ask something.",
            does: [{ press: "⌘3" }],
            shows: "Take the docs screenshots again",
          },
          {
            says: "⌘J takes you to the first card that waits.",
            does: [{ press: "⌘J" }],
            shows: "One day (Recommended)",
          },
          { says: "⌘J again takes you to the next one.", does: [{ press: "⌘J" }], shows: "npm test -- refund-email" },
        ],
      },
    },
    {
      id: "asked-in-the-chat",
      name: "Asked in the chat",
      does: "Questions Claude wrote as plain text stand as quiet rows. They aren't counted and never alert you.",
      wayIn: "After the cards in Needs you.",
      keys: "↵ answers",
      place: "needs-you",
      demonstration: {
        from: "asked in two chats",
        steps: [
          {
            says: "Two sessions ended with a question in their chat. Only the card above them is counted.",
            does: [{ press: "⌘0" }],
            shows: "“Which account may I use as a test?”",
          },
          { says: "J opens one, with where it was asked.", does: [{ press: "J" }], shows: "Answer" },
          { says: "↵ goes to that chat, where you write the answer.", does: [{ press: "↵" }], shows: "Message Claude" },
        ],
      },
    },
    {
      id: "mentions",
      name: "Mentions of you on work items",
      does: "Someone who names you in a discussion shows up here until you answer or say Not now.",
      wayIn: "After the cards in Needs you.",
      keys: "↵ opens · X not now",
      needs: "An Azure DevOps sign-in.",
      shortcuts: ["Needs you: Not now, to a mention"],
      place: "needs-you",
      demonstration: {
        from: "two mentions",
        steps: [
          {
            says: "Sara and Anna each named you in a discussion. The first is open, with what Sara wrote.",
            does: [{ press: "⌘0" }],
            shows: "Can I clean the logs before your fix is in",
          },
          {
            says: "X says Not now. It leaves the queue and stays in DevOps.",
            does: [{ press: "X" }],
            shows: "Retry declined card payments before the order is cancelled",
          },
          {
            says: "↵ opens the other one's discussion, where you answer.",
            does: [{ press: "↵" }],
            shows: "The customer is never charged twice",
          },
        ],
      },
    },
    {
      id: "failed-builds",
      name: "Failed builds on your branches",
      does: "Says why a build failed as Claude read it from the log, with the lines around the error.",
      wayIn: "After the mentions in Needs you.",
      keys: "O opens the log · ⌘↵ fixes it",
      needs: "An Azure DevOps sign-in.",
      shortcuts: ["Needs you: Open the log of the open failed build"],
      place: "needs-you",
      demonstration: {
        from: "a failed build",
        steps: [
          {
            says: "A build on your branch failed. Claude read its log and says why.",
            does: [{ press: "⌘0" }],
            shows: "a test found card digits in the log",
          },
          {
            says: "⌘↵ takes it to a new session, with the cause, the log and the branch.",
            does: [{ press: "⌘↵" }],
            shows: "Fix the failed build?",
          },
        ],
      },
    },
    {
      id: "a-push-to-your-review",
      name: "A push to a pull request you review",
      does: "Says who pushed and how many of your threads the push answers.",
      wayIn: "Under Your reviews in Needs you.",
      keys: "↵ opens the review",
      needs: "An Azure DevOps sign-in and a review you started.",
      place: "needs-you",
      demonstration: {
        from: "a push",
        steps: [
          {
            says: "Anna pushed to a pull request you review.",
            does: [{ press: "⌘0" }],
            shows: "Push 3 answers 2 of 4 threads",
          },
          { says: "↵ opens your review of it.", does: [{ press: "↵" }], shows: "answers two of your four threads" },
        ],
      },
    },
    {
      id: "comments-on-your-pull-requests",
      name: "New comments on your pull requests",
      does: "What reviewers wrote on a pull request of yours, gathered in one card.",
      wayIn: "Under Your pull requests in Needs you.",
      keys: "↵ opens it",
      needs: "An Azure DevOps sign-in.",
      place: "needs-you",
      demonstration: {
        from: "new comments",
        steps: [
          {
            says: "Two reviewers wrote three comments on your pull request. They are one card.",
            does: [{ press: "⌘0" }],
            shows: "3 new comments from Jonas B. and Mira K.",
          },
        ],
      },
    },
    {
      id: "a-cloud-session-asks",
      name: "A cloud session that asks you",
      does: "Shows what Claude asked on its pull request. You answer on claude.ai.",
      wayIn: "Under the Cloud chip in Needs you.",
      keys: "↵ opens claude.ai",
      needs: "A cloud session.",
      place: "needs-you",
      demonstration: {
        from: "a cloud session asks",
        steps: [
          {
            says: "A session in the cloud asked something on its pull request.",
            does: [{ press: "⌘0" }],
            shows: "Should the export include archived reports?",
          },
          {
            says: "The Cloud chip leaves only those. ↵ opens claude.ai, where you answer.",
            does: [{ click: "Cloud", in: "Show" }],
            shows: { picked: "Cloud" },
          },
        ],
      },
    },
    {
      id: "a-coordinators-proposal",
      name: "A coordinator's proposal",
      does: "Read and change the briefs of the sessions a coordinator wants to start, and start them from here.",
      wayIn: "Under the Approvals chip in Needs you.",
      keys: "E edits a brief · ⌘↵ starts them",
      needs: "A coordinator.",
      shortcuts: ["Needs you: Edit the briefs a coordinator proposes"],
      place: "needs-you",
      demonstration: {
        from: "a coordinator proposes",
        steps: [
          {
            says: "A coordinator wants to start three sessions. Nothing has started.",
            does: [{ press: "⌘0" }],
            shows: "Start 3 sessions?",
          },
          { says: "E lets you change what each one is told.", does: [{ press: "E" }], shows: "Done editing" },
          {
            says: "⌘↵ starts them, after the time you have to undo.",
            does: [{ press: "Esc ⌘↵" }],
            shows: "Sending · Coordinator",
          },
        ],
      },
    },
    {
      id: "decided-without-you",
      name: "Decided without you",
      does: "A quiet row says how often a coordinator wrote to its sessions since you last looked.",
      wayIn: "Under Quiet · not counted in Needs you, then Look.",
      needs: "A coordinator.",
      place: "needs-you",
      demonstration: {
        from: "a coordinator decided",
        steps: [
          {
            says: "Nothing needs you. A quiet row says that a coordinator decided something twice.",
            does: [{ press: "⌘0" }],
            shows: "Decided without you · 2",
          },
          {
            says: "↵ shows its conversation, and the row leaves.",
            does: [{ press: "↵" }],
            shows: "Write to the coordinator",
          },
        ],
      },
    },
    {
      id: "hand-off-or-compact",
      name: "Hand off or compact?",
      does: "When a plan's session is about to compact by itself, Claude pauses until you pick a handoff or compact.",
      wayIn: "A card under the Approvals chip in Needs you.",
      needs: "A plan run as phases.",
      place: "needs-you",
      demonstration: {
        from: "a compact is held",
        steps: [
          {
            says: "A plan's session paused before compacting by itself. It waits for you to choose.",
            does: [{ press: "⌘0" }],
            shows: "Hand off or compact?",
          },
          {
            says: "Compact & continue lets it compact and go on here. Write handoff stops the turn and writes what the next phase needs.",
            does: [{ click: "Compact & continue" }],
            shows: "Sending · Refund emails",
          },
        ],
      },
    },
    {
      id: "earlier",
      name: "Earlier: what left the queue",
      does: "What was asked, how it ended and what you answered, for the last 30 days. A row opens its session.",
      wayIn: "Below everything that waits in Needs you.",
      place: "needs-you",
      demonstration: {
        from: "some have left",
        steps: [
          {
            says: "Below what waits is what left the queue: what was asked, and how it ended.",
            does: [{ press: "⌘0" }],
            shows: "Answered: The one refunds use",
          },
          {
            says: "The chips over the cards filter it too.",
            does: [{ click: "Approvals", in: "Show" }],
            shows: "Nothing here. 1 waiting under All.",
          },
        ],
      },
    },
  ],
};
