import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BenchFile, Item, Need, Order, OpOutput, ProjectDetail, Run, Task } from "@benchledger/core";
import { fileLine, itemLine, machineLine, needLine, noteLine, orderLine, quantity, runLine, stockEventLine, stockLine, taskLine, versionLine } from "./lines.js";
import { RENDERERS } from "./render.js";
import { lampWorkshop, NOW, ORIGIN, testLinks } from "./testing/workshop.js";
import type { TestWorkshop } from "./testing/workshop.js";

let workshop: TestWorkshop;
let project: ProjectDetail;
let petg: Item;
let need: Need;
let run: Run;
let task: Task;
let file: BenchFile;
let order: Order;

beforeAll(async () => {
  workshop = await lampWorkshop();
  await workshop.run("add_file", { project: "P-1", name: "base.gcode.3mf", text: "x" });
  project = await workshop.run("get_project", { project: "P-1" });
  petg = (await workshop.run("find_stock", { queries: ["Black PETG"] })).results[0]!.items[0]!;
  [need] = project.needs as [Need];
  run = project.runs.find((entry) => entry.title === "Base v2")!;
  task = project.tasks.find((entry) => entry.title === "Which finish do you like?")!;
  [file] = project.files as [BenchFile];
  [order] = (await workshop.run("workshop_overview", {})).arriving as [Order];
});
afterAll(() => workshop.bench.close());

describe("stock", () => {
  it("never makes an amount sound surer than it is", () => {
    const say = (changes: Partial<Item>): string => quantity({ ...petg, sinceCount: 0, ...changes }, NOW);
    expect(say({})).toBe("820 g (counted 23 Dec)");
    expect(say({ sinceCount: -120 })).toBe("820 g (counted 23 Dec, less what was used since)");
    expect(say({ sinceCount: 500 })).toBe("820 g (counted 23 Dec, plus what came since)");
    expect(say({ available: 600, confidence: "estimated" })).toBe("820 g, 600 g free (an estimate)");
    expect(say({ confidence: "unverified" })).toBe("820 g (not counted)");
    expect(say({ countedAt: null })).toBe("820 g (counted)");
    expect(say({ quantity: null, level: "plenty" })).toBe("plenty (never counted)");
    expect(say({ quantity: null, level: "out" })).toBe("none left (never counted)");
    expect(say({ quantity: null, level: "out", status: "wanted" })).toBe("none here, only on the shopping list");
    expect(say({ quantity: null, level: null })).toBe("amount not known");
    expect(say({ quantity: null, level: null, kind: "tool" })).toBe("in the workshop");
  });

  it("adds what matters for choosing it", () => {
    expect(stockLine({ ...petg, onOrder: 1000, want: 500, brand: "Example", model: "PETG-1", notes: "Dry it first", archivedAt: NOW.toISOString() }, NOW))
      .toBe("I-2 Black PETG: 820 g (counted 23 Dec) · Dry box · 1000 g on order · wants 500 g more · Example PETG-1 · diameter_mm 1.75 · Dry it first · archived");
    expect(itemLine({ ...petg, quantity: 0, available: 0, status: "on_order" }, NOW)).toContain("none here, on order");
  });

  it("shows a machine's trouble before anything else could be started on it", () => {
    const machine = { id: "I-1", name: "Printer A", type: "3d_printer", volume: null, loaded: [{ slot: "AMS 1", itemId: "I-2", label: "Black PETG", color: null }], problem: "Clogged nozzle", busyWith: null };
    expect(machineLine(machine as unknown as Parameters<typeof machineLine>[0])).toBe("I-1 Printer A: 3D printer · loaded: AMS 1: Black PETG (I-2) · PROBLEM: Clogged nozzle");
    expect(machineLine({ ...machine, problem: null, busyWith: "Shade" } as unknown as Parameters<typeof machineLine>[0])).toContain("busy with Shade");
  });

  it("explains each change to an amount", () => {
    const event = { id: "S-9", itemId: "I-2", kind: "use", delta: -82, unit: "g", after: 738, reason: "Base", projectId: "P-1", runId: "R-1", orderId: null, at: "2026-12-22", actor: { kind: "agent", name: "Codex" } };
    expect(stockEventLine(event as unknown as Parameters<typeof stockEventLine>[0], NOW)).toBe("22 Dec use: -82 g · 738 g after · Base · P-1 R-1 · Codex");
  });
});

describe("projects", () => {
  it("says what to do about a part", () => {
    const offer = { supplier: "Example Parts", url: "https://shop.example/a", price: 12, currency: "EUR", packSize: 50, chosen: false, seenAt: "2026-12-20" };
    const line = needLine({ ...need, state: "buy", because: "2 short", short: 2, optional: true, setAside: 4, offers: [offer, { ...offer, supplier: "Other shop", chosen: true }] as Need["offers"], alternatives: [petg] as Need["alternatives"], note: "Brass" }, NOW);
    expect(line).toContain("TO BUY 2 pcs · 2 short");
    expect(line).toContain("or I-2 Black PETG");
    expect(line).toContain("optional");
    expect(line).toContain("4 pcs set aside");
    expect(line).toContain("2 offers: Other shop 12.00 EUR for 50, seen 20 Dec, https://shop.example/a (chosen); Example Parts 12.00 EUR for 50, seen 20 Dec, https://shop.example/a");
    expect(needLine({ ...need, reusable: true, quantity: 1, state: "ordered" }, NOW)).toMatch(/: on order .*tool, not used up/u);
    expect(needLine({ ...need, reusable: true, state: "buy", short: 6 }, NOW)).toMatch(/: 6 pcs, TO BUY .*tool, not used up/u);
  });

  it("says what was chosen for a part, and what in stock may be the same", () => {
    const line = needLine({ ...need, state: "buy", because: "Not in stock", decided: "Brass, M3 x 5.7", maybe: petg as Need["maybe"] }, NOW);
    expect(line).toContain("Not in stock · decided: Brass, M3 x 5.7 · ");
    expect(line).toContain("MAY BE IN STOCK, ask: I-2 Black PETG: ");
  });

  it("keeps what a version taught", () => {
    expect(versionLine({ ...project.allVersions[0]!, verdict: "needs_work", learned: "A wider base stands better" })).toBe("V-1 v1: needs work. Learned: A wider base stands better.");
  });

  it("shows how a question was settled", () => {
    const say = (changes: Partial<Task>): string => taskLine({ ...task, ...changes }, NOW);
    expect(say({ itemId: "I-2", runId: "R-1" })).toContain("about I-2, R-1");
    expect(say({ checkId: "C-3" })).toContain("settles check C-3");
    expect(say({ status: "done", answer: null, answerFileId: "F-3", answeredAt: "2026-12-23" })).toContain("-> done (see F-3, open it with read_file) (23 Dec)");
    expect(say({ status: "dropped", answer: null })).toContain("dropped without an answer");
    expect(say({ status: "done", answerKind: "number", unit: "mm", answer: "3 mm" })).toMatch(/-> 3 mm$/u);
  });

  it("marks facts and notes that should not be trusted any more", () => {
    const [note] = project.notes;
    expect(noteLine({ ...note!, type: "fact", basis: null, value: "3", unit: null, supersededBy: "N-9", itemId: "I-2" }, NOW)).toMatch(/: 3 \(source not recorded, 23 Dec\).* · about I-2 · REPLACED by N-9$/u);
    expect(noteLine({ ...note!, type: "fact", basis: "spec" }, NOW)).toContain("from the specification");
  });
});

describe("runs, orders and files", () => {
  it("tells planned, running, stopped and finished runs apart", () => {
    const say = (changes: Partial<Run>): string => runLine({ ...run, ...changes }, NOW);
    expect(say({ status: "planned" })).toContain("): planned");
    const started = { status: "running", startedAt: "2026-12-23T11:00:00.000Z" } as const;
    expect(say({ status: "running" })).toMatch(/RUNNING since 22 Dec \d\d:\d\d/u);
    expect(say({ ...started, estimateMinutes: 90 })).toMatch(/RUNNING since 23 Dec \d\d:\d\d \S+, should end 23 Dec \d\d:\d\d/u);
    expect(say({ ...started, estimateMinutes: 30 })).toMatch(/PAST ITS TIME: it should have ended 23 Dec \d\d:\d\d \S+\. Ask how it went/u);
    expect(say({ status: "running", startedAt: "2026-12-22", estimateMinutes: 30 })).toContain("RUNNING since 22 Dec · ");
    expect(say({ status: "cancelled" })).toContain("): cancelled");
    expect(say({ outcome: null })).toContain("finished, outcome not recorded");
    expect(say({ copies: 3, fileId: "F-1", photoIds: ["F-2"] })).toMatch(/3 copies\).*files: F-1, F-2$/u);
    expect(say({ startedAt: null, endedAt: null, estimateMinutes: 30, materials: [{ itemId: null, name: "Glue", amount: null, unit: "g" }] })).toContain("30 min · Glue");
  });

  it("shows what is still missing from an order", () => {
    const [line] = order.lines;
    expect(orderLine({ ...order, status: "ordered", expectedAt: null }, NOW)).toContain("ordered, no delivery date");
    const say = (status: Order["status"], changes: Partial<Order["lines"][number]>): string => orderLine({ ...order, status, arrivedAt: NOW.toISOString(), lines: [{ ...line!, needId: "L-3", projectId: "P-1", ...changes }] }, NOW);
    expect(say("shipped", { received: 1, counted: true })).toContain("line 1 Diffuser film for L-3 of P-1: ordered 2 sheets, came 1 sheet, 1 sheet still to come, counted");
    expect(say("arrived", { received: 1, counted: true })).toContain("ordered 2 sheets, came 1 sheet, 1 sheet missing, counted");
    expect(say("arrived", { received: 2, counted: false })).toContain("ordered 2 sheets, came 2 sheets, not counted");
    expect(say("arrived", { received: 3 })).toContain("1 sheet more than ordered");
    expect(orderLine({ ...order, status: "cancelled", number: null, lines: Array.from({ length: 8 }, () => line!) }, NOW)).toMatch(/Example Parts: cancelled .* · 2 more lines/u);
  });

  const slice = {
    slicer: "Example Slicer", printer: "Printer A", nozzle: "0.4", layerHeight: 0.2, plateType: null, material: "PETG", supports: false, totalMinutes: 200, totalGrams: 82, totalMeters: null,
    plates: [
      { index: 1, name: "Base", minutes: 120, grams: 50, objects: ["base", "foot"], filaments: [{ type: "PETG", color: "#000000", grams: 50, meters: null }] },
      { index: 2, name: null, minutes: null, grams: 32, objects: ["cap"], filaments: [{ type: "PETG", color: "#000000", grams: 32, meters: null }] }
    ],
    settings: { walls: 4 }
  };

  it("reads out what a slice, model, board or picture holds", () => {
    const say = (meta: BenchFile["meta"]): string => fileLine({ ...file, analysis: "ready", meta });
    expect(say({ slice } as unknown as BenchFile["meta"])).toContain("prints in 3 h 20 min, 82 g, PETG, 0.4 mm nozzle, 0.2 mm layers, no supports, for Printer A, 2 plates");
    expect(say({ model: { format: "stl", parts: 1, triangles: 12, size: { x: 10, y: 10, z: 5 }, volumeCm3: 0.5, warnings: ["not closed"] } })).toContain("10 x 10 x 5 mm, 1 part, 0.5 cm3, warning: not closed");
    expect(say({ board: { size: { x: 40, y: 30 }, thicknessMm: 1.6, footprints: 12, holes: 4, components: [], warnings: ["no outline"] } })).toContain("40 x 30 mm, 1.6 mm thick, 12 footprints, 4 holes, warning: no outline");
    expect(say({ image: { width: 800, height: 600 } })).toContain("800 x 600 pixels");
    expect(fileLine({ ...file, analysis: "failed", meta: { error: "it is cut off" }, edition: 2, replacedBy: "F-9", note: "Old" })).toMatch(/edition 2\).*could not be read: it is cut off · Old .*REPLACED by F-9/u);
  });

  it("gives every detail when one file is opened", async () => {
    const output = await workshop.run("read_file", { file: file.id });
    const read = (changes: Partial<BenchFile>, more: Partial<OpOutput<"read_file">> = {}): string =>
      RENDERERS.read_file({ ...output, ...more, file: { ...output.file, analysis: "ready", ...changes } }, { links: testLinks(ORIGIN), now: NOW }, { file: file.id });
    const text = read({ meta: { slice } as unknown as BenchFile["meta"], replacedBy: "F-9", note: "Second try" }, { truncated: true });
    for (const line of ["Plate 1 Base: 120 min, 50 g, base, foot", "Plate 2: 32 g, cap", "Filament: 82 g PETG #000000", "Settings: walls 4", "A newer edition replaced this one: F-9.", "Note: Second try", "higher maxChars"]) expect(text).toContain(line);
    const board = { size: null, thicknessMm: null, footprints: 2, holes: 0, components: [{ reference: "R1", value: "10k", side: "front" }, { reference: "U1", value: null, side: "back" }] };
    expect(read({ meta: { board, model: { format: "step", parts: 2, triangles: 9, size: { x: 1, y: 1, z: 1 }, partNames: ["lid", "box"] } } })).toMatch(/Parts in the model: lid, box\nComponents: R1 10k, U1 \(back\)/u);
  });
});

describe("whole records", () => {
  const context = { links: testLinks(ORIGIN), now: NOW };

  it("shows everything known about an item", async () => {
    await workshop.run("save_stock", { items: [{ item: "I-3", want: 50, brand: "Example", specs: { length_mm: 5 }, supplier: "Example Parts", url: "https://shop.example/insert", unitCost: 0.08, currency: "EUR", tags: ["brass"], notes: "Press in at 220 C" }] });
    const text = RENDERERS.fetch(await workshop.run("fetch", { id: "I-3" }), context, { id: "I-3" });
    for (const line of ["Low at: 10 pcs", "On the shopping list: 50 pcs", "Make: Example", "Specs: length_mm 5", "Bought from: Example Parts https://shop.example/insert", "Cost: 0.08 EUR per piece", "Tags: brass", "Press in at 220 C", "## Needed by\n- P-1 Harbour lamp: 6 pcs"]) expect(text).toContain(line);
  });

  it("falls back to the plain text for a record it does not recognise", () => {
    const text = (data: unknown): string => RENDERERS.fetch({ id: "I-3", type: "item", title: "Insert", text: "Plain words", projectId: null, data }, context, { id: "I-3" });
    expect(new Set([text(null), text("x"), text({ other: 1 })])).toEqual(new Set(["I-3 Insert\n\n> Plain words"]));
  });

  it("welcomes an empty workshop", async () => {
    const overview = await workshop.run("workshop_overview", {});
    const text = RENDERERS.workshop_overview({ ...overview, workshop: { ...overview.workshop, about: null, empty: true }, machines: [], projects: [], toDecide: [], uncounted: [], forYou: [], answered: [], runs: [], arriving: [], low: [], lessons: [], recent: [] }, context, {});
    expect(text).toContain("Nothing is recorded yet. Ask what they are building");
    expect(text).not.toContain("On record:");
  });

  it("separates what is running from what is finished", async () => {
    const overview = await workshop.run("workshop_overview", {});
    const text = RENDERERS.workshop_overview({ ...overview, runs: [{ ...run, status: "running" }, { ...run, id: "R-9" }] }, context, {});
    expect(text).toMatch(/## Running now\n- R-1 .*\n\n## Latest runs\n- R-9 /u);
  });
});
