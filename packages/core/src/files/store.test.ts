import { createHash, randomBytes } from "node:crypto";
import * as fs from "node:fs";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FileStore } from "./store.js";
import type { DerivedName } from "./types.js";

vi.mock("node:fs", { spy: true });

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const hashOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const mode = (path: string): number => statSync(path).mode & 0o777;

async function* chunks(...parts: Uint8Array[]): AsyncGenerator<Uint8Array> {
  for (const part of parts) {
    await Promise.resolve();
    yield part;
  }
}

let dir: string;
let root: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bench-files-"));
  root = join(dir, "files");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function openStore(options: { maxFileBytes?: number; maxTotalBytes?: number } = {}): Promise<FileStore> {
  const store = new FileStore({ dir: root, ...options });
  await store.init();
  return store;
}

const leftovers = (): string[] => readdirSync(join(root, "incoming"));

describe("storing bytes", () => {
  it("keeps a stream under its own hash, privately", async () => {
    const store = await openStore();
    const whole = text("G21\nG90\nG0 X10");
    const stored = await store.put(chunks(whole.subarray(0, 4), whole.subarray(4)));
    expect(stored).toEqual({ sha256: hashOf(whole), size: whole.length });
    const path = store.path(stored.sha256);
    expect(path.endsWith(join("blobs", stored.sha256.slice(0, 2), stored.sha256))).toBe(true);
    expect(readFileSync(path)).toEqual(Buffer.from(whole));
    expect(mode(path)).toBe(0o600);
    for (const folder of ["", "blobs", "derived", "incoming", join("blobs", stored.sha256.slice(0, 2))]) expect(mode(join(root, folder))).toBe(0o700);
    expect(lstatSync(path).nlink).toBe(1);
    expect(leftovers()).toEqual([]);
  });

  it("tightens a folder that others could read", async () => {
    mkdirSync(join(root, "blobs"), { recursive: true });
    chmodSync(join(root, "blobs"), 0o755);
    await openStore();
    expect(mode(join(root, "blobs"))).toBe(0o700);
  });

  it("keeps one copy when the same bytes arrive many times at once", async () => {
    const store = await openStore();
    const bytes = randomBytes(300_000);
    const results = await Promise.all(Array.from({ length: 12 }, () => store.put(chunks(bytes.subarray(0, 1000), bytes.subarray(1000)))));
    expect(new Set(results.map((result) => result.sha256))).toEqual(new Set([hashOf(bytes)]));
    expect(await store.usage()).toEqual({ bytes: bytes.length, files: 1 });
    expect(leftovers()).toEqual([]);
    expect(await store.read(results[0]!.sha256)).toEqual(bytes);
  });

  it("stops at the file limit, stops reading, and leaves nothing behind", async () => {
    const store = await openStore({ maxFileBytes: 1000 });
    let sent = 0;
    let stopped = false;
    async function* endless(): AsyncGenerator<Uint8Array> {
      try {
        for (;;) {
          sent += 1;
          yield new Uint8Array(400);
        }
      } finally {
        stopped = true;
      }
    }
    await expect(store.put(endless())).rejects.toMatchObject({ code: "too_large", message: expect.stringContaining("larger than 1 KB") as string });
    expect(sent).toBe(3);
    expect(stopped).toBe(true);
    expect(leftovers()).toEqual([]);
    expect(readdirSync(join(root, "blobs"))).toEqual([]);
    await expect(store.put(new Uint8Array(1001))).rejects.toMatchObject({ code: "too_large" });
    expect(await store.put(new Uint8Array(1000))).toMatchObject({ size: 1000 });
  });

  it("counts unfinished uploads against the total limit, then frees their room", async () => {
    const store = await openStore({ maxTotalBytes: 1000 });
    await store.put(new Uint8Array(600).fill(1));
    const both = await Promise.allSettled([store.put(chunks(new Uint8Array(300).fill(2))), store.put(chunks(new Uint8Array(300).fill(3)))]);
    expect(both.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await store.usage()).toEqual({ bytes: 900, files: 2 });
    expect(await store.put(new Uint8Array(100).fill(4))).toMatchObject({ size: 100 });
    await expect(store.put(new Uint8Array(1))).rejects.toMatchObject({ code: "too_large", message: expect.stringContaining("no room left") as string });
    expect(leftovers()).toEqual([]);
  });

  it("cleans up when the sender goes away", async () => {
    const store = await openStore();
    async function* broken(): AsyncGenerator<Uint8Array> {
      yield text("half a model");
      throw new Error("connection lost");
    }
    await expect(store.put(broken())).rejects.toThrow("connection lost");
    expect(leftovers()).toEqual([]);
    expect(await store.usage()).toEqual({ bytes: 0, files: 0 });
  });

  it("refuses bytes that do not match the expected hash", async () => {
    const store = await openStore();
    const bytes = text("solid cube");
    await expect(store.put(bytes, { expectedSha256: hashOf(text("other")) })).rejects.toMatchObject({ code: "invalid" });
    await expect(store.put(bytes, { expectedSha256: "../../etc" })).rejects.toMatchObject({ code: "invalid" });
    expect(await store.has(hashOf(bytes))).toBe(false);
    expect(leftovers()).toEqual([]);
    expect(await store.put(bytes, { expectedSha256: hashOf(bytes) })).toMatchObject({ size: bytes.length });
  });

  it("takes back what it has just stored, unless somebody else sent the same", async () => {
    const store = await openStore();
    const { sha256 } = await store.put(text("not wanted"));
    store.discard(sha256);
    expect(await store.has(sha256)).toBe(false);
    expect(await store.usage()).toEqual({ bytes: 0, files: 0 });
    await store.put(text("not wanted"));
    await store.put(text("not wanted"));
    store.discard(sha256);
    expect(await store.usage()).toEqual({ bytes: 10, files: 1 });
    const again = await openStore();
    again.discard(sha256);
    expect(await again.has(sha256)).toBe(true);
  });

  it("works on a disk without hard links", async () => {
    const store = await openStore();
    vi.mocked(fs.linkSync).mockImplementationOnce(() => {
      throw Object.assign(new Error("not supported"), { code: "ENOTSUP" });
    });
    const { sha256 } = await store.put(text("on a memory card"));
    expect((await store.read(sha256)).toString()).toBe("on a memory card");
    expect(await store.usage()).toEqual({ bytes: 16, files: 1 });
    expect(leftovers()).toEqual([]);
  });

  it("repairs a stored file that was cut short", async () => {
    const store = await openStore();
    const { sha256 } = await store.put(text("the whole thing"));
    writeFileSync(store.path(sha256), "the wh");
    const again = await openStore();
    expect(await again.usage()).toEqual({ bytes: 6, files: 1 });
    await again.put(text("the whole thing"));
    expect((await again.read(sha256)).toString()).toBe("the whole thing");
    expect(await again.usage()).toEqual({ bytes: 15, files: 1 });
  });
});

describe("reading back", () => {
  it("streams, reads whole and reads the start", async () => {
    const store = await openStore();
    const { sha256 } = await store.put(text("0123456789"));
    const parts: Buffer[] = [];
    for await (const part of store.open(sha256)) parts.push(part as Buffer);
    expect(Buffer.concat(parts).toString()).toBe("0123456789");
    expect((await store.read(sha256)).toString()).toBe("0123456789");
    expect((await store.read(sha256, { maxBytes: 4 })).toString()).toBe("0123");
    expect((await store.read(sha256, { maxBytes: 400 })).toString()).toBe("0123456789");
    expect(await store.has(sha256)).toBe(true);
  });

  it("says plainly when the bytes are gone", async () => {
    const store = await openStore();
    const gone = hashOf(text("never stored"));
    expect(await store.has(gone)).toBe(false);
    expect(() => store.open(gone)).toThrow(expect.objectContaining({ code: "not_found" }) as Error);
    await expect(store.read(gone)).rejects.toMatchObject({ code: "not_found" });
    expect(await store.readDerived(gone, "thumb.webp")).toBeNull();
  });

  it("never turns an odd hash into a path", async () => {
    const store = await openStore();
    const good = "a".repeat(64);
    for (const bad of ["", "abc", "A".repeat(64), `${"a".repeat(63)}g`, `../${"a".repeat(61)}`, `${good}\n`, `${good}/..`, "a".repeat(65)]) {
      expect(() => store.path(bad)).toThrow(expect.objectContaining({ code: "invalid" }) as Error);
      expect(() => store.open(bad)).toThrow(expect.objectContaining({ code: "invalid" }) as Error);
      expect(() => store.derivedPath(bad, "mesh.bin")).toThrow(expect.objectContaining({ code: "invalid" }) as Error);
      await expect(store.has(bad)).rejects.toMatchObject({ code: "invalid" });
      await expect(store.read(bad)).rejects.toMatchObject({ code: "invalid" });
      await expect(store.writeDerived(bad, "mesh.bin", text("x"))).rejects.toMatchObject({ code: "invalid" });
    }
    expect(() => store.derivedPath(good, "../../x" as DerivedName)).toThrow(expect.objectContaining({ code: "invalid" }) as Error);
  });

  it("keeps previews apart from uploads and replaces them", async () => {
    const store = await openStore();
    const { sha256 } = await store.put(text("photo"));
    await store.writeDerived(sha256, "thumb.webp", text("first"));
    await store.writeDerived(sha256, "thumb.webp", text("second"));
    expect((await store.readDerived(sha256, "thumb.webp"))?.toString()).toBe("second");
    expect(await store.readDerived(sha256, "view.png")).toBeNull();
    expect(mode(store.derivedPath(sha256, "thumb.webp"))).toBe(0o600);
    expect(await store.usage()).toEqual({ bytes: 5, files: 1 });
    expect(leftovers()).toEqual([]);
  });
});

describe("links inside the store", () => {
  const outside = (): string => {
    const path = join(dir, "outside");
    mkdirSync(path, { recursive: true });
    return path;
  };

  it("refuses to start when a store folder is a link", async () => {
    mkdirSync(root, { recursive: true });
    symlinkSync(outside(), join(root, "blobs"));
    await expect(openStore()).rejects.toMatchObject({ code: "forbidden" });
  });

  it("refuses a linked folder planted later, and writes nothing through it", async () => {
    const store = await openStore();
    const bytes = text("planted");
    const sha256 = hashOf(bytes);
    symlinkSync(outside(), join(root, "blobs", sha256.slice(0, 2)));
    symlinkSync(outside(), join(root, "derived", sha256.slice(0, 2)));
    writeFileSync(join(dir, "outside", sha256), "secret");
    await expect(store.put(bytes)).rejects.toMatchObject({ code: "forbidden" });
    await expect(store.read(sha256)).rejects.toMatchObject({ code: "forbidden" });
    expect(() => store.open(sha256)).toThrow(expect.objectContaining({ code: "forbidden" }) as Error);
    await expect(store.writeDerived(sha256, "thumb.webp", bytes)).rejects.toMatchObject({ code: "forbidden" });
    expect(readFileSync(join(dir, "outside", sha256), "utf8")).toBe("secret");
    expect(readdirSync(join(dir, "outside"))).toEqual([sha256]);
    expect(leftovers()).toEqual([]);
  });

  it("refuses a link in place of the file itself", async () => {
    const store = await openStore();
    const bytes = text("swap me");
    const sha256 = hashOf(bytes);
    const secret = join(outside(), "secret.txt");
    writeFileSync(secret, "secret");
    mkdirSync(join(root, "blobs", sha256.slice(0, 2)));
    symlinkSync(secret, store.path(sha256));
    await expect(store.put(bytes)).rejects.toMatchObject({ code: "forbidden" });
    await expect(store.has(sha256)).rejects.toMatchObject({ code: "forbidden" });
    await expect(store.read(sha256)).rejects.toMatchObject({ code: "forbidden" });
    expect(readFileSync(secret, "utf8")).toBe("secret");
  });

  it("allows the store itself to live behind a link", async () => {
    symlinkSync(outside(), root);
    const store = await openStore();
    const { sha256 } = await store.put(text("on the big disk"));
    expect(existsSync(join(dir, "outside", "blobs", sha256.slice(0, 2), sha256))).toBe(true);
  });
});

describe("starting again", () => {
  it("counts what is there and ignores what does not belong", async () => {
    const first = await openStore();
    await first.put(text("one"));
    await first.put(text("three"));
    writeFileSync(join(root, "blobs", "README"), "not a blob");
    mkdirSync(join(root, "blobs", "zz"));
    writeFileSync(join(root, "blobs", "zz", "notes.txt"), "nor this");
    expect(await (await openStore()).usage()).toEqual({ bytes: 8, files: 2 });
  });

  it("sweeps old unfinished uploads and leaves recent ones", async () => {
    await openStore();
    const old = join(root, "incoming", "old.part");
    const recent = join(root, "incoming", "recent.part");
    writeFileSync(old, "x");
    writeFileSync(recent, "x");
    const yesterday = new Date(Date.now() - 24 * 3_600_000);
    utimesSync(old, yesterday, yesterday);
    await openStore();
    expect(leftovers()).toEqual(["recent.part"]);
  });

  it("removes what nothing uses, but only from the time it is asked about", async () => {
    const store = await openStore();
    const stored: string[] = [];
    for (const [name, day] of [["too early", 1], ["used", 5], ["unused", 5], ["too late", 9]] as const) {
      const { sha256 } = await store.put(text(name));
      utimesSync(store.path(sha256), new Date(2026, 0, day), new Date(2026, 0, day));
      stored.push(sha256);
    }
    await store.writeDerived(stored[2]!, "thumb.webp", text("small"));
    await store.removeUnused((sha256) => sha256 === stored[1], { from: new Date(2026, 0, 2), until: new Date(2026, 0, 8) });
    expect(await Promise.all(stored.map((sha256) => store.has(sha256)))).toEqual([true, true, false, true]);
    expect(await store.readDerived(stored[2]!, "thumb.webp")).toBeNull();
    expect(await store.usage()).toEqual({ bytes: 21, files: 3 });
  });
});
