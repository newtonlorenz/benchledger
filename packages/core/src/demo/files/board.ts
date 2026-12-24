/** The control board as a KiCad file. It matches the board in the 3D assembly, part for part. */

const [WIDTH, DEPTH] = [52, 36];
/** Boards sit in the middle of the drawing sheet, with Y pointing down. */
const [LEFT, FRONT] = [100, 80 + DEPTH];

type Spot = readonly [x: number, y: number];
interface Pad {
  at: Spot;
  net: string;
  size?: number;
  drill?: number;
}
interface Footprint {
  reference: string;
  value: string;
  library: string;
  at: Spot;
  /** Half width and half depth of the drawn body. */
  body: Spot | number;
  pads: Pad[];
}

const row = (nets: readonly string[], pitch: number, y = 0, rest: Partial<Pad> = {}): Pad[] => nets.map((net, at) => ({ at: [(at - (nets.length - 1) / 2) * pitch, y], net, ...rest }));

const FOOTPRINTS: readonly Footprint[] = [
  {
    reference: "U1", value: "XIAO ESP32-C3", library: "Workshop:XIAO_ESP32C3", at: [39, 18], body: [10.5, 8.9],
    pads: [...row(["SOIL", "D1", "PUMP", "FLOAT", "SDA", "SCL", "TX"], 2.54, -7.62, { size: 1.8, drill: 0.9 }), ...row(["+5V", "GND", "+3V3", "LED", "D9", "D8", "RX"], 2.54, 7.62, { size: 1.8, drill: 0.9 })]
  },
  { reference: "U2", value: "MP1584 12 V to 5 V", library: "Workshop:MP1584_Module", at: [11.5, 17.5], body: [5.5, 8.5], pads: [{ at: [-4, -7], net: "+12V" }, { at: [4, -7], net: "GND" }, { at: [-4, 7], net: "+5V" }, { at: [4, 7], net: "GND" }] },
  { reference: "Q1", value: "IRLZ44N", library: "Package_TO_SOT_THT:TO-220-3_Vertical", at: [15, 30.6], body: [5.1, 2.3], pads: row(["GATE", "PUMP-", "GND"], 2.54, 0, { size: 1.9, drill: 1.1 }) },
  { reference: "D1", value: "1N5819", library: "Diode_THT:D_DO-41_P10.16mm", at: [28.5, 31.6], body: [2.6, 1.3], pads: [{ at: [-5.08, 0], net: "PUMP-" }, { at: [5.08, 0], net: "+12V" }] },
  { reference: "C1", value: "470uF 25V", library: "Capacitor_THT:CP_Radial_D8.0mm_P3.50mm", at: [22.5, 24], body: 4, pads: row(["+12V", "GND"], 3.5) },
  { reference: "R1", value: "100", library: "Resistor_THT:R_Axial_P7.62mm", at: [22.7, 16.6], body: [2.4, 0.9], pads: [{ at: [-3.81, 0], net: "GATE" }, { at: [3.81, 0], net: "PUMP" }] },
  { reference: "R2", value: "10k", library: "Resistor_THT:R_Axial_P7.62mm", at: [22.7, 13], body: [2.4, 0.9], pads: [{ at: [-3.81, 0], net: "GATE" }, { at: [3.81, 0], net: "GND" }] },
  { reference: "J1", value: "12 V in", library: "Connector_JST:JST_XH_B2B-XH-A", at: [14, 4.6], body: [5, 3], pads: row(["+12V", "GND"], 5) },
  { reference: "J2", value: "Pump", library: "Connector_JST:JST_XH_B2B-XH-A", at: [26, 4.6], body: [5, 3], pads: row(["+12V", "PUMP-"], 5) },
  { reference: "J3", value: "Soil sensor", library: "Connector_JST:JST_XH_B3B-XH-A", at: [38, 4.6], body: [5, 3], pads: row(["SOIL", "GND", "+3V3"], 2.5, 0, { size: 1.7 }) },
  { reference: "D2", value: "Status", library: "LED_THT:LED_D3.0mm", at: [40, 31.6], body: 1.6, pads: row(["LED", "GND"], 2.54, 0, { size: 1.7 }) }
];

const HOLES: readonly Spot[] = [[4, 4], [48, 4], [48, 32], [4, 32]];

/** Tracks as corner points. The power path is wide, and signals are wide enough for a 30 degree bit. */
const TRACKS: readonly (readonly [net: string, side: "F" | "B", width: number, ...points: Spot[]])[] = [
  ["+12V", "F", 1.6, [11.5, 4.6], [7.5, 8.6], [7.5, 10.5]],
  ["+12V", "F", 1.6, [11.5, 4.6], [14.5, 7.6], [20.5, 7.6], [23.5, 4.6]],
  ["+12V", "F", 1.6, [20.5, 7.6], [22.7, 9.8], [22.7, 20], [20.75, 21.95], [20.75, 24]],
  ["+12V", "B", 1.2, [20.75, 24], [20.75, 25.6], [22.75, 27.6], [29.58, 27.6], [33.58, 31.6]],
  ["PUMP-", "F", 1.4, [28.5, 4.6], [29, 5.1], [29, 27], [24.4, 31.6], [23.42, 31.6]],
  ["PUMP-", "F", 1.4, [23.42, 31.6], [21.42, 33.6], [15.8, 33.6], [15, 32.8], [15, 30.6]],
  ["GATE", "F", 0.6, [12.46, 30.6], [12.46, 28.6], [13.66, 27.4], [17.2, 27.4], [18.7, 25.9], [18.7, 16.8], [18.89, 16.6], [18.89, 13]],
  ["PUMP", "B", 0.6, [26.51, 16.6], [30.24, 16.6], [36.46, 10.38]],
  ["SOIL", "F", 0.6, [35.5, 4.6], [31.38, 8.72], [31.38, 10.38]],
  ["+3V3", "F", 0.6, [40.5, 4.6], [42.6, 6.7], [47.2, 6.7], [49.4, 8.9], [49.4, 20.6], [48.2, 21.8], [36.46, 21.8], [36.46, 25.62]],
  ["LED", "F", 0.6, [39, 25.62], [38.73, 26], [38.73, 31.6]],
  ["+5V", "F", 1, [7.5, 24.5], [11.8, 20.2], [17.3, 20.2]],
  ["+5V", "B", 1, [17.3, 20.2], [29.48, 20.2], [31.38, 22.1], [31.38, 25.62]],
  ["GND", "B", 1.6, [16.5, 4.6], [16.5, 9.5], [15.5, 10.5], [15.5, 27], [17.54, 29.04], [17.54, 30.6]],
  ["GND", "B", 1.2, [16.5, 4.6], [19.7, 7.8], [35.6, 7.8], [38, 5.4], [38, 4.6]],
  ["GND", "B", 0.9, [15.5, 21.85], [22.8, 21.85], [24.25, 23.3], [24.25, 24]],
  ["GND", "B", 0.8, [26.51, 13], [26.51, 7.8]],
  ["GND", "B", 1, [38, 4.6], [40.6, 7.2], [46.5, 7.2], [50, 10.7], [50, 27], [45.6, 31.4], [41.27, 31.6]],
  ["GND", "B", 0.8, [33.92, 25.62], [33.92, 27.2], [34.9, 28.2], [37.87, 28.2], [41.27, 31.6]]
];
const VIAS: readonly (readonly [net: string, at: Spot])[] = [["+5V", [17.3, 20.2]]];

const round = (value: number): number => Math.round(value * 1000) / 1000;
const sheet = ([x, y]: Spot): string => `${round(LEFT + x)} ${round(FRONT - y)}`;

export function controlBoard(): string {
  const nets = ["", ...new Set(FOOTPRINTS.flatMap(({ pads }) => pads.map((pad) => pad.net)))];
  const footprints = FOOTPRINTS.map(({ reference, value, library, at, body, pads }) => {
    const outline = typeof body === "number"
      ? `(fp_circle (center 0 0) (end ${body} 0) (stroke (width 0.2) (type solid)) (fill none) (layer "F.Fab"))`
      : `(fp_rect (start ${-body[0]} ${-body[1]}) (end ${body[0]} ${body[1]}) (stroke (width 0.2) (type solid)) (fill none) (layer "F.Fab"))`;
    return [
      `  (footprint "${library}" (layer "F.Cu") (at ${sheet(at)})`,
      `    (property "Reference" "${reference}" (at 0 -3) (layer "F.SilkS"))`,
      `    (property "Value" "${value}" (at 0 3) (layer "F.Fab"))`,
      `    ${outline}`,
      ...pads.map(({ at: [x, y], net, size = 2.2, drill = 1 }, index) => `    (pad "${index + 1}" thru_hole ${index === 0 ? "rect" : "circle"} (at ${round(x)} ${round(-y)}) (size ${size} ${size}) (drill ${drill}) (layers "*.Cu" "*.Mask") (net ${nets.indexOf(net)} "${net}"))`),
      "  )"
    ].join("\n");
  });
  const holes = HOLES.map((at, index) => `  (footprint "MountingHole:MountingHole_3.2mm_M3" (layer "F.Cu") (at ${sheet(at)})\n    (property "Reference" "H${index + 1}" (at 0 -3) (layer "F.SilkS"))\n    (property "Value" "M3" (at 0 3) (layer "F.Fab"))\n    (fp_circle (center 0 0) (end 3 0) (stroke (width 0.15) (type solid)) (fill none) (layer "F.CrtYd"))\n    (pad "" np_thru_hole circle (at 0 0) (size 3.2 3.2) (drill 3.2) (layers "*.Cu" "*.Mask"))\n  )`);
  const tracks = TRACKS.flatMap(([net, side, width, ...points]) => points.slice(1).map((point, index) => `  (segment (start ${sheet(points[index]!)}) (end ${sheet(point)}) (width ${width}) (layer "${side}.Cu") (net ${nets.indexOf(net)}))`));
  const corner = 3;
  const [w, d] = [WIDTH, DEPTH];
  const turn = corner * (1 - Math.SQRT1_2);
  const line = (from: Spot, to: Spot): string => `  (gr_line (start ${sheet(from)}) (end ${sheet(to)}) (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))`;
  const arc = (from: Spot, middle: Spot, to: Spot): string => `  (gr_arc (start ${sheet(from)}) (mid ${sheet(middle)}) (end ${sheet(to)}) (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))`;
  return [
    `(kicad_pcb (version 20240108) (generator "pcbnew")`,
    `  (general (thickness 1.6))`,
    `  (paper "A4")`,
    `  (title_block (title "Plant waterer control board") (rev "2") (comment 1 "Made up for the BenchLedger demo"))`,
    `  (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (36 "B.SilkS" user) (37 "F.SilkS" user) (38 "B.Mask" user) (39 "F.Mask" user) (44 "Edge.Cuts" user) (47 "F.CrtYd" user) (49 "F.Fab" user))`,
    ...nets.map((net, index) => `  (net ${index} "${net}")`),
    ...footprints, ...holes,
    line([corner, 0], [w - corner, 0]), arc([w - corner, 0], [w - turn, turn], [w, corner]),
    line([w, corner], [w, d - corner]), arc([w, d - corner], [w - turn, d - turn], [w - corner, d]),
    line([w - corner, d], [corner, d]), arc([corner, d], [turn, d - turn], [0, d - corner]),
    line([0, d - corner], [0, corner]), arc([0, corner], [turn, turn], [corner, 0]),
    ...tracks,
    ...VIAS.map(([net, at]) => `  (via (at ${sheet(at)}) (size 1.4) (drill 0.7) (layers "F.Cu" "B.Cu") (net ${nets.indexOf(net)}))`),
    ")", ""
  ].join("\n");
}
