/** What came of an order: onto the shelf, held for the project that needs it, and put right when the first word was wrong. */
import { BenchError } from "../contract/index.js";
import type { OpParsed, OrderLine } from "../contract/index.js";
import { broughtSince, changeStock } from "../rules/stock.js";
import { convert, say, tidy } from "../rules/units.js";
import { SOME_SHOP, sameNameKey } from "../rules/words.js";
import { OLDEST_FIRST } from "../store/store.js";
import type { Tx } from "../store/store.js";
import type { ItemRow, OrderRow } from "../store/tables.js";
import { guessItem, isThatPart, nameKey } from "./resolve.js";
import { stockNote } from "./shelf.js";
import { giveToWaiting, receiveInto } from "./stock.js";
import { Views } from "./views.js";
import { list } from "./words.js";

type OrderInput = OpParsed<"save_order">;
type Received = NonNullable<OrderInput["received"]>[number];

/** Brings stock and lines in step with what came. `everything` is for a parcel nobody went through line by line. */
export function receive(tx: Tx, order: OrderRow, input: OrderInput, everything: boolean, notes: string[]): OrderLine[] {
  const told = totals(order, input.received ?? []);
  const checked = input.checked ?? tx.actor.kind === "person";
  const views = new Views(tx.store);
  let unseen = false;
  const lines = order.lines.map((line): OrderLine => {
    const total = told.get(line.id)?.quantity ?? (everything && told.size === 0 ? Math.max(line.quantity, line.received) : line.received);
    const more = tidy(total - line.received);
    if (more === 0) return line.received > 0 && (input.checked || (checked && told.has(line.id))) ? { ...line, counted: true } : line;
    if (more > 0 && !checked) unseen = true;
    const itemId = more > 0 ? bookIn(tx, views, order, line, more, told.get(line.id)?.location, checked, notes) : takeBack(tx, order, line, -more, notes);
    return { ...line, itemId, received: tidy(total), counted: checked };
  });
  if (checked && (input.checked || told.size > 0)) markCounted(tx, order, lines, notes);
  if (unseen) notes.push("The amounts are marked as not counted. Send checked: true if the person has seen what came.");
  return lines;
}

/** What an arrived order still lacks, apart from the lines somebody just gave a total for. */
export function sayMissing(order: OrderRow, input: OrderInput, notes: string[]): void {
  const told = totals(order, input.received ?? []);
  const missing = order.lines.filter((line) => line.received < line.quantity && !told.has(line.id));
  if (missing.length) notes.push(`Not booked in: ${list(missing.map((line) => `${say(line.quantity - line.received, line.unit)} of ${line.name}`))}. If more came, send \`received\` with the total.`);
}

/** The total somebody gave for each line. One item may be on several lines, so each time it is named the next one is meant. */
function totals(order: OrderRow, received: readonly Received[]): Map<string, Received> {
  const told = new Map<string, Received>();
  for (const part of received) {
    const key = sameNameKey(part.line);
    const byId = order.lines.filter((line) => line.id === part.line);
    const lines = byId.length ? byId : order.lines.filter((line) => line.itemId === part.line.toUpperCase() || nameKey(line) === key);
    if (lines.length === 0) throw new BenchError("not_found", `${order.id} has no line "${part.line}". Its lines are ${order.lines.map((line) => `${line.id}: ${line.name}`).join(", ") || "empty"}.`);
    const line = lines.find((candidate) => !told.has(candidate.id));
    if (!line) throw new BenchError("invalid", `Line ${lines[0]!.id} (${lines[0]!.name}) is named twice. Send one total for it.`);
    told.set(line.id, part);
  }
  return told;
}

function bookIn(tx: Tx, views: Views, order: OrderRow, line: OrderLine, amount: number, location: string | undefined, checked: boolean, notes: string[]): string {
  const need = tx.get("needs", line.needId);
  const item = shelve(tx, order, line, location, notes);
  const project = tx.get("projects", need?.projectId);
  const inUnit = convert(amount, line.unit, item.unit);
  if (inUnit === null) {
    notes.push(`${item.name} is kept in ${item.unit}, not ${line.unit}, so its stock was not changed. Count it.`);
  } else {
    const now = receiveInto(tx, item.id, inUnit, { checked, orderId: order.id, orderLine: line.id, projectId: need?.projectId ?? null, reason: order.supplier === SOME_SHOP ? SOME_SHOP : `Order from ${order.supplier}` });
    notes.push(stockNote({ item: now, shortBy: 0 }, `${say(inUnit, item.unit)} came`, "now"));
  }
  if (need) {
    // What the part was linked to may be gone. What only may be the part is not kept for it, so the person is asked.
    const itemId = tx.get("items", need.itemId)?.id ?? item.id;
    const held = itemId === item.id && !need.reusable && project?.archivedAt === null ? convert(amount, line.unit, need.unit) : null;
    // What is built in already needs none, so the rest of the parcel is for anybody.
    const setAside = held === null ? undefined : Math.max(need.setAside, Math.min(views.stillToUse({ ...need, itemId }), tidy(need.setAside + held)));
    tx.update("needs", need.id, { itemId, setAside });
  }
  return item.id;
}

/** Less came than was booked in. Whoever counted since saw what is really there. */
function takeBack(tx: Tx, order: OrderRow, line: OrderLine, amount: number, notes: string[]): string | null {
  const item = tx.get("items", line.itemId);
  if (!item) {
    notes.push(`${line.name} is no longer in stock, so only the order was changed. If you bring it back, count it.`);
    return line.itemId;
  }
  const inUnit = convert(amount, line.unit, item.unit);
  if (inUnit === null) {
    notes.push(`${item.name} is kept in ${item.unit}, not ${line.unit}, so its stock was not changed. Count it.`);
    return item.id;
  }
  // Whoever counted since saw what was there, with or without what is taken back now.
  const less = Math.min(inUnit, broughtSince(tx, item, order.id, line.id));
  if (less <= 0) {
    notes.push(`${item.name} was counted after this came, so its stock was left alone.`);
  } else {
    const need = tx.get("needs", line.needId);
    const { item: now, shortBy } = changeStock(tx, item.id, {
      kind: "lost", amount: less, reason: `Less came${from(order)} than was booked in`, projectId: need?.projectId ?? null, orderId: order.id, orderLine: line.id
    });
    notes.push(stockNote({ item: now, shortBy: 0 }, `${say(less, item.unit)} less than booked in`, "now") + (shortBy > 0 ? " Some was used already, so count it." : "")
      + (less < inUnit ? " The rest came before it was counted, so that was left alone." : ""));
    const there = need?.itemId === item.id && now.quantity !== null ? convert(now.quantity, now.unit, need.unit) : null;
    if (need && there !== null) tx.update("needs", need.id, { setAside: Math.min(need.setAside, there) });
  }
  return item.id;
}

/** Somebody has seen the parcel. Where nothing lay on the shelf before it, that is as good as a count. */
function markCounted(tx: Tx, order: OrderRow, lines: readonly OrderLine[], notes: string[]): void {
  const seen = lines.filter((line) => line.counted && line.received > 0);
  for (const itemId of new Set(seen.map((line) => line.itemId))) {
    const item = tx.get("items", itemId);
    if (!item || item.quantity === null || item.confidence === "counted") continue;
    const mine = seen.filter((line) => line.itemId === item.id);
    const [first] = tx.list("stock_events", { where: `"itemId" = ? AND "orderId" = ?`, params: [item.id, order.id], orderBy: OLDEST_FIRST });
    const wasEmpty = first !== undefined && (first.before === 0 || (first.before === null && (first.at === item.createdAt || first.priorLevel === "out")));
    if (!wasEmpty || item.quantity !== tidy(mine.reduce((sum, line) => sum + (convert(line.received, line.unit, item.unit) ?? 0), 0))) continue;
    changeStock(tx, item.id, { kind: "count", amount: item.quantity, reason: order.supplier === SOME_SHOP ? "Seen when it was put away" : `Seen in the parcel from ${order.supplier}`, orderId: order.id });
    const same = mine.every((line) => order.lines.some((before) => before.id === line.id && before.received === line.received));
    if (same) notes.push(`${item.name}: ${say(item.quantity, item.unit)}, now marked as counted.`);
  }
}

/** The shop, when somebody said which. */
const shopOf = (order: OrderRow): string | null => (order.supplier === SOME_SHOP ? null : order.supplier);
const from = (order: OrderRow): string => (shopOf(order) ? ` from ${order.supplier}` : "");

// ------------------------------------------------------------ things that are new in the workshop

/** The stock item an arriving line belongs to, made if the workshop never had one. */
function shelve(tx: Tx, order: OrderRow, line: OrderLine, location: string | undefined, notes: string[]): ItemRow {
  const guess = guessItem(tx, line.name);
  const need = tx.get("needs", line.needId);
  const known = tx.get("items", line.itemId) ?? (need && isThatPart(tx, line.name, need) ? tx.get("items", need.itemId) : undefined) ?? (guess?.sure ? guess.item : undefined);
  const unitCost = priceOfOne(order, line, known);
  if (known) {
    if (known.archivedAt !== null) notes.push(`${known.name} (${known.id}) was archived. It is back in stock.`);
    return tx.update("items", known.id, {
      location, supplier: known.supplier ?? shopOf(order), unitCost: unitCost ?? undefined, currency: unitCost === null ? undefined : order.currency, archivedAt: null
    });
  }
  const { like, kind, category } = likeWhat(tx, line);
  const added = tx.insert("items", {
    name: line.name, kind, category, quantity: null, unit: line.unit, level: null, confidence: "unverified", countedAt: null, location: location ?? null, lowAt: null, want: null,
    brand: null, model: null, specs: {}, tags: [], notes: null, url: null, supplier: shopOf(order), unitCost, currency: unitCost === null ? null : order.currency, photoIds: [], machine: null, archivedAt: null
  });
  if (like && (category || kind !== "part")) notes.push(`${added.name} (${added.id}) is new in stock. It is filed like ${like.name}: ${[kind, category].filter(Boolean).join(", ")}.`);
  else if (kind !== "part") notes.push(`${added.name} (${added.id}) is new in stock. It is filed as a ${kind}.`);
  giveToWaiting(tx, added, notes, line.needId);
  return added;
}

/**
 * A price is for one of the unit the thing is kept in: a kilo for 20 euros is 0.02 for each gram. One purchase
 * may be on several lines, such as one for each project, and its rounded shares only come right again together.
 */
function priceOfOne(order: OrderRow, line: OrderLine, item: ItemRow | undefined): number | null {
  if (line.price === null) return null;
  const isSame = (other: OrderLine): boolean => (item && other.itemId ? other.itemId === item.id : nameKey(other) === nameKey(line));
  let [price, amount] = [0, 0];
  for (const other of order.lines) {
    const inUnits = other.price !== null && (other.id === line.id || isSame(other)) ? convert(other.quantity, other.unit, item?.unit ?? line.unit) : null;
    if (!inUnits) continue;
    price += other.price!;
    amount += inUnits;
  }
  return amount > 0 ? tidy(price / amount) : null;
}

const MATERIAL_UNITS = new Set(["g", "kg", "mm", "cm", "m", "sheet", "spool"]);

/** What a new thing is, judged by what is most like it in stock, or else by the unit it comes in. */
function likeWhat(tx: Tx, line: OrderLine): Pick<ItemRow, "kind" | "category"> & { like?: ItemRow } {
  const said = nouns(line);
  let best = 0.5;
  let alike: ItemRow[] = [];
  for (const item of tx.rows("items").values()) {
    if (item.kind === "machine" || convert(1, line.unit, item.unit) === null) continue;
    const words = nouns(item);
    const shared = said.filter((word) => words.some((other) => other === word || other === `${word}s` || word === `${other}s`)).length;
    const score = (2 * shared) / (said.length + words.length);
    if (shared === 0 || score < best) continue;
    alike = score > best ? [item] : [...alike, item];
    best = score;
  }
  const [like] = alike;
  if (like && alike.every((item) => item.kind === like.kind && item.category === like.category)) return { like, kind: like.kind, category: like.category };
  return { kind: MATERIAL_UNITS.has(line.unit) ? "material" : "part", category: null };
}

/** The words of a name without its sizes. */
const nouns = (row: { name: string }): string[] => nameKey(row).split(" ").filter((word) => !/\d/u.test(word));
