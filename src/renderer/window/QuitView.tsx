// What ⌘Q asks while sessions are busy (boards QA-asks and QA-waits): a dialog with what quitting would cut off, then a
// strip under the title bar for as long as MoonVane waits for them.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useRef, useSyncExternalStore } from "react";
import type { QuitAnswer, QuitSession, Quitting } from "../../shared/quitting.js";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { agentsAtWork } from "../chat/agents.js";
import { phaseOf } from "../chat/ChatLog.js";
import { toolResults } from "../chat/turn.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import type { SessionClientSnapshot } from "../session/session-client.js";
import type { SessionSnapshot, SessionViews } from "../session/session-views.js";
import { counted, nameOf } from "./sessions.js";
import "./quit-view.css";

/** What a session is doing, and what of it goes when you quit now. */
export function cutWords({ allowed, asks }: Omit<QuitSession, "id">, snap: SessionClientSnapshot): string {
  const { state, messages, queue } = snap;
  const agents = agentsAtWork(state.subagents);
  const does = () => {
    if (state.busy) return `${phaseOf(messages, toolResults(messages), 0)}.`;
    if (agents > 0) return agents === 1 ? "A subagent works on." : `${agents} subagents work on.`;
    return "Something it started still runs.";
  };
  const words = () => {
    if (allowed && "runs" in allowed)
      return `You just allowed ${allowed.runs}. It runs to its end if you wait, and not at all if you quit now.`;
    if (allowed)
      return `You just let it start ${counted(allowed.starts, "session")}. ${allowed.starts === 1 ? "It starts" : "They start"} if you wait, and not at all if you quit now.`;
    if (asks) return "Waits for your answer. If you quit now, the question is gone and Claude has to ask again.";
    return does();
  };
  const waiting =
    queue.length === 0
      ? ""
      : queue.length === 1
        ? "Your message that waits becomes a draft if you quit now."
        : `Your ${queue.length} messages that wait become a draft if you quit now.`;
  return [words(), waiting].filter(Boolean).join(" ");
}

interface QuitViewProps {
  quitting: Quitting;
  views: Pick<SessionViews, "client">;
  sessions: readonly SessionSnapshot[];
  notice: (text: string) => void;
}

export function QuitView({ quitting, views, sessions, notice }: QuitViewProps) {
  const answer = (to: QuitAnswer) =>
    void bridge()
      .quit.answer(to)
      .catch((err: unknown) => notice(`Couldn't answer whether to quit: ${errorText(err)}`));
  // One that was archived meanwhile is gone from the list before main counts again.
  const busy = quitting.sessions.flatMap((s) => {
    const info = sessions.find((l) => l.info.id === s.id)?.info;
    return info ? [{ ...s, name: nameOf(info) }] : [];
  });
  const count = Math.max(busy.length, 1);
  if (quitting.phase === "waits") {
    const asking = busy.filter((s) => s.asks && !s.allowed).map((s) => s.name);
    return (
      <div className="kd-quit-waits" role="status">
        <p>
          <strong>MoonVane quits when {count === 1 ? "a session is" : `${count} sessions are`} done.</strong>
          {asking.length > 0 && ` ${asking.join(" and ")} ${asking.length === 1 ? "waits" : "wait"} for your answer.`}
        </p>
        <Button variant="quiet" onClick={() => answer("stay")}>
          Don't quit
        </Button>
        <Button variant="secondary" onClick={() => answer("now")}>
          Quit now
        </Button>
      </div>
    );
  }
  return <Asks busy={busy} count={count} views={views} answer={answer} />;
}

function Asks(props: {
  busy: readonly (QuitSession & { name: string })[];
  count: number;
  views: Pick<SessionViews, "client">;
  answer: (to: QuitAnswer) => void;
}) {
  const { busy, count, views, answer } = props;
  const body = useRef<HTMLDivElement>(null);
  const title = `Quit while ${count === 1 ? "a session is" : `${count} sessions are`} busy?`;
  // The window behind it has keys of its own. On Windows no menu has ⌘Q, so it is the dialog's here.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.repeat) return;
    const to = e.key === "Enter" ? "later" : e.key === "q" && (e.metaKey || e.ctrlKey) ? "now" : null;
    if (to === null || (to === "later" && e.target instanceof HTMLButtonElement)) return;
    e.preventDefault();
    answer(to);
  };
  return (
    <Dialog open onOpenChange={(next) => !next && answer("stay")}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-quit"
        aria-label={title}
        initialFocus=".kd-quit .kd-sheet-body"
        onKeyDown={onKeyDown}
      >
        <div className="kd-sheet-body" ref={body} tabIndex={-1}>
          <h2 className="kd-sheet-title">{title}</h2>
          <ul className="kd-quit-list">
            {busy.map((s) => (
              <li key={s.id}>
                <strong>{s.name}</strong>
                <Cut session={s} client={views.client(s.id)} />
              </li>
            ))}
          </ul>
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="quiet" kbd="Esc" onClick={() => answer("stay")}>
            Cancel
          </Button>
          <Button variant="secondary" kbd={modKey(isMac(), "Q")} onClick={() => answer("now")}>
            Quit now
          </Button>
          <Button variant="primary" kbd="↵" onClick={() => answer("later")}>
            Quit when {count === 1 ? "it is" : "they are"} done
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function Cut({ session, client }: { session: QuitSession; client: ReturnType<SessionViews["client"]> }) {
  return <span>{cutWords(session, useSyncExternalStore(client.subscribe, client.getSnapshot))}</span>;
}
