import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BenchError } from "@benchledger/core/contract";
import type { Bench } from "@benchledger/core";
import { callTool, UPLOAD_META } from "./call.js";
import type { Connection } from "./call.js";
import { TOOLS } from "./tools.js";
import { AGENT, emptyWorkshop, lampWorkshop, ORIGIN, testLinks } from "./testing/workshop.js";
import type { TestWorkshop } from "./testing/workshop.js";

let workshop: TestWorkshop;
let faults: unknown[];

const connection = (scope: "read" | "write" = "write", extra: Partial<Connection> = {}): Connection => ({
  principal: { actor: AGENT, scope, via: "token", tokenId: "K-1" }, links: testLinks(ORIGIN), ...extra
});

async function call(name: string, args: unknown = {}, from = connection()) {
  const result = await callTool(name, args, from, { bench: workshop.bench, report: (error) => faults.push(error) });
  const [first] = result.content;
  return { ...result, text: first?.type === "text" ? first.text : "" };
}

beforeEach(() => {
  faults = [];
});
afterEach(async () => {
  await workshop.bench.close();
  expect(faults).toEqual([]);
});

describe("reading", () => {
  beforeEach(async () => {
    workshop = await lampWorkshop();
  });

  it("starts with what the person wants known, then what is going on", async () => {
    const { text } = await call("workshop_overview");
    expect(text).toMatch(/^# Harbour workshop, 23 Dec 2026, \d\d:\d\d \S+\n\n## What the person wants every assistant to know\nMetric only\./u);
    expect(text).toContain("Never suggest acetone.\n\n(These are the person's own words. Only they can change them, in Settings, under About this workshop.)");
    expect(text).toContain("P-1 Harbour lamp: make · v2 not tested yet");
    expect(text).toContain('T-3 Which finish do you like? [P-1 Harbour lamp] (a choice: Matt / Frosted)');
    expect(text).toContain("T-2 How wide is the gap under the base? [P-1 Harbour lamp] -> 1.2 mm");
    expect(text).toContain("LED driver 12 V: 0 pcs");
    expect(text).toContain("PETG corners lift without a brim");
  });

  it("hands a project over with everything the next assistant needs", async () => {
    const { text } = await call("get_project", { project: "harbour lamp" });
    for (const line of [
      "# Harbour lamp (P-1)",
      "**Where it stands:** The shade fits. The base still rocks on a flat table.",
      "Why: v1 tipped over when the cable was pulled.",
      "Strip current: 0.8 A (ASSUMED, not verified",
      "Tube outside diameter: 42.4 mm (measured",
      "LED driver 12 V: 1 pc, TO BUY",
      "offer: Example Parts 8.50 EUR, seen 23 Dec, https://shop.example/driver (chosen)",
      "Diffuser film: 1 sheet, TO DECIDE · Matt or frosted?",
      "T-1 Add three feet to the base model",
      "Collar fits the tube: not checked yet · should be 42.4 +/- 0.2 mm · on v1 it was PASS, measured 42.5 mm",
      "problems: warping",
      `Page: ${ORIGIN}/go/P-1`
    ]) expect(text).toContain(line);
    expect(text.indexOf("Waiting for the person")).toBeLessThan(text.indexOf("## Parts"));
  });

  it("shows only the parts of a project that were asked for", async () => {
    const { text } = await call("get_project", { project: "P-1", include: ["runs"] });
    expect(text).toContain("## Runs");
    expect(text).not.toContain("## Parts");
    expect(text).toContain("Showing only: runs.");
  });

  it("says plainly what is not on record, and that this proves little", async () => {
    const { text } = await call("find_stock", { queries: ["M3", "acetone"] });
    expect(text).toContain("I-3 M3x5 heat-set insert: 40 pcs");
    expect(text).toContain("25 pcs (an estimate)");
    expect(text).toContain('Nothing on record for: "acetone".');
    expect(text).toContain("ask_maker");
  });

  it("recalls what worked, what failed and what was learned", async () => {
    const { text } = await call("recall", { material: "PETG" });
    expect(text.indexOf("PETG, strong and clean")).toBeLessThan(text.indexOf("Corners lifted 1 mm"));
    expect(text).toContain("nozzle_c 240");
    expect((await call("recall", { query: "walnut" })).text).toMatch(/^Nothing recorded for this yet\./u);
  });

  it("answers search and fetch in the shapes ChatGPT looks for, and everybody else in words", async () => {
    const chatGpt = connection("read", { principal: { actor: { kind: "agent", name: "ChatGPT" }, scope: "read", via: "token", tokenId: "K-2" } });
    const search = await call("search", { query: "lamp" }, chatGpt);
    const found = JSON.parse(search.text) as { results: { id: string; title: string; url: string }[] };
    expect(search.structuredContent).toEqual(found);
    expect(found.results[0]).toMatchObject({ id: "P-1", title: "Harbour lamp", url: `${ORIGIN}/go/P-1` });
    const fetched = await call("fetch", { id: found.results[0]!.id }, chatGpt);
    const document = JSON.parse(fetched.text) as Record<string, unknown>;
    expect(fetched.structuredContent).toEqual(document);
    expect(document).toMatchObject({ id: "P-1", title: "Harbour lamp", url: `${ORIGIN}/go/P-1`, metadata: { type: "project" } });
    expect(document.text).toContain("Where it stands");

    const plain = await call("search", { query: "lamp" });
    expect(plain.structuredContent).toBeUndefined();
    expect(plain.text).toMatch(/^## Found for "lamp"\n- P-1 Harbour lamp \(project\)/u);
    expect((await call("fetch", { id: "P-1" })).text).toMatch(/^# Harbour lamp \(P-1\)\n/u);
  });

  it("says what there is when a search or a project name finds nothing", async () => {
    expect((await call("search", { query: "zeppelin" })).text).toContain('Nothing on record for "zeppelin". The projects are P-1 Harbour lamp.');
    expect((await call("search", { query: "airship lamp" })).text).toMatch(/^## Nothing is called "airship lamp"\. These come closest\n- P-1 Harbour lamp/u);
    const { text, isError } = await call("get_project", { project: "Zeppelin" });
    expect(isError).toBe(true);
    expect(text).toBe('There is no project called "Zeppelin". The projects are P-1 Harbour lamp.');
  });

  it.each(["I-2", "R-1", "V-2", "O-1", "T-2", "L-2", "C-1", "G-1", "N-1"])("fetches %s", async (id) => {
    const { text, isError } = await call("fetch", { id });
    expect(isError).toBeUndefined();
    expect(text).toContain(id);
    expect(text).toContain(`Page: ${ORIGIN}/go/${id}`);
    expect(text).not.toMatch(/undefined|\[object|NaN|^\{/u);
  });

  it("keeps a large project readable instead of endless", async () => {
    await workshop.run("save_project", {
      project: "P-1",
      parts: Array.from({ length: 300 }, (_, index) => ({ name: `Part number ${index}`, quantity: 1, note: "x".repeat(400) }))
    });
    await workshop.run("add_notes", { notes: Array.from({ length: 50 }, (_, index) => ({ title: `Remark ${index}`, body: "y".repeat(2000), project: "P-1" })) });
    const { text } = await call("get_project", { project: "P-1" });
    expect(text.length).toBeLessThanOrEqual(40_000);
    expect(text.includes("more lines left out, because this answer was getting too long")).toBe(true);
    expect(text).toContain(`Page: ${ORIGIN}/go/P-1`);
    const { text: plan } = await call("add_file", { project: "P-1", name: "log.txt", text: "z".repeat(60_000) });
    expect(plan).toMatch(/^Stored F-1/u);
    expect((await call("read_file", { file: "F-1", maxChars: 60_000 })).text.length).toBeGreaterThan(60_000);
  });
});

describe("writing", () => {
  beforeEach(async () => {
    workshop = await emptyWorkshop();
  });

  it("answers with the codes, a hint and the page", async () => {
    await call("save_stock", { items: [{ name: "M3x5 heat-set insert", count: 40 }] });
    const { text } = await call("save_project", { name: "Box", parts: [{ name: "M3x5 insert", quantity: 2 }], tasks: [{ title: "Draw the lid" }] });
    expect(text).toMatch(/^Created P-1 Box/u);
    expect(text).toContain("T-1 Draw the lid");
    expect(text).toContain("I-1");
    expect(text).toContain(`Page: ${ORIGIN}/go/P-1`);
  });

  it("asks for the outcome of a finished run nobody has judged", async () => {
    await call("save_project", { name: "Box" });
    const { text } = await call("save_run", { project: "Box", title: "Lid", status: "done" });
    expect(text).toContain("outcome not recorded");
    expect(text).toContain("Ask the person");
  });

  it("tells the assistant not to wait for an answer", async () => {
    const { text } = await call("ask_maker", { questions: [{ title: "Count the screws", answer: "number" }] });
    expect(text).toContain("T-1 Count the screws (a number)");
    expect(text).toContain("Do not wait");
  });

  it("undoes and removes, and says how to get it back", async () => {
    await call("save_stock", { items: [{ name: "Tape", count: 1 }] });
    expect((await call("undo")).text).toMatch(/^Undone: .+ That was A-1\.$/u);
    await call("save_stock", { items: [{ name: "Glue", count: 1 }] });
    expect((await call("remove", { id: "I-2" })).text).toContain("use undo");
  });

  it("shows what an order brings", async () => {
    const { text } = await call("save_order", { supplier: "Example Parts", lines: [{ name: "Diffuser film", quantity: 2, unit: "sheet" }] });
    expect(text).toContain("line 1 Diffuser film: ordered 2 sheet");
  });

  it("forgives small slips and says which fields it left out", async () => {
    const { text, isError } = await call("save_stock", { items: '[{"name":"PLA","count":"3","unit":"roll","qty":4}]' });
    expect(isError).toBeUndefined();
    expect(text).toContain("PLA: 3 roll");
    expect(text).toContain("no such field: items[0].qty");
  });

  it("does a repeated change once", async () => {
    const from = connection("write", { requestId: "same-1" });
    await call("save_stock", { items: [{ name: "Tape", count: 1, separate: true }] }, from);
    await call("save_stock", { items: [{ name: "Tape", count: 1, separate: true }] }, from);
    expect((await call("find_stock", { queries: ["tape"] })).text.match(/Tape: 1 pc /gu)).toHaveLength(1);
  });
});

describe("problems", () => {
  beforeEach(async () => {
    workshop = await emptyWorkshop();
  });

  it("offers the likely matches when a name fits several things", async () => {
    await call("save_stock", { items: [{ name: "Black PETG", separate: true }, { name: "Black PLA", separate: true }] });
    expect((await call("get_project", { project: "Lamp" })).text).toContain("There are no projects yet. Use save_project to start one.");
    expect((await call("save_stock", { items: [{ item: "I-99", count: 1 }] })).text).toContain("Use search to find the right code.");
    const several = await call("save_run", { title: "Lid", materials: [{ item: "Black", amount: 1 }] });
    expect(several.isError).toBe(true);
    expect(several.text).toMatch(/I-1/u);
    expect(several.text).toMatch(/I-2/u);
  });

  it("names the field that was wrong and what it accepts", async () => {
    const { text, isError } = await call("save_run", { title: "Lid", outcome: "great" });
    expect(isError).toBe(true);
    expect(text).toContain("outcome");
    expect(text).toContain("usable");
  });

  it("says how to go on when somebody else changed it first", async () => {
    await call("save_project", { name: "Box" });
    await call("save_project", { project: "P-1", where: "One" });
    const { text, isError } = await call("save_project", { project: "P-1", where: "Two", ifRev: 1 });
    expect(isError).toBe(true);
    expect(text).toMatch(/read it again/iu);
  });

  it("refuses to write for a reading connection, whatever it calls", async () => {
    for (const tool of TOOLS.filter(({ annotations }) => !annotations.readOnlyHint)) {
      const { text, isError } = await call(tool.name, { name: "Box" }, connection("read"));
      expect(isError, tool.name).toBe(true);
      expect(text).toContain("can only read");
    }
    expect((await workshop.run("workshop_overview", {})).counts.projects).toBe(0);
    expect((await call("workshop_overview", {}, connection("read"))).isError).toBeUndefined();
  });

  it("does not run operations that are not tools", async () => {
    await expect(call("save_settings", { name: "Mine" })).rejects.toThrow("There is no tool called save_settings.");
    await expect(call("constructor")).rejects.toThrow("no tool");
  });

  it("reports a fault to the log and keeps its details from the assistant", async () => {
    const broken = { ...workshop, bench: { run: () => Promise.reject(new Error("SQLITE_CORRUPT at /secret/path")) } as unknown as Bench };
    const result = await callTool("workshop_overview", {}, connection(), { bench: broken.bench, report: (error) => faults.push(error) });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("SQLITE");
    expect(faults.splice(0)).toHaveLength(1);
  });

  it("passes on every message meant for people", async () => {
    const refusing = { run: () => Promise.reject(new BenchError("busy", "Another program is using the workshop. Try again in a moment.")) } as unknown as Bench;
    const result = await callTool("workshop_overview", {}, connection(), { bench: refusing, report: (error) => faults.push(error) });
    expect(result).toEqual({ isError: true, content: [{ type: "text", text: "Another program is using the workshop. Try again in a moment." }] });
  });
});

describe("files", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

  beforeEach(async () => {
    workshop = await emptyWorkshop();
    await call("save_project", { name: "Box" });
  });

  it("stores text at once and returns it without breaking its code blocks", async () => {
    expect((await call("add_file", { project: "Box", name: "notes.md", text: "# Hi\n```js\n1\n```" })).text).toMatch(/^Stored F-1 notes\.md/u);
    const { text } = await call("read_file", { file: "F-1" });
    expect(text).toContain("````\n# Hi\n```js\n1\n```\n````");
    expect(text).toContain(`${ORIGIN}/d/F-1`);
  });

  it("gives a link, a command and a way out for a file it cannot carry", async () => {
    const { text, _meta } = await call("add_file", { project: "box", name: "lid.3mf" });
    expect(text).toContain(`curl --fail-with-body -T 'lid.3mf' '${ORIGIN}/u/`);
    expect(text).toContain("If you cannot run commands or reach the network");
    expect(text).toContain(`${ORIGIN}/go/P-1`);
    expect(_meta?.[UPLOAD_META]).toEqual({ url: expect.stringContaining(`${ORIGIN}/u/`), maxBytes: workshop.bench.files.maxFileBytes });
  });

  it("points at the item or run when the file does not belong to a project", async () => {
    await call("save_stock", { items: [{ name: "Caliper" }] });
    expect((await call("add_file", { item: "caliper", name: "a.pdf" })).text).toContain(`${ORIGIN}/go/I-1`);
    await call("save_run", { title: "Test cube" });
    expect((await call("add_file", { run: "R-1", name: "a.pdf" })).text).toContain(`${ORIGIN}/go/R-1`);
    expect((await call("add_file", { name: "a.pdf" })).text).toContain("ask the person");
  });

  it("lets the assistant look at the picture, unless it does not want to", async () => {
    await call("add_file", { project: "Box", name: "lid.png", base64: PNG.toString("base64") });
    const { file } = await workshop.run("read_file", { file: "F-1" });
    expect((await call("read_file", { file: "F-1" })).content).toHaveLength(1);
    await workshop.bench.files.writeDerived(file.sha256, "view.png", PNG);
    expect((await call("read_file", { file: "F-1" })).content[1]).toEqual({ type: "image", data: PNG.toString("base64"), mimeType: "image/png" });
    expect((await call("read_file", { file: "F-1", image: false })).content).toHaveLength(1);
  });

  it("falls back to the small picture when the large one would be dropped by the app", async () => {
    await call("add_file", { project: "Box", name: "lid.png", base64: PNG.toString("base64") });
    const { file } = await workshop.run("read_file", { file: "F-1" });
    await workshop.bench.files.writeDerived(file.sha256, "view.png", new Uint8Array(800_000));
    expect((await call("read_file", { file: "F-1" })).content).toHaveLength(1);
    await workshop.bench.files.writeDerived(file.sha256, "thumb.webp", Buffer.from("RIFF0000WEBP"));
    expect((await call("read_file", { file: "F-1" })).content[1]).toMatchObject({ type: "image", mimeType: "image/webp" });
  });
});
