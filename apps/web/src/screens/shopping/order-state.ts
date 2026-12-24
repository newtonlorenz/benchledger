/** Where an order stands, in words. */
import type { Order, OrderLine } from "@benchledger/core/contract";
import { say } from "../../kit/index.js";
import { list, tidy } from "./purchases.js";

/** What is still to come: 2 of 5 may be here already. */
export const outstanding = (order: Order): Order["lines"] => (isOpen(order) ? order.lines.filter((line) => line.received < line.quantity) : []);
export const isOpen = (order: Order): boolean => order.status === "ordered" || order.status === "shipped";
export const stillToCome = (line: OrderLine): number => tidy(line.quantity - line.received);
/** Somebody said that it did not all come. */
export const cameInPart = (order: Order): boolean => isOpen(order) && order.lines.some((line) => line.received > 0);
/** What came of an order that is over, without anybody having counted it. */
export const notCounted = (order: Order): Order["lines"] => (order.status === "arrived" ? order.lines.filter((line) => line.received > 0 && !line.counted) : []);
/** The things that came and are among those without a place, each once. */
export const homelessIn = (order: Order, homeless: ReadonlySet<string>): string[] => [...new Set(order.lines.flatMap((line) => (line.received > 0 && line.itemId && homeless.has(line.itemId) ? [line.itemId] : [])))];
/** Bought and brought home in one go, so nobody ever waited for it. */
export const isFromAShop = (order: Order): boolean => order.arrivedAt !== null && order.arrivedAt === order.orderedAt;

const awayAt = (order: Order, now: number): number => (order.expectedAt === null ? Infinity : say.daysAway(order.expectedAt, new Date(now)));
export const isDue = (order: Order, now: number): boolean => isOpen(order) && awayAt(order, now) <= 0;

/** "tomorrow", "3 days late", or what else is known. */
export function sayWhen(order: Order, now: number): string {
  if (order.expectedAt) return say.due(order.expectedAt, new Date(now));
  if (cameInPart(order)) return "not all of it came";
  return order.status === "shipped" ? "shipped" : order.orderedAt ? `ordered ${say.ago(order.orderedAt, new Date(now))}` : "ordered";
}

/** The line at the top of the list for whoever holds a parcel, and where it leads. The open orders come with the next one first. */
export function comingLine(open: readonly Order[], now: number): { said: string; href: string } | null {
  const due = open.filter((order) => isDue(order, now));
  const [first] = due.length ? due : open;
  if (!first) return null;
  const several = "#on-its-way";
  if (due.length > 1) return { said: `${due.length} orders should be here by now`, href: several };
  const away = awayAt(first, now);
  const when = away === Infinity ? null : say.due(first.expectedAt!, new Date(now));
  if (due.length === 0 && open.length > 1) return { said: `${open.length} orders on the way${when ? `, the next one ${when}` : ""}`, href: several };
  const said = cameInPart(first) && !when ? `Not all of the ${first.supplier} order came` : away < 0 ? `The ${first.supplier} order is ${when}` : when ? `The ${first.supplier} order should come ${when}` : `The ${first.supplier} order is on its way`;
  return { said, href: `/shopping/${first.id}` };
}

/** The page of an order starts with this. */
export function standing(order: Order, now: number): string {
  if (order.status === "cancelled") return "Cancelled. Nothing more is coming.";
  if (order.status === "arrived") return `${isFromAShop(order) ? "Bought" : "Came"} ${say.ago(order.arrivedAt ?? order.updatedAt, new Date(now))}.`;
  if (cameInPart(order)) {
    const left = outstanding(order);
    return `Still missing: ${left.length > 2 ? say.plural(left.length, "thing") : list(left.map((line) => `${say.amount(stillToCome(line), line.unit)} of ${line.name}`))}.`;
  }
  const away = awayAt(order, now);
  if (away === Infinity) return order.status === "shipped" ? "On its way, without a delivery date." : "Ordered, without a delivery date.";
  const when = say.due(order.expectedAt!, new Date(now));
  return away < 0 ? `It is ${when}.` : `It should ${away === 0 ? "be here" : "arrive"} ${when}.`;
}

export const sayCounted = (order: Order): string => `The amounts from ${order.supplier} are counted`;

const SHOWN = 2;

/**
 * "Desoldering braid: 1 pc in stock." The workshop answers with a note for each shelf it changed.
 * Its other notes hold codes and are meant for assistants, except when something has to be counted or was counted since.
 */
export function inStock(notes: readonly string[]): string | null {
  const said = notes.flatMap((note) => {
    const [, name, more, how, now] = /^(.+): (.+) (came|less than booked in), (\S+ \S+) now\b/u.exec(note) ?? [];
    if (!name) return / (?:count it|left alone)\.$/iu.test(note) ? [note.replace(/\.$/u, "")] : [];
    return [how === "came" && more !== now ? `${name}: ${more} came, ${now} in stock` : `${name}: ${now} in stock`];
  });
  if (said.length === 0) return null;
  const rest = said.length - SHOWN;
  return `${said.slice(0, SHOWN).join(". ")}${rest > 0 ? `. And ${say.plural(rest, "more thing")}` : ""}`;
}
