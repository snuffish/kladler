import type {
  Definitions,
  Inbox,
  InboxPull,
  MergeAsk,
  MergeState,
  PostAt,
  PostComment,
  PostOutcome,
  PostSettle,
  PostVote,
  PullIteration,
  PullThread,
  PushRange,
  PushRead,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type CSSProperties, type RefObject, useContext, useEffect, useMemo, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { useFindField } from "../find/find-key.js";
import { typing } from "../keys.js";
import { Linked } from "../linked.js";
import { shareOfParent, usePanelSize } from "../panel-size.js";
import type { CameFrom } from "../window/came-from.js";
import type { Reviewing } from "./count.js";
import { findLead } from "./find.js";
import { foldOf, leadOf } from "./lead.js";
import { MergeDialog, type MergePull } from "./MergeDialog.js";
import type { NextStep } from "./NextStep.js";
import { byNext, keyOf, type NextPull } from "./next.js";
import { type OwnStep, STEPS, stepOf } from "./own-step.js";
import { type Acts, GroupPanel, PullBody, PullPanel, type ReadsPull } from "./PullDetail.js";
import { folding, PullList } from "./PullList.js";
import { PullReview } from "./PullReview.js";
import { asEnter, hasNews, type OpenAt, opensAuthorView, type PullsAt } from "./place.js";
import { type PullLines, TABS, usePullLines } from "./pull-lines.js";
import { mergeOf, sentKey } from "./ready.js";
import { SyncState } from "./SyncState.js";
import { syncWords } from "./sync-words.js";
import { LeftOut, ViewMenu } from "./ViewMenu.js";
import { PLAIN, peopleIn, repositoriesIn } from "./view.js";
import { YourPull, type YoursActions } from "./YourPull.js";
import "./pulls.css";

/** The keys the list answers to, at its foot, with a teammate's PR beside it. */
const TEAMMATE_FOOT: readonly KeyHint[] = [
  [["J", "K"], "next, previous"],
  [["↵"], "review"],
  [["N"], "next to review"],
  [["⇥"], "switch list"],
];
/** The same where S starts Claude on the picked one's next step, which only your own can have. */
const OWN_FOOT: readonly KeyHint[] = [
  [["J", "K"], "next, previous"],
  [["↵"], "review"],
  [["S"], "start with Claude"],
  [["N"], "next to review"],
  [["⇥"], "switch list"],
];
/** The same in a narrow view, where the picked one opens under its row. */
const NARROW_FOOT: readonly KeyHint[] = [
  [["J", "K"], "next, previous"],
  [["L", "H"], "open, close here"],
  [["↵"], "review"],
];
/** While the View menu is open, where the keys are its. */
const VIEW_FOOT: readonly KeyHint[] = [
  [["↑", "↓"], "next, previous"],
  [["↵"], "pick"],
  [["Esc"], "close"],
];
/** While you look for something, where the keys are the Find box's. */
const FIND_FOOT: readonly KeyHint[] = [
  [["Esc"], "clear"],
  [["↑", "↓"], "next, previous"],
  [["↵"], "go to it"],
];

/** With no list to show, all there is to do is to try again. */
const FAILED_FOOT: readonly KeyHint[] = [[["R"], "try again"]];

/** The group of board B1 for a row: what the open row's primary button and its Start review beside it do. */
function rowMenu(
  pull: InboxPull,
  picked: boolean,
  act: { onReview: () => void; onWhole: () => void; onSelfReview: () => void; step: NextStep },
) {
  // Enter starts the review of the picked row only; a right-click doesn't pick.
  const first: MenuAction = {
    label: opensAuthorView(pull) ? "Work through comments" : hasNews(pull) ? "Review what's new" : "Start review",
    ...(picked ? { keys: "↵" } : {}),
    onSelect: act.onReview,
  };
  const { step } = act;
  const next =
    step !== null && typeof step !== "string"
      ? [{ label: step.label, ...(picked ? { keys: step.kbd } : {}), onSelect: step.run }]
      : [];
  const whole = { label: "Whole pull request", ...(picked ? { keys: "A" } : {}), onSelect: act.onWhole };
  if (hasNews(pull)) return [[...next, first, whole]];
  return [[...next, first, ...(opensAuthorView(pull) ? [{ label: "Start review", onSelect: act.onSelfReview }] : [])]];
}

/** What asks for Claude's first read of the review's pull request: a sync reads a teammate's, the review your own. */
function readerOf(pull: InboxPull, yours: YoursActions): YoursActions["read"] | undefined {
  return pull.group === "yours" ? yours.read : undefined;
}

/** Where the pull requests come from: "contoso/web" when they share one project, else how many projects. */
export function sourceOf(pulls: InboxPull[]): string | null {
  const projects = [...new Set(pulls.map((p) => `${p.organization}/${p.project}`))];
  if (projects.length === 0) return null;
  return projects.length === 1 ? (projects[0] ?? null) : `${projects.length} projects`;
}

/** "synced 2m ago", as the head says it, with where from on hover. */
function SyncLine({ inbox, now }: { inbox: Inbox; now: number }) {
  if (inbox.state === "signed-out") return null;
  if (inbox.state !== "synced")
    return <p className="kd-pulls-sync">{inbox.state === "syncing" ? "first sync" : "not synced"}</p>;
  const source = sourceOf(inbox.pulls);
  return (
    <p className="kd-pulls-sync" title={`Azure DevOps${source ? ` · ${source}` : ""}`}>
      {syncWords(inbox, now)}
    </p>
  );
}

/** Looks through every pull request of the shown tab, also those in a folded group (board PL-find). / and ⌘F go to it. */
function Find({ find }: { find: PullLines["find"] }) {
  useFindField(find.box);
  return (
    <label className="kd-pulls-find">
      <input
        ref={find.box}
        aria-label="Find a pull request"
        placeholder="Find"
        spellCheck={false}
        value={find.query}
        onChange={(e) => find.setQuery(e.target.value)}
        onKeyDown={find.onKeyDown}
      />
      <Kbd keys={find.query ? "Esc" : "/"} />
    </label>
  );
}

/** Where the list would be when it has none to show: nothing found, all left out by the view, or an empty tab. */
function NoRows({ tab, setTab, find, viewing }: PullLines) {
  if (find.of === 0 && viewing.hides > 0)
    return (
      <EmptyState scene="same" line={`The view leaves out every pull request here, ${viewing.hides} in all.`}>
        <Button variant="secondary" onClick={() => viewing.bringBack(PLAIN)}>
          Show them
        </Button>
      </EmptyState>
    );
  if (find.words.length === 0 || find.of === 0)
    return (
      <EmptyState scene="calm" line={tab.none}>
        {tab.value !== "everything" && (
          <Button variant="secondary" onClick={() => setTab("everything")}>
            Show all
          </Button>
        )}
      </EmptyState>
    );
  const under = tab.value === "everything" ? "No open pull request" : `No pull request under ${tab.label}`;
  const where = viewing.hides > 0 ? `${under} that the view shows` : under;
  return (
    <EmptyState
      scene="same"
      line={`${where} matches “${find.query.trim()}”. Titles, numbers, people, branches and tasks were searched.`}
    >
      <Button variant="secondary" kbd="Esc" onClick={find.clear}>
        Clear
      </Button>
    </EmptyState>
  );
}

/** The view's head (board PL-list): the title, the tabs with how many each lists, and where the list comes from. */
function Head(props: { inbox: Inbox; now: number; lines: PullLines; from: CameFrom | null; onBack: () => void }) {
  const { inbox, now, lines, from, onBack } = props;
  const { all, entries, viewing } = lines;
  return (
    <header className="kd-pulls-head">
      {from && (
        <Button variant="quiet" {...(lines.find.query ? {} : { kbd: "Esc" })} onClick={onBack}>
          {from.name}
        </Button>
      )}
      <h1 className="kd-pulls-title">Pull requests</h1>
      {all.length > 0 && (
        <div className="kd-pulls-tabs">
          <RadioGroup
            className="kd-tab-strip"
            aria-label="Show"
            value={lines.tab.value}
            onValueChange={(v) => lines.setTab(TABS.find((t) => t.value === v)?.value ?? "everything")}
          >
            {TABS.map((t) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={t.value} className="kd-tab">
                <Radio value={t.value} className="kd-sr-only" />
                {t.value === "everything" ? t.label : `${t.label} · ${entries.filter(t.fits).length}`}
              </label>
            ))}
          </RadioGroup>
          <Kbd keys="⇥" />
        </div>
      )}
      <SyncLine inbox={inbox} now={now} />
      {all.length > 0 && (
        <>
          <Find find={lines.find} />
          <ViewMenu
            view={viewing.view}
            onView={viewing.set}
            open={viewing.open}
            onOpen={viewing.setOpen}
            repositories={repositoriesIn(all)}
            people={peopleIn(all)}
          />
        </>
      )}
    </header>
  );
}

/** The keys that act now. */
function footOf(inbox: Inbox, { viewing, find, listed, room, at }: PullLines, step: NextStep): readonly KeyHint[] {
  if (inbox.state === "failed") return FAILED_FOOT;
  if (listed.length === 0 && find.words.length === 0) return [];
  if (viewing.open) return VIEW_FOOT;
  if (find.words.length > 0) return listed.length > 0 ? FIND_FOOT : FIND_FOOT.slice(0, 1);
  if (!room.beside) return NARROW_FOOT;
  if (at && !at.pull)
    return [
      [["J", "K"], "next, previous"],
      [["↵"], at.together ? "review together" : "unfold group"],
      [["N"], "next to review"],
      [["⇥"], "switch list"],
    ];
  return step !== null && typeof step !== "string" && step.kbd === "S" ? OWN_FOOT : TEAMMATE_FOOT;
}

const Foot = ({ keys: foot }: { keys: readonly KeyHint[] }) => <KeysFooter hints={foot} />;

/** Whether the latest sync read all there is. */
const isWhole = (inbox: Inbox) => inbox.state === "synced" && inbox.error === null && inbox.failures.length === 0;

/** Presses the open row's Read again, which has R when it shows, and otherwise syncs. */
function readAgainOr(sync: () => void, view: HTMLElement | null): void {
  const again = view?.querySelector<HTMLButtonElement>("[data-read-again]");
  if (again) again.click();
  else sync();
}

/** R syncs now, or has Claude read the open pull request again when its read failed. On the window, since a view with no row to focus leaves the focus outside it. */
function useSyncKey(view: RefObject<HTMLElement | null>, on: boolean, onSyncNow: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "r" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
      const at = e.target instanceof Node ? e.target : null;
      const here = view.current?.contains(at) || at?.contains(view.current);
      if (!here || (at instanceof Element && at.closest("[role=menu]"))) return;
      e.preventDefault();
      readAgainOr(onSyncNow, view.current);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, on, onSyncNow]);
}

/** The bridge's `moonvane.pulls.merge`: asked only by the dialog's button. */
type Merge = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, ask: MergeAsk) => Promise<MergeState>;

/** The list's share of a wide view beside the picked one, in percent. */
const LIST = { usual: 58.5, min: 40, max: 65 };
type ReadAgain = (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<void>;

/** The picked PR or folded/batch group panel beside the list. */
function SidePanel(props: {
  lines: PullLines;
  now: number;
  acts: (e: NextPull) => Acts;
  reads: ReadsPull;
  onTogether: (pulls: InboxPull[]) => void;
}) {
  const { lines, now, acts, reads, onTogether } = props;
  const { at, listed, room } = lines;
  if (!room.beside || !at) return null;
  const { together } = at;
  if (together)
    return (
      <GroupPanel
        key={at.key}
        over="Dependency updates"
        title={`${together.length} passed and can be reviewed in one go`}
        note="Opens the first and steps to the next after each vote."
        pulls={together}
        now={now}
        onRest={lines.refocus}
        action={`Review ${together.length} together`}
        onAction={() => onTogether(together)}
      />
    );
  if (folding(at.group)) {
    const entries = listed.filter((e) => e.group === at.group);
    if (!at.pull)
      return (
        <GroupPanel
          key={at.key}
          over="Later"
          {...foldOf(at.group, entries, now)}
          pulls={entries.map((e) => e.pull)}
          now={now}
          onRest={lines.refocus}
          action="Unfold group"
          onAction={() => lines.fold(at.group, false)}
        />
      );
  }
  const shown = listed.find((e) => e.pull === at.pull);
  if (!shown) return null;
  return (
    <PullPanel
      key={keyOf(shown.pull)}
      entry={shown}
      picked
      now={now}
      wide={room.wide}
      onRest={lines.refocus}
      {...acts(shown)}
      {...reads}
    />
  );
}

/** The inbox itself: its head, the list with what stands over it, the picked one beside it where there is room, and its keys. */
function InboxList(props: {
  inbox: Inbox;
  now: number;
  lines: PullLines;
  onSignIn: () => void;
  onSyncNow: () => void;
  onReview: (pull: InboxPull) => void;
  onWhole: (pull: InboxPull) => void;
  onSelfReview: (pull: InboxPull) => void;
  onTogether: (pulls: InboxPull[]) => void;
  readAgain: ReadAgain | undefined;
  merge: Merge;
  onMergeFailed: (why: string) => void;
  startStep: (pull: InboxPull, step: OwnStep) => void;
  starting: readonly string[];
  reads: ReadsPull;
  from: CameFrom | null;
}) {
  const {
    inbox,
    now,
    lines,
    onSignIn,
    onSyncNow,
    onReview,
    onWhole,
    onSelfReview,
    onTogether,
    readAgain,
    merge,
    onMergeFailed,
    startStep,
    starting,
    from,
  } = props;
  const links = useContext(Linked);
  const onBack = () => from && links?.onBack(from.to);
  const { all, listed, find, viewing, at, opened, room } = lines;
  const finding = find.words.length > 0;
  useSyncKey(lines.region, inbox.state !== "signed-out", onSyncNow);
  const chips = <LeftOut view={viewing.view} onView={viewing.bringBack} />;
  const left = all.filter((a) => !lines.ordered.some((e) => e.pull === a.pull));
  const isPicked = (p: InboxPull) => keyOf(p) === at?.key;
  const [merging, setMerging] = useState<MergePull | null>(null);
  // Azure DevOps has these: the list shows them until a sync drops them.
  const [sent, setSent] = useState<readonly string[]>([]);
  const claudeStep = (e: NextPull): NextStep => {
    const step = stepOf(e);
    if (!step) return null;
    if (inbox.state !== "synced" || inbox.kept) return "When synced";
    if (inbox.offline) return "When you're online";
    const key = keyOf(e.pull);
    if (starting.includes(key)) return "Starting Claude…";
    const run = () => {
      lines.pick(key);
      startStep(e.pull, step);
    };
    return { ...STEPS[step], kbd: "S", run };
  };
  /** What is on its way for a pull request, which its row says instead of its reason. */
  const doing = ({ pull, group }: NextPull) => {
    if (starting.includes(keyOf(pull))) return "Starting Claude…";
    const { head } = pull;
    // One that Azure DevOps stopped has a reason again, and isn't ready.
    return group === "ready" && head !== null && sent.includes(sentKey({ ...pull, head })) ? "Merge sent" : null;
  };
  const nextStep = (e: NextPull): NextStep => {
    const ready = mergeOf(e, inbox, sent);
    if (ready === null) return claudeStep(e);
    if (typeof ready === "string") return ready;
    const run = () => {
      lines.pick(keyOf(e.pull));
      setMerging(ready);
    };
    return { label: "Merge…", kbd: "M", note: "Asks before it merges.", run };
  };
  const acts = (e: NextPull) => ({
    onReview: () => onReview(e.pull),
    onWhole: () => onWhole(e.pull),
    onSelfReview: () => onSelfReview(e.pull),
    onReadAgain: readAgain && (() => readAgain(e.pull)),
    readKey: isWhole(inbox),
    step: nextStep(e),
  });
  const width = usePanelSize("pull-list", LIST);
  const entry = listed.find((e) => isPicked(e.pull));
  const step = entry ? nextStep(entry) : null;
  const keys = footOf(inbox, lines, step);
  const escBack = from !== null && !finding && !viewing.open;
  const foot: readonly KeyHint[] = escBack ? [...keys, [["Esc"], `back to ${from.name}`]] : keys;
  const hasPanel = room.beside && at !== undefined;
  return (
    <section
      ref={lines.region}
      className="kd-pulls"
      aria-label="Pull requests"
      tabIndex={-1}
      style={{ "--pull-list": `${width.value}%` } as CSSProperties}
      onKeyDown={(e) => {
        if (escBack && e.key === "Escape" && !e.repeat && !e.defaultPrevented && !typing(e.target)) {
          e.preventDefault();
          return onBack();
        }
        if (all.length === 0) return;
        lines.onKeyDown(e, {
          review: onReview,
          whole: entry && hasNews(entry.pull) ? () => onWhole(entry.pull) : null,
          together: onTogether,
          step: typeof step === "string" ? null : step,
        });
      }}
    >
      <Head {...{ inbox, now, lines, from, onBack }} />
      <div className="kd-pulls-main">
        <SyncState inbox={inbox} now={now} onSignIn={onSignIn} onSyncNow={onSyncNow} />
        {all.length > 0 && listed.length === 0 && (
          <>
            {chips}
            <NoRows {...lines} />
          </>
        )}
        {listed.length > 0 && (
          <PullList
            sections={lines.sections}
            by={viewing.view.group}
            lead={finding ? findLead(lines.ordered, find.of, find.query) : leadOf(lines.ordered, left, isWhole(inbox))}
            words={find.words}
            now={now}
            picked={at?.key ?? null}
            onPick={lines.pick}
            folds={lines.folds}
            onFold={lines.fold}
            room={lines.room}
            opened={room.beside ? undefined : opened}
            onOpen={(key) => {
              lines.pick(key);
              lines.toggle(key);
            }}
            onReview={onReview}
            onTogether={onTogether}
            body={(e) => <PullBody entry={e} picked={isPicked(e.pull)} {...acts(e)} />}
            doing={doing}
            menu={(e) => rowMenu(e.pull, isPicked(e.pull), acts(e))}
          >
            {chips}
          </PullList>
        )}
      </div>
      {hasPanel && (
        <>
          {room.wide && (
            <Divider
              {...width}
              className="kd-pull-divider"
              what="pull request list"
              dir="row"
              step={5}
              unit={shareOfParent}
            />
          )}
          <SidePanel lines={lines} now={now} acts={acts} reads={props.reads} onTogether={onTogether} />
        </>
      )}
      {foot.length > 0 && <Foot keys={foot} />}
      {merging && (
        <MergeDialog
          pull={merging}
          merge={async (ask) => {
            const state = await merge(merging, ask);
            setSent((s) => [...s, sentKey(merging)]);
            return state;
          }}
          onLate={onMergeFailed}
          onClose={() => {
            setMerging(null);
            lines.refocus();
          }}
        />
      )}
    </section>
  );
}

/**
 * The pull request inbox (⇧⌘P, plan M3 R3): teammates' Azure DevOps pull requests you review, and your own, by what
 * to do next (plan PL2), with the picked one beside them, or open under its row in a narrow view (plan PV).
 */
export function PullsView({
  inbox,
  now,
  onSignIn,
  onSyncNow,
  diff,
  iterations,
  pushRead,
  lines,
  definitions,
  readAgain,
  threads,
  post,
  merge,
  onMergeFailed,
  startStep,
  starting,
  yours,
  at,
  onAt,
  onOpen,
  onReviewing,
  onTogether,
  wrap = false,
}: {
  inbox: Inbox;
  now: number;
  /** Opens Settings, where Accounts signs in. */
  onSignIn: () => void;
  /** The bridge's `moonvane.pulls.syncNow`, for R and Try again. */
  onSyncNow: () => void;
  /** The bridge's `moonvane.pulls.diff`, `lines`, `threads` and `post`, for Start review. */
  diff: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, range?: PushRange) => Promise<FileDiff[]>;
  iterations: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullIteration[]>;
  pushRead: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">, range: PushRange) => Promise<PushRead>;
  lines: (blob: string) => Promise<string[]>;
  /** The bridge's `moonvane.pulls.readAgain`, for a first read that failed. */
  readAgain?: ReadAgain;
  /** The bridge's `moonvane.pulls.definitions`, for the review's peek. */
  definitions?: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    name: string,
    path: string,
  ) => Promise<Definitions>;
  threads: (pull: Pick<InboxPull, "organization" | "repositoryId" | "id">) => Promise<PullThread[]>;
  /** What the author view of your own pull request does (plan M6). */
  yours: YoursActions;
  at: PullsAt;
  onAt: (change: (was: PullsAt) => PullsAt) => void;
  /** Opens a pull request in its session (RS2, RS5), or here where it has none. */
  onOpen: (pull: InboxPull, at: OpenAt) => void;
  /** The teammate's pull request open in the review, for the window's breadcrumb and status bar. */
  onReviewing: (r: Reviewing | null) => void;
  /** Reviews these one after another, each once the one before has your vote; without it the first one opens. */
  onTogether?: (pulls: InboxPull[]) => void;
  post: (
    pull: Pick<InboxPull, "organization" | "repositoryId" | "id">,
    comments: PostComment[],
    settles: PostSettle[],
    vote: PostVote,
    at: PostAt,
  ) => Promise<PostOutcome>;
  merge: Merge;
  /** Why a merge failed, when this view was left before Azure DevOps answered. */
  onMergeFailed: (why: string) => void;
  /** Has Claude start on what is in the way of your own pull request, in its session. */
  startStep: (pull: InboxPull, step: OwnStep) => void;
  /** Those whose session wasn't told yet, by key: until then a second press would ask twice. */
  starting: readonly string[];
  /** Settings › Vim's Wrap at the ends, for the review's motions. */
  wrap?: boolean;
}) {
  const entries = inbox.state === "synced" ? byNext(inbox.pulls, now) : [];
  // By its key, so a sync's new copy of the open one keeps its review open.
  const { open } = at;
  const reviewed = entries.find((e) => keyOf(e.pull) === open?.key)?.pull;
  const onPick = (row: string | null) => onAt((was) => (was.row === row ? was : { ...was, row }));
  const inList = usePullLines(entries, at.row, onPick, !reviewed, at.from !== null);
  // One object for each time it was opened, since a new one asks again.
  const asked = useMemo(() => (open?.part ? { part: open.part } : null), [open]);
  const onBack = () => onAt((was) => ({ ...was, open: null }));
  const review = (p: InboxPull) => onOpen(p, asEnter(p));
  // Your own pull request opens in the author view, unless you chose to read it as a reviewer does.
  if (open && reviewed?.group === "yours" && !open.asReviewer)
    return (
      <YourPull
        pull={reviewed}
        threads={threads}
        actions={yours}
        diff={diff}
        lines={lines}
        start={open.thread}
        onBack={onBack}
        wrap={wrap}
      />
    );
  if (reviewed)
    return (
      <PullReview
        key={keyOf(reviewed)}
        pull={reviewed}
        now={now}
        syncedAt={inbox.state === "synced" ? inbox.at : ""}
        diff={diff}
        iterations={iterations}
        pushRead={pushRead}
        lines={lines}
        definitions={definitions}
        readAgain={readAgain}
        threads={threads}
        post={post}
        onReviewing={onReviewing}
        asked={asked}
        readYours={readerOf(reviewed, yours)}
        onBack={onBack}
        wrap={wrap}
      />
    );
  return (
    <InboxList
      inbox={inbox}
      now={now}
      lines={inList}
      onSignIn={onSignIn}
      onSyncNow={onSyncNow}
      onReview={review}
      onWhole={(p) => onOpen(p, { asReviewer: true, thread: null, part: "whole" })}
      onTogether={onTogether ?? (([first]) => first && review(first))}
      onSelfReview={(p) => onOpen(p, { asReviewer: true, thread: null })}
      readAgain={readAgain}
      merge={merge}
      onMergeFailed={onMergeFailed}
      startStep={startStep}
      starting={starting}
      reads={{ diff, lines }}
      from={at.from}
    />
  );
}
