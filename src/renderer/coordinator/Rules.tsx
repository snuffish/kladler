// A coordinator's Rules (plan CO7, board CO-rules): what it may decide without you and what it never may. The words and
// the standing rules come from main, which holds the coordinator to them; only this page adds and removes a rule.

import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { foldersOf } from "../../shared/folders.js";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import { type Limits, shareNow } from "../../shared/limits.js";
import type { Rules, StandingRule, WordOfYours } from "../../shared/rules.js";
import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../answer-key.js";
import { useOwnModel } from "../chat/Proposal.js";
import { clock, clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { MODELS, MODES } from "../home/choices.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { menuLabel } from "../session-menu/SessionMenu.js";
import { Badge } from "../surface/Badge.js";
import { RowWords } from "../surface/primitives.js";
import { Empty, Problem } from "../surface/States.js";
import { shortPath } from "../window/sessions.js";
import { Card } from "./Card.js";
import { PerFolder } from "./PerFolder.js";
import type { RuleDraft, RuleDrafts, RuleSource } from "./rule-drafts.js";
import "./rules.css";

/** The coordinator has no tool for any of these, and its sessions ask before they send (decision 0090). */
const ALWAYS_YOURS = [
  "Every approval and question card",
  "Trust for a folder, and a session's permission mode",
  "Push, merge, and anything sent to Azure DevOps or GitHub",
];

/** `used once`, `used 3 times`; `never` for none. */
function usedWords(count: number, never: string): string {
  if (count === 0) return never;
  return count === 1 ? "used once" : `used ${count} times`;
}

/** What it may decide, now and after each change, or why that can't be read; null for neither yet. */
function useRules(source: MoonVaneBridge["rules"], id: string) {
  const [rules, setRules] = useState<Rules | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => source.on(id, setRules, (err) => setUnread(errorText(err))), [source, id]);
  return { rules, unread };
}

function Row(props: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="kd-surf-row">
      <div className="kd-surf-row-main">
        <RowWords title={props.title} subtitle={props.subtitle} />
      </div>
      {props.children && <span className="kd-surf-row-beside">{props.children}</span>}
    </div>
  );
}

function Words({ words, now }: { words: readonly WordOfYours[]; now: number }) {
  return (
    <Card title="Your words for this work" note="end when it is done">
      {words.length === 0 && (
        <Empty icon="message-square">None yet. A word you give in the conversation shows up here.</Empty>
      )}
      {words.map(({ id, quote, saidAt, used, takenBack, answer }) => (
        <Row
          key={id}
          title={`“${quote}”`}
          subtitle={`from your ${answer ? "answer" : "message"} at ${clockTime(saidAt, now)}`}
        >
          {takenBack ? <Badge tone="warn">taken back</Badge> : <Badge>{usedWords(used, "not used yet")}</Badge>}
        </Row>
      ))}
    </Card>
  );
}

/** Saves a rule once at a time, and says why it couldn't be. `then` runs once it is there. */
function useSaving(onAdd: (text: string) => Promise<void>, then: () => void, field: RefObject<HTMLElement | null>) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = (text: string) => {
    if (saving) return;
    setSaving(true);
    onAdd(text)
      .then(then, (err: unknown) => {
        setProblem(errorText(err));
        field.current?.focus();
      })
      .finally(() => setSaving(false));
  };
  return { saving, problem, clear: () => setProblem(null), save };
}

const PLACEHOLDER = "What it may do without asking, in one line";

/** The row in which you type a rule. */
function NewRule(props: {
  field: RefObject<HTMLInputElement | null>;
  draft: string;
  onDraft: (text: string) => void;
  onAdd: (text: string) => Promise<void>;
  onEnd: (how: "discarded" | "saved") => void;
}) {
  const { field, draft, onDraft, onAdd, onEnd } = props;
  const { saving, problem, clear, save } = useSaving(onAdd, () => onEnd("saved"), field);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(draft);
  };
  return (
    <form className="kd-surf-row" onSubmit={submit}>
      <div className="kd-surf-row-main kd-surf-field">
        <input
          ref={field}
          type="text"
          className="kd-surf-input"
          aria-label="New standing rule"
          aria-invalid={problem !== null}
          placeholder={PLACEHOLDER}
          readOnly={saving}
          value={draft}
          onChange={(e) => {
            clear();
            onDraft(e.target.value);
          }}
        />
      </div>
      <span className="kd-surf-row-beside">
        <Button variant="quiet" onClick={() => onEnd("discarded")}>
          Discard
        </Button>
        <Button variant="primary" type="submit" kbd="↵">
          Save rule
        </Button>
      </span>
      {problem && (
        <p className="kd-sheet-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

/**
 * The draft of a rule from a session's question. It reads as the rule it will be, and its text is a field: ↵ goes on
 * to Save rule and saves nothing, held down either, since what stands there may be a suggestion you haven't read.
 */
function DraftRule(props: {
  draft: RuleDraft & { from: RuleSource };
  /** Rules opened at this one. */
  opened: boolean;
  now: number;
  onWrite: (text: string) => void;
  onAdd: (text: string) => Promise<void>;
  onEnd: (how: "discarded" | "saved") => void;
}) {
  const { draft, opened, now, onWrite, onAdd, onEnd } = props;
  const row = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { saving, problem, clear, save } = useSaving(onAdd, () => onEnd("saved"), field);
  const at = useRef({ opened, empty: draft.text === "" });
  useLayoutEffect(() => {
    // Only as the page opens. One nothing was suggested for starts in its field.
    if (!at.current.opened) return;
    (at.current.empty ? field : row).current?.focus();
    row.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(draft.text);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!e.repeat) button.current?.focus();
  };
  const from = `from ${draft.from.name}'s question at ${clockTime(draft.from.at, now)}`;
  return (
    <form ref={row} className="kd-surf-row" aria-label={`Draft rule ${from}`} tabIndex={-1} onSubmit={submit}>
      <div className="kd-surf-row-main">
        <span className="kd-surf-row-body">
          <textarea
            ref={field}
            className="kd-rule-draft"
            rows={1}
            aria-label="Draft of a standing rule"
            aria-invalid={problem !== null}
            placeholder={PLACEHOLDER}
            readOnly={saving}
            value={draft.text}
            onChange={(e) => {
              clear();
              onWrite(e.target.value);
            }}
            onKeyDown={onKey}
          />
          <span className="kd-surf-row-sub">draft, {from}</span>
        </span>
      </div>
      <span className="kd-surf-row-beside">
        <Button variant="quiet" onClick={() => onEnd("discarded")}>
          Discard
        </Button>
        <Button ref={button} variant="primary" type="submit" onKeyDown={(e) => e.repeat && e.preventDefault()}>
          Save rule
        </Button>
      </span>
      {problem && (
        <p className="kd-sheet-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}

const isFromQuestion = (d: RuleDraft): d is RuleDraft & { from: RuleSource } => d.from !== null;

function Standing(props: {
  rules: readonly StandingRule[];
  /** The coordinator's folder in the repository they are for, and what that is called. */
  folder: string;
  name: string;
  /** `A` adds one here. */
  keys: boolean;
  now: number;
  /** The coordinator's session, whose `drafts` these are. */
  id: string;
  drafts: RuleDrafts;
  /** The key of the draft Rules opened at. */
  at: string | undefined;
  onAdd: (text: string) => Promise<void>;
  onRemove: (rule: string) => Promise<void>;
}) {
  const { rules, folder, name, keys, now, id: coordinator, drafts, at, onAdd, onRemove } = props;
  const all = useSyncExternalStore(drafts.subscribe, () => drafts.of(coordinator)).drafts;
  const kept = all.filter((d) => d.folder === folder);
  const yours = kept.find((d) => d.from === null);
  const field = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const [unremoved, setUnremoved] = useState<string | null>(null);
  const open = useCallback(() => {
    flushSync(() => drafts.begin(coordinator, folder, null, ""));
    field.current?.focus();
  }, [coordinator, folder, drafts]);
  useSingleKey(keys, "a", open);
  const end = (key: string, how: "discarded" | "saved") => {
    drafts.end(coordinator, key, how);
    add.current?.focus();
  };
  const remove = ({ id, text }: StandingRule) => {
    setUnremoved(null);
    // The button goes with its row. Another row's Remove would take a held ↵.
    add.current?.focus();
    onRemove(id).catch((err: unknown) => setUnremoved(`“${text}” is still there: ${errorText(err)}`));
  };
  const today = (at: number) => clock(at, now).day === "";
  return (
    <>
      <Card title={`Standing rules for ${name}`} note="stay until you remove them">
        {rules.length === 0 && kept.length === 0 && (
          <Empty icon="list">None yet. A rule you add here also holds for the work you give it later.</Empty>
        )}
        {rules.map((rule) => (
          <Row key={rule.id} title={rule.text}>
            <Badge>{usedWords(rule.usedAt.filter(today).length, "not used today")}</Badge>
            <Button variant="quiet" aria-label={`Remove “${rule.text}”`} onClick={() => remove(rule)}>
              Remove
            </Button>
          </Row>
        ))}
        {kept.filter(isFromQuestion).map((draft) => (
          <DraftRule
            key={draft.key}
            {...{ draft, now, onAdd }}
            opened={draft.key === at}
            onWrite={(text) => drafts.write(coordinator, draft.key, text)}
            onEnd={(how) => end(draft.key, how)}
          />
        ))}
        {yours && (
          <NewRule
            {...{ field, onAdd }}
            draft={yours.text}
            onDraft={(text) => drafts.write(coordinator, yours.key, text)}
            onEnd={(how) => end(yours.key, how)}
          />
        )}
      </Card>
      {unremoved && <Problem title="Couldn't remove a rule.">{unremoved}</Problem>}
      <div>
        <Button ref={add} variant="secondary" {...(keys ? { kbd: "A" } : {})} onClick={open}>
          Add a rule
        </Button>
      </div>
    </>
  );
}

/** What it runs on and where, and how its sessions start. */
function Itself({ coordinator }: { coordinator: SessionSnapshot }) {
  const { info, settings, usage } = coordinator;
  const { mode = null, model = null } = info.coordinator ?? {};
  const own = useOwnModel(model === null);
  const startsOn =
    model === null ? (own ?? "your default model") : (MODELS.find((m) => m.value === model)?.label ?? model);
  return (
    <Card title="Coordinator">
      {settings && (
        <Row title="Model">
          <Badge>{menuLabel(settings, usage.model, null)}</Badge>
        </Row>
      )}
      <Row title="Folders">
        {foldersOf(info).map((folder) => (
          <Badge key={folder}>{shortPath(folder)}</Badge>
        ))}
      </Row>
      <Row title="Its sessions start in">
        <Badge>
          {MODES.find((m) => m.value === mode)?.label ?? "Default mode"} · {startsOn}
        </Badge>
      </Row>
      <Row title="Its tools" subtitle="sessions and notes · no files, no shell" />
    </Card>
  );
}

/** What MoonVane holds its sessions to. Settings changes it, so there is nothing to press here. */
function Held({ limits }: { limits: Limits }) {
  const raised = shareNow(limits) !== limits.share;
  return (
    <Card title="Limits" note="held by MoonVane, not by the coordinator">
      <Row title="Sessions at a time">
        <Badge>{limits.sessions}</Badge>
      </Row>
      <Row title="Turns per session">
        <Badge>{limits.turns}</Badge>
      </Row>
      <Row title="Dollars per day">
        <Badge>${limits.dollars}</Badge>
      </Row>
      <Row title="No new sessions past this share of the 5-hour window">
        <Badge>
          {shareNow(limits)}%{raised && " today"}
        </Badge>
      </Row>
    </Card>
  );
}

export function RulesPage(props: {
  /** The coordinator's session. */
  coordinator: SessionSnapshot;
  source: MoonVaneBridge["rules"];
  /** The rules you began to write. */
  drafts: RuleDrafts;
  /** The key of the one the page opened at; undefined for none. */
  at: string | undefined;
  /** Null until main says. */
  limits: Limits | null;
  now: number;
}) {
  const { coordinator, source, drafts, at, limits, now } = props;
  const { id } = coordinator.info;
  const { rules, unread } = useRules(source, id);
  if (!rules && unread === null) return null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a tab's page takes focus, so the keys scroll it.
    <div className="kd-coordinator-page" role="tabpanel" aria-label="Rules" tabIndex={0} data-view-focus>
      <div className="kd-surf">
        <header>
          <h2 className="kd-surf-title">Rules</h2>
          <p className="kd-surf-meta">What it may decide without you, and what it never may</p>
        </header>
        {unread !== null && <Problem title="Couldn't read your words and rules.">{unread}</Problem>}
        {rules && (
          <>
            <Words words={rules.words} now={now} />
            <PerFolder folders={foldersOf(coordinator.info)}>
              {({ folder, ...place }) => (
                <Standing
                  rules={rules.standing.filter((rule) => rule.folder === folder)}
                  {...{ folder, ...place, now, id, drafts, at }}
                  onAdd={(text) => source.add(id, folder, text)}
                  onRemove={(rule) => source.remove(id, folder, rule)}
                />
              )}
            </PerFolder>
          </>
        )}
        <Card title="Always yours" note="no rule can change these">
          {ALWAYS_YOURS.map((what) => (
            <Row key={what} title={what} />
          ))}
        </Card>
        {limits && <Held limits={limits} />}
        <Itself coordinator={coordinator} />
      </div>
    </div>
  );
}
