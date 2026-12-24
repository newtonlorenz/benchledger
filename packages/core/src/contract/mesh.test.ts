import { describe, expect, it } from "vitest";
import { boundsOf, decodeMesh, encodeMesh } from "./mesh.js";
import type { MeshDocument, MeshPart } from "./mesh.js";

const triangle = (id: string, name = id): MeshPart => ({
  id, name, group: "Box", color: "#c9cdc4", positions: Float32Array.of(0, 0, 0, 10.5, 0, 0, 0, 7, -2), indices: Uint32Array.of(0, 1, 2)
});
const wrap = (...parts: MeshPart[]): MeshDocument => ({ parts, ...boundsOf(parts), warnings: [] });
const buffer = (document: MeshDocument): ArrayBuffer => encodeMesh(document).buffer as ArrayBuffer;

describe("geometry on the wire", () => {
  it("comes back exactly as it was sent", () => {
    const board: MeshPart = { ...triangle("pcb-pads-0-top", "R1 front pads"), pcb: { kind: "copper", side: "top", reference: "R1", value: "10k" } };
    const document = { ...wrap(triangle("base"), board), warnings: ["Sizes are read as millimetres."] };
    expect(decodeMesh(buffer(document))).toEqual(document);
  });

  it("keeps numbers aligned whatever the length of the names", () => {
    for (const name of ["a", "ab", "abc", "abcd", "Kåpa 3 µm ✓", "\"quoted\"\n{}"]) {
      const [part] = decodeMesh(buffer(wrap(triangle("one", name)))).parts;
      expect(part).toEqual(triangle("one", name));
      expect(part!.positions.byteOffset % 4).toBe(0);
    }
  });

  it("sends only the part of a larger buffer that belongs to the mesh", () => {
    const shared = Float32Array.of(99, 99, 99, 0, 0, 0, 10.5, 0, 0, 0, 7, -2, 99, 99, 99);
    const indices = Uint32Array.of(9, 0, 1, 2, 9).subarray(1, 4);
    const decoded = decodeMesh(buffer(wrap({ ...triangle("slice"), positions: shared.subarray(3, 12), indices })));
    expect(decoded.parts[0]).toEqual(triangle("slice"));
  });

  it("carries a file with no parts", () => {
    expect(decodeMesh(buffer(wrap()))).toEqual({ parts: [], min: [0, 0, 0], max: [0, 0, 0], warnings: [] });
  });

  it("refuses bytes that are something else, cut short or tampered with", () => {
    const good = buffer(wrap(triangle("base")));
    expect(() => decodeMesh(new ArrayBuffer(0))).toThrow();
    expect(() => decodeMesh(new ArrayBuffer(64))).toThrow(/not BenchLedger geometry/u);
    expect(() => decodeMesh(new TextEncoder().encode("solid a text file").buffer)).toThrow(/not BenchLedger geometry/u);
    expect(() => decodeMesh(good.slice(0, 6))).toThrow();
    expect(() => decodeMesh(good.slice(0, 40))).toThrow();
    expect(() => decodeMesh(good.slice(0, good.byteLength - 4))).toThrow();
    const lying = good.slice(0);
    new DataView(lying).setUint32(4, 0xfffffff0, true);
    expect(() => decodeMesh(lying)).toThrow();
  });
});

describe("boundsOf", () => {
  it("covers every part", () => {
    const other = { positions: Float32Array.of(-5, 1, 1, 0, 0, 40, 0, 0, 0) };
    expect(boundsOf([triangle("a"), other])).toEqual({ min: [-5, 0, -2], max: [10.5, 7, 40] });
  });
});
