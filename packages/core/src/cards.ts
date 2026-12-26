import { randomUUID } from "node:crypto";
import type { CanUseTool, PermissionResult, PermissionUpdate } from "@anthropic-ai/claude-agent-sdk";
import { changeOf } from "./card-change.js";
import type {
  ApprovalAnswer,
  ApprovalCard,
  Card,
  CardAnswer,
  CardOutcome,
  CompactCard,
  FolderSettings,
  ProposalCard,
  Question,
  QuestionCard,
  TrustCard,
} from "./protocol.js";

/** Characters in one answer or note on a card (vc's `CAPS.value` is the same number). */
export const MAX_ANSWER = 2000;

type Pending = {
  card: Card;
  /** The answer as the session took it, or null when it is malformed; the card then stays open. */
  settle: (answer: unknown) => CardAnswer | null;
  cancel: (reason: string) => void;
};

export type CardEvents = { onCard: (card: Card) => void; onClosed: (id: string, outcome: CardOutcome) => void };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Black-box text for an approval card, never cut: Allow approves the whole input, so the card shows all
 * of it (its `.card-code` block scrolls). A cut would let a long command hide its end from the user.
 */
export function approvalDetail(input: Record<string, unknown>): string {
  const pick = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  const notebook = pick("notebook_path");
  if (notebook !== undefined) {
    const cell = `${pick("edit_mode") ?? "replace"} cell ${pick("cell_id") ?? ""}`.trim();
    return [notebook, cell, pick("new_source") ?? ""].filter((l) => l !== "").join("\n");
  }
  return pick("command") ?? pick("file_path") ?? pick("url") ?? pick("pattern") ?? JSON.stringify(input);
}

/**
 * The single rule "Always" may add: the CLI's first allow-rule suggestion, moved to this
 * app session. Other suggestions (setMode, addDirectories, saved destinations) are dropped,
 * so "Always" can never switch the session to accept-edits or write a settings file (spike P6).
 */
export function sessionRule(
  suggestions: PermissionUpdate[] | undefined,
): { update: PermissionUpdate; text: string } | null {
  for (const s of suggestions ?? []) {
    if (s.type === "addRules" && s.behavior === "allow" && s.rules.length > 0) {
      const update: PermissionUpdate = { type: "addRules", rules: s.rules, behavior: "allow", destination: "session" };
      const text = s.rules.map((r) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)).join(", ");
      return { update, text };
    }
  }
  return null;
}

/**
 * Approval, question and trust cards. Each card has a random id; only an answer for a
 * pending id counts, and the first answer wins.
 */
export class CardBroker {
  private pending = new Map<string, Pending>();
  /** What the user allowed before Claude Code asked (`askFirst`), by tool call. */
  private allowed = new Map<string, string>();

  constructor(
    private events: CardEvents,
    /** The session's own tools (a feature's MCP tools): allowed without a card, but only from an in-process server. */
    private autoAllowed: ReadonlySet<string>,
    /** Where the session works: a file is read there for what an edit would change. */
    private cwd: string,
    private newId: () => string = randomUUID,
  ) {}

  cards(): Card[] {
    return [...this.pending.values()].map((p) => p.card);
  }

  has(id: string): boolean {
    return this.pending.has(id);
  }

  private open(card: Card, settle: Pending["settle"], cancel: Pending["cancel"], signal?: AbortSignal): void {
    const abortReason = () =>
      typeof signal?.reason === "string" && signal.reason.length > 0 ? signal.reason : "The request was interrupted.";
    // Aborted before the card opened: the abort event will not fire again, so answer now and show nothing.
    if (signal?.aborted) {
      cancel(abortReason());
      return;
    }
    this.pending.set(card.id, { card, settle, cancel });
    signal?.addEventListener("abort", () => this.cancel(card.id, abortReason()), { once: true });
    this.events.onCard(card);
  }

  private cancel(id: string, reason: string): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    p.cancel(reason);
    this.events.onClosed(id, { cancelled: reason });
  }

  /** Answer from a browser tab. Unknown or already-answered ids return false and change nothing. */
  answer(id: string, answer: unknown): boolean {
    const p = this.pending.get(id);
    const took = p?.settle(answer);
    if (!took) return false;
    this.pending.delete(id);
    this.events.onClosed(id, { answer: took });
    return true;
  }

  /**
   * A tab's answer: the error to send back when the card is still open because the answer did not
   * settle it (incomplete), or null. An id that is not a string, unknown or already closed is ignored.
   */
  answerFromTab(id: unknown, answer: unknown): string | null {
    if (typeof id !== "string") return null;
    const known = this.has(id);
    return !this.answer(id, answer) && known && this.has(id) ? "That answer is incomplete." : null;
  }

  /** Denies the approvals and questions one subagent asked (by its task id), once it was stopped. */
  cancelAgent(agent: string, reason: string): void {
    for (const p of this.cards()) if ("agent" in p && p.agent === agent) this.cancel(p.id, reason);
  }

  /** Denies every approval and question, declines trust. Returns how many cards were open. */
  cancelAll(reason: string): number {
    const ids = [...this.pending.keys()];
    for (const id of ids) this.cancel(id, reason);
    return ids.length;
  }

  canUseTool: CanUseTool = (toolName, input, opts) => {
    if (this.autoAllowed.has(toolName) && opts.mcpServer?.source === "sdk") {
      return Promise.resolve({ behavior: "allow", updatedInput: input });
    }
    const agent = opts.agentID ? { agent: opts.agentID } : {};
    const allowed = this.allowed.get(opts.toolUseID);
    if (allowed !== undefined) {
      this.allowed.delete(opts.toolUseID);
      if (allowed === JSON.stringify(input)) return Promise.resolve({ behavior: "allow", updatedInput: input });
      // A hook of the user's changed it since: they see what would run, again with nothing to remember.
      return this.askWhole(toolName, input, opts.signal, agent);
    }
    if (toolName === "AskUserQuestion") return this.askQuestion(input, opts.signal, agent);
    return this.askApproval(toolName, input, opts.suggestions, opts.signal, agent);
  };

  /**
   * Asks before a tool call that sends something (decision 0090), whatever the permission mode: null once the user allows
   * it, else why not. It offers no rule, so the next one asks again. `canUseTool` then lets this one call through.
   */
  async askFirst(
    toolUseId: string,
    tool: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    agent: { agent?: string },
  ): Promise<string | null> {
    const result = await this.askWhole(tool, input, signal, agent);
    if (result.behavior === "deny") return result.message;
    this.allowed.set(toolUseId, JSON.stringify(input));
    return null;
  }

  /** An approval without a rule. A tool of an MCP server says beside its address what it does there, so it shows it all. */
  private askWhole(tool: string, input: Record<string, unknown>, signal: AbortSignal, agent: { agent?: string }) {
    const whole = tool.startsWith("mcp__") ? { detail: JSON.stringify(input) } : {};
    return this.askApproval(tool, input, undefined, signal, { ...agent, ...whole });
  }

  /** An approval card the app asks itself (no rule to remember): true when the user allows it. */
  async confirm(tool: string, detail: string): Promise<boolean> {
    const r = await this.askApproval(tool, { url: detail }, undefined, new AbortController().signal);
    return r.behavior === "allow";
  }

  private askApproval(
    tool: string,
    input: Record<string, unknown>,
    suggestions: PermissionUpdate[] | undefined,
    signal: AbortSignal,
    more: { agent?: string; detail?: string } = {},
  ): Promise<PermissionResult> {
    const rule = sessionRule(suggestions);
    const change = changeOf(tool, input, this.cwd);
    const card: ApprovalCard = {
      id: this.newId(),
      kind: "approval",
      tool,
      detail: approvalDetail(input),
      ...(change && { change }),
      rule: rule?.text ?? null,
      ...more,
    };
    return new Promise((resolve) => {
      const settle = (answer: unknown): ApprovalAnswer | null => {
        const taken = approvalResult(answer, input, rule);
        if (taken) resolve(taken.result);
        return taken?.answer ?? null;
      };
      const cancel = (reason: string) => resolve({ behavior: "deny", message: reason });
      this.open(card, settle, cancel, signal);
    });
  }

  private askQuestion(
    input: Record<string, unknown>,
    signal: AbortSignal,
    asker: Pick<QuestionCard, "agent" | "coordinator">,
    id = this.newId(),
  ): Promise<PermissionResult> {
    const questions = (Array.isArray(input.questions) ? input.questions : []) as Question[];
    const card: QuestionCard = { id, kind: "question", questions, ...asker };
    return new Promise((resolve) => {
      const settle = (answer: unknown): CardAnswer | null => {
        const taken = questionResult(answer, questions, input);
        if (taken) resolve(taken.result);
        return taken ? { answers: taken.answers } : null;
      };
      const cancel = (reason: string) => resolve({ behavior: "deny", message: reason });
      this.open(card, settle, cancel, signal);
    });
  }

  /** A question of a coordinator's own: its card's id once the user answered it, or why they didn't. */
  async ask(question: Question): Promise<{ answered: string } | { refused: string }> {
    const id = this.newId();
    const { signal } = new AbortController();
    const result = await this.askQuestion({ questions: [question] }, signal, { coordinator: true }, id);
    return result.behavior === "allow" ? { answered: id } : { refused: result.message };
  }

  /**
   * Bare start: ask once before project hooks and settings load, showing what they are, and resolve with whether the
   * folder is trusted. Cancel counts as "no". `onRemember`: the user asked not to be asked again for this folder while
   * its settings stay the same.
   */
  askTrust(cwd: string, settings: FolderSettings, onRemember: () => void): Promise<boolean> {
    const card: TrustCard = { id: this.newId(), kind: "trust", cwd, settings };
    return new Promise((resolve) => {
      const settle = (answer: unknown): CardAnswer | null => {
        if (!isObj(answer) || typeof answer.trusted !== "boolean") return null;
        if (answer.remember !== undefined && typeof answer.remember !== "boolean") return null;
        const taken = { trusted: answer.trusted, remember: answer.trusted && answer.remember === true };
        // Resolved first, so the session starts even if telling main fails. Remembered before the card closes: quitting
        // waits for the card, then for the settings write this starts in main.
        resolve(taken.trusted);
        if (taken.remember) onRemember();
        return taken;
      };
      this.open(card, settle, () => resolve(false));
    });
  }

  /**
   * A plan session's first automatic compact is held (plan HO4d): asks whether to hand off or compact. True lets the
   * next automatic compact go through; cancel counts as compact, so work never stops on it. `signal` closes the card
   * once the question is moot.
   */
  askCompact(signal?: AbortSignal): Promise<boolean> {
    const card: CompactCard = { id: this.newId(), kind: "compact" };
    return new Promise((resolve) => {
      const settle = (answer: unknown): CardAnswer | null => {
        if (!isObj(answer) || typeof answer.compact !== "boolean") return null;
        resolve(answer.compact);
        return { compact: answer.compact };
      };
      this.open(card, settle, () => resolve(true), signal);
    });
  }

  /**
   * Shows a coordinator's proposal, or an open one as main changed it. No answer from a tab settles it: main takes the
   * user's Start, and `started` then closes it.
   */
  propose(card: ProposalCard): void {
    this.open(
      card,
      () => null,
      () => undefined,
    );
  }

  /** Closes proposal `id`, once main starts its sessions with the briefs `start`. */
  started(id: string, start: string[]): void {
    if (this.pending.delete(id)) this.events.onClosed(id, { answer: { start } });
  }
}

/**
 * An approval card's answer from a tab, as the SDK's result and as the session took it; null when it is malformed (the
 * card then stays open).
 */
function approvalResult(
  answer: unknown,
  input: Record<string, unknown>,
  rule: ReturnType<typeof sessionRule>,
): { result: PermissionResult; answer: ApprovalAnswer } | null {
  if (!isObj(answer)) return null;
  const note = typeof answer.note === "string" ? answer.note.slice(0, MAX_ANSWER).trim() : "";
  if (answer.decision === "allow")
    return { result: { behavior: "allow", updatedInput: input }, answer: { decision: "allow" } };
  if (answer.decision === "always" && rule)
    return {
      result: { behavior: "allow", updatedInput: input, updatedPermissions: [rule.update] },
      answer: { decision: "always" },
    };
  if (answer.decision === "deny")
    return {
      result: { behavior: "deny", message: note ? `The user denied this: ${note}` : "The user denied this." },
      answer: note ? { decision: "deny", note } : { decision: "deny" },
    };
  return null;
}

/** A question card's answer, as the SDK's result and the answers taken: every question answered, within the cap, plus any notes; null otherwise. */
function questionResult(
  answer: unknown,
  questions: Question[],
  input: Record<string, unknown>,
): { result: PermissionResult; answers: Record<string, string> } | null {
  if (!isObj(answer) || !isObj(answer.answers)) return null;
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const a = answer.answers[q.question];
    if (typeof a !== "string" || !a.trim() || a.length > MAX_ANSWER) return null;
    answers[q.question] = a;
  }
  const updatedInput: Record<string, unknown> = { ...input, answers };
  const annotations = isObj(answer.annotations) ? notesFor(answer.annotations, answers) : {};
  if (Object.keys(annotations).length) updatedInput.annotations = annotations;
  return { result: { behavior: "allow", updatedInput }, answers };
}

/** The non-empty notes a tab sent, only for questions that were answered. */
function notesFor(raw: Record<string, unknown>, answers: Record<string, string>): Record<string, { notes: string }> {
  const annotations: Record<string, { notes: string }> = {};
  for (const [q, v] of Object.entries(raw)) {
    if (q in answers && isObj(v) && typeof v.notes === "string" && v.notes.trim())
      annotations[q] = { notes: v.notes.slice(0, MAX_ANSWER) };
  }
  return annotations;
}
