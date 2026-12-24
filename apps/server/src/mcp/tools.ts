/** The tools an assistant sees, generated from the contract so the two can never disagree. */
import { OPS, TOOL_NAMES } from "@benchledger/core/contract";
import type { OpDefinition, OpName } from "@benchledger/core";
import { z } from "zod";

/** The operations offered as tools. A test keeps this equal to TOOL_NAMES. */
export type ToolName =
  | "workshop_overview" | "search" | "fetch" | "get_project" | "find_stock" | "recall" | "read_file" | "get_shopping"
  | "save_project" | "save_version" | "save_run" | "save_stock" | "save_order" | "add_notes" | "ask_maker" | "add_file"
  | "undo" | "remove";

/** The part of JSON Schema these tools use. A type, not an interface, so the SDK accepts it as plain JSON. */
export type JsonSchema = {
  type?: string | string[];
  description?: string;
  enum?: (string | number | null)[];
  const?: string | number | boolean;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  additionalProperties?: boolean | JsonSchema;
  minimum?: number;
  maximum?: number;
  pattern?: string;
};

export type Tool = {
  name: ToolName;
  title: string;
  description: string;
  inputSchema: JsonSchema & { type: "object" };
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: false };
};

export const isToolName = (name: string): name is ToolName => (TOOL_NAMES as readonly string[]).includes(name);

export const definitionOf = (name: OpName): OpDefinition => OPS[name] as OpDefinition;

/** A pattern is long and hard to read. An example says the same. */
const EXAMPLES: readonly (readonly [patternStart: string, example: string])[] = [
  [String.raw`^\d{4}-\d{2}-\d{2}`, "2026-12-24"],
  ["^[A-Z]{3}$", "EUR"],
  ["^#", "#1d6b50"]
];
/** Fields that mean the same everywhere and are not described in the contract. */
const EVERYWHERE: Readonly<Record<string, string>> = { ifRev: "The rev you last read. Refuses to overwrite a newer change" };
/** Limits nobody would hit by accident only cost reading time. The server still checks them all. */
const WORTH_SAYING = 1000;

/** Says the same thing in fewer characters: an assistant pays for every one of them in every chat. */
export function compact(schema: JsonSchema): JsonSchema {
  const branches = schema.anyOf?.map(compact);
  if (branches) {
    const plain = branches.filter((branch) => branch.type !== "null");
    const nullable = plain.length < branches.length;
    const [only] = plain;
    if (only && plain.length === 1) return { ...withNull(only, nullable), ...describe(schema.description ?? only.description) };
    if (plain.every((branch) => typeof branch.type === "string" && Object.keys(branch).length === 1)) {
      return { type: [...plain.map((branch) => branch.type as string), ...(nullable ? ["null"] : [])], ...describe(schema.description) };
    }
    return { anyOf: branches, ...describe(schema.description) };
  }

  const { pattern } = schema;
  const example = pattern === undefined ? undefined : EXAMPLES.find(([start]) => pattern.startsWith(start))?.[1];
  const small: JsonSchema = {};
  if (schema.type !== undefined) small.type = schema.type;
  if (schema.enum) small.enum = schema.enum;
  if (schema.const !== undefined) small.const = schema.const;
  if (schema.minimum !== undefined && schema.minimum > 1) small.minimum = schema.minimum;
  if (schema.maximum !== undefined && schema.maximum <= WORTH_SAYING) small.maximum = schema.maximum;
  Object.assign(small, describe(schema.description ?? example));
  if (schema.properties) small.properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, { ...describe(EVERYWHERE[key]), ...compact(value) }]));
  if (schema.items) small.items = compact(schema.items);
  if (typeof schema.additionalProperties === "object" && Object.keys(schema.additionalProperties).length > 0) {
    small.additionalProperties = compact(schema.additionalProperties);
  }
  if (schema.required?.length) small.required = schema.required;
  return small;
}

const describe = (description: string | undefined): { description?: string } => (description ? { description } : {});

function withNull(schema: JsonSchema, nullable: boolean): JsonSchema {
  if (!nullable || schema.type === undefined) return schema;
  return {
    ...schema,
    type: [...(Array.isArray(schema.type) ? schema.type : [schema.type]), "null"],
    ...(schema.enum ? { enum: [...schema.enum, null] } : {})
  };
}

function withoutType({ type: _type, ...rest }: JsonSchema): Omit<JsonSchema, "type"> {
  return rest;
}

function buildTool(name: ToolName): Tool {
  const { title, description, effect, input, idempotent } = definitionOf(name);
  return {
    name,
    title,
    description,
    inputSchema: { type: "object", properties: {}, ...withoutType(compact(z.toJSONSchema(input, { io: "input" }) as JsonSchema)) },
    annotations: {
      readOnlyHint: effect === "read",
      destructiveHint: effect === "remove",
      idempotentHint: effect === "read" || idempotent === true,
      openWorldHint: false
    }
  };
}

export const TOOLS: readonly Tool[] = (TOOL_NAMES as ToolName[]).map(buildTool);

/** A read-only connection is never shown a tool it may not use. */
export function toolsFor(scope: "read" | "write"): Tool[] {
  return TOOLS.filter((tool) => scope === "write" || tool.annotations.readOnlyHint);
}
