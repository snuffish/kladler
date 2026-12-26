// The CSV export of the boards CL-*: a cloud session from its first push to where its work goes on.

import type { FileDiff } from "@moonvane/core";
import type { UIMessage } from "@tanstack/ai";
import { taskPart } from "../../shared/home-task.js";
import type { BridgeData } from "./bridge.js";
import { cloudAsks, cloudPull, cloudRow, csvPushed, linterDone, pushedAt } from "./cloud-data.js";
import { beforeCoordinator, clockAt } from "./coordinator-data.js";
import { file, line } from "./diff-lines.js";

/** What the CSV session's branch holds once it is done (board CL-done); CL-open has its first three files and two commits. */
export const CSV_FILES = [
  { path: "export.ts", added: 58, removed: 4 },
  { path: "csv.ts", added: 41, removed: 0 },
  { path: "toolbar.tsx", added: 12, removed: 5 },
  { path: "list.tsx", added: 9, removed: 3 },
  { path: "csv.test.ts", added: 52, removed: 0 },
  { path: "strings.ts", added: 12, removed: 0 },
];
/** What Review shows of the CSV session's branch: `CSV_FILES` in the list's order, with the lines of three of them. */
export const CSV_DIFFS: FileDiff[] = [
  file("csv.test.ts", "added", 52, 0, [
    line("add", 'import { expect, it } from "vitest";', undefined, 1),
    line("add", 'import { writeCsv } from "./csv";', undefined, 2),
    line("add", "", undefined, 3),
    line("add", 'it("quotes a field with a comma", () => {', undefined, 4),
    line("add", '  expect(writeCsv(["Name"], [["Berg, Ida"]])).toBe(\'Name\\r\\n"Berg, Ida"\');', undefined, 5),
    line("add", "});", undefined, 6),
  ]),
  file("csv.ts", "added", 41, 0, [
    line(
      "add",
      "/** Rows as CSV. A field with a comma, a quote or a line break is quoted (RFC 4180). */",
      undefined,
      1,
    ),
    line("add", "export function writeCsv(columns: string[], rows: string[][]): string {", undefined, 2),
    line("add", '  return [columns, ...rows].map((row) => row.map(field).join(",")).join("\\r\\n");', undefined, 3),
    line("add", "}", undefined, 4),
  ]),
  file("export.ts", "modified", 58, 4, [
    line("context", 'import { writePdf } from "./pdf";', 1, 1),
    line("add", 'import { writeCsv } from "./csv";', undefined, 2),
    line("context", "", 2, 3),
    line("del", "export function exportReports(reports: Report[]) {", 3),
    line("del", "  return writePdf(reports);", 4),
    line("add", "export function exportReports(reports: Report[], format: Format) {", undefined, 4),
    line("add", "  const rows = reports.map(toRow);", undefined, 5),
    line("add", '  if (format === "csv") return writeCsv(COLUMNS, rows);', undefined, 6),
    line("add", "  return writePdf(rows);", undefined, 7),
    line("context", "}", 5, 8),
  ]),
  file("list.tsx", "modified", 9, 3),
  file("strings.ts", "modified", 12, 0),
  file("toolbar.tsx", "modified", 12, 5),
];
export const CSV_COMMITS = [
  { sha: "3f9c2a1", subject: "Add the CSV writer" },
  { sha: "b71e04d", subject: "Export the report list as CSV" },
  { sha: "9a40c57", subject: "Test the CSV export" },
];

/** The folder home reads on the CL boards, before what it says of the cloud. */
export const cloudFolder = beforeCoordinator.folder ?? {
  branch: "main",
  uncommitted: 0,
  files: [],
  earlier: 0,
  last: null,
};

/** The CSV session when it is done, on the boards CL-done and CL-review. */
export const csvDone: BridgeData = {
  ...beforeCoordinator,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      pushed: {
        ...pushedAt(clockAt(9, 31), 3, { added: 184, removed: 12 }),
        ...{ sha: "9a40c57", subject: "Test the CSV export" },
      },
      pull: {
        ...cloudPull(482),
        said: { what: "done", text: "The report list has a CSV export, with tests.", at: clockAt(9, 33) },
      },
      readAt: clockAt(9, 34),
    }),
    linterDone,
  ],
  cloudWork: { "cloud-csv": { files: CSV_FILES, commits: CSV_COMMITS } },
};

/** The worktree the CSV session was brought home to at 09:40 (board CL-home), and the session that goes on there. */
const CSV_HOME = "/Users/me/Library/Application Support/MoonVane/worktrees/shop-web-1a2b3c4d/claude-csv-export";
export const csvHome: BridgeData = {
  ...csvDone,
  cloud: (csvDone.cloud ?? []).map((row) =>
    row.id === "cloud-csv" ? { ...row, home: { cwd: CSV_HOME, at: clockAt(9, 40) } } : row,
  ),
  sessions: [
    {
      ...{ id: "2", title: "CSV export for reports", cwd: CSV_HOME, state: "running", startedAt: clockAt(9, 40) },
      worktreeOf: { checkout: "/Users/me/code/shop-web", folder: "/Users/me/code/shop-web" },
      branch: { name: "claude/csv-export", pushed: true },
    },
    ...(csvDone.sessions ?? []),
  ],
  said: { ...csvDone.said, "2": csvDone.said?.["1"] ?? [] },
};

/** What two more commits change in those files. */
const SINCE_LINES: Record<string, { added?: number; removed?: number }> = {
  ...{ "csv.ts": { added: 60 }, "csv.test.ts": { added: 80 }, "list.tsx": { removed: 10 } },
};

/** A turn of the session there, after it was brought home. */
const [HOME_HELLO] = csvHome.said?.["2"] ?? [];
const DATES: UIMessage[] = [
  {
    ...{ id: "u1", role: "user" as const },
    parts: [{ type: "text", content: "Use the same date format as the PDF export." }],
    metadata: { mvTurn: { startedAt: clockAt(9, 55), endedAt: clockAt(9, 58), end: "done" } },
  },
  {
    ...{ id: "a1", role: "assistant" as const },
    parts: [
      {
        type: "text",
        content:
          "The CSV export writes its dates as the PDF export does.\n\nBoth now go through `formatDate`, so they can’t drift apart again. The tests pass.",
      },
    ],
  },
];

/** The same half an hour later, when the cloud session pushed twice more (boards CL-since and CL-since-open). */
export const csvPushedSince: BridgeData = {
  ...csvHome,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      pushed: {
        ...pushedAt(clockAt(10, 4), 5, { added: 231, removed: 19 }),
        ...{ sha: "e27d810", subject: "Quote the header row too" },
      },
      pull: {
        ...cloudPull(482),
        said: {
          what: "done",
          text: "The CSV export quotes its header row, and a test covers it.",
          at: clockAt(10, 5),
        },
      },
      home: { cwd: CSV_HOME, at: clockAt(9, 40), left: "9a40c57" },
      ...{ readAt: clockAt(10, 9), lacks: ["Escape line breaks in names", "Quote the header row too"] },
    }),
  ],
  cloudWork: {
    "cloud-csv": {
      files: CSV_FILES.map((f) => ({ ...f, ...SINCE_LINES[f.path] })),
      commits: [
        ...CSV_COMMITS,
        { sha: "c51f0aa", subject: "Escape line breaks in names" },
        { sha: "e27d810", subject: "Quote the header row too" },
      ],
    },
  },
  said: {
    ...csvHome.said,
    "2": [{ ...(HOME_HELLO as object), threadId: "2", messages: DATES }],
  },
};

/** What main has the session there told first (`homeBrief` in `src/main/cloud/cloud-home.ts`). */
export const CSV_BRIEF = `This worktree is on the branch claude/csv-export, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.

${taskPart("Add a CSV export to the report list. Follow the PDF export and add tests.")}

It pushed:

${CSV_COMMITS.map((c) => `- ${c.sha} ${c.subject}`).join("\n")}

Its draft pull request 482: https://github.com/acme/shop-web/pull/482

It said it was done:

The report list has a CSV export, with tests.

Read what the branch changed since main, and tell me in a few lines where the work stands. Change nothing yet.`;

/** The CSV session on Azure DevOps when its newest commit says that it is done, on board CL-azure-done. */
export const csvOnAzure: BridgeData = {
  ...csvDone,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      repository: "dev.azure.com/contoso/shop/shop-web",
      pushed: {
        ...pushedAt(clockAt(9, 31), 3, { added: 184, removed: 12 }),
        ...{ sha: "9a40c57", subject: "The report list has a CSV export, with tests." },
        said: { what: "done", text: "The report list has a CSV export, with tests." },
      },
      readAt: clockAt(9, 34),
    }),
  ],
  cloudWork: {
    "cloud-csv": {
      files: CSV_FILES,
      commits: [
        ...CSV_COMMITS.slice(0, 2),
        { sha: "9a40c57", subject: "The report list has a CSV export, with tests." },
      ],
    },
  },
};

/** What Claude drafts for its pull request, on board CL-azure-open. */
export const csvOpensPull: BridgeData = {
  ...csvOnAzure,
  cloudPull: {
    title: "Export the report list as CSV",
    description:
      "The report list can be exported as CSV, the way it is exported as PDF today.\n\n- A CSV button beside the PDF one, with the same filters\n- Commas and quotes in names are escaped\n- Tests for the writer and the button",
  },
};

/** The same once Claude opened the pull request it was asked for, on board CL-azure-pull. */
export const csvPullOnAzure: BridgeData = {
  ...csvOnAzure,
  cloud: (csvOnAzure.cloud ?? []).map((s) => ({
    ...s,
    pull: {
      ...{ number: 482, draft: true, said: null },
      url: "https://dev.azure.com/contoso/shop/_git/shop-web/pullrequest/482",
    },
  })),
};

/** The sidebar's cloud rows in each of their states (board CL-rows). */
export const cloudRows: BridgeData = {
  ...beforeCoordinator,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2)),
    cloudRow("flaky-checkout", "Flaky checkout test", clockAt(8, 20), {
      pushed: pushedAt(clockAt(8, 50), 3),
      pull: { ...cloudPull(480), said: { what: "asks", text: "Retry the payment step?", at: clockAt(8, 57) } },
    }),
    cloudRow("error-texts", "Translate the error texts", clockAt(8, 30), { pushed: pushedAt(clockAt(8, 51), 2) }),
    cloudRow("search-index", "Rebuild the search index", clockAt(6, 10), { pushed: pushedAt(clockAt(6, 40), 5) }),
    linterDone,
  ],
};

/** The CSV session once Claude pushed two commits and opened its pull request (board CL-open). */
export const csvOpen: BridgeData = {
  ...beforeCoordinator,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      ...{ pushed: csvPushed, pull: cloudPull(482), readAt: clockAt(9, 16) },
    }),
    linterDone,
  ],
  cloudWork: { "cloud-csv": { files: CSV_FILES.slice(0, 3), commits: CSV_COMMITS.slice(0, 2) } },
};

/** The same after its folder was moved (board CL-moved). */
export const csvMoved: BridgeData = {
  ...beforeCoordinator,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      ...{ pushed: csvPushed, pull: cloudPull(482), readAt: clockAt(9, 16) },
      ...{ failed: "/Users/me/code/shop-web isn't there", gone: true },
    }),
  ],
};

const saidDone = (number: number, text: string, at: number) => ({
  ...{ ...cloudPull(number), said: { what: "done" as const, text, at } },
});

/** Two done, one of them brought home, one merged and one closed (board CL-ended). */
export const cloudEndedRows: BridgeData = {
  ...beforeCoordinator,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      pushed: { ...pushedAt(clockAt(9, 31), 3, { added: 184, removed: 12 }), sha: "9a40c57" },
      pull: saidDone(482, "The report list has a CSV export, with tests.", clockAt(9, 33)),
    }),
    cloudRow("errors", "Translate the error texts", clockAt(8, 40), {
      // Your push from the worktree it was brought home to leaves it done.
      pushed: { ...pushedAt(clockAt(10, 5), 2, { added: 96, removed: 31 }), ownAt: clockAt(9, 20) },
      pull: saidDone(481, "All error texts are in Swedish too.", clockAt(9, 22)),
      home: { cwd: "/Users/me/code/shop-web-errors", at: clockAt(9, 40) },
    }),
    {
      ...linterDone,
      pull: {
        ...saidDone(479, "ESLint 10 is in, and lint passes.", clockAt(7, 52)),
        ...{ draft: false, ended: { how: "merged", at: clockAt(9, 58), into: "main" } },
      },
      readAt: clockAt(10, 10),
    },
    cloudRow("total", "Round the total once", clockAt(6, 50), {
      pushed: pushedAt(clockAt(7, 10), 1, { added: 9, removed: 4 }),
      pull: {
        ...saidDone(476, "The total is rounded once.", clockAt(7, 12)),
        ended: { how: "closed", at: clockAt(9, 12), into: "main" },
      },
    }),
  ],
  cloudWork: {
    "cloud-eslint-10": {
      files: [
        { path: "eslint.config.js", added: 121, removed: 0 },
        { path: "package.json", added: 6, removed: 8 },
        { path: "src/lint.ts", added: 85, removed: 12 },
      ],
      commits: [
        { sha: "1c2d3e4", subject: "Move to flat config" },
        { sha: "5f6a7b8", subject: "Update the plugins" },
        { sha: "9c0d1e2", subject: "Fix what the new rules find" },
        { sha: "3f9c2a1", subject: "Run lint in CI" },
      ],
    },
  },
};

/** What Bring home asks while Claude may still be at work (board CL-home-working). */
export const homeWorking: BridgeData = { ...csvOpen, cloudHome: { said: null, apart: null } };

/** And while it asks you something (board CL-home-asks). */
export const homeAnswers: BridgeData = {
  ...cloudAsks,
  cloud: (cloudAsks.cloud ?? []).map((row) => ({ ...row, readAt: clockAt(9, 20) })),
  ...(csvOpen.cloudWork && { cloudWork: csvOpen.cloudWork }),
  cloudHome: { said: "asks", apart: null },
};

/** And once the worktree it was brought home to and GitHub both have new commits (board CL-home-apart). */
export const homeApart: BridgeData = {
  ...csvDone,
  cloud: (csvDone.cloud ?? [])
    .filter((row) => row.id === "cloud-csv")
    .map((row) => ({ ...row, home: { cwd: CSV_HOME, at: clockAt(9, 40) } })),
  cloudHome: { said: "done", apart: { mine: 1, theirs: 2 } },
};
