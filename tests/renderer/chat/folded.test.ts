import type { UIMessage } from "@tanstack/ai";
import { expect, it } from "vitest";
import { foldedTurn } from "../../../src/renderer/chat/folded.js";
import { taskPart } from "../../../src/shared/home-task.js";

it("opens the folded turn of a session brought home with your task, not with what else it was told", () => {
  const content = `This worktree is on the branch claude/csv-export.\n\n${taskPart("Add a CSV export.")}\n\nIt pushed nothing.`;
  const user: UIMessage = { id: "u", role: "user", parts: [{ type: "text", content }] };
  expect(foldedTurn({ user, rest: [], info: null }, undefined, 0).words).toBe("Add a CSV export.");
});
