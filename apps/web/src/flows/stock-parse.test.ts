import { describe, expect, it } from "vitest";
import { nameKey } from "./stock-names.js";
import { kindOf, parseLines } from "./stock-parse.js";

const known = { places: ["Drawer 4", "Dry box", "Behind the door"], names: new Set(["608 bearing", "M3 nut", "3 mm rod 100"].map(nameKey)) };
const read = (text: string) => {
  const { key: _, about, level, kind: __, maybe, ...line } = parseLines(text, known)[0]!;
  return { ...line, ...(about ? { about } : {}), ...(level ? { level } : {}), ...(maybe === null ? {} : { maybe }) };
};

describe("reading a line of stock", () => {
  it.each([
    ["50 M3x12 screws, drawer 4", { name: "M3x12 screws", amount: 50, unit: "pcs", place: "Drawer 4" }],
    ["soldering iron", { name: "Soldering iron", amount: null, unit: "pcs", place: null }],
    ["- [ ] 1,5 kg of white sugar, in the garage", { name: "White sugar", amount: 1.5, unit: "kg", place: "Garage" }],
    ["about 200g PLA red in dry box", { name: "PLA red", amount: 200, unit: "g", place: "Dry box", about: true }],
    ["~30 M4 washers", { name: "M4 washers", amount: 30, unit: "pcs", place: null, about: true }],
    ["plenty of zip ties, Shelf B", { name: "Zip ties", amount: null, unit: "pcs", place: "Shelf B", level: "plenty" }],
    ["three rolls of kapton tape", { name: "Kapton tape", amount: 3, unit: "roll", place: null }],
    ["a deburring tool @ pegboard", { name: "Deburring tool", amount: null, unit: "pcs", place: "Pegboard" }],
    ["PETG black 800 g", { name: "PETG black", amount: 800, unit: "g", place: null }],
    ["M4 nuts x100", { name: "M4 nuts", amount: 100, unit: "pcs", place: null }],
    ["M4 nuts: 100", { name: "M4 nuts", amount: 100, unit: "pcs", place: null }],
    ["Flux pen (2)", { name: "Flux pen", amount: 2, unit: "pcs", place: null }],
    ["M4 nuts\t100\tBox B", { name: "M4 nuts", amount: 100, unit: "pcs", place: "Box B" }],
    ["M4 nuts, about 100 pcs, behind the door", { name: "M4 nuts", amount: 100, unit: "pcs", place: "Behind the door", about: true }],
    ["2x Arduino Nano", { name: "Arduino Nano", amount: 2, unit: "pcs", place: null }],
    ["2 x 18650 cell", { name: "18650 cell", amount: 2, unit: "pcs", place: null }],
    ["M4 washers - about 200", { name: "M4 washers", amount: 200, unit: "pcs", place: null, about: true }],
    ["M4 washers ~200, Cabinet B", { name: "M4 washers", amount: 200, unit: "pcs", place: "Cabinet B", about: true }],
    ["M5 nuts 40", { name: "M5 nuts", amount: 40, unit: "pcs", place: null }],
    ["M5 nuts 40 - drawer 4", { name: "M5 nuts", amount: 40, unit: "pcs", place: "Drawer 4" }],
    ["resistors 10k 200", { name: "Resistors 10k", amount: 200, unit: "pcs", place: null }],
    ["epoxy 2x", { name: "Epoxy", amount: 2, unit: "pcs", place: null }],
    ["- 4 M4 screws", { name: "M4 screws", amount: 4, unit: "pcs", place: null }],
    ["3. 1,000 washers", { name: "Washers", amount: 1000, unit: "pcs", place: null }],
    ["half a sheet of plywood", { name: "Plywood", amount: 0.5, unit: "sheet", place: null }],
    ["a box of M3 screws", { name: "M3 screws", amount: 1, unit: "box", place: null }],
    ["2 box cutters", { name: "Box cutters", amount: 2, unit: "pcs", place: null }],
    ["2 1/2 kg Zq resin", { name: "Zq resin", amount: 2.5, unit: "kg", place: null }],
    ["1.000 M3 nuts", { name: "M3 nuts", amount: 1000, unit: "pcs", place: null }],
    ["1,250,000 rivets", { name: "Rivets", amount: 1_250_000, unit: "pcs", place: null }]
  ])("%s", (text, wanted) => expect(read(text)).toEqual(wanted));

  it.each([
    ["10k resistor 0805", "10k resistor 0805"],
    ["9 V battery", "9 V battery"],
    ["3 mm acrylic sheet", "3 mm acrylic sheet"],
    ["4 x 30 mm wood screws", "4 x 30 mm wood screws"],
    ["M3 x 12 screw", "M3 x 12 screw"],
    ["M3 heat-set insert 5.7 mm", "M3 heat-set insert 5.7 mm"],
    ["608 bearing", "608 bearing"],
    ["18650 cell", "18650 cell"],
    ["Birch plywood, 9 mm, 600 x 300 mm", "Birch plywood, 9 mm, 600 x 300 mm"],
    ["Hex bolt, stainless", "Hex bolt, stainless"]
  ])("leaves the numbers in %s alone", (text, name) => expect(read(text)).toEqual({ name, amount: null, unit: "pcs", place: null }));

  it.each([
    ["half a spool white PETG", { name: "White PETG", amount: 500, unit: "g", about: true }],
    ["a spool of black PLA", { name: "Black PLA", amount: 1000, unit: "g", about: true }],
    ["2 rolls PETG black", { name: "PETG black", amount: 2000, unit: "g", about: true }],
    ["1kg spool black PLA, new", { name: "Black PLA", amount: 1, unit: "kg" }],
    ["2x 750 g spools of TPU", { name: "TPU", amount: 1500, unit: "g" }],
    ["Black PLA, 1 kg spool", { name: "Black PLA", amount: 1, unit: "kg" }]
  ])("weighs the filament in %s", (text, wanted) => expect(read(text)).toEqual({ place: null, ...wanted }));

  it("asks about a number at the end that may be how many", () => {
    const asked = (text: string) => parseLines(text, known)[0]!.maybe;
    expect(["Ender 3", "epoxy 2", "Sandpaper 120, drawer 4"].map(asked)).toEqual([3, 2, 120]);
    expect(["Raspberry Pi 4", "NEMA 17", "PLA 1.75", "3 mm rod 100", "resistor 0805", "M3 x 12", "50 M3 x 12", "washers 40"].map(asked)).toEqual(Array(8).fill(null));
  });

  it("takes a heading as the place for what is below it, and skips empty lines", () => {
    const lines = parseLines("Drawer 4:\n20 M3 nut\n\n10 M4 nut, Shelf 2\nBox C:\nfuse holder", known);
    expect(lines.map((line) => [line.name, line.place])).toEqual([["M3 nut", "Drawer 4"], ["M4 nut", "Shelf 2"], ["Fuse holder", "Box C"]]);
  });

  it("gives each line a key that survives edits elsewhere", () => {
    const before = parseLines("a bolt\na nut\na nut", known).map((line) => line.key);
    expect(new Set(before).size).toBe(3);
    expect(parseLines("new\na bolt\na nut\na nut", known).slice(1).map((line) => line.key)).toEqual(before);
  });

  it("guesses what kind of thing it is", () => {
    expect(["Soldering iron", "Solder 0.6 mm", "PETG black", "M3 nut", "Stepper driver"].map(kindOf)).toEqual(["tool", "consumable", "material", "part", "part"]);
  });
});

describe("lists as people type them on a phone", () => {
  const said = (text: string) => parseLines(text, known).map(({ name, amount, unit, about, level, place }) => [name, level ?? (amount === null ? null : `${about ? "about " : ""}${amount} ${unit}`), place]);

  it("counts what is in packs", () => {
    expect(said("2 packs of 50 M2 x 6 screws\n3 boxes of 100pcs m3 washers\na bag of 200 wood screws 4x40\nzip ties, 2 packs of 100\n2 x 25 pcs wago 221\nset of 5 end mills\n2 packs of 18650 cells\n2 packs of 4 x 30 mm screws\n2 packs zip ties")).toEqual([
      ["M2 x 6 screws", "100 pcs", null], ["M3 washers", "300 pcs", null], ["Wood screws 4x40", "200 pcs", null], ["Zip ties", "200 pcs", null], ["Wago 221", "50 pcs", null], ["End mills", "5 pcs", null],
      ["18650 cells", "2 pack", null], ["4 x 30 mm screws", "2 pack", null], ["Zip ties", "2 pack", null]
    ]);
  });

  it("knows words for much, little and nothing", () => {
    expect(said("a lot of m3 washers\nzip ties plenty\nsandpaper - lots\na few M4 nuts, drawer 4\nfew springs\nsuperglue, nearly empty\nflux almost empty in the kitchen drawer\nepoxy: low\nrunning low on solder\nIPA (empty)\nheat shrink none left")).toEqual([
      ["M3 washers", "plenty", null], ["Zip ties", "plenty", null], ["Sandpaper", "plenty", null], ["M4 nuts", "low", "Drawer 4"], ["Springs", "low", null], ["Superglue", "low", null], ["Flux", "low", "Kitchen drawer"], ["Epoxy", "low", null],
      ["Solder", "low", null], ["IPA", "out", null], ["Heat shrink", "out", null]
    ]);
    // Said as a number, the number wins. These words are also names.
    expect(said("thread locker blue 10 ml, low\nIPA 1 l, empty\nwood glue 250 ml, almost empty\nPLA black 200 g, low\nsuperglue, about 5 g, low")).toEqual([
      ["Thread locker blue 10 ml", "low", null], ["IPA 1 l", "out", null], ["Wood glue 250 ml", "low", null], ["PLA black", "200 g", null], ["Superglue", "about 5 g", null]
    ]);
    expect(said("20 M3 nuts, low\nlow noise fan\nEmpty spools")).toEqual([["M3 nuts", "20 pcs", null], ["Low noise fan", null, null], ["Empty spools", null, null]]);
  });

  it("writes short names the way they are written on the box", () => {
    expect(said("pla black 1kg\n500g petg-cf\nm3x8 screws 40\n2 led strips 12v\nusb-c cable\nmdf 6mm 3 sheets\n10 pcbs\n1 pc fan 80mm\nled driver")).toEqual([
      ["PLA black", "1 kg", null], ["PETG-CF", "500 g", null], ["M3x8 screws", "40 pcs", null], ["LED strips 12v", "2 pcs", null], ["USB-C cable", null, null], ["MDF 6mm", "3 sheet", null], ["PCBs", "10 pcs", null], ["Fan 80mm", "1 pcs", null], ["LED driver", null, null]
    ]);
    // Whoever typed a capital meant it, and a word that only starts like one is another word.
    expect(said("Pla\nabsorber\nplate\nplacemat")).toEqual([["Pla", null, null], ["Absorber", null, null], ["Plate", null, null], ["Placemat", null, null]]);
  });

  it("reads the other ways to say how many", () => {
    expect(said("x10 springs\na couple of hinges\na dozen magnets\nhalf a dozen clips\nwhite pla 3/4 spool\n1½ l isopropyl alcohol\n8 1/4 inch bolts\n1/4 inch bolts")).toEqual([
      ["Springs", "10 pcs", null], ["Hinges", "about 2 pcs", null], ["Magnets", "12 pcs", null], ["Clips", "6 pcs", null], ["White PLA", "about 750 g", null], ["Isopropyl alcohol", "1.5 l", null], ["1/4 inch bolts", "8 pcs", null], ["1/4 inch bolts", null, null]
    ]);
  });

  it("reads how much there is after the name like before it", () => {
    expect(said("half a bottle wood glue\nwood glue, half a bottle\nwood glue half a bottle, drawer 4\nwood glue (a quarter bottle)\nwood glue, about half a bottle\nPETG black, half a spool\nPETG black, a spool\nsolder, a roll\nkapton tape, two rolls\nmagnets, a dozen\nhinges, a couple\nclips, three")).toEqual([
      ["Wood glue", "0.5 bottle", null], ["Wood glue", "0.5 bottle", null], ["Wood glue", "0.5 bottle", "Drawer 4"], ["Wood glue", "0.25 bottle", null], ["Wood glue", "about 0.5 bottle", null],
      ["PETG black", "about 500 g", null], ["PETG black", "about 1000 g", null], ["Solder", "1 roll", null], ["Kapton tape", "2 roll", null], ["Magnets", "12 pcs", null], ["Hinges", "about 2 pcs", null], ["Clips", "3 pcs", null]
    ]);
    // These words are about the thing, not about how many.
    expect(said("bearing, half inch\npipe clamp, one hand\nbox, a lid")).toEqual([["Bearing, half inch", null, null], ["Pipe clamp, one hand", null, null], ["Box, a lid", null, null]]);
  });
});
