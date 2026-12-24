/** A first idea for the air quality sensor case: a low puck that breathes through its top. */
import { circle, overlap, placed, rounded } from "./flat.js";
import { Part, pocket, prism, sideways, softened } from "./solid.js";
import type { Shape } from "./solid.js";

export function sensorCase(): Shape {
  const top = 26;
  const window = circle(0, 0, 30, 64);
  const slots = Array.from({ length: 9 }, (_, at) => overlap(placed(rounded(0, (at - 4) * 6.4, 70, 3, 1.5), 0, 0, 45), window));
  return new Part()
    .add(softened((inset) => rounded(0, 0, 84 - inset * 2, 84 - inset * 2, 24 - inset, 12), 0, top, { bottom: 1, top: 5 }))
    .cut(pocket(0, 0, 79, 79, 21.5, 0, top - 2.6), ...slots.map((slot) => prism(slot, top - 2.6, top)), sideways("y", 0, 8, 12, 6, -44, -37, 3), prism(circle(26, -26, 1.3, 24), top - 2.6, top))
    .build();
}
