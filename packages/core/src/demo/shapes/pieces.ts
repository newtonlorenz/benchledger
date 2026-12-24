/** Named, coloured shapes: what an assembly is made of. */
import { Part, sideways } from "./solid.js";
import type { Shape } from "./solid.js";

export interface Piece {
  name: string;
  /** Heading it is listed under, or empty. */
  group: string;
  color: string;
  shape: Shape;
}

/** A round bar or tube running along x or y. */
export function tube(axis: "x" | "y", across: number, z: number, outside: number, inside: number, from: number, to: number): Shape {
  const part = new Part().add(sideways(axis, across, z, outside, outside, from, to, outside / 2, 9));
  return (inside ? part.cut(sideways(axis, across, z, inside, inside, from - 1, to + 1, inside / 2, 7)) : part).build();
}

/** Draws a shape when it is first asked for and keeps it, since several files are made from the same one. */
export function once<T>(draw: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= draw());
}
