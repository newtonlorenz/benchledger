/** Reads new files in the background, one at a time, and records what they contain. */
import type { FileKind } from "../contract/index.js";
import type { Store } from "../store/store.js";
import type { FileRow } from "../store/tables.js";
import { analyseFile } from "./analyse.js";
import { detectFile, extensionOf } from "./detect.js";
import { Reader, isolationHere } from "./isolate.js";
import type { FileStore } from "./store.js";
import { ANALYSER_VERSION } from "./types.js";
import type { AnalysisInput, AnalysisResult } from "./types.js";

export interface QueueOptions {
  /** False leaves every file unread. */
  enabled: boolean;
}

/** A file is read in a process of its own, but if the whole computer runs out of memory the server can still go down with it. */
const MOST_STARTS = 3;
const UNFINISHED = "files.unfinished";
/** Kinds with more to show than words. */
const SHOWN: ReadonlySet<FileKind> = new Set(["image", "model", "slice", "board", "gcode"]);

export class AnalysisQueue {
  readonly #store: Store;
  readonly #files: FileStore;
  readonly #enabled: boolean;
  /** Null when running from TypeScript: files are then read right here. */
  readonly #reader: Reader | null;
  /** A set keeps the order files arrived in and drops repeats. */
  readonly #waiting = new Set<string>();
  #reading: string | null = null;
  #working: Promise<void> | null = null;
  #closed = false;

  constructor(store: Store, files: FileStore, { enabled }: QueueOptions) {
    this.#store = store;
    this.#files = files;
    this.#enabled = enabled;
    const isolation = isolationHere();
    this.#reader = isolation && new Reader(isolation);
  }

  /** Queues a file unless it has already been read by this version under this kind of name. Marks it as pending straight away. */
  add(sha256: string): void {
    if (!this.#enabled || this.#closed || this.isReading(sha256)) return;
    try {
      const { db } = this.#store;
      const known = db.get<{ status: string; analyser: number; readAs: string | null }>("SELECT status, analyser, readAs FROM file_analysis WHERE sha256 = ?", [sha256]);
      if (known && known.status !== "pending" && known.analyser === ANALYSER_VERSION && known.readAs === this.#extensionFor(sha256)) return;
      // An older reading stays visible until the new one replaces it.
      db.run(
        `INSERT INTO file_analysis (sha256, status, meta, hasThumb, viewable, analyser, at) VALUES (?, 'pending', '{}', 0, 0, ?, ?)
         ON CONFLICT(sha256) DO UPDATE SET status = 'pending'`,
        [sha256, ANALYSER_VERSION, this.#store.now()]
      );
    } catch {
      // The store is closed or busy. The file is picked up again the next time BenchLedger starts.
      return;
    }
    this.#waiting.add(sha256);
    this.#working ??= this.#work();
  }

  /** Whether pictures of this file may still come. */
  isReading(sha256: string): boolean {
    return this.#waiting.has(sha256) || this.#reading === sha256;
  }

  /** Resolves once nothing is waiting or being read. */
  async idle(): Promise<void> {
    await this.#working;
  }

  /** Stops reading. Unfinished files stay pending and are read after the next start. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#waiting.clear();
    await this.#reader?.stop();
    await this.#working;
  }

  async #work(): Promise<void> {
    for (const sha256 of this.#waiting) {
      this.#waiting.delete(sha256);
      this.#reading = sha256;
      const wasRenamed = await this.#read(sha256).catch(() => false);
      this.#reading = null;
      if (wasRenamed) this.add(sha256);
    }
    this.#working = null;
  }

  /** Several rows can share the same bytes. One in use whose name promises something to show says best how to read them, then the newest. */
  #rowFor(sha256: string): FileRow | undefined {
    const inUse = this.#rowsOf(sha256, false);
    return inUse.find((file) => SHOWN.has(detectFile(file.name).kind)) ?? inUse[0] ?? this.#rowsOf(sha256, true)[0];
  }

  #extensionFor(sha256: string): string {
    return extensionOf(this.#rowFor(sha256)?.name ?? "");
  }

  /** True when the file got another kind of name in the meantime, so it has to be read again. */
  async #read(sha256: string): Promise<boolean> {
    const file = this.#rowFor(sha256);
    if (!file) return false;
    const readAs = extensionOf(file.name);
    const input: AnalysisInput = { path: this.#files.path(sha256), name: file.name, kind: file.kind, size: file.size, sha256 };
    const starts = (this.#unfinished()[sha256] ?? 0) + 1;
    this.#store.setSetting(UNFINISHED, { ...this.#unfinished(), [sha256]: starts });
    try {
      let result: AnalysisResult | null;
      if (starts > MOST_STARTS) result = failed("Reading this file stopped BenchLedger more than once, so it has no preview. The file is stored and can be downloaded.");
      else if (!(await this.#files.has(sha256))) result = failed("The contents of this file are missing from the data folder. Upload it again.");
      else result = await (this.#reader ? this.#reader.read(input) : analyseFile(input));
      if (result === null || this.#closed) return false;
      this.#record(sha256, readAs, await this.#keepPreviews(sha256, result));
      return this.#extensionFor(sha256) !== readAs;
    } finally {
      const { [sha256]: _done, ...others } = this.#unfinished();
      this.#store.setSetting(UNFINISHED, others);
    }
  }

  /** Files that were being read when the process last ended, with how often that has happened. */
  #unfinished(): Record<string, number> {
    return this.#store.getSetting<Record<string, number>>(UNFINISHED) ?? {};
  }

  async #keepPreviews(sha256: string, result: AnalysisResult): Promise<AnalysisResult> {
    try {
      if (result.thumb) await this.#files.writeDerived(sha256, "thumb.webp", result.thumb);
      if (result.view) await this.#files.writeDerived(sha256, "view.png", result.view);
      if (result.mesh) await this.#files.writeDerived(sha256, "mesh.bin", result.mesh);
      return result;
    } catch {
      const { status, meta } = result;
      return { status, meta: { ...meta, error: "The preview could not be saved. Check that the disk is not full." } };
    }
  }

  #record(sha256: string, readAs: string, result: AnalysisResult): void {
    this.#store.db.run("UPDATE file_analysis SET status = ?, meta = ?, hasThumb = ?, viewable = ?, analyser = ?, readAs = ?, at = ? WHERE sha256 = ?", [
      result.status, JSON.stringify(result.meta), result.thumb ? 1 : 0, result.mesh ? 1 : 0, ANALYSER_VERSION, readAs, this.#store.now(), sha256
    ]);
    this.#store.announce({
      activityId: null, op: "file_analysis", projectId: null, refs: this.#rowsOf(sha256, false).map((file) => file.id), tables: ["files"],
      actor: { kind: "system", name: "BenchLedger" }
    });
  }

  #rowsOf(sha256: string, includeDeleted: boolean): FileRow[] {
    return this.#store.list("files", { where: `"sha256" = ?`, params: [sha256], includeDeleted, orderBy: `"deletedAt" IS NOT NULL, CAST(substr(id, 3) AS INTEGER) DESC` });
  }
}

const failed = (error: string): AnalysisResult => ({ status: "failed", meta: { error } });
