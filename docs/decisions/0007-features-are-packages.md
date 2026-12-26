# 0007. Features are packages in this repository, not runtime plugins

- **Status:** Accepted
- **Date:** 2026-12-15
- **Superseded in part by:** [0030](0030-shared-session-host.md) (per-session `utilityProcess` clause),
  [1873](1873-views-stay-behind-boundaries.md) (point 1, for view code)

## Context

vc, teammates' pull requests (M3) and the DevOps area (an idea) are each big enough to feel like plugins.
Snuffish asked whether they should be. A runtime plugin system (a loader, a manifest, a versioned API, UI in its own
origin, a consent prompt per plugin) pays off when other people ship features or features update apart from the
app. Neither is true here: Snuffish is the only user and every feature is first-party. What is wanted is the rest:
each feature kept apart, switchable off, removable, and tested on its own.

The features are also not one shape. vc plugs into a session (decision 0002). The PR inbox and the DevOps area plug
into the app: a sidebar entry, a view, Needs you items, a Settings section, background sync. Both of those sit on the
same Azure DevOps sign-in and data.

Analysis: [Features as plugins in Klådler](https://claude.ai/artifact/TAsApZncaCaecx7QKxG7jo). Agreed with
Snuffish on 2026-12-15.

## Decision

1. **A feature is a workspace package** (`packages/vc`, later `packages/azure-devops`) compiled and shipped with
   the app. Core never imports a feature; a feature imports only core's public exports. Main holds one list of
   features, read at start; Settings can drop a feature from it.
2. **Two contracts, each written for its first caller.** The session-feature contract is phase 0c's, for vc. The
   app-area contract (sidebar entry, view, Needs you source, Settings section) is written in M3 slice 1 for the PR
   inbox. Neither is generalised before a second caller needs it.
3. **One Azure DevOps package** serves both the PR inbox and the DevOps area. They are two views of one
   integration, not two features.
4. **Core keeps every surface a feature appears on:** sessions, chat, cards and Needs you, the review view (a PR is
   another diff source for plan step 6's view), the sidebar, palette and Settings, `safeStorage`, History.
5. **Processes go by job, not by feature.** One `utilityProcess` per session (0002) and one for Azure DevOps sync,
   which main restarts if it dies. Feature panes are plain React in the renderer, each inside an error boundary.
   Tokens stay in main; a session reads DevOps through a read-only MCP server that asks main over IPC.
6. **Claude Code plugins** (skills, MCP servers, hooks) are the only plugins loaded at run time, through the SDK.

## Consequences

- Phase 0c is unchanged.
- No loader, manifest or plugin API is built. Revisit only if someone other than Snuffish ships a feature, or
  features must update apart from the app; that needs a new record.
- A feature can only narrow what a session may do (read-only tools, a hook that refuses writes), never widen it
  past the person's permission rules.
