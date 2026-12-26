// The native right-click menu for text, links and images (decision 0029), as plain data. Main turns it into an
// Electron menu; keeping Electron out of here lets tests import it.

import { isDrawing, isExample } from "../app/shell.js";

/** The part of Electron's `ContextMenuParams` the menu reads. */
export type ContextParams = {
  isEditable: boolean;
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean };
  selectionText: string;
  misspelledWord: string;
  dictionarySuggestions: string[];
  linkURL: string;
  mediaType: string;
  hasImageContents: boolean;
  /** The address of the frame that was clicked. */
  frameURL: string;
};

export type MenuAction =
  | { action: "replace-word"; word: string }
  | { action: "add-to-dictionary" }
  | { action: "cut" | "copy" | "paste" | "select-all" | "open-link" | "copy-link" | "copy-image" };

export type MenuEntry = ({ label: string; enabled: boolean } & MenuAction) | { separator: true };

const entry = (label: string, a: MenuAction, enabled = true): MenuEntry => ({ label, enabled, ...a });

/** What the menu shows for a right-click, in order; empty when there is nothing to offer, so no menu opens. */
export function contextMenuFor(p: ContextParams): MenuEntry[] {
  const groups: MenuEntry[][] = [];
  // Nothing in a drawing with code goes on the clipboard or opens: its words and addresses are the page's to change.
  const sealed = isDrawing(p.frameURL);
  const cut = entry("Cut", { action: "cut" }, p.editFlags.canCut);
  const copy = entry("Copy", { action: "copy" }, p.editFlags.canCopy);
  if (p.isEditable && p.misspelledWord) {
    groups.push([
      ...p.dictionarySuggestions.map((word) => entry(word, { action: "replace-word", word })),
      // The dictionary is the user's own, which nothing in an example changes.
      ...(isExample(p.frameURL) ? [] : [entry("Add to dictionary", { action: "add-to-dictionary" })]),
    ]);
  }
  if (p.isEditable) {
    groups.push([
      ...(sealed ? [] : [cut, copy]),
      entry("Paste", { action: "paste" }, p.editFlags.canPaste),
      entry("Select all", { action: "select-all" }, p.editFlags.canSelectAll),
    ]);
  } else if (p.selectionText && p.editFlags.canCopy && !sealed) {
    groups.push([copy]);
  }
  if (p.linkURL && !sealed) {
    const copyLink = entry("Copy link", { action: "copy-link" });
    // The addresses in the Tour's example are made up.
    groups.push(isExample(p.frameURL) ? [copyLink] : [entry("Open link", { action: "open-link" }), copyLink]);
  }
  if (!sealed && p.mediaType === "image" && p.hasImageContents)
    groups.push([entry("Copy image", { action: "copy-image" })]);
  return groups.flatMap((g, i) => (i === 0 ? g : [{ separator: true } as const, ...g]));
}
