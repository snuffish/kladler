import { createContext, useContext, useEffect, useState } from "react";
import type { MoonVaneBridge } from "../../shared/ipc.js";

/** What a surface asks of the app that draws it. */
export type SurfaceHost = Pick<MoonVaneBridge, "saveTemplate" | "onDrawingEnded"> & {
  settings: Pick<MoonVaneBridge["settings"], "onChange" | "set">;
};

export const SurfaceHostContext = createContext<SurfaceHost | null>(null);

/** Throws without a host: a drawing that never hears it was ended would look as if it still ran. */
export function useSurfaceHost(): SurfaceHost {
  const host = useContext(SurfaceHostContext);
  if (!host) throw new Error("This surface needs the app, and no SurfaceHostContext is above it.");
  return host;
}

/** Whether the user has drawings with code on, now and as they change it; null until the app has said. */
export function useCodeDrawings(): boolean | null {
  const { settings } = useSurfaceHost();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => settings.onChange((now) => setOn(now.codeDrawings)), [settings]);
  return on;
}
