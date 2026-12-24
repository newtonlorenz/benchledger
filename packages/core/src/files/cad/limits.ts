/** Hard ceilings for geometry, and the one way a reader says no. */
import { BenchError } from "../../contract/errors.js";

const MB = 1024 * 1024;

export const MAX_MODEL_BYTES = 100 * MB;
export const MAX_BOARD_BYTES = 20 * MB;
export const MAX_TRIANGLES = 2_000_000;
/** Enough for every triangle to have three corners of its own. A file with more holds corners nobody uses. */
const MAX_CORNERS = MAX_TRIANGLES * 3;
export const MAX_PARTS = 1_000;
/** Ten kilometres in millimetres. Anything beyond this is a damaged file, not a part. */
export const MAX_COORDINATE_MM = 1e7;

/** Stops reading. The message is shown to people as it stands, so it says what to do next. */
export function refuse(message: string): never {
  throw new BenchError("unsupported", message);
}

export function refuseSize(message: string): never {
  throw new BenchError("too_large", message);
}

export function refuseTriangles(): never {
  refuseSize("This file has more than 2 million triangles. Export it with a coarser mesh.");
}

export function refuseParts(): never {
  refuseSize("This file has more than 1,000 separate parts. Export the parts you need, or join the small ones.");
}

/**
 * Counts what a reader is about to copy, because a small file can ask for the
 * same shape over and over. At its limits that is about 100 MB of geometry.
 */
export class Allowance {
  #corners = 0;
  #triangles = 0;

  /** Call this before the copy is made. */
  take(corners: number, triangles: number): void {
    this.#corners += corners;
    this.#triangles += triangles;
    if (this.#triangles > MAX_TRIANGLES) refuseTriangles();
    if (this.#corners > MAX_CORNERS) refuseSize("This file has more than 6 million corners. Export it with a coarser mesh.");
  }
}
