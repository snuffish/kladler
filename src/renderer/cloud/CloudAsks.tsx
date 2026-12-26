// What a cloud session's view asks before Bring home (boards CL-home-working, CL-home-asks and CL-home-apart) and before
// its row goes (board CL-remove).

import { type ReactNode, useEffect, useRef } from "react";
import type { HomeAnswer, HomeAsk } from "../../main/cloud/cloud-home.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { Apart } from "../../main/coordinator/worktrees.js";
import { cloudEnded } from "../../shared/cards.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { Button } from "../../ui/components/Button.js";
import { type AskActs, useAskKeys } from "../chat/ask-keys.js";
import { typing } from "../keys.js";
import "../session/archive-ask.css";
import { hasBoth, movedOn } from "./since-words.js";

type Words = [strong: string, says: string];

/** What each side has, then what else there is to know, since it asks once. */
function apartWords(session: CloudRow, said: HomeAsk["said"], apart: NonNullable<HomeAsk["apart"]>): Words {
  const host = cloudHost(session.repository);
  // Not brought home before, it is a branch of yours by that name.
  const side = session.home ? "worktree" : "branch";
  const has = hasBoth(session, `The ${side}`, apart);
  const also =
    said === "asks"
      ? " The session here gets Claude’s question, and it leaves Needs you."
      : said === null && !cloudEnded(session)
        ? " Claude may still be at work in the cloud, so stop it on claude.ai first."
        : "";
  return [`Your ${side} and ${host} have both moved on.`, `${has} Both are kept.${also}`];
}

function wordsOf(session: CloudRow, { said, apart }: HomeAsk): Words {
  if (apart) return apartWords(session, said, apart);
  if (said === "asks")
    return [
      "Answer it on this computer?",
      "The session here gets the question, and it leaves Needs you. The one in the cloud goes on waiting.",
    ];
  return [
    "Claude may still be at work in the cloud.",
    "Two sessions on one branch get in each other’s way, so stop it on claude.ai first.",
  ];
}

/** The notice under the view's buttons. `acts` are its keys, while `keys` says they are the window's. */
function Notice({
  name,
  words: [strong, says],
  keys,
  acts,
  listed,
  children,
}: {
  name: string;
  words: Words;
  keys: boolean;
  acts: AskActs;
  listed: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  // On no button: a held ↵ would press it.
  useEffect(() => {
    const before = document.activeElement;
    if (typing(before)) return;
    box.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  // The lists of what the branch holds come over it once they are read, and push it down.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `listed` is when, not what.
  useEffect(() => {
    // Not returned: it gives a promise, which React would call as the cleanup.
    box.current?.scrollIntoView({ block: "nearest" });
  }, [listed]);
  useAskKeys(keys, acts);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws a border and a legend of its own.
    <div className="kd-archive-ask" role="group" aria-label={name} tabIndex={-1} ref={box}>
      <p role="status">
        <strong>{strong}</strong> {says}
      </p>
      <div className="kd-archive-ask-actions">{children}</div>
    </div>
  );
}

export function HomeAsks(props: {
  session: CloudRow;
  asks: HomeAsk;
  /** Whether its keys are the window's now. */
  keys: boolean;
  /** Whether the lists over it are read. */
  listed: boolean;
  onAnswer: (answer: HomeAnswer) => void;
  onNotNow: () => void;
  /** Opens claude.ai, and leaves the question: once stopped there, the session can come home. */
  onOpen: () => void;
}) {
  const { asks, onAnswer, onNotNow, onOpen } = props;
  const go = () => onAnswer(asks.apart ? "merge" : "go");
  const asItIs = () => onAnswer("as-is");
  const acts = { Enter: go, Escape: onNotNow, ...(asks.apart ? { i: asItIs } : { o: onOpen }) };
  return (
    <Notice name="Bring home" words={wordsOf(props.session, asks)} keys={props.keys} acts={acts} listed={props.listed}>
      <Button variant="primary" kbd="↵" onClick={go}>
        {asks.apart ? "Bring home and merge" : asks.said === "asks" ? "Bring home" : "Bring home anyway"}
      </Button>
      {asks.apart ? (
        <Button variant="secondary" kbd="I" onClick={asItIs}>
          Bring home as it is
        </Button>
      ) : (
        <Button variant="secondary" kbd="O" onClick={onOpen}>
          Open on claude.ai
        </Button>
      )}
      <Button variant="quiet" kbd="Esc" onClick={onNotNow}>
        Not now
      </Button>
    </Notice>
  );
}

/** Get N commits, where the worktree and the repository both have what the other lacks. */
export function GetAsks(props: {
  session: CloudRow;
  /** The button that asks: "Get 2 commits". */
  name: string;
  apart: Apart;
  keys: boolean;
  listed: boolean;
  /** They are being merged. */
  busy: boolean;
  onMerge: () => void;
  onNotNow: () => void;
}) {
  const { session, name, apart, keys, listed, busy, onMerge, onNotNow } = props;
  const words: Words = [
    `Your worktree and ${cloudHost(session.repository)} have both moved on.`,
    movedOn(session, "The worktree", apart),
  ];
  return (
    <Notice {...{ name, words, keys, listed }} acts={busy ? {} : { Enter: onMerge, Escape: onNotNow }}>
      <Button variant="primary" kbd="↵" disabled={busy} onClick={onMerge}>
        Merge them
      </Button>
      <Button variant="quiet" kbd="Esc" onClick={onNotNow}>
        Not now
      </Button>
    </Notice>
  );
}

export function RemoveAsks(props: {
  session: CloudRow;
  keys: boolean;
  listed: boolean;
  onRemove: () => void;
  onKeep: () => void;
}) {
  const { session, onRemove, onKeep } = props;
  const goesOn = session.pushed
    ? `It goes on at claude.ai, and its branch stays on ${cloudHost(session.repository)}.`
    : "If you sent the task, it goes on at claude.ai.";
  const words: Words = ["Stop following this session?", `${goesOn} MoonVane can’t follow it again.`];
  return (
    <Notice
      name="Remove the row"
      words={words}
      keys={props.keys}
      acts={{ Enter: onRemove, Escape: onKeep }}
      listed={props.listed}
    >
      <Button variant="primary" kbd="↵" onClick={onRemove}>
        Remove the row
      </Button>
      <Button variant="quiet" kbd="Esc" onClick={onKeep}>
        Keep it
      </Button>
    </Notice>
  );
}
