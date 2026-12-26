import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/smoke/**/*.smoke.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    // One app at a time: the launch times one file measures would count the other's work.
    fileParallelism: false,
    // Playwright throws this outside any call when a drawing is ended while its frame still starts or goes elsewhere.
    onUnhandledError: ({ message, stack }) =>
      !(message === "Frame has been detached." && stack?.includes("_eventBelongsToStaleFrame")),
  },
});
