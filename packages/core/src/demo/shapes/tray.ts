/** The walnut desk tray, as the router leaves it. */
import { circle, rounded } from "./flat.js";
import { Part, pocket, softened } from "./solid.js";
import type { Shape } from "./solid.js";

const TRAY = { width: 280, depth: 130, height: 20 } as const;

export function tray(): Shape {
  const { width, depth, height } = TRAY;
  return new Part()
    .add(softened((inset) => rounded(0, 0, width - inset * 2, depth - inset * 2, 16 - inset, 12), 0, height, { bottom: 1.5, top: 3 }))
    .cut(
      pocket(-82, 0, 92, 102, 10, 6, height, 4),
      pocket(9, -33, 66, 36, 8, 8, height, 4),
      softened((inset) => circle(92, -26, 29 - inset, 72), 8, height, { bottom: 11 }),
      ...[46, 27].map((y) => pocket(48, y, 156, 13, 6.4, height - 7.5, height, 6.2))
    )
    .build();
}
