import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BenchFile, MachineView, ProjectDetail, Run } from "@benchledger/core/contract";
import { queryClient } from "../api/hooks.js";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";
import { otherBit } from "./run-remembered.js";

type Ai = TestApp["ai"];
/** Codes: I-1 and I-2 are spools, I-3 the printer. */
const workshop = async (ai: Ai): Promise<void> => {
  await ai("save_stock", { items: [
    { name: "PETG orange", kind: "material", unit: "g", count: 400, location: "Shelf 2" },
    { name: "PLA black", kind: "material", unit: "g", count: 20 }
  ] });
  await ai("save_stock", { items: [{ name: "Printer A1", kind: "machine", machine: { type: "3d_printer", loaded: [{ slot: "AMS 1", item: "PETG orange", label: "PETG orange", color: "#ef7a1f" }] } }] });
  await ai("save_project", { name: "Planter" });
};
const running = (ai: Ai) => ai("save_run", {
  title: "Planter base", project: "Planter", machine: "Printer A1", process: "print", status: "running", startedAt: new Date(Date.now() - 30 * 60_000).toISOString(), estimateMinutes: 60,
  materials: [{ item: "PETG orange", amount: 90, unit: "g" }], settings: { nozzle_c: 245 }
});
const saved = async (ai: Ai, id: string): Promise<Run> => (await ai("fetch", { id })).data as Run;
const dialog = () => within(screen.getByRole("dialog"));
/** Beside the dialog, where a thumb lands by accident. Nothing may be lost, so it stays open. */
const pressBeside = (): void => {
  const element = screen.getByRole("dialog");
  fireEvent.pointerDown(element);
  expect(element).toHaveProperty("open", true);
};
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

const SLICE = { slicer: null, printer: "Printer A1", nozzle: "0.4", layerHeight: 0.2, plateType: "Textured PEI plate", material: "PETG", supports: false, totalMinutes: 313, totalGrams: 188.4, totalMeters: null, plates: [], settings: { nozzle_c: 245 } };
/** Files are not read in tests, so the project answers as if its one file had been. */
async function openSliced(path: string): Promise<TestApp> {
  let project: ProjectDetail | undefined;
  return openApp(path, {
    seed: async (ai, bench) => {
      await workshop(ai);
      await bench.addFile(new Uint8Array([71, 50, 56]), { name: "base.gcode", project: "Planter" }, { kind: "person", name: "You" });
      const read = await ai("get_project", { project: "Planter" });
      project = { ...read, files: read.files.map((file) => ({ ...file, kind: "slice", analysis: "ready", meta: { slice: SLICE } })) as BenchFile[] };
    },
    respond: (at) => (at.endsWith("/get_project") && project ? { ok: true, result: project } : undefined)
  });
}

beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => `blob:${Math.random()}`), revokeObjectURL: vi.fn() });
});

describe("starting a print", () => {
  it("knows everything about a sliced file, so saying that it is printing is the only press", async () => {
    const { ai, user } = await openSliced("/projects/planter/runs");
    await user.click(await screen.findByRole("button", { name: "Print or job" }));
    expect(await screen.findByText("base.gcode on Printer A1, with 188 g PETG orange, about 5 h 13 min.")).toBeTruthy();
    expect(dialog().queryByRole("textbox")).toBeNull();
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    // That the project moved along with it is for assistants.
    expect(await screen.findByText("Base v1 is printing on Printer A1.")).toBeTruthy();
    expect((await ai("get_project", { project: "P-1" })).stage).toBe("make");
    expect(await saved(ai, "R-1")).toMatchObject({ fileId: "F-1", title: "Base v1", status: "running", machineId: "I-3", process: "print", estimateMinutes: 313, materials: [{ itemId: "I-1", amount: 188.4 }] });
  });

  it("lets a person change what was filled in", async () => {
    const { ai, user } = await openSliced("/projects/planter/runs");
    await user.click(await screen.findByRole("button", { name: "Print or job" }));
    await user.click(await screen.findByRole("button", { name: "More choices" }));
    expect(dialog().getByText("5 h 13 min, 188 g, 0.2 mm layers, sliced for Printer A1")).toBeTruthy();
    expect(dialog().getByLabelText("How long will it take?")).toHaveProperty("value", "5 h 13 min");
    expect(dialog().queryByLabelText("Kind of work")).toBeNull();
    await user.clear(dialog().getByLabelText("How much?"));
    await user.type(dialog().getByLabelText("How much?"), "95");
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ fileId: "F-1", materials: [{ itemId: "I-1", amount: 95 }] }));
  });

  it("asks what you are making when it was not opened from a project", async () => {
    const { ai, user } = await openApp("/machines", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Write down a print" }));
    expect(await screen.findByRole("heading", { name: "What are you making?" })).toBeTruthy();
    expect(await dialog().findByRole("button", { name: "Planter" })).toBeTruthy();
    await user.type(dialog().getByLabelText("Something else"), "Cable clip{Enter}");
    // The one spool that is loaded is what it is made of. How much of it is a question, and no answer is needed.
    expect(await dialog().findByText("On Printer A1.")).toBeTruthy();
    expect(dialog().getByLabelText("Material")).toHaveProperty("value", "I-1");
    expect(dialog().getByLabelText("How much?")).toHaveProperty("value", "");
    expect(dialog().getByText("When?").className).not.toContain("hidden");
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    await closed();
    expect(await saved(ai, "R-1")).toMatchObject({ title: "Cable clip", status: "running", projectId: null, machineId: "I-3", process: "print", estimateMinutes: null, materials: [{ itemId: "I-1", amount: null }] });
  });

  it("picks a project by its picture", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Write down a print" }));
    await user.click(await screen.findByRole("button", { name: "Planter" }));
    const go = await screen.findByRole("button", { name: "It is printing" });
    // The picture that was pressed is gone, so the keyboard goes on from here.
    expect(document.activeElement).toBe(go);
    await user.keyboard("{Enter}");
    await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ title: "Planter v1", projectName: "Planter", versionLabel: "v1", machineId: "I-3" }));
  });

  it("keeps one for later with its material, time and settings, and warns when a spool is too short", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Print or job" }));
    await user.click(await screen.findByRole("button", { name: "More choices" }));
    await user.type(dialog().getByLabelText("How long will it take?"), "eventually");
    expect(dialog().getByText("Write it like 1 h 30 or 45 min")).toBeTruthy();
    await user.clear(dialog().getByLabelText("How long will it take?"));
    await user.type(dialog().getByLabelText("How long will it take?"), "1:30");
    await user.selectOptions(dialog().getByLabelText("Material"), "PLA black");
    await user.type(dialog().getByLabelText("How much?"), "35");
    expect(dialog().getAllByText(/^Only 20\sg .*That is not enough\.$/u)).toHaveLength(1);
    await user.click(dialog().getByRole("button", { name: "Another material" }));
    await user.selectOptions(dialog().getAllByLabelText("Material")[1]!, "Something else");
    await user.type(dialog().getByLabelText("What is it?"), "Cotton wick");
    await user.click(dialog().getByText("Name and project"));
    await user.type(dialog().getByLabelText("What is it called?"), "Reservoir");
    await user.click(dialog().getByText("Settings"));
    await user.type(dialog().getByLabelText("Nozzle"), "215");
    await user.type(dialog().getByLabelText("Another setting"), "Fan speed");
    await user.type(dialog().getByLabelText("Value"), "40 %{Enter}");
    expect(dialog().getByLabelText("Fan speed")).toHaveProperty("value", "40 %");
    await user.click(dialog().getByRole("radio", { name: "Later" }));
    await user.click(dialog().getByRole("button", { name: "Plan it" }));
    await closed();
    expect(await saved(ai, "R-1")).toMatchObject({
      title: "Reservoir", status: "planned", projectName: "Planter", machineName: "Printer A1", process: "print", estimateMinutes: 90,
      settings: { nozzle_c: 215, fan_speed: "40 %" }, materials: [{ name: "PLA black", amount: 35 }, { itemId: null, name: "Cotton wick", amount: null }]
    });
  });

  it("starts from a recipe, and shows what was learned about the material", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", {
      seed: async (run) => {
        await workshop(run);
        await run("save_run", { title: "Collar", machine: "Printer A1", process: "print", outcome: "good", recipe: "PETG tight fits", settings: { nozzle_c: 250, bed_c: 72 }, materials: [{ item: "PETG orange", amount: 11, unit: "g" }] });
        await run("add_notes", { notes: [{ type: "lesson", title: "PETG sticks too well to smooth plates", body: "Use the textured one." }] });
      }
    });
    await user.click(await screen.findByRole("button", { name: "Print or job" }));
    expect(await screen.findByText("PETG sticks too well to smooth plates.")).toBeTruthy();
    // One press on the first form, and the fields behind "More choices" have them too.
    const recipe = await dialog().findByRole("checkbox", { name: /^Start from settings that worked\s*PETG tight fits: Nozzle 250 °C, Bed 72 °C$/u });
    await user.click(recipe);
    await user.click(dialog().getByRole("button", { name: "More choices" }));
    await user.click(dialog().getByText("Settings"));
    expect(dialog().getByLabelText("Nozzle")).toHaveProperty("value", "250");
    expect(dialog().getByLabelText("Start from settings that worked")).toHaveProperty("tagName", "SELECT");
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    await waitFor(async () => expect(await saved(ai, "R-2")).toMatchObject({ settings: { nozzle_c: 250, bed_c: 72 }, materials: [{ name: "PETG orange", amount: null }] }));
  });

  it("gives the settings of a recipe back with a second press", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", {
      seed: async (run) => { await workshop(run); await run("save_run", { title: "Collar", machine: "Printer A1", process: "print", outcome: "good", recipe: "PETG tight fits", settings: { nozzle_c: 250 }, materials: [{ item: "PETG orange", amount: 11, unit: "g" }] }); }
    });
    await user.click(await screen.findByRole("button", { name: "Print or job" }));
    const recipe = await dialog().findByRole("checkbox", { name: /^Start from settings/u });
    await user.click(recipe);
    await user.click(recipe);
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    await waitFor(async () => expect((await saved(ai, "R-2")).settings).toEqual({}));
  });

  it("says when the machine still has something on it, and clears it with one press", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: "Write down a print" }));
    // Two things do not fit on one plate, so this one is for later until the first is off.
    expect(await screen.findByRole("button", { name: "Plan it" })).toBeTruthy();
    expect(dialog().getByRole("radio", { name: "Later" })).toHaveProperty("checked", true);
    await user.click(dialog().getByRole("button", { name: "That one is done" }));
    await waitFor(() => expect(screen.queryByText(/still has Planter base on it/u)).toBeNull());
    expect(dialog().getByRole("button", { name: "It is printing" })).toBeTruthy();
    expect(await saved(ai, "R-1")).toMatchObject({ status: "done", outcome: null });
  });

  it("believes somebody who says that it is printing all the same", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: "Write down a print" }));
    await user.click(await screen.findByRole("radio", { name: "It is printing now" }));
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    await waitFor(async () => expect(await saved(ai, "R-2")).toMatchObject({ status: "running" }));
  });

  it("keeps what was typed when saving fails", async () => {
    const { user } = await openApp("/machines", { seed: workshop, respond: (path) => (path.endsWith("/save_run") ? new Response(JSON.stringify({ ok: false, error: { code: "internal", message: "The disk is full." } }), { status: 500 }) : undefined) });
    await user.click(await screen.findByRole("button", { name: "Write down a print" }));
    await user.type(await screen.findByLabelText("Something else"), "Cable clip{Enter}");
    await user.click(await screen.findByRole("button", { name: "It is printing" }));
    expect(await screen.findByText(/The disk is full/u)).toBeTruthy();
    expect(dialog().getByRole("heading", { name: "Cable clip" })).toBeTruthy();
  });

  it("uses the file somebody sends along, and its name", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Print or job" }));
    await user.click(await screen.findByRole("button", { name: "More choices" }));
    await user.upload(await screen.findByLabelText("Sliced file or model"), new File(["G28"], "base_plate.gcode"));
    await waitFor(() => expect(dialog().getByLabelText("File")).toHaveProperty("value", "F-1"));
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ fileId: "F-1", title: "Base plate v1", status: "running" }));
  });

  it("writes down one that is already done, result and all", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Write down a print" }));
    await user.type(await screen.findByLabelText("Something else"), "Hook{Enter}");
    await user.click(await screen.findByRole("radio", { name: "It is already done" }));
    await user.type(dialog().getByLabelText("How long did it take?"), "45 min");
    await user.click(dialog().getByRole("button", { name: "Good" }));
    await user.type(dialog().getByLabelText("Anything worth remembering?"), "Fits without glue");
    await user.click(dialog().getByRole("button", { name: "Write it down" }));
    expect(await screen.findByText(/^Hook came out good\./u)).toBeTruthy();
    expect(await saved(ai, "R-1")).toMatchObject({ status: "done", outcome: "good", minutes: 45, note: "Fits without glue" });
  });

  it("keeps a note also when nobody says how it came out, and does not lose it to a stray press", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", { seed: workshop });
    await user.click(await screen.findByRole("button", { name: "Print or job" }));
    await user.click(await screen.findByRole("radio", { name: "It is already done" }));
    await user.type(dialog().getByLabelText("Anything worth remembering?"), "Dry the spool first");
    pressBeside();
    await user.click(dialog().getByRole("button", { name: "Write it down" }));
    await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ status: "done", outcome: null, note: "Dry the spool first" }));
  });

  it("offers the next recipe that fits, and keeps the tick on what is shown", async () => {
    const { ai, user } = await openApp("/projects/planter/runs", {
      seed: async (run) => {
        await workshop(run);
        const recipe = (name: string, nozzle: number, project?: string) => run("save_run", { title: name, machine: "Printer A1", process: "print", outcome: "good", recipe: name, settings: { nozzle_c: nozzle }, materials: [{ item: "PETG orange", amount: 11, unit: "g" }], ...(project ? { project } : {}) });
        await recipe("PETG watertight", 255, "Planter");
        await recipe("PETG flat lids", 240);
      }
    });
    await user.click(await screen.findByRole("button", { name: /^(?:Print or job|Write down a print)$/u }));
    // The one of this very project comes first.
    await user.click(await dialog().findByRole("checkbox", { name: /PETG watertight/u }));
    await user.click(dialog().getByRole("button", { name: "Another one" }));
    expect(dialog().getByRole("checkbox", { name: /PETG flat lids/u })).toHaveProperty("checked", true);
    await user.click(dialog().getByRole("button", { name: "It is printing" }));
    await waitFor(async () => expect((await saved(ai, "R-3")).settings).toEqual({ nozzle_c: 240 }));
  });
});

it("says so when the settings that worked were made with another bit than the one in the machine", () => {
  const recipe = (settings: Run["settings"]) => ({ settings }) as Run;
  const mill = (...labels: string[]) => ({ machine: { loaded: labels.map((label) => ({ label })) } }) as unknown as MachineView;
  expect(otherBit(recipe({ bit: "6 mm upcut" }), mill("3.175 mm flat end mill"))).toBe("3.175 mm flat end mill");
  expect(otherBit(recipe({ tool: "6 mm upcut, 2 flutes" }), mill("6 mm upcut end mill"))).toBeNull();
  // Nobody can tell when one of them is not known.
  expect(otherBit(recipe({}), mill("6 mm upcut end mill"))).toBeNull();
  expect(otherBit(recipe({ bit: "6 mm upcut" }), mill())).toBeNull();
});

it("keeps a ticked recipe on the form when its material makes the list of others shorter", async () => {
  const { user } = await openApp("/projects/planter/runs", {
    seed: async (run) => {
      await workshop(run);
      const recipe = (name: string, item: string, nozzle: number, project?: string) => run("save_run", { title: name, machine: "Printer A1", process: "print", outcome: "good", recipe: name, settings: { nozzle_c: nozzle }, materials: [{ item, amount: 11, unit: "g" }], ...(project ? { project } : {}) });
      await run("save_stock", { items: [{ item: "Printer A1", machine: { loaded: [] } }] });
      await recipe("Clamp, strong", "PETG orange", 250);
      await recipe("Fine text", "PLA black", 205, "Planter");
      await recipe("Fast draft", "PLA black", 220, "Planter");
    }
  });
  await user.click(await screen.findByRole("button", { name: /^(?:Print or job|Write down a print)$/u }));
  await dialog().findByRole("checkbox", { name: /Start from settings/u });
  await user.click(dialog().getByRole("button", { name: "Another one" }));
  await user.click(dialog().getByRole("button", { name: "Another one" }));
  await user.click(dialog().getByRole("checkbox", { name: /Clamp, strong/u }));
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  const box = await dialog().findByRole("checkbox", { name: /Clamp, strong/u });
  expect(box).toHaveProperty("checked", true);
  await user.click(box);
  expect(dialog().queryByRole("checkbox", { checked: true })).toBeNull();
});

describe("finishing a print", () => {
  it("only selects when Good is pressed, so there is time for a remark, and says what left the stock", async () => {
    const { ai, sent, user } = await openApp("/machines/I-3", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: "Done or failed: Planter base" }));
    expect(await screen.findByRole("heading", { name: "How did the print come out?" })).toBeTruthy();
    expect(dialog().getByLabelText("Used")).toHaveProperty("value", "90");
    expect(dialog().getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
    await user.click(dialog().getByRole("button", { name: "Good" }));
    expect(sent.some(([op]) => op === "save_run")).toBe(false);
    expect(dialog().queryByText("What was not right?")).toBeNull();
    await user.type(dialog().getByLabelText("Anything worth remembering?"), "Smooth on the first try");
    pressBeside();
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/^Planter base came out good\. PETG orange: 90\sg used, 310\sg left\.$/u)).toBeTruthy();
    expect(await saved(ai, "R-1")).toMatchObject({ status: "done", outcome: "good", stockTaken: true, note: "Smooth on the first try" });
    expect(screen.queryByRole("button", { name: /do its job/u })).toBeNull();
    expect((await ai("get_project", { project: "P-1" })).currentVersion?.verdict).toBe("untested");
  });

  it.each(["Good", "Usable"])("asks after %s whether the version does its job, before the words", async (outcome) => {
    const { ai, user } = await openApp("/projects/planter", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: "Done or failed" }));
    await user.click(await screen.findByRole("button", { name: outcome }));
    const asked = await dialog().findByRole("group", { name: "Does v1 do its job?" });
    const words = dialog().getByRole("textbox", { name: "Anything worth remembering?" });
    expect(asked.compareDocumentPosition(words)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await user.click(within(asked).getByRole("radio", { name: "Needs work" }));
    await user.type(dialog().getByLabelText("What would you change next time?"), "A thicker arm");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("get_project", { project: "P-1" })).currentVersion).toMatchObject({ verdict: "needs_work" }));
    // What was said a moment ago is what changes now.
    await user.click(within(screen.getByRole("status", { name: "Messages" })).getByRole("button", { name: "Start v2" }));
    expect(await screen.findByLabelText("What changes in v2?")).toHaveProperty("value", "A thicker arm");
  });

  it("asks about the version in the same dialog when it was not good, and starts the next one with those words", async () => {
    const { ai, sent, user } = await openApp("/projects/planter", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: "Done or failed" }));
    await user.click(await screen.findByRole("button", { name: "Usable" }));
    expect(within(await dialog().findByRole("group", { name: "Does v1 do its job?" })).getByRole("radio", { name: "Not tried yet" })).toHaveProperty("checked", true);
    await user.click(dialog().getByRole("radio", { name: "Needs work" }));
    // The first choice is the simplest thing that can happen to a print, and the words of the trade are said plainly.
    expect(dialog().getAllByRole("checkbox").slice(0, 7).map((box) => box.closest("label")!.textContent)).toEqual(["weak or broke", "stringing", "warping", "layers slipped", "came loose", "clogged", "gaps or thin lines"]);
    await user.click(dialog().getByLabelText("weak or broke"));
    await user.click(dialog().getByLabelText("gaps or thin lines"));
    await user.type(dialog().getByLabelText("What would you change next time?"), "Thicker walls");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/^Planter base came out usable\. v1 needs work\./u)).toBeTruthy();
    // One press was one change.
    expect(sent.filter(([op]) => op === "save_run" || op === "save_version")).toHaveLength(1);
    expect((await ai("get_project", { project: "P-1" })).currentVersion).toMatchObject({ verdict: "needs_work" });
    expect((await saved(ai, "R-1")).problems).toEqual(["weak or broke", "under-extrusion"]);
    await user.click(within(screen.getByRole("status", { name: "Messages" })).getByRole("button", { name: "Start v2" }));
    expect(await screen.findByLabelText("What changes in v2?")).toHaveProperty("value", "Thicker walls");
    expect(dialog().getByLabelText("Why?")).toHaveProperty("value", "Weak or broke, gaps or thin lines.");
    expect(document.activeElement).toBe(dialog().getByLabelText("What changes in v2?"));
  });

  it("asks nothing about the version when the print failed, because there is nothing to try", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: /^Done or failed/u }));
    await user.click(await screen.findByRole("button", { name: "Good" }));
    await user.click(await dialog().findByRole("radio", { name: "Works" }));
    // A slip: it was no good after all, so nothing was said about the version either.
    await user.click(dialog().getByRole("button", { name: "Failed" }));
    expect(dialog().getByRole("button", { name: "Failed" }).textContent).toBe("Failedstart over");
    expect(dialog().queryByRole("group", { name: "Does v1 do its job?" })).toBeNull();
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ outcome: "failed" }));
    expect((await ai("get_project", { project: "P-1" })).currentVersion?.verdict).toBe("untested");
  });

  it("does not ask about a version that has its answer", async () => {
    const { ai, user } = await openApp("/projects/planter", { seed: async (run) => { await workshop(run); await running(run); await run("save_version", { project: "Planter", version: "v1", verdict: "works" }); } });
    await user.click(await screen.findByRole("button", { name: "Done or failed" }));
    await user.click(await screen.findByRole("button", { name: "Failed" }));
    expect(dialog().queryByText("Does v1 do its job?")).toBeNull();
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ outcome: "failed" }));
    expect((await ai("get_project", { project: "P-1" })).currentVersion?.verdict).toBe("works");
  });

  it("offers to take a broken bit out of stock", async () => {
    const { ai, user } = await openApp("/machines/I-2", { seed: async (run) => {
      await run("save_stock", { items: [{ name: "3 mm end mill", kind: "tool", count: 4 }] });
      await run("save_stock", { items: [{ name: "Mill", kind: "machine", machine: { type: "cnc", loaded: [{ slot: "Collet", item: "3 mm end mill", label: "3 mm end mill" }] } }] });
      await run("save_run", { title: "Tray", machine: "Mill", process: "mill", status: "running" });
    } });
    await user.click(await screen.findByRole("button", { name: "Done or failed: Tray" }));
    await user.click(await screen.findByRole("button", { name: "Failed" }));
    await user.click(dialog().getByLabelText("broken bit"));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("button", { name: "Take the bit out of stock" }));
    expect(await screen.findByText("3 mm end mill: 3 left")).toBeTruthy();
    expect((await ai("get_item", { item: "I-1" })).events[0]).toMatchObject({ delta: -1, reason: "Broke during Tray" });
  });

  it("says so when a photo did not get through, also after the dialog was closed", async () => {
    const { bench, user } = await openApp("/machines/I-3", { seed: async (run) => { await workshop(run); await running(run); } });
    let refuse = (): void => undefined;
    vi.spyOn(bench, "addFile").mockReturnValue(new Promise((_, reject) => (refuse = () => reject(new Error("The disk is full.")))));
    await user.click(await screen.findByRole("button", { name: /^Done or failed/u }));
    await user.upload(await screen.findByLabelText("Photos"), new File([new Uint8Array([0xff, 0xd8])], "base.jpg", { type: "image/jpeg" }));
    await user.click(dialog().getByRole("button", { name: "Close" }));
    await closed();
    refuse();
    expect(await screen.findByText("Photo of Planter base: The disk is full.")).toBeTruthy();
  });

  it("keeps a photo of a build until there is something to send it to", async () => {
    const { ai, user } = await openApp("/projects/planter/build", { seed: async (run) => { await workshop(run); await run("save_project", { project: "Planter", steps: [{ title: "Put it together", done: true }] }); } });
    await user.upload(await screen.findByLabelText("Photos"), new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "built.jpg", { type: "image/jpeg" }));
    expect(screen.getByText("When you save")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Good" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await saved(ai, "R-1")).photoIds).toHaveLength(1));
  });

  it("takes a build with a photo back, and gives the next one its photo too", async () => {
    const { ai, user } = await openApp("/projects/planter/build", { seed: async (run) => { await workshop(run); await run("save_project", { project: "Planter", steps: [{ title: "Put it together", done: true }] }); } });
    await user.upload(await screen.findByLabelText("Photos"), new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "built.jpg", { type: "image/jpeg" }));
    const build = async (code: string): Promise<void> => {
      await user.click(screen.getByRole("button", { name: "Good" }));
      await user.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(async () => expect((await saved(ai, code)).photoIds).toHaveLength(1));
      expect(await screen.findByText("Saved")).toBeTruthy();
    };
    await build("R-1");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("When you save")).toBeTruthy();
    expect((await ai("get_project", { project: "Planter" })).runs).toEqual([]);
    // Done again it has the photo it had, and not a second one like it.
    await user.click(await screen.findByRole("button", { name: "Redo" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect((await ai("get_project", { project: "Planter" })).runs[0]!.photoIds).toHaveLength(1);
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByText("When you save");
    await build("R-2");
  });

  it("takes what went wrong, a photo and the real amount when it failed", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: /^Done or failed/u }));
    await user.click(await screen.findByRole("button", { name: "Failed" }));
    await user.click(dialog().getByLabelText("warping"));
    await user.type(dialog().getByLabelText("Something else that went wrong"), "Elephant foot{Enter}");
    await user.type(dialog().getByLabelText("What would you change next time?"), "Brim");
    await user.upload(dialog().getByLabelText("Photos"), new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "base.jpg", { type: "image/jpeg" }));
    expect(await dialog().findByText("Saved")).toBeTruthy();
    await user.clear(dialog().getByLabelText("Used"));
    await user.type(dialog().getByLabelText("Used"), "25");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/^Planter base failed\. PETG orange: 25\sg used, 375\sg left\.$/u)).toBeTruthy();
    const run = await saved(ai, "R-1");
    expect(run).toMatchObject({ status: "done", outcome: "failed", problems: ["warping", "elephant foot"], note: "Brim", materials: [{ amount: 25 }] });
    expect(run.photoIds).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /do its job/u })).toBeNull();
  });

  it("does not save an amount it cannot read, or one of nothing in particular", async () => {
    const { ai, sent, user } = await openApp("/machines/I-3", { seed: async (run) => { await workshop(run); await run("save_run", { title: "Clip", machine: "Printer A1", process: "print", status: "running" }); } });
    await user.click(await screen.findByRole("button", { name: /^Done or failed/u }));
    await user.click(await screen.findByRole("button", { name: "Good" }));
    await user.type(dialog().getByLabelText("Used"), "3o");
    await user.selectOptions(dialog().getByLabelText("Material"), "PETG orange");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByText("Use a number")).toBeTruthy();
    expect(document.activeElement).toBe(dialog().getByLabelText("Used"));
    await user.clear(dialog().getByLabelText("Used"));
    await user.type(dialog().getByLabelText("Used"), "30");
    await user.selectOptions(dialog().getByLabelText("Material"), "");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByText("Which material?")).toBeTruthy();
    expect(document.activeElement).toBe(dialog().getByLabelText("Material"));
    expect(sent.some(([op]) => op === "save_run")).toBe(false);
    await user.selectOptions(dialog().getByLabelText("Material"), "PETG orange");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await saved(ai, "R-1")).materials).toMatchObject([{ itemId: "I-1", amount: 30, unit: "g" }]));
  });

  it("keeps an amount as much as it was when the spool counts in another unit", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: async (run) => { await workshop(run); await run("save_stock", { items: [{ name: "PLA bulk", kind: "material", unit: "kg", count: 5 }] }); await run("save_run", { title: "Clip", machine: "Printer A1", process: "print", status: "running" }); } });
    await user.click(await screen.findByRole("button", { name: /^Done or failed/u }));
    await user.type(await screen.findByLabelText("Used"), "30");
    await user.selectOptions(dialog().getByLabelText("Material"), "PLA bulk");
    expect(dialog().getByLabelText("Used")).toHaveProperty("value", "0.03");
    // And on the way back.
    await user.selectOptions(dialog().getByLabelText("Material"), "Something else");
    expect(dialog().getByLabelText("Used")).toHaveProperty("value", "30");
    await user.selectOptions(dialog().getByLabelText("Material"), "PLA bulk");
    await user.click(dialog().getByRole("button", { name: "Good" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("get_item", { item: "PLA bulk" })).item.quantity).toBe(4.97));
  });

  it("can be rated later", async () => {
    const { ai, user } = await openApp("/machines/I-3", { seed: async (run) => { await workshop(run); await running(run); } });
    await user.click(await screen.findByRole("button", { name: /^Done or failed/u }));
    await user.click(await screen.findByRole("button", { name: "Not sure yet, ask me later" }));
    await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ status: "done", outcome: null }));
  });
});

it("corrects a finished print without touching what was not changed", async () => {
  const { ai, user } = await openApp("/projects/planter/runs/R-1", {
    seed: async (run) => { await workshop(run); await running(run); await run("save_run", { run: "R-1", outcome: "usable", note: "A bit rough" }); }
  });
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  await user.click(await screen.findByText("Name and project"));
  const title = screen.getByLabelText("What is it called?");
  await user.clear(title);
  await user.type(title, "Planter base, first");
  await user.click(dialog().getByText("Settings"));
  await user.clear(dialog().getByLabelText("Nozzle"));
  await user.type(dialog().getByLabelText("Nozzle"), "240");
  await user.click(dialog().getByRole("button", { name: "Save" }));
  await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ title: "Planter base, first", outcome: "usable", note: "A bit rough", settings: { nozzle_c: 240 }, materials: [{ amount: 90 }] }));
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  await user.click(await screen.findByRole("button", { name: "Change how it came out, photos or notes" }));
  await user.click(await screen.findByRole("button", { name: "Good" }));
  await user.click(dialog().getByRole("button", { name: "Save" }));
  await waitFor(async () => expect((await saved(ai, "R-1")).outcome).toBe("good"));
});

it("moves to another project with its newest version, and keeps what was typed", async () => {
  const { ai, user } = await openApp("/projects/planter/runs/R-1", {
    seed: async (run) => { await workshop(run); await running(run); await run("save_run", { run: "R-1", outcome: "good" }); await run("save_project", { name: "Bike light" }); await run("save_version", { project: "Bike light" }); }
  });
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  await user.clear(await screen.findByLabelText("Used"));
  await user.type(dialog().getByLabelText("Used"), "77");
  await user.click(dialog().getByText("Name and project"));
  await user.clear(dialog().getByLabelText("How many copies?"));
  await user.type(dialog().getByLabelText("How many copies?"), "3");
  await user.selectOptions(dialog().getByLabelText("Project"), "Bike light");
  await waitFor(() => expect(within(dialog().getByLabelText("Version")).getByRole("option", { name: "v2 (current)" })).toHaveProperty("selected", true));
  // The other form would open without all this.
  expect(dialog().queryByRole("button", { name: /^Change how it came out/u })).toBeNull();
  await user.click(dialog().getByRole("button", { name: "Save" }));
  await waitFor(async () => expect(await saved(ai, "R-1")).toMatchObject({ projectName: "Bike light", versionLabel: "v2", copies: 3, materials: [{ amount: 77 }] }));
});
