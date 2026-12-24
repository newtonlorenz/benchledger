/** What points at what, so that nothing goes on pointing at a thing that was removed. */
import type { Store } from "./store.js";
import { TABLES, TABLE_NAMES, tableOf } from "./tables.js";
import type { BaseRow, Rows, TableName } from "./tables.js";

/**
 * The columns that name other rows, and the tables those are in.
 *
 * Stock history is not here, because it is never rewritten. Neither is the version of
 * a file, a run or a note: a file without one is taken for a file that fits every version.
 */
const POINTERS: { [K in TableName]?: { [C in keyof Rows[K]]?: readonly TableName[] } } = {
  items: { photoIds: ["files"], machine: ["items"] },
  projects: { coverId: ["files"] },
  versions: { partsSnapshot: ["items"] },
  needs: { itemId: ["items"], alternativeIds: ["items"] },
  steps: { fileId: ["files"], needIds: ["needs"] },
  tasks: { fileId: ["files"], answerFileId: ["files"], itemId: ["items"], runId: ["runs"], needId: ["needs"], checkId: ["checks"] },
  runs: { machineId: ["items"], fileId: ["files"], photoIds: ["files"], materials: ["items"] },
  notes: { itemId: ["items"], runId: ["runs"], supersededBy: ["notes"] },
  orders: { lines: ["items", "needs"] },
  files: { itemId: ["items"], runId: ["runs"], replacedBy: ["files"] }
};

type Fields = Record<string, unknown>;
const columnsOf = (table: TableName): [string, readonly TableName[]][] => Object.entries(POINTERS[table] ?? {});

export interface Loose {
  table: TableName;
  id: string;
  patch: Fields;
}

/** Every live row that points at one of these, and what is left of it without them. */
export function pointingAt(store: Store, gone: ReadonlySet<string>): Loose[] {
  const from = new Set([...gone].map((id) => tableOf(id)));
  const codes = JSON.stringify([...gone]);
  return TABLE_NAMES.flatMap((table) => {
    const columns = columnsOf(table).filter(([, targets]) => targets.some((target) => from.has(target)));
    if (columns.length === 0) return [];
    const types = TABLES[table].columns as Record<string, string>;
    const where = columns.map(([column]) => (types[column] === "json"
      ? `EXISTS (SELECT 1 FROM json_each(?) WHERE instr("${column}", '"' || value || '"') > 0)`
      : `"${column}" IN (SELECT value FROM json_each(?))`)).join(" OR ");
    return store.list(table, { where, params: columns.map(() => codes) }).flatMap((row) => loosen(table, row, gone) ?? []);
  });
}

/** What is left of a row without the things it points at that are gone. Nothing when they are all there. */
export function pointingNowhere(store: Store, table: TableName, row: BaseRow): Loose | undefined {
  const named = JSON.stringify(columnsOf(table).map(([column]) => (row as unknown as Fields)[column])).matchAll(/"([A-Z]-\d+)"/gu);
  const gone = new Set([...named].map((match) => match[1]!).filter((id) => {
    const owner = tableOf(id);
    return owner !== undefined && !store.get(owner, id);
  }));
  return gone.size ? loosen(table, row, gone) : undefined;
}

function loosen(table: TableName, row: BaseRow, gone: ReadonlySet<string>): Loose | undefined {
  const patch: Fields = {};
  for (const [column] of columnsOf(table)) {
    const before = (row as unknown as Fields)[column];
    const after = without(before, gone);
    if (JSON.stringify(before) !== JSON.stringify(after)) patch[column] = after;
  }
  // What was held of a thing that is gone is held no longer.
  if (table === "needs" && "itemId" in patch) patch.setAside = 0;
  return Object.keys(patch).length ? { table, id: row.id, patch } : undefined;
}

function without(value: unknown, gone: ReadonlySet<string>): unknown {
  if (typeof value === "string") return gone.has(value) ? null : value;
  if (Array.isArray(value)) return value.filter((entry) => typeof entry !== "string" || !gone.has(entry)).map((entry) => (typeof entry === "object" ? without(entry, gone) : entry));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, key.endsWith("Id") || typeof entry === "object" ? without(entry, gone) : entry]));
}

/** Where a row is found. If one of these is gone, nobody would ever see the row again. */
export function homesOf(table: TableName, row: BaseRow): Record<string, [TableName, string | null]> {
  const { projectId, versionId, currentVersionId } = row as BaseRow & { projectId?: string | null; versionId?: string | null; currentVersionId?: string | null };
  if (table === "projects") return { currentVersionId: ["versions", currentVersionId ?? null] };
  return { ...(projectId ? { projectId: ["projects", projectId] } : {}), ...(table === "checks" && versionId ? { versionId: ["versions", versionId] } : {}) };
}
