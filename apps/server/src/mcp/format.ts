/** Small words and numbers for results that a model reads. */
import { unitWord } from "@benchledger/core/units";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "3 Dec", or "3 Dec 2025" when the year is not the current one. */
export function date(value: string, now: Date): string {
  // A plain day has no time zone, so it must not be moved into one.
  const [year, month, day] = /^\d{4}-\d{2}-\d{2}$/u.test(value) ? value.split("-").map(Number) : partsOf(new Date(value));
  if (year === undefined || month === undefined || day === undefined || Number.isNaN(year)) return value;
  const short = `${day} ${MONTHS[month - 1] ?? "?"}`;
  return year === now.getFullYear() ? short : `${short} ${year}`;
}

const partsOf = (value: Date): number[] => [value.getFullYear(), value.getMonth() + 1, value.getDate()];

/** "18:40 GMT+1": a server may live in another time zone than its people. */
export const clock = (value: Date): string => value.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZoneName: "short" });

/** "3 Dec 18:40 GMT+1". Only the day when nobody knows the time. */
export const moment = (value: string, now: Date): string => (value.includes("T") ? `${date(value, now)} ${clock(new Date(value))}` : date(value, now));

export const number = (value: number): string => String(Number(value.toFixed(Math.abs(value) >= 100 ? 1 : 3)));

/** "12 pcs", "1 pc", "0.4 mm". A bare amount when there is no unit. */
export const amount = (value: number, unit: string | null | undefined): string => (unit ? `${number(value)} ${unitWord(value, unit)}` : number(value));

export function duration(minutes: number): string {
  const whole = Math.round(minutes);
  if (whole < 1) return "under a minute";
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  return [hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ");
}

export function bytes(size: number): string {
  if (size < 1000) return `${size} bytes`;
  if (size < 999_500) return `${Math.round(size / 1000)} KB`;
  return size < 999_500_000 ? `${number(Number((size / 1e6).toFixed(1)))} MB` : `${number(Number((size / 1e9).toFixed(1)))} GB`;
}

/** Two decimals, or more when the thing costs less than a cent. */
export const money = (value: number, currency: string | null | undefined): string => `${value > 0 && value < 0.01 ? Number(value.toPrecision(2)) : value.toFixed(2)}${currency ? ` ${currency}` : ""}`;

export const size = (box: { x: number; y: number; z?: number }): string =>
  `${[box.x, box.y, box.z].filter((side) => side !== undefined).map(number).join(" x ")} mm`;

export const count = (total: number, one: string, many = `${one}s`): string => `${total} ${total === 1 ? one : many}`;

/** "nozzle_c 215, bed_c 65" */
export const settings = (specs: Readonly<Record<string, string | number>>, limit = 24): string => {
  const entries = Object.entries(specs);
  const shown = entries.slice(0, limit).map(([key, value]) => `${key} ${value}`);
  return flat([...shown, ...(entries.length > limit ? [`and ${entries.length - limit} more`] : [])].join(", "));
};

/** Everything on one line, so that a name with a line break in it cannot start a heading of its own. */
export const flat = (value: string): string => value.replace(/[\s\u0085]+/gu, " ").trim();

/** Text on one line, cut at a word when it is too long. */
export function clip(value: string, max = 240): string {
  const line = flat(value);
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 3);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > max / 2 ? space : cut.length).trimEnd()}...`;
}

/** Somebody's own text with its line breaks. Every line is marked, so it cannot pass for ours. */
export function quote(value: string, max: number, more: string): string {
  const text = value.trim();
  const lines = (text.length <= max ? text : `${text.slice(0, max).trimEnd()}...`).split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/u);
  return [...lines.map((line) => `> ${line}`.trimEnd()), ...(text.length <= max ? [] : [`(${more})`])].join("\n");
}

/** A label with somebody's text: on the same line when it is one line, quoted below it otherwise. */
export function labelled(label: string, value: string, max: number, more: string): string {
  const text = value.trim();
  return text.length <= max && flat(text) === text ? `${label} ${text}` : `${label}\n${quote(text, max, more)}`;
}

type Piece = string | null | undefined | false;

/** Joins what is there on one line and leaves out what is not. */
export const join = (pieces: readonly Piece[], separator = " · "): string => pieces.filter((piece): piece is string => Boolean(piece)).map(flat).join(separator);

/** Ends a sentence only when it has no ending of its own. */
export const sentence = (value: string): string => (/[.!?:]$/u.test(value) ? value : `${value}.`);

/** A bulleted list with a title, or nothing. `rest` says how to get what was cut. */
export function section(title: string, lines: readonly string[], options: { limit?: number; rest?: string; total?: number } = {}): string | null {
  if (lines.length === 0) return null;
  const limit = options.limit ?? lines.length;
  const hidden = (options.total ?? lines.length) - Math.min(limit, lines.length);
  return [
    `## ${title}`,
    ...lines.slice(0, limit).map((line) => `- ${flat(line)}`),
    ...(hidden > 0 ? [`- ${hidden} more${options.rest ? `: ${options.rest}` : ""}`] : [])
  ].join("\n");
}

export const page = (parts: readonly Piece[]): string => parts.filter(Boolean).join("\n\n");

/** Apps cut off or refuse very long answers. The longest parts give way first, and each says what it left out. */
export function fit(text: string, max = 40_000): string {
  if (text.length <= max) return text;
  const parts = text.split(/\n\n(?=## )/u);
  let room = max - parts.length * 200;
  let longest = Infinity;
  const bySize = parts.map(({ length }) => length).sort((a, b) => a - b);
  for (const [at, length] of bySize.entries()) {
    const share = Math.floor(room / (parts.length - at));
    if (length > share) {
      longest = Math.max(0, share);
      break;
    }
    room -= length;
  }
  return parts.map((part) => (part.length <= longest ? part : shorten(part, longest))).join("\n\n");
}

function shorten(part: string, max: number): string {
  const cut = part.slice(0, max);
  const kept = cut.slice(0, Math.max(cut.lastIndexOf("\n"), max / 2)).trimEnd();
  const left = part.slice(kept.length).split("\n").filter(Boolean).length;
  return `${kept}\n- ${count(left, "more line")} left out, because this answer was getting too long. Ask for this part alone, or open one thing with fetch.`;
}

/** Fences text so that nothing inside can end the fence early. */
export function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}${text.endsWith("\n") ? "" : "\n"}${fence}`;
}
