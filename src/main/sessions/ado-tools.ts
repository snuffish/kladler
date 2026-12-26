// Detects Azure DevOps MCP servers configured in the user's own Claude Code setup so MoonVane's Start panel can warn
// honestly and offer an opt-in per-session toggle without ever blocking user tools by default. No Electron import.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "@moonvane/core/json-file";

const ADO_TEXT = /azure[-_ ]?devops|dev\.azure\.com|visualstudio\.com|@azure-devops\/mcp/i;
const ADO_NAME = /(?:^|[-_])(ado|azdo)(?:$|[-_])/i;

function isAdoServer(name: string, config: unknown): boolean {
  if (ADO_TEXT.test(name) || ADO_NAME.test(name)) return true;
  if (!isObject(config)) return false;
  const parts: string[] = [];
  if (typeof config.command === "string") parts.push(config.command);
  if (typeof config.url === "string") parts.push(config.url);
  if (Array.isArray(config.args)) {
    for (const a of config.args) if (typeof a === "string") parts.push(a);
  }
  return parts.some((p) => ADO_TEXT.test(p));
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isObject(raw) ? raw : null;
  } catch {
    // Missing or unreadable user config file; treat as no configured servers.
    return null;
  }
}

function collectFrom(servers: unknown, found: Set<string>): void {
  if (!isObject(servers)) return;
  for (const [name, config] of Object.entries(servers)) {
    if (name.trim() && !/\s/.test(name) && isAdoServer(name, config)) found.add(name);
  }
}

/** Azure DevOps MCP server names configured in Claude Code's user or project files for `folder`. */
export function adoMcpServers(home: string, folder: string | null): string[] {
  const found = new Set<string>();
  const claudeJson = readJson(join(home, ".claude.json"));
  if (claudeJson) {
    collectFrom(claudeJson.mcpServers, found);
    if (folder && isObject(claudeJson.projects) && isObject(claudeJson.projects[folder])) {
      collectFrom(claudeJson.projects[folder].mcpServers, found);
    }
  }
  const userSettings = readJson(join(home, ".claude", "settings.json"));
  if (userSettings) collectFrom(userSettings.mcpServers, found);
  if (folder) {
    const projectMcp = readJson(join(folder, ".mcp.json"));
    if (projectMcp) collectFrom(projectMcp.mcpServers, found);
  }
  return [...found].sort();
}

/** Claude Code `--disallowedTools` specs covering every tool exposed by the named MCP servers. */
export function disallowAdoTools(servers: readonly string[]): string[] {
  return servers.flatMap((name) => [`mcp__${name}`, `mcp__${name}__*`]);
}
