// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionPullTarget } from "../../../src/main/pulls/session-pull.js";
import { SessionOpenPullSheet } from "../../../src/renderer/review/SessionOpenPullSheet.js";
import type { MoonVaneBridge } from "../../../src/shared/ipc.js";

const TARGET: SessionPullTarget = {
  organization: "shop",
  project: "payments",
  repository: "billing",
  source: "fix/rounding",
  target: "main",
  title: "Fix rounding on refunds",
  description: "Handles half-up rounding.",
};

function stubBridge(openSessionPull: MoonVaneBridge["pulls"]["openSessionPull"]) {
  (window as unknown as { moonvane?: unknown }).moonvane = {
    pulls: { openSessionPull },
  };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { moonvane?: unknown }).moonvane;
});

describe("SessionOpenPullSheet", () => {
  it("shows pre-filled title, description and branches and sends nothing until Open pull request is pressed", async () => {
    const openSessionPull = vi.fn().mockResolvedValue({ organization: "shop", repositoryId: "r1", id: 108 });
    const onOpened = vi.fn();
    const onClose = vi.fn();
    stubBridge(openSessionPull);

    render(<SessionOpenPullSheet sessionId="s1" target={TARGET} onOpened={onOpened} onClose={onClose} />);

    const titleBox = screen.getByLabelText("Title") as HTMLInputElement;
    const descBox = screen.getByLabelText("Description") as HTMLTextAreaElement;
    expect(titleBox.value).toBe("Fix rounding on refunds");
    expect(descBox.value).toBe("Handles half-up rounding.");
    expect(screen.getByText(/fix\/rounding into main \(billing\)/)).toBeTruthy();
    expect(screen.getByText("Opens as a draft on Azure DevOps, as you.")).toBeTruthy();

    // Editing alone sends nothing.
    fireEvent.change(titleBox, { target: { value: "Fix refund rounding" } });
    expect(openSessionPull).not.toHaveBeenCalled();

    // Clicking Open pull request sends once and notifies onOpened.
    fireEvent.click(screen.getByRole("button", { name: /Open pull request/, hidden: true }));
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith(108));
    expect(openSessionPull).toHaveBeenCalledExactlyOnceWith("s1", {
      title: "Fix refund rounding",
      description: "Handles half-up rounding.",
    });
  });

  it("keeps edited text and shows the error when opening fails", async () => {
    const openSessionPull = vi.fn().mockRejectedValue(new Error("Sign-in refused"));
    const onOpened = vi.fn();
    stubBridge(openSessionPull);

    render(<SessionOpenPullSheet sessionId="s1" target={TARGET} onOpened={onOpened} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Kept title" } });
    fireEvent.click(screen.getByRole("button", { name: /Open pull request/, hidden: true }));

    await screen.findByText(/Sign-in refused/);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Kept title");
    expect(onOpened).not.toHaveBeenCalled();
  });
});
