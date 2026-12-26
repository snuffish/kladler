import type { FeatureGroup } from "./feature.js";

export const REVIEWING: FeatureGroup = {
  name: "Reviewing Claude's changes",
  starts: async () => (await import("../../example/starts/reviewing.js")).starts,
  features: [
    {
      id: "review",
      name: "Review",
      does: "What Claude changed in the folder, read like a pull request.",
      wayIn: "Review in the title bar of a session, or Review this turn on an approval.",
      keys: "⇧⌘R · {leader} R",
      needs: "A git repository.",
      shortcuts: ["Session: Show the Review tab, or the session", "Space: Review or the session"],
      commands: ["review"],
      line: ["review"],
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Claude has added a dark mode switch. ⇧⌘R, or Review in the title bar, shows what it changed.",
            does: [{ press: "⇧⌘R" }],
            shows: "0 of 4 viewed",
          },
          {
            says: "J puts the cursor on the next change, and ] on the next file.",
            does: [{ press: "J ]" }],
            shows: "Ln 8, Col 3",
          },
          {
            says: "⇧⌘R again takes you back to the conversation.",
            does: [{ press: "⇧⌘R" }],
            shows: "Appearance has a dark mode switch now",
          },
        ],
      },
    },
    {
      id: "scopes",
      name: "What to compare",
      does: "This turn, Since I looked, Since my review, Whole session, Branch vs main or Not committed.",
      wayIn: "The scope picker on top of Review.",
      place: "review",
      demonstration: {
        from: "several turns",
        steps: [
          {
            says: "Review opens on everything since your last review, and here that is all four files.",
            does: [{ press: "⇧⌘R" }],
            shows: "0 of 4 viewed",
          },
          {
            says: "This turn keeps only what Claude's last answer changed: the test.",
            does: [{ click: "This turn" }],
            shows: "0 of 1 viewed",
          },
          {
            says: "Not committed is what git would still have to commit.",
            does: [{ click: "Not committed" }],
            shows: "0 of 2 viewed",
          },
        ],
      },
    },
    {
      id: "diff-since-i-looked",
      name: "Diff since I looked",
      does: "Opens Review on only what changed since you last had the session in front of you.",
      wayIn: "Diff since I looked, under the shown session's row.",
      keys: "D on a row that counts changes",
      shortcuts: ["Everywhere: Show the diff since you looked, on a sidebar row that counts one"],
      place: "session",
      demonstration: {
        from: "changes since you looked",
        steps: [
          {
            says: "Claude went on while you were elsewhere. The session's row counts what changed since you looked.",
            does: [],
            shows: "Diff since I looked",
          },
          {
            says: "Diff since I looked opens Review on only those files.",
            does: [{ click: "Diff since I looked" }],
            shows: "0 of 2 viewed",
          },
          {
            says: "It is a choice like the others on top of Review, so Whole session has the rest.",
            does: [{ click: "Whole session" }],
            shows: "0 of 4 viewed",
          },
        ],
      },
    },
    {
      id: "file-tree",
      name: "File tree with a filter",
      does: "Find a file by a part of its name, fold folders, and hide the files you have viewed.",
      wayIn: "Left of the diffs in Review.",
      keys: "⌘P filter · ↑ ↓ ← →",
      shortcuts: [
        "Review: Next or previous change, across the files, in Review and Cloud review",
        "Review: Previous or next file, in Review and Cloud review",
        "Review: Filter the files too, in a session's Review, Cloud review and your own pull request",
      ],
      place: "review",
      demonstration: {
        from: "fifty files",
        steps: [
          {
            says: "Claude changed fifty files. They stand in their folders, left of the diffs.",
            does: [{ press: "⇧⌘R" }],
            shows: "0 of 48 viewed",
          },
          {
            says: "⌘P goes to the filter. A part of a name keeps the files that have it.",
            does: [{ press: "⌘P" }, { write: "room" }],
            shows: "8 of 48",
          },
          {
            says: "Esc clears the filter, and Fold all closes every folder for a list you can take in at once.",
            does: [{ press: "Esc" }, { click: "Fold all" }],
            shows: "Generated · 2 files",
          },
        ],
      },
    },
    {
      id: "mark-viewed",
      name: "Mark a file viewed",
      does: "A file or a whole folder folds once you have read it, and gets a dot when Claude changes it after that.",
      wayIn: "Viewed on a file's head, or the ring before its name.",
      keys: "V",
      place: "review",
      demonstration: {
        from: "Claude changes a file again",
        steps: [
          { says: "Four files wait to be read.", does: [{ press: "⇧⌘R" }], shows: "0 of 4 viewed" },
          {
            says: "V, or Viewed on the file's head, marks the file and folds it.",
            does: [{ press: "] V" }],
            shows: "1 of 4 viewed",
          },
          {
            says: "Claude changes that file while you are in the conversation. Back in Review, it is open again and says so.",
            does: [{ press: "⇧⌘R" }, { happens: "Claude changes it" }, { press: "⇧⌘R" }],
            shows: "changed since you viewed it",
          },
        ],
      },
    },
    {
      id: "split-and-wrap",
      name: "Split, unified and wrap",
      does: "Read a diff side by side or in one column, wrap long lines, and show the lines between changes.",
      wayIn: "Unified and Split over the diffs; Wrap on a file's head.",
      keys: "W wraps",
      shortcuts: ["Review: Wrap the file's diff lines, or unwrap them"],
      place: "review",
      demonstration: {
        from: "a long file",
        steps: [
          {
            says: "Long lines wrap at first. W, or Wrap on the file's head, lets them run on.",
            does: [{ press: "⇧⌘R" }, { click: "Wrap" }],
            shows: { picked: "Unified" },
          },
          { says: "W again wraps them.", does: [{ press: "W" }], shows: { picked: "Wrap" } },
          {
            says: "Split puts the old lines beside the new ones.",
            does: [{ click: "Split" }],
            shows: { picked: "Split" },
          },
          {
            says: "The lines between changes are folded away. One press shows them.",
            does: [{ click: "Show 14 unchanged lines" }],
            shows: "using Orchard.Api.Storage;",
          },
        ],
      },
    },
    {
      id: "cursor-in-the-code",
      name: "A cursor in the code",
      does: "Move and select as in an editor. Every other use of the name under the cursor is marked.",
      wayIn: "Click in a diff's code.",
      keys: "↑ ↓ ← → · ⇧ selects",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "The code in Review takes a cursor, as in an editor.",
            does: [{ press: "⇧⌘R" }],
            shows: "export function Appearance()",
          },
          {
            says: "Click in the code to put it there, or press J and ↓. The status bar says where it is.",
            does: [{ press: "J ↓" }],
            shows: "Ln 13, Col 3",
          },
          {
            says: "The arrow keys move it. On a name, every other use of that name is marked.",
            does: [{ press: "→ → → → → → → →" }],
            shows: "Ln 13, Col 11",
          },
          { says: "With ⇧ they select.", does: [{ press: "⇧→ ⇧→ ⇧→ ⇧→ ⇧→" }], shows: "5 selected" },
        ],
      },
    },
    {
      id: "comment-on-code",
      name: "Comment on code",
      does: "Write on a line, several lines or a few words. Comments wait as drafts until you send your review.",
      wayIn: "+ beside a line, its number, or Comment once code is selected.",
      keys: "C or ↵",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Select the words you mean. Comment comes up beside them, and C does the same.",
            does: [{ press: "⇧⌘R" }, { select: '"Dark mode"' }],
            shows: "comment on the selection",
          },
          {
            says: "C opens a box under the line, for only those words.",
            does: [{ press: "C" }],
            shows: "Add to my review",
          },
          {
            says: "⌘↵ keeps the comment as a draft. Claude gets none of them until you send your review.",
            does: [{ write: "Call it Dark theme, like the other choices." }, { press: "⌘↵" }],
            shows: "Request changes · 1",
          },
        ],
      },
    },
    {
      id: "suggest-a-change",
      name: "Suggest a change",
      does: "Write the lines as they should be. Claude gets them before and after.",
      wayIn: "Suggestion, in a comment box on new lines.",
      keys: "⌘G",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "A comment on a new line can hold the line as it should be.",
            does: [{ press: "⇧⌘R" }, { select: '"Dark mode"' }, { press: "C" }],
            shows: "Suggestion",
          },
          {
            says: "⌘G, or Suggestion, puts the line in the comment for you to change.",
            does: [{ press: "⌘G" }],
            shows: "Suggested change",
          },
          {
            says: "What you write shows as a small diff under it.",
            does: [{ write: '```suggestion\n        label="Dark theme"\n```' }],
            shows: 'In: label="Dark theme"',
          },
          {
            says: "⌘↵ keeps it as a draft, and Claude gets the line before and after.",
            does: [{ press: "⌘↵" }],
            shows: "Request changes · 1",
          },
        ],
      },
    },
    {
      id: "show-the-newest",
      name: "Files that change while you read",
      does: "The review stands still and says how many files have changed since. You load them when you are ready.",
      wayIn: "Show the newest, over the diffs in Review.",
      keys: "R",
      shortcuts: ["Review: Show the newest, once files have changed under a session's Review"],
      place: "review",
      noDemonstration: "It shows once files have changed under an open review, and the example's Claude waits for you.",
    },
    {
      id: "revert-a-hunk",
      name: "Revert one change",
      does: "Takes one hunk back out of the file, brings a deleted file back or removes a new one, once you confirm it.",
      wayIn: "Revert hunk on the hunk, or right-click one of its lines.",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          { says: "Every change has Revert hunk at its top.", does: [{ press: "⇧⌘R" }], shows: "Revert hunk" },
          {
            says: "It asks first, as this changes the file in your folder.",
            does: [{ click: "Revert hunk", in: "src/theme.css" }],
            shows: "Revert this change?",
          },
          {
            says: "Revert takes the change out. It was the file's only one, so three files are left.",
            does: [{ click: "Revert", in: "src/theme.css" }],
            shows: "0 of 3 viewed",
          },
        ],
      },
    },
    {
      id: "open-in-editor",
      name: "Open in editor, copy a path",
      does: "Open a file in your editor at a line, or copy its path or the line.",
      wayIn: "Right-click a file or a line in Review.",
      place: "review",
      demonstration: {
        from: "a dark mode switch",
        steps: [
          {
            says: "Right-click a file for what you can do with it. Open in editor opens it in your own editor, which this example can't.",
            does: [{ press: "⇧⌘R" }, { menu: "theme.css", in: "Files" }],
            shows: "Open in editor",
          },
          {
            says: "Copy path puts its path on the clipboard, though not from this example.",
            does: [{ click: "Copy path" }],
            shows: "Copied src/theme.css",
          },
          {
            says: "A right-click on a line can open the editor at that line, or copy it.",
            does: [{ menu: "Lines of src/settings/Appearance.tsx" }],
            shows: "Open in editor at this line",
          },
        ],
      },
    },
    {
      id: "overview-ruler",
      name: "Overview ruler",
      does: "The whole file as a strip, with its changes and your drafts. Press it to go there.",
      wayIn: "The diffs' right edge.",
      place: "review",
      demonstration: {
        from: "a long file",
        steps: [
          {
            says: "The strip at the diffs' right edge is the whole file, with each change marked where it is.",
            does: [{ press: "⇧⌘R" }],
            shows: "0 of 1 viewed",
          },
          {
            says: "Press a mark to go there. The file's head then says which class and method you are in.",
            does: [{ click: "change 3" }],
            shows: "CrateAllocator›public async",
          },
        ],
      },
    },
    {
      id: "changed-images",
      name: "Changed images",
      does: "A picture as it was beside how it is, with its size.",
      wayIn: "In the diffs, where Claude changed an image.",
      place: "review",
      demonstration: {
        from: "a new picture",
        steps: [
          {
            says: "Claude took a product's picture again. Review shows it as it was beside how it is, with both sizes.",
            does: [{ press: "⇧⌘R" }],
            shows: "After · 720 × 480",
          },
          {
            says: "A click opens either one large.",
            does: [{ click: "View public/images/mug.png, after" }],
            shows: "CloseEsc",
          },
        ],
      },
    },
    {
      id: "generated-files",
      name: "Generated files, folded",
      does: "Lock files and migrations wait in a row of their own and don't count as files to read.",
      wayIn: "Generated, at the end of the file list.",
      place: "review",
      demonstration: {
        from: "fifty files",
        steps: [
          {
            says: "Fifty files changed, and 48 of them are to be read. The other two were made by a tool.",
            does: [{ press: "⇧⌘R" }],
            shows: "0 of 48 viewed",
          },
          {
            says: "Those two wait in one row at the end of the list.",
            does: [{ click: "Fold all" }],
            shows: "Generated · 2 files",
          },
          {
            says: "A click on the row opens it, for when you do want to look.",
            does: [{ click: "Generated" }],
            shows: "web+412",
          },
        ],
      },
    },
    {
      id: "approve-or-request-changes",
      name: "Approve or request changes",
      does: "Sends all your drafts to Claude as one message, and starts Since my review anew.",
      wayIn: "The buttons on top of Review.",
      keys: "⌘↵ · ⇧⌘↵",
      shortcuts: [
        "Review: Approve the changes, in a session's Review",
        "Review: Request changes, in a session's Review",
      ],
      place: "review",
      demonstration: {
        from: "Claude answers your review",
        steps: [
          {
            says: "You want one word changed, so you comment on it. Request changes counts the comment.",
            does: [
              { press: "⇧⌘R" },
              { select: '"Dark mode"' },
              { press: "C" },
              { write: "Call it Dark theme, like the other choices." },
              { press: "⌘↵" },
            ],
            shows: "Request changes · 1",
          },
          {
            says: "⇧⌘↵ sends Claude all your comments as one message, and Claude makes the change.",
            does: [{ press: "⇧⌘↵" }, { happens: "Claude changes the label" }],
            shows: "Please make these changes",
          },
          {
            says: "Since my review starts anew, so Review now has only what Claude did after your message.",
            does: [{ press: "⇧⌘R" }],
            shows: "0 of 1 viewed",
          },
          {
            says: "⌘↵ approves it, and tells Claude so.",
            does: [{ press: "⌘↵" }, { happens: "Claude gets it" }],
            shows: "and approve them",
          },
        ],
      },
    },
  ],
};
