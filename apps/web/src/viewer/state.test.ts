import { describe, expect, it } from "vitest";
import { componentAt, entriesOf, findEntries } from "./entries.js";
import { ringAround } from "./pins.js";
import { START, change, hiddenParts } from "./shape-state.js";
import type { Move, ShapeState } from "./shape-state.js";
import type { Mark } from "./stage.js";
import { block, board } from "./testing/shapes.js";
import { FITTED, fitted, held, zoomed } from "./zoom.js";

const after = (moves: Move[], start: Partial<ShapeState> = {}): ShapeState => moves.reduce(change, { ...START, ...start });

describe("the list of parts", () => {
  const rows = entriesOf(board(), new Map());

  it("puts a component's outline and pads in one row, in the order people count", () => {
    expect(rows.map((row) => row.name)).toEqual(["C1", "H1", "R2", "R10", "Board", "Copper, top"]);
    expect(rows[2]).toMatchObject({ detail: "10k", parts: ["f-R2", "p-R2"], side: "top" });
    expect(rows[2]!.box.min[2]).toBe(0);
  });
  it("finds by reference, by value, or by both", () => {
    expect(findEntries(rows, " 10K r ").map((row) => row.name)).toEqual(["R2"]);
    expect(findEntries(rows, "")).toBe(rows);
    expect(findEntries(entriesOf([block("lid", [0, 0, 0], [1, 1, 1], { group: "Enclosure" })], new Map()), "enclosure lid")).toHaveLength(1);
  });
  it("knows which component a bare spot of board belongs to", () => {
    expect(componentAt(rows, [7, 12, 1.6], "top")?.name).toBe("R2");
    expect(componentAt(rows, [32, 12, 0], "top")).toBeNull();
    expect(componentAt(rows, [32, 12, 0], "bottom")?.name).toBe("C1");
  });
  it("turns the board over to show what is underneath, and shows what was hidden", () => {
    const chosen = after([{ do: "toggle", id: rows[0]!.id }, { do: "choose", entry: rows[0]! }]);
    expect(chosen).toMatchObject({ chosen: "component-C1", flipped: true, hidden: new Set() });
    expect(change(chosen, { do: "choose", entry: rows[2]! }).flipped).toBe(false);
    expect(change(chosen, { do: "choose", entry: rows[0]! }).chosen).toBeNull();
  });
  it("hides copper without touching the pads' components", () => expect([...hiddenParts(board(), rows, new Set(["component-R10"]), false)]).toEqual(["f-R10", "copper-top", "p-R2"]));
});

describe("tools", () => {
  it("opens one at a time, and makes room for it on a phone", () => {
    expect(after([{ do: "list" }, { do: "tool", tool: "cut" }])).toMatchObject({ tool: "cut", list: true });
    expect(after([{ do: "list" }, { do: "tool", tool: "cut" }], { roomy: false })).toMatchObject({ tool: "cut", list: false });
    expect(after([{ do: "tool", tool: "cut" }, { do: "list" }], { roomy: false })).toMatchObject({ tool: null, list: true });
    expect(after([{ do: "tool", tool: "cut" }, { do: "tool", tool: "cut" }]).tool).toBeNull();
  });
  it("opens from the front, in the middle, stays open while people look around inside, and closes with a second press", () => {
    const open = after([{ do: "apart", apart: 0.5 }, { do: "tool", tool: "cut" }]);
    expect(open).toMatchObject({ tool: "cut", cut: { from: "front", share: 0.5 }, apart: 0 });
    const moved = after([{ do: "cut", cut: { share: 0.3 } }, { do: "closeTool" }], open);
    expect(moved).toMatchObject({ tool: null, cut: { share: 0.3 } });
    expect(change(moved, { do: "tool", tool: "cut" })).toMatchObject({ tool: "cut", cut: { share: 0.3 } });
    expect(change(open, { do: "tool", tool: "measure" }).cut.share).toBe(0.5);
    expect(change(open, { do: "tool", tool: "cut" })).toMatchObject({ tool: null, cut: { share: 0 } });
  });
  it("never cuts through parts that are floating apart", () => {
    const cut = after([{ do: "apart", apart: 0.5 }, { do: "cut", cut: { share: 0.4 } }]);
    expect(cut).toMatchObject({ apart: 0, cut: { from: "front", share: 0.4 } });
    expect(change(cut, { do: "apart", apart: 0.2 })).toMatchObject({ apart: 0.2, cut: { share: 0 } });
    // Choosing another side without cutting yet leaves things where they are.
    expect(after([{ do: "apart", apart: 0.5 }, { do: "cut", cut: { from: "right" } }]).apart).toBe(0.5);
  });
  it("looks at one part alone, and lets go of a part that is hidden", () => {
    const entries = entriesOf([block("a", [0, 0, 0], [1, 1, 1]), block("b", [0, 0, 1], [1, 1, 2])], new Map());
    const only = after([{ do: "only", id: "a", all: entries }]);
    expect(only).toMatchObject({ chosen: "a", hidden: new Set(["b"]) });
    expect(change(only, { do: "toggle", id: "a" }).chosen).toBeNull();
    expect(change(only, { do: "showAll" }).hidden.size).toBe(0);
  });
  it("compares while cutting and measuring, and stops when its own card is closed", () => {
    const comparing = after([{ do: "apart", apart: 0.5 }, { do: "compare", against: "F-7" }]);
    expect(comparing).toMatchObject({ tool: "compare", against: "F-7", blend: "both", apart: 0 });
    expect(change(comparing, { do: "tool", tool: "cut" })).toMatchObject({ tool: "cut", against: "F-7" });
    // Only what is on show can be measured, and that is never the old one alone.
    expect(after([{ do: "blend", blend: "before" }, { do: "tool", tool: "measure" }], comparing)).toMatchObject({ against: "F-7", blend: "both" });
    expect(change(comparing, { do: "closeTool" })).toMatchObject({ tool: null, against: null });
    expect(change(comparing, { do: "apart", apart: 0.2 }).against).toBeNull();
  });
  it("starts a new measurement with the third point", () => {
    const mark = (x: number): Mark => ({ at: [x, 0, 0], part: "a", kind: "corner" });
    const marks = [1, 2, 3].map((x): Move => ({ do: "mark", mark: mark(x) }));
    expect(after(marks.slice(0, 2)).marks).toHaveLength(2);
    expect(after(marks).marks).toEqual([mark(3)]);
    expect(after([...marks, { do: "clearMarks" }]).marks).toEqual([]);
  });
});

describe("the ring around a small part", () => {
  it("is big enough to see, and left out for parts nobody could miss", () => {
    expect(ringAround([{ x: 100, y: 100 }, { x: 104, y: 102 }], 56)).toEqual({ x: 89, y: 88, width: 26, height: 26 });
    expect(ringAround([{ x: 0, y: 0 }, { x: 300, y: 10 }], 56)).toBeNull();
    expect(ringAround([], 56)).toBeNull();
  });
});

describe("zooming a picture", () => {
  const [picture, frame] = [{ width: 400, height: 200 }, { width: 400, height: 300 }];
  it("fits the frame, and does not blow up small pictures", () => {
    expect(fitted({ width: 4000, height: 2000 }, frame)).toEqual(picture);
    expect(fitted({ width: 20, height: 10 }, frame)).toEqual({ width: 40, height: 20 });
  });
  it("keeps the spot under the finger in place", () => {
    const at = { x: 100, y: 0 };
    const zoom = zoomed(FITTED, 2, at, picture, frame);
    expect(zoom).toEqual({ scale: 2, x: -100, y: 0 });
    expect(zoomed(zoom, 0.1, at, picture, frame)).toEqual(FITTED);
  });
  it("stops at the edges", () => expect(held({ scale: 2, x: 999, y: -999 }, picture, frame)).toEqual({ scale: 2, x: 200, y: -50 }));
});
