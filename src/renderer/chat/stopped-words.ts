// Apart from the rest of a turn, which home paints without.

import type { TurnInfo } from "@moonvane/core/protocol";

/** What a turn that was stopped says of it: you did, or it went with MoonVane. */
export const stoppedWords = ({ cut }: Pick<TurnInfo, "cut">) =>
  cut === undefined ? "You stopped it" : cut === "quit" ? "Stopped by quit" : "Stopped with MoonVane";
