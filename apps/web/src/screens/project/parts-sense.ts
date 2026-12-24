/** What a parts list means for the person: what stops the build, and what to do about each line. */
import type { ItemBrief, Need, OpInput, Order } from "@benchledger/core/contract";
import { covers, sameThing } from "@benchledger/core/match";
import { convert, isMeasured, tidy } from "@benchledger/core/units";
import { UNIT_WORDS, readAmount } from "../../flows/stock-units.js";
import { say } from "../../kit/index.js";

export type Job = "decide" | "buy" | "make" | "check" | "ordered" | "ready" | "tools";
/** What needs a hand, in the order it holds a build up. */
export const TO_SETTLE: readonly Job[] = ["decide", "buy", "make", "check", "ordered"];
export const AT_HAND: readonly Job[] = ["ready", "tools"];

/** A missing tool is a job like any other. Only tools that are at hand stand apart. */
export const jobOf = (need: Need): Job => (need.state !== "have" ? need.state : need.reusable ? "tools" : "ready");

/** Optional lines come last in their group: they never stop a build. */
export function byJob(needs: readonly Need[]): Map<Job, Need[]> {
  const groups = new Map<Job, Need[]>([...TO_SETTLE, ...AT_HAND].map((job) => [job, []]));
  for (const need of [...needs].sort((a, b) => Number(a.optional) - Number(b.optional))) groups.get(jobOf(need))!.push(need);
  return groups;
}

/** The stock item a line would really use: its own, or a stand-in that would do. */
export const itemFor = (need: Need): ItemBrief | null => need.use ?? need.item;
export const standsIn = (need: Need): boolean => need.use !== null && need.item !== null && need.use.id !== need.item.id;
const INSTEAD = /^Use .+? \(I-\d+\) instead\. /u;

/** What to look for on the shelf, and what the list calls it when that is not in the name already. Nobody finds M4 screws in a drawer of M3 ones. */
export function namesOf(need: Need, item = itemFor(need)): { name: string; listed: string | null } {
  if (!item || need.state === "decide" || sameThing(item.name, need.name)) return { name: need.name, listed: null };
  return { name: item.name, listed: covers(item.name, need.name) ? null : need.name };
}

/** What was decided, unless the name that is shown says the same. */
export const decisionOf = (need: Need, shown: string): string | null => (need.decided && !sameThing(need.decided, shown) ? need.decided : null);

/** "Cable glands PG7, 8 pcs, Cabinet B." */
export const saidOf = (item: ItemBrief): string => [item.quantity !== null || item.level ? lowerFirst(say.stock(item)) : null, item.location].filter(Boolean).join(", ");
export const lowerFirst = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

/** Why a line has its state, without the place, which is shown on tape beside it. */
export function reasonOf(need: Need): string {
  if (need.state === "buy" && need.wentInto) return `Built into ${need.wentInto}`;
  const place = itemFor(need)?.location;
  const because = need.because.replace(INSTEAD, "");
  const reason = place && because.endsWith(`, ${place}`) ? because.slice(0, -place.length - 2) : because;
  return need.state === "buy" && need.short > 0 && need.short < need.quantity ? `${reason}, ${say.amount(need.short, need.unit)} short` : reason;
}

/** The whole finding in one sentence: can this be built, and if not, what is in the way? */
export function verdictOf(needs: readonly Need[], orders: readonly Order[], now = new Date()): string {
  const required = needs.filter((need) => !need.optional);
  const extras = needs.some((need) => need.optional && need.state !== "have");
  const count = (state: Need["state"]): number => required.filter((need) => need.state === state).length;
  const blocking = ([["decide", "to decide"], ["buy", "to buy"], ["make", "to make"], ["check", "to check"], ["ordered", "on the way"]] as const).map(([state, words]) => [count(state), words] as const).filter(([n]) => n > 0);
  if (blocking.length === 0) return extras ? "Everything you need is here. Only optional extras are missing." : "Everything is here. You can build this now.";
  if (blocking.length === 1 && count("ordered")) {
    const due = required.filter((need) => need.state === "ordered").map((need) => orderFor(need, orders)?.expectedAt ?? null);
    const last = due.every(Boolean) ? due.sort().at(-1) : null;
    return `${say.plural(count("ordered"), "part")} on the way${last ? `, ${say.dueWords(last, now, "expected")}` : ""}. Everything else ${extras ? "you need " : ""}is here.`;
  }
  // The group below counts these as well, and nobody should have to guess which number is right.
  const more = needs.filter((need) => need.optional && need.state === "buy").length;
  if (more && blocking.length === 1 && count("buy")) return `${say.plural(count("buy"), "part")} to buy, and ${more} that ${more === 1 ? "is" : "are"} optional.`;
  const said = blocking.map(([n, words], at) => (at === 0 ? `${say.plural(n, "part")} ${words}` : `${n} ${words}`));
  return `${said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : said[0]} before you can build this.${more ? ` ${more} more to buy ${more === 1 ? "is" : "are"} optional.` : ""}`;
}

/** The delivery that will bring a line, when one was ordered for it. */
export const orderFor = (need: Need, orders: readonly Order[]): Order | undefined =>
  orders.find((order) => (order.status === "ordered" || order.status === "shipped") && order.lines.some((line) => line.needId === need.id && line.received < line.quantity));

/** How many still have to go in. The others are in already, and nobody fetches or keeps those a second time. */
export const stillOf = (need: Need): number => tidy(Math.max(0, need.quantity - need.used));
export const isUsed = (need: Need): boolean => need.used > 0 && stillOf(need) === 0;

export const isSetAside = (need: Need): boolean => need.setAside > 0 && need.setAside >= stillOf(need);
/** Only what is on a shelf, and used up by building, can be held back from other projects. */
export const canSetAside = (need: Need): boolean => need.state === "have" && !need.reusable && need.item !== null && !standsIn(need) && (stillOf(need) > 0 || need.setAside > 0);

type StockLine = OpInput<"save_stock">["items"][number];
const MEASURED = new Set(["g", "kg", "m", "mm", "cm", "ml", "l", "sheet", "roll", "spool"]);

/** What a new stock item for this line is. */
export const newItem = (need: Need): StockLine => ({
  name: need.name, kind: need.reusable ? "tool" : MEASURED.has(need.unit) ? "material" : "part", ...(need.reusable ? {} : { unit: need.unit }), ...(need.spec ? { notes: need.spec } : {})
});

/** The shelf counts in one unit and the list in another, so only a person knows how much one of them is. */
export const unitsDiffer = (need: Need): boolean => need.state === "check" && !need.reusable && typeof need.use?.quantity === "number" && convert(need.quantity, need.unit, need.use.unit) === null;

const EACH = new RegExp(`(\\d[\\d.,]*\\s*(?:${UNIT_WORDS}))\\s+(?:each|apiece|a piece|per piece|for one|for each)\\b`, "iu");

/** The one question that settles it, the answer when the part says "15 g each" already, and what the line needs once somebody has answered. */
export function eachOf(need: Need, item: ItemBrief): { question: string; unit: string; written: number | null; line: (each: number) => { quantity: number; unit: string; note: string } } {
  const said = say.amount(need.quantity, need.unit);
  const line = (quantity: number, about: string) => ({ quantity: tidy(quantity), unit: item.unit, note: [need.note, `${said}, ${about}`].filter(Boolean).join("\n") });
  const each = [need.name, need.spec, need.note].map((words) => EACH.exec(words ?? "")?.[1]).find(Boolean);
  const written = (unit: string): number | null => (each ? readAmount(each, unit) : null);
  // "300 g" of something kept in rolls, or "2 pcs" of something kept in grams.
  return isMeasured(need.unit)
    ? { question: `How many ${need.unit} in one ${item.unit === "pcs" ? "piece" : item.unit}?`, unit: need.unit, written: written(need.unit), line: (each) => line(need.quantity / each, `${say.amount(each, need.unit)} in one ${item.unit === "pcs" ? "piece" : item.unit}`) }
    : { question: `How many ${item.unit} for one?`, unit: item.unit, written: written(item.unit), line: (each) => line(need.quantity * each, `${say.amount(each, item.unit)} each`) };
}

/** "I have it", as a stock change: enough for this line on top of what is already spoken for, and only as an estimate. */
export function haveEnough(need: Need): StockLine {
  const item = itemFor(need);
  const still = stillOf(need);
  if (!item) return need.reusable ? newItem(need) : { ...newItem(need), estimate: still };
  if (item.quantity === null) return item.unit === need.unit || need.reusable ? { item: item.id, estimate: still } : { item: item.id, level: "plenty" };
  if (item.unit !== need.unit && !need.reusable) return need.short > 0 ? { item: item.id, add: need.short, unit: need.unit } : { item: item.id, estimate: item.quantity };
  const elsewhere = need.reusable ? 0 : Math.max(0, item.quantity - (item.available ?? item.quantity) - need.setAside);
  return { item: item.id, estimate: Math.max(item.quantity + need.short, still + elsewhere) };
}
