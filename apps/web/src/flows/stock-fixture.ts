/** A stock item for tests of the parts that only calculate. */
import type { Item } from "@benchledger/core/contract";

export const anItem = (id: string, name: string, more: Partial<Item> = {}): Item => ({
  id, rev: 1, name, kind: "part", category: null, quantity: null, unit: "pcs", level: null, confidence: "unverified", countedAt: null, status: "unknown", available: null, setAside: 0, onOrder: 0,
  location: null, lowAt: null, want: null, brand: null, model: null, specs: {}, tags: [], notes: null, url: null, supplier: null, unitCost: null, currency: null, photoId: null, photoIds: [], builtInto: null,
  machine: null, archivedAt: null, createdAt: "2026-05-01T10:00:00.000Z", updatedAt: "2026-05-01T10:00:00.000Z",
  ...more
} as Item);
