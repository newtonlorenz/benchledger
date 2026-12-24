/** Orders the maker placed. BenchLedger never buys anything. */
import { BenchError } from "../contract/index.js";
import type { Need, OpParsed, OrderLine, OrderStatus } from "../contract/index.js";
import { closest, maybeSame, sameThing } from "../rules/match.js";
import { convert, normalUnit, say, tidy } from "../rules/units.js";
import { SOME_SHOP, sameNameKey } from "../rules/words.js";
import type { Tx } from "../store/store.js";
import type { ItemRow, NeedRow, OrderRow } from "../store/tables.js";
import { receive, sayMissing } from "./arrivals.js";
import type { Handler } from "./context.js";
import { saveNeeds } from "./projects.js";
import { guessItem, isThatPart, linkTo, nameKey, resolve } from "./resolve.js";
import { letGo } from "./stock.js";
import { settlePart } from "./tasks.js";
import { Views, readSettings } from "./views.js";

type OrderInput = OpParsed<"save_order">;

export const save_order: Handler<"save_order"> = (ctx, input) => {
  const notes: string[] = [];
  const row = ctx.write((tx) => {
    const existing = findOrder(tx, input, notes);
    if (!existing && !input.supplier) throw new BenchError("invalid", "A new order needs a supplier.");
    if (existing?.status === "arrived" && input.status && input.status !== "arrived") {
      throw new BenchError("conflict", `${existing.id} has already arrived and its parts are in stock. Undo that change instead.`);
    }
    const planned = input.lines ? mergeLines(tx, existing?.lines ?? [], input.lines, notes) : (existing?.lines ?? []);
    const details = {
      supplier: input.supplier, number: input.number, orderedAt: input.orderedAt, expectedAt: input.expectedAt, url: input.url, trackingUrl: input.trackingUrl,
      total: input.total, shipping: input.shipping, currency: input.currency, note: input.note
    };
    const order = existing
      ? tx.update("orders", existing.id, { ...details, lines: planned }, { ifRev: input.ifRev })
      : tx.insert("orders", {
          supplier: input.supplier!, number: input.number ?? null, status: "ordered", orderedAt: input.orderedAt ?? tx.at, expectedAt: input.expectedAt ?? null, arrivedAt: null,
          url: input.url ?? null, trackingUrl: input.trackingUrl ?? null, total: input.total ?? null, shipping: input.shipping ?? null,
          currency: input.currency ?? (input.total != null || planned.some((line) => line.price !== null) ? readSettings(tx.store).currency : null), lines: planned, note: input.note ?? null
        });
    // Somebody who has seen all of it has it, also when nobody says that it arrived.
    const here = input.checked === true && !input.status && !input.received && order.status !== "cancelled" && order.lines.every((line) => line.received === 0);
    const wanted = here ? "arrived" : input.status;
    const received = receive(tx, order, input, wanted === "arrived" && order.status !== "arrived", notes);
    const complete = received.length > 0 && received.every((line) => line.received >= line.quantity);
    const status: OrderStatus = wanted ?? (input.received && complete ? "arrived" : order.status);
    const saved = tx.update("orders", order.id, { lines: received, status, arrivedAt: status === "arrived" ? (order.arrivedAt ?? tx.at) : null });
    // Whoever orders a part has chosen it. What was asked about it after that still waits for its answer.
    const wasFor = new Map(existing?.lines.map((line) => [line.id, line.needId]));
    if (status !== "cancelled") for (const line of saved.lines) if (line.needId !== wasFor.get(line.id)) settlePart(tx, line.needId, line.name, notes);
    if (status === "cancelled") for (const line of saved.lines) letGo(tx, line.itemId);
    if (status === "arrived" && (input.status || input.received || input.lines)) sayMissing(saved, input, notes);
    const projects = new Set(saved.lines.flatMap((line) => tx.get("needs", line.needId)?.projectId ?? []));
    tx.say(describe(existing, saved, input), { projectId: projects.size === 1 ? [...projects][0]! : null, refs: [saved.id] });
    return saved;
  });
  return { order: new Views(ctx.store).order(row), notes };
};

/** The order meant: by code, or the same supplier and order number, so reading an email twice adds nothing. */
function findOrder(tx: Tx, input: OrderInput, notes: string[]): OrderRow | undefined {
  if (input.order) return tx.list("orders").find((order) => order.number !== null && order.number === input.order) ?? resolve(tx, "orders", input.order);
  if (!input.number || !input.supplier) return undefined;
  const twin = tx.list("orders").find((order) => order.number === input.number && sameNameKey(order.supplier) === sameNameKey(input.supplier!));
  if (twin) notes.push(`Updated ${twin.id}, which already has that order number.`);
  return twin;
}

function mergeLines(tx: Tx, current: readonly OrderLine[], inputs: NonNullable<OrderInput["lines"]>, notes: string[]): OrderLine[] {
  const lines = [...current];
  // A cart may list one thing twice, and two projects may each order it. Each line sent is a line of its own.
  const settled = new Set<string>();
  const partsOf = partsLists(tx);
  // What this order put on a parts list, because no part there was it.
  const fresh: NeedRow[] = [];
  let next = lines.reduce((most, line) => Math.max(most, Number(line.id) || 0), 0) + 1;
  for (const input of inputs) {
    const itemId = linkTo(tx, "items", input.item);
    const needId = (input.remove ? undefined : askedFor(tx, input, itemId, current, fresh, notes)) ?? linkTo(tx, "needs", input.need);
    const need = tx.get("needs", needId);
    const label = input.name ?? need?.name ?? tx.get("items", itemId)?.name;
    const key = label === undefined ? undefined : sameNameKey(label);
    // What only may be a part comes for it, and is still a thing of its own.
    const isPart = need !== undefined && (Boolean(input.need) || isThatPart(tx, label ?? "", need));
    const isMeant = (line: OrderLine): boolean =>
      isPart && line.needId ? line.needId === needId : itemId && line.itemId ? line.itemId === itemId : nameKey(line) === key;
    const at = lines.findIndex((line) => (input.id !== undefined ? line.id === input.id : !settled.has(line.id) && isMeant(line)));
    if (input.id !== undefined && at < 0) throw new BenchError("not_found", `This order has no line ${input.id}.`);
    const came = at >= 0 && lines[at]!.received > 0 ? lines[at]! : undefined;
    // What a line brought is on the shelf, so the line cannot become something else over it.
    if (came && (input.remove || (itemId !== undefined && itemId !== came.itemId) || (needId !== undefined && needId !== came.needId) || (input.unit && normalUnit(input.unit) !== came.unit))) {
      throw new BenchError("conflict", `${say(came.received, came.unit)} of ${came.name} is in stock already. Send received with line ${came.id} and quantity 0 first, then change the line and send what came again.`);
    }
    if (input.remove) {
      if (at >= 0) lines.splice(at, 1);
      continue;
    }
    if (at >= 0) {
      const line = lines[at]!;
      settled.add(line.id);
      lines[at] = {
        ...line, name: input.name ?? line.name, itemId: itemId === undefined ? line.itemId : itemId, needId: needId === undefined ? line.needId : needId, quantity: input.quantity ?? line.quantity,
        unit: input.unit ? normalUnit(input.unit) : line.unit, price: input.price === undefined ? line.price : input.price
      };
      continue;
    }
    if (label === undefined) throw new BenchError("invalid", "Each order line needs a name, a stock item or a parts-list line.");
    const own = isPart ? need.itemId : null;
    const guess = itemId === undefined ? (own ?? sure(guessItem(tx, label))) : itemId;
    const item = tx.get("items", guess);
    const part = need ?? (input.need === undefined ? partFor(tx, label, item, lines, partsOf, notes) : undefined);
    const unit = input.unit ? normalUnit(input.unit) : (part?.unit ?? item?.unit ?? "pcs");
    lines.push({
      id: String(next), name: label, itemId: item?.id ?? (need ? own : part?.itemId) ?? null, needId: part?.id ?? null, quantity: input.quantity ?? amountFor(tx, label, unit, part, item, partsOf, notes),
      unit, received: 0, price: input.price ?? null
    });
    settled.add(String(next));
    next += 1;
  }
  sayStillToBuy(tx, fresh, lines, partsOf, notes);
  return lines;
}

/** The part of the project somebody chose for a line. What no part of it is, or may be, goes on its list, so that one Undo takes back both. */
function askedFor(tx: Tx, input: NonNullable<OrderInput["lines"]>[number], itemId: string | null | undefined, lines: readonly OrderLine[], fresh: NeedRow[], notes: string[]): string | undefined {
  if (input.project === undefined || input.need) return undefined;
  const project = resolve(tx, "projects", input.project);
  const label = input.name ?? tx.get("items", itemId)?.name ?? lines.find((line) => line.id === input.id)?.name;
  if (label === undefined) throw new BenchError("invalid", "Each order line needs a name, a stock item or a parts-list line.");
  const parts = tx.list("needs", { where: `"projectId" = ?`, params: [project.id] });
  const named = parts.find((need) => nameKey(need) === sameNameKey(label));
  if (named) return named.id;
  const linked = itemId ? parts.filter((need) => need.itemId === itemId) : [];
  // `need: null` is somebody's word that it is none of them.
  const known = input.need === null ? undefined : linked.length === 1 ? linked[0] : closest(label, parts)?.thing;
  if (known) {
    notes.push(`"${label}" is on its way as ${known.name} for ${project.name} (${known.id}).`);
    return known.id;
  }
  const [added] = saveNeeds(tx, project.id, [{ name: label, quantity: input.quantity, unit: input.unit, item: itemId ?? undefined }], false, notes);
  notes.push(`${label} is on the parts list of ${project.name} now.`);
  if (input.need !== null) fresh.push(added!);
  return added!.id;
}

/** What stays on the shopping list is bought as well, so whoever ordered it under another name hears about it. */
function sayStillToBuy(tx: Tx, fresh: readonly NeedRow[], lines: readonly OrderLine[], partsOf: PartsOf, notes: string[]): void {
  const settled = new Set([...fresh.map((need) => need.id), ...lines.map((line) => line.needId)]);
  for (const projectId of new Set(fresh.map((need) => need.projectId))) {
    const open = partsOf(projectId).filter((need) => need.state === "buy" && need.short > 0 && !settled.has(need.id));
    if (open.length === 0) continue;
    const named = open.slice(0, 5).map((need) => `${need.name} (${need.id})`).join(", ");
    notes.push(`${tx.get("projects", projectId)!.name} still has to buy ${named}${open.length > 5 ? ` and ${open.length - 5} more` : ""}. If ${fresh.map((need) => need.id).join(" or ")} is one of these, send its order line again with \`need\` and remove it from the parts list, or it is bought twice.`);
  }
}

type PartsOf = (projectId: string) => readonly Need[];

/** The parts lists as they stand before this order, each worked out once however many lines ask. */
function partsLists(tx: Tx): PartsOf {
  const views = new Views(tx.store);
  const known = new Map<string, Need[]>();
  return (projectId) => {
    const parts = known.get(projectId) ?? views.needs(projectId);
    known.set(projectId, parts);
    return parts;
  };
}

/** How many, when nobody said: what the project still lacks, in whole packs, else what the shopping list says, else one. */
function amountFor(tx: Tx, name: string, unit: string, part: NeedRow | undefined, item: ItemRow | undefined, partsOf: PartsOf, notes: string[]): number {
  const short = part && partsOf(part.projectId).find((need) => need.id === part.id)?.short;
  const lacks = part ? short || part.quantity : 0;
  // The price is for the pack, so the amount has to be as well.
  const pack = part && (part.offers.find((offer) => offer.chosen) ?? (part.offers.length === 1 ? part.offers[0] : undefined))?.packSize;
  const whole = pack ? tidy(Math.ceil(tidy(lacks / pack)) * pack) : lacks;
  const missing = part ? convert(whole, part.unit, unit) : null;
  const wanted = !part && item?.want ? convert(item.want, item.unit, unit) : null;
  const amount = missing ?? wanted ?? 1;
  const why = missing !== null ? `what the parts list of ${tx.get("projects", part!.projectId)?.name} ${short ? "is missing" : "asks for"}${whole > lacks ? ", in whole packs" : ""}: ` : wanted !== null ? "what the shopping list says: " : "";
  notes.push(`No amount was given for ${name}, so this is ${why}${say(amount, unit)}.`);
  return amount;
}

/** The part a project is still short of that this line clearly is, so an order clears the shopping list by itself. */
function partFor(tx: Tx, label: string, item: ItemRow | undefined, lines: readonly OrderLine[], partsOf: PartsOf, notes: string[]): NeedRow | undefined {
  const projects = tx.rows("projects");
  const taken = new Set(lines.map((line) => line.needId));
  const live = [...projects.values()].filter((project) => project.archivedAt === null && project.stage !== "done");
  const missing = live.flatMap((project) => partsOf(project.id)).filter((need) => need.state === "buy" && need.short > 0 && !taken.has(need.id));
  const said = sameNameKey(label);
  const same = missing.filter((need) => nameKey(need) === said || sameThing(need.name, label) || (item !== undefined && need.itemId === item.id));
  const place = (need: Need): string => `${need.name} for ${projects.get(need.projectId)?.name} (${need.id})`;
  if (same.length === 1) {
    notes.push(`"${label}" is on its way as ${place(same[0]!)}.`);
    return tx.get("needs", same[0]!.id);
  }
  if (same.length > 1) {
    notes.push(`"${label}" could be ${same.map(place).join(" or ")}. Say which with \`need\`, or send one line for each.`);
    return undefined;
  }
  const holds = (whole: string, part: string): boolean => part.split(" ").length > 1 && part.split(" ").every((word) => ` ${whole} `.includes(` ${word} `));
  const near = missing.filter((need) => holds(said, nameKey(need)) || holds(nameKey(need), said) || maybeSame(need.name, label));
  if (near.length) notes.push(`"${label}" may be ${near.slice(0, 3).map(place).join(" or ")}. If so, send this line again with \`need\`.`);
  return undefined;
}

const sure = (guess: ReturnType<typeof guessItem>): string | null => (guess?.sure ? guess.item.id : null);

/** For the history and for Undo, so it names the things: "Got 2 m of silicone cord and 1 more from Bolt and Barrow". */
function describe(before: OrderRow | undefined, order: OrderRow, input: OrderInput): string {
  const inShop = order.supplier === SOME_SHOP;
  const from = inShop ? "" : ` from ${order.supplier}`;
  const name = inShop ? "what was bought in a shop" : `the ${order.supplier} order`;
  const had = new Map(before?.lines.map((line) => [line.id, line.received]));
  const came = order.lines.map((line) => ({ ...line, quantity: line.received - (had.get(line.id) ?? 0) })).filter((line) => line.quantity > 0);
  if (order.status === "arrived" && before?.status !== "arrived") return came.length ? `Got ${things(came)}${from}` : `Marked ${name} as arrived`;
  if (before?.status === "arrived" && (input.received || input.checked)) {
    const same = order.lines.every((line) => line.received === had.get(line.id));
    return same ? `Counted what came${from}` : `Corrected what came${from}`;
  }
  if (input.received) return came.length ? `Got ${things(came)}${from}, more to come` : `Corrected what came${from}`;
  if (!before) return order.lines.length ? `Ordered ${things(order.lines)}${from}` : `Wrote down an order${from}`;
  if (before.status !== order.status) return order.status === "shipped" ? `Marked ${name} as shipped` : order.status === "cancelled" ? `Cancelled ${name}` : `Marked ${name} as ordered`;
  return `Updated ${name}`;
}

/** The first thing with its amount, and how many more there are. */
const things = ([first, ...more]: readonly OrderLine[]): string => `${say(first!.quantity, first!.unit)} of ${first!.name}${more.length ? ` and ${more.length} more` : ""}`;
