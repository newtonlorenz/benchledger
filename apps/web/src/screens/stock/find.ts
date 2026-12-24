/** Finding, filtering and grouping, all in memory, so every keystroke answers at once. */
import type { Item, ItemKind } from "@benchledger/core/contract";
import { byName, nameKey, words } from "../../flows/stock-names.js";
import { say } from "../../kit/index.js";

export type State = "low" | "on_order";
const STATES: readonly State[] = ["low", "on_order"];
export const KINDS = Object.keys(say.KINDS) as ItemKind[];

/** What the address says is being looked at. An empty place or category means "none given yet". */
export interface Filters {
  text: string;
  state: State | null;
  kind: ItemKind | null;
  category: string | null;
  place: string | null;
}

export function readFilters(params: URLSearchParams): Filters {
  const state = params.get("status");
  const kind = params.get("kind");
  return {
    text: params.get("q") ?? "",
    // Links from elsewhere may say "out"; low and out are one question here.
    state: state === "out" ? "low" : (STATES.find((known) => known === state) ?? null),
    kind: KINDS.find((known) => known === kind) ?? null,
    category: params.get("category"),
    place: params.get("place")
  };
}

const PARAMS = { text: "q", state: "status", kind: "kind", category: "category", place: "place" } as const;

export function writeFilters(params: URLSearchParams, change: Partial<Filters>): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [name, value] of Object.entries(change) as [keyof Filters, string | null][]) {
    if (value === null || (name === "text" && value === "")) next.delete(PARAMS[name]);
    else next.set(PARAMS[name], value);
  }
  return next;
}

export const isFiltered = (filters: Filters): boolean => Boolean(filters.text.trim() || filters.state || filters.kind || filters.category !== null || filters.place !== null);

// ------------------------------------------------------------ states

/** A hammer is there, and it is somewhere. Nobody counts it, uses some of it or gets more. */
export const isOneTool = (item: Item): boolean => item.kind === "tool" && (item.quantity === null || item.quantity === 1);

/** Only ever on the shopping list. Once it is ordered it is on its way, and still not one of the things you have. */
export const isNotHereYet = (item: Item): boolean => item.status === "wanted" || (item.status === "on_order" && item.want !== null && item.level === "out" && item.location === null);

/** How many there are, in words. What was never here is not "none left". */
export const amountOf = (item: Item): string => (item.status === "on_order" && isNotHereYet(item) ? "Not here yet" : say.stock(item));

/** Low or out, and somebody has to do something about it. The same things as on the Bench and on the shopping list. What went into a project, or is on its way already, is settled. */
export const isLow = (item: Item): boolean => item.kind !== "machine" && (item.status === "low" || item.status === "out") && !item.builtInto && item.onOrder <= 0;
/** Nothing to do about these, but whoever goes to fetch one should know. */
const isLowForNow = (item: Item): boolean => item.kind !== "machine" && item.onOrder > 0 && !isNotHereYet(item) && (item.status === "low" || item.status === "out" || (item.status === "on_order" && (item.quantity ?? item.level) !== null));

export const inState = (item: Item, state: State): boolean => (state === "low" ? isLow(item) : item.onOrder > 0);
/** What the button for a state shows: with "low", at the end, also what is low until its order arrives. */
export function ofState(items: readonly Item[], state: State): { these: Item[]; forNow: Item[] } {
  return { these: items.filter((item) => inState(item, state)), forNow: state === "low" ? items.filter(isLowForNow) : [] };
}

// ------------------------------------------------------------ searching

interface Entry {
  name: string;
  all: string;
}
const entries = new WeakMap<Item, Entry>();

/** Everything written about an item, folded once and kept for as long as the item is the same. */
function entryOf(item: Item): Entry {
  const known = entries.get(item);
  if (known) return known;
  const joined = (item.name.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+/gu) ?? []).map((word) => word.replaceAll("-", ""));
  const name = ` ${nameKey([item.name, ...joined].join(" , "))}`;
  const rest = [item.brand, item.model, item.category, say.KIND[item.kind], item.location, ...item.tags, ...Object.entries(item.specs).flat(), item.supplier, item.notes];
  const entry = { name, all: `${name} ${nameKey(rest.filter(Boolean).join(" , "))}` };
  entries.set(item, entry);
  return entry;
}

/** One word as the start of a longer one. After a digit no other digit may follow: M3 is in M3x8, but Drawer 2 is not Drawer 24 or 2.5. */
function holds(text: string, term: string): boolean {
  if (!/\d$/u.test(term)) return text.includes(` ${term}`);
  return text.split(` ${term}`).slice(1).some((after) => !/^\.?\d/u.test(after));
}

/** 0 is best. Null does not match. Every word has to be there somewhere. */
function rank(item: Item, terms: readonly string[], phrase: string): number | null {
  const { name, all } = entryOf(item);
  if (name === ` ${phrase}`) return 0;
  if (name.startsWith(` ${phrase}`)) return 1;
  if (terms.every((term) => holds(name, term))) return 2;
  if (terms.every((term) => holds(all, term))) return 3;
  return terms.every((term) => (term.length > 2 ? all.includes(term) : holds(all, term))) ? 4 : null;
}

/** True when the words name the place it is in: "drawer 2" is Drawer 2 and "Cabinet B, drawer 2". */
const isNamed = ({ location }: Item, terms: readonly string[]): boolean => location !== null && terms.every((term) => ` ${nameKey(location)} `.includes(` ${term} `));

export function search(items: readonly Item[], text: string): Item[] {
  const terms = words(text);
  if (terms.length === 0) return [...items];
  const code = /^\s*i\s*-?\s*(\d+)\s*$/iu.exec(text);
  const phrase = terms.join(" ");
  // The very name of a place asks what is in it, and for nothing else.
  if (items.some((item) => item.location !== null && nameKey(item.location) === phrase)) return items.filter((item) => isNamed(item, terms) || nameKey(item.name) === phrase);
  // Words that name a place mean what is in it, or what is called that. Not "2 mm" in Drawer 7.
  const inPlace = items.some((item) => isNamed(item, terms));
  return items
    .filter((item) => !inPlace || isNamed(item, terms) || terms.every((term) => holds(entryOf(item).name, term)))
    .map((item) => ({ item, at: code && item.id === `I-${Number(code[1])}` ? -1 : rank(item, terms, phrase) }))
    .filter((hit): hit is { item: Item; at: number } => hit.at !== null)
    .sort((a, b) => a.at - b.at || byName(a.item.name, b.item.name))
    .map((hit) => hit.item);
}

/** "Shelf 1" also finds "Shelf 1, blue box", but not "Shelf 10". */
const isIn = (item: Item, place: string): boolean => (place === "" ? !item.location : ` ${nameKey(item.location ?? "")} `.includes(` ${nameKey(place)} `));

const inCategory = (item: Item, category: string): boolean => nameKey(item.category ?? "") === nameKey(category);

/** Everything the filters ask for, except the state. Machines have a page of their own and only show when asked for. */
export function narrow(items: readonly Item[], filters: Filters): Item[] {
  const asked = isFiltered({ ...filters, state: null });
  return search(items, filters.text).filter((item) =>
    (asked || item.kind !== "machine") && (!filters.kind || item.kind === filters.kind) && (filters.category === null || inCategory(item, filters.category)) && (filters.place === null || isIn(item, filters.place)));
}

// ------------------------------------------------------------ grouping

export type Grouping = "place" | "category" | "none";
export interface Group {
  key: string;
  /** Null when the list is not divided. */
  title: string | null;
  /** The place on a label, when the group is one. */
  place: string | null;
  items: Item[];
}

/** What is only there or not, such as a hammer, comes after what is used up. */
const isThere = (item: Item): number => Number(item.quantity === null && (item.kind === "tool" || item.kind === "machine"));

export function group(items: readonly Item[], by: Grouping): Group[] {
  const sorted = [...items].sort((a, b) => (by === "none" ? 0 : isThere(a) - isThere(b)) || byName(a.name, b.name));
  if (by === "none") return sorted.length ? [{ key: "all", title: null, place: null, items: sorted }] : [];
  const groups = new Map<string, Group>();
  const last: Group = { key: "", title: "No place yet", place: null, items: [] };
  const toBuy: Group = { key: "to-buy", title: "Not here yet", place: null, items: [] };
  for (const item of sorted) {
    if (isNotHereYet(item)) {
      toBuy.items.push(item);
      continue;
    }
    const title = by === "place" ? item.location : (item.category ?? say.KINDS[item.kind]);
    if (!title) {
      last.items.push(item);
      continue;
    }
    const key = nameKey(title);
    const found = groups.get(key) ?? { key, title, place: by === "place" ? title : null, items: [] };
    found.items.push(item);
    groups.set(key, found);
  }
  const named = [...groups.values()].sort((a, b) => byName(a.title!, b.title!));
  return [...named, ...[last, toBuy].filter((one) => one.items.length)];
}

/** What a search found. Words that name a place show what is in it first. */
export function groupFound(found: readonly Item[], text: string): Group[] {
  const terms = words(text);
  const places = group(found.filter((item) => isNamed(item, terms)), "place");
  const rest = found.filter((item) => !isNamed(item, terms));
  return rest.length ? [...places, { key: "found", title: places.length ? "Also found" : null, place: null, items: rest }] : places;
}

export interface Place {
  name: string;
  count: number;
}

/** Every place in use, in shelf order. */
export const placesOf = (items: readonly Item[]): Place[] => group(items.filter((item) => item.location), "place").map((found) => ({ name: found.title!, count: found.items.length }));

export function categoriesOf(items: readonly Item[]): Place[] {
  const named = items.filter((item) => item.category);
  return group(named, "category").map((found) => ({ name: found.title!, count: found.items.length }));
}

/** Deals groups over columns, always to the shortest, so the page fills evenly and growing the list never moves what is there. */
export function deal(groups: readonly Group[], columns: number): Group[][] {
  const dealt = Array.from({ length: columns }, (): { height: number; groups: Group[] } => ({ height: 0, groups: [] }));
  for (const next of groups) {
    const shortest = dealt.reduce((best, column) => (column.height < best.height ? column : best));
    shortest.groups.push(next);
    shortest.height += next.items.length + 1.5;
  }
  return dealt.map((column) => column.groups);
}

/** The first `limit` rows of a grouped list. */
export function firstRows(groups: readonly Group[], limit: number): Group[] {
  const shown: Group[] = [];
  let left = limit;
  for (const next of groups) {
    if (left <= 0) break;
    shown.push(next.items.length > left ? { ...next, items: next.items.slice(0, left) } : next);
    left -= next.items.length;
  }
  return shown;
}

// ------------------------------------------------------------ in words

/** The finding at the top of the list. */
export function headline(items: readonly Item[]): string {
  const kept = items.filter((item) => item.kind !== "machine" && !isNotHereYet(item));
  if (kept.length === 0) return "What you own, how much, and where it is.";
  const places = placesOf(kept).length;
  const low = kept.filter(isLow).length;
  return `${say.plural(kept.length, "thing")}${places > 1 ? ` in ${places} places` : ""}, ${low ? `${low} low or out` : "nothing running low"}.`;
}
