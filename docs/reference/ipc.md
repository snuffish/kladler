# IPC channels

Every channel between MoonVane's pages and the main process. The page reaches them only through the preload's bridge,
`window.moonvane` (`src/preload/preload.cts`, typed in `src/shared/ipc.ts`); main answers in `src/main/main.ts`. Anything that arrives is
checked there, once ([AGENTS.md](../../AGENTS.md#how-to-shape-code), *Parse at the edges*).

`tests/docs/ipc-reference.test.ts` fails when a channel in `src/preload/preload.cts` is missing here, or one here is gone from it,
and when a channel `src/main/main.ts` answers is missing here, or one the preload invokes or sends has no handler in main.

Kinds: **ask** is `invoke`, answered with a value or an error; **tell** is `send`, with no answer; **push** is main
sending to the page, which listens with `on`.

## Sessions

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `sessions:list` | ask | `sessions(fn)` | The sessions main runs, once, as `fn` subscribes. |
| `sessions:changed` | push | `sessions(fn)` | The list again after each change. |
| `session:start` | ask | `start(cwd, mode, model, item, coordinate, worktree)` | Starts a session in a folder main handed out (picked, dropped, recent, from History, or a session's own); resolves with its id, and refuses any other folder. With `coordinate` it resolves with the coordinator of the folder's repository, the one it has or a new one, and the sessions that starts from then on, its queued ones too, get the mode and model. It starts none for a teammate's pull request. With `worktree`, the first message, the session starts in a new worktree of the folder, on a branch named after that ([decision 1601](../decisions/1601-a-session-can-start-in-a-worktree-of-its-own.md)); refused with why when there can't be one, and together with `coordinate`. |
| `session:stop` | ask | `stop(id)` | Stops a session's process. |
| `session:restart` | ask | `restart(id)` | Restarts it, resuming its Claude Code session. |
| `session:conversation` | ask | `conversationOf(id)` | What was said in a session that can't start because its folder is gone, as Claude Code kept it; empty for one without a conversation. |
| `session:unsent` | ask | `unsentOf(id)` | What you wrote to a session that it hadn't been sent when MoonVane last closed, oldest first. |
| `session:keep-unsent` | ask | `keepUnsent(id, messages)` | What a session hasn't been sent now, for main to keep: the messages that wait for its turn to end, and what is left of those that came back as a draft. |
| `session:make-folder` | ask | `makeFolder(id)` | You pressed Make the folder again: puts back the worktree that was removed outside MoonVane, from its branch, and starts the session there. Rejects with why it can't. Only the window may ask it; no coordinator has a tool for it. |
| `session:rename` | ask | `rename(id, title)` | Names a session; the name wins over its own title. |
| `session:archive` | ask | `archive(id, goesOn?)` | Ends a session and takes it off the list (⌘⌫). Answers what became of the worktree MoonVane made for it: removed, with its branch's name, why it stays, or that something else had removed it; null for any other folder, and with `goesOn`, for Back to CLI, which leaves the folder alone. |
| `session:done` | ask | `markDone(id, done)` | Marks a session done or not done (⌘D); main keeps the mark across launches. |
| `session:look` | ask | `look(id)` | Says which session the page shows while it has the focus, or null for none; main counts what changes in a session's folder from when you stop looking at it ([decision 0066](../decisions/0066-looked-at-a-session.md)), and a push that waited for a review session's opening leaves Needs you. |
| `session:works-in` | ask | `worksIn(id)` | Where a coordinator works, for the strip over its view: for each of its folders the branch there, and what kind of place `origin` is (Azure DevOps, GitHub, else its host's name), or why git couldn't be read. |
| `coordinator:add-folder` | ask | `addFolder(id)` | Opens the system's folder picker, and has coordinator `id` work in the repository of the folder you pick too ([decision 0093](../decisions/0093-a-coordinator-works-in-several-repositories.md)). Rejects with why it can't: outside git, a submodule, a repository it works in already or that has a coordinator of its own, or a teammate's pull request. The page names no folder. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:limits` | ask | `limits(fn, onError)` | What coordinators' sessions are held to, once, as `fn` subscribes: how many run at a time, the turns after which a coordinator can't write to one, the dollars of a day and which coordinators have spent them, the share of the 5-hour window past which none starts, whether you raised that for today, and how full the window is once that is reached ([decision 0087](../decisions/0087-a-coordinators-limits-are-held-in-code.md)). |
| `coordinator:limits-changed` | push | `limits(fn, onError)` | The same again after each change. |
| `coordinator:raise` | ask | `raiseForToday()` | Lets coordinators' sessions start up to 90% of the 5-hour window until midnight. Only this page asks it; no tool of a coordinator's does. Rejects when that lets none start. |
| `coordinator:decided` | ask | `decided(fn, onError)` | What each coordinator sent its sessions without asking you, once, as `fn` subscribes: by the coordinator's link, oldest first, with your word and how a Take back went ([decision 0078](../decisions/0078-a-coordinator-acts-only-under-your-word.md)). |
| `coordinator:decided-changed` | push | `decided(fn, onError)` | The same again after each change. |
| `coordinator:take-back` | ask | `takeBack(decision, turn?)` | Takes one of those back. While its session works on the message it takes back nothing and answers with what the turn did so far; asked again with the turn's `since` and whether it is to `stop` or `finish`, it does, unless another turn runs by then. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:rules` | ask | `rules.on(id, fn, onError)` | What coordinator `id` may decide without you, once, as `fn` subscribes: your words for its work, and the standing rules of each repository it works in, with their folder and when each was used ([decision 0092](../decisions/0092-standing-rules-are-yours-alone.md)). |
| `coordinator:rules-changed` | push | `rules.on(id, fn, onError)` | The same again after each change, by the coordinator's session. |
| `coordinator:add-rule` | ask | `rules.add(id, folder, text)` | Adds a standing rule for the repository of `folder`, one of coordinator `id`'s. Rejects with why a text can't be one, and for any other folder. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:remove-rule` | ask | `rules.remove(id, folder, rule)` | Removes one of that repository's. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:landing` | ask | `landing.on(id, fn, onError)` | The orders the sessions of coordinator `id` land in, one for each folder it works in, once, as `fn` subscribes: each session's branch and why it stands there, and whether the order is yours ([decision 0084](../decisions/0084-the-order-to-land-in-comes-from-git.md)). Answers once git has worked the first one out. |
| `coordinator:landing-changed` | push | `landing.on(id, fn, onError)` | The same again after each change, by the coordinator's session. |
| `coordinator:move` | ask | `landing.move(id, session, by)` | Moves a session one place later (1) or earlier (-1), which makes the order yours. Rejects with why it couldn't be kept. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:commit` | ask | `landing.commit(id, session, files)` | You pressed Commit on a row of Landing: commits all that isn't committed in the worktree of `session`, on its branch and under its name. `files` is how many the row had; main refuses another number, a session that works or waits, and an open merge conflict. Pushes nothing. |
| `coordinator:push` | ask | `landing.push(id, shown)` | You pressed Push in this order: pushes the branches of the sessions coordinator `id` has in `shown.folder` to `origin`, one after the other, and none of its other folders', and opens a draft pull request from each where that is in Azure DevOps and you are signed in. `shown` is the folder, order, branches, commits and address the page had, whether it said that pull requests are opened, and which sessions it leaves out; main refuses when any differs, or when a session isn't done ([decision 0088](../decisions/0088-moonvane-pushes-on-your-press.md)). Resolves once all are there or one failed, which its row says. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:notes` | ask | `notes.on(id, fn, onError)` | The notes on each repository coordinator `id` works in, with its folder, once, as `fn` subscribes, read from their files as they are then: by subject, each with the session it came from and when, and the files that can't be read. |
| `coordinator:notes-changed` | push | `notes.on(id, fn, onError)` | The same again after each change of MoonVane's, by the coordinator's session. |
| `coordinator:add-note` | ask | `notes.add(id, folder, subject, text)` | Writes a note of yours on the repository of `folder`. Rejects with why it can't be one. |
| `coordinator:edit-note` | ask | `notes.edit(id, folder, note, text)` | Rewords one, and gives the id it then has. Rejects when its line has changed since. Only the window may ask it; no coordinator has a tool for it. |
| `coordinator:remove-note` | ask | `notes.remove(id, folder, note)` | Removes one. Only the window may ask it; no coordinator has a tool for it. |
| `session:folder` | ask | `folderOf(id)` | What an empty session shows of its folder: the branch, the uncommitted files, how many earlier sessions it has (not the archived ones or those open now), the last one's result and how it ended, and why git or the sessions couldn't be read. |
| `workspaces:list` | ask | `workspaces.on(fn)` | The sidebar's workspaces, once, as `fn` subscribes ([decision 0026](../decisions/0026-workspaces.md)). |
| `workspaces:changed` | push | `workspaces.on(fn)` | The workspaces again after each change. |
| `workspace:move` | ask | `workspaces.move(session, to)` | Moves a session onto a pane's side or middle, into a workspace or along a whole side of it, or into a row of its own. |
| `workspace:activate` | ask | `workspaces.activate(session)` | Shows a session in its pane and focuses it in its workspace. |
| `workspace:pin` | ask | `workspaces.pin(session, on)` | Pins a session's workspace, or takes its pin off. |
| `workspace:resize` | ask | `workspaces.resize(split, ratio)` | Sets a divider, kept between 15% and 85%. |
| `workspace:even` | ask | `workspaces.even(row)` | Gives every split in a workspace an even share. |
| `session:connect` | tell | `connect(id)` | Asks for a message port to a session's process. |
| `session:port` | push | none | The port `session:connect` asked for, or none when main refused. The preload posts it to the page. |
| `folders:pick` | ask | `pickFolder()` | The system's folder picker. |
| `folders:read` | ask | `folderAt(cwd)` | What home shows of a folder before a session runs there, as `session:folder` answers, its repository's coordinator when it has one (the folder it works in there, the mode and model its sessions start with, and how many of them run), and what it says of a new worktree: `brings` (what git ignores there that `.worktreeinclude` names, so a copy goes along), `misses` (what git ignores there and the worktree wouldn't have) or `cant` (why there can't be one), `always` (the project's setting) and `beside` (the open sessions in the same checkout). It also says whether Run in cloud can start from it. Refuses a folder that wasn't picked, dropped or worked in. |
| `cloud:open` | ask | `cloud.start(cwd, task)` | Run in cloud: saves a row for the task, then opens claude.ai in the browser with the task, its brief and the folder's repository filled in, or for one on Azure DevOps how to clone it. Answers with the row's id. Main reads the repository itself, and refuses a folder that wasn't picked, dropped or worked in, or whose origin is neither on GitHub nor on Azure DevOps; where the browser doesn't open, no row is left. |
| `tour:marks` | ask | `tour.marks(fn, onError)` | What the Tour marks features by, once, as `fn` subscribes: the day you first used each, by the feature's id, and the ids its list held when you last closed it. Null while Settings has the marks off. |
| `tour:marks-changed` | push | `tour.marks(fn, onError)` | The same again after each change. |
| `tour:tried` | ask | `tour.tried(id)` | You used the feature with this id; main adds the day, the first time only. Rejects anything that isn't an id: letters a to z, digits and hyphens, at most 60. |
| `tour:closed` | ask | `tour.closed(ids)` | You closed the Tour, whose list held these ids, so none of them is new any more. Rejects as `tour:tried` does. |
| `tour:forget` | ask | `tour.forget()` | Settings › General's Forget: removes the file. |
| `cloud:list` | ask | `cloud.on(fn)` | The saved cloud sessions, newest first, once, as `fn` subscribes ([decision 1546](../decisions/1546-cloud-sessions-show-their-state-from-github.md)). |
| `cloud:changed` | push | `cloud.on(fn)` | The cloud sessions again after each change and each read of GitHub or Azure DevOps. |
| `cloud:show` | ask | `cloud.show(id)` | Opens claude.ai: with the session's task filled in again while nothing is pushed, for a task that was never sent, and after that on the session, or on the list of sessions when its commits don't name its page. |
| `cloud:remove` | ask | `cloud.remove(id)` | Takes a cloud session's row away. The session on claude.ai and its branch stay. |
| `cloud:check` | ask | `cloud.check()` | Reads GitHub or Azure DevOps for every cloud session now: what its branch has, with git in the folder it was opened from. Answers when all are read; a read that fails is on its row. |
| `cloud:work` | ask | `cloud.work(id)` | The files, with their lines, and the commits a cloud session's branch has over the branch it started from, read from the folder's clone as the last read of GitHub left it. Null before the first push and where the start branch isn't known. |
| `cloud:pull` | ask | `cloud.pull(id)` | Opens the cloud session's pull request in the browser. Refuses before it has one, and an address that isn't on the repository's own host, `github.com` or `dev.azure.com`. |
| `cloud:pull-draft` | ask | `cloud.draftPull(id, change)` | Has Claude write the title and description of a pull request from the cloud session's branch, read from the folder's clone. With `change`, it changes the title and description in it as its `asked` says. Sends nothing to the repository. |
| `cloud:pull-open` | ask | `cloud.openPull(id, text)` | Opens a draft pull request on Azure DevOps from the cloud session's branch into the one it started from, as you, with this title and description, and saves it on the row. Refuses, with nothing sent, when the branch has one already; says so when it is open but could not be saved. |
| `cloud:diff` | ask | `cloud.diff(id)` | What Review shows of a cloud session: its branch against where it left the branch it started from, read from the folder's clone. Refuses before the first push and where the start branch isn't known. |
| `cloud:lines` | ask | `cloud.lines(id, blob)` | A file's lines in the cloud session's repository by blob id, for the unchanged lines between hunks. |
| `cloud:folder` | ask | `cloud.findFolder(id)` | Find the folder…: asks in the system's folder picker where the session's folder is now, saves it on every row of that repository opened from the same folder, and reads them. Cancel does nothing. Refuses a folder that doesn't hold the session's repository. |
| `cloud:home` | ask | `cloud.home(id, answer)` | Bring home: makes a worktree in the profile on the cloud session's branch, starts a session in it and saves on the row where and when. Main tells that session what the cloud session did. Answers with its id as `session`; with the session that is open there already, or on its way, when asked again. Where the cloud session isn't done or closed, or your side and origin's both moved on, it does nothing and answers with what to ask as `asks`, until `answer` is `go`, `merge` or `as-is`. Refuses while the folder doesn't have origin's branch, and when the branch is checked out elsewhere. |
| `cloud:get` | ask | `cloud.get(id, merge, into)` | Get them: moves the worktree a cloud session was brought home to forward to what its branch has now. Where both sides moved on it does nothing and answers with how many commits each has that the other lacks; with `merge`, main has the session there merge them, the one named by `into` when its band asked. Answers null once done. Refuses while Claude works in the worktree and when no session is open there. |
| `cloud:leave` | ask | `cloud.leave(id)` | Not now: saves the branch's newest commit on the row as one you know of, so the session here says no more of it until there is another. |
| `cloud:image` | ask | `cloud.image(id, blob)` | A changed picture's bytes in base64, by its blob id now or before. |
| `folders:recent` | ask | `recentFolders()` | Folders Claude Code worked in, newest first. |
| `folders:dropped` | tell | `pathOf(file)` | The folder the user dropped, as the preload hands the page its path, so main knows it. |
| `setup:checks` | ask | `onSetupChecks(fn, onError)` | Home's setup checks, once. |
| `setup:checks-changed` | push | `onSetupChecks(fn, onError)` | Home's setup checks again after sign-in or alert settings change. |
| `launch:open-at` | ask | `openAt()` | Settings › General's Open at launch. |
| `look:spinner` | ask | `onWorkingSpinner(fn, onError)` | Settings › Appearance's Working spinner, once. |
| `look:spinner-changed` | push | `onWorkingSpinner(fn, onError)` | The spinner again after each change. |
| `look:code` | ask | `onCodeLook(fn, onError)` | Settings › Code and diffs, once. |
| `look:code-changed` | push | `onCodeLook(fn, onError)` | Those again after each change. |
| `keys:vim` | ask | `onVimKeys(fn, onError)` | Settings › Vim's settings and the key map (`keys.json`), once. |
| `keys:vim-changed` | push | `onVimKeys(fn, onError)` | Those again after a Vim setting changes or `keys.json` is saved. |
| `claude:default-mode` | ask | `claudeDefaultMode(cwd)` | The mode a folder's Claude Code settings start in; only a folder main handed out. |
| `claude:default-model` | ask | `claudeDefaultModel()` | The model Claude Code's settings pick. |

## Needs you

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `needs-you:get` | ask | `needsYou.onQueue(fn)` | All that Needs you lists, in its order (the sessions' cards, then mentions, failed builds, questions from the chats, pushes, your pull requests with new comments and what coordinators decided), the answers in the outbox and Settings' order, once. The answer panel asks this and nothing else about what waits. |
| `needs-you:queue` | push | `needsYou.onQueue(fn)` | The same again after each change. |
| `needs-you:answer` | ask | `needsYou.answer(sessionId, msg)` | Answers a card now; false when it is gone. |
| `needs-you:hold` | ask | `needsYou.hold(sessionId, msg)` | Puts an answer in the outbox for the Undo window. |
| `needs-you:undo` | ask | `needsYou.undo(cardId)` | Takes an answer back out of the outbox. |
| `needs-you:open` | ask | `needsYou.open(id)` | From the menu-bar panel: the window forward on Needs you, or on the entry `id` in it. |
| `needs-you:jump` | push | `needsYou.onJump(fn)` | Main brought the window forward (⌥⌘J, the menu bar, a notification), for an entry of Needs you, or a session that finished, when it names one. |
| `needs-you:chime` | push | `needsYou.onChime(fn)` | A card started waiting and Settings' Sound asks for a chime. |
| `needs-you:earlier-get` | ask | `needsYou.onEarlier(fn)` | The asks that left the queue, newest first, once (the Earlier list). |
| `needs-you:earlier` | push | `needsYou.onEarlier(fn)` | Them again after one leaves, or learns its session. |

## The sprint

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `sprint:team` | ask | `sprint.onTeam(fn, onError)` | The team you follow, once; none until you pick one. |
| `sprint:team-changed` | push | `sprint.onTeam(fn, onError)` | It again after you pick another, in DevOps or in Settings. |
| `sprint:read` | ask | `sprint.read(id)` | A sprint of the followed team, read from Azure DevOps now, and the names of all of them; the current one for `null`. |
| `sprint:sizes` | ask | `sprint.sizes(ids)` | How many items sprints of the followed team have, and how many are done, for the sprint menu. |
| `sprint:known` | ask | `sprint.known()` | The followed team's current sprint as last read, and when; maybe before this launch. |
| `sprint:teams` | ask | `sprint.teams()` | The teams whose sprint you can follow, yours first with their sprint and size. |
| `sprint:follow` | ask | `sprint.follow(team)` | Follows a team, as Settings › Accounts does. |
| `sprint:looks` | ask | `sprint.onLooks(fn, onError)` | How each team's sprints show, once. |
| `sprint:looks-changed` | push | `sprint.onLooks(fn, onError)` | It again after a change. |
| `sprint:look` | ask | `sprint.look(team, look)` | Remembers how a team's sprints show, from the View menu. |

## Work items

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `work:get` | ask | `work.onChange(fn, onError)` | Your open work items in Azure DevOps, once. |
| `work:changed` | push | `work.onChange(fn, onError)` | Them again after each read, or why it failed. |
| `work:read` | ask | `work.readNow()` | Reads your work items, discussions and failed builds now, unless a read is on its way. |
| `work:stand-up` | ask | `work.standUp()` | Your stand-up since the last workday, written by Claude; its text is null when nothing is there. |
| `work:kept` | ask | `work.onKept(fn, onError)` | The old items you said are still yours, with when each had last changed, once. |
| `work:kept-changed` | push | `work.onKept(fn, onError)` | Them again after a change. |
| `work:keep` | ask | `work.keep(item)` | Keeps an old item until it changes. Kept in the settings; nothing goes to Azure DevOps. |
| `discussions:get` | ask | `discussions.onChange(fn, onError)` | The discussions on work items that concern you, once. |
| `discussions:changed` | push | `discussions.onChange(fn, onError)` | Them again after each read, or why it failed. |
| `discussions:read` | ask | `discussions.readNow()` | Reads them now, unless a read is on its way. |
| `discussions:set-aside` | ask | `discussions.setAside(what)` | Not now to the mention that waits in a discussion, or that taken back. Kept in the profile; nothing goes to Azure DevOps. |
| `outbox:get` | ask | `outbox.onChange(fn, onError)` | The changes to work items you approved while offline, once, in the order they go out. |
| `outbox:changed` | push | `outbox.onChange(fn, onError)` | Them again each time one waits, goes out, is held or is dropped. |
| `outbox:drop` | ask | `outbox.drop(key)` | Drops one that waits, by its key. |
| `outbox:send` | ask | `outbox.send(key)` | Sends one that was held since someone changed its item, if nobody has again. A write to Azure DevOps: only after you were told what changed. |
| `builds:get` | ask | `builds.onChange(fn, onError)` | The failed builds on your branches, with why each failed, once. |
| `builds:changed` | push | `builds.onChange(fn, onError)` | Them again after each read and each cause Claude finds, or why the read failed. |
| `item:known` | ask | `items.known(item)` | One work item as last read, maybe before this launch, and when; or null. |
| `item:read` | ask | `items.read(item)` | One work item with its discussion, tasks, code and attachments, read now. |
| `item:check` | ask | `items.check(item, ask)` | Has Claude hold an opened item's criteria against an open pull request it links, and gives what it found of each. The same asked again joins the one that runs. |
| `item:split` | ask | `items.split(item)` | Has Claude suggest the tasks an item breaks into, from its text and how others in the sprint were split. Creates nothing. |
| `item:history` | ask | `items.history(item, before)` | The last 200 or so saves of an item, newest first, each with who changed what; with `before`, the 200 before that one. |
| `item:draft` | ask | `items.draft(item)` | Has Claude draft your reply to an opened item's discussion, and gives it with the code it goes by. Nothing is sent. |
| `item:sum-up` | ask | `items.sumUp(item, upTo)` | Has Claude sum up an opened item's discussion, up to and with the comment `upTo`; null when Settings has it read none. |
| `item:organizations` | ask | `items.organizations()` | The organizations the sign-in reaches, where the palette looks for an item by its number. |
| `search:find` | ask | `search.find(search)` | The items of the project of the team you follow, newest or last moved first: the open ones, or done ones too, or every item with the words in its title or number. The first 200, and the numbers of the rest. Null until you follow a team; when the sign-in is refused, why. The next one ends the one before. |
| `search:more` | ask | `search.more(project, ids)` | The items with these numbers, at most 200. |
| `item:start` | ask | `items.start(project)` | What a session from a work item of the project, or a build of one of its repositories, starts with: the repository's local checkout in Settings for a build, the folder the last one started in for an item, or null, and whether Claude may read discussions. |
| `item:picture` | ask | `items.picture(organization, src)` | A picture in an item's text as a data URL. Refused for anything but an attachment in that organization, so the sign-in goes nowhere else. |
| `item:comment` | ask | `items.comment(item, reply)` | Adds a comment to the discussion of an item read before, as you, and says whether it arrived, or that it waits for a connection. A write to Azure DevOps: only Send on the sheet that shows it. |
| `item:states` | ask | `items.states(item)` | The states an item read before can go to, and the one it is in, in the order the team's process has them. |
| `item:sprints` | ask | `items.sprints(item)` | Where an item read before can go among the sprints of the team you follow: the one after the current sprint, or the current one when it isn't in that, and the backlog. Empty for an item of another project. |
| `item:move` | ask | `items.move(item, move)` | Moves an item read before to another state or sprint, as you, and says whether Azure DevOps took it or which fields it wants. A write to Azure DevOps: only Send on the sheet that shows it. |
| `item:teammates` | ask | `items.teammates(item)` | The people in the team you follow, who can get the tasks of an item read before. Empty for an item of another project. |
| `item:people` | ask | `items.people(item)` | The people a comment on an item can name, beside those on it: the team you follow, or the project's default team for an item of another project. |
| `item:linkables` | ask | `items.linkables(item, ask)` | What a comment on an item can link: the item (`#`) or pull request (`!`) with a number, in the whole organization. For words, up to 20 items of the item's project that have them, or its 100 newest pull requests. |
| `item:create-tasks` | ask | `items.createTasks(item, tasks)` | Makes tasks under an item read before, as you, one after the other, and says which were made and why the next wasn't. A write to Azure DevOps: only Create on the sheet that shows them. |
| `item:edit` | ask | `items.edit(item, edit)` | Changes the title, description or acceptance criteria of an item read before, as you, and says whether Azure DevOps took it or someone changed the same text. A write to Azure DevOps: only Send on the sheet that shows it. |
| `item:link` | ask | `items.link(item, pull)` | Links a pull request to an item read before, as you, and says whether Azure DevOps took it. A write to Azure DevOps: only Send on the card that shows it. |
| `follows:get` | ask | `follows.onChange(fn)` | What the sessions started from work items offer to do to them, now that their pull requests opened or were merged, once. |
| `follows:changed` | push | `follows.onChange(fn)` | The same, after each change. |
| `follows:answer` | ask | `follows.answer(answer)` | An offer you sent or said Not now to, so it isn't made again. Kept in the profile; nothing goes to Azure DevOps. |

## Review and pull requests

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `review:diff` | ask | `review.diff(sessionId, scope)` | A session's changes in one scope. |
| `review:changed` | ask | `review.changed(sessionId)` | The files a session has changed since it started, without their diffs, for a mockup's Review changes. |
| `review:done` | ask | `review.reviewed(sessionId)` | Moves Since my review to now. |
| `review:newer` | ask | `review.newer(sessionId)` | How many files have changed since Review last read the session's folder. |
| `review:lines` | ask | `review.lines(sessionId, blob)` | A file's lines, for the unchanged lines between hunks. |
| `review:image` | ask | `review.image(sessionId, blob)` | A changed picture's bytes in base64, as it is now or was before. |
| `review:revert` | ask | `review.revert(sessionId, path, hunk)` | Takes one hunk back out of a file. |
| `review:open` | ask | `review.open(sessionId, path, line)` | Opens a file in Antigravity, at a line: a relative path in the session's folder, refused when it leads outside it; an absolute path wherever it is, if it names a file ([decision 0034](../decisions/0034-claude-opens-absolute-paths.md)). |
| `pulls:get` | ask | `pulls.onChange(fn, onError)` | The pull request inbox, once. |
| `pulls:changed` | push | `pulls.onChange(fn, onError)` | The inbox again after each sync. |
| `pulls:sync` | ask | `pulls.syncNow()` | Syncs now, or once more after the sync on its way (Try again, R). |
| `pulls:diff` | ask | `pulls.diff(pull, range?)` | A pull request's files, from Azure DevOps: every change, or from one push to another. |
| `pulls:lines` | ask | `pulls.lines(blob)` | A file's lines in a pull request. |
| `pulls:image` | ask | `pulls.image(blob)` | A changed picture's bytes in base64, from the blobs a pull request's diff kept. |
| `pulls:definitions` | ask | `pulls.definitions(pull, name, path)` | The files of a pull request's commit where a name may be declared, with their text and the lines, searched in MoonVane's clone; or that the clone doesn't have the commit yet. Runs and fetches nothing, takes only an identifier, and a new search rejects the one before. |
| `pulls:threads` | ask | `pulls.threads(pull)` | The comment threads people wrote on it. |
| `pulls:avatar` | ask | `pulls.avatar(avatar)` | A person's picture from Azure DevOps as a data URL, by the name the inbox or a thread gives it. Refused for an organization no pull request in the inbox and no opened work item is from; rejects when Azure DevOps sends no picture. |
| `pulls:reply` | ask | `pulls.reply(pull, reply)` | Your reply in a reviewer's thread on your own pull request, resolving it if asked; posted only on Reply. Rejects with what went out. Refused for a pull request that isn't yours. |
| `pulls:own` | ask | `pulls.own(pull)` | Your own pull request's session, which can edit, in a worktree of MoonVane's clone on a local branch with no remote: a new one or the one it has; its id. Null when Settings has Claude read no code there. Refused for a pull request that isn't yours. |
| `pulls:review` | ask | `pulls.review(pull)` | Start review of a teammate's pull request: the id of its read-only session ([decision 0050](../decisions/0050-review-is-a-read-only-session.md)), the one it has or a new one in its worktree, which may still be starting; null when Settings has Claude read no code in the repository. Refused for your own. |
| `pulls:fix-state` | ask | `pulls.fixState(pull)` | Your own pull request's fix branch against its branch on Azure DevOps, fetched afresh: the commit it is at, the commits to push and how many it lacks; null before a fix starts. |
| `pulls:push` | ask | `pulls.push(pull, head)` | Pushes the fix branch up to `head`, the commit `pulls:fix-state` told of, to the pull request's branch, never forced; rejects when that branch moved since, or when the fix branch no longer has `head`. |
| `pulls:target` | ask | `pulls.target(pull)` | Readies your own pull request's branch for its session to merge the target into: fetches the target, and brings in commits pushed from elsewhere. Answers the ref that has the target; rejects when it is merged there already. Sends nothing to Azure DevOps. |
| `pulls:bring-in` | ask | `pulls.bringIn(pull)` | Merges commits pushed to the pull request's branch from elsewhere into the fix branch; a conflict is undone and rejects. |
| `pulls:re-review` | ask | `pulls.askReReview(pull, text)` | Ask for re-review on your own pull request: one thread that mentions every reviewer, then the text; posted only on Post. |
| `pulls:merge` | ask | `pulls.merge(pull, ask)` | Merges your own pull request in Azure DevOps at the commit you saw, with your choices: squash, delete the branch, close its tasks. Sent only on Merge in the dialog. Answers `merged`, or `merging` when Azure DevOps is still at it; rejects with why it wasn't merged, or that it may have been. Refused for a pull request that isn't yours ([decision 0061](../decisions/0061-merge-from-the-list.md)). |
| `pulls:suggest` | ask | `pulls.suggest(pull)` | Claude's next step for each reviewer's open thread on your own pull request (fix, one-line, answer or push back), why, and a draft reply; read-only, refused when Settings has Claude read no code there. |
| `pulls:comments` | ask | `pulls.onComments(fn, onError)` | The new reviewer comments on your own pull requests, as of the last sync. |
| `pulls:comments-changed` | push | `pulls.onComments(fn, onError)` | The new comments again, after a sync or after you open one of your pull requests. |
| `pulls:seen` | ask | `pulls.seen(pull)` | You opened your own pull request: its comments so far are seen, and Needs you stops listing them. |
| `pulls:read` | ask | `pulls.read(pull)` | You opened the review of your own pull request: Claude's first read of it, with its chapters, comes next and again at each push; nothing is read when Settings has Claude read no code there. Refused for a pull request that isn't yours. |
| `pulls:read-again` | ask | `pulls.readAgain(pull)` | Claude's first read of it again, next in line, after one that failed. Refused when Settings has Claude read no code there. |
| `pulls:push-read` | ask | `pulls.pushRead(pull, range)` | Claude's read-only read of one push against an earlier one: what it changed, and whether it answers each open thread. |
| `pulls:iterations` | ask | `pulls.iterations(pull)` | Its pushes, oldest first: who and when, the commits, how many files each changed, and the one your vote was on. |
| `pulls:post` | ask | `pulls.post(pull, comments, settles, vote, at)` | Posts your comments, the threads you resolved or marked won't fix, and your vote; once all of it is out, the review's session is marked done. `at` names the push the window shows. When there is a newer one the window hasn't told you of, nothing is posted, and the answer says what was pushed and where each comment goes. |
| `pulls:posted` | ask | `pulls.posted()` | What of the reviews you posted is in Azure DevOps while the window may still have it as drafts, and what is unsure, after a quit or a crash; the window drops those drafts before it first shows. |
| `pulls:posted-put-away` | ask | `pulls.postedPutAway()` | Your drafts are kept without what went out: writes the page's storage to disk and forgets the reviews that `pulls:posted` tells of. |
| `pulls:viewed` | ask | `pulls.viewed(pull)` | The files you marked viewed in a pull request, each with the version you saw. |
| `pulls:mark-viewed` | ask | `pulls.markViewed(pull, files, on)` | Marks files of it viewed, or not any more; the inbox's count follows. Rejects when it couldn't be kept for the next launch. |
| `pulls:open-file` | ask | `pulls.openFile(repoKey, path, line)` | Opens a file in a repository's local checkout in Antigravity, at a line; refused when no checkout is set or the path leads outside it. |
| `pulls:repo-checkouts` | ask | `pulls.onRepoCheckouts(fn, onError)` | Configured local checkout folders for Azure DevOps repositories, once. |
| `pulls:repo-checkouts-changed` | push | `pulls.onRepoCheckouts(fn, onError)` | Those checkouts again after Settings › Accounts changes one. |
| `pulls:session-target` | ask | `pulls.sessionTarget(sessionId)` | The pushed non-default Azure DevOps branch a local session can open a draft pull request from, or null when ineligible or one is already open. |
| `pulls:session-open` | ask | `pulls.openSessionPull(sessionId, text)` | Opens a draft pull request on Azure DevOps from a local session's pushed branch, as you; posted only on Open pull request in the sheet. |

## Handoffs

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `handoff:write` | ask | `handoff.write(sessionId)` | Writes a handoff from a session into its repository's `docs/handoffs/`; resolves with it as saved. |
| `handoff:save` | ask | `handoff.save(file, outline)` | Saves the handoff sheet's edits over the outline of a file `handoff:write` made since launch, keeping MoonVane's checks; resolves with it as saved. |
| `handoff:read` | ask | `handoff.read(file)` | A handoff main wrote since launch or a session started from, read back for the banner's Open. |
| `handoff:start` | ask | `handoff.start(file, mode, model)` | Starts a fresh session from a file `handoff:write` made since launch, or one a plan's phase wrote (History's Start again, outside the plan's run), linked to it; resolves with its id and the first message to send. |
| `handoff:ask` | ask | `handoff.ask(from, question)` | Asks a read-only fork of the Claude Code session `from` one question, in the folder its own transcript names; resolves with the answer, and the session stays as it was. |
| `plan:open` | ask | `plan.open(cwd)` | The folder's plans with a phase left to do (`docs/plan.md`, `plan.md` and `docs/plans/*.md`), each with its next phase. Only in a folder main handed out. |
| `plan:run` | ask | `plan.run(cwd, mode, model, item, file)`, `plan.runIn(session, file)` | Run as phases: starts a session, for the work item if there is one, on the plan's first phase not done: the `file` that `plan:open` lists, one the user picks when it is null, or without it `docs/plan.md`, else `plan.md`, else one the user picks; resolves with the session and its first message, or null when the user cancels. Only in a folder main handed out. With `session` it starts none: that open session, not read-only and not stopped, runs the phase in its own folder, and the window sends it the message; refused while another open session still works on that phase. |
| `plan:save` | ask | `plan.save(cwd, draft, file)` | Saves the New plan sheet's plan as a new file in the folder's `docs/plans/`, kept out of git, or over `file` if this saved it since launch; resolves with the file. Only in a folder main handed out. |
| `plan:ending` | ask | `plan.ending(cwd)` | What follows a phase of a plan in a folder: Settings › Sessions' At the end of a phase, and whether the folder is in a git repository, which a handoff needs. |
| `plan:draft` | ask | `plan.draft(cwd, goal)` | Has Claude read the folder, read-only, and split the goal into a plan: a name and phases with steps, not a file yet. Resolves with null when it was cancelled or a newer draft took its place. Only in a folder main handed out. |
| `plan:change` | ask | `plan.change(cwd, draft, asked)` | Has Claude change a plan that is no file yet as asked, read-only; resolves with the whole plan and a sentence on what it did, or null as `plan:draft` does. Only in a folder main handed out. |
| `plan:draft-cancel` | ask | `plan.cancelDraft()` | Stops the draft or change under way and its Claude Code process; does nothing without one. |
| `plan:get` | ask | `plan.watch(id, fn)` | A session's plan run as its plan strip shows it, once, as `fn` subscribes; null when it runs none. |
| `plan:changed` | push | `plan.watch(id, fn)` | A session's plan run again after each edit to its plan file. |
| `plan:stop` | ask | `plan.stop(id)` | Stop on the banner of a phase started on its own: drops that session's phase from its plan run, putting back the record it took over, then archives the session. Refused when the phase was run in a session that was already open. |
| `plan:unqueued` | ask | `plan.unqueued(id, text)` | The user deleted a message from a session's queue. When it was the message of the phase the session runs, `phase_done` counts once the next message goes to Claude. |
| `phase:get` | ask | `plan.onPhaseDone(id, fn)` | The last phase a session ended with MoonVane's checks, once, as `fn` subscribes; null before any. |
| `phase:done` | push | `plan.onPhaseDone(id, fn)` | A session's phase ended (its plan file ticks it), with MoonVane's checks; null once the session runs another phase. |
| `phase:next` | push | `plan.onPhaseNext(fn)` | What follows a phase's end, by Settings' At the end of a phase: open the handoff sheet, the next phase started on its own with its first message, the open session that already runs it, or why that failed. |

## History, usage and feedback

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `history:list` | ask | `history.list()` | Past Claude Code sessions, each with its screen and decision counts and its repository; a review session is named after its pull request, with where that is while it is in the inbox. |
| `history:screens` | ask | `history.screens()` | Screens past sessions made. |
| `history:decisions` | ask | `history.decisions()` | The surfaces answered in past sessions, each with what was decided. |
| `history:search` | ask | `history.search(query, ids)` | Sessions whose transcript holds a query. |
| `history:preview` | ask | `history.preview(sessionId)` | One past session's preview. |
| `history:archived` | ask | `history.archived()` | The past sessions archived in History. |
| `history:archive` | ask | `history.archive(sessionId, archived)` | Archives or restores one. |
| `history:reopen` | ask | `history.reopen(sessionId)` | Reopens a past session in place; a review session's goes to its pull request's one session, and fails once the pull request has left the inbox. |
| `history:bring-back` | ask | `history.bringBack(sessionId)` | Puts back the worktree that archiving a session removed, before Back to CLI copies a command that goes there; does nothing for any other folder. |
| `history:kept` | ask | `history.kept()` | Why each worktree MoonVane made is still there with no session in it, by the last session that worked there. |
| `history:continue` | ask | `history.continueFrom(sessionId)` | Continues it in a new session; refuses a review session, since a pull request has one. |
| `history:plans` | ask | `history.plans()` | Plans run as phases, each phase's session, tokens and handoff. |
| `usage:days` | ask | `spendByDay()` | Spend per day, for the usage popover. |
| `usage:warning` | ask | `onUsageWarning(fn, onError)` | Settings' usage warning level, once. |
| `usage:warning-changed` | push | `onUsageWarning(fn, onError)` | The level again after each change. |
| `handoff:at` | ask | `onHandoffAt(fn, onError)` | Settings › Sessions' Suggest a handoff at, once. |
| `handoff:at-changed` | push | `onHandoffAt(fn, onError)` | It again after each change. |
| `drawing:ended` | push | `onDrawingEnded(fn)` | A [drawing with code](dsl-surfaces.md#drawings-with-code) ended: the host of its address, and why. Main ended it for its memory (`memory`) or for keeping a core busy (`busy`), for slowing the window (`slow`) or for a page it put inside itself (`frame`), or its process crashed (`crashed`). `{ left }` holds the address it tried to go to. |
| `drawing:ask-frames` | push | none | Main asks, once a second while drawings with code run, how fast the window's frames come. The preload answers by itself. |
| `drawing:frames` | tell | none | The answer: how many milliseconds a frame takes, or null when the window hasn't the focus or its page is busy itself. |
| `feedback:open` | push | `feedback.onOpen(fn)` | Send feedback was asked for: the frozen window's picture and where it saves. |
| `feedback:send` | ask | `feedback.send(report)` | Saves the feedback and files its issue. |
| `feedback:ask` | tell | `feedback.ask()` | Asks for Send feedback from the page (Space f), as the Help menu does. |
| `surface:save-template` | ask | `saveTemplate(cwd, dsl)` | Saves a surface as a new `.kdl` file in `.moonvane/surfaces/` of a folder main handed out, and resolves with its path there. Refuses source with an error, and never writes over a file. |

## Window and Settings

| Channel | Kind | Bridge | Does |
| --- | --- | --- | --- |
| `quit:get` | ask | `quit.onChange(fn)` | What ⌘Q asks while sessions are busy, once, as `fn` subscribes; null while it asks nothing. |
| `quit:changed` | push | `quit.onChange(fn)` | The same after each change: the busy sessions, what you allowed there that hasn't left yet, and whether MoonVane asks or waits for them. |
| `quit:answer` | ask | `quit.answer(to)` | Your answer: `stay`, `now`, or `later`, once they are done. |
| `errors:get` | ask | `errors.onChange(fn)` | Active runtime errors buffered in main, once, as `fn` subscribes. |
| `errors:changed` | push | `errors.onChange(fn)` | The active runtime errors again after one arrives or is dismissed. |
| `errors:dismiss` | ask | `errors.dismiss(id)` | Dismisses one runtime error banner by id. |
| `view:failed` | ask | `viewFailed(view, text)` | Puts a view that couldn't be drawn in main's log, with its error, and resolves with the id it has there. The window and the answer panel may ask it. |
| `settings:open` | push | `settings.onOpen(fn)` | The application menu's Settings… was chosen, so the window shows Settings. Every other way there stays in the page. |
| `tour:open` | push | `onOpenTour(fn)` | The Help menu's Tour was chosen, so the window shows the Tour. Every other way there stays in the page. |
| `theme:toggle` | ask | `toggleTheme()` | Flips the theme to the one not showing and saves it. |
| `window:control` | ask | `controlWindow(action)` | Closes, minimises or toggles maximise on the main window, for platforms where MoonVane draws the traffic lights. |
| `settings:get` | ask | `settings.onChange(fn)` | The settings, once. |
| `settings:changed` | push | `settings.onChange(fn)` | The settings again after each change. |
| `settings:set` | ask | `settings.set`, `zoom`, `removeRule`, `forgetFolder`, `neverRead`, `readAgain`, `follow`, `clearRepoCheckout`, `resetKeyMap` | Changes one setting; main checks each change. `zoom` steps `textSize` `in` or `out`, or puts it back with `reset`. Settings › Vim's `leaderKey`, `hintKey` and `commandKey` rebind a key in `keys.json`, and `resetKeys` puts it back to its defaults. |
| `settings:open-keys` | ask | `settings.openKeyMap()` | Opens `keys.json` in the system's editor, writing the keys as they are first when there is no file. |
| `settings:effort` | ask | `settings.effort()` | The effort Claude Code keeps for the default model, that model's name and the efforts it takes, for Sessions. |
| `settings:repos` | ask | `settings.repos()` | The repositories of the inbox's pull requests, your failed builds and the pull requests that the work items you opened link, for Accounts' per-repo opt out and local checkouts. |
| `settings:pick-repo-checkout` | ask | `settings.pickRepoCheckout(key)` | Opens the system folder picker to set the local checkout folder for an Azure DevOps repository; null when canceled. |
| `settings:projects` | ask | `settings.projects()` | Folders Claude Code worked in, with their own model and mode. |
| `settings:set-project` | ask | `settings.setProject(path, key, value)` | Sets a project's own model or mode, or with `newWorktree` whether its repository's new sessions start in a new worktree. |
| `settings:reveal-logs` | ask | `settings.revealLogs()` | Shows the log folder. |
| `settings:copy-diagnostics` | ask | `settings.copyDiagnostics()` | Copies the diagnostics. |
| `settings:about` | ask | `settings.about()` | The system's About panel. |
| `claude:account` | ask | `settings.claude.account()` | Who the active Claude subscription token signs in as, asked of Claude Code. |
| `claude:set-token` | ask | `settings.claude.setToken(token)` | Checks a pasted `claude setup-token` live with Claude Code, then encrypts and keeps it in `claude-token.json`. |
| `claude:clear-token` | ask | `settings.claude.clearToken()` | Removes `claude-token.json`, falling back to `~/.claude/settings.api-key.json` when present. |
| `devops:account` | ask | `settings.devOps.account()` | The Azure DevOps sign-in and how its last sync went. |
| `devops:sign-in` | ask | `settings.devOps.signIn(signIn)` | Signs in with a token and its organization, or the Azure CLI. |
| `devops:sign-out` | ask | `settings.devOps.signOut(drops)` | Signs out. While changes you approved still wait to go out it only says how many, unless `drops` is that many. |
| `devops:teams` | ask | `settings.devOps.teams()` | The teams whose sprint you can follow, yours first with their sprint and size. |
| `phone:get` | ask | `settings.phone.onChange(fn)` | Settings › Phone's steps, the code that is shown and the paired phones, once. Only for the main window's page, as are all `phone:`, `settings:`, `claude:` account and `devops:` account channels. |
| `phone:changed` | push | `settings.phone.onChange(fn)` | The same again after each change. |
| `phone:look` | ask | `settings.phone.look()` | Looks at Tailscale and the address again. |
| `phone:offer` | ask | `settings.phone.offer()` | Shows a new code that pairs one phone within two minutes; rejects while the address doesn't work. |
| `phone:withdraw` | ask | `settings.phone.withdraw()` | Ends the code that is shown. |
| `phone:remove` | ask | `settings.phone.remove(id)` | Forgets a paired phone; its next request is refused. |
| `phone:open-tailscale` | ask | `settings.phone.openTailscale()` | Opens Tailscale's download page, or the one that turns on HTTPS for your devices, in the browser. |
