import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync } from "fflate";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boundsOf } from "../contract/index.js";
import type { MeshPart } from "../contract/index.js";
import { MODEL_SETTINGS, PROJECT_SETTINGS, SLICE_INFO, bambuFiles, boxMesh, modelXml, zipOf } from "./testing/archives.js";
import { read3mf } from "./threemf.js";
import type { ThreeMf } from "./threemf.js";

let dir: string;
let picture: Uint8Array;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bench-3mf-"));
  picture = await sharp({ create: { width: 64, height: 64, channels: 4, background: "teal" } }).png().toBuffer();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function read(files: Record<string, string | Uint8Array> | Uint8Array): Promise<ThreeMf> {
  const path = join(dir, `${Math.random()}.3mf`);
  writeFileSync(path, files instanceof Uint8Array ? files : zipOf(files));
  return read3mf(path);
}

const plain = (resources: string, build: string, options?: Parameters<typeof modelXml>[2]): Record<string, string> => ({ "3D/3dmodel.model": modelXml(resources, build, options) });
const sizeOf = (parts: readonly MeshPart[]): number[] => {
  const { min, max } = boundsOf(parts);
  return max.map((value, axis) => Math.round((value - min[axis as 0]) * 1000) / 1000);
};
/** Positive when the triangles face outwards. */
function signedVolume({ positions, indices }: MeshPart): number {
  let total = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => positions.subarray(indices[at + corner]! * 3, indices[at + corner]! * 3 + 3)) as [Float32Array, Float32Array, Float32Array];
    total += a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!);
  }
  return total / 6;
}

describe("a sliced Bambu Studio project", () => {
  it("gives the time, material, settings, picture and parts", async () => {
    const { slice, thumbnail, parts, warnings } = await read(bambuFiles({ sliced: true, thumbnail: picture }));
    expect(warnings).toEqual([]);
    expect(slice).toEqual({
      slicer: "Bambu Studio 02.09.01.70", printer: "Bambu Lab H2D", nozzle: "0.4 mm", layerHeight: 0.2, plateType: "Textured PEI Plate", material: "PLA, PETG", supports: true,
      totalMinutes: 91, totalGrams: 42.35, totalMeters: 14,
      plates: [{
        index: 1, name: "Shades", minutes: 91, grams: 42.35, objects: ["Lamp"],
        filaments: [{ type: "PLA", color: "#ffffff", grams: 31.35, meters: 10.5 }, { type: "PETG", color: "#112233", grams: 11, meters: 3.5 }]
      }],
      settings: {
        profile: "0.20mm Demo", filament_profile: "Demo PLA / Demo PETG", nozzle_c: "220 / 250", bed_c: 70, first_layer_mm: 0.25, wall_loops: 3, top_layers: 5, bottom_layers: 4,
        infill_percent: 15, infill_pattern: "gyroid", outer_wall_mm_s: 150, max_flow_mm3_s: "21 / 8", fan_max_percent: "100 / 40", brim: "auto brim", seam: "aligned"
      }
    });
    expect(Buffer.from(thumbnail!)).toEqual(Buffer.from(picture));
    // The modifier is a setting, not a thing that gets printed.
    expect(parts.map(({ name, group, color }) => ({ name, group, color }))).toEqual([{ name: "Lamp & base", group: "Lamp", color: "#ffffff" }, { name: "Lamp ring", group: "Lamp", color: "#112233" }]);
    expect(boundsOf(parts)).toEqual({ min: [100, 50, 0], max: [140, 80, 15] });
  });

  it("uses the bed and layer height of the plate, not the project default", async () => {
    const { slice } = await read({ ...bambuFiles({ sliced: true }), "Metadata/plate_1.json": JSON.stringify({ bed_type: "hot_plate", bbox_objects: [{ name: "Lamp", layer_height: 0.11999999731779099 }] }) });
    expect(slice).toMatchObject({ layerHeight: 0.12, plateType: "High Temp Plate", settings: { bed_c: 75 } });
  });

  it("adds up several plates in order and leaves unknown numbers empty", async () => {
    const plate = (index: number, facts: string): string => `<plate><metadata key="index" value="${index}"/>${facts}</plate>`;
    const { slice, parts } = await read({
      ...bambuFiles({ sliced: true }),
      "Metadata/slice_info.config": `<config>${plate(2, `<metadata key="prediction" value="600"/><metadata key="weight" value="5.5"/><filament id="2" type="PETG" color="#112233" used_m="1.5" used_g="5.5"/>`)}${plate(1, `<metadata key="prediction" value="0"/><metadata key="weight" value=""/>`)}</config>`,
      "Metadata/model_settings.config": MODEL_SETTINGS.replace("</config>", `<plate><metadata key="plater_id" value="2"/><metadata key="plater_name" value=""/></plate></config>`)
    });
    expect(slice?.plates).toEqual([
      { index: 1, name: "Shades", minutes: null, grams: null, filaments: [], objects: [] },
      { index: 2, name: null, minutes: 10, grams: 5.5, filaments: [{ type: "PETG", color: "#112233", grams: 5.5, meters: 1.5 }], objects: [] }
    ]);
    expect(slice).toMatchObject({ totalMinutes: 10, totalGrams: 5.5, totalMeters: 1.5, material: "PETG" });
    expect(parts[0]?.group).toBe("Shades / Lamp");
  });

  it("knows a plate was sliced even without a summary", async () => {
    const files = bambuFiles({ sliced: true });
    delete files["Metadata/slice_info.config"];
    const { slice } = await read(files);
    expect(slice).toMatchObject({ totalMinutes: null, totalGrams: null, plates: [{ index: 1, name: "Shades", minutes: null, grams: null, filaments: [], objects: [] }] });
  });
});

describe("a project that is not sliced", () => {
  it("keeps the settings and invents no numbers", async () => {
    const { slice, thumbnail } = await read(bambuFiles({ sliced: false }));
    expect(slice).toMatchObject({ printer: "Bambu Lab H2D", material: "PLA, PETG", supports: false, totalMinutes: null, totalGrams: null, totalMeters: null, plates: [], settings: { wall_loops: 3 } });
    expect(thumbnail).toBeNull();
  });

  it("reads a PrusaSlicer project", async () => {
    const { slice, thumbnail, parts } = await read({
      ...plain(`<object id="1" type="model">${boxMesh(10, 10, 10)}</object>`, `<item objectid="1"/>`, { application: "PrusaSlicer-2.8.0" }),
      "Metadata/Slic3r_PE.config": "; layer_height = 0.15\n; printer_model = MK4\n; filament_type = PETG\n; temperature = 240\n; bed_temperature = 85\n; nozzle_diameter = 0.4\n; perimeters = 2\n",
      "Metadata/thumbnail.png": picture
    });
    expect(slice).toMatchObject({ slicer: "PrusaSlicer 2.8.0", printer: "MK4", layerHeight: 0.15, nozzle: "0.4 mm", material: "PETG", plates: [], totalMinutes: null, settings: { nozzle_c: 240, bed_c: 85, wall_loops: 2 } });
    expect(thumbnail).toHaveLength(picture.length);
    expect(parts).toHaveLength(1);
  });

  it("does not guess between filaments when nothing says which is used", async () => {
    const files = bambuFiles({ sliced: false });
    delete files["Metadata/model_settings.config"];
    const { slice } = await read(files);
    expect(slice?.settings.nozzle_c).toBe("220 / 250 / 230");
  });
});

describe("shapes", () => {
  it("reads a plain 3MF with no slicer data", async () => {
    const { slice, thumbnail, parts, warnings } = await read(plain(`<object id="1" name="Spacer" type="model">${boxMesh(10, 20, 30)}</object>`, `<item objectid="1"/>`));
    expect({ slice, thumbnail, warnings }).toEqual({ slice: null, thumbnail: null, warnings: [] });
    expect(parts).toMatchObject([{ id: "part-1", name: "Spacer", group: "" }]);
    expect(parts[0]!.indices).toHaveLength(36);
    expect(sizeOf(parts)).toEqual([10, 20, 30]);
  });

  it.each([["inch", 25.4], ["meter", 1000], ["micron", 0.001], ["centimeter", 10], ["foot", 304.8]])("converts %s, including where parts are placed", async (unit, scale) => {
    const { parts } = await read(plain(`<object id="1" type="model">${boxMesh(2, 2, 2)}</object>`, `<item objectid="1" transform="1 0 0 0 1 0 0 0 1 3 0 0"/>`, { unit }));
    expect(boundsOf(parts).min[0]).toBeCloseTo(3 * scale, 3);
    expect(boundsOf(parts).max[0]).toBeCloseTo(5 * scale, 3);
  });

  it("applies the inner transform first, then the outer one", async () => {
    const { parts } = await read(plain(
      `<object id="1" type="model">${boxMesh(1, 2, 3)}</object><object id="2" type="model"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 10 0 0"/></components></object>`,
      // A quarter turn about Z takes X to Y.
      `<item objectid="2" transform="0 1 0 -1 0 0 0 0 1 100 0 0"/>`
    ));
    expect(boundsOf(parts)).toEqual({ min: [98, 10, 0], max: [100, 11, 3] });
  });

  it("keeps a mirrored part facing outwards", async () => {
    const { parts } = await read(plain(`<object id="1" type="model">${boxMesh(2, 3, 4)}</object>`, `<item objectid="1"/><item objectid="1" transform="-1 0 0 0 1 0 0 0 1 0 0 0"/>`));
    expect(parts.map((part) => Math.round(signedVolume(part)))).toEqual([24, 24]);
  });

  it("takes colours from materials, colour groups and triangles", async () => {
    const { parts } = await read(plain(
      `<basematerials id="5"><base name="Red" displaycolor="#FF0000"/><base name="Blue" displaycolor="#0000FFFF"/></basematerials><m:colorgroup id="6"><m:color color="#00FF00FF"/></m:colorgroup>
       <object id="1" pid="5" pindex="1" type="model">${boxMesh(1, 1, 1)}</object><object id="2" type="model">${boxMesh(1, 1, 1, `pid="6" p1="0"`)}</object><object id="3" pid="99" pindex="4" type="model">${boxMesh(1, 1, 1)}</object>`,
      `<item objectid="1"/><item objectid="2"/><item objectid="3"/>`
    ));
    expect(parts.map((part) => part.color)).toEqual(["#0000ff", "#00ff00", expect.stringMatching(/^#[0-9a-f]{6}$/u)]);
  });

  it("follows the package link when the model has another name", async () => {
    const { parts } = await read({
      "_rels/.rels": `<Relationships><Relationship Target="/3D/shape.model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
      "3D/shape.model": modelXml(`<object id="1" type="model">${boxMesh(1, 1, 1)}</object>`, `<item objectid="1"/>`)
    });
    expect(parts).toHaveLength(1);
  });

  it("skips parts that are not printed and says when some are missing", async () => {
    const { parts, warnings } = await read(plain(`<object id="1" type="model">${boxMesh(1, 1, 1)}</object>`, `<item objectid="1"/><item objectid="1" printable="0"/><item objectid="7"/><item objectid="1" p:path="/3D/gone.model"/>`));
    expect(parts).toHaveLength(1);
    expect(warnings).toEqual(["Some parts of this 3MF are missing, so they are not shown."]);
  });

  it("says that slicer cut-outs are not shown", async () => {
    const { warnings } = await read({ ...bambuFiles({ sliced: false }), "Metadata/model_settings.config": MODEL_SETTINGS.replace("modifier_part", "negative_part") });
    expect(warnings).toEqual(["Holes that the slicer adds itself are not shown."]);
  });

  it("is fine without any shape", async () => {
    const { parts, warnings, slice } = await read({ "Metadata/slice_info.config": SLICE_INFO });
    expect({ parts, warnings }).toEqual({ parts: [], warnings: [] });
    expect(slice?.totalMinutes).toBe(91);
  });
});

describe("hostile and broken files", () => {
  const withModel = (model: string | Uint8Array): Record<string, string | Uint8Array> => ({ ...bambuFiles({ sliced: true, thumbnail: picture }), "3D/3dmodel.model": model });

  it.each([
    ["a document type", `<!DOCTYPE model [<!ENTITY x SYSTEM "file:///etc/passwd">]>${modelXml("", "")}`, "document type"],
    ["broken text", "<model><resources>", "not written correctly"],
    ["a loop", modelXml(`<object id="1" type="model"><components><component objectid="1"/></components></object>`, `<item objectid="1"/>`), "repeats its parts too many times"],
    ["runaway copies", modelXml(
      `<object id="0" type="model">${boxMesh(1, 1, 1)}</object>${Array.from({ length: 12 }, (_, level) => `<object id="${level + 1}" type="model"><components>${`<component objectid="${level}"/>`.repeat(10)}</components></object>`).join("")}`,
      `<item objectid="12"/>`
    ), "more than 1,000 separate parts"],
    ["corners nobody uses, copied over and over", modelXml(
      `<object id="1" type="model"><mesh><vertices>${`<vertex x="1" y="0" z="0"/>`.repeat(30_000)}</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>`,
      `<item objectid="1"/>`.repeat(240)
    ), "more than 6 million corners"],
    ["a missing corner", modelXml(`<object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>`, `<item objectid="1"/>`), "missing corners"],
    ["a corner that is not a number", modelXml(`<object id="1" type="model">${boxMesh(1, 1, 1).replace(`v1="0"`, `v1="zero"`)}</object>`, `<item objectid="1"/>`), "missing corners"],
    ["a size that is not a number", modelXml(`<object id="1" type="model">${boxMesh(1, 1, 1).replace(`x="0"`, `x="wide"`)}</object>`, `<item objectid="1"/>`), "not real sizes"],
    ["a nonsense position", modelXml(`<object id="1" type="model">${boxMesh(1, 1, 1)}</object>`, `<item objectid="1" transform="1 2 3"/>`), "makes no sense"],
    ["an unknown unit", modelXml("", "", { unit: "furlong" }), "millimetres"]
  ])("keeps the print facts when the shape has %s", async (_, model, reason) => {
    const { slice, thumbnail, parts, warnings } = await read(withModel(model));
    expect(parts).toEqual([]);
    expect(warnings).toEqual([expect.stringMatching(new RegExp(`^The 3D shape is not shown\\. .*${reason}`, "u"))]);
    expect(slice?.totalMinutes).toBe(91);
    expect(thumbnail).not.toBeNull();
  });

  it("leaves a bomb unopened and still reads the rest", async () => {
    const files = { ...bambuFiles({ sliced: true }), "Metadata/plate_1.png": new Uint8Array(15 * 1024 ** 2) };
    const encoded = Object.fromEntries(Object.entries(files).map(([name, data]) => [name, typeof data === "string" ? Buffer.from(data) : data]));
    const { slice, thumbnail, parts, warnings } = await read(zipSync(encoded, { level: 9 }));
    expect(thumbnail).toBeNull();
    expect(warnings).toEqual([expect.stringMatching(/^The preview picture could not be read\. .*far more than it should/u)]);
    expect(parts).toHaveLength(2);
    expect(slice?.totalGrams).toBe(42.35);
  });

  it("explains settings it cannot read", async () => {
    const { slice, warnings } = await read({ ...bambuFiles({ sliced: true }), "Metadata/project_settings.config": "{ broken", "Metadata/plate_1.json": "[" });
    expect(warnings).toEqual(["The slicer settings could not be read. Open it in your slicer and save it again."]);
    expect(slice).toMatchObject({ totalMinutes: 91, printer: null, settings: {} });
  });

  it("ignores a preview that is not a picture", async () => {
    expect((await read(bambuFiles({ sliced: true, thumbnail: Buffer.from("<svg onload='x'/>") }))).thumbnail).toBeNull();
  });

  it("survives settings of the wrong shape", async () => {
    const { slice } = await read({ ...bambuFiles({ sliced: true }), "Metadata/project_settings.config": JSON.stringify({ ...PROJECT_SETTINGS, wall_loops: { a: 1 }, nozzle_temperature: [null, {}], filament_type: 7 }) });
    expect(slice?.settings).not.toHaveProperty("wall_loops");
    expect((await read({ ...bambuFiles({ sliced: true }), "Metadata/project_settings.config": "null" })).slice?.printer).toBeNull();
  });

  it("refuses a file that was cut short", async () => {
    const whole = zipOf(bambuFiles({ sliced: true }));
    await expect(read(whole.subarray(0, whole.length - 400))).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("incomplete or damaged") as string });
  });
});
