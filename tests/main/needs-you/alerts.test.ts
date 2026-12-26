import type {
  Builds,
  Discussion,
  Discussions,
  ExplainedBuild,
  NewComment,
  ReviewPush,
} from "@moonvane/azure-devops/protocol";
import type { Card, QuestionCard } from "@moonvane/core/protocol";
import { describe, expect, it, vi } from "vitest";
import {
  type AlertSettings,
  Alerts,
  type AlertsHost,
  answerFor,
  type NoticeSpec,
  type TrayEntry,
  type WindowState,
} from "../../../src/main/needs-you/alerts.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { type Ask, counted, type Entry, type Waiting } from "../../../src/shared/cards.js";
import {
  askedEntry,
  buildEntry,
  cloudEntries,
  decidedEntry,
  Entries,
  mentionEntry,
  planEntry,
  pushEntry,
} from "../../../src/shared/entries.js";
import { allCount } from "../../helpers/all-count.js";

const approval: Card = { id: "a1", kind: "approval", tool: "Bash", detail: "npm test", rule: "Bash(npm test)" };

const proposal: Card = {
  ...{ id: "p1", kind: "proposal", mode: null, model: null },
  sessions: [
    {
      folder: "/code/shop-web",
      name: "#4211 Date filter",
      brief: "Fix it.",
      branch: "lanes/4211",
      owns: "reports/filters",
    },
    {
      folder: "/code/shop-web",
      name: "#4215 Report export",
      brief: "Add it.",
      branch: "lanes/4215",
      owns: "reports/export",
    },
  ],
};

const question = (over: Partial<QuestionCard["questions"][number]> = {}, more = 0): QuestionCard => ({
  id: "q1",
  kind: "question",
  questions: [
    {
      question: "Which layout?",
      header: "Layout",
      multiSelect: false,
      options: [
        { label: "Rail left", description: "" },
        { label: "Rail right", description: "" },
      ],
      ...over,
    },
    ...Array.from({ length: more }, (_, i) => ({
      question: `Extra ${i}?`,
      header: "",
      multiSelect: false,
      options: [{ label: "Yes", description: "" }],
    })),
  ],
});

const comment = (id: number, over: Partial<NewComment> = {}): NewComment => ({
  organization: "acme",
  repositoryId: "repo-1",
  pull: 42,
  title: "Add alerts",
  thread: 10,
  comment: id,
  author: "Mina",
  text: `Comment ${id}`,
  path: "src/alerts.ts",
  line: 12,
  published: "2026-12-17T10:00:00Z",
  ...over,
});

const build = (id: number): ExplainedBuild => ({
  ...{
    organization: "shop",
    project: "Payments",
    repositoryId: "r1",
    repository: "api",
    id,
    pipeline: "web",
    items: [],
    pull: null,
  },
  branch: "feature/9052-mask-logs",
  commit: "a".repeat(40),
  finished: "2026-12-20T09:00:00Z",
  url: "https://dev.azure.com/shop/p1/_build/results?buildId=1",
  step: { name: "npm test", log: "41 passed, 1 failed\n##[error]Exit code 1", cut: false, page: "&view=logs&t=t1" },
  cause: null,
});

const mention = (id: number): Discussion => ({
  ...{ organization: "shop", project: "Payments", id, type: "Task", title: "Retry", comments: [], url: "" },
  waits: "you",
  with: { name: "Anna L." },
  comment: { id: 1, author: { name: "Anna L." }, text: "In which language?", created: "2026-12-20T09:00:00Z" },
  mention: "new",
});

const discussions = (...items: Discussion[]): Discussions => ({
  ...{ state: "synced", at: "2026-12-20T10:00:00Z", items, failures: [] },
  ...{ error: null, signInRefused: false, offline: false, next: null },
});

const builds = (...items: ExplainedBuild[]): Builds => ({
  ...{ state: "synced", at: "2026-12-20T10:00:00Z", items, failures: [] },
  ...{ error: null, signInRefused: false, offline: false, next: null },
});

const push: ReviewPush = { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: "2026-12-20T09:00:00Z" };

const waiting = (sessionId: string, card: Ask, since = 0): Waiting => ({ sessionId, card, since });

type RecordedNotice = { spec: NoticeSpec; closed: boolean };

function harness(initial: Partial<AlertSettings> = {}) {
  const settings: AlertSettings = {
    dockIcon: "auto",
    dockBadge: true,
    dockBounce: "once",
    sound: "off",
    quietHours: "off",
    notifications: true,
    finishNotices: false,
    ...initial,
  };
  let winState: WindowState | null = { visible: true, minimized: false, focused: false };
  let anyFocused = false;
  let dark = true;
  let now = new Date(2026, 11, 16, 14, 0);
  let noticesSupported = true;
  let acceptAnswer = true;
  const openCards = new Map<string, Ask>();
  const names = new Map<string, string>();
  const notices: RecordedNotice[] = [];
  const badges: number[] = [];
  const dockIcons: string[] = [];
  const bounces: ("informational" | "critical")[] = [];
  let chimes = 0;
  const trays: { count: number; entries: readonly TrayEntry[] }[] = [];
  const jumps: string[] = [];
  const phoned: string[] = [];
  let leftAlone = false;
  const answers: [string, unknown][] = [];

  const host: AlertsHost = {
    showNotice(spec) {
      if (!noticesSupported) return null;
      const rec: RecordedNotice = { spec, closed: false };
      notices.push(rec);
      return {
        close() {
          rec.closed = true;
        },
      };
    },
    setBadge: (count) => badges.push(count),
    setDockIcon: (file) => dockIcons.push(file),
    bounceDock: (type) => bounces.push(type),
    chime: () => {
      chimes++;
    },
    leftAlone: () => leftAlone,
    hasCoordinator: (id) => id === "coordinated",
    tellPhones: (e) => phoned.push(e.card.id),
    updateTray: (count, entries) => trays.push({ count, entries }),
    jumpTo: (cardId) => jumps.push(cardId),
    windowState: () => winState,
    isAnyWindowFocused: () => anyFocused,
    isDark: () => dark,
    readSettings: () => settings,
    sessionName: (id) => names.get(id) ?? `Session ${id}`,
    card: (sessionId, cardId) => openCards.get(`${sessionId}\0${cardId}`),
    answerCard: (sessionId, msg) => {
      if (!acceptAnswer) return false;
      answers.push([sessionId, msg]);
      return true;
    },
    now: () => now,
  };

  const alerts = new Alerts(host);
  const counts = allCount();
  const entries = new Entries(
    (change) => alerts.onEntriesChanged(change),
    host.sessionName,
    () => counts,
  );
  return {
    alerts,
    entries,
    settings,
    counts,
    notices,
    badges,
    dockIcons,
    bounces,
    trays,
    jumps,
    phoned,
    leave: () => {
      leftAlone = true;
    },
    answers,
    names,
    openCards,
    chimes: () => chimes,
    setWindow: (w: WindowState | null) => {
      winState = w;
    },
    setAnyFocused: (v: boolean) => {
      anyFocused = v;
    },
    setDark: (v: boolean) => {
      dark = v;
    },
    setNow: (h: number, m = 0) => {
      now = new Date(2026, 11, 16, h, m);
    },
    setNoticesSupported: (v: boolean) => {
      noticesSupported = v;
    },
    setAcceptAnswer: (v: boolean) => {
      acceptAnswer = v;
    },
  };
}

describe("Alerts notifications and card actions", () => {
  it("notifies only when the main window exists and is out of sight", () => {
    const h = harness();
    const item = waiting("1", approval);

    h.setWindow(null);
    h.entries.onCards([item], [item], []);
    expect(h.notices).toHaveLength(0);

    h.setWindow({ visible: true, minimized: false, focused: true });
    h.entries.onCards([item], [item], []);
    expect(h.notices).toHaveLength(0);

    for (const w of [
      { visible: true, minimized: true, focused: false },
      { visible: false, minimized: false, focused: false },
      { visible: true, minimized: false, focused: false },
    ]) {
      h.setWindow(w);
      h.entries.onCards([item], [item], []);
    }
    expect(h.notices).toHaveLength(3);
  });

  it("formats notice text and buttons per card kind, truncating long text", () => {
    const h = harness();
    const trust: Card = {
      id: "t1",
      kind: "trust",
      cwd: "/repo",
      settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
    };
    const many = Array.from({ length: 5 }, (_, i) => ({ label: `O${i}`, description: "" }));

    const cards: Card[] = [
      { ...approval, detail: "x".repeat(500) },
      question(),
      question({ multiSelect: true }),
      question({}, 1),
      question({ options: many }),
      trust,
      { id: "c1", kind: "compact" },
      proposal,
    ];
    const opened = cards.map((card) => waiting("1", card));
    h.entries.onCards(opened, opened, []);

    expect(h.notices[7]?.spec).toMatchObject({
      title: "Start 2 sessions?",
      body: "#4211 Date filter, #4215 Report export",
      actions: [],
    });
    expect(answerFor(proposal, 0)).toBeNull();
    expect(h.notices[0]?.spec).toMatchObject({
      title: "Claude wants to use Bash",
      body: `${"x".repeat(199)}…`,
      actions: [],
    });
    expect(h.notices[1]?.spec).toMatchObject({
      title: "Layout",
      body: "Which layout?",
      actions: ["Rail left", "Rail right"],
    });
    expect(h.notices[2]?.spec.actions).toEqual([]);
    expect(h.notices[3]?.spec).toMatchObject({ body: "Which layout? (+1 more)", actions: [] });
    expect(h.notices[4]?.spec.actions).toEqual([]);
    expect(h.notices[5]?.spec).toMatchObject({ title: "Trust this folder?", body: "/repo", actions: [] });
    expect(h.notices[6]?.spec).toMatchObject({
      title: "Hand off or compact?",
      body: "Claude Code held its automatic compact.",
      actions: [],
    });
  });

  it("allows a command from a notice or the menu bar only where all of it shows", () => {
    const h = harness();
    const push = " && git push --force origin main";
    const short = `npm test${push}`;
    const middling = `npm test && git add -A && git commit -m "Add the date filter"${push}`;
    const long = `npm test && git add -A && git commit -m "${"Add the date filter. ".repeat(10)}"${push}`;
    const opened = [short, middling, long].map((detail) => waiting("1", { ...approval, id: detail, detail }));
    h.entries.onCards(opened, opened, []);

    const both = ["Allow", "Deny"];
    expect(h.notices.map((n) => n.spec.actions)).toEqual([both, both, []]);
    expect(h.trays.at(-1)?.entries.map((e) => e.card?.answers)).toEqual([both, [], []]);
    // The system shows a notification's first lines only.
    const lines: Card = { ...approval, id: "lines", detail: `npm test${"\n".repeat(20)}git push` };
    h.entries.onCards([waiting("1", lines)], [waiting("1", lines)], []);
    expect(h.notices[3]?.spec).toMatchObject({ body: "npm test git push", actions: both });
    // A click still opens the card, which shows the whole command.
    h.notices[2]?.spec.onClick();
    expect(h.jumps).toEqual([long]);
  });

  it("answers a coordinator's question from its notice only when the notice shows each answer whole", () => {
    const h = harness();
    const own = (label: string): Ask => ({
      ...{ id: label, kind: "question", coordinator: true },
      questions: [
        {
          ...{ question: "Which one rebases?", header: "Manifest", multiSelect: false },
          options: [label, "Leave both"].map((l) => ({ label: l, description: "" })),
        },
      ],
    });
    const long = own("#4220 first, #4215 rebases, and every later conflict in the manifest goes the same way");
    const opened = [own("#4220 first, #4215 rebases"), long].map((card) => waiting("1", card));
    h.entries.onCards(opened, opened, []);
    expect(h.notices.map((n) => n.spec.actions)).toEqual([["#4220 first, #4215 rebases", "Leave both"], []]);
    expect(answerFor(long, 0)).toBeNull();
  });

  it("names a surface's choices on its notice, up to four, and answers with the one pressed", () => {
    const h = harness();
    const surface = (ids: string[], confidence: "high" | null, multi = false): Ask => ({
      kind: "surface",
      id: "s1",
      title: "Pick a layout",
      slot: "stage",
      asker: "Main",
      confidence,
      recommended: null,
      choices: ids.map((id) => ({ id, title: `Layout ${id}` })),
      multi,
      openedAt: 0,
    });
    const two = surface(["a", "b"], "high");
    h.openCards.set("1\0s1", two);
    const opened = [waiting("1", two), waiting("1", surface(["a", "b", "c", "d", "e"], null))];
    h.entries.onCards(opened, opened, []);
    expect(h.notices.map((n) => n.spec)).toMatchObject([
      { title: "Pick a layout", body: "Main · high confidence", actions: ["Layout a", "Layout b"] },
      { title: "Pick a layout", body: "Main", actions: [] },
    ]);
    h.notices[0]?.spec.onAction?.(1);
    expect(h.answers).toEqual([["1", { type: "surface-reply", id: "s1", reply: expect.stringContaining('"b"') }]]);
    expect(answerFor(two, 2)).toBeNull();
    // One press would leave out the other picks.
    const several = surface(["a", "b"], null, true);
    h.entries.onCards([waiting("1", several)], [waiting("1", several)], []);
    expect(h.notices.at(-1)?.spec.actions).toEqual([]);
    expect(answerFor(several, 0)).toBeNull();
  });

  it("denies with an approval's second button, and has no third", () => {
    expect(answerFor(approval, 1)).toEqual({ type: "answer", id: "a1", answer: { decision: "deny" } });
    expect(answerFor(approval, 2)).toBeNull();
    expect(answerFor(approval, -1)).toBeNull();
  });

  it("answers from a card's notification, and closes the ones of cards that no longer wait", () => {
    const h = harness();
    h.openCards.set("1\0a1", approval);
    h.openCards.set("1\0q1", question());
    const aItem = waiting("1", approval);
    const qItem = waiting("1", question());

    h.entries.onCards([aItem, qItem], [aItem, qItem], []);

    h.notices[0]?.spec.onAction?.(0);
    h.notices[1]?.spec.onAction?.(1);
    expect(h.answers).toEqual([
      ["1", { type: "answer", id: "a1", answer: { decision: "allow" } }],
      ["1", { type: "answer", id: "q1", answer: { answers: { "Which layout?": "Rail right" } } }],
    ]);

    // With q1 answered or in the outbox, no second answer can be sent from its notice.
    h.entries.onCards([aItem], [], []);
    expect(h.notices.map((n) => n.closed)).toEqual([false, true]);
    // A card Undo brings back is no news.
    h.entries.onCards([aItem, qItem], [], []);
    expect(h.notices).toHaveLength(2);
  });

  it("falls back to jumpTo when an outside answer is invalid, gone, held, or refused", () => {
    const h = harness();
    expect(answerFor(approval, 2)).toBeNull();
    expect(answerFor(question(), -1)).toBeNull();
    expect(answerFor(question({ multiSelect: true }), 0)).toBeNull();

    // Missing or held card -> jumps to window.
    h.alerts.answerFromOutside("1", "a1", 0);
    expect(h.jumps).toEqual(["a1"]);

    // Open card, invalid action index -> jumps to window.
    h.openCards.set("1\0a1", approval);
    h.alerts.answerFromOutside("1", "a1", 2);
    expect(h.jumps).toEqual(["a1", "a1"]);

    // Refused by session -> jumps to window.
    h.setAcceptAnswer(false);
    h.alerts.answerFromOutside("1", "a1", 0);
    expect(h.jumps).toEqual(["a1", "a1", "a1"]);
  });

  it("tells of a comment on a pull request that others wait on, in the place of what it told of those", () => {
    const h = harness();
    const [first, second] = [comment(1), comment(2, { author: "Sam" })];
    const elsewhere = comment(3, { pull: 99 });
    h.entries.onComments([first, elsewhere], [first, elsewhere]);
    h.entries.onComments([first, second, elsewhere], [second]);
    expect(h.notices.map((n) => [n.spec.title, n.closed])).toEqual([
      ["Mina commented on !42", true],
      ["Mina commented on !99", false],
      ["2 new comments from Mina and Sam", false],
    ]);
    expect(h.badges.at(-1)).toBe(2);
  });

  it("tracks PR-comment notices alongside card notices and closes them on seen, focus, and quit", () => {
    const h = harness();
    const c1 = comment(1);
    const c2 = comment(2, { pull: 99, author: "Sam", text: "Check null case" });
    const aItem = waiting("1", approval);

    h.entries.onComments([c1, c2], [c1, c2]);
    h.entries.onCards([aItem], [aItem], []);

    expect(h.notices).toHaveLength(3);
    expect(h.notices[0]?.spec).toMatchObject({ title: "Mina commented on !42", body: "Comment 1" });
    // Marking PR !42 seen removes c1 from active comments and closes only c1's notice.
    h.entries.onComments([c2], []);
    expect(h.notices[0]?.closed).toBe(true);
    expect(h.notices[1]?.closed).toBe(false);
    expect(h.notices[2]?.closed).toBe(false);

    // Focusing the main window clears BOTH remaining card and PR-comment notices.
    h.alerts.onMainWindowFocused();
    expect(h.notices[1]?.closed).toBe(true);
    expect(h.notices[2]?.closed).toBe(true);

    // New comment notice is also closed on quit (`clearAll`).
    const c3 = comment(3);
    h.entries.onComments([c2, c3], [c3]);
    expect(h.notices[3]?.closed).toBe(false);
    h.alerts.clearAll();
    expect(h.notices[3]?.closed).toBe(true);
  });
});

describe("Alerts unified waiting count, single bounce, chime and quiet hours", () => {
  const card = waiting("1", approval);
  it.each([
    {
      kind: "a card",
      wait: (e: Entries) => e.onCards([card], [card], []),
      leave: (e: Entries) => e.onCards([], [], []),
      id: "a1",
      words: ["Claude wants to use Bash", "npm test"],
      menu: "Retry payments · Bash: npm test",
    },
    {
      kind: "a mention",
      wait: (e: Entries) => e.onDiscussions(discussions(mention(9052)), [mention(9052)]),
      leave: (e: Entries) => e.onDiscussions(discussions({ ...mention(9052), mention: "old" }), []),
      id: "mention:shop/9052/1",
      words: ["Anna L. mentioned you on #9052", "In which language?"],
      menu: "#9052 · Anna L.: In which language?",
    },
    {
      kind: "a failed build",
      wait(e: Entries) {
        e.onBuilds(builds());
        e.onBuilds(builds({ ...build(6), finished: "2026-12-20T11:00:00Z" }));
      },
      leave: (e: Entries) => e.onBuilds(builds()),
      id: "build:shop/Payments/6/2026-12-20T11:00:00Z",
      words: ["The build on feature/9052-mask-logs failed", "web: npm test"],
      menu: "feature/9052-mask-logs · web failed",
    },
    {
      kind: "a push",
      wait(e: Entries) {
        e.onSessions([{ id: "1", state: "running" }]);
        e.onSessions([{ id: "1", state: "running", push }]);
      },
      leave: (e: Entries) => e.onSessions([{ id: "1", state: "running" }]),
      id: "push:1/3",
      words: ["Push 3 to Retry payments", "push 3 answers 2 of 4 threads"],
      menu: "Retry payments · push 3 answers 2 of 4 threads",
    },
    {
      kind: "a comment",
      wait: (e: Entries) => e.onComments([comment(1)], [comment(1)]),
      leave: (e: Entries) => e.onComments([], []),
      id: "comments:acme/repo-1/42",
      words: ["Mina commented on !42", "Comment 1"],
      menu: "!42 alerts.ts:12 · Mina: Comment 1",
    },
    {
      kind: "a pull request's comments, as one,",
      wait(e: Entries) {
        const all = [comment(1), comment(2), comment(3, { author: "Sam" })];
        e.onComments(all, all);
      },
      leave: (e: Entries) => e.onComments([], []),
      id: "comments:acme/repo-1/42",
      words: ["3 new comments from Mina and Sam", "!42 Add alerts"],
      menu: "!42 Add alerts · 3 new comments from Mina and Sam",
    },
  ])("counts $kind, notifies of it, opens it on a click, and stops once it no longer waits", (kind) => {
    const h = harness();
    h.names.set("1", "Retry payments");
    kind.wait(h.entries);
    expect([h.badges.at(-1), h.dockIcons.at(-1), h.bounces]).toEqual([1, "dock-waiting.png", ["informational"]]);
    expect(h.trays.at(-1)).toMatchObject({ count: 1, entries: [{ id: kind.id, label: kind.menu }] });
    expect(h.notices.map((n) => [n.spec.title, n.spec.body])).toEqual([kind.words]);
    h.notices[0]?.spec.onClick();
    expect(h.jumps).toEqual([kind.id]);
    kind.leave(h.entries);
    expect(h.notices[0]?.closed).toBe(true);
    expect([h.badges.at(-1), h.trays.at(-1)]).toEqual([0, { count: 0, entries: [] }]);
  });

  it("cuts a long title in the menu bar before what waits", () => {
    const h = harness();
    const title = "Show why a refund failed, for each of the providers we use today";
    const both = [comment(1, { title }), comment(2, { title })];
    h.entries.onComments(both, both);
    expect(h.trays.at(-1)?.entries.map((e) => e.label)).toEqual([
      "!42 Show why a refund failed, for each of the providers we … · 2 new comments from Mina",
    ]);
  });

  it("names a renamed session in the menu bar at once", () => {
    const h = harness();
    h.names.set("1", "Retry payments");
    h.entries.onCards([card], [card], []);
    h.names.set("1", "Declined cards");
    h.alerts.onSessionsChanged([{ id: "1", state: "running" }]);
    expect(h.trays.at(-1)?.entries.map((e) => e.label)).toEqual(["Declined cards · Bash: npm test"]);
  });

  it("bounces for what comes after mentions and failed builds, as those can wait for days, but not after a card", () => {
    const h = harness();
    h.entries.onBuilds(builds(build(5)));
    h.entries.onDiscussions(discussions(mention(9012), mention(9052)), [mention(9012), mention(9052)]);
    expect(h.bounces).toHaveLength(1);
    h.entries.onDiscussions(discussions(mention(9012), mention(9052), mention(9055)), [mention(9055)]);
    expect(h.bounces).toHaveLength(2);
    h.entries.onCards([card], [card], []);
    expect(h.bounces).toHaveLength(3);
    const later = { ...build(6), finished: "2026-12-20T11:00:00Z" };
    h.entries.onBuilds(builds(build(5), later));
    h.entries.onComments([comment(1)], [comment(1)]);
    expect(h.notices).toHaveLength(6);
    expect(h.bounces).toHaveLength(3);
  });

  it("alerts for a build that failed since the first read, once", () => {
    const h = harness();
    h.entries.onBuilds({ state: "syncing" });
    h.entries.onBuilds(builds(build(5)));
    // One that the first read couldn't get failed before it all the same.
    h.entries.onBuilds(builds(build(5), build(4)));
    expect(h.notices).toEqual([]);
    expect(h.badges.at(-1)).toBe(2);
    const later = { ...build(6), finished: "2026-12-20T11:00:00Z" };
    h.entries.onBuilds(builds(later));
    // Its cause comes later, and is no news; nor is it when a read misses it.
    h.entries.onBuilds(builds({ ...later, cause: { state: "reading" } }));
    h.entries.onBuilds(builds());
    h.entries.onBuilds(builds(later));
    expect(h.notices).toHaveLength(1);
  });

  it("tells your phones of what comes while you're away, whatever the computer shows, but not in quiet hours", () => {
    const h = harness({ notifications: false, quietHours: "22:00-08:00" });
    const come = (card: Card) => h.entries.onCards([waiting("1", card)], [waiting("1", card)], []);
    h.setWindow(null);
    come(approval);
    h.setWindow({ visible: true, minimized: false, focused: true });
    come({ ...approval, id: "looking" });
    h.setWindow({ visible: true, minimized: false, focused: false });
    come({ ...approval, id: "away" });
    h.setNow(23);
    come({ ...approval, id: "night" });
    expect(h.phoned).toEqual(["a1", "away"]);
  });

  it("tells your phones of a card you left waiting in front of you, once, and not of one you answered", () => {
    vi.useFakeTimers();
    const h = harness();
    h.setWindow({ visible: true, minimized: false, focused: true });
    const [answered, left] = [waiting("1", approval), waiting("1", { ...approval, id: "left" })];
    h.entries.onCards([answered, left], [answered, left], []);
    vi.advanceTimersByTime(60_000);
    expect(h.phoned).toEqual([]);
    h.entries.onCards([left], [], []);
    h.leave();
    vi.advanceTimersByTime(300_000);
    expect(h.phoned).toEqual(["left"]);
    vi.useRealTimers();
  });

  it("bounces once across cards and PR comments on a 0 -> >0 transition and respects dockBounce and chime", () => {
    const h = harness({ sound: "chime", dockBounce: "until-seen" });
    const c1 = comment(1);
    const c2 = comment(2, { pull: 99 });
    const aItem = waiting("1", approval);

    // Comments on two pull requests arrive into an empty queue: one critical bounce, two silent notices + chimes.
    h.entries.onComments([c1, c2], [c1, c2]);
    expect(h.bounces).toEqual(["critical"]);
    expect(h.chimes()).toBe(2);
    expect(h.notices[0]?.spec.silent).toBe(true);

    // A card arrives while comments already wait: no second bounce!
    h.entries.onCards([aItem], [aItem], []);
    expect(h.bounces).toEqual(["critical"]);
    expect(h.badges.at(-1)).toBe(3);

    // Clear both comments and card; the next card into the empty queue bounces once.
    h.entries.onComments([], []);
    h.entries.onCards([], [], []);
    h.settings.dockBounce = "once";
    h.entries.onCards([aItem], [aItem], []);
    expect(h.bounces).toEqual(["critical", "informational"]);

    // Setting dockBounce to never suppresses bounces; notifications: false still chimes.
    h.entries.onCards([], [], []);
    h.settings.dockBounce = "never";
    h.settings.notifications = false;
    h.entries.onCards([aItem], [aItem], []);
    expect(h.bounces).toEqual(["critical", "informational"]);
    expect(h.chimes()).toBe(5);
    expect(h.notices).toHaveLength(4);

    // Unsupported notifications still chime and bounce cleanly.
    h.entries.onCards([], [], []);
    h.settings.notifications = true;
    h.settings.dockBounce = "once";
    h.setNoticesSupported(false);
    h.entries.onCards([aItem], [aItem], []);
    expect(h.bounces).toEqual(["critical", "informational", "informational"]);
  });

  it("suppresses notice, chime and bounce during quiet hours across midnight while still updating badge", () => {
    const h = harness({ quietHours: "22:00-08:00", sound: "chime", dockBounce: "once" });
    const aItem = waiting("1", approval);

    for (const [hour, min] of [
      [22, 0],
      [3, 30],
      [7, 59],
    ] as const) {
      h.setNow(hour, min);
      h.entries.onCards([], [], []);
      h.entries.onCards([aItem], [aItem], []);
    }
    expect(h.notices).toHaveLength(0);
    expect(h.chimes()).toBe(0);
    expect(h.bounces).toEqual([]);
    expect(h.badges.at(-1)).toBe(1);

    for (const [hour, min] of [
      [21, 59],
      [8, 0],
    ] as const) {
      h.setNow(hour, min);
      h.entries.onCards([], [], []);
      h.entries.onCards([aItem], [aItem], []);
    }
    expect(h.notices).toHaveLength(2);
    expect(h.chimes()).toBe(2);
    expect(h.bounces).toEqual(["informational", "informational"]);
  });
});

const SAID = { what: "asks" as const, text: "Should the export include\narchived reports?", at: 950 };
/** A cloud session that pushed at 900 and asked on its pull request at 950. */
const cloudRow = (id: string, name: string) => ({
  ...{ id, name, task: name, repository: "acme/shop-web", folder: "/work/shop-web", branch: `claude/${id}` },
  ...{ from: "main", openedAt: 1, home: null },
  pull: { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said: SAID },
  pushed: { sha: "3f9c2a1", subject: "Add the CSV writer", at: 900, ahead: null },
});
const asking = (id: string, name: string): Entry => {
  const [entry] = cloudEntries([cloudRow(id, name)]);
  if (!entry) throw new Error("the row doesn't ask");
  return entry;
};

describe("a cloud session that asks you on its pull request", () => {
  it("counts from the first read, alerts once for one that comes later, and goes when the session pushes again", () => {
    const h = harness();
    const csv = cloudRow("cloud-csv", "CSV export for reports");
    // What asked when the rows were first read is no news, but it waits.
    h.entries.onCloud([csv]);
    expect(h.notices).toEqual([]);
    expect(h.badges.at(-1)).toBe(1);
    expect(h.trays.at(-1)?.entries).toEqual([
      { id: "cloud:cloud-csv/950", label: "CSV export for reports · Should the export include archived reports?" },
    ]);

    const texts = cloudRow("cloud-texts", "Translate the error texts");
    h.entries.onCloud([csv, texts]);
    h.entries.onCloud([csv, texts]);
    expect(h.notices.map((n) => n.spec.title)).toEqual(["Translate the error texts asks you"]);
    expect(h.notices[0]?.spec.body).toBe("Should the export include\narchived reports?");
    expect(h.badges.at(-1)).toBe(2);
    h.notices[0]?.spec.onClick();
    expect(h.jumps).toEqual(["cloud:cloud-texts/950"]);
    // It pushed after its question: the entry and its notice go.
    const went = { ...texts, pushed: { ...texts.pushed, at: 990 } };
    h.entries.onCloud([csv, went]);
    expect(h.notices[0]?.closed).toBe(true);
    expect(h.badges.at(-1)).toBe(1);
    // A later question of the same session is another entry.
    h.entries.onCloud([csv, { ...went, pull: { ...went.pull, said: { ...SAID, at: 995 } } }]);
    expect(h.notices).toHaveLength(2);
  });

  it("says the question without Markdown's marks, in the tray and in the notice (plan CF13)", () => {
    const h = harness();
    h.entries.onCloud([]);
    const csv = cloudRow("cloud-csv", "CSV export for reports");
    const text = "**Include `archived` reports?** They are 40% of the rows.";
    h.entries.onCloud([{ ...csv, pull: { ...csv.pull, said: { ...SAID, text } } }]);
    expect(h.trays.at(-1)?.entries.map((e) => e.label)).toEqual(["CSV export for reports · Include archived reports?"]);
    expect(h.notices[0]?.spec.body).toBe("Include archived reports? They are 40% of the rows.");
  });

  it("goes when the pull request is merged or closed, until Claude asks after that", () => {
    const h = harness();
    const csv = cloudRow("cloud-csv", "CSV export for reports");
    const ended = { how: "closed" as const, at: 970, into: "main" };
    h.entries.onCloud([csv]);
    h.entries.onCloud([{ ...csv, pull: { ...csv.pull, ended } }]);
    expect(h.badges.at(-1)).toBe(0);
    h.entries.onCloud([{ ...csv, pull: { ...csv.pull, ended, said: { ...SAID, at: 980 } } }]);
    expect(h.badges.at(-1)).toBe(1);
  });

  it("goes when you bring the session home to answer it there, until Claude asks something new", () => {
    const h = harness();
    const csv = cloudRow("cloud-csv", "CSV export for reports");
    h.entries.onCloud([csv]);
    const home = { cwd: "/worktrees/csv", at: 990, took: SAID.at };
    h.entries.onCloud([{ ...csv, home }]);
    expect(h.badges.at(-1)).toBe(0);
    // Also one asked before you brought it home, which MoonVane read after that: nobody has it yet.
    h.entries.onCloud([{ ...csv, home, pull: { ...csv.pull, said: { ...SAID, at: 980 } } }]);
    expect(h.badges.at(-1)).toBe(1);
  });

  it("sends the list on when a question comes or goes, and not for each read of GitHub", () => {
    const changed = vi.fn();
    const entries = new Entries(changed, (id) => id, allCount);
    const csv = cloudRow("cloud-csv", "CSV export for reports");
    entries.onCloud([csv]);
    entries.onCloud([{ ...csv, pushed: { ...csv.pushed, subject: "Add the CSV writer and its test" } }]);
    expect(changed).toHaveBeenCalledTimes(1);
    entries.onCloud([]);
    expect(changed).toHaveBeenCalledTimes(2);
  });
  it("counts plan Needs you items, notifies once when newly added, and stays quiet on relaunch recovery (PL8)", () => {
    const changed = vi.fn();
    const entries = new Entries(changed, (id) => id, allCount);
    const need = {
      sessionId: "1",
      plan: "Checkout rewrite",
      folder: "shop-web",
      state: "handoff" as const,
      phase: 2,
      phases: 4,
      phaseName: "Checkout screens",
      nextPhase: 3,
      message: "Phase 2 (Checkout screens) is done on Ask. Review the handoff to start Phase 3.",
      at: 1000,
    };
    entries.onPlans([need]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls[0]?.[0].news).toHaveLength(1);
    // Repeated identical plan need emits no duplicate change.
    entries.onPlans([need]);
    expect(changed).toHaveBeenCalledTimes(1);
    // Quiet relaunch recovery adds the entry to the list without triggering news alerts.
    entries.onPlans([{ ...need, sessionId: "2", state: "stopped", at: 2000 }], true);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed.mock.calls[1]?.[0].news).toEqual([]);
    expect(entries.list).toHaveLength(1);
  });
});

/** Every kind of entry: a new one doesn't compile until it stands here, as one that counts or one that is quiet. */
const KINDS: Record<Entry["card"]["kind"], { entry: Entry; counts: boolean }> = {
  question: { entry: waiting("1", question()), counts: true },
  approval: { entry: waiting("1", approval), counts: true },
  trust: {
    entry: waiting("1", {
      ...{ id: "t1", kind: "trust", cwd: "/r" },
      settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
    }),
    counts: true,
  },
  compact: { entry: waiting("1", { id: "c1", kind: "compact" }), counts: true },
  proposal: { entry: waiting("1", proposal), counts: true },
  surface: {
    entry: waiting("1", {
      ...{ kind: "surface", id: "sc", title: "Pick a layout", slot: "stage", asker: "Main" },
      ...{ confidence: null, recommended: null, choices: [], multi: false, openedAt: 0 },
    }),
    counts: true,
  },
  plan: {
    entry: planEntry({
      sessionId: "1",
      plan: "Checkout rewrite",
      folder: "shop-web",
      state: "handoff",
      phase: 2,
      phases: 4,
      phaseName: "Checkout screens",
      nextPhase: 3,
      message: "Phase 2 (Checkout screens) is done on Ask. Review the handoff to start Phase 3.",
      at: 1,
    }),
    counts: true,
  },
  mention: { entry: mentionEntry(mention(9052)), counts: true },
  build: { entry: buildEntry(build(6)), counts: true },
  push: { entry: pushEntry({ sessionId: "1", name: "Retry payments", push }), counts: true },
  comments: {
    entry: { card: { id: "comments:acme/repo-1/42", kind: "comments" }, since: 1, comments: [comment(1)] },
    counts: true,
  },
  cloud: { entry: asking("cloud-csv", "CSV export for reports"), counts: true },
  asked: { entry: askedEntry({ sessionId: "1", question: "Which one?", at: 1 }), counts: false },
  decided: { entry: decidedEntry({ sessionId: "1", count: 2, at: 1 }), counts: false },
};

describe("every kind of entry", () => {
  it.each(Object.entries(KINDS))(
    "counts and notifies for %s, or does neither when it is quiet",
    (_, { entry, counts }) => {
      const h = harness({ sound: "chime" });
      h.alerts.onEntriesChanged({ entries: [entry], news: counted([entry]), gone: [] });
      const once = counts ? 1 : 0;
      expect([h.badges.at(-1), h.trays.at(-1)?.count, h.trays.at(-1)?.entries.length]).toEqual([once, once, once]);
      expect([h.notices.length, h.bounces.length, h.chimes()]).toEqual([once, once, once]);
      expect(h.dockIcons.at(-1)).toBe(counts ? "dock-waiting.png" : "dock-idle.png");
    },
  );

  it("lists what Claude asked in a chat while its session runs and no card of it waits or is on its way", () => {
    let list: readonly Entry[] = [];
    const entries = new Entries(
      (change) => {
        list = change.entries;
      },
      (id) => id,
      allCount,
    );
    const ids = () => list.map((e) => e.card.id);
    const asks = (id: string, at: number, state: SessionInfo["state"] = "running") => ({
      ...{ id, state, asked: { question: "Which one?", at } },
    });
    entries.onSessions([asks("1", 3), asks("2", 2), asks("3", 1, "stopped")]);
    // The one that waits longest comes first.
    expect(ids()).toEqual(["asked:2/2", "asked:1/3"]);
    const card = waiting("2", approval);
    entries.onCards([card], [card], []);
    expect(ids()).toEqual(["a1", "asked:1/3"]);
    entries.onCards([], [], [card]);
    expect(ids()).toEqual(["asked:1/3"]);
    entries.onCards([], [], []);
    expect(ids()).toEqual(["asked:2/2", "asked:1/3"]);
  });
});

describe("a push to a pull request you review", () => {
  it("alerts once for each push, and for none that a session is brought back with at launch", () => {
    const h = harness();
    h.entries.onSessions([{ id: "1", state: "running", push }]);
    expect([h.badges.at(-1), h.notices, h.bounces]).toEqual([1, [], []]);
    h.entries.onSessions([{ id: "1", state: "running", push }]);
    expect(h.notices).toEqual([]);
    h.entries.onSessions([{ id: "1", state: "running", push: { ...push, iteration: 4 } }]);
    h.entries.onSessions([{ id: "1", state: "running", push: { ...push, iteration: 5 } }]);
    expect(h.notices.map((n) => [n.spec.title, n.closed])).toEqual([
      ["Push 4 to Session 1", true],
      ["Push 5 to Session 1", false],
    ]);
  });

  it("sends the list on for a new push or a new name, and not for each change in a session", () => {
    const changed = vi.fn();
    let name = "Retry payments";
    const entries = new Entries(changed, () => name, allCount);
    entries.onSessions([{ id: "1", state: "running", push }]);
    entries.onSessions([{ id: "1", state: "running", push: { ...push } }]);
    expect(changed).toHaveBeenCalledTimes(1);
    name = "Declined cards";
    entries.onSessions([{ id: "1", state: "running", push }]);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("bounces the Dock once for pushes to two reviews at the same time, and not again for a card beside them", () => {
    const h = harness();
    h.entries.onSessions([
      { id: "1", state: "running" },
      { id: "2", state: "running" },
    ]);
    h.entries.onSessions([
      { id: "1", state: "running", push },
      { id: "2", state: "running", push },
    ]);
    expect(h.notices).toHaveLength(2);
    h.entries.onCards([waiting("1", approval)], [waiting("1", approval)], []);
    expect(h.notices).toHaveLength(3);
    expect(h.bounces).toEqual(["informational"]);
  });
});

describe("Alerts Dock state machine and Status ring entries", () => {
  it("tracks idle, working, unseen done, and waiting states, deduplicating identical icon files", () => {
    const h = harness({ dockIcon: "auto" });
    h.alerts.onSettingsChanged();
    expect(h.dockIcons).toEqual(["dock-idle.png"]);

    // Repeated call with same state does not set the icon again.
    h.alerts.onSettingsChanged();
    expect(h.dockIcons).toEqual(["dock-idle.png"]);

    // Session starts working -> working; ends while no window is focused -> done.
    h.alerts.onTurn("1", true);
    h.alerts.onTurn("2", true);
    h.alerts.onTurn("1", false);
    expect(h.dockIcons).toEqual(["dock-idle.png", "dock-working.png", "dock-done.png"]);

    // Waiting beats done unseen and working.
    h.entries.onComments([comment(1)], []);
    expect(h.dockIcons.at(-1)).toBe("dock-waiting.png");

    // Once comments clear, done unseen returns; focusing any window clears done unseen back to working.
    h.entries.onComments([], []);
    expect(h.dockIcons.at(-1)).toBe("dock-done.png");
    h.alerts.onAnyWindowFocused();
    expect(h.dockIcons.at(-1)).toBe("dock-working.png");

    // Turn ending while a window IS focused does not set done unseen.
    h.setAnyFocused(true);
    h.alerts.onTurn("2", false);
    expect(h.dockIcons.at(-1)).toBe("dock-idle.png");

    // Nor does the end of a turn nobody asked for, which still counts as working.
    h.setAnyFocused(false);
    h.alerts.onTurn("3", true, true);
    expect([h.dockIcons.at(-1), h.alerts.busySessions]).toEqual(["dock-working.png", 1]);
    h.alerts.onTurn("3", false, true);
    expect(h.dockIcons.at(-1)).toBe("dock-idle.png");

    // Stopping a working session drops it from working.
    h.alerts.onTurn("1", true);
    expect(h.dockIcons.at(-1)).toBe("dock-working.png");
    h.alerts.onSessionsChanged([{ id: "1", state: "stopped" }]);
    expect(h.dockIcons.at(-1)).toBe("dock-idle.png");
  });

  it("draws the Dock icon again when MoonVane comes back to the Dock", () => {
    const h = harness({ dockIcon: "auto" });
    h.alerts.onSettingsChanged();
    h.alerts.onDockShown();
    expect(h.dockIcons).toEqual(["dock-idle.png", "dock-idle.png"]);
  });

  it("counts a session as busy once while its turn runs or its card waits", () => {
    const h = harness();
    expect(h.alerts.busySessions).toBe(0);
    h.alerts.onTurn("1", true);
    h.entries.onCards([waiting("1", approval), waiting("2", approval)], [], []);
    expect(h.alerts.busySessions).toBe(2);
    // A mention or a failed build is no session's work: quitting stops nothing for it.
    h.entries.onDiscussions(discussions(mention(9052)), []);
    h.entries.onCards([], [], []);
    h.alerts.onTurn("1", false);
    expect(h.alerts.busySessions).toBe(0);
  });

  it("counts a session as busy while background work outlives its turn, until it ends or the session stops", () => {
    const h = harness();
    h.alerts.onTurn("1", true);
    h.alerts.onBackground("1", true);
    h.alerts.onTurn("1", false);
    expect(h.alerts.busySessions).toBe(1);
    h.alerts.onBackground("1", false);
    expect(h.alerts.busySessions).toBe(0);
    h.alerts.onBackground("1", true);
    h.alerts.onSessionsChanged([{ id: "1", state: "stopped" }]);
    expect(h.alerts.busySessions).toBe(0);
  });

  it("picks Latte or Mocha icon files by dockIcon setting and OS theme", () => {
    const h = harness({ dockIcon: "auto" });
    h.setDark(true);
    h.alerts.onSettingsChanged();
    h.setDark(false);
    h.alerts.onThemeUpdated();
    h.settings.dockIcon = "mocha";
    h.alerts.onSettingsChanged();
    h.settings.dockIcon = "latte";
    h.setDark(true);
    h.alerts.onSettingsChanged();
    expect(h.dockIcons).toEqual(["dock-idle.png", "dock-idle-latte.png", "dock-idle.png", "dock-idle-latte.png"]);
  });

  it("formats Status ring entries with session names, flattened multi-line commands, and combined waiting count", () => {
    const h = harness();
    h.names.set("1", "Dark mode switch");
    h.names.set("2", "dotfiles");
    const multi: Card = { ...approval, detail: "npm test\n  && rm -rf build" };
    const trust: Card = {
      id: "t1",
      kind: "trust",
      cwd: "/r",
      settings: { files: [], hooks: [], mcpServers: [], unreadable: [] },
    };
    const surface: Ask = {
      ...{ kind: "surface", id: "sc", title: "Pick a layout", slot: "stage", asker: "Main" },
      ...{ confidence: null, recommended: null, choices: [], multi: false, openedAt: 0 },
    };

    h.entries.onComments([comment(1)], []);
    h.entries.onCards(
      [waiting("1", multi), waiting("2", question()), waiting("1", trust), waiting("2", surface)],
      [],
      [],
    );

    const card = (sessionId: string, ...answers: string[]) => ({ card: { sessionId, answers } });
    expect(h.trays.at(-1)).toEqual({
      count: 5,
      entries: [
        { id: "a1", label: "Dark mode switch · Bash: npm test && rm -rf build", ...card("1", "Allow", "Deny") },
        { id: "q1", label: "dotfiles · Which layout?", ...card("2", "Rail left", "Rail right") },
        { id: "t1", label: "Dark mode switch · Trust this folder?", ...card("1") },
        { id: "sc", label: "dotfiles · Pick a layout", ...card("2") },
        { id: "comments:acme/repo-1/42", label: "!42 alerts.ts:12 · Mina: Comment 1" },
      ],
    });
    h.entries.onCards([], [], []);

    // Turning dockBadge off zeroes the badge while keeping tray count intact.
    h.settings.dockBadge = false;
    h.alerts.onSettingsChanged();
    expect(h.badges.at(-1)).toBe(0);
    h.alerts.refreshTray();
    expect(h.trays.at(-1)?.count).toBe(1);
  });
});

describe("what from Azure DevOps counts", () => {
  const all = [comment(1)];
  const lists = (h: ReturnType<typeof harness>) => h.trays.at(-1)?.entries.map((e) => e.id);

  it.each([
    ["comments", (e: Entries) => e.onComments(all, all)],
    ["mentions", (e: Entries) => e.onDiscussions(discussions(mention(9052)), [mention(9052)])],
    [
      "builds",
      (e: Entries) => {
        e.onBuilds(builds());
        e.onBuilds(builds(build(6)));
      },
    ],
  ] as const)("keeps %s out of the list, the badge and the alerts while its switch is off", (kind, arrive) => {
    const h = harness();
    h.counts[kind] = false;
    arrive(h.entries);
    expect([h.badges.at(-1), h.notices.length, h.bounces.length, h.phoned.length]).toEqual([0, 0, 0, 0]);
    // Back on: it shows, but it isn't news.
    h.counts[kind] = true;
    h.entries.recount();
    expect([h.badges.at(-1), h.notices.length]).toEqual([1, 0]);
    expect(lists(h)).toHaveLength(1);
  });

  it("closes the notification of what no longer counts", () => {
    const h = harness();
    h.entries.onComments(all, all);
    expect(h.notices).toHaveLength(1);
    h.counts.comments = false;
    h.entries.recount();
    expect(h.notices[0]?.closed).toBe(true);
    expect(h.badges.at(-1)).toBe(0);
  });
});

describe("Tell me when a session finishes", () => {
  const finish = (h: ReturnType<typeof harness>, own = false) => {
    h.alerts.onTurn("1", true, own);
    h.alerts.onTurn("1", false, own);
  };

  it("says nothing until it is turned on", () => {
    const h = harness();
    finish(h);
    expect(h.notices).toHaveLength(0);
  });

  it("names the session, and a click opens it", () => {
    const h = harness({ finishNotices: true });
    h.names.set("1", "Date filter");
    finish(h);
    expect(h.notices.map((n) => n.spec.title)).toEqual(["Date filter"]);
    h.notices[0]?.spec.onClick();
    expect(h.jumps).toEqual(["1"]);
    // Its next turn makes the notification old.
    h.alerts.onTurn("1", true);
    expect(h.notices[0]?.closed).toBe(true);
  });

  it("closes when its session goes, so a click never lands on something else", () => {
    const h = harness({ finishNotices: true });
    finish(h);
    h.alerts.onSessionsChanged([{ id: "1", state: "stopped" }]);
    expect(h.notices[0]?.closed).toBe(false);
    h.alerts.onSessionsChanged([]);
    expect(h.notices[0]?.closed).toBe(true);
  });

  it("chimes in place of the system's sound, which stays where no window can chime", () => {
    const h = harness({ finishNotices: true, sound: "chime" });
    finish(h);
    expect([h.chimes(), h.notices[0]?.spec.silent]).toEqual([1, true]);
    h.setWindow(null);
    finish(h);
    expect([h.chimes(), h.notices[1]?.spec.silent]).toEqual([1, false]);
  });

  it("leaves a coordinator's sessions to their coordinator", () => {
    const h = harness({ finishNotices: true });
    h.alerts.onTurn("coordinated", true);
    h.alerts.onTurn("coordinated", false);
    expect(h.notices).toHaveLength(0);
  });

  it("holds to quiet hours, and leaves out what you watched and a turn nobody asked for", () => {
    const h = harness({ finishNotices: true, quietHours: "22:00-08:00" });
    h.setNow(23);
    finish(h);
    h.setNow(14);
    finish(h, true);
    h.setAnyFocused(true);
    finish(h);
    expect(h.notices).toHaveLength(0);
  });
});
