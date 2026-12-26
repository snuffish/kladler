import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { type SurfaceHost, SurfaceHostContext } from "../../src/renderer/surface/host.js";
import type { SettingsSnapshot } from "../../src/shared/ipc.js";

/** The settings with drawings with code on or off, and a way to flip them. */
export const withCodeDrawings = (on: boolean, set: SurfaceHost["settings"]["set"] = async () => undefined) => ({
  onChange: (fn: Parameters<SurfaceHost["settings"]["onChange"]>[0]) => {
    fn({ codeDrawings: on } as SettingsSnapshot);
    return () => undefined;
  },
  set,
});

/** Renders `ui` in an app that answers what a surface asks of it; a call the test didn't give throws. */
export function renderInApp(ui: ReactNode, given: Partial<SurfaceHost> = {}) {
  const host: SurfaceHost = {
    saveTemplate: () => {
      throw new Error("The test gave no saveTemplate");
    },
    onDrawingEnded: () => {
      throw new Error("The test gave no onDrawingEnded");
    },
    settings: withCodeDrawings(true),
    ...given,
  };
  return render(ui, {
    wrapper: ({ children }) => <SurfaceHostContext value={host}>{children}</SurfaceHostContext>,
  });
}
