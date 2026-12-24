/** Two projects that have hardly begun. */
import { stl } from "../files/formats.js";
import { sensorCase } from "../shapes/sensor.js";
import type { Story } from "../story.js";

const project = "Air quality sensor";

export function ideas({ on, you, chatgpt, claude }: Story): void {
  on(10, "21:30", () => you("save_project", { name: project, tags: ["electronics"], goal: "Something small on the shelf that tells me when to open a window. No phone app, just a light and a number." }));
  on(9, "20:10", async () => {
    await chatgpt("save_project", {
      project, stage: "design", where: "Almost everything is in the drawers. The sensor for carbon dioxide has to be chosen before the case can be drawn properly.",
      parts: [
        { name: "Carbon dioxide sensor", item: null, undecided: "SCD41, SCD40 or S8? They differ in price, size and how low they can measure." },
        { name: "ESP32-C3 board", item: "XIAO ESP32-C3 board", setAside: 1 },
        { name: "Temperature and humidity sensor", item: "SHT41 temperature and humidity sensor", setAside: 1, spec: "I2C, 3.3 V" },
        { name: "OLED display", item: "OLED display, 0.96 inch", spec: "128 x 64, I2C" },
        { name: "PLA light grey", quantity: 55, unit: "g", item: "PLA light grey" },
        { name: "Case, two halves", quantity: 2, item: null, make: true, spec: "Printed once the sensor is chosen" }
      ]
    });
    await chatgpt("ask_maker", {
      project, questions: [{
        title: "Which carbon dioxide sensor should we use?", need: "Carbon dioxide sensor", answer: "choice", options: ["SCD41, about 38 EUR", "SCD40, about 27 EUR", "S8, about 30 EUR"],
        detail: "SCD41: small, 400 to 5000 ppm, good to 40 ppm. My pick.\nSCD40: the same part, less precise, stops at 2000 ppm, which is plenty for a bedroom.\nS8: proven, but 33 mm long and needs 5 V, so the case grows by a third."
      }]
    });
    await chatgpt("save_project", {
      project,
      tasks: [{ title: "Draw the case around the chosen sensor", detail: "The sensor needs its own chamber, away from the warm ESP32, or it reads two degrees too high." }]
    });
  });
  on(8, "20:40", () => claude.file("case-idea.stl", stl(sensorCase()), { project, note: "A first shape to look at: a low puck that breathes through the top. Nothing in it is fixed yet." }));

  on(3, "22:05", () => you("save_project", { name: "Herb drying rack", goal: "Somewhere to hang mint and sage that is not the kitchen lamp." }));
}
