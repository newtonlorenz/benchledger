import { expect, it } from "vitest";
import { workshop } from "../testing/bench.js";

it("finds the middle of a word, says what things are, and puts places first", async () => {
  const { ai } = await workshop();
  await ai("save_stock", { items: [{ name: "Superglue", estimate: 2, unit: "tube", location: "Drawer 2" }, { name: "M3 nut", count: 84, location: "Drawer 10" }, { name: "Hex key", kind: "tool", location: "Drawer 2" }, { name: "Felt", level: "low" }] });
  await ai("save_project", { name: "Bike light mount", stage: "make", parts: [{ name: "M3 nut", quantity: 2 }] });
  const find = async (query: string) => ai("search", { query });
  expect((await find("glue")).results).toMatchObject([{ title: "Superglue", about: "About 2 tubes, Drawer 2" }]);
  expect((await find("m3 nut")).results.map(({ type, about }) => [type, about])).toEqual(expect.arrayContaining([["item", "84 pcs, Drawer 10"], ["need", "Needed for Bike light mount"]]));
  expect((await find("felt")).results[0]!.about).toBe("Low, no place yet");
  expect((await find("bike")).results[0]).toMatchObject({ type: "project", about: "Project, making" });
  expect((await find("drawer")).places).toEqual([{ name: "Drawer 2", count: 2 }, { name: "Drawer 10", count: 1 }]);
  expect((await find("drawer 2")).places).toEqual([{ name: "Drawer 2", count: 2 }]);
  expect((await ai("search", { query: "drawer 2", types: ["project"] })).places).toEqual([]);
  await ai("save_stock", { items: [{ name: "Label clips, 24 pieces", location: "Drawer 3" }, { name: "IRLZ44N transistor", count: 0 }] });
  expect((await find("drawer 2")).results.map(({ title }) => title).sort()).toEqual(["Hex key", "Superglue"]);
  expect((await find("irlz4")).results).toMatchObject([{ title: "IRLZ44N transistor", about: "None left, no place yet" }]);
  expect(await find("nothing like it")).toEqual({ results: [], places: [] });
});

it("puts what goes by the name before what only mentions it", async () => {
  const { ai } = await workshop();
  await ai("save_stock", { items: [{ name: "M3 x 10 screws", count: 40, location: "Drawer 1" }, { name: "Hex key 2 mm", kind: "tool", location: "Drawer 7" }] });
  await ai("save_project", { name: "Plant waterer", stage: "make", parts: [{ name: "M3 x 10 screws", quantity: 4 }] });
  await ai("add_file", { project: "P-1", name: "plant-waterer.ino", text: "void loop() {}", note: "Waters in short bursts." });
  await ai("add_notes", { notes: [{ title: "Drawer 1 sticks", project: "P-1" }] });
  const titles = async (query: string) => (await ai("search", { query })).results.map(({ type, title }) => `${type} ${title}`);
  expect((await titles("m3 x 10"))[0]).toBe("item M3 x 10 screws");
  expect(await titles("plant waterer")).toEqual(["project Plant waterer", "file plant-waterer.ino"]);
  expect((await ai("search", { query: "waterer.ino" })).results[0]!.about).toBe("Waters in short bursts, Plant waterer");
  // Somebody who names a drawer wants to know what is in it, and nothing else.
  expect(await titles("drawer 1")).toEqual(["item M3 x 10 screws"]);
  expect(await titles("drawer 1 sticks")).toEqual(["note Drawer 1 sticks"]);
});

it("shows only what is in a place that is called exactly that", async () => {
  const { ai } = await workshop();
  await ai("save_stock", { items: [{ name: "Inserts", location: "Drawer 2" }, { name: "GT2 belt, 6 mm", location: "Drawer 4" }, { name: "End mill, 2 flutes", location: "Drawer 8" }, { name: "Label clips for drawer 2", location: "Shelf B" }, { name: "Clamp", location: "Cabinet B, drawer 2" }] });
  await ai("save_project", { name: "Shelf B" });
  const titles = async (query: string) => (await ai("search", { query })).results.map(({ title }) => title).sort();
  expect(await titles("Drawer 2")).toEqual(["Clamp", "Inserts"]);
  // Something with that very name is still found.
  expect(await titles("shelf b")).toEqual(["Label clips for drawer 2", "Shelf B"]);
  expect(await titles("drawer")).toEqual(expect.arrayContaining(["Inserts", "GT2 belt, 6 mm", "Label clips for drawer 2"]));
});

it("takes a number that finds nothing for the start of a longer one", async () => {
  const { ai } = await workshop();
  await ai("save_stock", { items: [{ name: "M3 x 10 screws", count: 40 }, { name: "M3 x 16 screws", count: 12 }, { name: "Something with 1 leg" }] });
  const titles = async (query: string) => (await ai("search", { query })).results.map(({ title }) => title).sort();
  expect(await titles("m3 x 1")).toEqual(["M3 x 10 screws", "M3 x 16 screws"]);
  expect(await titles("m3 x 10")).toEqual(["M3 x 10 screws"]);
});

it("says when nothing is called that and these only come close", async () => {
  const { ai } = await workshop();
  await ai("save_stock", { items: [{ name: "Wood screws 4 x 30", count: 80 }, { name: "Hex key 4 mm", kind: "tool" }] });
  expect(await ai("search", { query: "drywall screws" })).toMatchObject({ results: [{ title: "Wood screws 4 x 30" }], closest: true });
  for (const query of ["wood screws", "screw", "hex", "nothing like it"]) expect(await ai("search", { query })).not.toHaveProperty("closest");
});

it("leaves out what shares only a number or a unit, and says when something is still to buy", async () => {
  const { ai } = await workshop();
  await ai("save_stock", { items: [{ name: "Drill bit 2.5 mm", kind: "tool" }, { name: "Cable tie 2.5 mm", count: 100, location: "Drawer 3" }, { name: "Hex key 4 mm", kind: "tool", location: "Drawer 7" }, { name: "Drill press", kind: "machine" }, { name: "Desoldering braid", want: 1 }, { name: "M3 screw", notes: "Takes a hex key, which came with it." }, { name: "M3 cap screw", specs: { drive: "hex 2.5" } }] });
  const find = async (query: string) => (await ai("search", { query })).results.map(({ title, about }) => [title, about]);
  expect(await find("2.5 mm hex key")).toEqual([["Hex key 4 mm", "Tool, Drawer 7"]]);
  expect(await find("2.5 mm sprocket")).toEqual([]);
  expect((await find("2.5 mm")).map(([title]) => title).sort()).toEqual(["Cable tie 2.5 mm", "Drill bit 2.5 mm"]);
  expect(await find("drill")).toEqual(expect.arrayContaining([["Drill bit 2.5 mm", "Tool, no place yet"], ["Drill press", "Machine"]]));
  expect(await find("braid")).toEqual([["Desoldering braid", "To buy"]]);
});
