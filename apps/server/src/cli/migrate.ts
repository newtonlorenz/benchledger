/** Brings over a workshop from BenchLedger 0.x. The old folder is only read. */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { Bench } from "@benchledger/core";
import type { MigrationReport } from "@benchledger/core/legacy";
import type { ServerConfig } from "../config.js";
import { CliError } from "./io.js";
import type { Io } from "./io.js";

export async function migrate(config: ServerConfig, options: { source: string; dryRun: boolean }, io: Io): Promise<void> {
  const source = resolve(options.source);
  if (!existsSync(source)) throw new CliError(`There is no folder ${source}.`);
  if (source === config.dataDir) throw new CliError("The old and the new data folder are the same. Choose a new one with --data <folder>.");
  if (existsSync(join(source, "benchledger.db"))) throw new CliError(`${source} is already in the new format. Start it with: benchledger --data ${source}`);

  const { migrateLegacy } = await import("@benchledger/core/legacy");
  // A trial run leaves nothing behind: it gets a temporary workshop unless there is one already.
  const temporary = options.dryRun && !existsSync(join(config.dataDir, "benchledger.db"));
  const bench = await Bench.open({ ...(temporary ? {} : { dir: config.dataDir }), analyse: false, maxFileBytes: config.maxUploadBytes, maxTotalBytes: config.maxStorageBytes });
  try {
    io.out(describe(await migrateLegacy({ source, bench, dryRun: options.dryRun, onProgress: (message) => io.note(message) })));
  } finally {
    await bench.close();
  }
  io.out(options.dryRun ? "\nNothing was changed. Run it again without --dry-run to bring this over." : `\nDone. The old folder was not changed. Start the new one with:\n\n  benchledger --data ${config.dataDir}`);
}

export function describe(report: MigrationReport): string {
  const counts = Object.entries(report.counts).filter(([, { found }]) => found > 0);
  const width = Math.max(0, ...counts.map(([what]) => what.length));
  const list = (title: string, lines: string[]): string[] => (lines.length === 0 ? [] : ["", title, ...lines.map((line) => `  - ${line}`)]);
  return [
    report.dryRun ? "This would come over:" : "This came over:",
    ...counts.map(([what, { found, imported }]) => `  ${what.padEnd(width)}  ${imported} of ${found}`),
    ...(counts.length === 0 ? ["  nothing, the old workshop is empty"] : []),
    ...list("Worth checking by hand:", report.warnings),
    ...list("Left behind on purpose:", report.skipped)
  ].join("\n");
}
