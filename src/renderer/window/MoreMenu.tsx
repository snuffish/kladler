import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type ReactNode, useEffect, useState } from "react";
import { useKeys } from "../bound-keys.js";
import type { View } from "./route.js";

/** A 14px icon drawn here: lucide-react would add 3 kB to the window's first paint. */
const Icon = ({ box = 14, thin = false, children }: { box?: 14 | 16; thin?: boolean; children: ReactNode }) => (
  <svg
    width={14}
    height={14}
    viewBox={`0 0 ${box} ${box}`}
    aria-hidden="true"
    className={thin ? "kd-sidebar-plus kd-sidebar-tour" : "kd-sidebar-plus"}
    fill="none"
  >
    {children}
  </svg>
);

function Item(props: { name: string; keys: string; icon: ReactNode; onSelect: () => void }) {
  const { name, keys, icon, onSelect } = props;
  return (
    <MenuItem className="kd-ctx-item" value={name} onSelect={onSelect}>
      <span className="kd-sidebar-more-name">
        {icon}
        {name}
      </span>
      <span className="kd-ctx-keys">{keys}</span>
    </MenuItem>
  );
}

interface MoreMenuProps {
  mac: boolean;
  rail: boolean;
  /** What the window shows: More is marked for History, which has no entry of its own. */
  view: View;
  onHistory: () => void;
  onTour: () => void;
  onSettings: () => void;
  /** Folds the sidebar or unfolds it; null where the window has room for the rail only. */
  onFold: (() => void) | null;
}

/** The menu at the sidebar's foot: what you open now and then, so that the workspaces get the room (decision 1792). */
export function MoreMenu({ mac, rail, view, onHistory, onTour, onSettings, onFold }: MoreMenuProps) {
  const chips = useKeys(mac);
  const [open, setOpen] = useState(false);
  // The keys the menu shows work while it is open, some from the app's own menu bar, which the page never hears.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it closes when either changes, whatever changed it.
  useEffect(() => setOpen(false), [view, rail]);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        className="kd-sidebar-entry kd-sidebar-more"
        title={rail ? undefined : "More"}
        aria-current={view === "history" || undefined}
        onKeyDown={(e) => {
          // The arrows walk the sidebar, as on its other entries. The trigger would open the menu on them, and it skips
          // only a key that is taken; the real event stays free, since the window's own listener comes after this one.
          if (e.key === "ArrowUp" || e.key === "ArrowDown") e.isDefaultPrevented = () => true;
        }}
      >
        <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
          <circle cx="2.5" cy="7" r="0.6" />
          <circle cx="7" cy="7" r="0.6" />
          <circle cx="11.5" cy="7" r="0.6" />
        </svg>
        <span className="kd-sidebar-words">
          <span className="kd-sidebar-entry-name">More</span>
        </span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx"
        aria-label="More"
        side={rail ? "right" : "top"}
        align="end"
        sideOffset={4}
        onKeyDown={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        }}
      >
        <Item
          name="History"
          keys={chips("window.history")}
          onSelect={onHistory}
          icon={
            <Icon>
              <circle cx="7" cy="7" r="5.5" />
              <path d="M7 4v3l2 1.5" />
            </Icon>
          }
        />
        <Item
          name="Tour"
          keys={chips("window.tour")}
          onSelect={onTour}
          icon={
            <Icon box={16} thin>
              <circle cx="8" cy="8" r="6.5" />
              <path d="M10.8 5.2 9 9 5.2 10.8 7 7z" />
            </Icon>
          }
        />
        <Item
          name="Settings"
          keys={chips("window.settings")}
          onSelect={onSettings}
          icon={
            <Icon box={16}>
              <circle cx="8" cy="8" r="2.5" />
              <circle cx="8" cy="8" r="5.5" strokeDasharray="2 1.5" />
            </Icon>
          }
        />
        {onFold && (
          <>
            <MenuSeparator className="kd-ctx-rule" />
            <Item
              name={rail ? "Unfold sidebar" : "Fold sidebar"}
              keys={chips("window.sidebar")}
              onSelect={onFold}
              icon={
                <Icon>
                  <rect x="1.5" y="2" width="11" height="10" rx="1.5" />
                  <path d={rail ? "M5 2v10M7.8 5.2 9.6 7 7.8 8.8" : "M5 2v10M9.6 5.2 7.8 7 9.6 8.8"} />
                </Icon>
              }
            />
          </>
        )}
      </MenuContent>
    </Menu>
  );
}
