import { describe, expect, it } from "vitest";
import { homeBrief } from "../../../src/main/cloud/cloud-home.js";
import type { CloudSession } from "../../../src/main/cloud/cloud-sessions.js";

const session: CloudSession = {
  ...{ id: "cloud-csv", name: "Add a CSV export", openedAt: 1, repository: "acme/shop-web", folder: "/work/shop-web" },
  ...{
    task: "Add a CSV export to the report list.\nFollow the PDF export.\n",
    branch: "claude/csv-export",
    from: "main",
  },
  pushed: { sha: "9a40c57", subject: "Test the CSV export", at: 300, ahead: null },
  pull: {
    ...{ number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true },
    said: { what: "done", text: "The report list has a CSV export, with tests.", at: 400 },
  },
  home: null,
};
const work = {
  files: [{ path: "csv.ts", added: 41, removed: 0 }],
  commits: [
    { sha: "3f9c2a1", subject: "Add the CSV writer" },
    { sha: "9a40c57", subject: "Test the CSV export" },
  ],
};

describe("the brief of a cloud session brought home", () => {
  it("tells the task, the commits, the pull request and Claude's last word, and asks for no change yet", () => {
    expect(homeBrief(session, work, null)).toBe(
      [
        "This worktree is on the branch claude/csv-export, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.",
        "Its task was:\n\n<task>\nAdd a CSV export to the report list.\nFollow the PDF export.\n</task>",
        "It pushed:\n\n- 3f9c2a1 Add the CSV writer\n- 9a40c57 Test the CSV export",
        "Its draft pull request 482: https://github.com/acme/shop-web/pull/482",
        "It said it was done:\n\nThe report list has a CSV export, with tests.",
        "Read what the branch changed since main, and tell me in a few lines where the work stands. Change nothing yet. Answer in the language the task is written in.",
      ].join("\n\n"),
    );
  });

  it("tells the second time what the branch got since the first, which may be yours", () => {
    const again = { ...session, home: { cwd: "/worktrees/csv", at: 350 } };
    const [writer] = work.commits;
    const brief = homeBrief(again, work, writer ? [writer] : null);
    expect(brief).toContain(
      "It pushed, before I first brought it home:\n\n- 3f9c2a1 Add the CSV writer\n\nThe branch got these since, from it or from here:\n\n- 9a40c57 Test the CSV export\n\n",
    );
    expect(brief).toContain("I brought it home before, so this worktree may have changes that aren't committed.");
    // Nothing new since.
    expect(homeBrief(again, work, work.commits)).toContain(
      "before I first brought it home:\n\n- 3f9c2a1 Add the CSV writer\n- 9a40c57 Test the CSV export\n\nIts draft",
    );
    // It can't be told what was there then.
    expect(homeBrief(again, work, null)).toContain("The branch has these commits, from it or from here:\n\n- 3f9c2a1");
  });

  it("leaves out what GitHub didn't show: a comment it pushed after, the commits and the start branch", () => {
    const asked = { what: "asks" as const, text: "Include archived reports?", at: 200 };
    const went = { ...session, from: null, pull: session.pull && { ...session.pull, draft: false, said: asked } };
    expect(homeBrief(went, null, null)).toBe(
      [
        "This worktree is on the branch claude/csv-export, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.",
        "Its task was:\n\n<task>\nAdd a CSV export to the report list.\nFollow the PDF export.\n</task>",
        "Its pull request 482: https://github.com/acme/shop-web/pull/482",
        "It may still be at work in the cloud, so look at what GitHub has of the branch before you push.",
        "Read what the branch changed, and tell me in a few lines where the work stands. Change nothing yet. Answer in the language the task is written in.",
      ].join("\n\n"),
    );
    const waits = { ...went, pull: went.pull && { ...went.pull, said: { ...asked, at: 350 } } };
    expect(homeBrief(waits, null, null)).toContain(
      "It asked me, and I want to answer here:\n\nInclude archived reports?",
    );
    expect(homeBrief(waits, { failed: "git diff failed: unknown revision origin/main" }, null)).toContain(
      "\n\nMoonVane couldn't list what it pushed: git diff failed: unknown revision origin/main\n\n",
    );
  });

  it("has the session here ask what the one in the cloud waits for, and says when that may still be at work", () => {
    const asked = { what: "asks" as const, text: "Include archived reports?", at: 400 };
    const waits = homeBrief({ ...session, pull: session.pull && { ...session.pull, said: asked } }, null, null);
    expect(waits).toContain("It asked me, and I want to answer here:\n\nInclude archived reports?");
    expect(waits).toContain("Ask me its question again, with what you found that bears on it. Change nothing yet.");
    expect(waits).not.toContain("still be at work");
    const works = homeBrief({ ...session, pull: session.pull && { ...session.pull, said: null } }, null, null);
    expect(works).toContain(
      "It may still be at work in the cloud, so look at what GitHub has of the branch before you push.",
    );
    expect(homeBrief(session, null, null)).not.toContain("still be at work");
    // Brought home once more, it is still open there.
    const home = { cwd: "/worktrees/csv", at: 500, took: 400 };
    expect(
      homeBrief({ ...session, home, pull: session.pull && { ...session.pull, said: asked } }, null, null),
    ).toContain("It asked me, and I want to answer here");
  });

  it("tells what this side and GitHub each have, and to merge it or to leave it", () => {
    const again = { ...session, home: { cwd: "/worktrees/csv", at: 350 } };
    const both = { mine: 1, theirs: 2 };
    const merges = homeBrief(again, null, null, { ...both, merge: true });
    expect(merges).toContain(
      "This worktree has 1 commit that GitHub lacks, and GitHub has 2 that it lacks. Merge origin/claude/csv-export into it first, and keep what both did. Don't push it yet.",
    );
    expect(merges).toContain("where the work stands. Change nothing else yet.");
    const leaves = homeBrief(again, null, null, { ...both, merge: false });
    expect(leaves).toContain("that it lacks. Leave them as they are until I say what to do.");
    expect(leaves).toContain("Change nothing yet.");
    expect(homeBrief(again, null, null, { mine: 0, theirs: 1, merge: true })).toContain(
      "This worktree has changes that aren't committed in files that GitHub has changed since, in 1 commit that it lacks. Commit mine, then merge origin/claude/csv-export into it, and keep what both did. Don't push it yet.",
    );
  });
});
