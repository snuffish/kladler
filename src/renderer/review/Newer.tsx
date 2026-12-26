// What a session's review says once the files have changed since it read them (SS2, board RN-newer): it stands still
// while you read, and R loads the newest.

import type { FileDiff } from "@moonvane/core";
import { useEffect, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { useSingleKey } from "../answer-key.js";
import { clock } from "../clock.js";
import { errorText } from "../error-text.js";

/** How long after one look at the files the next one starts. */
const NEWER_MS = 5_000;

/** A read of the diff, and when it was. */
type Read = { state: "ready"; files: FileDiff[]; at: number };
/** How many files have changed since the read at `at`, or why that isn't known. */
type Since = { at: number; files: number } | { error: string };

/**
 * Looks again and again at how many files have changed since `loaded`; null while it isn't shown. A read with
 * nothing in it calls `onEmpty` instead of asking: nobody was reading it.
 */
export function useNewer(
  shown: boolean,
  loaded: Read | { state: "loading" | "error" },
  count: () => Promise<number>,
  onEmpty: () => void,
): Since | null {
  const read = shown && loaded.state === "ready" ? loaded : null;
  const [seen, setSeen] = useState<{ read: Read; since: Since } | null>(null);
  useEffect(() => {
    if (!read) return;
    let timer: ReturnType<typeof setTimeout>;
    let current = true;
    const look = () =>
      count().then(
        (files) => {
          if (!current) return;
          if (files > 0 && read.files.length === 0) return onEmpty();
          setSeen({ read, since: { at: read.at, files } });
          timer = setTimeout(look, NEWER_MS);
        },
        // Git can fail on a file that goes away just then, so it looks again.
        (err: unknown) => {
          if (!current) return;
          setSeen({ read, since: { error: errorText(err) } });
          timer = setTimeout(look, NEWER_MS);
        },
      );
    timer = setTimeout(look, NEWER_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [read, count, onEmpty]);
  return seen && seen.read === read ? seen.since : null;
}

/** `writing`: a comment under way keeps the diff it is on. */
export function Newer({ since, writing, onShow }: { since: Since | null; writing: boolean; onShow: () => void }) {
  const isNewer = since !== null && "files" in since && since.files > 0;
  useSingleKey(isNewer && !writing, "r", onShow);
  if (since && "error" in since)
    return (
      <p className="kd-review-error" role="alert">
        Couldn't look for newer changes: {since.error}
      </p>
    );
  if (!since || !isNewer) return null;
  const one = since.files === 1;
  return (
    <div className="kd-review-newer" role="status">
      <p>
        <strong>{one ? "1 file has" : `${since.files} files have`} changed since you opened this.</strong> You see{" "}
        {one ? "it as it was" : "them as they were"} at {clock(since.at, Date.now()).time}.
      </p>
      <Button variant="primary" kbd="R" disabled={writing} onClick={onShow}>
        Show the newest
      </Button>
      {writing && <p className="kd-review-newer-why">Add or drop your comment first.</p>}
    </div>
  );
}
