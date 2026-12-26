// MoonVane's preload for its page. A sandboxed preload is CommonJS and can require only Electron, so the channel
// names are written here and in main.ts alike; the smoke test fails if they differ. The bridge's type is src/shared/ipc.ts.

import electron = require("electron");

import type { DrawingEnd, MoonVaneBridge } from "../shared/ipc.js";
import type { Landing } from "../shared/landing.js";
import type { FolderNotes } from "../shared/notes.js";
import type { Rules } from "../shared/rules.js";

const { ipcRenderer, webUtils } = electron;

type PullKey = Parameters<MoonVaneBridge["pulls"]["own"]>[0];

const pullKey = ({ organization, repositoryId, id }: PullKey): PullKey => ({ organization, repositoryId, id });

type SubscribeHandlers<P extends unknown[], R> = {
  args?: unknown[];
  onPush: (...args: P) => void;
  onInitial: (reply: R) => void;
  filter?: (...args: P) => boolean;
  onError?: ((err: Error) => void) | undefined;
};

function subscribe<T>(
  pushChannel: string,
  getChannel: string,
  fn: (value: T) => void,
  onError?: (err: Error) => void,
): () => void;
function subscribe<P extends unknown[], R>(
  pushChannel: string,
  getChannel: string,
  handlers: SubscribeHandlers<P, R>,
): () => void;
function subscribe(
  pushChannel: string,
  getChannel: string,
  fnOrHandlers: ((value: never) => void) | SubscribeHandlers<never[], never>,
  maybeOnError?: (err: Error) => void,
): () => void {
  const handlers: SubscribeHandlers<never[], never> =
    typeof fnOrHandlers === "function"
      ? {
          onPush: (value: never) => fnOrHandlers(value),
          onInitial: fnOrHandlers,
          onError: maybeOnError,
        }
      : fnOrHandlers;

  // The first reply is stale once a matching push has come, and unwanted after unsubscribing.
  let current = true;
  const listener = (_e: unknown, ...pushArgs: unknown[]) => {
    const args = pushArgs as never[];
    if (handlers.filter && !handlers.filter(...args)) return;
    current = false;
    handlers.onPush(...args);
  };
  ipcRenderer.on(pushChannel, listener);
  ipcRenderer.invoke(getChannel, ...(handlers.args ?? [])).then(
    (reply: unknown) => {
      if (current) handlers.onInitial(reply as never);
    },
    (err: unknown) => {
      if (!current) return;
      if (handlers.onError) handlers.onError(err instanceof Error ? err : new Error(String(err)));
      else console.error(`IPC ${getChannel} failed:`, err);
    },
  );
  return () => {
    current = false;
    ipcRenderer.off(pushChannel, listener);
  };
}

const bridge: MoonVaneBridge = {
  tour: {
    marks: (fn, onError) => subscribe("tour:marks-changed", "tour:marks", fn, onError),
    tried: (id) => ipcRenderer.invoke("tour:tried", id),
    closed: (ids) => ipcRenderer.invoke("tour:closed", ids),
    forget: () => ipcRenderer.invoke("tour:forget"),
  },
  connect: (id) => ipcRenderer.send("session:connect", id),
  sessions: (fn) => subscribe("sessions:changed", "sessions:list", fn),
  start: (cwd, mode, model, item, coordinate, worktree) =>
    ipcRenderer.invoke("session:start", {
      cwd,
      mode: mode ?? null,
      model: model ?? null,
      item: item ?? null,
      coordinate: coordinate ?? false,
      worktree: worktree ?? null,
    }),
  pathOf: (file) => {
    const path = webUtils.getPathForFile(file);
    // Main starts sessions only in folders it knows: this is how it learns of one the user dropped.
    if (path) ipcRenderer.send("folders:dropped", path);
    return path;
  },
  filePath: (file) => webUtils.getPathForFile(file),
  stop: (id) => ipcRenderer.invoke("session:stop", id),
  restart: (id) => ipcRenderer.invoke("session:restart", id),
  conversationOf: (id) => ipcRenderer.invoke("session:conversation", id),
  unsentOf: (id) => ipcRenderer.invoke("session:unsent", id),
  keepUnsent: (id, messages) => ipcRenderer.invoke("session:keep-unsent", { id, messages }),
  makeFolder: (id) => ipcRenderer.invoke("session:make-folder", id),
  rename: (id, title) => ipcRenderer.invoke("session:rename", { id, title }),
  archive: (id, goesOn) => ipcRenderer.invoke("session:archive", id, goesOn),
  markDone: (id, done) => ipcRenderer.invoke("session:done", { id, done }),
  look: (id) => ipcRenderer.invoke("session:look", id),
  worksIn: (id) => ipcRenderer.invoke("session:works-in", id),
  limits: (fn, onError) => subscribe("coordinator:limits-changed", "coordinator:limits", fn, onError),
  addFolder: (id) => ipcRenderer.invoke("coordinator:add-folder", id),
  raiseForToday: () => ipcRenderer.invoke("coordinator:raise"),
  decided: (fn, onError) => subscribe("coordinator:decided-changed", "coordinator:decided", fn, onError),
  takeBack: (decision, turn) => ipcRenderer.invoke("coordinator:take-back", { decision, turn }),
  rules: {
    on: (id, fn, onError) =>
      subscribe("coordinator:rules-changed", "coordinator:rules", {
        args: [id],
        onPush: (_of: string, rules: Rules) => fn(rules),
        onInitial: fn,
        filter: (of) => of === id,
        onError,
      }),
    add: (id, folder, text) => ipcRenderer.invoke("coordinator:add-rule", { id, folder, text }),
    remove: (id, folder, rule) => ipcRenderer.invoke("coordinator:remove-rule", { id, folder, rule }),
  },
  landing: {
    on: (id, fn, onError) =>
      subscribe("coordinator:landing-changed", "coordinator:landing", {
        args: [id],
        onPush: (_of: string, landings: Landing[]) => fn(landings),
        onInitial: fn,
        filter: (of) => of === id,
        onError,
      }),
    move: (id, session, by) => ipcRenderer.invoke("coordinator:move", { id, session, by }),
    push: (id, shown) => ipcRenderer.invoke("coordinator:push", { id, shown }),
    commit: (id, session, files) => ipcRenderer.invoke("coordinator:commit", { id, session, files }),
  },
  notes: {
    on: (id, fn, onError) =>
      subscribe("coordinator:notes-changed", "coordinator:notes", {
        args: [id],
        onPush: (_of: string, notes: FolderNotes[]) => fn(notes),
        onInitial: fn,
        filter: (of) => of === id,
        onError,
      }),
    add: (id, folder, subject, text) => ipcRenderer.invoke("coordinator:add-note", { id, folder, subject, text }),
    edit: (id, folder, note, text) => ipcRenderer.invoke("coordinator:edit-note", { id, folder, note, text }),
    remove: (id, folder, note) => ipcRenderer.invoke("coordinator:remove-note", { id, folder, note }),
  },
  folderOf: (id) => ipcRenderer.invoke("session:folder", id),
  folderAt: (cwd) => ipcRenderer.invoke("folders:read", cwd),
  cloud: {
    on: (fn, onError) => subscribe("cloud:changed", "cloud:list", fn, onError),
    start: (cwd, task) => ipcRenderer.invoke("cloud:open", { cwd, task }),
    show: (id) => ipcRenderer.invoke("cloud:show", id),
    remove: (id) => ipcRenderer.invoke("cloud:remove", id),
    check: () => ipcRenderer.invoke("cloud:check"),
    findFolder: (id) => ipcRenderer.invoke("cloud:folder", id),
    work: (id) => ipcRenderer.invoke("cloud:work", id),
    pull: (id) => ipcRenderer.invoke("cloud:pull", id),
    draftPull: (id, change) => ipcRenderer.invoke("cloud:pull-draft", id, change),
    openPull: (id, text) => ipcRenderer.invoke("cloud:pull-open", id, text),
    diff: (id) => ipcRenderer.invoke("cloud:diff", id),
    lines: (id, blob) => ipcRenderer.invoke("cloud:lines", id, blob),
    image: (id, blob) => ipcRenderer.invoke("cloud:image", id, blob),
    home: (id, answer) => ipcRenderer.invoke("cloud:home", id, answer),
    get: (id, merge, into) => ipcRenderer.invoke("cloud:get", id, merge, into),
    leave: (id) => ipcRenderer.invoke("cloud:leave", id),
  },
  workspaces: {
    on: (fn, onError) => subscribe("workspaces:changed", "workspaces:list", fn, onError),
    move: (session, to) => ipcRenderer.invoke("workspace:move", { session, to }),
    activate: (session) => ipcRenderer.invoke("workspace:activate", session),
    pin: (session, on) => ipcRenderer.invoke("workspace:pin", { session, on }),
    resize: (split, ratio) => ipcRenderer.invoke("workspace:resize", { split, ratio }),
    even: (row) => ipcRenderer.invoke("workspace:even", row),
  },
  pickFolder: () => ipcRenderer.invoke("folders:pick"),
  recentFolders: () => ipcRenderer.invoke("folders:recent"),
  onSetupChecks: (fn, onError) => subscribe("setup:checks-changed", "setup:checks", fn, onError),
  openAt: () => ipcRenderer.invoke("launch:open-at"),
  claudeDefaultMode: (cwd) => ipcRenderer.invoke("claude:default-mode", cwd),
  claudeDefaultModel: () => ipcRenderer.invoke("claude:default-model"),
  needsYou: {
    onQueue(fn) {
      type Queue = Parameters<typeof fn>;
      // The pushes only say what changed after this; the current queue comes first.
      return subscribe("needs-you:queue", "needs-you:get", {
        onPush: (...queue: Queue) => fn(...queue),
        onInitial: (q: { waiting: Queue[0]; sending: Queue[1]; order?: Queue[2] }) => fn(q.waiting, q.sending, q.order),
      });
    },
    answer: (sessionId, msg) => ipcRenderer.invoke("needs-you:answer", sessionId, msg),
    hold: (sessionId, msg) => ipcRenderer.invoke("needs-you:hold", sessionId, msg),
    undo: (cardId) => ipcRenderer.invoke("needs-you:undo", cardId),
    open: (cardId) => ipcRenderer.invoke("needs-you:open", cardId),
    onJump(fn) {
      const listener = (_e: unknown, cardId: string | null) => fn(cardId);
      ipcRenderer.on("needs-you:jump", listener);
      return () => ipcRenderer.off("needs-you:jump", listener);
    },
    onChime(fn) {
      const listener = () => fn();
      ipcRenderer.on("needs-you:chime", listener);
      return () => ipcRenderer.off("needs-you:chime", listener);
    },
    onEarlier: (fn) => subscribe("needs-you:earlier", "needs-you:earlier-get", fn),
  },
  toggleTheme: () => ipcRenderer.invoke("theme:toggle"),
  controlWindow: (action) => ipcRenderer.invoke("window:control", action),
  history: {
    list: () => ipcRenderer.invoke("history:list"),
    screens: () => ipcRenderer.invoke("history:screens"),
    decisions: () => ipcRenderer.invoke("history:decisions"),
    search: (query, ids) => ipcRenderer.invoke("history:search", { query, ids }),
    preview: (sessionId) => ipcRenderer.invoke("history:preview", sessionId),
    archived: () => ipcRenderer.invoke("history:archived"),
    archive: (sessionId, archived) => ipcRenderer.invoke("history:archive", { id: sessionId, archived }),
    reopen: (sessionId) => ipcRenderer.invoke("history:reopen", sessionId),
    continueFrom: (sessionId) => ipcRenderer.invoke("history:continue", sessionId),
    bringBack: (sessionId) => ipcRenderer.invoke("history:bring-back", sessionId),
    plans: () => ipcRenderer.invoke("history:plans"),
  },
  spendByDay: () => ipcRenderer.invoke("usage:days"),
  onUsageWarning: (fn, onError) => subscribe("usage:warning-changed", "usage:warning", fn, onError),
  onHandoffAt: (fn, onError) => subscribe("handoff:at-changed", "handoff:at", fn, onError),
  onWorkingSpinner: (fn, onError) => subscribe("look:spinner-changed", "look:spinner", fn, onError),
  onCodeLook: (fn, onError) => subscribe("look:code-changed", "look:code", fn, onError),
  onVimKeys: (fn, onError) => subscribe("keys:vim-changed", "keys:vim", fn, onError),
  onOpenTour(fn) {
    openTour = fn;
    if (tourAsked) fn();
    tourAsked = false;
    return () => {
      openTour = null;
    };
  },
  onDrawingEnded(fn) {
    const listener = (_e: unknown, host: string, why: DrawingEnd) => fn(host, why);
    ipcRenderer.on("drawing:ended", listener);
    return () => ipcRenderer.off("drawing:ended", listener);
  },
  feedback: {
    onOpen(fn) {
      const listener = (_e: unknown, shot: string, folder: string, repo: string) => fn(shot, folder, repo);
      ipcRenderer.on("feedback:open", listener);
      return () => ipcRenderer.off("feedback:open", listener);
    },
    send: (report) => ipcRenderer.invoke("feedback:send", report),
    ask: () => ipcRenderer.send("feedback:ask"),
  },
  sprint: {
    onTeam: (fn, onError) => subscribe("sprint:team-changed", "sprint:team", fn, onError),
    read: (id) => ipcRenderer.invoke("sprint:read", id),
    sizes: (ids) => ipcRenderer.invoke("sprint:sizes", ids),
    known: () => ipcRenderer.invoke("sprint:known"),
    teams: () => ipcRenderer.invoke("sprint:teams"),
    follow: (team) => ipcRenderer.invoke("sprint:follow", team),
    onLooks: (fn, onError) => subscribe("sprint:looks-changed", "sprint:looks", fn, onError),
    look: (team, look) => ipcRenderer.invoke("sprint:look", team, look),
  },
  work: {
    onChange: (fn, onError) => subscribe("work:changed", "work:get", fn, onError),
    readNow: () => ipcRenderer.invoke("work:read"),
    standUp: (since) =>
      since === undefined ? ipcRenderer.invoke("work:stand-up") : ipcRenderer.invoke("work:stand-up", since),
    onKept: (fn, onError) => subscribe("work:kept-changed", "work:kept", fn, onError),
    keep: (item) => ipcRenderer.invoke("work:keep", item),
  },
  builds: {
    onChange: (fn, onError) => subscribe("builds:changed", "builds:get", fn, onError),
  },
  discussions: {
    onChange: (fn, onError) => subscribe("discussions:changed", "discussions:get", fn, onError),
    readNow: () => ipcRenderer.invoke("discussions:read"),
    setAside: (what) => ipcRenderer.invoke("discussions:set-aside", what),
  },
  outbox: {
    onChange: (fn, onError) => subscribe("outbox:changed", "outbox:get", fn, onError),
    drop: (key) => ipcRenderer.invoke("outbox:drop", key),
    send: (key) => ipcRenderer.invoke("outbox:send", key),
  },
  items: {
    known: (item) => ipcRenderer.invoke("item:known", item),
    read: (item) => ipcRenderer.invoke("item:read", item),
    split: ({ organization, id }) => ipcRenderer.invoke("item:split", { organization, id }),
    check: ({ organization, id }, ask) => ipcRenderer.invoke("item:check", { organization, id, ...ask }),
    history: ({ organization, id }, before) => ipcRenderer.invoke("item:history", { organization, id, before }),
    draft: ({ organization, id }, anyway) =>
      ipcRenderer.invoke("item:draft", { organization, id, ...(anyway && { anyway: true }) }),
    sumUp: ({ organization, id }, upTo) => ipcRenderer.invoke("item:sum-up", { organization, id, upTo }),
    organizations: () => ipcRenderer.invoke("item:organizations"),
    picture: (organization, src) => ipcRenderer.invoke("item:picture", { organization, src }),
    start: ({ organization, project, repositoryId }) =>
      ipcRenderer.invoke("item:start", { organization, project, repositoryId }),
    comment: (item, reply) =>
      ipcRenderer.invoke("item:comment", { organization: item.organization, id: item.id, ...reply }),
    states: ({ organization, id }) => ipcRenderer.invoke("item:states", { organization, id }),
    sprints: ({ organization, id }) => ipcRenderer.invoke("item:sprints", { organization, id }),
    move: ({ organization, id }, move) => ipcRenderer.invoke("item:move", { organization, id, ...move }),
    teammates: ({ organization, id }) => ipcRenderer.invoke("item:teammates", { organization, id }),
    people: ({ organization, id }) => ipcRenderer.invoke("item:people", { organization, id }),
    linkables: ({ organization, id }, { sign, query }) =>
      ipcRenderer.invoke("item:linkables", { organization, id, sign, query }),
    createTasks: ({ organization, id }, tasks) =>
      ipcRenderer.invoke("item:create-tasks", { organization, id, ...tasks }),
    edit: ({ organization, id }, edit) => ipcRenderer.invoke("item:edit", { organization, id, ...edit }),
    link: ({ organization, id }, { projectId, repositoryId, id: number }) =>
      ipcRenderer.invoke("item:link", { organization, id, pull: { projectId, repositoryId, id: number } }),
  },
  follows: {
    onChange: (fn) => subscribe("follows:changed", "follows:get", { onPush: fn, onInitial: fn }),
    answer: ({ item, pull, when }) => ipcRenderer.invoke("follows:answer", { item, pull: pullKey(pull), when }),
  },
  search: {
    find: (search) => ipcRenderer.invoke("search:find", search),
    more: ({ organization, projectId }, ids) => ipcRenderer.invoke("search:more", { organization, projectId, ids }),
  },
  pulls: {
    onChange: (fn, onError) => subscribe("pulls:changed", "pulls:get", fn, onError),
    syncNow: () => ipcRenderer.invoke("pulls:sync"),
    diff: (pull, range) => ipcRenderer.invoke("pulls:diff", { ...pullKey(pull), range }),
    lines: (blob) => ipcRenderer.invoke("pulls:lines", blob),
    image: (blob) => ipcRenderer.invoke("pulls:image", blob),
    definitions: (pull, name, path) => ipcRenderer.invoke("pulls:definitions", { ...pullKey(pull), name, path }),
    fixState: (pull) => ipcRenderer.invoke("pulls:fix-state", pullKey(pull)),
    push: (pull, head) => ipcRenderer.invoke("pulls:push", { ...pullKey(pull), head }),
    target: (pull) => ipcRenderer.invoke("pulls:target", pullKey(pull)),
    bringIn: (pull) => ipcRenderer.invoke("pulls:bring-in", pullKey(pull)),
    askReReview: (pull, text) => ipcRenderer.invoke("pulls:re-review", { ...pullKey(pull), text }),
    merge: (pull, ask) => ipcRenderer.invoke("pulls:merge", { ...pullKey(pull), ...ask }),
    suggest: (pull) => ipcRenderer.invoke("pulls:suggest", pullKey(pull)),
    onComments: (fn, onError) => subscribe("pulls:comments-changed", "pulls:comments", fn, onError),
    seen: (pull) => ipcRenderer.invoke("pulls:seen", pullKey(pull)),
    read: (pull) => ipcRenderer.invoke("pulls:read", pullKey(pull)),
    readAgain: (pull) => ipcRenderer.invoke("pulls:read-again", pullKey(pull)),
    reply: (pull, reply) => ipcRenderer.invoke("pulls:reply", { ...pullKey(pull), ...reply }),
    own: (pull) => ipcRenderer.invoke("pulls:own", pullKey(pull)),
    review: (pull) => ipcRenderer.invoke("pulls:review", pullKey(pull)),
    threads: (pull) => ipcRenderer.invoke("pulls:threads", pullKey(pull)),
    avatar: (avatar) => ipcRenderer.invoke("pulls:avatar", avatar),
    iterations: (pull) => ipcRenderer.invoke("pulls:iterations", pullKey(pull)),
    pushRead: (pull, range) => ipcRenderer.invoke("pulls:push-read", { ...pullKey(pull), range }),
    post: (pull, comments, settles, vote, at) =>
      ipcRenderer.invoke("pulls:post", { ...pullKey(pull), comments, settles, vote, ...at }),
    posted: () => ipcRenderer.invoke("pulls:posted"),
    postedPutAway: () => ipcRenderer.invoke("pulls:posted-put-away"),
    viewed: (pull) => ipcRenderer.invoke("pulls:viewed", pullKey(pull)),
    markViewed: (pull, files, on) =>
      ipcRenderer.invoke("pulls:mark-viewed", {
        ...pullKey(pull),
        files: files.map(({ path, blob }) => ({ path, blob })),
        on,
      }),
    openFile: (repoKey, path, line) => ipcRenderer.invoke("pulls:open-file", repoKey, path, line),
    onRepoCheckouts: (fn, onError) => subscribe("pulls:repo-checkouts-changed", "pulls:repo-checkouts", fn, onError),
    sessionTarget: (sessionId) => ipcRenderer.invoke("pulls:session-target", sessionId),
    openSessionPull: (sessionId, text) => ipcRenderer.invoke("pulls:session-open", sessionId, text),
  },
  saveTemplate: (cwd, dsl) => ipcRenderer.invoke("surface:save-template", cwd, dsl),
  review: {
    diff: (sessionId, scope) => ipcRenderer.invoke("review:diff", sessionId, scope),
    changed: (sessionId) => ipcRenderer.invoke("review:changed", sessionId),
    reviewed: (sessionId) => ipcRenderer.invoke("review:done", sessionId),
    lines: (sessionId, blob) => ipcRenderer.invoke("review:lines", sessionId, blob),
    image: (sessionId, blob) => ipcRenderer.invoke("review:image", sessionId, blob),
    revert: (sessionId, path, hunk) => ipcRenderer.invoke("review:revert", sessionId, path, hunk),
    open: (sessionId, path, line) => ipcRenderer.invoke("review:open", sessionId, path, line),
  },
  handoff: {
    write: (sessionId) => ipcRenderer.invoke("handoff:write", sessionId),
    save: (file, outline) => ipcRenderer.invoke("handoff:save", file, outline),
    start: (file, mode, model) => ipcRenderer.invoke("handoff:start", file, mode ?? null, model ?? null),
    read: (file) => ipcRenderer.invoke("handoff:read", file),
    ask: (from, question) => ipcRenderer.invoke("handoff:ask", from, question),
  },
  plan: {
    open: (cwd) => ipcRenderer.invoke("plan:open", cwd),
    run: (cwd, mode, model, item, file) =>
      ipcRenderer.invoke("plan:run", { cwd, mode: mode ?? null, model: model ?? null, item: item ?? null, file }),
    runIn: (session, file) => ipcRenderer.invoke("plan:run", { session, file }),
    save: (cwd, draft, file) => ipcRenderer.invoke("plan:save", cwd, draft, file),
    ending: (cwd) => ipcRenderer.invoke("plan:ending", cwd),
    draft: (cwd, goal) => ipcRenderer.invoke("plan:draft", cwd, goal),
    change: (cwd, draft, asked) => ipcRenderer.invoke("plan:change", cwd, draft, asked),
    cancelDraft: () => ipcRenderer.invoke("plan:draft-cancel"),
    watch(id, fn) {
      type View = Parameters<typeof fn>[0];
      return subscribe("plan:changed", "plan:get", {
        args: [id],
        onPush: (_from: string, view: View) => fn(view),
        onInitial: fn,
        filter: (from) => from === id,
      });
    },
    onPhaseDone(id, fn) {
      type Done = Parameters<typeof fn>[0];
      return subscribe("phase:done", "phase:get", {
        args: [id],
        onPush: (_from: string, done: Done) => fn(done),
        onInitial: fn,
        filter: (from) => from === id,
      });
    },
    stop: (id) => ipcRenderer.invoke("plan:stop", id),
    unqueued: (id, text) => ipcRenderer.invoke("plan:unqueued", id, text),
    onPhaseNext(fn) {
      const listener = (_e: unknown, next: Parameters<typeof fn>[0]) => fn(next);
      ipcRenderer.on("phase:next", listener);
      return () => ipcRenderer.off("phase:next", listener);
    },
  },
  quit: {
    onChange: (fn) => subscribe("quit:changed", "quit:get", fn),
    answer: (to) => ipcRenderer.invoke("quit:answer", to),
  },
  errors: {
    onChange: (fn) => subscribe("errors:changed", "errors:get", fn),
    dismiss: (id) => ipcRenderer.invoke("errors:dismiss", id),
  },
  viewFailed: (view, text) => ipcRenderer.invoke("view:failed", view, text),
  settings: {
    onChange: (fn) => subscribe("settings:changed", "settings:get", fn),
    onOpen(fn) {
      openSettings = fn;
      if (settingsAsked) fn();
      settingsAsked = false;
      return () => {
        openSettings = null;
      };
    },
    set: (key, value) => ipcRenderer.invoke("settings:set", key, value),
    zoom: (zoom) => ipcRenderer.invoke("settings:set", "zoom", zoom),
    removeRule: (list, rule) => ipcRenderer.invoke("settings:set", "removeRule", { list, rule }),
    forgetFolder: (cwd) => ipcRenderer.invoke("settings:set", "forgetFolder", cwd),
    effort: () => ipcRenderer.invoke("settings:effort"),
    repos: () => ipcRenderer.invoke("settings:repos"),
    neverRead: (key) => ipcRenderer.invoke("settings:set", "neverRead", key),
    readAgain: (key) => ipcRenderer.invoke("settings:set", "readAgain", key),
    follow: (team) => ipcRenderer.invoke("settings:set", "team", team),
    pickRepoCheckout: (key) => ipcRenderer.invoke("settings:pick-repo-checkout", key),
    clearRepoCheckout: (key) => ipcRenderer.invoke("settings:set", "clearRepoCheckout", key),
    openKeyMap: () => ipcRenderer.invoke("settings:open-keys"),
    resetKeyMap: () => ipcRenderer.invoke("settings:set", "resetKeys", null),
    revealLogs: () => ipcRenderer.invoke("settings:reveal-logs"),
    about: () => ipcRenderer.invoke("settings:about"),
    copyDiagnostics: () => ipcRenderer.invoke("settings:copy-diagnostics"),
    projects: () => ipcRenderer.invoke("settings:projects"),
    setProject: (path, key, value) => ipcRenderer.invoke("settings:set-project", { path, key, value }),
    claude: {
      account: () => ipcRenderer.invoke("claude:account"),
      setToken: (token) => ipcRenderer.invoke("claude:set-token", token),
      clearToken: () => ipcRenderer.invoke("claude:clear-token"),
    },
    devOps: {
      account: () => ipcRenderer.invoke("devops:account"),
      signIn: (signIn) => ipcRenderer.invoke("devops:sign-in", signIn),
      signOut: (drops) => ipcRenderer.invoke("devops:sign-out", drops),
      teams: () => ipcRenderer.invoke("devops:teams"),
    },
    phone: {
      onChange: (fn) => subscribe("phone:changed", "phone:get", fn),
      look: () => ipcRenderer.invoke("phone:look"),
      offer: () => ipcRenderer.invoke("phone:offer"),
      withdraw: () => ipcRenderer.invoke("phone:withdraw"),
      remove: (id) => ipcRenderer.invoke("phone:remove", id),
      openTailscale: () => ipcRenderer.invoke("phone:open-tailscale"),
    },
  },
};
// How fast the window's frames come while drawings with code run: the graphics process they share is in no drawing's own
// numbers. Null when that says nothing of a drawing: nobody looks at the window, or the page itself is busy.
let timing = false;
ipcRenderer.on("drawing:ask-frames", () => {
  if (timing) return;
  timing = true;
  let busyMs = 0;
  const add = (seen: PerformanceEntry[]) => {
    for (const task of seen) busyMs += task.duration;
  };
  const tasks = new PerformanceObserver((seen) => add(seen.getEntries()));
  tasks.observe({ type: "longtask" });
  const from = performance.now();
  let frames = 0;
  const done = () => {
    clearTimeout(late);
    cancelAnimationFrame(next);
    add(tasks.takeRecords());
    tasks.disconnect();
    timing = false;
    const ms = performance.now() - from;
    ipcRenderer.send("drawing:frames", document.hasFocus() && busyMs < ms / 4 ? ms / Math.max(1, frames) : null);
  };
  const count = () => {
    frames++;
    if (frames === 10) done();
    else next = requestAnimationFrame(count);
  };
  let next = requestAnimationFrame(count);
  const late = setTimeout(done, 1500);
});
// Settings asked for before the page listens waits for it.
let openSettings: (() => void) | null = null;
let settingsAsked = false;
ipcRenderer.on("settings:open", () => {
  if (openSettings) openSettings();
  else settingsAsked = true;
});
// So does the Tour.
let openTour: (() => void) | null = null;
let tourAsked = false;
ipcRenderer.on("tour:open", () => {
  if (openTour) openTour();
  else tourAsked = true;
});

electron.contextBridge.exposeInMainWorld("moonvane", bridge);

// The keys as they are bound, so the first paint has them: `KEYS_ARGUMENT` in src/shared/key-map.ts.
const KEYS_ARGUMENT = "--moonvane-keys=";
const keys = process.argv.find((arg) => arg.startsWith(KEYS_ARGUMENT));
if (!keys) throw new Error("MoonVane's window was made without its keys");
electron.contextBridge.exposeInMainWorld(
  "moonvaneKeys",
  JSON.parse(decodeURIComponent(keys.slice(KEYS_ARGUMENT.length))),
);

// No port means main refused; the page then counts a failed connect and tries again.
ipcRenderer.on("session:port", (e, meta: unknown) => {
  const [port] = e.ports;
  const sessionId =
    typeof meta === "object" && meta !== null && typeof (meta as { sessionId?: unknown }).sessionId === "string"
      ? (meta as { sessionId: string }).sessionId
      : null;
  // To this page's origin only: vc's screens run in frames on other loopback ports.
  if (port) window.postMessage({ type: "moonvane:session-port", sessionId, port }, location.origin, [port]);
  else window.postMessage({ type: "moonvane:session-port", sessionId, port: null }, location.origin);
});
