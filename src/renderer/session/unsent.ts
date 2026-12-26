// Has main keep what a session hasn't been sent (`waiting-messages.json`): only the window has the messages that wait
// for Claude's turn to end, so without it a quit or a crash loses them. They come back as a draft in the message box.

import { useEffect, useRef } from "react";
import type { UnsentMessage } from "../../shared/ipc.js";
import type { useAttachments } from "../chat/images.js";
import type { SessionClient, SessionClientSnapshot } from "./session-client.js";
import type { SessionViews } from "./session-views.js";

/** How long a change to the draft waits for the next one, so not every key writes a file. */
const TYPING_MS = 300;

type Store = {
  read: (id: string) => Promise<UnsentMessage[]>;
  keep: (id: string, messages: readonly UnsentMessage[]) => Promise<void>;
  onFailure: (what: string, err: unknown) => void;
};

/** What a session hasn't been sent, in the order you wrote it. */
const unsentIn = ({ taken, unsent, queue }: SessionClientSnapshot): UnsentMessage[] => [
  ...(taken ? [taken] : []),
  ...unsent,
  ...queue.map(({ text, images }) => ({ text, images })),
];

type Followed = { stop: () => void; look: () => void };

/**
 * Keeps what one session hasn't been sent from now on, `before` being what is kept, and `firsts` what it gets once it
 * runs. `look` is for when those may have changed.
 */
function follow(
  client: SessionClient,
  firsts: () => UnsentMessage[],
  before: number,
  save: (messages: UnsentMessage[]) => void,
): Followed {
  let last = client.getSnapshot();
  let starting = firsts().length;
  let typing: ReturnType<typeof setTimeout> | undefined;
  const now = () => {
    clearTimeout(typing);
    starting = firsts().length;
    save([...firsts(), ...unsentIn(client.getSnapshot())]);
  };
  if (starting + unsentIn(last).length !== before) now();
  const off = client.subscribe(() => {
    const next = client.getSnapshot();
    const { queue, unsent, taken } = last;
    last = next;
    if (next.queue !== queue || next.unsent !== unsent || (next.taken === null) !== (taken === null)) now();
    else if (next.taken !== taken) {
      clearTimeout(typing);
      typing = setTimeout(now, TYPING_MS);
    }
  });
  return {
    stop: () => {
      off();
      clearTimeout(typing);
    },
    look: () => {
      if (firsts().length !== starting) now();
    },
  };
}

/** Gives each session of `views` what it hadn't been sent when MoonVane closed, and keeps what it isn't sent from then on. */
export function keepUnsent(views: SessionViews, { read, keep, onFailure }: Store): void {
  const followed = new Map<string, Followed>();
  const start = async (id: string, isReview: boolean) => {
    const client = views.client(id);
    const messages = await read(id).catch((err: unknown) => {
      onFailure("the messages that waited", err);
      return [];
    });
    if (!followed.has(id)) return;
    // A review's questions stand among its lines, each with a Send of its own, so there is no box for a draft.
    client.bringBack(messages, isReview ? "queue" : "box");
    const save = (unsent: UnsentMessage[]) =>
      void keep(id, unsent).catch((err: unknown) => onFailure("keeping a message that waits", err));
    followed.set(
      id,
      follow(client, () => views.firstsOf(id), messages.length, save),
    );
  };
  const look = () => {
    const listed = views.getSnapshot();
    const ids = new Set(listed.map(({ info }) => info.id));
    for (const [id, { stop, look }] of followed) {
      if (ids.has(id)) {
        look();
        continue;
      }
      stop();
      followed.delete(id);
    }
    for (const { info } of listed) {
      if (followed.has(info.id)) continue;
      followed.set(info.id, { stop: () => undefined, look: () => undefined });
      void start(info.id, info.pull !== undefined);
    }
  };
  views.subscribe(look);
  look();
}

/** Puts what came back in an empty message box, and tells the client what is left of it there until it is sent or deleted. */
export function useUnsent(
  client: SessionClient,
  { unsent }: SessionClientSnapshot,
  [draft, setDraft]: [string, (text: string) => void],
  { attachments, restore }: ReturnType<typeof useAttachments>,
): void {
  // "putting" until the box has what is put in it: an effect that runs before that must not see an emptied box.
  const holds = useRef<"no" | "putting" | "yes">("no");
  const isEmpty = draft === "" && attachments.length === 0;
  useEffect(() => {
    if (holds.current === "no" || (holds.current === "putting" && isEmpty)) return;
    holds.current = isEmpty ? "no" : "yes";
    const images = attachments.map(({ mimeType, data }) => ({ mimeType, data }));
    client.holdTaken(isEmpty ? null : { text: draft, images });
  }, [client, draft, attachments, isEmpty]);
  useEffect(() => {
    if (holds.current !== "no" || !isEmpty || unsent.length === 0) return;
    const taken = client.takeUnsent();
    if (!taken) return;
    holds.current = "putting";
    setDraft(taken.text);
    restore(taken.images);
  }, [client, unsent, isEmpty, setDraft, restore]);
}
