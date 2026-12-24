import { expect, it } from "vitest";
import { pointingNowhere } from "./links.js";
import { Store } from "./store.js";
import { TABLES, TABLE_NAMES } from "./tables.js";
import type { BaseRow } from "./tables.js";

/** Where a thing belongs is looked after elsewhere, and stock history is never rewritten. */
const HOMES = ["projectId", "versionId", "currentVersionId"];

it("knows every column that names another thing, so a new one cannot go on pointing at something that is gone", () => {
  const store = new Store();
  const forgotten = TABLE_NAMES.filter((table) => table !== "stock_events").flatMap((table) =>
    Object.keys(TABLES[table].columns).filter((column) => /Ids?$/u.test(column) && !HOMES.includes(column)).filter((column) => {
      const row = { id: "X-1", [column]: column.endsWith("s") ? ["I-404"] : "I-404" } as unknown as BaseRow;
      return !(column in (pointingNowhere(store, table, row)?.patch ?? {}));
    }).map((column) => `${table}.${column}`)
  );
  expect(forgotten).toEqual([]);
  store.close();
});
