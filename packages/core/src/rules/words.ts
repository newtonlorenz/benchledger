/** How words are matched everywhere: search, names, stock lookups. */

/** What stands for the supplier when somebody bought a thing and did not say where. It is not a shop. */
export const SOME_SHOP = "Bought in a shop";

const fold = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[×✕]/gu, "x")
    // M3 x 8 and M3x8 are the same screw; 0.4 mm and 0.4mm the same nozzle.
    .replace(/(\d)\s*x\s*(?=\d)/gu, "$1x")
    .replace(/(\d)\s+(mm|cm|m|g|kg|v|a|w|ma|mah|ohm|k|nf|uf|pf|ml|l)\b/gu, "$1$2");

/** Lower-case words with punctuation removed. Decimal points stay inside numbers. */
export function words(value: string): string[] {
  return fold(value)
    .replace(/(?<=\d)[.,](?=\d)/gu, "\u0001")
    .replace(/[^\p{L}\p{N}\u0001]+/gu, " ")
    .replaceAll("\u0001", ".")
    .split(" ")
    .filter(Boolean);
}

/** Short names that a phone leaves in small letters. */
const SHORT = /(?<![\p{L}\p{N}])(?:pla|petg|abs|asa|tpu|pa|pc|cf|leds?|usb(?:-c)?|mdf|pcbs?|m(?=\d+(?:[.,]\d+)?(?:x\d|(?![\p{L}\p{N}]))))(?![\p{L}])/gu;

/** "pla black" is PLA black, and "m3x8 screws" are M3x8 screws. Whoever typed a capital has chosen the spelling. */
export const properly = (name: string): string => name.replace(SHORT, (word) => word.toUpperCase().replace(/(?<=LED|PCB)S$/u, "s"));

/** A form in which two spellings of one name are equal. A sign is part of the name: PLA+ is not PLA, and a -5 V supply is not a 5 V one. */
export function sameNameKey(value: string): string {
  const spelled = value
    .replace(/(?<=[\p{L}\p{N}])\+(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\+(?=\d)/gu, " plus ")
    .replace(/(?<![\p{L}\p{N}])[-\u2212](?=\d)/gu, " minus ");
  return words(spelled).join(" ") || value.trim().toLowerCase();
}

/**
 * Tests name keys for every word of this one. A word may be the start of a longer
 * one, unless it has a digit: M2 is not M2.5 or M20.
 */
export function holding(key: string): (other: string) => boolean {
  const parts = key.split(" ").map((word) => (/\d/u.test(word) ? ` ${word} ` : ` ${word}`));
  return (other) => parts.every((part) => ` ${other} `.includes(part));
}

/** Text to index: the words, plus hyphenated pairs run together so "heatset" finds "heat-set". */
export function indexText(value: string): string {
  const joined = [...fold(value).matchAll(/([\p{L}\p{N}]+)-([\p{L}\p{N}]+)/gu)].map((match) => `${match[1]}${match[2]}`);
  return [...words(value), ...joined].join(" ").replaceAll(".", "_");
}

const LETTERS = [..."abcdefghijklmnopqrstuvwxyz"];

/** One word as the start of a longer one. After a digit no other digit may follow: M3 is in M3x8, but Drawer 2 is not Drawer 24. */
function startOf(term: string, typing = false): string {
  const word = term.replaceAll(".", "_").replaceAll('"', "");
  return /\d$/u.test(word) && !typing ? `("${word}" OR ${LETTERS.map((letter) => `"${word}${letter}"*`).join(" OR ")})` : `"${word}"*`;
}

/** An FTS5 query that wants every word, each as a prefix. "typing" takes the last one for the start of a longer number: M3x1 of M3x10. Null when there is nothing to search for. */
export function matchQuery(value: string, mode: "all" | "typing" | "any" = "all"): string | null {
  const terms = words(value).slice(0, 16);
  if (terms.length === 0) return null;
  return terms.map((term, at) => startOf(term, mode === "typing" && at === terms.length - 1)).join(mode === "any" ? " OR " : " AND ");
}

export function slugify(value: string): string {
  return words(value).join("-").replaceAll(".", "-").slice(0, 60).replace(/-+$/u, "") || "project";
}

/** Questions that start like this ask for something else than one of two things: "Is it 5 or 6 mm?", "Which size, small or large?" */
const ASKS_OPENLY = /^(?:which|what|how|where|who|whose|when|why|whether|if|is|are|was|were|do|does|did|can|could|should|shall|will|would|has|have|may|must)\b/iu;

/**
 * The two answers that a question names: "Printed or opal acrylic?" is "Printed" and "Opal acrylic".
 * Null when that is not certain, because a button with half an answer is worse than none.
 */
export function choicesIn(question: string): [string, string] | null {
  const asked = question.trim().replace(/\s+/gu, " ");
  const quotes = [...asked.matchAll(/["\u201c\u201e\u2018][^"\u201c\u201d\u201e\u2018\u2019]*["\u201d\u2019]/gu)].map((match) => [match.index, match.index + match[0].length] as const);
  const ors = [...asked.matchAll(/,? or /giu)].filter(({ index }) => !quotes.some(([from, to]) => index > from && index < to));
  if (ors.length !== 1 || ASKS_OPENLY.test(asked)) return null;
  const [{ index, 0: or }] = ors as [RegExpExecArray];
  const sides = [asked.slice(0, index), asked.slice(index + or.length).replace(/\?$/u, "")].map((side) => side.trim());
  // Another comma, sentence or colon belongs to only one of the two, or names a third. "10 or 12 mm" is no answer on its own.
  if (!sides.every((side) => side.length >= 2 && side.length <= 70 && /\p{L}/u.test(side) && !/[,;:?!]|\.(?=\s|$)/u.test(side)) || /^not?\b/iu.test(sides[1]!)) return null;
  return sides.map((side) => `${side[0]!.toUpperCase()}${side.slice(1)}`) as [string, string];
}
