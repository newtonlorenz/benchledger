import { describe, expect, it } from "vitest";
import { readArguments } from "./arguments.js";
import { TOOLS } from "./tools.js";
import type { ToolName } from "./tools.js";

const read = (name: ToolName, value: unknown) => readArguments(TOOLS.find((tool) => tool.name === name)!.inputSchema, value);

describe("readArguments", () => {
  it("leaves good input alone", () => {
    const input = { items: [{ name: "PLA", count: 3, specs: { colour: "white", weight: 1000 } }] };
    expect(read("save_stock", input)).toEqual({ input, ignored: [] });
  });

  it("reads lists, objects and numbers that arrive as text", () => {
    expect(read("save_stock", { items: '[{"name":"Tape","count":"2.5"}]' }).input).toEqual({ items: [{ name: "Tape", count: 2.5 }] });
    expect(read("save_stock", { items: '{"name":"Tape"}' }).input).toEqual({ items: [{ name: "Tape" }] });
  });

  it("keeps text that only looks like a number where text belongs", () => {
    expect(read("get_project", { project: "2026" }).input).toEqual({ project: "2026" });
  });

  it("accepts one thing where a list was asked for", () => {
    expect(read("find_stock", { queries: "M3 screws" }).input).toEqual({ queries: ["M3 screws"] });
    expect(read("add_notes", { notes: { title: "Hello" } }).input).toEqual({ notes: [{ title: "Hello" }] });
  });

  it("names the fields it had to leave out", () => {
    expect(read("save_stock", { items: [{ name: "PLA", qty: 2 }], reason: "x" })).toEqual({ input: { items: [{ name: "PLA" }] }, ignored: ["items[0].qty", "reason"] });
  });

  it("treats nothing at all as an empty input", () => {
    expect(read("workshop_overview", undefined)).toEqual({ input: {}, ignored: [] });
    expect(read("workshop_overview", null)).toEqual({ input: {}, ignored: [] });
  });

  it("does not guess when the text is broken", () => {
    expect(read("save_stock", { items: "[{" }).input).toEqual({ items: "[{" });
  });

  it("is not fooled by names every object has", () => {
    expect(read("get_project", JSON.parse('{"project":"P-1","__proto__":{"a":1},"constructor":1}')).ignored).toEqual(["__proto__", "constructor"]);
  });
});
