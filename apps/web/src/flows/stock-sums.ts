/** Works out what a line leaves to the reader, so that every list is read alike: in stock, for a project and in an order. */
import { UNIT_WORDS, readNumber } from "./stock-units.js";

const END = "(?![\\p{L}\\p{N}])";
/** After a number these make a size, not an amount: 3 mm acrylic, 9 V battery, 10k resistor. */
export const SIZE = `(?:mm|cm|mm2|inch|in|v|a|w|k|ma|mah|ohms?|ω|nf|uf|µf|pf|k?hz|mhz|[gmk]b|awg|deg|°c?|%|pins?|way|ch|channel|["”'])${END}`;
/** "2 box cutters" and "1 set square" are no boxes and no set. */
export const NOT_ITS_UNIT = `(?:cutters?|openers?|clamps?|pins?|squares?|lights?|bus)${END}`;
/** Parts that are called by a number. */
export const NUMBERED = /^(?:18650|21700|14500|6\d\d|555|78\d\d|20[2-6]0|4040)$/u;

const FRACTION = new RegExp(`(?<![\\d/.,x×])(?:\\d+\\s*(?=[½¼¾⅓⅔⅛])|\\d+\\s+(?=\\d+/))?(?:[½¼¾⅓⅔⅛]|\\d{1,2}/[1-9]\\d?)(?=\\s*(?:${UNIT_WORDS})${END})`, "giu");
const PIECES = "(?:pcs?|pieces?)\\.?";
const PACKS = new RegExp(`(?<![\\p{L}\\p{N}])(?:(\\d+)\\s*(?:[x×]\\s*)?|an?\\s+)?(?:packs?|packets?|box(?:es)?|bags?|sets?|cartons?)\\s+of\\s+(\\d{1,3}[.,]\\d{3}|\\d+)(?:\\s*${PIECES})?${END}(?!\\s*(?:${SIZE}|(?:g|kg|m|ml|l)${END})|\\s*[x×]\\s*\\d|[.,/]\\d)`, "giu");
const TIMES = new RegExp(`(?<![\\p{L}\\d.,])(\\d+)\\s*[x×]\\s*(\\d{1,3}[.,]\\d{3}|\\d+)\\s*${PIECES}${END}`, "giu");

/** "2 1/2 kg" is 2.5 kg, and "2 packs of 50 screws" is 2 x 50 pcs of them. */
export const spelledOut = (line: string): string =>
  line
    .replace(FRACTION, (said) => String(readNumber(said)))
    .replace(PACKS, (said, packs: string | undefined, size: string) => (NUMBERED.test(size) ? said : `${packs && packs !== "1" ? `${packs} x ` : ""}${size} pcs`));

/** The same with everything added up: 100 pcs. */
export const summed = (line: string): string => spelledOut(line).replace(TIMES, (_, packs: string, size: string) => `${Number(packs) * readNumber(size, "pcs")!} pcs`);
