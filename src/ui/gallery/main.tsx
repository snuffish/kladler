// A page of every component in both modes, for screenshots and /design-review. Not shipped in the app.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "@ui-sdk/core/web.css";
import "../fonts.js";
import "../tokens.css";
import "../spark.css";
import "../components.css";
import "../../renderer/chat/chat.css";
import "../../renderer/chat/reading.css";
import "../../renderer/chat/turn.css";
import "../../renderer/chat/fold.css";
import "../../renderer/chat/composer.css";
import "../../renderer/chat/mine.css";
import "../../renderer/chat/band.css";
import "../../renderer/chat/receipt.css";
import "../../renderer/chat/ended.css";
import "../../renderer/handoff/handoff.css";
import "../../renderer/window/window.css";
import "../../renderer/review/review.css";
import "../../renderer/home/home.css";
import "../../renderer/needs-you/needs-you.css";
import "../../renderer/panel/panel.css";
import "../../renderer/session-menu/session-menu.css";
import "../../renderer/usage/usage.css";
import "./gallery.css";
import type { Inbox, InboxPull, PullThread } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { EMPTY_USAGE, type SubagentInfo, type TurnInfo } from "@moonvane/core/protocol";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { MessagePart, UIMessage } from "@tanstack/ai";
import { AskedRows } from "../../renderer/chat/AskedRows.js";
import { Approval, FolderTrust, Question } from "../../renderer/chat/Cards.js";
import { ChatColumn } from "../../renderer/chat/ChatColumn.js";
import { ChatLog } from "../../renderer/chat/ChatLog.js";
import { ClaudeTurn } from "../../renderer/chat/ClaudeTurn.js";
import { Composer } from "../../renderer/chat/Composer.js";
import { type EmptyActions, EmptyMore, EmptySky, useSessionFolder } from "../../renderer/chat/EmptySession.js";
import { withFiles } from "../../renderer/chat/files.js";
import { useAttachments } from "../../renderer/chat/images.js";
import { ReplyMarkdown } from "../../renderer/chat/Markdown.js";
import { Missed, type News } from "../../renderer/chat/Missed.js";
import { Subagents } from "../../renderer/chat/Subagents.js";
import { toolResults } from "../../renderer/chat/turn.js";
import type { Row } from "../../renderer/chat/turn-steps.js";
import { SessionNote, UserMessage } from "../../renderer/chat/UserMessage.js";
import type { FilesInBox } from "../../renderer/chat/use-files.js";
import { WaitingBand } from "../../renderer/chat/WaitingBand.js";
import { FollowCard, type FollowSource, useFollow } from "../../renderer/devops/FollowCard.js";
import { HandoffBanner } from "../../renderer/handoff/HandoffBanner.js";
import { PhaseDoneCard } from "../../renderer/handoff/PhaseDoneCard.js";
import { Home, useHomeDraft } from "../../renderer/home/Home.js";
import { NeedsYou } from "../../renderer/needs-you/NeedsYou.js";
import { NEEDS_YOU_START } from "../../renderer/needs-you/place.js";
import { Panel } from "../../renderer/panel/Panel.js";
import { pullsCount } from "../../renderer/pulls/count.js";
import { PullReview } from "../../renderer/pulls/PullReview.js";
import { PullsView } from "../../renderer/pulls/PullsView.js";
import { PULLS_START } from "../../renderer/pulls/place.js";
import { ReviewView } from "../../renderer/review/ReviewView.js";
import { SessionView } from "../../renderer/session/SessionView.js";
import { SessionClient } from "../../renderer/session/session-client.js";
import { SURFACE_EVENTS } from "../../renderer/session/surface-store.js";
import { RenameSheet } from "../../renderer/session-menu/RenameSheet.js";
import { SessionMenu } from "../../renderer/session-menu/SessionMenu.js";
import { SurfaceWorkersContext } from "../../renderer/surface/SectionWorker.js";
import { SurfaceRenderer } from "../../renderer/surface/SurfaceRenderer.js";
import { SourceReviewContext } from "../../renderer/surface/source-review-context.js";
import { LimitBanner } from "../../renderer/usage/LimitBanner.js";
import { type SessionUsage, UsageMeters } from "../../renderer/usage/UsageMeters.js";
import { useSessionDrag } from "../../renderer/window/drag.js";
import { Panes } from "../../renderer/window/Panes.js";
import { chatOf, sessionOf, shownOf, useRoute } from "../../renderer/window/route.js";
import { type RowActions, RowMenu } from "../../renderer/window/row-menu.js";
import { useRowOrder } from "../../renderer/window/row-order.js";
import { stageOf, workspaceRows } from "../../renderer/window/sessions.js";
import { type SessionEntry, Window } from "../../renderer/window/Window.js";
import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import { DEFAULT_SETTINGS, vimOf } from "../../shared/settings.js";
import { counter, move, panes, sync, type Workspace } from "../../shared/workspaces.js";
import { Button } from "../components/Button.js";
import { Card } from "../components/Card.js";
import { Comment, DraftComment, FoldedDraft } from "../components/Comment.js";
import { Code, DiffLine, FileRow } from "../components/Diff.js";
import { QuestionCard } from "../components/QuestionCard.js";
import { SessionRow } from "../components/SessionRow.js";
import { Spark, type Spinner } from "../components/Spark.js";
import { StatusPill } from "../components/StatusPill.js";
import { StatusRing } from "../components/StatusRing.js";
import { BELT, CRATE_YARD, ROUTE } from "./crate-yard.js";

const reply = [
  "## The chat's text",
  "",
  "Claude's reply as **Markdown**, with `inline code`, a [link](https://example.com) and a list:",
  "",
  "1. Parse the whole text on each update",
  "2. Keep raw <b>HTML</b> as text",
  "",
  "> A quote stays quiet.",
  "",
  "```ts",
  "export function staysInWindow(url: string): boolean {",
  '  return new URL(url).protocol === "app:";',
  "}",
  "```",
  "",
  "```md",
  "---",
  "name: explain",
  "---",
  "",
  "# Map a code area",
  "",
  "Read the **whole** folder first.",
  "```",
].join("\n");

const tool = (id: string, name: string, input: Record<string, unknown>): MessagePart => ({
  type: "tool-call",
  id,
  name,
  arguments: JSON.stringify(input),
  input,
  state: "input-complete",
});
const turn: UIMessage = {
  id: "turn",
  role: "assistant",
  parts: [
    { type: "thinking", content: "The page needs its own origin before the Live frame can trust it." },
    { type: "text", content: "I'll read the shell first." },
    tool("r1", "Read", { file_path: "src/shell.ts" }),
    tool("r2", "Read", { file_path: "src/main.ts" }),
    tool("b1", "Bash", { command: "npm test -- tests/shell.test.ts" }),
    tool("b2", "Bash", { command: "npm run lint" }),
    tool("g1", "Grep", { pattern: "staysInWindow" }),
    { type: "text", content: "Both checks pass. `staysInWindow` now compares **protocol and host**." },
  ],
};
const turnResults = toolResults([
  {
    id: "results",
    role: "assistant",
    parts: [
      { type: "tool-result", toolCallId: "r1", content: "", state: "complete" },
      { type: "tool-result", toolCallId: "r2", content: "", state: "complete" },
      { type: "tool-result", toolCallId: "b1", content: "", state: "error" },
    ],
  },
]);

// A small gradient PNG, so the thumbnail has something to show.
const PIXELS =
  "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";
const asked: UIMessage = {
  id: "asked",
  role: "user",
  parts: [
    { type: "image", source: { type: "data", mimeType: "image/png", value: PIXELS } },
    {
      type: "text",
      content: "The Live frame logs me out. This is what I see:\n```log\nSet-Cookie dropped: SameSite=Lax\n```",
    },
  ],
};
const finished: UIMessage = {
  id: "finished",
  role: "user",
  parts: [{ type: "text", content: "Give the Live frame its own origin" }],
  metadata: {
    mvTurn: { startedAt: Date.UTC(2026, 11, 21, 9, 5), endedAt: Date.UTC(2026, 11, 21, 9, 19), end: "done" },
  },
};
const command: UIMessage = { id: "cmd", role: "user", parts: [{ type: "text", content: "! npm run lint" }] };
const LOG = "/Users/kim/shop-web/logs/build.log";
const SPEC = "/Users/kim/Downloads/checkout-spec.pdf";
const withTwoFiles: UIMessage = {
  id: "files",
  role: "user",
  parts: [{ type: "text", content: withFiles("Can you check why this fails?", [LOG, SPEC]) }],
};
/** Two files waiting in the box; the gallery has no preload to ask where a picked file is. */
const twoFiles: FilesInBox = {
  files: [
    { path: LOG, size: 43_008 },
    { path: SPEC, size: 1_258_291 },
  ],
  problems: [],
  attach: () => Promise.resolve(),
  remove: () => undefined,
  take: () => [],
};
const output: UIMessage = {
  id: "out",
  role: "system",
  parts: [],
  metadata: {
    vcBash: { command: "npm run lint", output: "src/shell.ts:12 unused import", exitCode: 1, timedOut: false },
  },
};
const failed: UIMessage = {
  id: "stop",
  role: "system",
  parts: [{ type: "text", content: "Claude Code stopped: the process exited with code 1" }],
  metadata: { vcNotice: true },
};
/** A turn that an error broke, then one that was stopped. */
const endedEarly: UIMessage[] = (
  [
    { end: "error", error: "API Error: 529 overloaded_error" },
    { end: "stopped", error: undefined },
  ] as const
).flatMap(({ end, error }) => [
  {
    ...finished,
    id: end,
    metadata: { mvTurn: { ...(finished.metadata?.mvTurn as TurnInfo), end, ...(error ? { error } : {}) } },
  },
  { ...turn, id: `${end}-turn`, parts: turn.parts.slice(0, 5) },
]);

/** What the newest turn comes to while you read older ones. */
const missedNews: News[] = [
  { ring: "done", what: "Done 10:19", detail: "The Live frame has its own origin." },
  { ring: "waiting", what: "Waiting for you", detail: "to run a command" },
  { ring: "error", what: "Ended with an error 10:11", detail: "Claude stopped halfway. The API was overloaded." },
  { ring: "idle", what: "You stopped it 10:11", detail: "Stopped before an answer" },
];

const commands = [
  { name: "review", description: "Review the current diff", argumentHint: "" },
  { name: "compact", description: "Free up context", argumentHint: "[focus]" },
  { name: "code-review", description: "Review a pull request for bugs", argumentHint: "[effort] [target]" },
  // More than the menu shows at once, so ↑ and ↓ can be checked past its last row.
  ...["init", "help", "clear", "memory", "cost", "doctor", "model", "status", "login", "hooks"].map((name) => ({
    name,
    description: `The ${name} command`,
    argumentHint: "",
  })),
];

/** The message box with its own draft and pasted images; sending empties both. */
const changes: FileDiff[] = [
  {
    path: "src/ui/components/Spark.tsx",
    status: "modified",
    binary: false,
    added: 2,
    removed: 1,
    blob: "gallery0",
    hunks: [
      {
        oldStart: 11,
        oldLines: 3,
        newStart: 11,
        newLines: 4,
        section: "export function Spark({ size }: SparkProps) {",
        lines: [
          { kind: "context", text: "  const d = sparkPath(size);", old: 11, new: 11 },
          { kind: "del", text: "  return <svg width={size}>{d}</svg>;", old: 12 },
          { kind: "add", text: '  const label = "Claude is working";', new: 12 },
          { kind: "add", text: "  return <svg width={size} aria-label={label}>{d}</svg>;", new: 13 },
          { kind: "context", text: "}", old: 13, new: 14 },
        ],
      },
    ],
  },
  {
    path: "docs/spinner.md",
    status: "added",
    binary: false,
    added: 1,
    removed: 0,
    blob: "gallery1",
    hunks: [
      {
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 1,
        section: "",
        lines: [{ kind: "add", text: "# The spinners", new: 1 }],
      },
    ],
  },
  { path: "assets/icon.png", status: "modified", binary: true, added: 0, removed: 0, blob: "gallery2", hunks: [] },
];

const FOLLOWED = { organization: "shop", id: 9106, title: "Stop retrying when the order is cancelled" };
const FOLLOW: FollowSource = {
  watch: (fn) => {
    const pull = { organization: "shop", projectId: "p1", repositoryId: "r1", id: 1493, url: "https://example.com" };
    const item = { ...FOLLOWED, url: "https://example.com", of: null };
    const move = { what: "state" as const, rev: 4, from: "In review", to: "Done", comment: null, filled: [] };
    const hours = { left: 2, field: "Microsoft.VSTS.Scheduling.RemainingWork" };
    const stays = { id: 9012, state: "Active" };
    const follow = { when: "merged" as const, pull, changes: [{ kind: "move" as const, item, move, hours }], stays };
    fn({ item: FOLLOWED, sessions: [], at: Date.now(), follow });
    return () => undefined;
  },
  link: async () => ({ state: "sent" }),
  move: async () => ({ state: "sent" }),
  answer: async () => undefined,
};
const NO_FOLLOW: FollowSource = { ...FOLLOW, watch: () => () => undefined };

function GalleryFollow() {
  const following = useFollow(FOLLOW);
  return following && <FollowCard following={following} />;
}

/** An empty session with all it can show. */
const EMPTY: EmptyActions = {
  cwd: "/Users/me/work/shop-web",
  read: async () => ({
    branch: "main",
    uncommitted: 5,
    files: ["src/vat.ts", "src/total.ts", "src/email.tsx"],
    earlier: 6,
    last: {
      sessionId: "past",
      title: "Cart total rounding",
      at: Date.now() - 3_600_000,
      result: "The order total is now rounded once.",
      end: "done",
    },
  }),
  onReview: () => undefined,
  onContinue: async () => undefined,
};

function EmptySession() {
  const { state, error } = useSessionFolder(EMPTY.read, true, true);
  return (
    <div className="gallery-empty">
      <div className="kd-column" data-empty>
        <EmptySky cwd={EMPTY.cwd} folder={state} draft="" loaded />
        <GalleryComposer start="" />
        <EmptyMore folder={state} error={error} onStarter={() => undefined} {...EMPTY} />
      </div>
    </div>
  );
}

function GalleryComposer(props: { start: string; queued?: { id: string; text: string }[]; files?: FilesInBox }) {
  const { start, queued = [], files } = props;
  const [value, setValue] = useState(start);
  const [problem, setProblem] = useState("");
  const images = useAttachments(setProblem);
  return (
    <div>
      <Composer
        value={value}
        onChange={setValue}
        onSend={() => {
          images.take();
          setValue("");
        }}
        onEscape={() => false}
        disabled={false}
        oneLine={false}
        errors={problem ? [problem] : []}
        queued={queued}
        onSendNow={() => undefined}
        onDelete={() => undefined}
        commands={commands}
        history={["Read the shell first"]}
        attachments={images.attachments}
        onAttach={(files) => void images.attach(files)}
        onRemoveAttachment={images.remove}
        onReplaceAttachment={(id, file) => void images.replace(id, file)}
        files={files}
        focusSignal={0}
      />
    </div>
  );
}

const spinners: { spinner: Spinner; name: string; use: string }[] = [
  { spinner: "none", name: "Still", use: "Icon, idle" },
  { spinner: "orbit", name: "Moonlit orbit", use: "Working" },
  { spinner: "turn", name: "Turn", use: "Working, picked" },
  { spinner: "twinkle", name: "Twinkle", use: "Working, picked" },
  { spinner: "arc", name: "Arc", use: "Working, picked" },
  { spinner: "breathe", name: "Breathe", use: "Launch" },
  { spinner: "ripple", name: "Ripple", use: "Card arrived" },
];

/** Home in a folder with sessions before it. */
function GalleryHome() {
  const draft = useHomeDraft();
  return (
    <Home
      mac
      draft={draft}
      lastFolder={null}
      covered={false}
      defaultModel="Opus 5.5 · high"
      now={HOME_NOW}
      recent={[
        { path: "/Users/snuffish/Projects/moonvane", name: "moonvane", lastUsed: HOME_NOW - 86_400_000, sessions: 1 },
        { path: "/Users/snuffish/dotfiles", name: "dotfiles", lastUsed: HOME_NOW - 7 * 86_400_000, sessions: 1 },
      ]}
      pickFolder={async () => null}
      readFolder={readGalleryFolder}
      busy={[]}
      onStart={async () => undefined}
      onOpenCloud={async () => undefined}
      openPlans={async () => []}
      onRunPlan={async () => undefined}
      onNewPlan={() => undefined}
      onReview={async () => undefined}
      onContinue={async () => undefined}
      onResume={() => undefined}
    />
  );
}
const readGalleryFolder = async () => ({ branch: "main", uncommitted: 0, files: [], earlier: 0, last: null });

/** A receipt's row for the call that asked an agent. */
const askedRow = ({ id, description }: SubagentInfo): Row => ({
  key: id,
  label: description,
  status: "done",
  path: null,
  surface: null,
  word: "",
  lines: null,
  done: 1,
  failed: 0,
});

/** Two agents of one session: one still running, one done. */
const galleryAgents: SubagentInfo[] = [
  {
    id: "a1",
    toolUseId: "a1",
    parentId: null,
    description: "Map the checkout flow",
    agentType: "Explore",
    prompt: "Find every file the checkout page uses and how they connect.",
    status: "completed",
    background: false,
    startedAt: Date.now() - 95_000,
    endedAt: Date.now() - 40_000,
    tokens: 18_400,
    toolUses: 9,
    summary: null,
    result: "Checkout lives in `src/checkout/`: `Cart.tsx` posts to `api/orders.ts`.",
    steps: [
      { kind: "tool", id: "g1", name: "Grep", detail: "checkout", status: "done" },
      { kind: "text", text: "The page is `src/checkout/Page.tsx`; it renders `Cart` and `Pay`." },
    ],
    droppedSteps: 0,
  },
  {
    id: "a2",
    toolUseId: "a2",
    parentId: null,
    description: "Find the auth code",
    agentType: "general-purpose",
    prompt: null,
    status: "running",
    background: true,
    startedAt: Date.now() - 34_000,
    endedAt: null,
    tokens: 1_500,
    toolUses: 2,
    summary: null,
    result: null,
    steps: [
      { kind: "text", text: "Searching the repo for the login flow." },
      { kind: "tool", id: "r1", name: "Read", detail: "src/auth/session.ts", status: "running" },
    ],
    droppedSteps: 0,
  },
];

/** The same two agents as workers on one shared surface. */
const galleryWorkers = {
  list: galleryAgents.map((a) => ({ ...a, name: a.status === "running" ? "api" : "web" })),
  stop: () => undefined,
  note: () => undefined,
};

/** The Rename sheet behind a button, like the ⌘N sheet. */
function GalleryRename() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Rename…
      </Button>
      {open && (
        <RenameSheet
          name="Fix the login"
          unnamed="shop"
          rename={async () => undefined}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const windowSessions: SessionEntry[] = [
  { id: "a", name: "moonvane", ring: "waiting", status: "Question", age: "2m", path: "~/Projects/moonvane" },
  {
    id: "b",
    name: "payment-api",
    ring: "working",
    status: "Working",
    age: "now",
    path: "~/Projects/payment-api",
  },
  { id: "c", name: "dotfiles", ring: "idle", status: "Idle", age: "3h", path: "~/dotfiles" },
  { id: "d", name: "shop", ring: "done", status: "Done", age: "12m", path: "~/Projects/shop" },
  { id: "e", name: "shop-api", ring: "working", status: "Working", age: "now", path: "~/Projects/shop-api" },
  { id: "f", name: "notes", ring: "idle", status: "Idle", age: "1d", path: "~/notes" },
];

/** The sidebar's three kinds of row, made the way main makes them: moonvane and payment-api as a group, shop
 * beside shop-api over notes as a split, and dotfiles alone. */
function windowRows() {
  const newId = counter();
  const paneOf = (rows: readonly Workspace[], s: string) => {
    const pane = rows.flatMap((r) => panes(r.root)).find((p) => p.tabs.includes(s));
    if (!pane) throw new Error(`No pane holds ${s}`);
    return pane.id;
  };
  let rows = sync(
    [],
    windowSessions.map((s) => s.id),
    newId,
  );
  rows = move(rows, "b", { pane: paneOf(rows, "a"), zone: "centre" }, newId);
  rows = move(rows, "e", { pane: paneOf(rows, "d"), zone: "right" }, newId);
  rows = move(rows, "f", { pane: paneOf(rows, "d"), zone: "bottom" }, newId);
  return workspaceRows(rows, windowSessions);
}

/** A fixed clock, so the home view's ages are the same on every screenshot. */
const HOME_NOW = Date.UTC(2026, 11, 16);

const hoursFrom = (h: number) => HOME_NOW / 1000 + h * 3600;
const tokens = (n: number) => ({ input: n, output: n / 4, cacheRead: n * 6, cacheWrite: n / 2 });
const usageSample: SessionUsage[] = [
  {
    id: "a",
    name: "moonvane",
    usage: {
      ...EMPTY_USAGE,
      costUsd: 3.42,
      turns: 14,
      tokens: tokens(80_000),
      rateLimits: [
        { window: "five_hour", utilization: 42, resetsAt: hoursFrom(2.2), status: "allowed" },
        { window: "seven_day", utilization: 81, resetsAt: hoursFrom(76), status: "allowed_warning" },
      ],
    },
  },
  { id: "b", name: "payment-api", usage: { ...EMPTY_USAGE, costUsd: 0.87, turns: 3, tokens: tokens(9000) } },
];

const threadsSample: PullThread[] = [
  {
    id: 1,
    status: "active",
    path: null,
    line: null,
    removed: false,
    iteration: null,
    comments: [
      {
        id: 1,
        author: "Jonas B",
        text: "Looks good overall. Can we keep the old size as the default?",
        published: new Date(HOME_NOW - 3 * 3_600_000).toISOString(),
      },
    ],
  },
  {
    id: 2,
    status: "fixed",
    path: "src/ui/components/Spark.tsx",
    line: 13,
    removed: false,
    iteration: null,
    comments: [
      {
        id: 1,
        author: "Jonas B",
        text: "Should the label say what Claude is working on?",
        published: new Date(HOME_NOW - 2 * 3_600_000).toISOString(),
      },
      {
        id: 2,
        author: "Anna Lind",
        text: "Not yet, the session view says it.",
        published: new Date(HOME_NOW - 3_600_000).toISOString(),
      },
    ],
  },
];

const pullSample = (
  id: number,
  group: InboxPull["group"],
  title: string,
  author: string,
  vote: InboxPull["reviewers"][number]["vote"],
): InboxPull => ({
  organization: "contoso",
  project: "Shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id,
  title,
  author: { id: author, name: author },
  created: new Date(HOME_NOW - (id % 30) * 3_600_000).toISOString(),
  draft: id === 1475,
  source: `feature/${id}`,
  target: "main",
  head: "abc123",
  conflicts: false,
  reviewers: [
    { id: "me", name: "Sam K", vote, required: true },
    { id: "jonas", name: "Jonas B", vote: 5, required: false },
  ],
  stats: { files: 9, added: 312, removed: 48 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: {
    build: "passed",
    policies: { passed: 1, required: 2 },
    list: [
      { id: "Build", name: "Build", about: "build", state: "passed", blocking: true },
      { id: "Work item linking", name: "Work item linking", about: "other", state: "passed", blocking: false },
      {
        id: "Minimum number of reviewers",
        name: "Minimum number of reviewers",
        about: "votes",
        state: "failed",
        blocking: true,
      },
    ],
  },
  url: `https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/${id}`,
  me: "me",
  askedAs: "me",
  group,
  firstRead: null,
  toWorkThrough: null,
});

const inboxSample: Inbox = {
  state: "synced",
  at: new Date(HOME_NOW - 60_000).toISOString(),
  pulls: [
    {
      ...pullSample(1482, "waiting", "Checkout: retry failed card payments", "Anna Lind", 0),
      firstRead: {
        state: "read",
        read: {
          summary:
            "Retries a declined card payment up to three times with backoff, and shows the shopper a retry message instead of an error page.",
          order: [
            { path: "src/payments/retry.ts", why: "The retry policy everything else calls." },
            { path: "src/payments/charge.ts", why: "Where a charge now goes through the retry." },
            { path: "src/checkout/PaymentError.tsx", why: "What the shopper sees while it retries." },
          ],
          comments: [],
          signals: { minutes: 25, likelyBugs: 1, testsAdded: true },
          chapters: null,
          walk: null,
        },
      },
    },
    pullSample(1475, "waiting", "Upgrade Node to 22 in pipelines", "Sara K", 0),
    pullSample(1466, "updated", "Order history: infinite scroll", "Mikael R", -5),
    pullSample(1484, "yours", "Account header: split layout", "Sam K", 0),
  ],
  failures: [],
  error: null,
};

const noActions: RowActions = {
  newIn: () => undefined,
  rename: () => undefined,
  diffSince: () => undefined,
  reviewFile: () => undefined,
  markDone: () => undefined,
  handOff: () => undefined,
  runPlan: () => undefined,
  backToCli: () => undefined,
  archive: () => undefined,
  openCloud: () => undefined,
  bringHome: () => undefined,
  pin: () => undefined,
};

function WindowSample() {
  const drag = useSessionDrag(() => undefined);
  const { rows, ...order } = useRowOrder(windowRows(), drag.session !== null);
  const { route: at, go } = useRoute();
  const route = shownOf(at, windowSessions, "a", []);
  const session = sessionOf(route);
  const stage = stageOf(rows, session);
  const show = (id: string) => go(chatOf(id));
  return (
    <div className="gallery-window">
      <Window
        pullsCrumb={null}
        zen={null}
        mac
        rows={rows}
        order={order}
        waiting={2}
        pulls={pullsCount(inboxSample)}
        work={0}
        workStatus=""
        workCrumb={null}
        pullsStatus={null}
        route={route}
        behind={route}
        go={go}
        onPick={show}
        onTheme={() => undefined}
        onZoom={() => undefined}
        onSettings={() => undefined}
        onTour={() => undefined}
        tourCrumb=""
        vim={{ ...vimOf(DEFAULT_SETTINGS), keys: DEFAULT_KEYS }}
        onFeedback={() => undefined}
        onDropFolder={() => undefined}
        drag={drag}
        onNext={() => undefined}
        onNew={() => undefined}
        onShortcuts={() => undefined}
        onPalette={() => undefined}
        onRename={() => undefined}
        onMarkDone={() => undefined}
        onArchive={() => undefined}
        onHandOff={() => undefined}
        onPanes={() => undefined}
        rowActions={noActions}
        notice={null}
        onNotice={() => undefined}
        messages={[]}
        setup={null}
        meters={
          <UsageMeters
            sessions={usageSample}
            now={HOME_NOW}
            warnAt={80}
            spendByDay={() =>
              Promise.resolve([
                { day: "2026-12-16", usd: 4.29 },
                { day: "2026-12-15", usd: 11.8 },
                { day: "2026-12-12", usd: 2.05 },
              ])
            }
          />
        }
        banner={null}
      >
        {route.view === "pulls" ? (
          <PullsView
            onReviewing={() => undefined}
            inbox={inboxSample}
            now={HOME_NOW}
            onSignIn={() => undefined}
            onSyncNow={() => undefined}
            diff={() => Promise.resolve(changes)}
            iterations={() => Promise.resolve([])}
            merge={() => Promise.reject(new Error("no merge in the gallery"))}
            onMergeFailed={() => undefined}
            startStep={() => undefined}
            starting={[]}
            at={PULLS_START}
            onAt={() => undefined}
            onOpen={() => undefined}
            yours={{
              fix: () => Promise.reject(new Error("no fix in the gallery")),
              reply: () => Promise.reject(new Error("no reply in the gallery")),
              fixState: () => Promise.resolve(null),
              push: () => Promise.reject(new Error("no push in the gallery")),
              bringIn: () => Promise.reject(new Error("no push in the gallery")),
              askReReview: () => Promise.reject(new Error("no re-review in the gallery")),
              suggest: () => Promise.resolve([]),
              ringOf: () => null,
              seen: () => Promise.resolve(),
              read: () => Promise.resolve(),
              onOpenSession: () => undefined,
            }}
            pushRead={() => Promise.reject(new Error("No read"))}
            lines={() => Promise.resolve([])}
            threads={() => Promise.resolve([])}
            post={() => Promise.resolve({ posted: 0, settled: 0, error: null, unsure: false })}
          />
        ) : (
          <>
            <p className="gallery-window-stage">The selected session's view</p>
            {stage && session && (
              <div className="kd-window-area">
                <Panes
                  row={stage}
                  shown={session}
                  onSelect={show}
                  onOwnRow={() => undefined}
                  onResize={() => undefined}
                  onMaximize={() => undefined}
                  maximized={false}
                  drag={drag}
                  mac
                  vimKeys
                  actions={noActions}
                  onPlace={() => undefined}
                />
              </div>
            )}
          </>
        )}
      </Window>
    </div>
  );
}

function Theme({ mode }: { mode: "mocha" | "latte" }) {
  const [needsAt, setNeedsAt] = useState(NEEDS_YOU_START);
  return (
    <section className="gallery-theme" data-theme={mode}>
      <h2 className="gallery-caps">{mode.toUpperCase()} · THE SPARK</h2>
      <div className="gallery-row">
        {spinners.map(({ spinner, name, use }) => (
          <figure key={spinner} className="gallery-tile">
            <Spark size={64} spinner={spinner} label={`${name} spinner`} />
            <figcaption>{name}</figcaption>
            <span className="gallery-sizes">
              {[12, 14, 16, 20].map((size) => (
                <Spark key={size} size={size} spinner={spinner} />
              ))}
            </span>
            <span className="gallery-caps">{use}</span>
          </figure>
        ))}
      </div>
      <h2 className="gallery-caps">BUTTONS</h2>
      <div className="gallery-row">
        <Button variant="primary" kbd="⌘↵">
          Answer
        </Button>
        <Button variant="secondary">Skip</Button>
        <Button variant="quiet" kbd="⌘K">
          Search
        </Button>
        <Button variant="primary" disabled>
          Answer
        </Button>
        <Button variant="secondary" disabled>
          Skip
        </Button>
      </div>
      <h2 className="gallery-caps">STATUS RINGS AND PILLS</h2>
      <div className="gallery-row gallery-sizes">
        {(["idle", "waiting", "working", "done"] as const).map((state) =>
          ([12, 14, 16] as const).map((size) => <StatusRing key={`${state}${size}`} state={state} size={size} />),
        )}
        <StatusPill state="waiting" count={2} />
        <StatusPill state="working" />
        <StatusPill state="done" />
        <StatusPill state="error" />
      </div>
      <h2 className="gallery-caps">CARDS</h2>
      <div className="gallery-cards">
        <Card label="TOOL · Edit src/ui/tokens.css" ring="done">
          <p className="gallery-text">Card body text on the raised surface.</p>
        </Card>
        <QuestionCard
          session="moonvane"
          question="Which part of step 1 should come next?"
          options={[
            { label: "Base components (recommended)", description: "Buttons, cards and status marks" },
            { label: "Icon assets", description: "The Dock and menu-bar images" },
          ]}
          onAnswer={() => undefined}
          onSkip={() => undefined}
        />
        <QuestionCard
          session="moonvane"
          question="Done already"
          options={[]}
          answered="Base components (recommended)"
          onAnswer={() => undefined}
          onSkip={() => undefined}
        />
      </div>
      <h2 className="gallery-caps">WINDOW</h2>
      <WindowSample />
      <h2 className="gallery-caps">HOME</h2>
      <div className="gallery-home">
        <GalleryHome />
      </div>
      <h2 className="gallery-caps">SESSION MENU</h2>
      <div className="gallery-session-menu">
        <SessionMenu
          mac
          settings={{
            model: null,
            effort: "high",
            mode: "acceptEdits",
            readOnly: false,
            models: [
              {
                value: "default",
                displayName: "Opus 5.5",
                description: "",
                resolvedModel: null,
                efforts: ["low", "medium", "high", "xhigh", "max"],
              },
              {
                value: "sonnet",
                displayName: "Sonnet 5.5",
                description: "",
                resolvedModel: null,
                efforts: ["low", "medium", "high"],
              },
              { value: "haiku", displayName: "Haiku 5.5", description: "", resolvedModel: null, efforts: [] },
            ],
          }}
          current="claude-opus-5-5"
          context={{ percent: 41 }}
          live
          change={() => undefined}
          onReset={() => undefined}
          onCompact={() => undefined}
          onRename={() => undefined}
          done={false}
          onMarkDone={() => undefined}
          onArchive={() => undefined}
          onBackToCli={() => undefined}
          onHandOff={() => undefined}
          starting={false}
          onRunPlan={() => undefined}
        />
        <GalleryRename />
      </div>
      <h2 className="gallery-caps">MENU-BAR PANEL</h2>
      <div className="gallery-panel">
        <Panel
          waiting={[
            {
              sessionId: "2",
              since: HOME_NOW - 2 * 60_000,
              card: { id: "pa", kind: "approval", tool: "Bash", detail: "npm test", rule: "Bash(npm test)" },
            },
            {
              sessionId: "1",
              since: HOME_NOW - 2 * 60_000,
              card: { id: "pb", kind: "approval", tool: "Edit", detail: "src/app.ts", rule: null },
            },
          ]}
          answer={async () => true}
          onOpen={() => undefined}
          problem=""
        />
      </div>
      <h2 className="gallery-caps">NEEDS YOU</h2>
      <NeedsYou
        wrap={false}
        go={() => undefined}
        buildsTrouble={null}
        onFix={() => undefined}
        onNotNow={() => undefined}
        onOpenComment={() => undefined}
        onOpenCloud={() => undefined}
        earlier={[]}
        onReopen={() => undefined}
        queue={[
          {
            sessionId: "1",
            since: HOME_NOW - 2 * 60_000,
            card: {
              id: "t",
              kind: "trust",
              cwd: "~/Projects/moonvane",
              settings: { files: ["CLAUDE.md"], hooks: [], mcpServers: [], unreadable: [] },
            },
          },
          {
            sessionId: "2",
            since: HOME_NOW - 2 * 60_000,
            card: { id: "a", kind: "approval", tool: "Bash", detail: "npm test", rule: "Bash(npm test)" },
          },
          {
            sessionId: "2",
            since: HOME_NOW - 2 * 60_000,
            card: {
              id: "q",
              kind: "question",
              questions: [
                {
                  question: "Which page first?",
                  header: "Page",
                  multiSelect: false,
                  options: [
                    { label: "Home (recommended)", description: "The first-run view" },
                    { label: "Settings", description: "The ⌘, window" },
                  ],
                },
              ],
            },
          },
          {
            sessionId: "1",
            since: HOME_NOW - 11 * 60_000,
            card: {
              kind: "surface",
              id: "sc",
              title: "Account header",
              slot: "stage",
              asker: "Main",
              confidence: "medium",
              recommended: null,
              choices: [],
              multi: false,
              openedAt: HOME_NOW - 11 * 60_000,
            },
          },
        ]}
        sending={[
          {
            sessionId: "1",
            since: HOME_NOW - 2 * 60_000,
            card: { id: "s", kind: "approval", tool: "Edit", detail: "src/app.ts", rule: null },
          },
        ]}
        said="Your answer goes to moonvane in 8 seconds. U undoes it."
        at={needsAt}
        onAt={setNeedsAt}
        answer={() => undefined}
        undo={() => undefined}
        sessionName={(id) => (id === "1" ? "moonvane" : "dotfiles")}
        now={HOME_NOW}
        onHandOff={() => undefined}
        onNewSession={() => undefined}
        mac
      />
      <h2 className="gallery-caps">SESSIONS</h2>
      <div>
        <SessionRow
          name="moonvane"
          state="waiting"
          status="Question"
          age="2m"
          path="~/src/moonvane"
          workLeft={{ files: 3, commits: 2 }}
          selected
          kbd="⌘1"
          onSelect={() => undefined}
        />
        <SessionRow
          name="payment-api"
          state="working"
          status="Working"
          age="40s"
          path="~/src/payment-api"
          selected={false}
          kbd="⌘2"
          onSelect={() => undefined}
        />
        <SessionRow
          name="dotfiles"
          state="idle"
          status="Idle"
          age="3h"
          path="~/dotfiles"
          selected={false}
          onSelect={() => undefined}
        />
        <SessionRow
          name="Earlier filters"
          state="done"
          status="Done"
          age="1h"
          path="~/src/moonvane"
          checked={{ tests: "passed", count: 212 }}
          selected={false}
          onSelect={() => undefined}
        />
        <SessionRow
          name="Sidebar counts"
          state="done"
          status="Done"
          age="2h"
          path="~/src/moonvane"
          checked={{ tests: "none" }}
          selected={false}
          onSelect={() => undefined}
        />
      </div>
      <h2 className="gallery-caps">MENU</h2>
      <RowMenu
        className="gallery-menu-area"
        tabIndex={0}
        session={{
          id: "1",
          name: "moonvane",
          ring: "waiting",
          status: "Question",
          age: "2m",
          path: "~/src/moonvane",
        }}
        mac
        vimKeys
        actions={noActions}
        onPlace={() => undefined}
      >
        <p className="gallery-text">Right-click here, or focus it and press ⇧F10.</p>
      </RowMenu>
      <h2 className="gallery-caps">REVIEW</h2>
      <div className="gallery-cards">
        <div>
          <FileRow
            status="modified"
            name="tokens.css"
            path="src/ui/tokens.css"
            title="src/ui/tokens.css"
            adds={12}
            dels={3}
            viewed={false}
            changed
            suggested
            comments={2}
            onToggleViewed={() => undefined}
            onPick={() => undefined}
          />
          <FileRow
            status="added"
            name="Spark.tsx"
            path="src/ui/components/Spark.tsx"
            title="src/ui/components/Spark.tsx"
            adds={58}
            dels={0}
            viewed
            changed={false}
            comments={0}
            onToggleViewed={() => undefined}
            onPick={() => undefined}
          />
        </div>
        <div>
          <DiffLine kind="ctx" oldNo={11} newNo={11}>
            <Code kind="keyword">export</Code> <Code kind="keyword">function</Code> <Code kind="function">Spark</Code>(
            <Code kind="punct">{"{"}</Code> size <Code kind="punct">{"}"}</Code>)
          </DiffLine>
          <DiffLine kind="del" oldNo={12}>
            {"  "}
            <Code kind="keyword">return</Code> <Code kind="tag">{"<svg"}</Code> <Code kind="attr">width</Code>=
            <Code kind="string">"16"</Code>
          </DiffLine>
          <DiffLine kind="add" newNo={12}>
            {"  "}
            <Code kind="keyword">return</Code> <Code kind="type">{"<Spark"}</Code> <Code kind="attr">size</Code>=
            <Code kind="punct">{"{"}</Code>
            <Code kind="number">16</Code>
            <Code kind="punct">{"}"}</Code>
          </DiffLine>
          <DiffLine kind="ctx" oldNo={13} newNo={13}>
            <Code kind="comment">{"// the moon circles once per two cycles"}</Code>
          </DiffLine>
        </div>
        <Comment author="anna" when="10m">
          Should Orbit run at 12px only?
        </Comment>
        <DraftComment onAdd={() => undefined} onEdit={() => undefined} onDiscard={() => undefined}>
          Orbit covers 12 and 16px; 14px rows use Twinkle, as DESIGN.md says.
        </DraftComment>
        <FoldedDraft text="Orbit covers 12 and 16px; 14px rows use Twinkle." onOpen={() => undefined} />
      </div>
      <h2 className="gallery-caps">LIMIT BANNER</h2>
      <LimitBanner
        usages={[
          {
            ...EMPTY_USAGE,
            rateLimits: [{ window: "five_hour", utilization: 100, resetsAt: hoursFrom(2.2), status: "rejected" }],
          },
        ]}
        now={HOME_NOW}
      />
      <h2 className="gallery-caps">REVIEW TAB</h2>
      <div className="gallery-review">
        <ReviewView
          onChat={() => undefined}
          sessionId="1"
          link="9f2c41d7"
          diff={() => Promise.resolve(changes)}
          reviewed={() => Promise.resolve()}
          open={() => Promise.resolve()}
          send={() => undefined}
          lines={() => Promise.resolve(Array.from({ length: 24 }, (_, i) => `  // line ${i + 1} of Spark.tsx`))}
          revert={() => Promise.resolve()}
        />
      </div>
      <h2 className="gallery-caps">A TEAMMATE'S PULL REQUEST</h2>
      <div className="gallery-review">
        <PullReview
          onReviewing={() => undefined}
          readYours={undefined}
          pull={{
            ...pullSample(1482, "waiting", "Checkout: retry failed card payments", "Anna Lind", 0),
            firstRead: {
              state: "read",
              read: {
                summary: "",
                order: [],
                comments: [
                  {
                    path: "src/ui/components/Spark.tsx",
                    line: 12,
                    text: "The label is fixed: should it name what Claude is working on?",
                  },
                  { path: "src/ui/components/Spark.tsx", line: 40, text: "Is the reduced-motion case covered?" },
                ],
                signals: null,
                chapters: null,
                walk: null,
              },
            },
          }}
          diff={() => Promise.resolve(changes)}
          iterations={() => Promise.resolve([])}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={() => Promise.resolve(Array.from({ length: 24 }, (_, i) => `  // line ${i + 1} of Spark.tsx`))}
          now={HOME_NOW}
          syncedAt="2026-12-16T11:58:00Z"
          threads={() => Promise.resolve(threadsSample)}
          post={() => Promise.resolve({ posted: 0, settled: 0, error: null, unsure: false })}
          onBack={() => undefined}
        />
      </div>
      <h2 className="gallery-caps">CHAT TEXT</h2>
      <div className="gallery-chat">
        <ReplyMarkdown source={reply} />
      </div>
      <h2 className="gallery-caps">THE USER'S MESSAGE</h2>
      <div className="gallery-chat">
        <UserMessage message={asked} />
        <UserMessage message={command} />
        <UserMessage message={withTwoFiles} />
        <SessionNote message={output} />
        <SessionNote message={failed} />
      </div>
      <h2 className="gallery-caps">EMPTY SESSION</h2>
      <EmptySession />
      <h2 className="gallery-caps">CHAT LOG</h2>
      <div className="gallery-chat">
        <ChatLog
          messages={[finished, turn, command, { ...turn, id: "running", parts: turn.parts.slice(0, 4) }]}
          busy
          working
          sent={0}
          onMissed={() => undefined}
          onStop={() => undefined}
          onRewind={() => undefined}
          waiting={null}
          cards={null}
        />
      </div>
      <h2 className="gallery-caps">SUBAGENTS</h2>
      <div className="gallery-chat">
        <Subagents
          cards={[{ id: "q", kind: "question", questions: [], agent: "a2" }]}
          calls={new Set(galleryAgents.flatMap((a) => a.toolUseId ?? []))}
          slot={{
            list: [
              ...galleryAgents,
              ...galleryAgents.slice(1).map((a) => ({ ...a, id: "a3", toolUseId: "a3", parentId: "a2" })),
            ],
            stop: () => undefined,
            note: () => undefined,
            noteSent: null,
            overlay: (c) => c,
          }}
        >
          <AskedRows rows={galleryAgents.map(askedRow)} onMore={() => undefined} />
        </Subagents>
      </div>
      <h2 className="gallery-caps">CARDS IN THE CHAT</h2>
      <div className="gallery-chat">
        <Approval
          card={{
            id: "a",
            kind: "approval",
            tool: "Bash",
            detail: "npm run test -- --reporter=dot",
            rule: "Bash(npm run test:*)",
          }}
          onAnswer={() => undefined}
          onReview={() => undefined}
        />
        <FolderTrust
          card={{
            id: "t",
            kind: "trust",
            cwd: "~/Projects/shop",
            settings: {
              files: [".claude/settings.json", ".mcp.json", "CLAUDE.md", ".claude/skills"],
              hooks: [
                { event: "SessionStart", matcher: null, command: "npm ci --silent" },
                { event: "PreToolUse", matcher: "Bash", command: "./scripts/guard.sh" },
              ],
              mcpServers: [
                { name: "postgres", run: "npx @modelcontextprotocol/server-postgres postgres://localhost/shop" },
              ],
              unreadable: [],
            },
          }}
          onAnswer={() => undefined}
        />
        <Question
          card={{
            id: "q",
            kind: "question",
            questions: [
              {
                question: "Which layout should the window use?",
                header: "Layout",
                multiSelect: false,
                options: [
                  {
                    label: "Queue (recommended)",
                    description: "Sessions at the left, Needs you on top",
                    preview:
                      "<div style='display:flex;gap:6px;height:120px'><div style='width:72px;border:1px solid'>Sessions</div><div style='flex:1;border:1px solid'>Needs you</div></div>",
                  },
                  { label: "Tabs", description: "One session per tab" },
                ],
              },
              { question: "Anything else?", header: "Extras", multiSelect: true, options: [] },
            ],
          }}
          onAnswer={() => undefined}
        />
      </div>
      <h2 className="gallery-caps">THE BAND OVER THE MESSAGE BOX</h2>
      <div className="gallery-chat">
        <WaitingBand
          cards={[{ id: "a", kind: "approval", tool: "Bash", detail: "npm run build", rule: "Bash(npm run build:*)" }]}
          since={undefined}
          answer={() => undefined}
          onReview={() => undefined}
          onHandOff={() => undefined}
          childId=""
        >
          {null}
        </WaitingBand>
        <PhaseDoneCard
          done={{
            phase: 2,
            name: "Receipts",
            plan: null,
            file: "docs/plan.md",
            ticked: true,
            tests: { command: "npm test", result: "passed", count: 212, at: Date.now() - 60_000 },
            uncommitted: 0,
            pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
            tokens: 612_000,
          }}
          now={Date.now()}
          onWrite={() => undefined}
          onReview={() => undefined}
          onKeep={() => undefined}
          onCompact={() => undefined}
        />
        <GalleryFollow />
      </div>
      <h2 className="gallery-caps">MESSAGE BOX</h2>
      <div className="gallery-composers">
        <GalleryComposer start="" />
        <GalleryComposer start="! npm run lint" />
        <GalleryComposer start="" queued={[{ id: "q1", text: "Also keep the old route working" }]} />
        <GalleryComposer start="Can you check why this fails?" files={twoFiles} />
      </div>
      <h2 className="gallery-caps">CLAUDE'S TURN</h2>
      <div className="gallery-chat">
        <ClaudeTurn messages={[turn]} results={turnResults} live result={null} />
      </div>
      <h2 className="gallery-caps">TURNS THAT ENDED EARLY</h2>
      <div className="gallery-chat">
        {/* A log each, since an older turn folds. */}
        {[endedEarly.slice(0, 2), endedEarly.slice(2)].map((messages) => (
          <ChatLog
            key={messages[0]?.id}
            messages={messages}
            busy={false}
            working={false}
            sent={0}
            onMissed={() => undefined}
            onStop={() => undefined}
            onRewind={() => undefined}
            waiting={null}
            cards={null}
          />
        ))}
      </div>
      <h2 className="gallery-caps">THE STRIP UNDER OLDER TURNS</h2>
      <div className="gallery-chat">
        {missedNews.map((news) => (
          <Missed key={news.ring} news={news} onJump={() => undefined} />
        ))}
      </div>
      <h2 className="gallery-caps">STARTED FROM A HANDOFF</h2>
      <div className="gallery-chat">
        <HandoffBanner
          link={{ file: "docs/handoffs/2-to-3.md", phase: 2, tokens: 2100, from: "phase-2", at: Date.now() - 180_000 }}
          now={Date.now()}
          onOpen={() => undefined}
          onAsk={() => undefined}
          onStop={() => undefined}
          onEdit={() => undefined}
        />
      </div>
      <h2 className="gallery-caps">DSL SURFACES</h2>
      <div className="gallery-chat">
        <SourceReviewContext.Provider value={reviewOfSidebar}>
          <SurfaceRenderer
            data={{ scores: { a: [4, 2], b: [3, 5] } }}
            onHostAction={() => undefined}
            dsl={`
            surface "sidebar-header" title="Sidebar Header" slot=stage wait=true {
              recommend "b" confidence=medium why="Matches Review density and avoids a second toolbar row." cost="Hides workspace count until hover."
              state { filter="all", menuOpen=false }
              tokens { --density "1", --radius-2 "6px" }
              options layout=columns mixable=true {
                option "a" title="Two-row header" pros=["Shows counts upfront"] cons=["Uses extra height"] {
                  frame kit=kladler width=360 {
                    part "top" {
                      bar {
                        text "Workspaces" role=heading editable=true
                        spacer
                        button icon=plus variant=primary label="New"
                      }
                    }
                    part "meta" source="src/renderer/window/Counts.tsx" {
                      hstack gap=sm pad=xs surface=sunken {
                        badge "3 active" tone=accent
                        badge "1 waiting" tone=warn
                      }
                    }
                  }
                }
                option "b" title="Single compact bar" recommended=true pros=["Compact chrome"] cons=["Needs popover for extras"] {
                  frame kit=kladler width=360 source="src/renderer/window/Sidebar.tsx:40" {
                    part "top" {
                      bar density=compact {
                        text "Workspaces" role=heading editable=true
                        tabs bind=$ui.filter items=["all", "waiting"]
                        spacer
                        button icon=more variant=ghost tooltip="More" on-click=toggle($ui.menuOpen)
                      }
                    }
                    when "$ui.menuOpen" {
                      popover {
                        row title="New workspace" kbd="⌘N"
                        row title="Collapse all"
                      }
                    }
                  }
                }
              }
              matrix criteria=["Clarity", "Density"] scale=5 scores=$data.scores
            }
          `}
          />
        </SourceReviewContext.Provider>
        <SurfaceWorkersContext.Provider value={galleryWorkers}>
          <SurfaceRenderer
            data={{ api: { done: 3 }, web: { done: 8 } }}
            dsl={`
            surface "migration" title="Move orders to v2" slot=stage wait=false {
              card id="api" title="API" owner="api" {
                progress value=$data.api.done max=8 label="Endpoints"
              }
              card id="web" title="Web" owner="web" {
                progress value=$data.web.done max=8 label="Pages"
              }
              card id="docs" title="Docs" owner="docs" {
                text "Starts when the API is done." role=muted
              }
            }
          `}
          />
        </SurfaceWorkersContext.Provider>
        <SurfaceRenderer
          data={{ step: 3, total: 5 }}
          dsl={`
            surface "run-plan" title="Phase 2 progress" slot=stage wait=false {
              vstack gap=sm {
                progress value=$data.step max=$data.total label="Rendering pipeline"
                list {
                  row id="s1" icon=check tone=ok title="Lexer and streaming parser" badge="done"
                  row id="s2" icon=spark tone=accent title="Native SurfaceRenderer" badge="running"
                  row id="s3" icon=alert tone=warn title="Component gallery check" badge="queued"
                  row id="s4" title="Read how a surface streams" subtitle="docs/reference/dsl-surfaces.md, then ask what is unclear" on-click=emit("read")
                }
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{
            pulls: [
              { Title: "Add search to the orders page", Author: "Kim", Checks: "passed", url: "https://example.com/1" },
              { Title: "Move the cart to v2", Author: "Ola", Checks: "running", url: "https://example.com/2" },
            ],
          }}
          dsl={`
            surface "open-pulls" title="Open pull requests" slot=stage wait=false {
              vstack gap=sm {
                table from=$data.pulls cols=["Title", "Author", "Checks"] link="url"
                list {
                  each in=$data.pulls {
                    row title=$item.Title subtitle=$item.Author badge=$item.Checks href=$item.url {
                      button label="Approve" on-click=emit("approve")
                    }
                  }
                  row title="A row without a link" subtitle="Only text"
                  row title="feature/orders-page-search-with-filters-and-saved-views-behind-a-flag" href="https://example.com/3" {
                    badge "draft"
                  }
                }
                hstack gap=sm {
                  button label="All pull requests" href="https://example.com/pulls"
                  button label="New pull request" variant=primary href="https://example.com/new"
                  button label="No page yet" href=$data.missing
                }
              }
            }
          `}
        />
        <SurfaceRenderer
          dsl={`
            surface "code" title="Code" slot=stage wait=false {
              code lang=ts file="src/retry.ts" """
export async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (err) { if (i === tries - 1) throw err; }
  }
  throw new Error("unreachable");
}
"""
              code lang=sh "npm run check && npm run test:smoke"
              diff file="src/retry.ts" """
@@ -12,4 +12,5 @@
-export async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
+export async function retry<T>(fn: () => Promise<T>, tries = 4, delayMs = 200): Promise<T> {
   for (let i = 0; i < tries; i++) {
+    await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
   }
@@ -40,2 +41,2 @@
-const LIMIT = 3;
+const LIMIT = 4;
 export { retry };
"""
              code """
Plain text of a few lines,
without a language
"""
            }
          `}
        />
        <SurfaceRenderer
          dsl={`
            surface "trees" title="Folder trees" slot=stage wait=true {
              code id="plan" """
src/
  main/
    main.ts      entry
    windows/     main-windows dock
    sessions/    session-pool review
  shared/        ipc cards settings
  ui/            unchanged
"""
              card title="src/ after" {
                code id="after" lang=tree """
  src/
    main/
>     main.ts            entry
+     app/
>       quit.ts          app life cycle
>       log.ts           app life cycle
+     sessions/
>       session-pool.ts
+   shared/
>     ipc.ts             typed messages both sides import
    renderer/            unchanged
-   preload.cts          split in three
"""
              }
              card title="From the terminal" {
                code lang=text """
shop-web
├── .github
│   └── workflows
│       └── check.yml      # typecheck, lint and tests on every push, then the smoke test on macOS and Windows
├── src
│   ├── orders
│   │   ├── a-long-file-name-for-the-orders-page.test.tsx
│   │   └── …
│   └── main.ts            # entry
├── LICENSE
└── package.json
"""
              }
              code """
Phases:
  build
  test
"""
              frame {
                code """
docs/
  guide/
    start.md   first steps
"""
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{
            moves: [
              { Now: "src/main.ts", After: "src/main/main.ts", Why: "The entry point, at the top of main/" },
              { Now: "src/quit.ts", After: "src/main/app/quit.ts", Why: "The app's life cycle" },
              { Now: "src/cli-launch.ts", After: "src/main/app/cli-launch.ts", Why: "How the app is started" },
              { Now: "vite.config.ts", After: "config/vite.config.ts", Why: "Beside the other build settings" },
            ],
            pulls: [
              {
                Title: "Add search to the orders page",
                Author: "Kim",
                Checks: "passed",
                Files: 12,
                url: "https://example.com/1",
              },
              {
                Title: "Move the cart to v2, with the old one kept behind a flag until every shop has switched",
                Author: "Ola",
                Checks: "running",
                Files: 1480,
                url: "https://example.com/2",
              },
              {
                Title: "Drop the old checkout",
                Author: "Sam",
                Checks: "failed",
                Files: 7,
                url: "https://example.com/3",
              },
            ],
            slow: [
              { File: "packages/azure-devops/tests/pull-requests/review-threads.test.ts", Time: "1,290 ms" },
              { File: "tests/visual/surfaces.visual.test.ts", Time: "640 ms" },
            ],
          }}
          dsl={`
            surface "tables" title="Tables" slot=stage wait=false {
              table from=$data.moves
              table from=$data.pulls link="url"
              table from=$data.slow
            }
          `}
        />
        <SurfaceRenderer
          data={{
            latencies: [42, 48, 45, 61, 53, 49, 44, 39],
            throughput: [18, 24, 29, 22, 31, 35, 33, 38],
            suites: [
              { suite: "packages/dsl", status: "pass", duration: 180 },
              { suite: "packages/core", status: "pass", duration: 640 },
              { suite: "tests/surface-stage", status: "pass", duration: 420 },
              { suite: "tests/visual", status: "warn", duration: 1290 },
            ],
            alerts: [
              { name: "Bundle budget", detail: "renderer chunk at 92% of 280 kB cap", level: "warn" },
              { name: "Shiki cache", detail: "12 grammars loaded on demand", level: "ok" },
            ],
          }}
          dsl={`
            surface "v11-dashboard" title="Release health (v1.1)" slot=stage wait=false {
              state { q="" }
              vstack gap=sm {
                grid cols=2 gap=sm {
                  sparkline values=$data.latencies label="p95 latency (ms)" kind=line
                  sparkline values=$data.throughput label="Jobs per minute" kind=bar
                }
                input bind=$ui.q label="Filter test suites" placeholder="Filter suites…"
                table from=$data.suites cols=["suite", "status", "duration"] filter=$ui.q empty="No matching suites"
                list {
                  each in=$data.alerts empty="No active alerts" {
                    row title=$item.name subtitle=$item.detail badge=$item.level tone=accent
                  }
                }
                disclosure title="Shiki code & diff preview" open=true {
                  vstack gap=sm {
                    code id="retry-snippet" lang=ts file="src/retry.ts" lines=true """
export async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (err) { if (i === tries - 1) throw err; }
  }
  throw new Error("unreachable");
}
"""
                    diff id="retry-diff" file="src/retry.ts" lines=true """
@@ -1,4 +1,5 @@
-export async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
+export async function retry<T>(fn: () => Promise<T>, tries = 4, delayMs = 200): Promise<T> {
   for (let i = 0; i < tries; i++) {
     try { return await fn(); } catch (err) { if (i === tries - 1) throw err; }
+    await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
   }
"""
                  }
                }
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{
            builds: [
              { day: "Mon", passed: 42, failed: 6, flaky: 3 },
              { day: "Tue", passed: 51, failed: 4, flaky: 5 },
              { day: "Wed", passed: 38, failed: 11, flaky: 2 },
              { day: "Thu", passed: 57, failed: 2, flaky: 4 },
              { day: "Fri", passed: 49, failed: 5, flaky: 1 },
            ],
            sizes: [
              { release: "v1.0", renderer: 212, core: 148 },
              { release: "v1.1", renderer: 236, core: 151 },
              { release: "v1.2", renderer: 281, core: 163 },
              { release: "v1.3", renderer: 258, core: 170 },
            ],
            memory: [310, 342, 338, 395, 420, 377].map((mb, i) => ({ minute: `${i * 5} min`, mb })),
            queue: Array.from({ length: 120 }, (_, i) => ({ minute: i, waiting: 8 + (i % 17), running: 4 + (i % 5) })),
          }}
          dsl={`
            surface "charts" title="Build charts" slot=stage wait=false {
              chart kind=bar from=$data.builds x="day" series=["passed", "failed", "flaky"] label="Builds a day"
              chart kind=line from=$data.sizes x="release" series=["renderer", "core"] label="Bundle size (kB)"
              hstack gap=md {
                chart kind=area from=$data.memory x="minute" y="mb" label="Memory (MB)"
                chart kind=bar from=$data.queue x="minute" series=["waiting", "running"] label="Queue length"
              }
            }
          `}
        />
        <SurfaceRenderer
          dsl={`
            surface "folder-layout" title="Folder layout" slot=stage wait=false {
              card title="What else changes" {
                list id="also" {
                  row icon="file-code" title="Import paths" subtitle="Every ./x.js and ../../x.js that points at a moved file; about 75 test files import ../src/x.js"
                  row icon="flask-conical" title="Tests that name paths" subtitle="The packaging, main-windows and preload tests check dist/preload.cjs and src/preload.cts"
                  row icon="book-open" title="Docs" subtitle="docs/architecture.md, docs/reference/ipc.md, profile.md and settings.md; old decision records only where a link would break"
                  row icon="workflow" title="CI" subtitle=".github/workflows/package.yml names a moved path"
                  row icon="check" title="Untouched" subtitle="The vite configs, tsconfig.build.json, electron-builder.yml, scripts/ and packages/"
                }
              }
              text "Open points" role=heading
              list id="open" {
                row id="q-tests" icon="help-circle" title="1. Tests: mirror src/ under tests/, or put each test beside its file?" recommend="Mirror it, as tests/main/plans/ and tests/renderer/review/." subtitle="packages/* keep tests/, and the build configs need no change."
                row id="q-keys" icon="help-circle" title="2. key-map.ts and feedback.ts import node, but the renderer takes constants from them" subtitle="Splitting their pure parts into shared/ would let a test enforce what the renderer may import. Recommend: split in a follow-up PR."
                row id="q-prefix" icon="help-circle" title="3. Drop the main- prefixes?" recommend="Keep the names in this PR and rename later." subtitle="main/pulls/main-pulls.ts says main twice, but pure renames are easy to review and to rebase over."
              }
              hstack {
                button "Open the plan" icon="external-link" variant=outline on-click=open-file("docs/design/plan.md")
                button "Copy the list" icon="copy" variant=ghost on-click=copy("Import paths, tests, docs, CI")
              }
            }
          `}
        />
        <SurfaceRenderer
          dsl={`
            surface "diagrams" title="Release flow" slot=stage wait=false {
              diagram id="flow" label="How a pull request ships" """
flowchart TD
  pr([Pull request opened]) --> check{Checks pass?}
  check -->|yes| review[Review by Claude and a teammate]
  check -->|no| fix(Fix and push)
  fix -.-> pr
  review --> queue[Merge queue]
  review -->|changes| fix
  queue ==> main((main))
  pr --> log[(History)]
  main --> log
"""
              diagram label="A live action's round trip" """
flowchart LR
  ui[Surface] -->|emit| broker[Broker]
  broker -->|turn| claude([Claude])
  claude -->|surface_patch| broker
  broker --> ui
  claude -->|retry| claude
"""
            }
          `}
        />
        <SurfaceRenderer
          dsl={`
            surface "diagram-pick" title="Pick a box" slot=stage wait=false {
              state { step="check" }
              diagram bind=$ui.step label="Where tests fail" """
flowchart LR
  pr([Pull request]) --> check{Checks pass?}
  check -->|no| fix(Fix and push)
  check -->|yes| queue[Merge queue]
  queue --> log[(History)]
"""
              text $ui.step role=muted
            }
          `}
        />
        <SurfaceRenderer
          data={{ moved: 3, read: 64, pages: 8, share: 2.5 }}
          dsl={`
            surface "controls" title="Controls" slot=stage wait=false {
              state { q="", say="", passed=true, follow=false, density="Compact", floor=60, show="All", name="orders", tab="Failed", live=true, tries=0 }
              input bind=$ui.q label="Filter suites" placeholder="Suite or folder"
              input bind=$ui.say label="What should the message say?" multiline=true
              toggle bind=$ui.passed label="Show passed suites"
              toggle bind=$ui.follow label="Follow the log"
              select bind=$ui.density label="Density" options=["Compact", "Comfortable"]
              slider bind=$ui.floor label="Coverage floor" min=0 max=100
              tabs id="show" bind=$ui.show items=["All", "Waiting", "Done"]
              progress value=$data.moved max=8 label="Endpoints moved"
              progress value=$data.read max=100 label="Files read"
              progress value=$data.pages max=8 label="Pages moved"
              card title="Rerun a job" subtitle="The same controls inside a tile" {
                input bind=$ui.name label="Search jobs"
                toggle bind=$ui.live label="Stream the log here while it runs, and keep the last thousand lines of it"
                slider bind=$ui.tries label="Tries" min=0 max=5
                tabs id="suites" bind=$ui.tab items=["Every suite", "Failed", "Slow", "Skipped on this branch"]
                progress value=$data.share max=8 label="Hours of the eight the nightly run may take before the queue stops it"
                hstack wrap=true {
                  button "Rerun" icon="play" variant=primary kbd="⌘R" on-click=emit("rerun")
                  button "Open log" icon="external-link" on-click=open-file("ci.log")
                  button "Copy" variant=ghost on-click=copy("ci.log")
                  button "Cancel the run" variant=danger on-click=emit("cancel")
                  button "Delete" variant=danger disabled=true on-click=emit("delete")
                }
                button "Rerun every suite that failed on this branch since the last merge" on-click=emit("all")
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{
            latency: [42, 48, 45, 61, 53, 49, 44, 39],
            jobs: [18, 24, 29, 22, 31, 35, 33, 38],
            builds: [
              { day: "Mon", passed: 42, failed: 6 },
              { day: "Tue", passed: 51, failed: 4 },
              { day: "Wed", passed: 38, failed: 11 },
              { day: "Thu", passed: 57, failed: 2 },
              { day: "Fri", passed: 49, failed: 5 },
            ],
            memory: [310, 342, 338, 395, 420, 377].map((mb, i) => ({ minute: `${i * 5} min`, mb })),
            broken: "flowchart LR\nsubgraph One",
          }}
          dsl={`
            surface "numbers" title="Numbers and diagrams" slot=stage wait=false {
              grid cols=2 {
                sparkline values=$data.latency label="p95 latency, ms"
                sparkline values=$data.jobs label="Jobs a minute" kind=bar
              }
              chart kind=bar from=$data.builds x="day" series=["passed", "failed"] label="Builds a day"
              chart kind=line from=$data.builds x="day" series=["passed", "failed"] label="The same as lines"
              chart kind=area from=$data.memory x="minute" y="mb" label="Memory, MB"
              diagram label="How a pull request ships" """
flowchart LR
  pr([Opened]) --> check{Checks pass?}
  check -->|yes| queue[Merge queue]
  check -->|no| fix(Fix and push)
  fix -.-> pr
  queue ==> main((main))
"""
              hstack {
                sparkline values=$data.latency label="The slowest one percent of the requests to the orders page, ms"
                sparkline values=$data.none label="Errors a minute"
              }
              chart from=$data.none x="day" y="passed" label="Builds last week"
              diagram value=$data.broken label="A diagram that can't be drawn"
              card title="In a card" {
                sparkline values=$data.jobs label="Jobs a minute"
                chart kind=bar from=$data.builds x="day" y="failed" label="Failed builds"
                diagram label="Where a job goes" """
flowchart LR
  job[Job] -->|queued| worker(Worker) --> store[(Results)]
"""
              }
              frame {
                sparkline values=$data.jobs label="In a mockup"
                diagram label="A flow in a mockup" """
flowchart LR
  cart[Cart] -->|pay| paid{Paid?} --> done([Done])
"""
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{ crate: CRATE_YARD, broken: '<svg viewBox="0 0 9 9">\n<circle r="4" fill="tan"/></svg>' }}
          dsl={`
            surface "drawings" title="Drawings" slot=stage wait=false {
              drawing value=$data.crate label="From a tap on the phone to a printed label" alt="An order goes from a phone to the API, into the orders database and onto a queue, then to a picker's handheld and a label printer."
              drawing value=$data.broken label="A drawing that can't be drawn" alt="A dot"
              card title="In a card" {
                drawing label="A tight fit" alt="A crate, 38 cm wide" """
<svg viewBox="0 0 160 90" fill="none">
  <rect x="40" y="10" width="80" height="50" rx="3" fill="series-2" stroke="fg-3" stroke-width="2"/>
  <path d="M40 26h80M40 44h80" stroke="fg-3" stroke-width="2"/>
  <path d="M40 70h80M40 66v8M120 66v8" stroke="line-control"/>
  <text x="80" y="86" text-anchor="middle" font-size="12" font-family="mono" fill="fg-2">38 cm</text>
</svg>
"""
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{ belt: BELT, route: ROUTE }}
          dsl={`
            surface "moving" title="Moving drawings" slot=stage wait=false {
              drawing value=$data.belt label="The belt at Crate Yard" alt="Crates ride a belt through a scanner, whose light comes on over each one."
              drawing value=$data.route label="The way crate 4711 took" alt="From the dock to shelf 12, to packing and out to the van."
            }
          `}
        />
        <SurfaceRenderer
          data={{ wide: "very" }}
          dsl={`
            surface "pressed" title="Drawings you press" slot=stage wait=false {
              state { shelf="12" wide=50 }
              slider bind=$ui.wide label="Width of the crate, cm" min=20 max=90
              drawing label="Where crate 4711 stands" alt="Three shelves, and a crate on the one you pick." """
<svg viewBox="0 0 520 190" font-size="13">
  <g on-click='set($ui.shelf, "11")' label="Shelf 11">
    <rect x="35" y="20" width="130" height="100" rx="6" fill="surface-high" stroke="fg-3" stroke-width="2"/>
    <rect show='$ui.shelf == "11"' x="35" y="20" width="130" height="100" rx="6" fill="pick-surface" stroke="accent" stroke-width="3"/>
    <path d="M35 70h130" stroke="fg-3" stroke-width="2"/>
    <text x="100" y="144" text-anchor="middle" fill="fg-2">shelf 11</text>
  </g>
  <g on-click='set($ui.shelf, "12")' label="Shelf 12">
    <rect x="195" y="20" width="130" height="100" rx="6" fill="surface-high" stroke="fg-3" stroke-width="2"/>
    <rect show='$ui.shelf == "12"' x="195" y="20" width="130" height="100" rx="6" fill="pick-surface" stroke="accent" stroke-width="3"/>
    <path d="M195 70h130" stroke="fg-3" stroke-width="2"/>
    <text x="260" y="144" text-anchor="middle" fill="fg-2">shelf 12</text>
  </g>
  <g on-click='set($ui.shelf, "13")' label="Shelf 13">
    <rect x="355" y="20" width="130" height="100" rx="6" fill="surface-high" stroke="fg-3" stroke-width="2"/>
    <rect show='$ui.shelf == "13"' x="355" y="20" width="130" height="100" rx="6" fill="pick-surface" stroke="accent" stroke-width="3"/>
    <path d="M355 70h130" stroke="fg-3" stroke-width="2"/>
    <text x="420" y="144" text-anchor="middle" fill="fg-2">shelf 13</text>
  </g>
  <g fill="series-2" stroke="fg-3" stroke-width="2">
    <rect show='$ui.shelf == "11"' x="55" y="80" width="{$ui.wide}" height="40" rx="3"/>
    <rect show='$ui.shelf == "12"' x="215" y="80" width="{$ui.wide}" height="40" rx="3"/>
    <rect show='$ui.shelf == "13"' x="375" y="80" width="{$ui.wide}" height="40" rx="3"/>
  </g>
  <text x="260" y="178" text-anchor="middle" font-weight="600">Crate 4711 is on shelf {$ui.shelf}, {$ui.wide} cm wide</text>
</svg>
"""
              drawing label="A value that doesn't fit" alt="A dot" """
<svg viewBox="0 0 520 60">
  <circle cx="260" cy="30" r="12" fill="accent"/>
  <rect x="300" y="18" width="{$data.wide}" height="24" fill="series-1"/>
</svg>
"""
            }
          `}
        />
        <SurfaceRenderer
          previousSurface={GALLERY_PREV_REVISION}
          previousData={{ usage: [12, 19, 25, 22, 28] }}
          previousReply={GALLERY_PREV_REPLY}
          data={{ usage: [12, 19, 25, 22, 34, 41] }}
          dsl={`
            surface "billing-v2" title="Usage card revision" slot=stage wait=true replaces="billing-v1" {
              frame kit=kladler width=360 {
                card id="usage-card" title="Monthly usage" subtitle="Synced 2m ago" editable=true {
                  text id="usage-note" "Double-click heading, card title, or CTA to edit inline." role=muted editable=true
                  sparkline id="usage-spark" values=$data.usage label="Requests (k)" kind=bar
                  hstack gap=sm {
                    button id="usage-cta" label="Set spend cap" variant=primary editable=true on-click=emit("set-cap")
                  }
                }
              }
            }
          `}
        />
        <SurfaceRenderer
          dsl={`
            surface "approve-rebase" title="Approve Bash" slot=inline wait=true {
              approval tool="Bash" risk=medium {
                code lang=sh "git rebase origin/main"
                text "Rebases 3 local commits onto main." role=muted
                hstack gap=sm {
                  button label="Allow once" variant=primary kbd="1" on-click=emit("allow")
                  button label="Deny" variant=danger kbd="2" on-click=emit("deny")
                }
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{ scores: { canary: [4, 2, 3], bluegreen: [3, 5, 4] } }}
          dsl={`
            surface "decisions" title="Decisions" slot=stage wait=true {
              recommend "canary" confidence=medium why="A small share of traffic finds a bad release before everyone meets it." cost="A release takes an hour longer."
              options layout=columns mixable=true {
                option "canary" title="Canary" recommended=true pros=["Small blast radius", "Rolls back by itself"] cons=["Slower to finish"] {
                  part "steps" {
                    text "10%, then 50%, then everyone."
                  }
                }
                option "bluegreen" title="Blue/green" pros=["Instant"] cons=["Twice the servers for a day"] {
                  part "steps" {
                    text "Swap all traffic at once."
                  }
                }
              }
              matrix criteria=["Clarity", "Density", "Effort"] scale=5 scores=$data.scores
              approval tool="Bash" risk=medium {
                code lang=sh "git rebase origin/main"
                text "Rebases 3 local commits onto main." role=muted
                hstack gap=sm {
                  button label="Allow once" variant=primary kbd="1" on-click=emit("allow")
                  button label="Deny" variant=danger kbd="2" on-click=emit("deny")
                }
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{ scores: { queue: [9, 3, 7, 10], trigger: [2, 8] } }}
          dsl={`
            surface "decisions-long" title="Decisions with long content" slot=stage wait=true {
              recommend "queue" confidence=low why="Change src/orders/outbox.ts alone, and the write is tried again when the broker is down for longer than a deploy takes."
              options multi=true {
                option "queue" title="Write to an outbox table and let the nightly worker publish what the broker missed" recommended=true pros=["The write and the event are saved together, so neither is lost when the process stops between them"] {
                  code lang=ts file="src/orders/outbox.ts" """
await tx.insert(orders).values(order);
await tx.insert(outbox).values({ topic: "order.placed", payload: order });
"""
                }
                option "trigger" title="A_database_trigger_that_nobody_remembers_is_there" cons=["Tests can't see it"]
                option "nothing" title="Change nothing"
              }
              matrix criteria=["Reliability", "Effort", "Reads well in a review", "Cost"] scale=10 scores=$data.scores
              approval tool="mcp__orders_production_database__run_migration" risk=high {
                text "Drops the legacy_orders table. This can't be undone."
              }
              approval tool="Read" risk=low {
                text "Reads one file outside the project."
              }
              frame {
                approval tool="Edit" {
                  text "An app's own approval."
                }
              }
            }
          `}
        />
        <SurfaceRenderer
          data={{
            open: [{ title: "Move the refund endpoint to v2", owner: "Kim", files: 12 }],
            done: [{ title: "Move the orders list to v2, with paging", owner: "Ola", files: 7 }],
          }}
          dsl={`
            surface "cards" title="Cards and layout" slot=stage wait=false {
              grid cols=2 {
                card id="api" title="API" subtitle="3 endpoints left" {
                  progress value=3 max=8 label="Endpoints"
                  list {
                    row icon=check tone=ok title="orders.list"
                    row icon=circle title="orders.refund"
                  }
                }
                card id="web" title="Web" subtitle="Finished" {
                  progress value=8 max=8 label="Pages"
                  text "Every page reads from v2."
                  card title="A card in a card" {
                    text "It has no ground of its own."
                  }
                }
              }
              disclosure title="Why not a database trigger?" open=true {
                text "It hides the write from the code that reads it, and tests can't see it."
              }
              disclosure title="What happens on failure?" {
                text "The write is tried again."
              }
              popover id="menu" {
                row title="Rename" kbd="F2"
                row title="Archive" on-click=emit("archive")
              }
              split ratio=0.4 {
                vstack {
                  text "Before" role=heading
                  text "One handler per route"
                }
                vstack {
                  text "After" role=heading
                  text "One handler, a table of routes"
                }
              }
              divider
              bar {
                text "3 of 11 left" role=muted
                spacer
                button "Pause" variant=ghost
              }
              hstack {
                button "Move the next endpoint" variant=primary
                button "Skip orders.refund"
                button "Open the plan"
              }
              hstack {
                vstack {
                  text "Open" role=heading
                  table from=$data.open
                }
                vstack {
                  text "Done" role=heading
                  table from=$data.done
                }
              }
              frame width=360 source="src/renderer/window/Sidebar.tsx:40" {
                bar {
                  text "Workspaces" role=heading
                  spacer
                  button icon=plus variant=primary label="New"
                }
                hstack pad=sm {
                  badge "3 active" tone=accent
                  badge "1 waiting" tone=warn
                }
              }
            }
          `}
        />
        <SurfaceRenderer dsl="" streaming />
        <SurfaceRenderer dsl={'card title="A card alone"'} />
        <SurfaceRenderer
          data={{
            none: [],
            pulls: { error: "gh api answered 403. Sign in to GitHub again, then refresh." },
            failing: [{ Suite: "orders", Failed: 2 }],
            suites: [
              { name: "orders", note: "Two tests fail since the outbox moved, and both read the table it replaced." },
              { name: "cart", note: "Passes." },
            ],
          }}
          dsl={`
            surface "states" title="Every state" slot=stage wait=false {
              state { find="web" }
              table from=$data.none empty="No failing suites"
              table from=$data.pulls empty="No open pull requests"
              list empty="No open questions" {
              }
              each in=$data.none empty="No runs yet" {
                text $item.name
              }
              card title="In a tile" {
                table from=$data.none empty="No failing suites"
                list {
                  each in=$data.none empty="No open questions" {
                    row title=$item.name
                  }
                }
                chart from=$data.none
              }
              chart from=$data.none label="Requests a minute"
              sparkline values=$data.none label="Failures a day"
              table from=$data.failing filter=$ui.find empty="No suite matches"
              diagram label="Release" """
sequenceDiagram
  A->>B: hello
"""
              list {
                row icon=file-code title="src/renderer/surface/a-very-long-component-name-that-does-not-want-to-break-anywhere/SurfaceRendererWithEverything.tsx" subtitle="Moves with 43 other files and keeps its name, so git follows it" badge="moved"
              }
              code lang=sh "node --experimental-strip-types scripts/docs-screenshots.ts --only surfaces --theme mocha --theme latte --out docs/guide/images"
              hstack {
                button "Merge" variant=primary disabled=true
                button "Run again" disabled=true
              }
              grid cols=2 {
                each in=$data.suites {
                  card title=$item.name {
                    text $item.note
                  }
                }
              }
              frame {
                table from=$data.none empty="An app's own empty table"
              }
            }
          `}
        />
        <SurfaceRenderer
          previousSurface={GALLERY_PREV_ROLLOUT}
          data={GALLERY_ROLLOUT_DATA}
          previousData={{ stages: [{ Stage: "10%", Hours: 1 }] }}
          dsl={`
            surface "rollout-v2" title="What changed" slot=stage wait=false replaces="rollout-v1" {
              text id="first" "Roll out to 10% first."
              text id="back" "Roll back when errors pass 1%."
              table id="stages" from=$data.stages
              list id="steps" {
                row id="build" icon=check tone=ok title="Build the image" badge="done"
                row id="canary" icon=clock title="Send 10% of traffic" badge="running"
                row id="watch" icon=activity title="Watch the errors for an hour" badge="queued"
              }
              code id="command" lang=ts file="src/rollout.ts" """
export const share = 0.1;
export const hours = 1;
"""
              card id="owners" title="Who watches" {
                text id="owner" "Kim until noon, then Ola."
                hstack {
                  badge id="on-call" "on call" tone=accent
                  button id="page" "Page Kim"
                }
              }
              frame id="mock" width=360 {
                bar id="top" {
                  text id="top-title" "Rollout" role=heading
                }
                card id="mock-card" title="10% of traffic" {
                  text id="mock-text" "No errors"
                }
              }
            }
          `}
        />
        <GalleryNativeSession />
      </div>
    </section>
  );
}

/** The Sidebar mockup's file as if the session had changed it, so its Review changes shows. */
const reviewOfSidebar = (source: string) => (source.includes("Sidebar.tsx") ? () => undefined : null);

const GALLERY_PREV_REVISION = parseAndValidateSurface(`
  surface "billing-v1" title="Usage card revision" slot=stage wait=true {
    frame kit=kladler width=360 {
      card id="usage-card" title="Usage" subtitle="Synced 5m ago" editable=true {
        text id="usage-note" "Double-click to edit copy." role=muted editable=true
        sparkline id="usage-spark" values=$data.usage label="Requests (k)" kind=bar
        hstack gap=sm {
          button id="usage-cta" label="Configure cap" variant=primary editable=true on-click=emit("set-cap")
          badge id="legacy-beta" "Beta" tone=warn
        }
      }
    }
  }
`).surface;

const GALLERY_ROLLOUT_DATA = {
  stages: [
    { Stage: "10%", Hours: 1 },
    { Stage: "50%", Hours: 4 },
  ],
};

const GALLERY_PREV_ROLLOUT = parseAndValidateSurface(`
  surface "rollout-v1" title="What changed" slot=stage wait=false {
    text id="first" "Roll out to everyone."
    table id="stages" from=$data.stages
    list id="steps" {
      row id="build" icon=check tone=ok title="Build the image" badge="done"
      row id="canary" icon=clock title="Send all traffic" badge="queued"
    }
    code id="command" lang=ts file="src/rollout.ts" """
export const share = 1;
"""
    card id="owners" title="Who watches" {
      text id="owner" "Kim."
    }
    frame id="mock" width=320 {
      bar id="top" density=compact {
        text id="top-title" "Rollout" role=heading
      }
    }
  }
`).surface;

const GALLERY_PREV_REPLY = {
  surfaceId: "billing-v1",
  comments: [
    { target: "legacy-beta", note: "Drop the beta badge" },
    { target: "usage-cta", note: "Say what the cap does" },
  ],
  edits: [{ target: "usage-note", before: "Double-click to edit copy.", after: "Double-click any text to edit it." }],
  note: "Show the trend too",
};

function GalleryNativeSession() {
  const [client] = useState(() => {
    const c = new SessionClient(() => ({
      readyState: 1,
      send: () => undefined,
      close: () => undefined,
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    }));
    const parsed = parseAndValidateSurface(`
      surface "stage-demo" title="Deployment Strategy" slot=stage wait=true {
        recommend "canary" confidence=medium why="Gradual traffic shift reduces blast radius."
        options layout=columns {
          option "canary" title="Canary rollout" recommended=true {
            text "Roll out 10% -> 50% -> 100% with automatic rollback."
          }
          option "bluegreen" title="Blue/green swap" {
            text "Instant switchover with duplicate standby fleet."
          }
        }
      }
    `);
    const inlineParsed = parseAndValidateSurface(`
      surface "inline-demo" title="Run database migration" slot=inline wait=true {
        approval tool="Bash" risk=low {
          code lang=sh "npm run db:migrate"
        }
      }
    `);
    c.handleInbound({
      type: "hello",
      threadId: "gallery-thread",
      auth: "subscription",
      busy: false,
      stopped: false,
      cards: [],
      messages: [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", content: "Compare rollout strategies for the worker service." }],
          createdAt: new Date(),
        },
      ],
    });
    if (inlineParsed.surface) {
      c.handleInbound({
        type: "chunk",
        chunk: {
          type: "CUSTOM",
          name: SURFACE_EVENTS.OPEN,
          value: {
            id: "inline-demo",
            rev: 1,
            surface: inlineParsed.surface,
            summary: extractSurfaceSummary(inlineParsed.surface),
            data: {},
            asker: { kind: "main" },
            openedAt: Date.now() - 10_000,
          },
          timestamp: Date.now() - 10_000,
        },
      });
      c.handleInbound({
        type: "chunk",
        chunk: {
          type: "CUSTOM",
          name: SURFACE_EVENTS.CLOSE,
          value: {
            id: "inline-demo",
            status: "answered",
            picks: [],
            action: "allow",
          },
          timestamp: Date.now() - 4_000,
        },
      });
    }
    if (parsed.surface) {
      c.handleInbound({
        type: "chunk",
        chunk: {
          type: "CUSTOM",
          name: SURFACE_EVENTS.OPEN,
          value: {
            id: "stage-demo",
            rev: 1,
            surface: parsed.surface,
            summary: extractSurfaceSummary(parsed.surface),
            data: {},
            asker: { kind: "main" },
            openedAt: Date.now(),
          },
          timestamp: Date.now(),
        },
      });
    }
    const paneParsed = parseAndValidateSurface(`
      surface "pane-demo" title="Build Monitor" slot=pane wait=false {
        progress value=4 max=5 label="Checks"
      }
    `);
    if (paneParsed.surface) {
      c.handleInbound({
        type: "chunk",
        chunk: {
          type: "CUSTOM",
          name: SURFACE_EVENTS.OPEN,
          value: {
            id: "pane-demo",
            rev: 1,
            surface: paneParsed.surface,
            summary: extractSurfaceSummary(paneParsed.surface),
            data: {},
            asker: { kind: "main" },
            openedAt: Date.now() - 2_000,
          },
          timestamp: Date.now() - 2_000,
        },
      });
    }
    return c;
  });

  // The window gives a session view its height; the gallery has to, or the stacked chat and stage collapse.
  return (
    <div className="gallery-session">
      <div className="gallery-session-view" data-session="gallery-s1">
        <SessionView
          sessionId="gallery-s1"
          client={client}
          visible
          onReview={() => undefined}
          chat={(props) => (
            <ChatColumn
              {...props}
              onReview={() => undefined}
              empty={EMPTY}
              handoff={undefined}
              onOpenHandoff={() => undefined}
              askPhase={async () => ""}
              watchPhases={() => () => undefined}
              follow={NO_FOLLOW}
              watchWaits={() => () => undefined}
              onWriteHandoff={() => undefined}
              onReviewPlan={() => undefined}
              onItsOwn={false}
              onStop={() => undefined}
              onOpenFile={() => undefined}
            />
          )}
          // The hello above is signed in, so the view never shows its starting state.
          starting={() => null}
        />
      </div>
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The gallery page has no #root");
// The gallery has no preload to give it its keys.
window.moonvaneKeys = DEFAULT_KEYS;
createRoot(root).render(
  <StrictMode>
    <main className="gallery">
      <Theme mode="mocha" />
      <Theme mode="latte" />
    </main>
  </StrictMode>,
);
