import { describe, expect, it } from "vitest";
import { keepEnding, nameToEdit, saysNothing, shownIn, titleOf } from "./names.js";
import { aFile } from "./testing/shapes.js";

const photo = (name: string, note: string | null = null) => aFile({ kind: "image", name, note });

describe("names nobody chose", () => {
  it.each(["IMG_4022.png", "IMG_E4022.HEIC", "DSC01234.JPG", "PXL_20261223_101112123.MP.jpg", "1000012345.jpg", "Photo 2026-12-23 09.05.07 2.jpg", "Screenshot 2026-12-23 at 10.11.12 AM.png", "WhatsApp Image 2026-12-23 at 10.11.12.jpeg", "IMG-20261223-WA0001.jpg", "image.png", "3F2504E0-4F89-11D3-9A0C-0305E82C3301.jpg"])("%s", (name) => expect(saysNothing(name)).toBe(true));
  it.each(["corner-lifted.jpg", "v3-so-far.jpg", "Photo at the wall.jpg", "imgur logo.png", "P1S.jpg", "wiring 2.png"])("but not %s", (name) => expect(saysNothing(name)).toBe(false));
});

describe("what a picture is called", () => {
  it("is what it shows", () => {
    expect(titleOf(photo("Wiring before the lid goes on.png"))).toBe("Wiring before the lid goes on");
    expect(titleOf(photo("corner-lifted.jpg"))).toBe("Corner lifted");
    expect(titleOf(photo("v3-so-far.jpg"))).toBe("v3 so far");
  });
  it("is the first sentence of its note when a camera named it, or else the day", () => {
    expect(titleOf(photo("IMG_4022.png", "Red goes to the pump. Black is ground."))).toBe("Red goes to the pump");
    expect(titleOf(photo("IMG_4022.png"))).toBe("Photo, 1 Mar 2026");
    expect(titleOf(photo("Screenshot 2026-03-01 at 10.11.12.png"))).toBe("Screenshot, 1 Mar 2026");
  });
  it("leaves every other file its own name", () => expect(titleOf(aFile({ name: "corner-clip_v2.stl" }))).toBe("corner-clip_v2.stl"));
});

describe("a photo somebody asked for", () => {
  it.each([
    ["Take a photo of the wiring before the lid goes on", "The wiring before the lid goes on"],
    ["Please send me another close-up photo of the seam.", "The seam"],
    ["Photograph the spindle", "The spindle"],
    ["Photo of drawer 3?", "Drawer 3"],
    ["How does the edge look?", "How does the edge look"]
  ])("%s is called %s", (request, shown) => expect(shownIn(request)).toBe(shown));
});

describe("a new name", () => {
  it("begins with what is there, without the ending", () => {
    expect(nameToEdit(aFile({ name: "enclosure.gcode.3mf" }))).toBe("enclosure");
    expect(nameToEdit(photo("corner-lifted.jpg"))).toBe("Corner lifted");
    expect(nameToEdit(photo("IMG_4022.png"))).toBe("");
  });
  it.each([["shade", "lamp.stl", "shade.stl"], ["shade.STL ", "lamp.stl", "shade.STL"], ["shade v3.1", "lamp.stl", "shade v3.1.stl"], ["plate", "lid.gcode.3mf", "plate.gcode.3mf"], ["  ", "lamp.stl", ""], ["LICENCE", "README", "LICENCE"]])("%s for %s becomes %s", (typed, before, kept) => expect(keepEnding(typed, before)).toBe(kept));
});
