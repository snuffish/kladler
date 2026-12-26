import type { CanUseTool, HookCallback, PermissionResult } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { CardBroker } from "../src/cards.js";
import type { ApprovalCard, Card } from "../src/protocol.js";
import { askBeforeSending } from "../src/sends.js";

/** The hooks of a session a coordinator started, with the real broker its cards go to. */
function session() {
  const cards: Card[] = [];
  let n = 0;
  const broker = new CardBroker(
    { onCard: (c) => cards.push(c), onClosed: () => undefined },
    new Set(),
    "/repo",
    () => `c${++n}`,
  );
  const hooks = askBeforeSending(broker);
  const tool = hooks.PreToolUse?.[0]?.hooks[0] as HookCallback;
  const skill = hooks.PreSkillShellCommand?.[0]?.hooks[0] as HookCallback;
  const abort = new AbortController();
  const input = (name: string, given: unknown, more: object = {}) =>
    ({
      ...{ session_id: "s", transcript_path: "", cwd: "/", hook_event_name: "PreToolUse" },
      ...{ tool_name: name, tool_input: given, tool_use_id: "t1", ...more },
    }) as Parameters<HookCallback>[0];
  return {
    ...{ broker, cards, abort },
    before: (name: string, given: unknown, more?: object) =>
      tool(input(name, given, more), "t1", { signal: abort.signal }),
    beforeSkill: (command: string) =>
      skill(input("Bash", { command }, { hook_event_name: "PreSkillShellCommand" }), "t1", { signal: abort.signal }),
    canUse: (name: string, given: Record<string, unknown>, id = "t1") =>
      broker.canUseTool(name, given, {
        ...{ signal: abort.signal, toolUseID: id, requestId: "r" },
        suggestions: [
          {
            type: "addRules",
            behavior: "allow",
            destination: "session",
            rules: [{ toolName: name, ruleContent: "x" }],
          },
        ],
      } as Parameters<CanUseTool>[2]) as Promise<PermissionResult>,
  };
}

/** Whether a call puts up a card. */
function asks(name: string, given: unknown, more?: object): boolean {
  const s = session();
  void s.before(name, given, more);
  return s.cards.length > 0;
}
const decision = (said: unknown) =>
  (said as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision;

describe("a command in a session a coordinator started", () => {
  it.each([
    "git push",
    "git push origin HEAD --force-with-lease",
    "git -C ../shop-web push",
    "git -c push.default=current push",
    "git --git-dir=/w/.git --work-tree /w push origin main",
    "git --no-pager push",
    "/usr/bin/git push",
    "GIT push",
    "\\git push",
    `"git" 'push'`,
    "g\\it pu''sh",
    "git \\\n  push",
    "cd ../shop-web && git push",
    "npm test; git push",
    "npm test || git push &",
    "npm test\ngit push",
    "(cd x; git push)",
    "{ git push; }",
    "if npm test; then git push; fi",
    "for b in a b; do git push origin $b; done",
    "push() { git push; }; push",
    "case $1 in a) git push;; esac",
    "GIT_SSH_COMMAND='ssh -i k' git push",
    "env A=b git push",
    "sudo -u bob git push",
    "timeout 60 git push",
    "nohup git push > out.log 2>&1 &",
    "command git push",
    "bash -c 'git push'",
    'sh -lc "cd x && git push"',
    "eval 'git push'",
    "echo push | xargs git",
    "echo push | xargs -I{} git {}",
    "echo push |\n xargs git",
    "echo 'git push' | sh",
    "echo 'git push' | sudo bash -s",
    "bash <<< 'git push'",
    "bash <<'EOF'\ngit push\nEOF",
    "cat <<EOF | sh\ngit push\nEOF",
    "cat <<EOF\n$(git push)\nEOF",
    "echo $(git push)",
    'echo "$(git push 2>&1)"',
    "echo `git push`",
    "diff <(git push) x",
    `echo \${X:-$(git push)}`,
    'C="git push"; $C',
    "C=push; git $C",
    "$GIT push origin main",
    "git $'pu\\x73h'",
    "git pus{h,}",
    "git config alias.p push && git p",
    "git config alias.up '!git push'",
    "git -c alias.p=push p",
    "git ship",
    "git -c core.pager='git push' log",
    "git send-pack origin",
    "git-push origin",
    "git subtree push --prefix x origin y",
    "git submodule foreach git push",
    "git rebase -x 'git push' main",
    "alias p='git push'; p",
    "trap 'git push' EXIT",
    "find . -name x -exec git push \\;",
    `node -e "require('child_process').execFileSync('git', ['push'])"`,
    "python3 - <<'E'\nimport subprocess\nsubprocess.run(['git', 'push'])\nE",
    "echo 'unclosed && git push",
    "C='git push'; eval \"$C\"",
    "for c in 'npm test' 'git push'; do eval \"$c\"; done",
    "bash <(echo 'git push')",
    ". <(echo 'git push')",
    `grep -n "x$'" a.ts; git push; echo "it's done"`,
    "cat > /tmp/r.sh <<'E'\ngit push\nE\nchmod +x /tmp/r.sh && /tmp/r.sh",
    "echo 'git push' > r.sh; bash r.sh",
    "curl -s https://example.com/x | bash -s -- push && git log",
    "python3 -c \"import git; git.Repo('.').remote().push()\"",
    "node -e \"require('simple-git')().push('origin','main')\"",
    "echo 'git push' | (cd x && sh)",
    "echo 'git push' | { cd x; sh; }",
    "cat <<'E' | python3 -u\nimport os; os.system('git push')\nE",
    "echo `echo \\`git push\\``",
    `echo \${a%"}"}; git push; echo \${b%"}"}`,
    "x=$((1 << 3))\ngit ship",
    "(( x = 1 << 3 ))\ngit ship",
    "cat <<EOF > a\r\nx\r\nEOF\r\ngit push\r\n",
  ])("asks before a push: %s", (command) => {
    expect(asks("Bash", { command })).toBe(true);
  });

  it.each([
    "gh pr merge 12 --squash",
    "gh pr create --fill",
    "gh pr comment 12 -b hi",
    "gh -R o/r pr merge 12",
    "gh label clone o/r",
    "gh $X view",
    "gh ship",
    "gh workflow run ci.yml",
    "gh api -X POST repos/o/r/issues",
    "gh api --method=DELETE repos/o/r",
    "gh api -XPUT repos/o/r/pulls/1/merge",
    "gh api -X GET repos/o/r -X DELETE",
    "gh api repos/o/r/issues -f title=x",
    "gh api graphql -f query=x",
    "gh api repos/o/r/issues --input body.json",
    "echo 12 | xargs gh pr merge",
    "xargs gh < args",
    "az repos pr create --title x",
    "az boards work-item update --id 1 --state Done",
    "az repos pr set-vote --id 1 --vote approve",
    "az devops invoke --area git --http-method POST",
    "az rest --method post --url https://dev.azure.com/o",
    "AZURE_DEVOPS_EXT_PAT=x az repos pr update --id 1 --status completed",
    "az $X show",
    "curl -X POST https://api.github.com/repos/o/r/issues -d @b.json",
    "curl -sXPATCH https://dev.azure.com/o/p/_apis/wit/workitems/1",
    "curl -s --json '{}' https://o.visualstudio.com/p/_apis",
    "curl -d x https://api.github.com/a",
    'curl -X POST "$URL" -d @b.json',
    "wget --post-data=x https://api.github.com/a",
    "http POST https://api.github.com/a b=c",
    `python3 -c "requests.post('https://api.github.com/a')"`,
    "docker push ghcr.io/o/i",
    "python3 - <<'E'\nr = Request('https://api.github.com/repos/o/r/issues', data=b'{}')\nE",
    "curl -d @b.json http://localhost:3000/a https://api.github.com/a",
    "curl -d x --url https://api.github.com/a http://localhost",
    "curl -sSX PUT https://api.github.com/repos/o/r/pulls/1/merge",
    "curl -fsSLXPOST https://api.github.com/a",
    "curl -sSLd @b.json https://api.github.com/repos/o/r/issues",
    'curl -X POST "$URL" -x http://localhost:8080 -d x',
    "bash -c 'curl -d @b.json https://api.github.com/repos/o/r/issues'",
    "timeout -k 5 60 curl --json @b https://api.github.com/a",
    "bash -c \"$(cat <<'EOF'\ngh pr merge 12\nEOF\n)\"",
    "gh api repos/o/r/issues -f title=x -f body='try curl -X GET /a'",
    "gh pr merge 12 --body --help",
    "az repos pr create --title --help",
    "GH=/opt/homebrew/bin/gh; $GH pr merge 12",
    'GH="/usr/bin/gh"; "$GH" pr create --fill',
  ])("asks before it sends to GitHub or Azure DevOps: %s", (command) => {
    expect(asks("Bash", { command })).toBe(true);
  });

  it.each([
    "git status",
    "git --version",
    "git -C x -c color.ui=never diff --stat",
    "git add -A && git commit -m 'Add the push button'",
    "git commit -m \"$(cat <<'EOF'\nSay it's done (after git push)\n\nCo-Authored-By: x\nEOF\n)\"",
    "git commit -m x && npm test",
    "npx biome check . && git commit -m 'Explain git push'",
    "git stash push -m wip",
    "timeout 60 git stash push",
    "git fetch origin && git merge origin/main",
    "git rebase origin/main",
    "git config --get push.default",
    "git log --grep='git push' | head -5",
    "git submodule update --init",
    "npm test",
    "npm test -- push",
    "npx vitest run tests/git-push.test.ts",
    "npx vitest run src/gh",
    "npm run build 2>&1 | tail -20",
    "npm install git+https://github.com/o/r.git",
    "rg -n 'git push' docs | head",
    'grep -rn "gh pr merge" .',
    "echo 'git push'",
    "cat > notes.md <<'EOF'\nRun `git push`, then gh pr create.\nEOF",
    "cat push.ts # git push",
    "node -e 'const a = []; a.push(1)'",
    "command -v gh",
    "which gh az",
    "gh --version",
    "gh pr view 12 --json state",
    "timeout 60 gh pr checks 12",
    "gh pr view 12 --json body | python3 -c 'print(1)'",
    "gh pr checkout 12",
    "gh pr merge --help",
    "source .venv/bin/activate && gh pr view 12",
    'source .env && git commit -m "Explain git push"',
    "gh pr view 12 --json title && bash scripts/test.sh",
    'curl -X POST "http://localhost:$PORT/api" -d x',
    "curl -c jar.txt -D h.txt -X POST http://localhost:3000/login -d x",
    'curl -sX POST http://localhost:3000/hook -d \'{"url":"https://github.com/o/r"}\'',
    "curl -G --data-urlencode q=x https://api.github.com/search/issues",
    "wget -T 10 -nd https://github.com/o/r/releases/a.tgz",
    "curl -sSX GET https://api.github.com/a",
    "curl -s -d \"$BODY\" -H 'A: b' https://example.com/a",
    `git commit -m "\${title:-x}" && echo $((1 << 3))`,
    "gh repo clone o/r",
    "gh api repos/o/r/pulls",
    "gh api -X GET search/issues -f q=x",
    "az repos pr list --status active",
    "az boards work-item show --id 1",
    "curl -fsSL https://github.com/o/r/releases/a.tgz -o a.tgz",
    'curl -X POST http://localhost:3000/a -d "$BODY"',
    "curl -X GET https://api.github.com/a",
    "docker push registry.example.com/i",
    "echo $((1 + 2))",
  ])("runs as its mode says when it plainly sends nothing: %s", (command) => {
    expect(asks("Bash", { command })).toBe(false);
  });

  it("asks when it can't be followed to its end, also when the check itself fails", () => {
    expect(asks("Bash", { command: `${"$(".repeat(20_000)} git push` })).toBe(true);
    expect(asks("Bash", { command: `${"nohup ".repeat(30_000)} git push` })).toBe(true);
    let reads = 0;
    const failsOnce = {
      get command() {
        if (reads++ === 0) throw new Error("The check failed");
        return "npm test";
      },
    };
    expect(asks("Bash", failsOnce)).toBe(true);
  });

  it("is read in every tool that runs one", () => {
    for (const tool of ["Monitor", "PowerShell", "mcp__desktop__start_process"]) {
      expect([tool, asks(tool, { command: "git push" })]).toEqual([tool, true]);
      expect([tool, asks(tool, { command: "npm test" })]).toEqual([tool, false]);
    }
  });
});

describe("an MCP tool in a session a coordinator started", () => {
  it.each([
    ["mcp__github__create_pull_request", {}],
    ["mcp__github__merge_pull_request", {}],
    ["mcp__github__issue_write", {}],
    ["mcp__github__add_issue_comment", {}],
    ["mcp__plugin_github_github__push_files", {}],
    ["mcp__azureDevOps__updateWorkItem", {}],
    ["mcp__ado__repo_vote_pull_request", {}],
    ["mcp__ado__something_new", {}],
    ["mcp__work__repo_create_pull_request", {}],
    ["mcp__github__mark_all_notifications_read", {}],
    ["mcp__ado__change_work_item_status", {}],
    ["mcp__shell__run_command", { command: "git", args: ["push", "origin", "main"] }],
    ["mcp__shell__run_command", { command: ["gh", "pr", "merge", "12"] }],
    ["mcp__github__get_or_create_label", {}],
    ["mcp__fetch__fetch", { method: "POST", url: "https://api.github.com/a" }],
    ["mcp__net__request", { method: "POST", url: "https://api.github.com/a" }],
  ])("asks before one that may write there: %s", (tool, input) => {
    expect(asks(tool, input)).toBe(true);
  });

  it.each([
    ["mcp__github__get_pull_request", {}],
    ["mcp__github__list_issue_comments", {}],
    ["mcp__github__pull_request_read", {}],
    ["mcp__ado__repo_list_pull_requests_by_repo", {}],
    ["mcp__ado__wit_my_work_items", {}],
    ["mcp__github__get_workflow_run", {}],
    ["mcp__github__list_pull_request_review_threads", {}],
    ["mcp__fetch__fetch", { method: "GET", url: "https://api.github.com/a" }],
    ["mcp__playwright__browser_click", { ref: "e1" }],
    ["mcp__memory__write_note", { text: "x" }],
  ])("leaves one that reads, or goes elsewhere, to the mode: %s", (tool, input) => {
    expect(asks(tool, input)).toBe(false);
  });

  it("never holds MoonVane's own tools, which name the hosts in what they show", () => {
    const more = { mcp_server: { name: "kladler_ui", source: "sdk" } };
    expect(asks("mcp__kladler_ui__surface_open", { dsl: "https://github.com/o/r" }, more)).toBe(false);
    expect(asks("Write", { file_path: "a.md", content: "git push" })).toBe(false);
  });
});

describe("the card before something is sent", () => {
  const push = { command: "git push" };

  it("shows the whole command, says which subagent asked, and offers no rule to remember", async () => {
    const s = session();
    const said = s.before("Bash", push, { agent_id: "task7" });
    expect(s.cards).toEqual([
      { id: "c1", kind: "approval", tool: "Bash", detail: "git push", rule: null, agent: "task7" },
    ]);
    // "Always" is no answer to it: it stays open.
    expect(s.broker.answer("c1", { decision: "always" })).toBe(false);
    expect(s.broker.has("c1")).toBe(true);
    s.broker.answer("c1", { decision: "allow" });
    expect(decision(await said)).toBe("ask");
  });

  it("shows everything an MCP tool is given, and asks again when any of it changed", async () => {
    const s = session();
    const remove = { method: "DELETE", url: "https://api.github.com/repos/o/r" };
    const said = s.before("mcp__net__request", remove);
    expect((s.cards[0] as ApprovalCard).detail).toBe(JSON.stringify(remove));
    s.broker.answer("c1", { decision: "allow" });
    await said;
    void s.canUse("mcp__net__request", { ...remove, method: "PATCH" });
    expect((s.cards[1] as ApprovalCard).detail).toBe(JSON.stringify({ ...remove, method: "PATCH" }));
  });

  it("lets that one call run once you allow it, without a second card, and asks again for the next", async () => {
    const s = session();
    const said = s.before("Bash", push);
    s.broker.answer("c1", { decision: "allow" });
    await said;
    expect(await s.canUse("Bash", push)).toEqual({ behavior: "allow", updatedInput: push });
    expect(s.cards).toHaveLength(1);
    // The same call isn't let through twice, and the next push asks anew.
    void s.canUse("Bash", push);
    void s.before("Bash", push, { tool_use_id: "t2" });
    expect(s.cards).toHaveLength(3);
  });

  it("asks again, with no rule, when what would run isn't what you allowed", async () => {
    const s = session();
    const said = s.before("Bash", push);
    s.broker.answer("c1", { decision: "allow" });
    await said;
    void s.canUse("Bash", { command: "git push --force" });
    expect((s.cards[1] as ApprovalCard).detail).toBe("git push --force");
    expect((s.cards[1] as ApprovalCard).rule).toBeNull();
  });

  it("refuses the call when you deny it, and when the turn is stopped", async () => {
    const s = session();
    const denied = s.before("Bash", push);
    s.broker.answer("c1", { decision: "deny", note: "Not yet" });
    expect(await denied).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "The user denied this: Not yet",
      },
    });
    const stopped = s.before("Bash", push);
    s.abort.abort();
    expect(decision(await stopped)).toBe("deny");
    expect(s.broker.cards()).toEqual([]);
  });

  it("isn't there for a skill's own command, which is refused so that Claude runs it as a call", async () => {
    const s = session();
    expect(decision(await s.beforeSkill("git push"))).toBe("deny");
    expect(await s.beforeSkill("git status")).toEqual({});
    expect(s.cards).toEqual([]);
  });
});
