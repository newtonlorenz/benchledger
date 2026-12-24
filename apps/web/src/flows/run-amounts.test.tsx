/** Numbers on the form for a print or job: read the way they are typed, or not saved at all. */
import { screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { BenchFile, ProjectDetail, Run } from "@benchledger/core/contract";
import { openApp } from "../testing/app.js";
import type { TestApp } from "../testing/app.js";
import "./run.js";

const dialog = () => within(screen.getByRole("dialog"));
/** The button that saves is called after what it does, which is not what these are about. */
const send = ({ user }: TestApp) => user.click(screen.getByRole("dialog").querySelector<HTMLElement>("button[type=submit]")!);
const saved = async ({ ai }: TestApp): Promise<Run> => (await ai("fetch", { id: "R-1" })).data as Run;
const retype = async ({ user }: TestApp, label: string, text: string): Promise<void> => {
  await user.clear(dialog().getByLabelText(label));
  await user.type(dialog().getByLabelText(label), text);
};

/** Opens every field. */
const more = ({ user }: TestApp) => user.click(dialog().getByRole("button", { name: /^(?:Change|More choices)$/u }));

/** A plate that takes 1 day, 4 hours and 45 minutes. */
async function openPlate(): Promise<TestApp> {
  const slice = { slicer: null, printer: "Printer A1", nozzle: "0.4", layerHeight: 0.2, plateType: null, material: "PETG", supports: false, totalMinutes: 1725, totalGrams: 320, totalMeters: null, plates: [], settings: {} };
  let project: ProjectDetail | undefined;
  const app = await openApp("/projects/planter/runs", {
    seed: async (ai, bench) => {
      await ai("save_stock", { items: [{ name: "PETG orange", kind: "material", unit: "g", count: 4000 }, { name: "Printer A1", kind: "machine", machine: { type: "3d_printer", loaded: [{ slot: "1", item: "PETG orange", label: "PETG orange" }] } }] });
      await ai("save_project", { name: "Planter" });
      await bench.addFile(new Uint8Array([71, 50, 56]), { name: "base.gcode", project: "Planter" }, { kind: "person", name: "You" });
      const read = await ai("get_project", { project: "Planter" });
      project = { ...read, files: read.files.map((file) => ({ ...file, kind: "slice", analysis: "ready", meta: { slice } })) as BenchFile[] };
    },
    respond: (at) => (at.endsWith("/get_project") && project ? { ok: true, result: project } : undefined)
  });
  await app.user.click(await screen.findByRole("button", { name: "Print or job" }));
  await screen.findByText(/^base\.gcode on Printer A1/u);
  return app;
}

it("keeps the minutes of a print that takes longer than a day", async () => {
  const app = await openPlate();
  await send(app);
  await waitFor(async () => expect((await saved(app)).estimateMinutes).toBe(1725));
});

it("does not save an amount it cannot read, and reads one with its unit", async () => {
  const app = await openPlate();
  await more(app);
  await retype(app, "How much?", "a lot");
  await send(app);
  expect(dialog().getByText("Use a number")).toBeTruthy();
  expect(document.activeElement).toBe(dialog().getByLabelText("How much?"));
  expect(app.sent.some(([op]) => op === "save_run")).toBe(false);
  await retype(app, "How much?", "1,000 g");
  expect(dialog().queryByText("Use a number")).toBeNull();
  await send(app);
  await waitFor(async () => expect((await saved(app)).materials).toMatchObject([{ itemId: "I-1", amount: 1000 }]));
});

it("keeps the thousands of a spindle speed, and wants whole copies", async () => {
  const app = await openApp("/machines/I-1", { seed: (ai) => ai("save_stock", { items: [{ name: "Router", kind: "machine", machine: { type: "cnc" } }] }) });
  await app.user.click(await screen.findByRole("button", { name: "Write down a milling job" }));
  await screen.findByRole("heading", { name: "What are you making?" });
  await app.user.type(await dialog().findByRole("textbox"), "Bracket{Enter}");
  await more(app);
  await app.user.click(dialog().getByText("Settings"));
  await retype(app, "Spindle", "12,000");
  await retype(app, "Feed", "1.200,5");
  await retype(app, "Bit", "1/4 inch");
  await app.user.click(dialog().getByText("Name and project"));
  await retype(app, "How many copies?", "two");
  await app.user.click(dialog().getByText("Name and project"));
  await send(app);
  // It was folded away, and is opened again.
  expect(document.activeElement).toBe(dialog().getByLabelText("How many copies?"));
  expect(dialog().getByText("Use a whole number")).toBeTruthy();
  expect(app.sent.some(([op]) => op === "save_run")).toBe(false);
  await retype(app, "How many copies?", "2");
  await send(app);
  await waitFor(async () => expect(await saved(app)).toMatchObject({ copies: 2, settings: { spindle_rpm: 12_000, feed_mm_min: 1200.5, bit: "1/4 inch" } }));
});
