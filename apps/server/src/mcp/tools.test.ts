import { describe, expect, it } from "vitest";
import { OPS, TOOL_NAMES } from "@benchledger/core/contract";
import { INSTRUCTIONS } from "./instructions.js";
import { compact, isToolName, TOOLS, toolsFor } from "./tools.js";
import type { JsonSchema } from "./tools.js";

function* schemasIn(schema: JsonSchema, path = ""): Generator<[string, JsonSchema]> {
  yield [path, schema];
  for (const [key, property] of Object.entries(schema.properties ?? {})) yield* schemasIn(property, `${path}.${key}`);
  if (schema.items) yield* schemasIn(schema.items, `${path}[]`);
}

describe("the tool list", () => {
  it("is exactly what the contract names", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual([...TOOL_NAMES]);
    expect(TOOLS).toHaveLength(18);
  });

  it("stays small enough for apps that load every tool up front", () => {
    expect(JSON.stringify({ tools: TOOLS }).length).toBeLessThan(40_000);
  });

  it("uses only the plain schemas every app accepts at the top", () => {
    for (const { name, inputSchema } of TOOLS) {
      expect(inputSchema.type, name).toBe("object");
      for (const keyword of ["anyOf", "oneOf", "allOf", "$ref", "$schema", "$defs"]) expect(inputSchema, name).not.toHaveProperty(keyword);
    }
  });

  it("does not spend room on regular expressions or the largest safe number", () => {
    const text = JSON.stringify(TOOLS);
    expect(text).not.toContain('"pattern"');
    expect(text).not.toContain(String(Number.MAX_SAFE_INTEGER));
  });

  it("names every required field among the properties", () => {
    for (const tool of TOOLS) {
      for (const [path, schema] of schemasIn(tool.inputSchema)) {
        for (const field of schema.required ?? []) expect(schema.properties, `${tool.name}${path}`).toHaveProperty(field);
      }
    }
  });

  it("tells apps which tools only read and which can remove things", () => {
    for (const { name, annotations } of TOOLS) {
      const { effect } = OPS[name];
      expect(annotations.readOnlyHint, name).toBe(effect === "read");
      expect(annotations.openWorldHint, name).toBe(false);
    }
    expect(TOOLS.filter((tool) => tool.annotations.destructiveHint).map((tool) => tool.name)).toContain("remove");
    expect(TOOLS.find((tool) => tool.name === "add_notes")!.annotations.destructiveHint).toBe(false);
  });

  it("gives a reading connection only the tools that read", () => {
    const names = toolsFor("read").map((tool) => tool.name);
    expect(names).toEqual(TOOL_NAMES.filter((name) => OPS[name].effect === "read"));
    expect(names).toContain("get_project");
    expect(names).not.toContain("save_project");
    expect(toolsFor("write")).toHaveLength(18);
  });

  it("does not offer what only the web app may do", () => {
    expect(isToolName("save_stock")).toBe(true);
    expect(isToolName("save_settings")).toBe(false);
    expect(isToolName("toString")).toBe(false);
  });
});

describe("compact", () => {
  it("folds a field that may be null into one type", () => {
    const schema = { type: "object", properties: { note: { anyOf: [{ type: "string", maxLength: 10 }, { type: "null" }], description: "Free text" } } } as unknown as JsonSchema;
    expect(compact(schema).properties!.note).toMatchObject({ type: ["string", "null"], description: "Free text" });
  });
});

describe("the instructions", () => {
  const [first, ...rest] = INSTRUCTIONS.split("\n\n");

  it("work alone in the first 512 characters, which is all some apps show", () => {
    expect(first!.length).toBeLessThanOrEqual(512);
    expect(first).toMatch(/\.$/u);
    expect(first).toContain("workshop_overview");
    expect(rest).not.toHaveLength(0);
  });

  it("stay short as a whole", () => {
    expect(INSTRUCTIONS.length).toBeLessThan(1800);
  });

  it("name only tools that exist", () => {
    const named = INSTRUCTIONS.match(/\b[a-z]+_[a-z]+\b/gu) ?? [];
    expect(named.filter((name) => !isToolName(name))).toEqual([]);
  });
});
