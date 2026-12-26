import { useKeys } from "../../renderer/bound-keys.js";
import { Kbd } from "./Kbd.js";

/** One shortcut hint in a `<KeysFooter>`: one or more key chips followed by what they do. */
export type KeyHint = readonly [keys: readonly string[], label: string];

/**
 * Shared shortcut bar at the foot of keyboard-driven views (DESIGN.md, "Keys footer"): context-aware hints that clip
 * whole when out of room, with `[?] all keys` right-aligned.
 */
export function KeysFooter({ hints, className }: { hints: readonly KeyHint[]; className?: string }) {
  return (
    <footer className={className ? `kd-keys-bar ${className}` : "kd-keys-bar"}>
      <div className="kd-keys-bar-hints">
        {hints.map(([keys, label]) => (
          <span key={label}>
            {keys.map((k) => (
              <Kbd key={k} keys={k} />
            ))}
            {label}
          </span>
        ))}
      </div>
      <span className="kd-keys-bar-all">
        <Kbd keys={useKeys()("window.shortcuts")} />
        all keys
      </span>
    </footer>
  );
}
