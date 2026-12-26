// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CodeLooks, codeLookCss } from "../../../src/renderer/review/code-look.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { type CodeLook, codeLookOf, DEFAULT_SETTINGS } from "../../../src/shared/settings.js";

afterEach(cleanup);

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path },
  hunks: [
    {
      ...{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, section: "" },
      lines: [
        { kind: "context", text: "\tone", old: 1, new: 1 },
        { kind: "add", text: "\t\ttwo", new: 2 },
      ],
    },
  ],
});
const files = [file("a.txt"), file("b.txt")];
const refused = () => Promise.reject(new Error("This isn't part of this test"));

// One function each, as the window has them: another one reads the diff anew.
const reads = { diff: () => Promise.resolve(files), lines: () => Promise.resolve([]), send: () => undefined };

const review = (look: Partial<CodeLook>) => (
  <CodeLooks value={{ ...codeLookOf(DEFAULT_SETTINGS), ...look }}>
    <ReviewView
      newer={() => Promise.resolve(0)}
      onChat={() => undefined}
      {...reads}
      {...{ revert: refused, open: refused, reviewed: refused }}
      sessionId="look"
      link="look-link"
    />
  </CodeLooks>
);
const article = (path: string) => screen.findByRole("article", { name: path });
const pressed = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

describe("how code shows in a review", () => {
  it("opens as Settings says, and what you switch in the review holds there", async () => {
    const { rerender } = render(review({ diffLayout: "split" }));
    await article("a.txt");
    expect(pressed("Split")).toBe("true");
    // Settings goes on deciding until a switch in the review does.
    rerender(review({ diffLayout: "unified" }));
    expect(pressed("Unified")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    rerender(review({ diffLayout: "unified" }));
    expect(pressed("Split")).toBe("true");
  });

  it("wraps long lines or not as Settings says, but a file whose Wrap you pressed", async () => {
    const { rerender } = render(review({ wrapLines: false }));
    const [a, b] = [await article("a.txt"), await article("b.txt")];
    expect([a.dataset.wrap, b.dataset.wrap]).toEqual([undefined, undefined]);
    fireEvent.click(within(a).getByRole("button", { name: /^Wrap/ }));
    expect([a.dataset.wrap, b.dataset.wrap]).toEqual(["true", undefined]);
    rerender(review({ wrapLines: true }));
    expect([a.dataset.wrap, b.dataset.wrap]).toEqual(["true", "true"]);
    fireEvent.click(within(a).getByRole("button", { name: /^Wrap/ }));
    expect([a.dataset.wrap, b.dataset.wrap]).toEqual([undefined, "true"]);
  });

  it("reckons guides and wrapped lines by the tab width", async () => {
    render(review({ tabWidth: 2 }));
    const a = await article("a.txt");
    const rows = () => [...a.querySelectorAll<HTMLElement>(".kd-review-row")];
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows().map((r) => r.style.getPropertyValue("--guides"))).toEqual(["2ch", "4ch"]);
    expect(rows().map((r) => r.style.getPropertyValue("--hang"))).toEqual(["6ch", "8ch"]);
  });

  it("gives larger code taller rows, and today's look at the defaults", () => {
    const look = codeLookOf(DEFAULT_SETTINGS);
    expect(codeLookCss(look)).toEqual({ "--code-size": "13px", "--diff-row": "20px", "--tab-width": "8" });
    expect(codeLookCss({ ...look, codeSize: 16, tabWidth: 4 })).toEqual({
      ...{ "--code-size": "16px", "--diff-row": "24px", "--tab-width": "4" },
    });
  });
});
