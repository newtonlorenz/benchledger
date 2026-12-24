/** Where to move the parts of a model so a person can see how it goes together. For viewing only. */
type Vector = [number, number, number];

export interface PartBounds {
  id: string;
  min: Vector;
  max: Vector;
}

const AXES = [2, 0, 1] as const;
/** Space between separated parts, and the furthest any part travels, as shares of the model's size. */
const GAP = 0.12;
const FURTHEST = 2;

/**
 * Pulls parts apart along the direction in which they are stacked, in stacking
 * order: base, board, lid, screws. Parts that sit side by side move together.
 */
export function suggestExplosion(parts: readonly PartBounds[]): Record<string, Vector> {
  if (parts.length < 2) return Object.fromEntries(parts.map(({ id }): [string, Vector] => [id, [0, 0, 0]]));

  const size = AXES.map((axis) => highest(parts, axis) - lowest(parts, axis));
  const largest = Math.max(...size, 1e-6);
  const spread = (axis: number): number => {
    const centres = parts.map(({ min, max }) => (min[axis]! + max[axis]!) / 2);
    return (Math.max(...centres) - Math.min(...centres)) / Math.max(highest(parts, axis) - lowest(parts, axis), largest * 0.01);
  };
  const axis = AXES.reduce((best, next) => (spread(next) > spread(best) + 0.05 ? next : best));
  const [across, along] = AXES.filter((other) => other !== axis) as [number, number];

  const gap = largest * GAP;
  const order = parts.map((part, index) => ({ part, index })).sort((a, b) => a.part.min[axis]! - b.part.min[axis]! || a.index - b.index);
  const placed: { part: PartBounds; shift: number }[] = [];
  for (const { part } of order) {
    let shift = 0;
    for (const below of placed) {
      const overlaps = [across, along].every((other) => part.min[other]! < below.part.max[other]! && part.max[other]! > below.part.min[other]!);
      if (overlaps) shift = Math.max(shift, below.part.max[axis]! + below.shift + gap - part.min[axis]!);
    }
    placed.push({ part, shift });
  }

  const total = Math.max(...placed.map(({ shift }) => shift));
  const scale = total > largest * FURTHEST ? (largest * FURTHEST) / total : 1;
  // Move everything back by half, so the model opens around the point the viewer is looking at.
  const centre = total / 2;
  return Object.fromEntries(placed.map(({ part, shift }): [string, Vector] => {
    const move: Vector = [0, 0, 0];
    move[axis] = Math.round((shift - centre) * scale * 100) / 100;
    return [part.id, move];
  }));
}

function lowest(parts: readonly PartBounds[], axis: number): number {
  return Math.min(...parts.map(({ min }) => min[axis]!));
}

function highest(parts: readonly PartBounds[], axis: number): number {
  return Math.max(...parts.map(({ max }) => max[axis]!));
}
