// Writing in an item's discussion (plan DO11, decision 0059): the box, and the sheet that shows all that is sent. Only
// the sheet's Send sends it.

import type { ItemComment, Link, Mention, Sent, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { Spark } from "../../../ui/components/Spark.js";
import { errorText } from "../../error-text.js";
import { isMac, modKey, typing } from "../../keys.js";
import { SendFrame, sendKey } from "../../parts/SendFrame.js";
import { useGone } from "../../use-gone.js";
import { isOurs } from "../ours.js";
import { Claude } from "../with-claude.js";
import { Linked, type LinkSearch, UnreadLinks, useLinkSearch, useLinks } from "./Links.js";
import { MentionField, Named, namedIn, type People, UnreadTeam, usePeople } from "./Mention.js";
import "./reply.css";

/** Claude's part in a draft: what it goes by, or why nothing waits for you, and the last comment it knew. */
type ByClaude =
  | { state: "writing" }
  | { state: "failed"; error: string }
  | { state: "nothing"; after: number; why: string }
  | { state: "drafted"; after: number; from: string | null };

/** What you are writing to an item. `id` stays while the same comment is tried again, so that it is sent once. */
export type Draft = { id: string; text: string; claude?: ByClaude };

/** Whether Claude wrote it, and there is something left of it. */
export const isDrafted = (draft: Draft | undefined): boolean =>
  draft?.claude?.state === "drafted" && draft.text.trim() !== "";

/** Whether Claude already said nothing waits for you on the latest comment shown. */
const isNothingNow = (claude: ByClaude | undefined, comments: readonly ItemComment[]): boolean =>
  claude?.state === "nothing" && !comments.some((c) => c.id > claude.after);

/** Your draft to the item that shows, which the window keeps while another view shows. */
export type Drafting = {
  draft: Draft | undefined;
  onDraft: (change: (was: Draft | undefined) => Draft | undefined) => void;
  /** Why a comment wasn't sent, or may not have been, when its sheet was gone by then. */
  onLate: (why: string) => void;
};

/** The page's keys for the reply: R or E to write, D for Claude's draft, and ⌘↵ to post what shows. */
function useKeys(root: RefObject<HTMLElement | null>, keys: Record<"r" | "e" | "d" | "post", (() => void) | null>) {
  // On the window: the focus is in the page around it. Before the paint, so a key works as soon as its button shows.
  useLayoutEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const { target } = e;
      const here = target === document.body || (target instanceof Node && root.current?.contains(target));
      // The field and the sheet have ⌘↵ for themselves.
      const post = sendKey(e) && here && !typing(target);
      const act = post ? keys.post : Object.hasOwn(keys, e.key) && isOurs(e, root.current) && keys[e.key as "r"];
      if (!act || e.repeat || e.defaultPrevented) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

/** Claude's draft before you edit it, what it goes by, or a quiet note when nothing waits for you. */
function ClaudeSays({
  claude,
  comments,
  onDraftAnyway,
}: {
  claude: ByClaude;
  comments: readonly ItemComment[];
  onDraftAnyway: (() => void) | null;
}) {
  if (claude.state === "failed")
    return (
      <p className="kd-write-by" data-failed role="alert">
        Claude couldn't draft a reply: {claude.error}
      </p>
    );
  if (claude.state === "nothing") {
    const old = comments.some((c) => c.id > claude.after);
    return (
      <div className="kd-write-nothing" role="status">
        <p className="kd-write-nothing-text">
          <Spark size={12} spinner="none" />
          <span>
            <strong>Nothing waits for you.</strong> {claude.why}
            {old ? " Checked before the last comment." : ""}
          </span>
        </p>
        {onDraftAnyway && (
          <Button variant="quiet" onClick={onDraftAnyway}>
            Draft anyway
          </Button>
        )}
      </div>
    );
  }
  // Claude read the item, which can be newer than the discussion that shows.
  const old = claude.state === "drafted" && comments.some((c) => c.id > claude.after);
  return (
    <p className="kd-write-by" role="status">
      <Spark size={12} spinner={claude.state === "writing" ? "working" : "none"} />
      {claude.state === "writing"
        ? "Claude is drafting a reply…"
        : `Claude's draft${claude.from ? `, from ${claude.from}` : ""}${old ? ", written before the last comment" : ""}. Only you see it.`}
    </p>
  );
}

/** Has Claude draft a reply, which waits where you write, also while another view shows. */
function draftWithClaude(items: ItemsBridge, item: WorkItemDetails, onDraft: Drafting["onDraft"], anyway = false) {
  const id = crypto.randomUUID();
  // What you write meanwhile is yours: only a draft that still waits for Claude takes what comes.
  const come = (next: Omit<Draft, "id">) =>
    onDraft((was) => (was?.id === id && was.claude?.state === "writing" ? { id, ...next } : was));
  onDraft(() => ({ id, text: "", claude: { state: "writing" } }));
  items.draft(item, anyway).then(
    (draft) =>
      draft.text === null
        ? come({ text: "", claude: { state: "nothing", after: draft.after, why: draft.why } })
        : come({ text: draft.text, claude: { state: "drafted", after: draft.after, from: draft.from } }),
    (err: unknown) => come({ text: "", claude: { state: "failed", error: errorText(err) } }),
  );
}

function claudeAsks(p: {
  off: boolean;
  empty: boolean;
  comments: readonly ItemComment[];
  draft: Draft | undefined;
  items: ItemsBridge;
  item: WorkItemDetails | null;
  onDraft: Drafting["onDraft"];
}): { askClaude: (() => void) | null; draftAnyway: (() => void) | null } {
  const { off, empty, comments, draft, items, item, onDraft } = p;
  if (off || !item || !empty || comments.length === 0 || draft?.claude?.state === "writing") {
    return { askClaude: null, draftAnyway: null };
  }
  if (isNothingNow(draft?.claude, comments)) {
    return { askClaude: null, draftAnyway: () => draftWithClaude(items, item, onDraft, true) };
  }
  return { askClaude: () => draftWithClaude(items, item, onDraft), draftAnyway: null };
}

type Shows = "empty" | "yours" | "draft" | "edited";

/** What there is to post, and whose it is. */
function standing(draft: Draft | undefined, editing: boolean): { written: string; empty: boolean; shows: Shows } {
  const written = draft?.text ?? "";
  const empty = written.trim() === "";
  if (isDrafted(draft)) return { written, empty, shows: editing ? "edited" : "draft" };
  return { written, empty, shows: empty ? "empty" : "yours" };
}

/** The sheet of the draft that was posted, and where the focus goes as it closes. */
function useSheet(field: RefObject<HTMLTextAreaElement | null>, onLeave: () => void) {
  const [asking, setAsking] = useState<Draft | null>(null);
  const closed = useRef<"sent" | "unsent" | null>(null);
  // Post may have opened the sheet, and is off once the comment is sent, so the focus can't go back to it.
  useEffect(() => {
    if (asking || !closed.current) return;
    if (closed.current === "unsent") field.current?.focus();
    if (closed.current === "sent" || !field.current || document.activeElement !== field.current) onLeave();
    closed.current = null;
  });
  const onClose = (how: "sent" | "unsent") => {
    closed.current = how;
    setAsking(null);
  };
  return { asking, setAsking, onClose };
}

function Field(props: {
  id: number;
  field: RefObject<HTMLTextAreaElement | null>;
  written: string;
  placeholder: string;
  readOnly: boolean;
  people: People;
  links: LinkSearch;
  /** Null while there is nothing to post, or no way to. */
  post: (() => void) | null;
  onText: (text: string) => void;
  /** A draft of Claude's that comes, or goes as you empty it, never takes the field away from you. */
  onEditing: (editing: boolean) => void;
  onLeave: () => void;
}) {
  const { id, field, written, placeholder, readOnly, people, links, post, onText, onEditing, onLeave } = props;
  const onKeyDown = (e: KeyboardEvent) => {
    // Esc and ↵ belong to an input method's suggestions while they show.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") onLeave();
    else if (sendKey(e) && !e.repeat) post?.();
    else return;
    e.preventDefault();
  };
  return (
    <>
      <div className="kd-write-line">
        <MentionField
          ref={field}
          people={people}
          links={links}
          rows={1}
          aria-label={`Write to the team on #${id}`}
          placeholder={placeholder}
          value={written}
          disabled={readOnly}
          onFocus={() => onEditing(true)}
          onBlur={() => written.trim() === "" && onEditing(false)}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {!written && !readOnly && <Kbd keys="R" />}
      </div>
      <UnreadTeam text={written} people={people} />
      <UnreadLinks error={links.error} />
    </>
  );
}

/** The buttons under the field, or under Claude's draft. */
function Actions(props: {
  id: number;
  shows: Shows;
  /** Null while there is nothing to post, or no way to. */
  onPost: (() => void) | null;
  postShown: boolean;
  askClaude: (() => void) | null;
  draftKey: boolean;
  notNow: (() => void) | undefined;
  onEdit: () => void;
  onDone: () => void;
}) {
  const { id, shows, onPost, postShown, askClaude, draftKey, notNow, onEdit, onDone } = props;
  if (!postShown && !askClaude) return null;
  return (
    <div className="kd-write-actions">
      {askClaude && (
        <Button variant="secondary" {...(draftKey && { kbd: "D" })} onClick={askClaude}>
          <Spark size={12} />
          Draft with Claude
        </Button>
      )}
      {postShown && (
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={!onPost} onClick={() => onPost?.()}>
          Post to #{id}
        </Button>
      )}
      {shows === "draft" && (
        <Button variant="secondary" kbd="E" onClick={onEdit}>
          Edit
        </Button>
      )}
      {shows === "edited" && (
        <Button variant="secondary" kbd="Esc" onClick={onDone}>
          Done editing
        </Button>
      )}
      {shows === "draft" && notNow && (
        <Button variant="quiet" kbd="X" onClick={notNow}>
          Not now
        </Button>
      )}
    </div>
  );
}

export function Reply(
  props: Drafting & {
    id: number;
    /** Null until it is read, which writing to it needs. */
    item: WorkItemDetails | null;
    /** The discussion as it shows over the field. */
    comments: readonly ItemComment[];
    items: ItemsBridge;
    /** The page whose keys it answers to. */
    root: RefObject<HTMLElement | null>;
    /** What the empty field asks for. */
    placeholder?: string;
    /** Post shows before there is something to post. */
    postShown?: boolean;
    /** D asks for Claude's draft; a page that has D for something else leaves it out. */
    draftKey?: boolean;
    /** Not now (X), beside Claude's draft. */
    notNow?: () => void;
    /** The discussion has changed, or what you may do here. */
    onChanged: () => void;
    /** Esc leaves the field. */
    onLeave: () => void;
  },
) {
  const { id, item, comments, draft, onDraft, onLate, items, root, onChanged, onLeave, notNow } = props;
  const {
    placeholder = "Write to the team, @ to name someone, # or ! to link",
    postShown = false,
    draftKey = false,
  } = props;
  const claude = useContext(Claude);
  const field = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState(false);
  const { asking, setAsking, onClose } = useSheet(field, onLeave);
  const { written, empty, shows } = standing(draft, editing);
  const people = usePeople(item, comments, written, items);
  const links = useLinkSearch(item, items);
  const off = !item || item.readOnly !== undefined;
  const post = draft && !empty && !off ? () => setAsking(draft) : null;
  const edit = () => {
    // The field shows first, so that it can take the focus.
    flushSync(() => setEditing(true));
    field.current?.focus();
  };
  const leave = () => {
    setEditing(false);
    onLeave();
  };
  const { askClaude, draftAnyway } = claudeAsks({
    off: off || claude?.readDiscussions === false,
    empty,
    comments,
    draft,
    items,
    item,
    onDraft,
  });
  // Claude's draft stands as text until you edit it.
  const reads = shows === "draft";
  useKeys(root, {
    r: item?.readOnly ? null : edit,
    e: reads ? edit : null,
    d: draftKey ? askClaude : null,
    post: reads ? post : null,
  });
  return (
    <div className="kd-write" data-claude={reads || shows === "edited" || undefined}>
      {draft?.claude && shows !== "yours" && (
        <ClaudeSays claude={draft.claude} comments={comments} onDraftAnyway={draftAnyway} />
      )}
      {reads ? (
        <p className="kd-write-text">{written}</p>
      ) : (
        <Field
          {...{ id, field, written, placeholder, people, links, post }}
          readOnly={item?.readOnly !== undefined}
          onEditing={setEditing}
          onLeave={leave}
          onText={(text) =>
            onDraft((was) => ({
              id: was?.id ?? crypto.randomUUID(),
              text,
              ...(isDrafted(was) && text.trim() !== "" && was?.claude && { claude: was.claude }),
            }))
          }
        />
      )}
      {shows === "edited" && <p className="kd-write-by">#{id} gets exactly this text, as you.</p>}
      <Actions
        {...{ id, shows, askClaude, draftKey, notNow }}
        onPost={post}
        postShown={postShown || !empty}
        onEdit={edit}
        onDone={leave}
      />
      {asking && item && (
        <SendSheet
          {...{ item, people, onDraft, onLate, onChanged }}
          items={items}
          draft={asking}
          onClose={(how) => {
            onClose(how);
            if (how === "sent") setEditing(false);
          }}
        />
      )}
    </div>
  );
}

type Answer = Exclude<Sent, { state: "sent" }> | { state: "failed"; error: string };

/** What the sheet says when the comment didn't just arrive. */
function saidOf(answer: Answer): string {
  switch (answer.state) {
    case "failed":
      return `This wasn't sent. ${answer.error}`;
    case "refused":
      return answer.mayNot
        ? `This wasn't sent. Azure DevOps doesn't let this sign-in change ${answer.mayNot === "any" ? "work items here" : "this item"}.`
        : `This wasn't sent. ${answer.error}`;
    case "arrived":
      return "This wasn't sent, because an earlier try of it had arrived after all. It is in the discussion now.";
    case "unsure":
      return `No answer came, so it may have arrived. ${answer.error}. Try again looks for it first, and sends it only when it isn't there.`;
  }
}

/** The text with whom it names and what it links marked, as it is sent. */
function Marked({ text, mentions, links }: { text: string; mentions: Mention[]; links: Link[] }) {
  const marks = [
    ...mentions.map(({ at, name }) => ({ at, end: at + 1 + name.length })),
    ...links.map(({ at, id }) => ({ at, end: at + 1 + String(id).length })),
  ].sort((a, b) => a.at - b.at);
  return (
    <p className="kd-send-text">
      {marks.map(({ at, end }, i) => (
        <span key={at}>
          {text.slice(marks[i - 1]?.end ?? 0, at)}
          <b>{text.slice(at, end)}</b>
        </span>
      ))}
      {text.slice(marks.at(-1)?.end ?? 0)}
    </p>
  );
}

/** Mounted while open (board item-send). It sends what it showed when it opened, also when the item is read meanwhile. */
function SendSheet(
  props: Omit<Drafting, "draft"> & {
    item: WorkItemDetails;
    people: People;
    draft: Draft;
    items: ItemsBridge;
    onChanged: () => void;
    onClose: (how: "sent" | "unsent") => void;
  },
) {
  const { item, draft, onDraft, onLate, items, onChanged, onClose } = props;
  const text = draft.text.trim();
  // Only the team can still come: anyone new on the item isn't whom you saw it name.
  const [people, setPeople] = useState(props.people);
  if (people.team === "reading" && props.people.team !== "reading") setPeople(props.people);
  const { mentions, reading: readingTeam } = namedIn(text, people);
  const { numbered, links, reading: readingLinks } = useLinks(item, text, mentions, items);
  const reading = readingTeam || readingLinks;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  // Nothing more can come of this sheet: Send goes, and Close is left.
  const over = answer?.state === "arrived" || (answer?.state === "refused" && answer.mayNot !== null);
  const gone = useGone();

  const answered = (next: Answer) => {
    if (gone.current) onLate(`Your comment on #${item.id}: ${saidOf(next)}`);
    setBusy(false);
    setAnswer(next);
  };
  const send = () => {
    if (busy || over || reading) return;
    setBusy(true);
    setAnswer(null);
    items.comment(item, { draft: draft.id, text, mentions, ...(links.length > 0 && { links }) }).then(
      (sent) => {
        // What waits is listed over the page.
        if (sent.state === "sent" || sent.state === "waits") {
          // What you have written since is a comment of its own.
          onDraft((was) => (was && was.text !== draft.text ? { id: crypto.randomUUID(), text: was.text } : undefined));
          onChanged();
          return onClose("sent");
        }
        if (sent.state === "arrived") onDraft((was) => was && { id: crypto.randomUUID(), text: was.text });
        if (sent.state !== "unsure") onChanged();
        answered(sent);
      },
      (err: unknown) => {
        // Main sends only to an item it has read with this sign-in, so Try again needs it read.
        onChanged();
        answered({ state: "failed", error: errorText(err) });
      },
    );
  };
  return (
    <SendFrame
      title={`Comment on #${item.id}`}
      {...{ busy, over }}
      note="This is everything that is sent, as you."
      send={busy ? "Sending…" : answer ? "Try again" : "Send"}
      disabled={reading}
      onSend={send}
      onClose={() => onClose("unsent")}
    >
      <dl className="kd-send-facts">
        <dt>Item</dt>
        <dd>
          #{item.id} {item.title}
        </dd>
        <dt>Comment</dt>
        <dd>
          <Marked {...{ text, mentions, links }} />
        </dd>
        <dt>Mentions</dt>
        <dd>
          <Named {...{ text, people }} />
        </dd>
        <Linked numbered={numbered} />
      </dl>
      {answer && (
        <p className="kd-sheet-note kd-sheet-error" role="alert">
          {saidOf(answer)}
        </p>
      )}
    </SendFrame>
  );
}
