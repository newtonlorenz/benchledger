/**
 * Reads files where they can do no harm: in a process of its own, with limited
 * memory and time. Models from the internet can be broken or hostile, and when
 * one uses up all the memory, only that process ends.
 */
import { fork } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { totalmem } from "node:os";
import { fileURLToPath } from "node:url";
import type { AnalysisInput, AnalysisResult } from "./types.js";

export interface Isolation {
  /** The compiled worker script. */
  script: URL;
  timeoutMs: number;
  /** All the memory the process may use, not only what JavaScript sees. */
  memoryMb: number;
  /** How long a process with nothing to do is kept for the next file. */
  idleMs: number;
}

const MEMORY_MB = 700;
/** The rest is for the server and everything else on the computer. */
const SHARE_OF_MEMORY = 0.7;
/** Memory that libraries hold on to adds up, so a process is replaced now and then. */
const FILES_PER_PROCESS = 20;

/** The settings for a built BenchLedger, or null when running from TypeScript, where there is no worker script, or in the web tests, where nothing has a file address. */
export function isolationHere(): Isolation | null {
  const script = new URL("./worker.js", import.meta.url);
  return script.protocol === "file:" && existsSync(fileURLToPath(script)) ? { script, timeoutMs: 60_000, memoryMb: memoryLimit(), idleMs: 10_000 } : null;
}

/** Less than usual when the computer, or the container this runs in, is small. */
export function memoryLimit(available = Math.min(totalmem(), process.constrainedMemory() || Infinity)): number {
  return Math.min(MEMORY_MB, Math.floor((available / 1024 ** 2) * SHARE_OF_MEMORY));
}

const failed = (error: string): AnalysisResult => ({ status: "failed", meta: { error } });

/** Reads one file at a time. The process starts with the first file and ends when there is nothing more to read. */
export class Reader {
  readonly #isolation: Isolation;
  #process: ChildProcess | null = null;
  /** Hands over what the process found, or null when it ended without a word. */
  #answer: (result: AnalysisResult | null) => void = () => undefined;
  #filesRead = 0;
  #idle: NodeJS.Timeout | undefined;
  #stopped = false;

  constructor(isolation: Isolation) {
    this.#isolation = isolation;
  }

  /** Always settles with a result, whatever happens to the process. Null means it was stopped. */
  async read(input: AnalysisInput): Promise<AnalysisResult | null> {
    clearTimeout(this.#idle);
    const isNew = this.#process === null;
    let result = await this.#ask(input);
    // Memory left over from earlier files counts too. Only a new process can tell whether this file is too much.
    if (!result && !isNew) result = await this.#ask(input);
    if (this.#stopped) return null;
    if (this.#filesRead >= FILES_PER_PROCESS) await this.#end();
    else this.#idle = setTimeout(() => void this.#end(), this.#isolation.idleMs);
    return result ?? failed("This file is too complex or too damaged to preview. The file is stored and can be downloaded.");
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    clearTimeout(this.#idle);
    await this.#end();
  }

  async #ask(input: AnalysisInput): Promise<AnalysisResult | null> {
    if (this.#stopped) return null;
    const reader = (this.#process ??= this.#start());
    const { promise, resolve } = Promise.withResolvers<AnalysisResult | null>();
    this.#answer = resolve;
    this.#filesRead += 1;
    let isLate = false;
    const timer = setTimeout(() => {
      isLate = true;
      reader.kill("SIGKILL");
    }, this.#isolation.timeoutMs);
    reader.send(input);
    const result = await promise;
    clearTimeout(timer);
    return result ?? (isLate ? failed("Reading this file took too long, so there is no preview. The file is stored and can be downloaded.") : null);
  }

  #start(): ChildProcess {
    const { script, memoryMb } = this.#isolation;
    // No environment and none of the server's flags: a file being read has no business with either. Its libraries print
    // names and paths from the files they read, and those do not belong in the server log.
    const reader = fork(script, [String(memoryMb)], { env: {}, execArgv: ["--expose-gc"], serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"] });
    const ended = (): void => {
      if (this.#process !== reader) return;
      this.#process = null;
      this.#answer(null);
    };
    reader.on("message", (result: AnalysisResult) => this.#answer(result));
    reader.on("exit", ended);
    // It could not be started, or not be reached any more.
    reader.on("error", () => {
      reader.kill("SIGKILL");
      ended();
    });
    this.#filesRead = 0;
    return reader;
  }

  /** Waits until the process is really gone, so the next one never comes on top of it. */
  async #end(): Promise<void> {
    const reader = this.#process;
    if (!reader) return;
    const gone = new Promise((resolve) => reader.once("exit", resolve));
    reader.kill("SIGKILL");
    await gone;
  }
}
