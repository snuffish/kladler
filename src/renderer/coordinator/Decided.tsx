// What a coordinator decided without you, under the turn that did it (plan CO6, boards CO-decided and CO-taken-back):
// what it told which session, your word for it, and Take back, which only you can press.

import type { UIMessage } from "@tanstack/ai";
import { type Ref, useEffect, useRef } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { AtWork, Decided as Decision, ItsTurn, Since, TakenBack } from "../../shared/decided.js";
import { shortName } from "../../shared/session-name.js";
import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../answer-key.js";
import { useAskKeys } from "../chat/ask-keys.js";
import { answerLine, wordLine } from "../chat/said.js";
import { decisionsIn } from "../chat/turn-steps.js";
import { useWaited } from "../chat/WaitingBand.js";
import { clockTime } from "../clock.js";
import { typing } from "../keys.js";
import { counted, nameOf } from "../window/sessions.js";
import "./decided.css";

type Taken = Decision & { back: TakenBack };

/** The decision you want to take back, and what its session does with it. */
export type Asked = AtWork & { decision: string };

/** What the session did since it got the message, and what to do about it; "" until it is counted. */
function sinceWords(since: Since | null | undefined): string {
  if (since === undefined) return "";
  if (since === null) return "What it did since it got it couldn't be counted, so look in Review.";
  const { turns, commits, subject, files } = since;
  const newest = subject === null ? "" : `, ${commits > 1 ? "the last " : ""}“${subject}”`;
  const did = `${counted(turns, "turn")} and ${commits === 0 ? "no commits" : counted(commits, "commit")}${newest}`;
  const open = files === 0 ? "" : ` ${counted(files, "file")} ${files === 1 ? "isn't" : "aren't"} committed.`;
  let undo = "Revert what you don't want in Review.";
  if (commits + files === 0) undo = "There is nothing to revert.";
  else if (commits === 1 && files === 0) undo = "Revert it in Review if you don't want it.";
  return `Since it got it: ${did}.${open} ${undo}`;
}

/** What `session` was told, or why it wasn't. */
function toldWords({ told, stopped }: TakenBack, session: SessionInfo | undefined): string {
  const it = session ? shortName(nameOf(session)) : "The session";
  if (told === "never") return `${it} never got the message, so it was told nothing, and there is nothing to revert.`;
  if (told === "told" && stopped)
    return `${it} was stopped in the middle of its turn, and told the message no longer stands and to wait for you.`;
  if (told === "told") return `${it} was told the message no longer stands and to wait for you.`;
  if (!session) return "The session is closed, so it wasn't told. What it did stays as it is.";
  if (session.state === "running" && session.stoppedAt === undefined && stopped)
    return `${it} is stopping, and is then told that the message no longer stands.`;
  if (session.state === "running" && session.stoppedAt === undefined)
    return `${it} is told that the message no longer stands once its turn is over.`;
  return `${it} is stopped. It is told that the message no longer stands once you start it again.`;
}

/** What taking it back came to: it stops the session, and undoes nothing. */
function Notice(props: {
  taken: Taken;
  session: SessionInfo | undefined;
  keys: boolean;
  onOpen: (id: string) => void;
  ref: Ref<HTMLDivElement> | undefined;
}) {
  const { taken, session, keys, onOpen } = props;
  const open = () => session && onOpen(session.id);
  useSingleKey(keys && session !== undefined, "Enter", open);
  return (
    <div className="kd-decided-notice" role="status" ref={props.ref}>
      <p>
        <strong>Taken back.</strong>{" "}
        {[
          toldWords(taken.back, session),
          sinceWords(taken.back.since),
          taken.rule &&
            "The standing rule stays until you remove it in Rules, and covers nothing more in that session.",
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
      {session && (
        <Button variant="secondary" {...(keys ? { kbd: "↵" } : {})} onClick={open}>
          Open {shortName(nameOf(session))}
        </Button>
      )}
    </div>
  );
}

/** How long the turn has run, and what the session committed since it got the message. */
function turnWords({ first, commits }: AtWork, ran: string): string {
  const turn = ran === "" ? "Its turn has just begun" : `Its turn has run for ${ran}`;
  if (commits === null) return `${turn}. What it committed since it got it couldn't be counted, so look in Review.`;
  return `${turn}, with ${commits === 0 ? "no commits" : counted(commits, "commit")} ${first ? "so far" : "since it got it"}.`;
}

/** What Take back asks while the session works: nothing is taken back until you say what happens to its turn. */
function Ask(props: {
  asked: Asked;
  session: SessionInfo;
  keys: boolean;
  onTurn: (end: ItsTurn["end"]) => void;
  onKeep: () => void;
}) {
  const { asked, session, keys, onTurn, onKeep } = props;
  const ran = useWaited(asked.since);
  const box = useRef<HTMLDivElement>(null);
  // Off Take back, where ↵ would only ask again. On no button either: a held ↵ would press it.
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
    // It comes once main has looked, and you may write by then.
    if (!typing(document.activeElement)) box.current?.focus({ preventScroll: true });
  }, []);
  useAskKeys(keys, { Enter: () => onTurn("stop"), e: () => onTurn("finish"), Escape: onKeep });
  const it = shortName(nameOf(session));
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset draws a border and a legend of its own.
    <div
      className="kd-decided-notice"
      role="group"
      aria-label={`Take back what ${it} works on`}
      tabIndex={-1}
      ref={box}
    >
      <p role="status">
        <strong>{asked.first ? `${it} is working on this now.` : `${it} is still working after it got this.`}</strong>{" "}
        {turnWords(asked, ran)} What should happen to it?
      </p>
      <div className="kd-under-actions">
        <Button variant="primary" kbd="↵" onClick={() => onTurn("stop")}>
          Stop it now
        </Button>
        <Button variant="secondary" kbd="E" onClick={() => onTurn("finish")}>
          Let it end its turn
        </Button>
        <Button variant="quiet" kbd="Esc" onClick={onKeep}>
          Don't take back
        </Button>
      </div>
    </div>
  );
}

function Row({ one, keyed, onTakeBack }: { one: Decision; keyed: boolean; onTakeBack: () => void }) {
  const now = Date.now();
  const summary = one.opened ? `${one.summary} That took off its done mark.` : one.summary;
  return (
    <li data-taken-back={one.back ? "" : undefined}>
      <span className="kd-decided-at">{clockTime(one.at, now)}</span>
      <div>
        <p>{one.back ? <del>{summary}</del> : summary}</p>
        <p className="kd-lines-meta">
          {one.answered === undefined ? wordLine(one.word, one.rule === true) : answerLine(one.word, one.answered, now)}
        </p>
      </div>
      {one.back ? (
        <span className="kd-decided-at">Taken back {clockTime(one.back.at, now)}</span>
      ) : (
        <Button variant="quiet" {...(keyed ? { kbd: "U" } : {})} onClick={onTakeBack}>
          Take back
        </Button>
      )}
    </li>
  );
}

/** The decisions of `of` that a turn's messages made, in the order main keeps them. */
export function decidedIn(rest: readonly UIMessage[], of: readonly Decision[]): Decision[] {
  const made = decisionsIn(rest);
  return made.length === 0 ? [] : of.filter((d) => made.includes(d.id));
}

export function Decided(props: {
  /** At least one. */
  decided: readonly Decision[];
  /** Every open session, to find each one told by its link. */
  sessions: readonly SessionInfo[];
  /** All of it went under what you wrote in the message the turn answers, so it didn't decide without you. */
  told: boolean;
  /** U takes back the newest that still stands, and ↵ opens the session of the one taken back last. */
  keys: { takeBack: boolean; open: boolean };
  /** The one of these you want to take back while its session works on. */
  asked: Asked | null;
  /** The view is the shown one, so the keys of what it asks act. */
  visible: boolean;
  onTakeBack: (decision: string, turn?: ItsTurn) => void;
  /** You don't take it back after all. */
  onKeep: () => void;
  onOpen: (session: string) => void;
}) {
  const { decided, sessions, told, keys, asked, visible, onTakeBack, onKeep, onOpen } = props;
  const sessionOf = (id: string | undefined) =>
    sessions.find((s) => s.link === decided.find((d) => d.id === id)?.session);
  const asking = sessionOf(asked?.decision);
  const title = told ? "Told under your word" : "Decided without you";
  const newest = decided.findLast((d) => !d.back);
  const taken = decided.flatMap((d): Taken[] => (d.back ? [{ ...d, back: d.back }] : []));
  const last = taken.toSorted((a, b) => a.back.at - b.back.at).at(-1);
  // You take one back at the log's end, and its notice comes under that, with a line more once it is counted.
  const notice = useRef<HTMLDivElement>(null);
  const before = useRef(taken.length);
  const isCounted = last?.back.since !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the count makes the notice taller.
  useEffect(() => {
    if (taken.length > before.current) notice.current?.scrollIntoView({ block: "nearest" });
  }, [taken.length, isCounted]);
  useSingleKey(keys.takeBack && newest !== undefined, "u", () => newest && onTakeBack(newest.id));
  return (
    <section className="kd-decided" aria-label={title} data-decided="">
      <h4 className="kd-decided-head">
        {title} · {decided.length}
      </h4>
      <ul className="kd-lines">
        {decided.map((one) => (
          <Row key={one.id} one={one} keyed={keys.takeBack && one === newest} onTakeBack={() => onTakeBack(one.id)} />
        ))}
      </ul>
      {taken.map((one) => (
        <Notice
          key={one.id}
          taken={one}
          session={sessionOf(one.id)}
          keys={keys.open && one === last}
          onOpen={onOpen}
          ref={one === last ? notice : undefined}
        />
      ))}
      {asked && asking && (
        <Ask
          key={`${asked.decision} ${asked.since}`}
          asked={asked}
          session={asking}
          keys={visible}
          onTurn={(end) => onTakeBack(asked.decision, { since: asked.since, end })}
          onKeep={onKeep}
        />
      )}
    </section>
  );
}
