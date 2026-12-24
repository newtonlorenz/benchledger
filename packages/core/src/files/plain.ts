/** Sizes and names from files, made fit to show a person. */

const MB = 1024 * 1024;

/** "256 MB", "1.5 GB", "3 KB". */
export function plainSize(bytes: number): string {
  if (bytes >= 1024 * MB) return `${rounded(bytes / (1024 * MB))} GB`;
  if (bytes >= MB) return `${rounded(bytes / MB)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const rounded = (value: number): number => (value < 10 ? Math.round(value * 10) / 10 : Math.round(value));

/** One line of text from inside a file: no control characters, bounded, or null when nothing is left. */
export function cleanText(value: string | null | undefined, max = 160): string | null {
  const text = (value ?? "").replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, " ").replace(/\s+/gu, " ").trim();
  return text ? text.slice(0, max).toWellFormed() : null;
}

/** Rounds to a number of decimals, so 0.20000000298 reads as 0.2. */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];
