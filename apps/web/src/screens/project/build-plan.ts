/** Where a build stands, worked out from the project itself. No screen code here. */
import type { Need, OpInput, ProjectDetail, Run, Step } from "@benchledger/core/contract";
import { convert, tidy } from "@benchledger/core/units";
import { isSetAside, itemFor, stillOf } from "./parts-sense.js";
import { missingFor } from "./steps-sense.js";

/** The code of a step, or one of the two places around the steps. */
export type Stage = string;
export const GATHER = "gather";
export const FINISH = "finish";

const isHere = (need: Need): boolean => need.state === "have" || need.state === "check";

/** What was made of the version on the bench. `since` is when the last one of several was finished: that is another box, with parts of its own. */
const madeOf = (project: ProjectDetail, since: string): Run[] => project.runs.filter((run) => run.versionId === (project.currentVersion?.id ?? null) && run.status === "done" && run.createdAt > since);

/** What has gone into it so far, in the unit of the shelf. What failed went into the bin. */
function usedSince(project: ProjectDetail, since: string): Map<string, number> {
  const used = new Map<string, number>();
  for (const use of madeOf(project, since).filter((run) => run.outcome !== "failed").flatMap((run) => run.materials)) {
    const item = project.needs.map(itemFor).find((one) => one?.id === use.itemId);
    const amount = item && use.amount !== null ? convert(use.amount, use.unit, item.unit) : null;
    if (item && amount !== null) used.set(item.id, (used.get(item.id) ?? 0) + amount);
  }
  return used;
}

const byWeight = (need: Need): boolean => itemFor(need)?.kind === "material" && ["g", "kg"].includes(itemFor(need)!.unit);

/** What still has to go in, each with the amount that is left. Nothing is fetched, or taken out of stock, a second time. */
export function toGather(project: ProjectDetail, since = ""): Need[] {
  // A part knows how many are in this version already, whichever way they got there. Another one of it starts at nothing.
  const isFirst = !since && project.stage !== "done";
  const used = usedSince(project, since);
  // Filament that went into the print is in the shade by now, whatever it weighed. Nobody has to fetch it to put the shade on.
  const printed = new Set(madeOf(project, "").filter((run) => run.process !== "assemble" && run.stockTaken).flatMap((run) => run.materials.flatMap((use) => use.itemId ?? [])));
  // What was used went into the parts that are needed before the optional ones.
  const inTurn = [...project.needs].sort((a, b) => Number(a.optional) - Number(b.optional));
  const rest = new Map(inTurn.map((need) => [need.id, restOf(need)]));
  return project.needs.flatMap((need) => rest.get(need.id)!);

  function restOf(need: Need): Need[] {
    const item = itemFor(need);
    if (!item || need.reusable) return [need];
    const wanted = convert(need.quantity, need.unit, item.unit);
    const had = Math.min(wanted ?? 0, used.get(item.id) ?? 0);
    if (had > 0) used.set(item.id, tidy(used.get(item.id)! - had));
    if (byWeight(need) && printed.has(item.id)) return [];
    const left = isFirst ? stillOf(need) : had > 0 ? convert(tidy(wanted! - had), item.unit, need.unit)! : need.quantity;
    return left > 0 || need.quantity <= 0 ? [{ ...need, quantity: left, used: 0 }] : [];
  }
}

/** Where somebody stopped, as this device remembers it. */
export interface Kept {
  stage: Stage | null;
  since: string;
}

/** Coming back leads to where somebody stopped, or else to the first open step whose parts are here. A fresh start begins with the parts. */
export function startAt(project: ProjectDetail, { stage, since }: Kept = { stage: null, since: "" }): Stage {
  const open = project.steps.filter((step) => !step.done);
  const next = open.find((step) => step.id === stage) ?? open.find((step) => missingFor(step, project.needs).length === 0) ?? open[0];
  if (!next) return FINISH;
  const fresh = next.id !== stage && project.steps.every((step) => !step.done);
  return fresh && toGather(project, since).some((need) => !need.optional && isHere(need) && !isSetAside(need)) ? GATHER : next.id;
}

/** After a step that is done now comes the next one that is not, further down first. Reading on from one that was done before turns one page at a time. */
export function stepAfter(steps: readonly Step[], id: string): Step | null {
  const at = steps.findIndex((step) => step.id === id);
  const isOpen = (step: Step): boolean => !step.done && step.id !== id;
  return (steps[at]?.done ? steps[at + 1] : steps.slice(at + 1).find(isOpen)) ?? steps.find(isOpen) ?? null;
}

/** Skipping only goes down the list, so nobody is led round in a circle past the same missing part. */
export const stepToSkipTo = (steps: readonly Step[], id: string): Step | null => steps.slice(steps.findIndex((step) => step.id === id) + 1).find((step) => !step.done) ?? null;

const lastBuild = (project: ProjectDetail, since: string): Run | null => madeOf(project, since).filter((run) => run.process === "assemble").sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1) ?? null;

/**
 * The build that was written down already, so somebody who comes back is not asked twice. When steps changed
 * after it and there are parts that nobody took, it was only the first half, perhaps finished on another device.
 */
export function toldBuild(project: ProjectDetail, since: string): Run | null {
  const last = lastBuild(project, since);
  const later = last && project.stage !== "done" && project.steps.some((step) => step.createdAt <= last.createdAt && step.updatedAt > last.createdAt);
  return later && materialsFor(toGather(project, since)).length > 0 ? null : last;
}

/** When the last build was finished: whatever comes after that is another one. */
export const lastFinished = (project: ProjectDetail): string => lastBuild(project, "")?.createdAt ?? "";

/** Every step is open again after a build was finished: whoever did that, on whatever device, is making another one. */
export function startedOver(project: ProjectDetail): string {
  const last = lastFinished(project);
  return last && project.steps.every((step) => !step.done && step.createdAt <= last && step.updatedAt > last) ? last : "";
}

export type Materials = NonNullable<OpInput<"save_run">["materials"]>;

/**
 * What putting it together uses up. Material kept by weight is left out, because the
 * print or pour that used it writes that down itself.
 */
export function materialsFor(things: readonly Need[]): Materials {
  return things.flatMap((need) => {
    const item = itemFor(need);
    const used = isSetAside(need) || (need.state === "have" && !need.optional);
    return !item || need.reusable || need.quantity <= 0 || !used || byWeight(need) ? [] : [{ item: item.id, name: item.name, amount: need.quantity, unit: need.unit }];
  });
}

/** How long it should take, when every step says so. */
export const minutesFor = (steps: readonly Step[]): number | null => (steps.every((step) => step.minutes !== null) ? steps.reduce((sum, step) => sum + step.minutes!, 0) : null);
