import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Reader, isolationHere, memoryLimit } from "./isolate.js";
import type { Isolation } from "./isolate.js";
import type { AnalysisInput } from "./types.js";

let dir: string;
const readers: Reader[] = [];
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bench-isolate-"));
});
afterEach(async () => {
  for (const reader of readers.splice(0)) await reader.stop();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const file = (name = "part.stl"): AnalysisInput => ({ path: "/nowhere", name, kind: "model", size: 1, sha256: "0".repeat(64) });

/** Starts the real reading process with `body` in place of the file readers, so each way of misbehaving can be tried. */
function open(body: string, options: Partial<Isolation> = {}): Reader {
  const path = join(dir, `${Math.random()}.mjs`);
  writeFileSync(path, `
    import { answerReadings } from ${JSON.stringify(new URL("./readings.ts", import.meta.url).href)};
    let files = 0;
    const lines = (count) => ({ status: "ready", meta: { text: { lines: count } } });
    answerReadings(async ({ name }) => { files += 1; ${body} });`);
  const reader = new Reader({ script: pathToFileURL(path), timeoutMs: 20_000, memoryMb: 200, idleMs: 20_000, ...options });
  readers.push(reader);
  return reader;
}

const isAlive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

describe("Reader", () => {
  it("returns what the process found, and keeps the process for the next file", async () => {
    const reader = open(`return { ...lines(files), thumb: Uint8Array.of(1, 2), name };`);
    expect(await reader.read(file())).toEqual({ status: "ready", meta: { text: { lines: 1 } }, thumb: Uint8Array.of(1, 2), name: "part.stl" });
    expect(await reader.read(file())).toMatchObject({ meta: { text: { lines: 2 } } });
  });

  it("ends a process that never finishes, without blocking this one", async () => {
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 5);
    const result = await open("for (;;) {}", { timeoutMs: 500 }).read(file());
    clearInterval(timer);
    expect(result).toMatchObject({ status: "failed", meta: { error: expect.stringContaining("took too long") as string } });
    expect(ticks).toBeGreaterThan(10);
  });

  it("ends a process that takes too much memory, also memory JavaScript does not count", async () => {
    const reader = open(`
      if (name === "small.stl") return lines(1);
      const kept = [];
      for (;;) kept.push(Buffer.alloc(4 * 1024 ** 2, 1));`);
    const started = Date.now();
    expect(await reader.read(file())).toMatchObject({ status: "failed", meta: { error: expect.stringMatching(/too complex.*stored and can be downloaded/u) as string } });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(await reader.read(file("small.stl"))).toMatchObject({ status: "ready" });
  });

  it("does not blame a file for the memory earlier ones left behind", async () => {
    const reader = open(`
      globalThis.kept ??= [];
      for (let i = 0; i < 30; i += 1) kept.push(Buffer.alloc(4 * 1024 ** 2, 1));
      await new Promise((resolve) => setTimeout(resolve, 100));
      return lines(files);`, { memoryMb: 300 });
    for (let round = 0; round < 3; round += 1) expect(await reader.read(file())).toMatchObject({ status: "ready" });
  });

  it("survives a process that throws or quits, without repeating what it said", async () => {
    for (const body of [`throw new Error("/somewhere/private.stl")`, "process.exit(0)"]) {
      const result = await open(body).read(file());
      expect(result?.status).toBe("failed");
      expect(result?.meta.error).not.toContain("private");
    }
  });

  it("survives a process that cannot be started", async () => {
    const reader = open("return lines(1);", { script: pathToFileURL(join(dir, "missing.mjs")) });
    expect(await reader.read(file())).toMatchObject({ status: "failed" });
  });

  it("hides the environment and the server log from the file being read", async () => {
    process.env.BENCH_TEST_SECRET = "hush";
    try {
      expect(await open(`console.log("noise"); return { secret: process.env.BENCH_TEST_SECRET ?? "nothing" };`).read(file())).toEqual({ secret: "nothing" });
    } finally {
      delete process.env.BENCH_TEST_SECRET;
    }
  });

  it("stops on request, and reads nothing after that", async () => {
    const reader = open("for (;;) {}");
    const reading = reader.read(file());
    await reader.stop();
    expect(await reading).toBeNull();
    expect(await reader.read(file())).toBeNull();
  });

  it("does not outlive the server, even while it is busy", async () => {
    const [pidFile, script, host] = ["pid", "busy.mjs", "server.mjs"].map((name) => join(dir, name)) as [string, string, string];
    writeFileSync(script, `
      import { writeFileSync } from "node:fs";
      import { answerReadings } from ${JSON.stringify(new URL("./readings.ts", import.meta.url).href)};
      answerReadings(async () => { writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); for (;;) {} });`);
    writeFileSync(host, `
      import { Reader } from ${JSON.stringify(new URL("./isolate.ts", import.meta.url).href)};
      await new Reader({ script: new URL(${JSON.stringify(pathToFileURL(script).href)}), timeoutMs: 20_000, memoryMb: 200, idleMs: 20_000 }).read(${JSON.stringify(file())});`);
    const server = spawn(process.execPath, [host], { stdio: "ignore" });
    await expect.poll(() => existsSync(pidFile) && readFileSync(pidFile, "utf8"), { timeout: 10_000 }).toBeTruthy();
    const pid = Number(readFileSync(pidFile, "utf8"));
    expect(isAlive(pid)).toBe(true);
    server.kill("SIGKILL");
    await expect.poll(() => isAlive(pid), { timeout: 5_000 }).toBe(false);
  });

  it("ends the process when there is nothing more to read, and after a number of files", async () => {
    const quick = open("return { pid: process.pid };", { idleMs: 50 });
    const { pid } = (await quick.read(file())) as unknown as { pid: number };
    await expect.poll(() => isAlive(pid)).toBe(false);
    const busy = open("return lines(files);");
    const counts: unknown[] = [];
    for (let round = 0; round < 21; round += 1) counts.push((await busy.read(file()))?.meta.text?.lines);
    expect(counts.slice(-2)).toEqual([20, 1]);
  });
});

it("allows less memory on a small computer or in a small container", () => {
  const gigabyte = 1024 ** 3;
  expect([16 * gigabyte, gigabyte, gigabyte / 2].map((available) => memoryLimit(available))).toEqual([700, 700, 358]);
  expect(memoryLimit()).toBeGreaterThan(0);
});

it("has no worker script when running from TypeScript", () => {
  expect(isolationHere()).toBeNull();
});
