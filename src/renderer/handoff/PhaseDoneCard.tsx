// Phase done, in the band over a plan session's message box (HO2c and CT7, board CT-state-phase): the phase the plan file now
// ticks, MoonVane's own checks of it, and the way on: Write the handoff (⌘↵), Keep going here, or Compact instead. After
// the last phase nothing is left to hand off to, so it says the plan is done (PN8, board CT-state-plan-done).

import { useEffect, useRef, useState } from "react";
import type { PhaseDone } from "../../main/plans/phase-checks.js";
import { Button } from "../../ui/components/Button.js";
import { BandHead } from "../../ui/components/Card.js";
import { ageOf } from "../clock.js";
import { isMac, modKey, windowKey } from "../keys.js";

/** "612k": tokens in thousands, as the strip's meter writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/** `ok` is null when MoonVane can't tell. */
type Line = { ok: boolean | null; text: string };

/** What a line's mark says, for a screen reader. */
const markWord = (ok: Line["ok"]) => (ok === null ? "Can't tell: " : ok ? "Passed: " : "Not passed: ");

/** The last test run: how it ended, how long ago, and how many passed if it said. */
function testsLine(tests: PhaseDone["tests"], now: number): Line {
  if (tests === null) return { ok: false, text: "No test run in this session" };
  const age = Number.isFinite(tests.at) ? ageOf(Math.max(0, now - tests.at)) : null;
  const when = age === null ? "" : age === "now" ? " just now" : ` ${age} ago`;
  const count = tests.count === null ? "" : ` · ${tests.count}`;
  // Not a pass: a pipe can hide that tests failed.
  if (tests.result === "ran") return { ok: null, text: `Tests ran${when}, but their output doesn't say how they went` };
  return { ok: tests.result === "passed", text: `Tests ${tests.result}${when}${count}` };
}

/** Uncommitted paths and the pull request. Clean and open share a line, as the board has them; a line that fails stands alone so its ✗ is clear. */
function gitLines(uncommitted: number, pull: PhaseDone["pull"], commitEachPhase?: boolean): Line[] {
  const open = pull !== null && pull !== "none" ? `PR ${pull.number} open` : null;
  if (commitEachPhase === false) {
    if (pull === "none") return [{ ok: false, text: "No pull request open" }];
    return open ? [{ ok: true, text: open }] : [];
  }
  const lines: Line[] =
    uncommitted === 0
      ? [{ ok: true, text: `Nothing left uncommitted${open ? ` · ${open}` : ""}` }]
      : [{ ok: false, text: `${uncommitted} ${uncommitted === 1 ? "path" : "paths"} uncommitted` }];
  if (pull === "none") lines.push({ ok: false, text: "No pull request open" });
  else if (open && uncommitted > 0) lines.push({ ok: true, text: open });
  return lines;
}

/** Each check as a line: whether it passed, and what MoonVane found. A check that couldn't run has no line. */
function checksOf(done: PhaseDone, now: number): Line[] {
  const ticks = done.ticked
    ? `ticks ${done.plan ? "every phase" : `phase ${done.phase}`}`
    : `doesn't tick phase ${done.phase}`;
  return [
    { ok: done.ticked, text: `${done.file} ${ticks}` },
    testsLine(done.tests, now),
    ...gitLines(done.uncommitted, done.pull, done.commitEachPhase),
  ];
}

export function PhaseDoneCard(props: {
  done: PhaseDone;
  now: number;
  onWrite: () => void;
  /** Once the plan is done, the main way on: the branch in the Review tab. */
  onReview: () => void;
  onKeep: () => void;
  onCompact: () => void;
  mac?: boolean;
}) {
  const { done, now, mac = isMac() } = props;
  const main = done.plan ? props.onReview : props.onWrite;
  const box = useRef<HTMLElement>(null);
  // ⌘↵ only while focus is in the card: in the message box it adds a line.
  useEffect(() => {
    const el = box.current;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "enter") return;
      e.preventDefault();
      main();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [main, mac]);
  const title = done.plan ? `${done.plan} is done` : `Phase ${done.phase} · ${done.name} is done`;
  return (
    <section ref={box} className="kd-band kd-phase-done" aria-label={title}>
      <BandHead ring="done" label={title} meta="checked by MoonVane" more={0} />
      <ul className="kd-phase-done-checks">
        {checksOf(done, now).map((c) => (
          <li key={c.text} data-ok={c.ok ?? "unsure"}>
            <span aria-hidden="true">{c.ok === false ? "✗" : "✓"}</span>
            <span className="kd-sr-only">{markWord(c.ok)}</span>
            {c.text}
          </li>
        ))}
      </ul>
      {!done.plan && done.tokens !== null && (
        <p className="kd-card-note">This session holds {thousands(done.tokens)} tokens.</p>
      )}
      <footer className="kd-phase-done-actions">
        <Button variant="primary" kbd={modKey(mac, "↵")} onClick={main}>
          {done.plan ? "Review the changes" : "Write the handoff"}
        </Button>
        <Button variant="secondary" onClick={props.onKeep}>
          {done.plan ? "Close" : "Keep going here"}
        </Button>
        {!done.plan && (
          <Button variant="quiet" onClick={props.onCompact}>
            Compact instead
          </Button>
        )}
      </footer>
    </section>
  );
}

/**
 * The last phase the session ended, until the user picks a way on; null before a phase ends. Put away, it stays away
 * until the next phase brings its own, the plan is done or gets another phase, or the session starts on another phase,
 * which can have the same number.
 */
export function usePhaseDone(watch: (fn: (done: PhaseDone | null) => void) => () => void) {
  const [done, setDone] = useState<PhaseDone | null>(null);
  const [away, setAway] = useState<string | null>(null);
  useEffect(
    () =>
      watch((now) => {
        setDone(now);
        if (now === null) setAway(null);
      }),
    [watch],
  );
  const card = done && `${done.phase} ${done.plan ?? ""}`;
  return { phase: card === away ? null : done, putAway: () => setAway(card) };
}
