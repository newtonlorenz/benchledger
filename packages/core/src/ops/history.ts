/** Taking things back, clearing things away, and the workshop's own settings. */
import { BenchError } from "../contract/index.js";
import type { WorkshopSettings } from "../contract/index.js";
import { changeStock, reverseStock, settleStock, takenByRun } from "../rules/stock.js";
import { say } from "../rules/units.js";
import { SOME_SHOP } from "../rules/words.js";
import type { ActivityRow, Tx } from "../store/store.js";
import { asCode, tableOf } from "../store/tables.js";
import type { RunRow, TableName } from "../store/tables.js";
import type { Handler, OpContext } from "./context.js";
import { swapPhoto } from "./files.js";
import { resolve } from "./resolve.js";
import { activityView } from "../store/store.js";
import { Views, readSettings } from "./views.js";
import { brief, count, list } from "./words.js";

export const undo: Handler<"undo"> = (ctx, input) => {
  const code = input.activity ? asCode(input.activity) : null;
  if (input.activity && !code?.startsWith("A-")) throw new BenchError("invalid", "Give an activity code such as A-120, or leave it out to undo your latest change.");
  const id = code ?? ctx.store.listActivity({ actor: ctx.actor, limit: 100 }).find((entry) => entry.undoneAt === null && entry.undoes === null && entry.changes.length > 0)?.id;
  if (!id) throw new BenchError("not_found", "You have not changed anything that can be undone.");
  if (ctx.store.activity(id)?.op === "migrate") throw new BenchError("unsupported", "An import cannot be undone. Start again with an empty data folder instead.");
  const { undone, summary } = ctx.write((tx) => {
    const left = new Set<string>();
    const unsettled = (ctx.store.activity(id)?.changes ?? []).filter(({ table, id: itemId, ledger, fields }) => table === "items" && !ledger && (fields?.unit ?? fields?.quantity) && (fields.quantity?.[1] == null || tx.get("items", itemId)?.quantity !== fields.quantity[1]));
    const activity = tx.undo(id, (inner, eventId) => {
      const sentence = reverseStock(inner, eventId);
      if (sentence) left.add(sentence);
    });
    for (const change of unsettled) settleStock(tx, change.id);
    for (const { table, fields } of activity.changes) if (table === "settings") mayChangeWords(ctx, fields!.value![1] as WorkshopSettings, fields!.value![0] as WorkshopSettings);
    // Undoing an undo does the first change again.
    const first = activity.undoes ? ctx.store.activity(activity.undoes)! : activity;
    const what = brief(first.summary.replace(/^Done again: /u, ""), 120);
    const summary = [activity.undoes ? `Done again: ${what}` : `Undone: ${what}`, ...(activity.undoes ? [] : wentBack(activity)), ...left].join(". ");
    tx.say(summary, { projectId: activity.projectId, refs: activity.refs });
    return { undone: activity, summary };
  });
  return { undone: activityView(undone, new Views(ctx.store).projectName), summary };
};

/** "6 items went back to Dry box and 2 to Shelf B", for a change that had moved things. */
function wentBack(activity: ActivityRow): string[] {
  const places = new Map<string, number>();
  for (const { table, fields } of activity.changes) {
    const place = table === "items" ? fields?.location?.[0] : null;
    if (typeof place === "string") places.set(place, (places.get(place) ?? 0) + 1);
  }
  const [first, ...rest] = [...places].sort((a, b) => b[1] - a[1]);
  if (!first) return [];
  const elsewhere = rest.slice(4).reduce((sum, [, moved]) => sum + moved, 0);
  return [list([`${count(first[1], "item")} went back to ${first[0]}`, ...rest.slice(0, 4).map(([place, moved]) => `${moved} to ${place}`), ...(elsewhere ? [`${elsewhere} elsewhere`] : [])])];
}

const PROJECT_TABLES: readonly TableName[] = ["versions", "needs", "steps", "checks", "tasks", "runs", "notes", "files"];

export const remove: Handler<"remove"> = (ctx, input) => {
  const code = asCode(input.id);
  const table = code ? tableOf(code) : undefined;
  if (!code || !table) throw new BenchError("invalid", `Give the code of what to remove, such as I-12 or F-3, not "${input.id}".`);
  if (table === "stock_events") throw new BenchError("unsupported", "Stock history is kept. Save the right count instead.");
  const summary = ctx.write((tx) => {
    resolve(tx, table, code);
    const { projectId, words } = removeRow(tx, table, code);
    tx.say(words, { projectId, refs: [code] });
    return words;
  });
  return { removed: code, summary };
};

function removeRow(tx: Tx, table: TableName, id: string): { projectId: string | null; words: string } {
  switch (table) {
    case "projects": {
      const project = tx.get("projects", id)!;
      const used = tx.list("runs", { where: `"projectId" = ? AND "stockTaken" = 1`, params: [id] }).length > 0;
      for (const child of PROJECT_TABLES) for (const row of tx.list(child, { where: `"projectId" = ?`, params: [id] })) tx.remove(child, row.id);
      tx.remove("projects", id);
      return { projectId: id, words: `Removed the project ${project.name} and everything in it${used ? ". What its runs used stays out of stock" : ""}` };
    }
    case "versions": {
      const version = tx.get("versions", id)!;
      const others = tx.list("versions", { where: `"projectId" = ? AND id <> ?`, params: [version.projectId, id], orderBy: `"number"` });
      const project = tx.get("projects", version.projectId);
      if (others.length === 0) throw new BenchError("conflict", "A project keeps at least one version. Rename or edit this one instead.");
      if (project?.currentVersionId === id) tx.update("projects", project.id, { currentVersionId: others.at(-1)!.id }, { follows: true });
      for (const check of tx.list("checks", { where: `"versionId" = ?`, params: [id] })) tx.remove("checks", check.id);
      tx.remove("versions", id);
      return { projectId: version.projectId, words: `Removed ${version.label} of ${project?.name ?? "a project"}` };
    }
    case "files":
      return removeFile(tx, id);
    case "notes": {
      const note = tx.remove("notes", id);
      return { projectId: note.projectId, words: `Removed the ${note.type} "${brief(note.title, 70)}"` };
    }
    case "items":
      return { projectId: null, words: `Removed ${tx.remove("items", id).name} from stock` };
    case "orders": {
      const { supplier } = tx.remove("orders", id);
      return { projectId: null, words: supplier === SOME_SHOP ? "Removed what was bought in a shop from the orders" : `Removed the ${supplier} order` };
    }
    case "runs": {
      const run = tx.remove("runs", id);
      return { projectId: run.projectId, words: `Removed the run "${brief(run.title, 70)}"${putBack(tx, run)}` };
    }
    case "needs": {
      const need = tx.remove("needs", id);
      return { projectId: need.projectId, words: `Removed ${need.name} from the parts of ${tx.get("projects", need.projectId)?.name ?? "a project"}` };
    }
    case "checks": {
      const check = tx.remove("checks", id);
      return { projectId: check.projectId, words: `Removed the check "${brief(check.name, 70)}"` };
    }
    case "tasks":
    case "steps": {
      const row = tx.remove(table, id);
      return { projectId: row.projectId, words: `Removed the ${table === "tasks" ? "task" : "step"} "${brief(row.title, 70)}"` };
    }
    case "stock_events":
      throw new BenchError("unsupported", "Stock history is kept.");
  }
}

/** What a run took never left the shelf if there was no such run. */
function putBack(tx: Tx, run: RunRow): string {
  const back: string[] = [];
  const counted: string[] = [];
  for (const [itemId, { amount, open }] of takenByRun(tx, run.id)) {
    const item = tx.get("items", itemId, { includeDeleted: true })!;
    if (amount <= 0) continue;
    if (open <= 0) {
      counted.push(item.name);
      continue;
    }
    changeStock(tx, itemId, { kind: "return", amount: open, reason: "The run was removed", projectId: run.projectId, runId: run.id });
    back.push(`${say(open, item.unit)} of ${item.name}`);
  }
  const left = counted.length === 1 ? `. ${counted[0]} was counted after it, so its amount was left alone` : `. ${list(counted)} were counted after it, so their amounts were left alone`;
  return `${back.length ? ` and put back ${list(back)}` : ""}${counted.length ? left : ""}`;
}

/** Takes a file away. The edition before it, if any, becomes the current one again and is shown in its place. */
function removeFile(tx: Tx, id: string): { projectId: string | null; words: string } {
  const file = tx.get("files", id)!;
  const previous = tx.list("files", { where: `"replacedBy" = ?`, params: [id] })[0];
  if (previous) tx.update("files", previous.id, { replacedBy: file.replacedBy }, { follows: true });
  const instead = file.replacedBy ?? previous?.id ?? null;
  for (const project of tx.list("projects", { where: `"coverId" = ?`, params: [id] })) tx.update("projects", project.id, { coverId: instead }, { follows: true });
  for (const step of tx.list("steps", { where: `"fileId" = ?`, params: [id] })) tx.update("steps", step.id, { fileId: instead }, { follows: true });
  if (instead) swapPhoto(tx, file, instead);
  tx.remove("files", id);
  return { projectId: file.projectId, words: `Removed the file ${file.name}` };
}

export const get_settings: Handler<"get_settings"> = (ctx) => readSettings(ctx.store);

export const save_settings: Handler<"save_settings"> = (ctx, input) => {
  const before = readSettings(ctx.store);
  const next = { ...before, ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) };
  mayChangeWords(ctx, before, next);
  ctx.write((tx) => {
    tx.setSetting("workshop", before, next);
    tx.say(describeSettings(before, next));
  });
  return next;
};

/** Every assistant reads these words as the person's own, so no assistant may write them. */
function mayChangeWords(ctx: OpContext, before: WorkshopSettings, after: WorkshopSettings): void {
  if (ctx.actor.kind === "person" || before.about === after.about) return;
  throw new BenchError("forbidden", "Only the person can change what the workshop tells assistants, in Settings under About this workshop.");
}

function describeSettings(before: WorkshopSettings, after: WorkshopSettings): string {
  const said = [
    before.name === after.name ? "" : `Named the workshop ${after.name}`,
    before.about === after.about ? "" : after.about ? "Changed what assistants know about the workshop" : "Cleared what assistants know about the workshop",
    before.currency === after.currency ? "" : `Set the currency to ${after.currency}`,
    before.autoUseMaterial === after.autoUseMaterial ? "" : `Turned ${after.autoUseMaterial ? "on" : "off"} taking material out of stock after a run`
  ].filter(Boolean);
  return said.length === 1 ? said[0]! : "Changed the workshop settings";
}
