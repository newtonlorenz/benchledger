/** The plant waterer: a wall-mounted box with a pump, a control board and a lid that seals. */
import { circle, cut, join, placed, rectangle, rounded } from "./flat.js";
import type { Point, Region } from "./flat.js";
import { Part, moved, pocket, prism, refined, sideways, softened, tapered, tipped, together } from "./solid.js";
import type { Shape } from "./solid.js";
import { tube } from "./pieces.js";
import type { Piece } from "./pieces.js";

const BOX = { width: 140, depth: 96, height: 50, corner: 12, wall: 2.4, floor: 2.8 } as const;
const { width: W, depth: D, height: H, corner: R, wall: WALL, floor: FLOOR } = BOX;
const LUGS: readonly Point[] = [[67.1, 45.1], [-67.1, 45.1], [-67.1, -45.1], [67.1, -45.1], [0, 49.2], [0, -49.2]];
const HOSES = [-52, -28] as const;
const HOSE_Z = 24;
/** The board stands high, so water from a loose hose collects below it. */
const BOARD = { x: 36, y: 22, width: 52, depth: 36, z: 20 } as const;
const USB_Z = BOARD.z + 1.6 + 5.2;
const GLAND = { x: 26, z: 26 } as const;
const PUMP = { x: -40, y: -18, z: 24 } as const;

const body = (inset: number, screws: readonly Point[] = LUGS): Region =>
  join(rounded(0, 0, W - inset * 2, D - inset * 2, R - inset), ...screws.map(([x, y]) => circle(x, y, 5.4 - inset, 28)));
const inner = (inset: number): Region => rounded(0, 0, W - inset * 2, D - inset * 2, R - inset);
const ring = (from: number, to: number): Region => cut(inner(from), inner(to));

/** Version 1 has a plain rim and four screws. Version 3 has a gasket groove, six screws, wider hose ports and a lower pump. */
export function enclosure(version: 1 | 3, stopAt?: number): Shape {
  const screws = version === 1 ? LUGS.slice(0, 4) : LUGS;
  const port = version === 1 ? 8 : 8.6;
  const pumpZ = version === 1 ? PUMP.z + 3 : PUMP.z;
  const hoseZ = version === 1 ? HOSE_Z + 3 : HOSE_Z;
  const part = new Part().add(
    softened((inset) => body(inset, screws), 0, H, { bottom: 1.6 }),
    ...[-1, 1].map((side) => softened((inset) => rounded(side * 73, 0, 40 - inset * 2, 30 - inset * 2, 9 - inset), 0, 5, { top: 1.2 })),
    ...HOSES.map((x) => sideways("y", x, hoseZ, 15, 15, -D / 2 - 6, -D / 2 + 1)),
    sideways("y", GLAND.x, GLAND.z, 20, 20, -D / 2 - 1.6, -D / 2 + 1, 4)
  );
  part.cut(
    pocket(0, 0, W - WALL * 2, D - WALL * 2, R - WALL, FLOOR, H, 2),
    ...[-1, 1].flatMap((side) => [prism(circle(side * 84, -3, 4.2), 0, 5), prism(rounded(side * 84, 1.5, 4.4, 9, 2.2), 0, 5)])
  );
  if (version === 3) part.add(tapered((share) => ring(1, WALL + share * 3.6), 38, 43), prism(ring(1, 6), 43, H));
  // Saddles for the pump, a divider that keeps drips off the electronics, posts for the board and pegs for the cables.
  part.add(
    ...[-28, -8, 12, 34].map((y) => prism(rounded(PUMP.x, y, 38, 4, 1), FLOOR - 0.5, pumpZ - 6)),
    prism(rounded(-14, 0, 2, 84, 1), FLOOR - 0.5, 30),
    ...posts().flatMap(([x, y]) => [tapered((share) => circle(x, y, 5.2 - share * 1.2, 28), FLOOR - 0.5, FLOOR + 1.6), prism(circle(x, y, 4, 28), FLOOR + 1.6, BOARD.z)]),
    ...[8, 20, 32, 44].map((x) => softened((inset) => circle(x, -20, 2 - inset, 20), FLOOR - 0.5, 15, { top: 0.8 }))
  );
  part.cut(
    sideways("y", PUMP.x, pumpZ, 32.6, 32.6, 5, 40, 16.3, 10),
    sideways("y", PUMP.x, pumpZ, 45, 31, -36, 0, 2),
    sideways("x", 12, 30, 16, 14, -20, -10, 3),
    ...posts().map(([x, y]) => prism(circle(x, y, 2, 24), BOARD.z - 9, BOARD.z)),
    ...HOSES.map((x) => sideways("y", x, hoseZ, port, port, -D / 2 - 8, -D / 2 + 4)),
    sideways("y", GLAND.x, GLAND.z, 12.6, 12.6, -D / 2 - 8, -D / 2 + 4),
    sideways("x", BOARD.y, USB_Z, 15, 9, W / 2 - 1.2, W / 2 + 1, 3),
    sideways("x", BOARD.y, USB_Z, 9.6, 3.8, W / 2 - 4, W / 2 + 1),
    ...screws.flatMap(([x, y]) => [prism(circle(x, y, 2, 24), H - 9, H - 0.7), tapered((share) => circle(x, y, 2 + share * 0.6, 24), H - 0.7, H)])
  );
  if (version === 3) part.cut(prism(ring(1.9, 4.1), H - 1.6, H));
  return part.build(stopAt);
}

/** The first print of version 1: stopped early, with one corner pulled off the bed. */
export function liftedPrint(): Shape {
  const shape = refined(enclosure(1, 17), 14);
  const positions = shape.positions.slice();
  for (let at = 0; at < positions.length; at += 3) {
    const toCorner = Math.max(0, positions[at]! / (W / 2) - positions[at + 1]! / (D / 2));
    positions[at + 2]! += 3.4 * toCorner ** 2;
  }
  return { positions, indices: shape.indices };
}

const posts = (): Point[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [BOARD.x + x! * (BOARD.width / 2 - 4), BOARD.y + y! * (BOARD.depth / 2 - 4)]);

/** A water drop, point up. */
function drop(size: number): Region {
  const points = Array.from({ length: 48 }, (_, step): Point => {
    const angle = (step / 48) * Math.PI * 2;
    return [size * 0.62 * Math.sin(angle) * Math.sin(angle / 2) ** 1.5, size * 0.95 * Math.cos(angle)];
  });
  return join([[points]]);
}

const LID = 4.4;

/** Below the plate: a short skirt, then a longer one, then a tongue that presses on the gasket cord. */
export function lid(version: 1 | 2 | 3): Shape {
  const screws = version === 3 ? LUGS : LUGS.slice(0, 4);
  const part = new Part();
  part.add(version === 3 ? prism(ring(2.2, 3.8), 1.4, 2.4) : prism(ring(WALL + 0.3, WALL + 2.1), version === 1 ? 0 : -1.6, 2.4));
  part.add(softened((inset) => body(inset, screws), 2.4, 2.4 + LID, { top: 2 }));
  const top = 2.4 + LID;
  part.cut(
    ...screws.flatMap(([x, y]) => [prism(circle(x, y, 1.7, 24), 2.4, top), prism(circle(x, y, 3.1, 28), top - 2.2, top)]),
    softened((inset) => rounded(0, 0, 108 + inset * 2, 66 + inset * 2, 8 + inset), top - 0.8, top, { bottom: 0.5 })
  );
  part.add(softened((inset) => placed(drop(17 - inset), -28, 0), top - 1.2, top + 0.6, { top: 0.5 }));
  // A frame for a strip of label tape, and a window for the status light.
  part.add(prism(cut(rounded(20, 6, 50, 18, 3), rounded(20, 6, 46, 14, 1)), top - 1.2, top));
  part.cut(prism(circle(42, -16, 2.6, 28), 2.4, top + 1));
  return part.build();
}

function pump(): Piece[] {
  const { x, y, z } = PUMP;
  const group = "Pump";
  const bolts = [[-17, -15], [17, -15], [17, 15], [-17, 15]] as const;
  const head = new Part()
    .add(softened((inset) => rounded(x, y, 44 - inset * 2, 40 - inset * 2, 4 - inset), z - 15, z + 15, { bottom: 1.2, top: 1.2 }))
    .add(...bolts.map(([dx, dy]) => prism(circle(x + dx, y + dy, 2.8, 24), z + 14, z + 16.4)))
    .cut(...bolts.map(([dx, dy]) => prism(circle(x + dx, y + dy, 1.3, 6), z + 15, z + 16.4)))
    .cut(softened((inset) => rounded(x, y, 24 + inset * 2, 20 + inset * 2, 3 + inset), z + 13.8, z + 15, { bottom: 0.6 }))
    .build();
  const barbs = HOSES.map((across) => tube("y", across, HOSE_Z, 7.2, 4, -44, y - 19));
  const motor = together(tube("y", x, z, 32, 0, y + 20.5, 38), tube("y", x, z, 13, 0, 38, 41));
  return [
    { name: "Pump head", group, color: "#34383b", shape: together(head, ...barbs) },
    { name: "Motor", group, color: "#b9bdbf", shape: motor }
  ];
}

export function board(): Piece[] {
  const group = "Control board";
  const { x, y, width, depth, z } = BOARD;
  const [left, front] = [x - width / 2, y - depth / 2];
  const top = z + 1.6;
  const block = (cx: number, cy: number, w: number, d: number, low: number, high: number, edge = 0.4): Shape =>
    new Part().add(softened((inset) => rounded(left + cx, front + cy, w - inset * 2, d - inset * 2, 0.8 - inset), top + low, top + high, { top: edge })).build();
  const pcb = new Part().add(prism(rounded(x, y, width, depth, 3), z, top)).cut(...posts().map(([px, py]) => prism(circle(px, py, 1.6, 24), z, top))).build();
  const socket = (cx: number, cy: number): Shape => new Part()
    .add(prism(rounded(left + cx, front + cy, 10, 6, 0.6), top, top + 7))
    .cut(prism(rounded(left + cx, front + cy - 0.4, 8, 4, 0.3), top + 1.4, top + 7))
    .add(...[-2.5, 2.5].map((dx) => prism(rectangle(left + cx + dx - 0.4, front + cy - 0.4, left + cx + dx + 0.4, front + cy + 0.4), top + 1, top + 5.6)))
    .build();
  const can = (cx: number, cy: number, radius: number, high: number): Shape => new Part().add(softened((inset) => circle(left + cx, front + cy, radius - inset, 32), top, top + high, { top: 0.8 })).build();
  return [
    { name: "Circuit board", group, color: "#1f6b4f", shape: pcb },
    { name: "ESP32-C3 module", group, color: "#23272b", shape: block(39, 18, 21, 17.8, 2.4, 3.6, 0.2) },
    { name: "Radio shield", group, color: "#c9ccd0", shape: block(37, 18, 11, 12, 3.6, 5.6) },
    { name: "USB-C socket", group, color: "#d9dbde", shape: block(48, 18, 7.4, 9, 3.6, 6.8, 1.2) },
    { name: "Pin headers", group, color: "#2b2e31", shape: together(block(39, 10.4, 18, 2.4, 0, 2.4, 0), block(39, 25.6, 18, 2.4, 0, 2.4, 0)) },
    { name: "Pump and sensor sockets", group, color: "#efe9d9", shape: together(...[14, 26, 38].map((cx) => socket(cx, 4.6))) },
    { name: "Pump transistor", group, color: "#2b2e31", shape: block(15, 30.6, 10.2, 4.6, 2, 11) },
    { name: "Transistor tab", group, color: "#c2c5c8", shape: block(15, 32.7, 10.2, 1.4, 2, 17, 0) },
    { name: "Capacitor", group, color: "#2f4d7a", shape: can(22.5, 24, 4, 12) },
    { name: "Voltage converter", group, color: "#2d5f8b", shape: block(11.5, 17.5, 11, 17, 1.4, 2.6, 0) },
    { name: "Converter coil", group, color: "#4a4d50", shape: together(block(11.5, 14.5, 7, 7, 2.6, 6.2, 0.8), block(11.5, 22.5, 4, 4, 2.6, 4.2, 0.3)) }
  ];
}

function gland(): Shape {
  const { x, z } = GLAND;
  const front = -D / 2 - 1.6;
  const hexagon = (from: number, to: number): Shape => new Part().add({
    levels: [z - 7.5, z, z + 7.5],
    at: (height) => {
      const half = 8.66 - Math.abs(height - z) * 0.577;
      return rectangle(x - half, from, x + half, to);
    }
  }).build();
  return together(hexagon(front - 5, front), tube("y", x, z, 12.5, 0, front, -D / 2 + 7), tube("y", x, z, 14, 0, front - 12, front - 5), tube("y", x, z, 10.5, 6, front - 15, front - 12), hexagon(-D / 2 + 2.6, -D / 2 + 6.6));
}

const COLORS = { base: "#e9e3d5", lid: "#b9583a", hose: "#9cc7d6", brass: "#c79a43" } as const;

/** Everything in place, with the lid standing behind the box so that each part can be seen and picked. */
export function assembly(box: Shape, cover: Shape): Piece[] {
  const inserts = LUGS.map(([x, y]) => new Part().add(prism(circle(x, y, 2.3, 20), H - 5.7, H - 0.1)).cut(prism(circle(x, y, 1.4, 16), H - 5.7, H - 0.1)).build());
  return [
    { name: "Enclosure", group: "Printed parts", color: COLORS.base, shape: box },
    { name: "Lid", group: "Printed parts", color: COLORS.lid, shape: moved(tipped(cover, 78), 0, 96, 52) },
    ...pump(),
    ...board(),
    { name: "Hoses", group: "Plumbing", color: COLORS.hose, shape: together(...HOSES.map((x) => tube("y", x, HOSE_Z, 8.1, 6, -84, -39))) },
    { name: "Cable gland", group: "Fasteners", color: "#2b2e31", shape: gland() },
    { name: "M3 heat-set inserts", group: "Fasteners", color: COLORS.brass, shape: together(...inserts) }
  ];
}
