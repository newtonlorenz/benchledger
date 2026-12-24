/** What a list of build steps adds up to. */
import type { BenchFile, Need, Step } from "@benchledger/core/contract";
import { say } from "../../kit/index.js";
import { isObject } from "../../viewer/facts.js";
import { namesOf, reasonOf } from "./parts-sense.js";

/** "about 37 min", or "at least 37 min" when somebody left a step without a time. */
export function timeFor(steps: readonly Step[]): string | null {
  const timed = steps.filter((step) => step.minutes !== null);
  if (timed.length === 0) return null;
  return `${timed.length === steps.length ? "about" : "at least"} ${say.duration(timed.reduce((sum, step) => sum + step.minutes!, 0))}`;
}

export function progressOf(steps: readonly Step[]): string {
  const left = steps.filter((step) => !step.done);
  const time = timeFor(left);
  if (left.length === 0) return `All ${steps.length > 1 ? `${steps.length} steps are` : "of it is"} done.`;
  if (left.length === steps.length) return `${say.plural(steps.length, "step")}${time ? `, ${time}` : ""}.`;
  return `${steps.length - left.length} of ${steps.length} steps done${time ? `, ${time} left` : ""}.`;
}

/** Several steps can take from the same line, and nobody wrote down how many each. Then the amount is for the whole build, and says so. */
export const isShared = (need: Need, steps: readonly Step[]): boolean => steps.filter((step) => step.needIds.includes(need.id)).length > 1;

/** "8 pcs M3 insert", and for a single thing just its name. In a row of names the short one of the list reads better, as long as it is the same thing. */
export function partSaid(need: Need, shared: boolean): string {
  const { name, listed } = namesOf(need);
  return `${need.reusable || shared || (need.quantity === 1 && need.unit === "pcs") ? "" : `${say.amount(need.quantity, need.unit)} `}${listed ? name : need.name}`;
}

/** What this one step takes that is not here yet. */
export const missingFor = (step: Step, needs: readonly Need[]): Need[] => needs.filter((need) => step.needIds.includes(need.id) && !need.optional && need.state !== "have" && need.state !== "check");

/** "Soil moisture sensors: 1 of 2, the other is on its way." */
export function missingSaid(missing: readonly Need[]): string {
  const [need] = missing;
  if (!need || missing.length > 1) return `${missing.length} parts are missing.`;
  const why = need.state === "decide" ? "still to be decided" : reasonOf(need);
  return `${namesOf(need).name}: ${why.charAt(0).toLowerCase()}${why.slice(1)}.`;
}

/** What was passed over on the way to this step. Closing the lid is no good while something is still to go in. */
export function leftBehind(steps: readonly Step[], step: Step, needs: readonly Need[]): { step: Step; said: string } | null {
  const open = steps.slice(0, steps.indexOf(step)).filter((one) => !one.done);
  const [first] = open;
  if (!first || step.done) return null;
  const number = (one: Step): number => steps.indexOf(one) + 1;
  if (open.length > 2) return { step: first, said: `${open.length} steps before this one are not done.` };
  if (open.length === 2) return { step: first, said: `Steps ${number(first)} and ${number(open[1]!)} are not done.` };
  const missing = missingFor(first, needs).length;
  const why = missing ? `: ${say.plural(missing, "part")} ${missing === 1 ? "is" : "are"} missing` : "";
  return { step: first, said: `Step ${number(first)} is not done${why}.` };
}

/** A cutting plan or a datasheet is something to open. Everything else a step can have is a picture to look at. */
export const paperOf = (fileId: string | null, files: readonly BenchFile[]): BenchFile | null => files.find((file) => file.id === fileId && !isObject(file)) ?? null;

/** One step per line. Numbers and bullets from wherever it was copied are dropped. */
export const readSteps = (text: string): string[] =>
  text.split(/\r?\n/u).map((line) => line.trim().replace(/^(?:[-*+•–]|(?:step\s*)?\d{1,3}\s*[.):])\s+/iu, "").replace(/^\[[ xX]?\]\s*/u, "").slice(0, 200)).filter((line) => /[\p{L}\d]/u.test(line));
