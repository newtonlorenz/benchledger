/** Units are whatever the maker says. Only the obvious metric relatives convert. */

const ALIASES: Record<string, string> = {
  pc: "pcs", pcs: "pcs", piece: "pcs", pieces: "pcs", each: "pcs", ea: "pcs", x: "pcs", unit: "pcs", units: "pcs", off: "pcs", stk: "pcs", "stück": "pcs", kpl: "pcs", "": "pcs",
  g: "g", gr: "g", gram: "g", grams: "g", gramme: "g", kg: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg",
  mm: "mm", millimetre: "mm", millimeter: "mm", cm: "cm", centimetre: "cm", centimeter: "cm", m: "m", metre: "m", meter: "m", metres: "m", meters: "m",
  ml: "ml", millilitre: "ml", milliliter: "ml", l: "l", litre: "l", liter: "l", litres: "l", liters: "l"
};

/** Things that are counted in a word, and what several of them are called. */
const PLURAL: Record<string, string> = {
  sheet: "sheets", roll: "rolls", reel: "reels", spool: "spools", pack: "packs", packet: "packets", set: "sets", box: "boxes", bag: "bags", bottle: "bottles", can: "cans",
  tube: "tubes", pair: "pairs", jar: "jars", strip: "strips", bar: "bars", board: "boards", stick: "sticks", cartridge: "cartridges", kit: "kits", length: "lengths"
};
for (const [one, several] of Object.entries(PLURAL)) {
  ALIASES[one] = one;
  ALIASES[several] = one;
}

/** Every spelling of a unit that is understood, longest first, for finding one inside typed text. */
export const UNIT_SPELLINGS: readonly string[] = Object.keys(ALIASES).filter(Boolean).sort((a, b) => b.length - a.length);

const SCALE: Record<string, [family: string, factor: number]> = {
  g: ["mass", 1], kg: ["mass", 1000],
  mm: ["length", 1], cm: ["length", 10], m: ["length", 1000],
  ml: ["volume", 1], l: ["volume", 1000]
};

export function normalUnit(unit: string): string {
  const key = unit.trim().toLowerCase();
  return ALIASES[key] ?? key;
}

/** Weighed or measured, so that "one of it" means nothing. */
export const isMeasured = (unit: string): boolean => normalUnit(unit) in SCALE;

/** The amount in another unit, or null when the two do not convert. */
export function convert(amount: number, from: string, to: string): number | null {
  const a = normalUnit(from);
  const b = normalUnit(to);
  if (a === b) return amount;
  const source = SCALE[a];
  const target = SCALE[b];
  return source && target && source[0] === target[0] ? tidy((amount * source[1]) / target[1]) : null;
}

/** Written small, "1/2" is one half. */
const FRACTIONS: Record<string, string> = { "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8" };

/**
 * A number the way people type it, or null when it is none. "4,90" and "4.90" are the
 * same, "1,000" is a thousand, "1 299,00" and "1.299,00" are both 1299, and "2 1/2" is 2.5.
 *
 * Three digits after a lone comma are thousands, but nobody has 1,250 kg of anything,
 * so for kg, l and m they are decimals. After a lone point they are decimals, except for
 * pieces: 2.375 sheets of plywood is real. In a price ("money") they are always thousands.
 */
export function readNumber(text: string, of: string = ""): number | null {
  const said = text.trim().replace(/\s*([½¼¾⅓⅔⅛])/gu, (_, sign: string) => ` ${FRACTIONS[sign]!}`).trim();
  const [, whole, top, bottom] = /^(?:(\d+)\s+)?(\d{1,2})\/([1-9]\d?)$/u.exec(said) ?? [];
  if (bottom) return tidy(Number(whole ?? 0) + Number(top) / Number(bottom));
  const digits = said.replace(/(?<=\d)[\s'’](?=\d{3}(?!\d))/gu, "");
  if (!/^-?(?:\d[\d.,]*|[.,]\d+)$/u.test(digits)) return null;
  const marks = digits.match(/[.,]/gu) ?? [];
  const last = marks.at(-1);
  if (!last) return Number(digits);
  const at = digits.lastIndexOf(last);
  const grouped = /^-?[1-9]\d{0,2}(?:[.,]\d{3})+$/u;
  if (marks.length > 1 && new Set(marks).size === 1) return grouped.test(digits) ? Number(digits.replace(/[.,]/gu, "")) : null;
  const [before, after] = [digits.slice(0, at), digits.slice(at + 1)];
  if (marks.length > 1) return grouped.test(before) && !before.includes(last) ? Number(`${before.replace(/[.,]/gu, "")}.${after || "0"}`) : null;
  const unit = normalUnit(of);
  const thousands = grouped.test(digits) && (of === "money" || (last === "," ? !["kg", "l", "m"].includes(unit) : of !== "" && unit === "pcs"));
  return Number(thousands ? before + after : `${before || "0"}.${after || "0"}`);
}

/**
 * How many of `unit`, the way people type it: "84", "1,5", "1.2 kg", "2 1/2 l", and "€12.50" for "money".
 * Null when it is something else, or less than nothing.
 */
export function readAmount(text: string, unit: string): number | null {
  const said = unit === "money" ? text.replace(/[€$£¥]|(?<!\p{L})(?:[A-Z]{3}|kr)(?!\p{L})/gu, "") : text;
  const [, digits, own = ""] = /^(.*[\d½¼¾⅓⅔⅛][.,]?)\s*(\p{L}*)\.?$/u.exec(said.trim()) ?? [];
  const amount = digits === undefined ? null : readNumber(digits, own || unit);
  if (amount === null || amount < 0) return null;
  return own ? convert(amount, own, unit) : amount;
}

/** A price for a field, so that it is read back as itself: 1.125 written like that would be taken for 1125. */
export function writtenPrice(value: number): string {
  return readNumber(String(value), "money") === value ? String(value) : `${value}0`;
}

/** Removes floating-point dust: 0.30000000000000004 is 0.3. */
export function tidy(amount: number): number {
  return Math.round(amount * 1e6) / 1e6;
}

/** The unit as it reads after this amount: 1 pc, 3 pcs, 1 roll, 2 rolls, 1.2 kg. */
export function unitWord(amount: number, unit: string): string {
  const one = Math.abs(amount) === 1;
  return unit === "pcs" ? (one ? "pc" : "pcs") : one ? unit : (PLURAL[unit] ?? unit);
}

/** Below one of these, people think in the smaller unit: 30 g, not 0.03 kg. */
const SMALLER: Record<string, string> = { kg: "g", l: "ml" };

/** The amount in the unit a person would say it in. What is kept in kilograms stays that way. */
export function spoken(amount: number, unit: string): [amount: number, unit: string] {
  const smaller = amount !== 0 && Math.abs(amount) < 1 ? SMALLER[unit] : undefined;
  return smaller ? [convert(amount, unit, smaller)!, smaller] : [amount, unit];
}

/** "3 pcs", "1 pc", "2 rolls", "1.2 kg", "30 g". */
export function say(amount: number, unit: string): string {
  const [value, said] = spoken(tidy(amount), unit);
  return `${value.toLocaleString("en-GB", { maximumFractionDigits: 3 })} ${unitWord(value, said)}`;
}
