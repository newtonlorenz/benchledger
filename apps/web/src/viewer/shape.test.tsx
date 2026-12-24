import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeMesh } from "@benchledger/core/contract/mesh";
import type { MeshPart } from "@benchledger/core/contract/mesh";
import type { BenchFile } from "@benchledger/core/contract";
import { queryClient } from "../api/hooks.js";
import { ToastProvider } from "../kit/index.js";
import { FileView } from "./index.js";
import type { FileViewProps } from "./index.js";
import { FRAME, card, giveGraphics } from "./testing/graphics.js";
import { aFile, block, board, meshOf, peg, ring } from "./testing/shapes.js";
import { cornersOf, standFor, towardEye } from "./views.js";
import type { Box } from "./views.js";

vi.mock("three", async (original) => ({ ...(await original<object>()), WebGLRenderer: (await import("./testing/graphics.js")).FakeRenderer }));

const prefers = { still: true };
beforeEach(() => {
  giveGraphics();
  // Without motion everything arrives at once, which is what most of these tests want.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") && prefers.still, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  prefers.still = true;
  window.innerWidth = 1024;
});

const frame = (): Promise<unknown> => act(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

const show = (props: FileViewProps) => render(<QueryClientProvider client={queryClient}><ToastProvider><FileView {...props} /></ToastProvider></QueryClientProvider>);

/** `before` is the shape of an earlier version, F-0, and `sent` what was asked of the server besides shapes. */
async function open(parts: MeshPart[], { warnings, before, versions, ...file }: Partial<BenchFile> & { warnings?: string[]; before?: MeshPart[] } & Pick<FileViewProps, "versions"> = {}) {
  const bytes = encodeMesh(meshOf(parts, warnings));
  const old = before && encodeMesh(meshOf(before));
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    if (address.startsWith("/api/ops/")) {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ ok: true, result: { saved: [{ id: "N-1" }], notes: [] }, activity: "A-1" });
    }
    const shape = address.includes("F-0") ? old : bytes;
    return shape ? new Response(shape as BodyInit, { headers: { "content-length": String(shape.length) } }) : new Response("no", { status: 404 });
  });
  const user = userEvent.setup();
  const view = show({ file: aFile({ viewable: true, ...file }), versions: versions ?? null });
  const object = await screen.findByRole("application");
  await waitFor(() => expect(object.querySelector("canvas")).toBeTruthy());
  const canvas = object.querySelector("canvas")!;
  /** Presses and lets go once the picture has settled, by default in the middle, where the object is. */
  const tap = async (x = FRAME.width / 2, y = FRAME.height / 2, pointerType = "mouse"): Promise<void> => {
    await frame();
    const at = { clientX: x, clientY: y, button: 0, pointerId: 1, pointerType };
    fireEvent.pointerDown(canvas, at);
    fireEvent.pointerUp(canvas, at);
  };
  return { user, object, canvas, tap, view, sent, caption: () => object.parentElement!.querySelector("p")!.textContent!.replaceAll("\u00a0", " ") };
}

// Popovers never open in jsdom, so their buttons count as hidden.
const lookFrom = (side: string): boolean => fireEvent.click(screen.getByRole("menuitem", { name: side, hidden: true }));

const enclosure = () => [block("base", [0, 0, 0], [40, 40, 10], { name: "Base", group: "Enclosure" }), block("lid", [0, 0, 10], [40, 40, 14], { name: "Lid", color: "#336699" })];

describe("a model on the mat", () => {
  it("says how big it is, and tells what is under a tap", async () => {
    const { tap, caption, canvas, user } = await open(enclosure());
    expect(caption()).toBe("40 × 40 × 14 mm");
    await tap();
    expect(caption()).toBe("Lid 40 × 40 × 4 mm");
    const list = screen.getByRole("complementary", { name: "Parts" });
    expect(within(list).getByRole("button", { name: /^Lid/ }).getAttribute("aria-pressed")).toBe("true");
    // A drag turns the object and picks nothing.
    fireEvent.pointerDown(canvas, { clientX: 400, clientY: 300, button: 0, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 460, clientY: 300, button: 0, pointerId: 1 });
    expect(caption()).toContain("Lid");
    await tap(5, 5);
    expect(caption()).toBe("40 × 40 × 14 mm");
    // Pointing at a row lights up the part.
    await user.hover(within(list).getByRole("button", { name: /^Base/ }));
    expect(caption()).toBe("Base 40 × 40 × 10 mm");
  });

  it("reads out the part that is picked, not every one that is passed over", async () => {
    const { tap, user, object } = await open(enclosure());
    const spoken = (): string => object.parentElement!.querySelector("[aria-live]")!.textContent!.replaceAll("\u00a0", " ");
    const before = spoken();
    await user.hover(screen.getByRole("button", { name: /^Base/ }));
    expect(spoken()).toBe(before);
    await tap();
    expect(spoken()).toBe("Lid 40 × 40 × 4 mm");
  });

  it("hides parts, shows one alone, and brings them back", async () => {
    const { tap, caption, user } = await open(enclosure());
    await user.click(screen.getByRole("button", { name: "Hide Lid" }));
    await user.click(screen.getByRole("button", { name: "Show Lid" }));
    await user.click(screen.getByRole("button", { name: "Hide Lid" }));
    await user.unhover(screen.getByRole("button", { name: "Show Lid" }));
    await tap();
    await waitFor(() => expect(caption()).toContain("Base"));
    await user.click(screen.getByRole("button", { name: "Only this" }));
    await user.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.queryByRole("button", { name: /^Show / })).toBeNull();
  });

  it("finds a part among many", async () => {
    const { user } = await open(Array.from({ length: 12 }, (_, n) => block(`p${n}`, [n * 10, 0, 0], [n * 10 + 5, 5, 5], { name: `Clip ${n + 1}` })));
    const list = screen.getByRole("complementary", { name: "Parts" });
    await user.type(within(list).getByRole("searchbox", { name: "Find" }), "clip 11");
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(1));
    await user.type(within(list).getByRole("searchbox", { name: "Find" }), " screw");
    expect(await within(list).findByText("Nothing here is called that.")).toBeTruthy();
  });

  it("is steered from the keyboard, and only draws when something changed", async () => {
    const { object, caption } = await open(enclosure());
    object.focus();
    for (const press of [{ key: "ArrowLeft" }, { key: "ArrowUp", shiftKey: true }, { key: "+" }, { key: "-" }, { key: "0" }]) {
      const before = card.pictures;
      expect(fireEvent.keyDown(object, press)).toBe(false);
      await waitFor(() => expect(card.pictures).toBeGreaterThan(before));
    }
    const calm = card.pictures;
    expect(fireEvent.keyDown(object, { key: "q" })).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(card.pictures).toBe(calm);
    fireEvent.keyDown(object, { key: "Enter" });
    expect(caption()).toContain("Lid");
  });

  it("looks from any side, also while it is still turning", async () => {
    prefers.still = false;
    const { tap, caption } = await open([block("tall", [0, 0, 0], [10, 10, 60], { name: "Tall" }), block("low", [30, 0, 0], [40, 10, 10], { name: "Low" })]);
    lookFrom("Right");
    // Fitting halfway through the turn must not leave it looking from halfway.
    lookFrom("Fit it in the picture");
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    // From the right the low block stands in front of the tall one's foot.
    await tap(FRAME.width / 2, FRAME.height * 0.8);
    expect(caption()).toContain("Low");
  });

  it("puts everything away when it is closed", async () => {
    const { view, canvas } = await open(enclosure());
    expect(card.given).toBe(1);
    view.unmount();
    expect([card.given, canvas.isConnected]).toEqual([0, false]);
  });
});

describe("measuring", () => {
  const begin = async ({ user }: Awaited<ReturnType<typeof open>>): Promise<void> => {
    lookFrom("Top");
    await user.click(screen.getByRole("button", { name: "Measure" }));
    await frame();
  };

  it("catches on the middle of round things and says how wide they are", async () => {
    const tool = await open([peg("peg", 32, 6, 10)]);
    await begin(tool);
    fireEvent.pointerMove(tool.canvas, { clientX: 402, clientY: 301, pointerType: "mouse", pointerId: 1 });
    await waitFor(() => expect(document.querySelectorAll("svg circle").length).toBeGreaterThan(0));
    await tool.tap(402, 301);
    expect(screen.getByText("This circle is 12 mm wide. Press a second point to measure a distance.")).toBeTruthy();
    fireEvent.pointerLeave(tool.canvas);
  });

  it("calls a hole a hole", async () => {
    const tool = await open([ring("washer", 32, 6, 2, 3)]);
    await begin(tool);
    expect(screen.getByText("Press two points. It catches on corners and the middle of holes.")).toBeTruthy();
    await tool.tap(402, 301);
    expect(screen.getByText("This hole is 4 mm wide. Press a second point to measure a distance.")).toBeTruthy();
  });

  it("measures from corner to corner when the finger is only near them", async () => {
    const tool = await open([block("plate", [0, 0, 0], [40, 30, 2])], { versionId: "V-3" });
    await begin(tool);
    // Where the corners are on the screen: from the top, through a lens of 32 degrees, half the plate is this many pixels.
    const box: Box = { min: [0, 0, 0], max: [40, 30, 2] };
    const away = standFor({ box, tips: cornersOf(box) }, towardEye("top", [40, 30, 2]), 32, FRAME.width / FRAME.height).distance - 1;
    const pixels = (length: number): number => ((length / away / Math.tan((16 * Math.PI) / 180)) * FRAME.height) / 2;
    const near = 12;
    await tool.tap(400 - pixels(20) + near, 300 + pixels(15) - near, "touch");
    expect(screen.getByText("Press a second point.")).toBeTruthy();
    await tool.tap(400 + pixels(20) + near, 300 - pixels(15) - near, "touch");
    const result = screen.getAllByRole("status").find((one) => one.querySelector("strong"))!;
    expect([...result.querySelectorAll("strong, dd")].map((one) => one.textContent)).toEqual(["50 mm", "40 mm", "30 mm", "0 mm"]);
    await tool.user.click(screen.getByRole("button", { name: "Keep this measurement" }));
    expect(await screen.findByText("Kept under Notes.")).toBeTruthy();
    // It says that it comes from the model, so nobody takes it for a caliper reading.
    expect(tool.sent).toEqual([{ notes: [{ type: "fact", title: "Corner to corner in case.stl", value: "50", unit: "mm", basis: "spec", body: "X 40, Y 30, Z 0 mm. Taken from the model, not measured on the real thing.", project: "P-1", version: "V-3" }] }]);
    expect(screen.getByRole("button", { name: "Name it" })).toBeTruthy();
    await tool.user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText(/^Press two points/)).toBeTruthy();
    fireEvent.keyDown(tool.object, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Measure" }).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("looking inside", () => {
  it("cuts away one side, and measures and picks only what is left", async () => {
    const { user, tap, caption } = await open(enclosure());
    await user.click(screen.getByRole("button", { name: "Cut open" }));
    const slider = screen.getByRole("slider", { name: "Cut away" });
    // Half open at once and from the front, because the inside is what it was pressed for.
    expect(slider.getAttribute("aria-valuetext")).toBe("20 mm in");
    await user.click(screen.getByRole("radio", { name: "Top" }));
    expect(slider.getAttribute("aria-valuetext")).toBe("7 mm up");
    await tap();
    // The lid starts at ten, so it is gone, and what is seen is the inside of the base.
    expect(caption()).toContain("Base");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("cuts the side that faces whoever looks at it", async () => {
    const { user, object } = await open(enclosure());
    // Half a turn, in steps of fifteen degrees.
    for (let step = 0; step < 12; step += 1) fireEvent.keyDown(object, { key: "ArrowLeft" });
    await user.click(screen.getByRole("button", { name: "Cut open" }));
    expect(screen.getAllByRole<HTMLInputElement>("radio").map((side) => [side.closest("label")!.textContent, side.checked])).toEqual([["Top", false], ["Back", true], ["Left", false]]);
  });

  it("takes an assembly apart, which puts a cut back", async () => {
    const { user, tap, caption } = await open(enclosure());
    await user.click(screen.getByRole("button", { name: "Take apart" }));
    const slider = screen.getByRole("slider", { name: "Pull apart" });
    fireEvent.change(slider, { target: { value: "100" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("All the way");
    await tap(FRAME.width / 2, FRAME.height * 0.25);
    expect(caption()).toContain("Lid");
    await tap(FRAME.width / 2, FRAME.height * 0.25);
    await tap(FRAME.width / 2, FRAME.height * 0.72);
    expect(caption()).toContain("Base");
    fireEvent.change(slider, { target: { value: "30" } });
    expect(slider.getAttribute("aria-valuetext")).toBe("30%");
  });

  it("shows what to know about the file", async () => {
    const { user } = await open([block("a", [0, 0, 0], [9, 9, 9])], { warnings: ["Two faces are missing."] });
    await user.click(screen.getByRole("button", { name: "Good to know about this file" }));
    expect(screen.getByText("Two faces are missing.")).toBeTruthy();
  });

  it("gives the object the screen on a phone", async () => {
    window.innerWidth = 390;
    const { user } = await open(enclosure());
    expect(screen.queryByRole("complementary")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cut open" }));
    await user.click(screen.getByRole("button", { name: "Parts" }));
    expect(screen.getByRole("complementary", { name: "Parts" })).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
  });
});

describe("comparing with an earlier version", () => {
  const lid = (top: number) => [block("lid", [0, 0, 0], [40, 30, top], { name: "Lid" })];
  const earlier = (label: string, change: Partial<BenchFile> = {}) => ({ label, file: aFile({ id: "F-0", viewable: true, sha256: "1".repeat(64), ...change }) });
  const card = (): string[] => screen.getAllByRole("row").map((row) => [...row.children].map((cell) => cell.textContent).join(" "));

  it("lays them over each other, says what became bigger, and shows either one alone", async () => {
    const { user, caption, tap } = await open(lid(6), { before: lid(9), versions: { own: "v3", earlier: [earlier("v2")] } });
    await user.click(screen.getByRole("button", { name: "Compare with v2" }));
    await waitFor(() => expect(card()).toEqual([" X mm Y mm Z mm", "v2 40 30 9", "v3 40 30 6", "Difference same same \u22123"]));
    expect(caption()).toBe("v3 is solid, v2 is see-through");
    await user.click(screen.getByRole("radio", { name: "v2" }));
    expect(caption()).toBe("40 × 30 × 9 mm");
    // The parts in the list are those of the new one, so nothing of the old one can be picked.
    await tap();
    expect(caption()).toBe("40 × 30 × 9 mm");
    await user.click(screen.getByRole("radio", { name: "v3" }));
    expect(caption()).toBe("40 × 30 × 6 mm");
    await user.click(screen.getByRole("button", { name: "Stop comparing" }));
    expect(screen.queryByRole("table")).toBeNull();
    expect(caption()).toBe("40 × 30 × 6 mm");
  });

  it("offers the versions before that, and says when a shape lies elsewhere or did not change", async () => {
    const far = [block("lid", [500, 0, 0], [540, 30, 6])];
    const { user } = await open(lid(6), { before: far, versions: { own: "v3", earlier: [earlier("v2"), earlier("v1", { id: "F-8", sha256: "0".repeat(64) })] } });
    await user.click(screen.getByRole("button", { name: "Compare with v2" }));
    expect(await screen.findByText("The two files put it in different places, so v2 is moved on top of v3.")).toBeTruthy();
    expect(screen.getByText("The size is the same: 40 × 30 × 6 mm.")).toBeTruthy();
    await user.selectOptions(screen.getByRole("combobox", { name: "Compare with" }), "With v1");
    expect(await screen.findByText("Nothing changed. This is the same file as in v1.")).toBeTruthy();
  });

  it("says when the earlier shape cannot be loaded, and is not offered without one", async () => {
    const { user, view } = await open(lid(6), { versions: { own: "v3", earlier: [earlier("v2")] } });
    await user.click(screen.getByRole("button", { name: "Compare with v2" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The shape of v2 could not be loaded.");
    view.unmount();
    await open(lid(6));
    expect(screen.queryByRole("button", { name: /Compare/ })).toBeNull();
  });
});

describe("a circuit board", () => {
  it("finds a component, turns over for the ones underneath, and hides the copper", async () => {
    const { user, caption } = await open(board(), { name: "node.kicad_pcb", kind: "board" });
    expect(caption()).toBe("40 × 30 × 1.6 mm");
    const list = screen.getByRole("complementary", { name: "Components" });
    expect(within(list).getByRole("heading").textContent).toBe("3 components");
    await user.click(within(list).getByRole("button", { name: /^C1/ }));
    await user.unhover(within(list).getByRole("button", { name: /^C1/ }));
    expect(caption()).toBe("C1 100nF, on the back");
    expect(document.querySelector("svg rect")).toBeTruthy();
    const over = screen.getByRole("button", { name: "Turn over" });
    expect(over.getAttribute("aria-pressed")).toBe("true");
    await user.click(over);
    expect(over.getAttribute("aria-pressed")).toBe("false");
    await user.click(screen.getByRole("switch", { name: "Show copper" }));
    expect((screen.getByRole("switch", { name: "Show copper" }) as HTMLInputElement).checked).toBe(false);
  });

  it("says how thick a layer is when it is picked", async () => {
    const { user, caption } = await open(board(), { kind: "board" });
    const row = within(screen.getByRole("complementary")).getByRole("button", { name: /^Board/ });
    await user.click(row);
    expect(caption()).toBe("Board 1.6 mm");
  });
});

describe("when 3D does not work out", () => {
  it("shows the picture instead, and says why", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 }));
    show({ file: aFile({ viewable: true }) });
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
    // Without a large picture the small one has to do.
    fireEvent.error(screen.getByAltText("Four views of case.stl"));
    expect(screen.queryByAltText("Four views of case.stl")).toBeNull();
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toContain("/api/files/F-1/content");
  });

  it("explains a browser that cannot draw", async () => {
    card.working = false;
    const bytes = encodeMesh(meshOf(enclosure()));
    vi.stubGlobal("fetch", async () => new Response(bytes as BodyInit));
    show({ file: aFile({ viewable: true }) });
    expect(await screen.findByText(/cannot draw in 3D/)).toBeTruthy();
  });

  it("offers to begin again when the device stops the view, but not for a hiccup", async () => {
    const { canvas, user } = await open(enclosure());
    vi.useFakeTimers();
    try {
      fireEvent(canvas, new Event("webglcontextlost", { cancelable: true }));
      fireEvent(canvas, new Event("webglcontextrestored"));
      await vi.advanceTimersByTimeAsync(4000);
      expect(screen.queryByRole("button", { name: "Show it again" })).toBeNull();
      expect(fireEvent(canvas, new Event("webglcontextlost", { cancelable: true }))).toBe(false);
      await vi.advanceTimersByTimeAsync(4000);
    } finally {
      vi.useRealTimers();
    }
    await user.click(await screen.findByRole("button", { name: "Show it again" }));
    expect(await screen.findByRole("application")).toBeTruthy();
  });

  it("does not hold it against the next file", async () => {
    const { canvas, view } = await open(enclosure());
    vi.useFakeTimers();
    try {
      fireEvent(canvas, new Event("webglcontextlost", { cancelable: true }));
      await vi.advanceTimersByTimeAsync(4000);
    } finally {
      vi.useRealTimers();
    }
    expect(await screen.findByRole("button", { name: "Show it again" })).toBeTruthy();
    view.rerender(<QueryClientProvider client={queryClient}><ToastProvider><FileView file={aFile({ viewable: true, id: "F-2", name: "lid.stl" })} /></ToastProvider></QueryClientProvider>);
    expect(await screen.findByRole("application", { name: "3D view of lid.stl" })).toBeTruthy();
  });
});
