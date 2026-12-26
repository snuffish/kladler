// Who a text names. Browser-safe: the sheet shows the same people that main then sends.

/** Someone a comment can name, by their id in the organization. Azure DevOps sends them an email. */
export type Person = { id: string; name: string };

/** Someone a text names, and where its `@` stands. */
export type Mention = Person & { at: number };

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every `@` and a name among `people`, in capitals or not, the longest name first so `@Anna L.` isn't `@Anna`. */
function namesIn(people: readonly Person[]): RegExp {
  const names = people.map((p) => p.name).sort((a, b) => b.length - a.length);
  // An address such as sam@shop.example names nobody, and @Anna-Lena isn't Anna.
  return new RegExp(`(?<![\\p{L}\\p{N}])@(${names.map(literal).join("|") || "(?!)"})(?![-_'’]?[\\p{L}\\p{N}])`, "giu");
}

/**
 * Every place where `text` names one of `people`, in order, by the name as it is written there. When two people share
 * a display name, an explicit `pick` wins, then a single person in `preferred` (those already on the item); otherwise
 * neither is mentioned.
 */
export function mentionsIn(
  text: string,
  people: readonly Person[],
  pick?: ReadonlyMap<string, string>,
  preferred?: ReadonlySet<string>,
): Mention[] {
  return [...text.matchAll(namesIn(people))].flatMap(({ 1: name = "", index }) => {
    const lower = name.toLowerCase();
    const matches = people.filter((p) => p.name.toLowerCase() === lower);
    const unique = matches.filter((p, i) => matches.findIndex((q) => q.id === p.id) === i);
    const first = unique[0];
    if (!first) return [];
    if (unique.length === 1) return [{ id: first.id, name, at: index }];
    const pickedId = pick?.get(lower);
    const chosen = pickedId ? unique.find((p) => p.id === pickedId) : undefined;
    if (chosen) return [{ id: chosen.id, name, at: index }];
    if (preferred) {
      const onItem = unique.filter((p) => preferred.has(p.id));
      if (onItem.length === 1 && onItem[0]) return [{ id: onItem[0].id, name, at: index }];
    }
    return [];
  });
}

/** Names written after `@` in `text` that match two or more people and have no pick to tell them apart. */
export function ambiguousMentionsIn(
  text: string,
  people: readonly Person[],
  pick?: ReadonlyMap<string, string>,
  preferred?: ReadonlySet<string>,
): { name: string; count: number }[] {
  const seen = new Set<string>();
  const out: { name: string; count: number }[] = [];
  for (const { 1: name = "" } of text.matchAll(namesIn(people))) {
    const lower = name.toLowerCase();
    if (seen.has(lower)) continue;
    const matches = people.filter((p) => p.name.toLowerCase() === lower);
    const unique = matches.filter((p, i) => matches.findIndex((q) => q.id === p.id) === i);
    if (unique.length < 2) continue;
    const pickedId = pick?.get(lower);
    if (pickedId && unique.some((p) => p.id === pickedId)) continue;
    if (preferred && unique.filter((p) => preferred.has(p.id)).length === 1) continue;
    seen.add(lower);
    out.push({ name, count: unique.length });
  }
  return out;
}

/** A number after `#` or `!`, and where its sign stands. */
export type Reference = { sign: "#" | "!"; id: number; at: number };

/** Every item (`#12`) and pull request (`!12`) that `text` may link, in order, but for one in a person's name. */
export function referencesIn(text: string, mentions: readonly Mention[]): Reference[] {
  // Only as a word of its own: C#7, page#12 and #12a are no numbers of anything.
  return [...text.matchAll(/(?<=^|[\s([{"'])([#!])([1-9]\d{0,9})(?![\p{L}\p{N}_-]|[.,]\d)/gu)].flatMap((found) => {
    const { index: at } = found;
    if (mentions.some((m) => at > m.at && at <= m.at + m.name.length)) return [];
    return [{ sign: found[1] === "#" ? "#" : "!", id: Number(found[2]), at }];
  });
}
