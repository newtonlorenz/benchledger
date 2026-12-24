import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BenchFile } from "@benchledger/core/contract";
import { queryClient } from "../api/hooks.js";
import { ToastProvider } from "../kit/index.js";
import { FileView } from "./index.js";
import type { Versions } from "./index.js";
import { giveGraphics } from "./testing/graphics.js";
import { aFile } from "./testing/shapes.js";

beforeEach(giveGraphics);
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "pdfViewerEnabled", { value: undefined, configurable: true });
});

/** Shows a file whose contents are `text`, cut off after `most` letters as the server would. */
function show(change: Partial<BenchFile>, { text = null, most = Infinity, onStep, versions = null }: { text?: string | null; most?: number; onStep?: (by: 1 | -1) => void; versions?: Versions | null } = {}) {
  const file = aFile(change);
  const asked: number[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const { maxChars } = JSON.parse(String(init.body)) as { maxChars: number };
    asked.push(maxChars);
    const room = Math.min(maxChars, most);
    return Response.json({ ok: true, result: { file, text: text?.slice(0, room) ?? null, truncated: (text?.length ?? 0) > room }, activity: null });
  });
  render(<QueryClientProvider client={queryClient}><ToastProvider><FileView file={file} versions={versions} {...(onStep ? { onStep } : {})} /></ToastProvider></QueryClientProvider>);
  return { asked, user: userEvent.setup() };
}

describe("reading a file", () => {
  it("shows a note as a page, or the way it was typed", async () => {
    const { user } = show({ name: "wiring.md", kind: "document", mediaType: "text/markdown" }, { text: "# Wiring\n\nRed is 5 V." });
    expect(await screen.findByRole("heading", { name: "Wiring" })).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "As typed" }));
    expect(screen.getByText(/# Wiring/)).toBeTruthy();
  });

  it("shows a parts list as a table, and says when there is more than fits", async () => {
    show({ name: "bom.csv", kind: "document", mediaType: "text/csv" }, { text: `Ref,Value\n${"R1,10k\n".repeat(510)}` });
    expect(await screen.findByRole("columnheader", { name: "Value" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(501);
    expect(screen.getByText(/^10 more rows/)).toBeTruthy();
  });

  it("shows more of a long program when asked, then offers the whole file", async () => {
    const { asked, user } = show({ name: "blink.ino", kind: "code", mediaType: "text/plain", meta: { text: { lines: 99_000 } } }, { text: "loop();\n".repeat(40_000) });
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "Download the rest" })).toBeTruthy();
    expect(asked).toEqual([40_000, 200_000]);
    expect(screen.getByRole("region", { name: "Contents of blink.ino" })).toBeTruthy();
  });

  it("says so when a file is empty, and falls back when it is not text after all", async () => {
    show({ name: "notes.txt", kind: "document", mediaType: "text/plain" }, { text: " \n" });
    expect(await screen.findByText("This file is empty.")).toBeTruthy();
    cleanup();
    queryClient.clear();
    show({ name: "odd.txt", kind: "document", mediaType: "text/plain" });
    expect(await screen.findByText("There is no preview for this kind of file.")).toBeTruthy();
  });
});

describe("looking at a picture", () => {
  const photo = { name: "lamp.jpg", kind: "image", mediaType: "image/jpeg", hasThumb: true } as const;
  const loaded = (alt: string, [width, height] = [1600, 1200]): HTMLImageElement => {
    const picture = screen.getByAltText(alt) as HTMLImageElement;
    Object.defineProperties(picture, { naturalWidth: { value: width, configurable: true }, naturalHeight: { value: height, configurable: true } });
    fireEvent.load(picture);
    return picture;
  };

  it("fits it, zooms in on a spot, slides, and goes back", async () => {
    const { user } = show(photo);
    const picture = loaded("Lamp");
    const frame = screen.getByRole("group", { name: "Lamp" });
    expect(picture.style.width).toBe("800px");
    fireEvent.doubleClick(frame, { clientX: 100, clientY: 0 });
    expect(picture.style.transform).toBe("translate(-200px, 0px) scale(3)");
    fireEvent.keyDown(frame, { key: "ArrowLeft" });
    expect(picture.style.transform).toBe("translate(-140px, 0px) scale(3)");
    fireEvent.pointerDown(frame, { clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(frame, { clientX: 40, clientY: 10, pointerId: 1 });
    expect(picture.style.transform).toBe("translate(-100px, 10px) scale(3)");
    fireEvent.pointerUp(frame, { clientX: 40, clientY: 10, pointerId: 1 });
    await user.click(screen.getByRole("button", { name: "Fit" }));
    expect(picture.style.transform).toBe("translate(0px, 0px) scale(1)");
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(fireEvent.wheel(frame, { deltaY: 5000 })).toBe(false);
    expect(picture.style.transform).toContain("scale(1)");
  });

  it("zooms with two fingers, without mistaking that for a swipe", () => {
    const onStep = vi.fn();
    show(photo, { onStep });
    const picture = loaded("Lamp");
    const frame = screen.getByRole("group", { name: "Lamp" });
    const touch = (kind: "pointerDown" | "pointerMove" | "pointerUp", pointerId: number, clientX: number): boolean => fireEvent[kind](frame, { clientX, clientY: 0, pointerId, pointerType: "touch" });
    touch("pointerDown", 1, -50);
    touch("pointerDown", 2, 50);
    touch("pointerMove", 2, 150);
    expect(picture.style.transform).toContain("scale(2)");
    touch("pointerUp", 2, 150);
    touch("pointerUp", 1, -200);
    expect(onStep).not.toHaveBeenCalled();
  });

  it("moves on with a swipe or an arrow key, but only while all of it is in view", () => {
    const onStep = vi.fn();
    show(photo, { onStep });
    loaded("Lamp");
    const frame = screen.getByRole("group", { name: "Lamp" });
    const swipe = (to: number, down = 0): void => {
      fireEvent.pointerDown(frame, { clientX: 0, clientY: 0, pointerId: 1, pointerType: "touch" });
      fireEvent.pointerUp(frame, { clientX: to, clientY: down, pointerId: 1, pointerType: "touch" });
    };
    swipe(-120);
    swipe(120);
    swipe(-120, 100);
    swipe(-20);
    fireEvent.keyDown(frame, { key: "ArrowRight" });
    fireEvent.keyDown(frame, { key: "+" });
    fireEvent.keyDown(frame, { key: "ArrowRight" });
    swipe(-120);
    fireEvent.keyDown(frame, { key: "0" });
    fireEvent.keyDown(frame, { key: "-" });
    expect(onStep.mock.calls).toEqual([[1], [-1], [1]]);
  });

  it("shows the same picture of an earlier version beside it, or one after the other in its place", async () => {
    const earlier = [{ label: "v2", file: aFile({ id: "F-0", name: "wiring.png", kind: "image", mediaType: "image/png", hasThumb: true, note: "Red on the left" }) }];
    const { user } = show({ name: "wiring.png", kind: "image", mediaType: "image/png", hasThumb: true }, { versions: { own: "v3", earlier } });
    const seen = (): string[] => screen.getAllByRole("img").map((one) => (one as HTMLImageElement).alt);
    expect(seen()).toEqual(["Wiring"]);
    await user.click(screen.getByRole("button", { name: "Compare with v2" }));
    expect(seen()).toEqual(["Red on the left", "Wiring"]);
    await user.click(screen.getByRole("radio", { name: "v2" }));
    expect(seen()).toEqual(["Red on the left"]);
    await user.click(screen.getByRole("radio", { name: "v3" }));
    expect(seen()).toEqual(["Wiring"]);
    await user.click(screen.getByRole("button", { name: "Stop comparing" }));
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("shows the original when there is no smaller copy, and explains a format no browser shows", () => {
    show({ ...photo, hasThumb: false });
    expect(screen.getByAltText("Lamp").getAttribute("src")).toContain("/image");
    fireEvent.error(screen.getByAltText("Lamp"));
    expect(screen.getByRole("link", { name: "Download" })).toBeTruthy();
    cleanup();
    show({ ...photo, name: "lamp.heic", mediaType: "image/heic", hasThumb: false, analysis: "pending" });
    expect(screen.getByText(/Still reading this file/)).toBeTruthy();
  });

  it("swaps in the full picture once it has arrived", async () => {
    const big: { onload: (() => void) | null; src: string }[] = [];
    vi.stubGlobal("Image", class { onload = null; src = ""; constructor() { big.push(this); } });
    show(photo);
    loaded("Lamp");
    expect(screen.getByAltText("Lamp").getAttribute("src")).toContain("/view");
    big[0]!.onload!();
    await waitFor(() => expect(screen.getByAltText("Lamp").getAttribute("src")).toContain("/image"));
  });

  it("shows a drawing as a picture, where nothing in it can run", async () => {
    show({ name: "panel.svg", kind: "document", mediaType: "image/svg+xml", note: "Front panel" }, { text: "<svg xmlns='http://www.w3.org/2000/svg'/>" });
    const drawing = await screen.findByAltText("Front panel");
    expect(drawing.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
    fireEvent.error(drawing);
    expect(await screen.findByRole("link", { name: "Download" })).toBeTruthy();
  });
});

describe("a sliced file", () => {
  const filament = (type: string, color: string, grams: number) => ({ type, color, grams, meters: grams / 3, name: null, slot: null });
  const slice = { slicer: "OrcaSlicer 2.3", printer: "Ender-3 V3 SE", nozzle: "0.4 mm", layerHeight: 0.2, plateType: "PEI", material: "PETG", supports: false, totalMinutes: 192, totalGrams: 31.2, totalMeters: 10, settings: { nozzle_temperature: 240 }, plates: [{ index: 1, name: null, minutes: 192, grams: 31.2, filaments: [filament("PETG", "#ee7711", 31.2)], objects: ["Lid"] }] };

  it("begins with the time and the material, and shows the program when asked", async () => {
    const { user } = show({ name: "lid.gcode", kind: "gcode", meta: { slice: slice as never } }, { text: "G28 ; home" });
    expect(screen.getByRole("heading").textContent).toBe("3 h 12 min, 31.2\u00a0g PETG");
    for (const fact of ["Ender-3 V3 SE", "0.2 mm", "PEI", "None", "OrcaSlicer 2.3"]) expect(screen.getByText(fact)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Code" }));
    expect(await screen.findByText("G28 ; home")).toBeTruthy();
  });

  it("lists every plate with what is on it", () => {
    const second = { index: 2, name: "Knobs", minutes: 30, grams: 4, filaments: [filament("PLA", "#222222", 4)], objects: ["Knob", "Cap"] };
    show({ name: "all.3mf", kind: "slice", meta: { slice: { ...slice, supports: null, layerHeight: null, plates: [...slice.plates, second] } as never } });
    const [one, two] = screen.getAllByRole("listitem").filter((item) => within(item).queryByRole("heading"));
    expect(within(one!).getByRole("heading").textContent).toBe("Plate 1");
    expect(two!.textContent).toContain("Knob, Cap");
    expect(screen.queryByText("Supports")).toBeNull();
  });
});

describe("a PDF", () => {
  const paper = { name: "datasheet.pdf", kind: "document", mediaType: "application/pdf" } as const;
  /** A browser with a reader, and a server that sends these rules along. */
  const open = (headers: Record<string, string>): void => {
    Object.defineProperty(navigator, "pdfViewerEnabled", { value: true, configurable: true });
    vi.stubGlobal("fetch", async () => new Response(null, { headers }));
    render(<FileView file={aFile(paper)} />);
  };

  it("opens in a tab of its own where a page cannot hold it", async () => {
    show(paper);
    const link = await screen.findByRole("link", { name: "Open it" });
    expect([link.getAttribute("target"), link.getAttribute("href")]).toEqual(["_blank", expect.stringMatching(/\/api\/files\/F-1\/content\?inline=1$/)]);
  });

  it.each([[{ "x-frame-options": "DENY" }], [{ "content-security-policy": "default-src 'none'; frame-ancestors 'none'" }], [{ "content-security-policy": "sandbox" }]])("does not try when the server forbids it", async (headers) => {
    open(headers as Record<string, string>);
    expect(await screen.findByRole("link", { name: "Open it" })).toBeTruthy();
  });

  it("shows it right here where that is allowed", async () => {
    open({});
    expect(await screen.findByTitle("datasheet.pdf")).toBeTruthy();
    // The page's own rules can still say no.
    fireEvent(document, Object.assign(new Event("securitypolicyviolation"), { effectiveDirective: "frame-src" }));
    expect(await screen.findByRole("link", { name: "Open it" })).toBeTruthy();
  });
});

describe("everything else", () => {
  it.each([["mount.f3d", /Export it as STEP or STL/], ["node.bin", /Ready to flash/], ["thing.xyz", /no preview/]])("says what %s is and hands it over", (name, words) => {
    show({ name, kind: "other", mediaType: "application/octet-stream" });
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("download")).toBe(name);
  });
});
