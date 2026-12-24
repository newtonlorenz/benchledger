/** Reads the small things people and shops write: prices, amounts and names. */
import { properly } from "./stock-names.js";
import { FILAMENT, parseLines } from "./stock-parse.js";
import { NOT_ITS_UNIT, spelledOut } from "./stock-sums.js";
import { normalUnit, readNumber, tidy } from "./stock-units.js";

/** Codes a price can carry. "kr" is used by three countries, so it says nothing certain. */
const CURRENCY: Record<string, string | null> = { "€": "EUR", "$": "USD", "US$": "USD", "CA$": "CAD", "AU$": "AUD", "£": "GBP", "¥": "CNY", "ZŁ": "PLN", "KČ": "CZK", FR: "CHF", KR: null };
export const CURRENCIES = ["EUR", "USD", "GBP", "SEK", "NOK", "DKK", "CHF", "PLN", "CZK", "CAD", "AUD", "JPY", "CNY"] as const;

const SYMBOL = `(?:US|CA|AU)\\s?\\$|[€$£¥]|(?<![\\p{L}\\d])(?:${CURRENCIES.join("|")}|zł|Kč|kr|Fr)(?!\\p{L})\\.?`;
// "1 299,00 € 299,00 €" is one of them at 299, not 1299 and then 299.
const PRICE = "\\d{1,3}(?:[.,'’\\u00a0\\u202f]\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)|\\d{1,3} (?<rest>\\d{3}[.,]\\d{2})(?!\\d)(?!.*\\s\\k<rest>)|\\d+(?:[.,]\\d{1,5})?";
const EACH = "\\s*(?:each|ea\\b|a piece|apiece|per (?:unit|piece|item)|(?:\\/|pro|per|je)\\s?(?:pcs?|unit|ea|stk|stück|st|kpl)\\b)";
/** "19,99 € / kg" is there to compare shops with. Nobody pays it. */
const BASE = "\\s*(?:\\/|pro|per)\\s?(?:\\d+\\s?)?(?:kg|g|ml|l|m|metre|meter|lit(?:re|er))\\b";
/** A symbol between two numbers belongs to the second one in "100 €5.00" and "100 € 5.00", and to the first in "4,90 € 2 pcs" and "3,45 € 6,90 €". */
const MONEY = new RegExp(`(?:(?:(?<lead>${CURRENCIES.join("|")})\\s(?=[€$£]))?(?<before>${SYMBOL})\\s?(?<a>${PRICE})(?:[.,]-)?(?:\\s(?<code>${CURRENCIES.join("|")})(?![\\p{L}]|\\s?\\d))?|(?<b>${PRICE.replaceAll("rest", "more")})\\s?(?<after>${SYMBOL})(?!\\d|\\s\\d+[.,]\\d{2}(?!\\d|\\s?(?:${SYMBOL}))))(?:(?<each>${EACH})|(?<base>${BASE}))?`, "giu");

export interface Money {
  value: number;
  currency: string | null;
  /** Said to be for one, not for the whole line. */
  each: boolean;
}

/** Lists without a currency sign: "2 3,45 6,90" at the end of a line, and "Shipping 4,90". */
const BARE = /(?:^|\s)(\d[\d.,]*[.,]\d{2})(?:\s+(\d[\d.,]*[.,]\d{2}))?$/u;
export function takeBare(line: string, alone: boolean): { money: Money[]; rest: string } {
  const match = BARE.exec(line);
  const values = match && (match[2] || alone) ? match.slice(1).filter(Boolean).map((price) => readNumber(price, "money")) : [];
  if (!values.length || values.includes(null)) return { money: [], rest: line };
  const rest = line.slice(0, match!.index).trim();
  // "2 x 14.50" is the price of one.
  const each = values.length === 1 && /(?:^|\s)\d+\s*[x×✕]$/iu.test(rest);
  return { money: values.map((value) => ({ value: value!, currency: null, each })), rest };
}

/** Every price in a line, and the line without them. What was taken off, such as "-€5.00", is kept apart. */
export function takeMoney(line: string): { money: Money[]; off: number; rest: string } {
  const money: Money[] = [];
  let off = 0;
  let rest = "";
  let from = 0;
  for (const match of line.matchAll(MONEY)) {
    const { lead: country, before, a, code, b, after, each, base } = match.groups!;
    const lead = line.slice(0, match.index);
    const value = readNumber((a ?? b)!, "money");
    if (value !== null && /(?:^|\s)[-−–]$/u.test(lead)) off += value;
    else if (value !== null && !base && !/(?:kg|g|ml|l|m)\s*=\s*$/iu.test(lead)) {
      const symbol = (code ?? country ?? before ?? after)!.replace(/\.$|\s/gu, "").toUpperCase();
      money.push({ value, currency: symbol in CURRENCY ? CURRENCY[symbol]! : symbol, each: each !== undefined || /(?:@|\bà|\d\s*[x×✕]|(?:unit|item) price:?|(?:einzel|stück)preis:?)\s*$/iu.test(lead) || /^\s?[x×✕]\s?\d/u.test(line.slice(match.index + match[0].length)) });
    }
    rest += `${line.slice(from, match.index)} `;
    from = match.index + match[0].length;
  }
  return { money, off, rest: `${rest}${line.slice(from)}`.replace(/\(\s*\)/gu, " ").replace(/\s+/gu, " ").trim() };
}

const PIECES = "pcs?|pieces?|stk|stück|stuks?|st(?=[.\\s]|$)|kpl|szt";
const UNITS = "grams?|kg|ml|lit(?:re|er)s?|met(?:re|er)s?|rolls?|spools?|sheets?|packs?|sets?|box(?:es)?|bags?|bottles?|tubes?|cans?|pairs?|g|l|m";
export const WORD = `${PIECES}|${UNITS}`;
const unitOf = (word = ""): string => (new RegExp(`^(?:${UNITS})$`, "iu").test(word) ? normalUnit(word) : "pcs");

const N = "(?:\\d{1,3}(?:[.,]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)?)";
const LABELLED = new RegExp(`(?:\\b(?:qty|quantity|menge|anzahl|antal|aantal|määrä|quantité|cantidad)\\b\\.?\\s*:?\\s*[x×]?\\s*(${N})(?:\\s*(?:${PIECES})\\b\\.?)?)`, "iu");
const TIMES_FIRST = new RegExp(`^(${N})\\s*(?:[x×✕*]\\s+(?=\\S)|[x×✕](?=\\p{L}))`, "iu");
const TIMES_LAST = /(?:^|\s)[x×✕]\s?(\d{1,3}(?:[.,]\d{3})+|\d+)$/iu;
const UNIT_FIRST = new RegExp(`^(${N})\\s*(${WORD})\\b\\.?(?:\\s+(?:of\\s+)?(?!${NOT_ITS_UNIT})|$)`, "iu");
const UNIT_LAST = new RegExp(`(?:^|[\\s,:(]+)(${N})\\s*(${WORD})(?![\\p{L}\\p{N}])\\.?\\)?$`, "iu");
/** "440Pcs M3 Screw Set" and "Inserts, 100 Pieces, M3": titles have the pieces anywhere, and a spool says its weight in the middle. */
const PIECES_INSIDE = /(?:^|[\s,;(–-])(\d{1,3}[.,]\d{3}|\d{2,5})[\s-]?(pcs?|pieces?|stk|stück|count|ct)(?![\p{L}\p{N}])\.?\)?/iu;
const WEIGHT_INSIDE = /(?:^|[\s,;(–-])(\d+(?:[.,]\d+)?)\s?(kg|g)(?![\p{L}\p{N}])(?:\s?\([^)]*\))?(?:\s?\/?\s?(?:spools?|rolls?|reels?|spulen?|rollen?)(?!\p{L}))?\)?/iu;
/** "200 Pack", "10-pack" and "10er Pack" at the end or the start are pieces in one pack. */
const PACK_OF = /(^|[\s,(-])(\d{1,3}[.,]\d{3}|\d{1,5})(?:er[\s-]?|-|(?<=\d{2})\s)(?:pack|packung|set)(?=\s*\)?$|\s*,)/giu;
/** "Felt pads (8)". */
const IN_BRACKETS = /\s\((\d{1,4})()\)$/u;

export interface Amount {
  name: string;
  /** Everything together, in `unit`. Null when nothing said how many. */
  quantity: number | null;
  /** Null when nothing said in what. */
  unit: string | null;
  /** The 2 in "2 x 100 pcs". */
  packs: number | null;
  /** The 100 in "2 x 100 pcs". */
  size: number | null;
}

/** Packs times pack size, without floating-point dust. */
export const together = (packs: number | null, size: number | null): number | null => (packs === null && size === null ? null : tidy((packs ?? 1) * (size ?? 1)));

/** Cut between two words. Shops put everything they can think of into a title. */
const shortened = (name: string): string => (name.length <= 200 ? name : name.slice(0, 201).replace(/[\s,]+\S*$/u, ""));

/**
 * Takes the amount out of "2 x PLA matte 1 kg", "M3 nut, 100 pcs" or "Qty: 4". Packs are multiplied
 * out, because stock is kept in pieces and grams. `typed` lines come from a person, who also
 * writes "20 M3 nuts" and "wick 5 m", as in a list of stock. In a shop's text those are part of the name.
 */
export function takeAmount(text: string, typed = false): Amount {
  if (typed) {
    const [line] = parseLines(text, { places: [], names: new Set() });
    const unit = line && line.amount !== null && line.unit !== "pcs" ? line.unit : null;
    return { name: [line?.name, line?.place].filter(Boolean).join(", "), quantity: line?.amount ?? null, unit, packs: line?.amount ?? null, size: null };
  }
  let name = spelledOut(text.replace(/^(?:[-–—•*·]|\d+[.)])\s+/u, "").trim());
  // Without a capital anywhere it was typed by a person.
  name = (name === name.toLowerCase() ? properly(name) : name).replace(PACK_OF, "$1$2 pcs");
  let packs: number | null = null;
  let size: number | null = null;
  let unit: string | null = null;
  const take = (pattern: RegExp, use: (match: RegExpExecArray) => void): boolean => {
    const match = pattern.exec(name);
    if (!match) return false;
    use(match);
    name = `${name.slice(0, match.index)} ${name.slice(match.index + match[0].length)}`.replace(/\s+/gu, " ").replace(/ (?=,)/gu, "").replace(/,{2,}/gu, ",").trim();
    return true;
  };
  const times = (match: RegExpExecArray): void => void (packs = readNumber(match[1]!, "pcs"));
  // "M3 x 8" is a size, "Socket x 2" is an amount.
  const isSize = /(?:^|\s)(?:M?\d+(?:[.,]\d+)?(?:mm)?)\s+[x×✕]\s?\d+$/iu.test(name);
  if (!take(LABELLED, times) && !take(TIMES_FIRST, times) && !isSize) take(TIMES_LAST, times);
  const measure = (match: RegExpExecArray): void => {
    unit = unitOf(match[2]!);
    // No shop weighs to the thousandth of a gram: "1.000 g" is a kilogram.
    size = readNumber(match[1]!, unit === "g" || unit === "ml" ? "pcs" : unit);
  };
  const last = UNIT_LAST.exec(name);
  const length = last !== null && unitOf(last[2]!) === "m";
  const first = take(UNIT_FIRST, measure);
  // "2 pcs Screws 100-pack" and "1 pc Glue 750 ml" are packs of something.
  const counted = first && unit === "pcs" && packs === null ? size : null;
  if ((!first || counted !== null) && last && !length && take(UNIT_LAST, measure)) packs ??= counted;
  if (size === null && !(FILAMENT.test(name) && take(WEIGHT_INSIDE, measure))) take(PIECES_INSIDE, measure);
  if (packs === null && size === null) take(IN_BRACKETS, measure);
  name = shortened(name.replace(/^[\s,;:|/(–—-]+|[\s,;:|/(–—-]+$/gu, ""));
  return { name, quantity: together(packs, size), unit, packs, size };
}

const LINK = /https?:\/\/[^\s<>"')\]]+/giu;
export const linksIn = (text: string): string[] => [...text.matchAll(LINK)].map(([link]) => link.replace(/[.,;]+$/u, ""));
export const withoutLinks = (text: string): string => text.replace(LINK, " ").replace(/\s+/gu, " ").trim();

/** A link as people paste it. Null when it is not one. */
export function toLink(text: string): string | null {
  const link = text.trim();
  if (/^https?:\/\/\S+$/iu.test(link)) return link;
  return /^[\w-]+(?:\.[\w-]+)+(?:[/?#]\S*)?$/u.test(link) ? `https://${link}` : null;
}
