// A turn of a session's conversation as a review shows it: the question and the lines it is about, and what Claude said.
// Used under those lines and in a pull request's Ask Claude.

import { newsOf } from "@moonvane/azure-devops/protocol";
import type { UIMessage } from "@tanstack/ai";
import { type ComponentType, type KeyboardEvent, memo, useContext } from "react";
import { Button } from "../../ui/components/Button.js";
import { FileRefButton, LinkErrors, ReplyMarkdown } from "../chat/Markdown.js";
import { type Turn, toolInput, toolResults, toolStatus } from "../chat/turn.js";
import { turnParts } from "../chat/turn-steps.js";
import { parseSurfaceChatMessage, SessionNote, SurfaceTitles } from "../chat/UserMessage.js";
import { linesOf } from "../review/comments.js";
import { questionOf } from "../review/question.js";
import type { SessionState } from "../session/types.js";
import "./ask.css";

/** ⌘L (Ctrl+L off the Mac) asks Claude: about the lines picked, else about the pull request. */
export const isAskKey = (e: KeyboardEvent) =>
  e.key.toLowerCase() === "l" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;

export const textOf = (m: UIMessage) => m.parts.flatMap((p) => (p.type === "text" ? [p.content] : [])).join("\n");

export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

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
    <p className="kd-ask-note">Claude waits for your answer in the session.</p>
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

export type AskedTurnProps = {
  turn: Turn;
  live: boolean;
  changed: ReadonlySet<string> | null;
  /** Shows the comments Claude suggested in the turn, where a pull request's review can take them. */
  Suggested?: ComponentType<{ rest: readonly UIMessage[]; changed: ReadonlySet<string> | null }> | undefined;
  /** Drawn under the lines it is about, which it then doesn't name. */
  here?: boolean;
};

/** One turn: the question, then what Claude wrote, what it is doing, or why it ended early. */
export const AskedTurn = memo(function AskedTurn(props: AskedTurnProps) {
  const { turn, live, changed, Suggested, here = false } = props;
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
      {Suggested && <Suggested rest={turn.rest} changed={changed} />}
      {live && last?.type !== "text" && <p className="kd-ask-note">{doingNow(turn)}</p>}
      {turn.info?.end === "stopped" && <p className="kd-ask-note">You stopped it.</p>}
      {turn.info?.error !== undefined && (
        <p className="kd-ask-error" role="alert">
          Claude couldn't answer: {turn.info.error}
        </p>
      )}
    </li>
  );
}, sameAsked);

/** `groupTurns` makes every turn anew; one whose messages didn't change isn't drawn again as another streams. */
function sameAsked(prev: AskedTurnProps, next: AskedTurnProps): boolean {
  return (
    prev.live === next.live &&
    prev.changed === next.changed &&
    prev.turn.user === next.turn.user &&
    prev.turn.info === next.turn.info &&
    prev.turn.rest.length === next.turn.rest.length &&
    prev.turn.rest.every((m, i) => m === next.turn.rest[i])
  );
}

/** A question that waits for the turn Claude is in, unless you send it now. */
export function QueuedQuestion(props: { text: string; stopped: boolean | undefined; onSend: () => void }) {
  return (
    <div className="kd-ask-queued">
      <p className="kd-ask-question">{questionOf(props.text).question}</p>
      <span className="kd-ask-note">
        {props.stopped ? "Not sent: Claude isn't running" : "Goes in when Claude finishes"}
      </span>
      <Button variant="secondary" disabled={props.stopped} onClick={props.onSend}>
        Send now
      </Button>
    </div>
  );
}
