// What home's message box says of a new worktree, under its buttons (decision 1601).

import type { Named, SessionFolder, WorktreeOffer } from "../../main/sessions/session-folder.js";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import { folderName } from "../window/sessions.js";
import type { Where } from "./WhereMenu.js";

/** A session in a turn or waiting for the user, by the name its row has. */
export type Busy = { id: string; name: string };

/** What isn't committed in the folder. */
type Changes = Pick<SessionFolder, "uncommitted" | "files">;

/** What the message box says under its buttons of a new worktree; null when nothing. */
export function WorktreeNote(props: {
  folder: string;
  offer: WorktreeOffer;
  where: Where;
  /** New worktree is picked, or the project always starts in one. */
  wanted: boolean;
  changes: Changes;
  busy: readonly Busy[];
  mac: boolean;
  onPick: () => void;
}) {
  const { offer, where, wanted, changes, busy } = props;
  const name = folderName(props.folder);
  if (wanted && "cant" in offer)
    return (
      <p className="kd-home-note" data-warns="">
        No new worktree here: {offer.cant.replace(/\.$/, "")}. The session works in {name} itself.
      </p>
    );
  if ("cant" in offer) return null;
  if (where === "worktree") return <PickedNote left={leftBehind(changes, offer.misses)} {...offer} />;
  const beside = where === "folder" ? busy.filter((s) => offer.beside.includes(s.id)) : [];
  return beside.length > 0 ? <Suggestion {...{ name, beside }} mac={props.mac} onPick={props.onPick} /> : null;
}

/**
 * With New worktree picked (board WT-on): its branch, what Archive does, which files git ignores come along, and what of
 * the folder it won't have, with how to bring the rest.
 */
function PickedNote({ left, brings, misses }: { left: readonly string[]; brings: Named; misses: Named }) {
  const named = misses.names.find((path) => path !== "node_modules");
  return (
    <div className="kd-home-note">
      <p>On a new branch named after your message. Archive removes the folder and keeps the branch.</p>
      {brings.names.length > 0 && <p>Copied to it, as .worktreeinclude asks: {listed(wordsOf(brings))}.</p>}
      {left.length > 0 && <p data-warns="">Not in the worktree: {listed(left)}.</p>}
      {named && (
        <p>To bring {named} along, name it in the repository’s .worktreeinclude. MoonVane installs nothing there.</p>
      )}
    </div>
  );
}

/** While others work in the folder (board WT-suggests). It never picks New worktree by itself. */
function Suggestion(props: { name: string; beside: readonly Busy[]; mac: boolean; onPick: () => void }) {
  const { name, beside, mac, onPick } = props;
  const who = beside.length === 1 ? `${beside[0]?.name} is` : `${beside[0]?.name} and ${beside.length - 1} more are`;
  return (
    <div className="kd-home-note" data-suggests="">
      <p data-warns="">
        {`${who} working in ${name} now. A new worktree keeps ${beside.length === 1 ? "the two" : "them"} apart.`}
      </p>
      <Button variant="secondary" kbd={useKeys(mac)("home.worktree")} onClick={onPick}>
        New worktree
      </Button>
    </div>
  );
}

const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const wordsOf = ({ names, more }: Named) => (more > 0 ? [...names, `${more} more`] : names);

function leftBehind({ uncommitted, files }: Changes, misses: Named): string[] {
  const named = files.map(folderName);
  if (uncommitted > files.length) named.push(`${uncommitted - files.length} more`);
  return [
    ...(uncommitted > 0
      ? [`${uncommitted} ${uncommitted === 1 ? "file" : "files"} not committed (${listed(named)})`]
      : []),
    ...misses.names,
    ...(misses.more > 0 ? [`${misses.more} more that git ignores`] : []),
  ];
}
