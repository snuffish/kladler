import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FolderEditors } from "../../../src/main/sessions/editors.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

const CART = "11111111-1111-4111-8111-111111111111";
const REFUND = "22222222-2222-4222-8222-222222222222";

/** A folder with a repository in it, and one with the transcripts of sessions that work there. */
function folder() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-editors-")));
  const cwd = join(root, "shop");
  const projects = join(root, "projects");
  mkdirSync(join(cwd, ".git"), { recursive: true });
  mkdirSync(join(projects, "shop"), { recursive: true });
  let calls = 0;
  const line = (at: number, block: object) =>
    `${JSON.stringify({ timestamp: new Date(at).toISOString(), message: { content: [block] } })}\n`;
  return {
    cwd,
    projects,
    /** `claude` ran a command, which was done at `at`. */
    run: (claude: string, command: string, at: number, end: "done" | "failed" | "waits" = "done") => {
      const id = `call-${++calls}`;
      const path = join(projects, "shop", `${claude}.jsonl`);
      appendFileSync(path, line(at - 1, { type: "tool_use", id, name: "Bash", input: { command } }));
      if (end !== "waits")
        appendFileSync(path, line(at, { type: "tool_result", tool_use_id: id, is_error: end === "failed" }));
    },
    /** `claude` calls a tool on a file, which was done at `at`; `end` false while it waits, an error when it failed. */
    edit: (claude: string, file: string, at: number, end: "done" | "failed" | "waits" = "done", agent?: string) => {
      const id = `call-${++calls}`;
      const dir = join(projects, "shop", ...(agent ? [claude, "subagents"] : []));
      mkdirSync(dir, { recursive: true });
      const path = join(dir, `${agent ?? claude}.jsonl`);
      appendFileSync(path, line(at - 1, { type: "tool_use", id, name: "Edit", input: { file_path: file } }));
      if (end !== "waits")
        appendFileSync(path, line(at, { type: "tool_result", tool_use_id: id, is_error: end === "failed" }));
    },
  };
}

const session = (id: string, cwd: string): SessionInfo => ({ id, cwd, state: "running", startedAt: 0 });

function editors(at: ReturnType<typeof folder>, sessions: SessionInfo[]) {
  const claude: Record<string, string> = { cart: CART, refund: REFUND };
  const list = { sessions };
  const of = new FolderEditors({
    sessions: () => list.sessions,
    claudeSession: (id) => claude[id] ?? null,
    nameOf: (s) => ({ cart: "Cart total", refund: "Refund emails" })[s.id] ?? s.id,
    projects: at.projects,
  });
  return { of, claude, list };
}

describe("FolderEditors (SS7)", () => {
  it("tells this session's files from the others' in the folder, subagents' too, and knows nothing of the rest", async () => {
    const at = folder();
    at.edit(CART, join(at.cwd, "src/vat.ts"), 100);
    at.edit(CART, join(at.cwd, "src/both.ts"), 100);
    at.edit(REFUND, join(at.cwd, "src/both.ts"), 100);
    at.edit(REFUND, join(at.cwd, "src/mail.ts"), 100, "done", "agent-a1");
    at.edit(REFUND, join(at.cwd, "src/denied.ts"), 100, "failed");
    at.edit(REFUND, join(at.cwd, "src/asks.ts"), 100, "waits");
    const { of } = editors(at, [session("cart", at.cwd), session("refund", at.cwd)]);
    const by = await of.since("cart", null);
    expect(by?.("src/vat.ts")).toEqual({ self: true, others: [] });
    expect(by?.("src/both.ts")).toEqual({ self: true, others: ["Refund emails"] });
    expect(by?.("src/mail.ts")).toEqual({ self: false, others: ["Refund emails"] });
    expect(by?.("src/denied.ts")).toEqual({ self: false, others: [] });
    expect(by?.("src/asks.ts")).toEqual({ self: false, others: [] });
  });

  it("counts only edits since the scope began, and reads what was written after the last time", async () => {
    const at = folder();
    at.edit(CART, join(at.cwd, "a.ts"), 100);
    at.edit(REFUND, join(at.cwd, "a.ts"), 300);
    const { of } = editors(at, [session("cart", at.cwd), session("refund", at.cwd)]);
    expect((await of.since("cart", 200))?.("a.ts")).toEqual({ self: false, others: ["Refund emails"] });
    at.edit(CART, join(at.cwd, "a.ts"), 400);
    expect((await of.since("cart", 200))?.("a.ts")).toEqual({ self: true, others: ["Refund emails"] });
  });

  it("says nothing of a folder the session has alone, a worktree of the same repository among them", async () => {
    const at = folder();
    const worktree = join(at.cwd, "..", "tree");
    mkdirSync(worktree);
    writeFileSync(join(worktree, ".git"), "gitdir: elsewhere");
    const { of } = editors(at, [session("cart", at.cwd), session("refund", worktree)]);
    expect(await of.since("cart", null)).toBeNull();
  });

  it("remembers a session that was archived while its edits are in what is shown, also from before /clear", async () => {
    const at = folder();
    const after = "33333333-3333-4333-8333-333333333333";
    at.edit(REFUND, join(at.cwd, "mail.ts"), 300);
    const { of, claude, list } = editors(at, [session("cart", at.cwd), session("refund", at.cwd)]);
    of.track();
    claude.refund = after;
    of.track();
    list.sessions = [session("cart", at.cwd)];
    expect((await of.since("cart", 200))?.("mail.ts").others).toEqual(["Refund emails"]);
    expect(await of.since("cart", 400)).toBeNull();
  });

  it("knows the one session that switched the branch since a time, and none when several did", async () => {
    const at = folder();
    const { of } = editors(at, [session("cart", at.cwd), session("refund", at.cwd)]);
    at.run(CART, "git switch refund-emails", 100);
    at.run(REFUND, "cd api && git switch -c refund-emails", 300);
    at.run(CART, "git status && npm run switch", 300);
    expect(await of.switchedBy(at.cwd, 200, "refund-emails")).toEqual({ id: "refund", name: "Refund emails" });
    expect(await of.switchedBy(at.cwd, 50, "refund-emails")).toBeNull();
    expect(await of.switchedBy(at.cwd, 400, "refund-emails")).toBeNull();
  });

  it("knows it of a command that still runs or failed after, and not of one that only put files back", async () => {
    const at = folder();
    const { of } = editors(at, [session("cart", at.cwd), session("refund", at.cwd)]);
    at.run(REFUND, "git switch -c refund-emails && npm test", 100, "waits");
    at.run(CART, "git checkout -- src/refund-emails.ts", 300);
    at.run(CART, "git checkout HEAD src/a.ts", 300);
    expect(await of.switchedBy(at.cwd, 200, "refund-emails")).toMatchObject({ id: "refund" });
    at.run(CART, "git switch main && npm test", 500, "failed");
    expect(await of.switchedBy(at.cwd, 400, "main")).toMatchObject({ id: "cart" });
  });

  it("counts an edit of a file only since it was last committed, where the rest isn't shown", async () => {
    const at = folder();
    const { of } = editors(at, [session("cart", at.cwd), session("refund", at.cwd)]);
    at.edit(REFUND, join(at.cwd, "a.ts"), 100);
    at.edit(REFUND, join(at.cwd, "b.ts"), 100);
    const editorsOf = await of.since("cart", null, new Map([["a.ts", 200]]));
    expect(editorsOf?.("a.ts").others).toEqual([]);
    expect(editorsOf?.("b.ts").others).toEqual(["Refund emails"]);
  });

  it("names files as git does when a session works below the top or came through a link", async () => {
    const at = folder();
    mkdirSync(join(at.cwd, "api"));
    const link = join(at.cwd, "..", "link");
    symlinkSync(at.cwd, link);
    at.edit(CART, "vat.ts", 100);
    at.edit(CART, join(at.cwd, "top.ts"), 100);
    const { of } = editors(at, [session("cart", join(at.cwd, "api")), session("refund", at.cwd)]);
    expect((await of.since("cart", null))?.("api/vat.ts").self).toBe(true);
    const linked = editors(at, [session("cart", link), session("refund", at.cwd)]);
    expect((await linked.of.since("cart", null))?.("top.ts").self).toBe(true);
  });
});
