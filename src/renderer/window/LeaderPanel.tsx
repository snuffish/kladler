// The which-key panel of the Space leader (plan M2 K3, decision 0016, board *Space leader* on canvas page J). It loads
// when it first shows: the keys after Space are the window's (leader.ts), and act without it.
import { Fragment } from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type Chips, useKeys } from "../bound-keys.js";
import { modKey } from "../keys.js";

/** What the keys after Space have to act on; `review`: a teammate's pull request is open, for zen mode. */
type LeaderHas = { session: boolean; panes: boolean; review: boolean; message: boolean };

/** One key the panel lists: the key after Space, what it does, and the chip of the key that does the same, if any. */
interface LeaderRow {
  key: string;
  name: string;
  also: string;
  /** Acts on the shown session, so it does nothing while none is shown. */
  off: boolean;
}

interface LeaderGroup {
  title: string;
  rows: LeaderRow[];
}

/**
 * The Space leader's keys as they are bound (plan M2 K3, decision 0016): the which-key panel's columns, in the board's
 * order.
 */
export function leaderGroups(mac: boolean, chip: Chips, { session, panes, review, message }: LeaderHas): LeaderGroup[] {
  const fixed = (key: string, name: string, also = "", off = false): LeaderRow => ({ key, name, also, off });
  // The panel writes a letter small, as you press it.
  const row = (id: ShortcutId, name: string, also?: ShortcutId, off = false): LeaderRow => {
    const key = chip(id);
    return fixed(key.length === 1 ? key.toLowerCase() : key, name, also && chip(also), off);
  };
  return [
    {
      title: "Go to",
      rows: [
        row("space.needsYou", "Needs you", "window.needsYou"),
        row("space.nextCard", "Next card that waits", "window.nextCard"),
        row("space.pulls", "Pull requests", "window.pulls"),
        row("space.devops", "DevOps", "window.devops"),
        row("space.history", "History", "window.history"),
        row("space.home", "Home", "window.home"),
        fixed("1–9", "Workspace 1 to 9", modKey(mac, "1–9")),
      ],
    },
    {
      title: "Session",
      rows: [
        row("space.newSession", "Start a session", "window.newSession"),
        row("space.review", "Review or the session", "session.review", !session),
        row("space.subagents", "Subagents", "session.subagents", !session),
        row("space.message", "Message box", "session.message", !message),
      ],
    },
    {
      title: "Window",
      rows: [
        row("space.paneLeft", "Focus the pane on the left"),
        row("space.paneRight", "Focus the pane on the right"),
        fixed("w", "Pane keys", "", !panes),
        row("space.zen", "Zen mode", "pull.zen", !review),
        row("space.sidebar", "Fold or unfold the sidebar", "window.sidebar"),
        row("space.theme", "Light or dark"),
        row("space.settings", "Settings", "window.settings"),
      ],
    },
    {
      title: "More",
      rows: [
        row("space.command", "Command line"),
        row("space.earlier", "Earlier messages"),
        row("space.feedback", "Send feedback", "window.feedback"),
        row("space.shortcuts", "Every key"),
      ],
    },
  ];
}

/**
 * The panel after Space w (plan M8 WS5, board *Workspace · A*): keys for the shown session's workspace. After Space w
 * m, the panes it can go into.
 */
function paneGroups(typed: "w" | "wm"): LeaderGroup[] {
  const row = (key: string, name: string): LeaderRow => ({ key, name, also: "", off: false });
  if (typed === "wm") {
    return [
      {
        title: "Into the pane",
        rows: [row("h", "On the left"), row("j", "Below"), row("k", "Above"), row("l", "On the right")],
      },
    ];
  }
  return [
    {
      title: "Focus",
      rows: [
        row("h", "The pane on the left"),
        row("j", "The pane below"),
        row("k", "The pane above"),
        row("l", "The pane on the right"),
      ],
    },
    {
      title: "Move to the side",
      rows: [
        row("H", "Left of the layout"),
        row("J", "Foot of the layout"),
        row("K", "Top of the layout"),
        row("L", "Right of the layout"),
      ],
    },
    {
      title: "Split",
      rows: [row("v", "Its tab out to the right"), row("s", "Its tab out below"), row("m", "Into a pane, as a tab")],
    },
    {
      title: "Pane",
      rows: [
        row("x", "To a row of its own"),
        row("=", "Even out the sizes"),
        row("z", "Maximize or restore it"),
        row("f", "Maximize the stage or the plan"),
      ],
    },
  ];
}

/** The leader panel's title and keys for the keys typed since Space: the pane keys after w, the panes after w m. */
function panelOf(typed: string, mac: boolean, chips: Chips, has: LeaderHas): { title: string; groups: LeaderGroup[] } {
  if (typed === "w") return { title: "Panes", groups: paneGroups(typed) };
  if (typed === "wm") return { title: "Into which pane?", groups: paneGroups(typed) };
  return { title: "What next?", groups: leaderGroups(mac, chips, has) };
}

/**
 * The which-key panel across the foot of the view, over its last rows. After a key that leads on (Space w), its head
 * names the keys typed so far and what they open, as `title`.
 */
export function LeaderPanel(props: { mac: boolean; typed: string; has: LeaderHas; onClose: () => void }) {
  const { mac, typed, has, onClose } = props;
  const chips = useKeys(mac);
  const leader = chips("leader");
  const { title, groups } = panelOf(typed, mac, chips, has);
  const label = typed ? `${leader} ${[...typed].join(" ")}: ${title}` : `${leader}: what comes next`;
  return (
    <div className="kd-leader" role="dialog" aria-label={label}>
      <div className="kd-leader-head">
        <span className="kd-leader-space">
          <Kbd keys={leader} />
        </span>
        {[...typed].map((key, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the typed keys only grow at the end, so a place keeps its key.
          <Fragment key={i}>
            <span aria-hidden="true">›</span>
            <span className="kd-leader-space">
              <Kbd keys={key.length === 1 ? key.toUpperCase() : key} />
            </span>
          </Fragment>
        ))}
        <span aria-hidden="true">›</span>
        <span className="kd-leader-title">{title}</span>
        <span className="kd-leader-hint">A key below, or</span>
        <button type="button" className="kd-kbd kd-leader-esc" onClick={onClose}>
          Esc
        </button>
      </div>
      <div className="kd-leader-groups">
        {groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h2 className="kd-leader-caps">{g.title}</h2>
            <ul className="kd-leader-rows">
              {g.rows.map((r) => (
                <li key={r.key} className="kd-leader-row" aria-disabled={r.off || undefined}>
                  <span className="kd-leader-key">{r.key}</span>
                  <span className="kd-leader-name">{r.name}</span>
                  {r.also && <Kbd keys={r.also} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
