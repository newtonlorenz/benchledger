/** The bike light mount: second version, on the printer right now. */
import { slicedProject, stl } from "../files/formats.js";
import { platePicture } from "../files/pictures.js";
import { clamp, plate, shoe } from "../shapes/mount.js";
import { once } from "../shapes/pieces.js";
import type { Story } from "../story.js";
import { COLOR } from "../workshop.js";

const project = "Bike light mount";
const RIDE = "How did the light hold up on the ride to work?";

export function mount({ on, ago, time, minutesAgo, filesRead, you, codex }: Story): void {
  const lightShoe = once(shoe);
  const strongerClamp = once(() => clamp(2));

  on(16, "21:10", () => you("save_project", { name: project, tags: ["bike"], goal: "Hold the front light on a 31.8 mm handlebar without slipping or rattling, and let go with one hand when I park." }));
  on(16, "21:32", async () => {
    await codex("save_project", {
      project,
      parts: [
        { name: "PETG ocean blue", quantity: 44, unit: "g", item: "PETG ocean blue", spec: "Clamp and shoe together" },
        { name: "M3 x 16 screws", quantity: 2, item: "M3 x 16 socket head screws", spec: "Socket head, to close the clamp" },
        { name: "M3 nyloc nuts", quantity: 2, item: "M3 nyloc nuts", spec: "They do not shake loose" },
        { name: "Rubber liner, 100 x 20 mm", item: "Old inner tubes", spec: "About 1 mm thick", note: "Cut it from an old inner tube." }
      ],
      checks: [
        { name: "Stays put on cobbles", expected: "No movement after 2 km" },
        { name: "Light comes off with one hand", expected: "Slides out with a firm push" },
        { name: "No cracks after tightening", expected: "0.8 Nm on each screw" }
      ]
    });
    await codex("add_notes", {
      notes: [
        { project, type: "fact", title: "Handlebar diameter at the clamp", value: "31.8", unit: "mm", basis: "measured" },
        { project, type: "fact", title: "Weight of the light", value: "118", unit: "g", basis: "measured" },
        { project, type: "decision", title: "Print the clamp standing on its side", body: "The layers then run round the bar. Printed flat, the ears snap off along a layer when the screw is tightened." }
      ]
    });
    await codex.file("clamp.stl", stl(clamp(1)), { project });
    await codex.file("light-shoe.stl", stl(lightShoe()), { project });
  });
  on(15, "19:26", () => you("save_run", {
    project, machine: "Bambu Lab P1S", title: "Clamp and shoe v1", file: "clamp.stl", outcome: "good", startedAt: time(15, "17:44"), endedAt: time(15, "19:18"), estimateMinutes: 92, recipe: "PETG clamp, strong",
    settings: { nozzle_c: 250, bed_c: 75, layer_height_mm: 0.2, wall_loops: 6, infill_percent: 40, infill_pattern: "gyroid", fan_max_percent: 30 }, materials: [{ item: "PETG black", amount: 41 }],
    note: "Two evenings of tightening and it has not cracked. Little fan and six walls make the difference."
  }));

  on(6, "08:05", () => codex("ask_maker", { project, questions: [{ title: RIDE, answer: "text", detail: "Did it turn on the bar, rattle or come loose? Which road was it?" }] }));
  on(4, "18:50", () => you("save_task", { task: RIDE, answer: "Fine on the smooth road, but it crept round the bar on the cobbles by the station." }));
  on(3, "20:30", async () => {
    await codex("save_project", { project, checks: [{ name: "Stays put on cobbles", result: "fail", measured: "Turned about 15 degrees" }, { name: "Light comes off with one hand", result: "pass" }, { name: "No cracks after tightening", result: "pass" }] });
    await codex("save_version", { project, version: "v1", verdict: "needs_work", learned: "Strong enough, and the shoe works well. Bare plastic on a smooth bar cannot hold it still." });
    await codex("save_version", { project, changes: "Room for a 1 mm rubber liner, grooves that keep the liner from turning, and a second screw.", why: "v1 crept round the bar on cobbles." });
    await codex.file("clamp.stl", stl(strongerClamp()), { project });
    await codex.file("light-shoe.stl", stl(lightShoe()), { project });
    await codex("save_project", {
      project, steps: [
        { title: "Print the clamp and the shoe", minutes: 96, needs: ["PETG ocean blue"], body: "Both on one plate, the clamp on its side. No supports. Use the recipe **PETG clamp, strong**." },
        { title: "Cut the liner", minutes: 5, needs: ["Rubber liner, 100 x 20 mm"], body: "Cut a strip of inner tube, 100 x 20 mm. Wash off the talc or it will slip." },
        { title: "Fit it to the bar", minutes: 10, needs: ["M3 x 16 screws", "M3 nyloc nuts"], body: "Press the liner into the grooves, close the clamp over the bar and tighten both screws in turn to **0.8 Nm**." }
      ]
    });
  });
  ago(1395, async () => {
    const parts = plate(strongerClamp(), lightShoe());
    const picture = await platePicture(parts.map(({ name, shape }) => ({ name, group: "", color: COLOR.blue, shape })));
    await codex.file("clamp-and-shoe.gcode.3mf", slicedProject({
      objects: parts, minutes: 96, picture,
      filament: { profile: "Prusament PETG", type: "PETG", color: COLOR.blue, grams: 43.6, meters: 14.3, nozzle: 250, bed: 75, flow: 9 },
      process: { name: "0.20mm Strength", layer: 0.2, walls: 6, infill: 40, pattern: "gyroid", brim: 0, outerWall: 80 }
    }), { project, cover: true, note: "Made up for this demo. The print settings are real, but there are no moves inside, so it will not print." });
  });
  ago(57, async () => {
    await filesRead();
    await you("save_run", { project, machine: "Bambu Lab P1S", file: "clamp-and-shoe.gcode.3mf", title: "Clamp and shoe v2", status: "running", startedAt: minutesAgo(58) });
  });
  ago(52, async () => {
    await codex("save_project", { project, where: "v2 is on the printer. When it is done, fit it with the rubber liner and ride the cobbles again. Check first that there are two long screws left." });
    await codex("ask_maker", { project, questions: [{ title: "How many M3 x 16 screws are left in Drawer 1?", answer: "number", unit: "pcs", item: "M3 x 16 socket head screws", detail: "v2 needs two. The drawer is marked as running low, so I would rather know before the print is done." }] });
  });
}
