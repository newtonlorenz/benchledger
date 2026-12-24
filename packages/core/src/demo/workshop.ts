/** The room itself: settings, machines, and what is on the shelves. */
import type { OpInput } from "../contract/index.js";
import type { Story } from "./story.js";

type Line = OpInput<"save_stock">["items"][number];

const ABOUT = [
  "Metric only, please: millimetres, grams and degrees Celsius.",
  "I prefer M3 heat-set inserts and socket screws to snap fits and self-tapping screws.",
  "PETG for anything that lives outdoors or gets warm in the sun. PLA is fine for jigs and things on a desk.",
  "Never call a part tested until I have held it in my hand.",
  "Look in the drawers before you suggest buying something.",
  "Nothing I build is wired to the mains. Everything runs on 5 V or 12 V."
].join("\n");

export const COLOR = { white: "#ece6d8", terracotta: "#b9583a", charcoal: "#3a3d40", blue: "#2b66a5", grey: "#9a9fa3", marigold: "#e0a32c", black: "#1d1f21" } as const;

const filament = (name: string, brand: string, material: string, color: string, rest: Line): Line => ({
  name, kind: "material", category: "Filament", brand, unit: "g",
  specs: { material, color_hex: color, diameter_mm: 1.75, ...(material === "PETG" ? { nozzle_c: 250, bed_c: 75, drying_c: 65 } : material === "PLA" ? { nozzle_c: 220, bed_c: 55 } : {}) }, ...rest
});

/** What ChatGPT read from photos of the drawers: names and places are right, amounts are guesses. */
const SHELVES: readonly Line[] = [
  filament("PETG warm white", "Polymaker", "PETG", COLOR.white, { estimate: 950, location: "Dry box", lowAt: 250 }),
  filament("PETG terracotta", "Polymaker", "PETG", COLOR.terracotta, { estimate: 400, location: "Dry box", lowAt: 250 }),
  filament("PETG ocean blue", "Prusament", "PETG", COLOR.blue, { estimate: 900, location: "Dry box", lowAt: 250 }),
  filament("PETG black", "Prusament", "PETG", COLOR.black, { estimate: 720, location: "Dry box", lowAt: 250 }),
  filament("PLA matte charcoal", "Bambu Lab", "PLA", COLOR.charcoal, { estimate: 800, location: "Dry box", lowAt: 200 }),
  filament("PLA marigold", "Polymaker", "PLA", COLOR.marigold, { estimate: 610, location: "Shelf B", lowAt: 200 }),
  filament("PLA light grey", "Bambu Lab", "PLA", COLOR.grey, { estimate: 330, location: "Prusa MINI+", lowAt: 200 }),
  filament("TPU 95A black", "Overture", "TPU", "#232526", { estimate: 460, location: "Dry box", specs: { material: "TPU 95A", color_hex: "#232526", diameter_mm: 1.75, nozzle_c: 225, bed_c: 45, max_flow_mm3_s: 3 } }),
  filament("ASA white", "Polymaker", "ASA", "#f1f0ec", { level: "out", location: "Shelf B" }),
  { name: "Birch plywood, 9 mm, 600 x 300 mm", kind: "material", category: "Wood and sheet", unit: "sheet", estimate: 3, location: "Timber rack", specs: { thickness_mm: 9 } },
  { name: "Old inner tubes", kind: "material", category: "Rubber and foam", level: "plenty", location: "Shelf B", notes: "Cut into strips they make good grips and liners. About 1 mm thick." },
  { name: "Walnut offcuts, 20 mm", kind: "material", category: "Wood and sheet", level: "plenty", location: "Timber rack", notes: "Good for test cuts. Nothing longer than 180 mm." },
  { name: "Clear acrylic sheet, 3 mm, 300 x 200 mm", kind: "material", category: "Wood and sheet", unit: "sheet", location: "Timber rack", specs: { thickness_mm: 3 } },
  { name: "Copper-clad board, two-sided, 100 x 70 mm", kind: "material", category: "Electronics", estimate: 6, location: "Drawer 6", specs: { base: "FR1", thickness_mm: 1.6, copper_um: 35 }, unitCost: 1.4 },

  { name: "M3 x 8 socket head screws", category: "Fasteners", estimate: 80, location: "Drawer 1", lowAt: 20, specs: { thread: "M3", length_mm: 8, drive: "hex 2.5" }, unitCost: 0.05 },
  { name: "M3 x 10 socket head screws", category: "Fasteners", estimate: 50, location: "Drawer 1", lowAt: 20, specs: { thread: "M3", length_mm: 10, drive: "hex 2.5" }, unitCost: 0.05 },
  { name: "M3 x 16 socket head screws", category: "Fasteners", level: "low", location: "Drawer 1", specs: { thread: "M3", length_mm: 16, drive: "hex 2.5" }, unitCost: 0.06 },
  { name: "M3 heat-set inserts, 5.7 mm", category: "Fasteners", estimate: 25, location: "Drawer 2", lowAt: 30, specs: { thread: "M3", length_mm: 5.7, outer_diameter_mm: 4.6, pilot_hole_mm: 4 }, unitCost: 0.09 },
  { name: "M3 nyloc nuts", category: "Fasteners", estimate: 60, location: "Drawer 2", lowAt: 15, specs: { thread: "M3" }, unitCost: 0.04 },
  { name: "M5 x 30 button head screws", category: "Fasteners", estimate: 20, location: "Drawer 1", specs: { thread: "M5", length_mm: 30, drive: "hex 3" } },
  { name: "M5 T-nuts for 20 mm extrusion", category: "Fasteners", estimate: 40, location: "Drawer 3", specs: { thread: "M5", slot_mm: 6 } },

  { name: "XIAO ESP32-C3 board", category: "Electronics", brand: "Seeed Studio", model: "XIAO ESP32C3", estimate: 3, location: "Drawer 5", specs: { supply_v: 5, logic_v: 3.3, width_mm: 17.8, length_mm: 21 }, unitCost: 5.9 },
  { name: "ESP32 development board", category: "Electronics", brand: "Espressif", model: "ESP32-DevKitC", estimate: 2, location: "Drawer 5", specs: { supply_v: 5, logic_v: 3.3 }, unitCost: 9.5 },
  { name: "IRLZ44N transistor", category: "Electronics", brand: "Infineon", estimate: 5, location: "Drawer 6", specs: { type: "N-channel MOSFET, logic level", max_v: 55, package: "TO-220" }, unitCost: 1.1 },
  { name: "1N5819 diodes", category: "Electronics", estimate: 20, location: "Drawer 6", specs: { type: "Schottky", max_v: 40, max_a: 1 } },
  { name: "Resistor kit, 1/4 W", category: "Electronics", level: "plenty", location: "Drawer 6", notes: "10 ohm to 1 Mohm, 1 percent." },
  { name: "Capacitors, 470 uF 25 V", category: "Electronics", estimate: 8, location: "Drawer 6", specs: { capacitance_uf: 470, max_v: 25, diameter_mm: 8 } },
  { name: "Step-down converter, MP1584", category: "Electronics", estimate: 1, location: "Drawer 5", specs: { input_v: "4.5 to 28", output_v: "0.8 to 20", max_a: 3 }, unitCost: 1.9 },
  { name: "Soil moisture sensor, capacitive", category: "Electronics", estimate: 1, location: "Drawer 5", specs: { supply_v: "3.3 to 5.5", length_mm: 98 }, unitCost: 3.2 },
  { name: "SHT41 temperature and humidity sensor", category: "Electronics", brand: "Sensirion", estimate: 2, location: "Drawer 5", specs: { interface: "I2C", supply_v: 3.3 }, unitCost: 4.6 },
  { name: "OLED display, 0.96 inch", category: "Electronics", estimate: 3, location: "Drawer 5", specs: { interface: "I2C", pixels: "128 x 64", supply_v: 3.3 } },
  { name: "NEMA 17 stepper motor", category: "Motion", estimate: 2, location: "Shelf B", specs: { step_deg: 1.8, current_a: 1.5, holding_torque_nm: 0.4 }, unitCost: 12.5 },
  { name: "TMC2209 stepper driver", category: "Electronics", estimate: 3, location: "Drawer 5", specs: { max_a: 2, supply_v: "4.75 to 28" }, unitCost: 4.9 },
  { name: "12 V diaphragm pump (R385)", category: "Plumbing", estimate: 1, location: "Shelf B", specs: { supply_v: 12, current_a: 0.6, barb_mm: 7 }, unitCost: 8.9 },
  { name: "GT2 belt, 6 mm", category: "Motion", unit: "m", estimate: 5, location: "Drawer 4", specs: { pitch_mm: 2, width_mm: 6 } },
  { name: "GT2 pulleys, 20 teeth", category: "Motion", estimate: 5, location: "Drawer 4", specs: { teeth: 20, bore_mm: 5 } },
  { name: "V-slot wheels", category: "Motion", estimate: 8, location: "Drawer 4", specs: { outer_diameter_mm: 24, bore_mm: 5 } },
  { name: "Aluminium extrusion 2040, 500 mm", category: "Motion", estimate: 2, location: "Timber rack", specs: { length_mm: 500 }, unitCost: 9.8 },
  { name: "608 bearings", category: "Motion", estimate: 10, location: "Drawer 4", specs: { bore_mm: 8, outer_diameter_mm: 22, width_mm: 7 } },

  { name: "Digital calipers, 150 mm", kind: "tool", category: "Measuring", brand: "Mitutoyo", location: "Pegboard" },
  { name: "Multimeter", kind: "tool", category: "Measuring", brand: "UNI-T", location: "Pegboard" },
  { name: "Hex driver set", kind: "tool", category: "Hand tools", brand: "Wera", location: "Pegboard" },
  { name: "Heat-set insert tip, M3", kind: "tool", category: "Hand tools", location: "Drawer 7", notes: "Fits the soldering iron." },
  { name: "Filament dryer", kind: "tool", category: "3D printing", brand: "Sunlu", location: "Shelf A" },
  { name: "6 mm upcut end mill", kind: "tool", category: "Cutters", estimate: 1, location: "Drawer 8", specs: { diameter_mm: 6, flutes: 2, cut_length_mm: 25 }, unitCost: 21.5 },
  { name: "3.175 mm flat end mill", kind: "tool", category: "Cutters", estimate: 2, location: "Drawer 8", specs: { diameter_mm: 3.175, flutes: 2 } },
  { name: "Bowl bit, 12.7 mm, 4 mm corner radius", kind: "tool", category: "Cutters", estimate: 1, location: "Drawer 8", specs: { diameter_mm: 12.7, corner_radius_mm: 4 } },
  { name: "30 degree engraving bit, 0.1 mm tip", kind: "tool", category: "Cutters", estimate: 4, location: "Drawer 8", specs: { angle_deg: 30, tip_mm: 0.1 } },

  { name: "0.4 mm hardened nozzle for the P1S", category: "3D printing", brand: "Bambu Lab", estimate: 1, location: "Drawer 7", lowAt: 2, unitCost: 17.9 },
  { name: "Solder, SAC305, 0.8 mm", kind: "consumable", category: "Soldering", brand: "Stannol", level: "plenty", location: "Drawer 7", specs: { diameter_mm: 0.8, melting_c: 217 } },
  { name: "Desoldering braid, 2 mm", kind: "consumable", category: "Soldering", level: "low", location: "Drawer 7" },
  { name: "Isopropyl alcohol", kind: "consumable", category: "Cleaning", unit: "ml", estimate: 500, location: "Shelf A", lowAt: 250 },
  { name: "Hardwax oil, clear", kind: "consumable", category: "Finishing", brand: "Osmo", level: "low", location: "Shelf A" },
  { name: "Sandpaper, 120 to 320 grit", kind: "consumable", category: "Finishing", level: "plenty", location: "Shelf A" },
  { name: "Double-sided tape, 50 mm", kind: "consumable", category: "Workholding", level: "plenty", location: "Drawer 8" }
];

const amsWith = (last: string): { slot: string; item: string }[] => ["PETG warm white", "PETG terracotta", "PLA matte charcoal", last].map((item, at) => ({ slot: `AMS ${at + 1}`, item }));

export function furnish(story: Story): void {
  const { you, chatgpt } = story;

  story.on(62, "10:02", () => you("save_settings", { name: "Birch Lane workshop", about: ABOUT, currency: "EUR" }));
  story.on(62, "10:09", () => you("save_stock", {
    items: [
      { name: "Bambu Lab P1S", category: "Machines", brand: "Bambu Lab", model: "P1S with AMS", location: "Bench, left", specs: { nozzle_mm: 0.4, max_nozzle_c: 300, max_bed_c: 100 }, machine: { type: "3d_printer", volume: { x: 256, y: 256, z: 256 } } },
      { name: "Shapeoko 5 Pro", category: "Machines", brand: "Carbide 3D", model: "Shapeoko 5 Pro, 4 x 2", location: "Back wall", specs: { max_rpm: 24000, collet: "ER-11" }, machine: { type: "cnc", volume: { x: 1219, y: 610, z: 150 } } },
      { name: "Hakko FX-888D", category: "Machines", brand: "Hakko", model: "FX-888D", location: "Bench, right", specs: { max_tip_c: 480, power_w: 70 }, machine: { type: "electronics", loaded: [{ slot: "Tip", label: "T18-D16 chisel, 1.6 mm" }] } },
      { name: "Prusa MINI+", category: "Machines", brand: "Prusa Research", model: "MINI+", location: "Shelf A", specs: { nozzle_mm: 0.4, max_nozzle_c: 280, max_bed_c: 100 }, machine: { type: "3d_printer", volume: { x: 180, y: 180, z: 180 } } }
    ]
  }));
  story.on(62, "10:41", () => chatgpt("save_stock", { items: [...SHELVES] }));
  story.on(62, "11:15", () => you("save_stock", {
    items: [
      { item: "Bambu Lab P1S", machine: { loaded: amsWith("PLA marigold") } },
      { item: "Shapeoko 5 Pro", machine: { loaded: [{ slot: "Collet", item: "3.175 mm flat end mill" }] } },
      { item: "Prusa MINI+", machine: { loaded: [{ slot: "Spool holder", item: "PLA light grey" }] } }
    ]
  }));

  // A wet afternoon with a set of scales and a tray for the small parts.
  story.on(33, "15:20", () => you("save_stock", {
    items: [
      { item: "PETG warm white", count: 968 }, { item: "PETG terracotta", count: 380 }, { item: "PETG ocean blue", count: 884 }, { item: "PETG black", count: 731 },
      { item: "M3 x 8 socket head screws", count: 84 }, { item: "M3 x 10 socket head screws", count: 46 }, { item: "M3 heat-set inserts, 5.7 mm", count: 22 }, { item: "XIAO ESP32-C3 board", count: 3 },
      { item: "IRLZ44N transistor", count: 5 }, { item: "12 V diaphragm pump (R385)", count: 1 }, { item: "SHT41 temperature and humidity sensor", count: 2 }, { item: "3.175 mm flat end mill", count: 2 }, { item: "608 bearings", count: 10 }
    ]
  }));
  story.on(32, "20:12", () => you("save_run", {
    machine: "Bambu Lab P1S", title: "Temperature tower, PETG warm white", outcome: "good", startedAt: story.time(32, "19:20"), endedAt: story.time(32, "20:05"), estimateMinutes: 45,
    settings: { nozzle_c: "230 to 260", step_c: 5, bed_c: 75, layer_height_mm: 0.2 }, materials: [{ item: "PETG warm white", amount: 16 }],
    note: "250 °C looks best and holds best. Below 240 the layers snap apart by hand."
  }));

  story.on(14, "18:31", () => you("save_run", {
    machine: "Prusa MINI+", title: "Label clips for the drawers, 24 pieces", outcome: "usable", copies: 24, startedAt: story.time(14, "15:40"), endedAt: story.time(14, "18:20"), estimateMinutes: 105,
    settings: { nozzle_c: 215, bed_c: 60, layer_height_mm: 0.2, perimeters: 3, infill_percent: 15 }, materials: [{ item: "PLA light grey", amount: 38 }], problems: ["false filament alarm"],
    note: "The clips are fine, but the printer stopped three times and said the filament had run out. It had not."
  }));
  story.on(14, "18:36", () => you("save_stock", { items: [{ item: "Prusa MINI+", machine: { problem: "The filament sensor goes off by itself and pauses the print. Clean the sensor and check its cable." } }] }));

  story.on(11, "17:20", () => you("save_stock", {
    items: [
      { item: "Isopropyl alcohol", estimate: 180 },
      { item: "0.4 mm hardened nozzle for the P1S", want: 1, notes: "The one in the printer has done about 900 hours." },
      { item: "Bambu Lab P1S", machine: { loaded: amsWith("PETG ocean blue") } }
    ]
  }));

  // Assistants get things wrong too. It takes one tap to put right.
  story.on(4, "09:12", () => chatgpt("save_stock", { items: [{ item: "Solder, SAC305, 0.8 mm", level: "out", reason: "Read from a photo of the drawer" }] }));
  story.on(4, "09:20", async () => {
    const { activity } = await you("list_activity", { limit: 1 });
    await you("undo", { activity: activity[0]!.id });
  });
}
