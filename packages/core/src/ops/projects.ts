/** Starting projects and keeping their plan: parts, tasks, checks, steps and versions. */
import type { z } from "zod";
import { BenchError } from "../contract/index.js";
import type { CheckInput, Need, NeedInput, Offer, OpParsed, OfferInput, StepInput, TaskInput } from "../contract/index.js";
import { changeStock } from "../rules/stock.js";
import { convert, normalUnit, say, unitWord } from "../rules/units.js";
import { sameNameKey, slugify } from "../rules/words.js";
import type { Store, Tx } from "../store/store.js";
import type { CheckRow, NeedRow, ProjectRow, StepRow, TableName, TaskRow, VersionRow } from "../store/tables.js";
import { listsSaved, sayProjectSaved } from "./activity.js";
import type { ListSaved } from "./activity.js";
import type { Handler } from "./context.js";
import { fileOf, guessItem, linkTo, resolve, resolveVersion } from "./resolve.js";
import { stockNote } from "./shelf.js";
import { addTask, changeTask, closePartQuestions, closeQuestions, startTesting } from "./tasks.js";
import { Views, readSettings } from "./views.js";
import { STAGE_WORD, VERDICT_WORD, brief, count, list } from "./words.js";

type ProjectInput = OpParsed<"save_project">;
type Line = NeedRow | TaskRow | CheckRow | StepRow;

export const save_project: Handler<"save_project"> = (ctx, input) => {
  const notes: string[] = [];
  const saved = ctx.write((tx) => {
    const found = input.project ? resolve(tx, "projects", input.project) : undefined;
    if (found) refuseOldRev(tx, found, input.ifRev);
    const { project: started, created } = found ? { project: found, created: false } : { project: startProject(tx, input), created: true };
    const projectId = started.id;
    const needs = input.parts ? saveNeeds(tx, projectId, input.parts, input.replaceParts === true, notes) : [];
    const news: string[] = [];
    const tasks = input.tasks ? saveTasks(tx, started, input.tasks, notes, news) : [];
    const checks = input.checks ? saveChecks(tx, projectId, input.checks, notes) : [];
    const steps = input.steps ? saveSteps(tx, projectId, input.steps, input.replaceSteps === true) : [];
    if (!input.stage && steps.length) startDesigning(tx, projectId, notes);
    // Writing down how a check went is testing, whatever the stage still says.
    if (!input.stage && input.checks?.some((check) => check.result === "pass" || check.result === "fail")) startTesting(tx, projectId, notes);
    const project = tx.update("projects", projectId, created
      ? { coverId: input.cover ? fileOf(tx, input.cover, projectId).id : undefined }
      : {
          name: input.name, goal: input.goal, stage: input.stage, ...written(tx, input.where), tags: input.tags,
          coverId: input.cover === undefined || input.cover === null ? input.cover : fileOf(tx, input.cover, projectId).id,
          archivedAt: input.archived === undefined ? undefined : input.archived ? (started.archivedAt ?? tx.at) : null
        });
    if (project.stage === "done" && started.stage !== "done") useWhatWasHeld(tx, project, notes);
    tx.say(describeSave(started, project, created, input, news, { checks, steps }, listsSaved(tx, projectId, { needs, checks, steps, tasks })), { projectId, refs: [projectId] });
    return { project, created, needs, tasks, checks, steps };
  });
  const views = new Views(ctx.store);
  const mine = new Set(saved.needs.map((need) => need.id));
  return {
    project: views.projectSummary(saved.project),
    created: saved.created,
    needs: mine.size ? views.needs(saved.project.id).filter((need) => mine.has(need.id)) : [],
    tasks: saved.tasks.map((task) => views.task(task)),
    checks: saved.checks.map((check) => views.check(check)),
    steps: saved.steps.map((step) => views.step(step)),
    notes
  };
};

/** A step to build it or a file to make it from is work that has begun. Parts alone are not: they would land on the shopping list. */
export function startDesigning(tx: Tx, projectId: string | null, notes: string[] = []): void {
  const project = tx.get("projects", projectId);
  if (project?.stage !== "idea") return;
  tx.update("projects", project.id, { stage: "design" });
  notes.push(`${project.name} is now in the design stage.`);
}

/** Where things stand is somebody's word at one moment, so it is kept with both. */
const written = (tx: Tx, where: string | null | undefined): Partial<Pick<ProjectRow, "standing" | "standingAt" | "standingBy">> =>
  where === undefined ? {} : { standing: where, standingAt: where ? tx.at : null, standingBy: where ? tx.actor : null };

/** A project counts as changed when one of its lines did, so an old list never replaces a newer one. */
function refuseOldRev(tx: Tx, project: ProjectRow, ifRev: number | undefined): void {
  const currentRev = new Views(tx.store).projectRev(project);
  if (ifRev === undefined || ifRev === currentRev) return;
  throw new BenchError("conflict", `${project.id} was changed since you read it. Read it again, then save your change.`, { id: project.id, yourRev: ifRev, currentRev });
}

/** In a finished project, whatever was still set aside for it is built in. So it leaves the stock. */
function useWhatWasHeld(tx: Tx, project: ProjectRow, notes: string[]): void {
  const taking = readSettings(tx.store).autoUseMaterial;
  const freed: string[] = [];
  let took = false;
  for (const need of tx.list("needs", { where: `"projectId" = ? AND "setAside" > 0`, params: [project.id] })) {
    const item = tx.get("items", need.itemId);
    const amount = item && !need.reusable ? convert(need.setAside, need.unit, item.unit) : null;
    if (item && amount && taking) {
      const outcome = changeStock(tx, item.id, { kind: "use", amount, reason: `Built into ${project.name}`, projectId: project.id });
      notes.push(stockNote(outcome, `${say(amount, item.unit)} used`));
      took = true;
    } else if (item && amount) freed.push(`${say(amount, item.unit)} of ${item.name}`);
    tx.update("needs", need.id, { setAside: 0 });
  }
  if (took) notes.push(`What was reserved for ${project.name} is taken out of stock now that it is finished. If some is left over, save a new count.`);
  if (freed.length) notes.push(`${list(freed)} is no longer reserved. If it was used, take it out of stock.`);
}

function startProject(tx: Tx, input: ProjectInput): ProjectRow {
  if (!input.name) throw new BenchError("invalid", "A new project needs a name. To change an existing one, say which in `project`.");
  const twin = tx.list("projects", { where: `"archivedAt" IS NULL` }).find((row) => sameNameKey(row.name) === sameNameKey(input.name!));
  if (twin) {
    throw new BenchError("conflict", `There is already a project called ${twin.name} (${twin.id}). Send project: "${twin.id}" to update it, or choose another name.`, { candidates: [{ id: twin.id, title: twin.name }] });
  }
  const project = tx.insert("projects", {
    slug: freeSlug(tx.store, input.name), name: input.name, goal: input.goal ?? null,
    stage: input.stage ?? (input.parts?.length || input.steps?.length ? "design" : "idea"), standing: input.where ?? null, standingAt: input.where ? tx.at : null, standingBy: input.where ? tx.actor : null, coverId: null,
    currentVersionId: null, tags: input.tags ?? [], archivedAt: input.archived ? tx.at : null
  });
  const first = tx.insert("versions", { projectId: project.id, number: 1, label: "v1", changes: null, why: null, verdict: "untested", learned: null, partsSnapshot: null });
  return tx.update("projects", project.id, { currentVersionId: first.id });
}

export function freeSlug(store: Store, name: string): string {
  const base = slugify(name);
  const taken = new Set(store.list("projects", { includeDeleted: true }).map((row) => row.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

function describeSave(before: ProjectRow, after: ProjectRow, created: boolean, input: ProjectInput, news: readonly string[], lines: { checks: CheckRow[]; steps: StepRow[] }, lists: readonly ListSaved[]): string {
  if (created) {
    const plan = lists.filter(({ added }) => added.length).map(({ added, one }) => count(added.length, one));
    return `Started ${after.name}${plan.length ? ` with ${list(plan)}` : ""}`;
  }
  if (before.archivedAt === null && after.archivedAt !== null) return `Archived ${after.name}`;
  if (before.archivedAt !== null && after.archivedAt === null) return `Brought back ${after.name}`;
  const others = [
    before.name === after.name ? "" : `renamed from ${before.name}`, before.stage === after.stage ? "" : `now ${STAGE_WORD[after.stage]}`,
    before.goal === after.goal ? "" : "goal", before.standing === after.standing ? "" : "summary",
    before.coverId === after.coverId ? "" : "picture", JSON.stringify(before.tags) === JSON.stringify(after.tags) ? "" : "tags"
  ].filter(Boolean);
  // One answer, check or step is told by what happened to it.
  if (!others.length && [input.parts, input.steps, input.checks, input.tasks].filter((sent) => sent?.length).length === 1) {
    const [check, step] = [lines.checks[0], lines.steps[0]];
    if (news[0] && input.tasks?.length === 1) return news[0];
    if (check && input.checks?.length === 1 && input.checks[0]!.result) return `${after.name}: ${brief(check.name, 60)} ${{ pass: "passed", fail: "failed", pending: "is open again" }[check.result]}`;
    if (step && input.steps?.length === 1 && input.steps[0]!.done !== undefined) return `${after.name}: ${brief(step.title, 60)} ${step.done ? "is done" : "is to do again"}`;
  }
  return sayProjectSaved(after.name, others, lists);
}

// ------------------------------------------------------------ lines

/** Finds the line an input means, by code or by the same name. */
function lineFor<T extends Line>(tx: Tx, table: TableName, rows: readonly T[], projectId: string, input: { id?: string | undefined }, label: string | undefined, nameOf: (row: T) => string): T | undefined {
  if (input.id) {
    const row = resolve(tx, table, input.id, { projectId });
    if ((row as unknown as T).projectId !== projectId) throw new BenchError("invalid", `${row.id} belongs to another project.`);
    return row as unknown as T;
  }
  return label === undefined ? undefined : rows.find((row) => sameNameKey(nameOf(row)) === sameNameKey(label));
}

/** A name renames only when the line was picked by code. Otherwise it is how the line was found. */
const renamed = (input: { id?: string | undefined }, label: string | undefined): string | undefined => (input.id ? label : undefined);

/** The rows this call has not named yet. Something listed twice in one call is two lines. */
const unnamed = <T extends Line>(rows: readonly T[], named: ReadonlySet<string>): T[] => rows.filter((row) => !named.has(row.id));

const nextPosition = (rows: readonly { position: number }[]): number => rows.reduce((most, row) => Math.max(most, row.position + 1), 0);

function nameless(what: string): BenchError {
  return new BenchError("invalid", `Each new ${what} needs a name.`);
}

export function saveNeeds(tx: Tx, projectId: string, inputs: readonly z.output<typeof NeedInput>[], replace: boolean, notes: string[]): NeedRow[] {
  const existing = tx.list("needs", { where: `"projectId" = ?`, params: [projectId], orderBy: `"position"` });
  const touched: NeedRow[] = [];
  const named = new Set<string>();
  let end = replace ? 0 : nextPosition(existing);
  for (const input of inputs) {
    const row = lineFor(tx, "needs", unnamed(existing, named), projectId, input, input.name, (need) => need.name);
    if (row) named.add(row.id);
    if (input.remove) {
      if (row) tx.remove("needs", row.id);
      continue;
    }
    if (!row && !input.name) throw nameless("part");
    const alternativeIds = input.alternatives?.map((ref) => resolve(tx, "items", ref).id);
    const offers = input.offers?.map((offer, index) => toOffer(tx, offer, index));
    let itemId = linkTo(tx, "items", input.item);
    if (!row && itemId === undefined) {
      const guess = guessItem(tx, input.name!);
      itemId = guess?.sure ? guess.item.id : null;
      if (guess && !guess.sure) notes.push(`"${input.name}" may be ${guess.item.name} (${guess.item.id}). Send item: "${guess.item.id}" if it is.`);
    }
    const unit = input.unit === undefined ? undefined : normalUnit(input.unit);
    // A decision answers the open question, and a new question makes the old decision void.
    const undecided = input.undecided === undefined && input.decided ? null : input.undecided;
    const decided = input.decided === undefined && input.undecided ? null : input.decided;
    const changed = row !== undefined && unit !== undefined && unit !== row.unit;
    const saved = row
      ? tx.update("needs", row.id, {
          name: renamed(input, input.name), quantity: input.quantity, unit, spec: input.spec, itemId, alternativeIds, optional: input.optional, reusable: input.reusable, make: input.make,
          setAside: input.setAside ?? stillHeld(tx, row, { quantity: input.quantity ?? row.quantity, unit: unit ?? row.unit, itemId: itemId === undefined ? row.itemId : itemId }), undecided, decided,
          offers: offers ?? (changed ? row.offers.map((offer) => offerIn(unit, offer, row, notes)) : undefined), note: input.note, position: input.position ?? (replace ? end : undefined)
        })
      : tx.insert("needs", {
          projectId, name: input.name!, quantity: input.quantity ?? 1, unit: unit ?? (input.quantity === undefined ? "pcs" : (tx.get("items", itemId)?.unit ?? "pcs")),
          spec: input.spec ?? null, itemId: itemId ?? null, alternativeIds: alternativeIds ?? [], optional: input.optional ?? false, reusable: input.reusable ?? false, make: input.make ?? false,
          setAside: input.setAside ?? 0, undecided: undecided ?? null, decided: decided ?? null, offers: offers ?? [], note: input.note ?? null, position: input.position ?? end
        });
    if (row?.undecided && !saved.undecided) closePartQuestions(tx, saved.id, saved.decided, notes);
    if (!row) {
      const twins = touched.filter((need) => sameNameKey(need.name) === sameNameKey(saved.name));
      if (twins.length) notes.push(`"${saved.name}" is on the parts list more than once: ${list([...twins, saved].map((need) => need.id))}.`);
    }
    end += 1;
    touched.push(saved);
  }
  if (replace) for (const row of existing) if (!touched.some((line) => line.id === row.id) && tx.get("needs", row.id)) tx.remove("needs", row.id);
  return touched;
}

/** The same real amount stays reserved, but no more than a shorter list still asks for. What the new unit cannot say is let go. */
function stillHeld(tx: Tx, row: NeedRow, now: Pick<NeedRow, "quantity" | "unit" | "itemId">): number {
  const held = convert(row.setAside, row.unit, now.unit) ?? 0;
  const before = convert(row.quantity, row.unit, now.unit);
  return held > 0 && before !== null && now.quantity < before ? Math.min(held, new Views(tx.store).stillToUse({ ...row, ...now })) : held;
}

/** The same pack in the unit a part has now. A price for something the new unit cannot say is not known any more. */
function offerIn(unit: string, offer: Offer, need: NeedRow, notes: string[]): Offer {
  if (offer.price === null && offer.packSize === 1) return offer;
  const packSize = convert(offer.packSize, need.unit, unit);
  if (packSize) return { ...offer, packSize };
  if (offer.price !== null) notes.push(`The price at ${offer.supplier} was for ${say(offer.packSize, need.unit)} of ${need.name}, so it was taken off. The list is in ${unitWord(2, unit)} now.`);
  return { ...offer, price: null, packSize: 1 };
}

function toOffer(tx: Tx, input: z.output<typeof OfferInput>, index: number): Offer {
  return {
    id: String(index + 1), supplier: input.supplier, url: input.url ?? null, price: input.price ?? null,
    currency: input.currency ?? (input.price == null ? null : readSettings(tx.store).currency), packSize: input.packSize ?? 1,
    shipping: input.shipping ?? null, seenAt: input.seenAt ?? tx.at, chosen: input.chosen ?? false
  };
}

function saveTasks(tx: Tx, project: ProjectRow, inputs: readonly z.output<typeof TaskInput>[], notes: string[], news: string[]): TaskRow[] {
  // An open task wins over a finished one with the same words.
  const existing = tx.list("tasks", { where: `"projectId" = ?`, params: [project.id], orderBy: `"status" <> 'open', "position"` });
  const touched: TaskRow[] = [];
  for (const input of inputs) {
    const row = lineFor(tx, "tasks", [...touched, ...existing], project.id, input, input.title, (task) => task.title);
    if (input.remove) {
      if (row) tx.remove("tasks", row.id);
      continue;
    }
    const over = row && !input.id && row.status !== "open" && input.status === undefined && !input.answer;
    if (row && !over) {
      const changed = changeTask(tx, row, { ...input, title: renamed(input, input.title) }, notes, ` in ${project.name}`);
      if (changed.news) news.push(changed.news);
      touched.push(changed.saved);
      continue;
    }
    if (!input.title) throw nameless("task");
    const added = addTask(tx, project.id, { ...input, title: input.title, who: input.who ?? "agent" });
    if (over) notes.push(`"${row.title}" was ${row.status === "done" ? "finished" : "dropped"} before (${row.id}), so this is a new task (${added.id}).`);
    touched.push(added);
  }
  return touched;
}

function saveChecks(tx: Tx, projectId: string, inputs: readonly z.output<typeof CheckInput>[], notes: string[]): CheckRow[] {
  const existing = tx.list("checks", { where: `"projectId" = ?`, params: [projectId], orderBy: `"position"` });
  const currentId = tx.get("projects", projectId)!.currentVersionId;
  const touched: CheckRow[] = [];
  for (const input of inputs) {
    const versionId = input.version ? resolveVersion(tx, projectId, input.version).id : input.id ? undefined : currentId;
    const pool = [...existing, ...touched].filter((check) => check.versionId === (versionId ?? currentId));
    const row = lineFor(tx, "checks", pool, projectId, input, input.name, (check) => check.name);
    if (input.remove) {
      if (row) tx.remove("checks", row.id);
      continue;
    }
    if (!row && !input.name) throw nameless("check");
    const at = input.result === undefined && input.measured === undefined ? undefined : input.result === "pending" ? null : tx.at;
    const saved = row
      ? tx.update("checks", row.id, { name: renamed(input, input.name), expected: input.expected, measured: input.measured, result: input.result, note: input.note, versionId, position: input.position, at })
      : tx.insert("checks", {
          projectId, versionId: versionId ?? null, name: input.name!, expected: input.expected ?? null, measured: input.measured ?? null, result: input.result ?? "pending",
          note: input.note ?? null, at: at ?? null, position: input.position ?? nextPosition(pool)
        });
    if (input.result) closeQuestions(tx, saved, notes);
    touched.push(saved);
  }
  return touched;
}

function saveSteps(tx: Tx, projectId: string, inputs: readonly z.output<typeof StepInput>[], replace: boolean): StepRow[] {
  const existing = tx.list("steps", { where: `"projectId" = ?`, params: [projectId], orderBy: `"position"` });
  const touched: StepRow[] = [];
  const named = new Set<string>();
  let end = replace ? 0 : nextPosition(existing);
  for (const input of inputs) {
    const row = input.separate ? undefined : lineFor(tx, "steps", unnamed(existing, named), projectId, input, input.title, (step) => step.title);
    if (row) named.add(row.id);
    if (input.remove) {
      if (row) tx.remove("steps", row.id);
      continue;
    }
    if (!row && !input.title) throw nameless("step");
    const needIds = input.needs?.map((ref) => resolve(tx, "needs", ref, { projectId }).id);
    const fileId = input.file === undefined || input.file === null ? input.file : fileOf(tx, input.file, projectId).id;
    touched.push(row
      ? tx.update("steps", row.id, { title: renamed(input, input.title), body: input.body, fileId, needIds, minutes: input.minutes, done: input.done, position: input.position ?? (replace ? end : undefined) })
      : tx.insert("steps", {
          projectId, title: input.title!, body: input.body ?? null, fileId: fileId ?? null, needIds: needIds ?? [], minutes: input.minutes ?? null, done: input.done ?? false,
          position: input.position ?? end
        }));
    end += 1;
  }
  if (replace) for (const row of existing) if (!touched.some((line) => line.id === row.id) && tx.get("steps", row.id)) tx.remove("steps", row.id);
  return touched;
}

// ------------------------------------------------------------ versions

export const save_version: Handler<"save_version"> = (ctx, input) => {
  const notes: string[] = [];
  const { version, project, becameCurrent } = ctx.write((tx) => {
    const owner = resolve(tx, "projects", input.project);
    if (!input.version) return startVersion(tx, owner, input, notes);
    const row = resolveVersion(tx, owner.id, input.version);
    if (input.label !== undefined) refuseTakenLabel(tx, owner, input.label, row.id);
    const saved = tx.update("versions", row.id, { label: input.label, changes: input.changes, why: input.why, verdict: input.verdict, learned: input.learned }, { ifRev: input.ifRev });
    const goingBack = input.makeCurrent === true && owner.currentVersionId !== row.id;
    if (goingBack) goBack(tx, owner, saved, notes);
    const next = tx.update("projects", owner.id, { currentVersionId: goingBack ? row.id : undefined, ...written(tx, input.where) });
    const judged = saved.verdict !== row.verdict;
    tx.say(
      judged ? `${owner.name} ${saved.label}: ${VERDICT_WORD[saved.verdict]}` : goingBack ? `Went back to ${saved.label} of ${owner.name}` : `Updated ${saved.label} of ${owner.name}`,
      { projectId: owner.id, refs: [saved.id, owner.id] }
    );
    return { version: tx.get("versions", saved.id)!, project: next, becameCurrent: goingBack };
  });
  const views = new Views(ctx.store);
  const stillIn = input.version ? [] : views.needs(project.id).filter(isBuiltIn);
  const [one] = stillIn;
  if (one) notes.push(`${list(stillIn.map((need) => `${need.name} (${need.id})`))} ${stillIn.length === 1 ? "is" : "are"} still in ${one.wentInto}, so ${version.label} needs ${stillIn.length === 1 ? "another one" : "new ones"}.`);
  return { version: views.version(version, project.currentVersionId), project: views.projectSummary(project), becameCurrent, stillIn, notes };
};

/** Something that can be taken out of the version before again. What was used up, like filament or glue, cannot. */
const isBuiltIn = (need: Need): boolean => need.wentInto !== null && need.use !== null && need.use.kind !== "material" && need.use.kind !== "consumable";

function startVersion(tx: Tx, owner: ProjectRow, input: OpParsed<"save_version">, notes: string[]): { version: VersionRow; project: ProjectRow; becameCurrent: boolean } {
  const versions = tx.list("versions", { where: `"projectId" = ?`, params: [owner.id], orderBy: `"number"` });
  const number = (versions.at(-1)?.number ?? 0) + 1;
  let label = input.label;
  if (label === undefined) {
    let n = number;
    while (versions.some((version) => sameNameKey(version.label) === `v${n}`)) n += 1;
    label = `v${n}`;
  }
  refuseTakenLabel(tx, owner, label);
  const previous = keepParts(tx, owner);
  const version = tx.insert("versions", {
    projectId: owner.id, number, label, changes: input.changes ?? null, why: input.why ?? null, verdict: input.verdict ?? "untested", learned: input.learned ?? null, partsSnapshot: null
  });
  // The same things must hold for the new version, and none of them has been shown yet.
  const checks = tx.list("checks", { where: `"projectId" = ? AND "versionId" IS ?`, params: [owner.id, previous?.id ?? null], orderBy: `"position"` }).map((check) => {
    const again = tx.insert("checks", { projectId: owner.id, versionId: version.id, name: check.name, expected: check.expected, measured: null, result: "pending", note: null, at: null, position: check.position });
    // A question still waiting is now about the version on the bench.
    for (const task of tx.list("tasks", { where: `"checkId" = ? AND "status" = 'open'`, params: [check.id] })) tx.update("tasks", task.id, { checkId: again.id });
    return again;
  });
  if (checks.length) notes.push(`To prove again for ${label}: ${checks.map((check) => `${check.name} (${check.id})`).join(", ")}.`);
  const back = ["make", "test", "done"].includes(owner.stage);
  if (back) notes.push(`${owner.name} is back in the design stage.`);
  const done = tx.list("steps", { where: `"projectId" = ? AND "done" = 1`, params: [owner.id] });
  for (const step of done) tx.update("steps", step.id, { done: false });
  if (done.length) notes.push(`${count(done.length, "build step")} ${done.length === 1 ? "is" : "are"} to do again.`);
  notes.push(...olderFiles(tx, owner.id, version.id));
  if (owner.standing && input.where === undefined) notes.push(`\`where\` was written for ${previous?.label ?? "an earlier version"}. Send it again if it is no longer true.`);
  const project = tx.update("projects", owner.id, { currentVersionId: version.id, stage: back ? "design" : undefined, ...written(tx, input.where) });
  tx.say(`Started ${label} of ${owner.name}${input.changes ? `: ${brief(input.changes, 80)}` : ""}`, { projectId: owner.id, refs: [version.id, owner.id] });
  return { version, project, becameCurrent: true };
}

function goBack(tx: Tx, owner: ProjectRow, version: VersionRow, notes: string[]): void {
  const left = keepParts(tx, owner);
  notes.push(...olderFiles(tx, owner.id, version.id));
  if (!version.partsSnapshot) return;
  // The list is this version's own again, so it is kept anew when the version is left.
  if (JSON.stringify(version.partsSnapshot) === JSON.stringify(partsNow(tx, owner.id))) tx.update("versions", version.id, { partsSnapshot: null });
  else notes.push(`The parts list is still the one of ${left?.label ?? "another version"}. ${version.label} was made with ${list(version.partsSnapshot.map((part) => `${say(part.quantity, part.unit)} ${part.name}`)) || "no parts"}.`);
}

const partsNow = (tx: Tx, projectId: string): NonNullable<VersionRow["partsSnapshot"]> =>
  tx.list("needs", { where: `"projectId" = ?`, params: [projectId], orderBy: `"position"` }).map(({ name, quantity, unit, itemId }) => ({ name, quantity, unit, itemId }));

/** Writes down what the current version was made of before the list moves on. A list kept earlier stays: today's may be another version's. */
function keepParts(tx: Tx, owner: ProjectRow): VersionRow | undefined {
  const current = tx.get("versions", owner.currentVersionId);
  return current && !current.partsSnapshot ? tx.update("versions", current.id, { partsSnapshot: partsNow(tx, owner.id) }) : current;
}

/** Steps and open questions that show a file of another version, so nobody makes the old thing by mistake. */
function olderFiles(tx: Tx, projectId: string, versionId: string): string[] {
  const shown = new Map<string, string[]>();
  const add = (fileId: string | null, what: string): void => {
    const file = tx.get("files", fileId);
    if (file?.versionId && file.versionId !== versionId) shown.set(file.id, [...(shown.get(file.id) ?? []), what]);
  };
  for (const step of tx.list("steps", { where: `"projectId" = ?`, params: [projectId], orderBy: `"position"` })) add(step.fileId, `step "${brief(step.title, 60)}" (${step.id})`);
  for (const task of tx.list("tasks", { where: `"projectId" = ? AND "status" = 'open'`, params: [projectId] })) add(task.fileId, `${task.who === "you" ? "question" : "task"} "${brief(task.title, 60)}" (${task.id})`);
  return [...shown].map(([fileId, places]) => {
    const file = tx.get("files", fileId)!;
    return `${file.name} (${file.id}) is from ${tx.get("versions", file.versionId)?.label ?? "an earlier version"} and still shown by ${list(places)}.`;
  });
}

function refuseTakenLabel(tx: Tx, owner: ProjectRow, label: string, except?: string): void {
  const twin = tx.list("versions", { where: `"projectId" = ?`, params: [owner.id] }).find((version) => version.id !== except && sameNameKey(version.label) === sameNameKey(label));
  if (twin) throw new BenchError("conflict", `${owner.name} already has ${twin.label} (${twin.id}). Send version: "${twin.label}" to update it, or choose another label.`, { candidates: [{ id: twin.id, title: twin.label }] });
}
