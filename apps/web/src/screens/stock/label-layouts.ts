/** Label sizes, where they sit on a sheet, and how large their text can be. All in millimetres. */
export interface Layout {
  id: string;
  name: string;
  group: "Label printer" | "A4 sheets" | "Letter sheets";
  page: { w: number; h: number };
  label: { w: number; h: number };
  columns: number;
  rows: number;
  gap: number;
  /** Plain paper: print lines to cut along. */
  cut?: true;
}

const printer = (id: string, name: string, w: number, h: number): Layout => ({ id, name, group: "Label printer", page: { w, h }, label: { w, h }, columns: 1, rows: 1, gap: 0 });
const A4 = { w: 210, h: 297 };
const LETTER = { w: 215.9, h: 279.4 };

/** Sticker sheets are centred on their page, so the margins follow from the rest. */
export const LAYOUTS: readonly Layout[] = [
  printer("50x30", "50 x 30 mm", 50, 30),
  printer("62x29", "62 x 29 mm", 62, 29),
  printer("89x36", "89 x 36 mm", 89, 36),
  printer("tape12", "12 mm tape", 50, 12),
  { id: "a4-21", name: "21 per page, 63.5 x 38.1 mm", group: "A4 sheets", page: A4, label: { w: 63.5, h: 38.1 }, columns: 3, rows: 7, gap: 2.5 },
  { id: "a4-65", name: "65 per page, 38.1 x 21.2 mm", group: "A4 sheets", page: A4, label: { w: 38.1, h: 21.2 }, columns: 5, rows: 13, gap: 2.5 },
  { id: "a4-plain", name: "Plain paper, cut them out", group: "A4 sheets", page: A4, label: { w: 60, h: 30 }, columns: 3, rows: 9, gap: 0, cut: true },
  { id: "letter-30", name: "30 per page, 2 5/8 x 1 in", group: "Letter sheets", page: LETTER, label: { w: 66.675, h: 25.4 }, columns: 3, rows: 10, gap: 3.175 },
  { id: "letter-10", name: "10 per page, 4 x 2 in", group: "Letter sheets", page: LETTER, label: { w: 101.6, h: 50.8 }, columns: 2, rows: 5, gap: 4.7625 },
  { id: "letter-plain", name: "Plain paper, cut them out", group: "Letter sheets", page: LETTER, label: { w: 60, h: 30 }, columns: 3, rows: 8, gap: 0, cut: true }
];
export const perPage = (layout: Layout): number => layout.columns * layout.rows;

/** The left and top edge of the sticker with this number on its sheet. */
export function positionOf(layout: Layout, slot: number): { x: number; y: number } {
  const { page, label, columns, rows, gap } = layout;
  const left = (page.w - columns * label.w - (columns - 1) * gap) / 2;
  const top = (page.h - rows * label.h) / 2;
  return { x: left + (slot % columns) * (label.w + gap), y: top + Math.floor(slot / columns) * label.h };
}

/** Deals labels over sheets, leaving out the stickers that were used before. */
export function sheetsOf<T>(labels: readonly T[], layout: Layout, skip: number): { slot: number; label: T }[][] {
  const size = perPage(layout);
  const sheets: { slot: number; label: T }[][] = [];
  labels.forEach((label, n) => {
    const at = n + (size > 1 ? skip : 0);
    (sheets[Math.floor(at / size)] ??= []).push({ slot: at % size, label });
  });
  return sheets;
}

// ------------------------------------------------------------ text

const LINE = 1.15;
/** How wide a bold letter is, as a share of its size. Rather too wide than cut off. */
const widthOf = (word: string): number => [...word].reduce((sum, letter) => sum + (/[iljtfr.,:;|!'1 ()/-]/u.test(letter) ? 0.38 : /[mwMW@%]/u.test(letter) ? 0.95 : /[A-Z0-9]/u.test(letter) ? 0.68 : 0.6), 0);

/** How many lines a text takes at one size, or null when a word is wider than the line. */
function linesAt(words: readonly string[], size: number, width: number): number | null {
  let lines = 1;
  let used = 0;
  for (const word of words) {
    const wide = widthOf(word) * size;
    if (wide > width) return null;
    const next = used === 0 ? wide : used + 0.3 * size + wide;
    if (next <= width) used = next;
    else [lines, used] = [lines + 1, wide];
  }
  return lines;
}

interface Fitted {
  /** Letter height in mm. */
  size: number;
  /** After this many lines the rest is cut off. */
  lines: number;
}

function largestThatFits(words: readonly string[], width: number, height: number, largest: number, smallest: number, most: number): Fitted | null {
  for (let size = largest; size >= smallest; size -= 0.1) {
    const lines = linesAt(words, size, width);
    if (lines !== null && lines <= most && lines * size * LINE <= height) return { size: Math.round(size * 10) / 10, lines };
  }
  return null;
}

/** Keeps "5.7 mm" together, so a size is never torn over two lines. */
export const holdSizes = (text: string): string => text.replace(/(\d) (?=(?:mm|cm|m|g|kg|ml|l|V|A|W|pin|pins)\b)/gu, "$1\u00a0");

/** The largest text that fits. Never smaller than can be read at arm's length: then the end is cut off instead. */
export function fitText(text: string, width: number, height: number, largest: number, smallest = 1.9): Fitted {
  const words = text.split(" ").filter(Boolean);
  const best = largestThatFits(words, width, height, largest, smallest, Infinity);
  // "Drawer 4" on one line is found faster than a little larger on two.
  const flat = best && best.lines > 1 ? largestThatFits(words, width, height, largest, best.size * 0.65, 1) : null;
  return flat ?? best ?? { size: smallest, lines: Math.max(1, Math.floor(height / (smallest * LINE))) };
}
