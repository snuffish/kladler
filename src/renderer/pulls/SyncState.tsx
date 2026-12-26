// What is going on when the pull requests aren't all there (plan PL9, the canvas' page "Waiting, empty and broken"):
// over the list as a banner that says what still works, or in its place while there is none. Nothing here moves.

import type { Inbox, SyncFailure, SyncProgress } from "@moonvane/azure-devops/protocol";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { EmptyPicture, EmptyState } from "../../ui/components/EmptyState.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useKeys } from "../bound-keys.js";
import { isMac } from "../keys.js";
import { count } from "./next.js";
import { RunningRing } from "./PullList.js";
import "./pulls.css";

const mac = isMac();

type Fixes = { onSignIn: () => void; onSyncNow: () => void };

/** An error as a banner at the top of the view: what broke, then what still works and why. */
export function Banner({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="kd-pulls-banner" role="alert">
      <StatusRing state="error" size={16} />
      <p className="kd-pulls-banner-text">
        <strong>{title}</strong> <span>{children}</span>
      </p>
      {action}
    </div>
  );
}

const TryAgain = ({ onSyncNow }: Fixes) => (
  <Button variant="secondary" kbd="R" onClick={onSyncNow}>
    Try again
  </Button>
);
const SignInAgain = ({ onSignIn }: Fixes) => (
  <Button variant="secondary" onClick={() => onSignIn()}>
    Sign in again
  </Button>
);

/** An organization's failure has only its words to say that it was the sign-in. */
const isSignInError = (error: string) => /refused the sign-in|has no sign-in MoonVane can use/i.test(error);

const sentence = (words: string) => `${words.replace(/\.$/, "")}.`;

const said = (error: string) => `Azure DevOps said: ${sentence(error)}`;

/** The Azure CLI holds its own sign-in, which only a terminal renews. */
const isCli = (error: string) => /\baz login\b/.test(error);

/** What helps when the sign-in was refused, with what its error adds to that: which token works, or what to run. */
function howToSignIn(error: string): string {
  if (isCli(error)) return sentence(error);
  const why = error.replace(/^Azure DevOps refused the sign-in\.?\s*/, "");
  return `${why && `${sentence(why)} `}Sign in again to go on syncing.`;
}

const SignInFix = ({ error, ...fixes }: Fixes & { error: string }) =>
  isCli(error) ? <TryAgain {...fixes} /> : <SignInAgain {...fixes} />;

/** "2 hours ago", in words as a sentence has them. */
function agoInWords(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "a moment ago";
  if (minutes < 60) return `${count(minutes, "minute")} ago`;
  if (minutes < 24 * 60) return `${count(Math.floor(minutes / 60), "hour")} ago`;
  return `${count(Math.floor(minutes / (24 * 60)), "day")} ago`;
}

type Synced = Extract<Inbox, { state: "synced" }>;

/** Why the latest sync failed, while the list is the last good one. */
function Stale({ inbox, error, now, ...fixes }: Fixes & { inbox: Synced; error: string; now: number }) {
  const from = `This is the list from ${agoInWords(now - Date.parse(inbox.at))}, and your drafts are kept.`;
  if (inbox.signInRefused)
    return (
      <Banner title="Your Azure DevOps sign-in has expired." action={<SignInFix error={error} {...fixes} />}>
        {from} {howToSignIn(error)}
      </Banner>
    );
  if (inbox.offline)
    return (
      <Banner title="You're offline." action={<TryAgain {...fixes} />}>
        {from} MoonVane syncs again when you're back.
      </Banner>
    );
  return (
    <Banner title="The latest sync failed." action={<TryAgain {...fixes} />}>
      {from} {said(error)}
    </Banner>
  );
}

/** An organization the sync couldn't read, or not all of, so a short list isn't taken for a finished one. */
function Missing({ inbox, failure, ...fixes }: Fixes & { inbox: Synced; failure: SyncFailure }) {
  const { organization, error, partial } = failure;
  const others = [...new Set(inbox.pulls.map((p) => p.organization))].filter((o) => o !== organization);
  const shown = partial
    ? "The rest still show. "
    : others.length > 0
      ? `Those from ${others.join(", ")} still show. `
      : "";
  return (
    <Banner
      title={partial ? `Some pull requests from ${organization} are missing.` : `Couldn't read ${organization}.`}
      action={isSignInError(error) ? <SignInFix error={error} {...fixes} /> : <TryAgain {...fixes} />}
    >
      {shown}
      {said(error)}
    </Banner>
  );
}

function Failed({ inbox, ...fixes }: Fixes & { inbox: Extract<Inbox, { state: "failed" }> }) {
  const why = inbox.signInRefused
    ? `Your Azure DevOps sign-in has expired. ${howToSignIn(inbox.error)}`
    : inbox.offline
      ? "You're offline, and there is no list from before."
      : `Couldn't read your pull requests. ${said(inbox.error)}`;
  return (
    <div role="alert" className="kd-pulls-in-place">
      <EmptyState scene="back" line={`${why} Your sessions still work.`}>
        {inbox.signInRefused ? <SignInFix error={inbox.error} {...fixes} /> : <TryAgain {...fixes} />}
      </EmptyState>
    </div>
  );
}

const Step = (props: { state: "done" | "running" | "idle"; of?: string; children: ReactNode }) => (
  <li>
    {props.state === "running" ? <RunningRing /> : <StatusRing state={props.state} size={14} />}
    {props.children}
    {props.of && <span className="kd-pulls-step-of">{props.of}</span>}
  </li>
);

/** What the first sync has done, and what is left. */
function FirstSync({ progress }: { progress: SyncProgress | undefined }) {
  const found = progress?.found ?? null;
  const all = progress?.all ?? false;
  return (
    <div className="kd-pulls-in-place">
      <EmptyPicture scene="pulls" />
      <h2 className="kd-pulls-first">Reading your pull requests from Azure DevOps</h2>
      <ul className="kd-pulls-steps">
        <Step state={progress ? "done" : "running"}>
          {progress ? `Signed in to ${progress.organizations.join(", ")}` : "Signing in"}
        </Step>
        <Step state={all ? "done" : progress ? "running" : "idle"}>
          {found === null ? "Open pull requests" : `Found ${count(found, "open pull request")}${all ? "" : " so far"}`}
        </Step>
        <Step state={found ? "running" : "idle"} {...(all && found ? { of: `${progress?.read} of ${found}` } : {})}>
          Votes, builds and comments
        </Step>
        {progress?.claudeReads && <Step state="idle">Claude's first read of those you review</Step>}
      </ul>
    </div>
  );
}

/** What stands over the list, or in its place: signed out, still reading, a sync that failed, no pull request. */
export function SyncState({ inbox, now, ...fixes }: Fixes & { inbox: Inbox; now: number }) {
  const chips = useKeys(mac);
  if (inbox.state === "signed-out")
    return (
      <EmptyState scene="signed-out" line="Sign in to Azure DevOps to see the pull requests you review and your own.">
        <Button variant="secondary" kbd={chips("window.settings")} onClick={() => fixes.onSignIn()}>
          Open Settings
        </Button>
      </EmptyState>
    );
  if (inbox.state === "syncing") return <FirstSync progress={inbox.progress} />;
  if (inbox.state === "failed") return <Failed inbox={inbox} {...fixes} />;
  return (
    <>
      {inbox.error && <Stale inbox={inbox} error={inbox.error} now={now} {...fixes} />}
      {inbox.failures.map((f) => (
        <Missing key={`${f.organization}/${f.error}`} inbox={inbox} failure={f} {...fixes} />
      ))}
      {inbox.pulls.length === 0 && (
        <EmptyState
          scene="pulls"
          line="No pull request waits on you, and you have none open. New ones show here as Azure DevOps syncs."
        />
      )}
    </>
  );
}
