/** Turns what people and assistants actually type, a code or a name, into a row. */
import { BenchError } from "../contract/index.js";
import { NEWEST_FIRST } from "../store/store.js";
import type { Store, Tx } from "../store/store.js";
import { asCode, tableOf } from "../store/tables.js";
import type { ItemRow, NeedRow, Rows, TableName, VersionRow } from "../store/tables.js";
import { closest as nearest, sameThing } from "../rules/match.js";
import { holding, sameNameKey } from "../rules/words.js";

const NOUNS: Record<TableName, string> = {
  items: "stock item", stock_events: "stock event", projects: "project", versions: "version", needs: "part line", steps: "step",
  checks: "check", tasks: "task", runs: "run", notes: "note", orders: "order", files: "file"
};
const TITLES: Partial<Record<TableName, string>> = {
  items: "name", projects: "name", versions: "label", needs: "name", steps: "title", checks: "name", tasks: "title", runs: "title",
  notes: "title", files: "name"
};
const SEARCH_TYPES: Partial<Record<TableName, string>> = { items: "item", projects: "project", runs: "run", notes: "note", files: "file", tasks: "task", needs: "need" };

const storeOf = (reader: Store | Tx): Store => ("store" in reader ? reader.store : reader);
const titleOf = (table: TableName, row: Rows[TableName]): string => {
  if (table === "orders") return `${(row as Rows["orders"]).supplier} ${(row as Rows["orders"]).number ?? ""}`.trim();
  return String((row as unknown as Record<string, unknown>)[TITLES[table] ?? "id"] ?? row.id);
};

export interface Within {
  /** Only rows of this project, for lines, checks, steps and versions. */
  projectId?: string;
  /** Take only a code or the whole name, because the row is about to change. Always so inside a write. */
  whole?: boolean;
}

/** Finds exactly one row or explains why not. Looking something up also takes part of a name; changing it does not. */
export function resolve<K extends TableName>(reader: Store | Tx, table: K, ref: string, within: Within = {}): Rows[K] {
  const found = find(reader, table, ref, within);
  if (found) return found;
  // Somebody who sends a code means that very thing. Things that happen to share a digit are no help.
  const near = asCode(ref) ? [] : closest(storeOf(reader), table, ref);
  const hint = near.length ? ` Did you mean ${near.map((hit) => `${hit.title} (${hit.id})`).join(", ")}?` : "";
  throw new BenchError("not_found", `There is no ${NOUNS[table]} called "${ref}".${hint}`, near.length ? { candidates: near } : undefined);
}

/** What has all the words, or else some of them. */
function closest(store: Store, table: TableName, ref: string): { id: string; title: string }[] {
  const type = SEARCH_TYPES[table];
  if (!type) return [];
  const search = (mode: "all" | "any") => store.search(ref, { types: [type], limit: 5, mode }).map(({ id, title }) => ({ id, title }));
  const all = search("all");
  return all.length ? all : search("any");
}

/** Like resolve, but gives undefined when nothing matches. Still refuses an ambiguous name. */
export function find<K extends TableName>(reader: Store | Tx, table: K, ref: string, within: Within = {}): Rows[K] | undefined {
  const store = storeOf(reader);
  const typed = asCode(ref);
  const code = typed ?? store.aliasOf(ref);
  const owner = code ? tableOf(code) : undefined;
  const coded = code && owner === table ? store.get(table, code) : undefined;
  // Only a hyphenated code is certainly a code: a project may well be called "C3".
  const hyphenated = /^\s*[a-z]\s*-/iu.test(ref);
  if (coded && (hyphenated || !typed)) return coded;
  if (code && owner && owner !== table && hyphenated && store.get(owner, code)) {
    throw new BenchError("invalid", `${code} is a ${NOUNS[owner]}, not a ${NOUNS[table]}.`);
  }
  const rows = candidates(reader, table, within);
  const key = sameNameKey(ref);
  const called = (row: Rows[K]): string => (table === "items" ? nameKey(row as ItemRow) : sameNameKey(titleOf(table, row)));
  const exact = rows.filter((row) => called(row) === key || (table === "projects" && (row as Rows["projects"]).slug === ref.trim().toLowerCase()));
  if (coded && exact.length !== 1) return coded;
  if (exact.length > 0) return only(table, ref, exact);
  const type = SEARCH_TYPES[table];
  if (within.whole || "store" in reader || !type || !key || (code && owner === table)) return undefined;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const holds = holding(key);
  const partial = store.search(ref, { types: [type], limit: 12 }).flatMap((hit) => (holds(sameNameKey(hit.title)) ? (byId.get(hit.id) ?? []) : []));
  return partial.length > 0 ? only(table, ref, partial) : undefined;
}

function only<K extends TableName>(table: K, ref: string, rows: Rows[K][]): Rows[K] {
  if (rows.length === 1) return rows[0]!;
  const list = rows.slice(0, 8).map((row) => ({ id: row.id, title: titleOf(table, row) }));
  throw new BenchError("ambiguous", `"${ref}" matches ${rows.length} ${NOUNS[table]}s: ${list.map((row) => `${row.title} (${row.id})`).join(", ")}. Use the code.`, { candidates: list });
}

function candidates<K extends TableName>(reader: Store | Tx, table: K, within: Within): Rows[K][] {
  if (within.projectId && table !== "items" && table !== "projects" && table !== "orders" && table !== "stock_events") {
    return reader.list(table, { where: `"projectId" = ?`, params: [within.projectId] });
  }
  if (table === "files") return reader.list(table, { where: `"replacedBy" IS NULL` });
  if (table === "items") return allItems(reader) as Rows[K][];
  return reader.list(table);
}

/** In a write the items are read once, however many lines ask for them. */
const allItems = (reader: Store | Tx): ItemRow[] =>
  "store" in reader ? [...reader.rows("items").values()] : reader.list("items", { orderBy: `"archivedAt" IS NOT NULL, "name"` });

/** Works something out once for each row. A list of 200 lines compares every line with everything in stock. */
function once<T extends object, V>(work: (row: T) => V): (row: T) => V {
  const known = new WeakMap<T, V>();
  return (row) => {
    let value = known.get(row);
    if (value === undefined) known.set(row, (value = work(row)));
    return value;
  };
}

export const nameKey = once((row: { name: string }) => sameNameKey(row.name));
const fullKey = once((item: ItemRow) => [item.name, item.brand, item.model].map((part) => sameNameKey(part ?? "")).join(" "));

const namesAll = once((item: ItemRow) => holding(nameKey(item)));

/** Whether one of two names has every word of the other: "PVA wood glue" and "Wood glue". One word alone says too little. */
export function alike(one: ItemRow, other: ItemRow): boolean {
  const holds = (longer: ItemRow, shorter: ItemRow): boolean => nameKey(shorter).includes(" ") && namesAll(shorter)(nameKey(longer));
  return holds(one, other) || holds(other, one);
}

/** Every item with this very name, archived ones included. */
export function itemsNamed(reader: Store | Tx, name: string): ItemRow[] {
  const key = sameNameKey(name);
  return allItems(reader).filter((item) => nameKey(item) === key);
}

/** "v3", "V-12", "current" or a label, within one project. */
export function resolveVersion(reader: Store | Tx, projectId: string, ref: string): VersionRow {
  const store = storeOf(reader);
  const project = store.get("projects", projectId);
  if (/^(current|latest)$/iu.test(ref.trim())) {
    const current = store.get("versions", project?.currentVersionId);
    if (current) return current;
  }
  // "v3" is a label people use, never the code V-3.
  const versions = store.list("versions", { where: `"projectId" = ?`, params: [projectId], orderBy: `"number"` });
  const labelled = versions.find((version) => sameNameKey(version.label) === sameNameKey(ref));
  if (labelled) return labelled;
  const number = /^v?\s*(\d+)$/iu.exec(ref.trim());
  const numbered = number && !ref.includes("-") ? versions.find((version) => version.number === Number(number[1])) : undefined;
  if (numbered) return numbered;
  const row = ref.includes("-") ? find(store, "versions", ref) : undefined;
  if (row && row.projectId === projectId) return row;
  throw new BenchError("not_found", `${project?.name ?? "This project"} has no version "${ref}". It has ${versions.map((version) => version.label).join(", ") || "none yet"}.`);
}

/**
 * The stock item a name most likely means, or nothing when it is not clear.
 * `sure` is the same name in other words, which may be linked. The rest is only good for a question.
 */
export const guessItem = (reader: Store | Tx, name: string): { item: ItemRow; sure: boolean } | undefined => guessAmong(name, allItems(reader));

export function guessAmong(name: string, items: readonly ItemRow[]): { item: ItemRow; sure: boolean } | undefined {
  const key = sameNameKey(name);
  const usable = items.filter((item) => item.archivedAt === null && item.kind !== "machine");
  const exact = usable.filter((item) => nameKey(item) === key);
  if (exact.length > 0) return exact.length === 1 ? { item: exact[0]!, sure: true } : undefined;
  const near = nearest(name, usable);
  if (near) return { item: near.thing, sure: near.same };
  if (!key.includes(" ")) return undefined;
  // "Bosch BME280" is the sensor of that brand and model, whatever it is called here.
  const holds = holding(key);
  const close = usable.filter((item) => holds(fullKey(item)));
  return close.length === 1 ? { item: close[0]!, sure: false } : undefined;
}

/** Whether a name is this very part, or what it is linked to, and not only something that may be. */
export const isThatPart = (tx: Tx, name: string, need: NeedRow): boolean =>
  [need, tx.get("items", need.itemId)].some((known) => known !== undefined && (nameKey(known) === sameNameKey(name) || sameThing(known.name, name)));

/** Follows the usual meaning of an optional reference: undefined leaves it alone, null clears it. */
export function linkTo<K extends TableName>(reader: Store | Tx, table: K, ref: string | null | undefined, within: Within = {}): string | null | undefined {
  return ref === undefined || ref === null ? ref : resolve(reader, table, ref, within).id;
}

const isCurrent = (reader: Store | Tx, { projectId, versionId }: Rows["files"]): boolean =>
  versionId !== null && storeOf(reader).get("projects", projectId)?.currentVersionId === versionId;

/** A file by code, or by name with this project's own files first, and the current version's before an older one's. */
export function fileOf(reader: Store | Tx, ref: string, projectId?: string | null): Rows["files"] {
  const here = projectId && !asCode(ref) ? storeOf(reader).list("files", { where: `"projectId" = ? AND "replacedBy" IS NULL`, params: [projectId], orderBy: NEWEST_FIRST }) : [];
  const called = (file: Rows["files"]): boolean => file.name.toLowerCase() === ref.trim().toLowerCase();
  const mine = here.filter(called);
  if (mine.length) return mine.find((file) => isCurrent(reader, file)) ?? mine[0]!;
  // v1 and v2 may both have a clamp.stl. Without more to go by, the one that counts now is meant.
  const same = asCode(ref) ? [] : candidates(reader, "files", {}).filter(called).filter((file) => isCurrent(reader, file));
  return same.length === 1 ? same[0]! : resolve(reader, "files", ref);
}
