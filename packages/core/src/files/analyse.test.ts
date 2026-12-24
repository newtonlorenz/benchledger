import { mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeMesh } from "../contract/index.js";
import { worked } from "../testing/worked.js";
import { analyseFile } from "./analyse.js";
import { binaryStl } from "./cad/testing/files.js";
import { box } from "./cad/testing/shapes.js";
import { detectFile, imageTypeOf } from "./detect.js";
import { bambuFiles, zipOf } from "./testing/archives.js";
import type { AnalysisResult } from "./types.js";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bench-analyse-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function save(content: string | Uint8Array): string {
  const path = join(dir, `${Math.random()}`);
  writeFileSync(path, content);
  return path;
}
const analyse = (name: string, content: string | Uint8Array, path = save(content)): Promise<AnalysisResult> =>
  analyseFile({ path, name, kind: detectFile(name).kind, size: statSync(path).size, sha256: "0".repeat(64) });

const cube = (): Uint8Array => binaryStl(box([0, 0, 0], [20, 10, 5]));
const arrayBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer as ArrayBuffer;

describe("models", () => {
  it("measures an STL and makes pictures and geometry", async () => {
    const result = await analyse("Spacer.stl", cube());
    expect(result.status).toBe("ready");
    expect(result.meta.model).toMatchObject({ format: "STL", parts: 1, triangles: 12, size: { x: 20, y: 10, z: 5 }, partNames: ["Spacer"] });
    expect(result.meta.model?.volumeCm3).toBeCloseTo(1, 3);
    expect(imageTypeOf(result.thumb!)).toBe("image/webp");
    expect(imageTypeOf(result.view!)).toBe("image/png");
    expect(decodeMesh(arrayBuffer(result.mesh!))).toMatchObject({ min: [0, 0, 0], max: [20, 10, 5], parts: [{ name: "Spacer" }] });
  });

  it("explains an STL whose triangle count is forged", async () => {
    const forged = cube();
    new DataView(forged.buffer).setUint32(80, 4_000_000_000, true);
    const result = await analyse("forged.stl", forged);
    expect(result.status).toBe("failed");
    expect(result.meta.error).toMatch(/^[A-Z].*\.$/u);
    expect(result.thumb ?? result.view ?? result.mesh).toBeUndefined();
  });

  it("shows a model with endless layers in 3D only, because drawing it would take minutes", async () => {
    const sheet = { positions: Float32Array.of(0, 0, 0, 50, 0, 0, 0, 50, 50), indices: Uint32Array.from({ length: 30_000 * 3 }, (_, at) => at % 3) };
    const started = worked();
    const result = await analyse("layers.stl", binaryStl(sheet));
    expect(worked() - started).toBeLessThan(5_000);
    expect(result).toMatchObject({ status: "ready", meta: { model: { triangles: 30_000 } } });
    expect(result.mesh).toBeDefined();
    expect(result.thumb ?? result.view).toBeUndefined();
  }, 60_000);

  it("skips a model that is too big to preview without reading it", async () => {
    const path = save("solid huge");
    // A sparse file: the size is real, the disk space is not.
    truncateSync(path, 90 * 1024 ** 2);
    const started = worked();
    expect(await analyse("huge.STEP", "", path)).toEqual({ status: "none", meta: { error: "This file is 90 MB. Previews stop at 40 MB, but the file is stored and can be downloaded." } });
    expect(worked() - started).toBeLessThan(500);
  });

  it("reads a sliced project: print facts, shape and the slicer's own picture", async () => {
    const thumbnail = await sharp({ create: { width: 256, height: 256, channels: 4, background: "#ff8800" } }).png().toBuffer();
    const result = await analyse("lamp.gcode.3mf", zipOf(bambuFiles({ sliced: true, thumbnail })));
    expect(result.status).toBe("ready");
    expect(result.meta.slice).toMatchObject({ totalMinutes: 91, totalGrams: 42.35 });
    expect(result.meta.model).toMatchObject({ format: "3MF", parts: 2, size: { x: 40, y: 30, z: 15 } });
    expect(result.meta.error).toBeUndefined();
    const { dominant } = await sharp(result.thumb).stats();
    expect(dominant.r).toBeGreaterThan(200);
    expect(await sharp(result.view).metadata()).toMatchObject({ format: "png", width: 1280 });
    expect(decodeMesh(arrayBuffer(result.mesh!)).parts).toHaveLength(2);
  });

  it("keeps the print facts of a project whose shape is broken, and says why", async () => {
    const result = await analyse("lamp.3mf", zipOf({ ...bambuFiles({ sliced: true }), "3D/3dmodel.model": "<!DOCTYPE x><model/>" }));
    expect(result).toMatchObject({ status: "ready", meta: { slice: { totalMinutes: 91 }, error: expect.stringContaining("The 3D shape is not shown.") as string } });
    expect(result.mesh).toBeUndefined();
  });

  it.each([["cut short", zipOf(bambuFiles({ sliced: true })).subarray(0, 500)], ["not a 3MF at all", Buffer.from("hello")], ["an empty archive", zipOf({ "readme.txt": "hi" })]])("fails politely for a 3MF that is %s", async (_, bytes) => {
    const result = await analyse("part.3mf", bytes);
    expect(result.status).toBe("failed");
    expect(result.meta.error).toMatch(/^[A-Z].*\.$/u);
  });
});

it("reads a circuit board", async () => {
  const board = readFileSync(new URL("./cad/testing/synthetic-board.kicad_pcb", import.meta.url));
  const result = await analyse("driver.kicad_pcb", board);
  expect(result.status).toBe("ready");
  expect(result.meta.board?.footprints).toBeGreaterThan(0);
  expect(result.meta.model).toBeUndefined();
  expect([result.thumb, result.view, result.mesh].every((bytes) => bytes && bytes.length > 0)).toBe(true);
});

describe("pictures", () => {
  it("turns a photo the right way up and removes where it was taken", async () => {
    const photo = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#336699" } })
      .withExif({ IFD0: { Make: "DemoCam" }, IFD3: { GPSLatitude: "60/1 10/1 0/1", GPSLatitudeRef: "N" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect(await sharp(photo).metadata()).toMatchObject({ orientation: 6, exif: expect.any(Buffer) as Buffer });
    const result = await analyse("photo.jpg", photo);
    expect(result).toMatchObject({ status: "ready", meta: { image: { width: 2000, height: 3000 } } });
    const [thumb, view] = await Promise.all([sharp(result.thumb).metadata(), sharp(result.view).metadata()]);
    expect(thumb).toMatchObject({ format: "webp", width: 427, height: 640 });
    expect(view).toMatchObject({ format: "jpeg", width: 853, height: 1280 });
    expect([thumb.exif, view.exif, view.orientation]).toEqual([undefined, undefined, undefined]);
  });

  it("keeps see-through pictures see-through and does not enlarge small ones", async () => {
    const icon = await sharp({ create: { width: 48, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const result = await analyse("icon.png", icon);
    expect(await sharp(result.view).metadata()).toMatchObject({ format: "png", width: 48, height: 32, hasAlpha: true });
  });

  it("does not unpack a picture with an absurd number of pixels", async () => {
    // A valid PNG header claiming 60,000 by 60,000 pixels.
    const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: "red" } }).png().toBuffer();
    png.writeUInt32BE(60_000, 16);
    png.writeUInt32BE(60_000, 20);
    const { crc32 } = await import("node:zlib");
    png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
    expect(await analyse("bomb.png", png)).toMatchObject({ status: "none", meta: { error: expect.stringContaining("too many pixels") as string } });
  });

  it("never draws an SVG, whatever it is called", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>`;
    expect(await analyse("panel.svg", svg)).toEqual({ status: "none", meta: {} });
    const disguised = await analyse("panel.png", svg);
    expect(disguised.status).toBe("failed");
    expect(disguised.thumb).toBeUndefined();
  });

  it("explains a broken photo", async () => {
    const result = await analyse("broken.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    expect(result).toEqual({ status: "failed", meta: { error: "This picture could not be opened. Save it as a JPEG or PNG and upload that." } });
  });
});

describe("everything else", () => {
  it("reads G-code and its picture", async () => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "green" } }).png().toBuffer();
    const base64 = png.toString("base64");
    const result = await analyse("part.gcode", `; thumbnail begin 64x64 ${base64.length}\n; ${base64}\n; thumbnail end\n;TIME:600\n;Filament used: 1.5m\n;Layer height: 0.2\nG1 X1 E1\n`);
    expect(result).toMatchObject({ status: "ready", meta: { slice: { totalMinutes: 10, totalMeters: 1.5 } } });
    expect(imageTypeOf(result.thumb!)).toBe("image/webp");
    expect(await analyse("notes.nc", "nothing to see")).toEqual({ status: "none", meta: {} });
  });

  it.each([["notes.md", "one\ntwo\nthree\n", 3], ["notes.txt", "one\ntwo", 2], ["blink.ino", "void setup() {}", 1], ["config.yaml", "a: 1\r\nb: 2\r\n", 2], ["top.gbr", "G04*\nM02*\n", 2]])("counts the lines of %s", async (name, content, lines) => {
    expect(await analyse(name, content)).toEqual({ status: "ready", meta: { text: { lines } } });
  });

  it.each([["datasheet.pdf", "%PDF-1.7"], ["app.bin", "\0\x01"], ["parts.zip", "PK"], ["odd.txt", "a\0b"], ["thing.xyz", "\0"], ["panel.dxf", "0\nSECTION\n"]])("has nothing to show for %s", async (name, content) => {
    expect(await analyse(name, content)).toEqual({ status: "none", meta: {} });
  });

  it("explains an empty file", async () => {
    expect(await analyse("part.stl", "")).toEqual({ status: "failed", meta: { error: "This file is empty. Upload it again." } });
  });

  it("does not throw or show the path when the file has gone", async () => {
    const result = await analyseFile({ path: join(dir, "gone"), name: "a.stl", kind: "model", size: 10, sha256: "0".repeat(64) });
    expect(result.status).toBe("failed");
    expect(result.meta.error).not.toContain(dir);
  });
});
