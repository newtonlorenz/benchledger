import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BenchError } from "../contract/errors.js";
import { boundsOf } from "../contract/mesh.js";
import type { MeshPart } from "../contract/mesh.js";
import { readGlb } from "./cad/glb.js";
import { mainColor } from "./cad/step.js";
import { binaryStl, glb, textStl } from "./cad/testing/files.js";
import type { Gltf } from "./cad/testing/files.js";
import { box } from "./cad/testing/shapes.js";
import { loadBoard, loadModel } from "./geometry.js";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const testFile = (name: string): Promise<Uint8Array> => readFile(new URL(`./cad/testing/${name}`, import.meta.url));
const triangles = (parts: readonly MeshPart[]): number => parts.reduce((sum, part) => sum + part.indices.length / 3, 0);
const cube = box([0, 0, 0], [10, 20, 30]);

async function refusal(work: Promise<unknown>): Promise<BenchError> {
  const error: unknown = await work.then(() => undefined, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(BenchError);
  // People read these as they are: a full sentence, with something to do.
  expect((error as BenchError).message).toMatch(/^[A-Z][^\u2014]+\. ?[^\u2014]*\.$/u);
  return error as BenchError;
}

afterEach(() => vi.restoreAllMocks());

describe("STL", () => {
  it("reads binary and text files into the same welded part", async () => {
    for (const bytes of [binaryStl(cube), text(textStl(cube)), text(`\uFEFF\r\n${textStl(cube).replaceAll("\n", "\r\n").toUpperCase()}`)]) {
      const { parts, warnings } = await loadModel(bytes, "Spacer block.STL");
      expect(parts).toHaveLength(1);
      expect(parts[0]).toMatchObject({ id: "mesh-0", name: "Spacer block", group: "", color: "#c9cdc4" });
      expect(parts[0]!.positions).toHaveLength(8 * 3);
      expect(triangles(parts)).toBe(12);
      expect(boundsOf(parts)).toEqual({ min: [0, 0, 0], max: [10, 20, 30] });
      expect(warnings).toEqual(["STL files do not say their units. Sizes are read as millimetres."]);
    }
  });

  it("reads from the middle of a larger buffer", async () => {
    const bytes = binaryStl(cube);
    const larger = new Uint8Array(bytes.length + 20).fill(7);
    larger.set(bytes, 9);
    expect(triangles((await loadModel(larger.subarray(9, 9 + bytes.length), "a.stl")).parts)).toBe(12);
  });

  it("refuses files whose triangle count is not true", async () => {
    for (const claimed of [0, 1, 11, 13, 0xffffffff]) expect((await refusal(loadModel(binaryStl(cube, claimed), "a.stl"))).message).toMatch(/number of triangles/u);
    expect((await refusal(loadModel(binaryStl(cube).subarray(0, 400), "a.stl"))).message).toMatch(/number of triangles/u);
    expect((await refusal(loadModel(new Uint8Array(20), "a.stl"))).message).toMatch(/not a complete STL/u);
  });

  it("refuses numbers that are not sizes, and text that stops half way", async () => {
    const bad = binaryStl(cube);
    new DataView(bad.buffer).setFloat32(96, NaN, true);
    expect((await refusal(loadModel(bad, "a.stl"))).message).toMatch(/not real sizes/u);
    expect((await refusal(loadModel(text(textStl(cube).replace("vertex 0", "vertex 0,5")), "a.stl"))).message).toMatch(/not real sizes/u);
    expect((await refusal(loadModel(text(textStl(cube).slice(0, 700)), "a.stl"))).message).toMatch(/incomplete/u);
    expect((await refusal(loadModel(text("solid nothing\nendsolid nothing"), "a.stl"))).message).toMatch(/incomplete/u);
  });

  it("says when a size is unlikely", async () => {
    const tiny = await loadModel(binaryStl(box([0, 0, 0], [0.1, 0.02, 0.03])), "a.stl");
    expect(tiny.warnings.join(" ")).toMatch(/less than half a millimetre/u);
    const huge = await loadModel(binaryStl(box([0, 0, 0], [30_000, 10, 10])), "a.stl");
    expect(huge.warnings.join(" ")).toMatch(/more than 20 metres/u);
  });
});

describe("OBJ", () => {
  const square = "v 0 0 0\nv 10 0 0\nv 10 10 0\nv 0 10 0\nv 5 5 8\n";

  it("splits polygons, follows negative numbers and separates objects and groups", async () => {
    const source = `# made up\nmtllib other.mtl\n${square}o Tray\nusemtl red\nf 1/1/1 2/2/1 3/3/1 4/4/1\ng Rim\nf -5//1 -4//1 -1//1\no Lid\nf 2 3 5\n`;
    const { parts, warnings } = await loadModel(text(source), "tray.obj");
    expect(parts.map(({ name, group }) => [name, group])).toEqual([["Tray", ""], ["Rim", "Tray"], ["Lid", ""]]);
    expect(parts.map((part) => part.indices.length / 3)).toEqual([2, 1, 1]);
    expect([...parts[0]!.indices]).toEqual([0, 1, 2, 0, 2, 3]);
    expect([...parts[1]!.positions]).toEqual([0, 0, 0, 10, 0, 0, 5, 5, 8]);
    expect(new Set(parts.map((part) => part.color)).size).toBe(3);
    expect(warnings[0]).toMatch(/OBJ files do not say their units/u);
  });

  it("puts a group that is returned to back together", async () => {
    const { parts } = await loadModel(text(`${square}g a\nf 1 2 3\ng b\nf 1 2 5\ng a\nf 1 3 4\n`), "x.obj");
    expect(parts.map((part) => [part.name, part.indices.length / 3])).toEqual([["a", 2], ["b", 1]]);
  });

  it("names a plain file after itself, and joins very many groups", async () => {
    expect((await loadModel(text(`${square}f 1 2 3`), "desk_hook.obj")).parts[0]!.name).toBe("Desk hook");
    const many = Array.from({ length: 1_200 }, (_, index) => `g face${index}\nf 1 2 ${index % 2 ? 3 : 5}`).join("\n");
    const { parts, warnings } = await loadModel(text(square + many), "many.obj");
    expect(parts).toHaveLength(1);
    expect(triangles(parts)).toBe(1_200);
    expect(warnings.join(" ")).toMatch(/shown as one part/u);
  });

  it.each([
    ["a corner that does not exist", `${square}f 1 2 9`, /missing corners/u],
    ["a corner before the first", `${square}f 1 2 -6`, /missing corners/u],
    ["corner zero", `${square}f 0 1 2`, /missing corners/u],
    ["a corner that is not a number", `${square}f 1 2 x`, /missing corners/u],
    ["a face with two corners", `${square}f 1 2`, /fewer than three/u],
    ["a coordinate that is missing", "v 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3", /not real sizes/u],
    ["no faces", square, /no solid shape/u],
    ["more corners than any model needs", "v 0 0 0\n".repeat(6_000_001), /6 million corners/u]
  ])("refuses %s", async (_, source, message) => {
    expect((await refusal(loadModel(text(source), "x.obj"))).message).toMatch(message);
  });
});

describe("GLB", () => {
  it("turns metres with Y up into millimetres with Z up, and keeps placements, names and direction", async () => {
    const { parts, warnings } = await loadModel(glb(), "assembly.glb");
    expect(warnings).toEqual([]);
    expect(parts.map(({ id, name, group }) => [id, name, group])).toEqual([["node-1-0", "Base", "Enclosure"], ["node-2-0", "Lid", "Enclosure"]]);
    expect([...parts[0]!.positions]).toEqual([0, 0, 0, 1000, 0, 0, 0, 0, 1000].map((value) => value + 0));
    // Mirrored in the file, so its corners are listed the other way round to keep facing out.
    expect([...parts[1]!.positions]).toEqual([0, 0, 2000, 0, 0, 3000, -1000, 0, 2000].map((value) => value + 0));
    expect([...parts[1]!.indices]).toEqual([0, 1, 2]);
  });

  it("reads sizes no bench could hold as millimetres, and says so", async () => {
    const { parts, warnings } = await loadModel(glb((file) => { file.nodes[0]!.scale = [40, 40, 40]; }), "from-cad.glb");
    expect(boundsOf(parts)).toEqual({ min: [-40, 0, 0], max: [40, 0, 120] });
    expect(warnings).toEqual([expect.stringMatching(/read that way/u)]);
  });

  it("uses the colours in the file, converted for screens, and opens no other files", async () => {
    const { parts } = await loadModel(glb((file) => {
      file.images = [{ uri: "https://example.invalid/private.png" }];
      file.materials = [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0.2140411, 1] } }];
      file.meshes.push({ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] });
      file.nodes[1]!.mesh = 1;
    }), "parts.glb");
    expect(parts.map((part) => part.color)).toEqual(["#ff0080", "#c9cdc4"]);
  });

  it("accepts surfaces without an index list", async () => {
    expect(triangles((await loadModel(glb((file) => { delete file.meshes[0]!.primitives[0]!.indices; }), "a.glb")).parts)).toBe(2);
  });

  it("joins surfaces of one part and colour when there are too many", async () => {
    const split = (count: number): Uint8Array => glb((file) => {
      file.materials = [[1, 0, 0, 1], [0, 1, 0, 1]].map((baseColorFactor) => ({ pbrMetallicRoughness: { baseColorFactor } }));
      file.meshes[0]!.primitives = Array.from({ length: count }, (_, index) => ({ attributes: { POSITION: 0 }, indices: 1, material: index % 2 }));
    });
    const few = await loadModel(split(2), "a.glb");
    expect(few.parts.map((part) => [part.id, part.name])).toEqual([["node-1-0", "Base (1)"], ["node-1-1", "Base (2)"], ["node-2-0", "Lid (1)"], ["node-2-1", "Lid (2)"]]);
    const many = await loadModel(split(600), "a.glb");
    expect(many.parts.map((part) => [part.id, part.color])).toEqual([
      ["node-1-group-0", "#ff0000"], ["node-1-group-1", "#00ff00"], ["node-2-group-0", "#ff0000"], ["node-2-group-1", "#00ff00"]
    ]);
    expect(triangles(many.parts)).toBe(1_200);
    expect(many.warnings.join(" ")).toMatch(/are joined/u);
  });

  it("gives each surface only the corners it uses, however many they share", () => {
    const shared = glb((file) => { file.meshes[0]!.primitives = Array.from({ length: 20 }, () => ({ attributes: { POSITION: 0 }, indices: 1 })); }, undefined, 5_000);
    const { parts } = readGlb(shared);
    expect(parts).toHaveLength(40);
    expect(parts.every((part) => part.positions.length === 9)).toBe(true);
  });

  it("stops before it reads more corners than the memory has room for", async () => {
    const greedy = glb((file) => {
      const [list] = file.accessors;
      file.accessors.push(...Array.from({ length: 700 }, () => ({ ...list! })));
      file.meshes[0]!.primitives = Array.from({ length: 700 }, (_, index) => ({ attributes: { POSITION: index + 2 }, indices: 1 }));
    }, undefined, 10_000);
    expect(await refusal(loadModel(greedy, "a.glb"))).toMatchObject({ code: "too_large", message: expect.stringMatching(/6 million corners/u) as string });
  });

  it("still holds the part limit after joining", async () => {
    const crowd = glb((file) => {
      file.nodes = [{ children: Array.from({ length: 1_001 }, (_, index) => index + 1) }, ...Array.from({ length: 1_001 }, () => ({ mesh: 0 }))];
    });
    expect(await refusal(loadModel(crowd, "a.glb"))).toMatchObject({ code: "too_large", message: expect.stringMatching(/1,000 separate parts/u) as string });
  });

  it.each<[string, (file: Gltf) => void]>([
    ["shape kept in another file", (file) => { file.buffers[0]!.uri = "https://example.invalid/mesh.bin"; }],
    ["a part inside itself", (file) => { file.nodes[2]!.children = [0]; }],
    ["a part that is not there", (file) => { file.nodes[0]!.children = [9]; }],
    ["compression", (file) => { file.extensionsRequired = ["KHR_draco_mesh_compression"]; }],
    ["animation", (file) => { file.animations = [{}]; }],
    ["more corners than the file holds", (file) => { file.accessors[0]!.count = 400; }],
    ["an absurd number of corners", (file) => { file.accessors[0]!.count = 1e12; }],
    ["a negative position in the file", (file) => { file.accessors[0]!.byteOffset = -4; }],
    ["a position past the end", (file) => { file.accessors[0]!.byteOffset = 4_096; }],
    ["packed corners", (file) => { file.accessors[0]!.sparse = {}; }],
    ["lines instead of triangles", (file) => { file.meshes[0]!.primitives[0]!.mode = 1; }],
    ["a placement with too few numbers", (file) => { file.nodes[1]!.translation = [1, 2]; }],
    ["a material that cannot exist", (file) => { file.meshes[0]!.primitives[0]!.material = -1; }],
    ["no scene", (file) => { file.scenes = []; }],
    ["an older format", (file) => { file.asset.version = "1.0"; }]
  ])("refuses %s", async (_, change) => {
    await refusal(loadModel(glb(change), "bad.glb"));
  });

  it("refuses a wrong corner before it could point into a neighbouring surface", async () => {
    const bytes = glb((file) => {
      file.meshes[0]!.primitives = Array.from({ length: 700 }, () => ({ attributes: { POSITION: 0 }, indices: 1 }));
    }, (binary) => binary.setUint16(40, 3, true));
    expect((await refusal(loadModel(bytes, "a.glb"))).message).toMatch(/damaged/u);
  });

  it("refuses files that are cut short or not GLB at all", async () => {
    await refusal(loadModel(glb().subarray(0, 24), "a.glb"));
    await refusal(loadModel(glb().subarray(0, 200), "a.glb"));
    await refusal(loadModel(text("{\"asset\":{\"version\":\"2.0\"}}  "), "a.glb"));
    const garbled = glb();
    garbled.fill(0x7b, 20, 60);
    expect((await refusal(loadModel(garbled, "a.glb"))).message).toMatch(/damaged/u);
  });
});

describe("STEP", () => {
  it("reads named parts with their placements, colours and assembly", async () => {
    const { parts, warnings } = await loadModel(await testFile("synthetic-assembly.step"), "synthetic-assembly.step");
    expect(parts.map(({ name, group, color }) => [name, group, color])).toEqual([
      ["Base", "Synthetic enclosure", "#40594d"],
      ["Lid", "Synthetic enclosure", "#d9cca6"]
    ]);
    const { min, max } = boundsOf(parts);
    expect([min[2], max[2]]).toEqual([expect.closeTo(-2), expect.closeTo(15)]);
    expect(parts.map((part) => part.positions.length / 3)).toEqual([8, 8]);
    expect(warnings).toEqual(["Curves are simplified for viewing. Measure fits in your CAD program."]);
  });

  it("shows a painted part in the colour that covers most of it", () => {
    const [red, blue] = [[1, 0, 0], [0, 0, 1]];
    const faces = (...colors: unknown[]): { first: number; last: number; color: unknown }[] => colors.map((color, index) => ({ first: index * 2, last: index * 2 + 1, color }));
    expect(mainColor({ color: red })).toBe("#ff0000");
    expect(mainColor({ color: red, brep_faces: faces(null, null, blue) })).toBe("#ff0000");
    expect(mainColor({ color: red, brep_faces: faces(blue, blue, null) })).toBe("#0000ff");
    expect(mainColor({ color: red, brep_faces: faces(blue, null) })).toBe("#ff0000");
    expect(mainColor({ color: undefined, brep_faces: faces(null, blue, blue) })).toBe("#0000ff");
    expect(mainColor({ color: undefined, brep_faces: faces(null, null) })).toBeNull();
  });

  it("uses the file name when the CAD program wrote only placeholders", async () => {
    const source = new TextDecoder().decode(await testFile("synthetic-assembly.step"))
      .replaceAll("Synthetic enclosure", "Open CASCADE STEP translator 7.9")
      .replaceAll("'Base'", "'Open CASCADE STEP translator 7.9 1'")
      .replaceAll("'Lid'", "'Open CASCADE STEP translator 7.9 2'");
    const { parts } = await loadModel(text(source), "DEMO_R03_01_cover_single.stp");
    expect(parts.map(({ name, group }) => [name, group])).toEqual([["Cover (1)", "Cover"], ["Cover (2)", "Cover"]]);
  });

  it("refuses damaged files without printing any of them", async () => {
    // Anything printed could end up in a log, or in the middle of a conversation over standard output.
    const printed = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error"), vi.spyOn(process.stdout, "write")];
    const source = new TextDecoder().decode(await testFile("synthetic-assembly.step"));
    await refusal(loadModel(text("ISO-10303-21; this is not a model"), "a.step"));
    await refusal(loadModel(text(source.slice(0, 9_000)), "a.step"));
    for (const spy of printed) expect(spy).not.toHaveBeenCalled();
  });
});

describe("choosing a reader", () => {
  it("explains what it can read", async () => {
    expect(await refusal(loadModel(text("x = cube(10)"), "model.py"))).toMatchObject({ code: "unsupported", message: expect.stringMatching(/STL, STEP, GLB and OBJ/u) as string });
    expect((await refusal(loadModel(text("{}"), "model.gltf"))).message).toMatch(/\.glb instead/u);
    await refusal(loadModel(text("x"), "no-extension"));
    await refusal(loadModel(new Uint8Array(), "empty.stl"));
    await refusal(loadBoard(new Uint8Array()));
  });

  it("refuses more than 100 MB before reading any of it", async () => {
    expect((await refusal(loadModel(new Uint8Array(100 * 1024 * 1024 + 1), "a.stl"))).code).toBe("too_large");
  });
});
