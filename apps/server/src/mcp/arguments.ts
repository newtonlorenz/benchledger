/**
 * Forgives the ways assistants commonly get arguments slightly wrong, where the
 * meaning is certain. Anything else is left for the contract to refuse.
 */
import type { JsonSchema } from "./tools.js";

export interface ReadArguments {
  input: unknown;
  /** Fields the tool does not have, such as "items[0].qty". Saying so beats losing them quietly. */
  ignored: string[];
}

export function readArguments(schema: JsonSchema, value: unknown): ReadArguments {
  const ignored: string[] = [];
  return { input: tidy(schema, value ?? {}, "", ignored), ignored };
}

function tidy(schema: JsonSchema, value: unknown, path: string, ignored: string[]): unknown {
  const types = [schema.type ?? []].flat();
  const is = (type: string): boolean => types.includes(type);

  if (typeof value === "string" && !is("string")) return tidyText(schema, value, path, ignored, is);
  if (Array.isArray(value)) {
    return schema.items ? value.map((entry, index) => tidy(schema.items!, entry, `${path}[${index}]`, ignored)) : value;
  }
  if (isRecord(value)) {
    // One thing where a list was asked for.
    if (is("array") && schema.items && !is("object")) return [tidy(schema.items, value, `${path}[0]`, ignored)];
    return schema.properties ? tidyRecord(schema, schema.properties, value, path, ignored) : value;
  }
  return value;
}

/** Lists, objects and numbers sometimes arrive written out as text. */
function tidyText(schema: JsonSchema, value: string, path: string, ignored: string[], is: (type: string) => boolean): unknown {
  const written = value.trim();
  if ((is("array") && written.startsWith("[")) || ((is("array") || is("object")) && written.startsWith("{"))) {
    try {
      return tidy(schema, JSON.parse(written), path, ignored);
    } catch {
      return value;
    }
  }
  if ((is("number") || is("integer")) && /^-?\d+(\.\d+)?$/u.test(written)) return Number(written);
  if (is("boolean") && (written === "true" || written === "false")) return written === "true";
  return is("array") && schema.items?.type === "string" && written ? [value] : value;
}

function tidyRecord(schema: JsonSchema, properties: Record<string, JsonSchema>, value: Record<string, unknown>, path: string, ignored: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const place = path ? `${path}.${key}` : key;
    const property = Object.hasOwn(properties, key) ? properties[key] : undefined;
    if (!property) {
      ignored.push(place);
      continue;
    }
    // "Not set" for a switch that can only be turned on, or an optional field that cannot be cleared.
    if (property.const === true && entry === false) continue;
    if (entry === null && !allowsNull(property) && !schema.required?.includes(key)) continue;
    result[key] = tidy(property, entry, place, ignored);
  }
  return result;
}

const allowsNull = (schema: JsonSchema): boolean => [schema.type ?? "null"].flat().includes("null");

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
