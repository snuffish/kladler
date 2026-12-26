import { expect, it } from "vitest";
import { taskIn, taskPart } from "../../src/shared/home-task.js";

it("finds your task in what a session brought home was told, and the rest without it", () => {
  const told = `I brought it home.\n\n${taskPart("Add a CSV export.\n\nFollow the PDF export.\n")}\n\nIt pushed:\n\n- 3f9c2a1`;
  expect(taskIn(told)).toEqual({
    task: "Add a CSV export.\n\nFollow the PDF export.",
    rest: "I brought it home.\n\nIt pushed:\n\n- 3f9c2a1",
  });
  expect(taskIn("Its task was:\n\nAdd a CSV export.")).toBeNull();
});
