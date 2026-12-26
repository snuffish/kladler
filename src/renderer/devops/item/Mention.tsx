// Naming someone in a comment on a work item: whom it can name, and the list that `@` opens (board item-mention), or
// `#` and `!` for what it can link (board item-link).

import {
  ambiguousMentionsIn,
  type ItemComment,
  type Linkable,
  type Mention,
  mentionsIn,
  type Person,
  type Teammate,
  type WorkItemDetails,
} from "@moonvane/azure-devops/protocol";
import {
  type TriggerDefinition,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu";
import { GitPullRequest } from "lucide-react";
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Found } from "../../../ui/components/Found.js";
import { errorText } from "../../error-text.js";
import { fuzzyMatch, ranked } from "../../fuzzy.js";
import { Avatar } from "../../parts/Avatar.js";
import { sendKey } from "../../parts/SendFrame.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import type { LinkSearch } from "./Links.js";
import "./mention.css";

type Team = Teammate[] | "reading" | { error: string };

/** Whom a comment can name. `team`: whether the team is read yet, or why it couldn't be. */
export type People = {
  all: Teammate[];
  team: "reading" | "read" | { error: string };
  /** People already on the item (assigned, creator, commenters), used to break ties only when none was explicitly picked. */
  ownIds?: ReadonlySet<string>;
  /** Explicit picks made from the `@` list, keyed by lowercase display name -> person id. */
  picked?: ReadonlyMap<string, string>;
  /** Records an explicit pick from the `@` list. */
  pick?: (person: Teammate) => void;
};

/** Who is on the item: who made it, who has it, and who wrote in its discussion. */
function onItem(item: WorkItemDetails, comments: readonly ItemComment[]): Teammate[] {
  const people = [item.assigned, item.createdBy, ...comments.map((c) => c.author)].flatMap((p) =>
    p?.id
      ? [{ id: p.id, name: p.name, ...(p.avatar && { avatar: p.avatar }), ...(p.email && { email: p.email }) }]
      : [],
  );
  return people.filter((p, i) => people.findIndex((q) => q.id === p.id) === i);
}

const sameName = (a: Person, b: Person) => a.name.toLowerCase() === b.name.toLowerCase();

const hasSameName = (person: Person, people: readonly Person[]) =>
  people.some((other) => other.id !== person.id && sameName(person, other));

/** Who is on the item, then the rest of the team, which is read once `text` has an `@`. */
export function usePeople(
  item: WorkItemDetails | null,
  comments: readonly ItemComment[],
  text: string,
  items: Pick<ItemsBridge, "people">,
): People {
  const [read, setRead] = useState<{ of: string; team: Team } | null>(null);
  const [picked, setPicked] = useState<{ of: string; byName: Map<string, string> }>({ of: "", byName: new Map() });
  const { organization, id } = item ?? {};
  const of = `${organization}/${id}`;
  const asks = text.includes("@");
  useEffect(() => {
    if (!asks || organization === undefined || id === undefined) return;
    let shown = true;
    const keep = (team: Team) => shown && setRead({ of: `${organization}/${id}`, team });
    items.people({ organization, id }).then(keep, (err: unknown) => keep({ error: errorText(err) }));
    return () => {
      shown = false;
    };
  }, [items, organization, id, asks]);
  const pick = useCallback(
    (person: Teammate) => {
      setPicked((was) => {
        const next = was.of === of ? new Map(was.byName) : new Map<string, string>();
        next.set(person.name.toLowerCase(), person.id);
        return { of, byName: next };
      });
    },
    [of],
  );
  const own = item ? onItem(item, comments) : [];
  const ownIds = useMemo(() => new Set(own.map((p) => p.id)), [own]);
  const activePicked = picked.of === of ? picked.byName : new Map<string, string>();
  const team = read?.of === of ? read.team : "reading";
  if (!Array.isArray(team)) return { all: own, team, ownIds, picked: activePicked, pick };
  const teamById = new Map(team.map((p) => [p.id, p]));
  const mergedOwn = own.map((o) => {
    const t = teamById.get(o.id);
    return t ? { ...o, ...(t.avatar && { avatar: t.avatar }), ...(t.email && { email: t.email }) } : o;
  });
  return {
    all: [...mergedOwn, ...team.filter((p) => !ownIds.has(p.id))],
    team: "read",
    ownIds,
    picked: activePicked,
    pick,
  };
}

/** Whom `text` names, and whether that can still change as the team is read. */
export const namedIn = (text: string, people: People): { mentions: Mention[]; reading: boolean } => ({
  mentions: mentionsIn(text, people.all, people.picked, people.ownIds),
  reading: text.includes("@") && people.team === "reading",
});

// A name has a few words. The list draws the matches itself, so nothing is left to filter.
const AT: TriggerDefinition = { char: "@", spaces: 3, pattern: /\S/, filter: false };

/** One the list shows: its value is its sign and number, and `query` is what found it. */
type Listed = { value: string; label: string; linkable: Linkable; query: string };

const listed = (linkable: Linkable, query: string): Listed => ({
  value: `${linkable.sign}${linkable.id}`,
  label: String(linkable.id),
  linkable,
  query,
});

/** Opens the list of what `sign` links, with what its words or number find. */
const linkTrigger = (sign: "#" | "!", { find }: Pick<LinkSearch, "find">): TriggerDefinition => ({
  char: sign,
  spaces: 3,
  pattern: /\S/,
  items: async (query) => (await find(sign, query)).map((one) => listed(one, query)),
});

/** An item or a pull request in the list: what it is, its number and its title. */
function LinkRow({ value, label, linkable, query }: Listed) {
  const at = fuzzyMatch(query, [linkable.title])?.marks[0];
  return (
    <TriggerMenuItem value={value} label={label} className="kd-mention-row">
      {linkable.sign === "#" ? (
        <TypeIcon type={linkable.type} />
      ) : (
        <GitPullRequest size={14} role="img" aria-label="Pull request" />
      )}
      <span className="kd-mention-id">{value}</span>
      <span>
        <Found text={linkable.title} at={at} from={0} />
      </span>
    </TriggerMenuItem>
  );
}

const LISTS: Record<string, string> = { "@": "People", "#": "Work items", "!": "Pull requests" };

/** Who `query` could mean, best first; closes once `query` uniquely matches one person's whole name. */
function suggested(query: string, people: readonly Teammate[]): Teammate[] {
  const typed = query.trim().toLowerCase();
  const exact = people.filter((p) => p.name.toLowerCase() === typed);
  if (exact.length === 1) return [];
  return ranked(people, query, (p) => (p.email ? `${p.name} ${p.email}` : p.name));
}

/** The field of a comment. While its list is open, the arrows, ↵, ⇥ and Esc are the list's. */
export function MentionField(props: ComponentProps<typeof TriggerMenuInput> & { people: People; links: LinkSearch }) {
  const { people, links, onKeyDown, ...field } = props;
  const { find } = links;
  const triggers = useMemo(() => [AT, linkTrigger("#", { find }), linkTrigger("!", { find })], [find]);
  const [sign, setSign] = useState("@");
  // A ref, not state: the menu's own key handler may close it before ours runs in the same event.
  const open = useRef(false);
  return (
    <TriggerMenu
      triggers={triggers}
      onOpenChange={(next) => (open.current = next)}
      onQueryChange={(_, { trigger }) => setSign(trigger)}
      onSelect={(value, chosen) => {
        // Until the list has what was typed since, ↵ mustn't put what an earlier number or word found in its place.
        if ("query" in chosen.item && chosen.item.query !== chosen.match.query) {
          chosen.preventDefault();
          return;
        }
        if (chosen.match.trigger === "@") {
          const picked = people.all.find((p) => p.id === value);
          if (picked) people.pick?.(picked);
        }
      }}
    >
      <TriggerMenuInput
        {...field}
        onKeyDown={(e) => {
          if (open.current && !sendKey(e) && ["Escape", "Enter", "Tab"].includes(e.key)) return;
          onKeyDown?.(e);
        }}
      />
      {/[@#!]/.test(String(field.value)) && (
        <div className="kd-sr-only">
          <TriggerMenuStatus />
        </div>
      )}
      <TriggerMenuContent className="kd-mention" side="bottom" align="start" sideOffset={8}>
        <TriggerMenuList aria-label={LISTS[sign]}>
          {({ trigger, query, items }) =>
            trigger !== "@"
              ? (items as Listed[]).map((one) => <LinkRow key={one.value} {...one} />)
              : suggested(query, people.all).map((p) => {
                  const collides = hasSameName(p, people.all);
                  return (
                    <TriggerMenuItem key={p.id} value={p.id} label={p.name} className="kd-mention-row">
                      <Avatar name={p.name} avatar={p.avatar} />
                      <span className="kd-mention-person">
                        <span>
                          <Found text={p.name} at={fuzzyMatch(query, [p.name])?.marks[0]} from={0} />
                        </span>
                        {collides && p.email && <span className="kd-mention-email">{p.email}</span>}
                      </span>
                    </TriggerMenuItem>
                  );
                })
          }
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  );
}

/** Why only people on the item can be named, once `text` may name someone; null when the team is read or on its way. */
const unreadTeam = (text: string, { team }: People): string | null =>
  text.includes("@") && typeof team === "object"
    ? `Only people on the item can be named, since the team couldn't be read: ${team.error}`
    : null;

/** Says so under the field when the team can't be read. */
export function UnreadTeam(props: { text: string; people: People }) {
  const why = unreadTeam(props.text, props.people);
  return (
    why && (
      <p className="kd-write-by" role="status">
        {why}
      </p>
    )
  );
}

/** Whom a comment names, and what they get. */
export function Named({ text, people }: { text: string; people: People }) {
  const { mentions, reading } = namedIn(text, people);
  if (reading) return "Reading who is in the team…";
  const named = [
    ...new Set(
      mentions.map((m) => {
        const person = people.all.find((p) => p.id === m.id);
        return person && hasSameName(person, people.all) && person.email
          ? `@${m.name} (${person.email})`
          : `@${m.name}`;
      }),
    ),
  ];
  const ambiguous = ambiguousMentionsIn(text, people.all, people.picked, people.ownIds);
  const unread = unreadTeam(text, people);
  return (
    <>
      {named.length === 0 ? (
        "Nobody"
      ) : (
        <>
          <b>{new Intl.ListFormat("en").format(named)}</b>, who {named.length === 1 ? "gets" : "get"} an email from
          Azure DevOps
        </>
      )}
      {ambiguous.map(({ name, count }) => (
        <span key={name}>
          . @{name} matches {count} people — pick one from the @ list
        </span>
      ))}
      {unread && `. ${unread}`}
    </>
  );
}
