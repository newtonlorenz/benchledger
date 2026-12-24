/** What the reading process does: answers one file at a time, and ends when it needs too much memory or the server is gone. */
import { writeFileSync } from "node:fs";
import { Worker, isMainThread, workerData } from "node:worker_threads";
import type { AnalysisInput, AnalysisResult } from "./types.js";

const CHECK_EVERY_MS = 20;

interface Watch {
  memoryMb: number;
  /** The process that started this one. When it is gone, somebody else becomes the parent. */
  server: number;
}

export function answerReadings(read: (input: AnalysisInput) => Promise<AnalysisResult>): void {
  process.on("disconnect", () => process.exit());
  offerToEndFirst();
  // Reading can keep this thread busy for a minute, so another one keeps watch. Nothing is read before it does.
  const watch: Watch = { memoryMb: Number(process.argv[2]), server: process.ppid };
  new Worker(new URL(import.meta.url), { workerData: { watch } }).once("online", () => {
    process.on("message", (input: AnalysisInput) => void read(input).then((result) => process.send?.(result)));
  });
}

/** If the computer itself runs out of memory, Linux should end this process and not the server. */
function offerToEndFirst(): void {
  try {
    writeFileSync("/proc/self/oom_score_adj", "1000");
  } catch {
    // Other systems have no such setting.
  }
}

function keep({ memoryMb, server }: Watch): void {
  setInterval(() => {
    if (process.memoryUsage.rss() > memoryMb * 1024 ** 2 || process.ppid !== server) process.kill(process.pid, "SIGKILL");
  }, CHECK_EVERY_MS);
}

const { watch } = (workerData ?? {}) as { watch?: Watch };
if (!isMainThread && watch) keep(watch);
