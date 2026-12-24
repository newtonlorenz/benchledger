/** The plant waterer: third version, nearly there. */
import { controlBoard } from "../files/board.js";
import { glb, slicedProject, stl } from "../files/formats.js";
import { platePicture, takePicture } from "../files/pictures.js";
import { FIRMWARE, WIRING, moistureLog } from "../files/texts.js";
import { once } from "../shapes/pieces.js";
import { assembly, enclosure, lid, liftedPrint } from "../shapes/waterer.js";
import type { Shape } from "../shapes/solid.js";
import type { Story } from "../story.js";
import { COLOR } from "../workshop.js";

const project = "Plant waterer";

type Drawn = () => { box: Shape; cover: Shape };

export function waterer(story: Story): void {
  const v3 = once(() => ({ box: enclosure(3), cover: lid(3) }));
  plan(story);
  firstVersion(story);
  electronics(story);
  secondVersion(story);
  thirdVersion(story, v3);
  today(story, v3);
}

function plan({ on, you, claude }: Story): void {
  on(31, "20:14", () => you("save_project", {
    name: project, tags: ["balcony", "electronics"],
    goal: "Keep the tomatoes on the balcony alive while I am away for two weeks. One box on the wall that waters two pots when the soil is dry, runs on 12 V, and never floods the neighbour below."
  }));
  on(30, "19:02", () => claude("add_notes", {
    notes: [
      { project, type: "decision", title: "A tank and a pump, not a valve on a tap", body: "There is no tap on the balcony, and a valve that sticks open would flood the neighbour. A tank can only ever spill what is in it." },
      { project, type: "decision", title: "PETG for the box, not PLA", body: "It hangs in the afternoon sun, and PLA goes soft at about 60 °C." },
      { project, type: "decision", title: "Switch the pump with a transistor, not a relay", body: "It is silent, it needs only 3.3 V from the ESP32, and there are five in Drawer 6. The IRLZ44N stays cool at 0.6 A." },
      { project, type: "fact", title: "Pump size", value: "90 x 40 x 35", unit: "mm", basis: "spec", item: "12 V diaphragm pump (R385)" },
      { project, type: "fact", title: "Hose outer diameter", value: "8.0", unit: "mm", basis: "spec", body: "From the shop page. Measure it when it is here." }
    ]
  }));
  on(30, "19:20", () => claude("save_project", {
    project, where: "Parts picked, mostly from the drawers. Next is a first model of the box to see if everything fits.",
    parts: [
      { name: "PETG warm white", quantity: 165, unit: "g", item: "PETG warm white", spec: "For the box, brim included" },
      { name: "PETG terracotta", quantity: 48, unit: "g", item: "PETG terracotta", spec: "For the lid" },
      { name: "ESP32-C3 board", item: "XIAO ESP32-C3 board", spec: "Runs the program and reads the sensors" },
      { name: "12 V diaphragm pump", item: "12 V diaphragm pump (R385)", setAside: 1, spec: "12 V, 0.6 A, fits 6 mm hose" },
      { name: "Silicone hose, 6 x 8 mm", quantity: 1.5, unit: "m", item: null, spec: "6 mm inside, 8 mm outside, safe in the sun", note: "0.2 m from the tank and 1.3 m to the pots." },
      { name: "M3 heat-set inserts", quantity: 10, item: "M3 heat-set inserts, 5.7 mm", spec: "5.7 mm long, 4.0 mm hole" },
      { name: "M3 x 10 screws", quantity: 10, item: "M3 x 10 socket head screws", spec: "Socket head, six for the lid and four for the board" },
      { name: "Pump transistor", item: "IRLZ44N transistor", spec: "Logic level, 55 V, TO-220" },
      { name: "Step-down converter", item: "Step-down converter, MP1584", spec: "12 V in, 5 V out" },
      { name: "Soil moisture sensors", quantity: 2, item: "Soil moisture sensor, capacitive", spec: "Capacitive, 3.3 V, one for each pot" },
      { name: "Cable gland, PG7", item: null, spec: "For a 3 to 6.5 mm cable, 12.5 mm hole" },
      { name: "12 V power supply, 2 A", item: null, undecided: "A weatherproof one outside, or an indoor one with its cable through the window frame?" },
      { name: "Float switch for the tank", item: null, optional: true, spec: "Closes when the tank is empty", note: "The board has a pin for it. It can come later." },
      { name: "Heat-set insert tip", item: "Heat-set insert tip, M3", reusable: true }
    ],
    checks: [
      { name: "Inside stays dry under the tap for 10 minutes", expected: "Kitchen paper in the box is still dry" },
      { name: "Lid closes flush all the way round", expected: "Gap under 0.2 mm" },
      { name: "Hose slides through both ports without tools", expected: "Port 0.4 to 0.6 mm wider than the hose" },
      { name: "Pump moves 100 ml in under 10 seconds", expected: "Under 10 s through 1 m of hose" },
      { name: "Control board stays below 50 °C", expected: "After 20 minutes with the pump on for 4 s every minute" },
      { name: "Waters at the right moment", expected: "Starts below 35 percent, stops above 60 percent" }
    ]
  }));
}

function firstVersion({ on, time, you, claude }: Story): void {
  const print = { machine: "Bambu Lab P1S", project, version: "v1" };
  on(29, "10:30", async () => {
    await claude.file("enclosure.stl", stl(enclosure(1)), { project });
    await claude.file("lid.stl", stl(lid(1)), { project });
    await claude("save_version", { project, version: "v1", changes: "First design: a box with the pump on the left and the board on tall posts, a flat lid and four screws." });
  });
  on(28, "10:52", async () => {
    const { run } = await you("save_run", {
      ...print, title: "Enclosure v1", outcome: "failed", startedAt: time(28, "09:10"), endedAt: time(28, "10:45"), estimateMinutes: 245,
      settings: { nozzle_c: 250, bed_c: 70, layer_height_mm: 0.2, wall_loops: 4, infill_percent: 20, brim_mm: 0 }, materials: [{ item: "PETG warm white", amount: 48 }],
      problems: ["warping"], note: "The front right corner lifted 3 mm after an hour and a half, so I stopped it at 17 mm. Try a brim and a warmer bed."
    });
    const lifted = [{ name: "Enclosure v1", group: "", color: COLOR.white, shape: liftedPrint() }];
    await you.file("corner-lifted.jpg", await takePicture(lifted, { turn: 38, tilt: 17, bench: "#4b4f50" }), { run: run.id, note: "A render that shows how the corner came off the bed. Not a photo." });
  });
  on(27, "15:32", () => you("save_run", {
    ...print, title: "Enclosure and lid v1, with a brim", file: "enclosure.stl", outcome: "good", startedAt: time(27, "09:05"), endedAt: time(27, "15:24"), estimateMinutes: 340,
    settings: { nozzle_c: 250, bed_c: 75, layer_height_mm: 0.2, wall_loops: 4, infill_percent: 20, brim_mm: 5 }, materials: [{ item: "PETG warm white", amount: 137 }, { item: "PETG terracotta", amount: 43 }],
    note: "Flat on the bed this time. The brim comes off by hand."
  }));
  on(26, "18:40", () => you("save_project", {
    project, checks: [
      { name: "Inside stays dry under the tap for 10 minutes", result: "fail", measured: "Wet after 3 minutes", note: "Water runs in along the whole seam." },
      { name: "Lid closes flush all the way round", result: "pass", measured: "0.1 mm" }
    ]
  }));
  on(26, "18:55", async () => {
    await claude("save_version", { project, version: "v1", verdict: "failed", learned: "It leaked at the seam. A flat rim against a flat lid does not keep water out, however tight the screws are." });
    await claude("add_notes", { notes: [{ type: "lesson", title: "Give PETG parts longer than 100 mm a 5 mm brim", body: "Without one, the corners lift after an hour or two. A bed at 75 °C helps as well.", item: "Bambu Lab P1S", tags: ["petg", "warping"] }] });
  });
}

function electronics({ on, time, you, codex }: Story): void {
  on(24, "21:05", async () => {
    await codex.file("control-board.kicad_pcb", controlBoard(), { project, note: "52 x 36 mm, two-sided, all through-hole parts. Every gap is 0.25 mm or more, so the 30 degree bit can cut it." });
    await codex("add_notes", {
      notes: [
        { project, type: "decision", title: "Mill the board here instead of ordering it", body: "There is copper-clad board in Drawer 6, the gaps are wide enough for the engraving bit, and an order takes two weeks." },
        { project, type: "fact", title: "Board hole spacing", value: "44 x 28", unit: "mm", basis: "spec", body: "From the KiCad file. 3.2 mm holes." }
      ]
    });
  });
  on(22, "16:20", async () => {
    await you("save_run", {
      project, machine: "Shapeoko 5 Pro", title: "Control board, both sides", process: "mill", file: "control-board.kicad_pcb", outcome: "good", startedAt: time(22, "14:10"), endedAt: time(22, "16:05"), estimateMinutes: 85,
      settings: { tool: "30 degree engraving bit, 0.1 mm tip", spindle_rpm: 20_000, feed_mm_min: 400, plunge_mm_min: 120, depth_mm: 0.08, passes: 3, stepover_mm: 0.1, drill_mm: "0.9 and 1.1" },
      materials: [{ item: "Copper-clad board, two-sided, 100 x 70 mm", amount: 1 }], problems: ["uneven depth"], recipe: "Copper isolation, 30 degree bit",
      note: "The first pass missed the copper on one side. I skimmed the spoilboard, ran it again and every track is clean."
    });
    await codex("add_notes", {
      notes: [
        { type: "lesson", title: "Skim the spoilboard before milling copper", body: "The cut is 0.08 mm deep, so 0.05 mm of tilt is enough to miss the copper on one side and cut tracks too thin on the other.", item: "Shapeoko 5 Pro", tags: ["pcb"] },
        { type: "lesson", title: "Flip two-sided boards on two dowel pins", body: "Drill both 3 mm pin holes through the board and into the spoilboard before anything else. The two sides then line up within 0.1 mm.", item: "Shapeoko 5 Pro", tags: ["pcb"] }
      ]
    });
  });
  on(21, "20:45", async () => {
    await you("save_run", {
      project, machine: "Hakko FX-888D", title: "Control board parts", outcome: "good", startedAt: time(21, "19:20"), endedAt: time(21, "20:35"),
      settings: { tip_c: 350, solder: "SAC305, 0.8 mm", tip: "1.6 mm chisel" }, recipe: "Lead-free on a milled board", problems: ["cold joint"],
      materials: [{ item: "XIAO ESP32-C3 board", amount: 1 }, { item: "IRLZ44N transistor", amount: 1 }, { item: "Step-down converter, MP1584", amount: 1 }, { item: "1N5819 diodes", amount: 1 }, { item: "Capacitors, 470 uF 25 V", amount: 1 }],
      note: "One cold joint on the big ground pad. It took the heat after five seconds with more flux. There is no solder mask on a milled board, so use less solder than you think."
    });
  });
  on(20, "19:30", async () => {
    await codex.file("plant-waterer.ino", FIRMWARE, { project, note: "Reads the soil every 20 minutes and waters in short bursts." });
    await codex.file("wiring.md", WIRING, { project });
  });
  on(12, "20:10", async () => {
    await codex.file("soil-week.csv", moistureLog(), { project, note: "One week in the tomato pot with the old sensor, a reading every three hours." });
    await you("save_stock", { items: [{ item: "Soil moisture sensor, capacitive", count: 0, reason: "Died after a week in the pot. Water got in at the cut edge", project }] });
    await codex("add_notes", {
      notes: [
        { project, type: "fact", title: "Soil reading when dry", value: "2850", basis: "measured", body: "Raw reading from the old sensor. Measure again with the new ones." },
        { project, type: "fact", title: "Soil reading when wet", value: "1180", basis: "measured", body: "Raw reading from the old sensor. Measure again with the new ones." },
        { type: "lesson", title: "Seal the cut edge of a soil sensor with nail varnish", body: "The bare edge soaks up water. The last one lasted a week.", item: "Soil moisture sensor, capacitive", tags: ["electronics", "outdoors"] }
      ]
    });
  });
}

function secondVersion({ on, time, day, you, claude }: Story): void {
  on(25, "19:15", async () => {
    await claude("save_version", { project, changes: "The lid has a rim that reaches 4 mm into the box.", why: "Water should have to climb before it gets in. It needs no extra parts." });
    await claude.file("lid.stl", stl(lid(2)), { project });
  });
  on(17, "19:44", async () => {
    await you("save_run", {
      project, machine: "Bambu Lab P1S", title: "Enclosure and lid v2", file: "lid.stl", outcome: "usable", startedAt: time(17, "12:50"), endedAt: time(17, "19:32"), estimateMinutes: 385,
      settings: { nozzle_c: 250, bed_c: 75, layer_height_mm: 0.2, wall_loops: 5, infill_percent: 25, brim_mm: 5 }, materials: [{ item: "PETG warm white", amount: 150 }, { item: "PETG terracotta", amount: 45 }],
      problems: ["stringing"], note: "Strong enough to test, but there are hairs all over the inside. The filament crackled, so it was damp."
    });
    await claude("add_notes", { notes: [{ type: "lesson", title: "Dry PETG for 6 hours at 65 °C before a long print", body: "Damp PETG crackles at the nozzle and leaves hairs. A week outside the dry box is enough to spoil it.", item: "PETG warm white", tags: ["petg", "stringing"] }] });
  });
  on(16, "18:20", () => you("save_project", {
    project, checks: [
      { name: "Lid closes flush all the way round", result: "fail", measured: "1.0 mm gap", note: "Along the pump side. The longer rim lands on the pump." },
      { name: "Inside stays dry under the tap for 10 minutes", result: "fail", measured: "Damp on the pump side", note: "Dry on the other three sides." }
    ]
  }));
  on(16, "18:41", () => claude("save_version", { project, version: "v2", verdict: "needs_work", learned: "The rim works: three sides stayed dry. On the fourth it lands on the pump and holds the lid open by 1 mm." }));

  on(10, "20:20", () => you("save_order", {
    supplier: "Tinwhistle Electronics", number: "TW-2291", expectedAt: day(-7), shipping: 4.5, total: 23.6,
    lines: [
      { need: "Silicone hose, 6 x 8 mm", name: "Silicone hose, 6 x 8 mm", quantity: 2, unit: "m", price: 6.4 },
      { need: "M3 heat-set inserts", item: "M3 heat-set inserts, 5.7 mm", name: "M3 heat-set inserts, 5.7 mm, 100 pack", quantity: 100, price: 8.9 },
      { need: "Step-down converter", item: "Step-down converter, MP1584", name: "Step-down converter, MP1584", quantity: 2, price: 3.8 }
    ]
  }));
}

function thirdVersion({ on, time, day, filesRead, you, claude, chatgpt }: Story, v3: Drawn): void {
  on(7, "18:05", () => claude("save_order", { order: "TW-2291", status: "arrived", note: "You said the parcel is here. Nobody has counted it yet." }));
  on(6, "18:30", () => you("save_stock", {
    items: [{ item: "Step-down converter, MP1584", count: 2, reason: "Opened the parcel" }, { item: "Silicone hose, 6 x 8 mm", category: "Plumbing", location: "Shelf B", specs: { inner_diameter_mm: 6 } }]
  }));
  on(6, "19:10", () => claude("ask_maker", {
    project, questions: [{ title: "How thick is the hose, measured across the outside?", answer: "number", unit: "mm", detail: "Lay it on the bench and close the calipers until they just touch. I will size the ports in v3 from this number." }]
  }));
  on(5, "18:02", () => you("save_task", { task: "How thick is the hose, measured across the outside?", answer: "8.1" }));
  on(5, "18:20", async () => {
    await claude("add_notes", {
      notes: [
        { project, type: "fact", title: "Hose outer diameter", value: "8.1", unit: "mm", basis: "measured", body: "Measured with calipers. It would not pass the 8.0 mm ports in v1 and v2." },
        { project, type: "decision", title: "A gasket cord in a groove, not sealant", body: "The box has to open again when something fails. A 2 mm cord in a 1.6 mm groove is squeezed by 0.4 mm and can be replaced." }
      ]
    });
    await claude("save_version", {
      project, changes: "Groove for a 2 mm gasket cord, six screws instead of four, the pump sits 3 mm lower and the hose ports are 8.6 mm wide.",
      why: "The v2 rim landed on the pump and held the lid open by 1 mm, and the hose turned out to be 8.1 mm."
    });
    const { box, cover } = v3();
    await claude.file("enclosure.stl", stl(box), { project });
    await claude.file("lid.stl", stl(cover), { project });
    await claude.file("waterer-assembly.glb", glb(assembly(box, cover)), { project, cover: true, note: "Everything in place, with the lid standing behind the box." });
    await claude("save_project", { project, parts: [{ name: "Gasket cord, 2 mm", quantity: 0.6, unit: "m", item: null, spec: "Silicone, 2 mm round", note: "One loop round the rim is 0.45 m." }] });
  });
  on(5, "20:05", () => you("save_order", {
    supplier: "Bolt and Barrow", number: "BB-1042", expectedAt: day(1), shipping: 3.9, total: 14.5,
    lines: [
      { need: "Gasket cord, 2 mm", name: "Silicone gasket cord, 2 mm", quantity: 2, unit: "m", price: 4.2 },
      { need: "Soil moisture sensors", item: "Soil moisture sensor, capacitive", name: "Soil moisture sensor, capacitive", quantity: 2, price: 6.4 }
    ]
  }));
  on(4, "19:40", async () => {
    const { box } = v3();
    const picture = await platePicture([{ name: "Enclosure", group: "", color: COLOR.white, shape: box }]);
    await claude.file("enclosure.gcode.3mf", slicedProject({
      objects: [{ name: "Enclosure", shape: box }], minutes: 292, picture,
      filament: { profile: "PolyLite PETG", type: "PETG", color: COLOR.white, grams: 159.2, meters: 52.1, nozzle: 250, bed: 75, flow: 9 },
      process: { name: "0.20mm Strength", layer: 0.2, walls: 5, infill: 25, pattern: "gyroid", brim: 5, outerWall: 60 }
    }), { project, note: "Made up for this demo. The print settings are real, but there are no moves inside, so it will not print." });
    await claude("save_project", { project, where: "v3 is sliced and ready to print. Dry the white PETG first.", steps: STEPS });
  });
  on(3, "12:10", () => chatgpt("save_order", { order: "BB-1042", status: "shipped", expectedAt: day(1), trackingUrl: "https://example.com/track/BB-1042" }));
  on(3, "19:04", async () => {
    await filesRead();
    await you("save_run", {
      project, machine: "Bambu Lab P1S", file: "enclosure.gcode.3mf", title: "Enclosure v3", outcome: "good", startedAt: time(3, "14:02"), endedAt: time(3, "18:58"), recipe: "PETG, watertight box",
      settings: { drying: "6 h at 65 °C" }, note: "Clean and flat. I dried the filament overnight and there is not one hair. Water stands in the base without seeping through."
    });
  });
  on(2, "11:52", () => you("save_run", {
    project, machine: "Bambu Lab P1S", title: "Lid v3", file: "lid.stl", outcome: "good", startedAt: time(2, "10:08"), endedAt: time(2, "11:45"), estimateMinutes: 95,
    settings: { nozzle_c: 250, bed_c: 75, layer_height_mm: 0.2, wall_loops: 5, infill_percent: 25, brim_mm: 5 }, materials: [{ item: "PETG terracotta", amount: 46 }], note: "Printed with the outside up. The drop and the label frame are crisp."
  }));
}

const STEPS = [
  { title: "Print the box and the lid", minutes: 390, file: "enclosure.gcode.3mf", needs: ["PETG warm white", "PETG terracotta"], body: "Use the recipe **PETG, watertight box**. Dry the filament for 6 hours at 65 °C first.\n\nPrint the box on its base and the lid with the outside up. Neither needs supports." },
  { title: "Melt in the ten inserts", minutes: 20, file: "enclosure.stl", needs: ["M3 heat-set inserts", "Heat-set insert tip"], body: "Set the iron to **230 °C**. Six inserts go in the rim and four in the posts for the board.\n\nPush gently and stop when 0.2 mm still stands proud. Press the last bit flat with a cold steel ruler." },
  { title: "Solder and set up the control board", minutes: 75, file: "control-board.kicad_pcb", needs: ["ESP32-C3 board", "Pump transistor", "Step-down converter"], body: "Follow `wiring.md`.\n\n1. Set the converter to **5.0 V** before the ESP32 goes in.\n2. The stripe on D1 points to +12 V.\n3. Load `plant-waterer.ino` over USB." },
  { title: "Fit the pump and the hoses", minutes: 15, needs: ["12 V diaphragm pump", "Silicone hose, 6 x 8 mm"], body: "Lay the pump in its saddles with the barbs towards the ports.\n\nPush the hoses in from outside, then 15 mm onto the barbs. The port nearest the corner is the **inlet**." },
  { title: "Screw down the board and plug in", minutes: 10, file: "waterer-assembly.glb", needs: ["M3 x 10 screws"], body: "Four screws, finger tight plus a quarter turn. The USB socket faces the slot in the right wall.\n\nLeave a small loop in every cable so that drips fall off before they reach the board." },
  { title: "Bring in the 12 V cable", minutes: 10, needs: ["Cable gland, PG7", "12 V power supply, 2 A"], body: "Put the gland in the 12.5 mm hole with its seal on the outside. Feed the cable through, then tighten the cap until the cable cannot turn." },
  { title: "Lay the gasket cord and close the lid", minutes: 10, needs: ["Gasket cord, 2 mm", "M3 x 10 screws"], body: "Start the cord at the bottom edge, in the middle. Cut it so the ends just touch, and do not stretch it.\n\nTighten the six screws **crosswise**, a little at a time." },
  { title: "Test it wet, then hang it up", minutes: 30, needs: ["Soil moisture sensors"], body: "Put kitchen paper in the box, close it and hold it under the tap for 10 minutes. If the paper is dry, it can go on the wall.\n\nAfter that, measure dry and wet soil with each new sensor and put the numbers in the program." }
];

function today({ ago, minutesAgo, you, claude, codex }: Story, v3: Drawn): void {
  ago(33, async () => {
    const { run } = await you("save_run", {
      project, title: "First assembly of v3", process: "assemble", outcome: "good", startedAt: minutesAgo(150), endedAt: minutesAgo(34),
      settings: { insert_c: 230 }, materials: [{ item: "12 V diaphragm pump (R385)", amount: 1 }, { item: "M3 heat-set inserts, 5.7 mm", amount: 10 }, { item: "M3 x 10 socket head screws", amount: 4 }],
      note: "Everything fits. The hoses slide through the ports now, and the pump sits well below the rim. I ran it from the bench supply because the 12 V cable has no gland yet."
    });
    const soFar = assembly(v3().box, v3().cover).filter(({ name }) => name !== "Cable gland");
    await you.file("v3-so-far.jpg", await takePicture(soFar, { turn: -28, tilt: 24, bench: "#b9ab94" }), { run: run.id, note: "A render of v3 as it stands now, with the cable gland still to come. Not a photo." });
  });
  ago(31, () => you("save_project", {
    project, checks: [
      { name: "Hose slides through both ports without tools", result: "pass", measured: "8.6 mm port, 8.1 mm hose" },
      { name: "Pump moves 100 ml in under 10 seconds", result: "pass", measured: "7 s" },
      { name: "Control board stays below 50 °C", result: "pass", measured: "41 °C", note: "The converter is the warmest part." }
    ]
  }));
  ago(26, () => claude("save_project", {
    project, stage: "test",
    where: "v3 is printed, and the pump, hoses and board are in. The pump, port and temperature checks pass. The lid is waiting for you to check it. The gasket cord and soil sensors arrive tomorrow. Still open: the cable gland and which 12 V supply to use.",
    steps: STEPS.slice(0, 5).map(({ title }) => ({ title, done: true })),
    parts: [
      { name: "Cable gland, PG7", offers: [{ supplier: "Tinwhistle Electronics", price: 1.2, shipping: 4.5, url: "https://example.com/pg7-gland" }, { supplier: "Bolt and Barrow", price: 3.6, packSize: 5, shipping: 3.9, url: "https://example.com/pg7-gland-5-pack" }] },
      { name: "12 V power supply, 2 A", offers: [{ supplier: "Tinwhistle Electronics", price: 16.9, shipping: 4.5, url: "https://example.com/12v-outdoor" }, { supplier: "Tinwhistle Electronics", price: 9.5, shipping: 4.5, url: "https://example.com/12v-indoor" }] }
    ]
  }));
  ago(24, () => claude("ask_maker", {
    project, questions: [{
      title: "Does the v3 lid close flush all the way round?", answer: "confirm", check: "Lid closes flush all the way round", file: "waterer-assembly.glb",
      detail: "Set the lid on without the gasket cord or screws. Look along the pump side, where v2 stood open by 1 mm. If you can see light or slide a sheet of paper in, the answer is no."
    }]
  }));
  ago(19, () => codex("ask_maker", {
    project, questions: [{ title: "Take a photo of the wiring before the lid goes on", answer: "photo", detail: "From straight above, with the pump plug and the sensor sockets in view. I want to check that no cable crosses the gasket groove and that each one has a drip loop." }]
  }));
  ago(18, () => codex("save_project", { project, tasks: [{ title: "Put the dry and wet readings of the new sensors in the program", detail: "They arrive tomorrow. The numbers in there now come from the old one." }, { title: "Add a low-water warning once there is a float switch" }] }));
}
