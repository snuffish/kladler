// Ask Claude about lines of a diff, in a box under the last of them (RX15). The questions are turns of the session's
// conversation, so the box holds no answers of its own: it shows the turns about its lines.

import { newsOf } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark } from "../../ui/components/Spark.js";
import {
  FileLinkContext,
  FilePlaceContext,
  FileRefButton,
  LinkErrors,
  type OpenFileHandler,
} from "../chat/Markdown.js";
import { groupTurns, type ToolCall, type Turn, toolInput, toolResults } from "../chat/turn.js";
import { turnParts } from "../chat/turn-steps.js";
import { isMac, modKey, typing } from "../keys.js";
import { type AskBoxProps, sameLines } from "../review/ask-lines.js";
import { linesOf, type Spot } from "../review/comments.js";
import { questionOf, questionText } from "../review/question.js";
import type { SessionClient } from "../session/session-client.js";
import { AskedTurn, type AskedTurnProps, isAskKey, nameOf, QueuedQuestion, textOf, Waits } from "./AskedTurn.js";

type AskUnderProps = AskBoxProps & {
  claude: SessionClient;
  stopped: boolean | undefined;
  /** The files the review shows, which a link can go to; null until they are read. */
  changed: ReadonlySet<string> | null;
  onGo: OpenFileHandler;
  Suggested: AskedTurnProps["Suggested"];
};

/** The part of a turn that one question began: `cut` when another of yours came before Claude was done with it. */
type Asked = { turn: Turn; cut: boolean };

/** The questions `isHere` knows, each up to your next one: Send now puts questions about other things in the same turn. */
function askedIn(turns: readonly Turn[], isHere: (text: string) => boolean): Asked[] {
  return turns.flatMap((turn) => {
    const parts: Asked[] = [];
    for (const m of [...(turn.user ? [turn.user] : []), ...turn.rest]) {
      const last = parts.at(-1);
      // A push told of meanwhile is no question of yours: Claude's answer goes on under it.
      if (m.role === "user" && !newsOf(textOf(m))) {
        if (last) last.cut = true;
        parts.push({ turn: { user: m, rest: [], info: null }, cut: false });
      } else last?.turn.rest.push(m);
    }
    const end = parts.at(-1);
    if (end) end.turn.info = turn.info;
    return parts.filter((p) => p.turn.user && isHere(textOf(p.turn.user)));
  });
}

/** Claude's answer to a question it is done with: its last words. None while it writes, or when it was cut off. */
function answerOf(asked: Asked | undefined, live: boolean): string | null {
  if (!asked || live || asked.cut || (asked.turn.info?.end ?? "done") !== "done") return null;
  const last = turnParts(asked.turn.rest).shown.findLast((s) => s.kind === "text");
  return last?.kind === "text" ? last.text.trim() : null;
}

/** Closed, or folded away with its file, the box would leave its focus on the page, where the review's keys don't work. */
function useFocusBack(box: RefObject<HTMLElement | null>, refocus: () => void) {
  const leave = useRef(refocus);
  leave.current = refocus;
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      if (el?.contains(document.activeElement)) leave.current();
    };
  }, [box]);
}

/** `Lines 95–97`, or `Removed line 4`. */
const nameLines = (at: Spot) =>
  `${at.removed ? "Removed line" : "Line"}${at.end === undefined ? "" : "s"} ${linesOf(at)}`;

export function AskUnder(props: AskUnderProps) {
  const { claude, stopped, at, code, onGo, text, onText, onWriting, takesFocus, asks, onDraft, onClose } = props;
  const { state, messages, queue } = useSyncExternalStore(claude.subscribe, claude.getSnapshot);
  // Lines that read otherwise since, as after a push, are other lines, whatever their numbers. Until what they read is
  // known, now or when they were asked about, the numbers say it.
  const now = code?.join("\n") ?? null;
  const isHere = (said: string) => {
    const { about, code: then } = questionOf(said);
    return about !== null && sameLines(about, at) && (then === null || now === null || then === now);
  };
  const all = groupTurns(messages);
  const asked = askedIn(all, isHere);
  const turns = asked.map((a) => a.turn);
  const waiting = queue.filter((q) => isHere(q.text));
  const busy = state.busy && !stopped;
  // Claude is at the last of them: the one its newest message belongs to.
  const live = busy && asked.at(-1)?.cut === false && isLast(all.at(-1), turns.at(-1));
  const answer = waiting.length > 0 ? null : answerOf(asked.at(-1), live);
  // Nothing can be asked while Claude isn't running, which the banner over the review says.
  const writing = props.writing && !stopped;
  const error = state.error ?? state.authError;

  const box = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asks` is when the focus is due.
  useEffect(() => {
    if (takesFocus()) (input.current ?? box.current)?.focus();
  }, [asks]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only what the lines read matters.
  useEffect(() => {
    if (now !== null) props.onRead(now);
  }, [now]);
  useFocusBack(box, props.refocus);

  const send = () => {
    const question = text.trim();
    if (!question || stopped) return;
    claude.sendChat(questionText(question, at, code));
    onText("");
    onWriting(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const act = keyOf(e, { send, close: onClose, more: () => onWriting(true) });
    if (act) e.preventDefault();
    // The review's own letters (V, N, A) are typed in the question; its ⌘ keys still act.
    if (act || (typing(e.target) && !e.metaKey && !e.ctrlKey)) e.stopPropagation();
    act?.();
  };

  const mac = isMac();
  const lines = nameLines(at);
  return (
    <FileLinkContext.Provider value={onGo}>
      <FilePlaceContext.Provider value="Files">
        {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: the keys of the box, whatever in it has the focus. */}
        <section
          ref={box}
          className="kd-ask-under"
          aria-label={`Ask Claude about ${lines.toLowerCase()}`}
          tabIndex={-1}
          onKeyDown={onKeyDown}
        >
          <header className="kd-ask-under-head">
            <Spark size={12} />
            <b>Ask Claude</b>
            <span className="kd-ask-under-lines">{lines}</span>
            <span className="kd-ask-note">only you see it</span>
          </header>
          {turns.length > 0 && (
            <ol className="kd-ask-turns">
              {turns.map((t, i) => (
                <AskedTurn
                  key={t.user?.id ?? t.rest[0]?.id}
                  turn={t}
                  live={live && i === turns.length - 1}
                  changed={props.changed}
                  Suggested={props.Suggested}
                  here
                />
              ))}
            </ol>
          )}
          <FilesRead turns={turns} cwd={state.context?.cwd ?? null} changed={props.changed} />
          {waiting.map((q) => (
            <QueuedQuestion
              key={q.id}
              text={q.text}
              stopped={stopped}
              onSend={() => {
                claude.sendQueuedNow(q.id);
                box.current?.focus();
              }}
            />
          ))}
          {live && <Waits state={state} />}
          {error && (
            <p className="kd-ask-error" role="alert">
              {error}
            </p>
          )}
          {writing && (
            <label className="kd-ask-box">
              <input
                ref={input}
                className="kd-ask-under-input"
                aria-label={`Ask about ${at.path} ${lines.toLowerCase()}`}
                placeholder="Ask about these lines…"
                value={text}
                onChange={(e) => onText(e.target.value)}
              />
              <Kbd keys="↵" />
            </label>
          )}
          <span className="kd-ask-under-actions">
            {answer !== null && (
              // C is a letter of the question while one is written.
              <Button
                variant="secondary"
                {...(writing ? {} : { kbd: "C" })}
                data-ask-comment=""
                onClick={() => onDraft(answer)}
              >
                Turn into comment
              </Button>
            )}
            {!writing && (
              <Button variant="secondary" kbd={modKey(mac, "L")} disabled={stopped} onClick={() => onWriting(true)}>
                Ask more
              </Button>
            )}
            {live && (
              <Button
                variant="secondary"
                onClick={() => {
                  claude.send({ type: "interrupt" });
                  box.current?.focus();
                }}
              >
                Stop
              </Button>
            )}
            <Button variant="quiet" kbd="Esc" onClick={onClose}>
              Dismiss
            </Button>
          </span>
        </section>
      </FilePlaceContext.Provider>
    </FileLinkContext.Provider>
  );
}

/** Whether `part` is the end of `turn`. */
const isLast = (turn: Turn | undefined, part: Turn | undefined) =>
  part !== undefined && (turn?.rest.at(-1) ?? turn?.user) === (part.rest.at(-1) ?? part.user);

type Acts = Record<"send" | "close" | "more", () => void>;

/** What a key does in the box. ↵ on a button presses it, and one that ends a composed letter sends nothing. */
function keyOf(e: KeyboardEvent, acts: Acts): (() => void) | null {
  if (isAskKey(e)) return acts.more;
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  if (e.key === "Escape") return acts.close;
  return typing(e.target) && e.key === "Enter" && !e.nativeEvent.isComposing ? acts.send : null;
}

type Read = { path: string; line: number | null };

const slashes = (path: string) => path.replaceAll("\\", "/");

/** What a Read call read, by its path in the repository; null without a path. */
function readOf(call: ToolCall, cwd: string | null): Read | null {
  const { file_path, offset } = toolInput(call);
  if (typeof file_path !== "string") return null;
  const full = slashes(file_path);
  const root = cwd === null ? null : `${slashes(cwd)}/`;
  const path = root && full.startsWith(root) ? full.slice(root.length) : full;
  return { path, line: typeof offset === "number" && offset > 0 ? offset : null };
}

/** The places Claude read in these turns, each once. */
function readsOf(turns: readonly Turn[], cwd: string | null): Map<string, Read> {
  const messages = turns.flatMap((t) => t.rest);
  const results = toolResults(messages);
  const reads = messages
    .flatMap((m) => m.parts)
    .flatMap((p) => (p.type === "tool-call" && p.name === "Read" && results.get(p.id) === "done" ? [p] : []))
    .flatMap((call) => readOf(call, cwd) ?? []);
  return new Map(reads.map((r) => [`${r.path}:${r.line}`, r]));
}

/** What Claude read for these turns, as links to the lines in Files. */
function FilesRead(props: { turns: readonly Turn[]; cwd: string | null; changed: ReadonlySet<string> | null }) {
  const { turns, cwd, changed } = props;
  const read = readsOf(turns, cwd);
  if (read.size === 0) return null;
  return (
    <LinkErrors>
      <p className="kd-ask-read">
        <span>Read</span>
        {[...read].map(([key, { path, line }]) => {
          const name = `${nameOf(path)}${line === null ? "" : `:${line}`}`;
          // Files shows only what the pull request changes, so there is no way to another file from here.
          if (!changed?.has(path))
            return (
              <span key={key} title={path}>
                {name}
              </span>
            );
          return (
            <FileRefButton key={key} path={path} {...(line === null ? {} : { line: String(line) })}>
              {name}
            </FileRefButton>
          );
        })}
      </p>
    </LinkErrors>
  );
}
