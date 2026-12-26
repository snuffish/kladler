// The open cloud session (decision 1546, boards CL-rows, CL-open, CL-done, CL-ended and CL-home-*): where it runs, your task, and what
// GitHub shows of it. Its conversation is on claude.ai, so the chat's column holds no message box.

import { useEffect, useState } from "react";

import type { HomeAnswer, HomeAsk } from "../../main/cloud/cloud-home.js";
import type { Unread } from "../../main/cloud/cloud-pull.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { CloudWork } from "../../main/cloud/cloud-watch.js";
import type { Apart } from "../../main/coordinator/worktrees.js";
import { cloudEnded, cloudSaid, pushedSince, saidOnBranch } from "../../shared/cards.js";
import { cloudHost } from "../../shared/cloud-host.js";
import { Button } from "../../ui/components/Button.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { LineCounts, Mark } from "../chat/Receipt.js";
import { TurnState } from "../chat/TurnState.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import "../chat/ended.css";
import "../chat/receipt.css";
import { cloudHeadline } from "./headline.js";
import "../coordinator/under-turn.css";
import "../coordinator/works-in.css";
import "../session/surface-stage.css";
import { counted, shortPath } from "../window/sessions.js";
import "./cloud.css";
import { GetAsks, HomeAsks, RemoveAsks } from "./CloudAsks.js";
import { CloudWords } from "./CloudWords.js";
import { gotSince } from "./since-words.js";

const MINUTE = 60_000;

/** "09:02, 1 min ago": when claude.ai was opened, and how long that is. */
function openedWords(at: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - at) / MINUTE));
  const ago =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${minutes} min ago`
        : minutes < 1440
          ? `${Math.floor(minutes / 60)} h ago`
          : `${Math.floor(minutes / 1440)} d ago`;
  return `${clockTime(at, now)}, ${ago}`;
}

type CloudViewProps = {
  session: CloudRow;
  now: number;
  /** Opens claude.ai with the task filled in again. */
  onOpen: () => void;
  /** Removes its row; false asks first, where the session may go on. */
  onRemove: (sure: boolean) => void;
  /** Reads GitHub again now. */
  onCheck: () => void;
  /** Asks where the session's folder is now, when it is gone. */
  onFind: () => void;
  /** The bridge's `moonvane.cloud.work`: what the session's branch holds. */
  readWork: (id: string) => Promise<CloudWork | null>;
  /** Opens the session's pull request in the browser. */
  onOpenPull: () => void;
  /** Shows the sheet that opens a pull request from the branch. */
  onNewPull: () => void;
  /** Shows Review of the branch; null while there is nothing to compare. */
  onReview: (() => void) | null;
  /** Brings the session home: a worktree on its branch, and a session in it on this computer. Null asks first. */
  onHome: (answer: HomeAnswer | null) => void;
  /** What it asks first: that, or whether to remove the row. Null while it asks nothing. */
  asks: HomeAsk | "remove" | null;
  /** Whether the keys of what it asks are the window's now. */
  keys: boolean;
  onNotNow: () => void;
  /** That is on its way, so it isn't asked for twice. */
  bringing: boolean;
  /** Shows the session it was brought home to; null while none is open. */
  onShowLocal: (() => void) | null;
  /** Gets what the branch got since into that session's worktree; with `merge`, where both sides moved on. */
  onGet: (merge: boolean) => void;
  /** What each side has, once that asks whether to merge. */
  apart: Apart | null;
};

/** The rows a list shows before it says how many more there are. */
const SHOWN = 8;

/**
 * What the session's branch holds, read again when it has a new commit or its folder was found: null until it is read and where there is
 * nothing to list, and why when the read failed.
 */
function useWork({ session, readWork }: CloudViewProps): CloudWork | { failed: string } | null {
  const [read, setRead] = useState<{ of: string; work: CloudWork | { failed: string } | null } | null>(null);
  const { id } = session;
  // From another folder it is another read: the one before failed when that folder was gone.
  const of = session.pushed && `${id} ${session.pushed.sha} ${session.folder}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new look at GitHub may bring what this lacked.
  useEffect(() => {
    if (!of) return;
    let current = true;
    readWork(id).then(
      (work) => current && setRead({ of, work }),
      (err: unknown) => current && setRead({ of, work: { failed: errorText(err) } }),
    );
    return () => {
      current = false;
    };
  }, [readWork, id, of, session.readAt]);
  return read && read.of === of ? read.work : null;
}

/** The files and commits of the branch (board CL-open), as the receipt of a turn lists what it changed. */
function Work({ work }: { work: CloudWork }) {
  const { files, commits } = work;
  const lines = {
    added: files.reduce((n, f) => n + f.added, 0),
    removed: files.reduce((n, f) => n + f.removed, 0),
  };
  // The newest are the news, so those are the ones a long list keeps.
  const newest = commits.slice(-SHOWN);
  return (
    <div className="kd-receipt">
      <div className="kd-receipt-groups">
        <section className="kd-receipt-group" data-kind="changed">
          <h4 className="kd-receipt-head">
            <span>Changed {counted(files.length, "file")}</span>
            <span className="kd-receipt-aside">
              <LineCounts lines={lines} />
            </span>
          </h4>
          <ul>
            {files.slice(0, SHOWN).map((f) => (
              <li key={f.path} className="kd-receipt-row">
                <span className="kd-receipt-label" title={f.path}>
                  {f.path}
                </span>
                <LineCounts lines={f} />
              </li>
            ))}
          </ul>
          {files.length > SHOWN && <p className="kd-receipt-names">and {files.length - SHOWN} more</p>}
        </section>
        <section className="kd-receipt-group" data-kind="ran">
          <h4 className="kd-receipt-head">
            <span>Pushed {counted(commits.length, "commit")}</span>
            {commits.length > SHOWN && <span className="kd-receipt-aside">the newest {SHOWN}</span>}
          </h4>
          <ul>
            {newest.map((c) => (
              <li key={c.sha} className="kd-receipt-row">
                <Mark status="done" />
                <span className="kd-receipt-label" title={c.subject}>
                  {c.subject}
                </span>
                <span>{c.sha}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** What the branch holds, or why MoonVane couldn't list it. */
function WorkRead({ work }: { work: ReturnType<typeof useWork> }) {
  if (work === null) return null;
  if ("failed" in work)
    return (
      <div className="kd-ended-error">
        <h4 className="kd-ended-title">MoonVane can’t list what the branch holds.</h4>
        <p className="kd-ended-text">{work.failed}</p>
      </div>
    );
  return <Work work={work} />;
}

/**
 * What stands large over the branch: Claude's first sentence while it asks you or says it is done, with the rest under
 * it, else the newest commit.
 */
function headlineOf(session: CloudRow & { pushed: NonNullable<CloudRow["pushed"]> }, now: number) {
  const { pushed } = session;
  const said = cloudSaid(session);
  if (!said || said.text.trim() === "")
    return { title: pushed.subject, from: `Its newest commit, pushed at ${clockTime(pushed.at, now)}.`, said: null };
  const { title, rest } = cloudHeadline(said);
  return {
    title,
    said: rest ? { said, rest } : null,
    from: said.pull
      ? `Claude’s comment on ${said.pull.draft ? "draft " : ""}pull request ${said.pull.number}, ${clockTime(said.at, now)}.`
      : `From Claude’s newest commit, pushed at ${clockTime(said.at, now)}.`,
  };
}

/** Why the branch couldn't be read, in the band an error of a turn has. */
function NotRead({ why, host, onCheck }: { why: string; host: string; onCheck: () => void }) {
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">MoonVane can’t read the branch.</h4>
      <p className="kd-ended-text">{why}</p>
      <p>So this row shows what {host} had when MoonVane last read it.</p>
      <Button variant="secondary" onClick={onCheck}>
        Check again
      </Button>
    </div>
  );
}

/** The folder the branch is read from isn't there (board CL-moved). */
function FolderNotFound({ session, now, onFind, onCheck }: CloudViewProps) {
  const at = session.readAt === null ? "when MoonVane last read it" : `at ${clockTime(session.readAt, now)}`;
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">MoonVane can’t find {shortPath(session.folder)}.</h4>
      <p>
        It was moved, renamed or deleted. This row shows what {cloudHost(session.repository)} had {at}.
      </p>
      <div className="kd-ended-actions">
        <Button variant="primary" onClick={onFind}>
          Find the folder…
        </Button>
        <Button variant="secondary" onClick={onCheck}>
          Check again
        </Button>
      </div>
    </div>
  );
}

const UNREAD_NEXT = {
  missing: " Install GitHub’s CLI and sign in with gh auth login.",
  "signed-out": " Sign in with gh auth login.",
  failed: "",
};

/** Why the pull request couldn't be read (board CL-no-gh), and what that leaves the row without, or with what it `said`. */
function PullNotRead({
  unread,
  host,
  said,
  onCheck,
}: {
  unread: Unread;
  host: string;
  said: boolean;
  onCheck: () => void;
}) {
  const row = said
    ? "shows what GitHub had when MoonVane last read it."
    : "stops at Pushed, and can’t say when Claude asks you something or is done.";
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">MoonVane can’t read the pull request.</h4>
      <p className="kd-ended-text">{unread.why}</p>
      <p>
        {host === "GitHub"
          ? `So this row ${row}${UNREAD_NEXT[unread.kind]}`
          : "So this view can’t show whether there is one. MoonVane reads it with your Azure DevOps sign-in, in Settings › Accounts."}
      </p>
      <Button variant="secondary" onClick={onCheck}>
        Check again
      </Button>
    </div>
  );
}

/** The band over what was last read: the branch that couldn't be read, else the pull request that couldn't. */
function bandOf(props: CloudViewProps) {
  const { session, onCheck } = props;
  const host = cloudHost(session.repository);
  if (session.gone) return <FolderNotFound {...props} />;
  if (session.failed !== null) return <NotRead why={session.failed} host={host} onCheck={onCheck} />;
  if (!session.unread) return null;
  const said = cloudSaid(session) !== null || cloudEnded(session) !== null;
  return <PullNotRead unread={session.unread} host={host} said={said} onCheck={onCheck} />;
}

/** Bring home, or the way to the session that was (board CL-home): from the first push until the work is merged. */
function HomeButton({ bringing, onHome, onShowLocal }: CloudViewProps) {
  if (onShowLocal)
    return (
      <Button variant="secondary" onClick={onShowLocal}>
        Show the local session
      </Button>
    );
  return (
    <Button variant="secondary" disabled={bringing} onClick={() => onHome(null)}>
      {bringing ? "Bringing home…" : "Bring home"}
    </Button>
  );
}

/** The name of the button that gets what the worktree lacks; null where there is nothing to get, or no session to. */
function getsOf({ session, onShowLocal }: CloudViewProps): string | null {
  const { length } = session.lacks ?? [];
  if (!onShowLocal || length === 0 || cloudEnded(session)?.how === "merged") return null;
  return `Get ${counted(length, "commit")}`;
}

/** What the worktree lacks, and what getting it does. */
function sinceWords(session: CloudRow, gets: string, now: number): string {
  const n = session.lacks?.length ?? 0;
  if (pushedSince(session).length === 0)
    return `${cloudHost(session.repository)} has ${counted(n, "commit")} that the worktree lacks. ${gets} puts ${n === 1 ? "it" : "them"} there.`;
  const at = session.home && clockTime(session.home.at, now);
  return `${gotSince(session)} ${counted(n, "commit")} after you brought it home at ${at}. ${gets} puts ${n === 1 ? "it" : "them"} in the worktree.`;
}

/** What Bring home does or did, or why a session whose work was merged has none. */
function homeWords({ session, now, onReview, onShowLocal }: CloudViewProps): string {
  const on = onReview ? "that branch" : session.branch;
  if (onShowLocal && session.home)
    return `Brought home at ${clockTime(session.home.at, now)}: a worktree on ${on}, with a session in it.`;
  const ended = cloudEnded(session);
  if (ended?.how === "merged") return `The work is in ${ended.into}, so there is nothing left to bring home.`;
  return `Bring home makes a worktree on ${on} and starts a session on this computer.`;
}

/** The view's props, and whether what the branch holds is read. */
type ListedProps = CloudViewProps & { listed: boolean };

const RemoveRowAsks = ({ session, keys, listed, onRemove, onNotNow }: ListedProps) => (
  <RemoveAsks {...{ session, keys, listed }} onRemove={() => onRemove(true)} onKeep={onNotNow} />
);

/** Under Get N commits: what the worktree lacks, or what that asks first. */
function UnderGet({ gets, ...props }: ListedProps & { gets: string }) {
  const { session, apart, keys, listed, onGet, onNotNow } = props;
  const asks = { session, name: gets, keys, listed, busy: props.bringing, onNotNow };
  if (apart) return <GetAsks {...asks} apart={apart} onMerge={() => onGet(true)} />;
  return <p className="kd-under-caption">{sinceWords(session, gets, props.now)}</p>;
}

/** Under the buttons: what Review compares, then Bring home, or what that asks first. */
function UnderActions(props: ListedProps) {
  const { session, asks, onReview } = props;
  // Claude may have said more since, or its work be over, which leaves nothing to ask, or something else.
  const how = cloudEnded(session)?.how;
  if (asks === "remove" && !how) return <RemoveRowAsks {...props} />;
  const home = asks === "remove" ? null : asks;
  const stands = home?.said === (saidOnBranch(session)?.what ?? null) && how !== "merged" && (home.apart || !how);
  if (home && stands) return <HomeAsks {...props} asks={home} onAnswer={props.onHome} />;
  const gets = getsOf(props);
  if (gets) return <UnderGet {...props} gets={gets} />;
  return (
    <p className="kd-under-caption">
      {onReview && `Review compares ${session.branch} with ${session.from}. `}
      {homeWords(props)}
    </p>
  );
}

/** What there is to do with a branch that has commits, the likeliest first. */
function PushedActions(props: ListedProps) {
  const { session, onOpen, onRemove, onReview, onShowLocal } = props;
  const { pull } = session;
  const ended = cloudEnded(session);
  const said = cloudSaid(session)?.what;
  const over = ended !== null || said === "done";
  const merged = ended?.how === "merged";
  const gets = getsOf(props);
  return (
    <>
      <div className="kd-under-actions">
        {!over && said === "asks" && (
          <Button variant="primary" onClick={onOpen}>
            Open on claude.ai
          </Button>
        )}
        {onReview && (
          <Button variant={over ? "primary" : "secondary"} kbd={modKey(isMac(), "R", true)} onClick={onReview}>
            Review
          </Button>
        )}
        {gets && (
          <Button variant="secondary" disabled={props.bringing} onClick={() => props.onGet(false)}>
            {gets}
          </Button>
        )}
        {(onShowLocal || !merged) && <HomeButton {...props} />}
        {pull && (
          <Button variant="secondary" onClick={props.onOpenPull}>
            Open pull request {pull.number}
          </Button>
        )}
        {lacksPull(session) && (
          <Button variant="secondary" onClick={props.onNewPull}>
            Open a pull request…
          </Button>
        )}
        {ended && (
          <Button variant="quiet" onClick={() => onRemove(false)}>
            Remove the row
          </Button>
        )}
      </div>
      <UnderActions {...props} />
    </>
  );
}

/**
 * Whether MoonVane can open the branch's pull request (board CL-azure-open): it was read, and has none. On GitHub
 * Claude opens it with its first push.
 */
const lacksPull = ({ repository, pushed, from, pull, readAt, failed, unread }: CloudRow) =>
  cloudHost(repository) === "Azure DevOps" &&
  ![pushed, from, readAt].includes(null) &&
  [pull, failed, unread].every((none) => none === null);

/** Claude's side of the turn: what the repository has of the branch. */
function OnHost(props: CloudViewProps) {
  const { session, now, onOpen, onRemove } = props;
  const { pushed, readAt } = session;
  const host = cloudHost(session.repository);
  const band = bandOf(props);
  const work = useWork(props);
  if (pushed) {
    const { title, from, said } = headlineOf({ ...session, pushed }, now);
    const over = cloudEnded(session) !== null || cloudSaid(session)?.what === "done";
    return (
      <div className="kd-turn-claude">
        <h3 className="kd-sr-only">{host}</h3>
        <div className="kd-result">
          <h4>{title}</h4>
        </div>
        {said && (
          <div className="kd-reply">
            <CloudWords {...said} className="kd-msg kd-read" />
          </div>
        )}
        <p className="kd-under-caption">{from}</p>
        {band}
        {/* Without the folder the band says why, and before GitHub is read the clone may lack the commit. */}
        {!((session.gone || readAt === null) && work && "failed" in work) && <WorkRead work={work} />}
        {/* Done is its last word, and a merge or a close ends it, so whether it works now is no question. */}
        {readAt !== null && !over && (
          <p className="kd-under-caption">
            Read from {host} at {clockTime(readAt, now)}. MoonVane can’t see whether it is working now.
          </p>
        )}
        <PushedActions {...props} listed={work !== null} />
      </div>
    );
  }
  return (
    <div className="kd-turn-claude">
      <h3 className="kd-sr-only">{host}</h3>
      <div className="kd-result">
        <h4>Nothing on {host} yet.</h4>
      </div>
      <div className="kd-reply">
        <div className="kd-msg kd-read">
          <div className="kd-md">
            <p>
              MoonVane opened claude.ai with your task. This row follows the branch <code>{session.branch}</code> from
              Claude’s first push. If you didn’t press send there, open it again.
            </p>
          </div>
        </div>
      </div>
      {band}
      <div className="kd-under-actions">
        <Button variant="primary" onClick={onOpen}>
          Open on claude.ai
        </Button>
        <Button variant="quiet" onClick={() => onRemove(false)}>
          Remove the row
        </Button>
      </div>
      {props.asks === "remove" && <RemoveRowAsks {...props} listed={false} />}
    </div>
  );
}

/** The state under your task: what GitHub last showed, and when. */
function stateOf(session: CloudRow, now: number): { ring: RingState; title: string; detail: string } {
  const { pushed } = session;
  if (!pushed) return { ring: "idle", title: "Opened on claude.ai", detail: openedWords(session.openedAt, now) };
  const ended = cloudEnded(session);
  if (ended && session.pull) {
    const detail = `pull request ${session.pull.number}, at ${clockTime(ended.at, now)}`;
    return ended.how === "merged"
      ? { ring: "done", title: "Merged", detail }
      : { ring: "idle", title: "Closed", detail };
  }
  const said = cloudSaid(session);
  if (said) {
    const detail = `its ${said.pull ? "comment" : "commit"} at ${clockTime(said.at, now)}`;
    return said.what === "asks"
      ? { ring: "waiting", title: "Asks you", detail }
      : { ring: "done", title: "Done", detail };
  }
  const newest = `the newest at ${clockTime(pushed.at, now)}`;
  const detail = pushed.ahead ? `${counted(pushed.ahead.commits, "commit")}, ${newest}` : `Its commits, ${newest}`;
  return { ring: "idle", title: "Pushed", detail };
}

export function CloudView(props: CloudViewProps) {
  const { session, now, onOpen } = props;
  const where = [session.repository, session.branch, session.from && `from ${session.from}`]
    .filter(Boolean)
    .join(" · ");
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: receives programmatic view focus when opened.
    <div className="kd-window-session" tabIndex={-1} data-view-focus>
      <section aria-label="Runs on" className="kd-plan-strip kd-works-in">
        <span className="kd-works-in-caps">Runs on</span>
        <div className="kd-works-in-folder">
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.6 12.5h6.9a2.9 2.9 0 0 0 .5-5.76A4 4 0 0 0 4.3 7.5a2.55 2.55 0 0 0 .3 5z" />
          </svg>
          <strong>claude.ai</strong>
          <span className="kd-works-in-where" title={where}>
            {where}
          </span>
        </div>
        <span className="kd-cloud-strip-end">
          <Button variant="secondary" onClick={onOpen}>
            Open on claude.ai
          </Button>
        </span>
      </section>
      <div className="kd-window-body">
        <div className="kd-window-area kd-window-stage">
          <div className="kd-session-view">
            <div className="kd-session-split">
              <div className="kd-session-chat">
                <div className="kd-column" data-opened="">
                  <div className="kd-chat">
                    <div className="kd-turn">
                      <div className="kd-turn-mine">
                        <div className="kd-turn-stick">
                          <div className="kd-turn-words">
                            <div className="kd-msg kd-msg-user">
                              <h3 className="kd-said-by">You · opened on claude.ai</h3>
                              <div className="kd-said">
                                <span>{session.task}</span>
                              </div>
                            </div>
                          </div>
                          <TurnState {...stateOf(session, now)} />
                        </div>
                      </div>
                      <OnHost {...props} />
                    </div>
                    {/* As under a chat's last turn: your side's column runs on to the foot. */}
                    <div className="kd-turn kd-turn-tail">
                      <div className="kd-turn-mine" />
                      <div className="kd-turn-claude" />
                    </div>
                  </div>
                  <div className="kd-composer">
                    <p className="kd-under-caption kd-cloud-foot">
                      You write to this session on claude.ai. MoonVane shows what it puts on{" "}
                      {cloudHost(session.repository)}.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
