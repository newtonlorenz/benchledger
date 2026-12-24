/** QR codes as one vector shape, so they are sharp at any printer resolution. */
import qrcode from "qrcode-generator";

export interface Code {
  /** Squares along one side, the quiet edge included. */
  size: number;
  path: string;
}

/** Scanners need a quiet edge of four squares. The white of the label provides the other two. */
const EDGE = 2;
const made = new Map<string, Code>();

function draw(text: string, level: "L" | "M"): Code {
  const key = level + text;
  const known = made.get(key);
  if (known) return known;
  const code = qrcode(0, level);
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  let path = "";
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) {
      if (!code.isDark(row, column)) continue;
      // Runs of dark squares are one rectangle: hairlines between squares would confuse a scanner.
      let end = column;
      while (end + 1 < count && code.isDark(row, end + 1)) end += 1;
      path += `M${column + EDGE} ${row + EDGE}h${end - column + 1}v1h-${end - column + 1}z`;
      column = end;
    }
  }
  const drawn = { size: count + 2 * EDGE, path };
  made.set(key, drawn);
  return drawn;
}

/** Squares smaller than this give some damage protection up to become larger. */
const COMFORTABLE = 0.36;
/** Squares smaller than this are a gamble for a phone camera and a 203 dpi printer. */
const SMALLEST = 0.24;

export function codeFor(text: string, side: number): Code & { risky: boolean } {
  const sturdy = draw(text, "M");
  const code = side / sturdy.size >= COMFORTABLE ? sturdy : draw(text, "L");
  return { ...code, risky: side / code.size < SMALLEST };
}
