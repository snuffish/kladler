import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Fragment, type KeyboardEvent, useState } from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { useActiveInView, usePointerMoved } from "../in-view.js";
import { isMac, modKey } from "../keys.js";
import { TypeIcon } from "../parts/TypeIcon.js";
import { stepTabs } from "../tabs.js";
import {
  findItems,
  ITEMS_PREFIX,
  itemsOnly,
  type PaletteItem,
  type PaletteTab,
  PULLS_PREFIX,
  paletteTabs,
  tabItems,
} from "./items.js";
import { type ItemActs, useNumbered } from "./numbered.js";
import "./palette.css";

/** What ↵ does with an item: with ⌘ (Ctrl off a Mac) it starts a session from one that can. */
const meant = (e: KeyboardEvent, { run, start }: PaletteItem) => (start && (e.metaKey || e.ctrlKey) ? start : run);

/** A work item's row: its number with the digits typed after `#` marked, its title, then who has it and its state. */
function WorkItemText({ item, query }: { item: PaletteItem; query: string }) {
  const digits = /^\s*(#\d+)/.exec(query)?.[1] ?? "";
  const marked = item.tag?.startsWith(digits) ? digits.slice(1) : "";
  return (
    <>
      <TypeIcon type={item.type ?? ""} />
      <span className="kd-palette-tag">
        #{marked && <mark className="kd-palette-mark">{marked}</mark>}
        {item.tag?.slice(1 + marked.length)}
      </span>
      <span className="kd-palette-text">
        <span className="kd-palette-label">{item.label}</span>
      </span>
      <span className="kd-goto-detail">{item.detail}</span>
    </>
  );
}

/**
 * The palette (⌘K, plan M2 P1): a search over the queue, the sessions and the window's commands. ↑ and ↓ move, ↵ runs
 * the highlighted item and closes; Tab and ⇧Tab switch between All and one group. All lists only each group's newest
 * until something is typed; then only the tabs with matches stay, each with its count. MoonVane's window mounts it while
 * open, so each open starts empty on All. `devOps` finds a work item by the number typed after `#`.
 */
export function Palette(props: {
  items: readonly PaletteItem[];
  devOps: Pick<ItemsBridge, "organizations" | "read">;
  acts: ItemActs;
  offline?: boolean;
  onClose: () => void;
}) {
  const { devOps, acts, offline = false, onClose } = props;
  const keptWork = props.items.filter((i) => i.group === "Work items").length;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<PaletteTab>("All");
  const numbered = useNumbered(query, props.items, devOps, acts);
  const items = [...props.items, ...numbered.items];
  const found = findItems(items, query);
  const tabs = paletteTabs(found, query);
  // A picked tab whose matches are all gone shows All, and comes back when its matches do.
  const tab = tabs.some((t) => t.tab === picked) ? picked : "All";
  const { shown, more } = tabItems(found, tab, query);
  const pick = (next: PaletteTab) => {
    setPicked(next);
    setActive(0);
  };
  const current = shown[Math.min(active, shown.length - 1)];
  // Only offered once Azure DevOps has synced some, as the prefix finds nothing before.
  const prefixes = [
    ...(items.some((item) => item.group === "Work items") ? [`${ITEMS_PREFIX} items`] : []),
    ...(items.some((item) => item.group === "Pull requests") ? [`${PULLS_PREFIX} PRs`] : []),
  ];
  useActiveInView(current && `kd-palette-${current.id}`, shown.map((item) => item.id).join("\n"));
  const moved = usePointerMoved();
  const run = (act: () => void) => {
    onClose();
    act();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Focus stays in the search: Tab steps through the tabs instead of leaving it.
    if (
      stepTabs(
        e,
        tabs.map((t) => t.tab),
        tab,
        pick,
      )
    )
      return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step !== 0 && shown.length > 0) {
      e.preventDefault();
      setActive((i) => (Math.min(i, shown.length - 1) + step + shown.length) % shown.length);
    } else if (e.key === "Enter" && current) {
      e.preventDefault();
      run(meant(e, current));
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-palette" aria-label="Palette" initialFocus=".kd-palette-find">
        <div className="kd-palette-search">
          <input
            className="kd-palette-find"
            role="combobox"
            aria-expanded="true"
            aria-controls="kd-palette-list"
            aria-activedescendant={current ? `kd-palette-${current.id}` : undefined}
            aria-label="Jump to a card, a session, a command or a setting"
            placeholder="Jump to a card, a session, a command or a setting"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
          {prefixes.map((prefix) => (
            <span key={prefix} className="kd-palette-hint">
              {prefix}
            </span>
          ))}
        </div>
        <div className="kd-palette-tabs">
          <div className="kd-palette-tablist" role="tablist" aria-label="Show">
            {tabs.map(({ tab: t, count }) => (
              <button
                key={t}
                type="button"
                role="tab"
                className="kd-palette-tab"
                aria-selected={t === tab}
                aria-controls="kd-palette-list"
                tabIndex={-1}
                onClick={() => pick(t)}
              >
                {t}
                {count !== null && <span className="kd-palette-count"> {count}</span>}
              </button>
            ))}
          </div>
          <Kbd keys="⇥" />
        </div>
        <div id="kd-palette-list" className="kd-palette-list" role="listbox" aria-label="Results">
          {shown.length === 0 && !numbered.note && (
            <p className="kd-palette-note" role="status">
              {`${query.trim() ? `Nothing matches “${query.trim()}”` : "Nothing here yet"}${tab === "All" ? "" : ` in ${tab}`}${offline && query.trim() ? " among your kept items" : ""}.`}
            </p>
          )}
          {[...new Set(shown.map((item) => item.group))].map((group) => {
            const rows = shown.filter((item) => item.group === group);
            return (
              rows.length > 0 && (
                <Fragment key={group}>
                  <div className="kd-palette-group" role="presentation">
                    {group}
                  </div>
                  {rows.map((item) => (
                    // Keys stay in the search box (aria-activedescendant); a click runs the item too.
                    // biome-ignore lint/a11y/useKeyWithClickEvents: ↑ ↓ ↵ are handled on the combobox that owns this list.
                    <div
                      key={item.id}
                      id={`kd-palette-${item.id}`}
                      className="kd-palette-item"
                      role="option"
                      tabIndex={-1}
                      aria-selected={item === current}
                      onClick={() => run(item.run)}
                      onMouseMove={(e) => moved(e) && setActive(shown.indexOf(item))}
                    >
                      {item.type ? (
                        <WorkItemText item={item} query={query} />
                      ) : (
                        <span className="kd-palette-text">
                          <span className="kd-palette-label">
                            {item.tag && <span className="kd-palette-tag">{item.tag} </span>}
                            {item.label}
                          </span>
                          {item.detail && <span className="kd-palette-detail">{item.detail}</span>}
                        </span>
                      )}
                      {item.keys && <Kbd keys={item.keys} />}
                    </div>
                  ))}
                  {more.has(group) && (
                    <div className="kd-palette-more" role="presentation">
                      {more.get(group)} more under {group}
                    </div>
                  )}
                </Fragment>
              )
            );
          })}
        </div>
        {numbered.note && (
          <p className="kd-palette-note" role="status">
            {numbered.note}
          </p>
        )}
        {offline && (
          <p className="kd-palette-foot" role="status">
            Offline — searching only your {keptWork} kept {keptWork === 1 ? "item" : "items"}.
          </p>
        )}
        {itemsOnly(query) && (
          <p className="kd-palette-foot">
            <span>
              <Kbd keys="↵" /> open
            </span>
            <span>
              <Kbd keys={modKey(isMac(), "↵")} /> start with Claude
            </span>
            <span>{PULLS_PREFIX} pull requests</span>
            <span>
              <Kbd keys="Esc" /> close
            </span>
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
