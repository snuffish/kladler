import type {
  CriteriaCheck,
  CriterionCheck,
  ExplainedBuild,
  ItemPull,
  KnownItem,
  NearItem,
  RichText as Text,
  Discussion as Thread,
  WorkItemDetails,
  WorkItemKey,
  WorkItemPerson,
} from "@moonvane/azure-devops/protocol";
import { ChevronDown, CircleX, GitBranch, GitPullRequest, Paperclip } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Divider } from "../../../ui/components/Divider.js";
import { type KeyHint, KeysFooter } from "../../../ui/components/KeysFooter.js";
import { Spark } from "../../../ui/components/Spark.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { sheetOpen } from "../../../ui/sheet-open.js";
import { ageOf } from "../../clock.js";
import { errorText } from "../../error-text.js";
import { Findable } from "../../find/Findable.js";
import { modKey, windowKey } from "../../keys.js";
import { PullLink } from "../../linked.js";
import { useRestFocus } from "../../list/rest-focus.js";
import { usePanelSize } from "../../panel-size.js";
import { Avatar } from "../../parts/Avatar.js";
import { fixable, logUrl } from "../../parts/FailedBuild.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import { sessionFor, sessionsOf } from "../groups.js";
import { OutboxBand, type useOutbox } from "../Outbox.js";
import { isOurs } from "../ours.js";
import { threadKey } from "../place.js";
import { StateRing } from "../StateRing.js";
import { WorkBand, when } from "../WorkBand.js";
import { ageSince, agoSince } from "../when.js";
import { StartButton, useClaude, useStart } from "../with-claude.js";
import { Conflict } from "./Conflict.js";
import { canDescribe, EditButton, type Editing, Editor, type Edits, firstPart, type Part, useEdits } from "./Edit.js";
import { FoldedText } from "./Folded.js";
import { foldOf } from "./folds.js";
import { History } from "./History.js";
import { MoveMenu, useChangeSheet } from "./Move.js";
import { type Drafting, Reply } from "./Reply.js";
import { listOf, ReadPicture, RichText, wordsOf } from "./RichText.js";
import { type Checked, foundOf, useCheck } from "./use-check.js";
import { Asked, FailedBuilds, useAsked, waitsWords } from "./WaitsHere.js";
import "./item.css";

const nameOf = (person: WorkItemPerson) => (person.you ? "You" : person.name);
/** An item the page shows, with its title until it is read. */
export type OpenItem = WorkItemKey & { title: string };
const openOf = ({ organization, id, title }: NearItem): OpenItem => ({ organization, id, title });

/** You stand out by the accent; everyone else is neutral. */
export function Person({ person }: { person: WorkItemPerson }) {
  return (
    <span className="kd-item-person" data-you={person.you}>
      <Avatar name={person.name} avatar={person.avatar} />
    </span>
  );
}

const done = (items: NearItem[]) => items.filter((i) => i.category === "finished").length;

/**
 * The item as it was last read, then as it is now, asked for after `wait` ms and again for a new `listRead`; `error` is
 * why the last read failed.
 */
export function useItem(
  { organization, id }: WorkItemKey,
  items: Pick<ItemsBridge, "known" | "read" | "check">,
  wait = 0,
  listRead = "",
) {
  const [known, setKnown] = useState<KnownItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [times, setTimes] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `times` and `listRead` are why it reads again.
  useEffect(() => {
    let current = true;
    const key = { organization, id };
    setError(null);
    const failed = (err: unknown) => current && setError(errorText(err));
    // What is known never replaces what was read now, whichever answers first.
    items
      .known(key)
      .then(
        (before) =>
          current && setKnown((read) => (read ? { ...(before?.check && { check: before.check }), ...read } : before)),
        failed,
      );
    const reading = setTimeout(
      () =>
        items
          .read(key)
          .then((item) => current && setKnown((had) => ({ ...had, at: new Date().toISOString(), item })), failed),
      wait,
    );
    return () => {
      current = false;
      clearTimeout(reading);
    };
  }, [items, organization, id, wait, listRead, times]);
  const onFound = useCallback((check: CriteriaCheck) => {
    // It asked for the pull request after the item was read, so its commit is the newer one.
    const seen = (p: ItemPull) => ("head" in p && p.id === check.pull ? { ...p, head: check.head } : p);
    setKnown((had) => had && { ...had, check, item: { ...had.item, pulls: had.item.pulls.map(seen) } });
  }, []);
  const checked = useCheck({ organization, id }, known, items, onFound);
  const again = useCallback(() => setTimes((n) => n + 1), []);
  return { item: known?.item ?? null, at: known?.at, error, again, checked };
}

function Section(props: { title: string; edit?: ReactNode; children: ReactNode }) {
  const { title, edit, children } = props;
  return (
    <section className="kd-item-section">
      <h3 className="kd-item-caps">{title}</h3>
      {edit && <div className="kd-item-section-head">{edit}</div>}
      {children}
    </section>
  );
}

const SAYS: Record<CriterionCheck["state"], string> = {
  met: "Met",
  underWay: "Under way",
  notStarted: "Not started",
  unclear: "Couldn't tell",
};

/** Its word stands at the end of the row, so the ring says nothing. */
export function CriterionRing({ state }: { state: CriterionCheck["state"] }) {
  if (state === "met" || state === "notStarted")
    return <StatusRing state={state === "met" ? "done" : "idle"} size={16} />;
  return (
    <span className="kd-ring" aria-hidden="true">
      <StateRing category={state === "underWay" ? "inProgress" : null} size={16} />
    </span>
  );
}

/** Criteria that are a list, one to a row with what Claude found of it; any other text as it was written. */
function Criteria(props: { title: string; text: Text; from?: string; check?: CriteriaCheck | null; edit?: ReactNode }) {
  const { title, text, from, check = null, edit } = props;
  const items = useMemo(() => listOf(text), [text]);
  return (
    <Section title={title} edit={edit}>
      {items ? (
        <ul className="kd-item-tile kd-item-rows" aria-label={title}>
          {items.map((item, i) => {
            const found = foundOf(check, wordsOf(item));
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: two criteria may say the same, and they don't move.
              <li key={i}>
                <CriterionRing state={found?.state ?? "notStarted"} />
                <div>
                  <RichText text={item} />
                  {from && <p className="kd-item-note">From {from}</p>}
                  {found && (found.path || found.note) && (
                    <p className="kd-item-note">
                      {found.path && (
                        <span className="kd-item-file" title={found.path}>
                          {found.path.split("/").at(-1)}
                        </span>
                      )}{" "}
                      {found.note}
                    </p>
                  )}
                </div>
                {found && (
                  <span className="kd-item-found" data-state={found.state}>
                    {SAYS[found.state]}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="kd-item-tile kd-item-text">
          <RichText text={text} />
        </div>
      )}
    </Section>
  );
}

/** What is going on comes first, and what is done last. */
const ORDER: NearItem["category"][] = ["inProgress", "resolved", "proposed", null, "finished"];

export function Near({ items, onOpen }: { items: NearItem[]; onOpen: (item: OpenItem) => void }) {
  return (
    <ul className="kd-item-tile kd-item-near">
      {items
        .toSorted((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category))
        .map((item) => (
          <li key={item.id}>
            <button
              type="button"
              data-yours={item.assigned?.you && item.category !== "finished"}
              onClick={() => onOpen(openOf(item))}
            >
              <StateRing category={item.category} size={14} />
              <span className="kd-item-near-title">{item.title}</span>
              <span className="kd-item-mono">
                #{item.id} {item.state}
              </span>
              {item.assigned && <Person person={item.assigned} />}
            </button>
          </li>
        ))}
    </ul>
  );
}

/** How many of the criteria are met, in the past tense once that may no longer hold. */
function metOf({ criteria, old }: NonNullable<Checked["found"]>): string {
  const met = criteria.filter((c) => c.state === "met").length;
  const [one, more] = old ? ["was", "were"] : ["is", "are"];
  return `${met} of ${criteria.length} criteria ${met === 1 ? one : more} met.`;
}

/** Where the item stands, as far as its own fields say; null when they say nothing the page doesn't. */
function standingOf(item: WorkItemDetails): { title: string; note?: string } | null {
  const { related, description, criteria, steps, assigned } = item;
  if ("error" in related) return null;
  const { children, parent } = related;
  if (children.length > 0)
    return { title: `${done(children)} of ${children.length} tasks ${done(children) === 1 ? "is" : "are"} done.` };
  if (description || criteria || steps || parent) return null;
  return {
    title: "This item is only a title so far.",
    note: `No description, no acceptance criteria${assigned ? " and no tasks" : ", no tasks and nobody on it"}.`,
  };
}

/** What Claude did about the criteria, and the button that has it check them. `keyed`: the page answers to C. */
function CheckLine({ checked, now, keyed }: { checked: Checked; now: number; keyed: boolean }) {
  const { pull, found, running, error, ask } = checked;
  const says = running
    ? `Claude is holding the criteria against !${running}…`
    : found
      ? `Claude held the criteria against !${found.pull}, ${agoSince(found.at, now)}${found.old ? `. ${found.old}` : ""}`
      : `Claude hasn't held the criteria against !${pull} yet.`;
  return (
    <div className="kd-item-check">
      <Spark size={14} spinner={running ? "working" : "none"} />
      <p className="kd-item-note" role="status">
        {says}
      </p>
      {ask && (
        <Button variant="secondary" {...(keyed && { kbd: "C" })} onClick={ask}>
          {found ? "Check again" : "Check the criteria"}
        </Button>
      )}
      {error !== null && (
        <p className="kd-item-error" role="alert">
          Claude couldn't check the criteria: {error}
        </p>
      )}
    </div>
  );
}

function Standing(props: {
  item: WorkItemDetails;
  checked: Checked | null;
  /** What of it waits for you. */
  waits: string | null;
  now: number;
  keyed: boolean;
}) {
  const { checked, waits } = props;
  const standing: ReturnType<typeof standingOf> = checked?.found
    ? { title: metOf(checked.found) }
    : standingOf(props.item);
  if (!standing && !checked && !waits) return null;
  return (
    <Section title="Where it stands">
      {(standing || waits) && <h2 className="kd-item-stands">{[standing?.title, waits].filter(Boolean).join(" ")}</h2>}
      {standing?.note && <p className="kd-item-note">{standing.note}</p>}
      {checked && <CheckLine checked={checked} now={props.now} keyed={props.keyed} />}
    </Section>
  );
}

function Discussion(props: { comments: WorkItemDetails["comments"]; now: number; reply: ReactNode }) {
  const { comments, now, reply } = props;
  const box = reply && <div className="kd-item-tile">{reply}</div>;
  if ("error" in comments)
    return (
      <Section title="Discussion">
        <p className="kd-item-error">Couldn't read the discussion: {comments.error}</p>
        {box}
      </Section>
    );
  if (comments.length === 0) return box && <Section title="Discussion">{box}</Section>;
  return (
    <Section title={`Discussion, ${comments.length}`}>
      <div className="kd-item-tile">
        <ul className="kd-item-said">
          {comments.map((c) => {
            const age = ageOf(Math.max(0, now - Date.parse(c.created)));
            return (
              <li key={c.id}>
                <Person person={c.author} />
                <div>
                  <p className="kd-item-said-head">
                    <b>{nameOf(c.author)}</b>
                    <span className="kd-item-mono">
                      {age === "now" ? "just now" : `${age} ago`}
                      {c.edited && ", edited"}
                    </span>
                  </p>
                  <RichText text={c.text} />
                </div>
              </li>
            );
          })}
        </ul>
        {reply}
      </div>
    </Section>
  );
}

/** `organization` is the item's. `focused`: you came back from it, so its link gets the focus. */
function PullLine({ pull, organization, focused }: { pull: ItemPull; organization: string; focused: boolean }) {
  const link = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focused) link.current?.focus();
  }, [focused]);
  if ("error" in pull)
    return (
      <p className="kd-item-line kd-item-error">
        <GitPullRequest aria-hidden="true" />
        Couldn't read !{pull.id}: {pull.error}
      </p>
    );
  const says = pull.status === "active" ? `${pull.approvals} of ${pull.reviewers} approvals` : pull.status;
  return (
    <p className="kd-item-line">
      <GitPullRequest aria-hidden="true" />
      <span>
        <PullLink pull={{ organization, id: pull.id }} url={pull.url} focus={link}>
          !{pull.id} {pull.title}
        </PullLink>
        <span className="kd-item-note">{says}</span>
      </span>
    </p>
  );
}

const sizeOf = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** The sessions that were started from the item, done ones too; each opens. */
function Sessions({ item }: { item: WorkItemKey }) {
  const { sessions, onSession } = useClaude();
  const had = sessionsOf(item, sessions);
  if (had.length === 0) return null;
  return (
    <Section title="Sessions">
      {had.map((s) => (
        <button key={s.id} type="button" className="kd-item-line kd-item-link" onClick={() => onSession(s.id)}>
          <StatusRing state={s.ring} size={14} />
          <span>{s.name}</span>
          <span className="kd-sr-only">{s.status}</span>
          <span className="kd-item-note">{s.age}</span>
        </button>
      ))}
    </Section>
  );
}

/** Whether the item's history shows, and the button that shows or hides it. */
type Shown = { history: boolean; onHistory: () => void };

function Details(
  props: {
    item: WorkItemDetails;
    failed: ExplainedBuild | undefined;
    now: number;
    keyed: boolean;
    onOpen: (item: OpenItem) => void;
    linked: number | null;
  } & Shown,
) {
  const { item, failed, onOpen } = props;
  const { related, branches, pulls, morePulls, attachments } = item;
  const [, ...sprint] = item.sprint.split("\\");
  const facts: [string, string | null][] = [
    ["State", item.state],
    ["Assigned", item.assigned ? nameOf(item.assigned) : "Nobody"],
    ["Severity", item.severity],
    ["Found in", item.foundIn],
    ["Sprint", sprint.at(-1) ?? "Not in one"],
    ["Left", item.remaining === null ? null : `${item.remaining} h`],
  ];
  return (
    <>
      <Section title="Details">
        <dl className="kd-item-facts">
          {facts.map(
            ([name, value]) =>
              value && (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
      </Section>
      <Section title="Part of">
        {"error" in related ? (
          <p className="kd-item-error">Couldn't read what it belongs to, or its tasks: {related.error}</p>
        ) : related.parent ? (
          <PartOf parent={related.parent} onOpen={onOpen} />
        ) : (
          <p className="kd-item-note">Nothing</p>
        )}
      </Section>
      <Sessions item={item} />
      {(branches.length > 0 || pulls.length > 0 || failed) && (
        <Section title="Code">
          {branches.map((name) => (
            <p key={name} className="kd-item-line">
              <GitBranch aria-hidden="true" />
              <span className="kd-item-mono">{name}</span>
            </p>
          ))}
          {pulls.map((pull) => (
            <PullLine key={pull.id} pull={pull} organization={item.organization} focused={pull.id === props.linked} />
          ))}
          {failed && (
            <p className="kd-item-line kd-item-broke">
              <CircleX aria-hidden="true" />
              Build failed
              <span className="kd-item-note">{ageSince(failed.finished, props.now)}</span>
            </p>
          )}
          {morePulls > 0 && (
            <p className="kd-item-note">
              {morePulls} older pull {morePulls === 1 ? "request" : "requests"} in Azure DevOps
            </p>
          )}
        </Section>
      )}
      {attachments.length > 0 && (
        <Section title={`Attachments, ${attachments.length}`}>
          {attachments.map((a) => (
            <p key={a.url} className="kd-item-line">
              <Paperclip aria-hidden="true" />
              <a href={a.url} target="_blank" rel="noreferrer noopener">
                {a.name}
              </a>
              {a.size !== null && <span className="kd-item-note">{sizeOf(a.size)}</span>}
            </p>
          ))}
        </Section>
      )}
      <Section title="History">
        <Button
          variant="secondary"
          {...(props.keyed && { kbd: "H" })}
          aria-expanded={props.history}
          onClick={props.onHistory}
        >
          {props.history ? "Hide what changed" : "Show what changed"}
        </Button>
      </Section>
    </>
  );
}

function PartOf({ parent, onOpen }: { parent: NearItem; onOpen: (item: OpenItem) => void }) {
  return (
    <button type="button" className="kd-item-line kd-item-link" onClick={() => onOpen(openOf(parent))}>
      <TypeIcon type={parent.type} />
      <span>
        #{parent.id} {parent.title}
      </span>
    </button>
  );
}

/** The description under who wrote it, or what starts one. */
function Description({ item, edit }: { item: WorkItemDetails; edit: ReactNode }) {
  const { description, createdBy } = item;
  if (!description) return edit && <Section title="Description">{edit}</Section>;
  const by = <span className="kd-item-note">Written by {createdBy.you ? "you" : createdBy.name}</span>;
  return (
    <Section
      title="Description"
      edit={
        <>
          {by}
          {edit}
        </>
      }
    >
      {/* What you unfolded goes with the text it was of. */}
      <FoldedText key={description.text} text={description} />
    </Section>
  );
}

function Builds({ here, now }: { here: Here; now: number }) {
  const { builds, fix, onFix } = here;
  if (builds.length === 0) return null;
  return (
    <Section title={builds.length === 1 ? "The build" : "The builds"}>
      <FailedBuilds {...{ builds, now, onFix }} fixes={fix !== null} />
    </Section>
  );
}

function Body(props: {
  item: WorkItemDetails;
  checked: Checked | null;
  now: number;
  keyed: boolean;
  onOpen: (item: OpenItem) => void;
  reply: ReactNode;
  edits: Edits | undefined;
  here: Here | undefined;
  /** What stands over the item's own text. */
  children: ReactNode;
}) {
  const { item, checked, now, onOpen, edits, here } = props;
  const { related } = item;
  const { parent, children } = "error" in related ? { parent: null, children: [] } : related;
  // What a task has to make true is written on the item it is part of.
  const wanted = !item.criteria && children.length === 0 ? parent?.criteria : null;
  const editing = edits?.editing?.what;
  const editor = (what: Part, title: string) =>
    edits?.editing?.what === what &&
    !edits.conflict && (
      <Section title={title}>
        <Editor editing={edits.editing} edits={edits} />
      </Section>
    );
  const edit = (what: Part) =>
    edits && !editing && <EditButton what={what} keyed={what === firstPart(item)} edits={edits} />;
  return (
    <>
      <div className="kd-item-column">
        {edits?.sheet}
        {edits?.conflict && <Conflict edits={edits} />}
        {props.children}
        {editor("title", "Title")}
        <Standing {...{ item, checked, now }} waits={here?.says ?? null} keyed={props.keyed} />
        {editor("description", "Description") || (
          <Description item={item} edit={canDescribe(item) && edit("description")} />
        )}
        {item.steps && (
          <Section title="How to see it">
            <div className="kd-item-read">
              <RichText text={item.steps} />
            </div>
          </Section>
        )}
        {editor("criteria", "Acceptance criteria") ||
          (item.criteria && (
            <Criteria
              title="Acceptance criteria"
              text={item.criteria}
              check={checked?.found ?? null}
              edit={edit("criteria")}
            />
          ))}
        {parent && wanted && <Criteria title="What it has to make true" text={wanted} from={`#${parent.id}`} />}
        {here && <Builds here={here} now={now} />}
        {here?.asked}
      </div>
      <div className="kd-item-column">
        {children.length > 0 && (
          <Section title={`Tasks, ${done(children)} of ${children.length} done`}>
            <Near items={children} onOpen={onOpen} />
          </Section>
        )}
        <Discussion comments={item.comments} now={now} reply={props.reply} />
      </div>
    </>
  );
}

const mac = navigator.userAgent.includes("Macintosh");

/**
 * → and ← on a long description, whose lines and Show all are marked `data-unfold`: → opens the line that has the
 * focus, else the first that is folded, and ← folds it, else the last that is open; with ⇧ all of them. Whether there
 * was one to press.
 */
function foldKey(e: KeyboardEvent, page: HTMLElement | null): boolean {
  if ((e.key !== "ArrowRight" && e.key !== "ArrowLeft") || e.repeat || !isOurs(e, page, e.shiftKey)) return false;
  // With text marked, the arrows are the browser's: ⇧ with one makes the marking longer.
  if (getSelection()?.isCollapsed === false) return false;
  const open = e.key === "ArrowLeft";
  const lines = [...(page?.querySelectorAll<HTMLElement>(`[data-unfold][aria-expanded="${open}"]`) ?? [])];
  // The line that has the focus comes before the first or the last.
  const own = e.target instanceof Element ? lines.filter((line) => line === e.target) : [];
  const one = own.length > 0 ? own : open ? lines.slice(-1) : lines.slice(0, 1);
  const pressed = e.shiftKey ? lines : one;
  for (const line of pressed) line.click();
  pressed[0]?.scrollIntoView?.({ block: "nearest" });
  return pressed.length > 0;
}

/** What of the item couldn't be read, if anything. `keyed`: ⌘R reads it again here. */
export function ReadFailed(props: {
  shown: ReturnType<typeof useItem>;
  now: number;
  keyed: boolean;
  offline?: boolean | undefined;
  id?: number;
}) {
  const { item, at, error, again } = props.shown;
  const tryAgain = (
    <Button variant="secondary" {...(props.keyed && { kbd: modKey(mac, "R") })} onClick={again}>
      Try again
    </Button>
  );
  const unopenedOffline = error !== null && !item && props.offline === true && props.id !== undefined;
  return (
    <>
      {error !== null && (
        <div className="kd-item-failed" role="alert">
          <p>
            {unopenedOffline
              ? `You haven't opened #${props.id} before, so its description and discussion aren't on disk. Replies and moves need a connection once to read it first.`
              : `${at ? `This is the item as it was read ${when(at, props.now)}. ` : ""}Couldn't read it from Azure DevOps: ${error}`}
          </p>
          {tryAgain}
        </div>
      )}
      {item?.failed && (
        <div className="kd-item-failed" role="alert">
          <p>Couldn't read who you are here, or what its state means: {item.failed}</p>
          {tryAgain}
        </div>
      )}
    </>
  );
}

/** The width of an item's facts beside its text, in pixels (DESIGN.md › Layout). */
const FACTS = { usual: 300, min: 240, max: 480 };

/** What of the item waits for you, on a page that takes the keys. */
type Here = {
  builds: readonly ExplainedBuild[];
  onFix: (build: ExplainedBuild) => void;
  /** S fixes the last build that failed, unless a session is open for the item. */
  fix: (() => void) | null;
  /** The comment that waits for your answer. */
  asked: ReactNode;
  says: string | null;
};

/** The page's first button, which S presses. */
const First = ({ item, fix }: { item: WorkItemDetails; fix: (() => void) | null | undefined }) =>
  fix ? (
    <Button variant="primary" kbd="S" onClick={fix}>
      Fix the build in a session
    </Button>
  ) : (
    <StartButton item={item} />
  );

/** The item's strips and all under its head. `main` is what scrolls, for a page that takes the focus and the keys. */
function ItemBody(
  props: {
    shown: ReturnType<typeof useItem>;
    /** The item, with its title until it is read. */
    id: OpenItem;
    items: ItemsBridge;
    now: number;
    onOpen: (item: OpenItem) => void;
    details: boolean;
    onDetails: () => void;
    main?: RefObject<HTMLDivElement | null>;
    /** Where you write to the team, on a page that takes the keys. */
    reply?: ReactNode;
    edits?: Edits | undefined;
    here?: Here;
    /** A band over it says why the last read failed. */
    said?: boolean;
    /** Whether Azure DevOps is offline. */
    offline?: boolean;
    /** The pull request you came back from. */
    linked?: number | null;
  } & Shown,
) {
  const { shown, items, details, onDetails, main, history, onHistory, here } = props;
  const { item, error } = shown;
  const { organization, id } = props.id;
  const facts = usePanelSize("devops-item", FACTS);
  const readPicture = useCallback((src: string) => items.picture(organization, src), [items, organization]);
  return (
    <>
      <ReadFailed
        shown={props.said ? { ...shown, error: null } : shown}
        now={props.now}
        keyed={main !== undefined}
        offline={props.offline}
        id={id}
      />
      <ReadPicture value={readPicture}>
        <div className="kd-item-body">
          <div className="kd-item-scroll">
            <header className="kd-item-top">
              <div>
                <h2 className="kd-item-title">{(item ?? props.id).title}</h2>
                {item && props.edits && !props.edits.editing && (
                  <EditButton what="title" keyed={firstPart(item) === "title"} edits={props.edits} />
                )}
              </div>
              {item && (
                <p className="kd-item-who">
                  {item.assigned && <Person person={item.assigned} />}
                  {item.assigned ? nameOf(item.assigned) : "Nobody has it"}
                </p>
              )}
            </header>
            <div ref={main} className="kd-item-main" {...(main && { tabIndex: -1, "data-view-focus": "" })}>
              {!item && error === null && <p className="kd-item-note">Reading #{id}…</p>}
              {item && (
                <>
                  <div className="kd-item-fold">
                    <First item={item} fix={here?.fix} />
                    <span>{item.state}</span>
                    <span>{item.assigned ? nameOf(item.assigned) : "Nobody"}</span>
                    <InDevOps item={item} />
                    <Button variant="quiet" {...(main && { kbd: "D" })} aria-expanded={details} onClick={onDetails}>
                      Details
                    </Button>
                  </div>
                  <Body
                    {...{ item, checked: shown.checked, now: props.now, keyed: main !== undefined }}
                    onOpen={props.onOpen}
                    reply={props.reply}
                    edits={props.edits}
                    here={here}
                  >
                    {history && (
                      <History
                        // A save since then belongs in it.
                        key={item.rev}
                        {...{ item, items, now: props.now, keyed: main !== undefined }}
                        person={(person) => <Person person={person} />}
                        onClose={onHistory}
                      />
                    )}
                  </Body>
                </>
              )}
            </div>
          </div>
          {item && (
            <>
              <Divider {...facts} className="kd-item-divider" what="details" dir="row" side="after" step={16} />
              <aside
                className="kd-item-rail"
                aria-label="Details"
                data-open={details}
                style={{ "--item-facts": `${facts.value}px` } as CSSProperties}
              >
                <First item={item} fix={here?.fix} />
                <Details
                  {...{ item, history, onHistory, now: props.now, keyed: main !== undefined }}
                  failed={here?.builds[0]}
                  onOpen={props.onOpen}
                  linked={props.linked ?? null}
                />
              </aside>
            </>
          )}
        </div>
      </ReadPicture>
    </>
  );
}

const InDevOps = ({ item }: { item: WorkItemDetails }) => (
  <a className="kd-button" data-variant="secondary" href={item.url} target="_blank" rel="noreferrer noopener">
    Open in Azure DevOps ↗
  </a>
);

/** An item in a head: its number and, once it is read, its type and state. Its title stands whole under the head. */
function Numbered({ item, open }: { item: WorkItemDetails | null; open: OpenItem }) {
  return (
    <span className="kd-item-mono">
      #{open.id}
      {item && ` · ${item.type} · ${item.state}`}
    </span>
  );
}

/** Why you can't write to an item, and what to do about it when something can be (board read-only). */
export function ReadOnly({ what, onSettings }: { what: "item" | "any"; onSettings: () => void }) {
  return (
    <div className="kd-item-read-only" role="status">
      <StatusRing state="idle" size={14} />
      <p>
        <b>You can read, not change.</b>{" "}
        {what === "any"
          ? "Your sign-in lacks Work Items (Read & write), so replies, moves and edits are off."
          : "Your permissions in its project don't let you comment on this item, so replies are off."}
      </p>
      {what === "any" && (
        <Button variant="secondary" onClick={onSettings}>
          See what is missing
        </Button>
      )}
    </div>
  );
}

/** The page's keys, at its foot. */
function Foot({ open, item, edits }: { open: WorkItemKey; item: WorkItemDetails | null; edits: Edits | undefined }) {
  const hasSession = sessionFor(open, useClaude().sessions) !== undefined;
  const description = item?.description ?? null;
  const folds = useMemo(() => description !== null && foldOf(description) !== null, [description]);
  const hints: KeyHint[] = [
    [["S"], hasSession ? "go to the session" : "start with Claude"],
    ...(folds
      ? ([
          [["→", "←"], "unfold, fold"],
          [["⇧→"], "unfold all"],
        ] as KeyHint[])
      : []),
    ...(!item?.readOnly ? [[["R"], "reply"] as KeyHint] : []),
    ...(item?.readOnly !== "any" ? [[["M"], "move"] as KeyHint] : []),
    ...(edits ? [[["I"], "edit the text"] as KeyHint] : []),
    [["H"], "history"],
    [["Esc"], "back"],
  ];
  return <KeysFooter className="kd-work-foot" hints={hints} />;
}

/** Reads the item again once you have signed in again, and says whether what shows is kept from before the network or the sign-in went. */
function useKept(shown: ReturnType<typeof useItem>, props: { offline: boolean; refused: boolean }) {
  const { at, error, again } = shown;
  const { refused } = props;
  const was = useRef(refused);
  useEffect(() => {
    if (was.current && !refused) again();
    was.current = refused;
  }, [refused, again]);
  if (error === null || at === undefined) return { offline: null, expired: null };
  if (props.offline) return { offline: { readAt: at, onRetry: again }, expired: null };
  return { offline: null, expired: /refused the sign-in/i.test(error) ? { at, error } : null };
}

/** What of the item waits for you: the keys that act on it, what the page shows of it, and whether you answer it there. */
function useHere(props: ForYou & { item: OpenItem; now: number; drafting: Drafting }) {
  const { item, now, drafting, builds, onFix, thread, onSetAside } = props;
  const { waits, asked, answers, notNow, drafted } = useAsked(thread, drafting.draft, onSetAside);
  const session = sessionFor(item, useClaude().sessions);
  const [last] = builds;
  const fix = last && fixable(last) && !session ? () => onFix(last) : null;
  return {
    answers,
    /** Not now, for Claude's draft to have. */
    notNow: drafted && notNow ? { notNow } : {},
    keys: {
      ...(fix && { s: fix }),
      ...(last && { o: () => window.open(logUrl(last), "_blank", "noopener") }),
      ...(notNow && { x: notNow }),
    },
    here: (reply: ReactNode): Here => ({
      ...{ builds, fix, onFix },
      says: waitsWords(builds, waits),
      asked: asked && (
        <Asked thread={asked} now={now} onNotNow={drafted ? null : notNow}>
          {answers && reply}
        </Asked>
      ),
    }),
  };
}

type ForYou = {
  /** The builds of yours that failed on it, the last to fail first. */
  builds: readonly ExplainedBuild[];
  onFix: (build: ExplainedBuild) => void;
  /** Its discussion, when you have a part in it. */
  thread: Thread | null;
  /** Not now to the comment that waits. */
  onSetAside: (thread: Thread) => void;
};

/** One work item (board item): what it says and where it stands, with its facts beside it. Only the sheets of its reply, its move and its edits write. */
export function WorkItemPage(
  props: ForYou & {
    item: OpenItem;
    /** The pull request you came back from: its link gets the focus. */
    linked?: number | null;
    /** Where Esc goes, as its button says. */
    from: string;
    items: ItemsBridge;
    now: number;
    onBack: () => void;
    onOpen: (item: OpenItem) => void;
    drafting: Drafting;
    editing: Editing | undefined;
    onEditing: Edits["onEditing"];
    onSettings: () => void;
    outbox: ReturnType<typeof useOutbox>;
    /** Whether the last read of your work found no network. */
    offline: boolean;
    /** Whether that read was refused, as the sign-in had run out. */
    refused: boolean;
  },
) {
  const { items, now, onBack, onOpen, outbox } = props;
  const shown = useItem(props.item, items);
  const { item, again, checked } = shown;
  // Open where they fold, when the link you come back to is in them.
  const [details, setDetails] = useState(typeof props.linked === "number");
  const [history, setHistory] = useState(false);
  const onHistory = () => setHistory((shown) => !shown);
  const start = useStart();
  const itemWaiting = outbox.waiting.filter((w) => threadKey(w) === threadKey(props.item));
  const mine = itemWaiting.length;
  const waited = useRef(mine);
  // One that went out has changed the item.
  useEffect(() => {
    if (mine < waited.current) again();
    waited.current = mine;
  }, [mine, again]);
  const { offline, expired } = useKept(shown, props);
  const { keys: hereKeys, here, answers, notNow } = useHere(props);
  const root = useRef<HTMLElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const move = useRef<HTMLButtonElement>(null);
  const toMove = useCallback(() => move.current?.focus(), []);
  const { onLate } = props.drafting;
  const moving = useChangeSheet({ items, onChanged: again, onLate, onClosed: toMove });
  const { editing, onEditing } = props;
  const editable = useEdits({ editing, onEditing, item, items, onChanged: again, onLate });
  // One you began stays when it turns out that you may only read.
  const edits = item?.readOnly !== "any" || editing ? editable : undefined;
  const writing = (edits ? edits.editing : editing) !== undefined;
  // The field you wrote in goes with the edit, and takes the focus with it.
  useEffect(() => {
    if (!writing) main.current?.focus();
  }, [writing]);
  // On the window: a button that goes away once pressed, such as Try again, leaves the focus nowhere. Before the paint,
  // so that a key answers as soon as its button shows.
  useLayoutEffect(() => {
    const keys = {
      ...(edits?.conflict && { Enter: () => onEditing(() => undefined) }),
      Escape: onBack,
      c: () => checked?.ask?.(),
      d: () => setDetails((shown) => !shown),
      h: onHistory,
      s: () => start(props.item),
      ...hereKeys,
      m: () => move.current?.click(),
      w: () => outbox.waiting.length > 0 && outbox.list(),
      i: () => {
        edits?.at.current?.focus();
        edits?.at.current?.click();
      },
    };
    const handlesEnter = (e: KeyboardEvent) =>
      e.key === "Enter" && e.target instanceof Element && e.target.closest("a, button") !== null;
    const reloads = (e: KeyboardEvent) => windowKey(e, mac) === "r" && !e.defaultPrevented && !sheetOpen(root.current);
    const onKey = (e: KeyboardEvent) => {
      // On a button or a link ↵ is its own.
      if (handlesEnter(e)) return;
      if (foldKey(e, root.current)) return e.preventDefault();
      if (reloads(e)) again();
      else if (!e.repeat && isOurs(e, root.current) && Object.hasOwn(keys, e.key)) keys[e.key as keyof typeof keys]?.();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const reply = item && (
    <Reply
      {...props.drafting}
      {...{ item, root, items }}
      id={item.id}
      comments={"error" in item.comments ? [] : item.comments}
      {...notNow}
      onChanged={again}
      onLeave={() => main.current?.focus()}
    />
  );
  return (
    // A click beside its text would else give the focus to the window's main region, where the page's keys don't act.
    <section ref={root} className="kd-item" aria-label={`#${props.item.id}`} tabIndex={-1}>
      <header className="kd-item-head">
        <Button variant="quiet" kbd="Esc" onClick={onBack}>
          {props.from}
        </Button>
        <Numbered item={item} open={props.item} />
        {item && (
          <MoveMenu
            items={items}
            button={move}
            disabled={item.readOnly === "any"}
            load={async () => item}
            onPick={moving.ask}
            onClosed={toMove}
          >
            <span>{item.state}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </MoveMenu>
        )}
        {item && <InDevOps item={item} />}
      </header>
      {moving.sheet}
      {outbox.sheet}
      <OutboxBand
        {...{ now, waiting: itemWaiting, onList: outbox.list }}
        offline={offline ?? undefined}
        signInRefused={props.refused || expired !== null}
      />
      {expired && (
        <WorkBand
          work={{ ...expired, failures: [], signInRefused: true, offline: false, next: null }}
          now={now}
          onRetry={again}
          onSignIn={props.onSettings}
        />
      )}
      {item?.readOnly && <ReadOnly what={item.readOnly} onSettings={props.onSettings} />}
      <Findable>
        {" "}
        <ItemBody
          {...{ shown, items, now, onOpen, details, main, edits, history, onHistory }}
          id={props.item}
          said={(offline ?? expired) !== null}
          offline={props.offline}
          linked={props.linked ?? null}
          onDetails={() => setDetails(!details)}
          reply={!answers && reply}
          here={here(reply)}
        />
      </Findable>
      <Foot {...{ item, edits }} open={props.item} />
    </section>
  );
}

/** How long a row must stay picked before its item is read, so moving through the list doesn't read every one. */
export const SETTLE_MS = 250;

/** The list's picked item beside it in a wide window (board my-work at 3440px). The keys stay the list's. */
export function WorkItemBeside(props: {
  item: OpenItem;
  items: ItemsBridge;
  now: number;
  /** When the list was read, so the item is as new as its row. */
  listRead: string;
  /** A click anywhere in it gives the focus back to the list. */
  onRest: () => void;
  /** The item takes the list's place. */
  onFull: () => void;
  /** The pull request you came back from: its link gets the focus. */
  linked: number | null;
  onOpen: (item: OpenItem) => void;
}) {
  const { items, now, onOpen } = props;
  const shown = useItem(props.item, items, SETTLE_MS, props.listRead);
  const [details, setDetails] = useState(false);
  const [history, setHistory] = useState(false);
  const onHistory = () => setHistory((shown) => !shown);
  const onMouseDown = useRestFocus(props.onRest);
  return (
    <section className="kd-item" aria-label={`#${props.item.id}`} tabIndex={-1} onMouseDown={onMouseDown}>
      <header className="kd-item-head">
        <Numbered item={shown.item} open={props.item} />
        <Button variant="quiet" kbd="↵" onClick={props.onFull}>
          Open
        </Button>
      </header>
      <ItemBody
        {...{ shown, items, now, onOpen, details, history, onHistory }}
        id={props.item}
        linked={props.linked}
        onDetails={() => setDetails(!details)}
      />
    </section>
  );
}
