// Ask Claude in a review session (RS3): the session's own conversation beside the review, in the context rail while it
// shows, else in a sheet under the diffs. Each question is a turn, so Claude remembers the ones before it.

import { isFirstReadContext, newsOf } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { SUGGEST_COMMENT_TOOL } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import {
  type KeyboardEvent,
  memo,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark } from "../../ui/components/Spark.js";
import {
  FileLinkContext,
  FilePlaceContext,
  FileRefButton,
  LinkErrors,
  type OpenFileHandler,
  ReplyMarkdown,
} from "../chat/Markdown.js";
import { stoppedWords } from "../chat/stopped-words.js";
import { groupTurns, type Turn, toolInput, toolOutputs, toolResults, toolStatus } from "../chat/turn.js";
import { turnParts } from "../chat/turn-steps.js";
import { parseSurfaceChatMessage, SessionNote, SurfaceTitles, surfaceTitles } from "../chat/UserMessage.js";
import { isMac, modKey } from "../keys.js";
import { linesOf, type Spot } from "../review/comments.js";
import type { Place } from "../review/Diffs.js";
import { selectedLines } from "../review/range.js";
import type { SessionClient } from "../session/session-client.js";
import type { SessionState } from "../session/types.js";
import type { useRail } from "./ContextRail.js";
import { type AskedComment, suggestionKey } from "./handled-suggestions.js";
import type { useNarrowReview } from "./Narrow.js";
import { questionOf, questionText } from "./question.js";

/** ⌘L (Ctrl+L off the Mac) asks Claude: about the lines picked, else about the pull request. */
export const isAskKey = (e: KeyboardEvent) =>
  e.key.toLowerCase() === "l" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;

/** The question being written and the lines it is about, kept by the review while the chat moves or closes. */
export function useQuestion() {
  const [text, setText] = useState("");
  const [about, setAbout] = useState<Spot | null>(null);
  return { text, setText, about, setAbout };
}

/** Where Ask Claude shows: in the context rail while that shows, else in the sheet; nowhere without a session to ask. */
export function useAskPlaces(props: {
  root: RefObject<HTMLElement | null>;
  claude: SessionClient | undefined;
  rail: ReturnType<typeof useRail>;
  narrow: ReturnType<typeof useNarrowReview>;
  /** Lines are picked in the diffs as it opens: it is asked about them in a box under them. */
  onLines: (lines: Spot) => void;
  /** Shows the files with what stands beside them, out of zen mode and Chapters. */
  showFiles: () => void;
}) {
  const { root, claude, rail, narrow, onLines, showFiles } = props;
  // Without a file in view the rail shows nothing, so the conversation needs its sheet there too.
  const railShown = rail.file !== undefined;
  const open = () => {
    const lines = selectedLines(root.current);
    if (lines) return onLines(lines);
    showFiles();
    narrow.ask(railShown);
  };
  return {
    inSheet: claude !== undefined && narrow.askOpen && (narrow.narrow || !railShown),
    open: claude && open,
    /** ⌘L, while there is a session to ask. */
    keys: claude ? [{ is: isAskKey, act: open }] : [],
    /** At the walkthrough's foot, while no rail shows the conversation: a way to it. */
    atFoot: claude && !railShown && (
      <span>
        <Button variant="secondary" kbd={modKey(isMac(), "L")} onClick={open}>
          Ask Claude
        </Button>
      </span>
    ),
    /** In the context rail: the session's conversation, a section among the file's. */
    inRail: (box: ReactNode): ReactNode =>
      claude && (
        <div className="kd-pull-rail-ask">
          <h4 className="kd-pull-rail-head">
            <Spark size={12} />
            Ask Claude
          </h4>
          {box}
        </div>
      ),
    toggleRail: () => {
      rail.toggle();
      // The rail's divider goes with it, so the review takes the focus and its keys still work.
      if (document.activeElement?.closest(".kd-review-divider")) root.current?.focus({ preventScroll: true });
      // Its box moves between the rail and the sheet, and the focus goes with it.
      const asking = claude && !narrow.narrow && document.activeElement?.closest(".kd-ask");
      if (asking) narrow.ask(!railShown && rail.current !== undefined);
    },
  };
}

/** Goes to a line Claude cites in a file Files shows; `missing` says why it shows no other. */
export const changedOnly =
  (files: readonly { path: string }[], missing: string, go: (place: Place) => void) =>
  (path: string, line: number | null) => {
    if (!files.some((f) => f.path === path)) throw new Error(missing);
    go({ path, line });
  };

export const textOf = (m: UIMessage) => m.parts.flatMap((p) => (p.type === "text" ? [p.content] : [])).join("\n");

export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The comments Claude suggested in these messages, each once; a call the tool refused, or hasn't answered, is none. */
function commentsIn(messages: readonly UIMessage[]): AskedComment[] {
  const results = toolResults(messages);
  const outputs = toolOutputs(messages);
  const found = new Map<string, AskedComment>();
  for (const p of messages.flatMap((m) => m.parts)) {
    if (p.type !== "tool-call" || p.name !== SUGGEST_COMMENT_TOOL || results.get(p.id) !== "done") continue;
    const { path, line, text: said } = toolInput(p);
    if (typeof path !== "string" || typeof line !== "number" || typeof said !== "string") continue;
    const head = /, commit ([0-9a-f]{40})\./.exec(outputs.get(p.id) ?? "")?.[1] ?? null;
    const comment = { path, line, text: said.trim(), head };
    found.set(suggestionKey(comment), comment);
  }
  return [...found.values()];
}

const NONE: AskedComment[] = [];

/** What Claude suggested in the session's conversation: the same list until it suggests more, as an answer streams. */
export function useAskedComments(claude: SessionClient | undefined): AskedComment[] {
  const last = useRef(NONE);
  return useSyncExternalStore(claude?.subscribe ?? nothing, () => {
    const now = claude ? commentsIn(claude.getSnapshot().messages) : NONE;
    const idOf = (c: AskedComment) => `${c.head} ${suggestionKey(c)}`;
    const before = last.current.map(idOf);
    const same = now.length === before.length && now.every((c, i) => idOf(c) === before[i]);
    if (!same) last.current = now;
    return last.current;
  });
}
const nothing = () => () => undefined;

/** The files the whole pull request changes and still has, by path: as last read while Files shows some pushes only (not `whole`). */
export function useChanged(files: readonly FileDiff[] | null, whole: boolean): ReadonlySet<string> | null {
  const last = useRef<{ files: readonly FileDiff[]; paths: ReadonlySet<string> } | null>(null);
  if (files && whole && files !== last.current?.files)
    last.current = { files, paths: new Set(files.filter((f) => f.status !== "deleted").map((f) => f.path)) };
  return last.current?.paths ?? null;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** What Claude does until it writes: a review session only reads, your own pull request's also edits and runs commands. */
function doingNow(turn: Turn): string {
  const results = toolResults(turn.rest);
  const calls = turn.rest.flatMap((m) => m.parts.filter((p) => p.type === "tool-call"));
  const call = calls.findLast((c) => toolStatus(c, results, true) === "running");
  const { file_path, pattern } = call ? toolInput(call) : {};
  if (call?.name === "Read" && text(file_path)) return `Claude is reading ${nameOf(text(file_path))}.`;
  if (call && text(pattern)) return `Claude is searching for ${text(pattern)}.`;
  if (call && !["Read", "Grep", "Glob"].includes(call.name)) return "Claude is working on the branch.";
  return "Claude is reading the branch.";
}

/** What the session was told of its pull request, such as a push that came and Claude's read of it. */
function News({ title, said }: NonNullable<ReturnType<typeof newsOf>>) {
  return (
    <>
      <p className="kd-ask-question">{title}</p>
      <ReplyMarkdown source={said} />
    </>
  );
}

/** Your own pull request's session can ask you something, which its chat shows. */
export const Waits = ({ state }: { state: Pick<SessionState, "cards" | "waitingSurfaces"> }) =>
  (state.cards.length > 0 || state.waitingSurfaces > 0) && (
    <p className="kd-pulls-note">Claude waits for your answer in the session.</p>
  );

/** What stands as a message of yours: a question, a reply to a surface, or news of the pull request. */
function Asked({ message, here }: { message: UIMessage; here: boolean }) {
  const title = useContext(SurfaceTitles).get(message.id);
  const news = newsOf(textOf(message));
  if (news) return <News {...news} />;
  const reply = parseSurfaceChatMessage(textOf(message));
  if (reply) return <News title={`Your ${reply.kind} on ${title ?? reply.surfaceId}`} said={reply.words} />;
  return <Question message={message} here={here} />;
}

/** One question, with the lines it is about as a link back to them; the diffs' old lines have no place to go to. */
function Question({ message, here }: { message: UIMessage; here: boolean }) {
  const { about, question } = questionOf(textOf(message));
  const lines = about && `${nameOf(about.path)}:${linesOf(about)}`;
  return (
    <div className="kd-ask-asked">
      {about && !here && (
        <span className="kd-ask-about" title={about.path}>
          <LinkErrors>
            {about.removed ? (
              `${lines}, removed`
            ) : (
              <FileRefButton path={about.path} line={String(about.line)}>
                {lines}
              </FileRefButton>
            )}
          </LinkErrors>
        </span>
      )}
      <p className="kd-ask-question">{question || "A picture"}</p>
    </div>
  );
}

type AskedProps = {
  turn: Turn;
  live: boolean;
  changed: ReadonlySet<string> | null;
  /** Drawn under the lines it is about, which it then doesn't name. */
  here?: boolean;
};

/** One turn: the question, then what Claude wrote, what it is doing, or why it ended early. */
export const AskedTurn = memo(function AskedTurn(props: AskedProps) {
  const { turn, live, changed, here = false } = props;
  const { shown } = turnParts(turn.rest, turn.info?.error);
  const last = turn.rest.at(-1)?.parts.at(-1);
  return (
    <li>
      {turn.user && <Asked message={turn.user} here={here} />}
      {shown.map((s) => {
        if (s.kind === "text") return <ReplyMarkdown key={s.key} source={s.text} />;
        if (s.kind !== "note") return null;
        // A question sent into the running turn stands where Claude read it.
        if (s.message.role === "user") return <Asked key={s.key} message={s.message} here={here} />;
        return <SessionNote key={s.key} message={s.message} />;
      })}
      {commentsIn(turn.rest).map((c) => (
        <LinkErrors key={suggestionKey(c)}>
          <p className="kd-pulls-note">
            Suggested a comment on{" "}
            <FileRefButton path={c.path} line={String(c.line)}>
              {nameOf(c.path)}:{c.line}
            </FileRefButton>
            {/* A comment there has no place in the review, so its words stand here. */}
            {changed?.has(c.path) === false && `, a file this pull request doesn't change: ${c.text}`}
          </p>
        </LinkErrors>
      ))}
      {live && last?.type !== "text" && <p className="kd-pulls-note">{doingNow(turn)}</p>}
      {turn.info?.end === "stopped" && <p className="kd-pulls-note">{stoppedWords(turn.info)}.</p>}
      {turn.info?.error !== undefined && (
        <p className="kd-pulls-error" role="alert">
          Claude couldn't answer: {turn.info.error}
        </p>
      )}
    </li>
  );
}, sameAsked);

/** `groupTurns` makes every turn anew; one whose messages didn't change isn't drawn again as another streams. */
function sameAsked(prev: AskedProps, next: AskedProps): boolean {
  return (
    prev.live === next.live &&
    prev.changed === next.changed &&
    prev.turn.user === next.turn.user &&
    prev.turn.info === next.turn.info &&
    prev.turn.rest.length === next.turn.rest.length &&
    prev.turn.rest.every((m, i) => m === next.turn.rest[i])
  );
}

/** The conversation, kept at its end as an answer streams in unless you scrolled up. */
function Turns({ turns, busy, changed }: { turns: Turn[]; busy: boolean; changed: AskedProps["changed"] }) {
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
  });
  if (turns.length === 0) return null;
  return (
    <ol
      ref={list}
      className="kd-ask-turns"
      onScroll={({ currentTarget: el }) => {
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
      }}
    >
      {turns.map((t, i) => (
        <AskedTurn key={t.user?.id ?? t.rest[0]?.id} turn={t} live={busy && i === turns.length - 1} changed={changed} />
      ))}
    </ol>
  );
}

/** A question that waits for the turn Claude is in, unless you send it now. */
export function QueuedQuestion(props: { text: string; stopped: boolean | undefined; onSend: () => void }) {
  return (
    <div className="kd-ask-queued">
      <p className="kd-ask-question">{questionOf(props.text).question}</p>
      <span className="kd-pulls-note">
        {props.stopped ? "Not sent: Claude isn't running" : "Goes in when Claude finishes"}
      </span>
      <Button variant="secondary" disabled={props.stopped} onClick={props.onSend}>
        Send now
      </Button>
    </div>
  );
}

type ReviewChatProps = {
  claude: SessionClient;
  /** Its session isn't running, which the banner over the review says; the conversation stays. */
  stopped: boolean | undefined;
  question: ReturnType<typeof useQuestion>;
  /** Goes to a line in Files; throws when it can't. */
  onGo: OpenFileHandler;
  /** The files the pull request changes; null until they are read. */
  changed: ReadonlySet<string> | null;
};

/** Ask Claude: the session's conversation, then the box (⌘L), whose question carries the lines selected. */
function ReviewChat(props: ReviewChatProps) {
  const { claude, stopped, onGo } = props;
  const { text: written, setText, about, setAbout } = props.question;
  const { state, messages, queue } = useSyncExternalStore(claude.subscribe, claude.getSnapshot);
  // The first read the session was given is no question of yours, so it shows nowhere.
  const asked = messages.filter((m) => m.role !== "user" || !isFirstReadContext(textOf(m)));
  const turns = groupTurns(asked);
  const titles = useMemo(() => surfaceTitles(messages), [messages]);
  const error = state.error ?? state.authError;
  // A process that died mid-answer never said that it was done.
  const busy = state.busy && !stopped;
  const box = useRef<HTMLInputElement>(null);
  // The buttons that go away when used leave the focus here, so the review still hears its keys.
  const then = (act: () => void) => () => {
    act();
    box.current?.focus();
  };

  const send = () => {
    const question = written.trim();
    if (!question || stopped) return;
    claude.sendChat(questionText(question, about));
    setText("");
    setAbout(null);
  };

  return (
    <FileLinkContext.Provider value={onGo}>
      <FilePlaceContext.Provider value="Files">
        <section className="kd-ask" aria-label="Ask Claude">
          <SurfaceTitles.Provider value={titles}>
            <Turns turns={turns} busy={busy} changed={props.changed} />
          </SurfaceTitles.Provider>
          {queue.map((q) => (
            <QueuedQuestion
              key={q.id}
              text={q.text}
              stopped={stopped}
              onSend={then(() => claude.sendQueuedNow(q.id))}
            />
          ))}
          <Waits state={state} />
          {error && (
            <p className="kd-pulls-error" role="alert">
              {error}
            </p>
          )}
          {busy && (
            <span>
              <Button variant="secondary" onClick={then(() => claude.send({ type: "interrupt" }))}>
                Stop
              </Button>
            </span>
          )}
          {about && (
            <span className="kd-ask-lines">
              <span>
                About{" "}
                <code title={about.path}>
                  {nameOf(about.path)}:{linesOf(about)}
                </code>
              </span>
              <Button
                variant="quiet"
                aria-label="Remove the lines from the question"
                onClick={then(() => setAbout(null))}
              >
                Remove
              </Button>
            </span>
          )}
          <label
            className="kd-ask-box"
            // Before the press lets the selection in the diffs go.
            onPointerDown={(e) => {
              const lines = selectedLines(e.currentTarget.closest(".kd-pull-review"));
              if (lines) setAbout(lines);
            }}
          >
            <input
              ref={box}
              className="kd-ask-input"
              aria-label="Ask Claude about this PR"
              placeholder="Ask Claude about this PR…"
              value={written}
              disabled={stopped}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // The review's own ⌘ keys still act; its letters (V, A, E, X, N) are typed here.
                if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
                if (e.key === "Escape") e.currentTarget.blur();
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  send();
                }
              }}
            />
            <Kbd keys={modKey(isMac(), "L")} />
          </label>
        </section>
      </FilePlaceContext.Provider>
    </FileLinkContext.Provider>
  );
}

/** Ask Claude, where there is a session to ask; nothing without one. */
export function AskBox({ claude, ...rest }: Omit<ReviewChatProps, "claude"> & { claude: SessionClient | undefined }) {
  return claude ? <ReviewChat {...rest} claude={claude} /> : null;
}
