/** Everything in the workshop as one zip: readable without BenchLedger, and a backup that can be put back. */
import { createReadStream, existsSync } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import type { ZipInputFile } from "fflate";
import { BenchError } from "@benchledger/core";
import type { Bench } from "@benchledger/core";
import type { WorkshopSettings } from "@benchledger/core/contract";
import { DATABASE } from "../cli/backup.js";
import { copyWithoutSecrets, MAX_ZIP_BYTES, MAX_ZIP_ENTRIES, pathInZip, RECORDS_FILE, RECORD_TABLES } from "../cli/zip-backup.js";
import type { ServerConfig } from "../config.js";

export interface ExportRoutesOptions {
  bench: Bench;
  config: ServerConfig;
}

export function exportRoutes(app: FastifyInstance, { bench, config }: ExportRoutesOptions): void {
  app.get("/api/export", { config: { access: "person" }, exposeHeadRoute: false }, async (request, reply) => {
    // The day on the clock of whoever asks. This server may live in another time zone.
    const { day: theirs } = request.query as { day?: unknown };
    const day = typeof theirs === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(theirs) ? theirs : bench.store.now().slice(0, 10);
    const files = bench.store.list("files");
    checkSize(files.reduce((total, file) => total + file.size, 0), files.length);
    const settings = await bench.run("get_settings", {}, { actor: { kind: "person", name: "You" } });

    // Beside unfinished uploads, because a temporary folder of the system may be too small, and what a crash leaves there is cleared at a later start.
    const folder = await mkdtemp(join(bench.dir, "files", "incoming", "backup-"));
    const tidy = (): Promise<void> => rm(folder, { recursive: true, force: true }).catch(() => {});
    try {
      const database = join(folder, DATABASE);
      // The copy is made before anything else can run, so both tell the same story.
      const data = workshopData(bench, settings, config.version);
      await copyWithoutSecrets(join(bench.dir, DATABASE), database);
      const records = Buffer.from(JSON.stringify(data, null, 2));
      checkSize(records.length + (await stat(database)).size + data.files.reduce((total, file) => total + (file.path === null ? 0 : file.size), 0), data.files.length);

      const zip = Readable.from(zipOf(bench, records, database, data.files), { objectMode: false });
      // Also when the browser went away in the middle, or before the first byte.
      zip.once("close", () => void tidy());
      return reply
        .type("application/zip")
        .header("content-disposition", `attachment; filename="benchledger-${day}.zip"`)
        .send(zip);
    } catch (error) {
      await tidy();
      throw error;
    }
  });
}

function checkSize(bytes: number, files: number): void {
  if (bytes <= MAX_ZIP_BYTES && files <= MAX_ZIP_ENTRIES) return;
  throw new BenchError("too_large", "This workshop is too big for one zip file. On the computer it runs on, use: benchledger backup <folder>");
}

interface ZippedFile {
  sha256: string;
  size: number;
  /** Null when the contents went missing. The file is still listed. */
  path: string | null;
}

function workshopData({ store, files }: Bench, settings: WorkshopSettings, version: string): Record<string, unknown> & { files: ZippedFile[] } {
  return {
    format: "benchledger-export",
    formatVersion: 1,
    benchledger: version,
    exportedAt: store.now(),
    settings,
    ...Object.fromEntries(RECORD_TABLES.map((table) => [table, store.list(table)])),
    files: store.list("files").map((file) => ({ ...file, path: existsSync(files.path(file.sha256)) ? pathInZip(file) : null })),
    activity: store.listActivity({ limit: Number.MAX_SAFE_INTEGER, everything: true }).map(({ changes: _changes, ...entry }) => entry)
  };
}

/** Produces the zip piece by piece, reading each file only when the receiver is ready for more. */
async function* zipOf(bench: Bench, records: Uint8Array, database: string, files: readonly ZippedFile[]): AsyncGenerator<Uint8Array> {
  let ready: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    ready.push(chunk);
  });
  const take = (): Uint8Array[] => {
    const chunks = ready;
    ready = [];
    return chunks;
  };
  async function* add(entry: ZipInputFile & Pick<ZipPassThrough, "push">, bytes: AsyncIterable<Uint8Array> | Uint8Array[]): AsyncGenerator<Uint8Array> {
    zip.add(entry);
    for await (const chunk of bytes) {
      entry.push(chunk);
      yield* take();
    }
    entry.push(new Uint8Array(0), true);
    yield* take();
  }

  yield* add(new ZipDeflate(RECORDS_FILE, { level: 6 }), [records]);
  yield* add(new ZipDeflate(DATABASE, { level: 6 }), createReadStream(database));
  // Slices and pictures are compressed already, so files are stored as they are.
  for (const { path, sha256 } of files) if (path !== null) yield* add(new ZipPassThrough(path), bench.files.open(sha256));
  zip.end();
  yield* take();
}
