/** The bike light mount: a clamp for the handlebar and a shoe that slides onto it. */
import { circle, join, placed, rectangle, rounded } from "./flat.js";
import type { Region } from "./flat.js";
import { Part, moved, prism, sideways, softened, tapered } from "./solid.js";
import type { Shape } from "./solid.js";

const CLAMP_HEIGHT = 24;
/** For a 31.8 mm bar: bare in version 1, and in version 2 with 1 mm of rubber on each side, squeezed by 0.4 mm. */
const BORE = { 1: 32, 2: 33.4 } as const;

const dovetail = (inset: number): Region => [[[[26, -8 + inset], [30, -8 + inset], [33, -12 + inset], [35.5 - inset, -12 + inset], [35.5 - inset, 12 - inset], [33, 12 - inset], [30, 8 - inset], [26, 8 - inset]]]];

/** Printed standing on its side, so the layers run round the bar and do not split. */
export function clamp(version: 1 | 2): Shape {
  const holes = version === 1 ? [12] : [6.5, 17.5];
  const bore = BORE[version] / 2;
  const outline = (inset: number): Region => join(
    circle(0, 0, 21.9 - inset, 80),
    ...[-1, 1].map((side) => rounded(side * 6.2, -26, 9.4 - inset * 2, 24 - inset * 2, 3.5 - inset)),
    rounded(18, 0, 19 - inset * 2, 34 - inset * 2, 5 - inset)
  );
  return new Part()
    .add(softened(outline, 0, CLAMP_HEIGHT, { bottom: 1, top: 1 }), softened(dovetail, 0, CLAMP_HEIGHT, { top: 1 }), prism(rounded(30, 0, 12, 28, 1), 0, 2.4))
    .cut(
      prism(circle(0, 0, bore, 80), 0, CLAMP_HEIGHT),
      // Grooves that keep the liner from turning.
      ...Array.from({ length: version === 1 ? 0 : 16 }, (_, at) => prism(placed(rounded(bore, 0, 1.6, 2.2, 0.7, 3), 0, 0, 22.5 * at + 11.25), 2, CLAMP_HEIGHT - 2)),
      prism(rectangle(-1.5, -45, 1.5, -10), 0, CLAMP_HEIGHT),
      ...[-1, 1].map((side) => prism(rounded(22.4, side * 11, 4.4, 6, 1.6), 0, CLAMP_HEIGHT)),
      ...holes.flatMap((z) => [sideways("x", -30, z, 3.4, 3.4, -12, 12), sideways("x", -30, z, 6.4, 6.4, 7.6, 12), sideways("x", -30, z, 6.2, 5.6, -12, -7.8, 1)]),
      sideways("x", 0, 15, 9, 5, 34.3, 36)
    )
    .build();
}

/** The shoe the light screws onto. */
export function shoe(): Shape {
  return new Part()
    .add(softened((inset) => rounded(0, 0, 38 - inset * 2, 34 - inset * 2, 5 - inset), 0, 10, { bottom: 0.6, top: 1.2 }))
    .cut(
      tapered((share) => rectangle(-12.3 + share * 4, -18, 12.3 - share * 4, 12), 5.6, 8.6),
      prism(rectangle(-12.3, -18, 12.3, 12), 4, 5.6),
      prism(rectangle(-8.3, -18, 8.3, 12), 8.6, 10),
      ...[-10, 5].flatMap((y) => [prism(circle(0, y, 1.7, 24), 0, 4), tapered((share) => circle(0, y, 1.7 + share * 1.5, 24), 2.4, 4)]),
      ...[-1, 1].map((side) => prism(rounded(side * 15.6, 0, 2, 16, 1), 8.8, 10))
    )
    .build();
}

/** Both parts as they lie on the print bed. */
export const plate = (clampShape: Shape, shoeShape: Shape): { name: string; shape: Shape }[] => [
  { name: "Clamp", shape: clampShape },
  { name: "Light shoe", shape: moved(shoeShape, 66, -14, 0) }
];
