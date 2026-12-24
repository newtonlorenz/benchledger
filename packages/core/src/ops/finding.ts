/** "Do I have this?" Matches words against stock and against what is on its way. */
import type { ArrivingLine, Specs, StockResult } from "../contract/index.js";
import { has, termsOf, weigh, wordsIn } from "../rules/match.js";
import type { Words } from "../rules/match.js";
import { sameNameKey } from "../rules/words.js";
import { asCode } from "../store/tables.js";
import type { ItemRow } from "../store/tables.js";
import type { Handler } from "./context.js";
import { Views } from "./views.js";

export const find_stock: Handler<"find_stock"> = (ctx, input) => {
  const { store } = ctx;
  const views = new Views(store);
  const place = input.location ? sameNameKey(input.location) : null;
  const fits = (row: ItemRow): boolean => !input.status || (input.status === "on_order" ? views.onOrder(row.id) > 0 : views.itemBrief(row).status === input.status);
  const pool = store.list("items", { where: input.archived ? `"archivedAt" IS NOT NULL` : `"archivedAt" IS NULL`, orderBy: `"name" COLLATE NOCASE` }).filter((row) =>
    (!input.kind || row.kind === input.kind) &&
    (!input.category || sameNameKey(row.category ?? "") === sameNameKey(input.category)) &&
    (!place || ` ${sameNameKey(row.location ?? "")} `.includes(` ${place} `)) &&
    fits(row));
  const byId = new Map(pool.map((row) => [row.id, row]));
  // Nobody knows the kind or the place of something that was never here.
  const anywhere = !input.kind && !input.category && !place && !input.archived && (!input.status || input.status === "on_order");
  const coming = views.arriving().filter((line) => (line.itemId && views.itemRow(line.itemId) ? byId.has(line.itemId) : anywhere));
  const limit = input.limit ?? (input.queries?.length ? 10 : 200);
  const answer = (query: string | null, rows: readonly ItemRow[], onOrder: ArrivingLine[], partial = false): StockResult =>
    ({ query, items: rows.slice(0, limit).map((row) => views.item(row)), total: rows.length, partial, onOrder });
  if (!input.queries?.length) return { results: [answer(null, pool, coming)] };

  const records = new Map(pool.map((row) => [row.id, { name: wordsIn([row.name]), all: wordsIn(describe(row)) }]));
  return {
    results: input.queries.map((query) => {
      const code = asCode(query) ?? store.aliasOf(query);
      const direct = code ? byId.get(code) : undefined;
      if (direct) return answer(query, [direct], coming.filter((line) => line.itemId === direct.id));
      const terms = termsOf(query);
      const holds = (record: Words): boolean => terms.length > 0 && terms.every((term) => has(record, term));
      const found = pool.filter((row) => holds(records.get(row.id)!.all));
      const onOrder = coming.filter((line) => found.some((row) => row.id === line.itemId) || holds(wordsIn([line.name, store.get("needs", line.needId)?.name])));
      if (found.length || onOrder.length) return answer(query, closestFirst(found, (row) => likeness(row, records.get(row.id)!.name, terms)), onOrder);
      return answer(query, closest(pool, records, terms), [], true);
    })
  };
};

/** What an item is, in words. Its place, its shop and what is noted about it do not make it the thing asked for. */
const describe = (row: ItemRow): (string | null)[] => [row.name, row.brand, row.model, row.category, row.kind, ...row.tags, ...specWords(row.specs)];

const UNITS = "mm|cm|m|g|kg|v|a|w|ma|mah|ohm|k|nf|uf|pf|ml|l";
const UNIT = new RegExp(`^(${UNITS})$`, "iu");
const UNIT_IN_NAME = new RegExp(`_(${UNITS})$`, "iu");
/** Values only: a sensor with a `supply_v` is not a power supply. */
const specWords = (specs: Specs): string[] => Object.entries(specs).map(([name, value]) => `${value}${UNIT_IN_NAME.exec(name)?.[1] ?? ""}`);

function closestFirst<T>(rows: readonly T[], score: (row: T) => number): T[] {
  return rows.map((row) => ({ row, score: score(row) })).sort((a, b) => b.score - a.score).map(({ row }) => row);
}

/** How much of the question the name answers, and how little else it says. A part comes before the tool that goes with it. */
function likeness(row: ItemRow, name: Words, terms: readonly string[]): number {
  const named = terms.filter((term) => has(name, term)).length;
  return named / terms.length + named / (2 * name.size) - (row.kind === "tool" || row.kind === "machine" ? 0.3 : 0);
}

/** Half the workshop is 2.5 mm, and most names have a word with an O in front. So a number, a unit or a letter alone does not make two things alike. */
export const saysWhat = (term: string): boolean => term.length > 1 && !/^\d/u.test(term) && !UNIT.test(term);

/** The few items that come nearest. */
function closest(pool: readonly ItemRow[], records: ReadonlyMap<string, { name: Words; all: Words }>, terms: readonly string[]): ItemRow[] {
  const weights = weigh(terms, [...records.values()].map(({ all }) => all));
  const real = terms.filter(saysWhat);
  const near = pool.filter((row) => (real.length ? real : terms).flatMap((term) => term.split("-")).some((term) => [...records.get(row.id)!.name].some((word) => word.startsWith(term))));
  const score = (row: ItemRow): number => [...weights].reduce((sum, [term, weight]) => (has(records.get(row.id)!.all, term) ? sum + weight : sum), 0);
  const best = near.reduce((most, row) => Math.max(most, score(row)), 0);
  return closestFirst(near.filter((row) => score(row) >= best / 2), (row) => score(row) + likeness(row, records.get(row.id)!.name, terms)).slice(0, 5);
}
