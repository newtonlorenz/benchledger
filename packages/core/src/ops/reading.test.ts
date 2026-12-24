import { describe, expect, it } from "vitest";
import { workshop } from "../testing/bench.js";
import type { Workshop } from "../testing/bench.js";

const shortOf = async ({ ai }: Workshop, name: string) =>
  (await ai("get_shopping", {})).toBuy.filter((line) => line.reason === "project" && line.name === name).reduce((sum, line) => sum + line.quantity!, 0);

describe("the shopping list", () => {
  it("does not buy more when projects set aside more than there is", async () => {
    const w = await workshop();
    await w.ai("save_stock", { items: [{ name: "M3 insert", count: 5 }] });
    for (const name of ["Lamp", "Clock"]) await w.ai("save_project", { name, stage: "source", parts: [{ name: "M3 insert", quantity: 5, setAside: 5 }] });
    expect(await shortOf(w, "M3 insert")).toBe(5);
    expect((await w.ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ state: "have" });
    expect((await w.ai("get_project", { project: "Clock" })).needs[0]).toMatchObject({ state: "buy", short: 5 });
  });

  it("shares what is over from an order that was placed for one part", async () => {
    const w = await workshop();
    await w.ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "M3 insert", quantity: 4 }] });
    await w.ai("save_stock", { items: [{ name: "M3 insert", need: "L-1", count: 0 }] });
    await w.ai("save_project", { name: "Clock", stage: "source", parts: [{ name: "M3 insert", quantity: 10 }] });
    await w.ai("save_order", { supplier: "Shop", lines: [{ need: "L-1", quantity: 50 }] });
    expect(await shortOf(w, "M3 insert")).toBe(0);
    expect((await w.ai("get_project", { project: "Clock" })).needs[0]).toMatchObject({ state: "ordered" });
  });

  it("always asks for exactly what is missing, however stock, reservations and orders are spread", async () => {
    let seed = 7;
    const upTo = (most: number): number => (seed = (seed * 48_271) % 2_147_483_647) % (most + 1);
    for (let round = 0; round < 40; round += 1) {
      const w = await workshop();
      const stock = upTo(12);
      await w.ai("save_stock", { items: [{ name: "Insert", count: stock }] });
      const wanted = Array.from({ length: 1 + upTo(3) }, () => 1 + upTo(8));
      for (const [at, quantity] of wanted.entries()) await w.ai("save_project", { name: `Project ${at}`, stage: "source", parts: [{ name: "Insert", item: "I-1", quantity, setAside: upTo(quantity) }] });
      const orders = Array.from({ length: upTo(2) }, () => ({ quantity: 1 + upTo(9), need: upTo(1) ? `L-${1 + upTo(wanted.length - 1)}` : null }));
      for (const line of orders) await w.ai("save_order", { supplier: "Shop", lines: [{ item: "I-1", ...line }] });
      const sum = (parts: readonly number[]): number => parts.reduce((total, part) => total + part, 0);
      const missing = Math.max(0, sum(wanted) - stock - sum(orders.map((line) => line.quantity)));
      expect([await shortOf(w, "Insert"), { stock, wanted, orders }]).toEqual([missing, { stock, wanted, orders }]);
    }
  });

  it("buys nothing for an optional extra, and nothing because of one", async () => {
    let seed = 11;
    const upTo = (most: number): number => (seed = (seed * 48_271) % 2_147_483_647) % (most + 1);
    for (let round = 0; round < 40; round += 1) {
      const { ai } = await workshop();
      const [stock, coming] = [upTo(8), upTo(6)];
      await ai("save_stock", { items: [{ name: "Insert", count: stock }] });
      const projects = Array.from({ length: 1 + upTo(2) }, () => Array.from({ length: 1 + upTo(2) }, () => ({ quantity: 1 + upTo(5), optional: upTo(1) === 1 })));
      for (const [at, parts] of projects.entries()) await ai("save_project", { name: `Project ${at}`, stage: "source", parts: parts.map((part, n) => ({ name: `Part ${n}`, item: "I-1", ...part })) });
      if (coming) await ai("save_order", { supplier: "Shop", lines: [{ item: "I-1", need: null, quantity: coming }] });
      const needed = projects.flat().filter((part) => !part.optional).reduce((sum, part) => sum + part.quantity, 0);
      const asked = (await ai("get_shopping", {})).toBuy.filter((line) => line.reason === "project").reduce((sum, line) => sum + line.quantity!, 0);
      expect([asked, { stock, coming, projects }]).toEqual([Math.max(0, needed - stock - coming), { stock, coming, projects }]);
    }
  });

  it("shows what has to be decided first, with every offer", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "Socket", undecided: "E14 or E27?", offers: [{ supplier: "Light shop", price: 4 }, { supplier: "DIY store", price: 5 }] }, { name: "Paint", undecided: "Which red?", optional: true }] });
    expect(await ai("get_shopping", {})).toMatchObject({ toBuy: [], toDecide: [{ id: "L-1", because: "E14 or E27?", offers: [{ supplier: "Light shop" }, { supplier: "DIY store" }] }] });
    await ai("save_order", { supplier: "DIY store", lines: [{ need: "L-1", quantity: 1 }] });
    expect((await ai("get_shopping", {})).toDecide).toEqual([]);
  });
});

describe("the overview", () => {
  it("lists every project, and counts what a version taught as a lesson", async () => {
    const { ai } = await workshop();
    for (let n = 1; n <= 45; n += 1) await ai("save_project", { name: `Project ${n}` });
    await ai("save_version", { project: "Project 1", version: "v1", learned: "PETG creeps under load" });
    const overview = await ai("workshop_overview", {});
    expect(overview.projects).toHaveLength(45);
    expect(overview.counts).toMatchObject({ projects: 45, lessons: 1 });
  });

  it("keeps a parcel in sight until somebody has counted it", async () => {
    const { ai, me } = await workshop();
    await ai("save_order", { supplier: "Shop", lines: [{ name: "Ferrite bead", quantity: 10 }] });
    await ai("save_order", { order: "O-1", status: "arrived" });
    expect((await ai("workshop_overview", {})).uncounted.map((order) => order.id)).toEqual(["O-1"]);
    await me("save_stock", { items: [{ item: "Ferrite bead", count: 9 }] });
    expect((await ai("workshop_overview", {})).uncounted).toEqual([]);
  });
});

describe("old files", () => {
  it("are flagged on the steps and questions that still show them", async () => {
    const { ai } = await workshop();
    const add = async (name: string, text: string) => (await ai("add_file", { name, project: "Lamp", text })).file!.id;
    await ai("save_project", { name: "Lamp" });
    const first = await add("plan.md", "one");
    await ai("save_project", { project: "Lamp", steps: [{ title: "Drill", file: first }] });
    await ai("ask_maker", { project: "Lamp", questions: [{ title: "Does it fit?", file: first }] });
    const seen = async () => {
      const { steps, tasks } = await ai("get_project", { project: "Lamp" });
      return [steps[0]!.fileWarning, tasks[0]!.fileWarning];
    };
    expect(await seen()).toEqual([null, null]);
    await ai("save_version", { project: "Lamp", changes: "Thicker" });
    expect(await seen()).toEqual(["from v1, not the current version", "from v1, not the current version"]);
    await ai("save_version", { project: "Lamp", version: "v1", makeCurrent: true });
    const second = await add("plan.md", "two");
    // The step moves on to the new edition by itself. A question stays with what was asked about.
    expect(await seen()).toEqual([null, `${second} has replaced it`]);
  });
});

describe("recall", () => {
  it("finds lessons written with a version, and dimensions from notes, stock and parts lists", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 heat-set inserts", count: 20, specs: { pilot_hole_mm: 4 } }, { name: "Walnut board", specs: { thickness_mm: 20 } }] });
    await ai("save_project", { name: "Lamp", parts: [{ name: "Heat-set insert M4", spec: "5.6 mm hole" }, { name: "Cable", spec: "black" }] });
    await ai("save_version", { project: "Lamp", version: "v1", learned: "Inserts pull out of 3 mm walls" });
    await ai("add_notes", { notes: [{ type: "fact", title: "Hole for M3 heat-set inserts", value: "4.1", unit: "mm", basis: "measured", project: "Lamp" }, { type: "lesson", title: "Sand along the grain" }] });
    const { dimensions, learned, lessons } = await ai("recall", { query: "what hole for heat-set inserts" });
    expect(dimensions.map(({ id, value }) => [id, value])).toEqual([["N-1", "4.1 mm"], ["I-1", "pilot_hole_mm 4"], ["L-1", "5.6 mm hole"]]);
    expect(dimensions[0]).toMatchObject({ basis: "measured", projectName: "Lamp" });
    expect(learned).toEqual([{ id: "V-1", label: "v1", verdict: "untested", projectId: "P-1", projectName: "Lamp", learned: "Inserts pull out of 3 mm walls" }]);
    expect(lessons).toEqual([]);
  });

  it("takes a material as a whole word, and only from what was used", async () => {
    const { ai } = await workshop();
    await ai("save_run", { title: "Plant waterer", process: "print", outcome: "good", materials: [{ name: "PETG", amount: 1, unit: "g" }] });
    await ai("save_run", { title: "PLA test, then PETG", process: "print", outcome: "good", materials: [{ name: "PETG", amount: 1, unit: "g" }] });
    await ai("save_run", { title: "Clips", process: "print", outcome: "usable", materials: [{ name: "PLA grey", amount: 1, unit: "g" }] });
    expect((await ai("recall", { material: "PLA" })).runs.map((run) => run.title)).toEqual(["Clips"]);
  });

  it("puts a rare word above common ones", async () => {
    const { ai } = await workshop();
    for (let n = 1; n <= 6; n += 1) await ai("save_run", { title: `Print a box lid ${n}`, process: "print", outcome: "good", recipe: `Box lid ${n}` });
    await ai("save_run", { title: "Hinge", process: "print", outcome: "failed" });
    await ai("add_notes", { notes: [{ type: "lesson", title: "Set the zero and let it heat up" }] });
    expect((await ai("recall", { query: "heat-set insert" })).lessons).toHaveLength(1);
    expect((await ai("recall", { query: "heat-resistant glue" })).lessons).toEqual([]);
    const { recipes, runs } = await ai("recall", { query: "print a box hinge" });
    expect(runs.map((run) => run.title)).toEqual(["Hinge"]);
    expect(recipes).toEqual([]);
  });
});

describe("fetch", () => {
  it("opens a change by its code", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "PLA black", count: 4, location: "Dry box" }] });
    await ai("save_stock", { items: [{ item: "I-1", location: "Shelf B" }] });
    expect(await ai("fetch", { id: "a-2" })).toMatchObject({ id: "A-2", type: "activity", data: { actor: { name: "Claude Code" }, changes: ["PLA black: place Dry box, now Shelf B"] } });
    expect((await ai("fetch", { id: "A-1" })).data).toMatchObject({ changes: ["New thing in the workshop: PLA black"] });
    await expect(ai("fetch", { id: "A-99" })).rejects.toMatchObject({ code: "not_found" });
  });
});
