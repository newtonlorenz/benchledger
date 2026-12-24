import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor, FileMeta } from "../contract/index.js";
import type { ChangeEvent } from "../store/store.js";
import { Store } from "../store/store.js";
import type { FileRow } from "../store/tables.js";
import * as analyse from "./analyse.js";
import { binaryStl } from "./cad/testing/files.js";
import { box } from "./cad/testing/shapes.js";
import { detectFile } from "./detect.js";
import * as isolate from "./isolate.js";
import { AnalysisQueue } from "./queue.js";
import { FileStore } from "./store.js";
import { ANALYSER_VERSION } from "./types.js";
import type { AnalysisInput, AnalysisResult } from "./types.js";

vi.mock("./analyse.js", { spy: true });
vi.mock("./isolate.js", { spy: true });

const you: Actor = { kind: "person", name: "You" };
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

let dir: string;
let store: Store;
let files: FileStore;
let queue: AnalysisQueue;
let events: ChangeEvent[];

beforeEach(async () => {
  vi.clearAllMocks();
  dir = mkdtempSync(join(tmpdir(), "bench-queue-"));
  store = new Store();
  files = new FileStore({ dir: join(dir, "files") });
  await files.init();
  queue = new AnalysisQueue(store, files, { enabled: true });
  events = [];
  store.onChange((event) => {
    if (event.op === "file_analysis") events.push(event);
  });
});
afterEach(async () => {
  vi.mocked(analyse.analyseFile).mockReset();
  vi.mocked(isolate.isolationHere).mockReset();
  await queue.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function addFile(name: string, bytes: Uint8Array): Promise<FileRow> {
  const { sha256, size } = await files.put(bytes);
  return store.write(you, "add_file", (tx) => tx.insert("files", {
    name, ...detectFile(name), size, sha256, projectId: null, versionId: null, itemId: null, runId: null, note: null, edition: 1, replacedBy: null, author: you
  }));
}

function record(sha256: string): { status: string; meta: FileMeta; hasThumb: number; viewable: number; analyser: number } | undefined {
  const row = store.db.get<{ status: string; meta: string; hasThumb: number; viewable: number; analyser: number }>("SELECT status, meta, hasThumb, viewable, analyser FROM file_analysis WHERE sha256 = ?", [sha256]);
  return row && { status: row.status, meta: JSON.parse(row.meta) as FileMeta, hasThumb: row.hasThumb, viewable: row.viewable, analyser: row.analyser };
}

/** Makes every reading wait until it is let go. */
function holdReadings(): { started: string[]; release: () => void } {
  const started: string[] = [];
  const gate = Promise.withResolvers<void>();
  vi.mocked(analyse.analyseFile).mockImplementation(async ({ name }: AnalysisInput): Promise<AnalysisResult> => {
    started.push(name);
    await gate.promise;
    return { status: "ready", meta: { text: { lines: 1 } } };
  });
  return { started, release: () => gate.resolve() };
}

describe("AnalysisQueue", () => {
  it("records what a model contains, saves its previews and tells listeners", async () => {
    const file = await addFile("Spacer.stl", binaryStl(box([0, 0, 0], [20, 10, 5])));
    const copy = await addFile("Spacer copy.stl", binaryStl(box([0, 0, 0], [20, 10, 5])));
    queue.add(file.sha256);
    expect(record(file.sha256)).toMatchObject({ status: "pending", hasThumb: 0, viewable: 0 });
    await queue.idle();
    expect(record(file.sha256)).toMatchObject({ status: "ready", hasThumb: 1, viewable: 1, analyser: ANALYSER_VERSION, meta: { model: { triangles: 12, partNames: ["Spacer copy"] } } });
    for (const name of ["thumb.webp", "view.png", "mesh.bin"] as const) expect((await files.readDerived(file.sha256, name))?.length).toBeGreaterThan(0);
    expect(events).toEqual([{ activityId: null, op: "file_analysis", projectId: null, refs: [copy.id, file.id], tables: ["files"], actor: { kind: "system", name: "BenchLedger" } }]);
  });

  it("records failures and files with nothing to show", async () => {
    const broken = await addFile("broken.3mf", text("not a zip"));
    const sheet = await addFile("sheet.pdf", text("%PDF-1.7"));
    queue.add(broken.sha256);
    queue.add(sheet.sha256);
    await queue.idle();
    expect(record(broken.sha256)).toMatchObject({ status: "failed", hasThumb: 0, viewable: 0, meta: { error: expect.stringContaining("damaged") as string } });
    expect(record(sheet.sha256)).toMatchObject({ status: "none", meta: {} });
  });

  it("reads each file once, one at a time, in order", async () => {
    const { started, release } = holdReadings();
    const all = await Promise.all(["a.txt", "b.txt", "c.txt", "d.txt"].map((name) => addFile(name, text(name))));
    for (const file of [...all, ...all]) queue.add(file.sha256);
    await vi.waitFor(() => expect(started).toHaveLength(1));
    for (const file of all) queue.add(file.sha256);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toEqual(["a.txt"]);
    // One being read, one waiting: pictures of both may still come.
    expect(all.map((file) => queue.isReading(file.sha256))).toEqual([true, true, true, true]);
    let idle = false;
    const waiting = queue.idle().then(() => { idle = true; });
    await Promise.resolve();
    expect(idle).toBe(false);
    release();
    await waiting;
    expect(started).toEqual(["a.txt", "b.txt", "c.txt", "d.txt"]);
    expect(all.map((file) => queue.isReading(file.sha256))).toEqual([false, false, false, false]);
    queue.add(all[0]!.sha256);
    await queue.idle();
    expect(started).toHaveLength(4);
  });

  it("reads again after the analyser improves, and shows the old reading meanwhile", async () => {
    const file = await addFile("notes.txt", text("one\ntwo\n"));
    store.db.run("INSERT INTO file_analysis (sha256, status, meta, hasThumb, viewable, analyser, at) VALUES (?, 'ready', '{\"text\":{\"lines\":99}}', 1, 0, ?, ?)", [file.sha256, ANALYSER_VERSION - 1, store.now()]);
    queue.add(file.sha256);
    expect(record(file.sha256)).toMatchObject({ status: "pending", hasThumb: 1, meta: { text: { lines: 99 } } });
    await queue.idle();
    expect(record(file.sha256)).toMatchObject({ status: "ready", hasThumb: 0, meta: { text: { lines: 2 } }, analyser: ANALYSER_VERSION });
  });

  it("reads again when the bytes get another kind of name, also while they are being read", async () => {
    const wrong = await addFile("shade.txt", binaryStl(box([0, 0, 0], [20, 10, 5])));
    queue.add(wrong.sha256);
    await vi.waitFor(() => expect(analyse.analyseFile).toHaveBeenCalledOnce());
    const right = await addFile("shade.stl", binaryStl(box([0, 0, 0], [20, 10, 5])));
    queue.add(right.sha256);
    await queue.idle();
    expect(record(right.sha256)).toMatchObject({ status: "ready", viewable: 1, meta: { model: { triangles: 12 } } });
    // A second copy under the wrong name, or another name of the same kind, takes nothing away.
    await addFile("shade copy.txt", binaryStl(box([0, 0, 0], [20, 10, 5])));
    store.write(you, "save_file", (tx) => tx.update("files", right.id, { name: "Lamp shade.stl" }));
    queue.add(right.sha256);
    await queue.idle();
    expect(analyse.analyseFile).toHaveBeenCalledTimes(2);
    store.write(you, "save_file", (tx) => tx.update("files", right.id, { name: "shade.bin" }));
    queue.add(right.sha256);
    await queue.idle();
    expect(record(right.sha256)).toMatchObject({ viewable: 0 });
  });

  it("announces only files that are still in use", async () => {
    const removed = await addFile("old.txt", text("same"));
    const kept = await addFile("new.txt", text("same"));
    store.write(you, "remove", (tx) => tx.remove("files", removed.id));
    queue.add(kept.sha256);
    await queue.idle();
    expect(events[0]?.refs).toEqual([kept.id]);
  });

  it("explains bytes that have gone missing", async () => {
    const file = await addFile("part.stl", text("x"));
    rmSync(files.path(file.sha256));
    queue.add(file.sha256);
    await queue.idle();
    expect(record(file.sha256)).toMatchObject({ status: "failed", meta: { error: expect.stringContaining("missing") as string } });
  });

  it("keeps the facts when previews cannot be saved", async () => {
    vi.spyOn(files, "writeDerived").mockRejectedValue(new Error("disk full"));
    const file = await addFile("Spacer.stl", binaryStl(box([0, 0, 0], [1, 1, 1])));
    queue.add(file.sha256);
    await queue.idle();
    expect(record(file.sha256)).toMatchObject({ status: "ready", hasThumb: 0, viewable: 0, meta: { model: { triangles: 12 }, error: expect.stringContaining("could not be saved") as string } });
  });

  it("gives up on a file that keeps ending the whole process", async () => {
    const file = await addFile("evil.txt", text("evil"));
    store.setSetting("files.unfinished", { [file.sha256]: 3 });
    queue.add(file.sha256);
    await queue.idle();
    expect(analyse.analyseFile).not.toHaveBeenCalled();
    expect(record(file.sha256)).toMatchObject({ status: "failed", meta: { error: expect.stringContaining("more than once") as string } });
    expect(store.getSetting("files.unfinished")).toEqual({});
  });

  it("does nothing when it is turned off", async () => {
    const off = new AnalysisQueue(store, files, { enabled: false });
    const file = await addFile("notes.txt", text("hello"));
    off.add(file.sha256);
    await off.idle();
    expect(record(file.sha256)).toBeUndefined();
    await off.close();
  });
});

describe("with a worker script", () => {
  function useWorker(body: string): void {
    const path = join(dir, "worker.mjs");
    writeFileSync(path, `process.on("message", async () => { ${body} });`);
    vi.mocked(isolate.isolationHere).mockReturnValue({ script: pathToFileURL(path), timeoutMs: 20_000, memoryMb: 200, idleMs: 20_000 });
    queue = new AnalysisQueue(store, files, { enabled: true });
  }

  it("records what the process sends back", async () => {
    useWorker(`process.send({ status: "ready", meta: { text: { lines: 7 } }, thumb: Uint8Array.of(1, 2, 3) });`);
    const file = await addFile("a.txt", text("a"));
    queue.add(file.sha256);
    await queue.idle();
    expect(analyse.analyseFile).not.toHaveBeenCalled();
    expect(record(file.sha256)).toMatchObject({ status: "ready", hasThumb: 1, viewable: 0, meta: { text: { lines: 7 } } });
    expect(await files.readDerived(file.sha256, "thumb.webp")).toEqual(Buffer.of(1, 2, 3));
  });

  it("closes promptly while a file is being read, and leaves it pending", async () => {
    useWorker("for (;;) {}");
    const file = await addFile("a.txt", text("a"));
    queue.add(file.sha256);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await queue.close();
    expect(record(file.sha256)?.status).toBe("pending");
    expect(events).toEqual([]);
  });
});

describe("closing", () => {
  it("leaves unfinished files pending for the next start", async () => {
    const { started, release } = holdReadings();
    const all = await Promise.all(["a.txt", "b.txt", "c.txt"].map((name) => addFile(name, text(name))));
    for (const file of all) queue.add(file.sha256);
    await vi.waitFor(() => expect(started).toHaveLength(1));
    const idle = queue.idle();
    const closing = queue.close();
    release();
    await Promise.all([closing, idle, queue.close()]);
    expect(all.map((file) => record(file.sha256)?.status)).toEqual(["pending", "pending", "pending"]);
    expect(events).toEqual([]);
    expect(store.getSetting("files.unfinished")).toEqual({});
  });

  it("stays quiet when the store has already closed", async () => {
    const { started, release } = holdReadings();
    const file = await addFile("a.txt", text("a"));
    const other = await addFile("b.txt", text("b"));
    queue.add(file.sha256);
    await vi.waitFor(() => expect(started).toHaveLength(1));
    store.close();
    expect(() => queue.add(other.sha256)).not.toThrow();
    release();
    await queue.idle();
    await queue.close();
    expect(() => queue.add(other.sha256)).not.toThrow();
  });
});
