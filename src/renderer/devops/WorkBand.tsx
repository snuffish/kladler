// The band between the DevOps view's tabs and its content (boards offline, error and expired): why what you see is
// from an earlier read, when that was, and what helps.

import type { Work, WorkTrouble } from "@moonvane/azure-devops/protocol";
import { WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useKeys } from "../bound-keys.js";
import { isMac, modKey } from "../keys.js";
import "./work-band.css";

const mac = isMac();

type Synced = Extract<Work, { state: "synced" }>;

/** `at 09:12`, or `Mon 19 Jan, 09:12` when it wasn't today: a copy can be days old. */
export function when(iso: string, now: number): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (at.toDateString() === new Date(now).toDateString()) return `at ${time}`;
  return `${at.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** What went wrong, and the reason Azure DevOps gave with an error status, without the address it was for. */
function wordsOf(error: string): { head: string; why: string } {
  const answered = /^Azure DevOps answered (\d{3})\b(?:.*? for \S*?(?:: ([\s\S]+))?$)?/.exec(error);
  if (!answered) return { head: sentence(error), why: "" };
  const [, status, why] = answered;
  return { head: `Azure DevOps answered with an error (${status}).`, why: why ? sentence(why) : "" };
}

/** The same in one line, for where nothing was read before. */
export function saidBy(error: string): string {
  const { head, why } = wordsOf(error);
  return why ? `${head} ${why}` : head;
}

type What = "items" | "discussions";
const SOME: Record<What, string> = { items: "Some of your items", discussions: "Some discussions" };

/** What the last good read itself left out, which its time doesn't hold for. */
const leftOut = (failures: Synced["failures"], what: What) =>
  failures.map((f) =>
    f.partial
      ? ` ${SOME[what]} in ${f.organization} are left out.`
      : ` ${what === "items" ? "Items" : "Discussions"} in ${f.organization} are from an earlier read, or missing.`,
  );

export function Band({
  tone,
  title,
  action,
  children,
}: {
  tone: "plain" | "error";
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="kd-work-band" data-tone={tone} role="status">
      {tone === "error" ? <StatusRing state="error" size={14} /> : <WifiOff size={14} aria-hidden="true" />}
      <p>
        <strong>{title}</strong> <span>{children}</span>
      </p>
      {action}
    </div>
  );
}

/** Your work, the discussions that concern you, or a sprint of your team, as it was last read, with what went wrong since. */
type Earlier = Pick<Synced, "at" | "failures"> &
  (WorkTrouble | { error: null; signInRefused: false; offline: false; next: null });

export function WorkBand(props: {
  work: Earlier;
  /** What a failure in one organization leaves out. */
  what?: What;
  now: number;
  onRetry: () => void;
  onSignIn: () => void;
}) {
  const { work, what = "items", now, onRetry, onSignIn } = props;
  const chips = useKeys(mac);
  const read = [`This is what was read ${when(work.at, now)}.`, ...leftOut(work.failures, what)].join("");
  const retry = (
    <Button variant="secondary" kbd={modKey(mac, "R")} onClick={onRetry}>
      Try again
    </Button>
  );
  if (work.signInRefused) {
    const title = "Your Azure DevOps sign-in has run out.";
    // The Azure CLI holds its own sign-in: only `az login` renews it, and its own words say how.
    if (/\baz login\b/.test(work.error)) {
      return (
        <Band tone="error" title={title} action={retry}>
          {read} {sentence(work.error)}
        </Band>
      );
    }
    const signIn = (
      <Button variant="primary" kbd={chips("window.settings")} onClick={() => onSignIn()}>
        Sign in
      </Button>
    );
    // What is left after the title's words says which token works.
    const why = (work.error ?? "").replace(/^Azure DevOps refused the sign-in\.?\s*/, "");
    return (
      <Band tone="error" title={title} action={signIn}>
        {why && `${sentence(why)} `}
        {read} Nothing new is read until you sign in.
      </Band>
    );
  }
  if (work.offline) {
    return (
      <Band tone="plain" title="You are offline." action={retry}>
        {read}
      </Band>
    );
  }
  if (work.error !== null) {
    const { head, why } = wordsOf(work.error);
    return (
      <Band tone="error" title={head} action={retry}>
        {why && `${why} `}
        {read}
        {work.next !== null && ` Next try ${when(work.next, now)}.`}
      </Band>
    );
  }
  return work.failures.map((f) => {
    const { head, why } = wordsOf(f.error);
    const title = f.partial
      ? `${SOME[what]} in ${f.organization} are left out.`
      : `${f.organization} couldn't be read.`;
    return (
      <Band key={f.organization} tone="error" title={title} action={retry}>
        {!f.partial && `Its ${what} are from an earlier read, or missing. `}
        {head} {why}
      </Band>
    );
  });
}
