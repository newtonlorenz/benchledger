/**
 * A small built-in alphabet, so pictures have readable labels on servers with
 * no fonts installed. Each letter is seven rows of five dots, one character
 * per row: the row read as a binary number and written in base 32. Letters
 * with tails have two more rows below the line.
 */
const GLYPHS: Readonly<Record<string, string>> = {
  "0": "ehjlphe", "1": "4c4444e", "2": "eh168gv", "3": "v2421he", "4": "26aiv22", "5": "vgu11he", "6": "68guhhe", "7": "v124888", "8": "ehhehhe", "9": "ehhf12c",
  A: "ehhvhhh", B: "uhhuhhu", C: "ehggghe", D: "sihhhis", E: "vgguggv", F: "vgguggg", G: "ehgnhhf", H: "hhhvhhh", I: "e44444e", J: "72222ic", K: "hikokih", L: "ggggggv", M: "hrllhhh",
  N: "hhpljhh", O: "ehhhhhe", P: "uhhuggg", Q: "ehhhlid", R: "uhhukih", S: "fgge11u", T: "v444444", U: "hhhhhhe", V: "hhhhha4", W: "hhhllla", X: "hha4ahh", Y: "hhha444", Z: "v1248gv",
  a: "00e1fhf", b: "ggmphhu", c: "00egghe", d: "11djhhf", e: "00ehvge", f: "698s888", g: "00fhhhf1e", h: "ggmphhh", i: "40c444e", j: "2062222ic", k: "ggikoki", l: "c44444e", m: "00qllhh",
  n: "00mphhh", o: "00ehhhe", p: "00uhhhugg", q: "00fhhhf11", r: "00mpggg", s: "00ege1u", t: "88s8896", u: "00hhhjd", v: "00hhha4", w: "00hhlla", x: "00ha4ah", y: "00hhhhf1e", z: "00v248v",
  " ": "0000000", ".": "00000cc", ",": "0000c48", "-": "000e000", "+": "044v440", "(": "2488842", ")": "8422248", "/": "01248g0", ":": "0cc0cc0", _: "000000v", "=": "00v0v00", "#": "aavavaa"
};

const WIDTH = 5;
const HEIGHT = 7;

export type Rgb = readonly [red: number, green: number, blue: number];

/** An opaque picture with three bytes per pixel. */
export interface Canvas {
  width: number;
  height: number;
  data: Uint8Array;
}

export const textWidth = (text: string, size: number): number => (text.length * (WIDTH + 1) - 1) * size;
export const textHeight = (size: number): number => HEIGHT * size;

/** Writes text with its top left corner at x, y. `size` is the number of pixels per dot. */
export function drawText(canvas: Canvas, text: string, x: number, y: number, size: number, color: Rgb): void {
  let left = Math.round(x);
  for (const letter of text) {
    const glyph = GLYPHS[letter] ?? GLYPHS["#"]!;
    for (let row = 0; row < glyph.length; row += 1) {
      const dots = Number.parseInt(glyph[row]!, 32);
      for (let column = 0; column < WIDTH; column += 1) {
        if (dots & (1 << (WIDTH - 1 - column))) fillRect(canvas, left + column * size, Math.round(y) + row * size, size, size, color);
      }
    }
    left += (WIDTH + 1) * size;
  }
}

export function fillRect(canvas: Canvas, x: number, y: number, width: number, height: number, [red, green, blue]: Rgb): void {
  const [left, top] = [Math.max(0, Math.round(x)), Math.max(0, Math.round(y))];
  const right = Math.min(canvas.width, Math.round(x + width));
  const bottom = Math.min(canvas.height, Math.round(y + height));
  for (let row = top; row < bottom; row += 1) {
    for (let column = left; column < right; column += 1) {
      const at = (row * canvas.width + column) * 3;
      canvas.data[at] = red;
      canvas.data[at + 1] = green;
      canvas.data[at + 2] = blue;
    }
  }
}
