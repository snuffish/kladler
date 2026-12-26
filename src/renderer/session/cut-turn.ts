// The turn MoonVane closed in the middle of. Claude Code stores it as one you stopped after a quit, and as one that is
// done after a crash, so the window says how it ended.

import { type CutBy, STEERED_FLAG, TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";

/** The message that started the newest turn. */
export const newestTurn = (messages: readonly UIMessage[]): UIMessage | undefined =>
  messages.findLast((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);

/** Whether the newest turn got to its end all the same: Claude goes on for some seconds after a crash. */
export function gotToItsEnd(messages: readonly UIMessage[]): boolean {
  const from = newestTurn(messages);
  const end = (from?.metadata?.[TURN_FLAG] as TurnInfo | undefined)?.end;
  // A turn ends on Claude's words, and one that was cut off nearly always on a call.
  return end === "done" && messages.at(-1)?.role === "assistant" && messages.at(-1)?.parts.at(-1)?.type === "text";
}

/** `messages` with the turn that message `id` started ended by how MoonVane closed. */
export function withCut(messages: readonly UIMessage[], id: string, by: CutBy): readonly UIMessage[] {
  return messages.map((m) => {
    const info = m.metadata?.[TURN_FLAG] as TurnInfo | undefined;
    if (m.id !== id || !info) return m;
    return { ...m, metadata: { ...m.metadata, [TURN_FLAG]: { ...info, end: "stopped", cut: by } satisfies TurnInfo } };
  });
}
