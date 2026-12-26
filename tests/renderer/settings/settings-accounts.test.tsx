// @vitest-environment jsdom

import type { DevOpsState, Team, TeamChoice } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClaudeAccountState } from "../../../src/main/settings/claude-token.js";
import { Accounts } from "../../../src/renderer/settings/Accounts.js";
import type { ClaudeAccountBridge, DevOpsBridge } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const signedIn: DevOpsState = {
  state: "signed-in",
  via: "token",
  account: { id: "u-sam", name: "Sam Lind", email: "sam@x.se", organizations: ["infra", "shop"] },
  sync: null,
  stops: false,
  rights: null,
};

const claudeSignedIn: ClaudeAccountState = {
  state: "signed-in",
  via: "keychain",
  account: { email: "sam@claude.example", organization: "Acme", subscriptionType: "max" },
};

function makeClaude(
  now: ClaudeAccountState = { state: "signed-out" },
  setToken: ClaudeAccountBridge["setToken"] = async () => claudeSignedIn,
  clearToken: ClaudeAccountBridge["clearToken"] = async () => ({ state: "signed-out" }),
) {
  return {
    account: vi.fn(async () => now),
    setToken: vi.fn(setToken),
    clearToken: vi.fn(clearToken),
  };
}

function devOps(
  now: DevOpsState,
  signIn: DevOpsBridge["signIn"] = async () => signedIn,
  claude: ReturnType<typeof makeClaude> = makeClaude(),
) {
  const bridge = {
    account: vi.fn(async () => now),
    signIn: vi.fn(signIn),
    signOut: vi.fn(async (_drops: number) => 0),
    teams: vi.fn(async () => ({ teams: [], failures: [] })),
  };
  render(<Accounts claude={claude} devOps={bridge} team={null} follow={async () => undefined} />);
  return bridge;
}

describe("Settings › Accounts · Claude", () => {
  it("saves a pasted setup-token, shows the verified account, and removes it", async () => {
    const claude = makeClaude({ state: "signed-out" });
    devOps({ state: "signed-out" }, undefined, claude);
    const field = await screen.findByLabelText("Subscription token");
    const save = screen.getByRole("button", { name: "Save token" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(field, { target: { value: "sk-ant-oat01-example-token-value" } });
    fireEvent.click(save);
    expect(await screen.findByText("sam@claude.example")).toBeTruthy();
    expect(claude.setToken).toHaveBeenCalledWith("sk-ant-oat01-example-token-value");
    expect(screen.getByText("Max · Acme, saved in your keychain")).toBeTruthy();
    expect(screen.queryByLabelText("Subscription token")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove token" }));
    expect(await screen.findByLabelText("Subscription token")).toBeTruthy();
    expect(claude.clearToken).toHaveBeenCalledTimes(1);
  });

  it("shows why a pasted token was refused and keeps the typed value", async () => {
    const claude = makeClaude({ state: "signed-out" }, () =>
      Promise.reject(new Error("Refusing to run: Claude Code would not use your subscription token.")),
    );
    devOps({ state: "signed-out" }, undefined, claude);
    const field = (await screen.findByLabelText("Subscription token")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "bad-token-value-1234567890" } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Refusing to run: Claude Code would not use your subscription token.",
    );
    expect(field.value).toBe("bad-token-value-1234567890");
  });

  it("shows fallback file status and lets the user save a token in the keychain instead", async () => {
    const claude = makeClaude({ ...claudeSignedIn, via: "file" });
    devOps({ state: "signed-out" }, undefined, claude);
    expect(await screen.findByText("Max · Acme, read from ~/.claude/settings.api-key.json")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove token" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save in keychain" }));
    const field = await screen.findByLabelText("Subscription token");
    fireEvent.change(field, { target: { value: "sk-ant-oat01-new-keychain-token" } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    expect(await screen.findByText("Max · Acme, saved in your keychain")).toBeTruthy();
  });

  it("shows why a kept token failed, with Try again, Replace token and Remove token", async () => {
    const claude = makeClaude({ state: "error", via: "keychain", error: "Token expired" });
    devOps({ state: "signed-out" }, undefined, claude);
    expect(await screen.findByText("Can't sign in with your saved token")).toBeTruthy();
    expect(screen.getByText("Token expired")).toBeTruthy();
    claude.account.mockResolvedValue(claudeSignedIn);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("sam@claude.example")).toBeTruthy();
  });
});

describe("Settings › Accounts", () => {
  it("signs in with a token, then shows who it is and their organizations", async () => {
    const bridge = devOps({ state: "signed-out" });
    const field = await screen.findByLabelText("Personal access token");
    const signIn = screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement;
    fireEvent.change(field, { target: { value: "pat-123" } });
    expect(signIn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "shop" } });
    fireEvent.click(signIn);
    expect(await screen.findByText("Sam Lind")).toBeTruthy();
    expect(bridge.signIn).toHaveBeenCalledWith({ kind: "token", token: "pat-123", organization: "shop" });
    expect(screen.getByText("sam@x.se, signed in with a personal access token")).toBeTruthy();
    expect(screen.getByText("infra")).toBeTruthy();
    expect(screen.getByText("shop")).toBeTruthy();
    expect(screen.queryByLabelText("Personal access token")).toBeNull();
  });

  it("signs in with the Azure CLI", async () => {
    const bridge = devOps({ state: "signed-out" }, async () => ({ ...signedIn, via: "cli" }));
    fireEvent.click(await screen.findByRole("button", { name: "Use the Azure CLI" }));
    expect(await screen.findByText("sam@x.se, signed in with the Azure CLI")).toBeTruthy();
    expect(bridge.signIn).toHaveBeenCalledWith({ kind: "cli" });
  });

  it("shows why a sign-in was refused, and keeps the token typed", async () => {
    devOps({ state: "signed-out" }, () => Promise.reject(new Error("Azure DevOps refused the sign-in.")));
    const field = (await screen.findByLabelText("Personal access token")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "wrong" } });
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "shop" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Azure DevOps refused the sign-in.");
    expect(field.value).toBe("wrong");
  });

  it("says when a token for all accessible organizations stops, and only for one", async () => {
    devOps({ ...signedIn, stops: true });
    expect(await screen.findByText("This token stops working on 27 January 2027")).toBeTruthy();
    cleanup();
    devOps(signedIn);
    await screen.findByText("Sam Lind");
    expect(screen.queryByText("This token stops working on 27 January 2027")).toBeNull();
  });

  it("lists what a token needs, then which of it the signed-in token has", async () => {
    devOps({ state: "signed-out" });
    const needs = async () => (await screen.findAllByRole("listitem")).map((li) => li.textContent);
    expect(await needs()).toContain("Builds on pull requestsBuild (Read)Needed");
    expect(screen.queryByRole("link", { name: /Make a token/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "shop" } });
    expect(screen.getByRole("link", { name: /Make a token/ }).getAttribute("href")).toBe(
      "https://dev.azure.com/shop/_usersSettings/tokens",
    );
    cleanup();
    devOps({
      ...signedIn,
      rights: { workItems: "has", teams: "unknown", builds: "missing", code: "has", identity: "has" },
    });
    const lines = await needs();
    expect(lines).toContain("Your work and replies, and items on pull requestsWork Items (Read & write)✓ Can read");
    expect(lines).toContain("Projects and your teamsProject and Team (Read)Couldn't check");
    expect(lines).toContain("Builds on pull requestsBuild (Read)✗ Missing");
    // Only reading was tried.
    expect(lines).toContain("Pull requests, and posting to themCode (Read & write)✓ Can read");
    // The refused-token message must ask for every right Settings lists (issue #1903).
    const { whoAmI } = await import("../../../packages/azure-devops/src/account.js");
    const denied = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
    const message = await whoAmI({ kind: "token", token: "pat", organization: "shop" }, "Basic x", denied).catch(
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    for (const right of [
      "Work Items (Read & write)",
      "Project and Team (Read)",
      "Build (Read)",
      "Code (Read & write)",
      "Identity (Read)",
    ]) {
      expect(lines.some((line) => line?.includes(right))).toBe(true);
      expect(message).toContain(right);
    }
  });

  it("signs out", async () => {
    const bridge = devOps(signedIn);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Personal access token")).toBeTruthy();
    expect(bridge.signOut).toHaveBeenCalled();
  });

  it("says what a sign-out would drop, and signs out only when you say so again", async () => {
    const bridge = devOps(signedIn);
    bridge.signOut.mockImplementation(async (drops) => (drops === 2 ? 0 : 2));
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect((await screen.findByRole("alert")).textContent).toContain("2 changes still wait to go out");
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Sam Lind")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sign out and drop them" }));
    expect(await screen.findByLabelText("Personal access token")).toBeTruthy();
    expect(bridge.signOut.mock.calls).toEqual([[0], [0], [2]]);
  });

  it("says why a kept sign-in no longer works, with Try again and Sign out", async () => {
    const bridge = devOps({ state: "error", via: "cli", error: "Run az login, then try again." });
    expect(await screen.findByText("Can't sign in with the Azure CLI")).toBeTruthy();
    expect(screen.getByText("Run az login, then try again.")).toBeTruthy();
    bridge.account.mockResolvedValue(signedIn);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Sam Lind")).toBeTruthy();
  });

  it("takes a new token in place of one that ran out, without a sign-out", async () => {
    const bridge = devOps(
      { state: "error", via: "token", error: "Azure DevOps refused the sign-in" },
      async () => signedIn,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Replace token" }));
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "shop" } });
    fireEvent.change(screen.getByLabelText("Personal access token"), { target: { value: "new" } });
    expect(screen.getByRole("link", { name: /Make a token/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Sam Lind")).toBeTruthy();
    expect(bridge.signIn).toHaveBeenCalledWith({ kind: "token", token: "new", organization: "shop" });
    expect(bridge.signOut).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Personal access token")).toBeNull();
  });

  it("drops what a refused new token said when its rows close", async () => {
    devOps({ state: "error", via: "token", error: "It ran out" }, () => Promise.reject(new Error("Wrong token")));
    fireEvent.click(await screen.findByRole("button", { name: "Replace token" }));
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "shop" } });
    fireEvent.change(screen.getByLabelText("Personal access token"), { target: { value: "bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Wrong token");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers a new token when the sign-in ran out while Settings stood open", async () => {
    const bridge = devOps(signedIn);
    await screen.findByText("Sam Lind");
    bridge.account.mockResolvedValue({ state: "error", via: "token", error: "It ran out" });
    // The name can show a moment before Settings listens for the window's focus: let React's effects run first.
    await act(async () => {});
    fireEvent.focus(window);
    expect(await screen.findByRole("button", { name: "Replace token" })).toBeTruthy();
  });

  it("says how the last sync of pull requests went, organization failures included", async () => {
    devOps({
      ...signedIn,
      sync: { at: "2026-12-16T07:40:00Z", pulls: 12, failures: [{ organization: "infra", error: "refused" }] },
    } as DevOpsState);
    expect(
      await screen.findByText(/^12 open pull requests where you review or are the author\. Synced at/),
    ).toBeTruthy();
    expect(screen.getByText("infra: refused")).toBeTruthy();
  });

  it("says why a sync couldn't run", async () => {
    devOps({ ...signedIn, sync: { error: "Run az login, then try again." } } as DevOpsState);
    expect(await screen.findByText("Run az login, then try again.")).toBeTruthy();
  });
});

/** Accounts in the Settings window, which follows what the user picks. */
function Window({ first, bridge }: { first: Team | null; bridge: DevOpsBridge }) {
  const [claude] = useState(() => makeClaude());
  const [team, setTeam] = useState(first);
  return <Accounts claude={claude} devOps={bridge} team={team} follow={async (next) => setTeam(next)} />;
}

describe("Settings › Accounts · Your team", () => {
  const PAYMENTS: Team = { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" };
  const PLATFORM: Team = { ...PAYMENTS, id: "t2", name: "Platform" };
  const WEB: Team = { ...PAYMENTS, id: "t3", name: "Web" };
  const CHOICES: TeamChoice[] = [
    { ...PAYMENTS, yours: { sprint: "Sprint 51", people: 6 } },
    { ...PLATFORM, yours: { sprint: null, people: 1 } },
    { ...WEB, yours: null },
  ];

  function accounts(first: Team | null, teams: DevOpsBridge["teams"] = async () => ({ teams: CHOICES, failures: [] })) {
    const bridge = { account: async () => signedIn, signIn: async () => signedIn, signOut: async () => 0, teams };
    render(<Window first={first} bridge={bridge} />);
  }

  it("lists your teams with their sprint, follows the one you pick, and lets you change it", async () => {
    accounts(null);
    expect(await screen.findByText("You are in it. Sprint 51, 6 people")).toBeTruthy();
    expect(screen.getByText("You are in it. Works without sprints")).toBeTruthy();
    const pick = screen.getByRole("button", { name: "Follow shop / Payments" });
    pick.focus();
    fireEvent.click(pick);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Follow/ })).toBeNull());
    expect(screen.getByText("shop / Payments")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(await screen.findByRole("button", { name: "Follow shop / Platform" }));
    expect(await screen.findByText("shop / Platform")).toBeTruthy();
  });

  it("shows the teams you aren't in when asked, or at once when you are in none", async () => {
    accounts(null);
    fireEvent.click(await screen.findByRole("button", { name: "Show 1 more" }));
    expect(screen.getByRole("button", { name: "Follow shop / Web" })).toBeTruthy();
    cleanup();
    accounts(null, async () => ({ teams: [{ ...WEB, yours: null }], failures: [] }));
    expect(await screen.findByRole("button", { name: "Follow shop / Web" })).toBeTruthy();
  });

  it("asks for a team again when the one followed is in an organization the sign-in doesn't reach", async () => {
    accounts({ ...PAYMENTS, organization: "elsewhere" });
    expect(await screen.findByRole("button", { name: "Follow shop / Payments" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("says why the teams couldn't be read, and tries again", async () => {
    let fails = true;
    accounts(null, async () => {
      if (fails) throw new Error("Azure DevOps refused the sign-in");
      return { teams: CHOICES, failures: [] };
    });
    expect(await screen.findByText("Azure DevOps refused the sign-in")).toBeTruthy();
    fails = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Follow shop / Payments" })).toBeTruthy();
  });

  it("lists what it could read beside the organization and the team it couldn't", async () => {
    accounts(null, async () => ({
      teams: [{ ...PAYMENTS, yours: { error: "503" } }],
      failures: [{ organization: "infra", error: "The sign-in needs Project and Team (Read)." }],
    }));
    expect(await screen.findByText("You are in it. Its sprint couldn't be read: 503")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Follow shop / Payments" })).toBeTruthy();
    expect(screen.getByText("Couldn't read the teams in infra")).toBeTruthy();
    expect(screen.getByText("The sign-in needs Project and Team (Read).")).toBeTruthy();
  });
});
