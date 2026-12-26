import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  answerOf,
  editHandoff,
  estimateTokens,
  handoffChecks,
  handoffReplyOf,
  midPhase,
  saveHandoff,
  startFromHandoff,
  userEditsOf,
} from "../../../src/main/plans/handoffs.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  }).trim();

function repo(): string {
  // git reports the real path, and macOS keeps tmpdir() behind the /var -> /private/var link.
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "kladler-handoff-")));
  git(cwd, "init", "-q", "-b", "checkout/payments");
  writeFileSync(join(cwd, "a.txt"), "a\n");
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  return cwd;
}

const usage = (n: number) => ({ input_tokens: n, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 });
/** Claude Code's transcript: the session's answers, and a subagent's after them. */
const transcript = [
  { type: "user", message: { content: "Go" } },
  { type: "assistant", message: { usage: { ...usage(1000), cache_read_input_tokens: 600_000, output_tokens: 500 } } },
  { type: "assistant", isSidechain: true, message: { usage: usage(9) } },
]
  .map((r) => JSON.stringify(r))
  .join("\n");

const outline = {
  goal: "Rewrite checkout.",
  done: "The payment service.",
  decisions: [],
  didntWork: [],
  next: ["Checkout UI"],
  readFirst: ["src/payments/gateway.ts"],
  questions: [],
};

describe("handoffChecks", () => {
  it("reads the branch, the last commit and the session's context from a real repository", async () => {
    const cwd = repo();
    expect(await handoffChecks(cwd, transcript, null)).toEqual({
      branch: "checkout/payments",
      commit: git(cwd, "rev-parse", "--short", "HEAD"),
      uncommitted: 0,
      tokens: 601_500,
      tests: null,
      pull: null,
    });
  });

  it("adds the session's last test run and the pull request from its branch", async () => {
    const cwd = repo();
    git(cwd, "remote", "add", "origin", "https://dev.azure.com/acme/shop/_git/web");
    const at = "2026-12-16T10:00:00.000Z";
    const test = [
      {
        type: "assistant",
        timestamp: at,
        message: { content: [{ type: "tool_use", id: "a", name: "Bash", input: { command: "npm test" } }] },
      },
      {
        type: "user",
        timestamp: at,
        message: { content: [{ type: "tool_result", tool_use_id: "a", content: "Tests  212 passed (212)" }] },
      },
    ]
      .map((r) => JSON.stringify(r))
      .join("\n");
    expect(await handoffChecks(cwd, test, [])).toMatchObject({
      tests: { command: "npm test", result: "passed", count: 212, at: Date.parse(at) },
      pull: "none",
    });
  });

  it("counts a dirty tree as uncommitted, and says none for a detached head or no answer yet", async () => {
    const cwd = repo();
    git(cwd, "checkout", "-q", "--detach");
    writeFileSync(join(cwd, "a.txt"), "changed\n");
    writeFileSync(join(cwd, "new.txt"), "new\n");
    expect(await handoffChecks(cwd, "", null)).toMatchObject({ branch: null, uncommitted: 2, tokens: null });
  });
});

describe("saveHandoff", () => {
  const checks = { branch: "main", commit: "a41c9e2", uncommitted: 0, tokens: 1000, tests: null, pull: null };

  it("saves standalone handoffs as handoff-N.md with no phase numbers and reads them back (PL13)", async () => {
    const cwd = repo();
    const first = await saveHandoff(cwd, "Fix login redirect", outline, checks);
    expect(first).toEqual({
      title: "Fix login redirect",
      from: null,
      to: null,
      outline,
      checks,
      file: join(cwd, "docs", "handoffs", "fix-login-redirect", "handoff-1.md"),
    });
    const second = await saveHandoff(join(cwd, "docs"), "Fix login redirect", outline, checks);
    expect(second.file).toBe(join(cwd, "docs", "handoffs", "fix-login-redirect", "handoff-2.md"));
  });

  it("keeps git from seeing the handoffs with one line in .git/info/exclude, added once", async () => {
    const cwd = repo();
    await saveHandoff(cwd, "Checkout rewrite", outline, checks, { from: 1, to: 2 });
    await saveHandoff(cwd, "Fix sheet height", outline, checks);
    const exclude = readFileSync(join(cwd, ".git", "info", "exclude"), "utf8");
    expect(exclude.split("\n").filter((l) => l === "/docs/handoffs/")).toHaveLength(1);
    expect(git(cwd, "status", "--porcelain")).toBe("");
    expect(existsSync(join(cwd, ".gitignore"))).toBe(false);
  });

  it("writes the requested phase numbers even when earlier handoffs are missing, and disambiguates repeats", async () => {
    const cwd = repo();
    const first = await saveHandoff(cwd, "Checkout rewrite", outline, checks, { from: 2, to: 3 });
    expect(first).toMatchObject({
      title: "Checkout rewrite",
      from: 2,
      to: 3,
      file: join(cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3.md"),
    });
    const second = await saveHandoff(cwd, "Checkout rewrite", outline, checks, { from: 2, to: 3 });
    expect(second).toMatchObject({
      title: "Checkout rewrite",
      from: 2,
      to: 3,
      file: join(cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3-2.md"),
    });
    const standalone = await saveHandoff(cwd, "Checkout rewrite", outline, checks);
    expect(standalone).toMatchObject({
      from: null,
      to: null,
      file: join(cwd, "docs", "handoffs", "checkout-rewrite", "handoff-1.md"),
    });
  });

  it("refuses a folder outside git, where there is nowhere to keep it", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "kladler-no-git-"));
    await expect(saveHandoff(cwd, "Loose", outline, checks)).rejects.toThrow("kept in a git repository");
  });
});

describe("editHandoff", () => {
  it("saves the edited outline over the file and keeps its title, phases and MoonVane's checks", async () => {
    const checks = { branch: "main", commit: "a41c9e2", uncommitted: 2, tokens: 612_000, tests: null, pull: null };
    const saved = await saveHandoff(repo(), "Checkout rewrite", outline, checks, { from: 1, to: 2 });
    const edited = { ...outline, next: ["Cart summary", "Payment step"], questions: ["Apple Pay in phase 3?"] };
    const back = await editHandoff(saved.file, edited);
    expect(back).toEqual({ ...saved, outline: edited });
    expect(readFileSync(saved.file, "utf8")).toContain("- Cart summary\n- Payment step");
  });
});

describe("handoffReplyOf", () => {
  it("hands on the outline, and throws the fork's own error", () => {
    expect(handoffReplyOf({ type: "done", result: "", structuredOutput: outline })).toEqual(outline);
    expect(() => handoffReplyOf({ type: "failed", error: "Claude's handoff stopped: error_max_turns" })).toThrow(
      "error_max_turns",
    );
    expect(() => handoffReplyOf({ type: "done", result: "" })).toThrow("without its outline");
    expect(() => handoffReplyOf({ type: "written", outline })).toThrow("unexpected reply");
  });
});

describe("answerOf", () => {
  it("hands on the earlier phase's answer, and throws the fork's own error", () => {
    expect(answerOf({ type: "done", result: "  Only network is retried.\n" })).toBe("Only network is retried.");
    expect(() => answerOf({ type: "done", result: "  " })).toThrow("answered with nothing");
    expect(() => answerOf({ type: "failed", error: "The earlier phase answered with nothing" })).toThrow(
      "answered with nothing",
    );
    expect(() => answerOf({ type: "written", outline })).toThrow("unexpected reply");
  });
});

describe("estimateTokens", () => {
  it("estimates about four characters per token", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("a".repeat(400))).toBe(100);
    expect(estimateTokens("a".repeat(6))).toBe(2);
  });
});

describe("a mid-phase handoff", () => {
  it("puts the phase's open checkboxes first, keeps Claude's other steps, and only Claude's once the phase ended", () => {
    const claude = { ...outline, next: ["Fix the cart test I broke", "Pay"] };
    expect(midPhase(claude, ["Cart", "Pay"]).next).toEqual(["Cart", "Pay", "Fix the cart test I broke"]);
    expect(midPhase(outline, ["Cart summary"]).goal).toBe(outline.goal);
    expect(midPhase(outline, null)).toBe(outline);
    expect(midPhase(outline, [])).toBe(outline);
  });
});

describe("userEditsOf and startFromHandoff", () => {
  const checks = { branch: "main", commit: "a41c9e2", uncommitted: 0, tokens: 1000, tests: null, pull: null };
  const fakeSessions = { start: async () => "2" };

  it("returns null when unchanged (ignoring extra whitespace) and captures added, removed, or reordered entries", () => {
    expect(userEditsOf(outline, { ...outline, goal: `  Rewrite   checkout.  ` })).toBeNull();
    expect(
      userEditsOf(outline, {
        ...outline,
        next: [...outline.next, "Name the new function `lowerCase`, not `lower`: I changed my mind"],
        done: "The payment service and webhook.",
      }),
    ).toEqual({
      added: [
        { section: "Done in this phase", text: "The payment service and webhook." },
        { section: "Next steps", text: "Name the new function `lowerCase`, not `lower`: I changed my mind" },
      ],
      removed: [],
    });
    // Removing a bullet reports what was removed.
    expect(userEditsOf(outline, { ...outline, next: [] })).toEqual({
      added: [],
      removed: [{ section: "Next steps", text: "Checkout UI" }],
    });
    // Reordering next steps still counts as a user edit.
    expect(userEditsOf({ ...outline, next: ["A", "B"] }, { ...outline, next: ["B", "A"] })).toEqual({
      added: [],
      removed: [],
    });
  });

  it("tells the new session when the user edited the handoff, what they added or removed, and that their words win over the plan", async () => {
    const cwd = repo();
    const saved = await saveHandoff(cwd, "Checkout rewrite", outline, checks, { from: 1, to: 2 });
    const unchanged = await startFromHandoff(
      fakeSessions,
      saved.file,
      { cwd, from: "11111111-1111-4111-8111-111111111111", original: saved.outline },
      null,
      null,
    );
    expect(unchanged.message).toContain("the handoff the last phase wrote");
    expect(unchanged.message).toContain("first. Then read the files it names:");
    expect(unchanged.message).not.toContain("edited");

    const note = "Name the new function `lowerCase`, not `lower`: I changed my mind";
    await editHandoff(saved.file, { ...saved.outline, next: [...saved.outline.next, note] });
    const edited = await startFromHandoff(
      fakeSessions,
      saved.file,
      { cwd, from: "11111111-1111-4111-8111-111111111111", original: saved.outline },
      null,
      null,
    );
    expect(edited.message).toContain("user edited");
    expect(edited.message).toContain(`- Next steps: ${note}`);
    expect(edited.message).toContain("override both");

    // Removal-only edit omits "The user added or changed:" and names what was removed.
    await editHandoff(saved.file, { ...saved.outline, next: [] });
    const removedOnly = await startFromHandoff(
      fakeSessions,
      saved.file,
      { cwd, from: "11111111-1111-4111-8111-111111111111", original: saved.outline },
      null,
      null,
    );
    expect(removedOnly.message).toContain("user edited");
    expect(removedOnly.message).not.toContain("The user added or changed:");
    expect(removedOnly.message).toContain("The user removed:");
    expect(removedOnly.message).toContain("- Next steps: Checkout UI");
  });

  it("uses earlier-session wording and phase: null when starting from a standalone handoff (PL13)", async () => {
    const cwd = repo();
    const saved = await saveHandoff(cwd, "Fix login redirect", outline, checks);
    const links: unknown[] = [];
    const sessions = {
      start: async (_c: string, _m: unknown, _r: null, _t: null, _mo: string | null, link: unknown) => {
        links.push(link);
        return "2";
      },
    };
    const unchanged = await startFromHandoff(
      sessions,
      saved.file,
      { cwd, from: "11111111-1111-4111-8111-111111111111", original: saved.outline },
      null,
      null,
    );
    expect(links[0]).toMatchObject({ file: saved.file, phase: null });
    expect(unchanged.message).toContain("Go on from the handoff the earlier session wrote:");
    expect(unchanged.message).not.toContain("last phase");

    await editHandoff(saved.file, { ...saved.outline, goal: "Strip trailing slash before comparing URIs." });
    const edited = await startFromHandoff(
      sessions,
      saved.file,
      { cwd, from: "11111111-1111-4111-8111-111111111111", original: saved.outline },
      null,
      null,
    );
    expect(edited.message).toContain("differ from the rest of the handoff");
    expect(edited.message).toContain("- Goal: Strip trailing slash before comparing URIs.");
    expect(edited.message).not.toContain("Goal of the plan");
  });
});
