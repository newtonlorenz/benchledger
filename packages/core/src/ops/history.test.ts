import { describe, expect, it } from "vitest";
import { CLAUDE, YOU, workshop } from "../testing/bench.js";

describe("remove and undo", () => {
  it("takes a whole project away and brings all of it back", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", parts: [{ name: "Bulb" }], tasks: [{ title: "Wire" }], checks: [{ name: "Lights" }], steps: [{ title: "Solder" }] });
    await ai("save_run", { project: "Lamp", title: "Collar" });
    await ai("add_file", { project: "Lamp", name: "a.md", text: "a" });
    const before = await ai("get_project", { project: "Lamp" });
    expect((await ai("remove", { id: "P-1" })).summary).toBe("Removed the project Lamp and everything in it");
    await expect(ai("get_project", { project: "Lamp" })).rejects.toMatchObject({ code: "not_found" });
    expect((await ai("search", { query: "bulb" })).results).toEqual([]);
    expect((await ai("undo", {})).summary).toBe("Undone: Removed the project Lamp and everything in it");
    const after = await ai("get_project", { project: "Lamp" });
    expect({ ...after, lastActivityAt: "" }).toMatchObject({ needs: [{ id: before.needs[0]!.id }], tasks: [{}], checks: [{}], steps: [{}], runs: [{}], files: [{}] });
  });

  it("falls back to the version before, but never to none", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", checks: [{ name: "Fits" }] });
    await ai("save_version", { project: "Lamp" });
    await ai("remove", { id: "V-2" });
    expect(await ai("get_project", { project: "Lamp" })).toMatchObject({ currentVersion: { label: "v1" }, checks: [{ versionId: "V-1" }] });
    await expect(ai("remove", { id: "V-1" })).rejects.toThrow(/at least one version/u);
    await expect(ai("remove", { id: "Lamp" })).rejects.toThrow(/Give the code/u);
    await expect(ai("remove", { id: "I-9" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("removes each kind of thing", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Nut", count: 1 }] });
    await ai("save_project", { name: "Lamp", parts: [{ name: "Nut" }], tasks: [{ title: "T" }], checks: [{ name: "C" }], steps: [{ title: "S" }] });
    await ai("save_order", { supplier: "Shop", lines: [{ name: "Nut" }] });
    await ai("save_run", { title: "R" });
    for (const id of ["O-1", "R-1", "T-1", "C-1", "G-1", "I-1", "L-1"]) expect((await ai("remove", { id })).removed).toBe(id);
    await expect(ai("remove", { id: "S-1" })).rejects.toMatchObject({ code: "unsupported" });
    expect(await ai("get_project", { project: "Lamp" })).toMatchObject({ needs: [], tasks: [], checks: [], steps: [] });
  });

  it("keeps a person apart from an assistant with the same name", async () => {
    const { ai, bench } = await workshop();
    await bench.run("save_stock", { items: [{ name: "Nut", count: 5 }] }, { actor: { ...CLAUDE, kind: "person" } });
    await expect(ai("undo", {})).rejects.toThrow(/not changed anything/u);
  });

  it("undoes only your own latest change by default, and can do it again", async () => {
    const { ai, me } = await workshop();
    await me("save_stock", { items: [{ name: "Nut", count: 5 }] });
    await ai("save_stock", { items: [{ name: "Bolt", count: 5 }] });
    await me("undo", {});
    expect((await ai("find_stock", {})).results[0]!.items.map((item) => item.name)).toEqual(["Bolt"]);
    expect((await me("undo", { activity: "A-3" })).summary).toMatch(/^Done again: Added Nut/u);
    expect((await ai("find_stock", {})).results[0]!.total).toBe(2);
    await expect(me("undo", { activity: "Nut" })).rejects.toThrow(/activity code/u);
    const { activity, more } = await me("list_activity", { limit: 2 });
    // The undo that was taken back itself, A-3, says nothing any more.
    expect(activity.map((entry) => entry.id)).toEqual(["A-4", "A-2"]);
    expect(more).toBe(true);
    expect((await me("list_activity", { before: "A-2" })).activity.map((entry) => entry.id)).toEqual(["A-1"]);
    // Lately shows only what still counts.
    expect((await me("workshop_overview", {})).recent.map((entry) => entry.id)).toEqual(["A-4", "A-2"]);
  });

  it("goes back and forth without getting stuck", async () => {
    const { ai } = await workshop();
    const there = async () => (await ai("find_stock", {})).results[0]!.total;
    await ai("save_stock", { items: [{ name: "Nut", count: 5 }] });
    await ai("undo", {});
    expect((await ai("undo", { activity: "A-2" })).summary).toBe("Done again: Added Nut: 5 pcs");
    expect(await there()).toBe(1);
    expect((await ai("list_activity", {})).activity.map((entry) => [entry.id, entry.undoable])).toEqual([["A-3", true], ["A-1", false]]);
    expect((await ai("undo", {})).summary).toBe("Undone: Added Nut: 5 pcs");
    expect(await there()).toBe(0);
    await expect(ai("undo", {})).rejects.toThrow(/not changed anything/u);
    expect((await ai("undo", { activity: "A-4" })).summary).toBe("Done again: Added Nut: 5 pcs");
  });

  it("does not take back a project or a version that others have added to", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Lamp", parts: [{ name: "Bulb" }] });
    await me("ask_maker", { project: "Lamp", questions: [{ title: "Which colour?" }] });
    await me("add_notes", { notes: [{ title: "Hall is dark", project: "Lamp" }] });
    await expect(ai("undo", { activity: "A-1" })).rejects.toMatchObject({
      code: "conflict", message: expect.stringMatching(/^Undo this first: .*Hall is dark.*\. It builds on this change\.$/u), details: { activity: "A-3" }
    });
    expect((await ai("get_project", { project: "Lamp" })).currentVersion!.label).toBe("v1");
    await ai("save_version", { project: "Lamp" });
    await me("save_run", { project: "Lamp", title: "Shade", outcome: "good" });
    await expect(ai("undo", { activity: "A-4" })).rejects.toThrow(/^Undo this first: Finished .+"Shade" for Lamp/u);
    await ai("save_project", { name: "Box", parts: [{ name: "Hinge" }] });
    await me("save_order", { supplier: "Shop", lines: [{ need: "L-2" }] });
    await expect(ai("undo", {})).rejects.toThrow(/^Undo this first: Ordered/u);
    await me("remove", { id: "O-1" });
    await ai("undo", {});
    await expect(ai("get_project", { project: "Box" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("records and undoes a change of settings", async () => {
    const { ai, me } = await workshop();
    await me("save_settings", { currency: "SEK" });
    await me("save_settings", { currency: "SEK" });
    await me("save_settings", { name: "Shed", about: "Metric only" });
    const { activity } = await me("list_activity", {});
    expect(activity.map(({ summary, undoable }) => [summary, undoable])).toEqual([["Changed the workshop settings", true], ["Set the currency to SEK", true]]);
    await expect(me("undo", { activity: "A-1" })).rejects.toThrow("Undo this first: Changed the workshop settings. It builds on this change.");
    await me("undo", {});
    expect(await ai("get_settings", {})).toMatchObject({ name: "My workshop", about: null, currency: "SEK" });
    await me("undo", { activity: "A-1" });
    expect((await ai("get_settings", {})).currency).toBe("EUR");
  });

  it("has nothing to undo in a new workshop", async () => {
    const { ai } = await workshop();
    await expect(ai("undo", {})).rejects.toThrow(/not changed anything/u);
  });
});

describe("undoing stock", () => {
  const spool = async (count = 1000) => {
    const bench = await workshop();
    await bench.me("save_stock", { items: [{ name: "PETG", count, unit: "g" }] });
    const now = async () => {
      const { quantity, unit, confidence, level } = (await bench.ai("get_item", { item: "PETG" })).item;
      return { quantity, unit, confidence, level };
    };
    return { ...bench, now };
  };

  it("leaves a later count alone, and says so", async () => {
    const { ai, me, now } = await spool();
    await ai("save_stock", { items: [{ item: "PETG", use: 200 }] });
    await me("save_stock", { items: [{ item: "PETG", count: 640 }] });
    const { summary } = await ai("undo", { activity: "A-2" });
    expect(summary).toBe("Undone: Used 200 g of PETG. PETG was counted after that, so its amount was left alone");
    expect(await now()).toMatchObject({ quantity: 640, confidence: "counted" });
    expect((await ai("get_item", { item: "PETG" })).events[0]).toMatchObject({ kind: "reversal", delta: 0, after: 640 });
    // A wrong count is no better than a delivery.
    await ai("save_stock", { items: [{ item: "PETG", count: 5 }] });
    await me("save_stock", { items: [{ item: "PETG", count: 700 }] });
    await ai("undo", { activity: "A-5" });
    expect((await now()).quantity).toBe(700);
  });

  it("does not hold on to a count that was itself undone", async () => {
    const { ai, now } = await spool(10);
    await ai("save_stock", { items: [{ item: "PETG", use: 3 }] });
    await ai("save_stock", { items: [{ item: "PETG", count: 50 }] });
    await ai("undo", {});
    await ai("undo", {});
    expect(await now()).toMatchObject({ quantity: 10, confidence: "counted" });
  });

  it("remembers what was undone under a count when that count is undone too", async () => {
    const { ai, now } = await spool(10);
    await ai("save_stock", { items: [{ item: "PETG", use: 3 }] });
    await ai("save_stock", { items: [{ item: "PETG", count: 50 }] });
    await ai("undo", { activity: "A-2" });
    expect((await now()).quantity).toBe(50);
    await ai("undo", { activity: "A-3" });
    expect((await now()).quantity).toBe(10);
    await ai("undo", { activity: "A-4" });
    expect((await now()).quantity).toBe(7);
  });

  it("no longer calls the amount counted once the count is taken back", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "PETG", estimate: 1000, unit: "g" }] });
    await ai("save_stock", { items: [{ item: "PETG", count: 900 }] });
    await ai("save_stock", { items: [{ item: "PETG", use: 100 }] });
    await ai("undo", { activity: "A-2" });
    expect((await ai("get_item", { item: "PETG" })).item).toMatchObject({ quantity: 900, confidence: "estimated", countedAt: null });
  });

  it("brings back the old unit, amount and level when a count changed with them", async () => {
    const { ai, now } = await workshop().then(async (bench) => {
      await bench.ai("save_stock", { items: [{ name: "PETG", count: 3, unit: "spool" }] });
      return { ...bench, now: async () => (await bench.ai("get_item", { item: "PETG" })).item };
    });
    await ai("save_stock", { items: [{ item: "PETG", unit: "g", count: 2400 }] });
    await ai("undo", {});
    expect(await now()).toMatchObject({ quantity: 3, unit: "spool", confidence: "counted" });
    await ai("undo", { activity: "A-3" });
    expect(await now()).toMatchObject({ quantity: 2400, unit: "g", confidence: "counted" });
    await ai("save_stock", { items: [{ item: "PETG", level: "low" }, { item: "PETG", count: 100 }] });
    await ai("undo", {});
    expect(await now()).toMatchObject({ quantity: 2400, unit: "g", confidence: "counted", level: null });
  });

  it("adds back the right amount after the unit changed, and refuses when there is no amount to add to", async () => {
    const { ai, now } = await workshop().then(async (bench) => {
      await bench.ai("save_stock", { items: [{ name: "PETG", count: 1, unit: "kg" }] });
      return { ...bench, now: async () => (await bench.ai("get_item", { item: "PETG" })).item };
    });
    await ai("save_stock", { items: [{ item: "PETG", use: 0.2 }] });
    await ai("save_stock", { items: [{ item: "PETG", unit: "g" }] });
    await ai("undo", { activity: "A-2" });
    expect(await now()).toMatchObject({ quantity: 1000, unit: "g" });
    await ai("save_stock", { items: [{ item: "PETG", use: 5 }] });
    await ai("save_stock", { items: [{ item: "PETG", level: "low" }] });
    await expect(ai("undo", { activity: "A-5" })).rejects.toThrow(/PETG has no exact amount any more.+Count it instead/u);
    expect(await now()).toMatchObject({ quantity: null, level: "low" });
  });

  it("puts the material of a removed run back, unless it was counted since", async () => {
    const { ai, me, now } = await spool();
    const run = { title: "A", outcome: "good" as const, materials: [{ item: "PETG", amount: 100 }] };
    await ai("save_run", run);
    await ai("save_run", run);
    expect((await ai("remove", { id: "R-2" })).summary).toBe(`Removed the run "A" and put back 100 g of PETG`);
    expect((await now()).quantity).toBe(900);
    await ai("undo", {});
    expect((await now()).quantity).toBe(800);
    await me("save_stock", { items: [{ item: "PETG", count: 640 }] });
    expect((await ai("remove", { id: "R-1" })).summary).toBe(`Removed the run "A". PETG was counted after it, so its amount was left alone`);
    expect(await now()).toMatchObject({ quantity: 640, confidence: "counted" });
  });

  it("leaves out what the runs of a removed project really used, and says so", async () => {
    const { ai, now } = await spool();
    await ai("save_project", { name: "Lamp" });
    await ai("save_run", { project: "Lamp", title: "A", outcome: "good", materials: [{ item: "PETG", amount: 100 }] });
    expect((await ai("remove", { id: "P-1" })).summary).toBe("Removed the project Lamp and everything in it. What its runs used stays out of stock");
    expect((await now()).quantity).toBe(900);
  });

  it("puts back no more than a run really took", async () => {
    const { ai, now } = await spool(50);
    await ai("save_run", { title: "A", outcome: "good", materials: [{ item: "PETG", amount: 100 }] });
    expect((await now()).quantity).toBe(0);
    await ai("remove", { id: "R-1" });
    expect((await now()).quantity).toBe(50);
  });
});

describe("repeating a request", () => {
  it("does the work once and refuses a different body under the same key", async () => {
    const { bench } = await workshop();
    const call = { actor: CLAUDE, requestId: "abc" };
    const input = { items: [{ name: "Nut", add: 5 }] };
    const [first, second] = await Promise.all([bench.run("save_stock", input, call), bench.run("save_stock", input, call)]);
    expect(second).toEqual(first);
    expect(first.saved[0]!.quantity).toBe(5);
    await expect(bench.run("save_stock", { items: [{ name: "Nut", add: 6 }] }, call)).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("looking things up", () => {
  it("opens any code and searches everything", async () => {
    const { ai, me } = await workshop();
    await me("save_settings", { name: "Shed", about: "Metric only", currency: "sek" });
    expect(await ai("get_settings", {})).toEqual({ name: "Shed", about: "Metric only", currency: "SEK", autoUseMaterial: true });
    expect((await ai("workshop_overview", {})).workshop).toEqual({ name: "Shed", about: "Metric only", currency: "SEK", empty: true });
    await ai("save_stock", { items: [{ name: "Globe bulb", count: 2, location: "Shelf A" }] });
    await ai("save_project", { name: "Globe lamp", goal: "Hall light", parts: [{ name: "Globe bulb" }], tasks: [{ title: "Order globe" }], checks: [{ name: "Lights" }], steps: [{ title: "Wire" }] });
    await ai("save_order", { supplier: "Globe shop", number: "9" });
    await ai("save_run", { project: "Globe lamp", title: "Globe top" });
    await ai("add_notes", { notes: [{ type: "decision", title: "Globe is 125 mm", project: "Globe lamp" }] });
    await ai("add_file", { project: "Globe lamp", name: "globe.md", text: "hi" });
    const { results } = await ai("search", { query: "globe", limit: 50 });
    expect(new Set(results.map((hit) => hit.type))).toEqual(new Set(["item", "project", "need", "task", "order", "run", "note", "file"]));
    expect((await ai("search", { query: "r1" })).results[0]!.id).toBe("R-1");
    expect((await ai("search", { query: "globe", types: ["run"] })).results).toHaveLength(1);
    for (const [id, type] of [["P-1", "project"], ["I-1", "item"], ["V-1", "version"], ["R-1", "run"], ["N-1", "note"], ["O-1", "order"], ["F-1", "file"], ["T-1", "task"], ["L-1", "need"], ["C-1", "check"], ["G-1", "step"]] as const) {
      const opened = await ai("fetch", { id });
      expect(opened).toMatchObject({ id, type });
      expect(opened.text).toContain(opened.title);
    }
    await expect(ai("fetch", { id: "globe" })).rejects.toThrow(/not a code/u);
    await expect(ai("fetch", { id: "S-1" })).rejects.toThrow(/Open that instead/u);
    await expect(ai("fetch", { id: "R-99" })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("telling the caller what was recorded", () => {
  it("gives the activity code of a change, and nothing for a change that changed nothing", async () => {
    const { bench } = await workshop();
    const codes: string[] = [];
    const call = { actor: YOU, recorded: (id: string) => void codes.push(id) };
    await bench.run("save_project", { name: "Desk lamp" }, call);
    await bench.run("list_projects", {}, call);
    expect(codes).toHaveLength(1);
    await bench.run("undo", { activity: codes[0]! }, { actor: YOU });
    expect((await bench.run("list_projects", {}, { actor: YOU })).projects).toHaveLength(0);
  });

  it("gives the same code again when a request is repeated", async () => {
    const { bench } = await workshop();
    const codes: string[] = [];
    const call = { actor: YOU, requestId: "once", recorded: (id: string) => void codes.push(id) };
    await Promise.all([bench.run("save_project", { name: "Lamp" }, call), bench.run("save_project", { name: "Lamp" }, call)]);
    await bench.run("save_project", { name: "Lamp" }, call);
    expect(codes).toEqual(["A-1", "A-1", "A-1"]);
  });
});
