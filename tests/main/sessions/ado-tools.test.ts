import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { adoMcpServers, disallowAdoTools } from "../../../src/main/sessions/ado-tools.js";

describe("detecting Azure DevOps MCP servers in the user's Claude setup", () => {
  it("finds Azure DevOps servers across ~/.claude.json, per-project config, settings.json and .mcp.json", () => {
    const root = mkdtempSync(join(tmpdir(), "moonvane-ado-tools-"));
    const home = join(root, "home");
    const folder = join(root, "repo");
    mkdirSync(join(home, ".claude"), { recursive: true });
    mkdirSync(folder, { recursive: true });

    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({
        mcpServers: {
          "azure-devops": { command: "npx", args: ["-y", "@azure-devops/mcp", "shop"] },
          github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] },
        },
        projects: {
          [folder]: {
            mcpServers: {
              work: { command: "node", args: ["bridge.js", "https://dev.azure.com/shop"] },
            },
          },
          "/other/repo": {
            mcpServers: {
              otherAdo: { command: "npx", args: ["-y", "@azure-devops/mcp", "other"] },
            },
          },
        },
      }),
    );
    writeFileSync(
      join(home, ".claude", "settings.json"),
      JSON.stringify({
        mcpServers: {
          my_ado: { url: "https://internal.example/mcp" },
          postgres: { command: "pg-mcp" },
        },
      }),
    );
    writeFileSync(
      join(folder, ".mcp.json"),
      JSON.stringify({
        mcpServers: {
          "team-azdo": { command: "custom-mcp" },
          filesystem: { command: "fs-mcp" },
        },
      }),
    );

    expect(adoMcpServers(home, folder)).toEqual(["azure-devops", "my_ado", "team-azdo", "work"]);
    expect(adoMcpServers(home, null)).toEqual(["azure-devops", "my_ado"]);
  });

  it("ignores missing or invalid config files and builds disallow patterns for each server", () => {
    const home = mkdtempSync(join(tmpdir(), "moonvane-ado-empty-"));
    writeFileSync(join(home, ".claude.json"), "{not json");
    expect(adoMcpServers(home, null)).toEqual([]);
    expect(disallowAdoTools(["azure-devops", "work"])).toEqual([
      "mcp__azure-devops",
      "mcp__azure-devops__*",
      "mcp__work",
      "mcp__work__*",
    ]);
  });
});
