// SurfaceFeature: MoonVane's in-process MCP server (`kladler_ui`) and Feature definition for DSL surfaces.

import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import type { Diagnostic, JsonObject } from "@moonvane/dsl";
import { z } from "zod";
import type { Feature } from "../feature.js";
import type { PendingAsker } from "../session/pending-work.js";
import type { SurfaceBroker, SurfaceOpenResult, SurfacePatchResult } from "./broker.js";
import { CODE_DRAWING_PROMPT, SURFACE_PROMPT } from "./prompt.js";

export const SURFACE_SERVER_NAME = "kladler_ui";

/** Tool names auto-allowed by `CardBroker` when served from the in-process SDK MCP server. */
export const SURFACE_MCP_TOOLS: ReadonlySet<string> = new Set([
  `mcp__${SURFACE_SERVER_NAME}__surface_open`,
  `mcp__${SURFACE_SERVER_NAME}__surface_patch`,
  `mcp__${SURFACE_SERVER_NAME}__surface_close`,
]);

const REPAIR_HINTS: Readonly<Record<string, string>> = {
  "expected-surface": 'Wrap nodes in a single root `surface "<id>" title="..." { ... }` block.',
  "expected-patch": 'Use `patch "<surface-id>" { data /path = value; set @id.prop value }` for patches.',
  "unknown-primitive": "Use only primitives listed in the MoonVane Surfaces prompt (no raw HTML tags).",
  "unknown-prop":
    "Check allowed props on this primitive (universal modifiers: id, gap, pad, tone, surface, density, align, editable).",
  "invalid-enum": "Pick one of the listed enum values without extra punctuation.",
  "invalid-action": 'Use an action call like `toggle($ui.open)`, `set($ui.tab, "all")`, or `emit("name")`.',
  "invalid-action-target": "Only `$ui.*` state is mutable from UI actions; update `$data.*` via `surface_patch`.",
  "invalid-feed":
    'Write the feeds out, as in `feeds=["git.status"]`; other live data goes in `$data` with `surface_patch`.',
  "refresh-without-feeds": 'Give the surface the feeds first, as in `feeds=["git.status"]`, or use `emit("name")`.',
  "unexpected-children":
    "Leaf primitives (text, badge, button, table, code, diff, diagram, drawing, sandbox, chart, sparkline, recommend, matrix) cannot contain `{ ... }` children.",
  "unterminated-string": 'Close every `"..."` or multiline `"""..."""` string literal.',
  "macro-args": 'Name every value of a macro, as in `stat label="Open" value=$data.open`.',
  "missing-macro-param": "Pass every param the macro's line in the prompt lists.",
  "unknown-macro-param": "Pass only the params the macro's line in the prompt lists, and `id`.",
  "macro-children": "Pass a macro's content through its params, or write the block out in primitives.",
  "invalid-owner":
    'Write `owner="api"` on a `card` or `part`, with the `name` you give that subagent in its Agent call.',
  "nested-owner": "Put each worker's section beside the others, not inside one.",
  "not-your-section":
    "Patch nodes inside the card or part with your name as `owner`, without adding `state`, `tokens` or `recommend`, and `$data` under your name, as in `data /<name>/done = 3`.",
  "invalid-drawing":
    "Use only the elements and attributes under Drawings: colours are role tokens such as `accent`, looks are attributes, never `style` or `class`, and there are no scripts, images or outside links.",
  "missing-alt": 'Say what the drawing shows, for someone who can\'t see it: `alt="..."`.',
  "sandbox-off": "Draw it with `drawing`, or without a picture. The user can turn on drawings with code in Settings.",
  "duplicate-id": "Give each node a unique `id=` within the surface.",
};

/** Formats DSL diagnostics with deduplicated, actionable repair hints for LLM self-correction. */
export function formatSurfaceDiagnostics(diagnostics: readonly Diagnostic[]): string {
  const lines = diagnostics.map((d) => `${d.line}:${d.col} [${d.code}] ${d.message}`);
  const hints = [...new Set(diagnostics.map((d) => REPAIR_HINTS[d.code]).filter((h): h is string => Boolean(h)))];
  if (hints.length === 0) return lines.join("\n");
  return `${lines.join("\n")}\nHints:\n${hints.map((h) => `- ${h}`).join("\n")}`;
}

type ToolTextResult = { content: [{ type: "text"; text: string }]; isError?: true };

function textResult(text: string, isError = false): ToolTextResult {
  return isError ? { content: [{ type: "text", text }], isError: true } : { content: [{ type: "text", text }] };
}

function formatOpenResult(res: SurfaceOpenResult): ToolTextResult {
  if (!res.ok) {
    return textResult(`Invalid surface DSL — fix and retry:\n${formatSurfaceDiagnostics(res.diagnostics)}`, true);
  }
  if (res.status === "sent") return textResult(res.replyDsl);
  if (res.status === "action") return textResult(res.event);
  if (res.status === "shown") return textResult(`Surface "${res.id}" opened (rev ${res.rev}, non-blocking).`);
  return textResult(`Surface "${res.id}" ${res.status}: ${res.reason}.`);
}

function formatPatchResult(res: SurfacePatchResult): ToolTextResult {
  if (!res.ok) {
    return textResult(
      `Invalid patch DSL — nothing was applied, fix and retry:\n${formatSurfaceDiagnostics(res.diagnostics)}`,
      true,
    );
  }
  const missing = res.missing.length > 0 ? ` Missing targets: ${res.missing.join(", ")}.` : "";
  const unseen = res.unseenCode ? " The user has drawings with code off, so they don't see the <sandbox> on it." : "";
  return textResult(`Patched "${res.id}" (rev ${res.rev}, ${res.applied} ops applied).${missing}${unseen}`);
}

export type SurfaceFeatureOptions = {
  /** Resolves which asker (main or subagent) invoked a tool call. */
  askerFor?: (toolUseId: string | undefined) => PendingAsker;
  /** Optional extra prompt lines appended after `SURFACE_PROMPT`. */
  extraPrompt?: string;
};

/** The id of the tool call an MCP tool's handler was called for. */
export function extractToolUseId(extra: unknown): string | undefined {
  if (!extra || typeof extra !== "object") return undefined;
  const rec = extra as { toolUseId?: unknown; _meta?: Record<string, unknown> };
  if (typeof rec.toolUseId === "string" && rec.toolUseId) return rec.toolUseId;
  const metaId = rec._meta?.["claudecode/toolUseId"];
  return typeof metaId === "string" && metaId ? metaId : undefined;
}

/** Creates the `@moonvane/core` `Feature` that equips a Claude Code session with DSL surfaces over AG-UI. */
export function createSurfaceFeature(broker: SurfaceBroker, opts: SurfaceFeatureOptions = {}): Feature {
  const openTool = tool(
    "surface_open",
    "Open or update a native MoonVane DSL surface beside the chat. Use it by default, with wait=false, when your answer to the user can be shown: a list of things with fields, a comparison, a flow, numbers, status or a mockup. A subagent reports to the agent that started it, so it opens one only when told to. Set wait=true to pause until the user replies, or omit wait to let confidence gating decide.",
    {
      dsl: z.string().describe('Complete `surface "<id>" ... { ... }` DSL block'),
      data: z.record(z.string(), z.unknown()).optional().describe("Initial $data JSON object"),
      wait: z.boolean().optional().describe("True to block for user reply; false to show non-blocking"),
      replaces: z.string().optional().describe("Earlier surface id this version replaces for diffing"),
    },
    async (args, extra) => {
      const toolUseId = extractToolUseId(extra);
      const asker = opts.askerFor?.(toolUseId);
      const res = await broker.open({
        dsl: args.dsl,
        ...(args.data ? { data: args.data as JsonObject } : {}),
        ...(args.wait !== undefined ? { wait: args.wait } : {}),
        ...(args.replaces ? { replaces: args.replaces } : {}),
        ...(asker ? { asker } : {}),
      });
      return formatOpenResult(res);
    },
  );

  const patchTool = tool(
    "surface_patch",
    'Apply surgical `$data` or AST updates (`patch "<id>" { ... }`) to an open surface in place.',
    {
      dsl: z.string().describe('A `patch "<id>" { data /k = v; set @node.prop val; ... }` block'),
    },
    async (args, extra) => formatPatchResult(broker.patch(args.dsl, opts.askerFor?.(extractToolUseId(extra)))),
  );

  const closeTool = tool(
    "surface_close",
    "Close an open surface by id.",
    {
      id: z.string().describe("Surface id to close"),
    },
    async (args, extra) => {
      if (broker.sharedWith(args.id, opts.askerFor?.(extractToolUseId(extra)))) {
        return textResult(`"${args.id}" is a surface you share, so only the agent that opened it can close it.`, true);
      }
      const closed = broker.close(args.id, "cancelled", "Closed by agent");
      return closed ? textResult(`Closed surface "${args.id}".`) : textResult(`No open surface "${args.id}".`, true);
    },
  );

  const server = createSdkMcpServer({
    name: SURFACE_SERVER_NAME,
    version: "0.1.0",
    tools: [openTool, patchTool, closeTool],
    // Behind tool search, Claude would have to look the tools up first, and answers in Markdown instead.
    alwaysLoad: true,
  });

  const prompt = [SURFACE_PROMPT, broker.codeAllowed ? CODE_DRAWING_PROMPT : "", opts.extraPrompt ?? ""]
    .filter(Boolean)
    .join("\n\n");
  return {
    mcpServers: { [SURFACE_SERVER_NAME]: server },
    prompt,
  };
}
