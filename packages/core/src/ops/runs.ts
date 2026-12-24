/** Planning, starting and finishing one go at making something. */
import { BenchError } from "../contract/index.js";
import type { FileMeta, MachineType, MaterialUse, OpParsed, RunProcess, RunStatus, Specs } from "../contract/index.js";
import { changeStock, lastSeen, takenByRun } from "../rules/stock.js";
import { convert, normalUnit, say, tidy } from "../rules/units.js";
import { sameNameKey } from "../rules/words.js";
import type { Tx } from "../store/store.js";
import type { FileRow, ItemRow, ProjectRow, RunRow, VersionRow } from "../store/tables.js";
import type { Handler } from "./context.js";
import { isUnread, whenRead } from "./files.js";
import { startDesigning } from "./projects.js";
import { fileOf, guessItem, resolve, resolveVersion } from "./resolve.js";
import { stockNote } from "./shelf.js";
import { mergeSpecs, release } from "./stock.js";
import { Views, readSettings } from "./views.js";
import { OUTCOME_WORD, PROCESS_WORD, VERDICT_WORD, brief } from "./words.js";

type RunInput = OpParsed<"save_run">;
type Slice = NonNullable<FileMeta["slice"]>;

const BY_MACHINE: Record<MachineType, RunProcess> = { "3d_printer": "print", cnc: "mill", laser: "laser", electronics: "solder", sewing: "other", other: "other" };

const MAY_BE_SLICED = /\.(3mf|gcode|gco|g|nc)$/iu;

export const save_run: Handler<"save_run"> = async (ctx, input) => {
  const known = input.run ? resolve(ctx.store, "runs", input.run, { whole: true }) : undefined;
  const projectId = input.project === null ? null : input.project ? resolve(ctx.store, "projects", input.project, { whole: true }).id : (known?.projectId ?? null);
  // A slice that was attached a moment ago is worth waiting for: it fills in most of the run.
  const attached = input.file ? fileOf(ctx.store, input.file, projectId) : undefined;
  if (attached && MAY_BE_SLICED.test(attached.name)) await whenRead(ctx.store, attached.sha256);

  const notes: string[] = [];
  const row = ctx.write((tx) => {
    // It may have been removed while the file was read.
    const existing = known && resolve(tx, "runs", known.id);
    const file = input.file ? fileOf(tx, input.file, projectId) : tx.get("files", existing?.fileId);
    const project = tx.get("projects", projectId ?? (input.project === undefined && !existing ? file?.projectId : null));
    const machine = input.machine ? resolve(tx, "items", input.machine) : input.machine === null ? undefined : tx.get("items", existing?.machineId);
    if (input.machine && machine && machine.kind !== "machine") throw new BenchError("invalid", `${machine.name} (${machine.id}) is not recorded as a machine. Set its kind to machine first.`);
    // The file may have been read only after the run was saved. What it says then fills the gaps, and changes nothing else.
    const isLate = input.file === undefined && existing?.estimateMinutes === null && existing.materials.length === 0;
    const slice = input.file || isLate ? readSlice(tx, file) : null;
    const status: RunStatus = input.status ?? (input.outcome ? "done" : (existing?.status ?? "planned"));
    if (input.outcome && status !== "done") throw new BenchError("invalid", "A run with an outcome is done. Leave out the status, or leave out the outcome.");

    const process = input.process ?? existing?.process ?? guessProcess(file, machine);
    const materials = input.materials
      ? input.materials.map((use, index) => toMaterial(tx, use, input.materials!.length, index, slice))
      : slice && !existing?.materials.length ? materialsFromSlice(tx, slice, machine) : (existing?.materials ?? []);
    const sliced = slice ? settingsFromSlice(slice) : {};
    const settings = mergeSpecs(isLate ? { ...sliced, ...existing.settings } : { ...existing?.settings, ...sliced }, input.settings);
    const values = {
      projectId: project?.id ?? null,
      versionId: versionFor(tx, project, input, existing, file),
      title: input.title ?? existing?.title ?? titleFor(file, process, project),
      process, machineId: machine?.id ?? null, fileId: input.file === null ? null : (file?.id ?? null), status,
      copies: input.copies ?? existing?.copies ?? 1, settings, materials,
      estimateMinutes: input.estimateMinutes !== undefined ? input.estimateMinutes : (slice?.totalMinutes ?? existing?.estimateMinutes ?? null),
      minutes: input.minutes !== undefined ? input.minutes : (existing?.minutes ?? null),
      startedAt: input.startedAt !== undefined ? input.startedAt : (existing?.startedAt ?? (status === "running" ? tx.at : null)),
      endedAt: input.endedAt !== undefined ? input.endedAt : status === "done" ? (existing?.endedAt ?? endOf(existing, tx.at)) : null,
      outcome: input.outcome !== undefined ? input.outcome : status === "done" ? (existing?.outcome ?? null) : null,
      note: input.note !== undefined ? input.note : (existing?.note ?? null),
      problems: input.problems ?? existing?.problems ?? [],
      photoIds: input.photos ? input.photos.map((ref) => fileOf(tx, ref, project?.id).id) : (existing?.photoIds ?? []),
      recipe: input.recipe !== undefined ? input.recipe : (existing?.recipe ?? null)
    };

    const moved = existing?.status !== status;
    const wasTaken = existing?.stockTaken ?? false;
    const taking = status === "done" && (input.takeStock ?? (wasTaken || (existing?.status !== "done" && readSettings(tx.store).autoUseMaterial)));
    const saved = existing ? tx.update("runs", existing.id, values, { ifRev: input.ifRev }) : tx.insert("runs", { ...values, stockTaken: false });
    const judged = input.verdict && judge(tx, saved, input.verdict, input.note, notes);
    const before = perItem(tx, wasTaken ? existing!.materials : [], []);
    const wanted = perItem(tx, taking ? materials : [], moved || input.materials || input.takeStock ? notes : []);
    const finished = tx.update("runs", saved.id, { stockTaken: settleMaterials(tx, saved, before, wanted, saved.endedAt ?? existing?.endedAt ?? null, notes, taking && !input.materials) });
    if (file && MAY_BE_SLICED.test(file.name) && isUnread(tx.store, file.sha256)) {
      notes.push(`${file.name} is still being read, so its time, grams and settings are missing here for now. Send the run again with this file in a moment${status === "done" ? ", and takeStock: true if the material should come off stock" : ""}.`);
    }
    if ((input.materials || (isLate && materials.length)) && status === "done" && !taking) notes.push("These materials were not taken out of stock. Send takeStock: true if they should be.");

    if (file && !file.projectId && project) {
      tx.update("files", file.id, { projectId: project.id, versionId: values.versionId });
      startDesigning(tx, project.id, notes);
    }
    const making = moved && (status === "running" || status === "done") && values.versionId === project?.currentVersionId;
    if (project && making && ["idea", "design", "source"].includes(project.stage)) {
      tx.update("projects", project.id, { stage: "make" });
      notes.push(`${project.name} is now in the making stage.`);
    }
    if (status === "running" && machine) {
      const other = tx.list("runs", { where: `"machineId" = ? AND "status" = 'running' AND id <> ?`, params: [machine.id, saved.id] })[0];
      if (other) notes.push(`${machine.name} still has ${other.title} (${other.id}) on it. Finish that one if it is done.`);
    }
    const verdict = judged ? `, and ${judged.label} ${VERDICT_WORD[judged.verdict]}` : "";
    tx.say(`${describeRun(existing, finished, project)}${verdict}`, { projectId: finished.projectId, refs: [finished.id, finished.projectId, finished.machineId, judged?.id ?? null] });
    return finished;
  });
  return { run: new Views(ctx.store).run(row), notes };
};

/** The person said in the same breath whether the version does its job. What they wrote about the try is then what it taught. */
function judge(tx: Tx, run: RunRow, verdict: NonNullable<RunInput["verdict"]>, said: RunInput["note"], notes: string[]): VersionRow {
  const version = tx.get("versions", run.versionId);
  if (!version) throw new BenchError("invalid", `"verdict" is about a version of a project, and ${run.title} belongs to none. Send project as well.`);
  notes.push(`${version.label} ${VERDICT_WORD[verdict]}.`);
  return tx.update("versions", version.id, { verdict, learned: verdict !== "works" && !version.learned ? (said ?? undefined) : undefined });
}

/** Printers run a little over. Longer than this after it was due, nobody was watching. */
const UNSEEN = 30 * 60_000;

/** Some dates are only a day. They say nothing about the hour. */
const isDay = (at: string): boolean => at.length === 10;

/** A print that was due at midnight did not run until somebody looked at it in the morning. */
function endOf(run: RunRow | undefined, now: string): string {
  if (run?.status !== "running" || !run.startedAt || isDay(run.startedAt) || !run.estimateMinutes) return now;
  const due = Date.parse(run.startedAt) + run.estimateMinutes * 60_000;
  return Date.parse(now) - due > UNSEEN ? new Date(due).toISOString() : now;
}

function versionFor(tx: Tx, project: ProjectRow | undefined, input: RunInput, existing: RunRow | undefined, file: FileRow | undefined): string | null {
  if (!project || input.version === null) return null;
  if (input.version) return resolveVersion(tx, project.id, input.version).id;
  if (existing && existing.projectId === project.id && existing.versionId) return existing.versionId;
  if (input.file && file?.projectId === project.id && file.versionId) return file.versionId;
  return project.currentVersionId;
}

function titleFor(file: FileRow | undefined, process: RunProcess, project: ProjectRow | undefined): string {
  if (file) return file.name.replace(/(\.gcode)?\.[a-z0-9]{1,8}$/iu, "").replaceAll("_", " ").trim() || file.name;
  const word = PROCESS_WORD[process];
  return project ? `${project.name} ${word}` : `${word[0]!.toUpperCase()}${word.slice(1)}`;
}

function guessProcess(file: FileRow | undefined, machine: ItemRow | undefined): RunProcess {
  const type = machine?.machine?.type;
  if (type) return BY_MACHINE[type];
  if (file?.kind === "slice" || file?.kind === "model" || file?.kind === "gcode") return "print";
  if (file?.kind === "firmware") return "flash";
  return file?.kind === "board" ? "solder" : "other";
}

// ------------------------------------------------------------ what the sliced file says

function readSlice(tx: Tx, file: FileRow | undefined): Slice | null {
  if (!file) return null;
  const row = tx.store.db.get<{ meta: string }>("SELECT meta FROM file_analysis WHERE sha256 = ? AND status = 'ready'", [file.sha256]);
  return row ? ((JSON.parse(row.meta) as FileMeta).slice ?? null) : null;
}

function settingsFromSlice(slice: Slice): Specs {
  const settings: Specs = { ...slice.settings };
  if (slice.nozzle !== null) settings.nozzle = slice.nozzle;
  if (slice.layerHeight !== null) settings.layer_height_mm = slice.layerHeight;
  if (slice.plateType !== null) settings.plate = slice.plateType;
  if (slice.supports !== null) settings.supports = slice.supports ? "yes" : "no";
  if (slice.printer !== null) settings.sliced_for = slice.printer;
  return settings;
}

/** One line per filament, matched to what is loaded in the machine where the type and colour agree. */
function materialsFromSlice(tx: Tx, slice: Slice, machine: ItemRow | undefined): MaterialUse[] {
  const totals = new Map<string, { type: string | null; color: string | null; grams: number }>();
  for (const filament of slice.plates.flatMap((plate) => plate.filaments)) {
    if (!filament.grams) continue;
    const key = `${filament.type ?? ""}|${filament.color?.slice(0, 7).toLowerCase() ?? ""}`;
    const total = totals.get(key) ?? { type: filament.type, color: filament.color, grams: 0 };
    totals.set(key, { ...total, grams: tidy(total.grams + filament.grams) });
  }
  if (totals.size === 0 && slice.totalGrams) totals.set("all", { type: slice.material, color: null, grams: slice.totalGrams });
  return [...totals.values()].map(({ type, color, grams }) => {
    const item = loadedMatch(tx, machine, type, color);
    return { itemId: item?.id ?? null, name: item?.name ?? type ?? "Filament", amount: tidy(grams), unit: "g" };
  });
}

function loadedMatch(tx: Tx, machine: ItemRow | undefined, type: string | null, color: string | null): ItemRow | undefined {
  const loaded = (machine?.machine?.loaded ?? []).flatMap((slot) => {
    const item = tx.get("items", slot.itemId);
    return item ? [{ slot, item }] : [];
  });
  const sameType = loaded.filter(({ item, slot }) => {
    if (!type) return true;
    const haystack = ` ${sameNameKey([item.name, slot.label, ...Object.values(item.specs)].join(" "))} `;
    return haystack.includes(` ${sameNameKey(type)} `);
  });
  const sameColor = color ? sameType.filter(({ slot }) => slot.color?.toLowerCase() === color.slice(0, 7).toLowerCase()) : [];
  const picked = sameColor.length ? sameColor : sameType;
  const ids = new Set(picked.map(({ item }) => item.id));
  return ids.size === 1 ? picked[0]!.item : undefined;
}

function toMaterial(tx: Tx, use: NonNullable<RunInput["materials"]>[number], lines: number, index: number, slice: Slice | null): MaterialUse {
  const guess = use.item === undefined && use.name ? guessItem(tx, use.name) : undefined;
  const item = use.item ? resolve(tx, "items", use.item) : guess?.sure ? guess.item : undefined;
  if (!item && !use.name) throw new BenchError("invalid", "Each material needs a stock item or a name.");
  const line = { itemId: item?.id ?? null, name: use.name ?? item!.name };
  const unit = use.unit ? normalUnit(use.unit) : null;
  const grams = use.amount === undefined && slice ? sliceAmount(slice, lines, index) : null;
  if (grams === null) return { ...line, amount: use.amount ?? null, unit: unit ?? item?.unit ?? "g" };
  // A slice counts in grams. Where the unit asked for is no weight, the grams stay.
  const asked = unit ? convert(grams, "g", unit) : null;
  return asked === null ? { ...line, amount: grams, unit: "g" } : { ...line, amount: asked, unit: unit! };
}

function sliceAmount(slice: Slice, lines: number, index: number): number | null {
  if (lines === 1) return slice.totalGrams;
  const filaments = slice.plates.length === 1 ? slice.plates[0]!.filaments : [];
  return filaments.length === lines ? (filaments[index]!.grams ?? null) : null;
}

// ------------------------------------------------------------ stock

/** Moves stock by the difference between what this run already took and what it should take. Returns whether it took any. */
function settleMaterials(tx: Tx, run: RunRow, before: ReadonlyMap<string, number>, wanted: ReadonlyMap<string, number>, endedAt: string | null, notes: string[], asBefore: boolean): boolean {
  let took = false;
  for (const itemId of new Set([...before.keys(), ...wanted.keys()])) {
    const known = tx.get("items", itemId)!;
    const events = tx.list("stock_events", { where: `"runId" = ? AND "itemId" = ?`, params: [run.id, itemId] });
    const amount = wanted.get(itemId) ?? 0;
    const already = before.get(itemId) ?? 0;
    const { amount: taken, open } = takenByRun(tx, run.id).get(itemId) ?? { amount: 0, open: 0 };
    const change = amount === already ? 0 : events.length === 0 ? amount : toMove(taken, already, amount);
    // Whoever looked at the shelf after the run saw what it had left there.
    const seen = lastSeen(tx, known);
    const leave = change > 0 ? isAfter(seen?.at ?? null, endedAt) || isAfter(known.countedAt, endedAt) : change < 0 && open <= 0;
    const move = Math.max(change, -Math.max(0, open));
    if (amount > 0 && (events.length > 0 || (change > 0 && !leave))) took = true;
    if (leave) notes.push(`${known.name} was ${seen?.kind === "estimate" ? "estimated" : "counted"} later, so its stock was left alone.`);
    if (move === 0 || leave) continue;
    const outcome = changeStock(tx, itemId, { kind: move > 0 ? "use" : "return", amount: Math.abs(move), reason: run.title, projectId: run.projectId, runId: run.id });
    notes.push(stockNote(outcome, `${say(Math.abs(move), known.unit)} ${move > 0 ? "used" : "put back"}`));
    if (move > 0) release(tx, run.projectId, outcome.item, move);
  }
  // What has left stock since is no longer named in the materials, but the run did take it.
  for (const [itemId, { amount, open }] of takenByRun(tx, run.id)) {
    if (amount <= 0 || tx.get("items", itemId)) continue;
    if (asBefore) took = true;
    else if (open > 0) changeStock(tx, itemId, { kind: "return", amount: open, reason: run.title, projectId: run.projectId, runId: run.id });
  }
  return took;
}

/** How much more to take, or below zero to put back. When there was less on the shelf than the run used, only what was there can go back. */
const toMove = (taken: number, already: number, amount: number): number => (amount > already ? tidy(amount - already) : Math.min(0, tidy(amount - Math.min(already, taken))));

function isAfter(seenAt: string | null, endedAt: string | null): boolean {
  if (!seenAt || !endedAt) return false;
  // Swedish dates are written as 2026-12-24.
  return isDay(endedAt) ? new Date(seenAt).toLocaleDateString("sv-SE") > endedAt : Date.parse(seenAt) > Date.parse(endedAt);
}

function perItem(tx: Tx, materials: readonly MaterialUse[], notes: string[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const use of materials) {
    const item = tx.get("items", use.itemId);
    const amount = item && use.amount ? convert(use.amount, use.unit, item.unit) : null;
    if (item && amount !== null) totals.set(item.id, tidy((totals.get(item.id) ?? 0) + amount));
    else if (use.amount !== 0) notes.push(notTaken(tx, use, item));
  }
  return totals;
}

function notTaken(tx: Tx, use: MaterialUse, item: ItemRow | undefined): string {
  if (use.amount === null) return `Nothing was taken out of stock for ${use.name}, because no amount was given. Send the amount, or attach the sliced file.`;
  if (item) return `${item.name} is kept in ${item.unit}, so ${say(use.amount, use.unit)} was not taken out of stock.`;
  const near = guessItem(tx, use.name)?.item;
  return `"${use.name}" is not linked to stock, so nothing was taken for it.${near ? ` If it is ${near.name} (${near.id}), send item: "${near.id}".` : ""}`;
}

function describeRun(before: RunRow | undefined, run: RunRow, project: ProjectRow | undefined): string {
  const what = `${PROCESS_WORD[run.process]} "${brief(run.title, 60)}"`;
  const place = project ? ` for ${project.name}` : "";
  const changed = before?.status !== run.status;
  if (run.status === "done" && (changed || before?.outcome !== run.outcome)) return `Finished ${what}${place}${run.outcome ? `: ${OUTCOME_WORD[run.outcome]}` : ""}`;
  if (changed && run.status === "running") return `Started ${what}${place}`;
  if (changed && run.status === "cancelled") return `Cancelled ${what}${place}`;
  if (!before) return `Planned ${what}${place}`;
  if (run.recipe && before.recipe !== run.recipe) return `Saved the recipe "${brief(run.recipe, 60)}" from ${what}`;
  return `Updated ${what}${place}`;
}
