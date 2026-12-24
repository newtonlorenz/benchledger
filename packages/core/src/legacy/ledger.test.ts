import { describe, expect, it } from "vitest";
import { takeStock } from "./ledger.js";
import type { OldEvent, OldItem, OldState } from "./read.js";

const DAY = (day: number): string => `2026-10-0${day}T10:00:00.000Z`;

function thing(state: OldState, sourceStatus: string, claimed: number): OldItem {
  return {
    id: "thing", name: "Thing", kind: "other", category: null, parentCategory: null, state, sourceStatus, claimed, unit: "g", reusePolicy: null, brand: null, model: null, variant: null, sku: null,
    description: null, notes: null, location: null, condition: null, tags: [], links: [], evidence: { source: null, note: null, observedAt: null }, dimensions: {},
    purchase: { vendor: null, orders: [], ordered: null, unitPrice: null, currency: null, other: [] }, hadEmailReference: false, product: null, offers: [], images: [],
    createdAt: DAY(1), updatedAt: DAY(9), retiredAt: null
  };
}

const event = (kind: string, quantity: number, day: number, more: Partial<OldEvent> = {}): OldEvent => ({
  id: `${kind}-${day}`, itemId: "thing", kind, absolute: false, quantity, unit: "g", reason: null, actor: "human", evidence: {}, at: DAY(day), createdAt: DAY(day), ...more
});
const counted = (quantity: number, day: number, evidence: OldEvent["evidence"] = {}): OldEvent => event("adjustment", quantity, day, { absolute: true, evidence });

describe("what was on the shelf", () => {
  it("starts from the claim for things that were delivered but never counted", () => {
    expect(takeStock(thing("delivered_uncounted", "delivered_uncounted", 10), [event("consume", 4, 2)], 0)).toMatchObject({ quantity: 6, confidence: "unverified", countedAt: null, onOrder: 0 });
  });

  it("starts from nothing for counted things, whatever was claimed", () => {
    expect(takeStock(thing("physically_counted", "physically_confirmed", 99), [counted(5, 2), event("receipt", 3, 3)], 0)).toMatchObject({ quantity: 8, confidence: "counted", countedAt: DAY(2) });
  });

  it("starts from the claim a first count replaced, because earlier use drew on it", () => {
    const shelf = takeStock(thing("physically_counted", "physically_confirmed", 7), [event("consume", 2, 2), counted(7, 3, { claimedBaseline: 10 })], 0);
    expect(shelf.movements.map(({ delta, after }) => [delta, after])).toEqual([[10, 10], [-2, 8], [-1, 7]]);
    expect(shelf.doubts).toEqual([]);
  });

  it("replays by when things happened, then by when they were written down", () => {
    const shelf = takeStock(thing("physically_counted", "physically_confirmed", 0), [event("consume", 1, 4), counted(5, 3, {}), { ...counted(2, 3), id: "later", createdAt: DAY(5) }], 0);
    expect(shelf.quantity).toBe(1);
  });

  it("adds decimals without dust", () => {
    expect(takeStock(thing("physically_counted", "physically_confirmed", 0), [counted(0.1, 2), event("receipt", 0.2, 3)], 0).quantity).toBe(0.3);
  });

  it("never counts an order as stock", () => {
    expect(takeStock(thing("ordered_unverified", "ordered_unverified", 4), [], 0)).toMatchObject({ quantity: 0, onOrder: 4, movements: [], doubts: [] });
  });

  it("treats something ordered but already used as here, and asks for a count", () => {
    const shelf = takeStock(thing("ordered_unverified", "ordered_unverified", 4), [event("consume", 1, 2)], 0);
    expect(shelf).toMatchObject({ quantity: 3, onOrder: 0, confidence: "unverified" });
    expect(shelf.doubts).toEqual([expect.stringContaining("check how much is there")]);
  });

  it("asks for a count when an item was called counted without any history", () => {
    const shelf = takeStock(thing("physically_counted", "physically_confirmed", 12), [], 0);
    expect(shelf).toMatchObject({ quantity: 0, confidence: "unverified" });
    expect(shelf.doubts).toEqual(["Thing says 12 g was counted, but the old stock history has nothing for it, so the old app showed none. Count it again."]);
  });

  it("shows the recorded amount for things marked allocated or unknown, as the old app did", () => {
    expect(takeStock(thing("unknown", "unknown", 3), [event("receipt", 9, 2)], 0)).toMatchObject({ quantity: 3, confidence: "unverified" });
    expect(takeStock(thing("allocated", "unknown", 3), [], 0)).toMatchObject({ quantity: 3 });
  });

  it("has none left of what was used up", () => {
    const shelf = takeStock(thing("consumed", "unknown", 3), [], 0);
    expect(shelf.quantity).toBe(0);
    expect(shelf.movements.map(({ kind, delta }) => [kind, delta])).toEqual([["add", 3], ["use", -3]]);
  });

  it("stops at none when more was used than there was", () => {
    const shelf = takeStock(thing("physically_counted", "physically_confirmed", 0), [counted(2, 2), event("consume", 5, 3), event("receipt", 4, 4)], 0);
    expect(shelf.movements.map(({ delta, after }) => [delta, after])).toEqual([[2, 2], [-2, 0], [4, 4]]);
    expect(shelf).toMatchObject({ quantity: 4, confidence: "unverified" });
  });

  it("mentions stock marked as in use only when no project holds it", () => {
    const events = [counted(10, 2), event("allocate", 4, 3), event("release", 1, 4)];
    expect(takeStock(thing("physically_counted", "physically_confirmed", 0), events, 3)).toMatchObject({ quantity: 10, heldLoose: 0, bookkeeping: 2 });
    expect(takeStock(thing("physically_counted", "physically_confirmed", 0), events, 0).heldLoose).toBe(3);
  });
});
