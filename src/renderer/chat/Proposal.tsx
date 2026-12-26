// The sessions a coordinator proposes: the list under its words, and the card that waits for Start (board CO-proposes).

import type { ProposalCard, StartAnswer } from "@moonvane/core/protocol";
import { Fragment, type KeyboardEvent as ReactKeyboardEvent, type Ref, useEffect, useRef, useState } from "react";
import { startWords } from "../../shared/cards.js";
import { shortName } from "../../shared/session-name.js";
import { Button } from "../../ui/components/Button.js";
import { type Band, Card } from "../../ui/components/Card.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { useAnswerKey, useSingleKey } from "../answer-key.js";
import { bridge } from "../bridge.js";
import { clockTime } from "../clock.js";
import { MODELS, MODES } from "../home/choices.js";
import { isMac, modKey, windowKey } from "../keys.js";
import { shortPath } from "../window/sessions.js";
import { useBriefs } from "./briefs.js";

/** The folders its sessions go to, each once. */
const foldersIn = ({ sessions }: ProposalCard) => [...new Set(sessions.map((s) => s.folder))];

/** The proposed sessions, each with its brief as you left it, and where it works. */
export function ProposedSessions({ card }: { card: ProposalCard }) {
  const [briefs] = useBriefs(card);
  const folders = foldersIn(card);
  return (
    <ul className="kd-lines" aria-label="Proposed sessions">
      {card.sessions.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the card's order is fixed, and two may ask for one branch.
        <li key={i}>
          <StatusRing state="idle" size={14} />
          <div>
            <p className="kd-lines-text">
              <strong>{s.name}</strong> {briefs[i]}
            </p>
            <p className="kd-lines-meta">
              owns {s.owns} · branch {s.branch}
              {folders.length > 1 && ` · in ${shortPath(s.folder)}`}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Your own model in words, asked for while `ask`; null until known, and in the menu-bar panel, which can't ask. */
export function useOwnModel(ask: boolean): string | null {
  const [words, setWords] = useState<string | null>(null);
  useEffect(() => {
    if (!ask || typeof bridge()?.claudeDefaultModel !== "function") return;
    // Main logs why when Claude Code can't say; the card then says "your default model".
    bridge()
      .claudeDefaultModel()
      .then(setWords, () => setWords(null));
  }, [ask]);
  return words;
}

/** What becomes of their work, by what you said of it. */
function commitWords({ sessions }: ProposalCard): string {
  const left = sessions.filter((s) => s.uncommitted).map((s) => shortName(s.name));
  const each = sessions.length === 1 ? "It" : "Each";
  if (left.length === sessions.length) return `${each} leaves its work uncommitted, as you said.`;
  const but = left.length === 0 ? "" : `, but not ${new Intl.ListFormat("en-GB").format(left)}, as you said`;
  return `${each} commits its work on its own branch${but}. Nothing is pushed.`;
}

/** What the sessions get and run with, as you picked it for the coordinator last. */
function Terms({ card }: { card: ProposalCard }) {
  const own = useOwnModel(card.model === null);
  const mode = MODES.find((m) => m.value === card.mode)?.label ?? "Default";
  const model = card.model === null ? own : (MODELS.find((m) => m.value === card.model)?.label ?? card.model);
  const held = [
    ...(card.spentToday === undefined ? [] : [`the day ends, as $${card.spentToday} is spent today`]),
    ...(card.waitsUntil === undefined ? [] : [`the 5-hour window resets at ${clockTime(card.waitsUntil, Date.now())}`]),
  ];
  return (
    <p className="kd-card-note kd-proposal-terms">
      {card.sessions.length === 1 ? "It gets" : "Each gets"} its own worktree of{" "}
      {foldersIn(card).map((folder, i) => (
        <Fragment key={folder}>
          {i > 0 && " or "}
          <code className="kd-card-rule">{shortPath(folder)}</code>
        </Fragment>
      ))}
      , in {mode} mode on {model ?? "your default model"}, as you picked. {commitWords(card)}
      {card.atATime !== undefined &&
        ` ${card.atATime === 1 ? "One session runs" : `${card.atATime} sessions run`} at a time. One without a free place waits in a queue.`}
      {held.length > 0 &&
        ` No new session starts until ${held.join(", and ")}, so ${card.sessions.length === 1 ? "it waits" : "they wait"} in a queue.`}
    </p>
  );
}

/** Each brief in a text box; `onDone` is Esc's, and `onStart` ⌘↵'s, which starts from a box too. */
function Briefs(props: {
  card: ProposalCard;
  mac: boolean;
  /** They are on their way, so they stay as they are. */
  going: boolean;
  onStart: () => void;
  onDone: () => void;
}) {
  const { card, mac, going } = props;
  const [briefs, setBrief] = useBriefs(card);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const starts = windowKey(e.nativeEvent, mac) === "enter";
    if (!starts && e.key !== "Escape") return;
    e.preventDefault();
    // Esc would go on to stop the turn, and the card with it.
    e.stopPropagation();
    if (starts && !e.repeat) props.onStart();
    else if (!starts) props.onDone();
  };
  return card.sessions.map((s, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: as in the list above.
    <label key={i} className="kd-brief">
      {s.name}
      <textarea
        // biome-ignore lint/a11y/noAutofocus: you just pressed Edit a brief to write in it.
        autoFocus={i === 0}
        readOnly={going}
        value={briefs[i] ?? ""}
        onChange={(e) => setBrief(i, e.target.value)}
        onKeyDown={onKeyDown}
      />
    </label>
  ));
}

/** Esc from anywhere in the window while `on`, before the message box takes it to stop the turn. */
function useDoneKey(on: boolean, onDone: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || layerOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      onDone();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on, onDone]);
}

/** Edit a brief at the left and Start last, with Needs you's own between them. */
function Answers(props: {
  card: ProposalCard;
  keys: boolean;
  mac: boolean;
  editing: boolean;
  going: boolean;
  ready: boolean;
  edit: Ref<HTMLButtonElement>;
  onEdit: () => void;
  onStart: () => void;
  onSkip: (() => void) | undefined;
  onOpen: (() => void) | undefined;
}) {
  const { card, keys, mac, editing, going, ready, edit, onSkip, onOpen } = props;
  return (
    <footer className="kd-card-actions kd-proposal-actions">
      <Button
        ref={edit}
        variant="quiet"
        {...(keys ? { kbd: editing ? "Esc" : "E" } : {})}
        disabled={going && !editing}
        onClick={props.onEdit}
      >
        {editing ? "Done editing" : "Edit a brief"}
      </Button>
      {onOpen && (
        <Button variant="quiet" kbd="↵" onClick={onOpen}>
          Open
        </Button>
      )}
      {onSkip && (
        <Button variant="secondary" kbd="S" onClick={onSkip}>
          Skip
        </Button>
      )}
      <Button variant="primary" {...(keys ? { kbd: modKey(mac, "↵") } : {})} disabled={!ready} onClick={props.onStart}>
        {startWords(card)}
      </Button>
    </footer>
  );
}

/**
 * A coordinator's proposal: Start starts what the card shows, edited briefs and all. It has no Deny: stopping the
 * coordinator's turn says no. The chat lists the sessions in the turn above its band; anywhere else the card does.
 */
export function Proposal(props: {
  card: ProposalCard;
  onStart: (answer: StartAnswer) => void;
  /** E and ⌘↵ from anywhere in the window. */
  keys: boolean;
  /** Started from Needs you, which still holds it so you can undo it: what would start doesn't change here. */
  held: boolean;
  /** Needs you's Skip and Open, in the answers' row. */
  onSkip?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  band?: Band | undefined;
  mac?: boolean | undefined;
}) {
  const { card, keys, held, onSkip, onOpen, band, mac = isMac() } = props;
  const [briefs] = useBriefs(card);
  const [editing, setEditing] = useState(false);
  const edit = useRef<HTMLButtonElement>(null);
  const going = card.starting === true || held;
  const ready = !going && briefs.every((b) => b.trim() !== "");
  const start = () => {
    if (ready) props.onStart({ start: [...briefs] });
  };
  const done = () => {
    setEditing(false);
    edit.current?.focus();
  };
  useAnswerKey(keys && ready, mac, start);
  useSingleKey(keys && !going && !editing, "e", () => setEditing(true));
  useDoneKey(keys && editing, done);
  return (
    <Card label={`${startWords(card)}?`} ring="waiting" band={band && { ...band, who: "The coordinator" }}>
      {card.problem && (
        <p className="kd-card-note kd-trust-error" role="alert">
          Nothing started. {card.problem}
        </p>
      )}
      {!band && !editing && <ProposedSessions card={card} />}
      {editing && <Briefs card={card} mac={mac} going={going} onStart={start} onDone={done} />}
      {held ? (
        <p className="kd-card-note">You started this from Needs you, where you can still undo it.</p>
      ) : (
        <Terms card={card} />
      )}
      <Answers
        {...{ card, keys, mac, editing, going, ready, edit, onSkip, onOpen }}
        onEdit={editing ? done : () => setEditing(true)}
        onStart={start}
      />
    </Card>
  );
}
