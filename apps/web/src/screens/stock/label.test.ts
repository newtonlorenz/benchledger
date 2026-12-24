import { describe, expect, it } from "vitest";
import { addressOf, cleanAddress, isLocal } from "./label-address.js";
import { codeFor } from "./label-code.js";
import { LAYOUTS, fitText, holdSizes, perPage, positionOf, sheetsOf } from "./label-layouts.js";

const layout = (id: string) => LAYOUTS.find((one) => one.id === id)!;

describe("label sheets", () => {
  it("puts stickers where the manufacturers cut them", () => {
    // Margins as printed on the packs: 7.2 x 15.1 mm, and 3/16 x 1/2 inch.
    expect(positionOf(layout("a4-21"), 0)).toEqual({ x: 7.25, y: expect.closeTo(15.15) as number });
    expect(positionOf(layout("a4-21"), 4)).toEqual({ x: 73.25, y: expect.closeTo(53.25) as number });
    expect(positionOf(layout("letter-30"), 0)).toEqual({ x: expect.closeTo(4.7625) as number, y: expect.closeTo(12.7) as number });
  });

  it("keeps every sticker on its page", () => {
    for (const one of LAYOUTS) {
      const last = positionOf(one, perPage(one) - 1);
      expect(last.x + one.label.w, one.id).toBeLessThanOrEqual(one.page.w);
      expect(last.y + one.label.h, one.id).toBeLessThanOrEqual(one.page.h);
      expect(positionOf(one, 0).x, one.id).toBeGreaterThanOrEqual(0);
    }
  });

  it("starts after the stickers that are gone", () => {
    const labels = Array.from({ length: 21 }, (_, n) => n);
    const sheets = sheetsOf(labels, layout("a4-21"), 2);
    expect(sheets.map((sheet) => sheet.length)).toEqual([19, 2]);
    expect(sheets[0]![0]).toEqual({ slot: 2, label: 0 });
    expect(sheetsOf(labels, layout("50x30"), 5)).toHaveLength(21);
  });
});

describe("text on a label", () => {
  it("is as large as fits, and rather small on one line than large on two", () => {
    expect(fitText("Drawer 4", 26, 22, 10)).toMatchObject({ lines: 1 });
    const long = fitText("Aluminium extrusion 2020 with black finish and tapped ends", 26, 22, 10);
    expect(long.lines).toBeGreaterThan(2);
    expect(long.lines * long.size * 1.15).toBeLessThanOrEqual(22);
    expect(long.size).toBeLessThan(fitText("Aluminium extrusion", 26, 22, 10).size);
  });

  it("is cut off before it gets too small to read", () => {
    expect(fitText("word ".repeat(80), 30, 8, 6)).toEqual({ size: 1.9, lines: 3 });
  });

  it("does not tear a size apart", () => {
    expect(holdSizes("M3 insert 5.7 mm, 2 pcs")).toBe("M3 insert 5.7\u00a0mm, 2 pcs");
  });
});

describe("the code on a label", () => {
  it("is sturdier where there is room, and says when it is too fine", () => {
    const address = "http://192.0.2.10:8793/go/I-123";
    expect(codeFor(address, 25).risky).toBe(false);
    expect(codeFor(address, 11).size).toBeLessThanOrEqual(codeFor(address, 25).size);
    expect(codeFor(`${address}${"x".repeat(200)}`, 11).risky).toBe(true);
    expect(codeFor(address, 25).path).toMatch(/^M2 2h7v1h-7z/u);
  });

  it("opens the thing, or the stock in a place", () => {
    expect(addressOf({ kind: "item", id: "I-3", name: "Nut", place: null }, "http://192.0.2.10")).toBe("http://192.0.2.10/go/I-3");
    expect(addressOf({ kind: "place", name: "Drawer 4, left" }, "http://192.0.2.10")).toBe("http://192.0.2.10/stock?place=Drawer%204%2C%20left");
  });

  it("knows which addresses a phone cannot open", () => {
    expect(["http://localhost:8793", "http://127.0.0.1", "http://[::1]:80", "http://0.0.0.0:1"].map(isLocal)).toEqual([true, true, true, true]);
    expect(["http://192.0.2.10:8793", "https://bench.example", "nonsense"].map(isLocal)).toEqual([false, false, false]);
    expect(cleanAddress(" 192.0.2.10:8793/stock ")).toBe("http://192.0.2.10:8793");
    expect(cleanAddress("https://bench.example/x")).toBe("https://bench.example");
    expect([cleanAddress(""), cleanAddress("my phone")]).toEqual([null, null]);
  });
});
