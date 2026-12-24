/** The demo is the first thing people see, so it is held to what it promises: variety, truth and nothing private. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Bench } from "../bench.js";
import type { OpInput, OpName, OpOutput, ProjectDetail, WorkshopOverview } from "../contract/index.js";
import { YOU } from "../testing/bench.js";
import { worked } from "../testing/worked.js";
import { openDemo } from "./index.js";

const DAY = 86_400_000;
const TIDY = 1e-6;

const read = <N extends OpName>(bench: Bench, op: N, input: OpInput<N>): Promise<OpOutput<N>> => bench.run(op, input, { actor: YOU });
const localDay = (at: number): string => new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

async function readProjects(bench: Bench): Promise<ProjectDetail[]> {
  const { projects } = await read(bench, "list_projects", {});
  return Promise.all(projects.map(({ id }) => read(bench, "get_project", { project: id })));
}

/** Every text a person could read, with where it was found. Checksums are the one long number nobody reads. */
function texts(value: unknown, path = ""): [path: string, text: string][] {
  if (typeof value === "string") return path.endsWith(".sha256") ? [] : [[path, value]];
  if (Array.isArray(value)) return value.flatMap((entry, at) => texts(entry, `${path}[${at}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, entry]) => [...texts(entry, `${path}.${key}`), [`${path}.${key}`, key] as [string, string]]);
  return [];
}

describe("the demo workshop", () => {
  let bench: Bench;
  let took = 0;
  let overview: WorkshopOverview;
  let projects: ProjectDetail[];
  const project = (name: string): ProjectDetail => projects.find((one) => one.name === name)!;

  beforeAll(async () => {
    const before = worked();
    bench = await openDemo();
    took = worked() - before;
    overview = await read(bench, "workshop_overview", {});
    projects = await readProjects(bench);
    // Only a net for a test that hangs. How quickly it opens is measured below.
  }, 300_000);
  afterAll(() => bench?.close());

  it("opens quickly", () => {
    // Under 7 seconds on a laptop. The limit is loose because tests read the files without helper threads, next to other tests.
    // The machines GitHub lends needed 75 seconds for the same work while coverage was measured.
    expect(took).toBeLessThan(process.env.CI ? 180_000 : 45_000);
  });

  it("shows a workshop with something in every state", async () => {
    const [stock] = (await read(bench, "find_stock", { limit: 500 })).results;
    const all = <T>(list: readonly T[]): T[] => [...new Set(list)].sort();

    expect(overview.workshop).toMatchObject({ name: "Birch Lane workshop", currency: "EUR" });
    expect(overview.workshop.about!.split("\n").length).toBeGreaterThanOrEqual(4);
    expect(stock!.total).toBeGreaterThanOrEqual(45);
    expect(stock!.total).toBeLessThanOrEqual(62);
    expect(all(stock!.items.map((item) => item.kind))).toEqual(["consumable", "machine", "material", "part", "tool"]);
    expect(all(stock!.items.map((item) => item.confidence))).toEqual(["counted", "estimated", "unverified"]);
    expect(all(stock!.items.map((item) => item.status))).toEqual(["in_stock", "low", "on_order", "out", "unknown"]);
    expect(all(overview.projects.map(({ stage }) => stage))).toEqual(["design", "done", "idea", "make", "source", "test"]);
    expect(all(projects.flatMap(({ versions }) => versions.map(({ verdict }) => verdict)))).toEqual(["failed", "needs_work", "untested", "works"]);
    expect(all([...overview.arriving.map(({ status }) => status), ...projects.flatMap(({ orders }) => orders.map(({ status }) => status))])).toEqual(["arrived", "ordered", "shipped"]);
    expect(all(projects.flatMap(({ files }) => files.map(({ kind }) => kind)))).toEqual(["board", "code", "document", "image", "model", "slice"]);
    expect(overview.machines).toHaveLength(4);
    expect(overview.machines.filter(({ problem }) => problem)).toHaveLength(1);
    expect(overview.machines.find(({ name }) => name === "Bambu Lab P1S")!.loaded.map(({ color }) => color)).toEqual(Array.from({ length: 4 }, () => expect.stringMatching(/^#[0-9a-f]{6}$/u)));
  });

  it("covers the ways of making things, good and bad", async () => {
    const { runs, recipes, lessons } = await read(bench, "recall", { limit: 100 });
    const every = [...runs, ...recipes];
    for (const process of ["print", "mill", "solder", "assemble", "flash"] as const) expect(every.map((run) => run.process)).toContain(process);
    for (const outcome of ["good", "usable", "failed"] as const) expect(every.map((run) => run.outcome)).toContain(outcome);
    for (const run of every.filter(({ outcome }) => outcome === "failed")) expect(run, run.title).toMatchObject({ problems: [expect.any(String)], note: expect.any(String) });
    expect(new Set(recipes.map(({ machineName }) => machineName))).toEqual(new Set(["Bambu Lab P1S", "Shapeoko 5 Pro", "Hakko FX-888D"]));
    expect(lessons.length).toBeGreaterThanOrEqual(6);
  });

  it("has questions of different kinds waiting, and fresh answers", () => {
    expect(overview.forYou.map(({ answerKind }) => answerKind).sort()).toEqual(["choice", "confirm", "number", "photo"]);
    expect(overview.forYou.find(({ answerKind }) => answerKind === "number")!.itemId).not.toBeNull();
    expect(overview.answered.map(({ answer }) => answer)).toEqual([expect.stringContaining("cobbles"), "8.1"]);
  });

  it("tells the plant waterer's story in full", () => {
    const waterer = project("Plant waterer");
    expect(waterer.allVersions.map(({ label, verdict }) => [label, verdict])).toEqual([["v1", "failed"], ["v2", "needs_work"], ["v3", "untested"]]);
    expect(new Set(waterer.needs.filter(({ optional }) => !optional).map(({ state }) => state))).toEqual(new Set(["have", "check", "ordered", "buy", "decide"]));
    expect(waterer.parts.total).toBe(waterer.parts.have + waterer.parts.check + waterer.parts.ordered + waterer.parts.buy + waterer.parts.decide);
    expect(waterer.steps.every((step) => step.body && step.needIds.length)).toBe(true);
    expect(waterer.steps.map(({ done }) => done)).toEqual([true, true, true, true, true, false, false, false]);
    expect(new Set(waterer.checks.filter(({ versionId }) => versionId === waterer.currentVersion!.id).map(({ result }) => result))).toEqual(new Set(["pass", "pending"]));
    expect(waterer.notes.find(({ title, supersededBy }) => title === "Hose outer diameter" && !supersededBy)).toMatchObject({ value: "8.1", basis: "measured" });
    expect(waterer.next).toMatchObject({ who: "you" });
    expect(waterer.files.find(({ id }) => id === waterer.coverId)).toMatchObject({ viewable: true, hasThumb: true });
  });

  it("says only what is true where it sums things up", () => {
    const [waterer, mount] = [project("Plant waterer"), project("Bike light mount")];
    expect(waterer.where).toContain("arrive tomorrow");
    const coming = overview.arriving.find(({ status }) => status === "shipped")!;
    expect(coming.expectedAt).toBe(localDay(Date.now() + DAY));
    expect(coming.lines.map(({ needId }) => waterer.needs.find(({ id }) => id === needId)?.state)).toEqual(["ordered", "ordered"]);
    expect(waterer.where).toMatch(/pump, port and temperature checks pass/u);
    expect(waterer.checks.filter(({ result, versionId }) => result === "pass" && versionId === waterer.currentVersion!.id)).toHaveLength(3);
    expect(mount.where).toContain("on the printer");
    const running = overview.runs.filter(({ status }) => status === "running");
    expect(running).toMatchObject([{ projectName: "Bike light mount", machineName: "Bambu Lab P1S", estimateMinutes: 96, materials: [{ name: "PETG ocean blue", amount: 43.6 }] }]);
    const share = (Date.now() - Date.parse(running[0]!.startedAt!)) / 60_000 / running[0]!.estimateMinutes!;
    expect(share).toBeGreaterThan(0.55);
    expect(share).toBeLessThan(0.75);
    const done = project("Camera slider");
    expect(done.checks.filter(({ versionId }) => versionId === done.currentVersion!.id).every(({ result }) => result === "pass")).toBe(true);
    expect(done.steps.every((step) => step.done)).toBe(true);
  });

  it("adds up", async () => {
    for (const order of [...overview.arriving, ...projects.flatMap(({ orders }) => orders)]) {
      const lines = order.lines.reduce((sum, { price }) => sum + (price ?? 0), 0);
      expect(Math.abs(lines + (order.shipping ?? 0) - order.total!), order.number!).toBeLessThan(TIDY);
    }
    const [stock] = (await read(bench, "find_stock", { limit: 500 })).results;
    for (const item of stock!.items.filter(({ quantity }) => quantity !== null)) {
      const { events } = await read(bench, "get_item", { item: item.id });
      expect(Math.abs(events.reduce((sum, { delta }) => sum + delta, 0) - item.quantity!), item.name).toBeLessThan(TIDY);
      expect(events.every(({ after }) => after === null || after >= 0), item.name).toBe(true);
      expect(item.setAside, item.name).toBeLessThanOrEqual(item.quantity!);
    }
  });

  it("has files that open, and pictures that admit to being renders", () => {
    const files = projects.flatMap((one) => one.files);
    for (const file of files) expect(["ready", "none"], `${file.name}: ${file.meta.error}`).toContain(file.analysis);
    for (const file of files.filter(({ kind }) => ["model", "slice", "board", "image"].includes(kind))) expect(file.hasThumb, file.name).toBe(true);
    const pictures = files.filter(({ kind }) => kind === "image");
    expect(pictures.length).toBeGreaterThanOrEqual(2);
    for (const { note } of pictures) expect(note).toMatch(/render.*not a photo/isu);
    expect(files.find(({ name }) => name === "enclosure.gcode.3mf")!.meta.slice).toMatchObject({ printer: "Bambu Lab P1S", totalMinutes: 292, totalGrams: 159.2, material: "PETG" });
    expect(files.find(({ name }) => name === "control-board.kicad_pcb")!.meta.board).toMatchObject({ size: { x: 52, y: 36 }, footprints: 15 });
    expect(files.find(({ name }) => name === "waterer-assembly.glb")!.meta.model!.partNames).toEqual(expect.arrayContaining(["Enclosure", "Lid", "Pump head", "Circuit board"]));
  });

  it("contains nothing private, and is written plainly", async () => {
    const everything = [
      overview, projects, await read(bench, "find_stock", { limit: 500 }), await read(bench, "get_shopping", {}), await read(bench, "list_machines", {}), await read(bench, "list_activity", { limit: 200 }),
      await Promise.all(projects.flatMap(({ files }) => files.filter(({ kind }) => kind === "document" || kind === "code").map(({ id }) => read(bench, "read_file", { file: id }))))
    ];
    for (const [path, text] of texts(everything)) {
      expect(text, path).not.toMatch(/@|\+?\d{9,}/u);
      expect(text, path).not.toMatch(/\u2014|\u2013|\p{Extended_Pictographic}/u);
      for (const [link] of text.matchAll(/https?:\/\/[^\s"]+/gu)) expect(link, path).toMatch(/^https:\/\/example\.com\//u);
    }
    const names = new Set(overview.recent.concat((await read(bench, "list_activity", { limit: 200 })).activity).map(({ actor }) => actor.name));
    expect(names).toEqual(new Set(["You", "Claude Code", "Codex", "ChatGPT"]));
  });

  it("follows the real clock once the story is told", async () => {
    const { saved } = await read(bench, "add_notes", { notes: [{ title: "Water the tomatoes" }] });
    expect(Math.abs(Date.parse(saved[0]!.createdAt) - Date.now())).toBeLessThan(5000);
  });
});

describe("whatever time it is opened", () => {
  it.each(["2026-03-02T00:04:00", "2026-07-15T23:56:00"])("has nothing from the future at %s", async (moment) => {
    const start = new Date(moment).getTime();
    const bench = await openDemo({ analyse: false, now: () => new Date(start) });
    try {
      const { activity, more } = await read(bench, "list_activity", { limit: 200 });
      expect(more).toBe(false);
      const times = activity.map(({ at }) => Date.parse(at));
      expect(times).toEqual(times.toSorted((a, b) => b - a));
      expect(times[0]).toBeLessThanOrEqual(start);

      const projects = await readProjects(bench);
      for (const [path, text] of texts(projects)) {
        if (/\d{4}-\d\d-\d\dT/u.test(text) && !path.endsWith(".expectedAt")) expect(Date.parse(text), path).toBeLessThanOrEqual(start);
      }
      for (const { machine, item, runs } of (await read(bench, "list_machines", {})).machines) {
        const spans = runs.map((run) => [Date.parse(run.startedAt!), run.endedAt ? Date.parse(run.endedAt) : start] as const).sort(([a], [b]) => a - b);
        for (const [at, [from, to]] of spans.entries()) {
          expect(to, item.name).toBeGreaterThan(from);
          expect(from, `${machine.type} busy twice`).toBeGreaterThanOrEqual(spans[at - 1]?.[1] ?? 0);
        }
      }
      expect((await read(bench, "workshop_overview", {})).arriving.map(({ expectedAt }) => expectedAt)).toEqual([localDay(start + DAY), localDay(start + 4 * DAY)]);
    } finally {
      await bench.close();
    }
  }, 60_000);
});

it("leaves a workshop that is already in use alone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "benchledger-demo-"));
  try {
    const mine = await Bench.open({ dir });
    await read(mine, "save_stock", { items: [{ name: "My only screw", count: 1 }] });
    await mine.close();
    await expect(openDemo({ dir })).rejects.toThrow("Choose another folder");
    const again = await Bench.open({ dir });
    expect((await read(again, "workshop_overview", {})).counts).toMatchObject({ items: 1, projects: 0 });
    await again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
