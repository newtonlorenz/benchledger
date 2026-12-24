/** What there is on one shelf, what a change did to it, and how much of it to buy again. */
import type { ToBuy } from "../contract/index.js";
import { standing } from "../rules/stock.js";
import type { StockOutcome } from "../rules/stock.js";
import { convert, say, tidy } from "../rules/units.js";
import type { Store } from "../store/store.js";
import type { ItemRow } from "../store/tables.js";

/** "PETG clear: 13 g put back, 918 g left." */
export function stockNote({ item, shortBy }: StockOutcome, what: string, word: "left" | "now" = "left"): string {
  const { name, quantity, unit, lowAt } = item;
  if (shortBy > 0) return `This used ${say(shortBy, unit)} more ${name} than was on record. It now shows none left and needs a count.`;
  const rest = quantity === null ? "how much there is now is not known" : quantity === 0 ? "none left" : `${say(quantity, unit)} ${word}`;
  return `${name}: ${what}, ${rest}${quantity && lowAt !== null && quantity < lowAt ? ", which is low" : ""}.`;
}

/** The kilogram or the litre in which most things are sold. */
const whole = (unit: string): number | null => convert(1, "kg", unit) ?? convert(1, "l", unit);

/** How many to buy when nobody said: as many as last time, or enough to have twice what the warning asks for. Null when nothing tells. */
export function suggest(store: Store, item: ItemRow): ToBuy["suggested"] {
  const last = lastBought(store, item);
  if (last) return last;
  const enough = item.lowAt === null ? null : Math.max(0, tidy(2 * item.lowAt - (item.quantity ?? 0)));
  const pack = whole(item.unit);
  // Nobody sells 254 g of filament.
  return pack === null ? enough || null : tidy(Math.max(1, Math.ceil(tidy((enough ?? 0) / pack))) * pack);
}

/** As much as came the last time that more of it came. An order may have it on several lines, one for each project. */
function lastBought(store: Store, { id, unit }: ItemRow): number | null {
  const events = standing(store.list("stock_events", { where: `"itemId" = ?`, params: [id], orderBy: "CAST(substr(id, 3) AS INTEGER)" }));
  const last = events.findLast((event) => event?.kind === "receive" || event?.kind === "add");
  if (!last) return null;
  const order = last.kind === "receive" ? store.get("orders", last.orderId) : undefined;
  const parts = order ? order.lines.filter((line) => line.itemId === id).map((line) => convert(line.quantity, line.unit, unit) ?? 0) : [convert(last.delta, last.unit, unit) ?? 0];
  return tidy(parts.reduce((sum, amount) => sum + amount, 0)) || null;
}
