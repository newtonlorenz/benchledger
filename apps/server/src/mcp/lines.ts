/** One thing on one line: its code, its name, then only what matters. */
import type {
  Activity, ArrivingLine, BenchFile, Check, FileMeta, Item, ItemBrief, KnownDimension, Learned, LoadedSlot, MachineInfo, MaterialUse, Need, Note, Offer,
  Order, OrderLineView, ProjectSummary, Run, Step, StockEvent, Task, Version, WorkshopOverview
} from "@benchledger/core";
import { minutesOf } from "@benchledger/core/time";
import { amount, bytes, clip, count, date, duration, join, moment, money, sentence, settings, size } from "./format.js";

export const called = (thing: { id: string; name: string }): string => `${thing.id} ${clip(thing.name, 120)}`;

export const VERDICT_WORDS = { untested: "not tested yet", works: "works", needs_work: "needs work", failed: "failed" } as const;
const MACHINE_WORDS = { "3d_printer": "3D printer", cnc: "CNC", laser: "laser", electronics: "electronics bench", sewing: "sewing machine", other: "machine" } as const;

// ---------------------------------------------------------------- stock

/** How much there is and how far to trust that. */
export function quantity(item: ItemBrief, now: Date): string {
  if (item.quantity === null) {
    if (item.status === "wanted") return "none here, only on the shopping list";
    if (item.level) return `${item.level === "out" ? "none left" : item.level === "low" ? "running low" : "plenty"} (never counted)`;
    return item.kind === "machine" || item.kind === "tool" ? "in the workshop" : "amount not known";
  }
  const since = item.sinceCount < 0 ? ", less what was used since" : item.sinceCount > 0 ? ", plus what came since" : "";
  const trust =
    item.confidence === "counted" ? (item.countedAt ? `counted ${date(item.countedAt, now)}${since}` : "counted")
    : item.confidence === "estimated" ? "an estimate"
    : "not counted";
  const free = item.available !== null && item.available !== item.quantity ? `, ${amount(item.available, item.unit)} free` : "";
  return `${amount(item.quantity, item.unit)}${free} (${trust})`;
}

const LOW_WORDS: Partial<Record<ItemBrief["status"], string>> = { low: "low", out: "out", on_order: "none here, on order" };

export function itemLine(item: ItemBrief, now: Date): string {
  return `${called(item)}: ${join([quantity(item, now), item.quantity === null ? null : item.builtInto ? `built into ${clip(item.builtInto, 80)}` : LOW_WORDS[item.status], item.location])}`;
}

/** An item as a stock check shows it, with the orders that bring more. */
export function stockLine(item: Item, now: Date, coming: readonly ArrivingLine[] = []): string {
  return join([
    itemLine(item, now),
    ...(item.machine ? machineFacts(item.machine) : []),
    ...(coming.length ? coming.map((line) => `${amount(line.quantity, line.unit)} on order in ${line.orderId}${line.expectedAt ? `, expected ${date(line.expectedAt, now)}` : ""}`) : [item.onOrder > 0 && `${amount(item.onOrder, item.unit)} on order`]),
    item.want !== null && item.want > 0 && `wants ${amount(item.want, item.unit)} more`,
    clip([item.brand, item.model].filter(Boolean).join(" "), 80),
    settings(item.specs, 8),
    item.notes && clip(item.notes, 140),
    item.archivedAt && "archived"
  ]);
}

/** Something on its way, which may never have been in stock. */
export const arrivingLine = (line: ArrivingLine, now: Date): string => join([
  `${clip(line.name, 120)}${line.itemId ? ` (${line.itemId}): ` : ": none here, "}${amount(line.quantity, line.unit)} on order in ${line.orderId} from ${clip(line.supplier, 80)}`,
  line.expectedAt ? `expected ${date(line.expectedAt, now)}` : "no delivery date",
  line.projectId && `for ${line.needId} of ${line.projectId} ${clip(line.projectName ?? "", 60)}`
]);

const loadedLine = (slot: LoadedSlot): string => `${slot.slot}: ${clip(slot.label, 60) || "empty"}${slot.itemId ? ` (${slot.itemId})` : ""}`;

export function machineFacts(machine: Pick<MachineInfo, "type" | "volume" | "loaded" | "problem">): string[] {
  return [
    MACHINE_WORDS[machine.type],
    machine.volume ? size(machine.volume) : "",
    machine.loaded.length ? `loaded: ${machine.loaded.map(loadedLine).join("; ")}` : "",
    machine.problem ? `PROBLEM: ${clip(machine.problem)}` : ""
  ].filter(Boolean);
}

export function machineLine(machine: WorkshopOverview["machines"][number]): string {
  return `${called(machine)}: ${join([...machineFacts(machine), machine.busyWith ? `busy with ${clip(machine.busyWith, 120)}` : !machine.problem && "free"])}`;
}

export function stockEventLine(event: StockEvent, now: Date): string {
  const change = `${event.delta > 0 ? "+" : ""}${amount(event.delta, event.unit)}`;
  return join([
    `${date(event.at, now)} ${event.kind}: ${change}`,
    event.after !== null && `${amount(event.after, event.unit)} after`,
    event.reason && clip(event.reason, 120),
    [event.projectId, event.runId, event.orderId].filter(Boolean).join(" "),
    event.actor.name
  ]);
}

// ---------------------------------------------------------------- projects

export function versionLine(version: Version): string {
  const { changes, why, learned } = version;
  return [
    `${version.id} ${version.label}${version.isCurrent ? " (current)" : ""}: ${VERDICT_WORDS[version.verdict]}.`,
    changes && `Changed: ${sentence(clip(changes, 400))}`,
    why && `Why: ${sentence(clip(why, 400))}`,
    learned && `Learned: ${sentence(clip(learned, 400))}`
  ].filter(Boolean).join(" ");
}

/** "2 of 5 ready, 1 to buy, 2 on order" */
export const partsSummary = ({ parts }: ProjectSummary): string => join([
  `${parts.have} of ${parts.total} ready`, parts.buy > 0 && `${parts.buy} to buy`, parts.decide > 0 && `${parts.decide} to decide`, parts.make > 0 && `${parts.make} to make`,
  parts.check > 0 && `${parts.check} to check`, parts.ordered > 0 && `${parts.ordered} on order`
], ", ");

export function projectLine(project: ProjectSummary): string {
  const { currentVersion, next } = project;
  return join([
    `${called(project)}: ${project.stage}`,
    currentVersion && `${currentVersion.label} ${VERDICT_WORDS[currentVersion.verdict]}`,
    project.where ? `${clip(project.where, 300)}${project.whereStale ? " (the work has moved on since)" : ""}` : project.goal && `goal: ${clip(project.goal, 200)}`,
    project.parts.total > 0 && (project.parts.have === project.parts.total ? `all ${count(project.parts.total, "part")} ready` : `parts: ${partsSummary(project)}`),
    next && `next: ${clip(next.title, 120)} (${next.id}, ${next.who === "you" ? "for the person" : "for an assistant"})`,
    project.archivedAt && "archived"
  ]);
}

/** "Example Parts 12.00 EUR for 50, seen 20 Dec, https://... (chosen)" */
export function offerText(offer: Offer, now: Date): string {
  const price = offer.price === null ? "price not known" : money(offer.price, offer.currency);
  const pack = offer.packSize === 1 ? "" : `${offer.price === null ? ", pack of" : " for"} ${offer.packSize}`;
  return `${clip(offer.supplier, 80)} ${price}${pack}${offer.shipping ? ` plus ${money(offer.shipping, offer.currency)} shipping` : ""}, seen ${date(offer.seenAt, now)}${offer.url ? `, ${offer.url}` : ""}${offer.chosen ? " (chosen)" : ""}`;
}

/** Every offer, the chosen one first. */
export const offersText = (offers: readonly Offer[], now: Date): string =>
  offers.length ? `${offers.length === 1 ? "offer" : `${offers.length} offers`}: ${[...offers].sort((a, b) => Number(b.chosen) - Number(a.chosen)).map((offer) => offerText(offer, now)).join("; ")}` : "";

const NEED_WORDS: Record<Need["state"], string> = { make: "TO MAKE", buy: "TO BUY", decide: "TO DECIDE", check: "TO CHECK", ordered: "on order", have: "have" };

/** Something on the shelf under another name. Only the person can say whether it is the same. */
export const mayBe = (item: ItemBrief, now: Date): string => `MAY BE IN STOCK, ask: ${itemLine(item, now)}`;

export function needLine(need: Need, now: Date): string {
  const missing = need.state !== "have" && need.state !== "ordered";
  return join([
    `${called(need)}: ${need.reusable && need.quantity === 1 ? "" : `${amount(need.quantity, need.unit)}, `}${NEED_WORDS[need.state]}${need.short > 0 && need.short !== need.quantity ? ` ${amount(need.short, need.unit)}` : ""}`,
    clip(need.because, 200),
    need.decided && `decided: ${clip(need.decided, 200)}`,
    need.spec && clip(need.spec, 200),
    need.maybe && mayBe(need.maybe, now),
    need.item && `uses ${called(need.item)}`,
    missing && need.alternatives.length > 0 && `or ${need.alternatives.slice(0, 4).map(called).join(", ")}`,
    need.optional && "optional",
    need.reusable && "tool, not used up",
    need.setAside > 0 && `${amount(need.setAside, need.unit)} set aside`,
    missing && offersText(need.offers, now),
    need.note && clip(need.note, 160)
  ]);
}

export const RESULT_WORDS = { pending: "not checked yet", pass: "PASS", fail: "FAIL" } as const;

/** `version` names the version it was tested on, when that is not the current one. */
export function checkLine(check: Check, now: Date, version?: string): string {
  return join([
    `${called(check)}: ${RESULT_WORDS[check.result]}${version ? ` on ${version}, not on the current version` : ""}`,
    check.measured && `measured ${clip(check.measured, 160)}`,
    check.expected && `should be ${clip(check.expected, 200)}`,
    check.note && clip(check.note, 200),
    !version && check.versionId && check.result !== "pending" && `on ${check.versionId}`,
    check.at && check.result !== "pending" && date(check.at, now)
  ]);
}

export function stepLine(step: Step): string {
  return join([
    `${step.done ? "[done]" : "[to do]"} ${step.id} ${clip(step.title, 160)}`,
    step.minutes !== null && step.minutes > 0 && duration(step.minutes),
    step.body && clip(step.body, 300),
    step.needIds.length > 0 && `uses ${step.needIds.join(", ")}`,
    step.fileId && `see ${step.fileId}${step.fileWarning ? ` (CHECK: ${step.fileWarning})` : ""}`
  ]);
}

const ANSWER_WORDS = { done: "a job to do", confirm: "yes or no", choice: "a choice", number: "a number", text: "a few words", photo: "a photo" } as const;

function answerOf(task: Task): string {
  const value = task.answer ?? (task.status === "dropped" ? "dropped without an answer" : "done");
  const unit = task.unit && task.answerKind === "number" && !value.includes(task.unit) ? ` ${task.unit}` : "";
  return `${clip(value, 600)}${unit}${task.answerFileId ? ` (see ${task.answerFileId}, open it with read_file)` : ""}`;
}

export function taskLine(task: Task, now: Date, options: { project?: boolean } = {}): string {
  const where = options.project && task.projectId ? ` [${task.projectId}${task.projectName ? ` ${clip(task.projectName, 60)}` : ""}]` : "";
  const head = `${task.id} ${clip(task.title, 200)}${where}`;
  if (task.status !== "open") {
    // An answer somebody passed on is not the same as the person's own.
    const passedOn = task.who === "you" && task.answeredBy?.kind === "agent" && `${task.answer === null ? "closed" : "passed on"} by ${clip(task.answeredBy.name, 60)}`;
    const how = join([task.answeredAt && date(task.answeredAt, now), passedOn], ", ");
    return `${head} -> ${answerOf(task)}${how ? ` (${how})` : ""}`;
  }
  const wants = task.who === "you" ? ANSWER_WORDS[task.answerKind] : "";
  return join([
    `${head}${wants ? ` (${wants}${task.unit ? ` in ${task.unit}` : ""}${task.options.length ? `: ${task.options.join(" / ")}` : ""})` : ""}`,
    task.detail && clip(task.detail, 240),
    [task.needId, task.itemId, task.runId, task.fileId].some(Boolean) && `about ${[task.needId, task.itemId, task.runId, task.fileId].filter(Boolean).join(", ")}`,
    task.checkId && `settles check ${task.checkId}`,
    task.fileWarning && `CHECK ${task.fileId}: ${task.fileWarning}`
  ]);
}

// ---------------------------------------------------------------- making

const materialText = (use: MaterialUse): string =>
  `${use.amount === null ? "" : `${amount(use.amount, use.unit)} `}${clip(use.name, 80)}${use.itemId ? ` (${use.itemId})` : ""}`;

function runState(run: Run, now: Date): string {
  if (run.status === "planned") return "planned";
  if (run.status === "running") return `RUNNING${run.startedAt ? ` since ${moment(run.startedAt, now)}` : ""}${ending(run, now)}`;
  if (run.status === "cancelled") return "cancelled";
  const when = run.endedAt ?? run.startedAt;
  return `${run.outcome ? run.outcome.toUpperCase() : "finished, outcome not recorded"}${when ? ` ${date(when, now)}` : ""}`;
}

/** When a running job should be done. Only known when it has a clock time and an estimate. */
function ending({ startedAt, estimateMinutes }: Run, now: Date): string {
  if (!startedAt?.includes("T") || !estimateMinutes) return "";
  const end = new Date(Date.parse(startedAt) + estimateMinutes * 60_000);
  const when = moment(end.toISOString(), now);
  return end < now ? `, PAST ITS TIME: it should have ended ${when}. Ask how it went` : `, should end ${when}`;
}

export function runLine(run: Run, now: Date, options: { project?: boolean; settings?: number } = {}): string {
  const time = minutesOf(run);
  return join([
    `${run.id} ${clip(run.title, 120)} (${join([run.process, run.versionLabel, run.copies > 1 && `${run.copies} copies`], ", ")}): ${runState(run, now)}`,
    options.project && run.projectId && `${run.projectId} ${clip(run.projectName ?? "", 60)}`.trim(),
    run.recipe && `recipe "${clip(run.recipe, 80)}"`,
    run.machineName && `${clip(run.machineName, 60)}${run.machineId ? ` (${run.machineId})` : ""}`,
    time !== null && time > 0 && duration(time),
    run.materials.map(materialText).join(" + "),
    run.problems.length > 0 && `problems: ${run.problems.join(", ")}`,
    Object.keys(run.settings).length > 0 && `settings: ${settings(run.settings, options.settings ?? 14)}`,
    run.note && clip(run.note, 400),
    [run.fileId, ...run.photoIds].filter(Boolean).length > 0 && `files: ${[run.fileId, ...run.photoIds].filter(Boolean).slice(0, 6).join(", ")}`
  ]);
}

const BASIS_WORDS = { measured: "measured", spec: "from the specification", assumed: "ASSUMED, not verified", told: "the person said so" } as const;

export function noteLine(note: Note, now: Date, options: { project?: boolean; max?: number } = {}): string {
  const value = note.value ? `: ${note.value}${note.unit ? ` ${note.unit}` : ""}` : "";
  const basis = note.type === "fact" ? (note.basis ? BASIS_WORDS[note.basis] : "source not recorded") : "";
  return join([
    `${note.id} ${clip(note.title, 200)}${value} (${join([basis, date(note.createdAt, now)], ", ")})`,
    note.body && clip(note.body, options.max ?? 400),
    options.project && note.projectId && `${note.projectId} ${clip(note.projectName ?? "", 60)}`.trim(),
    note.itemId && `about ${note.itemId}`,
    note.supersededBy && `REPLACED by ${note.supersededBy}`
  ]);
}

/** What a version taught, for whoever makes something like it. */
export const learnedLine = (version: Learned): string =>
  join([`${version.id} ${version.label} of ${version.projectId} ${clip(version.projectName ?? "", 60)} (${VERDICT_WORDS[version.verdict]}): ${clip(version.learned, 600)}`]);

export function dimensionLine({ id, name, value, basis, projectId, projectName }: KnownDimension): string {
  const source = id.startsWith("N-") ? (basis ? BASIS_WORDS[basis] : "source not recorded") : id.startsWith("I-") ? "saved with the item" : "asked for in a parts list";
  return join([`${id} ${clip(name, 160)}: ${clip(value, 300)} (${source})`, projectId && `${projectId} ${clip(projectName ?? "", 60)}`]);
}

// ---------------------------------------------------------------- buying and files

const ORDER_WORDS = { ordered: "ordered", shipped: "shipped", arrived: "arrived", cancelled: "cancelled" } as const;

/** "line 1 LED strip (I-4) for L-3: ordered 2 m, came 1 m, 1 m missing, not counted" */
function orderLineText(line: OrderLineView, status: Order["status"], currency: string | null): string {
  const missing = Number((line.quantity - line.received).toFixed(6));
  return join([
    `line ${line.id} ${clip(line.name, 80)}${line.itemId ? ` (${line.itemId})` : ""}${line.needId ? ` for ${line.needId}${line.projectId ? ` of ${line.projectId}` : ""}` : ""}: ordered ${amount(line.quantity, line.unit)}`,
    (line.received > 0 || status === "arrived") && `came ${amount(line.received, line.unit)}`,
    missing > 0 && status === "arrived" && `${amount(missing, line.unit)} missing`,
    missing > 0 && line.received > 0 && ["ordered", "shipped"].includes(status) && `${amount(missing, line.unit)} still to come`,
    missing < 0 && `${amount(-missing, line.unit)} more than ordered`,
    line.received > 0 && (line.counted ? "counted" : "not counted"),
    line.price !== null && money(line.price, currency)
  ], ", ");
}

export function orderLine(order: Order, now: Date, options: { lines?: number } = {}): string {
  const limit = options.lines ?? 6;
  const when =
    order.status === "arrived" ? order.arrivedAt && `arrived ${date(order.arrivedAt, now)}`
    : order.status === "cancelled" ? "cancelled"
    : `${ORDER_WORDS[order.status]}, ${order.expectedAt ? `expected ${date(order.expectedAt, now)}` : "no delivery date"}`;
  return join([
    `${order.id} ${clip(order.supplier, 80)}${order.number ? ` ${order.number}` : ""}: ${when || ORDER_WORDS[order.status]}`,
    order.lines.slice(0, limit).map((line) => orderLineText(line, order.status, order.currency)).join("; "),
    order.lines.length > limit && `${order.lines.length - limit} more lines`,
    order.total !== null && `total ${money(order.total, order.currency)}`,
    order.trackingUrl,
    order.note && clip(order.note, 160)
  ]);
}

/** What was read out of a file, in one line. */
export function metaText(meta: FileMeta): string {
  const { model, slice, board, image, text } = meta;
  return join([
    slice && join([
      slice.totalMinutes !== null && `prints in ${duration(slice.totalMinutes)}`,
      slice.totalGrams !== null && amount(slice.totalGrams, "g"),
      slice.material, slice.nozzle && `${slice.nozzle}${/^[\d.]+$/u.test(slice.nozzle) ? " mm" : ""} nozzle`,
      slice.layerHeight !== null && `${slice.layerHeight} mm layers`,
      slice.supports !== null && (slice.supports ? "supports on" : "no supports"),
      slice.printer && `for ${slice.printer}`,
      slice.plates.length > 1 && `${slice.plates.length} plates`
    ], ", "),
    model && join([size(model.size), count(model.parts, "part"), model.volumeCm3 ? `${amount(model.volumeCm3, "cm3")}` : null, ...(model.warnings ?? []).map((warning) => `warning: ${warning}`)], ", "),
    board && join([board.size && size(board.size), board.thicknessMm !== null && `${board.thicknessMm} mm thick`, count(board.footprints, "footprint"), count(board.holes, "hole"), ...(board.warnings ?? []).map((warning) => `warning: ${warning}`)], ", "),
    image && `${image.width} x ${image.height} pixels`,
    text && count(text.lines, "line")
  ]);
}

export function fileState(file: BenchFile): string {
  if (file.analysis === "pending") return "still being read";
  return file.analysis === "failed" ? `could not be read${file.meta.error ? `: ${clip(file.meta.error, 160)}` : ""}` : "";
}

/** `version` names the version it belongs to, when that is not the current one. */
export function fileLine(file: BenchFile, version?: string): string {
  return join([
    `${called(file)} (${join([file.kind, bytes(file.size), file.edition > 1 && `edition ${file.edition}`], ", ")})`,
    version && `from ${version}, not the current version`,
    metaText(file.meta),
    fileState(file),
    file.note && clip(file.note, 200),
    [version ? null : file.versionId, file.itemId, file.runId].filter(Boolean).join(", "),
    file.replacedBy && `REPLACED by ${file.replacedBy}`
  ]);
}

export const activityLine = (entry: Activity, now: Date): string =>
  `${entry.id} ${date(entry.at, now)} ${clip(entry.actor.name, 60)}: ${clip(entry.summary, 200)}${entry.undoneAt ? " (undone)" : ""}`;
