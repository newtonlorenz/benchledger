import { describe, expect, it, vi } from "vitest";
import type { FileMeta, OpInput } from "../contract/index.js";
import type { Workshop } from "../testing/bench.js";
import { workshop } from "../testing/bench.js";

async function printing(): Promise<Workshop> {
  const w = await workshop();
  await w.ai("save_stock", { items: [
    { name: "Black PETG", kind: "material", unit: "g", count: 500, lowAt: 100 }, { name: "White PLA", kind: "material", unit: "g", count: 300 },
    { name: "H2D", machine: { type: "3d_printer", loaded: [{ slot: "AMS 1", item: "Black PETG", color: "#101010" }, { slot: "AMS 2", item: "White PLA", color: "#ffffff" }] } }
  ] });
  await w.ai("save_project", { name: "Lamp", parts: [{ name: "Black PETG", quantity: 200, setAside: 200 }] });
  return w;
}
const quantity = async (w: Workshop, item: string) => (await w.ai("get_item", { item })).item.quantity;

describe("save_run", () => {
  it("plans, starts and finishes, and takes the material out of stock once", async () => {
    const w = await printing();
    const planned = await w.ai("save_run", { project: "Lamp", title: "Collar", machine: "H2D", materials: [{ item: "Black PETG", amount: 120 }], estimateMinutes: 90 });
    expect(planned.run).toMatchObject({ id: "R-1", status: "planned", process: "print", versionLabel: "v1", machineName: "H2D", stockTaken: false });
    const started = await w.ai("save_run", { run: "R-1", status: "running" });
    expect(started.notes).toEqual(["Lamp is now in the making stage."]);
    expect((await w.ai("workshop_overview", {})).machines[0]!.busyWith).toBe("Collar");
    w.later(95);
    const done = await w.me("save_run", { run: "R-1", outcome: "good", note: "Clean", recipe: "PETG collar", settings: { nozzle_c: 245 } });
    expect(done.run).toMatchObject({ status: "done", outcome: "good", stockTaken: true, settings: { nozzle_c: 245 } });
    expect(await quantity(w, "Black PETG")).toBe(380);
    expect((await w.ai("get_project", { project: "Lamp" })).needs[0]!.setAside).toBe(80);
    await w.ai("save_run", { run: "R-1", note: "Clean, a little stringing", problems: ["stringing"] });
    expect(await quantity(w, "Black PETG")).toBe(380);
    // Correcting the amount moves only the difference.
    await w.ai("save_run", { run: "R-1", materials: [{ item: "Black PETG", amount: 100 }] });
    expect(await quantity(w, "Black PETG")).toBe(400);
    const { machines } = await w.ai("list_machines", {});
    expect(machines[0]!.stats).toMatchObject({ total: 1, good: 1, failed: 0, minutes: 95 });
    expect(machines[0]!.recipes.map((run) => run.recipe)).toEqual(["PETG collar"]);
    const summaries = (await w.ai("list_activity", { project: "Lamp" })).activity.map((entry) => entry.summary);
    expect(summaries).toContain(`Finished print "Collar" for Lamp: good`);
  });

  it("ends a run when it was due, not when somebody came to look", async () => {
    const w = await printing();
    await w.ai("save_run", { title: "Overnight", machine: "H2D", status: "running", estimateMinutes: 66 });
    const { startedAt } = (await w.ai("fetch", { id: "R-1" })).data as { startedAt: string };
    w.later(9 * 60);
    const { run } = await w.me("save_run", { run: "R-1", outcome: "good" });
    expect(Date.parse(run.endedAt!) - Date.parse(startedAt)).toBe(66 * 60_000);
  });

  it("forgets a setting sent as null, and frees the part a stand-in was used for", async () => {
    const w = await printing();
    await w.ai("save_stock", { items: [{ name: "Grey PETG", kind: "material", unit: "g", count: 300 }, { name: "Blue PETG", kind: "material", unit: "g", count: 300 }] });
    await w.ai("save_project", { name: "Box", parts: [{ name: "Shell", quantity: 100, unit: "g", item: "Grey PETG", alternatives: ["Blue PETG"], setAside: 100 }] });
    await w.ai("save_run", { project: "Box", title: "Shell", settings: { nozzle_c: 240, fan: "off" }, materials: [{ item: "Blue PETG", amount: 100 }] });
    const { run } = await w.ai("save_run", { run: "R-1", outcome: "good", settings: { fan: null } });
    expect(run.settings).toEqual({ nozzle_c: 240 });
    expect((await w.ai("get_project", { project: "Box" })).needs[0]!.setAside).toBe(0);
    expect(await quantity(w, "Grey PETG")).toBe(300);
  });

  it("puts everything back when finishing is undone", async () => {
    const w = await printing();
    await w.ai("save_run", { project: "Lamp", title: "Collar", outcome: "failed", materials: [{ item: "Black PETG", amount: 120 }] });
    expect(await quantity(w, "Black PETG")).toBe(380);
    await w.ai("undo", {});
    expect(await quantity(w, "Black PETG")).toBe(500);
    const detail = await w.ai("get_project", { project: "Lamp" });
    expect(detail).toMatchObject({ stage: "design", runs: [], needs: [{ setAside: 200 }] });
  });

  it.each([["count", "counted"], ["estimate", "estimated"]] as const)("leaves the stock as it was seen after the run, by a later %s", async (look, word) => {
    const alone = `Black PETG was ${word} later, so its stock was left alone.`;
    const changes: Omit<OpInput<"save_run">, "run">[] = [{ status: "cancelled" }, { takeStock: false }, { materials: [{ item: "Black PETG", amount: 60 }] }, { materials: [{ item: "Black PETG", amount: 160 }] }];
    for (const change of changes) {
      const w = await printing();
      await w.ai("save_run", { title: "Collar", outcome: "good", materials: [{ item: "Black PETG", amount: 100 }] });
      w.later(5);
      await w.me("save_stock", { items: [{ item: "Black PETG", [look]: 340 }] });
      w.later(5);
      expect((await w.ai("save_run", { run: "Collar", ...change })).notes, JSON.stringify(change)).toContain(alone);
      expect(await quantity(w, "Black PETG"), JSON.stringify(change)).toBe(340);
    }
    // Also when the run is written down only afterwards.
    const w = await printing();
    w.later(60);
    await w.me("save_stock", { items: [{ item: "Black PETG", [look]: 340 }] });
    const late = await w.ai("save_run", { title: "Collar", outcome: "good", endedAt: "2026-12-01T09:30:00Z", materials: [{ item: "Black PETG", amount: 100 }] });
    expect(late).toMatchObject({ run: { stockTaken: false }, notes: [alone] });
    expect(await quantity(w, "Black PETG")).toBe(340);
  });

  it("moves only what it used after the last look when a run goes on and is finished again", async () => {
    const w = await printing();
    const petg = () => quantity(w, "Black PETG");
    await w.ai("save_run", { title: "Collar", outcome: "good", materials: [{ item: "Black PETG", amount: 100 }] });
    w.later(5);
    await w.me("save_stock", { items: [{ item: "Black PETG", count: 340 }] });
    w.later(5);
    await w.me("save_run", { run: "Collar", status: "running" });
    expect(await petg()).toBe(340);
    w.later(60);
    // It printed on after the count, so this time it is taken.
    await w.me("save_run", { run: "Collar", outcome: "good" });
    expect(await petg()).toBe(240);
    await w.ai("save_run", { run: "Collar", materials: [{ item: "Black PETG", amount: 60 }] });
    expect(await petg()).toBe(280);
    // What it took before the count is in the count already.
    expect((await w.ai("remove", { id: "R-1" })).summary).toContain("put back 60 g of Black PETG");
    expect(await petg()).toBe(340);
  });

  it("leaves stock alone when asked, when it was counted later, or when units do not match", async () => {
    const w = await printing();
    const off = await w.ai("save_run", { title: "A", outcome: "good", takeStock: false, materials: [{ item: "Black PETG", amount: 50 }] });
    expect(off.run.stockTaken).toBe(false);
    const old = await w.ai("save_run", { title: "B", outcome: "good", endedAt: "2026-11-02", materials: [{ item: "Black PETG", amount: 50 }] });
    expect(old).toMatchObject({ run: { stockTaken: false }, notes: ["Black PETG was counted later, so its stock was left alone."] });
    const odd = await w.ai("save_run", { title: "C", outcome: "good", materials: [{ item: "Black PETG", amount: 2, unit: "m" }] });
    expect(odd.notes[0]).toBe("Black PETG is kept in g, so 2 m was not taken out of stock.");
    await w.me("save_settings", { autoUseMaterial: false });
    expect((await w.ai("save_run", { title: "D", outcome: "good", materials: [{ item: "Black PETG", amount: 50 }] })).run.stockTaken).toBe(false);
    expect(await quantity(w, "Black PETG")).toBe(500);
    const low = await w.ai("save_run", { title: "E", outcome: "good", takeStock: true, materials: [{ item: "Black PETG", amount: 450 }] });
    expect(low.notes).toEqual(["Black PETG: 450 g used, 50 g left, which is low."]);
  });

  it("never puts back more than it took", async () => {
    const w = await printing();
    await w.me("save_stock", { items: [{ item: "Black PETG", count: 50 }] });
    const run = async (input: { status?: "cancelled"; amount?: number }) => (await w.ai("save_run", { run: "R-1", ...(input.status ? { status: input.status } : { materials: [{ item: "Black PETG", amount: input.amount! }] }) })).notes;
    expect((await w.ai("save_run", { title: "Lid", outcome: "good", materials: [{ item: "Black PETG", amount: 100 }] })).notes).toEqual(["This used 50 g more Black PETG than was on record. It now shows none left and needs a count."]);
    expect(await run({ amount: 60 })).toEqual([]);
    expect(await quantity(w, "Black PETG")).toBe(0);
    expect(await run({ amount: 30 })).toEqual(["Black PETG: 20 g put back, 20 g left, which is low."]);
    expect(await run({ status: "cancelled" })).toEqual(["Black PETG: 30 g put back, 50 g left, which is low."]);
    expect(await quantity(w, "Black PETG")).toBe(50);
    await w.ai("save_run", { run: "R-1", status: "done" });
    expect(await quantity(w, "Black PETG")).toBe(20);
    await w.ai("undo", {});
    await w.ai("save_run", { run: "R-1", status: "done" });
    expect(await quantity(w, "Black PETG")).toBe(20);
  });

  it("leaves an amount alone that was counted after the run, also when the run is corrected or cancelled", async () => {
    const w = await printing();
    await w.ai("save_run", { title: "Lid", outcome: "good", materials: [{ item: "Black PETG", amount: 100 }] });
    w.later(60);
    await w.me("save_stock", { items: [{ item: "Black PETG", count: 340 }] });
    const left = ["Black PETG was counted later, so its stock was left alone."];
    expect((await w.ai("save_run", { run: "R-1", materials: [{ item: "Black PETG", amount: 140 }] })).notes).toEqual(left);
    expect((await w.ai("save_run", { run: "R-1", note: "A little stringing" })).notes).toEqual([]);
    expect((await w.ai("save_run", { run: "R-1", status: "cancelled" })).notes).toEqual(left);
    expect(await quantity(w, "Black PETG")).toBe(340);
  });

  it("says what it did to stock, and when an amount or a match is missing", async () => {
    const w = await printing();
    const first = await w.ai("save_run", { title: "Lid", outcome: "good", materials: [{ item: "Black PETG", amount: 95 }] });
    expect(first.notes).toEqual(["Black PETG: 95 g used, 405 g left."]);
    expect((await w.ai("save_run", { run: "R-1", materials: [{ item: "Black PETG", amount: 82 }] })).notes).toEqual(["Black PETG: 13 g put back, 418 g left."]);
    const none = await w.ai("save_run", { title: "Clip", outcome: "good", materials: [{ item: "White PLA" }] });
    expect(none).toMatchObject({ run: { stockTaken: false }, notes: ["Nothing was taken out of stock for White PLA, because no amount was given. Send the amount, or attach the sliced file."] });
    expect((await w.ai("save_run", { run: "R-2", note: "Fits" })).notes).toEqual([]);
    await w.ai("save_stock", { items: [{ name: "PETG-CF grey", kind: "material", unit: "g", count: 1000 }] });
    const near = await w.ai("save_run", { title: "Arm", outcome: "good", materials: [{ name: "Grey PETG", amount: 100 }] });
    expect(near.run).toMatchObject({ stockTaken: false, materials: [{ itemId: null, name: "Grey PETG" }] });
    expect(near.notes).toEqual([`"Grey PETG" is not linked to stock, so nothing was taken for it. If it is PETG-CF grey (I-4), send item: "I-4".`]);
    expect(await quantity(w, "PETG-CF grey")).toBe(1000);
  });

  it("moves the project to making only when a run of the current version starts or finishes", async () => {
    const w = await printing();
    const stage = async () => (await w.ai("get_project", { project: "Lamp" })).stage;
    await w.ai("save_run", { project: "Lamp", title: "Collar", outcome: "good", materials: [{ item: "Black PETG", amount: 95 }] });
    expect(await stage()).toBe("make");
    await w.ai("save_version", { project: "Lamp", changes: "Tighter" });
    expect((await w.ai("save_run", { run: "R-1", materials: [{ item: "Black PETG", amount: 82 }] })).notes).toEqual(["Black PETG: 13 g put back, 418 g left."]);
    await w.ai("save_run", { project: "Lamp", version: "v1", title: "One more of the old one", outcome: "good" });
    expect(await stage()).toBe("design");
    await w.ai("save_run", { project: "Lamp", title: "Collar v2", outcome: "good" });
    expect(await stage()).toBe("make");
  });

  it("keeps how long it really took, and does not call a late note a print of a minute", async () => {
    const w = await printing();
    const minutes = async () => (await w.ai("list_machines", {})).machines[0]!.stats.minutes;
    const said = await w.ai("save_run", { title: "Lid", machine: "H2D", outcome: "good", minutes: 220, startedAt: "2026-12-01T08:00Z", endedAt: "2026-12-01T09:00Z" });
    expect(said.run).toMatchObject({ minutes: 220, startedAt: "2026-12-01T08:00:00.000Z" });
    expect(await minutes()).toBe(220);
    await w.ai("save_run", { title: "Hook", machine: "H2D", status: "running", estimateMinutes: 90 });
    const late = await w.ai("save_run", { run: "R-2", outcome: "good" });
    expect(late.run.minutes).toBeNull();
    expect(await minutes()).toBe(310);
  });

  it("compares moments, whatever way a date is written", async () => {
    const w = await printing();
    const used = async (input: { startedAt?: string; endedAt?: string }) => {
      const before = await quantity(w, "Black PETG");
      const { run } = await w.ai("save_run", { title: "Lid", outcome: "good", materials: [{ item: "Black PETG", amount: 10 }], ...input });
      return [run.endedAt, before! - (await quantity(w, "Black PETG"))!];
    };
    // Counted at 09:00Z on 1 December.
    expect(await used({ endedAt: "2026-12-01" })).toEqual(["2026-12-01", 10]);
    expect(await used({ endedAt: "2026-11-30" })).toEqual(["2026-11-30", 0]);
    expect(await used({ endedAt: "2026-12-01T02:00-08:00" })).toEqual(["2026-12-01T10:00:00.000Z", 10]);
    expect(await used({ endedAt: "2026-12-01T13:30+05:30" })).toEqual(["2026-12-01T08:00:00.000Z", 0]);
    await w.ai("save_run", { title: "Vase", status: "running", startedAt: "2026-12-01", estimateMinutes: 120, materials: [{ item: "Black PETG", amount: 10 }] });
    w.later(600);
    expect(Date.parse((await w.ai("save_run", { run: "R-5", outcome: "good" })).run.endedAt!)).toBeGreaterThan(Date.parse("2026-12-01T19:00Z"));
    expect(await quantity(w, "Black PETG")).toBe(470);
    for (const endedAt of ["2026-02-31", "2026-13-45", "2026-12-01T25:00"]) await expect(w.ai("save_run", { title: "x", endedAt })).rejects.toThrow(/no such date/u);
  });

  it("fills itself in from a sliced file and what is loaded", async () => {
    const w = await printing();
    const { file } = await w.ai("add_file", { project: "Lamp", name: "Collar plate.gcode.3mf", base64: Buffer.from("not really a zip").toString("base64") });
    const slice: FileMeta["slice"] = {
      slicer: "Bambu Studio", printer: "Bambu Lab H2D", nozzle: "0.4", layerHeight: 0.2, plateType: "Textured PEI", material: "PETG", supports: false, totalMinutes: 84, totalGrams: 61.5, totalMeters: 20,
      plates: [{ index: 1, name: null, minutes: 84, grams: 61.5, objects: ["Collar"], filaments: [{ type: "PETG", color: "#101010FF", grams: 60, meters: 19 }, { type: "PLA", color: "#FFFFFF", grams: 1.5, meters: 1 }] }],
      settings: { nozzle_c: 245 }
    };
    w.bench.store.db.run("INSERT OR REPLACE INTO file_analysis (sha256, status, meta, hasThumb, viewable, analyser, at) VALUES (?, 'ready', ?, 1, 0, 1, '')", [file!.sha256, JSON.stringify({ slice })]);
    const { run } = await w.ai("save_run", { project: "Lamp", machine: "H2D", file: file!.id, settings: { nozzle_c: 250 } });
    expect(run).toMatchObject({
      title: "Collar plate", process: "print", estimateMinutes: 84, fileId: file!.id, thumbId: file!.id,
      settings: { nozzle: "0.4", layer_height_mm: 0.2, plate: "Textured PEI", supports: "no", nozzle_c: 250, sliced_for: "Bambu Lab H2D" },
      materials: [{ itemId: "I-1", name: "Black PETG", amount: 60, unit: "g" }, { itemId: "I-2", name: "White PLA", amount: 1.5, unit: "g" }]
    });
    expect((await w.ai("save_run", { file: file!.id, materials: [{ item: "Black PETG" }] })).run.materials).toEqual([{ itemId: "I-1", name: "Black PETG", amount: 61.5, unit: "g" }]);

    // What the slice says is in grams, whatever unit the line asks for.
    const inKilos = await w.ai("save_run", { file: file!.id, materials: [{ item: "Black PETG", unit: "kg" }], outcome: "good" });
    expect(inKilos.run.materials).toEqual([{ itemId: "I-1", name: "Black PETG", amount: 0.0615, unit: "kg" }]);
    expect(await quantity(w, "Black PETG")).toBe(438.5);
    const inMeters = await w.ai("save_run", { file: file!.id, materials: [{ item: "White PLA", amount: 2, unit: "m" }, { item: "Black PETG", unit: "m" }] });
    expect(inMeters.run.materials).toMatchObject([{ amount: 2, unit: "m" }, { amount: 1.5, unit: "g" }]);
  });

  it("says when a slow computer has not read the file yet, and fills the gaps the next time", async () => {
    const w = await printing();
    const { file } = await w.ai("add_file", { project: "Lamp", name: "Collar.gcode.3mf", base64: Buffer.from("not really a zip").toString("base64") });
    const reading = (status: string, meta: FileMeta): unknown =>
      w.bench.store.db.run("INSERT OR REPLACE INTO file_analysis (sha256, status, meta, hasThumb, viewable, analyser, at) VALUES (?, ?, ?, 0, 0, 1, '')", [file!.sha256, status, JSON.stringify(meta)]);
    const slow = async (input: Parameters<typeof w.ai<"save_run">>[1]) => {
      reading("pending", {});
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const saving = w.ai("save_run", { project: "Lamp", machine: "H2D", file: file!.id, ...input });
        await vi.advanceTimersByTimeAsync(8000);
        return await saving;
      } finally {
        vi.useRealTimers();
        const plate = { index: 1, name: null, minutes: 84, grams: 60, objects: [], filaments: [{ type: "PETG", color: "#101010FF", grams: 60, meters: 19 }] };
        reading("ready", { slice: { slicer: null, printer: null, nozzle: "0.4", layerHeight: 0.2, plateType: null, material: "PETG", supports: null, totalMinutes: 84, totalGrams: 60, totalMeters: 19, plates: [plate], settings: { nozzle_c: 245 } } });
      }
    };
    const unread = "Collar.gcode.3mf is still being read, so its time, grams and settings are missing here for now. Send the run again with this file in a moment";

    const started = await slow({ title: "Collar", status: "running", settings: { nozzle_c: 250 } });
    expect(started.run).toMatchObject({ estimateMinutes: null, materials: [] });
    expect(started.notes).toContain(`${unread}.`);
    const done = await w.me("save_run", { run: "Collar", outcome: "good" });
    expect(done.run).toMatchObject({ estimateMinutes: 84, stockTaken: true, materials: [{ name: "Black PETG", amount: 60 }], settings: { nozzle_c: 250, layer_height_mm: 0.2 } });
    expect(await quantity(w, "Black PETG")).toBe(440);

    // It is over already, so nothing leaves the stock behind anybody's back.
    const over = await slow({ title: "Second collar", outcome: "good" });
    expect(over.notes).toContain(`${unread}, and takeStock: true if the material should come off stock.`);
    const noted = await w.ai("save_run", { run: "Second collar", note: "Clean" });
    expect(noted.run).toMatchObject({ estimateMinutes: 84, stockTaken: false, materials: [{ name: "Black PETG", amount: 60 }] });
    expect(noted.notes).toEqual(["These materials were not taken out of stock. Send takeStock: true if they should be."]);
    expect(await quantity(w, "Black PETG")).toBe(440);
  });

  it("judges the version in the same change, and keeps the words as what it taught", async () => {
    const w = await printing();
    const { run, notes } = await w.me("save_run", { project: "Lamp", title: "Collar", outcome: "usable", verdict: "needs_work", note: "The arm is weak" });
    expect(run).toMatchObject({ outcome: "usable", versionLabel: "v1" });
    expect(notes[0]).toBe("v1 needs work.");
    const lamp = async () => (await w.ai("get_project", { project: "Lamp" })).allVersions[0]!;
    expect(await lamp()).toMatchObject({ verdict: "needs_work", learned: "The arm is weak" });
    expect((await w.ai("list_activity", { limit: 1 })).activity[0]!.summary).toBe(`Finished run "Collar" for Lamp: usable, and v1 needs work`);
    // One thing was said, so one Undo takes it back.
    await w.me("undo", {});
    expect(await lamp()).toMatchObject({ verdict: "untested", learned: null });
    // What somebody wrote before stays, and what worked is no lesson by itself.
    await w.ai("save_version", { project: "Lamp", version: "v1", learned: "Glue holds" });
    await w.me("save_run", { project: "Lamp", title: "Collar", outcome: "failed", verdict: "needs_work", note: "Too thin" });
    expect((await lamp()).learned).toBe("Glue holds");
    // A note from before it was tried says nothing about how it did.
    await w.ai("save_version", { project: "Lamp", version: "v1", learned: null });
    await w.ai("save_run", { project: "Lamp", title: "Shade", status: "running", note: "Thicker walls this time" });
    await w.me("save_run", { run: "Shade", outcome: "failed", verdict: "failed" });
    expect((await lamp()).learned).toBeNull();
    await expect(w.me("save_run", { title: "Clip", outcome: "good", verdict: "works" })).rejects.toThrow(/belongs to none/u);
  });

  it("refuses contradictions", async () => {
    const w = await printing();
    await expect(w.ai("save_run", { title: "x", status: "running", outcome: "good" })).rejects.toThrow(/with an outcome is done/u);
    await expect(w.ai("save_run", { title: "x", machine: "Black PETG" })).rejects.toThrow(/not recorded as a machine/u);
    await w.ai("save_run", { title: "One", machine: "H2D", status: "running" });
    expect((await w.ai("save_run", { title: "Two", machine: "H2D", status: "running" })).notes[0]).toMatch(/still has One \(R-1\) on it/u);
  });
});

describe("recall", () => {
  it("puts proven recipes for this machine and material first", async () => {
    const w = await printing();
    await w.ai("save_run", { title: "Bracket", machine: "H2D", outcome: "failed", problems: ["warping"], materials: [{ item: "Black PETG", amount: 1 }], settings: { bed_c: 60 } });
    await w.ai("save_run", { title: "Collar", machine: "H2D", outcome: "good", recipe: "PETG, no warp", materials: [{ item: "Black PETG", amount: 1 }], settings: { bed_c: 80 } });
    await w.ai("save_run", { title: "Vase", machine: "H2D", outcome: "good", materials: [{ item: "White PLA", amount: 1 }] });
    await w.ai("add_notes", { notes: [{ type: "lesson", title: "PETG needs an 80 C bed here", item: "Black PETG" }, { type: "lesson", title: "Sand along the grain" }] });
    const petg = await w.ai("recall", { machine: "H2D", material: "PETG" });
    expect(petg.recipes.map((run) => run.title)).toEqual(["Collar"]);
    expect(petg.runs.map((run) => run.title)).toEqual(["Bracket"]);
    expect(petg.lessons.map((note) => note.title)).toEqual(["PETG needs an 80 C bed here"]);
    expect((await w.ai("recall", { query: "warping bracket" })).runs[0]!.title).toBe("Bracket");
    expect((await w.ai("recall", { process: "mill" })).runs).toEqual([]);
    await w.ai("add_notes", { notes: [{ type: "lesson", title: "Wipe the plate first", run: "R-2" }] });
    expect((await w.ai("recall", { machine: "H2D" })).lessons.map((note) => note.title)).toEqual(["Wipe the plate first"]);
    expect((await w.ai("recall", {})).lessons).toHaveLength(3);
  });
});
