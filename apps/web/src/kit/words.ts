/** How values are said on screen. One place, so the same thing always has the same words. */
import type { CheckResult, Confidence, FactBasis, FileKind, ItemKind, Level, MachineType, NeedState, NoteType, OrderStatus, Outcome, RunProcess, RunStatus, Stage, StockStatus, Verdict } from "@benchledger/core/contract";
import { spoken, unitWord } from "@benchledger/core/units";

export const STAGE: Record<Stage, string> = { idea: "Idea", design: "Designing", source: "Getting parts", make: "Making", test: "Testing", done: "Done" };
export const VERDICT: Record<Verdict, string> = { untested: "No result yet", works: "Works", needs_work: "Needs work", failed: "Failed" };
export const NEED: Record<NeedState, string> = { have: "Have it", check: "Check first", ordered: "On its way", make: "To make", buy: "To buy", decide: "To decide" };
export const OUTCOME: Record<Outcome, string> = { good: "Good", usable: "Usable", failed: "Failed" };
export const PROCESS: Record<RunProcess, string> = { print: "Print", mill: "Milling", laser: "Laser", solder: "Soldering", assemble: "Assembly", flash: "Firmware", other: "Other" };
export const RUN_STATUS: Record<RunStatus, string> = { planned: "Planned", running: "Under way", done: "Done", cancelled: "Cancelled" };
export const STOCK: Record<StockStatus, string> = { in_stock: "In stock", low: "Low", out: "None left", on_order: "On its way", wanted: "To buy", unknown: "Not counted" };
export const KIND: Record<ItemKind, string> = { part: "Part", material: "Material", consumable: "Consumable", tool: "Tool", machine: "Machine" };
export const KINDS: Record<ItemKind, string> = { part: "Parts", material: "Materials", consumable: "Consumables", tool: "Tools", machine: "Machines" };
export const LEVEL: Record<Level, string> = { plenty: "Plenty", low: "Running low", out: "None left" };
export const MACHINE: Record<MachineType, string> = { "3d_printer": "3D printer", cnc: "CNC", laser: "Laser", electronics: "Electronics", sewing: "Sewing", other: "Other" };
export const NOTE: Record<NoteType, string> = { note: "Note", decision: "Decision", fact: "Measurement", lesson: "Lesson", problem: "Problem" };
export const ORDER: Record<OrderStatus, string> = { ordered: "Ordered", shipped: "Shipped", arrived: "Arrived", cancelled: "Cancelled" };
export const FILE: Record<FileKind, string> = { model: "Model", slice: "Sliced plate", gcode: "Toolpath", board: "Circuit board", firmware: "Firmware", drawing: "Drawing", image: "Picture", document: "Document", code: "Code", other: "File" };
export const CHECK: Record<CheckResult, string> = { pending: "Not checked", pass: "Passed", fail: "Failed" };
/** How a fact is known. */
export const BASIS: Record<FactBasis, string> = { measured: "Measured", spec: "Datasheet or model", assumed: "Assumed", told: "You said so" };

const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const tiny = new Intl.NumberFormat("en-GB", { maximumSignificantDigits: 2 });

/** Once a thousand of these is reached, the bigger one is easier to picture. */
const THOUSAND: Record<string, string> = { g: "kg", ml: "l", mm: "m" };
/** A number never loses its unit at the end of a line. */
const together = (value: string, unit: string): string => `${value}\u00a0${unit}`;

/** "50 pcs", "2 rolls", "1.2 kg", and "30 g" also of what is kept in kilograms. */
export function amount(quantity: number, kept: string): string {
  const [value, unit] = spoken(quantity, kept);
  const bigger = Math.abs(value) >= 1000 ? THOUSAND[unit] : undefined;
  if (bigger) return together(number.format(value / 1000), bigger);
  // A little is not nothing.
  return together((value !== 0 && Math.abs(value) < 0.01 ? tiny : number).format(value), unitWord(value, unit));
}

/** What is there and how sure we are: "50 pcs", "About 800 g", "Plenty", "Not counted". */
export function stock(item: { quantity: number | null; unit: string; level: Level | null; confidence: Confidence; kind?: ItemKind; status?: StockStatus }): string {
  if (item.status === "wanted") return STOCK.wanted;
  if (item.quantity === null) return item.level ? LEVEL[item.level] : item.kind === "machine" || item.kind === "tool" ? "Have it" : "Not counted";
  if (item.quantity === 0) return LEVEL.out;
  const said = amount(item.quantity, item.unit);
  return item.confidence === "estimated" ? `About ${said}` : item.confidence === "unverified" ? `${said}, not counted` : said;
}

export function money(value: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: currency ?? "EUR", maximumFractionDigits: value % 1 === 0 && value >= 100 ? 0 : 2 }).format(value);
  } catch {
    return `${number.format(value)} ${currency ?? ""}`.trim();
  }
}

/** "1 h 24 min", "3 min". */
export function duration(minutes: number): string {
  const whole = Math.max(1, Math.round(minutes));
  const days = Math.floor(whole / 1440);
  const hours = Math.floor((whole % 1440) / 60);
  const rest = whole % 60;
  if (days) return `${days} d ${hours} h`;
  return hours ? (rest ? `${hours} h ${rest} min` : `${hours} h`) : `${rest} min`;
}

/** "about 8 hours", for when minutes would only be noise. */
export function roughly(minutes: number): string {
  if (minutes < 90) return `about ${Math.max(5, Math.round(minutes / 5) * 5)} min`;
  const hours = Math.round(minutes / 60);
  return hours < 36 ? `about ${hours} hours` : `about ${Math.round(hours / 24)} days`;
}

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long" });
/** "2026-12-24" is that day here, not at midnight in Greenwich. */
const isDay = (iso: string): boolean => iso.length === 10;
const dateOf = (iso: string): Date => new Date(isDay(iso) ? `${iso}T00:00` : iso);
const midnight = (date: Date): number => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Days from today, counting midnights: tomorrow is 1. */
export const daysAway = (iso: string, now = new Date()): number => Math.round((midnight(dateOf(iso)) - midnight(now)) / 86_400_000);

/** "just now", "12 min ago", "today 14:05", "yesterday", "Monday", "3 Dec". */
export function ago(iso: string, now = new Date()): string {
  const date = dateOf(iso);
  const minutes = (now.getTime() - date.getTime()) / 60_000;
  if (minutes < 0) return due(iso, now);
  const days = -daysAway(iso, now);
  if (isDay(iso) && days === 0) return "today";
  if (minutes < 1.5) return "just now";
  if (minutes < 60) return `${Math.round(minutes)} min ago`;
  if (days === 0) return `today ${clock.format(date)}`;
  if (days === 1) return "yesterday";
  if (days < 7) return weekday.format(date);
  return (date.getFullYear() === now.getFullYear() ? shortDay : longDay).format(date);
}

/** "today", "tomorrow", "Thursday", "3 Jan", "2 days late". */
export function due(iso: string, now = new Date()): string {
  const days = daysAway(iso, now);
  const date = dateOf(iso);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 0) return days === -1 ? "1 day late" : `${-days} days late`;
  return days < 7 ? weekday.format(date) : shortDay.format(date);
}

/** The same in a sentence. "due Friday", but "3 days late", because no shop promises that. */
export const dueWords = (iso: string, now = new Date(), before = "due"): string => (daysAway(iso, now) < 0 ? due(iso, now) : `${before} ${due(iso, now)}`);

export const day = (iso: string): string => longDay.format(dateOf(iso));
export const fullDate = (iso: string): string => (isDay(iso) ? day(iso) : `${day(iso)}, ${clock.format(dateOf(iso))}`);

/** What to say when something has been undone. Undoing a removal brings the thing back, and says so. */
export const takenBack = (summary: string): string => summary.replace(/^Undone: Removed (.+?)(?: from (?:stock|the orders))?$/u, "Brought back: $1");

/** The workshop answers assistants in codes and with advice on what to send next. A person needs only what happened. */
export const forPeople = (notes: readonly string[]): string => notes.map((note) => note.replace(/ \([A-Z]-\d+\)/gu, "").replace(/ (?:Send|If [^.]+, send) .+$/u, "")).join(" ");

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function fileSize(bytes: number): string {
  if (bytes < 1000) return together(String(bytes), "B");
  if (bytes < 1_000_000) return together(number.format(Math.round(bytes / 1000)), "kB");
  return together(number.format(Math.round(bytes / 100_000) / 10), "MB");
}

const UNITS: Record<string, string> = { c: "°C", mm: "mm", mm_s: "mm/s", mm_min: "mm/min", mm_s2: "mm/s²", mm3_s: "mm³/s", in_min: "in/min", percent: "%", rpm: "rpm", v: "V", ma: "mA", a: "A", w: "W", ohm: "Ω", g: "g", ml: "ml", kg: "kg", nm: "nm", s: "s", min: "min", um: "µm", mah: "mAh", cm3: "cm³" };
/** Settings are looked up to be used again, so nothing is rounded away: a layer of 0.125 mm is not 0.13. */
const exact = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 4 });
/** Names that leave out what they are about. */
const NAMED: Record<string, string> = { nozzle: "nozzle_size_mm", nozzle_mm: "nozzle_size_mm" };

/** "nozzle_c: 215" becomes ["Nozzle", "215 °C"]. */
export function setting(name: string, value: string | number): [label: string, value: string] {
  const key = NAMED[name] ?? name;
  const match = /^(.+?)_(mm_s2|mm3_s|mm_min|mm_s|in_min|[a-z0-9]{1,7})$/iu.exec(key);
  const unit = match ? UNITS[match[2]!.toLowerCase()] : undefined;
  const words = (unit ? match![1]! : key).replaceAll("_", " ").trim();
  const said = typeof value === "number" ? exact.format(value) : value;
  // "215-220" still needs its unit. "0.4 mm" has one, and "auto" has none.
  const bare = /^[^\p{L}%°]+$/u.test(said);
  return [words.charAt(0).toUpperCase() + words.slice(1), unit && bare ? `${said} ${unit}` : said];
}
