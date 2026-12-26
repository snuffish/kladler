// Shared native MoonVane session view & shortcut types (replacing visual-companion/session-view).

import type { Card, CardAnswer, EffortLevel, ModelOption, SubagentInfo, UsageInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { ReactNode } from "react";

/** A pasted image waiting to go with the next message. */
export type SlotAttachment = { id: string; mimeType: string; data: string };

/** The session's subagents, for the chat's receipts and the panel. */
export interface SubagentSlot {
  list: readonly SubagentInfo[];
  stop: ((id: string) => void) | undefined;
  note: (id: string, text: string, pins: number[]) => void;
  noteSent: { id: string; n: number } | null;
  overlay: (children: ReactNode) => ReactNode;
}

/** Props passed to MoonVane's ChatColumn. */
export interface ChatSlotProps {
  messages: readonly UIMessage[];
  busy: boolean;
  working: boolean;
  live: boolean;
  /** The session has said what it holds, so a chat without messages is an empty one. */
  loaded: boolean;
  /** The session is the shown one: not behind Review or another session, nor in a quiet pane. */
  visible: boolean;
  /** The session has ended. */
  stopped: boolean;
  /** Its starting state stands over the chat, which takes no focus until Claude Code is ready. */
  starting: boolean;
  draft: string;
  setDraft: (text: string) => void;
  /** `answered`: the oldest card has its answer from Needs you, held there while it can be undone. */
  send: (text: string, answered?: boolean) => void;
  /** Sends without taking what stands in the message box. */
  sendBeside: (text: string, answered?: boolean) => void;
  stop: () => void;
  rewind: ((message: UIMessage) => void) | undefined;
  commands: { name: string; description: string; argumentHint: string }[];
  history: string[];
  queued: readonly { id: string; text: string }[];
  sendQueuedNow: (id: string) => void;
  deleteQueued: (id: string) => void;
  /** Why an image, a request or a proposal's Start didn't go through, shown until the user does something else. */
  errors: readonly string[];
  attachments: SlotAttachment[];
  attach: (files: File[]) => void;
  removeAttachment: (id: string) => void;
  replaceAttachment: (id: string, file: File) => void;
  focusSignal: number;
  cards: readonly Card[];
  answer: (id: string, answer: CardAnswer) => void;
  subagents: SubagentSlot;
  /** `slot="inline"` surfaces and their answered pills, drawn in the conversation. */
  inlineSurfaces?: ReactNode;
}

export type ChatSlot = (props: ChatSlotProps) => ReactNode;

/** Draws what stands on the stage of a session that has no surfaces: a coordinator's overview. `tools` go in its head. */
export type StageSlot = (tools: ReactNode) => ReactNode;

/** Starting overlay state drawn until Claude Code is ready. */
export interface StartingSlotProps {
  failed: boolean;
  connected: boolean;
  projectSettings: boolean | null;
  ready: boolean;
  context: string;
  error: string | null;
  sessionKey: string;
}

export type StartingSlot = (props: StartingSlotProps) => ReactNode;

/** Model, effort, and permission-mode switcher values reported by the session host. */
export type SessionSettings = {
  model: string | null;
  effort: EffortLevel | null;
  mode: string | null;
  models: ModelOption[];
  /** The session only reads, for good: its mode can't change. */
  readOnly: boolean;
  /** The session is a coordinator: no tool of its asks, so it has no mode. */
  coordinator?: true;
};

export type SettingMsg =
  | { type: "set-model"; model: string | null }
  | { type: "set-effort"; effort: EffortLevel | null }
  | { type: "set-mode"; mode: string };

/** Minimal session state read by the sidebar's `rowStatus` / `statusOf`. */
export type SessionState = {
  connected: boolean;
  unreachable: boolean;
  cards: readonly Card[];
  /** Number of blocking DSL surfaces waiting for the user's reply. */
  waitingSurfaces: number;
  busy: boolean;
  stopped: boolean;
  usage: UsageInfo;
  settings: SessionSettings | null;
};
