import type { Discussion, ExplainedBuild, FailedStep, NewComment } from "@moonvane/azure-devops/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import {
  type AskedEntry,
  aboutOf,
  type Counted,
  type DecidedEntry,
  type Entry,
  type MentionEntry,
  type PastAsk,
  pushSentence,
  quickSurfaceReply,
  type SurfaceAsk,
  summaryOf,
  type Waiting,
  wordsOf,
} from "../../shared/cards.js";
import type { QueueOrder } from "../../shared/settings.js";
import { Button } from "../../ui/components/Button.js";
import { Card } from "../../ui/components/Card.js";
import { Choices } from "../../ui/components/Choices.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { recommended } from "../../ui/components/QuestionCard.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { CardView } from "../chat/Cards.js";
import { ageOf } from "../clock.js";
import { useActiveInView } from "../in-view.js";
import { modKey, typing } from "../keys.js";
import { lazyView } from "../lazy-view.js";
import { buildWay, fixable, logUrl } from "../parts/FailedBuild.js";
import { moveBy } from "../window/focus.js";
import type { Go } from "../window/route.js";
import { Asked } from "./Asked.js";
import { BuildView } from "./Build.js";
import { Earlier } from "./Earlier.js";
import type { QueueAnswer } from "./outbox.js";
import { FILTERS, filtered, fits, type Listed, listed, type NeedsYouAt, shownCard } from "./place.js";
import { Quiet } from "./Quiet.js";
import { CommentList, SaidView } from "./Said.js";
import { answeredAt } from "./ways.js";

// Few have a cloud session that asks, so its card stays out of the window's first paint.
const CloudAskView = lazyView(async () => (await import("./Cloud.js")).CloudAskView);

/** The order note beside "Needs you", matching Settings › Needs you & alerts › Order. */
const ORDER_LABEL: Record<QueueOrder, string> = {
  "least-sure": "least sure first, then oldest",
  oldest: "oldest first",
};

const isDecided = (item: Entry): item is DecidedEntry => "decided" in item;
const isAsked = (item: Entry): item is AskedEntry => "asked" in item;

function matchSurfacePickKey(e: KeyboardEvent, surface: SurfaceAsk): string | null {
  if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || layerOpen())
    return null;
  if (e.shiftKey && (e.key === "R" || e.key === "r")) return surface.recommended;
  if (!surface.multi && !e.shiftKey && e.key >= "1" && e.key <= "9")
    return surface.choices[Number(e.key) - 1]?.id ?? null;
  return null;
}

/**
 * A blocking DSL surface waiting on the user: supports 1-9 quick-pick choices, Shift+R accept recommended, or
 * opening the full interactive surface inside its session. A surface that takes several picks lists none here, since one
 * press would send the answer.
 */
function SurfaceAskView({
  surface,
  keys,
  onPick,
  onOpen,
}: {
  surface: SurfaceAsk;
  keys: boolean;
  onPick: (choiceId: string) => void;
  onOpen: () => void;
}) {
  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      const choiceId = matchSurfacePickKey(e, surface);
      if (!choiceId) return;
      e.preventDefault();
      onPick(choiceId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, surface, onPick]);

  return (
    <Card label={surface.title}>
      <p className="kd-card-note">
        {surface.asker}
        {surface.confidence && ` · ${surface.confidence} confidence`}
      </p>
      {surface.multi ? (
        <p className="kd-card-note">You can pick more than one, in its session.</p>
      ) : surface.choices.length > 0 ? (
        <Choices choices={surface.choices} recommended={surface.recommended} keys onPick={onPick} />
      ) : (
        <p className="kd-card-note">Open the surface in its session to review or reply.</p>
      )}
      <footer className="kd-card-actions">
        {surface.recommended && (
          <Button variant="primary" kbd="⇧R" onClick={() => onPick(surface.recommended as string)}>
            Accept recommended
          </Button>
        )}
        <Button variant="quiet" kbd="↵" onClick={onOpen}>
          Open in session
        </Button>
      </footer>
    </Card>
  );
}

function OpenAskBody({
  item,
  covered,
  mac,
  inPlan,
  answer,
  skip,
  goTo,
  onHandOff,
}: {
  item: Waiting;
  covered: boolean;
  mac: boolean;
  inPlan: boolean;
  answer: (item: Waiting, answer: QueueAnswer) => void;
  skip: (() => void) | null;
  goTo: (item: Waiting) => void;
  onHandOff: (sessionId: string) => void;
}) {
  const { card } = item;
  if (card.kind === "surface") {
    return (
      <>
        <SurfaceAskView
          surface={card}
          keys={!covered}
          onPick={(choiceId) => answer(item, { surfaceReply: quickSurfaceReply(card.id, choiceId) })}
          onOpen={() => goTo(item)}
        />
        {skip && (
          <div className="kd-needs-actions">
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      <CardView
        card={card}
        keys={!covered}
        mac={mac}
        inPlan={inPlan}
        answer={(_, a) => answer(item, a)}
        onSkip={skip ?? undefined}
        onOpen={() => goTo(item)}
        onHandOff={() => {
          answer(item, { compact: false });
          onHandOff(item.sessionId);
        }}
      />
      {card.kind !== "question" && card.kind !== "proposal" && (
        <div className="kd-needs-actions">
          <Button variant="quiet" kbd="↵" onClick={() => goTo(item)}>
            Open
          </Button>
          {skip && (
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
        </div>
      )}
    </>
  );
}

/** What an entry's way out of Needs you is called, and its key. */
function wayOf(item: Counted): { label: string; keys: string } {
  if ("plan" in item) return { label: item.plan.state === "handoff" ? "Open handoff" : "Open session", keys: "↵" };
  if ("build" in item) return { label: buildWay(item.build), keys: "O" };
  if ("cloud" in item) return { label: "Open on claude.ai", keys: "↵" };
  if ("mention" in item) return { label: "Open the item", keys: "↵" };
  if ("push" in item) return { label: "Open the review", keys: "↵" };
  return { label: "comments" in item ? "Open the pull request" : "Show session", keys: "↵" };
}

/** The open entry, by what it is; `skip` is null with nothing to skip to. */
function OpenBody(props: {
  item: Counted;
  covered: boolean;
  mac: boolean;
  inPlan: (sessionId: string) => boolean;
  skip: (() => void) | null;
  answer: (item: Waiting, answer: QueueAnswer) => void;
  /** Goes where the entry is answered. */
  goTo: (item: Counted) => void;
  onNotNow: (item: MentionEntry) => void;
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  onHandOff: (sessionId: string) => void;
}) {
  const { item, inPlan, skip, goTo, onNotNow, onFix, ...rest } = props;
  if ("plan" in item) {
    return (
      <>
        <p className="kd-needs-plan-body">{item.plan.message}</p>
        <div className="kd-needs-actions">
          {skip && (
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
          <Button variant={item.plan.state === "handoff" ? "primary" : "secondary"} kbd="↵" onClick={() => goTo(item)}>
            {wayOf(item).label}
          </Button>
        </div>
      </>
    );
  }
  if ("build" in item)
    return (
      <BuildView key={item.card.id} build={item.build} keys={!rest.covered} mac={rest.mac} onFix={onFix} skip={skip} />
    );
  if ("sessionId" in item)
    return <OpenAskBody item={item} inPlan={inPlan(item.sessionId)} {...{ skip, goTo }} {...rest} />;
  if ("cloud" in item)
    return (
      <Suspense fallback={null}>
        <CloudAskView ask={item.cloud} onOpen={() => goTo(item)} skip={skip} />
      </Suspense>
    );
  const said = { way: wayOf(item).label, onOpen: () => goTo(item), skip };
  if ("mention" in item) {
    const { title, comment } = item.mention;
    return <SaidView note={title} said={comment.text} {...said} onNotNow={() => onNotNow(item)} />;
  }
  if ("comments" in item) {
    const [{ author, title, text }, ...more] = item.comments;
    if (more.length === 0) return <SaidView note={`${author} on ${title}`} said={text} {...said} />;
    return (
      <SaidView note={null} said={wordsOf(item).title} {...said}>
        <CommentList comments={item.comments} />
      </SaidView>
    );
  }
  const { push } = item.push;
  return <SaidView note={push.by && `Pushed by ${push.by}`} said={pushSentence(push)} {...said} />;
}

/** The keys that answer a card in place. */
function answerHints({ card }: Waiting, mac: boolean): KeyHint[] {
  const main = [modKey(mac, "↵")];
  if (card.kind === "approval") return [[main, "allow"]];
  if (card.kind === "trust") return [[main, "trust and load"]];
  if (card.kind === "compact") return [[main, "hand off"]];
  if (card.kind === "proposal")
    return [
      [["E"], "edit a brief"],
      [main, "start"],
    ];
  if (card.kind === "surface")
    return [
      ...(!card.multi && card.choices.length > 0 ? [[["1–9"], "pick"] satisfies KeyHint] : []),
      ...(card.recommended ? [[["⇧R"], "accept recommended"] satisfies KeyHint] : []),
    ];
  return [
    [["1–9"], "pick"],
    ...(card.questions.some((q) => recommended(q.options)) ? [[["⇧R"], "pick recommended"] satisfies KeyHint] : []),
    [main, "answer"],
  ];
}

/** The keys of the open entry alone: how it is answered, and the way out of Needs you. */
function entryHints(item: Listed, mac: boolean): KeyHint[] {
  if (isAsked(item)) return [[["↵"], "answer in the chat"]];
  const { label, keys } = wayOf(item);
  const out: KeyHint = [[keys], label.toLowerCase()];
  if ("build" in item)
    return [...(fixable(item.build) ? [[[modKey(mac, "↵")], "fix in a session"] as const] : []), out];
  if ("cloud" in item) return [[["↵"], "open on claude.ai"]];
  if ("mention" in item) return [[["X"], "not now"], out];
  if (!("sessionId" in item)) return [out];
  return [...answerHints(item, mac), [["↵"], item.card.kind === "proposal" ? "open the coordinator" : "open session"]];
}

/**
 * The keys that act now, for the view's foot: with no card open (board CO-needs-quiet) the quiet rows' own. `count` is
 * the cards, or the quiet rows, to move among.
 */
function hintsFor(
  item: Listed | undefined,
  { mac, count, sending }: { mac: boolean; count: number; sending: boolean },
): KeyHint[] {
  const several = count > 1;
  return [
    ...(several ? [[["J", "K"], "move"] satisfies KeyHint] : []),
    ...(item ? entryHints(item, mac) : [[["↵"], "look"] satisfies KeyHint]),
    ...(item && several ? [[["S"], "skip"] satisfies KeyHint] : []),
    ...(sending ? [[["U"], "undo"] satisfies KeyHint] : []),
  ];
}

interface NeedsYouProps {
  /** All it lists, in main's order. */
  queue: readonly Entry[];
  go: Go;
  /** Has home start a session that fixes a build, from its failed step. */
  onFix: (build: ExplainedBuild, step: FailedStep) => void;
  /** Why some of them may be missing, or null. */
  buildsTrouble: string | null;
  /** Azure DevOps is offline and discussions/builds weren't read, so Needs you there isn't known. */
  devOpsOffline?: boolean;
  /** Opens claude.ai for a cloud session, where its question is answered. */
  onOpenCloud: (id: string) => void;
  /** Not now: the mention leaves Needs you, and stays in DevOps' Threads. */
  onNotNow: (mention: Discussion) => void;
  /** Answered cards still in the outbox, oldest first. */
  sending: readonly Waiting[];
  /** Settings › Needs you & alerts › Order: how main ordered `queue`. */
  order?: QueueOrder;
  /** The announcement for the last answer, from the outbox. */
  said: string;
  /** The open entry and the chip picked; the window holds them so that ⌘J walks what the view shows. */
  at: NeedsYouAt;
  onAt: (change: (was: NeedsYouAt) => NeedsYouAt) => void;
  /** Puts an answer or surface reply in the outbox. */
  answer: (item: Waiting, answer: QueueAnswer) => void;
  /** Takes an answer back out of main's outbox. */
  undo: (cardId: string) => void;
  sessionName: (sessionId: string) => string;
  /** Whether a session currently runs a phase of a plan, so trust cards show the plan-trust note (PL7). */
  inPlan?: (sessionId: string) => boolean;
  /** A held compact's Hand off: the handoff sheet for that session (HO4d). */
  onHandOff: (sessionId: string) => void;
  /** With nothing waiting, New session (⌘N): the sheet that starts one. */
  onNewSession: () => void;
  mac: boolean;
  /** Settings › Vim › Wrap at the ends: J on the last card goes to the first, K on the first to the last. */
  wrap: boolean;
  /** The window's clock, for how long each card has waited. */
  now: number;
  /** A sheet is open over the view: its keys are the sheet's. */
  covered?: boolean;
  /** Opens a comment's pull request in the author view, on its thread. */
  onOpenComment: (comment: NewComment) => void;
  /** The asks that left the queue, newest first: the Earlier list below everything waiting. */
  earlier: readonly PastAsk[];
  /** Opens an earlier ask's Claude Code session. */
  onReopen: (claudeSession: string) => void;
}

/**
 * Needs you (plan steps 4b, N1, N2): every session's open cards, oldest first, one open at a time and the rest folded
 * to a row, narrowed by the filter chips. J and K open the next and previous card, S skips to the next one, wrapping,
 * and / focuses the chips; an open question takes 1–9, ⇧R and ⌘↵. An answer waits in main's outbox, folded with Undo
 * (U), before it is sent; each step is announced.
 */
export function NeedsYou(props: NeedsYouProps) {
  const {
    queue,
    go,
    buildsTrouble,
    onFix,
    onOpenCloud,
    onNotNow,
    sending,
    order = "least-sure",
    said,
    at: { open, filter },
    onAt,
    answer,
    undo,
    sessionName,
    inPlan = () => false,
    onHandOff,
    onNewSession,
    mac,
    wrap,
    now,
    covered = false,
    onOpenComment,
    earlier,
    onReopen,
  } = props;
  const waited = ({ since }: Counted) => (since === null ? "—" : ageOf(Math.max(0, now - since)));
  const about = (item: Counted) => aboutOf(item, sessionName);
  const onOpen = useCallback((id: string) => onAt((was) => ({ ...was, open: id })), [onAt]);
  const goTo = useCallback(
    (item: Entry) => {
      if ("build" in item) window.open(logUrl(item.build), "_blank", "noopener");
      else if ("comments" in item) onOpenComment(item.comments[0]);
      else if ("cloud" in item) onOpenCloud(item.cloud.id);
      else if ("plan" in item && item.plan.state === "handoff") {
        go(answeredAt(item));
        onHandOff(item.plan.sessionId);
      } else go(answeredAt(item));
    },
    [onOpenComment, onOpenCloud, onHandOff, go],
  );
  const entries = useMemo(() => listed(queue), [queue]);
  const decided = useMemo(() => queue.filter(isDecided), [queue]);
  const shown = useMemo(() => filtered(entries, filter), [entries, filter]);
  const section = useRef<HTMLElement>(null);
  const current = shownCard(shown, open);
  // J, K and S open a card in place without moving focus, so nothing else would bring it into sight.
  useActiveInView(current && `kd-needs-${current.card.id}`);
  const newest = sending.at(-1)?.card.id;
  // Skip's card: the next one, wrapping to the first.
  const after = current && shown[(shown.indexOf(current) + 1) % shown.length];
  const skip = () => {
    if (after && after !== current) onOpen(after.card.id);
  };
  const setAside = useCallback(
    (item: Listed & { mention: Discussion }) => {
      // The next card takes its place, for the last one the one before; without it the oldest would open.
      const at = shown.indexOf(item);
      const next = shown[at + 1] ?? shown[at - 1];
      if (next) onOpen(next.card.id);
      onNotNow(item.mention);
    },
    [shown, onOpen, onNotNow],
  );
  useEffect(() => {
    if (covered) return;
    const inList = (t: EventTarget | null) => t instanceof Element && t.closest("[data-nav-list]") !== null;
    const show = (to: Listed | undefined) => {
      if (to && to !== current) onOpen(to.card.id);
    };
    // With no card open, the quiet rows are all there is to walk: J and K move the focus between their buttons.
    const walk = (by: 1 | -1) => {
      if (current) return show(shown[moveBy(by, shown.indexOf(current), shown.length, wrap)]);
      const looks = [...(section.current?.querySelectorAll<HTMLElement>(".kd-needs-quiet > button") ?? [])];
      const at = looks.indexOf(document.activeElement as HTMLElement);
      looks[moveBy(by, at, looks.length, wrap)]?.focus();
    };
    const keys: Record<string, () => void> = {
      j: () => walk(1),
      k: () => walk(-1),
      s: () => show(after),
      "/": () => section.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus(),
      // U undoes the newest answer still in the outbox.
      u: () => {
        if (newest !== undefined) undo(newest);
      },
    };
    // ↵ goes where the open card is answered; on a button, a field or an option, Enter stays theirs.
    if (current) keys["build" in current ? "o" : "Enter"] = () => goTo(current);
    const [quiet] = decided;
    if (!current && quiet) keys.Enter = () => goTo(quiet);
    if (current && "mention" in current) keys.x = () => setAside(current);
    const onKey = (e: KeyboardEvent) => {
      const act = keys[e.key];
      if (
        e.key === "Enter" &&
        e.target instanceof Element &&
        e.target.closest("button, input, textarea, select, a, label")
      )
        return;
      // A held key would undo one answer after another, or run through the cards. In the sidebar, j/k walk its rows.
      if (
        !act ||
        e.defaultPrevented ||
        e.repeat ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        typing(e.target) ||
        inList(e.target) ||
        layerOpen()
      )
        return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, current, after, newest, onOpen, undo, covered, goTo, setAside, decided, wrap]);
  const openCardHead = (item: Counted) => {
    const planError = "plan" in item && item.plan.state !== "handoff";
    if ("plan" in item) {
      return (
        <p className="kd-needs-card-head">
          <StatusRing state={planError ? "error" : "waiting"} size={12} />
          <span className="kd-needs-plan-title">{item.plan.plan}</span>
          <span className="kd-needs-plan-badge" data-tone={planError ? "error" : undefined}>
            {wordsOf(item).kind}
          </span>
          <span className="kd-needs-age">
            {item.plan.folder} · {waited(item)}
          </span>
        </p>
      );
    }
    return (
      <p className="kd-needs-card-head">
        <StatusRing state="waiting" size={12} />
        <span className="kd-needs-kind">
          {wordsOf(item).kind} · {about(item)}
        </span>
        <span className="kd-needs-age">{waited(item)}</span>
      </p>
    );
  };
  const openCard = (item: Counted) => (
    <ContextMenu
      key={item.card.id}
      className="kd-needs-menu"
      top={{ kind: "none", label: `${wordsOf(item).kind} · ${about(item)}` }}
      groups={[
        [
          { ...("build" in item ? wayOf(item) : { label: "Open", keys: "↵" }), onSelect: () => goTo(item) },
          ...(shown.length > 1 ? [{ label: "Skip", keys: "S", onSelect: skip }] : []),
        ],
      ]}
    >
      <div
        id={`kd-needs-${item.card.id}`}
        className="kd-needs-open"
        data-plan-state={"plan" in item ? item.plan.state : undefined}
        tabIndex={-1}
        data-view-focus
      >
        {openCardHead(item)}
        <OpenBody
          item={item}
          covered={covered}
          mac={mac}
          inPlan={inPlan}
          skip={shown.length > 1 ? skip : null}
          answer={answer}
          goTo={goTo}
          onNotNow={setAside}
          onFix={onFix}
          onHandOff={onHandOff}
        />
      </div>
    </ContextMenu>
  );
  const foldedRow = (item: Counted) => {
    const planError = "plan" in item && item.plan.state !== "handoff";
    return (
      <ContextMenu
        key={item.card.id}
        className="kd-needs-menu"
        top={{ kind: "none", label: `${wordsOf(item).kind} · ${about(item)}` }}
        groups={[
          [
            { label: "Open", onSelect: () => onOpen(item.card.id) },
            { label: wayOf(item).label, onSelect: () => goTo(item) },
          ],
        ]}
      >
        <button type="button" className="kd-needs-row" onClick={() => onOpen(item.card.id)}>
          <StatusRing state={planError ? "error" : "waiting"} size={12} />
          <span className="kd-needs-kind" data-tone={planError ? "error" : undefined}>
            {wordsOf(item).kind}
          </span>
          <span className="kd-needs-row-text">{wordsOf(item).row}</span>
          <span className="kd-needs-row-session kd-needs-row-about" title={about(item)}>
            <span>{about(item)}</span> · {waited(item)}
          </span>
        </button>
      </ContextMenu>
    );
  };
  /** The entries of `these` kinds: the open one as its card, the rest folded to a row. */
  const rows = (these: (item: Counted) => boolean) =>
    shown.map((item) => {
      if (isAsked(item) || !these(item)) return null;
      return item === current ? openCard(item) : foldedRow(item);
    });
  const under = (title: string, these: (item: Counted) => boolean) =>
    shown.some((item) => !isAsked(item) && these(item)) && (
      <section className="kd-needs-pulls" aria-label={title}>
        <h2 className="kd-needs-pulls-title">{title}</h2>
        {rows(these)}
      </section>
    );
  const nothing = entries.length + sending.length === 0;
  return (
    <section ref={section} className="kd-needs" aria-labelledby="kd-needs-title">
      <div className="kd-needs-page">
        <header className="kd-needs-head">
          <h1 id="kd-needs-title" className="kd-needs-title">
            Needs you
          </h1>
          <span className="kd-needs-order">{ORDER_LABEL[order]}</span>
        </header>
        <p className="kd-needs-said" aria-live="polite">
          {said}
        </p>
        <RadioGroup
          className="kd-needs-chips"
          aria-label="Show"
          value={filter}
          onValueChange={(v) => {
            const picked = FILTERS.find((f) => f.value === v)?.value ?? "all";
            onAt((was) => ({ ...was, filter: picked }));
          }}
        >
          {FILTERS.map((f) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={f.value} className="kd-needs-chip">
              <Radio value={f.value} className="kd-sr-only" />
              {f.label}{" "}
              <span className="kd-needs-count">
                {props.devOpsOffline && f.value === "all" && entries.length === 0
                  ? "offline"
                  : filtered(entries, f.value).length}
              </span>
            </label>
          ))}
        </RadioGroup>
        {props.devOpsOffline && (
          <p className="kd-needs-empty" role="status">
            Discussions and builds aren't kept on disk, so what needs you isn't known until you're back.
          </p>
        )}
        {sending.map((item) => (
          <ContextMenu
            key={item.card.id}
            className="kd-needs-menu"
            top={{ kind: "none", label: `Sending · ${sessionName(item.sessionId)}` }}
            groups={[
              [
                {
                  label: "Undo",
                  ...(item.card.id === newest ? { keys: "U" } : {}),
                  onSelect: () => undo(item.card.id),
                },
                { label: "Show session", onSelect: () => goTo(item) },
              ],
            ]}
          >
            <div className="kd-needs-row kd-needs-sent">
              <StatusRing state="done" size={14} />
              <span className="kd-needs-row-text">{summaryOf(item.card)}</span>
              <span className="kd-needs-row-session">Sending · {sessionName(item.sessionId)}</span>
              <Button
                variant="quiet"
                {...(item.card.id === newest ? { kbd: "U" } : {})}
                onClick={() => undo(item.card.id)}
              >
                Undo
              </Button>
            </div>
          </ContextMenu>
        ))}
        {nothing && decided.length > 0 && <p className="kd-needs-empty">Nothing needs you.</p>}
        {nothing && decided.length === 0 && (
          <EmptyState
            scene="calm"
            line="Nothing needs you. Questions, approvals and surfaces from your sessions land here."
          >
            <Button variant="secondary" kbd={modKey(mac, "N")} onClick={onNewSession}>
              New session
            </Button>
          </EmptyState>
        )}
        {entries.length > 0 && shown.length === 0 && (
          <EmptyState scene="calm" line={`Nothing here. ${entries.length} waiting under All.`}>
            <Button variant="secondary" onClick={() => onAt((was) => ({ ...was, filter: "all" }))}>
              Show all
            </Button>
          </EmptyState>
        )}
        {rows((item) => !("push" in item || "comments" in item))}
        {buildsTrouble && <p className="kd-needs-empty">Some failed builds may be missing. {buildsTrouble}</p>}
        <Asked
          entries={shown.filter(isAsked)}
          open={current?.card.id}
          sessionName={sessionName}
          now={now}
          onOpen={onOpen}
          onAnswer={goTo}
          skip={shown.length > 1 ? skip : null}
        />
        {under("Your reviews", (item) => "push" in item)}
        {under("Your pull requests", (item) => "comments" in item)}
        <Quiet rows={decided} sessionName={sessionName} now={now} onLook={goTo} />
        <Earlier asks={earlier.filter((a) => fits(a, filter))} onReopen={onReopen} now={now} />
      </div>
      {shown.length + decided.length > 0 && (
        <KeysFooter
          hints={hintsFor(current, {
            mac,
            count: current ? shown.length : decided.length,
            sending: newest !== undefined,
          })}
        />
      )}
    </section>
  );
}
