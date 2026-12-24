import { expect, it } from "vitest";
import { CLAUDE, workshop } from "../testing/bench.js";
import { listsSaved, sayProjectSaved } from "./activity.js";
import type { ListSaved } from "./activity.js";

it("says in words what each change did", async () => {
  const { ai, me } = await workshop();
  const last = async () => (({ summary, changes }) => ({ summary, changes }))((await ai("list_activity", { limit: 1 })).activity[0]!);
  await me("save_stock", { items: [{ name: "White PETG", count: 400, unit: "g", location: "Shelf B" }] });
  expect((await last()).changes).toEqual(["New thing in the workshop: White PETG"]);
  await me("save_stock", { items: [{ item: "White PETG", count: 370, location: "Dry box", notes: "x".repeat(80) }] });
  expect((await last()).changes).toEqual([`White PETG: place Shelf B, now Dry box, notes "${"x".repeat(40)}...", amount 400 g, now 370 g`]);
  await ai("save_project", { name: "Waterer", parts: [{ name: "Pump" }, { name: "Hose" }], checks: [{ name: "Lid closes flush" }], steps: [{ title: "Glue the lid" }] });
  await me("save_project", { project: "Waterer", checks: [{ id: "C-1", result: "fail" }] });
  expect(await last()).toEqual({ summary: "Waterer: Lid closes flush failed", changes: ["Lid closes flush: failed"] });
  await me("save_project", { project: "Waterer", steps: [{ id: "G-1", done: true }] });
  expect(await last()).toEqual({ summary: "Waterer: Glue the lid is done", changes: ["Glue the lid: done"] });
  await me("save_project", { project: "Waterer", parts: [{ id: "L-1", quantity: 2 }, { id: "L-2", setAside: 1 }] });
  expect(await last()).toEqual({ summary: "Changed 2 parts in Waterer: Pump and Hose", changes: ["Pump: amount 1 pc, now 2 pcs", "Hose: reserved 0 pcs, now 1 pc"] });
  await ai("save_project", { project: "Waterer", parts: Array.from({ length: 15 }, (_, at) => ({ name: `Screw ${at}` })) });
  const by = async (whose: "people" | "assistants") => (await ai("list_activity", { by: whose, limit: 1 })).activity[0]!.summary;
  expect([await by("people"), await by("assistants")]).toEqual(["Changed 2 parts in Waterer: Pump and Hose", "Added 15 parts to Waterer"]);
  expect((await last()).changes.slice(11)).toEqual(["New part: Screw 11", "and 3 more things"]);
});

it("says each amount in the unit it had then, and never that there is none when nobody said so", async () => {
  const { ai, me } = await workshop();
  await me("save_stock", { items: [{ name: "PETG", kind: "material", unit: "g", count: 1000, lowAt: 200, unitCost: 0.025 }, { name: "Nut", level: "low" }, { name: "Glue", unit: "bottle", level: "plenty" }] });
  await me("save_stock", { items: [{ item: "PETG", use: 30, lowAt: 150 }] });
  await me("save_stock", { items: [{ item: "PETG", unit: "kg" }] });
  await me("save_stock", { items: [{ item: "Nut", count: 4 }] });
  await me("save_stock", { items: [{ item: "PETG", level: "plenty" }] });
  await me("save_stock", { items: [{ item: "Glue", level: "out" }] });
  await me("undo", { activity: "A-4" });
  expect((await ai("list_activity", {})).activity.map(({ changes }) => changes).slice(0, -1)).toEqual([
    ["Nut: amount 4 pcs, now running low"], ["Glue: amount plenty, now none left"], ["PETG: amount 970 g, now plenty"], ["Nut: amount running low, now 4 pcs"],
    ["PETG: unit g, now kg"], ["PETG: warning below 200 g, now 150 g, amount 1,000 g, now 970 g"]
  ]);
});

it("says that a thing is gone, though it was changed before it went", async () => {
  const { ai, me } = await workshop();
  await me("save_order", { supplier: "Bolt and Barrow", status: "arrived", checked: true, lines: [{ name: "Masking tape", quantity: 2, unit: "roll" }] });
  await me("undo", {});
  expect((await ai("list_activity", { limit: 1 })).activity[0]!.changes).toEqual(["Removed order: Bolt and Barrow", "Removed thing in the workshop: Masking tape"]);
});

it("says what a price, a text, a list and a link were, and what they are now", async () => {
  const { ai, me } = await workshop();
  const last = async () => (await ai("list_activity", { limit: 1 })).activity[0]!.changes;
  await me("save_stock", { items: [{ name: "Cable gland", unitCost: 1.5 }, { name: "Cable gland, nylon" }] });
  await me("save_stock", { items: [{ item: "I-1", unitCost: 0.0125, currency: "SEK" }] });
  expect(await last()).toEqual(["Cable gland: price 1.50 EUR, now 0.0125 SEK"]);
  const summary = "The lid is waiting for you to check it, and the hose has to be cut to length before that";
  await ai("save_project", { name: "Waterer", parts: [{ name: "Gland, PG7", offers: [{ supplier: "Bolt and Barrow", price: 1.5 }] }] });
  await ai("save_project", { project: "Waterer", where: summary, tags: ["garden"], parts: [{ id: "L-1", offers: [{ supplier: "Bolt and Barrow", price: 1.2 }], item: "I-1" }] });
  expect(await last()).toEqual(["Gland, PG7: stock item Cable gland, price 1.50 EUR, now 1.20 EUR", 'Waterer: summary "The lid is waiting for you to check it, and the hose has to...", tags garden']);
  await ai("save_project", { project: "Waterer", where: `v2: ${summary}`, tags: ["garden", "gift"], parts: [{ id: "L-1", item: "I-2", offers: [{ supplier: "Volt & Wire", price: 11, packSize: 10 }, { supplier: "Bolt and Barrow", price: 1.2 }] }] });
  expect(await last()).toEqual([
    "Gland, PG7: stock item Cable gland, now Cable gland, nylon, price at Volt & Wire 11.00 EUR for 10", 'Waterer: summary now "v2: The lid is waiting for you to check it, and the hose...", tags garden, now garden and gift'
  ]);
  await ai("save_project", { project: "Waterer", where: null, parts: [{ id: "L-1", offers: [{ supplier: "Bolt and Barrow", price: 1.2, chosen: true }] }] });
  expect(await last()).toEqual(["Gland, PG7: price at Volt & Wire removed, to buy at Bolt and Barrow", "Waterer: summary removed"]);
  await ai("save_project", { project: "Waterer", parts: [{ id: "L-1", offers: [{ supplier: "Bolt and Barrow", price: 1.2, chosen: true, seenAt: "2026-12-20" }] }] });
  expect(await last()).toEqual(["Gland, PG7: prices looked up again"]);
  // Nobody looked anything up when only the shop was chosen.
  const two = (chosen: string) => [{ supplier: "Bolt and Barrow", price: 1.2 }, { supplier: "Volt & Wire", price: 11 }].map((offer) => ({ ...offer, chosen: offer.supplier === chosen }));
  await ai("save_project", { project: "Waterer", parts: [{ id: "L-1", offers: two("Bolt and Barrow") }] });
  await ai("save_project", { project: "Waterer", parts: [{ id: "L-1", offers: two("Volt & Wire") }] });
  expect(await last()).toEqual(["Gland, PG7: to buy at Volt & Wire"]);
  await ai("save_order", { supplier: "Shop", expectedAt: "2026-12-28", total: 5, lines: [{ name: "Fuse", quantity: 2 }] });
  await ai("save_order", { order: "O-1", expectedAt: "2026-12-30", total: 6, lines: [{ name: "Fuse", quantity: 3 }] });
  expect(await last()).toEqual(["Shop: expected 28 Dec 2026, now 30 Dec 2026, total 5.00 EUR, now 6.00 EUR, things ordered 2 pcs of Fuse, now 3 pcs of Fuse"]);
});

const parts = (did: Partial<ListSaved>): ListSaved => ({ one: "part", added: [], changed: [], removed: [], ...did });
const tasks = (did: Partial<ListSaved>): ListSaved => ({ ...parts(did), one: "task" });

it("says what a save did to a project", () => {
  expect(sayProjectSaved("Lamp", [], [tasks({ added: ["Print it", "Sand it"] })])).toBe("Added 2 tasks to Lamp: Print it and Sand it");
  expect(sayProjectSaved("Lamp", [], [parts({ changed: ["Bulb"] })])).toBe("Changed 1 part in Lamp: Bulb");
  expect(sayProjectSaved("Lamp", [], [parts({ removed: ["Bulb"] })])).toBe("Removed 1 part from Lamp: Bulb");
  // More than fits on a line is only counted.
  expect(sayProjectSaved("Lamp", [], [parts({ added: ["A long name for a part that is needed", "Another long name for a part"] })])).toBe("Added 2 parts to Lamp");
  expect(sayProjectSaved("Lamp", [], [parts({ added: ["Bulb"], changed: ["Shade", "Cord"] }), tasks({ added: ["Print it"] })])).toBe("Added 1 part and 1 task and changed 2 parts in Lamp");
  expect(sayProjectSaved("Lamp", ["goal"], [tasks({ added: ["Print it"] })])).toBe("Updated Lamp: goal and 1 task added");
  expect(sayProjectSaved("Lamp", ["goal"], [parts({})])).toBe("Updated Lamp: goal");
});

it("knows a new line from a changed one, and leaves out what stayed as it was", async () => {
  const { bench, ai } = await workshop();
  await ai("save_project", { name: "Lamp", parts: [{ name: "Bulb" }, { name: "Shade" }, { name: "Cord" }] });
  const saved = bench.store.write(CLAUDE, "save_project", (tx) => {
    const bulb = tx.update("needs", "L-1", { quantity: 2 });
    const shade = tx.update("needs", "L-2", { quantity: 1 });
    const { id: _id, ...cord } = tx.remove("needs", "L-3");
    const plug = tx.insert("needs", { ...cord, name: "Plug" });
    return listsSaved(tx, "P-1", { needs: [bulb, shade, plug], steps: [], checks: [], tasks: [] });
  });
  expect(saved[0]).toEqual({ one: "part", added: ["Plug"], changed: ["Bulb"], removed: ["Cord"] });
});

it("says that a decision settled the question", async () => {
  const { ai, me } = await workshop();
  await ai("save_project", { name: "Waterer", parts: [{ name: "Power supply", undecided: "Indoor or outdoor?" }] });
  await me("save_project", { project: "Waterer", parts: [{ id: "L-1", decided: "Indoor", spec: "12 V" }] });
  expect((await ai("list_activity", { limit: 1 })).activity[0]!.changes).toEqual(["Power supply: size or type 12 V, open question settled, decision Indoor"]);
});
