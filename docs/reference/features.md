# Features

Every feature MoonVane has, from `FEATURE_GROUPS` in `src/renderer/tour/features/`, the same list the Tour shows. How to
use them is in the guide, which the [docs index](../README.md) lists.

Keys are written for the Mac, with the leader, hint and command line keys as they are at first. On other systems see
[Keyboard shortcuts](keys.md). A feature's *Needs* is what it wants beside a folder to work in and your Claude sign-in.

`tests/docs/features-reference.test.ts` fails when this page and the list disagree.
`tests/renderer/tour/features.test.ts` fails when the app has a key, a command, a setting or a view that no feature
claims.

## Starting a session

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| New session | One screen starts every session: write what it should do, and pick the folder, the mode, the model and where it runs. | The + beside WORKSPACES in the sidebar, or “new” in ⌘K. | ⌘N · ⇧⌘N · Space S | |
| Pick a recent folder | The folder in the message box opens a list of the folders Claude Code worked in. The first four have a number. | The folder in the message box on New session. | ⌘O, then 1–4 | |
| Resume a CLI session | Go on here with a session you ran in a terminal. History opens with every one Claude Code knows. | Resume a CLI session, in the folder's menu on New session. | ⇧⌘O | A session from the CLI. |
| Start in the shown session's folder | Opens New session with the folder of the session you are looking at. | New session in this folder, in a session row's right-click menu. | ⌥⌘N | A session. |
| Start in a new worktree | The session gets a folder and a branch of its own, so two sessions in one repository don't change each other's files. | Where it runs, in the message box on New session, then New worktree (3). | ⌘T | A git repository. |
| Always a new worktree, per project | New session then has New worktree picked in that project. You can still pick another for one session. | Settings › Projects. | | A git repository. |
| Start from a work item | New session opens with the item's folder and task filled in, and says what Claude gets to read of it. | S on an item in DevOps or on its page, or ⌘↵ on an item in ⌘K. | S · ⌘↵ in ⌘K | An Azure DevOps sign-in. |
| Fix a failed build in a session | Starts a session that has the cause as Claude read it, the log and the branch. | Fix in a session, on the build's card in Needs you or on its row in My work. | ⌘↵ on the card · S on the row | An Azure DevOps sign-in. |
| Continue the folder's last session | Goes on with the last conversation in the folder, with how it ended shown beside the button. | Continue, under the message box on New session. | | An earlier session in the folder. |
| Review files not committed | Opens the changes that are already in the folder, before you ask Claude for more. | Review, under the message box on New session. | | A git repository with files not committed. |
| Starters | Three suggestions that fill the message box, for you to change and send. | The three buttons under an empty message box. | | |
| Drop a folder to start in it | New session opens with the folder you dropped. | Drag a folder from your file manager onto the window or the sidebar. | | |
| Trust a folder | Lists the hooks, MCP servers and CLAUDE.md a folder would load, before it loads them. You can start without them. | A card on the first session in a folder with settings of its own. | ⌘↵ trusts and loads | A folder with Claude Code settings. |
| Setup checks | Says whether Claude Code is found and signed in, whether sessions can start and whether alerts reach you. | The foot of the sidebar, while New session shows. | | |

## In a session

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| The conversation in two sides | Your words stand at the left and what Claude did at the right, one row per turn. | Any session in the sidebar. | | |
| What a turn did | Each turn says what it changed, ran, asked and read, with every step in order behind a click. | Under each turn. | | |
| Message box | Write to Claude, and bring back what you sent before with the arrow up. | The foot of a session. | ⌘L · Space M · ↵ sends · ↑ ↓ earlier messages | |
| Slash commands | Lists Claude Code's commands and your skills as you type. | / at the start of the message box. | / | |
| Run a command in your own shell | Runs in the session's folder and shows what it printed. Claude can read it too. | ! and the command, in the message box. | ! | |
| Attach files | A file goes to Claude by its path, as a chip in the message box that you can take off again. | Attach files under the message box, or drop or paste a file on it. | | |
| Draw on a pasted image | Paste a picture, then mark on it what you mean. Claude gets the drawn one. | Paste an image in the message box and click it. | ⌘V · P pen · A arrow · ⌘↵ done | |
| Queue a message | What you send while Claude works waits over the message box. Send now puts it in the running turn, Delete drops it. | Send a message during a turn. | | |
| Stop Claude | Ends the turn where it is. What Claude did so far stays. | Stop, under your words while Claude works. | ⌘. | |
| Rewind to here | Takes a message and all after it out of the conversation, and puts its text back in the message box. Copy stands beside it. | Point at one of your messages, or right-click it. | | |
| Note on selected text | Quote a part of the conversation and write what you think of it. Notes go with your next message, or by themselves. | Select text in a turn, then Note. | Q · ↵ adds it · ⌘↵ sends it now | |
| Folded older turns | An older turn is one line that says how it went. Jump to latest brings you back to the newest. | Click a folded turn; Jump to latest shows over the message box when a turn ends below the ones you read. | | |
| What waits on you, in the session | An approval, a question or a folder to trust stands over the message box until you answer, wherever you scroll. | Shows by itself when Claude asks. | | |
| Model, effort and mode | Change them for this session only. Reset to my settings takes them back. | The session menu, at the right end of the status bar. | | |
| Compact context | Has Claude Code sum up the conversation, so there is room to go on. | The session menu. | | |
| Rename, mark done, archive | Give a session a name of your own, say that it is finished, or take it out of the sidebar, which asks first while Claude works. History can reopen it. | The session menu, or a session row's right-click menu. | ⌘R · ⌘D · ⌘⌫ | |
| Back to CLI | Copies the command that goes on with the conversation in a terminal, and archives the session here. | The session menu, or a session row's right-click menu. | ⇧⌘E | |
| Context meter | Says how full the conversation is, with a mark where Claude Code compacts by itself. | The session menu's button at the status bar; in a plan's session also the strip on top. | | |
| Subagents | Each one Claude starts says what it does and what it came to, and can be stopped by itself. | The rows under Asked in a turn; the panel lists them all. | ⇧⌘A · Space A · ⌘. stops all | |
| Whether tests ran | A session that is done says whether tests ran after its last edit, and how they went. MoonVane counts it itself. | The session's row in the sidebar. | | |
| A session marks itself done | Once Claude says all is finished, nothing waits and nothing is left to commit or push, its row says Done. | Happens by itself. | | |
| A turn that broke | A band says what happened and what you can do. A session that stopped can be started again. | On top of the turn that an error ended. | R starts it again | |
| Code blocks | Wrap one, open it large or copy it. | The buttons on a code block's head, or right-click it. | W wraps · ↵ opens it | |

## Answers on the stage

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Surfaces | Claude shows what can be shown, such as a list, a comparison, a flow or numbers, beside the conversation. | Claude opens them. Earlier ones stay in tabs. | | |
| Pick an option | Pick one, or take the one Claude recommends, and send it. Nothing is picked for you. | On a surface that asks you to choose. | 1–9 · ⇧R · ⌘↵ sends | |
| Mix and score options | Take parts of several options, or score each on what matters to you. | On a surface that offers it. | | |
| Open questions | Each question on a surface takes its own answer: Answer, Do that, or Say something else. | On a surface with questions. | | |
| Comment on a surface | Point at a part to write a comment on it, pin it or change its words. All of it goes with your reply. | Comment, in the surface's toolbar. | | |
| Tables, charts and code | Sort and filter a table, read a chart or a diagram, open a folder tree, and comment on a line of code. | On a surface that has one. | | |
| Drawings | Claude draws what you ask about, still or moving, with buttons to try. | Ask for a drawing in your own words. | | |
| Drawings with code | A small page that computes, such as a simulation with sliders. It is sealed off from the network and your files. | Settings › Sessions › Drawings with code, then ask for one in a new session. | | Drawings with code on. It is off at first. |
| Live feeds | A surface can follow git, a diff's totals, a pull request's checks or background tasks as they change. | On a surface with a feed; Refresh reads it at once. | | |
| Beside its earlier version | See a surface as it was, as it is, or what changed between the two. | Previous, Current and Diff in the surface's toolbar. | | A surface Claude has changed. |
| Pin a surface as a pane | A pinned surface stays in sight while others come and go on the stage. | Pin in the stage's header. | | |
| Show or hide the stage | Give the conversation the whole width, bring the stage back, or go to the next surface. | Hide stage and Show stage; “surface” in ⌘K. | | |
| Save as template | Keeps a surface with the project, where Claude finds it in new sessions. | Save as template, in the surface's toolbar. | | |
| Copy a surface or its reply | Copies a surface's source, or the reply it would send, to paste somewhere else. | Copy DSL in the surface's toolbar; “copy surface reply” in ⌘K. | | |
| Maximize the stage or the plan | What stands beside the conversation takes all of the session's room until you restore it. | Maximize in its header. | Space W F | |

## Needs you

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| The queue | Every question, approval and screen from every session waits in one list, least sure first. | Needs you in the sidebar. | ⌘0 · Space N | |
| Filter what waits | Show only questions, approvals, surfaces, or what comes from DevOps or the cloud. | The chips over the cards. | / | |
| Answer a card with keys | Go through the cards, pick an answer and send it without the mouse. | The keys stand under the cards. | J K · 1–9 · ⇧R · ⌘↵ · S skips | |
| Undo an answer | An answer from Needs you waits 8 seconds before it is sent. U takes it back. | Undo on the answered card. Settings › Needs you & alerts sets how long it waits. | U | |
| Go to the next card that waits | Takes you from any view to what waits, one card after the other. | “next” in ⌘K, or the key from any view. | ⌘J · Space J | |
| Asked in the chat | Questions Claude wrote as plain text stand as quiet rows. They aren't counted and never alert you. | After the cards in Needs you. | ↵ answers | |
| Mentions of you on work items | Someone who names you in a discussion shows up here until you answer or say Not now. | After the cards in Needs you. | ↵ opens · X not now | An Azure DevOps sign-in. |
| Failed builds on your branches | Says why a build failed as Claude read it from the log, with the lines around the error. | After the mentions in Needs you. | O opens the log · ⌘↵ fixes it | An Azure DevOps sign-in. |
| A push to a pull request you review | Says who pushed and how many of your threads the push answers. | Under Your reviews in Needs you. | ↵ opens the review | An Azure DevOps sign-in and a review you started. |
| New comments on your pull requests | What reviewers wrote on a pull request of yours, gathered in one card. | Under Your pull requests in Needs you. | ↵ opens it | An Azure DevOps sign-in. |
| A cloud session that asks you | Shows what Claude asked on its pull request. You answer on claude.ai. | Under the Cloud chip in Needs you. | ↵ opens claude.ai | A cloud session. |
| A coordinator's proposal | Read and change the briefs of the sessions a coordinator wants to start, and start them from here. | Under the Approvals chip in Needs you. | E edits a brief · ⌘↵ starts them | A coordinator. |
| Decided without you | A quiet row says how often a coordinator wrote to its sessions since you last looked. | Under Quiet · not counted in Needs you, then Look. | | A coordinator. |
| Hand off or compact? | When a plan's session is about to compact by itself, it waits for you to pick a handoff instead. | A card under the Approvals chip in Needs you. | | A plan run as phases. |
| Earlier: what left the queue | What was asked, how it ended and what you answered, for the last 30 days. A row opens its session. | Below everything that waits in Needs you. | | |

## Reviewing Claude's changes

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Review | What Claude changed in the folder, read like a pull request. | Review in the title bar of a session, or Review this turn on an approval. | ⇧⌘R · Space R | A git repository. |
| What to compare | This turn, Since I looked, Since my review, Whole session, Branch vs main or Not committed. | The scope picker on top of Review. | | |
| Diff since I looked | Opens Review on only what changed since you last had the session in front of you. | Diff since I looked, under the shown session's row. | D on a row that counts changes | |
| File tree with a filter | Find a file by a part of its name, fold folders, and hide the files you have viewed. | Left of the diffs in Review. | ⌘P filter · ↑ ↓ ← → | |
| Mark a file viewed | A file or a whole folder folds once you have read it, and gets a dot when Claude changes it after that. | Viewed on a file's head, or the ring before its name. | V | |
| Split, unified and wrap | Read a diff side by side or in one column, wrap long lines, and show the lines between changes. | Unified and Split over the diffs; Wrap on a file's head. | W wraps | |
| A cursor in the code | Move and select as in an editor. Every other use of the name under the cursor is marked. | Click in a diff's code. | ↑ ↓ ← → · ⇧ selects | |
| Comment on code | Write on a line, several lines or a few words. Comments wait as drafts until you send your review. | + beside a line, its number, or Comment once code is selected. | C or ↵ | |
| Suggest a change | Write the lines as they should be. Claude gets them before and after. | Suggestion, in a comment box on new lines. | ⌘G | |
| Files that change while you read | The review stands still and says how many files have changed since. You load them when you are ready. | Show the newest, over the diffs in Review. | R | |
| Revert one change | Takes one hunk back out of the file, brings a deleted file back or removes a new one, once you confirm it. | Revert hunk on the hunk, or right-click one of its lines. | | |
| Open in editor, copy a path | Open a file in your editor at a line, or copy its path or the line. | Right-click a file or a line in Review. | | |
| Overview ruler | The whole file as a strip, with its changes and your drafts. Press it to go there. | The diffs' right edge. | | |
| Changed images | A picture as it was beside how it is, with its size. | In the diffs, where Claude changed an image. | | |
| Generated files, folded | Lock files and migrations wait in a row of their own and don't count as files to read. | Generated, at the end of the file list. | | |
| Approve or request changes | Sends all your drafts to Claude as one message, and starts Since my review anew. | The buttons on top of Review. | ⌘↵ · ⇧⌘↵ | |

## Sidebar and workspaces

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Workspaces | Sessions you keep together share a row, and are laid out as you left them when you come back. | The rows under WORKSPACES. | ⌘1–9 · Space 1–9 | |
| Panes side by side | Several sessions in sight at once, beside and over each other, each pane with tabs of its own. | Drag a session onto a pane's edge or its middle. | | |
| Pane keys | Move between panes, move a session to another, split one out or make them even. | Space, then W: a panel lists the keys that follow. | Space W, then H J K L · M · V · S · X · = | Vim keys on, and a session showing. |
| Place a session beside another | Puts a session beside, below or as a tab of the one you are looking at. | Place in this workspace, in a session row's right-click menu. | V · S · T on a row | |
| Maximize a pane | One pane fills the workspace until you restore it. The others go on meanwhile. | Maximize in the pane's tab strip. | Space W Z | A workspace with several panes. |
| Fold the sidebar | The sidebar becomes a rail of icons with a word for each session, and the view gets the room. | Fold sidebar in More, the menu at its foot, or drag its edge all the way in. | ⇧⌘B · Space B | |
| Resize the sidebar and panels | Give any part more room. The sizes are kept. | Drag an edge; double-click it to put it back. | ← → on a focused edge | |
| Sort workspaces | By where something last happened, or in your own order. | The button at the WORKSPACES heading. | | |
| Pin a workspace | A pinned row stays on top, so its number stays the same. | Pin workspace, in its row's right-click menu. | | |
| Step into a workspace | Its sessions slide out beside the row, so you can open the one you want. | Point at a row that has several sessions. | L in · H out | A workspace with several sessions. |
| Files and commits left | Counts the files not committed and the commits not pushed in each session's folder. | The path line of each row. | | A git repository. |
| What changed since you looked | The lines and turns since you last had the session in front of you, and how many sessions moved. | Under a row's status, and at the WORKSPACES heading. | | |
| Merge forecast | Two sessions whose work would collide say so on their rows, with the file, before you merge. | “Would conflict with …” on a row; press it to see the file. | | Two sessions in one repository, each in a checkout of its own. |
| Right-click menus | Rows, tabs, files, diff lines, code blocks, cards and your own messages each have one. | Right-click, or focus it and press the key. | ⇧F10 · Menu | |

## Plans, phases and handoffs

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Run a plan as phases | Each phase of a plan file gets a session of its own, so every one starts with room to think. | Where it runs on New session, then Run as phases (P); or Run as phases… in the session menu. | | A plan file, or New plan to make one. |
| New plan | Claude splits your goal into phases. You edit them, ask for changes, or write the plan yourself. | New plan (N), in Run as phases. | ⌘↵ drafts · ⌥↵ adds a phase · ⌘S saves | |
| Plan strip and Plan pane | Shows which phase the session is on and how the others went, with their tokens. | The top of a plan's session; click the strip for the pane. | | A plan run as phases. |
| Phase done | Checks the plan's boxes, the tests, what isn't committed and the pull request before the next phase starts. | A card over the message box when a phase is done. | | A plan run as phases. |
| Hand off | Claude writes what the next session needs to know. You edit it, and a fresh session starts from it. | Hand off in the session menu or a plan's strip. | ⇧⌘H · ⌘S saves · ⌘↵ starts | |
| The next phase by itself | When a phase is done the next one starts on its own, asks you first, or waits. | Settings › Sessions › At the end of a phase. | | |
| A handoff when context fills | The meter turns and a handoff is suggested once a plan's session is as full as you say here. | Settings › Sessions › Suggest a handoff at. | | |
| Ask an earlier phase | Put one question to an earlier phase's session. Its answer goes to the session you are in. | Ask phase, on a handoff in History › Plans or opened from its session. | | A handoff. |
| Start again from a handoff | A fresh session starts from the same handoff, and the plan's own phases stay as they were. | A handoff in History › Plans. | ⌘↵ | A handoff. |
| Plans in History | Every plan with its phases, its handoffs and the tokens each took. | Plans, over the list in History. | | A plan that ran. |

## Coordinator

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Coordinate | A session that splits your work into others, watches them and keeps you out of what you have already settled. | Where it runs on New session, then Coordinate (2). | | A git repository. |
| Its proposal of sessions | A coordinator proposes sessions, each with a brief, the paths it owns and a branch. Nothing starts before you press Start. | A card in its conversation, and in Needs you. | E edits a brief · ⌘↵ starts them | A coordinator. |
| Its sessions, each in a worktree | Each works in a folder and on a branch of its own, and tells the coordinator how it went. | Indented under the coordinator's row in the sidebar. | | A coordinator. |
| Overview | Its sessions by what they need, and what they cost today. It uses no tokens. | Beside the coordinator's conversation. | | A coordinator. |
| Wakes | MoonVane tells the coordinator what happened in its sessions, a minute after. Between wakes it runs nothing. | “MoonVane woke it” in its conversation; click for all it was told. | | A coordinator. |
| Decided without you, and Take back | Lists what it told its sessions on your word, and which word. Take back ends that word, and asks first while the session works on it. | Under one of its turns; Take back undoes the newest. | U takes back the newest | A coordinator. |
| Rules | What it may settle without you: your standing rules, your words for this work, and what no rule can change. | The Rules tab over its conversation. | A adds a rule | A coordinator. |
| Reply to a session that asks | Answer a question the coordinator left to you, or make a rule of it for the next time. | Under the coordinator's turn. | ↵ replies · ⇧R makes it a rule | A coordinator. |
| Notes | What its sessions learned about the repository, for the next ones to read. | The Notes tab over its conversation. | N writes one · E edits | A coordinator. |
| Landing | The order to push its sessions in, worked out from git, with why each stands where it does. Commit keeps what one left uncommitted. | The Landing tab over its conversation. | J K move a session, C commits | A coordinator. |
| Push in this order | Pushes each branch after the other. In Azure DevOps it opens a draft pull request for each too. | The button on Landing. | ⌘↵ | A coordinator; Azure DevOps for the pull requests. |
| Several repositories | One coordinator can work in more than one, such as an API and the site that calls it. | Add a folder, over its conversation. | ⇧A | A coordinator. |
| Its own questions | When two of its sessions would collide and nothing you said settles it, it asks you which goes first. | Over its message box, and a card in Needs you. | | A coordinator. |
| Start it again | When the coordinator or one of its sessions stops, it says how far it was and you start it again. | On the turn that stopped, or under the coordinator's turn. | R | A coordinator. |
| Queue and limits | How many sessions run at a time, how many turns each gets, and how much of your plan they may use. | Settings › Sessions › Coordinator; Raise for today, under its turn. | ⇧L raises it for today | A coordinator. |
| Back after MoonVane was quit | It says which sessions were cut off, and lets them go on where a rule of yours says so. | Its first turn once MoonVane opens again. | | A coordinator. |

## Cloud sessions

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Run in cloud | Opens claude.ai with your task and the repository filled in, so the work goes on with this computer closed. | Where it runs on New session, then Run in cloud (4). | | A repository whose origin is on GitHub or Azure DevOps. |
| Cloud rows | Each cloud session says where it stands: Opened, Pushed, Asks you or Done. | First under WORKSPACES in the sidebar. | | A cloud session, and gh for its pull request. |
| The open cloud session | Your task, the commits and files Claude pushed, and what it last said on the pull request. | Its row in the sidebar. | | A cloud session. |
| Review its branch | Read what the branch changed, as in any review. You write to it on claude.ai. | Review, in the open cloud session. | ⇧⌘R | A cloud session that has pushed. |
| Bring home | Makes a worktree on its branch and starts a session there, to go on with the work on this computer. | Bring home, in a cloud session that has pushed. | | A cloud session that has pushed. |
| On Azure DevOps | A cloud session there says how it goes in its commits, so its row works the same. | Run in cloud, in a folder whose origin is on Azure DevOps. | | A token for Azure DevOps in your claude.ai environment. |
| Open a pull request… | Claude drafts the title and the description. Nothing is sent before you press Open pull request. | In a cloud session with a pushed Azure DevOps branch. | ⌘↵ opens it | A cloud session and an Azure DevOps sign-in. |

## Pull requests

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Pull requests by what's next | What to review now, what of yours needs you, what is ready to merge and what waits for others, each with why. | Pull requests in the sidebar. | ⇧⌘P · Space P | An Azure DevOps sign-in. |
| Claude's first read | How many minutes each takes to review, and whether Claude found a likely bug or something worth asking. | The end of a teammate's row; point at the bars. | | An Azure DevOps sign-in, and Claude allowed to read the code. |
| The picked one beside the list | What it does, what is new or in the way, how votes and checks stand, and what to read first. | Click a row. In a narrow window it opens under the row. | L opens · H closes | An Azure DevOps sign-in. |
| To its work item and back | Opens the work item a pull request is for, and from a work item its pull request in the list. | Click the work item beside the list, or a pull request on a work item's page. | Esc comes back | An Azure DevOps sign-in. |
| Find, group and sort | Search by title, number, person or branch, group the list another way, and leave out what you don't want to see. | The field and View, over the list. | / · V · ⇥ steps the tabs | An Azure DevOps sign-in. |
| Next one to review, and sync | Go to the next that waits for you, or read the list from Azure DevOps at once. | In the list, or the sync's own words over it. | N · R | An Azure DevOps sign-in. |
| Stacked pull requests | One that builds on another stands right after it, and says which to review first. | “Review !n first” on a row. | | An Azure DevOps sign-in. |
| Dependency updates together | Review those that passed in one go: each opens when you have voted on the one before. | Review n together, on Dependency updates. | ↵ | An Azure DevOps sign-in. |
| Merge your own | Says who approved and what will happen, and merges once you confirm it. | Merge…, on one that is ready. | M · ⌘↵ merges | An Azure DevOps sign-in. |
| Solve with Claude | Has Claude start on a conflict, a failed build or the comments on a pull request of yours. Nothing is pushed. | Solve with Claude, Find the cause or Draft answers, on your own. | S | An Azure DevOps sign-in. |
| Start review | A teammate's pull request opens as a session of its own, where Claude can only read. | Start review, on a teammate's pull request. | ↵ | An Azure DevOps sign-in. |
| Overview and walkthrough | Claude explains the change in at most eight steps, with the real lines and what is worth asking. | The review's Overview tab. | J K · ↵ · C · S · N | An Azure DevOps sign-in. |
| Files by chapter or folder | Claude's chapters list the files in the order to read them. Folders lists them as they are on disk. | The review's Files tab, and the switch over its list. | / filters · ↑ ↓ ← → · V viewed | An Azure DevOps sign-in. |
| Comment on a pull request | Write on a line, several lines or a few words, or suggest the lines as they should be. Only you see drafts. | + beside a line, or select code and press Comment. | C or ↵ · ⌘G suggests a change | An Azure DevOps sign-in. |
| Claude's suggested comments | Drafts only you see. Add one to your review, change it first, or drop it. | In the review's diffs, at the lines they are about. | N next · A adds · E edits · X drops | An Azure DevOps sign-in. |
| Ask Claude about it | Ask about the whole pull request or the lines you selected, and turn the answer into your comment. | Ask Claude, in a review. | ⌘L · C makes it a comment | An Azure DevOps sign-in. |
| Go to a file, symbol or line | Type a part of a file's name, @ and a function, or : and a line's number. | The key, in a review. | ⌘P · @ · : | An Azure DevOps sign-in. |
| Peek at a definition | See where a name is declared without leaving the line, go there, or list where it is used. | Rest the pointer on a name in the diff. | gd · ↵ goes there · ⇧↵ lists uses | An Azure DevOps sign-in. |
| Motions through the diffs | Go to the next change, thread, suggestion or file, and fold what you have read. | The keys, on the review's Files tab. | ]c ]t ]s ]f · [ back · zc zo · gg G | An Azure DevOps sign-in. |
| Read one chapter | Only that chapter's files show, with what to check in it for you to tick off. | Read this chapter, at the top of the review's right rail. | ⇧C · ]] · [[ | An Azure DevOps sign-in. |
| Context rail and file tree | The rail follows the file you read: why it stands there, where its names are used and its threads. Hide either for more room. | At the sides of the review's diffs. | ⌘\ rail · ⌘B tree | An Azure DevOps sign-in. |
| Zen mode | Everything but the code and one line on top hides, until you want it back. | The key, in a review. | ⇧Z · Space Z | An Azure DevOps sign-in. |
| Settle threads | Reply, resolve or say won't fix, and have Claude say whether a push answers a thread. | The review's Threads tab. | J K · R · X · [ ] | An Azure DevOps sign-in. |
| Compare two pushes | Pick any two and read only what changed between them. | The review's Iterations tab. | F from · T to · ↵ · A all | An Azure DevOps sign-in. |
| Review only what's new | Once you have voted, a new push opens with only what it changed. | Review what's new, on a pull request with a new push. | ↵ · A the whole one | An Azure DevOps sign-in. |
| Finish review | Read your drafts once more, pick a vote and post it all. No vote is picked for you. | Finish review, in the review's head. | ⇧⌘↵ | An Azure DevOps sign-in. |
| Work through comments | Each comment on your own pull request with a next step Claude suggests: fix it in a session, reply or push back. | Work through comments, on your own pull request. | ↵ · N · J K · R replies | An Azure DevOps sign-in. |
| Push fixes, ask for re-review | Pushes what the session committed, then tells every reviewer in one comment you can change first. | When you are done, beside the comments on your own pull request. | ⇧⌘R asks again | An Azure DevOps sign-in. |
| Link it to its work item | Offers to link a session's pull request to the item it is for and to move its tasks. Nothing goes before Send. | A card over that session's message box. Settings › Accounts turns it off. | | An Azure DevOps sign-in, and a session started from an item. |
| Pull requests in ⌘K | Find one by its title or its number and open it. | ! and a number or a word, in ⌘K. | ⌘K, then ! | An Azure DevOps sign-in. |

## Work items

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Connect Azure DevOps | Sign in with a token or the Azure CLI, and pick the team you follow. | Settings › Accounts, or DevOps in the sidebar before you have signed in. | | An Azure DevOps account. |
| My work | Your open items by what their state means, with what needs you on top. | DevOps in the sidebar. | ⇧⌘D · Space D | An Azure DevOps sign-in. |
| The picked item beside its list | Read an item, its tasks and the comment that waits for you without leaving the list. | Click a row, in a window with room for it. | | An Azure DevOps sign-in. |
| A work item's page | Its description, criteria, tasks, discussion and details. A long description folds by its headings. | Open, or double-click a row. | ↵ · → ← unfold and fold · D details | An Azure DevOps sign-in. |
| An item's history | Who changed what and when, with the lines that differ. | The button at the end of the details on its page. | H | An Azure DevOps sign-in. |
| Write in the discussion | A sheet shows all that is sent and who gets an email, before anything goes. | The field on an item's page, beside a list or in Threads. | R · ⌘↵ posts | An Azure DevOps sign-in. |
| Name people and link items | Pick a person, a work item or a pull request from a list as you type. Each goes out as a link. | @, # or ! in a comment on a work item. | @ · # · ! | An Azure DevOps sign-in. |
| Move an item | To another state, the next sprint or the backlog, once you have read what is sent. | Move, or the item's state on its page. | M | An Azure DevOps sign-in. |
| Edit an item's text | Change the title, the description or the criteria, and see the old beside the new before it is sent. | Edit beside each of them, on the item's page. | I | An Azure DevOps sign-in. |
| Check the acceptance criteria | Claude holds each against the item's pull request, and says which are met and by what file. | Check the criteria, on an item's page. | C | An Azure DevOps sign-in, and an item with criteria and an open pull request. |
| Start with Claude | Starts a session on the item. While it is open the button goes to it, and the item's mark shows how it is doing. | On top of the details on an item's page, or in the panel beside a list. | S | An Azure DevOps sign-in. |
| Sprint | What stands still, what moves and what is done in your team's sprint, and how far it is. | The Sprint tab in DevOps. | [ ] other sprints | An Azure DevOps sign-in. |
| The sprint as a board | The tasks in your team's own columns. Move one from its card, once you have read what is sent. | Board, over the sprint. | B · H L columns · J K tasks | An Azure DevOps sign-in. |
| Group and filter the sprint | By progress, person, epic or type, and only yours or only bugs. MoonVane remembers it for each team. | View, on the Sprint tab. | V | An Azure DevOps sign-in. |
| Have Claude suggest tasks | Claude splits an item the way your team splits others. You change them, and Create makes them. | Tasks, on an item without any in a coming sprint. | T · ⌘↵ creates them | An Azure DevOps sign-in. |
| Threads | The discussions that wait for your answer, those where you wait for others, and the quiet ones. | The Threads tab in DevOps. | N next · X not now · PgUp PgDn | An Azure DevOps sign-in. |
| Draft a reply with Claude | Claude writes an answer from the item and its code. Only you see it until you send it. | Draft with Claude, in Threads or on an item's page. | D · E edits | An Azure DevOps sign-in. |
| A long discussion summed up | Claude puts the earlier comments in a few sentences. You can still read them all. | On top of a discussion with more than ten comments, in Threads. | P shows them all | An Azure DevOps sign-in. |
| All items | Every open item of your team's project, with a search that finds done ones too. | The All items tab in DevOps. | / · V | An Azure DevOps sign-in. |
| Stand-up | Claude writes what you did, what you do today and what is in the way, for you to change and copy. | Stand-up, on My work. | U · E edits · C copies | An Azure DevOps sign-in. |
| A failed build on My work | Stands on top with why it failed. Open the log, or fix it in a session. | Under the Needs you group on My work. | L opens it · O the log · S fixes it | An Azure DevOps sign-in. |
| Untouched for over a month | Asks whether an old item is still yours: keep it, move it to the backlog or close it. | The last group on My work; open a row. | L, then Y · B · X | An Azure DevOps sign-in. |
| Work offline | The last read stays, and what you send waits until you are back. You can change it or remove it meanwhile. | The band over the list while you are offline. | W lists what waits | An Azure DevOps sign-in. |
| Work items in ⌘K | Find an item by a word or its number, also one that isn't yours, and open it or start a session on it. | # and a number or a word, in ⌘K. | ⌘K, then # · ⌘↵ starts | An Azure DevOps sign-in. |
| Read again from Azure DevOps | Asks for what shows now, without the wait for the next read. | Try again on a band, or the key in any tab of DevOps. | ⌘R | An Azure DevOps sign-in. |

## Finding things and the keyboard

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Palette | One search over cards, sessions, surfaces, decisions, pull requests, work items, commands and settings. | The search in the title bar. | ⌘K · ⇥ steps the tabs | |
| Every setting in ⌘K | Type a setting's name, and Settings opens on its row. | A setting's name, in ⌘K. | ⌘K | |
| Find in what you look at | Marks every match in a conversation, a diff or an item, also in what is folded, and counts them. | The key in any view. Lists with a field of their own go to that. | ⌘F · ↵ next · ⇧↵ previous | |
| History | Search the titles and words of every past session, its handoffs and its surfaces. | History in More, the menu at the foot of the sidebar. | ⌘Y · Space Y | |
| Reopen a past session | Go on in the same conversation, or in a new one from a copy of it. Archive hides one from the list. | The buttons beside a session in History. | ↵ · ⌘↵ in a new one | |
| Worktrees that stayed | Lists the worktrees that archiving left behind, each with why: files not committed, or a program that runs. | Worktrees kept, over the list in History. | | A worktree that stayed. |
| Decisions | Every surface you answered, found by what you picked, the options, why or your note. | Decisions, over the list in History. | | A surface you have answered. |
| Copy as decision record | Copies a decision as Markdown, for the folder where your repository keeps its own. | Beside a decision in History. | | A surface you have answered. |
| Show a past surface again | Has Claude open a surface from an earlier session in a new one, or in the one you were in last. | Open in a new session, under a surface or a decision in History. | | A session that showed a surface. |
| Shortcuts sheet | Every key, by where it works, with a search over them all. | “shortcuts” in ⌘K, or the key outside a text field. | ? · Space ? | |
| The Space panel | Press it and wait: a panel lists the keys that can follow, for every view and the shown session. | The key outside a text field. | Space | Vim keys on. They are at first. |
| Hints | Puts a letter on everything you can click. Type it to click. | The key outside a text field. | F | Vim keys on. They are at first. |
| Command line | Run a command by a part of its name, or go to a session with “session” and its name. | The key outside a text field. | : · Space : | Vim keys on. They are at first. |
| Mode chip | Says whether your keys type or act: INSERT, NORMAL, VISUAL, SPACE, HINTS or COMMAND. | The left end of the status bar. | | Vim keys on. They are at first. |
| List keys | Go through any list without the mouse: the sidebar, History, pull requests and DevOps. | The keys in a list. | J K · gg G · ↵ | Vim keys on. They are at first. |
| What the status bar said | Lists the messages that went by, the newest first. | Click the words in the status bar. | Space E | |
| Change the Vim keys | Bind the leader, the hints and the command line to other keys, add a way out of text fields, or turn them all off. | Settings › Vim. | | |

## On your iPhone

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Pair a phone | Scan a code, and your iPhone reaches MoonVane on this computer over your own private network. | Settings › Phone › Answer from your phone, then Pair a phone. | | Tailscale on both. |
| What needs you, on the phone | The cards that wait on top and your sessions after them, as they are now. | MoonVane on the phone's Home Screen. | | A paired phone. |
| Answer a card, with Undo | Allow, deny or answer from the phone. The answer waits as long as on the computer, so you can take it back. | A row that needs you, on the phone. | | A paired phone. |
| Read and write to a session | Read its latest turn and send it a message, which waits for the turn to end. | A session's row, on the phone. | | A paired phone. |
| Notifications on the phone | The phone tells you when a card waits and you aren't at the computer. It names the session, never the command. | Turn on, on the card over the phone's list. | | A paired phone. |
| Keep this computer awake | While a session works or waits for you, so your phone reaches it. | Settings › Phone › Keep this computer awake. | | Answer from your phone on. |
| Remove a phone | Ends a phone's access at once, such as when you have lost it. | Remove, beside the phone in Settings › Phone. | | A paired phone. |

## Settings and the app

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Settings | Every setting in one place, with a search over all of them. A change is saved as you make it. | Settings in More, the menu at the foot of the sidebar. | ⌘, · Space , | |
| Accent, density and type | The colour of the buttons, how much fits on screen, how large the text is and which font code has. | Settings › Appearance. | | |
| Light or dark | Switch at once, or have it follow your computer. | The moon in the title bar, or Settings › Appearance. | Space T | |
| Spinner, motion and icon | How the mark moves while a session works, less motion everywhere, and the Dock icon's look. | Settings › Appearance. | | |
| How code shows in reviews | One column or two, the code's size, wrapped lines and the width of a tab, with a diff that follows each pick. | Settings › Code and diffs. | | |
| What opens at launch | New session, the last session or Needs you. MoonVane can also open when you log in. | Settings › General. | | |
| What a session starts with | The model, the effort and the permission mode, shared with Claude Code in your terminal. | Settings › Sessions. | | |
| What counts in Needs you | Whether surfaces, mentions, comments and failed builds join the queue, and how it sorts. | Settings › Needs you & alerts. | | |
| Alerts and quiet hours | Hear when a session finishes too, and set the hours when only the badge changes. | Settings › Needs you & alerts. | | |
| Permission rules | What Claude may run without asking, always asks for or never does, and the folders you trust. Remove any of them here. | Settings › Permissions. | | |
| Projects | The folders Claude Code worked in, each with a model and a mode of its own if you want. | Settings › Projects. | | |
| Your Claude sign-in | The subscription token your sessions run on, checked with Claude Code and kept encrypted. | Settings › Accounts. | | |
| What Claude can read | Keep Claude from the code of your pull requests or from discussions, everywhere or for one repository. | Settings › Accounts. | | An Azure DevOps sign-in. |
| Usage meters | How much of your plan's 5-hour and weekly windows is used, and by which session. | The foot of the sidebar; click for the details. | | |
| A banner at the limit | Says when your sessions go on. You can read, review and answer meanwhile. | Shows by itself. | | |
| Send feedback | Mark what is wrong on a picture of the window, and file it as an issue. | Help › Send feedback…. | ⇧⌘F · Space F | |
| Logs and diagnostics | Shows the log files, or copies versions and the end of the log for a bug report. | Settings › Advanced, or the Help menu. | | |
| Zoom and full screen | Make the whole app larger or smaller from any view. | The View menu. | ⌘+ · ⌘− | |
| A view that couldn't be shown | The rest of the window goes on. Show it again tries once more, and What went wrong has the error. | In the view's place. | | |
| Empty views | A view with nothing in it says what fills it, with the button that does. | Any view with nothing in it. | | |

## Outside the window

| Feature | What it does | Way in | Keys | Needs |
| --- | --- | --- | --- | --- |
| Dock menu | Right-click MoonVane's icon in the Dock to start a session in a folder you used recently. | Right-click the Dock icon. | | A Mac. |
| Status ring in the menu bar | A dot shows while something waits, and its menu answers the cards. | The menu bar. Settings › Needs you & alerts turns it on and off. | | |
| Answer in a panel | A small window with the oldest card, to answer it while MoonVane is minimised. | The status ring's menu. | | |
| A notification that answers | Its buttons are the card's answers, so you can answer without opening MoonVane. | Comes when a card opens while MoonVane is out of sight. Settings › Needs you & alerts turns it on and off. | | |
| Badge, bounce and chime | The app icon counts what waits. On a Mac it can bounce, and a chime can tell you too. | Comes when a card opens while MoonVane is out of sight. Settings › Needs you & alerts has each. | | |
| The next waiting card, from any app | Brings MoonVane forward on the next card that waits, whatever app you are in. | The key in any app. Settings › Keyboard turns it on and off. | ⌥⌘J | |
| moonvane . in a terminal | Opens MoonVane on New session, with the folder your terminal is in. | moonvane and a folder, in a terminal. | | |
| Quit once they are done | Quitting while sessions are busy asks first. MoonVane can wait for them and then quit by itself. | Quit MoonVane while a session works. | | |
