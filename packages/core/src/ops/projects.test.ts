import { describe, expect, it } from "vitest";
import { YOU, workshop } from "../testing/bench.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe("save_project", () => {
  it("sets up a whole project in one call and links parts to stock", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 heat-set insert", count: 50, location: "Drawer 4" }, { name: "Black PETG", kind: "material", unit: "g", estimate: 800 }] });
    const saved = await ai("save_project", {
      name: "Globe lamp", goal: "A warm light for the hall", where: "Collar drawn, nothing printed",
      parts: [{ name: "M3 heat-set insert", quantity: 4 }, { name: "PETG black", quantity: 120 }, { name: "E27 socket", spec: "42 mm collar" }],
      tasks: [{ title: "Slice the collar" }, { title: "Measure the socket", who: "you" }],
      checks: [{ name: "Collar seats without wobble", expected: "42.4 +/- 0.2 mm" }],
      steps: [{ title: "Set the inserts", needs: ["M3 heat-set insert"], minutes: 10 }]
    });
    expect(saved.created).toBe(true);
    expect(saved.project).toMatchObject({ id: "P-1", slug: "globe-lamp", stage: "design", currentVersion: { label: "v1", verdict: "untested" }, parts: { total: 3, have: 2, buy: 1 }, next: { title: "Slice the collar" }, openTasks: 2, forYou: 1 });
    expect(saved.needs.map((need) => [need.name, need.item?.id ?? null, need.unit, need.state])).toEqual([["M3 heat-set insert", "I-1", "pcs", "have"], ["PETG black", "I-2", "g", "have"], ["E27 socket", null, "pcs", "buy"]]);
    expect(saved.notes).toEqual([]);
    expect(saved.steps[0]!.needIds).toEqual([saved.needs[0]!.id]);
    const { activity } = await ai("list_activity", {});
    expect(activity[0]).toMatchObject({ summary: "Started Globe lamp with 3 parts, 1 step, 1 check and 2 tasks", projectId: "P-1", projectName: "Globe lamp" });
  });

  it("merges by name, clears with null, removes, replaces, and leaves the rest alone", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Box", goal: "Hold screws", parts: [{ name: "Hinge", quantity: 2 }, { name: "Lid", quantity: 1 }] });
    await ai("save_project", { project: "box", parts: [{ name: "hinge", quantity: 3, note: "Brass" }, { name: "Latch" }] });
    let detail = await ai("get_project", { project: "P-1" });
    expect(detail.needs.map(({ name, quantity }) => [name, quantity])).toEqual([["Hinge", 3], ["Lid", 1], ["Latch", 1]]);
    expect(detail.goal).toBe("Hold screws");
    await ai("save_project", { project: "P-1", goal: null, parts: [{ name: "Lid", remove: true }] });
    await ai("save_project", { project: "P-1", parts: [{ name: "Latch", quantity: 2 }, { name: "Foot", quantity: 4 }], replaceParts: true });
    detail = await ai("get_project", { project: "P-1" });
    expect(detail.goal).toBeNull();
    expect(detail.needs.map(({ name, quantity }) => [name, quantity])).toEqual([["Latch", 2], ["Foot", 4]]);
  });

  it("keeps a part that is listed twice as two lines, and knows them again", async () => {
    const { ai } = await workshop();
    const parts = [{ name: "M3x8 screw", quantity: 4, note: "lid" }, { name: "M3x8 screw", quantity: 6, note: "base" }];
    const { notes } = await ai("save_project", { name: "Box", parts });
    expect(notes).toEqual([`"M3x8 screw" is on the parts list more than once: L-1 and L-2.`]);
    expect((await ai("save_project", { project: "Box", parts })).notes).toEqual([]);
    const { needs } = await ai("save_project", { project: "Box", parts, replaceParts: true });
    expect(needs.map(({ id, quantity, note }) => [id, quantity, note])).toEqual([["L-1", 4, "lid"], ["L-2", 6, "base"]]);
    const { steps } = await ai("save_project", { project: "Box", steps: [{ title: "Let it dry" }, { title: "Paint" }, { title: "Let it dry" }] });
    expect(steps.map((step) => step.id)).toEqual(["G-1", "G-2", "G-3"]);
  });

  it("links the same thing in other words, and only points out what may be the same", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Cable glands PG7", count: 8, location: "Cabinet B" }, { name: "Hardwax oil, clear", unit: "ml", count: 250 }, { name: "Temperature sensor", brand: "Bosch", model: "BME280", count: 2 }, { name: "M3 x 10 screws", count: 50 }] });
    const { needs, notes } = await ai("save_project", { name: "Tray", parts: [{ name: "Cable gland, PG7" }, { name: "Hardwax oil", quantity: 20, unit: "ml" }, { name: "Bosch BME280" }, { name: "M4 x 10 screws" }] });
    expect(needs.map(({ name, state, itemId, maybe }) => [name, state, itemId, maybe?.id ?? null])).toEqual([
      ["Cable gland, PG7", "have", "I-1", null], ["Hardwax oil", "buy", null, "I-2"], ["Bosch BME280", "buy", null, "I-3"], ["M4 x 10 screws", "buy", null, null]
    ]);
    expect(needs[1]!.maybe).toMatchObject({ name: "Hardwax oil, clear", quantity: 250 });
    expect(notes).toEqual([`"Hardwax oil" may be Hardwax oil, clear (I-2). Send item: "I-2" if it is.`, `"Bosch BME280" may be Temperature sensor (I-3). Send item: "I-3" if it is.`]);
    await ai("save_project", { project: "Tray", parts: [{ name: "Hardwax oil", item: "I-2" }] });
    expect((await ai("get_project", { project: "Tray" })).needs[1]).toMatchObject({ state: "have", maybe: null, use: { name: "Hardwax oil, clear" } });
  });

  it("points at nothing that is used up, wished for, already linked or one of several", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Glue, white", count: 0 }, { name: "Tape, blue", want: 2 }, { name: "Wire, red", count: 4 }, { name: "Wire, black", count: 4 }, { name: "Felt pads, small", level: "low" }] });
    const { needs } = await ai("save_project", { name: "Tray", parts: [{ name: "Glue" }, { name: "Tape" }, { name: "Wire" }, { name: "Felt pads" }] });
    expect(needs.map(({ maybe }) => maybe?.name ?? null)).toEqual([null, null, null, "Felt pads, small"]);
  });

  it("refuses to overwrite a list that somebody changed since it was read", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Box", parts: [{ name: "Hinge" }] });
    const { rev } = await ai("get_project", { project: "Box" });
    await me("save_project", { project: "Box", parts: [{ name: "Socket", setAside: 1 }] });
    await expect(ai("save_project", { project: "Box", ifRev: rev, parts: [{ name: "Hinge" }], replaceParts: true })).rejects.toMatchObject({ code: "conflict" });
    const read = await ai("get_project", { project: "Box" });
    expect(read.needs).toHaveLength(2);
    const saved = await ai("save_project", { project: "Box", ifRev: read.rev, tasks: [{ title: "Print it" }] });
    await ai("save_task", { task: "T-1", status: "done" });
    await expect(ai("save_project", { project: "Box", ifRev: saved.project.rev, where: "Printed" })).rejects.toMatchObject({ code: "conflict" });
  });

  it("adds a new task when the old one with the same words is finished", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", tasks: [{ title: "Print the collar" }] });
    await ai("save_project", { project: "Lamp", tasks: [{ title: "Print the collar", status: "done" }] });
    const again = await ai("save_project", { project: "Lamp", tasks: [{ title: "print the collar" }] });
    expect(again).toMatchObject({ tasks: [{ id: "T-2", status: "open" }], notes: [`"Print the collar" was finished before (T-1), so this is a new task (T-2).`], project: { openTasks: 1 } });
    expect((await ai("save_project", { project: "Lamp", tasks: [{ title: "Print the collar", detail: "In white" }] })).tasks).toMatchObject([{ id: "T-2", detail: "In white" }]);
  });

  it("keeps two steps with the same title when told to", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Tray", steps: [{ title: "Let it dry" }, { title: "Second coat" }] });
    const { steps } = await ai("save_project", { project: "Tray", steps: [{ title: "Let it dry", separate: true, minutes: 60 }] });
    expect(steps).toMatchObject([{ id: "G-3", position: 2, minutes: 60 }]);
    expect((await ai("get_project", { project: "Tray" })).steps.map((step) => step.title)).toEqual(["Let it dry", "Second coat", "Let it dry"]);
  });

  it("explains itself when a name is taken, missing or unknown", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Globe lamp" });
    await expect(ai("save_project", { name: "globe  LAMP" })).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining(`Send project: "P-1"`) });
    await expect(ai("save_project", { goal: "x" })).rejects.toThrow(/needs a name/u);
    await expect(ai("save_project", { project: "Globe thing", goal: "x" })).rejects.toMatchObject({ code: "not_found", message: expect.stringContaining("Globe lamp (P-1)") });
    await expect(ai("save_project", { project: "P-1", parts: [{ quantity: 2 }] })).rejects.toThrow(/part needs a name/u);
    await expect(ai("save_project", { project: "P-1", stage: "building" as never })).rejects.toMatchObject({ code: "invalid" });
    // A failed call must not leave half of itself behind.
    await expect(ai("save_project", { project: "P-1", tasks: [{ title: "Kept?" }], parts: [{ name: "x", item: "I-99" }] })).rejects.toThrow();
    expect((await ai("get_project", { project: "P-1" })).tasks).toEqual([]);
  });

  it("keeps names apart from another project when archived, and slugs unique", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    expect((await ai("save_project", { project: "P-1", archived: true })).project.archivedAt).not.toBeNull();
    expect((await ai("save_project", { name: "Lamp" })).project.slug).toBe("lamp-2");
    expect((await ai("list_projects", {})).projects.map((row) => row.id)).toEqual(["P-2"]);
    expect((await ai("list_projects", { archived: true })).projects.map((row) => row.id)).toEqual(["P-1"]);
  });

  it("moves an idea on by itself once there is a step or a file to make it from, and back with it", async () => {
    const { ai, me, bench } = await workshop();
    const idea = async (name: string): Promise<() => Promise<string>> => {
      await me("save_project", { name });
      return async () => (await me("get_project", { project: name })).stage;
    };
    const rack = await idea("Rack");
    // Parts and a photo are still wishes. Parts of a design would land on the shopping list.
    await me("save_project", { project: "Rack", parts: [{ name: "Oak" }] });
    await bench.addFile(PNG, { name: "corner.png", project: "Rack" }, YOU);
    expect(await rack()).toBe("idea");
    const { notes } = await ai("save_project", { project: "Rack", steps: [{ title: "Drill the holes" }] });
    expect(notes).toEqual(["Rack is now in the design stage."]);
    expect(await rack()).toBe("design");
    const { activity } = await ai("list_activity", { limit: 1 });
    expect(activity[0]!.summary).toBe("Updated Rack: now design and 1 step added");
    await me("undo", { activity: activity[0]!.id });
    expect(await rack()).toBe("idea");

    const hook = await idea("Hook");
    const model = await bench.addFile(new TextEncoder().encode("solid hook"), { name: "hook.stl", project: "Hook" }, YOU);
    expect(await hook()).toBe("design");
    await ai("remove", { id: model.id });
    await ai("save_project", { project: "Hook", stage: "idea" });
    const loose = await bench.addFile(new TextEncoder().encode("solid clip"), { name: "clip.stl" }, YOU);
    await ai("save_file", { file: loose.id, project: "Hook" });
    expect(await hook()).toBe("design");
    // Somebody who says the stage is taken at their word.
    await ai("save_project", { project: "Hook", stage: "idea", steps: [{ title: "Think about it" }] });
    expect(await hook()).toBe("idea");
  });

  it("describes changes in plain words", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", tasks: [{ title: "Print it" }] });
    const last = async () => (await ai("list_activity", { limit: 1 })).activity[0]!.summary;
    await ai("save_project", { project: "Lamp", stage: "test", where: "On the desk" });
    expect(await last()).toBe("Updated Lamp: now testing and summary");
    await ai("save_project", { project: "Lamp", tasks: [{ title: "Print it", status: "done" }] });
    expect(await last()).toBe(`Finished "Print it" in Lamp`);
    await ai("save_project", { project: "Lamp", archived: true });
    expect(await last()).toBe("Archived Lamp");
  });
});

describe("finishing a project", () => {
  it("does not list a part that is already built in as missing", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Pump", count: 1 }, { name: "Hose", count: 2, unit: "m" }] });
    await ai("save_project", { name: "Waterer", parts: [{ name: "Pump" }, { name: "Hose", quantity: 1500, unit: "mm" }] });
    await ai("save_run", { project: "Waterer", title: "Tried it dry", outcome: "failed", materials: [{ item: "Hose", amount: 1 }] });
    const states = async () => (await ai("get_project", { project: "Waterer" })).needs.map(({ state, because }) => [state, because]);
    // What a failed attempt used up still has to be found again.
    expect(await states()).toEqual([["have", "1 pc in stock"], ["buy", "Only 1 m"]]);
    await ai("save_run", { project: "Waterer", title: "Assembly", outcome: "good", materials: [{ item: "Pump", amount: 1 }, { item: "Hose", amount: 1 }] });
    expect(await states()).toEqual([["have", "Already used"], ["buy", "1 m used already, none left"]]);
    // The next version starts over: it needs a pump of its own until somebody says otherwise.
    await ai("save_version", { project: "Waterer", changes: "Bigger tank" });
    expect((await states())[0]).toEqual(["buy", "None left, it went into v1"]);
    await ai("save_project", { project: "Waterer", stage: "done" });
    expect(await states()).toEqual([["have", "The project is finished"], ["have", "The project is finished"]]);
  });

  it("takes what was set aside out of stock, and gives it back on undo", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Motor", count: 2 }, { name: "Hex driver", kind: "tool", count: 1 }] });
    await ai("save_project", { name: "Slider", parts: [{ name: "Motor", setAside: 1 }, { name: "Hex driver", reusable: true, setAside: 1 }] });
    const { notes } = await me("save_project", { project: "Slider", stage: "done" });
    expect(notes).toEqual(["Motor: 1 pc used, 1 pc left.", "What was reserved for Slider is taken out of stock now that it is finished. If some is left over, save a new count."]);
    const amounts = async () => (await ai("find_stock", {})).results[0]!.items.map(({ name, quantity, setAside }) => [name, quantity, setAside]);
    expect(await amounts()).toEqual([["Hex driver", 1, 0], ["Motor", 1, 0]]);
    await me("undo", {});
    expect(await amounts()).toEqual([["Hex driver", 1, 1], ["Motor", 2, 1]]);
    await me("save_settings", { autoUseMaterial: false });
    expect((await me("save_project", { project: "Slider", stage: "done" })).notes[0]).toMatch(/^1 pc of Motor is no longer reserved/u);
    expect(await amounts()).toEqual([["Hex driver", 1, 0], ["Motor", 2, 0]]);
  });

  it("still knows what is built in once it is open again, and in the version after", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Pump", count: 1 }, { name: "Hose", unit: "m", count: 5 }] });
    await ai("save_project", { name: "Waterer", parts: [{ name: "Pump", setAside: 1 }, { name: "Hose", quantity: 2, unit: "m" }] });
    const parts = async () => (await ai("get_project", { project: "Waterer" })).needs.map(({ because, wentInto }) => [because, wentInto]);
    await me("save_stock", { items: [{ item: "Hose", use: 200, unit: "cm", project: "Waterer" }] });
    await me("save_project", { project: "Waterer", stage: "done" });
    await me("save_project", { project: "Waterer", stage: "test" });
    expect(await parts()).toEqual([["Already used", null], ["Already used", null]]);
    expect((await ai("get_shopping", {})).toBuy).toEqual([]);
    const { stillIn, notes } = await me("save_version", { project: "Waterer" });
    expect(stillIn.map(({ name }) => name)).toEqual(["Pump"]);
    expect(notes).toContain("Pump (L-1) is still in v1, so v2 needs another one.");
    expect(await parts()).toEqual([["None left, it went into v1", "v1"], ["3 m in stock", null]]);
  });

  it("does not take a second time what was used by hand for it before", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Bolt M4", count: 10 }] });
    await ai("save_project", { name: "Waterer", parts: [{ name: "Bolt M4", quantity: 4, setAside: 4 }] });
    const bolts = async () => (await ai("get_item", { item: "Bolt M4" })).item;
    await me("save_stock", { items: [{ item: "Bolt M4", use: 3, project: "Waterer" }] });
    expect(await bolts()).toMatchObject({ quantity: 7, setAside: 1 });
    await me("undo", {});
    expect(await bolts()).toMatchObject({ quantity: 10, setAside: 4 });
    await me("save_stock", { items: [{ item: "Bolt M4", use: 4, project: "Waterer" }] });
    expect((await me("save_project", { project: "Waterer", stage: "done" })).notes).toEqual([]);
    expect(await bolts()).toMatchObject({ quantity: 6, setAside: 0 });
  });

  it("keeps the same real amount reserved when a part gets another unit", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "PETG", count: 3000, unit: "g" }] });
    await ai("save_project", { name: "Lamp", parts: [{ name: "PETG", quantity: 200, unit: "g", setAside: 200 }] });
    const { needs } = await me("save_project", { project: "Lamp", parts: [{ id: "L-1", quantity: 0.2, unit: "kg" }] });
    expect(needs[0]).toMatchObject({ quantity: 0.2, unit: "kg", setAside: 0.2 });
    await me("save_project", { project: "Lamp", stage: "done" });
    expect((await ai("get_item", { item: "PETG" })).item.quantity).toBe(2800);
  });

  it("keeps what a pack holds when a part gets another unit", async () => {
    const { ai } = await workshop();
    const offers = [{ supplier: "Filament shop", price: 20, packSize: 1000 }, { supplier: "By the gram", price: 0.05 }, { supplier: "No price yet" }];
    await ai("save_project", { name: "Lamp", parts: [{ name: "PETG", quantity: 2000, unit: "g", offers }] });
    const save = async (part: object) => {
      const { needs: [need], notes } = await ai("save_project", { project: "Lamp", parts: [{ id: "L-1", ...part }] });
      return { offers: need!.offers.map(({ price, packSize }) => [price, packSize]), notes };
    };
    expect(await save({ quantity: 2, unit: "kg" })).toEqual({ offers: [[20, 1], [0.05, 0.001], [null, 1]], notes: [] });
    // Nobody can say how many rolls a kilo is, so those prices say nothing about a roll. The shops are kept.
    expect(await save({ unit: "roll" })).toEqual({ offers: [[null, 1], [null, 1], [null, 1]], notes: [
      "The price at Filament shop was for 1 kg of PETG, so it was taken off. The list is in rolls now.", "The price at By the gram was for 1 g of PETG, so it was taken off. The list is in rolls now."
    ] });
    // Prices that come along are for the new unit.
    expect((await save({ unit: "g", offers: [{ supplier: "Filament shop", price: 20, packSize: 750 }] })).offers).toEqual([[20, 750]]);
  });

  it("lets go of what cannot be said in the new unit, unless the new amount comes along", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Chain link", count: 20 }] });
    await ai("save_project", { name: "Arm", parts: [{ name: "Chain link", quantity: 12, setAside: 12 }] });
    expect((await ai("save_project", { project: "Arm", parts: [{ id: "L-1", unit: "g" }] })).needs[0]).toMatchObject({ setAside: 0 });
    expect((await ai("save_project", { project: "Arm", parts: [{ id: "L-1", unit: "pcs", setAside: 5 }] })).needs[0]).toMatchObject({ setAside: 5 });
  });

  it("keeps no more for a part than a shorter list asks for", async () => {
    const { ai, me } = await workshop();
    await me("save_stock", { items: [{ name: "Chain link", count: 20 }] });
    await ai("save_project", { name: "Arm", parts: [{ name: "Chain link", quantity: 20, setAside: 20 }] });
    const change = async (part: object) => (await ai("save_project", { project: "Arm", parts: [{ id: "L-1", ...part }] })).needs[0]!.setAside;
    expect(await change({ quantity: 30 })).toBe(20);
    expect(await change({ quantity: 12 })).toBe(12);
    await me("save_stock", { items: [{ item: "Chain link", use: 4, project: "Arm" }] });
    expect(await change({ note: "Black" })).toBe(8);
    // Four are in already, so four more will do.
    expect(await change({ quantity: 8 })).toBe(4);
    expect(await change({ quantity: 8, setAside: 6 })).toBe(6);
    expect((await ai("get_item", { item: "Chain link" })).item).toMatchObject({ quantity: 16, available: 10 });
  });

  it("belongs to the version that was on the bench, also after going back to an older one", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Pump", count: 1 }] });
    await ai("save_project", { name: "Waterer", parts: [{ name: "Pump" }] });
    const pump = async () => (await ai("get_project", { project: "Waterer" })).needs[0]!;
    await me("save_version", { project: "Waterer", changes: "Thinner walls" });
    await me("save_version", { project: "Waterer", version: "v1", makeCurrent: true });
    await me("save_project", { project: "Waterer", parts: [{ id: "L-1", setAside: 1 }] });
    await me("save_project", { project: "Waterer", stage: "done" });
    await me("save_project", { project: "Waterer", stage: "test" });
    expect(await pump()).toMatchObject({ state: "have", because: "Already used" });
    expect((await ai("get_shopping", {})).toBuy).toEqual([]);
    // Nobody ever built v2.
    await me("save_version", { project: "Waterer", version: "v2", makeCurrent: true });
    expect(await pump()).toMatchObject({ state: "buy", wentInto: "v1" });
  });

  it("counts as built into what is left when that version is removed", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Pump", count: 1 }] });
    await ai("save_project", { name: "Waterer", parts: [{ name: "Pump" }] });
    await me("save_version", { project: "Waterer" });
    await me("save_stock", { items: [{ item: "Pump", use: 1, project: "Waterer" }] });
    await me("remove", { id: "V-2" });
    expect((await ai("get_project", { project: "Waterer" })).needs[0]).toMatchObject({ because: "Already used" });
  });

  it("does not count what was given back as built in", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Motor", count: 3 }] });
    await ai("save_project", { name: "Slider", parts: [{ name: "Motor", quantity: 2, setAside: 2 }] });
    const part = async () => (await ai("get_project", { project: "Slider" })).needs[0]!.because;
    await me("save_stock", { items: [{ item: "Motor", use: 2, project: "Slider" }] });
    expect(await part()).toBe("Already used");
    const { activity: [used] } = await ai("list_activity", { limit: 1 });
    await me("undo", { activity: used!.id });
    expect(await part()).toBe("3 pcs in stock");
    // Done again, it is in there once more.
    await me("undo", { activity: "A-4" });
    expect(await part()).toBe("Already used");
  });

  it("moves to testing once a check has a result", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", stage: "make", checks: [{ name: "Fits" }] });
    expect((await ai("save_project", { project: "Lamp", checks: [{ name: "Fits", expected: "42.4" }] })).project.stage).toBe("make");
    expect(await ai("save_project", { project: "Lamp", checks: [{ name: "Fits", result: "pass" }] })).toMatchObject({ project: { stage: "test" }, notes: ["Lamp is now in the testing stage."] });
  });
});

describe("save_version", () => {
  it("starts the next version with the same checks to prove again", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", stage: "test", parts: [{ name: "Collar", quantity: 1 }], checks: [{ name: "Fits", expected: "42.4", result: "fail", measured: "42.9" }], steps: [{ title: "Glue", done: true }] });
    await ai("save_version", { project: "Lamp", version: "v1", verdict: "needs_work", learned: "Half a millimetre loose" });
    const { version, project, becameCurrent, notes } = await ai("save_version", { project: "Lamp", changes: "Collar 0.5 mm tighter", why: "It wobbled" });
    expect(becameCurrent).toBe(true);
    expect(notes).toEqual(["To prove again for v2: Fits (C-2).", "Lamp is back in the design stage.", "1 build step is to do again."]);
    expect(version).toMatchObject({ label: "v2", number: 2, isCurrent: true, verdict: "untested" });
    expect(project).toMatchObject({ stage: "design", versions: [{ label: "v1", verdict: "needs_work" }, { label: "v2", verdict: "untested" }] });
    const detail = await ai("get_project", { project: "Lamp" });
    expect(detail.checks.map(({ versionId, result, measured, expected }) => ({ versionId, result, measured, expected }))).toEqual([
      { versionId: "V-1", result: "fail", measured: "42.9", expected: "42.4" }, { versionId: "V-2", result: "pending", measured: null, expected: "42.4" }
    ]);
    expect(detail.steps[0]!.done).toBe(false);
    expect(detail.allVersions[0]!.partsSnapshot).toEqual([{ name: "Collar", quantity: 1, unit: "pcs", itemId: null }]);
    await ai("save_project", { project: "Lamp", checks: [{ name: "Fits", result: "pass", measured: "42.4" }] });
    expect((await ai("get_project", { project: "Lamp", include: ["checks"] })).checks.map((check) => check.result)).toEqual(["fail", "pass"]);
    expect((await ai("list_activity", {})).activity.map((entry) => entry.summary)).toContain("Lamp v1: needs work");
  });

  it("says what still belongs to the version before", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Shelf", where: "Bracket ready to print" });
    await ai("add_file", { project: "Shelf", name: "bracket.stl", text: "solid a\nendsolid a" });
    await ai("add_file", { project: "Shelf", version: null, name: "wall.txt", text: "Brick" });
    await ai("save_project", { project: "Shelf", steps: [{ title: "Print it", file: "bracket.stl" }, { title: "Read", file: "wall.txt" }] });
    await ai("ask_maker", { project: "Shelf", questions: [{ title: "Does it look right?", answer: "confirm", file: "bracket.stl" }] });
    expect((await ai("save_version", { project: "Shelf", changes: "A rib" })).notes).toEqual([
      `bracket.stl (F-1) is from v1 and still shown by step "Print it" (G-1) and question "Does it look right?" (T-1).`, "`where` was written for v1. Send it again if it is no longer true."
    ]);
    const third = await ai("save_version", { project: "Shelf", where: "Drawing v3" });
    expect(third.project.where).toBe("Drawing v3");
    expect(third.notes).toHaveLength(1);
    const judged = await ai("save_version", { project: "Shelf", version: "current", verdict: "failed", where: "v3 broke" });
    expect(judged).toMatchObject({ becameCurrent: false, project: { where: "v3 broke" }, notes: [] });
  });

  it("says which parts are still in the version before, but not what was used up", async () => {
    const w = await workshop();
    await w.ai("save_stock", { items: [{ name: "Pump", count: 1 }, { name: "PETG", kind: "material", unit: "g", count: 100 }] });
    await w.ai("save_project", { name: "Waterer", parts: [{ name: "Pump" }, { name: "PETG", quantity: 100, unit: "g" }, { name: "Hose", quantity: 1, unit: "m" }] });
    await w.ai("save_run", { project: "Waterer", title: "Assembly", process: "assemble", outcome: "good", materials: [{ item: "Pump", amount: 1 }, { item: "PETG", amount: 100 }] });
    const next = await w.ai("save_version", { project: "Waterer" });
    expect(next.stillIn).toMatchObject([{ name: "Pump", wentInto: "v1", short: 1, use: { id: "I-1" } }]);
    expect(next.notes).toContain("Pump (L-1) is still in v1, so v2 needs another one.");
    expect((await w.ai("save_version", { project: "Waterer", version: "v1", verdict: "works" })).stillIn).toEqual([]);
  });

  it("keeps the parts list of each version, also after going back to an older one", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", parts: [{ name: "Bulb" }] });
    await ai("save_version", { project: "Lamp" });
    await ai("save_project", { project: "Lamp", parts: [{ name: "LED strip", quantity: 2, unit: "m" }], replaceParts: true });
    const back = await ai("save_version", { project: "Lamp", version: "v1", makeCurrent: true });
    expect(back).toMatchObject({ becameCurrent: true, notes: ["The parts list is still the one of v2. v1 was made with 1 pc Bulb."] });
    const kept = async () => (await ai("get_project", { project: "Lamp" })).allVersions.map((version) => version.partsSnapshot?.map((part) => part.name) ?? null);
    expect(await kept()).toEqual([["Bulb"], ["LED strip"]]);
    // v2 has its own list again, so what changes from here on belongs to it.
    expect((await ai("save_version", { project: "Lamp", version: "v2", makeCurrent: true })).notes).toEqual([]);
    await ai("save_project", { project: "Lamp", parts: [{ name: "Diffuser" }] });
    await ai("save_version", { project: "Lamp", version: "v1", makeCurrent: true });
    await ai("save_version", { project: "Lamp" });
    expect(await kept()).toEqual([["Bulb"], ["LED strip", "Diffuser"], null]);
  });

  it("finds versions by what people call them and refuses a taken label", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp" });
    await ai("save_version", { project: "Lamp", label: "Tall one" });
    for (const ref of ["v2", "2", "tall one", "current", "V-2"]) expect((await ai("save_version", { project: "Lamp", version: ref, why: ref })).version.id).toBe("V-2");
    await expect(ai("save_version", { project: "Lamp", label: "V1" })).rejects.toMatchObject({ code: "conflict" });
    await expect(ai("save_version", { project: "Lamp", version: "v7", why: "x" })).rejects.toThrow(/has no version "v7". It has v1, Tall one/u);
    expect((await ai("save_version", { project: "Lamp", version: "v1", makeCurrent: true })).project.currentVersion!.label).toBe("v1");
  });
});
