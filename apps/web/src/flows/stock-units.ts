/** Amounts as people type them. */
import { UNIT_SPELLINGS } from "@benchledger/core/units";

export { convert, normalUnit, readAmount, readNumber, tidy, writtenPrice } from "@benchledger/core/units";

/** Every spelling, longest first, for use inside a pattern. Millimetres are sizes, an x stands for times, and a "2 board standoff" is no board. */
export const UNIT_WORDS = UNIT_SPELLINGS.filter((word) => !/^(?:x|[mc]m|(?:milli|centi)met(?:er|re)|board|length)$/u.test(word)).join("|");
/** What a list of units to choose from should offer. */
export const COMMON_UNITS = ["pcs", "g", "kg", "m", "ml", "l", "sheet", "roll", "pack", "set", "box"] as const;

/** One press of minus or plus. Nobody weighs filament to the gram. */
export const stepOf = (unit: string): number => (["g", "ml", "mm"].includes(unit) ? 10 : 1);

/** A sensible amount to buy when only "more of this" was said. */
export const usualBuy = (unit: string): number => (["g", "ml", "mm"].includes(unit) ? 1000 : 1);

/** What a price is said for: filament is stored in grams and sold by the kilogram. */
export const pricedPer = (unit: string): [unit: string, amount: number] => (unit === "g" ? ["kg", 1000] : unit === "ml" ? ["l", 1000] : unit === "mm" ? ["m", 1000] : [unit === "pcs" ? "piece" : unit, 1]);
