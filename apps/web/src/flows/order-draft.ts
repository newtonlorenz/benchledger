/** What is on the order form, and what it turns into when it is saved. */
import type { OpInput, Order } from "@benchledger/core/contract";
import { SURE, isMeasured, likeness, nameKey, purposeKey, sizeFits, sureMatch } from "./order-match.js";
import type { Link, Purpose } from "./order-match.js";
import type { ParsedLine, ParsedOrder } from "./order-parse.js";
import { toLink } from "./order-read.js";
import { readAmount, writtenPrice } from "./stock-units.js";

export interface DraftLine {
  key: number;
  /** Set for a line the order already has. */
  id: string | null;
  name: string;
  quantity: string;
  unit: string;
  price: string;
  /** "auto" follows the name until somebody chooses. */
  purpose: "auto" | Link;
}
export interface Draft {
  supplier: string;
  number: string;
  orderedAt: string;
  expectedAt: string;
  shipping: string;
  /** Empty means that it is what the prices add up to. */
  total: string;
  /** Empty means the workshop's own. */
  currency: string;
  url: string;
  trackingUrl: string;
  note: string;
  lines: DraftLine[];
}
export type DraftField = Exclude<keyof Draft, "lines">;
/** A line to start with, from the shopping list or a project. */
export interface GivenLine {
  needId?: string;
  itemId?: string;
  name: string;
  quantity: number;
  unit: string;
  /** For all of them, as the list shows it. */
  price?: number | null | undefined;
  currency?: string | null | undefined;
}

let lastKey = 0;
export const blankLine = (given: Partial<DraftLine> = {}): DraftLine => ({ key: (lastKey += 1), id: null, name: "", quantity: "", unit: "", price: "", purpose: "auto", ...given });
/** Nothing was written in it. An amount or a price without a name is a line that somebody has to finish. */
export const isBlank = (line: DraftLine): boolean => line.id === null && ![line.name, line.quantity, line.price].some((value) => value.trim());

/** What it cost, or null when that is not said or not a number. */
export const paid = (value: string): number | null => readAmount(value, "money");

const text = (value: string | number | null | undefined): string => (value === null || value === undefined ? "" : String(value));
const price = (value: number | null): string => (value === null ? "" : /\.\d$/u.test(String(value)) ? value.toFixed(2) : writtenPrice(value));

export function draftOf(order: Order | undefined, { supplier, lines }: { supplier?: string | undefined; lines?: readonly GivenLine[] | undefined } = {}): Draft {
  // One order has one currency. Prices in two would add up to nonsense.
  const currencies = new Set((lines ?? []).flatMap((line) => (line.price == null ? [] : [line.currency ?? ""])));
  const given = (line: GivenLine): string => (line.price == null || currencies.size > 1 ? "" : price(Math.round(line.price * 100) / 100));
  const draft: Draft = {
    supplier: order?.supplier ?? supplier ?? "", number: text(order?.number), orderedAt: text(order?.orderedAt).slice(0, 10), expectedAt: text(order?.expectedAt).slice(0, 10),
    shipping: price(order?.shipping ?? null), total: price(order?.total ?? null), currency: order ? text(order.currency) : currencies.size === 1 ? [...currencies][0]! : "", url: text(order?.url), trackingUrl: text(order?.trackingUrl), note: text(order?.note),
    lines: order
      ? order.lines.map((line) => blankLine({ id: line.id, name: line.name, quantity: text(line.quantity), unit: line.unit, price: price(line.price), purpose: { needId: line.needId, itemId: line.itemId, projectId: line.projectId } }))
      : [...(lines ?? []).map((line) => blankLine({ name: line.name, quantity: text(line.quantity), unit: line.unit, price: given(line), purpose: { needId: line.needId ?? null, itemId: line.itemId ?? null, projectId: null } })), ...(lines?.length ? [] : [blankLine()])]
  };
  return paid(draft.total) === sumOf(draft) ? { ...draft, total: "" } : draft;
}

/** What it adds up to, once every line has a price. */
export function sumOf(draft: Draft): number | null {
  const prices = draft.lines.filter((line) => !isBlank(line)).map((line) => paid(line.price));
  if (prices.length === 0 || prices.includes(null)) return null;
  return Math.round(prices.reduce<number>((sum, price) => sum + price!, paid(draft.shipping) ?? 0) * 100) / 100;
}

/** What it cost in the end. Something without a price leaves the total as it was, and whoever empties the field means it. */
export function totalOf(draft: Draft, start: Draft, order?: Order): number | null {
  return paid(draft.total) ?? sumOf(draft) ?? (draft.total.trim() === start.total.trim() ? (order?.total ?? null) : null);
}

/** Adds what a pasted text said. What somebody typed or chose already stays as it is. */
export function mergeParsed(draft: Draft, parsed: ParsedOrder, all: readonly Purpose[]): Draft {
  const said = { ...parsed, shipping: price(parsed.shipping), total: price(parsed.total) };
  const fill = (field: "supplier" | "number" | "orderedAt" | "expectedAt" | "shipping" | "total" | "url" | "trackingUrl"): string => draft[field] || (said[field] ?? "");
  // A price from the shopping list is no price in the currency of this shop. What the text says nothing about is empty again.
  const other = parsed.currency !== null && draft.currency !== "" && parsed.currency !== draft.currency;
  const lines = draft.lines.filter((line) => !isBlank(line)).map((line) => (other ? { ...line, price: "" } : line));
  const taken = new Set<number>();
  for (const found of parsed.lines) {
    const twin = lines.map((line, at) => ({ at, score: taken.has(at) || (found.each && !sizeFits(line.name, found.each.size)) ? 0 : likeness(line.name, found.name) })).sort((a, b) => b.score - a.score)[0];
    if (twin && twin.score >= SURE) {
      taken.add(twin.at);
      lines[twin.at] = { ...lines[twin.at]!, ...filled(found, all, lines[twin.at]!) };
    } else {
      taken.add(lines.length);
      lines.push(blankLine({ name: found.name, ...filled(found, all) }));
    }
  }
  return {
    ...draft, supplier: fill("supplier"), number: fill("number"), orderedAt: fill("orderedAt"), expectedAt: fill("expectedAt"), shipping: fill("shipping"), total: fill("total"), url: fill("url"), trackingUrl: fill("trackingUrl"),
    currency: parsed.currency ?? draft.currency, lines: lines.length ? lines : [blankLine()]
  };
}

/** A shop knows how many were ordered and what they cost, so those replace what the shopping list guessed. */
function filled(found: ParsedLine, all: readonly Purpose[], known?: DraftLine): Partial<DraftLine> {
  const cost = found.price === null ? (known?.price ?? "") : price(found.price);
  const match = sureMatch(found.name, all);
  const keptIn = known?.unit || match?.unit;
  if (found.each && keptIn && !isMeasured(keptIn)) {
    // Kept in pieces, so "375 ml" says what one of them is.
    const { count, size } = found.each;
    const same = match && nameKey(match.name) === nameKey(found.name) ? { needId: match.needId, itemId: match.itemId, projectId: match.projectId } : "auto";
    return { quantity: count === null ? (known?.quantity ?? "") : text(count), unit: known?.unit ?? "", price: cost, ...(known ? {} : { name: `${found.name} ${size}`, purpose: same }) };
  }
  const counted = found.quantity !== null;
  // Two spools are not two grams.
  const weighed = isMeasured(keptIn || "pcs");
  return { quantity: counted ? text(found.quantity) : (known?.quantity ?? ""), unit: (counted ? (found.unit ?? (weighed ? "pcs" : null)) : null) ?? known?.unit ?? "", price: cost };
}

export interface LineReading {
  purpose: Purpose | null;
  unit: string;
  /** Null when it has to be asked: "1 g" of filament is nobody's order. */
  quantity: number | null;
  price: number | null;
}

/** What a line means as it stands, with the gaps filled the way they are shown on screen. */
export function readLine(line: DraftLine, all: readonly Purpose[]): LineReading {
  const { purpose: chosen } = line;
  const purpose = chosen === "auto" ? sureMatch(line.name, all) : (all.find((option) => purposeKey(option) === purposeKey(chosen)) ?? null);
  const unit = line.unit.trim() || purpose?.unit || "pcs";
  return { purpose, unit, quantity: readAmount(line.quantity, unit) ?? (line.quantity.trim() ? null : (purpose?.quantity ?? (isMeasured(unit) ? null : 1))), price: paid(line.price) };
}

type LineInput = NonNullable<OpInput<"save_order">["lines"]>[number];

function linePayload(line: DraftLine, all: readonly Purpose[], before: DraftLine | undefined): LineInput {
  const { purpose, unit, quantity, price } = readLine(line, all);
  const link = line.purpose === "auto" ? purpose : line.purpose;
  // Left alone, it may point at something that has been removed since.
  const relinked = link && JSON.stringify(line.purpose) !== JSON.stringify(before?.purpose);
  return {
    ...(line.id === null ? {} : { id: line.id }), name: line.name.trim(), unit, price, ...(quantity === null ? {} : { quantity }),
    // Without a stock item the server looks for one by name, unless somebody said it is new.
    ...(relinked ? linkPayload(link) : line.id === null && all.length ? { need: null } : {})
  };
}

/** For a project that has not asked for it, the server puts it on the parts list first. */
function linkPayload({ needId, itemId, projectId, extra }: Link): Pick<LineInput, "need" | "item" | "project"> {
  if (projectId && !needId) return { project: projectId, ...(itemId ? { item: itemId } : {}), ...(extra ? { need: null } : {}) };
  return { need: needId, ...(needId && !itemId ? {} : { item: itemId }) };
}

/** Only what changed is sent, so somebody else's change to the rest survives. */
export function orderPayload(draft: Draft, start: Draft, all: readonly Purpose[], order?: Order): OpInput<"save_order"> {
  // What a new order starts with, such as the currency of the shopping list, is said nowhere else.
  const changed = (field: DraftField): boolean => draft[field].trim() !== (order ? start[field].trim() : "");
  const words = (field: DraftField) => (changed(field) ? { [field]: draft[field].trim() || null } : {});
  const link = (field: DraftField) => (changed(field) ? { [field]: toLink(draft[field]) } : {});
  const before = new Map(start.lines.map((line) => [line.id, line]));
  const written = draft.lines.filter((line) => !isBlank(line));
  const kept = written.filter((line) => line.id !== null);
  const fresh = written.filter((line) => line.id === null);
  const lines = [
    ...start.lines.filter((line) => line.id !== null && !kept.some((other) => other.id === line.id)).map((line): LineInput => ({ id: line.id!, remove: true })),
    // A line that is named keeps to itself, so a new one of the same name does not end up in it.
    ...kept.flatMap((line) => (JSON.stringify(line) !== JSON.stringify(before.get(line.id)) ? [linePayload(line, all, before.get(line.id))] : fresh.length ? [{ id: line.id! }] : [])),
    ...fresh.map((line) => linePayload(line, all, undefined))
  ];
  const total = totalOf(draft, start, order);
  return {
    ...(order ? { order: order.id, ...words("supplier") } : { supplier: draft.supplier.trim() }), ...words("number"), ...words("orderedAt"), ...words("expectedAt"), ...words("note"),
    ...(changed("shipping") ? { shipping: paid(draft.shipping) } : {}), ...(total === (order?.total ?? null) ? {} : { total }),
    ...link("url"), ...link("trackingUrl"), ...words("currency"), ...(lines.length ? { lines } : {})
  };
}
