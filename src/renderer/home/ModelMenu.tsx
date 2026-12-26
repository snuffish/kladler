// The model in home's message box, and its menu, laid out as the one of where a session runs (board New-session-model).

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, useRef, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { MODELS } from "./choices.js";

export function ModelMenu(props: {
  model: string | null;
  /** The model a session starts on without a pick, in words; null while unknown. */
  defaultModel: string | null;
  onPick: (model: string | null) => void;
}) {
  const { model, defaultModel } = props;
  const [open, setOpen] = useState(false);
  // A pick goes on to the message, so the closing menu leaves the focus alone; Esc goes back to the button.
  const [went, setWent] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // The menu ends at Send's edge, as the one of where a session runs does.
  const [row, setRow] = useState<Element | null>(null);
  const models = MODELS.map((m) => (m.value === null ? { ...m, label: defaultModel ?? m.label } : m));
  const label = models.find((m) => m.value === model)?.label ?? model;
  const onOpenChange = (next: boolean) => {
    if (next) {
      setWent(false);
      setRow(trigger.current?.closest(".kd-composer-foot") ?? null);
    }
    setOpen(next);
  };
  const pick = (to: string | null) => {
    setWent(true);
    setOpen(false);
    props.onPick(to);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The menu is over the window, whose own keys these would be too.
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const at = models[Number(e.key) - 1];
    if (!at) return;
    e.preventDefault();
    pick(at.value);
  };
  return (
    <Menu open={open} onOpenChange={onOpenChange}>
      <MenuTrigger
        ref={trigger}
        className="kd-button kd-home-where"
        data-variant="secondary"
        aria-label={`Model: ${label}`}
        // The button has the focus until the open menu takes it.
        onKeyDown={open ? onKeyDown : undefined}
      >
        <span>{label}</span>
        <span aria-hidden="true">▾</span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-home-folders"
        aria-label="Model"
        anchor={row}
        align="end"
        sideOffset={4}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {models.map((m, i) => (
          <MenuItem
            key={m.value}
            className="kd-ctx-item"
            value={m.value ?? "default"}
            label={m.label}
            aria-current={m.value === model || undefined}
            onSelect={() => pick(m.value)}
          >
            <span className="kd-home-folder-name">{m.label}</span>
            <span className="kd-home-folder-path">{m.note}</span>
            <span className="kd-home-gap" />
            <Kbd keys={String(i + 1)} />
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
