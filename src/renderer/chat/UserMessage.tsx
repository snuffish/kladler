import { BASH_FLAG, type BashResult, NOTICE_FLAG, type SaidBy } from "@moonvane/core/protocol";
import { parseReply } from "@moonvane/dsl";
import type { UIMessage } from "@tanstack/ai";
import { createContext, memo, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { taskIn } from "../../shared/home-task.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { cutsOff, Folded, useUnfold } from "../find/unfold.js";
import { ImageView } from "../parts/ImageView.js";
import type { Spot } from "../review/comments.js";
import { useNote } from "../review/menus.js";
import { questionOf } from "../review/question.js";
import { extractPartialDslArg, extractStreamingHeader, isSurfaceOpenToolName } from "../session/surface-store.js";
import { AskedPlace } from "./AskedPlace.js";
import { FileChip } from "./FileChip.js";
import { splitFences } from "./fences.js";
import { splitFiles } from "./files.js";
import { CodeBlock } from "./Markdown.js";
import { NoteCard } from "./NoteCard.js";
import { splitNotes } from "./notes.js";
import { againWords, saidBy, signature, wordLine, writerName } from "./said.js";
import { type ToolResults, toolResults } from "./turn.js";
import { WakeWords } from "./WakeWords.js";

export const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.content : "")).join("");

export type ParsedSurfaceChatMessage = {
  /** What it mostly is, for "Your note on …"; a reply is anything else, such as edits or pins. */
  kind: "pick" | "action" | "note" | "reply";
  surfaceId: string;
  /** What the user picked or wrote, a line for each. */
  words: string;
};

const SURFACE_EVENT_RE = /^surface-event\s+"([^"]+)"\s*\{\s*action\s+"([^"]+)"/;

/** "2 edits", "1 comment", or nothing for none. */
const counted = (list: readonly unknown[] | undefined, noun: string): string[] =>
  list?.length ? [`${list.length} ${noun}${list.length === 1 ? "" : "s"}`] : [];

/** Recognizes compact `surface-event` and detached `reply` DSL turns submitted to Claude. */
export function parseSurfaceChatMessage(text: string): ParsedSurfaceChatMessage | null {
  const trimmed = text.trim();
  const eventMatch = SURFACE_EVENT_RE.exec(trimmed);
  if (eventMatch) {
    const [, surfaceId = "", action = ""] = eventMatch;
    return { kind: "action", surfaceId, words: action };
  }
  if (!trimmed.startsWith('reply "')) return null;
  const parsed = parseReply(trimmed);
  if (!parsed.reply || parsed.diagnostics.length > 0) return null;
  const r = parsed.reply;
  const marks = [...counted(r.edits, "edit"), ...counted(r.comments, "comment"), ...counted(r.pins, "pin")];
  const words = [r.pick?.join(", "), r.action?.name, marks.join(" · "), r.note].filter(Boolean);
  let kind: ParsedSurfaceChatMessage["kind"] = "reply";
  if (r.pick?.length) kind = "pick";
  else if (r.action) kind = "action";
  else if (r.note && words.length === 1) kind = "note";
  return { kind, surfaceId: r.surfaceId, words: words.join("\n") || "Submitted reply" };
}

/** The reply or action on a surface that a message of yours is; null for any other, and for one that isn't yours. */
export const surfaceReplyOf = (m: UIMessage): ParsedSurfaceChatMessage | null =>
  saidBy(m) ? null : parseSurfaceChatMessage(textOf(m));

/** The id and title of each surface a message of Claude's opened, leaving out opens that failed. */
const openedSurfaces = (m: UIMessage, results: ToolResults) =>
  m.parts.flatMap((p) =>
    p.type === "tool-call" && isSurfaceOpenToolName(p.name) && results.get(p.id) !== "error"
      ? [extractStreamingHeader(extractPartialDslArg(p.arguments) ?? "")]
      : [],
  );

/**
 * The title of the surface each reply was on, by the reply's message id. A reply names only the surface's id, and
 * Claude can open that id again with another title, so a reply's title is the one it had then.
 */
export function surfaceTitles(messages: readonly UIMessage[]): ReadonlyMap<string, string> {
  const results = toolResults(messages);
  const titles = new Map<string, string>();
  const out = new Map<string, string>();
  for (const m of messages) {
    for (const { surfaceId, title } of openedSurfaces(m, results)) if (surfaceId && title) titles.set(surfaceId, title);
    const reply = m.role === "user" ? surfaceReplyOf(m) : null;
    const title = reply && titles.get(reply.surfaceId);
    if (title) out.set(m.id, title);
  }
  return out;
}

/** What `surfaceTitles` finds in the session, for the replies in its chat. */
export const SurfaceTitles = createContext<ReadonlyMap<string, string>>(new Map());

/** A reply from a surface: what it is on, what the user picked or wrote, and Details with all that Claude got. */
function SurfaceReply({ id, parsed, raw }: { id: string; parsed: ParsedSurfaceChatMessage; raw: string }) {
  const [open, setOpen] = useState(false);
  const title = useContext(SurfaceTitles).get(id) ?? parsed.surfaceId;
  return (
    <div className="kd-mine-reply">
      <p className="kd-mine-reply-on">
        Your {parsed.kind} on {title}
      </p>
      <FoldedText text={parsed.words} />
      <button type="button" className="kd-said-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide details" : "Details"}
      </button>
      <Folded open={open} onUnfold={() => setOpen(true)}>
        {() => <pre className="kd-mine-reply-raw">{raw}</pre>}
      </Folded>
    </div>
  );
}

/** The first paragraph, and how many more there are; a ``` block counts as one. */
function firstParagraph(text: string): { first: string; more: number } {
  const [lead, ...rest] = splitFences(text.trim());
  // Words come first in the fold, so a message that opens with a long paste shows whole and scrolls on its side.
  if (lead?.kind !== "text") return { first: text, more: 0 };
  const paragraphs = (s: string) => s.split(/\n\s*\n/).filter((p) => p.trim());
  const [first = "", ...others] = paragraphs(lead.text);
  return {
    first,
    more: others.length + rest.reduce((n, s) => n + (s.kind === "code" ? 1 : paragraphs(s.text).length), 0),
  };
}

/** Whether the folded words are cut. Find opens them for a match that is. */
function useCut(said: RefObject<HTMLElement | null>, open: boolean, onUnfold: () => void): boolean {
  const [cut, setCut] = useState(false);
  // Whether the clamp cuts anything depends on how wide the side is.
  useEffect(() => {
    const el = said.current;
    if (!el || open) return;
    const folds = [...el.querySelectorAll("[data-folded]")];
    const isCut = (f: Element) => f.scrollHeight > f.clientHeight || f.scrollWidth > f.clientWidth;
    const watch = new ResizeObserver(() => setCut(folds.some(isCut)));
    watch.observe(el);
    return () => watch.disconnect();
  }, [said, open]);
  useUnfold(said, (match) => {
    const hidden = !open && cutsOff(match, "[data-folded]");
    if (hidden) onUnfold();
    return hidden;
  });
  return cut;
}

/** The words after the first paragraph, for find to look through while they are folded. */
function RestOf({ text, first, onUnfold }: { text: string; first: string; onUnfold: () => void }) {
  const rest = text.trim().slice(first.length);
  if (rest === "") return null;
  return (
    <Folded open={false} onUnfold={onUnfold}>
      {() => <UserText text={rest} />}
    </Folded>
  );
}

/**
 * The user's words, folded to the first lines of their first paragraph, so the turn's state under them stays near, with
 * the notes attached to them under that, each folded too, then the files.
 */
function FoldedText({ text }: { text: string }) {
  const { words: noted, notes } = splitNotes(text);
  const { words: own, files } = splitFiles(noted);
  const { first, more } = firstParagraph(own);
  const [open, setOpen] = useState(false);
  const said = useRef<HTMLDivElement>(null);
  const cut = useCut(said, open, () => setOpen(true));
  let label = more > 0 ? `${more} more paragraph${more === 1 ? "" : "s"}` : "Show all";
  if (open) label = "Show less";
  return (
    <>
      <div ref={said} className="kd-said-all">
        {(own || notes.length + files.length === 0) && (
          <div className="kd-said" data-folded={(!open && !own.trimStart().startsWith("```")) || undefined}>
            <UserText text={open ? own : first} />
            {!open && <RestOf text={own} first={first} onUnfold={() => setOpen(true)} />}
          </div>
        )}
        {notes.length > 0 && (
          <ul className="kd-notes" aria-label="Notes">
            {notes.map((note, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's notes never change or reorder.
              <NoteCard key={i} n={i + 1} note={note} folded={!open} />
            ))}
          </ul>
        )}
        {files.length > 0 && (
          <ul className="kd-file-chips" aria-label="Files">
            {files.map((path) => (
              <li key={path}>
                <FileChip path={path} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {(open || more > 0 || cut) && (
        <button type="button" className="kd-said-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {label}
        </button>
      )}
    </>
  );
}

/** The user's words stay as typed; only their ``` blocks show as code, in the code view. */
function UserText({ text }: { text: string }) {
  return (
    <>
      {splitFences(text).map((s, i) => {
        // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
        if (s.kind === "text") return <span key={i}>{s.text}</span>;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's segments never change or reorder.
          <CodeBlock key={i}>
            <code className={s.lang ? `language-${s.lang}` : undefined}>{s.code}</code>
          </CodeBlock>
        );
      })}
    </>
  );
}

/** What a session brought home from claude.ai was told first: your task there, and the rest behind a button. */
function HomeTask({ task, rest }: { task: string; rest: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <FoldedText text={task} />
      <button
        type="button"
        className="kd-said-more kd-said-told-open"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide what else it was told" : "What else this session was told"}
      </button>
      <Folded open={open} onUnfold={() => setOpen(true)}>
        {() => (
          <div className="kd-said kd-said-told">
            <UserText text={rest} />
          </div>
        )}
      </Folded>
    </>
  );
}

/** A question about lines, asked in Review: where they are, the words, and behind a button what the lines read. */
function AskedInReview({ about, code, question }: { about: Spot; code: string | null; question: string }) {
  const [open, setOpen] = useState(false);
  const count = code?.split("\n").length;
  const lang = /\.(\w+)$/.exec(about.path)?.[1];
  let label = count === 1 ? "Show the line" : `Show the ${count} lines`;
  if (open) label = count === 1 ? "Hide the line" : "Hide the lines";
  return (
    <div className="kd-asked">
      <AskedPlace about={about} />
      <FoldedText text={question} />
      {code !== null && (
        <>
          <Folded open={open} onUnfold={() => setOpen(true)}>
            {() => (
              <CodeBlock>
                <code className={lang && `language-${lang}`}>{code}</code>
              </CodeBlock>
            )}
          </Folded>
          <button type="button" className="kd-said-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {label}
          </button>
        </>
      )}
    </div>
  );
}

/** A message's words: a wake's, when you started the session again, or the text and what of yours it was sent under. */
function Words({ by, text }: { by: SaidBy | undefined; text: string }) {
  if (by?.wake) return <WakeWords wake={by.wake} text={text} />;
  const home = by ? null : taskIn(text);
  if (home) return <HomeTask {...home} />;
  const { about, code, question } = questionOf(text);
  if (about && !by) return <AskedInReview about={about} code={code} question={question} />;
  return (
    <>
      <FoldedText text={by?.again ? `${againWords(by.again, Date.now())}.` : text} />
      {by?.word !== undefined && <p className="kd-said-word">{wordLine(by.word, by.rule === true)}</p>}
    </>
  );
}

/**
 * The user's message: their text, then their pasted images. A `! <cmd>` message reads as a command. Rewind to here,
 * where there is one, and Copy show under it on hover or focus, and are its right-click menu (board B2) too. Copy says
 * "Copied" or why it couldn't. One that isn't yours is headed by who wrote it, and ends with your word it was sent under.
 */
export const UserMessage = memo(function UserMessage({
  message,
  onRewind,
}: {
  message: UIMessage;
  onRewind?: ((message: UIMessage) => void) | undefined;
}) {
  const images = message.parts.flatMap((p) =>
    p.type === "image" && p.source.type === "data" ? [`data:${p.source.mimeType};base64,${p.source.value}`] : [],
  );
  const text = textOf(message);
  const surfaceMsg = images.length === 0 ? surfaceReplyOf(message) : null;
  const by = saidBy(message);
  const { note, copy } = useNote();
  const copyIt = () => void copy(text, by ? "the message" : "your message");
  const rewind = onRewind ? () => onRewind(message) : undefined;
  return (
    <ContextMenu
      className="kd-msg kd-msg-user"
      top={{ kind: "none", label: by ? `${writerName(by)}'s message` : "Your message" }}
      groups={[
        [
          ...(rewind ? [{ label: "Rewind to here", onSelect: rewind }] : []),
          ...(text ? [{ label: "Copy", onSelect: copyIt }] : []),
        ],
      ]}
      data-command={(!by && text.startsWith("! ")) || undefined}
      data-said={by?.who}
    >
      {(by || taskIn(text)) && <h3 className="kd-said-by">{by ? signature(by) : "You · on claude.ai"}</h3>}
      {surfaceMsg && <SurfaceReply id={message.id} parsed={surfaceMsg} raw={text} />}
      {!surfaceMsg && <Words by={by} text={text} />}
      {images.length > 0 && (
        <div className="kd-thumbs">
          {images.map((src, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's images never change or reorder.
            <ImageView key={i} src={src} alt={`Image ${i + 1}`} />
          ))}
        </div>
      )}
      <div className="kd-mine-actions">
        {rewind && (
          <Button variant="secondary" onClick={rewind}>
            Rewind to here
          </Button>
        )}
        {text && (
          <Button variant="quiet" onClick={copyIt}>
            Copy
          </Button>
        )}
      </div>
      {note}
    </ContextMenu>
  );
});

/** Whether a message stands on the user's side: their own, or what their `! <cmd>` printed. */
export const isYours = (m: UIMessage) => m.role === "user" || m.metadata?.[BASH_FLAG] !== undefined;

/** Why a `! <cmd>` didn't end cleanly, or "" when it did. */
export function commandProblem(result: BashResult): string {
  if (result.timedOut) return "stopped after 2 minutes";
  if (result.exitCode === null) return "did not run to the end";
  return result.exitCode ? `exit code ${result.exitCode}` : "";
}

/**
 * A message from the session rather than a person: a `! <cmd>` result (empty output says so, a failure its exit
 * code) or a notice such as why the turn ended with an error. Anything else shows nothing.
 */
export const SessionNote = memo(function SessionNote({ message }: { message: UIMessage }) {
  const result = message.metadata?.[BASH_FLAG] as BashResult | undefined;
  if (result) {
    const problem = commandProblem(result);
    return (
      <div className="kd-command" data-failed={Boolean(problem) || undefined}>
        <pre className="kd-command-output">{result.output || "(no output)"}</pre>
        {problem && <div className="kd-command-problem">✗ {problem}</div>}
      </div>
    );
  }
  return message.metadata?.[NOTICE_FLAG] ? <div className="kd-notice">{textOf(message)}</div> : null;
});
