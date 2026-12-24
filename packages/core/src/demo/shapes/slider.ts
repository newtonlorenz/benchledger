/** The camera slider: a carriage that rolls along an aluminium rail, pulled by a belt. */
import { circle, cut, join, rectangle, rounded } from "./flat.js";
import type { Region } from "./flat.js";
import { Part, lying, moved, prism, sideways, softened, tapered, together } from "./solid.js";
import type { Shape } from "./solid.js";
import type { Piece } from "./pieces.js";

const RAIL = { length: 300, z: 26 } as const;

/** Two 20 mm slots side by side, as on a 2040 extrusion. */
function profile(): Region {
  const slot = (x: number, y: number, along: "x" | "y"): Region[] => (along === "y"
    ? [rectangle(x - 3.1, Math.min(y, y * 0.8), x + 3.1, Math.max(y, y * 0.8)), rectangle(x - 5.5, Math.min(y * 0.8, y * 0.42), x + 5.5, Math.max(y * 0.8, y * 0.42))]
    : [rectangle(Math.min(x, x * 0.9), y - 3.1, Math.max(x, x * 0.9), y + 3.1), rectangle(Math.min(x * 0.9, x * 0.7), y - 5.5, Math.max(x * 0.9, x * 0.7), y + 5.5)]);
  return cut(rounded(0, 0, 40, 20, 1.5, 4), ...[-10, 10].flatMap((x) => [...slot(x, 10.01, "y"), ...slot(x, -10.01, "y"), circle(x, 0, 2.1, 20)]), ...slot(20.01, 0, "x"), ...slot(-20.01, 0, "x"));
}

export function carriage(): Shape {
  const holes = [[-30, -32], [30, -32], [30, 32], [-30, 32]] as const;
  return new Part()
    .add(softened((inset) => join(rounded(0, 0, 92 - inset * 2, 60 - inset * 2, 10 - inset), ...holes.map(([x, y]) => circle(x, y, 11 - inset, 44))), 0, 7, { bottom: 0.8, top: 1.6 }))
    .add(softened((inset) => circle(0, 0, 20 - inset, 64), 6, 11, { top: 1.2 }))
    .cut(
      ...holes.flatMap(([x, y]) => [prism(circle(x, y, 2.6, 28), 0, 7), prism(circle(x, y, 5, 32), 3.4, 7)]),
      prism(circle(0, 0, 3.3, 28), 0, 11),
      tapered((share) => circle(0, 0, 3.3 + share * 0.8, 28), 10.2, 11),
      ...[-1, 1].flatMap((side) => [prism(rounded(side * 30, 0, 14, 26, 5), 0, 7), prism(rounded(side * 14, 0, 3, 14, 1.5), 9.8, 11)])
    )
    .build();
}

function endBlock(motor: boolean): Shape {
  const part = new Part().add(
    softened((inset) => rounded(0, 0, 26 - inset * 2, 64 - inset * 2, 6 - inset), 0, RAIL.z + 14, { bottom: 0.6, top: 2 }),
    softened((inset) => rounded(0, 0, 44 - inset * 2, 88 - inset * 2, 10 - inset), 0, 6, { bottom: 0.6, top: 1.6 })
  );
  part.cut(sideways("x", 0, RAIL.z, 40.4, 20.4, motor ? -9 : -20, motor ? 20 : 9, 1.5), ...[-36, 36].flatMap((y) => [prism(circle(0, y, 2.2, 24), 0, 6), prism(circle(0, y, 4.2, 28), 3, 6)]));
  return part.build();
}

const wheel = (): Shape => new Part()
  .add(
    tapered((share) => circle(0, 0, 9.6 + share * 2.4, 48), 0, 2.6),
    prism(circle(0, 0, 12, 48), 2.6, 7.6),
    tapered((share) => circle(0, 0, 12 - share * 2.4, 48), 7.6, 10.2)
  )
  .cut(prism(circle(0, 0, 4, 32), 0, 10.2))
  .build();

export function assembly(): Piece[] {
  const { length, z } = RAIL;
  const deck = z + 20;
  const half = length / 2;
  const at = -46;
  const wheels = [[-30, -32], [30, -32], [30, 32], [-30, 32]] as const;
  const bolt = new Part().add(prism(circle(0, 0, 2.5, 20), -16, 3.4), softened((inset) => circle(0, 0, 4.4 - inset, 28), 3.4, 7.4, { top: 0.6 })).cut(prism(circle(0, 0, 2.3, 6), 5, 7.4)).build();
  const motor = new Part()
    .add(softened((inset) => rounded(0, 0, 42 - inset * 2, 42 - inset * 2, 5 - inset), -39, 0, { bottom: 1, top: 1 }), prism(circle(0, 0, 11, 40), 0, 2), prism(circle(0, 0, 2.5, 20), 0, 6))
    .build();
  const pulley = new Part().add(prism(circle(0, 0, 8, 32), 2, 3.4), prism(circle(0, 0, 5.6, 32), 3.4, 11), prism(circle(0, 0, 8, 32), 11, 12.4)).build();
  const belt = new Part().add(prism(cut(rounded(0, 0, length + 58, 13, 6.5), rounded(0, 0, length + 55.4, 10.4, 5.2)), 0, 6)).build();
  const bed = z + 16;
  return [
    { name: "Rail", group: "Frame", color: "#8d9499", shape: moved(lying(new Part().add(prism(profile(), 0, length)).build()), -half, 0, z) },
    { name: "Motor end", group: "Printed parts", color: "#3f4650", shape: moved(endBlock(true), -half - 2, 0, 0) },
    { name: "Idler end", group: "Printed parts", color: "#3f4650", shape: moved(endBlock(false), half + 2, 0, 0) },
    { name: "Carriage", group: "Printed parts", color: "#e0a32c", shape: moved(carriage(), at, 0, deck) },
    { name: "Wheels", group: "Carriage hardware", color: "#d8d5cc", shape: together(...wheels.map(([x, y]) => moved(wheel(), at + x, y, z - 5.1))) },
    { name: "M5 axle bolts", group: "Carriage hardware", color: "#a9adb0", shape: together(...wheels.map(([x, y]) => moved(bolt, at + x, y, deck))) },
    { name: "NEMA 17 motor", group: "Drive", color: "#2f3336", shape: moved(motor, -half - 28, 0, bed) },
    { name: "Pulleys", group: "Drive", color: "#c9ccd0", shape: together(moved(pulley, -half - 28, 0, bed), moved(pulley, half + 28, 0, bed)) },
    { name: "GT2 belt", group: "Drive", color: "#1f2224", shape: moved(belt, 0, 0, bed + 4) }
  ];
}
