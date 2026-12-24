import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { Matrix4 } from "three";
import { describe, expect, it } from "vitest";
import type { MeshDocument } from "../contract/mesh.js";
import { worked } from "../testing/worked.js";
import { binaryStl } from "./cad/testing/files.js";
import { bracket, box, documentOf, enclosure, lampshade, moved, part } from "./cad/testing/shapes.js";
import { loadBoard, loadModel } from "./geometry.js";
import { meshVolumeCm3, renderMesh } from "./render.js";
import { boundsOf } from "../contract/mesh.js";

interface Pixels {
  width: number;
  height: number;
  at: (x: number, y: number) => [red: number, green: number, blue: number, alpha: number];
}

async function pixels(bytes: Uint8Array): Promise<Pixels> {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, at: (x, y) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)] as [number, number, number, number] };
}

/** The box around everything that is not see-through. */
function covered({ width, height, at }: Pixels): { left: number; top: number; right: number; bottom: number } {
  const area = { left: width, top: height, right: 0, bottom: 0 };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (at(x, y)[3] < 128) continue;
      area.left = Math.min(area.left, x);
      area.right = Math.max(area.right, x);
      area.top = Math.min(area.top, y);
      area.bottom = Math.max(area.bottom, y);
    }
  }
  return area;
}

function count({ width, height, at }: Pixels, test: (pixel: [number, number, number, number]) => boolean, from = { x: 0, y: 0 }, to = { x: width, y: height }): number {
  let total = 0;
  for (let y = from.y; y < to.y; y += 1) for (let x = from.x; x < to.x; x += 1) if (test(at(x, y))) total += 1;
  return total;
}

const boardPicture = async (change: (source: string) => string = (source) => source): Promise<MeshDocument> => {
  const source = change(await readFile(new URL("./cad/testing/synthetic-board.kicad_pcb", import.meta.url), "utf8"));
  const { parts, warnings } = await loadBoard(new TextEncoder().encode(source));
  return { parts, ...boundsOf(parts), warnings };
};

describe("renderMesh", () => {
  it("makes a see-through WebP thumbnail that fills most of its frame", async () => {
    const { thumb } = await renderMesh(enclosure());
    expect(await sharp(thumb).metadata()).toMatchObject({ format: "webp", width: 640, height: 480, hasAlpha: true });
    const picture = await pixels(thumb);
    expect(picture.at(2, 2)[3]).toBe(0);
    const { left, top, right, bottom } = covered(picture);
    const filled = Math.max((right - left) / 640, (bottom - top) / 480);
    expect(filled).toBeGreaterThan(0.82);
    expect(filled).toBeLessThan(0.9);
    // Centred, give or take a pixel or two.
    expect(Math.abs(left + right - 639)).toBeLessThan(4);
    expect(Math.abs(top + bottom - 479)).toBeLessThan(4);
  });

  it("makes one opaque PNG sheet with something in all four views", async () => {
    const { view } = await renderMesh(enclosure());
    expect(await sharp(view).metadata()).toMatchObject({ format: "png", width: 1280, height: 960 });
    const picture = await pixels(view);
    for (const [x, y] of [[0, 60], [640, 60], [0, 516], [640, 516]] as const) {
      expect(count(picture, ([red, green, blue]) => red + green + blue < 640, { x: x + 100, y }, { x: x + 540, y: y + 380 })).toBeGreaterThan(8_000);
    }
  });

  it("gives the same bytes every time", async () => {
    const [first, second] = [await renderMesh(bracket()), await renderMesh(bracket())];
    expect(Buffer.from(first.thumb).equals(second.thumb)).toBe(true);
    expect(Buffer.from(first.view).equals(second.view)).toBe(true);
  });

  it("shows the colour of each part, and dark lines on its edges", async () => {
    const { thumb } = await renderMesh(documentOf(part("red", "#c03020", box([0, 0, 0], [40, 40, 40]))));
    const picture = await pixels(thumb);
    const red = count(picture, ([r, g, b, a]) => a === 255 && r > 80 && r > g * 2 && r > b * 2);
    const dark = count(picture, ([r, g, b, a]) => a > 200 && r + g + b < 130);
    expect(red).toBeGreaterThan(50_000);
    expect(dark).toBeGreaterThan(500);
    expect(dark).toBeLessThan(8_000);
  });

  it("draws light lines on black parts, so they can still be read", async () => {
    const { thumb } = await renderMesh(documentOf(part("black", "#141416", box([0, 0, 0], [40, 40, 40]))));
    expect(count(await pixels(thumb), ([r, , , a]) => a > 200 && r > 90)).toBeGreaterThan(500);
  });

  it("looks the same when a file has its triangles inside out", async () => {
    const document = enclosure();
    const reversed = { ...document, parts: document.parts.map((entry) => ({ ...entry, indices: entry.indices.slice().reverse() })) };
    const [a, b] = [await pixels((await renderMesh(document)).thumb), await pixels((await renderMesh(reversed)).thumb)];
    let different = 0;
    for (let y = 0; y < 480; y += 1) for (let x = 0; x < 640; x += 1) if (Math.abs(a.at(x, y)[0] - b.at(x, y)[0]) > 12) different += 1;
    expect(different).toBeLessThan(640 * 480 * 0.002);
  });

  it("does not depend on where the model sits", async () => {
    const document = enclosure();
    const far = documentOf(...document.parts.map((entry) => ({ ...entry, ...moved(entry, new Matrix4().makeTranslation(1024, -2048, 512)) })));
    const { left, right } = covered(await pixels((await renderMesh(far)).thumb));
    const near = covered(await pixels((await renderMesh(document)).thumb));
    expect([left, right]).toEqual([near.left, near.right]);
  });

  it("shows the side of a board that has the components", async () => {
    const isOutline = ([r, g, b, a]: [number, number, number, number]): boolean => a > 200 && r > 170 && g > 170 && b > 160;
    const front = await boardPicture((source) => source.replace("(fp_rect (start -2 -2)", "(fp_unused (start -2 -2)"));
    const back = await boardPicture((source) => source.replace("(fp_rect (start 1 -1)", "(fp_unused (start 1 -1)").replace('"Synthetic:Resistor" (layer "F.Cu")', '"Synthetic:Resistor" (layer "B.Cu")'));
    for (const document of [front, back]) expect(count(await pixels((await renderMesh(document)).thumb), isOutline)).toBeGreaterThan(200);
  });

  it("writes component references on both sides of a board", async () => {
    const document = await boardPicture();
    const unnamed = { ...document, parts: document.parts.map((entry) => (entry.pcb ? { ...entry, pcb: { kind: entry.pcb.kind, side: entry.pcb.side } } : entry)) };
    const isLetter = ([r, g, b]: [number, number, number, number]): boolean => r === 250 && g === 249 && b === 242;
    const [named, plain] = [await pixels((await renderMesh(document)).view), await pixels((await renderMesh(unnamed)).view)];
    for (const [from, to] of [[{ x: 0, y: 0 }, { x: 640, y: 456 }], [{ x: 640, y: 456 }, { x: 1280, y: 912 }]] as const) {
      expect(count(named, isLetter, from, to)).toBeGreaterThan(80);
      expect(count(plain, isLetter, from, to)).toBe(0);
    }
  });

  it("copes with a single triangle, a dot of a part and nothing at all", async () => {
    const flat = documentOf(part("flat", "#c9cdc4", { positions: Float32Array.of(0, 0, 0, 10, 0, 0, 0, 10, 0), indices: Uint32Array.of(0, 1, 2) }));
    const speck = documentOf(part("speck", "#c9cdc4", box([5, 5, 5], [5.001, 5.001, 5.001])));
    for (const document of [flat, speck, documentOf()]) {
      const { thumb, view } = await renderMesh(document);
      expect(await sharp(thumb).metadata()).toMatchObject({ width: 640, height: 480 });
      expect(await sharp(view).metadata()).toMatchObject({ width: 1280, height: 960 });
    }
  });

  it("handles 300,000 triangles without going slow", async () => {
    const document = lampshade(150, 500);
    const start = worked();
    await renderMesh(document);
    // About half a second on a quiet laptop. The margin is for busy build machines.
    expect(worked() - start).toBeLessThan(8_000);
  });
});

describe("meshVolumeCm3", () => {
  const cube = box([100, 100, 100], [110, 120, 130]);

  it("measures closed parts, wherever they are and whichever way they face", () => {
    expect(meshVolumeCm3([part("a", "#ffffff", cube)])).toBeCloseTo(6, 5);
    expect(meshVolumeCm3([part("a", "#ffffff", cube), part("b", "#ffffff", { ...cube, indices: cube.indices.slice().reverse() })])).toBeCloseTo(12, 5);
    expect(meshVolumeCm3(bracket().parts)).toBeGreaterThan(11);
  });

  it("measures loose triangles as they come from an STL", async () => {
    expect(meshVolumeCm3((await loadModel(binaryStl(cube), "cube.stl")).parts)).toBeCloseTo(6, 5);
  });

  it("gives no number for open shapes, boards or nothing", async () => {
    expect(meshVolumeCm3([part("open", "#ffffff", { ...cube, indices: cube.indices.slice(6) })])).toBeNull();
    expect(meshVolumeCm3([part("closed", "#ffffff", cube), part("open", "#ffffff", { ...cube, indices: cube.indices.slice(6) })])).toBeNull();
    expect(meshVolumeCm3((await boardPicture()).parts)).toBeNull();
    expect(meshVolumeCm3([])).toBeNull();
  });
});
