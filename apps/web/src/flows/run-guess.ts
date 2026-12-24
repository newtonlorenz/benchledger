/** What is known before anybody types: the file, the machine, the material and the time of the next print or job. */
import type { BenchFile, Item, MachineType, MachineView, ProjectDetail, Run, RunProcess } from "@benchledger/core/contract";
import { minutesOf } from "@benchledger/core/time";
import { convert } from "@benchledger/core/units";
import { linesOf } from "./run-file.js";
import type { MaterialLine } from "./run-file.js";
import { newestFirst } from "./run-settings.js";

type Known = Pick<ProjectDetail, "files" | "runs" | "needs" | "currentVersion" | "name">;

/** The machines a file could be meant for. */
const FOR: Partial<Record<BenchFile["kind"], readonly MachineType[]>> = { slice: ["3d_printer"], gcode: ["3d_printer", "cnc", "laser"], model: ["3d_printer", "cnc", "laser"], board: ["cnc", "electronics"], drawing: ["laser", "cnc"] };
/** A whole thing put together, to look at. Nobody prints that. */
const TO_LOOK_AT = /\.(glb|gltf)$/iu;

/** "clamp-and-shoe.gcode.3mf" and "clamp-and-shoe.stl" are the same part. */
export const stemOf = (name: string): string => name.replace(/(\.gcode)?\.[a-z0-9]{1,8}$/iu, "");

/** What can be made of this version: its own files, and those for all versions. */
const filesToMake = (project: Known): BenchFile[] =>
  project.files.filter((file) => !file.replacedBy && (file.versionId === (project.currentVersion?.id ?? null) || file.versionId === null) && ["slice", "gcode", "model"].includes(file.kind) && !TO_LOOK_AT.test(file.name));

/** The sliced file of this version, else its model. What has not been made yet comes first. */
export function fileToMake(project: Known): BenchFile | null {
  const version = project.currentVersion?.id ?? null;
  const done = project.runs.filter((run) => run.versionId === version && (run.status === "running" || run.status === "done") && run.outcome !== "failed").map((run) => run.fileId);
  const made = new Set(project.files.filter((file) => done.includes(file.id)).map((file) => stemOf(file.name).toLowerCase()));
  const rank = (file: BenchFile): number => (file.kind === "model" ? 1 : 0) + (made.has(stemOf(file.name).toLowerCase()) ? 10 : 0);
  return filesToMake(project).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** The one the file was sliced for, else the only one that fits, else the last one used for this project, else the last one used. */
export function machineFor(machines: readonly MachineView[], file: BenchFile | null | undefined, runs: readonly Run[]): MachineView | null {
  const types = file && FOR[file.kind];
  const fits = types ? machines.filter(({ machine }) => types.includes(machine.type)) : machines;
  const printer = file?.meta.slice?.printer?.toLowerCase();
  const named = printer && fits.find(({ item }) => printer.includes(item.name.toLowerCase()) || item.name.toLowerCase().includes(printer));
  if (named) return named;
  const ready = fits.filter(({ machine }) => !machine.problem);
  const able = ready.length ? ready : fits;
  const of = (id: string | null): MachineView | undefined => able.find(({ item }) => item.id === id);
  const here = [...runs].sort(newestFirst).find((run) => of(run.machineId));
  const last = able.flatMap((view) => view.runs).filter((run) => run.status !== "planned").sort(newestFirst)[0];
  return of(here?.machineId ?? null) ?? of(last?.machineId ?? null) ?? able[0] ?? null;
}

/** The last time this very file was made. */
export const sameFile = (file: BenchFile | null | undefined, runs: readonly Run[]): Run | undefined =>
  (file ? runs.filter((run) => run.fileId === file.id && run.status !== "planned" && run.status !== "cancelled").sort(newestFirst)[0] : undefined);

/**
 * What to print it with. From the parts list, less what this version has used already, else the one spool that is loaded.
 * The list is for all of a version. So its amounts count only when there is one model, and for one of several only the material is a guess.
 */
export function materialFor(project: Known | undefined, machine: MachineView | null | undefined, items: readonly Item[]): MaterialLine[] {
  const version = project?.currentVersion?.id;
  const loaded = new Set(machine?.machine.loaded.flatMap((slot) => slot.itemId ?? []));
  const planned = (project?.needs ?? []).flatMap((need): MaterialLine[] => {
    const known = need.use ?? need.item;
    if (need.reusable || (known && known.kind !== "material") || !goesInAPrinter(known?.name ?? need.name, known?.unit ?? need.unit)) return [];
    const uses = project!.runs.filter((run) => run.versionId === version && run.status === "done" && run.outcome !== "failed").flatMap((run) => run.materials).filter((use) => use.itemId === known?.id);
    const used = uses.reduce((sum, use) => sum + (convert(use.amount ?? 0, use.unit, need.unit) ?? 0), 0);
    // To a tenth of a gram, also where the list is in kilos.
    const exact = ["kg", "l"].includes(need.unit) ? 1e4 : 10;
    const left = Math.round((need.quantity - used) * exact) / exact;
    // "12 links, 15 g each" is what all of them take, and nobody prints all of them by this one file.
    if (EACH.test([need.name, need.spec, need.note].join("\n"))) return [{ itemId: known?.id ?? null, name: known?.name ?? need.name, amount: "", unit: known?.unit ?? "g", other: !known }];
    return left > need.quantity / 10 ? [{ itemId: known?.id ?? null, name: known?.name ?? need.name, amount: String(left), unit: need.unit, other: !known }] : [];
  });
  if (project && new Set(filesToMake(project).map((file) => stemOf(file.name).toLowerCase())).size === 1 && planned.length) return planned;
  const guess = planned.find((line) => loaded.has(line.itemId ?? "")) ?? planned[0];
  if (guess) return [{ ...guess, amount: "" }];
  const [spool, ...more] = items.filter((item) => loaded.has(item.id));
  return spool && more.length === 0 ? [{ itemId: spool.id, name: spool.name, amount: "", unit: spool.unit, other: false }] : [];
}
const EACH = /\d\s*\p{L}+\s+(?:each|apiece|a piece|per piece|for one|for each)\b/iu;
/** Filament is weighed, and resin may be poured. Hose, sheet and solder are on the list for somebody else. */
const goesInAPrinter = (name: string, unit: string): boolean => (["g", "kg"].includes(unit) ? !/\b(?:solder|glue|epoxy|paint)\b/iu.test(name) : ["ml", "l"].includes(unit) && /\bresin\b/iu.test(name));

/** Everything it took the last time, without the part that nobody knows any more. */
export const asBefore = (run: Run): { lines: MaterialLine[]; minutes: number | null } => ({ lines: linesOf(run.materials), minutes: run.outcome === "failed" ? run.estimateMinutes : minutesOf(run) });

/** "Clamp and shoe v2": the part, and the version it belongs to. */
export function titleFor(file: BenchFile | null | undefined, project: Pick<Known, "name"> | undefined, label: string | null | undefined): string {
  const said = (file ? stemOf(file.name).replaceAll(/[-_]+/gu, " ").trim() : "") || project?.name || "";
  if (!said) return "";
  const title = said.charAt(0).toUpperCase() + said.slice(1);
  return !label || title.toLowerCase().split(/\s+/u).includes(label.toLowerCase()) ? title : `${title} ${label}`;
}

/** What a file is made with when no machine says so. */
export const workFor = (file: BenchFile | null | undefined): RunProcess => (file && ["slice", "gcode", "model"].includes(file.kind) ? "print" : file?.kind === "firmware" ? "flash" : "other");
