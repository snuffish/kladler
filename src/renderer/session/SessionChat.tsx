// A session's chat once the session has stopped (plan CO11): what main says of its end goes into the conversation, and
// both Start it again and a message start it again.

import { TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { asksYou } from "../../shared/cards.js";
import { shortName } from "../../shared/session-name.js";
import { ChatColumn, type ChatColumnProps } from "../chat/ChatColumn.js";
import { coordinatorStopped, type Stopped } from "../chat/Stopped.js";
import { saidBy } from "../chat/said.js";
import type { TurnWords } from "../chat/TurnState.js";
import { useWaited } from "../chat/WaitingBand.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { counted, nameOf, shortPath } from "../window/sessions.js";
import { Switched } from "./Switched.js";
import type { First, SessionViews } from "./session-views.js";

export type StoppableViews = Pick<SessionViews, "subscribe" | "getSnapshot" | "startAgain" | "makeFolder">;

/** How the turn that message `m` started went; undefined for a message that started none. */
export const infoOf = (m: UIMessage | undefined) => m?.metadata?.[TURN_FLAG] as TurnInfo | undefined;

/** The messages with the turn that still ran when the process ended cut short then: its own end never came. */
function cutAt(messages: readonly UIMessage[], at: number): readonly UIMessage[] {
  const last = messages.findLastIndex((m) => infoOf(m) !== undefined);
  const info = infoOf(messages[last]);
  if (!info || info.endedAt !== undefined) return messages;
  const cut = { ...info, endedAt: at, end: "error" } satisfies TurnInfo;
  return messages.map((m, i) => (i === last ? { ...m, metadata: { ...m.metadata, [TURN_FLAG]: cut } } : m));
}

/** `The session's process ended.` */
function titleOf(info: SessionInfo, gone: boolean, turn: TurnInfo | undefined): string {
  const { error, exitCode, state, coordinator, folderGone } = info;
  if (folderGone) return `This ${coordinator ? "coordinator" : "session"}'s folder is gone.`;
  const it = coordinator ? "The coordinator" : "The session";
  if (error === undefined) return `You stopped ${it.toLowerCase()}.`;
  if (state === "stopped" && exitCode === undefined) return `${it} didn't start.`;
  if (!coordinator) return "The session's process ended.";
  return gone ? "The coordinator stopped. Its process ended." : coordinatorStopped({ error, tries: turn?.tries });
}

/** `Your files are as Claude left them: 3 files not committed in lanes/42-export.`; "" for a session that changes none. */
function filesLeft({ workLeft, branch, readOnly }: SessionInfo): string {
  if (readOnly) return "";
  const left = workLeft?.files ? `: ${counted(workLeft.files, "file")} not committed` : "";
  return `Your files are as Claude left them${left}${left && branch ? ` in ${branch.name}` : ""}.`;
}

/** Whether the band doesn't say why a start failed: with a folder gone, it doesn't say that it was tried. */
const isNews = (failed: string, { error, folderGone }: SessionInfo) => failed !== error || folderGone !== undefined;

/** What is left of a folder that is gone, and what the way on needs. */
function branchLeft({ folderGone, branch }: SessionInfo): string {
  const lost = folderGone?.lost;
  if (lost === undefined) return "";
  if (!lost || !branch) return "It was moved or removed outside MoonVane. Put it back to go on here.";
  const its = lost.commits > 0 ? `still has its ${counted(lost.commits, "commit")}` : "is still there";
  return `It was removed outside MoonVane. The branch ${branch.name} ${its}. What wasn't committed went with the folder.`;
}

/** What the band says and offers of a session whose folder is gone, in place of why its process ended. */
function goneBand(info: SessionInfo, at: number, onArchive: (() => void) | undefined): Partial<Stopped> {
  const { folderGone, cwd } = info;
  if (!folderGone) return {};
  const when = clockTime(at, Date.now());
  return {
    error: folderGone.lost?.place ?? shortPath(cwd),
    next: branchLeft(info),
    state: "Its folder is gone",
    when: folderGone.atLaunch ? `since MoonVane opened at ${when}` : `since ${when}`,
    start: folderGone.lost ? "Make the folder again" : undefined,
    onArchive,
  };
}

/**
 * Starts a session again, with what you wrote to it if you did; true once it runs. `failed` says why it couldn't, until
 * that session runs after all.
 */
export function useStartAgain(views: StoppableViews) {
  const [failed, setFailed] = useState<{ id: string; why: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const start = useCallback(
    async (id: string, first?: First): Promise<boolean> => {
      setFailed(null);
      setStarting(true);
      try {
        const gone = views.getSnapshot().find((s) => s.info.id === id)?.info.folderGone;
        if (gone?.lost) await views.makeFolder(id, first);
        else await views.startAgain(id, first);
        return true;
      } catch (err) {
        setFailed({ id, why: errorText(err) });
        return false;
      } finally {
        setStarting(false);
      }
    },
    [views],
  );
  const goesOn = useSyncExternalStore(views.subscribe, () => {
    const info = views.getSnapshot().find((s) => s.info.id === failed?.id)?.info;
    return !info || (info.state === "running" && info.stoppedAt === undefined);
  });
  useEffect(() => {
    if (failed && goesOn) setFailed(null);
  }, [failed, goesOn]);
  return { failed: failed?.why ?? null, starting, start };
}

/**
 * The chat of session `id` as it is while the session is stopped: no card waits, whatever its process said last, the
 * turn it ran was cut short, and a message starts it again. `next` is what the band says after why it stopped, and
 * `onArchive` archives it.
 */
export function useStopped(
  views: StoppableViews,
  id: string,
  chat: ChatColumnProps,
  { next, onArchive }: { next?: string; onArchive?: () => void },
): ChatColumnProps {
  const { failed, starting, start } = useStartAgain(views);
  const getInfo = () => views.getSnapshot().find((s) => s.info.id === id)?.info;
  const info = useSyncExternalStore(views.subscribe, getInfo);
  const at = info?.stoppedAt;
  // A coordinator whose request failed still has its process.
  const gone = info !== undefined && (info.state !== "running" || (at !== undefined && chat.stopped));
  const messages = useMemo(
    () => (gone && at !== undefined ? cutAt(chat.messages, at) : chat.messages),
    [gone, at, chat.messages],
  );
  const onStart = useCallback(() => void start(id), [start, id]);
  if (!info || (info.state === "running" && at === undefined)) return chat;
  // The band says why a start failed.
  const errors = [...chat.errors, ...(failed !== null && isNews(failed, info) ? [failed] : [])];
  const quiet = gone ? { messages, cards: [], rewind: undefined } : {};
  if (at === undefined) return { ...chat, ...quiet, errors };
  const when = clockTime(at, Date.now());
  const turns = info.turns ? `, after ${counted(info.turns, "turn")}` : "";
  return {
    ...chat,
    ...quiet,
    errors,
    ended: {
      title: titleOf(info, gone, infoOf(messages.findLast((m) => infoOf(m) !== undefined))),
      error: info.error ?? "",
      next: next ?? filesLeft(info),
      when: info.coordinator ? when : `${when}${turns}`,
      onStart,
      keys: chat.visible,
      ...goneBand(info, at, onArchive),
    },
    ...(gone && {
      // Until it is known whether what you wrote went, nothing new goes in the box.
      live: !starting,
      send: (text: string) => {
        const { attachments, removeAttachment, setDraft } = chat;
        setDraft("");
        const images = attachments.map(({ mimeType, data }) => ({ mimeType, data }));
        void start(id, { text, images }).then((went) => {
          // What you wrote stays yours until it went.
          if (!went) setDraft(text);
          else for (const a of attachments) removeAttachment(a.id);
        });
      },
      sendBeside: (text: string) =>
        void start(id, { text, images: [] }).then((went) => {
          if (!went) chat.setDraft([chat.draft, text].filter(Boolean).join("\n\n"));
        }),
    }),
  };
}

/** How a session stands that was told a message of its coordinator's no longer stands: it does nothing more on it. */
const waitsForWord = (): TurnWords => ({ ring: "idle", title: "Waiting", detail: "for a word from you" });

/** A session's chat. One a coordinator started also says when it waits for your reply, and to whom you write it. */
export function SessionChat({
  views,
  id,
  onArchive,
  ...chat
}: ChatColumnProps & { views: StoppableViews; id: string; onArchive: () => void }) {
  const info = useSyncExternalStore(views.subscribe, () => views.getSnapshot().find((s) => s.info.id === id)?.info);
  const asking = info && asksYou(info) ? info : null;
  const waited = useWaited(asking?.asked.at);
  const asked = (): TurnWords => ({
    ...{ ring: "waiting", title: "Asked you" },
    detail: waited ? `${waited} ago, in the chat` : "in the chat",
  });
  // What you write while Claude is told so goes into that turn.
  const newest = chat.messages.findLast((m) => m.role === "user");
  const takenBack = newest && saidBy(newest)?.takenBack !== undefined;
  return (
    <ChatColumn
      {...useStopped(views, id, chat, { onArchive })}
      {...(asking && { placeholder: `Reply to ${shortName(nameOf(asking))}` })}
      rest={asking ? asked : takenBack ? waitsForWord : undefined}
      asks={info?.startedBy !== undefined}
      above={info?.switched && <Switched switched={info.switched} told={chat.busy} />}
    />
  );
}
