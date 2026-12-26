import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useState } from "react";
import type { KeyMap } from "../../shared/key-map.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { ShortcutScope } from "../keys.js";
import { stepTabs } from "../tabs.js";
import { findShortcuts, type ShortcutGroup, shortcutGroups } from "./shortcut-groups.js";
import "./shortcuts.css";

/**
 * The `?` sheet (plan M2 S4): the window's keys one scope at a time, opening on the scope of the view behind it, with
 * a search over every scope's names and keys. Tab and ⇧Tab in the search step through the scopes, as the palette's tabs.
 * MoonVane's window mounts it while open, so each open starts afresh.
 */
export function ShortcutsSheet(props: {
  mac: boolean;
  /** The key map, for the leader, hint and command line keys as bound. */
  keys: KeyMap;
  scope: ShortcutScope;
  onKeyboardSettings: () => void;
  onClose: () => void;
}) {
  const { onKeyboardSettings, onClose } = props;
  const groups = shortcutGroups(props.mac, props.keys);
  const [scope, setScope] = useState<ShortcutGroup["title"]>(props.scope);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searching ? findShortcuts(groups, query) : groups.filter((g) => g.title === scope);
  const pick = (next: ShortcutGroup["title"]) => {
    setScope(next);
    setQuery("");
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-keys-sheet" aria-label="Keyboard shortcuts" initialFocus=".kd-keys-find">
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Keyboard shortcuts</h2>
          <Button variant="quiet" onClick={onKeyboardSettings}>
            Keyboard settings
          </Button>
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-keys-top">
          <input
            className="kd-keys-find"
            type="search"
            aria-label="Find a shortcut"
            placeholder="Find a shortcut in every scope"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) =>
              stepTabs(
                e,
                groups.map((g) => g.title),
                scope,
                pick,
              )
            }
          />
          <div className="kd-keys-scopes">
            <RadioGroup
              className="kd-segmented"
              aria-label="Scope"
              // While searching, the results come from every scope, so no tab is picked.
              value={searching ? "" : scope}
              onValueChange={(v) => pick(groups.find((g) => g.title === v)?.title ?? props.scope)}
            >
              {groups.map((g) => (
                // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
                <label key={g.title} className="kd-segment">
                  <Radio value={g.title} className="kd-sr-only" />
                  {g.title}
                </label>
              ))}
            </RadioGroup>
            <Kbd keys="⇥" />
          </div>
        </div>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a list longer than the sheet scrolls, so the keyboard must reach it. */}
        <div className="kd-keys" tabIndex={0}>
          {shown.length === 0 && <p className="kd-keys-note">No shortcut matches “{query.trim()}”.</p>}
          {shown.map((g) => {
            const split = g.sub;
            const head = split ? g.rows.slice(0, split.from) : g.rows;
            const tail = split ? g.rows.slice(split.from) : [];
            const list = (rows: typeof g.rows) => (
              <dl className="kd-keys-rows">
                {rows.map((r) => (
                  <div key={`${r.keys} ${r.name}`} className="kd-keys-row">
                    <dt title={r.name}>{r.name}</dt>
                    <dd>
                      <Kbd keys={r.keys} />
                    </dd>
                  </div>
                ))}
              </dl>
            );
            return (
              <section key={g.title} className="kd-keys-group" aria-label={g.title}>
                {searching && <h3 className="kd-keys-title">{g.title}</h3>}
                {head.length > 0 && list(head)}
                {split && (
                  <>
                    <h3 className="kd-keys-sub">{split.title}</h3>
                    {list(tail)}
                  </>
                )}
              </section>
            );
          })}
        </div>
        <p className="kd-keys-note kd-keys-foot">
          Single letters work only where they are shown, never while typing. Press ? anywhere to open this.
        </p>
      </DialogContent>
    </Dialog>
  );
}
