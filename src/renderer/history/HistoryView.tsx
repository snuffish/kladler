import {
  type PreviewLine,
  SEARCH_MIN,
  type SessionMatch,
  type SessionPreview,
  type StoredSession,
} from "@moonvane/core/protocol";
import type { DslNode, JsonObject } from "@moonvane/dsl";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import {
  type ComponentProps,
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { HandoffBridge, HistoryBridge, PastDecision, PastScreen, PastSession } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { copyText, type Report, ReportButton } from "../../ui/components/ReportButton.js";
import { isAside, layerOpen } from "../../ui/sheet-open.js";
import { writerName } from "../chat/said.js";
import { cliCommand } from "../cli-command.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { useFindField } from "../find/find-key.js";
import { fuzzyMatches } from "../fuzzy.js";
import { modKey, typing } from "../keys.js";
import { usePanelSize, useWidth } from "../panel-size.js";
import { CopyDslButton } from "../surface/CopyDslButton.js";
import { OpenSurfaceButton } from "../surface/OpenSurfaceButton.js";
import { SaveTemplateButton } from "../surface/SaveTemplateButton.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { stepTabs } from "../tabs.js";
import { folderName, shortPath } from "../window/sessions.js";
import "./history.css";
import type { PastPlan } from "../../main/plans/plans.js";
import { plainText } from "../../shared/plain-text.js";
import { decisionRecord } from "./decision-record.js";
import { decisionText } from "./decision-text.js";
import { HistoryList, rowTime } from "./HistoryList.js";
import { type HistoryAt, placeOf, rowKey, type Scope } from "./place.js";
import { type HandoffActions, HandoffPreview, PlanPreview, type PlanRow, planRows } from "./plans.js";

/** Typing pauses this long before the transcript search runs: it reads every transcript file. */
const SEARCH_DELAY_MS = 250;

/** A row of History: a past session, with the transcript's words around a match when the search found one there. */
export interface HistoryRow {
  session: PastSession;
  snippet: string | null;
  /** Under Screens: the screen this row is, shown in `session`. */
  screen?: PastScreen;
  /** Under Decisions: the decision this row is, made in `session`. */
  decision?: PastDecision;
  /** Under Plans: the plan's header, or one of its phases, run in `session`. */
  plan?: PlanRow;
}

/**
 * The sessions History shows for `query`: all of them with no query, else those whose title or folder holds it, and
 * those whose transcript does (`matches`, from the transcript search). Newest first, as Claude Code lists them.
 */
export function historyRows(
  sessions: readonly PastSession[],
  query: string,
  matches: readonly SessionMatch[],
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const snippets = new Map(matches.map((m) => [m.sessionId, m.snippet]));
  return sessions.flatMap((session) => {
    const snippet = snippets.get(session.sessionId) ?? null;
    const named = fuzzyMatches(q, `${session.title} ${session.review ? session.review.where : session.cwd}`);
    return !q || named || snippet !== null ? [{ session, snippet }] : [];
  });
}

/**
 * The transcript search's matches for `query`, once typing pauses; none below SEARCH_MIN characters. `searched`: none
 * are to come.
 */
function useMatches(
  history: HistoryBridge,
  sessions: readonly StoredSession[] | null,
  query: string,
  onError: (message: string) => void,
): { matches: SessionMatch[]; searched: boolean } {
  const [found, setFound] = useState<SessionMatch[] | null>(null);
  const searches = query.trim().length >= SEARCH_MIN && sessions !== null && sessions.length > 0;
  useEffect(() => {
    setFound(null);
    if (!searches) return;
    let current = true;
    const t = setTimeout(() => {
      history
        .search(
          query,
          sessions.map((s) => s.sessionId),
        )
        .then(
          (matches) => current && setFound(matches),
          (err: unknown) => {
            if (!current) return;
            setFound([]);
            onError(`Couldn't search the transcripts: ${errorText(err)}`);
          },
        );
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [history, sessions, query, searches, onError]);
  return { matches: found ?? [], searched: sessions !== null && (!searches || found !== null) };
}

type Preview = { preview: SessionPreview } | { error: string };

/** The preview of the past session `id`, read once per session while History is open; null while it reads. */
function usePreview(history: HistoryBridge, id: string | null): Preview | null {
  const read = useRef(new Map<string, Preview>());
  const [, setRead] = useState(0);
  useEffect(() => {
    if (id === null || read.current.has(id)) return;
    let current = true;
    const keep = (p: Preview) => {
      read.current.set(id, p);
      if (current) setRead((n) => n + 1);
    };
    history.preview(id).then(
      (preview) => keep({ preview }),
      (err: unknown) => keep({ error: `Couldn't read this conversation: ${errorText(err)}` }),
    );
    return () => {
      current = false;
    };
  }, [history, id]);
  return id === null ? null : (read.current.get(id) ?? null);
}

/** Copies the command that resumes the session in a terminal, once its folder is there, and says whether it worked. */
const copyCliCommand = (history: HistoryBridge, session: StoredSession): Promise<Report> =>
  history.bringBack(session.sessionId).then(
    () => copyText(cliCommand(session), "Copied. Paste it in a terminal to go on there.", "the command"),
    (err: unknown) => ({ text: `Couldn't copy the command: ${errorText(err)}`, failed: true }),
  );

/** Copies a past decision as a Markdown decision record, and says whether it worked. */
const copyRecord = (decision: PastDecision, session: StoredSession): Promise<Report> =>
  copyText(
    decisionRecord(decision, session.title),
    "Copied. Paste it where your repository keeps its decisions.",
    "the decision record",
  );

/** What the preview's buttons do to its session; `busy` while one is reopening or continuing. */
interface PreviewActions {
  mac: boolean;
  busy: boolean;
  archived: boolean;
  open: (how: "reopen" | "continueFrom") => void;
  archive: () => void;
}

/** A decision's answer: what was picked, by name, what the user wrote with it, and the whole as a record to copy. */
function DecisionAnswer({ decision, session }: { decision: PastDecision; session: PastSession }) {
  const parts = [
    { head: "Picked", lines: decision.picked },
    { head: "Your note", lines: decision.note ? [decision.note] : [] },
    { head: "Your comments", lines: decision.comments },
  ];
  return (
    <>
      {parts
        .filter((p) => p.lines.length > 0)
        .map((p) => (
          <Fragment key={p.head}>
            <h3 className="kd-history-preview-head">{p.head}</h3>
            <p className="kd-history-preview-text">{p.lines.join("\n")}</p>
          </Fragment>
        ))}
      <div className="kd-history-actions">
        <ReportButton label="Copy as decision record" variant="secondary" run={() => copyRecord(decision, session)} />
      </div>
    </>
  );
}

/** The sessions a past surface can be shown in again: a new one, and the one the window showed last, while it runs. */
interface SurfaceSessions {
  last: LastSession | undefined;
  openInNew: (cwd: string, message: string) => Promise<void>;
}

/** The session the window showed last; `open` shows it and sends it a message. */
export interface LastSession {
  name: string;
  open: (message: string) => Promise<void>;
}

/** What a past surface can be used for again. */
function SurfaceActions(props: { cwd: string; surface: DslNode; data: JsonObject; sessions: SurfaceSessions }) {
  const { cwd, surface, data, sessions } = props;
  const { last } = sessions;
  return (
    <div className="kd-history-actions">
      <OpenSurfaceButton
        label="Open in a new session"
        variant="secondary"
        surface={surface}
        data={data}
        open={(message) => sessions.openInNew(cwd, message)}
      />
      {last && (
        <OpenSurfaceButton
          label={`Open in “${last.name}”`}
          variant="secondary"
          surface={surface}
          data={data}
          open={last.open}
        />
      )}
      <CopyDslButton surface={surface} data={data} />
      <SaveTemplateButton cwd={cwd} surface={surface} data={data} />
    </div>
  );
}

function SurfaceHistoryReplay({ row, sessions }: { row: HistoryRow; sessions: SurfaceSessions }) {
  const source = row.decision ?? row.screen;
  if (!source || (!source.surface && !source.dsl && !source.replyDsl)) return null;
  return (
    <div className="kd-history-surface-replay">
      {row.decision && <DecisionAnswer key={rowKey(row)} decision={row.decision} session={row.session} />}
      {row.screen?.picks && row.screen.picks.length > 0 && (
        <>
          <h3 className="kd-history-preview-head">Picked</h3>
          <p className="kd-history-preview-text">{row.screen.picks.join(", ")}</p>
        </>
      )}
      {source.replyDsl && (
        <>
          <h3 className="kd-history-preview-head">Recorded reply</h3>
          <pre className="kd-history-reply-dsl">{source.replyDsl}</pre>
        </>
      )}
      {(source.surface || source.dsl) && (
        <>
          <h3 className="kd-history-preview-head">Surface snapshot</h3>
          <SurfaceRenderer
            {...(source.surface ? { surface: source.surface } : {})}
            {...(!source.surface && source.dsl ? { dsl: source.dsl } : {})}
            data={source.data ?? {}}
            readOnly
          />
          {source.surface && (
            <SurfaceActions
              key={rowKey(row)}
              sessions={sessions}
              cwd={row.session.cwd}
              surface={source.surface}
              data={source.data ?? {}}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * The picked session's preview: its actions, how it started, where the search matched, and its last messages.
 * The actions act on this session, so the list's rows stay one target each.
 */
function PreviewPane(props: {
  row: HistoryRow;
  preview: Preview | null;
  now: number;
  /** Why its worktree is still there with nobody in it. */
  kept: string | undefined;
  surfaces: SurfaceSessions;
  act: PreviewActions & { toCli: () => Promise<Report> };
}) {
  const { row, preview, now, kept, act } = props;
  const { session, snippet } = row;
  return (
    <aside className="kd-history-preview" aria-label="Preview">
      <h2 className="kd-history-preview-title">{session.title}</h2>
      <p className="kd-history-preview-meta">
        {placeOf(session)}
        {!session.review && session.gitBranch && ` · ${session.gitBranch}`} ·{" "}
        {ageOf(Math.max(0, now - session.lastModified))}
      </p>
      {kept !== undefined && (
        <p className="kd-history-kept-why">
          <span className="kd-history-kept">Its worktree is kept:</span> {kept}.
        </p>
      )}
      <div className="kd-history-actions">
        <Button variant="primary" kbd="↵" disabled={act.busy} onClick={() => act.open("reopen")}>
          Reopen
        </Button>
        {!session.review && (
          <>
            <Button
              variant="secondary"
              kbd={modKey(act.mac, "↵")}
              disabled={act.busy}
              onClick={() => act.open("continueFrom")}
            >
              Continue in a new session
            </Button>
            <ReportButton key={session.sessionId} label="Back to CLI" variant="quiet" run={act.toCli} />
          </>
        )}
        <span className="kd-history-actions-gap" />
        <Button variant="quiet" onClick={act.archive}>
          {act.archived ? "Restore" : "Archive"}
        </Button>
      </div>
      <SurfaceHistoryReplay row={row} sessions={props.surfaces} />
      {snippet && (
        <>
          <h3 className="kd-history-preview-head">Matches the search</h3>
          <p className="kd-history-snippet">{snippet}</p>
        </>
      )}
      {preview === null && <p className="kd-history-note">Reading the conversation…</p>}
      {preview && "error" in preview && (
        <p className="kd-history-error" role="alert">
          {preview.error}
        </p>
      )}
      {preview && "preview" in preview && (
        <>
          {preview.preview.first && (
            <>
              <h3 className="kd-history-preview-head">Started with</h3>
              <p className="kd-history-preview-text">{plainText(preview.preview.first)}</p>
            </>
          )}
          {preview.preview.recent.length > 0 && <h3 className="kd-history-preview-head">Last messages</h3>}
          <ol className="kd-history-preview-lines">
            {preview.preview.recent.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines have no id, and a past conversation never reorders
              <li key={i} className="kd-history-preview-line">
                <span className="kd-history-preview-who">{lineWriter(line)}</span>
                <p className="kd-history-preview-text">{plainText(line.text)}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </aside>
  );
}

/** What stands beside the list: the picked plan, handoff, or session. */
function Beside(props: ComponentProps<typeof PreviewPane> & { handoff: HandoffActions }) {
  const { handoff, ...rest } = props;
  const { row, act } = rest;
  if (row.plan && !row.plan.phase)
    return (
      <PlanPreview
        plan={row.plan.plan}
        session={row.session.sessionId}
        busy={act.busy}
        onOpen={() => act.open("reopen")}
      />
    );
  if (row.plan?.handoff && row.plan.phase)
    return <HandoffPreview key={rowKey(row)} plan={row.plan.plan} phase={row.plan.phase} act={handoff} />;
  return <PreviewPane {...rest} />;
}

/** Who wrote a line of the preview. */
function lineWriter({ role, by }: PreviewLine): string {
  if (by) return writerName(by);
  return role === "user" ? "You" : "Claude";
}

/** The filters History offers, in order; `title` explains one that isn't obvious. */
const SCOPES: { value: Scope; label: string; title?: string }[] = [
  { value: "all", label: "All" },
  { value: "sessions", label: "Sessions" },
  { value: "plans", label: "Plans", title: "Plans run as phases" },
  { value: "screens", label: "Surfaces", title: "Sessions that showed surfaces" },
  { value: "decisions", label: "Decisions", title: "Sessions that recorded decisions" },
  { value: "project", label: "This project" },
  { value: "kept", label: "Worktrees kept", title: "Sessions whose worktree is still there with nobody in it" },
  { value: "archived", label: "Archived" },
];

/** The filters with something to show under them and how much, All always; nothing with All alone. */
function ScopePicker(props: {
  scope: Scope;
  offered: readonly Scope[];
  /** How many each filter lists; null until all is read. */
  counts: Readonly<Record<Scope, number>> | null;
  project: string | null;
  onScope: (s: Scope) => void;
}) {
  const { scope, offered, counts, project, onScope } = props;
  if (offered.length === 1) return null;
  return (
    <div className="kd-history-scope">
      <RadioGroup
        className="kd-tab-strip"
        aria-label="Show"
        value={scope}
        onValueChange={(v) => onScope(offered.find((o) => o === v) ?? "all")}
      >
        {SCOPES.filter((o) => offered.includes(o.value)).map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label
            key={o.value}
            className="kd-tab"
            title={o.value === "project" && project !== null ? shortPath(project) : o.title}
          >
            <Radio value={o.value} className="kd-sr-only" />
            {counts ? `${o.label} · ${counts[o.value]}` : o.label}
          </label>
        ))}
      </RadioGroup>
      <Kbd keys="⇥" />
    </div>
  );
}

/** The archived past sessions' ids (null while they load), and archiving or restoring one. */
function useArchived(
  history: HistoryBridge,
  onError: (message: string) => void,
): [ReadonlySet<string> | null, (id: string, archived: boolean) => void] {
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    history.archived().then(
      (list) => setIds(new Set(list)),
      (err: unknown) => onError(`Couldn't read the archived sessions: ${errorText(err)}`),
    );
  }, [history, onError]);
  const change = (id: string, archived: boolean) => {
    history.archive(id, archived).then(
      (list) => setIds(new Set(list)),
      (err: unknown) => onError(`Couldn't ${archived ? "archive" : "restore"} the session: ${errorText(err)}`),
    );
  };
  return [ids, change];
}

/** Why each kept worktree is still there, by its last session; null until that is read. */
function useKept(history: HistoryBridge, onError: (message: string) => void): Readonly<Record<string, string>> | null {
  const [kept, setKept] = useState<Readonly<Record<string, string>> | null>(null);
  useEffect(() => {
    history.kept().then(setKept, (err: unknown) => {
      setKept({});
      onError(`Couldn't look at the worktrees that are kept: ${errorText(err)}`);
    });
  }, [history, onError]);
  return kept;
}

/** Whether a past session belongs under a filter that narrows the unarchived ones; `project` is a repository. */
const IN_SCOPE: Partial<Record<Scope, (s: PastSession, project: string | null) => boolean>> = {
  screens: (s) => s.screens > 0,
  decisions: (s) => s.decisions > 0,
  project: (s, project) => s.repository === project,
};

/**
 * Screens' rows: each screen of a past session in `sessions`, newest first, those whose name or session's title holds
 * `query` when there is one.
 */
export function screenRows(
  sessions: readonly PastSession[],
  screens: readonly PastScreen[],
  query: string,
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  return screens.flatMap((screen) => {
    const session = byId.get(screen.sessionId);
    if (!session || (q && !fuzzyMatches(q, `${screen.file} ${session.title}`))) return [];
    return [{ session, snippet: null, screen }];
  });
}

/**
 * Whether a decision holds every word of `query`: fuzzily in its names (topic, id, repository, session), as History's
 * other rows match, or as written in what was decided and why, where fuzzy letters would match almost anything.
 */
function decisionMatches(session: PastSession, decision: PastDecision, query: string): boolean {
  const names = `${decision.topic} ${decision.id} ${folderName(session.repository)} ${session.title}`;
  const said = decisionText(decision);
  return query.split(/\s+/).every((word) => said.includes(word) || fuzzyMatches(word, names));
}

/** Decisions' rows: each decision of a past session in `sessions`, newest first, those that match `query`. */
export function decisionRows(
  sessions: readonly PastSession[],
  decisions: readonly PastDecision[],
  query: string,
): HistoryRow[] {
  const q = query.trim().toLowerCase();
  const byId = new Map(sessions.map((s) => [s.sessionId, s]));
  return decisions.flatMap((decision) => {
    const session = byId.get(decision.sessionId);
    if (!session || !decisionMatches(session, decision, q)) return [];
    return [{ session, snippet: null, decision }];
  });
}

/**
 * The screens, decision records and plans of past sessions, read once while History is open; none until they load.
 * `read`: all have, or couldn't.
 */
function useRecords(
  history: HistoryBridge,
  onError: (message: string) => void,
): { screens: PastScreen[]; decisions: PastDecision[]; plans: PastPlan[]; read: boolean } {
  const [screens, setScreens] = useState<PastScreen[]>([]);
  const [decisions, setDecisions] = useState<PastDecision[]>([]);
  const [plans, setPlans] = useState<PastPlan[]>([]);
  const [read, setRead] = useState(false);
  useEffect(() => {
    void Promise.all([
      history.plans().then(setPlans, (err: unknown) => onError(`Couldn't read the plans: ${errorText(err)}`)),
      history.screens().then(setScreens, (err: unknown) => onError(`Couldn't read the surfaces: ${errorText(err)}`)),
      history
        .decisions()
        .then(setDecisions, (err: unknown) => onError(`Couldn't read the decision records: ${errorText(err)}`)),
    ]).then(() => setRead(true));
  }, [history, onError]);
  return { screens, decisions, plans, read };
}

/** What a scope's rows are, for "No … matches". */
const NOUN: Record<Scope, string> = {
  all: "session",
  sessions: "session",
  plans: "plan",
  screens: "surface",
  decisions: "decision",
  project: "session",
  kept: "session",
  archived: "session",
};

interface Records {
  sessions: readonly PastSession[] | null;
  archived: ReadonlySet<string> | null;
  /** Why a session's worktree is still there, by its id; null until that is read. */
  kept: Readonly<Record<string, string>> | null;
  /** The repository of This project. */
  project: string | null;
  screens: readonly PastScreen[];
  decisions: readonly PastDecision[];
  plans: readonly PastPlan[];
  /** Whether the screens, decisions and plans are read. */
  read: boolean;
}

/** The past sessions that aren't archived. */
const liveIn = ({ sessions, archived }: Records) => (sessions ?? []).filter((s) => !archived?.has(s.sessionId));

/** The filters with something under them in their order, All always. */
function offeredScopes(from: Records): Scope[] {
  const live = liveIn(from);
  // Until the records are read, a session's own count says that there are some.
  const has = (scope: "screens" | "decisions") =>
    from.read ? rowsIn(scope, from, "", []).length > 0 : live.some((s) => IN_SCOPE[scope]?.(s, from.project));
  const offered: Partial<Record<Scope, boolean>> = {
    all: true,
    // Sessions alone differs from All only once screens or records mix in.
    sessions: has("screens") || has("decisions"),
    plans: planRows(from.plans, live, "", live).length > 0,
    screens: has("screens"),
    decisions: has("decisions"),
    project: from.project !== null,
    kept: rowsIn("kept", from, "", []).length > 0,
    archived: (from.archived?.size ?? 0) > 0,
  };
  return SCOPES.map((o) => o.value).filter((scope) => offered[scope]);
}

/** The rows `scope` lists for `query`. */
function rowsIn(scope: Scope, from: Records, query: string, matches: readonly SessionMatch[]): HistoryRow[] {
  const live = liveIn(from);
  if (scope === "plans")
    return planRows(from.plans, live, query, from.sessions ?? []).map((row) => ({ ...row, snippet: null }));
  const all = from.sessions ?? [];
  // Archived ones too: their worktrees take as much room.
  if (scope === "kept")
    return historyRows(
      all.filter((s) => from.kept?.[s.sessionId] !== undefined),
      query,
      matches,
    );
  const pool =
    scope === "archived"
      ? all.filter((s) => from.archived?.has(s.sessionId))
      : live.filter((s) => IN_SCOPE[scope]?.(s, from.project) ?? true);
  if (scope === "screens") return screenRows(pool, from.screens, query);
  if (scope === "decisions") return decisionRows(pool, from.decisions, query);
  const rows = historyRows(pool, query, matches);
  // This project is All, narrowed to the repository.
  if (scope !== "all" && scope !== "project") return rows;
  return newestFirst([...rows, ...screenRows(pool, from.screens, query), ...decisionRows(pool, from.decisions, query)]);
}

/** How many rows each filter lists with nothing searched for; for Plans, how many plans. */
function countsOf(from: Records): Record<Scope, number> {
  const count = (scope: Scope) => rowsIn(scope, from, "", []).length;
  return {
    all: count("all"),
    sessions: count("sessions"),
    plans: rowsIn("plans", from, "", []).filter((r) => !r.plan?.phase).length,
    screens: count("screens"),
    decisions: count("decisions"),
    project: count("project"),
    kept: count("kept"),
    archived: count("archived"),
  };
}

/** The file of a handoff row that can start again: one History could read. */
function handoffFile({ plan }: HistoryRow): string | null {
  const h = plan?.handoff ? plan.phase?.handoff : null;
  return h && "outline" in h ? h.file : null;
}

/** All's rows: sessions, screens and records together, newest first. */
const newestFirst = (rows: HistoryRow[]) => rows.sort((a, b) => rowTime(b) - rowTime(a));

/**
 * The groups of board B1 for a row's session: what the preview's buttons do, here to the row's own session. A review
 * has one session per pull request, and in a terminal it could write, so it only reopens.
 */
function rowMenu(act: PreviewActions & { review: boolean; copy: () => void }): MenuAction[][] {
  const reopen: MenuAction = { label: "Reopen", keys: "↵", disabled: act.busy, onSelect: () => act.open("reopen") };
  const end: MenuAction = {
    label: act.archived ? "Restore" : "Archive",
    destructive: !act.archived,
    onSelect: act.archive,
  };
  if (act.review) return [[reopen], [end]];
  return [
    [
      reopen,
      {
        label: "Continue in a new session",
        keys: modKey(act.mac, "↵"),
        disabled: act.busy,
        onSelect: () => act.open("continueFrom"),
      },
      { label: "Back to CLI", onSelect: act.copy },
    ],
    [end],
  ];
}

/**
 * Focuses the row picked before History opened (`picked` at first) once it is read, so it is in sight and J and K go on
 * from it, unless the user has gone to the search or a filter meanwhile. Returns the list's ref, and whether the row
 * shown can take the focus: that picks it, so as History opens it waits while the one picked may still come (until
 * the records are `read` and the transcripts `searched`).
 */
function useOpenedRow(picked: string | null, shown: HistoryRow | undefined, read: boolean, searched: boolean) {
  const list = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(picked);
  const [settled, setSettled] = useState(picked === null);
  const key = shown && rowKey(shown);
  if (!settled && ((read && searched) || key === picked)) setSettled(true);
  const drawn = opened !== null && key === opened;
  useLayoutEffect(() => {
    if (!drawn) return;
    if (!list.current?.closest(".kd-history")?.contains(document.activeElement))
      list.current?.querySelector<HTMLElement>("[data-picked] .kd-list-title")?.focus();
    setOpened(null);
  }, [drawn]);
  return { list, settled };
}

/**
 * Where the rows would be when there are none: nothing yet, nothing found, or all of it archived. While what may still
 * come is read, it says so or, with nothing to say it about, stays empty.
 */
function NoRows(props: {
  none: boolean;
  scope: Scope;
  query: string;
  /** Whether the records are read, and the transcripts searched. */
  read: boolean;
  searched: boolean;
  archived: boolean;
  onNew: () => void;
  onClear: () => void;
  onScope: (s: Scope) => void;
}) {
  const { none, scope, query, read, searched, archived, onNew, onClear, onScope } = props;
  const show = (to: Scope, label: string) => (
    <Button variant="secondary" onClick={() => onScope(to)}>
      {label}
    </Button>
  );
  if (none)
    return (
      <EmptyState scene="back" line="No past sessions yet.">
        <Button variant="secondary" onClick={onNew}>
          New session
        </Button>
      </EmptyState>
    );
  if (query)
    return searched ? (
      <EmptyState scene="same" line={`No ${NOUN[scope]} matches “${query}”.`}>
        <Button variant="secondary" kbd="Esc" onClick={onClear}>
          Clear the search
        </Button>
      </EmptyState>
    ) : (
      <p className="kd-history-note">Searching the transcripts…</p>
    );
  if (!read) return null;
  if (scope === "all" && archived)
    return (
      <EmptyState scene="back" line="Every past session is archived.">
        {show("archived", "Show archived")}
      </EmptyState>
    );
  return (
    <EmptyState scene="back" line={scope === "project" ? "Nothing from this project yet." : `No ${NOUN[scope]} here.`}>
      {scope !== "all" && show("all", "Show all")}
    </EmptyState>
  );
}

/** The keys that act where you are, for the view's foot. */
function hintsOf(row: HistoryRow | undefined, filters: boolean, mac: boolean): KeyHint[] {
  const find: KeyHint = [["/"], "find"];
  const step: KeyHint[] = filters ? [[["⇥"], "switch filter"]] : [];
  if (!row) return [find, ...step];
  const again = handoffFile(row) ? "start again" : canContinue(row) ? "continue in a new session" : null;
  return [
    [["J", "K"], "next, previous"],
    [["↵"], "reopen"],
    ...(again ? [[[modKey(mac, "↵")], again] as const] : []),
    [["L", "H"], "to the preview, back"],
    find,
    ...step,
  ];
}

/** Whether ⌘↵ goes on from a copy of the row's session: not for a review, nor a handoff, whose row's session is another phase's. */
const canContinue = ({ plan, session }: HistoryRow) => !plan?.handoff && !session.review;

/** The top bar: the title, the filters and the search. */
function Head(props: {
  field: RefObject<HTMLInputElement | null>;
  query: string;
  onQuery: (q: string) => void;
  toList: () => boolean;
  children: ReactNode;
}) {
  const { field, query, onQuery, toList, children } = props;
  // The first Esc empties the field, the second goes to the list; with no row there, it is the window's to leave the field.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && query) onQuery("");
    else if (!(e.key === "Escape" || e.key === "Enter" || e.key === "ArrowDown") || !toList()) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <header className="kd-history-head">
      <h1 className="kd-history-title">History</h1>
      {children}
      <label className="kd-history-find">
        <input
          ref={field}
          type="search"
          aria-label="Search titles, transcripts and handoffs"
          placeholder="Search titles, transcripts and handoffs"
          spellCheck={false}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <Kbd keys={query ? "Esc" : "/"} />
      </label>
    </header>
  );
}

/** Whether a bare key is History's: pressed in it, or on what the window holds it in while nothing in it has the focus. */
function isOurs(e: globalThis.KeyboardEvent, view: HTMLElement | null): boolean {
  // It stays drawn, out of sight, behind Settings and the Tour.
  if (!view || isAside(view) || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target))
    return false;
  return e.target instanceof Node && (view.contains(e.target) || e.target.contains(view)) && !layerOpen(view);
}

const PREVIEW = ".kd-history-preview";

/** L or → goes from the list into the preview, whose buttons ⇥ then steps through, and H or ← back. */
function crossing(e: globalThis.KeyboardEvent, view: HTMLElement): (() => void) | null {
  const from = (inside: string) => e.target instanceof Element && e.target.closest(inside) !== null;
  const into = (e.key === "l" || e.key === "ArrowRight") && from(".kd-history-list");
  const back = (e.key === "h" || e.key === "ArrowLeft") && from(PREVIEW);
  if (!into && !back) return null;
  const to = view.querySelector<HTMLElement>(into ? `${PREVIEW} button:not(:disabled)` : "[data-view-focus]");
  return to && (() => to.focus());
}

interface ViewActs {
  find: () => void;
  /** Empties the search; null while it is empty. */
  clear: (() => void) | null;
  /** Shows the filter before or after, for ⇥. */
  step: (e: globalThis.KeyboardEvent) => void;
}

/** What a key does in History, if anything. */
function actOn(e: globalThis.KeyboardEvent, view: HTMLElement, { find, clear, step }: ViewActs): (() => void) | null {
  if (e.key === "/") return find;
  if (e.key === "Escape") return clear;
  // In the preview ⇥ goes through its buttons as it does anywhere.
  if (e.key === "Tab") return e.target instanceof Element && e.target.closest(PREVIEW) ? null : () => step(e);
  return crossing(e, view);
}

/** History's own keys, on the window: with no row to focus, the focus is outside the view. */
function useViewKeys(view: RefObject<HTMLElement | null>, acts: ViewActs) {
  const latest = useRef(acts);
  latest.current = acts;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const at = view.current;
      const act = at && isOurs(e, at) ? actOn(e, at, latest.current) : null;
      if (!act) return;
      // ⇥ says for itself whether there was a filter to step to.
      if (e.key !== "Tab") e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);
}

/** Moving about in History: into the search and out of it, to the picked row, and from filter to filter. */
function useMoves(props: {
  view: RefObject<HTMLElement | null>;
  list: RefObject<HTMLDivElement | null>;
  query: string;
  onQuery: (query: string) => void;
  offered: readonly Scope[];
  scope: Scope;
  onScope: (scope: Scope) => void;
}) {
  const { view, list, query, onQuery, offered, scope, onScope } = props;
  const field = useRef<HTMLInputElement>(null);
  useFindField(field);
  const toList = () => {
    const row = list.current?.querySelector<HTMLElement>("[data-view-focus]");
    row?.focus();
    return !!row;
  };
  // Goes to the picked row once the rows that a key asked for are drawn: the one that had the focus may be gone.
  const [asked, setAsked] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each ask goes to the row that is picked by then.
  useEffect(() => {
    if (asked > 0) toList();
  }, [asked]);
  const clear = () => {
    onQuery("");
    setAsked((n) => n + 1);
  };
  useViewKeys(view, {
    find: () => {
      field.current?.focus();
      field.current?.select();
    },
    clear: query ? clear : null,
    step: (e) => {
      if (offered.length > 1 && stepTabs(e, offered, scope, onScope)) setAsked((n) => n + 1);
    },
  });
  return { field, toList, clear };
}

/** The least the list and the preview each keep, in pixels. */
const SIDE_MIN = 400;

/** The list's width: three fifths of the view, until you move its divider. */
function useListWidth() {
  const view = useRef<HTMLElement>(null);
  const width = useWidth(view);
  const max = Math.max(SIDE_MIN, width - SIDE_MIN);
  return { view, list: usePanelSize("history", { usual: width * 0.6, min: SIDE_MIN, max }) };
}

/**
 * History (⌘Y, plan M2): Claude Code's past sessions in every project, searched by title, folder and transcript.
 * Reopen (↵) goes on with one in its folder; Continue in a new session (⌘↵) starts one from a copy of its conversation;
 * a plan's handoff starts again from itself (⌘↵). The window then shows that session.
 */
export function HistoryView({
  history,
  handoff,
  mac,
  now,
  project,
  synced,
  last,
  start,
  onReopened,
  onNew,
  at,
  onAt,
}: {
  history: HistoryBridge;
  /** Ask phase N and Start again from a plan's handoff. */
  handoff: Pick<HandoffBridge, "ask" | "start">;
  /** Whether Azure DevOps has synced the pull requests that past reviews are of. */
  synced: boolean;
  mac: boolean;
  now: number;
  /** The folder of the session the window showed last, for the This project filter; null with none. */
  project: string | null;
  /** The session the window showed last, while it runs: a past surface can be opened in it. */
  last?: LastSession | undefined;
  /** Starts a session in a past session's folder; resolves with its id. */
  start: (cwd: string) => Promise<string>;
  /** The window's session that goes on with the chosen one, and a first message to send it once it runs. */
  onReopened: (id: string, message?: string) => void;
  /** Shows home, where a session starts. */
  onNew: () => void;
  at: HistoryAt;
  onAt: (change: (was: HistoryAt) => HistoryAt) => void;
}) {
  const [sessions, setSessions] = useState<PastSession[] | null>(null);
  const { query, picked } = at;
  const [error, setError] = useState<string | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  // What a row menu's Back to CLI says: the preview's button says it beside itself, but the row may not be the shown one.
  const [copied, setCopied] = useState<Report | null>(null);
  useEffect(() => {
    if (!copied || copied.failed) return;
    const timer = setTimeout(() => setCopied(null), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  // The row the preview shows: the one last clicked or focused, else the first.
  const pick = (row: HistoryRow) => rowKey(row) !== picked && onAt((was) => ({ ...was, picked: rowKey(row) }));
  const search = (query: string) => onAt((was) => ({ ...was, query }));
  useEffect(() => {
    // Read again once the inbox has synced: it names the reviews.
    void synced;
    history.list().then(setSessions, (err: unknown) => setError(`Couldn't read the history: ${errorText(err)}`));
  }, [history, synced]);
  const { matches, searched } = useMatches(history, sessions, query, setError);
  const [archived, archive] = useArchived(history, setError);
  const kept = useKept(history, setError);
  const isArchived = ({ session }: HistoryRow) => archived?.has(session.sessionId) ?? false;
  const { screens, decisions, plans, read } = useRecords(history, setError);
  // The shown session is itself in Claude Code's history once it has had a turn; until then only its own folder is known.
  const repository = sessions?.find((s) => s.cwd === project)?.repository ?? project;
  const from = useMemo(
    () => ({ sessions, archived, kept, project: repository, screens, decisions, plans, read }),
    [sessions, archived, kept, repository, screens, decisions, plans, read],
  );
  const offered = useMemo(() => offeredScopes(from), [from]);
  const counts = useMemo(
    () => (read && from.sessions && from.archived && from.kept ? countsOf(from) : null),
    [read, from],
  );
  // All when the chosen one has nothing left.
  const scope = offered.includes(at.scope) ? at.scope : "all";
  const rows = rowsIn(scope, from, query, matches);
  const shown = rows.find((r) => rowKey(r) === picked) ?? rows[0];
  const { list, settled } = useOpenedRow(picked, shown, read, searched);
  const preview = usePreview(history, shown?.session.sessionId ?? null);
  const { view, list: listWidth } = useListWidth();

  const onScope = (to: Scope) => onAt((was) => ({ ...was, scope: to }));
  const { field, toList, clear } = useMoves({ view, list, query, onQuery: search, offered, scope, onScope });

  // Reopen goes on with the session itself; Continue starts a new one from a copy of its conversation.
  const open = async (id: string, how: "reopen" | "continueFrom", message?: string) => {
    setReopening(id);
    setError(null);
    try {
      const reopened = await history[how](id);
      if (message === undefined) onReopened(reopened);
      else onReopened(reopened, message);
    } catch (err) {
      setError(`Couldn't ${how === "reopen" ? "reopen the session" : "continue in a new session"}: ${errorText(err)}`);
    } finally {
      setReopening(null);
    }
  };
  const startAgain = async (file: string) => {
    setReopening(file);
    setError(null);
    try {
      const { id, message } = await handoff.start(file);
      onReopened(id, message);
    } catch (err) {
      setError(`Couldn't start again from the handoff: ${errorText(err)}`);
    } finally {
      setReopening(null);
    }
  };
  const openRow = ({ session }: HistoryRow) => reopening === null && void open(session.sessionId, "reopen");
  const onRowKey = (e: KeyboardEvent, row: HistoryRow) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || reopening !== null) return;
    e.preventDefault();
    const file = handoffFile(row);
    if (file) void startAgain(file);
    else if (canContinue(row)) void open(row.session.sessionId, "continueFrom");
  };
  const menuOf = (row: HistoryRow) =>
    rowMenu({
      mac,
      busy: reopening !== null,
      archived: isArchived(row),
      review: row.session.review !== undefined,
      open: (how) => void open(row.session.sessionId, how),
      archive: () => archive(row.session.sessionId, !isArchived(row)),
      copy: () => void copyCliCommand(history, row.session).then(setCopied),
    });
  const handoffActions: HandoffActions = {
    mac,
    busy: reopening !== null,
    reopenable: (id) => sessions?.some((s) => s.sessionId === id) ?? false,
    reopen: (id, message) => void open(id, "reopen", message),
    ask: handoff.ask,
    startAgain: (file) => void startAgain(file),
  };

  return (
    <section
      ref={view}
      className="kd-history"
      aria-label="History"
      style={{ "--history-list": `${listWidth.value}px` } as CSSProperties}
    >
      <Head field={field} query={query} onQuery={search} toList={toList}>
        <ScopePicker scope={scope} offered={offered} counts={counts} project={repository} onScope={onScope} />
      </Head>
      <div className="kd-history-main" data-alone={!shown || undefined}>
        {error && (
          <p className="kd-history-error" role="alert">
            {error}
          </p>
        )}
        {copied && (
          <p
            className={copied.failed ? "kd-history-error" : "kd-history-note"}
            role={copied.failed ? "alert" : "status"}
          >
            {copied.text}
          </p>
        )}
        {sessions === null && !error && <p className="kd-history-note">Reading Claude Code's history…</p>}
        {sessions && archived && rows.length === 0 && (
          <NoRows
            none={sessions.length === 0}
            scope={scope}
            query={query.trim()}
            read={read}
            // Only a session's row can still come from its transcript.
            searched={searched || NOUN[scope] !== "session"}
            archived={offered.includes("archived")}
            onNew={onNew}
            onClear={clear}
            onScope={onScope}
          />
        )}
        {rows.length > 0 && (
          <HistoryList
            list={list}
            rows={rows}
            shown={shown}
            settled={settled}
            query={query}
            now={now}
            kept={kept}
            opening={reopening}
            onPick={pick}
            onOpen={openRow}
            onKeyDown={onRowKey}
            menuOf={menuOf}
          />
        )}
      </div>
      {shown && <Divider {...listWidth} className="kd-history-divider" what="history list" dir="row" step={16} />}
      {shown && (
        <Beside
          row={shown}
          preview={preview}
          now={now}
          kept={kept?.[shown.session.sessionId]}
          handoff={handoffActions}
          surfaces={{ last, openInNew: async (cwd, message) => onReopened(await start(cwd), message) }}
          act={{
            mac,
            busy: reopening !== null,
            archived: isArchived(shown),
            open: (how) => void open(shown.session.sessionId, how),
            toCli: () => copyCliCommand(history, shown.session),
            archive: () => archive(shown.session.sessionId, !isArchived(shown)),
          }}
        />
      )}
      <KeysFooter className="kd-history-foot" hints={hintsOf(shown, offered.length > 1, mac)} />
    </section>
  );
}
