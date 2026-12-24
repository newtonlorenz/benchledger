/** Reads a parts list the way people write it down: one thing per line, in any of the usual shapes. */
import { properly } from "../../flows/stock-names.js";
import { NOT_ITS_UNIT, summed } from "../../flows/stock-sums.js";
import { UNIT_WORDS, normalUnit, readNumber } from "../../flows/stock-units.js";

export interface ReadPart {
  name: string;
  quantity: number;
  unit: string;
  spec: string | null;
  optional: boolean;
  offer: { supplier: string; url: string | null; price: number | null } | null;
}

export interface ReadList {
  parts: ReadPart[];
  /** Lines that did not look like a part, so the person can see nothing was lost by accident. */
  skipped: string[];
}

const NUMBER = String.raw`\d+(?:[.,]\d+)*`;
const anyCase = (word: string): string => [...word].map((letter) => `[${letter}${letter.toUpperCase()}]`).join("");
// One-letter units only in lower case: "3 L brackets" is not three litres.
export const UNIT = `(?:${UNIT_WORDS.split("|").filter((unit) => unit.length > 1).map(anyCase).join("|")}|g|m|l)`;
/** Words that make the number before them part of the name: 100 nF, 3 pin, 0.96 inch. */
const MEASURE = /^(?:[nuµpkm]?(?:f|h|v|a|w|hz|ah|wh|ohm|ω)|mm|cm|m|k|r|in|inch|["°%]|deg|pins?|poles?|ways?|awg|ch|channels?|bits?|rpm|nm|ghz|[x×])(?![\p{L}\d])/iu;

const LEADING_TIMES = new RegExp(`^(${NUMBER})(\\s*)[x×](?:\\s+|(?=[^\\d\\s]))(.+)$`, "iu");
const LEADING_UNIT = new RegExp(`^(${NUMBER})\\s*(${UNIT})\\.?(?:\\s+of)?\\s+(?!${NOT_ITS_UNIT})(.+)$`, "u");
const LEADING_PLAIN = /^(\d{1,3}(?:[.,]\d{3})+|\d{1,3})\s+(\D.*)$/u;
const TRAILING_TIMES = new RegExp(`^(.+?)[\\s,;:(–-]+[x×]\\s*(${NUMBER})\\)?$`, "iu");
const TRAILING_UNIT = new RegExp(`^(.+?)[\\s,;:(–-]+(${NUMBER})\\s*(${UNIT})\\)?$`, "u");
const TRAILING_PLAIN = new RegExp(`^(.+?)(?:\\s*[:;,=]\\s*|\\s+[–-]\\s+|\\s*\\((?=[\\d.,]+\\)$))(${NUMBER})\\)?$`, "u");
const ENDS_IN_SIZE = /(?:^|[\s(])[mM]?\d+(?:[.,]\d+)?(?:\s*mm)?$/u;

interface Found {
  quantity: number;
  unit: string;
  rest: string;
}

function amountIn(line: string): Found | null {
  const found = (number: string, unit = "pcs", rest: string): Found | null => {
    const quantity = readNumber(number, unit);
    return quantity === null ? null : { quantity, unit: normalUnit(unit), rest };
  };
  const times = LEADING_TIMES.exec(line);
  // "100 x 150 blank" is a size, "2 x 18650 cell" is two of them.
  if (times && !(times[2] && /^\d/u.test(times[3]!) && (Number(times[1]) >= 50 || /^\d+(?:[.,]\d+)?\s*(?:mm|cm|m\b|in\b|[x×])/iu.test(times[3]!)))) return found(times[1]!, undefined, times[3]!);
  const measured = LEADING_UNIT.exec(line);
  if (measured) return found(measured[1]!, measured[2], measured[3]!);
  const plain = LEADING_PLAIN.exec(line);
  // Large bare numbers are names: 608 bearing, 555 timer.
  if (plain && (/[.,]/u.test(plain[1]!) || Number(plain[1]) <= 200) && !MEASURE.test(plain[2]!)) return found(plain[1]!, undefined, plain[2]!);
  const after = TRAILING_TIMES.exec(line);
  if (after && !ENDS_IN_SIZE.test(after[1]!)) return found(after[2]!, undefined, after[1]!);
  const weighed = TRAILING_UNIT.exec(line);
  if (weighed) return found(weighed[2]!, weighed[3], weighed[1]!);
  const last = TRAILING_PLAIN.exec(line);
  return last ? found(last[2]!, undefined, last[1]!) : null;
}

/** "https://www.shop.example/x" becomes "shop.example": good enough as a shop name until someone types a better one. */
export function shopOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return "";
  }
}

export function readLine(source: string): ReadPart | null {
  const line = source.trim().replace(/^(?:[-*+•–]|\d{1,3}[.)])\s+/u, "").replace(/^\[[ xX]?\]\s*/u, "");
  if (/^#{1,6}\s|^[-=_*]{3,}$/u.test(source.trim()) || !/[\p{L}\d]/u.test(line)) return null;
  const url = /https?:\/\/[^\s)>\]]+/u.exec(line)?.[0] ?? null;
  const optional = /\boptional\b/iu.test(line);
  const words = summed(properly(line.replace(url ?? "\u0000", "").replace(/[([]?\boptional\b[)\]]?/iu, "").replace(/\(\s*\)/u, "").trim().replace(/[\s,;–-]+$/u, "")));
  const amount = amountIn(words);
  if (!amount && /:$/u.test(words)) return null;
  const rest = (amount?.rest ?? words).trim();
  // What is in brackets at the end describes the part rather than names it.
  const described = /^(.*\S)\s*\(([^()]+)\)$/u.exec(rest);
  const name = (described?.[1] ?? rest).replace(/[\s,;:–-]+$/u, "").slice(0, 200);
  if (!/[\p{L}\d]/u.test(name)) return null;
  return {
    name, quantity: amount?.quantity ?? 1, unit: amount?.unit ?? "pcs", spec: described?.[2]?.trim() ?? null, optional,
    offer: url ? { supplier: shopOf(url), url, price: null } : null
  };
}

/** "8x M3 screws / 4x nuts; cable" is three parts. A slash inside a name or a link is not between two: M3/M4, 1/4 inch. */
const SEVERAL = new RegExp(String.raw`\s*;\s*(?!${NUMBER}\s*(?:;|$))|\s+/\s+|(?<=[\p{L})])/(?=${NUMBER}\s*(?:[x×]\s*|${UNIT}\s+)\p{L})`, "u");

export function readLines(text: string): ReadList {
  const skipped: string[] = [];
  const parts: ReadPart[] = [];
  for (const line of text.split(/\r?\n/u).flatMap((one) => one.split(SEVERAL))) {
    if (!line.trim()) continue;
    const part = readLine(line);
    if (part) parts.push(part);
    else skipped.push(line.trim());
  }
  return { parts: mergeSame(parts), skipped };
}

/** The same part on two lines is one line with both amounts: saving would otherwise keep only the last. */
export function mergeSame(parts: readonly ReadPart[]): ReadPart[] {
  const merged = new Map<string, ReadPart>();
  for (const part of parts) {
    const key = `${part.name.toLowerCase().replace(/\s+/gu, " ")}|${part.unit}`;
    const same = merged.get(key);
    const specs = [same?.spec, part.spec].filter((spec, at, all) => spec && all.indexOf(spec) === at);
    merged.set(key, same ? { ...same, quantity: Math.round((same.quantity + part.quantity) * 1e6) / 1e6, spec: specs.join(", ") || null, optional: same.optional && part.optional, offer: same.offer ?? part.offer } : part);
  }
  return [...merged.values()];
}
