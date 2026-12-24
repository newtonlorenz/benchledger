import type { ItemBrief, Order, ToBuy } from "@benchledger/core/contract";
import { describe, expect, it } from "vitest";
import { blankLine, draftOf, mergeParsed, orderPayload, readLine, totalOf } from "./order-draft.js";
import type { DraftLine } from "./order-draft.js";
import { inUnit, likeness, matches, purposes, sureMatch } from "./order-match.js";
import { parseOrder } from "./order-parse.js";

const item = (over: Partial<ItemBrief>): ItemBrief => ({ id: "I-1", name: "M3 nut", kind: "part", unit: "pcs", quantity: 4, location: null, ...over }) as ItemBrief;
const need = (over: Partial<ToBuy>): ToBuy => ({ id: "L-1", name: "USB-C dimmer module", quantity: 1, unit: "pcs", spec: null, item: null, projectId: "P-1", projectName: "Bedside lamp", reason: "project", offers: [], ...over }) as ToBuy;
const order = (over: Partial<Order> = {}): Order => ({
  id: "O-1", supplier: "Bolt shop", number: "B-1", status: "ordered", orderedAt: "2026-05-01", expectedAt: null, arrivedAt: null, url: null, trackingUrl: null, total: 12.5, shipping: null, currency: "EUR", note: null,
  lines: [{ id: "1", name: "M3 nut", itemId: "I-1", needId: null, projectId: null, projectName: null, quantity: 100, unit: "pcs", received: 0, counted: false, price: 3.2 }], ...over
}) as Order;

describe("telling what an ordered thing is for", () => {
  it("sees through the ways a shop writes a name", () => {
    expect(likeness("M3 x 8 mm screw", "m3x8mm Screw")).toBe(1);
    expect(likeness("USB-C dimmer module", "USB-C dimmer module 5V PWM")).toBeGreaterThanOrEqual(0.8);
    expect(likeness("Screw M3", "Screw M4")).toBeLessThan(0.8);
    expect(likeness("Module", "USB-C dimmer module")).toBeLessThan(0.8);
    expect(likeness("", "Screw")).toBe(0);
  });

  it("prefers the project that waits over the shelf, and offers no machines", () => {
    const all = purposes({ toBuy: [need({ id: "L-7", name: "M3 nut", quantity: 20, item: item({}) })], stock: [item({ location: "Drawer 3" }), item({ id: "I-2", name: "M3 nut press", kind: "machine" })] });
    expect(sureMatch("M3 nut", all)).toMatchObject({ needId: "L-7", projectName: "Bedside lamp" });
    expect(matches("M3 nut", all).map(({ purpose }) => [purpose.needId, purpose.itemId])).toEqual([["L-7", "I-1"], [null, "I-1"]]);
    expect(sureMatch("Sandpaper", all)).toBeNull();
  });

  it("does not list something wished for twice", () => {
    expect(purposes({ toBuy: [need({ id: "I-1", name: "M3 nut", projectId: null, projectName: null, item: item({}) })], stock: [item({})] })).toHaveLength(1);
  });

  it("thinks of the project that waits for this very thing under a name of its own", () => {
    expect(sureMatch("M3 nut", purposes({ toBuy: [need({ id: "L-7", name: "Fasteners", item: item({}) })], stock: [item({})] }))).toMatchObject({ needId: "L-7" });
  });

  it("still knows what a line on the order is for, and any project can be chosen", () => {
    const lines = order({ lines: [{ ...order().lines[0]!, needId: "L-7", projectId: "P-1", projectName: "Bedside lamp" }] }).lines;
    const known = purposes({ toBuy: [], stock: [], lines, projects: [{ id: "P-2", name: "Tool shelf" }] });
    expect(readLine(draftOf(order({ lines })).lines[0]!, known).purpose).toMatchObject({ needId: "L-7", projectName: "Bedside lamp" });
    expect(readLine(blankLine({ name: "Felt pads", purpose: { needId: null, itemId: null, projectId: "P-2" } }), known)).toMatchObject({ quantity: 1, unit: "pcs", purpose: { projectName: "Tool shelf" } });
    expect(sureMatch("Tool shelf", known)).toBeNull();
  });

  it("converts only what can be converted", () => {
    expect(inUnit(1.5, "kg", "g")).toBe(1500);
    expect(inUnit(3, "pack", "pack")).toBe(3);
    expect(inUnit(3, "pcs", "g")).toBeNull();
  });
});

describe("an order being written down", () => {
  const all = purposes({ toBuy: [need({ quantity: 2 })], stock: [item({ location: "Drawer 3" }), item({ id: "I-9", name: "PLA black", unit: "g" })] });

  it("fills the gaps with what is waited for, but does not guess a weight", () => {
    expect(readLine(blankLine({ name: "usb-c dimmer module" }), all)).toMatchObject({ quantity: 2, unit: "pcs", price: null, purpose: { needId: "L-1" } });
    expect(readLine(blankLine({ name: "PLA black" }), all)).toMatchObject({ quantity: null, unit: "g" });
    expect(readLine(blankLine({ name: "Sandpaper", price: "1,20" }), all)).toMatchObject({ quantity: 1, unit: "pcs", price: 1.2, purpose: null });
    expect(readLine(blankLine({ name: "Sandpaper", quantity: "some" }), all).quantity).toBeNull();
  });

  it("lets a pasted text fill what is empty and correct the amounts, not what was typed", () => {
    const draft = { ...draftOf(undefined, { lines: [{ needId: "L-1", name: "USB-C dimmer module", quantity: 1, unit: "pcs" }] }), supplier: "Volt and Wire" };
    const merged = mergeParsed(draft, parseOrder("Order at Another shop\n3 x USB-C dimmer module 5V €20.70\n2 x Fuse €1.00\nShipping €4.90\nTotal €26.60", { now: new Date("2026-05-01") }), all);
    expect(merged).toMatchObject({ supplier: "Volt and Wire", shipping: "4.90", total: "26.60", currency: "EUR" });
    expect(merged.lines.map(({ name, quantity, price, purpose }) => ({ name, quantity, price, purpose }))).toEqual([
      { name: "USB-C dimmer module", quantity: "3", price: "20.70", purpose: { needId: "L-1", itemId: null, projectId: null } },
      { name: "Fuse", quantity: "2", price: "1", purpose: "auto" }
    ]);
  });

  it("does not take two spools for two grams", () => {
    const [line] = mergeParsed(draftOf(undefined), parseOrder("2 x PLA black €38.00"), all).lines;
    expect(line).toMatchObject({ name: "PLA black", quantity: "2", unit: "pcs", price: "38" });
    const asked = draftOf(undefined, { lines: [{ name: "PLA black", quantity: 800, unit: "g" }] });
    expect(mergeParsed(asked, parseOrder("2 x PLA black 1 kg €38.00"), all).lines).toMatchObject([{ quantity: "2", unit: "kg" }]);
  });

  it("counts what is kept in pieces in pieces, and leaves how big one is in the name", () => {
    const shelf = purposes({ toBuy: [], stock: [item({ id: "I-2", name: "Hardwax oil, clear" }), item({ id: "I-3", name: "Epoxy" }), item({ id: "I-4", name: "Wood glue", unit: "bottle" }), item({ id: "I-5", name: "Boiled linseed oil 250 ml" })] });
    const pasted = (text: string, draft = draftOf(undefined)) => mergeParsed(draft, parseOrder(text), shelf).lines.map((line) => [line.name, readLine(line, shelf).quantity, readLine(line, shelf).unit, readLine(line, shelf).purpose?.itemId]);
    expect(pasted("1 x Hardwax oil, clear 375 ml €31.00")).toEqual([["Hardwax oil, clear 375 ml", 1, "pcs", "I-2"]]);
    expect(pasted("2 x Epoxy 500 ml €24.00\nWood glue 750 g €9.00\nhardwax oil, clear 375 ml €31")).toEqual([["Epoxy 500 ml", 2, "pcs", "I-3"], ["Wood glue 750 g", 1, "bottle", "I-4"], ["Hardwax oil, clear 375 ml", 1, "pcs", "I-2"]]);
    // On the shopping list it has its name already.
    expect(pasted("3 x Hardwax oil, clear 375 ml €93.00", draftOf(undefined, { lines: [{ itemId: "I-2", name: "Hardwax oil, clear", quantity: 1, unit: "pcs" }] }))).toEqual([["Hardwax oil, clear", 3, "pcs", "I-2"]]);
    // Another size is another thing, and what is new is still measured.
    expect(pasted("1 x Boiled linseed oil 500 ml €8.00\n1 x Teak oil 1 l €12.00")).toEqual([["Boiled linseed oil 500 ml", 1, "pcs", undefined], ["Teak oil", 1, "l", undefined]]);
  });

  it("starts with the prices of the shopping list, in their currency when they share one", () => {
    const line = (name: string, price: number | null, currency: string | null) => ({ name, quantity: 1, unit: "pcs", price, currency });
    const draft = draftOf(undefined, { supplier: "Oak and Ember", lines: [line("Walnut blank", 31, "EUR"), line("Felt pads", 3.5, "EUR"), line("Wax", null, null)] });
    expect([draft.currency, ...draft.lines.map((one) => one.price)]).toEqual(["EUR", "31", "3.50", ""]);
    expect(orderPayload(draft, draft, [])).toMatchObject({ supplier: "Oak and Ember", currency: "EUR", lines: [{ price: 31 }, { price: 3.5 }, { price: null }] });
    // One order has one currency, so prices in two say nothing about it.
    const mixed = draftOf(undefined, { lines: [line("Walnut blank", 31, "EUR"), line("Felt pads", 40, "SEK")] });
    expect([mixed.currency, ...mixed.lines.map((one) => one.price)]).toEqual(["", "", ""]);
  });

  it("does not turn the euros of the shopping list into the dollars of the shop", () => {
    const line = (name: string, price: number) => ({ name, quantity: 1, unit: "pcs", price, currency: "EUR" });
    const draft = draftOf(undefined, { lines: [line("Butt hinge", 1.2), line("Walnut blank", 31)] });
    const merged = mergeParsed(draft, parseOrder("1 x Butt hinge $2.10\nShipping $5.00"), []);
    expect(merged).toMatchObject({ currency: "USD", lines: [{ name: "Butt hinge", price: "2.10" }, { name: "Walnut blank", price: "" }] });
    // In the same money the price of the list still helps.
    expect(mergeParsed(draft, parseOrder("1 x Butt hinge €2.10"), []).lines[1]).toMatchObject({ price: "31" });
  });

  it("keeps a line that has an amount or a price and no name, and leaves out one with nothing in it", () => {
    const start = draftOf(undefined);
    expect(orderPayload({ ...start, supplier: "Bolt shop", lines: [blankLine({ quantity: "3", price: "12.50" }), blankLine()] }, start, all)).toMatchObject({ total: 12.5, lines: [{ name: "", quantity: 3 }] });
  });

  it("reads amounts and prices the way the rest of the app does", () => {
    expect(readLine(blankLine({ name: "Washer", quantity: "1,000", price: "1,299" }), all)).toMatchObject({ quantity: 1000, price: 1299 });
    expect(readLine(blankLine({ name: "PLA black", quantity: "1.5 kg", price: "€19.90" }), all)).toMatchObject({ quantity: 1500, unit: "g", price: 19.9 });
  });

  it("sends a new order whole", () => {
    const start = draftOf(undefined);
    const lines = [blankLine({ name: "M3 nut", quantity: "50", price: "2" }), blankLine({ name: "Fuse", purpose: { needId: null, itemId: null, projectId: null } }), blankLine({ name: "Tape", price: "1" }), blankLine()];
    expect(orderPayload({ ...start, supplier: " Bolt shop ", shipping: "3,50", url: "shop.example/o/1", lines }, start, all)).toEqual({
      supplier: "Bolt shop", shipping: 3.5, url: "https://shop.example/o/1",
      lines: [{ name: "M3 nut", unit: "pcs", price: 2, quantity: 50, need: null, item: "I-1" }, { name: "Fuse", unit: "pcs", price: null, quantity: 1, need: null, item: null }, { name: "Tape", unit: "pcs", price: 1, quantity: 1, need: null }]
    });
  });

  it("adds up the total when nobody typed one, and keeps it right when a price changes", () => {
    const start = draftOf(undefined);
    const lines = [blankLine({ name: "Clamp", price: "9,30" }), blankLine({ name: "Tape", price: "2" })];
    expect(orderPayload({ ...start, supplier: "Bolt shop", shipping: "3.50", lines }, start, all).total).toBe(14.8);
    expect(orderPayload({ ...start, supplier: "Bolt shop", total: "12", lines }, start, all).total).toBe(12);
    const added = order({ total: 3.2 });
    const before = draftOf(added);
    expect(before.total).toBe("");
    expect(orderPayload({ ...before, lines: [{ ...before.lines[0]!, price: "4" }] }, before, all, added).total).toBe(4);
  });

  it("keeps the total of an order when something without a price is added to it", () => {
    const paid45 = order({ total: 45, shipping: 5, lines: [{ ...order().lines[0]!, price: 40 }] });
    const start = draftOf(paid45);
    const more = { ...start, lines: [...start.lines, blankLine({ name: "Free sample screws" })] };
    expect(orderPayload(more, start, all, paid45)).not.toHaveProperty("total");
    expect(totalOf(more, start, paid45)).toBe(45);
    // Somebody who empties the field means it.
    const odd = order({ total: 50, shipping: 5, lines: [{ ...order().lines[0]!, price: null }] });
    expect(orderPayload({ ...draftOf(odd), total: "" }, draftOf(odd), all, odd)).toMatchObject({ total: null });
  });

  it("sends only what changed when an order is edited", () => {
    const existing = order({ lines: [...order().lines, { ...order().lines[0]!, id: "2", name: "Fuse", itemId: null, quantity: 2, price: null }] });
    const start = draftOf(existing);
    expect(orderPayload(start, start, all, existing)).toEqual({ order: "O-1" });
    const [nuts] = start.lines as [DraftLine];
    expect(orderPayload({ ...start, note: "Ring twice", total: "", lines: [{ ...nuts, quantity: "200" }] }, start, all, existing)).toEqual({
      order: "O-1", note: "Ring twice", total: 3.2, lines: [{ id: "2", remove: true }, { id: "1", name: "M3 nut", unit: "pcs", price: 3.2, quantity: 200 }]
    });
  });

  it("names the lines that stay when one is added, so that a new one does not end up in an old one", () => {
    const start = draftOf(order());
    expect(orderPayload({ ...start, lines: [...start.lines, blankLine({ name: "M3 nut", quantity: "5" })] }, start, [], order()).lines).toEqual([{ id: "1" }, { name: "M3 nut", unit: "pcs", price: null, quantity: 5 }]);
  });
});
