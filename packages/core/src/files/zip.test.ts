import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rawZip } from "./testing/archives.js";
import { ZipReader } from "./zip.js";
import type { ZipLimits } from "./zip.js";

const MB = 1024 ** 2;
let dir: string;
let opened: ZipReader[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bench-zip-"));
});
afterEach(async () => {
  await Promise.all(opened.map((zip) => zip.close()));
  opened = [];
  rmSync(dir, { recursive: true, force: true });
});

async function openZip(bytes: Uint8Array, limits: Partial<ZipLimits> = {}): Promise<ZipReader> {
  const path = join(dir, "test.zip");
  writeFileSync(path, bytes);
  const zip = await ZipReader.open(path, limits);
  opened.push(zip);
  return zip;
}

const damaged = { code: "invalid", message: expect.stringContaining("incomplete or damaged") as string };

describe("reading entries", () => {
  it("reads packed and stored entries written by another program", async () => {
    const zip = await openZip(zipSync({ "a/hello.txt": Buffer.from("hello ".repeat(100)), "plain.bin": [Uint8Array.of(1, 2, 3), { level: 0 }], "empty.txt": new Uint8Array() }));
    expect((await zip.read("a/hello.txt", MB))?.toString()).toBe("hello ".repeat(100));
    expect(await zip.read("plain.bin", MB)).toEqual(Buffer.of(1, 2, 3));
    expect(await zip.read("empty.txt", MB)).toHaveLength(0);
    expect(await zip.read("missing.txt", MB)).toBeNull();
  });

  it("finds names with a leading slash or other capitals", async () => {
    const zip = await openZip(rawZip([{ name: "/3D/Model.model", data: "x" }]));
    expect(zip.has("3d/model.model")).toBe(true);
    expect((await zip.read("/3D/Model.MODEL", 10))?.toString()).toBe("x");
    expect(zip.names()).toEqual(["3D/Model.model"]);
  });

  it("reads archives with 64-bit sizes", async () => {
    const zip = await openZip(rawZip([{ name: "first.txt", data: "one" }, { name: "large.txt", data: "written for big files", zip64: true }], { zip64: true }));
    expect((await zip.read("large.txt", MB))?.toString()).toBe("written for big files");
    expect((await zip.read("first.txt", MB))?.toString()).toBe("one");
  });

  it("copes with a comment after the index", async () => {
    const bytes = Buffer.from(rawZip([{ name: "a.txt", data: "a" }]));
    bytes.writeUInt16LE(5, bytes.length - 2);
    const zip = await openZip(Buffer.concat([bytes, Buffer.from("hello")]));
    expect(zip.has("a.txt")).toBe(true);
  });
});

describe("reading piece by piece", () => {
  const all = async (zip: ZipReader, name: string, maxBytes = 100 * MB): Promise<Buffer> => {
    const pieces: Buffer[] = [];
    for await (const piece of zip.stream(name, maxBytes)!) pieces.push(piece);
    return Buffer.concat(pieces);
  };
  const noise = randomBytes(1.5 * MB);

  it("gives the same bytes as reading at once, without holding them all", async () => {
    const zip = await openZip(zipSync({ "stored.bin": [noise, { level: 0 }], "packed.bin": Buffer.concat([noise, Buffer.alloc(MB, "layer ")]), "empty.txt": new Uint8Array() }));
    for (const name of zip.names()) expect((await all(zip, name)).equals((await zip.read(name, 100 * MB))!), name).toBe(true);
    const first = await zip.stream("stored.bin", 100 * MB)!.next();
    expect((first.value as Buffer).length).toBeLessThan(MB);
    expect(zip.stream("missing.txt", MB)).toBeNull();
  });

  it("refuses what reading at once refuses", async () => {
    const bomb = await openZip(zipSync({ bomb: [new Uint8Array(60 * MB), { level: 9 }] }));
    await expect(all(bomb, "bomb")).rejects.toMatchObject({ code: "too_large" });
    const zip = await openZip(rawZip([
      { name: "too big", data: "x".repeat(600) }, { name: "locked", data: "x", flags: 1 },
      { name: "liar", data: new Uint8Array(40 * MB), claimedSize: 1000 }, { name: "wrong sum", data: "abc", claimedCrc: 1 },
      { name: "too short", data: "abc", claimedSize: 9 }, { name: "wrong place", data: "abc", claimedOffset: 7 }, { name: "not packed", data: "abc", stored: true, method: 8 }
    ]));
    await expect(all(zip, "too big", 100)).rejects.toMatchObject({ code: "too_large" });
    await expect(all(zip, "locked")).rejects.toMatchObject({ code: "unsupported" });
    for (const name of ["liar", "wrong sum", "too short", "wrong place", "not packed"]) await expect(all(zip, name), name).rejects.toMatchObject(damaged);
  });
});

describe("hostile archives", () => {
  it("does not unpack a bomb", async () => {
    const zip = await openZip(zipSync({ "Metadata/plate_1.png": [new Uint8Array(60 * MB), { level: 9 }] }));
    await expect(zip.read("Metadata/plate_1.png", 100 * MB)).rejects.toMatchObject({ code: "too_large", message: expect.stringContaining("far more than it should") as string });
    await expect(zip.read("Metadata/plate_1.png", 16 * MB)).rejects.toMatchObject({ code: "too_large", message: expect.stringContaining("60 MB") as string });
  });

  it("stops a bomb that lies about its size", async () => {
    const zip = await openZip(rawZip([{ name: "liar.txt", data: new Uint8Array(40 * MB), claimedSize: 1000 }]));
    await expect(zip.read("liar.txt", MB)).rejects.toMatchObject(damaged);
  });

  it("limits what one archive may unpack to in total", async () => {
    const zip = await openZip(rawZip([{ name: "a", data: "x".repeat(600) }, { name: "b", data: "y".repeat(600) }]), { totalBytes: 1000 });
    await expect(zip.read("a", MB)).resolves.toHaveLength(600);
    await expect(zip.read("b", MB)).rejects.toMatchObject({ code: "too_large" });
  });

  it("refuses an archive with too many entries", async () => {
    const many = Array.from({ length: 30 }, (_, index) => ({ name: `f${index}`, data: "" }));
    await expect(openZip(rawZip(many), { entries: 20 })).rejects.toMatchObject({ code: "too_large" });
    await expect(openZip(rawZip(many), { indexBytes: 200 })).rejects.toMatchObject({ code: "too_large" });
  });

  it("never offers names that climb out or point at a disk", async () => {
    const names = ["../../etc/passwd", "a/../../b", "..", "./x", "a//b", "C:/x.txt", "..\\x.txt", "a\0b.txt", "folder/"];
    const zip = await openZip(rawZip([...names, "good.txt"].map((name) => ({ name, data: "x" }))));
    expect(zip.names()).toEqual(["good.txt"]);
    for (const name of names) {
      expect(zip.has(name)).toBe(false);
      expect(await zip.read(name, 10)).toBeNull();
    }
  });

  it("uses the first of two entries with one name", async () => {
    const zip = await openZip(rawZip([{ name: "config", data: "first" }, { name: "CONFIG", data: "second" }]));
    expect((await zip.read("config", 100))?.toString()).toBe("first");
  });

  it("refuses passwords and packing it does not know", async () => {
    const zip = await openZip(rawZip([{ name: "locked", data: "x", flags: 1 }, { name: "odd", data: "x", method: 14 }]));
    await expect(zip.read("locked", 10)).rejects.toMatchObject({ code: "unsupported", message: expect.stringContaining("password") as string });
    await expect(zip.read("odd", 10)).rejects.toMatchObject({ code: "unsupported" });
  });
});

describe("damaged archives", () => {
  const good = (): Uint8Array => rawZip([{ name: "a.txt", data: "some words ".repeat(50) }, { name: "b.txt", data: "b" }]);

  it.each([
    ["empty", new Uint8Array()],
    ["not an archive", Buffer.from("solid cube\nendsolid")],
    ["cut short", good().subarray(0, good().length - 30)],
    ["only its first half", good().subarray(0, good().length / 2)],
    ["missing entries", rawZip([{ name: "a", data: "a" }], { claimedCount: 3 })]
  ])("says so when the file is %s", async (_, bytes) => {
    await expect(openZip(bytes)).rejects.toMatchObject(damaged);
  });

  it("notices changed bytes and wrong places", async () => {
    const zip = await openZip(rawZip([
      { name: "wrong sum", data: "abc", claimedCrc: 1 },
      { name: "wrong size", data: "abc", stored: true, claimedSize: 2 },
      { name: "wrong place", data: "abc", claimedOffset: 7 },
      { name: "past the end", data: "abc", claimedOffset: 100_000 }
    ]));
    for (const name of zip.names()) await expect(zip.read(name, 100)).rejects.toMatchObject(damaged);
  });

  it("refuses an entry that runs into the index", async () => {
    const bytes = Buffer.from(rawZip([{ name: "a", data: "abcdefgh", stored: true }]));
    const index = bytes.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    bytes.writeUInt32LE(40, index + 20);
    bytes.writeUInt32LE(40, index + 24);
    const zip = await openZip(bytes);
    await expect(zip.read("a", 100)).rejects.toMatchObject(damaged);
  });

  it("refuses 64-bit records that do not add up", async () => {
    const bytes = Buffer.from(rawZip([{ name: "a", data: "a" }], { zip64: true }));
    bytes.writeBigUInt64LE(0xffffffffffffffffn, bytes.length - 22 - 20 + 8);
    await expect(openZip(bytes)).rejects.toMatchObject(damaged);
    const lost = Buffer.from(rawZip([{ name: "a", data: "a", zip64: true }]));
    lost.writeUInt16LE(0x9999, lost.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 46 + 1);
    await expect(openZip(lost)).rejects.toMatchObject(damaged);
  });
});
