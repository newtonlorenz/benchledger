import { cpSync, mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bench } from "./bench.js";
import { binaryStl } from "./files/cad/testing/files.js";
import { box } from "./files/cad/testing/shapes.js";
import { CLAUDE, YOU, workshop } from "./testing/bench.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const blobsIn = (dir: string): string[] => readdirSync(join(dir, "files", "blobs"), { recursive: true, encoding: "utf8" }).map((path) => path.split(/[\\/]/u).at(-1)!).filter((name) => name.length === 64);

/** Bytes that arrive only when the test says so. */
function slowly(text: string): { source: AsyncIterable<Uint8Array>; asked: () => boolean; send: () => void } {
  const gate = Promise.withResolvers<void>();
  let asked = false;
  async function* source(): AsyncGenerator<Uint8Array> {
    asked = true;
    await gate.promise;
    yield bytes(text);
  }
  return { source: source(), asked: () => asked, send: () => gate.resolve() };
}

describe("uploads that go wrong", () => {
  it("lets one sender use a link, and refuses the others before they have sent anything", async () => {
    const { ai, bench } = await workshop();
    const ticket = (await ai("add_file", { name: "lid.stl" })).upload!.url.split("/").at(-1)!;
    const [first, second] = [slowly("solid lid"), slowly("solid other")];
    const saving = bench.completeUpload(ticket, first.source);
    await expect(bench.completeUpload(ticket, second.source)).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(/being sent/u) as string });
    expect(second.asked()).toBe(false);
    first.send();
    expect(await saving).toMatchObject({ name: "lid.stl" });
    expect(blobsIn(bench.dir)).toHaveLength(1);
  });

  it("keeps a link good when the sender was cut off", async () => {
    const { ai, bench } = await workshop();
    const ticket = (await ai("add_file", { name: "lid.stl" })).upload!.url.split("/").at(-1)!;
    // eslint-disable-next-line require-yield
    const broken = async function* (): AsyncGenerator<Uint8Array> {
      throw new Error("connection lost");
    };
    await expect(bench.completeUpload(ticket, broken())).rejects.toThrow("connection lost");
    const { source, send } = slowly("solid lid");
    send();
    expect(await bench.completeUpload(ticket, source)).toMatchObject({ name: "lid.stl" });
  });

  it("checks where a file belongs before it takes the bytes", async () => {
    const { ai, bench } = await workshop();
    await ai("save_project", { name: "Lamp" });
    for (const place of [{ project: "Nothing" }, { item: "Nothing" }, { run: "R-9" }, { project: "Lamp", version: "v9" }]) {
      const { source, asked } = slowly("solid lid");
      await expect(bench.addFile(source, { name: "lid.stl", ...place }, YOU)).rejects.toMatchObject({ code: "not_found" });
      expect(asked()).toBe(false);
    }
    const ticket = (await ai("add_file", { project: "Lamp", name: "lid.stl" })).upload!.url.split("/").at(-1)!;
    await ai("remove", { id: "P-1" });
    const { source, asked } = slowly("solid lid");
    await expect(bench.completeUpload(ticket, source)).rejects.toMatchObject({ code: "not_found" });
    expect(asked()).toBe(false);
  });

  it("takes the bytes back when they cannot be recorded, unless something uses them", async () => {
    const { ai, bench } = await workshop();
    await ai("save_project", { name: "Lamp" });
    const lost = async (text: string): Promise<void> => {
      const { source, send } = slowly(text);
      const saving = bench.addFile(source, { name: "lid.stl", project: "P-1" }, YOU);
      await ai("remove", { id: "P-1" });
      send();
      await expect(saving).rejects.toMatchObject({ code: "not_found" });
      await ai("undo", {});
    };
    await lost("solid lid");
    expect(blobsIn(bench.dir)).toEqual([]);
    await bench.addFile(bytes("solid lid"), { name: "copy.stl" }, YOU);
    await lost("solid lid");
    expect(blobsIn(bench.dir)).toHaveLength(1);
  });
});

describe("a repeated request after something went wrong", () => {
  const input = { items: [{ name: "Nut", add: 5 }] };
  const call = { actor: CLAUDE, requestId: "abc" };
  const saved = { code: "conflict", message: expect.stringMatching(/already saved/u) as string };

  it("does not do the work twice when BenchLedger stopped before it could answer", async () => {
    const { ai, bench } = await workshop();
    await ai("save_stock", { items: [{ name: "Nut", count: 1 }] });
    // What a power cut leaves behind right after the change was saved.
    const dir = mkdtempSync(join(tmpdir(), "bench-stopped-"));
    const stop = bench.onChange(() => cpSync(bench.dir, dir, { recursive: true }));
    await bench.run("save_stock", input, call);
    stop();
    const again = await Bench.open({ dir, analyse: false });
    try {
      await expect(again.run("save_stock", input, call)).rejects.toMatchObject(saved);
      await expect(again.run("save_stock", { items: [{ name: "Nut", add: 6 }] }, call)).rejects.toMatchObject({ message: expect.stringMatching(/different change/u) as string });
      expect(again.store.get("items", "I-1")).toMatchObject({ quantity: 6 });
      await again.run("undo", {}, { actor: CLAUDE });
      expect(again.store.get("items", "I-1")).toMatchObject({ quantity: 1 });
    } finally {
      await again.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("still says what it did when only the answer could not be kept", async () => {
    const { bench } = await workshop();
    const { db } = bench.store;
    bench.onChange(() => db.exec("CREATE TRIGGER full BEFORE UPDATE ON requests BEGIN SELECT RAISE(ABORT, 'no room'); END"));
    expect((await bench.run("save_stock", input, call)).saved[0]).toMatchObject({ quantity: 5 });
    await expect(bench.run("save_stock", input, call)).rejects.toMatchObject(saved);
    expect(bench.store.get("items", "I-1")).toMatchObject({ quantity: 5 });
  });

  it("does the work when the first try was refused and changed nothing", async () => {
    const { ai, bench } = await workshop();
    const use = { items: [{ name: "Nut", use: 1 }] };
    await expect(bench.run("save_stock", use, call)).rejects.toMatchObject({ code: expect.any(String) as string });
    await ai("save_stock", { items: [{ name: "Nut", count: 3 }] });
    expect((await bench.run("save_stock", use, call)).saved[0]).toMatchObject({ quantity: 2 });
  });
});

describe("two programs with the same workshop open", () => {
  it("see each other's changes, and give no code twice", async () => {
    const { ai, bench } = await workshop();
    const other = await Bench.open({ dir: bench.dir, analyse: false });
    try {
      await ai("save_stock", { items: [{ name: "Nut", count: 1 }] });
      for (let round = 0; round < 20; round += 1) await Promise.all([bench, other].map((one) => one.run("save_stock", { items: [{ name: "Nut", add: 5 }, { name: `Bolt ${round} ${one === bench}`, count: 1 }] }, { actor: CLAUDE })));
      expect(other.store.get("items", "I-1")).toMatchObject({ quantity: 201 });
      expect(bench.store.count("items")).toBe(41);
      await other.run("undo", { activity: "A-2" }, { actor: CLAUDE });
      expect(bench.store.get("items", "I-1")).toMatchObject({ quantity: 196 });
    } finally {
      await other.close();
    }
  });
});

describe("clearing up at the start", () => {
  let dir: string;
  let now: number;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "bench-start-"));
    now = Date.parse("2026-12-01T09:00:00Z");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const open = (): Promise<Bench> => Bench.open({ dir, analyse: false, now: () => new Date((now += 10)) });
  const day = 24 * 3_600_000;

  it("removes stored bytes nothing refers to, and keeps removed files that can come back", async () => {
    let bench = await open();
    const kept = await bench.addFile(bytes("kept"), { name: "kept.txt" }, YOU);
    const removed = await bench.addFile(bytes("removed"), { name: "removed.txt" }, YOU);
    await bench.run("remove", { id: removed.id }, { actor: CLAUDE });
    const left = await Promise.all(["left behind", "of today"].map((text) => bench.files.put(bytes(text))));
    const paths = [kept, removed, ...left].map(({ sha256 }) => bench.files.path(sha256));
    await bench.close();

    // Nothing has happened in the workshop since, so it cannot know whose these are.
    for (const path of paths) utimesSync(path, new Date(now + 1000), new Date(now + 1000));
    now += 3 * day;
    bench = await open();
    expect(blobsIn(dir)).toHaveLength(4);
    await bench.run("save_project", { name: "Lamp" }, { actor: CLAUDE });
    utimesSync(paths[3]!, new Date(now), new Date(now));
    await bench.run("save_project", { name: "Box" }, { actor: CLAUDE });
    await bench.close();

    bench = await open();
    expect(blobsIn(dir).sort()).toEqual([kept, removed, left[1]!].map(({ sha256 }) => sha256).sort());
    const undone = bench.store.listActivity({ limit: 10 }).find(({ op }) => op === "remove")!;
    await bench.run("undo", { activity: undone.id }, { actor: YOU });
    expect(await bench.run("read_file", { file: removed.id }, { actor: YOU })).toMatchObject({ text: "removed" });
    await bench.close();
  });

  it("leaves everything alone when the database is new", async () => {
    let bench = await open();
    const { sha256 } = await bench.addFile(bytes("kept"), { name: "kept.txt" }, YOU);
    utimesSync(bench.files.path(sha256), new Date(now), new Date(now));
    await bench.close();
    for (const name of readdirSync(dir)) if (name.startsWith("benchledger.db")) rmSync(join(dir, name));
    now += 3 * day;
    bench = await open();
    await bench.run("save_project", { name: "Lamp" }, { actor: CLAUDE });
    now += 3 * day;
    await bench.close();
    bench = await open();
    expect(blobsIn(dir)).toEqual([sha256]);
    await bench.close();
  });
});

describe("reading files", () => {
  it("reads a file again when it is renamed or sent again under its real name", async () => {
    const { ai, bench } = await workshop({ analyse: true });
    const model = binaryStl(box([0, 0, 0], [20, 10, 5]));
    const wrong = await bench.addFile(model, { name: "shade.txt" }, YOU);
    expect(wrong).toMatchObject({ analysis: "pending" });
    await bench.analysis.idle();
    expect((await ai("read_file", { file: wrong.id })).file).toMatchObject({ viewable: false });
    await ai("save_file", { file: wrong.id, name: "shade.stl" });
    expect((await ai("read_file", { file: wrong.id })).file).toMatchObject({ viewable: true, meta: { model: { size: { x: 20, y: 10, z: 5 } } } });
    // Taking the new name back and doing it again leaves the right reading too.
    await ai("undo", {});
    await bench.analysis.idle();
    await bench.addFile(model, { name: "Lamp shade.stl" }, YOU);
    expect((await ai("read_file", { file: "Lamp shade.stl" })).file).toMatchObject({ viewable: true });
  });
});
