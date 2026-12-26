// Whose each file of a session's review is, where other sessions work in its folder too (SS7, board RN-shared).

import type { SessionDiff } from "../../shared/ipc.js";

/** `session` also where another edited the file too; `unknown` where nobody's edit is known, as after a command. */
type Whose = "session" | "unknown" | "others";

export function whoseOf({ editors }: SessionDiff): Whose {
  if (!editors || editors.self) return "session";
  return editors.others.length > 0 ? "others" : "unknown";
}

const TITLES: [Whose, string][] = [
  ["session", "This session"],
  ["unknown", "Not known whose"],
  ["others", "Others in this folder"],
];

export type Group = { whose: Whose; title: string; files: SessionDiff[] };

/** The files by whose they are; null where the session has its folder alone, or another review's files. */
export function groupsOf(files: SessionDiff[]): Group[] | null {
  if (!files.some((f) => f.editors)) return null;
  return TITLES.flatMap(([whose, title]) => {
    const held = files.filter((f) => whoseOf(f) === whose);
    return held.length === 0 ? [] : [{ whose, title: `${title}, ${held.length}`, files: held }];
  });
}
