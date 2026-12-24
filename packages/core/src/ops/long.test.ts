/** Hundreds of ordinary changes in a random but fixed order, taken back and done again in between. Whatever comes first, the books are right. */
import { describe, expect, it } from "vitest";
import { BenchError } from "../contract/index.js";
import type { OpInput, OpName } from "../contract/index.js";
import { convert } from "../rules/units.js";
import type { Store } from "../store/store.js";
import { TABLES, TABLE_NAMES } from "../store/tables.js";
import type { BaseRow, TableName } from "../store/tables.js";
import { workshop } from "../testing/bench.js";
import type { Workshop } from "../testing/bench.js";
import { Views } from "./views.js";

const STEPS = 450;
const NAMES = ["PETG clear", "PLA white", "M3 insert", "Wood screw", "Magnet", "Steel rod", "Perfboard", "Hinge"];
/** The smallest file that is taken for a picture. */
const PNG = "iVBORw0KGgo=";

/** The same numbers for the same seed, on every machine. */
function dice(seed: number): { upTo: (most: number) => number; one: <T>(of: readonly T[]) => T } {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const upTo = (most: number): number => Math.floor(next() * (most + 1));
  return { upTo, one: (of) => of[upTo(of.length - 1)]! };
}

/** Everything somebody did, in order, by the code it has now. Doing something again gives it a new code, but not a new place. */
type Done = { now: string; first: string; stands: boolean }[];

const live = (store: Store): [TableName, BaseRow][] => TABLE_NAMES.flatMap((table) => store.list(table).map((row): [TableName, BaseRow] => [table, row]));

/** What the changes that stand come to, and what each run gave back beyond what it took, worked out without the rules that undo uses. */
function amounts(store: Store, done: Done): { known: Map<string, { amount: number | null; unit: string }>; extra: string[] } {
  const known = new Map<string, { amount: number | null; unit: string }>();
  const taken = new Map<string, number>();
  const events = new Map(store.list("stock_events").map((event) => [event.id, event]));
  for (const { first } of done.filter((entry) => entry.stands)) {
    for (const { table, id, kind, ledger, fields } of store.activity(first)!.changes) {
      if (table === "items" && !ledger && fields?.quantity) {
        const [before, after] = fields.quantity;
        const was = known.get(id) ?? { amount: null, unit: "pcs" };
        const unit = (fields.unit?.[1] as string | undefined) ?? was.unit;
        known.set(id, { unit, amount: after === null || was.amount === null || before === null ? null : convert(was.amount, was.unit, unit) });
      }
      if (table !== "stock_events" || kind !== "insert") continue;
      const event = events.get(id)!;
      const use = `${event.runId} of ${event.itemId}`;
      if (event.runId) taken.set(use, (taken.get(use) ?? 0) - (convert(event.delta, event.unit, "g") ?? event.delta));
      const was = known.get(event.itemId) ?? { amount: null, unit: event.unit };
      const before = was.amount === null ? null : convert(was.amount, was.unit, event.unit);
      const starts = event.kind === "add" || event.kind === "receive";
      known.set(event.itemId, { unit: event.unit, amount: event.kind === "count" || event.kind === "estimate" ? event.after : before === null && !starts ? null : (before ?? 0) + event.delta });
    }
  }
  return { known, extra: [...taken].filter(([, amount]) => amount < -0.01).map(([use]) => `${use} gave back more than it took`) };
}

const codesIn = (value: unknown, key = ""): string[] =>
  typeof value === "string" ? (/^[A-Z]-\d+$/u.test(value) && key !== "versionId" ? [value] : [])
  : value !== null && typeof value === "object" ? Object.entries(value).flatMap(([name, inner]) => codesIn(inner, Array.isArray(value) ? key : name)) : [];

/** What is wrong with the books. Nothing, one hopes. */
function wrong(store: Store, done: Done): string[] {
  const found: string[] = [];
  const views = new Views(store);
  const rows = live(store);
  const there = new Set(rows.map(([, row]) => row.id));
  const { known: come, extra } = amounts(store, done);
  found.push(...extra);
  for (const item of store.list("items", { includeDeleted: true })) {
    const sum = come.get(item.id);
    const expected = sum?.amount == null ? null : convert(sum.amount, sum.unit, item.unit);
    if ((expected === null) !== (item.quantity === null) || Math.abs((expected ?? 0) - (item.quantity ?? 0)) > 0.01) found.push(`${item.id} has ${item.quantity} ${item.unit}, but its changes come to ${expected}`);
    if (item.quantity !== null && item.level !== null) found.push(`${item.id} has an amount and a level`);
    if (item.deletedAt !== null || item.quantity === null) continue;
    const { available } = views.item(item);
    const kept = [...views.kept(item.id).values()].reduce((all, one) => all + one, 0);
    if (Math.abs(available! + kept - item.quantity) > 0.001) found.push(`${item.id}: ${available} free and ${kept} reserved are not ${item.quantity}`);
  }
  for (const [table, row] of rows) {
    if (table === "stock_events") continue;
    for (const code of codesIn({ ...row, id: null })) if (!there.has(code)) found.push(`${row.id} points at ${code}, which is gone`);
  }
  const findable = rows.filter(([table, row]) => TABLES[table].index?.(row as never)).map(([, row]) => row.id);
  const indexed = store.db.all<{ id: string }>("SELECT m.id FROM search_rows m JOIN search_index i ON i.rowid = m.rowid").map((row) => row.id);
  if ([...findable].sort().join() !== [...indexed].sort().join()) found.push("search does not know exactly what is there");
  return found;
}

/** Everything there is, without what only says when and how often it was written. */
const contents = (store: Store): unknown[] => live(store).filter(([table]) => table !== "stock_events").map(([, row]) => ({ ...row, rev: 0, updatedAt: "" }));

/** One ordinary thing somebody might do now. Nothing when there is nothing to do it with. */
function choose(store: Store, { upTo, one }: ReturnType<typeof dice>): [OpName, unknown] | undefined {
  const any = (table: TableName): string | undefined => {
    const rows = store.list(table);
    return rows.length ? one(rows).id : undefined;
  };
  const [item, project, run, order] = [any("items"), any("projects"), any("runs"), any("orders")];
  const stock = (line: object): [OpName, unknown] => ["save_stock", { items: [line] }];
  const material = () => ({ item, amount: upTo(60) });
  const what = upTo(29);
  if (!item || what === 0) return stock({ name: `${one(NAMES)} ${upTo(3)}`, unit: one(["g", "pcs", "kg"]), ...one([{ count: upTo(900) }, { estimate: upTo(900) }, { level: "low" }, { want: 3 }, {}]) });
  if (what <= 4) return stock({ item, ...one([{ count: upTo(900) }, { estimate: upTo(900) }]) });
  if (what <= 8) return stock({ item, ...one([{ use: upTo(80) }, { add: upTo(80) }]) });
  if (what === 9) return stock({ item, level: one(["plenty", "low", "out"]) });
  if (what === 10) return stock({ item, ...one([{ unit: "pack", count: upTo(9) }, { unit: "g", count: upTo(500) }, { unit: "kg", estimate: upTo(5) }]) });
  if (what === 11) return stock({ item, ...one([{ lowAt: upTo(50) }, { want: upTo(9) }, { location: one(["Shelf A", "Drawer 2", null]) }, { archived: one([true, false]) }]) });
  if (!project || what === 12) return ["save_project", { name: `Project ${upTo(1e6)}`, parts: [{ name: one(NAMES), quantity: 1 + upTo(9) }], tasks: [{ title: "Measure" }], checks: [{ name: "Fits" }], steps: [{ title: "Glue" }] }];
  if (what <= 15) return ["save_project", { project, parts: [{ name: one(NAMES), quantity: 1 + upTo(20), item, setAside: upTo(20), alternatives: [any("items")] }] }];
  if (what === 16) return ["save_project", { project, ...one([{ stage: "done" }, { stage: "make" }, { archived: true }, { archived: false }]) }];
  if (what === 17) return ["save_version", { project, changes: "Thicker" }];
  if (what === 18) return ["ask_maker", { project, questions: [{ title: "How many are left?", answer: "number", unit: "pcs", item }] }];
  if (what === 19) return ["add_notes", { notes: [{ type: "fact", title: `Width ${upTo(99)}`, value: "4", unit: "mm", project: one([project, null]), item, replaces: any("notes") }] }];
  if (what === 20) return ["add_file", one([{ project, name: one(["lid.md", "base.md"]), text: `Edition ${upTo(1e6)}` }, { item, project, name: "photo.png", base64: PNG }, { item, name: `p${upTo(9)}.png`, base64: PNG }])];
  if (!order || what === 21) return ["save_order", { supplier: "Shop", lines: [{ item, name: "Something", quantity: 1 + upTo(50) }, { name: one(NAMES), quantity: 1 + upTo(9), project }] }];
  if (what === 22) return ["save_order", { order, ...one([{ status: "arrived" }, { status: "arrived", checked: true }, { received: [{ line: one(store.get("orders", order)!.lines).id, quantity: upTo(50) }] }]) }];
  if (!run || what <= 24) return ["save_run", { project: one([project, null]), title: `Print ${upTo(1e6)}`, status: one(["planned", "running", "done"]), materials: [material()] }];
  if (what <= 26) return ["save_run", { run, ...one([{ status: "done" }, { status: "running" }, { outcome: "good" }, { materials: [material()] }, { materials: [material(), { item: any("items"), amount: 5 }], status: "done" }]) }];
  const table = one(TABLE_NAMES.filter((name) => name !== "stock_events"));
  const id = any(table);
  return id === undefined ? undefined : ["remove", { id }];
}

async function months({ bench, ai, me }: Workshop, seed: number): Promise<{ done: Done; steps: Done; refused: number }> {
  const { store } = bench;
  const random = dice(seed);
  const done: Done = [];
  const back: Done = [];
  /** The same entries, once for every time they were done or undone. */
  const steps: Done = [];
  let refused = 0;
  const attempt = async (op: OpName, input: unknown): Promise<string | undefined> => {
    let code: string | undefined;
    try {
      await bench.run(op, input as OpInput<OpName>, { actor: random.one([{ kind: "agent", name: "Claude Code" }, { kind: "person", name: "You" }]), recorded: (id) => void (code = id) });
    } catch (error) {
      if (!(error instanceof BenchError)) throw error;
      refused += 1;
    }
    return code;
  };
  for (let step = 0; step < STEPS; step += 1) {
    const roll = random.upTo(9);
    let told: string;
    if (roll < 7 || done.length < 5) {
      const chosen = choose(store, random);
      if (!chosen) continue;
      told = JSON.stringify(chosen);
      const code = await attempt(...chosen);
      if (!code) continue;
      done.push({ now: code, first: code, stands: true });
      steps.push(done.at(-1)!);
    } else {
      // Mostly something recent, and now and then something that was taken back before.
      const again = roll === 9 && back.length > 0;
      const entry = again ? random.one(back.slice(-4)) : random.one(done.filter(({ stands }) => stands).slice(-8));
      told = `${again ? "again" : "back"} ${entry.first}`;
      const code = await attempt("undo", { activity: entry.now });
      if (code) {
        Object.assign(entry, { now: code, stands: again });
        steps.push(entry);
        if (again) back.splice(back.indexOf(entry), 1);
        else back.push(entry);
      }
    }
    expect(wrong(store, done), `seed ${seed}, step ${step}: ${told}`).toEqual([]);
    if (step % 50 === 0) {
      store.db.exec("INSERT INTO search_index (search_index) VALUES ('integrity-check')");
      for (const [, row] of random.one([live(store).filter(([table]) => table === "items"), live(store).filter(([table]) => table === "runs")]).slice(0, 5)) {
        const { name, title } = row as BaseRow & { name?: string; title?: string };
        expect(store.search((name ?? title)!, { limit: 200 }).map((hit) => hit.id), `seed ${seed}, step ${step}`).toContain(row.id);
      }
      await ai("workshop_overview", {});
      await ai("get_shopping", {});
      for (const project of store.list("projects")) await me("get_project", { project: project.id });
    }
  }
  return { done, steps, refused };
}

describe("a long time in the workshop", () => {
  it.each([78, 230])("keeps the books right, and can be gone through backwards and forwards again (%i)", async (seed) => {
    const bench = await workshop();
    const { store } = bench.bench;
    const { done, steps, refused } = await months(bench, seed);
    // Being refused is fine now and then, but this is about what goes through.
    expect(refused).toBeLessThan(STEPS / 4);
    const end = contents(store);
    // Each step back finds everything just as that step had left it, so nothing may be refused.
    for (const entry of [...steps].reverse()) Object.assign(entry, { now: await undoes(bench, entry.now), stands: !entry.stands });
    expect(live(store).filter(([table]) => table !== "stock_events")).toEqual([]);
    expect(wrong(store, done)).toEqual([]);
    for (const entry of steps) Object.assign(entry, { now: await undoes(bench, entry.now), stands: !entry.stands });
    expect(wrong(store, done)).toEqual([]);
    expect(contents(store)).toEqual(end);
  }, 30_000);
});

async function undoes({ bench }: Workshop, activity: string): Promise<string> {
  let code = "";
  await bench.run("undo", { activity }, { actor: { kind: "person", name: "You" }, recorded: (id) => void (code = id) });
  return code;
}
