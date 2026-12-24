import { describe, expect, it } from "vitest";
import { detectFile, imageTypeOf, isTextType, safeFileName, safeMediaType } from "./detect.js";

const bytes = (value: string): Uint8Array => Uint8Array.from(Buffer.from(value, "latin1"));
const PNG = bytes("\x89PNG\r\n\x1a\n\0\0\0\rIHDR");

describe("detectFile", () => {
  it.each([
    ["Lamp base.STL", "model"], ["case.step", "model"], ["case.STP", "model"], ["knob.glb", "model"], ["plate.3mf", "model"], ["mesh.obj", "model"], ["hinge.f3d", "model"],
    ["globe.gcode.3mf", "slice"], ["Globe.GCODE.3MF", "slice"],
    ["bracket.scad", "code"], ["build.py", "code"], ["blink.ino", "code"], ["main.cpp", "code"], ["pins.h", "code"], ["main.c", "code"],
    ["part.gcode", "gcode"], ["part.gco", "gcode"], ["part.g", "gcode"], ["pocket.nc", "gcode"], ["pocket.tap", "gcode"], ["pocket.ngc", "gcode"],
    ["driver.kicad_pcb", "board"], ["driver.kicad_sch", "board"], ["driver.kicad_pro", "board"], ["old.brd", "board"], ["old.sch", "board"], ["top.gbr", "board"], ["holes.drl", "board"],
    ["app.bin", "firmware"], ["app.uf2", "firmware"], ["app.hex", "firmware"], ["app.elf", "firmware"],
    ["panel.svg", "drawing"], ["panel.dxf", "drawing"], ["panel drawing.pdf", "drawing"], ["Driver_Schematic_v2.pdf", "drawing"], ["sensor-datasheet.pdf", "document"],
    ["front.png", "image"], ["front.JPG", "image"], ["front.webp", "image"], ["front.heic", "image"],
    ["notes.md", "document"], ["notes.txt", "document"], ["parts.csv", "document"], ["config.json", "document"], ["esphome.yaml", "document"],
    ["mystery.xyz", "other"], ["noextension", "other"]
  ])("%s is a %s", (name, kind) => {
    expect(detectFile(name).kind).toBe(kind);
  });

  it("believes the bytes of a picture over its name", () => {
    expect(detectFile("photo.jpg", PNG)).toEqual({ kind: "image", mediaType: "image/png" });
    expect(detectFile("upload", PNG)).toEqual({ kind: "image", mediaType: "image/png" });
  });

  it("does not call something a picture because of its name", () => {
    expect(detectFile("photo.png", bytes("<svg onload=alert(1)>"))).toEqual({ kind: "other", mediaType: "application/octet-stream" });
    expect(detectFile("photo.png", new Uint8Array())).toMatchObject({ kind: "other" });
  });

  it("spots a sliced plate near the start of a 3MF", () => {
    expect(detectFile("job.3mf", bytes("PK\x03\x04....Metadata/plate_1.gcode")).kind).toBe("slice");
    expect(detectFile("job.3mf", bytes("PK\x03\x04....Metadata/plate_1.png")).kind).toBe("model");
  });

  it("tells text from binary when the name says nothing", () => {
    expect(detectFile("Makefile", bytes("all:\n\techo hi")).mediaType).toBe("text/plain");
    // The sample ends halfway through a two-byte character.
    expect(detectFile("notes", new TextEncoder().encode("caf\u00e9").subarray(0, 4)).mediaType).toBe("text/plain");
    expect(detectFile("dump", bytes("\x00\x01\x02")).mediaType).toBe("application/octet-stream");
    expect(detectFile("dump", bytes("\xff\xfe\xfd")).mediaType).toBe("application/octet-stream");
  });
});

describe("imageTypeOf", () => {
  it.each([
    ["\xff\xd8\xff\xe0", "image/jpeg"], ["GIF89a", "image/gif"], ["RIFF\x10\0\0\0WEBPVP8 ", "image/webp"], ["II*\0", "image/tiff"], ["MM\0*", "image/tiff"],
    ["\0\0\0\x20ftypavif", "image/avif"], ["\0\0\0\x20ftypheic", "image/heic"], ["BM\x10\0\0\0\0\0\0\0\x36\0\0\0", "image/bmp"],
    ["\0\0\0\x20ftypisom", null], ["BMW parts list", null], ["RIFF\x10\0\0\0WAVE", null], ["", null]
  ])("%j", (start, expected) => {
    expect(imageTypeOf(bytes(start))).toBe(expected);
  });
});

describe("safeMediaType", () => {
  it("never serves something a browser would run", () => {
    for (const type of ["text/html", "image/svg+xml", "application/xhtml+xml", "application/xml", "application/javascript", "TEXT/HTML; charset=x", "nonsense", ""]) {
      expect(safeMediaType(type)).toBe("application/octet-stream");
    }
    expect(safeMediaType("text/markdown")).toBe("text/plain; charset=utf-8");
    expect(safeMediaType("text/javascript")).toBe("text/plain; charset=utf-8");
  });

  it("passes pictures, PDFs and models through", () => {
    for (const type of ["image/png", "image/webp", "application/pdf", "model/3mf"]) expect(safeMediaType(type)).toBe(type);
  });
});

it("knows which types hold readable text", () => {
  for (const name of ["a.gcode", "a.csv", "a.yaml", "a.json", "a.ino", "a.kicad_sch", "a.gbr"]) expect(isTextType(detectFile(name).mediaType)).toBe(true);
  for (const name of ["a.stl", "a.bin", "a.pdf", "a.png", "a.zip"]) expect(isTextType(detectFile(name).mediaType)).toBe(false);
});

describe("safeFileName", () => {
  it.each([
    ["Lamp base v2.stl", "Lamp base v2.stl"],
    ["../../etc/passwd", "passwd"],
    ["C:\\Models\\part.step", "part.step"],
    ["Gehäuse – größer 灯.3mf", "Gehäuse – größer 灯.3mf"],
    ["bad\u0000na\u001fme\r\n.txt", "badname.txt"],
    ["photo\u202egpj.exe", "photogpj.exe"],
    ["what?*<now>|\"yes\".txt", "what___now___yes_.txt"],
    ["CON", "_CON"], ["nul.txt", "_nul.txt"], ["com1.log", "_com1.log"], ["console.log", "console.log"],
    ["ends with dots...", "ends with dots"], ["  spaced  ", "spaced"],
    ["", "file"], ["..", "file"], ["/", "file"], ["folder/", "file"], [" . . ", "file"],
    [".gitignore", ".gitignore"]
  ])("%j becomes %j", (from, to) => {
    expect(safeFileName(from)).toBe(to);
  });

  it("shortens the middle and keeps the ending", () => {
    const name = safeFileName(`${"long ".repeat(80)}.gcode.3mf`);
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name.endsWith("long.gcode.3mf")).toBe(true);
    expect(safeFileName("x".repeat(500)).length).toBe(200);
  });

  it("does not cut a character in half", () => {
    const name = safeFileName(`a${"\u{1f9f0}".repeat(150)}.stl`);
    expect(name.isWellFormed()).toBe(true);
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name.endsWith(".stl")).toBe(true);
  });
});
