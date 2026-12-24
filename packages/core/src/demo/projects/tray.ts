/** The walnut desk tray: tested on offcuts, waiting for wood and a new end mill. */
import { stl } from "../files/formats.js";
import { takePicture } from "../files/pictures.js";
import { CUT_PLAN } from "../files/texts.js";
import { tray as trayShape } from "../shapes/tray.js";
import type { Story } from "../story.js";

const project = "Walnut desk tray";

export function tray({ on, time, day, you, claude, chatgpt }: Story): void {
  on(13, "20:02", () => you("save_project", { name: project, tags: ["desk", "wood"], goal: "One tray for the things that wander over my desk: phone, pens, keys and paper clips. Walnut, to match the shelf, and shallow enough to reach into." }));
  on(13, "20:25", async () => {
    const shape = trayShape();
    await claude.file("desk-tray.stl", stl(shape), { project });
    const picture = await takePicture([{ name: "Tray", group: "", color: "#7a5236", shape }], { turn: 24, tilt: 40, bench: "#c9c2b4" });
    await claude.file("desk-tray-preview.jpg", picture, { project, cover: true, note: "A render in walnut brown. Not a photo." });
    await claude("save_project", {
      project,
      parts: [
        { name: "Walnut blank, 300 x 150 x 22 mm", item: null, spec: "Planed on both sides, below 10 percent moisture", offers: [{ supplier: "Larkfield Timber", price: 24.5, shipping: 6.9, url: "https://example.com/walnut-blank" }, { supplier: "Oak and Ember", price: 31, shipping: 0, url: "https://example.com/walnut-board" }] },
        { name: "6 mm upcut end mill", item: "6 mm upcut end mill", reusable: true, spec: "2 flutes, 25 mm cutting length" },
        { name: "12.7 mm bowl bit", item: "Bowl bit, 12.7 mm, 4 mm corner radius", reusable: true, spec: "4 mm corner radius" },
        { name: "3.175 mm flat end mill", item: "3.175 mm flat end mill", reusable: true },
        { name: "Double-sided tape", item: "Double-sided tape, 50 mm" },
        { name: "Sandpaper, 120 to 320 grit", item: "Sandpaper, 120 to 320 grit" },
        { name: "Hardwax oil", quantity: 20, unit: "ml", item: "Hardwax oil, clear", spec: "Two thin coats" }
      ],
      checks: [{ name: "Phone lies flat in the big pocket", expected: "At least 2 mm of room on every side" }, { name: "Pens stay in the grooves", expected: "A round pencil does not roll out" }, { name: "Smooth to the touch", expected: "No tool marks after 320 grit" }]
    });
    await claude("add_notes", { notes: [
      { project, type: "decision", title: "Hold the blank with double-sided tape, not clamps", body: "The outline is cut in one go, so there is nowhere for a clamp to sit." },
      { project, type: "fact", title: "Phone with its case", value: "162 x 78 x 11", unit: "mm", basis: "measured" }
    ] });
  });

  on(9, "18:40", async () => {
    await you("save_stock", { items: [{ item: "Shapeoko 5 Pro", machine: { loaded: [{ slot: "Collet", item: "6 mm upcut end mill" }] } }] });
    await you("save_run", {
      project, machine: "Shapeoko 5 Pro", title: "Test pocket in an offcut", outcome: "failed", startedAt: time(9, "18:12"), endedAt: time(9, "18:31"), estimateMinutes: 15,
      settings: { tool: "6 mm upcut, 2 flutes", spindle_rpm: 24_000, feed_mm_min: 900, depth_mm: 2, stepover_percent: 40 }, problems: ["burning"], note: "Black walls and a smell of toast. The bit rubs instead of cutting. Slower spindle, faster feed."
    });
  });
  on(8, "19:15", async () => {
    await you("save_run", {
      project, machine: "Shapeoko 5 Pro", title: "Test pocket, slower spindle", outcome: "good", startedAt: time(8, "18:48"), endedAt: time(8, "19:06"), estimateMinutes: 14, recipe: "Walnut roughing, 6 mm upcut",
      settings: { tool: "6 mm upcut, 2 flutes", spindle_rpm: 18_000, feed_mm_min: 1800, plunge_mm_min: 500, depth_mm: 2.5, stepover_percent: 40, finish_allowance_mm: 0.2 }, note: "Real chips instead of dust, clean walls and no burning."
    });
    await claude("add_notes", { notes: [{ type: "lesson", title: "Take the last 0.2 mm in hardwood as a climb cut", body: "Rough the pocket first and leave 0.2 mm. A climb cut at full depth then leaves walls that hardly need sanding.", item: "Shapeoko 5 Pro", tags: ["wood"] }] });
  });
  on(7, "19:32", async () => {
    await you("save_run", {
      project, machine: "Shapeoko 5 Pro", title: "Outline test in an offcut", outcome: "failed", startedAt: time(7, "19:14"), endedAt: time(7, "19:20"), estimateMinutes: 12,
      settings: { tool: "6 mm upcut, 2 flutes", spindle_rpm: 18_000, feed_mm_min: 1500, depth_mm: 2.5 }, problems: ["hit a clamp"], note: "The bit ran into a clamp and chipped a flute. My fault: I moved the clamp after setting zero."
    });
    await you("save_stock", { items: [{ item: "6 mm upcut end mill", count: 0, reason: "Chipped a flute on a clamp", project }, { item: "Shapeoko 5 Pro", machine: { loaded: [{ slot: "Collet", item: "3.175 mm flat end mill" }] } }] });
    await claude("add_notes", { notes: [{ type: "lesson", title: "Run the first lap in the air after moving anything on the table", body: "Set zero 10 mm too high, watch one lap and then lower it. It takes two minutes. An end mill costs 21 EUR.", item: "Shapeoko 5 Pro" }] });
  });
  on(6, "20:41", () => chatgpt("save_order", {
    supplier: "Halden Cutting Tools", number: "HC-7730", expectedAt: day(4), shipping: 5.9, total: 27.4,
    lines: [{ need: "6 mm upcut end mill", item: "6 mm upcut end mill", name: "6 mm upcut end mill, 2 flutes", quantity: 1, price: 21.5 }]
  }));
  on(6, "20:55", async () => {
    await claude.file("cut-plan.md", CUT_PLAN, { project });
    await claude("save_project", {
      project, stage: "source", where: "Settings are proven on offcuts. Waiting for a new 6 mm end mill, and the walnut still has to be bought. Check that there is enough oil for two coats.",
      steps: [
        { title: "Tape down the blank", minutes: 10, needs: ["Walnut blank, 300 x 150 x 22 mm", "Double-sided tape"], body: "Wipe both faces clean. Press the blank down with your full weight for half a minute." },
        { title: "Cut it", minutes: 110, file: "cut-plan.md", needs: ["6 mm upcut end mill", "12.7 mm bowl bit", "3.175 mm flat end mill"], body: "Follow the cutting plan from top to bottom. Set zero again after every tool change." },
        { title: "Sand and oil", minutes: 60, file: "desk-tray-preview.jpg", needs: ["Sandpaper, 120 to 320 grit", "Hardwax oil"], body: "Sand with 120, 180, 240 and 320 grit. Two thin coats of oil, 12 hours apart, and wipe off all that has not soaked in." }
      ],
      tasks: [{ title: "Turn the cutting plan into toolpaths", detail: "Wait until the new end mill is here and measured. The finishing cut depends on its real diameter." }]
    });
  });
}
