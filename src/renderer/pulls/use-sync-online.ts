import { useEffect } from "react";

/** Syncs as soon as the network is back after a sync without one; the next one on the timer is minutes away. */
export function useSyncOnline(state: { state: string; offline?: boolean }, syncNow: () => void): void {
  const offline = state.offline === true;
  useEffect(() => {
    if (!offline) return;
    window.addEventListener("online", syncNow);
    return () => window.removeEventListener("online", syncNow);
  }, [offline, syncNow]);
}
