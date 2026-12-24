/**
 * Brings a BenchLedger 0.x installation across.
 *
 * The old folder is only read. Files are checked and copied first; then
 * everything else is written in one database transaction, so a run that fails
 * leaves the new workshop as empty as it was.
 */
import { realpath } from "node:fs/promises";
import { sep } from "node:path";
import type { Bench } from "../bench.js";
import { BenchError } from "../contract/index.js";
import { Store } from "../store/store.js";
import type { TableName } from "../store/tables.js";
import { Codes, Tally } from "./carry.js";
import type { Ready } from "./carry.js";
import { convertPhotos, convertUploads } from "./files.js";
import { convertOrders, convertSavedProduct } from "./items.js";
import { keepFiles } from "./keep.js";
import type { KeptFiles } from "./keep.js";
import { MIGRATION } from "./making.js";
import { Projects } from "./projects.js";
import { readWorkshop } from "./read.js";
import type { OldWorkshop } from "./read.js";
import { countUp, explainLeftOut } from "./report.js";
import type { Written } from "./report.js";
import { damagedDatabase, openSource } from "./source.js";
import type { OldDb } from "./source.js";
import { convertStock } from "./stock.js";
import { count } from "./wording.js";

export interface MigrationOptions {
  /** The old data folder or one of its backups. */
  source: string;
  /** The new, still empty workshop. */
  bench: Bench;
  /** Reads and checks everything, and changes nothing. */
  dryRun?: boolean;
  onProgress?: (message: string) => void;
}

export interface MigrationReport {
  source: string;
  counts: Record<string, { found: number; imported: number }>;
  /** Things worth checking by hand. */
  warnings: string[];
  /** Things left behind on purpose, and why. */
  skipped: string[];
  dryRun: boolean;
}

export async function migrateLegacy({ source, bench, dryRun = false, onProgress = () => undefined }: MigrationOptions): Promise<MigrationReport> {
  const opened = await openSource(source);
  try {
    await refuseSameFolder(opened.dir, bench.dir);
    const tally = new Tally();
    if (!isEmpty(bench.store)) {
      if (!dryRun) throw notEmpty();
      tally.warn("This workshop already has things in it, so the real run would stop here. Choose an empty data folder for it.");
    }
    if (opened.unclean) tally.warn("The old BenchLedger was still running or did not stop cleanly. Anything saved since this started is missing, so stop it first if you have not.");

    onProgress("Reading the old workshop");
    const now = bench.store.now();
    const old = readAll(opened.db, now);
    const files = await keepFiles(opened, old, dryRun ? null : bench.files, now, tally, onProgress);

    onProgress(dryRun ? "Trying it out without saving" : "Saving it in the new workshop");
    const written = dryRun ? tryOut(old, files, now, tally) : bringIn(bench.store, old, files, now, tally);

    const counts = countUp(old, files, written);
    explainLeftOut(old, files, written, tally);
    return { source: opened.dir, counts, warnings: tally.warnings, skipped: tally.skipped, dryRun };
  } finally {
    await opened.close();
  }
}

function readAll(db: OldDb, now: string): OldWorkshop {
  try {
    return readWorkshop(db, now);
  } catch (error) {
    throw damagedDatabase(error);
  }
}

function isEmpty(store: Store): boolean {
  // Things somebody removed can still be brought back, so they count.
  return store.list("items", { includeDeleted: true, limit: 1 }).length === 0 && store.list("projects", { includeDeleted: true, limit: 1 }).length === 0;
}

function notEmpty(): BenchError {
  return new BenchError("conflict", "This workshop already has items or projects in it, and bringing the old one in on top would mix them up. Choose an empty data folder and run this again.");
}

async function refuseSameFolder(old: string, fresh: string): Promise<void> {
  const [from, to] = await Promise.all([realpath(old), realpath(fresh)]);
  if (to === from || to.startsWith(from + sep)) {
    throw new BenchError("invalid", "The new data folder is inside the old one. Choose a separate folder, so the old one stays exactly as it is.");
  }
}

/** The same work against a workshop that only exists in memory, so a trial finds the same problems. */
function tryOut(old: OldWorkshop, files: KeptFiles, now: string, tally: Tally): Written {
  const store = new Store(":memory:");
  try {
    return bringIn(store, old, files, now, tally);
  } finally {
    store.close();
  }
}

function bringIn(store: Store, old: OldWorkshop, files: KeptFiles, now: string, tally: Tally): Written {
  try {
    return store.db.transaction(() => {
      if (!isEmpty(store)) throw notEmpty();
      const codes = new Codes(store);
      const written = convert(old, files, codes, tally, now);
      save(store, written, codes);
      if (codes.misleading.length > 0) {
        tally.warn(`Some old IDs look just like the new codes, so typing one finds something else now: ${codes.misleading.join(", ")}.`);
      }
      return written;
    });
  } catch (error) {
    if (error instanceof BenchError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new BenchError("invalid", `Bringing the old workshop over failed part-way, so nothing was added. The old folder is unchanged. Try again, or report this: ${reason}`);
  }
}

function convert(old: OldWorkshop, files: KeptFiles, codes: Codes, tally: Tally, now: string): Written {
  for (const item of old.items) {
    const id = codes.assign("item", item.id, "items");
    for (const offer of item.offers) codes.alias(offer.id, id);
    for (const image of item.images) if (files.photos.has(image.id)) codes.assign("image", image.id, "files");
  }
  const projects = new Projects(old, codes, tally, now);
  const stock = convertStock(old, codes, tally);
  const photos = old.items.flatMap((item) => convertPhotos(item, files.photos, codes));
  const uploads = convertUploads(files.uploads, old, codes);
  const converted = projects.convert(uploads);

  const needOf = (itemId: string): string | null => {
    const waiting = converted.needs.filter((need) => need.itemId === codes.find("item", itemId));
    return waiting.length === 1 ? waiting[0]!.id : null;
  };
  const notes = [...converted.notes, ...old.looseProducts.map((product) => convertSavedProduct(product, codes))];
  return { ...stock, ...converted, notes, files: [...photos, ...uploads], orders: convertOrders(stock.onOrder, needOf, codes) };
}

function save(store: Store, written: Written, codes: Codes): void {
  const { items, events, orders, files, projects, versions, needs, tasks, runs, steps, notes } = written;
  area(store, [count(items.length, "stock item")], { items, stock_events: events });
  area(store, [count(projects.length, "project")], { projects, versions, needs, tasks, steps });
  area(store, [count(files.length, "file")], { files });
  area(store, [runs.length > 0 && count(runs.length, "planned print"), notes.length > 0 && count(notes.length, "note")], { runs, notes });
  area(store, [count(orders.length, "open order")], { orders });
  store.write(MIGRATION, "migrate", (tx) => {
    for (const [oldId, id] of codes.aliases) tx.addAlias(oldId, id);
  });
  // Undoing a whole workshop would also take back stock used since. The untouched old folder is the way back.
  store.db.run("UPDATE activity SET changes = '[]' WHERE op = 'migrate'");
  keepCurrency(store, written);
}

/** One transaction and one entry in the activity feed. */
function area(store: Store, what: (string | false)[], tables: { [K in TableName]?: Ready<K>[] }): void {
  store.write(MIGRATION, "migrate", (tx) => {
    for (const [table, rows] of Object.entries(tables) as [TableName, Ready<TableName>[]][]) for (const row of rows) tx.insert(table, row);
    tx.say(`Brought ${what.filter(Boolean).join(" and ")} over from the old BenchLedger`);
  });
}

/** A workshop that only ever saw prices in one currency goes on using it. */
function keepCurrency(store: Store, { items, needs, orders }: Written): void {
  const used = new Set([...items, ...needs.flatMap((need) => need.offers), ...orders].map((priced) => priced.currency).filter((currency) => currency !== null));
  const settings = store.getSetting<{ currency?: string }>("workshop") ?? {};
  if (used.size === 1 && settings.currency === undefined) store.setSetting("workshop", { ...settings, currency: [...used][0] });
}
