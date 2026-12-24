/** Reads "50 M3x12 screws, drawer 4" the way a person means it. Guesses are shown and can be corrected, so it may be bold. */
import type { ItemKind, Level } from "@benchledger/core/contract";
import { isMeasured } from "@benchledger/core/units";
import { nameKey, properly } from "./stock-names.js";
import { NOT_ITS_UNIT, NUMBERED, SIZE, summed } from "./stock-sums.js";
import { UNIT_WORDS, normalUnit, readNumber, tidy } from "./stock-units.js";

export interface Line {
  /** Stays the same while the text of the line does, so a correction is not lost while typing elsewhere. */
  key: string;
  name: string;
  amount: number | null;
  unit: string;
  /** "About 200 g": a guess, not a count. */
  about: boolean;
  /** "Plenty of washers", "a few washers". */
  level: Level | null;
  place: string | null;
  kind: ItemKind;
  /** The number at the end of the name, when it may say how many there are: "Header 40". */
  maybe: number | null;
}

/** What the workshop already has, so its own spelling wins. */
export interface Known {
  places: readonly string[];
  /** Keys from nameKey(). */
  names: ReadonlySet<string>;
}

const NUMBER = "(?:\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d+)?(?!\\d)|\\d+(?:[.,]\\d+)?)";
export const ROUGHLY = "(?:about|approx\\.?|approximately|around|roughly|circa|ca\\.?|maybe|~|≈)";
const IS_SIZE = new RegExp(`^${SIZE}`, "iu");
/** "3 x 20 mm" and "3x20x5" are sizes; "2 x 18650 cell" is two of something. */
const DIMENSION = new RegExp(`^[x×]\\s*${NUMBER}\\s*(?:mm|cm|["”]|[x×]\\s*\\d)`, "iu");
/** A number after one of these belongs to the name: NEMA 17, Raspberry Pi 4. */
const CALLED = /(?:^|\s)(?:nema|pi|mk|type|size|grade|class|grit|version|series|model|ph|pz|no\.?|nr\.?|#)$/iu;
/** "Screws", "LEDs", but not "brass" or "bus". */
const SEVERAL = /\p{L}{2,}(?<![iusS])s(?![\p{L}\p{N}])/u;
/** Filament is weighed. A full spool holds a kilogram unless somebody says otherwise. */
export const FILAMENT = /\b(?:pla|petg|pctg|abs|asa|tpu|filament)(?!\p{L})/iu;
const WOUND = "(?:spools?|rolls?|reels?)";
export const SPOOL_GRAMS = 1000;
const SURE_PLACE = /\b(?:drawer|box|bin|shelf|shelves|cabinet|cupboard|rack|tray|crate|toolbox|pegboard|bench|desk|wall|garage|shed|cellar|basement|attic|loft|office|workshop|kitchen|closet|container|organi[sz]er|trolley|cart|van)\b/iu;
const NUMBERED_PLACE = /^(?:bag|case|jar|tin|slot|room|compartment) ?\p{N}{1,3}$|^(?:bag|case|jar|tin|slot|room|compartment) \p{L}$/iu;
const COUNTING = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

const KINDS: readonly [ItemKind, RegExp][] = [
  ["tool", /\b(?:soldering (?:iron|station)|screwdrivers?|hex (?:drivers?|keys?)|allen keys?|wrench(?:es)?|spanners?|pliers|cutters?|kni(?:fe|ves)|saws?|drills?|drill bits?|end mills?|v-bits?|reamers?|calipers?|micrometers?|multimeters?|hammers?|mallets?|clamps?|tweezers|scissors|vices?|vises?|heat gun|glue gun|deburring|crimpers?|scales?|microscope)\b/iu],
  ["material", /\b(?:pla|petg|abs|asa|tpu|nylon|filament|plywood|mdf|acrylic|resin|veneer|timber|aluminium|extrusion|fr4)\b/iu],
  ["consumable", /\b(?:solder(?! (?:iron|station))|flux|glue|superglue|epoxy|tape|sandpaper|alcohol|ipa|grease|oil|paint|varnish|threadlock|cleaner|paste|wipes|gloves)\b/iu]
];
export const kindOf = (name: string): ItemKind => KINDS.find(([, pattern]) => pattern.test(name))?.[0] ?? "part";

const sentence = (text: string): string => (/^\p{Ll}+(?![\p{L}\p{N}])/u.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text);

/** The place in the workshop's own spelling, or null when these words are not a place. */
function readPlace(text: string, known: Known): string | null {
  const said = text.replace(/^(?:(?:in|on|at|from)\s+(?:the\s+|my\s+)?|@\s*|->\s*|→\s*)/iu, "").trim();
  if (!said) return null;
  const key = nameKey(said);
  const same = known.places.find((place) => nameKey(place) === key);
  if (same) return same;
  const introduced = said !== text.trim();
  const looksRight = NUMBERED_PLACE.test(said) || (SURE_PLACE.test(said) && !/\bof\b|^\d/iu.test(said) && said.split(/\s+/u).length <= 5);
  return looksRight || (introduced && !/\d\s*(?:mm|cm)\b/iu.test(said) && said.length <= 40) ? sentence(said) : null;
}

interface Amount {
  amount: number;
  unit: string;
  about?: boolean;
}
type Found = Amount & { rest: string };
/** Null when it only looks like a number: 1.2.3. */
function amountIn(digits: string, unit = ""): Amount | null {
  const amount = readNumber(digits, unit || "pcs");
  return amount === null ? null : { amount, unit: normalUnit(unit) };
}

/** "Half a spool", "a box of" and "a dozen" say how many as well. */
const IN_WORDS: readonly [RegExp, string][] = [
  [new RegExp(`^(?:a\\s+)?half(?:\\s+(?:of\\s+)?an?)?\\s+(?=(?:${UNIT_WORDS})\\s)`, "iu"), "0.5 "],
  [new RegExp(`^(?:a\\s+)?quarter(?:\\s+(?:of\\s+)?an?)?\\s+(?=(?:${UNIT_WORDS})\\s)`, "iu"), "0.25 "],
  [new RegExp(`^an?\\s+(?=(?:${UNIT_WORDS})\\s+(?:of\\s|$))`, "iu"), "1 "],
  [/^half a dozen\s+(?:of\s+)?/iu, "6 "], [/^a dozen\s+(?:of\s+)?/iu, "12 "],
  [/^[x×]\s?(?=\d+\s+\S)/iu, ""]
];
/** "Wood glue half a bottle". Without the "a" it may be a name, as in "mould half set". */
const PART_OF_ONE = new RegExp(`(?<=[\\s(])(?:(half|quarter)\\s+(?:of\\s+)?an?|an?\\s+(half|quarter)(?:\\s+(?:of\\s+)?an?)?)\\s+(?=(?:${UNIT_WORDS})\\)?$)`, "iu");

const ROUGH_FIRST = new RegExp(`^(${ROUGHLY}(?:\\s+|(?=\\d))|[~≈])?(.*)$`, "iu");
/** The words for how many in front, as digits. */
function inDigits(text: string): string {
  const [, roughly = "", rest = ""] = ROUGH_FIRST.exec(text.replace(/^(?:a )?couple(?: of)?\s+/iu, "about 2 ")) ?? [];
  const counted = COUNTING.findIndex((word) => rest.toLowerCase().startsWith(`${word} `));
  const line = counted < 0 ? rest : `${counted + 1} ${rest.slice(COUNTING[counted]!.length + 1)}`;
  return `${roughly}${IN_WORDS.reduce((said, [words, digits]) => said.replace(words, digits), line)}`;
}

/** Nobody counts washers. How much there is may be said first, or after the name. */
const PLENTY = "plenty|a lot|lots|loads";
const FEW = "a few|not (?:many|much)|(?:nearly|almost) (?:empty|gone|out)|running (?:low|out)";
const NONE = "none left|all gone|used up";
const APART = "(?:\\s*[,:(=]\\s*|\\s+[-–]\\s+)";
const LEVELS = [
  new RegExp(`^(?:(${PLENTY}|many)|(${FEW}|few))(?:\\s+(?:of|on))?\\s+(?=\\S)`, "iu"),
  new RegExp(`(?:${APART}|\\s+)(?:(${PLENTY})|(${FEW})|(${NONE}))\\)?$`, "iu"),
  // "Low" and "empty" are also part of names, so these have to stand apart.
  new RegExp(`${APART}(?:(many)|(few|low)|(none|empty))\\)?$`, "iu")
];

/** Takes the words for how much there is out of the line. */
function takeLevel(line: string): { level: Level | null; rest: string } {
  const match = LEVELS.map((pattern) => pattern.exec(line)).find(Boolean);
  if (!match) return { level: null, rest: line };
  return { level: match[1] ? "plenty" : match[2] ? "low" : "out", rest: `${line.slice(0, match.index)}${line.slice(match.index + match[0].length)}`.trim() };
}

function leadingAmount(text: string, known: Known): Found | null {
  const match = new RegExp(`^(${NUMBER})(\\s*)(.*)$`, "u").exec(text);
  if (!match) return null;
  const [, digits, gap, tail] = match as unknown as [string, string, string, string];
  if (!tail) return null;
  const times = /^[x×]\s*(?=[^\sx×])/iu.exec(tail);
  const found = (rest: string, said = ""): Found | null => {
    const amount = amountIn(digits, said);
    return amount && { ...amount, rest };
  };
  if (times && !DIMENSION.test(tail) && (gap || !/^x\d/iu.test(tail) || NUMBERED.test(tail.slice(1).split(" ")[0]!))) return found(tail.slice(times[0].length));
  const unit = new RegExp(`^(${UNIT_WORDS})\\.?(?=\\s)\\s+(?:of\\s+)?(?!${NOT_ITS_UNIT})(\\S.*)$`, "iu").exec(tail);
  if (unit) return found(unit[2]!, unit[1]);
  if (!gap || IS_SIZE.test(tail) || DIMENSION.test(tail) || NUMBERED.test(digits) || known.names.has(nameKey(text))) return null;
  return found(tail);
}

const TRAILING = [
  // PETG black 800 g, M3 nuts (about 100 pcs), epoxy 2x
  new RegExp(`^(.+?)[\\s:=(-]+(${ROUGHLY}\\s*)?(${NUMBER})\\s*(${UNIT_WORDS}|x)\\.?(?:\\s+${WOUND})?\\)?$`, "iu"),
  // M3 nuts x100, but not M3 x 12
  new RegExp(`^(.*[^\\d\\s])\\s*[x×]\\s*()(${NUMBER})()$`, "iu"),
  // M3 nuts: 100, solder (2), washers - about 200
  new RegExp(`^(.+?)(?:\\s*[:=]\\s*|\\s+[-–]\\s+|\\s*\\()(${ROUGHLY}\\s*)?(${NUMBER})()\\)?$`, "iu"),
  // washers about 200
  new RegExp(`^(.+?)\\s+(${ROUGHLY}\\s*)(${NUMBER})()$`, "iu")
];

function trailingAmount(text: string, known: Known): Found | null {
  for (const pattern of TRAILING) {
    const match = pattern.exec(text);
    const amount = match && amountIn(match[3]!, match[4]);
    if (amount) return { ...amount, rest: match[1]!, about: Boolean(match[2]) };
  }
  const { before, last } = bareNumber(text);
  return last !== null && (SEVERAL.test(before) || known.names.has(nameKey(before))) ? { amount: last, unit: "pcs", rest: before } : null;
}

/** "M5 nuts 40": the last number, when it stands alone and is not part of what the thing is called. */
function bareNumber(text: string): { before: string; last: number | null } {
  const [, before = text, digits] = /^(.*\p{L}.*?)\s+([1-9]\d{0,5})$/u.exec(text) ?? [];
  return { before, last: digits === undefined || CALLED.test(before) || /[x×]$/iu.test(before) ? null : Number(digits) };
}

/** The name without its spool, and what is on it in grams. */
function unwound(found: Amount | null, name: string): { found: Amount | null; name: string } {
  if (!FILAMENT.test(name)) return { found, name };
  const [spool = "", weight, unit] = new RegExp(`^(?:an?\\s+)?(?:(${NUMBER})\\s*(kg|g)\\s+)?${WOUND}\\s+(?:of\\s+)?(?=\\S)`, "iu").exec(name) ?? [];
  const rest = name.slice(spool.length);
  if (weight) return { found: { amount: tidy((found?.amount ?? 1) * readNumber(weight, unit!)!), unit: normalUnit(unit!) }, name: rest };
  const wound = found ? /^(?:spool|roll|reel)$/u.test(found.unit) : spool !== "";
  // Nobody has put it on a scale.
  return { found: wound ? { amount: tidy((found?.amount ?? 1) * SPOOL_GRAMS), unit: "g", about: true } : found, name: rest };
}

const ONLY_AMOUNT = new RegExp(`^(${ROUGHLY}\\s*)?(${NUMBER})\\s*(?:(${UNIT_WORDS})\\.?(?:\\s+${WOUND})?|[x×])?$`, "iu");
/** "100 pcs", "about 200 g" and "half a bottle", with nothing else around it. */
function onlyAmount(part: string): Amount | null {
  const [, roughly, digits, unit] = ONLY_AMOUNT.exec(inDigits(`${part} `).trim()) ?? [];
  const amount = digits === undefined ? null : amountIn(digits, unit);
  return amount && { ...amount, about: Boolean(roughly) };
}
const FRESH = /^(?:brand[ -])?(?:new|unopened)$/iu;

function parseLine(text: string, known: Known, heading: string | null): Omit<Line, "key"> | null {
  // Bullets, boxes to tick and "1." are how the list was written, not what is in it.
  let line = summed(text.replace(/^\s*(?:[-–*•]\s+|[*•]|\d{1,3}[.)]\s+)?(?:\[[ x]?\]\s*)?/iu, "").trim());
  // A comma inside a number is a decimal comma.
  const parts = line.split(/\s*(?:(?<!\d),|,(?!\d)|[;\t|])\s*/u).filter((part, n) => part && (n === 0 || !FRESH.test(part)));
  if (parts.length === 0) return null;
  let place: string | null = null;
  let found: Amount | null = null;
  if (parts.length > 1) {
    // "Half a box" is an amount, though a box is a place too.
    if (!onlyAmount(parts.at(-1)!) && (place = readPlace(parts.at(-1)!, known))) parts.pop();
    const at = parts.findIndex((part, n) => n > 0 && onlyAmount(part));
    if (at > 0) {
      found = onlyAmount(parts[at]!);
      parts.splice(at, 1);
      if (!place && parts.length > 1 && (place = readPlace(parts.at(-1)!, known))) parts.pop();
    }
  }
  let { level, rest } = takeLevel(parts.join(", ").replace(/\s+\(?(?:brand[ -])?new\)?$/iu, ""));
  line = rest;
  if (!place) {
    const tail = /^(.+\S)\s+(?:(?:in|on|at)\s+(?:the\s+|my\s+)?|[@→]\s*|[-–]>?\s+)(\S.*)$/iu.exec(line);
    const end = tail && readPlace(tail[2]!, known);
    if (end) [place, line] = [end, tail![1]!];
  }
  if (!level) ({ level, rest: line } = takeLevel(line));
  line = inDigits(line).replace(PART_OF_ONE, (_, one, other) => (/half/iu.test(one ?? other) ? "0.5 " : "0.25 "));
  const rough = new RegExp(`^${ROUGHLY}\\s*(?=\\d|half|a\\s)`, "iu").exec(line);
  if (rough) line = line.slice(rough[0].length);
  if (!found) {
    const read = leadingAmount(line, known) ?? (known.names.has(nameKey(line)) ? null : trailingAmount(line, known));
    if (read) [found, line] = [read, read.rest];
  }
  ({ found, name: line } = unwound(found, line));
  // What a bottle holds, and not what is left in it: "Thread locker 10 ml, low". A spool is weighed.
  if (found && !found.about && (level === "low" || level === "out") && isMeasured(found.unit) && !FILAMENT.test(line)) [line, found] = [`${line.trim()} ${found.amount} ${found.unit}`, null];
  const name = sentence(properly(line).replace(/^(?:an?|some|the)\s+/iu, "").replace(/[\s.:-]+$/u, "").trim()).slice(0, 200);
  if (!name) return null;
  const maybe = found || level || known.names.has(nameKey(name)) ? null : bareNumber(name).last;
  return { name, amount: found?.amount ?? null, unit: found?.unit ?? "pcs", about: found !== null && Boolean(rough || found.about), level: found ? null : level, place: place ?? heading, kind: kindOf(name), maybe };
}

/** Every line of a list. A line such as "Drawer 4:" says where the ones below it live. */
export function parseLines(text: string, known: Known): Line[] {
  const seen = new Map<string, number>();
  const lines: Line[] = [];
  let heading: string | null = null;
  for (const raw of text.split(/\r?\n/u)) {
    const title = /^\s*(?:#+\s*)?(.+?)\s*:\s*$/u.exec(raw);
    const place = title && readPlace(title[1]!, known);
    if (place) {
      heading = place;
      continue;
    }
    const line = parseLine(raw, known, heading);
    if (!line) continue;
    const times = (seen.get(raw) ?? 0) + 1;
    seen.set(raw, times);
    lines.push({ key: `${raw}#${times}`, ...line });
  }
  return lines;
}
