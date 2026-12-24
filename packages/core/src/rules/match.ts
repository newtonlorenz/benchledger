/** How stock checks and recall tell whether a record is about what was asked. */
import { indexText, sameNameKey } from "./words.js";

/** Words of a question that say nothing about what it is after. */
const FILLER = new Set("a an and any are at be best did do does for from had have how i in is it last my of on or our should some that the this time to use used was we were what when which will with".split(" "));

/** Plural and singular are the same word: inserts, boxes, batteries. */
const singular = (word: string): string =>
  word.length < 4 || !/^\p{L}+$/u.test(word) || /[su]s$/u.test(word) ? word
  : word.endsWith("ies") ? `${word.slice(0, -3)}y`
  : word.replace(/(?<=ss|x|z|[cs]h)es$|s$/u, "");

export type Words = ReadonlySet<string>;

/** The words of a record. "heat-set" is there as two words and as one. */
export const wordsIn = (parts: readonly (string | number | null | undefined)[]): Words =>
  new Set(parts.flatMap((part) => (part === null || part === undefined ? [] : indexText(String(part)).replaceAll("_", ".").split(" ").filter(Boolean).map(singular))));

const PAIR = /(\p{L}{2,})-(\p{L}{2,})/gu;

/** The words of a question that matter. "heat-set" stays one word: a heat lamp is not half of a heat-set insert. */
export function termsOf(question: string): string[] {
  const pairs = [...question.matchAll(PAIR)].map(([, one, two]) => [...wordsIn([one]), ...wordsIn([two])].join("-"));
  return [...new Set([...pairs, ...wordsIn([question.replace(PAIR, " ").replaceAll("-", " ")])])].filter((word) => !FILLER.has(word));
}

/** "petg" is in "petgcf" and M3 is in M3x8, but M3 is not in M30, and PLA is not in Plant. */
const begins = (longer: string, word: string): boolean =>
  longer.startsWith(word) && (/\d$/u.test(word) ? !/[\d.]/u.test(longer.charAt(word.length)) : word.length > 3);

export function has(record: Words, word: string): boolean {
  const parts = word.split("-");
  if (parts.length > 1) return has(record, parts.join("")) || parts.every((part) => has(record, part));
  return record.has(word) || [...record].some((other) => begins(other, word));
}

/** How much each word narrows things down. A word on every record says little, and one on no record says nothing. */
export function weigh(terms: readonly string[], records: readonly Words[]): Map<string, number> {
  return new Map(terms.map((term) => {
    const found = records.filter((record) => has(record, term)).length;
    return [term, found === 0 ? 0 : Math.log(1 + records.length / found)];
  }));
}

/** What the shared words weigh together. Zero when they share only words that are much more common than the rest. */
export function fit(record: Words, weights: ReadonlyMap<string, number>): number {
  const rarest = Math.max(0, ...weights.values());
  const shared = [...weights].filter(([term, weight]) => weight > 0 && has(record, term)).map(([, weight]) => weight);
  return shared.some((weight) => weight >= rarest / 2) ? shared.reduce((sum, weight) => sum + weight, 0) : 0;
}

/** Words that say nothing in a name. The rest does: a box with a lid is no box lid, and Bracket A is not Bracket B. */
const JOINING = new Set(["and", "for", "of", "the"]);
const seen = new Map<string, Words>();

/** A sign is part of a name here too: PLA+ is not PLA. Kept, because a long parts list is compared with everything in stock. */
function nameWords(name: string): Words {
  const known = seen.get(name);
  if (known) return known;
  if (seen.size > 20_000) seen.clear();
  const said = new Set([...wordsIn([sameNameKey(name)])].filter((word) => !JOINING.has(word)));
  seen.set(name, said);
  return said;
}

/** From 5 V to 12 V is not from 12 V to 5 V. */
const wayRound = (name: string): string =>
  sameNameKey(name).split(" ").flatMap((word, at, all) => (word === "to" && at > 0 && at < all.length - 1 ? `${all[at - 1]} to ${all[at + 1]}` : [])).join();

/** Two names for one thing: the same words in any order, in one or in many. "Cable gland, PG7" is "Cable glands PG7". */
export function sameThing(one: string, other: string): boolean {
  const [a, b] = [nameWords(one), nameWords(other)];
  return a.size > 0 && a.size === b.size && [...a].every((word) => b.has(word)) && wayRound(one) === wayRound(other);
}

/**
 * One name may be a longer way to say the other: "Hardwax oil" and "Hardwax oil, clear".
 * Only good for a question to a person. M3 screws are never offered for M4 ones.
 */
export function maybeSame(one: string, other: string): boolean {
  const [a, b] = [nameWords(one), nameWords(other)];
  const [short, long] = a.size <= b.size ? [a, b] : [b, a];
  return [...short].some((word) => /\p{L}{3}/u.test(word)) && [...short].every((word) => long.has(word));
}

/** The first name says all that the other says, and maybe more: "M3 x 10 socket head screws" covers "M3 x 10 screws". */
export function covers(one: string, other: string): boolean {
  const words = nameWords(one);
  return [...nameWords(other)].every((word) => words.has(word));
}

/**
 * Prepares a long list for looking up many names. What comes back for a name is everything that could be the same or
 * may be: all the words of one of the two are in the other. The rest has too few words in common.
 */
export function sieve<Thing extends { name: string }>(things: readonly Thing[], textOf: (thing: Thing) => string): (name: string) => Thing[] {
  const having = new Map<string, Thing[]>();
  for (const thing of things) {
    for (const word of nameWords(textOf(thing))) {
      const others = having.get(word);
      if (others) others.push(thing);
      else having.set(word, [thing]);
    }
  }
  return (name) => {
    const words = nameWords(name);
    const shared = new Map<Thing, number>();
    for (const word of words) for (const thing of having.get(word) ?? []) shared.set(thing, (shared.get(thing) ?? 0) + 1);
    return [...shared].filter(([thing, count]) => count >= Math.min(words.size, nameWords(thing.name).size)).map(([thing]) => thing);
  };
}

/** The one thing in a list this name means, or may mean. Null when there is none, or when several would do. */
export function closest<Thing extends { name: string }>(name: string, things: readonly Thing[]): { thing: Thing; same: boolean } | null {
  for (const same of [true, false]) {
    const found = things.filter((thing) => (same ? sameThing : maybeSame)(name, thing.name));
    if (found.length > 0) return found.length === 1 ? { thing: found[0]!, same } : null;
  }
  return null;
}
