/** The camera slider: finished, and in use. */
import { glb, stl } from "../files/formats.js";
import { SLIDER_PARTS } from "../files/texts.js";
import { assembly, carriage } from "../shapes/slider.js";
import type { Story } from "../story.js";

const project = "Camera slider";

export function slider({ on, time, you, claude, codex, chatgpt }: Story): void {
  on(61, "19:30", () => you("save_project", { name: project, tags: ["filming"], goal: "Slow, level camera moves for filming at the bench. About 18 cm of travel, and quiet enough to record sound beside it." }));
  on(61, "20:05", () => claude("save_project", {
    project,
    parts: [
      { name: "2040 extrusion, 300 mm", item: "Aluminium extrusion 2040, 500 mm", spec: "Cut to 300 mm from a 500 mm length" },
      { name: "V-slot wheels", quantity: 4, item: "V-slot wheels" },
      { name: "M5 x 30 screws", quantity: 4, item: "M5 x 30 button head screws", spec: "Wheel axles" },
      { name: "M5 T-nuts", quantity: 8, item: "M5 T-nuts for 20 mm extrusion" },
      { name: "NEMA 17 motor", item: "NEMA 17 stepper motor", spec: "1.8 degree" },
      { name: "TMC2209 driver", item: "TMC2209 stepper driver", spec: "Runs the motor without a whine" },
      { name: "ESP32 development board", item: "ESP32 development board" },
      { name: "GT2 belt, 6 mm", quantity: 1.3, unit: "m", item: "GT2 belt, 6 mm" },
      { name: "GT2 pulleys, 20 teeth", quantity: 2, item: "GT2 pulleys, 20 teeth" },
      { name: "PLA for the ends and the carriage", quantity: 140, unit: "g", item: "PLA matte charcoal", alternatives: ["PLA marigold"] }
    ],
    checks: [
      { name: "Carriage does not rock", expected: "Under 0.1 mm at the camera screw" },
      { name: "Moves without visible steps", expected: "18 cm in 60 seconds, filmed at 50 mm" },
      { name: "Quiet enough to record beside", expected: "Under 35 dB at 1 m" },
      { name: "Carries the camera", expected: "1.5 kg with less than 0.5 mm of sag" }
    ]
  }));
  on(58, "21:20", () => you("save_run", {
    project, machine: "Bambu Lab P1S", title: "Carriage v1", outcome: "good", startedAt: time(58, "18:55"), endedAt: time(58, "21:10"), estimateMinutes: 130,
    settings: { nozzle_c: 220, bed_c: 55, layer_height_mm: 0.2, wall_loops: 4, infill_percent: 25 }, materials: [{ item: "PLA marigold", amount: 47 }]
  }));
  on(55, "19:10", async () => {
    await you("save_project", { project, checks: [{ name: "Carriage does not rock", result: "fail", measured: "0.6 mm", note: "All four wheels are fixed, so there is no way to take up the slack." }] });
    await claude("save_version", { project, version: "v1", verdict: "needs_work", learned: "Fixed wheels leave 0.6 mm of play. Two of the four need to be adjustable." });
    await claude("save_version", { project, changes: "Eccentric spacers on the two front wheels, and a round boss under the camera screw.", why: "The carriage rocked by 0.6 mm." });
    await claude.file("carriage.stl", stl(carriage()), { project });
    await claude.file("camera-slider.glb", glb(assembly()), { project, cover: true });
    await chatgpt.file("bill-of-materials.csv", SLIDER_PARTS, { project });
  });
  on(50, "20:44", () => you("save_run", {
    project, machine: "Bambu Lab P1S", title: "Carriage v2 and both ends", file: "carriage.stl", outcome: "good", startedAt: time(50, "14:20"), endedAt: time(50, "20:31"), estimateMinutes: 365, recipe: "PLA, flat and stiff",
    settings: { nozzle_c: 220, bed_c: 55, layer_height_mm: 0.2, wall_loops: 5, infill_percent: 30, infill_pattern: "gyroid" }, materials: [{ item: "PLA marigold", amount: 49 }, { item: "PLA matte charcoal", amount: 86 }], note: "The carriage is flat within 0.05 mm across the wheel holes."
  }));
  on(48, "20:10", async () => {
    await codex("save_run", { project, title: "Motor program on the ESP32", process: "flash", outcome: "good", startedAt: time(48, "19:40"), endedAt: time(48, "19:52"), settings: { board: "ESP32-DevKitC", microsteps: 64, motor_current_a: 0.7 }, note: "Start, stop and speed from a web page on the phone." });
    await codex("add_notes", { notes: [{ project, type: "decision", title: "Run the motor at 0.7 A, not 1.5 A", body: "The carriage needs very little force, and at 0.7 A the motor stays cool and silent." }] });
  });
  on(47, "17:30", () => you("save_run", {
    project, title: "Putting it together", process: "assemble", outcome: "good", startedAt: time(47, "14:15"), endedAt: time(47, "17:20"),
    materials: [
      { item: "Aluminium extrusion 2040, 500 mm", amount: 1 }, { item: "V-slot wheels", amount: 4 }, { item: "M5 x 30 button head screws", amount: 4 }, { item: "M5 T-nuts for 20 mm extrusion", amount: 8 }, { item: "NEMA 17 stepper motor", amount: 1 },
      { item: "TMC2209 stepper driver", amount: 1 }, { item: "ESP32 development board", amount: 1 }, { item: "GT2 belt, 6 mm", amount: 1.3, unit: "m" }, { item: "GT2 pulleys, 20 teeth", amount: 2 }, { item: "608 bearings", amount: 1 }
    ], note: "Turn the eccentric spacers until the wheels just stop spinning freely."
  }));
  on(46, "20:20", async () => {
    await you("save_project", {
      project, checks: [
        { name: "Carriage does not rock", result: "pass", measured: "0.05 mm" }, { name: "Moves without visible steps", result: "pass", measured: "Smooth in slow motion too" },
        { name: "Quiet enough to record beside", result: "pass", measured: "31 dB" }, { name: "Carries the camera", result: "pass", measured: "0.3 mm of sag with 1.5 kg" }
      ]
    });
    await claude("save_version", { project, version: "v2", verdict: "works", learned: "Two adjustable wheels take out all the play, and a low motor current keeps it silent." });
    await claude("add_notes", {
      notes: [
        { type: "lesson", title: "Leave 0.2 mm for a press fit and 0.3 mm for parts that slide", body: "Measured on the P1S in PLA and PETG with a 0.4 mm nozzle. The 608 bearing went in by hand at 0.2 mm.", item: "Bambu Lab P1S", tags: ["fit"] },
        { type: "lesson", title: "Make half of the wheels on a rail adjustable", body: "Two fixed wheels set the line and two on eccentric spacers take up the play.", tags: ["motion"] }
      ]
    });
    await claude("save_project", {
      project, stage: "done", where: "Finished and in use. It lives on Shelf A with its 12 V supply.",
      steps: [
        { title: "Cut the rail to 300 mm", minutes: 15, done: true, needs: ["2040 extrusion, 300 mm"], body: "Deburr both ends, inside the slots as well." },
        { title: "Build the carriage", minutes: 40, done: true, file: "carriage.stl", needs: ["V-slot wheels", "M5 x 30 screws"], body: "Fixed wheels at the back, eccentric spacers at the front." },
        { title: "Fit the ends, the motor and the belt", minutes: 60, done: true, file: "camera-slider.glb", needs: ["M5 T-nuts", "NEMA 17 motor", "GT2 belt, 6 mm", "GT2 pulleys, 20 teeth"], body: "The belt should sound like a low note when you pluck it, not flap." },
        { title: "Load the program and set the current", minutes: 20, done: true, needs: ["TMC2209 driver", "ESP32 development board"], body: "Set the driver to **0.7 A** before the motor is plugged in." }
      ]
    });
  });
}
