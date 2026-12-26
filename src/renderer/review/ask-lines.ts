// Asking Claude about lines of a review's diff (RX15): which lines, the question being written, and where the box goes.
// The box itself, which shows the conversation, comes from the view, since this folder knows no session.

import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { typing } from "../keys.js";
import { type DraftComment, lastLine, type Spot } from "./comments.js";

type LinesAt = (from: number, to: number) => string[] | null;

/** What the lines read; null where the diff doesn't hold them all. */
function codeAt(at: Spot, files: readonly FileDiff[], linesAt: LinesAt): string[] | null {
  if (!at.removed) return linesAt(at.line, lastLine(at));
  const file = files.find((f) => f.path === at.path);
  const old = (file?.hunks ?? [])
    .flatMap((h) => h.lines)
    .filter((l) => l.old !== undefined && l.old >= at.line && l.old <= lastLine(at));
  return old.length === lastLine(at) - at.line + 1 ? old.map((l) => l.text) : null;
}

export const sameLines = (a: Spot, b: Spot) =>
  a.path === b.path && a.removed === b.removed && a.line === b.line && lastLine(a) === lastLine(b);

/** What the box under the lines is given, and tells. */
export type AskBoxProps = {
  at: Spot;
  code: string[] | null;
  text: string;
  onText: (text: string) => void;
  /** Whether the question's box shows: when it opens, and for each one more. */
  writing: boolean;
  onWriting: (on: boolean) => void;
  takesFocus: () => boolean;
  asks: number;
  /** Makes Claude's answer a draft comment on the lines. */
  onDraft: (answer: string) => void;
  onClose: () => void;
  /** Told what the lines read, once the diff holds them. */
  onRead: (code: string) => void;
  /** Gives the review the focus the box had as it goes. */
  refocus: () => void;
};

/** The lines asked about in a review, and the question being written, which moves along to other lines. */
export function useAskLines(props: {
  files: readonly FileDiff[];
  /** Draws the box; none where there is no session to ask. */
  box: ((props: AskBoxProps) => ReactNode) | undefined;
  onDraft: (draft: DraftComment) => void;
  refocus: () => void;
}) {
  const { files, box, onDraft, refocus } = props;
  const [at, setAt] = useState<Spot | null>(null);
  const [text, setText] = useState("");
  const [writing, setWriting] = useState(true);
  // Counts each time the box should take the focus, so one drawn anew, as when its file unfolds, leaves it alone.
  const [asks, setAsks] = useState(0);
  const focused = useRef(0);
  // What the lines read when the box opened; null until the diff holds them all.
  const read = useRef<string | null>(null);
  const write = (on: boolean) => {
    setWriting(on);
    setAsks((n) => n + 1);
  };
  return {
    at,
    open: (lines: Spot) => {
      window.getSelection()?.removeAllRanges();
      read.current = null;
      setAt(lines);
      write(true);
    },
    /** C in the box makes the answer a comment. It comes after the motions, so ]c and zc still end in their own c. */
    onKey: (e: KeyboardEvent): boolean => {
      if (e.key !== "c" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return false;
      const under = (e.target as Element).closest(".kd-ask-under");
      if (!under) return false;
      e.preventDefault();
      under.querySelector<HTMLElement>("[data-ask-comment]")?.click();
      return true;
    },
    /** The box, under the last line it is about. */
    under: (spot: Spot, linesAt: LinesAt): ReactNode => {
      if (!box || !at || !sameLines({ path: at.path, line: lastLine(at), removed: at.removed }, spot)) return null;
      return box({
        at,
        code: codeAt(at, files, linesAt),
        text,
        onText: setText,
        writing,
        onWriting: write,
        takesFocus: () => {
          const due = focused.current !== asks;
          focused.current = asks;
          return due;
        },
        asks,
        onDraft: (answer) => {
          setAt(null);
          onDraft({ ...at, text: answer });
        },
        onClose: () => setAt(null),
        onRead: (now) => {
          // A push put other code at these numbers, which nobody picked.
          if (read.current !== null && read.current !== now) setAt(null);
          read.current = now;
        },
        refocus,
      });
    },
  };
}
