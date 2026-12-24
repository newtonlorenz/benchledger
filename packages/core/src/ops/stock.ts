/** What the workshop owns: counting, using, moving, and the machines. */
import { BenchError } from "../contract/index.js";
import type { LoadedSlot, MachineInfo, OpParsed, Specs } from "../contract/index.js";
import { isOnlyWanted, requiredFirst } from "../rules/readiness.js";
import { maybeSame, sameThing } from "../rules/match.js";
import { changeStock } from "../rules/stock.js";
import { convert, normalUnit, say, tidy } from "../rules/units.js";
import { holding, sameNameKey } from "../rules/words.js";
import type { Tx } from "../store/store.js";
import type { ItemRow, NeedRow } from "../store/tables.js";
import type { Handler } from "./context.js";
import { alike, fileOf, itemsNamed, linkTo, nameKey, resolve } from "./resolve.js";
import { settlePart } from "./tasks.js";
import { Views, readSettings } from "./views.js";
import { brief, count, list } from "./words.js";

type StockLine = OpParsed<"save_stock">["items"][number];

interface SavedLine {
  /** Nothing when the line added an item. */
  before: ItemRow | undefined;
  item: ItemRow;
  /** "Counted M3 inserts: 50 pcs" */
  summary: string;
}

export const save_stock: Handler<"save_stock"> = (ctx, input) => {
  const notes: string[] = [];
  const rows = ctx.write((tx) => {
    const saved = input.items.map((line) => saveLine(tx, line, notes));
    const only = input.items.length === 1 ? input.items[0]! : undefined;
    const project = only?.project ? resolve(tx, "projects", only.project).id : only?.need ? resolve(tx, "needs", only.need).projectId : undefined;
    tx.say(describeAll(saved), { projectId: project ?? null, refs: saved.map((line) => line.item.id) });
    return saved.map((line) => line.item.id);
  });
  const views = new Views(ctx.store);
  return { saved: [...new Set(rows)].map((id) => views.item(ctx.store.get("items", id)!)), notes: [...new Set(notes)] };
};

function describeAll(saved: readonly SavedLine[]): string {
  const changed = saved.filter((line) => line.before?.rev !== line.item.rev);
  const lines = changed.length ? changed : saved;
  if (lines.length === 1) return lines[0]!.summary;
  if (lines.every((line) => line.summary === movedTo(line.item))) {
    const places = new Set(lines.map((line) => line.item.location));
    return `Moved ${count(lines.length, "item")}${places.size === 1 ? ` to ${[...places][0]}` : ""}`;
  }
  const added = lines.filter((line) => !line.before).length;
  const updated = lines.length - added;
  return [added ? `Added ${count(added, "item")} to stock` : "", updated ? `${added ? "updated" : "Updated"} ${count(updated, "item")}` : ""].filter(Boolean).join(" and ");
}

function saveLine(tx: Tx, line: StockLine, notes: string[]): SavedLine {
  const amounts = (["count", "estimate", "add", "use"] as const).filter((key) => line[key] !== undefined);
  if (amounts.length > 1) throw new BenchError("invalid", `Send only one of ${list(amounts)} for ${line.name ?? line.item ?? "an item"}.`);
  const mode = amounts[0];
  const existing = findExisting(tx, line, notes);
  if (!existing && !line.name) throw new BenchError("invalid", "A new item needs a name.");
  if (!existing && mode === "use") throw new BenchError("not_found", `${line.name} is not in stock, so none can be used up. Add it first.`);

  const givenUnit = line.unit === undefined ? undefined : normalUnit(line.unit);
  if (existing && givenUnit && (mode === "use" || mode === "add") && existing.quantity !== null && convert(1, givenUnit, existing.unit) === null) {
    throw new BenchError("invalid", `${existing.name} is kept in ${existing.unit}. Give the amount in ${existing.unit}.`);
  }
  if (line.category && line.category !== existing?.category) hintCategory(tx, line.category, notes);
  let item = applyDetails(tx, existing ?? newItem(tx, line, mode !== undefined), line, mode !== undefined, givenUnit, notes);
  if (existing && existing.archivedAt !== null && item.archivedAt === null && line.archived === undefined) notes.push(`${item.name} (${item.id}) was archived and has been brought back.`);
  const projectId = linkTo(tx, "projects", line.project) ?? null;
  let moved = "";
  if (mode) {
    const typed = line[mode]!;
    const amount = (existing && givenUnit ? convert(typed, givenUnit, item.unit) : null) ?? typed;
    const outcome = changeStock(tx, item.id, { kind: mode, amount, reason: line.reason ?? null, projectId });
    item = outcome.item;
    if (mode === "use") release(tx, projectId, item, amount);
    if (outcome.shortBy > 0) notes.push(`That is ${say(outcome.shortBy, item.unit)} more ${item.name} than was on record. It now shows none left and needs a count.`);
    moved = mode === "use" ? `Used ${say(amount, item.unit)} of ${item.name}` : mode === "add" && existing ? `Added ${say(amount, item.unit)} of ${item.name}` : `${mode === "count" ? "Counted" : "Estimated"} ${item.name}: ${say(amount, item.unit)}`;
  }
  if (line.need) {
    const need = resolve(tx, "needs", line.need);
    tx.update("needs", need.id, { itemId: item.id });
  }
  if (mode === "count") answerWithCount(tx, item, notes);
  if (!existing) {
    giveToWaiting(tx, item, notes);
    if (!line.separate) hintTwin(tx, item, notes);
  }
  return { before: existing, item, summary: describe(existing, item, moved) };
}

/** What has been used no longer has to be held for the project. */
export function release(tx: Tx, projectId: string | null, item: ItemRow, used: number): void {
  if (!projectId) return;
  let left = used;
  // A stand-in frees the part it stood in for.
  const holding = requiredFirst(tx.list("needs", { where: `"projectId" = ? AND "setAside" > 0`, params: [projectId] }));
  for (const need of [...holding.filter((line) => line.itemId === item.id), ...holding.filter((line) => line.itemId !== item.id && line.alternativeIds.includes(item.id))]) {
    const held = convert(need.setAside, need.unit, item.unit);
    if (held === null || left <= 0) continue;
    const freed = Math.min(held, left);
    left = tidy(left - freed);
    tx.update("needs", need.id, { setAside: convert(tidy(held - freed), item.unit, need.unit) ?? 0 });
  }
}

/** A part that was not in stock when the list was written is, now that the same thing is. What may be the same is only pointed out, except for the part it came for. */
export function giveToWaiting(tx: Tx, item: ItemRow, notes: string[], cameFor: string | null = null): void {
  const waiting = [...tx.rows("needs").values()].filter((need) => {
    const project = tx.get("projects", need.projectId);
    return !tx.get("items", need.itemId) && project?.archivedAt === null && project.stage !== "done";
  });
  const place = (need: NeedRow): string => tx.get("projects", need.projectId)!.name;
  const same = waiting.filter((need) => nameKey(need) === nameKey(item) || sameThing(need.name, item.name));
  for (const need of same) tx.update("needs", need.id, { itemId: item.id });
  if (same.length) notes.push(`${item.name} (${item.id}) is linked to the parts list of ${list([...new Set(same.map(place))])}.`);
  const near = waiting.filter((need) => need.id !== cameFor && !same.includes(need) && maybeSame(need.name, item.name)).slice(0, 3);
  if (near.length) notes.push(`${item.name} (${item.id}) may be ${near.map((need) => `${need.name} (${need.id}) for ${place(need)}`).join(" or ")}. Send need with the code of that part if it is.`);
}

/** Whoever counted has answered "how many are left". An assistant's count is not the person's answer. */
function answerWithCount(tx: Tx, item: ItemRow, notes: string[]): void {
  if (tx.actor.kind !== "person" || item.quantity === null) return;
  for (const task of tx.list("tasks", { where: `"itemId" = ? AND "status" = 'open' AND "who" = 'you' AND "answerKind" = 'number'`, params: [item.id] })) {
    const left = task.unit === null ? null : convert(item.quantity, item.unit, task.unit);
    if (left === null) continue;
    tx.update("tasks", task.id, { status: "done", answer: String(left), answeredAt: tx.at, answeredBy: tx.actor });
    notes.push(`"${brief(task.title, 60)}" (${task.id}) is answered by your count: ${say(left, task.unit!)}.`);
    settlePart(tx, task.needId, say(left, task.unit!), notes);
  }
}

const movedTo = (item: ItemRow): string => `Moved ${item.name} to ${item.location}`;

function describe(before: ItemRow | undefined, after: ItemRow, moved: string): string {
  if (!before && isOnlyWanted(after)) return `Put ${after.name} on the shopping list`;
  if (!before) return `Added ${after.name}${after.quantity === null ? "" : `: ${say(after.quantity, after.unit)}`}${after.location ? `, ${after.location}` : ""}`;
  if (moved) return moved;
  const { machine } = after;
  if (machine && before.machine && machine.problem !== before.machine.problem) return machine.problem ? `${after.name} needs attention: ${machine.problem}` : `${after.name} is ready again`;
  if (machine && before.machine && JSON.stringify(machine.loaded) !== JSON.stringify(before.machine.loaded)) return `Changed what is loaded in ${after.name}`;
  if (before.archivedAt === null && after.archivedAt !== null && !isOnlyWanted(before)) return `Archived ${after.name}`;
  if (before.archivedAt !== null && after.archivedAt === null) return `Brought back ${after.name}`;
  if (before.location !== after.location) return after.location ? movedTo(after) : `Cleared where ${after.name} lives`;
  if (before.want !== after.want) return after.want ? `Put ${after.name} on the shopping list` : `Took ${after.name} off the shopping list`;
  if (after.unitCost !== null && changedOnly(before, after, ["unitCost", "currency", "supplier", "url"]) && (before.unitCost !== after.unitCost || before.currency !== after.currency)) return `Set the price of ${after.name} to ${tidy(after.unitCost)}${after.currency ? ` ${after.currency}` : ""}`;
  if (before.level !== after.level && after.level) return `Marked ${after.name} as ${after.level === "plenty" ? "plenty left" : after.level === "low" ? "running low" : "used up"}`;
  return `Updated ${after.name}`;
}

function changedOnly(before: ItemRow, after: ItemRow, fields: readonly (keyof ItemRow)[]): boolean {
  const others = (Object.keys(after) as (keyof ItemRow)[]).filter((field) => !["rev", "updatedAt", ...fields].includes(field));
  return others.every((field) => JSON.stringify(before[field]) === JSON.stringify(after[field]));
}

/** An item by code, or the one item that already has this name. */
function findExisting(tx: Tx, line: StockLine, notes: string[]): ItemRow | undefined {
  if (line.item) return resolve(tx, "items", line.item);
  if (!line.name || line.separate) return undefined;
  const same = itemsNamed(tx, line.name);
  const live = same.filter((item) => item.archivedAt === null);
  const exact = (live.length ? live : same).filter((item) => (!line.brand || !item.brand || sameNameKey(item.brand) === sameNameKey(line.brand)) && (!line.model || !item.model || sameNameKey(item.model) === sameNameKey(line.model)));
  if (exact.length > 1) {
    const candidates = exact.slice(0, 8).map((item) => ({ id: item.id, title: [item.name, item.brand, item.location].filter(Boolean).join(", ") }));
    throw new BenchError("ambiguous", `There are ${exact.length} items called ${line.name}: ${candidates.map((item) => `${item.title} (${item.id})`).join("; ")}. Say which with \`item\`, or send separate: true to add another.`, { candidates });
  }
  const [found] = exact;
  if (found && !comesBack(found, line)) notes.push(`Updated ${found.name} (${found.id}), which ${found.archivedAt === null ? "was already in stock" : "is archived"}.`);
  return found;
}

/** Something put away is of use again once there is some, or somebody wants some. */
function comesBack(item: ItemRow, line: StockLine): boolean {
  const some = Boolean(line.count || line.estimate || line.add || line.want || (line.level && line.level !== "out"));
  return item.archivedAt !== null && line.archived === undefined && some;
}

/** Tells of things that were there before and may well be the same. */
function hintTwin(tx: Tx, added: ItemRow, notes: string[]): void {
  const twins = [...tx.rows("items").values()].filter((item) => item.archivedAt === null && !tx.isNew(item.id) && alike(item, added)).slice(0, 3);
  if (twins.length === 0) return;
  const advice = twins.length === 1 ? `If it is the same, update ${twins[0]!.id}` : "If it is one of them, update that one";
  notes.push(`${added.name} (${added.id}) looks like ${twins.map((item) => `${item.name} (${item.id})`).join(" or ")}. ${advice} and remove ${added.id}.`);
}

/** Two words for one shelf make things hard to find. */
function hintCategory(tx: Tx, category: string, notes: string[]): void {
  const known = [...new Set([...tx.rows("items").values()].map((item) => item.category))].filter((other): other is string => other !== null);
  if (known.some((other) => sameNameKey(other) === sameNameKey(category))) return;
  const near = known.find((other) => holding(sameNameKey(category))(sameNameKey(other)) || holding(sameNameKey(other))(sameNameKey(category)));
  if (near) notes.push(`There is already a category "${near}". "${category}" is a new one.`);
}

/** The wish is taken off, and nothing else is said about it. */
const isLetGo = (tx: Tx, item: ItemRow, line: StockLine, hasAmount: boolean): boolean =>
  line.want !== undefined && !line.want && !hasAmount && line.level === undefined && !line.location && isOnlyWanted(item) && isForgotten(tx, item);

/** Something that was never here goes with the order that would have brought it. */
export function letGo(tx: Tx, itemId: string | null): void {
  const item = tx.get("items", itemId);
  if (item && item.want === null && item.archivedAt === null && isOnlyWanted(item) && isForgotten(tx, item)) tx.update("items", item.id, { archivedAt: tx.at });
}

/** No project needs it and no order brings it. */
function isForgotten(tx: Tx, item: ItemRow): boolean {
  const expected = tx.list("orders", { where: `"status" IN ('ordered', 'shipped')` }).some((order) => order.lines.some((part) => part.itemId === item.id));
  return !expected && tx.list("needs", { where: `"itemId" = ?`, params: [item.id], limit: 1 }).length === 0;
}

function newItem(tx: Tx, line: StockLine, hasAmount: boolean): ItemRow {
  // Whoever says no more than how many to buy has none yet.
  const level = line.want && !hasAmount && !line.location && !line.machine ? "out" : null;
  return tx.insert("items", {
    name: line.name!, kind: line.kind ?? (line.machine ? "machine" : "part"), category: null, quantity: null, unit: line.unit === undefined ? "pcs" : normalUnit(line.unit), level,
    confidence: "unverified", countedAt: null, location: null, lowAt: null, want: null, brand: null, model: null, specs: {}, tags: [], notes: null, url: null, supplier: null,
    unitCost: null, currency: null, photoIds: [], machine: null, archivedAt: null
  });
}

function applyDetails(tx: Tx, item: ItemRow, line: StockLine, hasAmount: boolean, givenUnit: string | undefined, notes: string[]): ItemRow {
  const kind = line.kind ?? (line.machine ? "machine" : undefined);
  if (line.machine && kind !== "machine") throw new BenchError("invalid", `${item.name} has machine details, so its kind must be machine.`);
  const photoId = line.photo === undefined ? undefined : line.photo === null ? null : fileOf(tx, line.photo).id;
  if (photoId) {
    const photo = tx.get("files", photoId)!;
    if (photo.kind !== "image") throw new BenchError("invalid", `${photo.name} is not a picture.`);
    if (photo.itemId === null && photo.projectId === null && photo.runId === null) tx.update("files", photoId, { itemId: item.id });
  }
  const level = line.level !== undefined && !hasAmount ? { level: line.level, ...(line.level === null ? {} : { quantity: null, confidence: "estimated" as const, countedAt: null }) } : {};
  return tx.update("items", item.id, {
    name: line.item ? line.name : undefined, kind, category: line.category, location: line.location,
    brand: line.brand, model: line.model, specs: line.specs && mergeSpecs(item.specs, line.specs), tags: line.tags, notes: line.notes, url: line.url, supplier: line.supplier,
    // A price somebody writes down without a currency is in the workshop's own.
    currency: line.currency ?? (line.unitCost == null ? line.currency : (item.currency ?? readSettings(tx.store).currency)),
    photoIds: photoId === undefined ? undefined : photoId === null ? [] : [photoId, ...item.photoIds.filter((id) => id !== photoId)],
    machine: line.machine || (kind === "machine" && !item.machine) ? machineInfo(tx, item, line) : undefined,
    archivedAt: line.archived ? (item.archivedAt ?? tx.at) : line.archived === false || comesBack(item, line) ? null : isLetGo(tx, item, line, hasAmount) ? tx.at : undefined,
    ...amountsPerUnit(item, line, hasAmount, givenUnit ?? item.unit, notes), ...level
  }, { ifRev: tx.isNew(item.id) ? undefined : line.ifRev });
}

/** Adds and changes details. Null takes one out. */
export function mergeSpecs(saved: Specs | undefined, changes: Record<string, string | number | null> | undefined): Specs {
  return Object.fromEntries(Object.entries({ ...saved, ...changes }).filter((entry): entry is [string, string | number] => entry[1] !== null));
}

/** The unit, and everything that is so much of it or for one of it. All of it was sent in the unit that came along. */
function amountsPerUnit(item: ItemRow, line: StockLine, hasAmount: boolean, givenUnit: string, notes: string[]): Partial<ItemRow> {
  const keepsUnit = givenUnit === item.unit || (hasAmount && convert(1, givenUnit, item.unit) !== null);
  const own = (amount: number): number => (keepsUnit ? (convert(amount, givenUnit, item.unit) ?? amount) : amount);
  const sent: Partial<ItemRow> = {};
  if (line.lowAt !== undefined) sent.lowAt = line.lowAt && own(line.lowAt);
  if (line.want !== undefined) sent.want = line.want ? own(line.want) : null;
  if (line.unitCost !== undefined) sent.unitCost = line.unitCost && tidy(line.unitCost / own(1));
  return keepsUnit ? sent : { ...changeUnit(item, givenUnit, hasAmount, sent, notes), ...sent };
}

/** A new unit keeps the same real amount, or needs a new count. */
function changeUnit(item: ItemRow, unit: string, hasAmount: boolean, sent: Partial<ItemRow>, notes: string[]): Partial<ItemRow> {
  const carry = (value: number | null): number | null => (value === null ? null : convert(value, item.unit, unit));
  if (item.quantity !== null && !hasAmount && carry(item.quantity) === null) throw new BenchError("invalid", `${item.name} is kept in ${item.unit}. Send a new count together with the unit ${unit}.`);
  const one = carry(1);
  const next = { unit, quantity: carry(item.quantity), lowAt: carry(item.lowAt), want: carry(item.want), unitCost: item.unitCost === null || one === null ? null : tidy(item.unitCost / one) };
  const lost = ([["low mark", "lowAt"], ["wanted amount", "want"], ["price", "unitCost"]] as const).filter(([, field]) => item[field] !== null && next[field] === null && sent[field] === undefined);
  if (lost.length) notes.push(`${item.name} is now kept in ${unit}. Its ${list(lost.map(([word]) => word))} ${lost.length === 1 ? "was" : "were"} for ${item.unit}, so set ${lost.length === 1 ? "it" : "them"} again.`);
  return next;
}

function machineInfo(tx: Tx, item: ItemRow, line: StockLine): MachineInfo {
  const current: MachineInfo = item.machine ?? { type: "other", volume: null, loaded: [], problem: null };
  const loaded = line.machine?.loaded?.map((slot): LoadedSlot => {
    const material = slot.item ? resolve(tx, "items", slot.item) : undefined;
    return { slot: slot.slot, itemId: material?.id ?? null, label: slot.label ?? material?.name ?? "Empty", color: slot.color?.toLowerCase() ?? colorOf(material) };
  });
  return {
    type: line.machine?.type ?? current.type,
    volume: line.machine?.volume === undefined ? current.volume : line.machine.volume,
    loaded: loaded ?? current.loaded,
    problem: line.machine?.problem === undefined ? current.problem : line.machine.problem || null
  };
}

function colorOf(item: ItemRow | undefined): string | null {
  const value = Object.entries(item?.specs ?? {}).find(([key, spec]) => /colou?r/iu.test(key) && /^#[0-9a-f]{6}/iu.test(String(spec)))?.[1];
  return value === undefined ? null : String(value).slice(0, 7).toLowerCase();
}

/** Used by deliveries: put this many on the shelf. */
export function receiveInto(tx: Tx, itemId: string, amount: number, about: { checked: boolean; orderId: string; orderLine: string; projectId: string | null; reason: string }): ItemRow {
  const { item } = changeStock(tx, itemId, { kind: "receive", amount, confidence: about.checked ? "counted" : "unverified", orderId: about.orderId, orderLine: about.orderLine, projectId: about.projectId, reason: about.reason });
  return item.want === null ? item : tx.update("items", item.id, { want: item.want > amount ? tidy(item.want - amount) : null });
}
