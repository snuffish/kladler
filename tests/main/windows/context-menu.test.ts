import { describe, expect, it } from "vitest";
import { type ContextParams, contextMenuFor, type MenuEntry } from "../../../src/main/windows/context-menu.js";

const NOTHING: ContextParams = {
  isEditable: false,
  editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false },
  selectionText: "",
  misspelledWord: "",
  dictionarySuggestions: [],
  linkURL: "",
  mediaType: "none",
  hasImageContents: false,
  frameURL: "app://kladler/",
};

const FIELD: ContextParams = {
  ...NOTHING,
  isEditable: true,
  editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
};

/** Each entry as `label` or `label (off)`, a separator as `-`. */
const shown = (entries: MenuEntry[]) =>
  entries.map((e) => ("separator" in e ? "-" : e.enabled ? e.label : `${e.label} (off)`));

describe("the native right-click menu", () => {
  it("offers nothing where there is nothing to act on, so no menu opens", () => {
    expect(contextMenuFor(NOTHING)).toEqual([]);
  });

  it("gives a text field Cut, Copy, Paste and Select all, with Cut and Copy off while nothing is selected", () => {
    expect(shown(contextMenuFor(FIELD))).toEqual(["Cut (off)", "Copy (off)", "Paste", "Select all"]);
  });

  it("turns Cut and Copy on for a selection in a text field", () => {
    const selected = {
      ...FIELD,
      selectionText: "abc",
      editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true },
    };
    expect(shown(contextMenuFor(selected))).toEqual(["Cut", "Copy", "Paste", "Select all"]);
  });

  it("offers only Copy for selected text that can't be edited", () => {
    const selected = { ...NOTHING, selectionText: "abc", editFlags: { ...NOTHING.editFlags, canCopy: true } };
    expect(contextMenuFor(selected)).toEqual([{ label: "Copy", enabled: true, action: "copy" }]);
  });

  it("puts spelling suggestions and Add to dictionary first, each suggestion replacing the word", () => {
    const entries = contextMenuFor({ ...FIELD, misspelledWord: "teh", dictionarySuggestions: ["the", "tea"] });
    expect(shown(entries)).toEqual([
      "the",
      "tea",
      "Add to dictionary",
      "-",
      "Cut (off)",
      "Copy (off)",
      "Paste",
      "Select all",
    ]);
    expect(entries[0]).toMatchObject({ action: "replace-word", word: "the" });
  });

  it("still offers Add to dictionary when the spellchecker has no suggestion", () => {
    expect(shown(contextMenuFor({ ...FIELD, misspelledWord: "kladler" })).slice(0, 2)).toEqual([
      "Add to dictionary",
      "-",
    ]);
  });

  it("offers Open link and Copy link on a link, after Copy for a selection inside it", () => {
    const link = { ...NOTHING, linkURL: "https://example.com/" };
    expect(contextMenuFor(link)).toEqual([
      { label: "Open link", enabled: true, action: "open-link" },
      { label: "Copy link", enabled: true, action: "copy-link" },
    ]);
    const selected = { ...link, selectionText: "docs", editFlags: { ...NOTHING.editFlags, canCopy: true } };
    expect(shown(contextMenuFor(selected))).toEqual(["Copy", "-", "Open link", "Copy link"]);
  });

  it("offers Copy image on an image, and not on other media or an image that failed to load", () => {
    expect(shown(contextMenuFor({ ...NOTHING, mediaType: "image", hasImageContents: true }))).toEqual(["Copy image"]);
    expect(contextMenuFor({ ...NOTHING, mediaType: "image", hasImageContents: false })).toEqual([]);
    expect(contextMenuFor({ ...NOTHING, mediaType: "video", hasImageContents: false })).toEqual([]);
  });

  it("offers nothing in a drawing with code that opens a link or puts what the page chose on the clipboard", () => {
    const frameURL = "drawing://d1/?page=x";
    const canCopy = { ...NOTHING.editFlags, canCopy: true };
    const words = { ...NOTHING, selectionText: "abc", editFlags: canCopy, frameURL };
    expect(contextMenuFor(words)).toEqual([]);
    expect(contextMenuFor({ ...words, linkURL: "https://example.com/?secret" })).toEqual([]);
    expect(contextMenuFor({ ...words, mediaType: "image", hasImageContents: true })).toEqual([]);
    expect(shown(contextMenuFor({ ...FIELD, frameURL }))).toEqual(["Paste", "Select all"]);
  });

  it("offers nothing in the Tour's example that reaches past it: no link to open, no word for the dictionary", () => {
    const frameURL = "example://x-1/";
    const link = { ...NOTHING, linkURL: "https://example.com/", frameURL };
    expect(shown(contextMenuFor(link))).toEqual(["Copy link"]);
    const word = { ...NOTHING, isEditable: true, misspelledWord: "teh", dictionarySuggestions: ["the"], frameURL };
    expect(shown(contextMenuFor(word))).toEqual([
      "the",
      "-",
      "Cut (off)",
      "Copy (off)",
      "Paste (off)",
      "Select all (off)",
    ]);
  });

  it("splits only non-empty groups with a separator, an image link getting both", () => {
    const both = { ...NOTHING, linkURL: "https://example.com/", mediaType: "image", hasImageContents: true };
    expect(shown(contextMenuFor(both))).toEqual(["Open link", "Copy link", "-", "Copy image"]);
  });
});
