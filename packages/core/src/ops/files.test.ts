import { describe, expect, it } from "vitest";
import type { Run } from "../contract/index.js";
import { YOU, workshop } from "../testing/bench.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** Another picture each time, as far as anybody can tell. */
const picture = (text: string): Uint8Array => Buffer.concat([PNG, bytes(text)]);

describe("files", () => {
  it("keeps editions, points everything at the newest, and brings the old one back when it is removed", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    const first = (await ai("add_file", { project: "Lamp", name: "notes.md", text: "one" })).file!;
    expect(first).toMatchObject({ id: "F-1", kind: "document", edition: 1, versionId: "V-1", size: 3 });
    await ai("save_project", { project: "Lamp", steps: [{ title: "Read", file: "notes.md" }] });
    const same = (await ai("add_file", { project: "Lamp", name: "notes.md", text: "one" })).file!;
    expect(same.id).toBe("F-1");
    const second = (await ai("add_file", { project: "Lamp", name: "Notes.md", text: "two" })).file!;
    expect(second).toMatchObject({ id: "F-2", edition: 2 });
    let detail = await ai("get_project", { project: "Lamp" });
    expect(detail.files.map(({ id, replacedBy }) => [id, replacedBy])).toEqual([["F-2", null], ["F-1", "F-2"]]);
    expect(detail.steps[0]!.fileId).toBe("F-2");
    expect(await ai("read_file", { file: "notes.md" })).toMatchObject({ text: "two", truncated: false });
    await ai("remove", { id: "F-2" });
    detail = await ai("get_project", { project: "Lamp" });
    expect(detail.files.map(({ id, replacedBy }) => [id, replacedBy])).toEqual([["F-1", null]]);
    expect(detail.steps[0]!.fileId).toBe("F-1");
  });

  it("numbers one more picture of the same name instead of hiding the first, and knows one it has", async () => {
    const { bench, ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    const add = (text: string, name = "Wiring.jpg") => bench.addFile(bytes(text), { name, project: "Lamp", another: true }, YOU);
    expect(await add("one")).toMatchObject({ name: "Wiring.jpg", edition: 1 });
    expect(await add("two")).toMatchObject({ name: "Wiring 2.jpg", edition: 1 });
    expect(await add("three", "wiring.jpg")).toMatchObject({ name: "wiring 3.jpg", edition: 1 });
    // Sent once more after the connection was lost: it had arrived already.
    expect((await add("two")).id).toBe("F-2");
    expect((await ai("get_project", { project: "Lamp" })).files.map(({ replacedBy }) => replacedBy)).toEqual([null, null, null]);
  });

  it("starts a fresh file for a new version", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("add_file", { project: "Lamp", name: "lid.scad", text: "cube(1);" });
    await ai("save_version", { project: "Lamp" });
    expect((await ai("add_file", { project: "Lamp", name: "lid.scad", text: "cube(2);" })).file).toMatchObject({ edition: 1, versionId: "V-2" });
    expect((await ai("get_project", { project: "Lamp" })).files.every((file) => file.replacedBy === null)).toBe(true);
  });

  it("uses pictures as photos and as the first cover", async () => {
    const { ai, bench } = await workshop();
    await ai("save_stock", { items: [{ name: "Nut" }] });
    await ai("save_project", { name: "Lamp" });
    await ai("save_run", { project: "Lamp", title: "Collar" });
    const photo = await bench.addFile(PNG, { name: "IMG 1.png", item: "Nut" }, YOU);
    expect((await ai("get_item", { item: "Nut" })).item.photoId).toBe(photo.id);
    const onRun = await bench.addFile(PNG, { name: "result.png", run: "R-1" }, YOU);
    expect(onRun).toMatchObject({ projectId: "P-1", runId: "R-1", versionId: "V-1" });
    const detail = await ai("get_project", { project: "Lamp" });
    expect(detail.coverId).toBe(onRun.id);
    expect(detail.runs[0]).toMatchObject({ photoIds: [onRun.id], thumbId: onRun.id });
    await ai("remove", { id: onRun.id });
    expect(await ai("get_project", { project: "Lamp" })).toMatchObject({ coverId: null, runs: [{ photoIds: [] }] });
  });

  it("shows a better picture of the same name in the place of the old one, and the old one again when that goes", async () => {
    const { ai, bench } = await workshop();
    await ai("save_stock", { items: [{ name: "Drill" }, { name: "Drill, borrowed" }] });
    await ai("save_run", { title: "Collar" });
    const add = (name: string, text: string, place: object = { item: "Drill" }) => bench.addFile(picture(text), { name, ...place }, YOU);
    const photos = async (item = "Drill") => (await ai("get_item", { item })).item.photoIds;
    const onRun = async () => ((await ai("fetch", { id: "R-1" })).data as Run).photoIds;
    await add("drill.png", "blurred");
    await add("label.png", "label");
    await ai("save_stock", { items: [{ item: "Drill, borrowed", photo: "F-1" }] });
    await add("drill.png", "sharp");
    expect(await photos()).toEqual(["F-3", "F-2"]);
    expect((await ai("find_stock", { queries: ["drill"] })).results[0]!.items.map((item) => item.photoId)).toEqual(["F-3", "F-3"]);
    await ai("remove", { id: "F-3" });
    expect([await photos(), await photos("Drill, borrowed")]).toEqual([["F-1", "F-2"], ["F-1"]]);
    await ai("undo", {});
    expect([await photos(), await photos("Drill, borrowed")]).toEqual([["F-3", "F-2"], ["F-3"]]);
    await add("result.png", "dark", { run: "R-1" });
    await add("result.png", "light", { run: "R-1" });
    expect(await onRun()).toEqual(["F-5"]);
    // What another print looked like stays what it was, whatever happens to a file somewhere else.
    await ai("save_run", { run: "R-1", photos: ["F-5", "F-2"] });
    await add("label.png", "new label");
    expect(await onRun()).toEqual(["F-5", "F-2"]);
    expect(await photos()).toEqual(["F-3", "F-6"]);
  });

  it("shows a photo again that was taken off and is sent once more", async () => {
    const { ai, bench } = await workshop();
    await ai("save_stock", { items: [{ name: "Drill" }] });
    const add = () => bench.addFile(picture("one"), { name: "drill.png", item: "Drill", another: true }, YOU);
    await add();
    await ai("save_stock", { items: [{ item: "Drill", photo: null }] });
    expect((await add()).id).toBe("F-1");
    expect((await ai("get_item", { item: "Drill" })).item.photoIds).toEqual(["F-1"]);
  });

  it("does not stand in the way of undoing the print or the build it shows", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Pump", count: 1 }] });
    await ai("save_project", { name: "Waterer", parts: [{ name: "Pump", setAside: 1 }] });
    const pump = async () => (await ai("get_item", { item: "Pump" })).item;
    await me("save_run", { project: "Waterer", process: "assemble", outcome: "usable", materials: [{ item: "Pump", amount: 1 }] });
    const last = async () => (await ai("list_activity", { limit: 1 })).activity[0]!.id;
    const saved = await last();
    await me("add_file", { run: "R-1", name: "built.png", base64: PNG.toString("base64") });
    await me("undo", { activity: saved });
    expect(await pump()).toMatchObject({ quantity: 1, setAside: 1 });
    // The picture itself was not what anybody took back.
    expect(await ai("get_project", { project: "Waterer" })).toMatchObject({ runs: [], files: [{ name: "built.png", runId: null }] });
    await me("undo", { activity: await last() });
    expect((await ai("get_project", { project: "Waterer" })).runs).toMatchObject([{ photoIds: ["F-1"] }]);
    expect(await pump()).toMatchObject({ quantity: 0, setAside: 0 });
  });

  it("hands out upload links that work once and then expire", async () => {
    const { ai, bench, later } = await workshop();
    await ai("save_project", { name: "Lamp" });
    const { file, upload } = await ai("add_file", { project: "Lamp", name: "Kate's lid.stl" });
    expect(file).toBeNull();
    expect(upload!.curl).toBe(`curl --fail-with-body -T 'Kate'\\''s lid.stl' '${upload!.url}'`);
    const ticket = upload!.url.split("/").at(-1)!;
    expect(bench.uploadTicket(ticket).name).toBe("Kate's lid.stl");
    const source = async function* () {
      yield bytes("solid a\nendsolid a\n");
    };
    const saved = await bench.completeUpload(ticket, source());
    expect(saved).toMatchObject({ name: "Kate's lid.stl", projectId: "P-1", kind: "model", author: { name: "Claude Code" } });
    await expect(bench.completeUpload(ticket, source())).rejects.toThrow(/already been used/u);
    const late = (await ai("add_file", { name: "x.txt" })).upload!.url.split("/").at(-1)!;
    later(31);
    expect(() => bench.uploadTicket(late)).toThrow(/expired/u);
    expect(() => bench.uploadTicket("nope")).toThrow(/not valid/u);
    // Only a fingerprint of the ticket is stored.
    expect(JSON.stringify(bench.store.db.all("SELECT * FROM uploads"))).not.toContain(late);
  });

  it("reads text, not binaries, and cuts long files politely", async () => {
    const { ai } = await workshop();
    await ai("add_file", { name: "long.txt", text: "é".repeat(500) });
    expect(await ai("read_file", { file: "long.txt", maxChars: 100 })).toMatchObject({ text: "é".repeat(100), truncated: true });
    await ai("add_file", { name: "blob.dat", base64: Buffer.from([1, 0, 2]).toString("base64") });
    expect((await ai("read_file", { file: "blob.dat" })).text).toBeNull();
    await expect(ai("add_file", { name: "a", base64: "%%%" })).rejects.toThrow(/not valid base64/u);
    await expect(ai("add_file", { name: "a", base64: "AA==", text: "b" })).rejects.toThrow(/not both/u);
  });

  it("takes a photo along when it belongs to something else, and keeps a file for every version", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("save_stock", { items: [{ name: "Black PETG" }, { name: "White PLA" }] });
    await ai("add_file", { item: "Black PETG", name: "spool.png", base64: PNG.toString("base64") });
    await ai("save_file", { file: "F-1", item: "White PLA" });
    const photos = async (item: string) => (await ai("get_item", { item })).item.photoIds;
    expect([await photos("Black PETG"), await photos("White PLA")]).toEqual([[], ["F-1"]]);
    const { file } = await ai("add_file", { project: "Lamp", version: null, name: "datasheet.txt", text: "12 V" });
    expect(file).toMatchObject({ projectId: "P-1", versionId: null });
  });

  it("moves and renames files", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("save_project", { name: "Box" });
    await ai("add_file", { project: "Lamp", name: "../../etc/lid.png", base64: PNG.toString("base64") });
    const { file } = await ai("save_file", { file: "lid.png", project: "Box", name: "Lid photo.png", note: "From above" });
    expect(file).toMatchObject({ name: "Lid photo.png", projectId: "P-2", versionId: "V-2", note: "From above" });
    expect((await ai("get_project", { project: "Lamp" })).coverId).toBeNull();
    expect((await ai("save_file", { file: "F-1", project: null })).file).toMatchObject({ projectId: null, versionId: null });
    await expect(ai("save_file", { file: "F-1", version: "v1" })).rejects.toThrow(/which project/u);
  });
});

describe("file names", () => {
  it("mean the current version's file when two versions have the same one", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Hook" });
    await ai("add_file", { project: "Hook", name: "hook.md", text: "one" });
    await ai("save_version", { project: "Hook", changes: "Thicker" });
    await ai("add_file", { project: "Hook", name: "hook.md", text: "two" });
    expect((await ai("read_file", { file: "hook.md" })).text).toBe("two");
    // Two projects may both have one. Then only the code will do.
    await ai("save_project", { name: "Shelf" });
    await ai("add_file", { project: "Shelf", name: "hook.md", text: "three" });
    await expect(ai("read_file", { file: "hook.md" })).rejects.toMatchObject({ code: "ambiguous" });
  });

  it("say what a file is, also after it was renamed", async () => {
    const { ai, me } = await workshop();
    const { file } = await ai("add_file", { name: "shade.txt", text: "solid shade" });
    expect((await me("save_file", { file: file!.id, name: "shade.stl" })).file).toMatchObject({ kind: "model", mediaType: "model/stl" });
    expect((await me("save_file", { file: file!.id, name: "Shade v2.stl", kind: "drawing" })).file).toMatchObject({ kind: "drawing", mediaType: "model/stl" });
  });
});
