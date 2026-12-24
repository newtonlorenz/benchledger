/** One item as text in a form, and back. */
import type { Item, ItemKind, MachineType } from "@benchledger/core/contract";
import { ROUGHLY } from "./stock-parse.js";
import type { StockInput } from "./stock-plan.js";
import { convert, pricedPer, readAmount, tidy, writtenPrice } from "./stock-units.js";

export interface Spec {
  key: string;
  value: string;
  /** Typed here, so its name can still change. */
  fresh: boolean;
}

/** Everything as typed. Nothing is thrown away because it does not make sense yet. */
export interface Draft {
  name: string;
  amount: string;
  unit: string;
  place: string;
  kind: ItemKind;
  category: string;
  lowAt: string;
  brand: string;
  model: string;
  supplier: string;
  url: string;
  /** For one, or for a kilogram of what is kept in grams. */
  price: string;
  /** Empty until one is chosen: then it is the workshop's. */
  currency: string;
  notes: string;
  machine: MachineType;
  volume: [x: string, y: string, z: string];
  specs: Spec[];
}

export const emptyDraft = (more: Partial<Draft> = {}): Draft => ({
  name: "", amount: "", unit: "pcs", place: "", kind: "part", category: "", lowAt: "", brand: "", model: "", supplier: "", url: "", price: "", currency: "", notes: "", machine: "3d_printer", volume: ["", "", ""], specs: [], ...more
});

const typed = (value: number | null): string => (value === null ? "" : String(value));

export const draftOf = (item: Item): Draft => ({
  name: item.name,
  amount: item.quantity === null ? "" : roughText(item.quantity, item.confidence === "estimated"),
  unit: item.unit,
  place: item.location ?? "",
  kind: item.kind,
  category: item.category ?? "",
  lowAt: typed(item.lowAt),
  brand: item.brand ?? "",
  model: item.model ?? "",
  supplier: item.supplier ?? "",
  url: item.url ?? "",
  price: item.unitCost === null ? "" : writtenPrice(tidy(item.unitCost * pricedPer(item.unit)[1])),
  currency: item.currency ?? "",
  notes: item.notes ?? "",
  machine: item.machine?.type ?? "other",
  volume: item.machine?.volume ? [typed(item.machine.volume.x), typed(item.machine.volume.y), typed(item.machine.volume.z)] : ["", "", ""],
  specs: Object.entries(item.specs).map(([key, value]) => ({ key, value: String(value), fresh: false }))
});

/** "about 200", or just "200" when it was counted. */
export const roughText = (amount: number, about: boolean): string => `${about ? "about " : ""}${amount}`;

/** "about 200" and "~200" are guesses; "200" was counted. Null when it is not an amount. */
export function readRough(text: string, unit: string): { value: number; about: boolean } | null {
  const bare = text.replace(new RegExp(`^\\s*${ROUGHLY}\\s*`, "iu"), "");
  const value = readAmount(bare, unit);
  return value === null ? null : { value, about: bare !== text.trimStart() };
}

export type Problems = Partial<Record<"name" | "amount" | "lowAt" | "url" | "price" | "volume", string>>;

/** What cannot be saved the way it is written. */
export function problemsIn(draft: Draft, item?: Item): Problems {
  const problems: Problems = {};
  const isNumber = (text: string, unit: string): boolean => text.trim() === "" || readAmount(text, unit) !== null;
  if (!draft.name.trim()) problems.name = "Give it a name.";
  if (draft.kind === "machine") {
    const filled = draft.volume.filter((side) => side.trim());
    if (filled.length && (filled.length < 3 || !draft.volume.every((side) => (readAmount(side, "mm") ?? 0) > 0))) problems.volume = "Give all three sides in millimetres.";
  } else if (draft.amount.trim() && !readRough(draft.amount, draft.unit)) problems.amount = item ? "Type a number." : "Type a number, or leave it empty.";
  else if (!draft.amount.trim() && item && item.quantity !== null) problems.amount = "If there are none left, type 0.";
  if (!isNumber(draft.lowAt, draft.unit)) problems.lowAt = "Type a number.";
  if (!isNumber(draft.price, "money")) problems.price = "Type a number.";
  if (draft.url.trim() && !link(draft.url)) problems.url = "That does not look like a web address.";
  return problems;
}

/** "example.com/part" is a link too. Null when it cannot be one. */
function link(text: string): string | null {
  const said = text.trim();
  const full = /^https?:\/\//iu.test(said) ? said : `https://${said}`;
  return URL.canParse(full) && /^https?:\/\/[^\s/]+\.[^\s]+$|^https?:\/\/localhost/iu.test(full) ? full : null;
}

const orNull = (text: string): string | null => text.trim() || null;
/** A number only when nothing is lost by it: package 0402 and a long serial number stay as they are written. */
const specValue = (text: string): string | number | null => (Number.isFinite(Number(text)) && String(Number(text)) === text.trim() ? Number(text) : orNull(text));

/** Everything but the name, the kind and how many there are. Null means nothing is written there. */
function detailsOf(draft: Draft): StockInput {
  const price = readAmount(draft.price, "money");
  const [x, y, z] = draft.volume.map((side) => readAmount(side, "mm")) as [number | null, number | null, number | null];
  return {
    location: orNull(draft.place),
    category: orNull(draft.category),
    brand: orNull(draft.brand),
    model: orNull(draft.model),
    supplier: orNull(draft.supplier),
    url: draft.url.trim() ? link(draft.url) : null,
    unitCost: price === null ? null : tidy(price / pricedPer(draft.unit)[1]),
    currency: price === null ? null : draft.currency,
    notes: orNull(draft.notes),
    ...(draft.kind === "machine" ? { machine: { type: draft.machine, volume: x && y && z ? { x, y, z } : null } } : { lowAt: readAmount(draft.lowAt, draft.unit) }),
    specs: Object.fromEntries(draft.specs.filter((spec) => spec.key.trim() && (spec.value.trim() || !spec.fresh)).map((spec) => [spec.key.trim(), specValue(spec.value)]))
  };
}

/** Only what is written down: for something new, or for adding to what is there. */
export function filledDetails(draft: Draft): StockInput {
  const filled = Object.entries(detailsOf(draft)).filter(([key, value]) => value !== null && !(key === "specs" && Object.keys(value as object).length === 0));
  return Object.fromEntries(filled) as StockInput;
}

/** The same draft counted in another unit. Amounts follow when they can: 1000 g becomes 1 kg. */
export function inUnit(draft: Draft, unit: string): Draft {
  const follow = (text: string): string => {
    const read = readRough(text, draft.unit);
    const same = read && convert(read.value, draft.unit, unit);
    return read && same !== null ? roughText(same, read.about) : text;
  };
  return { ...draft, unit, amount: follow(draft.amount), lowAt: follow(draft.lowAt) };
}

/** Only what is different, so a change made elsewhere in the meantime survives. Null when nothing is. */
export function changesTo(item: Item, draft: Draft): StockInput | null {
  const before = inUnit({ ...draftOf(item), currency: item.currency ?? draft.currency }, draft.unit);
  const old = detailsOf(before);
  const { specs = {}, ...details } = detailsOf(draft);
  const change = Object.fromEntries(Object.entries(details).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(old[key as keyof StockInput]))) as StockInput;
  const newSpecs = Object.entries(specs).filter(([key, value]) => old.specs?.[key] !== value);
  if (newSpecs.length) change.specs = Object.fromEntries(newSpecs);
  if (draft.name.trim() !== item.name) change.name = draft.name.trim();
  if (draft.kind !== item.kind) change.kind = draft.kind;
  if (draft.kind !== "machine") {
    const amount = readRough(draft.amount, draft.unit);
    if (draft.unit !== item.unit) change.unit = draft.unit;
    // Units that cannot be converted need the amount said again, even when the number stays the same.
    if (amount && (draft.amount.trim() !== before.amount || (change.unit && convert(1, item.unit, draft.unit) === null))) change[amount.about ? "estimate" : "count"] = amount.value;
  }
  return Object.keys(change).length ? { item: item.id, ...change } : null;
}
