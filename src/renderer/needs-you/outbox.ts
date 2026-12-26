import type { CardAnswer } from "@moonvane/core/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Waiting } from "../../shared/cards.js";
import { errorText } from "../error-text.js";

export type QueueAnswer = CardAnswer | { surfaceReply: string };

type Outbox = {
  /** Puts an answer or surface reply in main's outbox; null when it no longer waits. */
  hold: (item: Waiting, answer: QueueAnswer) => Promise<number | null>;
  /** Takes an answer back; false when it has left already. */
  undo: (cardId: string) => Promise<boolean>;
};

/**
 * The window's side of Needs you's outbox, which main holds (src/main/needs-you/needs-you.ts) so that closing or quitting can't lose
 * an answer. `sending` is what main holds now. `said` is the line Needs you announces, which goes with the answer it is
 * about; a failure also goes to `onFailure`, which the window shows wherever the user is.
 */
export function useOutbox(
  outbox: Outbox,
  sending: readonly Waiting[],
  sessionName: (id: string) => string,
  onFailure: (message: string) => void,
) {
  const [said, setSaid] = useState("");
  const latest = useRef({ outbox, sessionName, onFailure });
  latest.current = { outbox, sessionName, onFailure };

  // The answer `said` is about while it can be undone, and whether main has listed it yet.
  const about = useRef<{ item: Waiting; listed: boolean } | null>(null);
  useEffect(() => {
    const now = about.current;
    if (!now) return;
    const held = sending.some((w) => w.sessionId === now.item.sessionId && w.card.id === now.item.card.id);
    if (held) now.listed = true;
    else if (now.listed) {
      about.current = null;
      setSaid("");
    }
  }, [sending]);

  const failed = useCallback((why: string) => {
    about.current = null;
    setSaid(why);
    latest.current.onFailure(why);
  }, []);

  const put = useCallback(
    (item: Waiting, answer: QueueAnswer) => {
      about.current = { item, listed: false };
      const where = latest.current.sessionName(item.sessionId);
      latest.current.outbox.hold(item, answer).then(
        (wait) => {
          if (wait === null) return failed(`Not sent: the card in ${where} was already answered or closed.`);
          if (wait > 0) return setSaid(`Your answer goes to ${where} in ${wait / 1000} seconds. U undoes it.`);
          // It leaves right away, and this line is about that, so it stays.
          if (about.current?.item === item) about.current = null;
          setSaid(`Your answer went to ${where}.`);
        },
        (err: unknown) => failed(`Not sent: ${errorText(err)}`),
      );
    },
    [failed],
  );

  /** Takes an answer back; resolves true when its card waits again, so the caller can open it. */
  const undo = useCallback(
    async (cardId: string) => {
      about.current = null;
      try {
        if (await latest.current.outbox.undo(cardId)) {
          setSaid("Undone. The card is open again.");
          return true;
        }
        failed("Too late to undo: that answer has left.");
      } catch (err) {
        failed(`Couldn't undo: ${errorText(err)}`);
      }
      return false;
    },
    [failed],
  );

  return { said, put, undo };
}
