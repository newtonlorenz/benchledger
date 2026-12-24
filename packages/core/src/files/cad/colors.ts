import { Color } from "three";

/** One part with no colour of its own. */
export const DEFAULT_COLOR = "#c9cdc4";

/** Several parts with no colours: muted, and easy to tell apart on dark green or on white. */
export const PART_COLORS = [
  "#c9cdc4", "#7f9bb8", "#d3b066", "#8fae8b", "#b98a78", "#a78fb0",
  "#6fa8a5", "#d9c7a3", "#8a949e", "#c79aa2", "#a3a567", "#9fb7c9"
] as const;

export const BOARD_COLORS = { board: "#1f6b4f", copper: "#c9973f", outline: "#e8e6da" } as const;

/** CAD files store light amounts (linear RGB). Screens expect sRGB. */
export function hexFromLinear(value: unknown): string | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const [red, green, blue] = value as unknown[];
  if (!isShare(red) || !isShare(green) || !isShare(blue)) return null;
  return `#${new Color(red, green, blue).getHexString()}`;
}

function isShare(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}
