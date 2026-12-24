/** The one object a server, a command-line tool or a test needs. */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { BenchError, OPS, isOpName } from "./contract/index.js";
import type { Actor, BenchFile, OpDefinition, OpInput, OpName, OpOutput } from "./contract/index.js";
import { AnalysisQueue } from "./files/queue.js";
import { FileStore } from "./files/store.js";
import type { CallContext, Links, OpContext } from "./ops/context.js";
import { HANDLERS } from "./ops/index.js";
import { completeUpload, openTicket, registerFile, scheduleAnalysis, spotFor } from "./ops/files.js";
import type { FilePlace } from "./ops/files.js";
import type { StoredBytes } from "./files/types.js";
import { Store } from "./store/store.js";
import type { ChangeEvent } from "./store/store.js";

export interface BenchOptions {
  /** The data folder. Left out, everything lives in a temporary folder removed on close. */
  dir?: string;
  now?: () => Date;
  maxFileBytes?: number;
  maxTotalBytes?: number;
  /** False leaves files unread, for fast tests. */
  analyse?: boolean;
}

const NO_LINKS: Links = {
  page: (id) => `/go/${id}`,
  download: (id) => `/api/files/${id}/content`,
  upload: (id) => `/u/${id}`
};

const REQUEST_MEMORY_HOURS = 48;
const DAY_MS = 24 * 3_600_000;
/** Kept for a request whose change is saved but whose answer is not, or not yet. */
const NO_ANSWER = "";

/** What is kept for a repeated request: the result, and the activity to offer undo for. */
interface Reply {
  result: unknown;
  activity: string | null;
}

export class Bench {
  readonly store: Store;
  readonly files: FileStore;
  readonly analysis: AnalysisQueue;
  readonly dir: string;
  readonly #temporary: boolean;
  /** Keyed requests still being worked on, so an impatient double tap waits for the first. */
  readonly #inFlight = new Map<string, { fingerprint: string; reply: Promise<Reply> }>();
  /** Upload links that something is being sent to right now. */
  readonly #uploading = new Set<string>();
  #closed = false;

  private constructor(options: BenchOptions) {
    this.#temporary = options.dir === undefined;
    this.dir = options.dir ?? mkdtempSync(join(tmpdir(), "benchledger-"));
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    this.store = new Store(join(this.dir, "benchledger.db"), { lasting: !this.#temporary, ...(options.now ? { now: options.now } : {}) });
    this.files = new FileStore({
      dir: join(this.dir, "files"),
      ...(options.maxFileBytes === undefined ? {} : { maxFileBytes: options.maxFileBytes }),
      ...(options.maxTotalBytes === undefined ? {} : { maxTotalBytes: options.maxTotalBytes })
    });
    this.analysis = new AnalysisQueue(this.store, this.files, { enabled: options.analyse ?? true });
    // Every change of a file, also one that is undone: its name decides how it is read.
    this.store.onChange(({ activityId, tables, refs }) => {
      if (activityId === null || !tables.includes("files")) return;
      for (const id of refs) {
        const file = id.startsWith("F-") ? this.store.get("files", id) : undefined;
        if (file) this.analysis.add(file.sha256);
      }
    });
  }

  static async open(options: BenchOptions = {}): Promise<Bench> {
    const bench = new Bench(options);
    try {
      await bench.files.init();
      await bench.#removeUnusedFiles();
      scheduleAnalysis(bench.store, bench.analysis);
      return bench;
    } catch (error) {
      await bench.close();
      throw error;
    }
  }

  onChange(listener: (event: ChangeEvent) => void): () => void {
    return this.store.onChange(listener);
  }

  /** Validates the input and runs one operation. Every surface comes through here. */
  async run<N extends OpName>(op: N, input: OpInput<N>, call: CallContext): Promise<OpOutput<N>> {
    if (!isOpName(op)) throw new BenchError("not_found", `There is no operation called ${String(op)}.`);
    const definition = OPS[op] as OpDefinition;
    const parsed = definition.input.safeParse(input ?? {});
    if (!parsed.success) throw new BenchError("invalid", explain(parsed.error), z.flattenError(parsed.error));
    if (definition.effect !== "read" && call.requestId) return this.#once(op, parsed.data, call as CallContext & { requestId: string });
    return this.#handle(op, parsed.data, call);
  }

  /** Stores bytes sent directly by a browser or a script. */
  async addFile(source: AsyncIterable<Uint8Array> | Uint8Array, place: FilePlace & { name: string }, actor: Actor): Promise<BenchFile> {
    return this.#keep(source, place, (stored) => registerFile(this.#context("add_file", { actor }), stored, place));
  }

  /** What an upload link was issued for, or a refusal when it has expired or been used. */
  uploadTicket(ticketId: string): { name: string; maxBytes: number } {
    const ticket = openTicket(this.store, ticketId);
    return { name: ticket.place.name, maxBytes: this.files.maxFileBytes };
  }

  /** Accepts the bytes for a link issued by add_file. */
  async completeUpload(ticketId: string, source: AsyncIterable<Uint8Array>): Promise<BenchFile> {
    const { place, actor } = openTicket(this.store, ticketId);
    if (this.#uploading.has(ticketId)) throw new BenchError("conflict", "A file is being sent to this upload link right now. Wait for that to finish, or ask for a new link with add_file.");
    this.#uploading.add(ticketId);
    try {
      return await this.#keep(source, place, (stored) => completeUpload(this.#context("add_file", { actor }), ticketId, stored));
    } finally {
      this.#uploading.delete(ticketId);
    }
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.analysis.close();
    this.store.close();
    if (this.#temporary) rmSync(this.dir, { recursive: true, force: true });
  }

  /** Stores bytes and records them as a file. When that fails, nothing is left on the disk. */
  async #keep(source: AsyncIterable<Uint8Array> | Uint8Array, place: FilePlace, record: (stored: StoredBytes) => Promise<BenchFile>): Promise<BenchFile> {
    // Refuses a project or item that does not exist before anything is sent.
    spotFor(this.store, place);
    const stored = await this.files.put(source);
    try {
      return await record(stored);
    } catch (error) {
      if (!this.#isUsed(stored.sha256)) this.files.discard(stored.sha256);
      throw error;
    }
  }

  /** A removed file counts, because undo can bring it back at any time. */
  #isUsed(sha256: string): boolean {
    return this.store.db.get("SELECT 1 FROM files WHERE sha256 = ? LIMIT 1", [sha256]) !== undefined;
  }

  /**
   * Clears away what an upload left behind when the server was stopped halfway.
   * A new database, or one put back from a copy, does not know every file that
   * belongs to the workshop, so files from before or after its time are left alone.
   */
  async #removeUnusedFiles(): Promise<void> {
    const { first, last } = this.store.db.get<{ first: string | null; last: string | null }>("SELECT MIN(at) AS first, MAX(at) AS last FROM activity")!;
    if (first === null || last === null) return;
    const until = Math.min(Date.parse(last), Date.parse(this.store.now()) - DAY_MS);
    await this.files.removeUnused((sha256) => this.#isUsed(sha256), { from: new Date(first), until: new Date(until) });
  }

  /** `claim` is saved together with every change, or not at all. */
  #context(op: OpName, call: CallContext, claim?: () => void): OpContext {
    const { store, files } = this;
    const write: OpContext["write"] = (work) =>
      store.write(call.actor, op, (tx) => {
        const value = work(tx);
        if (tx.changed) claim?.();
        return value;
      }, call.recorded);
    return { actor: call.actor, store, files, op, links: call.links ?? NO_LINKS, write };
  }

  async #handle<N extends OpName>(op: N, input: unknown, call: CallContext, claim?: () => void): Promise<OpOutput<N>> {
    return (HANDLERS[op] as (context: OpContext, input: unknown) => Promise<OpOutput<N>>)(this.#context(op, call, claim), input);
  }

  async #once<N extends OpName>(op: N, input: unknown, call: CallContext & { requestId: string }): Promise<OpOutput<N>> {
    const { db } = this.store;
    const key = `${call.actor.kind}:${call.actor.name}:${call.requestId}`;
    const fingerprint = createHash("sha256").update(`${op}\n${JSON.stringify(input)}`).digest("hex");
    const reused = (): BenchError => new BenchError("conflict", "That request key was already used for a different change. Use a new one.");
    const answer = ({ result, activity }: Reply): OpOutput<N> => {
      if (activity) call.recorded?.(activity);
      return result as OpOutput<N>;
    };
    const running = this.#inFlight.get(key);
    if (running) {
      if (running.fingerprint !== fingerprint) throw reused();
      return answer(await running.reply);
    }
    const earlier = db.get<{ fingerprint: string; response: string }>("SELECT fingerprint, response FROM requests WHERE key = ?", [key]);
    if (earlier) {
      if (earlier.fingerprint !== fingerprint) throw reused();
      if (earlier.response === NO_ANSWER) throw new BenchError("conflict", "This was already saved, but its answer was lost. Look at what is there now instead of sending it again.");
      return answer(JSON.parse(earlier.response) as Reply);
    }
    const keep = (response: string): void =>
      void db.run("INSERT INTO requests (key, fingerprint, response, at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET response = excluded.response", [key, fingerprint, response, this.store.now()]);
    let activity: string | null = null;
    // The key is saved with the change, so that a repeat cannot do it twice even when the server stops before it has answered.
    const reply = this.#handle(op, input, { ...call, recorded: (id) => void (activity = id) }, () => keep(NO_ANSWER)).then((result): Reply => ({ result, activity }));
    this.#inFlight.set(key, { fingerprint, reply });
    try {
      const value = await reply;
      try {
        keep(JSON.stringify(value));
        db.run("DELETE FROM requests WHERE at < ?", [new Date(Date.parse(this.store.now()) - REQUEST_MEMORY_HOURS * 3_600_000).toISOString()]);
      } catch {
        // The change itself is saved, so a full disk at this point must not say that it is not.
      }
      return answer(value);
    } finally {
      this.#inFlight.delete(key);
    }
  }
}

/** Turns validation problems into one sentence an assistant can act on. */
function explain(error: z.ZodError): string {
  const problems = error.issues.slice(0, 5).map((issue) => {
    const path = issue.path.map(String).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  const more = error.issues.length > 5 ? ` (and ${error.issues.length - 5} more)` : "";
  return `Check the input. ${problems.join("; ")}${more}`;
}
