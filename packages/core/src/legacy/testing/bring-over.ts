/** Migrates a synthetic installation into a throwaway workshop. */
import type { Rows, TableName } from "../../store/tables.js";
import { workshop } from "../../testing/bench.js";
import type { Workshop } from "../../testing/bench.js";
import { migrateLegacy } from "../index.js";
import type { MigrationReport } from "../index.js";
import type { Install } from "./install.js";

export interface Migrated extends Workshop {
  source: string;
  report: MigrationReport;
  /** The new row for an old ID. */
  now<K extends TableName>(table: K, oldId: string): Rows[K];
}

export async function bringOver(old: Install, options: { running?: boolean } = {}): Promise<Migrated> {
  const source = old.finish(options);
  const place = await workshop();
  const report = await migrateLegacy({ source, bench: place.bench });
  const now = <K extends TableName>(table: K, oldId: string): Rows[K] => {
    const row = place.bench.store.get(table, place.bench.store.aliasOf(oldId));
    if (!row) throw new Error(`Nothing in ${table} came from ${oldId}`);
    return row;
  };
  return { ...place, source, report, now };
}
