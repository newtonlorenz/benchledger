import { describe, expect, it } from "vitest";
import { readLine, readLines, shopOf } from "./parts-read.js";
import { partsFrom, readParts, readTable } from "./parts-table.js";

const short = (text: string): unknown => {
  const part = readLine(text);
  return part && [part.quantity, part.unit, part.name];
};

describe("reading one line", () => {
  it.each([
    ["8x M3x12 screws", [8, "pcs", "M3x12 screws"]],
    ["8 × M3x12 screws", [8, "pcs", "M3x12 screws"]],
    ["8xM3x12 screws", [8, "pcs", "M3x12 screws"]],
    ["2 x 18650 cell", [2, "pcs", "18650 cell"]],
    ["- 320 g PETG, translucent", [320, "g", "PETG, translucent"]],
    ["1,2kg PLA", [1.2, "kg", "PLA"]],
    ["1 m of cotton wick 6 mm", [1, "m", "cotton wick 6 mm"]],
    ["4 Pieces M4 nut", [4, "pcs", "M4 nut"]],
    ["2 M3 nuts", [2, "pcs", "M3 nuts"]],
    ["3 L brackets", [3, "pcs", "L brackets"]],
    ["3. 5 magnets", [5, "pcs", "magnets"]],
    ["[ ] M3 nuts x8", [8, "pcs", "M3 nuts"]],
    ["M3 nuts (x8)", [8, "pcs", "M3 nuts"]],
    ["M3 nuts: 8", [8, "pcs", "M3 nuts"]],
    ["M3 nuts - 8", [8, "pcs", "M3 nuts"]],
    ["M3 nuts (8)", [8, "pcs", "M3 nuts"]],
    ["PETG black 320 g", [320, "g", "PETG black"]],
    ["1,000 M3 nuts", [1000, "pcs", "M3 nuts"]],
    ["1.000 M3 nuts", [1000, "pcs", "M3 nuts"]],
    ["1,000 pcs of M3 nuts", [1000, "pcs", "M3 nuts"]],
    ["M3 nuts, 1,000", [1000, "pcs", "M3 nuts"]],
    ["2 1/2 kg epoxy resin", [2.5, "kg", "epoxy resin"]],
    ["2 packs of 50 M2 x 6 screws", [100, "pcs", "M2 x 6 screws"]],
    ["30 g black pla", [30, "g", "black PLA"]],
    ["8x m3x12 screws", [8, "pcs", "M3x12 screws"]],
    ["2 CAN bus modules", [2, "pcs", "CAN bus modules"]]
  ])("%s", (line, expected) => expect(short(line)).toEqual(expected));

  it.each(["608 bearing", "100 nF capacitor", "3 pin JST connector", "0.96 inch OLED", "100 x 150 FR4 blank", "Screw M3 x 12", "3 mm plywood"])("keeps the numbers in %s", (line) => expect(short(line)).toEqual([1, "pcs", line]));

  it("keeps brackets, links and 'optional' out of the name", () => {
    expect(readLine("4x heat-set inserts (M3, 5.7 mm) optional https://www.example.com/inserts?id=1")).toEqual({
      name: "heat-set inserts", quantity: 4, unit: "pcs", spec: "M3, 5.7 mm", optional: true, offer: { supplier: "example.com", url: "https://www.example.com/inserts?id=1", price: null }
    });
    expect(shopOf("nothing")).toBe("");
  });

  it.each([
    ["8x M3x12 screws / 4x M3 nuts; 1 m cable / felt", [[8, "M3x12 screws"], [4, "M3 nuts"], [1, "cable"], [1, "felt"]]],
    ["8x M3 screws/4x nuts/2 m wire", [[8, "M3 screws"], [4, "nuts"], [2, "wire"]]],
    ["2x M3/M4 driver bits; 1/4 inch rod", [[2, "M3/M4 driver bits"], [1, "1/4 inch rod"]]],
    ["2x dimmer https://shop.example/a/4x-b", [[2, "dimmer"]]],
    ["M3 nuts; 8", [[8, "M3 nuts"]]]
  ])("finds every part in %s", (text, expected) => expect(readParts(text).parts.map((part) => [part.quantity, part.name])).toEqual(expected));

  it("adds up repeats, and says which lines were not parts", () => {
    const { parts, skipped } = readLines("# Case\nFasteners:\n\n8x M3 screw (black)\n4x m3  Screw (steel)\n---\n(optional)\nMagnet");
    expect(parts.map((part) => [part.quantity, part.name, part.spec])).toEqual([[12, "M3 screw", "black, steel"], [1, "Magnet", null]]);
    expect(skipped).toEqual(["# Case", "Fasteners:", "---", "(optional)"]);
  });
});

describe("reading a table", () => {
  it("reads a KiCad bill of materials, in the words used on drawers", () => {
    const { parts } = readParts(`"Source:","node.kicad_sch"\n"Reference","Value","Datasheet","Footprint","Qty","DNP"\n"C1,C2,C5","100n","~","Capacitor_SMD:C_0805_2012Metric","3",""\n"U1","ESP32-C3","","Module:ESP32-C3-MINI","1",""\n"R9","10k","","R_0603","","DNP"`);
    expect(parts).toEqual([
      { name: "100nF capacitor 0805", quantity: 3, unit: "pcs", spec: "C1,C2,C5", optional: false, offer: null },
      { name: "ESP32-C3", quantity: 1, unit: "pcs", spec: "ESP32-C3-MINI, U1", optional: false, offer: null },
      { name: "10k resistor 0603", quantity: 1, unit: "pcs", spec: "R9", optional: true, offer: null }
    ]);
  });

  it("reads spreadsheet rows, with shops and prices", () => {
    const { parts, skipped } = readParts("Part\tQty\tUnit\tDescription\tLink\tPrice\nUSB-C dimmer\t2\tpcs\t5 V, 3 A\thttps://shop.example/dimmer\t€6,90\nWick\t1,5\tmetres\t\t\t\nTotal\t\t\t\t\t13,80");
    expect(parts[0]).toEqual({ name: "USB-C dimmer", quantity: 2, unit: "pcs", spec: "5 V, 3 A", optional: false, offer: { supplier: "shop.example", url: "https://shop.example/dimmer", price: 6.9 } });
    expect(parts[1]).toMatchObject({ name: "Wick", quantity: 1.5, unit: "m", offer: null });
    expect(skipped).toEqual(["Total, 13,80"]);
  });

  it("works out columns that have no headings, and lets them be corrected", () => {
    const table = readTable("bolts;8 pcs;M5x20\nfelt;300 g;grey")!;
    expect(table.columns).toEqual({ name: 0, quantity: 1, spec: 2 });
    expect(partsFrom(table, table.columns).parts.map((part) => [part.name, part.quantity, part.unit, part.spec])).toEqual([["bolts", 8, "pcs", "M5x20"], ["felt", 300, "g", "grey"]]);
    expect(partsFrom(table, { name: 2 }).parts.map((part) => part.name)).toEqual(["M5x20", "grey"]);
  });

  it("reads a Markdown table and quoted cells", () => {
    expect(readParts("| Name | Count |\n| --- | --- |\n| Felt pad | 4 |").parts).toMatchObject([{ name: "Felt pad", quantity: 4 }]);
    expect(readParts('Name,Qty\n"Tube, 6 ""soft"" mm",2').parts).toMatchObject([{ name: 'Tube, 6 "soft" mm', quantity: 2 }]);
  });

  it("does not cut a number in two at its comma", () => {
    const read = (text: string) => readParts(text).parts.map((part) => [part.quantity, part.unit, part.name]);
    expect(read("1,000 M3 nuts")).toEqual([[1000, "pcs", "M3 nuts"]]);
    expect(read("1,000 M3 nuts\n2 x ESP32")).toEqual([[1000, "pcs", "M3 nuts"], [2, "pcs", "ESP32"]]);
    expect(read("M3 nuts, 1,000\nwick, 1,5 m")).toEqual([[1000, "pcs", "M3 nuts"], [1.5, "m", "wick"]]);
    expect(read("M3x8 screw,100\nM3 nut,8 pcs")).toEqual([[100, "pcs", "M3x8 screw"], [8, "pcs", "M3 nut"]]);
    expect(read("Part\tQty\tUnit\nNuts\t1.000\tpcs\nPLA\t1,250\tkg")).toEqual([[1000, "pcs", "Nuts"], [1.25, "kg", "PLA"]]);
  });

  it("does not mistake commas in sentences for columns", () => {
    expect(readParts("8x screws, black\nfelt, grey")).toMatchObject({ table: null, parts: [{ name: "screws, black", quantity: 8 }, { name: "felt, grey" }] });
    expect(readTable("just words")).toBeNull();
  });
});
