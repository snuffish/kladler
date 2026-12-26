import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseAndValidateSurface } from "@moonvane/dsl";
import type { FrameLocator, Page } from "playwright-core";
import { expect } from "vitest";
import { DISABLE_FEEDBACK_ISSUE_ENV } from "../../src/main/feedback/feedback-issue.js";

/** What the smoke tests share: a throwaway home to start the built app in, and a way to open a surface in it. */

// Disable issue filing and strip GitHub CLI / keyring env so local smoke runs never read OS-keyring gh auth or file live issues.
const {
  GH_TOKEN: _gh,
  GITHUB_TOKEN: _github,
  GH_CONFIG_DIR: _ghConfig,
  DBUS_SESSION_BUS_ADDRESS: _dbus,
  ...outside
} = process.env;

export const isMac = process.platform === "darwin";

/** A home folder with a placeholder token: no prompt is sent, so the token is never checked. */
export function smokeHome(): { home: string; env: Record<string, string>; profileDir: string } {
  const home = mkdtempSync(join(tmpdir(), "kladler-smoke-"));
  mkdirSync(join(home, ".claude"));
  const token = { env: { CLAUDE_CODE_OAUTH_TOKEN: "smoke-test-placeholder-token" } };
  writeFileSync(join(home, ".claude", "settings.api-key.json"), JSON.stringify(token), { mode: 0o600 });
  const env = {
    // A proxy named in the environment would catch what the window sends, and hide a leak.
    ...Object.fromEntries(
      Object.entries(outside).flatMap(([name, value]) => (value && !/_proxy$/i.test(name) ? [[name, value]] : [])),
    ),
    HOME: home,
    // macOS finds the home folder without HOME, so Electron would open the user's real profile.
    CFFIXED_USER_HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    [DISABLE_FEEDBACK_ISSUE_ENV]: "1",
  };
  const profileDir = isMac
    ? join(home, "Library", "Application Support", "MoonVane")
    : join(home, ".config", "moonvane");
  return { home, env, profileDir };
}

type SurfaceOpener = (id: string, body: string, data?: Record<string, unknown>) => Promise<FrameLocator>;

/** Reloads the page and keeps its session's port, so a test can say what the session would when Claude opens a surface. */
export async function surfaceOpener(page: Page): Promise<SurfaceOpener> {
  // String scripts: tests typecheck without the DOM lib.
  await page.addInitScript(`addEventListener("message", (e) => {
    if (e.data?.type === "moonvane:session-port" && e.data.port) window.smokePort = e.data.port;
  })`);
  await page.reload();
  await expect.poll(() => page.evaluate("!!window.smokePort"), { timeout: 15_000 }).toBe(true);
  /** Opens a surface on the stage, and answers with the first drawing with code in it. */
  return async (id, body, data = {}) => {
    const dsl = `surface "${id}" title="Code" slot=stage wait=false {\n${body}\n}`;
    const { surface, summary, diagnostics } = parseAndValidateSurface(dsl);
    expect(diagnostics).toEqual([]);
    const value = { id, rev: 1, surface, summary, data, asker: { kind: "main" }, openedAt: Date.now() };
    const chunk = { type: "CUSTOM", name: "moonvane.surface.open", value, timestamp: value.openedAt };
    const sent = JSON.stringify(JSON.stringify({ type: "chunk", chunk }));
    await page.evaluate(`smokePort.dispatchEvent(new MessageEvent("message", { data: ${sent} }))`);
    return page.frameLocator(".kd-stage-held:not([hidden]) iframe").first();
  };
}
