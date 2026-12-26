// Your comments in a review: the drafts under a line, the box one is written in, and a suggested change.

import { useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { modKey, windowKey } from "../keys.js";
import { useMarked } from "./commented.js";
import {
  type DraftComment,
  lastLine,
  linesOf,
  type Part,
  placeKey,
  type Spot,
  suggestionBlock,
  suggestionOf,
  wholeLines,
} from "./comments.js";

/** Whether a comment shows under the line at `spot`: the last one it covers. */
const under = (c: Spot, spot: Spot) => c.path === spot.path && lastLine(c) === spot.line && c.removed === spot.removed;

/** A file's draft comments and the one being written; a read-only diff (a teammate's pull request) has none. */
export type FileComments = {
  drafts: DraftComment[];
  writing: Spot | null;
  /** The lines Claude is asked about in a box under them (RX15), marked while it is open. */
  asked?: Spot | null;
  onWrite: (spot: Spot | null) => void;
  onAdd: (draft: DraftComment) => void;
  onDiscard: (draft: DraftComment) => void;
  /** What a suggested change's mini diff says of where it goes, such as that the author can apply it. */
  suggestedNote?: string;
};

/** A line's draft comments and the box being written on it. */
export function Drafts({
  comments,
  spot,
  picked,
  mac,
  quoted = false,
}: {
  comments: FileComments;
  spot: Spot;
  /** The lines the box is on; null while they're read. */
  picked: string[] | null;
  mac: boolean;
  /** Whether a draft says which code it is on, where the file isn't there to mark it in, as in Overview's steps. */
  quoted?: boolean;
}) {
  const { drafts, writing, onWrite, onAdd, onDiscard, suggestedNote } = comments;
  return (
    <>
      {drafts
        .filter((d) => under(d, spot))
        .map((d) => (
          <DraftCard
            key={`${placeKey(d)} ${d.text}`}
            draft={d}
            quoted={quoted}
            note={suggestedNote}
            onDiscard={() => onDiscard(d)}
          />
        ))}
      {writing && under(writing, spot) && (
        // Another range is another box, so it takes the focus as it opens.
        <CommentBox
          key={placeKey(writing)}
          spot={writing}
          picked={picked}
          note={suggestedNote}
          mac={mac}
          onAdd={onAdd}
          onCancel={() => onWrite(null)}
        />
      )}
    </>
  );
}

/** A comment you wrote, whose code lights up in the file while the card is pointed at or has the focus. */
function DraftCard(props: { draft: DraftComment; quoted: boolean; note: string | undefined; onDiscard: () => void }) {
  const { draft, quoted, note, onDiscard } = props;
  const card = useRef<HTMLElement>(null);
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  // A comment on one line whole stands right under it, so only what is less or more than that stays marked.
  const rests = draft.part !== undefined || draft.end !== undefined;
  useMarked(card, draft, pointed || focused ? "held" : rests ? "quiet" : null);
  return (
    <article
      ref={card}
      className="kd-comment kd-review-draft"
      onMouseEnter={() => setPointed(true)}
      onMouseLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <DraftHead at={draft} />
      {quoted && <Quote part={draft.part} />}
      <CommentText text={draft.text} before={draft.before ?? null} note={note} />
      <span>
        <Button variant="quiet" onClick={onDiscard}>
          Discard
        </Button>
      </span>
    </article>
  );
}

/** The code a comment on part of its lines is about, where its file isn't there to mark it in. */
export const Quote = ({ part }: { part: Part | undefined }) =>
  part ? <blockquote className="kd-review-quote">{part.text}</blockquote> : null;

/** Whose comment it is, and which lines one on a range covers; one on a single line sits under it. */
const DraftHead = ({ at }: { at: Spot }) => (
  <header className="kd-comment-head kd-review-draft-head">
    <span>You · draft{at.end !== undefined && ` lines ${linesOf(at)}`}</span>
    <span>only you see it</span>
  </header>
);

/**
 * A suggested change as a mini diff (RX17): the lines commented on taken out, the block's lines put in, coloured as the
 * diff is. Without the lines it was written on (a teammate's, on lines the diff doesn't show), only what goes in.
 */
export function SuggestedChange(props: {
  before: readonly string[] | null;
  after: readonly string[];
  note?: string | undefined;
}) {
  // The lines lose the indentation they all share, as the board draws them, so a deep method's lines don't wrap.
  const all = [...(props.before ?? []), ...props.after].filter((l) => l.trim() !== "");
  const shared = Math.min(...all.map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0));
  const cut = Number.isFinite(shared) ? shared : 0;
  const row = (kind: "del" | "add", line: string, i: number) => {
    const text = line.slice(cut);
    return (
      // Lines can repeat, so a line's place is its identity.
      <div key={`${kind}${i}`} className="kd-suggested-line" data-kind={kind}>
        <span className="kd-suggested-sign" aria-hidden="true">
          {kind === "del" ? "−" : "+"}
        </span>
        {/* The tint and the sign say it to the eye only. */}
        <span className="kd-sr-only">{kind === "del" ? "Out: " : "In: "}</span>
        {text}
      </div>
    );
  };
  return (
    <figure className="kd-suggested" aria-label="Suggested change">
      <figcaption className="kd-suggested-head">
        <span>Suggested change</span>
        {props.note && <span>{props.note}</span>}
      </figcaption>
      {props.before?.map((l, i) => row("del", l, i))}
      {props.after.map((l, i) => row("add", l, i))}
    </figure>
  );
}

/** A draft's text, with its suggested change, if any, as a mini diff under the words. */
function CommentText({ text, before, note }: { text: string; before: string[] | null; note?: string | undefined }) {
  const suggested = suggestionOf(text);
  if (!suggested) return <p className="kd-review-comment">{text}</p>;
  return (
    <>
      {suggested.prose && <p className="kd-review-comment">{suggested.prose}</p>}
      <SuggestedChange before={before} after={suggested.after} note={note} />
    </>
  );
}

/** Writing one comment: ⌘↵ adds it as a draft, ⌘G puts the picked lines in a suggested change, Escape drops it. */
function CommentBox({
  spot,
  picked,
  note,
  mac,
  onAdd,
  onCancel,
}: {
  spot: Spot;
  picked: string[] | null;
  note: string | undefined;
  mac: boolean;
  onAdd: (d: DraftComment) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const suggested = suggestionOf(text);
  // A suggested change replaces its lines whole, so that is what its comment is on.
  const at = suggested ? wholeLines(spot) : spot;
  useMarked(input, at, "held");
  const add = () => {
    if (text.trim()) onAdd({ ...at, text, ...(picked ? { before: picked } : {}) });
  };
  // On its own lines where the caret is, so the words around it stay as they were.
  const suggest = () => {
    const box = input.current;
    if (!box || !picked) return;
    const [from, to] = [box.selectionStart, box.selectionEnd];
    const head = text.slice(0, from);
    const tail = text.slice(to);
    const block = `${head && !head.endsWith("\n") ? "\n" : ""}${suggestionBlock(picked)}${tail.startsWith("\n") ? "" : "\n"}`;
    setText(`${head}${block}${tail}`);
    box.focus();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates Esc and Cmd+Enter for controls inside the draft box.
    <div
      className="kd-comment kd-review-draft kd-review-box"
      onKeyDown={(e) => {
        // The review's own ⌘↵ must not send while a comment is being written.
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          add();
        }
        if (windowKey(e.nativeEvent, mac) === "g" && !spot.removed) {
          e.preventDefault();
          suggest();
        }
      }}
    >
      <DraftHead at={at} />
      <textarea
        className="kd-review-input"
        data-writing=""
        aria-label={`Comment on ${spot.path} ${spot.end === undefined ? "line" : "lines"} ${linesOf(spot)}`}
        ref={input}
        // biome-ignore lint/a11y/noAutofocus: the box opens because the user asked to write in it.
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {suggested && <SuggestedChange before={picked} after={suggested.after} note={note} />}
      <span className="kd-review-box-actions">
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!text.trim()} onClick={add}>
          Add to my review
        </Button>
        {!spot.removed && (
          <Button variant="secondary" kbd={modKey(mac, "G")} disabled={!picked} onClick={suggest}>
            Suggestion
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={onCancel}>
          Cancel
        </Button>
      </span>
    </div>
  );
}
