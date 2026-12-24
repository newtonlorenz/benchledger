/** Which things a counting round goes past, and what came of it. */
import type { Item } from "@benchledger/core/contract";
import { byName, nameKey } from "../../flows/stock-names.js";
import { stepOf, tidy } from "../../flows/stock-units.js";
import { say } from "../../kit/index.js";
import { isNotHereYet } from "./find.js";

type RoundKind = "never" | "old" | "all";
export type Round = { place: string } | { kind: RoundKind };

const DAY = 86_400_000;
/** After three months a number says more about the past than about the drawer. */
const OLD = 90 * DAY;
/** Counted this recently, it belongs to the round that was just interrupted. */
const RECENT = DAY / 2;

const age = (item: Item, now: number): number => (item.countedAt ? now - Date.parse(item.countedAt) : Infinity);
export const isCountable = (item: Item): boolean => item.kind !== "machine" && !isNotHereYet(item);
/** A number that nobody has counted. */
const isGuess = (item: Item): boolean => item.quantity !== null && item.confidence !== "counted";
/** "Plenty" and a tool that is simply there are answers too, so nobody is sent after them. */
const hasNoNumber = (item: Item): boolean => item.quantity === null && item.level === null && item.kind !== "tool";
const isUncounted = (item: Item): boolean => isCountable(item) && (isGuess(item) || hasNoNumber(item));

/** What there is to count, in two numbers that mean the same everywhere. */
export function uncounted(items: readonly Item[]): { guesses: number; without: number } {
  const open = items.filter(isUncounted);
  const guesses = open.filter(isGuess).length;
  return { guesses, without: open.length - guesses };
}
/** Somebody called it low without saying from when. A number alone would quietly take that back. */
export const asksIfLow = (item: Item): boolean => item.level === "low" && item.lowAt === null;
/** The warning that keeps this amount low, just above it. */
export const stillLow = (amount: number, unit: string): number => (Number.isInteger(amount) ? amount + stepOf(unit) : tidy(amount * 1.1));

export const isOldCount = (item: Item, now: number): boolean => isCountable(item) && item.confidence === "counted" && age(item, now) > OLD;

export function readRound(params: URLSearchParams): Round | null {
  const place = params.get("place");
  if (place) return { place };
  const kind = params.get("round");
  return kind === "never" || kind === "old" || kind === "all" ? { kind } : null;
}

export const titleOf = (round: Round): string => ("place" in round ? round.place : { never: "Not counted yet", old: "Not counted for months", all: "Everything" }[round.kind]);

/** The things to go past, place by place. What was counted a moment ago is left out, so an interrupted round goes on where it stopped. */
export function queueFor(items: readonly Item[], round: Round, now: number): Item[] {
  const wanted = items.filter((item) => {
    if ("place" in round) return isCountable(item) && nameKey(item.location ?? "") === nameKey(round.place);
    return round.kind === "never" ? isUncounted(item) : round.kind === "old" ? isOldCount(item, now) : isCountable(item);
  });
  const left = wanted.filter((item) => age(item, now) > RECENT);
  return (left.length ? left : wanted).sort((a, b) => Number(!a.location) - Number(!b.location) || byName(a.location ?? "", b.location ?? "") || byName(a.name, b.name));
}

/** What to say about one place when choosing where to start. */
export function freshness(items: readonly Item[], now: number): { text: string; done: boolean } {
  const { guesses, without } = uncounted(items);
  if (guesses + without) return { text: [guesses && `${guesses} only a guess`, without && `${without} without a number`].filter(Boolean).join(", "), done: false };
  const counted = items.filter((item) => isCountable(item) && item.countedAt);
  if (counted.length === 0) return { text: "Counting is optional here", done: true };
  const oldest = counted.reduce((a, b) => (Date.parse(a.countedAt!) < Date.parse(b.countedAt!) ? a : b));
  return { text: `Counted ${say.ago(oldest.countedAt!, new Date(now))}`, done: age(oldest, now) < OLD };
}

export type Answer = { count: number; lowAt?: number } | { level: "plenty" | "low" } | "skipped";

export interface Outcome {
  counted: number;
  skipped: Item[];
  /** Turned out different from what was on record. */
  changed: { item: Item; now: number }[];
  /** Had no number before. */
  fresh: { item: Item; now: number }[];
}

/** The lines worth reading afterwards: what is new or turned out different, and what was passed over. */
export function outcome(queue: readonly Item[], answers: ReadonlyMap<string, Answer>): Outcome {
  const found: Outcome = { counted: 0, skipped: [], changed: [], fresh: [] };
  for (const item of queue) {
    const answer = answers.get(item.id);
    if (!answer || answer === "skipped") {
      found.skipped.push(item);
      continue;
    }
    found.counted += 1;
    if (!("count" in answer)) continue;
    if (item.quantity === null) found.fresh.push({ item, now: answer.count });
    else if (answer.count !== item.quantity) found.changed.push({ item, now: answer.count });
  }
  return found;
}

export function sayOutcome({ counted, changed, fresh }: Outcome): string {
  if (counted === 0) return "Nothing was counted this time.";
  const news = [
    changed.length > 0 && `${changed.length} ${changed.length === 1 ? "was" : "were"} different from what we thought.`,
    fresh.length > 0 && `${fresh.length === counted ? (counted === 1 ? "It" : "They") : fresh.length} had no number before.`
  ].filter(Boolean);
  return [`${say.plural(counted, "thing")} counted.`, ...(news.length ? news : ["Every number was right."])].join(" ");
}
