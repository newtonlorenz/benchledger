import { describe, expect, it } from "vitest";
import { workshop } from "../testing/bench.js";

describe("save_stock", () => {
  it("needs only a name, and knows a count from a guess", async () => {
    const { ai } = await workshop();
    const { saved } = await ai("save_stock", { items: [{ name: "Box of springs" }, { name: "M3 nut", count: 40 }, { name: "Isopropanol", estimate: 0.5, unit: "l" }, { name: "CA glue", level: "low" }] });
    expect(saved.map(({ id, quantity, unit, confidence, status }) => ({ id, quantity, unit, confidence, status }))).toEqual([
      { id: "I-1", quantity: null, unit: "pcs", confidence: "unverified", status: "unknown" }, { id: "I-2", quantity: 40, unit: "pcs", confidence: "counted", status: "in_stock" },
      { id: "I-3", quantity: 0.5, unit: "l", confidence: "estimated", status: "in_stock" }, { id: "I-4", quantity: null, unit: "pcs", confidence: "estimated", status: "low" }
    ]);
    expect((await ai("list_activity", {})).activity[0]!.summary).toBe("Added 4 items to stock");
  });

  it("updates what is already there instead of adding a twin, unless told otherwise", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 x 8 screw", count: 40 }] });
    const again = await ai("save_stock", { items: [{ name: "m3x8 Screw", add: 10, location: "Drawer 2" }] });
    expect(again.saved[0]).toMatchObject({ id: "I-1", name: "M3 x 8 screw", quantity: 50, location: "Drawer 2" });
    expect(again.notes[0]).toMatch(/which was already in stock/u);
    await ai("save_stock", { items: [{ name: "M3 x 8 screw", separate: true, brand: "Bossard", count: 5 }] });
    await expect(ai("save_stock", { items: [{ name: "M3 x 8 screw", use: 1 }] })).rejects.toMatchObject({ code: "ambiguous", details: { candidates: [{ id: "I-1" }, { id: "I-2" }] } });
  });

  it("keeps things apart that differ only in a sign", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "PLA", count: 300, unit: "g" }] });
    const { saved, notes } = await ai("save_stock", { items: [{ name: "PLA+", count: 1000, unit: "g" }] });
    expect(saved[0]).toMatchObject({ id: "I-2", quantity: 1000 });
    expect(notes).toEqual([]);
    expect((await ai("get_item", { item: "I-1" })).item.quantity).toBe(300);
  });

  it("says when something new looks like something they have", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Wood glue", level: "low" }, { name: "Birch plywood", category: "Wood and sheet" }] });
    expect((await ai("save_stock", { items: [{ name: "PVA wood glue", level: "plenty" }] })).notes).toEqual([
      "PVA wood glue (I-3) looks like Wood glue (I-1). If it is the same, update I-1 and remove I-3."
    ]);
    expect((await ai("save_stock", { items: [{ name: "Oak veneer", category: "Sheet" }] })).notes).toEqual([`There is already a category "Wood and sheet". "Sheet" is a new one.`]);
    // Two things sent together, or on purpose, are meant to be two things.
    expect((await ai("save_stock", { items: [{ name: "Steel rod" }, { name: "Steel rod, long", category: "Metal" }, { name: "Wood glue", separate: true, category: "Wood and sheet" }] })).notes).toEqual([]);
  });

  it("brings an archived item back when there is some again", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Silk gold PLA", count: 0, unit: "g" }] });
    await ai("save_stock", { items: [{ item: "I-1", archived: true }] });
    expect((await ai("save_stock", { items: [{ item: "I-1", notes: "Strings a lot" }] })).saved[0]!.archivedAt).not.toBeNull();
    const { saved, notes } = await ai("save_stock", { items: [{ name: "Silk gold PLA", count: 1000, unit: "g" }] });
    expect(saved[0]).toMatchObject({ id: "I-1", quantity: 1000, archivedAt: null });
    expect(notes).toEqual(["Silk gold PLA (I-1) was archived and has been brought back."]);
    expect((await ai("find_stock", { queries: ["silk gold"] })).results[0]!.total).toBe(1);
  });

  it("refuses to overwrite a newer change, whether the item comes by code or by name", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Nut", notes: "old" }] });
    await me("save_stock", { items: [{ item: "I-1", notes: "newer" }] });
    await expect(ai("save_stock", { items: [{ name: "Nut", notes: "mine", ifRev: 1 }] })).rejects.toMatchObject({ code: "conflict" });
    expect((await ai("get_item", { item: "I-1" })).item.notes).toBe("newer");
  });

  it("gives a price without a currency the workshop's own", async () => {
    const { ai } = await workshop();
    await ai("save_settings", { currency: "SEK" });
    const { saved } = await ai("save_stock", { items: [{ name: "Nut", unitCost: 0.5 }, { name: "Bolt", unitCost: 2, currency: "USD" }, { name: "Rod" }] });
    expect(saved.map((item) => item.currency)).toEqual(["SEK", "USD", null]);
    expect((await ai("save_stock", { items: [{ item: "Bolt", unitCost: 3 }] })).saved[0]).toMatchObject({ unitCost: 3, currency: "USD" });
  });

  it("says where things went when several move together", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "PLA", location: "Dry box" }, { name: "PETG", location: "Dry box" }, { name: "Nylon", location: "Shelf B" }, { name: "TPU" }] });
    const said = async () => (await ai("list_activity", { limit: 1 })).activity[0]!.summary;
    await ai("save_stock", { items: ["PLA", "PETG", "Nylon", "TPU"].map((item) => ({ item, location: "Cabinet by the window" })) });
    expect(await said()).toBe("Moved 4 items to Cabinet by the window");
    expect((await ai("undo", {})).summary).toBe("Undone: Moved 4 items to Cabinet by the window. 2 items went back to Dry box and 1 to Shelf B");
    await ai("save_stock", { items: [{ item: "PLA", location: "Drawer 1" }, { item: "PETG", location: "Drawer 2" }] });
    expect(await said()).toBe("Moved 2 items");
    await ai("save_stock", { items: [{ item: "PLA", location: "Shelf B" }, { item: "PETG", location: "Shelf B", add: 1 }] });
    expect(await said()).toBe("Updated 2 items");
    // One of them was there already.
    await ai("save_stock", { items: ["PLA", "PETG", "TPU"].map((item) => ({ item, location: item === "TPU" ? "Shelf C" : "Shelf B" })) });
    expect(await said()).toBe("Moved TPU to Shelf C");
  });

  it("uses, converts units and says when the numbers do not add up", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Black PETG", unit: "g", count: 500, kind: "material" }] });
    expect((await ai("save_stock", { items: [{ item: "I-1", use: 0.2, unit: "kg" }] })).saved[0]).toMatchObject({ quantity: 300, unit: "g" });
    const over = await ai("save_stock", { items: [{ item: "I-1", use: 350 }] });
    expect(over.saved[0]).toMatchObject({ quantity: 0, confidence: "unverified", status: "out" });
    expect(over.notes[0]).toBe("That is 50 g more Black PETG than was on record. It now shows none left and needs a count.");
    await ai("save_stock", { items: [{ item: "I-1", count: 1000 }] });
    expect((await ai("save_stock", { items: [{ item: "I-1", unit: "kg" }] })).saved[0]).toMatchObject({ quantity: 1, unit: "kg" });
    await expect(ai("save_stock", { items: [{ item: "I-1", unit: "spool" }] })).rejects.toThrow(/Send a new count together/u);
    expect((await ai("save_stock", { items: [{ item: "I-1", unit: "spool", count: 2 }] })).saved[0]).toMatchObject({ quantity: 2, unit: "spool" });
    await expect(ai("save_stock", { items: [{ item: "I-1", use: 3, unit: "g" }] })).rejects.toThrow();
    await expect(ai("save_stock", { items: [{ name: "Unicorn", use: 3 }] })).rejects.toThrow(/not in stock/u);
    await expect(ai("save_stock", { items: [{ item: "I-1", use: 3, count: 1 }] })).rejects.toThrow(/only one of count and use/u);
  });

  it("reads amounts in the unit they came with, and lets go of a wrong detail", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Oak board", count: 2000, unit: "mm", lowAt: 500, specs: { thickness_mm: 18, finish: "oiled" } }] });
    const { saved } = await ai("save_stock", { items: [{ item: "Oak board", unit: "m", lowAt: 1, specs: { finish: null, width_mm: 200 } }] });
    expect(saved[0]).toMatchObject({ unit: "m", quantity: 2, lowAt: 1, specs: { thickness_mm: 18, width_mm: 200 } });
    expect(saved[0]!.specs).not.toHaveProperty("finish");
  });

  it("reads the low mark, the wish and the price in the unit they came with too", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Black PETG", count: 1, unit: "kg" }] });
    const { saved } = await ai("save_stock", { items: [{ item: "I-1", count: 800, unit: "g", lowAt: 200, want: 2000, unitCost: 0.02 }] });
    expect(saved[0]).toMatchObject({ quantity: 0.8, unit: "kg", lowAt: 0.2, want: 2, unitCost: 20, status: "in_stock" });
    expect((await ai("save_stock", { items: [{ item: "I-1", unit: "g" }] })).saved[0]).toMatchObject({ quantity: 800, lowAt: 200, want: 2000, unitCost: 0.02 });
    const { saved: spools, notes } = await ai("save_stock", { items: [{ item: "I-1", unit: "spool", count: 2, want: 1 }] });
    expect(spools[0]).toMatchObject({ quantity: 2, unit: "spool", lowAt: null, want: 1, unitCost: null });
    expect(notes).toEqual(["Black PETG is now kept in spool. Its low mark and price were for g, so set them again."]);
  });

  it("does not call a delivery a count of what was already there", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 nut" }, { name: "CA glue", level: "plenty" }, { name: "Washer", count: 0 }] });
    await me("save_order", { supplier: "Shop", status: "arrived", lines: [{ name: "M3 nut", quantity: 10 }, { name: "CA glue", quantity: 1 }, { name: "Washer", quantity: 5 }, { name: "Spring", quantity: 3 }] });
    const { items } = (await ai("find_stock", {})).results[0]!;
    expect(Object.fromEntries(items.map((item) => [item.name, [item.quantity, item.confidence]]))).toEqual({
      "M3 nut": [10, "estimated"], "CA glue": [1, "estimated"], Washer: [5, "counted"], Spring: [3, "counted"]
    });
  });

  it("stays quick with a long list in a big workshop", async () => {
    const { bench, ai } = await workshop();
    let read = 0;
    const list = bench.store.list.bind(bench.store);
    bench.store.list = ((table, options) => {
      if (table === "items" || table === "needs") read += 1;
      return list(table, options);
    }) as typeof bench.store.list;
    await ai("save_stock", { items: Array.from({ length: 60 }, (_, n) => ({ name: `Part number ${n}`, count: n })) });
    await ai("save_stock", { items: Array.from({ length: 60 }, (_, n) => ({ name: `part number ${n}`, use: 0 })) });
    expect(read).toBeLessThan(12);
  });

  it("links a new item to the part it is for, as one change", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", parts: [{ name: "Cable gland" }] });
    await ai("save_stock", { items: [{ name: "PG7 gland, black", count: 5, need: "L-1" }] });
    const part = async () => (await ai("get_project", { project: "Lamp" })).needs[0]!;
    expect(await part()).toMatchObject({ itemId: "I-1", state: "have", use: { id: "I-1", name: "PG7 gland, black" } });
    expect((await ai("list_activity", { project: "Lamp", limit: 1 })).activity[0]!.summary).toBe("Added PG7 gland, black: 5 pcs");
    await ai("undo", {});
    expect(await part()).toMatchObject({ itemId: null, use: null, state: "buy" });
  });

  it("gives a new item to the parts lists that were waiting for it", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", parts: [{ name: "M3 insert", quantity: 4 }, { name: "Cable" }] });
    await ai("save_project", { name: "Old box", parts: [{ name: "M3 insert" }], archived: true });
    const { notes } = await ai("save_stock", { items: [{ name: "m3 Insert", count: 50 }] });
    expect(notes).toEqual(["m3 Insert (I-1) is linked to the parts list of Lamp."]);
    expect((await ai("get_project", { project: "Lamp" })).needs.map((need) => [need.itemId, need.state])).toEqual([["I-1", "have"], [null, "buy"]]);
    expect((await ai("get_project", { project: "Old box" })).needs[0]!.itemId).toBeNull();
    await ai("undo", {});
    expect((await ai("get_project", { project: "Lamp" })).needs[0]!.itemId).toBeNull();
  });

  it("gives it to a part that says the same in other words, asks about a near one, and leaves finished projects alone", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Waterer", parts: [{ name: "Cable gland, PG7" }, { name: "Cable gland" }] });
    await ai("save_project", { name: "Old lamp", stage: "done", parts: [{ name: "Cable gland, PG7" }] });
    const { notes } = await ai("save_stock", { items: [{ name: "Cable glands PG7", count: 8 }] });
    expect(notes).toEqual(["Cable glands PG7 (I-1) is linked to the parts list of Waterer.", "Cable glands PG7 (I-1) may be Cable gland (L-2) for Waterer. Send need with the code of that part if it is."]);
    expect((await ai("get_project", { project: "Waterer" })).needs.map((need) => [need.itemId, need.state, need.maybe?.id ?? null])).toEqual([["I-1", "have", null], [null, "buy", "I-1"]]);
    expect((await ai("get_project", { project: "Old lamp" })).needs[0]!.itemId).toBeNull();
  });

  it("gives it to a part whose item was removed", async () => {
    const { bench, ai } = await workshop();
    await ai("save_project", { name: "Lamp", parts: [{ name: "Cable gland" }] });
    await ai("save_stock", { items: [{ name: "Cable gland" }] });
    bench.store.write({ kind: "person", name: "You" }, "remove", (tx) => { tx.remove("items", "I-1"); tx.say("Removed it"); });
    await ai("save_stock", { items: [{ name: "Cable gland", count: 3 }] });
    expect((await ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ itemId: "I-2", state: "have" });
  });

  it("knows that something on the shopping list was never here, until it is", async () => {
    const { ai, me } = await workshop();
    const { saved } = await me("save_stock", { items: [{ name: "2.5 mm hex key", kind: "tool", want: 1 }, { name: "Desoldering braid", want: 2 }, { name: "Rubber feet" }, { name: "Felt", level: "low", want: 1 }, { name: "Paint", want: 1, location: "Shelf B" }] });
    expect(saved.map((item) => [item.name, item.status])).toEqual([["2.5 mm hex key", "wanted"], ["Desoldering braid", "wanted"], ["Rubber feet", "unknown"], ["Felt", "low"], ["Paint", "unknown"]]);
    // Something they have without a count stays theirs when they want more of it.
    expect((await me("save_stock", { items: [{ item: "Rubber feet", want: 4 }] })).saved[0]!.status).toBe("unknown");
    await ai("save_project", { name: "Bench", stage: "source", parts: [{ name: "2.5 mm hex key", reusable: true }] });
    expect((await ai("get_project", { project: "Bench" })).needs[0]!.state).toBe("buy");
    expect((await ai("workshop_overview", {})).low.map((item) => item.name)).toEqual(["Felt"]);
    await me("save_order", { supplier: "Shop", lines: [{ item: "Desoldering braid", quantity: 2 }] });
    expect((await ai("get_item", { item: "Desoldering braid" })).item.status).toBe("on_order");
    await me("save_order", { order: "O-1", checked: true });
    expect((await ai("get_item", { item: "Desoldering braid" })).item).toMatchObject({ status: "in_stock", quantity: 2, confidence: "counted", want: null });
    expect((await me("save_stock", { items: [{ item: "2.5 mm hex key", count: 1 }] })).saved[0]).toMatchObject({ status: "in_stock", quantity: 1 });
  });

  it("lets go of something that was never here once nobody wants it", async () => {
    const { ai, me } = await workshop();
    await me("save_stock", { items: [{ name: "Desoldering braid", want: 2 }, { name: "Hex key", want: 1 }] });
    await ai("save_project", { name: "Bench", parts: [{ name: "Hex key" }] });
    const { saved } = await me("save_stock", { items: [{ item: "Desoldering braid", want: null }, { item: "Hex key", want: null }] });
    // A project still asks for the other one.
    expect(saved.map((item) => item.archivedAt !== null)).toEqual([true, false]);
    await me("undo", {});
    expect((await ai("get_item", { item: "Desoldering braid" })).item).toMatchObject({ archivedAt: null, want: 2, status: "wanted" });
    await me("save_stock", { items: [{ item: "Desoldering braid", want: null }] });
    expect((await ai("list_activity", { limit: 1 })).activity[0]!.summary).toBe("Took Desoldering braid off the shopping list");
    expect((await me("save_stock", { items: [{ name: "Desoldering braid", want: 1 }] })).saved[0]).toMatchObject({ id: "I-1", archivedAt: null, status: "wanted" });
  });

  it("answers a question about how many are left when the person counts them", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 x 16 screw", count: 20 }, { name: "PETG", count: 1, unit: "kg" }] });
    await ai("ask_maker", { questions: [
      { title: "How many M3 x 16 screws are left?", answer: "number", unit: "pcs", item: "I-1" }, { title: "How much PETG is left?", answer: "number", unit: "g", item: "I-2" },
      { title: "How long are the M3 x 16 screws really?", answer: "number", unit: "mm", item: "I-1" }, { title: "Are the M3 x 16 screws rusty?", answer: "confirm", item: "I-1" }
    ] });
    const open = async () => (await ai("workshop_overview", {})).forYou.map((task) => task.id);
    // An assistant that counts has not heard it from the person, and an estimate is not a count.
    await ai("save_stock", { items: [{ item: "I-1", count: 7 }] });
    await me("save_stock", { items: [{ item: "I-1", estimate: 7 }] });
    expect(await open()).toHaveLength(4);
    const { notes } = await me("save_stock", { items: [{ item: "I-1", count: 6 }, { item: "I-2", count: 0.4 }] });
    expect(notes).toEqual([`"How many M3 x 16 screws are left?" (T-1) is answered by your count: 6 pcs.`, `"How much PETG is left?" (T-2) is answered by your count: 400 g.`]);
    expect(await open()).toEqual(["T-3", "T-4"]);
    expect((await ai("fetch", { id: "T-2" })).data).toMatchObject({ status: "done", answer: "400", unit: "g", answeredBy: { kind: "person", name: "You" } });
    expect((await ai("get_item", { item: "I-1" })).item.quantity).toBe(6);
    await me("undo", {});
    expect(await open()).toHaveLength(4);
  });

  it("does not offer other things for a code nobody has", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "I-beam, 99 mm", count: 1 }] });
    await expect(ai("get_item", { item: "I-99" })).rejects.toMatchObject({ message: `There is no stock item called "I-99".` });
  });

  it("keeps every change in the item's history and reverses it exactly", async () => {
    const { ai, me } = await workshop();
    await me("save_stock", { items: [{ name: "Nut", count: 10 }] });
    await ai("save_stock", { items: [{ item: "Nut", use: 3, reason: "Lamp" }] });
    await me("save_stock", { items: [{ item: "Nut", add: 5 }] });
    await ai("undo", {});
    const detail = await ai("get_item", { item: "Nut" });
    expect(detail.item).toMatchObject({ quantity: 15, confidence: "counted" });
    expect(detail.events.map(({ kind, delta, after, reason, actor }) => [kind, delta, after, reason, actor.name])).toEqual([
      ["reversal", 3, 15, "Undone: a use", "Claude Code"], ["add", 5, 12, null, "You"], ["use", -3, 7, "Lamp", "Claude Code"], ["count", 10, 10, null, "You"]
    ]);
  });

  it("tells an estimate from a count in the history", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "PETG clear", estimate: 1000, unit: "g" }] });
    await ai("save_stock", { items: [{ item: "I-1", count: 900 }] });
    expect((await ai("get_item", { item: "I-1" })).events.map((event) => [event.kind, event.after])).toEqual([["count", 900], ["estimate", 1000]]);
  });

  it("records machines, what is loaded, and problems", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Matte black PLA", kind: "material", unit: "g", count: 700, specs: { color_hex: "#1B1B1D" } }] });
    const { saved } = await ai("save_stock", { items: [{ name: "H2D", machine: { type: "3d_printer", volume: { x: 325, y: 320, z: 325 }, loaded: [{ slot: "AMS 1", item: "Matte black PLA" }, { slot: "AMS 2" }] } }] });
    expect(saved[0]).toMatchObject({ kind: "machine", status: "in_stock", machine: { type: "3d_printer", problem: null, loaded: [{ slot: "AMS 1", itemId: "I-1", label: "Matte black PLA", color: "#1b1b1d" }, { slot: "AMS 2", itemId: null, label: "Empty", color: null }] } });
    await ai("save_stock", { items: [{ item: "H2D", machine: { problem: "Left nozzle clogged" } }] });
    const overview = await ai("workshop_overview", {});
    expect(overview.machines[0]).toMatchObject({ name: "H2D", problem: "Left nozzle clogged", loaded: [{ slot: "AMS 1" }, { slot: "AMS 2" }] });
    expect(overview.recent[0]!.summary).toBe("H2D needs attention: Left nozzle clogged");
    await expect(ai("save_stock", { items: [{ name: "Saw", kind: "tool", machine: { type: "other" } }] })).rejects.toThrow(/must be machine/u);
  });
});

describe("find_stock", () => {
  it("answers a whole list at once and leaves out what is spoken for", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 heat-set insert", count: 50, category: "Fasteners", location: "Drawer 4" }, { name: "M3 nut", count: 9, lowAt: 10, category: "Fasteners" }, { name: "Black PETG", kind: "material", unit: "g", estimate: 800 }] });
    await ai("save_project", { name: "Lamp", parts: [{ name: "M3 heat-set insert", quantity: 4, setAside: 4 }] });
    const { results } = await ai("find_stock", { queries: ["m3 heatset insert", "petg", "i-2", "left-handed widget"] });
    expect(results.map((result) => result.items.map((item) => [item.id, item.available]))).toEqual([[["I-1", 46]], [["I-3", 800]], [["I-2", 9]], []]);
    expect((await ai("find_stock", { status: "low" })).results[0]!.items.map((item) => item.id)).toEqual(["I-2"]);
    expect((await ai("find_stock", { category: "fasteners", location: "drawer" })).results[0]!.items.map((item) => item.id)).toEqual(["I-1"]);
    expect((await ai("find_stock", { kind: "material", limit: 1 })).results[0]).toMatchObject({ query: null, total: 1 });
    await ai("save_stock", { items: [{ item: "I-2", archived: true }] });
    expect((await ai("find_stock", {})).results[0]!.total).toBe(2);
    expect((await ai("find_stock", { archived: true })).results[0]!.items.map((item) => item.id)).toEqual(["I-2"]);
    await ai("save_project", { project: "Lamp", stage: "done" });
    expect((await ai("get_item", { item: "I-1" })).item).toMatchObject({ quantity: 46, setAside: 0, available: 46 });
  });
});

describe("what a change to one thing is called", () => {
  it("says what somebody did, also when they only want it or only know its price", async () => {
    const { me } = await workshop();
    const last = async () => (await me("list_activity", { limit: 1 })).activity[0]!.summary;
    await me("save_stock", { items: [{ name: "Oscilloscope", want: 1 }] });
    expect(await last()).toBe("Put Oscilloscope on the shopping list");
    await me("save_stock", { items: [{ item: "I-1", unitCost: 280, currency: "GBP", supplier: "Tinwhistle Electronics" }] });
    expect(await last()).toBe("Set the price of Oscilloscope to 280 GBP");
    await me("save_stock", { items: [{ item: "I-1", unitCost: 300, notes: "Two channels are enough" }] });
    expect(await last()).toBe("Updated Oscilloscope");
  });

  it("never proposes to buy less than nothing", async () => {
    const { me } = await workshop();
    await me("save_stock", { items: [{ name: "Nut", count: 50, lowAt: 10 }, { name: "PETG", count: 900, unit: "g", lowAt: 100 }] });
    const suggested = async (item: string) => (await me("get_item", { item })).suggested;
    expect([await suggested("Nut"), await suggested("PETG")]).toEqual([null, 1000]);
  });
});
