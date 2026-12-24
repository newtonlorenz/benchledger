/** A small made-up workshop for tests, filled the way an assistant would fill it. */
import { Bench } from "@benchledger/core";
import type { Actor, Links, OpInput, OpName, OpOutput } from "@benchledger/core";

export const NOW = new Date("2026-12-23T12:00:00.000Z");
export const ORIGIN = "http://bench.example:8793";
export const AGENT: Actor = { kind: "agent", name: "Claude Code" };
const PERSON: Actor = { kind: "person", name: "You" };

export const testLinks = (origin: string): Links => ({
  page: (id) => `${origin}/go/${id}`,
  download: (id) => `${origin}/d/${id}`,
  upload: (id) => `${origin}/u/${id}`
});

export interface TestWorkshop {
  bench: Bench;
  /** Moves the clock. */
  clock: { now: Date };
  run<N extends OpName>(op: N, input: OpInput<N>, actor?: Actor): Promise<OpOutput<N>>;
}

export async function emptyWorkshop(options: { maxFileBytes?: number } = {}): Promise<TestWorkshop> {
  const clock = { now: NOW };
  const bench = await Bench.open({ analyse: false, now: () => clock.now, ...options });
  return { bench, clock, run: (op, input, actor = AGENT) => bench.run(op, input, { actor, links: testLinks(ORIGIN) }) };
}

/** Machines, stock, a lamp project on its second version, an order on its way and one answered question. */
export async function lampWorkshop(): Promise<TestWorkshop> {
  const workshop = await emptyWorkshop();
  const { run } = workshop;
  await run("save_settings", { name: "Harbour workshop", about: "Metric only. Prefer M3 heat-set inserts over captive nuts.\nNever suggest acetone." }, PERSON);
  await run("save_stock", {
    items: [
      { name: "Printer A", kind: "machine", machine: { type: "3d_printer", volume: { x: 256, y: 256, z: 256 }, loaded: [{ slot: "AMS 1", label: "Black PETG" }] } },
      { name: "Black PETG", kind: "material", category: "Filament", count: 820, unit: "g", location: "Dry box", specs: { diameter_mm: 1.75 } },
      { name: "M3x5 heat-set insert", category: "Fasteners", count: 40, location: "Drawer 4", lowAt: 10 },
      { name: "M3x8 button head screw", category: "Fasteners", estimate: 25, location: "Drawer 4" },
      { name: "LED driver 12 V", category: "Electronics", count: 0 },
      { name: "Wood glue", kind: "consumable", level: "low" }
    ]
  });
  await run("save_project", {
    name: "Harbour lamp", goal: "A table lamp with a warm glow that can be opened without tools.", stage: "make",
    where: "The shade fits. The base still rocks on a flat table.",
    parts: [
      { name: "M3x5 heat-set insert", quantity: 6 },
      { name: "LED driver 12 V", quantity: 1, spec: "12 V, at least 1 A", offers: [{ supplier: "Example Parts", price: 8.5, currency: "EUR", url: "https://shop.example/driver", chosen: true }] },
      { name: "Diffuser film", quantity: 1, unit: "sheet", undecided: "Matt or frosted?" }
    ],
    tasks: [{ title: "Add three feet to the base model" }],
    checks: [{ name: "Collar fits the tube", expected: "42.4 +/- 0.2 mm", measured: "42.5 mm", result: "pass" }, { name: "Base does not rock" }],
    steps: [{ title: "Press in the inserts", body: "Use the soldering iron at 220 C.", minutes: 10, done: true }, { title: "Fit the LED strip" }]
  });
  await run("save_version", { project: "Harbour lamp", changes: "Wider base, thicker collar", why: "v1 tipped over when the cable was pulled" });
  await run("save_run", {
    project: "Harbour lamp", title: "Base v2", process: "print", machine: "Printer A", outcome: "usable", note: "Corners lifted 1 mm. Add a brim next time.",
    problems: ["warping"], settings: { nozzle_c: 245, bed_c: 80 }, materials: [{ item: "Black PETG", amount: 82, unit: "g" }], startedAt: "2026-12-22T08:00:00Z", endedAt: "2026-12-22T11:20:00Z"
  });
  await run("save_run", {
    project: "Harbour lamp", title: "Shade", process: "print", machine: "Printer A", outcome: "good", recipe: "PETG, strong and clean",
    settings: { nozzle_c: 240, bed_c: 80, speed_mm_s: 120 }, materials: [{ item: "Black PETG", amount: 140, unit: "g" }], endedAt: "2026-12-20"
  });
  await run("add_notes", {
    notes: [
      { type: "decision", title: "Use a 12 V driver instead of USB", body: "The strip flickers on 5 V.", project: "Harbour lamp" },
      { type: "fact", title: "Tube outside diameter", value: "42.4", unit: "mm", basis: "measured", project: "Harbour lamp" },
      { type: "fact", title: "Strip current", value: "0.8", unit: "A", basis: "assumed", project: "Harbour lamp" },
      { type: "lesson", title: "PETG corners lift without a brim on wide bases", item: "Black PETG" }
    ]
  });
  await run("ask_maker", {
    project: "Harbour lamp",
    questions: [
      { title: "How wide is the gap under the base?", answer: "number", unit: "mm" },
      { title: "Which finish do you like?", answer: "choice", options: ["Matt", "Frosted"], detail: "Hold both against the strip." }
    ]
  });
  const { tasks } = await run("get_project", { project: "Harbour lamp" });
  await run("save_task", { task: tasks.find((task) => task.answerKind === "number")!.id, answer: "1.2" }, PERSON);
  await run("save_order", {
    supplier: "Example Parts", number: "EX-1001", status: "shipped", expectedAt: "2026-12-28", total: 21.4, currency: "EUR",
    lines: [{ name: "Diffuser film", quantity: 2, unit: "sheet" }]
  });
  return workshop;
}
