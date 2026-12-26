// MoonVane's Review tab (plan step 6b2, 6c): what Claude changed in one session, as a file list and a unified diff, with
// line comments that Approve or Request changes sends to the session as one message.

import type { FileDiff, Hunk } from "@moonvane/core";
import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReviewScope } from "../../main/sessions/review.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import type { WorkLeft } from "../../ui/components/SessionRow.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { isSelecting, letGo, useCursor } from "../code/code-field.js";
import { errorText } from "../error-text.js";
import { isMac, modKey, windowKey } from "../keys.js";
import { useSplit } from "./code-look.js";
import { commentsByFile, type DraftComment, reviewMessage, type Spot, type Verdict } from "./comments.js";
import { Diffs, useDiffs } from "./Diffs.js";
import { FileList } from "./FileList.js";
import { backToWriting, commentOnSelection } from "./range.js";
import { readDrafts, readViewed, writeDrafts, writeViewed } from "./session-kept.js";
import { LayoutPick, ShellBody, shellKeys, useShell } from "./shell.js";
import { inListOrder } from "./tree.js";
import { isChanged, isViewed, type Viewed } from "./viewed.js";

const SCOPES: { scope: ReviewScope; label: string }[] = [
  { scope: "turn", label: "This turn" },
  { scope: "looked", label: "Since I looked" },
  { scope: "review", label: "Since my review" },
  { scope: "session", label: "Whole session" },
  { scope: "branch", label: "Branch vs main" },
  { scope: "uncommitted", label: "Not committed" },
];

/** ⌘↵ approves and ⇧⌘↵ asks for changes, also from a box. */
const verdictOf = (e: KeyboardEvent): Verdict | null =>
  (e.metaKey || e.ctrlKey) && e.key === "Enter" ? (e.shiftKey ? "changes" : "approve") : null;

/** The keys that act on selected code, while some is. */
export const selectionKeys = (mac: boolean): [string, string][] => [
  ["C", "comment on the selection"],
  [modKey(mac, "C"), "copy"],
  ["Esc", "let go"],
];

type Loaded =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; files: FileDiff[]; scope: ReviewScope; round: number };

/**
 * What Review was asked to show: This turn, what changed since you looked, what isn't committed, or one file among all
 * the session changed, or among all its `branch` changed since it left main.
 */
export type ReviewAsk = "turn" | "looked" | "uncommitted" | "branch" | { path: string; branch?: true };

type ReviewProps = {
  sessionId: string;
  /** The session's link, which its drafts and the files you viewed are kept under: `sessionId` is another at each launch. */
  link: string;
  /** The bridge's `moonvane.review.diff`. */
  diff: (sessionId: string, scope: ReviewScope) => Promise<FileDiff[]>;
  /** Told once a review is sent: the window closes Review, and main starts Since my review again from now. */
  reviewed: (sessionId: string) => Promise<void>;
  /** Sends a message to the session, as the message box does. */
  send: (text: string) => void;
  /** The bridge's `moonvane.review.lines`: a file's lines by blob id, for the unchanged lines between hunks. */
  lines: (sessionId: string, blob: string) => Promise<string[]>;
  /** The bridge's `moonvane.review.revert`: takes one hunk back out of the file. */
  revert: (sessionId: string, path: string, hunk: Hunk) => Promise<void>;
  /** The bridge's `moonvane.review.open`: opens a file in Antigravity, at a line. */
  open: (sessionId: string, path: string, line: number | null) => Promise<void>;
  /** The chat's approval card or a mockup asked for this; `onAskShown` says the view switched, so it asks only once. */
  ask?: ReviewAsk | null;
  onAskShown?: () => void;
  /** The tool an approval card in the chat waits on: the review's verdict is a message and doesn't answer it. */
  approvalWaiting?: string | null;
  /** Whether the view shows, not kept behind the session's chat: shown again, it reads the diff again. */
  shown?: boolean;
  /** What the session's folder has left to commit and push: with nothing left, the review says so. */
  workLeft?: WorkLeft | undefined;
  /** ⌘L: back to the session's chat, with the caret in its message box. */
  onChat: () => void;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
};

const NONE: Viewed = new Map();

export function ReviewView(props: ReviewProps) {
  const {
    sessionId,
    link,
    diff,
    reviewed,
    send,
    lines,
    revert,
    open,
    ask,
    onAskShown,
    approvalWaiting,
    shown = true,
    workLeft,
    onChat,
    mac = isMac(),
  } = props;
  const [scope, setScope] = useState<ReviewScope>("review");
  const [split, setSplit] = useSplit();
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [viewed, setViewedNow] = useState(NONE);
  const [drafts, setDraftsNow] = useState<DraftComment[]>([]);
  const [viewedError, setViewedError] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [writing, setWriting] = useState<Spot | null>(null);
  // Bumped after a review is sent or a hunk reverted, so the diff reads again.
  const [round, setRound] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  // The file a mockup asked for, until it is found in the diffs, or the read it asked for doesn't have it.
  const [goTo, setGoTo] = useState<string | null>(null);

  // The next read was asked for: in the scope it shows, the view keeps its diffs meanwhile, and with them a comment
  // being written.
  const keepDiffs = useRef(false);
  // The next read of the branch was asked for: work committed on main itself isn't in it, so then the session shows.
  const orSession = useRef(false);

  // An ask switches the scope; drafts and viewed marks stay. But for This turn the diff reads again, since this view may
  // have stayed behind the session while Claude changed it.
  useEffect(() => {
    if (!ask) return;
    if (ask === "turn") setScope("turn");
    else {
      setScope(typeof ask === "string" ? ask : ask.branch ? "branch" : "session");
      setRound((n) => n + 1);
      if (typeof ask !== "string") setGoTo(ask.path);
      orSession.current = ask === "branch";
      keepDiffs.current = true;
    }
    onAskShown?.();
  }, [ask, onAskShown]);

  // Claude may have changed the files while the view was behind the chat. A comment being written keeps the diff it is on.
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current && writing === null) {
      setRound((n) => n + 1);
      keepDiffs.current = true;
    }
    wasShown.current = shown;
  }, [shown, writing]);

  // What was viewed and drafted belongs to one session's review; another session can change a file of the same name.
  useEffect(() => {
    setWriting(null);
    try {
      setViewedNow(readViewed(link));
      setViewedError(null);
    } catch (err) {
      setViewedNow(NONE);
      setViewedError(`Couldn't read which files you viewed: ${errorText(err)}`);
    }
    try {
      setDraftsNow(readDrafts(link, sessionId));
      setDraftError(null);
    } catch (err) {
      setDraftsNow([]);
      setDraftError(`Couldn't read your drafts: ${errorText(err)}`);
    }
  }, [link, sessionId]);

  const setDrafts = (next: DraftComment[]) => {
    try {
      writeDrafts(link, next);
      setDraftError(null);
    } catch (err) {
      // Shown, and the drafts stay on screen so their text can be copied out.
      setDraftError(`Couldn't keep your drafts: ${errorText(err)}`);
    }
    setDraftsNow(next);
  };

  useEffect(() => {
    let current = true;
    const keep = keepDiffs.current;
    keepDiffs.current = false;
    const elseSession = orSession.current && scope === "branch";
    if (elseSession) orSession.current = false;
    setLoaded((was) => (keep && was.state === "ready" && was.scope === scope ? was : { state: "loading" }));
    diff(sessionId, scope).then(
      (files) => {
        if (!current) return;
        if (elseSession && files.length === 0) setScope("session");
        else setLoaded({ state: "ready", files, scope, round });
      },
      (err: unknown) => current && setLoaded({ state: "error", message: errorText(err) }),
    );
    return () => {
      current = false;
    };
  }, [diff, sessionId, scope, round]);

  const mark = (marked: FileDiff[], on: boolean) => {
    const next = new Map(viewed);
    for (const f of marked) {
      if (on) next.set(f.path, f.blob);
      else next.delete(f.path);
    }
    try {
      writeViewed(link, next);
      setViewedError(null);
    } catch (err) {
      setViewedError(`Couldn't keep which files you viewed: ${errorText(err)}`);
    }
    setViewedNow(next);
  };
  const toggle = (f: FileDiff) => mark([f], !isViewed(viewed, f));

  // In the file list's order, so V and [ ] go down it: folders before files, and the generated ones last.
  const files = useMemo(() => (loaded.state === "ready" ? inListOrder(loaded.files, null) : []), [loaded]);
  const nothingToSend = {
    approve: loaded.state === "ready" && files.length === 0 && drafts.length === 0,
    changes: drafts.length === 0,
  };

  const finish = (verdict: Verdict) => {
    if (nothingToSend[verdict]) return;
    const label = SCOPES.find((s) => s.scope === scope)?.label ?? scope;
    try {
      const message = reviewMessage(verdict, label, drafts);
      if (message.length > MESSAGE_CHARS)
        throw new Error(`it is longer than the ${MESSAGE_CHARS} characters a message may have.`);
      send(message);
    } catch (err) {
      // The drafts stay, so nothing is lost when the session isn't running.
      setSendError(`The review wasn't sent: ${errorText(err)}`);
      return;
    }
    setDrafts([]);
    setWriting(null);
    setSendError(null);
    // What was just reviewed is settled: the next look is at what came after it.
    setScope("review");
    reviewed(sessionId).then(
      () => setRound((n) => n + 1),
      (err: unknown) => setSendError(`The review was sent, but Since my review didn't move: ${errorText(err)}`),
    );
  };

  const diffs = useDiffs(files, viewed);
  const { go, pane, refocus } = diffs;
  const selecting = useCursor(() => isSelecting() && pane.current?.contains(document.activeElement) === true);
  useEffect(() => {
    if (goTo === null || loaded.state === "loading") return;
    if (loaded.state === "ready" && loaded.scope !== scope) return;
    // A file Claude has changed back has no diff in the new read either; the view then shows the rest.
    if (go({ path: goTo, line: null }) || loaded.state === "error" || loaded.round === round) setGoTo(null);
  }, [goTo, loaded, scope, round, go]);

  const write = (spot: Spot | null) => {
    if (spot === null || !backToWriting(pane.current)) setWriting(spot);
    if (spot === null) refocus();
  };
  // Held down after ⌘↵ kept a comment, it would send the review too.
  const finishWithKey = (e: KeyboardEvent, verdict: Verdict) => e.repeat || finish(verdict);
  const toggleAt = (at: Element) => {
    const file = diffs.fileForV(at);
    if (file) toggle(file);
  };
  const root = useRef<HTMLElement>(null);
  const shell = useShell(root, diffs, toggleAt);
  const onKeyDown = (e: KeyboardEvent) => {
    if (letGo(e) || commentOnSelection(e, pane.current, write)) return;
    const verdict = verdictOf(e);
    if (!verdict) return void shell.onKey(e);
    e.preventDefault();
    finishWithKey(e, verdict);
  };
  // On the window: nothing here has the focus as the review opens, and the message box behind it takes no keys.
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (windowKey(e, mac) !== "l" || sheetOpen()) return;
      e.preventDefault();
      onChat();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, mac, onChat]);

  const revertHunk = useCallback(
    (path: string, h: Hunk) => revert(sessionId, path, h).then(() => setRound((n) => n + 1)),
    [revert, sessionId],
  );
  const openFile = useCallback((path: string, line: number | null) => open(sessionId, path, line), [open, sessionId]);

  return (
    <section
      className="kd-review"
      aria-label="Review changes"
      ref={root}
      data-narrow={shell.narrow || undefined}
      onKeyDown={onKeyDown}
    >
      <header className="kd-review-bar">
        <h2 className="kd-review-title">Review</h2>
        <fieldset className="kd-review-scopes">
          <legend className="kd-sr-only">Scope</legend>
          {SCOPES.map((s) => (
            <button
              key={s.scope}
              type="button"
              aria-pressed={scope === s.scope}
              className="kd-review-scope"
              onClick={() => setScope(s.scope)}
            >
              {s.label}
            </button>
          ))}
        </fieldset>
        <LayoutPick split={split} onSplit={setSplit} />
        <span className="kd-review-verdict">
          <Button
            variant="secondary"
            kbd={modKey(mac, "↵", true)}
            disabled={nothingToSend.changes}
            onClick={() => finish("changes")}
          >
            {drafts.length > 0 ? `Request changes · ${drafts.length}` : "Request changes"}
          </Button>
          <Button
            variant="primary"
            kbd={modKey(mac, "↵")}
            disabled={nothingToSend.approve}
            onClick={() => finish("approve")}
          >
            Approve
          </Button>
        </span>
      </header>
      {sendError && (
        <p className="kd-review-error" role="alert">
          {sendError}
        </p>
      )}
      {draftError && (
        <p className="kd-review-error" role="alert">
          {draftError}
        </p>
      )}
      {viewedError && (
        <p className="kd-review-error" role="alert">
          {viewedError}
        </p>
      )}
      {approvalWaiting && (
        <p className="kd-review-note" role="status">
          Approve {approvalWaiting}? is still waiting in the chat. This review's verdict goes to Claude as a message and
          doesn't answer it.
        </p>
      )}
      {workLeft?.files === 0 && workLeft.commits === 0 && scope !== "uncommitted" && files.length > 0 && (
        <p className="kd-review-note" role="status">
          All of this is committed already, with nothing left to push.
        </p>
      )}
      {loaded.state === "loading" && <p className="kd-review-note">Reading the changes…</p>}
      {loaded.state === "error" && (
        <p className="kd-review-error" role="alert">
          {loaded.message}
        </p>
      )}
      {loaded.state === "ready" && files.length === 0 && (
        <EmptyState scene="same" line="No changes in this scope. Claude's edits show here as it makes them.">
          {/* The narrower scopes can be empty while the session changed files; Whole session shows them. */}
          {(scope === "turn" || scope === "looked" || scope === "review") && (
            <Button variant="secondary" onClick={() => setScope("session")}>
              Whole session
            </Button>
          )}
        </EmptyState>
      )}
      {files.length > 0 && (
        <>
          <ShellBody
            shell={shell}
            of={diffs}
            list={
              <FileList
                files={files}
                here={diffs.inView.file?.path}
                isViewed={(f) => isViewed(viewed, f)}
                isChanged={(f) => isChanged(viewed, f)}
                onToggleViewed={toggle}
                onMarkAll={mark}
                comments={commentsByFile(drafts)}
                onPick={(f) => go({ path: f.path, line: null })}
                onOpen={(f) => open(sessionId, f.path, f.hunks[0]?.newStart ?? null)}
                filter={shell.filter}
              />
            }
          >
            <div className="kd-review-main">
              <Diffs
                of={diffs}
                acts={{
                  onToggle: toggle,
                  onWrite: write,
                  onAdd: (d) => {
                    setDrafts([...drafts, d]);
                    write(null);
                  },
                  onDiscard: (d) => {
                    setDrafts(drafts.filter((x) => x !== d));
                    refocus();
                  },
                  lines: (f) => lines(sessionId, f.blob ?? ""),
                }}
                writing={writing}
                notes={drafts.map((d) => ({ ...d, kind: "draft" }))}
                file={(f) => ({
                  folded: isViewed(viewed, f),
                  drafts: drafts.filter((d) => d.path === f.path),
                  revert: revertHunk,
                  onOpen: openFile,
                  split,
                  mac,
                })}
              />
            </div>
          </ShellBody>
          <KeysFooter
            hints={
              selecting
                ? selectionKeys(mac).map(([k, what]): KeyHint => [[k], what])
                : [...shellKeys(mac), [[modKey(mac, "L")], "chat"]]
            }
          />
        </>
      )}
    </section>
  );
}
