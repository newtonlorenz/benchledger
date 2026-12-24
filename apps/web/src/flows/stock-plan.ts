/** Turns the lines of a list into what will be saved, and says so beforehand. */
import type { Item, ItemKind, OpInput } from "@benchledger/core/contract";
import { say } from "../kit/index.js";
import { nameKey } from "./stock-names.js";
import { SPOOL_GRAMS } from "./stock-parse.js";
import type { Line } from "./stock-parse.js";
import { convert, tidy } from "./stock-units.js";

export type StockInput = OpInput<"save_stock">["items"][number];

/** What to do when it is in stock already: add these, set the total, or keep it apart. */
export type Way = "add" | "count" | "separate";

/** Corrections a person made to one line. */
export interface Fix {
  name?: string;
  amount?: number | null;
  unit?: string;
  about?: boolean;
  /** What stands in the field for the amount when it is no amount: "8o". */
  unread?: string | null;
  /** Null once somebody has said that the number belongs to the name. */
  maybe?: null;
  /** Empty when it has no place, not even the general one. */
  place?: string;
  kind?: ItemKind;
  way?: Way;
  /** Which one is meant, when several have the name. */
  use?: string;
}

export interface Planned {
  /** As it will be saved, corrections and the general place included. */
  line: Line;
  way: Way;
  /** In stock under the same name. */
  matches: readonly Item[];
  /** The one of them this line is about. */
  target: Item | null;
  unread: string | null;
  /** What saving will do with this line. */
  says: string;
  /** Worth a look before saving, though it may be right. */
  asks: string | null;
  /** What has to be put right first. */
  problem: string | null;
  /** Null when there is nothing to save. */
  input: StockInput | null;
}

const inUnitOf = (item: Item, amount: number, unit: string): number | null =>
  convert(amount, unit, item.unit) ?? (item.unit === "g" && (unit === "roll" || unit === "spool") ? amount * SPOOL_GRAMS : null);

const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

type Outcome = Pick<Planned, "says" | "problem" | "input">;
const AS: Record<ItemKind, string> = { part: "", material: " as material", consumable: " as a consumable", tool: " as a tool", machine: " as a machine" };

/** A line about something that is in stock already. */
function change(target: Item, line: Line, way: "add" | "count"): Outcome {
  const { amount, unit, level } = line;
  const place = line.place || null;
  const moved = place !== null && nameKey(place) !== nameKey(target.location ?? "");
  const location = moved ? { location: place } : {};
  const says = (what: string | null): string => [`In stock already, ${lower(say.stock(target))}`, what, moved ? (target.location ? `Moves here from ${target.location}` : `Now in ${place}`) : null].filter(Boolean).join(". ");
  if (level && level === target.level && !moved) return { says: says("Nothing to add"), problem: null, input: null };
  if (level) return { says: says(`Now ${lower(say.LEVEL[level])}`), problem: null, input: { item: target.id, level, ...location } };
  if (amount === null) return { says: says(moved ? null : "Nothing to add"), problem: null, input: moved ? { item: target.id, ...location } : null };

  const known = target.quantity !== null;
  const same = inUnitOf(target, amount, unit);
  if (known && same === null) return { says: "", problem: `This is kept in ${target.unit}. How many ${target.unit} is that?`, input: null };
  const [value, valueUnit] = same === null ? [amount, unit] : [same, target.unit];
  const total = way === "add" ? tidy((target.quantity ?? 0) + value) : value;
  const said = say.amount(total, valueUnit);
  const mode = way === "add" ? "add" : line.about ? "estimate" : "count";
  return {
    says: says(way === "count" ? `Sets it to ${said}` : known ? `Makes ${said}` : `Then about ${said}`),
    problem: null,
    input: { item: target.id, [mode]: value, ...(same === null ? { unit } : {}), ...location }
  };
}

/** Everything a list will do. `place` is where new things go when their line does not say; what is in stock stays where it is. */
export function plan(lines: readonly Line[], fixes: ReadonlyMap<string, Fix>, items: readonly Item[], place: string | null): Planned[] {
  const inStock = Map.groupBy(items, (item) => nameKey(item.name));
  const added = new Map<string, StockInput>();
  return lines.map((read): Planned => {
    const { way = "add", use, unread = null, ...fixed } = fixes.get(read.key) ?? {};
    const line: Line = { ...read, ...fixed, ...(typeof fixed.amount === "number" ? { level: null, maybe: null } : fixed.name === undefined ? {} : { maybe: null }) };
    const key = nameKey(line.name);
    const matches = inStock.get(key) ?? [];
    const target = way === "separate" ? null : (matches.find((item) => item.id === use) ?? (matches.length === 1 ? matches[0]! : null));
    const asks = line.maybe === null ? null : `Do you have ${line.maybe} of these?`;
    const about = { line, way, matches, target, unread, asks };
    if (!key) return { ...about, says: "", problem: "This needs a name.", input: null };
    if (unread) return { ...about, says: "", problem: `“${unread}” is not an amount.`, input: null };
    if (target && way !== "separate") return { ...about, ...change(target, line, way) };
    if (matches.length > 1 && way !== "separate") return { ...about, says: "", problem: `There are ${matches.length} of these in stock. Which one is it?`, input: null };

    const location = (line.place ?? place) || null;
    const above = way === "separate" ? undefined : added.get(key);
    // The same thing in two drawers stays in two drawers.
    const twin = above && nameKey(above.location ?? "") === nameKey(location ?? "") ? above : undefined;
    const more = twin && line.amount !== null ? convert(line.amount, line.unit, twin.unit ?? "") : null;
    const had = twin?.count ?? twin?.estimate;
    if (twin && more !== null && had !== undefined) {
      const total = tidy(had + more);
      if (twin.count === undefined) twin.estimate = total;
      else twin.count = total;
      return { ...about, says: `Also listed above. Makes ${say.amount(total, twin.unit!)}`, problem: null, input: null };
    }
    const input: StockInput = {
      // Without this, something archived under the same name would change out of sight.
      separate: true,
      name: line.name.trim(),
      kind: line.kind,
      ...(location ? { location } : {}),
      ...(line.level ? { level: line.level } : line.amount === null ? {} : { unit: line.unit, [line.about ? "estimate" : "count"]: line.amount })
    };
    if (!added.has(key)) added.set(key, input);
    return { ...about, line: { ...line, place: location }, says: matches.length ? "Will be added, apart from the one you have" : above ? `Will be added, apart from the one ${above.location ? `in ${above.location}` : "without a place"}` : `Will be added${AS[line.kind]}`, problem: null, input };
  });
}

/** "Added Hex bolts: 50 pcs, Drawer 4". Of what was there already it says what there is now. */
export function sayAdded(saved: Item, sent: StockInput): string {
  const known = saved.quantity !== null || saved.level !== null;
  return `${sent.item ? "" : "Added "}${saved.name}${known ? `: ${lower(say.stock(saved))}` : ""}${saved.location ? `, ${saved.location}` : ""}`;
}

/** "50 pcs", "About 200 g", "Plenty", or nothing when the line does not say. */
export function amountOf({ amount, unit, about, level }: Line): string | null {
  if (level) return say.LEVEL[level];
  return amount === null ? null : `${about ? "About " : ""}${say.amount(amount, unit)}`;
}
