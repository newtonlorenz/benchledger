/** The stock ledger. Every change in quantity is an event, and events are what undo reverses. */
import type { Confidence, StockEventKind, StockStatus } from "../contract/index.js";
import type { ItemRow, StockEventRow } from "../store/tables.js";
import type { Tx } from "../store/store.js";
import { BenchError } from "../contract/index.js";
import { convert, tidy } from "./units.js";

export interface StockChange {
  kind: Exclude<StockEventKind, "reversal">;
  /** The whole amount for `count` and `estimate`; the amount moved, always positive, for the rest. */
  amount: number;
  /** For `receive`: whether anyone looked. */
  confidence?: Confidence;
  reason?: string | null;
  projectId?: string | null;
  runId?: string | null;
  orderId?: string | null;
  orderLine?: string | null;
  at?: string;
}

export interface StockOutcome {
  item: ItemRow;
  /** Set when more was used than the record said was there. */
  shortBy: number;
}

const RANK: Record<Confidence, number> = { counted: 2, estimated: 1, unverified: 0 };
const weaker = (a: Confidence, b: Confidence): Confidence => (RANK[a] <= RANK[b] ? a : b);

export function changeStock(tx: Tx, itemId: string, change: StockChange): StockOutcome {
  // Something given back is there again, even if the item itself was removed since and may come back.
  const item = tx.get("items", itemId, { includeDeleted: change.kind === "return" });
  if (!item) throw new BenchError("not_found", `Nothing in stock has the code ${itemId}.`);
  const before = item.quantity;
  const at = change.at ?? tx.at;
  let after: number | null;
  let confidence = item.confidence;
  let countedAt = item.countedAt;
  let shortBy = 0;

  if (isCount(change)) {
    after = change.amount;
    confidence = change.kind === "count" ? "counted" : "estimated";
    countedAt = change.kind === "count" ? at : null;
  } else if (change.kind === "add" || change.kind === "receive") {
    after = tidy((before ?? 0) + change.amount);
    confidence = withMore(tx, item, change.confidence);
    if (confidence === "counted" && countedAt === null) countedAt = at;
  } else if (before === null) {
    // Nobody ever counted these, so moving some says nothing about how many there are.
    after = null;
  } else if (change.kind === "return") {
    after = tidy(before + change.amount);
  } else {
    shortBy = Math.max(0, tidy(change.amount - before));
    after = Math.max(0, tidy(before - change.amount));
    if (shortBy > 0) confidence = "unverified";
  }

  record(tx, item, {
    at, kind: change.kind, after, delta: after === null ? (change.kind === "return" ? change.amount : -change.amount) : tidy(after - (before ?? 0)),
    reason: change.reason ?? null, projectId: change.projectId ?? null, runId: change.runId ?? null, orderId: change.orderId ?? null, orderLine: change.orderLine ?? null
  });
  const next = tx.update("items", itemId, { quantity: after, confidence, countedAt, level: after === null ? item.level : null }, { ledger: true });
  return { item: next, shortBy };
}

/** How sure the total is once more has been added. */
function withMore(tx: Tx, item: ItemRow, added: Confidence | undefined): Confidence {
  const { quantity, confidence } = item;
  const incoming = added ?? (quantity === null ? "estimated" : confidence);
  // What was made in this same change, or is known to be used up, had nothing before. Anything else without a number has an unknown amount on the shelf.
  if (quantity === null) return tx.isNew(item.id) || item.level === "out" ? incoming : weaker(incoming, "estimated");
  if (quantity === 0) return incoming;
  // Adding uncounted pieces to counted ones makes the total a fair estimate, not a mystery.
  return confidence !== "unverified" && incoming === "unverified" ? "estimated" : weaker(confidence, incoming);
}

type Recorded = Pick<StockEventRow, "at" | "kind" | "after" | "delta" | "reason" | "projectId" | "runId" | "orderId" | "orderLine"> & { reverses?: string };

function record(tx: Tx, item: ItemRow, event: Recorded): void {
  tx.insert("stock_events", {
    ...event, itemId: item.id, before: item.quantity, priorConfidence: item.confidence, priorCountedAt: item.countedAt, priorLevel: item.level, unit: item.unit, actor: tx.actor
  });
}

// ------------------------------------------------------------ taking back

/** What happened to an amount. Null is where it was given up for a rough level or another unit, which leaves no event. */
type Entry = StockEventRow | null;

/** These say how much there is, or that nobody knows. The other kinds say how much it changed. */
const isCount = (entry: { kind: StockEventKind } | null): boolean => entry === null || entry.kind === "count" || entry.kind === "estimate";

/** Whatever happened to an item's amount, oldest first. */
function history(tx: Tx, item: ItemRow): Entry[] {
  const events = tx.list("stock_events", { where: `"itemId" = ?`, params: [item.id], orderBy: "CAST(substr(id, 3) AS INTEGER)" });
  const numberOf = (event: StockEventRow): number => Number(event.id.slice(2));
  const places = tx.givenUp(item.id).map((place) => events.filter((event) => numberOf(event) < place).length);
  return [...events, null].flatMap((event, place): Entry[] => [...places.filter((at) => at === place).map(() => null), ...(event ? [event] : [])]);
}

/** What still counts. Leaves out undos and what they took back. */
export function standing<T extends Pick<StockEventRow, "id" | "kind" | "reverses">>(entries: readonly (T | null)[]): (T | null)[] {
  const takenBack = new Set<string>();
  for (const entry of [...entries].reverse()) if (entry?.reverses && !takenBack.has(entry.id)) takenBack.add(entry.reverses);
  return entries.filter((entry) => entry === null || (entry.kind !== "reversal" && !takenBack.has(entry.id)));
}

const since = (entries: readonly Entry[], event: StockEventRow): Entry[] => standing(entries.slice(entries.findIndex((entry) => entry?.id === event.id) + 1));

/** Whoever said later how much there is saw what was really there, with or without this change. */
const isSettled = (item: ItemRow, later: readonly Entry[]): boolean => later.some((entry) => isCount(entry) && (entry !== null || item.quantity !== null));

/** What the entries that count come to in this unit. Null when that is not known. */
function total(entries: readonly Entry[], counting: readonly Entry[], unit: string): number | null {
  const first = entries.find((entry) => entry !== null);
  let amount = first?.before == null ? null : convert(first.before, first.unit, unit);
  for (const entry of counting) {
    const moved = entry && convert(entry.delta, entry.unit, unit);
    if (entry === null || isCount(entry)) amount = entry?.after == null ? null : convert(entry.after, entry.unit, unit);
    else if (amount !== null || entry.kind === "add" || entry.kind === "receive") amount = moved === null ? null : tidy((amount ?? 0) + moved);
  }
  return amount;
}

const changedSince = (item: ItemRow): BenchError =>
  new BenchError("conflict", `${item.name} has no exact amount any more, so this cannot change it. Count it instead.`, { id: item.id });
const belowZero = (item: ItemRow): BenchError => new BenchError("conflict", `Undoing this would leave less than zero of ${item.name}. Set the right amount instead.`, { id: item.id });

/** Takes back one event's effect without disturbing anything recorded since. Returns a sentence when that is not all there is to say. */
export function reverseStock(tx: Tx, eventId: string): string | undefined {
  const event = tx.get("stock_events", eventId);
  // The amount of a removed item goes on being right, because the item may come back.
  const item = event && tx.get("items", event.itemId, { includeDeleted: true });
  if (!event || !item) return undefined;
  const entries = history(tx, item);
  const later = since(entries, event);
  const recounted = isSettled(item, later);
  if (!recounted && later.includes(null)) throw changedSince(item);
  const next = recounted ? {} : without(event, item, entries);
  const after = next.quantity === undefined ? item.quantity : next.quantity;
  record(tx, item, {
    at: tx.at, kind: "reversal", after, reason: `Undone: ${describeEvent(event)}`,
    delta: item.quantity === null && after === null ? (convert(-event.delta, event.unit, item.unit) ?? 0) : tidy((after ?? 0) - (item.quantity ?? 0)),
    projectId: event.projectId, runId: event.runId, orderId: event.orderId, orderLine: event.orderLine, reverses: event.id
  });
  tx.update("items", item.id, next, { ledger: true });
  if (recounted) return `${item.name} was counted after that, so its amount was left alone`;
  return item.deletedAt === null ? undefined : `${item.name} itself is still removed from stock`;
}

/** The event that first gave an amount where only a rough level was known. */
const firstKnown = (entries: readonly Entry[]): StockEventRow | undefined => entries.slice(entries.lastIndexOf(null) + 1).find((entry): entry is StockEventRow => entry !== null && entry.before === null && entry.after !== null);

/** The item as it was before an event, when nobody knew the amount. */
const unknown = (event: StockEventRow) => ({ quantity: null, level: event.priorLevel, confidence: event.priorConfidence, countedAt: event.priorCountedAt });

/** The item as it would be without this event. */
function without(event: StockEventRow, item: ItemRow, entries: readonly Entry[]): Partial<Pick<ItemRow, "quantity" | "confidence" | "countedAt" | "level">> {
  const counting = standing(entries);
  const left = standing([...entries, { ...event, id: "", kind: "reversal", reverses: event.id }]);
  const now = total(entries, counting, item.unit);
  const then = total(entries, left, item.unit);
  if (item.quantity === null && then === null) return {};
  const place = entries.findIndex((entry) => entry?.id === event.id);
  // Not so when something was recorded since, or when what the amount rested on was taken back.
  const before = standing(entries.slice(0, place));
  const isBackThere = left.length === before.length && left.every((entry, index) => entry === before[index]);
  const was = event.before === null ? null : convert(event.before, event.unit, item.unit);
  if (then === null) {
    if (was !== null && isBackThere) throw changedSince(item);
    return unknown(event.before === null ? event : (firstKnown(entries) ?? event));
  }
  const quantity = now === null || item.quantity === null ? then : tidy(item.quantity + then - now);
  if (quantity < 0) throw belowZero(item);

  if (isBackThere && quantity === was) return { quantity, level: null, confidence: event.priorConfidence, countedAt: event.priorCountedAt };
  // The amount is only as good as the count it now starts from.
  const start = left.findLast(isCount);
  if (start === counting.findLast(isCount)) return { quantity, level: null };
  const [sure, countedAt] = start === undefined ? [event.priorConfidence, event.priorCountedAt] : start?.kind === "count" ? (["counted", start.at] as const) : (["estimated", null] as const);
  return { quantity, level: null, confidence: weaker(since(entries, event).length === 0 ? event.priorConfidence : item.confidence, sure), countedAt };
}

/** After a level or a unit was taken back: what was used, or taken back, in the meantime counts as well. */
export function settleStock(tx: Tx, itemId: string): void {
  const item = tx.get("items", itemId);
  const entries = item ? history(tx, item) : [];
  if (!item || !entries.some((entry) => entry !== null)) return;
  const counting = standing(entries);
  const amount = total(entries, counting, item.unit);
  // Smaller differences come from rounding between units.
  if (amount === item.quantity || (amount !== null && item.quantity !== null && Math.abs(amount - item.quantity) <= Math.max(1e-3, amount * 1e-5))) return;
  if (amount !== null && amount < 0) throw belowZero(item);
  const first = firstKnown(entries);
  // Pieces cannot be turned into packs.
  const lost = counting.slice(counting.lastIndexOf(null) + 1).some((entry) => entry !== null && entry.after !== null && convert(1, entry.unit, item.unit) === null);
  if (amount === null && (lost || !first)) throw changedSince(item);
  const known = item.quantity === null ? { quantity: amount, level: null, confidence: "estimated" as const, countedAt: null } : { quantity: amount };
  tx.update("items", item.id, amount === null ? unknown(first!) : known, { ledger: true });
}

function describeEvent(event: StockEventRow): string {
  const names: Record<StockEventKind, string> = {
    count: "a count", estimate: "an estimate", add: "an addition", use: "a use", receive: "a delivery", return: "a return", lost: "a loss", reversal: "an undo"
  };
  return names[event.kind];
}

/** What an event moved, in the unit the item has now. */
const movedBy = (item: Pick<ItemRow, "unit">, entries: readonly (Pick<StockEventRow, "delta" | "unit"> | null)[]): number => tidy(entries.reduce((sum, entry) => sum + ((entry && convert(entry.delta, entry.unit, item.unit)) ?? 0), 0));

/** What happened after somebody last looked at the shelf. Whatever came or went before that is in the amount they saw. */
function sinceLook(tx: Tx, item: ItemRow, isLook: (entry: Entry) => boolean = () => true): Entry[] {
  const entries = standing(history(tx, item));
  return entries.slice(entries.findLastIndex((entry) => isCount(entry) && (entry !== null || item.quantity !== null) && isLook(entry)) + 1);
}

/** How much of what a line of an order brought came after the last look. Seeing the parcel itself is no such look. */
export const broughtSince = (tx: Tx, item: ItemRow, orderId: string, orderLine: string): number =>
  movedBy(item, sinceLook(tx, item, (entry) => entry?.orderId !== orderId).filter((entry) => entry?.orderId === orderId && entry.orderLine === orderLine));

/** What came or went after the count an amount goes back to, in the unit the item has now. `events` are all it ever had, in the order they were recorded. */
export function movedSinceCount(item: { countedAt: string; unit: string }, events: readonly Pick<StockEventRow, "id" | "at" | "kind" | "delta" | "unit" | "reverses">[]): number {
  // One save can count something and then use some of it, all at the same time. What stands behind the count came after it.
  const count = standing(events).findLast((event) => event?.kind === "count" && event.at === item.countedAt);
  // Without a count of its own it was seen when it arrived, and then the whole parcel was.
  return movedBy(item, count ? events.slice(events.indexOf(count) + 1) : events.filter((event) => event.at > item.countedAt));
}

/** The last time somebody said how much there is, from a count or a look. */
export const lastSeen = (tx: Tx, item: ItemRow): StockEventRow | undefined => standing(history(tx, item)).findLast((entry): entry is StockEventRow => entry !== null && isCount(entry));

export interface RunUse {
  /** In the item's unit. Never more than was there to take. */
  amount: number;
  /** The part of it that was taken after the last look at the shelf. The rest is in what was seen, so it cannot go back. */
  open: number;
}

/** What a run has taken out of stock and not given back, by item code. */
export function takenByRun(tx: Tx, runId: string): Map<string, RunUse> {
  const events = standing(tx.list("stock_events", { where: `"runId" = ?`, params: [runId] }));
  const taken = new Map<string, RunUse>();
  for (const itemId of new Set(events.map((event) => event!.itemId))) {
    const item = tx.get("items", itemId, { includeDeleted: true });
    if (!item) continue;
    const open = sinceLook(tx, item).filter((entry) => entry?.runId === runId);
    taken.set(itemId, { amount: tidy(-movedBy(item, events.filter((event) => event!.itemId === itemId))), open: tidy(-movedBy(item, open)) });
  }
  return taken;
}

export function stockStatus(item: Pick<ItemRow, "kind" | "quantity" | "level" | "lowAt">, onOrder: number): StockStatus {
  const { quantity, level, lowAt, kind } = item;
  if (quantity === null) {
    if (level === "plenty") return "in_stock";
    if (level === "low") return "low";
    if (level === "out") return onOrder > 0 ? "on_order" : "out";
    if (kind === "machine" || kind === "tool") return "in_stock";
    return onOrder > 0 ? "on_order" : "unknown";
  }
  if (quantity <= 0) return onOrder > 0 ? "on_order" : "out";
  return lowAt !== null && quantity < lowAt ? "low" : "in_stock";
}
