import { describe, expect, it } from "vitest";
import { reverseStock } from "../rules/stock.js";
import { Store } from "./store.js";
import type { ChangeEvent, NewRow } from "./store.js";

const actor = { kind: "agent", name: "Claude Code" } as const;
const item = (name: string, more: Partial<NewRow<"items">> = {}): NewRow<"items"> => ({
  name, kind: "part", category: null, quantity: 10, unit: "pcs", level: null, confidence: "counted", countedAt: null, location: null, lowAt: null, want: null, brand: null, model: null, specs: {},
  tags: [], notes: null, url: null, supplier: null, unitCost: null, currency: null, photoIds: [], machine: null, archivedAt: null, ...more
});
const add = (store: Store, name: string, more?: Partial<NewRow<"items">>) => store.write(actor, "test", (tx) => tx.insert("items", item(name, more)));

describe("writing", () => {
  it("gives short codes, records who did what and tells listeners once", () => {
    const store = new Store();
    const seen: ChangeEvent[] = [];
    store.onChange((event) => seen.push(event));
    const row = store.write(actor, "save_stock", (tx) => {
      const saved = tx.insert("items", item("M3 nut", { specs: { size: "M3" }, tags: ["fastener"] }));
      tx.say("Added M3 nut");
      return saved;
    });
    expect(row).toMatchObject({ id: "I-1", rev: 1 });
    expect(store.get("items", "I-1")).toMatchObject({ specs: { size: "M3" }, tags: ["fastener"], machine: null });
    expect(store.listActivity()).toMatchObject([{ id: "A-1", summary: "Added M3 nut", actor, refs: ["I-1"], op: "save_stock" }]);
    expect(seen).toEqual([{ activityId: "A-1", op: "save_stock", projectId: null, refs: ["I-1"], tables: ["items"], actor }]);
  });

  it("leaves nothing behind when the work fails, and stays usable", () => {
    const store = new Store();
    expect(() => store.write(actor, "x", (tx) => {
      tx.insert("items", item("Ghost"));
      throw new Error("no");
    })).toThrow("no");
    expect(store.list("items")).toEqual([]);
    expect(store.search("ghost")).toEqual([]);
    expect(add(store, "Real").id).toBe("I-1");
  });

  it("records nothing when nothing changed", () => {
    const store = new Store();
    add(store, "Nut");
    store.write(actor, "x", (tx) => tx.update("items", "I-1", { name: "Nut", tags: [] }));
    expect(store.get("items", "I-1")!.rev).toBe(1);
    expect(store.listActivity()).toHaveLength(1);
  });

  it("refuses to overwrite a newer change", () => {
    const store = new Store();
    add(store, "Nut");
    store.write(actor, "x", (tx) => tx.update("items", "I-1", { name: "Nut M3" }, { ifRev: 1 }));
    expect(() => store.write(actor, "x", (tx) => tx.update("items", "I-1", { name: "Other" }, { ifRev: 1 }))).toThrow(/was changed since you read it/u);
  });

  it("a broken listener does not undo a saved change", () => {
    const store = new Store();
    store.onChange(() => {
      throw new Error("listener");
    });
    add(store, "Nut");
    expect(store.count("items")).toBe(1);
  });
});

describe("search", () => {
  it("finds words in any order, by prefix, across spellings, and forgets removed things", () => {
    const store = new Store();
    add(store, "M3 x 8 heat-set insert", { brand: "Ruthex", location: "Drawer 4" });
    add(store, "PETG Crème brûlée");
    add(store, "0.4 mm nozzle");
    const ids = (query: string) => store.search(query).map((hit) => hit.id);
    expect(ids("insert m3x8")).toEqual(["I-1"]);
    expect(ids("heatset")).toEqual(["I-1"]);
    expect(ids("ruth")).toEqual(["I-1"]);
    expect(ids("creme brulee")).toEqual(["I-2"]);
    expect(ids("0.4mm")).toEqual(["I-3"]);
    expect(ids(`"*) OR NEAR(`)).toEqual([]);
    store.write(actor, "x", (tx) => tx.remove("items", "I-1"));
    expect(ids("insert")).toEqual([]);
    store.rebuildSearch();
    expect(ids("nozzle")).toEqual(["I-3"]);
  });

  it("finds a word at the very end of a long note", () => {
    const store = new Store();
    add(store, "Crucible", { notes: `${"heat ".repeat(1100)}zirconium` });
    expect(store.search("zirconium").map((hit) => hit.id)).toEqual(["I-1"]);
    expect(store.search("zirconium")[0]!.snippet.length).toBeLessThanOrEqual(4000);
  });
});

describe("reading inside a change", () => {
  it("reads a table once and keeps up with the changes made since", () => {
    const store = new Store();
    add(store, "Nut");
    add(store, "Bolt");
    store.write(actor, "x", (tx) => {
      const names = () => [...tx.rows("items").values()].map((row) => row.name);
      expect(names()).toEqual(["Nut", "Bolt"]);
      expect(tx.rows("items").get("I-1")).toBe(tx.rows("items").get("I-1"));
      tx.update("items", "I-1", { name: "Lock nut" });
      tx.insert("items", item("Washer"));
      tx.remove("items", "I-2");
      expect(names()).toEqual(["Lock nut", "Washer"]);
      tx.restore("items", "I-2");
      expect(names()).toContain("Bolt");
    });
  });
});

describe("undo", () => {
  const undo = (store: Store, id: string) => store.write(actor, "undo", (tx) => void tx.undo(id, reverseStock));

  it("reverses inserts, edits and removals, and can be undone itself", () => {
    const store = new Store();
    add(store, "Nut");
    store.write(actor, "edit", (tx) => tx.update("items", "I-1", { name: "Bolt", location: "Bin 2" }));
    undo(store, "A-2");
    expect(store.get("items", "I-1")).toMatchObject({ name: "Nut", location: null });
    undo(store, "A-3");
    expect(store.get("items", "I-1")!.name).toBe("Bolt");
    // What was done again is a change of its own. The first one stays undone.
    expect(store.activity("A-2")!.undoneAt).not.toBeNull();
    store.write(actor, "x", (tx) => tx.remove("items", "I-1"));
    undo(store, "A-5");
    expect(store.get("items", "I-1")!.name).toBe("Bolt");
  });

  it("refuses when someone has built on the change", () => {
    const store = new Store();
    add(store, "Nut");
    store.write(actor, "edit", (tx) => tx.update("items", "I-1", { name: "Bolt" }));
    store.write(actor, "edit", (tx) => tx.update("items", "I-1", { name: "Screw" }));
    expect(() => undo(store, "A-2")).toThrow(/^Undo this first: Changed I-1\./u);
    expect(() => undo(store, "A-1")).toThrow(/^Undo this first: Changed I-1\./u);
    undo(store, "A-3");
    undo(store, "A-2");
    expect(() => undo(store, "A-2")).toThrow(/already been undone/u);
    expect(() => undo(store, "A-99")).toThrow(/no activity/u);
  });

  it("can go back and forth as often as you like", () => {
    const store = new Store();
    add(store, "Nut");
    for (const id of ["A-1", "A-2", "A-3", "A-4", "A-5"]) undo(store, id);
    expect(store.get("items", "I-1")).toBeUndefined();
    expect(() => undo(store, "A-1")).toThrow(/already been undone/u);
  });

  it("does not take back something done again once others have built on it", () => {
    const store = new Store();
    add(store, "Nut");
    undo(store, "A-1");
    undo(store, "A-2");
    store.write(actor, "edit", (tx) => tx.update("items", "I-1", { name: "Bolt" }));
    expect(() => undo(store, "A-3")).toThrow(/^Undo this first: Changed I-1\./u);
  });
});
