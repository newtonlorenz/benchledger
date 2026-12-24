/** Careful reading of old rows and JSON: a missing or odd value becomes null instead of an error. */

export type Fields = Readonly<Record<string, unknown>>;

export function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function text(from: Fields, key: string): string | null {
  const value = from[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function number(from: Fields, key: string): number | null {
  const value = from[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function flag(from: Fields, key: string): boolean {
  return from[key] === true || from[key] === 1;
}

export function group(from: Fields, key: string): Fields {
  const value = from[key];
  return isFields(value) ? value : {};
}

export function groups(from: Fields, key: string): Fields[] {
  const value = from[key];
  return Array.isArray(value) ? value.filter(isFields) : [];
}

/** One string or a list of them. */
export function texts(from: Fields, key: string): string[] {
  const value = from[key];
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map((entry) => entry.trim());
}

/** A JSON column. `onBroken` hears about text that is not JSON. */
export function parsed(from: Fields, key: string, onBroken?: () => void): unknown {
  const value = from[key];
  if (typeof value !== "string" || value === "") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    onBroken?.();
    return undefined;
  }
}

export function parsedFields(from: Fields, key: string, onBroken?: () => void): Fields {
  const value = parsed(from, key, onBroken);
  return isFields(value) ? value : {};
}

/** A full ISO time, or null when the text is not a date. */
export function moment(from: Fields, key: string): string | null {
  const value = text(from, key);
  const time = value === null ? Number.NaN : Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}
